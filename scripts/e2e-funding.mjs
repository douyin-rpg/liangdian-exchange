// Lumen sandbox funding + admin operations browser verification.
// Requires a freshly reset server on http://127.0.0.1:4317.
// Run: node scripts/e2e-funding.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';
import { totpAt } from '../server/src/totp.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHOTS = path.join(ROOT, 'artifacts', 'funding-screenshots');
const REPORT = path.join(ROOT, 'artifacts', 'funding-e2e-report.json');
mkdirSync(SHOTS, { recursive: true });

const BASE = (process.env.FUNDING_E2E_BASE_URL || 'http://127.0.0.1:4317').replace(/\/$/, '');
const ADMIN = { username: 'admin', password: 'Admin1234!' };
const OPS = { username: 'e2e_fin_ops', displayName: 'E2E 资金运营', password: 'OperatorPass9!', role: 'operator' };
const AUDIT = { username: 'e2e_fin_audit', displayName: 'E2E 资金审计', password: 'AuditorPass9!', role: 'auditor' };
const ADDRESS = 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE';
const checks = [];
const screenshots = [];
const pageErrors = [];
const consoleErrors = [];
const failedRequests = [];
const opened = [];
let runError = null;

function record(ok, label, detail = '') {
  checks.push({ ok: Boolean(ok), label, detail: detail || undefined });
  console.log(`${ok ? '  ok  ' : '  FAIL'} · ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) throw new Error(`断言失败：${label}`);
}
function section(title) { console.log(`\n${title}`); }
function watchBrowser(b, label) {
  b.on('Runtime.exceptionThrown', (p) => pageErrors.push(`[${label}] ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'}`));
  b.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push(`[${label}] ${(p.args || []).map((a) => a.value || a.description || '').join(' ')}`); });
  b.on('Network.responseReceived', (p) => {
    const status = p.response?.status || 0;
    if (status < 400) return;
    let pathname = '';
    try { pathname = new URL(p.response.url).pathname; } catch { /* ignore */ }
    if (status === 401 && (pathname === '/api/me' || pathname === '/api/admin/auth/me')) return;
    failedRequests.push(`[${label}] HTTP ${status} ${p.response.url}`);
  });
}
async function waitFor(b, expression, label, timeout = 14000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await b.js(`Boolean(${expression})`)) return; } catch { /* navigation may briefly replace the document */ }
    await sleep(110);
  }
  throw new Error(`等待超时：${label}`);
}
async function setValue(b, selector, value) {
  const ok = await b.js(`(() => document.querySelector(${JSON.stringify(selector)}) ? (() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })() : false)()`);
  if (!ok) throw new Error(`找不到输入框：${selector}`);
}
async function click(b, selector) {
  const ok = await b.js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled) return false; el.click(); return true; })()`);
  if (!ok) throw new Error(`找不到可点击元素：${selector}`);
}
async function shot(b, name, { fullPage = false, clean = true } = {}) {
  if (clean) {
    try { await waitFor(b, `!document.querySelector('.toast, .admin-toast')`, '提示消息自动消失', 9000); } catch { /* screenshot is still useful */ }
  }
  await sleep(260);
  const file = path.join(SHOTS, name);
  await b.screenshot(file, { fullPage });
  screenshots.push(name);
  console.log(`  shot · ${name}${fullPage ? ' (full page)' : ''}`);
}
async function api(pathname, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let payload = null;
  try { payload = await res.json(); } catch { /* leave null */ }
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, payload, cookie: setCookie ? setCookie.split(';')[0] : '' };
}
async function browserLoginAdmin(b, username, password) {
  await waitFor(b, `!!document.querySelector('#login-form')`, '管理后台登录表单');
  await setValue(b, '#login-username', username);
  await setValue(b, '#login-password', password);
  await b.js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(b, `!!document.querySelector('#admin-view h1') || (!!document.querySelector('#twofa-code'))`, `@${username} 登录响应`);
}
async function goAdmin(b, route, heading) {
  await b.js(`location.hash = '#/${route}'`);
  await waitFor(b, `document.querySelector('#admin-view h1')?.textContent.trim() === ${JSON.stringify(heading)} && !document.querySelector('#admin-view .loading-block')`, `${heading} 页面`);
  await sleep(200);
}
async function userBalances(b) {
  return JSON.parse(await b.js(`JSON.stringify([...document.querySelectorAll('.funding-balance-bar strong')].slice(0, 3).map((el) => Number(el.textContent.replace(/,/g, ''))))`));
}
async function rowId(b, kind, needle) {
  return b.js(`(() => { const rows = [...document.querySelectorAll(${JSON.stringify(`tr[data-admin-${kind}]`)})]; return rows.find((row) => row.innerText.includes(${JSON.stringify(needle)}))?.dataset.${kind === 'deposit' ? 'adminDeposit' : 'adminWithdrawal'} || ''; })()`);
}

try {
  section('0. 通过公网接口准备运营与审计账号（不在浏览器里跳过鉴权）');
  const rootLogin = await api('/api/admin/auth/login', { method: 'POST', body: ADMIN });
  record(rootLogin.status === 200 && rootLogin.payload?.data?.permissions?.includes('finance:payout'), '超级管理员 API 登录成功且具有打款权限');
  const rootCookie = rootLogin.cookie;
  const createdOps = await api('/api/admin/admins', { method: 'POST', cookie: rootCookie, body: { username: OPS.username, displayName: OPS.displayName, role: OPS.role, password: OPS.password } });
  record(createdOps.status === 201, '创建独立复核账号 e2e_fin_ops');
  const createdAudit = await api('/api/admin/admins', { method: 'POST', cookie: rootCookie, body: { username: AUDIT.username, displayName: AUDIT.displayName, role: AUDIT.role, password: AUDIT.password } });
  record(createdAudit.status === 201, '创建只读审计账号 e2e_fin_audit');
  const opsLogin = await api('/api/admin/auth/login', { method: 'POST', body: { username: OPS.username, password: OPS.password } });
  record(opsLogin.status === 200 && opsLogin.payload.data.permissions.includes('finance:review') && !opsLogin.payload.data.permissions.includes('finance:payout'), '运营角色有初审权限但没有打款权限');
  const auditLogin = await api('/api/admin/auth/login', { method: 'POST', body: { username: AUDIT.username, password: AUDIT.password } });
  const auditSummary = await api('/api/admin/finance/summary', { cookie: auditLogin.cookie });
  record(auditLogin.status === 200 && auditSummary.status === 200, '审计角色可查看资金汇总');
  const auditReview = await api('/api/admin/finance/deposits/1/review', { method: 'POST', cookie: auditLogin.cookie, body: { decision: 'approve', reason: '越权尝试' } });
  record(auditReview.status === 403, '审计角色初审接口返回 403（后端授权，不依赖隐藏按钮）');

  section('1. 前台用户：资金中心、地址簿、模拟充值与提现');
  const user = await openBrowser({ port: 9471, width: 1440, height: 1000, profileName: 'funding-e2e-user' });
  opened.push(user); watchBrowser(user, 'user');
  await user.goto(`${BASE}/`, 800);
  await waitFor(user, `!!document.querySelector('#demo-submit')`, '前台登录页');
  await click(user, '#demo-submit');
  await waitFor(user, `!!document.querySelector('.exchange-shell') && !!document.querySelector('[data-total-equity]') && !document.querySelector('.route-loading')`, '演示用户登录');
  await user.js(`location.hash = '#/funding'`);
  await waitFor(user, `document.querySelector('.funding-hero h1')?.textContent === '资金中心'`, '资金中心');
  record(await user.js(`document.querySelectorAll('.funding-network').length`) === 2, '充值网络卡片包含 TRC20 与 ERC20');
  let balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([25000, 0, 25000]), '初始虚拟余额为 25,000 USDT，冻结为 0', JSON.stringify(balances));
  record(await user.js(`document.body.innerText.includes('不连接真实支付或区块链')`), '资金页明确标注资金服务边界');
  await shot(user, 'funding-01-user-desktop.png', { fullPage: true });

  await setValue(user, '#funding-deposit-amount', '120');
  await click(user, '[data-demo-hash]');
  const demoHash = await user.js(`document.querySelector('#funding-deposit-tx').value`);
  record(/^[0-9a-f]{32}$/.test(demoHash), '可生成 32 位本地测试哈希', demoHash.slice(0, 12) + '…');
  await user.js(`document.querySelector('[data-funding-deposit]').requestSubmit()`);
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="deposit"]').length === 1`, '第一笔充值待审核');
  await sleep(350);
  balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([25000, 0, 25000]), '充值申请待审核时不会提前入账');
  await setValue(user, '#funding-deposit-amount', '50');
  await setValue(user, '#funding-deposit-tx', 'ab'.repeat(32));
  await user.js(`document.querySelector('[data-funding-deposit]').requestSubmit()`);
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="deposit"]').length === 2`, '第二笔充值待审核');

  await click(user, '[data-fund-tab="addresses"]');
  await waitFor(user, `!!document.querySelector('#funding-address-value')`, '地址簿');
  await setValue(user, '#funding-address-network', 'TRC20');
  await setValue(user, '#funding-address-value', ADDRESS);
  await setValue(user, '#funding-address-label', 'E2E 自有沙箱钱包');
  await user.js(`document.querySelector('[data-funding-address]').requestSubmit()`);
  await waitFor(user, `document.querySelectorAll('.funding-address-card').length === 1`, '绑定 TRC20 地址');
  record((await user.js(`document.querySelector('.funding-address-card')?.innerText`)).includes(ADDRESS), '地址簿显示新绑定的地址');

  await click(user, '[data-fund-tab="withdraw"]');
  await waitFor(user, `!!document.querySelector('#funding-withdraw-amount')`, '提现表单');
  record(await user.js(`document.querySelector('#funding-withdraw-address').options.length`) === 1, '提现表单只能选择本人已绑定的地址');
  await setValue(user, '#funding-withdraw-amount', '1500');
  await user.js(`document.querySelector('[data-funding-withdraw]').requestSubmit()`);
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="pending"]').length === 1`, '提现申请待初审');
  await sleep(350);
  balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([23500, 1500, 25000]), '提交提现后仅冻结 1,500 USDT', JSON.stringify(balances));

  await setValue(user, '#funding-withdraw-amount', '20');
  await user.js(`document.querySelector('[data-funding-withdraw]').requestSubmit()`);
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="pending"]').length === 2`, '第二笔小额提现待初审');
  await sleep(220);
  await user.js(`(() => { const row = [...document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="pending"]')].find((el) => el.innerText.includes('20.00')); row.querySelector('[data-cancel-withdrawal]').click(); })()`);
  await waitFor(user, `!!document.querySelector('#modal-root [data-confirm-ok]')`, '提现撤回确认弹窗');
  await click(user, '#modal-root [data-confirm-ok]');
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="cancelled"]').length === 1`, '撤回提现申请');
  await sleep(350);
  balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([23500, 1500, 25000]), '撤回后 20 USDT 自动解冻', JSON.stringify(balances));

  await user.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await sleep(450);
  record((await user.js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)) <= 0, '前台资金中心在 390px 手机视口无页面级横向溢出');
  await shot(user, 'funding-02-user-mobile.png', { fullPage: true });
  await user.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 1000 });
  await sleep(250);

  section('2. 管理后台：充值审核、运营初审与超级管理员人工打款');
  const root = await openBrowser({ port: 9472, width: 1440, height: 1000, profileName: 'funding-e2e-root' });
  opened.push(root); watchBrowser(root, 'root-admin');
  await root.goto(`${BASE}/admin.html`, 700);
  await browserLoginAdmin(root, ADMIN.username, ADMIN.password);
  await waitFor(root, `!!document.querySelector('#admin-view h1') && !document.querySelector('#admin-view .loading-block')`, '超级管理员进入后台');
  await goAdmin(root, 'finance', '资金审核');
  record(await root.js(`document.querySelectorAll('tr[data-admin-deposit][data-status="pending"]').length`) === 2, '资金审核页读取到两笔待审核充值');
  record(await root.js(`document.querySelectorAll('tr[data-admin-withdrawal][data-status="pending"]').length`) === 1, '资金审核页读取到一笔待初审提现');
  record(await root.js(`document.querySelector('.finance-kpis')?.innerText.includes('对账') === false && document.querySelector('.finance-head')?.innerText.includes('对账状态正常')`), '后台展示资金对账状态');
  await shot(root, 'funding-03-admin-finance.png', { fullPage: true });

  const deposit120 = await rowId(root, 'deposit', '$120.00');
  const deposit50 = await rowId(root, 'deposit', '$50.00');
  record(Boolean(deposit120 && deposit50), '可定位两笔不同金额的充值单');
  await click(root, `tr[data-admin-deposit="${deposit120}"] [data-fin-decision="approve"]`);
  await waitFor(root, `!!document.querySelector('#finance-decision-form')`, '充值审核弹窗');
  await setValue(root, '#finance-review-reason', 'E2E 浏览器验收：测试哈希格式核验通过');
  await shot(root, 'funding-04-deposit-review-modal.png');
  await click(root, '#finance-review-submit');
  await waitFor(root, `document.querySelector('tr[data-admin-deposit="${deposit120}"]')?.dataset.status === 'approved'`, '120 USDT 充值审核通过');
  record(true, '充值通过后后台状态为 approved');

  await click(root, `tr[data-admin-deposit="${deposit50}"] [data-fin-decision="reject"]`);
  await waitFor(root, `!!document.querySelector('#finance-decision-form')`, '充值驳回弹窗');
  await click(root, '#finance-review-submit');
  await waitFor(root, `!document.querySelector('#finance-review-error').hidden`, '空驳回原因被阻止');
  record(true, '驳回时必须填写原因');
  await setValue(root, '#finance-review-reason', 'E2E 浏览器验收：模拟哈希不通过');
  await click(root, '#finance-review-submit');
  await waitFor(root, `document.querySelector('tr[data-admin-deposit="${deposit50}"]')?.dataset.status === 'rejected'`, '50 USDT 充值审核驳回');
  record(true, '驳回充值后状态为 rejected');

  const ops = await openBrowser({ port: 9473, width: 1440, height: 1000, profileName: 'funding-e2e-ops' });
  opened.push(ops); watchBrowser(ops, 'operator');
  await ops.goto(`${BASE}/admin.html`, 700);
  await browserLoginAdmin(ops, OPS.username, OPS.password);
  await waitFor(ops, `!!document.querySelector('#admin-view h1') && !document.querySelector('#admin-view .loading-block')`, '运营账号进入后台');
  await goAdmin(ops, 'finance', '资金审核');
  const withdrawalId = await ops.js(`document.querySelector('tr[data-admin-withdrawal][data-status="pending"]')?.dataset.adminWithdrawal || ''`);
  record(Boolean(withdrawalId), '运营账号能看到提现申请');
  record(await ops.js(`document.querySelectorAll('tr[data-admin-withdrawal] [data-fin-decision="pay"]').length`) === 0, '运营账号没有可见的人工打款按钮');
  await click(ops, `tr[data-admin-withdrawal="${withdrawalId}"] [data-fin-decision="approve"]`);
  await waitFor(ops, `!!document.querySelector('#finance-decision-form')`, '提现初审弹窗');
  await setValue(ops, '#finance-review-reason', 'E2E 浏览器验收：运营初审通过');
  await click(ops, '#finance-review-submit');
  await waitFor(ops, `document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"]')?.dataset.status === 'reviewed'`, '提现进入待打款');
  record(await ops.js(`document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"]')?.innerText.includes('待后台打款') && !document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"] [data-fin-decision="pay"]')`), '运营初审后只显示待后台打款，不提供打款按钮');
  await shot(ops, 'funding-05-operator-reviewed.png', { fullPage: true });
  await ops.close();

  // Same-document #hash navigation does not reload data, so leave and re-enter
  // the finance view to imitate the super admin clicking the nav from another page.
  await root.js(`location.hash = '#/overview'`);
  await waitFor(root, `document.querySelector('#admin-view h1')?.textContent.trim() === '运营总览' && !document.querySelector('#admin-view .loading-block')`, '超级管理员回到总览');
  await goAdmin(root, 'finance', '资金审核');
  await waitFor(root, `document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"]')?.dataset.status === 'reviewed'`, '超级管理员看到待打款提现');
  record(await root.js(`!!document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"] [data-fin-decision="pay"]')`), '超级管理员可确认后台打款');
  await click(root, `tr[data-admin-withdrawal="${withdrawalId}"] [data-fin-decision="pay"]`);
  await waitFor(root, `!!document.querySelector('#finance-decision-form')`, '人工打款确认弹窗');
  await setValue(root, '#finance-review-reason', 'E2E 浏览器验收：运营已审核，超级管理员确认人工打款');
  await click(root, '#finance-review-submit');
  await waitFor(root, `document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"]')?.dataset.status === 'paid'`, '提现完成沙箱打款');
  record(await root.js(`document.querySelector('tr[data-admin-withdrawal="${withdrawalId}"]')?.innerText.includes('已打款')`), '提现状态更新为已打款');
  await shot(root, 'funding-06-admin-paid.png', { fullPage: true });

  // The user tab is already on #/funding; force a real document reload so its
  // funding snapshot reflects the admin decisions that happened in between.
  await user.js(`location.reload()`);
  await sleep(900);
  await waitFor(user, `document.querySelector('.funding-hero h1')?.textContent === '资金中心'`, '用户端重新加载资金中心');
  await waitFor(user, `document.querySelector('.funding-history-row[data-funding-order="withdrawal"][data-status="paid"]')`, '用户端同步到账状态');
  balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([23620, 0, 23620]), '用户最终余额 = 25,000 + 120 - 1,500 = 23,620 USDT，冻结归还 0', JSON.stringify(balances));
  const userStates = await user.js(`JSON.stringify({ approved: document.querySelectorAll('.funding-history-row[data-funding-order="deposit"][data-status="approved"]').length, rejected: document.querySelectorAll('.funding-history-row[data-funding-order="deposit"][data-status="rejected"]').length, paid: document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="paid"]').length, cancelled: document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="cancelled"]').length })`);
  record(userStates === JSON.stringify({ approved: 1, rejected: 1, paid: 1, cancelled: 1 }), '用户端四种终态记录完整', userStates);
  await shot(user, 'funding-07-user-settled.png', { fullPage: true });

  // 用户再提交一笔提现；有打款权限的超级管理员可直接在 pending 状态完成审核与人工打款，不依赖第二管理员。
  await click(user, '[data-fund-tab="withdraw"]');
  await waitFor(user, `!!document.querySelector('#funding-withdraw-amount')`, '用户再次打开提现表单');
  await setValue(user, '#funding-withdraw-amount', '40');
  await user.js(`document.querySelector('[data-funding-withdraw]').requestSubmit()`);
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="pending"]').length === 1`, '用户提交 40 USDT 提现申请');
  await sleep(350);
  balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([23580, 40, 23620]), '提交 40 USDT 提现后余额正确冻结', JSON.stringify(balances));

  await root.js(`location.hash = '#/overview'`);
  await waitFor(root, `document.querySelector('#admin-view h1')?.textContent.trim() === '运营总览' && !document.querySelector('#admin-view .loading-block')`, '超级管理员回到总览');
  await goAdmin(root, 'finance', '资金审核');
  await waitFor(root, `document.querySelectorAll('tr[data-admin-withdrawal][data-status="pending"]').length === 1`, '后台看到新的待审核提现');
  const directId = await root.js(`document.querySelector('tr[data-admin-withdrawal][data-status="pending"]')?.dataset.adminWithdrawal || ''`);
  record(await root.js(`!!document.querySelector('tr[data-admin-withdrawal="${directId}"] [data-fin-decision="pay"]') && !document.querySelector('tr[data-admin-withdrawal="${directId}"] [data-fin-decision="approve"]')`), '超级管理员在待审核阶段直接获得「审核并打款」按钮，无需第二管理员');
  await click(root, `tr[data-admin-withdrawal="${directId}"] [data-fin-decision="pay"]`);
  await waitFor(root, `!!document.querySelector('#finance-decision-form')`, '直接人工打款确认弹窗');
  record(await root.js(`document.querySelector('#admin-modal-root')?.innerText.includes('人工打款') && document.querySelector('#admin-modal-root')?.innerText.includes('不会发起真实转账')`), '人工打款确认弹窗明确标注为本地沙箱、不发起真实转账');
  await setValue(root, '#finance-review-reason', 'E2E 浏览器验收：超级管理员审核并确认人工打款');
  await click(root, '#finance-review-submit');
  await waitFor(root, `document.querySelector('tr[data-admin-withdrawal="${directId}"]')?.dataset.status === 'paid'`, '超级管理员直接审核并完成人工打款');
  record(await root.js(`(() => { const text = document.querySelector('tr[data-admin-withdrawal="${directId}"]')?.innerText || ''; return text.includes('已打款') && text.includes('@admin'); })()`), '同一名超级管理员审核并打款后保留操作记录');
  await shot(root, 'funding-06b-direct-manual-payout.png', { fullPage: true });

  await user.js(`location.reload()`);
  await sleep(900);
  await waitFor(user, `document.querySelector('.funding-hero h1')?.textContent === '资金中心'`, '用户端重新加载资金中心');
  await waitFor(user, `document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="paid"]').length === 2`, '用户端同步第二笔已打款提现');
  balances = await userBalances(user);
  record(JSON.stringify(balances) === JSON.stringify([23580, 0, 23580]), '用户最终余额 = 25,000 + 120 - 1,500 - 40 = 23,580 USDT，冻结归还 0', JSON.stringify(balances));
  const directStates = await user.js(`JSON.stringify({ approved: document.querySelectorAll('.funding-history-row[data-funding-order="deposit"][data-status="approved"]').length, rejected: document.querySelectorAll('.funding-history-row[data-funding-order="deposit"][data-status="rejected"]').length, paid: document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="paid"]').length, cancelled: document.querySelectorAll('.funding-history-row[data-funding-order="withdrawal"][data-status="cancelled"]').length })`);
  record(directStates === JSON.stringify({ approved: 1, rejected: 1, paid: 2, cancelled: 1 }), '用户端两笔人工打款与充提记录完整', directStates);

  await root.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await sleep(500);
  record((await root.js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`)) <= 0, '后台资金审核页在 390px 手机视口无页面级横向溢出');
  await shot(root, 'funding-08-admin-finance-mobile.png', { fullPage: true });
  await root.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 1000 });
  await sleep(250);

  section('3. 管理员两步验证（TOTP）：开启、注销、验证码登录、关闭');
  await click(root, '[data-action="two-factor"]');
  await waitFor(root, `!!document.querySelector('#totp-start')`, '未开启两步验证时的设置弹窗');
  record((await root.js(`document.querySelector('#admin-modal-root')?.innerText || ''`)).includes('两步验证尚未开启'), '设置弹窗显示当前未开启');
  await click(root, '#totp-start');
  await waitFor(root, `!!document.querySelector('#totp-secret')`, '生成 TOTP 密钥');
  const secret = (await root.js(`document.querySelector('#totp-secret').textContent.trim()`));
  record(/^[A-Z2-7]{32}$/.test(secret), '生成 32 位 Base32 TOTP 密钥', `${secret.slice(0, 4)}…（剩余字符不在报告中保留）`);
  await shot(root, 'funding-09-totp-setup.png');
  await setValue(root, '#totp-enable-code', totpAt(secret));
  await click(root, '#totp-enable-submit');
  await waitFor(root, `!document.querySelector('#totp-enable-form') && !document.querySelector('.overlay')`, '完成 TOTP 绑定');
  await waitFor(root, `document.querySelector('[data-action="two-factor"]')?.classList.contains('is-secured')`, '两步验证状态按钮已更新');
  record(true, '开启后顶栏显示两步验证已保护');

  await click(root, '[data-action="logout"]');
  await waitFor(root, `!!document.querySelector('#login-form')`, '退出后台');
  await browserLoginAdmin(root, ADMIN.username, ADMIN.password);
  await waitFor(root, `!!document.querySelector('#twofa-code')`, '密码通过后出现 TOTP 挑战');
  record(!(await root.js(`!!document.querySelector('.admin-shell')`)), '仅输入密码不会建立管理后台会话');
  await shot(root, 'funding-10-totp-challenge.png');
  await setValue(root, '#twofa-code', totpAt(secret));
  await click(root, '#twofa-submit');
  await waitFor(root, `!!document.querySelector('.admin-shell') && !!document.querySelector('#admin-view h1')`, 'TOTP 验证码登录成功');
  record(true, '输入认证器验证码后成功进入后台');

  await click(root, '[data-action="two-factor"]');
  await waitFor(root, `!!document.querySelector('#totp-disable-form')`, '已开启状态的两步验证弹窗');
  record((await root.js(`document.querySelector('#admin-modal-root')?.innerText || ''`)).includes('两步验证已开启'), '设置弹窗显示两步验证已开启');
  await setValue(root, '#totp-disable-password', ADMIN.password);
  await setValue(root, '#totp-disable-code', totpAt(secret));
  await click(root, '#totp-disable-submit');
  await waitFor(root, `!document.querySelector('.overlay') && !document.querySelector('[data-action="two-factor"]')?.classList.contains('is-secured')`, '关闭两步验证');
  record(true, '验证密码与当前验证码后成功关闭两步验证');

  section('4. 浏览器质量检查');
  record(pageErrors.length === 0, '页面无未捕获异常', pageErrors.join(' | '));
  record(consoleErrors.length === 0, '浏览器控制台无报错', consoleErrors.join(' | '));
  record(failedRequests.length === 0, '无意外失败的网络请求', failedRequests.join(' | '));
  record(screenshots.length === 11, `已生成 ${screenshots.length} 张资金/管理后台验收截图`);
  console.log(`\nFUNDING E2E 通过：${checks.length} 条断言，${screenshots.length} 张截图。`);
} catch (error) {
  runError = error;
  console.error('\nFUNDING E2E FAILED:', error.stack || error);
} finally {
  await Promise.all(opened.map((b) => b.close().catch(() => {})));
  const report = {
    ok: !runError && checks.every((c) => c.ok),
    checks,
    screenshots,
    pageErrors,
    consoleErrors,
    failedRequests,
    error: runError ? String(runError.stack || runError) : null,
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}
