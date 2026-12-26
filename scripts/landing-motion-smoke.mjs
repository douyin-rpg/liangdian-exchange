import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from '../scripts/lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const out = new URL('../artifacts/landing-motion/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(out, { recursive: true });
const browser = await openBrowser({ port: 9514, width: 1440, height: 1000, profileName: 'landing-motion' });
const checks = [];
const consoleErrors = [];
browser.on('Runtime.exceptionThrown', (p) => consoleErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
browser.on('Log.entryAdded', (p) => { if (p.entry?.level === 'error' && p.entry?.url?.includes('/js/')) consoleErrors.push(p.entry.text); });

function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`);
}

async function waitFor(expression, label, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await browser.js(expression)) return true; } catch { /* page is still loading */ }
    await sleep(100);
  }
  throw new Error('timeout: ' + label);
}

const js = (expression) => browser.js(expression);

try {
  await browser.goto(base + '/', 1700);
  await waitFor(`!!document.querySelector('.landing-page') && document.querySelector('.landing-page').classList.contains('landing-hero') === false`, 'landing page');
  await sleep(900);

  const styles = await js(`(() => {
    const page = document.querySelector('.landing-page');
    const pick = (elem) => elem ? getComputedStyle(elem).animationName : null;
    const pseudo = (elem, name) => getComputedStyle(elem, name).animationName;
    return {
      ready: document.querySelector('#app').classList.contains('landing-motion-ready'),
      heroCopy: pick(document.querySelector('.landing-hero-kicker')),
      heroVisual: pick(document.querySelector('.landing-hero-visual')),
      ledger: pick(document.querySelector('.landing-hero-ledger')),
      ticket: pick(document.querySelector('.landing-market-ticket')),
      glow: pick(document.querySelector('.landing-visual-glow')),
      constellation: pick(document.querySelector('.landing-constellation')),
      signal: pick(document.querySelector('.landing-constellation path')),
      star: pick(document.querySelector('.landing-constellation circle')),
      grid: pseudo(page, '::before'),
      aurora: pseudo(page, '::after'),
      sheen: pseudo(document.querySelector('.landing-cta-primary'), '::after'),
      running: document.getAnimations().filter((a) => a.playState === 'running').length,
      revealCount: document.querySelectorAll('.landing-reveal').length,
      visibleCount: document.querySelectorAll('.landing-reveal.is-visible').length,
      opacity: getComputedStyle(document.querySelector('.landing-hero-copy h1')).opacity,
      overflow: document.documentElement.scrollWidth - innerWidth,
      styleHref: [...document.styleSheets].map((sheet) => sheet.href).filter(Boolean).join('|'),
    };
  })()`);
  check('landing stylesheet is loaded after the skin files', styles.styleHref.includes('/styles-landing-motion.css'), styles.styleHref.slice(-180));
  check('background field animations are active', styles.grid === 'landing-grid-drift' && styles.aurora === 'landing-aurora-drift' && styles.constellation === 'landing-constellation-breathe', JSON.stringify({ grid: styles.grid, aurora: styles.aurora, constellation: styles.constellation }));
  check('constellation signal and stars are animated', styles.signal === 'landing-signal-flow' && styles.star === 'landing-star-twinkle', `${styles.signal}/${styles.star}`);
  check('hero copy, visual and ledger have entrance motion', styles.heroCopy === 'landing-copy-enter' && styles.heroVisual === 'landing-visual-enter' && styles.ledger === 'landing-ledger-enter', `${styles.heroCopy}/${styles.heroVisual}/${styles.ledger}`);
  check('market ticket, glow and button sheen are animated', styles.ticket === 'landing-ticket-bob' && styles.glow === 'landing-glow-breathe' && styles.sheen === 'landing-button-sheen', `${styles.ticket}/${styles.glow}/${styles.sheen}`);
  check('scroll reveal hooks are active and hero finishes visible', styles.ready && styles.revealCount >= 20 && styles.visibleCount >= 1 && styles.opacity === '1', JSON.stringify({ ready: styles.ready, reveal: styles.revealCount, visible: styles.visibleCount, opacity: styles.opacity }));
  check('running CSS animations exist', styles.running > 20, styles.running);
  check('desktop landing does not overflow', styles.overflow <= 0, styles.overflow);
  await browser.screenshot(out + 'landing-desktop-fold.png');

  // Walk down the page so every IntersectionObserver reveal is triggered.
  let scrollY = 0;
  for (let step = 0; step < 30; step += 1) {
    const maxY = await js(`document.documentElement.scrollHeight - innerHeight`);
    scrollY = Math.min(scrollY + 520, maxY);
    await js(`window.scrollTo(0, ${scrollY})`);
    await sleep(200);
    if (scrollY >= maxY) break;
  }
  // A final bottom stop lets the footer, which sits beyond the last content
  // block, cross the observer threshold even after late layout changes.
  await js(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await sleep(700);
  const reveal = await js(`({ all: document.querySelectorAll('.landing-reveal').length, shown: document.querySelectorAll('.landing-reveal.is-visible').length, feature: getComputedStyle(document.querySelector('.landing-feature-card')).opacity, trust: getComputedStyle(document.querySelector('.landing-trust')).opacity })`);
  check('every revealed block becomes visible after scrolling', reveal.all === reveal.shown && reveal.feature === '1' && reveal.trust === '1', JSON.stringify(reveal));
  await js(`window.scrollTo(0, 0)`);
  await sleep(500);
  await browser.screenshot(out + 'landing-desktop-animated.png', { fullPage: true });
  await browser.screenshot(out + 'landing-desktop-full-motion.png', { fullPage: true });

  // Real pointer input: spotlight CSS variables, hover lift and live chart path animation.
  await js(`document.querySelector('.landing-market-card').scrollIntoView({ block: 'center' })`);
  await sleep(200);
  const box = await js(`(() => { const r = document.querySelector('.landing-market-card').getBoundingClientRect(); return { x: r.left + r.width * 0.7, y: r.top + r.height * 0.35 }; })()`);
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await sleep(550);
  const hover = await js(`(() => {
    const card = document.querySelector('.landing-market-card');
    return {
      x: card.style.getPropertyValue('--landing-spot-x'), y: card.style.getPropertyValue('--landing-spot-y'),
      spotOpacity: getComputedStyle(card, '::after').opacity,
      transform: getComputedStyle(card).transform,
      sparkline: getComputedStyle(card.querySelector('.sparkline path')).animationName,
    };
  })()`);
  check('pointer movement updates a card spotlight', Number.parseFloat(hover.x) > 50 && Number.parseFloat(hover.y) > 0 && hover.spotOpacity === '1', JSON.stringify(hover));
  check('card hover lifts the live market card', hover.transform !== 'none' && hover.transform !== '', hover.transform);
  check('market sparklines carry their own micro-motion', hover.sparkline === 'landing-line-breathe', hover.sparkline);

  // Theme variants still use the same animation layer.
  await js(`window.scrollTo(0, 0); document.querySelector('.landing-header [data-theme-toggle]').click()`);
  await sleep(400);
  const theme = await js(`({ theme: document.documentElement.dataset.theme, aurora: getComputedStyle(document.querySelector('.landing-page'), '::after').animationName, color: getComputedStyle(document.querySelector('.landing-page')).getPropertyValue('--landing-aurora-a') })`);
  check('ocean theme keeps the animation layer alive', theme.theme === 'ocean' && theme.aurora === 'landing-aurora-drift', JSON.stringify(theme));
  await browser.screenshot(out + 'landing-ocean-motion.png');
  await js(`document.querySelector('.landing-header [data-theme-toggle]').click()`);
  await sleep(350);
  await browser.screenshot(out + 'landing-emerald-motion.png');
  await js(`document.querySelector('.landing-header [data-theme-toggle]').click()`);
  await sleep(250);

  // Mobile: no horizontal overflow and the loops still run at a 390px viewport.
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.goto(base + '/?_motion=mobile', 1700);
  await waitFor(`!!document.querySelector('.landing-page')`, 'mobile landing');
  await sleep(800);
  const mobile = await js(`({
    overflow: document.documentElement.scrollWidth - innerWidth,
    width: innerWidth,
    ticket: getComputedStyle(document.querySelector('.landing-market-ticket')).animationName,
    background: getComputedStyle(document.querySelector('.landing-page'), '::after').animationName,
    running: document.getAnimations().filter((a) => a.playState === 'running').length,
    revealHooks: document.querySelectorAll('.landing-reveal').length,
  })`);
  check('mobile landing does not overflow with animation layers', mobile.overflow <= 0 && mobile.width === 390, JSON.stringify(mobile));
  check('mobile keeps ticket, constellation and aurora motion', mobile.ticket === 'landing-ticket-bob' && mobile.background === 'landing-aurora-drift' && mobile.running > 15, JSON.stringify(mobile));
  let mobileY = 0;
  for (let step = 0; step < 30; step += 1) {
    const maxY = await js(`document.documentElement.scrollHeight - innerHeight`);
    mobileY = Math.min(mobileY + 500, maxY);
    await js(`window.scrollTo(0, ${mobileY})`);
    await sleep(180);
    if (mobileY >= maxY) break;
  }
  await js(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await sleep(600);
  await js(`window.scrollTo(0, 0)`);
  await sleep(400);
  await browser.screenshot(out + 'landing-mobile-animated.png', { fullPage: true });
  await js(`window.scrollTo(0, 560)`);
  await sleep(500);
  await browser.screenshot(out + 'landing-mobile-scrolled.png');

  // Reduced-motion preference: CSS stops all loops and nothing is hidden.
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await browser.goto(base + '/?_motion=reduced', 1700);
  await waitFor(`!!document.querySelector('.landing-page')`, 'reduced-motion landing');
  await sleep(500);
  const reduced = await js(`(() => {
    const selectors = ['.landing-hero-kicker', '.landing-hero-visual', '.landing-market-ticket', '.landing-market-card', '.landing-feature-card', '.landing-trust'];
    const states = selectors.map((selector) => {
      const elem = document.querySelector(selector);
      const css = getComputedStyle(elem);
      return { selector, animation: css.animationName, opacity: css.opacity, filter: css.filter, visibility: css.visibility };
    });
    return {
      running: document.getAnimations().filter((a) => a.playState === 'running').length,
      ready: document.querySelector('#app').classList.contains('landing-motion-ready'),
      revealHooks: document.querySelectorAll('.landing-reveal').length,
      states,
    };
  })()`);
  const reducedVisible = reduced.states.every((s) => s.animation === 'none' && s.opacity === '1' && s.filter === 'none' && s.visibility !== 'hidden');
  check('prefers-reduced-motion stops animations and leaves content visible', reduced.running === 0 && !reduced.ready && reduced.revealHooks === 0 && reducedVisible, JSON.stringify(reduced).slice(0, 480));
  await browser.screenshot(out + 'landing-reduced-motion.png', { fullPage: true });
  await browser.send('Emulation.setEmulatedMedia', { features: [] });

  check('no runtime errors were reported', consoleErrors.length === 0, consoleErrors.join(' | '));
} catch (error) {
  console.error('VERIFY ERROR', error.stack || error.message);
  checks.push({ name: 'unexpected verification error', ok: false, detail: String(error.stack || error) });
} finally {
  await browser.close();
}

const result = { checks, consoleErrors, timestamp: new Date().toISOString() };
writeFileSync(out + 'report.json', JSON.stringify(result, null, 2));
const failed = checks.filter((c) => !c.ok);
console.log(`\nLANDING MOTION: ${checks.length - failed.length} pass, ${failed.length} fail, ${consoleErrors.length} console errors`);
if (failed.length) process.exitCode = 1;
