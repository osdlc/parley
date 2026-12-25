/**
 * Shots of a markdown file at 1440 and 400 px, light and dark. Runs only with
 * PARLEY_SHOTS=<folder>. PARLEY_SHOTS_TAG=before shows the file as it opened before document mode,
 * the read-only file page at /f/; `after` (the default) is document mode with one thread.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const MD = `# Release plan

Who ships the file viewer's document mode, and how it rolls back.

## Goals

- Open any markdown file as a parley page.
- Keep comments in the answers file beside it.

## Steps

1. Build the bundle with \`npm run bundle\`.
2. Run the unit and browser tests.
3. Tag the release.

| Step | Owner | When |
| --- | --- | --- |
| Build | Release lead | Monday |
| Tests | CI | Monday |
| Tag | Release lead | Tuesday |

### Rollback

Revert the tag and publish the last build:

\`\`\`sh
git tag -d v0.2.0
npm run bundle
\`\`\`

## Open questions

Who signs off when the release lead is away?
`

test('document mode shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-doc-mode-shots-'))
  mkdirSync(join(base, '.git'))
  mkdirSync(SHOTS!, { recursive: true })
  const file = join(base, 'release-plan.md')
  writeFileSync(file, MD)
  writeFileSync(
    join(base, 'release-plan.answers.json'),
    JSON.stringify({
      ...emptyAnswers('release-plan'),
      comments: [
        {
          id: 'c1',
          node: 's-rollback',
          text: 'Does deleting the tag undo a publish?',
          selector: { type: 'TextQuoteSelector', exact: 'Revert the tag' },
          at: '2026-10-21T10:00:00.000Z',
          sent: '2026-10-21T10:00:00.000Z',
          replies: [
            {
              id: 'm1',
              from: 'agent',
              text: 'No. It only stops the next build; I will add an unpublish step.',
              at: '2026-10-21T10:02:00.000Z',
            },
          ],
        },
      ],
    }),
  )
  const server = startServer({ dir: base, file, port: 0, root: base })
  const port = await server.ready
  const before = TAG === 'before'

  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      const page = cspSafe(await browser.newPage())
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`http://127.0.0.1:${port}/${before ? 'f/release-plan.md' : 'd/release-plan'}`)
      if (before) {
        await page.evaluate(
          `document.documentElement.dataset.theme = ${JSON.stringify(theme)}; document.documentElement.style.colorScheme = ${JSON.stringify(theme)}`,
        )
      } else {
        await page.waitForFunction(
          `document.querySelector('#persist').textContent !== '…'`,
          undefined,
          { timeout: 45_000 },
        )
        await page.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`)
        await page.evaluate(`document.querySelector('#intro-close')?.click()`)
        if (
          width >= 760 &&
          !(await page.evaluate<boolean>(`document.body.classList.contains('right-open')`))
        )
          await page.evaluate(`document.querySelector('[data-toggle="right"]').click()`)
        if (
          width >= 760 &&
          !(await page.evaluate<boolean>(`document.body.classList.contains('nav-open')`))
        )
          await page.evaluate(`document.querySelector('[data-toggle="nav"]').click()`)
      }
      await sleep(400)
      await page.screenshot({ path: join(SHOTS!, `document-mode--${width}--${theme}--${TAG}.png`) })
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
