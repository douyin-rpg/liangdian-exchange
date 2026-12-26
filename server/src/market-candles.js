/**
 * Real public market data from Gate.io's spot API.
 *
 * Built-in coins use Gate's live ticker and OHLCV candles. The two symbols
 * that are not listed under their display name on Gate are mapped to the same
 * underlying asset: GOLD/USDT -> XAUT_USDT (Tether Gold), EOS/USDT -> A_USDT
 * (Vaulta, formerly EOS). Admin-created coins never use this feed.
 */
export const GATE_API_BASE = 'https://api.gateio.ws/api/v4';
export const GATE_INTERVAL_MAP = Object.freeze({
  1: '1m', 5: '5m', 15: '15m', 30: '30m', 60: '1h', 240: '4h', 1440: '1d',
});
export const GATE_PAIR_OVERRIDES = Object.freeze({ GOLD: 'XAUT', EOS: 'A' });

export function gatePairFor(symbol) {
  const [rawBase, rawQuote = 'USDT'] = String(symbol || '').toUpperCase().split('/');
  const base = GATE_PAIR_OVERRIDES[rawBase] || rawBase;
  return `${base}_${rawQuote}`;
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value, digits = 8) {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(digits)) : 0;
}

export function initMarketCandles(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS market_candles (
    symbol TEXT NOT NULL,
    interval_minutes INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL NOT NULL DEFAULT 0,
    base_volume REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (symbol, interval_minutes, ts)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS market_candle_meta (
    symbol TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    pair TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    error TEXT
  )`);
}

/**
 * Gate returns rows as:
 * [timestampSeconds, quoteVolume, close, high, low, open, baseVolume, isClosed].
 */
export function parseGateCandles(rows) {
  if (!Array.isArray(rows)) return [];
  const byTimestamp = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const ts = num(row[0], 0) * 1000;
    const volume = num(row[1], 0);
    const close = num(row[2], 0);
    const high = num(row[3], 0);
    const low = num(row[4], 0);
    const open = num(row[5], 0);
    const baseVolume = num(row[6], 0);
    if (!(ts > 0 && open > 0 && high > 0 && low > 0 && close > 0)) continue;
    byTimestamp.set(ts, {
      ts: Math.round(ts),
      open: round(open, 10), high: round(high, 10), low: round(low, 10), close: round(close, 10),
      volume: Math.max(0, volume), baseVolume: Math.max(0, baseVolume),
    });
  }
  return [...byTimestamp.values()].sort((a, b) => a.ts - b.ts);
}

export function normalizeGateTicker(symbol, row, now = Date.now()) {
  if (!row || typeof row !== 'object') return null;
  const price = num(row.last, 0);
  if (!(price > 0)) return null;
  const high24 = num(row.high_24h, price) || price;
  const low24 = num(row.low_24h, price) || price;
  return {
    symbol,
    pair: String(row.currency_pair || gatePairFor(symbol)).toUpperCase(),
    provider: 'Gate.io',
    price: round(price, 10),
    change24hPct: round(num(row.change_percentage, 0), 2),
    high24: round(Math.max(price, high24, low24), 10),
    low24: round(Math.min(price, high24, low24), 10),
    volume24: Math.max(0, num(row.quote_volume, 0)),
    baseVolume: Math.max(0, num(row.base_volume, 0)),
    updatedAt: now,
    dataSource: 'gate',
  };
}

export function saveGateCandles(db, symbol, minutes, candles, updatedAt = Date.now(), pair = gatePairFor(symbol)) {
  if (!Array.isArray(candles) || candles.length === 0) return 0;
  const remove = db.prepare('DELETE FROM market_candles WHERE symbol = ? AND interval_minutes = ?');
  const insert = db.prepare(`INSERT OR REPLACE INTO market_candles
    (symbol, interval_minutes, ts, open, high, low, close, volume, base_volume)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  db.exec('BEGIN');
  try {
    remove.run(symbol, minutes);
    for (const candle of candles) {
      insert.run(symbol, minutes, candle.ts, candle.open, candle.high, candle.low, candle.close,
        Math.max(0, Number(candle.volume) || 0), Math.max(0, Number(candle.baseVolume) || 0));
    }
    db.prepare(`INSERT INTO market_candle_meta (symbol, provider, pair, updated_at, error)
      VALUES (?, 'gateio', ?, ?, NULL)
      ON CONFLICT(symbol) DO UPDATE SET provider = excluded.provider, pair = excluded.pair,
        updated_at = excluded.updated_at, error = NULL`).run(symbol, pair, updatedAt);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* noop */ }
    throw error;
  }
  return candles.length;
}

