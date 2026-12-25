/**
 * Reading the answers file the way the agent does: what the reviewer sent and is waiting on, a
 * digest of the whole review, and the agent's reply into a thread. Pure; the `answers` command
 * does the file and process work.
 */
import type { ParleyDoc } from './compose.ts'
import { acked, agentReplied, later, onWholeDoc } from './ack.ts'
import { entry, isVerdict, priorityWord } from './doc.ts'
import type { Answers, Choice, Message, PastChoice, Question, Who } from './doc.ts'
import { whoLabel } from './who.ts'
import { isAnswered, isClosed, isOutOfDate, questionState, reopenHolds } from './lifecycle.ts'
import type { FragmentBox } from './regions.ts'
import { boxText, fragmentBox } from './regions.ts'

/**
 * Every question in the document, wherever it is placed: the document's own and each question
 * block's. Anything that is not an object is skipped, so a document that fails `check` still reads.
 */
export function allQuestions(doc: Pick<ParleyDoc, 'questions' | 'blocks'> | undefined): Question[] {
  const objects = <T>(v: unknown): T[] =>
    (Array.isArray(v) ? v : []).filter((x) => !!x && typeof x === 'object' && !Array.isArray(x))
  if (!doc) return []
  return [
    ...objects<Question>(doc.questions),
    ...objects<ParleyDoc['blocks'][number]>(doc.blocks).flatMap((b) =>
      b.type === 'question' ? objects<Question>(b.questions) : [],
    ),
  ]
}

/** A sent thread as the digest lists it. */
export interface PendingThread {
  kind: 'comment' | 'ask' | 'note' | 'reopen' | 'verdict'
  id: string
  /** The item it is on; for the verdict, the verdict. */
  item: string
  /** The latest reviewer message: the root, or the last reply. */
  text: string
  /** Every reviewer message since the agent last wrote, oldest first, when there is more than one. */
  messages?: string[] | undefined
  /** The names of who wrote those messages, or the latest one, when the server recorded them (lib/who.ts). */
  by?: string[] | undefined
  quote?: string | undefined
  /** A box the reviewer drew: fractions of the image, and the image (its item, or its src). */
  region?: (FragmentBox & { image: string }) | undefined
  /** The PNG of the marked region, from the document folder (`x/crops/<doc>/<comment>.png`). */
  crop?: string | undefined
  /** When the latest reviewer message went to the agent. */
  sent?: string | undefined
  replied: boolean
  /** The agent marked the thread seen without replying; it no longer waits. */
  seen?: boolean | undefined
  /** The agent's last message, which the reviewer's messages answer. */
  replyTo?: string | undefined
  /** A comment on the whole document: the page's conversation about it, one running thread. */
  whole?: true | undefined
  /** On the verdict: the blocking questions it was given with no current answer, as stored in `Answers.blocking`. */
  blocking?: string[] | undefined
}

/**
 * The blocking questions with no current answer now: open, asked back or out of date. Computed from
 * the current state, for the live digest line and `blockingOpen`. The verdict's own list is stored
 * (`Answers.blocking`), not computed here.
 */
export const openBlocking = (a: Answers, qs: Question[], revision: number): string[] =>
  qs
    .filter((q) => q.priority === 'blocking' && !isAnswered(q, entry(a.choices, q.id), revision))
    .map((q) => q.id)

/**
 * The thread's state: what the reviewer last said and sent, every reviewer message since the
 * agent last wrote, the agent's last message, and whether the agent has answered.
 */
