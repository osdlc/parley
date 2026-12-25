/**
 * The shared output shape of agent-facing commands: the `--json` envelope and the `next:` hints.
 *
 * With `--json` a command prints one object: `v`, `ok`, `command`, `warnings`, `next` and `error`
 * are reserved, and the command's own fields sit beside them. In text mode the hints are the last
 * lines, `next: <command>  <why>`; they go to stderr when stdout carries data for a file or a pipe.
 * `PARLEY_HINTS=0` turns hints off in both forms.
 */
import { type CliContext, EXIT } from '@osdlc/cli-tool'

/** The version of the envelope shape. */
export const ENVELOPE_VERSION = 1

/** A likely next command, with real values filled in, and why. */
export interface Hint {
  run: string
  why: string
}

export interface Failure {
  code: string
  message: string
  candidates?: string[]
}

/** Keys the envelope owns; a command's own fields must not use them. */
export const RESERVED = ['v', 'ok', 'command', 'warnings', 'next', 'error'] as const

/** Keys a command may not put in its own fields: the envelope sets them, not `command`, `warnings` and `next`. */
const OWN_CLASH = ['v', 'ok', 'error'] as const

/** At most this many hints are printed. */
const MAX_HINTS = 3

export const hintsOn = (ctx: CliContext): boolean => ctx.env.PARLEY_HINTS !== '0'

const trimmed = (ctx: CliContext, next: readonly Hint[]): Hint[] =>
  hintsOn(ctx) ? next.slice(0, MAX_HINTS) : []

/** The hints as text: `next:` on the first line, aligned under it on the rest. */
export function hintLines(next: readonly Hint[]): string {
  if (!next.length) return ''
  const width = Math.max(...next.map((h) => h.run.length)) + 2
  return next
    .map((h, i) => `${i === 0 ? 'next: ' : '      '}${h.run.padEnd(width)}${h.why}`.trimEnd())
    .join('\n')
    .concat('\n')
}

/** Print the hints after a command's text. `to` is stderr when stdout is data. */
export function printHints(
  ctx: CliContext,
  next: readonly Hint[],
  to: 'stdout' | 'stderr' = 'stdout',
): void {
  const text = hintLines(trimmed(ctx, next))
  if (text) ctx.io[to](text)
}

/** `command`, `warnings` and `next`, with the command's own fields beside them at the top level. */
export interface Reply {
  command: string
  warnings?: readonly string[]
  next?: readonly Hint[]
  [own: string]: unknown
}

/** The envelope as an object, in the order it prints. */
export function envelope(ctx: CliContext, reply: Reply, error?: Failure): Record<string, unknown> {
  const { command, warnings, next, ...own } = reply
  const clash = OWN_CLASH.find((k) => Object.hasOwn(own, k))
  if (clash) throw new Error(`a command's own field may not be named "${clash}"`)
  return {
    v: ENVELOPE_VERSION,
    ok: error === undefined,
    command,
    warnings: [...((warnings as readonly string[] | undefined) ?? [])],
    next: trimmed(ctx, (next as readonly Hint[] | undefined) ?? []),
    ...own,
    ...(error ? { error } : {}),
  }
}

/** Print the envelope as one line of JSON. */
export function printJson(ctx: CliContext, reply: Reply, error?: Failure): void {
  ctx.io.stdout(`${JSON.stringify(envelope(ctx, reply, error))}\n`)
}

/**
 * End a command that failed: the envelope on stdout with `--json`, else the message and the hints
 * on stderr. Returns the exit code.
 */
export function fail(
  ctx: CliContext,
  json: boolean,
  command: string,
  error: Failure,
  next: readonly Hint[] = [],
  exit: number = EXIT.error,
): number {
  if (json) printJson(ctx, { command, next }, error)
  else {
    ctx.io.stderr(`parley ${command}: ${error.message}\n`)
    printHints(ctx, next, 'stderr')
  }
  return exit
}

/**
 * A command that cannot run as typed (exit 2). The envelope carries it when `--json` is among the
 * arguments, so an agent that asked for JSON never has to read plain text.
 */
export function usageError(
  ctx: CliContext,
  argv: readonly string[],
  command: string,
  message: string,
): number {
  return fail(ctx, argv.includes('--json'), command, { code: 'usage', message }, [], EXIT.usage)
}

/**
 * End a command given a name it does not know: the message, the near names, and a hint to the
 * closest one (`did you mean`) or to `fallback`.
 */
export function unknownName(
  ctx: CliContext,
  json: boolean,
  command: string,
  error: Failure,
  hintFor: (name: string) => string,
  fallback: Hint,
): number {
  const close = error.candidates ?? []
  return fail(ctx, json, command, error, [
    close.length ? { run: hintFor(close[0]!), why: 'did you mean' } : fallback,
  ])
}

/** Rows as aligned columns; the last column is not padded. */
export function columns(rows: string[][]): string[] {
  const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => r[c]!.length)))
  return rows.map((r) =>
    r
      .map((cell, c) => (c === r.length - 1 ? cell : cell.padEnd(widths[c]! + 2)))
      .join('')
      .trimEnd(),
  )
}
