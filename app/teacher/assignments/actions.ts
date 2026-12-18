"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireFullTeacher, getCurrentUser } from "@/lib/auth";
import { sendEmail, escapeHtml, appBaseUrl } from "@/lib/email";
import { notifyTeachersBySms } from "@/lib/sms-server";
import { createNotifications } from "@/lib/notifications-server";
import { computeAutoGrade, type AssignmentType } from "@/lib/assignments";
import { asProfile } from "@/lib/profile";
import type { Json } from "@/types/database";
import { resolveAssignmentRunMode } from "@/lib/playground";
import { isPackedDual, unpackDual } from "@/lib/pseudocode";

const VALID_TYPES: AssignmentType[] = [
  "code",
  "interactive_html",
  "short_answer",
  "discussion",
  "unity_upload",
  "devlog",
  "video_response",
  "peer_review",
  "check_in",
];

function parseMinimumWordCount(raw: string | undefined): number | null {
  if (!raw || raw.trim() === "") return null;
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n) || n <= 0) return null;
  return n;
}

/** A datetime-local form value → ISO string, or null when blank. */
function parseDate(raw: string | undefined): string | null {
  return raw && raw.trim() !== "" ? new Date(raw).toISOString() : null;
}

/**
 * Read the collaborative config off the form. Only Code assignments can be
 * collaborative; anything else is stored as non-collaborative.
 */
function parseCollabConfig(
  formData: FormData,
  type: AssignmentType
): {
  collaborative: boolean;
  group_mode: string | null;
  max_group_size: number | null;
  allow_solo: boolean;
  leader_submits_only: boolean;
} {
  const collaborative =
    type === "code" && formData.get("collaborative") === "on";
  if (!collaborative) {
    return {
      collaborative: false,
      group_mode: null,
      max_group_size: null,
      allow_solo: false,
      leader_submits_only: false,
    };
  }
  const modeRaw = formData.get("group_mode")?.toString() ?? "";
  const group_mode = ["random", "manual", "choice"].includes(modeRaw)
    ? modeRaw
    : "random";
  const maxRaw = formData.get("max_group_size")?.toString();
  const parsedMax = maxRaw ? Number.parseInt(maxRaw, 10) : NaN;
  const max_group_size =
    Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : null;
  const allow_solo = formData.get("allow_solo") === "on";
  const leader_submits_only = formData.get("leader_submits_only") === "on";
  return {
    collaborative: true,
    group_mode,
    max_group_size,
    allow_solo,
    leader_submits_only,
  };
}

