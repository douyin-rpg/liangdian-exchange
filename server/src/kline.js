import { fromUnits, percentChange } from './money.js';
import { gateCandleMeta, readGateCandles } from './market-candles.js';

/** Admin-selectable K-line settings. */
export const KLINE_INTERVALS = [1, 5, 15, 30, 60, 240, 1440];
export const KLINE_PATTERNS = ['follow', 'range', 'pump', 'dump', 'volatile'];
export const KLINE_PATTERN_LABELS = {
  follow: '跟随 24h 涨跌',
  range: '横盘震荡',
  pump: '冲高回落',
  dump: '探底回升',
  volatile: '宽幅震荡',
};

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeKlineOptions(value = {}, fallback = {}) {
  const minutes = Math.round(clampNumber(value.klineMinutes ?? value.minutes, 1, 1440, fallback.minutes ?? 15));
  return {
    minutes: KLINE_INTERVALS.includes(minutes) ? minutes : (fallback.minutes ?? 15),
    count: Math.round(clampNumber(value.klineCount ?? value.count, 12, 240, fallback.count ?? 120)),
    pattern: KLINE_PATTERNS.includes(value.klinePattern ?? value.pattern)
      ? (value.klinePattern ?? value.pattern) : (fallback.pattern ?? 'follow'),
    volatilityBps: Math.round(clampNumber(value.klineVolatilityBps ?? value.volatilityBps, 0, 5000, fallback.volatilityBps ?? 250)),
  };
}

/**
 * Generate a deterministic-looking OHLC series ending at the current price.
 * The first open follows the configured 24h change, so a 24h K-line view is
 * anchored to the same move displayed in the quote header. Values are stored
 * in the same 1e8 fixed-point units as the rest of the market tables.
 */
