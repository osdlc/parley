/**
 * A table row's details fold in a full-width row directly under the row, closed on load. Selecting
 * the row (a click, Enter or Space, its contents entry) opens the fold; printing opens every fold.
 * At 400 px the open fold stays inside the page. In the `fields` layout the fold follows the row's
 * fields and the row keeps its link. axe finds no serious or critical issue with a fold open, in
 * either layout.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { FIELDS } from './row-detail-fixture.ts'
import { SETTLED, showContents } from './panes.ts'

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const READY = `document.querySelector('#persist').textContent !== '…'`
const isOpen = (id: string) => `document.querySelector('#more-${id}').open`
const openFolds = `[...document.querySelectorAll('#left .more[open]')].map((d) => d.dataset.more)`

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-row-detail-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'process', 'pr-checks.json'),
    join(dir, 'pr-checks.json'),
  )
  writeFileSync(join(dir, 'fields.json'), JSON.stringify(FIELDS))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(width = 1440, doc = 'pr-checks'): Promise<Page> {
  const page = cspSafe(await browser!.newPage({ viewport: { width, height: 900 } }))
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(READY, undefined, { timeout: 45_000 })
  return page
}

test('a row with details has its fold in the next row, closed on load', async () => {
  const page = await open()
  // The fold row follows its row and spans every column.
  expect(
    await page.evaluate<{ fold: string; span: number; cols: number }>(
      `(() => { const r = document.querySelector('tr[data-node="t-e2e"]'); const n = r.nextElementSibling; return { fold: n.querySelector(':scope > td > .more').dataset.more, span: n.firstElementChild.colSpan, cols: r.children.length }; })()`,
    ),
  ).toEqual({ fold: 't-e2e', span: 5, cols: 5 })
  // Only rows with more than their cells have a fold, and none is listed after the table.
  expect(
    await page.evaluate<string[]>(
      `[...document.querySelectorAll('[data-block="tests"] .more')].map((d) => d.dataset.more)`,
    ),
  ).toEqual(['t-e2e', 't-fuzz'])
  expect(await page.evaluate<number>(`document.querySelectorAll('#left .mores').length`)).toBe(0)
  expect(await page.evaluate<string[]>(openFolds)).toEqual([])
  await page.close()
})

test('selecting the row opens its fold: click, keys and the contents entry', async () => {
  const page = await open()
  await page.click('tr[data-node="t-e2e"] th')
  expect(await page.evaluate<boolean>(isOpen('t-e2e'))).toBe(true)
  expect(
    await page.evaluate<string>(`document.querySelector('#more-t-e2e').textContent`),
  ).toContain('times out waiting for the send')
  // Moving on closes the fold the selection opened.
  await page.click('tr[data-node="t-unit"] th')
  expect(await page.evaluate<string[]>(openFolds)).toEqual([])
  // Enter on the focused row, then Space on another.
  await page.focus('tr[data-node="t-fuzz"]')
  await page.keyboard.press('Enter')
  expect(await page.evaluate<string[]>(openFolds)).toEqual(['t-fuzz'])
  await page.focus('tr[data-node="t-e2e"]')
  await page.keyboard.press(' ')
  expect(await page.evaluate<string[]>(openFolds)).toEqual(['t-e2e'])
  await page.close()

  const nav = await open()
  await showContents(nav)
  await nav.click('#nav .nav-item[data-node="t-fuzz"]')
  expect(await nav.evaluate<string[]>(openFolds)).toEqual(['t-fuzz'])
  expect(
    await nav.evaluate<boolean>(
      `document.querySelector('tr[data-node="t-fuzz"]').classList.contains('on')`,
    ),
  ).toBe(true)
  await nav.close()
})

test('the selected row keeps its colour under the pointer, matching its fold row', async () => {
  const page = await open()
  await page.click('tr[data-node="t-e2e"] th')
  await page.hover('tr[data-node="t-e2e"] td[data-node="t-e2e.tests"]')
  const bg = await page.evaluate<string[]>(
    `[document.querySelector('tr[data-node="t-e2e"]'), document.querySelector('tr[data-node="t-e2e"] + .more-row')].map((e) => getComputedStyle(e).backgroundColor)`,
  )
  expect(bg[0]).toBe(bg[1])
  await page.close()
})

test('fields layout: the fold follows the row, opens on select, and the row keeps its link', async () => {
  const page = await open(1440, 'fields')
  expect(
    await page.evaluate<string>(
      `document.querySelector('dl[data-node="f1"]').nextElementSibling.dataset.more`,
    ),
  ).toBe('f1')
  expect(
    await page.evaluate<string | null>(
      `document.querySelector('dl[data-node="f1"]').getAttribute('aria-controls')`,
    ),
  ).toBe('more-f1')
  expect(
    await page.evaluate<number>(`document.querySelectorAll('[data-block="pkg"] .more').length`),
  ).toBe(1)
  expect(
    await page.evaluate<string>(
      `document.querySelector('dl[data-node="f1"] a[href="https://example.test/vitest"]').textContent`,
    ),
  ).toBe('↗')
  await page.click('dl[data-node="f1"] dt')
  expect(await page.evaluate<string[]>(openFolds)).toEqual(['f1'])
  expect(await page.evaluate<string>(`document.querySelector('#more-f1').textContent`)).toContain(
    'Major bump.',
  )
  await page.close()
})

test('printing opens every row fold in place', async () => {
  const page = await open()
  await page.evaluate(`window.dispatchEvent(new Event('beforeprint'))`)
  expect(
    await page.evaluate<number>(
      `document.querySelectorAll('[data-block="tests"] tr.more-row > td > .more:not([open])').length`,
    ),
  ).toBe(0)
  await page.evaluate(`window.dispatchEvent(new Event('afterprint'))`)
  expect(await page.evaluate<string[]>(openFolds)).toEqual([])
  await page.close()
})

test('an open fold stays inside the page at 400 px', async () => {
  const page = await open(400)
  await page.click('tr[data-node="t-e2e"] th')
  const box = await page.evaluate<{ left: number; right: number; width: number }>(
    `(() => { const r = document.querySelector('#more-t-e2e').getBoundingClientRect(); return { left: r.left, right: r.right, width: document.documentElement.scrollWidth }; })()`,
  )
  expect(box.left).toBeGreaterThanOrEqual(0)
  expect(box.right).toBeLessThanOrEqual(400)
  expect(box.width).toBeLessThanOrEqual(400)
  await page.close()
})

test('no serious or critical axe issue with a row fold open, both layouts, light and dark', async () => {
  test.setTimeout(90_000)
  for (const [doc, row] of [
    ['pr-checks', 'tr[data-node="t-e2e"] th'],
    ['fields', 'dl[data-node="f1"] dt'],
  ] as const)
    for (const scheme of ['light', 'dark'] as const) {
      const page = await open(1440, doc)
      await page.emulateMedia({ colorScheme: scheme })
      await page.click(row)
      await page.mouse.move(0, 0)
      await page.waitForFunction(`!!document.querySelector('#left .more[open]')`)
      // The conversation the click opened fades in: axe reads its colours once it has.
      await page.waitForFunction(SETTLED)
      await page.evaluate(AXE)
      const bad = await page.evaluate<string[]>(
        `axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], resultTypes: ['violations'] })
        .then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ') + ' ' + n.failureSummary).join(', ')))`,
      )
      expect(bad).toEqual([])
      await page.close()
    }
})
