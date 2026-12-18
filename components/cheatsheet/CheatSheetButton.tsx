import Link from "next/link";
import { BookOpen } from "lucide-react";

/**
 * Opens the cheat sheet for the editor's language (Python, or C# & Unity)
 * in a new tab — dropped next to every code editor (Playground, code
 * assignments) so it's always in reach without losing what's in the editor.
 */
export function CheatSheetButton({
  language = "csharp",
  section,
  className = "",
}: {
  language?: "csharp" | "python";
  /** Section id to open at (e.g. "py-turtle"). */
  section?: string;
  className?: string;
}) {
  return (
    <Link
      href={`/cheatsheet?lang=${language}${section ? `#${section}` : ""}`}
      target="_blank"
      rel="noopener noreferrer"
      title={
        language === "python"
          ? "Open the Python cheat sheet in a new tab"
          : "Open the C# & Unity cheat sheet in a new tab"
      }
      className={[
        "inline-flex items-center gap-1.5 px-3 py-2 rounded-cozy border border-wood-200 bg-cream-50 text-sm text-wood-700 hover:border-terracotta-300 hover:text-terracotta-700 hover:bg-cream-100 transition-colors flex-shrink-0",
        className,
      ].join(" ")}
    >
      <BookOpen className="w-3.5 h-3.5" strokeWidth={2} />
      Cheat sheet
    </Link>
  );
}
