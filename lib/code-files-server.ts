import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CODE_FILES_BUCKET,
  type CodeFile,
  type CodeFileOwner,
} from "@/lib/code-files";

// Server-side reads/writes for code_files. NOT server actions — callers
// authorize first (app/code-files/actions.ts does it for the UI).
//
// code_files isn't in the generated types until the migration is applied
// and types are regenerated, so the table is reached untyped here.

export type CodeFileRow = {
  id: string;
  owner_kind: string;
  owner_id: string;
  name: string;
  storage_path: string;
  size: number;
  mime: string | null;
};

type Admin = ReturnType<typeof createAdminClient>;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function codeFilesTable(admin: Admin): any {
  return (admin as unknown as { from(t: string): any }).from("code_files");
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const SIGNED_URL_SECONDS = 60 * 60;

/** Files on one owner, with signed download URLs. */
export async function listCodeFilesFor(
  owner: CodeFileOwner
): Promise<CodeFile[]> {
  const admin = createAdminClient();
  const { data } = await codeFilesTable(admin)
    .select("id, owner_kind, owner_id, name, storage_path, size, mime")
    .eq("owner_kind", owner.kind)
    .eq("owner_id", owner.id)
    .order("name", { ascending: true });
  const rows = (data ?? []) as CodeFileRow[];
  if (rows.length === 0) return [];

  const { data: signed } = await admin.storage
    .from(CODE_FILES_BUCKET)
    .createSignedUrls(
      rows.map((r) => r.storage_path),
      SIGNED_URL_SECONDS
    );
  const urlByPath = new Map(
    (signed ?? []).map((s) => [s.path ?? "", s.signedUrl ?? ""])
  );
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      size: r.size,
      mime: r.mime,
      url: urlByPath.get(r.storage_path) ?? "",
    }))
    .filter((f) => f.url);
}

/** Remove every file on an owner (e.g. when a program is deleted). */
export async function deleteAllCodeFilesFor(owner: CodeFileOwner) {
  const admin = createAdminClient();
  const { data } = await codeFilesTable(admin)
    .select("storage_path")
    .eq("owner_kind", owner.kind)
    .eq("owner_id", owner.id);
  const paths = ((data ?? []) as { storage_path: string }[]).map(
    (r) => r.storage_path
  );
  if (paths.length > 0) {
    await admin.storage.from(CODE_FILES_BUCKET).remove(paths);
  }
  await codeFilesTable(admin)
    .delete()
    .eq("owner_kind", owner.kind)
    .eq("owner_id", owner.id);
}
