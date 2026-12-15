"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStudent } from "@/lib/auth";
import { submissionHasCommit } from "@/lib/commits-server";
import { snapshotWorkSample } from "@/lib/work-samples-server";
import { parseSubmissionMedia, type SubmissionMedia } from "@/lib/assignments";
import type { Database, Json } from "@/types/database";

type SubmissionUpdate = Database["public"]["Tables"]["submissions"]["Update"];

/**
 * Payload for save/submit — supports both code (content) and
 * interactive HTML / structured types (structured_data).
 */
export type DraftPayload = {
  content?: string;
  structured_data?: Json | null;
};

/**
 * Ensure a submission row exists for this student + assignment.
 * Returns the submission id, status, content, and structured_data.
 */
export async function ensureSubmission(assignmentId: string) {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("submissions")
    .select("id, status, content, structured_data")
    .eq("assignment_id", assignmentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) return existing;

  const { data: created, error } = await supabase
    .from("submissions")
    .insert({ assignment_id: assignmentId, user_id: user.id, status: "draft" })
    .select("id, status, content, structured_data")
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? "Failed to create submission");
  }
  return created;
}

function buildUpdate(payload: DraftPayload): SubmissionUpdate {
  const update: SubmissionUpdate = {};
  if (payload.content !== undefined) update.content = payload.content;
  if (payload.structured_data !== undefined) {
    update.structured_data = payload.structured_data;
  }
  return update;
}

/**
 * Save draft content. Allowed unless submission is graded.
 */
export async function saveDraft(submissionId: string, payload: DraftPayload) {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, user_id, status")
    .eq("id", submissionId)
    .single();

  if (!sub || sub.user_id !== user.id) {
    return { ok: false, error: "Not authorized" };
  }

  const update = buildUpdate(payload);
  if (Object.keys(update).length === 0) return { ok: true };

  const { error } = await supabase
    .from("submissions")
    .update(update)
    .eq("id", submissionId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/**
 * Submit (or re-submit). Sets status='submitted', stamps submitted_at on first submit.
 */
export async function submitAssignment(
  submissionId: string,
  payload: DraftPayload
) {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, user_id, status, submitted_at, assignment_id")
    .eq("id", submissionId)
    .single();

  if (!sub || sub.user_id !== user.id) {
    return { ok: false, error: "Not authorized" };
  }

  // Auto-publish to Constellation when the instructor turned on the flag for
  // this assignment. Video types (devlog, video_response) are deliberately
  // excluded here — their consent comes from the student via the
  // recording UI, never auto-set by the submit path.
  let autoPublishToStarhub = false;
  const { data: assignmentRow } = await supabase
    .from("assignments")
    .select("*")
    .eq("id", sub.assignment_id)
    .maybeSingle();
  const type = (assignmentRow?.type ?? "") as string;

  // Commit gate: solo code assignments can require at least one commit
  // before Submit. (Group work submits via submitGroup, never here.)
  // `require_commit` is read loosely so this is a no-op until the
  // migration is applied.
  const requireCommit = Boolean(
    (assignmentRow as { require_commit?: boolean } | null)?.require_commit
  );
  if (type === "code" && requireCommit && !(await submissionHasCommit(sub.id))) {
    return {
      ok: false,
      error: "Make at least one commit before submitting.",
    };
  }

  if (type !== "devlog" && type !== "video_response") {
    const { data: autoPubRow } = await (
      supabase as unknown as {
        from: (t: string) => {
          select: (c: string) => {
            eq: (
              col: string,
              v: string
            ) => {
              maybeSingle: () => Promise<{
                data: { auto_publish_to_starhub: boolean | null } | null;
              }>;
            };
          };
        };
      }
    )
      .from("assignments")
      .select("auto_publish_to_starhub")
      .eq("id", sub.assignment_id)
      .maybeSingle();
    autoPublishToStarhub = Boolean(autoPubRow?.auto_publish_to_starhub);
  }

  const update: SubmissionUpdate = {
    ...buildUpdate(payload),
    status: "submitted",
  };
  if (!sub.submitted_at) {
    update.submitted_at = new Date().toISOString();
  }
  if (autoPublishToStarhub) {
    // Cast: is_public lives on submissions but isn't always in the
    // regen'd types yet depending on when the regen ran.
    (update as { is_public?: boolean }).is_public = true;
  }
  // A resubmit (whether the student was asked to revise or just wants to
  // update graded work) clears any outstanding revision request.
  update.revision_requested_at = null;

  const { error } = await supabase
    .from("submissions")
    .update(update)
    .eq("id", submissionId);

  if (error) return { ok: false, error: error.message };

  // Grading happens in Canvas: save what was turned in and hand back the
  // link the student pastes there.
  const token = await snapshotWorkSample(submissionId);

  revalidatePath(`/student/assignments/${sub.assignment_id}`);
  revalidatePath("/student/assignments");
  return { ok: true, token };
}

// =============================================================
// Devlog submissions
// -------------------------------------------------------------
// Devlog videos can be hundreds of MB, so the browser uploads them
// straight to the `devlogs` bucket (bypassing the server-action body
// limit). Two thin actions wrap that: one to mint the submission row /
// storage prefix before the upload, and one to record the final file
// and mark the submission submitted afterward.
// =============================================================

/**
 * Create the draft submission and hand back the IDs the browser needs
 * to upload to `devlogs/<userId>/<submissionId>/<file>`.
 */
export async function prepareDevlogSubmission(
  assignmentId: string
): Promise<
  | { ok: true; submissionId: string; userId: string }
  | { ok: false; error: string }
> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("submissions")
    .select("id, status")
    .eq("assignment_id", assignmentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    return { ok: true, submissionId: existing.id, userId: user.id };
  }

  const { data: created, error } = await supabase
    .from("submissions")
    .insert({ assignment_id: assignmentId, user_id: user.id, status: "draft" })
    .select("id")
    .single();
  if (error || !created) {
    return { ok: false, error: error?.message ?? "Couldn't start a submission." };
  }
  return { ok: true, submissionId: created.id, userId: user.id };
}

/**
 * Mint a one-time signed upload URL for the student's own devlog folder.
 * The browser uploads to it directly (handles large videos) WITHOUT relying
 * on storage RLS — the signed token authorizes the write. The path is
 * server-controlled so it always lands under the student's user-id folder.
 */
export async function createDevlogUploadUrl(
  submissionId: string,
  ext: string
): Promise<
  | { ok: true; path: string; token: string; fileId: string }
  | { ok: false; error: string }
> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, user_id, status")
    .eq("id", submissionId)
    .maybeSingle();
  if (!sub || sub.user_id !== user.id) {
    return { ok: false, error: "Not authorized" };
  }

  const safeExt = /^[a-z0-9]{2,5}$/i.test(ext) ? ext.toLowerCase() : "webm";
  const fileId = crypto.randomUUID();
  const path = `${user.id}/${submissionId}/${fileId}.${safeExt}`;

  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from("devlogs")
    .createSignedUploadUrl(path);
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Couldn't prepare the upload." };
  }
  return { ok: true, path: data.path, token: data.token, fileId };
}

