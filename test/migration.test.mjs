import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PLATFORMS,
  source,
  makeDashboard,
  validatePaymentEvent,
  validWebhookUrl,
} from '../base44/functions/command-center/logic.js';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('exactly five supported services only', () => {
  assert.deepEqual(PLATFORMS, ['ghl', 'asana', 'zapier', 'kartra', 'base44']);
  assert.equal(new Set(PLATFORMS).size, 5);
  assert.throws(() => source('slack', 'connected'));
});
test('reference dashboard regions, field bindings and navigation are present', () => {
  for (const id of [
    'sections',
    'metrics',
    'question',
    'reply',
    'eid',
    'invoice',
    'customer',
    'amount',
    'etype',
    'eventReply',
    'cases',
    'notes',
    'sources',
    'timestamp',
    'error',
  ]) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const text of [
    'Company sections',
    'Revenue &amp; payment monitoring',
    'SOP Answers Bot',
    'Simulate payment event',
    'Payment cases',
    'Team notifications &amp; audit log',
    'Source connections &amp; freshness',
  ])
    assert.ok(html.includes(text));
  for (const id of [
    'overview',
    'company',
    'revenue',
    'launches',
    'library',
    'lab',
    'payments',
    'activity',
    'connections',
  ]) {
    assert.ok(html.includes('href="#' + id + '"') && html.includes('id="' + id + '"'));
  }
  assert.ok(html.includes('/src/dashboard.css'));
  assert.match(html, /<script type="module" src="\/src\/main\.js"><\/script>/);
  assert.doesNotMatch(html, /window\.prompt\(/);
});
test('dashboard remains truthful with absent credentials', () => {
  const stats = {};
  const d = makeDashboard(stats);
  assert.equal(d.finance, null);
  assert.equal(d.sources.length, 5);
  assert.equal(d.sections.revenue.includes('NOT CONNECTED'), true);
  assert.equal(d.cases.length, 0);
  assert.equal(d.notifications.length, 0);
  assert.equal(
    d.sources.every((s) => s.status === 'not_configured'),
    true,
  );
});
test('Asana metrics appear only after an actual connected response', () => {
  const stats = { asana: source('asana', 'connected') };
  const d = makeDashboard(stats, { asana: { total: 5, completed: 2, open: 3 } });
  assert.match(d.sections.projects, /5 total; 3 open; 2 completed/);
});
test('payment simulation validates synthetic IDs and never accepts real IDs', () => {
  const valid = {
    event_id: 'demo-123',
    event_type: 'payment.failed',
    invoice_id: 'INV-DEMO-99',
    customer_id: 'TEST-CUSTOMER',
    amount_cents: 9900,
  };
  assert.deepEqual(validatePaymentEvent(valid), valid);
  assert.throws(() => validatePaymentEvent({ ...valid, event_id: 'production-123' }));
  assert.throws(() => validatePaymentEvent({ ...valid, event_id: 'customer-123-demo' }));
  assert.throws(() => validatePaymentEvent({ ...valid, customer_id: 'real-customer' }));
  assert.throws(() => validatePaymentEvent({ ...valid, amount_cents: 1.5 }));
  assert.throws(() => validatePaymentEvent({ ...valid, amount_cents: -1 }));
  assert.throws(() => validatePaymentEvent({ ...valid, event_type: 'payment.refund' }));
});
test('Zapier only accepts its HTTPS Catch Hook format', () => {
  const hook = 'https://hooks.zapier.com/hooks/catch/12345/example/';
  assert.ok(validWebhookUrl(hook));
  for (const url of [
    hook.replace('https', 'http'),
    hook.replace('.com', '.com.example'),
    hook + '?token=x',
    hook.replace('/catch/', '/other/'),
  ])
    assert.equal(validWebhookUrl(url), false);
});
test('no Python API endpoints, direct credentials or example secrets in client', () => {
  const frontend = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(frontend.includes("base44.functions.invoke('command-center'"));
  assert.doesNotMatch(
    frontend,
    /ASANA_TOKEN|KARTRA_API_KEY|ZAPIER_CATCH_HOOK_URL|GHL_TOKEN/,
  );
  assert.doesNotMatch(frontend, /\/api\/payment-event|\/api\/asana-refresh|SYWTC_ADMIN_KEY/);
});

test('test entities deny direct client-side CRUD via Base44 RLS', () => {
  for (const name of ['PaymentEvent', 'PaymentCase', 'NotificationLog', 'SOPSection']) {
    const schema = JSON.parse(
      readFileSync(new URL('../base44/entities/' + name + '.jsonc', import.meta.url), 'utf8'),
    );
    assert.deepEqual(schema.rls, { create: false, read: false, update: false, delete: false });
  }
});
