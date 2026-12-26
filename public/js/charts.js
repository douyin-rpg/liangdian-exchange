function scaledPoints(values, width, height, padY) {
  if (!Array.isArray(values) || values.length < 2) return [];
  const numbers = values.map(Number);
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const span = max - min || Math.abs(max) * 0.01 || 1;
  const usable = height - padY * 2;
  return numbers.map((value, index) => ({
    x: (index / (numbers.length - 1)) * width,
    y: padY + (1 - (value - min) / span) * usable,
  }));
}

export function sparkline(values, { width = 110, height = 34, color = '#c7f36b' } = {}) {
  const points = scaledPoints(values, width, height, 3);
  if (points.length < 2) return '';
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
  return `<svg class="sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${line}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

export function areaChart(values, {
  width = 720,
  height = 280,
  color = '#c7f36b',
  gradientId = 'area-gradient',
  label = '价格走势图',
} = {}) {
  if (!Array.isArray(values) || values.length < 2) {
    return '<div class="chart-empty">暂无足够的历史数据</div>';
  }
  const padY = 14;
  const points = scaledPoints(values, width, height, padY);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const grid = [0.25, 0.5, 0.75].map((ratio) => {
    const y = padY + (height - padY * 2) * ratio;
    return `<line x1="0" y1="${y.toFixed(1)}" x2="${width}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity=".08" stroke-dasharray="3 6"/>`;
  }).join('');
  const last = points[points.length - 1];
  return `<svg class="area-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${escapeChartText(label)}">
    <defs>
      <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${color}" stop-opacity=".3"/>
        <stop offset="1" stop-color="${color}" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${grid}
    <path d="${area}" fill="url(#${gradientId})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="8" fill="${color}" fill-opacity=".14"/>
    <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="3.2" fill="${color}"/>
  </svg>`;
}

function areaPrice(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  const abs = Math.abs(number);
  const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : 8;
  return `$${number.toLocaleString('en-US', { minimumFractionDigits: Math.min(2, digits), maximumFractionDigits: digits })}`;
}

