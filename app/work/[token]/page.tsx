import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  Download,
  FileText,
  Image as ImageIcon,
  Music,
  Puzzle,
  Check,
  X,
} from "lucide-react";
import { getWorkSampleByToken } from "@/lib/work-samples-server";
import { workSections } from "@/lib/work-sample-sections";
import { studentFullName, type WorkSampleFile } from "@/lib/work-samples";
import { highlightCode } from "@/lib/code-highlight";
import { formatFileSize, mergeCodeFiles, type CodeFile } from "@/lib/code-files";
import { AssignmentTypeBadge } from "@/components/assignments/Badges";
import { WorkSampleRunner } from "@/components/work/WorkSampleRunner";
import type { AssignmentType } from "@/lib/assignments";

// Public work sample — the link a student pastes into Canvas. Anyone with
// the link can view the work as it was turned in and download it as a PDF;
// no login. The unguessable token is the access (see lib/work-samples-server).

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const sample = await getWorkSampleByToken(token);
  if (!sample) return { title: "Work sample · Stardrop" };
  return {
    title: `${sample.snapshot.assignment.title} · ${studentFullName(sample.snapshot.student)} · Stardrop`,
    robots: { index: false, follow: false },
  };
}

function fileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "bmp"].includes(ext)) return ImageIcon;
  if (["wav", "ogg", "mp3"].includes(ext)) return Music;
  return FileText;
}

