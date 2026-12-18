import { cache } from "react";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/auth";
import {
  COURSE_COOKIE,
  rowToCourse,
  type Course,
  type CourseToolKey,
} from "@/lib/courses";

// Which course is "current" for the signed-in user, and which periods
// (classes) belong to it. Every course-scoped page/query goes through
// getCourseScope() so Game Design and CS Principles never mix.
//
// Teachers: any course; the selection lives in a cookie set by the course
// switcher (falls back to the oldest active course). Archived courses can
// be opened from Courses → Archived and show a read-only banner.
//
// Students: only active courses they're enrolled in (via a period). A
// student in two courses gets the same switcher; their classIds are only
// the periods they're actually enrolled in.

export type CourseScope = {
  role: "teacher" | "student";
  /** The current course, or null (no courses yet / student not enrolled). */
  course: Course | null;
  /** Courses the switcher offers (active ones; plus current if archived). */
  courses: Course[];
  /** Period ids in the current course (student: only their own periods). */
  classIds: string[];
  /** Current course is archived. */
  archived: boolean;
};

const SELECT = "id, name, term, tools, archived_at, created_at";

export async function getAllCourses(): Promise<Course[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("courses")
    .select(SELECT)
    .order("created_at", { ascending: true });
  return (data ?? []).map(rowToCourse);
}

export const getCourseScope = cache(async (): Promise<CourseScope> => {
  const user = await getCurrentUser();
  const cookieId = (await cookies()).get(COURSE_COOKIE)?.value ?? null;
  const admin = createAdminClient();

  if (user?.role === "teacher") {
    const all = await getAllCourses();
    const active = all.filter((c) => !c.archivedAt);
    const course =
      all.find((c) => c.id === cookieId) ?? active[0] ?? all[0] ?? null;
    let classIds: string[] = [];
    if (course) {
      const { data } = await admin
        .from("classes")
        .select("id")
        .eq("course_id", course.id);
      classIds = (data ?? []).map((c) => c.id);
    }
    const courses =
      course && course.archivedAt ? [...active, course] : active;
    return {
      role: "teacher",
      course,
      courses,
      classIds,
      archived: !!course?.archivedAt,
    };
  }

  // Student (or signed-out — treated as a student with nothing).
  if (!user) {
    return { role: "student", course: null, courses: [], classIds: [], archived: false };
  }
  const { data: enr } = await admin
    .from("enrollments")
    .select("class_id, classes(course_id)")
    .eq("user_id", user.id);
  const classCourse = new Map<string, string>();
  for (const e of enr ?? []) {
    const k = Array.isArray(e.classes) ? e.classes[0] : e.classes;
    if (k?.course_id) classCourse.set(e.class_id, k.course_id);
  }
  const courseIds = [...new Set(classCourse.values())];
  let courses: Course[] = [];
  if (courseIds.length > 0) {
    const { data } = await admin
      .from("courses")
      .select(SELECT)
      .in("id", courseIds)
      .is("archived_at", null)
      .order("created_at", { ascending: true });
    courses = (data ?? []).map(rowToCourse);
  }
  const course = courses.find((c) => c.id === cookieId) ?? courses[0] ?? null;
  const classIds = course
    ? [...classCourse.entries()]
        .filter(([, cid]) => cid === course.id)
        .map(([classId]) => classId)
    : [];
  return { role: "student", course, courses, classIds, archived: false };
});

/** Current course id for a teacher action; throws if there isn't one. */
export async function requireCourseId(): Promise<string> {
  const { course } = await getCourseScope();
  if (!course) throw new Error("Create a course first (Courses page).");
  return course.id;
}

/** Lesson ids in a course (via its units). */
export async function getCourseLessonIds(courseId: string): Promise<string[]> {
  const admin = createAdminClient();
  const { data: units } = await admin
    .from("units")
    .select("id")
    .eq("course_id", courseId);
  const unitIds = (units ?? []).map((u) => u.id);
  if (unitIds.length === 0) return [];
  const { data: lessons } = await admin
    .from("lessons")
    .select("id")
    .in("unit_id", unitIds);
  return (lessons ?? []).map((l) => l.id);
}

/** A course's name by id (for public, no-login pages). */
export async function getCourseName(courseId: string): Promise<string | null> {
  const { data } = await createAdminClient()
    .from("courses")
    .select("name")
    .eq("id", courseId)
    .maybeSingle();
  return data?.name ?? null;
}

/** The name of the course a class (period) belongs to. */
export async function getCourseNameForClass(
  classId: string
): Promise<string | null> {
  const { data } = await createAdminClient()
    .from("classes")
    .select("course_id")
    .eq("id", classId)
    .maybeSingle();
  return data ? getCourseName(data.course_id) : null;
}

/** Ids of courses that have an optional tool switched on. */
export async function courseIdsWithTool(
  tool: CourseToolKey
): Promise<Set<string>> {
  const { data } = await createAdminClient()
    .from("courses")
    .select("id")
    .contains("tools", [tool]);
  return new Set((data ?? []).map((c) => c.id));
}

/** Whether the course a class (period) belongs to has a tool switched on. */
export async function classHasTool(
  classId: string,
  tool: CourseToolKey
): Promise<boolean> {
  const { data } = await createAdminClient()
    .from("classes")
    .select("course_id")
    .eq("id", classId)
    .maybeSingle();
  if (!data?.course_id) return false;
  return (await courseIdsWithTool(tool)).has(data.course_id);
}

/** Whether a collaborative group's assignment is in a course with the tool. */
export async function groupHasTool(
  groupId: string,
  tool: CourseToolKey
): Promise<boolean> {
  const admin = createAdminClient();
  const { data: group } = await admin
    .from("assignment_groups")
    .select("assignment_id")
    .eq("id", groupId)
    .maybeSingle();
  if (!group) return false;
  const { data: assignment } = await admin
    .from("assignments")
    .select("class_id")
    .eq("id", group.assignment_id)
    .maybeSingle();
  return assignment ? classHasTool(assignment.class_id, tool) : false;
}
