/**
 * How the page and the digests name an agent: its model and the harness it ran in. A harness is
 * stored by id and shown by its name; a model is shown as the agent gave it.
 */

/** The name of each harness `@osdlc/detect-harness` knows, by the id parley stores. */
export const HARNESS_NAMES = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  opencode: 'OpenCode',
  pi: 'pi',
  antigravity: 'Antigravity',
} as const

export interface AgentId {
  model?: string | undefined
  harness?: string | undefined
}

const names = new Map<string, string>(Object.entries(HARNESS_NAMES))

/** `<model> · <harness>`, or the one of them that is known; empty when neither is. */
export function agentLine(by: AgentId | undefined): string {
  return [by?.model, by?.harness && (names.get(by.harness) ?? by.harness)]
    .filter(Boolean)
    .join(' · ')
}

/** Who wrote a document: the author's own name for itself, then its model and harness. */
export function authorLine(author: (AgentId & { agent?: string }) | undefined): string {
  const line = agentLine(author)
  // `author.agent` held the model id before `author.model` did, so the two may be the same.
  return [author?.agent === author?.model ? '' : author?.agent, line].filter(Boolean).join(' · ')
}

/**
 * The same rule in the page script (`dict`, STATE_JS). `sameAgent` compares only what both sides
 * say, so an agent that gives less is not taken for another one.
 */
export const AGENT_LINE_JS = /* @__PURE__ */ (() => `\
  const HARNESSES = dict(${JSON.stringify(HARNESS_NAMES)});
  const harnessName = (h) => (h ? HARNESSES[h] || String(h) : '');
  const agentLine = (by) => (by ? [by.model, harnessName(by.harness)].filter(Boolean).join(' · ') : '');
  function sameAgent(a, b) {
    const same = (x, y) => !x || !y || String(x).toLowerCase() === String(y).toLowerCase();
    return !a || !b || (same(a.model, b.model) && same(harnessName(a.harness), harnessName(b.harness)));
  }

`)()
