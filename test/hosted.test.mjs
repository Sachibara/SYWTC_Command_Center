import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const imports = new Map([
  ['npm:@base44/sdk@0.8.20', 'export const createClientFromRequest=()=>globalThis.trialClient'],
  ['base44:runtime', 'export const secrets={get:k=>globalThis.trialSecrets[k]}'],
]);
registerHooks({
  resolve(name, context, next) {
    return imports.has(name)
      ? { url: 'data:text/javascript,' + encodeURIComponent(imports.get(name)), shortCircuit: true }
      : next(name, context);
  },
});
const { default: handler } = await import('../base44/functions/command-center/entry.js');
const call = (body) =>
  handler(new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) }));
function entity() {
  const rows = [];
  return {
    rows,
    list: async (sort, limit = 100, skip = 0) => rows.slice(skip, skip + limit),
    filter: async (q) => rows.filter((r) => Object.entries(q).every(([k, v]) => r[k] === v)),
    create: async (v) => {
      const r = { ...v, id: String(rows.length) };
      rows.push(r);
      return r;
    },
    update: async (id, v) => Object.assign(rows[Number(id)], v),
  };
}
test('hosted handler denies access, resumes a partial case and reports store failure', async () => {
  const entities = Object.fromEntries(
    ['PaymentEvent', 'PaymentCase', 'NotificationLog', 'SOPSection'].map((k) => [k, entity()]),
  );
  globalThis.trialClient = {
    auth: { me: async () => ({ email: 'demo@example.test' }) },
    asServiceRole: { entities },
  };
  globalThis.trialSecrets = { SYWTC_ALLOW_DEMO_EVENTS: '1' };
  assert.equal((await call({ action: 'dashboard' })).status, 403);
  trialSecrets.SYWTC_ALLOWED_EMAILS = 'demo@example.test';
  const e = {
    action: 'payment-event',
    event_id: 'demo-fail',
    invoice_id: 'INV-DEMO-1',
    customer_id: 'TEST-A',
    amount_cents: 500,
    event_type: 'payment.failed',
  };
  const create = entities.NotificationLog.create;
  entities.NotificationLog.create = async () => {
    throw Error('offline');
  };
  assert.equal((await call(e)).status, 503);
  entities.NotificationLog.create = create;
  assert.equal((await (await call(e)).json()).case_status, 'open');
  assert.equal((await (await call(e)).json()).duplicate, true);
  assert.equal((await (await call({ action: 'dashboard' })).json()).cases.length, 1);
  assert.equal(entities.NotificationLog.rows.length, 1);
  trialSecrets.ZAPIER_CATCH_HOOK_URL = 'https://hooks.zapier.com/hooks/catch/123/test/';
  trialSecrets.SYWTC_ALLOW_ZAPIER_TEST_EVENTS = '1';
  const original = globalThis.fetch;
  let sent;
  try {
    globalThis.fetch = async (url, opts) => {
      sent = JSON.parse(opts.body);
      return new Response('{}', { status: 200 });
    };
    const result = await (
      await call({ ...e, event_id: 'demo-success', event_type: 'payment.succeeded' })
    ).json();
    assert.equal(result.case_status, 'recovered');
    assert.equal(result.notification, 'hook_accepted');
    assert.equal(sent.mode, 'test');
    assert.equal(sent.event_id, 'demo-success');
  } finally {
    globalThis.fetch = original;
  }
  entities.PaymentEvent.list = async () => {
    throw Error('denied');
  };
  assert.equal((await call({ action: 'dashboard' })).status, 503);
});

