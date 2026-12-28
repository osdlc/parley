/**
 * The page's save script without a browser: `SYNC_JS` run with a stub `fetch` and DOM. Covers
 * `mergeAnswers` (what a page's edits do to answers another writer changed) and how `sendAnswers`
 * meets a 409 that keeps coming back and a 503.
 */
import { describe, expect, test } from 'vitest'

import { STATE_JS } from '../src/lib/page/client.ts'
import { SYNC_JS } from '../src/lib/page/sync.ts'

type Json = any // oxlint-disable-line no-explicit-any

/** The page's `dict` and `adopt`, taken from STATE_JS so they cannot drift. */
const HELPERS = ['function dict(', 'function adopt(']
  .map((head) => STATE_JS.split('\n').find((l) => l.trim().startsWith(head))!)
  .join('\n')

interface Harness {
  mergeAnswers(base: Json, mine: Json, theirs: Json): Json
  unmoved(base: Json, mine: Json, theirs: Json): Json
  sendAnswers(): Promise<boolean>
  answers: Json
  setServer(copy: Json, version: string): void
  puts: { body: Json; ifMatch: string }[]
  /** Timers the script set: a retry scheduled after a failed save. */
  timers(): number
  persist: { textContent: string }
}

function harness(
  respond: (n: number, body: Json) => Response = () => new Response('{}'),
  withHeld: (a: Json) => Json = (a) => a, // no thread's deletion is waiting on its Undo
): Harness {
  const puts: Harness['puts'] = []
  const el = () => ({
    dataset: {} as Record<string, string>,
    textContent: '',
    hidden: true,
    classList: { toggle() {} },
  })
  const els = new Map<string, ReturnType<typeof el>>()
  const $ = (s: string) => els.get(s) ?? els.set(s, el()).get(s)!
  const env = {
    withHeld,
    DATA: { doc: 'demo' },
    KEY: 'parley:answers:demo',
    TAB: 'tab',
    $,
    localStorage: { setItem() {}, getItem: () => null, removeItem() {} },
    fetch: async (
      _url: string,
      init: { method?: string; headers: Record<string, string>; body: string },
    ) => {
      if (init?.method !== 'PUT') throw new Error('only PUT is stubbed')
      const body = JSON.parse(init.body)
      puts.push({ body, ifMatch: init.headers['if-match']! })
      return respond(puts.length, body)
    },
    timers: 0,
  }
  const h = new Function(
    'env',
    `let { DATA, KEY, TAB, $, localStorage, fetch, withHeld } = env;
    const setTimeout = () => ++env.timers, clearTimeout = () => {}, addEventListener = () => {};
    let answers = {}, hosted = true, server = true, savedAt = 0;
    const BASE = '';
    const window = {};
    const rid = () => String(Math.random());
    ${HELPERS}
    ${SYNC_JS}
    return {
      mergeAnswers, unmoved, sendAnswers,
      get answers() { return answers }, set answers(v) { answers = v },
      setServer(copy, version) { serverCopy = copy; serverVersion = version },
    };`,
  )(env)
  return Object.assign(h, { puts, timers: () => env.timers, persist: $('#persist') })
}

const merge = harness().mergeAnswers
const T = '2026-10-17T00:00:00.000Z'
const msg = (id: string, from = 'reviewer', text = id) => ({ id, from, text, at: T })
const comment = (id: string, replies?: Json[]) => ({
  id,
  node: 'p1',
  text: id,
  at: T,
  sent: T,
  replies,
})
const answers = (over: Json = {}) => ({
  doc: 'demo',
  updated: T,
  verdict: 'reviewing',
  comments: [],
  choices: {},
  ...over,
})
const pick = (o: string, tab = 'A') => ({ selected: [o], at: T, tab })

