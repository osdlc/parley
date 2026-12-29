/**
 * Questions across revisions of a document. A question's hash covers what the reviewer sees of
 * it, so an edit shows as "changed since you last looked" and an answer given before the edit as
 * out of date. The server keeps the answers a reviewer replaced as history, and the agent's
 * `answers --mark-read` marks what it has read, so later answers show as new.
 */
import { createHash } from 'node:crypto'

import { acked, later, lastSend } from './ack.ts'
import { entry } from './doc.ts'
import type { Answers, Choice, Message, PastChoice, Question, QuestionPriority } from './doc.ts'

/** Saves closer together than this, in one revision, replace the answer instead of adding history. */
export const COALESCE_MS = 15 * 60 * 1000

/**
 * A short hash of what the reviewer sees in a question: prompt, kind, options and media. Its
 * placement, group, status, resolution and priority are left out, so closing, regrouping or
 * re-ranking a question is not an edit.
 */
export function questionHash(q: Question): string {
  const {
    status: _s,
    resolution: _r,
    group: _g,
    about: _a,
    source: _src,
    priority: _p,
    ...seen
  } = q
  return createHash('sha256').update(JSON.stringify(seen)).digest('hex').slice(0, 12)
}

const content = (c: Pick<Choice, 'selected' | 'note' | 'ask'> | undefined) =>
  JSON.stringify([c?.selected ?? [], c?.note ?? '', c?.ask ?? ''])

export function hasContent(c: Choice | undefined): boolean {
  return !!c && (c.selected.length > 0 || !!c.note?.trim() || !!c.ask?.trim())
}

/**
 * Whether the reviewer's reopen still holds. Only the agent settles it, and always by replying
 * into the question after the reopen; the reply alone does not. A revision of the document after
 * that reply settles it, whatever it then says about the question; a revision between the reopen
 * and the reply does not. A question that was not closed is also settled by the reply once the
 * reviewer has answered it again. The page's `reopenHolds` (page/questions.ts) is the same rule.
 */
export function reopenHolds(c: Choice | undefined, docRevision: number): boolean {
  const r = c?.reopened
  if (!r) return false
  const reply = (c.replies ?? []).find((m) => m.from === 'agent' && later(m.at, r.at))
  if (!reply) return true
  if (docRevision > (reply.revision ?? 1)) return false
  return !!r.closed || !(hasContent(c) && later(c.at, r.at))
}

/**
 * Closed by the agent and not reopened by the reviewer since. The page's `isClosed` (page/questions.ts) is
 * the same rule.
 */
export function isClosed(q: Question, c: Choice | undefined, docRevision: number): boolean {
  return q.status === 'closed' && !(c?.reopened?.closed && reopenHolds(c, docRevision))
}

/**
 * An answer given to an earlier wording of the question, and not kept since. Only an answer can be
 * out of date: a pick, or a text question's words. An ask, or a note with no option chosen, leaves the
 * question open instead. The page's `isOutOfDate` (page/questions.ts) is the same rule.
 */
export function isOutOfDate(q: Question, c: Choice | undefined, docRevision: number): boolean {
  if (!c || c.ask || isClosed(q, c, docRevision)) return false
  const answer = c.selected.length > 0 || (q.kind === 'text' && !!c.note?.trim())
  return answer && !!c.hash && c.hash !== questionHash(q)
}

/**
 * Settled: closed by the agent, or answered rather than asked: a choice question by a pick, a
 * text question by its words. A note with nothing picked leaves a choice question open, and an
 * out-of-date answer does not count. The page's `isAnswered` (page/questions.ts) is the same rule.
 */
export function isAnswered(q: Question, c: Choice | undefined, docRevision: number): boolean {
  if (isClosed(q, c, docRevision)) return true
  if (!c || c.ask || isOutOfDate(q, c, docRevision)) return false
  return c.selected.length > 0 || (q.kind === 'text' && !!c.note?.trim())
}

