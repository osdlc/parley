/**
 * What goes to the agent when, in a real browser. Comments and asks go now; answers go with the
 * verdict. A text answer opens no thread. Reopen shows only on what reached the agent. An answer to
 * an older wording is out of date: amber, not counted, and listed in the Finish sheet. The page has
 * one whole-document input: comments under About the whole document, and the Finish summary. Runs
 * under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { allQuestions, digest, sentItems } from '../src/lib/answers.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers, Question } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn, showQuestions } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  click(selector: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  close(): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
}
interface Browser {
  newPage(opts: { viewport: { width: number; height: number } }): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const OPTIONS = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
]
const QS: Question[] = [
  { id: 'picked', kind: 'single', prompt: 'Which one?', options: OPTIONS },
  { id: 'sent', kind: 'single', prompt: 'And this one?', options: OPTIONS },
  { id: 'settled', kind: 'single', prompt: 'Settled?', options: OPTIONS, status: 'closed' },
  { id: 'name', kind: 'text', prompt: 'What is it called?' },
  { id: 'old', kind: 'single', prompt: 'Which mode?', options: OPTIONS },
]
const doc = (id: string): ParleyDoc => ({
  id,
  title: 'Demo',
  created: '2026-10-17',
  revision: 2,
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    { type: 'question', id: 'asks', questions: QS },
  ],
})
const AT = '2026-10-17T09:00:00.000Z'
const hash = (id: string) => questionHash(QS.find((q) => q.id === id)!)
const seeded = (id: string): Answers => ({
  ...emptyAnswers(id),
  choices: {
    picked: { selected: ['a'], at: AT, hash: hash('picked'), revision: 2 },
    sent: { selected: ['b'], at: AT, hash: hash('sent'), revision: 2, sent: AT },
    old: { selected: ['a'], at: AT, hash: 'aaaaaaaaaaaa', revision: 1 },
  },
  seen: Object.fromEntries(QS.map((q) => [q.id, hash(q.id)])),
})

const until = async (ok: () => boolean, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}

test.describe('what goes to the agent when', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const onDisk = (id: string) =>
    JSON.parse(readFileSync(join(dir, `${id}.answers.json`), 'utf8')) as Answers

  test.beforeAll(async () => {
    test.setTimeout(30000)
    base = mkdtempSync(join(tmpdir(), 'parley-send-rules-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    for (const id of ['reopen', 'text', 'stale', 'whole']) {
      writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc(id)))
      writeFileSync(join(dir, `${id}.answers.json`), JSON.stringify(seeded(id)))
    }
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    if (base) rmSync(base, { recursive: true, force: true })
  })

  const open = async (id: string) => {
    const page = cspSafe(await browser!.newPage({ viewport: { width: 1280, height: 1000 } }))
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    return page
  }
  const hidden = (page: Page, sel: string) =>
    page.evaluate<boolean>(
      `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !e || e.hidden })()`,
    )

  test('Reopen shows on a closed or sent answer, not on one that has gone nowhere', async () => {
    test.setTimeout(60000)
    const page = await open('reopen')
    expect(await hidden(page, '[data-reopen-question="picked"]')).toBe(true)
    expect(await hidden(page, '[data-reopen-question="sent"]')).toBe(false)
    expect(await hidden(page, '[data-reopen-question="settled"]')).toBe(false)
    // Finishing sends the bare pick with the verdict, so it can be reopened after.
    await pressIn(page, '#finish')
    await page.click('#finish-changes')
    await until(() => !!onDisk('reopen').choices.picked?.sent)
    await page.waitForFunction(`!document.querySelector('[data-reopen-question="picked"]').hidden`)
    await page.close()
  })

  test('a text answer opens no thread, has no Send button, and goes with the verdict', async () => {
    test.setTimeout(60000)
    const page = await open('text')
    await page.fill('[data-question-note="name"]', 'queue-drain')
    await until(() => onDisk('text').choices.name?.note === 'queue-drain')
    expect(await hidden(page, '[data-send-question="name"]')).toBe(true)
    expect(await hidden(page, '#q-name .q-thread')).toBe(true)
    expect(await page.evaluate<number>(`document.querySelectorAll('#q-name .typing').length`)).toBe(
      0,
    )
    expect(await hidden(page, '#send-all')).toBe(true)
    expect(onDisk('text').choices.name!.sent).toBeUndefined()
    await pressIn(page, '#finish')
    await page.click('#finish-changes')
    await until(() => onDisk('text').verdict === 'changes-requested')
    const a = onDisk('text')
    expect(a.choices.name!.sent).toBeDefined()
    // Still no thread or typing row once sent.
    expect(await hidden(page, '#q-name .q-thread')).toBe(true)
    const qs = allQuestions(doc('text'))
    expect(sentItems(a, qs, 2).map((i) => i.kind)).toEqual(['verdict'])
    expect(digest('text', a, qs, 2)).toContain('answered: "queue-drain"')
    await page.close()
  })

  test('an out-of-date answer is amber, not counted, and listed in the Finish sheet', async () => {
    test.setTimeout(60000)
    const page = await open('stale')
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#q-old').classList.contains('out-of-date')`,
      ),
    ).toBe(true)
    // Amber: the state line has the colour of var(--warn-text), the darker amber for text.
    expect(
      await page.evaluate<boolean>(`(() => {
        const ref = document.createElement('span'); ref.style.color = 'var(--warn-text)'; document.body.append(ref);
        const ok = getComputedStyle(document.querySelector('#q-old .state')).color === getComputedStyle(ref).color;
        ref.remove(); return ok;
      })()`),
    ).toBe(true)
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.qseg[data-nav-question="old"]').classList.contains('out-of-date')`,
      ),
    ).toBe(true)
    // picked and sent count; name is open, old is out of date, and settled was closed by the agent.
    expect(await page.evaluate<string>(`document.querySelector('#qbar-tally').textContent`)).toBe(
      '2 of 4 answered · 1 closed',
    )
    await pressIn(page, '#finish')
    const sheet = await page.evaluate<string>(`document.querySelector('#finish-open').textContent`)
    expect(sheet).toContain('Which mode?')
    expect(sheet).toContain('out of date')
    expect(
      await page.evaluate<string>(`document.querySelector('#finish-open-head').textContent`),
    ).toContain('1 answer needs a look')
    expect(await page.evaluate<boolean>(`document.querySelector('#finish-approve').disabled`)).toBe(
      true,
    )
    await page.click('#finish-cancel')
    // Keep answer stamps it with the current wording; it counts again.
    await page.click('[data-keep-answer="old"]')
    await until(() => onDisk('stale').choices.old?.hash === hash('old'))
    expect(onDisk('stale').choices.old!.selected).toEqual(['a'])
    await page.waitForFunction(
      `!document.querySelector('#q-old').classList.contains('out-of-date')`,
    )
    expect(await page.evaluate<string>(`document.querySelector('#qbar-tally').textContent`)).toBe(
      '3 of 4 answered · 1 closed',
    )
    await page.close()
  })

  test('one whole-document input: comments under About the whole document, the summary at finish', async () => {
    test.setTimeout(60000)
    const page = await open('whole')
    expect(await page.evaluate<number>(`document.querySelectorAll('#doc-notes').length`)).toBe(0)
    expect(
      await page.evaluate<string>(`document.querySelector('#node-whole h2').textContent`),
    ).toBe('About the whole document')
    expect(
      await page.evaluate<number>(
        `document.body.textContent.split('Comments, replies and asks go to the agent when you send them. Drafts and answers go when you finish.').length - 1`,
      ),
    ).toBe(1)
    await page.click('#tab-doc')
    await page.waitForFunction(
      `!!document.querySelector('#panel-doc #chat textarea')?.checkVisibility()`,
    )
    await pressIn(page, '#finish')
    await page.fill('#finish-summary', 'Keep the old cron as a fallback.')
    await page.click('#finish-changes')
    await until(() => onDisk('whole').summary === 'Keep the old cron as a fallback.')
    expect(digest('whole', onDisk('whole'), allQuestions(doc('whole')), 2)).toContain(
      'Keep the old cron as a fallback.',
    )
    await page.close()
  })
})
