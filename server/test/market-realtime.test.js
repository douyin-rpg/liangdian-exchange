import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKET_SEEDS, openDatabase } from '../src/db.js';
import { initCoinCatalog, createCoin, updateCoin } from '../src/coins.js';
import { MarketSimulator } from '../src/market.js';
import { MarketDataService } from '../src/live-data.js';
import { chartCandles, KLINE_INTERVALS } from '../src/kline.js';
import {
  gatePairFor, normalizeGateTicker, parseGateCandles, readGateCandles,
} from '../src/market-candles.js';

const GATE_INTERVAL_SECONDS = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 };
const MOCK_PRICES = { BTC: 50000, ETH: 2500, BNB: 400, SOL: 80, XRP: 0.6, DOGE: 0.12, ADA: 0.5, AVAX: 25,
  TRX: 0.1, DOT: 6, LINK: 12, BCH: 350, LTC: 70, XAUT: 3300, A: 0.123 };

function jsonResponse(payload) {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** A deterministic Gate-shaped HTTP boundary: no real network is touched. */
function fakeGateFetch(url) {
  const parsed = new URL(url);
  const pair = parsed.searchParams.get('currency_pair');
  const base = pair?.split('_')[0];
  const price = MOCK_PRICES[base] ?? 1;
  if (parsed.pathname.endsWith('/spot/tickers')) {
    return Promise.resolve(jsonResponse([{
      currency_pair: pair, last: String(price), change_percentage: '5.25',
      high_24h: String(price * 1.1), low_24h: String(price * 0.9),
      quote_volume: '123456.78', base_volume: '999.5',
    }]));
  }
  if (parsed.pathname.endsWith('/spot/candlesticks')) {
    const interval = GATE_INTERVAL_SECONDS[parsed.searchParams.get('interval')] || 900;
    const limit = Number(parsed.searchParams.get('limit')) || 120;
    const closeTs = 1_800_000_000 + (limit - 1) * interval;
    const rows = Array.from({ length: limit }, (_, index) => {
      const ts = closeTs - (limit - 1 - index) * interval;
      return [String(ts), '12345.6', String(price), String(price * 1.02), String(price * 0.98),
        String(price * 0.99), '321.4', index === limit - 1 ? 'false' : 'true'];
    });
    return Promise.resolve(jsonResponse(rows));
  }
  if (parsed.pathname.endsWith('/spot/order_book')) {
    return Promise.resolve(jsonResponse({
      currency_pair: pair,
      asks: [['50003', '3'], ['50001', '1'], ['50002', '2']],
      bids: [['49998', '2'], ['50000', '1'], ['49999', '4']],
    }));
  }
  return Promise.resolve(new Response('not found', { status: 404 }));
}

test('Gate helpers map pairs and parse OHLCV rows without changing their units', () => {
  assert.equal(gatePairFor('BTC/USDT'), 'BTC_USDT');
  assert.equal(gatePairFor('GOLD/USDT'), 'XAUT_USDT');
  assert.equal(gatePairFor('EOS/USDT'), 'A_USDT');
  assert.deepEqual(parseGateCandles([
    ['1700000000', '100.5', '10.5', '11.5', '9.5', '10', '9', 'true'],
    ['1700000000', '100.5', '10.5', '11.5', '9.5', '10', '9', 'false'],
  ]), [{
    ts: 1700000000000, open: 10, high: 11.5, low: 9.5, close: 10.5, volume: 100.5, baseVolume: 9,
  }]);
  assert.deepEqual(normalizeGateTicker('BTC/USDT', {
    currency_pair: 'BTC_USDT', last: '50000', change_percentage: '5.256',
    high_24h: '51000', low_24h: '45000', quote_volume: '123456.78', base_volume: '2.4',
  }, 123), {
    symbol: 'BTC/USDT', pair: 'BTC_USDT', provider: 'Gate.io', price: 50000, change24hPct: 5.26,
    high24: 51000, low24: 45000, volume24: 123456.78, baseVolume: 2.4, updatedAt: 123, dataSource: 'gate',
  });
});

test('live market feed uses real Gate-shaped OHLCV for built-ins, but never overrides admin-created coins', async () => {
  const db = openDatabase(':memory:');
  initCoinCatalog(db);
  const core = new MarketSimulator(db, { tickMs: 0 });
  const beforeCustom = db.prepare('SELECT price, volume24 FROM markets WHERE symbol = ?').get('TST/USDT');
  assert.equal(beforeCustom, undefined);
  createCoin(db, {
    symbol: 'TST/USDT', name: 'Test Coin', price: 2, change24hPct: 4, high24: 3, low24: 1,
    volume24: 5000, circulatingSupply: 100000, sortOrder: 1000, tone: '#38bdf8',
    klineMinutes: 15, klineCount: 120, klinePattern: 'follow', klineVolatilityBps: 300,
  });
  const service = new MarketDataService(core, db, { enabled: true, fetchImpl: fakeGateFetch });
  const result = await service.refreshRealtime({ candles: true });
  assert.deepEqual(result, { tickersUpdated: MARKET_SEEDS.length, candlesSaved: MARKET_SEEDS.length * 7 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM market_candles').get().n, MARKET_SEEDS.length * 7 * 120);
  assert.equal(db.prepare('SELECT COUNT(DISTINCT interval_minutes) AS n FROM market_candles').get().n, 7);
  assert.deepEqual(service.errors, { markets: null, exchanges: null, tickers: null, candles: null });
  assert.equal(service.status().markets.provider, 'Gate.io');
  assert.equal(service.status().kline.ok, true);

  const btc = service.markets().find((row) => row.symbol === 'BTC/USDT');
  assert.equal(btc.price, 50000);
  assert.equal(btc.change24hPct, 5.25);
  assert.equal(btc.volume24, 123456.78);
  assert.equal(btc.dataSource, 'gate');
  assert.equal(btc.realtimePair, 'BTC_USDT');
  const gold = service.markets().find((row) => row.symbol === 'GOLD/USDT');
  const eos = service.markets().find((row) => row.symbol === 'EOS/USDT');
  assert.equal(gold.price, 3300);
  assert.equal(gold.realtimePair, 'XAUT_USDT');
  assert.equal(eos.price, 0.123);
  assert.equal(eos.realtimePair, 'A_USDT');
  const custom = service.markets().find((row) => row.symbol === 'TST/USDT');
  assert.equal(custom.dataSource, 'simulator');
  assert.equal(custom.price, 2);
  assert.equal(custom.volume24, 5000);

  const btcChart = chartCandles(db, 'BTC/USDT', 15);
  assert.equal(btcChart.candleSource, 'gate');
  assert.equal(btcChart.isLive, true);
  assert.equal(btcChart.interval, 15);
  assert.equal(btcChart.count, 120);
  assert.equal(btcChart.candles.at(-1).close, 50000);
  for (const minutes of KLINE_INTERVALS) {
    assert.equal(chartCandles(db, 'BTC/USDT', minutes).candleSource, 'gate');
  }
  const customChart = chartCandles(db, 'TST/USDT', 15);
  assert.equal(customChart.candleSource, 'simulated');
  assert.equal(customChart.isLive, false);
  assert.equal(customChart.candles.at(-1).close, 2);
  const book = await service.orderbook('BTC/USDT', 3);
  assert.equal(book.source, 'gate');
  assert.deepEqual(book.asks.map((level) => level.price), [50001, 50002, 50003]);
  assert.deepEqual(book.bids.map((level) => level.price), [50000, 49999, 49998]);
  const localBook = await service.orderbook('TST/USDT', 4);
  assert.equal(localBook.source, 'simulator');
  assert.equal(localBook.asks.length, 4);
  assert.equal(localBook.bids.length, 4);
  const refreshedCandles = await service.refreshChart('BTC/USDT', 1);
  assert.equal(refreshedCandles.saved, 120);
  assert.equal((await service.refreshChart('TST/USDT', 15)).skipped, true);

  // A direct update cannot turn an exchange-mapped built-in into a custom coin.
  updateCoin(db, 'BTC', { price: 1, volume24: 1, change24hPct: 999, klinePattern: 'pump' });
  const protectedBtc = db.prepare('SELECT price, open24, volume24, kline_pattern FROM markets WHERE symbol = ?').get('BTC/USDT');
  assert.equal(protectedBtc.price, 50000 * 1e8);
  assert.equal(protectedBtc.volume24, 123456.78);
  assert.ok(Math.abs((protectedBtc.price / protectedBtc.open24 - 1) * 100 - 5.25) < 0.01);
  assert.equal(protectedBtc.kline_pattern, 'follow');
  assert.equal(chartCandles(db, 'BTC/USDT', 15).candles.at(-1).close, 50000);

  // An admin-created coin still owns its editable turnover and K-line policy.
  updateCoin(db, 'TST', { volume24: 9000, change24hPct: 12, klinePattern: 'pump', klineVolatilityBps: 800 });
  // Admin edits are visible immediately, without waiting for another ticker poll.
  assert.equal(service.markets().find((row) => row.symbol === 'TST/USDT').volume24, 9000);
  assert.equal(service.quotes().find((row) => row.symbol === 'TST/USDT').volume24, 9000);
  assert.equal(service.market('TST/USDT').volume24, 9000);
  const refreshed = await service.refreshRealtime();
  assert.equal(refreshed.tickersUpdated, MARKET_SEEDS.length);
  const edited = service.markets().find((row) => row.symbol === 'TST/USDT');
  assert.equal(edited.volume24, 9000);
  assert.equal(edited.change24hPct, 12);
  const editedChart = chartCandles(db, 'TST/USDT', 15);
  assert.equal(editedChart.candleSource, 'simulated');
  assert.equal(editedChart.candles.length, 120);
  assert.equal(editedChart.candles.at(-1).close, 2);
  const row = db.prepare('SELECT kline_pattern, kline_volatility_bps FROM markets WHERE symbol = ?').get('TST/USDT');
  assert.equal(row.kline_pattern, 'pump');
  assert.equal(row.kline_volatility_bps, 800);

  // A ticker response with only live symbols still leaves the custom market intact.
  assert.equal(service.markets().find((candidate) => candidate.symbol === 'TST/USDT').volume24, 9000);
  assert.equal(readGateCandles(db, 'TST/USDT', 15), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM market_candles WHERE symbol = ?').get('TST/USDT').n, 0);
  db.close();
});
