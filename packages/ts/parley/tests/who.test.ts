/**
 * Who wrote what: the identity of the person running parley (a project file first, then the
 * user's), the server stamping it on what the local page saves, a guest's name on what the
 * network link saves, the agent's replies as that person's agent, and the names the agent reads.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, expect, test } from 'vitest'

import { startServer, type Server } from '../src/commands/serve.ts'
import { sendAgentChange } from '../src/lib/agent-change.ts'
import { itemLine, sentItems } from '../src/lib/answers.ts'
import type { Answers } from '../src/lib/doc.ts'
import { homeIdentityFile, loadIdentity, renameIdentity } from '../src/lib/identity.ts'
import { guestWho, stampWho, whoLabel } from '../src/lib/who.ts'

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-30',
  blocks: [{ type: 'prose', id: 'p1', text: 'hi' }],
}

const empty = (): Answers => ({
  doc: 'demo',
  updated: '2026-10-30T00:00:00.000Z',
  verdict: 'reviewing',
  comments: [],
  choices: {},
})

function project(): string {
  const d = mkdtempSync(join(tmpdir(), 'parley-who-'))
  mkdirSync(join(d, '.git'))
  return d
}

test('the identity is made once in the user config, and a project file comes first', () => {
  const d = project()
  rmSync(homeIdentityFile(), { force: true })
  const made = loadIdentity(d)
  expect(made.file).toBe(homeIdentityFile())
  expect(made.id).toMatch(/^u-/)
  expect(made.name).toBeTruthy()
  expect(loadIdentity(d).id).toBe(made.id)

  const local = renameIdentity(d, '  Sam   Smith ', true)
  expect(local).toMatchObject({
    id: made.id,
    name: 'Sam Smith',
    file: join(d, '.parley', 'identity.json'),
  })
  expect(readFileSync(join(d, '.parley', '.gitignore'), 'utf8')).toBe('*\n')
  expect(loadIdentity(join(d, 'docs')).name).toBe('Sam Smith')
  expect(loadIdentity(project()).name).toBe(made.name)
  expect(() => renameIdentity(d, '   ')).toThrow('empty')
})

test('labels: your own, a name, an agent, and the fallback for items from before', () => {
  expect(whoLabel(undefined, 'reviewer')).toBe('reviewer')
  expect(whoLabel({ id: 'u-aaaaaa', name: 'Kim' }, 'x')).toBe('Kim')
  expect(whoLabel({ id: 'u-aaaaaa', name: 'Kim', agent: true }, 'x')).toBe("Kim's agent")
  expect(whoLabel({ id: 'u-aaaaaa', name: 'Kim' }, 'x', 'u-aaaaaa')).toBe('You')
  expect(whoLabel({ id: 'u-aaaaaa', name: 'Kim', agent: true }, 'x', 'u-aaaaaa')).toBe('Your agent')
})

test('a guest header is URI-encoded JSON with a valid id', () => {
  const h = (v: unknown) => encodeURIComponent(JSON.stringify(v))
  expect(guestWho(h({ id: 'g-abcdef', name: ' Zoë ' }))).toEqual({ id: 'g-abcdef', name: 'Zoë' })
  expect(guestWho(h({ id: 'g-abcdef' }))).toEqual({ id: 'g-abcdef' })
  expect(guestWho(h({ id: 'bad id!', name: 'x' }))).toBeUndefined()
  expect(guestWho('not json')).toBeUndefined()
  expect(guestWho(undefined)).toBeUndefined()
})

test('stamping marks only what is new and never takes a who from the page', () => {
  const kim = { id: 'u-kimkim', name: 'Kim' }
  const sam = { id: 'g-samsam', name: 'Sam' }
  const prev = empty()
  prev.comments.push({
    id: 'c1',
    node: 'p1',
    text: 'one',
    at: 't1',
    who: kim,
    replies: [{ id: 'm1', from: 'reviewer', text: 'r', at: 't1', who: kim }],
  })
  prev.choices['q1'] = { selected: ['a'], at: 't1', who: kim }
  const next = structuredClone(prev)
  next.comments[0]!.who = sam // a page cannot rewrite who wrote a comment
  next.comments[0]!.replies!.push(
    { id: 'm2', from: 'reviewer', text: 'mine', at: 't2', who: kim },
    { id: 'm3', from: 'agent', text: 'agent', at: 't2' },
  )
  next.comments.push({ id: 'c2', node: 'p1', text: 'two', at: 't2' })
  next.choices['q1'] = {
    selected: ['b'],
    at: 't2',
    history: [{ selected: ['a'], at: 't1' }],
  }
  stampWho(prev, next, sam)
  expect(next.comments[0]!.who).toEqual(kim)
  expect(next.comments[0]!.replies!.map((m) => m.who)).toEqual([kim, sam, undefined])
  expect(next.comments[1]!.who).toEqual(sam)
  expect(next.choices['q1']!.who).toEqual(sam)
  expect(next.choices['q1']!.history![0]!.who).toEqual(kim)

  // An answer that did not change keeps who gave it.
  const same = structuredClone(prev)
  stampWho(prev, same, sam)
  expect(same.choices['q1']!.who).toEqual(kim)
})

test('the agent reads who sent each message', () => {
  const a = empty()
  a.comments.push({
    id: 'c1',
    node: 'p1',
    text: 'from kim',
    at: 't1',
    sent: '2026-10-30T00:00:01.000Z',
    who: { id: 'u-kimkim', name: 'Kim' },
    replies: [
      {
        id: 'm1',
        from: 'reviewer',
        text: 'from sam',
        at: 't2',
        sent: '2026-10-30T00:00:02.000Z',
        who: { id: 'g-samsam', name: 'Sam' },
      },
    ],
  })
  const [item] = sentItems(a, [], 1)
  expect(item!.by).toEqual(['Kim', 'Sam'])
  expect(itemLine(item!)).toContain('[comment] c1 on p1 from Kim, Sam')
})

let dir: string
let s: Server
let base: string
beforeAll(async () => {
  dir = project()
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  renameIdentity(dir, 'Kim', true)
  s = startServer({ dir, port: 0 })
  base = `http://127.0.0.1:${await s.ready}`
})
afterAll(async () => {
  await s.close()
  rmSync(dir, { recursive: true, force: true })
})

async function put(at: string, a: Answers, headers: Record<string, string> = {}) {
  const cur = await fetch(`${at}/a/demo`, { headers })
  const r = await fetch(`${at}/a/demo`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'if-match': cur.headers.get('etag')!,
      ...headers,
    },
    body: JSON.stringify(a),
  })
  expect(r.status).toBe(200)
  return (await r.json()) as Answers
}

test('the server stamps the owner, a network guest, and the agent as the owner’s agent', async () => {
  const me = (await (await fetch(`${base}/me`)).json()) as { me: { id: string; name: string } }
  expect(me.me.name).toBe('Kim')

  const a = empty()
  a.comments.push({
    id: 'c1',
    node: 'p1',
    text: 'hello',
    at: 'x',
    sent: 'x',
    who: { id: 'g-forged', name: 'Forged' },
  })
  let saved = await put(base, a)
  expect(saved.comments[0]!.who).toEqual({ id: me.me.id, name: 'Kim' })

  const reply = await sendAgentChange(dir, 'demo', { op: 'reply', to: 'c1', text: 'ok' }, () => 1)
  expect(reply.ok).toBe(true)
  saved = (await (await fetch(`${base}/a/demo`)).json()) as Answers
  expect(saved.comments[0]!.replies![0]!.who).toEqual({ id: me.me.id, name: 'Kim', agent: true })

  // Through the network link the page names its guest; /me says it is not the owner.
  await fetch(`${base}/lan?doc=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  })
  const { port, token } = s.lan!
  const there = `http://127.0.0.1:${port}`
  const cookie = (await fetch(`${there}/d/demo?t=${token}`, { redirect: 'manual' })).headers
    .get('set-cookie')!
    .split(';')[0]!
  expect(
    ((await (await fetch(`${there}/me`, { headers: { cookie } })).json()) as { me: unknown }).me,
  ).toBeNull()
  // The network page cannot rename the owner.
  expect(
    (
      await fetch(`${there}/me`, {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: '{"name":"x"}',
      })
    ).status,
  ).toBe(403)
  const guest = encodeURIComponent(JSON.stringify({ id: 'g-samsam', name: 'Sam' }))
  saved.comments.push({ id: 'c2', node: 'p1', text: 'from sam', at: 'x', sent: 'x' })
  saved = await put(there, saved, { cookie, 'parley-who': guest })
  expect(saved.comments.map((c) => c.who?.name)).toEqual(['Kim', 'Sam'])
  await fetch(`${base}/lan?doc=demo`, { method: 'DELETE' })

  // The local page renames the owner; what was written keeps the name it had.
  const renamed = await fetch(`${base}/me`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: '{"name":"Kimberly"}',
  })
  expect(((await renamed.json()) as { me: { name: string } }).me.name).toBe('Kimberly')
  expect(existsSync(join(dir, '.parley', 'identity.json'))).toBe(true)
  expect(JSON.parse(readFileSync(join(dir, '.parley', 'identity.json'), 'utf8')).name).toBe(
    'Kimberly',
  )
})
