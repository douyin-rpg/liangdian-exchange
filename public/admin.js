/* Lumen Admin — dependency-free ES module. Every dynamic string is escaped before interpolation. */

const root = document.getElementById('admin-app');
const overlayRoot = document.getElementById('admin-modal-root');
const toastRoot = document.getElementById('admin-toast-root');

const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.8-8.8M16 7l3 3M14 9l2 2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 8.2A7.5 7.5 0 0 1 19.6 12M18 15.8A7.5 7.5 0 0 1 4.4 12"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  alert: '<path d="M10.3 3.8 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
  wallet: '<path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/><path d="M17 14h5v5h-5a2.5 2.5 0 0 1 0-5Z"/>',
  sliders: '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="8" cy="5" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="10" cy="19" r="2" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="m3 3 18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 4M6.7 6.7C4.1 8.3 2.5 12 2.5 12s3.5 7 9.5 7c1.7 0 3.2-.5 4.5-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  rotate: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
  power: '<path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0"/>',
  userPlus: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M19 8v6M16 11h6"/>',
  trending: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
  arrowDownLeft: '<path d="M17 7 7 17M16 17H7V8"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4H4l-2.5 2.5V11.5a8.4 8.4 0 0 1 8.4-8.4h2.7A8.4 8.4 0 0 1 21 11.5Z"/><path d="M7.5 10.8h8M7.5 15h5"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13.5" width="4" height="6" rx="2"/><rect x="17" y="13.5" width="4" height="6" rx="2"/><path d="M20 19.5c0 1.8-1.2 2.9-3 2.9h-3"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
};

const ROLES = {
  super_admin: { label: '超级管理员', short: '全权管理', tone: 'orange', icon: 'shield', desc: '平台全部权限，含管理员创建、停用和密码重置。' },
  operator: { label: '运营管理员', short: '日常运营', tone: 'blue', icon: 'sliders', desc: '查看数据与审计，管理用户状态和资金初审；不能操作管理员账号。' },
  auditor: { label: '审计员', short: '只读监督', tone: 'green', icon: 'file', desc: '只读查看平台数据、用户资料、资金报表和完整审计日志。' },
};

const NAV = [
  { key: 'overview', label: '运营总览', icon: 'grid', permission: 'overview:read' },
  { key: 'users', label: '用户管理', icon: 'users', permission: 'users:read' },
  { key: 'support', label: '客服工作台', icon: 'chat', permission: 'support:read' },
  { key: 'announcements', label: '平台公告', icon: 'file', permission: 'announcements:read' },
  { key: 'finance', label: '资金审核', icon: 'wallet', permission: 'finance:read' },
  { key: 'kyc', label: '认证审核', icon: 'file', permission: 'kyc:read' },
  { key: 'rules', label: '业务规则', icon: 'sliders', permission: 'settings:read' },
  { key: 'coins', label: '币种管理', icon: 'trending', permission: 'coins:read' },
  { key: 'lockups', label: '锁仓产品', icon: 'lock', permission: 'lockups:read' },
  { key: 'audit', label: '审计日志', icon: 'shield', permission: 'audit:read' },
  { key: 'admins', label: '管理员', icon: 'key', permission: 'admins:read' },
];

const ACTION_LABELS = {
  'auth.login': '后台登录',
  'auth.login_failed': '登录失败',
  'auth.login_blocked': '登录限流',
  'auth.logout': '退出后台',
  'auth.permission_denied': '越权拦截',
  'auth.password_changed': '修改自身密码',
  'admin.created': '创建管理员',
  'admin.status_changed': '管理员状态变更',
  'admin.password_reset': '重置管理员密码',
  'user.status_changed': '用户状态变更',
  'user.balance_adjusted': '调整用户余额',
  'user.deposit_address_updated': '修改用户充值地址',
  'auth.2fa_challenge': '两步验证挑战',
  'auth.2fa_failed': '两步验证失败',
  'admin.2fa_setup_started': '开始绑定两步验证',
  'admin.2fa_verify_failed': '两步验证码校验失败',
  'admin.2fa_enabled': '开启两步验证',
  'admin.2fa_disabled': '关闭两步验证',
  'deposit.approved': '通过充值审核',
  'deposit.rejected': '驳回充值申请',
  'withdrawal.reviewed': '通过提现初审',
  'withdrawal.rejected': '驳回提现申请',
  'withdrawal.paid': '复核并完成出款',
  'kyc.approved': '通过身份认证',
  'kyc.rejected': '驳回身份认证',
  'settings.updated': '更新业务规则',
  'coin.created': '上架平台币种',
  'coin.updated': '更新平台币种',
  'coin.deleted': '下架平台币种',
  'lockup.created': '新增锁仓产品',
  'lockup.updated': '更新锁仓产品',
  'lockup.deleted': '删除锁仓产品',
  'support.reply': '回复客服会话',
  'support.closed': '关闭客服会话',
  'support.reopened': '重开客服会话',
  'support.priority_changed': '调整客服优先级',
  'support.quick_reply_created': '新增客服快捷话术',
  'support.quick_reply_updated': '更新客服快捷话术',
  'support.quick_reply_deleted': '删除客服快捷话术',
  'support.ai_settings_updated': '更新 AI 客服接口',
  'announcement.created': '发布平台公告',
  'announcement.updated': '更新平台公告',
  'announcement.deleted': '删除平台公告',
};

const AUDIT_ACTIONS = Object.entries(ACTION_LABELS);
const STATUS_LABEL = { active: '正常', disabled: '已停用' };
const ORDER_STATUS = { open: '挂单中', filled: '已成交', cancelled: '已撤销' };
const ORDER_SIDE = { buy: '买入', sell: '卖出' };
const ORDER_TYPE = { market: '市价', limit: '限价' };
const IDLE_TIMEOUTS = new Map();

const state = {
  admin: null,
  permissions: [],
  route: 'overview',
  overview: null,
  users: null,
  support: null,
  audit: null,
  admins: null,
  finance: null,
  kyc: null,
  rules: null,
  coins: null,
  lockups: null,
  kycPending: 0,
  kycQuery: { status: 'all', search: '', page: 1 },
  financeTab: 'deposits',
  financeQuery: { status: 'all', search: '', page: 1 },
  pending2fa: null,
  userQuery: { search: '', status: 'all', page: 1 },
  supportQuery: { search: '', status: 'all', page: 1 },
  announcementsQuery: { search: '', status: 'all', page: 1 },
  auditQuery: { search: '', outcome: 'all', action: '', page: 1 },
  loginNotice: null,
};

let loadSeq = 0;

function icon(name, size = 18) {
  const body = ICONS[name] || ICONS.info;
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function formatNumber(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  return number.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function usd(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  return `$${formatNumber(number, digits)}`;
}

function formatAmount(value, asset = '') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '--';
  const digits = asset === 'USDT' ? 2 : 6;
  return `${number.toLocaleString('en-US', { maximumFractionDigits: digits })}${asset ? ` ${esc(asset)}` : ''}`;
}

function toMillis(ts) {
  if (ts == null || ts === '') return null;
  const n = Number(ts);
  return Number.isFinite(n) ? n : null;
}

function dateTime(ts) {
  const ms = toMillis(ts);
  if (ms == null) return '--';
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms)).replace(/\//g, '-');
}

function dateOnly(ts) {
  const ms = toMillis(ts);
  if (ms == null) return '--';
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)).replace(/\//g, '-');
}

function shortTime(ts) {
  const ms = toMillis(ts);
  if (ms == null) return '--';
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms)).replace(/\//g, '-');
}

function timeAgo(ts) {
  const ms = toMillis(ts);
  if (ms == null) return '--';
  const diff = Date.now() - ms;
  if (diff < 0) return shortTime(ms);
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
  return shortTime(ms);
}

function roleLabel(role) {
  return ROLES[role]?.label || role || '未知角色';
}

function initials(name) {
  const text = String(name || '?').trim();
  return Array.from(text)[0]?.toUpperCase() || '?';
}

function avatarClass(seed) {
  const palette = ['is-orange', 'is-blue', 'is-purple'];
  let hash = 0;
  for (const char of String(seed || '')) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}

function formatAction(action) {
  return ACTION_LABELS[action] || action || '未知动作';
}

function loginBrand() {
  return `<div class="brand"><span class="brand-mark">L</span><span class="brand-copy"><strong>LUMEN</strong><small>ADMIN CONSOLE</small></span></div>`;
}

function sidebarBrand() {
  return `<a href="#/overview" class="brand" aria-label="返回运营总览"><span class="brand-mark">L</span><span class="brand-copy"><strong>LUMEN</strong><small>ADMIN CONSOLE</small></span></a>`;
}

function toast(message, tone = 'success') {
  const node = document.createElement('div');
  node.className = `admin-toast${tone === 'error' ? ' is-error' : ''}`;
  node.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  node.innerHTML = `${icon(tone === 'error' ? 'alert' : 'checkCircle', 16)}<span>${esc(message)}</span>`;
  toastRoot.appendChild(node);
  setTimeout(() => node.remove(), 4200);
}

async function api(path, { method = 'GET', body, skipAuthExpiry = false } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    const error = new Error('无法连接后台服务，请确认服务正在运行');
    error.status = 0;
    throw error;
  }
  let payload = null;
  try { payload = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok || !payload?.ok) {
    const error = new Error(payload?.error?.message || `请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    error.code = payload?.error?.code;
    if (response.status === 401 && state.admin && !skipAuthExpiry) expireSession();
    throw error;
  }
  return payload.data;
}

function expireSession(message = '管理会话已过期，请重新登录。') {
  if (!state.admin) return;
  state.admin = null;
  state.permissions = [];
  state.loginNotice = { message, tone: 'error' };
  closeAllOverlays();
  renderLogin();
}

function showLoginError(message) {
  const box = document.getElementById('login-error');
  if (!box) return;
  box.classList.remove('is-success');
  box.setAttribute('role', 'alert');
  box.textContent = message;
  box.hidden = !message;
}

function setBusy(button, busy, label = '处理中…') {
  if (!button) return;
  if (!button.dataset.label) button.dataset.label = button.innerHTML;
  button.disabled = busy;
  button.innerHTML = busy ? `<span class="btn-spinner" aria-hidden="true"></span>${esc(label)}` : button.dataset.label;
}

/* ---------- Login ---------- */

function renderLogin() {
  const notice = state.loginNotice;
  document.title = '登录 · Lumen Admin';
  root.innerHTML = `
    <main class="admin-login">
      <section class="login-visual" aria-label="Lumen Admin 简介">
        <div class="login-brand">${loginBrand()}<span class="login-badge">SECURE · CONTROL ROOM</span></div>
        <div class="login-stage">
          <p class="login-kicker">OPERATIONS / RISK / AUDIT</p>
          <h1>让每一次操作，<em>都有迹可循。</em></h1>
          <p>Lumen Exchange 的独立管理后台。用角色隔离权限，用审计还原过程；用户状态、账户资产与风险动作，都在一处清晰可见。</p>
          <div class="login-points">
            <span class="login-point">${icon('shield', 16)}<span><b>最小权限</b> · 三类管理角色</span></span>
            <span class="login-point">${icon('file', 16)}<span><b>全程留痕</b> · 关键动作可追溯</span></span>
            <span class="login-point">${icon('lock', 16)}<span><b>会话隔离</b> · 不与交易账户共用</span></span>
          </div>
        </div>
        <footer class="login-foot"><span><i></i>独立安全管理后台</span><span><i></i>独立管理员会话</span><span><i></i>全程审计可追溯</span></footer>
      </section>
      <section class="login-panel" aria-label="管理员登录">
        <div class="login-card">
          <div class="login-card-head">
            <p class="eyebrow">ACCOUNT ACCESS</p>
            <h2>登录管理后台</h2>
            <p>使用管理员账号进入 Lumen Exchange 运营控制台。</p>
          </div>
          <form id="login-form" class="login-form" novalidate>
            <div class="field">
              <label class="field-label" for="login-username">管理员用户名</label>
              <div class="input-shell">${icon('user', 17)}<input class="a-input" id="login-username" name="username" type="text" value="admin" autocomplete="username" spellcheck="false" placeholder="输入用户名" required></div>
            </div>
            <div class="field">
              <label class="field-label" for="login-password">登录密码 <small>至少 10 位，含字母与数字</small></label>
              <div class="input-shell">${icon('lock', 17)}<input class="a-input has-action" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="输入密码" required><button type="button" class="btn-reveal" id="login-reveal" aria-label="显示密码">${icon('eye', 17)}</button></div>
            </div>
            <div id="login-error" class="form-error${notice?.tone === 'success' ? ' is-success' : ''}" role="${notice?.tone === 'success' ? 'status' : 'alert'}" ${notice?.message ? '' : 'hidden'}>${esc(notice?.message || '')}</div>
            <button class="btn btn-primary btn-block" id="login-submit" type="submit">${icon('arrowUpRight', 17)}进入控制台</button>
          </form>
          <details class="login-hint">
            <summary>首次启动？查看初始登录信息</summary>
            <p>默认管理员：<code>admin</code>，初始密码：<code>Admin1234!</code>。首次登录后请立即通过右上角密钥按钮修改密码。</p>
          </details>
          <div class="login-security"><span>${icon('lock', 12)} HttpOnly · SameSite=Strict</span><span>${icon('clock', 12)} 30 分钟无操作自动锁定</span><span>${icon('shield', 12)} 登录失败限流</span></div>
        </div>
      </section>
    </main>`;

  const form = document.getElementById('login-form');
  const password = document.getElementById('login-password');
  const reveal = document.getElementById('login-reveal');
  reveal.addEventListener('click', () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    reveal.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
    reveal.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showLoginError('');
    const username = form.username.value.trim().toLowerCase();
    const pass = form.password.value;
    if (!username || !pass) { showLoginError('请输入管理员用户名和密码'); return; }
    const submit = document.getElementById('login-submit');
    setBusy(submit, true, '正在验证…');
    try {
      const data = await api('/api/admin/auth/login', { method: 'POST', body: { username, password: pass } });
      if (data.requires2fa) {
        state.pending2fa = { challengeToken: data.challengeToken, expiresAt: data.expiresAt, username };
        renderTwoFactorChallenge();
        return;
      }
      await finishLogin(data);
    } catch (error) {
      showLoginError(error.message);
      setBusy(submit, false);
    }
  });
}

async function finishLogin(data) {
  state.loginNotice = null;
  state.pending2fa = null;
  applySession(data);
  const wanted = (location.hash || '').replace(/^#\/?/, '');
  if (!NAV.some((item) => item.key === wanted)) history.replaceState(null, '', '#/overview');
  renderShell();
  await routeChange();
}

function renderTwoFactorChallenge() {
  const pending = state.pending2fa;
  if (!pending) { renderLogin(); return; }
  document.title = '两步验证 · Lumen Admin';
  const card = document.querySelector('.login-card');
  if (!card) { state.pending2fa = null; renderLogin(); return; }
  card.innerHTML = `<div class="login-card-head"><p class="eyebrow">TWO-FACTOR AUTHENTICATION</p><h2>输入两步验证码</h2><p>账号 @${esc(pending.username)} 已开启 TOTP 保护。打开认证器，输入当前 6 位验证码。</p></div>
    <form id="twofa-form" class="login-form" novalidate>
      <div class="field"><label class="field-label" for="twofa-code">验证码</label><div class="input-shell">${icon('shield', 17)}<input class="a-input" id="twofa-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" required></div></div>
      <div id="twofa-error" class="form-error" role="alert" hidden></div>
      <button class="btn btn-primary btn-block" id="twofa-submit" type="submit">${icon('shield', 17)}验证并进入控制台</button>
    </form>
    <p class="twofa-back"><button type="button" class="btn btn-ghost btn-block" id="twofa-back">${icon('arrowLeft', 15)}使用其他账号重新登录</button></p>`;
  const form = document.getElementById('twofa-form');
  const errorBox = document.getElementById('twofa-error');
  document.getElementById('twofa-back').addEventListener('click', () => {
    state.pending2fa = null;
    renderLogin();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    const code = form.code.value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) {
      errorBox.textContent = '请输入 6 位数字验证码';
      errorBox.hidden = false;
      return;
    }
    const submit = document.getElementById('twofa-submit');
    setBusy(submit, true, '正在验证验证码…');
    try {
      const data = await api('/api/admin/auth/2fa', { method: 'POST', body: { challengeToken: pending.challengeToken, code } });
      await finishLogin(data);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
      if (error.code === 'TWO_FACTOR_CHALLENGE_INVALID' || error.status === 401) {
        state.pending2fa = null;
        setTimeout(() => { if (!state.admin) renderLogin(); }, 1600);
      }
    }
  });
  form.code.focus();
}

function applySession(data) {
  state.admin = data.admin;
  state.permissions = Array.isArray(data.permissions) ? data.permissions : (data.admin?.permissions || []);
}

/* ---------- Shell ---------- */

function currentRoute() {
  const raw = (location.hash || '#/overview').replace(/^#\/?/, '').split('?')[0];
  return NAV.some((item) => item.key === raw) ? raw : 'overview';
}

function can(permission) {
  return state.permissions.includes(permission);
}

function renderShell() {
  const admin = state.admin;
  document.title = 'Lumen Admin · 运营控制台';
  const navItems = NAV.filter((item) => can(item.permission)).map((item) => `
    <a class="nav-link${item.key === currentRoute() ? ' is-active' : ''}" href="#/${item.key}" data-nav="${item.key}">
      ${icon(item.icon, 18)}<span>${esc(item.label)}</span>${item.key === 'admins' ? '' : ''}
    </a>`).join('');
  root.innerHTML = `
    <div class="admin-shell" id="admin-shell">
      <div class="sidebar-scrim" id="sidebar-scrim" aria-hidden="true"></div>
      <aside class="sidebar" aria-label="后台主导航">
        ${sidebarBrand()}
        <p class="sidebar-section-label">WORKSPACE / 工作区</p>
        <nav class="side-nav">${navItems}</nav>
        <div class="sidebar-bottom">
          <div class="side-status"><i></i><div><strong>后台服务运行中</strong><small>服务在线 · 独立会话<br>与交易前台会话隔离</small></div></div>
          <a class="sidebar-back" href="/" target="_blank" rel="noopener">${icon('arrowLeft', 13)} 前往交易前台 ${icon('external', 12)}</a>
          <span class="sidebar-copy">LUMEN ADMIN / v1.0</span>
        </div>
      </aside>
      <div class="admin-main">
        <header class="admin-topbar">
          <button class="icon-btn menu-toggle" id="admin-menu-toggle" type="button" aria-label="打开导航" aria-expanded="false">${icon('menu', 20)}</button>
          <div class="crumbs"><span>Lumen Admin</span>${icon('chevronRight', 12)}<b id="crumb-current">${esc(NAV.find((n) => n.key === currentRoute())?.label || '总览')}</b></div>
          <span class="topbar-spacer"></span>
          <span class="topbar-data">运营管理后台</span>
          <div class="topbar-user">
            <span class="avatar" aria-hidden="true">${esc(initials(admin.displayName || admin.username))}</span>
            <span class="topbar-user-copy"><strong>${esc(admin.displayName || admin.username)}</strong><small>${esc(roleLabel(admin.role))}</small></span>
            <button class="icon-btn${admin.twoFactorEnabled ? ' is-secured' : ''}" type="button" data-action="two-factor" title="${admin.twoFactorEnabled ? '两步验证已开启' : '两步验证未开启'}" aria-label="两步验证设置">${icon('shield', 17)}</button>
            <button class="icon-btn" type="button" data-action="change-password" title="修改我的密码" aria-label="修改我的密码">${icon('key', 17)}</button>
            <button class="icon-btn" type="button" data-action="logout" title="退出后台" aria-label="退出后台">${icon('logout', 17)}</button>
          </div>
        </header>
        <main class="admin-content" id="admin-view" tabindex="-1"></main>
      </div>
    </div>`;
  document.getElementById('admin-menu-toggle').addEventListener('click', () => {
    const shell = document.getElementById('admin-shell');
    const open = shell.classList.toggle('is-nav-open');
    document.getElementById('admin-menu-toggle').setAttribute('aria-expanded', String(open));
  });
  document.getElementById('sidebar-scrim').addEventListener('click', closeNav);
  document.querySelectorAll('a.nav-link').forEach((link) => link.addEventListener('click', closeNav));
  let lastWidth = window.innerWidth;
  window.onresize = () => {
    if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; if (window.innerWidth > 900) closeNav(); }
  };
}

function closeNav() {
  const shell = document.getElementById('admin-shell');
  if (!shell) return;
  shell.classList.remove('is-nav-open');
  document.getElementById('admin-menu-toggle')?.setAttribute('aria-expanded', 'false');
}

function syncShell() {
  const route = state.route;
  document.querySelectorAll('.nav-link').forEach((link) => link.classList.toggle('is-active', link.dataset.nav === route));
  const crumb = document.getElementById('crumb-current');
  if (crumb) crumb.textContent = NAV.find((item) => item.key === route)?.label || '总览';
}

async function routeChange() {
  if (!state.admin) return;
  closeNav();
  let route = currentRoute();
  const item = NAV.find((entry) => entry.key === route);
  if (!item || !can(item.permission)) {
    history.replaceState(null, '', '#/overview');
    route = 'overview';
  }
  state.route = route;
  syncShell();
  await loadPage(route);
}

function pageBoot() {
  return `${icon('activity', 15)} 页面加载中…`;
}

function loadingView() {
  return `<div class="loading-block"><span class="loading-dots"><i></i><i></i><i></i></span>正在读取后台数据</div>`;
}

function errorView(message) {
  return `<div class="a-panel"><div class="empty-state"><span class="empty-icon">${icon('alert', 22)}</span><h3>暂时无法加载</h3><p>${esc(message)}</p><div style="margin-top:16px"><button class="btn" type="button" data-action="retry-route">${icon('refresh', 15)}重试</button></div></div></div>`;
}

async function loadPage(route) {
  const view = document.getElementById('admin-view');
  if (!view) return;
  const seq = ++loadSeq;
  view.innerHTML = loadingView();
  try {
    if (route === 'overview') {
      const data = await api('/api/admin/overview');
      if (seq !== loadSeq || !state.admin) return;
      state.overview = data;
      renderOverview(view, data);
    } else if (route === 'users') {
      const data = await api(`/api/admin/users?${queryString({ ...state.userQuery, pageSize: 12 })}`);
      if (seq !== loadSeq || !state.admin) return;
      state.users = data;
      state.userQuery.page = data.page;
      state.userQuery.search = data.search || state.userQuery.search;
      state.userQuery.status = data.status || state.userQuery.status;
      renderUsers(view, data);
    } else if (route === 'audit') {
      const data = await api(`/api/admin/audit-logs?${queryString({ ...state.auditQuery, pageSize: 18 })}`);
      if (seq !== loadSeq || !state.admin) return;
      state.audit = data;
      state.auditQuery.page = data.page;
      renderAudit(view, data);
    } else if (route === 'support') {
      if (!can('support:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const data = await api(`/api/admin/support?${queryString({ ...state.supportQuery, pageSize: 12 })}`);
      if (seq !== loadSeq || !state.admin) return;
      state.support = data;
      state.supportQuery.page = data.page;
      state.supportQuery.search = data.search ?? state.supportQuery.search;
      state.supportQuery.status = data.status ?? state.supportQuery.status;
      renderSupportWorkbench(view, data);
    } else if (route === 'announcements') {
      if (!can('announcements:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const data = await api(`/api/admin/announcements?${queryString({ ...state.announcementsQuery, pageSize: 20 })}`);
      if (seq !== loadSeq || !state.admin) return;
      state.announcements = data;
      state.announcementsQuery.page = data.page;
      renderAnnouncementsAdmin(view, data);
    } else if (route === 'finance') {
      if (!can('finance:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const [summary, deposits, withdrawals] = await Promise.all([
        api('/api/admin/finance/summary'),
        api('/api/admin/finance/deposits?pageSize=50'),
        api('/api/admin/finance/withdrawals?pageSize=50'),
      ]);
      if (seq !== loadSeq || !state.admin) return;
      state.finance = { summary, deposits: deposits.items, withdrawals: withdrawals.items };
      renderFinance(view, state.finance);
    } else if (route === 'kyc') {
      if (!can('kyc:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const [data, pending] = await Promise.all([
        api(`/api/admin/kyc?${queryString({ ...state.kycQuery, pageSize: 12 })}`),
        api('/api/admin/kyc?status=pending&pageSize=1'),
      ]);
      if (seq !== loadSeq || !state.admin) return;
      state.kyc = data;
      state.kycPending = pending.total;
      state.kycQuery.page = data.page;
      state.kycQuery.search = data.search ?? state.kycQuery.search;
      state.kycQuery.status = data.status ?? state.kycQuery.status;
      renderKycReviews(view, data);
    } else if (route === 'rules') {
      if (!can('settings:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const data = await api('/api/admin/settings');
      if (seq !== loadSeq || !state.admin) return;
      state.rules = data;
      renderBusinessRules(view, data);
    } else if (route === 'coins') {
      if (!can('coins:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const data = await api('/api/admin/coins');
      if (seq !== loadSeq || !state.admin) return;
      state.coins = data;
      renderCoins(view, data);
    } else if (route === 'lockups') {
      if (!can('lockups:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const data = await api('/api/admin/lockups');
      if (seq !== loadSeq || !state.admin) return;
      state.lockups = data;
      renderLockups(view, data);
    } else if (route === 'admins') {
      if (!can('admins:read')) { history.replaceState(null, '', '#/overview'); state.route = 'overview'; await loadPage('overview'); return; }
      const data = await api('/api/admin/admins');
      if (seq !== loadSeq || !state.admin) return;
      state.admins = data.items;
      renderAdmins(view, data.items);
    }
  } catch (error) {
    if (seq !== loadSeq || !state.admin) return;
    view.innerHTML = errorView(error.message);
    view.querySelector('[data-action="retry-route"]')?.addEventListener('click', () => loadPage(route));
  }
}

function queryString(params) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== '' && value != null) query.set(key, String(value));
  }
  return query.toString();
}

function panelHead(eyebrow, title, subtitle = '', action = '') {
  return `<div class="panel-head"><div><p class="eyebrow">${esc(eyebrow)}</p><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>${action}</div>`;
}

function outcomeLabel(outcome) {
  return outcome === 'failure' ? '失败' : '成功';
}

function outcomeBadge(outcome) {
  return outcome === 'failure'
    ? `<span class="outcome-badge is-fail">${icon('alert', 13)} 失败</span>`
    : `<span class="outcome-badge is-ok">${icon('checkCircle', 13)} 成功</span>`;
}

function actionIcon(action) {
  if (action?.includes('2fa')) return 'shield';
  if (action?.includes('login') || action?.includes('logout') || action?.includes('password')) return 'lock';
  if (action?.includes('permission')) return 'shield';
  if (action?.startsWith('deposit.') || action?.startsWith('withdrawal.')) return 'wallet';
  if (action === 'user.balance_adjusted') return 'wallet';
  if (action?.startsWith('user.')) return 'users';
  if (action?.startsWith('admin.')) return 'key';
  if (action?.startsWith('announcement.')) return 'file';
  return 'file';
}

function recentAuditItems(items) {
  if (!items?.length) return `<div class="detail-empty">暂无后台审计事件</div>`;
  return `<ul class="audit-list">${items.map((item) => `
    <li class="audit-item">
      <span class="audit-glyph${item.outcome === 'failure' ? ' is-fail' : ''}">${icon(actionIcon(item.action), 15)}</span>
      <div><strong>${esc(item.summary)}</strong><small>@${esc(item.actorUsername || 'system')} · ${esc(formatAction(item.action))} · ${outcomeLabel(item.outcome)}</small></div>
      <time datetime="${new Date(Number(item.createdAt)).toISOString()}" title="${esc(dateTime(item.createdAt))}">${esc(timeAgo(item.createdAt))}</time>
    </li>`).join('')}</ul>`;
}

/* ---------- Overview ---------- */

function renderOverview(view, data) {
  const users = data.users;
  const assets = data.assets;
  const activity = data.activity;
  const ds = data.dataStatus || {};
  const activePct = users.total > 0 ? Math.round((users.active / users.total) * 100) : 0;
  const dataOk = Boolean(ds.live);
  const marketOk = Boolean(ds.markets?.ok);
  const exchangeOk = Boolean(ds.exchanges?.ok);
  const healthLabel = activePct >= 90 ? '用户状态健康' : activePct >= 70 ? '需关注停用账户' : '重点关注用户状态';
  const quick = [
    can('users:read') ? ['users', 'users', '用户管理', '查看用户、余额与风险状态'] : null,
    can('audit:read') ? ['audit', 'shield', '审计日志', '追溯全部关键管理动作'] : null,
    can('admins:read') ? ['admins', 'key', '管理员', '查看角色与登录状态'] : null,
  ].filter(Boolean);
  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">OPERATIONS / OVERVIEW</p><h1>运营总览</h1><p>平台账户、账户资产与后台活动的实时快照。所有后台动作都会写入不可变更的审计轨迹。</p></div>
      <div class="page-head-actions"><span class="badge ${dataOk ? 'badge-green' : 'badge-yellow'}">${dataOk ? '公开行情已连接' : '行情使用缓存或回退'}</span><button class="btn btn-sm" type="button" data-action="refresh-page">${icon('refresh', 14)}刷新数据</button></div>
    </div>
    <section class="kpi-grid" aria-label="关键指标">
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">平台注册用户</span><span class="kpi-icon">${icon('users', 16)}</span></div><p class="kpi-value">${formatNumber(users.total, 0)}</p><div class="kpi-foot">最近 7 天新增 <b>${formatNumber(users.new7d, 0)}</b> 位</div></article>
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">正常状态账户</span><span class="kpi-icon">${icon('checkCircle', 16)}</span></div><p class="kpi-value">${formatNumber(users.active, 0)}</p><div class="kpi-foot">正常率 <b>${activePct}%</b> · 停用 ${formatNumber(users.disabled, 0)} 位</div></article>
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">账户资产总额</span><span class="kpi-icon">${icon('wallet', 16)}</span></div><p class="kpi-value">${esc(usd(assets.totalEquity))}</p><div class="kpi-foot">按最新公开行情折算 · 可用 USDT ${esc(usd(assets.availableUsdt))}</div></article>
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">冻结与锁定的 USDT</span><span class="kpi-icon">${icon('lock', 16)}</span></div><p class="kpi-value">${esc(usd(assets.lockedUsdt))}</p><div class="kpi-foot">来自挂单、理财与锁仓的冻结资金</div></article>
    </section>
    <section class="kpi-mini" aria-label="业务活动">
      <div class="mini-card"><span class="mini-icon">${icon('activity', 15)}</span><div><span>未成交委托</span><strong>${formatNumber(activity.openOrders, 0)}</strong></div></div>
      <div class="mini-card"><span class="mini-icon">${icon('trending', 15)}</span><div><span>进行中理财</span><strong>${formatNumber(activity.activeEarn, 0)}</strong></div></div>
      <div class="mini-card"><span class="mini-icon">${icon('lock', 15)}</span><div><span>进行中锁仓</span><strong>${formatNumber(activity.activeLockup, 0)}</strong></div></div>
      <div class="mini-card"><span class="mini-icon">${icon('shield', 15)}</span><div><span>正常管理员</span><strong>${formatNumber(data.admins.active, 0)} / ${formatNumber(data.admins.total, 0)}</strong></div></div>
    </section>
    <div class="overview-grid">
      <section class="a-panel panel-pad">
        ${panelHead('ACCOUNT HEALTH', '用户状态分布', '正常账户占比与账户整体健康度')}
        <div class="health-layout">
          <div class="donut" style="--pct:${activePct}" role="img" aria-label="正常账户占比 ${activePct}%"><div class="donut-center"><strong>${activePct}%</strong><span>正常账户</span></div></div>
          <div class="health-copy">
            <div class="legend-line"><span><i class="legend-dot"></i>正常账户</span><b>${formatNumber(users.active, 0)}</b></div>
            <div class="legend-line"><span><i class="legend-dot is-red"></i>已停用</span><b>${formatNumber(users.disabled, 0)}</b></div>
            <div class="legend-line"><span><i class="legend-dot is-gray"></i>全部账户</span><b>${formatNumber(users.total, 0)}</b></div>
            <p class="health-note">${esc(healthLabel)}。停用不会删除账户资产、订单或账本记录。</p>
          </div>
        </div>
        <div class="overview-links">${quick.map(([key, ic, title, desc]) => `<a class="quick-link" href="#/${key}">${icon(ic, 17)}<div><span>${esc(desc)}</span><strong>${esc(title)}</strong></div>${icon('arrowUpRight', 13).replace('class="icon"', 'class="icon arrow"')}</a>`).join('')}</div>
      </section>
      <section class="a-panel panel-pad">
        ${panelHead('DATA SOURCES', '公开数据接入状态', '后台操作与真实行情数据源彼此独立')}
        <div class="data-source-list">
          <div class="source-row"><span class="source-mark">${icon('trending', 15)}</span><div><strong>币种行情 · ${esc(ds.markets?.provider || 'CoinGecko')}</strong><small>${ds.markets?.updatedAt ? `更新于 ${esc(shortTime(ds.markets.updatedAt))}` : '等待首次同步'}${ds.markets?.error ? ` · ${esc(ds.markets.error)}` : ''}</small></div><span class="source-state${marketOk ? '' : ' is-off'}">${marketOk ? '在线' : '缓存/回退'}</span></div>
          <div class="source-row"><span class="source-mark">${icon('server', 15)}</span><div><strong>交易所榜单 · ${esc(ds.exchanges?.provider || 'CoinStats')}</strong><small>${ds.exchanges?.updatedAt ? `更新于 ${esc(shortTime(ds.exchanges.updatedAt))}` : '等待首次同步'}${ds.exchanges?.error ? ` · ${esc(ds.exchanges.error)}` : ''}</small></div><span class="source-state${exchangeOk ? '' : ' is-off'}">${exchangeOk ? '在线' : '缓存/回退'}</span></div>
        </div>
        <div class="data-foot"><span>${icon('refresh', 12)}刷新周期 ${Math.round((ds.refreshMs || 30000) / 1000)} 秒</span><span>${icon('database', 12)}快照最多保留 1 小时</span><span>${icon('clock', 12)}后台会话 30 分钟空闲超时</span></div>
      </section>
    </div>
    <section class="a-panel panel-pad audit-panel">
      ${panelHead('AUDIT STREAM', '最近后台活动', '最新 6 条审计事件', can('audit:read') ? `<a class="btn btn-sm btn-ghost" href="#/audit">全部日志 ${icon('arrowUpRight', 13)}</a>` : '')}
      ${recentAuditItems(data.recentAudit)}
    </section>`;
  view.querySelector('[data-action="refresh-page"]')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setBusy(btn, true, '刷新中…');
    await loadPage('overview');
    if (state.route === 'overview') toast('运营数据已刷新');
  });
}

