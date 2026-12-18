-- Teacher-written starter code for code assignments (Python, pseudocode,
-- side-by-side, C#). Each student's first draft — or a group's shared
-- document — starts from it. Side-by-side assignments store both halves
-- packed into one string (lib/pseudocode.ts). NULL = the mode's default
-- (empty, the turtle/matplotlib example, or the C# console boilerplate).

ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS starter_code text;
