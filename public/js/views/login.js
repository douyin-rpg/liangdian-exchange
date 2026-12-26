import { api } from '../api.js';
import { brandMark } from '../brand.js';
import { areaChart, bindAreaChart, coinMark, sparkline } from '../charts.js';
import { escapeHtml, fmtCompactUsd, fmtPct, fmtPrice } from '../format.js';
import { icon } from '../icons.js';
import { localeSwitcher } from '../i18n.js';
import { openModal } from '../ui.js';
import qrcode from '../vendor/qrcode.mjs';
import { state } from '../state.js';
import { themeButton } from '../theme.js';

let onLoginResponse = () => {};

const FALLBACK_MARKETS = [
 { baseAsset: 'BTC', name: 'Bitcoin', price: 68000, change24hPct: 1.68, marketCap: 1.35e12, volume24: 1.8e9, tone: '#F7931A', sparkline7d: [1, 1.02, 0.98, 1.05, 1.1, 1.08, 1.14] },
 { baseAsset: 'ETH', name: 'Ethereum', price: 3500, change24hPct: 1.52, marketCap: 4.3e11, volume24: 7e8, tone: '#8EA5FF', sparkline7d: [1, 1.01, 1.04, 1.02, 1.06, 1.08, 1.11] },
 { baseAsset: 'BNB', name: 'BNB', price: 600, change24hPct: 0.95, marketCap: 8.8e10, volume24: 6e7, tone: '#F3BA2F', sparkline7d: [1, 1.01, 1.005, 1.02, 1.03, 1.04, 1.035] },
 { baseAsset: 'SOL', name: 'Solana', price: 168, change24hPct: -1.61, marketCap: 7.6e10, volume24: 3e8, tone: '#B797FF', sparkline7d: [1, 1.04, 1.02, 0.99, 0.97, 0.96, 0.95] },
 { baseAsset: 'XRP', name: 'XRP', price: 0.62, change24hPct: 2.1, marketCap: 3.5e10, volume24: 9e7, tone: '#56B4F7', sparkline7d: [1, 1.01, 0.98, 1.02, 1.04, 1.03, 1.07] },
];

function liveMarkets(markets) {
 if (!Array.isArray(markets) || !markets.length) return [];
 return markets.filter((market) => market && market.baseAsset).sort((a, b) => Number(b.marketCap || 0) - Number(a.marketCap || 0));
}

function networkConstellation() {
 return `<svg class="landing-constellation" viewBox="0 0 1440 820" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
 <defs>
 <radialGradient id="landing-star-glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#a4d6ff" stop-opacity=".95"/><stop offset="1" stop-color="#a4d6ff" stop-opacity="0"/></radialGradient>
 <linearGradient id="landing-orbit" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#7db9ff" stop-opacity=".4"/><stop offset="1" stop-color="#56a8ff" stop-opacity="0"/></linearGradient>
 </defs>
 <g fill="none" stroke="url(#landing-orbit)" stroke-width="1">
 <path d="M54 108 182 174 124 294 249 260 182 174 300 80 392 152 249 260M1020 124 1109 220 1252 122 1324 236 1109 220 1213 362 1372 300 1324 236M146 486 80 620 196 710 330 604 288 462 146 486 196 710M1124 568 1058 680 1168 768 1290 650 1213 520 1124 568 1168 768"/>
 <path d="M360 70 520 24 658 150 502 246 360 70 502 246 692 312 840 204 710 110 658 150M760 470 882 414 930 510 810 580 760 470 930 510 1006 592"/>
 </g>
 <g fill="url(#landing-star-glow)">
 <circle cx="54" cy="108" r="7"/><circle cx="182" cy="174" r="11"/><circle cx="124" cy="294" r="5"/><circle cx="249" cy="260" r="7"/><circle cx="300" cy="80" r="5"/><circle cx="392" cy="152" r="6"/>
 <circle cx="1020" cy="124" r="6"/><circle cx="1109" cy="220" r="10"/><circle cx="1252" cy="122" r="5"/><circle cx="1324" cy="236" r="6"/><circle cx="1213" cy="362" r="8"/><circle cx="1372" cy="300" r="4"/>
 <circle cx="146" cy="486" r="5"/><circle cx="80" cy="620" r="5"/><circle cx="196" cy="710" r="8"/><circle cx="330" cy="604" r="7"/><circle cx="288" cy="462" r="5"/><circle cx="1124" cy="568" r="5"/><circle cx="1058" cy="680" r="6"/><circle cx="1168" cy="768" r="8"/><circle cx="1290" cy="650" r="4"/><circle cx="1213" cy="520" r="5"/>
 <circle cx="520" cy="24" r="4"/><circle cx="658" cy="150" r="6"/><circle cx="502" cy="246" r="5"/><circle cx="692" cy="312" r="4"/><circle cx="840" cy="204" r="4"/><circle cx="760" cy="470" r="5"/><circle cx="882" cy="414" r="4"/><circle cx="930" cy="510" r="5"/><circle cx="1006" cy="592" r="3"/>
 </g>
 <g fill="#9bc7ff" opacity=".33"><circle cx="420" cy="364" r="1.5"/><circle cx="880" cy="320" r="1.5"/><circle cx="260" cy="392" r="1"/><circle cx="1240" cy="450" r="1.5"/><circle cx="59" cy="356" r="1"/><circle cx="1004" cy="690" r="1.2"/><circle cx="562" cy="680" r="1"/><circle cx="1390" cy="520" r="1"/><circle cx="700" cy="60" r="1"/></g>
 </svg>`;
}

