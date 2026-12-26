import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const out = resolve('artifacts/chart-interaction');
mkdirSync(out, { recursive: true });
const b = await openBrowser({ port: 9513, width: 1440, height: 1000, profileName: 'chart-interaction' });
const checks = [];
const errors = [];
b.on('Runtime.consoleAPICalled', (p) => {
  if (p.type === 'error') errors.push((p.args || []).map((a) => a.value || a.description || '').join(' '));
});
b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));

function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: typeof detail === 'string' ? detail.slice(0, 700) : detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + JSON.stringify(detail).slice(0, 500) : ''}`);
}
const js = (code) => b.js(code);
async function waitFor(expression, label, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await js(expression)) return true; } catch { /* page still loading */ }
    await sleep(120);
  }
  throw new Error(`timeout: ${label}`);
}
const fire = (selector, type, fraction) => js(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const x = r.left + r.width * ${fraction};
  const y = r.top + Math.max(1, r.height * 0.35);
  el.dispatchEvent(new PointerEvent(${JSON.stringify(type)}, { bubbles: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse' }));
  return { x, y };
})()`);
const state = (selector) => js(`(() => {
  const c = document.querySelector(${JSON.stringify(selector)});
  const o = c?.querySelector('.area-chart-overlay');
  const tip = o?.querySelector('.area-chart-tip');
  const cr = c?.getBoundingClientRect();
  const tr = tip?.getBoundingClientRect();
  return {
    host: !!c, overlay: !!o, visible: o?.classList.contains('is-visible') || false,
    pinned: o?.classList.contains('is-pinned') || false,
    time: o?.querySelector('.area-tip-time')?.textContent || '',
    value: o?.querySelector('.area-tip-value')?.textContent || '',
    change: o?.querySelector('.area-tip-change')?.textContent || '',
    tabIndex: c?.tabIndex, role: c?.getAttribute('role') || '',
    tipInBounds: cr && tr ? (tr.left >= cr.left - 1 && tr.right <= cr.right + 1 && tr.top >= cr.top - 1 && tr.bottom <= cr.bottom + 1) : false,
    leaves: c?.querySelectorAll('.area-chart-guide, .area-chart-dot').length || 0,
  };
})()`);