/* ---------- Users ---------- */

function statusBadge(status, isDemo = false) {
  const active = status === 'active';
  return `<span class="badge ${active ? 'badge-green' : 'badge-red'}">${active ? '正常' : '已停用'}</span>${isDemo ? `<span class="badge badge-orange no-dot">旧版</span>` : ''}`;
}

function userCell(user, large = false) {
  return `<div class="user-cell"><span class="user-avatar ${avatarClass(user.username)}"${large ? ' aria-hidden="true"' : ''}>${esc(initials(user.displayName || user.username))}</span><div class="user-meta"><strong>${esc(user.displayName || user.username)}</strong><small>@${esc(user.username)} · #${esc(user.id)}</small></div></div>`;
}

function renderUsers(view, data) {
  const q = state.userQuery;
  const rows = data.items.map((user) => {
    const f = user.financials;
    return `<tr>
      <td>${userCell(user)}</td>
      <td>${statusBadge(user.status, user.username === 'demo')}</td>
      <td class="num align-right strong">${esc(usd(f.equity))}</td>
      <td class="num align-right">${esc(usd(f.availableUsdt))}</td>
      <td class="num align-right">${esc(usd(f.lockedUsdt))}</td>
      <td><div class="activity-pips"><span class="pip"><b>${f.assetCount}</b> 资产</span>${f.openOrders ? `<span class="pip">委托 <b>${f.openOrders}</b></span>` : ''}${f.activeEarn ? `<span class="pip">理财 <b>${f.activeEarn}</b></span>` : ''}${f.activeLockup ? `<span class="pip">锁仓 <b>${f.activeLockup}</b></span>` : ''}</div></td>
      <td class="num">${esc(dateOnly(user.createdAt))}</td>
      <td><button class="link-arrow" type="button" data-open-user="${user.id}" aria-label="查看用户 ${esc(user.username)}">查看 ${icon('arrowUpRight', 13)}</button></td>
    </tr>`;
  }).join('');
  const empty = `<div class="empty-state"><span class="empty-icon">${icon('search', 22)}</span><h3>没有找到匹配的用户</h3><p>尝试调整关键词或状态筛选。</p></div>`;
  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">ACCOUNTS / USERS</p><h1>用户管理</h1><p>查看平台注册账户、账户资产与业务活动。停用账户会立即撤销其全部登录会话，但不会删除任何资产或历史记录。</p></div>
      <div class="page-head-actions"><span class="badge badge-gray">共 ${formatNumber(data.total, 0)} 位用户</span></div>
    </div>
    <form class="filter-bar" id="users-filter" role="search">
      <div class="search-shell">${icon('search', 16)}<input class="a-input" id="user-search" type="search" value="${esc(q.search)}" placeholder="搜索用户名、显示名或用户 ID" aria-label="搜索用户" maxlength="80"></div>
      <select class="a-input filter-select" id="user-status" aria-label="按状态筛选">
        <option value="all"${q.status === 'all' ? ' selected' : ''}>全部状态</option>
        <option value="active"${q.status === 'active' ? ' selected' : ''}>正常</option>
        <option value="disabled"${q.status === 'disabled' ? ' selected' : ''}>已停用</option>
      </select>
      <button class="btn btn-sm" type="submit">${icon('search', 14)}查询</button>
      <button class="btn btn-sm btn-ghost" type="button" id="user-filter-reset">${icon('rotate', 14)}重置</button>
      <span class="filter-spacer"></span><span class="result-count">${data.total ? `第 ${(data.page - 1) * data.pageSize + 1}–${Math.min(data.page * data.pageSize, data.total)} 条 / 共 ${data.total}` : '无匹配结果'}</span>
    </form>
    <section class="a-panel">
      ${data.items.length ? `<div class="table-scroll"><table class="a-table users-table"><thead><tr><th>用户</th><th>状态</th><th class="align-right">账户资产总额</th><th class="align-right">可用 USDT</th><th class="align-right">锁定 USDT</th><th>持仓与活动</th><th>注册日期</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty}
      ${data.total ? `<div class="pager"><div class="pager-left">${icon('file', 13)}第 ${data.page} / ${data.totalPages} 页 · 每页 ${data.pageSize} 条</div><div class="pager-actions"><button class="btn btn-sm btn-ghost" type="button" data-user-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>${icon('chevronLeft', 14)}上一页</button><span class="pager-page">${data.page} / ${data.totalPages}</span><button class="btn btn-sm btn-ghost" type="button" data-user-page="${data.page + 1}" ${data.page >= data.totalPages ? 'disabled' : ''}>下一页${icon('chevronRight', 14)}</button></div></div>` : ''}
    </section>`;

  const form = document.getElementById('users-filter');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    state.userQuery.search = document.getElementById('user-search').value.trim();
    state.userQuery.status = document.getElementById('user-status').value;
    state.userQuery.page = 1;
    loadPage('users');
  });
  document.getElementById('user-filter-reset').addEventListener('click', () => {
    state.userQuery = { search: '', status: 'all', page: 1 };
    loadPage('users');
  });
  view.querySelectorAll('[data-user-page]').forEach((btn) => btn.addEventListener('click', () => {
    const page = Number(btn.dataset.userPage);
    if (!Number.isFinite(page) || page < 1 || page > data.totalPages) return;
    state.userQuery.page = page;
    loadPage('users');
  }));
  view.querySelectorAll('[data-open-user]').forEach((btn) => btn.addEventListener('click', () => openUserDetail(Number(btn.dataset.openUser))));
}

async function openUserDetail(userId) {
  const loading = addOverlay(`<div class="loading-block"><span class="loading-dots"><i></i><i></i><i></i></span>正在读取用户档案</div>`, { drawer: true, label: '读取用户档案' });
  try {
    const data = await api(`/api/admin/users/${userId}`);
    loading.remove();
    if (state.admin) openUserDrawer(data);
  } catch (error) {
    loading.remove();
    if (state.admin) toast(error.message, 'error');
  }
}