function landingHeader() {
 return `<header class="landing-header">
 <a class="landing-brand" href="#/" data-scroll-top aria-label="Lumen Exchange 首页">
 ${brandMark('md')}
 <span class="landing-brand-words"><strong>LUMEN</strong><small>EXCHANGE</small></span>
 </a>
 <nav class="landing-nav" aria-label="落地页导航">
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-markets">行情</button>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-features">核心功能</button>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-trust">安全与边界</button>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-about">关于我们</button>
 </nav>
 <div class="landing-header-actions">
 ${localeSwitcher('landing')}
  ${themeButton()}
 <a class="landing-header-login landing-header-install" href="/download">安装 App</a>
 <button type="button" class="landing-header-login" data-auth-open="login">登录</button>
 <button type="button" class="landing-header-cta" data-auth-open="register">创建账户 ${icon('arrowUpRight', 14)}</button>
 </div>
 <button type="button" class="landing-menu-button" data-landing-menu aria-expanded="false" aria-label="打开导航菜单">${icon('grid', 19)}</button>
 </header>
 <div class="landing-mobile-menu" data-landing-mobile-menu hidden>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-markets">行情</button>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-features">核心功能</button>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-trust">安全与边界</button>
 <button type="button" class="landing-nav-link" data-landing-scroll="landing-about">关于我们</button>
  <div class="landing-mobile-menu-actions">
 ${localeSwitcher('mobile')}
  ${themeButton()}
  <a class="landing-header-login landing-header-install" href="/download">安装 App</a>
  <button type="button" class="landing-header-login" data-auth-open="login">登录</button>
 <button type="button" class="landing-header-cta" data-auth-open="register">创建账户</button>
 </div>
 </div>`;
}

function priceDirection(value) {
 const number = Number(value || 0);
 return number >= 0 ? 'is-up' : 'is-down';
}

function heroMarkup(markets) {
 const top = markets.slice(0, 5);
 const btc = markets.find((market) => market.baseAsset === 'BTC') || top[0] || FALLBACK_MARKETS[0];
 const totalCap = markets.reduce((sum, market) => sum + Number(market.marketCap || 0), 0);
 const totalVolume = markets.reduce((sum, market) => sum + Number(market.volume24 || 0), 0);
 const gainers = markets.filter((market) => Number(market.change24hPct) >= 0).length;
 const losers = markets.length - gainers;
 const change = Number(btc.change24hPct || 0);
 const spark = Array.isArray(btc.sparkline7d) && btc.sparkline7d.length > 2 ? btc.sparkline7d : btc.sparkline;
 return `<section class="landing-hero" aria-labelledby="landing-hero-title">
 <div class="landing-hero-copy">
 <div class="landing-hero-kicker"><span class="landing-live-dot"></span> PUBLIC MARKETS · ONCHAIN WALLET <span class="landing-kicker-separator"></span> ${markets.length || 15} 个公开市场</div>
 <h1 id="landing-hero-title">看清市场，<br><span>再从容行动。</span></h1>
 <p class="landing-hero-lede">一个界面，连接公开行情与链上钱包。使用实时市场数据、现货交易、期限锁仓和团队协作，规则透明可查。</p>
 <div class="landing-hero-actions">
 <button type="button" class="landing-cta-primary" data-auth-open="register">创建账户 ${icon('arrowUpRight', 17)}</button>
 <button type="button" class="landing-cta-secondary" data-landing-scroll="landing-markets">${icon('markets', 17)} 查看公开市场</button>
 </div>
 <div class="landing-hero-proof">
 <span>${icon('shield', 15)} USDT 链上钱包</span><span>${icon('check', 15)} 新账户从 0 开始</span><span>${icon('globe', 15)} 5 种语言</span>
 </div>
 </div>
 <div class="landing-hero-visual" aria-label="Bitcoin 公开行情摘要">
 <div class="landing-visual-glow"></div>
 <div class="landing-market-ticket">
 <div class="landing-ticket-head"><span class="eyebrow">MARKET SPOTLIGHT</span><span class="landing-ticket-status"><i></i> 公开行情</span></div>
 <div class="landing-ticket-asset">${coinMark(btc.baseAsset, btc.tone || '#F7931A', 'md')}<div><strong>${escapeHtml(btc.name || btc.baseAsset)}</strong><span>${escapeHtml(btc.symbol || `${btc.baseAsset}/USDT`)} · 实时公开市场</span></div></div>
 <div class="landing-ticket-price"><strong>${fmtPrice(btc.price)}</strong><span class="${priceDirection(change)}">${fmtPct(change)}</span></div>
 <div class="landing-ticket-chart">${areaChart(spark || [], { width: 520, height: 190, color: '#6ba9ff', gradientId: 'landing-area-fill', label: 'Bitcoin 价格走势' })}</div>
 <div class="landing-ticket-foot"><span>近 7 日走势 · CoinGecko 公共数据</span><span>${icon('refresh', 12)} 每 30 秒同步</span></div>
 </div>
 <div class="landing-floating-card landing-floating-cap"><span>公开市场总市值</span><strong>${fmtCompactUsd(totalCap || 0)}</strong><small>${markets.length || 15} 个资产 · 以公开行情聚合</small></div>
 <div class="landing-floating-card landing-floating-move"><span class="landing-float-icon">${icon('activity', 17)}</span><div><strong>${gainers} 涨 / ${losers} 跌</strong><small>24h 市场广度</small></div></div>
 </div>
 <div class="landing-hero-ledger" aria-label="公开市场摘要">
 <div><span>公开市场总市值</span><strong>${fmtCompactUsd(totalCap || 0)}</strong><small>以公开行情聚合</small></div>
 <div><span>24h 公开成交额</span><strong>${fmtCompactUsd(totalVolume || 0)}</strong><small>来自 CoinGecko 公开数据</small></div>
 <div><span>市场广度</span><strong>${gainers} 涨 / ${losers} 跌</strong><small>当前交易对 24h 涨跌分布</small></div>
 <div><span>平台定位</span><strong>链上 USDT 钱包</strong><small>TRC20 · ERC20 多链支持</small></div>
 </div>
 </section>`;
}

