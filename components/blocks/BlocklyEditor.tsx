"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Puzzle } from "lucide-react";
import { CodeEditor } from "@/components/editor/CodeEditor";
import type { BlocksState } from "@/lib/blocks";

/**
 * Drag-and-drop block coding that writes Python (Blockly). The student
 * builds with blocks; the Python those blocks make shows read-only next
 * to them, and that Python is what runs and gets turned in.
 */
export function BlocklyEditor({
  initialState,
  onChange,
  height = "72vh",
}: {
  initialState: BlocksState | null;
  /** Called after every edit with the Python and the block layout. */
  onChange: (python: string, state: BlocksState) => void;
  height?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const [python, setPython] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | null = null;

    (async () => {
      try {
        const mod = await import("@/lib/blockly/setup");
        if (disposed || !hostRef.current) return;
        const { Blockly, TOOLBOX, defineStardropBlocks, workspaceToPython } =
          mod;
        defineStardropBlocks();

        const ws = Blockly.inject(hostRef.current, {
          toolbox: TOOLBOX,
          renderer: "zelos",
          media: "/blockly/media/",
          sounds: false,
          trashcan: true,
          grid: { spacing: 24, length: 3, colour: "#e4ecf5", snap: true },
          zoom: { controls: true, wheel: false, startScale: 0.8 },
          move: { scrollbars: true, drag: true, wheel: true },
        });

        if (initialState) {
          try {
            Blockly.serialization.workspaces.load(initialState, ws);
          } catch {
            // A layout from an older version that won't load: start empty.
          }
        }

        const emit = () => {
          const code = workspaceToPython(ws);
          setPython(code);
          onChangeRef.current(
            code,
            Blockly.serialization.workspaces.save(ws) as BlocksState
          );
        };
        setPython(workspaceToPython(ws));
        ws.addChangeListener((e) => {
          if (e.isUiEvent || ws.isDragging()) return;
          emit();
        });

        // Blockly sizes itself once; keep it matched to the container.
        const ro = new ResizeObserver(() => Blockly.svgResize(ws));
        ro.observe(hostRef.current);
        setLoading(false);

        cleanup = () => {
          ro.disconnect();
          ws.dispose();
        };
      } catch {
        if (!disposed) {
          setFailed(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
    // The workspace is built once; later edits flow out through onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
      <div className="rounded-cozy-lg overflow-hidden border border-wood-200 shadow-cozy bg-white flex flex-col">
        <div className="flex items-center gap-2 px-4 py-2 bg-cream-100 border-b border-wood-100 text-xs text-wood-600">
          <Puzzle className="w-3.5 h-3.5" strokeWidth={2} />
          Blocks · drag from the categories on the left
        </div>
        <div className="relative" style={{ height }}>
          <div ref={hostRef} className="absolute inset-0" />
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-wood-500 bg-white">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading blocks…
            </div>
          )}
          {failed && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-terracotta-700 bg-white px-6 text-center">
              The blocks editor couldn&apos;t load. Refresh the page to try
              again.
            </div>
          )}
        </div>
      </div>
      <CodeEditor
        value={python}
        onChange={() => {}}
        readOnly
        height={height}
        language="python"
        fileName="main.py"
        languageLabel="Python made from your blocks"
      />
    </div>
  );
}