export async function createAssignment(formData: FormData) {
  await requireFullTeacher();

  // The create form now offers multiple classes (checkboxes named
  // "class_ids"); fall back to the legacy single "class_id" field.
  const classIds = formData.getAll("class_ids").map(String).filter(Boolean);
  const legacyClassId = formData.get("class_id")?.toString();
  const targetClassIds =
    classIds.length > 0
      ? classIds
      : legacyClassId
        ? [legacyClassId]
        : [];
  const title = formData.get("title")?.toString().trim();
  const type = formData.get("type")?.toString() as AssignmentType;
  const instructions = formData.get("instructions")?.toString().trim() || null;
  const dueDateRaw = formData.get("due_date")?.toString();
  const pointsRaw = formData.get("points")?.toString();
  const lessonId = formData.get("lesson_id")?.toString() || null;
  const isUnitQuiz = formData.get("is_unit_quiz") === "on";
  const isPractice = formData.get("is_practice") === "on";
  const minWordsRaw = formData.get("minimum_word_count")?.toString();
  const rubricIdRaw = formData.get("rubric_id")?.toString();
  const rubricId = rubricIdRaw && rubricIdRaw !== "" ? rubricIdRaw : null;

  if (targetClassIds.length === 0) throw new Error("Pick at least one class");
  if (!title) throw new Error("Title required");
  if (!VALID_TYPES.includes(type)) throw new Error("Invalid assignment type");

  // Peer review references a SOURCE assignment (also stored one copy per class).
  const sourceRepId = formData.get("source_assignment_id")?.toString() || null;
  if (type === "peer_review" && !sourceRepId) {
    throw new Error("Pick the assignment students will review.");
  }

  const points = pointsRaw ? Number.parseInt(pointsRaw, 10) : 100;
  const dueDate = parseDate(dueDateRaw);
  const dueDate1_5x = parseDate(formData.get("due_date_1_5x")?.toString());
  const dueDate2x = parseDate(formData.get("due_date_2x")?.toString());
  const minimumWordCount = parseMinimumWordCount(minWordsRaw);

  const autoPublishToStarhub =
    formData.get("auto_publish_to_starhub") === "on";
  const requireCommit = formData.get("require_commit") === "on";
  // C# or Python, with or without a Run button (Unity practice lives in
  // Unity Lab); anything unrecognized is stored as plain C#.
  const codeRunMode = resolveAssignmentRunMode(
    formData.get("code_run_mode")?.toString()
  );

  const collab = parseCollabConfig(formData, type);

  // One assignment given to several classes is stored as one copy per class,
  // all sharing an assignment_group_id so the board can show them as a single
  // row and bulk actions hit every copy together.
  const groupId = crypto.randomUUID();

  const supabase = await createClient();

  // For peer review, resolve the source assignment's GROUP so each per-class
  // copy can link the source copy in its OWN class.
  let sourceGroupId: string | null = null;
  let sourceTitle: string | null = null;
  if (type === "peer_review" && sourceRepId) {
    const { data: srcRep } = await supabase
      .from("assignments")
      .select("assignment_group_id, title")
      .eq("id", sourceRepId)
      .maybeSingle();
    sourceGroupId = srcRep?.assignment_group_id ?? null;
    sourceTitle = srcRep?.title ?? null;
  }

  const createdIds: string[] = [];
  for (const classId of targetClassIds) {
    // The source copy in THIS class (falls back to the picked one).
    let sourceForClass: string | null = null;
    if (type === "peer_review" && sourceRepId) {
      let sq = supabase
        .from("assignments")
        .select("id")
        .eq("class_id", classId);
      sq = sourceGroupId
        ? sq.eq("assignment_group_id", sourceGroupId)
        : sq.eq("title", sourceTitle ?? "");
      const { data: srcCopy } = await sq.limit(1).maybeSingle();
      sourceForClass = srcCopy?.id ?? sourceRepId;
    }

    const { data, error } = await supabase
      .from("assignments")
      .insert({
        class_id: classId,
        assignment_group_id: groupId,
        lesson_id: lessonId,
        is_unit_quiz: isUnitQuiz,
        is_practice: isPractice,
        source_assignment_id: sourceForClass,
        title,
        // Cast: "devlog" isn't in the regenerated enum until the matching
        // migration is applied + types regen runs.
        type: type as unknown as "code",
        instructions,
        due_date: dueDate,
        due_date_1_5x: dueDate1_5x,
        due_date_2x: dueDate2x,
        points,
        minimum_word_count: minimumWordCount,
        rubric_id: rubricId,
        // Cast: columns not in regen'd types until the matching migration lands.
        auto_publish_to_starhub: autoPublishToStarhub,
        code_run_mode: codeRunMode,
        starter_code: type === "code" ? parseStarterCode(formData) : null,
        require_commit: requireCommit,
        collaborative: collab.collaborative,
        group_mode: collab.group_mode,
        max_group_size: collab.max_group_size,
        allow_solo: collab.allow_solo,
        leader_submits_only: collab.leader_submits_only,
      } as never)
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message ?? "Failed to create");
    createdIds.push(data.id);
  }

  // Optional HTML prompt — uploaded right here so the user doesn't have to
  // save then upload as a second step. Each copy gets its own file so they
  // stay independent. Only interactive_html / devlog / video_response
  // actually surface it to students.
  const htmlFile = formData.get("html_file");
  if (htmlFile instanceof File && htmlFile.size > 0) {
    try {
      for (const id of createdIds) {
        await uploadAssignmentHtml(id, htmlFile);
      }
    } catch (err) {
      throw new Error(
        err instanceof Error
          ? `Assignment saved, but HTML upload failed: ${err.message}`
          : "Assignment saved, but HTML upload failed."
      );
    }
  }

  revalidatePath("/teacher/assignments");
  // Straight to the detail page when it went to one class; otherwise back to
  // the board where the new grouped row shows all its classes.
  if (createdIds.length === 1) {
    redirect(`/teacher/assignments/${createdIds[0]}`);
  }
  redirect("/teacher/assignments");
}

const STARTER_CODE_MAX = 40_000;

/** Teacher starter code from the form: null when blank (side-by-side
 * starters count as blank when both halves are). */
