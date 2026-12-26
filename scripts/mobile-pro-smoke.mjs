import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = 'artifacts/mobile-pro/';
mkdirSync(OUT, { recursive: true });
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` :: ${detail}` : ''}`);
};
const suffix = Date.now().toString(36).slice(-6);
const username = `mpro_${suffix}`;
const password = 'MobilePro123!';
const b = await openBrowser({ port: 9536, width: 390, height: 844, profileName: `mobile-pro-${suffix}` });
try {
  await b.goto(`${BASE}/?mpro=${Date.now()}`, 1300);
  const reg = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
  check('mobile pro QA user registered', reg === 201, reg);
  await b.goto(`${BASE}/?mpro=${Date.now()}#/trade?symbol=BTC%2FUSDT`, 1600);
  for (let i = 0; i < 120; i++) {
    if (await b.js(`document.querySelectorAll('.pro-volume').length > 0 && document.querySelectorAll('.gt-ob-row').length > 0`)) break;
    await sleep(200);
  }
  await sleep(700);
  const layout = await b.js(`(() => {
    const q = (s) => document.querySelector(s);
    const cs = (s) => getComputedStyle(q(s));
    const rect = (s) => { const r = q(s).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const controls = [...document.querySelectorAll('.exchange-view input, .exchange-view select')].filter((x) => { const r=x.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    return {
      vw: innerWidth, sw: document.documentElement.scrollWidth,
      viewport: q('meta[name=viewport]')?.content,
      ribbon: cs('.market-ribbon').display,
      quick: cs('.gt-quick-pairs').display,
      perf: cs('.gt-performance-strip').display,
      chart: rect('.gt-chart-panel'), ticket: rect('.gate-order-ticket'), book: rect('.gt-orderbook-panel'),
      visibleInputs: controls.length, minInputFont: Math.min(...controls.map((x) => parseFloat(getComputedStyle(x).fontSize))),
      controlDetails: controls.map((x) => ({ tag: x.tagName, type: x.type, cls: x.className, id: x.id, fs: getComputedStyle(x).fontSize })),
      mobileCss: [...document.styleSheets].map((x) => x.href).filter((x) => x && x.includes('mobile-pro')),
      vol: document.querySelectorAll('.pro-volume').length,
      volPressed: q('[data-pro-volume]').getAttribute('aria-pressed'),
      fullButton: rect('.pro-chart-fullscreen-btn'),
    };
  })()`);
  console.log('LAYOUT', JSON.stringify(layout));
  check('mobile quote is compact and chart is first', layout.vw === 390 && layout.sw <= 390 && layout.chart.y < 250, JSON.stringify(layout.chart));
  check('desktop-only chrome is removed on the phone terminal', layout.ribbon === 'none' && layout.quick === 'none' && layout.perf === 'none', JSON.stringify({ ribbon: layout.ribbon, quick: layout.quick, perf: layout.perf }));
  check('all form controls are 16px so iOS does not auto-zoom', layout.minInputFont >= 16, `${layout.minInputFont}px across ${layout.visibleInputs}`);
  check('phone opens with the volume panel visible', layout.vol > 0 && layout.volPressed === 'true', `${layout.vol} bars`);
  await b.screenshot(OUT + 'trade-mobile-compact.png');
  await b.screenshot(OUT + 'trade-mobile-compact-full.png', { fullPage: true });

  await b.js(`document.querySelector('[data-pro-volume]').click()`);
  await sleep(250);
  const volOff = await b.js(`({ bars: document.querySelectorAll('.pro-volume').length, pressed: document.querySelector('[data-pro-volume]').getAttribute('aria-pressed'), legendHasVolume: document.querySelector('[data-pro-legend]').innerText.includes('成交量') })`);
  console.log('VOLUME_TOGGLE', JSON.stringify(volOff));
  check('VOL button hides and restores volume bars', volOff.bars === 0 && volOff.pressed === 'false' && volOff.legendHasVolume === false, JSON.stringify(volOff));
  await b.js(`document.querySelector('[data-pro-volume]').click()`);
  await sleep(200);

  await b.js(`document.querySelector('.pro-chart-fullscreen-btn').click()`);
  await sleep(800);
  const full = await b.js(`(() => { const h=document.querySelector('.pro-chart'); const r=h.getBoundingClientRect(); const tb=document.querySelector('.pro-chart-toolbar').getBoundingClientRect(); const ancestors=[]; for(let p=h.parentElement;p;p=p.parentElement){const s=getComputedStyle(p); if(s.transform!=='none'||s.perspective!=='none'||s.filter!=='none'||s.contain!=='none') ancestors.push({tag:p.tagName,cls:p.className,transform:s.transform,perspective:s.perspective,filter:s.filter,contain:s.contain});} return { active: document.fullscreenElement===h || h.classList.contains('is-chart-zoomed'), fs: document.fullscreenElement===h, zoomClass: h.classList.contains('is-chart-zoomed'), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), toolbarTop: Math.round(tb.top), toolbarH: Math.round(tb.height), bg: getComputedStyle(h).backgroundColor, label: document.querySelector('.pro-chart-fullscreen-btn').getAttribute('aria-label'), volToggle: document.querySelector('[data-pro-volume]').getBoundingClientRect().top, canvasHeight: Math.round(document.querySelector('.pro-chart-main').getBoundingClientRect().height), ancestors }; })()`);
  console.log('FULLSCREEN', JSON.stringify(full));
  check('fullscreen button gives the chart the entire phone viewport', full.active && full.top === 0 && full.toolbarTop < 40 && full.w === 390 && full.h === 844 && full.canvasHeight >= 600, JSON.stringify({ top: full.top, toolbarTop: full.toolbarTop, w: full.w, h: full.h, canvasHeight: full.canvasHeight }));
  check('fullscreen chart has dark immersive canvas and exit label', full.bg === 'rgb(7, 11, 19)' && /退出/.test(full.label) && await b.js(`document.querySelector('.pro-chart-fs-label').textContent === '退出全屏'`), `${full.bg} / ${full.label}`);
  await b.screenshot(OUT + 'trade-mobile-fullscreen.png');

  await b.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await sleep(1000);
  const land = await b.js(`(() => { const h=document.querySelector('.pro-chart'); const r=h.getBoundingClientRect(); const main=document.querySelector('.pro-chart-main').getBoundingClientRect(); return { vw: innerWidth, sw: document.documentElement.scrollWidth, active: document.fullscreenElement===h || h.classList.contains('is-chart-zoomed'), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), mainH: Math.round(main.height) }; })()`);
  console.log('LANDSCAPE', JSON.stringify(land));
  check('rotated fullscreen chart uses the entire landscape viewport', land.vw === 844 && land.sw <= 844 && land.active && land.top === 0 && land.w === 844 && land.h === 390 && land.mainH >= 200, JSON.stringify(land));
  await b.screenshot(OUT + 'trade-mobile-fullscreen-landscape.png');

  await b.js(`document.querySelector('.pro-chart-fullscreen-btn').click()`);
  await sleep(700);
  const exited = await b.js(`(() => { const h=document.querySelector('.pro-chart'); const r=h.getBoundingClientRect(); return { active: document.fullscreenElement===h || h.classList.contains('is-chart-zoomed'), zoomClass: h.classList.contains('is-chart-zoomed'), h: Math.round(r.height), over: document.documentElement.scrollWidth > innerWidth }; })()`);
  console.log('EXITED', JSON.stringify(exited));
  check('fullscreen exits back to the normal chart tile', !exited.active && !exited.zoomClass && exited.h < 600 && !exited.over, JSON.stringify(exited));
} finally {
  await b.close();
}
const failed = checks.filter((c) => !c.ok);
const report = { ok: failed.length === 0, total: checks.length, passed: checks.length - failed.length, failed: failed.length, checks };
writeFileSync(OUT + 'report.json', JSON.stringify(report, null, 2));
console.log(`MOBILE_PRO total=${report.total} passed=${report.passed} failed=${report.failed}`);
process.exit(report.ok ? 0 : 1);
