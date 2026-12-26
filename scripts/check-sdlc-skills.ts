/**
 * Checks that every skill note in sdlc/ is published and current at the repository root: its
 * copies in .claude/skills/, .agents/skills/, .cursor/skills/ and .pi/skills/ match the note.
 * Prints each skill that is not, and exits 1 when there is one.
 *
 *   node scripts/check-sdlc-skills.ts
 *
 * `skillwright status --check` alone passes a skill note that was never published, so a new note
 * committed without `moon run :sdlc-publish` would slip through. This reads the status as JSON and
 * fails on any skill row that is not `current`. Plugin notes have no copies and are not checked.
 */
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

interface Row {
  skill: string
  target: string
  state: string
  reason: string | null
}

const out = execFileSync(join(ROOT, 'scripts', 'skillwright'), ['status', '--vault', 'sdlc', '--json'], {
  cwd: ROOT,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
})
const rows = (JSON.parse(out) as { rows: Row[] }).rows.filter((r) => r.skill.includes('/skills/'))
const bad = rows.filter((r) => r.state !== 'current')
for (const r of bad) console.error(`${r.skill} (${r.target}): ${r.state}${r.reason ? `, ${r.reason}` : ''}`)
if (bad.length) {
  console.error('sdlc skills: run `moon run :sdlc-publish` and commit the copies')
  process.exit(1)
}
console.log(`sdlc skills: ${rows.length} copies current`)