function parseStarterCode(formData: FormData): string | null {
  const raw = formData.get("starter_code")?.toString() ?? "";
  const text = raw.replace(/\r\n/g, "\n").replace(/\s+$/, "");
  if (!text.trim()) return null;
  if (isPackedDual(text)) {
    const { pseudo, python } = unpackDual(text);
    if (!pseudo.trim() && !python.trim()) return null;
  }
  return text.slice(0, STARTER_CODE_MAX) + "\n";
}

export async function updateAssignment(
  assignmentId: string,
  formData: FormData
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireFullTeacher();

  const title = formData.get("title")?.toString().trim();
  const instructions = formData.get("instructions")?.toString().trim() || null;
  const dueDateRaw = formData.get("due_date")?.toString();
  const pointsRaw = formData.get("points")?.toString();
  const minWordsRaw = formData.get("minimum_word_count")?.toString();
  const rubricIdRaw = formData.get("rubric_id")?.toString();
  const rubricId = rubricIdRaw && rubricIdRaw !== "" ? rubricIdRaw : null;
  const lessonId = formData.get("lesson_id")?.toString() || null;
  const isUnitQuiz = formData.get("is_unit_quiz") === "on";
  const isPractice = formData.get("is_practice") === "on";

  if (!title) return { ok: false, error: "Title required" };
  // step="0.5" on the field — parseFloat so half-point values don't
  // silently truncate to whole numbers.
  const points = pointsRaw ? Number.parseFloat(pointsRaw) : 100;
  const dueDate = parseDate(dueDateRaw);
  const dueDate1_5x = parseDate(formData.get("due_date_1_5x")?.toString());
  const dueDate2x = parseDate(formData.get("due_date_2x")?.toString());
  const minimumWordCount = parseMinimumWordCount(minWordsRaw);

  const autoPublishToStarhub =
    formData.get("auto_publish_to_starhub") === "on";
  const requireCommit = formData.get("require_commit") === "on";
  // C# or Python, with or without a Run button (Unity practice lives in
  // Unity Lab); anything unrecognized is stored as plain C#.
  const codeRunMode = resolveAssignmentRunMode(
    formData.get("code_run_mode")?.toString()
  );

  // The edit form posts a hidden `type` so we can gate the collaborative
  // config the same way create does.
  const type = formData.get("type")?.toString() as AssignmentType;
  const collab = parseCollabConfig(formData, type);

  const supabase = await createClient();
  const { error } = await supabase
    .from("assignments")
    .update({
      title,
      instructions,
      due_date: dueDate,
      due_date_1_5x: dueDate1_5x,
      due_date_2x: dueDate2x,
      points,
      // Publish state is managed per-class by the "Publish to classes" panel,
      // so Save (Settings) intentionally leaves it untouched.
      minimum_word_count: minimumWordCount,
      rubric_id: rubricId,
      lesson_id: lessonId,
      is_unit_quiz: isUnitQuiz,
      is_practice: isPractice,
      auto_publish_to_starhub: autoPublishToStarhub,
      code_run_mode: codeRunMode,
      // Only code assignments post the field; leave others untouched.
      ...(formData.has("starter_code")
        ? { starter_code: parseStarterCode(formData) }
        : {}),
      require_commit: requireCommit,
      collaborative: collab.collaborative,
      group_mode: collab.group_mode,
      max_group_size: collab.max_group_size,
      allow_solo: collab.allow_solo,
      leader_submits_only: collab.leader_submits_only,
    } as never)
    .eq("id", assignmentId);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/teacher/assignments");
  revalidatePath(`/teacher/assignments/${assignmentId}`);
  return { ok: true };
}

/**
 * Clear the due date (and both extended-time due dates) across every
 * class this assignment was given to, not just the one currently open —
 * same sibling-copy lookup as deleteAssignment.
 */
