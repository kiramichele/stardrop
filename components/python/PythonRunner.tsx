"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  Loader2,
  Check,
  AlertTriangle,
  CornerDownLeft,
  Keyboard,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  PythonRun,
  PYGAME_CANVAS_ID,
  type RunStatus,
} from "@/lib/python/runner";
import type { CodeFile } from "@/lib/code-files";

/** Console output: text, or a chart image (`image` is a PNG data URL). */
type Chunk = { text: string; err: boolean; image?: string };
type Phase = "idle" | "running" | "listening" | "done";

const MAX_OUTPUT = 100_000;

/**
 * Run button + console (+ a canvas when the program uses turtle or
 * pygame) for Python. Everything runs in the student's browser.
 */
export function PythonRunner({
  getCode,
  getFiles,
}: {
  getCode: () => string;
  /** Uploaded files the program can open (fetched fresh each run). */
  getFiles?: () => Promise<CodeFile[]>;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [loading, setLoading] = useState<string | null>(null);
  const [status, setStatus] = useState<RunStatus | null>(null);
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [canvasKind, setCanvasKind] = useState<"turtle" | "pygame" | null>(
    null
  );
  const [title, setTitle] = useState<string | null>(null);
  const [inputPrompt, setInputPrompt] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState("");

  const runRef = useRef<PythonRun | null>(null);
  const inputResolve = useRef<((v: string | null) => void) | null>(null);
  const turtleRef = useRef<HTMLCanvasElement>(null);
  const pygameRef = useRef<HTMLCanvasElement>(null);
  const consoleRef = useRef<HTMLDivElement>(null);
  const pending = useRef<Chunk[]>([]);
  const flushQueued = useRef(false);

  useEffect(() => {
    return () => {
      inputResolve.current?.(null);
      runRef.current?.dispose();
    };
  }, []);

  // Keep the console scrolled to the newest line.
  useEffect(() => {
    const el = consoleRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chunks, inputPrompt]);

  /** Batch prints into one render per frame (tight print loops). */
  function pushOutput(text: string, err: boolean, image?: string) {
    if (!text && !image) return;
    pending.current.push({ text, err, image });
    if (flushQueued.current) return;
    flushQueued.current = true;
    requestAnimationFrame(() => {
      flushQueued.current = false;
      const incoming = pending.current;
      pending.current = [];
      setChunks((prev) => {
        const next = prev.slice();
        for (const c of incoming) {
          const last = next[next.length - 1];
          if (last && !last.image && !c.image && last.err === c.err) {
            next[next.length - 1] = { text: last.text + c.text, err: c.err };
          } else {
            next.push(c);
          }
        }
        // Keep the tail if a program prints forever.
        let total = next.reduce((n, c) => n + c.text.length, 0);
        while (total > MAX_OUTPUT && next.length > 0) {
          const over = total - MAX_OUTPUT;
          if (next[0].text.length <= over) {
            total -= next[0].text.length;
            next.shift();
          } else {
            next[0] = { ...next[0], text: next[0].text.slice(over) };
            total = MAX_OUTPUT;
          }
        }
        return next;
      });
    });
  }

  async function run() {
    inputResolve.current?.(null);
    inputResolve.current = null;
    runRef.current?.dispose();

    setChunks([]);
    pending.current = [];
    setStatus(null);
    setTitle(null);
    setInputPrompt(null);
    setPhase("running");

    const r = new PythonRun(
      getCode(),
      {
        onOutput: (text, stream) => pushOutput(text, stream === "err"),
        onInput: (prompt) =>
          new Promise<string | null>((resolve) => {
            inputResolve.current = resolve;
            setInputValue("");
            setInputPrompt(prompt);
          }),
        onLoading: setLoading,
        onCanvas: setCanvasKind,
        onListening: () => setPhase("listening"),
        onTitle: setTitle,
        onImage: (url) => pushOutput("", false, url),
        getFiles,
      },
      () => turtleRef.current,
      () => pygameRef.current
    );
    runRef.current = r;
    const result = await r.start();
    if (runRef.current !== r) return; // a newer run took over
    inputResolve.current = null;
    setInputPrompt(null);
    setLoading(null);
    setStatus(result);
    setPhase("done");
  }

  function stop() {
    inputResolve.current?.(null);
    inputResolve.current = null;
    setInputPrompt(null);
    runRef.current?.stop();
  }

  function submitInput() {
    const resolve = inputResolve.current;
    if (!resolve) return;
    inputResolve.current = null;
    setInputPrompt(null);
    resolve(inputValue);
  }

  const busy = phase === "running" || phase === "listening";
  const showConsole = phase !== "idle";
  const hasImages = chunks.some((c) => c.image);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {busy ? (
          <Button variant="secondary" onClick={stop}>
            <Square className="w-4 h-4" strokeWidth={2} />
            Stop
          </Button>
        ) : (
          <Button onClick={run} title="Run your Python program">
            <Play className="w-4 h-4" strokeWidth={2} />
            Run
          </Button>
        )}
        <StatusLabel
          phase={phase}
          loading={loading}
          status={status}
          canvasKind={canvasKind}
        />
      </div>

      {canvasKind && showConsole && (
        <div className="mb-3">
          {title && (
            <p className="text-xs font-medium text-wood-600 mb-1">{title}</p>
          )}
          {canvasKind === "turtle" ? (
            <canvas
              ref={turtleRef}
              tabIndex={0}
              className="block w-full max-w-[600px] rounded-cozy border border-wood-200 bg-white shadow-cozy outline-none focus:ring-2 focus:ring-terracotta-300"
            />
          ) : (
            <canvas
              id={PYGAME_CANVAS_ID}
              ref={pygameRef}
              tabIndex={0}
              onContextMenu={(e) => e.preventDefault()}
              className="block max-w-full rounded-cozy border border-wood-200 bg-black shadow-cozy outline-none focus:ring-2 focus:ring-terracotta-300"
            />
          )}
        </div>
      )}

      {showConsole ? (
        <div
          ref={consoleRef}
          className={`rounded-cozy bg-wood-900 text-cream-50 text-xs font-mono p-3 overflow-y-auto whitespace-pre-wrap break-words ${
            hasImages ? "max-h-[48rem]" : "max-h-80"
          }`}
          onClick={() =>
            consoleRef.current
              ?.querySelector<HTMLInputElement>("input")
              ?.focus()
          }
        >
          {chunks.length === 0 && !inputPrompt && phase === "done" && (
            <span className="italic text-wood-400">No output.</span>
          )}
          {chunks.map((c, i) =>
            c.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- generated chart (data URL)
              <img
                key={i}
                src={c.image}
                alt="Chart drawn by the program"
                className="block my-2 max-w-full rounded bg-white"
              />
            ) : (
              <span key={i} className={c.err ? "text-terracotta-300" : ""}>
                {c.text}
              </span>
            )
          )}
          {inputPrompt !== null && (
            <span className="inline-flex items-center gap-1 align-baseline">
              <input
                autoFocus
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    submitInput();
                  }
                }}
                aria-label={inputPrompt || "Program input"}
                className="bg-wood-800 text-cream-50 border-b border-honey-400 outline-none px-1 min-w-[12ch] font-mono text-xs"
              />
              <CornerDownLeft className="w-3 h-3 text-wood-400" />
            </span>
          )}
        </div>
      ) : (
        <div className="rounded-cozy border border-dashed border-wood-200 bg-cream-50 px-4 py-6 text-center text-sm text-wood-500">
          Output will appear here after you click Run.
        </div>
      )}
    </div>
  );
}

