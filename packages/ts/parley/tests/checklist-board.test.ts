/**
 * The checklist `board` layout (check, render, markdown) and the states a reader sets on the page:
 * recorded with who set it, laid over the document for every reader, listed to the agent until the
 * document holds them, and written in with `parley set`.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { captureContext } from '@osdlc/cli-tool'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import * as checklist from '../src/blocks/checklist.ts'
import type { ChecklistBlock, ChecklistItem } from '../src/blocks/types.ts'
import { main as answersMain } from '../src/commands/answers.ts'
import { set } from '../src/commands/edit.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { answersOp } from '../src/lib/answers-op.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import { overlayChecks, pendingChecks, recordChecks } from '../src/lib/checks.ts'
import { checkDoc, type ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { renameIdentity } from '../src/lib/identity.ts'
import { stampWho } from '../src/lib/who.ts'
import { noIds } from './md-ids.ts'

const it = (id: string, over: Partial<ChecklistItem> = {}): ChecklistItem => ({
  id,
  title: `Item ${id}`,
  ...over,
})
const flat = (...items: ChecklistItem[]): ChecklistBlock => ({
  id: 'c',
  type: 'checklist',
  layout: 'board',
  items,
})
const grouped = (): ChecklistBlock => ({
  id: 'c',
  type: 'checklist',
  layout: 'board',
  groups: [
    {
      id: 'g1',
      title: 'Alpha',
      items: [it('a', { state: 'done', owner: 'Ana', evidence: 'x.ts' }), it('b')],
    },
    { id: 'g2', title: 'Beta', items: [it('c', { state: 'skip' }), it('d', { state: 'blocked' })] },
  ],
})
const doc = (b: ChecklistBlock): ParleyDoc => ({
  id: 'demo',
  title: 'Demo',
  created: '2026-11-04',
  blocks: [b],
})
const empty = (over: Partial<Answers> = {}): Answers => ({
  doc: 'demo',
  updated: '2026-11-04T00:00:00.000Z',
  verdict: 'reviewing',
  comments: [],
  choices: {},
  ...over,
})
/** The cards of one column of a rendered board, by item id. */
const column = (html: string, state: string) =>
  [
    ...(html.split(`aria-label="${state}: `)[1]?.split('</section>')[0] ?? '').matchAll(
      /ck-card" data-node="([^"]+)"/g,
    ),
  ].map((m) => m[1])

describe('board layout', () => {
  test('check takes a board of items or of groups, and names board in a bad layout', () => {
    expect(checkDoc(doc(flat(it('a'))))).toEqual([])
    expect(checkDoc(doc(grouped()))).toEqual([])
    expect(checklist.check({ ...flat(it('a')), layout: 'wall' as never }, 'at')).toEqual([
      'at: `layout` must be list, progress or board',
    ])
  })

  test('a column per state with its count; cards show title, owner and evidence; skip folds', () => {
    const { left, sections } = checklist.render(
      flat(
        it('a', { state: 'done', owner: 'Ana', evidence: 'x.ts' }),
        it('b', { state: 'doing' }),
        it('c'),
        it('d', { state: 'skip' }),
      ),
    )
    expect(column(left, 'todo')).toEqual(['c'])
    expect(column(left, 'doing')).toEqual(['b'])
    expect(column(left, 'blocked')).toEqual([])
    expect(column(left, 'done')).toEqual(['a'])
    for (const s of ['todo', 'doing', 'blocked', 'done'])
      expect(left).toContain(`<section class="ck-col" aria-label="${s}: `)
    // The state is the word with its glyph, never colour alone.
    expect(left).toContain('<span class="chip st-done">✔︎ done</span>')
    expect(left).toContain('<span class="chip">Ana</span>')
    expect(left).toContain('<code>x.ts</code>')
    expect(left).toMatch(
      /<details class="ck-skipped"><summary>– 1 skipped<\/summary>.*data-node="d"/,
    )
    expect(left).toContain('Total: 33% done')
    expect(sections.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  test('with groups: each card carries its group, and each group keeps its bar', () => {
    const { left, sections } = checklist.render(grouped())
    expect(left).toMatch(
      /data-node="a"><div class="chips"><span class="chip st-done">✔︎ done<\/span><span class="chip ck-grp">Alpha<\/span>/,
    )
    expect(left).toContain('aria-label="Alpha: 50% done')
    expect(left).toContain('aria-label="Beta: 0% done')
    expect(left).toContain('aria-label="Total: 33% done')
    expect(column(left, 'blocked')).toEqual(['d'])
    // The group rows of the list layout are not drawn; the board shows the items.
    expect(left).not.toContain('class="row ck-item"')
    expect(sections.map((s) => s.id)).toEqual(['g1', 'a', 'b', 'g2', 'c', 'd'])
  })

  test('no skipped item, no fold', () => {
    expect(checklist.render(flat(it('a'))).left).not.toContain('ck-skipped')
  })

  test('markdown: a section per state that has items, skipped last, the group in each note', () => {
    expect(noIds(checklist.markdown(grouped()))).toContain(
      [
        '### todo (1)',
        '',
        '- [ ] Item b _(Alpha)_',
        '',
        '### blocked (1)',
        '',
        '- [ ] Item d _(blocked · Beta)_',
        '',
        '### done (1)',
        '',
        '- [x] Item a _(Alpha · Ana · `x.ts`)_',
        '',
        '### skip (1)',
        '',
        '- [ ] Item c _(skip · Beta)_',
      ].join('\n'),
    )
    expect(noIds(checklist.markdown(grouped()))).toContain('| Group | Done | Items | Target |')
    expect(noIds(checklist.markdown(flat(it('a', { state: 'doing' }))))).toBe(
      '0 of 1 done\n\n### doing (1)\n\n- [ ] Item a _(doing)_',
    )
  })
})

describe('states a reader sets', () => {
  const now = new Date('2026-11-04T10:00:00.000Z')
  const later = new Date('2026-11-04T11:00:00.000Z')

  test('recordChecks stamps a new state with the state the document held, and keeps the last', () => {
    const d = doc(flat(it('a'), it('b', { state: 'doing' })))
    const first = recordChecks(
      empty(),
      empty({ checks: { a: { state: 'done', from: '', at: 'p' } } }),
      d,
      now,
    )
    expect(first).toEqual({ a: { state: 'done', from: 'todo', at: now.toISOString() } })
    const stored = empty({ checks: { a: { ...first!.a!, who: { id: 'u-1', name: 'Kim' } } } })
    // Carried over unchanged (same `at`): kept as stored. Set again: the old one goes to history.
    expect(recordChecks(stored, stored, d, later)).toEqual(stored.checks)
    const again = recordChecks(
      stored,
      empty({ checks: { a: { state: 'skip', from: 'todo', at: 'p2' } } }),
      d,
      later,
    )
    expect(again!.a).toEqual({
      state: 'skip',
      from: 'todo',
      at: later.toISOString(),
      history: [
        { state: 'done', from: 'todo', at: now.toISOString(), who: { id: 'u-1', name: 'Kim' } },
      ],
    })
    // Not a checklist item, or not a state: refused, and a stored one stays.
    expect(
      recordChecks(
        stored,
        empty({
          checks: {
            zz: { state: 'done', from: '', at: 'p' },
            a: { state: 'wip', from: '', at: 'p' },
          },
        }),
        d,
        later,
      ),
    ).toEqual(stored.checks)
    // A page that never saw a check does not drop it.
    expect(recordChecks(stored, empty(), d, later)).toEqual(stored.checks)
  })

  test('stampWho names who set a state, and keeps it on one carried over', () => {
    const prev = empty()
    const next = empty({ checks: { a: { state: 'done', from: 'todo', at: 't1' } } })
    stampWho(prev, next, { id: 'u-1', name: 'Kim' })
    expect(next.checks!.a!.who).toEqual({ id: 'u-1', name: 'Kim' })
    const after = structuredClone(next)
    stampWho(next, after, { id: 'u-2', name: 'Sam' })
    expect(after.checks!.a!.who).toEqual({ id: 'u-1', name: 'Kim' })
  })

  test('the overlay shows a state while the document holds `from`; the agent’s later write wins', () => {
    const checks = { a: { state: 'done', from: 'todo', at: 't', who: { id: 'u', name: 'Kim' } } }
    const d = doc(flat(it('a'), it('b')))
    const shown = overlayChecks(d, checks)
    expect(d.blocks[0]).toEqual(flat(it('a'), it('b')))
    const html = checklist.render(shown.blocks[0] as ChecklistBlock).left
    expect(html).toContain('<span class="chip st-done" title="Set to done by Kim">✔︎ done</span>')
    expect(column(html, 'done')).toEqual(['a'])
    expect(pendingChecks(d, empty({ checks }))).toEqual([
      { item: 'a', state: 'done', from: 'todo', at: 't', by: 'Kim' },
    ])
    // The agent wrote the state in: nothing pending, and the page shows the document's state.
    const written = doc(flat(it('a', { state: 'done' }), it('b')))
    expect(pendingChecks(written, empty({ checks }))).toEqual([])
    // The agent wrote another state: it shows, and the reader's gives way.
    const moved = doc(flat(it('a', { state: 'blocked' }), it('b')))
    const over = overlayChecks(moved, checks).blocks[0] as ChecklistBlock
    expect(over.items![0]!.state).toBe('blocked')
    expect(pendingChecks(moved, empty({ checks }))).toEqual([])
    // No checks: the same document, not a copy.
    expect(overlayChecks(d, undefined)).toBe(d)
  })

  test('the answers shape takes checks, and the log carries one as a keyed change', () => {
    const a = empty({ checks: { a: { state: 'done', from: 'todo', at: 't' } } })
    expect(answersProblem(a)).toBeUndefined()
    expect(answersProblem({ ...a, checks: { a: { state: 1, at: 't' } } })).toBe(
      '"checks" "a" "state" must be a string',
    )
    expect(answersOp(empty(), a)).toEqual({ m: { checks: { a: a.checks!.a } } })
  })
})

describe('through the server and the agent CLI', () => {
  let dir: string
  let s: Server
  let base: string
  const file = () => join(dir, 'docs', 'parley')
  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-board-')))
    mkdirSync(join(dir, '.git'))
    mkdirSync(file(), { recursive: true })
    writeFileSync(join(file(), 'demo.json'), JSON.stringify(doc(grouped())))
    renameIdentity(dir, 'Kim', true)
    s = startServer({ dir: file(), port: 0 })
    base = `http://127.0.0.1:${await s.ready}`
  })
  afterAll(async () => {
    await s.close()
    rmSync(dir, { recursive: true, force: true })
  })
  async function put(a: Answers) {
    const cur = await fetch(`${base}/a/demo`)
    const r = await fetch(`${base}/a/demo`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': cur.headers.get('etag')! },
      body: JSON.stringify(a),
    })
    expect(r.status).toBe(200)
    return (await r.json()) as Answers
  }
  const page = async () => (await fetch(`${base}/d/demo`)).text()
  const run = async (
    main: (argv: string[], ctx: never) => number | Promise<number>,
    args: string[],
  ) => {
    const ctx = captureContext({ cwd: dir, env: {} })
    const code = await main(args, ctx as never)
    return { code, out: ctx.io.out }
  }

  test('a state set on the page is stored with who set it, shown to every reader, and listed to the agent', async () => {
    expect(column(await page(), 'todo')).toEqual(['b'])
    const saved = await put(empty({ checks: { b: { state: 'doing', from: '', at: 'page' } } }))
    expect(saved.checks!.b).toMatchObject({ state: 'doing', from: 'todo', who: { name: 'Kim' } })
    // Another reader loads the page: the item is in the doing column, with who moved it.
    const html = await page()
    expect(column(html, 'doing')).toEqual(['b'])
    expect(column(html, 'todo')).toEqual([])
    expect(html).toContain('title="Set to doing by Kim"')
    // The document file is not touched; the agent's digest lists the state and the command.
    const raw = () => JSON.parse(readFileSync(join(file(), 'demo.json'), 'utf8')) as ParleyDoc
    expect(raw().blocks[0]).toEqual(grouped())
    const text = await run(answersMain, ['demo'])
    expect(text.code).toBe(0)
    expect(text.out).toContain('checklist states readers set, not in the document yet:')
    expect(text.out).toMatch(
      /\[state\] b: todo → doing, by Kim, \S+\n {4}parley set docs\/parley\/demo\.json b state=doing/,
    )
    const json = JSON.parse((await run(answersMain, ['demo', '--json'])).out)
    expect(json.stateChanges).toEqual([
      { item: 'b', state: 'doing', from: 'todo', at: saved.checks!.b!.at, by: 'Kim' },
    ])
    expect(json.next[0]).toMatchObject({ run: 'parley set docs/parley/demo.json b state=doing' })
    // The agent writes it in with one set: nothing is pending, and the page shows the same.
    expect((await run(set, ['demo', 'b', 'state=doing'])).code).toBe(0)
    expect((raw().blocks[0] as ChecklistBlock).groups![0]!.items[1]!.state).toBe('doing')
    expect(JSON.parse((await run(answersMain, ['demo', '--json'])).out).stateChanges).toEqual([])
    expect(column(await page(), 'doing')).toEqual(['b'])
  })

  test('a state for an id that is not a checklist item is not stored', async () => {
    const saved = await put(empty({ checks: { nope: { state: 'done', from: '', at: 'page' } } }))
    expect(saved.checks?.nope).toBeUndefined()
  })

  test('the download carries the states readers set', async () => {
    await put(empty({ checks: { d: { state: 'done', from: '', at: 'page2' } } }))
    const md = await (await fetch(`${base}/d/demo?download=md`)).text()
    expect(md).toMatch(/### done \(2\)[\s\S]*Item d/)
  })
})
