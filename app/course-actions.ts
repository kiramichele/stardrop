"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getAllCourses, getCourseScope } from "@/lib/courses-server";
import { COURSE_COOKIE } from "@/lib/courses";

/**
 * Switch the current course (teachers: any course, including archived ones;
 * students: only active courses they're enrolled in). Remembered in a
 * cookie; getCourseScope() re-validates it on every request, so a stale or
 * someone-else's cookie on a shared computer just falls back.
 */
export async function switchCourse(
  courseId: string
): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const allowed =
    user.role === "teacher"
      ? (await getAllCourses()).some((c) => c.id === courseId)
      : (await getCourseScope()).courses.some((c) => c.id === courseId);
  if (!allowed) return { ok: false, error: "You don't have that course." };

  (await cookies()).set(COURSE_COOKIE, courseId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