function detailTable(headers, rows) {
  return `<div class="detail-scroll"><table class="detail-table"><thead><tr>${headers.map((header) => `<th>${esc(header)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function openUserDrawer(data) {
  const user = data.user;
  const f = user.financials;
  const balances = data.portfolio?.balances || [];
  const orders = data.orders || [];
  const trades = data.trades || [];
  const ledger = data.ledger || [];
  const earnOrders = data.earnOrders || [];
  const lockupOrders = data.lockupOrders || [];
  const depositAddresses = data.depositAddresses || [];
  const canManageUsers = can('users:write');
  const canAdjustBalance = canManageUsers;
  const canDisable = canManageUsers && user.status === 'active' && user.username !== 'demo';
  const canRestore = canManageUsers && user.status === 'disabled';

  const balanceRows = balances.length ? balances.map((item) => `<tr><td class="cell-main"><b>${esc(item.asset)}</b><span class="cell-sub">${item.hasMarket ? '按最新行情估值' : '暂无公开报价'}</span></td><td class="num">${esc(formatAmount(item.available, item.asset))}</td><td class="num">${esc(formatAmount(item.locked, item.asset))}</td><td class="num">${esc(usd(item.value))}</td><td class="num">${esc(formatNumber(item.allocationPct, 2))}%</td></tr>`).join('')
    : `<tr><td colspan="5"><div class="detail-empty">该用户暂无资产余额</div></td></tr>`;

  const orderRows = orders.length ? orders.map((item) => `<tr><td class="num">${esc(shortTime(item.createdAt))}</td><td class="cell-main">${esc(item.symbol)}</td><td>${esc(ORDER_SIDE[item.side] || item.side)} · ${esc(ORDER_TYPE[item.type] || item.type)}</td><td><span class="badge ${item.status === 'filled' ? 'badge-green' : item.status === 'open' ? 'badge-orange' : 'badge-gray'} no-dot">${esc(ORDER_STATUS[item.status] || item.status)}</span></td><td class="num">${esc(formatAmount(item.quantity))}</td><td class="num">${esc(usd(item.averagePrice ?? item.limitPrice ?? 0, 4))}</td></tr>`).join('')
    : `<tr><td colspan="6"><div class="detail-empty">暂无委托记录</div></td></tr>`;

  const tradeRows = trades.length ? trades.map((item) => `<tr><td class="num">${esc(shortTime(item.createdAt))}</td><td>${esc(item.symbol)}</td><td>${esc(ORDER_SIDE[item.side] || item.side)}</td><td class="num">${esc(formatAmount(item.quantity))}</td><td class="num">${esc(usd(item.price, 4))}</td><td class="num">${esc(usd(item.fee, 6))}</td></tr>`).join('')
    : `<tr><td colspan="6"><div class="detail-empty">暂无成交记录</div></td></tr>`;

  const ledgerRows = ledger.length ? ledger.map((item) => {
    const amount = Number(item.amount);
    const sign = amount > 0 ? '+' : '';
    return `<tr><td class="num">${esc(shortTime(item.createdAt))}</td><td class="num" title="${esc(item.kind)}">${esc(item.kind)}</td><td>${esc(item.asset)}</td><td class="num" style="color:${amount >= 0 ? 'var(--green)' : 'var(--red)'}">${esc(sign + formatAmount(item.amount))}</td><td class="num">${esc(formatAmount(item.balanceAfter))}</td><td>${esc(item.note || '')}</td></tr>`;
  }).join('') : `<tr><td colspan="6"><div class="detail-empty">暂无资金流水</div></td></tr>`;

  const earnRows = earnOrders.length ? earnOrders.map((item) => `<tr><td>${esc(item.productName)}</td><td class="num">${esc(usd(item.principal))}</td><td class="num">${esc(formatNumber(item.aprPct, 2))}%</td><td><span class="badge ${item.status === 'active' ? 'badge-orange' : 'badge-gray'} no-dot">${item.status === 'active' ? '进行中' : '已结束'}</span></td><td class="num">${esc(dateOnly(item.maturesAt))}</td></tr>`).join('')
    : `<tr><td colspan="5"><div class="detail-empty">暂无理财订单</div></td></tr>`;
  const lockupRows = lockupOrders.length ? lockupOrders.map((item) => `<tr><td>${esc(item.productName)}</td><td class="num">${esc(usd(item.principal))}</td><td class="num">${esc(formatNumber(item.dailyRatePct, 2))}%</td><td><span class="badge ${item.status === 'active' ? 'badge-orange' : 'badge-gray'} no-dot">${item.status === 'active' ? '进行中' : '已结束'}</span></td><td class="num">${esc(dateOnly(item.maturesAt))}</td></tr>`).join('')
    : `<tr><td colspan="5"><div class="detail-empty">暂无锁仓订单</div></td></tr>`;
  const depositRows = depositAddresses.map((item) => {
    const intact = item.integrity === 'verified';
    const label = item.address ? (intact ? '完整性通过' : '检测到篡改') : '尚未生成';
    const source = item.address ? (item.addressSource === 'admin' ? '管理员设置' : '系统派生') : '—';
    const badge = item.address
      ? `<span class="badge ${intact ? 'badge-green' : 'badge-red'} no-dot">${label}</span>`
      : `<span class="badge badge-gray no-dot">${label}</span>`;
    const action = canManageUsers
      ? `<button class="btn btn-ghost btn-sm" type="button" data-edit-deposit-address="${item.network}">${item.address ? '修改地址' : '设置地址'}</button>`
      : '';
    return `<tr><td class="cell-main"><b>${esc(item.network)}</b><span class="cell-sub">${esc(source)}</span></td><td class="cell-main"><code style="word-break:break-all">${esc(item.address || '—')}</code></td><td>${badge}</td><td>${action}</td></tr>`;
  }).join('');
  const depositSection = depositAddresses.length ? `
      <section class="detail-section">
        <div class="detail-section-head"><h3>充值地址管理</h3><span>后台可改 · 完整性校验</span></div>
        <p class="risk-note">地址改动会立即生效并写入审计日志。手动地址不由平台派生，旧地址将停止扫描入账，且平台无法使用该手动地址签提现；请务必核对网络与地址。</p>
        ${detailTable(['网络', '当前充值地址', '完整性状态', '操作'], depositRows || '<tr><td colspan="4"><div class="detail-empty">暂无充值地址</div></td></tr>')}
      </section>` : '';

  const actionButtons = [
    canAdjustBalance ? `<button class="btn ${user.status === 'active' ? 'btn-primary' : 'btn-ghost'}" type="button" data-open-balance-adjust="${user.id}">${icon('wallet', 15)}调整可用 USDT</button>` : '',
    canDisable ? `<button class="btn btn-danger" type="button" data-open-user-status="${user.id}">${icon('power', 15)}停用用户</button>` : '',
    canRestore ? `<button class="btn btn-primary" type="button" data-open-user-status="${user.id}">${icon('refresh', 15)}恢复用户</button>` : '',
  ].filter(Boolean).join('');
  const protectedNote = user.username === 'demo'
    ? `<p class="risk-note">旧版账号 demo 受保护，不能停用。管理员仍可调整它的可用 USDT，每次变动都会写入用户账本与审计日志。</p>`
    : `<p class="risk-note">所有管理动作均写入审计日志，并记录操作人、时间与原因。停用用户不会删除资金、订单或账本；余额调整只影响可用 USDT，不触碰锁定资产。</p>`;
  const overlay = addOverlay(`
    <div class="drawer-top">
      <div class="drawer-title"><p class="eyebrow">USER DOSSIER / #${esc(user.id)}</p><h2>${esc(user.displayName || user.username)}</h2><p>@${esc(user.username)} · 注册于 ${esc(dateTime(user.createdAt))}</p></div>
      <button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭用户详情">${icon('x', 19)}</button>
    </div>
    <div class="drawer-body">
      <div class="detail-hero">${userCell(user, true)}<div>${statusBadge(user.status, user.username === 'demo')}</div></div>
      ${user.status === 'disabled' ? `<div class="status-note">${icon('alert', 14)} 账户已被 ${esc(user.statusChangedBy || '管理员')} 于 ${esc(dateTime(user.statusChangedAt))} 停用${user.statusReason ? `：${esc(user.statusReason)}` : ''}</div>` : ''}
      <div class="detail-stats">
        <div class="detail-stat is-accent"><span>账户资产总额</span><strong>${esc(usd(f.equity))}</strong></div>
        <div class="detail-stat is-green"><span>可用 USDT</span><strong>${esc(usd(f.availableUsdt))}</strong></div>
        <div class="detail-stat"><span>冻结 / 锁定 USDT</span><strong>${esc(usd(f.lockedUsdt))}</strong></div>
        <div class="detail-stat"><span>未成交委托</span><strong>${formatNumber(f.openOrders, 0)} 笔</strong></div>
        <div class="detail-stat"><span>进行中理财</span><strong>${formatNumber(f.activeEarn, 0)} 笔</strong></div>
        <div class="detail-stat"><span>进行中锁仓</span><strong>${formatNumber(f.activeLockup, 0)} 笔</strong></div>
      </div>
      <div class="tab-strip" role="tablist" aria-label="用户档案分组">
        <button class="tab-btn is-active" type="button" role="tab" aria-selected="true" data-detail-tab="balances">资产</button>
        <button class="tab-btn" type="button" role="tab" aria-selected="false" data-detail-tab="trading">交易 · ${orders.length}</button>
        <button class="tab-btn" type="button" role="tab" aria-selected="false" data-detail-tab="ledger">资金流水 · ${ledger.length}</button>
        <button class="tab-btn" type="button" role="tab" aria-selected="false" data-detail-tab="products">理财与锁仓 · ${earnOrders.length + lockupOrders.length}</button>
      </div>
      <section class="detail-section detail-tab-panel" data-detail-panel="balances">
        <div class="detail-section-head"><h3>资产余额</h3><span>总估值 ${esc(usd(data.portfolio?.totalUsdt || f.equity))}</span></div>
        <div class="detail-scroll"><table class="detail-table"><thead><tr><th>资产</th><th>可用</th><th>锁定</th><th>估值</th><th>占比</th></tr></thead><tbody>${balanceRows}</tbody></table></div>
        ${depositSection}
      </section>
      <section class="detail-section detail-tab-panel" data-detail-panel="trading" hidden>
        <div class="detail-section-head"><h3>最近委托</h3><span>最多显示最近 20 条</span></div>${detailTable(['时间', '交易对', '方向 / 类型', '状态', '数量', '成交 / 委托价'], orderRows)}
        <div class="detail-section-head" style="margin-top:18px"><h3>最近成交</h3><span>最多显示最近 20 条</span></div>${detailTable(['时间', '交易对', '方向', '数量', '成交价', '手续费'], tradeRows)}
      </section>
      <section class="detail-section detail-tab-panel" data-detail-panel="ledger" hidden>
        <div class="detail-section-head"><h3>资金流水</h3><span>最近 30 条账本记录</span></div>${detailTable(['时间', '类型', '资产', '变动', '变动后可用余额', '备注'], ledgerRows)}
      </section>
      <section class="detail-section detail-tab-panel" data-detail-panel="products" hidden>
        <div class="detail-section-head"><h3>理财订单</h3><span>${earnOrders.length} 笔</span></div>${detailTable(['产品', '本金', '年化利率', '状态', '到期日'], earnRows)}
        <div class="detail-section-head" style="margin-top:18px"><h3>锁仓订单</h3><span>${lockupOrders.length} 笔</span></div>${detailTable(['产品', '本金', '日收益率', '状态', '到期日'], lockupRows)}
      </section>
      ${actionButtons ? `<div class="drawer-actions">${actionButtons}</div>` : ''}
      ${protectedNote}
    </div>`, { drawer: true, label: `用户 ${user.displayName || user.username}` });

  overlay.querySelectorAll('[data-detail-tab]').forEach((tab) => tab.addEventListener('click', () => {
    overlay.querySelectorAll('[data-detail-tab]').forEach((btn) => {
      const on = btn === tab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    overlay.querySelectorAll('[data-detail-panel]').forEach((panel) => { panel.hidden = panel.dataset.detailPanel !== tab.dataset.detailTab; });
  }));
  overlay.querySelector('[data-open-user-status]')?.addEventListener('click', () => openUserStatusModal(user));
  overlay.querySelector('[data-open-balance-adjust]')?.addEventListener('click', () => openBalanceAdjustModal(user));
  overlay.querySelectorAll('[data-edit-deposit-address]').forEach((button) => button.addEventListener('click', () => {
    const item = depositAddresses.find((entry) => entry.network === button.dataset.editDepositAddress);
    if (item) openDepositAddressModal(user, item);
  }));
}

function openDepositAddressModal(user, item) {
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">DEPOSIT ADDRESS · ${esc(item.network)}</p><h2>修改充值地址</h2><p>@${esc(user.username)} · ${esc(user.displayName || user.username)}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="deposit-address-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="modal-info-row"><span class="badge badge-gray no-dot">${esc(item.network)}</span><span class="badge ${item.address ? 'badge-green' : 'badge-gray'} no-dot">${item.address ? esc(item.addressSource === 'admin' ? '管理员设置' : '系统派生') : '尚未生成'}</span></div>
        <p class="modal-text">当前地址：<code style="word-break:break-all">${esc(item.address || '—')}</code></p>
        <div class="modal-danger-box">手动修改后旧地址不再自动扫描入账；手动地址不由平台派生，平台无法用该地址签提现。请核对地址与网络，错误地址可能导致资金无法找回。留空提交可恢复系统派生地址。</div>
        <div class="field" style="margin-top:16px"><label class="field-label" for="deposit-address-value">新充值地址 <small>留空则恢复系统派生地址</small></label><input class="a-input" id="deposit-address-value" name="address" autocomplete="off" spellcheck="false" value="${esc(item.address || '')}" placeholder="${item.network === 'TRC20' ? 'T 开头的 34 位地址' : '0x 开头的 42 位地址'}"></div>
        <div class="field"><label class="field-label" for="deposit-address-reason">修改原因 <small>至少 2 个字符，将写入审计日志</small></label><textarea class="a-input a-textarea" id="deposit-address-reason" name="reason" rows="3" maxlength="200" required placeholder="例如：用户反馈地址显示异常，核对后重新绑定"></textarea></div>
        <div class="form-error" id="deposit-address-form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="deposit-address-submit">保存充值地址</button></div>
    </form>`, { label: '修改充值地址' });
  const form = overlay.querySelector('#deposit-address-form');
  const errorBox = overlay.querySelector('#deposit-address-form-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const address = form.address.value.trim();
    const reason = form.reason.value.trim();
    errorBox.hidden = true;
    if (reason.length < 2) { errorBox.textContent = '请填写至少 2 个字符的修改原因'; errorBox.hidden = false; form.reason.focus(); return; }
    const submit = overlay.querySelector('#deposit-address-submit');
    setBusy(submit, true, '保存中…');
    try {
      await api(`/api/admin/users/${user.id}/deposit-addresses/${item.network}`, { method: 'PATCH', body: { address, reason } });
      closeAllOverlays();
      toast(`已更新 @${user.username} 的 ${item.network} 充值地址`);
      await openUserDetail(user.id);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
    }
  });
}

function openUserStatusModal(user) {
  const disabling = user.status === 'active';
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">${disabling ? 'RISK CONTROL' : 'ACCOUNT RESTORE'}</p><h2>${disabling ? '停用用户账户' : '恢复用户账户'}</h2><p>@${esc(user.username)} · ${esc(user.displayName || user.username)}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="user-status-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="modal-info-row">${statusBadge(user.status, user.username === 'demo')}<span class="badge badge-gray no-dot">#${esc(user.id)}</span><span class="badge badge-gray no-dot">${esc(usd(user.financials.equity))} 账户资产</span></div>
        <p class="modal-text">${disabling ? '停用后将立即撤销该用户的全部登录会话，账户无法继续登录或交易。账户资产、订单和账本不会被删除，可随时恢复。' : '恢复后该用户可以重新登录并继续使用平台功能。之前被撤销的会话不会恢复，需要用户重新登录。'}</p>
        ${disabling ? '<div class="modal-danger-box">风控操作：此动作会被永久记录在审计日志中，包含操作人、对象、时间与原因。</div>' : ''}
        <div class="field" style="margin-top:16px"><label class="field-label" for="status-reason">操作原因 <small>至少 2 个字符，将写入审计日志</small></label><textarea class="a-input a-textarea" id="status-reason" name="reason" rows="3" maxlength="200" required placeholder="${disabling ? '例如：风险演练、异常登录排查、用户申请关闭…' : '例如：核验通过，恢复账户'}"></textarea></div>
        <div class="form-error" id="status-form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="${disabling ? 'btn btn-danger' : 'btn btn-primary'}" type="submit" id="status-submit">${disabling ? '确认停用' : '确认恢复'}</button></div>
    </form>`, { label: disabling ? '停用用户确认' : '恢复用户确认' });
  const form = overlay.querySelector('#user-status-form');
  const errorBox = overlay.querySelector('#status-form-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const reason = form.reason.value.trim();
    errorBox.hidden = true;
    if (reason.length < 2) { errorBox.textContent = '请填写至少 2 个字符的操作原因'; errorBox.hidden = false; form.reason.focus(); return; }
    const submit = overlay.querySelector('#status-submit');
    setBusy(submit, true, '提交中…');
    try {
      await api(`/api/admin/users/${user.id}/status`, { method: 'PATCH', body: { status: disabling ? 'disabled' : 'active', reason } });
      closeAllOverlays();
      toast(disabling ? `已停用用户 @${user.username}，其会话已撤销` : `已恢复用户 @${user.username}`);
      await loadPage('users');
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
    }
  });
}

function openBalanceAdjustModal(user) {
  const baseAvailable = Number(user.financials.availableUsdt);
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">BALANCE ADJUSTMENT</p><h2>调整可用 USDT</h2><p>@${esc(user.username)} · ${esc(user.displayName || user.username)}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="balance-adjust-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="modal-info-row">${statusBadge(user.status, user.username === 'demo')}<span class="badge badge-gray no-dot">#${esc(user.id)}</span><span class="badge badge-gray no-dot">当前可用 ${esc(usd(user.financials.availableUsdt))} USDT</span></div>
        <p class="modal-text">本次只调整该用户的<b>可用 USDT</b>，不会触碰锁定资金、委托、理财或锁仓本金。余额变动与管理员审计会在同一事务中写入。</p>
        <div class="field" style="margin-top:16px">
          <span class="field-label">调整方向</span>
          <div class="adjust-direction" role="radiogroup" aria-label="调整方向">
            <label><input type="radio" name="direction" value="credit" checked><span>${icon('plus', 14)}增加余额</span></label>
            <label><input type="radio" name="direction" value="debit"><span>− 扣减余额</span></label>
          </div>
        </div>
        <div class="form-row adjust-fields">
          <div class="field"><label class="field-label" for="balance-amount">调整金额 <small>USDT</small></label><input class="a-input" id="balance-amount" name="amount" inputmode="decimal" autocomplete="off" maxlength="20" placeholder="例如 100 或 25.5" required></div>
          <div class="field"><span class="field-label">调整后可用余额</span><div class="adjust-preview" id="balance-preview" aria-live="polite">${esc(usd(user.financials.availableUsdt))}</div></div>
        </div>
        <div class="adjust-quick"><span>快捷金额</span><button type="button" data-balance-quick="100">+100</button><button type="button" data-balance-quick="500">+500</button><button type="button" data-balance-quick="1000">+1,000</button></div>
        <div class="field"><label class="field-label" for="balance-reason">操作原因 <small>至少 2 个字符，将写入用户账本和审计日志</small></label><textarea class="a-input a-textarea" id="balance-reason" name="reason" rows="3" maxlength="160" placeholder="例如：运营补偿、活动奖励、误操作冲正…" required></textarea></div>
        <p class="form-help">单次调整上限 1,000,000 USDT；扣减不能超过当前可用余额。该操作不会改变用户的其他资产或锁定余额。</p>
        <div class="form-error" id="balance-adjust-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="balance-submit">${icon('wallet', 15)}确认调整余额</button></div>
    </form>`, { label: '调整用户可用 USDT' });

  const form = overlay.querySelector('#balance-adjust-form');
  const amountInput = form.elements.amount;
  const reasonInput = form.elements.reason;
  const preview = overlay.querySelector('#balance-preview');
  const errorBox = overlay.querySelector('#balance-adjust-error');
  const submit = overlay.querySelector('#balance-submit');
  const getDirection = () => new FormData(form).get('direction') === 'debit' ? 'debit' : 'credit';

  function showError(message, field) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    field?.focus();
  }

  function updatePreview() {
    const raw = amountInput.value.trim();
    const amount = Number(raw);
    preview.classList.remove('is-credit', 'is-debit', 'is-negative');
    if (!raw || !Number.isFinite(amount) || amount <= 0) {
      preview.textContent = usd(baseAvailable);
      return;
    }
    const direction = getDirection();
    const after = direction === 'debit' ? baseAvailable - amount : baseAvailable + amount;
    preview.textContent = after < 0 ? '余额不足' : `${usd(after)} USDT`;
    preview.classList.add(after < 0 ? 'is-negative' : direction === 'debit' ? 'is-debit' : 'is-credit');
  }

  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  overlay.querySelectorAll('[data-balance-quick]').forEach((button) => button.addEventListener('click', () => {
    amountInput.value = button.dataset.balanceQuick;
    updatePreview();
    amountInput.focus();
    amountInput.select();
  }));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    const amountText = amountInput.value.trim();
    const direction = getDirection();
    const reason = reasonInput.value.trim();
    const amount = Number(amountText);
    if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,8})?$/.test(amountText) || !Number.isFinite(amount) || amount <= 0) {
      showError('请输入大于 0 的 USDT 金额（最多 8 位小数）', amountInput);
      return;
    }
    if (amount > 1000000) { showError('单次调整不能超过 1,000,000 USDT', amountInput); return; }
    if (direction === 'debit' && amount > baseAvailable) { showError('扣减金额不能超过当前可用余额', amountInput); return; }
    if (reason.length < 2) { showError('请填写至少 2 个字符的操作原因', reasonInput); return; }
    setBusy(submit, true, '提交中…');
    try {
      const result = await api(`/api/admin/users/${user.id}/balance-adjustments`, { method: 'POST', body: { direction, amount: amountText, reason } });
      closeAllOverlays();
      toast(`已${direction === 'credit' ? '增加' : '扣减'} @${user.username} 可用 USDT ${formatNumber(result.adjustment.amount, 2)}，余额变动已入账`);
      await loadPage('users');
      if (state.route === 'users' && state.admin) await openUserDetail(user.id);
    } catch (error) {
      showError(error.message);
      setBusy(submit, false);
    }
  });
}

/* ---------- Finance review ---------- */

function confirmationTarget(network) {
  return network === 'TRC20' ? 19 : 12;
}

function financeStatusBadge(status, row = null) {
  const labels = {
    pending: ['待审核', 'badge-yellow'],
    reviewed: ['待出款', 'badge-blue'],
    approved: ['已通过', 'badge-green'],
    paid: ['已出款', 'badge-green'],
    rejected: ['已驳回', 'badge-red'],
    cancelled: ['已撤销', 'badge-gray'],
  };
  if (status === 'reviewed' && row?.chainStatus) {
    if (row.chainStatus === 'pending_confirmation') return `<span class="badge badge-blue">链上确认中 ${Number(row.confirmations || 0)}/${confirmationTarget(row.network)}</span>`;
    if (row.chainStatus === 'broadcast_pending') return '<span class="badge badge-blue">广播中</span>';
    if (row.chainStatus === 'broadcast_failed') return '<span class="badge badge-red">广播失败</span>';
    if (row.chainStatus === 'signing') return '<span class="badge badge-blue">处理中</span>';
    if (row.chainStatus === 'failed') return '<span class="badge badge-red">出款失败</span>';
  }
  const [label, cls] = labels[status] || [status, 'badge-gray'];
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function financeNote(...lines) {
  return `<div class="fin-meta">${lines.filter(Boolean).map((line) => `<span>${line}</span>`).join('')}</div>`;
}

function financeDecisionButtons(kind, row, { allowPayout = false } = {}) {
  if (row.status !== 'pending') return '';
  const attrs = (decision) => `data-fin-kind="${kind}" data-fin-id="${row.id}" data-fin-decision="${decision}" data-fin-ref="${esc(row.reference)}" data-fin-user="${esc(row.username || '')}" data-fin-amount="${row.amount}"`;
  const payout = allowPayout ? `<button class="btn btn-xs btn-approve" type="button" ${attrs('pay')} data-fin-status="pending">${icon('shield', 13)}审核并出款</button>` : '';
  const approve = allowPayout ? '' : `<button class="btn btn-xs btn-approve" type="button" ${attrs('approve')}>${icon('check', 13)}通过</button>`;
  return `<div class="fin-actions">${payout}${approve}<button class="btn btn-xs btn-reject" type="button" ${attrs('reject')}>${icon('x', 13)}驳回</button></div>`;
}

function financeWithdrawalPayButton(row, label) {
  return `<button class="btn btn-xs btn-approve" type="button" data-fin-kind="withdrawal" data-fin-id="${row.id}" data-fin-decision="pay" data-fin-status="${esc(row.status)}" data-fin-ref="${esc(row.reference)}" data-fin-user="${esc(row.username || '')}" data-fin-amount="${row.amount}">${icon('shield', 13)}${label}</button>`;
}

function renderFinance(view, data) {
  const { summary, deposits, withdrawals } = data;
  const t = summary.totals;
  const p = summary.pending;
  const risk = summary.risk || { signals: [], rules: {} };
  const canReview = can('finance:review');
  const canPayout = can('finance:payout');
  const depositRows = deposits.map((row) => `
    <tr data-admin-deposit="${row.id}" data-status="${esc(row.status)}">
      <td><div class="fin-ref"><strong>${esc(row.reference)}</strong><small>${esc(dateTime(row.createdAt))}</small></div></td>
      <td><div class="fin-user"><strong>${esc(row.displayName || row.username || `#${row.userId}`)}</strong><small>@${esc(row.username || row.userId)}</small></div></td>
      <td><span class="network-tag">${esc(row.network)}</span><small class="fin-hash" title="${esc(row.address)}">${esc(shortAddress(row.address))}</small></td>
      <td class="num align-right strong">${esc(usd(row.amount))}</td>
      <td><span class="fin-hash" title="${esc(row.txHash)}">${esc(shortAddress(row.txHash))}</span></td>
      <td>${financeStatusBadge(row.status)}${financeNote(row.reviewedBy ? `审核人 @${esc(row.reviewedBy)} · ${esc(shortTime(row.reviewedAt))}` : '', row.reviewReason ? esc(row.reviewReason) : '')}</td>
      <td class="align-right">${canReview ? financeDecisionButtons('deposit', row) : `<span class="fin-readonly">${row.status === 'pending' ? '等待审核' : '只读'}</span>`}</td>
    </tr>`).join('');
  const withdrawalRows = withdrawals.map((row) => {
    let action = '<span class="fin-readonly">—</span>';
    if (row.status === 'pending' && canPayout) {
      action = financeDecisionButtons('withdrawal', row, { allowPayout: true });
    } else if (row.status === 'pending' && canReview) {
      action = financeDecisionButtons('withdrawal', row);
    } else if (row.status === 'reviewed' && ['pending_confirmation', 'broadcast_pending', 'signing'].includes(row.chainStatus)) {
      action = `<span class="fin-readonly">${row.chainStatus === 'pending_confirmation' ? `链上确认中 · ${Number(row.confirmations || 0)}/${confirmationTarget(row.network)}` : '正在处理出款'}</span>`;
    } else if (row.status === 'reviewed' && canPayout) {
      const label = row.chainStatus === 'broadcast_failed' ? '重试广播' : row.chainStatus === 'failed' ? '重试出款' : '确认出款';
      action = `<div class="fin-actions">${financeWithdrawalPayButton(row, label)}</div>`;
    } else if (row.status === 'reviewed') {
      action = '<span class="fin-readonly">等待出款</span>';
    } else if (row.status === 'pending') {
      action = '<span class="fin-readonly">等待审核</span>';
    }
    const txUrl = row.txHash && row.network && ['TRC20', 'ERC20'].includes(row.network)
      ? (row.network === 'TRC20' ? `https://tronscan.org/#/transaction/${encodeURIComponent(row.txHash)}` : `https://etherscan.io/tx/${encodeURIComponent(row.txHash)}`)
      : '';
    const chainLine = row.chainStatus === 'pending_confirmation'
      ? `链上确认 ${Number(row.confirmations || 0)}/${confirmationTarget(row.network)}`
      : row.chainStatus === 'broadcast_failed' ? '广播失败，可重试'
      : row.chainStatus === 'broadcast_pending' ? '交易已签名，等待广播'
      : row.chainStatus === 'failed' && row.lastError ? `出款失败：${esc(row.lastError)}`
      : row.lastError ? esc(row.lastError) : '';
    const txLine = row.txHash
      ? (txUrl ? `<a href="${esc(txUrl)}" target="_blank" rel="noopener noreferrer">交易 ${esc(shortAddress(row.txHash, 12, 8))} ↗</a>` : `交易凭证 ${esc(shortAddress(row.txHash, 12, 8))}`)
      : '';
    return `<tr data-admin-withdrawal="${row.id}" data-status="${esc(row.status)}" data-chain-status="${esc(row.chainStatus || '')}">
      <td><div class="fin-ref"><strong>${esc(row.reference)}</strong><small>${esc(dateTime(row.createdAt))}</small></div></td>
      <td><div class="fin-user"><strong>${esc(row.displayName || row.username || `#${row.userId}`)}</strong><small>@${esc(row.username || row.userId)}</small></div></td>
      <td><span class="network-tag">${esc(row.network)}</span><small class="fin-hash" title="${esc(row.address)}">${esc(shortAddress(row.address))}</small></td>
      <td class="num align-right strong">${esc(usd(row.amount))}<small class="fin-net">到账 ${esc(usd(row.netAmount))} · 手续费 ${esc(usd(row.fee))}</small></td>
      <td>${financeStatusBadge(row.status, row)}${financeNote(row.reviewedBy ? `审核 @${esc(row.reviewedBy)} · ${esc(shortTime(row.reviewedAt))}` : '', row.paidBy ? `出款 @${esc(row.paidBy)} · ${esc(shortTime(row.paidAt || row.broadcastAt))}` : '', chainLine, txLine, row.reviewReason ? esc(row.reviewReason) : '')}</td>
      <td class="align-right">${action}</td>
    </tr>`;
  }).join('');
  const signals = risk.signals || [];
  view.innerHTML = `
    <div class="page-head finance-head">
      <div><p class="eyebrow">FINANCE / TREASURY</p><h1>资金审核</h1><p>充值入账与提现审核的运营工作台。每一笔状态变化都会同时写入前台资金账本与后台审计轨迹。</p></div>
      <div class="page-head-actions"><span class="badge ${data.wallet?.enabled ? 'badge-green' : 'badge-gray'}">${data.wallet?.enabled ? '链上钱包' : '账户账本'}</span><span class="badge ${risk.ok ? 'badge-green' : 'badge-red'}">${risk.ok ? '对账状态正常' : '发现对账异常'}</span><button class="btn btn-sm" type="button" data-action="refresh-finance">${icon('refresh', 14)}刷新数据</button></div>
    </div>
    <section class="kpi-grid finance-kpis" aria-label="资金指标">
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">平台 USDT 总额</span><span class="kpi-icon">${icon('wallet', 16)}</span></div><p class="kpi-value">${esc(usd(t.totalUsdt))}</p><div class="kpi-foot">可用 ${esc(usd(t.availableUsdt))} · 冻结/锁定 ${esc(usd(t.lockedUsdt))}</div></article>
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">待审核充值</span><span class="kpi-icon">${icon('arrowDownLeft', 16)}</span></div><p class="kpi-value">${formatNumber(p.deposits, 0)} <small>笔</small></p><div class="kpi-foot">待审核金额 <b>${esc(usd(p.depositAmount))}</b></div></article>
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">待处理提现</span><span class="kpi-icon">${icon('arrowUpRight', 16)}</span></div><p class="kpi-value">${formatNumber(p.withdrawals, 0)} <small>笔</small></p><div class="kpi-foot">待审/待打款金额 <b>${esc(usd(p.withdrawalAmount))}</b></div></article>
      <article class="kpi-card"><div class="kpi-top"><span class="kpi-label">累计已出款</span><span class="kpi-icon">${icon('checkCircle', 16)}</span></div><p class="kpi-value">${esc(usd(t.paidWithdrawalVolume))}</p><div class="kpi-foot">${formatNumber(t.paidWithdrawals, 0)} 笔已打款 · 提现手续费 ${esc(usd(t.withdrawalFees))}</div></article>
    </section>
    <section class="a-panel panel-pad finance-risk">
      ${panelHead('CONTROL GATES', '审核规则与风险闸门', '后台审核后由管理人员确认出款；任何角色都不能绕过资金账本')}
      <div class="finance-risk-grid">
        <div class="finance-gate"><span class="finance-gate-icon">${icon('shield', 16)}</span><div><span>大额提现提醒阈值</span><strong>${esc(usd(risk.rules?.dualReviewThreshold ?? 1000))}</strong><small>达到阈值的提现会优先提示核验</small></div></div>
        <div class="finance-gate"><span class="finance-gate-icon">${icon('arrowDownLeft', 16)}</span><div><span>充值范围</span><strong>${esc(usd(risk.rules?.depositMin ?? 20))} – ${esc(usd(risk.rules?.depositMax ?? 500000))}</strong><small>仅支持 USDT · TRC20 / ERC20</small></div></div>
        <div class="finance-gate"><span class="finance-gate-icon">${icon('arrowUpRight', 16)}</span><div><span>提现范围 / 手续费率</span><strong>${esc(usd(risk.rules?.withdrawalMin ?? 20))} – ${esc(usd(risk.rules?.withdrawalMax ?? 100000))} · ${esc(formatNumber(risk.rules?.withdrawalFeePercent ?? 2, 2))}%</strong><small>申请即冻结，驳回、撤销或链上失败自动退回</small></div></div>
        <div class="finance-gate"><span class="finance-gate-icon">${icon(risk.ok ? 'checkCircle' : 'alert', 16)}</span><div><span>账户余额对账</span><strong>${risk.ok ? '余额与账本一致' : `${summary.reconciliation.mismatches.length} 处差异`}</strong><small>检查时间 ${esc(shortTime(risk.checkedAt))}</small></div></div>
      </div>
      ${signals.length ? `<div class="finance-signals">${signals.map((signal) => `<div class="finance-signal is-${esc(signal.level)}">${icon(signal.level === 'info' ? 'info' : 'alert', 14)}<span>${esc(signal.message)}</span></div>`).join('')}</div>` : `<div class="finance-signals is-clear">${icon('check', 13)}暂无风险提示。待审核充值由运营或超级管理员处理；提现由管理员审核并确认出款。</div>`}
    </section>
    <section class="a-panel finance-panel">
      ${panelHead('INCOMING TRANSFERS', '充值记录', `共 ${formatNumber(deposits.length, 0)} 笔 · 最新入账优先`, `<span class="badge ${p.deposits ? 'badge-yellow' : 'badge-gray'}">${formatNumber(p.deposits, 0)} 笔待审核</span>`)}
      ${deposits.length ? `<div class="table-scroll"><table class="a-table finance-table"><thead><tr><th>单号 / 时间</th><th>用户</th><th>网络 / 收款地址</th><th class="align-right">金额</th><th>交易哈希</th><th>状态 / 复核记录</th><th class="align-right">操作</th></tr></thead><tbody>${depositRows}</tbody></table></div>` : `<div class="empty-state"><span class="empty-icon">${icon('arrowDownLeft', 22)}</span><h3>暂无充值申请</h3><p>用户在前台提交充值后，会出现在这里等待审核。</p></div>`}
    </section>
    <section class="a-panel finance-panel">
      ${panelHead('OUTGOING TRANSFERS', '提现审核与出款', `共 ${formatNumber(withdrawals.length, 0)} 笔 · 用户申请 → 后台审核 → 确认出款`, `<span class="badge ${p.withdrawals ? 'badge-yellow' : 'badge-gray'}">${formatNumber(p.withdrawals, 0)} 笔待处理</span>`)}
      ${withdrawals.length ? `<div class="table-scroll"><table class="a-table finance-table"><thead><tr><th>单号 / 时间</th><th>用户</th><th>网络 / 收款地址</th><th class="align-right">冻结金额 / 到账</th><th>状态 / 审核与链上记录</th><th class="align-right">操作</th></tr></thead><tbody>${withdrawalRows}</tbody></table></div>` : `<div class="empty-state"><span class="empty-icon">${icon('arrowUpRight', 22)}</span><h3>暂无提现申请</h3><p>提现申请、审核记录与出款凭证会显示在这里。</p></div>`}
      <div class="finance-foot"><span>${icon('info', 13)}当前角色：${esc(roleLabel(state.admin?.role))}</span><span>可审核：${canReview ? '是' : '否'} · 可出款：${canPayout ? '是' : '否'}</span><span>出款状态与链上确认进度将同步记录</span></div>
    </section>`;
  view.querySelector('[data-action="refresh-finance"]')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setBusy(btn, true, '刷新中…');
    await loadPage('finance');
    if (state.route === 'finance') toast('资金审核数据已刷新');
  });
  view.querySelectorAll('[data-fin-decision]').forEach((button) => button.addEventListener('click', () => openFinanceDecisionModal(button.dataset)));
}

function shortAddress(value, head = 8, tail = 6) {
  const text = String(value || '');
  return text.length > head + tail + 3 ? `${text.slice(0, head)}…${text.slice(-tail)}` : text;
}

function openFinanceDecisionModal(dataset) {
  const { finKind: kind, finId: id, finDecision: decision, finStatus = '', finRef: reference, finUser: username, finAmount: amount } = dataset;
  const isWithdrawal = kind === 'withdrawal';
  const isPay = decision === 'pay';
  const isReject = decision === 'reject';
  const isDirectPay = isPay && finStatus === 'pending';
  const title = isPay ? (isDirectPay ? '审核并确认出款' : '确认出款') : `${isWithdrawal ? '提现审核' : '充值审核'} · ${isReject ? '驳回' : '通过'}`;
  const desc = isPay
    ? `确认 ${reference || `#${id}`}（@${username || '—'} · ${usd(Number(amount || 0))}）的提现申请。确认后系统将发起出款并扣减冻结余额；链上状态、交易哈希与确认进度会写入账本与审计记录。`
    : `${isReject ? '驳回' : '通过'} ${reference || `#${id}`}（@${username || '—'} · ${usd(Number(amount || 0))}）。${isReject ? '请填写至少 2 个字符的原因，款项/申请将按规则退回或驳回。' : isWithdrawal ? '审核通过后提现将提交出款；由有出款权限的管理员确认，并按链上确认结果更新状态。' : '审核通过后资金将写入用户可用 USDT 与账本。'}`;
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">${isPay ? 'WITHDRAWAL PAYOUT' : 'FUNDING REVIEW'}</p><h2>${esc(title)}</h2><p>${esc(desc)}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭">${icon('x', 18)}</button></div>
    <form id="finance-decision-form" class="modal-form" novalidate>
      <div class="modal-body">
        ${kind === 'deposit' ? `<div class="finance-modal-facts"><span>${icon('arrowDownLeft', 14)}充值</span><span>${icon('shield', 14)}${isReject ? '不计入账面，不产生入账流水' : '审核通过后写入用户可用 USDT 与账本'}</span></div>` : ''}
        <div class="field"><label class="field-label" for="finance-review-reason">操作原因 ${isReject ? '<span class="req">*</span>' : '<small>选填，将写入审计</small>'}</label><textarea class="a-input a-textarea" id="finance-review-reason" rows="4" maxlength="160" placeholder="${isReject ? '请说明驳回原因（至少 2 个字符）' : '可填写审批备注，便于后续追溯'}" ${isReject ? 'required' : ''}></textarea></div>
        <div id="finance-review-error" class="form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn ${isReject ? 'btn-danger-solid' : 'btn-primary'}" id="finance-review-submit" type="submit">${icon(isReject ? 'x' : 'check', 15)}${esc(isPay ? (isDirectPay ? '确认审核并出款' : '确认出款') : isReject ? '确认驳回' : '确认通过')}</button></div>
    </form>`, { label: title });
  const form = overlay.querySelector('#finance-decision-form');
  const errorBox = overlay.querySelector('#finance-review-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    const reason = form.querySelector('#finance-review-reason').value.trim();
    if (isReject && reason.length < 2) { errorBox.textContent = '请填写至少 2 个字符的原因'; errorBox.hidden = false; return; }
    const submit = form.querySelector('#finance-review-submit');
    setBusy(submit, true, isPay ? '正在提交出款…' : '正在提交审核…');
    try {
      let result;
      if (isPay) result = await api(`/api/admin/finance/withdrawals/${id}/pay`, { method: 'POST', body: { reason } });
      else result = await api(`/api/admin/finance/${isWithdrawal ? 'withdrawals' : 'deposits'}/${id}/review`, { method: 'POST', body: { decision, reason } });
      closeAllOverlays();
      if (isPay) {
        if (result?.chainStatus === 'pending_confirmation') toast(`已广播 ${reference} 的链上出款，等待网络确认`);
        else if (result?.status === 'paid') toast(`已完成 ${reference} 的出款`);
        else toast(`${reference} 的出款状态已更新`);
      } else {
        toast(`已${isReject ? '驳回' : '通过'} ${reference}`);
      }
      await loadPage('finance');
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
    }
  });
}

