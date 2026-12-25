# Changesets

Each file here is one change to `@osdlc/parley` that users can see, waiting for the next release.
`pnpm changeset` at the repository root writes one: pick the package, choose `patch` or `minor`
(`major` once the version is 1.0.0 or later), and write one line for the changelog. Start the line
with `Added:`, `Changed:`, `Deprecated:`, `Removed:`, `Fixed:` or `Security:`, so it lands in that
group of the changelog; a line without a prefix goes under Changed.

On a push to `main` with changesets here, the `packages-publish` workflow opens or updates the
Version Packages pull request. It runs `pnpm run version-packages`: `changeset version` bumps the
package's version and writes the changelog entry, which `scripts/changeset-version.ts` rewrites in
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) form, then the lockfile is refreshed and
the plugin packs at the repository root are rebuilt for the new version. Merging that pull request
publishes the package to npm and makes the git tag and the GitHub release.

Do not edit `packages/ts/parley/package.json`'s version or `CHANGELOG.md` by hand.
