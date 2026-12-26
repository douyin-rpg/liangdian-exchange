// Dependency-free browser smoke test for the local Lumen Sandbox.
// Requires Node 22.5+ (global WebSocket/fetch) and a local Chrome/Edge install.
// Start the sandbox first, then run: node scripts/e2e.mjs
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outputDir = path.join(root, 'artifacts', 'screenshots');
const baseUrl = (process.env.BASE_URL || 'http://127.0.0.1:4317').replace(/\/$/, '');
const debugPort = Number(process.env.CDP_PORT || 9345);
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!chromePath) {
  console.error('未找到 Chrome/Edge，可通过 CHROME_PATH 指定浏览器可执行文件。');
  process.exit(1);
}
if (!globalThis.WebSocket || !globalThis.fetch) {
  console.error('请使用启用 WebSocket 与 fetch 的 Node 22.5+ 运行此脚本。');
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
const profileDir = path.join(os.tmpdir(), `lumen-e2e-${process.pid}-${Date.now()}`);
mkdirSync(profileDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
const screenshots = [];
const pageErrors = [];
const consoleErrors = [];
const networkErrors = [];
let cdp = null;
let chrome = null;

function assert(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`);
  checks.push(message);
  console.log(`  ok · ${message}`);
}

async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('连接浏览器调试端口超时')), 10000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('无法连接浏览器调试端口')); }, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const handlers = new Map();
  ws.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString());
    } catch {
      return;
    }
    if (message.id) {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message || JSON.stringify(message.error)}`));
      else waiter.resolve(message.result || {});
      return;
    }
    for (const handler of handlers.get(message.method) || []) {
      try { handler(message.params || {}); } catch { /* listener is best effort */ }
    }
  });
  ws.addEventListener('close', () => {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('浏览器调试连接已断开'));
    }
    pending.clear();
  });
  return {
    send(method, params = {}) {
      if (ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error(`CDP 未连接，无法发送 ${method}`));
      return new Promise((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP 命令超时：${method}`));
        }, 20000);
        pending.set(id, { resolve, reject, timer, method });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    on(method, handler) {
      const list = handlers.get(method) || [];
      list.push(handler);
      handlers.set(method, list);
    },
    close() { try { ws.close(); } catch { /* noop */ } },
  };
}

async function launchBrowser() {
  chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--metrics-recording-only',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1440,1000',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });

  let version = null;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (chrome.exitCode !== null) throw new Error(`浏览器提前退出，退出码 ${chrome.exitCode}`);
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (res.ok) { version = await res.json(); break; }
    } catch { /* keep polling */ }
    await sleep(100);
  }
  if (!version) throw new Error('等待 Chrome 调试端口超时');
  const targetRes = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  if (!targetRes.ok) throw new Error(`创建浏览器页面失败：HTTP ${targetRes.status}`);
  const target = await targetRes.json();
  cdp = await connectCdp(target.webSocketDebuggerUrl);
  await Promise.all([
    cdp.send('Page.enable'), cdp.send('Runtime.enable'), cdp.send('Network.enable'), cdp.send('Log.enable'),
  ]);
  installListeners();
}

function installListeners() {
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    pageErrors.push(exceptionDetails?.exception?.description || exceptionDetails?.text || '未知页面异常');
  });
  cdp.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type !== 'error' && type !== 'assert') return;
    consoleErrors.push((args || []).map((arg) => arg.value ?? arg.description ?? '').join(' '));
  });
  cdp.on('Log.entryAdded', ({ entry }) => {
    if (entry?.level !== 'error') return;
    if ((entry.url || '').includes('/api/me')) return; // expected 401 before logging in
    consoleErrors.push(`[${entry.source || 'log'}] ${entry.text}${entry.url ? ` (${entry.url})` : ''}`);
  });
  cdp.on('Network.responseReceived', ({ response, type }) => {
    if (!response || response.status < 400) return;
    let pathname = '';
    try { pathname = new URL(response.url).pathname; } catch { /* noop */ }
    if (pathname === '/api/me' && response.status === 401) return; // unauthenticated first boot
    if (['Fetch', 'XHR', 'Document', 'Script', 'Stylesheet'].includes(type)) {
      networkErrors.push(`HTTP ${response.status} ${type} ${response.url}`);
    }
  });
}

async function js(expression) {
  const answer = await cdp.send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true,
  });
  if (answer.exceptionDetails) {
    const details = answer.exceptionDetails;
    throw new Error(`页面脚本异常：${details.exception?.description || details.text}`);
  }
  return answer.result?.value;
}

async function waitFor(expression, label = expression, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      if (await js(expression)) return;
    } catch (error) { lastError = error; }
    await sleep(80);
  }
  throw new Error(`等待超时（${label}）：${expression}${lastError ? ` / ${lastError.message}` : ''}`);
}

async function waitApi(apiPath, predicate, label = apiPath, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let lastValue = null;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      lastValue = await apiData(apiPath);
      if (predicate(lastValue)) return lastValue;
    } catch (error) { lastError = error; }
    await sleep(150);
  }
  throw new Error(`等待接口状态超时（${label}）：${lastError ? lastError.message : JSON.stringify(lastValue).slice(0, 300)}`);
}

async function apiData(apiPath) {
  const answer = await js(`(async () => {
    const res = await fetch(${JSON.stringify(`/api${apiPath}`)}, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    let payload = null;
    try { payload = await res.json(); } catch { /* ignore */ }
    return { status: res.status, payload };
  })()`);
  if (!answer || answer.status !== 200 || !answer.payload?.ok) {
    throw new Error(`接口 ${apiPath} 请求失败：${answer?.payload?.error?.message || `HTTP ${answer?.status}`}`);
  }
  return answer.payload.data;
}

async function fill(selector, value) {
  const actual = await js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return '__MISSING__';
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, ${JSON.stringify(value)}); else el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`);
  if (actual === '__MISSING__') throw new Error(`找不到输入框：${selector}`);
  if (actual !== value) throw new Error(`输入框值未更新：${selector}（得到 ${actual}）`);
}

async function click(selector) {
  await js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('找不到可点击元素：' + ${JSON.stringify(selector)});
    el.click();
    return true;
  })()`);
}

async function route(hash, readySelector, label = hash) {
  await js(`location.hash = ${JSON.stringify(hash)}`);
  await waitFor(`!!document.querySelector(${JSON.stringify(readySelector)}) && !document.querySelector('.route-loading')`, `${label} 路由加载`);
  await sleep(350);
}

async function viewport(width, height, mobile) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height,
  });
  await sleep(300);
}

async function shot(name, { full = false, clean = true } = {}) {
  if (clean) await waitFor(`!document.querySelector('#toast-root .toast')`, '提示消息自动消失', 9000);
  await sleep(260); // let modal / page entrance animations finish before capture
  let clip;
  if (full) {
    const metrics = await cdp.send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize || metrics.contentSize;
    clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
  }
  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: full, ...(clip ? { clip } : {}),
  });
  const filename = `${name}.png`;
  writeFileSync(path.join(outputDir, filename), Buffer.from(data, 'base64'));
  screenshots.push(filename);
  console.log(`  shot · ${filename}${full ? ' (full page)' : ''}`);
}

async function checkOverflow(label) {
  const info = await js(`({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
    hash: location.hash,
    active: document.querySelector('[data-nav].is-active')?.dataset.nav || null,
  })`);
  assert(info.sw <= info.cw, `${label} 无横向溢出（${info.sw}/${info.cw}px）`);
  return info;
}

async function run() {
  await launchBrowser();
  console.log('1. 登录页与桌面总览');
  await cdp.send('Page.navigate', { url: `${baseUrl}/` });
  await waitFor(`document.readyState === 'complete' && !!document.querySelector('#landing-hero-title')`, '桌面首页');
  await sleep(500);
  await checkOverflow('桌面登录页');
  await shot('01-login-desktop');

  // This historical suite runs against LEGACY_FIXTURES=1 to keep its seeded
  // 25,000 USDT trading balances. Production entry points stay anonymous and
  // zero-balance; the current-account flows are covered by e2e-account.mjs.
  const demoEntry = await js(`(async () => {
    const res = await fetch('/api/auth/demo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    return res.status;
  })()`);
  if (demoEntry !== 200) throw new Error(`历史夹具登录失败：HTTP ${demoEntry}`);
  await js(`(() => { location.hash = '#/dashboard'; location.reload(); return true; })()`);
  await waitFor(`!!document.querySelector('.exchange-shell') && !!document.querySelector('[data-total-equity]') && !!document.querySelector('.watch-row') && !document.querySelector('.route-loading')`, '进入演示工作台');
  await sleep(500);
  assert((await js(`document.querySelector('[data-route-title]')?.textContent`)) === '总览', '演示登录进入总览');
  await checkOverflow('桌面总览');
  assert((await js(`!document.body.innerText.includes('$$')`)), '总览金额格式无重复货币符号');
  await shot('02-dashboard-desktop');
  const watchRows = await js(`document.querySelectorAll('.watch-row').length`);
  assert(watchRows === 5, `总览渲染 ${watchRows} 个行情自选`);

  console.log('2. 加密货币行情：参考布局、图标、搜索与榜单');
  await route('#/markets', '#market-rows [data-market-row]', '市场');
  const allMarketRows = await js(`document.querySelectorAll('[data-market-row]').length`);
  assert(allMarketRows === 15, `市场表格渲染全部 ${allMarketRows} 个公开行情市场`);
  const marketAudit = await js(`(() => {
    const rows = [...document.querySelectorAll('[data-market-row]')];
    const ranks = rows.map((row) => Number(row.querySelector('.market-rank')?.textContent));
    const heads = [...document.querySelectorAll('.cs-market-table thead th')].map((node) => node.textContent.trim());
    const stats = [...document.querySelectorAll('.cs-stat-grid > .cs-stat')];
    const coinImages = rows.map((row) => row.querySelector('.coin-mark-image img'));
    return {
      sequential: ranks.every((rank, index) => rank === index + 1),
      hasPeriods: ['1 小时 %', '24 小时 %', '7 天 %'].every((head) => heads.includes(head)),
      hasOrderBookColumns: ['市值', '24 小时成交量', '价格走势图（7 日）', '交易'].every((head) => heads.includes(head)),
      sparkCount: rows.filter((row) => row.querySelector('[data-market-spark] svg')).length,
      statsBlock: stats.length === 4 && stats.every((node) => getComputedStyle(node).display === 'block'),
      statsNoteRow: getComputedStyle(stats[0].querySelector('.cs-stat-note')).flexDirection === 'row',
      coinFiles: coinImages.length === 15 && coinImages.every((image) => /^\\/assets\\/coins\\//.test(image?.getAttribute('src') || '')),
      coinLoaded: coinImages.slice(0, 5).every((image) => image?.complete && image.naturalWidth > 0),
    };
  })()`);
  assert(marketAudit.sequential, '市场排名按当前列表连续编号');
  assert(marketAudit.hasPeriods, '市场表格展示 1 小时、24 小时与 7 天涨跌幅');
  assert(marketAudit.hasOrderBookColumns, '市场表格展示市值、24 小时成交量与 7 日走势图列');
  assert(marketAudit.sparkCount === 15, '全部 15 个市场渲染 7 日走势图');
  assert(marketAudit.statsBlock && marketAudit.statsNoteRow, '市场概览四项指标采用 CoinStats 式垂直信息块');
  assert(marketAudit.coinFiles && marketAudit.coinLoaded, '15 个市场映射真实币种图标资源且首屏图标加载成功');
  assert((await js(`!document.body.innerText.includes('$$')`)), '行情概览与表格金额格式无重复货币符号');
  await shot('03-markets-desktop');
  await fill('#market-search', 'ETH');
  await waitFor(`(() => { const rows = [...document.querySelectorAll('[data-market-row]')]; return rows.length >= 1 && rows.every((row) => row.textContent.includes('ETH')); })()`, '市场搜索过滤');
  const filteredRows = await js(`document.querySelectorAll('[data-market-row]').length`);
  assert(filteredRows >= 1 && filteredRows < allMarketRows, `搜索 ETH 后结果缩减为 ${filteredRows} 行`);
  await fill('#market-search', '');
  await waitFor(`document.querySelectorAll('[data-market-row]').length === ${allMarketRows}`, '清除市场搜索');

  const liveMarketSnapshot = await apiData('/markets');
  const gainersExpected = liveMarketSnapshot.filter((item) => Number(item.change24hPct) > 0).length;
  const losersExpected = liveMarketSnapshot.filter((item) => Number(item.change24hPct) < 0).length;
  await click('[data-market-filter="gainers"]');
  await waitFor(`(() => {
    const rows = [...document.querySelectorAll('[data-market-row]')];
    return rows.length === ${gainersExpected} && rows.every((row) => row.querySelector('[data-market-change]')?.classList.contains('positive'));
  })()`, '涨幅榜筛选');
  if (gainersExpected > 0) {
    assert(gainersExpected <= allMarketRows, `涨幅榜筛选显示 ${gainersExpected} 个上涨资产`);
  } else {
    assert((await js(`document.body.innerText.includes('当前没有上涨的资产')`)), '全市场下跌时涨幅榜给出明确的空状态');
  }

  await click('[data-market-filter="all"]');
  await waitFor(`document.querySelectorAll('[data-market-row]').length === ${allMarketRows}`, '恢复全部资产');
  await click('[data-market-filter="losers"]');
  await waitFor(`(() => {
    const rows = [...document.querySelectorAll('[data-market-row]')];
    return rows.length === ${losersExpected} && rows.every((row) => row.querySelector('[data-market-change]')?.classList.contains('negative'));
  })()`, '跌幅榜筛选');
  if (losersExpected > 0) {
    assert(losersExpected <= allMarketRows, `跌幅榜筛选显示 ${losersExpected} 个下跌资产`);
  } else {
    assert((await js(`document.body.innerText.includes('当前没有下跌的资产')`)), '全市场上涨时跌幅榜给出明确的空状态');
  }
  await click('[data-market-filter="all"]');
  await waitFor(`document.querySelectorAll('[data-market-row]').length === ${allMarketRows}`, '恢复全部资产');
  await click('[data-favorite-market]');
  await waitFor(`document.querySelector('[data-favorite-count]')?.textContent === '1' && document.querySelector('[data-favorite-market]')?.getAttribute('aria-pressed') === 'true'`, '收藏首个资产');
  await click('[data-market-filter="favorites"]');
  await waitFor(`document.querySelectorAll('[data-market-row]').length === 1`, '收藏列表只显示已收藏资产');
  assert(true, '收藏按钮可添加资产并在收藏列表中筛选');
  await click('[data-favorite-market]');
  await waitFor(`document.querySelector('[data-favorite-count]')?.textContent === '0' && document.querySelectorAll('[data-market-row]').length === 0`, '取消收藏后收藏列表为空');
  await click('[data-market-filter="all"]');
  await waitFor(`document.querySelectorAll('[data-market-row]').length === ${allMarketRows}`, '收藏测试后恢复全部资产');

  await js(`(() => { const select = document.querySelector('#market-sort'); select.value = 'change7dPct'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`(() => { const values = [...document.querySelectorAll('[data-market-change-7d]')].map((node) => parseFloat(node.textContent)); return values.length === 15 && values.every((value, index) => index === 0 || values[index - 1] >= value); })()`, '7 天涨跌幅排序');
  assert(true, '7 天涨跌幅排序按数值从高到低生效');
  await js(`(() => { const select = document.querySelector('#market-sort'); select.value = 'marketCap'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`document.querySelector('[data-market-row="BTC/USDT"] .market-rank')?.textContent.trim() === '1'`, '恢复市值排序');

  console.log('3. 交易所排名、每日表现与筛选排序');
  await route('#/exchanges', '[data-exchange-row]', '交易所');
  await waitFor(`document.querySelectorAll('[data-exchange-metrics] .cs-metric').length === 8`, '交易所全市场 8 项指标');
  const liveBoard = await apiData('/exchanges');
  const exchangeAudit = await js(`(() => {
    const rows = [...document.querySelectorAll('[data-exchange-row]')];
    const labels = [...document.querySelectorAll('[data-exchange-metrics] .cs-metric-label')].map((node) => node.textContent.trim());
    const heads = [...document.querySelectorAll('.cs-exchange-table thead th')].map((node) => node.textContent.replace(/[↑↓]/g, '').trim());
    const logos = rows.map((row) => row.querySelector('.cs-exchange-logo img'));
    const detail = document.querySelector('[data-exchange-detail]');
    const highlight = document.querySelector('[data-daily-highlight]');
    const byPerformance = [...rows].sort((a, b) => {
      const get = (row) => parseFloat(row.querySelector('.cs-performance').textContent.replace(/[^0-9.+-]/g, '').replace(/^\\+/, '')) || 0;
      return get(b) - get(a);
    });
    return {
      rows: rows.length,
      labels,
      labelsOk: labels.length === 8 && ['市值', '24 小时成交量', 'BTC 主导度', '市场广度', '领涨资产', '领跌资产', '成交量榜首', '每日表现最佳'].every((label) => labels.includes(label)),
      headsOk: ['名称', '24 小时成交量', '7 日成交量', '30 日成交量', '市场数量', '24 小时成交量变化', '上线日期'].every((head) => heads.includes(head)),
      logoFiles: logos.length === 15 && logos.every((image) => /^\\/assets\\/exchanges\\//.test(image?.getAttribute('src') || '')),
      logoLoaded: logos.every((image) => image?.complete && image.naturalWidth > 0),
      first: rows[0]?.dataset.exchangeRow,
      ranks: rows.map((row) => Number(row.querySelector('.market-rank')?.textContent)),
      detailText: detail?.textContent || '',
      highlightText: highlight?.textContent || '',
      detailName: detail?.querySelector('h2')?.textContent || '',
      leastName: byPerformance.at(-1)?.querySelector('.cs-exchange-link strong')?.textContent || '',
      highName: byPerformance[0]?.querySelector('.cs-exchange-link strong')?.textContent || '',
      hasPublicCopy: (document.querySelector('.cs-info-callout')?.textContent || '').includes('成交量变化，并非交易所价格涨跌'),
      tabCount: document.querySelectorAll('.cs-exchanges-page .cs-section-tabs .cs-section-tab').length,
    };
  })()`);
  assert(exchangeAudit.rows === 15, '交易所榜单展示 15 家公开数据源中的交易所');
  assert(exchangeAudit.labelsOk, '交易所页面展示基于公开行情的 8 项市场指标');
  assert(exchangeAudit.headsOk, '交易所榜单包含 24H / 7D / 30D 成交量、市场数量与上线日期');
  assert(exchangeAudit.logoFiles && exchangeAudit.logoLoaded, '交易所榜单的 15 个真实品牌图标资源全部加载成功');
  assert(
    exchangeAudit.first === liveBoard.exchanges[0].id && exchangeAudit.ranks.every((rank, index) => rank === index + 1),
    '交易所榜单默认保持公开数据源排名，依次显示第 1–15 名',
  );
  assert(exchangeAudit.tabCount === 6, '交易所页面展示 CoinStats 式频道标签栏');
  assert(exchangeAudit.detailName === exchangeAudit.highName && exchangeAudit.highlightText.includes(exchangeAudit.detailName), `每日表现卡与右侧详情同步突出成交量增幅最高的 ${exchangeAudit.detailName}`);
  assert(exchangeAudit.hasPublicCopy, '交易所页面明确说明 24 小时变化为成交量变化并披露公开数据来源');
  await shot('20-exchanges-desktop');

  await click('[data-exchange-select="coinbase"]');
  await waitFor(`document.querySelector('[data-exchange-detail] h2')?.textContent === 'Coinbase' && document.querySelector('[data-exchange-row="coinbase"]')?.classList.contains('is-selected')`, '选择 Coinbase 后刷新每日快照');
  assert(true, '点击交易所可切换右侧每日表现详情');
  await fill('#exchange-search', 'base');
  await waitFor(`(() => { const rows = [...document.querySelectorAll('[data-exchange-row]')]; return rows.length === 1 && rows[0].textContent.includes('Coinbase'); })()`, '交易所搜索 Coinbase');
  assert(true, '交易所搜索过滤 Coinbase');
  await fill('#exchange-search', '');
  await waitFor(`document.querySelectorAll('[data-exchange-row]').length === 15`, '清除交易所搜索');
  await click('[data-exchange-sort="performance24hPct"]');
  await waitFor(`(() => {
    const values = [...document.querySelectorAll('[data-exchange-row] .cs-performance')].map((node) => parseFloat(node.textContent.replace(/[^0-9.+-]/g, '')));
    return values.length === 15 && values.every((value, index) => Number.isFinite(value) && (index === 0 || values[index - 1] >= value));
  })()`, '按 24 小时成交量变化降序');
  assert(true, '24 小时成交量变化排序按数值降序生效');
  await click('[data-exchange-sort="performance24hPct"]');
  await waitFor(`(() => {
    const values = [...document.querySelectorAll('[data-exchange-row] .cs-performance')].map((node) => parseFloat(node.textContent.replace(/[^0-9.+-]/g, '')));
    return values.length === 15 && values.every((value, index) => Number.isFinite(value) && (index === 0 || values[index - 1] <= value));
  })()`, '按 24 小时成交量变化升序');
  assert(true, '24 小时成交量变化排序按数值升序生效');
  await click('[data-exchange-sort="volume24"]');
  await waitFor(`(() => {
    const values = [...document.querySelectorAll('[data-exchange-row] .cs-volume-main')].map((node) => {
      const text = node.textContent.trim().replace('$', '').replace(/,/g, '');
      const unit = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[text.slice(-1)] || 1;
      return parseFloat(text) * unit;
    });
    return values.length === 15 && values.every((value, index) => Number.isFinite(value) && (index === 0 || values[index - 1] >= value));
  })()`, '按 24 小时成交量数值降序');
  assert(true, '点击 24 小时成交量后按公开数值降序排列');

  console.log('4. 现货模拟交易：市价买入、限价冻结、撤单');
  const portfolioBefore = await apiData('/portfolio');
  const usdtBefore = portfolioBefore.availableUsdt;
  await route('#/trade?symbol=BTC%2FUSDT', '#order-form', 'BTC 交易台');
  await waitFor(`document.querySelector('[data-trade-price]')?.textContent.trim().length > 2`, '行情价格');
  const ticketLayout = await js(`(() => {
    const chart = document.querySelector('.trade-chart-panel').getBoundingClientRect();
    const ticket = document.querySelector('.order-ticket');
    const rect = ticket.getBoundingClientRect();
    return { delta: Math.round(rect.top - chart.top), position: getComputedStyle(ticket).position };
  })()`);
  assert(Math.abs(ticketLayout.delta) <= 1 && ticketLayout.position === 'sticky', '桌面下单面板与行情图顶部对齐，并仅在桌面启用吸顶');
  await shot('04-trade-desktop');
  const shownPrice = await js(`Number(document.querySelector('[data-trade-price]').textContent.replace(/[^0-9.]/g, ''))`);
  assert(Number.isFinite(shownPrice) && shownPrice > 0, '交易台展示公开行情 BTC 价格');
  await fill('#order-qty', '0.001');
  await waitFor(`document.querySelector('[data-est-total]')?.textContent.includes('USDT')`, '市价单金额预估');
  await click('#order-submit');
  await waitFor(`[...document.querySelectorAll('.toast-success')].some((node) => node.textContent.includes('已成交'))`, '市价成交提示');
  const afterMarket = await waitApi('/portfolio', (snapshot) => snapshot.availableUsdt < usdtBefore - 0.01, '市价买入后的组合余额');
  assert(afterMarket.availableUsdt < usdtBefore - 0.01, '市价买入已扣减虚拟 USDT');
  assert((afterMarket.balances.find((item) => item.asset === 'BTC')?.total || 0) >= 0.001, '市价买入后持仓出现 0.001 BTC');
  await waitFor(`document.querySelector('[data-available]')?.textContent.replace(/,/g, '').length > 0`, '可用余额刷新');

  await click('[data-type="limit"]');
  await waitFor(`document.querySelector('#limit-price-field') && !document.querySelector('#limit-price-field').hidden`, '限价输入字段出现');
  const limitPrice = (shownPrice * 0.75).toFixed(2);
  await fill('#limit-price', limitPrice);
  await fill('#order-qty', '0.001');
  await waitFor(`document.querySelector('[data-type="limit"]')?.classList.contains('is-active') && document.querySelector('[data-est-total]')?.textContent.includes('USDT')`, '限价买入预估');
  const beforeLimit = await apiData('/portfolio');
  await click('#order-submit');
  await waitFor(`[...document.querySelectorAll('.toast-info')].some((node) => node.textContent.includes('限价委托已提交'))`, '限价委托提交提示');
  const openOrders = await waitApi('/orders?status=open&symbol=BTC%2FUSDT&limit=30', (orders) => Array.isArray(orders) && orders.length >= 1, '限价委托出现在开放委托');
  const openOrder = openOrders.find((order) => Number(order.limitPrice) === Number(limitPrice) && order.side === 'buy' && order.status === 'open');
  assert(!!openOrder, '限价买入委托已挂单等待触发');
  await waitFor(`!!document.querySelector('[data-cancel-order="${openOrder.id}"]')`, '撤单按钮渲染');
  const duringLimit = await waitApi('/portfolio', (snapshot) => snapshot.availableUsdt < beforeLimit.availableUsdt - 0.01, '限价冻结后的可用余额');
  assert(duringLimit.lockedUsdt > beforeLimit.lockedUsdt + 0.01, '限价买入冻结虚拟 USDT');
  await shot('05-trade-limit-open');
  await click(`[data-cancel-order="${openOrder.id}"]`);
  await waitFor(`[...document.querySelectorAll('.toast-success')].some((node) => node.textContent.includes('委托已撤销'))`, '撤单成功提示');
  const afterCancel = await waitApi('/orders?status=open&symbol=BTC%2FUSDT&limit=30', (orders) => !orders.some((order) => order.id === openOrder.id), '委托从开放列表移除');
  assert(afterCancel.length === openOrders.length - 1, '撤单后开放委托数量减少');
  const restored = await waitApi('/portfolio', (snapshot) => Math.abs(snapshot.availableUsdt - beforeLimit.availableUsdt) < 0.000001, '撤销后冻结资金返还');
  assert(Math.abs(restored.availableUsdt - beforeLimit.availableUsdt) < 0.000001, '撤单后可用虚拟 USDT 恢复');
  assert(restored.lockedUsdt <= beforeLimit.lockedUsdt + 0.000001, '撤单后冻结金额释放');

  console.log('5. 理财产品：弹窗取消、模拟锁仓、持仓展示、提前赎回');
  const products = await apiData('/earn/products');
  assert(Array.isArray(products) && products.length >= 1, '读取到模拟理财产品');
  const product = products[0];
  const earnBefore = await apiData('/earn/orders');
  const baselineEarnIds = new Set(earnBefore.map((item) => item.id));
  await route('#/earn', '[data-open-earn]', '理财');
  await waitFor(`document.querySelectorAll('[data-open-earn]').length === ${products.length}`, '理财产品卡片');
  await checkOverflow('桌面理财页');
  await shot('06-earn-desktop');
  await click(`[data-open-earn="${product.id}"]`);
  await waitFor(`!!document.querySelector('#earn-form')`, '申购弹窗');
  await shot('07-earn-modal');
  await click('#modal-root .modal-actions button[data-modal-dismiss]');
  await waitFor(`!document.querySelector('#modal-root')?.firstElementChild`, '取消按钮关闭弹窗');
  assert(true, '理财弹窗取消按钮可关闭弹窗且不提交');
  await click(`[data-open-earn="${product.id}"]`);
  await waitFor(`!!document.querySelector('#earn-amount')`, '重新打开申购弹窗');
  await fill('#earn-amount', String(product.minAmount));
  await waitFor(`document.querySelector('[data-earn-preview]')?.textContent.includes('USDT')`, '模拟收益预估更新');
  assert(true, '申购金额输入后收益预估实时更新');
  await click('#earn-confirm');
  await waitFor(`[...document.querySelectorAll('.toast-success')].some((node) => node.textContent.includes('已开始锁仓'))`, '锁仓成功提示');
  const earnAfter = await waitApi('/earn/orders', (items) => items.some((item) => !baselineEarnIds.has(item.id) && item.status === 'active'), '新建理财持仓');
  const newEarnOrder = earnAfter.find((item) => !baselineEarnIds.has(item.id));
  assert(!!newEarnOrder, '申购后生成 active 状态的模拟持仓');
  await waitFor(`!!document.querySelector('[data-earn-order="${newEarnOrder.id}"]')`, '理财持仓渲染');
  await shot('08-earn-positions');

  await route('#/portfolio', '[data-holding]', '投资组合');
  await waitFor(`!!document.querySelector('[data-equity-earn]') && document.querySelectorAll('[data-holding]').length >= 2`, '组合资产与理财权益');
  await shot('09-portfolio-desktop');
  assert((await js(`document.querySelectorAll('[data-holding]').length`)) >= 2, '投资组合展示多项持仓');

  await route('#/earn', '[data-open-earn]', '返回理财');
  await waitFor(`!!document.querySelector('[data-redeem-order="${newEarnOrder.id}"]')`, '赎回按钮');
  await click(`[data-redeem-order="${newEarnOrder.id}"]`);
  await waitFor(`!!document.querySelector('[data-confirm-ok]')`, '提前赎回确认框');
  await shot('10-earn-redeem-confirm');
  await click('[data-confirm-ok]');
  await waitFor(`[...document.querySelectorAll('.toast-success')].some((node) => node.textContent.includes('提前赎回成功'))`, '提前赎回成功提示');
  const redeemedOrders = await waitApi('/earn/orders', (items) => items.some((item) => item.id === newEarnOrder.id && item.status === 'redeemed'), '提前赎回状态');
  const redeemed = redeemedOrders.find((item) => item.id === newEarnOrder.id);
  assert(redeemed.status === 'redeemed', '提前赎回后持仓状态变为 redeemed');
  assert(Math.abs(redeemed.payout - product.minAmount) < 0.01, '未到期提前赎回仅返还本金');

  console.log('6. 锁仓挖矿：7 档产品、单利预览、锁仓与提前赎回');
  const lockupProducts = await apiData('/lockup/products');
  assert(
    lockupProducts.length === 7 && lockupProducts[0].durationDays === 1 && lockupProducts[0].dailyRatePct === 0.7
      && lockupProducts.at(-1).durationDays === 120 && lockupProducts.at(-1).dailyRatePct === 3,
    '锁仓挖矿读取 7 档固定期限产品及日收益率',
  );
  assert(
    lockupProducts.slice(0, 3).every((item) => item.redeemable && item.penaltyPct === 2)
      && lockupProducts.slice(3).every((item) => !item.redeemable),
    '锁仓挖矿区分可提前赎回（2% 违约金）与到期前不可赎回产品',
  );
  const lockupBefore = await apiData('/lockup/orders');
  const baselineLockupIds = new Set(lockupBefore.map((item) => item.id));
  const lockupProduct = lockupProducts[0];
  await route('#/lockup', '[data-lockup-open]', '锁仓挖矿');
  await waitFor(`document.querySelectorAll('[data-lockup-open]').length === ${lockupProducts.length}`, '锁仓产品卡片');
  await checkOverflow('桌面锁仓挖矿页');
  const lockupAudit = await js(`(() => {
    const cards = [...document.querySelectorAll('[data-lockup-open]')];
    const first = document.querySelector('[data-lockup-product="${lockupProduct.id}"]')?.textContent || '';
    const last = document.querySelector('[data-lockup-product="${lockupProducts.at(-1).id}"]')?.textContent || '';
    return {
      cards: cards.length,
      firstOk: first.includes('0.70%') && first.includes('日收益率') && first.includes('可提前赎回'),
      lastOk: last.includes('3.00%') && last.includes('到期前不可提前赎回'),
      heading: document.querySelector('.lockup-page h1')?.textContent || '',
    };
  })()`);
  assert(lockupAudit.cards === 7 && lockupAudit.firstOk && lockupAudit.lastOk && lockupAudit.heading === '锁仓挖矿', '锁仓页展示日收益率、起投上限及赎回规则');
  await shot('22-lockup-desktop');

  await click(`[data-lockup-open="${lockupProduct.id}"]`);
  await waitFor(`!!document.querySelector('#lockup-form') && !!document.querySelector('#lockup-amount')`, '锁仓申购弹窗');
  await shot('23-lockup-modal');
  await click('#modal-root .modal-actions button[data-modal-dismiss]');
  await waitFor(`!document.querySelector('#lockup-form')`, '取消锁仓弹窗');
  assert(true, '锁仓弹窗取消按钮可关闭弹窗且不提交');

  await click(`[data-lockup-open="${lockupProduct.id}"]`);
  await waitFor(`!!document.querySelector('#lockup-amount')`, '重新打开锁仓弹窗');
  await fill('#lockup-amount', '200');
  await waitFor(`document.querySelector('[data-lockup-interest]')?.textContent.includes('1.40')`, '锁仓单利收益预览');
  const lockupPreview = await js(`({
    day: document.querySelector('[data-lockup-day]')?.textContent || '',
    interest: document.querySelector('[data-lockup-interest]')?.textContent || '',
    total: document.querySelector('[data-lockup-total]')?.textContent || '',
  })`);
  assert(
    lockupPreview.day.includes('1.40') && lockupPreview.interest.includes('1.40') && lockupPreview.total.includes('201.40'),
    '锁仓预览按本金 × 日收益率 × 天数单利计算（200 USDT → 1.40 收益 / 201.40 返还）',
  );
  await click('#lockup-confirm');
  await waitFor(`[...document.querySelectorAll('.toast-success')].some((node) => node.textContent.includes('已开始锁仓'))`, '锁仓成功提示');
  const lockupOrders = await waitApi(
    '/lockup/orders',
    (items) => items.some((item) => !baselineLockupIds.has(item.id) && item.status === 'active'),
    '新建锁仓订单',
  );
  const newLockup = lockupOrders.find((item) => !baselineLockupIds.has(item.id) && item.status === 'active');
  assert(
    newLockup.principal === 200 && newLockup.durationDays === 1
      && Math.abs(newLockup.expectedInterest - 1.4) < 0.000001 && Math.abs(newLockup.expectedPayout - 201.4) < 0.000001,
    '锁仓成功生成 200 USDT 的 1 天订单，预计到期返还 201.40 USDT',
  );
  await waitFor(`!!document.querySelector('[data-lockup-order="${newLockup.id}"]')`, '锁仓订单卡片');
  await shot('24-lockup-position');
  await click(`[data-lockup-redeem="${newLockup.id}"]`);
  await waitFor(`!!document.querySelector('[data-confirm-ok]') && (document.querySelector('#modal-root')?.textContent || '').includes('违约金')`, '锁仓提前赎回确认');
  await shot('25-lockup-redeem-confirm');
  await click('[data-confirm-ok]');
  await waitFor(`[...document.querySelectorAll('.toast-success')].some((node) => node.textContent.includes('提前赎回成功'))`, '锁仓提前赎回成功提示');
  const settledLockups = await waitApi(
    '/lockup/orders',
    (items) => items.some((item) => item.id === newLockup.id && item.status === 'redeemed'),
    '锁仓提前赎回到账',
  );
  const settledLockup = settledLockups.find((item) => item.id === newLockup.id);
  assert(
    settledLockup.status === 'redeemed' && settledLockup.interest === 0
      && Math.abs(settledLockup.penalty - 4) < 0.000001 && Math.abs(settledLockup.payout - 196) < 0.000001,
    '提前赎回锁仓不计收益，扣除 2% 违约金 4 USDT 后返还 196 USDT',
  );
  await waitFor(`!!document.querySelector('[data-lockup-order="${newLockup.id}"][data-lockup-state="redeemed"]')`, '锁仓记录更新为已赎回');

  console.log('7. 资金流水与筛选');
  await route('#/ledger', '.ledger-row', '资金流水');
  const allLedgerRows = await js(`document.querySelectorAll('.ledger-row').length`);
  assert(allLedgerRows >= 4, `流水页展示 ${allLedgerRows} 条账本记录`);
  await shot('11-ledger-desktop');
  await click('[data-ledger-filter="trade"]');
  await waitFor(`document.querySelector('.ledger-filter[data-ledger-filter="trade"]')?.classList.contains('is-active') && [...document.querySelectorAll('.ledger-row')].length > 0 && [...document.querySelectorAll('.ledger-row')].every((row) => row.dataset.category === 'trade')`, '交易流水筛选');
  const tradeLedgerRows = await js(`document.querySelectorAll('.ledger-row').length`);
  assert(tradeLedgerRows >= 3 && tradeLedgerRows < allLedgerRows, `交易筛选显示 ${tradeLedgerRows} 条对应流水`);
  await click('[data-ledger-filter="earn"]');
  await waitFor(`[...document.querySelectorAll('.ledger-row')].length >= 2 && [...document.querySelectorAll('.ledger-row')].every((row) => row.dataset.category === 'earn')`, '理财流水筛选');
  const earnLedgerRows = await js(`document.querySelectorAll('.ledger-row').length`);
  assert(earnLedgerRows >= 4, `理财筛选显示 ${earnLedgerRows} 条年化理财与锁仓挖矿流水`);
  await shot('12-ledger-filter-earn');
  await click('[data-ledger-filter="all"]');
  await waitFor(`[...document.querySelectorAll('.ledger-row')].length === ${allLedgerRows}`, '恢复全部流水');

  console.log('8. 390px 手机视口逐页响应式检查');
  await viewport(390, 844, true);
  const mobileRoutes = [
    ['#/dashboard', '[data-total-equity]', '总览', '13-dashboard-mobile'],
    ['#/markets', '[data-market-row]', '市场', '14-markets-mobile'],
    ['#/exchanges', '[data-exchange-row]', '交易所', '21-exchanges-mobile'],
    ['#/trade?symbol=BTC%2FUSDT', '#order-form', '交易台', '15-trade-mobile'],
    ['#/lockup', '[data-lockup-open]', '锁仓挖矿', '26-lockup-mobile'],
    ['#/earn', '[data-open-earn]', '理财', '16-earn-mobile'],
    ['#/portfolio', '[data-equity-total]', '投资组合', '17-portfolio-mobile'],
    ['#/ledger', '[data-ledger-filter]', '资金流水', '18-ledger-mobile'],
  ];
  for (const [hash, selector, label, name] of mobileRoutes) {
    await route(hash, selector, `手机${label}`);
    await waitFor(`!!document.querySelector(${JSON.stringify(selector)})`, `手机${label}内容`);
    await sleep(300);
    await checkOverflow(`手机${label}`);
    await shot(name, { full: true });
  }

  console.log('9. 手机端退出与公开首页');
  await click('#logout-button');
  await waitFor(`!!document.querySelector('[data-confirm-ok]')`, '退出确认框');
  await click('[data-confirm-ok]');
  await waitFor(`!!document.querySelector('#landing-hero-title')`, '退出后回到公开首页');
  await sleep(400);
  await checkOverflow('手机登录页');
  await shot('19-login-mobile', { full: true });
  assert(true, '退出登录后回到登录页');

  await viewport(1440, 1000, false);
  assert(pageErrors.length === 0, `页面无未捕获异常${pageErrors.length ? `：${pageErrors.join(' | ')}` : ''}`);
  assert(consoleErrors.length === 0, `控制台无报错${consoleErrors.length ? `：${consoleErrors.slice(0, 3).join(' | ')}` : ''}`);
  assert(networkErrors.length === 0, `无意外失败的网络请求${networkErrors.length ? `：${networkErrors.slice(0, 3).join(' | ')}` : ''}`);
  console.log(`\nE2E 通过：${checks.length} 条断言，${screenshots.length} 张截图。`);
}

let exitCode = 0;
try {
  await run();
  writeFileSync(path.join(root, 'artifacts', 'e2e-report.json'), JSON.stringify({
    ok: true, at: new Date().toISOString(), baseUrl, checks, screenshots,
    pageErrors, consoleErrors, networkErrors,
  }, null, 2));
} catch (error) {
  exitCode = 1;
  console.error(`\nE2E FAILED: ${error?.stack || error}`);
  console.error(`pageErrors=${JSON.stringify(pageErrors)}`);
  console.error(`consoleErrors=${JSON.stringify(consoleErrors)}`);
  console.error(`networkErrors=${JSON.stringify(networkErrors)}`);
  if (cdp) {
    try { await shot('99-failure-viewport', { clean: false }); } catch { /* noop */ }
    try {
      const text = await js(`document.body?.innerText?.slice(0, 1600)`);
      console.error(`bodyText: ${text}`);
    } catch { /* noop */ }
  }
  writeFileSync(path.join(root, 'artifacts', 'e2e-report.json'), JSON.stringify({
    ok: false, at: new Date().toISOString(), baseUrl, error: String(error?.stack || error), checks, screenshots,
    pageErrors, consoleErrors, networkErrors,
  }, null, 2));
} finally {
  try { if (cdp) await cdp.send('Browser.close'); } catch { /* already closed */ }
  try { cdp?.close(); } catch { /* noop */ }
  await sleep(500);
  if (chrome && chrome.exitCode === null) {
    try { chrome.kill(); } catch { /* noop */ }
  }
  try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); } catch { /* temp cleanup best effort */ }
  process.exit(exitCode);
}
