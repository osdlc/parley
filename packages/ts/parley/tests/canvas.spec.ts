/**
 * The canvas layout: a document with `layout: "canvas"` lays its blocks out as cards on a plane the
 * reader pans and zooms. Fit frames every card, the zoom keys and the zoom control zoom, Show in
 * page pans and zooms to a place, Layout picks Linear or Canvas per document in this browser, and
 * a phone and print read one column.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn, showConversation } from './panes.ts'

const DOC = 'canvas-board'
const LINEAR = 'linear-board'
const AT = '2026-12-25T10:00:00.000Z'
const WAIT = { timeout: 15_000 }
const example = (path: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'examples', path), 'utf8')) as {
    blocks: unknown[]
    questions?: unknown[]
  }

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-canvas-'))
  mkdirSync(join(base, 'docs'))
  // Headings, prose, a trace and questions, then a workflow whose steps are diagram nodes.
  const plan = example('process/release-plan.json')
  const flow = example('process/pr-review.json')
  const blocks = [...plan.blocks, ...flow.blocks]
  for (const [id, layout] of [
    [DOC, 'canvas'],
    [LINEAR, 'linear'],
  ] as const) {
    const doc = {
      id,
      title: `Board ${layout}`,
      created: '2026-12-25',
      layout,
      blocks,
      questions: plan.questions ?? [],
    }
    writeFileSync(join(base, 'docs', `${id}.json`), JSON.stringify(doc))
    writeFileSync(
      join(base, 'docs', `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), settings: { intro: AT } }),
    )
  }
  server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

async function open(doc = DOC, { width = 1440, height = 900, init = '' } = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height } })
  const page = cspSafe(await context.newPage()) as Page
  // Each test starts with the conversation closed, so the plane has the whole width.
  await page.addInitScript(
    `try { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.setItem('parley:pane:right', '0'); ${init} } } catch {}`,
  )
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`/saved/.test(document.querySelector('#persist').textContent)`)
  return page
}
const Z = `Number(getComputedStyle(document.querySelector('#left')).getPropertyValue('--z'))`
const zoom = (page: Page) => page.evaluate<number>(Z)
const canvas = (page: Page) => page.evaluate<boolean>(`document.body.classList.contains('canvas')`)
interface Box {
  l: number
  t: number
  r: number
  b: number
}
/** Every card's box on screen, and the reading pane's. */
const boxes = (page: Page) =>
  page.evaluate<{ view: Box; cards: Box[] }>(`(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom } }
    const cards = Array.from(document.querySelectorAll('.left-inner > :not(.pins)'))
    return { view: r(document.querySelector('#left')), cards: cards.map(r) }
  })()`)
const scrolled = (page: Page) =>
  page.evaluate<number>(
    `document.querySelector('#left').scrollLeft + document.querySelector('#left').scrollTop`,
  )

test('a canvas document lays its blocks out as cards that do not overlap', async () => {
  const page = await open()
  expect(await canvas(page)).toBe(true)
  await expect(page.locator('#cv-foot')).toBeVisible()
  const { cards } = await boxes(page)
  expect(cards.length).toBeGreaterThan(5)
  for (const [i, a] of cards.entries())
    for (const b of cards.slice(i + 1))
      expect(a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1).toBe(true)
  // Prose is a narrow card, the workflow a wide one.
  const widths = await page.evaluate<boolean[]>(
    `['#block-review', '.left-inner > .doc-head'].map((s) => document.querySelector(s).classList.contains('cv-wide'))`,
  )
  expect(widths).toEqual([true, false])
  await page.context().close()
})

test('Fit frames every card, and the zoom keys and the zoom control zoom', async () => {
  const page = await open()
  const fit = await zoom(page)
  expect(fit).toBeLessThan(1)
  const inside = async () => {
    const { view, cards } = await boxes(page)
    return cards.every(
      (c) => c.l >= view.l - 1 && c.r <= view.r + 1 && c.t >= view.t - 1 && c.b <= view.b + 1,
    )
  }
  expect(await inside()).toBe(true)
  await page.keyboard.press('+')
  await page.waitForFunction(`${Z} > ${fit * 1.2}`, undefined, WAIT)
  await expect(page.locator('#cv-zoom output')).toHaveText(`${Math.round(fit * 125)}%`)
  await page.keyboard.press('-')
  await page.keyboard.press('-')
  await page.waitForFunction(`${Z} < ${fit * 0.9}`, undefined, WAIT)
  await page.click('#cv-zoom [data-cv="+"]')
  await page.click('#cv-zoom [data-cv="+"]')
  await page.waitForFunction(`${Z} > ${fit * 1.1}`, undefined, WAIT)
  await page.click('#cv-zoom [data-cv="0"]')
  await page.waitForFunction(
    `Math.abs(Number(getComputedStyle(document.querySelector('#left')).getPropertyValue('--z')) - ${fit}) < 0.001`,
    undefined,
    WAIT,
  )
  expect(await inside()).toBe(true)
  // Ctrl and the wheel zoom at the pointer.
  await page.mouse.move(700, 450)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -200)
  await page.keyboard.up('Control')
  await page.waitForFunction(`${Z} > ${fit * 1.1}`, undefined, WAIT)
  await page.context().close()
})

