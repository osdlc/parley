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
 * It also fails on a copy whose note is gone, which no status row covers, and when there is no
 * skill at all.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

interface Row {
  skill: string
  target: string
  state: string
  reason: string | null
}

let out: string
try {
  out = execFileSync(
    join(ROOT, 'scripts', 'skillwright'),
    ['status', '--vault', 'sdlc', '--json'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
} catch (e) {
  console.error(
    `sdlc skills: skillwright status failed: ${e instanceof Error ? e.message : String(e)}`,
  )
  process.exit(1)
}
const all = (JSON.parse(out) as { rows: Row[] }).rows
const rows = all.filter((r) => r.skill.includes('/skills/') || r.state === 'unknown')
const bad = rows.filter((r) => r.state !== 'current')
for (const r of bad)
  console.error(`${r.skill} (${r.target}): ${r.state}${r.reason ? `, ${r.reason}` : ''}`)

// A copy whose note was removed or renamed has no status row, so the manifest is read for it.
const manifest = join(ROOT, '.skillwright', 'manifest.json')
const entries = existsSync(manifest)
  ? (
      JSON.parse(readFileSync(manifest, 'utf8')) as {
        entries: { path: string; source_note: string }[]
      }
    ).entries
  : []
const orphans = entries.filter((e) => !existsSync(join(ROOT, 'sdlc', e.source_note)))
for (const e of orphans)
  console.error(
    `${e.path}: its note sdlc/${e.source_note} is gone; delete the copy and its manifest entry`,
  )

if (!rows.some((r) => r.skill.includes('/skills/'))) {
  console.error('sdlc skills: no skill found in sdlc/')
  process.exit(1)
}
if (bad.length || orphans.length) {
  if (bad.some((r) => r.state === 'conflict'))
    console.error(
      'sdlc skills: a copy was edited by hand; restore it with `git checkout -- <path>`, then publish',
    )
  if (bad.some((r) => r.state !== 'conflict'))
    console.error('sdlc skills: run `moon run :sdlc-publish` and commit the copies')
  process.exit(1)
}
console.log(`sdlc skills: ${rows.length} copies current`)
