# The server

What `parley serve` serves, who may reach it, and how it keeps the answers file whole. The
[README](../../README.md) covers starting it; [answers.md](answers.md) covers what the answers file
holds.

## What it serves

`parley serve <file.md>` is document mode: it serves the markdown file as a page, beside any
documents in its folder, and links straight to it. The page id is the file name without `.md`, in
lowercase, with every character other than a letter, digit or `-` turned into `-` and dashes trimmed
from the ends (`Release-Plan.md` and `Release Plan.md` are both `release-plan`; `my_notes.md` is
`my-notes`). `serve` prints it in the link and the next step, and its answers go in
`<id>.answers.json` beside the file. Each heading starts a section the contents tree lists and a
comment can sit on; the first `#` heading is the title. The sections render with the file viewer's
markdown renderer. Section ids come from the heading text (`## Goals` is `s-goals`); a repeated
heading gets `-2`, `-3` in order. Editing text leaves the ids as they are, but renaming a heading
changes its id, and adding a heading that repeats an earlier one shifts the suffixes after it, so a
comment can lose or change its section. A `#heading` link in the file goes to that heading's
section. An edit to the file updates the open page in place. `serve` refuses a file whose id an
`<id>.json` or another markdown file beside it has. `parley answers <id> <folder>` reads and
replies, and `parley open <file.md>` and `parley stop <file.md>` find the server by the file's
folder.

`GET /d/<id>?download=html` and `?download=md` return the document as `render` writes it (the static
page with the answers as they are now, or the markdown export, which adds each sent box a reviewer
drew on an image under its block), with
`Content-Disposition: attachment` and the name `<id>.html` or `<id>.md`. Any other value is 400.

The front page and `/d/<id>` cover only parley documents: a `.json` file that is a plain object with
a `blocks` array. Other JSON (`package.json`, `tsconfig.json`) is skipped, and `/d/<id>` for one
answers 404 "not a parley document". A file that does not parse yet but has a `"blocks"` key is
treated as a document being written (a guess). `GET /a/<id>` for other JSON is 404 too, and the file
watcher sends no event for it. A folder holding only other JSON counts as empty, so the
nested-documents hint shows. Files over 16 MB are not read and are skipped. `parley check` is
unaffected and stays strict.

The front page lists each document as a card that says who it waits on: "Waiting for you",
"Waiting for the agent" or "Finished", by the rule `parley status` uses, with the number of agent
replies the reviewer has not seen. Cards waiting for you come first, then the agent's, then
finished ones, newest first in each. `/?show=you`, `agent` or `finished` keeps one state; the rail
on the left links each with its count. It uses the page's colour tokens and the theme picked in
Settings. It updates on reload, not live.

`/server` shows the server's load, and fetches it again every 3 s while the tab is shown. It lists
the process's resident memory, heap used and heap total, CPU use as a percent of one core, uptime
and the runtime (Node, Bun or Deno) with its version; the machine's load average over 1, 5 and 15
minutes, its CPU count, and free and total memory; the event loop delay (median, p99 and longest);
and parley's version and build, the documents in the folder, the pages connected now (open
`/events` streams, and the tabs of one browser share one) and the answers files written through
this server since it started. CPU use and the event loop delay cover the time since the last
sample, at least 1 s; a sample taken sooner gives the same numbers again, and the page says how
long that time is. Under Deno the event loop delay shows a dash: Deno's monitor misses most stalls.
`GET /server.json` answers the same numbers as JSON, for scripts. Neither names a path, a user, a
host name or an environment value. Both need the token as every route does, also on the network
listener. The index links to the page at its foot, and so does About on a page from a server.

`/f/` serves the files git lists for the checkout (nothing outside a git checkout). A tracked file
is served whatever it holds, so a committed secret (a tracked `.env` or key) would be readable. A
tracked symlink is served only when its target is inside the checkout and git lists it too. The
server binds to loopback and rejects other `Host` headers.

## One writer for the answers file

