/**
 * The parley answers tool's watcher: `--wait` exits with the sent item, ignores drafts, times out;
 * `--notify` runs the command per send and keeps running; `--reply` lands beside the item.
 * Spawns the real script, so this is what a harness sees.
 */
// Long-lived process management: `--wait` and `--notify` are watched while they run, which the
// capture-only command seam cannot do; one-shot runs go through the seam.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { captureContext } from '@osdlc/cli-tool'
import { spawnRunner } from '@osdlc/command-seam'

import { main as answersMain } from '../src/commands/answers.ts'
import { listeningDocs } from '../src/lib/listener.ts'
import { NODE_TS } from './node-ts.ts'

const ENTRY = join(import.meta.dirname, '../scripts/bundle-entry.ts')
const node = spawnRunner(process.execPath)
/** One finished `parley answers demo <dir> …` run. */
const answers = (...args: string[]) => {
  const r = node.run([...NODE_TS, ENTRY, 'answers', 'demo', dir, ...args], { cwd: dir })
  return { stdout: r.stdout, status: r.exitCode }
}
const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-09',
  blocks: [{ type: 'prose', id: 'p', text: 'Hello.' }],
  questions: [{ id: 'q1', kind: 'single', prompt: 'Pick', options: [{ id: 'a', title: 'A' }] }],
}
const answersBody = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    doc: 'demo',
    updated: 't',
    verdict: 'reviewing',
    comments: [],
    choices: {},
    ...over,
  })
const comment = (sent: boolean) => ({
  id: 'c1',
  node: 'p',
  text: 'Why?',
  at: 't',
  ...(sent ? { sent: '2026-10-09T00:00:00Z' } : {}),
})

let dir: string
let child: ChildProcess | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-answers-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'demo.answers.json'), answersBody())
})
afterEach(() => {
  child?.kill()
  rmSync(dir, { recursive: true, force: true })
})

function start(
  args: string[],
): Promise<{ code: number | null; out: string; err: string }> & { ready: Promise<void> } {
  child = spawn(process.execPath, [...NODE_TS, ENTRY, 'answers', 'demo', dir, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  let err = ''
  const c = child
  const ready = new Promise<void>((resolve) =>
    c.stderr!.on('data', (d) => {
      err += d
      if (/waiting|watching/.test(err)) resolve()
    }),
  )
  c.stdout!.on('data', (d) => (out += d))
  const done = new Promise<{ code: number | null; out: string; err: string }>((resolve) =>
    c.on('exit', (code) => resolve({ code, out, err })),
  )
  return Object.assign(done, { ready })
}
const settle = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Wait up to 8s for `ok`; the notify command runs in its own shell, which is slow on a busy machine. */
const until = async (ok: () => boolean) => {
  for (const end = Date.now() + 8000; !ok(); await settle(50))
    if (Date.now() > end) throw new Error('timed out')
}

describe('answers --wait', () => {
  test('exits 0 with the item once a comment is sent', async () => {
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    const r = await run
    expect(r.code).toBe(0)
    expect(r.out).toContain('[comment] c1 on p')
    expect(r.out).toContain('Why?')
  })

  test('keeps a heartbeat while it waits, and for a grace period after a send ends it', async () => {
    expect(listeningDocs(dir).has('demo')).toBe(false)
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    expect(listeningDocs(dir).has('demo')).toBe(true)
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    expect((await run).code).toBe(0)
    // The agent is handling the send and will wait again.
    expect(listeningDocs(dir).has('demo')).toBe(true)
  })

  test('a wait that times out leaves no heartbeat', async () => {
    const run = start(['--wait', '--timeout', '1'])
    await run.ready
    expect(listeningDocs(dir).has('demo')).toBe(true)
    expect((await run).code).toBe(10)
    expect(listeningDocs(dir).has('demo')).toBe(false)
  })

  test('ignores a draft comment and exits 10 on timeout', async () => {
    const run = start(['--wait', '--timeout', '1'])
    await run.ready
    await settle(150)
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(false)] }))
    const r = await run
    expect(r.code).toBe(10)
    expect(r.out).toBe('')
  })

  test('a question asked back counts as a send', async () => {
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ choices: { q1: { selected: [], at: 't', ask: 'what is A?', sent: 't2' } } }),
    )
    const r = await run
    expect(r.code).toBe(0)
    expect(r.out).toContain('[ask] q1 on q1 “Pick”')
  })

  test('a sent note beside a chosen option counts as a send, with the option it explains', async () => {
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({
        choices: { q1: { selected: ['a'], at: 't', note: 'only if cached', sent: 't2' } },
      }),
    )
    const r = await run
    expect(r.code).toBe(0)
    expect(r.out).toContain('[note] q1 on q1 “Pick”')
    expect(r.out).toContain('· only if cached')
  })

  test('an unsent note or a bare pick does not count as a send', async () => {
    const run = start(['--wait', '--timeout', '1'])
    await run.ready
    await settle(150)
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ choices: { q1: { selected: ['a'], at: 't', note: 'not yet' } } }),
    )
    const r = await run
    expect(r.code).toBe(10)
  })
})

