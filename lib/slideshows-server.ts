import { createAdminClient } from "@/lib/supabase/admin";
import type { Slideshow } from "@/lib/slideshows";
import { easternDateString } from "@/lib/slideshows";

import { getCourseScope, requireCourseId } from "@/lib/courses-server";
import { NO_COURSE_ID } from "@/lib/courses";

// Slideshows belong to a course (one per date per course). Reads use the
// signed-in user's current course.

type SlideshowRow = {
  id: string;
  course_id: string;
  class_date: string;
  title: string;
  description: string | null;
  html_url: string | null;
  lesson_ids: string[] | null;
  assignment_ids: string[] | null;
  async_note: string | null;
};

export type SlideshowInsert = {
  class_date: string;
  title: string;
  description: string | null;
  lesson_ids: string[];
  assignment_ids: string[];
  async_note: string | null;
};

export type SlideshowPatch = Partial<{
  class_date: string;
  title: string;
  description: string | null;
  html_url: string | null;
  lesson_ids: string[];
  assignment_ids: string[];
  async_note: string | null;
  updated_at: string;
}>;

function rowToSlideshow(r: SlideshowRow): Slideshow {
  return {
    id: r.id,
    courseId: r.course_id,
    classDate: r.class_date,
    title: r.title,
    description: r.description,
    htmlUrl: r.html_url,
    lessonIds: r.lesson_ids ?? [],
    assignmentIds: r.assignment_ids ?? [],
    asyncNote: r.async_note ?? null,
  };
}

async function currentCourseId(): Promise<string> {
  return (await getCourseScope()).course?.id ?? NO_COURSE_ID;
}

/** The current course's slideshows, newest date first. */
export async function getSlideshows(): Promise<Slideshow[]> {
  const { data } = await createAdminClient()
    .from("slideshows")
    .select("*")
    .eq("course_id", await currentCourseId())
    .order("class_date", { ascending: false });
  return (data ?? []).map(rowToSlideshow);
}

/** The current course's slideshow for a date, if any. */
export async function getSlideshowByDate(
  date: string
): Promise<Slideshow | null> {
  const { data } = await createAdminClient()
    .from("slideshows")
    .select("*")
    .eq("course_id", await currentCourseId())
    .eq("class_date", date)
    .maybeSingle();
  return data ? rowToSlideshow(data) : null;
}

export async function getSlideshow(id: string): Promise<Slideshow | null> {
  const { data } = await createAdminClient()
    .from("slideshows")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  return data ? rowToSlideshow(data) : null;
}

/** Insert into the current course. */
export async function insertSlideshowRow(row: SlideshowInsert) {
  const course_id = await requireCourseId();
  return createAdminClient()
    .from("slideshows")
    .insert({ ...row, course_id })
    .select("id")
    .single();
}

export async function updateSlideshowRow(id: string, patch: SlideshowPatch) {
  return createAdminClient().from("slideshows").update(patch).eq("id", id);
}

export async function deleteSlideshowRow(id: string) {
  return createAdminClient().from("slideshows").delete().eq("id", id);
}

/** Resolve a slideshow's linked lesson/assignment ids to titles. */
export type LinkedAssignment = {
  id: string;
  title: string;
  classId: string;
  groupId: string | null;
};

export async function resolveSlideshowLinks(s: Slideshow): Promise<{
  lessons: Array<{ id: string; title: string }>;
  assignments: LinkedAssignment[];
}> {
  const admin = createAdminClient();
  let lessons: Array<{ id: string; title: string }> = [];
  let assignments: LinkedAssignment[] = [];

  if (s.lessonIds.length > 0) {
    const { data } = await admin
      .from("lessons")
      .select("id, title")
      .in("id", s.lessonIds);
    lessons = data ?? [];
  }
  if (s.assignmentIds.length > 0) {
    const { data } = await admin
      .from("assignments")
      .select("id, title, class_id, assignment_group_id")
      .in("id", s.assignmentIds);
    assignments = (data ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      classId: a.class_id,
      groupId: a.assignment_group_id,
    }));
  }
  return { lessons, assignments };
}

/**
 * Published assignments (in the current course's periods) whose due date lands on `date` ("YYYY-MM-DD"), compared
 * in Eastern time. Powers the "assignments due today" line on the daily plan.
 */
export async function getAssignmentsDueOn(
  date: string
): Promise<LinkedAssignment[]> {
  const admin = createAdminClient();
  const { classIds } = await getCourseScope();
  const { data } = await admin
    .from("assignments")
    .select("id, title, due_date, class_id, assignment_group_id")
    .eq("published", true)
    .in("class_id", classIds);
  return (data ?? [])
    .filter(
      (a) =>
        typeof a.due_date === "string" &&
        easternDateString(new Date(a.due_date)) === date
    )
    .map((a) => ({
      id: a.id,
      title: a.title,
      classId: a.class_id,
      groupId: a.assignment_group_id,
    }));
}
