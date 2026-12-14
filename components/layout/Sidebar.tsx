"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { teacherNav, studentNav, limitedStaffNav, navForCourse } from "./nav";
import { CourseSwitcher, type SwitcherCourse } from "./CourseSwitcher";
import type { CourseToolKey } from "@/lib/courses";

interface SidebarProps {
  role: "teacher" | "student";
  limited?: boolean;
  tools: CourseToolKey[];
  courses: SwitcherCourse[];
  currentCourseId: string | null;
}

export function Sidebar({
  role,
  limited = false,
  tools,
  courses,
  currentCourseId,
}: SidebarProps) {
  const pathname = usePathname();
  const items = navForCourse(
    role === "teacher"
      ? limited
        ? limitedStaffNav
        : teacherNav
      : studentNav,
    tools
  );
  const home = limited ? "/teacher/classes" : role === "teacher" ? "/teacher" : "/student";

  return (
    <aside className="hidden md:flex w-60 flex-col bg-cream-50/80 backdrop-blur-sm border-r border-wood-100/70">
      <div className="px-6 py-6">
        <Link href={home} className="block">
          <h1 className="font-display text-2xl text-terracotta-700 leading-none">
            Stardrop
          </h1>
        </Link>
        <CourseSwitcher courses={courses} currentId={currentCourseId} />
      </div>

      <nav className="flex-1 px-3 py-2 space-y-0.5">
        {items.map((item) => {
          const isActive =
            pathname === item.href ||
            (item.href !== `/${role}` && pathname.startsWith(item.href));
          const Icon = item.icon;

          if (item.comingSoon) {
            return (
              <div
                key={item.href}
                className="flex items-center gap-3 px-3 py-2 rounded-cozy text-wood-400 cursor-not-allowed"
                title="Coming soon"
              >
                <Icon className="w-4 h-4" strokeWidth={1.75} />
                <span className="text-sm">{item.label}</span>
                <span className="ml-auto text-[0.65rem] uppercase tracking-wide-label">
                  soon
                </span>
              </div>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              className={[
                "flex items-center gap-3 px-3 py-2 rounded-cozy text-sm transition-colors duration-150",
                isActive
                  ? "bg-terracotta-100/70 text-terracotta-800 font-semibold"
                  : "text-wood-700 hover:bg-cream-200 hover:text-wood-900",
              ].join(" ")}
            >
              <Icon className="w-4 h-4" strokeWidth={isActive ? 2 : 1.75} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-6 py-5 border-t border-wood-100/70">
        <p className="text-[0.7rem] text-wood-400">v1 · Phase 2 in progress</p>
      </div>
    </aside>
  );
}