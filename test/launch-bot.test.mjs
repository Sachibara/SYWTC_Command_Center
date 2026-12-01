import test from 'node:test';
import assert from 'node:assert/strict';
import { launchMetrics, validateLaunch } from '../base44/functions/command-center/launches.js';
import { answerWithAI } from '../base44/functions/command-center/knowledge.js';

test('launch funnel, financial metrics and zero denominators', () => {
  const row = validateLaunch({
    name: 'Example',
    owner: 'Testing',
    start: '2026-01-01',
    end: '2026-01-10',
    phase: 'Closed',
    leads: 200,
    registrations: 80,
    attendees: 40,
    buyers: 8,
    units: 10,
    price: 2000,
    refunds: 2000,
    cost: 6000,
    goal: 30000,
  });
  assert.deepEqual(launchMetrics(row), {
    gross: 20000,
    net: 18000,
    profit: 12000,
    registrationRate: 0.4,
    attendanceRate: 0.5,
    conversion: 0.2,
    roi: 2,
    goalProgress: 0.6,
  });
  assert.equal(launchMetrics({ ...row, attendees: 0 }).conversion, null);
  assert.throws(() => validateLaunch({ ...row, end: '2026-02-30' }));
});
test('paraphrases require evidence and verification; on rejection the cited text remains', async () => {
  const quote = 'Forward the invoice to the designated reviewer.';
  const source = {
    id: '1',
    document: 'Example',
    section: 'Invoices',
    version: '1',
    content: quote,
    approved: true,
  };
  for (const supported of [true, false]) {
    let count = 0;
    const result = await answerWithAI('Who reviews invoices?', [source], async () =>
      ++count === 1
        ? { answer: 'Send it to the designated reviewer.', citations: [{ id: '1', quote }] }
        : { supported },
    );
    assert.equal(result.answer, supported ? 'Send it to the designated reviewer.' : quote);
    assert.equal(result.sources[0].id, '1');
  }
});
