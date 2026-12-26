import { api } from '../api.js';
import { areaChart, bindAreaChart, coinMark, sparkline } from '../charts.js';
import {
 changeTone, escapeHtml, fmtCompactUsd, fmtPrice, fmtPct, fmtUsdt, greetingForNow,
} from '../format.js';
import { icon } from '../icons.js';
import { marketBySymbol, state, subscribe } from '../state.js';

const BTC = 'BTC/USDT';

function marketCapTotal(markets) {
 return markets.reduce((sum, market) => sum + Number(market.marketCap || 0), 0);
}

function volumeTotal(markets) {
 return markets.reduce((sum, market) => sum + Number(market.volume24 || 0), 0);
}

function breadthOf(markets) {
 return {
 up: markets.filter((market) => market.change24hPct > 0).length,
 down: markets.filter((market) => market.change24hPct < 0).length,
 };
}

function marketRowMarkup(market, index) {
 const tone = changeTone(market.change24hPct);
 return `<a class="watch-row" href="#/trade?symbol=${encodeURIComponent(market.symbol)}" data-watch-row="${market.symbol}">
 <span class="watch-rank">${String(index + 1).padStart(2, '0')}</span>
 <span class="watch-asset">${coinMark(market.baseAsset, market.tone, 'sm')}<span><strong>${escapeHtml(market.baseAsset)}</strong><small>${escapeHtml(market.name)}</small></span></span>
 <span class="watch-spark" data-watch-spark>${sparkline(market.sparkline, { color: tone === 'negative' ? '#ff637d' : '#2bd6a3' })}</span>
 <span class="watch-quote"><strong data-watch-price>$${fmtPrice(market.price)}</strong><small class="${tone}" data-watch-change>${fmtPct(market.change24hPct)}</small></span>
 </a>`;
}

function moversMarkup(markets) {
 const sorted = [...markets].sort((a, b) => b.change24hPct - a.change24hPct);
 const winners = sorted.slice(0, 3);
 const losers = sorted.slice(-3).reverse();
 const column = (title, rows, symbol) => `<div class="movers-column">
 <div class="movers-title"><span>${title}</span><small>${icon(symbol, 12)} 24H</small></div>
 ${rows.map((market) => `<a class="mover-row" href="#/trade?symbol=${encodeURIComponent(market.symbol)}">
 ${coinMark(market.baseAsset, market.tone, 'sm')}
 <span class="mover-name"><strong>${escapeHtml(market.baseAsset)}</strong><small>$${fmtPrice(market.price)}</small></span>
 <span class="mover-change change-pill ${changeTone(market.change24hPct)}">${fmtPct(market.change24hPct)}</span>
 </a>`).join('')}
 </div>`;
 return `${column('领涨榜', winners, 'trendUp')}${column('领跌榜', losers, 'trendDown')}`;
}

