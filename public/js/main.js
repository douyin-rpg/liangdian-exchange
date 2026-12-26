import { api } from './api.js';
import { brandBlock, brandMark } from './brand.js';
import { icon } from './icons.js';
import { changeTone, escapeHtml, fmtPct, fmtPrice } from './format.js';
import { coinMark } from './charts.js';
import {
 setDataStatus, setMarkets, setStreamStatus, resetState, state, subscribe, updateQuotes,
} from './state.js';
import { closeModal, confirmDialog, toast } from './ui.js';
import { installI18n, localeSwitcher } from './i18n.js';
import { initTheme, themeButton } from './theme.js';
import { initAmbient } from './ambient.js';
import { avatarMarkup } from './avatar.js';
import './pwa.js';
import { render as renderDashboard } from './views/dashboard.js';
import { render as renderMarkets } from './views/markets.js';
import { render as renderExchanges } from './views/exchanges.js';
import { render as renderTrade } from './views/trade.js';
import { render as renderSwap } from './views/swap.js';
import { render as renderContracts } from './views/contracts.js';
import { render as renderBots } from './views/bots.js';
import { render as renderLoans } from './views/loans.js';
import { render as renderLockup } from './views/lockup.js';
import { render as renderWallet } from './views/wallet.js';
import { render as renderPortfolio } from './views/portfolio.js';
import { render as renderAnalytics } from './views/analytics.js';
import { render as renderAnnouncements } from './views/announcements.js';
import { render as renderLedger } from './views/ledger.js';
import { render as renderSupport } from './views/support.js';
import { renderLogin } from './views/login.js';
import {
 renderAccount, renderSecurity, renderSettings, renderKyc, renderTeam, renderShare, renderAbout,
} from './views/account.js';

const app = document.getElementById('app');
installI18n();
initTheme();
initAmbient();

// CSP-safe fallbacks for missing artwork: error events do not bubble, so listen
// during the capture phase and reveal the letter glyph already present in HTML.
document.addEventListener('error', (event) => {
 const image = event.target;
 if (!(image instanceof HTMLImageElement)) return;
 const mark = image.closest('.coin-mark-image');
 if (mark) {
 mark.classList.add('coin-mark-fallback');
 image.remove();
 return;
 }
 const exchange = image.closest('.exchange-logo-img');
 if (exchange) exchange.classList.add('has-fallback');
}, true);

const NAV_ITEMS = [
 { id: 'dashboard', label: '总览', icon: 'overview', href: '#/dashboard' },
 { id: 'markets', label: '行情', icon: 'markets', href: '#/markets' },
 { id: 'exchanges', label: '交易所', icon: 'exchange', href: '#/exchanges' },
 { id: 'trade', label: '交易', icon: 'trade', href: '#/trade?symbol=BTC%2FUSDT' },
 { id: 'swap', label: '兑换', icon: 'swap', href: '#/swap' },
 { id: 'contracts', label: '合约', icon: 'contracts', href: '#/contracts' },
  { id: 'bots', label: '机器人', icon: 'robot', href: '#/bots' },
 { id: 'loans', label: '借币', icon: 'loans', href: '#/loans' },
 { id: 'lockup', label: '锁仓', icon: 'lock', href: '#/lockup' },
 { id: 'wallet', label: '钱包', icon: 'wallet', href: '#/wallet' },
 { id: 'team', label: '团队', icon: 'users', href: '#/team' },
  { id: 'account', label: '我的', icon: 'user', href: '#/account' },
  { id: 'support', label: '客服', icon: 'headset', href: '#/support' },
  { id: 'announcements', label: '公告', icon: 'ledger', href: '#/announcements' },
  { id: 'portfolio', label: '资产', icon: 'portfolio', href: '#/portfolio', top: false },
  { id: 'analytics', label: '资产报告', icon: 'trendUp', href: '#/analytics', top: false },
  { id: 'ledger', label: '账单', icon: 'ledger', href: '#/ledger', top: false },
];

