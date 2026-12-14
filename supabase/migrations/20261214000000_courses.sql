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

-- Tables that get a course_id. Some (announcements, parent_digests, …)
-- come from optional earlier migrations that may not have been applied;
-- any table that doesn't exist is simply skipped. Re-running is safe.
DO $$
DECLARE
  t text;
  gd_id uuid;
  gd_term text;
  tbls text[] := ARRAY[
    'classes', 'units', 'slideshows', 'rubrics', 'exam_questions',
    'glossary_terms', 'code_examples', 'announcements',
    -- Each course exports to its own school gradebook.
    'gradebook_template',
    -- "Every student" in a digest now means every student in the course.
    'parent_digests'
  ];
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

  FOREACH t IN ARRAY tbls LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE 'courses migration: table public.% does not exist, skipped', t;
      CONTINUE;
    END IF;
    -- Add nullable, backfill everything into Game Design, then require it.
    EXECUTE format(
      'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE', t);
    EXECUTE format(
      'UPDATE public.%I SET course_id = $1 WHERE course_id IS NULL', t) USING gd_id;
    EXECUTE format(
      'ALTER TABLE public.%I ALTER COLUMN course_id SET NOT NULL', t);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON public.%I (course_id)', t || '_course_idx', t);
  END LOOP;
END $$;

-- Slideshows were "one per date, shared by all periods". Two courses meet
-- on the same day, so it's now one per date per course.
DO $$
BEGIN
  IF to_regclass('public.slideshows') IS NOT NULL THEN
    ALTER TABLE public.slideshows DROP CONSTRAINT IF EXISTS slideshows_class_date_key;
    ALTER TABLE public.slideshows DROP CONSTRAINT IF EXISTS slideshows_course_date_key;
    ALTER TABLE public.slideshows
      ADD CONSTRAINT slideshows_course_date_key UNIQUE (course_id, class_date);
  END IF;
END $$;
