/**
 * parley answers — read what the reviewer said, wait for more, or reply.
 *
 *   parley answers <id> [dir]                 digest: verdict, questions, asks, comments
 *   parley answers <id> [dir] --output json   the same as JSON (--json is the same)
 *   parley answers <id> [dir] --wait          block until something is sent and unanswered, print it, exit 0
 *                                            (a send that arrived before the wait began counts too)
 *                             [--timeout <s>]   exit 10 if nothing arrives in time (1 to 2147483 seconds)
 *   parley answers <id> [dir] --notify <cmd>  keep running; each time something new is sent, run <cmd> (a shell line)
 *                             with the same lines on stdin and PARLEY_DOC / PARLEY_DIR in its environment.
 *                             For a harness that cannot wake its session when a background command exits:
 *                             point <cmd> at whatever delivers a message into that session.
 *   parley answers <id> [dir] --mark-read       print the digest, then mark everything in it read; later answers show as new (not with --wait or --notify)
 *   parley answers <id> [dir] --new-round       start a new round: verdict back to reviewing, answers kept;
 *                             with no verdict it changes nothing and says so
 *   parley answers <id> [dir] --ack <thread id>   mark a thread seen without a reply: it stops waiting, and the page shows "Seen by the agent";
 *                             a later reviewer reply voids the mark; --unack <thread id> takes it back
 *   parley answers <id> [dir] --reply <thread id> --text "…" [--action answered|revised|declined]
 *                             (a question id answers an ask, a note or a reopen on that question)
 *                             appends the agent's message to that thread; a reviewer reply re-arms --wait under the same id
 *                             [--model <model id>] [--harness <harness>]   who answered; harness is guessed from the environment
 *                             [--id <message id>]   the reply's id, to resend one that may have landed; stored once
 *
 * dir defaults to docs/parley. For a markdown file served by `parley serve <file.md>`, id is the one
 * `serve` prints (lib/md-doc.ts `mdDocId`), and dir the file's folder. A reply lands in the answers file; the open page shows it at once. --reply,
 * --new-round and --mark-read go through the server when one runs for dir, and otherwise write the
 * answers file under its lock file, so a page saving at the same moment never loses either change.
 *
 * Exit codes: 0 ok, 1 failed (no such document or thread), 2 usage, 10 `--wait --timeout` ran out.
 */
import { existsSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'
import { runShellAsync } from '@osdlc/command-seam'
import { current } from '@osdlc/detect-harness'

import { noteConfig, startFrom } from '../lib/extensions.ts'
import { shellArg, shortArg } from '../lib/cli-path.ts'
import { type PendingCheck, pendingChecks } from '../lib/checks.ts'
import { fail, type Hint, printHints, printJson } from '../lib/envelope.ts'
import { isMessageId, sendAgentChange } from '../lib/agent-change.ts'
import { BrokenAnswersError, checkAnswersShape } from '../lib/answers-file.ts'
import {
  allQuestions,
  digest,
  itemLine,
  itemName,
  openBlocking,
  pendingSends,
  type PendingThread,
  seenByReviewer,
  sentItems,
} from '../lib/answers.ts'
import type { ParleyDoc } from '../lib/compose.ts'
import type { Answers, Message } from '../lib/doc.ts'
import { DOC_ID, emptyAnswers } from '../lib/doc.ts'
import { questionState } from '../lib/lifecycle.ts'
import { mdDoc, mdFileFor } from '../lib/md-doc.ts'
import { startHeartbeat } from '../lib/listener.ts'
import { readText, storeOn, textExists } from '../lib/store.ts'
import { safeWatch, watchFolder } from '../lib/watch.ts'

/** The harness the agent runs in, from its environment: the library's id, with Claude Code kept as `claude-code`. */
function harnessOf(env: Record<string, string | undefined>): string | undefined {
  const found = current(env)?.harness
  return found === 'claude' ? 'claude-code' : found
}

/** `--wait --timeout` ran out with nothing sent. */
export const EXIT_TIMEOUT = 10
/** The longest `--timeout`, in seconds: a timer cannot wait longer than 2^31-1 ms. */
const MAX_TIMEOUT = 2147483

const cli = defineCli({
  name: 'parley answers',
  summary: "Read the reviewer's answers, wait for the next send, or reply into a thread.",
  flags: {
    output: { kind: 'enum', choices: ['text', 'json'], default: 'text', help: 'digest form' },
    json: { kind: 'boolean', help: 'same as --output json' },
    wait: { kind: 'boolean', help: 'block until something is sent and unanswered, print it, exit' },
    notify: {
      kind: 'string',
      valueName: 'cmd',
      help: 'keep running; run this shell line on every send, with the lines on stdin',
    },
    timeout: { kind: 'string', valueName: 's', help: 'give up after this many seconds (exit 10)' },
    newRound: {
      kind: 'boolean',
      help: 'start a new round: verdict back to reviewing, answers kept; with no verdict, nothing changes',
    },
    markRead: {
      kind: 'boolean',
      help: 'print the digest, then mark it read so later answers show as new',
    },
    ack: {
      kind: 'string',
      valueName: 'thread id',
      help: 'mark a thread seen without a reply (the reviewer sees it; it stops waiting)',
    },
    unack: { kind: 'string', valueName: 'thread id', help: 'take back a seen mark' },
    reply: { kind: 'string', valueName: 'thread id', help: 'the thread to reply to' },
    text: { kind: 'string', help: 'the reply' },
    action: {
      kind: 'enum',
      choices: ['answered', 'revised', 'declined'],
      help: 'what the agent did about it',
    },
    model: { kind: 'string', help: 'the model that answered' },
    harness: { kind: 'string', help: 'the harness it ran in (guessed when absent)' },
    id: {
      kind: 'string',
      help: "the reply's message id (made when absent); a reply resent with it is stored once",
    },
  },
  positionals: [
    { name: 'id', required: true, help: 'the document id' },
    { name: 'dir', help: 'folder of documents (default docs/parley)' },
  ],
})

/** The folder `answers` searches for the repo config from: the docs folder (lib/extensions.ts). */
const startOf = (positionals: string[], cwd: string) =>
  resolve(cwd, positionals[1] ?? 'docs/parley')
export const configStart = startFrom(cli, startOf)

/** Flags that mean something only with `--reply`. */
const REPLY_ONLY = ['text', 'id', 'action', 'model', 'harness'] as const

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = cli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') {
    return usage(ctx, argv.includes('--json'), parsed.message)
  }
  const { values, positionals } = parsed
  const json = values.json === true || values.output === 'json'
  const id = positionals[0]!
  if (!DOC_ID.test(id))
    return usage(ctx, json, `"${id}" is not a document id (lowercase letters, digits, -)`)
  if (values.timeout !== undefined) {
    const t = Number(values.timeout)
    if (values.timeout.trim() === '' || !(t >= 1 && t <= MAX_TIMEOUT))
      return usage(
        ctx,
        json,
        `--timeout must be 1 to ${MAX_TIMEOUT} seconds, not "${values.timeout}"`,
      )
  }
  if (values.reply === undefined) {
    const stray = REPLY_ONLY.filter((k) => values[k] !== undefined)
    if (stray.length) {
      const flags = stray.map((k) => `--${k}`)
      const list =
        flags.length > 1 ? `${flags.slice(0, -1).join(', ')} and ${flags.at(-1)}` : flags[0]
      return usage(ctx, json, `${list} only go${flags.length > 1 ? '' : 'es'} with --reply`)
    }
  }
  const dir = resolve(ctx.cwd, positionals[1] ?? 'docs/parley')
  if (storeOn() && (values.wait || values.notify))
    return fail(ctx, json, 'answers', {
      code: 'failed',
      message: '--wait and --notify watch files on disk; they do not work with PARLEY_STORE yet',
    })
  noteConfig(startOf(positionals, ctx.cwd), ctx.env, ctx.io.stderr, ctx.cwd)
  // The command a hint tells the agent to run: it names the folder unless that is the default.
  const answersCmd =
    dir === resolve(ctx.cwd, 'docs/parley')
      ? `parley answers ${id}`
      : `parley answers ${id} ${shellArg(positionals[1]!)}`
  const file = join(dir, `${id}.answers.json`)
  // A markdown file served in document mode has no `<id>.json`; its answers sit beside it all the same.
  const md = textExists(join(dir, `${id}.json`)) || storeOn() ? undefined : mdFileFor(dir, id)
  const docFile = md ?? join(dir, `${id}.json`)
  if (!textExists(docFile))
    return fail(
      ctx,
      json,
      'answers',
      { code: 'no-document', message: `no document ${id} in ${dir}` },
      [
        {
          run: `parley check ${shortArg(docFile, ctx.cwd)}`,
          why: 'is the id or the folder right?',
        },
      ],
    )
  const read = (): Answers =>
    textExists(file) ? (JSON.parse(readText(file)) as Answers) : emptyAnswers(id)
  const readDoc = (): ParleyDoc | undefined =>
    !textExists(docFile)
      ? undefined
      : md
        ? mdDoc(md, id, dir)
        : (JSON.parse(readText(docFile)) as ParleyDoc)
  const questions = () => allQuestions(readDoc())
  const revision = () => readDoc()?.revision ?? 1

  if (values.newRound) {
    const r = await sendAgentChange(dir, id, { op: 'new-round' }, revision)
    if (!r.ok) return fail(ctx, json, 'answers', { code: 'failed', message: r.message })
    const message =
      r.changed === undefined
        ? `sent new round for ${id}`
        : r.changed
          ? `new round ${id}`
          : `no verdict to clear: ${id} is still in its round; wait for the reviewer to finish`
    const next: Hint[] = [
      { run: `${answersCmd} --wait`, why: "listen for the reviewer's next send" },
    ]
    if (json)
      printJson(ctx, {
        command: 'answers',
        op: 'new-round',
        doc: id,
        changed: r.changed,
        message,
        next,
      })
    else {
      ctx.io.stdout(`${message}\n`)
      printHints(ctx, next)
    }
    return EXIT.ok
  }
  if (values.ack !== undefined || values.unack !== undefined) {
    if (values.ack !== undefined && values.unack !== undefined)
      return usage(ctx, json, '--ack and --unack cannot be used together')
    if (values.reply !== undefined)
      return usage(ctx, json, '--ack and --unack cannot be used with --reply')
    const to = (values.ack ?? values.unack)!
    const undo = values.unack !== undefined
    const r = await sendAgentChange(dir, id, { op: 'ack', to, undo }, revision)
    const next: Hint[] = [{ run: answersCmd, why: 'read the review' }]
    if (!r.ok) {
      if (!r.missing) return fail(ctx, json, 'answers', { code: 'failed', message: r.message })
      const pending = pendingSends(read(), questions(), revision())
      if (!json) {
        ctx.io.stderr(
          `${r.message}\n${pendingHint(to, answersCmd, read(), questions(), revision())}`,
        )
        printHints(ctx, next, 'stderr')
        return EXIT.error
      }
      return fail(
        ctx,
        json,
        'answers',
        { code: 'no-thread', message: r.message, candidates: pending.map((i) => i.id) },
        next,
      )
    }
    const message =
      r.changed === false
        ? `${undo ? 'no mark on' : 'already seen'} ${to}`
        : `${undo ? 'unmarked' : 'seen'} ${to}`
    if (json)
      printJson(ctx, {
        command: 'answers',
        op: undo ? 'unack' : 'ack',
        doc: id,
        thread: to,
        message,
        next,
      })
    else {
      ctx.io.stdout(`${message}\n`)
      printHints(ctx, next)
    }
    return EXIT.ok
  }
  if (values.reply) {
    if (!values.text) return usage(ctx, json, '--reply needs --text')
    if (values.id !== undefined && !isMessageId(values.id))
      return usage(ctx, json, '--id must be 1 to 64 letters, digits, "-" or "_"')
    const r = await sendAgentChange(
      dir,
      id,
      {
        op: 'reply',
        to: values.reply,
        text: values.text,
        id: values.id,
        action: values.action as Message['action'],
        model: values.model ?? ctx.env.PARLEY_MODEL,
        harness: values.harness ?? harnessOf(ctx.env),
      },
      revision,
    )
    if (!r.ok) {
      if (!r.missing) return fail(ctx, json, 'answers', { code: 'failed', message: r.message })
      const pending = pendingSends(read(), questions(), revision())
      const next: Hint[] = [{ run: answersCmd, why: 'read the review and its thread ids' }]
      if (!json) {
        // The message and the ids to reply to, as before; then the next step.
        const ids = pendingHint(values.reply, answersCmd, read(), questions(), revision())
        ctx.io.stderr(`${r.message}\n${ids}`)
        printHints(ctx, next, 'stderr')
        return EXIT.error
      }
      return fail(
        ctx,
        json,
        'answers',
        { code: 'no-thread', message: r.message, candidates: pending.map((i) => i.id) },
        next,
      )
    }
    const next: Hint[] = [
      { run: `${answersCmd} --wait`, why: "listen for the reviewer's next send" },
    ]
    if (json)
      printJson(ctx, { command: 'answers', op: 'reply', doc: id, thread: values.reply, next })
    else {
      ctx.io.stdout(`replied to ${values.reply}\n`)
      printHints(ctx, next)
    }
    return EXIT.ok
  }
  if (values.wait || values.notify) {
    if (values.markRead)
      return usage(ctx, json, '--mark-read cannot be used with --wait or --notify')
    return watchSends(ctx, {
      id,
      dir,
      file,
      read,
      readDoc,
      docRef: shortArg(docFile, ctx.cwd),
      questions,
      revision,
      values,
      json,
      answersCmd,
    })
  }

  // Taken before the read, so an answer saved while the digest prints stays new.
  const readAt = new Date().toISOString()
  let a: Answers
  try {
    a = read()
    checkAnswersShape(a, false)
  } catch (e) {
    // A file that is not JSON throws SyntaxError; one of the wrong shape, BrokenAnswersError.
    if (!(e instanceof SyntaxError || e instanceof BrokenAnswersError)) throw e
    const why = e instanceof SyntaxError ? 'the answers file is broken: it is not JSON' : e.message
    return fail(ctx, json, 'answers', { code: 'broken-answers', message: why })
  }
  const doc = readDoc()
  const qs = allQuestions(doc)
  const rev = doc?.revision ?? 1
  const pending = sentItems(a, qs, rev).filter((i) => !i.replied)
  const docRef = shortArg(docFile, ctx.cwd)
  // Checklist states readers set on the page that the document does not hold yet (lib/checks.ts).
  const states = pendingChecks(doc, a)
  const next: Hint[] = [
    ...states.slice(0, 1).map((c) => ({
      run: setState(docRef, c),
      why: 'write the state a reader set into the document',
    })),
    ...readNext(answersCmd, id, docRef, a.verdict, pending),
  ]
  // The mark is written before anything prints, so a failure joins the one envelope.
  let marked: string | undefined
  if (values.markRead) {
    // Applied to the answers as they are now, so a save that landed while the digest prints stays.
    try {
      const r = await sendAgentChange(dir, id, { op: 'mark-read', at: readAt }, revision)
      if (!r.ok) marked = r.message
    } catch (e) {
      marked = e instanceof Error ? e.message : String(e)
    }
  }
  if (json)
    printJson(
      ctx,
      {
        command: 'answers',
        ...a,
        revision: rev,
        pending,
        stateChanges: states,
        seenByReviewer: seenByReviewer(a),
        blockingOpen: openBlocking(a, qs, rev),
        questions: Object.fromEntries(qs.map((q) => [q.id, questionState(q, a, rev)])),
        next,
      },
      marked === undefined ? undefined : { code: 'failed', message: marked },
    )
  else {
    ctx.io.stdout(`${digest(id, a, qs, rev, cropFile(ctx, dir))}\n`)
    if (states.length)
      ctx.io.stdout(
        `checklist states readers set, not in the document yet:\n${states
          .map((c) => `  ${stateLine(c)}\n    ${setState(docRef, c)}`)
          .join('\n')}\n`,
      )
    if (marked === undefined) printHints(ctx, next)
    else ctx.io.stderr(`parley answers: ${marked}\n`)
  }
  return marked === undefined ? EXIT.ok : EXIT.error
}

