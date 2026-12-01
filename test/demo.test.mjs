import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemo } from '../demo/server.mjs';

test('persistent trial covers failure, retry, recovery, dispute and refresh', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sywtc-')),
    path = join(dir, 'trial.sqlite');
  let db = createDemo(path);
  const event = {
    action: 'payment-event',
    event_type: 'payment.failed',
    event_id: 'demo-1',
    invoice_id: 'INV-DEMO-1',
    customer_id: 'test-person',
    amount_cents: 9900,
  };
  const dashboard = () => db.run({ action: 'dashboard' });
  try {
    db.run(event);
    assert.equal(db.run(event).duplicate, true);
    assert.throws(() => db.run({ ...event, amount_cents: 1 }), /different payment/);
    assert.equal(dashboard().cases.length, 1);
    assert.equal(dashboard().notifications.length, 1);
    assert.equal(dashboard().finance.UNSPECIFIED_outstanding_cents, 9900);
    db.close();
    db = createDemo(path);
    db.run({ ...event, event_id: 'demo-2', event_type: 'payment.succeeded' });
    assert.equal(dashboard().cases[0].status, 'recovered');
    assert.equal(dashboard().finance.UNSPECIFIED_outstanding_cents, 0);
    assert.equal(dashboard().finance.UNSPECIFIED_recovered_cents, 9900);
    db.run({ ...event, event_id: 'demo-3', event_type: 'payment.disputed' });
    assert.equal(dashboard().finance.UNSPECIFIED_disputes, 1);
    assert.equal(dashboard().finance.UNSPECIFIED_failed_attempts, 1);
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});
test('trial brief lookup cites its section and declines unknown procedures', () => {
  const db = createDemo(':memory:');
  try {
    const ask = (question) => db.run({ action: 'ask', question });
    assert.equal(
      ask('What is a failed payment?').sources[0].section,
      'What we mean by the numbers',
    );
    assert.equal(ask('What is the refund approval limit?').grounded, false);
    assert.equal(db.run({ action: 'asana-refresh' }).status, 'not_configured');
  } finally {
    db.close();
  }
});
