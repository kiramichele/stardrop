"use client";

import { useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Save,
  Plus,
  Loader2,
  Link as LinkIcon,
  Check,
  Trash2,
  GitFork,
  FileCode2,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Input";
import {
  saveProgram,
  updateProgram,
  deleteProgram,
  forkProgram,
} from "@/app/playground/actions";
import {
  PLAYGROUND_LANGUAGES,
  CSHARP_CONSOLE_STARTER,
  CSHARP_UNITY_STARTER,
  PYTHON_STARTER,
  PYTHON_TURTLE_STARTER,
  PYGAME_STARTER,
  isPythonLanguage,
  type PlaygroundProgram,
} from "@/lib/playground";
import { CodeRunner } from "./CodeRunner";
import { PythonRunner } from "@/components/python/PythonRunner";
import { CheatSheetButton } from "@/components/cheatsheet/CheatSheetButton";

const Editor = dynamic(
  () => import("@monaco-editor/react").then((mod) => mod.default),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center h-[480px] bg-cream-50 text-wood-500 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="text-sm">Loading editor…</span>
      </div>
    ),
  }
);

// Both "csharp" and "csharp_unity" use the same Monaco language. The
// suffix is purely a UX flavour for the language pill + starter choice.
const MONACO_LANG: Record<string, string> = {
  csharp: "csharp",
  csharp_unity: "csharp",
  python: "python",
};

/** Starter code when switching the language pill on an untouched editor. */
function starterFor(language: string): string {
  if (language === "python") return PYTHON_STARTER;
  if (language === "csharp_unity") return CSHARP_UNITY_STARTER;
  return CSHARP_CONSOLE_STARTER;
}

type NewTemplate = {
  key: string;
  label: string;
  hint: string;
  language: string;
  code: string;
};

const PYTHON_TEMPLATES: NewTemplate[] = [
  { key: "python", label: "Python", hint: "print() and input()", language: "python", code: PYTHON_STARTER },
  { key: "turtle", label: "Python turtle", hint: "Draw with a turtle", language: "python", code: PYTHON_TURTLE_STARTER },
  { key: "pygame", label: "pygame", hint: "A game window with a moving dot", language: "python", code: PYGAME_STARTER },
];

const CSHARP_TEMPLATES: NewTemplate[] = [
  { key: "unity", label: "Unity script", hint: "MonoBehaviour with Start + Update", language: "csharp_unity", code: CSHARP_UNITY_STARTER },
  { key: "console", label: "Plain C# console", hint: "class Program with Main()", language: "csharp", code: CSHARP_CONSOLE_STARTER },
];