describe('answers --wait with something already waiting', () => {
  test('exits at once with a send that arrived before the wait began, but not with one already replied to', async () => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    const r = await start(['--wait', '--timeout', '5'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('[comment] c1 on p')
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({
        comments: [
          { ...comment(true), replies: [{ id: 'm1', from: 'agent', text: 'done', at: 't' }] },
        ],
      }),
    )
    const again = await start(['--wait', '--timeout', '1'])
    expect(again.code).toBe(10)
  })
  test("a follow-up under a replied thread is reported under the same id, quoting the agent's last message", async () => {
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({
        comments: [
          {
            ...comment(true),
            replies: [
              { id: 'm2', from: 'agent', text: 'done', at: 't' },
              { id: 'm3', from: 'reviewer', text: 'Not quite.', at: 'u', sent: 'u' },
            ],
          },
        ],
      }),
    )
    const r = await start(['--wait', '--timeout', '5'])
    expect(r.code).toBe(0)
    expect(r.out.startsWith('[comment] c1 on p')).toBe(true)
    expect(r.out).toContain('reply to “done”')
    expect(r.out).toContain('Not quite.')
  })
})

describe('answers --wait on a finished review', () => {
  test('the verdict wakes the wait with its summary; --new-round clears it so the next wait stays quiet', async () => {
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ verdict: 'changes-requested', finished: 'f1', summary: 'Tighten step 2.' }),
    )
    const r = await run
    expect(r.code).toBe(0)
    expect(r.out).toContain('[verdict] changes-requested at f1')
    expect(r.out).toContain('Tighten step 2.')
    const digest = answers()
    expect(digest.stdout).toContain('verdict changes-requested (finished f1: Tighten step 2.)')
    const reopen = answers('--new-round')
    expect(reopen.status).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.verdict).toBe('reviewing')
    expect(a.finished).toBeUndefined()
    expect(a.roundStartedAt).toBeTruthy()
    const again = await start(['--wait', '--timeout', '1'])
    expect(again.code).toBe(10)
  })
})

