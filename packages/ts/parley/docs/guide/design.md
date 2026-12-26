# Parley design notes

Why the page and the answers file work the way they do. The [README](../../README.md) says how to use
parley; this file is for people changing it.

## Rules

- Every item has a stable `id`; answers key on `(doc id, item id)`, never on position.
- Anchors are W3C Web Annotation selectors (`TextQuoteSelector` with prefix/suffix,
  `TextPositionSelector`). Agents quote fragments reliably and count characters badly.
- Code locations are LSP Locations (`uri` from the repository root, zero-based `range`); the
  page derives the GitHub permalink from them plus the document's `repo`. A repo path puts no local
  path into a page: each reader sets their checkout folder once per browser, and the editor link
  joins it with the repo path. An absolute path shows as its file name. A page opened as a file
  links it as `file://` unless the reader chose an editor, which then wins; a served page links it
  through the reader's editor, since browsers block `file://` links from an http page. The editor
  menu ("Open in": VS Code, Cursor, Zed, IntelliJ IDEA, WebStorm, PyCharm, RustRover, File link,
  or Copy path) is kept per browser; VS Code is the default. Line numbers in a diff, a `code`
  listing with a source range and a source excerpt link to their line on the host: a diff with `pr`
  to the pull request's file diff, else the file at the block's commit. `lib/source-url.ts` builds
  every host link, so a host other than GitHub is one more branch there. A block is one tab stop;
  the arrow keys move along its numbers.
- Questions carry the agent's `recommended` option, so the common case is one click.
- Every question form is in the Questions tab. The reader still meets a link to it where it
  belongs: with `about`, in that item's Threads section; a `question` block puts its links in
  the centre column at that point in the reading. The meter and the answers file see one list
  either way. The page numbers questions in its own order, blocking then high priority first (the
  Questions tab, the meter and the "Question N" names agree); the markdown export is a reading copy
  and numbers them in document order.
- A comment on selected words stores a `TextQuoteSelector` beside the item id, the same
  selector shape the anchors use, and is painted with the CSS Highlight API so the DOM is
  never mutated. A button beside the selection starts it. It is written in the conversation pane,
  in the form every new thread uses, and the words stay marked while the form is open, so nothing
  lies over the reading.
