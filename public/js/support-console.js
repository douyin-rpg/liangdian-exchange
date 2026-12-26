const root = document.getElementById('sc-root');
const toasts = document.getElementById('sc-toasts');
const state = {
  admin: null,
  permissions: [],
  view: 'inbox',
  filter: 'waiting',
  search: '',
  list: [],
  total: 0,
  selectedId: null,
  detail: null,
  quick: [],
  ai: null,
  voice: localStorage.getItem('lumenCareVoice') || 'zh-CN',
  sound: localStorage.getItem('lumenCareSound') !== 'off',
  baseline: null,
  lastUnread: 0,
  timer: null,
  booted: false,
  sync: '',
};

let audioCtx = null;
function unlockAudio() {
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return null;
  if (!audioCtx) audioCtx = new C();
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  return audioCtx;
}
document.addEventListener('pointerdown', () => unlockAudio(), { once: true });
function chime() {
  if (!state.sound) return;
  const ctx = unlockAudio();
  if (!ctx) return;
  const now = ctx.currentTime;
  [880, 1175].forEach((freq, index) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + index * 0.13);
    gain.gain.exponentialRampToValueAtTime(.11, now + index * 0.13 + .025);
    gain.gain.exponentialRampToValueAtTime(.0001, now + index * 0.13 + .28);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(now + index * 0.13); osc.stop(now + index * 0.13 + .32);
  });
}
function speak(text) {
  if (!state.voice || state.voice === 'off' || !('speechSynthesis' in window)) return;
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!clean) return;
  const utter = new SpeechSynthesisUtterance(clean);
  utter.lang = state.voice;
  utter.rate = 1.02;
  utter.pitch = 1;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utter);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}
function clock(ts) {
  if (!ts) return '';
  return new Date(Number(ts)).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}
