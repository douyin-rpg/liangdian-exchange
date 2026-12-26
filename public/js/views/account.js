import { api } from '../api.js';
import { changeTone, escapeHtml, fmtDate, fmtPct, fmtPrice, fmtTime, fmtUsdt } from '../format.js';
import { icon } from '../icons.js';
import { confirmDialog, toast } from '../ui.js';
import { localeSwitcher, setLocale } from '../i18n.js';
import { coinMark } from '../charts.js';
import { SYSTEM_AVATARS, avatarMarkup, normalizeAvatar } from '../avatar.js';
import qrcode from '../vendor/qrcode.mjs';

const COUNTRIES = [
 ['CN', '中国大陆'], ['HK', '中国香港'], ['MO', '中国澳门'], ['TW', '中国台湾'],
 ['US', '美国'], ['GB', '英国'], ['CA', '加拿大'], ['AU', '澳大利亚'], ['NZ', '新西兰'],
 ['SG', '新加坡'], ['MY', '马来西亚'], ['JP', '日本'], ['KR', '韩国'], ['DE', '德国'],
 ['FR', '法国'], ['ES', '西班牙'], ['IT', '意大利'], ['NL', '荷兰'], ['CH', '瑞士'],
 ['SE', '瑞典'], ['AE', '阿联酋'], ['TH', '泰国'], ['VN', '越南'], ['ID', '印度尼西亚'],
 ['PH', '菲律宾'], ['IN', '印度'], ['BR', '巴西'], ['MX', '墨西哥'], ['OTHER', '其他'],
];
const CURRENCIES = [['USD', 'USD · 美元'], ['EUR', 'EUR · 欧元'], ['CNY', 'CNY · 人民币'], ['JPY', 'JPY · 日元'], ['GBP', 'GBP · 英镑'], ['HKD', 'HKD · 港币']];

const KYC_STATUS = {
 pending: ['审核中', 'status-neutral'],
 approved: ['已通过', 'status-positive'],
 rejected: ['未通过', 'status-negative'],
};

function loadingCard(title) {
 return `<div class="page-stack acct-page"><div class="skeleton skeleton-title"></div><div class="skeleton skeleton-subtitle"></div><div class="skeleton skeleton-panel"></div></div>`;
}

function pageHead(kicker, title, lead, extra = '') {
 return `<header class="acct-head">
 <div><span class="eyebrow">${escapeHtml(kicker)}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(lead)}</p></div>
 ${extra ? `<div class="acct-head-extra">${extra}</div>` : ''}
 </header>`;
}

function inviteLink(code) {
 const url = new URL(window.location.href);
 url.search = `?ref=${encodeURIComponent(code || '')}`;
 url.hash = '';
 return url.toString();
}

async function copyText(text, message = '已复制') {
 try {
 await navigator.clipboard.writeText(text);
 toast(message);
 } catch {
 const area = document.createElement('textarea');
 area.value = text;
 area.style.position = 'fixed';
 area.style.opacity = '0';
 document.body.appendChild(area);
 area.select();
 try {
 document.execCommand('copy');
 toast(message);
 } catch {
 toast('浏览器未允许复制，请手动选择内容', 'error');
 }
 area.remove();
 }
}

function kycLevelText(level) {
 if (Number(level) >= 2) return 'Lv2 高级认证';
 if (Number(level) >= 1) return 'Lv1 基础认证';
 return '尚未认证';
}

function levelBadge(level) {
 return Number(level) >= 1
 ? `<span class="acct-chip is-ok">${icon('check', 12)} ${kycLevelText(level)}</span>`
 : `<span class="acct-chip is-wait">${icon('idCard', 12)} 未认证</span>`;
}

function emptyRow(title, text, href = '', action = '') {
 return `<div class="acct-empty"><span>${icon('info', 22)}</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p>${href ? `<a class="btn btn-ghost btn-sm" href="${href}">${escapeHtml(action)}</a>` : ''}</div>`;
}

/* ------------------------------------------------------------------ */
/* 我的 */
/* ------------------------------------------------------------------ */

