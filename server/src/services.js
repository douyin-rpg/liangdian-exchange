import { verifyPassword } from './auth.js';
import { SANDBOX } from './config.js';
import {
  changeBalance,
  createUserRecord,
  getBalance,
  withTransaction,
  writeLedger,
} from './db.js';
import { AppError, notFound } from './errors.js';
import {
  accruedInterest,
  feeFor,
  fromUnits,
  quoteAmount,
  toUnits,
} from './money.js';
import { vipFeeBps, vipSummary } from './vip.js';

const DAY_MS = 86_400_000;
const FEE_BPS = SANDBOX.feeBps;

function asUnits(raw, label, code = 'INVALID_AMOUNT') {
  try {
    return toUnits(raw, label);
  } catch (error) {
    throw new AppError(code, error.message, 400);
  }
}

export function authenticateAccount(db, username, password, demo = false) {
  const normalized = String(username || '').trim().toLowerCase();
  let row;
  if (demo && normalized === 'demo') {
    // The demo account is provisioned by the application startup.
    row = db.prepare('SELECT * FROM users WHERE username = ?').get(normalized);
  } else {
    row = db.prepare('SELECT * FROM users WHERE username = ?').get(normalized);
  }
  if (!row || typeof password !== 'string' || !verifyPassword(password, row.password_salt, row.password_hash)) {
    throw new AppError('INVALID_CREDENTIALS', '用户名或密码不正确', 401);
  }
  if (row.status !== 'active') {
    throw new AppError('ACCOUNT_DISABLED', '账户已被停用，请联系平台管理员', 403);
  }
  return row;
}

export function registerAccount(db, input, options = {}) {
  if (!input || typeof input !== 'object') throw new AppError('BAD_REQUEST', '请填写注册信息', 400);
  const identifier = String(input.username || '').trim();
  const fallbackName = identifier.includes('@') ? identifier.split('@')[0].slice(0, 24) : identifier.slice(0, 24);
  return withTransaction(db, () => createUserRecord(
    db,
    identifier,
    String(input.password || ''),
    String(input.displayName || '').trim() || fallbackName,
    {
      referralCode: input.referralCode || input.ref || '',
      initialUnits: options.initialUnits ?? 0,
    },
  ));
}

function serializeOrder(row) {
  if (!row) return null;
  const conditional = row.trigger_price != null;
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    type: conditional ? 'stop-limit' : row.type,
    status: row.status,
    quantity: fromUnits(row.quantity),
    limitPrice: row.limit_price == null ? null : fromUnits(row.limit_price),
    triggerPrice: conditional ? fromUnits(row.trigger_price) : null,
    triggeredAt: conditional ? (row.triggered_at ?? null) : null,
    averagePrice: row.average_price == null ? null : fromUnits(row.average_price),
    reserved: fromUnits(row.reserved),
    fee: fromUnits(row.fee),
    feeBps: row.fee_bps == null ? null : Number(row.fee_bps),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeTrade(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    symbol: row.symbol,
    side: row.side,
    quantity: fromUnits(row.quantity),
    price: fromUnits(row.price),
    quoteAmount: fromUnits(row.quote_amount),
    fee: fromUnits(row.fee),
    createdAt: row.created_at,
  };
}

function marketRow(db, symbol) {
  const row = db.prepare('SELECT * FROM markets WHERE symbol = ?').get(String(symbol || ''));
  if (!row) throw new AppError('MARKET_NOT_FOUND', '交易对不存在', 404);
  return row;
}

function insertFilledOrder(db, { userId, market, side, type, quantity, fillPrice, fee, feeBps, now }) {
  const result = db.prepare(
    `INSERT INTO orders
       (user_id, symbol, side, type, status, quantity, limit_price, average_price, reserved, fee, fee_bps, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'filled', ?, ?, ?, 0, ?, ?, ?, ?)`,
  ).run(
    userId, market.symbol, side, type, quantity,
    type === 'limit' ? fillPrice : null, fillPrice, fee, feeBps, now, now,
  );
  return Number(result.lastInsertRowid);
}

