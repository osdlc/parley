/**
 * The agent's writes to the answers file: a reply into a thread, a seen mark on a thread, a new
 * round, a read mark. `answers --reply`, `--ack`, `--new-round` and `--mark-read` send one to the running server
 * (`POST /a/<id>`), which applies it under its own write path; with no server running they apply
 * it to the file under the lock (`answers-file.ts`).
 */
import { randomUUID } from 'node:crypto'

import { replyThread } from './answers.ts'
import { acked } from './ack.ts'
import type { Answers, Message, Who } from './doc.ts'
import { loadIdentity } from './identity.ts'
import {
  answersPath,
  checkAnswersShape,
  runningServer,
  SERVER_LOCK_MS,
  updateAnswersFile,
  type ServerInfo,
} from './answers-file.ts'
import { storeOn } from './store.ts'

export type AgentChange =
  | {
      op: 'reply'
      /** The comment or question id. */
      to: string
      /**
       * The reply's message id. Sent again with the same id and text, it adds no second reply;
       * with other text it is refused. The server makes one when it is missing.
       */
      id?: string | undefined
      text: string
      action?: Message['action'] | undefined
      model?: string | undefined
      harness?: string | undefined
    }
  /** Mark a comment or question thread seen without a reply, or take the mark back (`undo`). */
  | { op: 'ack'; to: string; undo?: boolean | undefined }
  | { op: 'new-round' }
  /** `at`: when the agent began reading; answers saved after it stay new. */
  | { op: 'mark-read'; at: string }

const ACTIONS = ['answered', 'revised', 'declined']
/** A message id as the CLI (a UUID or `--id`) and the page (hex) make it. */
const MESSAGE_ID = /^[A-Za-z0-9_-]{1,64}$/
export const isMessageId = (v: unknown): v is string => typeof v === 'string' && MESSAGE_ID.test(v)
const optStr = (v: unknown) => v === undefined || typeof v === 'string'

/** What is wrong with `body` as an agent change, or undefined when nothing is. */
export function agentChangeProblem(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return 'must be an object'
  const b = body as Record<string, unknown>
  if (b.op === 'new-round') return undefined
  if (b.op === 'mark-read')
    return typeof b.at === 'string' && !Number.isNaN(Date.parse(b.at))
      ? undefined
      : '"at" must be a time'
  if (b.op === 'ack')
    return typeof b.to !== 'string'
      ? 'an ack needs "to"'
      : b.undo !== undefined && typeof b.undo !== 'boolean'
        ? '"undo" must be true or false'
        : undefined
  if (b.op !== 'reply') return '"op" must be reply, ack, new-round or mark-read'
  if (typeof b.to !== 'string' || typeof b.text !== 'string') return 'a reply needs "to" and "text"'
  if (b.id !== undefined && !isMessageId(b.id))
    return '"id" must be 1 to 64 letters, digits, "-" or "_"'
  if (b.action !== undefined && !ACTIONS.includes(b.action as string))
    return `"action" must be one of ${ACTIONS.join(', ')}`
  if (!optStr(b.model) || !optStr(b.harness)) return '"model" and "harness" must be strings'
  return undefined
}

/**
 * What {@link applyAgentChange} did. `kept`: nothing to change; the thread already holds this
 * reply (same id, from the agent, same text), or a new round found no verdict to clear. `differs`: an
 * agent reply with its id has other text. `taken`: another message (a reviewer's) has its id.
 */
export type Applied = 'changed' | 'kept' | 'missing' | 'differs' | 'taken'

/**
 * Apply `change` to `a`, stamped `now`. `revision` is the document's, recorded on a reply.
 * `missing` when a reply names no comment or question.
 *
 * @throws BrokenAnswersError when `a` fails `checkAnswersShape`. A new round and a read mark touch
 * only top-level fields, so they skip its thread checks: a broken reply does not stop them.
 */
export function applyAgentChange(
  a: Answers,
  change: AgentChange,
  revision: number,
  now: string,
  /** The person the agent works for; its reply is stamped as theirs, from their agent. */
  owner?: { id: string; name: string },
): Applied {
  checkAnswersShape(a, change.op === 'reply')
  if (change.op === 'ack') {
    a.comments ??= []
    a.choices ??= {}
    const t = replyThread(a, change.to) as Parameters<typeof acked>[0] | undefined
    if (!t) return 'missing'
    if (change.undo) {
      if (!t.agentAck) return 'kept'
      delete t.agentAck
    } else {
      // A mark the reviewer has not written past stands; marking again would only move its time.
      if (acked(t, 'agent')) return 'kept'
      t.agentAck = now
    }
    a.updated = now
    return 'changed'
  }
  if (change.op === 'new-round') {
    // The stamp moves only when a verdict is cleared. A second new round with no verdict changes
    // nothing.
    if (a.verdict === 'reviewing' && !a.finished) return 'kept'
    a.verdict = 'reviewing'
    delete a.finished
    delete a.summary
    delete a.blocking
    a.updated = a.roundStartedAt = now
    return 'changed'
  }
  if (change.op === 'mark-read') {
    // Two overlapping runs can land out of order; the mark never moves back.
    if (!a.agentReadAt || change.at > a.agentReadAt) a.agentReadAt = change.at
    return 'changed'
  }
  a.comments ??= []
  a.choices ??= {}
  const thread = replyThread(a, change.to)
  if (!thread) return 'missing'
  const same = change.id ? thread.replies?.find((m) => m.id === change.id) : undefined
  if (same) return same.from !== 'agent' ? 'taken' : same.text === change.text ? 'kept' : 'differs'
  const { model, harness } = change
  const reply: Message = {
    id: change.id || randomUUID(),
    from: 'agent',
    text: change.text,
    at: now,
    revision,
    action: change.action,
    by: model || harness ? { model, harness } : undefined,
    who: owner ? ({ id: owner.id, name: owner.name, agent: true } satisfies Who) : undefined,
  }
  ;(thread.replies ??= []).push(reply)
  // Replying means the thread was read; the mark has nothing left to say.
  delete (thread as { agentAck?: string }).agentAck
  a.updated = now
  return 'changed'
}

