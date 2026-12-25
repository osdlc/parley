/**
 * What the bundles build in place of `share.ts`: no `share` or `revoke` command and no group for
 * them (`scripts/bundle.ts`).
 */
export const SHARE_COMMANDS = {}

export const SHARE_GROUPS: { name: string; commands: string[]; built: boolean }[] = []