function StatusLabel({
  phase,
  loading,
  status,
  canvasKind,
}: {
  phase: Phase;
  loading: string | null;
  status: RunStatus | null;
  canvasKind: "turtle" | "pygame" | null;
}) {
  if (loading) {
    return (
      <span className="flex items-center gap-1.5 text-sm text-wood-600">
        <Loader2 className="w-4 h-4 animate-spin" />
        {loading}
        <span className="text-wood-400">(first run takes a few seconds)</span>
      </span>
    );
  }
  if (phase === "running") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-wood-600">
        <Loader2 className="w-4 h-4 animate-spin" />
        Running…
        {canvasKind === "pygame" && (
          <span className="text-wood-400">
            Click the game window to use the keyboard.
          </span>
        )}
      </span>
    );
  }
  if (phase === "listening") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-wood-600">
        <Keyboard className="w-4 h-4" />
        Listening for keys and clicks. Click the drawing first, then press
        Stop when you&apos;re done.
      </span>
    );
  }
  if (phase === "done" && status === "ok") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-sage-700">
        <Check className="w-4 h-4" />
        Finished
      </span>
    );
  }
  if (phase === "done" && status === "error") {
    return (
      <span className="flex items-center gap-1.5 text-sm text-terracotta-700">
        <AlertTriangle className="w-4 h-4" />
        Error, see below
      </span>
    );
  }
  if (phase === "done" && status === "stopped") {
    return <span className="text-sm text-wood-500">Stopped</span>;
  }
  return null;
}