const ROUTES = [
 { name: 'dashboard', path: '/dashboard', title: '总览', render: renderDashboard },
 { name: 'markets', path: '/markets', title: '行情', render: renderMarkets },
 { name: 'exchanges', path: '/exchanges', title: '交易所', render: renderExchanges },
 { name: 'trade', path: '/trade', title: '交易', render: renderTrade },
 { name: 'swap', path: '/swap', title: '兑换', render: renderSwap },
 { name: 'contracts', path: '/contracts', title: '合约交易', render: renderContracts },
 { name: 'contracts', path: '/earn', title: '合约交易', render: renderContracts },
 { name: 'bots', path: '/bots', title: '交易机器人', render: renderBots },
 { name: 'loans', path: '/loans', title: '借币', render: renderLoans },
 { name: 'lockup', path: '/lockup', title: '锁仓', render: renderLockup },
 { name: 'wallet', path: '/wallet', title: '钱包', render: renderWallet },
 { name: 'wallet', path: '/funding', title: '钱包', render: renderWallet },
  { name: 'portfolio', path: '/portfolio', title: '资产', render: renderPortfolio },
  { name: 'analytics', path: '/analytics', title: '资产分析报告', render: renderAnalytics },
  { name: 'ledger', path: '/ledger', title: '账单', render: renderLedger },
 { name: 'account', path: '/account', title: '我的', render: renderAccount },
 { name: 'kyc', path: '/kyc', title: '身份认证', render: renderKyc },
 { name: 'security', path: '/security', title: '安全设置', render: renderSecurity },
 { name: 'settings', path: '/settings', title: '设置', render: renderSettings },
 { name: 'team', path: '/team', title: '我的团队', render: renderTeam },
 { name: 'share', path: '/share', title: '分享', render: renderShare },
  { name: 'about', path: '/about', title: '关于我们', render: renderAbout },
  { name: 'support', path: '/support', title: '在线客服', render: renderSupport },
  { name: 'announcements', path: '/announcements', title: '平台公告', render: renderAnnouncements },
];

const DOCK_IDS = ['dashboard', 'markets', 'trade', 'wallet', 'account'];
const NAV_ALIASES = { earn: 'contracts', kyc: 'account', security: 'account', settings: 'account', share: 'account', about: 'account' };

let routeVersion = 0;
let routeCleanups = [];
let route = null;
let eventSource = null;
let streamPillUnsubscribe = null;
let shellCleanups = [];
let appMounted = false;