/* ---------- Identity verification ---------- */

const KYC_COUNTRY_LABELS = {
  CN: '中国大陆', HK: '中国香港', MO: '中国澳门', TW: '中国台湾',
  US: '美国', GB: '英国', CA: '加拿大', AU: '澳大利亚', NZ: '新西兰',
  SG: '新加坡', MY: '马来西亚', JP: '日本', KR: '韩国', DE: '德国',
  FR: '法国', ES: '西班牙', IT: '意大利', NL: '荷兰', CH: '瑞士',
  SE: '瑞典', AE: '阿联酋', TH: '泰国', VN: '越南', ID: '印度尼西亚',
  PH: '菲律宾', IN: '印度', BR: '巴西', MX: '墨西哥', OTHER: '其他',
};

function kycDocLabel(type) {
  return type === 'passport' ? '护照' : '身份证';
}

function kycLevelLabel(level) {
  return Number(level) === 2 ? 'Lv2 高级认证' : 'Lv1 基础认证';
}

function kycLevelBadge(level) {
  const value = Number(level) === 2 ? 2 : 1;
  return `<span class="badge ${value === 2 ? 'badge-orange' : 'badge-blue'} no-dot">Lv${value} ${value === 2 ? '高级' : '基础'}</span>`;
}

function kycPhotoCard(title, value) {
  const src = typeof value === 'string' && /^data:image\/(?:png|jpeg|webp);base64,/.test(value) ? value : '';
  if (!src) return `<div class="kyc-photo is-empty"><span>${icon('file', 20)}</span><strong>${esc(title)}</strong><small>未提供图片</small></div>`;
  return `<a class="kyc-photo" href="${esc(src)}" target="_blank" rel="noopener" title="在新标签页查看原图"><img src="${esc(src)}" alt="${esc(title)}"><span>${esc(title)} · 点击查看原图</span></a>`;
}

function renderKycReviews(view, data) {
  const q = state.kycQuery;
  const rows = data.items.map((item) => {
    const user = item.displayName || item.username || `#${item.userId}`;
    const reviewMeta = item.status === 'pending'
      ? '<span class="cell-sub">等待核验</span>'
      : `<span class="cell-sub">${item.reviewedBy ? `${item.status === 'approved' ? '通过' : '驳回'} · @${esc(item.reviewedBy)}` : (item.status === 'approved' ? '已通过' : '已驳回')}</span>${item.reviewReason ? `<span class="cell-sub">${esc(item.reviewReason)}</span>` : ''}`;
    return `<tr data-kyc-row="${item.id}" data-status="${esc(item.status)}">
      <td><div class="user-cell"><span class="user-avatar">${esc(initials(user))}</span><div class="user-meta"><strong>${esc(user)}</strong><small>@${esc(item.username || item.userId)} · #${esc(item.userId)}</small></div></div></td>
      <td>${kycLevelBadge(item.level)}</td>
      <td><strong class="strong">${esc(item.fullName || '—')}</strong><span class="cell-sub">${esc(kycDocLabel(item.documentType))} · ${esc(item.documentNumber || '—')}</span></td>
      <td><span class="cell-sub" style="margin-top:0">${esc(KYC_COUNTRY_LABELS[item.country] || item.country || '未填写')}</span></td>
      <td class="num">${esc(shortTime(item.createdAt))}</td>
      <td>${financeStatusBadge(item.status)}${reviewMeta}</td>
      <td class="align-right"><button class="link-arrow" type="button" data-kyc-open="${item.id}">${can('kyc:review') && item.status === 'pending' ? `${icon('shield', 13)}查看并审核` : `${icon('eye', 13)}查看资料`}</button></td>
    </tr>`;
  }).join('');

  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">COMPLIANCE / IDENTITY REVIEW</p><h1>身份认证审核</h1><p>核对用户提交的证件与高级认证手持材料。每次通过或驳回都会记录操作人、时间与原因，并写入审计日志。</p></div>
      <div class="page-head-actions"><span class="badge badge-yellow">待审核 ${esc(formatNumber(state.kycPending || 0, 0))} 份</span><button class="btn btn-sm" type="button" data-action="refresh-kyc">${icon('refresh', 14)}刷新</button></div>
    </div>
    <div class="review-flow" aria-label="认证审核流程">
      <span><b>01</b> 用户提交证件与手持资料</span><i>${icon('chevronRight', 13)}</i>
      <span><b>02</b> 核对资料与等级</span><i>${icon('chevronRight', 13)}</i>
      <span><b>03</b> 通过后解锁对应账户能力</span>
    </div>
    <form class="filter-bar" id="kyc-filter" role="search">
      <div class="search-shell">${icon('search', 16)}<input class="a-input" id="kyc-search" type="search" value="${esc(q.search)}" placeholder="搜索用户名、证件姓名或证件号码" aria-label="搜索认证申请" maxlength="80"></div>
      <select class="a-input filter-select" id="kyc-status" aria-label="按状态筛选">
        <option value="all"${q.status === 'all' ? ' selected' : ''}>全部状态</option>
        <option value="pending"${q.status === 'pending' ? ' selected' : ''}>待审核</option>
        <option value="approved"${q.status === 'approved' ? ' selected' : ''}>已通过</option>
        <option value="rejected"${q.status === 'rejected' ? ' selected' : ''}>已驳回</option>
      </select>
      <button class="btn btn-sm" type="submit">${icon('search', 14)}筛选</button>
      <button class="btn btn-sm btn-ghost" type="button" id="kyc-filter-reset">${icon('rotate', 14)}重置</button>
    </form>
    <section class="a-panel">
      ${data.items.length
        ? `<div class="table-scroll"><table class="a-table kyc-table"><thead><tr><th>申请人</th><th>申请等级</th><th>证件信息</th><th>签发地区</th><th>提交时间</th><th>审核状态</th><th class="align-right">操作</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="empty-state"><span class="empty-icon">${icon('file', 22)}</span><h3>暂无匹配的认证申请</h3><p>用户提交基础认证后会出现在这里，尝试清空关键词或调整状态筛选。</p></div>`}
      ${data.total ? `<div class="pager"><div class="pager-left">${icon('shield', 13)}第 ${esc(data.page)} / ${esc(data.totalPages)} 页 · 每页 ${esc(data.pageSize)} 条 · 共 ${esc(formatNumber(data.total, 0))} 条</div><div class="pager-actions"><button class="btn btn-sm btn-ghost" type="button" data-kyc-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>${icon('chevronLeft', 14)}上一页</button><span class="pager-page">${esc(data.page)} / ${esc(data.totalPages)}</span><button class="btn btn-sm btn-ghost" type="button" data-kyc-page="${data.page + 1}" ${data.page >= data.totalPages ? 'disabled' : ''}>下一页${icon('chevronRight', 14)}</button></div></div>` : ''}
    </section>`;

  document.getElementById('kyc-filter').addEventListener('submit', (event) => {
    event.preventDefault();
    state.kycQuery.search = document.getElementById('kyc-search').value.trim();
    state.kycQuery.status = document.getElementById('kyc-status').value;
    state.kycQuery.page = 1;
    loadPage('kyc');
  });
  document.getElementById('kyc-filter-reset').addEventListener('click', () => {
    state.kycQuery = { status: 'all', search: '', page: 1 };
    loadPage('kyc');
  });
  view.querySelectorAll('[data-kyc-page]').forEach((button) => button.addEventListener('click', () => {
    const page = Number(button.dataset.kycPage);
    if (!Number.isFinite(page) || page < 1 || page > data.totalPages) return;
    state.kycQuery.page = page;
    loadPage('kyc');
  }));
  view.querySelectorAll('[data-kyc-open]').forEach((button) => button.addEventListener('click', () => openKycReview(button.dataset.kycOpen)));
  view.querySelector('[data-action="refresh-kyc"]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, '刷新中…');
    await loadPage('kyc');
    if (state.route === 'kyc') toast('认证申请已刷新');
  });
}

async function openKycReview(id) {
  let item;
  try {
    item = await api(`/api/admin/kyc/${id}`);
  } catch (error) {
    toast(error.message, 'error');
    return;
  }
  if (!state.admin) return;
  const canReview = item.status === 'pending' && can('kyc:review');
  const reasonBlock = item.status !== 'pending'
    ? `<div class="kyc-review-result">${financeStatusBadge(item.status)}<span>${item.reviewedBy ? `审核人 @${esc(item.reviewedBy)} · ${esc(shortTime(item.reviewedAt))}` : '已处理'}</span>${item.reviewReason ? `<p>审核备注：${esc(item.reviewReason)}</p>` : ''}</div>`
    : '';
  const decisionBlock = canReview ? `
    <div class="kyc-decision">
      <div class="field"><label class="field-label" for="kyc-review-reason">审核备注 <small>驳回时至少 2 个字符，将写入审计日志</small></label><textarea class="a-input a-textarea" id="kyc-review-reason" rows="3" maxlength="240" placeholder="例如：证件清晰，姓名与号码一致；或驳回原因…"></textarea></div>
      <div class="form-error" id="kyc-review-error" role="alert" hidden></div>
      <div class="kyc-decision-actions"><button class="btn btn-ghost" type="button" data-kyc-decision="reject">${icon('x', 14)}驳回申请</button><button class="btn btn-primary" type="button" data-kyc-decision="approve">${icon('check', 14)}通过认证</button></div>
    </div>` : '';
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">KYC DOSSIER / #${esc(item.id)}</p><h2>${esc(item.fullName || item.username || '身份认证资料')}</h2><p>@${esc(item.username || item.userId)} · 提交于 ${esc(dateTime(item.createdAt))}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭审核窗口">${icon('x', 18)}</button></div>
    <div class="modal-body kyc-modal-body">
      <div class="modal-info-row">${kycLevelBadge(item.level)}${financeStatusBadge(item.status)}<span class="badge badge-gray no-dot">${esc(kycDocLabel(item.documentType))}</span><span class="badge badge-gray no-dot">${esc(KYC_COUNTRY_LABELS[item.country] || item.country || '未填写')}</span></div>
      <dl class="kyc-facts">
        <div><dt>证件姓名</dt><dd>${esc(item.fullName || '—')}</dd></div>
        <div><dt>证件号码</dt><dd>${esc(item.documentNumber || '—')}</dd></div>
        <div><dt>账户当前认证等级</dt><dd>Lv${esc(item.userKycLevel || 0)}</dd></div>
        <div><dt>申请等级</dt><dd>${esc(kycLevelLabel(item.level))}</dd></div>
      </dl>
      ${reasonBlock}
      <p class="kyc-doc-title">证件材料</p>
      <div class="kyc-photo-grid">${kycPhotoCard('证件人像面 / 护照资料页', item.documentFront)}${kycPhotoCard('证件国徽面 / 护照备注页', item.documentBack)}</div>
      ${Number(item.level) === 2 ? `<p class="kyc-doc-title">高级认证 · 手持自拍</p><div class="kyc-photo-grid kyc-photo-grid-single">${kycPhotoCard('手持证件自拍', item.selfie)}</div>` : ''}
      ${decisionBlock}
    </div>`, { label: `审核 ${item.username || '用户'} 的身份认证` });
  overlay.classList.add('kyc-overlay');
  overlay.querySelector('.modal')?.classList.add('kyc-modal');
  overlay.querySelectorAll('[data-kyc-decision]').forEach((button) => button.addEventListener('click', async () => {
    const decision = button.dataset.kycDecision;
    const reasonInput = overlay.querySelector('#kyc-review-reason');
    const errorBox = overlay.querySelector('#kyc-review-error');
    const reason = reasonInput ? reasonInput.value.trim() : '';
    errorBox.hidden = true;
    if (decision === 'reject' && reason.length < 2) {
      errorBox.textContent = '驳回时必须填写至少 2 个字符的原因，便于用户理解审核结果。';
      errorBox.hidden = false;
      reasonInput?.focus();
      return;
    }
    setBusy(button, true, decision === 'approve' ? '通过中…' : '驳回中…');
    try {
      await api(`/api/admin/kyc/${item.id}/review`, { method: 'POST', body: { decision, reason } });
      closeAllOverlays();
      toast(decision === 'approve' ? `已通过 @${item.username || item.userId} 的${kycLevelLabel(item.level)}申请` : `已驳回 @${item.username || item.userId} 的认证申请`);
      await loadPage('kyc');
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(button, false);
    }
  }));
}

