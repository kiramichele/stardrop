// Client-safe: playground types + the assignment-level CodeRunMode union.
// Server queries / shim live in lib/playground-server.ts.

import { packDual } from "@/lib/pseudocode";

/**
 * Which run button shows under a code assignment / in the playground.
 *
 * "both" is a legacy value from an earlier two-button design — when we
 * see it in the database, we resolve it to "unity" (this is a Unity-
 * focused class). It's no longer offered as a form option.
 */
export type CodeRunMode = "none" | "csharp" | "unity" | "both";

export function isCodeRunMode(value: string): value is CodeRunMode {
  return (
    value === "none" || value === "csharp" || value === "unity" || value === "both"
  );
}

/** What kind of run button the UI should show. null = no button. */
export type RunAs = "csharp" | "unity";

/** Map a stored CodeRunMode to the single run action it produces. */
export function resolveRunAs(mode: CodeRunMode): RunAs | null {
  if (mode === "none") return null;
  if (mode === "csharp") return "csharp";
  return "unity"; // "unity" or legacy "both"
}

/**
 * What a code assignment runs as. C# runs on the Piston server; Python
 * runs in the student's browser (Pyodide). "none" / "python_none" are
 * submission-only, and only pick the editor's language. "pseudocode" is
 * AP CSP-style pseudocode, turned in but never run; "pseudo_python" is
 * pseudocode and Python side by side (both halves packed into one stored
 * string, see lib/pseudocode.ts), with a Run button for the Python. Any
 * stored 'unity' / legacy 'both' value is treated as C# (Unity practice
 * lives in Unity Lab).
 */
export type AssignmentRunMode =
  | "csharp"
  | "none"
  | "python"
  | "python_turtle"
  | "python_matplotlib"
  | "python_none"
  | "pseudocode"
  | "pseudo_python";

const ASSIGNMENT_RUN_MODES: readonly string[] = [
  "csharp",
  "none",
  "python",
  "python_turtle",
  "python_matplotlib",
  "python_none",
  "pseudocode",
  "pseudo_python",
];

/** Plain-Python modes with a Run button. turtle / matplotlib run exactly
 * like "python"; they differ in starter code and cheat-sheet section. */
const RUNNABLE_PYTHON_MODES: readonly AssignmentRunMode[] = [
  "python",
  "python_turtle",
  "python_matplotlib",
];

export function isRunnablePythonMode(mode: AssignmentRunMode): boolean {
  return RUNNABLE_PYTHON_MODES.includes(mode);
}

export function resolveAssignmentRunMode(
  stored: string | null | undefined
): AssignmentRunMode {
  return stored && ASSIGNMENT_RUN_MODES.includes(stored)
    ? (stored as AssignmentRunMode)
    : "csharp";
}

/** The editor setup an assignment uses. */
export type AssignmentEditorKind =
  | "csharp"
  | "python"
  | "pseudocode"
  | "pseudo_python";

export function assignmentEditorKind(
  mode: AssignmentRunMode
): AssignmentEditorKind {
  if (isRunnablePythonMode(mode) || mode === "python_none") return "python";
  if (mode === "pseudocode" || mode === "pseudo_python") return mode;
  return "csharp";
}

/**
 * Highlighting language for the stored text (diffs, Constellation).
 * Packed side-by-side answers highlight as Python, since their marker
 * lines are Python comments.
 */
export function assignmentLanguage(
  mode: AssignmentRunMode
): "python" | "csharp" | "pseudocode" {
  const kind = assignmentEditorKind(mode);
  return kind === "pseudo_python" ? "python" : kind;
}

export function assignmentHasRunButton(mode: AssignmentRunMode): boolean {
  return (
    mode === "csharp" || isRunnablePythonMode(mode) || mode === "pseudo_python"
  );
}

/** Code a student starts from on a new submission, or null for the
 * editor's default (C# console boilerplate / empty). */
export function assignmentStarter(mode: AssignmentRunMode): string | null {
  if (mode === "python_turtle") return PYTHON_TURTLE_STARTER;
  if (mode === "python_matplotlib") return PYTHON_CHART_STARTER;
  return null;
}

/**
 * The code a student (or a group's shared document) starts from: the
 * teacher's starter code when there is one, otherwise the mode's default.
 * Side-by-side code is packed (lib/pseudocode.ts).
 */
export function initialAssignmentCode(
  mode: AssignmentRunMode,
  teacherStarter?: string | null
): string {
  if (teacherStarter && teacherStarter.trim()) return teacherStarter;
  const kind = assignmentEditorKind(mode);
  return (
    assignmentStarter(mode) ??
    (kind === "csharp"
      ? CSHARP_CONSOLE_STARTER
      : kind === "pseudo_python"
        ? packDual({ pseudo: "", python: "" })
        : "")
  );
}

/** Cheat-sheet section the editor's Cheat sheet button opens to. */
export function assignmentCheatSheetSection(
  mode: AssignmentRunMode
): string | undefined {
  if (mode === "python_turtle") return "py-turtle";
  if (mode === "python_matplotlib") return "py-data";
  if (mode === "pseudocode" || mode === "pseudo_python") return "py-pseudocode";
  return undefined;
}

