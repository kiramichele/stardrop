import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseSubmissionMedia } from "@/lib/assignments";
import { CODE_FILES_BUCKET } from "@/lib/code-files";
import { codeFilesTable, type CodeFileRow } from "@/lib/code-files-server";
import type {
  WorkSampleFile,
  WorkSampleMedia,
  WorkSampleSnapshot,
  WorkSampleView,
} from "@/lib/work-samples";

// "Turn in to Canvas" snapshots. NOT server actions: the student turn-in
// paths call snapshotWorkSample() after they've authorized; the public
// /work/[token] page reads by token (possessing the link is the access).
//
// work_samples isn't in the generated types until the migration is
// applied + types regenerated, so it's reached untyped.

type Admin = ReturnType<typeof createAdminClient>;

/* eslint-disable @typescript-eslint/no-explicit-any */
function samples(admin: Admin): any {
  return (admin as unknown as { from(t: string): any }).from("work_samples");
}
/* eslint-enable @typescript-eslint/no-explicit-any */

type SampleRow = {
  id: string;
  token: string;
  submission_id: string;
  snapshot: WorkSampleSnapshot;
  turned_in_at: string;
};

const SIGNED_URL_SECONDS = 60 * 60 * 6;

function extOf(name: string): string {
  const m = name.match(/\.([a-z0-9]{1,5})$/i);
  return m ? m[1].toLowerCase() : "bin";
}

/** Copy one stored file into the sample's folder; null if it failed. */
async function copyInto(
  admin: Admin,
  fromBucket: string,
  fromPath: string,
  toPath: string
): Promise<boolean> {
  const { error } = await admin.storage
    .from(fromBucket)
    .copy(fromPath, toPath, { destinationBucket: CODE_FILES_BUCKET });
  return !error;
}

async function copyCodeFiles(
  admin: Admin,
  owner: { kind: string; id: string },
  folder: string
): Promise<WorkSampleFile[]> {
  const { data } = await codeFilesTable(admin)
    .select("name, storage_path, size, mime")
    .eq("owner_kind", owner.kind)
    .eq("owner_id", owner.id)
    .order("name", { ascending: true });
  const out: WorkSampleFile[] = [];
  for (const f of (data ?? []) as CodeFileRow[]) {
    const path = `${folder}/${f.name}`;
    if (await copyInto(admin, CODE_FILES_BUCKET, f.storage_path, path)) {
      out.push({ name: f.name, path, size: f.size, mime: f.mime });
    }
  }
  return out;
}

function snapshotPaths(s: WorkSampleSnapshot | null | undefined): string[] {
  if (!s) return [];
  return [
    ...(s.files ?? []).map((f) => f.path),
    ...(s.starterFiles ?? []).map((f) => f.path),
    ...(s.media ?? []).map((m) => m.path),
  ];
}

/**
 * Save (or replace) the work sample for a submission and return its
 * link token. Call after the submission has been marked turned in.
 * Best-effort: returns null if anything fails, so turning in still works
 * before the migration is applied.
 */
