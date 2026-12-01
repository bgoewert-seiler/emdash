# Tasks

## 1. Finish half-done removals in the registry runtime

- [ ] 1.1 In `packages/core/src/runtimes/workspace-registry/node/delete-worktree.ts`, after a failed `worktree remove`, check `git worktree list --porcelain` for the path. When it is absent and the worktree is Emdash-owned, delete the folder with `fs.rm` retries and continue to prune and branch deletion. Verify with a temp-repo test that fakes an `EBUSY` from git and asserts the folder, admin data and branch are gone
- [ ] 1.2 Skip `git worktree remove` when the folder exists but git does not list it, and delete the folder directly under the same ownership checks. Verify with a test that a retry on a leftover empty folder unregisters the workspace
- [ ] 1.3 Pass ownership from `deleteWorktree` in `runtime.ts` and verify a scanner-adopted worktree keeps today's failure and keeps its folder

## 2. Wait for task sessions to exit

- [ ] 2.1 Have the session cleanup in `task-session-cleanup.ts` return the process handles it ended and wait up to 5 seconds for them to exit. Verify with a unit test that a session exiting late is waited for and one that never exits stops the wait at the bound

## 3. Tell the user about a folder left behind

- [ ] 3.1 Keep the result of `deleteWorkspaceThroughRegistry` in `deleteTask.ts` and return `leftoverWorkspace` on failure. Verify with a `deleteTask.db.test.ts` case where removal fails and the result names the path
- [ ] 3.2 Show the warning after the delete modal closes, and verify by hand on Windows: open a terminal in a task's worktree, delete the task, and confirm the message, then close the terminal and remove the workspace from the Workspaces view
