-- Commits for Playground programs: the same Git-like history solo code
-- assignments have (code_commits), for a student's saved Python / C#
-- programs. A commit is a named snapshot; Restore loads an old one into
-- the editor and committing it adds a new commit, so history only moves
-- forward. Deleting a program deletes its history.
-- All access goes through server actions on the admin client; RLS on
-- with no policies.

CREATE TABLE IF NOT EXISTS public.program_commits (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id    uuid NOT NULL
                  REFERENCES public.playground_programs(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  parent_id     uuid REFERENCES public.program_commits(id) ON DELETE SET NULL,
  message       text NOT NULL CHECK (char_length(message) BETWEEN 3 AND 100),
  -- The program's language when committed (python, csharp, pseudo_python…),
  -- so restoring brings back the right editor layout.
  language      text NOT NULL,
  code          text NOT NULL,
  code_hash     text NOT NULL,
  restored_from uuid REFERENCES public.program_commits(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS program_commits_program_idx
  ON public.program_commits (program_id, created_at DESC);

ALTER TABLE public.program_commits ENABLE ROW LEVEL SECURITY;