function recordTrade(db, { orderId, userId, market, side, quantity, fillPrice, notional, fee, now }) {
  db.prepare(
    `INSERT INTO trades (order_id, user_id, symbol, side, quantity, price, quote_amount, fee, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(orderId, userId, market.symbol, side, quantity, fillPrice, notional, fee, now);
}

function executeNewFill(db, { userId, market, side, quantity, type, fillPrice, now }) {
  const notional = quoteAmount(quantity, fillPrice);
  const feeBps = vipFeeBps(db, userId, now);
  const fee = feeFor(notional, feeBps);
  if (notional <= 0) throw new AppError('ORDER_TOO_SMALL', '订单金额过小', 400);
  const totalCost = notional + fee;
  const proceeds = notional - fee;
  const base = market.base_asset;

  if (side === 'buy') {
    const usdt = getBalance(db, userId, 'USDT');
    if (usdt.available < totalCost) {
      throw new AppError('INSUFFICIENT_FUNDS', `可用 USDT 不足，需要 ${fromUnits(totalCost).toFixed(2)} USDT（含手续费）`, 400);
    }
    const orderId = insertFilledOrder(db, { userId, market, side, type, quantity, fillPrice, fee, feeBps, now });
    const nextQuote = changeBalance(db, userId, 'USDT', -totalCost, 0);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'trade_buy', amount: -totalCost,
      balanceAfter: nextQuote.available, refId: orderId,
      note: `买入 ${base}（含手续费）`, createdAt: now,
    });
    const nextBase = changeBalance(db, userId, base, quantity, 0);
    writeLedger(db, {
      userId, asset: base, kind: 'trade_buy', amount: quantity,
      balanceAfter: nextBase.available, refId: orderId, note: `买入 ${market.symbol}`, createdAt: now,
    });
    recordTrade(db, { orderId, userId, market, side, quantity, fillPrice, notional, fee, now });
    return orderId;
  }

  if (side === 'sell') {
    const baseBalance = getBalance(db, userId, base);
    if (baseBalance.available < quantity) {
      throw new AppError('INSUFFICIENT_FUNDS', `可用 ${base} 不足`, 400);
    }
    const orderId = insertFilledOrder(db, { userId, market, side, type, quantity, fillPrice, fee, feeBps, now });
    const nextBase = changeBalance(db, userId, base, -quantity, 0);
    writeLedger(db, {
      userId, asset: base, kind: 'trade_sell', amount: -quantity,
      balanceAfter: nextBase.available, refId: orderId, note: `卖出 ${base}`, createdAt: now,
    });
    const nextQuote = changeBalance(db, userId, 'USDT', proceeds, 0);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'trade_sell', amount: proceeds,
      balanceAfter: nextQuote.available, refId: orderId,
      note: `卖出 ${base} 所得（已扣手续费）`, createdAt: now,
    });
    recordTrade(db, { orderId, userId, market, side, quantity, fillPrice, notional, fee, now });
    return orderId;
  }

  throw new AppError('INVALID_SIDE', '交易方向不正确', 400);
}

export function submitOrder(db, userId, input) {
  if (!input || typeof input !== 'object') throw new AppError('BAD_REQUEST', '请填写委托信息', 400);
  const side = input.side;
  const type = input.type;
  if (!['buy', 'sell'].includes(side)) throw new AppError('INVALID_SIDE', '交易方向必须是 buy 或 sell', 400);
  if (!['market', 'limit', 'stop-limit'].includes(type)) {
    throw new AppError('INVALID_TYPE', '委托类型必须是 market、limit 或 stop-limit', 400);
  }
  if (input.postOnly === true && type !== 'limit') {
    throw new AppError('INVALID_ORDER_OPTION', '只做 Maker 仅适用于普通限价委托', 400);
  }
  const market = marketRow(db, input.symbol);
  const quantity = asUnits(input.quantity, '数量', 'INVALID_QUANTITY');
  if (quantity <= 0) throw new AppError('INVALID_QUANTITY', '数量必须大于 0', 400);
  let limitPrice = null;
  let triggerPrice = null;
  if (type === 'limit' || type === 'stop-limit') {
    limitPrice = asUnits(input.limitPrice, '限价', 'INVALID_PRICE');
    if (limitPrice <= 0) throw new AppError('INVALID_PRICE', '限价必须大于 0', 400);
  }
  if (type === 'stop-limit') {
    triggerPrice = asUnits(input.triggerPrice ?? input.stopPrice, '触发价', 'INVALID_TRIGGER_PRICE');
    if (triggerPrice <= 0) throw new AppError('INVALID_TRIGGER_PRICE', '触发价必须大于 0', 400);
  }
  const now = Date.now();

  return withTransaction(db, () => {
    const freshMarket = marketRow(db, input.symbol);
    const feeBps = vipFeeBps(db, userId, now);
    const marketable = type === 'limit'
      && (side === 'buy' ? limitPrice >= freshMarket.price : limitPrice <= freshMarket.price);
    if (input.postOnly === true && marketable) {
      throw new AppError('POST_ONLY_REJECTED', '只做 Maker 委托在当前价格会立即成交，已拒绝下单', 400);
    }
    if (type === 'market' || marketable) {
      const orderId = executeNewFill(db, {
        userId, market: freshMarket, side, quantity, type, fillPrice: freshMarket.price, now,
      });
      return serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
    }

    if (side === 'buy') {
      const notional = quoteAmount(quantity, limitPrice);
      const fee = feeFor(notional, feeBps);
      const reserved = notional + fee;
      const balance = getBalance(db, userId, 'USDT');
      if (balance.available < reserved) {
        throw new AppError('INSUFFICIENT_FUNDS', `可用 USDT 不足，限价委托需要冻结 ${fromUnits(reserved).toFixed(2)} USDT`, 400);
      }
      const result = db.prepare(
        `INSERT INTO orders
           (user_id, symbol, side, type, status, quantity, limit_price, trigger_price, triggered_at, average_price, reserved, fee, fee_bps, created_at, updated_at)
         VALUES (?, ?, 'buy', 'limit', 'open', ?, ?, ?, NULL, NULL, ?, 0, ?, ?, ?)`,
      ).run(userId, freshMarket.symbol, quantity, limitPrice, triggerPrice, reserved, feeBps, now, now);
      const orderId = Number(result.lastInsertRowid);
      const next = changeBalance(db, userId, 'USDT', -reserved, reserved);
      writeLedger(db, {
        userId, asset: 'USDT', kind: 'order_lock', amount: -reserved,
        balanceAfter: next.available, refId: orderId,
        note: `限价买入 ${freshMarket.base_asset} 冻结（含手续费）`, createdAt: now,
      });
      return serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
    }

    const balance = getBalance(db, userId, freshMarket.base_asset);
    if (balance.available < quantity) {
      throw new AppError('INSUFFICIENT_FUNDS', `可用 ${freshMarket.base_asset} 不足`, 400);
    }
    const result = db.prepare(
      `INSERT INTO orders
         (user_id, symbol, side, type, status, quantity, limit_price, trigger_price, triggered_at, average_price, reserved, fee, fee_bps, created_at, updated_at)
       VALUES (?, ?, 'sell', 'limit', 'open', ?, ?, ?, NULL, NULL, ?, 0, ?, ?, ?)`,
    ).run(userId, freshMarket.symbol, quantity, limitPrice, triggerPrice, quantity, feeBps, now, now);
    const orderId = Number(result.lastInsertRowid);
    const next = changeBalance(db, userId, freshMarket.base_asset, -quantity, quantity);
    writeLedger(db, {
      userId, asset: freshMarket.base_asset, kind: 'order_lock', amount: -quantity,
      balanceAfter: next.available, refId: orderId,
      note: `限价卖出 ${freshMarket.base_asset} 冻结`, createdAt: now,
    });
    return serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId));
  });
}

export function cancelOrder(db, userId, orderId) {
  const id = Number(orderId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '委托编号不正确', 400);
  return withTransaction(db, () => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(id, userId);
    if (!order) throw notFound('委托不存在');
    if (order.status !== 'open') throw new AppError('ORDER_NOT_OPEN', '该委托已成交或已撤销', 409);
    const market = marketRow(db, order.symbol);
    const now = Date.now();
    if (order.side === 'buy') {
      const next = changeBalance(db, userId, 'USDT', order.reserved, -order.reserved);
      writeLedger(db, {
        userId, asset: 'USDT', kind: 'order_cancel_refund', amount: order.reserved,
        balanceAfter: next.available, refId: id, note: '撤销限价买入委托，解冻 USDT', createdAt: now,
      });
    } else {
      const next = changeBalance(db, userId, market.base_asset, order.reserved, -order.reserved);
      writeLedger(db, {
        userId, asset: market.base_asset, kind: 'order_cancel_refund', amount: order.reserved,
        balanceAfter: next.available, refId: id, note: `撤销限价卖出委托，解冻 ${market.base_asset}`, createdAt: now,
      });
    }
    db.prepare(
      "UPDATE orders SET status = 'cancelled', reserved = 0, updated_at = ? WHERE id = ?",
    ).run(now, id);
    return serializeOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
  });
}

/** Fill any resting limit orders whose limit has been crossed by the simulated price. */
export function settleCrossedOrders(db, quotes = []) {
  const priceBySymbol = new Map(quotes.map((quote) => [quote.symbol, toUnits(quote.price.toFixed(8))]));
  const open = db.prepare("SELECT * FROM orders WHERE status = 'open' ORDER BY id").all();
  let filled = 0;
  for (const candidate of open) {
    const market = db.prepare('SELECT * FROM markets WHERE symbol = ?').get(candidate.symbol);
    if (!market) continue;
    if (candidate.trigger_price != null && candidate.triggered_at == null) {
      const triggerHit = candidate.side === 'buy'
        ? market.price >= candidate.trigger_price
        : market.price <= candidate.trigger_price;
      if (!triggerHit) continue;
      const triggeredAt = Date.now();
      db.prepare("UPDATE orders SET triggered_at = ?, updated_at = ? WHERE id = ? AND status = 'open'")
        .run(triggeredAt, triggeredAt, candidate.id);
      candidate.triggered_at = triggeredAt;
    }
    const crossed = candidate.side === 'buy'
      ? market.price <= candidate.limit_price
      : market.price >= candidate.limit_price;
    if (!crossed) continue;
    try {
      withTransaction(db, () => {
        const order = db.prepare("SELECT * FROM orders WHERE id = ? AND status = 'open'").get(candidate.id);
        if (!order) return;
        const now = Date.now();
        const notional = quoteAmount(order.quantity, market.price);
        const feeBps = order.fee_bps ?? vipFeeBps(db, order.user_id, now);
        const fee = feeFor(notional, feeBps);
        if (order.side === 'buy') {
          const totalCost = notional + fee;
          const refund = order.reserved - totalCost;
          if (refund < 0) throw new AppError('BALANCE_MISMATCH', '限价单冻结金额不足，已跳过成交', 409);
          const quoteBalance = changeBalance(db, userIdOf(order), 'USDT', refund, -order.reserved);
          if (refund > 0) {
            writeLedger(db, {
              userId: order.user_id, asset: 'USDT', kind: 'order_refund', amount: refund,
              balanceAfter: quoteBalance.available, refId: order.id,
              note: '限价买入成交，返还限价与成交价差额', createdAt: now,
            });
          }
          const baseBalance = changeBalance(db, order.user_id, market.base_asset, order.quantity, 0);
          writeLedger(db, {
            userId: order.user_id, asset: market.base_asset, kind: 'trade_buy', amount: order.quantity,
            balanceAfter: baseBalance.available, refId: order.id,
            note: `限价买入 ${market.base_asset} 成交`, createdAt: now,
          });
        } else {
          changeBalance(db, order.user_id, market.base_asset, 0, -order.quantity);
          const proceeds = notional - fee;
          const quoteBalance = changeBalance(db, order.user_id, 'USDT', proceeds, 0);
          writeLedger(db, {
            userId: order.user_id, asset: 'USDT', kind: 'trade_sell', amount: proceeds,
            balanceAfter: quoteBalance.available, refId: order.id,
            note: `限价卖出 ${market.base_asset} 成交（已扣手续费）`, createdAt: now,
          });
        }
        db.prepare(
          `UPDATE orders SET status = 'filled', average_price = ?, reserved = 0, fee = ?, fee_bps = ?, updated_at = ?
            WHERE id = ?`,
        ).run(market.price, fee, feeBps, now, order.id);
        recordTrade(db, {
          orderId: order.id, userId: order.user_id, market, side: order.side,
          quantity: order.quantity, fillPrice: market.price, notional, fee, now,
        });
        filled += 1;
      });
    } catch (error) {
      console.error(`[engine] could not settle limit order ${candidate.id}:`, error.message);
    }
  }
  return filled;
}

function userIdOf(order) {
  return order.user_id;
}

export function listOrders(db, userId, { status = 'all', symbol = null, limit = 50 } = {}) {
  if (status !== 'all' && !['open', 'filled', 'cancelled'].includes(status)) {
    throw new AppError('BAD_REQUEST', '委托状态筛选不正确', 400);
  }
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const params = [userId];
  let sql = 'SELECT * FROM orders WHERE user_id = ?';
  if (status !== 'all') { sql += ' AND status = ?'; params.push(status); }
  if (symbol) { sql += ' AND symbol = ?'; params.push(String(symbol)); }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(safeLimit);
  return db.prepare(sql).all(...params).map(serializeOrder);
}

export function listTrades(db, userId, { symbol = null, limit = 30 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const params = [userId];
  let sql = 'SELECT * FROM trades WHERE user_id = ?';
  if (symbol) { sql += ' AND symbol = ?'; params.push(String(symbol)); }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(safeLimit);
  return db.prepare(sql).all(...params).map(serializeTrade);
}

export function listLedger(db, userId, { limit = 60 } = {}) {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 60));
  return db.prepare(
    'SELECT * FROM ledger_entries WHERE user_id = ? ORDER BY id DESC LIMIT ?',
  ).all(userId, safeLimit).map((row) => ({
    id: row.id,
    asset: row.asset,
    kind: row.kind,
    amount: fromUnits(row.amount),
    balanceAfter: fromUnits(row.balance_after),
    refId: row.ref_id,
    note: row.note,
    createdAt: row.created_at,
  }));
}

function earnOrderRows(db, userId) {
  return db.prepare(
    `SELECT e.*, p.name AS product_name, p.tone AS product_tone, p.tag AS product_tag,
            p.duration_days, p.apr_bps
       FROM earn_orders e JOIN earn_products p ON p.id = e.product_id
      WHERE e.user_id = ? ORDER BY e.id DESC`,
  ).all(userId);
}

function serializeEarnOrder(row, now = Date.now()) {
  const durationMs = row.duration_days * DAY_MS;
  const active = row.status === 'active';
  const elapsed = Math.max(0, Math.min(now - row.started_at, durationMs));
  const accrued = active ? accruedInterest(row.principal, row.apr_bps, now - row.started_at, durationMs) : 0;
  const atMaturity = accruedInterest(row.principal, row.apr_bps, durationMs, durationMs);
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    productTone: row.product_tone,
    productTag: row.product_tag,
    durationDays: row.duration_days,
    aprPct: row.apr_bps / 100,
    principal: fromUnits(row.principal),
    status: row.status,
    startedAt: row.started_at,
    maturesAt: row.matures_at,
    elapsedMs: active ? elapsed : durationMs,
    matured: now >= row.matures_at,
    accrued: fromUnits(accrued),
    interestAtMaturity: fromUnits(atMaturity),
    expectedPayout: fromUnits(row.principal + atMaturity),
    payout: row.payout == null ? null : fromUnits(row.payout),
    redeemedInterest: row.redeemed_interest == null ? null : fromUnits(row.redeemed_interest),
    redeemedAt: row.redeemed_at,
  };
}

export function listEarnProducts(db) {
  return db.prepare('SELECT * FROM earn_products ORDER BY sort_order, id').all().map((row) => ({
    id: row.id,
    name: row.name,
    asset: row.asset,
    durationDays: row.duration_days,
    aprPct: row.apr_bps / 100,
    minAmount: fromUnits(row.min_amount),
    maxAmount: fromUnits(row.max_amount),
    tone: row.tone,
    tag: row.tag,
    blurb: row.blurb,
  }));
}

export function listEarnOrders(db, userId) {
  const now = Date.now();
  return earnOrderRows(db, userId).map((row) => serializeEarnOrder(row, now));
}

export function subscribeEarn(db, userId, input) {
  if (!input || typeof input !== 'object') throw new AppError('BAD_REQUEST', '请填写理财信息', 400);
  const product = db.prepare('SELECT * FROM earn_products WHERE id = ?').get(String(input.productId || ''));
  if (!product) throw new AppError('PRODUCT_NOT_FOUND', '理财产品不存在', 404);
  const principal = asUnits(input.amount, '金额', 'INVALID_AMOUNT');
  if (principal < product.min_amount) {
    throw new AppError('AMOUNT_TOO_SMALL', `起投金额为 ${fromUnits(product.min_amount)} USDT`, 400);
  }
  if (principal > product.max_amount) {
    throw new AppError('AMOUNT_TOO_LARGE', `单笔上限为 ${fromUnits(product.max_amount)} USDT`, 400);
  }
  const now = Date.now();
  return withTransaction(db, () => {
    const balance = getBalance(db, userId, 'USDT');
    if (balance.available < principal) {
      throw new AppError('INSUFFICIENT_FUNDS', '可用 USDT 不足，无法锁定该金额', 400);
    }
    const maturesAt = now + product.duration_days * DAY_MS;
    const result = db.prepare(
      `INSERT INTO earn_orders (user_id, product_id, principal, status, started_at, matures_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
    ).run(userId, product.id, principal, now, maturesAt);
    const orderId = Number(result.lastInsertRowid);
    const next = changeBalance(db, userId, 'USDT', -principal, principal);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'earn_lock', amount: -principal,
      balanceAfter: next.available, refId: orderId,
      note: `锁仓理财：${product.name}`, createdAt: now,
    });
    const row = earnOrderRows(db, userId).find((item) => item.id === orderId);
    return serializeEarnOrder(row, now);
  });
}

