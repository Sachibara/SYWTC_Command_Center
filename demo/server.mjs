import { validateLaunch } from '../base44/functions/command-center/launches.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { makeDashboard, validatePaymentEvent } from '../base44/functions/command-center/logic.js';

import { searchKnowledge, validateSection } from '../base44/functions/command-center/knowledge.js';
import { paymentProjection, paymentFinance } from '../base44/functions/command-center/payments.js';
import { sampleSections, seedPresentation } from './presentation.js';

const section = {
  id: 'trial-brief',
  approved: true,
  version: 'Trial brief',
  approved_by: 'Supplied trial material',
  document: 'SYWTC AI Engineer | 7-Day Trial',
  section: 'What we mean by the numbers',
  questions: ['What is a failed payment?', 'How does the brief define a failed payment?'],
  content:
    'A payment attempt failed when the charge did not go through. Track disputes separately.',
};

export function createDemo(filename, { presentation = false } = {}) {
  const db = new DatabaseSync(filename);
  db.exec(
    'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, payload TEXT NOT NULL, time TEXT NOT NULL);',
  );
  db.exec('CREATE TABLE IF NOT EXISTS knowledge (id TEXT PRIMARY KEY, payload TEXT NOT NULL);');
  db.exec(
    'CREATE TABLE IF NOT EXISTS gaps (question TEXT, logged_at TEXT); CREATE TABLE IF NOT EXISTS launches (id TEXT PRIMARY KEY, data TEXT NOT NULL)',
  );
  function paymentRows() {
    return db
      .prepare('SELECT payload,time FROM events ORDER BY rowid')
      .all()
      .map((r) => ({ ...JSON.parse(r.payload), occurred_at: r.time }));
  }
  function sections() {
    return [
      section,
      ...db
        .prepare('SELECT id,payload FROM knowledge ORDER BY rowid DESC')
        .all()
        .map((r) => ({ id: r.id, ...JSON.parse(r.payload) })),
    ];
  }
  function dashboard() {
    const projection = paymentProjection(paymentRows());
    const d = makeDashboard({});
    d.cases = projection.cases;
    d.notifications = projection.notifications;
    d.sections.revenue = 'Sample full-invoice payments grouped by currency, all stored history';
    d.finance = paymentFinance(projection);
    if (presentation) {
      Object.assign(d.sections, sampleSections);
      d.presentation = true;
      d.finance.data_mode = 'FICTIONAL DEMO — not company financial results';
    }
    d.sources.push({
      source: 'Local trial database',
      status: 'connected',
      last_success: d.time,
      last_attempt: d.time,
      details: 'Synthetic events only. Latest event: ' + (projection.last_event_at || 'none'),
    });
    return d;
  }
  return {
    close: () => db.close(),
    run(input) {
      switch (input.action) {
        case 'dashboard':
          return dashboard();
        case 'ask': {
          const answer = searchKnowledge(input.question, sections());
          if (!answer.grounded) {
            db.prepare('INSERT INTO gaps VALUES (?,?)').run(
              input.question,
              new Date().toISOString(),
            );
            answer.logged = true;
          }
          return answer;
        }
        case 'knowledge-delete': {
          if (!db.prepare('DELETE FROM knowledge WHERE id=?').run(input.id).changes)
            throw Error('Invalid source ID');
          return { deleted: true };
        }
        case 'launch-list':
          return {
            can_manage: true,
            rows: db
              .prepare('SELECT * FROM launches')
              .all()
              .map((r) => ({ ...JSON.parse(r.data), id: r.id })),
          };
        case 'launch-save': {
          const row = validateLaunch(input),
            id = input.id || crypto.randomUUID();
          db.prepare(
            'INSERT INTO launches VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
          ).run(id, JSON.stringify(row));
          return { id };
        }
        case 'knowledge-list':
          return {
            can_manage: true,
            gaps: db
              .prepare('SELECT question, logged_at FROM gaps ORDER BY rowid DESC LIMIT 100')
              .all(),
            sections: sections(),
            mode: 'Local demonstration',
          };
        case 'knowledge-save': {
          const data = {
            ...validateSection(input),
            approved_by: input.approved ? 'Local demo administrator' : '',
            updated_at: new Date().toISOString(),
          };
          const id = crypto.randomUUID();
          db.prepare('INSERT INTO knowledge VALUES (?,?)').run(id, JSON.stringify(data));
          return { id };
        }
        case 'knowledge-update': {
          const row = db.prepare('SELECT payload FROM knowledge WHERE id=?').get(input.id);
          if (!row) throw new Error('Invalid section ID');
          const data = {
            ...validateSection(input),
            approved: false,
            approved_by: '',
            updated_at: new Date().toISOString(),
          };
          db.prepare('UPDATE knowledge SET payload=? WHERE id=?').run(
            JSON.stringify(data),
            input.id,
          );
          return { id: input.id, approved: false };
        }
        case 'knowledge-approve': {
          const row = db.prepare('SELECT payload FROM knowledge WHERE id=?').get(input.id);
          if (!row) throw new Error('Invalid section ID');
          const data = {
            ...JSON.parse(row.payload),
            approved: input.approved === true,
            updated_at: new Date().toISOString(),
            approved_by: input.approved ? 'Local demo administrator' : '',
          };
          db.prepare('UPDATE knowledge SET payload=? WHERE id=?').run(
            JSON.stringify(data),
            input.id,
          );
          return { id: input.id, approved: data.approved };
        }
        case 'asana-refresh':
          return { status: 'not_configured', details: 'Asana access is pending.' };
        case 'payment-event': {
          const event = validatePaymentEvent(input),
            payload = JSON.stringify(event);
          db.exec('BEGIN IMMEDIATE');
          try {
            const previous = db
              .prepare('SELECT payload,time FROM events WHERE id=?')
              .get(event.event_id);
            if (previous && JSON.stringify(JSON.parse(previous.payload)) !== payload)
              throw new Error('Event ID already belongs to a different payment event');
            const time = previous?.time || new Date().toISOString();
            const projection = paymentProjection([
              ...paymentRows(),
              { ...event, occurred_at: time },
            ]);
            db.prepare('INSERT OR IGNORE INTO events VALUES (?,?,?)').run(
              event.event_id,
              payload,
              time,
            );
            db.exec('COMMIT');
            return {
              duplicate: Boolean(previous),
              mode: 'sample',
              event_id: event.event_id,
              case_status:
                projection.cases.find((c) => c.invoice_id === event.invoice_id)?.status || 'paid',
              notification: projection.notifications.some((n) => n.event_id === event.event_id)
                ? 'internal_only'
                : 'no_transition',
            };
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        }
        default:
          throw new Error('Unsupported action');
      }
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const presentation = process.argv.includes('--presentation');
  // Presentation data is intentionally isolated and resets on restart.
  const demo = createDemo(
    presentation ? ':memory:' : process.env.SYWTC_DEMO_DB || 'trial-demo.sqlite',
    { presentation },
  );
  if (presentation) seedPresentation(demo);
  const port = Number(process.env.PORT || 4173);
  http
    .createServer(async (req, res) => {
      try {
        if (req.method === 'POST' && req.url === '/demo-api') {
          const origin = req.headers.origin;
          const localHosts = ['127.0.0.1:' + port, 'localhost:' + port];
          const domain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev';
          const forwarded =
            process.env.CODESPACE_NAME && process.env.CODESPACE_NAME + '-' + port + '.' + domain;
          const hostAllowed =
            localHosts.includes(req.headers.host) || req.headers.host === forwarded;
          const originAllowed =
            !origin ||
            localHosts.some((h) => origin === 'http://' + h) ||
            (forwarded && origin === 'https://' + forwarded);
          if (
            !hostAllowed ||
            !originAllowed ||
            req.headers['content-type'] !== 'application/json'
          ) {
            res
              .writeHead(403, { 'Content-Type': 'application/json' })
              .end(JSON.stringify({ error: 'Request origin or content type rejected.' }));
            return;
          }
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 32000) throw new Error('Input too large');
          }
          const output = demo.run(JSON.parse(raw));
          res
            .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify(output));
          return;
        }
        const fonts = [
          'poppins-latin-300-normal.woff2',
          'poppins-latin-400-normal.woff2',
          'poppins-latin-500-normal.woff2',
          'poppins-latin-600-normal.woff2',
          'poppins-latin-700-normal.woff2',
          'bebas-neue-latin-400-normal.woff2',
        ];
        const brandImages = ['/brand/buildings.webp', '/brand/sywtc-logo.webp'];
        const fontPaths = [...fonts.map(name => '/fonts/' + name), '/brand/barlow.woff2', '/brand/big-shoulders-display.woff2'];
        if (req.method === 'GET' && (brandImages.includes(req.url) || fontPaths.includes(req.url))) {
          const bytes = await readFile(new URL('../public' + req.url, import.meta.url));
          res.writeHead(200, {
            'Content-Type': brandImages.includes(req.url) ? 'image/webp' : 'font/woff2',
            'Cache-Control': 'public, max-age=86400',
          }).end(bytes);
          return;
        }
        const assets = {
          '/src/calendar.js': ['../src/calendar.js', 'text/javascript'],
          '/src/app-mode.js': ['../src/app-mode.js', 'text/javascript'],
          '/src/sample-store.js': ['../src/sample-store.js', 'text/javascript'],
          '/demo/presentation.js': ['./presentation.js', 'text/javascript'],
          ...Object.fromEntries(
            ['logic', 'payments', 'knowledge', 'financial-assumptions', 'launches'].map((name) => [
              '/base44/functions/command-center/' + name + '.js',
              ['../base44/functions/command-center/' + name + '.js', 'text/javascript'],
            ]),
          ),
          '/src/dashboard.css': ['../src/dashboard.css', 'text/css'],
          '/': ['../index.html', 'text/html'],
          '/src/payment-display.js': ['../src/payment-display.js', 'text/javascript'],
          '/src/main.js': ['../src/main.js', 'text/javascript'],
        };
        if (req.method !== 'GET' || !Object.hasOwn(assets, req.url)) {
          res.writeHead(404).end();
          return;
        }
        const [path, type] = assets[req.url];
        let content = await readFile(new URL(path, import.meta.url), 'utf8');
        if (req.url === '/')
          content = content.replace(
            /<head\b[^>]*>/i,
            '$&<meta name="sywtc-mode" content="local-demo">',
          );
        res.writeHead(200, { 'Content-Type': type }).end(content);
      } catch (error) {
        const invalid =
          /must be|Unsupported|different payment|Input too large/.test(error.message) ||
          error instanceof SyntaxError;
        res
          .writeHead(invalid ? 400 : 503, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ error: invalid ? error.message : 'Trial data unavailable' }));
      }
    })
    .listen(port, '127.0.0.1', () =>
      console.log('Local sample dashboard: http://127.0.0.1:' + port),
    );
}
