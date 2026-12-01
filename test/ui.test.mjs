import { createLaunchCalendar } from '../src/calendar.js';
import { launchFields, launchMetrics } from '../base44/functions/command-center/launches.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { JSDOM } from 'jsdom';
import { createSampleStore } from '../src/sample-store.js';
import { displayMetric } from '../src/payment-display.js';

for (const presentation of [false, true, 'hosted-sample']) {
  test(`local UI (${presentation ? 'presentation' : 'empty trial'}) starts and answers approved sources through its form`, async () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const dir = await mkdtemp(join(tmpdir(), 'sywtc-ui-'));
    const port = 20000 + (process.pid % 20000);
    const url = `http://127.0.0.1:${port}`;
    const server = spawn(
      process.execPath,
      ['demo/server.mjs', ...(presentation === true ? ['--presentation'] : [])],
      {
        cwd: root,
        env: { ...process.env, PORT: String(port), SYWTC_DEMO_DB: join(dir, 'test.sqlite') },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let dom;
    const waitFor = async (predicate) => {
      for (let i = 0; i < 150; i++) {
        if (await predicate()) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error('UI did not reach expected state');
    };
    try {
      await waitFor(async () => {
        try {
          return (await fetch(url)).ok;
        } catch {
          return false;
        }
      });
      let html = await (await fetch(url)).text();
      if (presentation === 'hosted-sample')
        html = html.replace('<meta name="sywtc-mode" content="local-demo">', '');
      dom = new JSDOM(html, { url, runScripts: 'dangerously' });
      const { window } = dom;
      const el = (id) => window.document.getElementById(id);
      assert.equal(
        Boolean(window.document.querySelector('meta[name="sywtc-mode"]')),
        presentation !== 'hosted-sample',
      );
      let asks = 0;
      let offline = false;
      window.fetch = async (path, options) => {
        if (JSON.parse(options.body).action === 'ask') {
          asks++;
          if (offline) throw new Error('Test connection unavailable');
        }
        return fetch(new URL(path, url), options);
      };
      window.createLaunchCalendar = createLaunchCalendar;
      window.displayMetric = displayMetric;
      window.launchFields = launchFields;
      window.launchMetrics = launchMetrics;
      window.APP_MODE = 'sample';
      window.createSampleStore = createSampleStore;
      const script = (await readFile(join(root, 'src/main.js'), 'utf8'))
        .replace(
          "import { launchFields, launchMetrics } from '../base44/functions/command-center/launches.js';",
          '',
        )
        .replace("import { createLaunchCalendar } from './calendar.js';", '')
        .replace("import { APP_MODE } from './app-mode.js';", '')
        .replace("import { createSampleStore } from './sample-store.js';", '')
        .replace("import { displayMetric } from './payment-display.js';", '')
        .replaceAll('import.meta.env.VITE_BASE44_APP_ID', 'undefined');
      window.eval(script);
      await waitFor(() => el('knowledgeStatus').textContent.includes('approved sections'));
      await waitFor(() => el('financialDefinitions').textContent.includes('USD-DEMO-v1'));
      assert.equal(el('error').textContent, '');
      if (presentation === 'hosted-sample') {
        assert.match(el('modeNotice').textContent, /SAMPLE WORKSPACE/);
        assert.match(el('metrics').textContent, /5,740/);
        assert.equal(el('knowledgeAdmin').hidden, false);
        el('question').value = 'What should I do after a failed payment?';
        await window.ask();
        assert.match(el('reply').textContent, /FICTIONAL DEMO PLAYBOOK/);
        assert.equal(asks, 0);
        // The viewport moves independently of the URL when the user scrolls.
        Object.defineProperty(window.document.documentElement, 'scrollHeight', {value:4000});
        window.requestAnimationFrame = callback => callback();
        for (const link of window.document.querySelectorAll('nav a')) {
          el(link.hash.slice(1)).getBoundingClientRect = () => ({height:300, top:link.hash==='#launches'?50:800});
        }
        window.dispatchEvent(new window.Event('scroll'));
        assert.equal(window.document.querySelector('nav [aria-current]').hash,'#launches');
        el('chatToggle').click();
        assert.ok(el('chatDock').contains(el('question')));
        el('reply').querySelector('a[data-source]').click();
        await waitFor(() => el('knowledgeList').querySelector('details[open]'));
        assert.equal(el('chatDock').hidden, true);
        const editLaunch = el('launchRows').querySelector('button[data-launch]');
        editLaunch.click();
        el('launchForm').elements.namedItem('buyers').value = '12';
        el('launchForm').dispatchEvent(new window.Event('submit', { cancelable: true }));
        await waitFor(() => el('launchRows').textContent.includes('20.0%'));
        window.confirm = () => true;
        while (el('knowledgeList').querySelector('[data-delete]')) {
          const old = el('knowledgeList').children.length;
          el('knowledgeList').querySelector('[data-delete]').click();
          await waitFor(() => el('knowledgeList').children.length < old);
        }
        el('question').value = 'Who approves credits?';
        await window.ask();
        assert.match(el('reply').textContent, /logged/i);
        assert.match(el('gapList').textContent, /Who approves credits/);
        el('cases').querySelector('[data-recover="INV-DEMO-004"]').click();
        await waitFor(() => el('metrics').textContent.includes('6,230'));
        el('recordGroup').value = 'projects';
        el('recordGroup').dispatchEvent(new window.Event('change'));
        el('recordList').querySelector('button[data-complete]').click();
        await waitFor(() => el('sections').textContent.includes('2 open · 2 completed tasks'));
        el('sampleOutage').click();
        await waitFor(() => el('error').textContent.includes('outage'));
        assert.equal(el('metrics').textContent, 'Unavailable');
        el('sampleRestore').click();
        await waitFor(() => el('metrics').textContent.includes('6,230'));
        window.confirm = () => true;
        el('sampleReset').click();
        await waitFor(() => el('metrics').textContent.includes('5,740'));
        return;
      }
      if (presentation === true) {
        assert.match(el('modeNotice').textContent, /Fictional data/);
        assert.match(el('metrics').textContent, /5,740/);
      }
      await window.ask();
      assert.equal(asks, 0);
      assert.match(el('reply').textContent, /Enter a question/);
      for (const [id, value] of Object.entries({
        sopDocument: 'Synthetic UI test',
        sopSection: 'Test procedure',
        sopVersion: 'v1',
        sopContent:
          'For the synthetic zebra procedure, contact the test owner. <img src=x onerror="window.leaked=true">',
        sopQuestions: 'What is the synthetic zebra procedure?',
      }))
        el(id).value = value;
      el('sopApproved').checked = true;
      await window.saveKnowledge();
      el('question').value = 'What is the synthetic zebra procedure?';
      el('question').dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      window.ask();
      await waitFor(() => !el('askButton').disabled);
      assert.equal(asks, 1);
      assert.match(el('reply').textContent, /contact the test owner/);
      assert.match(el('reply').textContent, /Synthetic UI test/);
      assert.equal(el('reply').querySelector('img'), null);
      assert.equal(window.leaked, undefined);
      const withdraw = el('knowledgeList').querySelector('button[data-approved="false"]');
      assert.ok(withdraw);
      withdraw.click();
      await waitFor(() => el('knowledgeList').textContent.includes('Draft'));
      await window.ask();
      assert.equal(el('reply').querySelector('.citation'), null);
      el('question').value = 'Unlisted interplanetary refund approval policy?';
      await window.ask();
      assert.equal(el('reply').querySelector('.citation'), null);
      offline = true;
      await window.ask();
      assert.match(el('reply').textContent, /Test connection unavailable/);
      assert.equal(el('askButton').disabled, false);
      assert.equal(el('reply').getAttribute('aria-busy'), 'false');
    } finally {
      dom?.window.close();
      if (server.exitCode === null) {
        const ended = once(server, 'exit');
        server.kill();
        await ended;
      }
      await rm(dir, { recursive: true, force: true });
    }
  });
}
