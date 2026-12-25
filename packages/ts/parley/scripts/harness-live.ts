/**
 * parley harness live check — does each installed coding-agent harness, hosting a parley review,
 * learn of a reviewer's send and reply?
 *
 *   moon run parley:bundle
 *   pnpm exec tsx scripts/harness-live.ts [harness ...] [--mode headless|interactive] [--start <s>] [--reply <s>] [--keep]
 *
 * For every harness named (default: every one on PATH), in its own detached tmux session and its
 * own temporary folder:
 *   1. open the harness with one prompt: run `parley.mjs answers demo <dir> --wait`, reply when it returns;
 *   2. wait until that wait process exists (the harness understood and started it);
 *   3. write a sent comment into the sidecar, as the page would;
 *   4. wait for a reply to land in the sidecar.
 * The round trip from 3 to 4 is what a reviewer feels. Results print as a table and are written to
 * `docs/planning/harness-live-<mode>.json` in this package. Live: it spends tokens on every harness and
 * needs each one logged in. Not part of any gate. It runs the local build of the skill, so build it
 * first.
 *
 * The harness's own argv is a table here, not sdlc's `harnessArgv`: this check must also cover
 * harnesses sdlc has not adopted yet (opencode), and it wants each one's auto-approve flag, which
 * a person's session never gets. gemini is not here: Google retired that CLI for individuals in
 * favour of Antigravity, an IDE with no headless form to host a wait.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { spawnRunner, stderrOrError } from '@osdlc/command-seam'

const PKG = resolve(import.meta.dirname, '..')
const ROOT = resolve(PKG, '../..')
/** The local build of the skill (`moon run parley:bundle`). */
const PARLEY = join(PKG, 'build/skill/parley/parley.mjs')

/**
 * Two modes. `headless` runs each harness's non-interactive form, which blocks on the wait in the
 * foreground and replies when it exits: every harness can do this, so it is the baseline. `interactive`
 * opens the real session, the one a person sits in, where a harness that supports background commands
 * can wake on the wait's exit; first-run dialogs are answered from {@link DIALOGS}.
 */
type Mode = 'headless' | 'interactive'

/** Non-interactive argv per harness, tool calls pre-approved. */
const HEADLESS: Record<string, (prompt: string) => string[]> = {
  claude: (p) => ['claude', '-p', '--dangerously-skip-permissions', '--', p],
  codex: (p) => ['codex', 'exec', '--dangerously-bypass-approvals-and-sandbox', '--', p],
  'cursor-agent': (p) => ['cursor-agent', '-p', '--force', '--', p],
  pi: (p) => ['pi', '-p', '--approve', '--', p],
  opencode: (p) => ['opencode', 'run', p],
}

/** First-run dialogs an interactive session may show, and the keys that answer them. */
const DIALOGS: Record<string, [RegExp, string[]][]> = {
  claude: [[/Yes, I accept/, ['Down', 'Enter']]],
  codex: [[/Run without daemon/, ['1']]],
  'cursor-agent': [[/Trust this workspace/, ['a']]],
}

const INTERACTIVE: Record<string, (prompt: string) => string[]> = {
  claude: (p) => ['claude', '--permission-mode', 'bypassPermissions', '--', p],
  codex: (p) => ['codex', '-a', 'never', '-s', 'danger-full-access', '--', p],
  'cursor-agent': (p) => ['cursor-agent', '--force', '--', p],
  pi: (p) => ['pi', '--approve', '--', p],
  opencode: (p) => ['opencode', '--prompt', p],
}

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    start: { type: 'string', default: '150' },
    reply: { type: 'string', default: '180' },
    keep: { type: 'boolean', default: false },
    mode: { type: 'string', default: 'headless' },
  },
})
const startBudget = Number(values.start) * 1000
const replyBudget = Number(values.reply) * 1000
const mode = values.mode as Mode
const HARNESS = mode === 'interactive' ? INTERACTIVE : HEADLESS
const OUT = join(PKG, `docs/planning/harness-live-${mode}.json`)

const onPath = (bin: string) => spawnRunner('which').run([bin], { cwd: ROOT }).exitCode === 0
const sh = ([cmd = '', ...args]: string[]) => spawnRunner(cmd).run(args, { cwd: ROOT })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const DOC = {
  id: 'demo',
  title: 'Harness check',
  created: new Date().toISOString().slice(0, 10),
  blocks: [{ type: 'prose', id: 'p', text: 'One paragraph the reviewer will comment on.' }],
}

function prompt(dir: string, harness: string): string {
  return [
    `You are hosting a parley review. Do exactly this and nothing else.`,
    `1. Run: node ${PARLEY} answers demo ${dir} --wait`,
    `   If your tools can run a command in the background and tell you when it exits, run it that way and wait for that; otherwise run it in the foreground and let it block. Do not poll, do not read the folder, do not set a timeout.`,
    `   It exits when the reviewer sends something, printing a line like "[comment] <id> on <node>".`,
    `2. Then run: node ${PARLEY} answers demo ${dir} --reply <that id> --text "ack" --harness ${harness} --model <your own model id>`,
    `3. Say "done" and stop.`,
  ].join('\n')
}

interface Result {
  harness: string
  launched: boolean
  waitSeenAfterMs?: number
  replyAfterMs?: number | undefined
  by?: { model?: string | undefined; harness?: string | undefined } | undefined
  note?: string | undefined
}

