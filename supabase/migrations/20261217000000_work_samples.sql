-- "Turn in to Canvas": grading happens in Canvas now. When a student turns
-- in an assignment, Stardrop saves a snapshot of their work and gives them
-- a link to paste into Canvas. Anyone with the link (the teacher, admins
-- without accounts) can view the work and download it as a PDF work
-- sample — without logging in.
--
-- One row per submission. Turning in again replaces the snapshot; the
-- link (token) stays the same. Files attached to the work are copied to
-- `work-samples/<id>/…` in the code-files bucket so later edits can't
-- change what the link shows.
-- All access goes through the admin client; RLS on with no policies.

CREATE TABLE IF NOT EXISTS public.work_samples (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Unguessable link id (the only thing a viewer needs).
  token         text NOT NULL UNIQUE,
  submission_id uuid NOT NULL UNIQUE
                  REFERENCES public.submissions(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  -- Assignment + student + work as of turn-in (see lib/work-samples.ts).
  snapshot      jsonb NOT NULL,
  turned_in_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS work_samples_assignment_idx
  ON public.work_samples (assignment_id);

ALTER TABLE public.work_samples ENABLE ROW LEVEL SECURITY;
