/** A sample extension block: one value drawn against a maximum. */
export default ({ defineBlock, escapeHtml }) =>
  defineBlock({
    type: 'gauge',
    category: 'data',
    tags: ['numbers', 'status'],
    summary: 'One value drawn against a maximum, as a bar.',
    example: { id: 'cpu', type: 'gauge', label: 'CPU', value: 40, max: 100 },
    shape: { label: 'string', value: 'number', 'max?': 'number' },
    notes: {
      about: 'One measured value drawn against a maximum.',
      fields: {
        label: 'What is measured.',
        value: 'The measured value.',
        max: 'The top of the scale. Default 100.',
      },
    },
    check: (b, at) => (b.value > (b.max ?? 100) ? [`${at}: \`value\` is above \`max\``] : []),
    render: (b) => ({
      left: `<div class="gauge" data-node="${escapeHtml(b.id)}"><span>${escapeHtml(b.label)}</span><meter value="${escapeHtml(String(b.value))}" max="${escapeHtml(String(b.max ?? 100))}">${escapeHtml(String(b.value))}</meter></div>`,
      sections: [{ id: b.id, title: b.title ?? b.label, html: '' }],
    }),
    markdown: (b) => `${b.label}: ${b.value} of ${b.max ?? 100}`,
    css: '.gauge{display:flex;gap:.5rem;align-items:center}',
  })