- Print shows the reading on light tokens: the dark tokens are scoped to `screen`. The bars,
  the contents, the overlays and the conversation's controls drop out. Printing opens every fold
  and data disclosure in the reading (a source excerpt and a diagram's source stay shut). The
  sent threads and the answered questions follow the reading as one Conversation section; drafts
  do not print. With the file viewer open, print shows the document, not the file: the viewer's
  "Open in tab" prints the file.
- A block returns `{ left, sections }`; the shell does the rest. Adding a block type touches
  nothing else.
- The shell is the reading with two panes: a
  contents tree and a conversation pane with Threads, Questions and Agent chat
  tabs. Each kind of thing has one home: questions in the Questions tab, threads in Threads,
  settings in Settings, status in the status island. The command palette (`src/lib/page/palette.ts`) is
  the one list of what the page can do: `KEYS` holds the single-key actions, Settings lists them and
  the palette runs one by pressing its key, and every Settings control names its palette command in
  `data-cmd`.
- The contents are a tree: a `heading` block starts a section that holds the blocks after it until
  a heading at its level or above, so sections nest; a block with several items folds them, and
  a block may group its items again (an operation's phase, a schema's table group). Every row
  carries the review's state: the open questions and threads under it, kept current as answers
  and comments change. The tree folds by click and by the arrow keys.
- An item's details live in the reading, folded under the item (`<details>`, closed on load), so a
  dense page lays out only what the reader opens. Selecting the item opens its fold, and the fold
  that selection opened closes when the selection moves on; one the reader opened stays. Esc closes
  it, and printing opens every fold. A block places each fold with `moreSlot` (inside an operation's
  row, under a diff finding's last line, in a full-width row under a table row, in a schema table's
  card); an item with no slot gets a fold after its block that shows its title and one-line summary.
  A block whose item is fully shown in the reading returns an empty section html and gets no fold.
  The conversation never holds an item's detail: the Threads tab names the selected item in one line.
- The detail of a part of a drawing opens at the part (`src/lib/page/callout.ts`). The callout takes
  the part's detail out of its fold and puts it back when it closes, so the words are in the page
  once: words quoted in a detail belong to its item and are found with the callout open or closed, and print and a page with no script find them in the fold.
  It stands after the drawing, so Tab and a screen reader reach it next, and it is placed from the
  part's own rectangle whenever the marks are drawn, the figure is zoomed or the drawing scrolls.
  It is closed before a rewrite replaces the page and opens again if the part is still there.
- The Threads tab shows a list or one open thread (`src/lib/page/thread-view.ts`), named by
  `data-thread` on the pane. Every thread is whole in the page in both, and the stylesheet hides
  what a row leaves out, on a screen only. So the new-reply marks, the filters, a typed reply and
  print read the same elements, and a reply hidden in its row is not in view and does not count as
  seen. Whatever goes to a thread (a row, a pin, the line, quoted words, a region, `u`) opens it
  through one function.
- The chrome is three pieces (`src/lib/page/chrome.ts`): the contents button, the status island and
  the corner island. One markup serves two styles, laid out by the stylesheet from the root's
  `data-style`, so a style change moves no element. Islands floats the pieces and both panes over
  the reading, so a plain narrative reads as one clean column; the panes start closed, but for a pinned
  one the reader left open. Bars sets
  the pieces in one top bar. Wider than 1100px in Bars the panes are columns that resize by their
  gutters: the contents open on load, the conversation does when the page has questions or a
  diff's findings.
- Style is how a pane looks, and its mode is where it sits: Pinned, Rail or Hover
  (`src/lib/page/panels.ts`). Each style gives each pane a first mode, and one the reader picks holds
  in both, so a change of style never undoes it. Every rule asks about one pane (`floats`, `aside`,
  `loose`), since the two may sit differently. The script before the first paint decides, and the
  page's own script takes the same functions from it.
- The floating contents and each fold-out open after 70ms under a mouse pointer and close 260ms
  after it leaves. A press on the button holds one open until Esc, a second press, a press elsewhere
  or the focus moving elsewhere, so an open one never covers what has the focus. One is open at a
  time, and a closed one is `hidden`, so nothing in it takes the focus. The conversation is one of
  them only on Rail or Hover. A pointer that passes over a button does not close a pane someone is
  typing in.
- Every control holds an icon and a word (`ctl` in `src/lib/page/icons.ts`), and the Buttons setting
  picks which of the two shows. The word is the control's name in each mode, so nothing is lost
  with icons alone. An icon alone is for tools and navigation: a foot, a form or a sheet that sends,
  deletes or gives the verdict has the class `say`, and every button in it keeps its word in each
  mode. What is content is not a control: rows, filters, pins and the choices of a setting keep
  their words.
- Text comes in one scale: 11, 12, 13, 14, 16, 19 and 22px, and 11px capitals for a label. The
  drawings keep sizes of their own.
- The index page is another page with the same settings: it takes the start of the review page's
  stylesheet and the same script parts (`src/lib/page/corner.ts`), so a setting has one form.
- The page names an agent only by what it says of itself, its model and its harness
  (`src/lib/agent-line.ts`). A message is marked as not from the document's author only when both
  say something that differs.
- What closes gives the focus back. A pane gives it to where the keyboard opened it from, else to
  its button; a sheet to what opened it, or to the button of the fold-out that now hides that.
- Esc takes one step: a sheet, the meter's legend or a fold-out over the page, then a callout, the new-thread form, the open thread, the
  item's fold, the selection, then a conversation over the reading. A pinned one stays open and gives the focus back.
- A click on an item opens a pinned conversation on a screen wider than 1100px, in both styles; in
  Islands the reading moves aside for it. Anywhere else the conversation would cover the reading, so
  it stays closed.
- Every question and thread with a place in the reading is a mark (`src/lib/page/marks.ts`). One
  list of marks and one measure of where a mark is on screen draw both the line down the right
  edge and the pins in the margin, and both open a mark the same way. An expanded diagram draws
  the pins of its own steps from the same list. Everything that goes to a place in the reading goes
  through one function, `showInPage`. The line and the pins are for
  a pointer: the keys (`n`, `p`, `u`, `j`, `k`), the contents and the conversation reach the same
  questions and threads from the keyboard.
- A selected item has one look everywhere (`SELECTED_CSS` in `src/lib/page/styles.ts`): a 2px ring
  and a light fill. A state is a mark with a word (a dot, a clock, a pencil, a badge), not a stripe
  down the left edge: a stripe is for words the author sets apart, such as a callout or a resolution.
- Undo of a deleted thread holds the deletion back from the save. The server takes no agent's reply
  from a page, so a thread deleted there and put back would lose them.
- A drawing's cut label shows whole in the page's own tip (`data-tip`), not an SVG `<title>`: a
  browser's tooltip can stay up after the pointer has gone.
- The reading and each pane scroll on their own; the window never scrolls.
- The verdict is given once, at the end of a round: **Finish review** opens a sheet that lists what
  is still open and the out-of-date answers, takes the reviewer's text about the whole document, and
  offers Request changes or Approve (disabled until every question is answered). That text is the
  one place for whole-document feedback that goes with the verdict; the conversation about the whole
  document sits under **About the whole document**. The answers file carries `verdict`, `finished`
  and `summary`; the agent's `--new-round` returns it to `reviewing` when it revises; with no
  verdict to clear it changes nothing. A setting that could sit in any state was replaced by this
  one act, so the verdict cannot disagree with the answers.
- The page states the sending rule at the head of the Questions tab: comments, replies and asks go to the
  agent when you send them; drafts and answers go when you finish. A comment is sent as it is added; **Save draft** keeps it
  private until **Send**. A question asked back, or a note beside a chosen option, is sent with its
  own button. A chosen option with no words and a free-text answer are answers: they open no thread
  and go with the verdict, which stamps them `sent`. **Reopen question** shows only on a closed
  question or an answer that was sent or given before a verdict. A sent item carries `sent`, and
  `parley answers --wait` in the agent's session exits with it, so the agent can reply (`--reply`)
  while the review is still going. Each sent comment or ask is a thread: the agent's messages and
  the reviewer's replies sit under it in order, a reply is sent as it is added and wakes the agent
  under the same id, and the page draws the thread as a conversation with a reply field at its foot.
  A click on quoted words in the reading opens their thread. Nothing previews it over the words.
- Every question offers "None of these, or I have a question", which keeps it open until the
  agent replies and the reviewer chooses. Words typed with no option ticked tick it, so they
  reach the agent as a question rather than sitting as a note with no answer.
- One layout at every width: up to 1100px a pane floats over the reading in both styles; up to
  760px it fills the screen, one pane at a time, opened from the contents button and the
  conversation button.
- A flow is drawn in a shape people already read: `code-flow` is a sequence diagram
  (participants, lifelines, numbered messages), `workflow` a top-down flowchart (diamonds for
  decisions, stadiums for start and end, loops on the left). Both are inline SVG from
  `lib/diagram.ts` with no library, every message or item a selectable `data-node`, and each
  carries its mermaid source under a disclosure for pasting into GitHub or a mermaid tool.
- Markdown is a second rendering of the same data, not a second document: `parley render --out
  x.md` writes headings, lists, tables and mermaid fences from the same blocks, so a review
  can be pasted into a PR body or a README and GitHub draws the diagrams. The file opens with
  a short YAML header (`type`, `id`, `title`, `created`) for docs tools that index files by it;
  strip it before pasting. Every block writes its own markdown beside its HTML.
- The status island carries a question progress meter when a document asks questions: one segment
  per question, red, amber or green with a tick, each a jump to the question; the tally beside it
  ("1 of 5 answered") is the answered count in words, and the island's bar shows the same count short
  ("1/5 answered"). A question the agent closed is not in it. Amber is an ask, or an answer given to an earlier
  wording of the question: such an answer is out of date, does not count as answered, and is listed
  in the Finish sheet until the reviewer answers again or presses **Keep answer**. Arrows beside the
  meter and `n`/`p` step through the questions, with shift for open ones only. A question with
  `priority: high` is listed first, after any blocking one, in the meter and the Questions tab,
  labelled "High priority" with a mark, and its meter bar is taller; the tally adds
  "N high priority open", and a contents count shows a `!` while an open high question is under the
  row. A `low` question is labelled quietly and listed last. Priority is not part of the question
  hash: changing it never makes an answer out of date. A `blocking` question sorts above high, is
  labelled "Blocking", has the tallest bar and its own count in the tally. While one has no current
  answer, the Finish sheet names it in a warning with a link; it warns and does not block, since
  Request changes is how the reviewer says "I cannot answer this yet". `parley answers` names the
  blocking questions a verdict was given with: the page stores their ids on the verdict
  (`blocking`), and a new round or a cleared verdict removes them.
- The server is optional: a rendered page works from disk, from a PR, or from any static host,
  with answers kept in the browser and exported as the same JSON.

## How the hosting session learns of a send

The page writes the answers file on every change, but the agent only needs to know when the reviewer
presses **Send**. Three ways were weighed:

| Way | Cost while idle | Needs | Verdict |
|---|---|---|---|
| `parley answers --wait` as a harness background command | none; the harness wakes the session when it exits | a harness that notifies on background-command exit | the default |
| `parley answers --notify "<cmd>"` pushing into the session | none; a process watches the folder | a way to deliver a line into the session (a host such as tmux or Orca, or a harness's native send) | for harnesses that cannot wake on exit |
| the agent polling the answers file | a model turn per tick | nothing | never: tokens for nothing, and misses nothing a watcher would not |

A subagent that services sends was rejected: the reply needs the context of the session that wrote
the document. `--wait` exits on the first send and is re-armed after each reply; `--notify` stays
up. Both are the same watcher. `scripts/harness-live.ts` opens each
installed harness in tmux, in its headless form or the interactive session a person sits in, and
measures the round trip: from the answers file carrying a send to the reply landing in it. Results
of 2026-10-09, kept in `docs/planning/harness-live-<mode>.json`:

| Harness | Headless: wait started / reply after | Interactive: wait started / reply after | Answered by |
|---|---|---|---|
| claude | 5.1s / 4.5s | 6.2s / 4.5s | claude-sonnet-5-5 |
| codex | 12.3s / 3.5s | 9.3s / 8.0s | gpt-6 |
| cursor-agent | 11.3s / 5.5s | 15.8s / 7.0s | composer |
| pi | not run: no provider key on this machine | | |
| opencode | not run: crashes loading a local plugin | | |

"Wait started" is how long the harness took to read the prompt and launch the watcher; "reply
after" is what the reviewer feels. Each harness replied in both modes, so the default in the skill
holds for all three; pi and opencode are environment gaps to close, not recipe failures. gemini
was dropped from the matrix: Google retired the CLI for individuals in favour of Antigravity, an
IDE with no headless form to host a wait.

## Prior art

Surveyed 2026-10-08 and again 2026-12-22. Nothing found that renders agent-authored typed documents
through a fixed template and collects structured answers. Nearest, with the one idea each lends:

- Matt Pocock's skills (<https://github.com/mattpocock/skills>): `improve-codebase-architecture`
  shows an HTML report then grills you; `to-questionnaire` turns an open question into a form.
  Lends: thin skills on one interview primitive.
- Cursor Canvas (<https://cursor.com/changelog/canvas-improvements>): agent-generated panels;
  feedback as annotations and prompt buttons. Lends: fixed-reply choices.
- Plannotator (<https://github.com/backnotprop/plannotator>): a hook serves a page and returns the
  annotations as the hook result. Lends: a blocking variant, not adopted; the answers file won
  because the reviewer and the agent keep editing the same file.
- reviewable-html-workbench (<https://github.com/u-ichi/reviewable-html-workbench>): comment
  threads as JSON the agent replies to. Lends: the answers file shape.
- primestack-labs/plan-review (<https://github.com/primestack-labs/plan-review>): rounds with
  changed-section badges. Lends: rounds, a later addition.

Added 2026-12-22, each close in name and not in job:

- cloudflavor/parley (<https://github.com/cloudflavor/parley>): a terminal review of the code an
  agent wrote. No page, no typed document.
- `parley-cli` on npm (<https://www.npmjs.com/package/parley-cli>): passes messages between
  agents, and a person approves each request and response. Not a document or review format; it
  installs a `parley` command, as does `pi-parley`.
- parley-dev/parley-plugin (<https://github.com/parley-dev/parley-plugin>): a plugin of the same
  name for Claude, ChatGPT and Codex. A different product.