function marketSection(markets) {
 return `<section class="landing-section landing-markets" id="landing-markets" aria-labelledby="landing-markets-title">
 <div class="landing-section-head"><div><span class="landing-eyebrow">LIVE MARKET OVERVIEW</span><h2 id="landing-markets-title">公开行情，一眼看懂。</h2></div><p>价格、成交额与涨跌来自 CoinGecko 公开数据。你可以在登录前先查看市场，再决定是否创建账户。</p></div>
 <div class="landing-market-grid">${markets.slice(0, 6).map((market, index) => {
 const change = Number(market.change24hPct || 0);
 const values = Array.isArray(market.sparkline7d) && market.sparkline7d.length > 2 ? market.sparkline7d : market.sparkline || [];
 return `<article class="landing-market-card" data-landing-market="${escapeHtml(market.baseAsset)}">
 <div class="landing-market-top"><span class="landing-market-rank">0${index + 1}</span><span class="landing-market-change ${priceDirection(change)}">${fmtPct(change)}</span></div>
 <div class="landing-market-name">${coinMark(market.baseAsset, market.tone, 'md')}<div><strong>${escapeHtml(market.name || market.baseAsset)}</strong><span>${escapeHtml(market.baseAsset)} / USDT</span></div></div>
 <div class="landing-market-price">${fmtPrice(market.price)} <small>USDT</small></div>
 <div class="landing-market-chart">${sparkline(values, { width: 190, height: 44, color: change >= 0 ? '#66e3bf' : '#ff768f' })}</div>
 <div class="landing-market-foot"><span>市值 ${fmtCompactUsd(market.marketCap || 0)}</span><span>24h 量 ${fmtCompactUsd(market.volume24 || 0)}</span></div>
 </article>`;
 }).join('')}</div>
 <div class="landing-section-note">${icon('info', 14)} 行情数据来自公开市场，不构成投资建议；数字资产价格波动较大，请谨慎决策。</div>
 </section>`;
}

