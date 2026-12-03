# Spec Delta

## Purpose

Governs what happens to an automation run's agent session after it starts, so scheduled runs do not leave idle agent processes behind once their work is finished.

## ADDED Requirements

### Requirement: Per-automation stop-when-finished setting

Each automation SHALL have a "Stop the agent when it finishes" setting on its Settings tab, saved with the automation's other settings. The setting SHALL default to off for new automations and for automations created before this change.

#### Scenario: Existing automation after upgrade

- **GIVEN** an automation created before this change
- **WHEN** the user opens its Settings tab
- **THEN** the toggle is off and the automation's runs behave as before this change

#### Scenario: Turning the toggle on

- **WHEN** the user turns the toggle on
- **THEN** the setting is saved with the automation and the toggle is still on after the app restarts

### Requirement: Setting is captured per run

A run SHALL use the setting's value at the time the run starts. Changing the setting SHALL NOT affect runs that already started.

#### Scenario: Toggle turned on while a run is active

- **GIVEN** a run started while the toggle was off and its agent is still working
- **WHEN** the user turns the toggle on and the agent then finishes
- **THEN** that run's session keeps running

#### Scenario: Toggle turned off while a run is active

- **GIVEN** a run started while the toggle was on
- **WHEN** the user turns the toggle off before the agent finishes
- **THEN** that run's session is still stopped when the agent finishes

### Requirement: Stop the session when the agent finishes

For a run with the setting on, the system SHALL stop the run's agent session once the agent reports that it finished its turn. A session waiting for user input or permission, or one whose turn ended in an error or was cancelled, SHALL NOT be stopped.

#### Scenario: TUI agent finishes

- **GIVEN** a run with the setting on whose TUI agent supports status hooks
- **WHEN** the agent reports that it completed its turn
- **THEN** the session's process is terminated

#### Scenario: ACP agent finishes

- **GIVEN** a run with the setting on that uses an ACP agent
- **WHEN** the agent's turn ends with a stop reason other than cancelled and no permission request is pending
- **THEN** the session is terminated

#### Scenario: Agent waiting for permission

- **WHEN** the run's agent is waiting on a permission prompt or a question to the user
- **THEN** the session keeps running

#### Scenario: Agent turn errored

- **WHEN** the run's agent reports an error
- **THEN** the session keeps running so the user can inspect it

#### Scenario: Setting off

- **GIVEN** a run with the setting off
- **WHEN** the agent finishes its turn
- **THEN** the session keeps running, as before this change

### Requirement: Stopping keeps the run reviewable

Stopping a run's session SHALL NOT delete the run's task, worktree, branch, or conversation transcript, and SHALL NOT change the run's status. The conversation SHALL stay manually resumable and SHALL NOT auto-resume when the app or host restarts.

#### Scenario: Reviewing a stopped run

- **GIVEN** a run whose session was stopped because the agent finished
- **WHEN** the user opens the run as a task
- **THEN** the worktree and the full transcript are there and the user can resume the conversation

#### Scenario: App restart after a stop

- **WHEN** the app restarts after a run's session was stopped
- **THEN** the session does not start again on its own

### Requirement: Stop survives a runtime restart

If the agent finishes while nothing is watching it, the system SHALL apply the stop the next time it observes the session in a finished state, for runs with the setting on.

#### Scenario: Agent finished while the runtime was down

- **GIVEN** a run with the setting on whose agent finished while the automations runtime was not running
- **WHEN** the runtime starts again and sees the session still alive and finished
- **THEN** it stops the session

### Requirement: Stop failures are logged, not surfaced as run failures

If stopping a session fails, the system SHALL log the failure and leave the run's status unchanged. The user can still stop the session by hand.

#### Scenario: Session already gone

- **WHEN** the system tries to stop a session that no longer exists
- **THEN** the attempt is treated as done and nothing is shown to the user

### Requirement: Providers without completion reporting

For a TUI provider that does not report completion through status hooks, the Settings tab SHALL tell the user that the toggle has no effect with that provider.

#### Scenario: Provider without hooks selected

- **WHEN** the automation's agent is a TUI provider without status hooks
- **THEN** the toggle shows a note that this agent does not report when it finishes
