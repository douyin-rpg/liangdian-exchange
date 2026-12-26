import { api } from '../api.js';
import { icon } from '../icons.js';
import { coinMark } from '../charts.js';
import {
  changeTone, escapeHtml, fmtPct, fmtPrice, fmtQty, fmtTime, fmtUsdt,
} from '../format.js';
import { confirmDialog, closeModal, openModal, toast } from '../ui.js';
import { state } from '../state.js';

const STRATEGY_ICONS = {
  spot_grid: 'grid',
  futures_grid: 'contracts',
  futures_martingale: 'activity',
  trend_following: 'trendUp',
  cash_carry: 'swap',
};
const CATEGORY_LABEL = { spot: '现货策略', futures: '合约策略', arbitrage: '套利策略' };
const DIRECTION_LABEL = { long: '做多', short: '做空', both: '双向' };
const PARAM_LABEL = {
  lowerPrice: '区间下限', upperPrice: '区间上限', gridCount: '网格数量', leverage: '杠杆倍数',
  direction: '交易方向', addStepPct: '加仓阈值', takeProfitPct: '止盈比例', maxAdds: '最大加仓次数',
  breakoutPct: '突破阈值', stopLossPct: '止损比例', trailingStopPct: '移动保护', aprPct: '参考年化',
};

function toneClass(value) {
  return `is-${changeTone(value)}`;
}

function signedUsdt(value) {
  const number = Number(value) || 0;
  return `${number > 0 ? '+' : number < 0 ? '−' : ''}${fmtUsdt(Math.abs(number))}`;
}

function signedPct(value) {
  const number = Number(value) || 0;
  return `${number > 0 ? '+' : number < 0 ? '−' : ''}${Math.abs(number).toFixed(2)}%`;
}

function marketFor(symbol) {
  return (state.markets || []).find((market) => market.symbol === symbol) || null;
}

function directionText(value) {
  return DIRECTION_LABEL[value] || value || '—';
}

function fieldHtml(field) {
  const attrs = [
    `name="${escapeHtml(field.name)}"`,
    `type="${escapeHtml(field.type || 'text')}"`,
    `value="${escapeHtml(field.value ?? '')}"`,
    field.placeholder ? `placeholder="${escapeHtml(field.placeholder)}"` : '',
    field.min !== undefined ? `min="${escapeHtml(field.min)}"` : '',
    field.max !== undefined ? `max="${escapeHtml(field.max)}"` : '',
    field.step !== undefined ? `step="${escapeHtml(field.step)}"` : '',
    'inputmode="decimal"',
    'autocomplete="off"',
  ].filter(Boolean).join(' ');
  return `<label class="bot-field">
    <span>${escapeHtml(field.label)}</span>
    <input ${attrs}>
    ${field.hint ? `<small>${escapeHtml(field.hint)}</small>` : ''}
  </label>`;
}

