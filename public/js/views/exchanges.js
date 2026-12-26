import { api } from '../api.js';
import {
 changeTone, escapeHtml, fmtCompactUsd, fmtPct,
} from '../format.js';
import { icon } from '../icons.js';
import { setMarkets, state, subscribe } from '../state.js';

const SORTABLE = new Set(['rank', 'volume24', 'volume7d', 'volume30d', 'marketCount', 'performance24hPct']);

function formatTime(timestamp) {
 const date = new Date(Number(timestamp) || Date.now());
 return date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function totalCap(markets) {
 return markets.reduce((sum, market) => sum + Number(market.marketCap || 0), 0);
}

function totalVolume(markets) {
 return markets.reduce((sum, market) => sum + Number(market.volume24 || 0), 0);
}

/** All figures here are derived only from public coin quotes or the public exchange board. */
function getMarketContext(snapshot) {
 const markets = state.markets;
 const cap = totalCap(markets);
 const volume = totalVolume(markets);
 const btc = markets.find((market) => market.symbol === 'BTC/USDT');
 const up = markets.filter((market) => Number(market.change24hPct) > 0).length;
 const down = markets.filter((market) => Number(market.change24hPct) < 0).length;
 const capWeightedChange = cap > 0
 ? markets.reduce((sum, market) => sum + Number(market.marketCap || 0) * Number(market.change24hPct || 0), 0) / cap
 : 0;
 const byChange = [...markets].sort((a, b) => Number(b.change24hPct || 0) - Number(a.change24hPct || 0));
 const byExchange = [...snapshot.exchanges].sort((a, b) => Number(b.performance24hPct || 0) - Number(a.performance24hPct || 0));
 const volumeLeader = [...snapshot.exchanges].sort((a, b) => Number(b.volume24 || 0) - Number(a.volume24 || 0))[0];
 return {
 cap,
 volume,
 btc,
 btcDominance: cap > 0 && btc ? (Number(btc.marketCap || 0) / cap) * 100 : 0,
 up,
 down,
 capWeightedChange,
 topGainer: byChange[0] || null,
 topLoser: byChange.length ? byChange[byChange.length - 1] : null,
 volumeLeader: volumeLeader || null,
 dailyLeader: byExchange[0] || null,
 exchangeSource: snapshot.sourceLabel || 'CoinStats',
 };
}

function sourceState(snapshot) {
 const status = state.dataStatus;
 if (status?.live) return '公开数据在线';
 if (snapshot.source === 'fallback') return '备用快照';
 return '公开数据快照';
}

export async function render(root, ctx) {
 let snapshot = await api('/exchanges');
 if (!ctx.isActive()) return;
 if (!state.markets.length) {
 const markets = await api('/markets');
 if (!ctx.isActive()) return;
 setMarkets(markets);
 }

 let searchQuery = '';
 // CoinStats' leaderboard order is authoritative: some reported futures volumes
 // are larger than the spot volume of exchanges ranked above them. Keep that
 // published ranking by default; clicking a volume column sorts the live values
 // numerically in either direction.
 let sortKey = 'rank';
 let sortDirection = 1;
 let selectedId = [...snapshot.exchanges].sort((a, b) => b.performance24hPct - a.performance24hPct)[0]?.id || snapshot.exchanges[0]?.id || null;
 let refreshingBoard = false;

 root.innerHTML = `<div class="page-stack cs-exchanges-page">
 <header class="cs-title-block cs-title-center">
 <span class="cs-kicker">TOP CRYPTOCURRENCY EXCHANGES</span>
 <h1>按交易量排名的顶级加密交易所</h1>
 <p>通过 Lumen Exchange 查看公开市场中的加密货币交易所每日表现</p>
 </header>

 <div class="cs-board-tabs-row">
 <nav class="cs-section-tabs" aria-label="市场频道">
 <a class="cs-section-tab" href="#/markets">加密货币</a>
 <a class="cs-section-tab" href="#/markets">趋势</a>
 <a class="cs-section-tab" href="#/markets?filter=gainers">涨幅榜</a>
 <a class="cs-section-tab" href="#/markets?filter=losers">跌幅榜</a>
 <a class="cs-section-tab" href="#/markets?filter=favorites">收藏列表</a>
 <a class="cs-section-tab is-active" href="#/exchanges" aria-current="page">交易所</a>
 </nav>
 <div class="cs-board-state"><span class="cs-live-dot"><i></i> ${sourceState(snapshot)}</span><span class="cs-board-divider"></span><span data-exchange-sync>${formatTime(snapshot.updatedAt)} 更新 · 每 ${Math.round((state.dataStatus?.refreshMs || 30000) / 1000)} 秒同步</span></div>
 </div>

 <section class="cs-exchange-metrics" data-exchange-metrics aria-label="公开市场数据"></section>

 <section class="cs-board-heading">
 <div>
 <span class="cs-kicker">EXCHANGE LEADERBOARD</span>
 <h2>交易所</h2>
 </div>
 <div class="cs-daily-highlight">
 <span class="cs-daily-highlight-label">今日每日表现</span>
 <span data-daily-highlight></span>
 </div>
 </section>

 <div class="cs-exchanges-layout">
 <section class="cs-exchange-board">
 <div class="cs-table-tools">
 <div class="cs-panel-title">
 <strong>公开榜单前 ${snapshot.exchanges.length} 家</strong>
 <span data-exchange-count>${snapshot.exchanges.length} 家交易所</span>
 </div>
 <div class="cs-tools-right">
 <div class="search-box cs-search">${icon('search', 16)}<input id="exchange-search" type="search" placeholder="搜索交易所…" aria-label="搜索交易所" autocomplete="off"></div>
 </div>
 </div>
 <div class="cs-table-note">
 <span>${icon('info', 13)} 榜单来自 ${escapeHtml(snapshot.sourceLabel || '公开数据源')}；24 小时变化为成交量变化。</span>
 <span>成交额 / USDT</span>
 </div>
 <div class="table-scroll">
 <table class="cs-exchange-table">
 <thead><tr>
 <th class="col-rank">#</th>
 <th class="col-name">名称</th>
 <th class="align-right"><button type="button" class="cs-sort-button" data-exchange-sort="volume24">24 小时成交量 <span data-sort-arrow>↓</span></button></th>
 <th class="align-right col-volume7"><button type="button" class="cs-sort-button" data-exchange-sort="volume7d">7 日成交量 <span data-sort-arrow></span></button></th>
 <th class="align-right col-volume30"><button type="button" class="cs-sort-button" data-exchange-sort="volume30d">30 日成交量 <span data-sort-arrow></span></button></th>
 <th class="align-right col-markets"><button type="button" class="cs-sort-button" data-exchange-sort="marketCount">市场数量 <span data-sort-arrow></span></button></th>
 <th class="align-right"><button type="button" class="cs-sort-button" data-exchange-sort="performance24hPct">24 小时成交量变化 <span data-sort-arrow></span></button></th>
 <th class="align-right col-listed">上线日期</th>
 </tr></thead>
 <tbody data-exchange-rows></tbody>
 </table>
 </div>
 </section>

 <aside class="cs-daily-panel" data-exchange-detail aria-live="polite"></aside>
 </div>

 <div class="info-callout cs-info-callout">
 <span class="callout-icon">${icon('info', 17)}</span>
 <p><strong>公开市场数据。</strong> 币种报价来自 CoinGecko，交易所榜单来自 ${escapeHtml(snapshot.sourceLabel || '公开数据源')}；“24 小时变化”表示成交量变化，并非交易所价格涨跌。平台交易与钱包服务由 Lumen Exchange 提供。</p>
 </div>
 </div>`;

 const metricsEl = root.querySelector('[data-exchange-metrics]');
 const rowsEl = root.querySelector('[data-exchange-rows]');
 const detailEl = root.querySelector('[data-exchange-detail]');
 const searchInput = root.querySelector('#exchange-search');
 const countEl = root.querySelector('[data-exchange-count]');
 const sortButtons = [...root.querySelectorAll('[data-exchange-sort]')];

 function sortedRows() {
 const q = searchQuery.trim().toLowerCase();
 let rows = [...snapshot.exchanges];
 if (q) rows = rows.filter((row) => row.name.toLowerCase().includes(q) || row.id.toLowerCase().includes(q));
 rows.sort((a, b) => {
 if (sortKey === 'name') return sortDirection * String(a.name).localeCompare(String(b.name));
 return sortDirection * (Number(a[sortKey] || 0) - Number(b[sortKey] || 0));
 });
 return rows;
 }

 function paintSort() {
 for (const button of sortButtons) {
 const active = button.dataset.exchangeSort === sortKey;
 const holder = button.closest('th');
 if (holder) holder.setAttribute('aria-sort', active ? (sortDirection === 1 ? 'ascending' : 'descending') : 'none');
 button.classList.toggle('is-sorted', active);
 const arrow = button.querySelector('[data-sort-arrow]');
 if (arrow) arrow.textContent = active ? (sortDirection === 1 ? '↑' : '↓') : '';
 }
 }

 function metric(label, value, note, noteClass = '') {
 return `<div class="cs-metric"><span class="cs-metric-label">${label}</span><strong>${value}</strong><span class="cs-metric-note ${noteClass}">${note}</span></div>`;
 }

 function paintMetrics() {
 const context = getMarketContext(snapshot);
 const gain = context.topGainer;
 const lose = context.topLoser;
 const volumeLeader = context.volumeLeader;
 const dailyLeader = context.dailyLeader;
 metricsEl.innerHTML = [
 metric('市值', fmtCompactUsd(context.cap), `${fmtPct(context.capWeightedChange)} 24H`, changeTone(context.capWeightedChange)),
 metric('24 小时成交量', fmtCompactUsd(context.volume), `${icon('trendUp', 12)} ${state.markets.length} 个公开市场`, 'tone-positive'),
 metric('BTC 主导度', `${context.btcDominance.toFixed(2)}%`, `${fmtPct(context.btc?.change24hPct || 0)} 24H`, changeTone(context.btc?.change24hPct || 0)),
 metric('市场广度', `${context.up} 涨 <small>/ ${context.down} 跌</small>`, `上涨 <b class="tone-positive">${context.up}</b> · 下跌 <b class="tone-negative">${context.down}</b>`),
 metric('领涨资产', escapeHtml(gain?.baseAsset || '—'), gain ? `${fmtPct(gain.change24hPct)} · ${escapeHtml(gain.name)}` : '暂无数据', changeTone(gain?.change24hPct || 0)),
 metric('领跌资产', escapeHtml(lose?.baseAsset || '—'), lose ? `${fmtPct(lose.change24hPct)} · ${escapeHtml(lose.name)}` : '暂无数据', changeTone(lose?.change24hPct || 0)),
 metric('成交量榜首', escapeHtml(volumeLeader?.name || '—'), volumeLeader ? `${fmtCompactUsd(volumeLeader.volume24)} · ${escapeHtml(context.exchangeSource)}` : '暂无数据'),
 metric('每日表现最佳', escapeHtml(dailyLeader?.name || '—'), dailyLeader ? `成交量日变化 ${fmtPct(dailyLeader.performance24hPct)}` : '暂无数据', changeTone(dailyLeader?.performance24hPct || 0)),
 ].join('');
 const highlight = root.querySelector('[data-daily-highlight]');
 if (highlight && dailyLeader) {
 const fallback = escapeHtml(String(dailyLeader.name || '?').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() || 'EX');
 highlight.innerHTML = `<span class="cs-highlight-logo exchange-logo-img" data-fallback="${fallback}"><img src="${dailyLeader.logo}" alt="" loading="lazy"></span><strong>${escapeHtml(dailyLeader.name)}</strong><span class="cs-highlight-change ${dailyLeader.performance24hPct >= 0 ? 'tone-positive' : 'tone-negative'}">${fmtPct(dailyLeader.performance24hPct)}</span>`;
 }
 }

 function paintRows() {
 const rows = sortedRows();
 countEl.textContent = `${rows.length} 家交易所`;
 if (!rows.length) {
 rowsEl.innerHTML = `<tr><td colspan="8"><div class="table-empty cs-empty">${icon('search', 25)}<strong>没有找到匹配的交易所</strong><span>换一个关键词试试，例如 Binance、Coinbase 或 OKX。</span></div></td></tr>`;
 return;
 }
 rowsEl.innerHTML = rows.map((row) => {
 const best = row.id === selectedId;
 const positive = row.performance24hPct >= 0;
 const arrow = positive ? '▲' : '▼';
 const fallback = escapeHtml(String(row.name || '?').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() || 'EX');
 return `<tr data-exchange-row="${escapeHtml(row.id)}" class="${best ? 'is-selected' : ''}">
 <td class="col-rank"><span class="market-rank">${row.rank}</span></td>
 <td class="col-name"><button type="button" class="cs-exchange-link" data-exchange-select="${escapeHtml(row.id)}"><span class="cs-exchange-logo exchange-logo-img" data-fallback="${fallback}"><img src="${row.logo}" alt="" loading="lazy" draggable="false"></span><strong>${escapeHtml(row.name)}</strong></button></td>
 <td class="align-right"><strong class="cs-volume-main mono">${fmtCompactUsd(row.volume24)}</strong></td>
 <td class="align-right col-volume7"><span class="cs-muted-value mono">${fmtCompactUsd(row.volume7d)}</span></td>
 <td class="align-right col-volume30"><span class="cs-muted-value mono">${fmtCompactUsd(row.volume30d)}</span></td>
 <td class="align-right col-markets"><span class="cs-muted-value mono">${Number(row.marketCount).toLocaleString('en-US')}</span></td>
 <td class="align-right"><span class="cs-performance ${positive ? 'tone-positive' : 'tone-negative'}">${arrow} ${fmtPct(row.performance24hPct)}</span></td>
 <td class="align-right col-listed"><span class="cs-listed">${escapeHtml(row.listed)}</span></td>
 </tr>`;
 }).join('');
 }

 function detailMarkup(row) {
 if (!row) return '';
 const positive = row.performance24hPct >= 0;
 const maxPerformance = Math.max(...snapshot.exchanges.map((item) => Math.abs(item.performance24hPct)), 1);
 const performanceWidth = Math.max(7, Math.min(100, (Math.abs(row.performance24hPct) / maxPerformance) * 100));
 const fallback = escapeHtml(String(row.name || '?').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() || 'EX');
 return `<div class="cs-daily-head">
 <span class="cs-kicker">DAILY SNAPSHOT</span>
 <span class="cs-daily-tag">每日表现</span>
 </div>
 <div class="cs-daily-identity">
 <span class="cs-daily-logo exchange-logo-img" data-fallback="${fallback}"><img src="${row.logo}" alt="${escapeHtml(row.name)}"></span>
 <div><h2>${escapeHtml(row.name)}</h2><span>成交量排名 #${row.rank} · ${escapeHtml(row.listed)} 上线</span></div>
 </div>
 <div class="cs-daily-performance ${positive ? 'is-positive' : 'is-negative'}">
 <span>24 小时成交量变化</span>
 <strong>${positive ? '+' : ''}${Number(row.performance24hPct).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</strong>
 <div class="cs-performance-track"><i style="width:${performanceWidth}%"></i></div>
 <small>${positive ? '放量' : '缩量'} · 较前一交易日成交量变化</small>
 </div>
 <dl class="cs-daily-facts">
 <div><dt>24 小时成交量</dt><dd>${fmtCompactUsd(row.volume24)}</dd></div>
 <div><dt>7 日成交量</dt><dd>${fmtCompactUsd(row.volume7d)}</dd></div>
 <div><dt>30 日成交量</dt><dd>${fmtCompactUsd(row.volume30d)}</dd></div>
 <div><dt>市场数量</dt><dd>${Number(row.marketCount).toLocaleString('en-US')}</dd></div>
 </dl>
 <div class="cs-daily-foot">${icon('shield', 14)} ${escapeHtml(snapshot.sourceLabel || '公开数据源')} · ${formatTime(snapshot.updatedAt)} 更新 · 仅作公开市场观察。</div>`;
 }

 function paintDetail() {
 const row = snapshot.exchanges.find((item) => item.id === selectedId) || snapshot.exchanges[0];
 detailEl.innerHTML = detailMarkup(row);
 }

 function paintMeta() {
 const syncEl = root.querySelector('[data-exchange-sync]');
 if (syncEl) syncEl.textContent = `${formatTime(snapshot.updatedAt)} 更新 · 每 ${Math.round((state.dataStatus?.refreshMs || 30000) / 1000)} 秒同步`;
 const stateEl = root.querySelector('.cs-board-state .cs-live-dot');
 if (stateEl) stateEl.innerHTML = `<i></i> ${sourceState(snapshot)}`;
 }

 function paintAll() {
 paintMeta();
 paintSort();
 paintMetrics();
 paintRows();
 paintDetail();
 }

 function selectExchange(id) {
 selectedId = id;
 paintRows();
 paintDetail();
 }

 async function refreshBoard() {
 if (refreshingBoard || !ctx.isActive()) return;
 refreshingBoard = true;
 try {
 const next = await api('/exchanges');
 if (!ctx.isActive()) return;
 snapshot = next;
 if (!snapshot.exchanges.some((item) => item.id === selectedId)) selectedId = snapshot.exchanges[0]?.id || null;
 paintAll();
 } catch {
 // Keep the last good public snapshot on screen during a transient fetch error.
 } finally {
 refreshingBoard = false;
 }
 }

 searchInput.addEventListener('input', () => {
 searchQuery = searchInput.value;
 paintRows();
 });
 for (const button of sortButtons) {
 button.addEventListener('click', () => {
 const key = button.dataset.exchangeSort;
 if (!SORTABLE.has(key)) return;
 if (sortKey === key) sortDirection *= -1;
 else { sortKey = key; sortDirection = -1; }
 paintSort();
 paintRows();
 });
 }
 rowsEl.addEventListener('click', (event) => {
 const target = event.target.closest('[data-exchange-select]');
 if (target) selectExchange(target.dataset.exchangeSelect);
 });
 rowsEl.addEventListener('keydown', (event) => {
 if (event.key !== 'Enter' && event.key !== ' ') return;
 const target = event.target.closest('[data-exchange-select]');
 if (!target) return;
 event.preventDefault();
 selectExchange(target.dataset.exchangeSelect);
 });

 paintAll();
 const unsubscribe = subscribe((event) => {
 if (event.type === 'prices') {
 paintMetrics();
 refreshBoard();
 } else if (event.type === 'data-status') {
 paintMeta();
 }
 });
 ctx.cleanup(unsubscribe);
}