/** A kept answer carries the question's current hash; any other hash is not a keep. */
const keeps = (q: Question | undefined, hash: string) => !!q && hash === questionHash(q)

const recent = (at: string, revision: number | undefined, docRevision: number, now: Date) =>
  now.getTime() - Date.parse(at) < COALESCE_MS && (revision ?? 1) === docRevision

/**
 * What the server stores when the page saves: the page's answers, with each changed answer
 * stamped with the question's hash and the document's revision (the page's own stamp when it sent
 * one), and the answer it replaced kept in history. What the agent wrote survives: its replies stay
 * in their threads, its read mark never moves back, and a verdict the agent cleared with `--new-round`
 * stays cleared. A reviewer's reopen is dropped once the agent settles it (`reopenHolds`). Marks
 * of replies the reviewer has seen are only ever added.
 *
 * The server stamps the times, with `now`: a new or changed answer, comment, note, reply,
 * reopen, send or verdict gets `now`, and one the page did not change keeps its stored time. The
 * page's clock is never compared with the agent's.
 */
export function recordAnswers(
  prev: Answers,
  next: Answers,
  questions: Question[],
  docRevision: number,
  now = new Date(),
): Answers {
  const stamp = now.toISOString()
  const byId = new Map(questions.map((q) => [q.id, q]))
  // No prototype, so an id of `__proto__` is stored as a key like any other.
  const choices: Record<string, Choice> = Object.create(null)
  for (const [qid, n] of Object.entries(next.choices ?? {})) {
    const p = entry(prev.choices, qid)
    const history: PastChoice[] = [...(p?.history ?? n.history ?? [])]
    const changed = content(p) !== content(n)
    // A reopen the page made is one the stored answer does not have.
    const reopening = !!n.reopened && n.reopened.at !== p?.reopened?.at
    const c: Choice = { ...n, at: changed || !p ? stamp : p.at }
    // A send the page marked is stamped now; one it carried over keeps the stored time.
    if (n.sent) c.sent = n.sent === p?.sent ? p.sent : stamp
    // The server stamps the revision: a tab behind the document would stamp an older one.
    const reopen = reopening ? { ...n.reopened!, at: stamp, revision: docRevision } : p?.reopened
    if (reopen) c.reopened = reopen
    else delete c.reopened
    if (changed) {
      if (p && hasContent(p) && reopening) c.reopened = { ...c.reopened!, cleared: p.at }
      // Another tab's answer is kept however recent: two tabs answering one question is last
      // writer wins, and the earlier answer stays in history.
      const otherTab = p?.tab !== n.tab
      if (
        p &&
        hasContent(p) &&
        (reopening || otherTab || !recent(p.at, p.revision, docRevision, now))
      )
        history.push({
          selected: p.selected,
          note: p.note,
          ask: p.ask,
          at: p.at,
          revision: p.revision,
        })
      // The page stamps the version the reviewer answered; an answer it sends after the document
      // was rewritten (one typed while offline) keeps that stamp and shows as out of date.
      const q = byId.get(qid)
      if (q) c.hash = n.hash ?? questionHash(q)
      c.revision = n.revision ?? docRevision
    } else if (n.hash && p?.hash && n.hash !== p.hash && keeps(byId.get(qid), n.hash)) {
      // The same answer under the current hash: the reviewer kept an out-of-date answer. It is
      // stamped now, so the agent sees it as new.
      c.at = stamp
      c.revision = n.revision ?? docRevision
    } else {
      if (p?.hash) c.hash = p.hash
      if (p?.revision !== undefined) c.revision = p.revision
    }
    if (history.length) c.history = history
    else delete c.history
    // A sent ask answered by a pick: the page moves the ask into the thread with the ask's send
    // time. It is not a new message, so it keeps that time and goes first, before the replies it
    // got. A reply with the same words was sent later, so it does not match. An ask sent again as a
    // reply is in the thread already, with the ask's send time, so the moved copy is dropped.
    const have = new Set((p?.replies ?? []).map((m) => m.id))
    const moved =
      p?.ask && p.sent && !n.ask
        ? n.replies?.find(
            (m) =>
              m.from === 'reviewer' && m.text === p.ask && m.sent === p.sent && !have.has(m.id),
          )
        : undefined
    const resent =
      !!moved && (p!.replies ?? []).some((m) => m.from === 'reviewer' && m.sent === p!.sent)
    const stored =
      moved && !resent
        ? [{ ...moved, at: p!.sent!, sent: p!.sent! }, ...(p!.replies ?? [])]
        : p?.replies
    const replies = mergeThread(
      stored,
      resent ? n.replies!.filter((m) => m !== moved) : n.replies,
      stamp,
    )
    if (replies) c.replies = replies
    else delete c.replies
    keepAcks(c, p, n, stamp)
    if (!reopenHolds(c, docRevision)) delete c.reopened
    choices[qid] = c
  }
  const prevComments = new Map((prev.comments ?? []).map((c) => [c.id, c]))
  const comments = (next.comments ?? []).map((n) => {
    const p = prevComments.get(n.id)
    const c = { ...n, at: p ? p.at : stamp }
    // A comment is sent once; the first send's time stays.
    const sent = n.sent ? (p?.sent ?? stamp) : p?.sent
    if (sent) c.sent = sent
    const replies = mergeThread(p?.replies, n.replies, stamp)
    if (replies) c.replies = replies
    else delete c.replies
    keepAcks(c, p, n, stamp)
    return c
  })
  const out: Answers = { ...next, updated: stamp, comments, choices }
  if (next.finished) out.finished = next.finished === prev.finished ? prev.finished : stamp
  const read = latest(prev.agentReadAt, next.agentReadAt)
  if (read) out.agentReadAt = read
  if (prev.seen || next.seen) out.seen = { ...prev.seen, ...next.seen }
  const seenReplies = mergeSeenReplies(prev.seenReplies, next.seenReplies, stamp)
  if (seenReplies) out.seenReplies = seenReplies
  else delete out.seenReplies
  const roundStarted = latest(prev.roundStartedAt, next.roundStartedAt)
  if (roundStarted) {
    out.roundStartedAt = roundStarted
    // Last writer wins between a finish and the agent's new round. A verdict this save gives is
    // stamped now, after any new round, so it stands, even from a tab that had not re-read it.
    // Only a verdict stamped at or before the new round, one this save carried over, is cleared.
    if (out.verdict !== 'reviewing' && (!out.finished || out.finished <= roundStarted)) {
      out.verdict = 'reviewing'
      delete out.finished
      delete out.summary
      delete out.blocking
    }
  }
  return out
}