export function redeemEarn(db, userId, orderId) {
  const id = Number(orderId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '理财订单编号不正确', 400);
  const now = Date.now();
  return withTransaction(db, () => {
    const row = earnOrderRows(db, userId).find((item) => item.id === id);
    if (!row) throw notFound('锁仓理财不存在');
    if (row.status !== 'active') throw new AppError('ALREADY_REDEEMED', '该理财订单已经赎回', 409);
    const durationMs = row.duration_days * DAY_MS;
    const matured = now >= row.matures_at;
    const interest = matured
      ? accruedInterest(row.principal, row.apr_bps, durationMs, durationMs)
      : 0;
    const payout = row.principal + interest;
    const next = changeBalance(db, userId, 'USDT', payout, -row.principal);
    db.prepare(
      `UPDATE earn_orders
          SET status = 'redeemed', redeemed_at = ?, payout = ?, redeemed_interest = ?
        WHERE id = ?`,
    ).run(now, payout, interest, id);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'earn_redeem', amount: payout,
      balanceAfter: next.available, refId: id,
      note: matured ? '锁仓到期赎回（含收益）' : '提前赎回（仅返还本金）',
      createdAt: now,
    });
    return {
      orderId: id,
      payout: fromUnits(payout),
      interest: fromUnits(interest),
      matured,
    };
  });
}

