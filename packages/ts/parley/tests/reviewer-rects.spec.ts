/**
 * Boxes a reviewer draws on images in the reading: a mouse drag, the keyboard button, a finger at
 * 400 px, the box and its thread selecting each other, the box after a reload, crops, and axe. With
 * PARLEY_SHOTS=<folder> it also writes screenshots (PARLEY_SHOTS_TAG names the build).
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { captureContext } from '@osdlc/cli-tool'
import { spawnRunner } from '@osdlc/command-seam'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import type { Answers, Comment } from '../src/lib/doc.ts'
import { cropProblem } from '../src/lib/crop.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread } from './panes.ts'
import { selectWords } from './select-words.ts'

const EXAMPLES = join(import.meta.dirname, '../examples/ui')
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const DOC = 'checkout-regions'

let browser: Browser
let base: string
let docs: string
let server: Server
let port: number

test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-rects-'))
  docs = join(base, 'docs')
  mkdirSync(join(docs, 'x'), { recursive: true })
  copyFileSync(join(EXAMPLES, `${DOC}.json`), join(docs, `${DOC}.json`))
  copyFileSync(join(EXAMPLES, 'x/checkout-mockup.svg'), join(docs, 'x/checkout-mockup.svg'))
  server = startServer({ dir: docs, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})
// Each test starts from no answers.
test.beforeEach(() => rmSync(join(docs, `${DOC}.answers.json`), { force: true }))

const comments = (): Comment[] => {
  try {
    return (JSON.parse(readFileSync(join(docs, `${DOC}.answers.json`), 'utf8')) as Answers).comments
  } catch {
    return []
  }
}
const byText = (t: string) => comments().find((c) => c.text === t)
async function until(fn: () => boolean, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end && !fn();) await sleep(100)
  expect(fn()).toBe(true)
}
async function open(width = 1400, opts: { hasTouch?: boolean; scheme?: 'dark' } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height: 900 },
    hasTouch: !!opts.hasTouch,
    colorScheme: opts.scheme ?? 'light',
  })
  const page = cspSafe(await ctx.newPage())
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
const FIG = '#block-mockup .fig-stage'
const BTN = '#block-mockup .rect-btn'
async function shoot(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
    await sleep(250)
    const w = page.viewportSize()!.width
    await page.screenshot({ path: join(SHOTS, `rect--${name}--${w}--${TAG}--${theme}.png`) })
  }
}
/** Drag with the mouse from (x0, y0) to (x1, y1), in fractions of the image. */
async function drag(page: Page, sel: string, x0: number, y0: number, x1: number, y1: number) {
  await page.locator(`${sel} > img`).scrollIntoViewIfNeeded()
  const b = (await page.locator(`${sel} > img`).boundingBox())!
  await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 5 })
  await page.mouse.up()
}
async function send(page: Page, text: string) {
  await page.locator('#composer textarea').fill(text)
  await page.locator('#composer button[value="send"]').click()
  await until(() => !!byText(text)?.sent)
  return byText(text)!
}
const boxOf = (c: Comment) => {
  const m = /xywh=percent:([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+)/.exec(
    c.selector?.type === 'FragmentSelector' ? c.selector.value : '',
  )!
  return m.slice(1).map(Number)
}

test('a mouse drag on a figure makes a region thread with a crop, and answers reports it', async () => {
  const page = await open()
  await drag(page, FIG, 0.1, 0.3, 0.5, 0.6)
  await expect(page.locator('#composer')).toBeVisible()
  await expect(page.locator('#composer-quote')).toHaveText('Region')
  await shoot(page, 'form')
  const c = await send(page, 'Too much space here')
  expect(c.node).toBe('mockup')
  expect(c.selector?.type).toBe('FragmentSelector')
  expect(c.selector && 'src' in c.selector ? c.selector.src : undefined).toBeUndefined()
  const [x, y, w, h] = boxOf(c)
  expect(x).toBeCloseTo(10, 0)
  expect(y).toBeCloseTo(30, 0)
  expect(w).toBeCloseTo(40, 0)
  expect(h).toBeCloseTo(30, 0)
  expect(c.crop).toBe(`x/crops/${DOC}/${c.id}.png`)
  expect(cropProblem(readFileSync(join(docs, c.crop!)))).toBeUndefined()
  // The box stays over the image and the thread opens in the right pane.
  await expect(page.locator(`${FIG} .region.rv[data-region="${c.id}"]`)).toBeVisible()
  await expect(page.locator(`#right li[data-comment="${c.id}"]`)).toBeVisible()
  await shoot(page, 'saved')
  const ctx = captureContext({ cwd: docs })
  expect(await answersMain([DOC, docs], ctx)).toBe(0)
  expect(ctx.io.out).toMatch(/region x 0\.1\d* y 0\.3\d* w 0\.4\d* h 0\.3\d* on image mockup/)
  expect(ctx.io.out).toContain(`crop ${c.crop}`)
  await page.close()
})

test('a click on a figure still selects it and draws nothing', async () => {
  const page = await open()
  await page.locator(`${FIG} > img`).click({ position: { x: 300, y: 30 } })
  await expect(page.locator('#composer')).toBeHidden()
  await expect(page.locator('.region.draft')).toHaveCount(0)
  await expect(page.locator('#block-mockup .fig')).toHaveClass(/\bon\b/)
  await page.close()
})

test('a drag that starts on a box of the agent draws a box, wherever on it the press lands', async () => {
  const page = await open()
  const cancelled = `window.cancelled = 0; document.addEventListener('pointercancel', () => window.cancelled++, true)`
  await page.evaluate(cancelled)
  await page.locator(`${FIG} > img`).scrollIntoViewIfNeeded()
  const box = (await page.locator(`${FIG} .rg`).first().boundingBox())!
  for (const fy of [0.1, 0.3, 0.5, 0.7, 0.9])
    for (const dy of [0, 0.5]) {
      const x = box.x + box.width * 0.4
      const y = box.y + box.height * fy + dy
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 200, y + 90, { steps: 5 })
      await page.mouse.up()
      await expect(page.locator('#composer'), `from ${fy}, ${dy}`).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('#composer')).toBeHidden()
    }
  expect(await page.evaluate('window.cancelled')).toBe(0)
  await page.context().close()
})

