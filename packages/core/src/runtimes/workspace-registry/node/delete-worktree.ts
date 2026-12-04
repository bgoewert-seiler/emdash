import { promises as fs } from 'node:fs';
import { ExecError } from '#services/exec/api';
import type { RegistryGitContext } from './git-context';
import { validateWorktreePath } from './worktree-path-safety';

export type DeleteWorktreeExecution = {
  /** The owning runtime's git context — budget slots and the per-worktree writer lock. */
  git: RegistryGitContext;
  repositoryPath: string;
  worktreePath: string;
  deleteBranch: boolean;
  /** Fallback branch name when the worktree is already gone from disk. */
  branchHint: string | null;
};

/**
 * The failure class is host-decided here, where the failure is understood (ADR 0006):
 * 'terminal' for structural refusals an identical retry cannot fix (path safety),
 * 'transient' for environmental git/filesystem failures a later sweep may clear.
 */
export type DeleteWorktreeExecutionResult =
  | { status: 'succeeded' }
  | { status: 'failed'; class: 'transient' | 'terminal'; message: string };

/**
 * Force-removes the worktree artifact (and optionally its branch). No dirty/unpushed
 * refusals by design — informed confirmation happens client-side from mirror
 * observations; the host executes what it is told. Path safety still applies: only
 * worktrees owned by the parent repository are removable.
 */
export async function executeDeleteWorktree(
  execution: DeleteWorktreeExecution
): Promise<DeleteWorktreeExecutionResult> {
  // Interactive tier: a user-initiated delete never waits behind background work.
  const exec = execution.git.exec(execution.repositoryPath, {
    tier: 'activation',
    repository: execution.repositoryPath,
  });

  // A failed earlier removal can leave the directory empty and no longer a Git worktree, so path
  // safety would refuse it forever. An empty directory holds nothing to protect: count it removed.
  const leftover = await isEmptyDirectory(execution.worktreePath);
  if (leftover) {
    await removeEmptyLeftover(execution.worktreePath);
  } else {
    const safe = await validateWorktreePath({
      repoPath: execution.repositoryPath,
      targetPath: execution.worktreePath,
      mutation: 'remove',
    });
    if (!safe.success) {
      return { status: 'failed', class: 'terminal', message: safe.error.message };
    }
  }

  const branch = execution.deleteBranch
    ? ((await currentBranch(execution.git, execution.worktreePath)) ?? execution.branchHint)
    : null;

  // The writer lock (spec: git concurrency model): removal mutates this worktree's
  // checkout, so probes of it wait rather than observing a half-removed tree.
  const removal = await execution.git.locks.withWriter(
    execution.worktreePath,
    async (): Promise<DeleteWorktreeExecutionResult | null> => {
      if (!leftover && (await pathExists(execution.worktreePath))) {
        try {
          await exec.exec(['worktree', 'remove', '--force', execution.worktreePath]);
        } catch (error) {
          // Windows refuses to delete a directory that a just-killed session still holds as its
          // cwd, after git has already emptied it. Wait for that process to exit.
          const emptied = await isEmptyDirectory(execution.worktreePath);
          if (!emptied || !(await removeEmptyLeftover(execution.worktreePath))) {
            return {
              status: 'failed',
              class: 'transient',
              message: error instanceof Error ? error.message : String(error),
            };
          }
        }
      }
      // Clears leftover admin data for worktrees whose directory vanished out-of-band.
      await exec.exec(['worktree', 'prune']).catch(() => undefined);
      return null;
    }
  );
  if (removal !== null) return removal;

  if (branch) {
    try {
      await exec.exec(['branch', '-D', branch]);
    } catch (error) {
      // A branch that is already gone satisfies the request. Git says so on stderr; the
      // error's message is redacted and truncated for sharing.
      if (!(error instanceof ExecError && /not found/iu.test(error.stderr))) {
        return {
          status: 'failed',
          class: 'transient',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    }
  }

  return { status: 'succeeded' };
}

async function currentBranch(
  git: RegistryGitContext,
  worktreePath: string
): Promise<string | null> {
  try {
    const result = await git.exec(worktreePath).exec(['branch', '--show-current']);
    return result.stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Delays between attempts to delete an empty leftover, while a killed process lets go of it. */
const LEFTOVER_RETRY_DELAYS_MS = [100, 200, 400, 800];

/** `rmdir` only removes an empty directory, so a file that appears meanwhile is never lost. */
async function removeEmptyLeftover(target: string): Promise<boolean> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.rmdir(target);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
      const delay = LEFTOVER_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) return false;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** A real directory, not a symlink to one, with no entries. */
async function isEmptyDirectory(target: string): Promise<boolean> {
  try {
    const stat = await fs.lstat(target);
    return stat.isDirectory() && (await fs.readdir(target)).length === 0;
  } catch {
    return false;
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}