export function latest(
  root: { text: string; sent?: string | undefined; who?: Who | undefined },
  replies: Message[] = [],
) {
  const mine = [...replies].reverse().find((m) => m.from === 'reviewer')
  let at = replies.length - 1
  while (at >= 0 && replies[at]!.from !== 'agent') at--
  const since = replies
    .slice(at + 1)
    .filter((m) => m.from === 'reviewer')
    .map((m) => ({ text: m.text, sent: m.sent ?? m.at, who: m.who }))
  // A choice note edited and sent again has a newer root send than the agent's last message, and
  // maybe than every reviewer message in its thread: the root then is the latest message.
  const rootAfterAgent = at >= 0 && later(root.sent, replies[at]!.at)
  const rootNewer = rootAfterAgent && (!mine || later(root.sent, mine.sent ?? mine.at))
  // The page's re-send also pushes the note as a reviewer reply stamped with the same time: that
  // reply is the note, so the root is not listed again. Otherwise the root sits by its send time.
  const sameTime = (x: string | undefined) =>
    !!x && !!root.sent && Date.parse(x) === Date.parse(root.sent)
  const thread = [...since]
  if (rootAfterAgent && !since.some((m) => sameTime(m.sent))) {
    const next = thread.findIndex((m) => later(m.sent, root.sent))
    thread.splice(next < 0 ? thread.length : next, 0, {
      text: root.text,
      sent: root.sent!,
      who: root.who,
    })
  }
  const listed = at < 0 ? [root, ...since] : thread
  const messages = listed.map((m) => m.text)
  const last = rootNewer ? root : (mine ?? root)
  const by = [
    ...new Set(
      (messages.length > 1 ? listed : [last]).map((m) => whoLabel(m.who, '')).filter(Boolean),
    ),
  ]
  return {
    text: rootNewer ? root.text : (mine?.text ?? root.text),
    sent: rootNewer ? root.sent : (mine?.sent ?? root.sent),
    replied: agentReplied({ sent: root.sent, replies }),
    replyTo: at < 0 ? undefined : replies[at]!.text,
    ...(messages.length > 1 ? { messages } : {}),
    ...(by.length ? { by } : {}),
  }
}

/** A thread's state with the agent's seen mark: a marked thread no longer waits for a reply. */
function withSeen<T extends { replied: boolean }>(
  state: T,
  thread: Parameters<typeof acked>[0],
): T & { seen?: boolean } {
  return acked(thread, 'agent') ? { ...state, replied: true, seen: true } : state
}

/**
 * Everything the reviewer has sent, oldest first, with whether the agent has answered it.
 * `docRevision` is the document's; past the revision of the agent's reply to a reopen, it settles
 * the reopen (`reopenHolds`).
 */
export function sentItems(a: Answers, questions: Question[], docRevision: number): PendingThread[] {
  const qs = new Map(questions.map((q) => [q.id, q]))
  const out: PendingThread[] = []
  for (const c of a.comments) {
    if (!c.sent) continue
    const sel = c.selector
    const box = sel?.type === 'FragmentSelector' ? fragmentBox(sel.value) : undefined
    out.push({
      kind: 'comment',
      id: c.id,
      item: c.node,
      // A box the page could not have written is shown as it is stored.
      quote:
        sel?.type === 'TextQuoteSelector'
          ? sel.exact
          : sel && !box
            ? `region ${sel.value}`
            : undefined,
      ...(box && sel?.type === 'FragmentSelector'
        ? { region: { ...box, image: sel.src || c.node.replace(/^f:/, '') } }
        : {}),
      crop: c.crop,
      ...(onWholeDoc(c, a.doc) ? { whole: true as const } : {}),
      ...withSeen(latest(c, c.replies), c),
    })
  }
  for (const [qid, ch] of Object.entries(a.choices)) {
    const q = qs.get(qid)
    // A note beside a chosen option is sent like an ask, and reads with the option it explains. A
    // free-text answer is an answer, not a message: it goes with the verdict.
    if (!ch.sent || !(ch.ask || (ch.note && q?.kind !== 'text'))) continue
    const picked = ch.selected
      .map((s) => q?.options?.find((o) => o.id === s)?.title ?? s)
      .join(', ')
    const text = ch.ask ?? `chose ${picked || '(nothing)'} · ${ch.note}`
    out.push({
      kind: ch.ask ? 'ask' : 'note',
      id: qid,
      item: qid,
      quote: q?.prompt,
      ...withSeen(latest({ text, sent: ch.sent, who: ch.who }, ch.replies), ch),
    })
  }
  // A reopen is sent as it is made, and stays pending until the agent replies into the question.
  for (const [qid, ch] of Object.entries(a.choices)) {
    const r = ch.reopened
    if (!r) continue
    const q = qs.get(qid)
    // The thread from the reopen on: a reviewer reply re-arms it like an ask's.
    const since = latest(
      { text: reopenText(ch, q), sent: r.at },
      (ch.replies ?? []).filter((m) => later(m.at, r.at)),
    )
    out.push({
      kind: 'reopen',
      id: qid,
      item: qid,
      quote: q?.prompt,
      ...since,
      replied: since.replied || !reopenHolds(ch, docRevision),
    })
  }
  // The verdict is a send too: the reviewer finished the round. It stays pending until the agent
  // acts, which clears it with --new-round (a revision) or ends the review (approved).
  if (a.finished && a.verdict !== 'reviewing') {
    const blocking = a.blocking ?? []
    out.push({
      kind: 'verdict',
      id: 'verdict',
      item: a.verdict,
      text: a.summary ?? '(no summary)',
      sent: a.finished,
      replied: false,
      ...(blocking.length ? { blocking } : {}),
    })
  }
  return out.sort((x, y) => (x.sent ?? '').localeCompare(y.sent ?? ''))
}

