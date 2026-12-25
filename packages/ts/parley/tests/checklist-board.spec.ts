/**
 * The checklist board on a served page: a column per state, and a reader sets a card's state from
 * its chip, by mouse or by keys. The card moves for that reader at once, for a second reader open
 * on the same document without a reload, and stays moved after a reload, with no policy violation.
 * With PARLEY_SHOTS=<folder> it also saves shots in light and dark.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  addInitScript(script: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  click(sel: string): Promise<void>
  focus(sel: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  screenshot(opts: { path: string; fullPage?: boolean }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const BOARD = readFileSync(join(import.meta.dirname, 'fixtures/team-board.json'), 'utf8')

let browser: Browser | undefined
let base = ''
let dir = ''
let server: Server | undefined
let port = 0
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
  base = mkdtempSync(join(tmpdir(), 'parley-board-'))
  dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'team-board.json'), BOARD)
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

async function open(theme: 'light' | 'dark' = 'light'): Promise<Page> {
  const page = cspSafe(await browser!.newPage())
  await page.addInitScript(
    `window.__violations = []; document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective))`,
  )
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`http://127.0.0.1:${port}/d/team-board`)
  await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
  return page
}

/** The card ids in each column, and the skipped fold. */
const columns = (page: Page) =>
  page.evaluate<Record<string, string[]>>(
    `Object.fromEntries([...document.querySelectorAll('.ck-col'), document.querySelector('.ck-skipped')].map((c) => [c.matches('.ck-col') ? c.getAttribute('aria-label').split(':')[0] : 'skip', [...c.querySelectorAll('.ck-card')].map((e) => e.dataset.node)]))`,
  )
const inColumn = (state: string, id: string) =>
  `[...document.querySelectorAll('.ck-col[aria-label^="${state}:"] .ck-card')].some((e) => e.dataset.node === '${id}')`

test('a column per state; a state set on one page shows on every page, and after a reload', async () => {
  test.setTimeout(45_000)
  const a = await open()
  const b = await open()
  expect(await columns(a)).toEqual({
    todo: ['s-dark', 'r-tag'],
    doing: ['s-shots', 'r-notes'],
    blocked: ['r-sign'],
    done: ['s-copy'],
    skip: ['r-win'],
  })
  // Each card names its state in words beside the glyph, and its group.
  expect(
    await a.evaluate<string>(
      `document.querySelector('.ck-card[data-node="r-sign"] .chips').textContent`,
    ),
  ).toBe('⊘ blockedRelease')
  // The chip is a button that opens a menu of states.
  const chip = '.ck-card[data-node="s-dark"] .chip[role=button]'
  await a.click(chip)
  expect(
    await a.evaluate<string[]>(
      `[...document.querySelectorAll('.ck-menu [role=menuitemradio]')].map((e) => e.textContent + (e.getAttribute('aria-checked') === 'true' ? ' *' : ''))`,
    ),
  ).toEqual(['☐ todo *', '◐ doing', '✔︎ done', '⊘ blocked', '– skip'])
  await a.click('.ck-menu [data-ck-set="done"]')
  await a.waitForFunction(inColumn('done', 's-dark'))
  // A reader's change is not the agent's: no "Updated by the agent" notice.
  expect(await a.evaluate<boolean>(`document.querySelector('#changes').hidden`)).toBe(true)
  // The other reader's page moves the card without a reload, and says who moved it.
  await b.waitForFunction(inColumn('done', 's-dark'), undefined, { timeout: 10_000 })
  expect(
    await b.evaluate<string>(
      `document.querySelector('.ck-card[data-node="s-dark"] .chip[class*="st-"]').title`,
    ),
  ).toMatch(/^Set to done by /)
  expect(await b.evaluate<boolean>(`document.querySelector('#changes').hidden`)).toBe(true)
  await b.reload()
  await b.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
  expect((await columns(b)).done).toEqual(['s-copy', 's-dark'])
  // By keys: focus the chip, Enter opens the menu, arrows move, Enter sets.
  await b.focus('.ck-card[data-node="r-tag"] .chip[role=button]')
  await b.keyboard.press('Enter')
  await b.waitForFunction(`document.activeElement.dataset.ckSet === 'todo'`)
  await b.keyboard.press('ArrowDown')
  await b.keyboard.press('Enter')
  await b.waitForFunction(inColumn('doing', 'r-tag'))
  await a.waitForFunction(inColumn('doing', 'r-tag'), undefined, { timeout: 10_000 })
  // Escape closes the menu and gives the chip its focus back.
  await b.focus('.ck-card[data-node="r-tag"] .chip[role=button]')
  await b.keyboard.press('Enter')
  await b.keyboard.press('Escape')
  expect(
    await b.evaluate<boolean>(
      `!document.querySelector('.ck-menu') && document.activeElement.matches('.chip[role=button]')`,
    ),
  ).toBe(true)
  // The states are in the answers file; the document is as the agent wrote it.
  const answers = JSON.parse(readFileSync(join(dir, 'team-board.answers.json'), 'utf8'))
  expect(Object.keys(answers.checks).sort()).toEqual(['r-tag', 's-dark'])
  expect(readFileSync(join(dir, 'team-board.json'), 'utf8')).toBe(BOARD)
  expect(await a.evaluate<string[]>('window.__violations')).toEqual([])
  expect(await b.evaluate<string[]>('window.__violations')).toEqual([])
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true })
    for (const theme of ['light', 'dark'] as const) {
      const shot = await open(theme)
      await shot.screenshot({ path: join(SHOTS, `checklist-board--${theme}.png`), fullPage: true })
      await shot.close()
    }
    await a.click('.ck-card[data-node="r-notes"] .chip[role=button]')
    await a.screenshot({ path: join(SHOTS, 'checklist-board--menu.png') })
  }
  await a.close()
  await b.close()
})
