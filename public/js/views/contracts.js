import { api } from '../api.js';
import { coinMark } from '../charts.js';
import { icon } from '../icons.js';
import { closeModal, confirmDialog, openModal, toast } from '../ui.js';
import { changeTone, escapeHtml, fmtCompactUsd, fmtPrice, fmtQty, fmtTime, fmtUsdt } from '../format.js';
import { mountProChart } from '../pro-chart.js';
import { marketBySymbol, subscribe, updateQuotes } from '../state.js';
import { openGateTicker } from '../gate-ticker.js';

function signedMoney(value) {
  const n = Number(value || 0);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}$${fmtUsdt(Math.abs(n), 2)}`;
}

function sideLabel(side) { return side === 'long' ? '做多' : '做空'; }

function statusLabel(position) {
  if (position.status === 'open') return '持仓中';
  return {
    take_profit: '止盈平仓', stop_loss: '止损平仓', liquidation: '强制平仓', manual: '手动平仓',
  }[position.closeReason] || '已平仓';
}

function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

function inputPriceValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1000) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4);
  if (n >= 0.01) return n.toFixed(5);
  return n.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
}

function positionPnlAt(position, price) {
  if (!Number.isFinite(price)) return null;
  const entry = Number(position.entryPrice) || 0;
  const qty = Number(position.quantity) || 0;
  return (position.side === 'long' ? price - entry : entry - price) * qty;
}

const INTERVAL_TEXT = { 1: '1m', 5: '5m', 15: '15m', 30: '30m', 60: '1H', 240: '4H', 1440: '1D' };

function chartSourceText(meta) {
  if (!meta) return '行情连接中';
  if (meta.isLive || meta.candleSource === 'gate') return `${meta.sourceLabel || 'Gate.io'} 实时K线`;
  return meta.candleSource === 'simulated' ? '平台自建币种K线' : '平台缓存K线';
}

function renderOrderBook(book, market) {
  if (!book) {
    return `<div class="contract-book-empty">${icon('activity', 20)}<span>正在同步实时盘口…</span></div>`;
  }
  const asks = (book.asks || []).slice(-8);
  const bids = (book.bids || []).slice(0, 8);
  const maxAmount = Math.max(0.000001, ...asks.map((level) => Number(level.amount) || 0), ...bids.map((level) => Number(level.amount) || 0));
  const askTotal = asks.reduce((sum, level) => sum + (Number(level.amount) || 0), 0);
  const bidTotal = bids.reduce((sum, level) => sum + (Number(level.amount) || 0), 0);
  const buyPct = askTotal + bidTotal > 0 ? bidTotal / (askTotal + bidTotal) * 100 : 50;
  const base = escapeHtml((market?.asset || market?.symbol || '').split('/')[0]);
  const row = (level, side) => `<div class="contract-book-row ${side}" style="--depth:${Math.max(4, Math.min(100, (Number(level.amount) || 0) / maxAmount * 100)).toFixed(1)}%">
    <span>${fmtPrice(level.price)}</span><span>${fmtQty(level.amount, 2)}</span>
  </div>`;
  return `<div class="contract-book-head"><span>价格 (USDT)</span><span>数量 (${base})</span></div>
    <div class="contract-book-side asks">${asks.map((level) => row(level, 'ask')).join('')}</div>
    <div class="contract-book-mid"><b>${fmtPrice(market?.price || 0)}</b><small>标记价格</small></div>
    <div class="contract-book-side bids">${bids.map((level) => row(level, 'bid')).join('')}</div>
    <div class="contract-book-ratio"><span>${buyPct.toFixed(2)}%</span><i><b style="width:${buyPct.toFixed(1)}%"></b></i><span>${(100 - buyPct).toFixed(2)}%</span></div>
    <div class="contract-book-foot"><span class="live-dot ${book.source === 'gate' ? 'is-live' : ''}"></span>${escapeHtml(book.sourceLabel || (book.source === 'gate' ? 'Gate.io' : '平台深度'))}<time>${fmtTime(book.updatedAt)}</time></div>`;
}

function riskLevel(position, limits) {
  const threshold = Number(limits.maintenanceMarginPercent) || 0.5;
  const ratio = Number(position.marginRatioPct) || 0;
  if (ratio <= threshold * 1.5) return 'danger';
  const opening = 100 / Math.max(1, Number(position.leverage) || 1);
  if (ratio <= opening * 0.35) return 'warning';
  return 'safe';
}

function positionCard(position, limits, tones) {
  const tone = changeTone(position.pnl);
  const base = position.symbol.split('/')[0];
  const risk = riskLevel(position, limits);
  const threshold = Number(limits.maintenanceMarginPercent) || 0.5;
  const opening = 100 / Math.max(1, Number(position.leverage) || 1);
  const fill = clamp(((Number(position.marginRatioPct) - threshold) / Math.max(0.01, opening - threshold)) * 100, 1.5, 100);
  const protection = position.takeProfitPrice || position.stopLossPrice
    ? `<div class="contract-protection-summary">
        <span>止盈 <b>${position.takeProfitPrice ? fmtPrice(position.takeProfitPrice) : '未设置'}</b></span>
        <span>止损 <b>${position.stopLossPrice ? fmtPrice(position.stopLossPrice) : '未设置'}</b></span>
      </div>`
    : '';
  return `<article class="contract-position ${position.side} contract-position-pro risk-${risk}" data-contract-position="${position.id}">
    <div class="contract-position-head">
      <div class="contract-position-identity">
        <span class="contract-position-coin">${coinMark(base, tones.get(position.symbol), 'md')}</span>
        <div>
          <div class="contract-pair">${escapeHtml(position.symbol)} <span class="tag-side ${position.side}">${sideLabel(position.side)} ${position.leverage}×</span></div>
          <small>${fmtTime(position.createdAt)} 开仓 · 逐仓保证金</small>
        </div>
      </div>
      <div class="contract-pnl ${tone}"><b>${signedMoney(position.pnl)}</b><small>${position.roePct >= 0 ? '+' : ''}${Number(position.roePct || 0).toFixed(2)}% ROE</small></div>
    </div>
    <div class="contract-risk-panel">
      <div class="contract-risk-head">
        <div><span title="（保证金 + 未实现盈亏）÷ 仓位价值">保证金率（权益）</span><b>${Number(position.marginRatioPct || 0).toFixed(2)}%</b></div>
        <div><span>距强平</span><b>${Number(position.liquidationDistancePct || 0).toFixed(2)}%</b></div>
        <div><span>强平价格</span><b class="negative">${fmtPrice(position.liquidationPrice)}</b></div>
      </div>
      <div class="contract-risk-track" aria-label="权益保证金率风险进度"><i style="width:${fill.toFixed(1)}%"></i><span style="left:${clamp(((threshold - threshold) / Math.max(0.01, opening - threshold)) * 100, 0, 100)}%"></span></div>
      <div class="contract-risk-scale"><span>强平 ${threshold}%</span><span>开仓 ${opening.toFixed(2)}%</span></div>
    </div>
    <dl class="contract-position-data">
      <div><dt>开仓价</dt><dd>${fmtPrice(position.entryPrice)}</dd></div>
      <div><dt>标记价</dt><dd>${fmtPrice(position.markPrice)}</dd></div>
      <div><dt>保证金</dt><dd>${fmtUsdt(position.margin)} USDT</dd></div>
      <div><dt>数量</dt><dd>${fmtQty(position.quantity, 6)} ${escapeHtml(base)}</dd></div>
      <div><dt>开仓价值</dt><dd>${fmtUsdt(position.notional)} USDT</dd></div>
      <div><dt>未实现盈亏</dt><dd class="${tone}">${signedMoney(position.pnl)}</dd></div>
      <div><dt>止盈价</dt><dd>${position.takeProfitPrice ? fmtPrice(position.takeProfitPrice) : '未设置'}</dd></div>
      <div><dt>止损价</dt><dd>${position.stopLossPrice ? fmtPrice(position.stopLossPrice) : '未设置'}</dd></div>
    </dl>
    ${protection}
    <div class="contract-position-foot">
      <span>${position.status === 'open' ? '保证金已占用，盈亏按标记价格实时结算。' : statusLabel(position)}</span>
      <div class="contract-position-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-contract-edit-protection="${position.id}">${icon('sliders', 14)} 止盈 / 止损</button>
        <button class="btn btn-sell btn-sm" type="button" data-contract-close="${position.id}">市价平仓</button>
      </div>
    </div>
  </article>`;
}

function historyRow(row, tones) {
  const tone = Number(row.pnl) >= 0 ? 'positive' : 'negative';
  const roeTone = Number(row.roePct) >= 0 ? 'positive' : 'negative';
  const base = row.symbol.split('/')[0];
  return `<tr>
    <td data-label="合约"><span class="contract-history-asset">${coinMark(base, tones.get(row.symbol), 'xs')}${escapeHtml(row.symbol)} <span class="tag-side ${row.side}">${sideLabel(row.side)} ${row.leverage}×</span></span></td>
    <td data-label="平仓原因">${statusLabel(row)}</td>
    <td data-label="开仓价 / 平仓价">${fmtPrice(row.entryPrice)} → ${fmtPrice(row.closePrice)}</td>
    <td data-label="保证金">${fmtUsdt(row.margin)} USDT</td>
    <td data-label="已实现盈亏" class="${tone}"><b>${signedMoney(row.pnl)}</b></td>
    <td data-label="收益率" class="${roeTone}"><b>${row.roePct >= 0 ? '+' : ''}${Number(row.roePct || 0).toFixed(2)}%</b></td>
    <td data-label="时间">${fmtTime(row.closedAt || row.createdAt)}</td>
  </tr>`;
}

function protectionModal(position, onSaved) {
  const isLong = position.side === 'long';
  const mark = Number(position.markPrice) || 0;
  const liquidation = Number(position.liquidationPrice) || 0;
  const entry = Number(position.entryPrice) || 0;
  const margin = Number(position.margin) || 0;
  const tpDirection = isLong ? '高于' : '低于';
  const slDirection = isLong ? '低于' : '高于';
  const tpQuick = [5, 10, 20, 50];
  const slQuick = [0.5, 1, 2, 5, 10];
  const stopRoomPct = mark > 0 ? Math.max(0, (isLong ? mark - liquidation : liquidation - mark) / mark * 100) : 0;
  const suggestedStop = (factor) => Math.max(0.01, Math.floor(stopRoomPct * factor * 100) / 100);
  const priceAt = (kind, pct) => mark * (1 + (kind === 'tp' ? (isLong ? 1 : -1) : (isLong ? -1 : 1)) * pct / 100);
  const priceError = (kind, price) => {
    if (price == null) return null;
    if (!Number.isFinite(price) || price <= 0) return '请输入有效的价格';
    if (kind === 'tp' && (isLong ? price <= mark : price >= mark)) return `止盈价需${tpDirection}当前标记价`;
    if (kind === 'sl' && (isLong ? price >= mark : price <= mark)) return `止损价需${slDirection}当前标记价`;
    if (kind === 'sl' && (isLong ? price <= liquidation : price >= liquidation)) return `止损价需${isLong ? '高于' : '低于'}强平价，否则会先触发强平`;
    return null;
  };
  const presetValid = (kind, pct) => !priceError(kind, priceAt(kind, pct));
  const templates = [
    { label: '稳健', tp: 10, sl: suggestedStop(0.25) },
    { label: '均衡', tp: 20, sl: suggestedStop(0.4) },
    { label: '进取', tp: 30, sl: suggestedStop(0.6) },
  ].filter((preset) => presetValid('tp', preset.tp) && presetValid('sl', preset.sl));
  const breakEvenValid = isLong ? entry < mark && entry > liquidation : entry > mark && entry < liquidation;
  openModal({
    title: '调整止盈 / 止损',
    eyebrow: `POSITION PROTECTION · ${position.symbol} ${sideLabel(position.side)} ${position.leverage}×`,
    content: `<form class="contract-protection-form" data-contract-protection-form autocomplete="off">
      <div class="contract-protection-quote">
        <span>当前标记价 <b>${fmtPrice(mark)}</b></span>
        <span>强平价 <b class="negative">${fmtPrice(liquidation)}</b></span>
        <span>开仓价 <b>${fmtPrice(entry)}</b></span>
      </div>
      <div class="protection-templates">
        <span class="protection-presets-label">快捷方案 <small>按当前标记价换算</small></span>
        <div class="protection-template-list">
          ${templates.map(({ label, tp, sl }) => `<button type="button" class="protection-template" data-protection-template="${tp}:${sl}" title="止盈 +${tp}% / 止损 ${sl}%"><b>${label}</b><span>+${tp}% / −${sl}%</span></button>`).join('')}
        </div>
      </div>
      <div class="contract-protection-grid">
        <div class="protection-card protection-card-tp">
          <div class="protection-card-head">
            <label for="protection-tp">止盈价 <small>${tpDirection}标记价</small></label>
            <button type="button" class="protection-clear" data-protection-clear="tp">清除</button>
          </div>
          <div class="protection-price-input"><input id="protection-tp" name="takeProfitPrice" data-protection-tp type="number" min="0" step="any" inputmode="decimal" value="${position.takeProfitPrice ?? ''}" placeholder="输入目标价"><span>USDT</span></div>
          <div class="protection-quick-row"><span>距标记</span>${tpQuick.map((pct) => `<button type="button" data-protection-quick="tp" data-protection-pct="${pct}" ${presetValid('tp', pct) ? '' : 'disabled'}>+${pct}%</button>`).join('')}</div>
          <p class="protection-preview" data-protection-tp-preview aria-live="polite"></p>
        </div>
        <div class="protection-card protection-card-sl">
          <div class="protection-card-head">
            <label for="protection-sl">止损价 <small>${slDirection}标记价</small></label>
            <button type="button" class="protection-clear" data-protection-clear="sl">清除</button>
          </div>
          <div class="protection-price-input"><input id="protection-sl" name="stopLossPrice" data-protection-sl type="number" min="0" step="any" inputmode="decimal" value="${position.stopLossPrice ?? ''}" placeholder="输入止损价"><span>USDT</span></div>
          <div class="protection-quick-row"><span>距标记</span>${slQuick.map((pct) => `<button type="button" data-protection-quick="sl" data-protection-pct="${pct}" ${presetValid('sl', pct) ? '' : 'disabled'}>−${pct}%</button>`).join('')}<button type="button" class="protection-break-even" data-protection-breakeven ${breakEvenValid ? '' : 'disabled'} title="${breakEvenValid ? '将止损设在开仓价，锁定不亏损' : '当前标记价尚未优于开仓价，无法设置保本止损'}">保本损</button></div>
          <p class="protection-preview" data-protection-sl-preview aria-live="polite"></p>
        </div>
      </div>
      <p class="contract-protection-hint">${icon('info', 14)} 快捷比例按标记价换算，做空时价格方向相反。止损必须早于强平价；止盈、止损均可单独设置或清空。</p>
      <div class="form-error" data-protection-error role="alert" hidden></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-protection-cancel>取消</button>
        <button type="submit" class="btn btn-lime">${icon('shield', 15)} 保存保护价</button>
      </div>
    </form>`,
  });
  const modal = document.getElementById('modal-root');
  const form = modal.querySelector('[data-contract-protection-form]');
  const error = modal.querySelector('[data-protection-error]');
  modal.querySelector('.modal')?.classList.add('modal-protection');
  const tpField = form?.querySelector('[data-protection-tp]');
  const slField = form?.querySelector('[data-protection-sl]');
  const submitButton = form?.querySelector('button[type="submit"]');
  const priceOf = (field) => {
    const raw = String(field?.value ?? '').trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : NaN;
  };
  const setPreview = (kind, price, label) => {
    const preview = form.querySelector(`[data-protection-${kind}-preview]`);
    const field = kind === 'tp' ? tpField : slField;
    if (!preview) return null;
    const problem = price == null ? null : priceError(kind, price);
    if (problem) {
      preview.dataset.state = 'error';
      preview.textContent = `${icon('info', 12)} ${problem}`;
      field?.setAttribute('aria-invalid', 'true');
      return problem;
    }
    field?.removeAttribute('aria-invalid');
    if (price == null) {
      preview.dataset.state = 'muted';
      preview.textContent = `${label} 未设置 · 留空不会启用该保护`;
      return null;
    }
    const pnl = positionPnlAt(position, price);
    const pct = mark > 0 ? ((price / mark - 1) * 100) : 0;
    const roe = margin > 0 && pnl != null ? (pnl / margin) * 100 : 0;
    const tone = pnl != null && pnl < 0 ? 'negative' : 'positive';
    preview.dataset.state = 'ok';
    preview.innerHTML = `<b>距标记 ${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%</b><span>触发预估 <strong class="${tone}">${pnl >= 0 ? '+' : '−'}${fmtUsdt(Math.abs(pnl), 2)} USDT</strong> · ROE ${roe >= 0 ? '+' : '−'}${Math.abs(roe).toFixed(2)}%</span>`;
    return null;
  };
  const syncProtectionModal = () => {
    const tp = priceOf(tpField);
    const sl = priceOf(slField);
    const tpProblem = setPreview('tp', tp, '止盈');
    const slProblem = setPreview('sl', sl, '止损');
    const invalid = Boolean(tpProblem || slProblem);
    if (submitButton) submitButton.disabled = invalid;
    form.querySelectorAll('[data-protection-clear]').forEach((clear) => {
      const field = clear.dataset.protectionClear === 'tp' ? tpField : slField;
      clear.disabled = !String(field?.value ?? '').trim();
    });
    return !invalid;
  };
  const setPrice = (field, price) => {
    if (!field) return;
    field.value = inputPriceValue(price);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  tpField?.addEventListener('input', () => { error.hidden = true; syncProtectionModal(); });
  slField?.addEventListener('input', () => { error.hidden = true; syncProtectionModal(); });
  form?.querySelectorAll('[data-protection-quick]').forEach((button) => button.addEventListener('click', () => {
    const kind = button.dataset.protectionQuick;
    const price = priceAt(kind, Number(button.dataset.protectionPct) || 0);
    setPrice(kind === 'tp' ? tpField : slField, price);
  }));
  form?.querySelectorAll('[data-protection-template]').forEach((button) => button.addEventListener('click', () => {
    const [tpPct, slPct] = button.dataset.protectionTemplate.split(':').map(Number);
    setPrice(tpField, priceAt('tp', tpPct));
    setPrice(slField, priceAt('sl', slPct));
  }));
  form?.querySelectorAll('[data-protection-clear]').forEach((button) => button.addEventListener('click', () => {
    setPrice(button.dataset.protectionClear === 'tp' ? tpField : slField, null);
  }));
  form?.querySelector('[data-protection-breakeven]')?.addEventListener('click', () => setPrice(slField, entry));
  syncProtectionModal();
  modal.querySelector('[data-protection-cancel]')?.addEventListener('click', () => closeModal());
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.hidden = true;
    if (!syncProtectionModal()) return;
    const tp = tpField.value.trim();
    const sl = slField.value.trim();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api(`/contracts/positions/${position.id}/protection`, {
        method: 'PATCH', body: { takeProfitPrice: tp, stopLossPrice: sl },
      });
      closeModal();
      toast('止盈 / 止损已更新，风控引擎将按新价格执行', 'success');
      await onSaved();
    } catch (err) {
      syncProtectionModal();
      error.hidden = false;
      error.textContent = err.message || '保存失败';
    }
  });
}

export async function render(root, ctx) {
  const data = await api('/contracts/overview');
  if (!ctx.isActive()) return;
  const markets = data.markets || [];
  const requestedSymbol = ctx.query?.symbol;
  const firstMarket = markets.find((market) => market.symbol === requestedSymbol)
    || markets.find((market) => market.asset === 'BTC') || markets[0];
  const initialHistory = firstMarket
    ? await api(`/markets/${encodeURIComponent(firstMarket.symbol)}/history?points=120${firstMarket.isCustom === false ? '&fresh=1' : ''}`)
    : null;
  if (!ctx.isActive()) return;
  const account = data.account;
  const open = data.openPositions || [];
  const history = (data.history || []).slice(0, 15);
  const tones = new Map(markets.map((market) => [market.symbol, market.tone]));
  const limits = data.limits;
  const minMargin = Number(limits.minMargin) || 10;
  const maxLeverage = Number(limits.maxLeverage) || 50;
  const maintenance = Number(limits.maintenanceMarginPercent) || 0.5;
  const tone = changeTone(account.unrealizedPnl);
  const roeValue = account.unrealizedRoePct;
  const roeText = roeValue == null ? '—' : `${Number(roeValue) >= 0 ? '+' : ''}${Number(roeValue).toFixed(2)}%`;
  const roeTone = roeValue == null ? '' : changeTone(roeValue);
  let side = 'long';
  const defaultLeverage = Math.min(10, maxLeverage);

  root.innerHTML = `<div class="page-stack products-page contracts-page contracts-page-pro">
    <div class="page-heading-row">
      <div>
        <div class="eyebrow">PERPETUAL CONTRACTS · 永续合约</div>
        <h1>合约交易</h1>
        <p class="page-subtitle">USDT 保证金的双向永续合约。逐仓风控、实时标记价格与止盈止损，让每一笔仓位边界清晰。</p>
      </div>
      <span class="risk-tag">${icon('shield', 14)} 逐仓保证金 · 最高 ${maxLeverage}×</span>
    </div>

    ${account.balance <= 0 ? `<div class="product-notice contract-balance-notice">${icon('info', 17)}<div><b>合约可用余额为 0</b><span>先从钱包可用余额划入保证金，再开启第一笔合约仓位。</span></div></div>` : ''}

    <section class="contract-market-ribbon panel" aria-label="选择合约">
      <span class="contract-ribbon-label">合约市场</span>
      <div class="contract-symbol-strip">
        ${markets.map((market) => `<button type="button" class="contract-symbol-pick ${market.symbol === firstMarket?.symbol ? 'active' : ''}" data-contract-pick="${escapeHtml(market.symbol)}">
          ${coinMark(market.asset, market.tone, 'xs')}
          <span>${escapeHtml(market.asset)}<small>/USDT</small></span>
          <b>${fmtPrice(market.price)}</b>
          <em class="${changeTone(market.change24hPct)}">${market.change24hPct >= 0 ? '+' : ''}${Number(market.change24hPct || 0).toFixed(2)}%</em>
        </button>`).join('')}
      </div>
    </section>

    <section class="contract-stats contract-stats-pro">
      <div class="panel contract-stat"><span class="contract-stat-icon">${icon('wallet', 16)}</span><div><span>合约可用余额</span><strong>${fmtUsdt(account.balance)} <small>USDT</small></strong><p>可用于开仓与保证金</p></div></div>
      <div class="panel contract-stat"><span class="contract-stat-icon">${icon('lock', 16)}</span><div><span>占用保证金</span><strong>${fmtUsdt(account.marginUsed)} <small>USDT</small></strong><p>${open.length} 个持仓中</p></div></div>
      <div class="panel contract-stat"><span class="contract-stat-icon">${icon('activity', 16)}</span><div><span>未实现盈亏</span><strong class="${tone}">${signedMoney(account.unrealizedPnl)}</strong><p>随标记价格实时变化</p></div></div>
      <div class="panel contract-stat contract-stat-roe"><span class="contract-stat-icon">${icon('trendUp', 16)}</span><div><span>未实现收益率 (ROE)</span><strong data-contract-roe class="${roeTone}">${roeText}</strong><p>未实现盈亏 ÷ 占用保证金</p></div></div>
      <div class="panel contract-stat primary"><span class="contract-stat-icon">${icon('shield', 16)}</span><div><span>合约权益</span><strong>${fmtUsdt(account.equity)} <small>USDT</small></strong><p>可用余额 + 占用保证金 + 未实现盈亏</p></div></div>
    </section>

    <section class="gf-quick-margin panel" aria-label="快捷保证金划转">
      <div class="gf-quick-margin-title">
        <span class="gf-quick-margin-ico">${icon('swap', 16)}</span>
        <div><strong>保证金快捷划转</strong><small>钱包 <b data-gf-quick-wallet>${fmtUsdt(account.walletAvailable ?? 0)}</b> USDT · 合约 <b data-gf-quick-contract>${fmtUsdt(account.balance)}</b> USDT</small></div>
      </div>
      <div class="gf-quick-margin-field">
        <input data-gf-quick-margin-amount type="number" min="0" step="any" inputmode="decimal" placeholder="输入划转金额" aria-label="快捷划转金额">
        <span>USDT</span>
      </div>
      <div class="gf-quick-margin-actions">
        <button type="button" class="btn btn-buy btn-sm" data-gf-quick-margin-action="in">${icon('arrowDownLeft', 14)} 划入合约</button>
        <button type="button" class="btn btn-ghost btn-sm" data-gf-quick-margin-action="out">划出到钱包 ${icon('arrowUpRight', 14)}</button>
      </div>
    </section>

    <div class="contract-grid contract-grid-pro">
      <section class="panel contract-ticket contract-ticket-pro">
        <div class="contract-ticket-head">
          <div class="contract-symbol-summary">
            <span class="contract-symbol-coin" data-contract-symbol-coin></span>
            <div>
              <div class="contract-symbol-line"><b data-contract-symbol-label></b><span class="risk-tag">永续</span></div>
              <small data-contract-symbol-name></small>
            </div>
          </div>
          <div class="contract-live-quote"><b data-contract-price>—</b><span class="${changeTone(firstMarket?.change24hPct)}" data-contract-change>—</span></div>
        </div>

        <form id="contract-open-form" data-contract-open-form autocomplete="off">
          <div class="field">
            <label for="contract-symbol">交易合约</label>
            <select id="contract-symbol" name="symbol" data-contract-symbol>${markets.map((market) => `<option value="${escapeHtml(market.symbol)}" ${market.symbol === firstMarket?.symbol ? 'selected' : ''}>${escapeHtml(market.symbol)} · ${fmtPrice(market.price)}</option>`).join('')}</select>
          </div>

          <div class="side-switch" role="group" aria-label="方向">
            <button type="button" class="side-switch-btn active" data-contract-side="long">${icon('trendUp', 15)} 做多</button>
            <button type="button" class="side-switch-btn short" data-contract-side="short">${icon('arrowDownLeft', 15)} 做空</button>
          </div>

          <div class="contract-field-row">
            <div class="field contract-margin-field">
              <div class="contract-field-label"><label for="contract-margin">保证金 <span>USDT</span></label><small>可用 ${fmtUsdt(account.balance)} USDT</small></div>
              <input id="contract-margin" name="margin" data-contract-margin type="number" min="${minMargin}" step="any" inputmode="decimal" placeholder="最小 ${minMargin} USDT">
              <div class="contract-quick-row">
                <button type="button" class="contract-quick" data-contract-margin-pct="10">10%</button>
                <button type="button" class="contract-quick" data-contract-margin-pct="25">25%</button>
                <button type="button" class="contract-quick" data-contract-margin-pct="50">50%</button>
                <button type="button" class="contract-quick" data-contract-margin-pct="100">最大</button>
              </div>
            </div>
            <div class="field contract-leverage-field">
              <div class="contract-field-label"><label for="contract-leverage">杠杆倍数</label><output data-contract-leverage-out>${defaultLeverage}×</output></div>
              <input id="contract-leverage" name="leverage" data-contract-leverage type="range" min="1" max="${maxLeverage}" value="${defaultLeverage}" step="1">
              <div class="contract-quick-row">
                ${[2, 5, 10, 20, 50].map((value) => `<button type="button" class="contract-quick ${value === defaultLeverage ? 'active' : ''}" data-contract-leverage-preset="${value}">${value}×</button>`).join('')}
              </div>
            </div>
          </div>

          <div class="contract-estimate contract-estimate-pro">
            <div><span>开仓价值</span><b data-contract-notional>—</b></div>
            <div><span>预估强平价</span><b data-contract-liq class="negative">—</b></div>
            <div><span>距强平空间</span><b data-contract-liq-distance>—</b></div>
            <div><span>开仓保证金率</span><b data-contract-margin-ratio>—</b></div>
          </div>

          <div class="contract-protection-fields">
            <div class="field">
              <label for="contract-tp">止盈价 <small>可选</small></label>
              <input id="contract-tp" name="takeProfitPrice" data-contract-tp type="number" step="any" inputmode="decimal" placeholder="高于开仓价">
              <div class="protection-field-quick" aria-label="止盈快捷比例">
                ${[5, 10, 20, 50].map((pct) => `<button type="button" data-contract-tp-quick="${pct}" title="按当前标记价计算止盈">${pct}%</button>`).join('')}
                <button type="button" class="is-clear" data-contract-protection-clear="tp">清除</button>
              </div>
              <small class="contract-estimate-pnl" data-contract-tp-pnl>—</small>
            </div>
            <div class="field">
              <label for="contract-sl">止损价 <small>可选</small></label>
              <input id="contract-sl" name="stopLossPrice" data-contract-sl type="number" step="any" inputmode="decimal" placeholder="低于开仓价">
              <div class="protection-field-quick" aria-label="止损快捷比例">
                ${[1, 2, 5, 10].map((pct) => `<button type="button" data-contract-sl-quick="${pct}" title="按当前标记价计算止损">${pct}%</button>`).join('')}
                <button type="button" class="is-clear" data-contract-protection-clear="sl">清除</button>
              </div>
              <small class="contract-estimate-pnl" data-contract-sl-pnl>—</small>
            </div>
          </div>

          <div class="form-error" data-contract-error role="alert" hidden></div>
          <button class="btn ${side === 'long' ? 'btn-buy' : 'btn-sell'} btn-block contract-submit-pro" data-contract-submit type="submit">${icon('contracts', 16)} 开仓${sideLabel(side)}</button>
          <p class="swap-footnote">${icon('info', 13)} 标记价格来自公开行情；当保证金率低于维持标准时会按强平价自动平仓。</p>
        </form>
      </section>

      <aside class="contract-side-stack">
        <section class="panel contract-transfer contract-transfer-pro">
          <div class="panel-head"><div><div class="eyebrow">MARGIN TRANSFER</div><h2>划转保证金</h2></div>${icon('swap', 18)}</div>
          <p>在钱包可用 USDT 与合约账户之间互转，立即生效。</p>
          <div class="contract-wallet-row"><span>钱包可用 USDT</span><b data-contract-wallet-available>—</b></div>
          <form id="contract-transfer-form" data-contract-transfer-form autocomplete="off">
            <div class="field"><label for="contract-transfer-amount">划转金额</label><input id="contract-transfer-amount" data-contract-transfer-amount type="number" min="0" step="any" inputmode="decimal" placeholder="0.00"></div>
            <div class="contract-transfer-actions">
              <button type="button" class="btn btn-soft btn-sm" data-contract-transfer="in">${icon('arrowDownLeft', 14)} 划入合约</button>
              <button type="button" class="btn btn-ghost btn-sm" data-contract-transfer="out">划出至钱包 ${icon('arrowUpRight', 14)}</button>
            </div>
          </form>
          <div class="contract-facts">
            <div><span>最小保证金</span><b>${fmtUsdt(minMargin)} USDT</b></div>
            <div><span>最高杠杆</span><b>${maxLeverage}×</b></div>
            <div><span>维持保证金率</span><b>${maintenance}%</b></div>
          </div>
        </section>
        <section class="panel contract-risk-guide">
          <div class="eyebrow">RISK ENGINE</div>
          <h2>${icon('shield', 18)} 风险保护</h2>
          <p>系统按标记价格持续计算保证金率。当维持保证金不足时，自动以强平价平仓，避免账户出现穿仓亏损。</p>
          <div class="contract-risk-formula"><span>权益保证金率</span><b>(保证金 + 未实现盈亏) ÷ 仓位价值</b></div>
          <div class="contract-risk-formula"><span>预估强平价</span><b>做多：开仓价 × (1 − 1/杠杆 + ${maintenance}%)</b></div>
          <p class="contract-risk-tip">${icon('info', 13)} 止盈止损触发后，盈亏将自动结算至合约账户。</p>
        </section>
      </aside>
    </div>

    <div class="contract-terminal-pro">
      <section class="panel contract-chart-panel contract-chart-panel-pro" aria-label="合约实时行情">
        <div class="contract-chart-head">
          <div>
            <div class="eyebrow">LIVE MARKET DATA</div>
            <h2><span data-contract-chart-symbol>—</span> 实时行情</h2>
            <p>K 线、24h 成交额及高低价直接同步自公开市场。</p>
          </div>
          <div class="contract-chart-kpis">
            <div><span>24h 成交额</span><b data-contract-volume>—</b></div>
            <div><span>24h 最高</span><b data-contract-high>—</b></div>
            <div><span>24h 最低</span><b data-contract-low>—</b></div>
          </div>
        </div>
        <div class="contract-chart-stage" data-contract-chart></div>
        <div class="chart-caption contract-chart-caption">
          <span data-contract-chart-caption>K 线加载中…</span>
          <span class="contract-chart-source"><i class="live-dot" data-contract-chart-live></i><b data-contract-chart-source>—</b></span>
        </div>
      </section>

      <aside class="panel contract-orderbook-panel" aria-label="实时盘口">
        <div class="panel-head"><div><div class="eyebrow">ORDER BOOK</div><h2>实时盘口</h2></div><span class="live-tag">LIVE</span></div>
        <p class="contract-book-note">价格与数量实时变化，深度条表示当前价位挂单量。</p>
        <div class="contract-book-body" data-contract-orderbook>${renderOrderBook(null, firstMarket)}</div>
      </aside>
    </div>

    <section class="panel contract-positions-panel">
      <div class="panel-head"><div><div class="eyebrow">OPEN POSITIONS</div><h2>当前持仓 <span class="count-pill">${open.length}</span></h2></div><span class="risk-tag">${icon('shield', 13)} 逐仓 · 风险隔离</span></div>
      ${open.length ? `<div class="contract-positions-grid">${open.map((position) => positionCard(position, limits, tones)).join('')}</div>` : `<div class="empty-state compact">${icon('contracts', 28)}<h3>暂无持仓</h3><p>选择方向与杠杆，输入保证金开启第一笔合约交易。</p></div>`}
    </section>

    <section class="panel contract-history-panel">
      <div class="panel-head"><div><div class="eyebrow">CLOSED POSITIONS</div><h2>历史成交</h2></div><span class="risk-tag">最近 ${history.length} 笔</span></div>
      ${history.length ? `<div class="table-wrap"><table class="data-table contract-history-table">
        <thead><tr><th>合约</th><th>平仓原因</th><th>开仓价 / 平仓价</th><th>保证金</th><th>已实现盈亏</th><th>收益率</th><th>时间</th></tr></thead>
        <tbody>${history.map((row) => historyRow(row, tones)).join('')}</tbody>
      </table></div>` : `<div class="empty-state compact">${icon('clock', 28)}<h3>还没有历史成交</h3><p>平仓后的记录会显示在这里。</p></div>`}
    </section>
  </div>`;

  // ---------- Gate-style futures cockpit ----------
  // Keep every functional node rendered above, but assemble the page as the
  // Gate futures terminal: quote header, chart / order book / ticket, then the
  // activity tabs. Doing this here keeps all existing handlers and data hooks
  // intact while changing the composition of the page.
  const page = root.querySelector('.contracts-page');
  page.classList.add('futures-gate-page');

  const hero = document.createElement('section');
  hero.className = 'gf-future-quote';
  hero.innerHTML = `
    <h1 class="gf-visually-hidden">合约交易</h1>
    <div class="gf-fq-main">
      <span class="gf-fq-coin" data-gf-quote-coin></span>
      <div class="gf-fq-copy">
        <div class="gf-fq-name"><strong data-gf-quote-symbol>—</strong><span class="gf-fq-perp">永续</span><span class="gf-fq-mode">逐仓</span></div>
        <small data-gf-quote-name>—</small>
      </div>
    </div>
    <div class="gf-fq-price"><strong data-gf-quote-price>—</strong><span data-gf-quote-change>—</span></div>
    <dl class="gf-fq-stats">
      <div><dt>标记价格</dt><dd data-gf-quote-mark>—</dd></div>
      <div><dt>24h 最高</dt><dd data-gf-quote-high>—</dd></div>
      <div><dt>24h 最低</dt><dd data-gf-quote-low>—</dd></div>
      <div><dt>24h 成交额</dt><dd data-gf-quote-volume>—</dd></div>
      <div><dt>未实现收益率</dt><dd data-gf-quote-roe class="${roeTone}">${roeText}</dd></div>
    </dl>`;
  page.insertBefore(hero, page.firstElementChild);

  const contractGrid = page.querySelector('.contract-grid-pro');
  const terminal = page.querySelector('.contract-terminal-pro');
  const ticket = contractGrid.querySelector('.contract-ticket-pro');
  const sideStack = contractGrid.querySelector('.contract-side-stack');
  terminal.className = 'gf-futures-terminal';
  terminal.appendChild(ticket);
  page.insertBefore(terminal, contractGrid);
  contractGrid.className = 'gf-futures-tools';
  contractGrid.replaceChildren(sideStack);

  const oldPositionsPanel = page.querySelector('.contract-positions-panel');
  const oldHistoryPanel = page.querySelector('.contract-history-panel');
  const activity = document.createElement('section');
  activity.className = 'gf-futures-activity panel';
  activity.innerHTML = `
    <div class="gf-activity-tabs" role="tablist" aria-label="合约记录">
      <button type="button" role="tab" data-gf-activity-tab="positions">当前持仓 <span>${open.length}</span></button>
      <button type="button" role="tab" data-gf-activity-tab="history">历史仓位 <span>${history.length}</span></button>
      <button type="button" role="tab" data-gf-activity-tab="ledger">资金流水 <span data-gf-ledger-count>—</span></button>
      <button type="button" role="tab" data-gf-activity-tab="bots">交易机器人</button>
      <span class="gf-activity-hint">${icon('shield', 13)} 逐仓保证金 · 标记价格风控</span>
    </div>
    <div class="gf-activity-pane" data-gf-activity-pane="positions"></div>
    <div class="gf-activity-pane" data-gf-activity-pane="history" hidden></div>
    <div class="gf-activity-pane" data-gf-activity-pane="ledger" hidden></div>
    <div class="gf-activity-pane" data-gf-activity-pane="bots" hidden>
      <div class="gf-bots-intro">
        <div><span class="gf-bots-icon">${icon('bolt', 20)}</span><span><b>交易机器人</b><small>合约网格、马丁格尔与趋势策略，可按风险偏好配置运行参数。</small></span></div>
        <a class="gf-bots-badge" href="#/bots">策略市场 →</a>
      </div>
      <div class="gf-bots-grid">
        <a class="gf-bot-card" href="#/bots?strategy=futures_grid"><span class="gf-bot-ico">${icon('grid', 18)}</span><div><b>合约网格</b><small>震荡行情 · 区间挂单 · 高抛低吸</small></div><span class="gf-bot-meta">创建 →</span></a>
        <a class="gf-bot-card" href="#/bots?strategy=futures_martingale"><span class="gf-bot-ico">${icon('activity', 18)}</span><div><b>合约马丁格尔</b><small>顺势加仓 · 摊薄成本 · 自动止盈</small></div><span class="gf-bot-meta">创建 →</span></a>
        <a class="gf-bot-card" href="#/bots?strategy=trend_following"><span class="gf-bot-ico">${icon('trendUp', 18)}</span><div><b>趋势跟踪</b><small>突破信号 · 动态止盈 · 移动保护</small></div><span class="gf-bot-meta">创建 →</span></a>
        <a class="gf-bot-card" href="#/bots?strategy=cash_carry"><span class="gf-bot-ico">${icon('swap', 18)}</span><div><b>期现套利</b><small>现货与永续对冲 · 捕捉基差回归</small></div><span class="gf-bot-meta">创建 →</span></a>
      </div>
      <p class="gf-bots-note">${icon('info', 13)} 点击策略卡片即可进入创建页；机器人按实时行情自动执行模拟交易，资金从可用 USDT 冻结，可随时停止并释放。</p>
    </div>`;
  page.insertBefore(activity, oldPositionsPanel);
  activity.querySelector('[data-gf-activity-pane="positions"]').appendChild(oldPositionsPanel);
  activity.querySelector('[data-gf-activity-pane="history"]').appendChild(oldHistoryPanel);

  const activityPanes = [...activity.querySelectorAll('[data-gf-activity-pane]')];
  const activityTabs = [...activity.querySelectorAll('[data-gf-activity-tab]')];
  const ledgerPane = activity.querySelector('[data-gf-activity-pane="ledger"]');
  let ledgerLoaded = false;
  let ledgerLoading = false;

  async function loadContractLedger() {
    if (ledgerLoaded || ledgerLoading) return;
    ledgerLoading = true;
    ledgerPane.innerHTML = `<div class="gf-activity-empty">${icon('clock', 22)}<b>正在加载资金流水…</b></div>`;
    try {
      const rows = await api('/ledger?limit=200');
      const list = (Array.isArray(rows) ? rows : []).filter((entry) => /^contract_/.test(String(entry.kind || '')));
      const countBadge = activity.querySelector('[data-gf-ledger-count]');
      if (countBadge) countBadge.textContent = String(list.length);
      ledgerLoaded = true;
      ledgerPane.innerHTML = list.length
        ? `<div class="gf-ledger-list">${list.map((entry) => `<div class="gf-ledger-row"><span>${fmtTime(entry.createdAt)}</span><b class="${Number(entry.amount) >= 0 ? 'positive' : 'negative'}">${Number(entry.amount) >= 0 ? '+' : '−'}${fmtUsdt(Math.abs(Number(entry.amount)))} USDT</b><span class="gf-ledger-kind">${escapeHtml(entry.note || (entry.kind === 'contract_transfer_in' ? '划入合约账户' : '划出至钱包'))}</span></div>`).join('')}</div>`
        : `<div class="gf-activity-empty">${icon('clock', 22)}<b>还没有合约资金流水</b><span>划入或划出保证金后，流水会显示在这里。</span></div>`;
    } catch (error) {
      ledgerLoading = false;
      ledgerPane.innerHTML = `<div class="gf-activity-empty">${icon('info', 22)}<b>资金流水暂时不可用</b><span>${escapeHtml(error.message || '请稍后重试')}</span></div>`;
    }
  }

  function setActivityTab(name) {
    activityTabs.forEach((button) => {
      const active = button.dataset.gfActivityTab === name;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    activityPanes.forEach((pane) => { pane.hidden = pane.dataset.gfActivityPane !== name; });
    if (name === 'ledger') void loadContractLedger();
  }

  activityTabs.forEach((button) => button.addEventListener('click', () => setActivityTab(button.dataset.gfActivityTab)));
  setActivityTab(ctx.query?.tradModel === 'strategybot' ? 'bots' : 'positions');

  const openForm = root.querySelector('[data-contract-open-form]');
  const symbolSelect = root.querySelector('[data-contract-symbol]');
  const leverageInput = root.querySelector('[data-contract-leverage]');
  const marginInput = root.querySelector('[data-contract-margin]');
  const tpInput = root.querySelector('[data-contract-tp]');
  const slInput = root.querySelector('[data-contract-sl]');
  const errorBox = root.querySelector('[data-contract-error]');
  const submit = root.querySelector('[data-contract-submit]');
  const currentMarket = () => markets.find((market) => market.symbol === symbolSelect.value) || firstMarket;
  const setText = (selector, value) => { const node = root.querySelector(selector); if (node) node.textContent = value; };
  const bookBody = root.querySelector('[data-contract-orderbook]');
  let chart = null;
  let chartInterval = Number(initialHistory?.interval) || 15;
  let chartRequest = 0;
  let bookRequest = 0;
  let lastBook = null;
  let lastCurvePrice = null;
  let gateFeed = null;

  function contractChartOverlays() {
    const currentSymbol = symbolSelect.value;
    const lines = [];
    const events = [];
    const closeText = {
      take_profit: '止盈', stop_loss: '止损', liquidation: '强平', manual: '平仓',
    };
    for (const position of open.filter((item) => item.symbol === currentSymbol)) {
      lines.push({ id: `entry-${position.id}`, price: position.entryPrice, kind: 'entry', label: `${sideLabel(position.side)}开仓 ${fmtPrice(position.entryPrice)}` });
      lines.push({ id: `liq-${position.id}`, price: position.liquidationPrice, kind: 'liquidation', label: `强平 ${fmtPrice(position.liquidationPrice)}` });
      if (position.takeProfitPrice) lines.push({ id: `tp-${position.id}`, price: position.takeProfitPrice, kind: 'takeProfit', label: `止盈 ${fmtPrice(position.takeProfitPrice)}` });
      if (position.stopLossPrice) lines.push({ id: `sl-${position.id}`, price: position.stopLossPrice, kind: 'stopLoss', label: `止损 ${fmtPrice(position.stopLossPrice)}` });
      events.push({
        id: `open-${position.id}`,
        time: position.createdAt,
        price: position.entryPrice,
        side: position.side === 'long' ? 'buy' : 'sell',
        kind: `open-${position.side}`,
        label: `开${position.side === 'long' ? '多' : '空'} ${fmtPrice(position.entryPrice)}`,
        title: `开${position.side === 'long' ? '多' : '空'} ${position.leverage}× @ ${fmtPrice(position.entryPrice)} · ${fmtTime(position.createdAt)} · 保证金 ${fmtUsdt(position.margin)} USDT`,
      });
    }
    for (const position of (data.history || history).filter((item) => item.symbol === currentSymbol)) {
      const openSide = position.side === 'long' ? 'buy' : 'sell';
      const closeSide = position.side === 'long' ? 'sell' : 'buy';
      const closeKind = Object.hasOwn(closeText, position.closeReason) ? position.closeReason : 'manual';
      events.push({
        id: `history-open-${position.id}`,
        time: position.createdAt,
        price: position.entryPrice,
        side: openSide,
        kind: `open-${position.side}`,
        label: `开${position.side === 'long' ? '多' : '空'} ${fmtPrice(position.entryPrice)}`,
        title: `开${position.side === 'long' ? '多' : '空'} ${position.leverage}× @ ${fmtPrice(position.entryPrice)} · ${fmtTime(position.createdAt)}`,
      });
      if (position.closedAt && position.closePrice) {
        events.push({
          id: `history-close-${position.id}`,
          time: position.closedAt,
          price: position.closePrice,
          side: closeSide,
          kind: closeKind,
          label: `${closeText[closeKind]} ${fmtPrice(position.closePrice)}`,
          color: closeKind === 'liquidation' ? '#e5485b' : undefined,
          title: `${closeText[closeKind]} ${position.side === 'long' ? '多' : '空'} ${position.leverage}× @ ${fmtPrice(position.closePrice)} · ${fmtTime(position.closedAt)} · 已实现 ${signedMoney(position.pnl)}`,
        });
      }
    }
    return { lines, events };
  }

  function startGateFeed() {
    gateFeed?.close();
    gateFeed = null;
    const pair = currentMarket()?.realtimePair;
    if (!pair) {
      delete page.dataset.gateStream;
      return;
    }
    gateFeed = openGateTicker(pair, {
      onStatus: (status) => { page.dataset.gateStream = status; },
      onTick: (tick) => {
        if (!ctx.isActive()) return;
        const price = Number(tick.last);
        if (!Number.isFinite(price) || price <= 0) return;
        const symbol = symbolSelect.value;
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
    });
  }

  function syncChartMeta(meta) {
    const interval = Number(meta?.interval) || chartInterval;
    const count = Number(meta?.candleCount ?? meta?.count ?? meta?.candles?.length) || 0;
    const live = Boolean(meta?.isLive);
    setText('[data-contract-chart-caption]', `K 线 · ${INTERVAL_TEXT[interval] || `${interval}m`} · ${count} 根${live ? ' · 实时同步中' : ' · 平台自建币种周期'}`);
    setText('[data-contract-chart-source]', chartSourceText(meta));
    root.querySelector('[data-contract-chart-live]')?.classList.toggle('is-live', live);
  }

  function mergeLiveMarkets() {
    for (const market of markets) {
      const latest = marketBySymbol(market.symbol);
      if (latest) Object.assign(market, latest);
    }
  }

  function syncMarketChrome(market) {
    root.querySelectorAll('[data-contract-pick]').forEach((button) => {
      const item = markets.find((candidate) => candidate.symbol === button.dataset.contractPick);
      if (!item) return;
      const priceNode = button.querySelector('b');
      const changeEl = button.querySelector('em');
      if (priceNode) priceNode.textContent = fmtPrice(item.price);
      if (changeEl) {
        const change = Number(item.change24hPct || 0);
        changeEl.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
        changeEl.className = changeTone(change);
      }
    });
    for (const option of symbolSelect.options) {
      const item = markets.find((candidate) => candidate.symbol === option.value);
      if (item) option.textContent = `${item.symbol} · ${fmtPrice(item.price)}`;
    }
    setText('[data-contract-chart-symbol]', market?.symbol || '—');
    setText('[data-contract-volume]', market?.volume24 != null ? fmtCompactUsd(market.volume24) : '—');
    setText('[data-contract-high]', market?.high24 != null ? fmtPrice(market.high24) : '—');
    setText('[data-contract-low]', market?.low24 != null ? fmtPrice(market.low24) : '—');
  }

  async function loadChart({ reset = false } = {}) {
    if (!chart) return;
    const request = ++chartRequest;
    const symbol = symbolSelect.value;
    const market = currentMarket();
    try {
      const response = await api(`/markets/${encodeURIComponent(symbol)}/history?points=120&interval=${chartInterval}${market?.isCustom === false ? '&fresh=1' : ''}`);
      if (request !== chartRequest || symbol !== symbolSelect.value || !ctx.isActive()) return;
        chart.setCandles(response.candles || [], { interval: chartInterval, reset });
        chart.setOverlays(contractChartOverlays());
       lastCurvePrice = null;
       syncChartMeta(response);
      const liveMarket = marketBySymbol(symbol);
      if (liveMarket) {
        Object.assign(market, liveMarket);
        syncPreview();
      }
    } catch (error) {
      if (request === chartRequest) setText('[data-contract-chart-caption]', `K 线暂时不可用：${error.message}`);
    }
  }

  async function loadOrderBook() {
    const request = ++bookRequest;
    const symbol = symbolSelect.value;
    try {
      const book = await api(`/markets/${encodeURIComponent(symbol)}/orderbook?limit=16`);
      if (request !== bookRequest || symbol !== symbolSelect.value || !ctx.isActive()) return;
      lastBook = book;
      bookBody.innerHTML = renderOrderBook(book, currentMarket());
    } catch (error) {
      if (request === bookRequest) {
        bookBody.innerHTML = `<div class="contract-book-empty">${icon('activity', 20)}<span>盘口暂时不可用</span></div>`;
      }
    }
  }

  function calculatePnlAt(price) {
    const market = currentMarket();
    const entry = Number(market?.price || 0);
    const margin = Number(marginInput.value) || 0;
    const leverage = Number(leverageInput.value) || 1;
    if (!entry || margin <= 0 || !Number.isFinite(price) || price <= 0) return null;
    const quantity = margin * leverage / entry;
    return (side === 'long' ? price - entry : entry - price) * quantity;
  }

  function syncProtectionEstimates() {
    for (const [input, selector] of [[tpInput, '[data-contract-tp-pnl]'], [slInput, '[data-contract-sl-pnl]']]) {
      const node = root.querySelector(selector);
      const pnl = calculatePnlAt(Number(input.value));
      if (!node) continue;
      const margin = Number(marginInput.value) || 0;
      const roi = pnl == null || margin <= 0 ? null : (pnl / margin) * 100;
      node.textContent = pnl == null ? '—' : `触发预估 ${pnl >= 0 ? '+' : '−'}${fmtUsdt(Math.abs(pnl), 2)} USDT · 收益率 ${roi >= 0 ? '+' : '−'}${Math.abs(roi).toFixed(2)}%`;
      node.className = `contract-estimate-pnl ${pnl == null ? '' : changeTone(pnl)}`;
    }
  }

  function syncPreview() {
    mergeLiveMarkets();
    const market = currentMarket();
    syncMarketChrome(market);
    const margin = Number(marginInput.value) || 0;
    const leverage = Number(leverageInput.value) || 1;
    setText('[data-contract-leverage-out]', `${leverage}×`);
    setText('[data-contract-notional]', margin > 0 ? `${fmtUsdt(margin * leverage)} USDT` : '—');
    const entry = Number(market?.price || 0);
    const distance = 1 / leverage - maintenance / 100;
    const liq = entry > 0 ? Math.max(0, side === 'long' ? entry * (1 - distance) : entry * (1 + distance)) : 0;
    setText('[data-contract-liq]', liq > 0 ? fmtPrice(liq) : '—');
    setText('[data-contract-liq-distance]', entry > 0 ? `${(Math.abs(entry - liq) / entry * 100).toFixed(2)}%` : '—');
    setText('[data-contract-margin-ratio]', `${(100 / leverage).toFixed(2)}%`);
    setText('[data-contract-price]', fmtPrice(entry));
    setText('[data-contract-symbol-label]', market?.symbol || '—');
    setText('[data-contract-symbol-name]', `${market?.name || ''} · 公开市场永续合约`);
    const heroCoin = root.querySelector('[data-gf-quote-coin]');
    if (heroCoin) heroCoin.innerHTML = coinMark(market?.asset || 'BTC', market?.tone, 'md');
    setText('[data-gf-quote-symbol]', market?.symbol || '—');
    setText('[data-gf-quote-name]', `${market?.name || ''} · USDT 永续合约`);
    setText('[data-gf-quote-price]', fmtPrice(entry));
    setText('[data-gf-quote-mark]', fmtPrice(entry));
    setText('[data-gf-quote-high]', market?.high24 != null ? fmtPrice(market.high24) : '—');
    setText('[data-gf-quote-low]', market?.low24 != null ? fmtPrice(market.low24) : '—');
    setText('[data-gf-quote-volume]', market?.volume24 != null ? fmtCompactUsd(market.volume24) : '—');
    const heroRoe = root.querySelector('[data-gf-quote-roe]');
    if (heroRoe) {
      heroRoe.textContent = roeText;
      heroRoe.className = roeTone;
    }
    const changeNode = root.querySelector('[data-contract-change]');
    if (changeNode) {
      const change = Number(market?.change24hPct || 0);
      changeNode.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}% 24H`;
      changeNode.className = changeTone(change);
    }
    const heroChange = root.querySelector('[data-gf-quote-change]');
    if (heroChange) {
      const change = Number(market?.change24hPct || 0);
      heroChange.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
      heroChange.className = changeTone(change);
    }
    const coinSlot = root.querySelector('[data-contract-symbol-coin]');
    if (coinSlot) coinSlot.innerHTML = coinMark(market?.asset || 'BTC', market?.tone, 'md');
    leverageInput.style.setProperty('--leverage-progress', `${((leverage - 1) / (maxLeverage - 1)) * 100}%`);
    root.querySelectorAll('[data-contract-leverage-preset]').forEach((button) => {
      button.classList.toggle('active', Number(button.dataset.contractLeveragePreset) === leverage);
    });
    root.querySelectorAll('[data-contract-pick]').forEach((button) => {
      button.classList.toggle('active', button.dataset.contractPick === symbolSelect.value);
    });
    submit.className = `btn ${side === 'long' ? 'btn-buy' : 'btn-sell'} btn-block contract-submit-pro`;
    submit.innerHTML = `${icon('contracts', 16)} 开仓${sideLabel(side)} ${escapeHtml(market?.asset || '')} · ${leverage}×`;
    syncProtectionEstimates();
  }

  root.querySelectorAll('[data-contract-pick]').forEach((button) => button.addEventListener('click', () => {
    if (symbolSelect.value === button.dataset.contractPick) return;
    symbolSelect.value = button.dataset.contractPick;
    errorBox.hidden = true;
    syncPreview();
    void loadChart({ reset: true });
    void loadOrderBook();
    lastCurvePrice = null;
    startGateFeed();
  }));
  root.querySelectorAll('[data-contract-side]').forEach((button) => button.addEventListener('click', () => {
    if (side !== button.dataset.contractSide) { tpInput.value = ''; slInput.value = ''; }
    side = button.dataset.contractSide;
    root.querySelectorAll('[data-contract-side]').forEach((node) => node.classList.toggle('active', node === button));
    errorBox.hidden = true;
    syncPreview();
  }));
  symbolSelect.addEventListener('change', () => {
    errorBox.hidden = true;
    syncPreview();
    void loadChart({ reset: true });
    void loadOrderBook();
    lastCurvePrice = null;
    startGateFeed();
  });
  [leverageInput, marginInput, tpInput, slInput].forEach((node) => node.addEventListener('input', () => { errorBox.hidden = true; syncPreview(); }));
  root.querySelectorAll('[data-contract-leverage-preset]').forEach((button) => button.addEventListener('click', () => {
    leverageInput.value = button.dataset.contractLeveragePreset;
    syncPreview();
  }));
  const setProtectionQuick = (kind, pct) => {
    const price = Number(currentMarket()?.price) || 0;
    if (price <= 0) return;
    const favorable = kind === 'tp' ? (side === 'long' ? 1 : -1) : (side === 'long' ? -1 : 1);
    const input = kind === 'tp' ? tpInput : slInput;
    input.value = inputPriceValue(price * (1 + favorable * pct / 100));
    errorBox.hidden = true;
    syncPreview();
  };
  root.querySelectorAll('[data-contract-tp-quick]').forEach((button) => button.addEventListener('click', () => {
    setProtectionQuick('tp', Number(button.dataset.contractTpQuick) || 0);
  }));
  root.querySelectorAll('[data-contract-sl-quick]').forEach((button) => button.addEventListener('click', () => {
    setProtectionQuick('sl', Number(button.dataset.contractSlQuick) || 0);
  }));
  root.querySelectorAll('[data-contract-protection-clear]').forEach((button) => button.addEventListener('click', () => {
    const input = button.dataset.contractProtectionClear === 'tp' ? tpInput : slInput;
    input.value = '';
    errorBox.hidden = true;
    syncPreview();
  }));
  root.querySelectorAll('[data-contract-margin-pct]').forEach((button) => button.addEventListener('click', () => {
    const available = Number(account.balance || 0);
    const pct = Number(button.dataset.contractMarginPct) || 0;
    marginInput.value = Math.floor(available * pct) / 100 ? String(Math.floor(available * pct) / 100) : '0';
    errorBox.hidden = true;
    syncPreview();
    marginInput.focus({ preventScroll: true });
  }));
  root.querySelector('[data-contract-wallet-available]').textContent = `${fmtUsdt(account.walletAvailable ?? 0)} USDT`;
  syncPreview();

  if (firstMarket) {
    chart = mountProChart(root.querySelector('[data-contract-chart]'), {
      candles: initialHistory?.candles || [],
      interval: chartInterval,
      symbol: firstMarket.symbol,
      label: firstMarket.name,
      onIntervalChange: async (minutes) => {
        const requestedSymbol = symbolSelect.value;
        const market = currentMarket();
        const response = await api(`/markets/${encodeURIComponent(requestedSymbol)}/history?points=120&interval=${minutes}${market?.isCustom === false ? '&fresh=1' : ''}`);
        if (requestedSymbol !== symbolSelect.value) throw new Error('交易对已切换');
        chartInterval = Number(response.interval) || minutes;
        lastCurvePrice = null;
        syncChartMeta(response);
        return response;
      },
      onError: (error) => setText('[data-contract-chart-caption]', `K 线暂时不可用：${error.message || '请稍后再试'}`),
    });
    syncChartMeta(initialHistory);
    chart.setOverlays(contractChartOverlays());
    startGateFeed();
    void loadOrderBook();

    const chartTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && ctx.isActive()) void loadChart();
    }, 5000);
    const bookTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && ctx.isActive()) void loadOrderBook();
    }, 4000);
    const unsubscribe = subscribe((event) => {
      if (!ctx.isActive() || (event.type !== 'prices' && event.type !== 'markets')) return;
      const live = marketBySymbol(symbolSelect.value);
      if (event.type === 'prices' && live && chart && Number(live.price) !== lastCurvePrice) {
        lastCurvePrice = Number(live.price);
        chart.pushPrice(lastCurvePrice);
      }
      syncPreview();
      if (lastBook) bookBody.innerHTML = renderOrderBook(lastBook, currentMarket());
    });
    ctx.cleanup(() => {
      window.clearInterval(chartTimer);
      window.clearInterval(bookTimer);
      gateFeed?.close();
      gateFeed = null;
      unsubscribe?.();
      chart?.destroy();
    });
  }

  openForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    const margin = Number(marginInput.value);
    const leverage = Number(leverageInput.value);
    const entry = Number(currentMarket()?.price || 0);
    const tp = Number(tpInput.value);
    const sl = Number(slInput.value);
    let problem = '';
    if (!Number.isFinite(margin) || margin < minMargin) problem = `保证金不得少于 ${fmtUsdt(minMargin)} USDT`;
    else if (margin > Number(account.balance || 0)) problem = '合约可用余额不足，请先划转保证金';
    else if (tpInput.value && (!Number.isFinite(tp) || tp <= 0 || (side === 'long' ? tp <= entry : tp >= entry))) problem = `止盈价应${side === 'long' ? '高于' : '低于'}当前价格`;
    else if (slInput.value && (!Number.isFinite(sl) || sl <= 0 || (side === 'long' ? sl >= entry : sl <= entry))) problem = `止损价应${side === 'long' ? '低于' : '高于'}当前价格`;
    if (problem) { errorBox.hidden = false; errorBox.textContent = problem; return; }
    const body = {
      symbol: symbolSelect.value, side, margin: marginInput.value, leverage,
      ...(tpInput.value ? { takeProfitPrice: tpInput.value } : {}),
      ...(slInput.value ? { stopLossPrice: slInput.value } : {}),
    };
    submit.disabled = true;
    try {
      await api('/contracts/positions', { method: 'POST', body });
      toast('合约仓位已开立，保证金已从可用余额占用', 'success');
      await ctx.refresh();
    } catch (error) { errorBox.hidden = false; errorBox.textContent = error.message; submit.disabled = false; }
  });

  root.querySelectorAll('[data-contract-close]').forEach((button) => button.addEventListener('click', async () => {
    const position = open.find((item) => String(item.id) === button.dataset.contractClose);
    if (!position) return;
    const accepted = await confirmDialog({
      title: '市价平仓确认', message: `将按当前标记价格平仓 ${position.symbol} ${sideLabel(position.side)} ${position.leverage}×，平仓后盈亏立即结算至合约账户。`,
      confirmLabel: '确认平仓', cancelLabel: '继续持有',
    });
    if (!accepted) return;
    button.disabled = true;
    try { await api(`/contracts/positions/${position.id}/close`, { method: 'POST' }); toast('市价平仓成功，盈亏已结算至合约账户', 'success'); await ctx.refresh(); }
    catch (error) { toast(error.message, 'error'); button.disabled = false; }
  }));

  root.querySelectorAll('[data-contract-edit-protection]').forEach((button) => button.addEventListener('click', () => {
    const position = open.find((item) => String(item.id) === button.dataset.contractEditProtection);
    if (position) protectionModal(position, async () => { await ctx.refresh(); });
  }));

  root.querySelectorAll('[data-contract-transfer]').forEach((button) => button.addEventListener('click', async () => {
    const amount = root.querySelector('[data-contract-transfer-amount]').value.trim();
    const direction = button.dataset.contractTransfer;
    if (!amount || Number(amount) <= 0) { toast('请输入大于 0 的划转金额', 'error'); return; }
    button.disabled = true;
    try { await api('/contracts/transfer', { method: 'POST', body: { direction, amount } }); toast(direction === 'in' ? '保证金已划入合约账户' : '保证金已划出至钱包', 'success'); await ctx.refresh(); }
    catch (error) { toast(error.message, 'error'); button.disabled = false; }
  }));

  const quickMarginInput = root.querySelector('[data-gf-quick-margin-amount]');
  root.querySelectorAll('[data-gf-quick-margin-action]').forEach((button) => button.addEventListener('click', async () => {
    const amount = quickMarginInput?.value.trim() || '';
    const direction = button.dataset.gfQuickMarginAction;
    if (!amount || Number(amount) <= 0) { toast('请输入大于 0 的划转金额', 'error'); quickMarginInput?.focus({ preventScroll: true }); return; }
    if (direction === 'in' && Number(amount) > Number(account.walletAvailable || 0)) { toast('钱包可用余额不足', 'error'); return; }
    if (direction === 'out' && Number(amount) > Number(account.balance || 0)) { toast('合约可用余额不足', 'error'); return; }
    button.disabled = true;
    try { await api('/contracts/transfer', { method: 'POST', body: { direction, amount } }); toast(direction === 'in' ? '保证金已划入合约账户' : '保证金已划出至钱包', 'success'); await ctx.refresh(); }
    catch (error) { toast(error.message, 'error'); button.disabled = false; }
  }));
}
