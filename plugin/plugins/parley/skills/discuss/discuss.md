---
description: |
  Discuss a design or architecture question on a parley page: the problem, the options with their
  tradeoffs, your recommendation, and the decisions the reviewer makes. Use it when a person must
  choose between approaches before you build.
allowed-tools:
  - Bash
  - Read
  - Write
name: discuss
---

# /[[discuss]]

Put a design question in front of a person as one parley page and come away with their decision.
You do the research and recommend; the reviewer decides.

Read /[[plugins/parley/skills/parley/parley]] first. It has the loop and says where `parley.mjs` is. This skill says what goes on
the page.

## Input

The argument is the question, such as "how should we cache order lookups?". Before you write, read
the code and docs the question touches until you can say how it works today and what each option
would change. Name the files you read in the document.

## The document

Write `docs/parley/discuss-<short name>.json`. The document `id` is the file name without `.json`.
Set its `author` to your model id and harness.
`examples/numbers/checkout-perf-review.json` in the parley skill folder is a close whole example.

1. A `prose` block: the problem, why it matters now, and the constraints that bound the answer.
2. How it works today, with the blocks that show it best: `code` for an excerpt, `schema` for data,
   `workflow` or `trace` for a flow. `node parley.mjs blocks` lists them.
3. The options: two to four real ones. Each is an option of one `single` question, and its
   `detail` says what it costs and what it breaks. Do not pad the list with options you would
   never pick. Set `recommended` to the one you suggest and say why in its `detail`.
4. A `tradeoffs` block that scores those options against the criteria that matter here. Its
   `question` field names the question; give that question no `about`.
5. One more question for each other decision the reviewer must make, and one `text` question for
   what you might have missed.

Keep it short. A document that one long `prose` block explains well is fine too; add blocks only
where they show something prose cannot.

## After the review

Follow the loop in /[[plugins/parley/skills/parley/parley]] until the reviewer gives a verdict. Then state the decision back in
one paragraph and ask whether to record it or start the work. Do not start building until they say
so.