test('a drag on the empty plane pans it', async () => {
  const page = await open()
  await page.click('#cv-zoom [data-cv="+"]')
  await page.click('#cv-zoom [data-cv="+"]')
  await page.click('#cv-zoom [data-cv="+"]')
  await page.waitForTimeout(500)
  const before = await scrolled(page)
  // The plane's top left corner is empty.
  const v = (await boxes(page)).view
  await page.mouse.move(v.l + 20, v.t + 70)
  await page.mouse.down()
  await page.mouse.move(v.l - 80, v.t + 20, { steps: 5 })
  await page.mouse.up()
  expect(await scrolled(page)).toBeGreaterThan(before)
  await page.context().close()
})

test('Show in page pans and zooms to a diagram node, and flashes it', async () => {
  const page = await open()
  const fit = await zoom(page)
  await page.click('#left [data-node="w-open"]')
  await showConversation(page)
  await page.click('#show-here')
  await page.waitForFunction(
    `document.querySelector('#left [data-node="w-open"]').classList.contains('goto-flash')`,
    undefined,
    WAIT,
  )
  await page.waitForTimeout(600)
  expect(await zoom(page)).toBeGreaterThan(Math.max(fit, 0.84))
  const { node, view } = await page.evaluate<{
    node: { x: number; t: number; b: number }
    view: Box
  }>(`(() => {
    const b = document.querySelector('#left [data-node="w-open"]').getBoundingClientRect()
    const v = document.querySelector('#left').getBoundingClientRect()
    return { node: { x: (b.left + b.right) / 2, t: b.top, b: b.bottom }, view: { l: v.left, r: v.right, t: v.top, b: v.bottom } }
  })()`)
  expect(node.x).toBeGreaterThan(view.l)
  expect(node.x).toBeLessThan(view.r)
  expect(node.t).toBeGreaterThan(view.t)
  expect(node.b).toBeLessThan(view.b)
  await page.context().close()
})

test('Layout picks Linear or Canvas for one document, and the pick outlasts a reload', async () => {
  const page = await open()
  await pressIn(page, '#corner-more [data-layout-choice="linear"]')
  expect(await canvas(page)).toBe(false)
  await expect(page.locator('#cv-foot')).toBeHidden()
  expect(await page.evaluate(`localStorage.getItem('parley:layout:canvas-board')`)).toBe('linear')
  await page.reload()
  await page.waitForFunction(`/saved/.test(document.querySelector('#persist').textContent)`)
  expect(await canvas(page)).toBe(false)
  await expect(page.locator('#layout [data-layout-choice="linear"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  // Another document keeps its own layout.
  await page.goto(`http://127.0.0.1:${port}/d/${LINEAR}`)
  await page.waitForFunction(`/saved/.test(document.querySelector('#persist').textContent)`)
  expect(await canvas(page)).toBe(false)
  // A linear document can be read as a canvas.
  await pressIn(page, '#corner-more [data-layout-choice="canvas"]')
  expect(await canvas(page)).toBe(true)
  await expect(page.locator('#corner-more [data-layout-choice="canvas"]')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.context().close()
})

test('a phone reads a canvas document as one column, with a note', async () => {
  const page = await open(DOC, { width: 390, height: 844 })
  expect(await canvas(page)).toBe(false)
  await expect(page.locator('#cv-note')).toBeVisible()
  await expect(page.locator('#cv-foot')).toBeHidden()
  // Wider again, it is a canvas.
  await page.setViewportSize({ width: 1280, height: 844 })
  await page.waitForFunction(`document.body.classList.contains('canvas')`, undefined, WAIT)
  await expect(page.locator('#cv-note')).toBeHidden()
  await page.context().close()
})

test('print reads a canvas document as one column', async () => {
  const page = await open()
  await page.emulateMedia({ media: 'print' })
  const looks = await page.evaluate(`(() => {
    const st = (s) => getComputedStyle(document.querySelector(s))
    return { position: st('#block-review').position, transform: st('.left-inner').transform, foot: st('#cv-foot').display }
  })()`)
  expect(looks).toEqual({ position: 'static', transform: 'none', foot: 'none' })
  await page.context().close()
})
