"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Save, Send, Check, AlertCircle, Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CodeEditor, type PasteEvent } from "@/components/editor/CodeEditor";
import { CodeRunner } from "@/components/playground/CodeRunner";
import { PythonRunner } from "@/components/python/PythonRunner";
import { CheatSheetButton } from "@/components/cheatsheet/CheatSheetButton";
import {
  CommitBar,
  type CommitStatus,
} from "@/components/assignments/CommitHistory";
import {
  CSHARP_CONSOLE_STARTER,
  assignmentCheatSheetSection,
  assignmentEditorKind,
  assignmentLanguage,
  assignmentStarter,
  isRunnablePythonMode,
  type AssignmentRunMode,
} from "@/lib/playground";
import { packDual, unpackDual } from "@/lib/pseudocode";
import { packBlocks, stripBlocks, unpackBlocks } from "@/lib/blocks";
import { BlocklyEditor } from "@/components/blocks/BlocklyEditor";
import { CodeFilesPanel } from "@/components/python/CodeFilesPanel";
import { listCodeFiles } from "@/app/code-files/actions";
import { mergeCodeFiles, type CodeFile } from "@/lib/code-files";
import {
  ensureSubmission,
  saveDraft,
  submitAssignment,
  logPasteEvent,
} from "@/app/student/assignments/actions";

interface CodeAssignmentEditorProps {
  assignmentId: string;
  initialContent: string;
  initialStatus: "draft" | "submitted" | "graded";
  initialSubmissionId: string | null;
  starterCode?: string;
  /** Editor language + which Run button (if any) shows. */
  codeRunMode?: AssignmentRunMode;
  /** Block Submit until the student has made at least one commit. */
  requireCommit?: boolean;
  /** This student builds Python with drag-and-drop blocks (a per-student
   * scaffold the teacher turns on). Python assignments only. */
  blockMode?: boolean;
}

const AUTOSAVE_DEBOUNCE_MS = 1500;

