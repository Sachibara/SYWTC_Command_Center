import test from 'node:test';
import assert from 'node:assert/strict';
import { createSampleStore } from '../src/sample-store.js';

test('hosted sample state persists, rejects duplicate mutations, handles outage and resets without live data', async () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
  };
  let app = createSampleStore(storage);
  const event = {
    action: 'payment-event',
    event_id: 'DEMO-STORE-1',
    invoice_id: 'INV-DEMO-004',
    customer_id: 'DEMO-CUSTOMER-004',
    amount_cents: 49000,
    currency: 'USD',
    event_type: 'payment.succeeded',
  };
  await app.run(event);
  assert.equal((await app.run(event)).duplicate, true);
  await assert.rejects(app.run({ ...event, amount_cents: 1 }), /Conflicting|Invalid/);
  app = createSampleStore(storage);
  let d = await app.run({ action: 'dashboard' });
  assert.equal(d.finance.USD_revenue_cents, 623000);
  assert.equal(d.finance.USD_outstanding_cents, 19900);
  assert.equal(d.finance.USD_failed_attempts, 4);
  assert.ok(d.sources.every((s) => s.status !== 'connected'));
  await assert.rejects(
    app.run({ action: 'knowledge-save', content: 'test text' }),
    /Invalid document/,
  );
  await assert.rejects(app.run({ action: 'retry-alert' }), /unavailable/);
  assert.equal(
    (await app.run({ action: 'ask', question: 'What is the company refund approval limit?' }))
      .grounded,
    false,
  );
  await app.run({ action: 'sample-outage', unavailable: true });
  await assert.rejects(app.run({ action: 'dashboard' }), /outage/);
  await assert.rejects(
    app.run({ action: 'ask', question: 'How should we handle a disputed payment?' }),
    /outage/,
  );
  await app.run({ action: 'sample-reset' });
  d = await app.run({ action: 'dashboard' });
  assert.equal(d.finance.USD_revenue_cents, 574000);
  assert.equal(d.finance.USD_outstanding_cents, 68900);
});
