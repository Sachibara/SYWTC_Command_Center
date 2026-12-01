import { createLaunchCalendar } from './calendar.js';
import { launchFields, launchMetrics } from '../base44/functions/command-center/launches.js';
import { APP_MODE } from './app-mode.js';
import { createSampleStore } from './sample-store.js';
import { displayMetric } from './payment-display.js';

const el = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (x) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[x],
  );

const localDemo = Boolean(document.querySelector('meta[name="sywtc-mode"][content="local-demo"]'));
const sampleMode = !localDemo && APP_MODE === 'sample';
let sampleStorage;
try {
  sampleStorage = window.localStorage;
} catch {
  /* Session-only storage. */
}
const sampleStore = sampleMode ? createSampleStore(sampleStorage) : null;
let libraryGeneration = 0;
if (sampleMode) el('sampleControls').hidden = false;
let base44;
async function api(action, data = {}) {
  const privateKnowledge =
    el('libraryMode').value === 'private' && (action.startsWith('knowledge-') || action === 'ask');
  if (sampleStore && !privateKnowledge) return sampleStore.run({ action, ...data });
  if (localDemo) {
    const response = await fetch('/demo-api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }),
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(
        'Server returned an unreadable response. Check the running app and port forwarding.',
      );
    }
    if (!response.ok) throw new Error(result.error || 'Trial data unavailable');
    return result;
  }
  if (!base44) {
    const appId = import.meta.env.VITE_BASE44_APP_ID;
    if (!appId) throw new Error('Base44 app ID is missing.');
    const { createClient } = await import('@base44/sdk');
    base44 = createClient({ appId, requiresAuth: true });
  }
  const response = await base44.functions.invoke('command-center', { action, ...data });
  return response.data;
}

