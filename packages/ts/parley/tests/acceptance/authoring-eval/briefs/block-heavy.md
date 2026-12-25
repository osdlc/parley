# Brief: block-heavy

Write a parley document with the id `orders-status-column`. Its file name is
`orders-status-column.json`; the prompt says where to save it.

You are asking a reviewer to approve a change to an `orders` table. Use the blocks that fit: at
least a schema, the steps of the migration, a grid of which services read or write the new column,
and two questions. Write it for a reviewer who knows the system but has not seen this change.

Facts you may use:

- Table `orders` today: `id bigint primary key`, `customer_id bigint not null`,
  `total_cents integer not null`, `created_at timestamptz not null`, `shipped_at timestamptz` (null
  until shipped).
- The change adds `fulfillment_status text not null default 'pending'`, with a check that it is one
  of `pending`, `packed`, `shipped`, `cancelled`, and an index on
  `(fulfillment_status, created_at)`.
- Migration steps: add the column with the default; backfill `shipped` where `shipped_at` is not
  null, in batches of 10,000 rows; add the check constraint as `NOT VALID`, then validate it; build
  the index concurrently; switch readers to the new column; stop writing `shipped_at` from the
  checkout service after two weeks.
- Services: `checkout` writes the column; `warehouse` reads and writes it; `reporting` reads it;
  `email` reads it only to pick a template; `billing` does not touch it.
- The table holds 48 million rows. The backfill takes about 40 minutes at 10,000 rows a batch.
- Open decisions: (1) a Postgres enum or a text column with a check; the team leans to text with a
  check, because adding a value to an enum needs a migration the team has had trouble with. (2)
  whether to drop `shipped_at` in this change or in a later one.
