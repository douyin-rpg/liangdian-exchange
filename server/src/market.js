import { fromUnits, percentChange } from './money.js';
import { MARKET_SEEDS } from './db.js';
import { coinIconUrl } from './coin-icons.js';
import { applyLiveCandle } from './kline.js';

const HISTORY_POINTS = 120;
const POINT_SPACING_MS = 15 * 60 * 1000;
const SUPPLY_BY_SYMBOL = new Map(
  MARKET_SEEDS.map((seed) => [seed.symbol, seed.circulatingSupply || 0]),
);
// Seeded multi-period baselines. They define the starting 1H / 7D opens; each
// later quote is measured against these references, so the percentages move
// with the simulated price instead of staying frozen.
const PERIOD_RETURNS = new Map([
  ['BTC', { hour: 0.18, week: 4.62 }],
  ['ETH', { hour: -0.12, week: 7.18 }],
  ['BNB', { hour: 0.07, week: 2.14 }],
  ['SOL', { hour: 0.84, week: -3.56 }],
  ['XRP', { hour: -0.26, week: 8.42 }],
  ['DOGE', { hour: 0.42, week: 12.35 }],
  ['ADA', { hour: -0.31, week: -1.21 }],
  ['TRX', { hour: 0.04, week: 3.08 }],
  ['LINK', { hour: -0.15, week: -2.44 }],
  ['AVAX', { hour: 0.20, week: 5.76 }],
  ['DOT', { hour: -0.48, week: -4.12 }],
  ['LTC', { hour: 0.06, week: 1.95 }],
  ['BCH', { hour: 0.11, week: -0.88 }],
  ['EOS', { hour: -0.22, week: 6.34 }],
  ['GOLD', { hour: -0.03, week: 1.32 }],
]);

function supplyFor(symbol) {
  return SUPPLY_BY_SYMBOL.get(symbol) || 0;
}

function coinPresentation(row) {
  return {
    isCustom: Boolean(row.is_custom),
    iconUrl: coinIconUrl(row),
    iconStyle: row.icon_style || 'orb',
    iconGlyph: row.icon_glyph || row.base_asset,
    iconSource: row.icon_source || (row.icon_data ? 'upload' : 'auto'),
    klineMinutes: Number(row.kline_minutes) || 15,
    klineCount: Number(row.kline_count) || 120,
    klinePattern: row.kline_pattern || 'follow',
    klineVolatilityBps: row.kline_volatility_bps == null ? 250 : Number(row.kline_volatility_bps),
  };
}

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

/**
 * A local random-walk simulator. Prices here are generated for practice only
 * and are never fetched from an exchange or used to settle real transactions.
 */