export async function clearDueDatesForAllClasses(
  assignmentId: string
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  await requireFullTeacher();
  const admin = createAdminClient();

  const { data: a } = await admin
    .from("assignments")
    .select("assignment_group_id, title, type, lesson_id, is_unit_quiz")
    .eq("id", assignmentId)
    .maybeSingle();
  if (!a) return { ok: false, error: "Assignment not found." };

  let ids = [assignmentId];
  let q = admin.from("assignments").select("id");
  if (a.assignment_group_id) {
    q = q.eq("assignment_group_id", a.assignment_group_id);
  } else {
    q = q
      .eq("title", a.title)
      .eq("type", a.type)
      .eq("is_unit_quiz", a.is_unit_quiz);
    q = a.lesson_id ? q.eq("lesson_id", a.lesson_id) : q.is("lesson_id", null);
  }
  const { data: sibs } = await q;
  if (sibs && sibs.length > 0) ids = sibs.map((s) => s.id);

  const { error } = await admin
    .from("assignments")
    .update({
      due_date: null,
      due_date_1_5x: null,
      due_date_2x: null,
    } as never)
    .in("id", ids);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/teacher/assignments");
  revalidatePath("/student/assignments");
  for (const id of ids) revalidatePath(`/teacher/assignments/${id}`);
  return { ok: true, count: ids.length };
}

export async function deleteAssignment(assignmentId: string) {
  await requireFullTeacher();
  const admin = createAdminClient();

  // The board shows one row per assignment across its per-class copies, so
  // deleting removes the WHOLE group — otherwise the row lingers because
  // sibling copies in other classes still exist.
  const { data: a } = await admin
    .from("assignments")
    .select("assignment_group_id, title, type, lesson_id, is_unit_quiz")
    .eq("id", assignmentId)
    .maybeSingle();

  let ids = [assignmentId];
  if (a) {
    let q = admin.from("assignments").select("id");
    if (a.assignment_group_id) {
      q = q.eq("assignment_group_id", a.assignment_group_id);
    } else {
      q = q
        .eq("title", a.title)
        .eq("type", a.type)
        .eq("is_unit_quiz", a.is_unit_quiz);
      q = a.lesson_id ? q.eq("lesson_id", a.lesson_id) : q.is("lesson_id", null);
    }
    const { data: sibs } = await q;
    if (sibs && sibs.length > 0) ids = sibs.map((s) => s.id);
  }

  try {
    await admin.storage
      .from("lessons")
      .remove(ids.map((id) => `assignments/${id}.html`));
  } catch {
    // ignore — the row delete below is what matters
  }

  const { error } = await admin.from("assignments").delete().in("id", ids);
  if (error) throw new Error(error.message);

  revalidatePath("/teacher/assignments");
  revalidatePath("/student/assignments");
  revalidatePath("/teacher/grading");
  redirect("/teacher/assignments");
}

// =============================================================
// Interactive HTML upload
// =============================================================

/**
 * Upload an HTML file for an assignment and record its proxy URL.
 * Shared between the dedicated upload form on the assignment detail
 * page and the optional file input on the create-assignment form.
 */
async function uploadAssignmentHtml(assignmentId: string, file: File) {
  if (!file.name.toLowerCase().endsWith(".html")) {
    throw new Error("File must be an .html file");
  }

  const arrayBuffer = await file.arrayBuffer();
  const htmlBlob = new Blob([arrayBuffer], { type: "text/html" });

  const admin = createAdminClient();
  const storagePath = `assignments/${assignmentId}.html`;

  const { error: uploadError } = await admin.storage
    .from("lessons")
    .upload(storagePath, htmlBlob, {
      cacheControl: "60",
      upsert: true,
      contentType: "text/html",
    });
  if (uploadError) throw new Error(`Upload failed: ${uploadError.message}`);

  const proxyUrl = `/api/files/lessons/${storagePath}`;

  const supabase = await createClient();
  const { error } = await supabase
    .from("assignments")
    .update({ interactive_html_url: proxyUrl })
    .eq("id", assignmentId);
  if (error) throw new Error(error.message);
}

export async function uploadInteractiveHtml(
  assignmentId: string,
  formData: FormData
) {
  await requireFullTeacher();
  const file = formData.get("html_file") as File | null;
  if (!file || file.size === 0) throw new Error("No file provided");
  await uploadAssignmentHtml(assignmentId, file);

  revalidatePath(`/teacher/assignments/${assignmentId}`);
}

// =============================================================
// Copy an assignment to other classes
// =============================================================

/**
 * Duplicate an assignment into one or more other classes. Each copy is
 * independent — its own submissions and grades — and starts as an
 * unpublished draft. Interactive-HTML files are copied too, so deleting
 * one copy never affects another.
 */