While `serve` runs, it makes every write to `<id>.answers.json`. It records itself (pid, port, host,
token and the folder's path) in `$XDG_STATE_HOME/parley/servers/`, or
`~/.local/state/parley/servers/` when `XDG_STATE_HOME` is unset, on every platform. The record is
named by a hash of the folder's real path and is readable by its owner only; it stays out of the
docs folder so its token cannot be committed. `answers --reply`, `--new-round` and `--mark-read`
send their change to the recorded server. A record whose process has exited is ignored and removed.
`parley status` reads these records to list the servers, `parley open` to find the one for a
document's folder, and `parley stop` to find the pid it sends SIGTERM. A live pid is not proof, so
each asks the recorded port: `GET /whoami` answers `{parley: "server", pid, dir}`. A server from
before that route is judged by its `ps` command line instead. `serve` for a folder with a server
already running starts nothing: it prints that server's link (`--json`: `reused: true`) and exits 0.
`--port`, `--host`, `--root` and `--storybook` do not change the running server, and `serve` warns
for each one it was given. A server of another build, or one started without the markdown file, is
not reused: that is an error that names the link and hints `parley stop`. Two `serve` commands
started together take a start lock (`servers/<key>.lock`) in turn, so the second finds the first's
record and reuses it. One server serves one folder; a second folder is a second server. `status` and
`stop` share one scope pair. A server is in this checkout when its folder's nearest git root is the
working directory's nearest git root. A worktree or repository nested inside the checkout (such as
one under `.claude/worktrees/`) is another checkout. With no git root, the working directory is the
checkout and only the server for that exact folder is in it. `status` lists the checkout's servers
by default; `stop` stops the server for one folder by default. `--all` means every server in this
checkout (for `status`, the same as the default), and a server in another checkout is left alone;
`--machine` means every server on the machine, in any checkout. Neither takes a folder, and they
cannot be combined. `--json` names the `scope` used: `checkout`, `folder` or `machine`; the text
output names it on stderr. A record carries the machine's name, and a record from another machine is
left alone. A reply carries a message id that one CLI run makes once, or that `--id` gives. A thread
that already holds that reply (same id, from the agent, same text) keeps it as it is, so a reply
that one run sends twice (to the server, then under the lock) is stored once. An agent reply with
that id and other text, or another message with it, gets 409. A reply or a page save against a
broken answers file (not JSON, not an object, a comment, a choice or a reply of the wrong type, or a
choice without a `selected` list) gets 500 naming what is broken and writes nothing; a missing
`comments` or `choices` counts as empty. A new round and a read mark change only top-level fields,
so a broken reply does not stop them, but a `comments` or `choices` of the wrong type does. A `POST`
without an id gets one from the server. A server that takes the connection but does not answer in 5
s is an error, not a reason to write the file: the CLI exits 1, says the change may still land, and
prints the reply's id; `answers --reply … --id <that id>` with the same text resends it and stores
it once. With no server running, they write the file under `<id>.answers.json.lock`; a second writer
waits for the lock, up to 10 s. Every write goes to a temp file that is renamed over the old one, so
a reader never sees part of a file; temp files a crash leaves are removed by the next writer and at
server start.

The lock holds its owner's pid, host name and a token of its own, and is created whole (written to a
temp file, then hard-linked into place). A writer takes over a lock whose process has exited; a lock
from another host (a container, a network or synced folder) is taken over only after 10 minutes,
since its pid means nothing here. A lock whose owner cannot be read (empty, or written by another
tool) is taken over once it is 5 s old. Each writer removes the lock only while it still holds its
own token. Waiters that take over one stale lock take turns through
`<id>.answers.json.lock.takeover`, which names its owner like the lock does and is never kept past
10 minutes, since by then its pid may name another program. A wait that times out names the file in
its way: the lock, or the takeover guard when that is what blocks it. The server waits for the lock
only 250 ms, since the wait blocks it, and answers 503; the page retries with its backoff, and the
CLI sends its change again while its 5 s leave room for an answer. A 503 means the server applied
nothing.

One known gap: a waiter removes a stale guard by reading it again and then removing it. If two
waiters judge one dead guard stale, and a third makes a fresh guard between the second's re-read
and its remove, the second removes the fresh guard, and two waiters are then inside a takeover at
once. It needs a crash inside a takeover first. Closing it needs a kernel lock (`flock`), which
Node does not offer. A guard's age is its file's mtime, so on a network folder whose server clock
runs 10 minutes behind, a fresh guard can look old enough to remove.