/* ---------- Business rules ---------- */

function renderBusinessRules(view, data) {
  const editable = can('settings:write');
  const fee = Number(data.withdrawalFeePercent) || 0;
  const rates = data.referralPercent || data.referralBps || {};
  const r1 = Number(rates.level1) || 0;
  const r2 = Number(rates.level2) || 0;
  const r3 = Number(rates.level3) || 0;
  const disabled = editable ? '' : ' disabled';
  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">FINANCE / BUSINESS RULES</p><h1>业务规则</h1><p>统一配置账户的提现手续费与三级邀请返利。规则修改立即生效，并写入不可篡改的后台审计记录。</p></div>
      <div class="page-head-actions"><span class="badge ${editable ? 'badge-green' : 'badge-gray'}">${editable ? '可编辑规则' : '只读角色'}</span><button class="btn btn-sm" type="button" data-action="refresh-rules">${icon('refresh', 14)}刷新</button></div>
    </div>
    <form id="business-rules-form" novalidate>
      <div class="rules-grid">
        <section class="a-panel rules-card">
          <div class="panel-head"><div><p class="eyebrow">WITHDRAWAL FEE</p><h2>提现手续费</h2><p class="rules-sub">按用户每笔提现申请金额的比例收取，从申请金额中扣除后计入冻结金额。</p></div>${icon('wallet', 18)}</div>
          <div class="rules-field"><label class="field-label" for="rule-withdrawal-fee">手续费率 <small>百分比，0–20%</small></label><div class="rules-input-wrap"><input class="a-input" id="rule-withdrawal-fee" name="withdrawalFeePercent" type="number" inputmode="decimal" min="0" max="20" step="0.01" value="${esc(fee)}" ${disabled} required><span>%</span></div></div>
          <div class="rules-example"><span>手续费示例</span><strong id="withdraw-preview">提现 100 USDT → 到账 ${esc(formatNumber(Math.max(0, 100 - fee), 2))} USDT</strong><small>实际手续费 ${esc(formatNumber(fee, 2))} USDT · 用户发起提现时按当时费率计算</small></div>
          <div class="rules-note">${icon('info', 14)}<p>手续费仅在用户提现且完成身份认证后生效。提现审核通过后按当时费率扣除。</p></div>
        </section>
        <section class="a-panel rules-card">
          <div class="panel-head"><div><p class="eyebrow">REFERRAL REBATES</p><h2>邀请返利比例</h2><p class="rules-sub">仅当被邀请人的充值申请经后台审核通过并入账后，返利才按对应层级发放至邀请人的可用 USDT。</p></div>${icon('users', 18)}</div>
          <div class="rules-rate-list">
            <div class="rules-rate-row"><span class="rate-level">L1</span><div><strong>一代成员</strong><small>直接通过你的邀请码注册的好友</small></div><div class="rules-input-wrap"><input class="a-input" id="rule-rate-1" name="referral1" type="number" inputmode="decimal" min="0" max="20" step="0.01" value="${esc(r1)}" ${disabled} aria-label="一代返利比例" required><span>%</span></div></div>
            <div class="rules-rate-row"><span class="rate-level">L2</span><div><strong>二代成员</strong><small>一代成员邀请的好友</small></div><div class="rules-input-wrap"><input class="a-input" id="rule-rate-2" name="referral2" type="number" inputmode="decimal" min="0" max="20" step="0.01" value="${esc(r2)}" ${disabled} aria-label="二代返利比例" required><span>%</span></div></div>
            <div class="rules-rate-row"><span class="rate-level">L3</span><div><strong>三代成员</strong><small>二代成员邀请的好友</small></div><div class="rules-input-wrap"><input class="a-input" id="rule-rate-3" name="referral3" type="number" inputmode="decimal" min="0" max="20" step="0.01" value="${esc(r3)}" ${disabled} aria-label="三代返利比例" required><span>%</span></div></div>
          </div>
          <div class="rules-example"><span>返利示例</span><strong id="referral-preview">好友充值 100 USDT → 共返 ${esc(formatNumber(r1 + r2 + r3, 2))} USDT</strong><small id="referral-breakdown">L1 ${esc(formatNumber(r1, 2))} · L2 ${esc(formatNumber(r2, 2))} · L3 ${esc(formatNumber(r3, 2))} USDT</small></div>
          <div class="rules-note">${icon('shield', 14)}<p>返利比例合计建议不超过充值金额的 20%。每笔充值每个层级只入账一次，重复审核或撤销不会重复发放。</p></div>
        </section>
      </div>
      <div class="form-error rules-error" id="rules-error" role="alert" hidden></div>
      <section class="a-panel rules-savebar">
        <div><strong>${editable ? '修改后立即对全平台生效' : '当前角色只读，无法修改业务规则'}</strong><span>最近更新：${data.updatedAt ? esc(dateTime(data.updatedAt)) : '默认规则'}</span></div>
        ${editable ? `<button class="btn btn-primary" type="submit" id="rules-submit">${icon('check', 15)}保存业务规则</button>` : '<span class="badge badge-gray">只读</span>'}
      </section>
    </form>`;

  function updatePreview() {
    const f = Number(document.getElementById('rule-withdrawal-fee').value);
    const feeValue = Number.isFinite(f) ? Math.min(100, Math.max(0, f)) : 0;
    const w = document.getElementById('withdraw-preview');
    const wSmall = w?.nextElementSibling;
    if (w) w.textContent = `提现 100 USDT → 到账 ${formatNumber(100 - feeValue, 2)} USDT`;
    if (wSmall) wSmall.textContent = `实际手续费 ${formatNumber(feeValue, 2)} USDT · 用户发起提现时按当时费率计算`;
    const values = [1, 2, 3].map((n) => { const v = Number(document.getElementById(`rule-rate-${n}`).value); return Number.isFinite(v) ? v : 0; });
    document.getElementById('referral-preview').textContent = `好友充值 100 USDT → 共返 ${formatNumber(values[0] + values[1] + values[2], 2)} USDT`;
    document.getElementById('referral-breakdown').textContent = `L1 ${formatNumber(values[0], 2)} · L2 ${formatNumber(values[1], 2)} · L3 ${formatNumber(values[2], 2)} USDT`;
  }
  view.querySelectorAll('input[type="number"]').forEach((input) => input.addEventListener('input', updatePreview));

  view.querySelector('[data-action="refresh-rules"]')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, '刷新中…');
    await loadPage('rules');
    if (state.route === 'rules') toast('业务规则已刷新');
  });

  const form = document.getElementById('business-rules-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editable) return;
    const errorBox = document.getElementById('rules-error');
    const submit = document.getElementById('rules-submit');
    errorBox.hidden = true;
    const feeText = form.withdrawalFeePercent.value.trim();
    const rateTexts = [form.referral1.value.trim(), form.referral2.value.trim(), form.referral3.value.trim()];
    if (!/^\d+(?:\.\d{1,2})?$/.test(feeText)) { errorBox.textContent = '提现手续费请输入 0–20 之间的百分比（最多两位小数）'; errorBox.hidden = false; form.withdrawalFeePercent.focus(); return; }
    const feeNumber = Number(feeText);
    if (!Number.isFinite(feeNumber) || feeNumber < 0 || feeNumber > 20) { errorBox.textContent = '提现手续费必须在 0%–20% 之间'; errorBox.hidden = false; form.withdrawalFeePercent.focus(); return; }
    const rates = rateTexts.map((text) => Number(text));
    if (rateTexts.some((text) => !/^\d+(?:\.\d{1,2})?$/.test(text)) || rates.some((value) => !Number.isFinite(value) || value < 0 || value > 20)) { errorBox.textContent = '返利比例请输入 0–20 之间的百分比（最多两位小数）'; errorBox.hidden = false; return; }
    if (rates.reduce((sum, value) => sum + value, 0) > 20.0001) { errorBox.textContent = '三级返利比例合计不能超过 20%'; errorBox.hidden = false; return; }
    setBusy(submit, true, '保存中…');
    try {
      const result = await api('/api/admin/settings', { method: 'PUT', body: { withdrawalFeePercent: feeText, referralRates: { level1: rateTexts[0], level2: rateTexts[1], level3: rateTexts[2] } } });
      state.rules = result;
      toast('业务规则已保存并立即生效');
      await loadPage('rules');
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
    }
  });
}

/* ---------- Audit ---------- */

function renderAudit(view, data) {
  const q = state.auditQuery;
  const actionOptions = AUDIT_ACTIONS.map(([value, label]) => `<option value="${esc(value)}"${q.action === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const rows = data.items.map((item) => {
    const target = item.targetType && item.targetId != null ? `${item.targetType} #${item.targetId}` : '';
    let detailBlock = '';
    if (item.detail != null) {
      let detailText;
      try { detailText = JSON.stringify(item.detail, null, 2); } catch { detailText = String(item.detail); }
      detailBlock = `<details class="audit-detail"><summary>技术详情</summary><pre>${esc(detailText)}</pre></details>`;
    }
    return `<tr>
      <td class="num" title="${esc(dateTime(item.createdAt))}">${esc(shortTime(item.createdAt))}<span class="cell-sub">${esc(timeAgo(item.createdAt))}</span></td>
      <td><span class="strong">@${esc(item.actorUsername || 'system')}</span></td>
      <td><span class="audit-action">${icon(actionIcon(item.action), 14)}${esc(formatAction(item.action))}</span></td>
      <td>${outcomeBadge(item.outcome)}</td>
      <td><div class="audit-summary">${esc(item.summary)}${target ? `<span class="cell-sub">对象：${esc(target)}</span>` : ''}${item.userAgent ? `<span class="cell-sub">UA: ${esc(item.userAgent.slice(0, 76))}${item.userAgent.length > 76 ? '…' : ''}</span>` : ''}${detailBlock}</div></td>
      <td class="audit-ip">${esc(item.ip || '--')}</td>
    </tr>`;
  }).join('');
  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">GOVERNANCE / AUDIT TRAIL</p><h1>审计日志</h1><p>谁在什么时间做了什么、结果如何，都记录在这里。登录失败、越权访问和密码重置等安全事件同样会留痕。</p></div>
      <div class="page-head-actions"><span class="badge badge-gray">${data.total ? `筛选结果 ${formatNumber(data.total, 0)} 条` : '暂无匹配事件'}</span><button class="btn btn-sm" type="button" data-action="refresh-page">${icon('refresh', 14)}刷新</button></div>
    </div>
    <form class="filter-bar" id="audit-filter" role="search">
      <div class="search-shell">${icon('search', 16)}<input class="a-input" id="audit-search" type="search" value="${esc(q.search)}" placeholder="搜索管理员、摘要或对象 ID" aria-label="搜索审计日志" maxlength="80"></div>
      <select class="a-input filter-select" id="audit-outcome" aria-label="按结果筛选"><option value="all"${q.outcome === 'all' ? ' selected' : ''}>全部结果</option><option value="success"${q.outcome === 'success' ? ' selected' : ''}>成功</option><option value="failure"${q.outcome === 'failure' ? ' selected' : ''}>失败 / 异常</option></select>
      <select class="a-input filter-select" id="audit-action" aria-label="按动作筛选" style="min-width:140px"><option value="">全部动作</option>${actionOptions}</select>
      <button class="btn btn-sm" type="submit">${icon('search', 14)}筛选</button>
      <button class="btn btn-sm btn-ghost" type="button" id="audit-filter-reset">${icon('rotate', 14)}重置</button>
    </form>
    <section class="a-panel">
      ${data.items.length ? `<div class="table-scroll"><table class="a-table audit-table"><thead><tr><th>时间</th><th>管理员</th><th>动作</th><th>结果</th><th>摘要与上下文</th><th>IP</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state"><span class="empty-icon">${icon('shield', 22)}</span><h3>暂无匹配的审计事件</h3><p>尝试清空关键词或调整结果、动作筛选。</p></div>`}
      ${data.total ? `<div class="pager"><div class="pager-left">${icon('shield', 13)}第 ${data.page} / ${data.totalPages} 页 · 每页 ${data.pageSize} 条</div><div class="pager-actions"><button class="btn btn-sm btn-ghost" type="button" data-audit-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>${icon('chevronLeft', 14)}上一页</button><span class="pager-page">${data.page} / ${data.totalPages}</span><button class="btn btn-sm btn-ghost" type="button" data-audit-page="${data.page + 1}" ${data.page >= data.totalPages ? 'disabled' : ''}>下一页${icon('chevronRight', 14)}</button></div></div>` : ''}
    </section>`;

  document.getElementById('audit-filter').addEventListener('submit', (event) => {
    event.preventDefault();
    state.auditQuery.search = document.getElementById('audit-search').value.trim();
    state.auditQuery.outcome = document.getElementById('audit-outcome').value;
    state.auditQuery.action = document.getElementById('audit-action').value;
    state.auditQuery.page = 1;
    loadPage('audit');
  });
  document.getElementById('audit-filter-reset').addEventListener('click', () => {
    state.auditQuery = { search: '', outcome: 'all', action: '', page: 1 };
    loadPage('audit');
  });
  view.querySelectorAll('[data-audit-page]').forEach((btn) => btn.addEventListener('click', () => {
    const page = Number(btn.dataset.auditPage);
    if (!Number.isFinite(page) || page < 1 || page > data.totalPages) return;
    state.auditQuery.page = page;
    loadPage('audit');
  }));
  view.querySelector('[data-action="refresh-page"]')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setBusy(btn, true, '刷新中…');
    await loadPage('audit');
    if (state.route === 'audit') toast('审计日志已刷新');
  });
}

/* ---------- Admins ---------- */

function renderAdmins(view, admins) {
  const me = state.admin;
  const activeSupers = admins.filter((item) => item.role === 'super_admin' && item.status === 'active').length;
  const roleCards = Object.entries(ROLES).map(([key, role]) => `<article class="role-card ${key === 'super_admin' ? 'is-super' : key === 'operator' ? 'is-ops' : 'is-audit'}"><span class="role-ico">${icon(role.icon, 16)}</span><div class="role-desc"><strong>${esc(role.label)}</strong><small>${esc(role.desc)}</small></div></article>`).join('');
  const rows = admins.map((item) => {
    const self = item.id === me.id;
    const lastSuper = item.role === 'super_admin' && item.status === 'active' && activeSupers <= 1;
    return `<tr>
      <td><div class="user-cell"><span class="user-avatar ${item.role === 'super_admin' ? 'is-orange' : item.role === 'operator' ? 'is-blue' : 'is-purple'}">${esc(initials(item.displayName || item.username))}</span><div class="user-meta"><strong>${esc(item.displayName || item.username)}${self ? ' <span class="you-tag">当前登录</span>' : ''}</strong><small>@${esc(item.username)} · #${esc(item.id)}</small></div></div></td>
      <td><span class="badge ${item.role === 'super_admin' ? 'badge-orange' : item.role === 'operator' ? 'badge-blue' : 'badge-green'} no-dot">${esc(roleLabel(item.role))}</span></td>
      <td>${item.status === 'active' ? '<span class="badge badge-green">正常</span>' : '<span class="badge badge-red">已停用</span>'}</td>
      <td class="num">${esc(item.lastLoginAt ? shortTime(item.lastLoginAt) : '从未登录')}</td>
      <td class="num">${esc(dateOnly(item.createdAt))}</td>
      <td><div class="row-actions">${self ? '' : `<button class="link-arrow" type="button" data-reset-admin="${item.id}" data-admin-name="${esc(item.username)}">${icon('rotate', 13)}重置密码</button><button class="link-arrow" type="button" data-toggle-admin="${item.id}" data-admin-name="${esc(item.username)}" data-admin-status="${item.status === 'active' ? 'disabled' : 'active'}" data-admin-role="${esc(item.role)}" ${lastSuper ? 'disabled title="必须保留至少一名正常状态的超级管理员"' : ''}>${item.status === 'active' ? icon('power', 13) + '停用' : icon('refresh', 13) + '恢复'}</button>`}</div></td>
    </tr>`;
  }).join('');
  view.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">GOVERNANCE / ADMINISTRATORS</p><h1>管理员</h1><p>按照最小权限原则管理后台成员。超级管理员可以创建账号、停用成员并重置他人密码；每次动作均写入审计日志。</p></div>
      <div class="page-head-actions">${can('admins:write') ? `<button class="btn btn-primary btn-sm" type="button" id="add-admin-button">${icon('userPlus', 15)}新增管理员</button>` : '<span class="badge badge-gray">只读角色</span>'}</div>
    </div>
    <div class="role-grid">${roleCards}</div>
    <section class="a-panel">
      <div class="panel-pad" style="padding-bottom:10px"><div class="panel-head"><div><p class="eyebrow">TEAM ACCESS</p><h2>后台成员 · ${admins.length}</h2></div></div></div>
      <div class="table-scroll"><table class="a-table admins-table"><thead><tr><th>管理员</th><th>角色</th><th>状态</th><th>最近登录</th><th>创建日期</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div>
    </section>`;
  view.querySelector('#add-admin-button')?.addEventListener('click', openCreateAdminModal);
  view.querySelectorAll('[data-reset-admin]').forEach((btn) => btn.addEventListener('click', () => openResetAdminModal(Number(btn.dataset.resetAdmin), btn.dataset.adminName)));
  view.querySelectorAll('[data-toggle-admin]').forEach((btn) => btn.addEventListener('click', () => openAdminToggleModal(Number(btn.dataset.toggleAdmin), btn.dataset.adminName, btn.dataset.adminStatus, btn.dataset.adminRole)));
}

function openCreateAdminModal() {
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">NEW ADMINISTRATOR</p><h2>新增管理员</h2><p>为新成员分配最小必要的角色权限。</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="create-admin-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="form-row">
          <div class="field"><label class="field-label" for="new-admin-username">用户名</label><input class="a-input" id="new-admin-username" name="username" autocomplete="off" spellcheck="false" maxlength="24" placeholder="例如 ops_lin" required></div>
          <div class="field"><label class="field-label" for="new-admin-display">显示名 <small>可选</small></label><input class="a-input" id="new-admin-display" name="displayName" maxlength="30" placeholder="例如 运营-Lin"></div>
        </div>
        <div class="field"><label class="field-label" for="new-admin-role">角色</label><select class="a-input" id="new-admin-role" name="role"><option value="operator">运营管理员 — 查看数据、管理用户</option><option value="auditor">审计员 — 只读查看与审计</option><option value="super_admin">超级管理员 — 全部权限</option></select><p class="form-help">用户名需为 3–24 位小写字母、数字或下划线；创建后仍可修改角色（当前版本请选择最合适的初始角色）。</p></div>
        <div class="field"><label class="field-label" for="new-admin-password">初始密码</label><input class="a-input" id="new-admin-password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="72" placeholder="至少 10 位，包含字母和数字" required></div>
        <div class="field"><label class="field-label" for="new-admin-password-confirm">确认初始密码</label><input class="a-input" id="new-admin-password-confirm" name="passwordConfirm" type="password" autocomplete="new-password" placeholder="再次输入密码" required></div>
        <div class="form-error" id="create-admin-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="create-admin-submit">${icon('userPlus', 15)}创建管理员</button></div>
    </form>`);
  const form = overlay.querySelector('#create-admin-form');
  const errorBox = overlay.querySelector('#create-admin-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const username = form.username.value.trim().toLowerCase();
    const displayName = form.displayName.value.trim();
    const role = form.role.value;
    const password = form.password.value;
    const confirm = form.passwordConfirm.value;
    errorBox.hidden = true;
    const fail = (message) => { errorBox.textContent = message; errorBox.hidden = false; };
    if (!/^[a-z0-9_]{3,24}$/.test(username)) return fail('用户名需为 3–24 位小写字母、数字或下划线');
    if (password.length < 10 || password.length > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return fail('密码需为 10–72 位，且同时包含字母和数字');
    if (password !== confirm) return fail('两次输入的密码不一致');
    const submit = overlay.querySelector('#create-admin-submit');
    setBusy(submit, true, '创建中…');
    try {
      await api('/api/admin/admins', { method: 'POST', body: { username, displayName, role, password } });
      closeAllOverlays();
      toast(`管理员 @${username} 已创建`);
      await loadPage('admins');
    } catch (error) { fail(error.message); setBusy(submit, false); }
  });
}

function openResetAdminModal(id, username) {
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">PASSWORD RESET</p><h2>重置登录密码</h2><p>@${esc(username)}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="reset-admin-form" class="modal-form" novalidate>
      <div class="modal-body">
        <p class="modal-text">请输入新的登录密码。重置后该管理员的全部后台会话会立即失效，需要使用新密码重新登录。</p>
        <div class="field" style="margin-top:15px"><label class="field-label" for="reset-admin-password">新密码</label><input class="a-input" id="reset-admin-password" name="password" type="password" autocomplete="new-password" placeholder="至少 10 位，含字母和数字" required></div>
        <div class="field"><label class="field-label" for="reset-admin-password-confirm">确认新密码</label><input class="a-input" id="reset-admin-password-confirm" name="passwordConfirm" type="password" autocomplete="new-password" placeholder="再次输入新密码" required></div>
        <div class="form-error" id="reset-admin-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="reset-admin-submit">${icon('rotate', 15)}重置密码</button></div>
    </form>`);
  const form = overlay.querySelector('#reset-admin-form');
  const errorBox = overlay.querySelector('#reset-admin-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = form.password.value;
    const confirm = form.passwordConfirm.value;
    const fail = (message) => { errorBox.textContent = message; errorBox.hidden = false; };
    errorBox.hidden = true;
    if (password.length < 10 || password.length > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return fail('密码需为 10–72 位，且同时包含字母和数字');
    if (password !== confirm) return fail('两次输入的密码不一致');
    const submit = overlay.querySelector('#reset-admin-submit');
    setBusy(submit, true, '重置中…');
    try {
      await api(`/api/admin/admins/${id}/reset-password`, { method: 'POST', body: { newPassword: password } });
      closeAllOverlays();
      toast(`@${username} 的密码已重置，旧会话已撤销`);
      await loadPage('admins');
    } catch (error) { fail(error.message); setBusy(submit, false); }
  });
}

