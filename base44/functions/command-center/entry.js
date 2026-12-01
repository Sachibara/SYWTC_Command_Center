import { validateLaunch } from './launches.js';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.20';
import { secrets } from 'base44:runtime';
import { makeDashboard, source, validWebhookUrl, validatePaymentEvent } from './logic.js';

import { searchKnowledge, validateSection, answerWithAI } from './knowledge.js';
import { paymentProjection, paymentFinance } from './payments.js';

async function listAll(entity) {
  const rows = [];
  for (let skip = 0; skip < 10000; skip += 100) {
    const page = await entity.list('created_date', 100, skip);
    if (!Array.isArray(page)) throw new Error('Storage returned an invalid response');
    rows.push(...page);
    if (page.length < 100) return rows;
  }
  throw new Error('Data exceeds the trial reporting limit; totals unavailable');
}
const secret = (name) => {
  try {
    return String(secrets.get(name) || '').trim();
  } catch {
    return '';
  }
};
const present = (...names) => names.every((name) => Boolean(secret(name)));
const safeStatus = (name, err) =>
  source(name, 'error', 'Service request failed; verify credentials, permissions and service logs');
const timed = (url, options = {}) =>
  fetch(url, { ...options, signal: AbortSignal.timeout(12000), redirect: 'error' });

async function asanaRefresh() {
  if (!present('ASANA_TOKEN', 'ASANA_PROJECT_GID'))
    return {
      status: source('asana', 'not_configured', 'ASANA_TOKEN and ASANA_PROJECT_GID required'),
    };
  const project = encodeURIComponent(secret('ASANA_PROJECT_GID'));
  try {
    const response = await timed(
      'https://app.asana.com/api/1.0/projects/' +
        project +
        '/tasks?limit=100&opt_fields=name,completed,due_on',
      { headers: { Authorization: 'Bearer ' + secret('ASANA_TOKEN'), Accept: 'application/json' } },
    );
    if (!response.ok) throw new Error('Asana HTTP ' + response.status);
    const payload = await response.json();
    if (!Array.isArray(payload.data)) throw new Error('Unexpected Asana response');
    const tasks = payload.data;
    return {
      status: source('asana', 'connected', 'Read-only project task summary; first 100 tasks'),
      metrics: {
        total: tasks.length,
        completed: tasks.filter((t) => t.completed === true).length,
        open: tasks.filter((t) => t.completed !== true).length,
      },
    };
  } catch {
    return { status: safeStatus('asana') };
  }
}

async function ghlStatus() {
  if (!present('GHL_TOKEN', 'GHL_LOCATION_ID'))
    return source('ghl', 'not_configured', 'GHL_TOKEN and GHL_LOCATION_ID required');
  try {
    const response = await timed(
      'https://services.leadconnectorhq.com/locations/' +
        encodeURIComponent(secret('GHL_LOCATION_ID')),
      {
        headers: {
          Authorization: 'Bearer ' + secret('GHL_TOKEN'),
          Version: '2021-07-28',
          Accept: 'application/json',
        },
      },
    );
    if (!response.ok) throw new Error('HighLevel HTTP ' + response.status);
    const json = await response.json();
    if (!json.location?.id) throw new Error('Unverified response');
    return source(
      'ghl',
      'connected',
      'Read-only GHL location verified; members and support KPIs still require mapping',
    );
  } catch {
    return safeStatus('ghl');
  }
}

