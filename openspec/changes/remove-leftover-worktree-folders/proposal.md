# Proposal

## Why

On Windows, deleting a task with "Delete worktree" checked leaves the worktree folder behind whenever a process still has it as its working directory, typically an agent session the task launched or one the user started in that folder. `git worktree remove --force` deletes the files and the worktree's admin data, then fails to remove the now-empty top folder (`EBUSY`), so `executeDeleteWorktree` reports a failure. The workspace record stays registered, the branch is never deleted, and `deleteTask` discards the failure, so the user sees the task disappear and the workspace linger in the Workspaces view with 0 linked tasks. A retry cannot converge either: the folder still exists, so the next attempt runs `git worktree remove` again, and git refuses a path that is no longer a registered worktree. One machine had 11 such folders across 5 projects, all empty or partial with no `.git`.

## What Changes

- Task deletion waits, with a bound, for the sessions it killed to exit before removing the worktree, so the task's own sessions no longer hold the folder.
- When `git worktree remove` fails but git no longer lists the worktree, removal finishes the job itself: it deletes the leftover folder, retrying `EBUSY`/`EPERM` with a short backoff, then continues with branch deletion and unregistering as if git had succeeded.
- A retry of a workspace whose git registration is already gone removes the leftover folder directly instead of calling `git worktree remove` on it, so the Workspaces view can clean these up.
- When the folder still cannot be removed, task deletion tells the user which folder was left and why, instead of reporting plain success.

## Capabilities

### New Capabilities

- `worktree-removal`: How deleting a task or workspace removes an Emdash-owned worktree's folder, registration and branch, what happens when the folder is held open, and what the user is told.

### Modified Capabilities

None.

## Impact

- `packages/core/src/runtimes/workspace-registry/node/delete-worktree.ts`: post-failure check of `git worktree list`, leftover-folder removal with retry, branch deletion after it.
- `packages/core/src/runtimes/workspace-registry/node/runtime.ts`: `deleteWorktree` passes the record's ownership so only Emdash-created worktrees get the direct folder removal.
- `apps/emdash-desktop/src/core/features/tasks/api/node/task-session-cleanup.ts`: wait for killed session processes to exit.
- `apps/emdash-desktop/src/core/features/tasks/node/operations/deleteTask.ts`: keep the result of `deleteWorkspaceThroughRegistry` and return it as a warning on an otherwise successful delete.
- `apps/emdash-desktop/src/core/features/tasks/browser/`: show the warning after the delete modal closes.
- Security-sensitive: a recursive delete of a path read from the workspace record. It runs only on a path git no longer lists as a worktree, that the record says Emdash created, and that `validateWorktreePath` still accepts.
