/**
 * Closing the file viewer in a real browser: by Escape, the close button or the backdrop, the page
 * returns with its scroll positions, conversation pane and selected node as they were, and focus goes
 * back to the link that opened it. Opening the viewer adds one history entry; Back closes it the
 * same way, and Back, Forward, reload and quick double closes leave no dead entry. With
 * PARLEY_SHOTS=<folder> it also writes the page's screenshots
 * (PARLEY_SHOTS_TAG names the build, `after` by default; `before` writes only the closed state).
 * Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'
import { spawnRunner } from '@osdlc/command-seam'

import type { ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars } from './panes.ts'

interface Page {
  addInitScript(script: string): Promise<void>
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  click(selector: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  goBack(): Promise<unknown>
  goForward(): Promise<unknown>
  reload(): Promise<unknown>
  keyboard: { press(key: string): Promise<void> }
  screenshot(opts: { path: string }): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const SECTIONS = Array.from({ length: 30 }, (_, i) => ({
  type: 'prose' as const,
  id: `s${i}`,
  text:
    i === 0
      ? 'See [the source](src/a.ts#L3) and [the notes](docs/notes.md).'
      : `Section ${i}. ${'Filler text for scrolling. '.repeat(30)}`,
}))
const DOC: ParleyDoc = { id: 'demo', title: 'Demo', created: '2026-10-11', blocks: SECTIONS }
const NODE = 's20'
const AT = '2026-10-11T00:00:00.000Z'
const ANSWERS = {
  ...emptyAnswers('demo'),
  comments: SECTIONS.map((x, i) => ({
    id: `c${i}`,
    node: x.id,
    text: `Note ${i}`,
    at: AT,
    sent: AT,
  })),
}

test.describe('closing the file viewer', () => {
  let base: string
  let server: Server
  let port: number

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-file-view-'))
    const dir = join(base, 'docs')
    mkdirSync(dir)
    mkdirSync(join(base, 'src'))
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    // A thread on every section, so the Threads tab is long enough to scroll.
    writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(ANSWERS))
    writeFileSync(
      join(dir, 'notes.md'),
      `# Notes\n\n[Jump to the end](#the-end) and [a parent node](#s5)\n\n${'Filler paragraph.\n\n'.repeat(60)}## The end\n\nDone.\n`,
    )
    writeFileSync(join(base, 'src', 'a.ts'), 'const a = 1\nconst b = 2\nconst c = 3\n')
    const git = spawnRunner('git')
    git.run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const state = (page: Page) =>
    page.evaluate<string>(`JSON.stringify({
      left: document.querySelector('#left').scrollTop,
      right: document.querySelector('#right').scrollTop,
      open: document.body.classList.contains('right-open'),
      on: [...document.querySelectorAll('#left [data-node].on')].map((e) => e.dataset.node),
    })`)

  const closers: Record<string, (page: Page) => Promise<unknown>> = {
    Escape: (page) => page.keyboard.press('Escape'),
    'the close button': (page) => page.click('#viewer-close'),
    'the backdrop': (page) => page.evaluate(`document.querySelector('#viewer').click()`),
  }
  const viewerHidden = (page: Page) =>
    page.evaluate<boolean>(`document.querySelector('#viewer').hidden`)
  const pathname = (page: Page) => page.evaluate<string>(`location.pathname`)
  const focused = (page: Page) =>
    page.evaluate<string>(
      `document.activeElement?.getAttribute('href') ?? document.activeElement?.id ?? ''`,
    )
  const shots = process.env.PARLEY_SHOTS
  const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
  const shoot = async (page: Page, step: string) => {
    if (!shots || (tag !== 'after' && step !== 'closed' && step !== 'back')) return
    for (const theme of ['light', 'dark']) {
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
      await sleep(150)
      await page.screenshot({ path: join(shots, `viewer-close--${step}--${tag}--${theme}.png`) })
    }
  }

  /** A page scrolled and selected as a reviewer would leave it, with the state read back. */
  async function arranged(): Promise<{ page: Page; before: string }> {
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.setViewportSize({ width: 1400, height: 700 })
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(`document.querySelector('#left [data-node="${NODE}"]')`)
    // Scroll the left pane, select a node far down (opens the Threads tab), then scroll that tab.
    await page.evaluate(`document.querySelector('#left').scrollTop = 900`)
    await page.evaluate(`document.querySelector('#left [data-node="${NODE}"]').click()`)
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    await sleep(1000) // let the smooth scrolls settle
    await page.evaluate(`document.querySelector('#right').scrollTop = 400`)
    await page.waitForFunction(`document.querySelector('#right').scrollTop > 100`)
    const before = await state(page)
    const s = JSON.parse(before) as { left: number; right: number; on: string[] }
    expect(s.on).toContain(NODE)
    expect(s.left).toBeGreaterThan(0)
    expect(s.right).toBeGreaterThan(0)
    return { page, before }
  }
  // A script click: Playwright's own click would first scroll the link into view.
  const openViewer = async (page: Page, link = 'src/a.ts') => {
    await page.evaluate(
      `(() => { const a = document.querySelector('a.file-link[href*="${link}"]'); a.focus({ preventScroll: true }); a.click(); })()`,
    )
    await page.waitForFunction(`!document.querySelector('#viewer').hidden`)
    await page.waitForFunction(`document.querySelector('#viewer-doc .viewer-text')`)
  }

  for (const [name, close] of Object.entries(closers)) {
    test(`closing by ${name} restores scroll, panel, selected node and focus`, async () => {
      test.setTimeout(30000)
      const { page, before } = await arranged()
      await shoot(page, 'opening')
      await openViewer(page)
      const inside = await focused(page)
      await shoot(page, 'viewer-open')
      await close(page)
      await page.waitForFunction(`document.querySelector('#viewer').hidden`)
      await sleep(300)
      if (name === 'Escape') await shoot(page, 'closed')
      expect(inside).toBe('viewer-close')
      expect(await pathname(page)).toBe('/d/demo')
      expect(await state(page)).toBe(before)
      expect(await focused(page)).toContain('src/a.ts')
    })
  }

  test('a #link inside the viewer scrolls it and keeps it open', async () => {
    test.setTimeout(30000)
    const { page, before } = await arrangedFromIndex()
    await openViewer(page, 'notes.md')
    const top = () => page.evaluate<number>(`document.querySelector('#viewer-doc').scrollTop`)
    await page.evaluate(`document.querySelector('#viewer-doc a[href="#the-end"]').click()`)
    await sleep(500)
    expect(await viewerHidden(page)).toBe(false)
    expect(await top()).toBeGreaterThan(0)
    await page.keyboard.press('Escape')
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await sleep(300)
    expect(await state(page)).toBe(before)
    // The link added no history entry: one Back leaves the page.
    await page.goBack()
    await page.waitForFunction(`location.pathname === '/'`)
  })

  // ---- history: opening the viewer adds one entry, and Back closes it

  /** The index first, then the page, so a Back that leaves the page is visible as `/`. */
  async function arrangedFromIndex(): Promise<{ page: Page; before: string }> {
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.setViewportSize({ width: 1400, height: 700 })
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(`document.querySelector('#left [data-node="${NODE}"]')`)
    await page.evaluate(`document.querySelector('#left').scrollTop = 900`)
    await page.evaluate(`document.querySelector('#left [data-node="${NODE}"]').click()`)
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    await sleep(1000)
    await page.evaluate(`document.querySelector('#right').scrollTop = 400`)
    await page.waitForFunction(`document.querySelector('#right').scrollTop > 100`)
    return { page, before: await state(page) }
  }
  const settled = () => sleep(300)

  test('screenshots: the page after Back from the viewer', async () => {
    test.skip(!shots, 'PARLEY_SHOTS is not set')
    test.setTimeout(30000)
    const { page } = await arrangedFromIndex()
    await openViewer(page)
    await shoot(page, 'viewer-open')
    await page.goBack()
    await sleep(800)
    await shoot(page, 'back')
  })

  test('Back closes the viewer and puts the page back as it was', async () => {
    test.setTimeout(30000)
    const { page, before } = await arrangedFromIndex()
    await openViewer(page)
    await page.goBack()
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await settled()
    expect(await pathname(page)).toBe('/d/demo')
    expect(await state(page)).toBe(before)
    expect(await focused(page)).toContain('src/a.ts')
    // One more Back leaves the page: the viewer left no extra entry.
    await page.goBack()
    await page.waitForFunction(`location.pathname === '/'`)
  })

  for (const [name, close] of Object.entries(closers)) {
    test(`after closing by ${name}, one Back leaves the page`, async () => {
      test.setTimeout(30000)
      const { page } = await arrangedFromIndex()
      await openViewer(page)
      await close(page)
      await page.waitForFunction(`document.querySelector('#viewer').hidden`)
      await settled()
      await page.goBack()
      await page.waitForFunction(`location.pathname === '/'`)
    })
  }

  test('two quick clicks on close do not leave the page', async () => {
    test.setTimeout(30000)
    const { page } = await arrangedFromIndex()
    await openViewer(page)
    await page.evaluate(
      `(() => { const x = document.querySelector('#viewer-close'); x.click(); x.click(); })()`,
    )
    await settled()
    expect(await pathname(page)).toBe('/d/demo')
    expect(await viewerHidden(page)).toBe(true)
  })

  test('Back then Forward reopens the viewer, and closing it does not strand an entry', async () => {
    test.setTimeout(30000)
    const { page, before } = await arrangedFromIndex()
    await openViewer(page)
    await page.goBack()
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await page.goForward()
    await page.waitForFunction(`!document.querySelector('#viewer').hidden`)
    await page.waitForFunction(`document.querySelector('#viewer-path').textContent === 'src/a.ts'`)
    await page.keyboard.press('Escape')
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await settled()
    expect(await state(page)).toBe(before)
    await page.goBack()
    await page.waitForFunction(`location.pathname === '/'`)
  })

  test('opening a second file reuses the entry: one Back closes the viewer', async () => {
    test.setTimeout(30000)
    const { page } = await arrangedFromIndex()
    await openViewer(page)
    // Open another file from behind the viewer, as a link in the page would.
    await page.evaluate(
      `(() => { const a = document.querySelector('a.file-link[href*="notes.md"]'); a.click(); })()`,
    )
    await page.waitForFunction(
      `document.querySelector('#viewer-path').textContent === 'docs/notes.md'`,
    )
    await page.goBack()
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await settled()
    expect(await pathname(page)).toBe('/d/demo')
  })

  test('a reload with the viewer open shows it again, and Back closes it', async () => {
    test.setTimeout(30000)
    const { page } = await arrangedFromIndex()
    await openViewer(page)
    await page.reload()
    await page.waitForFunction(`!document.querySelector('#viewer').hidden`)
    expect(await page.evaluate<string>(`document.querySelector('#viewer-path').textContent`)).toBe(
      'src/a.ts',
    )
    await page.goBack()
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await settled()
    expect(await pathname(page)).toBe('/d/demo')
  })

  test('a # link to nothing does nothing and adds no entry', async () => {
    test.setTimeout(30000)
    const { page } = await arrangedFromIndex()
    await openViewer(page, 'notes.md')
    await page.evaluate(
      `(() => { const a = document.querySelector('#viewer-doc a[href="#s5"]'); a.setAttribute('href', '#nowhere'); a.click(); })()`,
    )
    await settled()
    expect(await viewerHidden(page)).toBe(false)
    await page.goBack()
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await settled()
    expect(await pathname(page)).toBe('/d/demo')
  })

  test('a link to a page node closes the viewer, selects the node and leaves no dead entry', async () => {
    test.setTimeout(30000)
    const { page } = await arrangedFromIndex()
    await openViewer(page, 'notes.md')
    await page.evaluate(`document.querySelector('#viewer-doc a[href="#s5"]').click()`)
    await page.waitForFunction(`document.querySelector('#viewer').hidden`)
    await sleep(1000)
    expect(await pathname(page)).toBe('/d/demo')
    expect(await page.evaluate<string>(`location.hash`)).toBe('#s5')
    expect(
      await page.evaluate<boolean>(`!!document.querySelector('#left [data-node="s5"].on')`),
    ).toBe(true)
    await page.goBack()
    await page.waitForFunction(`location.pathname === '/'`)
  })
})