/** Labels for the assignment-form select. */
export const ASSIGNMENT_RUN_MODE_LABELS: Record<AssignmentRunMode, string> = {
  python: "Python, with a Run button",
  python_turtle: "Python + turtle (drawing), with a Run button",
  python_matplotlib: "Python + matplotlib (data & charts), with a Run button",
  python_none: "Python, submission only (no Run button)",
  pseudocode: "Pseudocode (AP CSP style), submission only",
  pseudo_python: "Pseudocode + Python side by side, with a Run button",
  csharp: "C#, with a Run button",
  none: "C#, submission only (no Run button)",
};

/**
 * Options for the form. Courses without the C#/Unity tools (CS
 * Principles) get only Python and pseudocode — plus the assignment's
 * current mode, so editing an older C# assignment never silently changes
 * it.
 */
export function assignmentRunModeOptions(
  allowCSharp: boolean,
  current?: AssignmentRunMode
): AssignmentRunMode[] {
  const csp: AssignmentRunMode[] = [
    "python",
    "python_turtle",
    "python_matplotlib",
    "python_none",
    "pseudocode",
    "pseudo_python",
  ];
  const cs: AssignmentRunMode[] = ["csharp", "none"];
  if (allowCSharp) return [...cs, ...csp];
  return current && !csp.includes(current) ? [...csp, current] : csp;
}

/** A row from playground_programs. */
export type PlaygroundProgram = {
  id: string;
  user_id: string;
  title: string;
  language: string;
  code: string;
  created_at: string;
  updated_at: string;
};

/**
 * Languages the playground / Monaco editor offers.
 *
 * Two flavours of C# — the underlying Monaco / Shiki / Piston language
 * is plain "csharp" for both. The split is purely UX: "C#" defaults to
 * the console boilerplate, "C# (Unity)" defaults to the MonoBehaviour
 * one. Stored on programs.language so the sidebar pill can show which
 * flavour the student chose.
 */
export const PLAYGROUND_LANGUAGES: { key: string; label: string }[] = [
  { key: "python", label: "Python" },
  { key: "pseudocode", label: "Pseudocode" },
  { key: "pseudo_python", label: "Pseudocode + Python" },
  { key: "csharp", label: "C#" },
  { key: "csharp_unity", label: "C# (Unity)" },
];

export function isPythonLanguage(language: string): boolean {
  return language === "python";
}

/**
 * The CS Principles languages: Python, pseudocode, and the two side by
 * side ("pseudo_python", stored packed; see lib/pseudocode.ts).
 */
export function isCspLanguage(language: string): boolean {
  return (
    language === "python" ||
    language === "pseudocode" ||
    language === "pseudo_python"
  );
}

/** Python starters for the Playground's New menu. */
export const PYTHON_STARTER = `# Your Python program
name = input("What's your name? ")
print("Hello, " + name + "!")
`;

export const PYTHON_TURTLE_STARTER = `import turtle

t = turtle.Turtle()
t.shape("turtle")
t.color("teal", "lightblue")

t.begin_fill()
for i in range(5):
    t.forward(120)
    t.right(144)
t.end_fill()

turtle.done()
`;

export const PYTHON_CHART_STARTER = `import matplotlib.pyplot as plt

days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
steps = [4200, 6100, 5300, 8000, 7200]

plt.bar(days, steps, color="teal")
plt.title("Steps this week")
plt.xlabel("Day")
plt.ylabel("Steps")
plt.show()
`;

export const PYGAME_STARTER = `import pygame

pygame.init()
screen = pygame.display.set_mode((480, 360))
pygame.display.set_caption("My game")
clock = pygame.time.Clock()

x, y = 240, 180
running = True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT:
            running = False

    keys = pygame.key.get_pressed()
    if keys[pygame.K_LEFT]:
        x -= 4
    if keys[pygame.K_RIGHT]:
        x += 4
    if keys[pygame.K_UP]:
        y -= 4
    if keys[pygame.K_DOWN]:
        y += 4

    screen.fill((30, 30, 60))
    pygame.draw.circle(screen, (255, 200, 80), (x, y), 20)
    pygame.display.flip()
    clock.tick(60)

pygame.quit()
`;

// =============================================================
// Starter templates
// =============================================================

/** Plain console C# — used when the run mode is "csharp" only. */
export const CSHARP_CONSOLE_STARTER = `using System;

class Program
{
    static void Main()
    {
        // your code goes here
    }
}
`;

/** Unity MonoBehaviour boilerplate — Start + Update lifecycle. */
export const CSHARP_UNITY_STARTER = `using UnityEngine;

public class NewBehaviourScript : MonoBehaviour
{
    // Start is called once before the first frame update
    void Start()
    {
        // runs once when the GameObject is loaded
    }

    // Update is called once per frame
    void Update()
    {
        // runs every frame while the GameObject is enabled
    }
}
`;

/**
 * Pick a starter for a new code buffer. The playground language key
 * decides first (csharp → console, csharp_unity → Unity); otherwise we
 * fall back to the assignment's run mode.
 */
export function starterCodeFor(
  language: string,
  runMode: CodeRunMode = "both"
): string {
  if (language === "csharp_unity") return CSHARP_UNITY_STARTER;
  if (language !== "csharp") return "";
  // language === "csharp" (plain console flavour OR an assignment, which
  // doesn't have a language picker). Run mode decides for assignments.
  if (runMode === "csharp") return CSHARP_CONSOLE_STARTER;
  return CSHARP_UNITY_STARTER;
}