test('a press on an image keeps an open comment, on a box or on words', async () => {
  const page = await open()
  await drag(page, FIG, 0.1, 0.3, 0.5, 0.6)
  await page.locator('#composer textarea').fill('Half written')
  await page.locator(`${FIG} > img`).click({ position: { x: 300, y: 30 } })
  await expect(page.locator('#composer')).toBeVisible()
  await expect(page.locator('#composer textarea')).toHaveValue('Half written')
  await expect(page.locator(`${FIG} .region.draft`)).toHaveCount(1)
  await page.locator('#composer .cancel').click()
  await selectWords(page, '#block-intro p')
  await page.locator('#anno-start').click()
  await page.locator('#composer textarea').fill('About the words')
  await page.locator(`${FIG} > img`).click({ position: { x: 300, y: 30 } })
  await expect(page.locator('#composer')).toBeVisible()
  await expect(page.locator('#composer textarea')).toHaveValue('About the words')
  // Behind a closed dock the form does not hold up a new box, which starts empty.
  await page.locator('[data-conv-close]').click()
  await page.locator(BTN).click()
  await expect(page.locator(`${FIG} .region.draft`)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#composer-quote')).toHaveText('Region')
  await expect(page.locator('#composer textarea')).toHaveValue('')
  // The words have theirs still.
  await selectWords(page, '#block-intro p')
  await page.locator('#anno-start').click()
  await expect(page.locator('#composer textarea')).toHaveValue('About the words')
  await page.close()
})

test('the keyboard places, moves and sizes a box, and Escape cancels', async () => {
  const page = await open()
  await page.locator(`${BTN}`).focus()
  await page.keyboard.press('Enter')
  const draft = page.locator(`${FIG} .region.draft`)
  await expect(draft).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(draft).toHaveCount(0)
  await expect(page.locator(`${BTN}`)).toBeFocused()
  await page.keyboard.press('Enter')
  // Start 35,35 30x30: two steps left, one up, then one wider and one taller.
  for (const k of ['ArrowLeft', 'ArrowLeft', 'ArrowUp', 'Shift+ArrowRight', 'Shift+ArrowDown'])
    await page.keyboard.press(k)
  await shoot(page, 'keyboard')
  await page.keyboard.press('Enter')
  await expect(page.locator('#composer textarea')).toBeFocused()
  const c = await send(page, 'Placed by keys')
  expect(boxOf(c)).toEqual([31, 33, 32, 32])
  // Closing the form, by sending or by Escape, puts focus back on the image's button.
  await expect(page.locator(BTN)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(page.locator('#composer')).toBeHidden()
  await expect(page.locator(BTN)).toBeFocused()
  // Tabbing away from a placed box cancels it, so the image scrolls under a finger again.
  await page.keyboard.press('Enter')
  await expect(draft).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(draft).toHaveCount(0)
  await expect(page.locator(`${FIG}.drawing`)).toHaveCount(0)
  await expect(page.locator(BTN)).toHaveAttribute(
    'aria-label',
    'Comment on a region of A checkout page: an address and payment form on the left, an order summary on the right',
  )
  await page.close()
})

test('a box and its thread select each other, and the box comes back after a reload', async () => {
  let page = await open()
  await drag(page, FIG, 0.6, 0.2, 0.9, 0.5)
  const c = await send(page, 'Summary is cramped')
  await page.close()
  page = await open()
  const box = page.locator(`${FIG} .region.rv[data-region="${c.id}"]`)
  await expect(box).toBeVisible()
  await box.click()
  const li = page.locator(`#right li[data-comment="${c.id}"]`)
  await expect(li).toBeVisible()
  await expect(box).toHaveClass(/\bon\b/)
  // Another box, then the first thread selects its box again.
  await drag(page, FIG, 0.1, 0.1, 0.3, 0.2)
  const d = await send(page, 'Header')
  await page.locator(`#right li[data-comment="${d.id}"] .text`).click()
  await expect(page.locator(`${FIG} .region.rv[data-region="${d.id}"]`)).toHaveClass(/\bon\b/)
  await expect(box).not.toHaveClass(/\bon\b/)
  await openThread(page, c.id)
  await expect(box).toHaveClass(/\bon\b/)
  await page.close()
})

test('a box on a shot in a story block names the image by its src', async () => {
  const page = await open()
  await drag(page, '#block-states .fig-stage', 0.2, 0.2, 0.6, 0.6)
  const c = await send(page, 'On the shot')
  expect(c.node).toBe('states')
  expect(c.selector && 'src' in c.selector ? c.selector.src : '').toBe('x/checkout-mockup.svg')
  await expect(page.locator(`#block-states .region.rv[data-region="${c.id}"]`)).toBeVisible()
  await page.close()
})

test('a comment on a region the agent marked saves a crop', async () => {
  const page = await open()
  await page.locator('.rg[data-node="mockup.pay"]').click()
  await page.locator('#comment-here').click()
  await page.locator('#composer textarea').fill('Wider button')
  await page.locator('#composer button[value="send"]').click()
  await until(() => !!byText('Wider button'))
  const c = byText('Wider button')!
  expect(c.node).toBe('mockup.pay')
  expect(c.crop).toBe(`x/crops/${DOC}/${c.id}.png`)
  expect(Object.keys(c).slice(0, 5)).toEqual(['id', 'node', 'text', 'crop', 'at'])
  const png = readFileSync(join(docs, c.crop!))
  expect(cropProblem(png)).toBeUndefined()
  // 20% x 10% of the 640 x 400 mockup.
  expect(Math.abs(png.readUInt32BE(16) - 128)).toBeLessThanOrEqual(2)
  expect(Math.abs(png.readUInt32BE(20) - 40)).toBeLessThanOrEqual(2)
  await page.close()
})

test('a box drawn in the expanded figure goes to the figure', async () => {
  const page = await open()
  await page.locator('#block-mockup .fig .expand').click()
  await drag(page, '#lightbox .fig-stage', 0.4, 0.4, 0.6, 0.6)
  // The form shows the box in the open figure.
  await page.click('#composer-show')
  await expect(page.locator('#lightbox .region.draft')).toHaveClass(/goto-flash/)
  const c = await send(page, 'From the lightbox')
  expect(c.node).toBe('mockup')
  await expect(page.locator(`#lightbox .region.rv[data-region="${c.id}"]`)).toBeVisible()
  await page.close()
})

test('a finger draws a box at 400 px after the button, and scrolls before it', async () => {
  const page = await open(400, { hasTouch: true })
  await page.locator(FIG).scrollIntoViewIfNeeded()
  await page.locator(`${BTN}`).tap()
  await expect(page.locator(`${FIG} .region.draft`)).toBeVisible()
  const b = (await page.locator(`${FIG} > img`).boundingBox())!
  const cdp = await page.context().newCDPSession(page)
  const at = (fx: number, fy: number) => [{ x: b.x + b.width * fx, y: b.y + b.height * fy }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.2, 0.2) })
  for (const f of [0.3, 0.4, 0.5, 0.6])
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(f, f) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('#composer')).toBeVisible()
  await shoot(page, 'touch')
  const c = await send(page, 'From a finger')
  const [x, y, w, h] = boxOf(c)
  expect(x).toBeCloseTo(20, 0)
  expect(y).toBeCloseTo(20, 0)
  expect(w).toBeCloseTo(40, 0)
  expect(h).toBeCloseTo(40, 0)
  await page.close()
})

