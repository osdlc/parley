/**
 * The server mounted at `/parley` in a host's own HTTP server, in a real browser: the page saves an
 * answer, shows an agent reply as it lands and opens a project file, and every request it makes
 * is under `/parley/`, so none reaches the host's own routes. Two mounts on one origin each get
 * their own live updates.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { chromium, expect, test } from '@playwright/test'

import { createHandler } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

const DOC = {
  id: 'demo',
  title: 'Which cache?',
  created: '2026-10-18',
  blocks: [{ id: 'why', type: 'prose', text: 'Read [the notes](NOTES.md) first, or [[NOTES]].' }],
  questions: [
    {
      id: 'cache',
      prompt: 'Which cache should we use?',
      kind: 'single',
      options: [
        { id: 'redis', title: 'Redis' },
        { id: 'memory', title: 'In-process memory' },
      ],
    },
  ],
}

test('a page mounted under a path saves, syncs and opens files under it', async () => {
  test.setTimeout(60_000)
  const dir = mkdtempSync(join(tmpdir(), 'parley-mount-'))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  writeFileSync(join(dir, 'NOTES.md'), '# Notes\n\nOrder reads take 900 ms at peak.\n')
  // Project files are the ones git lists.
  const git = spawnRunner('git')
  const env = { GIT_CONFIG_GLOBAL: '/dev/null' }
  git.run(['init', '-q'], { cwd: dir, env })
  git.run(['add', 'NOTES.md'], { cwd: dir, env })
  const handler = createHandler({ dir, base: '/parley', root: dir })
  const host = createServer((req, res) => {
    if (!handler.handle(req, res)) res.writeHead(404, { 'content-type': 'text/plain' }).end('host')
  })
  await new Promise<void>((done) => host.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
  const browser = await chromium.launch()
  try {
    const page = cspSafe(await browser.newPage())
    const paths: string[] = []
    const failed: string[] = []
    const errors: string[] = []
    page.on('request', (r) => {
      const u = new URL(r.url())
      if (u.origin === at) paths.push(u.pathname)
    })
    page.on('response', (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`)
    })
    page.on('pageerror', (e) => errors.push(String(e)))

    await page.goto(`${at}/parley/d/demo`)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    await showQuestions(page)
    await page.locator('input[data-question="cache"][value="memory"]').check()
    const file = join(dir, 'demo.answers.json')
    await expect
      .poll(() => {
        try {
          return JSON.parse(readFileSync(file, 'utf8')).choices.cache?.selected
        } catch {
          return undefined
        }
      })
      .toEqual(['memory'])

    // An agent reply, sent the way the CLI sends it, reaches the open page through the events.
    const reply = await fetch(`${at}/parley/a/demo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'reply', to: 'cache', text: 'Memory it is, for now.' }),
    })
    expect(reply.status).toBe(200)
    await expect(page.getByText('Memory it is, for now.').first()).toBeVisible()

    // A wikilink resolves through the mounted /resolve and links to the mounted /f/.
    await page.waitForFunction(`document.querySelector('a.wikilink[title]')`)
    expect(await page.locator('a.wikilink').first().getAttribute('href')).toBe('/parley/f/NOTES.md')

    // A repo link opens the file in the page's viewer, through the mounted /f/.
    await page.locator('a[href="/parley/f/NOTES.md"]').first().click()
    await expect(page.locator('#viewer-path')).toHaveText('NOTES.md')
    await expect(page.getByText('Order reads take 900 ms at peak.').first()).toBeVisible()

    expect(paths.length).toBeGreaterThan(3)
    expect(paths.filter((p) => p !== '/favicon.ico' && !p.startsWith('/parley/'))).toEqual([])
    expect(failed.filter((f) => !f.endsWith('/favicon.ico'))).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await browser.close()
    await handler.close()
    host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('two mounts on one origin each get their own live updates', async () => {
  test.setTimeout(60_000)
  const dirs = ['alpha', 'beta'].map((name) => {
    const dir = mkdtempSync(join(tmpdir(), `parley-mount-${name}-`))
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    return dir
  })
  const handlers = dirs.map((dir, i) => createHandler({ dir, base: i ? '/beta' : '/alpha' }))
  const host = createServer((req, res) => {
    if (!handlers.some((h) => h.handle(req, res)))
      res.writeHead(404, { 'content-type': 'text/plain' }).end('host')
  })
  await new Promise<void>((done) => host.listen(0, '127.0.0.1', done))
  const at = `http://127.0.0.1:${(host.address() as AddressInfo).port}`
  const browser = await chromium.launch()
  try {
    // One context, so the two pages share the origin's locks and broadcast channels.
    const context = await browser.newContext()
    for (const [i, base] of ['/alpha', '/beta'].entries()) {
      const page = cspSafe(await context.newPage())
      await page.goto(`${at}${base}/d/demo`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent === 'saved to server'`,
      )
      await showQuestions(page)
      await page.locator('input[data-question="cache"][value="memory"]').check()
      await expect.poll(() => existsSync(join(dirs[i]!, 'demo.answers.json'))).toBe(true)
      const text = `A reply through ${base}.`
      const reply = await fetch(`${at}${base}/a/demo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'reply', to: 'cache', text }),
      })
      expect(reply.status).toBe(200)
      await expect(page.getByText(text).first()).toBeVisible()
    }
  } finally {
    await browser.close()
    for (const h of handlers) await h.close()
    host.close()
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  }
})