function table(items) {
  if (!Array.isArray(items) || !items.length) return '<p class="muted">No records</p>';
  const keys = Object.keys(items[0]);
  return (
    '<div style="overflow:auto"><table><tr>' +
    keys.map((k) => '<th>' + esc(k) + '</th>').join('') +
    '</tr>' +
    items
      .map((item) => '<tr>' + keys.map((k) => '<td>' + esc(item[k]) + '</td>').join('') + '</tr>')
      .join('') +
    '</table></div>'
  );
}
async function refresh() {
  el('error').textContent = '';
  try {
    const d = await api('dashboard');
    if (d.presentation) {
      el('modeNotice').textContent =
        'DEMONSTRATION — Fictional data and example procedures. No live connections or messages. Changes reset when the demo server restarts.';
    }
    el('timestamp').textContent = 'Data last updated ' + (d.time || '');
    if (d.sample_workspace) {
      el('modeNotice').textContent =
        'SAMPLE WORKSPACE — Fictional data and example procedures. Changes stay in this browser; no customer messages or live integrations. ' +
        (d.storage_warning || '');
      el('sampleControls').hidden = false;
      el('recordPanel').hidden = false;
      document.querySelector('.profile label').textContent = 'SAMPLE WORKSPACE';
      el('asanaButton').textContent = 'Refresh sample tasks';
      renderRecords(d.records);
    }
    el('error').textContent = d.finance_error ? 'PAYMENT SOURCE: ' + d.finance_error : '';
    el('sections').innerHTML = Object.entries(d.sections || {})
      .map(
        ([k, v]) =>
          '<div class="card"><b>' +
          esc(k.toUpperCase()) +
          '</b><p class="muted">' +
          esc(v) +
          '</p>' +
          (sampleMode
            ? '<button class="secondary" data-open-group="' + esc(k) + '">View records</button>'
            : '') +
          '</div>',
      )
      .join('');
    el('metrics').innerHTML = Object.entries(
      d.finance || { status: 'UNAVAILABLE — APPROVED KARTRA DATA NOT CONNECTED' },
    )
      .map(([key, value]) => {
        const metric = displayMetric(key, value);
        return (
          '<div class="card"><div class="muted">' +
          esc(metric.label) +
          '</div><div class="metric">' +
          esc(metric.value) +
          '</div></div>'
        );
      })
      .join('');
    const assumptions = d.financial_assumptions;
    el('financialDefinitions').innerHTML = assumptions
      ? '<p><b>' +
        esc(assumptions.version) +
        ' · ' +
        esc(assumptions.status) +
        '</b></p>' +
        '<p>' +
        esc(assumptions.currency) +
        '</p><p>' +
        esc(assumptions.period) +
        '</p>' +
        '<dl>' +
        assumptions.definitions
          .map(
            (item) =>
              '<dt><b>' + esc(item.name) + '</b></dt><dd>' + esc(item.description) + '</dd>',
          )
          .join('') +
        '</dl>'
      : 'Financial definitions unavailable. Do not infer missing rules.';
    paymentCases = d.cases || [];
    el('cases').innerHTML =
      table(paymentCases) +
      (sampleMode
        ? paymentCases
            .filter((c) => c.status === 'open')
            .map(
              (c) =>
                '<button data-recover="' +
                esc(c.invoice_id) +
                '">Simulate recovery · ' +
                esc(c.invoice_id) +
                '</button>',
            )
            .join(' ')
        : '');
    el('notes').innerHTML = table(d.notifications || []);
    el('sources').innerHTML = table(d.sources || []);
  } catch (e) {
    operationRecords = {};
    paymentCases = [];
    for (const id of [
      'sections',
      'metrics',
      'cases',
      'notes',
      'sources',
      'timestamp',
      'financialDefinitions',
      'recordList',
    ])
      el(id).textContent = 'Unavailable';
    el('error').textContent =
      'DASHBOARD ERROR: ' + String(e.response?.data?.error || e.message || 'Unable to load');
  }
}
async function ask() {
  if (el('askButton').disabled) return;
  if (!el('question').value.trim()) {
    el('reply').textContent = 'Enter a question about an approved company SOP.';
    el('question').focus();
    return;
  }
  const generation = libraryGeneration;
  el('askButton').disabled = true;
  el('reply').setAttribute('aria-busy', 'true');
  el('reply').textContent = 'Checking approved sources...';
  try {
    const result = await api('ask', { question: el('question').value });
    if (generation !== libraryGeneration) return;
    const gap =
      result.logged === true
        ? ' I logged your question for review.'
        : result.logged === false
          ? ' The question log is unavailable.'
          : '';
    const message = result.grounded
      ? result.answer
      : 'I couldn’t find a verified answer in the approved SOPs.' + gap;
    el('reply').innerHTML =
      '<p>' +
      esc(message) +
      '</p>' +
      (result.sources || [])
        .map(
          (source) =>
            '<a class="citation" href="#sop-' +
            encodeURIComponent(source.id) +
            '" data-source="' +
            esc(source.id) +
            '">' +
            (result.grounded ? 'Source' : 'Related reading') +
            ' · ' +
            esc(source.document) +
            ' / ' +
            esc(source.section) +
            ' · ' +
            esc(source.version) +
            '</a>',
        )
        .join(' ');
    if (result.logged) await loadKnowledge();
    if (result.note) {
      const note = document.createElement('p');
      note.textContent = result.note;
      el('reply').append(note);
    }
  } catch (e) {
    el('reply').textContent = String(e.response?.data?.error || e.message);
  } finally {
    el('askButton').disabled = false;
    el('reply').setAttribute('aria-busy', 'false');
  }
}
async function eventSend() {
  el('eventButton').disabled = true;
  try {
    const result = await api('payment-event', {
      event_id: el('eid').value,
      event_type: el('etype').value,
      invoice_id: el('invoice').value,
      customer_id: el('customer').value,
      amount_cents: Number(el('amount').value),
      currency: el('currency').value,
    });
    el('eventReply').textContent = JSON.stringify(result, null, 2);
    await refresh();
  } catch (e) {
    el('eventReply').textContent = String(e.response?.data?.error || e.message);
  } finally {
    el('eventButton').disabled = false;
  }
}
async function syncAsana() {
  try {
    const result = await api('asana-refresh');
    window.alert(JSON.stringify(result));
    await refresh();
  } catch (e) {
    window.alert(String(e.response?.data?.error || e.message));
  }
}
el('etype').addEventListener('change', () => {
  el('eid').value = 'demo-' + crypto.randomUUID();
});
Object.assign(window, { refresh, ask, eventSend, syncAsana });
let paymentCases = [];
let operationRecords = {};
refresh();

