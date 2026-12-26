import { api } from '../api.js';
import { coinMark } from '../charts.js';
import {
 changeTone, escapeHtml, fmtCompactUsd, fmtPct, fmtPrice, fmtQty, fmtTime, fmtUsdt, sideLabel,
} from '../format.js';
import { icon } from '../icons.js';
import { mountProChart } from '../pro-chart.js';
import { marketBySymbol, state, subscribe, updateQuotes } from '../state.js';
import { toast } from '../ui.js';
import { openGateTicker } from '../gate-ticker.js';

function candleIntervalLabel(minutes) {
 const value = Number(minutes) || 15;
 if (value === 1440) return '1 日';
 if (value >= 60) return `${Math.floor(value / 60)} 小时`;
 return `${value} 分钟`;
}

function orderTypeLabel(orderType) {
  if (orderType === 'stop-limit') return '条件限价';
  if (orderType === 'limit') return '限价';
  return '市价';
}

export async function render(root, ctx) {
 const symbol = state.markets.some((item) => item.symbol === ctx.query.symbol)
 ? ctx.query.symbol
 : 'BTC/USDT';
 const marketSeed = marketBySymbol(symbol);
 if (!marketSeed) {
 root.innerHTML = '<div class="panel empty-page"><h2>市场尚未加载</h2><p>请刷新页面重试。</p></div>';
 return;
 }

 const encoded = encodeURIComponent(symbol);
  const [historyData, initialOrders, initialTrades, initialPortfolio, initialOrderbook, initialAnalytics] = await Promise.all([
  api(`/markets/${encoded}/history?points=120&fresh=1`),
  api(`/orders?symbol=${encoded}&limit=50`),
  api(`/trades?symbol=${encoded}&limit=12`),
  api('/portfolio'),
  api(`/markets/${encoded}/orderbook?limit=16`).catch(() => null),
  api('/analytics/overview').catch(() => null),
  ]);
 if (!ctx.isActive()) return;

 let market = marketBySymbol(symbol) || marketSeed;
 const base = market.baseAsset;
 const quickPairs = [...state.markets]
   .sort((a, b) => (Number(b.volume24) || 0) - (Number(a.volume24) || 0))
   .slice(0, 7);
 if (!quickPairs.some((item) => item.symbol === symbol)) quickPairs.unshift(market);
 const initialCandles = Array.isArray(historyData.candles) ? historyData.candles : [];
 let candleInterval = Math.max(1, Number(historyData.interval ?? market.klineMinutes) || 15);
  let chartSnapshot = historyData;
  let lastCurvePrice = market.price;
  let allOrders = Array.isArray(initialOrders) ? initialOrders : [];
  let openOrders = allOrders.filter((row) => row.status === 'open');
  let orderHistory = allOrders.filter((row) => row.status !== 'open');
  let recentTrades = initialTrades;
  let portfolio = initialPortfolio;
  let orderBook = initialOrderbook;
  let analyticsOverview = initialAnalytics;
  let feeBps = Number(portfolio?.vip?.feeBps);
  if (!Number.isFinite(feeBps)) feeBps = 10;
  let feeRate = feeBps / 10000;
  let side = 'buy';
  let type = 'market';
  let submitting = false;

  function tradeChartOverlays() {
    const events = recentTrades
      .filter((trade) => trade.symbol === symbol)
      .map((trade) => ({
        id: `trade-${trade.id}`,
        time: trade.createdAt,
        price: Number(trade.price),
        side: trade.side,
        kind: 'trade',
        label: `${trade.side === 'buy' ? 'B' : 'S'} ${fmtPrice(trade.price)}`,
        title: `${trade.side === 'buy' ? '现货买入' : '现货卖出'} ${fmtQty(trade.quantity)} ${base} @ ${fmtPrice(trade.price)} USDT · ${fmtTime(trade.createdAt)}`,
      }));
    const lines = [];
    for (const order of openOrders) {
      if (order.symbol !== symbol) continue;
      const limit = Number(order.limitPrice);
      const trigger = Number(order.triggerPrice);
      const labelSide = order.side === 'buy' ? '买' : '卖';
      const kind = order.side === 'buy' ? 'buy' : 'sell';
      if (Number.isFinite(limit) && limit > 0) {
        lines.push({
          id: `order-${order.id}`,
          price: limit,
          kind,
          label: `${labelSide}单 ${fmtPrice(limit)}`,
        });
      }
      if (Number.isFinite(trigger) && trigger > 0) {
        lines.push({
          id: `order-trigger-${order.id}`,
          price: trigger,
          kind,
          label: `${labelSide}单触发 ${fmtPrice(trigger)}`,
          solid: false,
        });
      }
    }
    const position = (portfolio?.spotPositions || []).find((item) => item.symbol === symbol);
    if (position?.hasCostBasis && Number(position.averageCost) > 0) {
      lines.push({
        id: 'spot-cost',
        price: Number(position.averageCost),
        kind: 'cost',
        label: `持仓成本 ${fmtPrice(position.averageCost)}`,
      });
    }
    return { lines, events };
  }

  root.innerHTML = `<div class="page-stack trade-page gate-trade-page">
  <header class="gt-quote-bar">
    <div class="gt-identity">
      ${coinMark(base, market.tone, 'md')}
      <div class="gt-identity-copy">
        <div class="gt-pair-line"><h1>现货交易台</h1><strong>${escapeHtml(base)}<small>/USDT</small></strong></div>
        <div class="gt-pair-sub"><span>${escapeHtml(market.name)}</span><span class="gt-tag">现货</span><span class="gt-tag gt-tag-live"><i></i>实时行情</span></div>
      </div>
    </div>
    <div class="gt-last">
      <strong data-trade-price>${fmtPrice(market.price)}</strong>
      <span class="quote-change ${changeTone(market.change24hPct)}" data-trade-change>${fmtPct(market.change24hPct)}</span>
    </div>
    <dl class="gt-stats">
      <div><dt>24h 最高</dt><dd data-trade-high>$${fmtPrice(market.high24)}</dd></div>
      <div><dt>24h 最低</dt><dd data-trade-low>$${fmtPrice(market.low24)}</dd></div>
      <div><dt>24h 成交额</dt><dd data-trade-volume>${fmtCompactUsd(market.volume24)}</dd></div>
      <div><dt>订单类型</dt><dd>市价 · 限价 · 条件</dd></div>
    </dl>
    <label class="gt-pair-pick">
      <span>交易对</span>
      <select data-trade-symbol-picker aria-label="选择交易对">
        ${state.markets.map((item) => `<option value="${escapeHtml(item.symbol)}" ${item.symbol === symbol ? 'selected' : ''}>${escapeHtml(item.symbol)} · ${escapeHtml(item.name)}</option>`).join('')}
      </select>
    </label>
  </header>

  <nav class="gt-quick-pairs" aria-label="热门交易对">
    <span class="gt-quick-label">${icon('bolt', 13)} 热门</span>
    <div class="gt-quick-scroll">
      ${quickPairs.map((item) => `<button type="button" class="gt-quick-pair ${item.symbol === symbol ? 'is-current' : ''}" data-trade-quick-symbol="${escapeHtml(item.symbol)}" ${item.symbol === symbol ? 'aria-current="true"' : ''}>
        ${coinMark(item.baseAsset, item.tone, 'xs')}
        <span class="gt-quick-sym">${escapeHtml(item.baseAsset)}<small>/USDT</small></span>
        <span class="gt-quick-price" data-strip-price="${escapeHtml(item.symbol)}">${fmtPrice(item.price)}</span>
        <span class="gt-quick-chg ${changeTone(item.change24hPct)}">${fmtPct(item.change24hPct)}</span>
      </button>`).join('')}
    </div>
  </nav>

  <section class="panel gt-performance-strip" aria-label="现货持仓收益率">
    <div class="gt-performance-main">
      <span class="gt-performance-icon">${icon('trendUp', 18)}</span>
      <div class="gt-performance-title">
        <span class="eyebrow">POSITION RETURN</span>
        <h2>${escapeHtml(base)}/USDT 持仓收益率</h2>
        <p data-trade-perf-note>正在同步持仓成本…</p>
      </div>
      <div class="gt-performance-return">
        <span>未实现收益率</span>
        <strong data-trade-perf-return>—</strong>
      </div>
    </div>
    <dl class="gt-performance-stats">
      <div><dt>持仓均价</dt><dd data-trade-perf-avg>—</dd></div>
      <div><dt>持仓数量</dt><dd data-trade-perf-qty>—</dd></div>
      <div><dt>持仓市值</dt><dd data-trade-perf-value>—</dd></div>
      <div><dt>未实现盈亏</dt><dd data-trade-perf-pnl>—</dd></div>
      <div><dt>账户累计收益率</dt><dd data-trade-perf-total>—</dd></div>
      <a class="gt-performance-link" href="#/analytics">资产分析报告 ${icon('arrowUpRight', 13)}</a>
    </dl>
  </section>

  <div class="gt-trade-workspace">
    <section class="panel gt-chart-panel">
      <div class="gt-panel-tabs">
        <span class="gt-panel-tab is-active">${icon('markets', 15)} 图表</span>
        <a class="gt-panel-tab" href="#/markets?symbol=${encodeURIComponent(symbol)}">市场数据</a>
        <a class="gt-panel-tab" href="#/contracts">合约交易</a>
        <span class="gt-panel-live"><i></i>${escapeHtml(base)} / USDT</span>
      </div>
      <div class="trade-chart-stage" data-trade-chart></div>
      <div class="chart-foot">
        <span class="chart-caption" data-trade-candle-caption><span class="caption-line" style="background:${market.tone}"></span>K 线 · ${candleIntervalLabel(candleInterval)} · ${initialCandles.length} 根 · 公开行情</span>
        <span class="chart-caption" data-trade-candle-source></span>
      </div>
    </section>

    <aside class="panel gt-orderbook-panel" aria-label="实时订单簿">
      <div class="gt-ob-head">
        <h2>订单簿</h2>
        <span class="gt-ob-source" data-trade-ob-source>${icon('activity', 13)} 实时盘口</span>
      </div>
      <div class="gt-ob-cols"><span>价格 (USDT)</span><span>数量 (${escapeHtml(base)})</span><span>累计 (${escapeHtml(base)})</span></div>
      <div class="gt-ob-side gt-ob-asks" data-trade-ob-asks></div>
      <div class="gt-ob-mid"><span>中间价</span><strong data-trade-ob-mid>—</strong><small data-trade-ob-spread>—</small></div>
      <div class="gt-ob-side gt-ob-bids" data-trade-ob-bids></div>
      <div class="gt-ob-ratio">
        <span data-trade-ob-buy-pct>50.00%</span>
        <div class="gt-ob-ratio-bar"><i data-trade-ob-ratio-bar></i></div>
        <span data-trade-ob-sell-pct>50.00%</span>
      </div>
      <div class="gt-ob-foot"><span data-trade-ob-updated>等待盘口数据</span><span>自动刷新</span></div>
    </aside>

    <aside class="panel order-ticket gate-order-ticket" aria-label="下单面板">
      <div class="ticket-head">
        <div><span class="eyebrow">ORDER TICKET</span><h2>下单</h2></div>
      </div>
      <div class="direction-tabs" role="tablist" aria-label="选择买卖方向">
        <button type="button" class="direction-tab buy is-active" data-side="buy" role="tab" aria-selected="true">买入</button>
        <button type="button" class="direction-tab sell" data-side="sell" role="tab" aria-selected="false">卖出</button>
      </div>
      <div class="order-type-tabs" role="tablist" aria-label="选择委托类型">
        <button type="button" class="is-active" data-type="market" role="tab" aria-selected="true">市价委托</button>
        <button type="button" data-type="limit" role="tab" aria-selected="false">限价委托</button>
        <button type="button" data-type="stop-limit" role="tab" aria-selected="false">条件限价</button>
      </div>

      <form id="order-form" novalidate>
        <label class="field stop-field" id="trigger-price-field" hidden>
          <span>触发价 <small>USDT</small></span>
          <div class="amount-input"><input id="trigger-price" type="text" inputmode="decimal" autocomplete="off" placeholder="最新价达到时触发"><span>USDT</span></div>
          <small class="field-hint">买单：最新价 ≥ 触发价时生效；卖单：最新价 ≤ 触发价时生效</small>
        </label>
        <label class="maker-toggle" id="post-only-field" hidden>
          <input type="checkbox" id="post-only">
          <span><strong>只做 Maker</strong><small>只会挂单，若当前价格可立即成交则拒绝下单</small></span>
        </label>
        <label class="field limit-field" id="limit-price-field" hidden>
          <span>限价 <small>USDT</small></span>
          <div class="amount-input"><input id="limit-price" type="text" inputmode="decimal" autocomplete="off" placeholder="输入限价"><span>USDT</span></div>
        </label>
        <label class="field">
          <span>数量 <small data-base-label>${escapeHtml(base)}</small></span>
          <div class="amount-input"><input id="order-qty" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"><span data-base-label>${escapeHtml(base)}</span></div>
        </label>
        <div class="percent-row">
          ${[25, 50, 75, 100].map((p) => `<button type="button" data-percent="${p}">${p}%</button>`).join('')}
        </div>
        <div class="available-row">
          <span>可用 <strong data-available>—</strong></span>
          <button type="button" class="text-button" data-percent="100">全部</button>
        </div>
        <div class="order-summary">
          <div id="est-trigger-row" hidden><span>触发价</span><span data-est-trigger>—</span></div>
          <div><span>参考价格</span><span data-est-price>—</span></div>
          <div><span>预计成交金额</span><span data-est-notional>—</span></div>
          <div><span>手续费 <small data-trade-fee-rate>${(feeBps / 100).toFixed(2)}%</small></span><span data-est-fee>—</span></div>
          <div class="summary-total"><span data-total-label>预计支付</span><span data-est-total>—</span></div>
        </div>
        <button type="submit" class="btn btn-buy btn-lg btn-block" id="order-submit">买入 ${escapeHtml(base)}</button>
        <p class="order-note">${icon('info', 14)} <span>市价单按当前公开价格成交；限价单将冻结资金或资产；条件单在最新价触及触发价后才生效。</span></p>
      </form>
      <div class="ticket-security">${icon('shield', 15)} 所有交易均由平台账户体系统一记录与结算。</div>
    </aside>
  </div>

  <section class="panel gt-lower-panel">
    <div class="gt-lower-tabs" role="tablist" aria-label="交易记录">
      <button type="button" class="is-active" data-trade-tab="open" role="tab" aria-selected="true">当前委托 <span data-open-count>${openOrders.length}</span></button>
      <button type="button" data-trade-tab="history" role="tab" aria-selected="false">历史委托 <span data-history-count>${orderHistory.length}</span></button>
      <button type="button" data-trade-tab="trades" role="tab" aria-selected="false">成交记录</button>
      <button type="button" data-trade-tab="bots" role="tab" aria-selected="false">交易机器人</button>
      <span class="gt-lower-hint">${escapeHtml(base)} / USDT · 现货账户</span>
    </div>
    <div class="gt-tab-panel" data-trade-tab-panel="open"><div data-open-orders></div></div>
    <div class="gt-tab-panel" data-trade-tab-panel="history" hidden><div data-order-history></div></div>
    <div class="gt-tab-panel" data-trade-tab-panel="trades" hidden><div data-recent-trades></div></div>
    <div class="gt-tab-panel" data-trade-tab-panel="bots" hidden>
      <div class="gt-bot-intro">
        <div>${icon('bolt', 23)}</div>
        <span><strong>策略机器人</strong><small>用规则代替盯盘：网格、马丁格尔与滚仓等策略入口已按 Gate 的布局整理。</small></span>
        <a class="btn btn-ghost btn-sm" href="#/contracts">前往合约终端 →</a>
      </div>
      <div class="gt-bot-grid">
        <a class="gt-bot-card" href="#/contracts"><span class="gt-bot-ico">${icon('grid', 20)}</span><span><strong>现货网格</strong><small>震荡行情 · 分批低买高卖</small></span><em>创建 →</em></a>
        <a class="gt-bot-card" href="#/contracts"><span class="gt-bot-ico">${icon('activity', 20)}</span><span><strong>合约马丁格尔</strong><small>多空方向 · 震荡反转获利</small></span><em>创建 →</em></a>
        <a class="gt-bot-card" href="#/contracts"><span class="gt-bot-ico">${icon('trendUp', 20)}</span><span><strong>滚仓宝</strong><small>浮盈加仓 · 复利增长</small></span><em>创建 →</em></a>
        <a class="gt-bot-card" href="#/contracts"><span class="gt-bot-ico">${icon('pie', 20)}</span><span><strong>期现套利</strong><small>现货合约对冲 · 低风险策略</small></span><em>创建 →</em></a>
      </div>
      <p class="gt-bot-note">${icon('info', 14)} 当前账号暂无运行中的机器人。策略入口与参数面板将在合约终端内继续完善。</p>
    </div>
  </section>
  </div>`;

  const el = {
    price: root.querySelector('[data-trade-price]'),
    change: root.querySelector('[data-trade-change]'),
    high: root.querySelector('[data-trade-high]'),
    low: root.querySelector('[data-trade-low]'),
    volume: root.querySelector('[data-trade-volume]'),
    chart: root.querySelector('[data-trade-chart]'),
    candleCaption: root.querySelector('[data-trade-candle-caption]'),
    candleSource: root.querySelector('[data-trade-candle-source]'),
    symbolPicker: root.querySelector('[data-trade-symbol-picker]'),
    openOrders: root.querySelector('[data-open-orders]'),
    openCount: root.querySelector('[data-open-count]'),
    orderHistory: root.querySelector('[data-order-history]'),
    historyCount: root.querySelector('[data-history-count]'),
    recentTrades: root.querySelector('[data-recent-trades]'),
    tabButtons: [...root.querySelectorAll('[data-trade-tab]')],
    tabPanels: [...root.querySelectorAll('[data-trade-tab-panel]')],
    bookAsks: root.querySelector('[data-trade-ob-asks]'),
    bookBids: root.querySelector('[data-trade-ob-bids]'),
    bookMid: root.querySelector('[data-trade-ob-mid]'),
    bookSpread: root.querySelector('[data-trade-ob-spread]'),
    bookBuyPct: root.querySelector('[data-trade-ob-buy-pct]'),
    bookSellPct: root.querySelector('[data-trade-ob-sell-pct]'),
    bookRatio: root.querySelector('[data-trade-ob-ratio-bar]'),
    bookSource: root.querySelector('[data-trade-ob-source]'),
    bookUpdated: root.querySelector('[data-trade-ob-updated]'),
    form: root.querySelector('#order-form'),
    qty: root.querySelector('#order-qty'),
    limitField: root.querySelector('#limit-price-field'),
    limitPrice: root.querySelector('#limit-price'),
    triggerField: root.querySelector('#trigger-price-field'),
    triggerPrice: root.querySelector('#trigger-price'),
    postOnlyField: root.querySelector('#post-only-field'),
    postOnly: root.querySelector('#post-only'),
    estTriggerRow: root.querySelector('#est-trigger-row'),
    estTrigger: root.querySelector('[data-est-trigger]'),
    available: root.querySelector('[data-available]'),
    estPrice: root.querySelector('[data-est-price]'),
    feeRate: root.querySelector('[data-trade-fee-rate]'),
    estNotional: root.querySelector('[data-est-notional]'),
    estFee: root.querySelector('[data-est-fee]'),
    totalLabel: root.querySelector('[data-total-label]'),
    estTotal: root.querySelector('[data-est-total]'),
    submit: root.querySelector('#order-submit'),
    sideButtons: [...root.querySelectorAll('[data-side]')],
    typeButtons: [...root.querySelectorAll('[data-type]')],
    percentButtons: [...root.querySelectorAll('[data-percent]')],
  };

  function syncVipFee(nextPortfolio) {
    const nextBps = Number(nextPortfolio?.vip?.feeBps);
    if (!Number.isFinite(nextBps)) return;
    feeBps = Math.max(0, nextBps);
    feeRate = feeBps / 10000;
    if (el.feeRate) el.feeRate.textContent = `${(feeBps / 100).toFixed(2)}%`;
  }


  function paintCandleCaption(data) {
   chartSnapshot = data;
   const count = Array.isArray(data.candles) ? data.candles.length : 0;
   const live = Boolean(data.isLive);
   el.candleCaption.innerHTML = `<span class="caption-line" style="background:${market.tone}"></span>K 线 · ${candleIntervalLabel(candleInterval)} · ${count} 根${live ? ' · 实时行情' : ' · 平台周期'}`;
   el.candleSource.innerHTML = `${icon('info', 14)} ${live ? `${escapeHtml(data.sourceLabel || 'Gate.io')} 实时 K 线` : '自建币种 K 线'}`;
 }

  function balanceOf(asset, kind = 'available') {
  return portfolio.balances.find((item) => item.asset === asset)?.[kind] || 0;
  }

  function pctText(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    const number = Number(value);
    return `${number >= 0 ? '+' : '−'}${Math.abs(number).toFixed(2)}%`;
  }

  function signedUsdtText(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    const number = Number(value);
    return `${number >= 0 ? '+' : '−'}${fmtUsdt(Math.abs(number))} USDT`;
  }

  function paintSpotPerformance() {
    const position = (portfolio.spotPositions || []).find((item) => item.symbol === symbol);
    const live = marketBySymbol(symbol) || market;
    const livePrice = Number(live?.price) || 0;
    const quantity = Number(position?.quantity) || 0;
    const marketValue = quantity * livePrice;
    const hasCost = Boolean(position?.hasCostBasis && position.costBasis != null && Number(position.costBasis) > 0);
    const costBasis = hasCost ? Number(position.costBasis) : null;
    const pnl = hasCost ? marketValue - costBasis : null;
    const returnPct = hasCost ? (pnl / costBasis) * 100 : null;
    const setPerf = (selector, text, toneValue = null) => {
      const node = root.querySelector(selector);
      if (!node) return;
      node.textContent = text;
      if (toneValue !== null) node.className = changeTone(toneValue);
    };

    setPerf('[data-trade-perf-return]', pctText(returnPct), returnPct);
    setPerf('[data-trade-perf-avg]', hasCost ? `${fmtPrice(position.averageCost)} USDT` : '—');
    setPerf('[data-trade-perf-qty]', quantity > 0 ? `${fmtQty(quantity, 6)} ${escapeHtml(base)}` : '—');
    setPerf('[data-trade-perf-value]', quantity > 0 ? `${fmtUsdt(marketValue)} USDT` : '—');
    setPerf('[data-trade-perf-pnl]', signedUsdtText(pnl), pnl);
    const totalReturn = analyticsOverview?.totalReturnPct;
    setPerf('[data-trade-perf-total]', pctText(totalReturn), totalReturn);

    const note = root.querySelector('[data-trade-perf-note]');
    if (note) {
      if (!(quantity > 0)) note.textContent = '暂无持仓，买入成交后将按移动加权成本自动计算收益率';
      else if (!hasCost) note.textContent = '已有持仓，但缺少成交成本，暂不计算收益率';
      else note.textContent = '按移动加权平均成本实时计算 · 已成交口径';
    }
  }

 function emptyActivity(iconName, title, text) {
 return `<div class="activity-empty">${icon(iconName, 24)}<strong>${title}</strong><span>${text}</span></div>`;
 }

 function paintOrders() {
 el.openCount.textContent = String(openOrders.length);
 if (!openOrders.length) {
 el.openOrders.innerHTML = emptyActivity('clock', '暂无未成交委托', '提交一笔低于现价的限价买单试试看。');
 return;
 }
  el.openOrders.innerHTML = openOrders.map((order) => `
 <div class="activity-row">
 <div class="activity-main">
 <span class="side-tag ${order.side}">${sideLabel(order.side)}</span>
  <div><strong>${escapeHtml(order.symbol)} <small>${orderTypeLabel(order.type)}${order.type === 'stop-limit' ? ` · ${order.triggeredAt ? '已触发' : '待触发'}` : ''}</small></strong><span>${order.type === 'stop-limit' ? `触发价 ${fmtPrice(order.triggerPrice)} USDT · ` : ''}委托价 ${fmtPrice(order.limitPrice)} USDT · 数量 ${fmtQty(order.quantity)} ${escapeHtml(order.symbol.split('/')[0])}</span></div>
 </div>
 <div class="activity-side">
 <small>${fmtTime(order.createdAt, { withDate: false })}</small>
 <button type="button" class="btn btn-ghost btn-sm" data-cancel-order="${order.id}">撤单</button>
 </div>
  </div>`).join('');
  }

  function paintHistory() {
    el.historyCount.textContent = String(orderHistory.length);
    if (!orderHistory.length) {
      el.orderHistory.innerHTML = emptyActivity('clock', '还没有历史委托', '已成交或已撤销的委托会显示在这里。');
      return;
    }
    const statusText = { filled: '已成交', cancelled: '已撤销' };
    el.orderHistory.innerHTML = orderHistory.slice(0, 24).map((order) => `
      <div class="activity-row gt-history-row">
        <div class="activity-main">
          <span class="side-tag ${order.side}">${sideLabel(order.side)}</span>
          <div><strong>${escapeHtml(order.symbol)} <small>${orderTypeLabel(order.type)} · ${statusText[order.status] || escapeHtml(order.status)}</small></strong>
            <span>${order.type === 'stop-limit' ? `触发价 ${fmtPrice(order.triggerPrice)} USDT · ` : ''}委托价 ${fmtPrice(order.limitPrice || order.averagePrice || 0)} USDT · 数量 ${fmtQty(order.quantity)} ${escapeHtml(order.symbol.split('/')[0])}${order.averagePrice ? ` · 成交均价 ${fmtPrice(order.averagePrice)}` : ''}</span></div>
        </div>
        <div class="activity-side"><small>${fmtTime(order.updatedAt || order.createdAt, { withDate: false })}</small></div>
      </div>`).join('');
  }

  function paintOrderBook() {
    const book = orderBook;
    if (!book || (!Array.isArray(book.asks) || !book.asks.length) || (!Array.isArray(book.bids) || !book.bids.length)) {
      el.bookAsks.innerHTML = '';
      el.bookBids.innerHTML = '';
      el.bookMid.textContent = '—';
      el.bookSpread.textContent = '等待实时盘口';
      el.bookBuyPct.textContent = '50.00%';
      el.bookSellPct.textContent = '50.00%';
      el.bookRatio.style.width = '50%';
      el.bookUpdated.textContent = '盘口暂未就绪';
      return;
    }
    const askAsc = book.asks.slice().sort((a, b) => Number(a.price) - Number(b.price)).slice(0, 10);
    const bidDesc = book.bids.slice().sort((a, b) => Number(b.price) - Number(a.price)).slice(0, 10);
    const maxLevel = Math.max(...askAsc.map((row) => Number(row.amount) || 0), ...bidDesc.map((row) => Number(row.amount) || 0), 1e-10);
    let askCum = 0;
    const asks = askAsc.map((level) => {
      askCum += Number(level.amount) || 0;
      return { ...level, cumulative: askCum };
    }).reverse();
    let bidCum = 0;
    const bids = bidDesc.map((level) => {
      bidCum += Number(level.amount) || 0;
      return { ...level, cumulative: bidCum };
    });
    const row = (level, tone) => `<div class="gt-ob-row ${tone}" data-ob-price="${escapeHtml(String(level.price))}" title="点击填入限价" style="--depth:${(Math.min(100, (Number(level.amount) || 0) / maxLevel * 100)).toFixed(1)}%">
      <span class="gt-ob-px">${fmtPrice(level.price)}</span><span>${fmtQty(level.amount, 4)}</span><span>${fmtQty(level.cumulative, 4)}</span></div>`;
    el.bookAsks.innerHTML = asks.map((level) => row(level, 'ask')).join('');
    el.bookBids.innerHTML = bids.map((level) => row(level, 'bid')).join('');
    const bestAsk = askAsc[0]?.price || 0;
    const bestBid = bidDesc[0]?.price || 0;
    const mid = bestAsk && bestBid ? (Number(bestAsk) + Number(bestBid)) / 2 : market.price;
    const spread = bestAsk && bestBid ? (Number(bestAsk) - Number(bestBid)) : 0;
    const spreadPct = mid > 0 ? spread / mid * 100 : 0;
    const askTotal = askCum;
    const bidTotal = bidCum;
    const buyPct = askTotal + bidTotal > 0 ? bidTotal / (askTotal + bidTotal) * 100 : 50;
    el.bookMid.textContent = fmtPrice(mid);
    el.bookSpread.textContent = `点差 ${fmtPrice(spread)} · ${spreadPct.toFixed(3)}%`;
    el.bookBuyPct.textContent = `${buyPct.toFixed(2)}%`;
    el.bookSellPct.textContent = `${(100 - buyPct).toFixed(2)}%`;
    el.bookRatio.style.width = `${buyPct.toFixed(1)}%`;
    el.bookSource.innerHTML = `${icon('activity', 13)} ${book.source === 'gate' ? 'Gate.io 实时盘口' : '平台实时盘口'}`;
    el.bookUpdated.textContent = book.updatedAt ? `${fmtTime(book.updatedAt, { withDate: false })} 更新` : '实时更新';
  }

  function paintTrades() {
 if (!recentTrades.length) {
 el.recentTrades.innerHTML = emptyActivity('trade', '还没有成交', '完成第一笔买入后，成交记录会出现在这里。');
 return;
 }
 el.recentTrades.innerHTML = recentTrades.slice(0, 8).map((trade) => `
 <div class="activity-row trade-row">
 <div class="activity-main">
 <span class="side-tag ${trade.side}">${sideLabel(trade.side)}</span>
 <div><strong>${fmtQty(trade.quantity)} ${escapeHtml(trade.symbol.split('/')[0])} <small>@ ${fmtPrice(trade.price)}</small></strong><span>成交额 ${fmtUsdt(trade.quoteAmount)} USDT · 手续费 ${fmtUsdt(trade.fee, 4)}</span></div>
 </div>
 <div class="activity-side"><small>${fmtTime(trade.createdAt, { withDate: false })}</small></div>
 </div>`).join('');
 }

 function currentPrice() {
 return marketBySymbol(symbol)?.price || market.price;
 }

  function orderPrice() {
  if (type === 'limit' || type === 'stop-limit') {
  const value = Number(el.limitPrice.value);
 return Number.isFinite(value) && value > 0 ? value : 0;
 }
 return currentPrice();
 }

 function updateEstimate() {
 const live = marketBySymbol(symbol) || market;
 const price = orderPrice();
 const quantity = Number(el.qty.value);
 const valid = Number.isFinite(quantity) && quantity > 0 && price > 0;
 const notional = valid ? quantity * price : 0;
 const fee = notional * feeRate;
 const total = side === 'buy' ? notional + fee : Math.max(0, notional - fee);

 el.available.textContent = side === 'buy'
 ? `${fmtUsdt(balanceOf('USDT'))} USDT`
 : `${fmtQty(balanceOf(base))} ${base}`;
  el.estPrice.textContent = price > 0 ? `${fmtPrice(price)} USDT` : '—';
  const triggerValue = Number(el.triggerPrice.value);
  if (el.estTrigger) {
    el.estTrigger.textContent = type === 'stop-limit' && Number.isFinite(triggerValue) && triggerValue > 0
      ? `${fmtPrice(triggerValue)} USDT` : '—';
  }
 el.estNotional.textContent = valid ? `${fmtUsdt(notional)} USDT` : '—';
 el.estFee.textContent = valid ? `${fmtUsdt(fee, 4)} USDT` : '—';
 el.totalLabel.textContent = side === 'buy' ? '预计支付' : '预计到账';
 el.estTotal.textContent = valid ? `${fmtUsdt(total)} USDT` : '—';
 el.submit.textContent = `${submitting ? '正在提交…' : `${sideLabel(side)}`} ${base}`;
 el.submit.className = `btn btn-lg btn-block ${side === 'buy' ? 'btn-buy' : 'btn-sell'}`;
 el.submit.disabled = submitting;

  // Keep limit input anchored to a sensible current price when first opened.
  if ((type === 'limit' || type === 'stop-limit') && !el.limitPrice.value) {
  el.limitPrice.value = String(live.price);
  }
  if (type === 'stop-limit' && !el.triggerPrice.value) {
    const suggested = side === 'buy' ? live.price * 1.01 : live.price * 0.99;
    el.triggerPrice.value = Number(suggested.toFixed(8)).toString();
  }
 }

 const chart = mountProChart(el.chart, {
   candles: initialCandles,
   interval: candleInterval,
   symbol,
   label: `${symbol} K 线图`,
   height: window.innerWidth < 640 ? 312 : 430,
   onIntervalChange: async (minutes) => {
     const data = await api(`/markets/${encoded}/history?points=120&interval=${minutes}&fresh=1`);
     if (!ctx.isActive()) throw new Error('页面已切换');
     const candles = Array.isArray(data.candles) ? data.candles : [];
     candleInterval = Number(data.interval) || minutes;
     paintCandleCaption(data);
     return { candles, interval: candleInterval };
   },
   onError: (error) => toast(error?.message || 'K 线数据加载失败', 'error'),
 });
 ctx.cleanup(() => chart.destroy());
 paintCandleCaption(historyData);
 chart.setOverlays(tradeChartOverlays());

  // Gate's public ticker stream drives the live candle. Every update merges
  // into the shared quote state and reaches the chart through the subscriber
  // below; the server CSV/rest poll stays as a fallback and for custom coins.
  const gateFeed = market.realtimePair
    ? openGateTicker(market.realtimePair, {
      onStatus: (status) => {
        const page = root.querySelector('.gate-trade-page');
        if (page) page.dataset.gateStream = status;
      },
      onTick: (tick) => {
        if (!ctx.isActive()) return;
        const price = Number(tick.last);
        if (!Number.isFinite(price) || price <= 0) return;
        const quote = { symbol, price };
        const change = Number(tick.change_percentage);
        const high = Number(tick.high_24h);
        const low = Number(tick.low_24h);
        const volume = Number(tick.quote_volume);
        if (Number.isFinite(change)) quote.change24hPct = change;
        if (Number.isFinite(high) && high > 0) quote.high24 = high;
        if (Number.isFinite(low) && low > 0) quote.low24 = low;
        if (Number.isFinite(volume) && volume > 0) quote.volume24 = volume;
        const live = marketBySymbol(symbol);
        if (live && Number.isFinite(Number(live.circulatingSupply))) {
          quote.marketCap = price * Number(live.circulatingSupply);
        }
        updateQuotes([quote]);
      },
    })
    : null;
  if (gateFeed) ctx.cleanup(() => gateFeed.close());

 function changeSide(nextSide) {
 side = nextSide;
 for (const button of el.sideButtons) {
 const active = button.dataset.side === side;
 button.classList.toggle('is-active', active);
 button.setAttribute('aria-selected', String(active));
 }
 updateEstimate();
 }

 function changeType(nextType) {
 type = nextType;
 for (const button of el.typeButtons) {
 const active = button.dataset.type === type;
 button.classList.toggle('is-active', active);
 button.setAttribute('aria-selected', String(active));
 }
 el.limitField.hidden = type !== 'limit';
  el.limitPrice.closest('.field').hidden = type === 'market';
  el.triggerField.hidden = type !== 'stop-limit';
  el.postOnlyField.hidden = type !== 'limit';
  el.estTriggerRow.hidden = type !== 'stop-limit';
  if (type !== 'limit') el.postOnly.checked = false;
  if ((type === 'limit' || type === 'stop-limit') && !el.limitPrice.value) {
  el.limitPrice.value = String((marketBySymbol(symbol) || market).price);
  }
 updateEstimate();
 }

 function changeTab(nextTab, focus = false) {
   for (const button of el.tabButtons) {
     const active = button.dataset.tradeTab === nextTab;
     button.classList.toggle('is-active', active);
     button.setAttribute('aria-selected', String(active));
   }
   for (const panel of el.tabPanels) {
     panel.hidden = panel.dataset.tradeTabPanel !== nextTab;
   }
   if (focus) root.querySelector(`[data-trade-tab="${nextTab}"]`)?.focus();
 }

 function applyPercent(percent) {
 const livePrice = orderPrice() || currentPrice();
 let quantity = 0;
 if (side === 'buy') {
 const budget = balanceOf('USDT') * (percent / 100);
 quantity = budget / (livePrice * (1 + feeRate));
 } else {
 quantity = balanceOf(base) * (percent / 100);
 }
 if (Number.isFinite(quantity) && quantity > 0) {
 quantity = Math.floor(quantity * 1e8) / 1e8;
 el.qty.value = Number(quantity.toFixed(8)).toString();
 } else {
 el.qty.value = '';
 toast(side === 'buy' ? '可用 USDT 不足以按该比例下单' : `暂无可用的 ${base}`, 'info');
 }
 updateEstimate();
 }

 async function refreshAfterChange() {
 try {
 const [orders, trades, nextPortfolio, nextBook, nextAnalytics] = await Promise.all([
 api(`/orders?symbol=${encoded}&limit=50`),
 api(`/trades?symbol=${encoded}&limit=12`),
 api('/portfolio'),
 api(`/markets/${encoded}/orderbook?limit=16`).catch(() => null),
 api('/analytics/overview').catch(() => null),
 ]);
 if (!ctx.isActive()) return;
 allOrders = Array.isArray(orders) ? orders : [];
 openOrders = allOrders.filter((row) => row.status === 'open');
 orderHistory = allOrders.filter((row) => row.status !== 'open');
  recentTrades = trades;
  portfolio = nextPortfolio;
  syncVipFee(portfolio);
  analyticsOverview = nextAnalytics;
 if (nextBook) orderBook = nextBook;
 paintOrders();
 paintHistory();
 paintTrades();
  paintOrderBook();
  paintSpotPerformance();
  chart.setOverlays(tradeChartOverlays());
  updateEstimate();
 } catch {
 // A later poll or user action will retry; no need to interrupt the form.
 }
 }

 for (const button of el.sideButtons) {
 button.addEventListener('click', () => changeSide(button.dataset.side));
 }
 for (const button of el.typeButtons) {
 button.addEventListener('click', () => changeType(button.dataset.type));
 }
 for (const button of el.percentButtons) {
 button.addEventListener('click', () => applyPercent(Number(button.dataset.percent)));
 }
 for (const button of el.tabButtons) {
   button.addEventListener('click', () => changeTab(button.dataset.tradeTab));
 }
 el.tabButtons.forEach((button, index) => button.addEventListener('keydown', (event) => {
   if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
   event.preventDefault();
   const step = event.key === 'ArrowRight' ? 1 : -1;
   const next = el.tabButtons[(index + step + el.tabButtons.length) % el.tabButtons.length];
   changeTab(next.dataset.tradeTab, true);
 }));
 el.symbolPicker.addEventListener('change', () => {
   window.location.hash = `#/trade?symbol=${encodeURIComponent(el.symbolPicker.value)}`;
 });
 root.querySelectorAll('[data-trade-quick-symbol]').forEach((button) => {
   button.addEventListener('click', () => {
     const nextSymbol = button.dataset.tradeQuickSymbol;
     if (nextSymbol && nextSymbol !== symbol) window.location.hash = `#/trade?symbol=${encodeURIComponent(nextSymbol)}`;
   });
 });
  el.qty.addEventListener('input', updateEstimate);
  el.limitPrice.addEventListener('input', updateEstimate);
  el.triggerPrice.addEventListener('input', updateEstimate);
  for (const ladder of [el.bookAsks, el.bookBids]) {
    ladder.addEventListener('click', (event) => {
      const row = event.target.closest('[data-ob-price]');
      if (!row) return;
      const picked = Number(row.dataset.obPrice);
      if (!Number.isFinite(picked) || picked <= 0) return;
      if (type === 'market') changeType('limit');
      el.limitPrice.value = String(picked);
      updateEstimate();
      el.limitPrice.focus({ preventScroll: true });
    });
  }

 el.openOrders.addEventListener('click', async (event) => {
 const button = event.target.closest('[data-cancel-order]');
 if (!button) return;
 const id = button.dataset.cancelOrder;
 button.disabled = true;
 try {
 await api(`/orders/${id}/cancel`, { method: 'POST', body: {} });
 toast('委托已撤销，冻结资金已返还至可用余额', 'success');
 await refreshAfterChange();
 } catch (error) {
 toast(error.message, 'error');
 button.disabled = false;
 }
 });

 el.form.addEventListener('submit', async (event) => {
 event.preventDefault();
 if (submitting) return;
 const quantity = el.qty.value.trim();
 if (!quantity) {
 toast('请先填写下单数量', 'error');
 el.qty.focus();
 return;
 }
 const body = { symbol, side, type, quantity };
 if (type === 'limit' || type === 'stop-limit') {
 if (!el.limitPrice.value.trim()) {
 toast('请填写限价', 'error');
 el.limitPrice.focus();
 return;
 }
 body.limitPrice = el.limitPrice.value.trim();
 }
 if (type === 'stop-limit') {
  const triggerValue = Number(el.triggerPrice.value);
  if (!Number.isFinite(triggerValue) || triggerValue <= 0) {
    toast('请填写大于 0 的触发价', 'error');
    el.triggerPrice.focus();
    return;
  }
  body.triggerPrice = el.triggerPrice.value.trim();
 }
 if (type === 'limit' && el.postOnly.checked) body.postOnly = true;
 submitting = true;
 updateEstimate();
 try {
 const order = await api('/orders', { method: 'POST', body });
 if (order.status === 'filled') {
 toast(`${sideLabel(order.side)}已成交：${fmtQty(order.quantity)} ${base} @ ${fmtPrice(order.averagePrice)} USDT`, 'success');
 } else {
  toast(order.type === 'stop-limit'
    ? '条件限价委托已提交，最新价达到触发价后将按限价委托排队'
    : '限价委托已提交，将等待公开价格触发', 'info');
 }
 el.qty.value = '';
 submitting = false;
 await refreshAfterChange();
 } catch (error) {
 toast(error.message, 'error');
 submitting = false;
 updateEstimate();
 }
 });

 paintOrders();
 paintHistory();
 paintOrderBook();
 paintTrades();
 paintSpotPerformance();
 updateEstimate();

 ctx.cleanup(subscribe((event) => {
 if (event.type !== 'prices') return;
 const live = marketBySymbol(symbol);
 if (!live) return;
 market = live;
 el.price.textContent = `$${fmtPrice(live.price)}`;
 el.change.textContent = fmtPct(live.change24hPct);
 el.change.className = `quote-change ${changeTone(live.change24hPct)}`;
 el.high.textContent = `$${fmtPrice(live.high24)}`;
 el.low.textContent = `$${fmtPrice(live.low24)}`;
 el.volume.textContent = fmtCompactUsd(live.volume24);
    if (live.price !== lastCurvePrice) {
      lastCurvePrice = live.price;
      chart.pushPrice(live.price);
    }
 for (const item of state.markets) {
 const priceEl = root.querySelector(`[data-strip-price="${item.symbol}"]`);
 if (priceEl) priceEl.textContent = fmtPrice(item.price);
 }
 paintSpotPerformance();
 updateEstimate();
 }));

 // Open limit orders may be filled by the simulator between user actions.
 let polling = false;
 const poll = window.setInterval(async () => {
 if (polling || document.hidden || submitting) return;
 polling = true;
 try {
 const [orders, trades] = await Promise.all([
 api(`/orders?symbol=${encoded}&limit=50`),
 api(`/trades?symbol=${encoded}&limit=12`),
 ]);
 if (!ctx.isActive()) return;
 const nextOpen = orders.filter((row) => row.status === 'open');
 const ordersChanged = nextOpen.length !== openOrders.length || nextOpen[0]?.id !== openOrders[0]?.id;
 const historyChanged = orders.filter((row) => row.status !== 'open').length !== orderHistory.length;
 if (ordersChanged) {
 if (nextOpen.length < openOrders.length) toast('有限价委托已成交，余额与成交记录已更新', 'success');
 openOrders = nextOpen;
 paintOrders();
 }
 if (ordersChanged || historyChanged) {
   allOrders = orders;
   orderHistory = orders.filter((row) => row.status !== 'open');
   paintHistory();
 }
 const tradesChanged = trades[0]?.id !== recentTrades[0]?.id;
 if (tradesChanged) {
 recentTrades = trades;
 paintTrades();
 }
  if (ordersChanged || tradesChanged) {
   portfolio = await api('/portfolio');
   syncVipFee(portfolio);
   analyticsOverview = await api('/analytics/overview').catch(() => null);
  if (!ctx.isActive()) return;
  paintSpotPerformance();
  chart.setOverlays(tradeChartOverlays());
  updateEstimate();
 }
 } catch {
 // Polling is best-effort; reconnect logic lives in main.js.
 } finally {
 polling = false;
 }
 }, 6000);
 ctx.cleanup(() => window.clearInterval(poll));

 let refreshingBook = false;
 const orderbookPoll = window.setInterval(async () => {
   if (refreshingBook || document.hidden || submitting) return;
   refreshingBook = true;
   try {
     const next = await api(`/markets/${encoded}/orderbook?limit=16`);
     if (!ctx.isActive()) return;
     orderBook = next;
     paintOrderBook();
   } catch {
     // Keep the last valid ladder until the market feed recovers.
   } finally {
     refreshingBook = false;
   }
 }, 3000);
 ctx.cleanup(() => window.clearInterval(orderbookPoll));

 let refreshingCandles = false;
 const candlePoll = window.setInterval(async () => {
   if (refreshingCandles || document.hidden || submitting) return;
   refreshingCandles = true;
   try {
     const data = await api(`/markets/${encoded}/history?points=120&interval=${candleInterval}&fresh=1`);
     if (!ctx.isActive()) return;
     chart.setCandles(Array.isArray(data.candles) ? data.candles : [], { interval: candleInterval, reset: false });
     paintCandleCaption(data);
   } catch {
     // Next refresh will retry and the last valid candle sequence stays visible.
   } finally {
     refreshingCandles = false;
   }
 }, 5000);
 ctx.cleanup(() => window.clearInterval(candlePoll));
}
