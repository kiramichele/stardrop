"use client";

// Draws the commands public/python/turtle.py sends, animating each
// turtle at its speed. Python owns all turtle state; this side just
// replays moves/turns/fills onto per-turtle layers (so one turtle's
// clear() leaves the others' drawings alone) and draws the turtles on top.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cmd = any[];

type TurtleState = {
  x: number;
  y: number;
  heading: number;
  visible: boolean;
  shape: string;
  pencolor: string;
  fillcolor: string;
  sw: number;
  sl: number;
  outline: number;
};

type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };

type Anim = {
  id: number;
  kind: "move" | "turn";
  t0: number;
  dur: number;
  from: number[];
  to: number[];
  /** move: where the drawn line has reached so far. */
  drawn: [number, number];
  pen: boolean;
  color: string;
  width: number;
};

// Shapes from the standard turtle module; +y points the way the turtle faces.
const SHAPES: Record<string, number[][]> = {
  classic: [[0, 0], [-5, -9], [0, -7], [5, -9]],
  arrow: [[-10, 0], [10, 0], [0, 10]],
  turtle: [
    [0, 16], [-2, 14], [-1, 10], [-4, 7], [-7, 9], [-9, 8], [-6, 5], [-7, 1],
    [-5, -3], [-8, -6], [-6, -8], [-4, -5], [0, -7], [4, -5], [6, -8], [8, -6],
    [5, -3], [7, 1], [6, 5], [9, 8], [7, 9], [4, 7], [1, 10], [2, 14],
  ],
  square: [[10, -10], [10, 10], [-10, 10], [-10, -10]],
  triangle: [[10, -5.77], [0, 11.55], [-10, -5.77]],
  circle: Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return [10 * Math.cos(a), 10 * Math.sin(a)];
  }),
};

// Pixels per second for speeds 1–10 (0 = instant).
const PX_PER_SEC = [0, 40, 80, 130, 190, 260, 340, 450, 600, 850, 1300];

const KEY_NAMES: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  " ": "space",
  Enter: "Return",
  Escape: "Escape",
  Backspace: "BackSpace",
  Tab: "Tab",
  Delete: "Delete",
  Shift: "Shift_L",
  Control: "Control_L",
  Alt: "Alt_L",
};

