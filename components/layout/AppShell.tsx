import type { ReactNode } from "react";
import Link from "next/link";
import { Archive } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { ShellProvider, ShellMain } from "./ShellContext";
import type { UserProfile } from "@/lib/profile";
import { getCourseScope } from "@/lib/courses-server";

interface AppShellProps {
  children: ReactNode;
  user: UserProfile;
}

export async function AppShell({ children, user }: AppShellProps) {
  const role = user.role === "teacher" ? "teacher" : "student";
  const limited = user.role === "teacher" && user.limited_staff;

  // The current course drives the switcher and which optional tools show.
  const scope = await getCourseScope();
  const tools = scope.course?.tools ?? [];
  const courses = scope.courses.map((c) => ({
    id: c.id,
    name: c.name,
    archived: !!c.archivedAt,
  }));
  const currentCourseId = scope.course?.id ?? null;

  return (
    <ShellProvider>
    <div
      className={[
        "flex min-h-screen",
        user.reduced_motion ? "reduce-motion" : "",
      ].join(" ")}
    >
      <Sidebar
        role={role}
        limited={limited}
        tools={tools}
        courses={courses}
        currentCourseId={currentCourseId}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          user={user}
          tools={tools}
          courses={courses}
          currentCourseId={currentCourseId}
        />
        {scope.archived && scope.course && (
          <div className="bg-wood-100 border-b border-wood-200 px-6 py-2 text-sm text-wood-800 flex items-center gap-2">
            <Archive className="w-4 h-4 flex-shrink-0" strokeWidth={1.75} />
            <span>
              You&apos;re viewing <strong>{scope.course.name}</strong>, an
              archived course. Students can&apos;t see it.
            </span>
            {role === "teacher" && !limited && (
              <Link
                href="/teacher/courses"
                className="ml-auto font-medium text-terracotta-700 hover:text-terracotta-800 whitespace-nowrap"
              >
                Manage courses
              </Link>
            )}
          </div>
        )}
        <ShellMain>{children}</ShellMain>
      </div>
    </div>
    </ShellProvider>
  );
}