function strategyFields(strategy, market) {
  const price = Number(market?.price) || 0;
  const lower = price > 0 ? (price * 0.9).toFixed(2) : '';
  const upper = price > 0 ? (price * 1.1).toFixed(2) : '';
  if (strategy.id === 'spot_grid' || strategy.id === 'futures_grid') {
    return [
      { name: 'lowerPrice', label: '区间下限 (USDT)', value: lower, step: 'any' },
      { name: 'upperPrice', label: '区间上限 (USDT)', value: upper, step: 'any' },
      { name: 'gridCount', label: '网格数量', value: '10', type: 'number', min: 2, max: 50, step: 1 },
      ...(strategy.id === 'futures_grid'
        ? [{ name: 'leverage', label: '杠杆倍数', value: '3', type: 'number', min: 1, max: 20, step: 1 }]
        : []),
    ];
  }
  if (strategy.id === 'futures_martingale') {
    return [
      { name: 'leverage', label: '杠杆倍数', value: '3', type: 'number', min: 1, max: 20, step: 1 },
      { name: 'direction', label: '交易方向', type: 'select', value: 'long', options: ['long', 'short'] },
      { name: 'addStepPct', label: '加仓阈值 (%)', value: '2', type: 'number', min: 0.2, max: 20, step: 0.1 },
      { name: 'takeProfitPct', label: '止盈比例 (%)', value: '3', type: 'number', min: 0.2, max: 100, step: 0.1 },
      { name: 'maxAdds', label: '最大加仓次数', value: '3', type: 'number', min: 0, max: 6, step: 1 },
    ];
  }
  if (strategy.id === 'trend_following') {
    return [
      { name: 'leverage', label: '杠杆倍数', value: '3', type: 'number', min: 1, max: 20, step: 1 },
      { name: 'direction', label: '交易方向', type: 'select', value: 'both', options: ['both', 'long', 'short'] },
      { name: 'breakoutPct', label: '突破阈值 (%)', value: '1.5', type: 'number', min: 0.1, max: 30, step: 0.1 },
      { name: 'takeProfitPct', label: '止盈比例 (%)', value: '4', type: 'number', min: 0.1, max: 100, step: 0.1 },
      { name: 'stopLossPct', label: '止损比例 (%)', value: '2', type: 'number', min: 0.1, max: 50, step: 0.1 },
      { name: 'trailingStopPct', label: '移动保护 (%)', value: '1.2', type: 'number', min: 0.1, max: 50, step: 0.1 },
    ];
  }
  return [{ name: 'aprPct', label: '参考年化收益率 (%)', value: '8', type: 'number', min: 0.1, max: 80, step: 0.1 }];
}

function fieldControl(field) {
  if (field.type === 'select') {
    return `<label class="bot-field">
      <span>${escapeHtml(field.label)}</span>
      <select name="${escapeHtml(field.name)}">${field.options.map((value) =>
        `<option value="${escapeHtml(value)}"${value === field.value ? ' selected' : ''}>${escapeHtml(directionText(value))}</option>`).join('')}</select>
    </label>`;
  }
  return fieldHtml(field);
}

function strategyCard(strategy) {
  return `<article class="bot-strategy-card" data-bot-strategy-card="${escapeHtml(strategy.id)}">
    <div class="bsc-top">
      <span class="bsc-icon">${icon(STRATEGY_ICONS[strategy.id] || 'robot', 24)}</span>
      <span class="bot-risk risk-${strategy.risk === '高风险' ? 'high' : strategy.risk === '中风险' ? 'mid' : 'low'}">${escapeHtml(strategy.risk)}</span>
    </div>
    <span class="bsc-cat">${escapeHtml(CATEGORY_LABEL[strategy.category] || '策略')}</span>
    <h2>${escapeHtml(strategy.name)}</h2>
    <p class="bsc-tagline">${escapeHtml(strategy.tagline)}</p>
    <p class="bsc-desc">${escapeHtml(strategy.description)}</p>
    <ul class="bsc-list">${(strategy.highlights || []).map((item) => `<li>${icon('check', 14)}<span>${escapeHtml(item)}</span></li>`).join('')}</ul>
    <div class="bsc-bottom">
      <span class="bsc-min"><small>最低投入</small><strong>${fmtUsdt(strategy.minAmount, 0)} <i>USDT</i></strong></span>
      <button type="button" class="btn btn-primary bsc-create" data-bot-create="${escapeHtml(strategy.id)}">创建机器人</button>
    </div>
  </article>`;
}

function stateLine(bot) {
  const cfg = bot.config || {};
  if (bot.strategy === 'spot_grid' || bot.strategy === 'futures_grid') {
    return `${fmtPrice(cfg.lowerPrice)} – ${fmtPrice(cfg.upperPrice)} · ${cfg.gridCount} 格${cfg.leverage > 1 ? ` · ${cfg.leverage}×` : ''}`;
  }
  if (bot.strategy === 'futures_martingale') {
    return `${directionText(cfg.direction)} · ${cfg.leverage}× · 加仓 ${cfg.addStepPct}% · 止盈 ${cfg.takeProfitPct}%`;
  }
  if (bot.strategy === 'trend_following') {
    return `${directionText(cfg.direction)} · ${cfg.leverage}× · 突破 ${cfg.breakoutPct}% · 止盈 ${cfg.takeProfitPct}%`;
  }
  return `参考年化 ${cfg.aprPct}% · 按运行时间累计`;
}