function openAdminToggleModal(id, username, nextStatus, role) {
  const activating = nextStatus === 'active';
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">${activating ? 'ACCESS RESTORE' : 'ACCESS REVOKE'}</p><h2>${activating ? '恢复管理员' : '停用管理员'}</h2><p>@${esc(username)} · ${esc(roleLabel(role))}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <div class="modal-body"><p class="modal-text">${activating ? '恢复后该管理员可重新登录后台，原有会话不会恢复。' : '停用后该管理员的全部后台会话会立即撤销，无法再进入管理后台。'}</p>${activating ? '' : '<div class="modal-danger-box">请确认该成员不再需要当前权限；管理动作会被写入审计日志。</div>'}<div class="form-error" id="toggle-admin-error" role="alert" hidden style="margin-top:15px"></div></div>
    <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="${activating ? 'btn btn-primary' : 'btn btn-danger'}" type="button" id="toggle-admin-submit">${activating ? '确认恢复' : '确认停用'}</button></div>`);
  const errorBox = overlay.querySelector('#toggle-admin-error');
  const submit = overlay.querySelector('#toggle-admin-submit');
  submit.addEventListener('click', async () => {
    errorBox.hidden = true;
    setBusy(submit, true, '提交中…');
    try {
      await api(`/api/admin/admins/${id}/status`, { method: 'PATCH', body: { status: nextStatus } });
      closeAllOverlays();
      toast(activating ? `管理员 @${username} 已恢复` : `管理员 @${username} 已停用，会话已撤销`);
      await loadPage('admins');
    } catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; setBusy(submit, false); }
  });
}

function openPasswordModal() {
  if (!state.admin) return;
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">ACCOUNT SECURITY</p><h2>修改我的密码</h2><p>@${esc(state.admin.username)} · ${esc(roleLabel(state.admin.role))}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="password-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="field"><label class="field-label" for="current-password">当前密码</label><input class="a-input" id="current-password" name="currentPassword" type="password" autocomplete="current-password" required></div>
        <div class="field"><label class="field-label" for="new-password">新密码 <small>至少 10 位，含字母和数字</small></label><input class="a-input" id="new-password" name="newPassword" type="password" autocomplete="new-password" placeholder="输入新的登录密码" required></div>
        <div class="field"><label class="field-label" for="new-password-confirm">确认新密码</label><input class="a-input" id="new-password-confirm" name="passwordConfirm" type="password" autocomplete="new-password" placeholder="再次输入新密码" required></div>
        <div class="form-error" id="password-error" role="alert" hidden></div>
        <p class="form-help">保存后，当前账号的所有后台会话将被撤销，需要使用新密码重新登录。</p>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="password-submit">${icon('check', 15)}保存新密码</button></div>
    </form>`);
  const form = overlay.querySelector('#password-form');
  const errorBox = overlay.querySelector('#password-error');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const currentPassword = form.currentPassword.value;
    const newPassword = form.newPassword.value;
    const confirm = form.passwordConfirm.value;
    const fail = (message) => { errorBox.textContent = message; errorBox.hidden = false; };
    errorBox.hidden = true;
    if (!currentPassword) return fail('请输入当前密码');
    if (newPassword.length < 10 || newPassword.length > 72 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) return fail('新密码需为 10–72 位，且同时包含字母和数字');
    if (newPassword === currentPassword) return fail('新密码不能与当前密码相同');
    if (newPassword !== confirm) return fail('两次输入的新密码不一致');
    const submit = overlay.querySelector('#password-submit');
    setBusy(submit, true, '保存中…');
    try {
      await api('/api/admin/auth/password', { method: 'POST', body: { currentPassword, newPassword } });
      closeAllOverlays();
      state.admin = null;
      state.permissions = [];
      state.loginNotice = { message: '密码已更新，请使用新密码重新登录。', tone: 'success' };
      renderLogin();
      toast('密码已更新，全部后台会话已撤销');
    } catch (error) { fail(error.message); setBusy(submit, false); }
  });
}

/* ---------- Two-factor authentication ---------- */

async function openTwoFactorModal() {
  let data;
  try {
    data = await api('/api/admin/auth/2fa');
  } catch (error) {
    toast(error.message, 'error');
    return;
  }
  const overlay = addOverlay(`<div class="loading-block"><span class="loading-dots"><i></i><i></i><i></i></span>正在读取两步验证设置</div>`, { label: '两步验证设置' });
  renderTwoFactorStatus(overlay, data);
}

function renderTwoFactorStatus(overlay, data) {
  const admin = data.admin || state.admin || {};
  const enabled = Boolean(data.enabled);
  overlay.innerHTML = `<section class="modal totp-modal" role="dialog" aria-modal="true" aria-label="两步验证设置">
    <div class="modal-head"><div><p class="eyebrow">ACCOUNT SECURITY / TOTP</p><h2>两步验证</h2><p>为 @${esc(admin.username || '')} 的独立管理后台登录增加一层一次性验证码保护。</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭">${icon('x', 18)}</button></div>
    <div class="totp-state ${enabled ? 'is-enabled' : ''}"><span class="totp-state-icon">${icon('shield', 20)}</span><div><strong>${enabled ? '两步验证已开启' : data.pendingSetup ? '已生成密钥，等待验证码确认' : '两步验证尚未开启'}</strong><p>${enabled ? '此账号下次登录时，在密码验证后还必须输入认证器生成的 6 位验证码。' : '使用任意支持 TOTP 的认证器（Google Authenticator、Microsoft Authenticator、1Password 等）绑定本账号。'}</p></div><span class="badge ${enabled ? 'badge-green' : 'badge-yellow'}">${enabled ? '已保护' : '未启用'}</span></div>
    ${enabled ? `<form id="totp-disable-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="totp-warning">${icon('alert', 15)}关闭后，仅凭密码即可进入后台。请输入当前密码和认证器验证码确认操作。</div>
        <div class="form-grid"><div class="field"><label class="field-label" for="totp-disable-password">当前密码</label><input class="a-input" id="totp-disable-password" type="password" autocomplete="current-password" placeholder="输入当前登录密码" required></div><div class="field"><label class="field-label" for="totp-disable-code">认证器验证码</label><input class="a-input totp-code-input" id="totp-disable-code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" required></div></div>
        <div id="totp-error" class="form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-danger-solid" id="totp-disable-submit" type="submit">${icon('power', 15)}验证并关闭两步验证</button></div>
    </form>` : `<div class="totp-intro"><p>${icon('info', 14)}密钥只显示在本次设置流程中；如遗失认证器，需要由另一位超级管理员为你重置密码或账号后再重新绑定。</p><button class="btn btn-primary" type="button" id="totp-start">${icon('shield', 16)}${data.pendingSetup ? '重新生成绑定密钥' : '生成绑定密钥'}</button></div>`}
  </section>`;
  overlay.querySelector('#totp-start')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, '正在生成安全密钥…');
    try {
      const setup = await api('/api/admin/auth/2fa/setup', { method: 'POST', body: {} });
      renderTotpSetup(overlay, setup);
    } catch (error) {
      setBusy(button, false);
      toast(error.message, 'error');
    }
  });
  overlay.querySelector('#totp-disable-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const errorBox = form.querySelector('#totp-error');
    const password = form.querySelector('#totp-disable-password').value;
    const code = form.querySelector('#totp-disable-code').value.replace(/\s/g, '');
    errorBox.hidden = true;
    if (!password) { errorBox.textContent = '请输入当前密码'; errorBox.hidden = false; return; }
    if (!/^\d{6}$/.test(code)) { errorBox.textContent = '请输入 6 位数字验证码'; errorBox.hidden = false; return; }
    const submit = form.querySelector('#totp-disable-submit');
    setBusy(submit, true, '正在验证…');
    try {
      const result = await api('/api/admin/auth/2fa/disable', { method: 'POST', body: { password, code } });
      state.admin = result.admin;
      closeAllOverlays();
      toast('两步验证已关闭');
      renderShell();
      await loadPage(state.route || currentRoute());
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
    }
  });
}

function renderTotpSetup(overlay, setup) {
  overlay.innerHTML = `<section class="modal totp-modal" role="dialog" aria-modal="true" aria-label="绑定两步验证">
    <div class="modal-head"><div><p class="eyebrow">TWO-FACTOR SETUP / STEP 2</p><h2>绑定认证器</h2><p>在认证器中手动添加以下密钥，然后输入当前 6 位验证码完成绑定。</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭">${icon('x', 18)}</button></div>
    <div class="totp-setup-grid"><div><span>账号</span><strong>${esc(setup.account)}</strong></div><div><span>签发方</span><strong>${esc(setup.issuer)}</strong></div><div><span>算法 / 周期</span><strong>TOTP · SHA1 · ${esc(String(setup.periodSeconds))}s</strong></div></div>
    <div class="totp-secret-box"><span>手动输入密钥</span><code id="totp-secret">${esc(setup.secret)}</code><button class="btn btn-xs btn-ghost" type="button" id="totp-copy">${icon('copy', 13)}复制密钥</button></div>
    <details class="totp-uri"><summary>无法复制？展开 otpauth 链接</summary><code>${esc(setup.otpauthUrl)}</code></details>
    <form id="totp-enable-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="field"><label class="field-label" for="totp-enable-code">认证器当前验证码</label><input class="a-input totp-code-input" id="totp-enable-code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="000000" required></div>
        <div id="totp-error" class="form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">稍后再说</button><button class="btn btn-primary" id="totp-enable-submit" type="submit">${icon('shield', 15)}验证并开启两步验证</button></div>
    </form>
  </section>`;
  const copy = overlay.querySelector('#totp-copy');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(setup.secret);
      copy.textContent = '已复制';
    } catch { toast('复制失败，请手动选择密钥', 'error'); }
  });
  overlay.querySelector('#totp-enable-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const errorBox = form.querySelector('#totp-error');
    const code = form.querySelector('#totp-enable-code').value.replace(/\s/g, '');
    errorBox.hidden = true;
    if (!/^\d{6}$/.test(code)) { errorBox.textContent = '请输入 6 位数字验证码'; errorBox.hidden = false; return; }
    const submit = form.querySelector('#totp-enable-submit');
    setBusy(submit, true, '正在验证验证码…');
    try {
      const result = await api('/api/admin/auth/2fa/enable', { method: 'POST', body: { code } });
      state.admin = result.admin;
      closeAllOverlays();
      toast('两步验证已开启，下次登录需要验证码');
      renderShell();
      await loadPage(state.route || currentRoute());
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      setBusy(submit, false);
    }
  });
  overlay.querySelector('#totp-enable-code').focus();
}

/* ---------- Coins & Lock-up products ---------- */

function renderCoins(view, data) {
  const coins = data.items || [];
  const canWrite = can('coins:write');
  const rows = coins.map((coin) => `<tr data-admin-coin="${esc(coin.baseAsset)}" data-active="${coin.isActive ? '1' : '0'}">
    <td><div class="fin-user"><strong>${coin.iconUrl ? `<img class="coin-admin-icon" src="${esc(coin.iconUrl)}" alt="" loading="lazy">` : ''}${esc(coin.symbol)} ${coin.isCustom ? '<span class="badge badge-yellow no-dot">平台币</span>' : ''}</strong><small>${esc(coin.name)} · ${esc(coin.tone)} · K线 ${formatNumber(coin.klineMinutes || 15, 0)} 分钟 / ${formatNumber(coin.klineCount || 120, 0)} 根</small></div></td>
    <td class="num align-right strong">${esc(usd(coin.price, coin.price >= 1 ? 2 : 6))}</td>
    <td><span class="outcome-badge ${coin.change24hPct >= 0 ? 'is-ok' : 'is-fail'}">${coin.change24hPct >= 0 ? '+' : ''}${formatNumber(coin.change24hPct, 2)}%</span></td>
    <td class="num align-right">${esc(formatNumber(coin.volume24, 0))}</td>
    <td class="num align-right">${esc(formatNumber(coin.circulatingSupply, 0))}</td>
    <td><span class="badge ${coin.isActive ? 'badge-green' : 'badge-gray'}">${coin.isActive ? '交易中' : '已下架'}</span></td>
    <td class="align-right">${canWrite ? `<div class="fin-actions"><button class="btn btn-sm btn-ghost" type="button" data-action="coin-edit" data-coin="${esc(coin.baseAsset)}">编辑</button><button class="btn btn-sm" type="button" data-action="coin-delete" data-coin="${esc(coin.baseAsset)}">下架</button></div>` : '<span class="fin-readonly">只读</span>'}</td>
  </tr>`).join('');
  view.innerHTML = `
    <div class="page-head finance-head">
      <div><p class="eyebrow">MARKET CATALOG / PLATFORM COINS</p><h1>币种管理</h1><p>维护平台交易币种的名称、价格、涨跌与展示参数。新币种会即时出现在行情、现货、兑换、合约与借币页面。</p></div>
      <div class="page-head-actions"><span class="badge badge-green">${formatNumber(data.active || 0, 0)} 个交易中</span><span class="badge badge-gray">共 ${formatNumber(coins.length, 0)} 个币种</span>${canWrite ? `<button class="btn btn-primary btn-sm" type="button" data-action="coin-create">${icon('plus', 14)}新增币种</button>` : ''}</div>
    </div>
    <section class="a-panel finance-panel">
      ${panelHead('PLATFORM COINS', '平台币种', '下架后保留历史订单与行情记录，不会影响已有账本数据。', `<span class="badge badge-gray">USDT 计价</span>`)}
      ${coins.length ? `<div class="table-scroll"><table class="a-table finance-table coin-admin-table"><thead><tr><th>币种 / 名称</th><th class="align-right">当前价格</th><th>24h 涨跌</th><th class="align-right">24h 成交量</th><th class="align-right">流通量</th><th>状态</th><th class="align-right">操作</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state"><h3>暂无币种</h3><p>点击新增币种建立平台第一个交易对。</p></div>`}
    </section>`;
  view.querySelector('[data-action="coin-create"]')?.addEventListener('click', () => openCoinModal());
  view.querySelectorAll('[data-action="coin-edit"]').forEach((button) => button.addEventListener('click', () => {
    openCoinModal(coins.find((coin) => coin.baseAsset === button.dataset.coin));
  }));
  view.querySelectorAll('[data-action="coin-delete"]').forEach((button) => button.addEventListener('click', () => {
    const coin = coins.find((item) => item.baseAsset === button.dataset.coin);
    if (coin) openProductDeleteModal('coin', coin);
  }));
}

function coinFormField(label, name, value, hint = '', type = 'text') {
  return `<div class="field"><label class="field-label" for="coin-${name}">${label}${hint ? ` <small>${hint}</small>` : ''}</label><input class="a-input" id="coin-${name}" name="${name}" type="${type}" value="${esc(value ?? '')}" ${type === 'number' ? 'step="any" inputmode="decimal"' : 'autocomplete="off"'}></div>`;
}

function openCoinModal(coin = null) {
  const editing = Boolean(coin);
  const marketLocked = editing && !coin.isCustom;
  const c = coin || {
    symbol: '', name: '', tone: '#FF9D4A', price: '', change24hPct: 0, high24: '', low24: '',
    volume24: 0, circulatingSupply: 0, change1hPct: 0, change7dPct: 0, sigmaBps: 8, sortOrder: 1000, isActive: true,
    iconSource: 'auto', iconStyle: 'orb', iconGlyph: '', iconUrl: '',
    klineMinutes: 15, klineCount: 120, klinePattern: 'follow', klineVolatilityBps: 250,
  };
  const iconStyleOptions = [['orb', '光球 Orb'], ['ring', '环形 Ring'], ['tile', '方牌 Tile'], ['mono', '单色 Mono']];
  const klinePatternOptions = [['follow', '跟随 24h 涨跌'], ['range', '横盘震荡'], ['pump', '冲高回落'], ['dump', '探底回升'], ['volatile', '宽幅震荡']];
  const klineIntervalOptions = [[1, '1 分钟'], [5, '5 分钟'], [15, '15 分钟'], [30, '30 分钟'], [60, '1 小时'], [240, '4 小时'], [1440, '1 日']];
  const isSelected = (a, b) => String(a) === String(b) ? ' selected' : '';
  const initialPreview = c.iconUrl
    ? `<img src="${esc(c.iconUrl)}" alt="">`
    : '<span class="coin-icon-placeholder">?</span>';
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">${editing ? 'EDIT COIN' : 'NEW COIN'}</p><h2>${editing ? `编辑 ${esc(c.symbol)}` : '新增平台币种'}</h2><p>${editing ? (marketLocked ? '内置币种行情由 Gate.io 实时同步；可在此管理展示名称、图标、排序与上下架状态。' : '修改参数会立即作用于前台行情与交易产品。') : '新币种会自动加入公开行情、现货交易、兑换、合约与借币。'}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="coin-form" class="modal-form" novalidate>
      <div class="modal-body">
        ${marketLocked ? `<div class="coin-live-note">${icon('info', 15)}<span>实时行情已锁定。该币种的价格、24h 涨跌、成交额与 K 线直接读取 Gate.io 公开市场；只有后台新增的平台币才可设置累计交易量及自动 K 线规则。</span></div>` : ''}
        <div class="form-row">
          <div class="field"><label class="field-label" for="coin-symbol">交易对 <small>BASE/USDT，如 PEPE/USDT</small></label><input class="a-input" id="coin-symbol" name="symbol" value="${esc(c.symbol)}" ${editing ? 'disabled' : ''} autocomplete="off" placeholder="PEPE/USDT"></div>
          ${coinFormField('币种名称', 'name', c.name, '展示名称')}
        </div>
        <div class="form-row">
          ${coinFormField('当前价格 (USDT)', 'price', c.price, '必填，大于 0', 'number')}
          ${coinFormField('24h 涨跌 (%)', 'change24hPct', c.change24hPct, '例如 2.5 或 -1.2', 'number')}
        </div>
        <div class="form-row">
          ${coinFormField('24h 最高价', 'high24', c.high24, '留空则使用当前价', 'number')}
          ${coinFormField('24h 最低价', 'low24', c.low24, '留空则使用当前价', 'number')}
        </div>
        <div class="form-row">
          ${coinFormField('24h 成交量', 'volume24', c.volume24, '基础币数量', 'number')}
          ${coinFormField('流通量', 'circulatingSupply', c.circulatingSupply, '用于市值计算', 'number')}
        </div>
        <div class="form-row">
          ${coinFormField('1h 涨跌 (%)', 'change1hPct', c.change1hPct, '', 'number')}
          ${coinFormField('7d 涨跌 (%)', 'change7dPct', c.change7dPct, '', 'number')}
        </div>
        <div class="form-row">
          ${coinFormField('波动率 (bp)', 'sigmaBps', c.sigmaBps, '0–200', 'number')}
          ${coinFormField('排序', 'sortOrder', c.sortOrder, '越小越靠前', 'number')}
          ${coinFormField('品牌色', 'tone', c.tone, '#RRGGBB')}
        </div>
        <div class="coin-config-block">
          <div class="coin-config-title"><strong>币种图标</strong><span>可自动生成矢量图标，也可上传 PNG、JPEG 或 WebP 图片（不超过 300KB）。</span></div>
          <div class="form-row">
            <div class="field"><label class="field-label" for="coin-iconSource">图标来源</label><select class="a-input" id="coin-iconSource" name="iconSource"><option value="auto"${isSelected(c.iconSource, 'auto')}>自动生成</option><option value="upload"${isSelected(c.iconSource, 'upload')}>上传图片</option></select></div>
            <div class="field"><label class="field-label">图标预览</label><div class="coin-icon-upload-preview"><span class="coin-icon-upload-image" data-coin-icon-preview>${initialPreview}</span><span data-coin-icon-note>${c.iconUrl ? '当前图标；修改参数后可实时预览。' : '选择样式或上传图片后预览。'}</span></div></div>
          </div>
          <div class="form-row" data-coin-icon-auto>
            <div class="field"><label class="field-label" for="coin-iconStyle">图标样式</label><select class="a-input" id="coin-iconStyle" name="iconStyle">${iconStyleOptions.map(([value, label]) => `<option value="${value}"${isSelected(c.iconStyle, value)}>${label}</option>`).join('')}</select></div>
            <div class="field"><label class="field-label" for="coin-iconGlyph">图标字符 <small>1–4 位字母或数字</small></label><input class="a-input" id="coin-iconGlyph" name="iconGlyph" maxlength="4" value="${esc(c.iconGlyph || '')}" autocomplete="off" placeholder="如 PEPE"></div>
          </div>
          <div class="field" data-coin-icon-upload hidden>
            <label class="field-label" for="coin-icon-file">上传图标 <small>PNG / JPG / WebP，≤300KB</small></label>
            <div class="coin-icon-upload-actions"><input id="coin-icon-file" type="file" accept="image/png,image/jpeg,image/webp"><span data-coin-icon-filename>${c.iconSource === 'upload' && c.iconUrl ? '当前使用已上传图标；选择新文件可替换。' : '未选择图片'}</span></div>
          </div>
        </div>
        <div class="coin-config-block">
          <div class="coin-config-title"><strong>自动 K 线</strong><span>上架或修改时按以下规则重新生成历史蜡烛；之后随公开行情 / 模拟价实时滚动。</span></div>
          <div class="form-row">
            <div class="field"><label class="field-label" for="coin-klineMinutes">K 线周期</label><select class="a-input" id="coin-klineMinutes" name="klineMinutes">${klineIntervalOptions.map(([value, label]) => `<option value="${value}"${isSelected(c.klineMinutes, value)}>${label}</option>`).join('')}</select></div>
            ${coinFormField('K 线根数', 'klineCount', c.klineCount, '12–240 整数', 'number')}
          </div>
          <div class="form-row">
            <div class="field"><label class="field-label" for="coin-klinePattern">走势形态</label><select class="a-input" id="coin-klinePattern" name="klinePattern">${klinePatternOptions.map(([value, label]) => `<option value="${value}"${isSelected(c.klinePattern, value)}>${label}</option>`).join('')}</select></div>
            ${coinFormField('波动幅度 (bp)', 'klineVolatilityBps', c.klineVolatilityBps, '0–5000', 'number')}
          </div>
        </div>
        <label class="check-row"><input type="checkbox" name="isActive" ${c.isActive ? 'checked' : ''}><span>上架交易（关闭后从前台隐藏，但保留全部历史数据）</span></label>
        <div class="form-error" id="coin-form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="coin-submit">${icon(editing ? 'check' : 'plus', 15)}${editing ? '保存修改' : '创建并上架'}</button></div>
    </form>`, { label: editing ? '编辑平台币种' : '新增平台币种' });
  const form = overlay.querySelector('#coin-form');
  const errorBox = overlay.querySelector('#coin-form-error');
  const submit = overlay.querySelector('#coin-submit');
  const preview = form.querySelector('[data-coin-icon-preview]');
  const previewNote = form.querySelector('[data-coin-icon-note]');
  const autoBox = form.querySelector('[data-coin-icon-auto]');
  const uploadBox = form.querySelector('[data-coin-icon-upload]');
  const fileInput = form.querySelector('#coin-icon-file');
  const fileName = form.querySelector('[data-coin-icon-filename]');
  const sourceField = form.elements.iconSource;
  let uploadedIconData = '';
  let previewVersion = 0;
  let previewTimer = null;

  if (marketLocked) {
    for (const name of ['price', 'change24hPct', 'high24', 'low24', 'volume24', 'circulatingSupply',
      'change1hPct', 'change7dPct', 'sigmaBps', 'klineMinutes', 'klineCount', 'klinePattern', 'klineVolatilityBps']) {
      const field = form.elements[name];
      if (!field) continue;
      field.disabled = true;
      field.setAttribute('aria-disabled', 'true');
      field.closest('.field')?.classList.add('is-market-locked');
    }
  }

  const setPreview = (src, note) => {
    preview.innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<span class="coin-icon-placeholder">?</span>';
    if (note) previewNote.textContent = note;
  };
  const autoPreview = async () => {
    if (sourceField.value !== 'auto') return;
    const version = ++previewVersion;
    const baseAsset = String(form.elements.symbol.value || '').split('/')[0].trim().toUpperCase() || 'COIN';
    try {
      const result = await api('/api/admin/coins/icon-preview', { method: 'POST', body: {
        iconSource: 'auto', baseAsset, tone: form.elements.tone.value,
        iconStyle: form.elements.iconStyle.value, iconGlyph: form.elements.iconGlyph.value,
      } });
      if (version !== previewVersion || sourceField.value !== 'auto') return;
      setPreview(result.iconData, '自动生成的 SVG 图标，保存后即时生效。');
    } catch (error) {
      if (version === previewVersion) previewNote.textContent = error.message;
    }
  };
  const scheduleAutoPreview = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(autoPreview, 180);
  };
  const syncIconMode = () => {
    const auto = sourceField.value === 'auto';
    autoBox.hidden = !auto;
    uploadBox.hidden = auto;
    if (auto) {
      autoPreview();
    } else if (uploadedIconData) {
      setPreview(uploadedIconData, '已选择上传图片，保存后生效。');
    } else if (editing && c.iconSource === 'upload' && c.iconUrl) {
      setPreview(c.iconUrl, '当前使用已上传图标；选择新文件可替换。');
    } else {
      setPreview('', editing ? '选择一张 PNG、JPG 或 WebP 图片（≤300KB）。' : '请选择 PNG、JPG 或 WebP 图片（≤300KB）。');
    }
  };
  sourceField.addEventListener('change', syncIconMode);
  form.elements.tone.addEventListener('input', scheduleAutoPreview);
  form.elements.iconGlyph.addEventListener('input', scheduleAutoPreview);
  form.elements.iconStyle.addEventListener('change', scheduleAutoPreview);
  form.elements.symbol.addEventListener('input', scheduleAutoPreview);
  fileInput.addEventListener('change', () => {
    errorBox.hidden = true;
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      errorBox.textContent = '图标仅支持 PNG、JPEG 或 WebP 图片'; errorBox.hidden = false; fileInput.value = ''; return;
    }
    if (file.size > 300 * 1024) {
      errorBox.textContent = '图标图片过大，请控制在 300KB 以内'; errorBox.hidden = false; fileInput.value = ''; return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      uploadedIconData = String(reader.result || '');
      fileName.textContent = file.name;
      setPreview(uploadedIconData, `${file.name} · ${(file.size / 1024).toFixed(1)} KB，保存后生效。`);
    };
    reader.readAsDataURL(file);
  });
  syncIconMode();
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); errorBox.hidden = true;
    const raw = Object.fromEntries(new FormData(form).entries());
    const body = {
      symbol: String(raw.symbol || '').trim().toUpperCase(), name: String(raw.name || '').trim(),
      price: raw.price, change24hPct: raw.change24hPct, high24: raw.high24, low24: raw.low24,
      volume24: raw.volume24, circulatingSupply: raw.circulatingSupply,
      change1hPct: raw.change1hPct, change7dPct: raw.change7dPct, sigmaBps: raw.sigmaBps,
      sortOrder: raw.sortOrder, tone: raw.tone, isActive: form.elements.isActive.checked,
      iconSource: raw.iconSource, iconStyle: raw.iconStyle, iconGlyph: raw.iconGlyph,
      klineMinutes: raw.klineMinutes, klineCount: raw.klineCount,
      klinePattern: raw.klinePattern, klineVolatilityBps: raw.klineVolatilityBps,
    };
    if (raw.iconSource === 'upload' && uploadedIconData) body.iconData = uploadedIconData;
    setBusy(submit, true, '保存中…');
    try {
      if (editing) await api(`/api/admin/coins/${encodeURIComponent(c.baseAsset)}`, { method: 'PATCH', body });
      else await api('/api/admin/coins', { method: 'POST', body });
      closeTopOverlay();
      toast(editing ? `${c.symbol} 已更新` : `${body.symbol} 已上架`);
      await loadPage('coins');
    } catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; setBusy(submit, false); }
  });
}