export async function render(root, ctx) {
 const [dashboard, history] = await Promise.all([
 api('/dashboard'),
 api(`/markets/${encodeURIComponent(BTC)}/history?points=96`).catch(() => null),
 ]);
 if (!ctx.isActive()) return;

  const userName = state.user?.displayName || state.user?.username || '朋友';
  const btc = marketBySymbol(BTC);
  let curve = history?.points?.map((point) => point.price) || [];
  let chartTimes = history?.points?.map((point) => Number(point.ts)).filter(Number.isFinite) || [];
  if (!curve.length && btc) curve = [...btc.sparkline];
  if (btc && curve[curve.length - 1] !== btc.price) {
    curve.push(btc.price);
    if (chartTimes.length === curve.length - 1) chartTimes.push(Date.now());
    else chartTimes = [];
  }

 const leaders = [...state.markets]
 .sort((a, b) => Number(b.marketCap || 0) - Number(a.marketCap || 0))
 .slice(0, 5);
 const cap = marketCapTotal(state.markets);
 const volume = volumeTotal(state.markets);
 const breadth = breadthOf(state.markets);
 const dominance = cap > 0 && btc ? (btc.marketCap / cap) * 100 : 0;
 const refreshSeconds = Math.max(1, Math.round((state.dataStatus?.refreshMs || 30000) / 1000));

 const quickActions = [
 {
 href: `#/trade?symbol=${encodeURIComponent(BTC)}`, icon: 'trade', tone: 'orange',
 title: '现货交易', text: '市价单与限价单，成交、冻结与撤单。', action: '打开交易台',
 },
 {
 href: '#/earn', icon: 'lock', tone: 'cyan',
 title: '理财', text: '体验期限锁定与按时间累计的收益。', action: '查看理财产品',
 },
 {
 href: '#/ledger', icon: 'ledger', tone: 'violet',
 title: '资金流水', text: '每一笔初始奖励、交易、赎回与手续费都有记录。', action: '查看全部账单',
 },
 ];

 root.innerHTML = `<div class="page-stack dashboard-page v2-page">
 <section class="dash-head">
 <div>
 <span class="eyebrow"><span class="eyebrow-mark"></span> MARKET OVERVIEW</span>
 <h1>${greetingForNow()}，<span class="text-accent">${escapeHtml(userName)}</span></h1>
 <p>一屏掌握公开市场行情，再用资产你的交易计划。</p>
 </div>
 <div class="dash-head-actions">
 <span class="local-mode-badge">${icon('shield', 15)} 公开行情 · 资金</span>
 <a class="btn btn-soft btn-sm" href="#/markets">探索全部市场 ${icon('arrowUpRight', 14)}</a>
 </div>
 </section>

 <section class="market-glance" aria-label="公开市场概览">
 <article class="glance-card">
 <div class="glance-top"><span class="glance-icon tone-orange">${icon('markets', 19)}</span><small>总市值</small></div>
 <strong data-glance-marketcap>${fmtCompactUsd(cap)}</strong>
 <span class="glance-note">${state.markets.length} 种资产 · 公开报价聚合</span>
 </article>
 <article class="glance-card">
 <div class="glance-top"><span class="glance-icon tone-cyan">${icon('trendUp', 19)}</span><small>24H 成交额</small></div>
 <strong data-glance-volume>${fmtCompactUsd(volume)}</strong>
 <span class="glance-note">来自 CoinGecko 公开数据</span>
 </article>
 <article class="glance-card">
 <div class="glance-top"><span class="glance-icon tone-green">${icon('pie', 19)}</span><small>市场广度</small></div>
 <strong data-glance-breadth>${breadth.up} 涨 <i>/</i> ${breadth.down} 跌</strong>
 <span class="glance-note"><span class="breadth-bar"><i style="width:${state.markets.length ? (breadth.up / state.markets.length) * 100 : 50}%"></i></span> 上涨资产占比</span>
 </article>
 <article class="glance-card">
 <div class="glance-top"><span class="glance-icon tone-gold">${icon('overview', 19)}</span><small>BTC 市值占比</small></div>
 <strong data-glance-dominance>${dominance.toFixed(1)}%</strong>
 <span class="glance-note">Bitcoin 在该组公开资产总市值中的权重</span>
 </article>
 </section>

 <section class="dash-hero-grid">
 <article class="panel dash-chart-panel">
 <div class="dash-panel-head">
 <div class="asset-title">
 ${btc ? coinMark('BTC', btc.tone) : ''}
 <div><span class="eyebrow">MARKET SPOTLIGHT</span><h2>Bitcoin <small>BTC/USDT</small></h2></div>
 </div>
 <div class="big-quote">
 <strong data-btc-price>${btc ? fmtPrice(btc.price) : '—'}</strong>
 <span class="quote-change ${changeTone(btc?.change24hPct)}" data-btc-change>${btc ? fmtPct(btc.change24hPct) : '—'}</span>
 </div>
 </div>
 <div class="chart-toolbar">
 <div class="chart-range"><span class="is-active">24H</span><span>公开走势</span></div>
 <span class="chart-note"><i></i> 公开行情 · 约 ${refreshSeconds} 秒更新</span>
 </div>
 <div class="dash-chart-stage" data-btc-chart>
 ${areaChart(curve, { width: 760, height: 280, color: btc?.tone || '#ff913a', gradientId: 'dashboard-gradient', label: 'BTC/USDT 公开价格走势' })}
 </div>
 <div class="chart-stats">
 <div><span>24H 最高</span><strong data-btc-high>${btc ? `$${fmtPrice(btc.high24)}` : '—'}</strong></div>
 <div><span>24H 最低</span><strong data-btc-low>${btc ? `$${fmtPrice(btc.low24)}` : '—'}</strong></div>
 <div><span>24H 成交额</span><strong data-btc-volume>${btc ? fmtCompactUsd(btc.volume24) : '—'}</strong></div>
 <div><span>市值</span><strong data-btc-mcap>${btc ? fmtCompactUsd(btc.marketCap || 0) : '—'}</strong></div>
 </div>
 </article>

 <aside class="panel dash-watch-panel">
 <div class="panel-head v2-panel-head">
 <div><span class="eyebrow">LEADERS</span><h2>市值领头羊</h2></div>
  <a class="text-link muted-link" href="#/markets">全部 ${state.markets.length} 种 ${icon('chevronRight', 14)}</a>
 </div>
 <div class="watch-list">${leaders.map(marketRowMarkup).join('')}</div>
 <div class="watch-note">${icon('info', 14)} 关注榜按公开市值排序，仅作行情观察。</div>
 </aside>
 </section>

 <section class="dash-lower-grid">
 <article class="panel dash-equity-panel">
 <div class="panel-head v2-panel-head">
 <div><span class="eyebrow">PORTFOLIO</span><h2>我的资产</h2></div>
 <span class="demo-badge">${icon('shield', 14)} 资金账户</span>
 </div>
 <div class="equity-line">
 <div>
 <span class="equity-caption">总资产</span>
 <div class="equity-amount"><span data-total-equity>${fmtUsdt(dashboard.totalUsdt)}</span><small>USDT</small></div>
 </div>
 <div class="equity-delta"><span>当前委托</span><strong>${dashboard.openOrders} <small>笔未成交</small></strong></div>
 </div>
 <div class="equity-breakdown">
 <div><span>可用资金</span><strong>${fmtUsdt(dashboard.availableUsdt)} <small>USDT</small></strong></div>
 <div><span>锁定 / 在途</span><strong>${fmtUsdt(dashboard.lockedUsdt)} <small>USDT</small></strong></div>
 <div><span>累计计息</span><strong>${fmtUsdt(dashboard.earn.accrued, 4)} <small>USDT</small></strong></div>
 <div><span>进行中理财</span><strong>${dashboard.earn.activeCount} <small>笔</small></strong></div>
 </div>
 <div class="equity-actions">
 <a class="btn btn-lime" href="#/portfolio">查看资产明细 ${icon('arrowRight', 16)}</a>
 <a class="btn btn-soft" href="#/trade?symbol=${encodeURIComponent(BTC)}">开始交易</a>
 </div>
 </article>

 <aside class="panel dash-movers-panel">
 <div class="panel-head v2-panel-head">
 <div><span class="eyebrow">MARKET MOVERS</span><h2>今日涨跌榜</h2></div>
 <span class="soft-pill">${icon('refresh', 13)} ${refreshSeconds}s</span>
 </div>
 <div class="movers-grid" data-dashboard-movers>${moversMarkup(state.markets)}</div>
 </aside>
 </section>

 <section class="quick-section">
 <div class="section-heading"><div><span class="eyebrow">QUICK START</span><h2>从哪里开始？</h2></div><span class="heading-note">账户资产 · 全程留痕</span></div>
 <div class="quick-grid">
 ${quickActions.map((action) => `<a class="panel quick-card" href="${action.href}">
 <span class="quick-icon tone-${action.tone}">${icon(action.icon, 21)}</span>
 <span class="quick-copy"><strong>${action.title}</strong><span>${action.text}</span><em>${action.action} ${icon('arrowUpRight', 14)}</em></span>
 </a>`).join('')}
 </div>
 </section>
 </div>`;

 const totalEl = root.querySelector('[data-total-equity]');
 const btcPriceEl = root.querySelector('[data-btc-price]');
 const btcChangeEl = root.querySelector('[data-btc-change]');
 const chartEl = root.querySelector('[data-btc-chart]');
 const capEl = root.querySelector('[data-glance-marketcap]');
 const volEl = root.querySelector('[data-glance-volume]');
 const breadthEl = root.querySelector('[data-glance-breadth]');
 const dominanceEl = root.querySelector('[data-glance-dominance]');
  const moversEl = root.querySelector('[data-dashboard-movers]');
  let lastCurvePrice = curve[curve.length - 1];
  let lastMoverSignature = '';
  const bindDashboardChart = (color) => bindAreaChart(chartEl, curve, {
    timestamps: chartTimes.length === curve.length ? chartTimes : null,
    label: 'BTC/USDT 24小时公开价格走势',
    color: color || btc?.tone || '#ff913a',
  });
  bindDashboardChart(btc?.tone);

 const unsubscribe = subscribe((event) => {
 if (event.type !== 'prices') return;

 const usdtBase = dashboard.balances
 .filter((item) => item.asset === 'USDT')
 .reduce((sum, item) => sum + item.total, 0);
 let total = usdtBase;
 for (const balance of dashboard.balances) {
 if (balance.asset === 'USDT') continue;
 const market = state.markets.find((item) => item.baseAsset === balance.asset);
 if (market) total += balance.total * market.price;
 }
 totalEl.textContent = fmtUsdt(total);

 const nextCap = marketCapTotal(state.markets);
 const nextVolume = volumeTotal(state.markets);
 const nextBreadth = breadthOf(state.markets);
 const nextBtc = marketBySymbol(BTC);
 if (capEl) capEl.textContent = fmtCompactUsd(nextCap);
 if (volEl) volEl.textContent = fmtCompactUsd(nextVolume);
 if (breadthEl) breadthEl.innerHTML = `${nextBreadth.up} 涨 <i>/</i> ${nextBreadth.down} 跌`;
 if (dominanceEl) dominanceEl.textContent = `${nextCap > 0 && nextBtc ? ((nextBtc.marketCap / nextCap) * 100).toFixed(1) : '0.0'}%`;

 if (nextBtc) {
 btcPriceEl.textContent = fmtPrice(nextBtc.price);
 btcChangeEl.textContent = fmtPct(nextBtc.change24hPct);
 btcChangeEl.className = `quote-change ${changeTone(nextBtc.change24hPct)}`;
 const highEl = root.querySelector('[data-btc-high]');
 const lowEl = root.querySelector('[data-btc-low]');
 const volumeEl = root.querySelector('[data-btc-volume]');
 const mcapEl = root.querySelector('[data-btc-mcap]');
 if (highEl) highEl.textContent = `$${fmtPrice(nextBtc.high24)}`;
 if (lowEl) lowEl.textContent = `$${fmtPrice(nextBtc.low24)}`;
 if (volumeEl) volumeEl.textContent = fmtCompactUsd(nextBtc.volume24);
 if (mcapEl) mcapEl.textContent = fmtCompactUsd(nextBtc.marketCap || 0);
  if (nextBtc.price !== lastCurvePrice) {
  curve = [...curve, nextBtc.price].slice(-96);
  if (chartTimes.length === curve.length - 1) chartTimes = [...chartTimes, Date.now()].slice(-96);
  else chartTimes = [];
  lastCurvePrice = nextBtc.price;
  chartEl.innerHTML = areaChart(curve, {
  width: 760, height: 280, color: nextBtc.tone, gradientId: 'dashboard-gradient',
  label: 'BTC/USDT 公开价格走势',
  });
  bindDashboardChart(nextBtc.tone);
  }
 }

 for (const market of state.markets) {
 const row = root.querySelector(`[data-watch-row="${market.symbol}"]`);
 if (!row) continue;
 const price = row.querySelector('[data-watch-price]');
 const change = row.querySelector('[data-watch-change]');
 const spark = row.querySelector('[data-watch-spark]');
 if (price) price.textContent = `$${fmtPrice(market.price)}`;
 if (change) {
 change.textContent = fmtPct(market.change24hPct);
 change.className = changeTone(market.change24hPct);
 }
 if (spark) {
 spark.innerHTML = sparkline(market.sparkline, { color: market.change24hPct >= 0 ? '#2bd6a3' : '#ff637d' });
 }
 }

 const signature = state.markets.map((market) => `${market.symbol}:${market.change24hPct.toFixed(2)}`).join('|');
 if (moversEl && signature !== lastMoverSignature) {
 lastMoverSignature = signature;
 moversEl.innerHTML = moversMarkup(state.markets);
 }
 });
 ctx.cleanup(unsubscribe);
}
