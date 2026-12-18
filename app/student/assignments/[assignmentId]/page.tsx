import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Eye,
  MessagesSquare,
  RotateCcw,
  Users,
} from "lucide-react";
import { requireStudent } from "@/lib/auth";
import {
  computeLateness,
  effectiveDueDate,
  parseSubmissionMedia,
  type AssignmentType,
} from "@/lib/assignments";
import {
  getAssignmentForStudent,
  getOtherDiscussionPosts,
} from "@/lib/assignments-server";
import { getFeedbackThread } from "@/lib/feedback-server";
import { getLesson } from "@/lib/lessons";
import {
  initialAssignmentCode,
  resolveAssignmentRunMode,
} from "@/lib/playground";
import { isTtsConfigured } from "@/lib/tts";
import { isVoiceChatConfigured } from "@/lib/voice-server";
import { classHasTool } from "@/lib/courses-server";
import { readCollabConfig, type AssignmentGroup } from "@/lib/groups";
import {
  getAssignmentGroups,
  getStudentGroupId,
  getOrInitGroupDocument,
  maybeAutoSubmitGroup,
} from "@/lib/groups-server";
import { GroupPicker } from "@/components/assignments/GroupPicker";
import { GroupPanel } from "@/components/assignments/GroupPanel";
import { CollaborativeCodeEditor } from "@/components/assignments/CollaborativeCodeEditor";
import { FeedbackThread } from "@/components/feedback/FeedbackThread";
import { PageHeader } from "@/components/ui/PageHeader";
import { FocusMode } from "@/components/layout/ShellContext";
import { CanvasLinkPanel } from "@/components/assignments/CanvasLinkPanel";
import { getWorkSampleForSubmission } from "@/lib/work-samples-server";
import { GRADING_IN_STARDROP } from "@/lib/features";
import { Card } from "@/components/ui/Card";
import { ReadAloudButton } from "@/components/ui/ReadAloudButton";
import { ReadAloudBar } from "@/components/ui/ReadAloudBar";
import { AssignmentTypeBadge } from "@/components/assignments/Badges";
import { ActivityTracker } from "@/components/assignments/ActivityTracker";
import { AssignmentHtmlViewer } from "@/components/assignments/AssignmentHtmlViewer";
import { CodeAssignmentEditor } from "@/components/assignments/CodeAssignmentEditor";
import { InteractiveHtmlAssignment } from "@/components/assignments/InteractiveHtmlAssignment";
import { TextAssignmentEditor } from "@/components/assignments/TextAssignmentEditor";
import { DiscussionFeed } from "@/components/assignments/DiscussionFeed";
import { UnityUploadAssignment } from "@/components/assignments/UnityUploadAssignment";
import { DevlogSubmission } from "@/components/assignments/DevlogSubmission";
import { VideoResponseSubmission } from "@/components/assignments/VideoResponseSubmission";
import { PeerReviewStudent } from "@/components/peer-review/PeerReviewStudent";
import { getStudentPeerReview } from "@/lib/peer-review-server";
import { PortfolioExportButton } from "@/components/assignments/PortfolioExportButton";
import { buildPortfolioExport } from "@/lib/portfolio-export";