export async function copyAssignmentToClasses(
  assignmentId: string,
  classIds: string[]
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  await requireFullTeacher();
  if (classIds.length === 0) {
    return { ok: false, error: "Pick at least one class." };
  }

  const supabase = await createClient();
  const { data: src, error: srcError } = await supabase
    .from("assignments")
    .select("*")
    .eq("id", assignmentId)
    .single();
  if (srcError || !src) {
    return { ok: false, error: "Could not load the assignment to copy." };
  }

  // Keep every copy (and the source) in one group so the board shows them as
  // a single row. Reuse the source's group if it already has one.
  let groupId = src.assignment_group_id as string | null;
  if (!groupId) {
    groupId = crypto.randomUUID();
    await supabase
      .from("assignments")
      .update({ assignment_group_id: groupId })
      .eq("id", assignmentId);
  }

  const admin = createAdminClient();
  let count = 0;
  let lastError = "";

  for (const classId of classIds) {
    const { data: copy, error: insertError } = await supabase
      .from("assignments")
      .insert({
        class_id: classId,
        assignment_group_id: groupId,
        lesson_id: src.lesson_id,
        is_unit_quiz: src.is_unit_quiz,
        title: src.title,
        type: src.type,
        instructions: src.instructions,
        due_date: src.due_date,
        due_date_1_5x: src.due_date_1_5x,
        due_date_2x: src.due_date_2x,
        points: src.points,
        minimum_word_count: src.minimum_word_count,
        rubric_id: src.rubric_id,
        // Cast: not in regen'd types until the code_commits migration lands.
        require_commit: Boolean(
          (src as { require_commit?: boolean }).require_commit
        ),
        code_run_mode: (src as { code_run_mode?: string | null }).code_run_mode,
        starter_code:
          (src as { starter_code?: string | null }).starter_code ?? null,
        published: false, // copies start as drafts so the teacher can review
      } as never)
      .select("id")
      .single();
    if (insertError || !copy) {
      lastError = insertError?.message ?? "Insert failed";
      continue;
    }

    // Give interactive-HTML copies their own file, so the copies stay
    // fully independent of the original (and of each other).
    if (src.type === "interactive_html" && src.interactive_html_url) {
      const toPath = `assignments/${copy.id}.html`;
      const { error: copyError } = await admin.storage
        .from("lessons")
        .copy(`assignments/${assignmentId}.html`, toPath);
      if (!copyError) {
        await supabase
          .from("assignments")
          .update({ interactive_html_url: `/api/files/lessons/${toPath}` })
          .eq("id", copy.id);
      }
    }
    count++;
  }

  if (count === 0) {
    return { ok: false, error: lastError || "Nothing was copied." };
  }

  revalidatePath("/teacher/assignments");
  return { ok: true, count };
}

// =============================================================
// Bulk publish / unpublish
// =============================================================

/**
 * Publish or unpublish a single class's copy of an assignment. Backs the
 * per-class publish panel on the assignment detail page.
 */
export async function setAssignmentPublished(
  assignmentId: string,
  published: boolean
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireFullTeacher();
  const supabase = await createClient();
  const { error } = await supabase
    .from("assignments")
    .update({ published })
    .eq("id", assignmentId);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/teacher/assignments");
  revalidatePath(`/teacher/assignments/${assignmentId}`);
  revalidatePath("/student/assignments");
  return { ok: true };
}

