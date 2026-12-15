"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftOpen, PanelLeftClose } from "lucide-react";
import {
  teacherNav,
  studentNav,
  limitedStaffNav,
  navForCourse,
  type NavItem,
} from "./nav";
import { CourseSwitcher, type SwitcherCourse } from "./CourseSwitcher";
import { useShell } from "./ShellContext";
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
  const { focus } = useShell();
  // In focus mode the full menu slides out over the page on demand.
  const [open, setOpen] = useState(false);
  const items = navForCourse(
    role === "teacher"
      ? limited
        ? limitedStaffNav
        : teacherNav
      : studentNav,
    tools
  );
  const home = limited ? "/teacher/classes" : role === "teacher" ? "/teacher" : "/student";
  const isActive = (item: NavItem) =>
    pathname === item.href ||
    (item.href !== `/${role}` && pathname.startsWith(item.href));

  // Close the slide-out after navigating or leaving focus mode.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset UI state on route change
    setOpen(false);
  }, [pathname, focus]);

  // Esc closes the slide-out.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!focus) {
    return (
      <aside className="hidden md:flex w-60 flex-col bg-cream-50/80 backdrop-blur-sm border-r border-wood-100/70">
        <FullMenu
          home={home}
          courses={courses}
          currentCourseId={currentCourseId}
          items={items}
          isActive={isActive}
        />
      </aside>
    );
  }

  return (
    <>
      {/* Icon rail: keeps every page one click away in little room. */}
      <aside className="hidden md:flex w-14 flex-shrink-0 flex-col items-center gap-1 py-3 bg-cream-50/80 backdrop-blur-sm border-r border-wood-100/70">
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Show menu"
          aria-label="Show menu"
          aria-expanded={open}
          className="mb-2 p-2 rounded-cozy text-wood-600 hover:bg-cream-200 hover:text-wood-900"
        >
          <PanelLeftOpen className="w-5 h-5" strokeWidth={1.75} />
        </button>
        {items
          .filter((item) => !item.comingSoon)
          .map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-label={item.label}
                className={[
                  "p-2 rounded-cozy transition-colors duration-150",
                  active
                    ? "bg-terracotta-100/70 text-terracotta-800"
                    : "text-wood-600 hover:bg-cream-200 hover:text-wood-900",
                ].join(" ")}
              >
                <Icon className="w-4 h-4" strokeWidth={active ? 2 : 1.75} />
              </Link>
            );
          })}
      </aside>

      {open && (
        <div className="hidden md:block fixed inset-0 z-40">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-wood-900/20"
          />
          <aside className="absolute inset-y-0 left-0 w-60 flex flex-col overflow-y-auto bg-cream-50 border-r border-wood-100 shadow-cozy-lg animate-fade-in">
            <button
              type="button"
              onClick={() => setOpen(false)}
              title="Hide menu"
              aria-label="Hide menu"
              className="absolute top-4 right-3 p-1.5 rounded-cozy text-wood-500 hover:bg-cream-200 hover:text-wood-900"
            >
              <PanelLeftClose className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <FullMenu
              home={home}
              courses={courses}
              currentCourseId={currentCourseId}
              items={items}
              isActive={isActive}
            />
          </aside>
        </div>
      )}
    </>
  );
}

function FullMenu({
  home,
  courses,
  currentCourseId,
  items,
  isActive,
}: {
  home: string;
  courses: SwitcherCourse[];
  currentCourseId: string | null;
  items: NavItem[];
  isActive: (item: NavItem) => boolean;
}) {
  return (
    <>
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
          const active = isActive(item);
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
                active
                  ? "bg-terracotta-100/70 text-terracotta-800 font-semibold"
                  : "text-wood-700 hover:bg-cream-200 hover:text-wood-900",
              ].join(" ")}
            >
              <Icon className="w-4 h-4" strokeWidth={active ? 2 : 1.75} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-6 py-5 border-t border-wood-100/70">
        <p className="text-[0.7rem] text-wood-400">v1 · Phase 2 in progress</p>
      </div>
    </>
  );
}