function dayTime(ts) {
  if (!ts) return '--';
  return new Date(Number(ts)).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(/\//g, '-');
}
const ICON = {
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4H4l-2.5 2.5V11.5a8.4 8.4 0 0 1 8.4-8.4h2.7A8.4 8.4 0 0 1 21 11.5Z"/><path d="M7.5 10.8h8M7.5 15h5"/>',
  inbox: '<path d="M4 4h16v16H4z"/><path d="M4 13h4l2 3h4l2-3h4"/>',
  book: '<path d="M4 5a3 3 0 0 1 3-2h12v18H7a3 3 0 0 1-3-3Z"/><path d="M8 7h7M8 11h7"/>',
  spark: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  logout: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
  sound: '<path d="M11 5 6 9H3v6h3l5 4Z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>',
  mute: '<path d="M11 5 6 9H3v6h3l5 4Z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  refresh: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="m4 16.5-.7 4.2 4.2-.7L19.5 8 16 4.5Z"/><path d="m13.5 7 3.5 3.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13.5" width="4" height="6" rx="2"/><rect x="17" y="13.5" width="4" height="6" rx="2"/><path d="M20 19.5c0 1.8-1.2 2.9-3 2.9h-3"/>',
};
function icon(name, size = 17) {
  return `<svg class="sc-icon" style="width:${size}px;height:${size}px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ICON.chat}</svg>`;
}
function toast(message, tone = 'success') {
  const node = document.createElement('div');
  node.className = 'sc-toast';
  node.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  if (tone === 'error') node.classList.add('is-error');
  node.textContent = message;
  toasts.appendChild(node);
  setTimeout(() => node.remove(), 3800);
}
async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(path, { method, credentials: 'same-origin', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('无法连接客服服务，请确认服务正在运行'); }
  let payload = null;
  try { payload = await response.json(); } catch { /* no body */ }
  if (!response.ok || !payload?.ok) {
    if (response.status === 401 && state.admin && !path.includes('/auth/login')) {
      state.admin = null; stopPolling(); showLogin('登录已过期，请重新登录。');
    }
    throw new Error(payload?.error?.message || `请求失败（HTTP ${response.status}）`);
  }
  return payload.data;
}
function brand({ small = false } = {}) {
  return `<div class="sc-brand"><img src="/assets/app/icon-192.png" alt="Lumen"><div><strong>LUMEN</strong>${small ? '' : '<small>CUSTOMER CARE</small>'}</div></div>`;
}

/* ---------------- Login ---------------- */
function showLogin(message = '', challenge = null) {
  root.innerHTML = `<main class="sc-login">
    <section class="sc-login-art">
      <div class="sc-brand"><img src="/assets/app/icon-192.png" alt="Lumen"><div><strong>LUMEN</strong><small>CUSTOMER CARE</small></div></div>
      <div class="sc-login-copy"><p class="sc-eyebrow">SUPPORT DESK / HUMAN AT THE CENTER</p><h1>每一次回应，<br><em>都不被错过。</em></h1><p>Lumen 独立客服工作台。实时接收客户消息，用声音、常用话术与 AI 辅助，让每一次对话被认真接住。</p><div class="sc-login-stat"><span><b>7×24</b>智能客服在线</span><span><b>实时</b>来消息提醒</span><span><b>独立</b>客服专用会话</span></div></div>
      <footer class="sc-login-foot">LUMEN CARE · SECURE SUPPORT SESSION</footer>
    </section>
    <section class="sc-login-card-wrap"><div class="sc-login-card"><p class="sc-eyebrow">AGENT ACCESS</p><h2>客服专员登录</h2><p>使用 Lumen 管理后台的客服主管或运营账号登录。登录会话与前台用户会话完全隔离。</p>${message ? `<div class="sc-login-error" role="alert">${esc(message)}</div>` : ''}
    <form id="sc-login-form"><label class="sc-field"><span>管理员账号</span><input class="sc-input" name="username" required autocomplete="username" placeholder="输入管理员用户名"></label><label class="sc-field"><span>登录密码</span><input class="sc-input" name="password" type="password" required autocomplete="current-password" placeholder="输入后台登录密码"></label><button class="sc-btn sc-primary sc-block" type="submit">进入客服工作台 ${icon('back', 16)}</button></form>
    ${challenge ? `<div class="sc-2fa"><p style="font-size:.72rem;margin:0 0 10px;color:#66758c">该账号启用了两步验证，请输入验证器 6 位动态码。</p><label class="sc-field"><span>两步验证码</span><input class="sc-input" id="sc-2fa-code" inputmode="numeric" maxlength="8" autocomplete="one-time-code"></label><button class="sc-btn sc-primary sc-block" id="sc-2fa-submit" type="button">完成验证</button></div>` : ''}
    <p style="margin-top:22px;font-size:.66rem;color:#96a4b8;line-height:1.8">短信验证与第三方 OAuth 暂未接入。账号权限由主管理后台管理员角色控制。</p></div></section></main>`;
  const form = document.getElementById('sc-login-form');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button');
    const fd = new FormData(form);
    button.disabled = true;
    try {
      const data = await api('/api/admin/auth/login', { method: 'POST', body: { username: fd.get('username'), password: fd.get('password') } });
      if (data.requires2fa) { showLogin('', data.challengeToken); return; }
      await bootstrap();
    } catch (error) { button.disabled = false; messageShow(error.message); }
  });
  const confirm2fa = document.getElementById('sc-2fa-submit');
  confirm2fa?.addEventListener('click', async () => {
    confirm2fa.disabled = true;
    try { await api('/api/admin/auth/2fa', { method: 'POST', body: { challengeToken: challenge, code: document.getElementById('sc-2fa-code').value.trim() } }); await bootstrap(); }
    catch (error) { confirm2fa.disabled = false; messageShow(error.message); }
  });
  function messageShow(text) { const box = root.querySelector('.sc-login-error'); if (box) { box.textContent = text; return; } const d = document.createElement('div'); d.className = 'sc-login-error'; d.setAttribute('role', 'alert'); d.textContent = text; form.parentNode.insertBefore(d, form); }
  document.getElementById('sc-login-form')?.querySelector('[name=username]')?.focus();
}