/** Publish or unpublish many assignments in one go. */
export async function bulkSetAssignmentsPublished(
  assignmentIds: string[],
  published: boolean
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  await requireFullTeacher();
  if (assignmentIds.length === 0) {
    return { ok: false, error: "No assignments selected." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("assignments")
    .update({ published })
    .in("id", assignmentIds);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/teacher/assignments");
  revalidatePath("/student/assignments");
  return { ok: true, count: assignmentIds.length };
}

/**
 * Bulk delete assignments. Submissions + grades cascade via FK. The
 * interactive-HTML files are cleaned out of storage best-effort.
 */
export async function bulkDeleteAssignments(
  assignmentIds: string[]
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  await requireFullTeacher();
  if (assignmentIds.length === 0) {
    return { ok: false, error: "No assignments selected." };
  }

  const admin = createAdminClient();
  try {
    await admin.storage
      .from("lessons")
      .remove(assignmentIds.map((id) => `assignments/${id}.html`));
  } catch {
    // ignore — the row delete below is what matters
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("assignments")
    .delete()
    .in("id", assignmentIds);
  if (error) return { ok: false, error: error.message };

  revalidatePath("/teacher/assignments");
  revalidatePath("/student/assignments");
  revalidatePath("/teacher/grading");
  return { ok: true, count: assignmentIds.length };
}

// =============================================================
// Grading
// =============================================================

export async function saveGrade(submissionId: string, formData: FormData) {
  await requireFullTeacher();

  const scoreRaw = formData.get("score")?.toString();
  const feedback = formData.get("feedback")?.toString().trim() || null;
  const rubricScoresRaw = formData.get("rubric_scores_json")?.toString();

  if (!scoreRaw) throw new Error("Score required");
  const score = Number.parseFloat(scoreRaw);
  if (Number.isNaN(score)) throw new Error("Score must be a number");

  // When the assignment has an attached rubric, the GradingForm posts a JSON
  // map of criterion_id -> earned_points alongside the auto-summed score.
  let rubricScores: Record<string, number> | null = null;
  if (rubricScoresRaw) {
    try {
      const parsed = JSON.parse(rubricScoresRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const clean: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "number" && Number.isFinite(v)) clean[k] = v;
        }
        rubricScores = clean;
      }
    } catch {
      // ignore malformed payload — fall back to score-only grade
    }
  }

  const supabase = await createClient();

  const { error: gradeError } = await supabase
    .from("grades")
    .upsert(
      {
        submission_id: submissionId,
        score,
        feedback,
        graded_at: new Date().toISOString(),
        rubric_scores: rubricScores as unknown as Json,
      },
      { onConflict: "submission_id" }
    );
  if (gradeError) throw new Error(gradeError.message);

  const { data: sub, error: subError } = await supabase
    .from("submissions")
    .update({ status: "graded" })
    .eq("id", submissionId)
    .select("assignment_id")
    .single();
  if (subError) throw new Error(subError.message);

  revalidatePath(`/teacher/assignments/${sub.assignment_id}`);
  revalidatePath(
    `/teacher/assignments/${sub.assignment_id}/grade/${submissionId}`
  );
}

/**
 * Flag a submission for revision and notify the student. Students can
 * already resubmit any time — this just gives the teacher a deliberate
 * way to ask for one. The flag clears itself on the student's next
 * resubmit (see submitAssignment / finalizeDevlogSubmission).
 */
export async function requestRevision(submissionId: string) {
  const teacher = await requireFullTeacher();
  const supabase = await createClient();

  const { data: sub, error } = await supabase
    .from("submissions")
    .update({ revision_requested_at: new Date().toISOString() })
    .eq("id", submissionId)
    .select("id, user_id, assignment_id, assignments(title)")
    .single();
  if (error || !sub) throw new Error(error?.message ?? "Submission not found");

  const assignment = Array.isArray(sub.assignments)
    ? sub.assignments[0]
    : sub.assignments;
  const teacherProfile = asProfile(teacher);

  await createNotifications([
    {
      userId: sub.user_id,
      type: "revision_requested",
      payload: {
        message: `${teacherProfile.first_name} asked you to revise "${
          assignment?.title ?? "an assignment"
        }"`,
        href: `/student/assignments/${sub.assignment_id}`,
        actorName: teacherProfile.first_name,
      },
    },
  ]);

  revalidatePath(`/teacher/assignments/${sub.assignment_id}`);
  revalidatePath(
    `/teacher/assignments/${sub.assignment_id}/grade/${submissionId}`
  );
}

// =============================================================
// Feedback thread (replies on top of a grade's initial feedback)
//
// Used by both the teacher's grade page and the student's
// assignment page. Auth: students may only reply on their own
// graded submission; teachers may reply any time.
// =============================================================

export async function addFeedbackMessage(
  submissionId: string,
  formData: FormData
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Not authorized" };

  const body = formData.get("body")?.toString().trim();
  if (!body) return { ok: false, error: "Message cannot be empty" };

  const admin = createAdminClient();
  const { data: sub } = await admin
    .from("submissions")
    .select("id, user_id, status, assignment_id")
    .eq("id", submissionId)
    .single();
  if (!sub) return { ok: false, error: "Submission not found" };

  if (user.role !== "teacher") {
    // Students can only reply on their own submission, and only once graded
    if (sub.user_id !== user.id) {
      return { ok: false, error: "Not authorized" };
    }
    if (sub.status !== "graded") {
      return {
        ok: false,
        error: "You can only reply once your work has been graded.",
      };
    }
  }

  const { error: insertError } = await admin.from("feedback_messages").insert({
    submission_id: submissionId,
    author_id: user.id,
    body,
  });
  if (insertError) return { ok: false, error: insertError.message };

  // Best-effort notification: when a student replies, ping the teacher(s)
  if (user.role === "student") {
    void notifyTeachersOfStudentReply({
      submissionId,
      assignmentId: sub.assignment_id,
      author: user,
      body,
    });
  }

  revalidatePath(`/student/assignments/${sub.assignment_id}`);
  revalidatePath(
    `/teacher/assignments/${sub.assignment_id}/grade/${submissionId}`
  );
  return { ok: true };
}

// =============================================================
// Bulk grading
// =============================================================

type BulkResult =
  | { ok: true; graded: number; skipped: number }
  | { ok: false; error: string };

/**
 * Grade one submission. Returns true if it was graded, false if skipped
 * because it already had a grade and `overwrite` was false.
 */
async function gradeOne(
  admin: ReturnType<typeof createAdminClient>,
  submissionId: string,
  score: number,
  overwrite: boolean
): Promise<boolean> {
  if (!overwrite) {
    const { data: existing } = await admin
      .from("grades")
      .select("submission_id")
      .eq("submission_id", submissionId)
      .maybeSingle();
    if (existing) return false;
  }
  const { error: gradeError } = await admin.from("grades").upsert(
    {
      submission_id: submissionId,
      score,
      graded_at: new Date().toISOString(),
    },
    { onConflict: "submission_id" }
  );
  if (gradeError) throw new Error(gradeError.message);
  await admin
    .from("submissions")
    .update({ status: "graded" })
    .eq("id", submissionId);
  return true;
}

export async function autoGradeInteractive(
  assignmentId: string,
  overwrite: boolean
): Promise<BulkResult> {
  await requireFullTeacher();
  const admin = createAdminClient();

  const { data: assignment } = await admin
    .from("assignments")
    .select("points, type")
    .eq("id", assignmentId)
    .single();
  if (!assignment) return { ok: false, error: "Assignment not found" };
  if (assignment.type !== "interactive_html") {
    return {
      ok: false,
      error: "Auto-grade only works on Interactive HTML assignments.",
    };
  }

  const { data: submissions } = await admin
    .from("submissions")
    .select("id, structured_data")
    .eq("assignment_id", assignmentId);

  let graded = 0;
  let skipped = 0;
  for (const sub of submissions ?? []) {
    const auto = computeAutoGrade(sub.structured_data, assignment.points);
    if (!auto) {
      skipped++;
      continue;
    }
    const did = await gradeOne(admin, sub.id, auto.autoPoints, overwrite);
    if (did) graded++;
    else skipped++;
  }

  revalidatePath(`/teacher/assignments/${assignmentId}`);
  return { ok: true, graded, skipped };
}

export async function fullCreditAll(
  assignmentId: string,
  overwrite: boolean
): Promise<BulkResult> {
  await requireFullTeacher();
  const admin = createAdminClient();

  const { data: assignment } = await admin
    .from("assignments")
    .select("points")
    .eq("id", assignmentId)
    .single();
  if (!assignment) return { ok: false, error: "Assignment not found" };

  const { data: submissions } = await admin
    .from("submissions")
    .select("id")
    .eq("assignment_id", assignmentId);

  let graded = 0;
  let skipped = 0;
  for (const sub of submissions ?? []) {
    const did = await gradeOne(admin, sub.id, assignment.points, overwrite);
    if (did) graded++;
    else skipped++;
  }

  revalidatePath(`/teacher/assignments/${assignmentId}`);
  return { ok: true, graded, skipped };
}

export async function applyScoreToSubmissions(
  assignmentId: string,
  submissionIds: string[],
  score: number,
  overwrite: boolean
): Promise<BulkResult> {
  await requireFullTeacher();
  if (submissionIds.length === 0) {
    return { ok: false, error: "No submissions selected" };
  }
  if (!Number.isFinite(score) || score < 0) {
    return { ok: false, error: "Score must be 0 or higher" };
  }

  const admin = createAdminClient();
  let graded = 0;
  let skipped = 0;
  for (const id of submissionIds) {
    const did = await gradeOne(admin, id, score, overwrite);
    if (did) graded++;
    else skipped++;
  }

  revalidatePath(`/teacher/assignments/${assignmentId}`);
  return { ok: true, graded, skipped };
}

export async function zeroNonSubmitters(
  assignmentId: string
): Promise<{ ok: true; zeroed: number } | { ok: false; error: string }> {
  await requireFullTeacher();
  const admin = createAdminClient();

  const { data: assignment } = await admin
    .from("assignments")
    .select("class_id")
    .eq("id", assignmentId)
    .single();
  if (!assignment) return { ok: false, error: "Assignment not found" };

  const { data: enrollments } = await admin
    .from("enrollments")
    .select("user_id")
    .eq("class_id", assignment.class_id);
  const enrolledIds = (enrollments ?? []).map((e) => e.user_id);

  const { data: submissions } = await admin
    .from("submissions")
    .select("id, user_id, status")
    .eq("assignment_id", assignmentId);
  const subByUser = new Map(
    (submissions ?? []).map((s) => [s.user_id, s])
  );

  let zeroed = 0;
  for (const userId of enrolledIds) {
    const existing = subByUser.get(userId);
    // Leave anyone who actually submitted, or is already graded
    if (
      existing &&
      (existing.status === "submitted" || existing.status === "graded")
    ) {
      continue;
    }

    let submissionId: string;
    if (existing) {
      submissionId = existing.id; // a never-submitted draft — grade it 0
    } else {
      const { data: created, error } = await admin
        .from("submissions")
        .insert({
          assignment_id: assignmentId,
          user_id: userId,
          status: "graded",
        })
        .select("id")
        .single();
      if (error || !created) continue;
      submissionId = created.id;
    }
    await gradeOne(admin, submissionId, 0, true);
    zeroed++;
  }

  revalidatePath(`/teacher/assignments/${assignmentId}`);
  return { ok: true, zeroed };
}

export async function batchAddFeedback(
  assignmentId: string,
  submissionIds: string[],
  body: string
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user || user.role !== "teacher") {
    return { ok: false, error: "Not authorized" };
  }
  const trimmed = body.trim();
  if (!trimmed) return { ok: false, error: "Feedback cannot be empty" };
  if (submissionIds.length === 0) {
    return { ok: false, error: "No submissions selected" };
  }

  const admin = createAdminClient();
  let count = 0;
  for (const id of submissionIds) {
    const { error } = await admin.from("feedback_messages").insert({
      submission_id: id,
      author_id: user.id,
      body: trimmed,
    });
    if (!error) count++;
  }

  revalidatePath(`/teacher/assignments/${assignmentId}`);
  return { ok: true, count };
}

