# Tasks

## 1. Runtime schema

- [ ] 1.1 Add optional `stopSessionWhenFinished` to `automationDeploymentSchema` and pick it in `automationRunConfigSnapshotSchema` (`packages/core/src/runtimes/automations/api/deployment.ts`). Verify: `deployment.test.ts` parses a stored version-`1` payload without the field as off, and one with it as on.
- [ ] 1.2 Add optional nullable `sessionStoppedAt` to `automationRunSchema` (`api/run.ts`). Verify: `payload-codecs.test.ts` round-trips a run with and without it, and an old payload still parses.

## 2. Session-control contracts

- [ ] 2.1 Define TUI and ACP session-control contracts beside `#services/session-start/api`: TUI `agentStates` + `kill`, ACP `sessions` + `terminate`, each a subset of the runtime contract. Verify: `pnpm run typecheck` passes with `tuiAgents.client` and `acp` assignable to them.
- [ ] 2.2 Require both in `createAutomationsComponent` and pass the existing clients from `apps/emdash-desktop/src/main/gateway/desktop-workers.ts` and `apps/workspace-server/src/gateway/workspace-workers.ts`. Verify: the desktop app and workspace server start, and the automations worker reaches ready (existing worker-spec tests pass).

## 3. Session watch

- [ ] 3.1 Write pure finish rules for TUI agent state and ACP session summary, with tests first: `completed` stops; `idle`, `working`, `awaiting-input`, `error` do not; ACP stops only when settled with a non-cancelled stop reason, no pending permission and no error.
- [ ] 3.2 Add `AutomationSessionWatchPort` in `node/ports/`: subscribes to both live models, applies the rules to watched `conversationId`s, calls `kill` / `terminate`, treats not-found as stopped, logs other failures. Verify: tests with fake live models cover finish → one stop call, not-found → treated as stopped, failure → logged and retried on the next finished state, reconnect → full re-read.
- [ ] 3.3 Wire the port into `AutomationsRuntime`: watch a run when it is marked `done` with the setting on in its snapshot; on start, watch every `done` run with the setting on and `sessionStoppedAt` null; set `sessionStoppedAt` after a stop. Verify: `runtime.test.ts` covers a run with the setting off (never stopped), on (stopped once, marker set), and restart with an already-finished session (stopped on start).

## 4. Desktop setting

- [ ] 4.1 Add optional `stopSessionWhenFinished` to `conversationConfigSchema` (`src/core/primitives/automations/api/config.ts`) and copy it onto the deployment in `deployment-builder.ts`. Verify: `deployment-builder.test.ts` asserts the deployment carries the value, and absent maps to off.
- [ ] 4.2 Add the "Stop the agent when it finishes" switch to the automation Settings tab (`AutomationSettingsFields.tsx`), seeded in `useAutomationFormState.ts` and saved through `useAutomationSettingsAutoSave.ts`. Show the no-hooks note for TUI providers without `hooks`. Verify: a browser test toggles it, reloads the automation, and sees it still on; a second test selects a provider without hooks and sees the note. The switch has an accessible label.
- [ ] 4.3 Document the setting in `agents/` where automations are described, or add a short section to the closest page. Verify: the page names the setting, what counts as finished, and that the task and worktree are kept.

## 5. Integration

- [ ] 5.1 Run `pnpm run check` from the repo root. Verify: format, lint, typecheck and tests pass.
- [ ] 5.2 Manual check in a fork build: an automation with the toggle on and a Claude Code agent runs, the agent finishes, the session process exits, the run still reads "Agent started", and opening the task shows the transcript with a resumable conversation. Repeat with the toggle off and see the session stay alive.

## Workflow follow-up

- Archive the change with `/opsx:archive` and replace the `TBD` Purpose if the CLI stubs one.
- Cut a new `+seiler.N` fork build.