/* ---------------- Shell ---------------- */
function voiceLabel() { return { 'zh-CN': '中文播报', 'en-US': 'English voice', off: '语音关闭' }[state.voice] || '中文播报'; }
function renderShell() {
  root.innerHTML = `<div class="sc-app">
    <aside class="sc-rail">${brand({ small: true })}
      <button class="sc-rail-btn ${state.view === 'inbox' ? 'is-active' : ''}" type="button" data-sc-view="inbox" title="会话收件箱">${icon('inbox', 18)}<span>会话收件箱</span></button>
      <button class="sc-rail-btn ${state.view === 'quick' ? 'is-active' : ''}" type="button" data-sc-view="quick" title="快捷话术库">${icon('book', 18)}<span>话术库</span></button>
      <button class="sc-rail-btn ${state.view === 'ai' ? 'is-active' : ''}" type="button" data-sc-view="ai" title="AI 回复设置">${icon('spark', 18)}<span>AI 回复</span></button>
      <div class="sc-rail-spacer"></div><button class="sc-rail-btn sc-logout" type="button" data-sc-logout>${icon('logout', 18)}<span>退出</span></button>
    </aside>
    <div class="sc-main">
      <header class="sc-topbar"><div class="sc-topbar-title"><i class="sc-live-dot"></i><h1>Lumen Care 客服工作台</h1><span class="sc-topbar-note">自动同步 · <span id="sc-sync-time">--:--:--</span></span></div><div class="sc-topbar-right"><span class="sc-admin-pill"><span>${esc((state.admin.displayName || state.admin.username || 'A')[0].toUpperCase())}</span>${esc(state.admin.displayName || state.admin.username)}</span><button class="sc-btn sc-small" type="button" id="sc-sound-toggle">${icon(state.sound ? 'sound' : 'mute', 14)} ${state.sound ? '提示音 开' : '提示音 关'}</button><label class="sc-voice-box">${icon('sound', 14)}<select id="sc-voice" aria-label="语音播报语言"><option value="zh-CN" ${state.voice === 'zh-CN' ? 'selected' : ''}>中文播报</option><option value="en-US" ${state.voice === 'en-US' ? 'selected' : ''}>English voice</option><option value="off" ${state.voice === 'off' ? 'selected' : ''}>语音关闭</option></select></label><button class="sc-btn sc-small" type="button" id="sc-test-voice" title="试听当前播报语音">试听</button></div></header>
      <div class="sc-content"><section class="sc-page ${state.view === 'inbox' ? 'is-active' : ''}" id="sc-page-inbox"><div id="sc-inbox"></div></section><section class="sc-page ${state.view === 'quick' ? 'is-active' : ''}" id="sc-page-quick"></section><section class="sc-page ${state.view === 'ai' ? 'is-active' : ''}" id="sc-page-ai"></section></div>
    </div></div>`;
  root.querySelectorAll('[data-sc-view]').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.scView)));
  root.querySelector('[data-sc-logout]')?.addEventListener('click', async () => {
    try { await api('/api/admin/auth/logout', { method: 'POST', body: {} }); } catch { /* already gone */ }
    state.admin = null; stopPolling(); showLogin();
  });
  document.getElementById('sc-sound-toggle')?.addEventListener('click', (event) => { state.sound = !state.sound; localStorage.setItem('lumenCareSound', state.sound ? 'on' : 'off'); event.currentTarget.innerHTML = `${icon(state.sound ? 'sound' : 'mute', 14)} ${state.sound ? '提示音 开' : '提示音 关'}`; if (state.sound) chime(); });
  document.getElementById('sc-voice')?.addEventListener('change', (event) => { state.voice = event.target.value; localStorage.setItem('lumenCareVoice', state.voice); });
  document.getElementById('sc-test-voice')?.addEventListener('click', () => { chime(); speak(state.voice === 'en-US' ? 'Lumen customer service. How can I help you today?' : '您好，这里是 Lumen 客服，请问有什么可以帮您？'); });
  switchView(state.view, true);
}
function switchView(view, initial = false) {
  state.view = view;
  root.querySelectorAll('[data-sc-view]').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.scView === view));
  root.querySelectorAll('.sc-page').forEach((page) => page.classList.toggle('is-active', page.id === `sc-page-${view}`));
  if (initial || view === 'inbox') { renderInbox(); loadList(true); }
  if (view === 'quick') { renderQuickPage(); }
  if (view === 'ai') { renderAiPage(); }
}
function updateSync() { state.sync = new Date().toLocaleTimeString('zh-CN', { hour12: false }); const node = document.getElementById('sc-sync-time'); if (node) node.textContent = state.sync; }

