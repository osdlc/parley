/**
 * Runs in each test file: after its last test, stops every server and command a case left
 * running (lib.ts), so a case that failed or timed out before its own `close` leaves nothing.
 */
import { afterAll, beforeAll } from 'vitest'

import { startServers, stopServers } from './lib.ts'

beforeAll(startServers)
afterAll(stopServers)
