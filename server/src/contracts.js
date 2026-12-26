import { changeBalance, getBalance, withTransaction, writeLedger } from './db.js';
import { AppError, notFound } from './errors.js';
import { fromUnits, percentChange, quoteAmount, toUnits } from './money.js';
import { gatePairFor } from './market-candles.js';

const UNIT = 100_000_000;
const UNIT_BIG = BigInt(UNIT);
const MAX_LEVERAGE = 50;
const MAINTENANCE_BPS = 50;
const MIN_MARGIN = 10 * UNIT;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS contract_accounts (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    balance INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS contract_positions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    symbol TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('long', 'short')),
    margin INTEGER NOT NULL,
    leverage INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    entry_price INTEGER NOT NULL,
    liquidation_price INTEGER NOT NULL,
    take_profit_price INTEGER,
    stop_loss_price INTEGER,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'liquidated')),
    realized_pnl INTEGER NOT NULL DEFAULT 0,
    close_price INTEGER,
    close_reason TEXT,
    created_at INTEGER NOT NULL,
    closed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_contract_positions_user ON contract_positions(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_contract_positions_open ON contract_positions(status, symbol);
`;

export function initContracts(db) {
  db.exec(SCHEMA);
}

function accountRow(db, userId) {
  const now = Date.now();
  db.prepare(`INSERT OR IGNORE INTO contract_accounts (user_id, balance, updated_at) VALUES (?, 0, ?)`).run(userId, now);
  return db.prepare('SELECT * FROM contract_accounts WHERE user_id = ?').get(userId);
}

function activeMarket(db, symbol) {
  const base = String(symbol || '').trim().toUpperCase().replace(/\/USDT$/i, '');
  const row = db.prepare('SELECT * FROM markets WHERE base_asset = ? AND is_active = 1').get(base);
  if (!row) throw new AppError('MARKET_NOT_FOUND', '该合约标的不存在或已下架', 404);
  return row;
}

function optionalPrice(raw, label) {
  if (raw === undefined || raw === null || raw === '') return null;
  try {
    const units = toUnits(String(raw).trim(), label);
    if (units <= 0) throw new Error();
    return units;
  } catch { throw new AppError('INVALID_PRICE', `${label}格式不正确`, 400); }
}

function quantityFor(marginUnits, leverage, priceUnits) {
  return Number((BigInt(marginUnits) * BigInt(leverage) * UNIT_BIG) / BigInt(priceUnits));
}

function liquidationPriceFor({ side, leverage, entryPrice }) {
  const move = 1 / leverage - MAINTENANCE_BPS / 10000;
  return Math.max(1, Math.round(side === 'long' ? entryPrice * (1 - move) : entryPrice * (1 + move)));
}

function pnlUnits(position, priceUnits) {
  const diff = position.side === 'long'
    ? BigInt(priceUnits) - BigInt(position.entry_price)
    : BigInt(position.entry_price) - BigInt(priceUnits);
  return Number((diff * BigInt(position.quantity)) / UNIT_BIG);
}

function positionView(row, markPriceUnits) {
  const mark = markPriceUnits || row.entry_price;
  const pnl = row.status === 'open' ? pnlUnits(row, mark) : row.realized_pnl;
  const notionalUnits = quoteAmount(row.quantity, row.entry_price);
  const marginRatioPct = notionalUnits > 0
    ? Number(Math.max(0, ((row.margin + pnl) / notionalUnits) * 100).toFixed(2))
    : 0;
  const rawLiquidationDistance = mark > 0 && row.liquidation_price > 0
    ? ((row.side === 'long' ? mark - row.liquidation_price : row.liquidation_price - mark) / mark) * 100
    : 0;
  // Distance is directional: once mark has crossed the liquidation price the
  // remaining buffer is zero (not a positive distance on the other side).
  const liquidationDistancePct = row.status === 'open'
    ? Number(Math.max(0, rawLiquidationDistance).toFixed(2))
    : 0;
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    leverage: row.leverage,
    margin: fromUnits(row.margin),
    quantity: fromUnits(row.quantity),
    entryPrice: fromUnits(row.entry_price),
    markPrice: fromUnits(mark),
    liquidationPrice: fromUnits(row.liquidation_price),
    takeProfitPrice: row.take_profit_price == null ? null : fromUnits(row.take_profit_price),
    stopLossPrice: row.stop_loss_price == null ? null : fromUnits(row.stop_loss_price),
    notional: fromUnits(quoteAmount(row.quantity, row.entry_price)),
    pnl: fromUnits(pnl),
    roePct: Number(((pnl / row.margin) * 100).toFixed(2)),
    marginRatioPct,
    liquidationDistancePct,
    status: row.status,
    closePrice: row.close_price == null ? null : fromUnits(row.close_price),
    closeReason: row.close_reason || null,
    createdAt: row.created_at,
    closedAt: row.closed_at || null,
  };
}

function markFor(db, symbol, quoteMap) {
  if (quoteMap?.has(symbol)) return quoteMap.get(symbol);
  const row = db.prepare('SELECT price FROM markets WHERE symbol = ?').get(symbol);
  return row ? row.price : null;
}

export function contractOverview(db, userId) {
  const account = accountRow(db, userId);
  const spot = getBalance(db, userId, 'USDT');
  const openRows = db.prepare("SELECT * FROM contract_positions WHERE user_id = ? AND status = 'open' ORDER BY id DESC").all(userId);
  const closedRows = db.prepare("SELECT * FROM contract_positions WHERE user_id = ? AND status != 'open' ORDER BY id DESC LIMIT 20").all(userId);
  const open = openRows.map((row) => positionView(row, markFor(db, row.symbol)));
  let marginUsed = 0;
  let unrealized = 0;
  for (const row of openRows) {
    marginUsed += row.margin;
    unrealized += pnlUnits(row, markFor(db, row.symbol) || row.entry_price);
  }
  const realizedPnl = Number(db.prepare(
    "SELECT COALESCE(SUM(realized_pnl), 0) AS total FROM contract_positions WHERE user_id = ? AND status != 'open'",
  ).get(userId).total) || 0;
  const balance = account.balance;
  const equity = balance + marginUsed + unrealized;
  return {
    account: {
      balance: fromUnits(balance),
      available: fromUnits(balance),
      marginUsed: fromUnits(marginUsed),
      unrealizedPnl: fromUnits(unrealized),
      unrealizedRoePct: marginUsed > 0 ? Number(((unrealized / marginUsed) * 100).toFixed(2)) : null,
      realizedPnl: fromUnits(realizedPnl),
      marginUsagePct: equity > 0 ? Number(((marginUsed / equity) * 100).toFixed(2)) : 0,
      equity: fromUnits(equity),
      walletAvailable: fromUnits(spot.available),
    },
    openPositions: open,
    history: closedRows.map((row) => positionView(row, row.close_price || row.entry_price)),
    limits: { maxLeverage: MAX_LEVERAGE, maintenanceMarginPercent: MAINTENANCE_BPS / 100, minMargin: fromUnits(MIN_MARGIN) },
    markets: db.prepare('SELECT base_asset, symbol, name, tone, price, open24, high24, low24, volume24, is_custom FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all().map((row) => ({
      asset: row.base_asset, symbol: row.symbol, name: row.name, tone: row.tone,
      price: fromUnits(row.price),
      change24hPct: Number(percentChange(row.price, row.open24).toFixed(2)),
      high24: fromUnits(row.high24),
      low24: fromUnits(row.low24),
      volume24: Number(row.volume24) || 0,
      dataSource: row.is_custom ? 'simulator' : 'gate',
      isCustom: Boolean(row.is_custom),
      realtimePair: row.is_custom ? null : gatePairFor(row.symbol),
    })),
  };
}

export function transferContractFunds(db, userId, input = {}) {
  const direction = input.direction === 'out' ? 'out' : input.direction === 'in' ? 'in' : null;
  if (!direction) throw new AppError('INVALID_DIRECTION', '划转方向不正确', 400);
  let amount;
  try { amount = toUnits(String(input.amount ?? ''), '划转数量'); } catch (error) { throw new AppError('INVALID_AMOUNT', error.message, 400); }
  if (amount <= 0) throw new AppError('INVALID_AMOUNT', '划转数量必须大于 0', 400);
  return withTransaction(db, () => {
    const now = Date.now();
    const account = accountRow(db, userId);
    if (direction === 'in') {
      const spot = getBalance(db, userId, 'USDT');
      if (spot.available < amount) throw new AppError('INSUFFICIENT_FUNDS', '可用 USDT 不足', 400);
      const next = changeBalance(db, userId, 'USDT', -amount, 0);
      db.prepare('UPDATE contract_accounts SET balance = balance + ?, updated_at = ? WHERE user_id = ?').run(amount, now, userId);
      writeLedger(db, {
        userId, asset: 'USDT', kind: 'contract_transfer_in', amount: -amount,
        balanceAfter: next.available, note: '划转至合约账户', createdAt: now,
      });
    } else {
      if (account.balance < amount) throw new AppError('INSUFFICIENT_FUNDS', '合约账户可用余额不足', 400);
      db.prepare('UPDATE contract_accounts SET balance = balance - ?, updated_at = ? WHERE user_id = ?').run(amount, now, userId);
      const next = changeBalance(db, userId, 'USDT', amount, 0);
      writeLedger(db, {
        userId, asset: 'USDT', kind: 'contract_transfer_out', amount,
        balanceAfter: next.available, note: '从合约账户划转至钱包', createdAt: now,
      });
    }
    return contractOverview(db, userId);
  });
}

export function openContractPosition(db, userId, input = {}) {
  const market = activeMarket(db, input.symbol);
  const side = input.side === 'short' ? 'short' : input.side === 'long' ? 'long' : null;
  if (!side) throw new AppError('INVALID_SIDE', '请选择做多或做空', 400);
  const leverage = Number(input.leverage);
  if (!Number.isInteger(leverage) || leverage < 1 || leverage > MAX_LEVERAGE) {
    throw new AppError('INVALID_LEVERAGE', `杠杆倍数需为 1–${MAX_LEVERAGE} 的整数`, 400);
  }
  let margin;
  try { margin = toUnits(String(input.margin ?? ''), '保证金'); } catch (error) { throw new AppError('INVALID_AMOUNT', error.message, 400); }
  if (margin < MIN_MARGIN) throw new AppError('INVALID_AMOUNT', `保证金不得少于 ${fromUnits(MIN_MARGIN)} USDT`, 400);
  const takeProfitPrice = optionalPrice(input.takeProfitPrice, '止盈价');
  const stopLossPrice = optionalPrice(input.stopLossPrice, '止损价');
  if (takeProfitPrice && (side === 'long' ? takeProfitPrice <= market.price : takeProfitPrice >= market.price)) {
    throw new AppError('INVALID_PRICE', '止盈价应位于当前价格的方向一侧', 400);
  }
  if (stopLossPrice && (side === 'long' ? stopLossPrice >= market.price : stopLossPrice <= market.price)) {
    throw new AppError('INVALID_PRICE', '止损价应位于当前价格的方向一侧', 400);
  }
  return withTransaction(db, () => {
    const fresh = activeMarket(db, market.symbol);
    const account = accountRow(db, userId);
    if (account.balance < margin) throw new AppError('INSUFFICIENT_FUNDS', '合约账户可用余额不足，请先划入 USDT', 400);
    const quantity = quantityFor(margin, leverage, fresh.price);
    if (quantity <= 0) throw new AppError('ORDER_TOO_SMALL', '开仓数量过小', 400);
    const now = Date.now();
    const liquidationPrice = liquidationPriceFor({ side, leverage, entryPrice: fresh.price });
    db.prepare('UPDATE contract_accounts SET balance = balance - ?, updated_at = ? WHERE user_id = ?').run(margin, now, userId);
    const result = db.prepare(`
      INSERT INTO contract_positions
        (user_id, symbol, side, margin, leverage, quantity, entry_price, liquidation_price,
         take_profit_price, stop_loss_price, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`).run(
      userId, fresh.symbol, side, margin, leverage, quantity, fresh.price, liquidationPrice,
      takeProfitPrice, stopLossPrice, now,
    );
    return positionView(db.prepare('SELECT * FROM contract_positions WHERE id = ?').get(Number(result.lastInsertRowid)), fresh.price);
  });
}

function settlePosition(db, row, priceUnits, status, reason, now) {
  const rawPnl = pnlUnits(row, priceUnits);
  const realized = status === 'liquidated' ? -row.margin : Math.max(-row.margin, rawPnl);
  const credit = Math.max(0, row.margin + realized);
  db.prepare('UPDATE contract_accounts SET balance = balance + ?, updated_at = ? WHERE user_id = ?').run(credit, now, row.user_id);
  db.prepare(`
    UPDATE contract_positions SET status = ?, realized_pnl = ?, close_price = ?, close_reason = ?, closed_at = ?
    WHERE id = ?`).run(status, realized, priceUnits, reason, now, row.id);
  return realized;
}

export function closeContractPosition(db, userId, id) {
  const positionId = Number(id);
  if (!Number.isSafeInteger(positionId) || positionId <= 0) throw new AppError('BAD_REQUEST', '仓位编号不正确', 400);
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM contract_positions WHERE id = ? AND user_id = ?').get(positionId, userId);
    if (!row) throw notFound('合约仓位不存在');
    if (row.status !== 'open') throw new AppError('POSITION_NOT_OPEN', '该仓位已平仓或已强平', 409);
    const market = db.prepare('SELECT price FROM markets WHERE symbol = ?').get(row.symbol);
    if (!market) throw new AppError('MARKET_NOT_FOUND', '标的不存在', 404);
    settlePosition(db, row, market.price, 'closed', 'manual', Date.now());
    return positionView(db.prepare('SELECT * FROM contract_positions WHERE id = ?').get(positionId), market.price);
  });
}

/** Change the take-profit / stop-loss thresholds on an open position. */
export function updateContractProtection(db, userId, id, input = {}) {
  const positionId = Number(id);
  if (!Number.isSafeInteger(positionId) || positionId <= 0) throw new AppError('BAD_REQUEST', '仓位编号不正确', 400);
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM contract_positions WHERE id = ? AND user_id = ?').get(positionId, userId);
    if (!row) throw notFound('合约仓位不存在');
    if (row.status !== 'open') throw new AppError('POSITION_NOT_OPEN', '该仓位已平仓或已强平', 409);
    const market = db.prepare('SELECT price FROM markets WHERE symbol = ?').get(row.symbol);
    if (!market) throw new AppError('MARKET_NOT_FOUND', '标的不存在', 404);
    const takeProfitPrice = optionalPrice(input.takeProfitPrice, '止盈价');
    const stopLossPrice = optionalPrice(input.stopLossPrice, '止损价');
    if (takeProfitPrice && (row.side === 'long' ? takeProfitPrice <= market.price : takeProfitPrice >= market.price)) {
      throw new AppError('INVALID_PRICE', '止盈价应位于当前价格的方向一侧', 400);
    }
    if (stopLossPrice && (row.side === 'long' ? stopLossPrice >= market.price : stopLossPrice <= market.price)) {
      throw new AppError('INVALID_PRICE', '止损价应位于当前价格的方向一侧', 400);
    }
    db.prepare('UPDATE contract_positions SET take_profit_price = ?, stop_loss_price = ? WHERE id = ?')
      .run(takeProfitPrice, stopLossPrice, positionId);
    return positionView(db.prepare('SELECT * FROM contract_positions WHERE id = ?').get(positionId), market.price);
  });
}

/** Evaluate TP/SL/liquidation triggers on every price tick. */
export function settleContracts(db, quotes = []) {
  const quoteMap = new Map();
  for (const quote of quotes) {
    try { quoteMap.set(quote.symbol, toUnits(Number(quote.price).toFixed(8))); } catch { /* ignore malformed */ }
  }
  const open = db.prepare("SELECT * FROM contract_positions WHERE status = 'open' ORDER BY id").all();
  let closed = 0;
  for (const candidate of open) {
    const mark = markFor(db, candidate.symbol, quoteMap);
    if (!mark) continue;
    let status = null; let reason = null;
    const loss = pnlUnits(candidate, mark);
    const notional = quoteAmount(candidate.quantity, candidate.entry_price);
    const maintenance = Math.floor(notional * MAINTENANCE_BPS / 10000);
    if (candidate.margin + loss <= Math.max(1, maintenance)) { status = 'liquidated'; reason = 'liquidation'; }
    else if (candidate.take_profit_price && (candidate.side === 'long' ? mark >= candidate.take_profit_price : mark <= candidate.take_profit_price)) { status = 'closed'; reason = 'take_profit'; }
    else if (candidate.stop_loss_price && (candidate.side === 'long' ? mark <= candidate.stop_loss_price : mark >= candidate.stop_loss_price)) { status = 'closed'; reason = 'stop_loss'; }
    if (!status) continue;
    try {
      withTransaction(db, () => {
        const fresh = db.prepare("SELECT * FROM contract_positions WHERE id = ? AND status = 'open'").get(candidate.id);
        if (!fresh) return;
        settlePosition(db, fresh, mark, status, reason, Date.now());
        closed += 1;
      });
    } catch (error) {
      console.error(`[contracts] settlement failed for #${candidate.id}:`, error.message);
    }
  }
  return closed;
}