function renderLockups(view, data) {
  const products = data.items || [];
  const canWrite = can('lockups:write');
  const rows = products.map((product) => `<tr data-admin-lockup="${product.id}" data-active="${product.isActive ? '1' : '0'}">
    <td><div class="fin-ref"><strong>${esc(product.name)}</strong><small>#${product.id} · ${esc(product.asset)}</small></div></td>
    <td class="num align-right"><span class="outcome-badge is-ok">${formatNumber(product.dailyRatePct, 3)}%</span></td>
    <td>${product.durationDays} 天</td>
    <td class="num align-right">${esc(formatNumber(product.minAmount, 2))} – ${esc(formatNumber(product.maxAmount, 2))}</td>
    <td>${product.redeemable ? '可提前赎回' : '到期赎回'}${product.redeemable ? ` · 违约金 ${formatNumber(product.penaltyPct, 2)}%` : ''}</td>
    <td><span class="badge ${product.isActive ? 'badge-green' : 'badge-gray'}">${product.isActive ? '上架中' : '已下架'}</span></td>
    <td class="align-right">${canWrite ? `<div class="fin-actions"><button class="btn btn-sm btn-ghost" type="button" data-action="lockup-edit" data-lockup="${product.id}">编辑</button><button class="btn btn-sm" type="button" data-action="lockup-delete" data-lockup="${product.id}">删除</button></div>` : '<span class="fin-readonly">只读</span>'}</td>
  </tr>`).join('');
  view.innerHTML = `
    <div class="page-head finance-head">
      <div><p class="eyebrow">LOCK & EARN / PRODUCT CATALOG</p><h1>锁仓产品</h1><p>管理锁仓挖矿的期限、日利率、起投与上限。新增或修改后，前台锁仓页面立即更新。</p></div>
      <div class="page-head-actions"><span class="badge badge-green">${formatNumber((products || []).filter((item) => item.isActive).length, 0)} 个上架中</span><span class="badge badge-gray">共 ${formatNumber(products.length, 0)} 个产品</span>${canWrite ? `<button class="btn btn-primary btn-sm" type="button" data-action="lockup-create">${icon('plus', 14)}新增产品</button>` : ''}</div>
    </div>
    <section class="a-panel finance-panel">
      ${panelHead('FIXED-TERM PRODUCTS', '锁仓产品列表', '有历史订单的产品删除时会保留订单并自动下架；无订单产品会直接删除。', `<span class="badge badge-gray">USDT 计息</span>`)}
      ${products.length ? `<div class="table-scroll"><table class="a-table finance-table lockup-admin-table"><thead><tr><th>产品 / 编号</th><th class="align-right">日利率</th><th>期限</th><th class="align-right">起投 – 单笔上限</th><th>赎回规则</th><th>状态</th><th class="align-right">操作</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state"><h3>暂无锁仓产品</h3><p>点击新增产品创建第一个锁仓期限。</p></div>`}
    </section>`;
  view.querySelector('[data-action="lockup-create"]')?.addEventListener('click', () => openLockupModal());
  view.querySelectorAll('[data-action="lockup-edit"]').forEach((button) => button.addEventListener('click', () => {
    openLockupModal(products.find((product) => String(product.id) === button.dataset.lockup));
  }));
  view.querySelectorAll('[data-action="lockup-delete"]').forEach((button) => button.addEventListener('click', () => {
    const product = products.find((item) => String(item.id) === button.dataset.lockup);
    if (product) openProductDeleteModal('lockup', product);
  }));
}

function lockupField(label, name, value, hint = '', type = 'number') {
  return `<div class="field"><label class="field-label" for="lockup-${name}">${label}${hint ? ` <small>${hint}</small>` : ''}</label><input class="a-input" id="lockup-${name}" name="${name}" type="${type}" value="${esc(value ?? '')}" ${type === 'number' ? 'step="any" inputmode="decimal"' : 'autocomplete="off"'}></div>`;
}

function openLockupModal(product = null) {
  const editing = Boolean(product);
  const p = product || { name: '', durationDays: 30, dailyRatePct: 1, minAmount: 100, maxAmount: 10000, redeemable: true, penaltyPct: 2, sortOrder: 1000, isActive: true };
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">${editing ? 'EDIT LOCK-UP PRODUCT' : 'NEW LOCK-UP PRODUCT'}</p><h2>${editing ? `编辑 #${p.id}` : '新增锁仓产品'}</h2><p>${editing ? '修改后立即生效，已成交订单继续按原规则结算。' : '产品创建后会立即显示在前台锁仓页面。'}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <form id="lockup-form" class="modal-form" novalidate>
      <div class="modal-body">
        <div class="field"><label class="field-label" for="lockup-name">产品名称 <small>可选，留空自动生成</small></label><input class="a-input" id="lockup-name" name="name" value="${esc(p.name || '')}" maxlength="80" autocomplete="off" placeholder="例如：稳健练习 · 30 天"></div>
        <div class="form-row">
          ${lockupField('锁仓期限 (天)', 'durationDays', p.durationDays, '1–3650 整数')}
          ${lockupField('日利率 (%)', 'dailyRatePct', p.dailyRatePct, '如 1 表示每日 1%')}
        </div>
        <div class="form-row">
          ${lockupField('起投金额 (USDT)', 'minAmount', p.minAmount)}
          ${lockupField('单笔上限 (USDT)', 'maxAmount', p.maxAmount)}
        </div>
        <div class="form-row">
          ${lockupField('提前赎回违约金 (%)', 'penaltyPct', p.penaltyPct, '仅对可提前赎回产品生效')}
          ${lockupField('排序', 'sortOrder', p.sortOrder, '越小越靠前')}
        </div>
        <div class="form-row">
          <label class="check-row"><input type="checkbox" name="redeemable" ${p.redeemable ? 'checked' : ''}><span>支持提前赎回</span></label>
          <label class="check-row"><input type="checkbox" name="isActive" ${p.isActive ? 'checked' : ''}><span>上架该产品</span></label>
        </div>
        <div class="form-error" id="lockup-form-error" role="alert" hidden></div>
      </div>
      <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="submit" id="lockup-submit">${icon(editing ? 'check' : 'plus', 15)}${editing ? '保存修改' : '创建并上架'}</button></div>
    </form>`, { label: editing ? '编辑锁仓产品' : '新增锁仓产品' });
  const form = overlay.querySelector('#lockup-form');
  const errorBox = overlay.querySelector('#lockup-form-error');
  const submit = overlay.querySelector('#lockup-submit');
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); errorBox.hidden = true;
    const raw = Object.fromEntries(new FormData(form).entries());
    const body = {
      name: String(raw.name || '').trim(), durationDays: Number(raw.durationDays), dailyRatePct: raw.dailyRatePct,
      minAmount: raw.minAmount, maxAmount: raw.maxAmount, redeemable: form.elements.redeemable.checked,
      penaltyPct: raw.penaltyPct, sortOrder: raw.sortOrder, isActive: form.elements.isActive.checked,
    };
    setBusy(submit, true, '保存中…');
    try {
      if (editing) await api(`/api/admin/lockups/${p.id}`, { method: 'PATCH', body });
      else await api('/api/admin/lockups', { method: 'POST', body });
      closeTopOverlay();
      toast(editing ? '锁仓产品已更新' : '锁仓产品已创建');
      await loadPage('lockups');
    } catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; setBusy(submit, false); }
  });
}

function openProductDeleteModal(kind, item) {
  const isCoin = kind === 'coin';
  const title = isCoin ? `下架 ${item.symbol}` : `删除锁仓产品「${item.name}」`;
  const message = isCoin ? '下架后该币种将从行情与交易产品中隐藏，历史订单和行情记录会保留。' : '有历史订单时仅下架保留订单；没有历史订单时会直接删除。';
  const endpoint = isCoin ? `/api/admin/coins/${encodeURIComponent(item.baseAsset)}` : `/api/admin/lockups/${item.id}`;
  const overlay = addOverlay(`
    <div class="modal-head"><div><p class="eyebrow">CONFIRM ACTION</p><h2>${esc(title)}</h2><p>${esc(message)}</p></div><button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭弹窗">${icon('x', 18)}</button></div>
    <div class="modal-body"><div class="form-error" id="product-delete-error" role="alert" hidden></div></div>
    <div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-overlay">取消</button><button class="btn btn-primary" type="button" id="product-delete-submit">确认继续</button></div>`, { label: title });
  const submit = overlay.querySelector('#product-delete-submit');
  const errorBox = overlay.querySelector('#product-delete-error');
  submit.addEventListener('click', async () => {
    setBusy(submit, true, '处理中…');
    try {
      await api(endpoint, { method: 'DELETE' });
      closeAllOverlays();
      toast(isCoin ? `${item.symbol} 已下架` : '锁仓产品已删除或下架');
      await loadPage(isCoin ? 'coins' : 'lockups');
    } catch (error) { errorBox.hidden = false; errorBox.textContent = error.message; setBusy(submit, false); }
  });
}

/* ---------- Support workbench ---------- */

const SUPPORT_ADMIN_STATUS = { bot: '智能客服', waiting: '等待接入', assigned: '处理中', closed: '已结束' };
const SUPPORT_ADMIN_PRIORITY = { low: '低', normal: '普通', high: '高', urgent: '紧急' };
const SUPPORT_ADMIN_SENDER = { user: '用户', bot: '智能客服', agent: '人工客服', system: '系统' };
const SUPPORT_ADMIN_TABS = [
  ['all', '全部会话'],
  ['open', '待处理'],
  ['waiting', '等待接入'],
  ['assigned', '处理中'],
  ['priority', '高优先'],
  ['bot', '智能客服'],
  ['closed', '已结束'],
];

function supportStatusBadge(status) {
  const tone = { bot: 'blue', waiting: 'yellow', assigned: 'green', closed: 'gray' }[status] || 'gray';
  return `<span class="badge badge-${tone}">${esc(SUPPORT_ADMIN_STATUS[status] || status)}</span>`;
}

function supportPriorityBadge(priority) {
  const tone = { low: 'gray', normal: 'gray', high: 'yellow', urgent: 'red' }[priority] || 'gray';
  return `<span class="badge badge-${tone}">${esc(SUPPORT_ADMIN_PRIORITY[priority] || priority || '普通')}</span>`;
}

function supportClip(value, max = 96) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function renderSupportWorkbench(view, data) {
  const stats = data.stats || {};
  const items = data.items || [];
  const canRead = can('support:read');
  if (!canRead) return;
  const query = state.supportQuery;
  const rows = items.map((row) => {
    const title = row.displayName || row.username || `用户 #${row.userId}`;
    return `<tr data-support-row="${row.id}">
      <td>
        <div class="support-user-cell">
          <span class="avatar ${avatarClass(row.username)}">${esc(initials(title))}</span>
          <div><strong>${esc(title)}</strong><small>@${esc(row.username)} · #${row.id}</small></div>
        </div>
      </td>
      <td><div class="support-subject-cell"><strong>${esc(row.subject)}</strong><small>${esc(row.topicLabel)} · ${esc(dateTime(row.createdAt))}</small></div></td>
      <td><div class="support-state-cell">${supportStatusBadge(row.status)}${Number(row.unreadAdmin) > 0 ? `<span class="support-unread-pill">${formatNumber(row.unreadAdmin, 0)} 条未读</span>` : ''}</div></td>
      <td>${supportPriorityBadge(row.priority)}</td>
      <td><p class="support-last-message">${esc(supportClip(row.lastMessage, 110) || '暂无消息')}</p><small class="support-cell-note">${esc(SUPPORT_ADMIN_SENDER[row.lastSender] || row.lastSender || '')}${row.lastMessageAt ? ` · ${esc(dateTime(row.lastMessageAt))}` : ''}</small></td>
      <td class="align-right"><button class="btn btn-sm ${Number(row.unreadAdmin) > 0 ? 'btn-primary' : ''}" type="button" data-support-open="${row.id}">${icon('chat', 14)}${can('support:write') ? '处理' : '查看'}</button></td>
    </tr>`;
  }).join('');

  const tabs = SUPPORT_ADMIN_TABS.map(([key, label]) => {
    const count = key === 'all' ? stats.all : stats[key];
    return `<button class="support-filter${query.status === key ? ' is-active' : ''}" type="button" data-support-status="${key}" role="tab" aria-selected="${query.status === key}">${esc(label)}<span>${formatNumber(count || 0, 0)}</span></button>`;
  }).join('');
  const page = Number(data.page) || 1;
  const totalPages = Number(data.totalPages) || 1;
  const kpis = [
    ['全部会话', stats.all || 0, 'headset', `智能客服 ${formatNumber(stats.bot || 0, 0)} · 已结束 ${formatNumber(stats.closed || 0, 0)}`],
    ['等待人工接入', stats.waiting || 0, 'clock', '用户正在等待人工客服回复'],
    ['人工处理中', stats.assigned || 0, 'chat', '客服专员已接入的会话'],
    ['未读会话', stats.unreadOpen || 0, 'alert', '包含等待接入与处理中的工单'],
    ['高优先级', stats.priority || 0, 'shield', 'priority 为 high / urgent 的待处理工单'],
  ].map(([label, value, ic, foot]) => `<article class="kpi-card support-kpi"><div class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-icon">${icon(ic, 16)}</span></div><p class="kpi-value">${formatNumber(value, 0)} <small>会话</small></p><div class="kpi-foot">${esc(foot)}</div></article>`).join('');

  view.innerHTML = `
    <div class="page-head finance-head support-workbench-head">
      <div><p class="eyebrow">CUSTOMER CARE / WORKBENCH</p><h1>客服工作台</h1><p>集中处理用户咨询与人工工单。智能客服 7×24 小时在线，转人工后由运营或超级管理员在这里回复。</p></div>
      <div class="page-head-actions"><span class="badge badge-green">${icon('headset', 13)} 客服队列在线</span><a class="btn btn-sm btn-primary" href="/support-console.html" target="_blank" rel="noopener">${icon('external', 14)}独立客服工作台</a><button class="btn btn-sm" type="button" data-action="refresh-support">${icon('refresh', 14)}刷新数据</button></div>
    </div>
    <section class="kpi-grid support-kpis" aria-label="客服指标">${kpis}</section>
    <section class="a-panel finance-panel support-panel">
      ${panelHead('CONVERSATIONS', '用户咨询队列', `共 ${formatNumber(data.total || 0, 0)} 个匹配会话 · 等待接入与未读工单优先`, `<span class="badge ${stats.waiting ? 'badge-yellow' : 'badge-gray'}">${formatNumber(stats.waiting || 0, 0)} 个等待接入</span>`)}
      <div class="support-toolbar">
        <div class="support-filters" role="tablist" aria-label="按状态筛选客服会话">${tabs}</div>
        <form class="support-search-form" id="support-search-form" role="search">
          <label class="sr-only" for="support-search-input">搜索客服会话</label>
          ${icon('search', 15)}<input class="a-input" id="support-search-input" name="search" value="${esc(data.search || '')}" placeholder="搜索用户、主题或话题" maxlength="80" autocomplete="off">
          <button class="btn btn-sm btn-primary" type="submit">搜索</button>
          ${data.search || query.status !== 'all' ? '<button class="btn btn-sm" type="button" data-support-reset>重置</button>' : ''}
        </form>
      </div>
      ${items.length ? `<div class="table-scroll"><table class="a-table finance-table support-table">
        <thead><tr><th>用户 / 会话</th><th>主题</th><th>状态</th><th>优先级</th><th>最近消息</th><th class="align-right">操作</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>` : `<div class="empty-state support-empty"><span class="empty-icon">${icon('chat', 22)}</span><h3>暂无匹配的客服会话</h3><p>${data.search || query.status !== 'all' ? '换一个关键词或状态筛选试试。' : '用户在前台「在线客服」发起咨询后，会出现在这里。'}</p></div>`}
      <div class="support-pager">
        <span>${icon('info', 13)} 开放中的工单会优先排在列表上方；打开会话后未读数会自动清零。</span>
        <div class="support-pager-buttons">
          <button class="btn btn-sm" type="button" data-support-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>${icon('chevronLeft', 14)}上一页</button>
          <span>第 ${formatNumber(page, 0)} / ${formatNumber(totalPages, 0)} 页</span>
          <button class="btn btn-sm" type="button" data-support-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>下一页${icon('chevronRight', 14)}</button>
        </div>
      </div>
    </section>`;

  view.querySelector('[data-action="refresh-support"]')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setBusy(btn, true, '刷新中…');
    await loadPage('support');
    if (state.route === 'support') toast('客服队列已刷新');
  });
  view.querySelectorAll('[data-support-status]').forEach((button) => button.addEventListener('click', () => {
    state.supportQuery.status = button.dataset.supportStatus;
    state.supportQuery.page = 1;
    loadPage('support');
  }));
  view.querySelectorAll('[data-support-page]').forEach((button) => button.addEventListener('click', () => {
    state.supportQuery.page = Number(button.dataset.supportPage);
    loadPage('support');
  }));
  view.querySelector('#support-search-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    state.supportQuery.search = String(view.querySelector('#support-search-input')?.value || '').trim();
    state.supportQuery.page = 1;
    loadPage('support');
  });
  view.querySelector('[data-support-reset]')?.addEventListener('click', () => {
    state.supportQuery = { status: 'all', search: '', page: 1 };
    loadPage('support');
  });
  view.querySelectorAll('[data-support-open]').forEach((button) => button.addEventListener('click', () => openSupportConversation(Number(button.dataset.supportOpen))));
}

