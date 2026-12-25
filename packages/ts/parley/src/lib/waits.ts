/**
 * Who a document waits on, read from its answers file: the agent when a send has no reply or the
 * reviewer asked for changes and no new round started; nobody when the review is approved; the
 * reviewer otherwise. `status` and the index both show it. The result holds the numbers as well
 * as the sentence, so a command picks its hints from the numbers and `--json` hands them on.
 */
import { unreadReply } from './ack.ts'
import { allQuestions, pendingSends, reviewProgress } from './answers.ts'
import { compose, type ParleyDoc } from './compose.ts'
import { entry, type Answers, type Message, type Question, type Verdict } from './doc.ts'
import { sectionOf } from './shell.ts'

export interface Waits {
  on: 'agent' | 'reviewer' | 'finished'
  verdict: Verdict
  /** Sends the agent has not answered. */
  unreplied: number
  answered: number
  /** Questions in the document. */
  questions: number
  /** Agent replies the reviewer has not seen, counted as the page counts them. */
  unread: number
  /** An agent's `answers --wait` or `--notify` runs for the document. */
  listening: boolean
  /** The state as one phrase. */
  detail: string
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function waitsOn(doc: ParleyDoc, read: Answers, listening: boolean): Waits {
  const a = wellFormed(read)
  const qs = allQuestions(doc)
  const { verdict, answered, questions } = reviewProgress(a, qs, doc.revision ?? 1)
  const unreplied = pendingSends(a, qs, doc.revision ?? 1).length
  const unread = unreadReplies(a, qs, shownNodes(doc))
  const base = { verdict, unreplied, answered, questions, unread, listening }
  if (verdict === 'approved')
    return {
      ...base,
      on: 'finished',
      detail: `approved${a.finished ? ` ${a.finished.slice(0, 10)}` : ''}`,
    }
  if (unreplied)
    return { ...base, on: 'agent', detail: `${plural(unreplied, 'send')} with no reply` }
  if (verdict === 'changes-requested')
    return { ...base, on: 'agent', detail: 'changes requested, no new round' }
  const progress = questions ? `${answered} of ${questions} answered` : 'no questions'
  return {
    ...base,
    on: 'reviewer',
    detail: `${progress} · ${listening ? 'agent listening' : 'no agent listening'}`,
  }
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x)

/**
 * The answers with what a hand-written file can get wrong left out: a missing list counts as
 * empty, and a comment, choice or reply that is not an object, or a thread that is not a list, is
 * skipped. The server refuses such a file on write (`checkAnswersShape`); reading it still works.
 */
function wellFormed(read: Answers): Answers {
  const thread = <T extends { replies?: Message[] | undefined }>(t: T): T => ({
    ...t,
    replies: Array.isArray(t.replies) ? t.replies.filter(isObject) : undefined,
  })
  const choices = Object.create(null) as Answers['choices']
  if (isObject(read.choices))
    for (const [id, c] of Object.entries(read.choices))
      if (isObject(c))
        choices[id] = { ...thread(c), selected: Array.isArray(c.selected) ? c.selected : [] }
  const comments = Array.isArray(read.comments) ? read.comments.filter(isObject).map(thread) : []
  return { ...read, comments, choices }
}

/**
 * The nodes whose comment threads the page shows, or undefined when the document does not
 * compose (no page shows it, so every thread counts). Composed only for a comment with a new
 * reply, so most documents skip it.
 */
function shownNodes(doc: ParleyDoc): (node: string) => boolean {
  let shown: Set<string> | null | undefined
  return (node) => {
    if (shown === undefined)
      try {
        shown = new Set(Object.keys(sectionOf(compose(doc))))
      } catch {
        shown = null
      }
    return !shown || shown.has(node)
  }
}

/**
 * Agent replies new to the reviewer: in comment threads the page shows (`shown`, every one when
 * not given) and in the threads of the document's questions.
 */
export function unreadReplies(
  a: Answers,
  qs: Question[],
  shown: (node: string) => boolean = () => true,
): number {
  const count = (t: Message[] | undefined) =>
    (t ?? []).filter((m) => unreadReply(m, t, a.seenReplies)).length
  let n = 0
  for (const c of a.comments) {
    const k = count(c.replies)
    if (k && shown(c.node)) n += k
  }
  for (const q of qs) n += count(entry(a.choices, q.id)?.replies)
  return n
}
