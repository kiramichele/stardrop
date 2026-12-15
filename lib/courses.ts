// Client-safe: course types, the optional-tool catalog, and pure helpers.
// Server queries (which course is current, its periods) live in
// lib/courses-server.ts.
//
// A course sits above classes (periods): Game Design, CS Principles, …
// Each course owns its periods, units/lessons, slideshows, rubrics and
// exam-prep bank, and picks which optional tools appear in its nav.

export type CourseToolKey =
  | "constellation"
  | "discussions"
  | "exam_prep"
  | "playground"
  | "unity_lab"
  | "cheatsheet"
  | "voice";

export type CourseTool = {
  key: CourseToolKey;
  label: string;
  description: string;
  /** Nav hrefs this tool controls (hidden when the tool is off). */
  hrefs: string[];
};

/** Optional tools, in the order the settings page lists them. */
export const COURSE_TOOLS: CourseTool[] = [
  {
    key: "constellation",
    label: "Constellation",
    description: "Student portfolios: posts, code gists, and a public share link",
    hrefs: ["/starhub"],
  },
  {
    key: "discussions",
    label: "Discussions",
    description: "Discussion boards for each period",
    hrefs: ["/discussions"],
  },
  {
    key: "exam_prep",
    label: "Exam Prep",
    description: "Flashcards, quizzes, and practice exams from this course's own question bank",
    hrefs: ["/exam-prep"],
  },
  {
    key: "playground",
    label: "Playground",
    description: "Python, C#, and Unity code playground",
    hrefs: ["/playground"],
  },
  {
    key: "unity_lab",
    label: "Unity Lab",
    description: "Browser-based mini Unity editor",
    hrefs: ["/unity-lab"],
  },
  {
    key: "cheatsheet",
    label: "Cheat sheet",
    description: "Python, C#, and Unity reference",
    hrefs: ["/cheatsheet"],
  },
  {
    key: "voice",
    label: "Voice chat",
    description: "Teacher voice rooms",
    hrefs: ["/teacher/voice"],
  },
];

export const ALL_TOOL_KEYS: CourseToolKey[] = COURSE_TOOLS.map((t) => t.key);

/** What a brand-new course starts with — the rest can be switched on. */
export const DEFAULT_NEW_COURSE_TOOLS: CourseToolKey[] = [
  "constellation",
  "discussions",
];

export function isCourseToolKey(v: string): v is CourseToolKey {
  return (ALL_TOOL_KEYS as string[]).includes(v);
}

/** The tool that controls a nav href, or null when the page is core. */
export function toolForHref(href: string): CourseToolKey | null {
  for (const t of COURSE_TOOLS) {
    if (t.hrefs.includes(href)) return t.key;
  }
  return null;
}

export type Course = {
  id: string;
  name: string;
  term: string;
  tools: CourseToolKey[];
  archivedAt: string | null;
  createdAt: string;
};

export function rowToCourse(r: {
  id: string;
  name: string;
  term: string;
  tools: string[] | null;
  archived_at: string | null;
  created_at: string;
}): Course {
  return {
    id: r.id,
    name: r.name,
    term: r.term,
    tools: (r.tools ?? []).filter(isCourseToolKey),
    archivedAt: r.archived_at,
    createdAt: r.created_at,
  };
}

/** "Game Design · 2026–27" (or just the name when there's no term). */
export function courseLabel(c: Pick<Course, "name" | "term">): string {
  return c.term ? `${c.name} · ${c.term}` : c.name;
}

/** Name of the cookie that remembers which course is selected. */
export const COURSE_COOKIE = "stardrop_course";

/**
 * Stand-in id for "no course" in `.eq("course_id", …)` filters — a valid
 * uuid that matches nothing (an empty string would be a Postgres error).
 */
export const NO_COURSE_ID = "00000000-0000-0000-0000-000000000000";
