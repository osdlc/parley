# @osdlc/parley

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

Versions 0.1.0 to 0.2.2 shipped only as plugin packs and have no git tag.

## [Unreleased]

## [0.10.1] - 2026-12-29

### Fixed

- 703fd58: on a phone, a swipe on the line down the right edge scrolls the page as a swipe anywhere else does. Before, it jumped the page to the finger's place on the line, often thousands of pixels away. To scrub with a finger, drag the part of the line that shows the view, or hold the finger still on the line for a moment and then drag. A second finger on the line, or a sideways swipe that starts on it, does nothing. A mouse or a pen scrubs from anywhere on the line, as before. A tap on a chart's bar, or on a part of a drawing whose label is cut, now shows its value or its full label as a mouse's hover does, and still selects it. The value stays, and moves with the bar if the page scrolls, until the next touch. The dark backdrop of an expanded figure now reaches the right edge of the screen, with the line on top of it in colours that show on the dark backdrop; on a phone the line is hidden while a figure is open.
- 56d1dd8: the conversation panel no longer gets in the way on small, short and resized windows. `j` and `k` open the panel only where it has room beside the reading, as a click does. Where the panel is already open over the reading, it drops to the lower half and the item shows above it. A step pressed in the expanded figure opens its callout and no panel over it. A link to an item, in the address or in a file, follows the same rule as a click in the reading. A reload brings the selected item back into view, with no flash. A panel with a comment in progress stays open, with the focus in the box, when the window gets narrower. The how-to card now sits at the head of the open tab, or at the head of the reading on a phone, so it scrolls away and the panel never covers it or its Got it button. The reading does not move when the card goes into the panel or back. On a short window the comment form keeps Send in view. With words on the buttons, the three tabs keep to one row, even in the narrowest column, and with Buttons set to Both the top buttons fit side by side on the narrowest phones, in a wide font and with any count. Under 400 px the top buttons draw in and the conversation count sits on its icon. Under 360 px the conversation button shows only its icon. With icons only, each tab is wide enough to press.

## [0.10.0] - 2026-12-29

### Added

- a3b8e21: a page at `/server` that shows how the running server is doing, and updates itself every 3 seconds: its memory, CPU use and uptime, the machine's load and free memory, the event loop delay, and the documents, open pages and saves since it started. `/server.json` gives the same numbers for scripts. The index and About in Settings link to it.

## [0.9.2] - 2026-12-29

### Fixed

- fc06bc8: when you pick an option after the agent replied to your question, your question no longer goes to the agent again. It moves into the thread above the reply, and the note box is empty. Before, the words stayed in the box and Finish sent them as a new note.
- 84df4a4: an edit whose save was still out when the tab closed is no longer lost when that save does not arrive. The next visit sends it.
- 84df4a4: a page left open while `parley serve` for another folder takes its port no longer reads or saves answers there. It says that it can't reach the server, keeps its edits in the browser, and saves them once its own server is back.
- 84df4a4: an open page no longer writes its old answers over an answers file that you repair by hand. Only edits made on the page go over the repair.
- 525b527: a wide diagram no longer shrinks until its words cannot be read. It shrinks a little to fit, and no further than where its smallest words are 9 px. Past that it scrolls sideways in its own box, and the Expand button stays at the box's right edge. The page itself does not scroll sideways. On a phone a drawing may now scroll where before it shrank. On a canvas a diagram still fits its card, and in print it fits the page.

## [0.9.1] - 2026-12-27

### Added

- 6b223e2: the parley version is at the foot of the corner's fold-out and of the index page. A click on it in a review page opens About, where a Copy button takes the version, build, server file and browser as text for a bug report. A small mark on the status island says when the page is offline, static, or served by an outdated parley, and opens About.

### Changed

- 59489f8: The how-to card, once closed, stays closed for new documents in the same browser. Settings > Show the how-to card brings it back.

### Fixed

- 04906fd: on a canvas, an open conversation or contents panel makes room beside the plane in every mode (pinned below 1000 px, Rail and Hover at any width), so it never covers cards the reader cannot reach, and the banners over the plane, the how-to strip among them, end where the panel starts. Before, a floating panel opened over the plane and hid the cards under it. Where the two panels together would leave the plane too narrow to read, opening one closes the other, as on a phone; a pinned panel closed that way comes back when the other closes. A window that narrows with both open closes the contents. A floating conversation is now only as tall as what it holds, up to the bottom of the plane.

  Fixed: a block with no title goes by the name of its own row in the contents everywhere the page names it: the conversation's item line, a thread's place, the comment box, Show in page, and the keep and check labels. Before, these used the block's type, so a prose block with no title was called "prose" and the contents showed a fold named "prose" over its one row. The name is the one each block already gave its row: a prose block's first words (now without its Markdown marks), a figure's caption or alt text, a question's first prompt, a finding's reference and summary, a code block's language, a chart's kind ("Bar chart"), and a story's or steps block's caption, else its id.
- 6b223e2: a page that loads while its server does not answer says it is offline and sends its answers once the server is back. It used to act as a static page until a reload. A folder served through a symbolic link gets a new id once, so unsent edits a browser kept for it before this version are not sent.
- 6b223e2: a long server path no longer pushes the Close button out of Settings.

## [0.9.0] - 2026-12-26

### Added

- 07bcb02: the canvas layout. A document with `layout: "canvas"` now shows its blocks as cards on a dotted plane, laid out in reading order from left to right and top to bottom: a heading shares a card with the block after it, prose takes a narrow card, figures, diagrams, tables and listings a wide one, and each card shows its block as the reading does. Drag the empty plane, hold Space and drag, or scroll to pan; Ctrl or Cmd with the wheel, a pinch, `+` and `-`, or the zoom control at the bottom right zoom, and Fit (`0`) frames every card. A line along the bottom shows the cards, the questions and threads, and the view, which drags to pan. Selection, `j` and `k`, the pins, the line, threads and questions, comments on selected words, the expanded figure and Show in page work on the cards; Show in page pans and zooms to the place and flashes it, and a drawing's part opens its callout under it in the card. A pinned panel makes room beside the plane; on Rail or Hover it opens over it. The zoom keys are listed in Settings and the command palette only on a canvas. A new Layout setting, in the corner's fold-out and in Settings, picks Linear or Canvas for one document in this browser; the document's `layout` is the default, so a linear document can be read as a canvas too. On a phone and in print the page reads as one column. The answers file does not change.
- fc52947: a part of a drawing opens its detail in a callout under it, in the reading and in the expanded figure, and the list under the drawing is a numbered index. Each side panel has a button that keeps it pinned beside the reading, as a strip of icons at the edge, or hidden until its button is hovered or focused; the browser keeps the choice for each panel. The Threads tab names the selected item in one line instead of repeating its detail, and the new-thread form opens at the foot of the tab, under the threads. The answers file does not change.

  Fixed: the words of a selected condition in SQL can be read on its highlight, in light and dark.

### Changed

- 69c73f9: every shortened text on the page is cut the same way, up to its limit and with no space before the "…".

  Fixed: selecting an item, going to a question and going to a comment in the file viewer scroll at once for a reader who asked for reduced motion, as the page's other scrolls do.

### Fixed

- 7a9fc24: in an expanded figure with the panel open, Shift+Tab now walks back over the same stops Tab walks forward. Before, Shift+Tab from the panel could land on a comment pin that Tab never reaches, and skipped the section heading.
- 22e644a: long inline code no longer reaches a few pixels past its column, or makes a thread scroll sideways, where a line of it breaks.

  Fixed: when a document is left half written and cut before its blocks, the open page keeps its last version and says it cannot load the new one. Before, the server treated the file as something other than a document and the page said nothing.
- 7ced81a: in Safari, the comment button for words selected inside a drawing showed at the top of the page, under the status island, not beside the words. The button now also moves below the words when above them it would sit under the top bar.
- 8def9b2: two `parley serve` commands started for one folder at the same moment no longer start two servers now and then. The second prints the link of the first, as it does when the first already runs.
- 086ee2a: in a table, a click on any cell selects the row, as a click on its first cell did: the outline covers the row, and the conversation names it with Comment. Tab stops once on each row. Words selected in a cell still make a comment on that cell.

  Fixed: a comment on a table's cell, on a chart's mark, line or band, or on a matrix's column shows in the Threads tab, and a new reply to it counts in the index and in `status`. Before, neither showed it.

## [0.8.0] - 2026-12-26

### Added

- 7bbf6e2: a Buttons setting shows icons, words or both on the review page's controls; the buttons beside sending, deleting and the verdict always have their words. The index page has the review page's settings, and a change on one applies to the other. The page says which model and harness the agent is: `author.model` and `author.harness` in the document, which `parley new --model` writes, and a signature on each of the agent's messages, with a note on one from another agent. On a phone, a strip brings a lowered conversation back up, and the fold-outs have a close button. Text sizes come from one scale, and each state has one shape. A box drawn over one of the agent's boxes is no longer lost, and long inline code stays inside its column. The answers file does not change.

### Removed

- e626dcb: this repository is no longer a plugin marketplace, so an install of `parley@parley` gets no more updates. Move to `parley@osdlc`: `claude plugin marketplace add osdlc/marketplace`, `claude plugin install parley@osdlc`, `claude plugin uninstall parley@parley`, then `claude plugin marketplace remove parley`. For Pi, clone osdlc/marketplace and install `.pi/packs/parley` from that clone.

