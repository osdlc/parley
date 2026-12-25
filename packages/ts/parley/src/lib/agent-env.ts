/** The agent this command runs for, from its flags and its environment. */
import { current } from '@osdlc/detect-harness'

import type { AgentId } from './agent-line.ts'

/** The harness the agent runs in: the library's id, with Claude Code kept as `claude-code`. */
function harnessOf(env: Record<string, string | undefined>): string | undefined {
  const found = current(env)?.harness
  return found === 'claude' ? 'claude-code' : found
}

/** `--model` or `PARLEY_MODEL`, and `--harness` or what the environment says. */
export const agentFrom = (
  values: AgentId,
  env: Record<string, string | undefined>,
): Required<AgentId> => ({
  model: values.model ?? env.PARLEY_MODEL,
  harness: values.harness ?? harnessOf(env),
})
