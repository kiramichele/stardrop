-- Per-student block coding: on Python code assignments, a student with
-- this on builds their program with drag-and-drop blocks (Blockly) that
-- generate the Python. Teachers toggle it on the student's page.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS block_coding boolean NOT NULL DEFAULT false;