test('axe finds no serious issue with boxes drawn and one being placed, light and dark', async () => {
  test.setTimeout(90_000)
  for (const scheme of [undefined, 'dark'] as const) {
    rmSync(join(docs, `${DOC}.answers.json`), { force: true })
    const page = await open(1400, scheme ? { scheme } : {})
    await drag(page, FIG, 0.1, 0.3, 0.5, 0.6)
    await send(page, `Axe ${scheme ?? 'light'}`)
    await page.locator(`${BTN}`).click()
    await page.evaluate(AXE)
    const bad = await page.evaluate<
      string[]
    >(`axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], resultTypes: ['violations'] })
      .then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').flatMap((v) => v.nodes.map((n) => v.id + ' ' + n.target.join(' ') + ' ' + n.failureSummary)))`)
    expect(bad, scheme).toEqual([])
    await page.close()
  }
})

test('print shows sent boxes and hides the button', async () => {
  const page = await open()
  await drag(page, FIG, 0.1, 0.3, 0.5, 0.6)
  const c = await send(page, 'For print')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator(`${FIG} .region.rv[data-region="${c.id}"]`)).toBeVisible()
  await expect(page.locator(`${BTN}`)).toBeHidden()
  expect(existsSync(join(docs, c.crop!))).toBe(true)
  await page.close()
})