/** A crop's path as the agent opens it: from its working folder when that is shorter, else absolute. */
const cropFile = (ctx: CliContext, dir: string) => (crop: string) => {
  const abs = join(dir, crop)
  const rel = relative(ctx.cwd, abs)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : abs
}

/** The command that writes a reader's checklist state into the document. */
const setState = (docRef: string, c: PendingCheck) =>
  `parley set ${docRef} ${shellArg(c.item)} state=${shellArg(c.state)}`
/** A reader's checklist state as the digest and `--wait` print it. */
const stateLine = (c: PendingCheck) =>
  `[state] ${plainLine(c.item, 40)}: ${c.from} → ${c.state}${c.by ? `, by ${plainLine(c.by, 60)}` : ''}, ${c.at}`

/** A usage failure (exit 2), as text or, with `--json`, the envelope. */
const usage = (ctx: CliContext, json: boolean, message: string): number =>
  fail(ctx, json, 'answers', { code: 'usage', message }, [], EXIT.usage)

/**
 * The next step after reading: reply to the first send waiting, else act on the verdict, else
 * listen. `cmd` is the `parley answers` command that reads this document.
 */
function readNext(
  cmd: string,
  id: string,
  docRef: string,
  verdict: Answers['verdict'],
  pending: readonly PendingThread[],
): Hint[] {
  const waiting = pending.find((i) => i.kind !== 'verdict')
  if (waiting)
    return [
      {
        run: `${cmd} --reply ${shellArg(waiting.id)} --text "..."`,
        why: `reply to the ${waiting.kind} on ${itemName(waiting)}`,
      },
      { run: `${cmd} --wait`, why: 'then listen for the next send' },
    ]
  if (verdict === 'changes-requested')
    return [{ run: `${cmd} --new-round`, why: 'after editing, start the next round' }]
  // A markdown file in document mode is already the saved document.
  if (verdict === 'approved' && !/\.md$/i.test(docRef))
    return [{ run: `parley render ${docRef} --out ${id}.md`, why: 'save the approved document' }]
  return [{ run: `${cmd} --wait`, why: "listen for the reviewer's next send" }]
}

