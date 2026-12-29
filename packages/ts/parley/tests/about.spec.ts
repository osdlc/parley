/**
 * Quick access to About parley in a real browser: the version at the foot of the corner's fold-out
 * opens it, and Copy takes what a bug report needs, also where the browser has no clipboard API. A
 * long server path leaves the Close button of Settings in the dialog. The mark on the status island
 * shows only while the page is not live, says why, fits beside the count, and opens About. About
 * links to the server's load on a page from a server.
 */
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  type Browser,
  type BrowserContext,
  chromium,
  expect,
  type Page,
  test,
  webkit,
} from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { compose } from '../src/lib/compose.ts'
import { renderPage } from '../src/lib/shell.ts'
import { pressIn, SETTLED } from './panes.ts'

const DOC = 'orders-design-review'
const PKG = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
  version: string
}

let browser: Browser
let server: Server
let dir: string
let port: number

test.beforeAll(async () => {
  browser = await chromium.launch()
  dir = mkdtempSync(join(tmpdir(), 'parley-about-'))
  copyFileSync(join(import.meta.dirname, `../examples/sql/${DOC}.json`), join(dir, `${DOC}.json`))
  server = startServer({ dir, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await server.close()
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
})

const fresh = () => browser.newContext({ viewport: { width: 1440, height: 900 } })
async function open(context: BrowserContext, url = `http://127.0.0.1:${port}/d/${DOC}`) {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await expect(page.locator('#persist')).not.toHaveText('…')
  return { page, errors }
}

test('the version at the foot of the fold-out opens About in view, and Esc gives the focus back', async () => {
  const context = await fresh()
  const { page, errors } = await open(context)
  await page.click('#corner-btn')
  await expect(page.locator('#about-link')).toHaveText(`parley ${PKG.version} (build source)`)
  await page.click('#about-link')
  await expect(page.locator('#corner-more')).toBeHidden()
  await expect(page.locator('#about-title')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#about-copy')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#about-copy')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#settings')).toBeHidden()
  await expect(page.locator('#corner-btn')).toBeFocused()
  // The address keeps its own use: the selected item.
  expect(new URL(page.url()).hash).toBe('')
  expect(errors).toEqual([])
  await context.close()
})

test('the palette opens About in view with the focus on Copy', async () => {
  const context = await fresh()
  const { page, errors } = await open(context)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('about parley')
  await page.keyboard.press('Enter')
  await expect(page.locator('#about-title')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#about-copy')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#about-copy')).toBeFocused()
  expect(errors).toEqual([])
  await context.close()
})

test('where the browser copies nothing, the text stays selected and Copy does not say Copied', async () => {
  const context = await fresh()
  const { page, errors } = await open(context)
  await page.evaluate(`
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  `)
  await pressIn(page, '#about-link')
  await page.click('#about-copy')
  await page.click('#about-copy')
  const field = page.locator('#about textarea')
  await expect(field).toHaveCount(1)
  await expect(field).toHaveValue(/^parley\nVersion: /)
  expect(
    await field.evaluate((t: { selectionStart: number; selectionEnd: number; value: string }) =>
      t.value.slice(t.selectionStart, t.selectionEnd),
    ),
  ).toBe(await field.inputValue())
  await expect(page.locator('#about-copy')).not.toContainText('Copied')
  expect(errors).toEqual([])
  await context.close()
})

test("About links to the server's load in a new tab; a page with no server has no link", async () => {
  const context = await fresh()
  const { page, errors } = await open(context)
  await pressIn(page, '#about-link')
  const link = page.locator('#about-server')
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', '/server')
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()])
  await expect(tab!).toHaveTitle('Server · parley')
  await expect(tab!.locator('[data-k="parley.documents"]')).toHaveText('1')
  // A page rendered without a server (a download, or `render`) has none.
  const file = join(dir, 'no-server.html')
  writeFileSync(
    file,
    renderPage(compose(JSON.parse(readFileSync(join(dir, `${DOC}.json`), 'utf8')))),
  )
  const plain = (await open(context, `file://${file}`)).page
  await expect(plain.locator('#about-server')).toHaveCount(0)
  expect(errors).toEqual([])
  await context.close()
})

for (const api of [true, false])
  test(`Copy takes the version, build, file and browser as text ${api ? 'with' : 'without'} a clipboard API`, async () => {
    const context = await fresh()
    if (api) await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const { page, errors } = await open(context)
    // Over plain http on the local network there is none.
    if (!api)
      await page.evaluate(`
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
        document.addEventListener('copy', () => {
          const t = document.activeElement;
          document.body.dataset.took = t.value.slice(t.selectionStart, t.selectionEnd);
        });
      `)
    await pressIn(page, '#about-link')
    await page.click('#about-copy')
    await expect(page.locator('#about-copy')).toContainText('Copied')
    const took = await page.evaluate<string>(
      api ? 'navigator.clipboard.readText()' : 'document.body.dataset.took',
    )
    const lines = took.split('\n')
    expect(lines.slice(0, 3)).toEqual(['parley', `Version: ${PKG.version}`, 'Build: source'])
    expect(lines[3]).toMatch(/^Served by: ./)
    expect(lines[4]).toBe('Status: Live: connected to the server')
    expect(lines[5]).toBe(`Browser: ${await page.evaluate(() => navigator.userAgent)}`)
    expect(lines).toHaveLength(6)
    await expect(page.locator('#about textarea')).toHaveCount(0)
    expect(errors).toEqual([])
    await context.close()
  })

for (const [name, type] of [
  ['Chromium', chromium],
  ['WebKit', webkit],
] as const)
  test(`a long server path stays inside Settings, and so does the Close button, in ${name}`, async () => {
    // It launches a browser of its own, which a busy machine takes long over.
    test.setTimeout(60_000)
    const file = `/Users/someone/${'alongfoldername/'.repeat(8)}parley.mjs`
    const other = startServer({ dir, port: 0, program: { file, at: 0, build: 'b' } })
    const own = await type.launch()
    try {
      const url = `http://127.0.0.1:${await other.ready}/d/${DOC}`
      const { page } = await open(await own.newContext(), url)
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 800 })
        await pressIn(page, '#about-link')
        await expect(page.locator('#about')).toContainText(file)
        const right = async (sel: string) => {
          const box = (await page.locator(sel).boundingBox())!
          return box.x + box.width
        }
        const edge = await right('#settings .sheet-body')
        expect(await right('#settings-close')).toBeLessThan(edge)
        expect(await right(`#about code:text-is("${file}")`)).toBeLessThan(edge)
        await page.click('#settings-close')
      }
    } finally {
      await own.close()
      await other.close()
    }
  })