export class MarketSimulator {
  constructor(db, { tickMs = 2500 } = {}) {
    this.db = db;
    this.tickMs = tickMs;
    this.timer = null;
    this.subscribers = new Set();
    this.random = Math.random;
    this.seedHistory();
    this.periodOpen = new Map();
    for (const row of this.db.prepare('SELECT * FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all()) {
      const baseline = Number.isFinite(row.change_1h_pct)
        ? { hour: Number(row.change_1h_pct), week: Number(row.change_7d_pct) || 0 }
        : (PERIOD_RETURNS.get(row.base_asset) || { hour: 0, week: 0 });
      this.periodOpen.set(row.symbol, {
        hour: row.price / (1 + baseline.hour / 100),
        week: row.price / (1 + baseline.week / 100),
      });
    }
  }

  seedHistory() {
    const now = Date.now();
    const markets = this.db.prepare('SELECT * FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all();
    const insert = this.db.prepare('INSERT INTO price_points (symbol, ts, price) VALUES (?, ?, ?)');
    for (const market of markets) {
      const count = this.db.prepare('SELECT COUNT(*) AS count FROM price_points WHERE symbol = ?').get(market.symbol).count;
      if (count > 0) continue;
      const rand = seededRandom([...market.symbol].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) + 97);
      const start = Math.max(1, Math.round(market.price * (0.975 + rand() * 0.015)));
      for (let i = 0; i < HISTORY_POINTS; i += 1) {
        const progress = (i + 1) / HISTORY_POINTS;
        const trend = start + (market.price - start) * progress;
        const noise = i === HISTORY_POINTS - 1 ? 0 : (rand() - 0.5) * market.price * 0.006;
        const price = Math.max(1, i === HISTORY_POINTS - 1 ? market.price : Math.round(trend + noise));
        const ts = now - (HISTORY_POINTS - 1 - i) * POINT_SPACING_MS;
        insert.run(market.symbol, ts, price);
      }
    }
  }

  tick(now = Date.now()) {
    const markets = this.db.prepare('SELECT * FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all();
    const update = this.db.prepare(
      `UPDATE markets
          SET price = ?, high24 = ?, low24 = ?, volume24 = ?, updated_at = ?
        WHERE symbol = ?`,
    );
    const insertPoint = this.db.prepare('INSERT INTO price_points (symbol, ts, price) VALUES (?, ?, ?)');
    for (const market of markets) {
      // Triangular noise in basis points, scaled per market.
      const noiseBps = (this.random() + this.random() - 1) * market.sigma_bps * 1.45;
      const next = Math.max(1, Math.round(market.price * (1 + noiseBps / 10_000)));
      const high = Math.max(market.high24, next);
      const low = Math.min(market.low24, next);
      const volume = market.volume24 * (1 + (0.000006 + this.random() * 0.000014));
      update.run(next, high, low, volume, now, market.symbol);
      insertPoint.run(market.symbol, now, next);
      applyLiveCandle(this.db, market.symbol, next, now);
      this.db.prepare(
        `DELETE FROM price_points
          WHERE symbol = ? AND id NOT IN (
            SELECT id FROM price_points WHERE symbol = ? ORDER BY id DESC LIMIT 240
          )`,
      ).run(market.symbol, market.symbol);
    }
    return this.quotes();
  }

  start(afterTick) {
    if (this.timer || this.tickMs === 0) return;
    this.timer = setInterval(() => {
      try {
        const quotes = this.tick();
        if (afterTick) afterTick(quotes);
        this.publish(quotes);
      } catch (error) {
        console.error('[simulator] tick failed:', error);
      }
    }, this.tickMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  publish(quotes) {
    for (const listener of this.subscribers) {
      try { listener(quotes); } catch { /* a disconnected client must not affect ticks */ }
    }
  }

  periodChange(row, period) {
    const stored = period === 'hour' ? row.change_1h_pct : row.change_7d_pct;
    if (stored !== null && stored !== undefined && Number.isFinite(Number(stored))) {
      return Number(Number(stored).toFixed(2));
    }
    const reference = this.periodOpen.get(row.symbol)?.[period];
    return reference ? Number(percentChange(row.price, reference).toFixed(2)) : 0;
  }

  sevenDaySeries(row) {
    const weekPct = Number(row.change_7d_pct) || 0;
    const reference = this.periodOpen.get(row.symbol)?.week || row.price / (1 + weekPct / 100);
    const count = 56;
    const seed = [...row.symbol].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) + 719;
    const rand = seededRandom(seed);
    const points = [reference];
    let wave = 0;
    for (let index = 1; index < count - 1; index += 1) {
      const progress = index / (count - 1);
      wave = wave * 0.66 + (rand() - 0.5) * row.price * 0.011;
      const trend = reference + (row.price - reference) * progress;
      const arc = Math.sin(progress * Math.PI) * (rand() - 0.5) * row.price * 0.011;
      const value = trend + (wave * (0.55 + Math.sin(progress * Math.PI) * 0.95)) + arc;
      points.push(Math.max(row.price * 0.35, row.price * 2.2 - value) < row.price * 0.35
        ? row.price * 0.35 : Math.max(row.price * 0.35, value));
    }
    points.push(row.price);
    return points.map((value) => fromUnits(Math.max(1, Math.round(value))));
  }

  markets() {
    const rows = this.db.prepare('SELECT * FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all();
    return rows.map((row) => {
      const sparkRows = this.db.prepare(
        'SELECT price FROM price_points WHERE symbol = ? ORDER BY id DESC LIMIT 48',
      ).all(row.symbol);
      return {
        symbol: row.symbol,
        baseAsset: row.base_asset,
        quoteAsset: row.quote_asset,
        name: row.name,
        tone: row.tone,
        price: fromUnits(row.price),
        change1hPct: this.periodChange(row, 'hour'),
        change24hPct: Number(percentChange(row.price, row.open24).toFixed(2)),
        change7dPct: this.periodChange(row, 'week'),
        high24: fromUnits(row.high24),
        low24: fromUnits(row.low24),
        volume24: row.volume24,
        circulatingSupply: Number(row.circulating_supply) || supplyFor(row.symbol),
        marketCap: fromUnits(row.price) * (Number(row.circulating_supply) || supplyFor(row.symbol)),
        updatedAt: row.updated_at,
        sparkline: sparkRows.reverse().map((point) => fromUnits(point.price)),
        sparkline7d: this.sevenDaySeries(row),
        ...coinPresentation(row),
      };
    });
  }

  quotes() {
    return this.db.prepare('SELECT * FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all().map((row) => ({
      symbol: row.symbol,
      isCustom: Boolean(row.is_custom),
      price: fromUnits(row.price),
      change1hPct: this.periodChange(row, 'hour'),
      change24hPct: Number(percentChange(row.price, row.open24).toFixed(2)),
      change7dPct: this.periodChange(row, 'week'),
      high24: fromUnits(row.high24),
      low24: fromUnits(row.low24),
      volume24: row.volume24,
      circulatingSupply: Number(row.circulating_supply) || supplyFor(row.symbol),
      marketCap: fromUnits(row.price) * (Number(row.circulating_supply) || supplyFor(row.symbol)),
      updatedAt: row.updated_at,
    }));
  }

  market(symbol) {
    const row = this.db.prepare('SELECT * FROM markets WHERE symbol = ? AND is_active = 1').get(symbol);
    if (!row) return null;
    return {
      symbol: row.symbol,
      baseAsset: row.base_asset,
      quoteAsset: row.quote_asset,
      name: row.name,
      tone: row.tone,
      price: fromUnits(row.price),
      change1hPct: this.periodChange(row, 'hour'),
      change24hPct: Number(percentChange(row.price, row.open24).toFixed(2)),
      change7dPct: this.periodChange(row, 'week'),
      high24: fromUnits(row.high24),
      low24: fromUnits(row.low24),
      volume24: row.volume24,
      circulatingSupply: Number(row.circulating_supply) || supplyFor(row.symbol),
      marketCap: fromUnits(row.price) * (Number(row.circulating_supply) || supplyFor(row.symbol)),
      updatedAt: row.updated_at,
      sparkline7d: this.sevenDaySeries(row),
      ...coinPresentation(row),
    };
  }

  history(symbol, limit = 120) {
    const safeLimit = Math.min(240, Math.max(8, Number(limit) || 120));
    const exists = this.db.prepare('SELECT 1 AS found FROM markets WHERE symbol = ? AND is_active = 1').get(symbol);
    if (!exists) return null;
    const rows = this.db.prepare(
      'SELECT ts, price FROM price_points WHERE symbol = ? ORDER BY id DESC LIMIT ?',
    ).all(symbol, safeLimit);
    return rows.reverse().map((row) => ({ ts: row.ts, price: fromUnits(row.price) }));
  }
}
