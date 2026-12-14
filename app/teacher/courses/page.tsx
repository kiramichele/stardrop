import { Archive, ArchiveRestore, ArrowRight, Library, Plus } from "lucide-react";
import { requireFullTeacher } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAllCourses, getCourseScope } from "@/lib/courses-server";
import {
  COURSE_TOOLS,
  DEFAULT_NEW_COURSE_TOOLS,
  courseLabel,
  type Course,
} from "@/lib/courses";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, FieldHint } from "@/components/ui/Input";
import { ConfirmSubmitButton } from "@/components/courses/ConfirmSubmitButton";
import {
  createCourse,
  updateCourse,
  setCourseArchived,
  openCourse,
} from "./actions";

export default async function CoursesPage() {
  await requireFullTeacher();
  const [courses, scope] = await Promise.all([
    getAllCourses(),
    getCourseScope(),
  ]);

  // Period + student counts per course.
  const admin = createAdminClient();
  const { data: classRows } = await admin
    .from("classes")
    .select("id, course_id, enrollments(user_id)");
  const counts = new Map<string, { periods: number; students: Set<string> }>();
  for (const c of classRows ?? []) {
    const entry = counts.get(c.course_id) ?? {
      periods: 0,
      students: new Set<string>(),
    };
    entry.periods++;
    for (const e of c.enrollments ?? []) entry.students.add(e.user_id);
    counts.set(c.course_id, entry);
  }

  const active = courses.filter((c) => !c.archivedAt);
  const archived = courses.filter((c) => c.archivedAt);
  const currentId = scope.course?.id ?? null;

  return (
    <>
      <PageHeader
        eyebrow="Teacher"
        title="Courses"
        description="Each course has its own periods, students, lessons, assignments, slideshows, rubrics, and exam prep. Switch between them from the sidebar."
      />

      <div className="space-y-4 mb-10">
        {active.map((c) => (
          <CourseCard
            key={c.id}
            course={c}
            isCurrent={c.id === currentId}
            periods={counts.get(c.id)?.periods ?? 0}
            students={counts.get(c.id)?.students.size ?? 0}
          />
        ))}
        {active.length === 0 && (
          <Card>
            <p className="text-sm text-wood-600">
              No active courses. Create one below, or un-archive an old one.
            </p>
          </Card>
        )}
      </div>

      <NewCourseForm courses={courses} />

      {archived.length > 0 && (
        <>
          <h2 className="font-display text-xl text-wood-800 mt-12 mb-1">
            Archived
          </h2>
          <p className="text-sm text-wood-600 mb-4">
            Hidden from students and from the course switcher. Open one to
            look up old grades and submissions.
          </p>
          <div className="space-y-4">
            {archived.map((c) => (
              <CourseCard
                key={c.id}
                course={c}
                isCurrent={c.id === currentId}
                periods={counts.get(c.id)?.periods ?? 0}
                students={counts.get(c.id)?.students.size ?? 0}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function CourseCard({
  course,
  isCurrent,
  periods,
  students,
}: {
  course: Course;
  isCurrent: boolean;
  periods: number;
  students: number;
}) {
  const isArchived = !!course.archivedAt;
  return (
    <Card
      className={isCurrent ? "border-terracotta-300 bg-terracotta-50/40" : ""}
    >
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-xl text-wood-900">
              {course.name}
            </h3>
            {isCurrent && (
              <span className="label-eyebrow text-terracotta-700">
                Current
              </span>
            )}
            {isArchived && (
              <span className="label-eyebrow text-wood-500">Archived</span>
            )}
          </div>
          <p className="text-sm text-wood-600 mt-0.5">
            {course.term ? `${course.term} · ` : ""}
            {periods} {periods === 1 ? "period" : "periods"} · {students}{" "}
            {students === 1 ? "student" : "students"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isCurrent && (
            <form action={openCourse.bind(null, course.id)}>
              <Button type="submit" size="sm">
                Open <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </form>
          )}
          <form action={setCourseArchived.bind(null, course.id, !isArchived)}>
            {isArchived ? (
              <Button type="submit" size="sm" variant="secondary">
                <ArchiveRestore className="w-3.5 h-3.5" />
                Un-archive
              </Button>
            ) : (
              <ConfirmSubmitButton
                message={`Archive ${courseLabel(course)}? Its students will stop seeing it. Nothing is deleted, and you can un-archive it any time.`}
              >
                <Archive className="w-3.5 h-3.5" />
                Archive
              </ConfirmSubmitButton>
            )}
          </form>
        </div>
      </div>

      <details className="mt-4 pt-4 border-t border-wood-100">
        <summary className="text-sm font-medium text-terracotta-700 cursor-pointer">
          Edit name &amp; tools
        </summary>
        <form
          action={updateCourse.bind(null, course.id)}
          className="mt-4 space-y-4"
        >
          <NameTermFields idKey={course.id} name={course.name} term={course.term} />
          <ToolCheckboxes selected={course.tools} />
          <Button type="submit" size="sm">
            Save
          </Button>
        </form>
      </details>
    </Card>
  );
}

function NewCourseForm({ courses }: { courses: Course[] }) {
  return (
    <Card>
      <div className="flex items-center gap-2 mb-1">
        <Plus className="w-4 h-4 text-terracotta-700" strokeWidth={2} />
        <h2 className="font-display text-xl text-wood-900">New course</h2>
      </div>
      <p className="text-sm text-wood-600 mb-5">
        Starts empty. After creating it, add periods and students from
        Classes → Import CSV. Students who already have an account (matched
        by email) keep it and just join the new class.
      </p>
      <form action={createCourse} className="space-y-5">
        <NameTermFields idKey="new" name="" term="" />
        <ToolCheckboxes selected={DEFAULT_NEW_COURSE_TOOLS} />

        {courses.length > 0 && (
          <fieldset className="rounded-cozy border border-wood-100 p-4">
            <legend className="px-1 text-sm font-medium text-wood-700 flex items-center gap-1.5">
              <Library className="w-3.5 h-3.5" /> Copy content (optional)
            </legend>
            <Label htmlFor="copy_from">Copy from</Label>
            <Select id="copy_from" name="copy_from" defaultValue="">
              <option value="">Nothing, start from scratch</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {courseLabel(c)}
                  {c.archivedAt ? " (archived)" : ""}
                </option>
              ))}
            </Select>
            <div className="grid sm:grid-cols-2 gap-2 mt-3">
              <Check name="copy_lessons" label="Units & lessons" defaultChecked />
              <Check name="copy_rubrics" label="Rubrics" defaultChecked />
              <Check name="copy_exam_prep" label="Exam prep bank" defaultChecked />
              <Check name="copy_slideshows" label="Slideshows" />
            </div>
            <FieldHint>
              Copies teaching materials only: no students, grades, or
              submissions. Assignments aren&apos;t copied because they belong
              to periods. Copied units and lessons start unpublished.
              Slideshows keep their original dates, so re-date them after.
            </FieldHint>
          </fieldset>
        )}

        <Button type="submit">Create course</Button>
      </form>
    </Card>
  );
}

function NameTermFields({
  idKey,
  name,
  term,
}: {
  idKey: string;
  name: string;
  term: string;
}) {
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <div>
        <Label htmlFor={`name-${idKey}`}>Name</Label>
        <Input
          id={`name-${idKey}`}
          name="name"
          required
          defaultValue={name}
          placeholder="e.g. CS Principles"
        />
      </div>
      <div>
        <Label htmlFor={`term-${idKey}`}>Term</Label>
        <Input
          id={`term-${idKey}`}
          name="term"
          defaultValue={term}
          placeholder="e.g. 2026–27"
        />
      </div>
    </div>
  );
}

function ToolCheckboxes({ selected }: { selected: readonly string[] }) {
  return (
    <fieldset>
      <legend className="block text-sm font-medium text-wood-700 mb-1.5">
        Tools in the sidebar
      </legend>
      <p className="text-xs text-wood-500 mb-2">
        Lessons, assignments, grades, slideshows, and the calendar are always
        on.
      </p>
      <div className="grid sm:grid-cols-2 gap-2">
        {COURSE_TOOLS.map((t) => (
          <label
            key={t.key}
            className="flex items-start gap-2 text-sm text-wood-800 cursor-pointer"
          >
            <input
              type="checkbox"
              name="tools"
              value={t.key}
              defaultChecked={selected.includes(t.key)}
              className="mt-0.5 accent-terracotta-600"
            />
            <span>
              <span className="font-medium">{t.label}</span>
              <span className="block text-xs text-wood-500">
                {t.description}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Check({
  name,
  label,
  defaultChecked = false,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-wood-800 cursor-pointer">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="accent-terracotta-600"
      />
      {label}
    </label>
  );
}