export async function snapshotWorkSample(
  submissionId: string
): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data: sub } = await admin
      .from("submissions")
      .select(
        "id, user_id, assignment_id, content, structured_data, uploaded_files"
      )
      .eq("id", submissionId)
      .maybeSingle();
    if (!sub) return null;

    const [{ data: assignment }, { data: student }] = await Promise.all([
      admin
        .from("assignments")
        .select("*")
        .eq("id", sub.assignment_id)
        .maybeSingle(),
      admin
        .from("users")
        .select("first_name, last_name")
        .eq("id", sub.user_id)
        .maybeSingle(),
    ]);
    if (!assignment || !student) return null;

    const { data: cls } = assignment.class_id
      ? await admin
          .from("classes")
          .select("name")
          .eq("id", assignment.class_id)
          .maybeSingle()
      : { data: null };

    // Group assignments: list everyone in the student's group.
    let groupMembers: string[] = [];
    const { data: membership } = await admin
      .from("group_members")
      .select("group_id")
      .eq("assignment_id", sub.assignment_id)
      .eq("user_id", sub.user_id)
      .maybeSingle();
    if (membership?.group_id) {
      const { data: members } = await admin
        .from("group_members")
        .select("users(first_name, last_name)")
        .eq("group_id", membership.group_id);
      groupMembers = (members ?? [])
        .map((m) => {
          const u = Array.isArray(m.users) ? m.users[0] : m.users;
          return u ? `${u.first_name} ${u.last_name}`.trim() : "";
        })
        .filter(Boolean);
    }

    const { data: existingRaw } = await samples(admin)
      .select("id, token, snapshot")
      .eq("submission_id", submissionId)
      .maybeSingle();
    const existing = existingRaw as Pick<
      SampleRow,
      "id" | "token" | "snapshot"
    > | null;
    const sampleId = existing?.id ?? randomUUID();
    const token = existing?.token ?? randomBytes(18).toString("base64url");
    // A fresh folder per turn-in; the old one is removed afterwards.
    const folder = `work-samples/${sampleId}/${Date.now()}`;

    const files = await copyCodeFiles(
      admin,
      { kind: "submission", id: submissionId },
      `${folder}/files`
    );
    const starterFiles =
      assignment.type === "code"
        ? await copyCodeFiles(
            admin,
            { kind: "assignment", id: assignment.id },
            `${folder}/starter`
          )
        : [];

    const media: WorkSampleMedia[] = [];
    for (const m of parseSubmissionMedia(sub.uploaded_files)) {
      const bucket =
        m.bucket ??
        ((assignment.type as string) === "devlog" ? "devlogs" : "submissions");
      const path = `${folder}/media/${m.id}.${extOf(m.storagePath)}`;
      if (await copyInto(admin, bucket, m.storagePath, path)) {
        media.push({ kind: m.kind, path, mime: m.mime });
      }
    }

    const snapshot: WorkSampleSnapshot = {
      version: 1,
      assignment: {
        id: assignment.id,
        title: assignment.title,
        type: assignment.type,
        instructions: assignment.instructions,
        codeRunMode:
          (assignment as { code_run_mode?: string | null }).code_run_mode ??
          null,
      },
      student: {
        firstName: student.first_name ?? "",
        lastName: student.last_name ?? "",
      },
      groupMembers,
      className: cls?.name ?? null,
      content: sub.content ?? "",
      structuredData: sub.structured_data ?? null,
      files,
      starterFiles,
      media,
    };

    const row = {
      snapshot,
      turned_in_at: new Date().toISOString(),
    };
    const { error } = existing
      ? await samples(admin).update(row).eq("id", sampleId)
      : await samples(admin).insert({
          ...row,
          id: sampleId,
          token,
          submission_id: submissionId,
          user_id: sub.user_id,
          assignment_id: sub.assignment_id,
        });
    if (error) {
      await admin.storage
        .from(CODE_FILES_BUCKET)
        .remove(snapshotPaths(snapshot));
      return null;
    }

    const stale = snapshotPaths(existing?.snapshot);
    if (stale.length > 0) {
      await admin.storage.from(CODE_FILES_BUCKET).remove(stale);
    }
    return token;
  } catch {
    return null;
  }
}

/** The link token for a submission's sample, if it has been turned in. */
export async function getWorkSampleForSubmission(
  submissionId: string
): Promise<{ token: string; turnedInAt: string } | null> {
  try {
    const { data } = await samples(createAdminClient())
      .select("token, turned_in_at")
      .eq("submission_id", submissionId)
      .maybeSingle();
    const row = data as Pick<SampleRow, "token" | "turned_in_at"> | null;
    return row ? { token: row.token, turnedInAt: row.turned_in_at } : null;
  } catch {
    return null;
  }
}

/** Link tokens for many submissions at once (teacher overview). */
export async function getWorkSampleTokens(
  submissionIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (submissionIds.length === 0) return out;
  try {
    const { data } = await samples(createAdminClient())
      .select("submission_id, token")
      .in("submission_id", submissionIds);
    for (const r of (data ?? []) as Pick<
      SampleRow,
      "submission_id" | "token"
    >[]) {
      out.set(r.submission_id, r.token);
    }
  } catch {
    // Table missing (migration not applied): no links yet.
  }
  return out;
}

/** Everything a viewer of /work/[token] needs. */
export async function getWorkSampleByToken(
  token: string
): Promise<WorkSampleView | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  try {
    const admin = createAdminClient();
    const { data } = await samples(admin)
      .select("token, snapshot, turned_in_at")
      .eq("token", token)
      .maybeSingle();
    const row = data as Pick<
      SampleRow,
      "token" | "snapshot" | "turned_in_at"
    > | null;
    if (!row) return null;

    const paths = snapshotPaths(row.snapshot);
    const fileUrls: Record<string, string> = {};
    if (paths.length > 0) {
      const { data: signed } = await admin.storage
        .from(CODE_FILES_BUCKET)
        .createSignedUrls(paths, SIGNED_URL_SECONDS);
      for (const s of signed ?? []) {
        if (s.path && s.signedUrl) fileUrls[s.path] = s.signedUrl;
      }
    }
    return {
      token: row.token,
      turnedInAt: row.turned_in_at,
      snapshot: row.snapshot,
      fileUrls,
    };
  } catch {
    return null;
  }
}
