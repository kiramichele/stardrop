// Client-safe: block-coding (Blockly) helpers that don't need Blockly.
//
// A student with block coding turned on builds Python out of drag-and-drop
// blocks. What's stored is the generated Python — that's what runs, gets
// graded and shows in commit history — plus the block layout on a final
// comment line, so the blocks reload exactly as the student left them:
//
//   print('Hello')
//   #### BLOCKS ####
//   # {"blocks":{...}}
//
// Python ignores the comment. Anywhere the code is shown to people,
// stripBlocks() hides it.

export const BLOCKS_MARKER = "#### BLOCKS ####";

export type BlocksState = Record<string, unknown>;

export function packBlocks(python: string, state: BlocksState | null): string {
  const body = python.replace(/\s+$/, "");
  if (!state) return body + "\n";
  return `${body}\n\n${BLOCKS_MARKER}\n# ${JSON.stringify(state)}\n`;
}

export function unpackBlocks(stored: string): {
  python: string;
  blocks: BlocksState | null;
} {
  const text = stored.replace(/\r\n/g, "\n");
  const idx = text.lastIndexOf(`\n${BLOCKS_MARKER}\n# `);
  if (idx === -1) return { python: text, blocks: null };
  const json = text.slice(idx + BLOCKS_MARKER.length + 4).split("\n")[0];
  let blocks: BlocksState | null = null;
  try {
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === "object") blocks = parsed as BlocksState;
  } catch {
    blocks = null;
  }
  return { python: text.slice(0, idx).replace(/\s+$/, "") + "\n", blocks };
}

/** The code without the saved block layout, for showing to people. */
export function stripBlocks(stored: string): string {
  return stored.includes(BLOCKS_MARKER) ? unpackBlocks(stored).python : stored;
}
