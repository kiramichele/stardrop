"use server";

import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFullTeacher } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { COURSE_COOKIE, isCourseToolKey } from "@/lib/courses";

// Course management: create (optionally copying content from another
// course), edit name/term/tools, archive / un-archive. Admin client, gated
// by requireFullTeacher() — limited staff can switch courses but not edit.

type Admin = ReturnType<typeof createAdminClient>;

function parseTools(formData: FormData): string[] {
  return formData.getAll("tools").map(String).filter(isCourseToolKey);
}

async function selectCourse(courseId: string) {
  (await cookies()).set(COURSE_COOKIE, courseId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function createCourse(formData: FormData) {
  await requireFullTeacher();
  const name = formData.get("name")?.toString().trim();
  const term = formData.get("term")?.toString().trim() ?? "";
  if (!name) throw new Error("Course name required");

  const admin = createAdminClient();
  const { data: course, error } = await admin
    .from("courses")
    .insert({ name, term, tools: parseTools(formData) })
    .select("id")
    .single();
  if (error || !course) {
    throw new Error(error?.message ?? "Couldn't create the course");
  }

  const copyFrom = formData.get("copy_from")?.toString() || "";
  if (copyFrom) {
    await copyCourseContent(admin, copyFrom, course.id, {
      lessons: formData.get("copy_lessons") === "on",
      slideshows: formData.get("copy_slideshows") === "on",
      rubrics: formData.get("copy_rubrics") === "on",
      examPrep: formData.get("copy_exam_prep") === "on",
    });
  }

  // Jump straight into the new course.
  await selectCourse(course.id);
  revalidatePath("/", "layout");
  redirect("/teacher/courses");
}

export async function updateCourse(courseId: string, formData: FormData) {
  await requireFullTeacher();
  const name = formData.get("name")?.toString().trim();
  const term = formData.get("term")?.toString().trim() ?? "";
  if (!name) throw new Error("Course name required");

  const { error } = await createAdminClient()
    .from("courses")
    .update({
      name,
      term,
      tools: parseTools(formData),
      updated_at: new Date().toISOString(),
    })
    .eq("id", courseId);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
}

/**
 * Archive hides a course from its students and from the switcher; its
 * data stays and it can still be opened from Courses → Archived.
 */
export async function setCourseArchived(courseId: string, archived: boolean) {
  await requireFullTeacher();
  const { error } = await createAdminClient()
    .from("courses")
    .update({
      archived_at: archived ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", courseId);
  if (error) throw new Error(error.message);

  // Archiving the course you're in moves you to an active one.
  const jar = await cookies();
  if (archived && jar.get(COURSE_COOKIE)?.value === courseId) {
    jar.delete(COURSE_COOKIE);
  }
  revalidatePath("/", "layout");
}

/** Open a course (any, including archived) from the Courses page. */
export async function openCourse(courseId: string) {
  await requireFullTeacher();
  await selectCourse(courseId);
  revalidatePath("/", "layout");
  redirect("/teacher");
}

// =============================================================
// Copying content into a new course
// -------------------------------------------------------------
// Only teaching materials, never students/grades/submissions. Assignments
// aren't copied: they belong to periods, and a new course has none yet.
// Copied units and lessons start unpublished so nothing appears to
// students until you're ready. Lesson/slideshow HTML files are duplicated
// in storage so editing the copy never changes the original.
// =============================================================

async function copyCourseContent(
  admin: Admin,
  fromId: string,
  toId: string,
  what: {
    lessons: boolean;
    slideshows: boolean;
    rubrics: boolean;
    examPrep: boolean;
  }
) {
  const lessonIdMap = new Map<string, string>();

  if (what.lessons) {
    const { data: units } = await admin
      .from("units")
      .select("id, title, description, order")
      .eq("course_id", fromId);
    // Fresh ids up front, so old→new mapping never depends on insert order.
    const unitIdMap = new Map<string, string>();
    const unitRows = (units ?? []).map((u) => {
      const id = randomUUID();
      unitIdMap.set(u.id, id);
      return {
        id,
        course_id: toId,
        title: u.title,
        description: u.description,
        order: u.order,
        published: false,
      };
    });
    if (unitRows.length > 0) {
      await admin.from("units").insert(unitRows);

      const { data: lessons } = await admin
        .from("lessons")
        .select("id, unit_id, title, order, html_url, completion_required_for_next")
        .in("unit_id", [...unitIdMap.keys()]);
      const filesToCopy: Array<{ from: string; to: string }> = [];
      const lessonRows = (lessons ?? []).map((l) => {
        const id = randomUUID();
        lessonIdMap.set(l.id, id);
        if (l.html_url) filesToCopy.push({ from: l.id, to: id });
        return {
          id,
          unit_id: unitIdMap.get(l.unit_id)!,
          title: l.title,
          order: l.order,
          published: false,
          completion_required_for_next: l.completion_required_for_next,
          html_url: l.html_url ? `/api/files/lessons/${id}.html` : null,
        };
      });
      if (lessonRows.length > 0) {
        await admin.from("lessons").insert(lessonRows);
        for (const f of filesToCopy) {
          const { error } = await admin.storage
            .from("lessons")
            .copy(`${f.from}.html`, `${f.to}.html`);
          if (error) {
            // No file to copy (or copy failed): don't point at a missing file.
            await admin.from("lessons").update({ html_url: null }).eq("id", f.to);
          }
        }
      }
    }
  }

  if (what.slideshows) {
    const { data: shows } = await admin
      .from("slideshows")
      .select("id, class_date, title, description, html_url, lesson_ids, async_note")
      .eq("course_id", fromId);
    for (const s of shows ?? []) {
      const id = randomUUID();
      const { error } = await admin.from("slideshows").insert({
        id,
        course_id: toId,
        class_date: s.class_date,
        title: s.title,
        description: s.description,
        async_note: s.async_note,
        // Point at the copied lessons; drop links to lessons not copied.
        lesson_ids: (s.lesson_ids ?? [])
          .map((lid) => lessonIdMap.get(lid))
          .filter((x): x is string => !!x),
        // Assignments belong to the old course's periods — not carried over.
        assignment_ids: [],
        html_url: null,
      });
      if (error || !s.html_url) continue;
      const { error: copyErr } = await admin.storage
        .from("lessons")
        .copy(`slideshows/${s.id}.html`, `slideshows/${id}.html`);
      if (!copyErr) {
        await admin
          .from("slideshows")
          .update({ html_url: `/api/files/lessons/slideshows/${id}.html` })
          .eq("id", id);
      }
    }
  }

  if (what.rubrics) {
    const { data: rubrics } = await admin
      .from("rubrics")
      .select("name, criteria")
      .eq("course_id", fromId);
    if (rubrics && rubrics.length > 0) {
      await admin
        .from("rubrics")
        .insert(rubrics.map((r) => ({ ...r, course_id: toId })));
    }
  }

  if (what.examPrep) {
    const [{ data: terms }, { data: questions }, { data: examples }] =
      await Promise.all([
        admin
          .from("glossary_terms")
          .select("term, definition, related_terms")
          .eq("course_id", fromId),
        admin
          .from("exam_questions")
          .select(
            "question, code, choice_a, choice_b, choice_c, choice_d, correct, explanation, category"
          )
          .eq("course_id", fromId),
        admin
          .from("code_examples")
          .select("title, description, code, category")
          .eq("course_id", fromId),
      ]);
    if (terms?.length) {
      await admin
        .from("glossary_terms")
        .insert(terms.map((t) => ({ ...t, course_id: toId })));
    }
    if (questions?.length) {
      await admin
        .from("exam_questions")
        .insert(questions.map((q) => ({ ...q, course_id: toId })));
    }
    if (examples?.length) {
      await admin
        .from("code_examples")
        .insert(examples.map((c) => ({ ...c, course_id: toId })));
    }
  }
}
