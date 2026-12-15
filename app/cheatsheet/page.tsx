import Link from "next/link";
import { BookOpen } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import {
  CheatSheetContent,
  BackToTop,
  type CheatSheetLanguage,
} from "@/components/cheatsheet/CheatSheetContent";
import { getCourseScope } from "@/lib/courses-server";

const COPY: Record<CheatSheetLanguage, { title: string; description: string }> = {
  python: {
    title: "Python cheat sheet",
    description:
      "Variables, loops, lists, functions, AP CSP pseudocode, turtle, and pygame, all on one page. Ctrl/⌘+F to jump straight to what you need.",
  },
  csharp: {
    title: "C# & Unity cheat sheet",
    description:
      "Variables, control flow, classes, and every MonoBehaviour method, all on one page. Ctrl/⌘+F to jump straight to what you need.",
  },
};

export default async function CheatSheetPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const [{ lang }, { course }] = await Promise.all([
    searchParams,
    getCourseScope(),
  ]);
  // Courses with the Unity tools (Game Design) teach C#; the rest Python.
  const hasCSharp = !!course?.tools.includes("unity_lab");
  const language: CheatSheetLanguage =
    lang === "python" || lang === "csharp"
      ? lang
      : hasCSharp
        ? "csharp"
        : "python";
  const other: CheatSheetLanguage = language === "python" ? "csharp" : "python";

  return (
    <div id="top">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5" strokeWidth={2} />
            Reference
          </span>
        }
        title={COPY[language].title}
        description={COPY[language].description}
        action={
          <Link
            href={`/cheatsheet?lang=${other}`}
            className="text-sm text-wood-600 hover:text-terracotta-700 underline underline-offset-2"
          >
            Switch to {other === "python" ? "Python" : "C# & Unity"}
          </Link>
        }
      />
      <CheatSheetContent language={language} />
      <div className="mt-10 pt-6 border-t border-wood-100">
        <BackToTop />
      </div>
    </div>
  );
}