export default async function StudentAssignmentPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const { assignmentId } = await params;
  const user = await requireStudent();
  const result = await getAssignmentForStudent(assignmentId, user.id);
  if (!result) notFound();

  const { assignment, submission } = result;
  const ttsEnabled = isTtsConfigured();

  // Collaborative coding: work out the student's group situation.
  const collab = readCollabConfig(assignment);
  let groups: AssignmentGroup[] = [];
  let myGroupId: string | null = null;
  // Group voice chat: set up on the server AND switched on for this course.
  const voiceEnabled =
    assignment.type === "code" &&
    collab.collaborative &&
    isVoiceChatConfigured() &&
    (await classHasTool(assignment.class_id, "voice"));
  if (assignment.type === "code" && collab.collaborative) {
    [groups, myGroupId] = await Promise.all([
      getAssignmentGroups(assignment.id),
      getStudentGroupId(assignment.id, user.id),
    ]);
  }
  const myGroup = myGroupId
    ? groups.find((g) => g.id === myGroupId) ?? null
    : null;
  const openGroups = groups.filter((g) => g.status === "open" && !g.isSolo);
  const needsGroup =
    collab.collaborative && assignment.type === "code" && !myGroup;

  // Once in a group: auto-submit if overdue, then load the shared document.
  let groupDocState: string | null = null;
  let groupDocContent: string | null = null;
  if (collab.collaborative && assignment.type === "code" && myGroup) {
    await maybeAutoSubmitGroup(assignment.id, myGroup.id);
    const doc = await getOrInitGroupDocument(
      myGroup.id,
      initialAssignmentCode(
        resolveAssignmentRunMode(
          (assignment as { code_run_mode?: string }).code_run_mode
        ),
        (assignment as { starter_code?: string | null }).starter_code
      )
    );
    groupDocState = doc.state;
    groupDocContent = doc.content;
  }

  const helpLesson = assignment.lesson_id
    ? await getLesson(assignment.lesson_id)
    : null;
  const grade =
    submission && Array.isArray(submission.grades)
      ? submission.grades[0]
      : submission?.grades;
  const due = effectiveDueDate(assignment, user.extended_time);
  const { isLate, daysLate } = computeLateness(submission?.submitted_at, due);

  const dueText = due
    ? new Date(due).toLocaleString(undefined, {
        weekday: "long",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  // For discussions: only fetch others' posts once the current student has submitted
  const hasSubmittedDiscussion =
    assignment.type === "discussion" &&
    (submission?.status === "submitted" || submission?.status === "graded");

  const otherPosts = hasSubmittedDiscussion
    ? await getOtherDiscussionPosts(assignment.id, user.id)
    : [];

  const peerReview =
    (assignment.type as AssignmentType) === "peer_review"
      ? await getStudentPeerReview(assignment.id, user.id)
      : null;

  // Only build the feedback thread once graded (initial msg is grades.feedback)
  const isGraded = submission?.status === "graded";
  const feedbackEntries =
    isGraded && submission ? await getFeedbackThread(submission.id) : [];

  // "Save for portfolio": only once the work has been turned in.
  const isPeerReview = (assignment.type as AssignmentType) === "peer_review";
  const turnedIn = isPeerReview
    ? Boolean(peerReview?.myFeedback.submittedAt)
    : submission?.status === "submitted" || submission?.status === "graded";
  const classInfo = (
    assignment as { classes?: { name?: string | null } | null }
  ).classes;
  const portfolio = turnedIn
    ? buildPortfolioExport({
        title: assignment.title,
        type: assignment.type as AssignmentType,
        instructions: assignment.instructions,
        className: classInfo?.name ?? null,
        studentName: [user.first_name, user.last_name]
          .filter(Boolean)
          .join(" "),
        submittedAt: isPeerReview
          ? peerReview?.myFeedback.submittedAt ?? null
          : submission?.submitted_at ?? null,
        content: isPeerReview
          ? peerReview?.myFeedback.body ?? null
          : groupDocContent ?? submission?.content ?? null,
        structuredData: submission?.structured_data ?? null,
        uploadedFiles: submission?.uploaded_files ?? null,
      })
    : null;

  const workSample = submission?.id
    ? await getWorkSampleForSubmission(submission.id)
    : null;

  return (
    <>
      <ActivityTracker assignmentId={assignment.id} />
      {/* Code needs room: slim sidebar rail + full-width page. */}
      {assignment.type === "code" && <FocusMode />}

      <Link
        href="/student/assignments"
        className="inline-flex items-center gap-1.5 text-sm text-wood-600 hover:text-terracotta-700 transition-colors mb-4"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to assignments
      </Link>

      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <AssignmentTypeBadge type={assignment.type as AssignmentType} />
            {GRADING_IN_STARDROP && `${assignment.points} pts`}
          </span>
        }
        title={assignment.title}
        description={dueText ? `Due ${dueText}` : undefined}
      />

      {GRADING_IN_STARDROP && grade && (
        <Card className="mb-6 bg-sage-50 border-sage-200">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-full bg-sage-100 flex items-center justify-center flex-shrink-0">
              <Award className="w-6 h-6 text-sage-700" strokeWidth={1.75} />
            </div>
            <div className="flex-1">
              <div className="flex items-baseline gap-2">
                <p className="font-display text-3xl text-sage-800">
                  {grade.score}
                </p>
                <p className="text-wood-500">/ {assignment.points}</p>
                {isLate && (
                  <p className="text-xs text-terracotta-700 ml-2">
                    Submitted {daysLate}d late
                  </p>
                )}
              </div>
              {submission?.status === "submitted" && (
                <p className="text-xs text-wood-500 mt-1">
                  You&apos;ve turned in changes since this grade — it&apos;ll
                  update once your teacher regrades it.
                </p>
              )}
            </div>
          </div>
        </Card>
      )}

      {submission?.revision_requested_at && (
        <Card className="mb-6 bg-honey-50 border-honey-200">
          <div className="flex items-start gap-3">
            <RotateCcw
              className="w-5 h-5 text-honey-700 flex-shrink-0 mt-0.5"
              strokeWidth={1.75}
            />
            <div>
              <p className="font-display text-base text-honey-900">
                Your teacher asked you to revise this
              </p>
              <p className="text-sm text-honey-700">
                Make your changes below, then turn it in again whenever
                you&apos;re ready.
              </p>
            </div>
          </div>
        </Card>
      )}

      {GRADING_IN_STARDROP && isGraded && submission && feedbackEntries.length > 0 && (
        <Card className="mb-6">
          <h3 className="font-display text-lg text-wood-900 mb-4">Feedback</h3>
          <FeedbackThread
            submissionId={submission.id}
            entries={feedbackEntries}
            currentUserRole="student"
            canReply={true}
          />
        </Card>
      )}

      <div
        className={
          assignment.type === "code"
            ? "grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_17rem] gap-6"
            : "grid grid-cols-1 lg:grid-cols-3 gap-6"
        }
      >
        <div
          className={
            assignment.type === "code"
              ? "space-y-6 min-w-0"
              : "lg:col-span-2 space-y-6"
          }
        >
          {assignment.type === "code" && (
            <>
              {assignment.interactive_html_url && (
                <AssignmentHtmlViewer
                  assignmentId={assignment.id}
                  htmlUrl={assignment.interactive_html_url}
                  ttsEnabled={ttsEnabled}
                />
              )}

              {needsGroup && collab.groupMode === "choice" && (
                <GroupPicker
                  assignmentId={assignment.id}
                  groups={openGroups}
                  allowSolo={collab.allowSolo}
                  maxGroupSize={collab.maxGroupSize}
                />
              )}

              {needsGroup && collab.groupMode !== "choice" && (
                <Card className="bg-cream-100 border-wood-200">
                  <div className="flex items-start gap-3">
                    <Users
                      className="w-5 h-5 text-wood-500 flex-shrink-0 mt-0.5"
                      strokeWidth={1.5}
                    />
                    <div>
                      <p className="text-sm text-wood-700 font-medium">
                        Your teacher will put you in a group
                      </p>
                      <p className="text-xs text-wood-500 mt-1">
                        Check back once groups are assigned, then you can start
                        working.
                      </p>
                    </div>
                  </div>
                </Card>
              )}

              {!needsGroup &&
                (collab.collaborative && myGroup && collab.groupMode ? (
                  <>
                    <GroupPanel
                      assignmentId={assignment.id}
                      group={myGroup}
                      mode={collab.groupMode}
                      voiceChatEnabled={voiceEnabled}
                    />
                    <CollaborativeCodeEditor
                      groupId={myGroup.id}
                      initialState={groupDocState ?? ""}
                      me={{
                        id: user.id,
                        name: user.first_name || user.username,
                      }}
                      isLeader={myGroup.createdBy === user.id}
                      leaderSubmitsOnly={collab.leaderSubmitsOnly}
                      submitted={
                        submission?.status === "submitted" ||
                        submission?.status === "graded"
                      }
                      graded={submission?.status === "graded"}
                      codeRunMode={resolveAssignmentRunMode(
                        (assignment as { code_run_mode?: string }).code_run_mode
                      )}
                    />
                  </>
                ) : (
                  <CodeAssignmentEditor
                    assignmentId={assignment.id}
                    initialContent={submission?.content ?? ""}
                    initialStatus={submission?.status ?? "draft"}
                    initialSubmissionId={submission?.id ?? null}
                    codeRunMode={resolveAssignmentRunMode(
                      (assignment as { code_run_mode?: string }).code_run_mode
                    )}
                    starterCode={
                      (assignment as { starter_code?: string | null })
                        .starter_code
                    }
                    requireCommit={Boolean(
                      (assignment as { require_commit?: boolean })
                        .require_commit
                    )}
                    blockMode={
                      (user as { block_coding?: boolean }).block_coding === true
                    }
                  />
                ))}
            </>
          )}

          {assignment.type === "interactive_html" &&
            assignment.interactive_html_url && (
              <>
                {/* Whole-content read-aloud only — deliberately not wired
                    into InteractiveHtmlAssignment's own iframe/postMessage
                    protocol, which persists activity responses and is too
                    risky to touch here. */}
                {ttsEnabled && (
                  <ReadAloudBar
                    wholeContentUrl={`/api/tts/assignment/${assignment.id}`}
                  />
                )}
                <InteractiveHtmlAssignment
                  assignmentId={assignment.id}
                  htmlUrl={assignment.interactive_html_url}
                  initialData={submission?.structured_data ?? null}
                  initialStatus={submission?.status ?? "draft"}
                  initialSubmissionId={submission?.id ?? null}
                />
              </>
            )}

          {assignment.type === "short_answer" && (
            <>
              {/* Instructions sit directly above the answer box for short
                  answer, so students read the prompt before they type. */}
              {assignment.instructions && (
                <Card>
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <p className="label-eyebrow">Instructions</p>
                    <ReadAloudButton text={assignment.instructions} />
                  </div>
                  <p className="text-sm text-wood-700 whitespace-pre-wrap">
                    {assignment.instructions}
                  </p>
                  {assignment.minimum_word_count && (
                    <p className="text-xs text-honey-700 mt-3 pt-3 border-t border-wood-100">
                      Minimum {assignment.minimum_word_count} words.
                    </p>
                  )}
                </Card>
              )}
              <TextAssignmentEditor
                assignmentId={assignment.id}
                initialContent={submission?.content ?? ""}
                initialStatus={submission?.status ?? "draft"}
                initialSubmissionId={submission?.id ?? null}
                minimumWordCount={assignment.minimum_word_count}
                placeholder="Type your answer here…"
              />
            </>
          )}

          {assignment.type === "discussion" && (
            <>
              <TextAssignmentEditor
                assignmentId={assignment.id}
                initialContent={submission?.content ?? ""}
                initialStatus={submission?.status ?? "draft"}
                initialSubmissionId={submission?.id ?? null}
                minimumWordCount={assignment.minimum_word_count}
                placeholder="Share your thoughts with the class…"
                visibilityWarning="Your post will be visible to classmates in this section once you submit it."
              />

              <div className="pt-2">
                <div className="flex items-center gap-2 mb-3">
                  <MessagesSquare
                    className="w-4 h-4 text-wood-600"
                    strokeWidth={1.75}
                  />
                  <h2 className="font-display text-xl text-wood-800">
                    Classmates&apos; posts
                  </h2>
                  {hasSubmittedDiscussion && (
                    <span className="label-eyebrow text-wood-500">
                      ({otherPosts.length})
                    </span>
                  )}
                </div>

                {!hasSubmittedDiscussion ? (
                  <Card className="bg-cream-100 border-wood-200">
                    <div className="flex items-start gap-3">
                      <Eye
                        className="w-5 h-5 text-wood-500 flex-shrink-0 mt-0.5"
                        strokeWidth={1.5}
                      />
                      <div>
                        <p className="text-sm text-wood-700 font-medium">
                          Submit your post first to see classmates&apos;
                          responses
                        </p>
                        <p className="text-xs text-wood-500 mt-1">
                          This keeps everyone&apos;s thinking original — no
                          peeking until you&apos;ve shared yours.
                        </p>
                      </div>
                    </div>
                  </Card>
                ) : (
                  <DiscussionFeed posts={otherPosts} />
                )}
              </div>
            </>
          )}

          {assignment.type === "unity_upload" && (
            <>
              {assignment.interactive_html_url && (
                <AssignmentHtmlViewer
                  assignmentId={assignment.id}
                  htmlUrl={assignment.interactive_html_url}
                  ttsEnabled={ttsEnabled}
                />
              )}
              <UnityUploadAssignment
                assignmentId={assignment.id}
                initialMedia={parseSubmissionMedia(submission?.uploaded_files)}
                initialStatus={submission?.status ?? "draft"}
                initialSubmissionId={submission?.id ?? null}
                initialContent={submission?.content ?? ""}
              />
            </>
          )}

          {(assignment.type as AssignmentType) === "devlog" && (
            <>
              {assignment.interactive_html_url && (
                <AssignmentHtmlViewer
                  assignmentId={assignment.id}
                  htmlUrl={assignment.interactive_html_url}
                  ttsEnabled={ttsEnabled}
                />
              )}
              <DevlogSubmission
                assignmentId={assignment.id}
                initialMedia={parseSubmissionMedia(submission?.uploaded_files)}
                initialStatus={submission?.status ?? "draft"}
                initialSubmissionId={submission?.id ?? null}
                initialIsPublic={
                  // Use the stored value if there's a submission already,
                  // otherwise pre-fill from the assignment's auto-publish flag.
                  submission
                    ? Boolean(
                        (submission as { is_public?: boolean } | null)
                          ?.is_public
                      )
                    : Boolean(
                        (
                          assignment as {
                            auto_publish_to_starhub?: boolean;
                          }
                        ).auto_publish_to_starhub
                      )
                }
              />
            </>
          )}

          {(assignment.type as AssignmentType) === "video_response" && (
            <>
              {assignment.interactive_html_url && (
                <AssignmentHtmlViewer
                  assignmentId={assignment.id}
                  htmlUrl={assignment.interactive_html_url}
                  ttsEnabled={ttsEnabled}
                />
              )}
              <VideoResponseSubmission
                assignmentId={assignment.id}
                initialMedia={parseSubmissionMedia(submission?.uploaded_files)}
                initialStatus={submission?.status ?? "draft"}
                initialSubmissionId={submission?.id ?? null}
                initialIsPublic={
                  submission
                    ? Boolean(
                        (submission as { is_public?: boolean } | null)
                          ?.is_public
                      )
                    : Boolean(
                        (
                          assignment as {
                            auto_publish_to_starhub?: boolean;
                          }
                        ).auto_publish_to_starhub
                      )
                }
              />
            </>
          )}

          {(assignment.type as AssignmentType) === "peer_review" && (
            <>
              {assignment.interactive_html_url && (
                <AssignmentHtmlViewer
                  assignmentId={assignment.id}
                  htmlUrl={assignment.interactive_html_url}
                  ttsEnabled={ttsEnabled}
                  title="Directions"
                />
              )}
              {peerReview && (
                <PeerReviewStudent
                  assignmentId={assignment.id}
                  minimumWords={peerReview.minimumWords}
                  reviewee={peerReview.reviewee}
                  myFeedback={peerReview.myFeedback}
                  received={peerReview.received}
                />
              )}
            </>
          )}

          {!(
            [
              "code",
              "interactive_html",
              "short_answer",
              "discussion",
              "unity_upload",
              "devlog",
              "video_response",
              "peer_review",
            ] as AssignmentType[]
          ).includes(assignment.type as AssignmentType) && (
            <Card>
              <p className="text-sm text-wood-600 text-center py-6">
                This assignment type is still being built. Check back soon!
              </p>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {!GRADING_IN_STARDROP && (
            <CanvasLinkPanel
              token={workSample?.token ?? null}
              turnedInAt={workSample?.turnedInAt ?? null}
            />
          )}
          {portfolio && <PortfolioExportButton data={portfolio} />}

          {/* Short answer shows its instructions inline above the answer box,
              so the sidebar copy would be redundant. */}
          {assignment.type === "short_answer" ? null : assignment.instructions ? (
            <Card>
              <div className="flex items-start justify-between gap-3 mb-2">
                <p className="label-eyebrow">Instructions</p>
                <ReadAloudButton text={assignment.instructions} />
              </div>
              <p className="text-sm text-wood-700 whitespace-pre-wrap">
                {assignment.instructions}
              </p>
              {assignment.minimum_word_count &&
                assignment.type === "discussion" && (
                  <p className="text-xs text-honey-700 mt-3 pt-3 border-t border-wood-100">
                    Minimum {assignment.minimum_word_count} words.
                  </p>
                )}
            </Card>
          ) : (
            <Card>
              <p className="text-sm text-wood-500 italic">
                No instructions provided.
              </p>
            </Card>
          )}

          {helpLesson && helpLesson.published && (
            <Card className="bg-sage-50 border-sage-200">
              <p className="label-eyebrow text-sage-700 mb-2">Need help?</p>
              <Link
                href={`/student/lessons/${helpLesson.id}`}
                className="group flex items-center gap-2 text-sm font-medium text-sage-800 hover:text-sage-900"
              >
                <BookOpen
                  className="w-4 h-4 flex-shrink-0"
                  strokeWidth={1.75}
                />
                <span className="flex-1">Review {helpLesson.title}</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
              </Link>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}