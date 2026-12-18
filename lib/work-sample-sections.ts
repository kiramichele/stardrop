// Client-safe: turn a work-sample snapshot into what to show — used by
// both the public /work/[token] page and its PDF, so they always match.

import {
  assignmentEditorKind,
  isRunnablePythonMode,
  resolveAssignmentRunMode,
} from "@/lib/playground";
import { unpackDual } from "@/lib/pseudocode";
import { BLOCKS_MARKER, stripBlocks } from "@/lib/blocks";
import type { WorkSampleSnapshot } from "@/lib/work-samples";

export type CodeSection = {
  label: string;
  /** Highlighting language: python, pseudocode, csharp. */
  language: string;
  code: string;
};

export type QA = { prompt: string; answer: string; correct?: boolean };

export type WorkSections = {
  code: CodeSection[];
  /** Python a viewer can run (null when not runnable). */
  runnablePython: string | null;
  builtWithBlocks: boolean;
  text: string | null;
  answers: QA[];
};

function flattenAnswers(data: unknown): QA[] {
  if (!data || typeof data !== "object") return [];
  const d = data as {
    responses?: unknown[];
    openResponses?: unknown[];
  };
  const out: QA[] = [];
  const read = (r: unknown, withCorrect: boolean) => {
    if (!r || typeof r !== "object") return;
    const o = r as Record<string, unknown>;
    const prompt = typeof o.prompt === "string" ? o.prompt : "";
    const raw =
      typeof o.answer === "string" && o.answer.trim() !== ""
        ? o.answer
        : o.value !== undefined && o.value !== null
          ? String(o.value)
          : "";
    if (!prompt && !raw) return;
    out.push({
      prompt: prompt || "Question",
      answer: raw || "(no answer)",
      correct:
        withCorrect && typeof o.is_correct === "boolean"
          ? o.is_correct
          : undefined,
    });
  };
  (d.responses ?? []).forEach((r) => read(r, true));
  (d.openResponses ?? []).forEach((r) => read(r, false));
  return out;
}

export function workSections(s: WorkSampleSnapshot): WorkSections {
  const sections: WorkSections = {
    code: [],
    runnablePython: null,
    builtWithBlocks: false,
    text: null,
    answers: [],
  };

  if (s.assignment.type === "code") {
    const mode = resolveAssignmentRunMode(s.assignment.codeRunMode);
    const kind = assignmentEditorKind(mode);
    sections.builtWithBlocks = s.content.includes(BLOCKS_MARKER);
    const content = stripBlocks(s.content);
    if (kind === "pseudo_python") {
      const { pseudo, python } = unpackDual(content);
      sections.code = [
        { label: "Pseudocode", language: "pseudocode", code: pseudo },
        { label: "Python", language: "python", code: python },
      ];
      if (mode === "pseudo_python") sections.runnablePython = python;
    } else {
      sections.code = [
        {
          label:
            kind === "python"
              ? "Python"
              : kind === "pseudocode"
                ? "Pseudocode"
                : "C#",
          language: kind,
          code: content,
        },
      ];
      if (isRunnablePythonMode(mode)) sections.runnablePython = content;
    }
    return sections;
  }

  sections.answers = flattenAnswers(s.structuredData);
  if (s.content.trim()) sections.text = s.content;
  return sections;
}
