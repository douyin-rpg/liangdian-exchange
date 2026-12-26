import { changeBalance, withTransaction, writeLedger } from './db.js';
import { AppError, notFound } from './errors.js';
import { fromUnits, quoteAmount, toUnits, UNIT } from './money.js';

const YEAR_MS = 365 * 86_400_000;

/**
 * These bots are paper strategies inside the platform's existing simulated
 * account. Funds move out of available USDT and are marked in the user's
 * locked USDT while a bot runs. No external exchange order is ever placed.
 */
export const BOT_STRATEGIES = [
  {
    id: 'spot_grid', name: '现货网格', category: 'spot', risk: '中风险',
    tagline: '震荡行情 · 区间低买高卖',
    description: '在设定的价格区间内建立网格仓位，价格每下穿一格买入、上穿一格卖出，赚取区间波动收益。',
    highlights: ['自动低买高卖', '区间外暂停交易', '随时停止并释放资产'],
    minAmount: 50, defaultSymbol: 'BTC/USDT',
  },
  {
    id: 'futures_grid', name: '合约网格', category: 'futures', risk: '高风险',
    tagline: '永续合约 · 杠杆放大 · 区间网格',
    description: '使用合约保证金在区间内执行网格策略。杠杆会同时放大盈利与亏损，并可能触发风险退出。',
    highlights: ['1–20 倍杠杆', '多空双向行情', '保证金不足自动停止'],
    minAmount: 50, defaultSymbol: 'BTC/USDT',
  },
  {
    id: 'futures_martingale', name: '合约马丁格尔', category: 'futures', risk: '高风险',
    tagline: '分批加仓 · 摊薄成本 · 自动止盈',
    description: '价格向持仓方向反向波动达到阈值时分批加仓，降低平均持仓成本；反弹到止盈目标后平仓。',
    highlights: ['可设最大加仓次数', '自动计算均价', '止盈后自动开启下一轮'],
    minAmount: 50, defaultSymbol: 'BTC/USDT',
  },
  {
    id: 'trend_following', name: '趋势跟踪', category: 'futures', risk: '中风险',
    tagline: '突破开仓 · 移动保护 · 趋势止盈',
    description: '价格突破观察阈值后顺势开仓，使用止损、止盈和回撤保护锁定趋势利润，适合单边行情。',
    highlights: ['支持做多/做空/双向', '移动保护', '止损自动离场'],
    minAmount: 50, defaultSymbol: 'BTC/USDT',
  },
  {
    id: 'cash_carry', name: '期现套利', category: 'arbitrage', risk: '低风险',
    tagline: '模拟基差 · 持有时间累积',
    description: '以设定的参考年化收益率，按实际运行时间累计模拟期现基差收益。收益会随行情波动，不承诺兑付。',
    highlights: ['低波动参考策略', '收益随时可停止释放', '按秒级时间累计'],
    minAmount: 50, defaultSymbol: 'BTC/USDT',
  },
];

const STRATEGY_MAP = new Map(BOT_STRATEGIES.map((item) => [item.id, item]));
const GRID_STRATEGIES = new Set(['spot_grid', 'futures_grid']);

export function botStrategy(id) {
  return STRATEGY_MAP.get(id) || null;
}

export function listBotStrategies() {
  return BOT_STRATEGIES;
}