export function CodeAssignmentEditor({
  assignmentId,
  initialContent,
  initialStatus,
  initialSubmissionId,
  starterCode,
  codeRunMode = "csharp",
  requireCommit = false,
  blockMode = false,
}: CodeAssignmentEditorProps) {
  const kind = assignmentEditorKind(codeRunMode);
  const isCsharp = kind === "csharp";
  // Starter for a brand-new submission: explicit prop wins, otherwise the
  // console boilerplate for C# (Unity practice lives in Unity Lab) and an
  // empty file for Python / pseudocode. Side-by-side answers store both
  // halves packed into one string (lib/pseudocode.ts).
  const resolvedStarter =
    starterCode ??
    assignmentStarter(codeRunMode) ??
    (isCsharp
      ? CSHARP_CONSOLE_STARTER
      : kind === "pseudo_python"
        ? packDual({ pseudo: "", python: "" })
        : "");
  // Blocks only when there's no typed Python to lose: an answer the
  // student already typed (before blocks were turned on) stays as text.
  const useBlocks =
    blockMode &&
    kind === "python" &&
    (initialContent.trim() === "" || unpackBlocks(initialContent).blocks !== null);
  const [code, setCode] = useState(() => {
    const start = initialContent || resolvedStarter;
    // Text editors never show a saved block layout.
    return useBlocks ? start : stripBlocks(start);
  });
  // Bumped when a commit is restored, so the blocks workspace reloads.
  const [blocksKey, setBlocksKey] = useState(0);
  const [status, setStatus] = useState(initialStatus);
  const [submissionId, setSubmissionId] = useState<string | null>(
    initialSubmissionId
  );
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSubmitting, startSubmit] = useTransition();
  const [commitStatus, setCommitStatus] = useState<CommitStatus>({
    commitCount: 0,
    hasUncommittedChanges: false,
  });
  const needsCommit = requireCommit && commitStatus.commitCount === 0;
  const [teacherFileCount, setTeacherFileCount] = useState(0);

  /** Teacher's starter files + the student's own (theirs win on name). */
  async function runFiles(): Promise<CodeFile[]> {
    const [fromTeacher, mine] = await Promise.all([
      listCodeFiles({ kind: "assignment", id: assignmentId }),
      submissionId
        ? listCodeFiles({ kind: "submission", id: submissionId })
        : Promise.resolve({ ok: true as const, files: [] as CodeFile[] }),
    ]);
    return mergeCodeFiles(
      fromTeacher.ok ? fromTeacher.files : [],
      mine.ok ? mine.files : []
    );
  }

  const filesPanel = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
      <div className={teacherFileCount ? "" : "hidden"}>
        <CodeFilesPanel
          owner={{ kind: "assignment", id: assignmentId }}
          title="Files from your teacher"
          onFilesChange={(f) => setTeacherFileCount(f.length)}
        />
      </div>
      <CodeFilesPanel
        owner={submissionId ? { kind: "submission", id: submissionId } : null}
        ensureOwner={async () => {
          const id = await ensureSub();
          return id ? { kind: "submission", id } : null;
        }}
        editable
        title="Your files"
        emptyText="Add CSVs, images or sounds your program opens."
        hint='Open them by name, like open("data.csv") or pygame.image.load("player.png").'
      />
    </div>
  );
  // Grading no longer locks editing — students can turn in a revision any
  // time, so `isLocked` stays false; `isGraded` just drives the copy below.
  const isLocked = false;
  const isGraded = status === "graded";

  const ensuredRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function ensureSub() {
    if (submissionId) return submissionId;
    if (ensuredRef.current) {
      await new Promise((r) => setTimeout(r, 50));
      return submissionId;
    }
    ensuredRef.current = true;
    try {
      const sub = await ensureSubmission(assignmentId);
      setSubmissionId(sub.id);
      return sub.id;
    } catch (err) {
      ensuredRef.current = false;
      throw err;
    }
  }

  useEffect(() => {
    if (isLocked) return;
    if (code === initialContent && status === initialStatus) return;

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      setSaveState("saving");
      try {
        const subId = await ensureSub();
        if (!subId) {
          setSaveState("error");
          setSaveError("Couldn't create draft");
          return;
        }
        const result = await saveDraft(subId, { content: code });
        if (result.ok) {
          setSaveState("saved");
          setTimeout(() => setSaveState("idle"), 1500);
        } else {
          setSaveState("error");
          setSaveError(result.error ?? "Save failed");
        }
      } catch (err) {
        setSaveState("error");
        setSaveError(err instanceof Error ? err.message : "Save failed");
      }
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  async function handlePaste(content: string, length: number) {
    if (isLocked) return;
    try {
      const subId = await ensureSub();
      if (subId) await logPasteEvent(subId, content, length);
    } catch {
      // best-effort
    }
  }

  function handleSubmit() {
    if (isLocked) return;
    startSubmit(async () => {
      setSaveError(null);
      try {
        const subId = await ensureSub();
        if (!subId) {
          setSaveError("Couldn't create submission");
          return;
        }
        const result = await submitAssignment(subId, { content: code });
        if (result.ok) {
          setStatus("submitted");
          setSaveState("saved");
        } else {
          setSaveError(result.error ?? "Turn-in failed");
        }
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : "Turn-in failed");
      }
    });
  }

  return (
    <div className="space-y-4">
      {isGraded && (
        <Card className="bg-sage-50 border-sage-200">
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-sage-700" strokeWidth={1.75} />
            <div>
              <p className="font-display text-base text-sage-900">Graded</p>
              <p className="text-sm text-sage-700">
                You can still edit and turn in a revision any time.
              </p>
            </div>
          </div>
        </Card>
      )}

      <div className="flex justify-end">
        <CheatSheetButton
          language={isCsharp ? "csharp" : "python"}
          section={assignmentCheatSheetSection(codeRunMode)}
        />
      </div>

      <CommitBar
        submissionId={submissionId}
        ensureSubmission={ensureSub}
        code={code}
        onRestore={(restored) => {
          setCode(useBlocks ? restored : stripBlocks(restored));
          setBlocksKey((k) => k + 1);
        }}
        onStatusChange={setCommitStatus}
        language={assignmentLanguage(codeRunMode)}
      />

      {useBlocks ? (
        <BlocklyEditor
          key={blocksKey}
          initialState={unpackBlocks(code).blocks}
          onChange={(python, state) => setCode(packBlocks(python, state))}
        />
      ) : kind === "pseudo_python" ? (
        <SideBySideEditors
          code={code}
          onChange={setCode}
          onPaste={(e) => handlePaste(e.content, e.length)}
          readOnly={isLocked}
        />
      ) : (
        <CodeEditor
          value={code}
          onChange={setCode}
          onPaste={(e) => handlePaste(e.content, e.length)}
          readOnly={isLocked}
          height="60vh"
          {...EDITOR_LABELS[kind]}
        />
      )}

      {codeRunMode === "csharp" && (
        <Card>
          <h3 className="font-display text-lg text-wood-900 mb-3">
            Try it out
          </h3>
          <CodeRunner getCode={() => code} runAs="csharp" />
        </Card>
      )}
      {isRunnablePythonMode(codeRunMode) && (
        <Card>
          <h3 className="font-display text-lg text-wood-900 mb-3">
            Try it out
          </h3>
          {filesPanel}
          <PythonRunner getCode={() => code} getFiles={runFiles} />
        </Card>
      )}
      {codeRunMode === "pseudo_python" && (
        <Card>
          <h3 className="font-display text-lg text-wood-900 mb-3">
            Try your Python
          </h3>
          {filesPanel}
          <PythonRunner
            getCode={() => unpackDual(code).python}
            getFiles={runFiles}
          />
        </Card>
      )}

      <div className="flex items-center justify-between gap-4">
        <div className="text-sm text-wood-500 min-h-[1.5rem]">
          {saveState === "saving" && (
            <span className="flex items-center gap-1.5">
              <Save className="w-3.5 h-3.5 animate-pulse" />
              Saving…
            </span>
          )}
          {saveState === "saved" && (
            <span className="flex items-center gap-1.5 text-sage-700">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
          {saveState === "error" && saveError && (
            <span className="flex items-center gap-1.5 text-terracotta-700">
              <AlertCircle className="w-3.5 h-3.5" />
              {saveError}
            </span>
          )}
          {saveState === "idle" && needsCommit && (
            <span className="text-wood-600">
              Make at least one commit before you submit.
            </span>
          )}
          {saveState === "idle" && !needsCommit && status !== "draft" && (
            <span className="text-wood-500">
              {status === "graded"
                ? "Changes are saved as a draft. Click Turn in again to update your Canvas link."
                : "Turned in. Keep editing, then click Turn in again to update your Canvas link."}
            </span>
          )}
        </div>

        <Button
          onClick={handleSubmit}
          disabled={isLocked || isSubmitting || needsCommit}
          title={needsCommit ? "Make a commit first" : undefined}
          size="lg"
        >
          <Send className="w-4 h-4" strokeWidth={2} />
          {isSubmitting
            ? "Turning in…"
            : status !== "draft"
              ? "Turn in again"
              : "Turn in"}
        </Button>
      </div>
    </div>
  );
}
const EDITOR_LABELS: Record<
  "csharp" | "python" | "pseudocode",
  { languageLabel: string; fileName: string; language: string }
> = {
  csharp: { languageLabel: "C#", fileName: "script.cs", language: "csharp" },
  python: { languageLabel: "Python", fileName: "main.py", language: "python" },
  pseudocode: {
    languageLabel: "AP CSP pseudocode",
    fileName: "pseudocode",
    language: "pseudocode",
  },
};

/**
 * Pseudocode on the left, Python on the right (stacked on narrow
 * screens). Both halves live in one packed string so saving, commits and
 * submitting work exactly as they do for a single file.
 */
export function SideBySideEditors({
  code,
  onChange,
  onPaste,
  readOnly,
  height = "60vh",
}: {
  code: string;
  onChange: (packed: string) => void;
  onPaste?: (e: PasteEvent) => void;
  readOnly?: boolean;
  height?: string;
}) {
  const { pseudo, python } = unpackDual(code);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <CodeEditor
        value={pseudo}
        onChange={(v) => onChange(packDual({ pseudo: v, python }))}
        onPaste={onPaste}
        readOnly={readOnly}
        height={height}
        {...EDITOR_LABELS.pseudocode}
      />
      <CodeEditor
        value={python}
        onChange={(v) => onChange(packDual({ pseudo, python: v }))}
        onPaste={onPaste}
        readOnly={readOnly}
        height={height}
        {...EDITOR_LABELS.python}
      />
    </div>
  );
}