const navLinks = [...document.querySelectorAll('nav a')];
function markSection(hash = location.hash || '#overview') {
  for (const link of navLinks) {
    if (link.hash === hash) {
      link.setAttribute('aria-current', 'location');
      el('viewName').textContent = link.lastChild.textContent;
    } else link.removeAttribute('aria-current');
  }
}
function highlightScroll() {
  const visible = navLinks
    .map((link) => ({ link, box: el(link.hash.slice(1))?.getBoundingClientRect() }))
    .filter((item) => item.box?.height)
    .sort((a, b) => a.box.top - b.box.top);
  if (!visible.length) return;
  const line = Math.min(innerHeight * 0.3, 150);
  const past = visible.filter((item) => item.box.top <= line);
  let best = past.at(-1) || visible[0];
  // Two side-by-side cards share a vertical position. Respect the clicked card.
  best =
    past.find(
      (item) => Math.abs(item.box.top - best.box.top) < 2 && item.link.hash === location.hash,
    ) || best;
  if (Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight)
    best = visible.at(-1);
  markSection(best.link.hash);
}
let scrollPending = false;
window.addEventListener(
  'scroll',
  () => {
    if (scrollPending) return;
    scrollPending = true;
    requestAnimationFrame(() => {
      scrollPending = false;
      highlightScroll();
    });
  },
  { passive: true },
);
window.addEventListener('hashchange', () =>
  markSection(
    location.hash.startsWith('#sop-')
      ? '#library'
      : location.hash === '#recordPanel'
        ? '#company'
        : location.hash,
  ),
);
markSection();