export function PlaygroundClient({
  savedPrograms,
  initialProgram,
  currentUserId,
  unitySimulationEnabled = true,
  allowCSharp = true,
  defaultLanguage = "csharp",
}: {
  savedPrograms: PlaygroundProgram[];
  initialProgram: PlaygroundProgram | null;
  currentUserId: string;
  unitySimulationEnabled?: boolean;
  /** False in courses without the C#/Unity tools (CS Principles). */
  allowCSharp?: boolean;
  /** Language for a fresh editor. */
  defaultLanguage?: string;
}) {
  const router = useRouter();
  const codeRef = useRef<string>(
    initialProgram?.code ?? starterFor(defaultLanguage)
  );
  // The live Monaco editor instance. We bypass React when swapping
  // contents (defaultValue is only read on mount, and switching to a
  // controlled `value` makes typing noticeably laggy).
  const editorRef = useRef<{ setValue: (v: string) => void } | null>(null);

  const [title, setTitle] = useState(initialProgram?.title ?? "");
  const [language, setLanguage] = useState(
    initialProgram?.language ?? defaultLanguage
  );
  // A saved C# program opened in a Python-only course still shows its
  // own language in the picker.
  const languageOptions = PLAYGROUND_LANGUAGES.filter(
    (l) => allowCSharp || isPythonLanguage(l.key) || l.key === language
  );
  const templates = [
    ...PYTHON_TEMPLATES,
    ...(allowCSharp ? CSHARP_TEMPLATES : []),
    {
      key: "blank",
      label: "Blank",
      hint: "Empty editor",
      language: isPythonLanguage(language) ? "python" : language,
      code: "",
    },
  ];

  /** Replace the editor's buffer AND our cached ref in one go. */
  function replaceEditorContents(next: string) {
    codeRef.current = next;
    editorRef.current?.setValue(next);
  }
  // Stored separately so the Save button reflects edits even before
  // Monaco emits an onChange (controlled value would also trigger
  // editor reflow per keystroke — uncontrolled is smoother for Monaco).
  const [loadedProgram, setLoadedProgram] = useState<PlaygroundProgram | null>(
    initialProgram
  );
  const isOwnedByMe = loadedProgram
    ? loadedProgram.user_id === currentUserId
    : true; // fresh editor = "mine"

  const [showSaveForm, setShowSaveForm] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [deleteBusy, startDelete] = useTransition();

  function onCodeChange(value: string | undefined) {
    codeRef.current = value ?? "";
  }

  const [showTemplatePicker, setShowTemplatePicker] = useState(false);

  function newFrom(template: NewTemplate) {
    if (!confirm("Start a new program? Unsaved changes will be lost.")) return;
    replaceEditorContents(template.code);
    setTitle("");
    setLanguage(template.language);
    setLoadedProgram(null);
    setError(null);
    setShareCopied(false);
    setShowTemplatePicker(false);
    router.push("/playground");
  }

  /**
   * Changing the language pill should swap the boilerplate when the
   * student hasn't started writing anything custom yet — otherwise it
   * just switches the label (their code is preserved).
   *
   * "Custom" means: code that doesn't match either known starter or the
   * loaded program's saved code.
   */
  function onLanguageChange(nextLang: string) {
    if (nextLang === language) return;
    const current = codeRef.current.trim();
    const knownStarters = [
      CSHARP_CONSOLE_STARTER.trim(),
      CSHARP_UNITY_STARTER.trim(),
      PYTHON_STARTER.trim(),
      PYTHON_TURTLE_STARTER.trim(),
      PYGAME_STARTER.trim(),
    ];
    const savedSnapshot = loadedProgram?.code.trim();
    const isUntouched =
      current === "" ||
      knownStarters.includes(current) ||
      (savedSnapshot !== undefined && current === savedSnapshot);

    const starterForNext = starterFor(nextLang);

    if (isUntouched && !loadedProgram) {
      // Brand-new editor on a starter — silently swap to the other one.
      replaceEditorContents(starterForNext);
      setLanguage(nextLang);
      return;
    }

    // Saved program OR custom code — confirm before replacing.
    const flavour =
      PLAYGROUND_LANGUAGES.find((l) => l.key === nextLang)?.label ?? nextLang;
    const wantsReset = confirm(
      `Replace the editor with the ${flavour} starter code? Your current code will be lost.`
    );
    if (wantsReset) replaceEditorContents(starterForNext);
    setLanguage(nextLang);
  }

  function save() {
    setError(null);
    if (loadedProgram && isOwnedByMe) {
      // Update in place.
      start(async () => {
        const result = await updateProgram(loadedProgram.id, {
          title: title.trim() || loadedProgram.title,
          language,
          code: codeRef.current,
        });
        if (!result.ok) {
          setError(result.error ?? "Couldn't save.");
        } else {
          // Update local state so re-saves work.
          setLoadedProgram({
            ...loadedProgram,
            title: title.trim() || loadedProgram.title,
            language,
            code: codeRef.current,
          });
        }
      });
      return;
    }
    // New program — need a title.
    if (!title.trim()) {
      setShowSaveForm(true);
      return;
    }
    start(async () => {
      const result = await saveProgram({
        title: title.trim(),
        language,
        code: codeRef.current,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/playground/${result.id}`);
    });
  }

  function saveAsNew() {
    setShowSaveForm(true);
  }

  function submitSaveForm(formTitle: string) {
    const trimmed = formTitle.trim();
    if (!trimmed) return;
    setShowSaveForm(false);
    start(async () => {
      const result = await saveProgram({
        title: trimmed,
        language,
        code: codeRef.current,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/playground/${result.id}`);
    });
  }

  function fork() {
    if (!loadedProgram) return;
    start(async () => {
      const result = await forkProgram(loadedProgram.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/playground/${result.id}`);
    });
  }

  function remove() {
    if (!loadedProgram || !isOwnedByMe) return;
    if (!confirm(`Delete "${loadedProgram.title}"? This can't be undone.`))
      return;
    startDelete(async () => {
      const result = await deleteProgram(loadedProgram.id);
      if (!result.ok) {
        setError(result.error ?? "Couldn't delete.");
        return;
      }
      router.push("/playground");
    });
  }

  function copyShareLink() {
    if (!loadedProgram) return;
    const url = `${window.location.origin}/playground/${loadedProgram.id}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 1800);
      })
      .catch(() => {
        setError("Couldn't copy the link — copy from the address bar instead.");
      });
  }

  return (
    <div className="space-y-5">
      {/* Saved programs strip */}
      {savedPrograms.length > 0 && (
        <Card padded={false} className="p-3">
          <p className="label-eyebrow mb-2">Your saved programs</p>
          <div className="flex flex-wrap gap-2">
            {savedPrograms.map((p) => {
              const isActive = loadedProgram?.id === p.id;
              return (
                <Link
                  key={p.id}
                  href={`/playground/${p.id}`}
                  className={[
                    "inline-flex items-center gap-1.5 rounded-cozy border px-3 py-1.5 text-sm transition-colors",
                    isActive
                      ? "border-terracotta-300 bg-terracotta-100 text-terracotta-800 font-medium"
                      : "border-wood-200 bg-cream-50 text-wood-700 hover:border-terracotta-300 hover:text-terracotta-700",
                  ].join(" ")}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span className="truncate max-w-[180px]">{p.title}</span>
                  <span className="text-[0.65rem] text-wood-400 uppercase tracking-wide-label">
                    {p.language}
                  </span>
                </Link>
              );
            })}
          </div>
        </Card>
      )}

      {/* Editor + controls */}
      <Card>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              loadedProgram ? loadedProgram.title : "Untitled program"
            }
            maxLength={120}
            className="flex-1 min-w-[200px]"
            aria-label="Program title"
          />
          <Select
            value={language}
            onChange={(e) => onLanguageChange(e.target.value)}
            aria-label="Language"
            className="w-auto"
          >
            {languageOptions.map((l) => (
              <option key={l.key} value={l.key}>
                {l.label}
              </option>
            ))}
          </Select>
          <CheatSheetButton
            language={isPythonLanguage(language) ? "python" : "csharp"}
          />
        </div>

        <div className="rounded-cozy border border-wood-200 overflow-hidden">
          <Editor
            height="440px"
            language={MONACO_LANG[language] ?? "plaintext"}
            defaultValue={codeRef.current}
            onChange={onCodeChange}
            onMount={(editor) => {
              editorRef.current = editor;
            }}
            theme="vs"
            options={{
              minimap: { enabled: false },
              fontSize: 13,
              lineNumbers: "on",
              scrollBeyondLastLine: false,
              automaticLayout: true,
              wordWrap: "on",
            }}
            key={loadedProgram?.id ?? "blank"}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-3">
          <Button onClick={save} disabled={busy || deleteBusy}>
            <Save className="w-4 h-4" strokeWidth={2} />
            {busy
              ? "Saving…"
              : loadedProgram && isOwnedByMe
                ? "Save changes"
                : "Save"}
          </Button>

          {loadedProgram && (
            <>
              {!isOwnedByMe && (
                <Button
                  variant="secondary"
                  onClick={fork}
                  disabled={busy || deleteBusy}
                >
                  <GitFork className="w-4 h-4" strokeWidth={2} />
                  Save a copy
                </Button>
              )}
              {isOwnedByMe && (
                <Button
                  variant="ghost"
                  onClick={saveAsNew}
                  disabled={busy || deleteBusy}
                >
                  <Plus className="w-4 h-4" strokeWidth={2} />
                  Save as new
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={copyShareLink}
                disabled={busy || deleteBusy}
              >
                {shareCopied ? (
                  <>
                    <Check className="w-4 h-4 text-sage-700" />
                    Link copied
                  </>
                ) : (
                  <>
                    <LinkIcon className="w-4 h-4" />
                    Copy share link
                  </>
                )}
              </Button>
            </>
          )}

          <div className="relative">
            <Button
              variant="ghost"
              onClick={() => setShowTemplatePicker((v) => !v)}
              disabled={busy || deleteBusy}
            >
              <Plus className="w-4 h-4" strokeWidth={2} />
              New
            </Button>
            {showTemplatePicker && (
              <div
                className="absolute left-0 top-full z-20 mt-1 w-56 rounded-cozy border border-wood-200 bg-cream-50 p-1 shadow-cozy-lg"
                role="menu"
              >
                {templates.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => newFrom(t)}
                    className="block w-full rounded-[0.4rem] px-3 py-2 text-left text-sm hover:bg-cream-100"
                  >
                    <span className="block font-medium text-wood-900">
                      {t.label}
                    </span>
                    <span className="block text-xs text-wood-500">
                      {t.hint}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {loadedProgram && isOwnedByMe && (
            <Button
              variant="danger"
              size="sm"
              onClick={remove}
              disabled={busy || deleteBusy}
              className="ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              {deleteBusy ? "Deleting…" : "Delete"}
            </Button>
          )}
        </div>

        {error && (
          <p className="mt-3 text-sm text-terracotta-800 bg-terracotta-50 border border-terracotta-200 rounded-cozy px-3 py-2">
            {error}
          </p>
        )}

        {showSaveForm && (
          <SaveAsForm
            initialTitle={title}
            onCancel={() => setShowSaveForm(false)}
            onSave={submitSaveForm}
            disabled={busy}
          />
        )}
      </Card>

      {/* Run button + output — action follows the selected language. */}
      <Card>
        <h3 className="font-display text-lg text-wood-900 mb-3">Run it</h3>
        {isPythonLanguage(language) ? (
          <PythonRunner getCode={() => codeRef.current} />
        ) : (
          <CodeRunner
            getCode={() => codeRef.current}
            runAs={language === "csharp_unity" ? "unity" : "csharp"}
            unitySimulationEnabled={unitySimulationEnabled}
          />
        )}
      </Card>
    </div>
  );
}

function SaveAsForm({
  initialTitle,
  onCancel,
  onSave,
  disabled,
}: {
  initialTitle: string;
  onCancel: () => void;
  onSave: (title: string) => void;
  disabled: boolean;
}) {
  const [name, setName] = useState(initialTitle);
  return (
    <div className="mt-3 p-3 rounded-cozy border border-wood-200 bg-cream-50">
      <Label htmlFor="save-as-title">Save program as</Label>
      <div className="flex gap-2">
        <Input
          id="save-as-title"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Hello world experiment"
          maxLength={120}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim()) onSave(name);
          }}
        />
        <Button
          size="sm"
          onClick={() => onSave(name)}
          disabled={disabled || !name.trim()}
        >
          Save
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={disabled}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
