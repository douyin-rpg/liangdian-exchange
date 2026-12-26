import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

export async function openBrowser({
  port = 9412,
  width = 1440,
  height = 1000,
  profileName = 'research',
  headless = true,
  // Product behaviour defaults first-time visitors to English. Existing smoke
  // suites assert Chinese copy, so they enter the app with zh-CN already saved.
  localeSeed = 'zh-CN',
} = {}) {
  const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));
  if (!chromePath) throw new Error('Chrome/Edge not found');
  const profileDir = path.join(os.tmpdir(), `lumen-${profileName}-${process.pid}-${Date.now()}`);
  mkdirSync(profileDir, { recursive: true });
  const child = spawn(chromePath, [
    ...(headless ? ['--headless=new'] : []), '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--disable-extensions', '--disable-background-networking', '--disable-sync', '--metrics-recording-only',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--lang=zh-CN', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let version = null;
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) throw new Error(`browser exited ${child.exitCode}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) { version = await res.json(); break; }
    } catch { /* keep polling */ }
    await sleep(100);
  }
  if (!version) throw new Error('browser debug port timeout');
  const targetRes = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  if (!targetRes.ok) throw new Error(`new tab failed: ${targetRes.status}`);
  const target = await targetRes.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ws open timeout')), 10000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('ws error')); }, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const handlers = new Map();
  ws.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString()); } catch { return; }
    if (msg.id) {
      const waiter = pending.get(msg.id);
      if (!waiter) return;
      pending.delete(msg.id);
      clearTimeout(waiter.timer);
      if (msg.error) waiter.reject(new Error(`${waiter.method}: ${msg.error.message || JSON.stringify(msg.error)}`));
      else waiter.resolve(msg.result || {});
      return;
    }
    for (const h of handlers.get(msg.method) || []) { try { h(msg.params || {}); } catch { /* ignore */ } }
  });
  ws.addEventListener('close', () => {
    for (const waiter of pending.values()) { clearTimeout(waiter.timer); waiter.reject(new Error('CDP closed')); }
    pending.clear();
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new Error(`CDP not connected: ${method}`));
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 30000);
    pending.set(id, { resolve, reject, timer, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const on = (method, fn) => { const list = handlers.get(method) || []; list.push(fn); handlers.set(method, list); };
  await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Network.enable'), send('Log.enable')]);
  if (localeSeed) {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { if (!localStorage.getItem('lumen_locale')) localStorage.setItem('lumen_locale', ${JSON.stringify(localeSeed)}); } catch {}`,
    });
  }
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const js = async (expression, userGesture = true) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'evaluation failed');
    return res.result?.value;
  };
  const goto = async (url, waitMs = 4000) => {
    await send('Page.navigate', { url });
    await sleep(waitMs);
  };
  const screenshot = async (file, { fullPage = false } = {}) => {
    let params = { format: 'png', captureBeyondViewport: fullPage };
    if (fullPage) {
      const metrics = await send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize;
      params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
    }
    const result = await send('Page.captureScreenshot', params);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(result.data, 'base64'));
  };
  const close = async () => {
    try { ws.close(); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
    await sleep(300);
  };
  return { send, on, js, goto, screenshot, close, child, version, profileDir };
}