describe('a question the reviewer reopened', () => {
  const closedDoc = {
    ...DOC,
    questions: [{ ...DOC.questions[0], status: 'closed', resolution: 'A it is' }],
  }
  const reopenedChoice = {
    selected: [],
    at: '2026-10-01T10:00:00Z',
    history: [
      { selected: ['b'], at: '2026-09-01T09:00:00Z' },
      { selected: ['a'], at: '2026-10-01T09:00:00Z' },
    ],
    reopened: {
      at: '2026-10-01T10:00:00Z',
      revision: 1,
      closed: true,
      resolution: 'A it is',
      cleared: '2026-10-01T09:00:00Z',
    },
  }

  test('wakes the wait as a reopen, naming the resolution and the answer it cleared', async () => {
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(closedDoc))
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: { q1: reopenedChoice } }))
    const r = await run
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      '[reopen] q1 on q1 “Pick”\n' +
        '  the reviewer reopened this question; it was closed: A it is; the answer it cleared: A\n',
    )
  })

  test('the digest shows it open and pending until the agent replies into it', () => {
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(closedDoc))
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: { q1: reopenedChoice } }))
    const before = answers().stdout
    expect(before).toContain(
      'q1 · Pick\n    open [2 earlier, reopened by the reviewer 2026-10-01T10:00:00Z]',
    )
    expect(before).toContain('waiting for a reply: 1')
    expect(before).toContain('[reopen] q1')
    expect(answers('--reply', 'q1', '--text', 'Reopened; dropping the resolution.').status).toBe(0)
    expect(answers().stdout).toContain('waiting for a reply: 0')
  })

  test('a reopen that cleared nothing names no answer', () => {
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(closedDoc))
    const { cleared: _c, ...again } = reopenedChoice.reopened
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ choices: { q1: { ...reopenedChoice, reopened: again } } }),
    )
    expect(answers().stdout).toContain(
      '  [reopen] q1 on q1 “Pick”\n    the reviewer reopened this question; it was closed: A it is\n',
    )
  })

  test('a new revision with no reply leaves the reopen open and pending', () => {
    writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...closedDoc, revision: 2 }))
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: { q1: reopenedChoice } }))
    const out = answers().stdout
    expect(out).toContain('reopened by the reviewer 2026-10-01T10:00:00Z')
    expect(out).toContain('waiting for a reply: 1')
  })

  test('a reply and a new revision settle the reopen, closed again with the same resolution', () => {
    writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...closedDoc, revision: 2 }))
    const reply = { id: 'm4', from: 'agent', text: 'A stands.', at: '2026-10-01T11:00:00Z' }
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ choices: { q1: { ...reopenedChoice, replies: [reply] } } }),
    )
    const out = answers().stdout
    expect(out).toContain('q1 · Pick\n    closed: A it is')
    expect(out).not.toContain('reopened by the reviewer')
    expect(out).toContain('waiting for a reply: 0')
  })

  test('a reply made after a new revision holds the reopen until the revision after it', () => {
    writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...closedDoc, revision: 2 }))
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: { q1: reopenedChoice } }))
    expect(answers('--reply', 'q1', '--text', 'I will rework this.').status).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.choices.q1.replies.at(-1)).toMatchObject({ from: 'agent', revision: 2 })
    expect(answers().stdout).toContain('reopened by the reviewer 2026-10-01T10:00:00Z')
    writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...closedDoc, revision: 3 }))
    expect(answers().stdout).toContain('q1 · Pick\n    closed: A it is')
  })
})

describe('answers --notify', () => {
  test('runs the command per send with the lines on stdin and keeps running', async () => {
    const log = join(dir, 'notify.log')
    const logged = () => (existsSync(log) ? readFileSync(log, 'utf8') : '')
    const run = start([
      '--notify',
      `cat >> "${log}"; echo "$PARLEY_DOC" >> "${log}"`,
      '--timeout',
      '10',
    ])
    await run.ready
    await settle(150)
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    await until(() => logged().includes('demo\n'))
    expect(readFileSync(log, 'utf8')).toContain('[comment] c1 on p')
    expect(readFileSync(log, 'utf8')).toContain('demo\n')
    expect(child!.exitCode).toBeNull()
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ comments: [comment(true), { ...comment(true), id: 'c2', sent: 'later' }] }),
    )
    await until(() => logged().match(/\[comment\]/g)?.length === 2)
  }, 15000)
})