function featureSection() {
 return `<section class="landing-section landing-features" id="landing-features" aria-labelledby="landing-features-title">
 <div class="landing-section-head"><div><span class="landing-eyebrow">ONE ACCOUNT. COMPLETE WORKFLOW.</span><h2 id="landing-features-title">从观察到行动，<br>每一步都有规则。</h2></div><p>我们把公开行情、现货交易、身份认证与钱包服务串成一个清晰完整的账户体验，少一些晦涩，多一些可验证。</p></div>
 <div class="landing-feature-grid">
  <article class="landing-feature-card landing-feature-wide"><span class="landing-feature-index">01</span><span class="landing-feature-icon">${icon('markets', 22)}</span><h3>多维市场视图</h3><p>按市值、涨跌幅、24h 成交额筛选公开资产；还可以切换 1 小时、24 小时与 7 日表现，直观看到市场结构。</p><div class="landing-feature-label">${state.markets?.length || 43} 个资产 · 30 秒刷新</div></article>
 <article class="landing-feature-card"><span class="landing-feature-index">02</span><span class="landing-feature-icon">${icon('trade', 22)}</span><h3>现货交易</h3><p>市价单与限价单、挂单冻结、成交或撤单后解冻，手续费最高 0.10%。</p></article>
 <article class="landing-feature-card"><span class="landing-feature-index">03</span><span class="landing-feature-icon">${icon('lock', 22)}</span><h3>期限锁仓产品</h3><p>参考公开规则提供 7 档期限与单利计息；本金、收益、提前赎回限制写在产品页。</p></article>
 <article class="landing-feature-card"><span class="landing-feature-index">04</span><span class="landing-feature-icon">${icon('wallet', 22)}</span><h3>身份认证与钱包</h3><p>Lv1 基础认证后可绑定本人钱包地址或银行卡并申请提现；提现前先完成身份核验，手续费后台可调。</p></article>
 <article class="landing-feature-card landing-feature-accent"><span class="landing-feature-index">05</span><span class="landing-feature-icon">${icon('users', 22)}</span><h3>邀请与三层团队</h3><p>分享专属邀请码。当被邀请伙伴的充值申请审核通过后，按规则计入团队奖励，支持一代、二代、三代。</p></article>
 <article class="landing-feature-card landing-feature-wide"><span class="landing-feature-index">06</span><span class="landing-feature-icon">${icon('shield', 22)}</span><h3>可回溯的账本</h3><p>登录、修改密码、身份认证、绑定银行卡、提现与后台审核均保留记录。你的资产变动可以从资金账单一路追溯到业务来源。</p><div class="landing-feature-label">数据可查 · 审计日志 · 状态可追溯</div></article>
 </div>
 </section>`;
}

function trustSection() {
 return `<section class="landing-section landing-trust" id="landing-trust" aria-labelledby="landing-trust-title">
 <div class="landing-trust-copy"><span class="landing-eyebrow">DESIGNED WITH BOUNDARIES</span><h2 id="landing-trust-title">真实公开行情，<br>清楚的账户资产边界。</h2><p>平台提供公开行情、现货交易、期限锁仓与链上 USDT 钱包。你可以在注册前查看市场，注册后完成认证并管理自己的账户。</p><button type="button" class="landing-text-link" data-auth-open="register">了解如何开始 ${icon('arrowUpRight', 14)}</button></div>
 <div class="landing-trust-list">
 <div><span>${icon('globe', 20)}</span><div><strong>公开市场数据</strong><p>行情与交易所数据来自 CoinGecko、CoinStats 的公开信息，仅作为市场观察参考。</p></div></div>
 <div><span>${icon('idCard', 20)}</span><div><strong>身份资料安全保存</strong><p>基础认证上传证件正反面，高级认证需手持证件自拍；资料仅用于平台 KYC 审核。</p></div></div>
 <div><span>${icon('shield', 20)}</span><div><strong>链上 USDT 钱包</strong><p>每个账户拥有专属的 TRC20 与 ERC20 充值地址，链上到账按确认数自动入账；提现通过审核后广播至区块链网络。</p></div></div>
 </div>
 </section>`;
}

function stepsSection() {
 const steps = [
 ['01', '创建账户', '自主设置用户名和密码，填写好友邀请码（选填）。新账户从 0 USDT 开始。'],
 ['02', '完成身份认证', 'Lv1 上传身份证或护照；需要更高权限时，可补充手持证件自拍完成 Lv2。'],
 ['03', '绑定收款方式', '基础认证通过后，添加本人钱包地址或银行卡，为提现做好准备。'],
 ['04', '进入交易终端', '用账户资产交易现货与期限锁仓，在账单里查看每一步变动。'],
 ];
 return `<section class="landing-section landing-steps" aria-labelledby="landing-steps-title">
 <div class="landing-section-head"><div><span class="landing-eyebrow">GETTING STARTED</span><h2 id="landing-steps-title">四步，开始你的体验。</h2></div></div>
 <div class="landing-step-grid">${steps.map(([number, title, copy]) => `<article class="landing-step"><span>${number}</span><h3>${title}</h3><p>${copy}</p></article>`).join('')}</div>
 <div class="landing-cta-band"><div><span class="landing-eyebrow">READY WHEN YOU ARE</span><h2>从第一笔交易开始。</h2></div><div><button type="button" class="landing-cta-primary" data-auth-open="register">创建账户 ${icon('arrowUpRight', 17)}</button><button type="button" class="landing-cta-secondary" data-auth-open="login">已有账户，去登录</button></div></div>
 </section>`;
}

