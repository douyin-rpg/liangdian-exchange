import { changeBalance, getBalance, withTransaction, writeLedger } from './db.js';
import { AppError, notFound } from './errors.js';
import { fromUnits, quoteAmount, toUnits } from './money.js';

const UNIT = 100_000_000;
const UNIT_BIG = BigInt(UNIT);
const DAY_MS = 86_400_000;
const LOAN_RULES = Object.freeze({
  maxLtvBps: 5000,
  liquidationLtvBps: 8000,
  dailyRateBps: 5,
  maxDurationDays: 30,
});

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS loan_positions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    asset TEXT NOT NULL,
    principal INTEGER NOT NULL,
    collateral INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'repaid')),
    borrowed_at INTEGER NOT NULL,
    repaid_at INTEGER,
    interest_paid INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_loans_user ON loan_positions(user_id, id DESC);
`;

export function initLoans(db) {
  db.exec(SCHEMA);
}

function activeMarket(db, rawAsset) {
  const asset = String(rawAsset || '').trim().toUpperCase();
  const row = db.prepare('SELECT * FROM markets WHERE base_asset = ? AND is_active = 1').get(asset);
  if (!row) throw new AppError('ASSET_NOT_AVAILABLE', '该资产暂不可借', 400);
  return row;
}

function interestFor(row, now = Date.now()) {
  const elapsed = Math.max(0, Math.min(now - row.borrowed_at, LOAN_RULES.maxDurationDays * DAY_MS));
  return Number((BigInt(row.principal) * BigInt(LOAN_RULES.dailyRateBps) * BigInt(elapsed))
    / (10000n * BigInt(DAY_MS)));
}

function viewPosition(db, row, now = Date.now()) {
  const market = db.prepare('SELECT price, name FROM markets WHERE base_asset = ?').get(row.asset);
  const price = market?.price || 0;
  const interest = interestFor(row, now);
  const due = row.principal + interest;
  const debtValue = quoteAmount(due, price);
  const collateralValue = row.collateral;
  const ltvPct = collateralValue > 0 ? (debtValue / collateralValue) * 100 : 0;
  return {
    id: row.id, asset: row.asset, assetName: market?.name || row.asset,
    principal: fromUnits(row.principal), interest: fromUnits(interest),
    totalDue: fromUnits(due), dueUnits: due,
    collateral: fromUnits(row.collateral), price: fromUnits(price),
    debtValue: fromUnits(debtValue), ltvPct: Number(ltvPct.toFixed(2)),
    liquidationLtvPct: LOAN_RULES.liquidationLtvBps / 100,
    risk: ltvPct >= LOAN_RULES.liquidationLtvBps / 100 ? 'liquidation' : ltvPct >= 6500 / 100 ? 'warning' : 'healthy',
    status: row.status, borrowedAt: row.borrowed_at, repaidAt: row.repaid_at || null,
    maxDurationDays: LOAN_RULES.maxDurationDays,
  };
}

export function loanOverview(db, userId) {
  const now = Date.now();
  const usdt = getBalance(db, userId, 'USDT');
  const coins = db.prepare('SELECT base_asset, symbol, name, price FROM markets WHERE is_active = 1 AND base_asset != ? ORDER BY sort_order, rowid').all('USDT')
    .map((row) => ({
      asset: row.base_asset, symbol: row.symbol, name: row.name, price: fromUnits(row.price),
      maxBorrow: usdt.available > 0 ? fromUnits(Math.floor(usdt.available * LOAN_RULES.maxLtvBps / 10000 * UNIT / row.price)) : '0',
    }));
  const rows = db.prepare('SELECT * FROM loan_positions WHERE user_id = ? ORDER BY id DESC').all(userId);
  const active = rows.filter((row) => row.status === 'active').map((row) => viewPosition(db, row, now));
  const history = rows.filter((row) => row.status !== 'active').slice(0, 20).map((row) => viewPosition(db, row, row.repaid_at || now));
  return {
    rules: {
      maxLtvPercent: LOAN_RULES.maxLtvBps / 100,
      liquidationLtvPercent: LOAN_RULES.liquidationLtvBps / 100,
      dailyRatePercent: LOAN_RULES.dailyRateBps / 100,
      maxDurationDays: LOAN_RULES.maxDurationDays,
    },
    collateralAvailable: fromUnits(usdt.available), collateralLocked: fromUnits(usdt.locked),
    coins, active, history,
  };
}

export function borrowAsset(db, userId, input = {}) {
  const market = activeMarket(db, input.asset);
  let amount; let collateralGiven = null;
  try { amount = toUnits(String(input.amount ?? ''), '借币数量'); } catch (error) { throw new AppError('INVALID_AMOUNT', error.message, 400); }
  if (amount <= 0) throw new AppError('INVALID_AMOUNT', '借币数量必须大于 0', 400);
  if (input.collateralAmount !== undefined && input.collateralAmount !== null && input.collateralAmount !== '') {
    try { collateralGiven = toUnits(String(input.collateralAmount), '保证金'); } catch (error) { throw new AppError('INVALID_AMOUNT', error.message, 400); }
  }
  const debtValue = quoteAmount(amount, market.price);
  const requiredCollateral = Number((BigInt(debtValue) * 10000n + BigInt(LOAN_RULES.maxLtvBps) - 1n) / BigInt(LOAN_RULES.maxLtvBps));
  const collateral = collateralGiven ?? requiredCollateral;
  if (collateral < requiredCollateral) {
    throw new AppError('INSUFFICIENT_COLLATERAL', `保证金不足，至少需要 ${fromUnits(requiredCollateral)} USDT`, 400);
  }
  if (collateral <= 0) throw new AppError('INVALID_AMOUNT', '保证金必须大于 0', 400);
  return withTransaction(db, () => {
    const now = Date.now();
    const usdt = getBalance(db, userId, 'USDT');
    if (usdt.available < collateral) throw new AppError('INSUFFICIENT_FUNDS', '可用 USDT 不足，无法提供该保证金', 400);
    changeBalance(db, userId, 'USDT', -collateral, collateral);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'loan_collateral', amount: -collateral,
      balanceAfter: usdt.available - collateral, note: `借币保证金（${market.base_asset}）`, createdAt: now,
    });
    changeBalance(db, userId, market.base_asset, amount, 0);
    const result = db.prepare(`
      INSERT INTO loan_positions (user_id, asset, principal, collateral, status, borrowed_at)
      VALUES (?, ?, ?, ?, 'active', ?)`).run(userId, market.base_asset, amount, collateral, now);
    const id = Number(result.lastInsertRowid);
    writeLedger(db, {
      userId, asset: market.base_asset, kind: 'loan_borrow', amount,
      balanceAfter: getBalance(db, userId, market.base_asset).available, refId: id,
      note: `借入 ${market.base_asset}`, createdAt: now,
    });
    return viewPosition(db, db.prepare('SELECT * FROM loan_positions WHERE id = ?').get(id), now);
  });
}

export function repayLoan(db, userId, id) {
  const loanId = Number(id);
  if (!Number.isSafeInteger(loanId) || loanId <= 0) throw new AppError('BAD_REQUEST', '借币订单编号不正确', 400);
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM loan_positions WHERE id = ? AND user_id = ?').get(loanId, userId);
    if (!row) throw notFound('借币订单不存在');
    if (row.status !== 'active') throw new AppError('LOAN_NOT_ACTIVE', '该借币订单已还清', 409);
    const now = Date.now();
    const interest = interestFor(row, now);
    const due = row.principal + interest;
    const wallet = getBalance(db, userId, row.asset);
    if (wallet.available < due) throw new AppError('INSUFFICIENT_FUNDS', `可用 ${row.asset} 不足，需归还 ${fromUnits(due)} ${row.asset}`, 400);
    const nextAsset = changeBalance(db, userId, row.asset, -due, 0);
    writeLedger(db, {
      userId, asset: row.asset, kind: 'loan_repay', amount: -due,
      balanceAfter: nextAsset.available, refId: loanId,
      note: `归还 ${row.asset} 借币本金及利息`, createdAt: now,
    });
    const usdt = changeBalance(db, userId, 'USDT', row.collateral, -row.collateral);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'loan_collateral_return', amount: row.collateral,
      balanceAfter: usdt.available, refId: loanId, note: '借币还清，释放保证金', createdAt: now,
    });
    db.prepare("UPDATE loan_positions SET status = 'repaid', repaid_at = ?, interest_paid = ? WHERE id = ?")
      .run(now, interest, loanId);
    return viewPosition(db, db.prepare('SELECT * FROM loan_positions WHERE id = ?').get(loanId), now);
  });
}