## [0.7.1] - 2026-12-25

### Fixed

- 811e8cd: the review page's follow-up. Deleting a thread or a draft is a labelled button with Undo, and Undo brings back the agent's replies. Show in page is the one control from the conversation to a place in the reading. With no agent listening, a send and a verdict say so. A finished review shows its verdict at the top. Single keys work wherever no text is being typed, and a drag over words no longer selects the item. The line and the pins work beside an expanded diagram, and a flowchart's label takes two lines before it is cut. A selected item looks the same everywhere, and a state is a mark, not a left stripe. A first visit starts on the Questions tab, with its card as a strip on a narrow screen. A reply seen stays seen after a reload. Appearance in the corner's fold-out is the one light and dark switch. The answers file does not change.

## [0.7.0] - 2026-12-25

### Changed

- 8ea3911: threads, questions and the agent chat share one dock on the review page. The Threads tab is a list of short rows; a row opens its thread in the same panel, with its reply box kept in view and Back to the same place in the list. A comment on selected words or on a region opens in the dock, in the form a comment on an item uses, and shows as the open thread once sent. The Chat tab is now called Agent chat. The movable comment box over the reading and the card that showed over quoted words are gone: a click on the words opens their thread. The answers file does not change.
- a2fde50: the review page has a new shell. A round contents button at the top left opens the contents, and its ring fills as questions are answered. A status island at the top shows the answered count and new replies, and folds out into the question meter, the open questions, the save state, Send and Finish review. A corner island at the top right holds the conversation button, the light and dark switch, and a fold-out with Style, Appearance, Text size, Density, Search and Settings. A line down the right edge marks every question and thread: a click opens a mark, a drag scrubs the reading. Pins in the margin sit beside the places that have a question or a thread. `?` shows the keys. Settings has a new Style choice, kept per browser: Islands (the default) floats these pieces and both panes over the reading; Bars sets them in one top bar and, on a wide screen, keeps the contents and the conversation open as resizable columns. The old top bar, status bar, rails, pin buttons and the phone's bottom tabs are gone, with Settings' "Panes on a wide screen" rows. The answers file does not change.

## [0.6.0] - 2026-12-25

### Added

- 88faaec: a Claude skill bundle. `pnpm run claude-skill` writes `build/claude-skill/parley/`, the skill in the Agent Skills format with `parley.md` rendered as `SKILL.md`, and `parley-skill.zip`, for an upload to claude.ai or an unzip into Claude Code's skills folder. The build checks the frontmatter, the zip and that `parley.mjs` runs from the unpacked folder.
- 88faaec: `createHandler({ dir, base })` in `@osdlc/parley/server`: the server's routes without a listener, to mount under a path such as `/parley` in your own HTTP server. The pages, their calls and their links stay under the path (`RenderOptions.base`). The host owns the bind, and with `token` set the Host check; without a token only loopback host names are answered. No server record is written, network sharing is off, and project files are served only when `root` is given. The token is also taken as `Authorization: Bearer <token>`.
- 88faaec: every export has a doc comment.
- 88faaec: the document field `layout`: `linear` (the default) or `canvas`. `check` accepts only those two, and the page carries it as `body[data-layout]` and in its data. The page does not lay a canvas document out differently yet.
- 88faaec: `@osdlc/parley` and `@osdlc/parley/page` export the type `MarkdownOptions`, the options of `renderMarkdown` (`source`, `answers`).
- 88faaec: `@osdlc/parley` exports `createHandler`, `Handler` and `HandlerOptions` (they were in `@osdlc/parley/server` only), and the types `RenderOptions`, `Page` (what `compose` returns) and `CliContext` (what `main` takes). `@osdlc/parley/page` exports `Page` too. Nothing is removed.
- 88faaec: a stability tier. `compose`, `Page`, `main`, `CliContext` and the block extension API (`BLOCKS`, `blockModule`, `defineBlock`, `registerBlock`, `BlockDef`, `BlockModule`, `BlockNotes`, `RenderContext`) are `@experimental`, and may change in a minor release while the version is 0.x. The README lists them under "Stability". Every other export is stable.
- 88faaec: `@types/node` is an optional peer dependency: the types of `.` and `./server` need it, the types of `./page` do not.
- 88faaec: `parley --where` prints the file that runs and, for an npm install, the package folder it belongs to. `--where --json` prints the same as one object.

### Changed

- 88faaec: the package's own docs are under `docs/guide/` in the tarball (`docs/guide/blocks.md`, `docs/guide/answers.md`, `docs/guide/schema.json` and the rest), not `docs/`. `parley help` reads its topics from there. The skill folder is unchanged: its docs sit beside `parley.mjs`.
- 88faaec: `npm test` runs the unit tests only. The browser tests are `npm run test:browser`, which installs Chromium first. `npm run coverage` prints a coverage summary.
- f8a0ed4: the plugin installs from osdlc/marketplace, as `parley@osdlc`: `claude plugin marketplace add osdlc/marketplace`, then `claude plugin install parley@osdlc`. An install of `parley@parley` keeps working.

### Fixed

- 88faaec: 40 questions fit the top bar's meter at 1440 px with wider system fonts, as on Linux. When the bar is short of room, the title now gives way before the meter, down to a short width, so the meter scrolls later and the title stays in view.
- 746780b: `parley.mjs` in the plugin packs is no longer an executable file, so the Version Packages pull request, which is committed through the GitHub API, can be opened: its commit step refuses an executable file. The skill runs it as `node parley.mjs`, so nothing changes for an install.

## [0.5.0] - 2026-12-12

### Added

- Two parts of the package import alone. `@osdlc/parley/page` is the front end (check, render,
  edit, the answers helpers and the block registry), built for the browser as `dist/page.js`, one
  ES module with no import. `@osdlc/parley/server` is the sidecar, `startServer`. The browser build
  replaces node's `path` and `crypto` with versions that give the same results, so a page renders
  the same in both.
- `RenderOptions.static`: the page never calls a server, keeps the answers in the browser and
  exports them as the answers file, wherever it is opened.
- The `steps` block (category `media`): a slide show of images or short videos, one frame at a time,
  with Prev and Next, an "n of m" counter and Left and Right keys. Each frame is a node
  `<block id>.<frame id>`, and an image frame's `regions` are nodes
  `<block id>.<frame id>.<region id>`. Without script, and in print, every frame shows, stacked and
  numbered. `check` needs at least 2 frames, unique frame ids, safe paths that exist, and no regions
  on a video.
- The `finding` block (category `changes`): one audit finding with a `ref`, a `summary`, a
  `severity` (`blocker`, `should`, `nice`), a `status` (`open`, `fixed`, `wontfix`), an `area`, the
  `problem` and `fix`, `refs` to repository files (links to the file viewer, with an optional
  `:line`) and `evidence`: images, videos or frame sequences like a `steps` block's. The finding is a
  node `<block id>`, an evidence `<block id>.<evidence id>`, a frame or a region one level further.
  A document with 2 or more findings draws, before the first, a count by severity and status and
  filter chips for each of severity, status and area that has two or more values; without script
  every finding shows. `check` makes `ref` unique across the document's findings. A block module may give `heading(b)`, the markdown
  heading used when the block has no `title`.

- Keep or drop for audit media. A document with `keep: true` shows a Keep and a Drop button on each
  `figure`, `story`, `steps` and `finding` block and on each finding evidence; a second press on the
  active button clears the choice. Frames are not chosen one by one: a sequence is kept or dropped
  whole, and an evidence entry follows its finding unless it has its own choice. The choice is saved
  in the answers file under `checks` with the states `keep`, `drop` and `unset` (an optional,
  additive value: the answers schema version stays 1). `parley kept <doc>` prints the media paths of
  the kept items relative to the current directory, sorted and without repeats; `--dropped` and
  `--unset` print the others, `--json` the same as `{command, set, files, absolute, next}`. A
  document without `keep: true` lists nothing. `check` rejects a checklist item whose id is also a
  keepable id. `parley help keep` teaches it.

### Changed

- A `finding` block's markdown labels its parts `**Problem:**` and `**Fix:**`, with a colon, so the
  export passes the markdown lint (MD036, emphasis used as a heading).

- The package's `repository`, `homepage` and `bugs` name osdlc/parley, the public repository the
  package is published from. It no longer ships `CHANGELOG.md` or `CONTRIBUTING.md`; each version's
  changes are in its GitHub release there.
- The page size limit in `npm run size` is 400 KB, up from 320 KB, to make room for the finding block and
  the blocks after it.

## [0.4.0] - 2026-11-08

### Changed

- A `diff` block's `base` or `head` that is not a commit sha or ref name now fails `check`. It was
  a warning.
- A field written under an old name (`label`, `note`, `cols`, `colLabel`, `rowLabel`, `repo.root`)
  no longer gets a rename message. It is an unknown field, with a "did you mean" hint when one is
  close, and a required field left out is reported as missing.
- A server record with no `machine` is ignored.

### Removed

- `parley help migrate`.
- The retired-words check (`scripts/retired-words.ts`, its test and acceptance row 6) and `docs/renames.md`.
- `parley answers --reopen`. It gets the usual unknown-flag error.
- The comment box offset (`box`) in the answers file and its schema.

