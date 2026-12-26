/**
 * Long inline code with no spaces, such as one-line JSON, wraps inside its box on a narrow screen:
 * in a prose block and in a table row's detail fold. It does not push the reading wider. A code
 * block's listing still keeps its lines and scrolls, and short inline code stays on one line. In the
 * conversation pane at its narrowest, a reply's words, list and inline code stay inside its thread.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread } from './panes.ts'

const LONG = `\`${JSON.stringify({ id: 'sig-create', type: 'code', title: 'createOrder', cells: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } })}\``
const DOC = {
  id: 'wrap',
  title: 'Wrap',
  created: '2026-10-23',
  blocks: [
    { type: 'prose', id: 'p1', text: `Before ${LONG} and after. Short \`code\` here.` },
    { type: 'prose', id: 'p2', text: 'A paragraph with a thread.' },
    {
      type: 'table',
      id: 't1',
      columns: [
        { id: 'a', title: 'A' },
        ...['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'].map((id) => ({
          id,
          title: `Change ${id}`,
          kind: 'delta',
          unit: 'B',
          better: 'lower',
        })),
      ],
      rows: [
        {
          id: 'r1',
          cells: {
            a: 'one',
            s1: 120,
            s2: -40,
            s3: 3000,
            s4: 7,
            s5: -9,
            s6: 64,
            s7: 512,
            s8: -2048,
          },
          detail: `Detail with ${LONG} in it.`,
        },
        {
          id: 'r2',
          cells: {
            a: 'Repo moves and publishing: task-101, task-204, task-317, task-422, task-538, task-645, task-751, task-863, task-977',
          },
          detail: 'A row with a long name.',
        },
      ],
      groups: [{ id: 'g1', title: 'Group one', rows: ['r1', 'r2'] }],
    },
    {
      type: 'code',
      id: 'c1',
      language: 'ts',
      code: `const x = ${JSON.stringify({ a: 'a long line that does not fit a narrow screen at all, not even close' })}`,
    },
  ],
}

const SENT = '2026-10-23T00:00:00.000Z'
const REPLY =
  'Short answers now; the change log is per document, at `$XDG_STATE_HOME/parley/logs/<folder hash>/<doc id>.jsonl` (default state folder). See https://example.test/parley/logs/a-very-long-path-without-any-spaces-at-all/and-more-segments-here.\n\n- **log-truth.** Each document gets a change log: one JSON line per change, numbered 1, 2, 3, at `$XDG_STATE_HOME/parley/logs/<folder hash>/<doc id>.jsonl`.\n\n| Field | Meaning |\n| --- | --- |\n| seq_number_of_the_operation | the_position_of_the_op_in_the_log |\n\n```\nsolutions/library/entities/model/index.ts\nsolutions/library/entities/model/task/ready.md\n```'
const ANSWERS = {
  ...emptyAnswers('wrap'),
  comments: [
    {
      id: 'c1',
      node: 'p2',
      text: 'Where does the log live?',
      at: SENT,
      sent: SENT,
      replies: [{ id: 'm1', from: 'agent', text: REPLY, at: SENT }],
    },
  ],
}

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-code-wrap-'))
  writeFileSync(join(base, 'wrap.json'), JSON.stringify(DOC))
  writeFileSync(join(base, 'wrap.answers.json'), JSON.stringify(ANSWERS))
  server = startServer({ dir: base, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(width: number): Promise<Page> {
  const page = cspSafe(await browser!.newPage({ viewport: { width, height: 900 } }))
  await page.goto(`http://127.0.0.1:${port}/d/wrap`)
  await page.waitForFunction(`!!document.querySelector('[data-node="p1"] code')`)
  return page
}

/** How far each inline code under `sel` reaches past the right edge of `box` (0 when inside). */
const past = (page: Page, sel: string, box: string) =>
  page.evaluate<number[]>(
    `Array.from(document.querySelectorAll(${JSON.stringify(sel)}), (c) => Math.max(0, Math.round(c.getBoundingClientRect().right - c.closest(${JSON.stringify(box)}).getBoundingClientRect().right)))`,
  )

