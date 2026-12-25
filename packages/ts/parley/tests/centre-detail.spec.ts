/**
 * An item's detail in the reading and the nested contents tree, in a real
 * browser. Detail is folded under its item, closed on load; selecting the item or its fold opens
 * it, Esc closes it, and printing opens every fold. The Threads tab holds threads only. The tree
 * nests sections, blocks and their groups, folds by click and by key, and counts each row's open
 * questions and threads as they change.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars, showQuestions } from './panes.ts'

interface Page {
  addInitScript(script: string): Promise<void>
  goto(url: string): Promise<unknown>
  click(selector: string): Promise<void>
  fill(selector: string, value: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Context {
  newPage(): Promise<Page>
  close(): Promise<void>
}
interface Browser {
  newContext(opts: { viewport: { width: number; height: number } }): Promise<Context>
  close(): Promise<void>
}

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const DOCS = {
  'orders-design-review': join(EXAMPLES, 'sql', 'orders-design-review.json'),
  'review-diff': join(EXAMPLES, 'code', 'review-diff.json'),
  'release-plan': join(EXAMPLES, 'process', 'release-plan.json'),
}
type Doc = keyof typeof DOCS
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
const shown = (sel: string) =>
  `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`
const isOpen = (id: string) => `document.querySelector('#more-${id}').open`
const openFolds = `[...document.querySelectorAll('#left .more[open]')].map((d) => d.dataset.more)`
const focused = `(() => { const a = document.activeElement; return a.closest('.more') ? 'more:' + a.closest('.more').dataset.more : a.dataset.node || a.className })()`

let browser: Browser | undefined
let base: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-centre-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  for (const [id, path] of Object.entries(DOCS)) copyFileSync(path, join(dir, `${id}.json`))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

/** A page in a fresh browser context, or in `context` to share its storage. */
async function open(doc: Doc, width = 1440, context?: Context) {
  const ctx = context ?? (await browser!.newContext({ viewport: { width, height: 900 } }))
  const page = await inBars(cspSafe(await ctx.newPage()))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(READY, undefined, WAIT)
  return { page, errors, context: ctx }
}

