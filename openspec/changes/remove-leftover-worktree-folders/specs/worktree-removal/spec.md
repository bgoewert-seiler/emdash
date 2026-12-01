# Spec Delta

## Purpose

Defines how Emdash removes a worktree it created when a task or workspace is deleted, including when the folder is held open by another process, so deleted tasks do not leave folders, registrations or branches behind.

## ADDED Requirements

### Requirement: Task sessions exit before removal

When a task is deleted with its worktree, the system SHALL wait for the processes of the sessions it killed to exit before removing the worktree, for at most 5 seconds. A session that has not exited by then SHALL NOT block the removal.

#### Scenario: Agent session running in the worktree

- **GIVEN** a task whose agent session has the worktree as its working directory
- **WHEN** the user deletes the task with "Delete worktree" checked
- **THEN** the session is ended before removal starts
- **AND** the worktree folder no longer exists afterward

### Requirement: Finish a removal git left half done

When `git worktree remove` fails and `git worktree list` no longer contains the worktree, the system SHALL remove the leftover folder itself, retrying `EBUSY` and `EPERM` for up to 3 seconds, and then SHALL continue with branch deletion and unregistering as if git had succeeded. This SHALL apply only to a worktree Emdash created and whose path `validateWorktreePath` accepts.

#### Scenario: Folder released shortly after git fails

- **GIVEN** git removed the worktree's files and admin data but failed with `EBUSY` on the empty folder
- **WHEN** the process holding the folder exits within 3 seconds
- **THEN** the folder is removed
- **AND** the branch is deleted when the user asked for it
- **AND** the workspace is unregistered and no longer appears in the Workspaces view

#### Scenario: Worktree still registered with git

- **GIVEN** `git worktree remove` fails and `git worktree list` still contains the worktree
- **WHEN** removal handles the failure
- **THEN** the system does not delete the folder itself
- **AND** the workspace stays registered with the failure recorded

#### Scenario: Worktree Emdash did not create

- **GIVEN** a worktree adopted by the scanner rather than created by Emdash
- **WHEN** its removal is attempted and git fails
- **THEN** the system does not delete the folder itself

### Requirement: Retry removes a leftover folder

When an Emdash-created worktree's folder exists but `git worktree list` no longer contains it, a removal from the Workspaces view SHALL delete the folder directly instead of running `git worktree remove`, then delete the branch if asked and unregister the workspace.

#### Scenario: Retry from the Workspaces view

- **GIVEN** a workspace left by an earlier failed delete, whose folder is empty and not listed by git
- **WHEN** the user removes it from the Workspaces view
- **THEN** the folder is deleted and the workspace is unregistered

### Requirement: Report a folder left behind

When task deletion removes the task but cannot remove its worktree, the system SHALL tell the user which folder was left and the reason, and SHALL keep the workspace listed in the Workspaces view for a later removal.

#### Scenario: Folder held by a process Emdash did not start

- **GIVEN** a terminal outside Emdash has the worktree folder as its working directory
- **WHEN** the user deletes the task with "Delete worktree" checked
- **THEN** the task is deleted
- **AND** a message names the folder that was left and says it is in use
- **AND** the workspace stays in the Workspaces view