function footerMarkup() {
 return `<footer class="landing-footer"><div class="landing-footer-brand">${brandMark('sm')}<div><strong>LUMEN EXCHANGE</strong><small>看到市场，也看见规则。</small></div></div><div class="landing-footer-links"><button type="button" class="landing-nav-link" data-landing-scroll="landing-markets">公开行情</button><button type="button" class="landing-nav-link" data-landing-scroll="landing-features">核心功能</button><button type="button" class="landing-nav-link" data-landing-scroll="landing-trust">安全与边界</button><a class="landing-nav-link" href="/download">安装 App</a><button type="button" class="landing-nav-link" data-auth-open="login">登录</button></div><div class="landing-footer-meta"><span>© ${new Date().getFullYear()} Lumen Exchange</span><span>数字资产价格波动较大，请根据自身风险承受能力谨慎决策。</span></div></footer>`;
}

function qrMarkupForAuth() {
  const url = `${window.location.origin}${window.location.pathname}#/`;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({
      cellSize: 4,
      margin: 2,
      scalable: true,
      alt: { text: 'Lumen 手机访问二维码' },
      title: { text: '使用手机扫码打开 Lumen' },
    });
  } catch {
    return `<span class="gate-auth-qr-fallback">${icon('grid', 54)}</span>`;
  }
}

