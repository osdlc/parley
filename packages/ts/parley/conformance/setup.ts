/**
 * Runs in each test file: after its last test, stops every server and command a case left
 * running (lib.ts), so a case that failed or timed out before its own `close` leaves nothing.
 */
import { afterAll } from 'vitest'

import { stopServers } from './lib.ts'

afterAll(stopServers)