export async function renderAccount(root, ctx) {
 const [data, wallet, portfolio, analytics, marketsData, recentOrders] = await Promise.all([
 api('/account/overview'),
 api('/wallet/overview'),
 api('/portfolio').catch(() => null),
 api('/analytics/overview').catch(() => null),
 api('/markets').catch(() => []),
 api('/orders?limit=5').catch(() => []),
 ]);
 if (!ctx.isActive()) return;
 const me = data.user;
 const vip = data.vip || null;
 const vipFeeLabel = vip ? `${Number(vip.feePct || 0).toFixed(2)}%` : '—';
 const code = data.team.referralCode;
 const markets = Array.isArray(marketsData) ? marketsData : [];
 const leaders = [...markets]
 .filter((market) => market && Number.isFinite(Number(market.price)))
 .sort((a, b) => Number(b.marketCap || 0) - Number(a.marketCap || 0))
 .slice(0, 5);
 const orders = Array.isArray(recentOrders) ? recentOrders : [];
 const components = analytics?.components || {};
 const spotValue = Number(components.spot ?? portfolio?.totalUsdt ?? 0) || 0;
 const contractValue = Number(components.contract ?? 0) || 0;
 const receivablesValue = Number(components.receivables ?? 0) || 0;
 const liabilitiesValue = Math.abs(Number(components.liabilities ?? 0)) || 0;
 const totalAssets = Number(analytics?.totalAssets ?? portfolio?.totalUsdt ?? wallet.balance.total ?? 0) || 0;
 const availableUsdt = Number(portfolio?.availableUsdt ?? wallet.balance.available ?? 0) || 0;
 const btcMarket = markets.find((market) => market.symbol === 'BTC/USDT');
 const btcEquivalent = btcMarket && Number(btcMarket.price) > 0 ? totalAssets / Number(btcMarket.price) : null;
 const todayPnl = analytics?.todayPnl == null ? null : Number(analytics.todayPnl);
 const totalReturnPct = analytics?.totalReturnPct == null ? null : Number(analytics.totalReturnPct);
 const todayReturnPct = analytics?.todayReturnPct == null ? null : Number(analytics.todayReturnPct);
 const pnlTone = todayPnl == null ? 'flat' : changeTone(todayPnl);
 const returnTone = totalReturnPct == null ? 'flat' : changeTone(totalReturnPct);
 const signedUsdt = (value) => value == null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${fmtUsdt(Math.abs(value))}`;
 const signedPct = (value) => value == null ? '—' : fmtPct(value);
 const assetSlices = [
  ['现货钱包', spotValue, 'blue'],
  ['合约权益', contractValue, 'green'],
  ['待结收益', receivablesValue, 'gold'],
  ['负债', liabilitiesValue, 'red'],
 ];
 const slicesTotal = Math.max(1, assetSlices.reduce((sum, item) => sum + Math.max(0, Number(item[1]) || 0), 0));
 const navItems = [
  ['overview', '总览', '#/account'],
  ['portfolio', '资产', '#/portfolio'],
  ['trendUp', '资产报告', '#/analytics'],
  ['ledger', '资金账单', '#/ledger'],
  ['wallet', '钱包', '#/wallet?tab=deposit'],
  ['idCard', '身份认证', '#/kyc'],
  ['lockKey', '安全设置', '#/security'],
  ['sliders', '偏好设置', '#/settings'],
  ['users', '我的团队', '#/team'],
  ['share', '分享邀请', '#/share'],
  ['bank', '银行卡', '#/wallet?tab=cards'],
  ['headset', '在线客服', '#/support'],
  ['info', '关于我们', '#/about'],
 ];
 const quickServices = [
  ['download', '充值', '链上入金', '#/wallet?tab=deposit', 'blue'],
  ['send', '提现', '申请与审核', '#/wallet?tab=withdraw', 'green'],
  ['swap', '闪兑', '币币兑换', '#/swap', 'purple'],
  ['contracts', '合约', '永续交易', '#/contracts', 'gold'],
  ['loans', '借币', '质押借币', '#/loans', 'blue'],
  ['lock', '锁仓', '定期理财', '#/lockup', 'green'],
  ['headset', '客服', '在线支持', '#/support', 'pink'],
 ];
 const statusLabel = { open: '委托中', filled: '已成交', cancelled: '已撤单' };
 const sideLabel = { buy: '买入', sell: '卖出' };
 root.innerHTML = `<div class="page-stack acct-page acct2-page">
 <div class="acct2-layout">
 <aside class="acct2-side">
 <div class="acct2-side-title"><span class="eyebrow">ACCOUNT CENTER</span><strong>个人中心</strong></div>
 <nav class="acct2-nav" aria-label="个人中心导航">
 ${navItems.map(([glyph, label, href]) => `<a class="acct2-nav-link${href === '#/account' ? ' is-active' : ''}" href="${href}"${href === '#/account' ? ' aria-current="page"' : ''}>${icon(glyph, 17)}<span>${label}</span>${href === '#/wallet?tab=cards' ? '' : ''}</a>`).join('')}
 </nav>
 <div class="acct2-side-help"><span>${icon('headset', 20)}</span><div><strong>需要帮助？</strong><small>在线客服 7×24 小时响应</small></div><a href="#/support" aria-label="打开在线客服">${icon('chevronRight', 15)}</a></div>
 <button type="button" class="acct2-logout" data-account-logout>${icon('logout', 16)} 退出当前账户</button>
 </aside>
 <div class="acct2-content">
 <header class="acct2-head">
 <div><span class="eyebrow">OVERVIEW</span><h1>我的</h1><p>总览账户资产、收益与常用服务，管理身份认证及安全设置。</p></div>
 <div class="acct2-head-actions"><a class="btn btn-ghost btn-sm" href="#/analytics">${icon('trendUp', 15)} 资产分析报告</a><a class="btn btn-lime btn-sm" href="#/wallet?tab=deposit">${icon('download', 15)} 充值</a></div>
 </header>

 <section class="acct2-hero">
 <div class="acct2-hero-top">
 <div class="acct2-person">
 <a class="acct2-avatar" href="#/settings" data-user-avatar data-avatar-size="57" aria-label="编辑头像与资料" title="编辑头像与资料">${avatarMarkup(me.avatar, 57)}</a>
 <div class="acct2-person-copy">
 <div class="acct2-name-row"><h2>${escapeHtml(me.displayName || me.username)}</h2></div>
 <p>@${escapeHtml(me.username)} <i></i> UID ${String(me.id).padStart(6, '0')}</p>
 ${vip ? `<button type="button" class="acct2-vip-badge" data-vip-jump aria-label="查看 VIP 等级与权益">${icon('shield', 12)} <strong>${escapeHtml(vip.name)}</strong><span>现货手续费 ${vipFeeLabel}</span>${icon('chevronRight', 11)}</button>` : `<span class="acct2-since">${icon('clock', 12)} ${fmtDate(me.createdAt)}</span>`}
 </div>
 </div>
 <div class="acct2-total">
 <span class="acct2-hero-label">预估总资产 <button type="button" class="acct2-eye" aria-label="总资产已按 USDT 折算" title="总资产已按 USDT 折算">${icon('info', 13)}</button></span>
 <strong>${fmtUsdt(totalAssets)} <small>USDT</small></strong>
 <div class="acct2-subvalue">≈ ${btcEquivalent == null ? '—' : `${fmtPrice(btcEquivalent, 8)} BTC`} <span>· 含合约权益与待结收益</span></div>
 </div>
 <div class="acct2-hero-actions">
 <a class="acct2-action is-primary" href="#/wallet?tab=deposit">${icon('download', 16)} 充值</a>
 <a class="acct2-action" href="#/wallet?tab=withdraw">${icon('send', 16)} 提现</a>
 <a class="acct2-action" href="#/swap">${icon('swap', 16)} 闪兑</a>
 </div>
 </div>
 <div class="acct2-hero-stats">
 <div class="acct2-hero-stat"><span>今日盈亏</span><strong class="is-${pnlTone}">${signedUsdt(todayPnl)} <small>USDT</small></strong><small>${todayReturnPct == null ? '建立资产基准后开始统计' : `今日 ${signedPct(todayReturnPct)}`}</small></div>
 <div class="acct2-hero-stat"><span>累计收益率</span><strong class="is-${returnTone}">${signedPct(totalReturnPct)}</strong><small>${analytics ? '按净投入计算' : '暂无资产报告数据'}</small></div>
 <div class="acct2-hero-stat"><span>可用余额</span><strong>${fmtUsdt(availableUsdt)} <small>USDT</small></strong><small>可用于下单、锁仓或申请提现</small></div>
 <div class="acct2-hero-stat"><span>累计邀请返利</span><strong>${fmtUsdt(data.team.reward.totalReward)} <small>USDT</small></strong><small>${data.team.directMembers} 位直邀成员</small></div>
 </div>
 <div class="acct2-hero-code"><span>邀请码</span><code>${escapeHtml(code || '—')}</code><button type="button" class="acct2-copy" data-copy="${escapeHtml(code)}">${icon('copy', 13)} 复制邀请码</button><a href="#/share">分享邀请 ${icon('arrowUpRight', 12)}</a></div>
 </section>

 ${vip ? `<section class="panel acct2-card vip-card" id="acct2-vip" aria-labelledby="vip-title">
 <div class="acct2-card-head vip-card-head">
  <div><span class="eyebrow">VIP PROGRAM</span><h2 id="vip-title">VIP 等级与权益</h2><p class="vip-intro">按近 30 天现货成交额及合约开仓名义金额自动评定。等级越高，现货交易手续费越低，单笔提现额度越高。</p></div>
  <div class="vip-level-seal"><span>${icon('shield', 16)}</span><div><small>当前等级</small><strong>${escapeHtml(vip.name)}</strong></div></div>
 </div>
 <div class="vip-summary-grid">
  <div class="vip-progress-box">
   <div class="vip-progress-top"><span>近 30 天交易量</span><strong>${fmtUsdt(vip.volume30d)} <small>USDT</small></strong></div>
   <div class="vip-progress-track" role="progressbar" aria-label="VIP 等级进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Number(vip.progressPct).toFixed(2)}"><i style="width:${Math.max(0, Math.min(100, Number(vip.progressPct) || 0)).toFixed(2)}%"></i></div>
   <div class="vip-progress-foot"><span>${vip.next ? `距离 ${escapeHtml(vip.next.name)} 还需 ${fmtUsdt(vip.next.remainingVolume)} USDT` : '已解锁最高 VIP 等级'}</span><strong>${vip.next ? `${Number(vip.progressPct).toFixed(2)}%` : '100%'}</strong></div>
  </div>
  <div class="vip-benefit-grid">
   <div class="vip-benefit"><span class="vip-benefit-icon">${icon('trendUp', 18)}</span><div><small>现货交易手续费</small><strong>${vipFeeLabel}</strong><em>${Number(vip.feeDiscountPct) > 0 ? `较基础费率优惠 ${vip.feeDiscountPct}%` : '基础费率 · 交易量达标后自动下调'}</em></div></div>
   <div class="vip-benefit"><span class="vip-benefit-icon">${icon('wallet', 18)}</span><div><small>单笔提现上限</small><strong>${fmtUsdt(vip.withdrawalLimit, 0)} <small>USDT</small></strong><em>按当前 VIP 等级核定</em></div></div>
  </div>
 </div>
 <div class="vip-table-wrap"><table class="vip-tier-table">
  <thead><tr><th>VIP 等级</th><th>近 30 天交易量（USDT）</th><th>现货交易手续费</th><th>单笔提现上限</th><th>状态</th></tr></thead>
  <tbody>${vip.tiers.map((tier) => `<tr class="${tier.isCurrent ? 'is-current' : ''}"><td><span class="vip-tier-pill is-vip-${tier.level}">${escapeHtml(tier.name)}</span></td><td>${tier.level === 0 ? '≥ 0' : `≥ ${fmtUsdt(tier.minVolume, 0)}`}</td><td>${Number(tier.feePct).toFixed(2)}%</td><td>${fmtUsdt(tier.withdrawalLimit, 0)} USDT</td><td>${tier.isCurrent ? '<span class="vip-tier-state is-current">当前</span>' : tier.isUnlocked ? '<span class="vip-tier-state is-unlocked">已享</span>' : '<span class="vip-tier-state">未解锁</span>'}</td></tr>`).join('')}</tbody>
 </table></div>
 <p class="vip-footnote">${icon('info', 13)} VIP 等级随时按滚动 30 天的交易活动重新计算。费率下调对生效后的新成交生效；历史成交不追溯。</p>
 </section>` : ''}

 <div class="acct2-columns">
 <div class="acct2-column-main">
 <section class="panel acct2-card acct2-asset-card">
 <div class="acct2-card-head"><div><span class="eyebrow">ASSET ALLOCATION</span><h2>资产概览</h2></div><a href="#/analytics">资产分析报告 ${icon('arrowUpRight', 13)}</a></div>
 <div class="acct2-allocation">
 ${assetSlices.map(([label, value, tone]) => `<div class="acct2-alloc-row"><span class="acct2-alloc-dot is-${tone}"></span><span class="acct2-alloc-name">${label}</span><span class="acct2-alloc-value">${fmtUsdt(Math.max(0, Number(value) || 0))}</span><span class="acct2-alloc-bar"><i class="is-${tone}" style="width:${Math.max(0, Math.min(100, Number(value) / slicesTotal * 100)).toFixed(2)}%"></i></span></div>`).join('')}
 </div>
 <div class="acct2-allocation-foot"><span>${icon('shield', 14)} 净资产按 USDT 折算，已扣除借币负债</span><a href="#/portfolio">查看资产明细 ${icon('arrowUpRight', 12)}</a></div>
 </section>

 <section class="panel acct2-card acct2-market-card">
 <div class="acct2-card-head"><div><span class="eyebrow">MARKET WATCH</span><h2>市场热点</h2></div><a href="#/markets">全部市场 ${icon('arrowUpRight', 13)}</a></div>
 <div class="acct2-market-head"><span>交易对</span><span>最新价</span><span>24H 涨跌</span><span></span></div>
 <div class="acct2-market-list">
 ${leaders.length ? leaders.map((market) => `<a class="acct2-market-row" href="#/trade?symbol=${encodeURIComponent(market.symbol)}"><span class="acct2-market-name">${coinMark(market.baseAsset, market.tone, 'sm')}<span><strong>${escapeHtml(market.baseAsset)}</strong><small>${escapeHtml(market.name || '')}</small></span></span><span class="acct2-market-price">$${fmtPrice(market.price)}</span><span class="acct2-market-change is-${changeTone(market.change24hPct)}">${fmtPct(market.change24hPct)}</span><span class="acct2-market-go">${icon('arrowRight', 14)}</span></a>`).join('') : `<div class="acct2-empty">${icon('markets', 24)}<span>市场行情正在同步</span></div>`}
 </div>
 <div class="acct2-market-foot">${icon('info', 12)} 行情来自公开市场接口，价格波动较大，请谨慎决策。</div>
 </section>

 <section class="panel acct2-card acct2-orders-card">
 <div class="acct2-card-head"><div><span class="eyebrow">RECENT ORDERS</span><h2>最近订单</h2></div><a href="#/trade?symbol=BTC%2FUSDT">前往交易台 ${icon('arrowUpRight', 13)}</a></div>
 ${orders.length ? `<div class="acct2-order-list">${orders.map((order) => {
  const status = ['open', 'filled', 'cancelled'].includes(order.status) ? order.status : 'open';
  const displayPrice = order.averagePrice ?? order.limitPrice;
  return `<a class="acct2-order-row" href="#/trade?symbol=${encodeURIComponent(order.symbol)}"><span class="acct2-order-side ${order.side === 'sell' ? 'is-sell' : 'is-buy'}">${sideLabel[order.side] || order.side}</span><span class="acct2-order-symbol"><strong>${escapeHtml(order.symbol)}</strong><small>${order.type === 'limit' ? '限价委托' : '市价委托'}</small></span><span class="acct2-order-price">${displayPrice == null ? '—' : `$${fmtPrice(displayPrice)}`}</span><span class="acct2-order-status is-${status}">${statusLabel[status]}</span><time>${fmtTime(order.createdAt)}</time></a>`;
 }).join('')}</div>` : `<div class="acct2-empty">${icon('trade', 24)}<span>暂无委托记录</span><a href="#/trade?symbol=BTC%2FUSDT">开始交易 ${icon('arrowUpRight', 12)}</a></div>`}
 </section>
 </div>

 <div class="acct2-column-side">
 <section class="panel acct2-card acct2-quick-card">
 <div class="acct2-card-head"><div><span class="eyebrow">QUICK ACCESS</span><h2>快捷服务</h2></div></div>
 <div class="acct2-quick-grid">${quickServices.map(([glyph, label, sub, href, tone]) => `<a class="acct2-quick-link" href="${href}"><span class="acct2-quick-icon is-${tone}">${icon(glyph, 18)}</span><span><strong>${label}</strong><small>${sub}</small></span>${icon('chevronRight', 13)}</a>`).join('')}</div>
 </section>

 <section class="panel acct2-card acct2-invite-card">
 <div class="acct2-card-head"><div><span class="eyebrow">REFERRAL REWARDS</span><h2>邀请奖励</h2></div><a href="#/team">我的团队 ${icon('arrowUpRight', 13)}</a></div>
 <div class="acct2-referral-box"><span>邀请码</span><strong>${escapeHtml(code || '—')}</strong><button type="button" data-copy="${escapeHtml(code)}">${icon('copy', 14)} 复制</button></div>
 <div class="acct2-referral-stats"><div><span>直邀成员</span><strong>${data.team.directMembers}</strong></div><div><span>累计返利</span><strong>${fmtUsdt(data.team.reward.totalReward)} <small>USDT</small></strong></div><div><span>待发奖励</span><strong>—</strong></div></div>
 <p class="acct2-referral-note">好友完成注册并达到平台规则条件后，按层级自动结算返利。${icon('info', 12)}</p>
 </section>

 <section class="panel acct2-card acct2-kyc-card">
 <div class="acct2-card-head"><div><span class="eyebrow">ACCOUNT SECURITY</span><h2>账户与安全</h2></div><a href="#/security">安全中心 ${icon('arrowUpRight', 13)}</a></div>
 <div class="acct2-security-line"><span class="acct2-security-icon">${icon('shield', 20)}</span><span><strong>登录保护与常用管理</strong><small>管理登录密码、钱包地址、银行卡等账户设置</small></span></div>
 <div class="acct2-security-links"><a href="#/security">${icon('lockKey', 14)} 登录与安全</a><a href="#/wallet?tab=addresses">${icon('wallet', 14)} 钱包地址</a><a href="#/wallet?tab=cards">${icon('bank', 14)} 银行卡</a></div>
 </section>
 </div>
 </div>
 </div>
 </div>
 </div>`;
 root.querySelector('[data-vip-jump]')?.addEventListener('click', () => {
  root.querySelector('#acct2-vip')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
 });
 root.querySelectorAll('[data-copy]').forEach((button) => button.addEventListener('click', async () => {
 if (!button.dataset.copy) return toast('邀请码尚未生成，请刷新重试', 'error');
 await copyText(button.dataset.copy, '邀请码已复制');
 }));
 root.querySelector('[data-account-logout]')?.addEventListener('click', () => document.getElementById('logout-button')?.click());
}

/* ------------------------------------------------------------------ */
/* 安全设置 */
/* ------------------------------------------------------------------ */

export async function renderSecurity(root, ctx) {
 const data = await api('/account/overview');
 if (!ctx.isActive()) return;
 const me = data.user;
 root.innerHTML = `<div class="page-stack acct-page">
 ${pageHead('ACCOUNT SECURITY', '安全设置', '登录密码、会话与账户保护。请妥善保管密码，不要向他人透露验证码或登录凭据。')}
 <div class="acct-two-col">
 <section class="panel acct-panel">
 <div class="acct-panel-head"><span class="acct-panel-icon">${icon('lockKey', 21)}</span><div><h2>修改登录密码</h2><p>修改后会撤销你在其他设备上的登录会话。</p></div></div>
 <form class="acct-form" data-password-form novalidate>
 <div class="acct-field"><label for="pw-current">当前密码</label><input id="pw-current" name="currentPassword" type="password" autocomplete="current-password" required placeholder="输入当前登录密码"></div>
 <div class="acct-field"><label for="pw-new">新密码</label><input id="pw-new" name="newPassword" type="password" autocomplete="new-password" required minlength="8" placeholder="至少 8 位，建议包含字母与数字"><small>8–72 位字符；不要与其他网站共用。</small></div>
 <div class="acct-field"><label for="pw-confirm">确认新密码</label><input id="pw-confirm" name="confirmPassword" type="password" autocomplete="new-password" required placeholder="再次输入新密码"></div>
 <div class="acct-form-foot"><span class="acct-form-note">${icon('shield', 14)} 密码采用 scrypt 哈希加密存储，平台不会保存明文密码。</span><button type="submit" class="btn btn-lime">${icon('check', 15)} 保存新密码</button></div>
 </form>
 </section>
 <aside class="acct-side-stack">
 <section class="panel acct-note-card"><span class="eyebrow">ACCOUNT</span><h3>@${escapeHtml(me.username)}</h3><p>${escapeHtml(me.displayName || '')} · ${kycLevelText(data.kyc.level)}</p><dl><div><dt>会话方式</dt><dd>HttpOnly Cookie</dd></div><div><dt>会话有效期</dt><dd>7 天</dd></div><div><dt>登录保护</dt><dd>失败限流</dd></div></dl></section>
 <section class="acct-note-card acct-safe-note">${icon('shield', 19)}<div><strong>安全提醒</strong><p>请勿把密码、验证码或证件照片发给任何人。平台管理员不会向你索要登录密码。</p></div></section>
 </aside>
 </div>
 </div>`;
 const form = root.querySelector('[data-password-form]');
 form?.addEventListener('submit', async (event) => {
 event.preventDefault();
 const data = new FormData(form);
 if (data.get('newPassword') !== data.get('confirmPassword')) {
 toast('两次输入的新密码不一致', 'error');
 return;
 }
 const button = form.querySelector('button[type="submit"]');
 button.disabled = true;
 try {
 await api('/account/password', { method: 'POST', body: { currentPassword: data.get('currentPassword'), newPassword: data.get('newPassword') } });
 form.reset();
 toast('密码已更新，其他登录会话已撤销');
 } catch (error) {
 toast(error.message || '密码修改失败', 'error');
 } finally {
 button.disabled = false;
 }
 });
}

/* ------------------------------------------------------------------ */
/* 设置 */
/* ------------------------------------------------------------------ */

export async function renderSettings(root, ctx) {
 const data = await api('/account/overview');
 if (!ctx.isActive()) return;
 const me = data.user;
 root.innerHTML = `<div class="page-stack acct-page">
 ${pageHead('PREFERENCES', '设置', '选择系统头像、显示名称、默认法币与界面语言。')}
 <div class="acct-two-col">
 <section class="panel acct-panel">
 <div class="acct-panel-head"><span class="acct-panel-icon">${icon('sliders', 21)}</span><div><h2>个人偏好</h2><p>用于界面的显示设置。</p></div></div>
 <form class="acct-form" data-settings-form novalidate>
 <div class="avatar-picker">
 <div class="avatar-picker-head">
 <span class="avatar-picker-preview" data-avatar-preview>${avatarMarkup(me.avatar, 58)}</span>
 <div class="avatar-picker-copy"><strong>选择系统头像</strong><small>从系统自带头像中选一个，保存后同步显示在顶部导航与个人中心。</small></div>
 </div>
 <div class="avatar-options" role="radiogroup" aria-label="选择系统头像">
 ${SYSTEM_AVATARS.map((avatar) => `<label class="avatar-option${avatar.id === normalizeAvatar(me.avatar) ? ' is-selected' : ''}"><input type="radio" name="avatar" value="${avatar.id}" ${avatar.id === normalizeAvatar(me.avatar) ? 'checked' : ''}><span>${avatarMarkup(avatar.id, 38)}</span><span class="avatar-option-name">${avatar.label}</span></label>`).join('')}
 </div>
 </div>
 <div class="acct-field"><label for="settings-name">显示名称</label><input id="settings-name" name="displayName" maxlength="24" autocomplete="nickname" value="${escapeHtml(me.displayName || '')}" required><small>展示在总览问候语与后台用户列表。</small></div>
 <div class="acct-field"><label for="settings-currency">默认法币</label><select id="settings-currency" name="defaultCurrency">${CURRENCIES.map(([code, label]) => `<option value="${code}" ${me.defaultCurrency === code ? 'selected' : ''}>${label}</option>`).join('')}</select><small>作为资产展示的默认法币偏好；账户余额与交易结算以 USDT 计价。</small></div>
 <div class="acct-form-foot"><span class="acct-form-note">${icon('info', 14)} 设置保存后立即生效。</span><button type="submit" class="btn btn-lime">${icon('check', 15)} 保存设置</button></div>
 </form>
 </section>
 <aside class="acct-side-stack">
 <section class="panel acct-panel acct-language-panel"><div class="acct-panel-head"><span class="acct-panel-icon">${icon('globe', 21)}</span><div><h2>界面语言</h2><p>支持简体中文、English、日本語、한국어、Español。</p></div></div><div class="acct-locale-select">${localeSwitcher('settings')}</div><small>切换后立即生效，并在浏览器中记住你的选择。</small></section>
 <a class="acct-backlink" href="#/account">${icon('arrowLeft', 15)} 返回我的</a>
 </aside>
 </div>
 </div>`;
 const settingsForm = root.querySelector('[data-settings-form]');
 settingsForm?.querySelectorAll('input[name="avatar"]').forEach((radio) => {
  radio.addEventListener('change', () => {
   if (!radio.checked) return;
   settingsForm.querySelectorAll('.avatar-option').forEach((option) => option.classList.toggle('is-selected', option.contains(radio)));
   const preview = settingsForm.querySelector('[data-avatar-preview]');
   if (preview) preview.innerHTML = avatarMarkup(radio.value, 58);
  });
 });
 settingsForm?.addEventListener('submit', async (event) => {
 event.preventDefault();
 const form = event.currentTarget;
 const button = form.querySelector('button[type="submit"]');
 button.disabled = true;
 const data = new FormData(form);
 try {
 const result = await api('/account/preferences', { method: 'PATCH', body: { displayName: data.get('displayName'), defaultCurrency: data.get('defaultCurrency'), avatar: data.get('avatar') } });
 if (result?.user) window.dispatchEvent(new CustomEvent('lumen:user-updated', { detail: result.user }));
 toast('设置已保存');
 await ctx.refresh();
 return result;
 } catch (error) {
 toast(error.message || '设置保存失败', 'error');
 } finally {
 button.disabled = false;
 }
 });
}

/* ------------------------------------------------------------------ */
/* 身份认证 */
/* ------------------------------------------------------------------ */

function readDataUrl(file) {
 return new Promise((resolve, reject) => {
 const reader = new FileReader();
 reader.onload = () => resolve(String(reader.result));
 reader.onerror = () => reject(new Error('无法读取图片，请重试'));
 reader.readAsDataURL(file);
 });
}

async function prepareImage(file) {
 if (!file) throw new Error('请选择图片');
 if (!file.type.startsWith('image/')) throw new Error('请选择 JPG、PNG 或 WebP 图片');
 if (file.size > 12 * 1024 * 1024) throw new Error('单张图片不能超过 12MB');
 const dataUrl = await readDataUrl(file);
 const image = await new Promise((resolve, reject) => {
 const img = new Image();
 img.onload = () => resolve(img);
 img.onerror = () => reject(new Error('图片无法识别，请重新选择'));
 img.src = dataUrl;
 });
 const maxSide = 1280;
 const scale = Math.min(1, maxSide / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
 const canvas = document.createElement('canvas');
 canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
 canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
 const context = canvas.getContext('2d');
 context.fillStyle = '#ffffff';
 context.fillRect(0, 0, canvas.width, canvas.height);
 context.drawImage(image, 0, 0, canvas.width, canvas.height);
 return canvas.toDataURL('image/jpeg', 0.82);
}

function uploadField(id, label, hint) {
 return `<label class="acct-upload" for="${id}">
 <input id="${id}" type="file" accept="image/png,image/jpeg,image/webp" hidden data-kyc-file="${id}">
 <span class="acct-upload-empty" data-upload-empty><span>${icon('idCard', 22)}</span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(hint)}</small></span>
 <img alt="${escapeHtml(label)}" data-upload-preview hidden>
 <span class="acct-upload-change" data-upload-change hidden>${icon('refresh', 12)} 更换图片</span>
 </label>`;
}

function kycFormBase(kyc) {
 const latest = kyc.latest;
 const defaults = latest && latest.status === 'rejected' ? latest : {};
 return `<form class="acct-form" data-kyc-form="1" novalidate>
  <div class="acct-field-row">
  <div class="acct-field"><label for="kyc-country">证件签发国家或地区</label><select id="kyc-country" name="country" required><option value="" disabled ${defaults.country ? '' : 'selected'}>请选择国家或地区</option>${COUNTRIES.map(([code, label]) => `<option value="${code}" ${defaults.country === code ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
 <div class="acct-field"><label for="kyc-doc-type">证件类型</label><select id="kyc-doc-type" name="documentType" required><option value="id_card">身份证</option><option value="passport" ${defaults.documentType === 'passport' ? 'selected' : ''}>护照</option></select></div>
 </div>
 <div class="acct-field-row">
 <div class="acct-field"><label for="kyc-name">证件姓名</label><input id="kyc-name" name="fullName" autocomplete="name" placeholder="与证件完全一致" maxlength="80" value="${escapeHtml(defaults.fullName || '')}" required></div>
 <div class="acct-field"><label for="kyc-number">证件号码</label><input id="kyc-number" name="documentNumber" autocomplete="off" spellcheck="false" placeholder="身份证号或护照号" maxlength="40" value="${escapeHtml(defaults.documentNumber || '')}" required></div>
 </div>
 <div class="acct-upload-row">
 ${uploadField('kyc-front', '证件人像面', '点击上传身份证人像面 / 护照资料页')}
 ${uploadField('kyc-back', '证件国徽面', '点击上传身份证国徽面 / 护照备注页')}
 </div>
 <p class="acct-form-note">${icon('shield', 14)} 图片经压缩后保存，仅用于平台实名审核，不作其他用途。</p>
 <div class="acct-form-foot"><span class="acct-form-note">提交后状态为「审核中」。</span><button type="submit" class="btn btn-lime">${icon('idCard', 15)} 提交基础认证</button></div>
 </form>`;
}

export async function renderKyc(root, ctx) {
 const kyc = await api('/kyc');
 if (!ctx.isActive()) return;
 const level = Number(kyc.level || 0);
 const latest = kyc.latest;
 const pending = latest?.status === 'pending';
 const banner = latest?.status === 'rejected'
 ? `<div class="acct-alert is-negative">${icon('info', 17)}<div><strong>上次申请未通过</strong><p>${escapeHtml(latest.reason || '资料未通过审核，请更新后重新提交。')}</p></div></div>`
 : pending
 ? `<div class="acct-alert is-wait">${icon('clock', 17)}<div><strong>Lv${latest.level} 认证审核中</strong><p>管理员审核后将更新认证等级，请耐心等待。${latest.reason ? ` ${escapeHtml(latest.reason)}` : ''}</p></div></div>`
 : '';
 const baseDone = level >= 1;
 const advancedDone = level >= 2;
 const history = kyc.history.length ? `<div class="acct-history">${kyc.history.map((row) => {
 const [label, cls] = KYC_STATUS[row.status] || [row.status, 'status-neutral'];
 const documentLabel = row.documentType === 'passport' ? '护照' : '身份证';
 return `<article class="acct-history-row"><span class="acct-row-icon">${icon('idCard', 18)}</span><div><strong>Lv${row.level} ${row.level === 1 ? '基础认证' : '高级认证'} <span class="funding-status ${cls}">${label}</span></strong><p>${escapeHtml(row.fullName || '')} · ${documentLabel}${row.country ? ` · ${escapeHtml(row.country)}` : ''} · 提交于 ${fmtTime(row.createdAt)}</p>${row.reason ? `<small>审核备注：${escapeHtml(row.reason)}</small>` : ''}</div></article>`;
 }).join('')}</div>` : emptyRow('还没有认证记录', '完成基础认证后才可以绑定提现地址、银行卡并发起提现。');

 root.innerHTML = `<div class="page-stack acct-page">
 ${pageHead('IDENTITY VERIFICATION', '身份认证', '完成分层认证，解锁地址绑定与提现能力。认证资料仅用于平台身份核验与提现审核，由审核人员人工审核。', `<span class="acct-chip ${level >= 2 ? 'is-ok' : level >= 1 ? 'is-info' : 'is-wait'}">${icon('idCard', 13)} ${kycLevelText(level)}</span>`)}
 ${banner}
 <div class="acct-level-grid">
 <section class="panel acct-level-card ${baseDone ? 'is-done' : ''}">
 <div class="acct-level-top"><span class="acct-level-no">LV 01</span>${baseDone ? `<span class="acct-chip is-ok">${icon('check', 12)} 已完成</span>` : pending && latest?.level === 1 ? `<span class="acct-chip is-wait">审核中</span>` : `<span class="acct-chip is-wait">待认证</span>`}</div>
 <h2>基础认证</h2><p>上传身份证或护照，核对证件姓名、号码与签发国家。</p>
 <ul><li>${icon('check', 13)} 绑定加密货币钱包地址</li><li>${icon('check', 13)} 绑定银行卡</li><li>${icon('check', 13)} 发起提现申请</li></ul>
 </section>
 <section class="panel acct-level-card ${advancedDone ? 'is-done' : ''}">
 <div class="acct-level-top"><span class="acct-level-no">LV 02</span>${advancedDone ? `<span class="acct-chip is-ok">${icon('check', 12)} 已完成</span>` : `<span class="acct-chip is-wait">需 Lv1</span>`}</div>
 <h2>高级认证</h2><p>在基础认证通过后，补充一张手持本人证件的自拍照片。</p>
 <ul><li>${icon('check', 13)} 提升账户信任等级</li><li>${icon('check', 13)} 展示高级认证标识</li><li>${icon('check', 13)} 需要后台再次人工审核</li></ul>
 </section>
 </div>
  ${!baseDone && !pending ? `<section class="panel acct-panel"><div class="acct-panel-head"><span class="acct-panel-icon">${icon('idCard', 21)}</span><div><h2>进行基础认证</h2><p>请选择证件签发国家或地区，并上传当地支持的身份证或护照。</p></div></div>${kycFormBase(kyc)}</section>` : ''}
 ${baseDone && !advancedDone && !pending ? `<section class="panel acct-panel"><div class="acct-panel-head"><span class="acct-panel-icon">${icon('user', 21)}</span><div><h2>进行高级认证</h2><p>请手持本人证件拍照，确保面部与证件信息清晰可见。</p></div></div>
 <form class="acct-form" data-kyc-advanced novalidate>
 <div class="acct-upload-row acct-upload-row-single">${uploadField('kyc-selfie', '手持证件自拍', '点击上传一张手持本人证件的正面自拍')}</div>
 <p class="acct-form-note">${icon('shield', 14)} 仅用于平台后台人工审核，不作其他用途。</p>
 <div class="acct-form-foot"><span class="acct-form-note">照片经压缩后上传。</span><button type="submit" class="btn btn-lime">${icon('user', 15)} 提交高级认证</button></div>
 </form></section>` : ''}
 ${baseDone && !advancedDone && pending && latest?.level === 2 ? '' : ''}
 <section class="panel acct-panel acct-history-panel"><div class="acct-panel-head"><span class="acct-panel-icon">${icon('clock', 21)}</span><div><h2>认证记录</h2><p>最近提交与审核结果。</p></div></div>${history}</section>
 </div>`;

 const states = {};
 const preview = async (input, key) => {
 const file = input.files?.[0];
 if (!file) return;
 try {
 states[key] = await prepareImage(file);
 const label = input.closest('.acct-upload');
 const image = label.querySelector('img');
 image.src = states[key];
 image.hidden = false;
 label.classList.add('has-preview');
 label.querySelector('[data-upload-empty]').hidden = true;
 label.querySelector('[data-upload-change]').hidden = false;
 } catch (error) {
 toast(error.message || '图片读取失败', 'error');
 input.value = '';
 }
 };
 root.querySelectorAll('[data-kyc-file]').forEach((input) => input.addEventListener('change', () => preview(input, input.dataset.kycFile)));

  root.querySelector('[data-kyc-form]')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const country = String(formData.get('country') || '').trim();
  if (!country) {
   toast('请选择证件签发国家或地区', 'error');
   form.querySelector('#kyc-country')?.focus();
   return;
  }
  if (!states['kyc-front'] || !states['kyc-back']) {
   toast('请先上传证件人像面和国徽面两张照片', 'error');
   return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
   await api('/kyc', { method: 'POST', body: {
   level: 1, country, documentType: formData.get('documentType'),
   fullName: formData.get('fullName'), documentNumber: formData.get('documentNumber'),
 documentFront: states['kyc-front'], documentBack: states['kyc-back'],
 } });
 toast('基础认证申请已提交，等待管理员审核');
 await ctx.refresh();
 } catch (error) {
 toast(error.message || '认证提交失败', 'error');
 button.disabled = false;
 }
 });
 root.querySelector('[data-kyc-advanced]')?.addEventListener('submit', async (event) => {
 event.preventDefault();
 if (!states['kyc-selfie']) {
 toast('请先上传手持证件自拍', 'error');
 return;
 }
 const button = event.currentTarget.querySelector('button[type="submit"]');
 button.disabled = true;
 try {
 await api('/kyc', { method: 'POST', body: { level: 2, selfie: states['kyc-selfie'] } });
 toast('高级认证申请已提交，等待管理员审核');
 await ctx.refresh();
 } catch (error) {
 toast(error.message || '认证提交失败', 'error');
 button.disabled = false;
 }
 });
}

