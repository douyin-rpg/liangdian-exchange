import { escapeHtml } from './format.js';
import { icon } from './icons.js';

export const CHART_INTERVALS = [1, 5, 15, 30, 60, 240, 1440];
const UP = '#1fd1a1';
const DOWN = '#ff5e6d';
const MA_COLORS = { 5: '#f5c84c', 10: '#5fa8ff', 30: '#b995ff' };
const MA_PERIODS = [5, 10, 30];
const LEVEL_COLORS = {
  entry: '#4f82ff',
  liquidation: '#e5485b',
  takeProfit: '#0ca77d',
  stopLoss: '#d98324',
  cost: '#b78b22',
  buy: '#0ca77d',
  sell: '#e5485b',
};
const EVENT_COLORS = { buy: '#0ca77d', sell: '#e5485b' };

function intervalLabel(minutes) {
  if (minutes === 1440) return '1D';
  if (minutes >= 60) return `${minutes / 60}H`;
  return `${minutes}m`;
}

function intervalTitle(minutes) {
  if (minutes === 1440) return '1 日';
  if (minutes >= 60) return `${minutes / 60} 小时`;
  return `${minutes} 分钟`;
}

function cleanCandles(candles) {
  if (!Array.isArray(candles)) return [];
  return candles
    .map((row) => ({
      ts: Number(row.ts), open: Number(row.open), high: Number(row.high),
      low: Number(row.low), close: Number(row.close), volume: Number(row.volume) || 0,
    }))
    .filter((row) => [row.ts, row.open, row.high, row.low, row.close].every(Number.isFinite))
    .sort((a, b) => a.ts - b.ts);
}

