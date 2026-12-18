"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, AlertCircle, Eraser } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea, Select, FieldHint } from "@/components/ui/Input";
import { UnitLessonPicker } from "@/components/assignments/UnitLessonPicker";
import { CollaborativeFields } from "@/components/assignments/CollaborativeFields";
import {
  updateAssignment,
  clearDueDatesForAllClasses,
} from "@/app/teacher/assignments/actions";
import { rubricMaxPoints, type Rubric } from "@/lib/rubrics";
import type { CollabConfig } from "@/lib/groups";
import {
  ASSIGNMENT_RUN_MODE_LABELS,
  assignmentRunModeOptions,
  resolveAssignmentRunMode,
} from "@/lib/playground";

type UnitOption = {
  id: string;
  title: string;
  lessons: { id: string; title: string }[];
};

interface AssignmentSettingsFormProps {
  assignmentId: string;
  type: string;
  initialTitle: string;
  initialInstructions: string;
  units: UnitOption[];
  initialLessonId: string | null;
  initialIsUnitQuiz: boolean;
  dueLocal: string;
  due1_5xLocal: string;
  due2xLocal: string;
  initialPoints: number;
  isTextual: boolean;
  initialMinimumWordCount: number | null;
  initialRubricId: string | null;
  rubrics: Rubric[];
  initialCodeRunMode: string;
  /** False in courses without the C#/Unity tools (CS Principles). */
  allowCSharp?: boolean;
  initialIsPractice: boolean;
  initialAutoPublishToStarhub: boolean;
  initialRequireCommit: boolean;
  isInteractive: boolean;
  hasInteractiveHtml: boolean;
  isCode: boolean;
  collabConfig: CollabConfig;
}

/**
 * The assignment "Settings" form — a client component (not a plain
 * `<form action={serverAction}>`) specifically so a save actually tells you
 * it worked, and any failure shows up on screen instead of vanishing.
 */
