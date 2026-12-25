/**
 * Who wrote an item (lib/doc.ts `Who`): stamping it when the server first stores the item, and
 * showing it. The server sets it and never takes one from the page: the local page writes as the
 * person running parley (lib/identity.ts), a page on the network link as the guest its browser
 * names, and the agent as that person's agent.
 *
 * Shown: the reader's own as "You" or "Your agent", anyone else's as their name or "<name>'s
 * agent". An item with no `who` shows as the caller's fallback.
 *
 * The page script has the same rule in its own words (lib/page/comments.ts `whoText`).
 */
import type { Answers, Message, Who } from './doc.ts'
import { cleanName, IDENTITY_ID } from './identity.ts'

/** The label for `who`, read by the person with id `me`. */
export function whoLabel(who: Who | undefined, fallback: string, me?: string): string {
  if (!who) return fallback
  if (me && who.id === me) return who.agent ? 'Your agent' : 'You'
  const name = who.name?.trim()
  if (who.agent) return name ? `${name}'s agent` : 'Agent'
  return name || fallback
}

/**
 * The guest a page on the network link names in its `parley-who` header, `{"id","name"}` as
 * URI-encoded JSON;
 * undefined when the header is missing or malformed.
 */
export function guestWho(header: string | string[] | undefined): Who | undefined {
  if (typeof header !== 'string' || header.length > 1024) return undefined
  try {
    const v = JSON.parse(decodeURIComponent(header)) as { id?: unknown; name?: unknown }
    if (typeof v.id !== 'string' || !IDENTITY_ID.test(v.id)) return undefined
    const name = cleanName(v.name)
    return name ? { id: v.id, name } : { id: v.id }
  } catch {
    return undefined
  }
}

/**
 * Stamp `who` on what `next` adds over `prev`, and keep the stored `who` on everything else: a
 * comment, a message or an answer the page sends never sets its own. An answer is new when its
 * time moved (lifecycle.ts stamps a changed answer now).
 */
export function stampWho(prev: Answers, next: Answers, who: Who | undefined): void {
  const prevComments = new Map((prev.comments ?? []).map((c) => [c.id, c]))
  for (const c of next.comments ?? []) {
    const p = prevComments.get(c.id)
    set(c, p ? p.who : who)
    stampThread(p?.replies, c.replies, who)
  }
  for (const [qid, c] of Object.entries(next.choices ?? {})) {
    const p = prev.choices && Object.hasOwn(prev.choices, qid) ? prev.choices[qid] : undefined
    set(c, p && p.at === c.at ? p.who : who)
    const past = new Map((p?.history ?? []).map((h) => [h.at, h]))
    for (const h of c.history ?? [])
      set(h, past.get(h.at)?.who ?? (h.at === p?.at ? p.who : undefined))
    stampThread(p?.replies, c.replies, who)
  }
  // A check is stamped when it is set (lib/checks.ts); its history carries the stored `who`.
  for (const [id, c] of Object.entries(next.checks ?? {})) {
    const p = prev.checks && Object.hasOwn(prev.checks, id) ? prev.checks[id] : undefined
    set(c, p && p.at === c.at ? p.who : who)
  }
}

function stampThread(
  prev: Message[] | undefined,
  next: Message[] | undefined,
  who: Who | undefined,
) {
  const byId = new Map((prev ?? []).map((m) => [m.id, m]))
  for (const m of next ?? []) {
    const p = byId.get(m.id)
    set(m, p ? p.who : m.from === 'reviewer' ? who : undefined)
  }
}

function set(item: { who?: Who | undefined }, who: Who | undefined) {
  if (who) item.who = who
  else delete item.who
}