Two servers on one folder: the later one replaces the record, so the CLI talks to it. Each
removes the record on exit only if it is still its own. If the later one exits first, the earlier
one is left unrecorded and the CLI takes the lock instead, which is still safe because the server
takes the same lock for each write.

A page save names the version it is based on (`If-Match`, the ETag of `GET /a/<id>`). A save based
on an older version gets 409 and the current answers; the page puts its own edits on top of them,
answer by answer and comment by comment, and saves again. So two tabs, or a tab and the agent, never
write over each other's answers or comments. Every thread message has an id made where it was
written, and threads merge by id, so a save sent twice adds a reply once. A message without an
id is refused as a broken file. A thread removed in a tab that had not yet shown an agent reply on
it stays. Two tabs answering the same question: the later save wins, and the server keeps the
earlier answer in that question's history, however recent
(each answer names the page load that gave it). The server stamps the times (`at`, `sent`,
`finished`) when it receives them, so a browser clock that is off does not change the order of a
thread.

When a save fails, the page keeps a copy of its answers in the browser and retries with a backoff.
Each page load keeps its own copy, with the server's answers it was based on and their version. A
save that gets through removes the copy. When the page is left with an edit still in the save delay,
the edit is sent with `keepalive` and also kept as a copy. The copy holds the `parley-cid` of that
save, and a copy made while another save is out holds that one too. The next load asks the change
log which of them arrived, and sends only what was typed after the last that did. The next load of
the page reads every copy left for the document and removes them. It sends an edit only where the
server's answer, comment or field still has the content the copy was based on. A new message in a
thread does not count as a change: threads merge by id. The verdict (`verdict`, `finished`,
`summary`, `roundStartedAt`) counts as one field, so a new round since the copy drops the copy's
verdict. An edit the server already has, or has changed since, is dropped. The notice says whether
edits were sent, dropped, or both. When the log no longer goes back far enough to tell, a copy kept
on leaving is used only when the server's answers are still the version it was based on; otherwise
its `keepalive` save most likely landed. A copy made on leaving while a save is out, or after an
answers event the page has not re-read, goes through the per-item rule even then, since its
`keepalive` save may be refused. A copy with no base is dropped, and so is any document's copy older
than seven days. Each copy records the server's folder (the `parley-folder` header), so a document
with the same id in another folder served on the same port leaves it alone.

An open page also stays with its own folder. Every text response carries `parley-folder` and every
event carries `folder`, and the page names its folder on each save. When another folder's server
takes the port, the page says that it can't reach the server, takes nothing from the new one and
keeps its edits in the browser. The new server answers 412 to a save that names another folder. The
page saves once its own server is back on the port.

