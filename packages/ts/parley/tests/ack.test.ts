/**
 * The seen mark on a thread, set by the reviewer (the page) or the agent (`answers --ack`): the
 * answers-file logic, what the digest says and the CLI.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { spawnRunner } from '@osdlc/command-seam'

import { main as answersMain } from '../src/commands/answers.ts'
import { applyAgentChange } from '../src/lib/agent-change.ts'
import { ackKitJs } from '../src/lib/page/minify.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import { digest, sentItems } from '../src/lib/answers.ts'
import type { Answers } from '../src/lib/doc.ts'
import { acked } from '../src/lib/ack.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { recordAnswers } from '../src/lib/lifecycle.ts'
import { NODE_TS } from './node-ts.ts'

const T0 = '2026-10-20T10:00:00.000Z'
const T1 = '2026-10-20T10:05:00.000Z'
const T2 = '2026-10-20T10:10:00.000Z'
const agent = (id: string, at: string) => ({ id, from: 'agent' as const, text: 'Done.', at })
const reviewer = (id: string, at: string) => ({
  id,
  from: 'reviewer' as const,
  text: 'And?',
  at,
  sent: at,
})
const withComment = (extra: Record<string, unknown> = {}): Answers => ({
  ...emptyAnswers('demo'),
  comments: [{ id: 'c1', node: 'p', text: 'Why?', at: T0, sent: T0, ...extra }],
})

describe('acked', () => {
  test('a mark stands until the other side writes after it', () => {
    expect(acked({}, 'agent')).toBe(false)
    expect(acked({ agentAck: T1 }, 'agent')).toBe(true)
    expect(acked({ agentAck: T1, replies: [agent('a', T2)] }, 'agent')).toBe(true)
    expect(acked({ agentAck: T1, replies: [reviewer('r', T0)] }, 'agent')).toBe(true)
    expect(acked({ agentAck: T1, replies: [reviewer('r', T2)] }, 'agent')).toBe(false)
    expect(acked({ reviewerAck: T1, replies: [agent('a', T2)] }, 'reviewer')).toBe(false)
    expect(acked({ reviewerAck: T1, replies: [reviewer('r', T2)] }, 'reviewer')).toBe(true)
  })
})

describe('the page and the server share one rule', () => {
  test('the page script runs the same acked as the server on the same cases', () => {
    const page = new Function(`${ackKitJs()}; return ackKit.acked`)() as typeof acked
    const cases = [
      {},
      { agentAck: T1 },
      { agentAck: T1, replies: [agent('a', T2)] },
      { agentAck: T1, replies: [reviewer('r', T2)] },
      { reviewerAck: T1, replies: [agent('a', T2)] },
      { reviewerAck: T1, replies: [reviewer('r', T2)] },
      { reviewerAck: T2, replies: [agent('a', T1), reviewer('r', T0)] },
    ]
    for (const c of cases)
      for (const side of ['reviewer', 'agent'] as const)
        expect(page(c, side), JSON.stringify([c, side])).toBe(acked(c, side))
  })
})

describe('answers files from before the mark', () => {
  const old = (): Answers => ({
    ...emptyAnswers('demo'),
    comments: [
      {
        id: 'c1',
        node: 'p',
        text: 'Why?',
        at: T0,
        sent: T0,
        replies: [{ id: 'r1', from: 'agent', text: 'Because.', at: T1 }],
      },
    ],
    choices: { q1: { selected: ['a'], at: T0, sent: T0 } },
  })
  test('load as unmarked and save without gaining a mark', () => {
    expect(answersProblem(old())).toBeUndefined()
    expect(acked(old().comments[0]!, 'reviewer')).toBe(false)
    expect(acked(old().comments[0]!, 'agent')).toBe(false)
    const saved = recordAnswers(old(), old(), [], 1, new Date(T2))
    expect(Object.keys(saved.comments[0]!)).not.toContain('reviewerAck')
    expect(Object.keys(saved.comments[0]!)).not.toContain('agentAck')
    expect(Object.keys(saved.choices.q1!)).not.toContain('agentAck')
    expect(saved.comments[0]!.replies).toEqual(old().comments[0]!.replies)
  })
})

describe('the agent marks a thread seen', () => {
  test('replying clears the agent mark', () => {
    const a = withComment({ agentAck: T1 })
    expect(applyAgentChange(a, { op: 'reply', to: 'c1', text: 'Done.', id: 'm1' }, 1, T2)).toBe(
      'changed',
    )
    expect(a.comments[0]!.agentAck).toBeUndefined()
  })
  test('taking the mark back wakes a running --wait', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'parley-ack-wait-'))
    try {
      writeFileSync(
        join(dir, 'demo.json'),
        JSON.stringify({
          id: 'demo',
          title: 'Demo',
          created: '2026-10-09',
          blocks: [{ type: 'prose', id: 'p', text: 'Hello.' }],
        }),
      )
      const file = join(dir, 'demo.answers.json')
      writeFileSync(file, JSON.stringify(withComment({ agentAck: T1 })))
      let out = ''
      const io = { stdout: (t: string) => void (out += t), stderr: () => {} }
      const done = answersMain(['demo', dir, '--wait', '--timeout', '20'], {
        io,
        cwd: dir,
        env: {},
      } as never)
      await sleep(500)
      expect(out).toBe('')
      writeFileSync(file, JSON.stringify(withComment()))
      expect(await done).toBe(0)
      expect(out).toContain('[comment] c1')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)
  test('sets the mark, once, and takes it back', () => {
    const a = withComment()
    expect(applyAgentChange(a, { op: 'ack', to: 'c1' }, 1, T1)).toBe('changed')
    expect(a.comments[0]!.agentAck).toBe(T1)
    expect(applyAgentChange(a, { op: 'ack', to: 'c1' }, 1, T2)).toBe('kept')
    expect(a.comments[0]!.agentAck).toBe(T1)
    expect(applyAgentChange(a, { op: 'ack', to: 'c1', undo: true }, 1, T2)).toBe('changed')
    expect(a.comments[0]!.agentAck).toBeUndefined()
    expect(applyAgentChange(a, { op: 'ack', to: 'c1', undo: true }, 1, T2)).toBe('kept')
  })
  test('marks a question thread too, and names a thread that is not there', () => {
    const a: Answers = {
      ...emptyAnswers('demo'),
      choices: { q1: { selected: [], ask: 'Which?', at: T0, sent: T0 } },
    }
    expect(applyAgentChange(a, { op: 'ack', to: 'q1' }, 1, T1)).toBe('changed')
    expect(a.choices.q1!.agentAck).toBe(T1)
    expect(applyAgentChange(a, { op: 'ack', to: 'nope' }, 1, T1)).toBe('missing')
  })
  test('a reviewer reply after the mark voids it, so the agent can mark again', () => {
    const a = withComment({ agentAck: T1, replies: [reviewer('r1', T2)] })
    expect(applyAgentChange(a, { op: 'ack', to: 'c1' }, 1, T2)).toBe('changed')
    expect(a.comments[0]!.agentAck).toBe(T2)
  })
  test('a marked thread no longer waits; the digest lists it apart', () => {
    const a = withComment({ agentAck: T1 })
    const [item] = sentItems(a, [], 1)
    expect(item).toMatchObject({ id: 'c1', replied: true, seen: true })
    const text = digest('demo', a, [], 1)
    expect(text).toContain('waiting for a reply: 0')
    expect(text).toContain('seen by you, no reply: c1')
  })
  test('a thread the reviewer wrote on after the mark waits again', () => {
    const a = withComment({ agentAck: T1, replies: [reviewer('r1', T2)] })
    expect(digest('demo', a, [], 1)).toContain('waiting for a reply: 1')
  })
  test('the digest says what the reviewer has seen', () => {
    const a = withComment({ reviewerAck: T2, replies: [agent('a1', T1)] })
    expect(digest('demo', a, [], 1)).toContain('seen by the reviewer: c1')
    const later = withComment({ reviewerAck: T1, replies: [agent('a1', T2)] })
    expect(digest('demo', later, [], 1)).not.toContain('seen by the reviewer')
  })
})

describe('the page saves a seen mark', () => {
  const at = new Date(T2)
  test('the reviewer mark keeps the time it was made, never later than now, and stays on later saves', () => {
    const prev = withComment()
    const page = withComment({ reviewerAck: T1 })
    const once = recordAnswers(prev, page, [], 1, at)
    expect(once.comments[0]!.reviewerAck).toBe(T1)
    const future = recordAnswers(
      prev,
      withComment({ reviewerAck: '2099-01-01T00:00:00Z' }),
      [],
      1,
      at,
    )
    expect(future.comments[0]!.reviewerAck).toBe(T2)
    const again = recordAnswers(once, once, [], 1, new Date('2026-10-21T00:00:00.000Z'))
    expect(again.comments[0]!.reviewerAck).toBe(T1)
  })
  test('a mark that stands keeps its time; a stale page cannot revive a voided one', () => {
    const stored = withComment({ reviewerAck: T1 })
    // The page's own clock value differs from the stored one: the stored time stays.
    const again = recordAnswers(
      stored,
      withComment({ reviewerAck: '2026-01-01T00:00:00.000Z' }),
      [],
      1,
      at,
    )
    expect(again.comments[0]!.reviewerAck).toBe(T1)
    // Voided by an agent reply: a page that carries the old mark does not bring it back,
    const voided = withComment({ reviewerAck: T1, replies: [agent('a1', T2)] })
    const carried = recordAnswers(voided, withComment({ reviewerAck: T1 }), [], 1, new Date(T2))
    expect(acked(carried.comments[0]!, 'reviewer')).toBe(false)
    // but one it sets anew is stamped now.
    const fresh = recordAnswers(voided, withComment({ reviewerAck: T2 }), [], 1, at)
    expect(fresh.comments[0]!.reviewerAck).toBe(T2)
  })
  test('the page clears its own mark, and cannot set or clear the agent mark', () => {
    const prev = withComment({ reviewerAck: T1, agentAck: T1 })
    const cleared = recordAnswers(prev, withComment({ agentAck: 'forged' }), [], 1, at)
    expect(cleared.comments[0]!.reviewerAck).toBeUndefined()
    expect(cleared.comments[0]!.agentAck).toBe(T1)
    const forged = recordAnswers(withComment(), withComment({ agentAck: T2 }), [], 1, at)
    expect(forged.comments[0]!.agentAck).toBeUndefined()
  })
  test('the answers shape accepts the marks and refuses a non-string one', () => {
    expect(answersProblem(withComment({ reviewerAck: T1, agentAck: T1 }))).toBeUndefined()
    expect(answersProblem(withComment({ agentAck: 5 }))).toContain('agentAck')
  })
})

describe('parley answers --ack', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'parley-ack-'))
    writeFileSync(
      join(dir, 'demo.json'),
      JSON.stringify({
        id: 'demo',
        title: 'Demo',
        created: '2026-10-09',
        blocks: [{ type: 'prose', id: 'p', text: 'Hello.' }],
      }),
    )
    writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(withComment()))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const run = (...args: string[]) => {
    const r = spawnRunner(process.execPath).run(
      [
        ...NODE_TS,
        join(import.meta.dirname, '../scripts/bundle-entry.ts'),
        'answers',
        'demo',
        dir,
        ...args,
      ],
      { cwd: dir },
    )
    return { out: r.stdout, err: r.stderr, status: r.exitCode }
  }
  const onDisk = () => JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8')) as Answers

  test('marks the thread seen, shows it in the digest, and --unack takes it back', () => {
    expect(run().out).toContain('waiting for a reply: 1')
    const acked = run('--ack', 'c1')
    expect(acked.status).toBe(0)
    expect(acked.out.split('\n')[0]).toBe('seen c1')
    expect(onDisk().comments[0]!.agentAck).toBeTruthy()
    const digestText = run().out
    expect(digestText).toContain('waiting for a reply: 0')
    expect(digestText).toContain('seen by you, no reply: c1')
    expect(JSON.parse(run('--json').out).pending).toEqual([])
    expect(run('--ack', 'c1').out.split('\n')[0]).toBe('already seen c1')
    expect(run('--unack', 'c1').out.split('\n')[0]).toBe('unmarked c1')
    expect(run('--unack', 'c1').out.split('\n')[0]).toBe('no mark on c1')
    expect(onDisk().comments[0]!.agentAck).toBeUndefined()
  })
  test('names the threads that can be marked when the id is wrong', () => {
    const r = run('--ack', 'nope')
    expect(r.status).toBe(1)
    expect(r.err).toContain('no comment or question with id "nope"')
    expect(r.err).toContain('c1')
  })
  test('refuses --ack with --unack or --reply', () => {
    expect(run('--ack', 'c1', '--unack', 'c1').status).toBe(2)
    expect(run('--ack', 'c1', '--reply', 'c1', '--text', 'x').status).toBe(2)
  })
})
