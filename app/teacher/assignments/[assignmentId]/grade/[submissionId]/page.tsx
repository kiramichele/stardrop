import Link from "next/link";
import { assignmentLanguage, resolveAssignmentRunMode } from "@/lib/playground";
import { isPackedDual, unpackDual } from "@/lib/pseudocode";
import { stripBlocks } from "@/lib/blocks";
import { CodeFilesPanel } from "@/components/python/CodeFilesPanel";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireFullTeacher } from "@/lib/auth";
import {
  computeLateness,
  computeAutoGrade,
  countWords,
  parseSubmissionMedia,
  submissionMediaUrl,
  effectiveDueDate,
  asExtendedTime,
  EXTENDED_TIME_LABELS,
  type AssignmentType,
} from "@/lib/assignments";
import {
  getSubmissionForGrading,
  getSubmissionEvents,
  getSubmissionsForAssignment,
} from "@/lib/assignments-server";
import { getStudentNotes } from "@/lib/students-server";
import { getRubric } from "@/lib/rubrics-server";
import { parseRubricScores } from "@/lib/rubrics";
import { getFeedbackThread } from "@/lib/feedback-server";
import { FeedbackThread } from "@/components/feedback/FeedbackThread";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import {
  KeyboardShortcuts,
  type Shortcut,
} from "@/components/ui/KeyboardShortcuts";
import { SubmissionStatusBadge } from "@/components/assignments/Badges";
import { PasteTimeline } from "@/components/assignments/PasteTimeline";
import { TeacherCommitHistory } from "@/components/assignments/TeacherCommitHistory";
import { loadCommitHistory } from "@/lib/commits-server";
import { GradingForm } from "@/components/assignments/GradingForm";
import { GradingNav } from "@/components/assignments/GradingNav";
import { RequestRevisionButton } from "@/components/assignments/RequestRevisionButton";
import { InteractiveResponseView } from "@/components/assignments/InteractiveResponseView";
import { StudentNoteCallout } from "@/components/students/StudentNoteCallout";
import { DevlogVisibilityChip } from "@/components/devlogs/DevlogVisibilityChip";
import { getSubmissionIsPublic } from "@/lib/devlog-wall-server";

const GRADING_SHORTCUTS: Shortcut[] = [
  { keys: ["J"], label: "Go to the next submission" },
  { keys: ["K"], label: "Go to the previous submission" },
  { keys: ["Ctrl", "S"], label: "Save this grade" },
  { keys: ["Ctrl", "Enter"], label: "Save grade & jump to next ungraded" },
  { keys: ["?"], label: "Open this shortcuts list" },
  { keys: ["Esc"], label: "Close this list" },
];

