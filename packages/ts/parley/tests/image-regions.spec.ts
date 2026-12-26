/**
 * Image regions in a real browser. Boxes the agent marks on a figure are drawn faint, light up on
 * hover and Tab, and take a comment through the Threads tab, inline and in the expanded figure.
 * A region dragged on a file in the viewer saves a small PNG crop beside the answers, and
 * `parley answers` shows its path. A general comment in the viewer saves none. With
 * PARLEY_SHOTS=<folder> it also writes screenshots (PARLEY_SHOTS_TAG names the build).
 * Runs under `@playwright/test`; a missing Chromium fails the run.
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
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { crc32, deflateSync } from 'node:zlib'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { captureContext } from '@osdlc/cli-tool'
import { spawnRunner } from '@osdlc/command-seam'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import type { Answers } from '../src/lib/doc.ts'
import { CROP_MAX_SIDE, cropProblem } from '../src/lib/crop.ts'
import { cspSafe } from './csp-wait.ts'

const EXAMPLES = join(import.meta.dirname, '../examples/ui')
const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

/** A real PNG: an RGB gradient, so a crop of it is not blank. */
function gradientPng(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
    return Buffer.concat([head, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const rows = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3
      rows[o] = (x * 255) / w
      rows[o + 1] = (y * 255) / h
      rows[o + 2] = 128
    }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

let browser: Browser
let base: string
let docs: string
let server: Server
let port: number

test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-regions-'))
  docs = join(base, 'docs')
  mkdirSync(join(docs, 'x'), { recursive: true })
  mkdirSync(join(base, 'assets'))
  copyFileSync(join(EXAMPLES, 'checkout-regions.json'), join(docs, 'checkout-regions.json'))
  copyFileSync(join(EXAMPLES, 'x/checkout-mockup.svg'), join(docs, 'x/checkout-mockup.svg'))
  writeFileSync(join(base, 'assets/wide.png'), gradientPng(1600, 800))
  writeFileSync(
    join(docs, 'viewer.json'),
    JSON.stringify({
      id: 'viewer',
      title: 'Viewer',
      created: '2026-10-21',
      blocks: [{ type: 'prose', id: 'intro', text: 'See [the shot](assets/wide.png).' }],
    }),
  )
  spawnRunner('git').run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
  server = startServer({ dir: docs, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  test.setTimeout(60_000)
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})

const answers = (id: string): Answers => {
  try {
    return JSON.parse(readFileSync(join(docs, `${id}.answers.json`), 'utf8')) as Answers
  } catch {
    return { comments: [] } as unknown as Answers
  }
}
async function until(fn: () => boolean, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end && !fn();) await sleep(100)
  expect(fn()).toBe(true)
}
async function open(id: string, width = 1400, height = 900): Promise<Page> {
  const page = cspSafe(await browser.newPage({ viewport: { width, height } }))
  await page.goto(`http://127.0.0.1:${port}/d/${id}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
const afterOpacity = (page: Page, sel: string) =>
  page.evaluate<string>(`getComputedStyle(document.querySelector('${sel}'), '::after').opacity`)
async function shoot(page: Page, name: string) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  for (const theme of ['light', 'dark']) {
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
    await sleep(200)
    await page.screenshot({ path: join(SHOTS, `image-regions--${name}--${TAG}--${theme}.png`) })
  }
}

test.describe('regions on a figure', () => {
  test('boxes are faint at rest and show their label on hover and Tab', async () => {
    const page = await open('checkout-regions')
    const box = page.locator('.rg[data-node="mockup.pay"]')
    await expect(box).toBeVisible()
    expect(await afterOpacity(page, '.rg[data-node="mockup.pay"]')).toBe('0')
    await shoot(page, 'rest')
    await box.hover()
    await expect.poll(() => afterOpacity(page, '.rg[data-node="mockup.pay"]')).toBe('1')
    await expect(box).toHaveAttribute('aria-label', 'Region 2: Pay button')
    await page.mouse.move(0, 0)
    // Boxes take Tab like every item in the reading column.
    await expect.poll(() => afterOpacity(page, '.rg[data-node="mockup.pay"]')).toBe('0')
    await box.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect.poll(() => afterOpacity(page, '.rg[data-node="mockup.pay"]')).toBe('1')
    await page.close()
  })

  test('a click selects the region, opens its detail there, and a comment goes to it', async () => {
    const page = await open('checkout-regions')
    await page.locator('.rg[data-node="mockup.address"]').click()
    await expect(page.locator('body')).toHaveClass(/right-open/)
    await expect(page.locator('.rg[data-node="mockup.address"]')).toHaveClass(/\bon\b/)
    // Its detail opens in a callout under it; the figure's own fold stays shut, with the region's row lit.
    await expect(page.locator('.node-pop')).toBeVisible()
    await expect(page.locator('#more-mockup')).not.toHaveAttribute('open')
    await expect(page.locator('#more-mockup tr[data-node="mockup.address"]')).toHaveClass(/\bon\b/)
    await shoot(page, 'selected')
    await page.locator('#comment-here').click()
    // The click on Comment keeps the region selected.
    await expect(page.locator('.rg[data-node="mockup.address"]')).toHaveClass(/\bon\b/)
    await page.locator('#composer textarea').fill('One row is too tight')
    await page.locator('#composer button[value="send"]').click()
    await until(() =>
      answers('checkout-regions').comments.some((c) => c.text === 'One row is too tight'),
    )
    const c = answers('checkout-regions').comments.find((x) => x.text === 'One row is too tight')!
    expect(c.node).toBe('mockup.address')
    expect(c.selector).toBeUndefined()
    expect(c.sent).toBeDefined()
    await page.close()
  })

  test("a row in the figure's detail selects its box", async () => {
    const page = await open('checkout-regions')
    await page.locator('.fig').first().click()
    await page.locator('#more-mockup tr[data-node="mockup.summary"]').click()
    await expect(page.locator('.rg[data-node="mockup.summary"]')).toHaveClass(/\bon\b/)
    await page.close()
  })

  test('the expanded figure keeps the boxes, and a comment there goes to the region', async () => {
    const page = await open('checkout-regions', 1400, 900)
    await page.locator('#block-mockup .fig').hover()
    await page.locator('#block-mockup .fig .expand').click()
    await expect(page.locator('#lightbox')).toBeVisible()
    const copy = page.locator('#lightbox .rg[data-select="mockup.pay"]')
    await expect(copy).toBeVisible()
    expect(await page.locator('#lightbox .rg').count()).toBe(3)
    // The copy draws over the image at the same fractions.
    const at = await page.evaluate<number[]>(`(() => {
      const img = document.querySelector('#lightbox img').getBoundingClientRect()
      const r = document.querySelector('#lightbox .rg[data-select="mockup.pay"]').getBoundingClientRect()
      return [(r.left - img.left) / img.width, (r.top - img.top) / img.height, r.width / img.width, r.height / img.height]
    })()`)
    expect(at[0]).toBeCloseTo(0.06, 2)
    expect(at[1]).toBeCloseTo(0.78, 2)
    expect(at[2]).toBeCloseTo(0.2, 2)
    expect(at[3]).toBeCloseTo(0.1, 2)
    await copy.click()
    await expect(page.locator('body')).toHaveClass(/right-open/)
    await expect(copy).toHaveClass(/\bon\b/)
    await shoot(page, 'lightbox')
    await page.locator('#comment-here').click()
    await page.locator('#composer textarea').fill('Make it wider')
    await page.locator('#composer button[value="send"]').click()
    await until(() => answers('checkout-regions').comments.some((c) => c.text === 'Make it wider'))
    expect(answers('checkout-regions').comments.find((c) => c.text === 'Make it wider')!.node).toBe(
      'mockup.pay',
    )
    await page.close()
  })

  test('a shot in a story block takes regions too', async () => {
    const page = await open('checkout-regions')
    await page.locator('.rg[data-node="alt.header"]').click()
    await page.locator('#comment-here').click()
    await page.locator('#composer textarea').fill('Header looks flat')
    await page.locator('#composer button[value="send"]').click()
    await until(() =>
      answers('checkout-regions').comments.some((c) => c.text === 'Header looks flat'),
    )
    expect(
      answers('checkout-regions').comments.find((c) => c.text === 'Header looks flat')!.node,
    ).toBe('alt.header')
    await page.close()
  })
})

test.describe('the viewer saves a crop of a region comment', () => {
  async function openViewer(): Promise<Page> {
    const page = await open('viewer')
    await page.locator('a[href^="/f/assets/wide.png"]').click()
    await expect(page.locator('#viewer')).toBeVisible()
    await page.waitForFunction(
      `document.querySelector('#viewer-doc img')?.complete && document.querySelector('#viewer-doc img').naturalWidth > 0`,
    )
    return page
  }

  test('the crop is saved, at most 512 px, and `parley answers` shows its path', async () => {
    const page = await openViewer()
    const stage = (await page.locator('#viewer-doc .stage').boundingBox())!
    // 60% of the width and half the height: 960 x 400 px of the original, so the crop is scaled down.
    await page.mouse.move(stage.x + stage.width * 0.1, stage.y + stage.height * 0.2)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width * 0.7, stage.y + stage.height * 0.7, { steps: 4 })
    await page.mouse.up()
    await page.locator('#composer textarea').fill('What is in this corner?')
    await shoot(page, 'viewer-form')
    await page.locator('#composer button[value="send"]').click()
    await until(() => answers('viewer').comments.some((c) => c.text === 'What is in this corner?'))
    const c = answers('viewer').comments.find((x) => x.text === 'What is in this corner?')!
    expect(c.node).toBe('f:assets/wide.png')
    expect(c.selector?.type).toBe('FragmentSelector')
    expect(c.crop).toBe(`x/crops/viewer/${c.id}.png`)
    const file = join(docs, c.crop!)
    expect(existsSync(file)).toBe(true)
    const bytes = readFileSync(file)
    expect(cropProblem(bytes)).toBeUndefined()
    const w = bytes.readUInt32BE(16)
    const h = bytes.readUInt32BE(20)
    // 960 x 400 scaled to 512 on the longest side.
    expect(Math.max(w, h)).toBe(CROP_MAX_SIDE)
    expect(w / h).toBeCloseTo(960 / 400, 1)
    const ctx = captureContext({ cwd: docs })
    expect(await answersMain(['viewer', docs], ctx)).toBe(0)
    expect(ctx.io.out).toContain(`crop ${c.crop}`)
    await page.close()
  })

  test('a small region keeps its size', async () => {
    const page = await openViewer()
    const stage = (await page.locator('#viewer-doc .stage').boundingBox())!
    // 10% x 10% of 1600 x 800 = 160 x 80 px.
    await page.mouse.move(stage.x + stage.width * 0.8, stage.y + stage.height * 0.8)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width * 0.9, stage.y + stage.height * 0.9, { steps: 3 })
    await page.mouse.up()
    await page.locator('#composer textarea').fill('A small one')
    await page.locator('#composer button[value="send"]').click()
    await until(() => answers('viewer').comments.some((c) => c.text === 'A small one'))
    const c = answers('viewer').comments.find((x) => x.text === 'A small one')!
    const bytes = readFileSync(join(docs, c.crop!))
    expect(Math.abs(bytes.readUInt32BE(16) - 160)).toBeLessThanOrEqual(2)
    expect(Math.abs(bytes.readUInt32BE(20) - 80)).toBeLessThanOrEqual(2)
    await page.close()
  })

  test('a general comment on the file writes no crop', async () => {
    const page = await openViewer()
    await page.locator('#viewer-form textarea').fill('Looks fine overall')
    await page.locator('#viewer-form button[value="send"]').click()
    await until(() => answers('viewer').comments.some((c) => c.text === 'Looks fine overall'))
    const c = answers('viewer').comments.find((x) => x.text === 'Looks fine overall')!
    expect(c.crop).toBeUndefined()
    expect(existsSync(join(docs, 'x', 'crops', 'viewer', `${c.id}.png`))).toBe(false)
    await page.close()
  })

  test('a page drawn on a canvas (as a PDF page is) is cropped the same way', async () => {
    const page = await openViewer()
    // pdf.js loads from a CDN; a canvas in the stage takes the same branch of the crop code.
    await page.evaluate(`(() => {
      const stage = document.querySelector('#viewer-doc .stage');
      const c = document.createElement('canvas'); c.width = 1000; c.height = 500;
      const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 1000, 500);
      stage.querySelector('img').replaceWith(c);
    })()`)
    const stage = (await page.locator('#viewer-doc .stage').boundingBox())!
    await page.mouse.move(stage.x + stage.width * 0.75, stage.y + stage.height * 0.05)
    await page.mouse.down()
    await page.mouse.move(stage.x + stage.width * 0.95, stage.y + stage.height * 0.45, { steps: 3 })
    await page.mouse.up()
    await page.locator('#composer textarea').fill('From a canvas')
    await page.locator('#composer button[value="send"]').click()
    await until(() => answers('viewer').comments.some((c) => c.text === 'From a canvas'))
    const c = answers('viewer').comments.find((x) => x.text === 'From a canvas')!
    const bytes = readFileSync(join(docs, c.crop!))
    expect(cropProblem(bytes)).toBeUndefined()
    // 20% x 40% of 1000 x 500 px.
    expect(Math.abs(bytes.readUInt32BE(16) - 200)).toBeLessThanOrEqual(2)
    expect(Math.abs(bytes.readUInt32BE(20) - 200)).toBeLessThanOrEqual(2)
    await page.close()
  })
})
