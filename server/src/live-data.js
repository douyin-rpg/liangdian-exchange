import { fromUnits, toUnits } from './money.js';
import { exchangeBoard } from './exchanges.js';
import { MARKET_SEEDS } from './db.js';
import { applyLiveCandle, regenerateKline } from './kline.js';
import { GateMarketFeed, gatePairFor, initMarketCandles, simulatedOrderBook } from './market-candles.js';

/**
 * Read-only public market-data bridge. CoinGecko supplies spot quotes and
 * CoinStats' public exchange page supplies the ranking. Orders, balances and
 * earn products never leave this machine.
 */
export const COIN_SPECS = [
  ['bitcoin', 'BTC/USDT'], ['ethereum', 'ETH/USDT'], ['binancecoin', 'BNB/USDT'],
  ['solana', 'SOL/USDT'], ['ripple', 'XRP/USDT'], ['dogecoin', 'DOGE/USDT'],
  ['cardano', 'ADA/USDT'], ['avalanche-2', 'AVAX/USDT'], ['tron', 'TRX/USDT'],
  ['polkadot', 'DOT/USDT'], ['chainlink', 'LINK/USDT'], ['bitcoin-cash', 'BCH/USDT'],
  ['litecoin', 'LTC/USDT'], ['tether-gold', 'GOLD/USDT'], ['eos', 'EOS/USDT'],
];
const COIN_URL = 'https://api.coingecko.com/api/v3/coins/markets'
  + '?vs_currency=usd&ids=' + COIN_SPECS.map(([id]) => id).join(',')
  + '&price_change_percentage=1h,24h,7d&sparkline=true&locale=en';
const COINSTATS_URL = 'https://coinstats.app/zh/exchanges/';
const LOGO_ALIAS = {
  gateio: 'gate', okex: 'okx', huobipro: 'htx', binance_future: 'binance',
};
const SEED_META = new Map(MARKET_SEEDS.map((seed) => [seed.symbol, seed]));

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function round(value, digits = 8) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(digits));
}
function resample(values, count) {
  const source = values.filter((value) => Number.isFinite(Number(value))).map(Number);
  if (source.length < 2) return Array(count).fill(source[0] || 0);
  return Array.from({ length: count }, (_, i) => source[Math.round(i * (source.length - 1) / (count - 1))]);
}
function shortError(error) {
  return (error?.message || String(error)).slice(0, 160);
}

/** Extract the exchange array embedded in CoinStats' server-rendered RSC payload. */
export function parseCoinStatsExchanges(html) {
  for (const match of String(html).matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/gs)) {
    let chunk;
    try { chunk = JSON.parse('"' + match[1] + '"'); } catch { continue; }
    const pos = chunk.lastIndexOf('"exchanges":[');
    if (pos < 0) continue;
    const start = pos + '"exchanges":'.length;
    let depth = 0; let inString = false; let escaped = false; let end = -1;
    for (let i = start; i < chunk.length; i += 1) {
      const ch = chunk[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '[') depth += 1;
      else if (ch === ']') { depth -= 1; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) continue;
    try {
      const rows = JSON.parse(chunk.slice(start, end + 1));
      if (Array.isArray(rows) && rows.length && rows.some((row) => row?.name && row?.volume24h !== undefined)) return rows;
    } catch { /* try another chunk */ }
  }
  throw new Error('CoinStats 页面里没有找到交易所榜单');
}

