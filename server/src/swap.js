import { changeBalance, getBalance, withTransaction, writeLedger } from './db.js';
import { AppError, notFound } from './errors.js';
import { fromUnits, toUnits } from './money.js';

const UNIT = 100_000_000;
const UNIT_BIG = BigInt(UNIT);
const SWAP_FEE_BPS = 30;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS swap_trades (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    from_asset TEXT NOT NULL,
    to_asset TEXT NOT NULL,
    from_amount INTEGER NOT NULL,
    to_amount INTEGER NOT NULL,
    rate REAL NOT NULL,
    fee INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_swap_user_time ON swap_trades(user_id, created_at DESC);
`;

export function initSwap(db) {
  db.exec(SCHEMA);
}

function assetInfo(db, rawAsset) {
  const asset = String(rawAsset || '').trim().toUpperCase();
  if (asset === 'USDT') return { asset, name: 'Tether USD', price: UNIT, active: true };
  const row = db.prepare('SELECT base_asset, name, price FROM markets WHERE base_asset = ? AND is_active = 1').get(asset);
  if (!row) throw new AppError('ASSET_NOT_AVAILABLE', '该资产暂不可兑换', 400);
  return { asset: row.base_asset, name: row.name, price: Number(row.price), active: true };
}

function computeQuote(from, to, amountUnits) {
  if (from.asset === to.asset) throw new AppError('SAME_ASSET', '兑换币种不能相同', 400);
  if (!Number.isSafeInteger(amountUnits) || amountUnits <= 0) throw new AppError('INVALID_AMOUNT', '请输入大于 0 的兑换数量', 400);
  const usdValue = Number((BigInt(amountUnits) * BigInt(from.price) + UNIT_BIG / 2n) / UNIT_BIG);
  const grossTo = Number((BigInt(usdValue) * UNIT_BIG + BigInt(to.price) / 2n) / BigInt(to.price));
  const fee = Number((BigInt(grossTo) * BigInt(SWAP_FEE_BPS) + 5000n) / 10000n);
  const receive = Math.max(0, grossTo - fee);
  if (receive <= 0) throw new AppError('ORDER_TOO_SMALL', '兑换数量过小', 400);
  return {
    fromAsset: from.asset, toAsset: to.asset,
    fromAmount: fromUnits(amountUnits), fromAmountUnits: amountUnits,
    toAmount: fromUnits(receive), toAmountUnits: receive,
    fee: fromUnits(fee), feeUnits: fee, feeBps: SWAP_FEE_BPS,
    rate: Number((from.price / to.price).toPrecision(12)),
    usdValue: fromUnits(usdValue),
  };
}

export function swapQuote(db, userId, input = {}) {
  const from = assetInfo(db, input.fromAsset);
  const to = assetInfo(db, input.toAsset);
  let amountUnits;
  try { amountUnits = toUnits(String(input.amount ?? ''), '兑换数量'); } catch (error) { throw new AppError('INVALID_AMOUNT', error.message, 400); }
  const quote = computeQuote(from, to, amountUnits);
  const balance = getBalance(db, userId, from.asset);
  return { ...quote, balance: fromUnits(balance.available), canSwap: balance.available >= amountUnits };
}

export function executeSwap(db, userId, input = {}) {
  const from = assetInfo(db, input.fromAsset);
  const to = assetInfo(db, input.toAsset);
  let amountUnits;
  try { amountUnits = toUnits(String(input.amount ?? ''), '兑换数量'); } catch (error) { throw new AppError('INVALID_AMOUNT', error.message, 400); }
  return withTransaction(db, () => {
    const freshFrom = assetInfo(db, from.asset);
    const freshTo = assetInfo(db, to.asset);
    const quote = computeQuote(freshFrom, freshTo, amountUnits);
    const balance = getBalance(db, userId, freshFrom.asset);
    if (balance.available < amountUnits) throw new AppError('INSUFFICIENT_FUNDS', `${freshFrom.asset} 可用余额不足`, 400);
    const now = Date.now();
    const result = db.prepare(`
      INSERT INTO swap_trades (user_id, from_asset, to_asset, from_amount, to_amount, rate, fee, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      userId, freshFrom.asset, freshTo.asset, amountUnits, quote.toAmountUnits, quote.rate, quote.feeUnits, now,
    );
    const id = Number(result.lastInsertRowid);
    const nextFrom = changeBalance(db, userId, freshFrom.asset, -amountUnits, 0);
    writeLedger(db, {
      userId, asset: freshFrom.asset, kind: 'swap_sell', amount: -amountUnits,
      balanceAfter: nextFrom.available, refId: id,
      note: `兑换 ${freshFrom.asset} → ${freshTo.asset}`, createdAt: now,
    });
    const nextTo = changeBalance(db, userId, freshTo.asset, quote.toAmountUnits, 0);
    writeLedger(db, {
      userId, asset: freshTo.asset, kind: 'swap_buy', amount: quote.toAmountUnits,
      balanceAfter: nextTo.available, refId: id,
      note: `兑换所得 ${freshTo.asset}（已扣手续费）`, createdAt: now,
    });
    return { id, ...quote, createdAt: now };
  });
}

export function listSwapTrades(db, userId, limit = 20) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  return db.prepare('SELECT * FROM swap_trades WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, safeLimit).map((row) => ({
    id: row.id, fromAsset: row.from_asset, toAsset: row.to_asset,
    fromAmount: fromUnits(row.from_amount), toAmount: fromUnits(row.to_amount),
    rate: row.rate, fee: fromUnits(row.fee), createdAt: row.created_at,
  }));
}

export function swapConfig() {
  return { feeBps: SWAP_FEE_BPS, feePercent: SWAP_FEE_BPS / 100 };
}