test('a box on an image in a markdown document stores its repo path; small inline images stay inline', async () => {
  test.setTimeout(60_000)
  const dir = mkdtempSync(join(tmpdir(), 'parley-rects-md-'))
  mkdirSync(join(dir, 'my shots'))
  copyFileSync(join(EXAMPLES, 'x/checkout-mockup.svg'), join(dir, 'my shots/a b.svg'))
  const icon =
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#c33"/></svg>'
  writeFileSync(join(dir, 'icon.svg'), icon)
  const file = join(dir, 'Notes.md')
  writeFileSync(
    file,
    '# Notes\n\n## Screen\n\nIcons ![one](icon.svg) and ![two](icon.svg) on a line.\n\n![The screen](my%20shots/a%20b.svg)\n',
  )
  // The server's /f/ serves files from a git checkout.
  spawnRunner('git').run(['init', '-q'], { cwd: dir, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
  const md = startServer({ dir, file, port: 0, root: dir })
  const mdPort = await md.ready
  try {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1400, height: 900 } }))
    await page.goto(`http://127.0.0.1:${mdPort}/d/notes`)
    await page.waitForFunction(
      `document.querySelector('#persist')?.textContent === 'saved to server'`,
    )
    // The two icons share a line and get no button.
    const icons = page.locator('#left img[alt="one"], #left img[alt="two"]')
    await expect(icons).toHaveCount(2)
    const [a, b] = [(await icons.nth(0).boundingBox())!, (await icons.nth(1).boundingBox())!]
    expect(Math.abs(a.y - b.y)).toBeLessThan(2)
    expect(await page.locator('#left img[alt="one"] ~ .rect-btn').count()).toBe(0)
    const shot = '#left .fig-stage:has(img[alt="The screen"])'
    await expect(page.locator(`${shot} .rect-btn`)).toHaveAttribute(
      'aria-label',
      'Comment on a region of The screen',
    )
    await drag(page, shot, 0.1, 0.1, 0.5, 0.5)
    await page.locator('#composer textarea').fill('In the doc')
    await page.locator('#composer button[value="send"]').click()
    const read = () => {
      try {
        return (
          JSON.parse(readFileSync(join(dir, 'notes.answers.json'), 'utf8')) as Answers
        ).comments.find((c) => c.text === 'In the doc')
      } catch {
        return undefined
      }
    }
    await until(() => !!read()?.sent)
    const c = read()!
    expect(c.selector && 'src' in c.selector ? c.selector.src : '').toBe('my shots/a b.svg')
    expect(c.crop).toBe(`x/crops/notes/${c.id}.png`)
    const ctx = captureContext({ cwd: dir })
    expect(await answersMain(['notes', dir], ctx)).toBe(0)
    expect(ctx.io.out).toMatch(
      /region x 0\.1\d* y 0\.1\d* w 0\.4\d* h 0\.4\d* on image my shots\/a b\.svg\n/,
    )
    await expect(page.locator(`#left .region.rv[data-region="${c.id}"]`)).toBeVisible()
    await page.close()
  } finally {
    await md.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
