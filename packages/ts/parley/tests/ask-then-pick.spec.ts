/**
 * An ask the agent replied to, then a pick: the ask moves into the question's thread, before the
 * reply, and the note box is empty. Finish sends the pick and nothing else, so the agent gets the
 * ask once. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { digest, pendingSends, sentItems } from '../src/lib/answers.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers, Question } from '../src/lib/doc.ts'
import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn, showQuestions } from './panes.ts'

const Q: Question = {
  id: 'store',
  kind: 'single',
  prompt: 'Where do we keep the results?',
  options: [
    { id: 'pg', title: 'A Postgres table' },
    { id: 'files', title: 'Files on disk' },
  ],
}
const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-17',
  revision: 1,
  blocks: [{ type: 'question', id: 'asks', questions: [Q] }],
}
const WAIT = { timeout: 30_000 }
const until = async (ok: () => boolean, ms = 30_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}

test('an ask the agent replied to moves into the thread when an option is picked, and is sent once', async () => {
  test.setTimeout(90_000)
  const base = mkdtempSync(join(tmpdir(), 'parley-ask-pick-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
  const server: Server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  const browser = await chromium.launch()
  const onDisk = (): Answers => {
    try {
      return JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8')) as Answers
    } catch {
      return { choices: {} } as Answers
    }
  }
  try {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1280, height: 1000 } }))
    const saved = () =>
      page.waitForFunction(
        `document.querySelector('#persist').textContent === 'saved to server'`,
        undefined,
        WAIT,
      )
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    // Words with no option ticked are an ask.
    await page.fill('[data-question-note="store"]', 'Is there a limit?')
    await page.click('[data-send-question="store"]')
    await until(() => !!onDisk().choices.store?.sent)
    expect(onDisk().choices.store).toMatchObject({ ask: 'Is there a limit?' })
    const io = { stdout: () => {}, stderr: () => {} }
    expect(
      await answersMain(['demo', dir, '--reply', 'store', '--text', 'No limit.', '--id', 'a1'], {
        io,
        cwd: dir,
        env: {},
      } as never),
    ).toBe(0)
    await page.waitForFunction(
      `document.querySelector('#q-store .q-thread').textContent.includes('No limit.')`,
      undefined,
      WAIT,
    )

    await page.click('input[data-question="store"][value="pg"]')
    await until(() => !!onDisk().choices.store?.selected.length)
    await saved()
    const box = `document.querySelector('[data-question-note="store"]').value`
    expect(await page.evaluate<string>(box)).toBe('')
    const thread = `[...document.querySelectorAll('#q-store .q-thread .msg .text')].map((m) => m.textContent)`
    expect(await page.evaluate<string[]>(thread)).toEqual(['Is there a limit?', 'No limit.'])
    expect(await page.evaluate<boolean>(`document.querySelector('#send-all').hidden`)).toBe(true)
    const picked = onDisk().choices.store!
    expect(picked).toMatchObject({ selected: ['pg'] })
    expect(picked.note).toBeUndefined()
    expect(picked.ask).toBeUndefined()
    // Its id comes from its send time, so another tab moving it too adds no second copy.
    expect(picked.replies![0]!.id).toBe(`ask-store-${picked.replies![0]!.sent}`)
    expect(picked.replies!.map((m) => [m.from, m.text])).toEqual([
      ['reviewer', 'Is there a limit?'],
      ['agent', 'No limit.'],
    ])
    expect(digest('demo', onDisk(), [Q], 1)).not.toContain('not sent')
    expect(pendingSends(onDisk(), [Q], 1)).toEqual([])

    // A reload keeps the box empty and the thread in order.
    await page.reload()
    await showQuestions(page)
    await saved()
    expect(await page.evaluate<string>(box)).toBe('')
    expect(await page.evaluate<string[]>(thread)).toEqual(['Is there a limit?', 'No limit.'])

    await pressIn(page, '#finish')
    await page.click('#finish-changes')
    await until(() => onDisk().verdict === 'changes-requested')
    const done = onDisk()
    expect(done.verdict).toBe('changes-requested')
    expect(done.choices.store!.replies!.filter((m) => m.text === 'Is there a limit?')).toHaveLength(
      1,
    )
    expect(sentItems(done, [Q], 1).map((i) => i.kind)).toEqual(['verdict'])
    // The pick asks nothing, so the thread waits for no reply.
    await saved()
    expect(await page.locator('#q-store .q-thread .msg.pending').count()).toBe(0)
    await page.close()
  } finally {
    await browser.close()
    await server.close()
    rmSync(base, { recursive: true, force: true })
  }
})