el('question').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    ask();
  }
});
let editingSourceId = null;
let sourceSections = [];
function resetSourceForm() {
  editingSourceId = null;
  for (const id of [
    'sopDocument',
    'sopSection',
    'sopVersion',
    'sopContent',
    'sopQuestions',
    'sopFile',
  ])
    el(id).value = '';
  el('sopApproved').checked = false;
  el('sopApproved').disabled = false;
  el('sourceFormTitle').textContent = 'Add a source section';
  el('saveSopButton').textContent = 'Save section';
  el('cancelSourceEdit').hidden = true;
}
function filterSources() {
  const term = el('sourceSearch').value.trim().toLowerCase();
  const status = el('sourceFilter').value;
  let count = 0;
  for (const source of sourceSections) {
    const card = el('sop-' + source.id);
    if (!card) continue;
    card.hidden = !(source.document + ' ' + source.section).toLowerCase().includes(term) ||
      (status !== 'all' && source.approved !== (status === 'approved'));
    if (!card.hidden) count++;
  }
  el('sourceEmpty').hidden = count > 0;
  el('sourceEmpty').textContent = sourceSections.length ? 'No matching sources. Try another search or status.' : 'This library has no sources yet.';
}
el('sourceSearch').addEventListener('input', filterSources);
el('sourceFilter').addEventListener('change', filterSources);
async function loadKnowledge() {
  const generation = libraryGeneration;
  el('knowledgeStatus').textContent = 'Loading source library...';
  try {
    const result = await api('knowledge-list');
    if (generation !== libraryGeneration) return;
    sourceSections = result.sections;
    el('gapPanel').hidden = !result.can_manage;
    el('gapList').innerHTML = table(result.gaps || []);
    el('bulkImport').hidden =
      !result.can_manage || (sampleMode && el('libraryMode').value !== 'private');
    el('knowledgeAdmin').hidden = !result.can_manage;
    el('alertActions').hidden = localDemo || sampleMode || !result.can_manage;
    el('knowledgeStatus').textContent =
      (result.mode ? result.mode + ' · ' : '') +
      result.sections.filter((s) => s.approved).length +
      ' approved sections';
    el('knowledgeList').innerHTML = result.sections
      .map(
        (s) =>
          '<article class="citation" tabindex="-1" id="sop-' +
          esc(s.id) +
          '"><div class="sop-card-title"><h3>' + esc(s.section) +
          '</h3><span class="sop-state ' + (s.approved ? 'approved' : 'draft') + '">' +
          (s.approved ? 'Approved' : 'Draft') + '</span></div><p class="sop-meta">' +
          esc(s.document) + ' · ' + esc(s.version) + '</p>' +
          '<details><summary>Read source</summary><blockquote>' +
          esc(s.content) +
          '</blockquote></details>' +
          (s.approved && s.questions?.length
            ? '<details><summary>Practice this SOP</summary><p>' +
              esc(s.questions[0]) +
              '</p><label>Your response<textarea placeholder="Describe your next step"></textarea></label><details><summary>Compare with the approved source</summary><p>' +
              esc(s.content) +
              '</p></details></details>'
            : '') +
          (s.approved
            ? '<details><summary>Prepare a task checklist</summary>' +
              s.content
                .split(/\n+/)
                .filter(Boolean)
                .map(
                  (line) =>
                    '<label class="approval"><input type="checkbox">' + esc(line) + '</label>',
                )
                .join('') +
              '</details>'
            : '') +
          (result.can_manage &&
          ((sampleMode && el('libraryMode').value === 'sample') ||
            !s.id.startsWith('configured-')) &&
          s.id !== 'trial-brief'
            ? '<div class="sop-actions"><button data-section="' +
              esc(s.id) +
              '" data-approved="' +
              String(!s.approved) +
              '">' +
              (s.approved ? 'Withdraw approval' : 'Approve section') +
              '</button> <button class="secondary" data-edit-source="' +
              esc(s.id) +
              '">Edit section</button> <button class="secondary" data-delete="' +
              esc(s.id) +
              '">Delete</button></div>'
            : '') +
          '</article>',
      )
      .join('');
    filterSources();
  } catch (error) {
    if (generation !== libraryGeneration) return;
    sourceSections = [];
    el('sourceEmpty').hidden = true;
    el('knowledgeList').replaceChildren();
    el('gapList').replaceChildren();
    el('knowledgeAdmin').hidden = true;
    el('knowledgeStatus').textContent = error.response?.data?.error || error.message;
  }
}
async function saveKnowledge() {
  el('saveSopButton').disabled = true;
  try {
    await api(editingSourceId ? 'knowledge-update' : 'knowledge-save', {
      ...(editingSourceId ? { id: editingSourceId } : {}),
      document: el('sopDocument').value,
      section: el('sopSection').value,
      version: el('sopVersion').value,
      content: el('sopContent').value,
      questions: el('sopQuestions').value,
      approved: el('sopApproved').checked,
    });
    const wasEditing = Boolean(editingSourceId);
    resetSourceForm();
    await loadKnowledge();
    if (wasEditing)
      el('knowledgeStatus').textContent =
        'Revision saved as a draft. Review it and approve it before the bot uses it.';
  } catch (error) {
    el('knowledgeStatus').textContent = error.response?.data?.error || error.message;
  } finally {
    el('saveSopButton').disabled = false;
  }
}
el('knowledgeList').addEventListener('click', async (event) => {
  const remove = event.target.closest('button[data-delete]');
  if (remove) {
    if (!window.confirm('Delete this SOP section from the selected library?')) return;
    try {
      await api('knowledge-delete', { id: remove.dataset.delete });
      resetSourceForm();
      el('reply').textContent = 'Ask a question to begin.';
      await loadKnowledge();
    } catch (error) {
      el('knowledgeStatus').textContent = error.message;
    }
    return;
  }
  const editButton = event.target.closest('button[data-edit-source]');
  if (editButton) {
    const source = sourceSections.find((s) => s.id === editButton.dataset.editSource);
    if (!source) return;
    editingSourceId = source.id;
    for (const [field, key] of Object.entries({
      sopDocument: 'document',
      sopSection: 'section',
      sopVersion: 'version',
      sopContent: 'content',
    }))
      el(field).value = source[key] || '';
    el('sopQuestions').value = (source.questions || []).join('\n');
    el('sopApproved').checked = false;
    el('sopApproved').disabled = true;
    el('sopFile').value = '';
    el('sourceFormTitle').textContent = 'Edit source section — saves as draft';
    el('saveSopButton').textContent = 'Save revision';
    el('cancelSourceEdit').hidden = false;
    el('knowledgeAdmin').open = true;
    el('sopContent').focus();
    return;
  }
  const button = event.target.closest('button[data-section]');
  if (!button) return;
  button.disabled = true;
  try {
    await api('knowledge-approve', {
      id: button.dataset.section,
      approved: button.dataset.approved === 'true',
    });
    await loadKnowledge();
  } catch (error) {
    el('knowledgeStatus').textContent = error.response?.data?.error || error.message;
    button.disabled = false;
  }
});
el('sopFile').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 80000 || !/\.(txt|md)$/i.test(file.name)) {
    el('knowledgeStatus').textContent = 'Choose a text or Markdown file under 80 KB.';
    return;
  }
  const text = await file.text();
  if (text.length > 20000) {
    el('knowledgeStatus').textContent = 'Split the document into sections under 20,000 characters.';
    return;
  }
  el('sopContent').value = text;
  if (!el('sopDocument').value) el('sopDocument').value = file.name;
});
async function retryAlert() {
  if (
    !window.confirm(
      'Confirm that you checked Zap History. Retry this synthetic event with the same event ID?',
    )
  )
    return;
  try {
    const result = await api('retry-alert', { event_id: el('retryEventId').value });
    el('retryStatus').textContent = result.delivery;
    await refresh();
  } catch (error) {
    el('retryStatus').textContent = error.response?.data?.error || error.message;
  }
}
Object.assign(window, { loadKnowledge, saveKnowledge, resetSourceForm, retryAlert });
loadKnowledge();

