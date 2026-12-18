"use client";

import { useMemo, useRef, useState, useTransition } from "react";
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
  PYTHON_CHART_STARTER,
  PYGAME_STARTER,
  isPythonLanguage,
  isCspLanguage,
  type PlaygroundProgram,
} from "@/lib/playground";
import type { editor as MonacoEditor } from "monaco-editor";
import {
  PSEUDOCODE_STARTER,
  PSEUDO_PYTHON_STARTER,
  packDual,
  unpackDual,
} from "@/lib/pseudocode";
import { setupMonaco } from "@/lib/monaco/setup";
import {
  PseudoSymbolButtons,
  insertAtCursor,
} from "@/components/editor/SymbolButtons";
import { CodeRunner } from "./CodeRunner";
import { PythonRunner } from "@/components/python/PythonRunner";
import { CodeFilesPanel } from "@/components/python/CodeFilesPanel";
import { listCodeFiles } from "@/app/code-files/actions";
import { CheatSheetButton } from "@/components/cheatsheet/CheatSheetButton";
import {
  CommitBar,
  type CommitBackend,
} from "@/components/assignments/CommitHistory";
import {
  commitProgram,
  getProgramCommitVersions,
  listProgramCommits,
} from "@/app/playground/commit-actions";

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
  pseudocode: "pseudocode",
};

const isDual = (language: string) => language === "pseudo_python";
const EMPTY_DUAL = packDual({ pseudo: "", python: "" });