describe('answers --reply and the digest', () => {
  test('a reply lands on the comment with who answered; the digest lists what is pending', () => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    const before = answers()
    expect(before.stdout).toContain('waiting for a reply: 1')
    const r = answers(
      '--reply',
      'c1',
      '--text',
      'Because.',
      '--action',
      'answered',
      '--model',
      'm1',
      '--harness',
      'h1',
    )
    expect(r.status).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.comments[0].replies[0]).toMatchObject({
      from: 'agent',
      text: 'Because.',
      action: 'answered',
      by: { model: 'm1', harness: 'h1' },
    })
    const after = answers()
    expect(after.stdout).toContain('waiting for a reply: 0')
    const missing = answers('--reply', 'nope', '--text', 'x')
    expect(missing.status).toBe(1)
  })

  test.each([
    ['CLAUDECODE', 'claude-code'],
    ['CODEX_THREAD_ID', 'codex'],
    ['CURSOR_AGENT', 'cursor'],
    ['OPENCODE', 'opencode'],
  ])('with no --harness, %s in the environment names the harness %s', async (variable, harness) => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    const ctx = captureContext({ cwd: dir, env: { [variable]: '1' } })
    expect(await answersMain(['demo', dir, '--reply', 'c1', '--text', 'Because.'], ctx)).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.comments[0].replies[0].by).toMatchObject({ harness })
  })

  test('with no --harness and no known variable, no harness is stored', async () => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [comment(true)] }))
    const ctx = captureContext({ cwd: dir, env: {} })
    expect(await answersMain(['demo', dir, '--reply', 'c1', '--text', 'Because.'], ctx)).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.comments[0].replies[0].by?.harness).toBeUndefined()
  })

  test('a note: the digest marks it unsent, then pending, then replied once --reply lands on it', () => {
    const note = (sent?: string) => ({
      q1: { selected: ['a'], at: 't', note: 'only if cached', sent },
    })
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: note() }))
    expect(answers().stdout).toContain('answered: A · only if cached (note not sent)')
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: note('t2') }))
    expect(answers().stdout).toContain('waiting for a reply: 1')
    const r = answers('--reply', 'q1', '--text', 'Noted.')
    expect(r.status).toBe(0)
    const after = answers().stdout
    expect(after).toContain('answered: A · only if cached (replied)')
    expect(after).toContain('waiting for a reply: 0')
  })
})

describe('answers digest', () => {
  test('a region comment prints its box in fractions and its image as "region …"', async () => {
    const region = {
      ...comment(true),
      node: 'f:pic.png',
      selector: { type: 'FragmentSelector', value: 'xywh=percent:10,20,30,40' },
    }
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [region] }))
    const r = await start(['--wait', '--timeout', '5'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('region x 0.1 y 0.2 w 0.3 h 0.4 on image pic.png')
  })
})

describe('a note with no pick', () => {
  test('the digest says a choice question is still open', () => {
    const choices = { q1: { selected: [], note: 'not sure', at: 't' } }
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices }))
    const r = answers()
    expect(r.stdout).toContain('open, note with no option chosen: not sure (note not sent)')
    expect(r.stdout).not.toContain('answered:')
  })
  test('the digest says whether the note was sent or replied to', () => {
    const sent = { selected: [], note: 'not sure', at: 't', sent: '2026-10-11T00:00:00.000Z' }
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ choices: { q1: sent } }))
    expect(answers().stdout).toMatch(/open, note with no option chosen: not sure( \[new\])?\n/)
    const replies = [{ id: 'm5', from: 'agent', text: 'ok', at: '2026-10-11T00:01:00.000Z' }]
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({ choices: { q1: { ...sent, replies } } }),
    )
    expect(answers().stdout).toContain('open, note with no option chosen: not sure (replied)')
  })
})

describe('answers --mark-read', () => {
  test('an answer saved while the digest prints stays new', async () => {
    const ctx = captureContext({ cwd: dir })
    const print = ctx.io.stdout
    ctx.io.stdout = (text) => {
      print(text)
      const until = Date.now() + 5
      while (Date.now() < until) {}
      // The page saves between the read and the mark.
      writeFileSync(
        join(dir, 'demo.answers.json'),
        answersBody({ choices: { q1: { selected: ['a'], at: new Date().toISOString() } } }),
      )
    }
    expect(await answersMain(['demo', dir, '--mark-read'], ctx)).toBe(0)
    expect(ctx.io.out).not.toContain('[new]')
    expect(answers().stdout).toContain('[new]')
  })
  test('is refused with --wait or --notify', () => {
    for (const watch of [['--wait'], ['--notify', 'true']]) {
      const r = node.run([...NODE_TS, ENTRY, 'answers', 'demo', dir, '--mark-read', ...watch], {
        cwd: dir,
      })
      expect(r.exitCode).toBe(2)
      expect(r.stderr).toContain('--mark-read cannot be used with --wait or --notify')
    }
  })
})