function renderRecords(records) {
  operationRecords = records || {};
  const group = el('recordGroup').value;
  const term = el('recordSearch').value.trim().toLowerCase();
  const rows = (operationRecords[group] || []).filter((row) =>
    Object.values(row).join(' ').toLowerCase().includes(term),
  );
  el('recordList').innerHTML =
    table(rows) +
    (['coaching', 'support', 'projects'].includes(group)
      ? rows
          .filter((row) => !['Completed', 'Resolved'].includes(row.status))
          .map(
            (row) =>
              '<button class="secondary" data-complete="' +
              esc(row.id) +
              '">' +
              (group === 'support' ? 'Resolve' : 'Complete') +
              ' · ' +
              esc(row.id) +
              '</button>',
          )
          .join(' ')
      : '');
}
el('recordGroup').addEventListener('change', () => renderRecords(operationRecords));
el('recordSearch').addEventListener('input', () => renderRecords(operationRecords));
el('recordList').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-complete]');
  if (!button) return;
  button.disabled = true;
  try {
    await api('sample-complete', { group: el('recordGroup').value, id: button.dataset.complete });
    await refresh();
  } catch (error) {
    el('error').textContent = error.message;
    button.disabled = false;
  }
});
el('sections').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-open-group]');
  if (!button) return;
  if (button.dataset.openGroup === 'revenue') {
    location.hash = '#revenue';
    return;
  }
  el('recordGroup').value = button.dataset.openGroup;
  el('recordSearch').value = '';
  renderRecords(operationRecords);
  location.hash = '#recordPanel';
});
el('cases').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-recover]');
  if (!button) return;
  const row = paymentCases.find((c) => c.invoice_id === button.dataset.recover);
  button.disabled = true;
  try {
    await api('payment-event', {
      ...row,
      event_id: 'DEMO-RECOVERY-' + row.invoice_id,
      event_type: 'payment.succeeded',
    });
    await refresh();
  } catch (error) {
    el('error').textContent = error.message;
    button.disabled = false;
  }
});
el('sampleReset').addEventListener('click', async () => {
  if (!window.confirm('Reset only this browser’s sample workspace to its starting figures?'))
    return;
  await api('sample-reset');
  el('reply').textContent = 'Ask a question to begin.';
  el('eventReply').textContent = 'No test event submitted.';
  await refresh();
  await loadKnowledge();
  await loadLaunches();
});
for (const [id, unavailable] of [
  ['sampleOutage', true],
  ['sampleRestore', false],
]) {
  el(id).addEventListener('click', async () => {
    await api('sample-outage', { unavailable });
    await refresh();
    await loadKnowledge();
    await loadLaunches();
  });
}
for (const button of document.querySelectorAll('[data-question]'))
  button.addEventListener('click', () => {
    el('question').value = button.dataset.question;
    ask();
  });

