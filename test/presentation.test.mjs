import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo } from '../demo/server.mjs';
import { seedPresentation } from '../demo/presentation.js';

test('presentation fixtures reconcile and support interactive recovery without live services', () => {
  const app = createDemo(':memory:', { presentation: true });
  const plain = createDemo(':memory:');
  try {
    seedPresentation(app);
    let d = app.run({ action: 'dashboard' });
    assert.equal(d.presentation, true);
    assert.equal(d.finance.USD_revenue_cents, 574000);
    assert.equal(d.finance.USD_recovered_cents, 99000);
    assert.equal(d.finance.USD_outstanding_cents, 68900);
    assert.equal(d.finance.USD_disputed_cents, 75000);
    assert.equal(d.finance.USD_failed_attempts, 4);
    assert.equal(d.cases.length, 4);
    assert.ok(
      d.sources
        .filter((s) => s.source !== 'Local trial database')
        .every((s) => s.status === 'not_configured'),
    );
    assert.equal(plain.run({ action: 'dashboard' }).presentation, undefined);
    assert.equal(plain.run({ action: 'dashboard' }).cases.length, 0);
    for (const question of [
      'What should I do after a failed payment?',
      'How should we handle a disputed payment?',
      'How do I escalate a support request?',
      'What should a new team member do first?',
    ]) {
      const answer = app.run({ action: 'ask', question });
      assert.equal(answer.grounded, true);
      assert.equal(answer.sources[0].document, 'FICTIONAL DEMO PLAYBOOK');
    }
    const recovery = {
      action: 'payment-event',
      event_id: 'DEMO-PRESENT-RECOVERY',
      invoice_id: 'INV-DEMO-004',
      customer_id: 'DEMO-CUSTOMER-004',
      amount_cents: 49000,
      currency: 'USD',
      event_type: 'payment.succeeded',
    };
    app.run(recovery);
    assert.equal(app.run(recovery).duplicate, true);
    d = app.run({ action: 'dashboard' });
    assert.equal(d.finance.USD_revenue_cents, 623000);
    assert.equal(d.finance.USD_recovered_cents, 148000);
    assert.equal(d.finance.USD_outstanding_cents, 19900);
    assert.equal(d.cases.find((c) => c.invoice_id === 'INV-DEMO-004').status, 'recovered');
  } finally {
    app.close();
    plain.close();
  }
});