describe('the whole document conversation', () => {
  /** One running thread on the whole document: the agent answered the first message. */
  const thread = (replies: Record<string, unknown>[]) => ({
    id: 'c9',
    node: 'demo',
    text: 'Is this ready?',
    at: '2026-10-09T00:00:00Z',
    sent: '2026-10-09T00:00:00Z',
    replies: [{ id: 'm1', from: 'agent', text: 'Nearly.', at: '2026-10-09T00:01:00Z' }, ...replies],
  })
  test('--wait wakes on a new message in it, names the whole document, and --reply answers it', async () => {
    writeFileSync(join(dir, 'demo.answers.json'), answersBody({ comments: [thread([])] }))
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    const at = '2026-10-09T00:02:00Z'
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({
        comments: [
          thread([
            { id: 'm2', from: 'reviewer', text: 'One more thing.', at, sent: at },
            { id: 'm3', from: 'reviewer', text: 'What is left?', at, sent: at },
          ]),
        ],
      }),
    )
    const r = await run
    expect(r.code).toBe(0)
    expect(r.out).toContain('[comment] c9 on demo (the whole document)')
    // Both messages since the agent's reply, after the agent's words.
    expect(r.out).toContain('reply to “Nearly.”\n  One more thing.\n  What is left?')
    const json = JSON.parse(answers('--json').stdout)
    expect(json.pending[0]).toMatchObject({ messages: ['One more thing.', 'What is left?'] })
    expect(r.err).toContain('reply to the comment on the whole document')
    const ctx = captureContext({ cwd: dir, env: {} })
    expect(
      await answersMain(['demo', dir, '--reply', 'c9', '--text', 'Only the tests.'], ctx),
    ).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.comments).toHaveLength(1)
    expect(a.comments[0].replies.map((m: { from: string }) => m.from)).toEqual([
      'agent',
      'reviewer',
      'reviewer',
      'agent',
    ])
    expect(answers().stdout).toContain('waiting for a reply: 0')
  })
})

describe('question priority', () => {
  const withPriority = () =>
    writeFileSync(
      join(dir, 'demo.json'),
      JSON.stringify({
        ...DOC,
        questions: [
          { ...DOC.questions[0]!, priority: 'high' },
          { id: 'q2', kind: 'text', prompt: 'Name?' },
          { id: 'q3', kind: 'text', prompt: 'Colour?', priority: 'low' },
        ],
      }),
    )

  test('the digest marks a high or low question and leaves a normal one plain', () => {
    withPriority()
    const out = answers().stdout
    expect(out).toContain('q1 [high priority] · Pick')
    expect(out).toContain('q3 [low priority] · Colour?')
    expect(out).toContain('  q2 · Name?')
  })

  test('--json carries the priority of every question, normal by default', () => {
    withPriority()
    const json = JSON.parse(answers('--json').stdout)
    expect(json.questions.q1.priority).toBe('high')
    expect(json.questions.q2.priority).toBe('normal')
    expect(json.questions.q3.priority).toBe('low')
  })
})

