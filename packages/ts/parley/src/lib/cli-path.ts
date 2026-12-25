/** Paths as printed in commands an agent will paste into a shell. */
import { relative, resolve } from 'node:path'

import { DOC_ID } from './doc.ts'

/**
 * `p` as one shell word: bare when it holds only safe characters, else single-quoted. A leading
 * `-` gets `./` in front, so the command does not read the path as a flag.
 */
export function shellArg(p: string): string {
  if (p.startsWith('-')) p = `./${p}`
  return /^[A-Za-z0-9_/.,:=@%+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`
}

/** `p` relative to `cwd` when that is shorter (always `p` without a `cwd`); quoted for the shell either way. */
export function shortArg(p: string, cwd?: string): string {
  const rel = cwd === undefined ? '' : relative(cwd, p)
  return shellArg(rel && rel.length < p.length ? rel : p)
}

/** ` <dir>` for a command's folder argument, or nothing when `dir` is the default `docs/parley`. */
export function folderArg(dir: string, cwd: string): string {
  return resolve(cwd, dir) === resolve(cwd, 'docs/parley')
    ? ''
    : ` ${shortArg(resolve(cwd, dir), cwd)}`
}

/**
 * The file a `<doc>` argument names: a bare document id is `docs/parley/<id>.json`, anything else
 * a path.
 */
export function docFile(arg: string, cwd: string): string {
  return DOC_ID.test(arg) ? resolve(cwd, 'docs/parley', `${arg}.json`) : resolve(cwd, arg)
}
