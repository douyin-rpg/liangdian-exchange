// Lumen Admin end-to-end verification.
// Requires the local server on http://127.0.0.1:4317 with a freshly reset database.
// Run: npm run test:e2e:admin   (from lumen-sandbox/)
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SHOTS = path.join(ROOT, 'artifacts', 'admin-screenshots');
const REPORT = path.join(ROOT, 'artifacts', 'admin-e2e-report.json');
mkdirSync(SHOTS, { recursive: true });

const BASE = (process.env.ADMIN_E2E_BASE_URL || 'http://127.0.0.1:4317').replace(/\/$/, '');
const ADMIN_USER = process.env.ADMIN_E2E_USERNAME || 'admin';
const ADMIN_PASS = process.env.ADMIN_E2E_PASSWORD || 'Admin1234!';
const NEW_ADMIN_PASS = 'AdminRotated456!';
const USER = { username: 'e2e_user', displayName: '风控观察账户', password: 'UserPass123!' };
const OPS = { username: 'e2e_ops', displayName: '运营验收员', password: 'OpsInitial123!' };
const OPS_NEW_PASSWORD = 'OpsUpdated456!';
const AUDITOR = { username: 'e2e_audit', displayName: '审计验收员', password: 'AuditInitial123!' };

const checks = [];
const screenshots = [];
const pageErrors = [];
const consoleErrors = [];
const failedRequests = [];
let runError = null;
let finished = false;

function record(ok, label, detail = '') {
  checks.push({ ok: Boolean(ok), label, detail: detail || undefined });
  console.log(`${ok ? '  ok  ' : '  FAIL'} · ${label}${detail ? ` — ${detail}` : ''}`);
}
function check(value, label, detail = '') { record(Boolean(value), label, detail); }
function section(title) { console.log(`\n${title}`); }

const b = await openBrowser({ port: Number(process.env.ADMIN_E2E_PORT || 9463), width: 1440, height: 1000, profileName: 'admin-e2e' });
b.on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'unknown exception'));
b.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push((p.args || []).map((a) => a.value || a.description || '').join(' ')); });
b.on('Network.responseReceived', (p) => { if (p.response?.status >= 400) failedRequests.push({ status: p.response.status, url: p.response.url }); });

async function js(expr) { return b.js(expr); }
async function waitFor(expr, label, timeout = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await b.js(`Boolean(${expr})`)) return; } catch { /* context can be replacing during navigation */ }
    await sleep(110);
  }
  throw new Error(`等待超时：${label}`);
}
async function setValue(selector, value) {
  const result = await b.js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  if (!result) throw new Error(`找不到输入框：${selector}`);
}
async function click(selector) {
  const result = await b.js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled) return false; el.click(); return true; })()`);
  if (!result) throw new Error(`找不到可点击元素：${selector}`);
}
async function textOf(selector) { return (await b.js(`document.querySelector(${JSON.stringify(selector)})?.innerText || ''`)).trim(); }
async function waitText(selector, needle, label = needle, timeout = 12000) {
  await waitFor(`document.querySelector(${JSON.stringify(selector)})?.innerText.includes(${JSON.stringify(needle)})`, label, timeout);
}
async function shot(name, { fullPage = false } = {}) {
  await sleep(210);
  await b.screenshot(path.join(SHOTS, name), { fullPage });
  screenshots.push(name);
  console.log(`  shot · ${name}`);
}
async function gotoRoute(route, heading) {
  await b.js(`location.hash = '#/${route}'`);
  await waitFor(`document.querySelector('#admin-view h1')?.innerText.trim() === ${JSON.stringify(heading)} && !document.querySelector('#admin-view .loading-block')`, `${heading} 页面`);
  await sleep(160);
}
async function submitLogin(username, password) {
  await waitFor(`!!document.querySelector('#login-form')`, '登录表单');
  await setValue('#login-username', username);
  await setValue('#login-password', password);
  await b.js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('#admin-view h1') || (!!document.querySelector('#login-error') && !document.querySelector('#login-error').hidden)`, '登录响应');
  await sleep(160);
}
async function loginAs(username, password, roleLabel) {
  await submitLogin(username, password);
  await waitFor(`!!document.querySelector('#admin-view h1') && !document.querySelector('#admin-view .loading-block')`, '登录后进入管理台');
  const role = (await textOf('.topbar-user-copy small')).trim();
  check(role === roleLabel, `${username} 登录后角色为 ${roleLabel}`, role);
  check(!(await js(`!!document.querySelector('#login-form')`)), `${username} 已进入管理台`);
}
async function logout() {
  await click('[data-action="logout"]');
  await waitFor(`!!document.querySelector('#login-form')`, '退出后回到登录页');
  await sleep(200);
}
async function openCreateAdmin(account) {
  await click('#add-admin-button');
  await waitFor(`!!document.querySelector('#create-admin-form')`, '新增管理员弹窗');
  await sleep(220);
  await setValue('#new-admin-username', account.username);
  await setValue('#new-admin-display', account.displayName);
  await setValue('#new-admin-role', account.role);
  await setValue('#new-admin-password', account.password);
  await setValue('#new-admin-password-confirm', account.password);
  await click('#create-admin-submit');
  await waitFor(`!document.querySelector('.overlay')`, '新增管理员弹窗关闭');
  await waitFor(`!document.querySelector('#admin-view .loading-block') && document.querySelector('.admins-table')?.innerText.includes(${JSON.stringify(`@${account.username}`)})`, `新增管理员 @${account.username} 出现在列表`);
  await sleep(160);
}