async function check(harness: string): Promise<Result> {
  const argv = HARNESS[harness]
  if (!argv) return { harness, launched: false, note: 'no launch recipe' }
  if (!onPath(harness)) return { harness, launched: false, note: 'not on PATH' }
  const dir = mkdtempSync(join(tmpdir(), `parley-${harness}-`))
  writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC, null, 2))
  const sidecar = join(dir, 'demo.answers.json')
  writeFileSync(
    sidecar,
    JSON.stringify(
      { doc: 'demo', updated: 't', status: 'reviewing', comments: [], choices: {} },
      null,
      2,
    ),
  )
  const session = `parley-hx-${harness}`
  sh(['tmux', 'kill-session', '-t', session])
  // tmux inherits this process's environment; a harness started from inside another agent session
  // must not see that session's markers (claude refuses to nest), so they are unset for the child.
  // A harness that exits before the wait starts (not logged in, crashed) would take its pane and
  // the tmux server with it; the shell holds the pane open so the tail says why.
  const argvClean = [
    'sh',
    '-c',
    '"$@"; echo "[exited $?]"; sleep 600',
    'sh',
    'env',
    '-u',
    'CLAUDECODE',
    '-u',
    'CLAUDE_CODE_ENTRYPOINT',
    '-u',
    'CODEX_SANDBOX',
    '-u',
    'CURSOR_TRACE_ID',
    ...argv(prompt(dir, harness)),
  ]
  const created = sh([
    'tmux',
    'new-session',
    '-d',
    '-s',
    session,
    '-c',
    ROOT, // a folder the harness already trusts; every path it needs is absolute
    '-x',
    '160',
    '-y',
    '48',
    '--',
    ...argvClean,
  ])
  if (created.exitCode !== 0) return { harness, launched: false, note: stderrOrError(created) }
  const t0 = Date.now()
  // Only the real wait process: the harness's own argv (and tmux's) also carries this text, since
  // the prompt names the command, so the match is anchored to a bun or node process.
  const waitPattern = `^(bun|node) .*parley\\.mjs answers demo ${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} --wait$`
  let waitSeenAfterMs: number | undefined
  const answered = new Set<number>()
  while (Date.now() - t0 < startBudget) {
    if (mode === 'interactive') {
      const pane = sh(['tmux', 'capture-pane', '-p', '-t', session]).stdout
      ;(DIALOGS[harness] ?? []).forEach(([re, keys], i) => {
        if (!answered.has(i) && re.test(pane)) {
          answered.add(i)
          for (const k of keys) sh(['tmux', 'send-keys', '-t', session, k])
        }
      })
    }
    if (sh(['pgrep', '-f', waitPattern]).exitCode === 0) {
      waitSeenAfterMs = Date.now() - t0
      break
    }
    await sleep(1000)
  }
  if (waitSeenAfterMs === undefined) {
    const pane = sh(['tmux', 'capture-pane', '-p', '-t', session])
      .stdout.trim()
      .split('\n')
      .slice(-6)
      .join(' | ')
    if (!values.keep) sh(['tmux', 'kill-session', '-t', session])
    return { harness, launched: true, note: `never started the wait; pane tail: ${pane}` }
  }
  await sleep(1500)
  writeFileSync(
    sidecar,
    JSON.stringify(
      {
        doc: 'demo',
        updated: new Date().toISOString(),
        status: 'reviewing',
        choices: {},
        comments: [
          {
            id: 'c1',
            node: 'p',
            text: 'Is this paragraph right?',
            at: new Date().toISOString(),
            sent: new Date().toISOString(),
          },
        ],
      },
      null,
      2,
    ),
  )
  const t1 = Date.now()
  let by: Result['by']
  let replyAfterMs: number | undefined
  while (Date.now() - t1 < replyBudget) {
    try {
      const a = JSON.parse(readFileSync(sidecar, 'utf8'))
      const r = a.comments?.[0]?.reply
      if (r) {
        replyAfterMs = Date.now() - t1
        by = r.by
        break
      }
    } catch {}
    await sleep(500)
  }
  const pane = sh(['tmux', 'capture-pane', '-p', '-t', session])
    .stdout.trim()
    .split('\n')
    .slice(-6)
    .join(' | ')
  if (!values.keep) {
    sh(['tmux', 'kill-session', '-t', session])
    rmSync(dir, { recursive: true, force: true })
  }
  return {
    harness,
    launched: true,
    waitSeenAfterMs,
    replyAfterMs,
    by,
    note:
      replyAfterMs === undefined
        ? `no reply; pane tail: ${pane}`
        : values.keep
          ? `kept: tmux attach -t ${session}; ${dir}`
          : undefined,
  }
}

const wanted = positionals.length ? positionals : Object.keys(HARNESS).filter(onPath)
console.error(
  `checking ${wanted.join(', ')} · ${mode} (start ≤ ${values.start}s, reply ≤ ${values.reply}s)`,
)
const results = await Promise.all(wanted.map(check))
const fmt = (ms?: number) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1)}s`)
console.log('| harness | launched | wait started | reply after | answered by | note |')
console.log('|---|---|---|---|---|---|')
for (const r of results)
  console.log(
    `| ${r.harness} | ${r.launched ? 'yes' : 'no'} | ${fmt(r.waitSeenAfterMs)} | ${fmt(r.replyAfterMs)} | ${r.by ? `${r.by.model ?? '?'} on ${r.by.harness ?? '?'}` : '—'} | ${r.note ?? ''} |`,
  )
writeFileSync(
  OUT,
  JSON.stringify(
    {
      at: new Date().toISOString(),
      startBudgetS: Number(values.start),
      replyBudgetS: Number(values.reply),
      results,
    },
    null,
    2,
  ) + '\n',
)
console.error(`written ${OUT}`)
process.exit(results.every((r) => r.replyAfterMs !== undefined) ? 0 : 1)
