/**
 * parley store — run the memory store (experimental, lib/store.ts): documents and answers files
 * held in this process's memory, never on disk.
 *
 *   parley store [--port <n>]
 *
 * It prints `PARLEY_STORE=<url>` and runs until stopped. With that variable set, `new`, `get`,
 * `set`, `add`, `remove`, `move`, `apply`, `check` and `answers` read and write through the store.
 * Everything is gone when it stops. Exit codes: 0 stopped, 1 cannot listen, 2 usage.
 */
import { type CliContext, defineCli, EXIT } from '@osdlc/cli-tool'

import { fail, usageError } from '../lib/envelope.ts'
import { startStore } from '../lib/store.ts'

const storeCli = defineCli({
  name: 'parley store',
  summary: 'Experimental: hold documents and answers in memory; print the PARLEY_STORE to use it.',
  flags: {
    port: {
      kind: 'string',
      valueName: 'n',
      help: 'the port to listen on (default: any free port)',
    },
  },
  positionals: [],
})

export async function main(argv: readonly string[], ctx: CliContext): Promise<number> {
  const parsed = storeCli.parse(argv, ctx.io)
  if (parsed.status === 'help') return EXIT.ok
  if (parsed.status === 'error') return usageError(ctx, argv, 'store', parsed.message)
  const port = parsed.values.port === undefined ? 0 : Number(parsed.values.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    return usageError(ctx, argv, 'store', '--port takes a whole number from 0 to 65535')
  let store
  try {
    store = await startStore({ port })
  } catch (e) {
    return fail(ctx, false, 'store', {
      code: 'failed',
      message: `cannot listen: ${e instanceof Error ? e.message : String(e)}`,
    })
  }
  ctx.io.stdout(`PARLEY_STORE=${store.url}\n`)
  ctx.io.stderr('documents and answers live in memory until this stops (Ctrl-C)\n')
  await new Promise<void>((done) => {
    const stop = () => void store.close().then(done)
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
  return EXIT.ok
}
