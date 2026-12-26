import { openBrowser, sleep } from '../scripts/lib/cdp-client.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';

const BASE = 'http://127.0.0.1:4317';
const OUT = path.resolve('artifacts/pwa');
const result = { ok: false, checks: [], serverPidBefore: null, serverPidAfter: null };

function claim(name, ok, detail = '') {
  result.checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 200) : ''}`);
}

async function waitHealth(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return await r.json();
    } catch {}
    await sleep(800);
  }
  return null;
}

let b;
let serverStopped = false;
try {
  result.serverPidBefore = Number(readFileSync('logs/server.pid', 'utf8').trim());
  b = await openBrowser({ port: 9461, width: 1280, height: 900, profileName: 'pwa-offline' });
  const errors = [];
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.text || 'exception'));
  await b.goto(`${BASE}/download?offline-prewarm=${Date.now()}`, 2400);
  const swReady = await b.js(`Promise.race([navigator.serviceWorker.ready.then(() => true).catch(() => false), new Promise(r => setTimeout(() => r(false), 15000))])`);
  claim('service worker ready before outage', swReady === true, swReady);
  await b.goto(`${BASE}/download?offline-controlled=${Date.now()}`, 1900);
  const controlled = await b.js(`(async () => ({ controller: Boolean(navigator.serviceWorker.controller), caches: await caches.keys(), path: location.pathname }))()`);
  claim('download page controlled by service worker', controlled.controller === true && controlled.caches.includes('lumen-shell-v2'), JSON.stringify(controlled));
  await b.screenshot(path.join(OUT, 'pwa-online-before-outage.png'));

  // Simulate a real outage: stop the local server, not just CDP network conditions.
  process.kill(result.serverPidBefore);
  serverStopped = true;
  await sleep(2200);
  const offlineUrl = `${BASE}/offline-probe-${Date.now()}`;
  await b.send('Page.navigate', { url: offlineUrl });
  await sleep(2600);
  const off = await b.js(`({ title: document.title, text: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220), path: location.pathname, ready: document.readyState })`);
  console.log('OFFLINE', JSON.stringify(off));
  await b.screenshot(path.join(OUT, 'offline-page.png'));
  claim('unknown navigation while server is down gets offline page', /离线|offline/i.test(off.title + ' ' + off.text) && off.path === new URL(offlineUrl).pathname, JSON.stringify(off));
  await b.close(); b = null;

  // Bring the same server back for the rest of the session.
  const child = spawn(process.execPath, ['server/src/index.js'], {
    cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: 'ignore',
  });
  child.unref();
  const health = await waitHealth(45000);
  result.serverPidAfter = health ? Number(readFileSync('logs/server.pid', 'utf8').trim()) : null;
  claim('server restarted and healthy after offline check', Boolean(health?.ok), health ? JSON.stringify(health) : 'no health response');
  result.ok = result.checks.every((c) => c.ok);
  result.errors = errors;
  writeFileSync(path.join(OUT, 'offline-report.json'), JSON.stringify(result, null, 2));
  console.log(`RESULT ${result.checks.filter((c) => c.ok).length} passed / ${result.checks.filter((c) => !c.ok).length} failed`);
  process.exit(result.ok ? 0 : 2);
} catch (e) {
  console.error('OFFLINE CHECK ERROR', e?.stack || e);
  result.error = String(e?.stack || e);
  writeFileSync(path.join(OUT, 'offline-report.json'), JSON.stringify(result, null, 2));
  if (b) { try { await b.close(); } catch {} }
  // Never leave the server down after a failed test.
  if (serverStopped) {
    const child = spawn(process.execPath, ['server/src/index.js'], { cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: 'ignore' });
    child.unref();
    await waitHealth(45000);
  }
  process.exit(2);
}