function mapExchanges(rows, updatedAt) {
  const ranked = rows
    .filter((row) => Number.isFinite(Number(row.rank)) && Number.isFinite(Number(row.volume24h)))
    .sort((a, b) => num(a.rank) - num(b.rank))
    .slice(0, 15);
  if (ranked.length < 10) throw new Error('CoinStats 返回的交易所数据不完整');
  const totalVolume24 = ranked.reduce((sum, row) => sum + num(row.volume24h), 0) || 1;
  const exchanges = ranked.map((row, index) => {
    const id = String(row.id || `exchange-${index}`);
    return {
      id,
      rank: index + 1,
      name: String(row.name || id),
      logo: `/assets/exchanges/${LOGO_ALIAS[id] || id}.png`,
      volume24: num(row.volume24h),
      volume7d: num(row.volume7d),
      volume30d: num(row.volume1m),
      marketCount: num(row.tickersCount),
      performance24hPct: round(num(row.change24h), 2),
      listed: row.yearEstablished ? String(row.yearEstablished) : '—',
      share: num(row.volume24h) / totalVolume24,
    };
  });
  return {
    source: 'coinstats',
    sourceLabel: 'CoinStats',
    sourceUrl: COINSTATS_URL,
    updatedAt,
    exchanges,
    summary: {
      count: exchanges.length,
      totalVolume24: exchanges.reduce((sum, row) => sum + row.volume24, 0),
      totalVolume7d: exchanges.reduce((sum, row) => sum + row.volume7d, 0),
      totalVolume30d: exchanges.reduce((sum, row) => sum + row.volume30d, 0),
      gainers: exchanges.filter((row) => row.performance24hPct > 0).length,
      decliners: exchanges.filter((row) => row.performance24hPct < 0).length,
      updatedAt,
    },
  };
}

function mapMarkets(rows, coreFallback, now) {
  const byId = new Map(rows.map((row) => [String(row.id), row]));
  const output = [];
  for (const [id, symbol] of COIN_SPECS) {
    const row = byId.get(id);
    if (!row) continue;
    const seed = SEED_META.get(symbol);
    const fallback = coreFallback.market(symbol) || {};
    const price = num(row.current_price, fallback.price || 0);
    if (!(price > 0)) continue;
    const raw = Array.isArray(row.sparkline_in_7d?.price) ? row.sparkline_in_7d.price : [];
    const sparkline = raw.length ? resample(raw.slice(-24), 48) : (fallback.sparkline || []);
    const sparkline7d = raw.length ? resample(raw, 56) : (fallback.sparkline7d || []);
    if (sparkline.length) sparkline[sparkline.length - 1] = price;
    if (sparkline7d.length) sparkline7d[sparkline7d.length - 1] = price;
    const history24h = (raw.length ? raw.slice(-24) : sparkline.slice(-24)).map((value, i, list) => ({
      ts: now - (list.length - 1 - i) * 3_600_000,
      price: i === list.length - 1 ? price : Number(value),
    }));
    output.push({
      symbol,
      baseAsset: seed?.baseAsset || symbol.split('/')[0],
      quoteAsset: seed?.quoteAsset || 'USDT',
      name: seed?.name || row.name,
      tone: seed?.tone || fallback.tone || '#ff913a',
      price,
      change1hPct: round(num(row.price_change_percentage_1h_in_currency ?? row.price_change_percentage_1h), 2),
      change24hPct: round(num(row.price_change_percentage_24h_in_currency ?? row.price_change_percentage_24h), 2),
      change7dPct: round(num(row.price_change_percentage_7d_in_currency ?? row.price_change_percentage_7d), 2),
      high24: num(row.high_24h, price),
      low24: num(row.low_24h, price),
      volume24: num(row.total_volume),
      circulatingSupply: num(row.circulating_supply),
      marketCap: num(row.market_cap),
      updatedAt: Date.parse(row.last_updated) || now,
      sparkline,
      sparkline7d,
      dataSource: 'coingecko',
      _history24h: history24h,
    });
  }
  if (output.length < 10) throw new Error('CoinGecko 返回的币种数据不完整');
  return output;
}

