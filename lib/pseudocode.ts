// Client-safe: AP CSP-style pseudocode support. Pseudocode isn't run;
// students write it and turn it in, on its own or side by side with
// Python.
//
// A side-by-side answer keeps both halves in the one text field that
// submissions, commits, group docs and Playground programs already store,
// with a marker line before each half. The markers are Python comments,
// so the packed text still reads (and highlights) sensibly anywhere the
// raw string shows up, like commit diffs.

export const PSEUDO_MARKER = "#### PSEUDOCODE ####";
export const PYTHON_MARKER = "#### PYTHON ####";

export type DualCode = { pseudo: string; python: string };

/** Combine both halves into one stored string. */
export function packDual({ pseudo, python }: DualCode): string {
  return `${PSEUDO_MARKER}\n${pseudo}\n${PYTHON_MARKER}\n${python}`;
}

/** Split a stored string back into its halves. Plain text (no markers)
 * is treated as Python, so older or teacher-written code still opens. */
export function unpackDual(stored: string): DualCode {
  const text = stored.replace(/\r\n/g, "\n");
  if (!text.startsWith(PSEUDO_MARKER + "\n")) {
    return { pseudo: "", python: text };
  }
  const start = PSEUDO_MARKER.length + 1;
  const sep = `\n${PYTHON_MARKER}\n`;
  const idx = text.indexOf(sep, start);
  if (idx === -1) return { pseudo: text.slice(start), python: "" };
  return {
    pseudo: text.slice(start, idx),
    python: text.slice(idx + sep.length),
  };
}

/** True when a stored string is a packed side-by-side answer. */
export function isPackedDual(stored: string): boolean {
  return stored.replace(/\r\n/g, "\n").startsWith(PSEUDO_MARKER + "\n");
}

/** Symbols students can't easily type, offered as insert buttons. */
export const PSEUDO_SYMBOLS: { symbol: string; label: string }[] = [
  { symbol: "←", label: "Assign (←)" },
  { symbol: "≠", label: "Not equal (≠)" },
  { symbol: "≤", label: "Less than or equal (≤)" },
  { symbol: "≥", label: "Greater than or equal (≥)" },
];

/** Words the AP CSP reference sheet uses; highlighted in the editor. */
export const PSEUDO_KEYWORDS = [
  "IF",
  "ELSE",
  "REPEAT",
  "TIMES",
  "UNTIL",
  "FOR",
  "EACH",
  "IN",
  "PROCEDURE",
  "RETURN",
  "AND",
  "OR",
  "NOT",
  "MOD",
];

export const PSEUDO_BUILTINS = [
  "DISPLAY",
  "INPUT",
  "RANDOM",
  "INSERT",
  "APPEND",
  "REMOVE",
  "LENGTH",
  "MOVE_FORWARD",
  "ROTATE_LEFT",
  "ROTATE_RIGHT",
  "CAN_MOVE",
];

export const PSEUDOCODE_STARTER = `total ← 0
REPEAT 5 TIMES
{
    total ← total + 1
}
DISPLAY(total)
`;

export const PSEUDO_PYTHON_STARTER = packDual({
  pseudo: PSEUDOCODE_STARTER,
  python: `total = 0
for i in range(5):
    total = total + 1
print(total)
`,
});
