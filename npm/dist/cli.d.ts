/**
 * The `parley` CLI: one binary, command groups, each command with its own flags. Bare `parley` prints
 * the groups; `parley <command> --help` lists a command's flags.
 *
 * Exit codes: 0 ok, 1 failed, 2 usage, 10 `answers --wait --timeout` ran out.
 *
 * `scripts/bundle-entry.ts` runs it over the source, and is the entry of the npm bin
 * (`dist/parley.js`) and of the skill's single-file bundle.
 */
import type { CliContext } from './cli-context.js';
export declare function main(argv: readonly string[], ctx: CliContext): Promise<number>;
