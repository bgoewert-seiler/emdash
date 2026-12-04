# Design

## Context

The automations runtime (`packages/core/src/runtimes/automations/`) runs as a Wire component worker on the host, on the desktop and on the workspace server. Its executor provisions the workspace, starts the session through the narrow `acpSessionStartContract` and `tuiSessionStartContract`, then marks the run `done` with the `conversationId`. After that it keeps no handle on the session.

Agent state is already exposed by the runtimes that own the sessions:

- TUI agents: `tuiAgentsContract.agentStates` (a live model keyed by `conversationId`, `status` of `idle | working | completed | error | awaiting-input`) and `kill`, which terminates the process and drops the auto-resume intent while keeping the conversation record.
- ACP: `acpContract.sessions` (a live model of `SessionSummary` with `isGenerating`, `lastStopReason`, `lastTurnErrored`, `pendingPermissionCount`) and `terminate`, with the same keep-the-record semantics.

The desktop's agent-status bridges (`src/main/core/agent-status/`, `src/main/core/acp/agent-status-bridge.ts`) read those same models and map them to `start | stop | error | notification`. That service drops events for conversations with no task, and an unopened automation run has no task yet, so the desktop path cannot see the runs this change targets.

The desktop stores the automation's agent settings in `automations.conversation_config`, an unversioned JSON column, and `deployment-builder.ts` compiles it into the runtime's `AutomationDeployment`. The runtime persists deployments and runs as versioned JSON payloads (`payload-codecs.ts`, version `1`).

## Goals / Non-Goals

**Goals:**

- Stop finished sessions for runs nobody has opened, with the desktop window closed, and for workspace-server hosts.
- Reuse the runtimes' existing stop procedures and finished-state signals.

**Non-Goals:**

- Removing the worktree, branch or task after a run. That is a separate concern (task deletion cleanup).
- An idle timeout for agents that never report finishing.
- A visible "stopped" run status or badge. The run stays `done`.

## Decisions

### Watch from the automations runtime, not the desktop

The runtime owns the run, its config snapshot and its `conversationId`, and it runs wherever the session runs. A watcher in the desktop main process would need the task link that unopened runs lack, would only work while the desktop is connected, and would have to join desktop and runtime state to find the setting.

Alternative considered: hook `agentStatusService`'s `agent:event` in the desktop. Rejected for the reasons above.

### A narrow session-control contract

Add a `sessionControl` pair of contracts next to `#services/session-start/api`, each a subset of the procedures the runtime already implements:

- TUI: `agentStates` live model and `kill`.
- ACP: `sessions` live model and `terminate`.

The automations component requires them the same way it requires `acpSessions` and `tuiSessions` today. `desktop-workers.ts` and `workspace-workers.ts` pass the clients they already hold (`acp` and `tuiAgents.client`), so no new worker or process is added.

Alternative considered: require the full `tuiAgentsContract` and `acpContract`. Rejected: it hands the automations worker `sendInput`, `delete` and the rest, and the component's requirements are the least-privilege boundary for that worker.

### A session-watch port with a pure finish rule

Add `AutomationSessionWatchPort` alongside `session-start.ts`. The runtime gives it the set of `conversationId`s to watch (done runs whose snapshot has the setting on and that have not been stopped). The port subscribes to both live models and calls `kill` or `terminate` when a watched conversation becomes finished.

The finish rule is a pure function per transport, tested on its own:

- TUI: `status === 'completed'`.
- ACP: lifecycle `ready`, not suspended, not generating, `lastTurnErrored` false, `lastStopReason` set and not `cancelled`, and no pending permission, queued prompt or background agent. The first part matches the desktop's `settledAction` mapping, so the UI's "completed" badge and the stop agree; the queued-prompt and background-agent checks keep a multi-prompt run from being cut off between turns.

`awaiting-input`, `error` and `idle` never stop a session. `idle` is the TUI runtime's state before the first hook fires, so treating it as finished would stop a session that has not started work.

### Store the setting on the deployment and snapshot it per run

`automationDeploymentSchema` gains `stopSessionWhenFinished: z.boolean().optional()`, and `automationRunConfigSnapshotSchema` picks it. Absent means off. Optional fields keep stored version-`1` payloads parsing, so neither payload needs a version bump or a data migration.

On the desktop, `conversationConfigSchema` gains the same optional boolean. The column is unversioned JSON, so no Drizzle migration. `deployment-builder.ts` copies it onto the deployment.

### Record the stop on the run

The run payload gains `sessionStoppedAt: nullable timestamp`, optional for old payloads. The watcher sets it after a successful or already-gone stop, and the runtime only watches runs where it is null. This keeps a restart from re-watching every historical run, and keeps the watch set bounded to runs that still have a live session.

Alternative considered: no marker, re-derive from the live session list on start. Rejected: a resumed-by-hand conversation would be stopped again the next time its agent finished.

### Settings UI

A `Switch` on the automation's Settings tab below the conversation fields, autosaved through `useAutomationSettingsAutoSave` like `autoApprove`. When the selected provider is a TUI provider without hooks (no `hooks` in its plugin definition), the switch shows a one-line note that the agent does not report when it finishes.

## Risks / Trade-offs

- [The agent reports `completed` after a turn but the prompt expected a multi-turn exchange] → The setting is opt-in and per automation; the transcript is kept and the conversation is resumable.
- [A TUI provider's hook fires `completed` early, between tool calls] → Same as above; the desktop already shows that state as "completed", so the behavior matches what the user sees.
- [The user opened the run and is typing a follow-up when the agent finishes] → The stop applies only to the agent's first finish; after `sessionStoppedAt` is set, or after the user resumes by hand, the run is no longer watched. A user who wants to keep talking turns the toggle off.
- [Live-model subscription drops while the worker runs] → On reconnect the port re-reads the full state and applies the finish rule to every watched conversation, the same path as a restart.
- [Stopping is process control] → Only the existing `kill` and `terminate` procedures, keyed by a `conversationId` the runtime itself minted. No new spawn, shell or path handling.

## Migration Plan

No data migration. Existing automations and runs parse with the setting absent, which means off. Rollback is reverting the change; payloads written with the new optional fields still parse under the old schema because zod strips unknown keys.