try {
  // ---------- Landing hero area chart ----------
  await b.goto(base + '/', 1900);
  await waitFor(`!!document.querySelector('.landing-ticket-chart .area-chart-overlay')`, 'landing area chart overlay');
  const landingSel = '.landing-ticket-chart';
  const landing0 = await state(landingSel);
  check('landing area chart is interactive and accessible', landing0.host && landing0.overlay && landing0.role === 'group' && landing0.tabIndex === 0 && landing0.leaves >= 3, landing0);
  check('landing chart overlay starts hidden', !landing0.visible && !landing0.pinned, landing0);

  await fire(landingSel, 'pointermove', 0.58);
  await sleep(180);
  const landingHover = await state(landingSel);
  check('landing hover shows time, price and movement tooltip', landingHover.visible && !landingHover.pinned && /\d{2}-\d{2} \d{2}:\d{2}/.test(landingHover.time) && landingHover.value.includes('$') && /^[+-]\d+\.\d{2}%$/.test(landingHover.change), landingHover);
  check('landing tooltip stays inside the chart bounds', landingHover.tipInBounds, landingHover);
  await b.screenshot(`${out}/landing-hover.png`);

  await fire(landingSel, 'pointermove', 0.32);
  await sleep(100);
  const landingHover2 = await state(landingSel);
  check('landing hover follows the pointer to another point', landingHover2.visible && landingHover2.time !== landingHover.time, { from: landingHover.time, to: landingHover2.time });

  await fire(landingSel, 'click', 0.58);
  await sleep(140);
  const landingPinned = await state(landingSel);
  check('landing click pins the selected point', landingPinned.visible && landingPinned.pinned, landingPinned);
  await fire(landingSel, 'pointermove', 0.12);
  await sleep(100);
  const landingStill = await state(landingSel);
  check('landing pinned selection survives pointer movement', landingStill.visible && landingStill.pinned && landingStill.time === landingHover.time, { pinned: landingStill.time, movedTo: landingHover.time === landingStill.time ? 'ignored' : 'changed' });
  await js(`document.querySelector(${JSON.stringify(landingSel)}).dispatchEvent(new PointerEvent('pointerleave'))`);
  await sleep(80);
  check('landing pinned tooltip stays visible after pointer leaves', (await state(landingSel)).visible);
  await fire(landingSel, 'click', 0.58);
  await sleep(120);
  const landingUnpinned = await state(landingSel);
  check('landing clicking the pinned point again releases it', !landingUnpinned.visible && !landingUnpinned.pinned, landingUnpinned);

  await fire(landingSel, 'pointermove', 0.40);
  await sleep(80);
  await js(`document.querySelector(${JSON.stringify(landingSel)}).dispatchEvent(new PointerEvent('pointerleave'))`);
  await sleep(80);
  check('landing hover tooltip hides after pointer leaves', !(await state(landingSel)).visible);

  // Headless programmatic focus() can leave the activeElement set without
  // dispatching the focus event that a real Tab traversal sends. Dispatch the
  // standard event when that happens so the handler itself is still tested.
  await js(`(() => {
    const el = document.querySelector(${JSON.stringify(landingSel)});
    el.focus();
    if (!el.querySelector('.area-chart-overlay').classList.contains('is-visible')) el.dispatchEvent(new FocusEvent('focus'));
  })()`);
  await sleep(80);
  const focusState = await state(landingSel);
  check('landing chart receives keyboard focus and shows a point', focusState.visible && !focusState.pinned, focusState);
  await js(`document.querySelector(${JSON.stringify(landingSel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
  await sleep(80);
  const keyState = await state(landingSel);
  check('landing arrow key moves the keyboard cursor', keyState.visible && keyState.time !== focusState.time, { before: focusState.time, after: keyState.time });
  await js(`document.querySelector(${JSON.stringify(landingSel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  await sleep(80);
  check('landing Enter pins the keyboard point', (await state(landingSel)).pinned);
  await js(`document.querySelector(${JSON.stringify(landingSel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(80);
  check('landing Escape hides and releases the keyboard point', !(await state(landingSel)).visible && !(await state(landingSel)).pinned);

  // ---------- Dashboard BTC area chart ----------
  const username = 'chartcheck' + Date.now().toString().slice(-7);
  const auth = await js(`(async () => {
    const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: ${JSON.stringify(username)}, displayName: 'Chart Tester', password: 'ChartCheck123!' }) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, error: j?.error?.code || j?.error?.message || '' };
  })()`);
  check('temporary chart test account registers', auth.ok || auth.status === 201 || auth.status === 409, auth);
  await b.goto(base + '/?_s=' + encodeURIComponent(username) + '#/dashboard', 2600);
  await waitFor(`!!document.querySelector('[data-btc-chart] .area-chart-overlay')`, 'dashboard area chart overlay');
  const dashSel = '[data-btc-chart]';
  await js(`document.querySelector('[data-btc-chart]').scrollIntoView({ block: 'center' })`);
  await sleep(400);
  const dash0 = await state(dashSel);
  check('dashboard BTC chart is interactive and accessible', dash0.host && dash0.overlay && dash0.role === 'group' && dash0.tabIndex === 0, dash0);
  await fire(dashSel, 'pointermove', 0.63);
  await sleep(180);
  const dashHover = await state(dashSel);
  check('dashboard chart hover shows a timestamped tooltip', dashHover.visible && !dashHover.pinned && /\d{2}-\d{2} \d{2}:\d{2}/.test(dashHover.time) && dashHover.value.includes('$'), dashHover);
  check('dashboard tooltip stays inside the chart bounds', dashHover.tipInBounds, dashHover);
  await b.screenshot(`${out}/dashboard-hover.png`);
  await fire(dashSel, 'click', 0.63);
  await sleep(100);
  check('dashboard click pins the tooltip', (await state(dashSel)).pinned);
  await js(`document.querySelector(${JSON.stringify(dashSel)}).dispatchEvent(new PointerEvent('pointerleave'))`);
  await sleep(100);
  check('dashboard pinned tooltip survives pointer leave', (await state(dashSel)).visible);
  await fire(dashSel, 'click', 0.63);
  await sleep(100);
  check('dashboard second click releases the pinned tooltip', !(await state(dashSel)).visible);
  await fire(dashSel, 'pointermove', 0.63);
  const dashBeforeTick = await state(dashSel);
  await sleep(80);
  await js(`document.querySelector(${JSON.stringify(dashSel)}).dispatchEvent(new PointerEvent('pointerleave'))`);
  check('dashboard hover value is populated from live history', Boolean(dashBeforeTick.value) && dashBeforeTick.value.includes('$'), dashBeforeTick);

  // ---------- Pro K-line label collision regression ----------
  await b.goto(base + '/?_s=' + encodeURIComponent(username) + '#/trade?symbol=BTC%2FUSDT', 2800);
  await waitFor(`!!document.querySelector('.pro-chart-main .pro-body')`, 'pro chart body');
  await sleep(600);
  const bounds = await js(`(() => { const e = document.querySelector('.pro-chart-main'); const r=e.getBoundingClientRect(); return { x:r.left + r.width*.56, y:r.top + r.height*.33 }; })()`);
  await js(`(() => { const e = document.querySelector('.pro-chart-main'); const r=e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,clientX:r.left+r.width*.56,clientY:r.top+r.height*.33})); })()`);
  await sleep(300);
  const collision = await js(`(() => {
    const main = document.querySelector('.pro-chart-main');
    const boxes = [...main.querySelectorAll('.pro-axis-text, .pro-last-tag-text')].map((e, i) => ({ i, text: e.textContent, cls: e.getAttribute('class'), r: (({left,right,top,bottom,width,height}) => ({left,right,top,bottom,width,height}))(e.getBoundingClientRect()) })).filter(x => x.r.width > 0 && x.r.height > 0);
    const overlaps = [];
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a].r, B = boxes[b].r;
      const w = Math.min(A.right, B.right) - Math.max(A.left, B.left);
      const h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      if (w > 0.6 && h > 0.6) overlaps.push([boxes[a].text, boxes[b].text, Math.round(w), Math.round(h)]);
    }
    const tag = main.querySelector('.pro-chart-price-tag');
    const timeTag = main.querySelector('.pro-chart-time-tag');
    const tagRect = tag?.getBoundingClientRect(); const ttRect = timeTag?.getBoundingClientRect();
    const tagOverlaps = tagRect ? [...main.querySelectorAll('.pro-axis-text')].filter(e => { const r=e.getBoundingClientRect(); return r.width>0 && Math.min(tagRect.right,r.right)-Math.max(tagRect.left,r.left)>0.6 && Math.min(tagRect.bottom,r.bottom)-Math.max(tagRect.top,r.top)>0.6; }).map(e=>e.textContent) : [];
    const timeOverlaps = ttRect ? [...main.querySelectorAll('.pro-axis-text')].filter(e => { const r=e.getBoundingClientRect(); return r.width>0 && Math.min(ttRect.right,r.right)-Math.max(ttRect.left,r.left)>0.6 && Math.min(ttRect.bottom,r.bottom)-Math.max(ttRect.top,r.top)>0.6; }).map(e=>e.textContent) : [];
    const ys = [...main.querySelectorAll('.pro-axis-text')].filter(e => { const r=e.getBoundingClientRect(); const r2=main.querySelector('.pro-chart-svg').getBoundingClientRect(); return r.width>0 && r.left > r2.left + r2.width*.72; }).map(e=>e.textContent);
    return { count: boxes.length, overlaps: overlaps.slice(0, 12), tagOverlaps, timeOverlaps, yCount: ys.length, tagText: tag?.textContent || '', timeTag: timeTag?.textContent || '', width: innerWidth, overflow: document.documentElement.scrollWidth };
  })()`);
  check('pro chart keeps y-axis and time labels free of overlaps', collision.overlaps.length === 0, collision.overlaps);
  check('pro chart price tag does not cover axis labels', collision.tagOverlaps.length === 0, collision.tagOverlaps);
  check('pro chart time tag sits clear of x-axis labels', collision.timeOverlaps.length === 0, { timeTag: collision.timeTag, overlaps: collision.timeOverlaps });
  check('pro chart y-axis has a readable number of ticks', collision.yCount >= 3 && collision.yCount <= 8, collision.yCount);
  check('pro chart page has no horizontal overflow', collision.overflow <= collision.width, { scrollWidth: collision.overflow, innerWidth: collision.width });
  await b.screenshot(`${out}/kline-hover-fixed.png`, { fullPage: true });

  // ---------- Mobile: hover on landing chart remains usable ----------
  await b.send('Network.clearBrowserCookies');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.goto(base + '/', 1900);
  await waitFor(`!!document.querySelector('.landing-ticket-chart .area-chart-overlay')`, 'mobile landing area chart overlay');
  await js(`document.querySelector('.landing-ticket-chart').scrollIntoView({ block: 'center' })`);
  await sleep(250);
  await fire(landingSel, 'pointermove', 0.54);
  await sleep(180);
  const mobileState = await js(`(() => {
    const c = document.querySelector(${JSON.stringify(landingSel)}); const tip=c.querySelector('.area-chart-tip'); const tr=tip.getBoundingClientRect(); const cr=c.getBoundingClientRect();
    return { visible:c.querySelector('.area-chart-overlay').classList.contains('is-visible'), tipInside: tr.left>=cr.left-1 && tr.right<=cr.right+1 && tr.top>=cr.top-1 && tr.bottom<=cr.bottom+1, scrollWidth:document.documentElement.scrollWidth, innerWidth, time: c.querySelector('.area-tip-time').textContent, value:c.querySelector('.area-tip-value').textContent };
  })()`);
  check('mobile landing chart hover tooltip is visible and contained', mobileState.visible && mobileState.tipInside, mobileState);
  check('mobile landing has no horizontal overflow with tooltip shown', mobileState.scrollWidth <= mobileState.innerWidth, { scrollWidth: mobileState.scrollWidth, innerWidth: mobileState.innerWidth });
  await b.screenshot(`${out}/landing-mobile-hover.png`);
  await b.screenshot(`${out}/landing-mobile-hover-full.png`, { fullPage: true });

  check('no runtime console errors', errors.length === 0, errors.slice(0, 5));
  writeFileSync(`${out}/report.json`, JSON.stringify({ at: new Date().toISOString(), checks, errors, authUser: username }, null, 2));
  console.log(`\nCHART INTERACTION: ${checks.filter(c => c.ok).length} pass, ${checks.filter(c => !c.ok).length} fail, ${errors.length} console errors`);
  if (checks.some(c => !c.ok) || errors.length) process.exitCode = 1;
} catch (err) {
  console.error('VERIFICATION ERROR:', err?.stack || err);
  writeFileSync(`${out}/failure.png`, '');
  try { await b.screenshot(`${out}/failure.png`); } catch { /* noop */ }
  writeFileSync(`${out}/report-error.txt`, String(err?.stack || err));
  process.exitCode = 1;
} finally {
  await b.close();
}