export function initBots(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS trading_bots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      strategy TEXT NOT NULL,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      principal INTEGER NOT NULL,
      value INTEGER NOT NULL,
      pnl INTEGER NOT NULL DEFAULT 0,
      config TEXT NOT NULL DEFAULT '{}',
      state TEXT NOT NULL DEFAULT '{}',
      trades_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      stopped_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS trading_bots_user ON trading_bots(user_id, id DESC);
    CREATE INDEX IF NOT EXISTS trading_bots_running ON trading_bots(status);
    CREATE TABLE IF NOT EXISTS bot_trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bot_id INTEGER NOT NULL REFERENCES trading_bots(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL,
      symbol TEXT NOT NULL,
      strategy TEXT NOT NULL,
      side TEXT NOT NULL,
      price INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      notional INTEGER NOT NULL,
      pnl INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bot_trades_bot ON bot_trades(bot_id, id DESC);
    CREATE INDEX IF NOT EXISTS bot_trades_user ON bot_trades(user_id, id DESC);
  `);
}

function unitsFromInput(raw, label, code = 'INVALID_AMOUNT') {
  try {
    return toUnits(String(raw ?? ''), label);
  } catch (error) {
    throw new AppError(code, error.message, 400);
  }
}

function percentInput(raw, fallback, { min = 0.05, max = 100, label = '百分比' } = {}) {
  const value = raw == null || raw === '' ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new AppError('INVALID_PARAMETER', `${label}需在 ${min}–${max} 之间`, 400);
  }
  return Math.round(value * 1000) / 1000;
}

function intInput(raw, fallback, { min, max, label = '参数' } = {}) {
  const value = raw == null || raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new AppError('INVALID_PARAMETER', `${label}需为 ${min}–${max} 的整数`, 400);
  }
  return value;
}

function directionInput(raw, fallback = 'long') {
  const value = raw == null || raw === '' ? fallback : String(raw);
  if (!['long', 'short', 'both'].includes(value)) {
    throw new AppError('INVALID_PARAMETER', '交易方向不正确', 400);
  }
  return value;
}

function getMarket(db, symbol) {
  const normalized = String(symbol || 'BTC/USDT').toUpperCase();
  const market = db.prepare('SELECT * FROM markets WHERE symbol = ? AND is_active = 1').get(normalized);
  if (!market) throw new AppError('MARKET_NOT_FOUND', '交易对不存在或已下架', 400);
  if (market.price <= 0) throw new AppError('MARKET_UNAVAILABLE', '当前交易对暂无有效价格', 409);
  return market;
}

function gridLevel(price, lower, upper, grids) {
  if (price <= lower) return 1;
  if (price >= upper) return grids;
  const step = (upper - lower) / grids;
  return Math.min(grids, Math.max(1, Math.floor((price - lower) / step) + 1));
}

function tradeInsert(db, bot, trade) {
  db.prepare(
    `INSERT INTO bot_trades
       (bot_id, user_id, symbol, strategy, side, price, quantity, notional, pnl, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    bot.id, bot.user_id, bot.symbol, bot.strategy, trade.side,
    Math.max(0, Math.round(trade.price)), Math.max(0, Math.round(trade.quantity)),
    Math.max(0, Math.round(trade.notional)), Math.round(trade.pnl || 0),
    trade.reason, trade.at,
  );
}

function signedPnl(qty, entry, price, direction) {
  let delta = price - entry;
  if (direction === 'short') delta = -delta;
  if (delta === 0 || qty <= 0) return 0;
  const absolute = quoteAmount(qty, Math.abs(delta));
  return delta > 0 ? absolute : -absolute;
}

function initialGridState({ principal, price, lower, upper, grids, leverage, futures }) {
  const notional = futures ? Math.round(principal * leverage) : principal;
  // Half of the strategy notional is committed to the base asset at start.
  const budget = Math.floor(notional / 2);
  const qty = Math.floor((budget * UNIT) / price);
  const spent = quoteAmount(qty, price);
  return {
    lower, upper, grids, notional, leverage: futures ? leverage : 1, futures: Boolean(futures),
    cash: Math.max(0, notional - spent), qty, avgCost: price, lastLevel: gridLevel(price, lower, upper, grids),
    realized: 0, trades: 0,
  };
}

function advanceGrid(db, bot, state, price, now) {
  const step = (state.upper - state.lower) / state.grids;
  let level = gridLevel(price, state.lower, state.upper, state.grids);
  const orderBudget = Math.floor(state.notional / state.grids);

  // Price crossed downwards: buy one grid slice at each level crossed.
  while (state.lastLevel > level) {
    const fill = Math.round(state.lower + (state.lastLevel - 1) * step);
    const qty = Math.floor((orderBudget * UNIT) / fill);
    const spend = quoteAmount(qty, fill);
    if (qty <= 0 || spend <= 0 || spend > state.cash) { state.lastLevel -= 1; continue; }
    const oldQty = state.qty;
    state.cash -= spend;
    state.qty += qty;
    state.avgCost = Math.round(state.avgCost + ((fill - state.avgCost) * qty) / (oldQty + qty));
    state.lastLevel -= 1;
    state.trades += 1;
    tradeInsert(db, bot, {
      side: 'buy', price: fill, quantity: qty, notional: spend, pnl: 0,
      reason: `网格买入 · 第 ${state.lastLevel + 1} 档`, at: now,
    });
  }

  // Price crossed upwards: sell one grid slice at each level crossed.
  while (state.lastLevel < level) {
    // The first sell happens at the upper boundary of the level we are
    // currently in (level 2 → cross 48k, not the 47k boundary just below us).
    const fill = Math.round(state.lower + (state.lastLevel + 1) * step);
    const desired = Math.floor((orderBudget * UNIT) / fill);
    const qty = Math.min(state.qty, desired);
    if (qty > 0) {
      const proceeds = quoteAmount(qty, fill);
      const pnl = proceeds - quoteAmount(qty, state.avgCost);
      state.cash += proceeds;
      state.qty -= qty;
      state.realized += pnl;
      state.trades += 1;
      tradeInsert(db, bot, {
        side: 'sell', price: fill, quantity: qty, notional: proceeds, pnl,
        reason: `网格卖出 · 第 ${state.lastLevel + 1} 档`, at: now,
      });
    }
    state.lastLevel += 1;
  }

  const gross = state.cash + quoteAmount(state.qty, price);
  return state.futures ? bot.principal + gross - state.notional : gross;
}

function advanceMartingale(db, bot, state, price, now) {
  const before = signedPnl(state.qty, state.entryPrice, price, state.direction);
  let value = bot.principal + state.realized + before;
  const entryMove = state.entryPrice ? ((price - state.entryPrice) / state.entryPrice) * 100 : 0;
  const favourable = state.direction === 'long' ? entryMove : -entryMove;
  const addTriggered = state.direction === 'long'
    ? price <= Math.round(state.lastAddPrice * (1 - state.addStepPct / 100))
    : price >= Math.round(state.lastAddPrice * (1 + state.addStepPct / 100));

  if (favourable >= state.takeProfitPct && state.qty > 0) {
    // Lock the cycle's PnL and start a new cycle at the current price.
    state.realized += before;
    state.qty = Math.floor((state.notional * UNIT) / price);
    state.baseQty = state.qty;
    state.entryPrice = price;
    state.lastAddPrice = price;
    state.adds = 0;
    state.trades = (state.trades || 0) + 1;
    tradeInsert(db, bot, {
      side: state.direction === 'long' ? 'sell' : 'buy', price, quantity: state.qty,
      notional: quoteAmount(state.qty, price), pnl: before,
      reason: '达到止盈目标 · 自动平仓并开始下一轮', at: now,
    });
    value = bot.principal + state.realized;
    state.unrealized = 0;
    return value;
  }

  if (addTriggered && state.adds < state.maxAdds && state.qty > 0) {
    const addQty = Math.max(1, Math.floor(state.baseQty * (2 ** Math.min(state.adds, 5))));
    const newQty = state.qty + addQty;
    state.entryPrice = Math.round(state.entryPrice + (price - state.entryPrice) * (addQty / newQty));
    state.qty = newQty;
    state.adds += 1;
    state.lastAddPrice = price;
    state.trades = (state.trades || 0) + 1;
    tradeInsert(db, bot, {
      side: state.direction === 'long' ? 'buy' : 'sell', price, quantity: addQty,
      notional: quoteAmount(addQty, price), pnl: 0,
      reason: `逆向波动 ${state.addStepPct}% · 第 ${state.adds} 次加仓`, at: now,
    });
  }
  state.unrealized = signedPnl(state.qty, state.entryPrice, price, state.direction);
  value = bot.principal + state.realized + state.unrealized;
  return value;
}

function advanceTrend(db, bot, state, price, now) {
  const changePct = state.anchorPrice ? ((price - state.anchorPrice) / state.anchorPrice) * 100 : 0;
  let value = bot.principal + state.realized;

  if (!state.side) {
    let want = null;
    if ((state.direction === 'long' || state.direction === 'both') && changePct >= state.breakoutPct) want = 'long';
    if ((state.direction === 'short' || state.direction === 'both') && changePct <= -state.breakoutPct) want = 'short';
    if (want) {
      state.side = want;
      state.entryPrice = price;
      state.peakPrice = price;
      state.qty = Math.floor((state.notional * UNIT) / price);
      state.trades = (state.trades || 0) + 1;
      tradeInsert(db, bot, {
        side: want === 'long' ? 'buy' : 'sell', price, quantity: state.qty,
        notional: quoteAmount(state.qty, price), pnl: 0,
        reason: `价格${want === 'long' ? '向上' : '向下'}突破 ${state.breakoutPct}% · 趋势开仓`, at: now,
      });
    }
    return value;
  }

  const movePct = state.side === 'long'
    ? ((price - state.entryPrice) / state.entryPrice) * 100
    : ((state.entryPrice - price) / state.entryPrice) * 100;
  if (state.side === 'long') state.peakPrice = Math.max(state.peakPrice, price);
  else state.peakPrice = Math.min(state.peakPrice, price);
  const drawdownPct = state.side === 'long'
    ? ((state.peakPrice - price) / state.peakPrice) * 100
    : ((price - state.peakPrice) / state.peakPrice) * 100;
  const pnl = signedPnl(state.qty, state.entryPrice, price, state.side);
  const doStop = movePct <= -state.stopLossPct || (state.trailingStopPct > 0 && drawdownPct >= state.trailingStopPct);
  const doTake = state.takeProfitPct > 0 && movePct >= state.takeProfitPct;
  if (doStop || doTake) {
    const closedSide = state.side;
    state.realized += pnl;
    state.side = null;
    state.qty = 0;
    state.anchorPrice = price;
    state.peakPrice = price;
    state.trades = (state.trades || 0) + 1;
    tradeInsert(db, bot, {
      side: closedSide === 'long' ? 'sell' : 'buy', price,
      quantity: 0, notional: 0, pnl, reason: doTake ? '达到趋势止盈目标 · 平仓' : '回落/止损保护 · 平仓', at: now,
    });
    return bot.principal + state.realized;
  }
  state.unrealized = pnl;
  return bot.principal + state.realized + pnl;
}

function advanceCarry(bot, state, price, now) {
  const elapsed = Math.max(0, now - state.lastAt);
  if (elapsed > 0) {
    const gain = Math.floor((bot.principal * state.aprPct * elapsed) / (100 * YEAR_MS));
    state.accrued = (state.accrued || 0) + gain;
    state.lastAt = now;
  }
  return bot.principal + (state.accrued || 0);
}

function applyValue(db, bot, nextValue, now) {
  const value = Math.max(0, Math.round(nextValue));
  const delta = value - bot.value;
  if (delta !== 0) changeBalance(db, bot.user_id, 'USDT', 0, delta);
  const liquidated = value === 0 && bot.value > 0 && ['futures_grid', 'futures_martingale', 'trend_following'].includes(bot.strategy);
  const status = liquidated ? 'stopped' : bot.status;
  db.prepare(
    `UPDATE trading_bots SET value = ?, pnl = ?, state = ?, trades_count = ?, status = ?,
       updated_at = ?, stopped_at = CASE WHEN ? = 'stopped' THEN ? ELSE stopped_at END
     WHERE id = ?`,
  ).run(value, value - bot.principal, JSON.stringify(bot.state), bot.trades_count || 0, status, now, status, now, bot.id);
}

function parseState(bot) {
  try { return JSON.parse(bot.state || '{}'); } catch { return {}; }
}

/** Advance every running bot by one quote. Safe to call frequently. */
export function settleBots(db, quotes = []) {
  const priceBySymbol = new Map();
  for (const quote of quotes) {
    const numeric = Number(quote?.price);
    if (quote?.symbol && Number.isFinite(numeric) && numeric > 0) {
      priceBySymbol.set(quote.symbol, toUnits(numeric.toFixed(8)));
    }
  }
  const bots = db.prepare("SELECT * FROM trading_bots WHERE status = 'running' ORDER BY id").all();
  for (const original of bots) {
    const price = priceBySymbol.get(original.symbol)
      || db.prepare('SELECT price FROM markets WHERE symbol = ?').get(original.symbol)?.price;
    if (!price) continue;
    try {
      withTransaction(db, () => {
        const bot = db.prepare("SELECT * FROM trading_bots WHERE id = ? AND status = 'running'").get(original.id);
        if (!bot) return;
        const state = parseState(bot);
        const beforeTrades = statsTradeCount(db, bot.id);
        let next = bot.value;
        if (GRID_STRATEGIES.has(bot.strategy)) next = advanceGrid(db, bot, state, price, Date.now());
        else if (bot.strategy === 'futures_martingale') next = advanceMartingale(db, bot, state, price, Date.now());
        else if (bot.strategy === 'trend_following') next = advanceTrend(db, bot, state, price, Date.now());
        else if (bot.strategy === 'cash_carry') next = advanceCarry(bot, state, price, Date.now());
        bot.state = state;
        bot.trades_count = statsTradeCount(db, bot.id);
        applyValue(db, bot, next, Date.now());
      });
    } catch (error) {
      console.error(`[bots] could not settle bot ${original.id}:`, error.message);
    }
  }
}

function statsTradeCount(db, botId) {
  return db.prepare('SELECT COUNT(*) AS count FROM bot_trades WHERE bot_id = ?').get(botId).count;
}

function publicBot(row) {
  const pnlPct = row.principal > 0 ? Number(((row.pnl / row.principal) * 100).toFixed(2)) : 0;
  return {
    id: row.id, strategy: row.strategy, name: row.name, symbol: row.symbol, status: row.status,
    principal: fromUnits(row.principal), value: fromUnits(row.value), pnl: fromUnits(row.pnl), pnlPct,
    tradesCount: row.trades_count, createdAt: row.created_at, updatedAt: row.updated_at,
    stoppedAt: row.stopped_at, config: JSON.parse(row.config || '{}'),
    state: JSON.parse(row.state || '{}'),
  };
}

export function botsOverview(db, userId) {
  const rows = db.prepare('SELECT * FROM trading_bots WHERE user_id = ? ORDER BY id DESC').all(userId);
  const bots = rows.map(publicBot);
  const running = rows.filter((row) => row.status === 'running');
  const principal = running.reduce((sum, row) => sum + row.principal, 0);
  const value = running.reduce((sum, row) => sum + row.value, 0);
  return {
    strategies: BOT_STRATEGIES,
    bots,
    summary: {
      total: rows.length, running: running.length, invested: fromUnits(principal),
      value: fromUnits(value), pnl: fromUnits(value - principal),
      pnlPct: principal > 0 ? Number((((value - principal) / principal) * 100).toFixed(2)) : 0,
      trades: rows.reduce((sum, row) => sum + row.trades_count, 0),
    },
  };
}

export function createBot(db, userId, input = {}) {
  const strategy = botStrategy(String(input.strategy || ''));
  if (!strategy) throw new AppError('INVALID_STRATEGY', '请选择有效的交易策略', 400);
  const market = getMarket(db, input.symbol || strategy.defaultSymbol);
  const principal = unitsFromInput(input.amount ?? input.principal, '投入金额');
  if (principal < strategy.minAmount * UNIT) {
    throw new AppError('AMOUNT_TOO_SMALL', `最低投入金额为 ${strategy.minAmount} USDT`, 400);
  }
  if (principal > 10_000_000 * UNIT) throw new AppError('AMOUNT_TOO_LARGE', '单笔投入金额不能超过 10,000,000 USDT', 400);
  const price = market.price;
  const now = Date.now();
  let config;
  let state;
  if (GRID_STRATEGIES.has(strategy.id)) {
    const lower = unitsFromInput(input.lowerPrice, '区间下限', 'INVALID_RANGE');
    const upper = unitsFromInput(input.upperPrice, '区间上限', 'INVALID_RANGE');
    if (lower <= 0 || upper <= lower) throw new AppError('INVALID_RANGE', '区间上限必须高于区间下限', 400);
    if (price <= lower || price >= upper) throw new AppError('INVALID_RANGE', '当前价格必须在网格区间内', 400);
    const grids = intInput(input.gridCount, 10, { min: 2, max: 50, label: '网格数量' });
    const leverage = strategy.id === 'futures_grid'
      ? intInput(input.leverage, 3, { min: 1, max: 20, label: '杠杆倍数' }) : 1;
    config = { lowerPrice: fromUnits(lower), upperPrice: fromUnits(upper), gridCount: grids, leverage };
    state = initialGridState({ principal, price, lower, upper, grids, leverage, futures: strategy.id === 'futures_grid' });
  } else if (strategy.id === 'futures_martingale') {
    const leverage = intInput(input.leverage, 3, { min: 1, max: 20, label: '杠杆倍数' });
    config = {
      leverage, direction: directionInput(input.direction, 'long'),
      addStepPct: percentInput(input.addStepPct, 2, { min: 0.2, max: 20, label: '加仓阈值' }),
      takeProfitPct: percentInput(input.takeProfitPct, 3, { min: 0.2, max: 100, label: '止盈比例' }),
      maxAdds: intInput(input.maxAdds, 3, { min: 0, max: 6, label: '最大加仓次数' }),
    };
    const notional = Math.round(principal * leverage);
    const qty = Math.floor((notional * UNIT) / price);
    state = {
      direction: config.direction, notional, qty, baseQty: qty, entryPrice: price,
      lastAddPrice: price, adds: 0, maxAdds: config.maxAdds, addStepPct: config.addStepPct,
      takeProfitPct: config.takeProfitPct, realized: 0, unrealized: 0, trades: 0,
    };
  } else if (strategy.id === 'trend_following') {
    const leverage = intInput(input.leverage, 3, { min: 1, max: 20, label: '杠杆倍数' });
    config = {
      leverage, direction: directionInput(input.direction, 'both'),
      breakoutPct: percentInput(input.breakoutPct, 1.5, { min: 0.1, max: 30, label: '突破阈值' }),
      takeProfitPct: percentInput(input.takeProfitPct, 4, { min: 0.1, max: 100, label: '止盈比例' }),
      stopLossPct: percentInput(input.stopLossPct, 2, { min: 0.1, max: 50, label: '止损比例' }),
      trailingStopPct: percentInput(input.trailingStopPct, 1.2, { min: 0.1, max: 50, label: '移动保护' }),
    };
    state = {
      direction: config.direction, notional: Math.round(principal * leverage), leverage,
      breakoutPct: config.breakoutPct, takeProfitPct: config.takeProfitPct,
      stopLossPct: config.stopLossPct, trailingStopPct: config.trailingStopPct,
      anchorPrice: price, side: null, entryPrice: 0, qty: 0, peakPrice: price,
      realized: 0, unrealized: 0, trades: 0,
    };
  } else if (strategy.id === 'cash_carry') {
    config = { aprPct: percentInput(input.aprPct, 8, { min: 0.1, max: 80, label: '参考年化收益率' }) };
    state = { aprPct: config.aprPct, lastAt: now, accrued: 0 };
  } else {
    throw new AppError('INVALID_STRATEGY', '暂不支持该策略', 400);
  }

  const name = String(input.name || '').trim().slice(0, 40) || `${strategy.name} · ${market.symbol}`;
  let botId;
  try {
    withTransaction(db, () => {
      const balance = changeBalance(db, userId, 'USDT', -principal, principal);
      const inserted = db.prepare(
        `INSERT INTO trading_bots
           (user_id, strategy, name, symbol, status, principal, value, pnl, config, state, trades_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'running', ?, ?, 0, ?, ?, 0, ?, ?)`,
      ).run(userId, strategy.id, name, market.symbol, principal, principal, JSON.stringify(config), JSON.stringify(state), now, now);
      botId = Number(inserted.lastInsertRowid);
      writeLedger(db, {
        userId, asset: 'USDT', kind: 'bot_allocate', amount: -principal, balanceAfter: balance.available,
        refId: botId, note: `${strategy.name} · 冻结策略资金`, createdAt: now,
      });
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw error;
  }
  return publicBot(db.prepare('SELECT * FROM trading_bots WHERE id = ?').get(botId));
}

export function botDetail(db, userId, botId) {
  const bot = db.prepare('SELECT * FROM trading_bots WHERE id = ? AND user_id = ?').get(botId, userId);
  if (!bot) throw notFound('机器人不存在');
  const trades = db.prepare('SELECT * FROM bot_trades WHERE bot_id = ? ORDER BY id DESC LIMIT 200').all(botId).map((row) => ({
    id: row.id, side: row.side, price: fromUnits(row.price), quantity: fromUnits(row.quantity),
    notional: fromUnits(row.notional), pnl: fromUnits(row.pnl), reason: row.reason, createdAt: row.created_at,
  }));
  return { bot: publicBot(bot), trades };
}

export function stopBot(db, userId, botId) {
  let result = null;
  withTransaction(db, () => {
    const bot = db.prepare('SELECT * FROM trading_bots WHERE id = ? AND user_id = ?').get(botId, userId);
    if (!bot) throw notFound('机器人不存在');
    if (bot.status !== 'running') throw new AppError('BOT_NOT_RUNNING', '该机器人已经停止', 409);
    const now = Date.now();
    const value = Math.max(0, bot.value);
    const balance = changeBalance(db, userId, 'USDT', value, -value);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'bot_release', amount: value, balanceAfter: balance.available,
      refId: botId, note: `停止${bot.name} · 释放剩余资金`, createdAt: now,
    });
    db.prepare("UPDATE trading_bots SET status = 'stopped', stopped_at = ?, updated_at = ? WHERE id = ?")
      .run(now, now, botId);
    result = publicBot(db.prepare('SELECT * FROM trading_bots WHERE id = ?').get(botId));
  });
  return result;
}
