/**
 * The command palette, Settings and About in a real browser. The palette opens with Ctrl+K or its
 * button, filters as the reader types, moves with the arrow keys, runs with Enter and gives the
 * focus back on Esc; it lists every key's command, every Settings choice, the contents' items and
 * the questions. Settings says where each setting is kept, and each one survives a reload; the
 * first-visit card's choice is in the answers file, so another browser has it too. About shows the
 * version, the build and the server's program file, and says when a newer build is on disk.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { compose } from '../src/lib/compose.ts'
import { renderPage } from '../src/lib/shell.ts'
import { createRequire } from 'node:module'

import { cspSafe } from './csp-wait.ts'
import { pressIn, showTab } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  click(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  on(event: 'pageerror', fn: (e: Error) => void): void
  close(): Promise<void>
}
interface Context {
  newPage(): Promise<Page>
  addInitScript(script: string): Promise<void>
  close(): Promise<void>
}
interface Browser {
  newContext(opts: { viewport: { width: number; height: number } }): Promise<Context>
  close(): Promise<void>
}

const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const DOC = 'orders-design-review'
const WAIT = { timeout: 45_000 }
const READY = `document.querySelector('#persist').textContent !== '…'`
const PKG = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
  version: string
}
const text = (sel: string) =>
  `(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`
const shown = (sel: string) =>
  `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`

let browser: Browser | undefined
let base: string
let dir: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-palette-'))
  dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(join(EXAMPLES, 'sql', `${DOC}.json`), join(dir, `${DOC}.json`))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

async function open(context: Context, url = `http://127.0.0.1:${port}/d/${DOC}`) {
  const page = cspSafe(await context.newPage())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.waitForFunction(READY, undefined, WAIT)
  return { page, errors }
}
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const fresh = (width = 1440) => browser!.newContext({ viewport: { width, height: 900 } })
const focusedId = (page: Page) => page.evaluate<string>(`document.activeElement.id`)
const isOpen = (page: Page) => page.evaluate<boolean>(`!document.querySelector('#palette').hidden`)
const options = (page: Page) =>
  page.evaluate<string[]>(
    `[...document.querySelectorAll('#palette-list [role=option] .pal-label')].map((x) => x.textContent)`,
  )
const active = (page: Page) =>
  page.evaluate<string>(
    `(() => { const id = document.querySelector('#palette-input').getAttribute('aria-activedescendant'); return id ? document.getElementById(id).querySelector('.pal-label').textContent : ''; })()`,
  )

test.describe('the command palette', () => {
  test('Ctrl+K opens it as a combobox over a listbox; typing filters and the count is announced', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.focus('#thumb')
    await page.keyboard.press('ControlOrMeta+k')
    expect(await isOpen(page)).toBe(true)
    expect(await focusedId(page)).toBe('palette-input')
    expect(
      await page.evaluate<string[]>(
        `(() => { const i = document.querySelector('#palette-input'); return [i.getAttribute('role'), i.getAttribute('aria-controls'), document.querySelector('#palette-list').getAttribute('role'), document.querySelector('#palette [role=dialog]').getAttribute('aria-modal')]; })()`,
      ),
    ).toEqual(['combobox', 'palette-list', 'listbox', 'true'])
    const all = await options(page)
    // Every key's command, the Settings choices, the contents' items and the questions.
    for (const want of [
      'Next item',
      'Next question',
      'Open or close the contents',
      'Comment on the selected words or item',
      'Appearance: Dark',
      'Style: Bars',
      'Show or hide the keyboard shortcuts',
      'Show the how-to card',
      'Finish review',
      'Export answers',
    ])
      expect(all).toContain(want)
    expect(all.some((l) => l.endsWith('Create the enum type'))).toBe(true)
    expect(all).toContain('About parley')
    await page.keyboard.type('threads tab')
    expect(await options(page)).toEqual(['Show the Threads tab'])
    expect(await page.evaluate<string>(text('#palette-n'))).toBe('1 result')
    await page.keyboard.type('zzzz')
    expect(await page.evaluate<string>(text('#palette-list'))).toBe('Nothing matches')
    expect(await page.evaluate<string>(text('#palette-n'))).toBe('0 results')
    // Esc closes it and the focus goes back where it was.
    await page.keyboard.press('Escape')
    expect(await isOpen(page)).toBe(false)
    expect(await focusedId(page)).toBe('thumb')
    // Esc in the palette does not reach the page: nothing else closed or cleared.
    expect(errors).toEqual([])
    await context.close()
  })

  test('the arrow keys move the active option and Enter runs it', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await pressIn(page, '#palette-btn')
    expect(await isOpen(page)).toBe(true)
    await page.keyboard.type('tab')
    const list = await options(page)
    expect(await active(page)).toBe(list[0])
    await page.keyboard.press('ArrowDown')
    expect(await active(page)).toBe(list[1])
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    // Up from the first wraps to the last.
    expect(await active(page)).toBe(list[list.length - 1])
    // Run "Show the Questions tab" by Enter.
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('questions tab')
    await page.keyboard.press('Enter')
    expect(await isOpen(page)).toBe(false)
    expect(
      await page.evaluate<string>(
        `document.querySelector('#tab-questions').getAttribute('aria-selected')`,
      ),
    ).toBe('true')
    // An item from the contents is selected.
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('create enum')
    expect((await active(page)).endsWith('Create the enum type')).toBe(true)
    await page.keyboard.press('Enter')
    expect(
      await page.evaluate<string>(
        `document.querySelector('#nav .nav-item.on .nav-title').textContent`,
      ),
    ).toBe('Create the enum type')
    // A question opens in the Questions tab.
    const prompt = await page.evaluate<string>(
      `JSON.parse(document.querySelector('#parley-data').textContent).questions[1].prompt`,
    )
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type(prompt.slice(0, 30))
    await page.keyboard.press('Enter')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#panel-questions').contains(document.activeElement)`,
      ),
    ).toBe(true)
    expect(errors).toEqual([])
    await context.close()
  })

  test('a key command runs that key, and a Settings choice changes the setting', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('next item')
    await page.keyboard.press('Enter')
    // j from no selection selects the first item, as the key does.
    expect(await page.evaluate<boolean>(`!!document.querySelector('#nav .nav-item.on')`)).toBe(true)
    const before = await page.evaluate<boolean>(`document.body.classList.contains('nav-open')`)
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('open or close the contents')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<boolean>(`document.body.classList.contains('nav-open')`)).toBe(
      !before,
    )
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('appearance dark')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<string>(`document.documentElement.dataset.theme`)).toBe('dark')
    // Mouse: a click on an option runs it.
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('settings')
    await page.click('#palette-list [role=option]')
    expect(await page.evaluate<boolean>(`!document.querySelector('#settings').hidden`)).toBe(true)
    // Ctrl+K over Settings closes Settings and opens the palette; Esc gives the focus back to where
    // the reader was before Settings opened.
    await page.keyboard.press('ControlOrMeta+k')
    expect(await isOpen(page)).toBe(true)
    expect(await page.evaluate<boolean>(`document.querySelector('#settings').hidden`)).toBe(true)
    await page.keyboard.press('Escape')
    expect(await focusedId(page)).toBe('thumb')
    expect(errors).toEqual([])
    await context.close()
  })

  test('at 400 px the palette fits the screen and runs', async () => {
    test.setTimeout(60_000)
    const context = await fresh(400)
    const { page, errors } = await open(context)
    await pressIn(page, '#palette-btn')
    const box = await page.evaluate<{ left: number; right: number }>(
      `(() => { const r = document.querySelector('#palette .sheet-body').getBoundingClientRect(); return { left: r.left, right: r.right }; })()`,
    )
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(400)
    await page.keyboard.type('questions tab')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<boolean>(shown('#panel-questions'))).toBe(true)
    expect(errors).toEqual([])
    await context.close()
  })
})

test.describe('Settings', () => {
  test('each group says where it is kept; every setting survives a reload', async () => {
    test.setTimeout(90_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.evaluate(`document.querySelector('#intro-close')?.click()`)
    await pressIn(page, '#settings-btn')
    expect(await page.evaluate<string>(text('#settings'))).toContain('Kept in this browser')
    expect(await page.evaluate<string>(text('#settings'))).toContain('Kept in its answers file')
    await page.click('#theme [data-theme-choice="dark"]')
    await page.click('#style [data-style-choice="bars"]')
    expect(await page.evaluate<string>(`document.documentElement.dataset.style`)).toBe('bars')
    await page.reload()
    await page.waitForFunction(READY, undefined, WAIT)
    expect(await page.evaluate<string>(`document.documentElement.dataset.theme`)).toBe('dark')
    expect(await page.evaluate<string>(`document.documentElement.dataset.style`)).toBe('bars')
    await pressIn(page, '#settings-btn')
    expect(
      await page.evaluate<string[]>(
        `['#theme [data-theme-choice="dark"]', '#style [data-style-choice="bars"]'].map((s) => document.querySelector(s).getAttribute('aria-checked'))`,
      ),
    ).toEqual(['true', 'true'])
    expect(await page.evaluate<boolean>(`document.querySelector('#intro-on').checked`)).toBe(false)
    expect(errors).toEqual([])
    await context.close()
  })

  test('the first-visit card is kept in the answers file, so another browser has it', async () => {
    test.setTimeout(90_000)
    const one = await fresh()
    const { page, errors } = await open(one)
    // Turned back on from Settings, then closed on the card.
    await pressIn(page, '#settings-btn')
    if (!(await page.evaluate<boolean>(`document.querySelector('#intro-on').checked`)))
      await page.click('#intro-on')
    await page.keyboard.press('Escape')
    await showTab(page, 'threads')
    expect(await page.evaluate<boolean>(shown('#intro'))).toBe(true)
    await page.click('#intro-close')
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
      undefined,
      WAIT,
    )
    await expect
      .poll(() => {
        const a = JSON.parse(readFileSync(join(dir, `${DOC}.answers.json`), 'utf8'))
        return typeof a.settings?.intro
      })
      .toBe('string')
    // A new browser context: nothing in its storage, and still no card.
    const two = await fresh()
    const other = await open(two)
    expect(await other.page.evaluate<boolean>(shown('#intro'))).toBe(false)
    // Turned on from Settings there, it shows again and the file forgets it.
    await pressIn(other.page, '#settings-btn')
    await other.page.click('#intro-on')
    await other.page.keyboard.press('Escape')
    await showTab(other.page, 'threads')
    expect(await other.page.evaluate<boolean>(shown('#intro'))).toBe(true)
    await expect
      .poll(() => JSON.parse(readFileSync(join(dir, `${DOC}.answers.json`), 'utf8')).settings)
      .toBeUndefined()
    expect([...errors, ...other.errors]).toEqual([])
    await one.close()
    await two.close()
  })
})

test.describe('About', () => {
  test('Settings ends with the version, the build and the server file', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('about')
    await page.keyboard.press('Enter')
    expect(await page.evaluate<boolean>(shown('#about'))).toBe(true)
    const about = await page.evaluate<string>(text('#about'))
    expect(about).toContain(`Version${PKG.version}`)
    // Run from source: the build is "source" and there is no build date.
    expect(about).toContain('Buildsource')
    expect(about).toContain('Served by')
    expect(about).not.toContain('Built')
    expect(about).not.toContain('No server')
    expect(errors).toEqual([])
    await context.close()
  })

  test('a server whose program file was replaced by another build says so', async () => {
    test.setTimeout(60_000)
    const prog = join(base, 'parley.mjs')
    writeFileSync(prog, '// build 0123456789ab\n')
    const other = startServer({
      dir,
      port: 0,
      root: base,
      program: { file: prog, at: 0, build: '0123456789ab' },
    })
    const p = await other.ready
    try {
      const context = await fresh()
      const { page, errors } = await open(context, `http://127.0.0.1:${p}/d/${DOC}`)
      // The file is newer than the start time but holds the same build: not stale.
      expect(await page.evaluate<string>(text('.banners'))).not.toContain('A newer parley')
      writeFileSync(prog, '// build ba9876543210\n')
      // The page may reload itself as the served page changes; a reload that races it is aborted.
      await page.reload().catch(() => {})
      await page.waitForFunction(`${text('.banners')}.includes('Restart it')`, undefined, WAIT)
      await page.waitForFunction(READY, undefined, WAIT)
      expect(await page.evaluate<string>(text('#about'))).toContain('A newer parley is on disk')
      expect(await page.evaluate<string>(text('#about'))).toContain(prog)
      await page.goto(`http://127.0.0.1:${p}/`)
      expect(await page.evaluate<string>(text('.ver'))).toContain('Restart it to use the new one')
      expect(errors).toEqual([])
      await context.close()
    } finally {
      await other.close()
    }
  })

  test('a static page shows the version and build it was rendered with, and no server', async () => {
    test.setTimeout(60_000)
    const file = join(base, 'static.html')
    writeFileSync(
      file,
      renderPage(compose(JSON.parse(readFileSync(join(EXAMPLES, 'sql', `${DOC}.json`), 'utf8')))),
    )
    const context = await fresh()
    const page = cspSafe(await context.newPage())
    await page.goto(`file://${file}`)
    await page.waitForFunction(READY, undefined, WAIT)
    await pressIn(page, '#settings-btn')
    const about = await page.evaluate<string>(text('#about'))
    expect(about).toContain(`Version${PKG.version}`)
    expect(about).toContain('Buildsource')
    expect(about).toContain('Served byNo server')
    expect(about).toContain('Static: a page with no server')
    expect(await page.evaluate<string>(text('#set-doc-where'))).toContain('in the file you export')
    await context.close()
  })
})

test.describe('review fixes', () => {
  test('"Message the agent about the whole document" is listed while its tab is closed, and focuses its message box', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('message the agent')
    expect(await active(page)).toBe('Message the agent about the whole document')
    await page.keyboard.press('Enter')
    expect(
      await page.evaluate<boolean>(
        `!document.querySelector('#panel-doc').hidden && document.querySelector('#chat textarea') === document.activeElement`,
      ),
    ).toBe(true)
    expect(errors).toEqual([])
    await context.close()
  })

  test('the empty query lists every entry, every question among them', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.keyboard.press('ControlOrMeta+k')
    const all = await options(page)
    const prompts = await page.evaluate<string[]>(
      `JSON.parse(document.querySelector('#parley-data').textContent).questions.map((q) => q.prompt)`,
    )
    for (const p of prompts) expect(all).toContain(p)
    expect(await page.evaluate<string>(text('#palette-n'))).toBe(`${all.length} results`)
    expect(errors).toEqual([])
    await context.close()
  })

  test('running an item moves the focus to it in the reading', async () => {
    test.setTimeout(60_000)
    const context = await fresh()
    const { page, errors } = await open(context)
    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('create enum')
    await page.keyboard.press('Enter')
    expect(
      await page.evaluate<boolean>(
        `(() => { const a = document.activeElement; const id = document.querySelector('#nav .nav-item.on').dataset.node; return !!a.closest('#left') && (a.closest('[data-node]') || {}).dataset?.node === id; })()`,
      ),
    ).toBe(true)
    expect(errors).toEqual([])
    await context.close()
  })

  test('axe finds no issue in the open palette, light and dark', async () => {
    test.setTimeout(60_000)
    for (const theme of ['light', 'dark']) {
      const context = await fresh()
      const { page, errors } = await open(context)
      await page.evaluate(`document.documentElement.dataset.theme = '${theme}'`)
      await page.keyboard.press('ControlOrMeta+k')
      await page.keyboard.type('tab')
      await page.evaluate(AXE)
      const issues = await page.evaluate<string[]>(
        `axe.run('#palette', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], resultTypes: ['violations'] }).then((r) => r.violations.map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))`,
      )
      expect(issues).toEqual([])
      expect(errors).toEqual([])
      await context.close()
    }
  })

  test('on a Mac Ctrl+K stays with a text field and Cmd+K opens; elsewhere Ctrl+K opens and the keys say Ctrl K', async () => {
    test.setTimeout(60_000)
    for (const platform of ['MacIntel', 'Win32']) {
      const context = await fresh()
      await context.addInitScript(
        `Object.defineProperty(Navigator.prototype, 'platform', { get: () => '${platform}' })`,
      )
      const { page, errors } = await open(context)
      const mac = platform === 'MacIntel'
      // The focus is in the whole document's message box.
      await page.keyboard.press('m')
      await page.keyboard.press('Control+k')
      expect(await isOpen(page)).toBe(!mac)
      if (!mac) await page.keyboard.press('Escape')
      await page.keyboard.press('Meta+k')
      expect(await isOpen(page)).toBe(mac)
      await page.keyboard.press('Escape')
      expect(
        await page.evaluate<string[]>(
          `[document.querySelector('#palette-btn kbd').textContent, document.querySelector('.keylist kbd').textContent]`,
        ),
      ).toEqual(mac ? ['⌘K', '⌘K'] : ['Ctrl K', 'Ctrl K'])
      expect(errors).toEqual([])
      await context.close()
    }
  })

  test('the checkout folder row hides with the source-links row on a page with no source links', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      join(dir, 'no-links.json'),
      JSON.stringify({
        id: 'no-links',
        title: 'No links',
        created: '2026-10-21',
        repo: { remote: 'https://github.com/o/r', commit: 'abc1234' },
        blocks: [{ type: 'prose', id: 'p', text: 'Nothing to open.' }],
      }),
    )
    const context = await fresh()
    const { page, errors } = await open(context, `http://127.0.0.1:${port}/d/no-links`)
    await pressIn(page, '#settings-btn')
    expect(await page.evaluate<boolean>(shown('#editor'))).toBe(false)
    expect(await page.evaluate<boolean>(shown('#root-now'))).toBe(false)
    expect(errors).toEqual([])
    await context.close()
  })
})