function supportThreadMessage(message) {
  const sender = message.sender || 'system';
  const senderLabel = SUPPORT_ADMIN_SENDER[sender] || sender;
  const who = sender === 'agent' && message.adminName ? `${senderLabel} · ${message.adminName}` : senderLabel;
  const avatar = sender === 'bot' ? icon('robot', 15) : sender === 'agent' ? icon('headset', 15) : sender === 'system' ? icon('info', 15) : esc(initials('用户'));
  return `<div class="support-chat-msg is-${esc(sender)}">
    <span class="support-chat-avatar" aria-hidden="true">${avatar}</span>
    <div class="support-chat-content">
      <div class="support-chat-meta"><strong>${esc(who)}</strong><time>${esc(dateTime(message.createdAt))}</time></div>
      <div class="support-chat-bubble">${esc(message.body).replace(/\n/g, '<br>')}</div>
    </div>
  </div>`;
}

function paintSupportDrawer(overlay, data) {
  const panel = overlay.querySelector('.drawer') || overlay;
  const convo = data.conversation;
  const messages = data.messages || [];
  const writable = can('support:write');
  const closed = convo.status === 'closed';
  const active = !closed;
  const priorityOptions = Object.entries(SUPPORT_ADMIN_PRIORITY).map(([value, label]) => `<option value="${value}" ${convo.priority === value ? 'selected' : ''}>${esc(label)}</option>`).join('');
  const rating = convo.rating ? `<div class="support-rating-note">${icon('checkCircle', 15)}<div><strong>用户评价 ${formatNumber(convo.rating, 0)} / 5</strong>${convo.ratingComment ? `<p>${esc(convo.ratingComment)}</p>` : ''}</div></div>` : '';
  const replyBox = active && writable ? `<form class="support-reply-form" id="support-reply-form">
      <div class="form-error" id="support-reply-error" role="alert" hidden></div>
      <label for="support-reply-input">回复用户</label>
      <textarea id="support-reply-input" name="body" rows="3" maxlength="2000" placeholder="输入回复内容（最多 2000 字）…" required></textarea>
      <div class="support-reply-bar"><span><b id="support-reply-count">0</b> / 2000</span><div class="support-reply-actions">${writable ? `<button class="btn btn-sm" type="button" data-support-admin-close>${icon('checkCircle', 14)}结束会话</button>` : ''}<button class="btn btn-primary" type="submit" id="support-reply-submit">${icon('send', 15)}发送回复</button></div></div>
    </form>` : `<div class="support-closed-note">${icon('info', 15)}${closed ? '该会话已结束。如用户继续追问，可重新打开会话。' : '当前角色只有查看权限，不能回复或修改工单。'}</div>`;
  panel.innerHTML = `
    <div class="drawer-top support-drawer-top">
      <div class="drawer-title"><p class="eyebrow">SUPPORT CONVERSATION / #${esc(convo.id)}</p><h2>${esc(convo.subject)}</h2><p>${esc(convo.displayName || convo.username)} · @${esc(convo.username)} · 创建于 ${esc(dateTime(convo.createdAt))}</p></div>
      <button class="icon-btn modal-close" type="button" data-action="close-overlay" aria-label="关闭客服会话">${icon('x', 19)}</button>
    </div>
    <div class="drawer-body support-conversation-body">
      <div class="support-detail-strip">
        <div>${supportStatusBadge(convo.status)} ${supportPriorityBadge(convo.priority)} ${Number(convo.rating) ? `<span class="badge badge-green">${formatNumber(convo.rating, 0)} 星好评</span>` : ''}</div>
        <label class="support-priority-control">优先级
          <select class="a-input" id="support-priority-select" aria-label="设置会话优先级" ${!writable || closed ? 'disabled' : ''}>${priorityOptions}</select>
        </label>
      </div>
      <div class="support-detail-meta"><span>${icon('user', 13)} @${esc(convo.username)}</span><span>${icon('headset', 13)} ${esc(convo.assignedName ? `负责专员 ${convo.assignedName}` : '尚未接入')}</span><span>${icon('file', 13)} ${esc(convo.topicLabel)} · ${formatNumber(convo.messageCount || messages.length, 0)} 条消息</span></div>
      <div class="support-admin-thread" id="support-admin-thread" tabindex="-1">${messages.map(supportThreadMessage).join('') || '<div class="support-empty-thread">暂无消息</div>'}</div>
      ${rating}
      ${replyBox}
      ${writable && closed ? `<div class="support-reopen-row"><button class="btn" type="button" data-support-admin-reopen>${icon('rotate', 14)}重新打开会话</button></div>` : ''}
    </div>`;
  const thread = panel.querySelector('#support-admin-thread');
  if (thread) thread.scrollTop = thread.scrollHeight;
  const id = convo.id;
  const errorBox = panel.querySelector('#support-reply-error');
  const replyInput = panel.querySelector('#support-reply-input');
  const replyCount = panel.querySelector('#support-reply-count');
  replyInput?.addEventListener('input', () => { replyCount.textContent = String(replyInput.value.length); });
  panel.querySelector('#support-reply-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = String(replyInput?.value || '').trim();
    if (!body) return;
    const submit = panel.querySelector('#support-reply-submit');
    setBusy(submit, true, '发送中…');
    if (errorBox) errorBox.hidden = true;
    try {
      const updated = await api(`/api/admin/support/conversations/${id}/reply`, { method: 'POST', body: { body } });
      toast('回复已发送给用户');
      paintSupportDrawer(overlay, updated);
      await loadPage('support');
    } catch (error) {
      if (errorBox) { errorBox.hidden = false; errorBox.textContent = error.message; }
      setBusy(submit, false);
    }
  });
  panel.querySelector('[data-support-admin-close]')?.addEventListener('click', async (event) => {
    if (!window.confirm('确认将会话标记为已解决？用户会收到结束提示，之后仍可重新打开。')) return;
    const btn = event.currentTarget;
    setBusy(btn, true, '处理中…');
    try {
      const updated = await api(`/api/admin/support/conversations/${id}/close`, { method: 'POST', body: {} });
      toast('会话已结束');
      paintSupportDrawer(overlay, updated);
      await loadPage('support');
    } catch (error) { toast(error.message, 'error'); setBusy(btn, false); }
  });
  panel.querySelector('[data-support-admin-reopen]')?.addEventListener('click', async (event) => {
    const btn = event.currentTarget;
    setBusy(btn, true, '处理中…');
    try {
      const updated = await api(`/api/admin/support/conversations/${id}/reopen`, { method: 'POST', body: {} });
      toast('会话已重新打开');
      paintSupportDrawer(overlay, updated);
      await loadPage('support');
    } catch (error) { toast(error.message, 'error'); setBusy(btn, false); }
  });
  panel.querySelector('#support-priority-select')?.addEventListener('change', async (event) => {
    const select = event.currentTarget;
    select.disabled = true;
    try {
      const updated = await api(`/api/admin/support/conversations/${id}/priority`, { method: 'PATCH', body: { priority: select.value } });
      toast('会话优先级已更新');
      paintSupportDrawer(overlay, updated);
      await loadPage('support');
    } catch (error) { toast(error.message, 'error'); select.disabled = false; }
  });
}

async function openSupportConversation(id) {
  const overlay = addOverlay(`<div class="loading-block"><span class="loading-dots"><i></i><i></i><i></i></span>正在读取客服会话</div>`, { drawer: true, label: '客服会话' });
  try {
    const data = await api(`/api/admin/support/conversations/${id}`);
    paintSupportDrawer(overlay, data);
    await loadPage('support');
  } catch (error) {
    closeOverlay(overlay);
    toast(error.message, 'error');
  }
}

/* ---------- Platform announcements ---------- */

const ANNOUNCEMENT_KINDS = [
  ['latest', '最新公告'],
  ['product', '产品更新'],
  ['rules', '规则说明'],
  ['risk', '风险提示'],
  ['maintenance', '维护通知'],
];

function renderAnnouncementsAdmin(view, data) {
  const items = data.items || [];
  const query = state.announcementsQuery;
  const stats = data.stats || {};
  const canWrite = can('announcements:write');
  const tabs = [['all', '全部公告'], ['published', '已发布'], ['draft', '草稿']].map(([key, label]) =>
    `<button class="support-filter${query.status === key ? ' is-active' : ''}" type="button" data-announcement-status="${key}">${label}<span>${formatNumber(key === 'all' ? (data.total || 0) : (stats[key] || 0), 0)}</span></button>`).join('');
  const rows = items.map((item) => {
    const kind = ANNOUNCEMENT_KINDS.find(([key]) => key === item.category)?.[1] || item.categoryLabel || item.category;
    return `<tr data-announcement-row="${item.id}">
      <td><div class="ann-admin-title"><strong>${item.pinned ? `${icon('file', 13)} ` : ''}${esc(item.title)}</strong><small>${esc(item.summary || '未填写摘要')}</small></div></td>
      <td>${esc(kind)}</td>
      <td><span class="badge ${item.status === 'published' ? 'badge-green' : 'badge-gray'}">${item.status === 'published' ? '已发布' : '草稿'}</span></td>
      <td>${esc(dateTime(item.publishedAt))}</td>
      <td>${formatNumber(item.viewCount || 0, 0)}</td>
      <td class="align-right"><div class="row-actions">${canWrite ? `<button class="link-arrow" type="button" data-announcement-edit="${item.id}">${icon('file', 13)}编辑</button><button class="link-arrow" type="button" data-announcement-delete="${item.id}" data-announcement-name="${esc(item.title)}" style="color:#f35b69">${icon('x', 13)}删除</button>` : '<span class="cell-note">只读</span>'}</div></td>
    </tr>`;
  }).join('');
  const page = Number(data.page) || 1;
  const totalPages = Number(data.totalPages) || 1;
  view.innerHTML = `
    <div class="page-head finance-head support-workbench-head">
      <div><p class="eyebrow">CONTENT / PLATFORM ANNOUNCEMENTS</p><h1>平台公告</h1><p>发布最新动态、产品更新、规则说明、风险提示与维护通知。已发布公告会即时展示在前台「公告」页面。</p></div>
      <div class="page-head-actions">${canWrite ? `<button class="btn btn-sm btn-primary" type="button" data-announcement-create>${icon('plus', 14)}新建公告</button>` : ''}<button class="btn btn-sm" type="button" data-action="refresh-announcements">${icon('refresh', 14)}刷新</button></div>
    </div>
    <section class="a-panel finance-panel ann-admin-panel">
      ${panelHead('ANNOUNCEMENTS', '公告管理', `共 ${formatNumber(data.total || 0, 0)} 条公告 · 置顶优先，其次按发布时间显示`, `<span class="badge badge-gray">${formatNumber(stats.published || 0, 0)} 已发布 · ${formatNumber(stats.draft || 0, 0)} 草稿</span>`)}
      <div class="support-toolbar">
        <div class="support-filters" role="tablist" aria-label="按状态筛选公告">${tabs}</div>
        <form class="support-search-form" id="announcements-search-form" role="search">
          <label class="sr-only" for="announcements-search-input">搜索公告</label>
          ${icon('search', 15)}<input class="a-input" id="announcements-search-input" name="search" value="${esc(query.search || '')}" placeholder="搜索标题、摘要或正文" maxlength="80" autocomplete="off">
          <button class="btn btn-sm btn-primary" type="submit">搜索</button>
        </form>
      </div>
      ${items.length ? `<div class="table-scroll"><table class="a-table finance-table ann-admin-table"><thead><tr><th>标题 / 摘要</th><th>分类</th><th>状态</th><th>发布时间</th><th>阅读</th><th class="align-right">操作</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="empty-state support-empty"><span class="empty-icon">${icon('file', 22)}</span><h3>暂无匹配的公告</h3><p>调整搜索条件，或新建第一条平台公告。</p></div>`}
      <div class="support-pager"><span>${icon('info', 13)} 前台仅显示已发布内容；草稿仅后台可见。</span><div class="support-pager-buttons"><button class="btn btn-sm" type="button" data-announcement-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>${icon('chevronLeft', 14)}上一页</button><span>第 ${formatNumber(page, 0)} / ${formatNumber(totalPages, 0)} 页</span><button class="btn btn-sm" type="button" data-announcement-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>下一页${icon('chevronRight', 14)}</button></div></div>
    </section>`;
  view.querySelector('[data-action="refresh-announcements"]')?.addEventListener('click', () => loadPage('announcements'));
  view.querySelectorAll('[data-announcement-status]').forEach((btn) => btn.addEventListener('click', () => { state.announcementsQuery.status = btn.dataset.announcementStatus; state.announcementsQuery.page = 1; loadPage('announcements'); }));
  view.querySelectorAll('[data-announcement-page]').forEach((btn) => btn.addEventListener('click', () => { state.announcementsQuery.page = Number(btn.dataset.announcementPage); loadPage('announcements'); }));
  view.querySelector('#announcements-search-form')?.addEventListener('submit', (event) => { event.preventDefault(); state.announcementsQuery.search = String(event.currentTarget.querySelector('input')?.value || '').trim(); state.announcementsQuery.page = 1; loadPage('announcements'); });
  view.querySelector('[data-announcement-create]')?.addEventListener('click', () => openAnnouncementEditor(null));
  view.querySelectorAll('[data-announcement-edit]').forEach((btn) => btn.addEventListener('click', () => openAnnouncementEditor(items.find((item) => item.id === Number(btn.dataset.announcementEdit)))));
  view.querySelectorAll('[data-announcement-delete]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!window.confirm(`确认删除公告「${btn.dataset.announcementName}」？此操作不可撤销。`)) return;
    btn.disabled = true;
    try { await api(`/api/admin/announcements/${btn.dataset.announcementDelete}`, { method: 'DELETE' }); toast('公告已删除'); await loadPage('announcements'); } catch (error) { toast(error.message, 'error'); btn.disabled = false; }
  }));
}

function openAnnouncementEditor(item = null) {
  const editing = Boolean(item);
  const overlay = addOverlay(`
    <div class="ann-admin-modal">
      <div class="support-drawer-head"><div><p class="eyebrow">${editing ? 'EDIT ANNOUNCEMENT' : 'NEW ANNOUNCEMENT'}</p><h2>${editing ? '编辑公告' : '新建平台公告'}</h2><p class="support-drawer-sub">${editing ? esc(item.title) : '发布后即时出现在前台公告中心'}</p></div><button class="modal-close" type="button" data-action="close-overlay" aria-label="关闭">${icon('x', 18)}</button></div>
      <form id="announcement-editor-form" class="ann-admin-form">
        <label for="ann-edit-title">公告标题</label><input id="ann-edit-title" class="a-input" name="title" maxlength="120" required value="${esc(item?.title || '')}" placeholder="例如：合约交易规则更新说明">
        <div class="ann-admin-form-row">
          <div><label for="ann-edit-category">公告分类</label><select id="ann-edit-category" class="a-input" name="category">${ANNOUNCEMENT_KINDS.map(([key, label]) => `<option value="${key}" ${item?.category === key ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
          <div><label for="ann-edit-status">发布状态</label><select id="ann-edit-status" class="a-input" name="status"><option value="published" ${item?.status !== 'draft' ? 'selected' : ''}>立即发布</option><option value="draft" ${item?.status === 'draft' ? 'selected' : ''}>保存草稿</option></select></div>
        </div>
        <div class="ann-admin-form-row"><div><label for="ann-edit-published">发布时间（可选）</label><input id="ann-edit-published" class="a-input" type="datetime-local" name="publishedAt"></div><label class="ann-admin-check"><input type="checkbox" name="pinned" ${item?.pinned ? 'checked' : ''}> 置顶显示</label></div>
        <label for="ann-edit-summary">摘要</label><input id="ann-edit-summary" class="a-input" name="summary" maxlength="300" value="${esc(item?.summary || '')}" placeholder="一句话概括这条公告">
        <label for="ann-edit-body">正文 <small>支持分段，空行即新段落</small></label><textarea id="ann-edit-body" class="a-input ann-admin-body" name="body" rows="12" maxlength="20000" required placeholder="输入公告正文…">${esc(item?.body || '')}</textarea>
        <div class="ann-admin-form-foot"><span>${icon('info', 13)} 已发布公告及时向前台用户展示；所有改动写入后台审计日志。</span><div><button class="btn btn-sm" type="button" data-action="close-overlay">取消</button><button class="btn btn-sm btn-primary" type="submit">${editing ? '保存修改' : '发布公告'}</button></div></div>
      </form>
    </div>`, { label: '公告编辑器' });
  const form = overlay.querySelector('#announcement-editor-form');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    const payload = { title: fd.get('title'), category: fd.get('category'), status: fd.get('status'), pinned: form.querySelector('[name="pinned"]').checked, summary: fd.get('summary'), body: fd.get('body') };
    if (fd.get('publishedAt')) payload.publishedAt = fd.get('publishedAt');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      await api(editing ? `/api/admin/announcements/${item.id}` : '/api/admin/announcements', { method: editing ? 'PATCH' : 'POST', body: payload });
      closeOverlay(overlay); toast(editing ? '公告已更新' : '公告已发布'); await loadPage('announcements');
    } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
  });
}

/* ---------- Overlay helpers ---------- */

function updateBodyLock() {
  document.body.classList.toggle('is-locked', overlayRoot.children.length > 0);
}

function addOverlay(innerHtml, { drawer = false, label = '对话框' } = {}) {
  const node = document.createElement('div');
  node.className = `overlay${drawer ? ' is-drawer' : ''}`;
  node.dataset.overlay = '';
  if (drawer) {
    node.innerHTML = `<aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(label)}">${innerHtml}</aside>`;
  } else {
    node.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-label="${esc(label)}">${innerHtml}</section>`;
  }
  node.addEventListener('click', (event) => { if (event.target === node) closeOverlay(node); });
  overlayRoot.appendChild(node);
  updateBodyLock();
  requestAnimationFrame(() => {
    const focusable = node.querySelector('input:not([type="hidden"]), textarea, select, button:not([disabled])');
    if (focusable) focusable.focus({ preventScroll: true });
  });
  return node;
}

function closeOverlay(node) {
  if (node?.parentNode === overlayRoot) node.remove();
  updateBodyLock();
  if (!overlayRoot.children.length) document.body.classList.remove('is-locked');
}

function closeTopOverlay() {
  const last = overlayRoot.lastElementChild;
  if (last) closeOverlay(last);
}

function closeAllOverlays() {
  overlayRoot.replaceChildren();
  document.body.classList.remove('is-locked');
}

/* ---------- Global actions ---------- */

document.addEventListener('click', (event) => {
  const closer = event.target.closest('[data-action="close-overlay"]');
  if (closer) {
    const overlay = closer.closest('.overlay');
    closeOverlay(overlay);
    return;
  }
  if (event.target.closest('[data-action="two-factor"]')) { openTwoFactorModal(); return; }
  if (event.target.closest('[data-action="change-password"]')) { openPasswordModal(); return; }
  if (event.target.closest('[data-action="logout"]')) {
    (async () => {
      try { await api('/api/admin/auth/logout', { method: 'POST', body: {}, skipAuthExpiry: true }); } catch { /* session may already be gone */ }
      state.admin = null;
      state.permissions = [];
      state.loginNotice = null;
      closeAllOverlays();
      renderLogin();
      toast('已安全退出管理后台');
    })();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (overlayRoot.children.length) { closeTopOverlay(); return; }
  closeNav();
});

window.addEventListener('hashchange', () => {
  if (state.admin) routeChange();
});

/* ---------- Boot ---------- */

async function init() {
  try {
    const data = await api('/api/admin/auth/me', { skipAuthExpiry: true });
    applySession(data);
    const wanted = (location.hash || '').replace(/^#\/?/, '');
    if (!NAV.some((item) => item.key === wanted)) history.replaceState(null, '', '#/overview');
    renderShell();
    await routeChange();
  } catch (error) {
    state.admin = null;
    state.permissions = [];
    if (error.status && error.status !== 401) state.loginNotice = { message: error.message, tone: 'error' };
    renderLogin();
  }
}

init();