export default async function GradeSubmissionPage({
  params,
}: {
  params: Promise<{ assignmentId: string; submissionId: string }>;
}) {
  await requireFullTeacher();
  const { assignmentId, submissionId } = await params;
  const [submission, queue] = await Promise.all([
    getSubmissionForGrading(submissionId),
    getSubmissionsForAssignment(assignmentId),
  ]);
  if (!submission) notFound();

  // Submission queue — drives j / k navigation and "Save & grade next".
  // `queue` is ordered newest-submitted first, matching the assignment page.
  const queueIds = queue.map((s) => s.id);
  const currentIndex = queueIds.indexOf(submissionId);
  const prevId = currentIndex > 0 ? queueIds[currentIndex - 1] : null;
  const nextId =
    currentIndex >= 0 && currentIndex < queueIds.length - 1
      ? queueIds[currentIndex + 1]
      : null;
  const gradedCount = queue.filter((s) => s.status === "graded").length;

  // First submission still awaiting a grade — scan forward, wrapping once.
  let nextUngradedId: string | null = null;
  if (currentIndex >= 0) {
    for (let step = 1; step <= queue.length; step++) {
      const candidate = queue[(currentIndex + step) % queue.length];
      if (candidate.id === submissionId) break;
      if (candidate.status === "submitted") {
        nextUngradedId = candidate.id;
        break;
      }
    }
  }

  const student = Array.isArray(submission.users)
    ? submission.users[0]
    : submission.users;
  const assignment = Array.isArray(submission.assignments)
    ? submission.assignments[0]
    : submission.assignments;
  const grade = Array.isArray(submission.grades)
    ? submission.grades[0]
    : submission.grades;

  const tier = asExtendedTime(student?.extended_time);
  const { isLate, daysLate } = computeLateness(
    submission.submitted_at,
    assignment ? effectiveDueDate(assignment, tier) : null
  );

  const assignmentType = assignment?.type as AssignmentType | undefined;
  const content = submission.content ?? "";
  const structuredData = submission.structured_data;

  const showPasteTimeline = assignmentType === "code";
  const events = showPasteTimeline ? await getSubmissionEvents(submissionId) : [];
  // Commit history — solo code only (group work has no commits yet).
  // Null when the table doesn't exist yet / the query fails: hide the card.
  const commitHistory =
    assignmentType === "code" ? await loadCommitHistory(submissionId) : null;

  const autoGrade =
    assignmentType === "interactive_html"
      ? computeAutoGrade(structuredData, assignment?.points ?? 100)
      : null;

  const rubric = assignment?.rubric_id
    ? await getRubric(assignment.rubric_id)
    : null;
  const initialRubricScores = parseRubricScores(grade?.rubric_scores);

  const feedbackEntries = await getFeedbackThread(submissionId);
  const studentNotes = await getStudentNotes(submission.user_id);
  // Fetched for EVERY submission now — the visibility chip in the right
  // column lets the teacher see + flip is_public for any assignment type.
  const devlogIsPublic = await getSubmissionIsPublic(submissionId);

  const isTextual =
    assignmentType === "short_answer" || assignmentType === "discussion";
  const wordCount = isTextual ? countWords(content) : 0;
  const meetsMinimum =
    !assignment?.minimum_word_count ||
    wordCount >= assignment.minimum_word_count;

  return (
    <>
      <Link
        href={`/teacher/assignments/${assignmentId}`}
        className="inline-flex items-center gap-1.5 text-sm text-wood-600 hover:text-terracotta-700 transition-colors mb-4"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to {assignment?.title ?? "assignment"}
      </Link>

      <GradingNav
        assignmentId={assignmentId}
        prevId={prevId}
        nextId={nextId}
        position={{
          index: currentIndex + 1,
          total: queue.length,
          graded: gradedCount,
        }}
      />

      <PageHeader
        eyebrow={
          tier === "none"
            ? `${student?.first_name} ${student?.last_name}`
            : `${student?.first_name} ${student?.last_name} · ${EXTENDED_TIME_LABELS[tier]}`
        }
        title={assignment?.title ?? "Submission"}
        action={<KeyboardShortcuts shortcuts={GRADING_SHORTCUTS} />}
        description={
          <span className="inline-flex items-center gap-3 mt-1">
            <SubmissionStatusBadge
              status={submission.status}
              hasGrade={!!grade}
              isLate={isLate}
            />
            <span className="text-sm text-wood-500">
              {submission.submitted_at
                ? `Submitted ${new Date(submission.submitted_at).toLocaleString()}`
                : submission.updated_at
                  ? `Last edited ${new Date(submission.updated_at).toLocaleString()}`
                  : "Not started"}
              {isLate && ` · ${daysLate} day${daysLate === 1 ? "" : "s"} late`}
            </span>
          </span>
        }
      />

      <StudentNoteCallout notes={studentNotes} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          {assignment?.instructions && (
            <Card>
              <p className="label-eyebrow mb-2">Instructions</p>
              <p className="text-sm text-wood-700 whitespace-pre-wrap">
                {assignment.instructions}
              </p>
            </Card>
          )}

          {assignmentType === "code" && (
            <div>
              <p className="label-eyebrow mb-2">Submission</p>
              {content.trim().length === 0 ? (
                <Card>
                  <p className="text-sm text-wood-500 italic text-center py-4">
                    No content submitted yet.
                  </p>
                </Card>
              ) : isPackedDual(content) ? (
                // Pseudocode + Python side by side.
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                  {(
                    [
                      ["Pseudocode", unpackDual(content).pseudo],
                      ["Python", unpackDual(content).python],
                    ] as const
                  ).map(([label, half]) => (
                    <div key={label} className="min-w-0">
                      <p className="text-xs font-medium text-wood-600 mb-1">
                        {label}
                      </p>
                      <pre className="bg-cream-50 border border-wood-200 rounded-cozy-lg p-4 overflow-x-auto text-sm font-mono text-wood-900 shadow-cozy min-h-[4rem]">
                        {half.trim() ? (
                          half
                        ) : (
                          <span className="italic text-wood-400">Empty</span>
                        )}
                      </pre>
                    </div>
                  ))}
                </div>
              ) : (
                <pre className="bg-cream-50 border border-wood-200 rounded-cozy-lg p-4 overflow-x-auto text-sm font-mono text-wood-900 shadow-cozy">
                  {stripBlocks(content)}
                </pre>
              )}
              <div className="mt-3">
                <CodeFilesPanel
                  owner={{ kind: "submission", id: submissionId }}
                  title="Student's files"
                  emptyText="No files uploaded."
                />
              </div>
            </div>
          )}

          {assignmentType === "interactive_html" && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <p className="label-eyebrow">Responses</p>
                {assignment?.interactive_html_url && (
                  <a
                    href={assignment.interactive_html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-terracotta-700 hover:text-terracotta-800"
                  >
                    <ExternalLink className="w-3 h-3" />
                    View the activity
                  </a>
                )}
              </div>
              {!structuredData ? (
                <Card>
                  <p className="text-sm text-wood-500 italic text-center py-4">
                    Student hasn&apos;t saved any data yet.
                  </p>
                </Card>
              ) : (
                <InteractiveResponseView structuredData={structuredData} />
              )}
            </div>
          )}

          {((assignmentType as AssignmentType) === "devlog" ||
            (assignmentType as AssignmentType) === "video_response") && (
            <div>
              <div className="flex items-center justify-between mb-3 gap-3">
                <p className="label-eyebrow">
                  {(assignmentType as AssignmentType) === "devlog"
                    ? "Devlog video"
                    : "Video response"}
                </p>
                {(assignmentType as AssignmentType) === "devlog" && (
                  <DevlogVisibilityChip
                    submissionId={submissionId}
                    initialIsPublic={devlogIsPublic}
                  />
                )}
              </div>
              {(() => {
                const video = parseSubmissionMedia(
                  submission.uploaded_files
                ).find((m) => m.kind === "video");
                if (!video) {
                  return (
                    <Card>
                      <p className="text-sm text-wood-500 italic text-center py-4">
                        No video submitted yet.
                      </p>
                    </Card>
                  );
                }
                const url = submissionMediaUrl(video);
                return (
                  <Card padded={false} className="overflow-hidden">
                    <video
                      src={url}
                      controls
                      preload="metadata"
                      className="w-full max-h-[600px] bg-black"
                    />
                    <div className="px-4 py-2 flex items-center justify-between text-xs text-wood-500">
                      <span>
                        {(video.size / 1024 / 1024).toFixed(1)} MB ·{" "}
                        {new Date(video.createdAt).toLocaleString()}
                      </span>
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-terracotta-700 hover:text-terracotta-800"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open in new tab
                      </a>
                    </div>
                  </Card>
                );
              })()}
            </div>
          )}

          {assignmentType === "unity_upload" && (
            <div>
              <p className="label-eyebrow mb-3">Uploaded files</p>
              {(() => {
                const files = parseSubmissionMedia(submission.uploaded_files);
                if (files.length === 0) {
                  return (
                    <Card>
                      <p className="text-sm text-wood-500 italic text-center py-4">
                        No files submitted yet.
                      </p>
                    </Card>
                  );
                }
                return (
                  <div className="space-y-3">
                    {files.map((m) => {
                      const url = submissionMediaUrl(m);
                      return (
                        <Card key={m.id} padded={false} className="overflow-hidden">
                          {m.kind === "image" ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={url}
                              alt=""
                              className="w-full max-h-[600px] object-contain bg-cream-50"
                            />
                          ) : (
                            <video
                              src={url}
                              controls
                              className="w-full max-h-[600px] bg-black"
                            />
                          )}
                          <div className="px-4 py-2 flex items-center justify-between text-xs text-wood-500">
                            <span className="capitalize">
                              {m.kind} · {(m.size / 1024 / 1024).toFixed(2)} MB
                            </span>
                            <a
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-terracotta-700 hover:text-terracotta-800"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Open in new tab
                            </a>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                );
              })()}
              {content.trim().length > 0 && (
                <div className="mt-6">
                  <p className="label-eyebrow mb-2">Their answers</p>
                  <Card>
                    <p className="whitespace-pre-wrap text-sm text-wood-800 leading-relaxed">
                      {content}
                    </p>
                  </Card>
                </div>
              )}
            </div>
          )}

          {isTextual && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="label-eyebrow">
                  {assignmentType === "discussion" ? "Their post" : "Their answer"}
                </p>
                <p className="text-xs text-wood-500">
                  <span
                    className={
                      assignment?.minimum_word_count && !meetsMinimum
                        ? "text-honey-700 font-medium"
                        : ""
                    }
                  >
                    {wordCount} {wordCount === 1 ? "word" : "words"}
                  </span>
                  {assignment?.minimum_word_count && (
                    <span className="text-wood-400">
                      {" "}
                      / min {assignment.minimum_word_count}
                    </span>
                  )}
                </p>
              </div>
              {content.trim().length === 0 ? (
                <Card>
                  <p className="text-sm text-wood-500 italic text-center py-4">
                    No content submitted yet.
                  </p>
                </Card>
              ) : (
                <Card>
                  <p className="text-base text-wood-900 whitespace-pre-wrap leading-relaxed">
                    {content}
                  </p>
                </Card>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <Card padded={false} className="px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="label-eyebrow">Constellation visibility</p>
                <p className="text-xs text-wood-500 mt-0.5">
                  {(() => {
                    const isVideo =
                      (assignmentType as AssignmentType) === "devlog" ||
                      (assignmentType as AssignmentType) === "video_response";
                    if (isVideo) {
                      return devlogIsPublic
                        ? "Student opted in — shared with the class."
                        : "Student kept this private.";
                    }
                    return devlogIsPublic
                      ? "On the student's public portfolio."
                      : "Private to the student.";
                  })()}
                </p>
              </div>
              <DevlogVisibilityChip
                submissionId={submissionId}
                initialIsPublic={devlogIsPublic}
              />
            </div>
          </Card>

          <Card>
            <h3 className="font-display text-lg text-wood-900 mb-4">
              Grade this submission
            </h3>
            <GradingForm
              submissionId={submissionId}
              assignmentId={assignmentId}
              nextUngradedId={nextUngradedId}
              maxPoints={assignment?.points ?? 100}
              initialScore={grade?.score ?? null}
              initialFeedback={grade?.feedback ?? null}
              alreadyGraded={!!grade}
              autoGrade={autoGrade}
              rubric={rubric}
              initialRubricScores={initialRubricScores}
            />
          </Card>

          <Card>
            <RequestRevisionButton
              submissionId={submissionId}
              initialRequestedAt={submission.revision_requested_at}
            />
          </Card>

          {feedbackEntries.length > 0 && (
            <Card>
              <h3 className="font-display text-lg text-wood-900 mb-4">
                Feedback thread
              </h3>
              <FeedbackThread
                submissionId={submissionId}
                entries={feedbackEntries}
                currentUserRole="teacher"
                canReply={true}
              />
            </Card>
          )}

          {commitHistory && (
            <Card>
              <h3 className="font-display text-lg text-wood-900 mb-4">
                Commit history
              </h3>
              <TeacherCommitHistory
                commits={commitHistory.commits}
                headCode={commitHistory.headCode}
                submittedCode={content}
                language={assignmentLanguage(
                  resolveAssignmentRunMode(
                    (assignment as { code_run_mode?: string | null } | null)
                      ?.code_run_mode
                  )
                )}
              />
            </Card>
          )}

          {showPasteTimeline && (
            <Card>
              <h3 className="font-display text-lg text-wood-900 mb-4">
                Paste tracking
              </h3>
              <PasteTimeline
                events={events}
                totalContentLength={content.length}
              />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}