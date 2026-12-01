import { FINANCIAL_ASSUMPTIONS } from './financial-assumptions.js';

export const PLATFORMS = Object.freeze(['ghl', 'asana', 'zapier', 'kartra', 'base44']);
export const EMPTY_SECTIONS = Object.freeze({
  revenue: 'NOT CONNECTED — approved Kartra finance aggregates required',
  members: 'NOT CONNECTED — paying-member definition and source required',
  coaching: 'NOT CONNECTED — authorized coaching metrics required',
  events: 'NOT CONNECTED — authorized event data required',
  support: 'NOT CONNECTED — authorized support feed required',
  projects: 'NOT CONNECTED — Asana project access required',
});
export function source(name, status, details = '') {
  if (!PLATFORMS.includes(name)) throw new Error('Unsupported integration');
  return {
    source: name,
    status,
    last_success: status === 'connected' ? new Date().toISOString() : null,
    last_attempt: ['connected', 'error'].includes(status) ? new Date().toISOString() : null,
    error: status === 'error' ? details : '',
    details,
  };
}
export function validWebhookUrl(raw) {
  return (
    typeof raw === 'string' &&
    /^https:\/\/hooks\.zapier\.com\/hooks\/catch\/[0-9]+\/[A-Za-z0-9_-]+\/?$/.test(raw)
  );
}

const DEMO = /^(?:INV-)?(?:DEMO|TEST)(?:[-_]|$)/i;
export function validatePaymentEvent(input) {
  if (!input || typeof input !== 'object') throw new Error('Invalid event');
  const keys = ['event_id', 'invoice_id', 'customer_id'];
  const out = {};
  for (const k of keys) {
    const v = input[k];
    if (typeof v !== 'string' || v.length < 1 || v.length > 120 || !DEMO.test(v)) {
      throw new Error(k + ' must be a synthetic DEMO/TEST identifier (1–120 characters)');
    }
    out[k] = v;
  }
  if (!['payment.failed', 'payment.succeeded', 'payment.disputed'].includes(input.event_type)) {
    throw new Error('Unsupported event_type');
  }
  const value = input.amount_cents;
  if (!Number.isSafeInteger(value) || value < 0 || value > 100000000) {
    throw new Error('amount_cents must be a non-negative safe integer within demo limits');
  }
  if (input.currency !== undefined) {
    if (!['USD', 'PHP', 'GBP', 'EUR', 'SAR', 'AED', 'UNSPECIFIED'].includes(input.currency))
      throw new Error('Invalid currency');
    out.currency = input.currency;
  }
  return { ...out, amount_cents: value, event_type: input.event_type };
}
export function makeDashboard(statuses, data = {}) {
  const sections = { ...EMPTY_SECTIONS };
  if (statuses.asana?.status === 'connected') {
    const m = data.asana || {};
    sections.projects =
      'Asana tasks: ' +
      m.total +
      ' total; ' +
      m.open +
      ' open; ' +
      m.completed +
      ' completed (first 100)';
  }
  if (statuses.ghl?.status === 'connected') {
    sections.support = 'GHL location verified; support-specific metrics not yet mapped';
  }
  return {
    time: new Date().toISOString(),
    finance: null,
    financial_assumptions: FINANCIAL_ASSUMPTIONS,
    finance_error: null,
    cases: data.cases || [],
    notifications: data.notifications || [],
    sources: PLATFORMS.map(
      (name) => statuses[name] || source(name, 'not_configured', 'No verified connection'),
    ),
    sections,
  };
}