/**
 * The seen marks of a thread `c` the page saved (`n`) over the stored one (`p`). The page owns the
 * reviewer's mark. A mark the page carried unchanged keeps the stored time, even a voided one, so a
 * stale page cannot revive it. A mark the page set while the stored one still stands keeps the
 * stored time; one set when none stands keeps the page's time, which is when the reviewer made it, but never a time after now. A mark the page cleared is
 * gone. The agent's mark is the agent's: the page cannot set or clear it.
 */
function keepAcks(
  c: { reviewerAck?: string; agentAck?: string; replies?: Message[] },
  p: { reviewerAck?: string; agentAck?: string; replies?: Message[] } | undefined,
  n: { reviewerAck?: string },
  stamp: string,
): void {
  if (!n.reviewerAck) delete c.reviewerAck
  else if (p?.reviewerAck && (n.reviewerAck === p.reviewerAck || acked(p, 'reviewer')))
    c.reviewerAck = p.reviewerAck
  else c.reviewerAck = n.reviewerAck < stamp ? n.reviewerAck : stamp
  if (p?.agentAck) c.agentAck = p.agentAck
  else delete c.agentAck
}

const latest = (...xs: (string | undefined)[]) =>
  xs
    .filter((x): x is string => !!x)
    .sort()
    .pop()