describe('blocking questions', () => {
  const ANSWERED = { selected: ['a'], at: '2026-10-09T00:00:00Z', sent: '2026-10-09T00:00:00Z' }
  const withBlocking = (over: Record<string, unknown> = {}) => {
    writeFileSync(
      join(dir, 'demo.json'),
      JSON.stringify({
        ...DOC,
        questions: [
          { ...DOC.questions[0]!, priority: 'blocking' },
          { id: 'q2', kind: 'text', prompt: 'Name?', priority: 'blocking' },
          { id: 'q3', kind: 'text', prompt: 'Colour?' },
        ],
      }),
    )
    writeFileSync(join(dir, 'demo.answers.json'), answersBody(over))
  }

  test('the digest marks a blocking question and names the ones with no current answer', () => {
    withBlocking({ choices: { q1: ANSWERED } })
    const out = answers().stdout
    expect(out).toContain('q1 [blocking] · Pick')
    expect(out).toContain('q2 [blocking] · Name?')
    expect(out).toContain('blocking questions with no current answer: q2')
  })

  test('the digest prints an unchecked priority as it was written', () => {
    withBlocking()
    const doc = JSON.parse(readFileSync(join(dir, 'demo.json'), 'utf8'))
    doc.questions[2].priority = 'urgent'
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(doc))
    expect(answers().stdout).toContain('q3 [urgent priority] · Colour?')
  })

  test('an answer out of date leaves a blocking question without a current answer', () => {
    withBlocking({
      choices: {
        q1: { ...ANSWERED, hash: 'an-older-wording' },
        q2: { ...ANSWERED, selected: [], note: 'Ada' },
      },
    })
    expect(answers().stdout).toContain('blocking questions with no current answer: q1')
  })

  test('with every blocking question answered the digest says nothing more', () => {
    withBlocking({ choices: { q1: ANSWERED, q2: { ...ANSWERED, selected: [], note: 'Ada' } } })
    expect(answers().stdout).not.toContain('no current answer')
  })

  test('a verdict given with a blocking question open says so to --wait and in --json', async () => {
    withBlocking({ choices: { q1: ANSWERED } })
    const run = start(['--wait', '--timeout', '10'])
    await run.ready
    await settle(150)
    writeFileSync(
      join(dir, 'demo.answers.json'),
      answersBody({
        choices: { q1: ANSWERED },
        verdict: 'changes-requested',
        finished: 'f1',
        blocking: ['q2'],
      }),
    )
    const r = await run
    expect(r.out).toContain('[verdict] changes-requested at f1')
    expect(r.out).toContain('finished with blocking questions unanswered: q2')
    const json = JSON.parse(answers('--json').stdout)
    expect(json.questions.q2.priority).toBe('blocking')
    expect(json.blockingOpen).toEqual(['q2'])
    expect(json.pending.find((i: { kind: string }) => i.kind === 'verdict').blocking).toEqual([
      'q2',
    ])
    expect(json.blocking).toEqual(['q2'])
  })

  test('the verdict reports its stored list, not the live one', () => {
    // q2 is answered now, but the verdict was given while it was open.
    withBlocking({
      choices: { q1: ANSWERED, q2: { ...ANSWERED, selected: [], note: 'Ada' } },
      verdict: 'changes-requested',
      finished: 'f1',
      blocking: ['q2'],
    })
    const json = JSON.parse(answers('--json').stdout)
    expect(json.blockingOpen).toEqual([])
    expect(json.pending.find((i: { kind: string }) => i.kind === 'verdict').blocking).toEqual([
      'q2',
    ])
  })

  test('a verdict written before the field existed reports no list, even with a question open', () => {
    withBlocking({ choices: { q1: ANSWERED }, verdict: 'changes-requested', finished: 'f1' })
    const json = JSON.parse(answers('--json').stdout)
    expect(json.blockingOpen).toEqual(['q2'])
    const verdict = json.pending.find((i: { kind: string }) => i.kind === 'verdict')
    expect(verdict.blocking).toBeUndefined()
  })

  test('--new-round clears the stored list with the verdict', () => {
    withBlocking({ verdict: 'changes-requested', finished: 'f1', blocking: ['q1', 'q2'] })
    expect(answers('--new-round').status).toBe(0)
    const a = JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8'))
    expect(a.verdict).toBe('reviewing')
    expect(a.blocking).toBeUndefined()
  })
})