/* ---------------- Inbox ---------------- */
const FILTERS = [['all', '全部'], ['waiting', '等待接入'], ['assigned', '处理中'], ['closed', '已结束']];
function renderInbox() {
  const el = document.getElementById('sc-inbox');
  if (!el) return;
  el.innerHTML = `<div class="sc-inbox">
    <aside class="sc-card sc-list-pane">
      <div class="sc-pane-head"><h2>会话收件箱</h2><p>实时同步客户咨询 · 未读优先</p><div class="sc-search">${icon('search', 15)}<input id="sc-search" value="${esc(state.search)}" placeholder="搜索用户、主题或消息" aria-label="搜索会话"></div></div>
      <div class="sc-tabs">${FILTERS.map(([key, label]) => `<button class="sc-tab ${state.filter === key ? 'is-active' : ''}" type="button" data-sc-filter="${key}">${label}<b>${key === 'all' ? (state.total || 0) : ''}</b></button>`).join('')}</div>
      <div class="sc-conv-list" id="sc-conv-list"><div class="sc-empty-list">正在读取会话…</div></div>
      <div class="sc-list-foot"><span id="sc-list-count">共 0 条会话</span><button class="sc-mini-btn" type="button" id="sc-list-refresh">${icon('refresh', 12)} 刷新</button></div>
    </aside>
    <section class="sc-card sc-chat-pane" id="sc-chat-pane"></section>
    <aside class="sc-side" id="sc-side"></aside>
  </div>`;
  el.querySelectorAll('[data-sc-filter]').forEach((btn) => btn.addEventListener('click', () => { state.filter = btn.dataset.scFilter; renderInbox(); loadList(true); }));
  const search = el.querySelector('#sc-search');
  search?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.search = search.value.trim(); loadList(true); } });
  search?.addEventListener('input', () => { state.search = search.value.trim(); clearTimeout(search._t); search._t = setTimeout(() => loadList(true), 260); });
  el.querySelector('#sc-list-refresh')?.addEventListener('click', () => loadList(true));
  renderThread();
  renderSide();
}
function conversationTitle(row) { return row.displayName || row.username || `用户 #${row.userId}`; }
function convItem(row) {
  const unread = Number(row.unreadAdmin || 0);
  const active = state.selectedId === row.id;
  return `<button class="sc-conv ${active ? 'is-active' : ''}" type="button" data-sc-conv="${row.id}">
    <div class="sc-conv-top"><strong>${esc(conversationTitle(row))}</strong><time>${esc(clock(row.lastMessageAt || row.updatedAt))}</time></div>
    <div class="sc-conv-subject">${esc(row.subject || row.topicLabel || '在线客服咨询')}</div>
    <div class="sc-conv-last">${esc(row.lastMessage || '暂无消息')}</div>
    <div style="display:flex;align-items:center;gap:5px;margin-top:7px"><span class="sc-pill ${esc(row.status)}">${esc({ waiting: '等待接入', assigned: '处理中', closed: '已结束', bot: '智能客服' }[row.status] || row.status)}</span>${row.priority === 'urgent' || row.priority === 'high' ? `<span class="sc-pill urgent">${row.priority === 'urgent' ? '紧急' : '高优先'}</span>` : ''}${unread ? `<span class="sc-unread" style="margin-left:auto">${unread}</span>` : ''}</div>
  </button>`;
}
async function loadList(showEmpty = false) {
  if (!state.admin) return;
  try {
    const query = new URLSearchParams({ status: state.filter, pageSize: '50' });
    if (state.search) query.set('search', state.search);
    const data = await api(`/api/admin/support?${query}`);
    const prevUnread = state.lastUnread;
    let unread = 0; const newIncoming = [];
    for (const row of data.items) {
      const n = Number(row.unreadAdmin || 0);
      unread += n;
      const before = state.list.find((x) => x.id === row.id);
      if (state.baseline !== null && n > 0 && row.lastSender === 'user' && (!before || Number(before.unreadAdmin || 0) < n)) newIncoming.push(row);
    }
    state.list = data.items; state.total = data.total || 0;
    if (state.baseline === null) state.baseline = unread;
    state.lastUnread = unread;
    document.title = unread > 0 ? `(${unread}) Lumen Care` : 'Lumen Care · 客服工作台';
    if (newIncoming.length) {
      chime();
      speak(newIncoming[newIncoming.length - 1].lastMessage || '您收到一条新的客户消息');
      toast(`新消息：${conversationTitle(newIncoming[newIncoming.length - 1])}`);
    }
    updateSync();
    const list = document.getElementById('sc-conv-list');
    if (list) {
      list.innerHTML = data.items.length ? data.items.map(convItem).join('') : `<div class="sc-empty-list">${state.search ? '没有匹配的会话，换个关键词试试。' : '这个分类暂时没有会话。'}</div>`;
      list.querySelectorAll('[data-sc-conv]').forEach((btn) => btn.addEventListener('click', () => openConversation(Number(btn.dataset.scConv))));
    }
    const count = document.getElementById('sc-list-count');
    if (count) count.textContent = `当前分类 ${data.total || 0} 条会话`;
    if (state.selectedId) { await loadDetail(true); }
  } catch (error) { if (state.admin) toast(error.message, 'error'); }
}
async function openConversation(id) {
  state.selectedId = id;
  await loadDetail();
  document.querySelectorAll('[data-sc-conv]').forEach((btn) => btn.classList.toggle('is-active', Number(btn.dataset.scConv) === id));
}
async function loadDetail(silent = false) {
  if (!state.selectedId) return;
  try {
    const data = await api(`/api/admin/support/conversations/${state.selectedId}`);
    const before = state.detail?.messages?.length || 0;
    const draft = document.getElementById('sc-composer')?.value || '';
    state.detail = data;
    renderThread(draft);
    renderSide();
    if (!silent && state.list.find((x) => x.id === state.selectedId)?.unreadAdmin) loadList(false);
    if (data.messages.length !== before && before > 0) {
      const last = data.messages[data.messages.length - 1];
      if (last?.sender === 'user') { chime(); speak(last.body); }
    }
  } catch (error) { if (!silent) toast(error.message, 'error'); }
}
function messageHtml(message) {
  const sender = message.sender || 'system';
  if (sender === 'system') return `<div class="sc-msg is-system"><div class="sc-msg-body"><div class="sc-bubble">${esc(message.body)}</div></div></div>`;
  const who = sender === 'agent' ? `人工客服${message.adminName ? ` · ${message.adminName}` : ''}` : sender === 'bot' ? 'Lumen 智能客服' : (state.detail?.conversation?.displayName || '用户');
  const letter = sender === 'agent' ? 'L' : sender === 'bot' ? 'AI' : '客';
  return `<div class="sc-msg is-${esc(sender)}" data-sc-sender="${esc(sender)}"><span class="sc-msg-avatar">${esc(letter)}</span><div class="sc-msg-body"><div class="sc-msg-meta">${esc(who)} · ${esc(dayTime(message.createdAt))}</div><div class="sc-bubble">${esc(message.body || '')}</div></div></div>`;
}
function renderThread(draft = '') {
  const pane = document.getElementById('sc-chat-pane');
  if (!pane) return;
  const d = state.detail;
  if (!state.selectedId || !d) {
    pane.innerHTML = `<div class="sc-thread-empty"><div>${icon('headset', 40)}<h3>选择左侧会话开始回复</h3><p>等待接入与未读的咨询会优先排列。客户的新消息会触发提示音与语音播报。</p></div></div>`;
    return;
  }
  const c = d.conversation;
  const closed = c.status === 'closed';
  pane.innerHTML = `<div class="sc-chat-top"><span class="sc-avatar">${esc((conversationTitle(c) || '客')[0])}</span><div class="sc-chat-title"><strong>${esc(conversationTitle(c))} <span class="sc-pill ${esc(c.status)}" style="font-size:.56rem;vertical-align:1px">${esc({ waiting: '等待接入', assigned: '处理中', closed: '已结束', bot: '智能客服' }[c.status] || c.status)}</span></strong><small>${esc(c.subject || '在线客服咨询')} · #${c.id} · ${esc(c.username || '')}</small></div><div class="sc-chat-actions"><select id="sc-priority" title="优先级" ${closed ? 'disabled' : ''}><option value="normal" ${c.priority === 'normal' ? 'selected' : ''}>普通</option><option value="high" ${c.priority === 'high' ? 'selected' : ''}>高</option><option value="urgent" ${c.priority === 'urgent' ? 'selected' : ''}>紧急</option><option value="low" ${c.priority === 'low' ? 'selected' : ''}>低</option></select>${closed ? `<button class="sc-btn sc-small" type="button" id="sc-reopen">重新打开</button>` : `<button class="sc-btn sc-small sc-danger" type="button" id="sc-close">结束会话</button>`}</div></div>
    <div class="sc-messages" id="sc-messages">${d.messages.map(messageHtml).join('')}</div>
    <div class="sc-composer"><div class="sc-composer-top"><span>人工客服回复 · 支持换行 · 自动记录至会话历史</span><span id="sc-composer-count">${draft.length} / 2000</span></div><textarea id="sc-composer" maxlength="2000" placeholder="输入回复内容… 也可从右侧选择快捷话术">${esc(draft)}</textarea><div class="sc-composer-bottom"><small>${icon('check', 12)} 客户将实时收到回复；人工回复后会话状态变为「处理中」。</small><button class="sc-btn sc-primary" type="button" id="sc-send">${icon('send', 15)}发送回复</button></div></div>`;
  const messages = document.getElementById('sc-messages');
  messages.scrollTop = messages.scrollHeight;
  const composer = document.getElementById('sc-composer');
  composer.addEventListener('input', () => { document.getElementById('sc-composer-count').textContent = `${composer.value.length} / 2000`; });
  document.getElementById('sc-send').addEventListener('click', sendReply);
  composer.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); sendReply(); } });
  document.getElementById('sc-close')?.addEventListener('click', async (event) => { if (!confirm('确认结束本次会话？客户仍可重新打开。')) return; const btn = event.currentTarget; btn.disabled = true; try { state.detail = await api(`/api/admin/support/conversations/${c.id}/close`, { method: 'POST', body: {} }); renderThread(); renderSide(); loadList(true); toast('会话已结束'); } catch (error) { toast(error.message, 'error'); btn.disabled = false; } });
  document.getElementById('sc-reopen')?.addEventListener('click', async (event) => { const btn = event.currentTarget; btn.disabled = true; try { state.detail = await api(`/api/admin/support/conversations/${c.id}/reopen`, { method: 'POST', body: {} }); renderThread(); renderSide(); loadList(true); toast('会话已重新打开'); } catch (error) { toast(error.message, 'error'); btn.disabled = false; } });
  document.getElementById('sc-priority')?.addEventListener('change', async (event) => { const sel = event.currentTarget; sel.disabled = true; try { state.detail = await api(`/api/admin/support/conversations/${c.id}/priority`, { method: 'PATCH', body: { priority: sel.value } }); toast('优先级已更新'); renderThread(); loadList(true); } catch (error) { toast(error.message, 'error'); sel.disabled = false; } });
}
async function sendReply() {
  const c = state.detail?.conversation;
  const composer = document.getElementById('sc-composer');
  const body = composer?.value.trim() || '';
  if (!c || !body) { toast('请输入回复内容', 'error'); return; }
  const btn = document.getElementById('sc-send');
  btn.disabled = true;
  try {
    state.detail = await api(`/api/admin/support/conversations/${c.id}/reply`, { method: 'POST', body: { body } });
    renderThread(); renderSide(); toast('回复已发送'); loadList(true);
  } catch (error) { toast(error.message, 'error'); if (btn) btn.disabled = false; }
}
function renderSide() {
  const side = document.getElementById('sc-side');
  if (!side) return;
  if (!state.detail) { side.innerHTML = `<section class="sc-card sc-side-card"><p class="sc-side-eyebrow">QUICK REPLIES</p><h3>快捷话术</h3><div id="sc-quick-list" class="sc-quick-list"><div class="sc-empty-list">选择会话后可一键引用话术。</div></div></section>`; return; }
  const c = state.detail.conversation;
  side.innerHTML = `<section class="sc-card sc-side-card"><p class="sc-side-eyebrow">CONVERSATION CONTEXT</p><h3 class="sc-profile-name">${esc(conversationTitle(c))}</h3><div class="sc-profile-handle">@${esc(c.username || '--')} · 用户 #${esc(c.userId || '--')}</div><div class="sc-profile-row"><span>会话编号</span><b>#${c.id}</b></div><div class="sc-profile-row"><span>会话状态</span><b>${esc({ waiting: '等待接入', assigned: '处理中', closed: '已结束', bot: '智能客服' }[c.status] || c.status)}</b></div><div class="sc-profile-row"><span>创建时间</span><b>${esc(dayTime(c.createdAt))}</b></div><div class="sc-profile-row"><span>消息数量</span><b>${state.detail.messages.length} 条</b></div></section>
    <section class="sc-card sc-side-card"><p class="sc-side-eyebrow">QUICK REPLIES</p><h3>快捷话术</h3><div id="sc-quick-list" class="sc-quick-list"><div class="sc-empty-list">正在读取话术…</div></div><button class="sc-quick-more" type="button" data-sc-view="quick">管理快捷话术 →</button></section>`;
  side.querySelector('[data-sc-view="quick"]')?.addEventListener('click', () => switchView('quick'));
  api('/api/admin/support/quick-replies').then((data) => {
    state.quick = (data.items || []).filter((item) => item.enabled);
    const list = document.getElementById('sc-quick-list');
    if (!list) return;
    list.innerHTML = state.quick.length ? state.quick.map((q) => `<button class="sc-quick" type="button" data-sc-quick-use="${q.id}"><strong>${esc(q.title)}</strong><span>${esc(q.content)}</span></button>`).join('') : '<div class="sc-empty-list">暂无启用的话术。</div>';
    list.querySelectorAll('[data-sc-quick-use]').forEach((btn) => btn.addEventListener('click', () => {
      const q = state.quick.find((item) => item.id === Number(btn.dataset.scQuickUse));
      const composer = document.getElementById('sc-composer');
      if (!q || !composer) return;
      composer.value = composer.value.trim() ? `${composer.value.trim()}\n${q.content}` : q.content;
      composer.dispatchEvent(new Event('input')); composer.focus();
      toast('已填入快捷话术');
    }));
  }).catch(() => {});
}
function startPolling() { stopPolling(); state.timer = setInterval(() => { if (state.admin) loadList(false); }, 3000); }
function stopPolling() { if (state.timer) clearInterval(state.timer); state.timer = null; }

