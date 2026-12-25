/**
 * A tile holds a long change: no element in a tile runs past the tile's edge, and the page does not
 * scroll sideways, at a phone width and a desktop width. Runs under `@playwright/test`; a missing
 * Chromium fails the run.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { compose, type ParleyDoc } from '../src/lib/compose.ts'
import { renderPage } from '../src/lib/shell.ts'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  close(): Promise<void>
}
interface Browser {
  newPage(opts: { viewport: { width: number; height: number } }): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const DOC: ParleyDoc = {
  id: 'extremes',
  title: 'Extremes',
  summary: 'Extreme values in tiles.',
  created: '2026-10-17',
  blocks: [
    {
      id: 'm',
      type: 'metrics',
      layout: 'tiles',
      columns: [
        { id: 'a', title: 'main' },
        { id: 'b', title: 'PR' },
      ],
      compare: ['a', 'b'],
      measures: [
        { id: 'tiny', title: 'tiny', unit: 's', better: 'lower', values: { a: 1e-25, b: 3e-25 } },
        {
          id: 'noise',
          title: 'noise',
          unit: 's',
          better: 'lower',
          values: { a: 1e9, b: 1e9 + 0.0001 },
        },
        { id: 'huge', title: 'huge', better: 'lower', values: { a: 1e300, b: 3e300 } },
        {
          id: 'long',
          title: 'long',
          unit: 'milliseconds-per-request',
          better: 'lower',
          values: { a: 1.5e21, b: 4.5e21 },
        },
      ],
    },
  ],
} as unknown as ParleyDoc

// Every element in a tile must end inside the tile.
const OVERFLOWS = `(() => {
  const out = []
  for (const tile of document.querySelectorAll('.mt-tile')) {
    const edge = tile.getBoundingClientRect().right + 0.5
    for (const el of tile.querySelectorAll('*'))
      if (el.getBoundingClientRect().right > edge) out.push(el.className || el.tagName)
  }
  const root = document.documentElement
  if (root.scrollWidth > root.clientWidth) out.push('page')
  return out
})()`

test.describe('long changes in metrics tiles', () => {
  let dir = ''
  test.beforeAll(() => {
    if (!browser) throw new Error('Chromium did not launch')
    dir = mkdtempSync(join(tmpdir(), 'parley-tiles-'))
    writeFileSync(join(dir, 'page.html'), renderPage(compose(DOC)))
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    rmSync(dir, { recursive: true, force: true })
  })

  for (const width of [375, 1400])
    test(`nothing in a tile runs past its edge at ${width} px`, async () => {
      const page = await browser!.newPage({ viewport: { width, height: 900 } })
      try {
        await page.goto(`file://${join(dir, 'page.html')}`)
        expect(await page.evaluate<string[]>(OVERFLOWS)).toEqual([])
      } finally {
        await page.close()
      }
    })
})
