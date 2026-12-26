---
description: |
  Write a work plan as a parley page: the goal, the phases and tasks, the risks and the questions
  that block a start. The reviewer approves it, sends it back or reorders it before you start. Use
  it before a piece of work big enough that a wrong order costs time.
allowed-tools:
  - Bash
  - Read
  - Write
name: plan
---

# /[[plan]]

Write a plan and get a person to approve it before the work starts. The reviewer can comment on
any phase or task, answer the open questions and approve the plan or send it back.

Read /[[plugins/parley/skills/parley/parley]] first. It has the loop and says where `parley.mjs` is. This skill says what goes on
the page.

## Input

The argument is the work, such as "move the orders API to the new auth client", or a path to a task
or issue that describes it. Read the code the work touches until you can name the files each task
changes and the order that keeps the build working.

## The document

Write `docs/parley/plan-<short name>.json`. The document `id` is the file name without `.json`.
Set its `author` to your model id and harness.
`examples/routing/model-routing.json` in the parley skill folder has a whole `plan` block.

1. A `prose` block: the goal, what done looks like, and what is out of scope.
2. A `plan` block: phases in order. A phase holds workstreams and a workstream holds tasks; a
   phase with one line of work has one workstream. A phase's `gate` is what must be true before
   it starts, such as tests passing or a person's sign-off. Name the files or areas each task
   changes; a file that exists gets a `source`. `node parley.mjs block plan --field phases` lists
   the fields.
3. A `table` or `prose` block of the risks, each with what you would do about it.
4. A `question` block with one question per open decision. Set `priority: blocking` on those the
   first phase cannot start without. Recommend an answer where you have a view.

The page's verdict is the approval: "Approve" or "Request changes". Do not add a question for it.

## After the review

Follow the loop in /[[plugins/parley/skills/parley/parley]] until the reviewer gives a verdict. On "Request changes", revise the
plan from their comments and start a new round. Start the work only on "Approve", then in the
plan's order and with the changes their comments asked for.