test.describe('detail in the reading', () => {
  test('a finding shows its summary in the reading, under its lines, with no pane open', async () => {
    const { page, errors, context } = await open('review-diff')
    await page.click('[data-toggle="right"]')
    expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(
      false,
    )
    const rows = await page.evaluate<
      { id: string; text: string; open: boolean; inDiff: boolean }[]
    >(
      `[...document.querySelectorAll('#left .more')].map((d) => ({ id: d.dataset.more, text: d.querySelector('summary').textContent, open: d.open, inDiff: !!d.closest('.dtable .more-row') }))`,
    )
    expect(rows.map((r) => r.id)).toEqual(['d-idempotent', 'd-old-delete', 'd-swallow', 'd-docs'])
    for (const r of rows) {
      expect(r.open).toBe(false)
      expect(r.inDiff).toBe(true)
    }
    expect(rows[0]!.text).toContain('The early return skips the notification')
    expect(rows[0]!.text).toContain('A second call returns before notifying')
    for (const r of rows)
      expect(await page.evaluate<boolean>(shown(`#more-${r.id} > summary`))).toBe(true)
    expect(errors).toEqual([])
    await context.close()
  })

  test('every fold is closed on load, and a selection shows its detail in the reading and in the Threads tab', async () => {
    const { page, context } = await open('orders-design-review')
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#left .more').length`),
    ).toBeGreaterThan(15)
    expect(await page.evaluate<string[]>(openFolds)).toEqual([])
    await page.click('#left [data-node="op-backfill"]')
    // The detail (its rollback) is in the reading, and a copy is in the item's Threads section.
    expect(await page.evaluate<boolean>(shown('#more-op-backfill .more-body'))).toBe(true)
    expect(
      await page.evaluate<string>(`document.querySelector('#more-op-backfill').textContent`),
    ).toContain('Rollback')
    expect(
      await page.evaluate<string>(
        `document.querySelector('#node-op-backfill .side-detail').textContent`,
      ),
    ).toContain('Rollback')
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('#right .more, #right .node-body').length`,
      ),
    ).toBe(0)
    expect(await page.evaluate<boolean>(shown('#node-op-backfill .q-link'))).toBe(true)
    await context.close()
  })

  test('Show in page scrolls the reading back to the selected item and flashes it; the tab is called Agent chat', async () => {
    const { page, context } = await open('orders-design-review')
    await page.click('#left [data-node="op-backfill"]')
    await page.evaluate(`document.querySelector('#left').scrollTop = 0`)
    const inView = `(() => { const r = document.querySelector('#left [data-node="op-backfill"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight })()`
    expect(await page.evaluate<boolean>(inView)).toBe(false)
    await page.click('#show-here')
    await page.waitForFunction(inView, undefined, { timeout: 5000 })
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#left [data-node="op-backfill"]').classList.contains('goto-flash')`,
      ),
    ).toBe(true)
    expect(
      await page.evaluate<string>(`document.querySelector('#tab-doc').firstChild.textContent`),
    ).toBe('Agent chat')
    await context.close()
  })

  test('the fold opens and closes from its control, and selects its item', async () => {
    const { page, context } = await open('orders-design-review')
    await page.click('#more-op-add > summary')
    expect(await page.evaluate<boolean>(isOpen('op-add'))).toBe(true)
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#node-op-add').classList.contains('on')`,
      ),
    ).toBe(true)
    await page.click('#more-op-add > summary')
    expect(await page.evaluate<boolean>(isOpen('op-add'))).toBe(false)
    // The item stays selected; only its fold closed.
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#node-op-add').classList.contains('on')`,
      ),
    ).toBe(true)
    await context.close()
  })

  test('selecting an item opens its fold; the next selection closes it, but not one the reader opened', async () => {
    const { page, context } = await open('orders-design-review')
    await page.click('#more-op-type > summary')
    await page.click('#left [data-node="op-add"] .title')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-type', 'op-add'])
    await page.keyboard.press('j')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-type', 'op-backfill'])
    await page.keyboard.press('j')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-type', 'op-notnull'])
    // A link from the contents opens it too, and scrolls it into view.
    await page.click('#nav .nav-item[data-node="orders"]')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['orders', 'op-type'])
    expect(await page.evaluate<boolean>(shown('#more-orders .more-body'))).toBe(true)
    await context.close()
  })

  test("opening another item's fold from its control closes the fold a selection opened", async () => {
    const { page, context } = await open('orders-design-review')
    await page.click('#left [data-node="op-add"] .title')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-add'])
    await page.click('#more-op-backfill > summary')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-backfill'])
    // The fold the reader opened is theirs: the next selection leaves it open.
    await page.keyboard.press('j')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-backfill', 'op-notnull'])
    await context.close()
  })

  test('Esc closes the selected fold, then clears the selection', async () => {
    const { page, context } = await open('orders-design-review')
    await page.click('#left [data-node="op-backfill"] .title')
    expect(await page.evaluate<boolean>(isOpen('op-backfill'))).toBe(true)
    await page.keyboard.press('Escape')
    expect(await page.evaluate<boolean>(isOpen('op-backfill'))).toBe(false)
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#node-op-backfill').classList.contains('on')`,
      ),
    ).toBe(true)
    await page.keyboard.press('Escape')
    expect(await page.evaluate<number>(`document.querySelectorAll('#right .node.on').length`)).toBe(
      0,
    )
    await context.close()
  })

  test('the fold works from the keyboard and Esc gives the focus back to its control', async () => {
    const { page, context } = await open('review-diff')
    await page.focus('#more-d-swallow > summary')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<boolean>(isOpen('d-swallow'))).toBe(true)
    // The fold's links take the focus in turn.
    await page.keyboard.press('Tab')
    expect(await page.evaluate<string>(focused)).toBe('more:d-swallow')
    await page.keyboard.press('Escape')
    expect(await page.evaluate<boolean>(isOpen('d-swallow'))).toBe(false)
    expect(
      await page.evaluate<boolean>(
        `document.activeElement === document.querySelector('#more-d-swallow > summary')`,
      ),
    ).toBe(true)
    await page.keyboard.press(' ')
    expect(await page.evaluate<boolean>(isOpen('d-swallow'))).toBe(true)
    await context.close()
  })

  test('a finding badge opens its fold under its lines', async () => {
    const { page, context } = await open('review-diff')
    await page.click('#left .badge[data-select="d-old-delete"]')
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['d-old-delete'])
    expect(await page.evaluate<boolean>(shown('#more-d-old-delete .more-body'))).toBe(true)
    await context.close()
  })

  test('printing opens every fold and puts them back after', async () => {
    const { page, context } = await open('orders-design-review')
    await page.click('#more-op-type > summary')
    await page.evaluate(`window.dispatchEvent(new Event('beforeprint'))`)
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#left .more:not([open])').length`),
    ).toBe(0)
    await page.evaluate(`window.dispatchEvent(new Event('afterprint'))`)
    expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-type'])
    await context.close()
  })

  test('folds stay as they were across a rewrite of the document', async () => {
    const { page, context } = await open('release-plan')
    await page.click('#more-op-index > summary')
    await page.click('#left [data-node="t-auth"] .title')
    await page.click('#nav .nav-row:has(.nav-item[data-node="sec-api"]) > .nav-fold')
    await page.evaluate(`window.marker = 'kept'`)
    const file = join(base, 'docs', 'release-plan.json')
    const before = readFileSync(file, 'utf8')
    const d = JSON.parse(before) as { blocks: unknown[] }
    d.blocks.push({ id: 'after', type: 'prose', text: 'Added by a rewrite.' })
    writeFileSync(file, JSON.stringify(d))
    try {
      await page.waitForFunction(
        `!!document.querySelector('#left [data-node="after"]')`,
        undefined,
        WAIT,
      )
      expect(await page.evaluate<string>(`window.marker`)).toBe('kept')
      expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-index', 't-auth'])
      // A section the reader folded in the contents stays folded.
      expect(await page.evaluate<boolean>(shown('#nav .nav-item[data-node="t-cache"]'))).toBe(false)
      // The fold the selection opened still closes when the selection moves on.
      await page.keyboard.press('j')
      expect(await page.evaluate<string[]>(openFolds)).toEqual(['op-index', 't-cache'])
    } finally {
      writeFileSync(file, before)
    }
    await context.close()
  })

  test('at 400 px a selection opens the fold in the reading and leaves the reading in view', async () => {
    const { page, context } = await open('orders-design-review', 400)
    await page.click('#left [data-node="op-backfill"] .title')
    expect(await page.evaluate<boolean>(isOpen('op-backfill'))).toBe(true)
    expect(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`)).toBe(
      false,
    )
    expect(await page.evaluate<boolean>(shown('#more-op-backfill .more-body'))).toBe(true)
    expect(await page.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`)).toBe(
      true,
    )
    await context.close()
  })
})