function areaTime(ts) {
  const date = new Date(Number(ts));
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Add a pointer/keyboard crosshair to an areaChart already placed in a
 * container. Hover previews a point; clicking (or Enter/Space) pins it.
 * Listeners use an AbortController because the dashboard replaces the SVG
 * whenever the live BTC price moves.
 */
export function bindAreaChart(container, values, {
  timestamps = null,
  periodMs = 24 * 60 * 60 * 1000,
  label = '价格走势图',
  color = '',
} = {}) {
  if (!container) return () => {};
  container.__areaChartAbort?.abort();
  const numbers = (Array.isArray(values) ? values : []).map(Number);
  const svg = container.querySelector('svg.area-chart');
  if (numbers.length < 2 || !numbers.every(Number.isFinite) || !svg) return () => {};
  const box = svg.viewBox?.baseVal;
  const width = Number(box?.width) || 760;
  const height = Number(box?.height) || 280;
  const points = scaledPoints(numbers, width, height, 14);
  const now = Date.now();
  const times = Array.isArray(timestamps) && timestamps.length === numbers.length
    ? timestamps.map(Number)
    : numbers.map((_, index) => now - (numbers.length - 1 - index) * Math.max(1, Math.round(periodMs / Math.max(1, numbers.length - 1))));
  const accent = color || svg.querySelector('path[fill="none"]')?.getAttribute('stroke') || '#ff913a';
  const previous = container.__areaChartState || {};

  const overlay = document.createElement('div');
  overlay.className = 'area-chart-overlay';
  overlay.style.setProperty('--area-accent', accent);
  overlay.innerHTML = `<span class="area-chart-guide area-chart-guide-x"></span>
    <span class="area-chart-guide area-chart-guide-y"></span>
    <span class="area-chart-dot"></span>
    <div class="area-chart-tip" role="status" aria-live="polite">
      <span class="area-tip-time"></span>
      <strong class="area-tip-value"></strong>
      <span class="area-tip-change"></span>
    </div>`;
  container.append(overlay);
  container.classList.add('area-chart-host');
  container.tabIndex = 0;
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', `${label}，可悬停、点击或使用左右方向键查看数据点`);

  const guideX = overlay.querySelector('.area-chart-guide-x');
  const guideY = overlay.querySelector('.area-chart-guide-y');
  const dot = overlay.querySelector('.area-chart-dot');
  const tip = overlay.querySelector('.area-chart-tip');
  const tipTime = overlay.querySelector('.area-tip-time');
  const tipValue = overlay.querySelector('.area-tip-value');
  const tipChange = overlay.querySelector('.area-tip-change');
  const abort = new AbortController();
  const signal = abort.signal;
  container.__areaChartAbort = abort;
  let pinned = -1;
  let active = -1;
  if (previous.pinnedTime != null) {
    const found = times.findIndex((ts) => Number(ts) === Number(previous.pinnedTime));
    if (found >= 0) pinned = found;
  }

  const saveState = () => {
    container.__areaChartState = { pinnedTime: pinned >= 0 ? times[pinned] : null };
  };

  function hide() {
    if (pinned >= 0) return;
    active = -1;
    overlay.classList.remove('is-visible');
  }

  function show(index, isPinned) {
    const safe = Math.max(0, Math.min(numbers.length - 1, index));
    active = safe;
    const point = points[safe];
    guideX.style.left = `${point.x / width * 100}%`;
    guideY.style.top = `${point.y / height * 100}%`;
    dot.style.left = `${point.x / width * 100}%`;
    dot.style.top = `${point.y / height * 100}%`;
    const base = numbers[safe - 1] ?? numbers[safe];
    const change = base ? ((numbers[safe] - base) / base) * 100 : 0;
    tipTime.textContent = areaTime(times[safe]);
    tipValue.textContent = areaPrice(numbers[safe]);
    tipChange.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
    tipChange.className = `area-tip-change ${change >= 0 ? 'is-positive' : 'is-negative'}`;
    overlay.classList.add('is-visible');
    overlay.classList.toggle('is-pinned', Boolean(isPinned));
    const bounds = container.getBoundingClientRect();
    const px = point.x / width * bounds.width;
    const py = point.y / height * bounds.height;
    const tipWidth = tip.offsetWidth || 142;
    const tipHeight = tip.offsetHeight || 58;
    let left = px + 14;
    if (left + tipWidth > bounds.width - 8) left = px - tipWidth - 14;
    left = Math.max(8, Math.min(bounds.width - tipWidth - 8, left));
    let top = py - tipHeight / 2;
    top = Math.max(8, Math.min(bounds.height - tipHeight - 8, top));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function indexAt(clientX) {
    const bounds = container.getBoundingClientRect();
    if (!bounds.width) return 0;
    return Math.round(Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)) * (numbers.length - 1));
  }

  container.addEventListener('pointermove', (event) => {
    if (pinned >= 0) return;
    show(indexAt(event.clientX), false);
  }, { signal, passive: true });
  container.addEventListener('pointerdown', (event) => {
    if (pinned >= 0) return;
    show(indexAt(event.clientX), false);
  }, { signal, passive: true });
  container.addEventListener('click', (event) => {
    const index = indexAt(event.clientX);
    if (pinned === index) {
      pinned = -1;
      active = -1;
      overlay.classList.remove('is-visible', 'is-pinned');
      saveState();
      return;
    }
    pinned = index;
    show(index, true);
    saveState();
  }, { signal });
  container.addEventListener('pointerleave', () => {
    if (pinned >= 0) show(pinned, true);
    else hide();
  }, { signal });
  container.addEventListener('focus', () => {
    if (pinned >= 0) show(pinned, true);
    else if (active < 0) show(numbers.length - 1, false);
  }, { signal });
  container.addEventListener('blur', () => {
    if (pinned < 0) hide();
  }, { signal });
  container.addEventListener('keydown', (event) => {
    let next = pinned >= 0 ? pinned : (active >= 0 ? active : numbers.length - 1);
    if (event.key === 'ArrowLeft') next -= 1;
    else if (event.key === 'ArrowRight') next += 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = numbers.length - 1;
    else if (event.key === 'Escape') {
      pinned = -1;
      active = -1;
      overlay.classList.remove('is-visible', 'is-pinned');
      saveState();
      return;
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (pinned === next) {
        pinned = -1;
        active = -1;
        overlay.classList.remove('is-visible', 'is-pinned');
      } else {
        pinned = next;
        show(pinned, true);
      }
      saveState();
      return;
    } else return;
    event.preventDefault();
    next = Math.max(0, Math.min(numbers.length - 1, next));
    if (pinned >= 0) {
      pinned = next;
      show(next, true);
      saveState();
    } else show(next, false);
  }, { signal });

  if (pinned >= 0) show(pinned, true);
  return () => {
    abort.abort();
    if (container.__areaChartAbort === abort) container.__areaChartAbort = null;
  };
}

