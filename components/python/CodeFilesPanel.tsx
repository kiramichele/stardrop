"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  FileText,
  Image as ImageIcon,
  Music,
  Paperclip,
  Trash2,
  Upload,
  Loader2,
  Download,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  CODE_FILES_BUCKET,
  CODE_FILE_ACCEPT,
  MAX_CODE_FILE_BYTES,
  cleanCodeFileName,
  formatFileSize,
  type CodeFile,
  type CodeFileOwner,
} from "@/lib/code-files";
import {
  listCodeFiles,
  prepareCodeFileUpload,
  finalizeCodeFileUpload,
  deleteCodeFile,
} from "@/app/code-files/actions";

function iconFor(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "bmp"].includes(ext)) return ImageIcon;
  if (["wav", "ogg", "mp3"].includes(ext)) return Music;
  return FileText;
}

/**
 * Files a Python program can open by name. Lists one owner's files
 * (assignment / submission / program); when `editable`, adds an upload
 * button (several at once) and delete buttons.
 */
export function CodeFilesPanel({
  owner,
  ensureOwner,
  editable = false,
  title = "Files",
  hint,
  emptyText = "No files yet.",
  onFilesChange,
}: {
  /** Null until the owner exists (e.g. no submission yet). */
  owner: CodeFileOwner | null;
  /** Creates the owner on first upload (e.g. the student's submission). */
  ensureOwner?: () => Promise<CodeFileOwner | null>;
  editable?: boolean;
  title?: string;
  hint?: string;
  emptyText?: string;
  onFilesChange?: (files: CodeFile[]) => void;
}) {
  const [files, setFiles] = useState<CodeFile[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onFilesChange);
  useEffect(() => {
    onChangeRef.current = onFilesChange;
  }, [onFilesChange]);

  const refresh = useCallback(async (o: CodeFileOwner | null) => {
    if (!o) {
      setFiles([]);
      setLoaded(true);
      onChangeRef.current?.([]);
      return;
    }
    const r = await listCodeFiles(o);
    if (r.ok) {
      setFiles(r.files);
      onChangeRef.current?.(r.files);
    }
    setLoaded(true);
  }, []);

  const ownerKey = owner ? `${owner.kind}:${owner.id}` : "";
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the owner's files
    void refresh(owner);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerKey, refresh]);

  async function upload(list: FileList) {
    setError(null);
    const picked = Array.from(list);
    const problems: string[] = [];
    let target = owner;
    for (const file of picked) {
      if (!cleanCodeFileName(file.name)) {
        problems.push(`${file.name}: that file type can't be used by programs.`);
        continue;
      }
      if (file.size > MAX_CODE_FILE_BYTES) {
        problems.push(`${file.name} is too big (5 MB max).`);
        continue;
      }
      if (!target) target = (await ensureOwner?.()) ?? null;
      if (!target) {
        problems.push("Couldn't save files yet. Try again in a moment.");
        break;
      }
      setBusy(`Uploading ${file.name}…`);
      const prep = await prepareCodeFileUpload(target, {
        name: file.name,
        size: file.size,
      });
      if (!prep.ok) {
        problems.push(prep.error);
        continue;
      }
      const mime = file.type || "application/octet-stream";
      const { error: upErr } = await createClient()
        .storage.from(CODE_FILES_BUCKET)
        .uploadToSignedUrl(prep.path, prep.token, file, { contentType: mime });
      if (upErr) {
        problems.push(`${file.name}: ${upErr.message}`);
        continue;
      }
      const done = await finalizeCodeFileUpload(target, {
        name: file.name,
        path: prep.path,
        size: file.size,
        mime,
      });
      if (!done.ok) problems.push(done.error ?? `${file.name} didn't save.`);
    }
    setBusy(null);
    if (problems.length) setError(problems.join(" "));
    await refresh(target);
  }

  async function remove(file: CodeFile) {
    if (!confirm(`Delete ${file.name}?`)) return;
    setBusy(`Deleting ${file.name}…`);
    const r = await deleteCodeFile(file.id);
    setBusy(null);
    if (!r.ok) setError(r.error ?? "Couldn't delete.");
    await refresh(owner);
  }

  return (
    <div className="rounded-cozy border border-wood-200 bg-cream-50">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-wood-100">
        <span className="flex items-center gap-1.5 text-sm font-medium text-wood-800">
          <Paperclip className="w-3.5 h-3.5" strokeWidth={2} />
          {title}
        </span>
        {editable && (
          <>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={!!busy}
              className="inline-flex items-center gap-1.5 rounded-cozy border border-wood-200 bg-white px-2.5 py-1 text-xs text-wood-700 hover:border-terracotta-300 hover:text-terracotta-700 disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" strokeWidth={2} />
              Add files
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={CODE_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void upload(e.target.files);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>

      <div className="px-3 py-2 space-y-1">
        {!loaded ? (
          <p className="flex items-center gap-1.5 text-xs text-wood-500 py-1">
            <Loader2 className="w-3 h-3 animate-spin" /> Loading…
          </p>
        ) : files.length === 0 ? (
          <p className="text-xs text-wood-500 py-1">{emptyText}</p>
        ) : (
          <ul className="divide-y divide-wood-100">
            {files.map((f) => {
              const Icon = iconFor(f.name);
              return (
                <li key={f.id} className="flex items-center gap-2 py-1.5">
                  <Icon className="w-3.5 h-3.5 text-wood-500 flex-shrink-0" />
                  <code className="text-xs text-wood-900 truncate">
                    {f.name}
                  </code>
                  <span className="text-[0.7rem] text-wood-400 flex-shrink-0">
                    {formatFileSize(f.size)}
                  </span>
                  <span className="ml-auto flex items-center gap-1 flex-shrink-0">
                    <a
                      href={f.url}
                      download={f.name}
                      title={`Download ${f.name}`}
                      aria-label={`Download ${f.name}`}
                      className="p-1 rounded text-wood-500 hover:text-terracotta-700"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                    {editable && (
                      <button
                        type="button"
                        onClick={() => remove(f)}
                        disabled={!!busy}
                        title={`Delete ${f.name}`}
                        aria-label={`Delete ${f.name}`}
                        className="p-1 rounded text-wood-500 hover:text-terracotta-700 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {busy && (
          <p className="flex items-center gap-1.5 text-xs text-wood-600">
            <Loader2 className="w-3 h-3 animate-spin" /> {busy}
          </p>
        )}
        {error && <p className="text-xs text-terracotta-700">{error}</p>}
        {hint && <p className="text-[0.7rem] text-wood-500 pt-1">{hint}</p>}
      </div>
    </div>
  );
}
