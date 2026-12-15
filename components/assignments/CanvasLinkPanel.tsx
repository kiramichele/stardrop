"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, ExternalLink, Send } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { workSamplePath } from "@/lib/work-samples";

const noSubscribe = () => () => {};

/**
 * Grading happens in Canvas: once a student turns an assignment in, this
 * shows the link to paste into the Canvas assignment. The link opens a
 * snapshot of their work that anyone can view without logging in.
 */
export function CanvasLinkPanel({
  token,
  turnedInAt,
}: {
  token: string | null;
  turnedInAt: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const path = token ? workSamplePath(token) : null;
  // The full URL needs the site's origin, which only the browser knows;
  // the server render shows the path and hydration fills in the rest.
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => ""
  );
  const url = path ? `${origin}${path}` : "";

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback: select the text so Ctrl+C works.
      const el = document.getElementById("canvas-link") as HTMLInputElement;
      el?.select();
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (!token) {
    return (
      <Card className="border-honey-200 bg-honey-50">
        <p className="label-eyebrow text-honey-800 mb-1">Turn in to Canvas</p>
        <p className="text-sm text-honey-900">
          When you&apos;re done, click <strong>Turn in</strong>. You&apos;ll get
          a link to paste into this assignment on Canvas.
        </p>
      </Card>
    );
  }

  return (
    <Card className="border-sage-200 bg-sage-50">
      <p className="flex items-center gap-1.5 label-eyebrow text-sage-800 mb-1">
        <Send className="w-3.5 h-3.5" strokeWidth={2} />
        Your Canvas link
      </p>
      <p className="text-sm text-sage-900 mb-2">
        Paste this link into the assignment on Canvas.
      </p>
      <div className="flex items-center gap-1.5">
        <input
          id="canvas-link"
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded-cozy border border-sage-200 bg-white px-2 py-1.5 font-mono text-xs text-wood-800"
          aria-label="Link to paste into Canvas"
        />
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-cozy bg-sage-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sage-700"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-sage-800">
        <span>
          Turned in{" "}
          {turnedInAt
            ? new Date(turnedInAt).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })
            : ""}
        </span>
        {path && (
          <a
            href={path}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium hover:text-sage-950"
          >
            View <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
      <p className="mt-2 text-[0.7rem] text-sage-700">
        Changed something? Turn it in again. The same link will show your
        newest version.
      </p>
    </Card>
  );
}
