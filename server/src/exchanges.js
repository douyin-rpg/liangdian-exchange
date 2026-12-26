/**
 * Simulated exchange desks used by the CoinStats-inspired exchange board.
 * Volumes are derived from the local market snapshot so the numbers stay
 * internally consistent; names, logos and dates are display metadata only.
 */
export const EXCHANGE_SEEDS = [
  { id: 'binance', name: 'Binance', share: 0.338, d7: 9.36, d30: 70.5, marketCount: 1646, performance24hPct: 51.39, listed: 'Jul 2017' },
  { id: 'coinbase', name: 'Coinbase', share: 0.160, d7: 9.86, d30: 81.4, marketCount: 900, performance24hPct: 82.72, listed: '—' },
  { id: 'kucoin', name: 'KuCoin', share: 0.112, d7: 6.36, d30: 42.3, marketCount: 967, performance24hPct: 37.68, listed: 'Aug 2017' },
  { id: 'gate', name: 'Gate.io', share: 0.092, d7: 8.47, d30: 58.5, marketCount: 1678, performance24hPct: 33.13, listed: 'Jan 2013' },
  { id: 'okx', name: 'OKX', share: 0.079, d7: 9.45, d30: 71.2, marketCount: 1260, performance24hPct: 51.49, listed: 'Jan 2014' },
  { id: 'kraken', name: 'Kraken', share: 0.058, d7: 9.08, d30: 65.9, marketCount: 1414, performance24hPct: 84.28, listed: 'Jul 2011' },
  { id: 'htx', name: 'HTX', share: 0.043, d7: 7.08, d30: 57.6, marketCount: 630, performance24hPct: 54.98, listed: 'Sep 2013' },
  { id: 'poloniex', name: 'Poloniex', share: 0.034, d7: 8.36, d30: 57.7, marketCount: 895, performance24hPct: 8.79, listed: 'Jan 2014' },
  { id: 'bitstamp', name: 'Bitstamp', share: 0.024, d7: 8.91, d30: 53.0, marketCount: 251, performance24hPct: 109.59, listed: 'Jul 2011' },
  { id: 'gemini', name: 'Gemini', share: 0.018, d7: 14.5, d30: 150.0, marketCount: 292, performance24hPct: 5.09, listed: 'Oct 2014' },
  { id: 'cexio', name: 'CEX.IO', share: 0.014, d7: 7.89, d30: 44.5, marketCount: 729, performance24hPct: 1279.09, listed: 'Jun 2013' },
  { id: 'bitso', name: 'Bitso', share: 0.010, d7: 22.69, d30: 150.1, marketCount: 46, performance24hPct: 4.67, listed: 'May 2014' },
  { id: 'bitget', name: 'Bitget', share: 0.007, d7: 8.65, d30: 60.4, marketCount: 3651, performance24hPct: -86.09, listed: '2018' },
  { id: 'bybit', name: 'Bybit', share: 0.006, d7: 9.24, d30: 68.8, marketCount: 494, performance24hPct: 32.85, listed: '2018' },
  { id: 'upbit', name: 'Upbit', share: 0.005, d7: 8.74, d30: 56.8, marketCount: 934, performance24hPct: 16.95, listed: 'Oct 2017' },
];

export function exchangeBoard(markets) {
  const list = Array.isArray(markets) ? markets : [];
  const totalVolume24 = list.reduce((sum, market) => sum + Number(market.volume24 || 0), 0);
  const totalMarketCap = list.reduce((sum, market) => sum + Number(market.marketCap || 0), 0);
  const updatedAt = list.reduce((latest, market) => Math.max(latest, Number(market.updatedAt || 0)), 0) || Date.now();

  const exchanges = EXCHANGE_SEEDS.map((seed) => {
    const volume24 = totalVolume24 * seed.share;
    return {
      id: seed.id,
      rank: 0,
      name: seed.name,
      logo: `/assets/exchanges/${seed.id}.png`,
      volume24,
      volume7d: volume24 * seed.d7,
      volume30d: volume24 * seed.d30,
      marketCount: seed.marketCount,
      performance24hPct: seed.performance24hPct,
      listed: seed.listed,
      share: seed.share,
      volume7Factor: seed.d7,
      volume30Factor: seed.d30,
    };
  }).sort((a, b) => b.volume24 - a.volume24).map((row, index) => ({ ...row, rank: index + 1 }));

  return {
    exchanges,
    summary: {
      count: exchanges.length,
      totalVolume24,
      totalVolume7d: exchanges.reduce((sum, row) => sum + row.volume7d, 0),
      totalVolume30d: exchanges.reduce((sum, row) => sum + row.volume30d, 0),
      totalMarketCap,
      gainers: exchanges.filter((row) => row.performance24hPct > 0).length,
      decliners: exchanges.filter((row) => row.performance24hPct < 0).length,
      updatedAt,
    },
    updatedAt,
  };
}