When the browser refuses the copy (storage full or blocked), the pill says "not saved" in the error
colour and the edit lives only in the open page until the server takes it. An answers file that does
not parse, or that the server refuses (`parley-broken` on `GET /a`, or a 500 "the answers file is
broken: …" on a save), leaves the page saving to the browser and retrying until the file is
repaired. Only edits made on the page go over the repair. The pill gives the reason and names the
file (`parley-file`). The pill says "saved to server" only once the server holds the answers. The
page fills in `comments`, `choices` and each `at` that a hand-written answers file leaves out.

## The change log

Each document has a change log, kept in `$XDG_STATE_HOME/parley/logs/<folder key>/<id>.jsonl`
(never the docs folder, which can be committed). The answers file stays the truth; the log is
derived from it, so a CLI that writes the file under the lock with no server running loses nothing.
An op is `{seq, cid, v, lane, at, op}`, with the body in plaintext:

- `seq` counts 1, 2, 3 per document and survives restarts.
- `lane` is `ans` for the answers file and `doc` for the document file. An `ans` op is the
  difference from the answers last logged: `s` for top-level fields, `m` for entries of `choices`,
  `seen`, `seenReplies` and `comments` (by id), each set or removed with `null`; `full` carries the
  whole answers when a difference cannot be said that way, and for the first op after a restart.
  A `doc` op names the file's hash and the build that renders it, so a page that sees one fetches
  the document again. Every op carries `h`, the hash of the file after it.
- `cid` is the client's op id. The page sends a `parley-cid` on every `PUT /a/<id>` and the CLI on
  every `POST /a/<id>`. The same content keeps the same cid until the server answers, so a save sent
  again after a lost reply, even with a stale `If-Match`, gets 200 and the current answers and
  writes nothing. The log holds the cid of the op the change made.
- The log is brought up to date from the files whenever the server is asked for an answers
  response or announces a change, so an edit made while the server was down, or by the CLI, becomes
  one op. A response is synced to the text it sends, so its `parley-seq` is never ahead of its body.
  The log keeps the last 500 ops (dropped to that when it holds 1000) and at most 2 MB of them; an
  op over 256 KB is kept as `{h, reset}` and a client behind it resyncs from the state. The rewrite
  runs after the request that caused it.
- A write that fails, or a log file deleted while the server runs, is said once on stderr and marks
  the log broken. The next write that works rewrites the file whole under a new log id, so every
  page resets and no seq is reused under one id. A torn last line is cut when the log is opened,
  also under a new id.
- Log files are mode 0600, made only for documents the server serves, and removed at start when
  their document is gone.

`GET /log/<id>?after=<seq>&log=<id>&limit=<n>` answers `{log, head, ops, more}` (`limit` up to 1000;
when `more` is true `parley-seq` is the last op sent, and the page asks again). The cursor is a
reset when it is ahead of the head, older than the retained ops, behind a reset marker, or names
another log (a rewritten log has a new id): the answer is `{log, head, reset: true, state}` with the
current answers (`state` is null with `parley-broken` when the answers file is not JSON). Every
answers response carries `parley-seq` and `parley-log`, so a page starts its cursor at the answers
it holds. The events on `/events` carry `seq` and `log`. A page that sees a `seq` it already holds
does nothing (its own save); otherwise it fetches the log after its cursor and lays the ops over its
copy. The stream is shared by every document in the tab and so has no `Last-Event-ID`; the fetch is
the catch-up. After a reconnect the page fetches the log, and fetches the document again only when
the delta holds a `doc` op or a reset. The LAN mode (`--host`) serves the same routes behind the
token.

The tabs of one browser share one event stream. The tab that holds the `parley:events` Web Lock
opens `/events` and passes each event to the others on a `BroadcastChannel`, so seven open tabs stay
inside the browser's six connections per host. A hidden tab holds no stream and re-reads the
document and the answers when it is shown. A stream the server refuses (a 503 while it restarts) is
reopened with the same backoff, and the first open after a gap re-reads both. When the stream has
been down for 2.5 s, a line says the page can't reach the server. The stream also carries
`{kind: "listeners", on: [ids]}`, also as its first event: `answers --wait` and `--notify` touch a heartbeat
file under `$XDG_STATE_HOME/parley/listeners` every 5 s, recording their host, and the server reads
those files once a second. A pid is checked only on the same host. A `--wait` that ended on a send
counts for a minute more; a file whose listener is gone is removed, whatever its folder. Where Web
Locks are missing (plain HTTP on the LAN), each visible tab opens its own stream.

## Reviewing from another machine

The page's **Share** button opens the server to the network without a restart. **Share on
network** sends `POST /lan?doc=<id>`, which opens a second listener on every address, on a free
port, with a token of its own; the sheet shows the link for each of this machine's IPv4 addresses
(`GET /lan`). **Stop sharing** (`DELETE /lan`) closes that listener, so the links stop working,
and the next share makes a new token. `/lan` answers only a request from this machine to the
loopback listener: a network visitor gets 403. A cross-site page cannot reach it either, since
`POST` needs a JSON body type and `DELETE` is not a simple method, so both need a preflight the
server never grants. Requests on the network listener need its token in the same way as below.

Each comment, message and answer carries who wrote it (`who` in the answers file). On this
machine's page that is the person running parley: `node parley.mjs me` prints the name and
`--name <name>` changes it, as does the name button in the page's corner island (`PUT /me`, from this
machine only). The name is in `.parley/identity.json` at the project root when that file exists,
else in `$XDG_CONFIG_HOME/parley/identity.json` (`~/.config/parley/identity.json`). It is made on
first use from `git config user.name`; when the home folder cannot be written, as in a sandbox, it
goes to the project's `.parley/` with a `.gitignore`. `--local` writes the project file on purpose.
The agent's replies carry the same person, marked as their agent. On the network link, `GET /me`
answers `me: null`: the page asks the guest for a name on the first visit, keeps it and a random
id in the browser, and sends both with each save in a `parley-who` header. The page shows your
own items as You and Your agent, and everyone else's by name.