/**
 * The replies the reviewer has seen: every stored mark, then each mark the page added, stamped now.
 * A mark is never dropped, so a tab that had not yet read another tab's marks cannot undo them.
 */
function mergeSeenReplies(
  prev: Record<string, string> | undefined,
  next: Record<string, string> | undefined,
  stamp: string,
): Record<string, string> | undefined {
  // No prototype, so a message id of `__proto__` is stored as a key like any other.
  const out: Record<string, string> = Object.create(null)
  for (const [id, at] of Object.entries(prev ?? {})) out[id] = at
  for (const id of Object.keys(next ?? {})) if (!Object.hasOwn(out, id)) out[id] = stamp
  return Object.keys(out).length ? out : undefined
}

/**
 * A thread as stored, then the reviewer messages the page added: those whose id the stored thread
 * lacks, stamped now. A save sent twice adds nothing the second time. The page cannot write agent
 * messages, and one it dropped stays. Array order is the order received; nothing is sorted by time.
 */
function mergeThread(
  prev: Message[] | undefined,
  next: Message[] | undefined,
  stamp: string,
): Message[] | undefined {
  const stored = prev ?? []
  const have = new Set(stored.map((m) => m.id))
  const added = (next ?? [])
    .filter((m) => m.from === 'reviewer' && !have.has(m.id))
    .map((m) => ({ ...m, at: stamp, ...(m.sent ? { sent: stamp } : {}) }))
  const out = [...stored, ...added]
  return out.length ? out : undefined
}

/**
 * - `open`: no answer yet. `asked`: the reviewer asked back instead of choosing.
 * - `answered`: answered, and the reviewer has seen the current question.
 * - `out-of-date`: answered to an earlier wording; it does not count as answered.
 * - `changed`: edited since the reviewer last answered it or looked at it.
 * - `closed`: settled by the agent and not reopened by the reviewer.
 */
export type QuestionStatus = 'open' | 'asked' | 'answered' | 'out-of-date' | 'changed' | 'closed'

export interface QuestionState {
  status: QuestionStatus
  /** The question's priority; `normal` when it sets none. */
  priority: QuestionPriority
  /** Answered after the agent last ran `answers --mark-read`. */
  newSinceRead: boolean
  /** The answer was given to an earlier wording of the question and not kept since. */
  outOfDate: boolean
  earlierAnswers: number
  /** When the reviewer reopened it, while the reopen holds. */
  reopened?: string | undefined
}

/** The latest of the answer's edit (sent or not), its send, and its reviewer messages in the thread. */
const lastTouched = (c: Choice): string | undefined => {
  let out: string | undefined = c.at
  for (const x of [c.sent, lastSend(c)]) if (later(x, out)) out = x
  return out
}

export function questionState(q: Question, a: Answers, docRevision: number): QuestionState {
  const c = entry(a.choices, q.id)
  const hash = questionHash(q)
  const seen = entry(a.seen, q.id)
  // Out of date before changed: an agent reading the JSON learns the answer needs a new look even
  // while the reviewer has not opened the edited question.
  const status: QuestionStatus = isClosed(q, c, docRevision)
    ? 'closed'
    : isOutOfDate(q, c, docRevision)
      ? 'out-of-date'
      : seen && seen !== hash
        ? 'changed'
        : c?.ask
          ? 'asked'
          : hasContent(c)
            ? 'answered'
            : 'open'
  return {
    status,
    priority: q.priority ?? 'normal',
    newSinceRead: hasContent(c) && (!a.agentReadAt || later(lastTouched(c!), a.agentReadAt)),
    outOfDate: isOutOfDate(q, c, docRevision),
    earlierAnswers: c?.history?.length ?? 0,
    reopened: reopenHolds(c, docRevision) ? c!.reopened!.at : undefined,
  }
}