function compactNumber(value, price = false) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (!price && Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (!price && Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (!price && Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
  if (price) return priceText(n);
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function priceText(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : abs >= 0.0001 ? 6 : 8;
  return n.toLocaleString('en-US', { minimumFractionDigits: Math.min(digits, 2), maximumFractionDigits: digits });
}

function fullTime(ts, minutes) {
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '';
  const pad = (value) => String(value).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return minutes >= 1440 ? date : `${date} ${time}`;
}

function axisTime(ts, minutes, compact) {
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '';
  const pad = (value) => String(value).padStart(2, '0');
  if (minutes >= 1440) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (minutes >= 60) return compact ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function movingAverage(candles, period) {
  const result = Array(candles.length).fill(null);
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) result[i] = sum / period;
  }
  return result;
}

function niceStep(span, targetTicks) {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(2, targetTicks);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const residual = raw / magnitude;
  // Round the interval *up* so the requested number of ticks is an upper
  // bound. Rounding down could nearly double the count on a small price range
  // and make the right-hand scale collide with the last-price tag.
  const factor = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  return factor * magnitude;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function eventTimestamp(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n < 1e12 ? n * 1000 : n;
}

function levelTextWidth(text) {
  return Array.from(String(text)).reduce((sum, ch) => sum + (/[^\u0000-\u00ff]/.test(ch) ? 11.5 : 6.3), 16);
}

function chartIsFullscreen(host) {
  return document.fullscreenElement === host || host.classList.contains('is-chart-zoomed');
}

async function toggleChartFullscreen(host) {
  if (chartIsFullscreen(host)) {
    if (document.fullscreenElement === host) {
      try { await document.exitFullscreen(); } catch { /* ignore */ }
    }
    host.classList.remove('is-chart-zoomed');
    document.documentElement.classList.remove('chart-zoomed');
    try { screen.orientation?.unlock?.(); } catch { /* unsupported */ }
    document.dispatchEvent(new Event('fullscreenchange'));
    return;
  }
  let entered = false;
  if (typeof host.requestFullscreen === 'function') {
    try {
      await host.requestFullscreen();
      entered = true;
    } catch { /* use the fixed full-viewport fallback below */ }
  }
  if (!entered && document.fullscreenElement !== host) {
    host.classList.add('is-chart-zoomed');
    document.documentElement.classList.add('chart-zoomed');
    document.dispatchEvent(new Event('fullscreenchange'));
  }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* desktop / browser policy */ }
}

function buildToolbar(intervals, interval) {
  return `
    <div class="pro-chart-toolbar">
      <div class="pro-chart-tf" role="tablist" aria-label="K 线周期">
        ${intervals.map((minutes) => `<button type="button" role="tab" data-pro-interval="${minutes}" class="${minutes === interval ? 'is-active' : ''}" aria-selected="${minutes === interval ? 'true' : 'false'}">${intervalLabel(minutes)}</button>`).join('')}
      </div>
      <div class="pro-chart-indicators" aria-label="技术指标">
        ${MA_PERIODS.map((period) => `<button type="button" class="is-active ma-${period}" data-pro-ma="${period}" aria-pressed="true"><i style="background:${MA_COLORS[period]}"></i>MA${period}<span data-pro-ma-value="${period}"></span></button>`).join('')}
        <button type="button" class="is-active pro-chart-volume-toggle" data-pro-volume aria-pressed="true"><i style="background:#7d8da5"></i>VOL</button>
      </div>
      <div class="pro-chart-tools">
        <span class="pro-chart-status" data-pro-status>滚轮缩放 · 拖动平移</span>
        <button type="button" class="pro-chart-icon-btn" data-pro-action="reset" aria-label="重置图表" title="重置图表">${icon('refresh', 15)}</button>
        <button type="button" class="pro-chart-icon-btn pro-chart-fullscreen-btn" data-pro-action="fullscreen" aria-label="全屏图表" title="全屏图表">${icon('maximize', 15)}<span class="pro-chart-fs-label">全屏看盘</span></button>
      </div>
    </div>
    <div class="pro-chart-legend" data-pro-legend></div>
    <div class="pro-chart-main" data-pro-main tabindex="0" aria-label="交互式 K 线图">
      <div class="pro-chart-svg" data-pro-svg></div>
      <div class="pro-chart-overlay" data-pro-overlay hidden>
        <span class="pro-chart-cross-x" data-pro-cross-x></span>
        <span class="pro-chart-cross-y" data-pro-cross-y></span>
        <span class="pro-chart-price-tag" data-pro-price-tag></span>
        <span class="pro-chart-time-tag" data-pro-time-tag></span>
        <div class="pro-chart-tooltip" data-pro-tooltip></div>
      </div>
      <div class="pro-chart-empty" data-pro-empty hidden>暂无 K 线数据</div>
    </div>`;
}

/**
 * Mount an interactive, dependency-free candlestick chart.
 * Supports interval switching, moving averages, crosshair/OHLC tooltip, wheel
 * zoom, drag pan, keyboard navigation, reset and fullscreen.
 */
export function mountProChart(host, options = {}) {
  const intervals = Array.isArray(options.intervals) && options.intervals.length
    ? options.intervals : CHART_INTERVALS;
  let state = {
    candles: cleanCandles(options.candles),
    interval: Number(options.interval) || 15,
    viewCount: 0,
    viewStart: 0,
    showMA: { 5: true, 10: true, 30: true },
    showVolume: true,
    hoverIndex: null,
    loading: false,
    lines: Array.isArray(options.lines) ? options.lines.slice() : [],
    events: Array.isArray(options.events) ? options.events.slice() : [],
  };
  let alive = true;
  let geometry = null;
  let drag = null;
  const touchPointers = new Map();
  let pinch = null;
  let lastWidth = 0;
  let hoverPointer = { x: 0, y: 0 };
  let resizeFrame = 0;

  host.classList.add('pro-chart');
  host.innerHTML = buildToolbar(intervals, state.interval);
  const dom = {
    tf: host.querySelector('.pro-chart-tf'),
    indicators: host.querySelector('.pro-chart-indicators'),
    legend: host.querySelector('[data-pro-legend]'),
    main: host.querySelector('[data-pro-main]'),
    svg: host.querySelector('[data-pro-svg]'),
    overlay: host.querySelector('[data-pro-overlay]'),
    crossX: host.querySelector('[data-pro-cross-x]'),
    crossY: host.querySelector('[data-pro-cross-y]'),
    priceTag: host.querySelector('[data-pro-price-tag]'),
    timeTag: host.querySelector('[data-pro-time-tag]'),
    tooltip: host.querySelector('[data-pro-tooltip]'),
    status: host.querySelector('[data-pro-status]'),
    empty: host.querySelector('[data-pro-empty]'),
  };

  function defaultViewCount(width, length) {
    const preferred = width < 540 ? 56 : 112;
    return Math.max(1, Math.min(length, preferred));
  }

  function fixView(reset = false, previousLength = state.candles.length) {
    const length = state.candles.length;
    if (!length) {
      state.viewCount = 0;
      state.viewStart = 0;
      return;
    }
    const wasAtRight = state.viewStart + state.viewCount >= previousLength - 1;
    if (reset || !state.viewCount) {
      state.viewCount = defaultViewCount(host.clientWidth || window.innerWidth, length);
      state.viewStart = Math.max(0, length - state.viewCount);
      return;
    }
    state.viewCount = clamp(state.viewCount, Math.min(12, length), length);
    if (wasAtRight) state.viewStart = Math.max(0, length - state.viewCount);
    state.viewStart = clamp(state.viewStart, 0, Math.max(0, length - state.viewCount));
  }

  function updateEmpty() {
    dom.empty.hidden = state.candles.length > 0;
    dom.svg.style.opacity = state.candles.length ? '1' : '0';
  }

  function hoveredRow() {
    if (state.hoverIndex == null) return state.candles[state.candles.length - 1] || null;
    return state.candles[state.hoverIndex] || null;
  }

  function updateLegend() {
    const row = hoveredRow();
    if (!row) {
      dom.legend.innerHTML = '<span class="pro-chart-legend-empty">等待行情数据…</span>';
      for (const period of MA_PERIODS) {
        const el = host.querySelector(`[data-pro-ma-value="${period}"]`);
        if (el) el.textContent = '';
      }
      return;
    }
    const index = state.hoverIndex == null ? state.candles.length - 1 : state.hoverIndex;
    const previous = state.candles[index - 1] || row;
    const change = (row.close - previous.close) / previous.close * 100;
    const tone = change >= 0 ? 'up' : 'down';
    dom.legend.innerHTML = `
      <span class="pro-chart-legend-time">${escapeHtml(fullTime(row.ts, state.interval))}</span>
      <span>开 <b>${priceText(row.open)}</b></span>
      <span>高 <b>${priceText(row.high)}</b></span>
      <span>低 <b>${priceText(row.low)}</b></span>
      <span>收 <b>${priceText(row.close)}</b></span>
      <span class="${tone}">${change >= 0 ? '+' : ''}${change.toFixed(2)}%</span>
      ${state.showVolume ? `<span class="pro-chart-legend-vol">成交量 <b>${compactNumber(row.volume)}</b></span>` : ''}`;
    for (const period of MA_PERIODS) {
      const values = movingAverage(state.candles, period);
      const el = host.querySelector(`[data-pro-ma-value="${period}"]`);
      if (el) el.textContent = state.showMA[period] && values[index] != null ? ` ${priceText(values[index])}` : '';
    }
  }

  function eventIndexForTime(time) {
    const candles = state.candles;
    if (!candles.length) return null;
    const ts = eventTimestamp(time);
    if (ts == null) return null;
    const first = candles[0].ts;
    const last = candles[candles.length - 1].ts;
    const intervalMs = Math.max(1, state.interval) * 60_000;
    // Markers outside the loaded candle range must not be pinned to the first
    // or last candle: that would move an old trade to a wrong time.
    if (ts < first - intervalMs || ts > last + intervalMs) return null;
    let lo = 0;
    let hi = candles.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (candles[mid].ts <= ts) lo = mid + 1;
      else hi = mid;
    }
    return clamp(lo - 1, 0, candles.length - 1);
  }

  function renderSvg() {
    updateEmpty();
    if (!state.candles.length) {
      dom.svg.innerHTML = '';
      geometry = null;
      updateLegend();
      return;
    }
    const width = Math.max(288, Math.round(host.clientWidth || window.innerWidth - 24));
    const immersed = chartIsFullscreen(host);
    const height = Math.max(250, immersed
      ? Math.round(window.innerHeight - (window.innerHeight < 520 ? 110 : 88))
      : Number(options.height) || (width < 540 ? 320 : 430));
    lastWidth = width;
    const left = 6;
    const right = width < 440 ? 64 : 66;
    const top = 10;
    const bottom = 22;
    const plotWidth = Math.max(80, width - left - right);
    const totalHeight = height;
    const volumeHeight = state.showVolume ? Math.max(28, Math.round(totalHeight * 0.13)) : 0;
    const plotBottom = totalHeight - bottom - volumeHeight - (state.showVolume ? 15 : 0);
    const volumeBottom = totalHeight - bottom;
    const volumeTop = volumeBottom - volumeHeight;
    const plotHeight = Math.max(80, plotBottom - top);

    fixView(false);
    const start = state.viewStart;
    const count = state.viewCount;
    const end = Math.min(state.candles.length, start + count);
    const visible = state.candles.slice(start, end);
    const slot = plotWidth / Math.max(1, visible.length);
    const bodyWidth = clamp(slot * 0.64, 1.2, width < 540 ? 8 : 11);
    const maValues = {};
    for (const period of MA_PERIODS) maValues[period] = movingAverage(state.candles, period);

    let maxPrice = -Infinity;
    let minPrice = Infinity;
    for (const row of visible) { maxPrice = Math.max(maxPrice, row.high); minPrice = Math.min(minPrice, row.low); }
    for (const period of MA_PERIODS) {
      if (!state.showMA[period]) continue;
      for (let i = start; i < end; i += 1) {
        if (maValues[period][i] != null) {
          maxPrice = Math.max(maxPrice, maValues[period][i]);
          minPrice = Math.min(minPrice, maValues[period][i]);
        }
      }
    }
    const rawSpan = Math.max(maxPrice - minPrice, Math.abs(maxPrice) * 0.003, 1e-9);
    maxPrice += rawSpan * 0.12;
    minPrice -= rawSpan * 0.12;
    const span = maxPrice - minPrice;
    const yOf = (price) => top + (1 - (price - minPrice) / span) * plotHeight;
    const xOf = (index) => left + ((index - start + 0.5) / Math.max(1, count)) * plotWidth;
    const maxVolume = Math.max(...visible.map((row) => row.volume), 0);
    const volumeY = (volume) => volumeTop + volumeHeight - (maxVolume > 0 ? (volume / maxVolume) * volumeHeight : 0);

    geometry = { width, height, left, right, top, bottom, plotWidth, plotBottom, volumeTop, volumeBottom, plotHeight, start, count, slot, yOf, xOf, visible };

    const grid = [];
    const ticks = [];
    const step = niceStep(span, width < 440 ? 4 : 6);
    const tickStart = Math.ceil(minPrice / step) * step;
    const lastTagTop = clamp(yOf(state.candles[state.candles.length - 1].close) - 8, top, plotBottom - 16);
    const hoverIsVisible = state.hoverIndex != null && state.hoverIndex >= start && state.hoverIndex < end;
    const hoverTagTop = hoverIsVisible
      ? clamp(yOf(state.candles[state.hoverIndex].close) - 9, top, plotBottom - 18)
      : null;
    for (let price = tickStart, guard = 0; price <= maxPrice + step * 0.01 && guard < 16; price += step, guard += 1) {
      const y = yOf(price);
      grid.push(`<line class="pro-grid-line" x1="${left}" y1="${y.toFixed(2)}" x2="${(left + plotWidth).toFixed(2)}" y2="${y.toFixed(2)}"/>`);
      // Price tags share the same right gutter as the scale. Hide only the
      // scale labels the active tag covers instead of stacking numbers on
      // top of one another.
      const hiddenByLast = Math.abs(y - (lastTagTop + 8.5)) < 15;
      const hiddenByHover = hoverTagTop != null && Math.abs(y - (hoverTagTop + 9)) < 15;
      if (!hiddenByLast && !hiddenByHover) {
        ticks.push(`<text class="pro-axis-text" x="${(left + plotWidth + 7).toFixed(1)}" y="${(y + 3.2).toFixed(1)}">${priceText(price)}</text>`);
      }
    }
    const verticalCount = width < 440 ? 3 : 5;
    for (let i = 0; i < verticalCount; i += 1) {
      const index = Math.round(start + ((end - 1 - start) * i) / Math.max(1, verticalCount - 1));
      const x = xOf(index);
      const anchor = i === 0 ? 'start' : i === verticalCount - 1 ? 'end' : 'middle';
      grid.push(`<line class="pro-grid-line pro-grid-v" x1="${x.toFixed(2)}" y1="${top}" x2="${x.toFixed(2)}" y2="${volumeBottom}"/>`);
      ticks.push(`<text class="pro-axis-text" x="${x.toFixed(1)}" y="${(totalHeight - 6).toFixed(1)}" text-anchor="${anchor}">${axisTime(visible[index - start].ts, state.interval, width < 440)}</text>`);
    }

    const parts = [];
    for (let i = 0; i < visible.length; i += 1) {
      const row = visible[i];
      const x = xOf(start + i);
      const up = row.close >= row.open;
      const color = up ? UP : DOWN;
      const yOpen = yOf(row.open);
      const yClose = yOf(row.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(1.15, Math.abs(yClose - yOpen));
      parts.push(`<line class="pro-wick ${up ? 'is-up' : 'is-down'}" x1="${x.toFixed(2)}" y1="${yOf(row.high).toFixed(2)}" x2="${x.toFixed(2)}" y2="${yOf(row.low).toFixed(2)}" stroke="${color}"/>`);
      parts.push(`<rect class="pro-body ${up ? 'is-up' : 'is-down'}" x="${(x - bodyWidth / 2).toFixed(2)}" y="${bodyTop.toFixed(2)}" width="${bodyWidth.toFixed(2)}" height="${bodyHeight.toFixed(2)}" fill="${color}" rx="${Math.min(1.2, bodyWidth / 3).toFixed(1)}"/>`);
      if (state.showVolume && maxVolume > 0 && row.volume > 0) {
        const topVol = volumeY(row.volume);
        parts.push(`<rect class="pro-volume ${up ? 'is-up' : 'is-down'}" x="${(x - bodyWidth / 2).toFixed(2)}" y="${topVol.toFixed(2)}" width="${bodyWidth.toFixed(2)}" height="${Math.max(1, volumeBottom - topVol).toFixed(2)}" fill="${color}"/>`);
      }
    }

    const maLines = [];
    for (const period of MA_PERIODS) {
      if (!state.showMA[period]) continue;
      let d = '';
      let pen = false;
      for (let i = start; i < end; i += 1) {
        const value = maValues[period][i];
        if (value == null) { pen = false; continue; }
        const x = xOf(i);
        const y = yOf(value);
        d += `${pen ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
        pen = true;
      }
      if (d) maLines.push(`<path class="pro-ma" d="${d}" stroke="${MA_COLORS[period]}" data-ma-period="${period}"/>`);
    }

    const last = state.candles[state.candles.length - 1];
    const lastUp = last.close >= last.open;
    const lastColor = lastUp ? UP : DOWN;
    const lastY = yOf(last.close).toFixed(2);
    const lastLabelY = clamp(yOf(last.close) - 8, top + 9, plotBottom - 4);

    // Price levels (entry, TP, SL, liquidation and spot cost basis). These
    // stay on the chart at a fixed price; off-screen levels are deliberately
    // omitted rather than squashing the candles to an extreme price.
    const levelSvg = [];
    const placedLevels = [];
    const visibleLevels = (state.lines || [])
      .map((line, index) => ({ ...line, _index: index, _price: Number(line.price) }))
      .filter((line) => Number.isFinite(line._price) && line._price > 0)
      .map((line) => ({ ...line, _y: yOf(line._price) }))
      .filter((line) => line._y >= top - 0.5 && line._y <= plotBottom + 0.5)
      .sort((a, b) => a._y - b._y);
    for (const level of visibleLevels) {
      const color = level.color || LEVEL_COLORS[level.kind] || '#4f82ff';
      const text = String(level.label || '');
      const boxWidth = Math.max(52, Math.min(plotWidth - 16, levelTextWidth(text || '—')));
      let labelY = clamp(level._y - 18, top + 1, plotBottom - 19);
      if (placedLevels.some((box) => labelY < box.bottom + 3 && labelY + 18 > box.top)) {
        labelY = clamp(level._y + 3, top + 1, plotBottom - 19);
      }
      if (placedLevels.some((box) => labelY < box.bottom + 3 && labelY + 18 > box.top)) {
        labelY = clamp(labelY + 21, top + 1, plotBottom - 19);
      }
      placedLevels.push({ top: labelY, bottom: labelY + 18 });
      const safeId = escapeHtml(level.id || level.kind || `level-${level._index}`);
      levelSvg.push(`<g class="pro-level pro-level-${escapeHtml(level.kind || 'line')}" data-pro-level="${safeId}">
        <line x1="${left}" y1="${level._y.toFixed(2)}" x2="${(left + plotWidth).toFixed(2)}" y2="${level._y.toFixed(2)}" stroke="${color}" stroke-width="1" ${level.solid ? '' : 'stroke-dasharray="6 4"'}/>
        <rect x="${(left + 3).toFixed(2)}" y="${labelY.toFixed(2)}" width="${boxWidth.toFixed(2)}" height="18" rx="4" fill="#ffffff" fill-opacity=".94" stroke="${color}" stroke-opacity=".45"/>
        <text x="${(left + 10).toFixed(2)}" y="${(labelY + 12.3).toFixed(2)}" fill="${color}" font-size="10.5" font-weight="700">${escapeHtml(text)}</text>
      </g>`);
    }

    // User execution/operation markers. We only show events whose bucket
    // actually belongs to the loaded candle series. Each badge is positioned
    // at the event price and repeats the price in its label.
    const eventSvg = [];
    const usedEventBoxes = [];
    const visibleEvents = (state.events || [])
      .map((event, index) => {
        const idx = eventIndexForTime(event.time);
        const price = Number(event.price);
        return { ...event, _index: index, _idx: idx, _price: price };
      })
      .filter((event) => event._idx != null && event._idx >= start && event._idx < end && Number.isFinite(event._price))
      .sort((a, b) => a._idx - b._idx || eventTimestamp(a.time) - eventTimestamp(b.time));
    for (const event of visibleEvents) {
      const side = event.side === 'sell' ? 'sell' : 'buy';
      const baseY = clamp(yOf(event._price), top + 3, plotBottom - 3);
      const raw = String(event.label || `${side === 'buy' ? 'B' : 'S'} ${priceText(event._price)}`);
      const width = Math.max(28, levelTextWidth(raw) + 2);
      let bx = clamp(xOf(event._idx) - width / 2, left + 1, left + plotWidth - width - 1);
      let by = clamp(baseY + (side === 'buy' ? 9 : -27), top + 1, plotBottom - 19);
      let attempt = 0;
      while (usedEventBoxes.some((box) => bx < box.x + box.w + 2 && bx + width + 2 > box.x && by < box.y + box.h + 2 && by + 20 > box.y) && attempt < 10) {
        attempt += 1;
        by = clamp(by + (side === 'buy' ? 21 : -21), top + 1, plotBottom - 19);
        if (attempt % 3 === 0) bx = clamp(bx + (attempt % 2 ? 18 : -18), left + 1, left + plotWidth - width - 1);
      }
      usedEventBoxes.push({ x: bx, y: by, w: width, h: 19 });
      const color = event.color || EVENT_COLORS[side] || (side === 'buy' ? EVENT_COLORS.buy : EVENT_COLORS.sell);
      const title = event.title || `${raw} · ${fullTime(event.time, 1)}`;
      eventSvg.push(`<g class="pro-event pro-event-${side} ${event.kind ? `pro-event-${escapeHtml(event.kind)}` : ''}" data-pro-event="${escapeHtml(event.id || `event-${event._index}`)}" data-pro-event-index="${event._idx}">
        <title>${escapeHtml(title)}</title>
        <line x1="${xOf(event._idx).toFixed(2)}" y1="${baseY.toFixed(2)}" x2="${xOf(event._idx).toFixed(2)}" y2="${(side === 'buy' ? by : by + 19).toFixed(2)}" stroke="${color}" stroke-opacity=".55"/>
        <circle cx="${xOf(event._idx).toFixed(2)}" cy="${baseY.toFixed(2)}" r="2" fill="${color}"/>
        <rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${width.toFixed(2)}" height="19" rx="5" fill="${color}"/>
        <text x="${(bx + width / 2).toFixed(2)}" y="${(by + 13).toFixed(2)}" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="800">${escapeHtml(raw)}</text>
      </g>`);
    }

    const watermark = `<text class="pro-watermark" x="${(left + plotWidth / 2).toFixed(1)}" y="${(top + plotHeight / 2).toFixed(1)}" text-anchor="middle">${escapeHtml(options.symbol || '')} · ${intervalLabel(state.interval)}</text>`;
    dom.svg.innerHTML = `<svg class="pro-chart-svg" viewBox="0 0 ${width} ${totalHeight}" width="${width}" height="${totalHeight}" role="img" aria-label="${escapeHtml(options.label || 'K 线图')}">
      ${watermark}
      ${grid.join('')}
      <line class="pro-last-line" x1="${left}" y1="${lastY}" x2="${(left + plotWidth).toFixed(2)}" y2="${lastY}" stroke="${lastColor}" stroke-dasharray="4 5"/>
      ${state.showVolume ? `<line class="pro-volume-top" x1="${left}" y1="${volumeTop.toFixed(2)}" x2="${(left + plotWidth).toFixed(2)}" y2="${volumeTop.toFixed(2)}"/>` : ''}
      ${parts.join('')}
      ${maLines.join('')}
      ${levelSvg.join('')}
      ${eventSvg.join('')}
      <rect class="pro-last-tag" x="${(left + plotWidth + 2).toFixed(2)}" y="${(clamp(yOf(last.close) - 8, top, plotBottom - 16)).toFixed(2)}" width="${width - left - plotWidth - 4}" height="17" rx="3" fill="${lastColor}"/>
      <text class="pro-last-tag-text" x="${(left + plotWidth + 2 + (width - left - plotWidth - 4) / 2).toFixed(1)}" y="${(clamp(yOf(last.close) - 8, top, plotBottom - 16) + 12.1).toFixed(1)}" text-anchor="middle">${priceText(last.close)}</text>
      ${ticks.join('')}
      ${state.hoverIndex != null && state.hoverIndex >= start && state.hoverIndex < end
        ? `<line class="pro-hover-line" x1="${xOf(state.hoverIndex).toFixed(2)}" y1="${top}" x2="${xOf(state.hoverIndex).toFixed(2)}" y2="${volumeBottom}"/>` : ''}
    </svg>`;
    dom.status.textContent = `${state.viewCount} 根 · ${width < 540 ? '双指缩放 · 单指平移' : '滚轮缩放 · 拖动平移'}`;
    updateLegend();
    positionOverlay();
  }

  function hideOverlay() {
    dom.overlay.hidden = true;
    dom.overlay.classList.remove('is-visible');
    state.hoverIndex = null;
    if (dom.svg.querySelector('.pro-hover-line')) renderSvg();
    else updateLegend();
  }

  function setHoverIndex(index) {
    if (!state.candles.length) return;
    const next = clamp(index, state.viewStart, Math.min(state.candles.length - 1, state.viewStart + state.viewCount - 1));
    if (next === state.hoverIndex) return;
    state.hoverIndex = next;
    renderSvg();
  }

  function positionOverlay() {
    if (!geometry || state.hoverIndex == null) return;
    const { width, height, left, top, plotWidth, plotBottom, start, count } = geometry;
    const row = state.candles[state.hoverIndex];
    if (!row) return;
    const x = geometry.xOf(state.hoverIndex);
    const y = geometry.yOf(row.close);
    dom.overlay.hidden = false;
    dom.overlay.classList.add('is-visible');
    dom.crossX.style.left = `${x}px`;
    dom.crossX.style.top = `${top}px`;
    dom.crossX.style.height = `${geometry.volumeBottom - top}px`;
    dom.crossY.style.top = `${y}px`;
    dom.crossY.style.left = `${left}px`;
    dom.crossY.style.width = `${plotWidth}px`;
    dom.priceTag.style.top = `${clamp(y - 9, top, plotBottom - 18)}px`;
    dom.timeTag.style.left = `${clamp(x - 39, left, left + plotWidth - 78)}px`;
    dom.timeTag.textContent = fullTime(row.ts, state.interval);
    dom.priceTag.textContent = priceText(row.close);
    dom.priceTag.className = `pro-chart-price-tag ${row.close >= row.open ? 'is-up' : 'is-down'}`;
    const prev = state.candles[state.hoverIndex - 1] || row;
    const change = prev.close ? ((row.close - prev.close) / prev.close * 100) : 0;
    const hitEvents = (state.events || []).filter((event) => eventIndexForTime(event.time) === state.hoverIndex);
    const eventHtml = hitEvents.length
      ? `<div class="pro-tooltip-events"><span>交易操作</span>${hitEvents.map((event) => `<b class="${event.side === 'sell' ? 'down' : 'up'}">${escapeHtml(event.label || event.title || '操作')}</b>`).join('')}</div>`
      : '';
    dom.tooltip.innerHTML = `<div class="pro-tooltip-time">${escapeHtml(fullTime(row.ts, state.interval))}</div>
      <div><span>开</span><b>${priceText(row.open)}</b></div>
      <div><span>高</span><b>${priceText(row.high)}</b></div>
      <div><span>低</span><b>${priceText(row.low)}</b></div>
      <div><span>收</span><b>${priceText(row.close)}</b></div>
      <div><span>涨跌</span><b class="${change >= 0 ? 'up' : 'down'}">${change >= 0 ? '+' : ''}${change.toFixed(2)}%</b></div>
      <div><span>成交量</span><b>${compactNumber(row.volume)}</b></div>
      ${eventHtml}`;
    const tipWidth = 166;
    const onLeft = x > left + plotWidth - tipWidth - 12;
    dom.tooltip.style.left = `${onLeft ? Math.max(left + 2, x - tipWidth - 14) : x + 14}px`;
    dom.tooltip.style.top = `${Math.max(top + 8, Math.min(y - 34, geometry.plotBottom - 178))}px`;
    dom.overlay.style.height = `${height}px`;
    dom.overlay.style.width = `${width}px`;
  }

  function pointerIndex(event) {
    if (!geometry) return null;
    const rect = dom.main.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (x < geometry.left || x > geometry.left + geometry.plotWidth) return null;
    const slot = geometry.plotWidth / Math.max(1, geometry.count);
    return clamp(geometry.start + Math.floor((x - geometry.left) / slot), geometry.start, geometry.start + geometry.count - 1);
  }

  function zoom(factor, anchorIndex = null) {
    if (!state.candles.length) return;
    const length = state.candles.length;
    const oldCount = state.viewCount;
    const nextCount = clamp(Math.round(oldCount * factor), Math.min(12, length), length);
    if (nextCount === oldCount) return;
    const anchor = anchorIndex ?? (state.viewStart + state.viewCount - 1);
    const ratio = oldCount > 1 ? (anchor - state.viewStart) / (oldCount - 1) : 1;
    state.viewCount = nextCount;
    state.viewStart = clamp(Math.round(anchor - ratio * (nextCount - 1)), 0, Math.max(0, length - nextCount));
    state.hoverIndex = state.hoverIndex == null ? null : clamp(state.hoverIndex, state.viewStart, state.viewStart + nextCount - 1);
    renderSvg();
  }

  function resetView() {
    state.viewCount = 0;
    state.viewStart = state.candles.length;
    state.hoverIndex = null;
    fixView(true);
    renderSvg();
  }

  async function selectInterval(minutes) {
    if (state.loading || minutes === state.interval) return;
    if (!intervals.includes(minutes)) return;
    if (typeof options.onIntervalChange !== 'function') return;
    const previous = state.interval;
    state.loading = true;
    host.classList.add('is-loading');
    for (const button of dom.tf.querySelectorAll('[data-pro-interval]')) button.classList.toggle('is-loading', Number(button.dataset.proInterval) === minutes);
    try {
      const result = await options.onIntervalChange(minutes);
      if (!alive) return;
      const candles = Array.isArray(result) ? result : result?.candles;
      if (!Array.isArray(candles)) throw new Error('invalid candles');
      state.interval = minutes;
      state.candles = cleanCandles(candles);
      state.loading = false;
      host.classList.remove('is-loading');
      state.hoverIndex = null;
      syncButtons();
      resetView();
    } catch (error) {
      if (!alive) return;
      state.loading = false;
      host.classList.remove('is-loading');
      state.interval = previous;
      syncButtons();
      options.onError?.(error);
    } finally {
      for (const button of dom.tf.querySelectorAll('[data-pro-interval]')) button.classList.remove('is-loading');
    }
  }

  function syncButtons() {
    for (const button of dom.tf.querySelectorAll('[data-pro-interval]')) {
      const active = Number(button.dataset.proInterval) === state.interval;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    }
    for (const button of dom.indicators.querySelectorAll('[data-pro-ma]')) {
      const active = Boolean(state.showMA[Number(button.dataset.proMa)]);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    for (const button of dom.indicators.querySelectorAll('[data-pro-volume]')) {
      button.classList.toggle('is-active', state.showVolume);
      button.setAttribute('aria-pressed', String(state.showVolume));
    }
  }

  function onToolbarClick(event) {
    const tf = event.target.closest?.('[data-pro-interval]');
    if (tf) { selectInterval(Number(tf.dataset.proInterval)); return; }
    const ma = event.target.closest?.('[data-pro-ma]');
    if (ma) {
      const period = Number(ma.dataset.proMa);
      state.showMA[period] = !state.showMA[period];
      syncButtons();
      renderSvg();
      return;
    }
    if (event.target.closest?.('[data-pro-volume]')) {
      state.showVolume = !state.showVolume;
      syncButtons();
      renderSvg();
      return;
    }
    const action = event.target.closest?.('[data-pro-action]')?.dataset.proAction;
    if (action === 'reset') resetView();
    if (action === 'fullscreen') void toggleChartFullscreen(host);
  }

  function onPointerMove(event) {
    if (state.loading) return;
    if (event.pointerType === 'touch') {
      if (!touchPointers.has(event.pointerId)) return;
      touchPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
      if (pinch && touchPointers.size >= 2) {
        movePinch();
        return;
      }
      if (drag) {
        const dx = event.clientX - drag.clientX;
        if (Math.abs(dx) > 6) drag.moved = true;
        if (drag.moved) {
          const slots = Math.round(-dx / geometry.slot);
          const nextStart = clamp(drag.start + slots, 0, Math.max(0, state.candles.length - state.viewCount));
          if (nextStart !== state.viewStart) {
            state.viewStart = nextStart;
            state.hoverIndex = null;
            renderSvg();
          }
        }
      }
      return;
    }
    if (drag) {
      const dx = event.clientX - drag.clientX;
      const slots = Math.round(-dx / geometry.slot);
      const nextStart = clamp(drag.start + slots, 0, Math.max(0, state.candles.length - state.viewCount));
      if (nextStart !== state.viewStart) {
        state.viewStart = nextStart;
        state.hoverIndex = null;
        renderSvg();
      }
      return;
    }
    const index = pointerIndex(event);
    if (index == null) { if (state.hoverIndex != null) hideOverlay(); return; }
    setHoverIndex(index);
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    if (!geometry || state.loading) return;
    if (event.pointerType === 'touch') {
      touchPointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
      try { dom.main.setPointerCapture?.(event.pointerId); } catch { /* pointer capture is optional */ }
      if (touchPointers.size === 1) {
        pinch = null;
        drag = { clientX: event.clientX, start: state.viewStart, moved: false, downAt: Date.now() };
      } else if (touchPointers.size === 2) {
        startPinch();
      }
      return;
    }
    drag = { clientX: event.clientX, start: state.viewStart, moved: false };
    try { dom.main.setPointerCapture?.(event.pointerId); } catch { /* pointer capture is optional */ }
    dom.main.classList.add('is-dragging');
  }

  function touchAnchorIndex(clientX) {
    if (!geometry) return state.viewStart + state.viewCount / 2;
    const rect = dom.main.getBoundingClientRect();
    return state.viewStart + ((clientX - rect.left - geometry.left) / geometry.plotWidth) * state.viewCount - 0.5;
  }

  function startPinch() {
    const points = [...touchPointers.values()].slice(0, 2);
    if (points.length < 2 || !geometry) return;
    const [a, b] = points;
    const midX = (a.clientX + b.clientX) / 2;
    pinch = {
      startDistance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      startCount: state.viewCount,
      anchorIndex: touchAnchorIndex(midX),
    };
    drag = null;
    dom.main.classList.remove('is-dragging');
    dom.main.classList.add('is-pinching');
    state.hoverIndex = null;
    dom.overlay.hidden = true;
    dom.overlay.classList.remove('is-visible');
  }

  function movePinch() {
    if (!pinch || !geometry) return;
    const points = [...touchPointers.values()].slice(0, 2);
    if (points.length < 2) return;
    const [a, b] = points;
    const distance = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
    const midX = (a.clientX + b.clientX) / 2;
    const length = state.candles.length;
    if (!length) return;
    const nextCount = clamp(
      Math.round(pinch.startCount * pinch.startDistance / distance),
      Math.min(12, length), length,
    );
    const rect = dom.main.getBoundingClientRect();
    const fraction = (midX - rect.left - geometry.left) / geometry.plotWidth;
    const nextStart = Math.round(pinch.anchorIndex - fraction * nextCount + 0.5);
    state.viewCount = nextCount;
    state.viewStart = clamp(nextStart, 0, Math.max(0, length - nextCount));
    state.hoverIndex = null;
    renderSvg();
  }

  function onPointerUp(event) {
    if (event?.pointerType === 'touch') {
      const point = touchPointers.get(event.pointerId);
      touchPointers.delete(event.pointerId);
      if (point && event.type === 'pointerup' && touchPointers.size === 0 && drag
          && !drag.moved && Date.now() - drag.downAt < 420) {
        const index = pointerIndex(point);
        if (index != null) setHoverIndex(index);
      }
      if (touchPointers.size === 1) {
        const rest = [...touchPointers.values()][0];
        pinch = null;
        dom.main.classList.remove('is-pinching');
        drag = { clientX: rest.clientX, start: state.viewStart, moved: true, downAt: 0 };
        dom.main.classList.add('is-dragging');
      } else if (touchPointers.size === 0) {
        pinch = null;
        drag = null;
        dom.main.classList.remove('is-dragging', 'is-pinching');
      }
      return;
    }
    drag = null;
    dom.main.classList.remove('is-dragging');
  }

  function onWheel(event) {
    if (!geometry || state.loading) return;
    event.preventDefault();
    const index = pointerIndex(event);
    zoom(event.deltaY < 0 ? 0.82 : 1.2, index);
  }

  function onKeyDown(event) {
    if (!geometry) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const base = state.hoverIndex ?? (state.viewStart + state.viewCount - 1);
      setHoverIndex(base + (event.key === 'ArrowRight' ? 1 : -1));
    } else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(0.82); }
    else if (event.key === '-' || event.key === '_') { event.preventDefault(); zoom(1.2); }
    else if (event.key === '0') { event.preventDefault(); resetView(); }
    else if (event.key === 'Escape' && chartIsFullscreen(host)) void toggleChartFullscreen(host);
  }

  function scheduleResize() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (!alive) return;
      const width = Math.round(host.clientWidth);
      if (!width || Math.abs(width - lastWidth) < 2) return;
      const atRight = state.viewStart + state.viewCount >= state.candles.length - 1;
      renderSvg();
      if (atRight) { state.viewStart = Math.max(0, state.candles.length - state.viewCount); renderSvg(); }
    });
  }

  dom.tf.addEventListener('click', onToolbarClick);
  dom.indicators.addEventListener('click', onToolbarClick);
  host.querySelector('[data-pro-action="reset"]').addEventListener('click', () => resetView());
  const fullscreenButton = host.querySelector('[data-pro-action="fullscreen"]');
  fullscreenButton.addEventListener('click', () => void toggleChartFullscreen(host));
  dom.main.addEventListener('pointermove', onPointerMove);
  dom.main.addEventListener('pointerdown', onPointerDown);
  dom.main.addEventListener('pointerup', onPointerUp);
  dom.main.addEventListener('pointercancel', onPointerUp);
  dom.main.addEventListener('pointerleave', (event) => {
    // Touch pointers "leave" when the finger lifts. Keep the tapped readout open.
    if (event.pointerType !== 'touch' && !drag) hideOverlay();
  });
  const blockPagePinch = (event) => {
    if (event.type === 'gesturestart' || (event.touches && event.touches.length >= 2)) event.preventDefault();
  };
  dom.main.addEventListener('touchstart', blockPagePinch, { passive: false });
  dom.main.addEventListener('touchmove', blockPagePinch, { passive: false });
  dom.main.addEventListener('gesturestart', blockPagePinch, { passive: false });
  dom.main.addEventListener('gesturechange', blockPagePinch, { passive: false });
  dom.main.addEventListener('wheel', onWheel, { passive: false });
  dom.main.addEventListener('dblclick', resetView);
  dom.main.addEventListener('keydown', onKeyDown);
  dom.main.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') dom.main.focus({ preventScroll: true });
  });
  const onFullscreen = () => {
    const active = chartIsFullscreen(host);
    fullscreenButton.setAttribute('aria-label', active ? '退出全屏图表' : '全屏图表');
    fullscreenButton.title = active ? '退出全屏图表' : '全屏图表';
    const fsLabel = fullscreenButton.querySelector('.pro-chart-fs-label');
    if (fsLabel) fsLabel.textContent = active ? '退出全屏' : '全屏看盘';
    if (!active) {
      host.classList.remove('is-chart-zoomed');
      document.documentElement.classList.remove('chart-zoomed');
      try { screen.orientation?.unlock?.(); } catch { /* unsupported */ }
    }
    setTimeout(scheduleResize, 50);
  };
  document.addEventListener('fullscreenchange', onFullscreen);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleResize) : null;
  observer?.observe(host);
  window.addEventListener('resize', scheduleResize);

  fixView(true);
  renderSvg();

  return {
    getState: () => ({ ...state, geometry }),
    setCandles(candles, { interval = state.interval, reset = false } = {}) {
      if (!alive) return;
      const atRight = state.viewStart + state.viewCount >= state.candles.length - 1;
      state.candles = cleanCandles(candles);
      state.interval = Number(interval) || state.interval;
      state.hoverIndex = null;
      syncButtons();
      if (reset) fixView(true);
      else {
        fixView(false, state.candles.length);
        if (atRight) state.viewStart = Math.max(0, state.candles.length - state.viewCount);
      }
      renderSvg();
    },
    pushPrice(price, time = Date.now()) {
      if (!alive) return;
      const value = Number(price);
      if (!Number.isFinite(value) || value <= 0 || !state.candles.length) return;
      const intervalMs = state.interval * 60_000;
      const bucket = Math.floor(time / intervalMs) * intervalMs;
      const candles = state.candles.slice();
      const last = candles[candles.length - 1];
      if (bucket > last.ts) {
        candles.push({
          ts: bucket, open: last.close, high: Math.max(last.close, value),
          low: Math.min(last.close, value), close: value, volume: Math.max(1, last.volume * 0.3),
        });
        while (candles.length > 240) candles.shift();
      } else if (bucket === last.ts) {
        candles[candles.length - 1] = {
          ...last, high: Math.max(last.high, value), low: Math.min(last.low, value), close: value,
        };
      }
      const atRight = state.viewStart + state.viewCount >= state.candles.length - 1;
      state.candles = candles;
      fixView(false, state.candles.length);
      if (atRight) state.viewStart = Math.max(0, state.candles.length - state.viewCount);
      renderSvg();
    },
    setOverlays(overlays = {}) {
      if (!alive) return;
      state.lines = Array.isArray(overlays.lines) ? overlays.lines.slice() : [];
      state.events = Array.isArray(overlays.events) ? overlays.events.slice() : [];
      renderSvg();
    },
    refresh() { renderSvg(); },
    destroy() {
      alive = false;
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      observer?.disconnect();
      window.removeEventListener('resize', scheduleResize);
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (host.classList.contains('is-chart-zoomed')) {
        document.documentElement.classList.remove('chart-zoomed');
        try { screen.orientation?.unlock?.(); } catch { /* unsupported */ }
      }
    },
  };
}