try {
  section('1. 未登录状态与登录校验');
  await b.goto(`${BASE}/admin.html`, 1800);
  check((await js(`document.title`)) === '登录 · Lumen Admin', '管理登录页标题正确');
  check(await js(`!!document.querySelector('#login-form')`), '未登录只显示登录表单');
  check((await js(`document.querySelectorAll('.nav-link').length`)) === 0, '登录前没有后台导航');
  check((await js(`document.documentElement.scrollWidth <= window.innerWidth`)) === true, '桌面登录页无横向溢出');
  await shot('admin-01-login-desktop.png');

  await setValue('#login-username', ADMIN_USER);
  await setValue('#login-password', 'DefinitelyWrong999!');
  await b.js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('#login-error') && !document.querySelector('#login-error').hidden`, '错误密码反馈');
  check((await textOf('#login-error')).length > 4, '错误密码有明确错误提示', await textOf('#login-error'));
  check(await js(`!!document.querySelector('#login-form')`), '错误密码不会进入后台');
  await shot('admin-02-login-error.png');

  await setValue('#login-password', ADMIN_PASS);
  await b.js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('#admin-view h1') && !document.querySelector('#admin-view .loading-block')`, '管理员登录进入总览');
  check((await textOf('.topbar-user-copy small')) === '超级管理员', '默认管理员以超级管理员角色登录');
  check((await js(`document.querySelectorAll('.nav-link').length`)) === 7, '超级管理员看到全部 7 个后台导航');
  check((await textOf('#admin-view h1')) === '运营总览', '登录后默认进入运营总览');

  section('2. 运营总览与真实数据状态');
  check((await js(`document.querySelectorAll('.kpi-card').length`)) === 4, '总览展示 4 个核心 KPI 卡片');
  check((await js(`document.querySelectorAll('.mini-card').length`)) === 4, '总览展示 4 项业务活动');
  const badge = await textOf('.page-head-actions .badge');
  check(badge.includes('公开行情') || badge.includes('行情'), '总览展示公开行情状态', badge);
  const overviewText = await textOf('#admin-view');
  check(overviewText.includes('币种行情 · CoinGecko') && overviewText.includes('交易所榜单 · CoinStats'), '总览展示两个真实数据源状态');
  check((await js(`document.documentElement.scrollWidth <= window.innerWidth`)) === true, '桌面总览无横向溢出');
  await shot('admin-03-overview-desktop.png');

  section('3. 用户管理：搜索、档案、停用、恢复与会话撤销');
  const reg = await b.js(`(async () => { const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(${JSON.stringify(USER)}) }); const j = await r.json(); return { status: r.status, ok: j.ok, user: j.data?.user }; })()`);
  check(reg.status === 201 && reg.ok && reg.user?.username === USER.username, '在前台注册一个用户用于后台验收', `user #${reg.user?.id}`);
  await click('a[data-nav="users"]');
  await waitFor(`document.querySelector('#admin-view h1')?.innerText.trim() === '用户管理' && !document.querySelector('#admin-view .loading-block')`, '用户管理页');
  await waitFor(`document.querySelectorAll('.users-table tbody tr').length === 2`, '用户表包含 demo 与新增用户');
  check((await textOf('.users-table tbody')).includes('@e2e_user'), '用户列表展示新增的 e2e_user');
  check((await textOf('.page-head-actions')).includes('2'), '用户列表总数更新为 2');
  await shot('admin-04-users-desktop.png');

  await setValue('#user-search', 'e2e_user');
  await b.js(`document.querySelector('#users-filter').requestSubmit()`);
  await waitFor(`document.querySelectorAll('.users-table tbody tr').length === 1 && document.querySelector('.users-table tbody')?.innerText.includes('@e2e_user') && !document.querySelector('#admin-view .loading-block')`, '搜索过滤用户');
  check((await textOf('.result-count')).includes('共 1'), '用户搜索结果显示 1 条');
  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.overlay .drawer .drawer-title') && !!document.querySelector('.drawer .detail-stats')`, '用户档案抽屉');
  let drawerText = await textOf('.drawer');
  check(drawerText.includes('@e2e_user') && drawerText.includes('$25,000.00'), '用户抽屉展示身份与虚拟资产', drawerText.slice(0, 70));
  check((await js(`document.querySelectorAll('.drawer .detail-tab-panel').length`)) === 4, '用户抽屉包含 4 个数据分组');
  await click('.drawer [data-detail-tab="trading"]');
  check((await js(`!document.querySelector('.drawer [data-detail-panel="trading"]').hidden && document.querySelector('.drawer [data-detail-panel="balances"]').hidden`)), '用户抽屉的分组 Tab 可切换');
  await click('.drawer [data-detail-tab="balances"]');
  await shot('admin-05-user-drawer.png');
  await click('.drawer [data-action="close-overlay"]');
  await waitFor(`!document.querySelector('.overlay')`, '关闭用户抽屉');

  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.drawer [data-open-user-status]')`, '停用用户按钮');
  await click('.drawer [data-open-user-status]');
  await waitFor(`!!document.querySelector('.overlay .modal #user-status-form')`, '停用确认弹窗');
  await sleep(220);
  check((await textOf('.overlay .modal-head h2')).includes('停用用户账户'), '停用确认弹窗标题正确');
  check((await textOf('.overlay .modal')).includes('立即撤销'), '停用确认说明告知会话撤销后果');
  await shot('admin-06-user-disable-confirm.png');
  await click('#status-submit');
  await waitFor(`!document.querySelector('#status-form-error').hidden`, '停用原因必填校验');
  check((await textOf('#status-form-error')).includes('原因'), '停用前必须填写操作原因');
  await setValue('#status-reason', '自动化验收：停用并验证会话立即失效');
  await click('#status-submit');
  await waitFor(`!document.querySelector('.overlay')`, '停用提交后弹窗关闭');
  await waitFor(`document.querySelector('.users-table tbody')?.innerText.includes('已停用') && !document.querySelector('#admin-view .loading-block')`, '用户列表显示已停用');
  check((await textOf('.users-table tbody')).includes('已停用'), '停用后用户列表状态为“已停用”');
  check((await textOf('.admin-toast-root')).includes('已停用用户'), '停用成功 toast 显示用户名');
  const afterDisable = await b.js(`fetch('/api/me').then(r => r.status)`);
  check(afterDisable === 401, '停用用户后，其旧会话立即失效（/api/me = 401）', String(afterDisable));

  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.drawer [data-open-user-status]')`, '恢复用户按钮');
  check((await textOf('.drawer')).includes('账户已被'), '停用用户档案显示停用原因与操作者');
  await click('.drawer [data-open-user-status]');
  await waitFor(`!!document.querySelector('.overlay .modal #user-status-form')`, '恢复确认弹窗');
  await setValue('#status-reason', '自动化验收：恢复正常账户');
  await click('#status-submit');
  await waitFor(`!document.querySelector('.overlay')`, '恢复提交后弹窗关闭');
  await waitFor(`document.querySelector('.users-table tbody')?.innerText.includes('正常') && !document.querySelector('.users-table tbody')?.innerText.includes('已停用') && !document.querySelector('#admin-view .loading-block')`, '用户恢复为正常状态');
  check((await textOf('.users-table tbody')).includes('正常'), '恢复后用户列表状态为“正常”');

  section('3B. 虚拟余额调整：校验、入账、账本与档案刷新');
  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.drawer [data-open-balance-adjust]')`, '用户余额调整入口');
  check((await textOf('.drawer [data-open-balance-adjust]')).includes('调整可用 USDT'), '管理员可在用户档案中看到余额调整入口');
  await click('.drawer [data-open-balance-adjust]');
  await waitFor(`!!document.querySelector('#balance-adjust-form')`, '余额调整弹窗');
  await sleep(220);
  check((await textOf('.overlay .modal-head h2')).includes('调整可用 USDT'), '余额调整弹窗标题正确');
  check((await js(`document.querySelector('#balance-adjust-form [name="direction"]:checked')?.value`)) === 'credit', '余额调整默认方向为增加可用余额');
  await shot('admin-19-balance-modal.png');
  await setValue('#balance-amount', '0');
  await setValue('#balance-reason', '');
  await click('#balance-submit');
  await waitFor(`!document.querySelector('#balance-adjust-error').hidden`, '余额调整金额校验');
  check((await textOf('#balance-adjust-error')).includes('大于 0'), '余额调整校验：金额必须大于 0');
  await setValue('#balance-amount', '1000001');
  await click('#balance-submit');
  await waitFor(`!document.querySelector('#balance-adjust-error').hidden && document.querySelector('#balance-adjust-error').innerText.includes('1,000,000')`, '余额调整单笔上限校验');
  check((await textOf('#balance-adjust-error')).includes('单次调整'), '余额调整校验：单笔不能超过 1,000,000 USDT');
  await setValue('#balance-amount', '125.5');
  await setValue('#balance-reason', '自动化验收：运营补偿入账');
  await sleep(120);
  check((await textOf('#balance-preview')).includes('$25,125.50'), '调整后可用余额预览随时间更新', await textOf('#balance-preview'));
  await click('#balance-submit');
  await waitFor(`!!document.querySelector('.drawer .detail-stats') && document.querySelector('.drawer .detail-stats').innerText.includes('$25,125.50') && !document.querySelector('#admin-view .loading-block')`, '余额调整后重新打开已更新的用户档案', 15000);
  check((await textOf('.admin-toast-root')).includes('已增加 @e2e_user 可用 USDT 125.50'), '增加余额成功 toast 包含用户与金额', await textOf('.admin-toast-root'));
  check((await textOf('.drawer .detail-stats')).includes('$25,125.50'), '用户档案可用 USDT 更新为 25,125.50');
  await click('.drawer [data-detail-tab="ledger"]');
  await waitFor(`!document.querySelector('.drawer [data-detail-panel="ledger"]').hidden`, '余额调整后查看用户账本');
  const adjustedLedger = await textOf('.drawer [data-detail-panel="ledger"]');
  check(adjustedLedger.includes('admin_adjustment') && adjustedLedger.includes('+125.5') && adjustedLedger.includes('运营补偿入账'), '后台调整写入用户账本并显示管理员备注');
  await shot('admin-20-balance-updated.png');
  await click('.drawer [data-action="close-overlay"]');
  await waitFor(`!document.querySelector('.overlay')`, '关闭调整后的用户抽屉');

  section('4. 管理员与角色：新增、重置密码、停用与恢复');
  await click('a[data-nav="admins"]');
  await waitFor(`document.querySelector('#admin-view h1')?.innerText.trim() === '管理员' && !document.querySelector('#admin-view .loading-block')`, '管理员页面');
  check((await js(`document.querySelectorAll('.admins-table tbody tr').length`)) === 1, '初始管理员列表只有默认管理员');
  await shot('admin-07-admins-desktop.png');
  await click('#add-admin-button');
  await waitFor(`!!document.querySelector('#create-admin-form')`, '新增管理员弹窗');
  await sleep(220);
  check((await textOf('.overlay .modal-head h2')).includes('新增管理员'), '新增管理员弹窗打开');
  await shot('admin-08-create-admin-modal.png');
  await setValue('#new-admin-username', OPS.username);
  await setValue('#new-admin-display', OPS.displayName);
  await setValue('#new-admin-role', 'operator');
  await setValue('#new-admin-password', OPS.password);
  await setValue('#new-admin-password-confirm', OPS.password);
  await click('#create-admin-submit');
  await waitFor(`!document.querySelector('.overlay')`, '创建运营管理员弹窗关闭');
  await waitFor(`!document.querySelector('#admin-view .loading-block') && document.querySelector('.admins-table')?.innerText.includes('@e2e_ops')`, '运营管理员出现在列表');
  await openCreateAdmin({ ...AUDITOR, role: 'auditor' });
  await waitFor(`document.querySelectorAll('.admins-table tbody tr').length === 3`, '管理员列表共 3 人');
  check((await textOf('.admins-table tbody')).includes('运营管理员') && (await textOf('.admins-table tbody')).includes('审计员'), '管理员列表展示角色中文标签');
  await shot('admin-09-admins-three-members.png');

  await click('[data-reset-admin][data-admin-name="e2e_ops"]');
  await waitFor(`!!document.querySelector('#reset-admin-form')`, '重置管理员密码弹窗');
  await sleep(220);
  await setValue('#reset-admin-password', OPS_NEW_PASSWORD);
  await setValue('#reset-admin-password-confirm', OPS_NEW_PASSWORD);
  await click('#reset-admin-submit');
  await waitFor(`!document.querySelector('.overlay')`, '重置密码弹窗关闭');
  await waitFor(`!document.querySelector('#admin-view .loading-block') && !!document.querySelector('.admin-toast')`, '重置后刷新管理员列表');
  check((await textOf('.admin-toast-root')).includes('密码已重置'), '重置密码成功 toast');

  await click('[data-toggle-admin][data-admin-name="e2e_ops"]');
  await waitFor(`!!document.querySelector('#toggle-admin-submit')`, '停用管理员确认');
  await sleep(220);
  await click('#toggle-admin-submit');
  await waitFor(`!document.querySelector('.overlay')`, '停用管理员后弹窗关闭');
  await waitFor(`!document.querySelector('#admin-view .loading-block') && [...document.querySelectorAll('.admins-table tbody tr')].some((row) => row.innerText.includes('@e2e_ops') && row.innerText.includes('已停用'))`, '管理员状态已停用');
  check((await js(`[...document.querySelectorAll('.admins-table tbody tr')].some((row) => row.innerText.includes('@e2e_ops') && row.innerText.includes('已停用'))`)), '管理员可被停用');
  await click('[data-toggle-admin][data-admin-name="e2e_ops"]');
  await waitFor(`!!document.querySelector('#toggle-admin-submit')`, '恢复管理员确认');
  await click('#toggle-admin-submit');
  await waitFor(`!document.querySelector('.overlay')`, '恢复管理员后弹窗关闭');
  await waitFor(`!document.querySelector('#admin-view .loading-block') && [...document.querySelectorAll('.admins-table tbody tr')].some((row) => row.innerText.includes('@e2e_ops') && row.innerText.includes('正常'))`, '管理员状态已恢复');
  check(true, '管理员停用后可以恢复');

  section('5. 最小权限：运营管理员');
  await logout();
  await loginAs(OPS.username, OPS_NEW_PASSWORD, '运营管理员');
  await gotoRoute('overview', '运营总览');
  check((await js(`document.querySelectorAll('.nav-link').length`)) === 6, '运营管理员看不到“管理员”导航');
  check((await js(`!document.querySelector('a[data-nav="admins"]')`)) === true, '运营管理员菜单不含 admins 入口');
  await b.js(`location.hash = '#/admins'`);
  await waitFor(`location.hash === '#/overview' && document.querySelector('#admin-view h1')?.innerText.trim() === '运营总览' && !document.querySelector('#admin-view .loading-block')`, '运营管理员访问管理员路由被重定向');
  check(true, '运营管理员直接访问 #/admins 被前端重定向到总览');
  const opsDenied = await b.js(`fetch('/api/admin/admins').then(async (r) => ({ status: r.status, body: await r.json() })).then((x) => JSON.stringify(x))`);
  const opsDeniedJson = JSON.parse(opsDenied);
  check(opsDeniedJson.status === 403 && opsDeniedJson.body?.ok === false, '运营管理员调用管理员 API 被后端 403 拒绝');
  await gotoRoute('users', '用户管理');
  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.drawer .detail-stats')`, '运营管理员查看用户档案');
  check((await js(`!!document.querySelector('.drawer [data-open-user-status]')`)) === true, '运营管理员可对用户执行状态管理');
  check((await js(`!!document.querySelector('.drawer [data-open-balance-adjust]')`)) === true, '运营管理员可使用余额调整入口');
  await click('.drawer [data-open-balance-adjust]');
  await waitFor(`!!document.querySelector('#balance-adjust-form')`, '运营管理员余额调整弹窗');
  await sleep(220);
  await click('#balance-adjust-form [name="direction"][value="debit"]');
  await setValue('#balance-amount', '999999');
  await setValue('#balance-reason', '自动化验收：验证不能超额扣减');
  await click('#balance-submit');
  await waitFor(`!document.querySelector('#balance-adjust-error').hidden`, '扣减超额校验');
  check((await textOf('#balance-adjust-error')).includes('不能超过当前可用余额'), '扣减金额不能超过当前可用余额');
  await setValue('#balance-amount', '25.25');
  await setValue('#balance-reason', '自动化验收：运营扣减');
  await click('#balance-submit');
  await waitFor(`!!document.querySelector('.drawer .detail-stats') && document.querySelector('.drawer .detail-stats').innerText.includes('$25,100.25') && !document.querySelector('#admin-view .loading-block')`, '运营扣减后档案可用余额更新', 15000);
  check((await textOf('.admin-toast-root')).includes('已扣减 @e2e_user 可用 USDT 25.25'), '运营管理员扣减成功并提示金额');
  check((await textOf('.drawer .detail-stats')).includes('$25,100.25'), '运营扣减后可用 USDT 为 25,100.25');
  await click('.drawer [data-detail-tab="ledger"]');
  await waitFor(`!document.querySelector('.drawer [data-detail-panel="ledger"]').hidden`, '运营扣减后查看用户账本');
  const operatorAdjustedLedger = await textOf('.drawer [data-detail-panel="ledger"]');
  check(operatorAdjustedLedger.includes('admin_adjustment') && operatorAdjustedLedger.includes('-25.25') && operatorAdjustedLedger.includes('运营扣减'), '运营扣减写入用户账本并带原因');
  await shot('admin-21-operator-balance-result.png');
  await click('.drawer [data-action="close-overlay"]');
  await waitFor(`!document.querySelector('.overlay')`, '关闭用户抽屉（运营）');
  await shot('admin-10-operator-users.png');
  await logout();

  section('6. 最小权限：只读审计员');
  await loginAs(AUDITOR.username, AUDITOR.password, '审计员');
  await gotoRoute('users', '用户管理');
  check((await js(`!document.querySelector('a[data-nav="admins"]')`)) === true, '审计员菜单不含 admins 入口');
  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.drawer .detail-stats')`, '审计员查看用户档案');
  check((await js(`!document.querySelector('.drawer [data-open-user-status]')`)) === true, '审计员看不到用户停用/恢复按钮');
  check((await js(`!document.querySelector('.drawer [data-open-balance-adjust]')`)) === true, '审计员看不到余额调整按钮');
  check((await textOf('.drawer .drawer-body')).includes('可用 USDT'), '审计员可只读查看用户资产');
  await click('.drawer [data-action="close-overlay"]');
  await waitFor(`!document.querySelector('.overlay')`, '关闭用户抽屉（审计员）');
  const auditDenied = await b.js(`(async () => { const list = await fetch('/api/admin/users?search=e2e_user').then((r) => r.json()); const id = list.data?.items?.[0]?.id; if (!id) return JSON.stringify({ error: 'user not found' }); const r = await fetch('/api/admin/users/' + id + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'disabled', reason: '不应成功的越权请求' }) }); return JSON.stringify({ status: r.status, body: await r.json() }); })()`);
  const auditDeniedJson = JSON.parse(auditDenied);
  check(auditDeniedJson.status === 403 && auditDeniedJson.body?.ok === false, '审计员修改用户状态的 API 请求被后端 403 拒绝');
  const auditBalanceDenied = await b.js(`(async () => { const list = await fetch('/api/admin/users?search=e2e_user').then((r) => r.json()); const id = list.data?.items?.[0]?.id; if (!id) return JSON.stringify({ error: 'user not found' }); const r = await fetch('/api/admin/users/' + id + '/balance-adjustments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direction: 'credit', amount: '10', reason: '不应成功的越权调整' }) }); return JSON.stringify({ status: r.status, body: await r.json() }); })()`);
  const auditBalanceDeniedJson = JSON.parse(auditBalanceDenied);
  check(auditBalanceDeniedJson.status === 403 && auditBalanceDeniedJson.body?.ok === false, '审计员调用余额调整 API 被后端 403 拒绝');
  await logout();

  section('7. 审计日志：失败登录、越权、状态变更均可追溯');
  await loginAs(ADMIN_USER, ADMIN_PASS, '超级管理员');
  await gotoRoute('audit', '审计日志');
  check((await js(`document.querySelectorAll('.audit-table tbody tr').length`)) >= 8, '审计日志包含本轮后台操作记录');
  const auditText = await textOf('#admin-view');
  check(auditText.includes('登录失败') && auditText.includes('越权拦截') && auditText.includes('用户状态变更') && auditText.includes('创建管理员') && auditText.includes('调整用户余额'), '审计日志覆盖失败登录、越权拦截、用户状态、余额调整和管理员操作');
  await shot('admin-11-audit-desktop.png');

  await setValue('#audit-action', 'user.balance_adjusted');
  await b.js(`document.querySelector('#audit-filter').requestSubmit()`);
  await waitFor(`!document.querySelector('#admin-view .loading-block') && document.querySelectorAll('.audit-table tbody tr').length === 2 && document.querySelector('.audit-table tbody').innerText.includes('调整用户余额')`, '审计按余额调整动作筛选');
  check((await textOf('.audit-table tbody')).includes('调整用户余额') && (await textOf('.audit-table tbody')).includes('e2e_ops'), '审计日志可按余额调整动作筛选并区分操作人');
  await click('#audit-filter-reset');
  await waitFor(`!document.querySelector('#admin-view .loading-block')`, '重置余额调整审计筛选');

  await setValue('#audit-action', 'admin.created');
  await b.js(`document.querySelector('#audit-filter').requestSubmit()`);
  await waitFor(`!document.querySelector('#admin-view .loading-block') && document.querySelectorAll('.audit-table tbody tr').length === 2 && document.querySelector('.audit-table tbody').innerText.includes('创建管理员')`, '审计按动作筛选');
  check(true, '审计日志可按动作筛选（admin.created 命中 2 条）');
  await click('#audit-filter-reset');
  await waitFor(`!document.querySelector('#admin-view .loading-block')`, '重置审计筛选');
  await setValue('#audit-outcome', 'failure');
  await b.js(`document.querySelector('#audit-filter').requestSubmit()`);
  await waitFor(`!document.querySelector('#admin-view .loading-block') && document.querySelectorAll('.audit-table tbody tr').length >= 2 && document.querySelectorAll('.audit-table tbody tr .outcome-badge.is-fail').length === document.querySelectorAll('.audit-table tbody tr').length`, '审计按失败结果筛选');
  check(true, '审计日志可按失败结果筛选');
  await click('#audit-filter-reset');
  await waitFor(`!document.querySelector('#admin-view .loading-block')`, '再次重置审计筛选');
  await setValue('#audit-search', 'e2e_ops');
  await b.js(`document.querySelector('#audit-filter').requestSubmit()`);
  await waitFor(`!document.querySelector('#admin-view .loading-block') && document.querySelector('.audit-table tbody')?.innerText.includes('e2e_ops')`, '审计按关键词搜索');
  check((await textOf('.audit-table tbody')).includes('e2e_ops'), '审计日志可按关键词搜索');
  await click('#audit-filter-reset');
  await waitFor(`!document.querySelector('#admin-view .loading-block')`, '返回完整审计列表');
  await b.js(`document.querySelector('.audit-detail summary')?.click()`);
  await sleep(200);
  check(await js(`!!document.querySelector('.audit-detail[open] pre')`), '审计技术详情可展开查看');
  await shot('admin-12-audit-detail.png');

  section('8. 修改自己的密码与重新登录');
  await gotoRoute('overview', '运营总览');
  await click('[data-action="change-password"]');
  await waitFor(`!!document.querySelector('#password-form')`, '修改密码弹窗');
  await sleep(220);
  await setValue('#current-password', ADMIN_PASS);
  await setValue('#new-password', NEW_ADMIN_PASS);
  await setValue('#new-password-confirm', NEW_ADMIN_PASS);
  await click('#password-submit');
  await waitFor(`!!document.querySelector('#login-form')`, '改密后回到登录页');
  await sleep(220);
  check((await textOf('#login-error')).includes('密码已更新'), '改密成功后提示使用新密码登录');
  check((await js(`document.querySelector('#login-error').classList.contains('is-success')`)) === true, '改密成功提示为绿色成功态');
  await setValue('#login-username', ADMIN_USER);
  await setValue('#login-password', ADMIN_PASS);
  await b.js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('#login-error') && !document.querySelector('#login-error').hidden && !document.querySelector('#admin-view')`, '旧密码登录失败');
  check(true, '修改密码后旧密码无法登录');
  await setValue('#login-password', NEW_ADMIN_PASS);
  await b.js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('#admin-view h1') && !document.querySelector('#admin-view .loading-block')`, '新密码登录成功');
  check(true, '修改密码后可以使用新密码重新登录');
  await gotoRoute('overview', '运营总览');

  section('9. 390px 手机视口与响应式抽屉');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(350);
  check((await js(`window.innerWidth`)) === 390, '手机视口宽度 390px');
  check((await js(`document.documentElement.scrollWidth <= 390`)) === true, '手机运营总览无横向溢出');
  await shot('admin-13-overview-mobile.png', { fullPage: true });
  await click('#admin-menu-toggle');
  await waitFor(`document.querySelector('#admin-shell').classList.contains('is-nav-open')`, '手机侧边导航展开');
  check((await textOf('.sidebar')).includes('用户管理'), '手机端侧边导航可打开');
  await shot('admin-14-mobile-nav.png');
  await click('a[data-nav="users"]');
  await waitFor(`document.querySelector('#admin-view h1')?.innerText.trim() === '用户管理' && !document.querySelector('#admin-view .loading-block')`, '手机用户管理页');
  check((await js(`!document.querySelector('#admin-shell').classList.contains('is-nav-open')`)) === true, '手机点击导航后侧边栏自动关闭');
  check((await js(`document.documentElement.scrollWidth <= 390`)) === true, '手机用户管理无页面横向溢出');
  await shot('admin-15-users-mobile.png', { fullPage: true });
  await click('[data-open-user]');
  await waitFor(`!!document.querySelector('.drawer .detail-stats')`, '手机用户抽屉');
  check((await js(`document.documentElement.scrollWidth <= 390`)) === true, '手机用户抽屉无横向溢出');
  await shot('admin-16-user-drawer-mobile.png');
  await click('.drawer [data-open-balance-adjust]');
  await waitFor(`!!document.querySelector('#balance-adjust-form')`, '手机余额调整弹窗');
  await sleep(220);
  check((await js(`document.documentElement.scrollWidth <= 390`)) === true, '手机余额调整弹窗无横向溢出');
  check((await js(`document.querySelector('#balance-adjust-form').getBoundingClientRect().right <= 390`)) === true, '手机余额调整弹窗完整位于视口内');
  await shot('admin-22-balance-mobile.png');
  await click('.overlay:last-child .modal-close');
  await waitFor(`document.querySelectorAll('.overlay').length === 1`, '关闭手机余额调整弹窗');
  await click('.drawer [data-action="close-overlay"]');
  await waitFor(`!document.querySelector('.overlay')`, '关闭手机用户抽屉');
  await b.js(`location.hash = '#/audit'`);
  await waitFor(`document.querySelector('#admin-view h1')?.innerText.trim() === '审计日志' && !document.querySelector('#admin-view .loading-block')`, '手机审计日志页');
  check((await js(`document.documentElement.scrollWidth <= 390`)) === true, '手机审计日志页无页面横向溢出（宽表局部滚动）');
  await shot('admin-17-audit-mobile.png', { fullPage: true });
  await b.js(`location.hash = '#/admins'`);
  await waitFor(`document.querySelector('#admin-view h1')?.innerText.trim() === '管理员' && !document.querySelector('#admin-view .loading-block')`, '手机管理员页');
  check((await js(`document.documentElement.scrollWidth <= 390`)) === true, '手机管理员页无页面横向溢出');
  await shot('admin-18-admins-mobile.png', { fullPage: true });
} catch (error) {
  runError = error.stack || String(error);
  record(false, `自动化流程中断：${error.message || error}`);
  try { await b.screenshot(path.join(SHOTS, '99-admin-failure.png')); screenshots.push('99-admin-failure.png'); } catch { /* ignore */ }
} finally {
  finished = true;
  await b.close();
  const allowed = [
    (f) => f.status === 401 && f.url.endsWith('/api/admin/auth/me'),
    (f) => f.status === 401 && f.url.endsWith('/api/admin/auth/login'),
    (f) => f.status === 403 && f.url.endsWith('/api/admin/admins'),
    (f) => f.status === 403 && /\/api\/admin\/users\/\d+\/status$/.test(f.url),
    (f) => f.status === 403 && /\/api\/admin\/users\/\d+\/balance-adjustments$/.test(f.url),
    (f) => f.status === 401 && f.url.endsWith('/api/me'),
  ];
  const unexpectedRequests = failedRequests.filter((f) => !allowed.some((predicate) => predicate(f)));
  check(unexpectedRequests.length === 0, '没有意外的失败网络请求', unexpectedRequests.map((f) => `${f.status} ${f.url}`).join(' | '));
  check(pageErrors.length === 0, '页面没有未捕获异常', pageErrors.slice(0, 2).join(' | '));
  check(consoleErrors.length === 0, '浏览器控制台没有额外报错', consoleErrors.slice(0, 2).join(' | '));
  const passed = checks.filter((item) => item.ok).length;
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE,
    ok: passed === checks.length && !runError,
    summary: { total: checks.length, passed, failed: checks.length - passed },
    checks,
    screenshots,
    expectedFailureExamples: [...new Set(failedRequests.map((f) => `${f.status} ${f.url.replace(BASE, '')}`))],
    pageErrors,
    consoleErrors,
    runError,
  };
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(`\n结果：${passed} / ${checks.length} 条通过，${screenshots.length} 张截图`);
  if (!report.ok) {
    console.log(`失败：${checks.filter((item) => !item.ok).map((item) => item.label).join('；')}`);
    process.exitCode = 1;
  } else {
    console.log(`ADMIN E2E 通过：${checks.length} 条断言，${screenshots.length} 张截图。`);
  }
}