function botCard(bot, strategyName) {
  const base = bot.symbol.split('/')[0];
  const market = marketFor(bot.symbol);
  const running = bot.status === 'running';
  const pnl = Number(bot.pnl) || 0;
  return `<article class="bot-mine-card ${running ? 'is-running' : 'is-stopped'}" data-bot-mine-card="${bot.id}">
    <div class="bmc-head">
      <div class="bmc-title">
        ${coinMark(base, market?.tone, 'md')}
        <span><small>${escapeHtml(strategyName)}</small><strong>${escapeHtml(bot.name)}</strong></span>
      </div>
      <span class="bot-status ${running ? 'is-running' : 'is-stopped'}">${running ? '运行中' : '已停止'}</span>
    </div>
    <p class="bmc-config">${escapeHtml(bot.symbol)} · ${escapeHtml(stateLine(bot))}</p>
    <div class="bmc-metrics">
      <div><small>投入本金</small><strong data-bot-principal>${fmtUsdt(bot.principal)} USDT</strong></div>
      <div><small>当前估值</small><strong data-bot-value>${fmtUsdt(bot.value)} USDT</strong></div>
      <div><small>累计盈亏</small><strong class="${toneClass(pnl)}" data-bot-pnl>${signedUsdt(pnl)} USDT <em>${signedPct(bot.pnlPct)}</em></strong></div>
      <div><small>成交笔数</small><strong>${Number(bot.tradesCount) || 0} 笔</strong></div>
    </div>
    <div class="bmc-actions">
      <span class="bmc-time">创建于 ${fmtTime(bot.createdAt, { withDate: true, withSeconds: false })}</span>
      <span class="bmc-action-buttons">
        <button type="button" class="btn btn-ghost btn-sm" data-bot-detail="${bot.id}">查看详情</button>
        ${running ? `<button type="button" class="btn btn-soft-danger btn-sm" data-bot-stop="${bot.id}">停止机器人</button>` : ''}
      </span>
    </div>
  </article>`;
}

function summaryMarkup(overview) {
  const s = overview.summary || {};
  return `<div class="bots-summary-grid">
    <article class="bots-summary-card">
      <span class="bots-summary-icon">${icon('robot', 19)}</span>
      <small>运行中机器人</small>
      <strong data-bots-summary-running>${Number(s.running) || 0} <i>台</i></strong>
      <p>平台合计 ${Number(s.total) || 0} 台 · 模拟策略实时运行</p>
    </article>
    <article class="bots-summary-card">
      <span class="bots-summary-icon">${icon('lock', 19)}</span>
      <small>策略占用资金</small>
      <strong>${fmtUsdt(s.invested)} <i>USDT</i></strong>
      <p>从可用余额冻结，停止后自动释放</p>
    </article>
    <article class="bots-summary-card">
      <span class="bots-summary-icon">${icon('portfolio', 19)}</span>
      <small>机器人当前估值</small>
      <strong>${fmtUsdt(s.value)} <i>USDT</i></strong>
      <p>包含浮动盈亏与已实现盈亏</p>
    </article>
    <article class="bots-summary-card bots-summary-pnl">
      <span class="bots-summary-icon">${icon('activity', 19)}</span>
      <small>策略累计盈亏</small>
      <strong class="${toneClass(s.pnl)}" data-bots-summary-pnl>${signedUsdt(s.pnl)} <i>USDT</i></strong>
      <p>${signedPct(s.pnlPct)} · 已成交 ${Number(s.trades) || 0} 笔</p>
    </article>
  </div>`;
}