function authContent(mode, referralCode, channel = 'email') {
  const isRegister = mode === 'register';
  const isPhone = channel === 'phone';
  const isQr = channel === 'qr' && !isRegister;
  const prefix = isRegister ? 'auth-register' : 'auth-login';
  const refNotice = referralCode && isRegister
    ? `<div class="gate-auth-ref">${icon('users', 15)}<span>已识别邀请码 <strong>${escapeHtml(referralCode)}</strong>，注册后将自动绑定好友关系。</span></div>`
    : '';
  const channels = isRegister
    ? [['email', '邮箱注册'], ['phone', '手机号注册']]
    : [['email', '邮箱/用户名'], ['phone', '手机号'], ['qr', '二维码']];
  const tabs = channels.map(([id, label]) => (
    `<button type="button" role="tab" aria-selected="${id === channel}" class="gate-auth-channel ${id === channel ? 'is-active' : ''}" data-auth-channel="${id}">${label}</button>`
  )).join('');

  let panel = '';
  if (isQr) {
    panel = `<div class="gate-auth-qr-panel" role="tabpanel" aria-label="二维码访问">
      <span class="gate-auth-qr-kicker">${icon('grid', 15)} 手机扫码打开</span>
      <div class="gate-auth-qr-frame">${qrMarkupForAuth()}</div>
      <strong>用手机相机扫一扫</strong>
      <p>二维码用于在手机浏览器中打开 Lumen 手机端。当前登录仍需使用你的账户与密码。</p>
      <button type="button" class="gate-auth-link" data-auth-channel="email">使用邮箱或用户名登录</button>
    </div>`;
  } else if (isRegister) {
    panel = `<form id="register-form" class="auth-dialog-form gate-auth-form" data-auth-form="register" novalidate>
      <div class="gate-auth-field">
        <label for="auth-register-username">${isPhone ? '手机号' : '邮箱 / 用户名'}</label>
        <div class="gate-auth-control">${icon(isPhone ? 'idCard' : 'user', 18)}
          <input id="auth-register-username" name="username" ${isPhone ? 'type="tel" inputmode="tel" autocomplete="tel"' : 'autocomplete="username"'} placeholder="${isPhone ? '请输入手机号' : '使用邮箱或 3–20 位用户名'}" required>
        </div>
        <small>${isPhone ? '支持中国大陆手机号或带 + 的国际号码。' : '用户名支持 3–20 位字母、数字、下划线，也可以直接使用邮箱注册。'}</small>
      </div>
      <div class="gate-auth-field-row">
        <div class="gate-auth-field">
          <label for="auth-register-display">昵称 <small>选填</small></label>
          <div class="gate-auth-control">${icon('edit', 17)}<input id="auth-register-display" name="displayName" autocomplete="nickname" placeholder="在界面中如何称呼你" maxlength="24"></div>
        </div>
        <div class="gate-auth-field">
          <label for="auth-register-ref">邀请码 <small>选填</small></label>
          <div class="gate-auth-control">${icon('users', 17)}<input id="auth-register-ref" name="referralCode" placeholder="8 位邀请码" value="${escapeHtml(referralCode)}" autocomplete="off" autocapitalize="characters"></div>
        </div>
      </div>
      <div class="gate-auth-field">
        <label for="auth-register-password">设置密码 <small>8–72 位</small></label>
        <div class="gate-auth-control">${icon('lock', 17)}
          <input id="auth-register-password" name="password" type="password" autocomplete="new-password" placeholder="请设置登录密码" required minlength="8" maxlength="72">
          <button type="button" class="gate-auth-eye" data-password-toggle="auth-register-password" aria-label="显示密码">显示</button>
        </div>
      </div>
      ${refNotice}
      <div class="auth-dialog-error gate-auth-error" data-auth-error role="alert" hidden></div>
      <button type="submit" class="gate-auth-submit">注册 ${icon('arrowRight', 16)}</button>
      <p class="gate-auth-fineprint">${icon('shield', 13)} 点击注册即表示同意 Lumen 服务条款与隐私政策。新账户从 0 USDT 开始，完成身份认证后可绑定提现方式。</p>
      <p class="gate-auth-switch">已有账户？<button type="button" class="gate-auth-link" data-auth-mode="login">立即登录</button></p>
    </form>`;
  } else {
    panel = `<form id="login-form" class="auth-dialog-form gate-auth-form" data-auth-form="login" novalidate>
      <div class="gate-auth-field">
        <label for="auth-login-username">${isPhone ? '手机号' : '邮箱 / 用户名'}</label>
        <div class="gate-auth-control">${icon(isPhone ? 'idCard' : 'user', 18)}
          <input id="auth-login-username" name="username" ${isPhone ? 'type="tel" inputmode="tel" autocomplete="tel"' : 'autocomplete="username"'} placeholder="${isPhone ? '请输入手机号' : '请输入邮箱或用户名'}" required autofocus>
        </div>
      </div>
      <div class="gate-auth-field">
        <label for="auth-login-password">密码</label>
        <div class="gate-auth-control">${icon('lock', 17)}
          <input id="auth-login-password" name="password" type="password" autocomplete="current-password" placeholder="请输入登录密码" required>
          <button type="button" class="gate-auth-eye" data-password-toggle="auth-login-password" aria-label="显示密码">显示</button>
        </div>
      </div>
      <div class="auth-dialog-error gate-auth-error" data-auth-error role="alert" hidden></div>
      <button type="submit" class="gate-auth-submit">登录 ${icon('arrowRight', 16)}</button>
      <p class="gate-auth-fineprint">${icon('shield', 13)} 请妥善保管密码，不要向他人透露验证码或登录凭据。</p>
      <p class="gate-auth-switch">还没有账户？<button type="button" class="gate-auth-link" data-auth-mode="register">立即注册</button></p>
    </form>`;
  }

  return `<div class="gate-auth" data-gate-auth>
    <header class="gate-auth-topbar">
      <button type="button" class="gate-auth-brand" data-auth-close data-modal-dismiss aria-label="关闭并返回首页">
        ${brandMark('md')}<span><strong>LUMEN</strong><small>EXCHANGE</small></span>
      </button>
      <button type="button" class="gate-auth-close" data-auth-close data-modal-dismiss>${icon('x', 18)} 返回首页</button>
    </header>
    <div class="gate-auth-layout">
      <aside class="gate-auth-promo" aria-label="Lumen 产品亮点">
        <span class="gate-auth-promo-kicker">LUMEN EXCHANGE · CRYPTO MARKETS</span>
        <h2>打开交易<br><span>新视界。</span></h2>
        <p>从公开行情到现货、合约、借币与链上钱包，一个账户连接你的完整数字资产旅程。</p>
        <ul class="gate-auth-benefits">
          <li>${icon('markets', 18)}<div><strong>实时公开行情</strong><span>Gate.io 市场级 K 线与盘口数据</span></div></li>
          <li>${icon('wallet', 18)}<div><strong>多链 USDT 钱包</strong><span>TRC20 与 ERC20 链上充值</span></div></li>
          <li>${icon('trade', 18)}<div><strong>完整交易工具</strong><span>现货 · 合约 · 借币 · 锁仓</span></div></li>
        </ul>
        <div class="gate-auth-promo-stats">
          <div><strong>${state.markets.length || 15}</strong><span>公开市场</span></div>
          <div><strong>3</strong><span>界面主题</span></div>
          <div><strong>5</strong><span>支持语言</span></div>
        </div>
      </aside>
      <section class="gate-auth-main">
        <div class="gate-auth-card">
          <div class="gate-auth-card-head">
            <span class="gate-auth-eyebrow">${isRegister ? 'CREATE ACCOUNT' : 'ACCOUNT ACCESS'}</span>
            <h1>${isRegister ? '注册' : '登录'}</h1>
            <p>${isRegister ? '仅需几步，开启你的 Lumen 交易体验。' : '欢迎回来，登录你的 Lumen 账户。'}</p>
          </div>
          <div class="gate-auth-channel-tabs" role="tablist" aria-label="${isRegister ? '注册方式' : '登录方式'}">${tabs}</div>
          ${panel}
        </div>
        <p class="gate-auth-footnote">© ${new Date().getFullYear()} Lumen Exchange · 数字资产价格波动较大，请谨慎决策。</p>
      </section>
    </div>
  </div>`;
}

