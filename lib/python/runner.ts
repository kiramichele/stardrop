"use client";

// Browser-only Python: Pyodide (CPython compiled to WebAssembly) loaded
// from the jsDelivr CDN the first time someone presses Run. Student code
// never touches our server. The Python side of the runtime lives in
// public/python/ (_stardrop.py rewrites programs so loops/input/sleep
// don't freeze the page; turtle.py draws on a canvas).

import { TurtleCanvas } from "./turtle-canvas";
import type { CodeFile } from "@/lib/code-files";

const PYODIDE_VERSION = "314.0.8";
const INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
/** Bump when public/python/*.py changes, to dodge stale caches. */
const RUNTIME_VERSION = "2";

/** The canvas pygame draws into. SDL reads keys from this element. */
export const PYGAME_CANVAS_ID = "sd-python-canvas";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Pyodide = any;

declare global {
  interface Window {
    loadPyodide?: (opts: { indexURL: string }) => Promise<Pyodide>;
  }
}

let pyodidePromise: Promise<Pyodide> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${src}"]`
    );
    if (existing && window.loadPyodide) return resolve();
    const s = existing ?? document.createElement("script");
    s.src = src;
    s.async = true;
    s.addEventListener("load", () => resolve(), { once: true });
    s.addEventListener(
      "error",
      () => reject(new Error("Couldn't download Python. Check your connection.")),
      { once: true }
    );
    if (!existing) document.head.appendChild(s);
  });
}

/** The single Pyodide instance for this page (loaded on first use). */
function getPyodide(): Promise<Pyodide> {
  if (!pyodidePromise) {
    pyodidePromise = (async () => {
      await loadScript(`${INDEX_URL}pyodide.js`);
      if (!window.loadPyodide) throw new Error("Python failed to load.");
      const py = await window.loadPyodide({ indexURL: INDEX_URL });
      const [runtime, turtle] = await Promise.all(
        ["_stardrop.py", "turtle.py"].map(async (f) => {
          const res = await fetch(`/python/${f}?v=${RUNTIME_VERSION}`);
          if (!res.ok) throw new Error(`Couldn't load ${f}`);
          return res.text();
        })
      );
      py.FS.mkdirTree("/stardrop");
      py.FS.writeFile("/stardrop/_stardrop.py", runtime);
      py.FS.writeFile("/stardrop/turtle.py", turtle);
      py.registerJsModule("stardrop_js", bridge);
      py.runPython(
        "import sys\nif '/stardrop' not in sys.path: sys.path.insert(0, '/stardrop')\nimport _stardrop"
      );
      return py;
    })();
    pyodidePromise.catch(() => {
      pyodidePromise = null;
    });
  }
  return pyodidePromise;
}

// -------------------------------------------------------------------
// The JS half of the bridge. Python calls these; they forward to
// whichever run is active (one at a time per page).
// -------------------------------------------------------------------

let active: PythonRun | null = null;

const bridge = {
  stopRequested: () => active?.stopRequested ?? true,
  sleep: (ms: number) => active?.sleep(ms) ?? Promise.resolve(),
  nextFrame: () => active?.nextFrame() ?? Promise.resolve(),
  requestInput: (prompt: string) =>
    active?.requestInput(prompt) ?? Promise.resolve(null),
  promptSync: (prompt: string) => window.prompt(prompt || "Input:"),
  turtleBatch: (json: string) => active?.turtleBatch(json),
  turtleBacklog: () => active?.turtle?.backlog() ?? 0,
  turtleWait: (n: number) => active?.turtle?.waitBelow(n) ?? Promise.resolve(),
  turtleTimer: (id: number, ms: number) => active?.turtleTimer(id, ms),
  showImage: (dataUrl: string) => active?.showImage(dataUrl),
};

export type RunStatus = "ok" | "error" | "stopped";

// Uploaded files (CSVs, pygame images…) are copied into Python's working
// folder before each run. Bytes are cached by file id (a replaced file
// gets a new id), and files from the previous run that are gone now are
// removed, so the folder always matches the file list.
const fileBytes = new Map<string, Uint8Array>();
let writtenFiles = new Set<string>();