export function generateKlineSeries(row, now = Date.now(), overrides = {}) {
  const opts = normalizeKlineOptions(overrides, {
    minutes: Number(row.kline_minutes) || 15,
    count: Number(row.kline_count) || 120,
    pattern: row.kline_pattern || 'follow',
    volatilityBps: row.kline_volatility_bps == null ? 250 : Number(row.kline_volatility_bps),
  });
  const count = opts.count;
  const priceUnits = Number(row.price);
  const effectiveChange = overrides.change24hPct !== undefined
    ? Number(overrides.change24hPct)
    : percentChange(priceUnits, Number(row.open24));
  let openUnits = overrides.open24 !== undefined
    ? Math.round(Number(overrides.open24) * 1e8)
    : Number(row.open24);
  if (!Number.isFinite(openUnits) || openUnits <= 0) {
    openUnits = Math.max(1, Math.round(priceUnits / (1 + (Number(effectiveChange) || 0) / 100)));
  }
  const price = fromUnits(priceUnits);
  const start = fromUnits(openUnits);
  const volPct = opts.volatilityBps / 10000;
  const seed = [...String(row.symbol || 'KLINE')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
    + Number(row.updated_at || 0) % 100000 + opts.count * 17 + opts.minutes * 31 + opts.volatilityBps;
  const rand = seededRandom(seed);
  const interval = opts.minutes * 60_000;
  const lastTs = Math.floor(now / interval) * interval;
  const closeValues = [];
  let smooth = 0;
  for (let i = 0; i < count; i += 1) {
    const t = (i + 1) / count;
    const base = start + (price - start) * t;
    const envelope = Math.sin(Math.PI * t);
    smooth = smooth * 0.64 + (rand() * 2 - 1) * envelope;
    let noise = smooth * price * volPct * 0.72;
    let shape = 0;
    if (opts.pattern === 'range') {
      shape = Math.sin(t * Math.PI * 6) * price * volPct * 0.9 * envelope;
    } else if (opts.pattern === 'pump') {
      shape = price * volPct * 2.6 * Math.exp(-Math.pow((t - 0.67) / 0.17, 2)) * envelope;
    } else if (opts.pattern === 'dump') {
      shape = -price * volPct * 2.6 * Math.exp(-Math.pow((t - 0.67) / 0.17, 2)) * envelope;
    } else if (opts.pattern === 'volatile') {
      shape = Math.sin(t * Math.PI * 11) * price * volPct * 1.15 * envelope
        + Math.sin(t * Math.PI * 3.5) * price * volPct * 0.45 * envelope;
    }
    const value = Math.max(price * 0.02, base + noise + shape);
    closeValues.push(i === count - 1 ? priceUnits : Math.max(1, Math.round(value * 1e8)));
  }

  const baseVolume = Number(row.volume24) > 0 ? Number(row.volume24) / count : 0;
  const firstTs = lastTs - (count - 1) * interval;
  const candles = [];
  let previousClose = openUnits;
  for (let i = 0; i < count; i += 1) {
    const close = closeValues[i];
    const open = i === 0 ? previousClose : previousClose;
    const bodyHigh = Math.max(open, close);
    const bodyLow = Math.min(open, close);
    const wick = Math.max(1, Math.round(priceUnits * volPct * (0.08 + rand() * 0.24)));
    candles.push({
      ts: firstTs + i * interval,
      open,
      high: bodyHigh + wick,
      low: Math.max(1, bodyLow - wick),
      close,
      volume: baseVolume * (0.45 + rand() * 0.95),
    });
    previousClose = close;
  }
  return candles;
}

export function initKlineCatalog(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(markets)').all().map((row) => row.name));
  const additions = [
    ['icon_data', 'TEXT'],
    ['icon_style', "TEXT NOT NULL DEFAULT 'orb'"],
    ['icon_glyph', "TEXT NOT NULL DEFAULT ''"],
    ['icon_source', "TEXT NOT NULL DEFAULT 'auto'"],
    ['kline_minutes', 'INTEGER NOT NULL DEFAULT 15'],
    ['kline_count', 'INTEGER NOT NULL DEFAULT 120'],
    ['kline_pattern', "TEXT NOT NULL DEFAULT 'follow'"],
    ['kline_volatility_bps', 'INTEGER NOT NULL DEFAULT 250'],
  ];
  for (const [name, definition] of additions) {
    if (!columns.has(name)) db.exec(`ALTER TABLE markets ADD COLUMN ${name} ${definition}`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS price_candles (
    symbol TEXT NOT NULL,
    ts INTEGER NOT NULL,
    open INTEGER NOT NULL,
    high INTEGER NOT NULL,
    low INTEGER NOT NULL,
    close INTEGER NOT NULL,
    volume REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (symbol, ts)
  )`);
  ensureKlineCatalog(db);
}

export function regenerateKline(db, symbol, row = null) {
  const market = row || db.prepare('SELECT * FROM markets WHERE symbol = ?').get(symbol);
  if (!market) return [];
  const candles = generateKlineSeries(market, Date.now());
  const insert = db.prepare(`INSERT INTO price_candles
    (symbol, ts, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM price_candles WHERE symbol = ?').run(market.symbol);
    for (const candle of candles) {
      insert.run(market.symbol, candle.ts, candle.open, candle.high, candle.low, candle.close, candle.volume);
    }
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* noop */ }
    throw error;
  }
  return candles;
}

export function ensureKlineCatalog(db) {
  const rows = db.prepare('SELECT * FROM markets WHERE is_active = 1').all();
  const count = db.prepare('SELECT COUNT(*) AS count FROM price_candles WHERE symbol = ?');
  for (const row of rows) {
    if (Number(count.get(row.symbol).count) === 0) regenerateKline(db, row.symbol, row);
  }
}

export function listCandles(db, symbol, limit = 240) {
  const safe = Math.min(240, Math.max(1, Number(limit) || 240));
  const rows = db.prepare(`
    SELECT ts, open, high, low, close, volume FROM price_candles
    WHERE symbol = ? ORDER BY ts DESC LIMIT ?
  `).all(symbol, safe);
  return rows.reverse().map((row) => ({
    ts: row.ts,
    open: fromUnits(row.open),
    high: fromUnits(row.high),
    low: fromUnits(row.low),
    close: fromUnits(row.close),
    volume: Number(row.volume) || 0,
  }));
}

/**
 * Return candles for the watch chart. Built-in coins use the real Gate.io OHLCV
 * cache (all seven intervals). The local generated series remains as a
 * fallback before the first upstream response and is the configured series for
 * admin-created coins.
 */
export function chartCandles(db, symbol, interval = null) {
  const row = db.prepare('SELECT * FROM markets WHERE symbol = ?').get(symbol);
  if (!row) return null;
  const primary = Number(row.kline_minutes) || 15;
  const requested = Number(interval);
  const minutes = interval !== null && interval !== '' && KLINE_INTERVALS.includes(requested)
    ? requested : primary;
  if (!row.is_custom) {
    const candles = readGateCandles(db, symbol, minutes, 240);
    if (candles && candles.length) {
      const meta = gateCandleMeta(db, symbol);
      return {
        interval: minutes,
        count: candles.length,
        candles,
        candleSource: 'gate',
        sourceLabel: 'Gate.io',
        isLive: true,
        updatedAt: meta?.updatedAt || null,
      };
    }
  }
  if (minutes === primary) {
    return {
      interval: minutes,
      count: Math.max(12, Number(row.kline_count) || 120),
      candles: listCandles(db, symbol, 240),
      candleSource: row.is_custom ? 'simulated' : 'fallback',
      isLive: false,
    };
  }
  const count = Math.min(240, Math.max(120, Number(row.kline_count) || 120));
  const generated = generateKlineSeries({ ...row, updated_at: 0 }, Date.now(), {
    minutes,
    count,
    pattern: row.kline_pattern || 'follow',
    volatilityBps: row.kline_volatility_bps == null ? 250 : Number(row.kline_volatility_bps),
  });
  const candles = generated.map((candle) => ({
    ts: candle.ts,
    open: fromUnits(candle.open),
    high: fromUnits(candle.high),
    low: fromUnits(candle.low),
    close: fromUnits(candle.close),
    volume: Number(candle.volume) || 0,
  }));
  return { interval: minutes, count, candles, candleSource: 'simulated', isLive: false };
}

/** Fold one live tick into the newest candle and open a new bucket at rollover. */
export function applyLiveCandle(db, symbol, priceUnits, now = Date.now(), volume = null) {
  const row = db.prepare('SELECT kline_minutes, kline_count FROM markets WHERE symbol = ?').get(symbol);
  if (!row) return;
  const interval = Math.max(1, Number(row.kline_minutes) || 15) * 60_000;
  const bucket = Math.floor(now / interval) * interval;
  const last = db.prepare('SELECT * FROM price_candles WHERE symbol = ? ORDER BY ts DESC LIMIT 1').get(symbol);
  if (!last) return;
  if (last.ts === bucket) {
    db.prepare(`UPDATE price_candles SET high = MAX(high, ?), low = MIN(low, ?), close = ?,
      volume = CASE WHEN ? IS NULL THEN volume ELSE volume + ? END WHERE symbol = ? AND ts = ?`)
      .run(priceUnits, priceUnits, priceUnits, volume, volume, symbol, bucket);
  } else if (bucket > last.ts) {
    db.prepare(`INSERT INTO price_candles (symbol, ts, open, high, low, close, volume)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(symbol, ts) DO UPDATE SET high = MAX(high, excluded.high), low = MIN(low, excluded.low), close = excluded.close`)
      .run(symbol, bucket, last.close, Math.max(last.close, priceUnits), Math.min(last.close, priceUnits), priceUnits, Number(volume) || 0);
  } else {
    return;
  }
  const limit = Math.max(12, Number(row.kline_count) || 120);
  db.prepare(`DELETE FROM price_candles WHERE symbol = ? AND ts NOT IN (
    SELECT ts FROM price_candles WHERE symbol = ? ORDER BY ts DESC LIMIT ?
  )`).run(symbol, symbol, limit);
}
