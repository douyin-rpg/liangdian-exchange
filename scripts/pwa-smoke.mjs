import { openBrowser, sleep } from '../scripts/lib/cdp-client.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:4317';
const OUT = path.resolve('artifacts/pwa');
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 280) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 160) : ''}`);
}
function attach(b, errors, failed) {
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
  b.on('Log.entryAdded', (p) => { if (p.entry?.level === 'error') errors.push(p.entry.text || 'log error'); });
  b.on('Network.responseReceived', (p) => { if (p.response?.status >= 400) failed.push(`${p.response.status} ${p.response.url}`); });
}
async function waitSw(b, ms = 8000) {
  return b.js(`Promise.race([navigator.serviceWorker.ready.then(() => true).catch(() => false), new Promise(r => setTimeout(() => r(false), ${ms}))])`);
}

const http = {};
for (const p of ['/download', '/install', '/manifest.webmanifest', '/sw.js', '/offline.html', '/assets/app/icon-192.png', '/assets/app/icon-512.png', '/assets/app/icon-maskable-512.png', '/assets/app/apple-touch-icon.png', '/styles-official.css', '/js/official.js', '/js/pwa.js']) {
  const r = await fetch(BASE + p);
  http[p] = { status: r.status, type: r.headers.get('content-type'), len: (await r.arrayBuffer()).byteLength };
}
check('HTTP /download 200 HTML', http['/download'].status === 200 && /text\/html/.test(http['/download'].type), JSON.stringify(http['/download']));
check('HTTP /install 200 HTML', http['/install'].status === 200 && /text\/html/.test(http['/install'].type), JSON.stringify(http['/install']));
check('HTTP manifest MIME + JSON', http['/manifest.webmanifest'].status === 200 && /application\/manifest\+json/.test(http['/manifest.webmanifest'].type) && await fetch(BASE + '/manifest.webmanifest').then((r) => r.json().then((j) => Boolean(j.icons?.length && j.start_url))).catch(() => false), JSON.stringify(http['/manifest.webmanifest']));
check('HTTP all PWA assets 200', ['/sw.js', '/offline.html', '/assets/app/icon-192.png', '/assets/app/icon-512.png', '/assets/app/icon-maskable-512.png', '/assets/app/apple-touch-icon.png', '/styles-official.css', '/js/official.js', '/js/pwa.js'].every((p) => http[p].status === 200), JSON.stringify(http));
const rootHtml = await fetch(BASE + '/').then((r) => r.text());
check('Landing links manifest', /<link[^>]+rel=["']manifest["'][^>]*href=["']\/manifest\.webmanifest["']/i.test(rootHtml) || /manifest\.webmanifest/.test(rootHtml));
check('Landing loads pwa import', rootHtml.includes('/js/main.js'));

// --- desktop official install page ---
const dErrors = [], dFailed = [];
const d = await openBrowser({ port: 9451, width: 1440, height: 1000, profileName: 'pwa-desktop' });
attach(d, dErrors, dFailed);
await d.goto(`${BASE}/download?pwa=${Date.now()}`, 2600);
const desk = await d.js(`(() => {
  const h = document.querySelector('h1');
  const q = (s) => document.querySelector(s);
  const cards = [...document.querySelectorAll('[data-platform-card]')].map(c => c.dataset.platformCard);
  return {
    title: document.title, h1: h?.innerText, h1size: h ? getComputedStyle(h).fontSize : '',
    manifest: q('link[rel="manifest"]')?.getAttribute('href'), theme: q('meta[name="theme-color"]')?.content,
    platform: document.documentElement.dataset.detectedPlatform,
    detected: q('[data-detected-device]')?.textContent,
    hint: q('[data-install-state]')?.textContent,
    current: q('.is-current')?.dataset.platformCard || null,
    cards, label: q('[data-install-label]')?.textContent,
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
    installButtons: document.querySelectorAll('[data-install-app]').length,
    official: Boolean(window.__lumenOfficial),
    script: q('script[type="module"]')?.getAttribute('src'),
    sections: [...document.querySelectorAll('section[id], div[id]')].map(n => n.id).filter(Boolean).slice(0, 30),
    cjk: [...new Set(document.body.innerText.match(/[\u3400-\u9fff]/g) || [])].join(''),
  };
})()`);
console.log('DESKTOP', JSON.stringify(desk));
check('desktop official page loaded in English', desk.title.includes('Lumen') && /home screen/i.test(desk.title) && desk.h1?.includes('See clearly') && desk.official && desk.cjk === '', `${desk.title} / cjk=${desk.cjk}`);
check('desktop platform detected', desk.platform === 'desktop' && desk.cards.length === 3, `${desk.platform} ${desk.cards}`);
check('desktop width clean', desk.scrollWidth === desk.width && desk.width === 1440, `${desk.scrollWidth}/${desk.width}`);
check('desktop install controls', desk.installButtons >= 3 && desk.script?.includes('/js/official.js'), `buttons=${desk.installButtons}`);
await d.screenshot(path.join(OUT, 'download-desktop-fold.png'));
await d.screenshot(path.join(OUT, 'download-desktop-full.png'), { fullPage: true });

const uaChecks = await d.js(`(() => {
  const f = window.__lumenOfficial?.detectPlatform;
  if (!f) return null;
  return {
    ios: f('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15', 5),
    ipad: f('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15', 5),
    android: f('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36', 5),
    harmony: f('Mozilla/5.0 (Linux; Android 12; HarmonyOS; ALG-AL10; HMSCore 6.13) AppleWebKit/537.36 Chrome/114 Mobile Safari/537.36', 5),
    desktop: f('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 0),
    normalMac: f('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36', 0),
  };
})()`);
console.log('UA', JSON.stringify(uaChecks));
check('UA detection all platforms', uaChecks?.ios === 'ios' && uaChecks?.ipad === 'ios' && uaChecks?.android === 'android' && uaChecks?.harmony === 'harmony' && uaChecks?.desktop === 'desktop' && uaChecks?.normalMac === 'desktop', JSON.stringify(uaChecks));

// Native install prompt path, simulated with a spec-shaped event.
const promptTest = await d.js(`(async () => {
  let called = false;
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = async () => { called = true; };
  e.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(e);
  const before = window.__lumenOfficial.getState();
  document.querySelector('[data-install-app]').click();
  await new Promise(r => setTimeout(r, 350));
  return { before, called, after: window.__lumenOfficial.getState(), toast: document.getElementById('official-toast')?.textContent, toastVisible: document.getElementById('official-toast')?.classList.contains('is-visible'), state: document.querySelector('[data-install-state]')?.textContent };
})()`);
console.log('PROMPT', JSON.stringify(promptTest));
check('beforeinstallprompt captured', promptTest.before.hasPrompt === true && promptTest.before.platform === 'desktop', JSON.stringify(promptTest.before));
check('install click calls native prompt', promptTest.called === true && /Installing Lumen/.test(promptTest.toast || '') && promptTest.toastVisible === true, promptTest.toast);
check('prompt consumed after choice', promptTest.after.hasPrompt === false, JSON.stringify(promptTest.after));

// Without a captured prompt, the button should send a desktop visitor to the guide.
const guideTest = await d.js(`(async () => {
  window.scrollTo(0, 0);
  const before = scrollY;
  document.querySelector('[data-install-app]').click();
  await new Promise(r => setTimeout(r, 700));
  return { before, after: scrollY, toast: document.getElementById('official-toast')?.textContent, hasPrompt: window.__lumenOfficial.getState().hasPrompt };
})()`);
console.log('GUIDE', JSON.stringify(guideTest));
check('fallback click scrolls to install guide', guideTest.after > guideTest.before && /installation steps/i.test(guideTest.toast || ''), `${guideTest.before}->${guideTest.after}`);

const swReady = await waitSw(d);
console.log('SW ready (desktop)', swReady);
await d.goto(`${BASE}/download?pwa-reload=${Date.now()}`, 1800);
const swState = await d.js(`(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  return { controller: Boolean(navigator.serviceWorker.controller), scope: reg?.scope, active: reg?.active?.state, waiting: Boolean(reg?.waiting), caches: await caches.keys(), installState: window.__lumenOfficial?.getState() };
})()`);
console.log('SWSTATE', JSON.stringify(swState));
check('service worker ready and controlling', swReady === true && swState.controller === true && swState.active === 'activated', JSON.stringify(swState));
check('offline shell precached', swState.caches.includes('lumen-shell-v2'), swState.caches.join(','));
try {
  const inst = await d.send('Page.getInstallabilityErrors');
  console.log('INSTALLABILITY', JSON.stringify(inst));
  check('Chrome installability check has no blocking errors', Array.isArray(inst.installabilityErrors) && inst.installabilityErrors.length === 0, JSON.stringify(inst.installabilityErrors));
} catch (e) { console.log('INSTALLABILITY error', e.message); }

check('desktop no JS errors', dErrors.length === 0, dErrors.join(' | '));
const noisyFailures = /\/favicon\.ico$/;
check('desktop no failed requests', dFailed.filter((u) => !noisyFailures.test(u)).length === 0, dFailed.join(' | '));
await d.close();

// --- platform emulated mobile visitors ---
const UAS = {
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  harmony: 'Mozilla/5.0 (Linux; Android 12; HarmonyOS; ALG-AL10; HMSCore 6.13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36',
};
let port = 9452;
for (const kind of ['ios', 'android', 'harmony']) {
  const errors = [], failed = [];
  const b = await openBrowser({ port: port++, width: 390, height: 844, profileName: `pwa-${kind}` });
  attach(b, errors, failed);
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.send('Emulation.setUserAgentOverride', { userAgent: UAS[kind], platform: kind === 'ios' ? 'iPhone' : kind, acceptLanguage: 'zh-CN' });
  await b.goto(`${BASE}/download?pwa=${kind}-${Date.now()}`, 2200);
  const s = await b.js(`(() => { const q = s => document.querySelector(s); return {
    platform: document.documentElement.dataset.detectedPlatform,
    detected: q('[data-detected-device]')?.textContent,
    current: q('.is-current')?.dataset.platformCard || null,
    aria: q('.is-current')?.getAttribute('aria-current') || null,
    hint: q('[data-install-state]')?.textContent,
    width: innerWidth, sw: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
  }; })()`);
  console.log(kind.toUpperCase(), JSON.stringify(s));
  check(`${kind}: detected + highlighted`, s.platform === kind && s.current === kind && s.aria === 'true' && s.width === 390 && s.sw === 390, JSON.stringify(s));
  const expected = { ios: 'Safari', android: 'Chrome', harmony: 'Huawei Browser' }[kind];
  check(`${kind}: hint reflects native prompt or platform`, (s.hint || '').includes(expected) || (s.hint || '').includes('Ready to install'), s.hint);
  await b.screenshot(path.join(OUT, `download-${kind}-top.png`));
  if (kind === 'ios') await b.screenshot(path.join(OUT, 'download-ios-full.png'), { fullPage: true });
  // Chrome may already have fired the real beforeinstallprompt. Replace it with a
  // spec-shaped prompt so the test can consume the prompt and exercise the guide path.
  const promptProbe = await b.js(`(async () => {
    const initialHasPrompt = window.__lumenOfficial.getState().hasPrompt;
    let called = false;
    const ev = new Event('beforeinstallprompt', { cancelable: true });
    ev.prompt = async () => { called = true; };
    ev.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(ev);
    const captured = window.__lumenOfficial.getState().hasPrompt;
    document.querySelector('[data-install-app]').click();
    await new Promise(r => setTimeout(r, 350));
    const afterHasPrompt = window.__lumenOfficial.getState().hasPrompt;
    const afterHint = document.querySelector('[data-install-state]')?.textContent || '';
    window.scrollTo(0, 0);
    const before = scrollY;
    document.querySelector('[data-install-app]').click();
    await new Promise(r => setTimeout(r, 700));
    return { initialHasPrompt, captured, called, afterHasPrompt, afterHint, before, afterY: scrollY, toast: document.getElementById('official-toast')?.textContent || '' };
  })()`);
  console.log(`${kind} PROMPT/GUIDE`, JSON.stringify(promptProbe));
  check(`${kind}: install prompt captured and called`, promptProbe.captured === true && promptProbe.called === true && promptProbe.afterHasPrompt === false, JSON.stringify(promptProbe));
  check(`${kind}: after prompt consumed, platform hint is shown`, (promptProbe.afterHint || '').includes(expected), promptProbe.afterHint);
  check(`${kind}: no-prompt click gives platform steps`, promptProbe.toast.includes(expected) && promptProbe.afterY > promptProbe.before, `${promptProbe.afterY}: ${promptProbe.toast}`);
  check(`${kind}: no JS errors`, errors.length === 0, errors.join(' | '));
  const badRequests = failed.filter((u) => !noisyFailures.test(u));
  check(`${kind}: no failed requests`, badRequests.length === 0, badRequests.join(' | '));
  await b.close();
}

// --- landing entry integration ---
const lErrors = [], lFailed = [];
const l = await openBrowser({ port: 9455, width: 1440, height: 1000, profileName: 'pwa-landing' });
attach(l, lErrors, lFailed);
await l.goto(`${BASE}/?pwa-landing=${Date.now()}`, 4300);
const landing = await l.js(`(() => { const a = document.querySelector('a.landing-header-install'); const foot = [...document.querySelectorAll('.landing-footer-links a')].find(x => /安装 App/.test(x.textContent)); return { count: document.querySelectorAll('a.landing-header-install').length, href: a?.getAttribute('href'), text: a?.textContent, foot: foot?.getAttribute('href'), manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href'), touch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'), h1: document.querySelector('h1')?.innerText, sw: 'serviceWorker' in navigator }; })()`);
console.log('LANDING ENTRY', JSON.stringify(landing));
check('landing install link present', landing.count >= 1 && landing.href === '/download' && (/安装 App|Install App/i.test(landing.text || '')), JSON.stringify(landing));
check('landing manifest and touch icon', landing.manifest === '/manifest.webmanifest' && landing.touch === '/assets/app/apple-touch-icon.png', JSON.stringify(landing));
await l.screenshot(path.join(OUT, 'landing-install-entry.png'));
const lSw = await waitSw(l, 16000);
check('landing loads service worker', lSw === true, String(lSw));
await l.close();

const summary = { when: new Date().toISOString(), checks, passed: checks.filter((c) => c.ok).length, failed: checks.filter((c) => !c.ok).length, http };
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(summary, null, 2));
console.log(`RESULT ${summary.passed} passed / ${summary.failed} failed`);
process.exit(summary.failed ? 2 : 0);
