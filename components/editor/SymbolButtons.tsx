"use client";

import type { editor } from "monaco-editor";
import { PSEUDO_SYMBOLS } from "@/lib/pseudocode";

/** Type `text` at the cursor (replacing any selection) as one undo step. */
export function insertAtCursor(
  ed: editor.IStandaloneCodeEditor | null,
  text: string
) {
  if (!ed) return;
  const selection = ed.getSelection();
  if (!selection) return;
  ed.executeEdits("symbol-button", [
    { range: selection, text, forceMoveMarkers: true },
  ]);
  ed.pushUndoStop();
  ed.focus();
}

/**
 * Small buttons for the pseudocode symbols students can't type on a
 * normal keyboard (←, ≠, ≤, ≥). `<-`, `!=`, `<=` and `>=` are fine too;
 * these just make the reference-sheet look easy.
 */
export function PseudoSymbolButtons({
  onInsert,
}: {
  onInsert: (symbol: string) => void;
}) {
  return (
    <span className="flex items-center gap-1">
      {PSEUDO_SYMBOLS.map(({ symbol, label }) => (
        <button
          key={symbol}
          type="button"
          title={`Insert ${label}`}
          aria-label={`Insert ${label}`}
          // Keep focus (and the cursor position) in the editor.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(symbol)}
          className="min-w-[1.75rem] rounded border border-wood-200 bg-cream-50 px-1.5 py-0.5 font-mono text-sm leading-none text-wood-800 hover:border-terracotta-300 hover:text-terracotta-700"
        >
          {symbol}
        </button>
      ))}
    </span>
  );
}