/** What a reopen undid: the closed question's resolution and the answer it cleared. */
function reopenText(ch: Choice, q: Question | undefined): string {
  const r = ch.reopened!
  const was = r.cleared ? ch.history?.find((h) => h.at === r.cleared) : undefined
  const parts = ['the reviewer reopened this question']
  if (r.closed) parts.push(`it was closed${r.resolution ? `: ${r.resolution}` : ''}`)
  if (was) parts.push(`the answer it cleared: ${pastText(was, q)}`)
  return parts.join('; ')
}

function pastText(h: PastChoice, q: Question | undefined): string {
  const picked = h.selected.map((s) => q?.options?.find((o) => o.id === s)?.title ?? s).join(', ')
  return [picked, h.ask ? `asked: ${h.ask}` : h.note].filter(Boolean).join(' · ') || '(empty)'
}

/** What a sent item is on, as a next-step hint names it. */
export const itemName = (i: PendingThread): string => (i.whole ? 'the whole document' : i.item)

/** One sent item as the agent reads it: where it is, what it quotes, and what the reviewer said. */
export function itemLine(
  i: PendingThread,
  pad = '',
  cropFile: (crop: string) => string = (c) => c,
): string {
  if (i.kind === 'verdict')
    return `${pad}[verdict] ${i.item} at ${i.sent}\n${pad}  ${i.text}${i.blocking ? `\n${pad}  finished with blocking questions unanswered: ${i.blocking.join(', ')}` : ''}`
  const head = `${pad}[${i.kind}] ${i.id} on ${i.item}${i.whole ? ' (the whole document)' : ''}${i.quote ? ` “${i.quote.slice(0, 80)}”` : ''}${i.by ? ` from ${i.by.join(', ')}` : ''}`
  const region = i.region ? `${pad}  region ${boxText(i.region)} on image ${i.region.image}\n` : ''
  const crop = i.crop ? `${pad}  crop ${cropFile(i.crop)}\n` : ''
  const reply = i.replyTo ? `${pad}  reply to “${i.replyTo.slice(0, 80)}”\n` : ''
  const said = (i.messages ?? [i.text]).map((t) => `${pad}  ${t}`).join('\n')
  return `${head}\n${region}${crop}${reply}${said}`
}

/**
 * The review in brief: the verdict and the reviewer's finish summary, each question's state, what
 * is waiting for a reply, drafts. "new" marks what arrived after the agent last ran `--mark-read`.
 */