/**
 * Record the just-uploaded devlog file as THE submission's media and
 * mark the submission submitted. Any prior devlog file for this
 * submission is removed from storage so we never accumulate.
 */
export async function finalizeDevlogSubmission(
  submissionId: string,
  args: { fileId: string; storagePath: string; mime: string; size: number }
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, user_id, status, submitted_at, assignment_id, uploaded_files")
    .eq("id", submissionId)
    .single();

  if (!sub || sub.user_id !== user.id) {
    return { ok: false, error: "Not authorized" };
  }

  const admin = createAdminClient();

  // Clear any prior devlog file so we never accumulate stale uploads.
  const previous = parseSubmissionMedia(sub.uploaded_files).filter(
    (m) => m.bucket === "devlogs" && m.storagePath !== args.storagePath
  );
  if (previous.length > 0) {
    try {
      await admin.storage
        .from("devlogs")
        .remove(previous.map((m) => m.storagePath));
    } catch {
      // best-effort — the DB update below is what matters
    }
  }

  const media: SubmissionMedia = {
    id: args.fileId,
    kind: "video",
    storagePath: args.storagePath,
    mime: args.mime,
    size: args.size,
    createdAt: new Date().toISOString(),
    bucket: "devlogs",
  };

  const update: SubmissionUpdate = {
    uploaded_files: [media] as unknown as Json,
    status: "submitted",
  };
  if (!sub.submitted_at) {
    update.submitted_at = new Date().toISOString();
  }
  update.revision_requested_at = null;

  const { error } = await supabase
    .from("submissions")
    .update(update)
    .eq("id", submissionId);
  if (error) return { ok: false, error: error.message };

  await snapshotWorkSample(submissionId);

  revalidatePath(`/student/assignments/${sub.assignment_id}`);
  revalidatePath("/student/assignments");
  return { ok: true };
}

// =============================================================
// Unity-upload media: capture + manage attached files
// =============================================================

function extFor(kind: "image" | "video", mime: string): string {
  if (kind === "image") return mime === "image/jpeg" ? "jpg" : "png";
  if (mime === "video/mp4") return "mp4";
  return "webm";
}

/**
 * Mint a one-time signed upload URL for one screenshot or recording. The
 * browser uploads straight to storage — screen recordings routinely exceed
 * the hosting platform's request-body cap, which a server action can't
 * raise. Creates the submission lazily on first upload, matching the same
 * pattern as ensureSubmission().
 */
export async function createSubmissionMediaUploadUrl(
  assignmentId: string,
  kind: "image" | "video",
  mime: string
): Promise<
  | {
      ok: true;
      submissionId: string;
      fileId: string;
      path: string;
      token: string;
    }
  | { ok: false; error: string }
> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from("submissions")
    .select("id")
    .eq("assignment_id", assignmentId)
    .eq("user_id", user.id)
    .maybeSingle();

  let submissionId: string;
  if (existing) {
    submissionId = existing.id;
  } else {
    const { data: created, error } = await supabase
      .from("submissions")
      .insert({
        assignment_id: assignmentId,
        user_id: user.id,
        status: "draft",
      })
      .select("id")
      .single();
    if (error || !created) {
      return { ok: false, error: error?.message ?? "Failed to create submission" };
    }
    submissionId = created.id;
  }

  const fileId = crypto.randomUUID();
  const path = `${submissionId}/${fileId}.${extFor(kind, mime)}`;

  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from("submissions")
    .createSignedUploadUrl(path);
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Couldn't prepare the upload." };
  }
  return { ok: true, submissionId, fileId, path: data.path, token: data.token };
}

/**
 * Append a just-uploaded file to the submission's uploaded_files. The
 * path must sit under this submission's folder and the file must
 * actually exist in storage.
 */
export async function recordSubmissionMedia(
  submissionId: string,
  args: { fileId: string; storagePath: string; kind: "image" | "video"; mime: string }
): Promise<{ ok: true; media: SubmissionMedia } | { ok: false; error: string }> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, user_id, assignment_id, uploaded_files")
    .eq("id", submissionId)
    .maybeSingle();
  if (!sub || sub.user_id !== user.id) {
    return { ok: false, error: "Not authorized" };
  }

  const fileName = args.storagePath.slice(submissionId.length + 1);
  if (
    !args.storagePath.startsWith(`${submissionId}/`) ||
    !fileName.startsWith(`${args.fileId}.`) ||
    fileName.includes("/")
  ) {
    return { ok: false, error: "Invalid upload path" };
  }

  const admin = createAdminClient();
  const { data: listed } = await admin.storage
    .from("submissions")
    .list(submissionId, { search: fileName });
  const stored = listed?.find((f) => f.name === fileName);
  if (!stored) {
    return { ok: false, error: "Upload didn't finish — please try again." };
  }

  const media: SubmissionMedia = {
    id: args.fileId,
    kind: args.kind === "video" ? "video" : "image",
    storagePath: args.storagePath,
    mime: args.mime,
    size: Number(stored.metadata?.size ?? 0),
    createdAt: new Date().toISOString(),
  };
  const nextList = [...parseSubmissionMedia(sub.uploaded_files), media];

  const { error: updateError } = await supabase
    .from("submissions")
    .update({ uploaded_files: nextList as unknown as Json })
    .eq("id", submissionId);
  if (updateError) {
    // Roll back the storage upload to keep the row and bucket in sync
    await admin.storage.from("submissions").remove([args.storagePath]);
    return { ok: false, error: updateError.message };
  }

  revalidatePath(`/student/assignments/${sub.assignment_id}`);
  return { ok: true, media };
}

/**
 * Remove a single media file from a submission. Allowed unless graded.
 */
export async function removeSubmissionMedia(
  submissionId: string,
  mediaId: string
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, user_id, status, assignment_id, uploaded_files")
    .eq("id", submissionId)
    .single();

  if (!sub || sub.user_id !== user.id) {
    return { ok: false, error: "Not authorized" };
  }

  const list = parseSubmissionMedia(sub.uploaded_files);
  const target = list.find((m) => m.id === mediaId);
  if (!target) return { ok: false, error: "File not found" };

  await createAdminClient()
    .storage.from("submissions")
    .remove([target.storagePath]);

  const nextList = list.filter((m) => m.id !== mediaId);
  const { error } = await supabase
    .from("submissions")
    .update({ uploaded_files: nextList as unknown as Json })
    .eq("id", submissionId);
  if (error) return { ok: false, error: error.message };

  revalidatePath(`/student/assignments/${sub.assignment_id}`);
  return { ok: true };
}

/**
 * Log a paste event from the code editor.
 */
export async function logPasteEvent(
  submissionId: string,
  content: string,
  length: number
) {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("user_id")
    .eq("id", submissionId)
    .single();

  if (!sub || sub.user_id !== user.id) return { ok: false };

  await supabase.from("submission_events").insert({
    submission_id: submissionId,
    event_type: "paste",
    payload: { content, length },
  });
  return { ok: true };
}

/**
 * Activity heartbeat from an assignment editor — one ping per active
 * minute the student spends working. Powers time-on-task analytics.
 * No-ops until the student has a submission row to attach events to.
 */
export async function recordActivityPing(
  assignmentId: string
): Promise<{ ok: boolean }> {
  const user = await requireStudent();
  const supabase = await createClient();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id")
    .eq("assignment_id", assignmentId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!sub) return { ok: false };

  await supabase.from("submission_events").insert({
    submission_id: sub.id,
    event_type: "keystroke_batch",
    payload: { activeMs: 60000 },
  });
  return { ok: true };
}