export function readGateCandles(db, symbol, minutes, limit = 240) {
  const safeLimit = Math.min(240, Math.max(1, Number(limit) || 240));
  const rows = db.prepare(`SELECT ts, open, high, low, close, volume
    FROM market_candles WHERE symbol = ? AND interval_minutes = ?
    ORDER BY ts DESC LIMIT ?`).all(symbol, minutes, safeLimit).reverse();
  if (!rows.length) return null;
  return rows.map((row) => ({
    ts: Number(row.ts), open: Number(row.open), high: Number(row.high), low: Number(row.low),
    close: Number(row.close), volume: Number(row.volume) || 0,
  }));
}

export function gateCandleMeta(db, symbol) {
  const row = db.prepare('SELECT provider, pair, updated_at FROM market_candle_meta WHERE symbol = ?').get(symbol);
  if (!row) return null;
  return { provider: 'Gate.io', pair: row.pair, updatedAt: Number(row.updated_at) || 0 };
}

/** Deterministic, clearly-labelled local depth for admin-created coins. */
export function simulatedOrderBook(symbol, price, limit = 16) {
  const depth = Math.max(1, Math.min(24, Number(limit) || 16));
  const anchor = Math.max(Number(price) || 0, 0.00000001);
  const tick = Math.max(anchor * 0.0004, 0.00000001);
  let seed = 0;
  for (const char of String(symbol || '')) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const asks = [];
  const bids = [];
  for (let index = 1; index <= depth; index += 1) {
    asks.push({ price: round(anchor + tick * index, 10), amount: round(0.25 + next() * 8, 5) });
    bids.push({ price: round(Math.max(tick, anchor - tick * index), 10), amount: round(0.25 + next() * 8, 5) });
  }
  return { source: 'simulator', sourceLabel: '平台深度', updatedAt: Date.now(), asks, bids };
}

