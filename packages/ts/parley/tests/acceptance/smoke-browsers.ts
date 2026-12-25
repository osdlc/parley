/**
 * The Firefox and WebKit smoke run of the main review flow, on the design-review example: the page
 * loads and saves, an answer lands in the answers file, a comment sent from the page lands, an
 * agent reply sent with `parley answers --reply` shows in the thread, and Finish review records
 * the verdict. Each browser gets its own server and copy of the example. A browser that will not
 * launch fails the run with the launch error. Install the browsers for the Playwright this package
 * depends on, from `packages/parley`:
 *
 *   npx playwright install firefox webkit
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { startServer } from '../../src/commands/serve.ts'
import type { Answers } from '../../src/lib/doc.ts'
import { pollEvaluate } from '../csp-wait.ts'
import { CLI, node, PKG, type RowResult, SEE_OUTPUT, secs, timed } from './lib.ts'

interface Page {
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  click(selector: string): Promise<void>
  check(selector: string): Promise<void>
  evaluate<T>(expr: string): Promise<T>
}
interface Browser {
  newPage(opts: { viewport: { width: number; height: number } }): Promise<Page>
  close(): Promise<void>
  version(): string
}
type Engine = { launch(): Promise<Browser> }

// Loaded when the row runs, so a missing install fails the row instead of the whole run.
const PLAYWRIGHT = '@playwright/test'
const ID = 'orders-design-review'
const EXAMPLE = join(PKG, 'examples/sql', `${ID}.json`)
const REPLY = 'Thanks, I will add the index.'

const until = async (what: string, ok: () => boolean, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (ok()) return
  throw new Error(`timed out: ${what}`)
}

async function flow(engine: Engine): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'parley-acceptance-smoke-'))
  copyFileSync(EXAMPLE, join(dir, `${ID}.json`))
  const server = startServer({ dir, port: 0, root: dir })
  let browser: Browser | undefined
  try {
    const port = await server.ready
    browser = await engine.launch()
    const onDisk = () => {
      try {
        return JSON.parse(readFileSync(join(dir, `${ID}.answers.json`), 'utf8')) as Answers
      } catch {
        return undefined
      }
    }
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
    await page.goto(`http://127.0.0.1:${port}/d/${ID}`)
    await pollEvaluate(
      page,
      `document.querySelector('#persist').textContent === 'saved to server'`,
      15_000,
    )

    await page.check('input[data-question="q-batch"][value="10k"]')
    await until('the answer on disk', () => onDisk()?.choices['q-batch']?.selected?.[0] === '10k')

    await page.click('[data-comment-on="intro"]')
    await page.fill('[data-comments="intro"] textarea', 'Say which index the reader uses.')
    await page.click('[data-comments="intro"] button[value="send"]')
    await until(
      'the comment on disk',
      () => !!onDisk()?.comments.some((c) => c.node === 'intro' && c.sent),
    )
    const thread = onDisk()!.comments.find((c) => c.node === 'intro')!.id

    const r = await node.run([...CLI, 'answers', ID, dir, '--reply', thread, '--text', REPLY], {
      cwd: dir,
    })
    if (r.exitCode !== 0) throw new Error(`parley answers --reply: ${r.stderr}`)
    await pollEvaluate(
      page,
      `(document.querySelector('[data-comment=${JSON.stringify(thread)}]')?.textContent ?? '').includes(${JSON.stringify(REPLY)})`,
      15_000,
    )

    await page.click('#finish')
    await page.click('#finish-changes')
    await until('the verdict on disk', () => onDisk()?.verdict === 'changes-requested')
    return browser.version()
  } finally {
    await browser?.close()
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function run(): Promise<RowResult> {
  const passed: string[] = []
  const failed: string[] = []
  const output: string[] = []
  const [, seconds] = await timed(async () => {
    let pw: Record<string, Engine>
    try {
      pw = (await import(PLAYWRIGHT)) as Record<string, Engine>
    } catch (e) {
      failed.push('Playwright is not installed')
      output.push(String(e))
      return
    }
    for (const [name, label] of [
      ['firefox', 'Firefox'],
      ['webkit', 'WebKit'],
    ] as const) {
      const [result, s] = await timed(async () => {
        try {
          // The exact browser version is for the console; the page names the browser only.
          return await flow(pw[name]!)
        } catch (e) {
          failed.push(label)
          output.push(`${label}: ${String(e).split('\n').slice(0, 6).join(' ')}`)
          return undefined
        }
      })
      if (result) {
        passed.push(label)
        output.push(`Passed on ${label} ${result} (${secs(s)}).`)
      }
    }
  })
  const ok = failed.length === 0
  return {
    row: 'smoke',
    title: 'Firefox and WebKit smoke run of the main review flow',
    status: ok ? 'pass' : 'fail',
    summary: ok
      ? `Passed on ${passed.join(' and ')}.`
      : `Failed on ${failed.join(' and ')}${passed.length ? `; passed on ${passed.join(' and ')}` : ''}.`,
    details: [
      `On ${ID}: load and save, answer a question, send a comment, read an agent reply sent with parley answers --reply, and Finish review with Request changes.`,
      ...(ok ? [] : [SEE_OUTPUT]),
    ],
    output,
    seconds,
  }
}