/* ------------------------------------------------------------------ */
/* 团队与分享 */
/* ------------------------------------------------------------------ */

export async function renderTeam(root, ctx) {
 const data = await api('/team');
 if (!ctx.isActive()) return;
 const link = inviteLink(data.referralCode);
 const levelLabels = ['一代成员', '二代成员', '三代成员'];
 root.innerHTML = `<div class="page-stack acct-page">
 ${pageHead('INVITE & EARN', '我的团队', '好友通过你的邀请链接注册后，在充值审核通过时按层级发放返利，返利以 USDT 发放至可用余额。', `<button type="button" class="btn btn-ghost btn-sm" data-copy-link>${icon('copy', 14)} 复制邀请链接</button>`)}
 <section class="team-invite-panel">
 <div><span class="eyebrow">YOUR INVITATION CODE</span><strong class="team-code" data-team-code>${escapeHtml(data.referralCode)}</strong><p>邀请链接 <code class="team-link-preview">${escapeHtml(link)}</code></p></div>
 <div class="team-invite-actions"><button type="button" class="btn btn-lime" data-copy-link>${icon('copy', 15)} 复制链接</button><button type="button" class="btn btn-ghost" data-copy-code>${icon('copy', 15)} 复制邀请码</button><a class="btn btn-ghost" href="#/share">${icon('share', 15)} 二维码分享</a></div>
 </section>
 <section class="acct-stat-grid team-stat-grid">
 <div><span>团队总人数</span><strong>${data.summary.totalMembers}</strong><small>三级成员合计</small></div>
 <div><span>团队总充值</span><strong>${fmtUsdt(data.summary.totalDeposit)}</strong><small>USDT · 已审核通过</small></div>
 <div><span>团队总提现</span><strong>${fmtUsdt(data.summary.totalWithdrawal)}</strong><small>USDT · 已打款</small></div>
 <div><span>我的累计返利</span><strong>${fmtUsdt(data.summary.totalReward)}</strong><small>USDT · 已入可用余额</small></div>
 </section>
 <div class="team-rate-strip">
 ${data.levels.map((item, index) => `<div><span>${levelLabels[index]}</span><strong>${(Number(item.level) === 1 ? data.rates?.level1 : Number(item.level) === 2 ? data.rates?.level2 : data.rates?.level3) ?? '—'}%</strong><small>${item.count} 位成员 · 充值 ${fmtUtas(item.totalDeposit)} USDT</small></div>`).join('')}
 </div>
 <div class="team-levels">
 ${data.levels.map((item, index) => `<section class="panel acct-panel team-level-card">
 <div class="team-level-head"><div><span class="eyebrow">LEVEL 0${item.level}</span><h2>${levelLabels[index]} <span>${item.count}</span></h2></div><span class="team-level-total">充值 ${fmtUsdt(item.totalDeposit)} USDT</span></div>
 ${item.members.length ? `<div class="team-member-list">${item.members.map((member) => `<article class="team-member"><span class="acct-avatar is-small">${escapeHtml((member.displayName || member.username || 'U').slice(0, 1).toUpperCase())}</span><div><strong>${escapeHtml(member.displayName || member.username)}</strong><small>@${escapeHtml(member.username)} · 加入 ${fmtDate(member.joinedAt)}</small></div><div class="team-member-num"><span>已充值 ${fmtUsdt(member.totalDeposit)} USDT</span><small>KYC Lv${member.kycLevel}</small></div></article>`).join('')}</div>` : emptyRow('暂无成员', `邀请好友注册后，${levelLabels[index]}会显示在这里。`)}
 </section>`).join('')}
 </div>
 <section class="panel acct-panel"><div class="acct-panel-head"><span class="acct-panel-icon">${icon('ledger', 21)}</span><div><h2>返利记录</h2><p>仅在充值审核通过并实际入账后计提，退款或审核拒绝不计返利。</p></div></div>
 ${data.rewards.records.length ? `<div class="acct-history">${data.rewards.records.map((row) => `<article class="acct-history-row"><span class="acct-row-icon">${icon('earn', 18)}</span><div><strong>Lv${row.level} ${Number(row.level) === 1 ? '直推' : '团队'}返利 <span class="funding-status status-positive">已入账</span></strong><p>来自 ${escapeHtml(row.fromUsername ? `@${row.fromUsername}` : '成员')} 的充值订单 · ${fmtTime(row.createdAt)}</p><small>充值 ${fmtUsdt(row.depositAmount)} USDT × ${row.ratePercent}% = +${fmtUsdt(row.reward)} USDT</small></div></article>`).join('')}</div>` : emptyRow('还没有返利记录', '团队成员的充值审核通过后，返利会自动进入可用余额并生成记录。')}
 </section>
 <p class="acct-footnote">${icon('info', 14)} ${escapeHtml(data.notice || '')}</p>
 </div>`;
 root.querySelectorAll('[data-copy-link]').forEach((button) => button.addEventListener('click', () => copyText(link, '邀请链接已复制')));
 root.querySelector('[data-copy-code]')?.addEventListener('click', () => copyText(data.referralCode, '邀请码已复制'));
}