async function notifyTeachersOfStudentReply(args: {
  submissionId: string;
  assignmentId: string;
  author: { first_name: string; last_name: string };
  body: string;
}) {
  const admin = createAdminClient();
  const { data: teachers } = await admin
    .from("users")
    .select("*")
    .eq("role", "teacher");
  const recipients = (teachers ?? [])
    .map((t) => asProfile(t))
    .filter(
      (t) =>
        t.email_notifications && !!t.real_email && t.real_email.includes("@")
    )
    .map((t) => t.real_email as string);
  if (recipients.length === 0) return;

  const { data: assignment } = await admin
    .from("assignments")
    .select("title")
    .eq("id", args.assignmentId)
    .maybeSingle();
  const title = assignment?.title ?? "an assignment";

  const appUrl = appBaseUrl();
  const link = appUrl
    ? `${appUrl}/teacher/assignments/${args.assignmentId}/grade/${args.submissionId}`
    : null;

  const fullName = `${args.author.first_name} ${args.author.last_name}`.trim();
  const subject = `${args.author.first_name || "A student"} replied to your feedback`;
  const bodyHtml = escapeHtml(args.body).replace(/\n/g, "<br>");

  await sendEmail({
    to: recipients,
    subject,
    html: `
      <p>${escapeHtml(fullName)} replied to your feedback on <strong>${escapeHtml(title)}</strong>:</p>
      <blockquote style="margin:0 0 1em;padding:0.5em 1em;border-left:3px solid #cdb088;color:#555;">
        ${bodyHtml}
      </blockquote>
      ${link ? `<p><a href="${link}">View in Stardrop</a></p>` : ""}
    `.trim(),
    text: `${fullName} replied to your feedback on ${title}:\n\n${args.body}${link ? `\n\n${link}` : ""}`,
  });

  // SMS heads-up to teachers who opted in (best-effort).
  const smsBody = `📝 ${
    args.author.first_name || "A student"
  } replied to feedback on "${title}"${link ? ` — ${link}` : ""}`;
  await notifyTeachersBySms("feedback", smsBody);
}