const HINT_LIMIT = 20
const ESC = String.fromCharCode(27)

/** One line of text for the terminal: escape sequences and control characters gone, short. */
function plainLine(text: string, max: number): string {
  // Whitespace is collapsed to one space; every other control character is dropped.
  const noEscapes = text.replace(new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g'), '')
  let flat = ''
  for (const ch of noEscapes) {
    const c = ch.codePointAt(0)!
    flat += /\s/.test(ch) ? ' ' : c < 0x20 || (c >= 0x7f && c <= 0x9f) ? '' : ch
  }
  flat = flat.replace(/ +/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

/**
 * What follows a `--reply` miss: the ids that can be replied to, so the agent need not guess.
 * `cmd` is the `parley answers` command, folder included, that reads the review.
 */
function pendingHint(
  to: string,
  cmd: string,
  a: Answers,
  qs: ReturnType<typeof allQuestions>,
  rev: number,
): string {
  const pending = pendingSends(a, qs, rev)
  if (!pending.length) return `Nothing is waiting for a reply; run \`${cmd}\` to read the review.\n`
  const onItem = pending.some((i) => i.item === to && i.id !== to)
    ? `"${plainLine(to, 40)}" is an item id; reply to the thread id before "on".\n`
    : ''
  const lines = pending
    .slice(0, HINT_LIMIT)
    .map(
      (i) =>
        `  [${i.kind}] ${plainLine(i.id, 40)} on ${plainLine(i.item, 40)}: ${plainLine(i.text, 80)}`,
    )
  if (pending.length > HINT_LIMIT)
    lines.push(`  ... and ${pending.length - HINT_LIMIT} more; run \`${cmd}\` to see all`)
  return `${onItem}Reply to one of these ids with --reply <id>:\n${lines.join('\n')}\n`
}

interface WatchArgs {
  id: string
  dir: string
  file: string
  read: () => Answers
  readDoc: () => ParleyDoc | undefined
  /** The document as `parley set` takes it. */
  docRef: string
  questions: () => ReturnType<typeof allQuestions>
  revision: () => number
  values: { notify?: string | undefined; timeout?: string | undefined }
  json: boolean
  answersCmd: string
}

/**
 * `--wait` resolves on the first send; `--notify` runs the command on every send and never resolves.
 * A checklist state a reader set counts as a send until the document holds it (lib/checks.ts).
 *
 * Anything sent and not yet replied to is reported at once, even if it arrived before this process
 * started: the question the watcher answers is "is anything waiting for me?", not "did anything
 * arrive since I began". Replied items are the ones already dealt with.
 */
function watchSends(ctx: CliContext, w: WatchArgs): Promise<number> {
  const { id, dir, file, read, readDoc, docRef, questions, revision, values, json, answersCmd } = w
  const seenStates = new Set<string>()
  // A thread the agent marked seen is not in the set: taking the mark back makes it wait, and wake, again.
  const seen = new Set(
    sentItems(read(), questions(), revision())
      .filter((i) => i.replied && !i.seen)
      .map((i) => `${i.id}@${i.sent}`),
  )
  return new Promise<number>((done) => {
    const watchers: { close(): void }[] = []
    let timer: NodeJS.Timeout | undefined
    let over = false
    const finish = (code: number) => {
      over = true
      // A send ends a --wait: the agent is on it, so the page keeps "Agent listening" a while.
      heartbeat.stop(code === EXIT.ok)
      for (const x of watchers) x.close()
      clearTimeout(timer)
      done(code)
    }
    const check = () => {
      if (over) return
      let fresh, states
      try {
        const a = read()
        const all = sentItems(a, questions(), revision())
        for (const i of all) if (i.seen) seen.delete(`${i.id}@${i.sent}`)
        fresh = all.filter((i) => !i.seen && !seen.has(`${i.id}@${i.sent}`))
        states = pendingChecks(readDoc(), a).filter((c) => !seenStates.has(`${c.item}@${c.at}`))
      } catch {
        return // an answers file that cannot be read; the next change event reads it again
      }
      if (!fresh.length && !states.length) return
      for (const i of fresh) seen.add(`${i.id}@${i.sent}`)
      for (const c of states) seenStates.add(`${c.item}@${c.at}`)
      const text =
        [...fresh.map((i) => itemLine(i, '', cropFile(ctx, dir))), ...states.map(stateLine)].join(
          '\n',
        ) + '\n'
      // stdout is the sends; the next step goes to stderr so a pipe reads only the sends.
      const first = fresh.find((i) => i.kind !== 'verdict')
      const next: Hint[] = first
        ? [
            {
              run: `${answersCmd} --reply ${shellArg(first.id)} --text "..."`,
              why: `reply to the ${first.kind} on ${itemName(first)}`,
            },
          ]
        : states.length
          ? [
              {
                run: setState(docRef, states[0]!),
                why: 'write the state a reader set into the document',
              },
            ]
          : [{ run: answersCmd, why: 'read the review' }]
      if (json)
        printJson(ctx, {
          command: 'answers',
          doc: id,
          sends: fresh,
          ...(states.length ? { stateChanges: states } : {}),
          next,
        })
      else {
        ctx.io.stdout(text)
        printHints(ctx, next, 'stderr')
      }
      if (!values.notify) return finish(EXIT.ok)
      // Push mode: hand the lines to the command and keep watching. The command is a shell line so a
      // caller can write `--notify "sdlc session send --cwd ."` or `--notify "tmux send-keys …"`.
      void runShellAsync(values.notify, {
        cwd: ctx.cwd,
        input: text,
        env: { PARLEY_DOC: id, PARLEY_DIR: dir },
      }).then((r) => {
        if (r.stdout) ctx.io.stdout(r.stdout)
        const err = r.stderr || r.error
        if (err) ctx.io.stderr(err)
      })
    }
    // The folder catches a create or an atomic rename, and its stat poll a change the watcher is late
    // with; the file itself catches an in-place write. Both are armed before the ready line below, so
    // a send that lands the instant a caller sees it is seen.
    watchers.push(
      watchFolder(
        dir,
        (f) => f === `${id}.answers.json`,
        () => setTimeout(check, 50),
      ),
    )
    const own = existsSync(file) ? safeWatch(file, () => setTimeout(check, 50)) : undefined
    if (own) watchers.push(own)
    // So the server can tell the page an agent is listening. Declared before `check` and the timer
    // run, the only callers of `finish`.
    const heartbeat = startHeartbeat(dir, id)
    ctx.io.stderr(
      values.notify
        ? `watching ${id}; each send runs: ${values.notify}\n`
        : `waiting for the reviewer to send something on ${id}…\n`,
    )
    if (values.timeout) {
      timer = setTimeout(
        () => {
          const next: Hint[] = [{ run: `${answersCmd} --wait`, why: 'wait again' }]
          if (json)
            printJson(
              ctx,
              { command: 'answers', doc: id, next },
              { code: 'timeout', message: `nothing sent on ${id} in ${values.timeout}s` },
            )
          else {
            ctx.io.stderr(`nothing sent on ${id} in ${values.timeout}s\n`)
            printHints(ctx, next, 'stderr')
          }
          finish(EXIT_TIMEOUT)
        },
        Number(values.timeout) * 1000,
      )
    }
    check()
  })
}
