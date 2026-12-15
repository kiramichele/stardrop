-- Files Python programs can open: CSV datasets, pygame images/sounds…
--
-- Attached to one of:
--   assignment  — teacher starter files every student's program gets
--   submission  — a student's own files on a code assignment
--   program     — files saved with a Playground program
--
-- Before each run the browser copies them into Python's working folder,
-- so open("data.csv") and pygame.image.load("player.png") just work.
-- All access goes through the admin client (authorized in
-- app/code-files/actions.ts); RLS on with no policies.

CREATE TABLE IF NOT EXISTS public.code_files (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_kind   text NOT NULL
                 CHECK (owner_kind IN ('assignment', 'submission', 'program')),
  owner_id     uuid NOT NULL,
  -- The file name programs use, e.g. "scores.csv".
  name         text NOT NULL,
  storage_path text NOT NULL,
  size         integer NOT NULL,
  mime         text,
  uploaded_by  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_kind, owner_id, name)
);

CREATE INDEX IF NOT EXISTS code_files_owner_idx
  ON public.code_files (owner_kind, owner_id);

ALTER TABLE public.code_files ENABLE ROW LEVEL SECURITY;

-- Private bucket; reads are short-lived signed URLs, 5 MB per file.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('code-files', 'code-files', false, 5242880)
ON CONFLICT (id) DO NOTHING;
