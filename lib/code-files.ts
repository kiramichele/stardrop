// Client-safe: types + rules for files Python programs can open (see
// supabase/migrations/20261216000000_code_files.sql).

export type CodeFileOwnerKind = "assignment" | "submission" | "program";

export type CodeFileOwner = { kind: CodeFileOwnerKind; id: string };

export type CodeFile = {
  id: string;
  name: string;
  size: number;
  mime: string | null;
  /** Short-lived signed download URL. */
  url: string;
};

export const CODE_FILES_BUCKET = "code-files";
export const MAX_CODE_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_CODE_FILES_PER_OWNER = 20;

/** File types a Python program can usefully open. */
export const CODE_FILE_EXTENSIONS = [
  "csv",
  "txt",
  "json",
  "tsv",
  "md",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "wav",
  "ogg",
  "mp3",
  "ttf",
  "otf",
];

export const CODE_FILE_ACCEPT = CODE_FILE_EXTENSIONS.map((e) => `.${e}`).join(
  ","
);

/**
 * The name a program opens the file by: the base name with anything
 * unusual turned into "_" (spaces too, so students don't have to quote
 * around them), or null if the type isn't allowed.
 */
export function cleanCodeFileName(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  if (!CODE_FILE_EXTENSIONS.includes(ext)) return null;
  const stem = base
    .slice(0, dot)
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `${stem || "file"}.${ext}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Later lists win on name clashes (a student's file over the teacher's). */
export function mergeCodeFiles(...lists: CodeFile[][]): CodeFile[] {
  const byName = new Map<string, CodeFile>();
  for (const list of lists) for (const f of list) byName.set(f.name, f);
  return [...byName.values()];
}