async function mapLimit(items, limit, fn) {
  const output = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      output[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return output;
}

function errorText(error) {
  return (error?.message || String(error)).slice(0, 160);
}

export class GateMarketFeed {
  constructor(db, {
    enabled = true, fetchImpl = null, baseUrl = GATE_API_BASE,
    timeoutMs = 9000, concurrency = 4, candleLimit = 120,
  } = {}) {
    this.db = db;
    this.enabled = Boolean(enabled);
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
    this.concurrency = Math.max(1, Number(concurrency) || 4);
    this.candleLimit = Math.max(20, Math.min(240, Number(candleLimit) || 120));
    this.updatedAt = 0;
    this.candleUpdatedAt = 0;
    this.errors = { tickers: null, candles: null };
    this.lastTickerCount = 0;
    this.lastCandleCount = 0;
  }

  configuredSymbols(symbols = null) {
    if (Array.isArray(symbols) && symbols.length) {
      return symbols.map((symbol) => String(symbol).toUpperCase());
    }
    return this.db.prepare(`SELECT symbol FROM markets
      WHERE is_active = 1 AND is_custom = 0 ORDER BY sort_order, rowid`).all().map((row) => row.symbol);
  }

  async requestJson(path) {
    if (!this.enabled) throw new Error('实时行情未启用');
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'LumenExchange/1.0' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Gate.io HTTP ${response.status}`);
    const payload = await response.json();
    if (payload && !Array.isArray(payload) && typeof payload === 'object') {
      if (payload.label || payload.message) throw new Error(`Gate.io: ${payload.label || payload.message}`);
    }
    if (!Array.isArray(payload)) throw new Error('Gate.io 返回了无法识别的行情格式');
    return payload;
  }

  async fetchTickers(symbols = null) {
    if (!this.enabled) return [];
    const list = this.configuredSymbols(symbols);
    const now = Date.now();
    const results = await mapLimit(list, this.concurrency, async (symbol) => {
      const pair = gatePairFor(symbol);
      try {
        const rows = await this.requestJson(`/spot/tickers?currency_pair=${encodeURIComponent(pair)}`);
        const data = rows.find((row) => String(row.currency_pair).toUpperCase() === pair) || rows[0];
        const ticker = normalizeGateTicker(symbol, data, now);
        if (!ticker) throw new Error('Gate.io 没有有效报价');
        return { ok: true, ticker };
      } catch (error) {
        return { ok: false, symbol, error: errorText(error) };
      }
    });
    const tickers = results.filter((item) => item.ok).map((item) => item.ticker);
    const failures = results.filter((item) => !item.ok);
    this.errors.tickers = failures.length ? `${failures.length} 个币种: ${failures[0].error}` : null;
    this.lastTickerCount = tickers.length;
    if (tickers.length) this.updatedAt = now;
    return tickers;
  }

  async fetchCandles(symbols = null) {
    if (!this.enabled) return { saved: 0, expected: 0, errors: [] };
    const list = this.configuredSymbols(symbols);
    const tasks = list.flatMap((symbol) => Object.entries(GATE_INTERVAL_MAP).map(([minutes, interval]) => ({
      symbol, minutes: Number(minutes), interval,
    })));
    const now = Date.now();
    const results = await mapLimit(tasks, this.concurrency, async (task) => {
      const pair = gatePairFor(task.symbol);
      try {
        const payload = await this.requestJson(
          `/spot/candlesticks?currency_pair=${encodeURIComponent(pair)}&interval=${task.interval}&limit=${this.candleLimit}`,
        );
        const candles = parseGateCandles(payload);
        if (candles.length < 1) throw new Error('没有有效K线');
        saveGateCandles(this.db, task.symbol, task.minutes, candles, now, pair);
        return { ok: true, symbol: task.symbol, minutes: task.minutes };
      } catch (error) {
        return { ok: false, symbol: task.symbol, minutes: task.minutes, error: errorText(error) };
      }
    });
    const failures = results.filter((item) => !item.ok);
    const saved = results.length - failures.length;
    this.errors.candles = failures.length ? `${failures.length} 个K线请求失败: ${failures[0].error}` : null;
    this.lastCandleCount = saved;
    if (saved > 0) this.candleUpdatedAt = now;
    return { saved, expected: tasks.length, errors: failures.map((item) => ({ symbol: item.symbol, minutes: item.minutes, error: item.error })) };
  }

  /** Fetch one interval on demand so an open chart can stay fresh between full sweeps. */
  async fetchCandlesFor(symbol, minutes) {
    if (!this.enabled) throw new Error('实时行情未启用');
    const interval = GATE_INTERVAL_MAP[Number(minutes)];
    if (!interval) throw new Error('不支持的K线周期');
    const pair = gatePairFor(symbol);
    const payload = await this.requestJson(
      `/spot/candlesticks?currency_pair=${encodeURIComponent(pair)}&interval=${interval}&limit=${this.candleLimit}`,
    );
    const candles = parseGateCandles(payload);
    if (!candles.length) throw new Error('没有有效K线');
    saveGateCandles(this.db, symbol, Number(minutes), candles, Date.now(), pair);
    this.candleUpdatedAt = Date.now();
    return candles.length;
  }

  async refresh(options = {}) {
    const tickers = await this.fetchTickers();
    const candles = await this.fetchCandles(options.symbols || null);
    return { tickers, candleResult: candles };
  }

  async fetchOrderBook(symbol, limit = 16) {
    if (!this.enabled) throw new Error('实时行情未启用');
    const pair = gatePairFor(symbol);
    const safeLimit = Math.max(1, Math.min(30, Number(limit) || 16));
    const response = await this.fetchImpl(
      `${this.baseUrl}/spot/order_book?currency_pair=${encodeURIComponent(pair)}&limit=${safeLimit}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'LumenExchange/1.0' },
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    );
    if (!response.ok) throw new Error(`Gate.io HTTP ${response.status}`);
    const payload = await response.json();
    const clean = (levels) => (Array.isArray(levels) ? levels : [])
      .map((level) => ({ price: num(level?.[0], 0), amount: num(level?.[1], 0) }))
      .filter((level) => level.price > 0 && level.amount >= 0);
    const asks = clean(payload?.asks).sort((a, b) => a.price - b.price).slice(0, safeLimit);
    const bids = clean(payload?.bids).sort((a, b) => b.price - a.price).slice(0, safeLimit);
    if (!asks.length && !bids.length) throw new Error('Gate.io 没有有效盘口');
    return { source: 'gate', sourceLabel: 'Gate.io 实时盘口', pair: payload.currency_pair || pair,
      updatedAt: Date.now(), asks, bids };
  }
}
