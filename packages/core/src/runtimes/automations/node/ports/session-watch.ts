import type { Result } from '@emdash/shared';
import type { Scope } from '@emdash/shared/concurrency';
import { noopLogger, type Logger } from '@emdash/shared/logger';
import type { ContractClient } from '@emdash/wire/rpc';
import { observe, remote } from '@emdash/wire/state';
import {
  acpSessionControlContract,
  tuiSessionControlContract,
  type AcpSessionControlContract,
  type AcpSessionStatusEntry,
  type TuiAgentStatusEntry,
  type TuiSessionControlContract,
} from '#services/session-start/api';

export type SessionTransport = 'acp' | 'tui';

/** `idle` is the state before the first hook fires, so only `completed` means the turn ended. */
export function tuiAgentFinished(state: TuiAgentStatusEntry): boolean {
  return state.status === 'completed';
}

/** Matches the desktop's "completed" badge: settled, nothing pending, turn not errored or cancelled. */
export function acpSessionFinished(session: AcpSessionStatusEntry): boolean {
  return (
    session.lifecycle === 'ready' &&
    session.suspended !== true &&
    !session.isGenerating &&
    !session.lastTurnErrored &&
    session.lastStopReason !== null &&
    session.lastStopReason !== 'cancelled' &&
    session.pendingPermissionCount === 0 &&
    session.queuedPromptCount === 0 &&
    session.backgroundAgentCount === 0
  );
}

type StopResult = Result<void, { message?: string }>;

export type SessionWatchSources = {
  observeTuiAgents(listener: (states: Record<string, TuiAgentStatusEntry>) => void): void;
  observeAcpSessions(listener: (sessions: Record<string, AcpSessionStatusEntry>) => void): void;
  killTui(conversationId: string): Promise<StopResult>;
  terminateAcp(conversationId: string): Promise<StopResult>;
};

export type WatchedSession = {
  conversationId: string;
  transport: SessionTransport;
  onStopped: () => void;
};

export interface AutomationSessionWatchPort {
  watch(session: WatchedSession): void;
  unwatch(conversationId: string): void;
}

/** Stops each watched session once its agent finishes; a failed stop is retried on the next finished state. */
export function createSessionWatch(
  sources: SessionWatchSources,
  logger: Pick<Logger, 'warn'> = noopLogger
): AutomationSessionWatchPort {
  const watched = new Map<string, WatchedSession>();
  const stopping = new Set<string>();
  let tuiStates: Record<string, TuiAgentStatusEntry> = {};
  let acpSessions: Record<string, AcpSessionStatusEntry> = {};

  const isFinished = (session: WatchedSession): boolean => {
    if (session.transport === 'tui') {
      const state = tuiStates[session.conversationId];
      return state !== undefined && tuiAgentFinished(state);
    }
    const state = acpSessions[session.conversationId];
    return state !== undefined && acpSessionFinished(state);
  };

  const stop = async (session: WatchedSession): Promise<void> => {
    const { conversationId, transport } = session;
    stopping.add(conversationId);
    try {
      const result =
        transport === 'tui'
          ? await sources.killTui(conversationId)
          : await sources.terminateAcp(conversationId);
      if (!result.success) {
        logger.warn('Automation session stop failed', {
          conversationId,
          transport,
          error: result.error.message,
        });
        return;
      }
      if (watched.get(conversationId) !== session) return;
      watched.delete(conversationId);
      session.onStopped();
    } catch (error) {
      logger.warn('Automation session stop failed', {
        conversationId,
        transport,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      stopping.delete(conversationId);
    }
  };

  const evaluate = (transport: SessionTransport): void => {
    for (const session of watched.values()) {
      if (session.transport !== transport || stopping.has(session.conversationId)) continue;
      if (isFinished(session)) void stop(session);
    }
  };

  sources.observeTuiAgents((states) => {
    tuiStates = states;
    evaluate('tui');
  });
  sources.observeAcpSessions((sessions) => {
    acpSessions = sessions;
    evaluate('acp');
  });

  return {
    watch(session) {
      watched.set(session.conversationId, session);
      evaluate(session.transport);
    },
    unwatch(conversationId) {
      watched.delete(conversationId);
    },
  };
}

/** Binds the watch to the session runtimes' live models and stop procedures. */
export function createSessionWatchPortFromDependencies(dependencies: {
  tui: ContractClient<TuiSessionControlContract>;
  acp: ContractClient<AcpSessionControlContract>;
  scope: Scope;
  logger?: Pick<Logger, 'warn'>;
}): AutomationSessionWatchPort {
  const { tui, acp, scope } = dependencies;
  const tuiAgentStates = remote(tuiSessionControlContract.agentStates, tui.agentStates, {
    scope,
  })(undefined).states.list;
  const acpSessionsList = remote(acpSessionControlContract.sessions, acp.sessions, {
    scope,
  })(undefined).states.list;

  return createSessionWatch(
    {
      observeTuiAgents: (listener) =>
        observe(
          tuiAgentStates,
          (snapshot) => {
            if (snapshot.status !== 'loading') listener(snapshot.value ?? {});
          },
          { scope, immediate: true }
        ),
      observeAcpSessions: (listener) =>
        observe(
          acpSessionsList,
          (snapshot) => {
            if (snapshot.status !== 'loading') listener(snapshot.value ?? {});
          },
          { scope, immediate: true }
        ),
      killTui: (conversationId) => tui.kill({ conversationId }),
      terminateAcp: (conversationId) => acp.terminate({ conversationId }),
    },
    dependencies.logger
  );
}
