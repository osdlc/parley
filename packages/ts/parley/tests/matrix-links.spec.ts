/**
 * A matrix cell with `href` is a link the reader can click, and a question about a matrix column
 * shows under the first row's details instead of the closing list. Runs under `@playwright/test`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  click(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const PR = 'https://github.com/acme/shop/pull/3287'
const DOC = {
  id: 'demo',
  title: 'Release tracker',
  created: '2026-10-21',
  questions: [
    {
      id: 'q-col',
      kind: 'text',
      prompt: 'Why is cutover late?',
      about: 'c-cut',
    },
    { id: 'q-col2', kind: 'text', prompt: 'Who publishes?', about: 'c-pub' },
  ],
  blocks: [
    {
      type: 'matrix',
      id: 'mx',
      title: 'Release',
      rows: [
        { id: 'r-lib', title: 'lib', detail: 'The library.' },
        { id: 'r-app', title: 'app' },
      ],
      columns: [
        { id: 'c-cut', title: 'Cutover' },
        { id: 'c-pub', title: 'Publish' },
      ],
      cells: [
        { row: 'r-lib', column: 'c-cut', state: 'warn', reason: 'dev cutover', href: PR },
        { row: 'r-app', column: 'c-pub', state: 'valid', href: 'docs/notes.md' },
      ],
    },
  ],
}

let browser: Browser | undefined
let base = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-matrix-links-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'notes.md'), '# Notes\n')
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(): Promise<Page> {
  const page = cspSafe(await browser!.newPage())
  await page.goto(`http://127.0.0.1:${port}/d/demo`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  return page
}

const ICON = '#left td.cell.warn a.cell-link'
const REPO_ICON = '#left td.cell.valid a.cell-link'
/** Record link clicks and stop the navigation, so the page stays for the next assertion. */
const spy = (page: Page, sel: string) =>
  page.evaluate(
    `document.querySelector('${sel}').addEventListener('click', (e) => { window.__clicks = (window.__clicks || 0) + 1; window.__prevented = e.defaultPrevented; e.preventDefault() })`,
  )
const selected = (page: Page) => page.evaluate<number>(`document.querySelectorAll('tr.on').length`)

test.describe('matrix cell links', () => {
  test('a linked cell has a small named link icon; the glyph still selects the row', async () => {
    test.setTimeout(20_000)
    const page = await open()
    const attr = (sel: string, a: string) =>
      page.evaluate<string>(`document.querySelector('${sel}').${a}`)
    expect(await attr(ICON, 'href')).toBe(PR)
    expect(await attr(ICON, 'target')).toBe('_blank')
    expect(await attr(ICON, 'rel')).toBe('noopener')
    expect(await attr(ICON, "getAttribute('aria-label')")).toBe(`lib × Cutover: open link ${PR}`)
    expect(await attr(REPO_ICON, 'className')).toBe('file-link cell-link')
    expect(await page.evaluate<number>(`document.querySelectorAll('#left td.cell a').length`)).toBe(
      2,
    )
    // The glyph is not the link: clicking the cell selects its row.
    await page.click('#left td.cell.warn')
    expect(await selected(page)).toBe(1)
    expect(await page.evaluate<string>(`document.querySelector('tr.on').dataset.node`)).toBe(
      'r-lib',
    )
    // The row's detail, opened in the reading, names the link by its column.
    expect(
      await page.evaluate<string>(
        `document.querySelector('#more-r-lib[open] a.row-link[href="${PR}"]').textContent`,
      ),
    ).toBe('open Cutover link')
    await page.close()
  })

  test('the icon opens the link and does not select the row', async () => {
    test.setTimeout(20_000)
    const page = await open()
    await spy(page, ICON)
    await page.click(ICON)
    expect(await page.evaluate<number>('window.__clicks')).toBe(1)
    expect(await page.evaluate<boolean>('window.__prevented')).toBe(false)
    expect(await selected(page)).toBe(0)
    await page.close()
  })

  test('Enter on the focused icon follows the link and leaves the row alone', async () => {
    test.setTimeout(20_000)
    const page = await open()
    await spy(page, ICON)
    await page.focus(ICON)
    await page.keyboard.press('Enter')
    expect(await page.evaluate<number>('window.__clicks')).toBe(1)
    expect(await selected(page)).toBe(0)
    await page.close()
  })

  test('a repo-path icon opens the file viewer and does not select the row', async () => {
    test.setTimeout(20_000)
    const page = await open()
    await page.click(REPO_ICON)
    await page.waitForFunction(`document.body.classList.contains('viewing')`)
    expect(await selected(page)).toBe(0)
    await page.close()
  })
})

test.describe('questions about a matrix column', () => {
  test('are linked from the first row, have a Show in page control, and are not in the closing list', async () => {
    test.setTimeout(20_000)
    const page = await open()
    expect(await page.evaluate<number>(`document.querySelectorAll('#questions').length`)).toBe(0)
    for (const id of ['q-col', 'q-col2']) {
      const sec = await page.evaluate<string>(
        `document.querySelector('#right .q-link[data-nav-question="${id}"]').closest('section').id`,
      )
      expect(sec).toContain('r-lib')
      expect(await page.evaluate<boolean>(`!!document.querySelector('#qpane #q-${id}')`)).toBe(true)
      expect(
        await page.evaluate<string>(`document.querySelector('#q-${id} .show-in').title`),
      ).toMatch(/^Show in page: /)
    }
    await page.close()
  })

  test('the column header has a badge per question that jumps to it', async () => {
    test.setTimeout(20_000)
    const page = await open()
    expect(
      await page.evaluate<number>(`document.querySelectorAll('#left th.ch a.col-q').length`),
    ).toBe(2)
    await page.click('#left th[data-node="c-pub"] a.col-q')
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    await page.waitForFunction(`document.getElementById('q-q-col2').classList.contains('flash')`)
    // The badge does not select the column or open its row.
    expect(await selected(page)).toBe(0)
    await page.close()
  })
})