test('long inline code wraps inside prose and a row detail at 400 px', async () => {
  test.setTimeout(30_000)
  const page = await open(400)
  expect(await past(page, '[data-node="p1"] p code', '[data-node="p1"]')).toEqual([0, 0])
  await page.locator('tr[data-node="r1"] th').first().click()
  await page.waitForFunction(`!!document.querySelector('details.more[open] .more-body p code')`)
  expect(await past(page, 'details.more[open] .more-body p code', 'details.more')).toEqual([0])
  const foldRight = await page.evaluate<number>(
    `document.querySelector('details.more[open]').getBoundingClientRect().right`,
  )
  expect(foldRight).toBeLessThanOrEqual(400)
  // A wide table scrolls in its box; nothing in it, its screen-reader words included, widens the page.
  expect(
    await page.evaluate<number>(
      `(() => { const t = document.querySelector('.dt-wrap .tbl'); return t.scrollWidth - t.clientWidth; })()`,
    ),
  ).toBeGreaterThan(0)
  expect(await page.evaluate<number>(`document.documentElement.scrollWidth`)).toBeLessThanOrEqual(
    400,
  )
  // Nothing in the reading, closed folds included, is wider than the reading pane.
  expect(
    await page.evaluate<number>(
      `(() => { const p = document.querySelector('.pane.left'); return p.scrollWidth - p.clientWidth; })()`,
    ),
  ).toBeLessThanOrEqual(0)
  // The code block keeps its long line and scrolls instead of wrapping.
  expect(
    await page.evaluate<boolean>(
      `(() => { const p = document.querySelector('[data-node="c1"] pre'); return p.scrollWidth > p.clientWidth; })()`,
    ),
  ).toBe(true)
  await page.close()
})

test('long inline code stays inside its box at every width of the reading', async () => {
  test.setTimeout(30_000)
  const page = await open(1440)
  // Where a line breaks depends on the font, so one width can pass by luck.
  const over = await page.evaluate<number[]>(
    `(() => { const p = document.querySelector('[data-node="p1"] p'), code = p.querySelector('code'), out = []; for (let w = 200; w < 420; w++) { p.style.width = w + 'px'; const edge = p.getBoundingClientRect().right; if (Math.max(...Array.from(code.getClientRects(), (r) => r.right)) > edge + 0.5) out.push(w) } return out })()`,
  )
  expect(over).toEqual([])
  await page.close()
})

test('short inline code stays on one line at 1440 px', async () => {
  test.setTimeout(30_000)
  const page = await open(1440)
  expect(
    await page.evaluate<number>(
      `Array.from(document.querySelectorAll('[data-node="p1"] p code')).at(-1).getClientRects().length`,
    ),
  ).toBe(1)
  await page.close()
})

test('a reply stays inside its thread with the conversation pane at its narrowest', async () => {
  test.setTimeout(30_000)
  const page = cspSafe(await browser!.newPage({ viewport: { width: 1440, height: 900 } }))
  await page.addInitScript(
    `try { localStorage.setItem('parley:style', 'bars'); localStorage.setItem('parley:pane:right', '1'); localStorage.setItem('parley:pane:right:w', '300') } catch {}`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/wrap`)
  await openThread(page, 'c1')
  // On screen: a thread that is not open has no size, so nothing in it could be too wide.
  await page.locator('.thread-on .msg.agent .text li code').waitFor({ state: 'visible' })
  const convWidth = await page.evaluate<number>(
    `document.querySelector('.conv').getBoundingClientRect().width`,
  )
  expect(convWidth).toBeGreaterThan(200)
  expect(convWidth).toBeLessThanOrEqual(310)
  const over = await page.evaluate<string[]>(`(() => {
    const card = document.querySelector('.conv').getBoundingClientRect();
    return Array.from(document.querySelectorAll('[data-comment="c1"], [data-comment="c1"] .msg .text, [data-comment="c1"] .msg .text > *, [data-comment="c1"] .msg .text :is(p, li) *'))
      .filter((e) => e.getBoundingClientRect().right > Math.min(card.right, (e.parentElement.closest('[data-comment]') || e).getBoundingClientRect().right) + 0.5)
      .map((e) => e.tagName + ' ' + Math.round(e.getBoundingClientRect().right - card.right));
  })()`)
  expect(over).toEqual([])
  // At any width: where a line breaks depends on the font, so one width can pass by luck.
  const scrolls = await page.evaluate<{ measured: number; wide: number[] }>(
    `(() => { const t = document.querySelector('.thread-on .msg.agent .text'), wide = []; let measured = 0; for (let w = 180; w < 420; w++) { t.style.width = w + 'px'; if (t.clientWidth) measured++; if (Array.from(t.querySelectorAll('p, li')).some((e) => e.scrollWidth > e.clientWidth)) wide.push(w) } return { measured, wide } })()`,
  )
  expect(scrolls).toEqual({ measured: 240, wide: [] })
  await page.close()
})