const BUNDLED_COIN_MARKS = new Set([
  'BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'DOGE', 'ADA', 'AVAX', 'TRX',
  'DOT', 'LINK', 'BCH', 'LTC', 'GOLD', 'EOS', 'USDT',
  'HYPE', 'ZEC', 'XLM', 'NEAR', 'UNI', 'SUI', 'HBAR', 'TAO', 'SHIB', 'ENA',
  'AAVE', 'WLD', 'ALGO', 'ICP', 'ONDO', 'ARB', 'JUP', 'INJ', 'ATOM', 'STRK',
  'FIL', 'APT', 'TIA', 'CRV', 'FET', 'LDO', 'BONK', 'OP',
]);
const COIN_IMAGE_EXTENSIONS = {
  DOT: 'jpg', GOLD: 'svg',
  HYPE: 'jpg', XLM: 'jpg', NEAR: 'jpg', TAO: 'jpg', WLD: 'jpg', ARB: 'jpg', TIA: 'jpg', BONK: 'jpg',
};

const COIN_ICON_URLS = new Map();

export function setCoinIcons(markets) {
  COIN_ICON_URLS.clear();
  for (const market of markets || []) {
    if (market?.baseAsset && market.iconUrl) COIN_ICON_URLS.set(String(market.baseAsset).toUpperCase(), market.iconUrl);
  }
}

export function coinMark(asset, tone, size = 'md') {
  const code = String(asset || '?').split('/')[0].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const label = code.slice(0, 1) || '?';
  const toneStyle = `--coin-tone:${tone || '#c7f36b'}`;
  const customIcon = COIN_ICON_URLS.get(code);
  if (customIcon) {
    return `<span class="coin-mark coin-mark-${size} coin-mark-image" style="${toneStyle}" aria-hidden="true"><img src="${String(customIcon).replace(/"/g, '&quot;')}" alt="" loading="lazy" draggable="false"></span>`;
  }
  if (!BUNDLED_COIN_MARKS.has(code)) {
    return `<span class="coin-mark coin-mark-${size} coin-mark-image coin-mark-fallback" style="${toneStyle}" aria-hidden="true">${label}</span>`;
  }
  const extension = COIN_IMAGE_EXTENSIONS[code] || 'png';
  return `<span class="coin-mark coin-mark-${size} coin-mark-image" style="${toneStyle}" aria-hidden="true"><img src="/assets/coins/${code.toLowerCase()}.${extension}" alt="" loading="lazy" draggable="false">${label}</span>`;
}

function escapeChartText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

function compactChartPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '--';
  const digits = n >= 1000 ? 2 : n >= 1 ? 4 : n >= 0.01 ? 5 : 8;
  return n.toLocaleString('en-US', { maximumFractionDigits: digits });
}

function candleAxisTime(ts) {
  const date = new Date(Number(ts));
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}

/**
 * Render OHLC candles with wicks, volume bars, a price axis and a last-price
 * marker. All values are composed into self-contained SVG so it also works
 * inside the app's strict Content-Security-Policy.
 */