/** Starter code when switching the language pill on an untouched editor. */
function starterFor(language: string): string {
  if (language === "python") return PYTHON_STARTER;
  if (language === "pseudocode") return PSEUDOCODE_STARTER;
  if (language === "pseudo_python") return PSEUDO_PYTHON_STARTER;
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
  { key: "charts", label: "Python charts", hint: "Data & charts with matplotlib", language: "python", code: PYTHON_CHART_STARTER },
  { key: "pygame", label: "pygame", hint: "A game window with a moving dot", language: "python", code: PYGAME_STARTER },
  { key: "pseudocode", label: "Pseudocode", hint: "AP CSP style, for planning", language: "pseudocode", code: PSEUDOCODE_STARTER },
  { key: "pseudo_python", label: "Pseudocode + Python", hint: "Side by side", language: "pseudo_python", code: PSEUDO_PYTHON_STARTER },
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
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  // The two panes of the side-by-side (pseudocode + Python) layout.
  const pseudoEdRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const pyEdRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);

  const [title, setTitle] = useState(initialProgram?.title ?? "");
  const [language, setLanguage] = useState(
    initialProgram?.language ?? defaultLanguage
  );
  // Mirrors codeRef for the commit bar's "uncommitted changes" check (the
  // editors stay uncontrolled; this is just a copy).
  const [liveCode, setLiveCode] = useState(
    () => initialProgram?.code ?? starterFor(defaultLanguage)
  );
  const commitBackend = useMemo<CommitBackend>(
    () => ({
      commit: (programId, message, code, restoredFromId) =>
        commitProgram(programId, message, code, language, restoredFromId),
      list: listProgramCommits,
      versions: getProgramCommitVersions,
    }),
    [language]
  );
  // A saved C# program opened in a Python-only course still shows its
  // own language in the picker.
  const languageOptions = PLAYGROUND_LANGUAGES.filter(
    (l) => allowCSharp || isCspLanguage(l.key) || l.key === language
  );
  const templates = [
    ...PYTHON_TEMPLATES,
    ...(allowCSharp ? CSHARP_TEMPLATES : []),
    {
      key: "blank",
      label: "Blank",
      hint: "Empty editor",
      language,
      code: isDual(language) ? EMPTY_DUAL : "",
    },
  ];

  /**
   * Replace the editor's buffer AND our cached ref in one go. When the
   * layout is about to change (one pane ↔ side by side) the editors
   * remount and read codeRef, so only the ref is updated.
   */
  function replaceEditorContents(next: string, nextLang: string = language) {
    setLiveCode(next);
    if (isDual(nextLang) !== isDual(language)) {
      codeRef.current = next;
      return;
    }
    if (isDual(language)) {
      const { pseudo, python } = unpackDual(next);
      pseudoEdRef.current?.setValue(pseudo);
      pyEdRef.current?.setValue(python);
    } else {
      editorRef.current?.setValue(next);
    }
    codeRef.current = next;
  }

  /** Re-pack both panes after an edit in either one. */
  function onDualChange() {
    const current = unpackDual(codeRef.current);
    codeRef.current = packDual({
      pseudo: pseudoEdRef.current?.getValue() ?? current.pseudo,
      python: pyEdRef.current?.getValue() ?? current.python,
    });
    setLiveCode(codeRef.current);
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
    setLiveCode(codeRef.current);
  }

  const [showTemplatePicker, setShowTemplatePicker] = useState(false);

  function newFrom(template: NewTemplate) {
    if (!confirm("Start a new program? Unsaved changes will be lost.")) return;
    replaceEditorContents(template.code, template.language);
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
      PYTHON_CHART_STARTER.trim(),
      PYGAME_STARTER.trim(),
      PSEUDOCODE_STARTER.trim(),
      PSEUDO_PYTHON_STARTER.trim(),
      EMPTY_DUAL.trim(),
    ];
    const savedSnapshot = loadedProgram?.code.trim();
    const isUntouched =
      current === "" ||
      knownStarters.includes(current) ||
      (savedSnapshot !== undefined && current === savedSnapshot);

    const starterForNext = starterFor(nextLang);

    if (isUntouched && !loadedProgram) {
      // Brand-new editor on a starter — silently swap to the other one.
      replaceEditorContents(starterForNext, nextLang);
      setLanguage(nextLang);
      return;
    }

    // Into or out of side by side within Python / pseudocode: carry the
    // code over to the matching pane instead of resetting it.
    if (
      (isDual(nextLang) || isDual(language)) &&
      isCspLanguage(nextLang) &&
      isCspLanguage(language)
    ) {
      let next: string;
      let lost = "";
      if (isDual(nextLang)) {
        next = packDual({
          pseudo: language === "pseudocode" ? codeRef.current : "",
          python: language === "python" ? codeRef.current : "",
        });
      } else {
        const halves = unpackDual(codeRef.current);
        const keepPseudo = nextLang === "pseudocode";
        next = keepPseudo ? halves.pseudo : halves.python;
        const dropped = keepPseudo ? halves.python : halves.pseudo;
        if (dropped.trim()) lost = keepPseudo ? "Python" : "pseudocode";
      }
      if (
        lost &&
        !confirm(`Switching removes your ${lost} side. Continue?`)
      ) {
        return;
      }
      replaceEditorContents(next, nextLang);
      setLanguage(nextLang);
      return;
    }

    // Saved program OR custom code — confirm before replacing.
    const flavour =
      PLAYGROUND_LANGUAGES.find((l) => l.key === nextLang)?.label ?? nextLang;
    const wantsReset = confirm(
      `Replace the editor with the ${flavour} starter code? Your current code will be lost.`
    );
    if (wantsReset) replaceEditorContents(starterForNext, nextLang);
    else if (isDual(language) !== isDual(nextLang)) {
      // Keeping the code across a layout change: one pane gets it all.
      replaceEditorContents(
        isDual(nextLang)
          ? packDual({ pseudo: "", python: codeRef.current })
          : unpackDual(codeRef.current).python,
        nextLang
      );
    }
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
                    {PLAYGROUND_LANGUAGES.find((l) => l.key === p.language)?.label ??
                      p.language}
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
            language={isCspLanguage(language) ? "python" : "csharp"}
          />
        </div>

        {loadedProgram && isOwnedByMe ? (
          <div className="mb-3">
            <CommitBar
              key={loadedProgram.id}
              submissionId={loadedProgram.id}
              ensureSubmission={async () => loadedProgram.id}
              code={liveCode}
              backend={commitBackend}
              language={MONACO_LANG[language] ?? "plaintext"}
              onRestore={(code, restoredLang) => {
                const nextLang = restoredLang ?? language;
                replaceEditorContents(code, nextLang);
                setLanguage(nextLang);
              }}
            />
          </div>
        ) : !loadedProgram ? (
          <p className="mb-3 text-xs text-wood-500">
            Save your program to turn on commits — named versions you can
            look back at and roll back to.
          </p>
        ) : null}

        {isDual(language) ? (
          <div
            className="grid grid-cols-1 lg:grid-cols-2 gap-3"
            key={`${loadedProgram?.id ?? "blank"}-dual`}
          >
            <PlaygroundPane
              label="Pseudocode"
              language="pseudocode"
              initialValue={() => unpackDual(codeRef.current).pseudo}
              onChange={onDualChange}
              editorRef={pseudoEdRef}
            />
            <PlaygroundPane
              label="Python"
              language="python"
              initialValue={() => unpackDual(codeRef.current).python}
              onChange={onDualChange}
              editorRef={pyEdRef}
            />
          </div>
        ) : (
          <PlaygroundPane
            key={`${loadedProgram?.id ?? "blank"}-single`}
            language={MONACO_LANG[language] ?? "plaintext"}
            initialValue={() => codeRef.current}
            onChange={onCodeChange}
            editorRef={editorRef}
          />
        )}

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
        {language === "pseudocode" ? (
          <p className="text-sm text-wood-500">
            Pseudocode is for planning, so it doesn&apos;t run. Switch to
            Pseudocode + Python to write the Python version next to it.
          </p>
        ) : isDual(language) || isPythonLanguage(language) ? (
          <>
            <div className="mb-4">
              {loadedProgram ? (
                <CodeFilesPanel
                  owner={{ kind: "program", id: loadedProgram.id }}
                  editable={isOwnedByMe}
                  title="Files"
                  emptyText="Add CSVs, images or sounds your program opens."
                  hint='Open them by name, like open("data.csv") or pygame.image.load("player.png").'
                />
              ) : (
                <p className="text-xs text-wood-500">
                  Save your program to add files it can open (CSVs, images,
                  sounds).
                </p>
              )}
            </div>
            <PythonRunner
              getCode={() =>
                isDual(language)
                  ? unpackDual(codeRef.current).python
                  : codeRef.current
              }
              getFiles={async () => {
                if (!loadedProgram) return [];
                const r = await listCodeFiles({
                  kind: "program",
                  id: loadedProgram.id,
                });
                return r.ok ? r.files : [];
              }}
            />
          </>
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

/**
 * One Monaco pane. Uncontrolled (the initial text is read once, on
 * mount) because a controlled value makes typing noticeably laggy; the
 * parent reads the text through onChange / editorRef.
 */
function PlaygroundPane({
  label,
  language,
  initialValue,
  onChange,
  editorRef,
}: {
  label?: string;
  language: string;
  initialValue: () => string;
  onChange: (value: string | undefined) => void;
  editorRef: React.MutableRefObject<MonacoEditor.IStandaloneCodeEditor | null>;
}) {
  const [defaultValue] = useState(initialValue);
  return (
    <div className="rounded-cozy border border-wood-200 overflow-hidden min-w-0">
      {(label || language === "pseudocode") && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-cream-100 border-b border-wood-100 text-xs text-wood-600">
          <span>{label ?? "Pseudocode"}</span>
          {language === "pseudocode" && (
            <PseudoSymbolButtons
              onInsert={(sym) => insertAtCursor(editorRef.current, sym)}
            />
          )}
        </div>
      )}
      <Editor
        height="440px"
        language={language}
        defaultValue={defaultValue}
        onChange={onChange}
        beforeMount={setupMonaco}
        onMount={(ed) => {
          editorRef.current = ed;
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
      />
    </div>
  );
}