function detailMarkup(detail) {
  const bot = detail.bot;
  const trades = detail.trades || [];
  const config = Object.entries(bot.config || {})
    .map(([key, value]) => `<span><small>${escapeHtml(PARAM_LABEL[key] || key)}</small><strong>${escapeHtml(key === 'direction' ? directionText(value) : String(value))}</strong></span>`)
    .join('');
  const rows = trades.length
    ? trades.map((trade) => `<div class="bot-trade-row">
        <span class="bot-trade-side side-${trade.side}">${trade.side === 'buy' ? '买入' : '卖出'}</span>
        <span><strong>${fmtPrice(trade.price)}</strong><small>${fmtTime(trade.createdAt)}</small></span>
        <span><strong>${fmtQty(trade.quantity)}</strong><small>数量</small></span>
        <span><strong class="${toneClass(trade.pnl)}">${signedUsdt(trade.pnl)}</strong><small>已实现盈亏</small></span>
        <span class="bot-trade-reason">${escapeHtml(trade.reason)}</span>
      </div>`).join('')
    : `<div class="bots-empty bots-empty-small">${icon('clock', 24)}<strong>还没有成交记录</strong><span>策略需要等待价格触发网格、突破或加仓条件，成交后会自动显示在这里。</span></div>`;
  return `<div class="bot-detail">
    <div class="bot-detail-head">
      <div><span class="bot-detail-kicker">${escapeHtml(bot.symbol)} · ${escapeHtml(stateLine(bot))}</span><h3>${escapeHtml(bot.name)}</h3></div>
      <span class="bot-status ${bot.status === 'running' ? 'is-running' : 'is-stopped'}">${bot.status === 'running' ? '运行中' : '已停止'}</span>
    </div>
    <div class="bot-detail-metrics">
      <div><small>投入本金</small><strong>${fmtUsdt(bot.principal)} USDT</strong></div>
      <div><small>当前估值</small><strong>${fmtUsdt(bot.value)} USDT</strong></div>
      <div><small>累计盈亏</small><strong class="${toneClass(bot.pnl)}">${signedUsdt(bot.pnl)} USDT</strong></div>
      <div><small>累计收益率</small><strong class="${toneClass(bot.pnlPct)}">${signedPct(bot.pnlPct)}</strong></div>
    </div>
    <div class="bot-detail-config">${config}</div>
    <div class="bot-detail-trades-head"><h3>策略成交记录</h3><span>最近 ${Math.min(trades.length, 200)} 笔 · 每次最多展示 200 条</span></div>
    <div class="bot-trade-list">${rows}</div>
    ${bot.status === 'running' ? `<div class="bot-detail-footer"><button type="button" class="btn btn-soft-danger" data-bot-stop="${bot.id}">停止机器人并释放资金</button><span>停止后会把当前估值退回可用 USDT，之后不再自动交易。</span></div>` : ''}
  </div>`;
}

