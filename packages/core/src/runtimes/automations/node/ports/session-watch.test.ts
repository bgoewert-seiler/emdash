import { err, ok, type Result } from '@emdash/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AcpSessionStatusEntry, TuiAgentStatusEntry } from '#services/session-start/api';
import {
  acpSessionFinished,
  createSessionWatch,
  tuiAgentFinished,
  type SessionWatchSources,
} from './session-watch';

function acp(overrides: Partial<AcpSessionStatusEntry> = {}): AcpSessionStatusEntry {
  return {
    conversationId: 'conv-acp',
    lifecycle: 'ready',
    isGenerating: false,
    lastStopReason: 'end_turn',
    lastTurnErrored: false,
    pendingPermissionCount: 0,
    backgroundAgentCount: 0,
    queuedPromptCount: 0,
    ...overrides,
  };
}

describe('finish rules', () => {
  it.each([
    ['completed', true],
    ['idle', false],
    ['working', false],
    ['awaiting-input', false],
    ['error', false],
  ] as const)('a TUI agent in %s is finished: %s', (status, finished) => {
    expect(tuiAgentFinished({ conversationId: 'c', status })).toBe(finished);
  });

  it('an ACP session whose turn ended normally is finished', () => {
    expect(acpSessionFinished(acp())).toBe(true);
  });

  it.each([
    ['still generating', { isGenerating: true }],
    ['waiting on a permission', { pendingPermissionCount: 1 }],
    ['turn errored', { lastTurnErrored: true }],
    ['turn cancelled', { lastStopReason: 'cancelled' }],
    ['no turn has ended yet', { lastStopReason: null }],
    ['prompts still queued', { queuedPromptCount: 1 }],
    ['background agents still running', { backgroundAgentCount: 1 }],
    ['session closed', { lifecycle: 'closed' }],
    ['session suspended', { suspended: true as const }],
  ] satisfies [string, Partial<AcpSessionStatusEntry>][])(
    'an ACP session is not finished when %s',
    (_label, overrides) => {
      expect(acpSessionFinished(acp(overrides))).toBe(false);
    }
  );
});

function fakeSources() {
  let tuiListener: (states: Record<string, TuiAgentStatusEntry>) => void = () => {};
  let acpListener: (sessions: Record<string, AcpSessionStatusEntry>) => void = () => {};
  const kill = vi.fn(async (_conversationId: string): Promise<Result<void, { message: string }>> =>
    ok(undefined)
  );
  const terminate = vi.fn(
    async (_conversationId: string): Promise<Result<void, { message: string }>> => ok(undefined)
  );
  const sources: SessionWatchSources = {
    observeTuiAgents: (listener) => {
      tuiListener = listener;
    },
    observeAcpSessions: (listener) => {
      acpListener = listener;
    },
    killTui: kill,
    terminateAcp: terminate,
  };
  return {
    sources,
    kill,
    terminate,
    pushTui: (states: Record<string, TuiAgentStatusEntry>) => tuiListener(states),
    pushAcp: (sessions: Record<string, AcpSessionStatusEntry>) => acpListener(sessions),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('session watch', () => {
  it('stops a watched TUI session once, when its agent completes', async () => {
    const fake = fakeSources();
    const watch = createSessionWatch(fake.sources);
    const onStopped = vi.fn();
    watch.watch({ conversationId: 'c1', transport: 'tui', onStopped });

    fake.pushTui({ c1: { conversationId: 'c1', status: 'working' } });
    await flush();
    expect(fake.kill).not.toHaveBeenCalled();

    fake.pushTui({ c1: { conversationId: 'c1', status: 'completed' } });
    fake.pushTui({ c1: { conversationId: 'c1', status: 'completed' } });
    await flush();
    expect(fake.kill).toHaveBeenCalledTimes(1);
    expect(fake.kill).toHaveBeenCalledWith('c1');
    expect(onStopped).toHaveBeenCalledTimes(1);
  });

  it('stops a watched ACP session through terminate', async () => {
    const fake = fakeSources();
    const watch = createSessionWatch(fake.sources);
    const onStopped = vi.fn();
    watch.watch({ conversationId: 'conv-acp', transport: 'acp', onStopped });

    fake.pushAcp({ 'conv-acp': acp() });
    await flush();
    expect(fake.terminate).toHaveBeenCalledWith('conv-acp');
    expect(fake.kill).not.toHaveBeenCalled();
    expect(onStopped).toHaveBeenCalledTimes(1);
  });

  it('leaves unwatched and other-transport sessions alone', async () => {
    const fake = fakeSources();
    const watch = createSessionWatch(fake.sources);
    watch.watch({ conversationId: 'c1', transport: 'acp', onStopped: vi.fn() });

    fake.pushTui({
      c1: { conversationId: 'c1', status: 'completed' },
      c2: { conversationId: 'c2', status: 'completed' },
    });
    await flush();
    expect(fake.kill).not.toHaveBeenCalled();
  });

  it('applies the rule to state that was already finished when the watch began', async () => {
    const fake = fakeSources();
    const watch = createSessionWatch(fake.sources);
    fake.pushTui({ c1: { conversationId: 'c1', status: 'completed' } });
    const onStopped = vi.fn();
    watch.watch({ conversationId: 'c1', transport: 'tui', onStopped });
    await flush();
    expect(fake.kill).toHaveBeenCalledWith('c1');
    expect(onStopped).toHaveBeenCalledTimes(1);
  });

  it('logs a failed stop and retries on the next finished state', async () => {
    const fake = fakeSources();
    const warn = vi.fn();
    fake.kill.mockResolvedValueOnce(err({ message: 'runtime unavailable' }));
    const watch = createSessionWatch(fake.sources, { warn });
    const onStopped = vi.fn();
    watch.watch({ conversationId: 'c1', transport: 'tui', onStopped });

    fake.pushTui({ c1: { conversationId: 'c1', status: 'completed' } });
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(onStopped).not.toHaveBeenCalled();

    fake.pushTui({ c1: { conversationId: 'c1', status: 'completed' } });
    await flush();
    expect(fake.kill).toHaveBeenCalledTimes(2);
    expect(onStopped).toHaveBeenCalledTimes(1);
  });

  it('logs a stop that throws instead of rejecting', async () => {
    const fake = fakeSources();
    const warn = vi.fn();
    fake.terminate.mockRejectedValueOnce(new Error('connection dropped'));
    const watch = createSessionWatch(fake.sources, { warn });
    const onStopped = vi.fn();
    watch.watch({ conversationId: 'conv-acp', transport: 'acp', onStopped });

    fake.pushAcp({ 'conv-acp': acp() });
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(onStopped).not.toHaveBeenCalled();
  });

  it('stops nothing after unwatch', async () => {
    const fake = fakeSources();
    const watch = createSessionWatch(fake.sources);
    watch.watch({ conversationId: 'c1', transport: 'tui', onStopped: vi.fn() });
    watch.unwatch('c1');
    fake.pushTui({ c1: { conversationId: 'c1', status: 'completed' } });
    await flush();
    expect(fake.kill).not.toHaveBeenCalled();
  });
});