/** The mark says `word`, its title says why, and About names the same state; then Settings closes. */
async function marked(page: Page, word: string, why: RegExp) {
  const mark = page.locator('#health')
  await expect(mark).toBeVisible({ timeout: 10_000 })
  await expect(mark).toHaveAccessibleName(word)
  await expect(mark).toHaveAttribute('title', why)
  await mark.click()
  await expect(page.locator('#about-status')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('#about-status')).toHaveText((await mark.getAttribute('title'))!)
  await expect(page.locator('#island-more')).toBeHidden()
  await page.click('#settings-close')
}

test('the mark shows while the server is away, and goes when it is back', async () => {
  const first = startServer({ dir, port: 0 })
  const at = await first.ready
  const context = await fresh()
  const { page, errors } = await open(context, `http://127.0.0.1:${at}/d/${DOC}`)
  await expect(page.locator('#health')).toBeHidden()
  await expect(page.locator('#about-status')).toHaveText('Live: connected to the server')
  await first.close()
  await marked(page, 'Offline', /can't reach the server/)
  await page.locator('#health').focus()
  const again = startServer({ dir, port: at })
  await again.ready
  try {
    await expect(page.locator('#health')).toBeHidden({ timeout: 20_000 })
    // It had the focus, and must not drop it on the body as it goes.
    await expect(page.locator('#island-bar')).toBeFocused()
    await expect(page.locator('#about-status')).toHaveText('Live: connected to the server')
    expect(errors).toEqual([])
    await context.close()
  } finally {
    await again.close()
  }
})

for (const how of ['no answer', '404'])
  test(`a page whose first answers fetch gets ${how} is offline, not static, and catches up`, async () => {
    const at = mkdtempSync(join(dir, 'first-'))
    copyFileSync(join(dir, `${DOC}.json`), join(at, `${DOC}.json`))
    const kept = join(at, `${DOC}.answers.json`)
    const own = startServer({ dir: at, port: 0 })
    const context = await fresh()
    try {
      const url = `http://127.0.0.1:${await own.ready}/d/${DOC}`
      const down = `**/a/${DOC}`
      // The route stays once the server is back: a request made while a route is removed can hang for good.
      let away = true
      await context.route(down, (r) =>
        !away ? r.continue() : how === '404' ? r.fulfill({ status: 404 }) : r.abort(),
      )
      const { page } = await open(context, url)
      // Its stream is open, which does not make it live.
      await page.waitForTimeout(500)
      await marked(page, 'Offline', /can't reach the server/)
      await expect(page.locator('body')).not.toHaveClass(/static/)
      away = false
      await expect(page.locator('#health')).toBeHidden({ timeout: 20_000 })
      await expect(page.locator('#persist')).toHaveText('saved to server')
      await expect(page.locator('#listener')).toHaveText('No agent listening')
      // Nothing was answered, so nothing is written.
      expect(existsSync(kept)).toBe(false)
      await page.close()

      away = true
      const second = (await open(context, url)).page
      await expect(second.locator('#health')).toBeVisible()
      await second.evaluate(`document.querySelector('#qpane input[type=radio]').click()`)
      away = false
      await expect(second.locator('#health')).toBeHidden({ timeout: 20_000 })
      await expect
        .poll(() => existsSync(kept) && Object.keys(JSON.parse(readFileSync(kept, 'utf8')).choices))
        .toHaveLength(1)
    } finally {
      await context.close()
      await own.close()
    }
  })

test('a rendered page on a plain web host is static', async () => {
  const text = readFileSync(join(dir, `${DOC}.json`), 'utf8')
  const html = renderPage(compose(JSON.parse(text)))
  const host = createServer((req, res) => {
    res.writeHead(req.url === '/page.html' ? 200 : 404, { 'content-type': 'text/html' })
    res.end(req.url === '/page.html' ? html : '')
  })
  await new Promise<void>((done) => host.listen(0, '127.0.0.1', done))
  const context = await fresh()
  try {
    const { port: at } = host.address() as { port: number }
    await marked(
      (await open(context, `http://127.0.0.1:${at}/page.html`)).page,
      'Static',
      /no server/,
    )
  } finally {
    await context.close()
    host.close()
  }
})

test('a static page and an outdated server each have their mark', async () => {
  const file = join(dir, 'static.html')
  const text = readFileSync(join(dir, `${DOC}.json`), 'utf8')
  writeFileSync(file, renderPage(compose(JSON.parse(text))))
  const context = await fresh()
  await marked((await open(context, `file://${file}`)).page, 'Static', /until you export them/)
  // The program file no longer holds the build this server runs.
  const program = { file, at: 0, build: '0123456789ab' }
  const old = startServer({ dir, port: 0, program })
  try {
    const url = `http://127.0.0.1:${await old.ready}/d/${DOC}`
    await marked((await open(context, url)).page, 'Out of date', /Restart it/)
    await context.close()
  } finally {
    await old.close()
  }
})

test('an open page gets its mark when a newer build arrives, and loses it when the old one is back', async () => {
  const file = join(dir, 'program.html')
  writeFileSync(file, 'build 0123456789ab')
  const program = { file, at: statSync(file).mtimeMs, build: '0123456789ab' }
  const own = startServer({ dir, port: 0, program })
  try {
    const context = await fresh()
    const { page } = await open(context, `http://127.0.0.1:${await own.ready}/d/${DOC}`)
    await expect(page.locator('#listener')).toHaveText('No agent listening')
    await expect(page.locator('#health')).toBeHidden()
    await page.evaluate('window.samePage = true')
    writeFileSync(file, 'build ba9876543210')
    await marked(page, 'Out of date', /Restart it/)
    // A second window shares the first one's stream, which has already told of it.
    const second = await open(context, page.url())
    await marked(second.page, 'Out of date', /Restart it/)
    await second.page.close()
    writeFileSync(file, 'build 0123456789ab ')
    await expect(page.locator('#health')).toBeHidden({ timeout: 10_000 })
    expect(await page.evaluate('window.samePage')).toBe(true)
    await context.close()
  } finally {
    await own.close()
  }
})

test('the mark fits beside the count in every style, width and button setting', async () => {
  test.setTimeout(60_000)
  const file = join(dir, 'fits.html')
  const program = { file, at: 0, build: '0123456789ab' }
  writeFileSync(file, 'another build')
  const old = startServer({ dir, port: 0, program })
  try {
    const url = `http://127.0.0.1:${await old.ready}/d/${DOC}`
    const context = await fresh()
    const { page } = await open(context, url)
    const faults: string[] = []
    for (const style of ['islands', 'bars'])
      for (const buttons of ['icons', 'labels', 'both'])
        for (const width of [1280, 768, 390, 320]) {
          await page.setViewportSize({ width, height: 800 })
          await page.evaluate(
            `document.querySelector('#corner-more [data-style-choice="${style}"]').click(); document.querySelector('#corner-more [data-buttons-choice="${buttons}"]').click()`,
          )
          await expect.poll(() => page.evaluate<boolean>(SETTLED)).toBe(true)
          const wrong = await page.evaluate<string[]>(`(() => {
            const box = (s) => document.querySelector(s).getBoundingClientRect(), m = box('#health'), out = [];
            if (m.left < 0 || m.right > innerWidth) out.push('off the screen');
            for (const s of ['#island-bar', '#corner .corner-bar', '#thumb']) { const o = box(s); if (Math.min(m.right, o.right) - Math.max(m.left, o.left) > 1 && Math.min(m.bottom, o.bottom) - Math.max(m.top, o.top) > 1) out.push('over ' + s); }
            const n = document.querySelector('#island-bar'); if (n.scrollWidth > n.clientWidth + 1) out.push('the count is cut');
            const h = document.querySelector('#health'); if (h.scrollWidth > h.clientWidth + 1) out.push('its word is cut');
            const w = h.querySelector('.w').getBoundingClientRect().width > 1.5; if (w !== ${buttons !== 'icons'}) out.push('its word');
            return out;
          })()`)
          faults.push(...wrong.map((w) => `${style} ${buttons} ${width}: ${w}`))
        }
    expect(faults).toEqual([])
    await context.close()
  } finally {
    await old.close()
  }
})
