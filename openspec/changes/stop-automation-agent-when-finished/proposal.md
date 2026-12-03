# Stop an automation's agent when it finishes

## Why

An automation run is marked `done` as soon as its agent session starts, and nothing watches the session after that. The agent finishes its work and then sits idle with a live process until the user opens the run as a task and deletes the task. A daily automation leaves one more idle agent behind every day.

## What Changes

- Add a per-automation toggle, "Stop the agent when it finishes", to the automation's Settings tab. It is off by default, so existing automations behave as they do today.
- The automations runtime watches the agent session of each run it started with the toggle on. When the agent reports that it finished its turn, the runtime stops the session: TUI sessions through `kill`, ACP sessions through `terminate`.
- Stopping keeps everything the user needs to review the run. The task, the worktree and the conversation transcript stay, and the conversation can still be resumed by hand.
- A session that is waiting for the user (permission prompt, question) or that ended in an error is left running.
- Each run records the toggle's value when it starts, so changing the toggle affects later runs only.
- The runtime picks the watch back up after a restart, for runs that finished starting while it was down.

## Capabilities

### New Capabilities

- `automation-run-sessions`: What happens to an automation run's agent session after it starts: the per-automation stop-when-finished setting, what counts as finished, how the session is stopped, and what is kept for review.

### Modified Capabilities

None. The project has no automation specs yet.

## Impact

- `packages/core/src/runtimes/automations/`: the deployment schema and the run config snapshot gain an optional `stopSessionWhenFinished` boolean. A new session-watch port observes agent state and stops sessions. The component gains requirements for the TUI agent and ACP state and stop procedures.
- `packages/core/src/services/session-start/` or a sibling service: a narrow contract exposing the agent-state live models and the stop procedures the TUI agents and ACP runtimes already implement.
- `apps/emdash-desktop/src/main/gateway/desktop-workers.ts` and `apps/workspace-server/src/gateway/workspace-workers.ts`: wire the new requirements from the clients they already hold.
- `apps/emdash-desktop/src/core/primitives/automations/api/config.ts`: `conversationConfig` gains an optional boolean. The column is unversioned JSON, so this needs no Drizzle migration.
- `apps/emdash-desktop/src/core/features/automations/`: deployment builder copies the setting, the settings form and autosave gain the toggle.
- TUI providers report completion only through their status hooks. For a provider without hooks the agent never reports finishing, so the toggle has no effect. The settings UI says so.
- Session stopping is process control in security-sensitive runtime code. It reuses the existing `kill` and `terminate` procedures and adds no spawning or shell code.