export default async function WorkSamplePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const sample = await getWorkSampleByToken(token);
  if (!sample) notFound();

  const s = sample.snapshot;
  const sections = workSections(s);
  const urlFor = (path: string) => sample.fileUrls[path] ?? "";
  const asCodeFile = (f: WorkSampleFile): CodeFile => ({
    id: f.path,
    name: f.name,
    size: f.size,
    mime: f.mime,
    url: urlFor(f.path),
  });
  const runFiles = mergeCodeFiles(
    s.starterFiles.map(asCodeFile),
    s.files.map(asCodeFile)
  ).filter((f) => f.url);

  const highlighted = await Promise.all(
    sections.code.map(async (c) =>
      c.code.trim()
        ? highlightCode(
            c.code,
            c.language === "pseudocode" ? "text" : c.language
          )
        : null
    )
  );

  const turnedIn = new Date(sample.turnedInAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
    timeZoneName: "short",
  });

  return (
    <div className="min-h-screen flex flex-col bg-cream-100 bg-paper bg-repeat">
      <header className="border-b border-wood-100 bg-cream-50 px-6 py-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <p className="font-display text-lg text-terracotta-700 leading-none">
            Stardrop
          </p>
          <a
            href={`/work/${token}/pdf`}
            className="inline-flex items-center gap-1.5 rounded-cozy bg-terracotta-500 text-white text-sm font-medium px-3.5 py-1.5 hover:bg-terracotta-600 transition-colors"
          >
            <Download className="w-4 h-4" strokeWidth={2} />
            Download work sample (PDF)
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-8 space-y-5">
        <div>
          <p className="label-eyebrow text-wood-500 inline-flex items-center gap-2">
            <AssignmentTypeBadge type={s.assignment.type as AssignmentType} />
            {s.className && (
              <>
                <span className="text-wood-300">·</span>
                <span className="normal-case tracking-normal font-normal">
                  {s.className}
                </span>
              </>
            )}
          </p>
          <h1 className="font-display text-3xl text-wood-900 leading-tight mt-2">
            {s.assignment.title}
          </h1>
          <p className="mt-1 text-sm text-wood-700">
            <strong>{studentFullName(s.student)}</strong>
            {s.groupMembers.length > 1 && (
              <span className="text-wood-500">
                {" "}
                · Group: {s.groupMembers.join(", ")}
              </span>
            )}
            <span className="text-wood-500"> · Turned in {turnedIn}</span>
          </p>
        </div>

        {s.assignment.instructions && (
          <section className="rounded-cozy-lg border border-wood-100 bg-cream-50 shadow-cozy p-5">
            <p className="label-eyebrow mb-2">Directions</p>
            <p className="text-sm text-wood-700 whitespace-pre-wrap leading-relaxed">
              {s.assignment.instructions}
            </p>
          </section>
        )}

        {sections.code.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="label-eyebrow">Student work</p>
              {sections.builtWithBlocks && (
                <span className="inline-flex items-center gap-1 text-xs text-wood-600">
                  <Puzzle className="w-3.5 h-3.5" /> Built with blocks
                </span>
              )}
            </div>
            <div
              className={
                sections.code.length > 1
                  ? "grid grid-cols-1 lg:grid-cols-2 gap-3"
                  : ""
              }
            >
              {sections.code.map((c, i) => (
                <div
                  key={c.label}
                  className="min-w-0 rounded-cozy-lg border border-wood-200 bg-white shadow-cozy overflow-hidden"
                >
                  <p className="px-4 py-1.5 bg-cream-100 border-b border-wood-100 text-xs text-wood-600">
                    {c.label}
                  </p>
                  {highlighted[i] ? (
                    <div
                      className="text-sm overflow-x-auto [&_pre]:p-4 [&_pre]:m-0"
                      dangerouslySetInnerHTML={{ __html: highlighted[i]! }}
                    />
                  ) : (
                    <p className="px-4 py-3 text-sm italic text-wood-400">
                      Empty
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {sections.runnablePython !== null &&
          sections.runnablePython.trim() !== "" && (
            <section className="rounded-cozy-lg border border-wood-100 bg-cream-50 shadow-cozy p-5">
              <p className="label-eyebrow mb-3">Run the program</p>
              <WorkSampleRunner
                code={sections.runnablePython}
                files={runFiles}
              />
            </section>
          )}

        {sections.answers.length > 0 && (
          <section className="rounded-cozy-lg border border-wood-100 bg-cream-50 shadow-cozy p-5">
            <p className="label-eyebrow mb-3">Answers</p>
            <ol className="space-y-3">
              {sections.answers.map((qa, i) => (
                <li key={i} className="text-sm">
                  <p className="font-medium text-wood-900">
                    {i + 1}. {qa.prompt}
                  </p>
                  <p className="mt-0.5 flex items-start gap-1.5 text-wood-700 whitespace-pre-wrap">
                    {qa.correct === true && (
                      <Check className="w-4 h-4 text-sage-600 flex-shrink-0 mt-0.5" />
                    )}
                    {qa.correct === false && (
                      <X className="w-4 h-4 text-terracotta-600 flex-shrink-0 mt-0.5" />
                    )}
                    {qa.answer}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {sections.text && (
          <section className="rounded-cozy-lg border border-wood-100 bg-cream-50 shadow-cozy p-5">
            <p className="label-eyebrow mb-2">Student work</p>
            <p className="text-sm text-wood-900 whitespace-pre-wrap leading-relaxed">
              {sections.text}
            </p>
          </section>
        )}

        {s.media.length > 0 && (
          <section className="space-y-3">
            <p className="label-eyebrow">Screenshots &amp; recordings</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {s.media.map((m) =>
                m.kind === "video" ? (
                  <video
                    key={m.path}
                    src={urlFor(m.path)}
                    controls
                    preload="metadata"
                    className="w-full rounded-cozy border border-wood-200 bg-black"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                  <img
                    key={m.path}
                    src={urlFor(m.path)}
                    alt="Student screenshot"
                    className="w-full rounded-cozy border border-wood-200"
                  />
                )
              )}
            </div>
          </section>
        )}

        {s.files.length > 0 && (
          <section className="rounded-cozy-lg border border-wood-100 bg-cream-50 shadow-cozy p-5">
            <p className="label-eyebrow mb-2">Files the student added</p>
            <ul className="divide-y divide-wood-100">
              {s.files.map((f) => {
                const Icon = fileIcon(f.name);
                return (
                  <li key={f.path} className="flex items-center gap-2 py-1.5">
                    <Icon className="w-4 h-4 text-wood-500" />
                    <a
                      href={urlFor(f.path)}
                      download={f.name}
                      className="font-mono text-sm text-terracotta-700 hover:underline"
                    >
                      {f.name}
                    </a>
                    <span className="text-xs text-wood-400">
                      {formatFileSize(f.size)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {sections.code.length === 0 &&
          !sections.text &&
          sections.answers.length === 0 &&
          s.media.length === 0 && (
            <p className="text-sm italic text-wood-500">
              Nothing was written for this assignment.
            </p>
          )}
      </main>

      <footer className="px-6 py-4 text-center text-xs text-wood-400">
        A snapshot of this student&apos;s work as it was turned in.
      </footer>
    </div>
  );
}
