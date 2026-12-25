/**
 * The person who runs parley on this machine: a stable id and a display name. The server stamps
 * it on what the local page writes, and on what the agent writes as that person's agent, so a
 * thread shows who wrote each part once others join through the network link (lib/who.ts).
 *
 * It is read from the first of:
 *
 * 1. `<project>/.parley/identity.json`, for a sandbox that cannot reach the home folder, or a
 *    project that should go by another name;
 * 2. `$XDG_CONFIG_HOME/parley/identity.json`, else `~/.config/parley/identity.json`.
 *
 * With neither, one is made: a random id and the name from `git config user.name`, else the
 * login name. It is written to the home file, or, when that cannot be written, to the project's
 * `.parley/` folder beside a `.gitignore` that keeps the folder out of git.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
// Not fleet: parley is a standalone package, and its config path is plain XDG on every platform.
// oxlint-disable-next-line no-restricted-imports
import { homedir, userInfo } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { atomicWrite } from '@osdlc/etag-write'

import { projectRoot } from './files.ts'

export interface Identity {
  id: string
  name: string
  /** The file it was read from or written to; undefined when neither could be written. */
  file?: string | undefined
}

/** An id as stored: letters, digits, `-` and `_`. */
export const IDENTITY_ID = /^[A-Za-z0-9_-]{6,64}$/
/** The longest name kept; a longer one is cut. */
export const NAME_MAX = 60

/** A name as stored: trimmed, one line, at most {@link NAME_MAX} characters; undefined when empty. */
export function cleanName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim()
  return s || undefined
}

/** The project's own identity file. */
export function localIdentityFile(dir: string): string {
  return join(projectRoot(dir), '.parley', 'identity.json')
}

/** The user's identity file: `$XDG_CONFIG_HOME/parley/identity.json`, else under `~/.config`. */
export function homeIdentityFile(): string {
  const xdg = process.env['XDG_CONFIG_HOME']
  const base = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config')
  return join(base, 'parley', 'identity.json')
}

function read(file: string): Identity | undefined {
  if (!existsSync(file)) return undefined
  try {
    const v = JSON.parse(readFileSync(file, 'utf8')) as { id?: unknown; name?: unknown }
    const name = cleanName(v.name)
    if (typeof v.id !== 'string' || !IDENTITY_ID.test(v.id) || !name) return undefined
    return { id: v.id, name, file }
  } catch {
    return undefined
  }
}

/** Write `who` to `file`; a project file gets a `.gitignore` beside it first. */
function write(file: string, who: { id: string; name: string }, local: boolean): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const ignore = join(dirname(file), '.gitignore')
    if (local && !existsSync(ignore)) writeFileSync(ignore, '*\n')
    atomicWrite(file, JSON.stringify({ id: who.id, name: who.name }, null, 2) + '\n')
    return true
  } catch {
    return false
  }
}

function defaultName(dir: string): string {
  const r = spawnRunner('git').run(['config', 'user.name'], { cwd: dir, timeoutMs: 5000 })
  const git = r.exitCode === 0 ? cleanName(r.stdout) : undefined
  if (git) return git
  try {
    return cleanName(userInfo().username) ?? 'Owner'
  } catch {
    return 'Owner'
  }
}

/** The identity for work in `dir`, made and saved on first use. */
export function loadIdentity(dir: string): Identity {
  const local = localIdentityFile(dir)
  const home = homeIdentityFile()
  const found = read(local) ?? read(home)
  if (found) return found
  const made = { id: 'u-' + randomBytes(9).toString('base64url'), name: defaultName(dir) }
  if (write(home, made, false)) return { ...made, file: home }
  if (write(local, made, true)) return { ...made, file: local }
  return made
}

/**
 * Rename the identity for `dir`, keeping its id. `local` writes the project's file, made from the
 * current identity when there is none; otherwise the file the identity came from is changed.
 */
export function renameIdentity(dir: string, name: string, local = false): Identity {
  const clean = cleanName(name)
  if (!clean) throw new Error('the name is empty')
  const now = loadIdentity(dir)
  const file = local ? localIdentityFile(dir) : (now.file ?? homeIdentityFile())
  const next = { id: now.id, name: clean }
  if (!write(file, next, file === localIdentityFile(dir)))
    throw new Error(`could not write ${file}`)
  return { ...next, file }
}