async function syncFiles(
  py: Pyodide,
  files: CodeFile[],
  onError: (msg: string) => void
) {
  const cwd: string = py.FS.cwd();
  const names = new Set(files.map((f) => f.name));
  for (const name of writtenFiles) {
    if (!names.has(name)) {
      try {
        py.FS.unlink(`${cwd}/${name}`);
      } catch {
        // Already gone (the program may have deleted it).
      }
    }
  }
  writtenFiles = new Set();
  await Promise.all(
    files.map(async (f) => {
      let bytes = fileBytes.get(f.id);
      if (!bytes) {
        try {
          const res = await fetch(f.url);
          if (!res.ok) throw new Error(String(res.status));
          bytes = new Uint8Array(await res.arrayBuffer());
          fileBytes.set(f.id, bytes);
        } catch {
          onError(`Couldn't load ${f.name}. Try running again.\n`);
          return;
        }
      }
      py.FS.writeFile(`${cwd}/${f.name}`, bytes);
      writtenFiles.add(f.name);
    })
  );
}

export type PythonRunHooks = {
  onOutput: (text: string, stream: "out" | "err") => void;
  /** Ask the student for a line of input; resolve null if stopped. */
  onInput: (prompt: string) => Promise<string | null>;
  /** Progress while Python or packages download. */
  onLoading: (message: string | null) => void;
  /** Called once we know which canvas (if any) the program needs. */
  onCanvas: (kind: "turtle" | "pygame" | null) => void;
  /** The program finished but left turtle key/click/timer handlers. */
  onListening: () => void;
  onTitle?: (title: string) => void;
  /** A chart (matplotlib) to show in the console, as a PNG data URL. */
  onImage?: (dataUrl: string) => void;
  /** Files to put in Python's working folder before the run. */
  getFiles?: () => Promise<CodeFile[]>;
};

/**
 * One press of Run. Create, call start(), and call stop() to cancel.
 * The turtle canvas element is supplied lazily since it only renders
 * once we know the program uses turtle.
 */
export class PythonRun {
  stopRequested = false;
  turtle: TurtleCanvas | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private wakeups = new Set<() => void>();
  private py: Pyodide | null = null;
  private listening = false;
  private finished: (() => void) | null = null;

  constructor(
    private code: string,
    private hooks: PythonRunHooks,
    private getTurtleCanvas: () => HTMLCanvasElement | null,
    private getPygameCanvas: () => HTMLCanvasElement | null
  ) {}

  async start(): Promise<RunStatus> {
    if (active && active !== this) active.stop();
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the page-wide "current run" the bridge forwards to
    active = this;

    let py: Pyodide;
    try {
      this.hooks.onLoading("Starting Python…");
      py = await getPyodide();
    } catch (err) {
      this.hooks.onLoading(null);
      this.hooks.onOutput(
        (err instanceof Error ? err.message : "Python failed to load.") + "\n",
        "err"
      );
      return "error";
    }
    if (this.stopRequested) return "stopped";
    this.py = py;

    const decoder = { out: new TextDecoder(), err: new TextDecoder() };
    py.setStdout({
      write: (buf: Uint8Array) => {
        if (active === this)
          this.hooks.onOutput(decoder.out.decode(buf, { stream: true }), "out");
        return buf.length;
      },
    });
    py.setStderr({
      write: (buf: Uint8Array) => {
        if (active === this)
          this.hooks.onOutput(decoder.err.decode(buf, { stream: true }), "err");
        return buf.length;
      },
    });

    const sd = py.pyimport("_stardrop");
    const imports: string[] = sd.imported_modules(this.code).toJs();
    const usesTurtle = imports.includes("turtle");
    const usesPygame = imports.includes("pygame");
    this.hooks.onCanvas(usesPygame ? "pygame" : usesTurtle ? "turtle" : null);

    // Packages (pygame, numpy…) download on first import.
    try {
      await py.loadPackagesFromImports(this.code, {
        messageCallback: (msg: string) => {
          const m = msg.match(/^Loading (.+)$/);
          if (m) this.hooks.onLoading(`Loading ${m[1]}…`);
        },
        errorCallback: () => {},
      });
    } catch {
      // A failed download surfaces as ModuleNotFoundError when it runs.
    }
    if (this.hooks.getFiles) {
      this.hooks.onLoading("Loading your files…");
      let files: CodeFile[] = [];
      try {
        files = await this.hooks.getFiles();
      } catch {
        this.hooks.onOutput("Couldn't load your files.\n", "err");
      }
      await syncFiles(py, files, (msg) => this.hooks.onOutput(msg, "err"));
    }
    this.hooks.onLoading(null);
    if (this.stopRequested) return "stopped";

    // Canvases render after onCanvas; give React a frame to mount them.
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    if (usesTurtle) {
      const el = this.getTurtleCanvas();
      if (el) {
        this.turtle = new TurtleCanvas(el, {
          onEvent: (kind, a, b, c) => this.dispatchTurtle(kind, a, b, c),
          onTitle: (t) => this.hooks.onTitle?.(t),
        });
      }
    }
    if (usesPygame) {
      const el = this.getPygameCanvas();
      if (el) {
        py.canvas.setCanvas2D(el);
        el.focus({ preventScroll: true });
      }
    }

    let status: RunStatus;
    try {
      status = (await sd.run(this.code)) as RunStatus;
    } catch (err) {
      this.hooks.onOutput(
        `\n${err instanceof Error ? err.message : String(err)}\n`,
        "err"
      );
      status = "error";
    }
    sd.destroy?.();
    if (this.stopRequested) status = "stopped";

    // Let queued turtle drawing finish, then keep listening for keys /
    // clicks / timers if the program registered any.
    if (status !== "stopped" && this.turtle) {
      await this.turtle.waitBelow(1);
      const wants = py.pyimport("_stardrop").wants_events();
      if (wants && !this.stopRequested) {
        this.listening = true;
        this.hooks.onListening();
        await new Promise<void>((resolve) => (this.finished = resolve));
        if (this.stopRequested) status = "stopped";
      }
    }
    return status;
  }

