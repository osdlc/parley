/**
 * Every output of `parley block` and `parley blocks`, as one text per command line, for the
 * golden hashes in `fixtures/block-output.json`. Used by `block-notes.test.ts`.
 */
import { captureContext } from '@osdlc/cli-tool'

import { BLOCK_TYPES } from '../src/blocks/index.ts'
import { main as block } from '../src/commands/block.ts'
import { main as blocks } from '../src/commands/blocks.ts'
import { main as schema } from '../src/commands/schema.ts'
import { blockFields, type BlockType } from '../src/lib/reference.ts'

type Main = typeof block

/** The argument lists whose output is held: each type in text and JSON, its schema and each top-level field. */
export function commandLines(): string[][] {
  const out: string[][] = [['blocks'], ['blocks', '--json'], ['schema'], ['schema', '--md']]
  for (const type of BLOCK_TYPES) {
    out.push(['block', type], ['block', type, '--json'], ['block', type, '--example'])
    out.push(['block', type, '--schema'], ['schema', type], ['schema', type, '--md'])
    for (const f of blockFields(type as BlockType).filter(
      (x) => !x.path.includes('.') && !x.path.includes('[]'),
    ))
      out.push(['block', type, '--field', f.path])
  }
  return out
}

const COMMANDS: Record<string, Main> = { block, blocks, schema }

/** Runs one command line in process; the result is stdout, stderr and the exit code. */
export async function runLine(args: string[]): Promise<string> {
  const ctx = captureContext({ env: {} })
  const code = await COMMANDS[args[0]!]!(args.slice(1), ctx)
  return `${code}\n${ctx.io.out}\n---\n${ctx.io.err}`
}