export class MarketDataService {
  constructor(core, db, {
    enabled = true, refreshMs = 30_000, realtimeRefreshMs = 15_000,
    candleRefreshMs = 30_000, fetchImpl = null,
  } = {}) {
    this.core = core;
    this.db = db;
    this.enabled = Boolean(enabled);
    this.refreshMs = Math.max(5000, Number(refreshMs) || 30_000);
    this.realtimeRefreshMs = Math.max(5000, Number(realtimeRefreshMs) || 15_000);
    this.candleRefreshMs = Math.max(15_000, Number(candleRefreshMs) || 30_000);
    this.timer = null;
    this.realtimeTimer = null;
    this.closed = false;
    this.inFlight = null;
    this.realtimeInFlight = null;
    this.lastCandleAttemptAt = 0;
    this.afterUpdate = null;
    this.subscribers = new Set();
    this.liveMarkets = null;
    this.exchangeSnapshot = null;
    this.marketUpdatedAt = 0;
    this.exchangeUpdatedAt = 0;
    this.gateUpdatedAt = 0;
    this.candleUpdatedAt = 0;
    this.klineHydrated = false;
    this.mode = this.enabled ? 'connecting' : 'simulator';
    this.errors = { markets: null, exchanges: null, tickers: null, candles: null };
    this.orderBookCache = new Map();
    this.candleFetchAt = new Map();
    initMarketCandles(db);
    this.gate = new GateMarketFeed(db, { enabled: this.enabled, fetchImpl: fetchImpl || globalThis.fetch });
    if (this.enabled) {
      try {
        this.db.exec('CREATE TABLE IF NOT EXISTS data_cache (key TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)');
        this.loadCache();
      } catch { /* cache is an optimisation, not a requirement */ }
    }
  }

  loadCache() {
    const rows = this.db.prepare('SELECT key, payload, updated_at FROM data_cache').all();
    for (const row of rows) {
      try {
        if (row.key === 'coingecko') {
          const value = JSON.parse(row.payload);
          if (Array.isArray(value.markets) && value.markets.length >= 10) {
            this.liveMarkets = value.markets;
            this.marketUpdatedAt = Number(value.updatedAt) || row.updated_at;
          }
        }
        if (row.key === 'coinstats') {
          const value = JSON.parse(row.payload);
          if (Array.isArray(value.exchanges) && value.exchanges.length >= 10) {
            this.exchangeSnapshot = value;
            this.exchangeUpdatedAt = Number(value.updatedAt) || row.updated_at;
          }
        }
      } catch { /* ignore a damaged cache row */ }
    }
    if (this.liveMarkets || this.exchangeSnapshot) this.mode = 'snapshot';
  }

  saveCache(key, payload, updatedAt) {
    try {
      this.db.prepare('INSERT INTO data_cache (key, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at')
        .run(key, JSON.stringify(payload), updatedAt);
    } catch { /* keep serving the in-memory copy */ }
  }

  markets() {
    const active = new Set(this.db.prepare('SELECT symbol FROM markets WHERE is_active = 1').all().map((row) => row.symbol));
    const coreRows = this.core.markets();
    const metaBySymbol = new Map(coreRows.map((row) => [row.symbol, row]));
    const withMeta = (row) => {
      const meta = metaBySymbol.get(row.symbol);
      if (!meta) return row;
      return {
        ...row,
        isCustom: Boolean(meta.isCustom),
        iconUrl: meta.iconUrl, iconStyle: meta.iconStyle, iconGlyph: meta.iconGlyph, iconSource: meta.iconSource,
        klineMinutes: meta.klineMinutes, klineCount: meta.klineCount, klinePattern: meta.klinePattern,
        klineVolatilityBps: meta.klineVolatilityBps,
        realtimePair: meta.isCustom ? null : gatePairFor(meta.symbol),
      };
    };
    const live = (this.liveMarkets || []).filter((row) => active.has(row.symbol)).map(({ _history24h, ...row }) => withMeta(row));
    if (!this.liveMarkets) {
      return coreRows.map((row) => ({
        ...row,
        dataSource: 'simulator',
        realtimePair: row.isCustom ? null : gatePairFor(row.symbol),
      }));
    }
    const liveSymbols = new Set(live.map((row) => row.symbol));
    const simulated = coreRows.filter((row) => !liveSymbols.has(row.symbol)).map((row) => ({
      ...row,
      dataSource: 'simulator',
      realtimePair: row.isCustom ? null : gatePairFor(row.symbol),
    }));
    return [...live, ...simulated];
  }