## [0.3.0] - 2026-11-07

### Added

- `parley store`, experimental: holds documents and answers files in memory and prints a
  `PARLEY_STORE` value. With it set, the commands that read and write documents and answers go
  through the store, and nothing is written to disk. It lets an agent work through the CLI alone,
  with no document file to read, which the edit-API experiments need.
- The `checklist` block's `board` layout: a column per state (todo, doing, blocked, done) with a
  card per item showing its title, owner, evidence and group; skipped items fold below.
- A reader sets a checklist item's state on a served page from its chip. The state is saved in the
  answers file (`checks`) with who set it, and every reader sees it: the server lays it over the
  document before it renders. `parley answers` and `--wait` list each state the document does not
  hold yet as `[state] <item>: todo → done`, with the `parley set <doc> <item> state=done` that
  writes it in.

## [0.2.3] - 2026-10-30

### Added

- The selected item's detail shows again in the conversation pane, under its title in the Threads
  tab, as well as in its fold in the reading. It stays beside the item's threads when the reading
  scrolls away, and replaces the copy shown only while a figure was expanded.
- **Go to** beside **Comment** on the selected item scrolls the reading back to the item and
  flashes it.
- Repo extension blocks, experimental and off by default. A repo lists block modules in
  `parley.config.json`; with `PARLEY_EXPERIMENTAL_EXTENSIONS=1` (or `true`) set, `check`, `render`,
  `serve`, `new`, `get`, the edit commands, `answers`, `blocks`, `block` and `schema` load them
  before they run. A config loads only after a person runs `parley trust [folder]`, which records a
  hash of the config and every file in each module's folder in `$XDG_STATE_HOME/parley/trust.json`
  (mode 0600); an edit needs trust again. `parley trust --list` and `--revoke` list and forget it.
  Without trust, commands import nothing and print one line naming the config and the command to
  trust it. An agent never runs `parley trust`. `PARLEY_NO_EXTENSIONS=1` turns loading off whatever
  else is set. This brings back the parked loader and `parley trust`. Bare `parley` lists `trust` in a
  `setup` group marked experimental; `parley help trust` and `parley trust --help` say it is
  experimental. `docs/extending.md` describes the block extension architecture with a worked
  example. The skill bundle's size limit goes from 660 KB to 670 KB for it.

### Changed

- The conversation pane's **Whole document** tab is now **Chat**.
- With repo extensions off, the line a command prints for a repo's `parley.config.json` now reads
  `parley: repo extensions are experimental and off; not loading <config> (a person can opt in with
  PARLEY_EXPERIMENTAL_EXTENSIONS=1; see parley help trust)`.

## [0.2.2] - 2026-10-30

### Added

- Names on comments, replies and answers. The server stamps who wrote each one: the person running
  parley on this machine, their agent (shown as "Your agent" to them and "Kim's agent" to others),
  or a guest on the network link, who picks a name on the first visit. `parley answers` lists the
  writers after each send. `parley me` prints or changes the name, and the page's top bar has a
  name button. The name lives in `~/.config/parley/identity.json`, or in the project's
  `.parley/identity.json` when that exists or the home folder cannot be written.
- A thread waiting on the agent shows pulsing dots after "Waiting for a reply" while an agent
  listens. While none does, it shows a warning in the thread instead: the message is saved, and
  the command that starts a listener (`parley answers <id> --wait`), with Copy. The footer's
  "No agent listening" turns amber while anything waits, and losing the agent mid-wait is said
  once in the notice. The dots stand still under reduced motion.

## [0.2.1] - 2026-10-30

### Added

- Four workflow skills in the parley plugin, each of which writes a parley page for one job and
  then runs the parley loop: `code-review` (a working-tree, branch or range diff with findings),
  `pr-review` (a GitHub pull request, posted back as a comment only when the reviewer says so),
  `discuss` (a design question with options, tradeoffs and a recommendation) and `plan` (a work
  plan the reviewer approves or sends back).
- **Share** on the page opens it to the local network without restarting `parley serve`: a second
  listener on a free port, behind a token of its own, with a link per network address to copy.
  **Stop sharing** closes it and the link stops working. Only a page on this machine can turn it
  on or off.

### Changed

- The hover card over commented words has a handle too: drag it, or focus it and use the arrow
  keys, to move the card off the words. Moving the comment box or the card is now local to the
  page: the place is kept in memory for the rest of the page session and is not saved in the
  comment, not written to the answers file and not sent to anyone. A comment's `box`, written by
  older pages, is still accepted but no longer read.

## [0.2.0] - 2026-10-25

The first release in the parley plugin marketplace, osdlc/parley (`parley@parley`).

### Added

- `escapeHtml` is exported from `@osdlc/parley`, for a block's `render` to escape document values.
- `THIRD-PARTY-NOTICES` sits beside each bundle, in the skill folder and in `dist/`. It lists every
  package the bundle inlines, with its version and license, and prints each license text once.
- Blocking questions. A question's `priority` takes `blocking`, above `high`: the page lists it
  first, labels it "Blocking", gives it the tallest meter bar and counts it in the tally ("1
  blocking, 2 high priority open") and the contents. While a blocking question has no current answer
  (open, asked back or out of date), **Finish review** names it in a warning with a link to it; the
  reviewer can still request changes. `parley answers` marks it `[blocking]`, lists the ones with no
  current answer, says so under a verdict given with them open, and `--json` has `blockingOpen`
  (computed now). The page stores the ids of the blocking questions open when the verdict was given
  in the answers file's `blocking`, next to `verdict`; clearing the verdict clears it, and the
  verdict's `blocking` in `pending` is that stored list. The markdown export writes `_(blocking)_`.
- A round of page work, in short. New: reviewers draw boxes
  on images, side panes pin or collapse to rails, text size and density settings, question
  priority, line numbers that link to the real source, download of a static page copy and the
  markdown from the Export sheet. Also: a larger
  question meter with count badges in the contents, table row details that open under their row,
  `answers --wait` no longer re-reports choice notes that were already answered, `parley stop --all`
  limited to this checkout (`--machine` for every server), and licence, SECURITY and CONTRIBUTING
  files. `parley.mjs` is smaller after dead viewer text was removed and help topics moved to files.
  The items below give the detail.
- Reviewer boxes on any image. A reviewer drags a box on a figure, a story shot, an image in a
  markdown document or the expanded figure, or places one from the keyboard with the image's
  **Comment on a region** button (arrows move, Shift and arrows size, Enter takes, Escape cancels);
  a finger drags one once the button is pressed. The box starts a thread, is stored with the
  viewer's `FragmentSelector` and the image's path, saves a crop, and stays drawn over the image.
  `parley answers` prints the box in fractions with the image's id or path, the answers check
  refuses a box outside its image, print shows the boxes, and the downloaded markdown lists each
  box and its image. A comment on a region the agent marked now saves a crop too. Every quote in a
  thread now uses the text colour, for AA contrast.
- Line numbers link to their real source. A `diff` line number opens that line on GitHub: in the
  pull request's file diff when the block has the new `pr` field, else in the file at `head` (new
  side) or `base` (old side). A `code` block whose `source` has a `range` numbers its lines from
  it, and each number opens the line at `repo.commit`; a source excerpt's numbers do the same. A
  block's numbers are one tab stop: up and down move along a column, and in a diff left and right
  move between the old and new columns. A focused number is labelled "Line N on GitHub, new tab".
  Copy and text selection leave the numbers out. The markdown export carries one link per block: a
  block's `source` lines, a diff's pull request or comparison. Links are built in one place
  (`src/lib/source-url.ts`); GitHub is the only host today. `pr` must be a whole number from 1. A
  diff `base` or `head` that is not a commit or ref name warns when a GitHub `repo` and no `pr`
  would link from it, and a `code` block whose line count differs from its `source.range` warns.
- Pinned panes or rails. On a wide screen each side pane is pinned beside the reading, as before, or
  collapsed to a 40 px rail that gives the reading the space. Hovering a rail opens its pane over
  the reading after a short delay and leaving closes it; focus or a tap opens it too, and a click
  holds it open until Esc or a click elsewhere. m, c, ] and the top-bar toggle open the
  conversation's overlay, and so does selecting an item, as when pinned. Set it with the pin button
  in each pane, in Settings or in the palette ("Contents: rail"); each browser keeps it. Settings
  hides a rail pane's open checkbox. Screens up to 1100 px and print are unchanged.
- Text size and density settings. Settings has two new per-browser choices: text size (small,
  normal, large) and density (compact, normal, cozy). Two root tokens drive them, so every block
  scales alike. Normal and normal render as before, and print always uses normal. At phone width
  the top bar shows "Finish" and no Download button (the Export sheet has one), so every control
  stays on screen with large text.
- Download from the page. On a served page, Settings (beside Export) and the command palette offer
  `Download page (.html)` and `Download markdown (.md)`: `GET /d/<id>?download=html|md` returns what
  `parley render` writes, as an attachment named `<id>.html` or `<id>.md`. The static copy shows the
  comments, threads and choices as they were at download time; `RenderOptions.answers` seeds them.
  A static page does not show the row. The Export sheet is titled "Export" and its button reads
  "Download answers".