function openAuth(mode = 'login', referralCode = '', channel = 'email') {
  const nextMode = mode === 'register' ? 'register' : 'login';
  const nextChannel = (!['email', 'phone', 'qr'].includes(channel) || (nextMode === 'register' && channel === 'qr')) ? 'email' : channel;
  openModal({
    title: nextMode === 'register' ? '注册' : '登录',
    eyebrow: 'ACCOUNT ACCESS',
    size: 'auth',
    content: authContent(nextMode, referralCode, nextChannel),
  });
  const modalRoot = document.getElementById('modal-root');
  const scope = modalRoot?.querySelector('.modal-auth');
  if (!scope) return;
  modalRoot.querySelector('.modal-backdrop')?.classList.add('gate-auth-backdrop');

  scope.querySelectorAll('[data-auth-mode]').forEach((button) => {
    button.addEventListener('click', () => openAuth(button.dataset.authMode, referralCode));
  });
  scope.querySelectorAll('[data-auth-channel]').forEach((button) => {
    button.addEventListener('click', () => openAuth(nextMode, referralCode, button.dataset.authChannel));
  });
  scope.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      button.textContent = showing ? '显示' : '隐藏';
      button.setAttribute('aria-label', showing ? '显示密码' : '隐藏密码');
      input.focus();
    });
  });

  const form = scope.querySelector('[data-auth-form]');
  if (!form) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = form.querySelector('[data-auth-error]');
    const button = form.querySelector('button[type="submit"]');
    const payload = Object.fromEntries(new FormData(form));
    const isRegister = form.dataset.authForm === 'register';
    if (isRegister) {
      const identifier = String(payload.username || '').trim();
      if (!identifier) {
        errorBox.textContent = '请输入邮箱、用户名或手机号';
        errorBox.hidden = false;
        return;
      }
      if (identifier.includes('@') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
        errorBox.textContent = '请输入有效的邮箱地址';
        errorBox.hidden = false;
        return;
      }
    }
    errorBox.hidden = true;
    button.disabled = true;
    try {
      const response = await api(isRegister ? '/auth/register' : '/auth/login', { method: 'POST', body: payload });
      onLoginResponse(response?.user);
    } catch (error) {
      errorBox.textContent = error.message || '操作失败，请稍后再试';
      errorBox.hidden = false;
      button.disabled = false;
    }
  });
}

function enhanceLandingMotion(root) {
 const page = root.querySelector('.landing-page');
 if (!page) return;
 const reduceMotion = typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

 if (!reduceMotion) {
  // A single delegated pointer listener lights up whichever card the cursor
  // is over without adding per-card listeners to the static markup.
  const spotlightTargets = '.landing-market-card, .landing-feature-card, .landing-trust, .landing-cta-band, .landing-hero-ledger > div, .landing-floating-card';
  let pointerFrame = 0;
  let pointerEvent = null;
  let pointerTarget = null;
  page.addEventListener('pointermove', (event) => {
   if (event.pointerType === 'touch') return;
   const target = event.target instanceof Element ? event.target.closest(spotlightTargets) : null;
   if (!target || !page.contains(target)) return;
   pointerEvent = event;
   pointerTarget = target;
   if (pointerFrame) return;
   pointerFrame = requestAnimationFrame(() => {
    pointerFrame = 0;
    if (!pointerEvent || !pointerTarget || !pointerTarget.isConnected) return;
    const bounds = pointerTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    pointerTarget.style.setProperty('--landing-spot-x', `${((pointerEvent.clientX - bounds.left) / bounds.width * 100).toFixed(1)}%`);
    pointerTarget.style.setProperty('--landing-spot-y', `${((pointerEvent.clientY - bounds.top) / bounds.height * 100).toFixed(1)}%`);
   });
  }, { passive: true });
 }

 if (reduceMotion || typeof IntersectionObserver !== 'function') return;

 // Hide-then-reveal is applied only after the observer exists. If JS fails or
 // animations are disabled, the ordinary page stays fully visible.
 const revealGroups = [
  ['.landing-section-head', 75, 2],
  ['.landing-market-card', 65, 6],
  ['.landing-feature-card', 55, 6],
  ['.landing-trust', 0, 1],
  ['.landing-step', 70, 4],
  ['.landing-cta-band', 0, 1],
  ['.landing-footer', 0, 1],
 ];
 const targets = [];
 revealGroups.forEach(([selector, step, maxIndex]) => {
  page.querySelectorAll(selector).forEach((node, index) => {
   node.classList.add('landing-reveal');
   node.style.setProperty('--landing-reveal-delay', `${Math.min(index, maxIndex) * step}ms`);
   targets.push(node);
  });
 });
 if (!targets.length) return;
 root.classList.add('landing-motion-ready');
 const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
   if (!entry.isIntersecting) return;
   entry.target.classList.add('is-visible');
   observer.unobserve(entry.target);
  });
 }, { threshold: 0.08, rootMargin: '0px 0px -3% 0px' });
 targets.forEach((node) => observer.observe(node));

 // The #app node is reused by the router. Tear down the observer and the
 // reveal hook as soon as this landing page is replaced by another view.
 const lifecycle = new MutationObserver(() => {
  if (page.isConnected) return;
  observer.disconnect();
  lifecycle.disconnect();
  root.classList.remove('landing-motion-ready');
  if (root.__landingMotionCleanup === cleanup) root.__landingMotionCleanup = null;
 });
 const cleanup = () => {
  observer.disconnect();
  lifecycle.disconnect();
  root.classList.remove('landing-motion-ready');
  if (root.__landingMotionCleanup === cleanup) root.__landingMotionCleanup = null;
 };
 root.__landingMotionCleanup = cleanup;
 lifecycle.observe(root, { childList: true });
}

