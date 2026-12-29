# parley conformance suite

Black-box tests of the parley command line, its server and the files it writes. The suite talks
to parley only through a command line, HTTP and the file system; it imports nothing from `src/`.
So the same files run against the node build, a compiled binary, or another implementation.

## Run it

```sh
moon run parley:conformance                     # against dist/parley.js under node
PARLEY_CMD=/path/to/parley pnpm run conformance # against another parley
```

| Variable | What it is | Default |
| --- | --- | --- |
| `PARLEY_CMD` | the parley under test, split on spaces | `node dist/parley.js` |
| `PARLEY_REF_CMD` | the reference the parity checks compare with | `node dist/parley.js` |

Build `dist/` first (`moon run parley:build`; the moon task does it). `moon run :check` runs the
suite against node.

## What it checks

Every test runs in a fresh temp folder with its own `XDG_STATE_HOME`, so server records, logs
and locks never reach the user's state.

The servers the suite starts are stopped: each test file stops those its cases left running, also
after a case failed or timed out ([setup.ts](setup.ts)). SIGINT, SIGTERM or SIGHUP to the run stops
them too. At the end of the run, a server still running (its worker was killed) is stopped and
fails the run ([servers.ts](servers.ts)). Not covered: SIGKILL of the whole run, and Windows, where
the end-of-run check does not run. A run that was cut short leaves its temp folders: the next run
removes the run's server record at once, and the other folders once they are a day old.

- [commands.test.ts](commands.test.ts): every command as a script of command lines, each step
  with its exit code: help and version, find (`blocks`, `block`, `schema`), write (`new`, `get`,
  `set`, `add`, `move`, `remove`, `apply`, stdin input), `check`, `render`, `answers` without a
  server (digest, reply, ack, read mark, new round, `--wait --timeout`), `status` and `open`.
- [server.test.ts](server.test.ts): `serve` over HTTP (`docs/guide/server.md`): the routes and their
  status codes and headers, the CSP, downloads, the host check, `/f/`, `/whoami`, `PUT /a` with
  `If-Match` (428, 409) and `parley-cid`, `/log` and its reset, `/events` after a save and after
  an edit on disk, a second `serve` reusing the first, `status`, `open`, `answers --reply` and
  `--wait` through the server, `stop`, and the `--host` token and cookie.
- [examples.test.ts](examples.test.ts): every example through `check`, `render` (HTML and
  markdown) and the page `serve` returns.

## Parity

When `PARLEY_CMD` is not the reference, each step also runs under `PARLEY_REF_CMD`, and the two
must print the same stdout and stderr, leave the same files and serve the same pages, after
`normalize` in [lib.ts](lib.ts). It removes only what two correct parleys may differ in: the temp
folder, the build id and run-time timestamps (and a served page's port). With the same command
on both sides the parity checks are skipped; spelling the node command differently
(`PARLEY_CMD="node $PWD/dist/parley.js"`) runs them node against node, which must pass.

## Not covered yet

The browser tests (`tests/*.spec.ts`) and the server tests in `tests/*.test.ts` that start the
server in-process cover far more of the page and the server. Moving them behind `PARLEY_CMD` is
the next step. Also not here: the lock file's takeover rules, the change log's retention and
rewrite, folder mode for a markdown file, the listener heartbeat, `--notify`, `--storybook` and
`/x/`.
