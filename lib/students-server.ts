import { createAdminClient } from "@/lib/supabase/admin";
import { getCourseScope } from "@/lib/courses-server";
import { asProfile, type UserProfile } from "@/lib/profile";
import { isAssignmentReady, effectiveDueDate } from "@/lib/assignments";
import { getExcusalsForStudent } from "@/lib/excusals-server";

// Teacher-facing: everything about one student in a single view.
// Uses the admin client (the calling page is requireTeacher()-gated).

export type StudentGradeRow = {
  assignmentId: string;
  title: string;
  type: string;
  points: number;
  dueDate: string | null;
  status: "draft" | "submitted" | "graded" | null;
  submissionId: string | null;
  score: number | null;
  excused: boolean;
  isPractice: boolean;
};

export type StudentOverview = {
  student: UserProfile;
  /** Not on UserProfile (teacher-only data) — kept as its own fields. Up to two. */
  parentEmail: string | null;
  parentEmail2: string | null;
  classes: { id: string; name: string; periodNumber: number | null }[];
  grades: StudentGradeRow[];
  lessonsCompleted: number;
  lessonsTotal: number;
  discussionPosts: number;
};

export async function getStudentOverview(
  studentId: string
): Promise<StudentOverview | null> {
  const admin = createAdminClient();

  const { data: userRow } = await admin
    .from("users")
    .select("*")
    .eq("id", studentId)
    .maybeSingle();
  if (!userRow) return null;
  const student = asProfile(userRow);
  const parentEmail = userRow.parent_email ?? null;
  const parentEmail2 = userRow.parent_email_2 ?? null;

  // Enrolled classes
  const { data: enrollmentRows } = await admin
    .from("enrollments")
    .select("class_id, classes(id, name, period_number)")
    .eq("user_id", studentId);
  const classes = (enrollmentRows ?? [])
    .map((e) => {
      const c = Array.isArray(e.classes) ? e.classes[0] : e.classes;
      return c
        ? { id: c.id, name: c.name, periodNumber: c.period_number }
        : null;
    })
    .filter(
      (c): c is { id: string; name: string; periodNumber: number | null } =>
        c !== null
    );
  const classIds = classes.map((c) => c.id);

  // Published assignments in the student's class(es)
  let assignments: Array<{
    id: string;
    title: string;
    type: string;
    points: number;
    due_date: string | null;
    due_date_1_5x: string | null;
    due_date_2x: string | null;
    interactive_html_url: string | null;
    is_practice: boolean;
  }> = [];
  if (classIds.length > 0) {
    const { data } = await admin
      .from("assignments")
      .select(
        "id, title, type, points, due_date, due_date_1_5x, due_date_2x, interactive_html_url, is_practice"
      )
      .in("class_id", classIds)
      .eq("published", true)
      .order("due_date", { ascending: true, nullsFirst: false });
    assignments = (data ?? []).filter(isAssignmentReady);
  }

  // The student's submissions + grades
  const { data: submissionRows } = await admin
    .from("submissions")
    .select("id, assignment_id, status, grades(score)")
    .eq("user_id", studentId);
  const subByAssignment = new Map(
    (submissionRows ?? []).map((s) => [s.assignment_id, s])
  );

  const excusals = await getExcusalsForStudent(studentId);

  const grades: StudentGradeRow[] = assignments.map((a) => {
    const sub = subByAssignment.get(a.id);
    const grade = sub
      ? Array.isArray(sub.grades)
        ? sub.grades[0]
        : sub.grades
      : null;
    return {
      assignmentId: a.id,
      title: a.title,
      type: a.type,
      points: a.points,
      dueDate: effectiveDueDate(a, student.extended_time),
      status: sub?.status ?? null,
      submissionId: sub?.id ?? null,
      score: grade?.score ?? null,
      excused: excusals.has(a.id),
      isPractice: a.is_practice,
    };
  });

  const [lessonsTotalRes, lessonsDoneRes, postsRes] = await Promise.all([
    admin
      .from("lessons")
      .select("id", { count: "exact", head: true })
      .eq("published", true),
    admin
      .from("lesson_completions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", studentId),
    admin
      .from("discussion_posts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", studentId)
      .is("deleted_at", null),
  ]);

  return {
    student,
    parentEmail,
    parentEmail2,
    classes,
    grades,
    lessonsCompleted: lessonsDoneRes.count ?? 0,
    lessonsTotal: lessonsTotalRes.count ?? 0,
    discussionPosts: postsRes.count ?? 0,
  };
}

// =============================================================
// Roster grouped by class — shared by the student roster page and the
// teacher's Constellation landing (browse portfolios by class).
// =============================================================

export type RosterGroupData = {
  key: string;
  label: string;
  students: {
    id: string;
    firstName: string;
    lastName: string;
    username: string;
    avatarUrl: string | null;
  }[];
};

function byName(
  a: RosterGroupData["students"][number],
  b: RosterGroupData["students"][number]
): number {
  return (
    a.lastName.localeCompare(b.lastName) ||
    a.firstName.localeCompare(b.firstName)
  );
}

/**
 * The current course's students, grouped by class (period order), plus an
 * "unassigned" tail of students who aren't in any class in any course.
 */
export async function getStudentRosterGroups(): Promise<RosterGroupData[]> {
  const admin = createAdminClient();
  const { classIds } = await getCourseScope();

  const [classesRes, enrollmentsRes, studentsRes] = await Promise.all([
    admin
      .from("classes")
      .select("id, name, period_number")
      .in("id", classIds)
      .order("period_number", { ascending: true, nullsFirst: false }),
    admin.from("enrollments").select("class_id, user_id"),
    admin.from("users").select("*").eq("role", "student"),
  ]);

  const students = (studentsRes.data ?? []).map(asProfile);
  const studentById = new Map(students.map((s) => [s.id, s]));
  const enrollments = enrollmentsRes.data ?? [];

  const toItem = (s: UserProfile) => ({
    id: s.id,
    firstName: s.first_name,
    lastName: s.last_name,
    username: s.username,
    avatarUrl: s.avatar_url,
  });

  const groups: RosterGroupData[] = [];
  // Anyone enrolled anywhere (any course) isn't "unassigned".
  const enrolledIds = new Set<string>(enrollments.map((e) => e.user_id));

  for (const c of classesRes.data ?? []) {
    const members = enrollments
      .filter((e) => e.class_id === c.id)
      .map((e) => {
        enrolledIds.add(e.user_id);
        return studentById.get(e.user_id);
      })
      .filter((s): s is UserProfile => s !== undefined)
      .map(toItem)
      .sort(byName);

    if (members.length > 0) {
      groups.push({
        key: c.id,
        label:
          c.period_number != null
            ? `${c.name} · Period ${c.period_number}`
            : c.name,
        students: members,
      });
    }
  }

  const unassigned = students
    .filter((s) => !enrolledIds.has(s.id))
    .map(toItem)
    .sort(byName);
  if (unassigned.length > 0) {
    groups.push({
      key: "__unassigned__",
      label: "Not enrolled in a class",
      students: unassigned,
    });
  }

  return groups;
}

// =============================================================
// Pinned reminders ("sticky notes") on a student
// =============================================================

export type StudentNote = {
  id: string;
  body: string;
  createdAt: string;
};

/** A student's pinned reminders, newest first. */
export async function getStudentNotes(
  studentId: string
): Promise<StudentNote[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("student_notes")
    .select("id, body, created_at")
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((n) => ({
    id: n.id,
    body: n.body,
    createdAt: n.created_at,
  }));
}
