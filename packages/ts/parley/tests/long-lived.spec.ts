/**
 * A long-lived document in a real browser: the agent edits matrix cell states and plan task
 * statuses in the file, with or without raising `revision`, while the reviewer's answers, seen
 * markers on questions and Seen marks on threads stay. Checked on the open page (the live update
 * from `parley serve`) and after a reload. A reworded question is the one edit that does change
 * an answer's standing. Runs under `@playwright/test`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { allQuestions } from '../src/lib/answers.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  evaluate<T>(js: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const OPTIONS = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
]
const SENT = '2026-10-18T00:00:00.000Z'
const REPLIED = '2026-10-18T00:05:00.000Z'

const tracker = (
  o: {
    revision?: number
    cell?: 'valid' | 'warn'
    task?: 'todo' | 'doing' | 'done'
    order?: string
  } = {},
): ParleyDoc =>
  ({
    id: 'tracker',
    title: 'Release tracker',
    created: '2026-10-01',
    ...(o.revision ? { revision: o.revision } : {}),
    blocks: [
      {
        type: 'matrix',
        id: 'status',
        rows: [
          { id: 'lib-a', title: 'Library A' },
          { id: 'lib-b', title: 'Library B' },
        ],
        columns: [
          { id: 'docs', title: 'Docs' },
          { id: 'tests', title: 'Tests' },
        ],
        cells: [
          { row: 'lib-a', column: 'docs', state: o.cell ?? 'warn', reason: 'Readme is thin' },
          { row: 'lib-a', column: 'tests', state: 'valid' },
          { row: 'lib-b', column: 'docs', state: 'valid' },
          { row: 'lib-b', column: 'tests', state: 'valid' },
        ],
      },
      {
        type: 'plan',
        id: 'steps',
        phases: [
          {
            id: 'ship',
            title: 'Ship',
            workstreams: [
              {
                id: 'ws',
                title: 'Release',
                tasks: [
                  { id: 'tag', title: 'Tag it', status: o.task ?? 'todo' },
                  { id: 'publish', title: 'Publish it', status: 'todo' },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'question',
        id: 'asks',
        questions: [
          { id: 'order', kind: 'single', prompt: o.order ?? 'Which first?', options: OPTIONS },
          { id: 'tag-q', kind: 'single', prompt: 'Tag now?', options: OPTIONS, about: 'tag' },
          { id: 'looked', kind: 'single', prompt: 'Looked at only?', options: OPTIONS },
        ],
      },
    ],
  }) as ParleyDoc

const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}
const PERSIST = `document.querySelector('#persist').textContent === 'saved to server'`
const cellClass = `document.querySelector('#left tr[data-node="lib-a"] td.cell').className`
const taskClass = `document.querySelector('#left [data-node="tag"]').className`
const opt = (q: string, v: string) => `input[data-question="${q}"][value="${v}"]`

test.describe('long-lived documents', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  let browser: Browser
  const write = (d: ParleyDoc) => writeFileSync(join(dir, 'tracker.json'), JSON.stringify(d))
  const file = () => join(dir, 'tracker.answers.json')
  const onDisk = () => JSON.parse(readFileSync(file(), 'utf8')) as Answers
  const hash = (id: string) => questionHash(allQuestions(tracker()).find((q) => q.id === id)!)

  /** An agent-written thread each side can mark seen, a stored seen marker, nothing answered. */
  const seed = (): Answers =>
    ({
      ...emptyAnswers('tracker'),
      seen: { looked: hash('looked') },
      comments: [
        {
          id: 'c1',
          node: 'lib-a',
          text: 'Is the readme enough?',
          at: SENT,
          sent: SENT,
          replies: [{ id: 'r1', from: 'agent', text: 'Rewritten.', at: REPLIED }],
        },
      ],
    }) as Answers
  const open = async () => {
    const page = cspSafe(await browser.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/tracker`)
    await page.waitForFunction(PERSIST)
    return page
  }

  test.beforeAll(async () => {
    test.setTimeout(30000)
    browser = (await chromium.launch()) as unknown as Browser
    base = mkdtempSync(join(tmpdir(), 'parley-long-lived-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    write(tracker())
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.beforeEach(() => {
    write(tracker())
    writeFileSync(file(), JSON.stringify(seed()))
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    if (base) rmSync(base, { recursive: true, force: true })
  })

  /** What must outlive an agent edit: the answers, the question seen markers and the reviewer's Seen mark. */
  const kept = (a: Answers) => ({
    order: a.choices.order?.selected,
    tagQ: a.choices['tag-q']?.selected,
    seen: a.seen,
    ack: a.comments[0]?.reviewerAck ? 'marked' : 'none',
  })

  /** Answer, mark the thread seen, and return what the file holds. */
  async function review(page: Page) {
    await page.evaluate(`document.querySelector('${opt('order', 'a')}').click()`)
    await page.evaluate(`document.querySelector('${opt('tag-q', 'b')}').click()`)
    await page.evaluate(`document.querySelector('[data-ack-comment="c1"]').click()`)
    await until(() => {
      const a = onDisk()
      return !!a.choices.order && !!a.choices['tag-q'] && !!a.comments[0]!.reviewerAck
    })
    const a = onDisk()
    expect(kept(a)).toEqual({
      order: ['a'],
      tagQ: ['b'],
      seen: expect.objectContaining({ looked: hash('looked'), order: hash('order') }),
      ack: 'marked',
    })
    return a
  }
  /** The page shows the stored state: answers picked, the thread marked. */
  const showsReview = (page: Page) =>
    page.waitForFunction(
      `document.querySelector('${opt('order', 'a')}').checked
        && document.querySelector('${opt('tag-q', 'b')}').checked
        && document.querySelector('[data-ack-comment="c1"]').getAttribute('aria-pressed') === 'true'`,
    )
  const edited = async (page: Page, doc: ParleyDoc) => {
    write(doc)
    await page.waitForFunction(
      `${cellClass}.includes('valid') && ${taskClass}.includes('done')`,
      undefined,
      { timeout: 20000 },
    )
  }

  for (const [name, revision] of [
    ['without a revision bump', undefined],
    ['with a revision bump', 2],
  ] as const) {
    test(`matrix and plan status edits ${name} keep answers, seen markers and Seen marks`, async () => {
      test.setTimeout(60000)
      const page = await open()
      expect(await page.evaluate<string>(cellClass)).toContain('warn')
      expect(await page.evaluate<string>(taskClass)).toContain('todo')
      const before = await review(page)
      const stamp = before.updated

      // Live: the open page takes the edit in place.
      await edited(
        page,
        tracker({ cell: 'valid', task: 'done', ...(revision ? { revision } : {}) }),
      )
      await showsReview(page)
      await sleep(500)
      expect(kept(onDisk())).toEqual(kept(before))
      expect(onDisk().choices.order!.selected).toEqual(['a'])
      // The page wrote nothing for an edit the reviewer did not make.
      expect(onDisk().updated).toBe(stamp)

      // Reload: a fresh page on the edited file.
      await page.reload()
      await page.waitForFunction(PERSIST)
      expect(await page.evaluate<string>(cellClass)).toContain('valid')
      expect(await page.evaluate<string>(taskClass)).toContain('done')
      await showsReview(page)
      expect(kept(onDisk())).toEqual(kept(before))
      // Not out of date: no pill on any question.
      expect(await page.evaluate<number>(`document.querySelectorAll('.q-pill').length`)).toBe(0)

      // A second edit of the same kind, on the reloaded page.
      await edited(
        page,
        tracker({ cell: 'valid', task: 'done', ...(revision ? { revision: revision + 1 } : {}) }),
      )
      await showsReview(page)
      expect(kept(onDisk())).toEqual(kept(before))
    })
  }

  for (const revision of [undefined, 2]) {
    test(`a reworded question marks only its own answer out of date ${revision ? 'with' : 'without'} a revision bump`, async () => {
      test.setTimeout(60000)
      const page = await open()
      await review(page)
      write(
        tracker({
          ...(revision ? { revision } : {}),
          cell: 'valid',
          task: 'done',
          order: 'Which should go first?',
        }),
      )
      await page.waitForFunction(`document.querySelector('.q-pill.out-of-date')`, undefined, {
        timeout: 20000,
      })
      expect(
        await page.evaluate<number>(`document.querySelectorAll('.q-pill.out-of-date').length`),
      ).toBe(1)
      // The other answer and the thread mark stay, and the stored answer is not rewritten.
      const a = onDisk()
      expect(a.choices.order!.selected).toEqual(['a'])
      expect(a.choices['tag-q']!.selected).toEqual(['b'])
      expect(a.comments[0]!.reviewerAck).toBeTruthy()
    })
  }
})