function parseRoute() {
 const raw = window.location.hash.replace(/^#/, '') || '/dashboard';
 let url;
 try {
 url = new URL(raw.startsWith('/') ? raw : `/${raw}`, window.location.origin);
 } catch {
 return { name: null, query: {} };
 }
 const path = url.pathname.replace(/\/+$/, '') || '/';
 const found = ROUTES.find((item) => item.path === path);
 return {
 name: found?.name || null,
 route: found || null,
 query: Object.fromEntries(url.searchParams.entries()),
 };
}

function updateNav(activeName) {
 activeName = NAV_ALIASES[activeName] || activeName;
 for (const link of document.querySelectorAll('[data-nav]')) {
 const active = link.dataset.nav === activeName;
 link.classList.toggle('is-active', active);
 if (active) link.setAttribute('aria-current', 'page');
 else link.removeAttribute('aria-current');
 }
}

function updateStreamPill() {
 const pill = document.querySelector('[data-stream-pill]');
 const label = document.querySelector('[data-stream-label]');
 if (!pill || !label) return;
 const status = state.streamStatus;
 pill.classList.toggle('is-live', status === 'live');
 pill.classList.toggle('is-connecting', status === 'connecting');
 pill.classList.toggle('is-reconnecting', status === 'reconnecting');
 if (status === 'live') {
 const live = state.dataStatus?.live;
 label.textContent = live ? '实时行情已连接' : '行情已连接 · 备用源';
 pill.title = live
 ? '市场价格来自公开行情源；交易与账户资产由平台记录'
 : '公开行情源暂不可用，当前展示最近一次行情快照';
 } else if (status === 'connecting') {
 label.textContent = '正在连接行情…';
 pill.title = '正在建立行情推送连接';
 } else if (status === 'reconnecting') {
 label.textContent = '行情推送重连中…';
 pill.title = '行情推送暂不可用，正在自动重试';
 } else {
 label.textContent = '行情离线';
 pill.title = '没有可用的行情数据连接';
 }
 const badge = document.querySelector('[data-ribbon-badge]');
 if (badge) badge.textContent = state.dataStatus?.live ? '真实行情' : state.dataStatus ? '行情快照' : '连接中';
 const sourceLabel = document.querySelector('[data-market-source-label]');
 if (sourceLabel) sourceLabel.textContent = state.dataStatus?.live ? '真实行情接入' : state.dataStatus ? '备用行情快照' : '正在同步行情';
 const syncLabel = document.querySelector('[data-market-sync-label]');
 if (syncLabel) {
 const seconds = Math.round((state.dataStatus?.refreshMs || 30000) / 1000);
  syncLabel.textContent = `${state.markets.length || 0} 个市场 · 每 ${seconds} 秒同步`;
 }
}

function updateRibbon() {
 const track = document.querySelector('[data-ribbon-track]');
 if (!track) return;
 const leaders = [...state.markets]
 .filter((market) => market && market.symbol && Number.isFinite(Number(market.price)))
 .sort((a, b) => Number(b.marketCap || 0) - Number(a.marketCap || 0))
 .slice(0, 12);
 if (!leaders.length) {
  track.dataset.ribbonKey = '';
  track.innerHTML = '<span class="ribbon-empty">正在载入公开市场行情</span>';
  return;
 }
 const signature = leaders.map((market) => market.symbol).join('|');
 if (track.dataset.ribbonKey !== signature) {
  const group = (hidden) => `<div class="ribbon-group"${hidden ? ' aria-hidden="true"' : ''}>${leaders.map((market) => {
   const href = `#/trade?symbol=${encodeURIComponent(market.symbol)}`;
   const symbol = escapeHtml(market.baseAsset || market.symbol);
   const name = escapeHtml(market.name || market.baseAsset || market.symbol);
   return `<a class="ribbon-quote ribbon-quote-link" href="${href}" data-ribbon-symbol="${escapeHtml(market.symbol)}"${hidden ? ' tabindex="-1"' : ''} title="${name} 实时行情">
    <span class="ribbon-quote-coin">${coinMark(market.baseAsset, market.tone, 'sm')}</span>
    <b>${symbol}<small>/USDT</small></b>
    <span class="mono" data-ribbon-price>$${fmtPrice(market.price)}</span>
    <em class="tone-${changeTone(market.change24hPct)}" data-ribbon-change>${fmtPct(market.change24hPct)}</em>
   </a>`;
  }).join('')}</div>`;
  track.innerHTML = group(false) + group(true);
  track.dataset.ribbonKey = signature;
  const firstGroup = track.querySelector('.ribbon-group');
  if (firstGroup) {
   const duration = Math.max(28, Math.min(72, Math.round(firstGroup.scrollWidth / 46)));
   track.style.setProperty('--ribbon-duration', `${duration}s`);
  }
 }
 const bySymbol = new Map(leaders.map((market) => [market.symbol, market]));
 track.querySelectorAll('.ribbon-quote[data-ribbon-symbol]').forEach((node) => {
  const market = bySymbol.get(node.dataset.ribbonSymbol);
  if (!market) return;
  const tone = changeTone(market.change24hPct);
  const price = node.querySelector('[data-ribbon-price]');
  const change = node.querySelector('[data-ribbon-change]');
  if (price) price.textContent = `$${fmtPrice(market.price)}`;
  if (change) {
   change.textContent = fmtPct(market.change24hPct);
   change.className = `tone-${tone}`;
  }
 });
}

function cleanupRoute() {
 const pending = routeCleanups;
 routeCleanups = [];
 for (const cleanup of pending) {
 try {
 cleanup();
 } catch (error) {
 console.error('[route cleanup]', error);
 }
 }
}

function loadingMarkup(title) {
 return `<div class="page-stack route-loading" role="status" aria-live="polite">
 <div class="skeleton skeleton-title"></div>
 <div class="skeleton skeleton-subtitle"></div>
 <div class="loading-grid"><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div></div>
 <div class="skeleton skeleton-panel"></div>
 <span class="sr-only">正在加载${title || '页面'}…</span>
 </div>`;
}

function errorMarkup(message) {
 return `<div class="panel error-state">
 <span class="error-state-icon">${icon('info', 28)}</span>
 <span class="eyebrow">SOMETHING WENT WRONG</span>
 <h1>这一页暂时没有加载出来</h1>
 <p>${String(message || '请稍后重试。').replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]))}</p>
 <div class="error-state-actions"><button type="button" class="btn btn-lime" data-retry-route>${icon('refresh', 16)} 重新加载</button><a class="btn btn-ghost" href="#/dashboard">回到总览</a></div>
 </div>`;
}

function notFoundMarkup() {
 return `<div class="panel error-state">
 <span class="error-state-code">404</span>
 <span class="eyebrow">ROUTE NOT FOUND</span>
 <h1>这个页面暂时不可用</h1>
 <p>页面地址可能已经改变。返回总览继续交易。</p>
 <div class="error-state-actions"><a class="btn btn-lime" href="#/dashboard">${icon('overview', 16)} 返回总览</a></div>
 </div>`;
}

async function renderRoute({ preserveScroll = false } = {}) {
 if (!state.user || !appMounted) return;
 const generation = ++routeVersion;
 cleanupRoute();
 const view = document.getElementById('view');
 if (!view) return;

 const parsed = parseRoute();
 route = parsed.route;
 const matched = parsed.route;
 const titleEl = document.querySelector('[data-route-title]');
 if (titleEl) titleEl.textContent = matched?.title || '未找到页面';
 updateNav(matched?.name || null);
 document.title = matched ? `${matched.title} · Lumen Exchange` : '页面未找到 · Lumen Exchange';

 if (!matched) {
 view.innerHTML = notFoundMarkup();
 if (!preserveScroll) window.scrollTo({ top: 0 });
 return;
 }

 const scrollPosition = window.scrollY;
 view.innerHTML = loadingMarkup(matched.title);

 const ctx = {
 query: parsed.query,
 isActive: () => generation === routeVersion && state.user !== null && appMounted,
 cleanup(fn) {
 if (typeof fn === 'function') routeCleanups.push(fn);
 },
 refresh: () => renderRoute({ preserveScroll: true }),
 };

 try {
 await matched.render(view, ctx);
 if (generation === routeVersion && view.querySelector('[data-retry-route]')) {
 view.querySelector('[data-retry-route]').addEventListener('click', () => renderRoute());
 }
 } catch (error) {
 if (generation !== routeVersion) return;
 if (error?.status === 401) {
 await expireSession('登录状态已失效，请重新登录。');
 return;
 }
 console.error('[route render]', error);
 view.innerHTML = errorMarkup(error?.message || '加载页面时出现未知错误。');
 view.querySelector('[data-retry-route]')?.addEventListener('click', () => renderRoute());
 }

 if (!preserveScroll && generation === routeVersion) {
 window.scrollTo({ top: 0, behavior: 'instant' });
 } else if (preserveScroll && generation === routeVersion) {
 window.scrollTo({ top: scrollPosition });
 }
}

function closeStream() {
 if (eventSource) {
 eventSource.close();
 eventSource = null;
 }
}

function connectStream() {
 closeStream();
 if (typeof EventSource === 'undefined') {
 setStreamStatus('offline');
 return;
 }
 setStreamStatus('connecting');
 eventSource = new EventSource('/api/stream');
 eventSource.onopen = () => {
 setStreamStatus('live');
 };
 eventSource.addEventListener('prices', (event) => {
 try {
 const data = JSON.parse(event.data);
 if (Array.isArray(data.quotes)) updateQuotes(data.quotes);
 setStreamStatus('live');
 } catch (error) {
 console.error('[stream prices]', error);
 }
 });
 eventSource.onerror = () => {
 setStreamStatus('reconnecting');
 };
}

function setSidebar(open) {
 const sidebar = document.getElementById('sidebar');
 const scrim = document.querySelector('[data-sidebar-scrim]');
 if (!sidebar || !scrim) return;
 sidebar.classList.toggle('is-open', open);
 scrim.classList.toggle('is-visible', open);
 document.body.classList.toggle('sidebar-open', open);
 for (const button of document.querySelectorAll('[data-mobile-menu]')) {
 button.setAttribute('aria-expanded', String(open));
 }
}

function buildShell(user) {
 const displayName = user.displayName || user.username || '者';
 const safeName = String(displayName).replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]));
 const safeUsername = String(user.username || '').replace(/[<>&]/g, '');
 const topLinks = NAV_ITEMS.filter((item) => item.top !== false).map((item) => `<a class="top-nav-link" href="${item.href}" data-nav="${item.id}">
 ${icon(item.icon, 17)}<span>${item.label}</span>${icon('gateCaret', 12, 'nav-caret')}
 </a>`).join('');
 const drawerLinks = NAV_ITEMS.map((item) => `<a class="nav-link" href="${item.href}" data-nav="${item.id}">
 ${icon(item.icon, 19)}<span>${item.label}</span>${item.id === 'trade' ? '<small>SPOT</small>' : ''}
 </a>`).join('');
 const dockLinks = NAV_ITEMS.filter((item) => DOCK_IDS.includes(item.id)).map((item) => `<a class="dock-link" href="${item.href}" data-nav="${item.id}" data-dock="true">
 <span class="dock-icon">${icon(item.icon, 20)}</span><span>${item.label}</span>
 </a>`).join('');

 app.innerHTML = `<div class="exchange-shell">
  <div class="market-ribbon" aria-label="Lumen 实时市场行情">
  <div class="ribbon-fallback">
  <div class="ribbon-caption">${icon('bolt', 13)}<span>LUMEN PULSE</span></div>
  <div class="ribbon-viewport"><div class="ribbon-track" data-ribbon-track></div></div>
  <div class="ribbon-badge"><i></i><span data-ribbon-badge>连接中</span></div>
  </div>
  </div>
 <header class="exchange-header">
 <div class="header-inner">
 <button type="button" class="icon-button mobile-menu mobile-menu-top" data-mobile-menu aria-controls="sidebar" aria-expanded="false" aria-label="打开导航菜单">${icon('menu', 20)}</button>
 <div class="header-brand">${brandBlock({ href: '#/dashboard' })}</div>
 <nav class="top-nav" aria-label="主导航">${topLinks}</nav>
 <div class="header-actions">
 ${localeSwitcher('header')}
  ${themeButton()}
 <span class="stream-pill is-connecting" data-stream-pill role="status"><i></i><span data-stream-label>正在连接行情…</span></span>
 <a class="btn btn-lime btn-sm topbar-trade-link" href="#/trade?symbol=BTC%2FUSDT">${icon('bolt', 15)} <span>交易</span></a>
  <a class="topbar-avatar" href="#/account" data-user-avatar data-avatar-size="32" data-i18n-ignore aria-label="个人中心" title="个人中心">${avatarMarkup(user.avatar, 32)}</a>
 <button type="button" class="icon-button header-logout" id="logout-button" aria-label="退出登录" title="退出登录">${icon('logout', 18)}</button>
 </div>
 </div>
 </header>
 <div class="workspace-titlebar">
 <div class="titlebar-left">
 <button type="button" class="icon-button mobile-menu" id="mobile-menu" data-mobile-menu aria-controls="sidebar" aria-expanded="false" aria-label="打开导航菜单">${icon('menu', 20)}</button>
 <div class="topbar-crumb"><span>Lumen Exchange</span>${icon('chevronRight', 12)}<strong data-route-title>总览</strong></div>
 </div>
 <div class="titlebar-right"><span class="titlebar-live"><i></i><span data-market-source-label>正在同步行情</span></span><span class="titlebar-divider"></span><span data-market-sync-label>15 个市场</span></div>
 </div>
 <button type="button" class="sidebar-scrim" data-sidebar-scrim aria-label="关闭导航菜单" tabindex="-1"></button>
 <aside class="sidebar exchange-drawer" id="sidebar" aria-label="侧边导航">
 <div class="sidebar-brand">${brandBlock({ href: '#/dashboard' })}</div>
 <div class="drawer-caption">TRADING TERMINAL</div>
 <nav class="side-nav" aria-label="移动端主导航">${drawerLinks}</nav>
 <div class="sidebar-bottom">
 <div class="sidebar-demo-card">
 <span class="demo-card-icon">${icon('shield', 19)}</span>
 <div><strong>公开行情 · 链上钱包</strong><span>TRC20 / ERC20 · 链上 USDT</span></div>
 </div>
 <div class="sidebar-profile">
  <a class="sidebar-avatar" href="#/account" data-user-avatar data-avatar-size="38" data-i18n-ignore aria-label="个人中心" title="个人中心">${avatarMarkup(user.avatar, 38)}</a>
 <div class="profile-copy"><strong data-user-display-name>${safeName}</strong><span>@${safeUsername}</span></div>
 <button type="button" class="icon-button" data-sidebar-logout aria-label="退出登录" title="退出登录">${icon('logout', 18)}</button>
 </div>
 </div>
 </aside>
 <main id="view" class="view exchange-view" tabindex="-1"></main>
 <footer class="app-footer exchange-footer"><span>LUMEN EXCHANGE · PUBLIC MARKET DATA</span><span>公开行情仅供参考 · 数字资产价格波动较大 · 不构成投资建议</span></footer>
 <nav class="mobile-dock" aria-label="底部导航">${dockLinks}</nav>
 </div>`;
 appMounted = true;
 updateStreamPill();
 updateRibbon();

 const onUserUpdated = (event) => {
  const patch = event.detail || {};
  if (state.user) Object.assign(state.user, patch);
  const current = state.user || user;
  for (const slot of document.querySelectorAll('[data-user-avatar]')) {
   slot.innerHTML = avatarMarkup(current.avatar, Number(slot.dataset.avatarSize) || 32);
  }
  const name = document.querySelector('[data-user-display-name]');
  if (name && current.displayName) name.textContent = current.displayName;
 };
 window.addEventListener('lumen:user-updated', onUserUpdated);
 shellCleanups.push(() => window.removeEventListener('lumen:user-updated', onUserUpdated));

 streamPillUnsubscribe = subscribe((event) => {
 if (event.type === 'stream' || event.type === 'data-status') updateStreamPill();
 if (event.type === 'markets' || event.type === 'prices') updateRibbon();
 });

 const onKeyDown = (event) => {
 if (event.key === 'Escape') setSidebar(false);
 };
 const onNavClick = (event) => {
 if (event.target.closest('a[href^="#/"]')) setSidebar(false);
 };
 window.addEventListener('keydown', onKeyDown);
 app.addEventListener('click', onNavClick);
 shellCleanups.push(() => window.removeEventListener('keydown', onKeyDown));
 shellCleanups.push(() => app.removeEventListener('click', onNavClick));

 for (const button of document.querySelectorAll('[data-mobile-menu]')) {
 button.addEventListener('click', () => {
 setSidebar(!document.getElementById('sidebar').classList.contains('is-open'));
 });
 }
 document.querySelector('[data-sidebar-scrim]').addEventListener('click', () => setSidebar(false));
 document.getElementById('logout-button').addEventListener('click', logout);
 document.querySelector('[data-sidebar-logout]')?.addEventListener('click', logout);
}

function teardownShell() {
 cleanupRoute();
 closeStream();
 if (streamPillUnsubscribe) {
 streamPillUnsubscribe();
 streamPillUnsubscribe = null;
 }
 for (const cleanup of shellCleanups) {
 try { cleanup(); } catch { /* ignore */ }
 }
 shellCleanups = [];
 appMounted = false;
 route = null;
 setSidebar(false);
 document.body.classList.remove('app-mode', 'sidebar-open');
}

async function startAuthenticated(user) {
 state.user = user;
 document.body.classList.remove('auth-mode', 'landing-mode');
 document.body.classList.add('app-mode');
 buildShell(user);
 connectStream();
 try {
 const [markets, dataStatus] = await Promise.all([
 api('/markets'),
 api('/data-status').catch(() => null),
 ]);
 if (!state.user || !appMounted) return;
 setMarkets(markets);
 if (dataStatus) setDataStatus(dataStatus);
 } catch (error) {
 if (error?.status === 401) {
 await expireSession('登录状态已失效，请重新登录。');
 return;
 }
 // Pages can still show a useful error state if the first market snapshot fails.
 }
 const parsed = parseRoute();
 if (!parsed.route) {
 window.history.replaceState(null, '', '#/dashboard');
 }
 await renderRoute();
}

async function logout() {
 const confirmed = await confirmDialog({
 title: '退出当前账户？',
 message: '退出后会回到 Lumen Exchange 首页。你的账户资产、委托与账单已保存，下次登录可以继续使用。',
 confirmLabel: '确认退出',
 cancelLabel: '继续使用',
 });
 if (!confirmed) return;
 try {
 await api('/auth/logout', { method: 'POST', body: {} });
 } catch {
 // Clear the local view regardless; the server-side cookie expires on its own.
 }
 showLogin();
 toast('已退出当前账户', 'info');
}

async function expireSession(message) {
 showLogin();
 if (message) toast(message, 'error');
}

function showLogin() {
 teardownShell();
 closeModal();
 resetState();
 state.user = null;
 document.body.classList.add('auth-mode', 'landing-mode');
 document.body.classList.remove('app-mode');
 document.title = 'Lumen Exchange · 公开行情与数字资产实验平台';
 renderLogin(app, {
 onLogin: (user) => {
 closeModal();
 startAuthenticated(user).catch((error) => {
 console.error('[enter app]', error);
 toast(error?.message || '进入交易终端时出错，请重试', 'error');
 if (!appMounted) showLogin();
 });
 },
 });
}

function showBootError(error) {
 document.body.classList.add('auth-mode');
 app.innerHTML = `<div class="boot-screen"><div class="boot-panel">
 ${brandMark('md')}
 <span class="eyebrow">LOCAL CONNECTION</span>
 <h1>交易服务暂时没有响应</h1>
 <p>${String(error?.message || '请确认已从项目目录启动服务，并通过 localhost 打开页面。').replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]))}</p>
 <div class="error-state-actions"><button type="button" class="btn btn-lime" id="boot-retry">${icon('refresh', 16)} 重新连接服务</button></div>
 </div></div>`;
 document.getElementById('boot-retry').addEventListener('click', boot);
}

async function boot() {
 document.body.classList.remove('app-mode', 'sidebar-open');
 appMounted = false;
 state.user = null;
 document.title = 'Lumen Exchange · 公开行情与数字资产实验平台';
 app.innerHTML = `<div class="boot-screen" role="status" aria-live="polite">
 <div class="boot-brand">${brandMark('md')}<span class="boot-wordmark">LUMEN <small>EXCHANGE</small></span></div>
 <div class="boot-loader"><i></i><span>正在打开交易终端…</span></div>
 </div>`;
 try {
 const data = await api('/me', { timeoutMs: 8000 });
 if (data?.user?.username) {
 await startAuthenticated(data.user);
 return;
 }
 } catch (error) {
 if (error?.status !== 401) {
 showBootError(error);
 return;
 }
 }
 showLogin();
}

window.addEventListener('hashchange', () => {
 if (!state.user || !appMounted) return;
 renderRoute();
});

boot();