export function candlestickChart(candles, {
  width = 860,
  height = 300,
  label = '价格 K 线图',
} = {}) {
  if (!Array.isArray(candles) || candles.length < 1) {
    return '<div class="chart-empty">暂无足够的历史数据</div>';
  }
  const clean = candles
    .map((row) => ({
      ts: Number(row.ts), open: Number(row.open), high: Number(row.high),
      low: Number(row.low), close: Number(row.close), volume: Number(row.volume) || 0,
    }))
    .filter((row) => [row.open, row.high, row.low, row.close].every(Number.isFinite));
  if (!clean.length) return '<div class="chart-empty">暂无足够的历史数据</div>';

  const left = 4;
  const right = 72;
  const top = 16;
  const bottom = 26;
  const volumeHeight = 30;
  const plotBottom = height - bottom - volumeHeight - 8;
  const plotWidth = width - left - right;
  const plotHeight = Math.max(1, plotBottom - top);
  const maxPrice = Math.max(...clean.map((row) => row.high));
  const minPrice = Math.min(...clean.map((row) => row.low));
  const span = Math.max(maxPrice - minPrice, Math.abs(maxPrice) * 0.002, 1e-8);
  const yOf = (price) => top + (1 - (price - minPrice) / span) * plotHeight;
  const step = plotWidth / clean.length;
  const bodyWidth = Math.max(2, Math.min(11, step * 0.62));
  const maxVolume = Math.max(...clean.map((row) => row.volume), 0);
  const volumeBottom = height - bottom;
  const up = '#1fd1a1';
  const down = '#ff5e6d';
  const axis = [];
  const grid = [];
  for (const ratio of [0.08, 0.5, 0.92]) {
    const price = maxPrice - span * ratio;
    const y = yOf(price).toFixed(1);
    grid.push(`<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" stroke="currentColor" stroke-opacity=".08" stroke-dasharray="3 7"/>`);
    axis.push(`<text x="${width - 6}" y="${(Number(y) + 3).toFixed(1)}" text-anchor="end" class="candle-axis-label">${compactChartPrice(price)}</text>`);
  }
  const parts = [];
  clean.forEach((row, index) => {
    const x = left + (index + 0.5) * step;
    const color = row.close >= row.open ? up : down;
    const topBody = yOf(Math.max(row.open, row.close));
    const bottomBody = yOf(Math.min(row.open, row.close));
    const bodyHeight = Math.max(1.25, bottomBody - topBody);
    const volume = maxVolume > 0 ? (row.volume / maxVolume) * volumeHeight : 0;
    parts.push(`<line x1="${x.toFixed(1)}" y1="${yOf(row.high).toFixed(1)}" x2="${x.toFixed(1)}" y2="${yOf(row.low).toFixed(1)}" stroke="${color}" stroke-width="1.15"/>`);
    parts.push(`<rect x="${(x - bodyWidth / 2).toFixed(1)}" y="${topBody.toFixed(1)}" width="${bodyWidth.toFixed(1)}" height="${bodyHeight.toFixed(1)}" rx="1" fill="${color}" fill-opacity="${row.close >= row.open ? '.78' : '.9'}"/>`);
    if (volume > 0) parts.push(`<rect x="${(x - bodyWidth / 2).toFixed(1)}" y="${(volumeBottom - volume).toFixed(1)}" width="${bodyWidth.toFixed(1)}" height="${Math.max(1, volume).toFixed(1)}" rx="0.5" fill="${color}" fill-opacity=".28"/>`);
  });
  const last = clean[clean.length - 1];
  const lastY = yOf(last.close);
  const lastColor = last.close >= last.open ? up : down;
  const lastLabelY = Math.max(top + 9, Math.min(plotBottom - 2, lastY - 4));
  const axisTimes = clean.length >= 3
    ? [0, Math.floor((clean.length - 1) / 2), clean.length - 1]
    : [0, clean.length - 1];
  const timeLabels = [...new Set(axisTimes)].map((index) => {
    const x = left + (index + 0.5) * step;
    const anchor = index === 0 ? 'start' : index === clean.length - 1 ? 'end' : 'middle';
    return `<text x="${x.toFixed(1)}" y="${height - 6}" text-anchor="${anchor}" class="candle-axis-label">${candleAxisTime(clean[index].ts)}</text>`;
  }).join('');
  return `<svg class="candle-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeChartText(label)}">
    <line x1="${left}" y1="${lastY.toFixed(1)}" x2="${width - right}" y2="${lastY.toFixed(1)}" stroke="${lastColor}" stroke-opacity=".38" stroke-dasharray="4 5"/>
    ${grid.join('')}
    ${parts.join('')}
    <text x="${width - 6}" y="${lastLabelY.toFixed(1)}" text-anchor="end" class="candle-last-label" fill="${lastColor}">${compactChartPrice(last.close)}</text>
    ${axis.join('')}
    ${timeLabels}
  </svg>`;
}
