-- Courses: a layer above classes (periods). Until now Stardrop was one
-- course (Game Design) and a "class" was a period of it. A course now owns
-- its periods (and through them enrollments + assignments), its units /
-- lessons, slideshows, rubrics, exam-prep bank, and announcements — so a
-- second course (e.g. CS Principles) never mixes with the first.
--
-- Everything that exists today is backfilled into one "Game Design"
-- course, so nothing changes for current data.
--
-- After applying, regenerate types:
--   npx supabase gen types typescript --linked | Out-File -Encoding utf8 types/database.ts

CREATE TABLE IF NOT EXISTS public.courses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(trim(name)) > 0),
  term        text NOT NULL DEFAULT '',
  -- Which optional tools show in this course's nav (see lib/courses.ts
  -- COURSE_TOOLS). Core pages (lessons, assignments, grades…) always show.
  tools       text[] NOT NULL DEFAULT '{}',
  -- Set = archived: hidden from students and from the teacher's switcher
  -- (still browsable under Courses → Archived).
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Names aren't sensitive and students need their course's name/tools for
-- the nav; writes go through the admin client in teacher actions.
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS courses_select_authenticated ON public.courses;
CREATE POLICY courses_select_authenticated ON public.courses
  FOR SELECT TO authenticated USING (true);

-- Add the column everywhere first (nullable), backfill, then tighten.
ALTER TABLE public.classes        ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.units          ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.slideshows     ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.rubrics        ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.exam_questions ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.glossary_terms ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.code_examples  ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
ALTER TABLE public.announcements  ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
-- Each course exports to its own school gradebook, so the uploaded
-- template is per course too.
ALTER TABLE public.gradebook_template ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;
-- Parent digests: "every student" now means every student in the course.
ALTER TABLE public.parent_digests ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE;

DO $$
DECLARE
  gd_id uuid;
  gd_term text;
BEGIN
  -- Idempotent: reuse the course if this migration is re-run.
  SELECT id INTO gd_id FROM public.courses ORDER BY created_at LIMIT 1;

  IF gd_id IS NULL THEN
    SELECT term INTO gd_term FROM public.classes
      WHERE term IS NOT NULL AND term <> ''
      ORDER BY created_at LIMIT 1;

    INSERT INTO public.courses (name, term, tools)
    VALUES (
      'Game Design',
      coalesce(gd_term, ''),
      -- (Showcase, Devlogs, Assets and Parent digest are retired from the
      -- nav; their tables and pages are left in place.)
      ARRAY['constellation','playground','unity_lab','cheatsheet',
            'discussions','exam_prep','voice']
    )
    RETURNING id INTO gd_id;
  END IF;

  UPDATE public.classes        SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.units          SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.slideshows     SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.rubrics        SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.exam_questions SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.glossary_terms SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.code_examples  SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.announcements  SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.gradebook_template SET course_id = gd_id WHERE course_id IS NULL;
  UPDATE public.parent_digests SET course_id = gd_id WHERE course_id IS NULL;
END $$;

ALTER TABLE public.classes        ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.units          ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.slideshows     ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.rubrics        ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.exam_questions ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.glossary_terms ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.code_examples  ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.announcements  ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.gradebook_template ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.parent_digests ALTER COLUMN course_id SET NOT NULL;

-- Slideshows were "one per date, shared by all periods". Two courses meet
-- on the same day, so it's now one per date per course.
ALTER TABLE public.slideshows DROP CONSTRAINT IF EXISTS slideshows_class_date_key;
ALTER TABLE public.slideshows
  DROP CONSTRAINT IF EXISTS slideshows_course_date_key;
ALTER TABLE public.slideshows
  ADD CONSTRAINT slideshows_course_date_key UNIQUE (course_id, class_date);

CREATE INDEX IF NOT EXISTS classes_course_idx       ON public.classes (course_id);
CREATE INDEX IF NOT EXISTS units_course_idx          ON public.units (course_id);
CREATE INDEX IF NOT EXISTS slideshows_course_idx     ON public.slideshows (course_id);
CREATE INDEX IF NOT EXISTS rubrics_course_idx        ON public.rubrics (course_id);
CREATE INDEX IF NOT EXISTS exam_questions_course_idx ON public.exam_questions (course_id);
CREATE INDEX IF NOT EXISTS glossary_terms_course_idx ON public.glossary_terms (course_id);
CREATE INDEX IF NOT EXISTS code_examples_course_idx  ON public.code_examples (course_id);
CREATE INDEX IF NOT EXISTS announcements_course_idx  ON public.announcements (course_id);
