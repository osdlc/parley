/**
 * `finding` blocks in a real browser: the filter chips hide and show findings, a frame sequence
 * inside a finding walks with Next, and selecting a region in a hidden frame of a hidden finding
 * clears the filters and shows the frame. Runs under `@playwright/test`; a missing Chromium fails
 * the run.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

const px = (fill: string) =>
  `data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22100%22%3E%3Crect width=%22200%22 height=%22100%22 fill=%22${fill}%22/%3E%3C/svg%3E`

test.describe('finding blocks', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = await chromium.launch()
    base = mkdtempSync(join(tmpdir(), 'parley-finding-'))
    writeFileSync(
      join(base, 'audit.json'),
      JSON.stringify({
        id: 'audit',
        title: 'Audit',
        created: '2026-11-21',
        questions: [{ id: 'q1', kind: 'text', prompt: 'Why is the button hidden?', about: 'ux-1' }],
        blocks: [
          {
            type: 'finding',
            id: 'ux-1',
            ref: 'UX-1',
            summary: 'The button is hidden',
            severity: 'blocker',
            area: 'Cart',
            evidence: [
              {
                id: 'flow',
                frames: [
                  { id: 'a', src: px('%23888'), alt: 'Before' },
                  {
                    id: 'b',
                    src: px('%23468'),
                    alt: 'After',
                    regions: [
                      { id: 'btn', title: 'Button', box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 } },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: 'finding',
            id: 'ux-2',
            ref: 'UX-2',
            summary: 'The label is low contrast',
            severity: 'nice',
            status: 'fixed',
            area: 'Pay',
          },
          {
            type: 'finding',
            id: 'ux-3',
            ref: 'UX-3',
            summary: 'The total jumps',
            severity: 'should',
            area: 'Pay',
          },
        ],
      }),
    )
    server = startServer({ dir: base, port: 0 })
    port = await server.ready
  })
  test.afterAll(async () => {
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async (): Promise<Page> => {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1280, height: 900 } }))
    await page.goto(`http://127.0.0.1:${port}/d/audit`)
    await page.waitForSelector('.steps.js')
    return page
  }
  const chip = (page: Page, k: string, v: string) =>
    page.locator(`.find-chip[data-k="${k}"][data-v="${v}"]`)
  const visible = (page: Page) => page.locator('.finding:visible')

  test('the chips appear with the script and filter the findings', async () => {
    const page = await open()
    await expect(page.locator('.finds-chips')).toBeVisible()
    await expect(visible(page)).toHaveCount(3)
    await chip(page, 'sev', 'blocker').click()
    await expect(chip(page, 'sev', 'blocker')).toHaveAttribute('aria-pressed', 'true')
    await expect(visible(page)).toHaveCount(1)
    await expect(visible(page)).toHaveAttribute('data-node', 'ux-1')
    // Clicking the pressed chip clears it; an area and a status chip combine.
    await chip(page, 'sev', 'blocker').click()
    await expect(visible(page)).toHaveCount(3)
    await chip(page, 'area', 'Pay').click()
    await expect(visible(page)).toHaveCount(2)
    await chip(page, 'status', 'fixed').click()
    await expect(visible(page)).toHaveCount(1)
    await expect(visible(page)).toHaveAttribute('data-node', 'ux-2')
    await page.close()
  })

  test('the first finding keeps the summary when it is filtered out', async () => {
    const page = await open()
    await chip(page, 'area', 'Pay').click()
    await expect(page.locator('.finding[data-node="ux-1"]')).toBeHidden()
    await expect(page.locator('.finds-bar')).toBeVisible()
    await page.close()
  })

  test('a frame sequence inside a finding walks with Next', async () => {
    const page = await open()
    await expect(page.locator('.steps-n')).toHaveText('1 of 2')
    await page.locator('.steps-next').click()
    await expect(page.locator('.steps-n')).toHaveText('2 of 2')
    await expect(page.locator('.steps-frame.cur [data-node]').first()).toHaveAttribute(
      'data-node',
      'ux-1.flow.b',
    )
    await page.close()
  })

  test('selecting a region in a hidden frame of a filtered-out finding shows it', async () => {
    const page = await open()
    await chip(page, 'area', 'Pay').click()
    await expect(page.locator('.finding[data-node="ux-1"]')).toBeHidden()
    await page.evaluate(`location.hash = 'ux-1.flow.b.btn'`)
    await expect(page.locator('.finding[data-node="ux-1"]')).toBeVisible()
    await expect(page.locator('.steps-n')).toHaveText('2 of 2')
    await expect(chip(page, 'area', 'Pay')).toHaveAttribute('aria-pressed', 'false')
    await expect(visible(page)).toHaveCount(3)
    await page.close()
  })

  test('a question that is about a filtered-out finding clears the filters', async () => {
    const page = await open()
    await chip(page, 'area', 'Pay').click()
    await expect(page.locator('.finding[data-node="ux-1"]')).toBeHidden()
    // The link sits in the question pane, which is folded away at this width.
    await page.locator('a.about[data-select="ux-1"]').first().dispatchEvent('click')
    await expect(page.locator('.finding[data-node="ux-1"]')).toBeVisible()
    await expect(visible(page)).toHaveCount(3)
    await page.close()
  })

  test('a live update that drops the chip clears its filter', async () => {
    const page = await open()
    await chip(page, 'area', 'Pay').click()
    await expect(visible(page)).toHaveCount(2)
    const file = join(base, 'audit.json')
    const before = readFileSync(file, 'utf8')
    try {
      const doc = JSON.parse(before)
      // Every finding in one area: the area group has a single value and draws no chip.
      for (const b of doc.blocks) b.area = 'Cart'
      writeFileSync(file, JSON.stringify(doc))
      await expect(page.locator('.find-chip[data-k="area"]')).toHaveCount(0)
      await expect(visible(page)).toHaveCount(3)
    } finally {
      writeFileSync(file, before)
    }
    await page.close()
  })
})
