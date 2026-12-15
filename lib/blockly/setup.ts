// Client-only: Blockly toolbox, turtle blocks, and Python output tweaks.
// Loaded lazily by components/blocks/BlocklyEditor.tsx (Blockly needs
// the DOM), so it never ends up in a server bundle.

import * as Blockly from "blockly";
import { pythonGenerator, Order } from "blockly/python";

let defined = false;

/** Imports / setup lines the Python generator hoists to the top
 * (definitions_ is protected in Blockly's types but is the documented
 * way generators add imports). */
function define(gen: typeof pythonGenerator, key: string, line: string) {
  (gen as unknown as { definitions_: Record<string, string> }).definitions_[
    key
  ] = line;
}

const COLORS = [
  "red",
  "orange",
  "gold",
  "green",
  "blue",
  "purple",
  "pink",
  "brown",
  "black",
  "white",
].map((c) => [c, c] as [string, string]);

/** Register the custom blocks + generator tweaks (once per page). */
export function defineStardropBlocks() {
  if (defined) return;
  defined = true;

  // Students read this Python, so make it look like the Python we teach.
  pythonGenerator.INDENT = "    ";

  // input() instead of Blockly's text_prompt() helper function.
  const prompt = (
    block: Blockly.Block,
    gen: typeof pythonGenerator
  ): [string, Order] => {
    const msg =
      block.type === "text_prompt"
        ? pythonGenerator.quote_(block.getFieldValue("TEXT") ?? "")
        : gen.valueToCode(block, "TEXT", Order.NONE) || "''";
    let code = `input(${msg})`;
    if (block.getFieldValue("TYPE") === "NUMBER") code = `float(${code})`;
    return [code, Order.FUNCTION_CALL];
  };
  pythonGenerator.forBlock["text_prompt_ext"] = prompt;
  pythonGenerator.forBlock["text_prompt"] = prompt;

  const statement = { previousStatement: null, nextStatement: null };
  Blockly.common.defineBlocksWithJsonArray([
    {
      type: "turtle_forward",
      message0: "move forward %1",
      args0: [{ type: "input_value", name: "N", check: "Number" }],
      inputsInline: true,
      colour: 160,
      tooltip: "Move the turtle forward this many steps.",
      ...statement,
    },
    {
      type: "turtle_backward",
      message0: "move backward %1",
      args0: [{ type: "input_value", name: "N", check: "Number" }],
      inputsInline: true,
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_turn",
      message0: "turn %1 %2 degrees",
      args0: [
        {
          type: "field_dropdown",
          name: "DIR",
          options: [
            ["right ↻", "right"],
            ["left ↺", "left"],
          ],
        },
        { type: "input_value", name: "N", check: "Number" },
      ],
      inputsInline: true,
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_pen",
      message0: "pen %1",
      args0: [
        {
          type: "field_dropdown",
          name: "PEN",
          options: [
            ["up (stop drawing)", "penup"],
            ["down (draw)", "pendown"],
          ],
        },
      ],
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_color",
      message0: "set color %1",
      args0: [{ type: "field_dropdown", name: "COLOR", options: COLORS }],
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_pensize",
      message0: "pen size %1",
      args0: [{ type: "input_value", name: "N", check: "Number" }],
      inputsInline: true,
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_circle",
      message0: "draw circle, radius %1",
      args0: [{ type: "input_value", name: "N", check: "Number" }],
      inputsInline: true,
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_goto",
      message0: "go to x %1 y %2",
      args0: [
        { type: "input_value", name: "X", check: "Number" },
        { type: "input_value", name: "Y", check: "Number" },
      ],
      inputsInline: true,
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_fill",
      message0: "fill in the shape %1 %2",
      args0: [
        { type: "input_dummy" },
        { type: "input_statement", name: "DO" },
      ],
      colour: 160,
      tooltip: "Everything drawn inside gets filled with the color.",
      ...statement,
    },
    {
      type: "turtle_speed",
      message0: "speed %1",
      args0: [
        {
          type: "field_dropdown",
          name: "SPEED",
          options: [
            ["slow", "1"],
            ["normal", "6"],
            ["fast", "10"],
            ["instant", "0"],
          ],
        },
      ],
      colour: 160,
      ...statement,
    },
    {
      type: "turtle_write",
      message0: "write %1",
      args0: [{ type: "input_value", name: "TEXT" }],
      inputsInline: true,
      colour: 160,
      ...statement,
    },
    {
      type: "time_wait",
      message0: "wait %1 seconds",
      args0: [{ type: "input_value", name: "N", check: "Number" }],
      inputsInline: true,
      colour: 120,
      ...statement,
    },
  ]);

  const needTurtle = (gen: typeof pythonGenerator) => {
    define(gen, "import_turtle", "import turtle");
    define(gen, "turtle_t", "t = turtle.Turtle()");
  };
  const num = (
    block: Blockly.Block,
    gen: typeof pythonGenerator,
    name = "N",
    fallback = "0"
  ) => gen.valueToCode(block, name, Order.NONE) || fallback;

  const gens: Record<
    string,
    (block: Blockly.Block, gen: typeof pythonGenerator) => string
  > = {
    turtle_forward: (b, g) => `t.forward(${num(b, g)})\n`,
    turtle_backward: (b, g) => `t.backward(${num(b, g)})\n`,
    turtle_turn: (b, g) => `t.${b.getFieldValue("DIR")}(${num(b, g)})\n`,
    turtle_pen: (b) => `t.${b.getFieldValue("PEN")}()\n`,
    turtle_color: (b) => `t.color(${pythonGenerator.quote_(b.getFieldValue("COLOR"))})\n`,
    turtle_pensize: (b, g) => `t.pensize(${num(b, g, "N", "1")})\n`,
    turtle_circle: (b, g) => `t.circle(${num(b, g, "N", "50")})\n`,
    turtle_goto: (b, g) => `t.goto(${num(b, g, "X")}, ${num(b, g, "Y")})\n`,
    turtle_fill: (b, g) => {
      // Not a Python block, so the inside stays at the same indent level
      // between begin_fill() and end_fill().
      const first = b.getInputTargetBlock("DO");
      const body = first ? g.blockToCode(first) : "";
      return `t.begin_fill()\n${typeof body === "string" ? body : ""}t.end_fill()\n`;
    },
    turtle_speed: (b) => `t.speed(${b.getFieldValue("SPEED")})\n`,
    turtle_write: (b, g) =>
      `t.write(${g.valueToCode(b, "TEXT", Order.NONE) || "''"}, font=("Arial", 16, "normal"))\n`,
  };
  for (const [type, fn] of Object.entries(gens)) {
    pythonGenerator.forBlock[type] = (block, gen) => {
      needTurtle(gen as typeof pythonGenerator);
      return fn(block, gen as typeof pythonGenerator);
    };
  }
  pythonGenerator.forBlock["time_wait"] = (block, gen) => {
    define(gen as typeof pythonGenerator, "import_time", "import time");
    return `time.sleep(${gen.valueToCode(block, "N", Order.NONE) || "1"})\n`;
  };
}

