"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { switchCourse } from "@/app/course-actions";

export type SwitcherCourse = { id: string; name: string; archived: boolean };

/**
 * The course name under the Stardrop logo. With more than one course it
 * becomes a dropdown; switching jumps to the top of the current section
 * (a detail page from the old course wouldn't make sense in the new one).
 */
export function CourseSwitcher({
  courses,
  currentId,
}: {
  courses: SwitcherCourse[];
  currentId: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const current = courses.find((c) => c.id === currentId) ?? null;

  if (courses.length <= 1) {
    return (
      <p className="text-[0.7rem] uppercase tracking-wide-label text-wood-500 mt-1.5 font-semibold truncate">
        {current?.name ?? "No course yet"}
      </p>
    );
  }

  function onChange(id: string) {
    startTransition(async () => {
      const res = await switchCourse(id);
      if (!res.ok) return;
      const segs = pathname.split("/").filter(Boolean);
      const keep = segs[0] === "teacher" || segs[0] === "student" ? 2 : 1;
      router.push("/" + segs.slice(0, keep).join("/"));
      router.refresh();
    });
  }

  return (
    <label className="block mt-1.5">
      <span className="sr-only">Current course</span>
      <select
        value={currentId ?? ""}
        disabled={pending}
        onChange={(e) => onChange(e.target.value)}
        className="w-full text-[0.7rem] uppercase tracking-wide-label font-semibold text-wood-600 bg-transparent border border-wood-200 rounded-cozy px-2 py-1 cursor-pointer hover:border-wood-300 focus:outline-none focus:border-terracotta-400 disabled:opacity-60"
      >
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {c.archived ? " (archived)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
