import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo } from '../demo/server.mjs';
import { answerWithAI, searchKnowledge } from '../base44/functions/command-center/knowledge.js';
import { paymentProjection } from '../base44/functions/command-center/payments.js';

const section = {
  document: 'Sample SOP',
  section: 'Escalation',
  version: 'Test only',
  content: 'Assign failed payment cases to the designated operations owner.',
  questions: 'Who receives failed payment cases?',
  approved: false,
};
test('source approval controls bot access and withdrawal takes effect immediately', () => {
  const demo = createDemo(':memory:');
  try {
    const saved = demo.run({ action: 'knowledge-save', ...section });
    assert.equal(demo.run({ action: 'ask', question: section.questions }).grounded, false);
    demo.run({ action: 'knowledge-approve', id: saved.id, approved: true });
    const answer = demo.run({ action: 'ask', question: section.questions });
    assert.equal(answer.sources[0].excerpt, section.content);
    assert.equal(answer.sources[0].document, 'Sample SOP');
    assert.equal(answer.grounded, true);
    demo.run({ action: 'knowledge-approve', id: saved.id, approved: false });
    assert.equal(demo.run({ action: 'ask', question: section.questions }).grounded, false);
    assert.throws(
      () => demo.run({ action: 'knowledge-save', ...section, content: '' }),
      /Invalid content/,
    );
  } finally {
    demo.close();
  }
});
test('AI cannot supply invented quotations or cite draft source IDs', async () => {
  const sources = [
    { ...section, id: 'approved', approved: true, questions: [] },
    { ...section, id: 'draft', approved: false, questions: [] },
  ];
  const q = 'Which teammate should handle a declined invoice?';
  for (const citation of [
    { id: 'approved', quote: 'Refund everyone immediately.' },
    { id: 'draft', quote: section.content },
  ]) {
    const result = await answerWithAI(q, sources, async () => ({ citations: [citation] }));
    assert.equal(result.grounded, false);
  }
  const result = await answerWithAI(q, sources, async () => ({
    citations: [{ id: 'approved', quote: section.content }],
  }));
  assert.equal(result.status, 'ai_source_answer');
  assert.equal(result.sources[0].excerpt, section.content);
  assert.equal(searchKnowledge('What is our holiday allowance?', sources).status, 'no_answer');
});
const event = (id, type, invoice = 'INV-DEMO-1', currency = 'USD') => ({
  event_id: 'demo-' + id,
  event_type: type,
  invoice_id: invoice,
  customer_id: 'TEST-A',
  amount_cents: 9900,
  currency,
  occurred_at: '2026-11-04T00:00:00.000Z',
});
test('invoice cash totals survive duplicate successes and late failures, with currencies separated', () => {
  const failure = event('f', 'payment.failed'),
    success = event('s', 'payment.succeeded');
  const p = paymentProjection([
    failure,
    failure,
    success,
    event('s2', 'payment.succeeded'),
    event('f2', 'payment.failed'),
    event('p', 'payment.failed', 'INV-DEMO-2', 'PHP'),
  ]);
  assert.equal(p.cases.length, 2);
  assert.equal(p.notifications.length, 3);
  assert.equal(p.totals.find((t) => t.currency === 'USD').revenue_cents, 9900);
  assert.equal(p.totals.find((t) => t.currency === 'USD').recovered_cents, 9900);
  assert.equal(p.totals.find((t) => t.currency === 'USD').outstanding_cents, 0);
  assert.equal(p.totals.find((t) => t.currency === 'PHP').outstanding_cents, 9900);
  assert.throws(() => paymentProjection([failure, { ...failure, amount_cents: 1 }]), /Conflicting/);
  assert.throws(
    () => paymentProjection([failure, { ...success, amount_cents: 1 }]),
    /Invalid invoice/,
  );
});
test('rejected invoice mutation never enters persistent demo history', () => {
  const demo = createDemo(':memory:');
  try {
    demo.run({ action: 'payment-event', ...event('f', 'payment.failed') });
    assert.throws(
      () =>
        demo.run({ action: 'payment-event', ...event('s', 'payment.succeeded'), amount_cents: 10 }),
      /Invalid invoice/,
    );
    assert.equal(demo.run({ action: 'dashboard' }).finance.USD_outstanding_cents, 9900);
    assert.equal(demo.run({ action: 'dashboard' }).cases.length, 1);
  } finally {
    demo.close();
  }
});

