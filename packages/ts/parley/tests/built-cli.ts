/** The CLI the unit tests spawn, which `cli-build.ts` builds from the source before they run. */
const built = process.env['PARLEY_TEST_CLI']
if (!built) throw new Error('PARLEY_TEST_CLI is not set: run the tests with vitest.config.ts')
/** `node(CLI, ...args)`. */
export const CLI = built