/**
 * `changed` is false when there was nothing to change (the reply was there, or no verdict to clear).
 * It is undefined when a server applied the change but did not say whether it changed the file.
 */
export type SendResult =
  { ok: true; changed: boolean | undefined } | { ok: false; missing: boolean; message: string }

/** The server's answer to a POST names whether it changed the file. */
export const CHANGED_HEADER = 'parley-changed'

/**
 * How long the CLI waits for the server to apply its change, retries included. The server's own
 * lock wait is far shorter.
 */
export const SERVER_ANSWER_MS = 5000
/** The pause before the CLI sends a change the server refused with 503 again. */
const RETRY_MS = 250
/** Each POST may take this long, so the server's 503 after its own lock wait arrives in time. */
const POST_MS = SERVER_LOCK_MS + 1000
/** A retry is sent only with this much time left after its pause, so it ends inside the budget. */
const RETRY_LEFT_MS = RETRY_MS + SERVER_LOCK_MS + 250

/**
 * Apply `change` to the answers of `id` in `dir`: through the server when one runs for the folder,
 * else to the file under the lock. A reply the caller gave no id gets one here, once, so every path
 * that applies it adds it at most once. A server that refuses the connection is treated as none. A
 * server that takes the connection but does not answer is an error, not a fallback: it may still
 * apply the change. A 503 means the server could not take the lock and applied nothing, so the
 * change is sent again while `timeoutMs` leaves room for an answer.
 */
export async function sendAgentChange(
  dir: string,
  id: string,
  change: AgentChange,
  revision: () => number,
  timeoutMs = SERVER_ANSWER_MS,
): Promise<SendResult> {
  if (change.op === 'reply' && !change.id) change = { ...change, id: randomUUID() }
  // With the memory store on there is no local server to send to: the change goes to the store.
  const server = storeOn() ? undefined : runningServer(dir)
  // One id for every send of this change, so a resend after a lost answer is stored once.
  const cid = randomUUID()
  const start = Date.now()
  const end = start + timeoutMs
  const wait = () => Math.max(end - Date.now(), POST_MS)
  let waited = wait()
  let r = server ? await post(server, id, change, waited, cid) : undefined
  while (r instanceof Response && r.status === 503 && end - Date.now() > RETRY_LEFT_MS) {
    await new Promise((done) => setTimeout(done, RETRY_MS))
    r = await post(server!, id, change, (waited = wait()), cid)
  }
  if (r === 'timeout')
    return {
      ok: false,
      missing: false,
      message: `the server (pid ${server!.pid}, port ${server!.port}) did not answer in ${secs(waited)} s; the change may still land, so read the answers before sending it again${change.op === 'reply' ? ` (resend the same text with --id ${change.id} and it is stored once)` : ''}`,
    }
  if (r) {
    if (r.ok) return { ok: true, changed: changedBy(r) }
    const body = (await r.text().catch(() => '')).trim() || `the server answered ${r.status}`
    const message =
      r.status === 503
        ? `the server could not take the lock in ${secs(Date.now() - start)} s of tries, so the change was not applied: ${body}`
        : body
    return { ok: false, missing: r.status === 404, message }
  }
  let applied = 'missing' as Applied
  updateAnswersFile(
    answersPath(dir, id),
    id,
    (a) =>
      (applied = applyAgentChange(
        a,
        change,
        revision(),
        new Date().toISOString(),
        change.op === 'reply' ? loadIdentity(dir) : undefined,
      )) === 'changed',
  )
  if (applied === 'changed' || applied === 'kept')
    return { ok: true, changed: applied === 'changed' }
  const to = (change as { to: string }).to
  return applied === 'missing'
    ? { ok: false, missing: true, message: `no comment or question with id "${to}"` }
    : { ok: false, missing: false, message: takenMessage((change as { id?: string }).id, applied) }
}

/** What the server said about the change: only 'true' and 'false' count. */
const changedBy = (r: Response) => {
  const v = r.headers.get(CHANGED_HEADER)
  return v === 'true' ? true : v === 'false' ? false : undefined
}

/** Why a reply whose id another message in its thread holds was refused. */
export const takenMessage = (id: string | undefined, why: 'differs' | 'taken') =>
  why === 'differs'
    ? `id "${id}" already holds a different agent reply in this thread`
    : `id "${id}" already holds another message in this thread`

/** Milliseconds as seconds to one decimal, with no `.0` on a whole number: `5`, `5.4`. */
const secs = (ms: number) => String(Math.round(ms / 100) / 10)

async function post(
  s: ServerInfo,
  id: string,
  change: AgentChange,
  timeoutMs: number,
  cid: string,
): Promise<Response | 'timeout' | undefined> {
  const host = s.host.includes(':') ? `[${s.host}]` : s.host
  const query = s.token ? `?t=${encodeURIComponent(s.token)}` : ''
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    const r = await fetch(`http://${host}:${s.port}/a/${id}${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'parley-cid': cid },
      body: JSON.stringify(change),
      signal,
    })
    // The body can stall too; read it under the same deadline.
    return new Response(await r.text(), { status: r.status, headers: r.headers })
  } catch {
    // Refused or reset: no server took it. Timed out: one may still apply it.
    return signal.aborted ? 'timeout' : undefined
  }
}