/* ---------------- Quick replies ---------------- */
async function renderQuickPage() {
  const page = document.getElementById('sc-page-quick');
  if (!page) return;
  page.innerHTML = `<div class="sc-page-head"><div><p class="sc-page-eyebrow sc-eyebrow">REPLY LIBRARY</p><h2>快捷话术库</h2><p>集中管理客服常用回复。会话右侧点击即可插入输入框，也可以继续编辑后发送。</p></div></div><div class="sc-library-layout"><section class="sc-card sc-library-list" id="sc-quick-rows"><div class="sc-empty-list">正在读取快捷话术…</div></section><section class="sc-card sc-form-card"><h3 id="sc-quick-form-title">新增快捷话术</h3><p>标题用于客服识别，正文会完整插入回复框。</p><form id="sc-quick-form"><input type="hidden" name="id"><label class="sc-field"><span>话术标题</span><input class="sc-input" name="title" maxlength="80" required placeholder="例如：充值到账核查"></label><label class="sc-field"><span>回复内容</span><textarea class="sc-input" name="content" rows="5" maxlength="2000" required placeholder="输入客服可直接发送的回复内容"></textarea></label><label class="sc-field"><span>排序（数字越小越靠前）</span><input class="sc-input" type="number" name="sortOrder" value="100"></label><label class="sc-check"><input type="checkbox" name="enabled" checked> 启用此快捷话术</label><div style="display:flex;gap:8px"><button class="sc-btn sc-primary" type="submit">保存话术</button><button class="sc-btn" type="button" id="sc-quick-reset">重置</button></div></form></section></div>`;
  try {
    const data = await api('/api/admin/support/quick-replies');
    state.quick = data.items || [];
    paintQuickRows();
  } catch (error) { toast(error.message, 'error'); }
  const form = document.getElementById('sc-quick-form');
  const paintForm = (item) => { form.elements.id.value = item?.id || ''; form.elements.title.value = item?.title || ''; form.elements.content.value = item?.content || ''; form.elements.sortOrder.value = item?.sortOrder ?? 100; form.elements.enabled.checked = item ? item.enabled : true; document.getElementById('sc-quick-form-title').textContent = item ? '编辑快捷话术' : '新增快捷话术'; form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  document.getElementById('sc-quick-reset')?.addEventListener('click', () => paintForm(null));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const id = form.elements.id.value;
    const payload = { title: form.elements.title.value, content: form.elements.content.value, sortOrder: Number(form.elements.sortOrder.value), enabled: form.elements.enabled.checked };
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      if (id) await api(`/api/admin/support/quick-replies/${id}`, { method: 'PATCH', body: payload });
      else await api('/api/admin/support/quick-replies', { method: 'POST', body: payload });
      toast(id ? '快捷话术已更新' : '快捷话术已新增');
      const fresh = await api('/api/admin/support/quick-replies'); state.quick = fresh.items || []; paintQuickRows(); paintForm(null);
    } catch (error) { toast(error.message, 'error'); btn.disabled = false; }
  });
  function paintQuickRows() {
    const host = document.getElementById('sc-quick-rows');
    if (!host) return;
    host.innerHTML = state.quick.length ? state.quick.map((item) => `<div class="sc-reply-row" data-sc-quick-row="${item.id}"><div class="sc-reply-body"><strong>${esc(item.title)} ${item.enabled ? '' : '<span class="sc-pill closed">停用</span>'}</strong><p>${esc(item.content)}</p></div><div class="sc-reply-actions"><button class="sc-btn sc-small" type="button" data-sc-quick-edit="${item.id}">${icon('edit', 13)}编辑</button><button class="sc-btn sc-small sc-danger" type="button" data-sc-quick-del="${item.id}">${icon('trash', 13)}</button></div></div>`).join('') : '<div class="sc-empty-list">还没有快捷话术。</div>';
    host.querySelectorAll('[data-sc-quick-edit]').forEach((btn) => btn.addEventListener('click', () => paintForm(state.quick.find((x) => x.id === Number(btn.dataset.scQuickEdit)))));
    host.querySelectorAll('[data-sc-quick-del]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('确认删除这条快捷话术？')) return;
      try { await api(`/api/admin/support/quick-replies/${btn.dataset.scQuickDel}`, { method: 'DELETE' }); toast('快捷话术已删除'); const fresh = await api('/api/admin/support/quick-replies'); state.quick = fresh.items || []; paintQuickRows(); } catch (error) { toast(error.message, 'error'); }
    }));
  }
}

