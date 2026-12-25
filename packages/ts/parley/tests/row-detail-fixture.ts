/** A `fields`-layout table for the row detail tests and shots. */
/** A record in the `fields` layout: one row with details, a note and a link, one with none. */
export const FIELDS = {
  id: 'fields',
  title: 'Package record',
  created: '2026-10-23',
  blocks: [
    {
      id: 'pkg',
      type: 'table',
      layout: 'fields',
      columns: [
        { id: 'name', title: 'Package' },
        { id: 'ver', title: 'Version', kind: 'version' },
      ],
      rows: [
        {
          id: 'f1',
          cells: { name: 'vitest', ver: { value: '3.2.0', note: 'Major bump.' } },
          detail: 'The `vi.fn` types changed.',
          href: 'https://example.test/vitest',
        },
        { id: 'f2', cells: { name: 'tsx', ver: '4.19.0' } },
      ],
    },
  ],
}