export function AssignmentSettingsForm({
  assignmentId,
  type,
  initialTitle,
  initialInstructions,
  units,
  initialLessonId,
  initialIsUnitQuiz,
  dueLocal,
  due1_5xLocal,
  due2xLocal,
  initialPoints,
  isTextual,
  initialMinimumWordCount,
  initialRubricId,
  rubrics,
  initialCodeRunMode,
  allowCSharp = true,
  initialIsPractice,
  initialAutoPublishToStarhub,
  initialRequireCommit,
  isInteractive,
  hasInteractiveHtml,
  isCode,
  collabConfig,
}: AssignmentSettingsFormProps) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // datetime-local inputs are fiddly to clear by hand — every segment
  // (month/day/year/hour/minute) needs backspacing individually, and if
  // any segment is left even partially filled the browser treats the
  // field as invalid and silently blocks the whole form from submitting.
  // These refs back a one-click "Clear" that sets the field to a clean
  // empty string instead.
  const dueDateRef = useRef<HTMLInputElement>(null);
  const due1_5xRef = useRef<HTMLInputElement>(null);
  const due2xRef = useRef<HTMLInputElement>(null);
  function clearDateField(ref: React.RefObject<HTMLInputElement | null>) {
    if (ref.current) ref.current.value = "";
  }

  // Separate from the main save transition — this hits every class this
  // assignment was given to immediately, not just the copy open here, so
  // it isn't part of the regular Save Changes flow.
  const [isClearingAll, startClearAll] = useTransition();
  const [clearAllStatus, setClearAllStatus] = useState<
    "idle" | "done" | "error"
  >("idle");
  const [clearAllResult, setClearAllResult] = useState<string | null>(null);

  function handleClearAllClasses() {
    if (
      !confirm(
        "Clear the due date (and both extended-time due dates) for every class this assignment was given to? This can't be undone."
      )
    ) {
      return;
    }
    setClearAllStatus("idle");
    setClearAllResult(null);
    startClearAll(async () => {
      const result = await clearDueDatesForAllClasses(assignmentId);
      if (result.ok) {
        clearDateField(dueDateRef);
        clearDateField(due1_5xRef);
        clearDateField(due2xRef);
        setClearAllStatus("done");
        setClearAllResult(
          `Cleared for ${result.count} ${result.count === 1 ? "class" : "classes"}.`
        );
        router.refresh();
      } else {
        setClearAllStatus("error");
        setClearAllResult(result.error);
      }
    });
  }

  function handleSubmit(formData: FormData) {
    setStatus("idle");
    setError(null);
    startTransition(async () => {
      const result = await updateAssignment(assignmentId, formData);
      if (result.ok) {
        setStatus("saved");
        // The page header, publish panel, etc. read the assignment fields
        // this form just changed — refresh so they pick up the new values
        // too, not just this form's own (uncontrolled) inputs.
        router.refresh();
        setTimeout(() => setStatus((s) => (s === "saved" ? "idle" : s)), 2500);
      } else {
        setStatus("error");
        setError(result.error);
      }
    });
  }

  return (
    <form action={handleSubmit} className="space-y-4">
      {/* Hidden so updateAssignment can gate the collaborative config
          to Code assignments (type isn't otherwise editable). */}
      <input type="hidden" name="type" value={type} />
      <div>
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          name="title"
          type="text"
          defaultValue={initialTitle}
          required
        />
      </div>
      <div>
        <Label htmlFor="instructions">Instructions</Label>
        <Textarea
          id="instructions"
          name="instructions"
          rows={5}
          defaultValue={initialInstructions}
        />
      </div>

      <UnitLessonPicker
        units={units}
        initialLessonId={initialLessonId}
        initialIsUnitQuiz={initialIsUnitQuiz}
      />

      <div>
        <div className="flex items-center justify-between">
          <Label htmlFor="due_date" className="mb-0">
            Due date
          </Label>
          <button
            type="button"
            onClick={() => clearDateField(dueDateRef)}
            className="text-xs text-wood-500 hover:text-terracotta-700 transition-colors mb-1.5"
          >
            Clear
          </button>
        </div>
        <Input
          ref={dueDateRef}
          id="due_date"
          name="due_date"
          type="datetime-local"
          defaultValue={dueLocal}
        />
        <FieldHint>
          Datetime pickers can be fiddly to clear by hand (every segment
          needs backspacing) — use Clear above instead if you want no due
          date.
        </FieldHint>
        <button
          type="button"
          onClick={handleClearAllClasses}
          disabled={isClearingAll}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-terracotta-700 hover:text-terracotta-800 transition-colors disabled:opacity-60"
        >
          <Eraser className="w-3.5 h-3.5" strokeWidth={2} />
          {isClearingAll
            ? "Clearing every class…"
            : "Clear due dates for every class"}
        </button>
        {clearAllResult && (
          <p
            className={`mt-1 flex items-center gap-1 text-xs ${
              clearAllStatus === "error" ? "text-terracotta-700" : "text-sage-700"
            }`}
          >
            {clearAllStatus === "error" ? (
              <AlertCircle className="w-3 h-3 flex-shrink-0" />
            ) : (
              <Check className="w-3 h-3 flex-shrink-0" strokeWidth={2.5} />
            )}
            {clearAllResult}
          </p>
        )}
      </div>
      <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
        <p className="text-sm font-medium text-wood-800 mb-2">
          Extended-time due dates{" "}
          <span className="text-wood-500 font-normal">(optional)</span>
        </p>
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="due_date_1_5x" className="text-xs mb-0">
                1.5× time
              </Label>
              <button
                type="button"
                onClick={() => clearDateField(due1_5xRef)}
                className="text-xs text-wood-500 hover:text-terracotta-700 transition-colors"
              >
                Clear
              </button>
            </div>
            <Input
              ref={due1_5xRef}
              id="due_date_1_5x"
              name="due_date_1_5x"
              type="datetime-local"
              defaultValue={due1_5xLocal}
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="due_date_2x" className="text-xs mb-0">
                2× (double) time
              </Label>
              <button
                type="button"
                onClick={() => clearDateField(due2xRef)}
                className="text-xs text-wood-500 hover:text-terracotta-700 transition-colors"
              >
                Clear
              </button>
            </div>
            <Input
              ref={due2xRef}
              id="due_date_2x"
              name="due_date_2x"
              type="datetime-local"
              defaultValue={due2xLocal}
            />
          </div>
        </div>
        <FieldHint>
          Students in an extended-time group are held to their group&apos;s
          date. Blank falls back to the regular due date.
        </FieldHint>
      </div>
      <div>
        <Label htmlFor="points">Points</Label>
        <Input
          id="points"
          name="points"
          type="number"
          min="0"
          step="0.5"
          defaultValue={initialPoints}
        />
      </div>
      {isTextual && (
        <div>
          <Label htmlFor="minimum_word_count">
            Minimum word count{" "}
            <span className="text-wood-500 font-normal">(optional)</span>
          </Label>
          <Input
            id="minimum_word_count"
            name="minimum_word_count"
            type="number"
            min="1"
            defaultValue={initialMinimumWordCount ?? ""}
          />
          <FieldHint>Leave blank for no minimum.</FieldHint>
        </div>
      )}
      <div>
        <Label htmlFor="rubric_id">
          Rubric <span className="text-wood-500 font-normal">(optional)</span>
        </Label>
        <Select
          id="rubric_id"
          name="rubric_id"
          defaultValue={initialRubricId ?? ""}
        >
          <option value="">No rubric (single score)</option>
          {rubrics.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} — {rubricMaxPoints(r.criteria)} pts
            </option>
          ))}
        </Select>
        <FieldHint>
          Per-criterion scoring during grading.{" "}
          <Link
            href="/teacher/rubrics"
            className="text-terracotta-700 hover:text-terracotta-800 underline"
            target="_blank"
          >
            Manage rubrics
          </Link>
        </FieldHint>
      </div>
      <div>
        <Label htmlFor="code_run_mode">
          Language &amp; run button{" "}
          <span className="text-wood-500 font-normal">
            (Code assignments only)
          </span>
        </Label>
        <Select
          id="code_run_mode"
          name="code_run_mode"
          defaultValue={initialCodeRunMode}
        >
          {assignmentRunModeOptions(
            allowCSharp,
            // Only a code assignment's own (possibly C#) mode is kept.
            isCode ? resolveAssignmentRunMode(initialCodeRunMode) : undefined
          ).map(
            (key) => (
              <option key={key} value={key}>
                {ASSIGNMENT_RUN_MODE_LABELS[key]}
              </option>
            )
          )}
        </Select>
        <FieldHint>
          Sets the editor&apos;s language and whether students get a Run
          button. Python runs right in the browser, including{" "}
          <code>turtle</code>, <code>matplotlib</code> charts and{" "}
          <code>pygame</code>. Changing it doesn&apos;t change code students
          have already started.
        </FieldHint>
      </div>

      {isCode && (
        <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              id="require_commit"
              name="require_commit"
              defaultChecked={initialRequireCommit}
              className="w-4 h-4 mt-0.5 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400"
            />
            <span>
              <Label htmlFor="require_commit" className="mb-0 cursor-pointer">
                Require a commit before submitting
              </Label>
              <p className="text-xs text-wood-500 mt-0.5">
                Students can&apos;t submit until they&apos;ve saved at least
                one commit (a named version) in their history. Doesn&apos;t
                apply to group work.
              </p>
            </span>
          </label>
        </div>
      )}

      <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            id="is_practice"
            name="is_practice"
            defaultChecked={initialIsPractice}
            className="w-4 h-4 mt-0.5 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400"
          />
          <span>
            <Label htmlFor="is_practice" className="mb-0 cursor-pointer">
              Practice — worth 0% of the grade
            </Label>
            <p className="text-xs text-wood-500 mt-0.5">
              Still graded normally (score + feedback), but left out of
              every average: Grades, gradebook views, analytics.
            </p>
          </span>
        </label>
      </div>

      <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            id="auto_publish_to_starhub"
            name="auto_publish_to_starhub"
            defaultChecked={initialAutoPublishToStarhub}
            className="w-4 h-4 mt-0.5 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400"
          />
          <span>
            <Label
              htmlFor="auto_publish_to_starhub"
              className="mb-0 cursor-pointer"
            >
              Auto-publish to Constellation on submit
            </Label>
            <p className="text-xs text-wood-500 mt-0.5">
              Submissions land on the student&apos;s public portfolio. For
              videos this only pre-fills their share toggle — students
              always choose for themselves.
            </p>
          </span>
        </label>
      </div>
      {isInteractive && !hasInteractiveHtml && (
        <FieldHint>
          Students won&apos;t see this even when published until the HTML
          file is uploaded above.
        </FieldHint>
      )}
      {isCode && <CollaborativeFields initial={collabConfig} />}

      {status === "error" && error && (
        <p className="flex items-start gap-1.5 text-sm text-terracotta-800 bg-terracotta-50 border border-terracotta-200 rounded-cozy px-3 py-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          {error}
        </p>
      )}

      <Button
        type="submit"
        size="sm"
        className="w-full"
        disabled={isPending}
      >
        {isPending ? "Saving…" : "Save changes"}
      </Button>
      {status === "saved" && (
        <p className="flex items-center justify-center gap-1.5 text-sm text-sage-700">
          <Check className="w-4 h-4" strokeWidth={2.5} />
          Saved changes
        </p>
      )}
    </form>
  );
}