export class TurtleCanvas {
  private ctx: CanvasRenderingContext2D;
  private w = 600;
  private h = 450;
  private dpr = 1;
  private bg = "white";
  private tracer = true;
  private turtles = new Map<number, TurtleState>();
  private layers = new Map<number, Layer>();
  private shapes: Record<string, number[][]> = { ...SHAPES };
  private queue: Cmd[] = [];
  private head = 0;
  private anim: Anim | null = null;
  private carry: number | null = null;
  private raf: number | null = null;
  private waiters: Array<{ n: number; resolve: () => void }> = [];
  private halted = false;
  private cleanup: Array<() => void> = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: {
      onEvent: (kind: string, a?: string | number, b?: number, c?: number) => void;
      onTitle?: (title: string) => void;
    }
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.resize(600, 450);
    this.listen();
    this.render();
  }

  // -- public --

  enqueue(cmds: Cmd[]) {
    if (this.halted) return;
    for (const c of cmds) this.queue.push(c);
    this.schedule();
  }

  backlog() {
    return this.queue.length - this.head + (this.anim ? 1 : 0);
  }

  /** Resolve once fewer than n commands are waiting to be drawn. */
  waitBelow(n: number): Promise<void> {
    if (this.halted || this.backlog() < n) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ n, resolve }));
  }

  /** Stop animating; keep what's drawn so far. */
  halt() {
    this.halted = true;
    this.queue = [];
    this.head = 0;
    this.anim = null;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.render();
    for (const w of this.waiters) w.resolve();
    this.waiters = [];
  }

  destroy() {
    this.halt();
    for (const off of this.cleanup) off();
    this.cleanup = [];
  }

  // -- setup --

  private resize(w: number, h: number) {
    this.w = Math.max(50, Math.min(2000, w));
    this.h = Math.max(50, Math.min(2000, h));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.aspectRatio = `${this.w} / ${this.h}`;
    for (const layer of this.layers.values()) {
      layer.canvas.width = this.canvas.width;
      layer.canvas.height = this.canvas.height;
    }
  }

  private listen() {
    const c = this.canvas;
    const key = (e: KeyboardEvent, kind: "keydown" | "keyup") => {
      const name = KEY_NAMES[e.key] ?? e.key;
      if (e.key.startsWith("Arrow") || e.key === " " || e.key === "Tab") {
        e.preventDefault();
      }
      this.opts.onEvent(kind, name);
    };
    const down = (e: KeyboardEvent) => key(e, "keydown");
    const up = (e: KeyboardEvent) => key(e, "keyup");
    const click = (e: MouseEvent) => {
      const r = c.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * this.w - this.w / 2;
      const y = this.h / 2 - ((e.clientY - r.top) / r.height) * this.h;
      c.focus({ preventScroll: true });
      this.opts.onEvent("click", x, y, e.button === 2 ? 3 : e.button + 1);
    };
    c.addEventListener("keydown", down);
    c.addEventListener("keyup", up);
    c.addEventListener("mousedown", click);
    this.cleanup.push(() => {
      c.removeEventListener("keydown", down);
      c.removeEventListener("keyup", up);
      c.removeEventListener("mousedown", click);
    });
  }

  // -- animation loop --

  private schedule() {
    if (this.raf === null && !this.halted) {
      this.raf = requestAnimationFrame((t) => this.step(t));
    }
  }

  private step(now: number) {
    this.raf = null;
    const budgetEnd = performance.now() + 12;
    for (;;) {
      if (this.anim) {
        const a = this.anim;
        const p = a.dur > 0 ? Math.min(1, (now - a.t0) / a.dur) : 1;
        this.advance(a, p);
        if (p < 1) break;
        this.carry = a.t0 + a.dur;
        this.anim = null;
      }
      if (this.head >= this.queue.length) break;
      if (performance.now() > budgetEnd) break;
      this.startCmd(this.queue[this.head++], now);
    }
    if (this.head >= this.queue.length && this.head > 0) {
      this.queue = [];
      this.head = 0;
    }
    this.render();
    const left = this.backlog();
    this.waiters = this.waiters.filter((w) => {
      if (left < w.n) {
        w.resolve();
        return false;
      }
      return true;
    });
    if (left > 0) this.schedule();
    else this.carry = null;
  }

  private startCmd(cmd: Cmd, now: number) {
    const [op] = cmd;
    switch (op) {
      case "move": {
        const [, id, x0, y0, x1, y1, pen, color, width, speed, heading] = cmd;
        const t = this.turtle(id);
        t.heading = heading;
        const dist = Math.hypot(x1 - x0, y1 - y0);
        const pps = this.tracer ? PX_PER_SEC[speed] ?? 0 : 0;
        const dur = pps > 0 ? (dist / pps) * 1000 : 0;
        this.anim = {
          id, kind: "move", t0: this.startTime(now), dur,
          from: [x0, y0], to: [x1, y1], drawn: [x0, y0],
          pen: !!pen, color, width,
        };
        return;
      }
      case "turn": {
        const [, id, h0, h1, speed] = cmd;
        const pps = this.tracer ? PX_PER_SEC[speed] ?? 0 : 0;
        const dur = pps > 0 ? (Math.abs(h1 - h0) / (pps * 2.5)) * 1000 : 0;
        this.anim = {
          id, kind: "turn", t0: this.startTime(now), dur,
          from: [h0], to: [h1], drawn: [0, 0], pen: false, color: "", width: 0,
        };
        return;
      }
      case "turtle": {
        const [, id, x, y, heading, visible, shape, pencolor, fillcolor, sw, sl, outline] = cmd;
        Object.assign(this.turtle(id), {
          x, y, heading, visible: !!visible, shape, pencolor, fillcolor, sw, sl, outline,
        });
        return;
      }
      case "setup":
        this.resize(cmd[1], cmd[2]);
        return;
      case "bg":
        this.bg = cmd[1];
        return;
      case "title":
        this.opts.onTitle?.(cmd[1]);
        return;
      case "tracer":
        this.tracer = !!cmd[1];
        return;
      case "update":
        return;
      case "listen":
        this.canvas.focus({ preventScroll: true });
        return;
      case "shape":
        this.shapes[cmd[1]] = cmd[2];
        return;
      case "dot": {
        const [, id, x, y, size, color] = cmd;
        const { ctx } = this.layer(id);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(this.cx(x), this.cy(y), Math.max(0.5, size / 2), 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      case "write": {
        const [, id, x, y, text, align, family, size, style, color] = cmd;
        const { ctx } = this.layer(id);
        const s = String(style);
        ctx.font = `${s.includes("italic") ? "italic " : ""}${s.includes("bold") ? "bold " : ""}${Math.round(size * 1.33)}px ${family}, sans-serif`;
        ctx.fillStyle = color;
        ctx.textAlign = align === "center" ? "center" : align === "right" ? "right" : "left";
        ctx.textBaseline = "alphabetic";
        const lines = String(text).split("\n");
        const lh = size * 1.6;
        lines.forEach((line, i) => {
          ctx.fillText(line, this.cx(x), this.cy(y) - (lines.length - 1 - i) * lh - size * 0.3);
        });
        return;
      }
      case "fill": {
        const [, id, points, color, lines] = cmd;
        const { ctx } = this.layer(id);
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([px, py]: number[], i: number) => {
          if (i === 0) ctx.moveTo(this.cx(px), this.cy(py));
          else ctx.lineTo(this.cx(px), this.cy(py));
        });
        ctx.closePath();
        ctx.fill();
        // Redraw the outline over the fill, as Tk does.
        for (const [x0, y0, x1, y1, c, w] of lines) {
          this.line(ctx, x0, y0, x1, y1, c, w);
        }
        return;
      }
      case "stamp": {
        const t = this.turtle(cmd[1]);
        this.drawTurtle(this.layer(cmd[1]).ctx, t);
        return;
      }
      case "clear": {
        const layer = this.layers.get(cmd[1]);
        layer?.ctx.clearRect(0, 0, this.w, this.h);
        return;
      }
      case "clearscreen":
        for (const layer of this.layers.values()) {
          layer.ctx.clearRect(0, 0, this.w, this.h);
        }
        this.bg = "white";
        this.tracer = true;
        return;
    }
  }

  /** Chain animations back-to-back so short moves keep their pace. */
  private startTime(now: number) {
    if (this.carry !== null && this.carry > now - 100) return this.carry;
    return now;
  }

  private advance(a: Anim, p: number) {
    const t = this.turtle(a.id);
    if (a.kind === "turn") {
      t.heading = a.from[0] + (a.to[0] - a.from[0]) * p;
      return;
    }
    const x = a.from[0] + (a.to[0] - a.from[0]) * p;
    const y = a.from[1] + (a.to[1] - a.from[1]) * p;
    if (a.pen) {
      const { ctx } = this.layer(a.id);
      this.line(ctx, a.drawn[0], a.drawn[1], x, y, a.color, a.width);
    }
    a.drawn = [x, y];
    t.x = x;
    t.y = y;
  }

  // -- drawing --

  private cx(x: number) {
    return this.w / 2 + x;
  }

  private cy(y: number) {
    return this.h / 2 - y;
  }

  private turtle(id: number): TurtleState {
    let t = this.turtles.get(id);
    if (!t) {
      t = {
        x: 0, y: 0, heading: 0, visible: true, shape: "classic",
        pencolor: "black", fillcolor: "black", sw: 1, sl: 1, outline: 1,
      };
      this.turtles.set(id, t);
    }
    return t;
  }

  /** Each turtle draws on its own layer, created the first time it draws. */
  private layer(id: number): Layer {
    let layer = this.layers.get(id);
    if (!layer) {
      const canvas = document.createElement("canvas");
      canvas.width = this.canvas.width;
      canvas.height = this.canvas.height;
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      layer = { canvas, ctx };
      this.layers.set(id, layer);
      this.turtle(id);
    }
    // resize() resets the transform; reapply every time.
    layer.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return layer;
  }

  private line(
    ctx: CanvasRenderingContext2D,
    x0: number, y0: number, x1: number, y1: number,
    color: string, width: number
  ) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, width);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(this.cx(x0), this.cy(y0));
    ctx.lineTo(this.cx(x1), this.cy(y1));
    ctx.stroke();
  }

  private drawTurtle(ctx: CanvasRenderingContext2D, t: TurtleState) {
    const poly = this.shapes[t.shape] ?? SHAPES.classic;
    if (t.shape === "blank" || poly.length === 0) return;
    const h = (t.heading * Math.PI) / 180;
    const c = Math.cos(h);
    const s = Math.sin(h);
    ctx.beginPath();
    poly.forEach(([px, py], i) => {
      const sx = px * t.sw;
      const sy = py * t.sl;
      // Shape +y is "forward": rotate it onto the heading.
      const wx = t.x + sx * s + sy * c;
      const wy = t.y - sx * c + sy * s;
      if (i === 0) ctx.moveTo(this.cx(wx), this.cy(wy));
      else ctx.lineTo(this.cx(wx), this.cy(wy));
    });
    ctx.closePath();
    ctx.fillStyle = t.fillcolor;
    ctx.fill();
    if (t.outline > 0) {
      ctx.strokeStyle = t.pencolor;
      ctx.lineWidth = t.outline;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  private render() {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // Layers in creation order, so later turtles draw on top.
    const ids = [...this.turtles.keys()].sort((a, b) => a - b);
    for (const id of ids) {
      const layer = this.layers.get(id);
      if (layer) ctx.drawImage(layer.canvas, 0, 0);
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const id of ids) {
      const t = this.turtles.get(id)!;
      if (t.visible) this.drawTurtle(ctx, t);
    }
  }
}