- Question priority. A question takes an optional `priority`: `high`, `normal` (the default) or
  `low`; `check` refuses other values. A high question is labelled and listed first in the Questions
  tab and the question meter, its meter bar is taller, the meter tally counts the open high ones,
  and contents counts show a `!` when one is open. `parley answers` (text and `--json`) carries the
  priority. It does not make an answer out of date when it changes.
- Markdown export with item ids. Each block, question and item a block holds ends in an invisible
  `<!-- parley:item <id> -->` comment, the id `parley get` and the edit commands take; blocks and
  questions also carry a hash of their JSON. The frontmatter adds `source` (the JSON file) and
  `hash`. `parley check <doc> --export <file.md>` fails when a saved export no longer matches its
  JSON and names what differs; `parley render --out x.md` warns when it replaces a drifted export.
- Change log per document: the server keeps an append-only log of the changes to a document and its
  answers (`seq`, `cid`, `lane`, `op`; JSONL in the user's state directory), with `seq` kept across
  restarts, a repeated `parley-cid` stored once, and the last 500 ops retained. A page that is
  behind fetches `GET /log/<id>?after=<seq>` and gets only the ops after its cursor, instead of the
  whole answers file; a cursor the log cannot serve gets a reset with the current answers. After a
  reconnect the page fetches the document again only when the delta holds a document change.
  `/events` carries `seq` and the log id. The page and the CLI send a `parley-cid` with every save,
  so a save sent again after a lost reply is stored once.
- `parley serve` for a folder that already has a server running prints that server's link and exits
  0 (`--json`: `reused: true`) instead of failing, and warns for each flag it drops. A server of
  another build is not reused. Two `serve` commands started together start one server.
- Block extension API. `defineBlock` declares a block in one place: type, category, tags, summary,
  example, field shape, `check`, `render`, `markdown`, `css` and notes. Every built-in block now
  uses it, and the schema, `parley blocks`, `parley block`, the gallery and `check` read the
  definitions. Loading a repo's blocks from `parley.config.json` is turned off; see Changed.
- Document mode: `parley serve <file.md>` serves a markdown file as the page itself. Its headings
  fill the contents tree, a comment on selected words or a section lands in `<id>.answers.json`
  beside the file (the id is the file name in lowercase, other characters as `-`; `serve` prints
  it), and an edit to the file updates the open page in place. `answers`, `open` and `stop` take the
  document the same way. The craft `collaborate` skill runs on it.
- `tree` block: an indented tree with measure columns, for a file tree, a bundle tree, a query plan
  or coverage per folder. A node names its `parent`; nodes with none are the roots. A node with
  children folds open and closed with the browser's own `<details>`, so folding needs no script;
  the arrow is its own control (Tab, then Enter or Space), so selecting or commenting on a row never
  folds it, and a folder's detail shows while it is folded. Selecting a node inside a closed folder
  (`j`/`k`, a link) opens the folders above it: a small generic change in the page's selection
  code. `open` sets how many levels start open. `columns` and `states` work as
  in a table (typed values, state words mapped to tones), a node's `state` shows as a glyph and a
  word, never colour alone, and `bar` draws a number column as an in-row bar. Each node is an item,
  so a comment, `get` and `set` address it. `check` names a missing parent, a parent loop, a state
  with no tone and a bad `bar` or `open`. The markdown export is a nested list. Example:
  `examples/code/files-changed.json`. Sums are written on the parent, not computed.
- A repo path in `href` that holds a lone surrogate no longer makes `check` throw; it is refused
  like any other link that cannot be opened.
- The Whole document tab is one running conversation with the agent about the whole document,
  with a message box under it (Enter sends, Shift+Enter breaks a line). `m` or the palette's
  "Message the agent about the whole document" opens it from anywhere. The first message is a
  comment on the whole document; later ones are replies in that thread, so `answers --wait` wakes
  on each and `answers --reply <thread>` answers it. `answers` names such a thread "(the whole
  document)" and the JSON marks it `whole: true`. An unseen agent reply there dots the Whole
  document tab, not Threads. The tab counts messages. The "Comment on the whole document" button
  is gone; a draft whose place a rewrite removes moves to the message box. The Finish review
  summary shows at the end of the conversation as the reviewer's message with the verdict.
- `answers` lists every reviewer message since the agent last wrote in a thread, not only the
  newest (`messages` in JSON when there is more than one), and its "reply to" line quotes the
  agent's last message instead of the thread's first. `c` and `m` wait while a dialog, the
  lightbox or the file viewer is open.
- Print styles. A printed or PDF-saved page uses the light colours under any theme, leaves out
  the top bar, the contents, the status bar, the palette and other overlays, and opens every fold
  and data disclosure. Sent threads and answered questions, long answers in full, print after
  the reading under Conversation; drafts, questions with no answer, reply boxes and Copy buttons
  do not print. A file page prints without its links back.
- The comment box on selected words has a handle: drag it, or focus it and use the arrow keys
  (Shift for a bigger step). It opens below the words, else above or beside them, so it no longer
  covers them. A moved box saves its offset in the comment as `box: { dx, dy }`, and the hover
  card over those words opens at the same place. Files without `box` read as before.
- `timeline` block, list layout: dated events in time order, as a list. Events list under their
  `group` (for example a version) in the order the groups are first written, or else under their
  day. `at` and `end` are `YYYY-MM-DD` or an ISO date-time; times show as written, and a time with
  no zone sorts as UTC. An event has an optional `lane` (a person or system; `lanes` on the block
  lists the allowed names), `kind` (a word that `kinds` maps to a tone), `tone`, `label` (for
  example a commit sha), `summary`, `detail` and `href`. A tone shows as a glyph and a word, never
  colour alone. Each event is an item, so a comment attaches to it. `check` names a bad date, an
  `end` before `at`, a lane not in `lanes` and a `group` missing on some events. The markdown export
  is a heading per group or day and a line per event. Example:
  `examples/process/incident-timeline.json`. The gantt layout is not built.
- `chart` block: bar (grouped, stacked, horizontal), line, area and point charts as inline SVG,
  drawn by the server with no script and no chart library. It uses its own `columns` and `rows`, or
  names a table with `data`, so a table and its chart are written once. `x` is the category column
  and `y` the series columns (up to six, one shared axis). `lines` and `bands` mark thresholds and
  ranges. Each plotted value is an item `<chart id>.<row id>.<column id>`, so a comment attaches to
  one bar or point. Each chart carries a text summary, series differ by mark shape (line, point) or
  fill pattern (bar, area) and legend as well as colour (theme tokens `--s1` to `--s6`, light and
  dark, defined with the block's own styles), and the values sit in a Data table under the chart
  (open it with its summary; its cells then take Tab). `check` limits the points to `maxPoints`
  (default 240) and names the allowed values. The markdown export is a caption and a table of the
  values. Example: `examples/numbers/benchmark-comparison.json`.
- `table` block: facts in rows and typed columns, on a data model `chart` will share
  (`src/lib/data.ts`). Column kinds: `text`, `number`, `percent` (with an in-row bar),
  `duration`, `bytes`, `delta` (signed, with `better` for its good direction), `version`, `date`,
  `link`, `code` and `state` (a word mapped to a tone by `states`). Numbers align right; a state
  shows its word with a mark and a delta says better or worse, so nothing is colour alone. Rows
  show in the order written, or by `sort`; `tally` counts a state column; `groups` head rows;
  `layout: "fields"` shows a record as label and value pairs. Each row and each cell
  (`<row id>.<column id>`) is an item, so comments attach to either and `get` and `set` reach a
  cell (`parley set doc e2e.time value:=75`). A new column may add cells; dropping one is refused,
  as ids are permanent. The markdown export is a GFM table with numbers aligned right. Its styles
  load only on pages that use it. Examples: `examples/process/pr-checks.json` and
  `examples/process/dependency-review.json`.
- A command palette: `⌘K` on a Mac, `Ctrl+K` elsewhere, or **Search** in the top bar. It lists every
  key's command, every Settings choice, the page's actions, the contents' items, the questions and
  the other documents, filters as you type, and runs with `Enter`. It is a combobox over a listbox.
- Settings says where each setting is kept: this browser (appearance, source links, checkout
  folder, panes) or the document's answers file (whether the first-visit card shows, in a new
  `settings.intro` field). It shows the checkout folder and which panes are open, and lists the
  keys from the palette's list.
- About, at the foot of Settings: the version, a build id (a digest of the bundle) and the build
  date, baked in at build, and the server's `parley.mjs`. A server whose file on disk now holds
  another build says so on the page. `parley --version` prints the build id too.
- `checklist` block: items with a state (`todo`, `doing`, `done`, `blocked`, `skip`), a `weight`,
  an `owner`, `evidence` and an `href`. With `groups`, each group shows a bar of its weighted done
  share (`skip` items left out) and the block shows a total; `layout: "progress"` draws only the
  bars. One item per group and per item, so comments attach to either. The markdown export is a
  table with one row per group and its percent done, then a task list per group. Its styles load
  only on pages that use it.
- `prose` takes `tone` (`note`, `tip`, `warn`, `danger`, `quote`) and `cite`. A callout has a
  coloured edge, an icon and a text label; a quote shows its `cite` after a dash. `check` lists the
  allowed tones for an unknown one and refuses `cite` without `tone: "quote"`.
- `code` colours the `console` and `log` languages. `console` marks prompt lines and lines that
  begin with or label an error or warning; `log` dims the time, bolds the level word and colours
  error and warn lines.
