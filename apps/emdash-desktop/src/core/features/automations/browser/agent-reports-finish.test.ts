import { describe, expect, it } from 'vitest';
import { agentReportsFinish } from './agent-reports-finish';

describe('agentReportsFinish', () => {
  it('is true for any chat (ACP) conversation', () => {
    expect(agentReportsFinish({ kind: 'none' }, true)).toBe(true);
  });

  it('is true for a terminal agent whose hooks report stop', () => {
    expect(agentReportsFinish({ kind: 'config', supportedEvents: ['start', 'stop'] }, false)).toBe(
      true
    );
    expect(agentReportsFinish({ kind: 'plugin', supportedEvents: ['stop'] }, false)).toBe(true);
  });

  it('is false for a terminal agent without hooks or without a stop hook', () => {
    expect(agentReportsFinish({ kind: 'none' }, false)).toBe(false);
    expect(agentReportsFinish({ kind: 'config', supportedEvents: ['notification'] }, false)).toBe(
      false
    );
    expect(agentReportsFinish({ kind: 'config' }, false)).toBe(false);
  });

  it('is true while the agent is not known yet, so no warning flashes', () => {
    expect(agentReportsFinish(undefined, false)).toBe(true);
  });
});