function openChat(open) {
  el('chatDock').hidden = !open;
  el('chatToggle').setAttribute('aria-expanded', String(open));
  (open ? el('question') : el('chatToggle')).focus();
}
el('chatToggle').addEventListener('click', () => openChat(true));
el('chatClose').addEventListener('click', () => openChat(false));
el('chatDock').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') openChat(false);
});
el('reply').addEventListener('click', async (event) => {
  const link = event.target.closest('[data-source]');
  if (!link) return;
  event.preventDefault();
  if (!el('chatDock').hidden) openChat(false);
  await loadKnowledge();
  const card = el('sop-' + link.dataset.source);
  if (!card) {
    el('reply').textContent = 'This source is no longer available.';
    return;
  }
  if (card.hidden) {
    el('sourceSearch').value = '';
    el('sourceFilter').value = 'all';
    filterSources();
  }
  card.querySelector('details').open = true;
  location.hash = 'sop-' + encodeURIComponent(link.dataset.source);
  card.focus();
  markSection('#library');
});
el('libraryModeLabel').hidden = !sampleMode;
el('libraryMode').addEventListener('change', async () => {
  libraryGeneration++;
  el('sourceSearch').value = '';
  el('sourceFilter').value = 'all';
  el('sourceEmpty').hidden = true;
  el('knowledgeAdmin').open = false;
  el('reply').textContent = 'Ask a question to begin.';
  el('knowledgeList').replaceChildren();
  el('knowledgeAdmin').hidden = true;
  el('gapList').replaceChildren();
  resetSourceForm();
  await loadKnowledge();
});
el('catalogFile').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (sampleMode && el('libraryMode').value !== 'private') return;
  const picker = el('libraryMode');
  picker.disabled = true;
  try {
    if (file.size > 2000000) throw Error('Choose a source bundle under 2 MB.');
    const rows = JSON.parse(await file.text());
    if (!Array.isArray(rows) || rows.length > 500) throw Error('Invalid source bundle.');
    const library = await api('knowledge-list');
    if (!library.can_manage) throw Error('Administrator access required.');
    const key = (r) => JSON.stringify([r.document, r.section, r.version]);
    const existing = new Set(library.sections.map(key));
    let count = 0;
    for (const row of rows) {
      if (existing.has(key(row))) continue;
      await api('knowledge-save', {
        document: row.document,
        section: row.section,
        content: row.content,
        version: row.version,
        questions: row.questions || '',
        approved: false,
      });
      existing.add(key(row));
      count++;
    }
    await loadKnowledge();
    el('knowledgeStatus').textContent += ' · Imported ' + count + ' drafts for review.';
  } catch (error) {
    el('knowledgeStatus').textContent = error.message;
  } finally {
    picker.disabled = false;
    event.target.value = '';
  }
});

const launchLabels = {
  name: 'Launch name',
  owner: 'Owner',
  start: 'Start date',
  end: 'End date',
  phase: 'Phase',
  leads: 'Leads',
  registrations: 'Registrations',
  attendees: 'Attendees',
  buyers: 'Buyers',
  units: 'Units sold',
  price: 'Unit price (USD)',
  refunds: 'Refunds (USD)',
  cost: 'Costs (USD)',
  goal: 'Net sales goal (USD)',
};
const moneyFields = new Set(['price', 'refunds', 'cost', 'goal']);
const money = (n) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n / 100);
const pct = (n) => (n == null ? 'Unavailable' : (n * 100).toFixed(1) + '%');
let launchRows = [],
  editingLaunch = '';