export async function renderLogin(root, { onLogin }) {
 if (typeof root.__landingMotionCleanup === 'function') root.__landingMotionCleanup();
 const [marketsResponse, dataStatus] = await Promise.all([
 api('/markets').catch(() => null),
 api('/data-status').catch(() => null),
 ]);
 const live = liveMarkets(marketsResponse);
 const markets = live.length ? live : FALLBACK_MARKETS;
 onLoginResponse = (user) => onLogin(user);
 const query = new URLSearchParams(window.location.search);
 const hashQuery = new URLSearchParams((window.location.hash.split('?')[1] || ''));
 const referralCode = String(query.get('ref') || query.get('invite') || hashQuery.get('ref') || '').trim().toUpperCase().slice(0, 24);
 root.innerHTML = `<div class="landing-page">
 ${networkConstellation()}
 ${landingHeader()}
 <main class="landing-main">
 ${heroMarkup(markets)}
 ${marketSection(markets)}
 ${featureSection()}
 ${trustSection()}
 ${stepsSection()}
 </main>
  ${footerMarkup()}
  </div>`;

  const heroMarket = markets.find((market) => market.baseAsset === 'BTC') || markets[0] || FALLBACK_MARKETS[0];
  const heroSeries = Array.isArray(heroMarket.sparkline7d) && heroMarket.sparkline7d.length > 2
    ? heroMarket.sparkline7d : heroMarket.sparkline || [];
  const heroChart = root.querySelector('.landing-ticket-chart');
  if (heroChart) {
    bindAreaChart(heroChart, heroSeries, {
      periodMs: 7 * 24 * 60 * 60 * 1000,
      label: `${heroMarket.name || heroMarket.baseAsset} 7日公开价格走势`,
      color: '#6ba9ff',
    });
  }

  const scrollTo = (id) => {
 const target = document.getElementById(id);
 if (!target) return;
 target.scrollIntoView({ behavior: 'smooth', block: 'start' });
 };
 root.querySelectorAll('[data-landing-scroll]').forEach((button) => button.addEventListener('click', () => {
 scrollTo(button.dataset.landingScroll);
 const menu = root.querySelector('[data-landing-menu]');
 const mobileMenu = root.querySelector('[data-landing-mobile-menu]');
 if (menu && mobileMenu && !mobileMenu.hidden) {
 mobileMenu.hidden = true;
 menu.setAttribute('aria-expanded', 'false');
 }
 }));
 root.querySelectorAll('[data-auth-open]').forEach((button) => button.addEventListener('click', () => {
 const mobileMenu = root.querySelector('[data-landing-mobile-menu]');
 if (mobileMenu) mobileMenu.hidden = true;
 openAuth(button.dataset.authOpen, referralCode);
 }));
 root.querySelector('[data-scroll-top]')?.addEventListener('click', (event) => {
 event.preventDefault();
 window.scrollTo({ top: 0, behavior: 'smooth' });
 });
 const menuButton = root.querySelector('[data-landing-menu]');
 const mobileMenu = root.querySelector('[data-landing-mobile-menu]');
 menuButton?.addEventListener('click', () => {
 if (!mobileMenu) return;
 mobileMenu.hidden = !mobileMenu.hidden;
 menuButton.setAttribute('aria-expanded', String(!mobileMenu.hidden));
 });
 if (!document.querySelector('.landing-page')) return;
 const statusText = dataStatus?.mode === 'live' ? '公开数据已连接' : '公开行情快照';
 root.querySelectorAll('[data-landing-status]').forEach((node) => { node.textContent = statusText; });
 enhanceLandingMotion(root);
}