- Per-block styles: a block module can carry its own `css`, and a page includes it only when a block
  that needs it is on the page. Pages without tones or terminal code are unchanged.
- `parley status [dir] [--all]`, `open <doc> [--launch]` and `stop [dir] [--all]`. `status` lists
  the running servers for this checkout (every server with `--all`), the documents each serves and
  who each waits on: the agent (a send has no reply, or changes were requested and no new round
  started), the reviewer, or nobody (approved). `open` prints a document's page link on the server
  for its folder, and opens the browser with `--launch`. `stop` sends the server SIGTERM after
  checking that the recorded port answers as a parley server (`GET /whoami`). `serve` refuses to
  start when a server already runs for the folder. A successful edit command now hints `parley open`
  when a server runs.
- Edit commands by item id: `parley set`, `add`, `remove`, `move` and `apply`. Each is one edit op
  (`doc.set`, `doc.add`, `doc.del`, `doc.move`); `apply` takes a JSON list of them. The result must
  pass `check` or nothing is written, ids never change, and a field `check` does not know is
  refused unless `--force`. `remove` refuses an item with comments or answers, and `add` an id the
  answers file still holds, unless `--force`. Each command holds a lock on the document while it
  works, and the file is replaced by temp file and rename (two-space JSON), so a served page updates
  in place. The library exports `applyOps` and `indexItems`.
- A Seen mark on a comment thread. The reviewer ticks "Seen" next to the reply box on a thread the
  agent has written in; the agent runs `answers <id> --ack <thread id>` (`--unack` takes it back).
  Each side's mark is a time on the thread (`reviewerAck`, `agentAck`) and a new message from the
  other side voids it. A thread the agent marked no longer waits for a reply, and the page says
  "Seen by the agent". The digest lists "seen by you, no reply" and "seen by the reviewer".
- After the verdict the page says "Review finished. Edits are kept for the next round." Edits after
  the verdict are kept and nothing locks.

### Changed

- The bundles have no `share` or `revoke` command.
- The skill's glossary holds the definitions only. The rename table, the field conflicts and the
  retired words moved to `docs/renames.md`, which the skill does not ship.
- The examples link to a made-up repository, `acme/shop`, and to paths inside it.
- A generated file's header says it is generated by the parley build and names no source path.
- Repo extensions are turned off, and `parley trust` is backed out. No command imports a module
  that a repo's `parley.config.json` lists, because that runs the repo's code with your rights and
  extensions are not used yet. A command that reads documents prints one line on stderr,
  `parley: repo extensions are turned off in this version; not loading <config>`, and goes on; a
  custom type fails as an unknown type. `check` no longer suggests editing the config, and
  `PARLEY_NO_EXTENSIONS` is gone. The loader and `parley trust` are parked until
  extensions are wanted. A program using the library can still `registerBlock`.
- `parley stop --all` stops only the servers in this checkout (a server whose folder has the same
  nearest git root as the working directory; nested worktrees and repositories are other checkouts),
  not every server on the machine. The new `--machine` flag stops every server on the machine.
  `status` takes the same pair: `--all` is this checkout, which is its default (it prints a note on
  stderr), and `--machine` lists the whole machine; `status --all` used to list the machine. The
  `--json` of both names the `scope` used (`checkout`, `folder` or `machine`); the `all` field of
  `status --json` is gone.
- Licence is now `MIT OR Apache-2.0`: `LICENSE` is `LICENSE-MIT`, and `LICENSE-APACHE`,
  `SECURITY.md` and `CONTRIBUTING.md` are added, as the package standard asks.
- The markdown export escapes text from the document in every block: a title, summary, reason, hint,
  note or label with `*`, `|`, `[`, `<` or a line break shows as written, and the timeline uses the
  shared escaping. The escapes that remain: `\`, a backtick, `*`, `[`, `]`, `<`, `>` and `|` always;
  `_` only at the edge of a word (`fulfillment_status` stays as it is); a leading `>`, or a `#`,
  `-`, `+` or `1.` that would start a heading, list or rule. Prose fields (`detail`, `text`,
  `caption` of a code block) stay markdown: code spans and fences are kept, a live `<` is escaped (a
  backslash run before it is counted), an open fence is closed, and a link to `javascript:`,
  `vbscript:` or `data:` is written as its text. A table's cell ids are listed once at the end of
  the block, not in every cell. A rollback is code. A code block's caption keeps its inline code. A
  matrix lists the detail and source of its rows and columns. A plan writes a workstream as a
  heading, and a table group likewise, instead of a bold line the markdown checks reject. The byline
  and a figure caption are plain text, not emphasis on a line of their own, and a link in a
  checklist or matrix uses its title as the link text.
- The index says who each document waits on: "Waiting for you", "Waiting for the agent" or
  "Finished" (the rule `parley status` uses), and how many agent replies are new (the count the
  page shows). Block types are gone. It sorts what waits for you first, filters by state
  (`/?show=you|agent|finished`, a rail with counts), and takes the page's top bar, colour tokens
  and Settings theme. `status --json` gives `unread` per document.
- The data model (`src/lib/data.ts`) gains `DATA_SHAPE_OPTIONAL`, `numberAt`, `signed` and
  `diffUnit`; `metrics` uses them instead of its own copies. No output changes.
- Diagrams get more room. A wide diagram uses the reading pane's full width, not just the reading
  column's. The expand button is always visible, sits above the drawing, and is labelled "Expand
  diagram" or "Expand figure". An expanded diagram fills the screen beside the comment pane and
  opens at the size that fits it, with no 2.5x cap. It zooms from fit to 8x and pans: zoom in, zoom
  out and fit buttons, the keys `+` `-` `0` and the arrows, Ctrl or Cmd with the wheel, a trackpad
  or touch pinch, a plain wheel once zoomed, and drag. A click on a step still selects it.
- Keyboard and screen reader basics. Every item in the reading column takes Tab and opens with Enter
  or Space; `j` and `k` move the focus with the selection; `c` comments on selected words. Text and
  buttons meet WCAG AA contrast in light and dark; axe-core finds no serious or critical issue on
  any example. Question links name their state, the appearance choice is a radio group, and an
  arriving reply is said in the notice. Below 860px a broken answers file keeps the save pill to one
  line, and "saved in this browser" is a diamond, not the server's dot.
- The page orients a first-time reviewer. A line under the header says how to review: read down,
  click a numbered item, answer the questions, press Finish review. On a static page it adds
  "then Export your answers". It stays dismissed per browser.
- The header is one bar: the title, status, **Finish review** and a menu. The line over the title
  gives the author, the revision and when the document was last written, not the block types. The
  update time is shown in the reader's own time zone. The menu holds Comment on the whole document,
  the other documents, the appearance, where source links open (every editor from the source-link
  options), Export and the keys. Esc, a click outside, or focus moving out closes it; Esc in the
  checkout-folder field closes only that form. A static page keeps Export in the bar. At 400px and
  360px the header stays under 160px tall with the whole status row showing: the narrow labels are
  short ("2 waiting", "Not listening", "Send 3") and the save pill is a dot, with its full text as
  the tooltip. The full text stays the element's text.
- The question bar is the only place that counts answered questions ("1 of 5 answered"). The
  contents and the details pane no longer repeat it. An answered segment shows a tick, not a
  strikethrough. A rail badge says "2 open".
- On a screen wider than 1100px the details pane opens on load when the page has questions or a
  diff's findings.
- Every item heading is `title`: options, story references, matrix rows and columns, trace steps,
  precedence rungs and examples, plan phases, workstreams and tasks, workflow lanes, metrics
  columns and measures, and tradeoffs criteria (all `label` before). Matrix `cols` is `columns`,
  cell `col` is `column`, and `rowLabel`/`colLabel` are `rowsTitle`/`columnsTitle`. `note` is
  `reason` on a matrix cell, a precedence example and a tradeoffs score, and `detail` on a schema
  relation and an annotated-text `cost`. There is no alias: an old name fails `check` with a
  message that names the new field.
- `repo.root` is gone. A repo-relative source holds no local path in the page: each reader sets
  their checkout folder once per browser, and the editor link joins it with the repo path. With
  none set, a source shows its path and its GitHub link. An absolute or `file://` `source.uri`
  still passes `check`; the page shows only its file name (the full path is in a data
  attribute). A `~` path fails `check`, since a link cannot resolve it.
- Source links follow how the page is opened. Opened as a file, an absolute path links as `file://`
  unless the reader chose an editor, which then wins. Served over http, where browsers block
  `file://` links, it opens in the reader's editor, as a repo path does once its checkout folder is
  set. The editor menu's "Open in" choice (VS Code, Cursor, Zed, IntelliJ IDEA, WebStorm, PyCharm,
  RustRover, or File link), or Copy path, is kept per browser; VS Code is the default. Editor links
  have one `/` after `file` (`vscode://file/<path>`): VS Code's handler reads the URL path as the
  file path, and on Windows a double slash would become a `\\home\…` network path. A Windows drive
  keeps its colon (`file:///C:/…`). With Copy path chosen, a source link is a button, so it takes
  keyboard focus and Enter copies.