test('hosted source management enforces admin access and AI uses only approved text', async () => {
  const entities = Object.fromEntries(
    ['PaymentEvent', 'PaymentCase', 'NotificationLog', 'SOPSection'].map((k) => [k, entity()]),
  );
  let role = 'user';
  globalThis.trialClient = {
    auth: { me: async () => ({ email: 'demo@example.test', role }) },
    asServiceRole: { entities },
    integrations: {
      Core: {
        InvokeLLM: async () => ({
          citations: [{ id: '0', quote: 'Use the operations queue for sample failures.' }],
        }),
      },
    },
  };
  globalThis.trialSecrets = {
    SYWTC_ALLOWED_EMAILS: 'demo@example.test',
    SYWTC_ENABLE_AI_ANSWERS: '1',
  };
  const input = {
    action: 'knowledge-save',
    document: 'Sample',
    section: 'Failures',
    version: 'v1',
    content: 'Use the operations queue for sample failures.',
    questions: 'Where do failures go?',
    approved: false,
  };
  assert.equal((await call(input)).status, 403);
  role = 'admin';
  assert.equal((await call(input)).status, 200);
  assert.equal(
    (await (await call({ action: 'ask', question: 'Which queue handles declines?' })).json())
      .grounded,
    false,
  );
  await call({ action: 'knowledge-approve', id: '0', approved: true });
  const answer = await (
    await call({ action: 'ask', question: 'Which queue handles declines?' })
  ).json();
  assert.equal(answer.status, 'ai_source_answer');
  assert.equal(answer.sources[0].excerpt, input.content);
  role = 'user';
  assert.equal((await call({ action: 'knowledge-approve', id: '0', approved: false })).status, 403);
  assert.equal((await call({ action: 'retry-alert', event_id: 'demo-fail' })).status, 403);
});

