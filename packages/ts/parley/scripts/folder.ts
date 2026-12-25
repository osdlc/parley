/**
 * A folder as a map of files: read it whole, and write it so it holds exactly a given set. The
 * skill build writes the skill folder with these; the exports and the release reuse them.
 */
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

/** A file's contents: text is written and hashed as its UTF-8 bytes. */
export type Contents = string | Buffer

const bytes = (c: Contents): Buffer => (typeof c === 'string' ? Buffer.from(c, 'utf8') : c)

/** The sha256 of `data`'s bytes, as hex. */
export const sha256 = (data: Contents): string =>
  createHash('sha256').update(bytes(data)).digest('hex')

/** Two contents with the same bytes. */
export const sameBytes = (a: Contents | undefined, b: Contents | undefined): boolean =>
  a !== undefined && b !== undefined && bytes(a).equals(bytes(b))

/**
 * Every file under `dir`, as its `/`-separated path relative to `dir` → its bytes. Throws on a
 * symlink, which no build writes, rather than following it out of the folder.
 */
export function readTree(dir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  if (!existsSync(dir)) return out
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      const rel = relative(dir, p).split(sep).join('/')
      const st = lstatSync(p)
      if (st.isSymbolicLink())
        throw new Error(
          `${rel} in ${dir} is a symlink; the folder holds plain files only. Remove it`,
        )
      if (st.isDirectory()) walk(p)
      else out.set(rel, readFileSync(p))
    }
  }
  walk(dir)
  return out
}

/**
 * Makes `dir` hold exactly `want`: removes every file `want` does not include and every folder
 * left empty, then writes `want`. `mode` gives a file's mode, or undefined for the default.
 * Returns the removed files, sorted.
 */
export function writeExactly(
  dir: string,
  want: ReadonlyMap<string, Contents>,
  mode: (rel: string) => number | undefined = () => undefined,
): string[] {
  const removed = [...readTree(dir).keys()].filter((rel) => !want.has(rel)).sort()
  for (const rel of removed) rmSync(join(dir, rel))
  const prune = (d: string): boolean => {
    let empty = true
    for (const e of readdirSync(d, { withFileTypes: true }))
      if (!e.isDirectory() || !prune(join(d, e.name))) empty = false
    if (empty && d !== dir) rmSync(d, { recursive: true })
    return empty
  }
  if (existsSync(dir)) prune(dir)
  for (const [rel, data] of want) {
    const p = join(dir, rel)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, data)
    const m = mode(rel)
    if (m !== undefined) chmodSync(p, m)
  }
  return removed
}

/** The paths whose contents differ between `have` and `want`: missing, changed or extra. Sorted. */
export function staleIn(
  have: ReadonlyMap<string, Contents>,
  want: ReadonlyMap<string, Contents>,
): string[] {
  return [...new Set([...want.keys(), ...have.keys()])]
    .filter((rel) => !sameBytes(want.get(rel), have.get(rel)))
    .sort()
}