/**
 * Mark-to-market view of spot holdings with an average-cost basis derived
 * from the user's filled trades. Fees are included in the cost of a buy and
 * deducted from the proceeds of a sell. Assets with no trade history remain
 * visible, but their return stays null rather than fabricating a 0% result.
 */
export function spotPositionsSnapshot(db, userId) {
  const trades = db.prepare(
    'SELECT symbol, side, quantity, quote_amount, fee FROM trades WHERE user_id = ? ORDER BY created_at ASC, id ASC',
  ).all(userId);
  const lots = new Map();
  for (const trade of trades) {
    const lot = lots.get(trade.symbol) || { quantity: 0, cost: 0 };
    if (trade.side === 'buy') {
      lot.quantity += trade.quantity;
      lot.cost += trade.quote_amount + trade.fee;
    } else if (trade.side === 'sell' && lot.quantity > 0) {
      const sold = Math.min(lot.quantity, trade.quantity);
      const removedCost = Math.round((lot.cost * sold) / lot.quantity);
      lot.quantity -= sold;
      lot.cost = Math.max(0, lot.cost - removedCost);
    }
    lots.set(trade.symbol, lot);
  }

  const marketByAsset = new Map(
    db.prepare('SELECT symbol, base_asset, price FROM markets WHERE is_active = 1').all()
      .map((row) => [row.base_asset, row]),
  );
  const balances = db.prepare(
    'SELECT asset, available, locked FROM balances WHERE user_id = ? ORDER BY asset',
  ).all(userId);
  const positions = [];
  for (const balance of balances) {
    const totalUnits = Number(balance.available) + Number(balance.locked);
    if (balance.asset === 'USDT' || totalUnits <= 0) continue;
    const market = marketByAsset.get(balance.asset);
    if (!market) continue;
    const marketValueUnits = quoteAmount(totalUnits, market.price);
    const lot = lots.get(market.symbol);
    const hasCostBasis = Boolean(lot && lot.quantity > 0 && lot.cost > 0);
    const averageCostUnits = hasCostBasis ? lot.cost / lot.quantity : null;
    const costBasisUnits = hasCostBasis ? Math.round(averageCostUnits * totalUnits) : null;
    const pnlUnits = hasCostBasis ? marketValueUnits - costBasisUnits : null;
    positions.push({
      symbol: market.symbol,
      asset: balance.asset,
      quantity: fromUnits(totalUnits),
      available: fromUnits(balance.available),
      locked: fromUnits(balance.locked),
      price: fromUnits(market.price),
      // averageCostUnits is already a human-readable price (USDT per token),
      // while every other monetary field here is fixed-point units.
      averageCost: averageCostUnits == null ? null : fromUnits(Math.round(averageCostUnits * 100_000_000)),
      costBasis: costBasisUnits == null ? null : fromUnits(costBasisUnits),
      marketValue: fromUnits(marketValueUnits),
      unrealizedPnl: pnlUnits == null ? null : fromUnits(pnlUnits),
      returnPct: hasCostBasis && costBasisUnits > 0
        ? Number(((pnlUnits / costBasisUnits) * 100).toFixed(2))
        : null,
      hasCostBasis,
    });
  }
  const withBasis = positions.filter((position) => position.hasCostBasis);
  const costBasis = withBasis.reduce((sum, position) => sum + position.costBasis, 0);
  const marketValue = withBasis.reduce((sum, position) => sum + position.marketValue, 0);
  const unrealizedPnl = withBasis.reduce((sum, position) => sum + position.unrealizedPnl, 0);
  return {
    positions,
    summary: {
      count: positions.length,
      costBasis: Number(costBasis.toFixed(8)),
      marketValue: Number(marketValue.toFixed(8)),
      unrealizedPnl: Number(unrealizedPnl.toFixed(8)),
      returnPct: costBasis > 0 ? Number(((unrealizedPnl / costBasis) * 100).toFixed(2)) : null,
    },
  };
}

