// Client-safe: the "Turn in to Canvas" work-sample snapshot shape.
// See supabase/migrations/20261217000000_work_samples.sql.

export type WorkSampleFile = {
  name: string;
  /** Copy in the code-files bucket (work-samples/<id>/…). */
  path: string;
  size: number;
  mime: string | null;
};

export type WorkSampleMedia = {
  kind: "image" | "video";
  path: string;
  mime: string;
};

export type WorkSampleSnapshot = {
  version: 1;
  assignment: {
    id: string;
    title: string;
    type: string;
    instructions: string | null;
    codeRunMode: string | null;
  };
  student: { firstName: string; lastName: string };
  /** Everyone in the group, for group assignments. */
  groupMembers: string[];
  className: string | null;
  content: string;
  structuredData: unknown;
  /** The student's own uploaded files. */
  files: WorkSampleFile[];
  /** The teacher's starter files (datasets etc.) the program can open. */
  starterFiles: WorkSampleFile[];
  media: WorkSampleMedia[];
};

/** A sample as a viewer gets it: snapshot + signed URLs. */
export type WorkSampleView = {
  token: string;
  turnedInAt: string;
  snapshot: WorkSampleSnapshot;
  fileUrls: Record<string, string>; // path -> signed URL
};

export function workSamplePath(token: string): string {
  return `/work/${token}`;
}

export function studentFullName(s: WorkSampleSnapshot["student"]): string {
  return `${s.firstName} ${s.lastName}`.trim() || "Student";
}
