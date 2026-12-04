import type { AgentPayload } from '@core/primitives/agents/api';

/**
 * Whether the automation runtime can tell this agent finished its turn. Chat (ACP) sessions always
 * report it; terminal agents report it only through a `stop` status hook.
 */
export function agentReportsFinish(
  hooks: AgentPayload['capabilities']['hooks'] | undefined,
  useChatUi: boolean
): boolean {
  if (useChatUi || !hooks) return true;
  return hooks.kind !== 'none' && (hooks.supportedEvents?.includes('stop') ?? false);
}
