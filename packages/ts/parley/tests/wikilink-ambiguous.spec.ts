/**
 * What a reader sees on an ambiguous `[[wikilink]]` in a real browser: with two files named README
 * the link points at the repo-root README (not the one under docs/), its tooltip names the path, and
 * a path-qualified link points at the file it names. With PARLEY_SHOTS=<folder> it also writes the
 * opened file's screenshots (PARLEY_SHOTS_TAG names the build, `after` by default).
 * Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { spawnRunner } from '@osdlc/command-seam'
import { chromium, expect, test } from '@playwright/test'

import { checkFile } from '../src/commands/check.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-21',
  blocks: [
    {
      type: 'prose',
      id: 'p',
      text: 'Start at [[README]]. The decision notes are in [[sdlc-cli/README|the CLI notes]].',
    },
  ],
}

test.describe('ambiguous wikilinks', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = (await chromium.launch()) as unknown as Browser
    base = mkdtempSync(join(tmpdir(), 'parley-wikilink-'))
    mkdirSync(join(base, 'docs/sdlc-cli'), { recursive: true })
    writeFileSync(join(base, 'docs/demo.json'), JSON.stringify(DOC))
    writeFileSync(join(base, 'README.md'), '# Project README\n\nThe repo root.\n')
    writeFileSync(join(base, 'docs/sdlc-cli/README.md'), '# SDLC CLI notes\n\nA nested README.\n')
    spawnRunner('git').run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('a bare name opens the repo root file; a path-qualified name opens the file it names', async () => {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1100, height: 600 })
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(`document.querySelectorAll('a.wikilink[title]').length === 2`)
    const links = await page.evaluate<{ text: string; href: string; title: string }[]>(
      `[...document.querySelectorAll('a.wikilink')].map((a) => ({ text: a.textContent, href: a.getAttribute('href'), title: a.title }))`,
    )
    const shots = process.env.PARLEY_SHOTS
    if (shots) {
      const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
      for (const theme of ['light', 'dark']) {
        await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]')?.click()`)
        await sleep(150)
        await page.screenshot({ path: join(shots, `wikilinks--document--${tag}--${theme}.png`) })
      }
      await page.goto(`http://127.0.0.1:${port}${links[0]!.href}`)
      for (const theme of ['light', 'dark']) {
        await page.evaluate(`document.documentElement.dataset.theme = '${theme}'`)
        await sleep(150)
        await page.screenshot({ path: join(shots, `wikilinks--opened--${tag}--${theme}.png`) })
      }
    }
    expect(links).toEqual([
      { text: 'README', href: '/f/README.md', title: 'README.md' },
      {
        text: 'the CLI notes',
        href: '/f/docs/sdlc-cli/README.md',
        title: 'docs/sdlc-cli/README.md',
      },
    ])
    // The redirect behind an unresolved click lands on the same file.
    const redirect = await fetch(`http://127.0.0.1:${port}/w/README`, { redirect: 'manual' })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get('location')).toBe('/f/README.md')
  })
})

test.describe('ambiguous wikilinks with no root file', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = (await chromium.launch()) as unknown as Browser
    base = mkdtempSync(join(tmpdir(), 'parley-wikilink-near-'))
    mkdirSync(join(base, 'docs/guide/deep'), { recursive: true })
    mkdirSync(join(base, 'docs/n'), { recursive: true })
    const doc = { ...DOC, id: 'near', blocks: [{ type: 'prose', id: 'p', text: 'See [[notes]].' }] }
    writeFileSync(join(base, 'docs/guide/near.json'), JSON.stringify(doc))
    writeFileSync(join(base, 'docs/guide/deep/notes.md'), '# Deep notes\n')
    writeFileSync(join(base, 'docs/n/notes.md'), '# Short path notes\n')
    spawnRunner('git').run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    server = startServer({ dir: join(base, 'docs/guide'), port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('the page, the /w/ redirect and check all pick the file nearest the document', async () => {
    const page = cspSafe(await browser.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/near`)
    await page.waitForFunction(`document.querySelector('a.wikilink[title]')`)
    const href = await page.evaluate<string>(
      `document.querySelector('a.wikilink').getAttribute('href')`,
    )
    // The shortest path would be docs/n/notes.md; the nearest is the file under the document's folder.
    expect(href).toBe('/f/docs/guide/deep/notes.md')
    const redirect = await fetch(`http://127.0.0.1:${port}/w/notes`, { redirect: 'manual' })
    expect(redirect.headers.get('location')).toBe('/f/docs/guide/deep/notes.md')
    const warnings = checkFile(join(base, 'docs/guide/near.json')).warnings
    expect(warnings.join('\n')).toContain('it opens docs/guide/deep/notes.md')
  })
})