/* ---------------- AI settings ---------------- */
async function renderAiPage() {
  const page = document.getElementById('sc-page-ai');
  if (!page) return;
  page.innerHTML = `<div class="sc-page-head"><div><p class="sc-eyebrow">AI ASSIST / CONNECT YOUR OWN MODEL</p><h2>AI 回复接口</h2><p>接入你控制的 OpenAI 兼容 Chat Completions 接口。未配置或请求失败时，智能客服自动使用 Lumen 内置规则回答。</p></div></div><div id="sc-ai-host"><div class="sc-empty-list">正在读取 AI 配置…</div></div>`;
  try { state.ai = await api('/api/admin/support/ai-settings'); paintAi(state.ai); }
  catch (error) { document.getElementById('sc-ai-host').innerHTML = `<div class="sc-login-error">${esc(error.message)}</div>`; }
  function paintAi(cfg) {
    document.getElementById('sc-ai-host').innerHTML = `<div class="sc-ai-grid"><section class="sc-card sc-form-card"><h3>兼容接口配置</h3><p>API Key 只写入服务端数据库，不会再次回显。接口应接受 Bearer 鉴权并返回 choices[0].message.content。</p><form id="sc-ai-form"><label class="sc-check"><input type="checkbox" name="enabled" ${cfg.enabled ? 'checked' : ''}> 启用 AI 自动回复 <span class="sc-pill ${cfg.enabled ? 'bot' : 'closed'}">${cfg.enabled ? '已启用' : '未启用'}</span></label><label class="sc-field"><span>接口地址 <small>填写到 /v1 或完整 /chat/completions</small></span><input class="sc-input" name="endpoint" value="${esc(cfg.endpoint || '')}" placeholder="https://api.openai.com/v1"></label><label class="sc-field"><span>模型名称</span><input class="sc-input" name="model" value="${esc(cfg.model || '')}" placeholder="gpt-4o-mini 或兼容模型名"></label><label class="sc-field"><span>API Key <small>${cfg.hasApiKey ? '已保存 · 留空表示不修改' : '尚未设置'}</small></span><input class="sc-input" name="apiKey" type="password" autocomplete="new-password" placeholder="${cfg.hasApiKey ? '•••••••• 已保存，输入新 Key 替换' : 'sk-...'}"></label><label class="sc-check"><input type="checkbox" name="clearApiKey"> 清除已保存的 API Key</label><label class="sc-field"><span>系统提示词 <small>定义 AI 身份、边界与语气</small></span><textarea class="sc-input" name="systemPrompt" rows="6" placeholder="你是一名专业的客服…">${esc(cfg.systemPrompt || '')}</textarea></label><div style="display:flex;gap:8px"><button class="sc-btn sc-primary" type="submit">保存配置</button><button class="sc-btn" type="button" id="sc-ai-test">测试连接</button></div></form></section><aside class="sc-ai-help"><h3>它会怎样工作？</h3><p><span class="sc-status-dot ${cfg.enabled ? '' : 'is-off'}"></span>当前状态：${cfg.enabled ? 'AI 回复已启用' : '仅使用内置规则客服'}</p><ul><li>客户在「智能客服」会话中发消息时，后台先判断是否为转人工指令。</li><li>启用 AI 后，非转人工消息会优先请求已配置的接口。</li><li>请求失败或超时自动回退到本地规则回答，不会阻塞客户收到回应。</li><li>支持任意 OpenAI 兼容的 Chat Completions 服务；密钥仅保存在服务端。</li><li>AI 不会访问用户资金或修改账户，仅生成回复文本。</li></ul><p style="margin-top:15px;color:#a3afc0">若不配置 AI，原有智能客服规则继续生效。</p></aside></div>`;
    const form = document.getElementById('sc-ai-form');
    form.addEventListener('submit', async (event) => {
      event.preventDefault(); const fd = new FormData(form); const btn = form.querySelector('[type=submit]'); btn.disabled = true;
      const payload = { enabled: fd.has('enabled'), endpoint: fd.get('endpoint'), model: fd.get('model'), systemPrompt: fd.get('systemPrompt') };
      if (fd.get('apiKey')) payload.apiKey = fd.get('apiKey');
      if (fd.has('clearApiKey')) payload.clearApiKey = true;
      try { state.ai = await api('/api/admin/support/ai-settings', { method: 'PUT', body: payload }); toast('AI 客服配置已保存'); paintAi(state.ai); }
      catch (error) { toast(error.message, 'error'); btn.disabled = false; }
    });
    document.getElementById('sc-ai-test')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      if (btn) btn.disabled = true;
      const fd = new FormData(form); const payload = { endpoint: fd.get('endpoint'), model: fd.get('model') }; if (fd.get('apiKey')) payload.apiKey = fd.get('apiKey');
      try { const result = await api('/api/admin/support/ai-settings/test', { method: 'POST', body: payload }); toast(`AI 连接成功：${String(result.preview || '').slice(0, 40)}`); }
      catch (error) { toast(error.message, 'error'); }
      finally { if (btn) btn.disabled = false; }
    });
  }
}

async function bootstrap() {
  try {
    const me = await api('/api/admin/auth/me');
    state.admin = me.admin;
    state.permissions = me.permissions || [];
    if (!state.permissions.includes('support:read')) { state.admin = null; showLogin('此账号没有客服工作台访问权限，请联系超级管理员。'); return; }
    if (!state.admin) { showLogin(); return; }
    renderShell(); await loadList(true); startPolling(); updateSync();
  } catch (error) { state.admin = null; if (!state.booted) { showLogin(); return; } showLogin(error.message); }
  state.booted = true;
}
window.addEventListener('beforeunload', stopPolling);
bootstrap();