el('launchFields').innerHTML = launchFields
  .map(
    (field, i) =>
      '<label>' +
      launchLabels[field] +
      (field === 'phase'
        ? '<select name="phase"><option>Planning</option><option>Promotion</option><option>Open</option><option>Closed</option></select>'
        : '<input required maxlength="120" name="' +
          field +
          '" type="' +
          (i < 2 ? 'text' : i < 4 ? 'date' : 'number') +
          '" ' +
          (i >= 5
            ? 'min="0" value="0" step="' + (moneyFields.has(field) ? '0.01' : '1') + '"'
            : '') +
          '>') +
      '</label>',
  )
  .join('');
function clearLaunch() {
  editingLaunch = '';
  el('launchForm').reset();
}
const renderCalendar = createLaunchCalendar(document, id => {
  const card = el('launch-' + id);
  card?.focus();
}, date => {
  clearLaunch();
  const form = el('launchForm');
  form.elements.start.value = date;
  form.elements.end.value = date;
  form.elements.namedItem('name').focus();
});
async function loadLaunches(focusDate) {
  try {
    const result = await api('launch-list');
    launchRows = result.rows;
    renderCalendar(launchRows, result.can_manage, focusDate);
    el('launchForm').hidden = !result.can_manage;
    el('launchRows').innerHTML =
      launchRows
        .map((row) => {
          const m = launchMetrics(row);
          const alert =
            row.phase === 'Closed' && m.goalProgress !== null && m.goalProgress < 1
              ? '<p role="status">Launch alert · closed below the net sales goal.</p>'
              : '';
          return (
            '<article tabindex="-1" id="launch-' + esc(row.id) + '"><h3>' +
            esc(row.name) +
            '</h3><p>' +
            esc(row.owner) +
            ' · ' +
            esc(row.phase) +
            ' · ' +
            esc(row.start) +
            ' to ' +
            esc(row.end) +
            '</p>' +
            alert +
            table([
              {
                Leads: row.leads,
                Registrations: row.registrations,
                Attendees: row.attendees,
                Buyers: row.buyers,
                Units: row.units,
                'Gross sales': money(m.gross),
                'Net sales': money(m.net),
                Profit: money(m.profit),
              },
            ]) +
            table([
              {
                Registration: pct(m.registrationRate),
                Attendance: pct(m.attendanceRate),
                Conversion: pct(m.conversion),
                ROI: pct(m.roi),
                'Goal reached': pct(m.goalProgress),
              },
            ]) +
            (result.can_manage
              ? '<button data-launch="' + esc(row.id) + '">Edit launch</button>'
              : '') +
            '</article>'
          );
        })
        .join('') || '<p>No launches recorded.</p>';
    el('launchStatus').textContent = sampleMode
      ? 'Fictional launch records · saved in this browser.'
      : '';
  } catch (error) {
    renderCalendar(null, false);
    el('launchRows').textContent = 'Launch data unavailable.';
    el('launchForm').hidden = true;
    el('launchStatus').textContent = error.message;
  }
}
el('launchRows').addEventListener('click', (event) => {
  const button = event.target.closest('[data-launch]');
  if (!button) return;
  const row = launchRows.find((r) => r.id === button.dataset.launch);
  editingLaunch = row.id;
  for (const field of launchFields)
    el('launchForm').elements[field].value = moneyFields.has(field) ? row[field] / 100 : row[field];
  el('launchForm').elements.namedItem('name').focus();
});
el('launchNew').addEventListener('click', clearLaunch);
el('launchForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  for (const k of launchFields.slice(5))
    data[k] = moneyFields.has(k) ? Math.round(Number(data[k]) * 100) : Number(data[k]);
  const submit = form.querySelector('button');
  submit.disabled = true;
  try {
    await api('launch-save', { ...data, id: editingLaunch });
    clearLaunch();
    await loadLaunches(data.start);
  } catch (error) {
    el('launchStatus').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
loadLaunches();