- The checkout folder must be an absolute path (`/…` or a drive such as `C:\`); anything else
  keeps the field open with a message. A repo-path source on a page with no document `repo` shows
  no checkout-folder hint, since there is no folder to set.
- `check` refuses a source `uri` ending in `/` (a folder, not a file), one on a network host
  (`file://host/…`, `//host/…`, `\\host\…`), and one holding a control or text-direction character
  (a newline, NUL, or a right-to-left override). The page shows such a source's name unlinked.
- Markdown export prints only the file name of a source that is not a repo path, decoded as the
  page shows it, so it carries no local path. Its code span stays on one line and whole when the
  path holds backticks, and keeps leading and trailing spaces.
- Mermaid export: node ids are `n0`, `n1`, … (lanes `l0`, …; code-flow participants `p0`, …), so a
  step id such as `end`, `a.b` or `a-b` no longer breaks or merges nodes. `#`, `"`, `;` and `]` in
  labels are written as mermaid entities.
- A markdown code fence is one backtick longer than the longest backtick run in its content.
- The file viewer no longer applies emphasis inside a link's URL, and a `[[wikilink]]` with `&`
  falls back to a `/w/` link encoded once.
- A thread message with no `id` is refused as a broken answers file (a page save and `--reply` get
  the error `message N in the replies of "<thread>" needs an "id"`). The servlet no longer fills ids
  for files written before messages had them.
- The `--reply` miss hint names the folder in the `parley answers <id>` command it prints, unless
  the folder is `docs/parley`. A folder with spaces is quoted.
- The `serve` start-up hint quotes subfolder paths that hold spaces or shell characters, and prints
  them relative to the cwd when that is shorter. The `parley answers <id> <dir> --wait` line under
  it does the same for the folder. A path that starts with `-` gets `./` in front.
- `serve` decides a folder is empty with the same test the index uses: a `<id>.json` with a valid
  id. A folder holding only a non-document `.json` (for example `Config.json`) now gets the
  stdout hint for documents in subfolders.
- What goes to the agent when, stated once under the question meter: "Comments and asks go to
  the agent now. Answers go when you finish." A free-text answer is an answer, not a message: it
  opens no thread, has no **Send to agent** button and no typing row, and goes with the verdict.
  Finishing stamps `sent` on every answer not sent before. `answers --wait` no longer reports a
  free-text answer as `[note]`: it arrives with the `[verdict]` line. The digest prints it as
  `answered: "<text>"`, with no send tail.
- **Reopen** shows only on a closed question or an answer that reached the agent: one that was
  sent, or given before a verdict or a new round. It does not show on one that has not gone
  anywhere yet.
- An answer given to an earlier wording of the question is out of date: it shows amber on the
  card, in the meter and in the contents, does not count as answered, blocks **Approve**, and is
  listed in the Finish sheet as needing a look. Only an answer can be out of date: an ask or a
  note with no pick stays open. **Keep answer** keeps it for the new wording; the servlet stores
  the new hash only when it is the question's current one, and stamps the answer new. The digest
  prints it as `out of date: …`, and its JSON `questions[<id>].status` is `out-of-date`, ahead of
  `changed`.
- The page says what is true about the server, the agent and updates. A thread waiting on the agent
  says "Waiting for a reply" as plain text, with no typing row. The header says "Agent listening"
  while `answers --wait` or `--notify` runs on the document (each keeps a heartbeat file under
  `$XDG_STATE_HOME/parley/listeners`, with its host), and "No agent listening" otherwise. A `--wait`
  that ended on a send still counts for a minute, while the agent replies and waits again. When the
  page can't reach the server for 2.5 s, a line under the header says so, Send all reads "Queue N to
  agent", and Send and Finish review say they queue until it is back. A static page has no Send
  buttons and makes Export the main action: exporting or downloading the answers file sends every
  unsent comment, ask and note, and Finish review downloads it. A document left not JSON, or one the
  server cannot render, keeps the open page with a line that it cannot load the latest version and a
  link to the reason, instead of reloading onto the error page; the server announces a document
  still not JSON 1.5 s after its last change, and a page save while the document cannot be read gets
  503 with `Retry-After`. After an update the page names what changed, for example "Updated by the
  agent: 1 question changed, 1 new", with links to them. When the answers file is broken, the pill
  gives the server's reason and the file to fix ("Saved in this browser only. The answers file
  docs/parley/x.answers.json is broken: …"), and never says "saved to server" until a save lands.
  `GET /a/<id>` sends `parley-file`, `parley-broken` and `parley-listening`, and `/events` sends
  `{kind: "listeners", on: [ids]}`.
- One input for whole-document feedback. The "Notes on the whole document" box is gone; its text
  goes in the Finish review sheet's summary, under the label "About the whole document". General
  notes is now **About the whole document** and holds ordinary comment threads. The answers file
  field `notes` and the digest's `notes` block and JSON `notesState` are removed.
- The package is `@osdlc/parley`. The bin and the library ship bundled, with their declarations,
  and the package has no runtime dependencies. The README starts from a first document; design
  notes, server details and contributor notes moved to `docs/`.

### Fixed

- Long text no longer pushes the page wider on a narrow screen or in a narrow conversation pane.
  Inline code with no spaces, such as one-line JSON, breaks where it must. A reply's body shrinks to
  its thread, so its words, lists and inline code wrap and a table in it scrolls. A fold with a long
  title stays as wide as its block and ends the title in an ellipsis. The hidden words a table's
  change chips carry for screen readers scroll with the table instead of widening the page.
- Clicking a step in an expanded diagram did nothing. It now selects the step, marks it in the
  expanded copy and opens its comments beside the figure (on top of it below 860px), where the
  reader can write and send a comment. Closing the figure leaves the panel on the same thread and
  returns focus to the expand button. While a figure is expanded, Tab moves between its steps and
  on into the panel, the page behind is inert, and `j`, `k`, `n` and `p` are off. Esc closes the
  figure, except when focus is in the panel.
- At 860px and under, a section's Comment button sat over the details pane's head. It now takes
  its own line.
- A reply or rewrite that landed between the page loading and its event stream connecting was
  missed until the next event. The first connection now catches up like a reconnect does, in the
  tab that holds the stream. A tab waiting for the stream lock relies on the events the holder
  forwards.
- The page keeps every edit. An answer removed from the answers file clears its inputs. A
  follow-up sent just before a pick or a cleared note stays in the thread. A focused note is never
  rewritten. An edit still in the save delay is sent when the page is left, with `keepalive`. A
  save that fails is kept in the browser, one copy per page load, with the answers it was based on.
  The next load sends each kept edit the servlet does not have and has not changed since, and says
  "Sent edits this browser kept from your last visit", or that it did not send them. An agent
  reply does not count as a change; a reopen drops the whole kept verdict. A copy whose save
  landed is removed, and a copy older than seven days or from another folder on the same port is
  not used. When the browser has no room for the copy, the pill says "not saved" in red. An answers
  file that does not parse at load no longer leaves the page saving to the browser for good: it
  retries until the file is repaired. A hand-written answers file with no `comments`, or a comment
  with no `at`, renders and saves.
- Seven open tabs all load and save. The tabs of one browser share one `/events` stream (a Web
  Lock picks the tab that opens it; a `BroadcastChannel` passes events on), and a hidden tab holds
  none and catches up when shown. A stream the servlet refuses, such as a 503 during a restart, is
  reopened with the save backoff instead of ending live updates. The page shown for a document
  that cannot be rendered also holds no stream while hidden.
- `answers --reopen` says `sent reopen for <id>` when the servlet does not say whether it changed
  the file, and `reopened` only when it says `parley-changed: true`.
- `answers --mark-read` on a file whose `comments` is not a list exits 1 with the broken-file
  message, not a TypeError.
- CLI messages the agent can act on. `answers --reply <id>` with an id that is not a thread (a node
  id, for one) fails and lists the ids waiting for a reply, each with its item. A text answer
  reads `answered: "<text>"` in the digest, not `answered:  · <text>` or
  `chose (nothing) · <text>`. `parley --version` prints the package version (the bundle too).
  A command piped into `head` exits quietly with no stack trace. `render --link` splits
  on the last `=`, so `a?x=1=Docs` is href `a?x=1` and label `Docs`; with no `=` the string is both;
  an empty URL or label exits 2. `serve` on a folder with no documents says, on the page and on
  stdout, how many are in subfolders ("at least" when the search stops at 4 levels) and names the
  folders to serve.
- An answers body with an id such as `__proto__` or `constructor` in `choices` made the servlet
  answer 400. Maps keyed by input ids now read their own entries only and have no prototype, in
  the servlet, the CLI digest and the page. `parley check` rejects such names as node ids.
- `parley serve` answered a request with two Host headers. It now answers 400, as RFC 9112
  requires.
- Closing a server started in-process left a connection open that was mid-request, and a page
  reopened its event stream over it, so the server-stopped line never showed. `close()` now ends
  every connection.
- A request with no Host header now answers 400, not 403, in every mode.
- A page that connected just as an agent stopped listening could keep saying "Agent listening".
  The server now tells a connecting page the listener poll's last answer, so the poll corrects it.

### Added

- A `code` block shows multi-line code exactly as written: line breaks, indentation and blank lines
  stay, nothing in it is read as markdown, and long lines scroll. It has a language label, a Copy
  button and an optional caption, and the markdown export writes it as a fenced code block.
- The page marks agent replies the reviewer has not seen. Each new reply has a dot on its message,
  its item and its contents entry, and a question with one shows a "New reply" pill. The header
  says how many there are ("2 new replies"). The `u` key or a click on that count goes to the next
  one in page order, and back to the first after the last. A reply counts as seen once it has been
  shown for a second (half of it on screen, or half the screen when the reply is taller); the
  answers file keeps the mark in `seenReplies` (message id to when the server took it), so a
  reload and other tabs agree. The server only ever adds these marks. A reply followed by a
  reviewer message in the same thread counts as seen without a mark.
- Two blocks that show numbers. `metrics` lists named measures with a value per column, the change
  between two columns and which way is better. Up to 6 measures over two columns draw as tiles
  with a sparkline, the rest as a table. A change the wrong way warns; a threshold decides when it
  is bad, and a change past `threshold.bad` needs `detail`. A `%` measure shows its difference in
  percentage points. A value or change below 1e-6 or at or above 1e21 in size shows in exponent
  form (`2e-25`). `tradeoffs` scores a question's options against weighted criteria and shows
  a weighted total per option; `check` warns when the best total is not the recommended option.
  Each measure, criterion and option column is an item with its own section; an option column's
  id is `<block id>.<option id>`, so two blocks can weigh one question. The example
  `examples/numbers/checkout-perf-review.json` uses both.
- A field reference. `docs/blocks.md` lists every field of the document, of each block type and of
  questions, options, stories and shots, with what it means, whether it is required, and a small
  example per block type that passes `check`. `parley schema [block type]` prints the same as a
  JSON Schema, also written to `docs/schema.json`. Both are built from the shapes `check` uses, and
  a test fails when a shape has a field the reference does not explain. The skill folder ships
  both files.
- A size budget check, `bun run size`. It prints the size of `parley.mjs` and of the
  largest rendered example page with the headroom, and fails above
  1 MB and 600 KB. It runs in `parley:check` and in the pre-commit hook.
- A **Reopen** button on a closed question and on an answered one. It clears
  the choice back to open, keeps the old answer in `history`, and stamps
  `reopened` on the choice. `answers --wait` reports it at once as
  `[reopen] <question id>`, naming the resolution and the answer it cleared,
  and it stays pending until the agent replies into the question; the reply
  shows under it. The reopen overrides `status: closed` until the agent
  settles it: a reply after the reopen and then a new document revision, or,
  for a question that was not closed, a reply and a new answer from the
  reviewer. `answers --reply` stamps the document revision on the reply, so a
  revision made before the reply does not settle it. The servlet stamps the
  reopen's revision, drops a settled `reopened`, and keeps it through a stale
  save.
- A servlet bound to an address that is not loopback (`--host 0.0.0.0`)
  needs a token. It makes a random one at start and prints it in the link.
  The first visit sets a cookie and redirects without the token; any request
  without the cookie or the token gets 401. Loopback is unchanged.
- `/d/` pages carry a Content Security Policy. Only the page's own scripts
  run, by sha256 hash; a script, an inline handler or a `javascript:` URL
  that a document or sidecar slips into the page is blocked. pdf.js may load
  only from the one CDN URL the viewer pins. The error page for
  an unreadable document runs its script by nonce. `/f/` file pages run only
  their own script, by hash, and the index runs none. The file page's Back
  link is no longer a `javascript:` URL.
- An agent reply can carry its message id: `POST /a/<id>` takes an optional
  `id` (1 to 64 letters, digits, `-` or `_`). A thread that already holds
  that reply from the agent with the same text keeps it; an agent reply with
  that id and other text, or another message with it, gets 409.
  `answers --reply --id <id>` resends a reply that may have landed, and the
  "may still land" error prints the id to resend the same text with.
  `--text`, `--id`, `--action`, `--model` and `--harness` without `--reply`
  are a usage error.

### Changed

- A figure's `src` takes the same form as a shot: `x/<file>` beside the
  document, or a path from the repository root, which the page loads through
  `/f/`. Markdown writes the path as given, as it does for shots, so an
  `x/<file>` path resolves the same way in both when the markdown sits beside
  the document. `check` reports a missing file. Before, `src` was taken as
  relative to `x/`, so `x/shot.png` rendered as `x/x/shot.png`. A bare name
  whose file sits in `x/` gets a hint to write `x/<file>`.
- An agent rewrite updates the open page in place instead of reloading it.
  The page fetches the new document and swaps the parts that come from it
  (title, question bar, contents, left pane and walkthrough), so the
  reviewer keeps scroll position (anchored to the section in view when the
  layout shifts), the selected node and URL hash, unsent text in comment and
  reply boxes, focus and caret, open comment forms and disclosures, and an
  open file viewer. An open Finish sheet updates its list of open questions
  and its Approve button. A rewrite that renders the same page changes
  nothing. A save still in its debounce is sent first, as before.
  The page still reloads when its script or styles changed, when the new
  document cannot be rendered (the error page then recovers by itself), or
  when the update fails.

### Fixed

- `check` no longer adds a false "`about` names no node" error for each
  document-level question when `blocks` is misspelt or not a list. It
  reports the `blocks` error alone.
- An unsent comment or reply on a section that an agent rewrite removes is
  no longer dropped. The text moves to the comment on the whole document,
  headed with the removed section's title, that form opens, and a notice
  says where the text went. Text already in that comment is kept, and two
  removed sections with the same title are told apart by id.
- A catch-up after the event stream reconnects no longer reloads the page
  when the document answers with a server error, which can happen while the
  agent is half-way through a write. The page keeps its unsent text,
  re-reads the answers, fetches the document again later, and shows a line
  under the header until it gets through. A deleted document (404) still
  reloads, and so does a document event that arrives during the failed
  catch-up. Save retries and catch-up retries now back off the same way:
  2s, then doubling up to 30s.
- `check` no longer crashes on a field of the wrong type or shape, such as
  `phases[].operations` for `ops`, prose `text` that is a number, a JSON
  `null` document, a `null` block, a shot `path` that is not a string,
  `source: [null]`, an id that is an object, or a key named `constructor` or
  `__proto__`. Each block declares its fields, and `check` names the field.
  A block's own checks run once its fields have the right types; a
  question's own checks run even when only an option's fields are wrong.
- Every `check` message starts with where the problem is: a 0-based JSON
  path from the document root, with each item's id beside its index, such as
  ``blocks[1] (matrix mx).cells[0]: `col` is required``.
- `check` warns on an unknown key, with a "did you mean" when a known key is
  close (`column` → `col`, `body` → `text`), else the list of known fields.
  When the key is a misspelling of a missing required field, the two are one
  error: `` `col` is required; found `column`, rename it to `col` ``.
- `check` prints warnings beside errors, not only once a file has none.
- `check` renders each document to HTML and markdown and reports a failure as
  an error, so a document that passes always renders. `render` prints what
  `check` finds instead of a stack trace.
- A missing file says `file not found`, and the files after it are still
  checked. An unknown block type lists the valid ones.
- A `TextPositionSelector` that splits an emoji or another surrogate pair is
  an error. Offsets count UTF-16 units; the types and the skill say so.
- A question whose `about` names a block with several sections or a matrix
  column gets a warning that it will show at the end of the page, with the
  section ids that would place it. A schema column with its own `id` now
  places its question under its table.
- A matrix with no `cells` renders. A schema column `default` of `0` or
  `false` renders in markdown too.
- No answer or agent reply is lost when two writers act at once. The servlet
  makes every write to `<id>.answers.json` while it runs. A page save sends
  `If-Match` with the version it last read; a stale save gets 409 and the
  current answers, and the page puts its edits on top of them and saves
  again, so two tabs on one document no longer erase each other's answers.
  A save without `If-Match` gets 428. A save answers 200 with the stored
  answers and their ETag (it was 204). `answers --reply`, `--reopen` and
  `--mark-read` send their change to the running servlet (`POST /a/<id>`,
  found through its record in `$XDG_STATE_HOME/parley/servers/`, else
  `~/.local/state/parley/servers/`, never the docs folder, since the record
  holds the LAN token), and with none running take
  `<id>.answers.json.lock` around the read and write, so a reply made while
  the page saves is no longer lost while the CLI reports success. Every
  write goes to a temp file renamed over the old one, so a reader never sees
  an empty or partial file. The servlet stamps `at`, `sent` and `finished`
  when it receives them, and a thread keeps the order its messages arrived
  in instead of being sorted by time, so a browser clock that runs ahead no
  longer puts an agent reply before the follow-up it answers. A reviewer
  message the page drops from a thread is now kept. Every thread message has
  an `id`, and threads merge by id, so a save resent after a lost answer adds
  a follow-up once. A message written before messages had ids gets one when
  the file is read, made from its thread, its place in it and its text, so
  every read gives the same ids and the next write stores them.
  Two tabs answering one question: the later save wins and the earlier
  answer goes to history (a choice's `tab` names the page load). The
  servlet waits 250 ms for the lock and answers 503; `answers` gives up on a
  servlet that does not answer in 5 s with an error instead of writing the
  file. The lock names its host, a lock from another host is taken over only
  when 10 minutes old, and temp files a crash leaves are removed.
- Every response to `GET /a/<id>` carries the answers' ETag, the sha256 of
  their bytes, and a page save names it in `If-Match`. The lock file holds
  its owner's pid, host and a token, and is created whole. Waiters that take
  over a stale lock take turns through `<lock>.takeover`, which is never
  kept past 10 minutes. A lock wait that times out names the file in its
  way: the lock, or that guard. The CLI sends a 503 again only while its
  5 s leave room for an answer, and its error gives the time it spent.
- An agent reply that one CLI run sends twice (to the servlet, then under the
  lock) is stored once: the CLI makes its message id once and sends it.
- An agent reply or a page save against a broken answers file gets 500
  naming what is broken, not a 400 with a raw error, and writes nothing. A
  file is broken when it is not JSON or not an object, when `comments`,
  `choices`, a comment, a choice or a reply has the wrong type, or when a
  choice has no `selected` list. A missing `comments` or `choices` counts
  as empty. A reply and a page save check the file the same way. A page
  save used to replace some of these files (for example `choices: null` or
  a file that is `[]`); it now refuses them with 500 and never writes over
  them, and the CLI and the servlet name what is broken. A request body
  that is not JSON still gets 400.
- `answers --reopen` and `--mark-read` change only the top-level fields, so
  a broken reply does not stop them. A file that is not JSON, not an
  object, or whose `comments` or `choices` has the wrong type still stops
  them, and the CLI exits 1 naming it.
- `answers --reopen` on a review with no verdict changes nothing and prints
  `nothing to reopen: <id> has no verdict`. It used to stamp `reopenedAt`
  anyway, and the page then offered Reopen on picks that never reached the
  agent. A second `--reopen` in one round is a no-op too.
- Every value a document or an answers file supplies is escaped where the
  page prints it. A risk, cell state, plan status, step kind, cardinality,
  outcome or severity tone that `check` rejects no longer reaches markup;
  `serve` renders it as text or drops it. Row counts print only as numbers.
  A column `default` of `0` or `false` no longer breaks the render.
- The page script escapes what it prints from the answers file: a comment
  id, every timestamp in a thread and the revision in a question's earlier
  answers. A crafted comment id could write markup into the thread list.
  The page header escapes the document `revision`. The page reads the "None
  of these" value from the page data instead of its own copies of `__ask`.
- The file viewer loads pdf.js 4.10.38 instead of 3.11.174, which had a
  code execution flaw for crafted PDFs (CVE-2024-4367), and runs it with
  eval off. The library and its worker are both checked against a pinned
  sha384 hash: the worker is fetched with the hash and started from a blob.
  The page CSP allows WebAssembly, which the new pdf.js uses to decode JPEG
  2000 images; JavaScript `eval` stays blocked.
- `figure.href` and every Storybook base accept only http and https. `check`
  rejects any other scheme, and the page drops the link or shows the story as
  having no Storybook.
- `check` rejects the option id `__ask`, which the page uses for "None of
  these".
- An unknown `status` in an answers file, such as `constructor`, no longer
  breaks the index. The servlet shows it as reviewing.
- `x/` media paths are URL-encoded, so a file name with `#`, `?` or `%` loads.
- A `Host` header with a bad port (`localhost:abc`) made the servlet throw
  outside its error handler, which ends the process under node. The request
  URL is now parsed with a fixed base.
- `/x/` served SVG without `nosniff` and `Content-Security-Policy: sandbox`,
  so an SVG in `x/` could run script in the servlet's origin. It now sends
  both, as `/f/` does. A folder named like an image gives 404 instead of
  500, and a symlink in `x/` that points outside it is refused.
- A tracked symlink to a git-ignored file (`env-link.txt -> .env`) served the
  ignored file. The target must now be git-listed too.
- `PUT /a/<id>` accepted any JSON; a body such as a choice without
  `selected` was stored and then broke the index. The servlet now checks the
  shape and answers 400.
- One document or answers file that could not be read made the index return
  500. It is now listed as "cannot be read" and the rest show.
- `answers --timeout` took `abc`, `0`, negative values and values over the
  timer limit, and exited 10 at once. It now needs 1 to 2147483 seconds, else
  exit 2.
- `answers` took any id, so `../../x --reopen` wrote outside the folder and a
  mistyped id waited forever. The id must follow the document id rule (exit
  2), and a missing `<id>.json` exits 1.
- `serve --storybook localhost:6006` (no scheme) replaced each document's
  own `storybook` and was then dropped, so the page asked for a Storybook
  URL. A value that is not an http(s) URL is now a usage error.
- `serve --port ''` bound a random port; it is now a usage error. The ready
  line puts an IPv6 host in brackets.
- An `error` event from the folder watcher (Linux reports one when the
  folder is removed) was unhandled and could end the process. The watcher
  now closes, the poll carries on, and the watcher is set up again once the
  folder is back.
- The code highlighter took time quadratic in a run of whitespace, so a
  file with long blank runs could stall the servlet. Whitespace is now taken
  in one step. A file named `*.constructor` no longer throws.
- A saved answer could store a non-ASCII character as `�` while the servlet
  answered 204. The servlet decoded each chunk of a PUT body on its own, so a
  multibyte character split across two chunks was lost. It now decodes the
  whole body at once.
- Closing the file viewer with Escape reset the right panel and deselected the
  node. The viewer now remembers both scroll positions, whether the right
  panel was open and the selected node, and puts them back when it closes by
  Escape, the close button or the backdrop. Focus moves into the viewer when
  it opens and returns to the link that opened it. Browser Back is unchanged.
- A document rewrite reloaded the page without sending a save still in its
  150 ms debounce, so a pick, a note or a Reopen made just before was lost.
  The page now sends it before reloading, also when it reloads after a
  reconnect. If that send fails or takes over 2 seconds, the page keeps the
  answers in this browser, does not reload, and reloads once the retry gets
  through. A save already on its way is waited for, not cancelled.
- Words typed in a choice question with no option ticked were saved as a lone
  note: the question showed "Answered" with nothing ticked, and the agent was
  never asked. They now tick "None of these, or I have a question" and are
  sent as an ask; a note beside a ticked option is unchanged.
- "None of these, or I have a question" and the options exclude each other,
  also after a reload: ticking an option unticks it, ticking it unticks the
  options, and clearing its words unticks it. Before, after a reload a pick
  was dropped from the saved answer, and clearing the words left it ticked.
- The `answers` digest line "open, note with no pick" now says whether the
  note was sent or replied to, as the answered line does.
- A choice question with a note but no pick counted as answered. It now stays
  open on the page, in the index count and in the `answers` digest ("open,
  note with no pick"); a text question is still answered by its words.
- "None of these, or I have a question" ticked with no words came back
  unticked when the page re-read the answers.
- A page no longer goes deaf to live updates after a dropped connection (laptop sleep,
  Wi-Fi blip, `parley serve` restart). It reconnects, then re-reads the answers and
  reloads if the document was rewritten while it was away. The event stream now
  sends `retry: 2000` so reconnects are prompt.
- Answers typed while `parley serve` was unreachable stayed in the browser only,
  and every later edit did too, while the pill still said "saved to server".
  Each save now tries the server again, the pill shows where answers went, and
  the open page keeps retrying (backing off to 30 seconds) and sends its answers
  before it re-reads or reloads. The server keeps any agent reply that landed
  meanwhile. Answers left in a tab closed during the outage stay in that browser
  only.
- An answer saved after the document was rewritten took the new question's
  stamp, so "Answered before the change" never showed. The server now keeps
  the stamp the page sent.
- `serve` sent a `doc` or `answers` event for every file event, so an open
  page reloaded for a document written before the server started (macOS
  reports it seconds later) or rewritten with the same bytes. It now sends an
  event only when the file's content changed.
- `serve` and `answers --wait` / `--notify` learned of a change only from the
  file watcher, which on a busy macOS machine can be 10 to 20 seconds late.
  Both now also check the files' size and modification time every second.
  A save through `PUT /a/<id>` is announced to every open page at once.
- A document or answers file caught half-written was announced, so open pages
  reloaded into a plain-text 500 that never recovered. `serve` now announces a
  file only once it parses, and a file it cannot read for another reason than
  being missing is not taken as removed. A page that does get the error for
  `/d/<id>` reloads once the document is readable. One unreadable document no
  longer breaks the pages of the others, and `/d/<id>` for a document that
  does not exist is a 404.

## [0.1.0] - 2026-10-10

### Added

The engine of the craft plugin's review skill as a package of its own,
renamed from `canvas` to `parley`. A `parley` CLI with `check`, `serve`,
`render` and `answers`, the same operations as a library, and a single-file
bundle the skill ships.

Features from the retired decision board: live Storybook stories and
screenshots on a question, on each option and in a `story` block, scaled to
fit and loaded one frame at a time, with a start hint when Storybook is down
and `serve --storybook` to point elsewhere; a document `revision`, closed
questions with a `resolution`, "changed since you last looked", stale
answers, answer history kept by the servlet, and `answers --mark-read` with
"new since last read"; document-level reviewer notes and a `group` heading
on questions.

The servlet answers byte ranges on `/x/` and `/f/` media, so video plays in
Safari and seeks. A page save keeps agent replies and a `--reopen` the page
had not re-read; `--reopen` stamps `reopenedAt`. `--mark-read` is refused
with `--wait` or `--notify`.

`answers --wait --timeout` exits `10` when nothing arrives, in the band a tool
may define (it was `3`). `answers --output json` is the JSON digest; `--json`
is the same.
