/**
 * Document mode: `parley serve <file.md>` serves the markdown file as the page itself. The headings
 * fill the contents tree, a comment on selected words lands in the answers file beside the
 * markdown file, and an edit to the file updates the open page in place.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { type Browser, chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { selectWords } from './select-words.ts'

const WAIT = { timeout: 45_000 }
const MD = `# Release plan

Who ships what, and when.

## Goals

Ship the viewer before the freeze. See [the steps](#steps).

## Steps

1. Build the bundle
2. Run the tests

### Rollback

Revert the tag.
`

let browser: Browser
let dir: string
let file: string
let server: Server
let port = 0

test.beforeAll(async () => {
  browser = await chromium.launch()
  dir = mkdtempSync(join(tmpdir(), 'parley-doc-mode-'))
  file = join(dir, 'Release-Plan.md')
  writeFileSync(file, MD)
  server = startServer({ dir, file, port: 0, root: dir })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
})

async function open() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = cspSafe(await context.newPage())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${port}/d/release-plan`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent !== '…'`,
    undefined,
    WAIT,
  )
  return { page, errors, context }
}
const sidecar = () => join(dir, 'release-plan.answers.json')

test('the markdown file is the page: headings fill the contents, sections take comments', async () => {
  test.setTimeout(60_000)
  const { page, errors, context } = await open()
  expect(await page.title()).toContain('Release plan')
  expect(
    await page.evaluate<string[]>(
      `[...document.querySelectorAll('#nav .nav-item')].map((a) => a.querySelector('.nav-title').textContent)`,
    ),
  ).toEqual(['Release plan', 'Goals', 'Steps', 'Rollback'])
  // Rollback nests under Steps.
  expect(
    await page.evaluate<string>(
      `document.querySelector('#nav [data-node="s-rollback"]').closest('.nav-sec').querySelector('.nav-row [data-node]').dataset.node`,
    ),
  ).toBe('s-steps')
  expect(await page.locator('#left [data-node="s-steps"] ol li').count()).toBe(2)
  // The comment controls: the comment box and the whole-document message box.
  expect(await page.locator('#composer').count()).toBe(1)
  expect(await page.locator('#chat textarea').count()).toBe(1)
  expect(errors).toEqual([])
  await context.close()
})

test('the first-visit card fits a markdown page, and a #heading link goes to its section', async () => {
  test.setTimeout(60_000)
  const { page, errors, context } = await open()
  const intro = await page.evaluate<string>(`document.querySelector('#intro-text').textContent`)
  expect(intro).not.toContain('numbered item')
  expect(intro).toContain('Select words')
  await page.click('#left [data-node="s-goals"] a[href="#s-steps"]')
  await page.waitForFunction(`location.hash === '#s-steps'`, undefined, WAIT)
  await page.waitForFunction(
    `(() => { const r = document.querySelector('#left [data-node="s-steps"]').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })()`,
    undefined,
    WAIT,
  )
  expect(errors).toEqual([])
  await context.close()
})

test('a comment on selected words lands in the answers file beside the markdown file', async () => {
  test.setTimeout(60_000)
  const { page, errors, context } = await open()
  const words = await selectWords(page, '#left [data-node="s-goals"] p')
  await page.waitForFunction(`!document.querySelector('#anno').hidden`, undefined, WAIT)
  await page.keyboard.press('c')
  await page.waitForFunction(`!document.querySelector('#composer').hidden`, undefined, WAIT)
  await page.fill('#composer textarea', 'Which freeze?')
  await page.click('#composer button[value="send"]')
  await expect
    .poll(() => {
      try {
        return (JSON.parse(readFileSync(sidecar(), 'utf8')) as Answers).comments.length
      } catch {
        return 0
      }
    }, WAIT)
    .toBe(1)
  const saved = (JSON.parse(readFileSync(sidecar(), 'utf8')) as Answers).comments[0]!
  expect(saved).toMatchObject({ node: 's-goals', text: 'Which freeze?' })
  expect(saved.selector).toMatchObject({ type: 'TextQuoteSelector', exact: words })
  expect(saved.sent).toBeTruthy()
  // The thread shows in the conversation pane under its section.
  await page.waitForFunction(
    `!!document.querySelector('#right li[data-comment="${saved.id}"]')`,
    undefined,
    WAIT,
  )
  expect(errors).toEqual([])
  await context.close()
})

test('an edit to the markdown file updates the open page in place', async () => {
  test.setTimeout(60_000)
  const { page, errors, context } = await open()
  await page.evaluate(`window.__kept = 1`)
  writeFileSync(file, `${MD}\n## Owners\n\nThe release lead.\n`)
  await page.waitForFunction(
    `!!document.querySelector('#nav [data-node="s-owners"]') && !!document.querySelector('#left [data-node="s-owners"]')`,
    undefined,
    WAIT,
  )
  // The same page, not a reload.
  expect(await page.evaluate<number>(`window.__kept`)).toBe(1)
  // The page can show the edit through its catch-up read before the server's 120 ms change timer
  // fires. A revert inside that window leaves the file as the server last announced it, so no
  // event is sent; wait it out.
  await sleep(300)
  writeFileSync(file, MD)
  await page.waitForFunction(
    `!document.querySelector('#left [data-node="s-owners"]')`,
    undefined,
    WAIT,
  )
  expect(errors).toEqual([])
  await context.close()
})
