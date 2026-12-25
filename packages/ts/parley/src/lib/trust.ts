/**
 * Consent to load a repo's extension blocks. `parley trust` records it; `loadExtensions` imports
 * nothing a record does not cover. A record is keyed by the config's real path and holds the hash
 * `configHash` makes (lib/extensions.ts), so an edit to the config or a module folder needs trust
 * again. The records live in `$XDG_STATE_HOME/parley/trust.json`, mode 0600, never in the repo.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, sep } from 'node:path'

import { atomicWrite } from '@osdlc/etag-write'

import { withFileLock } from './file-lock.ts'
import { stateDir } from './state-dir.ts'

export interface TrustRecord {
  /** `sha256:` and the hex digest `configHash` gives. */
  hash: string
  /** The module paths as the config lists them. */
  modules: string[]
  /** When it was trusted, ISO 8601. */
  at: string
}

/** Real config path to its record. */
export type TrustStore = Record<string, TrustRecord>

/** The records, and why the file cannot be used. */
export interface TrustFile {
  store: TrustStore
  problem?: string
}

/** The records file: `$XDG_STATE_HOME/parley/trust.json`. */
export const trustFile = (): string => join(stateDir(), 'trust.json')

const isRecord = (v: unknown): v is TrustRecord =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as TrustRecord).hash === 'string' &&
  Array.isArray((v as TrustRecord).modules)

/**
 * `p` through `realpathSync.native`, which also settles case on a case-insensitive disk; the part
 * that does not exist yet is kept as it is.
 */
function canon(p: string): string {
  if (existsSync(p) || dirname(p) === p) return realpathSync.native(p)
  return join(canon(dirname(p)), basename(p))
}

/** Whether `file`, which need not exist yet, is inside `repo`. */
export const insideRepo = (file: string, repo: string): boolean =>
  canon(file).startsWith(canon(repo) + sep)

/**
 * Reads the records. A file inside `repo`, one others can write or own, or one that does not
 * parse has a `problem` and no records: nothing is trusted, and nothing writes over it.
 */
export function openTrust(file: string = trustFile(), repo?: string): TrustFile {
  const bad = (problem: string): TrustFile => ({ store: {}, problem })
  if (repo && insideRepo(file, repo)) return bad(`is inside the repo ${repo}`)
  if (!existsSync(file)) return { store: {} }
  const st = statSync(file)
  if (st.mode & 0o022) return bad('is writable by group or others')
  if (process.getuid && st.uid !== process.getuid()) return bad('is owned by another user')
  try {
    const json = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (
      typeof json !== 'object' ||
      json === null ||
      Array.isArray(json) ||
      !Object.values(json).every(isRecord)
    )
      throw new Error('not a map of trust records')
    return { store: json as TrustStore }
  } catch (e) {
    return bad(`cannot be read: ${e}`)
  }
}

/** Whether `config` is trusted as it is now: `trusted`, `changed` since, or `untrusted`. */
export function trustState(
  config: string,
  hash: string,
  store: TrustStore,
): 'trusted' | 'changed' | 'untrusted' {
  const r = store[config]
  return !r ? 'untrusted' : r.hash === hash ? 'trusted' : 'changed'
}

/**
 * Applies `change` to the records and writes them, under `<file>.lock` so two `parley trust` runs
 * at once keep both records. Throws, naming the file, when it has a problem.
 */
function update(file: string, repo: string | undefined, change: (s: TrustStore) => boolean) {
  const usable = () => {
    const t = openTrust(file, repo)
    if (t.problem) throw new Error(`${file} ${t.problem}; fix or remove it`)
    return t
  }
  usable() // before anything is created, so nothing lands inside the repo
  const dir = dirname(file)
  mkdirSync(dir, { recursive: true })
  // Reads check the file's mode and owner, not the folder's; each write tightens the folder.
  chmodSync(dir, 0o700)
  return withFileLock(file, () => {
    const t = usable()
    if (!change(t.store)) return false
    atomicWrite(file, JSON.stringify(t.store, null, 2) + '\n', { mode: 0o600 })
    return true
  })
}

/** Records consent for `config` at `hash`. */
export function trust(
  config: string,
  hash: string,
  modules: readonly string[],
  file: string = trustFile(),
  repo?: string,
  now: Date = new Date(),
): TrustRecord {
  const record = { hash, modules: [...modules], at: now.toISOString() }
  update(file, repo, (s) => {
    s[config] = record
    return true
  })
  return record
}

/** Removes the record for `config`. False when there was none. */
export const revoke = (config: string, file: string = trustFile(), repo?: string): boolean =>
  update(file, repo, (s) => {
    if (!s[config]) return false
    delete s[config]
    return true
  })