  stop() {
    if (this.stopRequested) return;
    this.stopRequested = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const wake of this.wakeups) wake();
    this.wakeups.clear();
    this.turtle?.halt();
    try {
      this.py?.pyimport("_stardrop").stop();
    } catch {
      // Python may be mid-call; the stop flag takes it from here.
    }
    this.finished?.();
  }

  /** Release page-level resources once this run is over. */
  dispose() {
    this.stop();
    this.turtle?.destroy();
    if (active === this) active = null;
  }

  // -- bridge targets --

  sleep(ms: number): Promise<void> {
    if (this.stopRequested) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(t);
        this.timers.delete(t);
        this.wakeups.delete(done);
        resolve();
      };
      const t = setTimeout(done, Math.max(0, ms));
      this.timers.add(t);
      this.wakeups.add(done);
    });
  }

  /** Resolve on the browser's next animation frame (or on Stop). */
  nextFrame(): Promise<void> {
    if (this.stopRequested) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        cancelAnimationFrame(id);
        this.wakeups.delete(done);
        resolve();
      };
      const id = requestAnimationFrame(done);
      this.wakeups.add(done);
    });
  }

  requestInput(prompt: string): Promise<string | null> {
    if (this.stopRequested) return Promise.resolve(null);
    return new Promise((resolve) => {
      const wake = () => resolve(null);
      this.wakeups.add(wake);
      this.hooks.onInput(prompt).then((v) => {
        this.wakeups.delete(wake);
        resolve(v);
      });
    });
  }

  showImage(dataUrl: string) {
    if (this.stopRequested || active !== this) return;
    this.hooks.onImage?.(dataUrl);
  }

  turtleBatch(json: string) {
    if (this.stopRequested || !this.turtle) return;
    this.turtle.enqueue(JSON.parse(json));
  }

  turtleTimer(id: number, ms: number) {
    if (this.stopRequested) return;
    const t = setTimeout(() => {
      this.timers.delete(t);
      this.dispatchTurtle("timer", id);
    }, ms);
    this.timers.add(t);
  }

  private dispatchTurtle(
    kind: string,
    a?: string | number,
    b?: number,
    c?: number
  ) {
    if (this.stopRequested || !this.py) return;
    try {
      const sys = this.py.pyimport("sys");
      const mod = sys.modules.get("turtle");
      if (mod) {
        mod._dispatch(kind, a ?? null, b ?? null, c ?? null);
        mod.destroy?.();
      }
      sys.destroy?.();
    } catch (err) {
      this.hooks.onOutput(
        `${err instanceof Error ? err.message : String(err)}\n`,
        "err"
      );
    }
    // A listening program that cleared all its handlers (bye()) is done.
    if (this.listening) {
      const wants = this.py.pyimport("_stardrop").wants_events();
      if (!wants) this.finished?.();
    }
  }
}