export function portfolioSnapshot(db, userId) {
  const balanceRows = db.prepare(
    'SELECT asset, available, locked FROM balances WHERE user_id = ? ORDER BY asset = \'USDT\' DESC, asset',
  ).all(userId);
  const markets = db.prepare('SELECT base_asset, price FROM markets').all();
  const priceByAsset = new Map(markets.map((market) => [market.base_asset, market.price]));
  let totalValueUnits = 0;
  const balances = balanceRows.map((row) => {
    const totalUnits = row.available + row.locked;
    let valueUnits;
    let price = 1;
    if (row.asset === 'USDT') {
      valueUnits = totalUnits;
    } else {
      const priceUnits = priceByAsset.get(row.asset) || 0;
      price = fromUnits(priceUnits);
      valueUnits = quoteAmount(totalUnits, priceUnits);
    }
    totalValueUnits += valueUnits;
    return {
      asset: row.asset,
      available: fromUnits(row.available),
      locked: fromUnits(row.locked),
      total: fromUnits(totalUnits),
      price,
      value: fromUnits(valueUnits),
      allocationPct: 0,
      hasMarket: row.asset === 'USDT' || priceByAsset.has(row.asset),
    };
  });
  for (const balance of balances) {
    balance.allocationPct = totalValueUnits > 0
      ? Number(((balance.value / fromUnits(totalValueUnits)) * 100).toFixed(2))
      : 0;
  }
  const earnRows = earnOrderRows(db, userId).filter((row) => row.status === 'active');
  const earnPrincipalUnits = earnRows.reduce((sum, row) => sum + row.principal, 0);
  const accruedUnits = earnRows.reduce((sum, row) => sum + accruedInterest(
    row.principal, row.apr_bps, Date.now() - row.started_at, row.duration_days * DAY_MS,
  ), 0);
  const spotPositions = spotPositionsSnapshot(db, userId);
  return {
    totalUsdt: fromUnits(totalValueUnits),
    availableUsdt: balances.filter((item) => item.asset === 'USDT').reduce((sum, item) => sum + item.available, 0),
    lockedUsdt: balances.filter((item) => item.asset === 'USDT').reduce((sum, item) => sum + item.locked, 0),
    vip: vipSummary(db, userId),
    balances: balances.filter((item) => item.total > 0),
    spotPositions: spotPositions.positions,
    spotPerformance: spotPositions.summary,
    earn: {
      activeCount: earnRows.length,
      principal: fromUnits(earnPrincipalUnits),
      accrued: fromUnits(accruedUnits),
    },
  };
}

export function dashboardSnapshot(db, userId) {
  const portfolio = portfolioSnapshot(db, userId);
  const openOrders = db.prepare(
    "SELECT COUNT(*) AS count FROM orders WHERE user_id = ? AND status = 'open'",
  ).get(userId).count;
  return {
    ...portfolio,
    openOrders,
    feeBps: vipFeeBps(db, userId),
    demo: true,
  };
}

export function getPriceMap(db) {
  return new Map(db.prepare('SELECT base_asset, price FROM markets').all()
    .map((row) => [row.base_asset, fromUnits(row.price)]));
}
