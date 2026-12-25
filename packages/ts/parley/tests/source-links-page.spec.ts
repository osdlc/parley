/**
 * Source links. A repo path opens once the reader sets their checkout folder; an absolute path
 * links as file:// on a page opened as a file and through the chosen editor on a served page. The
 * editor choice is kept per browser. Runs under `@playwright/test`; a missing Chromium fails the
 * run.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'
import { spawnRunner } from '@osdlc/command-seam'

import { startServer, type Server } from '../src/commands/serve.ts'
import { compose, type ParleyDoc } from '../src/lib/compose.ts'
import { renderPage } from '../src/lib/shell.ts'
import { cspSafe, pollEvaluate } from './csp-wait.ts'
import { pressIn } from './panes.ts'

interface Dialog {
  type(): string
  accept(text?: string): Promise<void>
  dismiss(): Promise<void>
}
interface Page {
  goto(url: string): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  selectOption(selector: string, value: string): Promise<unknown>
  on(event: 'dialog', fn: (d: Dialog) => void): void
  once(event: 'dialog', fn: (d: Dialog) => void): void
  click(selector: string): Promise<void>
  fill(selector: string, value: string): Promise<void>
  reload(): Promise<unknown>
  focus(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  close(): Promise<void>
}
interface Context {
  newPage(): Promise<Page>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  newContext(opts?: { permissions?: string[] }): Promise<Context>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
})

const DOC = {
  id: 'src',
  title: 'Sources',
  created: '2026-10-18',
  repo: { remote: 'git@github.com:o/r.git', commit: 'abc1234' },
  blocks: [
    {
      type: 'prose',
      id: 'p',
      text: 'x',
      source: {
        uri: 'src/a.ts',
        range: { start: { line: 4, character: 0 }, end: { line: 4, character: 0 } },
      },
    },
    {
      type: 'prose',
      id: 'q',
      text: 'y',
      source: {
        uri: '/home/me/abs/x "y" #z.ts',
        range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } },
      },
    },
  ],
} as unknown as ParleyDoc
const ABS_ENC = '/home/me/abs/x%20%22y%22%20%23z.ts'

const LINK = `(() => { const a = document.querySelector('.src-local'); return { href: a.getAttribute('href'), on: a.classList.contains('src-on'), title: a.title } })()`
const shown = (sel: string) => `!document.querySelector('${sel}').hidden`
const ABS = `(() => { const a = document.querySelector('.src-abs'); return { href: a.getAttribute('href'), title: a.title } })()`
const EDITOR = `document.querySelector('#editor').value`
// The editor select lives in Settings; open Settings if it is closed, then pick.
async function pickEditor(
  page: {
    evaluate<T>(s: string): Promise<T>
    click(s: string): Promise<void>
    selectOption(s: string, v: string): Promise<unknown>
  },
  value: string,
) {
  if (await page.evaluate<boolean>(`document.querySelector('#settings').hidden`))
    await pressIn(page, '#settings-btn')
  await page.selectOption('#editor', value)
}

test.describe('source links and the checkout folder', () => {
  let dir = ''
  test.beforeAll(() => {
    if (!browser) throw new Error('Chromium did not launch')
    dir = mkdtempSync(join(tmpdir(), 'parley-src-'))
    writeFileSync(join(dir, 'page.html'), renderPage(compose(DOC)))
  })
  test.afterAll(() => rmSync(dir, { recursive: true, force: true }))

  test('with no folder: plain path, a hint, and Copy path copies the repo path', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      // The editor and the checkout folder are in Settings.
      await pressIn(page, '#settings-btn')
      expect(await page.evaluate<Record<string, unknown>>(LINK)).toEqual({
        href: null,
        on: false,
        title: 'set your checkout folder to open this in an editor',
      })
      expect(await page.evaluate<boolean>(shown('#set-root'))).toBe(true)
      await pickEditor(page, 'copy')
      // Settings is a modal dialog; close it to reach the page.
      await page.keyboard.press('Escape')
      expect(await page.evaluate<Record<string, unknown>>(LINK)).toEqual({
        href: null,
        on: true,
        title: 'copy the repo path',
      })
    } finally {
      await page.close()
    }
  })

  test('"Set checkout folder…" asks, keeps the editor, and links the path', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      // The editor and the checkout folder are in Settings.
      await pressIn(page, '#settings-btn')
      let asked = ''
      page.once('dialog', (d) => {
        asked = d.type()
        void d.accept('/home/me/r/')
      })
      await pickEditor(page, 'root')
      expect(asked).toBe('prompt')
      expect(await page.evaluate<string>(`document.querySelector('#editor').value`)).toBe('vscode')
      expect(await page.evaluate<Record<string, unknown>>(LINK)).toEqual({
        href: 'vscode://file/home/me/r/src/a.ts:5',
        on: true,
        title: 'open in VS Code',
      })
      // Settings shows the folder it keeps.
      expect(await page.evaluate<string>(`document.querySelector('#root-now').textContent`)).toBe(
        '/home/me/r/',
      )
      // Kept under the remote's host and path, without `.git`.
      expect(
        await page.evaluate<string | null>(`localStorage.getItem('parley:root:github.com/o/r')`),
      ).toBe('/home/me/r/')
    } finally {
      await page.close()
    }
  })

  test('a prompt that returns nothing opens the field on the page instead', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      // The editor and the checkout folder are in Settings.
      await pressIn(page, '#settings-btn')
      page.once('dialog', (d) => void d.dismiss())
      await page.click('#set-root')
      expect(await page.evaluate<boolean>(shown('#root-form'))).toBe(true)
      await page.fill('#root-input', '/srv/r')
      await page.click('#root-save')
      expect(await page.evaluate<boolean>(shown('#root-form'))).toBe(false)
      expect((await page.evaluate<{ href: string }>(LINK)).href).toBe(
        'vscode://file/srv/r/src/a.ts:5',
      )
    } finally {
      await page.close()
    }
  })

  test('a checkout folder that is not an absolute path is refused with a message', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      await pressIn(page, '#settings-btn')
      page.once('dialog', (d) => void d.accept('relative/dir'))
      await page.click('#set-root')
      expect(await page.evaluate<boolean>(shown('#root-form'))).toBe(true)
      expect(
        await page.evaluate<string>(`document.querySelector('#root-msg').textContent`),
      ).toContain('full path')
      for (const bad of ['host/share', '\\\\host\\share', '//host/share']) {
        await page.fill('#root-input', bad)
        await page.click('#root-save')
        expect(await page.evaluate<boolean>(shown('#root-form'))).toBe(true)
      }
      expect((await page.evaluate<{ href: string | null }>(LINK)).href).toBe(null)
      expect(
        await page.evaluate<string | null>(`localStorage.getItem('parley:root:github.com/o/r')`),
      ).toBe(null)
      await page.fill('#root-input', 'C:\\src\\r')
      await page.click('#root-save')
      expect(await page.evaluate<boolean>(shown('#root-form'))).toBe(false)
      expect((await page.evaluate<{ href: string }>(LINK)).href).toBe(
        'vscode://file/C:/src/r/src/a.ts:5',
      )
    } finally {
      await page.close()
    }
  })

  test('opened as a file: an absolute path is a file:// link until the reader chooses an editor', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      expect(await page.evaluate<string>(EDITOR)).toBe('vscode')
      expect(await page.evaluate<Record<string, unknown>>(ABS)).toEqual({
        href: `file://${ABS_ENC}`,
        title: 'open the local file',
      })
      // The chosen editor wins over file://.
      await pickEditor(page, 'zed')
      expect(await page.evaluate<Record<string, unknown>>(ABS)).toEqual({
        href: `zed://file${ABS_ENC}:3`,
        title: 'open in Zed',
      })
      await pickEditor(page, 'file')
      expect((await page.evaluate<{ href: string }>(ABS)).href).toBe(`file://${ABS_ENC}`)
      await pickEditor(page, 'copy')
      // Settings is a modal dialog; close it to reach the page.
      await page.keyboard.press('Escape')
      expect(await page.evaluate<Record<string, unknown>>(ABS)).toEqual({
        href: null,
        title: 'copy the full path',
      })
    } finally {
      await page.close()
    }
  })

  test('opened as a file: a stored editor choice wins; with none stored it is a file link', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      await page.evaluate(`localStorage.removeItem('parley:editor')`)
      await page.reload()
      expect((await page.evaluate<{ href: string }>(ABS)).href).toBe(`file://${ABS_ENC}`)
      await page.evaluate(`localStorage.setItem('parley:editor', 'webstorm')`)
      await page.reload()
      expect(await page.evaluate<Record<string, unknown>>(ABS)).toEqual({
        href: `webstorm://open?file=${encodeURIComponent('/home/me/abs/x "y" #z.ts')}&line=3`,
        title: 'open in WebStorm',
      })
      // A stored choice the page does not offer is no choice.
      await page.evaluate(`localStorage.setItem('parley:editor', 'subl')`)
      await page.reload()
      expect((await page.evaluate<{ href: string }>(ABS)).href).toBe(`file://${ABS_ENC}`)
      await page.evaluate(`localStorage.removeItem('parley:editor')`)
    } finally {
      await page.close()
    }
  })

  test('a stored checkout folder that is not an absolute path is dropped', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      await page.evaluate(`localStorage.setItem('parley:root:github.com/o/r', '//host/share')`)
      await page.reload()
      expect((await page.evaluate<{ href: string | null }>(LINK)).href).toBe(null)
      await page.evaluate(`localStorage.removeItem('parley:root:github.com/o/r')`)
    } finally {
      await page.close()
    }
  })

  test('a stored editor this page does not offer falls back to VS Code', async () => {
    const page = await browser!.newPage()
    try {
      await page.goto(`file://${join(dir, 'page.html')}`)
      await page.evaluate(`localStorage.setItem('parley:editor', 'subl')`)
      await page.reload()
      expect(await page.evaluate<string>(EDITOR)).toBe('vscode')
    } finally {
      await page.close()
    }
  })

  test('a page with no sources hides the editor menu; one with no repo has no folder option', async () => {
    const page = await browser!.newPage()
    try {
      const plain = { ...DOC, repo: undefined } as unknown as ParleyDoc
      writeFileSync(join(dir, 'abs.html'), renderPage(compose(plain)))
      writeFileSync(
        join(dir, 'none.html'),
        renderPage(
          compose({ ...plain, blocks: [{ type: 'prose', id: 'p', text: 'x' }] } as ParleyDoc),
        ),
      )
      await page.goto(`file://${join(dir, 'abs.html')}`)
      expect(await page.evaluate<boolean>(shown('#editor'))).toBe(true)
      expect(
        await page.evaluate<boolean>(`!!document.querySelector('#editor option[value="root"]')`),
      ).toBe(false)
      expect((await page.evaluate<{ href: string }>(ABS)).href).toBe(`file://${ABS_ENC}`)
      // A repo path with no document repo has no folder to set, so no hint either.
      expect(
        await page.evaluate<boolean>(`document.querySelector('.src-local').hasAttribute('title')`),
      ).toBe(false)
      await page.goto(`file://${join(dir, 'none.html')}`)
      expect(await page.evaluate<boolean>(shown('#editor'))).toBe(false)
    } finally {
      await page.close()
    }
  })
})

test.describe('source links on a served page', () => {
  let base = ''
  let server: Server
  let url = ''
  test.beforeAll(async () => {
    if (!browser) throw new Error('Chromium did not launch')
    base = mkdtempSync(join(tmpdir(), 'parley-src-served-'))
    mkdirSync(join(base, 'docs'))
    writeFileSync(join(base, 'docs', 'src.json'), JSON.stringify(DOC))
    spawnRunner('git').run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
    url = `http://127.0.0.1:${await server.ready}/d/src`
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const ready = (page: Page) => pollEvaluate(page, `document.querySelector('.src-abs[href]')`)

  test('an absolute path opens in the chosen editor, and the choice outlives a reload', async () => {
    const page = cspSafe(await browser!.newPage())
    try {
      await page.goto(url)
      await ready(page)
      expect(await page.evaluate<Record<string, unknown>>(ABS)).toEqual({
        href: `vscode://file${ABS_ENC}:3`,
        title: 'open in VS Code',
      })
      const want: Record<string, string> = {
        cursor: `cursor://file${ABS_ENC}:3`,
        zed: `zed://file${ABS_ENC}:3`,
        idea: `idea://open?file=${encodeURIComponent('/home/me/abs/x "y" #z.ts')}&line=3`,
        webstorm: `webstorm://open?file=${encodeURIComponent('/home/me/abs/x "y" #z.ts')}&line=3`,
        pycharm: `pycharm://open?file=${encodeURIComponent('/home/me/abs/x "y" #z.ts')}&line=3`,
        rustrover: `rustrover://open?file=${encodeURIComponent('/home/me/abs/x "y" #z.ts')}&line=3`,
        file: `file://${ABS_ENC}`,
      }
      for (const [editor, href] of Object.entries(want)) {
        await pickEditor(page, editor)
        expect((await page.evaluate<{ href: string }>(ABS)).href).toBe(href)
      }
      await pickEditor(page, 'zed')
      await page.reload()
      await pollEvaluate(page, `document.querySelector('.src-abs[href^="zed:"]')`)
      expect(await page.evaluate<string>(EDITOR)).toBe('zed')
      // A repo path joins the checkout folder and opens in the same editor.
      await page.evaluate(`localStorage.setItem('parley:root:github.com/o/r', '/home/me/r')`)
      await page.reload()
      await pollEvaluate(page, `document.querySelector('.src-local[href]')`)
      expect((await page.evaluate<{ href: string }>(LINK)).href).toBe(
        'zed://file/home/me/r/src/a.ts:5',
      )
    } finally {
      await page.close()
    }
  })

  test('Copy path copies the full path and line, and does not navigate', async () => {
    const ctx = await browser!.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
    const page = cspSafe(await ctx.newPage())
    try {
      await page.goto(url)
      await ready(page)
      await pickEditor(page, 'copy')
      // Settings is a modal dialog; close it to reach the page.
      await page.keyboard.press('Escape')
      expect((await page.evaluate<{ href: string | null }>(ABS)).href).toBe(null)
      await page.click('.src-abs')
      const want = '/home/me/abs/x "y" #z.ts:3'
      let copied = ''
      for (let end = Date.now() + 10_000; copied !== want && Date.now() < end; await sleep(25))
        copied = await page.evaluate<string>(`navigator.clipboard.readText()`)
      expect(copied).toBe(want)
      // Without an href the link is a button: it takes focus, and Enter copies.
      await page.evaluate(`navigator.clipboard.writeText('')`)
      await page.focus('.src-abs')
      await page.keyboard.press('Enter')
      copied = ''
      for (let end = Date.now() + 10_000; copied !== want && Date.now() < end; await sleep(25))
        copied = await page.evaluate<string>(`navigator.clipboard.readText()`)
      expect(copied).toBe(want)
      expect(await page.evaluate<string>(`location.pathname`)).toBe('/d/src')
    } finally {
      await ctx.close()
    }
  })
})
