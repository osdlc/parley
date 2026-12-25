/**
 * The Seen and new-reply rules, and which comments make the whole document's conversation, shared
 * by the server and the page script (`ackKitJs` in `page/minify.ts` bundles this module for the
 * page). It imports nothing, so the copy stays small.
 */

/** Whether comment `c` is part of the whole document's conversation: on the document, quoting no words. */
export function onWholeDoc(c: { node: string; selector?: unknown }, doc: string): boolean {
  return c.node === doc && !c.selector
}

/** Whether time `a` is later than time `b`. Both must parse as dates; anything else never orders. */
export function later(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && Date.parse(a) > Date.parse(b)
}

/**
 * When the reviewer last sent into the thread: its own send (`sent`, restamped when a note is
 * sent again) or its latest sent reviewer reply, whichever is later.
 */
export function lastSend(t: {
  sent?: string | undefined
  replies?: { from: string; at: string; sent?: string | undefined }[] | undefined
}): string | undefined {
  let out = t.sent
  for (const m of t.replies ?? [])
    if (m.from === 'reviewer' && later(m.sent ?? m.at, out)) out = m.sent ?? m.at
  return out
}

/**
 * Whether the agent has answered the thread: its last message is an agent message, written at or
 * after the thread's own send (a note's `sent` is restamped each time it is sent), so a note sent
 * again after the agent's reply waits again.
 */
export function agentReplied(t: {
  sent?: string | undefined
  replies?: { from: string; at: string }[] | undefined
}): boolean {
  const last = (t.replies ?? [])[(t.replies ?? []).length - 1]
  // Array order is the order received; only the root's own send is compared by time.
  return !!last && last.from === 'agent' && !later(t.sent, last.at)
}

/**
 * Whether `side` has marked the thread seen and the other side has written nothing since: a new
 * agent reply voids the reviewer's mark, a new reviewer reply or send the agent's. Works on a
 * comment or a question's answer.
 */
export function acked(
  t: {
    replies?: { from: string; at: string; sent?: string | undefined }[] | undefined
    reviewerAck?: string | undefined
    agentAck?: string | undefined
    sent?: string | undefined
  },
  side: 'reviewer' | 'agent',
): boolean {
  const at = side === 'reviewer' ? t.reviewerAck : t.agentAck
  if (!at) return false
  const other = side === 'reviewer' ? 'agent' : 'reviewer'
  if (side === 'agent' && later(t.sent, at)) return false
  return !(t.replies ?? []).some((m) => m.from === other && later(m.at, at))
}

/**
 * Whether agent message `m` is new to the reviewer: it has no seen mark in `seenReplies`, and no
 * reviewer message follows it in `thread` (the reviewer wrote after it, so read it).
 */
export function unreadReply(
  m: { id?: string; from: string } | undefined,
  thread: ({ id?: string; from: string } | undefined)[] | undefined,
  seenReplies: Record<string, string> | undefined,
): boolean {
  if (!m || m.from !== 'agent' || !m.id || (seenReplies && Object.hasOwn(seenReplies, m.id)))
    return false
  const list = thread ?? []
  const at = list.findIndex((x) => x?.id === m.id)
  return !(at >= 0 && list.slice(at + 1).some((x) => x && x.from !== 'agent'))
}
