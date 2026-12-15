"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Save, Send, Check, AlertCircle, Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { CodeRunner } from "@/components/playground/CodeRunner";
import { PythonRunner } from "@/components/python/PythonRunner";
import { CheatSheetButton } from "@/components/cheatsheet/CheatSheetButton";
import {
  CommitBar,
  type CommitStatus,
} from "@/components/assignments/CommitHistory";
import {
  CSHARP_CONSOLE_STARTER,
  assignmentLanguage,
  type AssignmentRunMode,
} from "@/lib/playground";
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
}: CodeAssignmentEditorProps) {
  const isPython = assignmentLanguage(codeRunMode) === "python";
  // Starter for a brand-new submission: explicit prop wins, otherwise the
  // console boilerplate for C# (Unity practice lives in Unity Lab) and an
  // empty file for Python.
  const resolvedStarter =
    starterCode ?? (isPython ? "" : CSHARP_CONSOLE_STARTER);
  const [code, setCode] = useState(initialContent || resolvedStarter);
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
          setSaveError(result.error ?? "Submit failed");
        }
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : "Submit failed");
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
        <CheatSheetButton language={isPython ? "python" : "csharp"} />
      </div>

      <CommitBar
        submissionId={submissionId}
        ensureSubmission={ensureSub}
        code={code}
        onRestore={setCode}
        onStatusChange={setCommitStatus}
        language={isPython ? "python" : "csharp"}
      />

      <CodeEditor
        value={code}
        onChange={setCode}
        onPaste={(e) => handlePaste(e.content, e.length)}
        readOnly={isLocked}
        height="60vh"
        languageLabel={isPython ? "Python" : "C#"}
        fileName={isPython ? "main.py" : "script.cs"}
        language={isPython ? "python" : "csharp"}
      />

      {codeRunMode === "csharp" && (
        <Card>
          <h3 className="font-display text-lg text-wood-900 mb-3">
            Try it out
          </h3>
          <CodeRunner getCode={() => code} runAs="csharp" />
        </Card>
      )}
      {codeRunMode === "python" && (
        <Card>
          <h3 className="font-display text-lg text-wood-900 mb-3">
            Try it out
          </h3>
          <PythonRunner getCode={() => code} />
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
                ? "Graded — changes are saved as a draft. Click Re-submit to turn it in."
                : "Submitted — changes will save and update your submission."}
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
            ? "Submitting…"
            : status !== "draft"
              ? "Re-submit"
              : "Submit"}
        </Button>
      </div>
    </div>
  );
}