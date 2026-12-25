import { check } from './check.ts'
import { csp } from './csp.ts'
import { escaping } from './escape.ts'
import type { Fuzzer } from './lib.ts'
import { misspell } from './misspell.ts'
import { server } from './server.ts'

/** Every fuzzer, in the order `npm run fuzz` runs them. */
export const ALL: Fuzzer[] = [check, misspell, escaping, server, csp]