`--host 0.0.0.0` (or any address that is not loopback) opens the server to the network. It then
makes a random token at start and prints it in the link:

```text
parley: http://<this machine>:4321/?t=3q2-7aVb…  (docs/parley; files from /repo)
```

Every request needs that token. The first visit through the link sets a cookie (`HttpOnly`,
`SameSite=Lax`) and redirects to the same page without `?t=`, so the token does not stay in the
address bar. Lax lets the link work when it is clicked in chat, mail or a tracker, and still keeps
the cookie off requests that other sites' pages make in the background. Requests without the cookie
or the token get 401. A new token is made each time the server starts. Anyone who has the link can
read every tracked file and write answers, so share it only with the reviewer. The connection is
plain HTTP; use it on a network you trust. On loopback there is no token.

## Mounted in another server

`createHandler({ dir, base })` from `@osdlc/parley/server` gives the server's routes without a
listener, for a host's own HTTP server to answer under `base` (such as `/parley`): `handle(req, res)`
answers a request whose path is `base` or under it and returns true, and returns false, writing
nothing, for any other. `base` is a path of plain segments; a trailing slash is dropped, and `/`
is refused. Every route is the one above under `base`: `<base>/d/<id>`, `<base>/a/<id>`,
`<base>/events` and the rest. The page carries `base` (`RenderOptions.base`, `DATA.base`), and its
calls, the links it writes (`/d/`, `/f/`, `/w/`), the index and the file view all go under it.
`close()` stops the folder watcher and ends the open event streams; the host closes its own server.

What a server of its own does and a mounted one leaves to the host:

- With `token` set, no Host check: the host's server decides which hosts and addresses it answers.
  Without a token, only loopback host names (`localhost`, `127.0.0.1`, `[::1]`) are answered, as on
  a server of its own: that check is what stops a DNS-rebinding page from reading and writing
  answers. A host that serves other names sets `token`.
- No server record, so `answers --reply` and the other CLI changes find no server for the folder
  and write the answers file under its lock. The handler takes the same lock for each write, so the
  two do not write over each other, and the file watcher still tells open pages.
- No network sharing: `/lan` says it is off, and turning it on gets 409.
- Project files (`/f/`, `/w/`, `/resolve`) only when `root` is given. A host may listen beyond this
  machine, so the checkout's files are not served by default; they answer 404.
- The token is off by default, as on loopback. With `token` set, a request carries it as the
  cookie the link sets (its path is `<base>`), as `?t=`, or as `Authorization: Bearer <token>`.
- About shows the program's file name, not its path.

## Content Security Policy

`/d/` pages carry a CSP. Only the page's own inline scripts run: the policy lists their sha256
hashes, taken from the shell at start. A script that a document or an answers file smuggles into the
page, an inline event handler or a `javascript:` URL is blocked. pdf.js may load only from the one
URL the viewer pins (`cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs`) and run its worker
from a `blob:` URL. The page checks both files against a pinned sha384 hash and runs pdf.js with
eval off. The policy allows WebAssembly (`'wasm-unsafe-eval'`) for pdf.js's JPEG 2000 decoder;
JavaScript `eval` stays blocked. `/f/` file pages run only their own script, by hash, and the index
runs only its one-line theme script, by hash. `/server` runs that script and its own, which fetches
the numbers again, by hash. Styles, images, Storybook frames and fetches are not
restricted. Media from `/f/` and `/x/` is served with `nosniff` and
`Content-Security-Policy: sandbox`, so an SVG cannot run script in the server's origin.