test.describe('the contents tree', () => {
  /** Each row of the tree with its depth in groups, as `depth:label`. */
  const outline = `[...document.querySelectorAll('#nav .nav-block, #nav .nav-item')].map((r) => { let d = 0; for (let g = r.parentElement.closest('.nav-group'); g; g = g.parentElement.closest('.nav-group')) d++; if (r.closest('.nav-row') || r.matches('.nav-block')) d--; return d + ':' + r.querySelector('.nav-title').textContent; })`
  const tallies = (label: string) =>
    `(() => { const r = [...document.querySelectorAll('#nav .nav-block, #nav .nav-item')].find((x) => x.querySelector('.nav-title').textContent === ${JSON.stringify(label)}); const t = (s) => { const e = r.querySelector(':scope > ' + s); return e.hidden ? 0 : Number(e.textContent); }; return [t('.nav-q'), t('.nav-c')]; })()`

  test('sections nest, and a block nests its items under their groups', async () => {
    const { page, errors, context } = await open('release-plan')
    expect(await page.evaluate<string[]>(outline)).toEqual([
      '0:What ships',
      '0:The changes',
      '1:Database',
      '2:Schema changes',
      '3:Before the deploy',
      '4:Add carrier and tracking number',
      '3:After the deploy',
      '4:Backfill carriers from shipments',
      '4:Index tracking numbers',
      '1:API',
      '2:GET /orders/:id/tracking',
      '3:Check the caller owns the order',
      '3:Read the cached status',
      '3:Ask the carrier on a miss',
      '0:Rollout',
      '1:Order of work',
      '1:Release questions',
    ])
    // The reading shows the headings at their levels.
    expect(
      await page.evaluate<string[]>(
        `[...document.querySelectorAll('#left .sec-head')].map((h) => h.tagName + ' ' + h.textContent)`,
      ),
    ).toEqual(['H2 The changes', 'H3 Database', 'H3 API', 'H2 Rollout'])
    expect(errors).toEqual([])
    await context.close()
  })

  test('a section folds and unfolds by click, and a selection inside it unfolds it', async () => {
    const { page, context } = await open('release-plan')
    const fold = '#nav .nav-row:has(.nav-item[data-node="sec-changes"]) > .nav-fold'
    await page.click(fold)
    expect(await page.evaluate<boolean>(shown('#nav .nav-item[data-node="op-add"]'))).toBe(false)
    expect(
      await page.evaluate<string>(
        `document.querySelector(${JSON.stringify(fold)}).getAttribute('aria-expanded')`,
      ),
    ).toBe('false')
    await page.click('#left [data-node="op-add"] .title')
    expect(await page.evaluate<boolean>(shown('#nav .nav-item[data-node="op-add"]'))).toBe(true)
    await context.close()
  })

  test('the arrow keys move through the tree, fold and unfold it, and Enter selects', async () => {
    const { page, context } = await open('release-plan')
    const at = `document.activeElement.querySelector('.nav-title').textContent`
    await page.focus('#nav .nav-item[data-node="scope"]')
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate<string>(at)).toBe('The changes')
    await page.keyboard.press('ArrowLeft')
    expect(await page.evaluate<boolean>(shown('#nav .nav-item[data-node="sec-db"]'))).toBe(false)
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate<string>(at)).toBe('Rollout')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowRight')
    expect(await page.evaluate<boolean>(shown('#nav .nav-item[data-node="sec-db"]'))).toBe(true)
    await page.keyboard.press('ArrowRight')
    expect(await page.evaluate<string>(at)).toBe('Database')
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate<string>(at)).toBe('Schema changes')
    await page.keyboard.press('ArrowLeft')
    expect(await page.evaluate<boolean>(shown('#nav .nav-item[data-node="op-add"]'))).toBe(false)
    await page.keyboard.press('ArrowLeft')
    expect(await page.evaluate<string>(at)).toBe('Database')
    await page.keyboard.press('End')
    expect(await page.evaluate<string>(at)).toBe('Release questions')
    await page.keyboard.press('Home')
    expect(await page.evaluate<string>(at)).toBe('What ships')
    await page.focus('#nav .nav-item[data-node="t-cache"]')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<boolean>(isOpen('t-cache'))).toBe(true)
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#node-t-cache').classList.contains('on')`,
      ),
    ).toBe(true)
    await context.close()
  })

  test('each row counts the open questions and threads under it, live', async () => {
    const { page, context } = await open('release-plan')
    expect(await page.evaluate<number[]>(tallies('Rollout'))).toEqual([2, 0])
    expect(await page.evaluate<number[]>(tallies('The changes'))).toEqual([1, 0])
    expect(await page.evaluate<number[]>(tallies('After the deploy'))).toEqual([1, 0])
    expect(await page.evaluate<number[]>(tallies('Backfill carriers from shipments'))).toEqual([
      1, 0,
    ])
    // Answering a question takes it off its rows.
    await showQuestions(page)
    await page.click('#q-q-flag input[value="flag"]')
    await page.waitForFunction(`(${tallies('Rollout')})[0] === 1`, undefined, WAIT)
    expect(await page.evaluate<number[]>(tallies('Order of work'))).toEqual([0, 0])
    // A comment sent from another tab reaches this one, on its item and every row above it.
    const other = await open('release-plan', 1440, context)
    await other.page.click('#left [data-node="t-cache"] .title')
    await other.page.click('#comment-here')
    await other.page.fill('#composer textarea', 'How long is the cache?')
    await other.page.click('#composer button[value="send"]')
    await page.waitForFunction(`(${tallies('API')})[1] === 1`, undefined, WAIT)
    expect(await page.evaluate<number[]>(tallies('Read the cached status'))).toEqual([0, 1])
    expect(await page.evaluate<number[]>(tallies('The changes'))).toEqual([1, 1])
    await context.close()
  })
})
