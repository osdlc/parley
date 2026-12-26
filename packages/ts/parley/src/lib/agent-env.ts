/** The agent this command runs for, from its flags and its environment. */
import { current } from '@osdlc/detect-harness'

import { type AgentId, harnessId } from './agent-line.ts'

/** `--model` or `PARLEY_MODEL`, and `--harness` or what the environment says, by its id. */
export const agentFrom = (
  values: AgentId,
  env: Record<string, string | undefined>,
): Required<AgentId> => {
  const harness = values.harness ?? current(env)?.harness
  return { model: values.model ?? env.PARLEY_MODEL, harness: harness && harnessId(harness) }
}