test('revised sources are drafts until approved again, with no duplicate record', () => {
  const demo = createDemo(':memory:');
  try {
    const saved = demo.run({ action: 'knowledge-save', ...section, approved: true });
    const revision = {
      ...section,
      content: 'Route these sample cases to the support queue.',
      version: 'v2',
      approved: true,
    };
    demo.run({ action: 'knowledge-update', id: saved.id, ...revision });
    assert.equal(demo.run({ action: 'ask', question: section.questions }).grounded, false);
    const records = demo
      .run({ action: 'knowledge-list' })
      .sections.filter((s) => s.id === saved.id);
    assert.equal(records.length, 1);
    assert.equal(records[0].approved, false);
    assert.equal(records[0].approved_by, '');
    demo.run({ action: 'knowledge-approve', id: saved.id, approved: true });
    const answer = demo.run({ action: 'ask', question: section.questions });
    assert.equal(answer.sources[0].excerpt, revision.content);
    assert.equal(answer.sources[0].version, 'v2');
    assert.throws(
      () => demo.run({ action: 'knowledge-update', id: 'missing', ...revision }),
      /Invalid section ID/,
    );
  } finally {
    demo.close();
  }
});

test('source search handles short topics and question aliases without claiming an answer', () => {
  const sources = [
    { ...section, id: 'approved', approved: true, questions: ['Who handles billing escalations?'] },
  ];
  for (const query of ['billing', 'billing escalations']) {
    const result = searchKnowledge(query, sources);
    assert.equal(result.status, 'related_sections');
    assert.equal(result.grounded, false);
    assert.equal(result.sources[0].id, 'approved');
  }
  assert.equal(searchKnowledge('What is the vacation allowance?', sources).status, 'no_answer');
  assert.throws(() => searchKnowledge('???', sources), /Question must/);
});

test('late failures and repeated success do not manufacture a recovery', () => {
  const rows = [
    { ...event('paid-first', 'payment.succeeded'), occurred_at: '2026-11-04T01:00:00.000Z' },
    { ...event('late-failure', 'payment.failed'), occurred_at: '2026-11-04T02:00:00.000Z' },
    { ...event('success-repeated', 'payment.succeeded'), occurred_at: '2026-11-04T03:00:00.000Z' },
  ];
  const p = paymentProjection(rows);
  assert.equal(p.cases[0].status, 'paid');
  assert.equal(p.totals[0].recovered_cents, 0);
  assert.equal(p.totals[0].outstanding_cents, 0);
  assert.equal(p.totals[0].revenue_cents, 9900);
  assert.equal(p.notifications.length, 0);
  const chronological = paymentProjection(
    [{ ...rows[1], occurred_at: '2026-11-04T00:00:00.000Z' }, rows[0], rows[2]].reverse(),
  );
  assert.equal(chronological.cases[0].status, 'recovered');
  assert.equal(chronological.totals[0].recovered_cents, 9900);
});

test('payment metric display distinguishes currency amounts from counts', async () => {
  const { displayMetric } = await import('../src/payment-display.js');
  assert.deepEqual(displayMetric('USD_revenue_cents', 9900), {
    label: 'USD gross collections',
    value: 'USD 99.00',
  });
  assert.equal(displayMetric('PHP_outstanding_cents', 120050).value, 'PHP 1,200.50');
  assert.equal(displayMetric('USD_failed_attempts', 2).value, '2');
  assert.equal(
    displayMetric('UNSPECIFIED_revenue_cents', 9900).value,
    '9900 minor units (currency unspecified)',
  );
});

test('provisional USD reconciliation keeps recovery and disputes separate from collections', () => {
  const entries = [
    {...event('assume-f1','payment.failed','INV-DEMO-A'),amount_cents:10000,occurred_at:'2026-11-04T01:00:00Z'},
    {...event('assume-f2','payment.failed','INV-DEMO-A'),amount_cents:10000,occurred_at:'2026-11-04T02:00:00Z'},
  ];
  let p = paymentProjection([...entries,entries[1]]);
  assert.equal(p.totals[0].failed_attempts, 2);
  assert.equal(p.cases.length, 1);
  assert.equal(p.totals[0].outstanding_cents, 10000);
  entries.push({...event('assume-recovery','payment.succeeded','INV-DEMO-A'),amount_cents:10000,occurred_at:'2026-11-04T03:00:00Z'});
  entries.push({...event('assume-paid','payment.succeeded','INV-DEMO-B'),amount_cents:5000,occurred_at:'2026-11-04T04:00:00Z'});
  entries.push({...event('assume-dispute','payment.disputed','INV-DEMO-A'),amount_cents:10000,occurred_at:'2026-11-04T05:00:00Z'});
  p = paymentProjection(entries);
  assert.equal(p.totals[0].revenue_cents, 15000);
  assert.equal(p.totals[0].recovered_cents, 10000);
  assert.equal(p.totals[0].disputed_cents, 10000);
  assert.equal(p.totals[0].outstanding_cents, 0);
});
