// Client-safe: builds the "Save for portfolio" payload for one submission.
// Students use it to put their work on a Google Sites portfolio, so it
// gives them (a) files to download — their original photos/videos, or a
// rendered image of text/code work — and (b) a short description to paste.

import {
  parseSubmissionMedia,
  submissionMediaUrl,
  type AssignmentType,
} from "@/lib/assignments";

export type PortfolioMedia = {
  kind: "image" | "video";
  /** Inline URL for previewing in the modal. */
  url: string;
  /** Same file, served as an attachment so the browser saves it. */
  downloadUrl: string;
  filename: string;
};

/** One block of text drawn onto the rendered portfolio image. */
export type PortfolioSection = {
  label?: string;
  body: string;
  mono?: boolean;
};

export type PortfolioExport = {
  title: string;
  subtitle: string;
  fileBase: string;
  description: string;
  media: PortfolioMedia[];
  sections: PortfolioSection[];
};

const TYPE_BLURBS: Record<AssignmentType, string> = {
  code: "A C# coding assignment for Unity.",
  interactive_html: "An interactive activity.",
  short_answer: "A written response.",
  discussion: "A class discussion post.",
  unity_upload: "A Unity project.",
  devlog: "A dev log documenting my progress on a project.",
  video_response: "A video response.",
  peer_review: "Feedback I wrote reviewing a classmate's project.",
  check_in: "A check-in activity.",
};

/** "Ball Roller Script!" -> "ball-roller-script" (safe for a filename). */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "assignment";
}

/**
 * Sanitize a user-supplied ?download= filename for a Content-Disposition
 * header: plain ASCII word chars, dots and dashes only. Null if unusable.
 */
export function safeFilename(name: string | null): string | null {
  if (!name) return null;
  const clean = name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 100);
  return /[A-Za-z0-9]/.test(clean) ? clean : null;
}

/**
 * A short excerpt of the instructions: whitespace collapsed, cut at a
 * sentence end when one falls inside the limit, else at a word boundary.
 */
export function excerpt(text: string, max = 320): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const head = flat.slice(0, max);
  const sentenceEnd = Math.max(
    head.lastIndexOf(". "),
    head.lastIndexOf("! "),
    head.lastIndexOf("? ")
  );
  if (sentenceEnd > max * 0.4) return head.slice(0, sentenceEnd + 1);
  const wordEnd = head.lastIndexOf(" ");
  return `${head.slice(0, wordEnd > 0 ? wordEnd : max)}…`;
}

function monthYear(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

/** Pull prompt/answer pairs out of an interactive_html submission. */
function interactiveSections(data: unknown): PortfolioSection[] {
  if (!data || typeof data !== "object") return [];
  const shape = data as {
    responses?: unknown[];
    openResponses?: unknown[];
  };
  const all = [
    ...(Array.isArray(shape.responses) ? shape.responses : []),
    ...(Array.isArray(shape.openResponses) ? shape.openResponses : []),
  ];
  const out: PortfolioSection[] = [];
  for (const r of all) {
    if (!r || typeof r !== "object") continue;
    const o = r as { prompt?: unknown; answer?: unknown; value?: unknown };
    const answer =
      typeof o.answer === "string" && o.answer.trim()
        ? o.answer
        : o.value !== undefined && o.value !== null
          ? String(o.value)
          : "";
    if (!answer.trim()) continue;
    out.push({
      label: typeof o.prompt === "string" ? o.prompt : undefined,
      body: answer,
    });
  }
  return out;
}

export function buildPortfolioExport(input: {
  title: string;
  type: AssignmentType;
  instructions: string | null;
  className: string | null;
  studentName: string;
  submittedAt: string | null;
  /** submission.content, or the group document for collaborative code. */
  content: string | null;
  structuredData: unknown;
  uploadedFiles: unknown;
}): PortfolioExport {
  const fileBase = slugify(input.title);
  const when = monthYear(input.submittedAt);

  const subtitle = [input.studentName, input.className, when]
    .filter(Boolean)
    .join(" · ");

  const descLines = [input.title];
  const meta = [input.className, when].filter(Boolean).join(" · ");
  if (meta) descLines.push(meta);
  descLines.push("");
  descLines.push(TYPE_BLURBS[input.type] ?? "A class assignment.");
  if (input.instructions?.trim()) {
    descLines.push(`The assignment: ${excerpt(input.instructions)}`);
  }

  const media: PortfolioMedia[] = parseSubmissionMedia(input.uploadedFiles).map(
    (m, i, list) => {
      const url = submissionMediaUrl(m);
      const ext = m.storagePath.match(/\.([a-z0-9]+)$/i)?.[1] ?? "";
      const n = list.length > 1 ? `-${i + 1}` : "";
      const filename = `${fileBase}${n}${ext ? `.${ext}` : ""}`;
      return {
        kind: m.kind,
        url,
        downloadUrl: `${url}?download=${encodeURIComponent(filename)}`,
        filename,
      };
    }
  );

  const sections: PortfolioSection[] = [];
  if (input.type === "interactive_html") {
    sections.push(...interactiveSections(input.structuredData));
  } else if (input.content?.trim()) {
    sections.push({
      label: input.type === "unity_upload" ? "My answers" : undefined,
      body: input.content,
      mono: input.type === "code",
    });
  }

  return {
    title: input.title,
    subtitle,
    fileBase,
    description: descLines.join("\n"),
    media,
    sections,
  };
}
