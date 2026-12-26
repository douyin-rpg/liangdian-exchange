import { api } from '../api.js';
import { icon } from '../icons.js';
import { escapeHtml, fmtApy, fmtPct, fmtPrice, fmtUsdt } from '../format.js';
import { marketBySymbol, state, subscribe } from '../state.js';
import { toast } from '../ui.js';

const USDT_TONE = '#2ED3B7';

function toneFor(asset) {
 if (asset === 'USDT') return USDT_TONE;
 return state.markets.find((market) => market.baseAsset === asset)?.tone || '#9B8CFF';
}

function balanceView(balance) {
 if (balance.asset === 'USDT') {
 return { ...balance, price: 1, value: balance.total, allocationPct: 0 };
 }
 const live = marketBySymbol(`${balance.asset}/USDT`);
 const price = live?.price ?? balance.price;
  return { ...balance, price, value: balance.total * price, allocationPct: 0 };
}

function perfSignedUsdt(value, digits = 2) {
  const number = Number(value) || 0;
  const sign = number > 0 ? '+' : number < 0 ? '−' : '';
  return `${sign}${fmtUsdt(Math.abs(number), digits)}`;
}

function perfSignedPct(value, digits = 2) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const number = Number(value);
  return `${number > 0 ? '+' : number < 0 ? '−' : ''}${Math.abs(number).toFixed(digits)}%`;
}

function perfTone(value) {
  const number = Number(value) || 0;
  return number > 0 ? 'is-positive' : number < 0 ? 'is-negative' : 'is-flat';
}

function portfolioPerformanceMarkup(overview) {
  if (!overview) return '';
  const returnPct = overview.totalReturnPct;
  const todayHint = overview.todayBaselineAt
    ? `今日 ${perfSignedPct(overview.todayReturnPct)}`
    : '建立首个资产快照后开始统计';
  return `<section class="panel portfolio-perf" aria-label="个人收益率与资产分析">
    <div class="portfolio-perf-head">
      <div>
        <span class="eyebrow">PERSONAL RETURN</span>
        <h2>个人收益率与资产分析</h2>
        <p>用净投入衡量真实回报，今日盈亏随公开行情与已实现交易更新。</p>
      </div>
      <a class="btn btn-ghost portfolio-perf-link" href="#/analytics">查看资产分析报告 ${icon('arrowRight', 15)}</a>
    </div>
    <div class="portfolio-perf-grid">
      <div class="pf-perf-item">
        <span>累计收益率</span>
        <strong class="${returnPct == null ? 'is-flat' : perfTone(returnPct)}">${perfSignedPct(returnPct)}</strong>
        <p>${returnPct == null ? '净投入为 0，暂不计算' : '累计盈亏 ÷ 累计净投入'}</p>
      </div>
      <div class="pf-perf-item">
        <span>累计盈亏</span>
        <strong class="${perfTone(overview.totalPnl)}">${perfSignedUsdt(overview.totalPnl)} <small>USDT</small></strong>
        <p>总资产 − 累计净投入</p>
      </div>
      <div class="pf-perf-item">
        <span>今日盈亏</span>
        <strong class="${perfTone(overview.todayPnl)}">${perfSignedUsdt(overview.todayPnl)} <small>USDT</small></strong>
        <p class="${overview.todayBaselineAt ? perfTone(overview.todayReturnPct) : ''}">${todayHint}</p>
      </div>
      <div class="pf-perf-item">
        <span>累计净投入</span>
        <strong>${fmtUsdt(overview.totalNetContributions)} <small>USDT</small></strong>
        <p>充值、提现与人工调账的净额</p>
      </div>
    </div>
    <p class="portfolio-perf-empty">${icon('info', 13)} 统计范围：现货钱包 + 合约权益 + 待结收益 − 负债。区间明细与收益来源见资产分析报告。</p>
  </section>`;
}