function fmtUtas(value) { return fmtUsdt(value); }

export async function renderShare(root, ctx) {
 const data = await api('/team');
 if (!ctx.isActive()) return;
 const link = inviteLink(data.referralCode);
 let qrMarkup = '';
 try {
 const qr = qrcode(0, 'M');
 qr.addData(link);
 qr.make();
 qrMarkup = qr.createSvgTag({ cellSize: 6, margin: 16, scalable: true, alt: { text: 'Lumen Exchange 邀请二维码' }, title: { text: '邀请好友注册 Lumen Exchange' } });
 } catch {
 qrMarkup = '';
 }
 root.innerHTML = `<div class="page-stack acct-page">
 ${pageHead('SHARE', '分享', '把专属邀请链接或二维码分享给好友。对方通过链接注册后，会自动绑定你的邀请关系。')}
 <section class="share-layout">
 <div class="share-card-panel">
 <span class="eyebrow">YOUR INVITE CODE</span>
 <strong class="share-code">${escapeHtml(data.referralCode)}</strong>
 <p>通过你的专属链接注册，即可加入你的团队。</p>
 <div class="share-link-box"><span data-share-link>${escapeHtml(link)}</span><button type="button" class="icon-button" data-copy-share-link aria-label="复制邀请链接">${icon('copy', 15)}</button></div>
 <div class="share-actions"><button type="button" class="btn btn-lime" data-copy-share-link>${icon('copy', 15)} 复制邀请链接</button><a class="btn btn-ghost" href="#/team">${icon('users', 15)} 查看我的团队</a></div>
 </div>
 <div class="share-qr-panel">
 <div class="share-qr-frame">${qrMarkup || '<span>二维码生成失败</span>'}</div>
 <strong>扫码注册</strong><p>使用手机扫码打开注册页面，邀请码会自动填入。</p>
 </div>
 </section>
 <section class="share-steps">
 <div><span>01</span><strong>分享邀请</strong><p>发送邀请链接或二维码给好友。</p></div>
 <div><span>02</span><strong>好友注册</strong><p>好友打开页面并创建 Lumen 账户。</p></div>
 <div><span>03</span><strong>充值后返利</strong><p>好友的充值申请审核通过后，对应层级返利自动入账。</p></div>
 </section>
 <div class="acct-alert is-wait">${icon('info', 17)}<div><strong>返利规则</strong><p>${data.notice || ''} 邀约不构成收益承诺，请仅邀请了解平台规则的成年好友。</p></div></div>
 </div>`;
 root.querySelectorAll('[data-copy-share-link]').forEach((button) => button.addEventListener('click', () => copyText(link, '邀请链接已复制')));
}

