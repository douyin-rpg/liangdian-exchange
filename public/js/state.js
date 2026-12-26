import { setCoinIcons } from './charts.js';

export const state = {
  user: null,
  markets: [],
  dataStatus: null,
  streamStatus: 'offline',
  listeners: new Set(),
};

function emit(event) {
  for (const listener of [...state.listeners]) {
    try { listener(event); } catch (error) { console.error('[state listener]', error); }
  }
}

export function subscribe(listener) {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

export function setMarkets(markets) {
  state.markets = Array.isArray(markets) ? markets : [];
  setCoinIcons(state.markets);
  emit({ type: 'markets' });
}

export function setStreamStatus(status) {
  if (state.streamStatus === status) return;
  state.streamStatus = status;
  emit({ type: 'stream', status });
}

export function setDataStatus(dataStatus) {
  state.dataStatus = dataStatus && typeof dataStatus === 'object' ? dataStatus : null;
  emit({ type: 'data-status' });
}

export function marketBySymbol(symbol) {
  return state.markets.find((market) => market.symbol === symbol) || null;
}

export function updateQuotes(quotes) {
  if (!Array.isArray(quotes) || quotes.length === 0) return;
  const next = [...state.markets];
  for (const quote of quotes) {
    const index = next.findIndex((market) => market.symbol === quote.symbol);
    if (index === -1) continue;
    const previous = next[index];
    const sparkline = Array.isArray(previous.sparkline) ? [...previous.sparkline] : [];
    if (sparkline.length) {
      if (sparkline[sparkline.length - 1] !== quote.price) sparkline.push(quote.price);
      if (sparkline.length > 48) sparkline.splice(0, sparkline.length - 48);
    }
    const sparkline7d = Array.isArray(previous.sparkline7d) ? [...previous.sparkline7d] : [];
    if (sparkline7d.length) sparkline7d[sparkline7d.length - 1] = quote.price;
    next[index] = { ...previous, ...quote, sparkline, sparkline7d };
  }
  state.markets = next;
  emit({ type: 'prices', quotes });
}

export function resetState() {
  state.user = null;
  state.markets = [];
  state.dataStatus = null;
  state.streamStatus = 'offline';
  emit({ type: 'reset' });
}
