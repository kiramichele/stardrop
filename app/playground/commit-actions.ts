"use server";

import { createHash } from "node:crypto";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProgram, updateProgramRecord } from "@/lib/playground-server";
import {
  MAX_COMMITS_PER_SUBMISSION,
  lineChangeStats,
  validateCommitMessage,
  type CommitSummary,
  type CommitVersions,
} from "@/lib/commits";

// Commits for Playground programs (program_commits) — the same Git-like
// history solo code assignments have, owner only. Mirrors
// app/student/assignments/commit-actions.ts.

const CODE_MAX = 40_000;

type DbError = { message: string } | null;

type ProgramCommitRow = {
  id: string;
  program_id: string;
  user_id: string;
  parent_id: string | null;
  message: string;
  language: string;
  code: string;
  code_hash: string;
  restored_from: string | null;
  created_at: string;
};

interface SelectChain<T>
  extends PromiseLike<{ data: T[] | null; error: DbError; count?: number | null }> {
  eq(col: string, val: string): SelectChain<T>;
  order(col: string, opts?: { ascending?: boolean }): SelectChain<T>;
  limit(n: number): SelectChain<T>;
  maybeSingle(): PromiseLike<{ data: T | null; error: DbError }>;
}

interface ShimTable<T> {
  select(cols: string, opts?: { count?: "exact"; head?: boolean }): SelectChain<T>;
  insert(row: Record<string, unknown>): {
    select(cols: string): {
      single(): PromiseLike<{ data: T | null; error: DbError }>;
    };
  };
}

function commits() {
  return (
    createAdminClient() as unknown as {
      from: (t: string) => ShimTable<ProgramCommitRow>;
    }
  ).from("program_commits");
}

/** The signed-in user, if they own the program. */
async function ownProgram(programId: string) {
  const user = await requireUser();
  const program = await getProgram(programId);
  if (!program || program.user_id !== user.id) return null;
  return { user, program };
}

export type ProgramCommitResult =
  | { ok: true; commit: CommitSummary }
  | { ok: false; error: string };

/**
 * Record a commit of the program's code. Also saves the code (and
 * language) to the program, so the saved program and the commit agree.
 */
export async function commitProgram(
  programId: string,
  message: string,
  code: string,
  language: string,
  restoredFromId?: string | null
): Promise<ProgramCommitResult> {
  const owned = await ownProgram(programId);
  if (!owned) return { ok: false, error: "Only the program's owner can commit." };
  const { user } = owned;

  const msgError = validateCommitMessage(message);
  if (msgError) return { ok: false, error: msgError };
  const clamped = code.slice(0, CODE_MAX);

  const { data: head } = await commits()
    .select("id, code, code_hash, language")
    .eq("program_id", programId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Language is part of the hash so switching layouts counts as a change.
  const codeHash = createHash("sha256")
    .update(`${language}\n${clamped}`)
    .digest("hex");
  if (head && head.code_hash === codeHash) {
    return {
      ok: false,
      error: "Nothing to commit — your code hasn't changed since your last commit.",
    };
  }

  const { count } = await commits()
    .select("id", { count: "exact", head: true })
    .eq("program_id", programId);
  if ((count ?? 0) >= MAX_COMMITS_PER_SUBMISSION) {
    return {
      ok: false,
      error: `You've reached the limit of ${MAX_COMMITS_PER_SUBMISSION} commits for this program. Use "Save as new" to keep going.`,
    };
  }

  let restoredFrom: { id: string; message: string } | null = null;
  if (restoredFromId) {
    const { data: src } = await commits()
      .select("id, program_id, message")
      .eq("id", restoredFromId)
      .maybeSingle();
    if (src && src.program_id === programId) {
      restoredFrom = { id: src.id, message: src.message };
    }
  }

  const { data: created, error } = await commits()
    .insert({
      program_id: programId,
      user_id: user.id,
      parent_id: head?.id ?? null,
      message: message.trim(),
      language,
      code: clamped,
      code_hash: codeHash,
      restored_from: restoredFrom?.id ?? null,
    })
    .select("id, message, created_at")
    .single();
  if (error || !created) {
    return { ok: false, error: error?.message ?? "Commit failed" };
  }

  await updateProgramRecord(programId, user.id, false, {
    code: clamped,
    language,
  });

  const stats = lineChangeStats(head?.code ?? "", clamped);
  return {
    ok: true,
    commit: {
      id: created.id,
      message: created.message,
      createdAt: created.created_at,
      added: stats.added,
      removed: stats.removed,
      restoredFromMessage: restoredFrom?.message ?? null,
    },
  };
}

/** History, newest first, plus the latest commit's code (dirty check). */
export async function listProgramCommits(programId: string): Promise<
  | { ok: true; commits: CommitSummary[]; headCode: string | null }
  | { ok: false; error: string }
> {
  const owned = await ownProgram(programId);
  if (!owned) return { ok: false, error: "Not authorized" };
  const { data, error } = await commits()
    .select("id, parent_id, message, code, restored_from, created_at")
    .eq("program_id", programId)
    .order("created_at", { ascending: false })
    .limit(MAX_COMMITS_PER_SUBMISSION);
  if (error) return { ok: false, error: "Couldn't load history" };

  const rows = data ?? [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const list = rows.map((r): CommitSummary => {
    const parent = r.parent_id ? byId.get(r.parent_id) : undefined;
    const stats = lineChangeStats(parent?.code ?? "", r.code);
    return {
      id: r.id,
      message: r.message,
      createdAt: r.created_at,
      added: stats.added,
      removed: stats.removed,
      restoredFromMessage: r.restored_from
        ? (byId.get(r.restored_from)?.message ?? null)
        : null,
    };
  });
  return { ok: true, commits: list, headCode: rows[0]?.code ?? null };
}

/** One commit's code + its parent's — for the diff view and Restore. */
export async function getProgramCommitVersions(
  commitId: string
): Promise<{ ok: true; versions: CommitVersions } | { ok: false; error: string }> {
  const user = await requireUser();
  const { data } = await commits()
    .select("user_id, parent_id, code, language")
    .eq("id", commitId)
    .maybeSingle();
  if (!data || data.user_id !== user.id) {
    return { ok: false, error: "Commit not found" };
  }
  let parentCode = "";
  if (data.parent_id) {
    const { data: parent } = await commits()
      .select("code")
      .eq("id", data.parent_id)
      .maybeSingle();
    parentCode = parent?.code ?? "";
  }
  return {
    ok: true,
    versions: { code: data.code, parentCode, language: data.language },
  };
}