const n = (value: number) => ({
  shadow: { type: "math_number", fields: { NUM: value } },
});
const t = (value: string) => ({
  shadow: { type: "text", fields: { TEXT: value } },
});

/** The block palette, grouped like the Python cheat sheet. */
export const TOOLBOX = {
  kind: "categoryToolbox",
  contents: [
    {
      kind: "category",
      name: "Output & input",
      colour: "#5b80a5",
      contents: [
        { kind: "block", type: "text_print", inputs: { TEXT: t("Hello!") } },
        {
          kind: "block",
          type: "text_prompt_ext",
          inputs: { TEXT: t("What's your name?") },
        },
      ],
    },
    {
      kind: "category",
      name: "Logic",
      colour: "#5b80a5",
      contents: [
        { kind: "block", type: "controls_if" },
        {
          kind: "block",
          type: "controls_if",
          extraState: { hasElse: true },
        },
        { kind: "block", type: "logic_compare" },
        { kind: "block", type: "logic_operation" },
        { kind: "block", type: "logic_negate" },
        { kind: "block", type: "logic_boolean" },
      ],
    },
    {
      kind: "category",
      name: "Loops",
      colour: "#5ba55b",
      contents: [
        { kind: "block", type: "controls_repeat_ext", inputs: { TIMES: n(4) } },
        { kind: "block", type: "controls_whileUntil" },
        {
          kind: "block",
          type: "controls_for",
          inputs: { FROM: n(1), TO: n(10), BY: n(1) },
        },
        { kind: "block", type: "controls_forEach" },
        { kind: "block", type: "controls_flow_statements" },
        { kind: "block", type: "time_wait", inputs: { N: n(1) } },
      ],
    },
    {
      kind: "category",
      name: "Math",
      colour: "#5b67a5",
      contents: [
        { kind: "block", type: "math_number" },
        {
          kind: "block",
          type: "math_arithmetic",
          inputs: { A: n(1), B: n(1) },
        },
        {
          kind: "block",
          type: "math_random_int",
          inputs: { FROM: n(1), TO: n(10) },
        },
        {
          kind: "block",
          type: "math_modulo",
          inputs: { DIVIDEND: n(10), DIVISOR: n(3) },
        },
        { kind: "block", type: "math_round" },
        { kind: "block", type: "math_single" },
      ],
    },
    {
      kind: "category",
      name: "Text",
      colour: "#5ba58c",
      contents: [
        { kind: "block", type: "text" },
        { kind: "block", type: "text_join" },
        { kind: "block", type: "text_length", inputs: { VALUE: t("abc") } },
      ],
    },
    {
      kind: "category",
      name: "Lists",
      colour: "#745ba5",
      contents: [
        { kind: "block", type: "lists_create_with" },
        { kind: "block", type: "lists_create_empty" },
        { kind: "block", type: "lists_length" },
        { kind: "block", type: "lists_isEmpty" },
        { kind: "block", type: "lists_getIndex" },
        { kind: "block", type: "lists_setIndex" },
      ],
    },
    {
      kind: "category",
      name: "Turtle",
      colour: "#2a9d8f",
      contents: [
        { kind: "block", type: "turtle_forward", inputs: { N: n(100) } },
        { kind: "block", type: "turtle_backward", inputs: { N: n(100) } },
        { kind: "block", type: "turtle_turn", inputs: { N: n(90) } },
        { kind: "block", type: "turtle_pen" },
        { kind: "block", type: "turtle_color" },
        { kind: "block", type: "turtle_pensize", inputs: { N: n(3) } },
        { kind: "block", type: "turtle_circle", inputs: { N: n(50) } },
        { kind: "block", type: "turtle_goto", inputs: { X: n(0), Y: n(0) } },
        { kind: "block", type: "turtle_fill" },
        { kind: "block", type: "turtle_speed" },
        { kind: "block", type: "turtle_write", inputs: { TEXT: t("Hi!") } },
      ],
    },
    { kind: "sep" },
    {
      kind: "category",
      name: "Variables",
      colour: "#a55b80",
      custom: "VARIABLE",
    },
    {
      kind: "category",
      name: "Functions",
      colour: "#995ba5",
      custom: "PROCEDURE",
    },
  ],
};

/** Python for the whole workspace. */
export function workspaceToPython(ws: Blockly.Workspace): string {
  return pythonGenerator.workspaceToCode(ws);
}

export { Blockly };
