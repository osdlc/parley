/**
 * Quick access to About parley in a real browser: the version at the foot of the corner's fold-out
 * opens it, and Copy takes what a bug report needs, also where the browser has no clipboard API. A
 * long server path leaves the Close button of Settings in the dialog.
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, type BrowserContext, chromium, expect, test, webkit } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { pressIn } from './panes.ts'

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
    expect(lines[4]).toBe(`Browser: ${await page.evaluate(() => navigator.userAgent)}`)
    expect(lines).toHaveLength(5)
    await expect(page.locator('#about textarea')).toHaveCount(0)
    expect(errors).toEqual([])
    await context.close()
  })

for (const [name, type] of [
  ['Chromium', chromium],
  ['WebKit', webkit],
] as const)
  test(`a long server path stays inside Settings, and so does the Close button, in ${name}`, async () => {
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