async function kartraStatus() {
  if (!present('KARTRA_APP_ID', 'KARTRA_API_KEY', 'KARTRA_API_PASSWORD'))
    return source(
      'kartra',
      'not_configured',
      'KARTRA_APP_ID, KARTRA_API_KEY, KARTRA_API_PASSWORD required',
    );
  if (!secret('KARTRA_VERIFY_TRANSACTION_ID'))
    return source(
      'kartra',
      'configured_unverified',
      'Set KARTRA_VERIFY_TRANSACTION_ID for a read-only verification; no revenue aggregation',
    );
  const id = secret('KARTRA_VERIFY_TRANSACTION_ID');
  if (!/^\d{1,16}$/.test(id))
    return source('kartra', 'invalid_configuration', 'Verification transaction ID must be numeric');
  const form = new URLSearchParams();
  form.set('app_id', secret('KARTRA_APP_ID'));
  form.set('api_key', secret('KARTRA_API_KEY'));
  form.set('api_password', secret('KARTRA_API_PASSWORD'));
  form.set('actions[0][cmd]', 'get_transaction_details');
  form.set('actions[0][transaction_id]', id);
  try {
    const response = await timed('https://app.kartra.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!response.ok) throw new Error('Kartra HTTP ' + response.status);
    const json = await response.json();
    if (json.status !== 'Success') throw new Error('Kartra did not report Success');
    return source(
      'kartra',
      'connected',
      'Read-only transaction verified; revenue and membership aggregates remain unavailable',
    );
  } catch {
    return safeStatus('kartra');
  }
}

function zapierStatus() {
  const url = secret('ZAPIER_CATCH_HOOK_URL');
  if (!url) return source('zapier', 'not_configured', 'Catch Hook URL required');
  if (!validWebhookUrl(url))
    return source('zapier', 'invalid_configuration', 'Invalid Zapier Catch Hook URL');
  return source(
    'zapier',
    'configured_unverified',
    'See individual alert receipts for delivery attempts',
  );
}
async function readDemoData(base44) {
  if (secret('SYWTC_ALLOW_DEMO_EVENTS') !== '1') return { cases: [], notifications: [] };
  const [events, logs] = await Promise.all([
    listAll(base44.asServiceRole.entities.PaymentEvent),
    listAll(base44.asServiceRole.entities.NotificationLog),
  ]);
  const projection = paymentProjection(events);
  const receipts = new Map();
  for (const log of logs) {
    if (log.event_id && receipts.get(log.event_id)?.delivery !== 'hook_accepted')
      receipts.set(log.event_id, log);
  }
  return {
    cases: projection.cases,
    finance: paymentFinance(projection),
    last_event_at: projection.last_event_at,
    notifications: projection.notifications.map((n) => {
      const log = receipts.get(n.event_id);
      return {
        ...n,
        channel: log?.channel || 'Internal team inbox',
        delivery: log?.delivery || 'pending',
        attempts: log?.attempts || 0,
        last_attempt_at: log?.last_attempt_at || '',
        details: log?.details || 'No external alert receipt recorded',
      };
    }),
  };
}
async function dashboard(base44) {
  const [asana, ghl, kartra, data] = await Promise.all([
    asanaRefresh(),
    ghlStatus(),
    kartraStatus(),
    readDemoData(base44),
  ]);
  const statuses = {
    asana: asana.status,
    ghl,
    kartra,
    zapier: zapierStatus(),
    base44: source('base44', 'connected', 'Authenticated private Base44 application'),
  };
  const result = makeDashboard(statuses, { asana: asana.metrics, ...data });
  if (data.finance) {
    result.finance = data.finance;
    result.sections.revenue =
      'Sample payment event ledger — all stored history, grouped by currency. Latest event: ' +
      (data.last_event_at || 'none');
  }
  return result;
}
function canManage(user) {
  return (
    user.role === 'admin' ||
    secret('SYWTC_KNOWLEDGE_ADMIN_EMAILS')
      .toLowerCase()
      .split(',')
      .map((s) => s.trim())
      .includes(user.email.toLowerCase())
  );
}
async function knowledge(base44) {
  const stored = await listAll(base44.asServiceRole.entities.SOPSection);
  const legacy = JSON.parse(secret('SYWTC_APPROVED_SOP_SECTIONS') || '[]');
  if (!Array.isArray(legacy)) throw new Error('Approved SOP configuration is invalid');
  return [
    ...stored,
    ...legacy.map((s, index) => ({
      ...s,
      id: 'configured-' + index,
      content: s.answer,
      approved: true,
      version: 'Configured source',
    })),
  ];
}
async function manageKnowledge(base44, body, user) {
  const entity = base44.asServiceRole.entities.SOPSection;
  if (body.action === 'knowledge-list') {
    const sections = await knowledge(base44);
    return {
      gaps:
        canManage(user) && base44.asServiceRole.entities.SOPGap
          ? await base44.asServiceRole.entities.SOPGap.list('-created_date', 100)
          : [],
      can_manage: canManage(user),
      sections: canManage(user) ? sections : sections.filter((s) => s.approved),
    };
  }
  if (!canManage(user)) return { error: 'Administrator access required', forbidden: true };
  if (body.action === 'knowledge-save') {
    const data = validateSection(body);
    return entity.create({
      ...data,
      approved_by: data.approved ? user.email : '',
      updated_at: new Date().toISOString(),
    });
  }
  if (typeof body.id !== 'string' || body.id.startsWith('configured-'))
    throw new Error('Invalid section ID');
  if (body.action === 'knowledge-delete') {
    await entity.delete(body.id);
    return { deleted: true };
  }
  if (body.action === 'knowledge-update') {
    const data = validateSection(body);
    const existing = await entity.filter({ id: body.id });
    if (!existing.length) throw new Error('Invalid section ID');
    return entity.update(body.id, {
      ...data,
      approved: false,
      approved_by: '',
      updated_at: new Date().toISOString(),
    });
  }
  return entity.update(body.id, {
    approved: body.approved === true,
    approved_by: body.approved ? user.email : '',
    updated_at: new Date().toISOString(),
  });
}
async function ask(base44, question) {
  const sections = await knowledge(base44);
  const answer =
    secret('SYWTC_ENABLE_AI_ANSWERS') === '1'
      ? await answerWithAI(question, sections, (params) =>
          base44.integrations.Core.InvokeLLM(params),
        )
      : searchKnowledge(question, sections);
  if (!answer.grounded) {
    try {
      await base44.asServiceRole.entities.SOPGap.create({
        question,
        status: 'not_found',
        logged_at: new Date().toISOString(),
      });
      answer.logged = true;
    } catch {
      answer.logged = false;
    }
  }
  return answer;
}
async function notifyZapier(event, status) {
  const current = zapierStatus();
  if (
    secret('SYWTC_ALLOW_ZAPIER_TEST_EVENTS') !== '1' ||
    current.status !== 'configured_unverified'
  )
    return {
      channel: 'internal log',
      delivery: 'not_sent',
      details: 'External test alerts disabled or Zapier not configured',
    };
  try {
    const res = await timed(secret('ZAPIER_CATCH_HOOK_URL'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'sywtc.demo.payment',
        mode: 'test',
        invoice_id: event.invoice_id,
        event_id: event.event_id,
        customer_id: event.customer_id,
        amount_cents: event.amount_cents,
        currency: event.currency || 'UNSPECIFIED',
        status,
        occurred_at: event.occurred_at,
        idempotency_key: event.event_id,
      }),
    });
    if (!res.ok) throw new Error('Hook rejected event');
    return {
      channel: 'zapier',
      delivery: 'hook_accepted',
      details: 'Zapier accepted the webhook; destination delivery is not verified',
    };
  } catch {
    return {
      channel: 'zapier',
      delivery: 'unconfirmed',
      details: 'No confirmed webhook receipt; inspect Zap History before retrying',
    };
  }
}
async function deliverAlert(base44, event, notice, retry = false) {
  const logs = base44.asServiceRole.entities.NotificationLog;
  const existing = await logs.filter({ event_id: event.event_id }, 'created_date', 100);
  let log = existing.find((x) => x.delivery === 'hook_accepted') || existing[0];
  if (log && !retry) return log;
  if (log?.delivery === 'hook_accepted') return log;
  if (!log) log = await logs.create({ ...notice, channel: 'internal log', delivery: 'pending' });
  const enabled =
    secret('SYWTC_ALLOW_ZAPIER_TEST_EVENTS') === '1' &&
    zapierStatus().status === 'configured_unverified';
  const attempt = enabled
    ? {
        attempts: (log.attempts || 0) + 1,
        last_attempt_at: new Date().toISOString(),
        delivery: 'pending',
      }
    : { attempts: log.attempts || 0 };
  await logs.update(log.id, attempt);
  const receipt = await notifyZapier(event, notice.status);
  await logs.update(log.id, receipt);
  return { ...log, ...attempt, ...receipt };
}
async function paymentEvent(base44, input) {
  const e = validatePaymentEvent(input);
  if (secret('SYWTC_ALLOW_DEMO_EVENTS') !== '1')
    return {
      mode: 'preview_only',
      message: 'Enable approved synthetic storage to save cases and alerts.',
      duplicate: false,
    };
  const entity = base44.asServiceRole.entities.PaymentEvent;
  const rows = await listAll(entity);
  const recorded = rows.find((x) => x.event_id === e.event_id);
  const event = { ...e, occurred_at: recorded?.occurred_at || new Date().toISOString() };
  const projected = paymentProjection([...rows, event]);
  if (!recorded) await entity.create(event);
  const notice = projected.notifications.find((x) => x.event_id === e.event_id);
  const delivery = notice ? await deliverAlert(base44, event, notice) : null;
  return {
    duplicate: Boolean(recorded),
    case_status: projected.cases.find((x) => x.invoice_id === e.invoice_id)?.status || 'paid',
    invoice_id: e.invoice_id,
    notification: delivery?.delivery || 'no_transition',
    mode: 'synthetic_demo_only',
  };
}
async function retryAlert(base44, body) {
  if (secret('SYWTC_ALLOW_DEMO_EVENTS') !== '1')
    throw new Error('Invalid action while demo storage is disabled');
  const projection = paymentProjection(await listAll(base44.asServiceRole.entities.PaymentEvent));
  const event = projection.events.find((e) => e.event_id === body.event_id);
  const notice = projection.notifications.find((n) => n.event_id === body.event_id);
  if (!event || !notice) throw new Error('Invalid alert event ID');
  return deliverAlert(base44, event, notice, true);
}
export default async function handler(req) {
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
  const base44 = createClientFromRequest(req);
  let user = null;
  try {
    user = await base44.auth.me();
  } catch {
    /* no valid session */
  }
  if (!user) return Response.json({ error: 'Base44 login required' }, { status: 401 });
  const allow = secret('SYWTC_ALLOWED_EMAILS')
    .split(',')
    .map((x) => x.toLowerCase().trim())
    .filter(Boolean);
  if (!user.email || !allow.includes(user.email.toLowerCase()))
    return Response.json(
      { error: 'Account not authorized for this private Command Center' },
      { status: 403 },
    );
  let body;
  try {
    const raw = await req.text();
    if (raw.length > 32000) throw new Error('Request too large');
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid body');
  } catch {
    return Response.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const action = body.action;
  if (
    ![
      'dashboard',
      'asana-refresh',
      'ask',
      'payment-event',
      'knowledge-list',
      'knowledge-save',
      'knowledge-update',
      'knowledge-delete',
      'launch-list',
      'launch-save',
      'knowledge-approve',
      'retry-alert',
    ].includes(action)
  )
    return Response.json({ error: 'Unsupported action' }, { status: 400 });
  try {
    if (action === 'retry-alert' && !canManage(user))
      return Response.json({ error: 'Administrator access required' }, { status: 403 });
    if (action === 'launch-list')
      return Response.json({
        rows: await listAll(base44.asServiceRole.entities.Launch),
        can_manage: canManage(user),
      });
    if (action === 'launch-save') {
      if (!canManage(user))
        return Response.json({ error: 'Administrator access required' }, { status: 403 });
      const entity = base44.asServiceRole.entities.Launch,
        data = validateLaunch(body);
      return Response.json(
        body.id ? await entity.update(body.id, data) : await entity.create(data),
      );
    }
    const output = action.startsWith('knowledge-')
      ? await manageKnowledge(base44, body, user)
      : action === 'retry-alert'
        ? await retryAlert(base44, body)
        : action === 'dashboard'
          ? await dashboard(base44)
          : action === 'asana-refresh'
            ? await asanaRefresh()
            : action === 'ask'
              ? await ask(base44, body.question)
              : await paymentEvent(base44, body);
    if (output?.forbidden) return Response.json({ error: output.error }, { status: 403 });
    return Response.json(output, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const badInput =
      typeof err.message === 'string' &&
      /(?:must be|Invalid|Unsupported|Question)/.test(err.message);
    return Response.json(
      { error: badInput ? err.message : 'Unable to complete request; contact an administrator' },
      { status: badInput ? 400 : 503 },
    );
  }
}
