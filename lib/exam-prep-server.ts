import { createAdminClient } from "@/lib/supabase/admin";
import type {
  GlossaryTerm,
  ExamQuestion,
  CodeExample,
  QuizMode,
} from "@/lib/exam-prep";
import {
  SEED_GLOSSARY,
  SEED_QUESTIONS,
  SEED_CODE_EXAMPLES,
} from "@/lib/exam-prep/seed-data";
import { getCourseScope, requireCourseId } from "@/lib/courses-server";
import { NO_COURSE_ID } from "@/lib/courses";

// Server-only data layer for the exam-prep section. Admin-client based —
// every caller is a requireUser()-gated route (same pattern as `assets`).

const CHOICE_INDEX: Record<string, number> = { a: 0, b: 1, c: 2, d: 3 };

// Each course has its own bank (glossary, questions, code examples).
// Quiz attempts stay per student, not per course.
async function currentCourseId(): Promise<string> {
  return (await getCourseScope()).course?.id ?? NO_COURSE_ID;
}

export async function getGlossaryTerms(): Promise<GlossaryTerm[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("glossary_terms")
    .select("id, term, definition")
    .eq("course_id", await currentCourseId())
    .order("term");
  return (data ?? []).map((t) => ({
    id: t.id,
    term: t.term,
    definition: t.definition,
  }));
}

export async function getExamQuestions(): Promise<ExamQuestion[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("exam_questions")
    .select(
      "id, question, code, choice_a, choice_b, choice_c, choice_d, correct, explanation, category"
    )
    .eq("course_id", await currentCourseId())
    .order("created_at");
  return (data ?? []).map((q) => ({
    id: q.id,
    question: q.question,
    code: q.code,
    choices: [q.choice_a, q.choice_b, q.choice_c, q.choice_d],
    correctIndex: CHOICE_INDEX[q.correct] ?? 0,
    explanation: q.explanation,
    category: q.category,
  }));
}

export async function getCodeExamples(): Promise<CodeExample[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("code_examples")
    .select("id, title, description, code, category")
    .eq("course_id", await currentCourseId())
    .order("category")
    .order("title");
  return (data ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    description: c.description,
    code: c.code,
    category: c.category,
  }));
}

export type ExamPrepCounts = {
  terms: number;
  questions: number;
  examples: number;
};

export async function getExamPrepCounts(): Promise<ExamPrepCounts> {
  const admin = createAdminClient();
  const courseId = await currentCourseId();
  const [terms, questions, examples] = await Promise.all([
    admin
      .from("glossary_terms")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId),
    admin
      .from("exam_questions")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId),
    admin
      .from("code_examples")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId),
  ]);
  return {
    terms: terms.count ?? 0,
    questions: questions.count ?? 0,
    examples: examples.count ?? 0,
  };
}

export type QuizStats = {
  /** Best score as a percentage, or null when never attempted. */
  quizBest: number | null;
  examBest: number | null;
  /** Fastest perfect-score quick quiz, in seconds, or null. */
  quizBestTime: number | null;
  attempts: number;
};

export async function getQuizStats(userId: string): Promise<QuizStats> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("quiz_attempts")
    .select("mode, score, total, duration_seconds")
    .eq("user_id", userId);

  let quizBest: number | null = null;
  let examBest: number | null = null;
  let quizBestTime: number | null = null;
  for (const a of data ?? []) {
    if (a.total <= 0) continue;
    const pct = (a.score / a.total) * 100;
    if (a.mode === "exam") {
      examBest = examBest === null ? pct : Math.max(examBest, pct);
    } else {
      quizBest = quizBest === null ? pct : Math.max(quizBest, pct);
      // A best time only counts a perfect run, so it stays a fair target.
      if (a.score === a.total && a.duration_seconds != null) {
        quizBestTime =
          quizBestTime === null
            ? a.duration_seconds
            : Math.min(quizBestTime, a.duration_seconds);
      }
    }
  }
  return {
    quizBest,
    examBest,
    quizBestTime,
    attempts: (data ?? []).length,
  };
}

export async function recordQuizAttempt(
  userId: string,
  mode: QuizMode,
  score: number,
  total: number,
  durationSeconds: number
): Promise<void> {
  const admin = createAdminClient();
  await admin.from("quiz_attempts").insert({
    user_id: userId,
    mode,
    score,
    total,
    duration_seconds: durationSeconds,
  });
}

/**
 * Load the (Unity-cert) starter content into whichever of the current
 * course's three banks are empty.
 */
export async function seedExamPrepContent(): Promise<ExamPrepCounts> {
  const admin = createAdminClient();
  const course_id = await requireCourseId();
  const counts = await getExamPrepCounts();
  const added: ExamPrepCounts = { terms: 0, questions: 0, examples: 0 };

  if (counts.terms === 0) {
    const { error } = await admin.from("glossary_terms").insert(SEED_GLOSSARY.map((r) => ({ ...r, course_id })));
    if (!error) added.terms = SEED_GLOSSARY.length;
  }
  if (counts.questions === 0) {
    const { error } = await admin
      .from("exam_questions")
      .insert(SEED_QUESTIONS.map((r) => ({ ...r, course_id })));
    if (!error) added.questions = SEED_QUESTIONS.length;
  }
  if (counts.examples === 0) {
    const { error } = await admin
      .from("code_examples")
      .insert(SEED_CODE_EXAMPLES.map((r) => ({ ...r, course_id })));
    if (!error) added.examples = SEED_CODE_EXAMPLES.length;
  }
  return added;
}