export function digest(
  id: string,
  a: Answers,
  qs: Question[],
  revision: number,
  cropFile?: (crop: string) => string,
): string {
  const lines: string[] = [
    `${id} (revision ${revision}): verdict ${a.verdict}${a.finished && a.verdict !== 'reviewing' ? ` (finished ${a.finished}${a.summary ? `: ${a.summary}` : ''})` : ''}, updated ${a.updated}${a.agentReadAt ? `, last read ${a.agentReadAt}` : ''}`,
  ]
  if (qs.length) {
    lines.push('questions:')
    for (const q of qs) {
      const ch = entry(a.choices, q.id)
      const st = questionState(q, a, revision)
      const flags = [
        st.status === 'changed' ? 'changed since the reviewer looked' : '',
        st.outOfDate ? 'answer out of date' : '',
        st.newSinceRead ? 'new' : '',
        st.earlierAnswers ? `${st.earlierAnswers} earlier` : '',
        st.reopened ? `reopened by the reviewer ${st.reopened}` : '',
      ].filter(Boolean)
      const tail = flags.length ? ` [${flags.join(', ')}]` : ''
      // An unchecked priority (any text from a hand edit) prints as it was written.
      const word =
        priorityWord(q.priority) ??
        (q.priority && q.priority !== 'normal' ? `${q.priority} priority` : '')
      const pri = word ? ` [${word}]` : ''
      if (isClosed(q, ch, revision)) {
        lines.push(
          `  ${q.id}${pri} · ${q.prompt}\n    closed${q.resolution ? `: ${q.resolution}` : ''}`,
        )
        continue
      }
      const picked = ch?.selected
        .map((s) => q.options?.find((o) => o.id === s)?.title ?? s)
        .join(', ')
      // A free-text answer is an answer, not a message: it goes with the verdict, so it has no send tail.
      const noteTail =
        !ch?.note || q.kind === 'text'
          ? ''
          : !ch.sent
            ? ' (note not sent)'
            : latest({ text: ch.note, sent: ch.sent }, ch.replies).replied
              ? ' (replied)'
              : ''
      const state = !ch
        ? 'open'
        : ch.ask
          ? `asked back${ch.sent ? '' : ' (not sent)'}${latest({ text: ch.ask, sent: ch.sent }, ch.replies).replied ? ', replied' : ''}: ${ch.ask}`
          : isOutOfDate(q, ch, revision)
            ? `out of date: ${[picked, q.kind === 'text' ? `"${ch.note}"` : ch.note].filter(Boolean).join(' · ')}`
            : q.kind === 'text' && ch.note
              ? `answered: "${ch.note}"`
              : ch.selected.length
                ? `answered: ${picked}${ch.note ? ` · ${ch.note}${noteTail}` : ''}`
                : ch.note
                  ? `open, note with no option chosen: ${ch.note}${noteTail}`
                  : 'open'
      lines.push(`  ${q.id}${pri} · ${q.prompt}\n    ${state}${tail}`)
    }
  }
  const blocking = openBlocking(a, qs, revision)
  if (blocking.length)
    lines.push(`blocking questions with no current answer: ${blocking.join(', ')}`)
  const pending = sentItems(a, qs, revision).filter((i) => !i.replied && i.kind !== 'verdict')
  lines.push(`waiting for a reply: ${pending.length}`)
  for (const i of pending) lines.push(itemLine(i, '  ', cropFile))
  const seen = sentItems(a, qs, revision).filter((i) => i.seen && i.kind !== 'verdict')
  if (seen.length) lines.push(`seen by you, no reply: ${seen.map((i) => i.id).join(', ')}`)
  const theirs = seenByReviewer(a)
  if (theirs.length) lines.push(`seen by the reviewer: ${theirs.join(', ')}`)
  const drafts = a.comments.filter((c) => !c.sent)
  if (drafts.length) lines.push(`unsent comments (still being written): ${drafts.length}`)
  return lines.join('\n')
}

/** The sends the agent has not answered: those with no reply and no seen mark. Not the verdict. */
export function pendingSends(a: Answers, qs: Question[], revision: number): PendingThread[] {
  return sentItems(a, qs, revision).filter((i) => !i.replied && i.kind !== 'verdict')
}

/**
 * How far a review is, the one rule the index and `status` share: the verdict (an unknown one
 * reads as `reviewing`, since a hand-written answers file may hold any) and how many of the
 * questions are answered.
 */
export function reviewProgress(a: Answers, qs: Question[], revision: number) {
  return {
    verdict: isVerdict(a.verdict) ? a.verdict : ('reviewing' as const),
    questions: qs.length,
    answered: qs.filter((q) => isAnswered(q, entry(a.choices, q.id), revision)).length,
  }
}

/** The ids of comment and question threads the reviewer has marked seen and not written past. */
export function seenByReviewer(a: Answers): string[] {
  return [...a.comments.map((c) => [c.id, c] as const), ...Object.entries(a.choices)]
    .filter(([, t]) => acked(t, 'reviewer'))
    .map(([id]) => id)
}

/** The comment or question answer with id `target`, whose thread a reply goes in. */
export function replyThread(a: Answers, target: string): { replies?: Message[] } | undefined {
  return a.comments.find((c) => c.id === target) ?? entry(a.choices, target)
}

/** Append the agent's message to a comment's or a question's thread. False when no such id. */
export function addReply(a: Answers, target: string, reply: Message): boolean {
  const t = replyThread(a, target)
  if (!t) return false
  ;(t.replies ??= []).push(reply)
  return true
}
