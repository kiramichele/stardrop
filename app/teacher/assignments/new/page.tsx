import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  ASSIGNMENT_TYPE_LABELS,
  SUPPORTED_TYPES,
  type AssignmentType,
} from "@/lib/assignments";
import {
  ASSIGNMENT_RUN_MODE_LABELS,
  assignmentRunModeOptions,
} from "@/lib/playground";
import { getRubricsForTeacher } from "@/lib/rubrics-server";
import { rubricMaxPoints } from "@/lib/rubrics";
import { getUnitsForTeacher } from "@/lib/lessons";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  Input,
  Label,
  Textarea,
  Select,
  FieldHint,
} from "@/components/ui/Input";
import { UnitLessonPicker } from "@/components/assignments/UnitLessonPicker";
import { CollaborativeFields } from "@/components/assignments/CollaborativeFields";
import { createAssignment } from "../actions";
import { requireFullTeacher } from "@/lib/auth";
import { getCourseScope } from "@/lib/courses-server";

export default async function NewAssignmentPage() {
  await requireFullTeacher();
  const supabase = await createClient();
  const { classIds, course } = await getCourseScope();
  // Courses without the Unity tools (CS Principles) get Python only: no C#
  // modes and no Unity project uploads.
  const allowCSharp = !!course?.tools.includes("unity_lab");
  const runModes = assignmentRunModeOptions(allowCSharp);
  const { data: classes } = await supabase
    .from("classes")
    .select("id, name, period_number")
    .in("id", classIds)
    .order("period_number", { ascending: true, nullsFirst: false });

  if (!classes || classes.length === 0) redirect("/teacher/classes");

  const allTypes = (
    Object.keys(ASSIGNMENT_TYPE_LABELS) as AssignmentType[]
  ).filter((t) => allowCSharp || t !== "unity_upload");

  // Candidate "source" assignments for a peer review — one entry per assignment
  // (deduped across its per-class copies). A peer review can't review a peer
  // review.
  const admin = createAdminClient();
  const { data: allAssignments } = await admin
    .from("assignments")
    .select("id, title, type, assignment_group_id, created_at")
    .order("created_at", { ascending: false });
  const seenSource = new Set<string>();
  const sourceOptions = (allAssignments ?? [])
    .filter((a) => a.type !== "peer_review")
    .filter((a) => {
      const key = (a.assignment_group_id as string | null) ?? a.id;
      if (seenSource.has(key)) return false;
      seenSource.add(key);
      return true;
    })
    .map((a) => ({ id: a.id as string, title: a.title as string }));

  const rubrics = await getRubricsForTeacher();
  const units = (await getUnitsForTeacher()).map((u) => ({
    id: u.id,
    title: u.title,
    lessons: u.lessons.map((l) => ({ id: l.id, title: l.title })),
  }));

  return (
    <>
      <Link
        href="/teacher/assignments"
        className="inline-flex items-center gap-1.5 text-sm text-wood-600 hover:text-terracotta-700 transition-colors mb-4"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to assignments
      </Link>

      <PageHeader
        eyebrow="New assignment"
        title="Create an assignment"
        description="Set the basics. You can publish it once you're happy with it on the detail page."
      />

      <Card className="max-w-2xl">
        <form action={createAssignment} className="space-y-5">
          <div>
            <Label>Classes</Label>
            <div className="rounded-cozy border border-wood-200 bg-cream-50 divide-y divide-wood-100">
              {classes.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-cream-100"
                >
                  <input
                    type="checkbox"
                    name="class_ids"
                    value={c.id}
                    defaultChecked
                    className="w-4 h-4 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400 flex-shrink-0"
                  />
                  <span className="text-wood-800">
                    {c.name}
                    {c.period_number ? ` · Period ${c.period_number}` : ""}
                  </span>
                </label>
              ))}
            </div>
            <FieldHint>
              Assigned to every class by default — uncheck any you want to skip.
              One assignment, shown as a single row for all its classes.
            </FieldHint>
          </div>

          <div>
            <Label htmlFor="type">Type</Label>
            <Select id="type" name="type" required defaultValue="code">
              {allTypes.map((t) => {
                const supported = SUPPORTED_TYPES.includes(t);
                return (
                  <option key={t} value={t} disabled={!supported}>
                    {ASSIGNMENT_TYPE_LABELS[t]}
                    {!supported ? " — coming soon" : ""}
                  </option>
                );
              })}
            </Select>
            <FieldHint>
              Code, Interactive HTML, Short answer, Discussion, Unity upload,
              Dev log, and Video response are all available. Check-in is being
              retired in favor of Dev log.
            </FieldHint>
          </div>

          <div>
            <Label htmlFor="source_assignment_id">
              Peer review — work to review{" "}
              <span className="text-wood-500 font-normal">
                (Peer review only)
              </span>
            </Label>
            <Select
              id="source_assignment_id"
              name="source_assignment_id"
              defaultValue=""
            >
              <option value="">— Pick the assignment students review —</option>
              {sourceOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </Select>
            <FieldHint>
              Each student reviews their partner&apos;s submission to this
              assignment. Every class links its own copy automatically. Set a{" "}
              <strong>minimum word count</strong> below to require real feedback
              before the give-to-get reveal unlocks.
            </FieldHint>
          </div>

          <UnitLessonPicker units={units} />

          <CollaborativeFields />

          <div>
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              name="title"
              type="text"
              required
              placeholder="e.g. Reflection — What is a game?"
              autoFocus
            />
          </div>

          <div>
            <Label htmlFor="instructions">Instructions</Label>
            <Textarea
              id="instructions"
              name="instructions"
              rows={5}
              placeholder="What students should do, deliverables, hints, anything else they need to know."
            />
          </div>

          <div>
            <Label htmlFor="html_file">
              HTML prompt / activity{" "}
              <span className="text-wood-500 font-normal">(optional)</span>
            </Label>
            <div className="flex items-start gap-2 p-2 rounded-cozy border border-dashed border-wood-300 bg-cream-50">
              <Input
                id="html_file"
                name="html_file"
                type="file"
                accept=".html,text/html"
                className="text-xs file:mr-2 file:py-1 file:px-2 file:rounded-cozy file:border-0 file:bg-terracotta-100 file:text-terracotta-800 file:text-xs file:font-medium hover:file:bg-terracotta-200 file:cursor-pointer"
              />
            </div>
            <FieldHint>
              For <strong>Interactive HTML</strong>, this IS the activity
              students complete. For <strong>Dev log</strong> and{" "}
              <strong>Video response</strong>, this renders above the
              recorder as a rich prompt. Other types ignore it. Need a
              template?{" "}
              <Link
                href="/interactive-html-template.html"
                download
                className="text-terracotta-700 hover:text-terracotta-800 underline"
              >
                Download
              </Link>
              .
            </FieldHint>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="due_date">Due date</Label>
              <Input id="due_date" name="due_date" type="datetime-local" />
              <FieldHint>Optional. Late submissions are accepted but tagged.</FieldHint>
            </div>
            <div>
              <Label htmlFor="points">Points</Label>
              <Input
                id="points"
                name="points"
                type="number"
                min="0"
                step="0.5"
                defaultValue={100}
              />
            </div>
          </div>

          <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                id="is_practice"
                name="is_practice"
                className="w-4 h-4 mt-0.5 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400"
              />
              <span>
                <span className="block text-sm font-medium text-wood-900">
                  Practice — worth 0% of the grade
                </span>
                <span className="block text-xs text-wood-500">
                  Still graded normally (students see a score + feedback),
                  but it&apos;s left out of every average: their Grades page,
                  your gradebook views, and analytics.
                </span>
              </span>
            </label>
          </div>

          <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
            <p className="text-sm font-medium text-wood-800 mb-2">
              Extended-time due dates{" "}
              <span className="text-wood-500 font-normal">(optional)</span>
            </p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="due_date_1_5x" className="text-xs">
                  1.5× time
                </Label>
                <Input
                  id="due_date_1_5x"
                  name="due_date_1_5x"
                  type="datetime-local"
                />
              </div>
              <div>
                <Label htmlFor="due_date_2x" className="text-xs">
                  2× (double) time
                </Label>
                <Input
                  id="due_date_2x"
                  name="due_date_2x"
                  type="datetime-local"
                />
              </div>
            </div>
            <FieldHint>
              Students in an extended-time group are held to their
              group&apos;s date. Leave blank to fall back to the regular due
              date.
            </FieldHint>
          </div>

          <div>
            <Label htmlFor="minimum_word_count">
              Minimum word count{" "}
              <span className="text-wood-500 font-normal">(optional)</span>
            </Label>
            <Input
              id="minimum_word_count"
              name="minimum_word_count"
              type="number"
              min="1"
              placeholder="e.g. 100"
            />
            <FieldHint>
              Only applies to Short answer and Discussion. Submit is disabled
              until the student hits the threshold. Leave blank for no minimum.
            </FieldHint>
          </div>

          <div>
            <Label htmlFor="code_run_mode">
              Language &amp; run button{" "}
              <span className="text-wood-500 font-normal">
                (code-type assignments)
              </span>
            </Label>
            <Select
              id="code_run_mode"
              name="code_run_mode"
              defaultValue={runModes[0]}
            >
              {runModes.map((key) => (
                <option key={key} value={key}>
                  {ASSIGNMENT_RUN_MODE_LABELS[key]}
                </option>
              ))}
            </Select>
            <FieldHint>
              Sets the editor&apos;s language and whether students get a Run
              button. Python runs right in the browser, including{" "}
              <code>turtle</code>, <code>matplotlib</code> charts and{" "}
              <code>pygame</code>. The turtle and matplotlib options start
              students with example code and open the cheat sheet to that
              section.
              {allowCSharp && (
                <> For Unity practice, point students to <strong>Unity Lab</strong>.</>
              )}
            </FieldHint>
          </div>

          <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                id="require_commit"
                name="require_commit"
                defaultChecked
                className="w-4 h-4 mt-0.5 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400"
              />
              <span>
                <span className="block text-sm font-medium text-wood-900">
                  Require a commit before submitting{" "}
                  <span className="text-wood-500 font-normal">
                    (code-type assignments)
                  </span>
                </span>
                <span className="block text-xs text-wood-500">
                  Students can&apos;t submit until they&apos;ve saved at least
                  one commit (a named version) in their history. Doesn&apos;t
                  apply to group work.
                </span>
              </span>
            </label>
          </div>

          <div className="rounded-cozy border border-wood-200 bg-cream-50 p-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                id="auto_publish_to_starhub"
                name="auto_publish_to_starhub"
                className="w-4 h-4 mt-0.5 rounded border-wood-300 text-terracotta-500 focus:ring-terracotta-400"
              />
              <span>
                <span className="block text-sm font-medium text-wood-900">
                  Auto-publish to Constellation on submit
                </span>
                <span className="block text-xs text-wood-500">
                  When students submit, the submission goes on their public
                  Constellation portfolio. For video assignments this only pre-fills
                  the student&apos;s share toggle — students always choose for
                  themselves whether to share a video.
                </span>
              </span>
            </label>
          </div>

          <div>
            <Label htmlFor="rubric_id">
              Rubric{" "}
              <span className="text-wood-500 font-normal">(optional)</span>
            </Label>
            <Select id="rubric_id" name="rubric_id" defaultValue="">
              <option value="">No rubric (single score)</option>
              {rubrics.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} — {rubricMaxPoints(r.criteria)} pts
                </option>
              ))}
            </Select>
            <FieldHint>
              When a rubric is attached, grading shows a score input per
              criterion and auto-sums the total.{" "}
              <Link
                href="/teacher/rubrics"
                className="text-terracotta-700 hover:text-terracotta-800 underline"
                target="_blank"
              >
                Manage rubrics
              </Link>
            </FieldHint>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-wood-100">
            <Link href="/teacher/assignments">
              <Button variant="ghost" type="button">
                Cancel
              </Button>
            </Link>
            <Button type="submit">Create assignment</Button>
          </div>
        </form>
      </Card>
    </>
  );
}