describe('mergeAnswers', () => {
  test('who the server stamped is not an edit: an answer changed here still lands', () => {
    const who = { id: 'u-kimkim', name: 'Kim' }
    const base = answers({ choices: { q1: { ...pick('a'), who } } })
    const mine = answers({ choices: { q1: pick('b') } })
    const theirs = answers({ choices: { q1: { ...pick('a'), who } } })
    const out = merge(base, mine, theirs) as {
      choices: Record<string, { selected: string[]; who?: unknown }>
    }
    expect(out.choices['q1']!.selected).toEqual(['b'])
    expect(out.choices['q1']!.who).toEqual(who)
  })
  test('a follow-up whose 200 was lost is not added twice when the save is sent again', () => {
    const base = answers({ comments: [comment('c1', [msg('r1')])] })
    const mine = answers({ comments: [comment('c1', [msg('r1'), msg('r2')])] })
    const theirs = answers({ comments: [comment('c1', [msg('r1'), msg('r2')])] })
    const out = merge(base, mine, theirs)
    expect(out.comments[0].replies.map((m: Json) => m.id)).toEqual(['r1', 'r2'])
  })

  test('a follow-up added here goes after the agent reply that landed meanwhile', () => {
    const base = answers({ comments: [comment('c1', [msg('r1')])] })
    const mine = answers({ comments: [comment('c1', [msg('r1'), msg('r2')])] })
    const theirs = answers({ comments: [comment('c1', [msg('r1'), msg('a1', 'agent')])] })
    expect(merge(base, mine, theirs).comments[0].replies.map((m: Json) => m.id)).toEqual([
      'r1',
      'a1',
      'r2',
    ])
  })

  test('a thread removed in a stale tab stays when it got a reply that tab never showed', () => {
    const base = answers({ comments: [comment('c1', [msg('r1')])] })
    const mine = answers({ comments: [] })
    const theirs = answers({ comments: [comment('c1', [msg('r1'), msg('a1', 'agent')])] })
    expect(merge(base, mine, theirs).comments.map((c: Json) => c.id)).toEqual(['c1'])
  })

  test('a thread removed here with nothing new on it is removed', () => {
    const base = answers({ comments: [comment('c1', [msg('r1')]), comment('c2')] })
    const mine = answers({ comments: [comment('c2')] })
    const theirs = answers({ comments: [comment('c1', [msg('r1')]), comment('c2')] })
    expect(merge(base, mine, theirs).comments.map((c: Json) => c.id)).toEqual(['c2'])
  })

  test('a thread removed elsewhere and replied here comes back with the reply', () => {
    const base = answers({ comments: [comment('c1')] })
    const mine = answers({ comments: [comment('c1', [msg('r1')])] })
    const out = merge(base, mine, answers())
    expect(out.comments.map((c: Json) => [c.id, c.replies.length])).toEqual([['c1', 1]])
  })

  test('comments added in two tabs are both kept', () => {
    const out = merge(
      answers(),
      answers({ comments: [comment('cA')] }),
      answers({ comments: [comment('cB')] }),
    )
    expect(out.comments.map((c: Json) => c.id)).toEqual(['cB', 'cA'])
  })

  test('answers to different questions in two tabs are both kept', () => {
    const out = merge(
      answers(),
      answers({ choices: { q1: pick('a') } }),
      answers({ choices: { q2: pick('b', 'B') } }),
    )
    expect(Object.keys(out.choices).sort()).toEqual(['q1', 'q2'])
  })

  test('the same question answered in two tabs: the later save wins', () => {
    const out = merge(
      answers(),
      answers({ choices: { q1: pick('a') } }),
      answers({ choices: { q1: pick('b', 'B') } }),
    )
    expect(out.choices.q1).toMatchObject({ selected: ['a'], tab: 'A' })
  })

  test('a stale tab re-answering stamps its own tab, so the server keeps the other answer', () => {
    const base = answers({ choices: { q1: pick('a') } })
    const theirs = answers({ choices: { q1: pick('b', 'B') } })
    const out = merge(base, answers({ choices: { q1: pick('c') } }), theirs)
    expect(out.choices.q1).toMatchObject({ selected: ['c'], tab: 'A' })
  })

  test('a reopen here wins over an answer saved elsewhere, and keeps their thread', () => {
    const base = answers({ choices: { q1: pick('a') } })
    const reopened = { selected: [], at: T, tab: 'A', reopened: { at: T, revision: 1 } }
    const theirs = answers({
      choices: { q1: { ...pick('b', 'B'), replies: [msg('a1', 'agent')] } },
    })
    const out = merge(base, answers({ choices: { q1: reopened } }), theirs)
    expect(out.choices.q1).toMatchObject({ selected: [], reopened: { at: T }, tab: 'A' })
    expect(out.choices.q1.replies.map((m: Json) => m.id)).toEqual(['a1'])
  })

  test('an answer here wins over a reopen elsewhere only in the fields it changed', () => {
    const base = answers({ choices: { q1: pick('a') } })
    const theirs = answers({
      choices: { q1: { selected: [], at: T, tab: 'B', reopened: { at: T } } },
    })
    const out = merge(base, answers({ choices: { q1: { ...pick('b'), note: 'why' } } }), theirs)
    // The reopen stays: this tab did not touch it, and the server drops it once the agent settles it.
    expect(out.choices.q1).toMatchObject({ selected: ['b'], note: 'why', reopened: { at: T } })
  })

  test('seen marks: this page’s changes are laid over theirs, theirs are kept', () => {
    const base = answers({ seen: { q1: 'h1', q2: 'h2' } })
    const mine = answers({ seen: { q1: 'h1b', q2: 'h2' } })
    const theirs = answers({ seen: { q1: 'h1', q2: 'h2c', q3: 'h3' } })
    expect(merge(base, mine, theirs).seen).toEqual({ q1: 'h1b', q2: 'h2c', q3: 'h3' })
  })

  test('seen-reply marks: a reply seen in either copy stays seen', () => {
    const base = answers({ seenReplies: { r1: T } })
    const mine = answers({ seenReplies: { r1: T, r2: T } })
    const theirs = answers({ seenReplies: { r1: T, r3: T } })
    expect(Object.keys(merge(base, mine, theirs).seenReplies).sort()).toEqual(['r1', 'r2', 'r3'])
    // A replayed copy keeps its marks: they are only ever added, so none needs a reset.
    expect(Object.keys(harness().unmoved(base, mine, theirs).seenReplies).sort()).toEqual([
      'r1',
      'r2',
    ])
  })

  test('checklist states: each item on its own, the one set here wins on that item', () => {
    const st = (state: string, at = T) => ({ state, at })
    const base = answers({ checks: { a: st('todo') } })
    const mine = answers({ checks: { a: st('done', 'm'), b: st('doing', 'm') } })
    const theirs = answers({ checks: { a: st('blocked', 't'), c: st('done', 't') } })
    expect({ ...merge(base, mine, theirs).checks }).toEqual({
      a: st('done', 'm'),
      b: st('doing', 'm'),
      c: st('done', 't'),
    })
    // A replayed copy: an item another writer set since base goes back to base; the rest stays.
    expect({ ...harness().unmoved(base, mine, theirs).checks }).toEqual({
      a: st('todo'),
      b: st('doing', 'm'),
    })
  })

  test('a verdict given here is kept over theirs; fields it did not touch are theirs', () => {
    const base = answers()
    const mine = answers({ verdict: 'approved', finished: T, summary: 'ok' })
    const theirs = answers({ agentReadAt: T, roundStartedAt: T })
    expect(merge(base, mine, theirs)).toMatchObject({
      verdict: 'approved',
      finished: T,
      summary: 'ok',
      agentReadAt: T,
      roundStartedAt: T,
    })
  })

  test('reserved names as question ids are plain keys, and the maps have no prototype', () => {
    const keys = ['constructor', '__proto__', 'toString']
    const map = (v: (k: string) => Json) =>
      JSON.parse(`{${keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(v(k))}`).join(',')}}`)
    const base = answers()
    const mine = JSON.parse(JSON.stringify(answers()))
    mine.choices = map(() => pick('a'))
    mine.seen = map((k) => `h-${k}`)
    const theirs = answers({ choices: { q2: pick('b', 'B') }, seen: { q2: 'h' } })
    const out = merge(base, mine, theirs)
    expect(Object.getPrototypeOf(out.choices)).toBe(null)
    expect(Object.getPrototypeOf(out.seen)).toBe(null)
    expect(Object.keys(out.choices).sort()).toEqual([...keys, 'q2'].sort())
    for (const k of keys) {
      expect(Object.hasOwn(out.choices, k)).toBe(true)
      expect(out.seen[k]).toBe(`h-${k}`)
    }
  })
})

describe('a copy kept from an earlier page load', () => {
  const h = harness()
  /** What the next load sends: the copy's edits the server has not changed since base. */
  const replay = (base: Json, mine: Json, theirs: Json) =>
    h.mergeAnswers(base, h.unmoved(base, mine, theirs), theirs)
  const note = (text: string, over: Json = {}) => ({ selected: [], note: text, at: T, ...over })

  test('an agent reply on the same question keeps the offline edit and the reply', () => {
    const base = answers({ choices: { why: note('draft', { sent: T }) } })
    const mine = answers({ choices: { why: note('draft, finished offline', { sent: T }) } })
    const theirs = answers({
      choices: { why: note('draft', { sent: T, replies: [msg('a1', 'agent')] }) },
    })
    const out = replay(base, mine, theirs).choices.why
    expect(out.note).toBe('draft, finished offline')
    expect(out.replies.map((m: Json) => m.id)).toEqual(['a1'])
  })

  test('an agent reply on a comment keeps the offline edit to its text', () => {
    const base = answers({ comments: [comment('c1')] })
    const mine = answers({ comments: [{ ...comment('c1'), text: 'edited offline' }] })
    const theirs = answers({ comments: [comment('c1', [msg('a1', 'agent')])] })
    const out = replay(base, mine, theirs).comments[0]
    expect(out.text).toBe('edited offline')
    expect(out.replies.map((m: Json) => m.id)).toEqual(['a1'])
  })

  test('a comment edited elsewhere since base keeps that edit, and comes back if removed here', () => {
    const base = answers({ comments: [comment('c1'), comment('c2')] })
    const mine = answers({ comments: [{ ...comment('c1'), text: 'mine' }] })
    const theirs = answers({
      comments: [
        { ...comment('c1'), text: 'theirs' },
        { ...comment('c2'), text: 'theirs too' },
      ],
    })
    const out = replay(base, mine, theirs).comments
    expect(out.map((c: Json) => [c.id, c.text])).toEqual([
      ['c1', 'theirs'],
      ['c2', 'theirs too'],
    ])
  })

  test('a verdict given offline is sent when the server has not moved it', () => {
    const base = answers()
    const mine = answers({ verdict: 'changes-requested', finished: T, summary: 'fix it' })
    const out = replay(base, mine, answers({ agentReadAt: T }))
    expect(out).toMatchObject({ verdict: 'changes-requested', summary: 'fix it', agentReadAt: T })
  })

  test('a new round since base drops the whole verdict, though the verdict matches base again', () => {
    const base = answers()
    const mine = answers({
      verdict: 'changes-requested',
      finished: T,
      summary: 'fix it',
      blocking: ['q1'],
    })
    const theirs = answers({ roundStartedAt: '2026-10-17T01:00:00.000Z' })
    const out = replay(base, mine, theirs)
    expect(out.verdict).toBe('reviewing')
    expect(out.finished).toBeUndefined()
    expect(out.summary).toBeUndefined()
    expect(out.blocking).toBeUndefined()
    expect(out.roundStartedAt).toBe('2026-10-17T01:00:00.000Z')
  })

  test('finished: false against a missing finished is not a verdict move', () => {
    const base = answers()
    const mine = answers({ verdict: 'changes-requested', finished: T, summary: 'fix it' })
    const out = replay(base, mine, answers({ finished: false }))
    expect(out).toMatchObject({ verdict: 'changes-requested', summary: 'fix it', finished: T })
  })

  test('the stamps the server adds do not count as an edit elsewhere', () => {
    const base = answers({ choices: { why: note('first', { at: 'page time', tab: 'A' }) } })
    const mine = answers({ choices: { why: note('first and more', { tab: 'A' }) } })
    const theirs = answers({ choices: { why: note('first', { at: 'server time', tab: 'B' }) } })
    expect(replay(base, mine, theirs).choices.why.note).toBe('first and more')
  })

  test('a flag is compared as set or unset: a new send time is not an edit', () => {
    const base = answers({ choices: { why: note('asked', { sent: 'page time' }) } })
    const mine = answers({ choices: { why: note('asked again', { sent: 'page time' }) } })
    const theirs = answers({ choices: { why: note('asked', { sent: 'server time' }) } })
    expect(replay(base, mine, theirs).choices.why.note).toBe('asked again')
  })
})

describe('sendAnswers', () => {
  const stale = (n: number) =>
    new Response(JSON.stringify(answers({ seen: { q9: `v${n}` } })), {
      status: 409,
      headers: { etag: `"v${n}"` },
    })

  test('a ninth 409 in a row fails the save: kept in this browser, retried later', async () => {
    const h = harness((n) => stale(n))
    h.answers = answers({ choices: { q1: pick('a') } })
    h.setServer(answers(), '"v0"')
    expect(await h.sendAnswers()).toBe(false)
    expect(h.puts.length).toBe(9)
    // Each try is sent with the version the 409 before it brought back, and keeps the edit.
    expect(h.puts.map((p) => p.ifMatch)).toEqual(Array.from({ length: 9 }, (_, i) => `"v${i}"`))
    expect(h.puts.every((p) => p.body.choices.q1.selected[0] === 'a')).toBe(true)
    expect(h.persist.textContent).toBe('saved in this browser')
    expect(h.timers()).toBeGreaterThan(0)
  })

  test('a 503 (the server could not get the lock in time) fails the save and retries later', async () => {
    const h = harness(() => new Response('locked', { status: 503 }))
    h.answers = answers({ choices: { q1: pick('a') } })
    h.setServer(answers(), '"v0"')
    expect(await h.sendAnswers()).toBe(false)
    expect(h.puts.length).toBe(1)
    expect(h.persist.textContent).toBe('saved in this browser')
    expect(h.timers()).toBeGreaterThan(0)
  })

  test('saved twice from a stale copy with reserved names in choices and seen, both keep them', async () => {
    const reserved = JSON.parse(
      '{"constructor":{"selected":["a"],"at":"t"},"__proto__":{"selected":["b"],"at":"t"}}',
    )
    const seen = JSON.parse('{"constructor":"hc","__proto__":"hp"}')
    let stored = answers()
    const h = harness((n, body) => {
      // Odd tries are stale: another tab saved. Even ones are taken as they are.
      if (n % 2 === 1)
        return new Response(JSON.stringify({ ...stored, comments: [comment(`other${n}`)] }), {
          status: 409,
          headers: { etag: `"s${n}"` },
        })
      stored = body
      return new Response(JSON.stringify(body), { status: 200, headers: { etag: `"ok${n}"` } })
    })
    const mine = JSON.parse(JSON.stringify(answers()))
    mine.choices = reserved
    mine.seen = seen
    h.answers = mine
    h.setServer(answers(), '"v0"')
    expect(await h.sendAnswers()).toBe(true)
    // A second edit, saved from the copy the first save left, which another tab has since passed.
    h.answers.choices.q1 = pick('a')
    h.setServer(answers(), '"v0"')
    expect(await h.sendAnswers()).toBe(true)
    for (const body of [h.puts[1]!.body, h.puts[3]!.body]) {
      expect(Object.keys(body.choices).sort()).toEqual(
        [...(body === h.puts[3]!.body ? ['q1'] : []), '__proto__', 'constructor'].sort(),
      )
      expect(Object.keys(body.seen).sort()).toEqual(['__proto__', 'constructor'])
    }
    expect(Object.getPrototypeOf(h.answers.choices)).toBe(null)
    expect(h.answers.choices['__proto__'].selected).toEqual(['b'])
    expect(h.answers.seen.constructor).toBe('hc')
  })
})

test('after a 409, a page with nothing to send stops, but a draft whose deletion can be undone is sent', async () => {
  const theirs = answers({ summary: 'repaired' })
  const respond = (n: number, body: Json) =>
    n === 1
      ? Response.json(theirs, { status: 409, headers: { etag: '"2"' } })
      : Response.json(body, { headers: { etag: '"3"' } })
  const idle = harness(respond)
  idle.answers = answers()
  idle.setServer(answers(), '"1"')
  expect(await idle.sendAnswers()).toBe(true)
  expect(idle.puts.length).toBe(1)
  expect(idle.answers.summary).toBe('repaired')

  const held = harness(respond, (a) => ({ ...a, comments: [...a.comments, comment('draft')] }))
  held.answers = answers()
  held.setServer(answers(), '"1"')
  expect(await held.sendAnswers()).toBe(true)
  expect(held.puts.map((p) => p.body.comments.length)).toEqual([1, 1])
  expect(held.puts[1]!.body.summary).toBe('repaired')
})
