"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Download, FolderOpen, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type {
  PortfolioExport,
  PortfolioSection,
} from "@/lib/portfolio-export";

// =============================================================
// Rendering text/code work to a PNG
// =============================================================

const W = 1200;
const PAD = 64;
const INNER = W - PAD * 2;
/** Browsers refuse very tall canvases; stop drawing well before that. */
const MAX_H = 8000;

const COLORS = {
  bg: "#fbf7f0",
  band: "#c8643b",
  bandText: "#fffaf3",
  label: "#8a6a4f",
  text: "#3b2a1e",
  codeBg: "#2b2420",
  codeText: "#f3e9dc",
  rule: "#e6dacb",
};

const FONT_TITLE = "600 44px Georgia, 'Times New Roman', serif";
const FONT_SUB = "22px system-ui, -apple-system, 'Segoe UI', sans-serif";
const FONT_LABEL = "600 22px system-ui, -apple-system, 'Segoe UI', sans-serif";
const FONT_BODY = "24px system-ui, -apple-system, 'Segoe UI', sans-serif";
const FONT_MONO = "20px ui-monospace, Menlo, Consolas, 'Courier New', monospace";

/** Word-wrap one paragraph to `width`, breaking long words if needed. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    if (para.trim() === "") {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (ctx.measureText(next).width <= width) {
        line = next;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = word.trimStart();
      // A single word wider than the line: hard-break it.
      while (ctx.measureText(line).width > width && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > width)
          cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line.trim()) out.push(line.trimEnd());
  }
  return out;
}

type Block =
  | { kind: "label"; lines: string[] }
  | { kind: "body"; lines: string[] }
  | { kind: "code"; lines: string[] };

const LINE = { label: 32, body: 36, code: 28 } as const;

async function renderSectionsToPng(
  data: Pick<PortfolioExport, "title" | "subtitle">,
  sections: PortfolioSection[]
): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");

  // ---- Layout pass: wrap everything and total the height. ----
  ctx.font = FONT_TITLE;
  const titleLines = wrap(ctx, data.title, INNER);
  const bandH = PAD + titleLines.length * 54 + 12 + 30 + PAD * 0.6;

  const blocks: Block[] = [];
  for (const s of sections) {
    if (s.label) {
      ctx.font = FONT_LABEL;
      blocks.push({ kind: "label", lines: wrap(ctx, s.label, INNER) });
    }
    if (s.mono) {
      ctx.font = FONT_MONO;
      const code = s.body.replace(/\t/g, "    ").replace(/\s+$/, "");
      blocks.push({ kind: "code", lines: wrap(ctx, code, INNER - 48) });
    } else {
      ctx.font = FONT_BODY;
      blocks.push({ kind: "body", lines: wrap(ctx, s.body.trim(), INNER) });
    }
  }

  const blockH = (b: Block) =>
    b.lines.length * LINE[b.kind] + (b.kind === "code" ? 48 : 0);
  const gap = 28;
  let contentH = 0;
  for (const b of blocks) contentH += blockH(b) + gap;
  const height = Math.min(MAX_H, Math.ceil(bandH + PAD + contentH + PAD));
  const truncated = bandH + PAD + contentH + PAD > MAX_H;

  canvas.width = W;
  canvas.height = height;

  // ---- Draw pass. ----
  ctx.textBaseline = "top";
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, height);

  ctx.fillStyle = COLORS.band;
  ctx.fillRect(0, 0, W, bandH);
  ctx.fillStyle = COLORS.bandText;
  ctx.font = FONT_TITLE;
  let y = PAD;
  for (const l of titleLines) {
    ctx.fillText(l, PAD, y);
    y += 54;
  }
  y += 12;
  ctx.font = FONT_SUB;
  ctx.globalAlpha = 0.9;
  ctx.fillText(data.subtitle, PAD, y);
  ctx.globalAlpha = 1;

  y = bandH + PAD;
  const limit = height - PAD - (truncated ? 40 : 0);

  outer: for (const b of blocks) {
    if (b.kind === "code") {
      const boxH = Math.min(blockH(b), limit - y);
      if (boxH <= 48) break;
      ctx.fillStyle = COLORS.codeBg;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(PAD, y, INNER, boxH, 14);
      } else {
        ctx.rect(PAD, y, INNER, boxH);
      }
      ctx.fill();
      ctx.fillStyle = COLORS.codeText;
      ctx.font = FONT_MONO;
      let ly = y + 24;
      for (const l of b.lines) {
        if (ly + LINE.code > y + boxH - 24) break outer;
        ctx.fillText(l, PAD + 24, ly);
        ly += LINE.code;
      }
      y += boxH + gap;
      continue;
    }
    ctx.font = b.kind === "label" ? FONT_LABEL : FONT_BODY;
    ctx.fillStyle = b.kind === "label" ? COLORS.label : COLORS.text;
    for (const l of b.lines) {
      if (y + LINE[b.kind] > limit) break outer;
      ctx.fillText(l, PAD, y);
      y += LINE[b.kind];
    }
    y += b.kind === "label" ? 4 : gap;
  }

  if (truncated) {
    ctx.fillStyle = COLORS.label;
    ctx.font = FONT_LABEL;
    ctx.fillText("… continued", PAD, height - PAD - 20);
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not create image"))),
      "image/png"
    )
  );
}

// =============================================================
// Button + modal
// =============================================================

export function PortfolioExportButton({ data }: { data: PortfolioExport }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const hasSomething = data.media.length > 0 || data.sections.length > 0;
  if (!hasSomething) return null;

  return (
    <>
      <Button
        variant="secondary"
        className="w-full"
        onClick={() => setOpen(true)}
      >
        <FolderOpen className="w-4 h-4" strokeWidth={1.75} />
        Save for portfolio
      </Button>
      {open && <PortfolioModal data={data} onClose={close} />}
    </>
  );
}

function PortfolioModal({
  data,
  onClose,
}: {
  data: PortfolioExport;
  onClose: () => void;
}) {
  // Media submissions hand over their real files; everything else gets a
  // rendered image of the student's text/code.
  const useMedia = data.media.length > 0;
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [description, setDescription] = useState(data.description);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  useEffect(() => {
    if (useMedia) return;
    let url: string | null = null;
    let cancelled = false;
    renderSectionsToPng(data, data.sections)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setImageUrl(url);
      })
      .catch((e: unknown) => {
        if (!cancelled)
          setRenderError(e instanceof Error ? e.message : "Could not render");
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [data, useMedia]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(description);
    } catch {
      // Older/locked-down browsers: fall back to a selection copy.
      const ta = document.createElement("textarea");
      ta.value = description;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-wood-900/40 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="portfolio-export-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-cream-50 rounded-cozy-lg shadow-cozy-lg border border-wood-100 w-full max-w-2xl max-h-[90vh] flex flex-col"
      >
        <div className="flex items-start justify-between gap-3 p-5 pb-3 border-b border-wood-100">
          <div className="min-w-0">
            <p className="label-eyebrow text-wood-500">Save for portfolio</p>
            <h2
              id="portfolio-export-title"
              className="font-display text-lg text-wood-900 leading-tight truncate"
            >
              {data.title}
            </h2>
            <p className="text-xs text-wood-500">
              Download your work, then add it to your Google Site with{" "}
              <span className="font-medium">Insert → Images → Upload</span>{" "}
              (or Drive for videos).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex-shrink-0 p-1.5 rounded-cozy text-wood-400 hover:text-wood-700 hover:bg-cream-200 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-6">
          {/* ---- 1. The work itself ---- */}
          <section>
            <p className="label-eyebrow mb-2">1. Your work</p>
            {useMedia ? (
              <div className="space-y-4">
                {data.media.map((m) => (
                  <div
                    key={m.url}
                    className="rounded-cozy border border-wood-100 bg-white overflow-hidden"
                  >
                    {m.kind === "video" ? (
                      <video
                        src={m.url}
                        controls
                        preload="metadata"
                        className="w-full max-h-80 bg-black"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={m.url}
                        alt=""
                        className="w-full max-h-80 object-contain bg-cream-100"
                      />
                    )}
                    <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-wood-100">
                      <span className="text-xs text-wood-600 truncate">
                        {m.filename}
                      </span>
                      <a
                        href={m.downloadUrl}
                        download={m.filename}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-terracotta-700 hover:text-terracotta-800"
                      >
                        <Download className="w-4 h-4" />
                        Download {m.kind === "video" ? "video" : "photo"}
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            ) : renderError ? (
              <p className="text-sm text-terracotta-700">
                Couldn&apos;t make the image: {renderError}
              </p>
            ) : !imageUrl ? (
              <div className="flex items-center gap-2 text-sm text-wood-500 py-8 justify-center">
                <Loader2 className="w-4 h-4 animate-spin" />
                Making your image…
              </div>
            ) : (
              <div className="rounded-cozy border border-wood-100 bg-white overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt={`Image of your submission for ${data.title}`}
                  className="w-full max-h-96 object-contain object-top bg-cream-100"
                />
                <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-wood-100">
                  <span className="text-xs text-wood-600 truncate">
                    {data.fileBase}.png
                  </span>
                  <a
                    href={imageUrl}
                    download={`${data.fileBase}.png`}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-terracotta-700 hover:text-terracotta-800"
                  >
                    <Download className="w-4 h-4" />
                    Download image
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* ---- 2. Description to paste ---- */}
          <section>
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="label-eyebrow">2. Description</p>
              <Button size="sm" variant="secondary" onClick={copy}>
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </>
                )}
              </Button>
            </div>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={7}
              className="w-full rounded-cozy border border-wood-200 bg-white px-3 py-2 text-sm text-wood-800 focus:outline-none focus:ring-2 focus:ring-terracotta-300"
            />
            <p className="text-xs text-wood-500 mt-1">
              Tip: add a sentence about what you made or learned before you
              copy it.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