export async function render(root, ctx) {
  root.innerHTML = `<div class="bots-page">
    <header class="bots-heading">
      <div><span class="eyebrow">STRATEGY BOTS · 交易机器人</span><h1>交易机器人</h1><p>挑选策略、设置参数并由引擎自动执行模拟交易。资金从可用 USDT 冻结，随时可以查看明细或停止释放。</p></div>
      <div class="bots-heading-actions"><a class="btn btn-ghost" href="#/markets">${icon('markets', 16)} 查看行情</a><button type="button" class="btn btn-primary" data-bots-refresh>${icon('refresh', 16)} 刷新</button></div>
    </header>
    <div data-bots-body><div class="bots-loading">${icon('robot', 28)}<strong>正在加载策略市场…</strong></div></div>
  </div>`;

  let overview = null;
  let tab = ctx.query?.tab === 'my' ? 'my' : 'market';
  let destroyed = false;
  let createModalOpen = false;
  const body = root.querySelector('[data-bots-body]');

  function renderBody() {
    if (!overview || destroyed) return;
    const nameById = new Map(overview.strategies.map((item) => [item.id, item.name]));
    const myBots = overview.bots || [];
    const content = tab === 'my'
      ? (myBots.length
          ? `<div class="bot-mine-grid">${myBots.map((bot) => botCard(bot, nameById.get(bot.strategy) || bot.strategy)).join('')}</div>`
          : `<div class="bots-empty">${icon('robot', 35)}<strong>还没有运行中的机器人</strong><span>从策略市场挑选一个策略，设置投入金额和参数后开始你的第一台模拟交易机器人。</span><button type="button" class="btn btn-primary" data-bot-tab="market">去策略市场</button></div>`)
      : `<div class="bot-market-grid">${overview.strategies.map(strategyCard).join('')}</div>`;
    body.innerHTML = `${summaryMarkup(overview)}
      <div class="bots-tabs-row">
        <div class="bots-tabs" role="tablist" aria-label="交易机器人">
          <button type="button" role="tab" data-bot-tab="market" class="${tab === 'market' ? 'is-active' : ''}" aria-selected="${tab === 'market'}">策略市场 <span>${overview.strategies.length}</span></button>
          <button type="button" role="tab" data-bot-tab="my" class="${tab === 'my' ? 'is-active' : ''}" aria-selected="${tab === 'my'}">我的机器人 <span>${myBots.length}</span></button>
        </div>
        <span class="bots-tabs-note">${icon('shield', 14)} 模拟盘策略 · 不连接外部交易所</span>
      </div>
      <section class="bots-tab-panel" data-bots-panel="${tab}">${content}</section>`;
  }

  async function loadOverview(showLoading = false) {
    if (showLoading) body.innerHTML = `<div class="bots-loading">${icon('robot', 28)}<strong>正在加载策略市场…</strong></div>`;
    try {
      overview = await api('/bots/overview');
      if (!destroyed) renderBody();
    } catch (error) {
      if (destroyed) return;
      body.innerHTML = `<div class="bots-empty">${icon('info', 34)}<strong>机器人页面暂时不可用</strong><span>${escapeHtml(error.message || '请稍后重试')}</span><button type="button" class="btn btn-primary" data-bots-refresh>重新加载</button></div>`;
    }
  }

  function openCreate(strategyId) {
    const strategy = overview.strategies.find((item) => item.id === strategyId);
    if (!strategy) return;
    createModalOpen = true;
    const market = marketFor(strategy.defaultSymbol);
    const marketOptions = [...new Set([
      strategy.defaultSymbol,
      ...(state.markets || []).map((item) => item.symbol),
    ])].map((symbol) => `<option value="${escapeHtml(symbol)}"${symbol === strategy.defaultSymbol ? ' selected' : ''}>${escapeHtml(symbol)}</option>`).join('');
    const fields = strategyFields(strategy, market);
    openModal({
      eyebrow: 'NEW STRATEGY BOT',
      title: `创建${strategy.name}`,
      size: 'lg',
      onDismiss: () => { createModalOpen = false; },
      content: `<form class="bot-create-form" id="bot-create-form" novalidate>
        <p class="bot-create-lead">${escapeHtml(strategy.description)}</p>
        <div class="bot-form-grid">
          <label class="bot-field bot-field-wide"><span>机器人名称</span><input name="name" maxlength="40" placeholder="${escapeHtml(`${strategy.name} · ${strategy.defaultSymbol}`)}" autocomplete="off"></label>
          <label class="bot-field"><span>交易对</span><select name="symbol">${marketOptions}</select></label>
          <label class="bot-field"><span>投入金额 (USDT)</span><input name="amount" inputmode="decimal" value="100" placeholder="最低 ${strategy.minAmount} USDT"><small>创建时从可用余额冻结，最低 ${strategy.minAmount} USDT</small></label>
          ${fields.map(fieldControl).join('')}
        </div>
        <div class="bot-create-error" data-bot-create-error hidden></div>
        <p class="bot-create-note">${icon('info', 13)} 策略由平台模拟引擎按实时公开行情执行；收益与亏损均为模拟盘计算，不构成收益承诺。</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-modal-dismiss>取消</button>
          <button type="submit" class="btn btn-primary" data-bot-create-submit>确认创建</button>
        </div>
      </form>`,
    });
    const form = document.getElementById('bot-create-form');
    form?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form || form.dataset.submitting === '1') return;
      const errorBox = form.querySelector('[data-bot-create-error]');
      const submit = form.querySelector('[data-bot-create-submit]');
      errorBox.hidden = true;
      form.dataset.submitting = '1';
      if (submit) { submit.disabled = true; submit.textContent = '正在创建…'; }
      const raw = Object.fromEntries(new FormData(form).entries());
      const payload = {
        strategy: strategy.id, symbol: raw.symbol, amount: raw.amount, name: raw.name,
      };
      for (const field of fields) payload[field.name] = raw[field.name];
      try {
        const created = await api('/bots', { method: 'POST', body: payload });
        closeModal();
        toast(`${created.name} 已开始运行`, 'success');
        tab = 'my';
        await loadOverview();
      } catch (error) {
        errorBox.textContent = error.message || '创建失败，请检查参数';
        errorBox.hidden = false;
        if (submit) { submit.disabled = false; submit.textContent = '确认创建'; }
        form.dataset.submitting = '';
      }
    });
  }

  async function showDetail(botId) {
    openModal({
      eyebrow: 'STRATEGY BOT',
      title: '机器人详情',
      size: 'lg',
      content: `<div class="bots-loading bot-detail-loading">${icon('robot', 26)}<strong>正在读取机器人明细…</strong></div>`,
    });
    try {
      const detail = await api(`/bots/${botId}`);
      if (!document.querySelector('#modal-root .bot-detail-loading')) return;
      document.querySelector('#modal-root .modal').innerHTML = `<div class="modal-head"><div><span class="eyebrow">STRATEGY BOT</span><h2 id="modal-title">机器人详情</h2></div><button type="button" class="icon-button modal-close" data-modal-dismiss aria-label="关闭弹窗">${icon('x', 20)}</button></div>${detailMarkup(detail)}`;
      // The detail lives in #modal-root, outside this view's delegated click area.
      document.querySelector('#modal-root .bot-detail [data-bot-stop]')?.addEventListener('click', () => { void stopBot(botId); });
    } catch (error) {
      const target = document.querySelector('#modal-root .bot-detail-loading');
      if (target) target.innerHTML = `${icon('info', 26)}<strong>暂时无法读取机器人</strong><span>${escapeHtml(error.message || '请稍后重试')}</span>`;
    }
  }

  async function stopBot(botId) {
    const confirmed = await confirmDialog({
      title: '停止交易机器人？',
      message: '停止后引擎不再为该策略交易，当前估值会立即退回可用 USDT 余额。',
      confirmLabel: '确认停止', tone: 'danger',
    });
    if (!confirmed) return;
    try {
      const result = await api(`/bots/${botId}/stop`, { method: 'POST' });
      toast(`已停止 ${result.name}，${fmtUsdt(result.value)} USDT 已退回可用余额`, 'success');
      if (document.querySelector('#modal-root .bot-detail')) closeModal();
      await loadOverview();
    } catch (error) {
      toast(error.message || '停止失败', 'error');
    }
  }

  body.addEventListener('click', (event) => {
    const tabButton = event.target.closest('[data-bot-tab]');
    if (tabButton) { tab = tabButton.dataset.botTab; renderBody(); return; }
    const create = event.target.closest('[data-bot-create]');
    if (create) { openCreate(create.dataset.botCreate); return; }
    const detail = event.target.closest('[data-bot-detail]');
    if (detail) { void showDetail(detail.dataset.botDetail); return; }
    const stop = event.target.closest('[data-bot-stop]');
    if (stop) { void stopBot(stop.dataset.botStop); return; }
    if (event.target.closest('[data-bots-refresh]')) void loadOverview(true);
  });

  root.querySelector('[data-bots-refresh]')?.addEventListener('click', () => void loadOverview(true));

  await loadOverview(true);
  if (destroyed) return;
  const requested = String(ctx.query?.strategy || '');
  if (requested && overview?.strategies?.some((strategy) => strategy.id === requested)) openCreate(requested);

  const poll = window.setInterval(async () => {
    if (destroyed || document.hidden || createModalOpen) return;
    try {
      const next = await api('/bots/overview');
      if (destroyed || createModalOpen) return;
      overview = next;
      if (!document.querySelector('#modal-root .modal')) renderBody();
    } catch { /* keep last known overview */ }
  }, 10000);
  ctx.cleanup(() => { destroyed = true; window.clearInterval(poll); });
}