export async function renderAbout(root, ctx) {
 if (!ctx.isActive()) return;
 root.innerHTML = `<div class="page-stack acct-page">
 ${pageHead('ABOUT LUMEN', '关于我们', 'Lumen Exchange 是一个提供公开行情、现货交易、期限锁仓与链上 USDT 钱包服务的数字资产平台。')}
 <section class="panel acct-panel about-card">
 <div class="about-brand">${icon('overview', 26)}<div><strong>LUMEN EXCHANGE</strong><span>公开行情 · 现货交易 · 链上钱包</span></div></div>
  <p>Lumen Exchange 使用公开行情数据展示 BTC、ETH、SOL 等多种数字资产的价格、走势与市场概况，并提供现货交易、期限锁仓、链上 USDT 钱包、身份认证和团队功能。账户余额、订单与账本变动通过平台系统统一记录，充值与提现通过 TRC20 / ERC20 网络处理。</p>
 <div class="about-points">
 <div>${icon('globe', 18)}<strong>公开行情</strong><span>CoinGecko / CoinStats 公开数据，约每 30 秒刷新，不用于投资建议。</span></div>
 <div>${icon('shield', 18)}<strong>账本</strong><span>充值与提现通过 TRC20 / ERC20 链上网络处理，交易、锁仓与返利统一记入平台账本。</span></div>
  <div>${icon('idCard', 18)}<strong>认证</strong><span>KYC 资料提交后由审核人员核验；银行卡信息仅用于提现审核并脱敏展示。</span></div>
 </div>
 <p class="acct-footnote">${icon('info', 14)} 公开行情可能存在延迟或中断，数字资产价格波动较大，请根据自身风险承受能力谨慎决策。请确保提交的身份资料真实、清晰且在有效期内。</p>
 </section>
 <div class="acct-foot-actions"><a class="acct-backlink" href="#/account">${icon('arrowLeft', 15)} 返回我的</a></div>
 </div>`;
}

export { loadingCard };
