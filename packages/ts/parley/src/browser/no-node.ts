/**
 * Every other Node-only import in the browser build (`scripts/bundle.ts`, `browserNode`): `node:fs`,
 * `node:os`, `node:module`, `node:url`, `@osdlc/command-seam` and `@osdlc/etag-write`. The
 * renderer reaches the modules that import them, but never calls these on its render and check
 * paths; a call that does happen throws, naming what it wanted.
 */
const absent =
  (name: string) =>
  (..._args: unknown[]): never => {
    throw new Error(`${name} is not available in the browser build of parley`)
  }

/** No file is on a disk the browser can see. */
export const existsSync = (_path: string): boolean => false

export const readFileSync = absent('readFileSync')
export const writeFileSync = absent('writeFileSync')
export const mkdirSync = absent('mkdirSync')
export const renameSync = absent('renameSync')
export const rmSync = absent('rmSync')
export const readdirSync = absent('readdirSync')
export const statSync = absent('statSync')
export const realpathSync = absent('realpathSync')
export const openSync = absent('openSync')
export const readSync = absent('readSync')
export const closeSync = absent('closeSync')
export const homedir = absent('homedir')
export const userInfo = absent('userInfo')
export const createRequire = absent('createRequire')
export const fileURLToPath = absent('fileURLToPath')
export const spawnRunner = absent('spawnRunner')
export const spawnRunnerBytes = absent('spawnRunnerBytes')
export const atomicWrite = absent('atomicWrite')
