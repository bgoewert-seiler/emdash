# Design

## Context

`executeDeleteWorktree` runs `git worktree remove --force <path>` and treats any error as a transient failure. On Windows, git deletes the files and `.git/worktrees/<name>` first and only then fails to `rmdir` a folder some process uses as its working directory. The registry keeps the record, so the branch step never runs, and every retry hits the same `git worktree remove` call on a path git no longer knows.

## Decisions

- **Ask git, not the error text.** After a failed `worktree remove`, run `git worktree list --porcelain` and compare path identities the way `listWorktrees` in `create-worktree.ts` already does. Git's error wording differs by version and locale, and the listing says directly whether git still owns the path.
- **Delete only what Emdash created.** The direct folder delete requires the record's `config !== null` (the same ownership test `deleteTask` uses for `canDeleteOwnedWorktree`), a path `validateWorktreePath` accepts for `remove`, and absence from the git listing. A scanner-adopted worktree keeps today's behavior.
- **Retry with `fs.rm` options, not a loop.** `fs.rm(path, { recursive: true, force: true, maxRetries: 7, retryDelay: 100 })` retries `EBUSY`, `EPERM` and `ENOTEMPTY` with a linear backoff that adds up to 2.8 seconds, inside the 3-second window.
- **Wait on the processes `killTaskSessions` ended.** The session cleanup already knows the PTY and ACP processes it kills. Poll their exit for up to 5 seconds rather than sleeping a fixed time, so a quick exit costs nothing.
- **Warning, not failure, on task delete.** The task row is already gone when removal runs, so `deleteTask` returns `ok` with an optional `leftoverWorkspace: { path, message }`. Failing the mutation would tell the user the task delete failed when it did not.

## Risks

- A process outside Emdash (a terminal, an editor, Explorer) can hold the folder longer than any wait. The warning names the folder, and the Workspaces view can remove it once the process exits.
- Non-Windows hosts allow removing a busy directory, so the new path should not trigger there. Tests run the logic on all platforms with a faked `fs.rm` failure.
