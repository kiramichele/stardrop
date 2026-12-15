"use server";

import { getCurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAssignmentForStudent } from "@/lib/assignments-server";
import { getProgram } from "@/lib/playground-server";
import {
  CODE_FILES_BUCKET,
  MAX_CODE_FILE_BYTES,
  MAX_CODE_FILES_PER_OWNER,
  cleanCodeFileName,
  type CodeFile,
  type CodeFileOwner,
} from "@/lib/code-files";
import {
  codeFilesTable,
  listCodeFilesFor,
  type CodeFileRow,
} from "@/lib/code-files-server";

type User = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

const KINDS = new Set(["assignment", "submission", "program"]);
const UUID = /^[0-9a-f-]{36}$/i;

function validOwner(owner: CodeFileOwner): boolean {
  return KINDS.has(owner?.kind) && UUID.test(owner?.id ?? "");
}

function isFullTeacher(user: User): boolean {
  return (
    user.role === "teacher" &&
    !(user as { limited_staff?: boolean }).limited_staff
  );
}

async function submissionOwnerId(id: string): Promise<string | null> {
  const { data } = await createAdminClient()
    .from("submissions")
    .select("user_id")
    .eq("id", id)
    .maybeSingle();
  return data?.user_id ?? null;
}

/** Can this user see (and run with) the owner's files? */
async function canRead(user: User, owner: CodeFileOwner): Promise<boolean> {
  if (user.role === "teacher") return true;
  if (owner.kind === "assignment") {
    return (await getAssignmentForStudent(owner.id, user.id)) !== null;
  }
  if (owner.kind === "submission") {
    return (await submissionOwnerId(owner.id)) === user.id;
  }
  // Playground programs are shareable by link, like their code.
  return (await getProgram(owner.id)) !== null;
}

/** Can this user add / replace / delete the owner's files? */
async function canWrite(user: User, owner: CodeFileOwner): Promise<boolean> {
  if (owner.kind === "assignment") return isFullTeacher(user);
  if (owner.kind === "submission") {
    return (await submissionOwnerId(owner.id)) === user.id;
  }
  return (await getProgram(owner.id))?.user_id === user.id;
}

export async function listCodeFiles(
  owner: CodeFileOwner
): Promise<{ ok: true; files: CodeFile[] } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!validOwner(owner)) return { ok: false, error: "Bad request." };
  if (!(await canRead(user, owner))) {
    return { ok: false, error: "Not authorized." };
  }
  return { ok: true, files: await listCodeFilesFor(owner) };
}

/**
 * Step 1 of an upload: check the file, then hand back a signed URL the
 * browser uploads straight to (files can be bigger than a server action
 * request allows).
 */
export async function prepareCodeFileUpload(
  owner: CodeFileOwner,
  file: { name: string; size: number }
): Promise<
  | { ok: true; name: string; path: string; token: string }
  | { ok: false; error: string }
> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!validOwner(owner)) return { ok: false, error: "Bad request." };
  if (!(await canWrite(user, owner))) {
    return { ok: false, error: "Not authorized." };
  }
  const name = cleanCodeFileName(file.name);
  if (!name) {
    return {
      ok: false,
      error: `${file.name}: that file type can't be used by programs.`,
    };
  }
  if (!(file.size > 0) || file.size > MAX_CODE_FILE_BYTES) {
    return { ok: false, error: `${file.name} is too big (5 MB max).` };
  }

  const admin = createAdminClient();
  const { data: existing } = await codeFilesTable(admin)
    .select("name")
    .eq("owner_kind", owner.kind)
    .eq("owner_id", owner.id);
  const names = ((existing ?? []) as { name: string }[]).map((r) => r.name);
  if (!names.includes(name) && names.length >= MAX_CODE_FILES_PER_OWNER) {
    return {
      ok: false,
      error: `There's a limit of ${MAX_CODE_FILES_PER_OWNER} files. Delete one first.`,
    };
  }

  const path = `${owner.kind}/${owner.id}/${crypto.randomUUID()}-${name}`;
  const { data, error } = await admin.storage
    .from(CODE_FILES_BUCKET)
    .createSignedUploadUrl(path);
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Couldn't prepare the upload." };
  }
  return { ok: true, name, path: data.path, token: data.token };
}

/** Step 2: record the uploaded file (replacing one with the same name). */
export async function finalizeCodeFileUpload(
  owner: CodeFileOwner,
  file: { name: string; path: string; size: number; mime: string }
): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!validOwner(owner)) return { ok: false, error: "Bad request." };
  if (!(await canWrite(user, owner))) {
    return { ok: false, error: "Not authorized." };
  }
  const name = cleanCodeFileName(file.name);
  if (!name || !file.path.startsWith(`${owner.kind}/${owner.id}/`)) {
    return { ok: false, error: "Bad request." };
  }

  const admin = createAdminClient();
  const { data: prior } = await codeFilesTable(admin)
    .select("id, storage_path")
    .eq("owner_kind", owner.kind)
    .eq("owner_id", owner.id)
    .eq("name", name)
    .maybeSingle();
  const previous = prior as Pick<CodeFileRow, "id" | "storage_path"> | null;

  const row = {
    storage_path: file.path,
    size: Math.round(file.size),
    mime: file.mime.slice(0, 100) || null,
    uploaded_by: user.id,
    updated_at: new Date().toISOString(),
  };
  const { error } = previous
    ? await codeFilesTable(admin).update(row).eq("id", previous.id)
    : await codeFilesTable(admin).insert({
        ...row,
        owner_kind: owner.kind,
        owner_id: owner.id,
        name,
      });
  if (error) {
    await admin.storage.from(CODE_FILES_BUCKET).remove([file.path]);
    return { ok: false, error: error.message };
  }
  if (previous && previous.storage_path !== file.path) {
    await admin.storage.from(CODE_FILES_BUCKET).remove([previous.storage_path]);
  }
  return { ok: true };
}

export async function deleteCodeFile(
  fileId: string
): Promise<{ ok: boolean; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (!UUID.test(fileId)) return { ok: false, error: "Bad request." };

  const admin = createAdminClient();
  const { data } = await codeFilesTable(admin)
    .select("id, owner_kind, owner_id, storage_path")
    .eq("id", fileId)
    .maybeSingle();
  const row = data as CodeFileRow | null;
  if (!row) return { ok: false, error: "File not found." };
  const owner = {
    kind: row.owner_kind,
    id: row.owner_id,
  } as CodeFileOwner;
  if (!(await canWrite(user, owner))) {
    return { ok: false, error: "Not authorized." };
  }
  await admin.storage.from(CODE_FILES_BUCKET).remove([row.storage_path]);
  const { error } = await codeFilesTable(admin).delete().eq("id", fileId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
