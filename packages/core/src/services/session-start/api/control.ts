import { defineContract, fallible, liveModel, liveState } from '@emdash/wire/rpc';
import { z } from 'zod';

/**
 * Watch-and-stop subsets of the TUI agents and ACP runtime contracts, so a caller that only
 * needs to stop finished sessions is not handed input, delete or prompt procedures. Endpoint
 * names match the runtime contracts, and the schemas keep only the fields callers read.
 */

const conversationKeySchema = z.object({ conversationId: z.string() });

export const sessionControlErrorSchema = z.object({
  type: z.string(),
  message: z.string().optional(),
});

export const tuiAgentStatusSchema = z.enum([
  'idle',
  'working',
  'completed',
  'error',
  'awaiting-input',
]);

export const tuiAgentStatusEntrySchema = z.object({
  conversationId: z.string(),
  status: tuiAgentStatusSchema,
});

export const acpSessionStatusEntrySchema = z.object({
  conversationId: z.string(),
  lifecycle: z.enum(['starting', 'replaying', 'ready', 'working', 'cancelling', 'closed']),
  suspended: z.literal(true).optional(),
  isGenerating: z.boolean(),
  lastStopReason: z
    .enum(['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled'])
    .nullable(),
  lastTurnErrored: z.boolean(),
  pendingPermissionCount: z.number().int(),
  backgroundAgentCount: z.number().int(),
  queuedPromptCount: z.number().int(),
});

export const tuiSessionControlContract = defineContract({
  /** Terminates the process and drops its auto-resume intent; the conversation stays resumable. */
  kill: fallible({
    input: conversationKeySchema,
    data: z.void(),
    error: sessionControlErrorSchema,
  }),
  agentStates: liveModel({
    key: z.void().optional(),
    states: {
      list: liveState({ data: z.record(z.string(), tuiAgentStatusEntrySchema) }),
    },
  }),
});

export const acpSessionControlContract = defineContract({
  /** Terminates the process and drops its auto-resume intent; the conversation stays resumable. */
  terminate: fallible({
    input: conversationKeySchema,
    error: sessionControlErrorSchema,
  }),
  sessions: liveModel({
    key: z.void().optional(),
    states: {
      list: liveState({ data: z.record(z.string(), acpSessionStatusEntrySchema) }),
    },
  }),
});

export type TuiSessionControlContract = typeof tuiSessionControlContract;
export type AcpSessionControlContract = typeof acpSessionControlContract;
export type TuiAgentStatusEntry = z.infer<typeof tuiAgentStatusEntrySchema>;
export type AcpSessionStatusEntry = z.infer<typeof acpSessionStatusEntrySchema>;