  quotes() {
    if (!this.liveMarkets) return this.core.quotes();
    const active = new Set(this.db.prepare('SELECT symbol FROM markets WHERE is_active = 1').all().map((row) => row.symbol));
    const live = this.liveMarkets.filter((row) => active.has(row.symbol)).map((row) => ({
      symbol: row.symbol, price: row.price, change1hPct: row.change1hPct,
      change24hPct: row.change24hPct, change7dPct: row.change7dPct,
      high24: row.high24, low24: row.low24, volume24: row.volume24,
      circulatingSupply: row.circulatingSupply, marketCap: row.marketCap,
      updatedAt: row.updatedAt, dataSource: row.dataSource || 'coingecko',
    }));
    const liveSymbols = new Set(live.map((row) => row.symbol));
    return [...live, ...this.core.quotes().filter((row) => !liveSymbols.has(row.symbol))];
  }

  market(symbol) {
    const found = this.liveMarkets?.find((row) => row.symbol === symbol);
    if (!found || !this.db.prepare('SELECT 1 AS found FROM markets WHERE symbol = ? AND is_active = 1').get(symbol)) {
      const core = this.core.market(symbol);
      return core ? { ...core, realtimePair: core.isCustom ? null : gatePairFor(core.symbol) } : core;
    }
    const { _history24h, ...rest } = found;
    const meta = this.core.market(symbol) || {};
    return {
      ...rest,
      isCustom: Boolean(meta.isCustom),
      iconUrl: meta.iconUrl, iconStyle: meta.iconStyle, iconGlyph: meta.iconGlyph, iconSource: meta.iconSource,
      klineMinutes: meta.klineMinutes, klineCount: meta.klineCount, klinePattern: meta.klinePattern,
      klineVolatilityBps: meta.klineVolatilityBps,
      realtimePair: meta.isCustom ? null : gatePairFor(meta.symbol),
    };
  }

  history(symbol, limit = 120) {
    const found = this.liveMarkets?.find((row) => row.symbol === symbol);
    if (!found || !this.db.prepare('SELECT 1 AS found FROM markets WHERE symbol = ? AND is_active = 1').get(symbol)) return this.core.history(symbol, limit);
    const safeLimit = Math.min(240, Math.max(8, Number(limit) || 120));
    const points = (found._history24h || []).slice(-safeLimit);
    return points.map((point) => ({ ...point, price: round(point.price, 8) }));
  }

  /**
   * Overlay a Gate ticker on a live row. Sparkline tails and market cap follow
   * the new price immediately so every view agrees on the current quote.
   */
  withRealtimeTicker(row, ticker, now) {
    const sparkline = Array.isArray(row.sparkline) && row.sparkline.length
      ? [...row.sparkline.slice(0, -1), ticker.price] : row.sparkline;
    const sparkline7d = Array.isArray(row.sparkline7d) && row.sparkline7d.length
      ? [...row.sparkline7d.slice(0, -1), ticker.price] : row.sparkline7d;
    const supply = Number(row.circulatingSupply) || 0;
    return {
      ...row,
      price: ticker.price,
      change24hPct: ticker.change24hPct,
      high24: ticker.high24,
      low24: ticker.low24,
      volume24: ticker.volume24,
      marketCap: supply > 0 ? ticker.price * supply : row.marketCap,
      updatedAt: now,
      dataSource: 'gate',
      realtimePair: ticker.pair,
      sparkline,
      sparkline7d,
    };
  }

