import { validateLaunch } from '../base44/functions/command-center/launches.js';
import { makeDashboard, validatePaymentEvent } from '../base44/functions/command-center/logic.js';
import { paymentProjection, paymentFinance } from '../base44/functions/command-center/payments.js';
import { searchKnowledge, validateSection } from '../base44/functions/command-center/knowledge.js';
import { seedPresentation } from '../demo/presentation.js';

const KEY = 'sywtc-sample-workspace-v1';
const clone = (value) => JSON.parse(JSON.stringify(value));
export function createSampleStore(storage) {
  function fresh() {
    const state = {
      events: [],
      knowledge: [],
      activity: [],
      unavailable: false,
      updated: new Date().toISOString(),
      records: {
        members: Array.from({ length: 12 }, (_, i) => ({
          id: `DEMO-M${i + 1}`,
          name: `Sample member ${i + 1}`,
          access: i < 10 ? 'Active' : 'Cancelled',
          plan: i < 8 ? 'Paid plan' : 'Complimentary',
          status: i < 10 ? 'Active' : 'Cancelled',
        })),
        coaching: [
          {
            id: 'DEMO-C1',
            name: 'Offer positioning review',
            owner: 'Sample coach A',
            status: 'Scheduled',
          },
          {
            id: 'DEMO-C2',
            name: 'Speaker pitch practice',
            owner: 'Sample coach B',
            status: 'Scheduled',
          },
          { id: 'DEMO-C3', name: 'Pricing workshop', owner: 'Sample coach A', status: 'Completed' },
        ],
        events: [
          {
            id: 'DEMO-E1',
            name: 'Speaker workshop',
            registrations: 24,
            capacity: 40,
            status: 'Upcoming',
          },
          {
            id: 'DEMO-E2',
            name: 'Offer clinic',
            registrations: 18,
            capacity: 25,
            status: 'Upcoming',
          },
        ],
        support: [
          {
            id: 'DEMO-S1',
            name: 'Membership access question',
            owner: 'Sample Operations',
            priority: 'High',
            status: 'Open',
          },
          {
            id: 'DEMO-S2',
            name: 'Session scheduling request',
            owner: 'Sample Coaching',
            priority: 'Normal',
            status: 'Open',
          },
          {
            id: 'DEMO-S3',
            name: 'Receipt request',
            owner: 'Sample Finance',
            priority: 'Normal',
            status: 'Resolved',
          },
        ],
        projects: [
          { id: 'DEMO-T1', name: 'Review payment cases', owner: 'Sample Finance', status: 'Open' },
          {
            id: 'DEMO-T2',
            name: 'Prepare workshop agenda',
            owner: 'Sample Coaching',
            status: 'Open',
          },
          {
            id: 'DEMO-T3',
            name: 'Review approved SOPs',
            owner: 'Sample Operations',
            status: 'Completed',
          },
          {
            id: 'DEMO-T4',
            name: 'Check source access',
            owner: 'Sample Operations',
            status: 'Open',
          },
        ],
      },
    };
    seedPresentation({
      run(input) {
        if (input.action === 'payment-event')
          state.events.push({
            ...validatePaymentEvent(input),
            occurred_at: new Date(
              Date.now() - 86400000 + state.events.length * 60000,
            ).toISOString(),
          });
        if (input.action === 'knowledge-save')
          state.knowledge.push({
            ...input,
            questions: input.questions.split('\n'),
            id: `configured-sample-${state.knowledge.length}`,
          });
      },
    });
    return state;
  }
  let state = fresh();
  let storageWarning = storage
    ? ''
    : 'Browser storage unavailable. Changes last only for this page session.';
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || 'null');
    if (
      saved &&
      Array.isArray(saved.events) &&
      saved.records &&
      saved.knowledge &&
      saved.activity
    ) {
      paymentProjection(saved.events);
      state = saved;
    }
  } catch {
    storageWarning = 'Stored sample data could not be loaded; starting a fresh sample session.';
  }
  function persist() {
    try {
      storage?.setItem(KEY, JSON.stringify(state));
    } catch {
      storageWarning = 'Browser storage unavailable. Changes last only for this page session.';
    }
  }
  function log(message) {
    state.activity.unshift({
      message,
      created_at: new Date().toISOString(),
      channel: 'Sample internal inbox',
      delivery: 'Local only — no message sent',
    });
    state.updated = new Date().toISOString();
    persist();
  }
  const app = {
    async run(input) {
      if (input.action === 'sample-reset') {
        state = fresh();
        storageWarning = '';
        persist();
        return { reset: true };
      }
      if (input.action === 'sample-outage') {
        state.unavailable = Boolean(input.unavailable);
        persist();
        return { unavailable: state.unavailable };
      }
      if (state.unavailable)
        throw new Error(
          'Simulated sample source outage. Data is unavailable; restore the source to continue.',
        );
      switch (input.action) {
        case 'dashboard': {
          const p = paymentProjection(state.events);
          const d = makeDashboard({});
          const r = state.records;
          d.sample_workspace = true;
          d.time = state.updated;
          d.storage_warning = storageWarning;
          d.finance = paymentFinance(p);
          d.finance.data_mode = 'SAMPLE USD — fictional transactions';
          d.sections = {
            revenue: 'SAMPLE · Recorded full-invoice collections in USD',
            members: `SAMPLE · ${r.members.filter((m) => m.access === 'Active').length} active · ${r.members.filter((m) => m.access === 'Active' && m.plan === 'Paid plan').length} paying members`,
            coaching: `SAMPLE · ${r.coaching.filter((x) => x.status === 'Scheduled').length} scheduled · ${r.coaching.filter((x) => x.status === 'Completed').length} completed sessions`,
            events: `SAMPLE · ${r.events.length} upcoming events · ${r.events.reduce((n, x) => n + x.registrations, 0)} registrations`,
            support: `SAMPLE · ${r.support.filter((x) => x.status === 'Open').length} open · ${r.support.filter((x) => x.status === 'Resolved').length} resolved requests`,
            projects: `SAMPLE · ${r.projects.filter((x) => x.status === 'Open').length} open · ${r.projects.filter((x) => x.status === 'Completed').length} completed tasks`,
          };
          d.cases = p.cases;
          d.notifications = [
            ...state.activity,
            ...p.notifications.map((n) => ({ ...n, delivery: 'Local only — no message sent' })),
          ];
          d.records = clone(r);
          d.sources.push({
            source: 'Sample workspace',
            status: 'sample_only',
            last_success: state.updated,
            details:
              'Fictional fixtures. Changes are stored in this browser only; not shared with teammates.',
          });
          return d;
        }
        case 'ask': {
          const answer = searchKnowledge(input.question, state.knowledge);
          if (!answer.grounded) {
            (state.gaps ??= []).unshift({
              question: input.question,
              status: 'not_found',
              logged_at: new Date().toISOString(),
            });
            persist();
            answer.logged = true;
          }
          return answer;
        }
        case 'knowledge-list':
          return {
            can_manage: true,
            sections: clone(state.knowledge),
            gaps: clone(state.gaps || []),
            mode: 'Sample library · use fictional records only',
          };
        case 'knowledge-save': {
          const id = crypto.randomUUID();
          state.knowledge.push({ ...validateSection(input), id });
          persist();
          return { id };
        }
        case 'knowledge-approve':
        case 'knowledge-delete':
        case 'knowledge-update': {
          const row = state.knowledge.find((r) => r.id === input.id);
          if (!row) throw Error('Invalid source ID');
          if (input.action === 'knowledge-delete')
            state.knowledge = state.knowledge.filter((r) => r.id !== input.id);
          else if (input.action === 'knowledge-update')
            Object.assign(row, validateSection(input), { approved: false });
          else row.approved = input.approved === true;
          persist();
          return { id: input.id };
        }
        case 'launch-list':
          return {
            can_manage: true,
            rows: clone(
              (state.launches ??= [
                {
                  id: 'demo-launch-1',
                  name: 'Sample workshop',
                  owner: 'Sample Operations',
                  start: '2026-11-01',
                  end: '2026-11-12',
                  phase: 'Promotion',
                  leads: 200,
                  registrations: 80,
                  attendees: 60,
                  buyers: 6,
                  units: 6,
                  price: 25000,
                  refunds: 0,
                  cost: 30000,
                  goal: 200000,
                },
              ]),
            ),
          };
        case 'launch-save': {
          const row = validateLaunch(input);
          const rows = (state.launches ??= []);
          if (input.id) {
            const prev = rows.find((r) => r.id === input.id);
            if (!prev) throw Error('Invalid launch ID');
            Object.assign(prev, row);
          } else rows.push({ ...row, id: crypto.randomUUID() });
          persist();
          return { saved: true };
        }
        case 'asana-refresh':
          state.updated = new Date().toISOString();
          persist();
          return {
            status: 'sample_only',
            details: 'Sample tasks refreshed. No Asana request was made.',
          };
        case 'sample-complete': {
          if (!['coaching', 'support', 'projects'].includes(input.group))
            throw new Error('Invalid sample record group');
          const row = state.records[input.group].find((x) => x.id === input.id);
          if (!row) throw new Error('Invalid sample record');
          const status = input.group === 'support' ? 'Resolved' : 'Completed';
          if (row.status !== status) {
            row.status = status;
            log(`${row.id}: ${row.name} → ${status}`);
          }
          return { status };
        }
        case 'payment-event': {
          const event = validatePaymentEvent(input);
          const previous = state.events.find((x) => x.event_id === event.event_id);
          const next = { ...event, occurred_at: previous?.occurred_at || new Date().toISOString() };
          const projected = paymentProjection([...state.events, next]);
          if (!previous) {
            state.events.push(next);
            log(`Sample payment event recorded: ${event.invoice_id} · ${event.event_type}`);
          }
          return {
            duplicate: Boolean(previous),
            case_status:
              projected.cases.find((x) => x.invoice_id === event.invoice_id)?.status || 'paid',
            notification: 'Recorded in sample internal inbox only',
            mode: 'sample',
          };
        }
        default:
          throw new Error(
            'This action is unavailable in the sample workspace. Company data and live integrations are not accessed.',
          );
      }
    },
  };
  persist();
  return app;
}
