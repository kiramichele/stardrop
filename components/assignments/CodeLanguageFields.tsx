"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Wand2 } from "lucide-react";
import { Label, Select } from "@/components/ui/Input";
import { CodeEditor } from "@/components/editor/CodeEditor";
import { SideBySideEditors } from "@/components/assignments/CodeAssignmentEditor";
import {
  ASSIGNMENT_RUN_MODE_LABELS,
  assignmentEditorKind,
  assignmentStarter,
  type AssignmentRunMode,
} from "@/lib/playground";
import { isPackedDual, packDual, unpackDual } from "@/lib/pseudocode";

const SINGLE_EDITOR: Record<
  "csharp" | "python" | "pseudocode",
  { languageLabel: string; fileName: string; language: string }
> = {
  csharp: { languageLabel: "C#", fileName: "Program.cs", language: "csharp" },
  python: { languageLabel: "Python", fileName: "main.py", language: "python" },
  pseudocode: {
    languageLabel: "AP CSP pseudocode",
    fileName: "pseudocode",
    language: "pseudocode",
  },
};

/**
 * "Language & run button" select plus an optional starter-code editor for
 * code assignments. Posts `code_run_mode` and `starter_code` (side-by-side
 * starters packed into one string, like student answers).
 */
export function CodeLanguageFields({
  options,
  defaultMode,
  defaultStarter = "",
  label,
  hint,
}: {
  options: AssignmentRunMode[];
  defaultMode: AssignmentRunMode;
  defaultStarter?: string;
  label: ReactNode;
  hint?: ReactNode;
}) {
  const [mode, setMode] = useState<AssignmentRunMode>(
    options.includes(defaultMode) ? defaultMode : options[0]
  );
  const initiallyDual = isPackedDual(defaultStarter);
  // One-file starter, and the packed two-pane starter, kept separately so
  // switching layouts back and forth doesn't lose either.
  const [single, setSingle] = useState(initiallyDual ? "" : defaultStarter);
  const [dual, setDual] = useState(
    initiallyDual ? defaultStarter : packDual({ pseudo: "", python: "" })
  );
  const [open, setOpen] = useState(defaultStarter.trim() !== "");

  const kind = assignmentEditorKind(mode);
  const isDual = kind === "pseudo_python";
  const halves = unpackDual(dual);
  const posted = isDual
    ? halves.pseudo.trim() || halves.python.trim()
      ? dual
      : ""
    : single;
  const example = assignmentStarter(mode);

  function changeMode(next: AssignmentRunMode) {
    const nextKind = assignmentEditorKind(next);
    // Carry code across the one-pane / two-pane switch when the other
    // layout is still empty.
    if (nextKind === "pseudo_python" && !isDual && single.trim()) {
      if (!halves.pseudo.trim() && !halves.python.trim()) {
        setDual(
          packDual(
            kind === "pseudocode"
              ? { pseudo: single, python: "" }
              : { pseudo: "", python: single }
          )
        );
      }
    } else if (nextKind !== "pseudo_python" && isDual && !single.trim()) {
      setSingle(nextKind === "pseudocode" ? halves.pseudo : halves.python);
    }
    setMode(next);
  }

  return (
    <div>
      <Label htmlFor="code_run_mode">{label}</Label>
      <Select
        id="code_run_mode"
        name="code_run_mode"
        value={mode}
        onChange={(e) => changeMode(e.target.value as AssignmentRunMode)}
      >
        {options.map((key) => (
          <option key={key} value={key}>
            {ASSIGNMENT_RUN_MODE_LABELS[key]}
          </option>
        ))}
      </Select>
      {hint && <p className="mt-1 text-xs text-wood-500">{hint}</p>}

      <input type="hidden" name="starter_code" value={posted} />

      <div className="mt-3 rounded-cozy border border-wood-200 bg-cream-50">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="w-full flex items-center gap-1.5 px-3 py-2 text-left text-sm font-medium text-wood-800 hover:bg-cream-100 rounded-cozy"
        >
          {open ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronRight className="w-4 h-4" />
          )}
          Starter code
          <span className="font-normal text-wood-500">
            {posted.trim() ? "· set" : "(optional)"}
          </span>
        </button>
        {open && (
          <div className="px-3 pb-3 space-y-2">
            <p className="text-xs text-wood-600">
              Every student&apos;s first draft starts with this code (a group
              shares one copy). Changing it later doesn&apos;t touch work
              students have already started.
              {example
                ? " Leave it empty to start them with the example program."
                : kind === "csharp"
                  ? " Leave it empty for the usual C# console template."
                  : " Leave it empty for a blank editor."}
            </p>
            {isDual ? (
              <SideBySideEditors code={dual} onChange={setDual} height="260px" />
            ) : (
              <CodeEditor
                key={kind}
                value={single}
                onChange={setSingle}
                height="260px"
                {...SINGLE_EDITOR[kind]}
              />
            )}
            {example && !single.trim() && (
              <button
                type="button"
                onClick={() => setSingle(example)}
                className="inline-flex items-center gap-1 text-xs text-terracotta-700 hover:underline"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Start from the example program
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