  /** Apply live tickers from Gate to memory and the shared market tables. */
  applyRealtimeTickers(tickers) {
    const now = Date.now();
    const bySymbol = new Map((tickers || [])
      .filter((ticker) => ticker?.symbol && ticker.price > 0)
      .map((ticker) => [ticker.symbol, ticker]));
    if (!bySymbol.size) return 0;
    const activeCore = this.core.markets();
    const previous = new Map((this.liveMarkets || []).map((row) => [row.symbol, row]));
    const customSymbols = new Set(this.db.prepare('SELECT symbol FROM markets WHERE is_custom = 1').all().map((row) => row.symbol));
    const missingHistory = (symbol) => {
      const points = this.core.history(symbol, 120) || [];
      return points.map((point) => ({ ts: Number(point.ts) || now, price: Number(point.price) || 0 }));
    };
    // liveMarkets is the realtime overlay for exchange-mapped built-ins only.
    // Admin-created coins stay owned by the local simulator and are merged from
    // the database by markets()/quotes()/market(). Caching a custom row here
    // made edits invisible until the next ticker poll (or replaced them with
    // an older value after an admin update).
    const rows = activeCore.filter((coreRow) => !customSymbols.has(coreRow.symbol)).map((coreRow) => {
      const oldRow = previous.get(coreRow.symbol);
      const prior = oldRow || { ...coreRow, dataSource: 'coingecko', _history24h: missingHistory(coreRow.symbol) };
      const ticker = bySymbol.get(coreRow.symbol);
      return ticker ? this.withRealtimeTicker(prior, ticker, now) : prior;
    });
    const update = this.db.prepare(`UPDATE markets SET price = ?, open24 = ?, high24 = ?, low24 = ?,
      volume24 = ?, updated_at = ? WHERE symbol = ? AND is_active = 1 AND is_custom = 0`);
    this.db.exec('BEGIN');
    try {
      for (const row of rows) {
        if (!bySymbol.has(row.symbol)) continue;
        const change = Number(row.change24hPct);
        const openPrice = Number.isFinite(change) && change > -99 ? row.price / (1 + change / 100) : row.price;
        update.run(
          Math.max(1, toUnits(round(row.price, 8).toFixed(8))),
          Math.max(1, toUnits(round(openPrice, 8).toFixed(8))),
          Math.max(1, toUnits(round(row.high24, 8).toFixed(8))),
          Math.max(1, toUnits(round(row.low24, 8).toFixed(8))),
          row.volume24, now, row.symbol,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* noop */ }
      throw error;
    }
    this.liveMarkets = rows;
    this.gateUpdatedAt = now;
    this.marketUpdatedAt = Math.max(this.marketUpdatedAt, now);
    this.errors.tickers = null;
    return rows.filter((row) => bySymbol.has(row.symbol)).length;
  }

  async refreshRealtime({ candles = false } = {}) {
    if (!this.enabled || this.closed) return { tickersUpdated: 0, candlesSaved: 0 };
    if (this.realtimeInFlight) return this.realtimeInFlight;
    this.realtimeInFlight = (async () => {
      let tickersUpdated = 0;
      let candlesSaved = 0;
      try {
        const tickers = await this.gate.fetchTickers();
        this.errors.tickers = this.gate.errors.tickers;
        if (tickers.length) {
          tickersUpdated = this.applyRealtimeTickers(tickers);
          if (tickersUpdated) {
            const quotes = this.quotes();
            if (this.afterUpdate) {
              try { this.afterUpdate(quotes); } catch (error) { console.error('[realtime] update hook failed:', error); }
            }
            this.publish(quotes);
          }
        }
      } catch (error) {
        this.errors.tickers = shortError(error);
      }
      const attemptCandles = candles || Date.now() - this.lastCandleAttemptAt >= this.candleRefreshMs;
      if (attemptCandles) {
        this.lastCandleAttemptAt = Date.now();
        try {
          const result = await this.gate.fetchCandles();
          candlesSaved = result.saved;
          this.errors.candles = this.gate.errors.candles || (result.saved === 0 ? 'Gate.io 未返回可用K线' : null);
          if (candlesSaved > 0) this.candleUpdatedAt = this.gate.candleUpdatedAt || Date.now();
        } catch (error) {
          this.errors.candles = shortError(error);
        }
      }
      return { tickersUpdated, candlesSaved };
    })();
    try { return await this.realtimeInFlight; } finally { this.realtimeInFlight = null; }
  }

  /**
   * Public depth for the contract ticket. Built-ins use Gate's spot book, with
   * a short cache; admin-created coins use a deterministic local book.
   */
  async orderbook(symbol, limit = 16) {
    const row = this.db.prepare('SELECT symbol, price, is_custom, is_active FROM markets WHERE symbol = ?').get(symbol);
    if (!row || !row.is_active) return null;
    const safeLimit = Math.max(1, Math.min(24, Number(limit) || 16));
    if (row.is_custom) return { symbol, ...simulatedOrderBook(symbol, fromUnits(row.price), safeLimit) };
    const cached = this.orderBookCache.get(symbol);
    if (cached && Date.now() - cached.cachedAt < 2500) return cached.data;
    try {
      const data = { symbol, ...(await this.gate.fetchOrderBook(symbol, safeLimit)) };
      this.orderBookCache.set(symbol, { cachedAt: Date.now(), data });
      return data;
    } catch (error) {
      if (cached) return cached.data;
      throw error;
    }
  }

  /** Refresh one built-in coin's visible candle interval, at most every 3s. */
  async refreshChart(symbol, interval) {
    if (!this.enabled) return { saved: 0, skipped: true };
    const row = this.db.prepare('SELECT is_custom, is_active, kline_minutes FROM markets WHERE symbol = ?').get(symbol);
    if (!row || !row.is_active || row.is_custom) return { saved: 0, skipped: true };
    const minutes = Number(interval) || Number(row.kline_minutes) || 15;
    const key = `${symbol}:${minutes}`;
    const now = Date.now();
    if (now - (this.candleFetchAt.get(key) || 0) < 3000) return { saved: 0, cached: true };
    this.candleFetchAt.set(key, now);
    try {
      const saved = await this.gate.fetchCandlesFor(symbol, minutes);
      this.candleUpdatedAt = Date.now();
      this.errors.candles = null;
      return { saved };
    } catch (error) {
      this.errors.candles = shortError(error);
      return { saved: 0, error: this.errors.candles };
    }
  }

  exchangeBoard() {
    if (this.exchangeSnapshot) return this.exchangeSnapshot;
    const fallback = exchangeBoard(this.markets());
    return { ...fallback, source: 'fallback', sourceLabel: '备用行情数据', updatedAt: this.marketUpdatedAt || fallback.updatedAt };
  }

  status() {
    return {
      mode: this.mode,
      live: this.mode === 'live',
      refreshMs: this.refreshMs,
      realtimeRefreshMs: this.realtimeRefreshMs,
      updatedAt: Math.max(this.marketUpdatedAt, this.exchangeUpdatedAt, this.gateUpdatedAt) || 0,
      markets: {
        provider: this.gateUpdatedAt ? 'Gate.io' : 'CoinGecko',
        updatedAt: Math.max(this.marketUpdatedAt, this.gateUpdatedAt),
        ok: Boolean(this.liveMarkets), error: this.errors.markets || this.errors.tickers,
      },
      exchanges: { provider: 'CoinStats', updatedAt: this.exchangeUpdatedAt, ok: Boolean(this.exchangeSnapshot), error: this.errors.exchanges },
      kline: {
        provider: 'Gate.io', updatedAt: this.candleUpdatedAt || 0, ok: Boolean(this.candleUpdatedAt),
        error: this.errors.candles || this.errors.tickers,
      },
      notice: '实时价格、24h 成交额与K线来自 Gate.io；长期指标与交易所榜单作为公开市场参考。充值与提现通过 USDT 链上地址结算。',
    };
  }

  async fetchJson(url) {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'LumenExchange/1.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async fetchCoinStats() {
    const response = await fetch(COINSTATS_URL, {
      headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; LumenExchangeSandbox/1.0)', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return parseCoinStatsExchanges(await response.text());
  }

  applyMarkets(mapped) {
    const now = Date.now();
    const active = new Set(this.db.prepare('SELECT symbol FROM markets WHERE is_active = 1').all().map((row) => row.symbol));
    mapped = mapped.filter((row) => active.has(row.symbol));
    const update = this.db.prepare('UPDATE markets SET price = ?, open24 = ?, high24 = ?, low24 = ?, volume24 = ?, updated_at = ? WHERE symbol = ?');
    const remove = this.db.prepare('DELETE FROM price_points WHERE symbol = ?');
    const insert = this.db.prepare('INSERT INTO price_points (symbol, ts, price) VALUES (?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      for (const row of mapped) {
        const change24 = Number(row.change24hPct);
        const openPrice = Number.isFinite(change24) && change24 > -99
          ? Math.max(0.00000001, row.price / (1 + change24 / 100))
          : row.price;
        const priceUnits = toUnits(round(row.price, 8).toFixed(8));
        update.run(
          priceUnits, toUnits(round(openPrice, 8).toFixed(8)),
          toUnits(round(row.high24, 8).toFixed(8)),
          toUnits(round(row.low24, 8).toFixed(8)), row.volume24, now, row.symbol,
        );
        remove.run(row.symbol);
        for (const point of row._history24h || []) {
          insert.run(row.symbol, point.ts, toUnits(round(point.price, 8).toFixed(8)));
        }
        applyLiveCandle(this.db, row.symbol, priceUnits, now);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    // The seeded candles are generated from the offline seed prices. The first
    // live refresh replaces that baseline with the real public quote; rebuild
    // the primary series once so its history agrees with the live market.
    // Later refreshes only fold the new tick into the newest candle.
    if (!this.klineHydrated && mapped.length) {
      try {
        for (const row of mapped) {
          const fresh = this.db.prepare('SELECT * FROM markets WHERE symbol = ?').get(row.symbol);
          if (fresh) regenerateKline(this.db, row.symbol, fresh);
        }
        this.klineHydrated = true;
      } catch (error) {
        this.errors.markets = shortError(error);
        throw error;
      }
    }
    this.liveMarkets = mapped;
    this.marketUpdatedAt = now;
    this.errors.markets = null;
  }

  async refresh() {
    if (!this.enabled || this.closed) return this.status();
    if (this.inFlight) return this.inFlight;
    this.inFlight = (async () => {
      let marketChanged = false;
      const [coinResult, exchangeResult] = await Promise.allSettled([
        this.fetchJson(COIN_URL),
        this.fetchCoinStats(),
      ]);
      if (coinResult.status === 'fulfilled') {
        try {
          const mapped = mapMarkets(coinResult.value, this.core, Date.now());
          this.applyMarkets(mapped);
          this.saveCache('coingecko', { updatedAt: this.marketUpdatedAt, markets: mapped }, this.marketUpdatedAt);
          marketChanged = true;
        } catch (error) {
          this.errors.markets = shortError(error);
        }
      } else {
        this.errors.markets = shortError(coinResult.reason);
      }
      if (exchangeResult.status === 'fulfilled') {
        try {
          const snapshot = mapExchanges(exchangeResult.value, Date.now());
          this.exchangeSnapshot = snapshot;
          this.exchangeUpdatedAt = snapshot.updatedAt;
          this.errors.exchanges = null;
          this.saveCache('coinstats', snapshot, snapshot.updatedAt);
        } catch (error) {
          this.errors.exchanges = shortError(error);
        }
      } else {
        this.errors.exchanges = shortError(exchangeResult.reason);
      }
      if (coinResult.status === 'fulfilled' && exchangeResult.status === 'fulfilled' && !this.errors.markets && !this.errors.exchanges) {
        this.mode = 'live';
      } else if (this.liveMarkets || this.exchangeSnapshot) {
        this.mode = 'snapshot';
      }
      if (marketChanged) {
        const quotes = this.quotes();
        if (this.afterUpdate) {
          try { this.afterUpdate(quotes); } catch (error) { console.error('[live-data] update hook failed:', error); }
        }
        this.publish(quotes);
      }
      await this.refreshRealtime({ candles: true });
      if (this.gateUpdatedAt && this.mode === 'connecting') this.mode = 'snapshot';
      return this.status();
    })();
    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  start(afterUpdate) {
    this.afterUpdate = afterUpdate;
    if (!this.enabled) { this.core.start(afterUpdate); return; }
    if (this.timer || this.closed) return;
    this.timer = setInterval(() => {
      this.refresh().catch((error) => { this.errors.markets = shortError(error); });
    }, this.refreshMs);
    this.timer.unref?.();
    this.realtimeTimer = setInterval(() => {
      this.refreshRealtime().catch((error) => { this.errors.tickers = shortError(error); });
    }, this.realtimeRefreshMs);
    this.realtimeTimer.unref?.();
  }

  stop() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.realtimeTimer) clearInterval(this.realtimeTimer);
    this.realtimeTimer = null;
    this.core.stop();
  }

  subscribe(listener) {
    if (!this.enabled) return this.core.subscribe(listener);
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  publish(quotes) {
    for (const listener of this.subscribers) {
      try { listener(quotes); } catch { /* ignore */ }
    }
  }
}
