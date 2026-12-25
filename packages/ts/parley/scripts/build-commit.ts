/**
 * The commit a build stamp names (`scripts/bundle.ts`): 12 hex digits, with `-dirty` when it came
 * from a checkout with uncommitted changes.
 */

/** The variable that names the commit for a build whose own changes are not committed yet. */
export const BUILD_COMMIT_ENV = 'PARLEY_BUILD_COMMIT'

/**
 * The commit for the stamp. `given`, the value of PARLEY_BUILD_COMMIT, is used as given, cut to 12
 * digits and with no dirty check: the plugin packs the Version Packages pull request builds pass
 * HEAD, since the version bump in the working tree is the only change. Unset or empty, `fallback`
 * gives the commit (HEAD with the dirty check, or the last build's).
 *
 * @throws when `given` is not a hex sha of 12 to 40 digits.
 */
export function buildCommit(given: string | undefined, fallback: () => string): string {
  if (given === undefined || given === '') return fallback()
  if (!/^[0-9a-f]{12,40}$/i.test(given))
    throw new Error(
      `${BUILD_COMMIT_ENV} must be a commit sha of 12 to 40 hex digits, not "${given}"`,
    )
  return given.toLowerCase().slice(0, 12)
}