export async function render(root, ctx) {
  let snapshot = await api('/portfolio');
  let overview = null;
  try {
    overview = await api('/analytics/overview');
  } catch {
    overview = null;
  }
  if (!ctx.isActive()) return;

 root.innerHTML = `<div class="page-stack">
 <section class="page-heading-row">
 <div>
  <span class="eyebrow">PORTFOLIO · 资产</span>
  <h1>你的资产版图</h1>
  <p>统一查看现货、合约权益、理财本金与待结收益，按公开行情折算为 USDT。</p>
 </div>
 <button type="button" class="btn btn-ghost" id="portfolio-refresh">${icon('refresh', 16)} 刷新资产</button>
 </section>

 <section class="portfolio-hero panel">
 <div class="portfolio-hero-main">
  <span class="eyebrow">TOTAL ACCOUNT EQUITY</span>
 <span class="equity-label">总资产</span>
 <div class="equity-value"><strong data-equity-total>—</strong><span>USDT</span></div>
 <div class="equity-sub">
 <span class="tone-positive">${icon('shield', 14)} 环境净值</span>
 <span data-equity-updated>按当前公开行情折算</span>
 </div>
 <div class="equity-breakdown">
 <div><span>可用 USDT</span><strong data-equity-available>—</strong></div>
 <div><span>交易与理财锁定</span><strong data-equity-locked>—</strong></div>
 <div><span>进行中理财仓</span><strong data-equity-earn>—</strong></div>
 </div>
 </div>
 <div class="portfolio-allocation">
 <div class="donut" data-allocation-donut role="img" aria-label="资产配置环形图"><div class="donut-hole"><span>资产种类</span><strong data-asset-kinds>—</strong><small>按估值计算</small></div></div>
 <div class="allocation-legend" data-allocation-legend></div>
 </div>
  </section>

  <div data-portfolio-performance>${portfolioPerformanceMarkup(overview)}</div>

  <div class="portfolio-layout">
 <section class="panel holdings-panel">
 <div class="panel-head">
 <div><span class="eyebrow">HOLDINGS</span><h2>资产明细</h2></div>
 <span class="activity-hint">可用 + 锁定 = 总持仓</span>
 </div>
 <div class="holdings-scroll">
 <table class="holdings-table">
 <thead><tr><th>资产</th><th class="num">可用</th><th class="num">锁定</th><th class="num">公开价格</th><th class="num">估值 (USDT)</th><th>占比</th></tr></thead>
 <tbody data-holdings-body></tbody>
 </table>
 </div>
 <p class="holdings-footnote">${icon('info', 14)} 非 USDT 资产按公开行情估值。锁定部分会在限价单成交、撤单或理财赎回后变化。</p>
 </section>

 <aside class="portfolio-side">
 <section class="panel earn-glance">
 <div class="earn-glance-head">
 <span class="earn-glyph">${icon('earn', 22)}</span>
 <span class="tag">锁仓</span>
 </div>
 <span class="eyebrow">EARN OVERVIEW</span>
 <h2>让资金也有节奏</h2>
 <p>用 USDT 体验锁仓、线性计息与到期赎回。提前赎回不结算收益。</p>
 <div class="earn-glance-stats">
 <div><span>进行中</span><strong>${snapshot.earn.activeCount} <small>笔</small></strong></div>
 <div><span>锁定本金</span><strong>${fmtUsdt(snapshot.earn.principal)} <small>USDT</small></strong></div>
 <div><span>累计收益</span><strong class="tone-positive">+${fmtUsdt(snapshot.earn.accrued, 4)} <small>USDT</small></strong></div>
 </div>
 <a class="btn btn-lime btn-block" href="#/earn">进入锁仓 ${icon('arrowRight', 16)}</a>
 </section>

 <section class="panel portfolio-links">
 <span class="eyebrow">QUICK LINKS</span>
 <h2>继续</h2>
  <a href="#/markets">${icon('markets', 20)}<span><strong>浏览公开行情</strong><small>查看 ${state.markets.length} 种公开报价资产</small></span>${icon('chevronRight', 16)}</a>
 <a href="#/trade?symbol=BTC%2FUSDT">${icon('trade', 20)}<span><strong>进入交易台</strong><small>下单、撤单与查看成交</small></span>${icon('chevronRight', 16)}</a>
  <a href="#/analytics">${icon('trendUp', 20)}<span><strong>查看资产分析报告</strong><small>收益率、区间盈亏与资产走势</small></span>${icon('chevronRight', 16)}</a>
  <a href="#/ledger">${icon('ledger', 20)}<span><strong>查看资金账单</strong><small>每笔余额变化均有记录</small></span>${icon('chevronRight', 16)}</a>
 </section>
 </aside>
 </div>
 </div>`;

 function paint() {
 let balances = snapshot.balances.map(balanceView);
 let total = balances.reduce((sum, item) => sum + item.value, 0);
 for (const item of balances) {
 item.allocationPct = total > 0 ? (item.value / total) * 100 : 0;
 }
 balances = balances.sort((a, b) => b.value - a.value);

  root.querySelector('[data-equity-total]').textContent = fmtUsdt(overview ? overview.totalAssets : total);
 root.querySelector('[data-equity-available]').textContent = `${fmtUsdt(snapshot.availableUsdt)} USDT`;
 root.querySelector('[data-equity-locked]').textContent = `${fmtUsdt(snapshot.lockedUsdt)} USDT`;
 root.querySelector('[data-equity-earn]').textContent = `${snapshot.earn.activeCount} 笔 · ${fmtUsdt(snapshot.earn.principal)} USDT`;
 root.querySelector('[data-asset-kinds]').textContent = `${balances.length} 种`;

 const tbody = root.querySelector('[data-holdings-body]');
 tbody.innerHTML = balances.length ? balances.map((item) => {
 const tone = toneFor(item.asset);
 const unitPrice = item.asset === 'USDT' ? '1.0000' : fmtPrice(item.price);
 return `<tr data-holding="${escapeHtml(item.asset)}">
 <td><div class="holding-asset"><span class="holding-badge" style="--asset-tone:${tone};background:${tone}1f;color:${tone}">${escapeHtml(item.asset.slice(0, 1))}</span><div><strong>${escapeHtml(item.asset)}</strong><span>${item.asset === 'USDT' ? 'Tether · 计价单位' : '现货资产'}</span></div></div></td>
 <td class="num">${fmtUtcAmount(item.available, item.asset)}</td>
 <td class="num">${fmtUtcAmount(item.locked, item.asset)}</td>
 <td class="num">$${unitPrice}</td>
 <td class="num" data-holding-value>${fmtUsdt(item.value)}</td>
 <td><div class="allocation-cell"><div class="allocation-bar"><span style="width:${Math.max(1, item.allocationPct)}%;background:${tone}"></span></div><span data-holding-share>${fmtPct(item.allocationPct, 1)}</span></div></td>
 </tr>`;
 }).join('') : `<tr><td colspan="6"><div class="activity-empty">${icon('wallet', 24)}<strong>暂无资产</strong><span>还没有可展示的资产。</span></div></td></tr>`;

 const donut = root.querySelector('[data-allocation-donut]');
 const segments = [];
 let cursor = 0;
 for (const item of balances) {
 const end = cursor + item.allocationPct;
 segments.push(`${toneFor(item.asset)} ${cursor.toFixed(2)}% ${end.toFixed(2)}%`);
 cursor = end;
 }
 donut.style.background = balances.length ? `conic-gradient(${segments.join(', ')})` : 'rgba(255,255,255,.08)';
 root.querySelector('[data-allocation-legend]').innerHTML = balances.map((item) => `
 <div><span><i style="background:${toneFor(item.asset)}"></i>${escapeHtml(item.asset)}</span><strong data-legend-share="${escapeHtml(item.asset)}">${fmtPct(item.allocationPct, 1)}</strong></div>`).join('');
 }

 root.querySelector('#portfolio-refresh').addEventListener('click', async (event) => {
 const button = event.currentTarget;
 button.disabled = true;
 try {
  [snapshot, overview] = await Promise.all([
    api('/portfolio'),
    api('/analytics/overview').catch(() => null),
  ]);
  if (!ctx.isActive()) return;
  const performanceHost = root.querySelector('[data-portfolio-performance]');
  if (performanceHost) performanceHost.innerHTML = portfolioPerformanceMarkup(overview);
  paint();
 toast('资产已刷新', 'success');
 } catch (error) {
 toast(error.message, 'error');
 } finally {
 button.disabled = false;
 }
 });

 ctx.cleanup(subscribe((event) => {
 if (event.type !== 'prices') return;
 const marketPricesChanged = snapshot.balances.some((item) => {
 if (item.asset === 'USDT') return false;
 return snapshot.balances.find((entry) => entry.asset === item.asset)?.price !== marketBySymbol(`${item.asset}/USDT`)?.price;
 });
 if (marketPricesChanged) {
 for (const item of snapshot.balances) {
 if (item.asset === 'USDT') continue;
 const live = marketBySymbol(`${item.asset}/USDT`);
 if (live) item.price = live.price;
 }
 paint();
 }
 }));

 paint();
}

function fmtUtcAmount(value, asset) {
 return asset === 'USDT' ? fmtUsdt(value) : fmtQtyPortfolio(value);
}

function fmtQtyPortfolio(value) {
 const number = Number(value) || 0;
 return number.toLocaleString('en-US', { maximumFractionDigits: 6 });
}