test('unconfirmed webhook receipt can be retried without another payment or case', async () => {
  const entities = Object.fromEntries(
    ['PaymentEvent', 'PaymentCase', 'NotificationLog', 'SOPSection'].map((k) => [k, entity()]),
  );
  globalThis.trialClient = {
    auth: { me: async () => ({ email: 'demo@example.test', role: 'admin' }) },
    asServiceRole: { entities },
  };
  globalThis.trialSecrets = {
    SYWTC_ALLOWED_EMAILS: 'demo@example.test',
    SYWTC_ALLOW_DEMO_EVENTS: '1',
    SYWTC_ALLOW_ZAPIER_TEST_EVENTS: '1',
    ZAPIER_CATCH_HOOK_URL: 'https://hooks.zapier.com/hooks/catch/123/test/',
  };
  const original = globalThis.fetch;
  let calls = 0;
  const payloads = [];
  globalThis.fetch = async (url, options) => {
    payloads.push(JSON.parse(options.body));
    calls++;
    return new Response('{}', { status: calls === 1 ? 500 : 200 });
  };
  try {
    const event = {
      action: 'payment-event',
      event_id: 'demo-retry',
      invoice_id: 'INV-DEMO-RETRY',
      customer_id: 'TEST-A',
      amount_cents: 500,
      currency: 'USD',
      event_type: 'payment.failed',
    };
    assert.equal((await (await call(event)).json()).notification, 'unconfirmed');
    assert.equal(
      (await (await call({ action: 'retry-alert', event_id: event.event_id })).json()).delivery,
      'hook_accepted',
    );
    await call({ action: 'retry-alert', event_id: event.event_id });
    assert.equal(calls, 2);
    assert.deepEqual(payloads[0], payloads[1]);
    assert.equal(payloads[0].idempotency_key, event.event_id);
    assert.equal(entities.NotificationLog.rows[0].attempts, 2);
    assert.ok(entities.NotificationLog.rows[0].last_attempt_at);
    const dashboard = await (await call({ action: 'dashboard' })).json();
    assert.equal(dashboard.notifications[0].attempts, 2);
    assert.match(dashboard.notifications[0].details, /not verified/);
    assert.equal(entities.PaymentEvent.rows.length, 1);
    assert.equal((await (await call({ action: 'dashboard' })).json()).cases.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('hosted revisions require admin access and clear existing approval', async () => {
  const entities = { SOPSection: entity() };
  let role = 'admin';
  globalThis.trialClient = {
    auth: { me: async () => ({ email: 'demo@example.test', role }) },
    asServiceRole: { entities },
  };
  globalThis.trialSecrets = { SYWTC_ALLOWED_EMAILS: 'demo@example.test' };
  const source = {
    document: 'Example SOP',
    section: 'Routing',
    version: 'v1',
    content: 'Send sample cases to operations.',
    questions: 'Who handles sample cases?',
    approved: true,
  };
  await call({ action: 'knowledge-save', ...source });
  role = 'user';
  assert.equal((await call({ action: 'knowledge-update', id: '0', ...source })).status, 403);
  role = 'admin';
  assert.equal((await call({ action: 'knowledge-update', id: 'missing', ...source })).status, 400);
  const revised = await (
    await call({ action: 'knowledge-update', id: '0', ...source, version: 'v2' })
  ).json();
  assert.equal(revised.approved, false);
  assert.equal(revised.approved_by, '');
  assert.equal(
    (await (await call({ action: 'ask', question: source.questions })).json()).status,
    'no_answer',
  );
  await call({ action: 'knowledge-approve', id: '0', approved: true });
  assert.equal(
    (await (await call({ action: 'ask', question: source.questions })).json()).sources[0].version,
    'v2',
  );
});

test('ordinary authorized bot users can read approved answers but cannot access drafts or approve sources', async () => {
  const entities = { SOPSection: entity() };
  await entities.SOPSection.create({ document:'Synthetic SOP', section:'Routing', version:'test v1', content:'Route the synthetic inquiry to the sample operations queue.', questions:['Who receives the synthetic inquiry?'], approved:true });
  await entities.SOPSection.create({ document:'Restricted draft', section:'Draft', version:'draft', content:'A draft must not be visible to team users.', questions:['What is the draft rule?'], approved:false });
  let user = null;
  globalThis.trialClient = { auth:{me:async()=>user}, asServiceRole:{entities} };
  globalThis.trialSecrets = { SYWTC_ALLOWED_EMAILS:'member@example.test' };
  const question = {action:'ask',question:'Who receives the synthetic inquiry?'};
  assert.equal((await call(question)).status,401);
  user = {email:'outsider@example.test',role:'user'};
  assert.equal((await call(question)).status,403);
  user = {email:'member@example.test',role:'user'};
  const answer = await (await call(question)).json();
  assert.equal(answer.grounded,true);
  assert.equal(answer.sources[0].document,'Synthetic SOP');
  assert.equal(answer.sources[0].section,'Routing');
  const library = await (await call({action:'knowledge-list'})).json();
  assert.equal(library.can_manage,false);
  assert.equal(library.sections.length,1);
  assert.equal((await (await call({action:'ask',question:'What is the draft rule?'})).json()).status,'no_answer');
  for(const action of ['knowledge-save','knowledge-update','knowledge-approve']) {
    assert.equal((await call({action,id:'1',approved:true})).status,403);
  }
  assert.equal((await (await call({action:'ask',question:'Who can approve refunds of any amount?'})).json()).status,'no_answer');
  entities.SOPSection.list = async()=>{throw Error('offline');};
  const unavailable=await call(question);
  assert.equal(unavailable.status,503);
  assert.equal((await unavailable.json()).sources,undefined);
});

test('private gaps are persisted and only managers can read them or delete sources', async () => {
  const entities = {SOPSection:entity(), SOPGap:entity()};
  entities.SOPSection.delete = async id => { const i=entities.SOPSection.rows.findIndex(x=>x.id===id); entities.SOPSection.rows.splice(i,1); };
  let role='user';
  globalThis.trialClient={auth:{me:async()=>({email:'sample@example.test',role})},asServiceRole:{entities}};
  globalThis.trialSecrets={SYWTC_ALLOWED_EMAILS:'sample@example.test'};
  const missing=await (await call({action:'ask',question:'Who approves a sample request?'})).json();
  assert.equal(missing.logged,true);
  assert.equal(entities.SOPGap.rows[0].status,'not_found');
  assert.deepEqual((await (await call({action:'knowledge-list'})).json()).gaps,[]);
  assert.equal((await call({action:'knowledge-delete',id:'0'})).status,403);
  role='admin';
  assert.equal((await (await call({action:'knowledge-list'})).json()).gaps.length,1);
  const sop={document:'Test',section:'Routing',version:'v1',content:'Ask the sample lead.',questions:'Who reviews samples?',approved:false};
  const saved=await(await call({action:'knowledge-save',...sop})).json();
  await call({action:'knowledge-approve',id:saved.id,approved:true});
  assert.equal((await(await call({action:'ask',question:sop.questions})).json()).answer,sop.content);
  await call({action:'knowledge-delete',id:saved.id});
  assert.equal((await(await call({action:'ask',question:sop.questions})).json()).logged,true);
});
