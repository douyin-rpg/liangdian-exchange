import { changeBalance, getBalance, withTransaction, writeLedger } from './db.js';
import { AppError, notFound } from './errors.js';
import { fromUnits, toUnits } from './money.js';

const DAY_MS = 86_400_000;

/** Practice products modelled on the public Definof lock-mining page. */
export const LOCKUP_PRODUCTS = [
  { id: 1, days: 1, rate: 0.7, min: 200, max: 1000, redeemable: true },
  { id: 2, days: 7, rate: 1.0, min: 300, max: 5000, redeemable: true },
  { id: 3, days: 15, rate: 1.2, min: 500, max: 10000, redeemable: true },
  { id: 4, days: 30, rate: 1.5, min: 1000, max: 30000, redeemable: false },
  { id: 5, days: 60, rate: 2.0, min: 2000, max: 50000, redeemable: false },
  { id: 6, days: 90, rate: 2.5, min: 3000, max: 100000, redeemable: false },
  { id: 7, days: 120, rate: 3.0, min: 5000, max: 200000, redeemable: false },
];

export function initLockup(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lockup_products (
      id INTEGER PRIMARY KEY,
      name TEXT,
      asset TEXT NOT NULL DEFAULT 'USDT',
      duration_days INTEGER NOT NULL,
      daily_rate_bps INTEGER NOT NULL,
      min_amount INTEGER NOT NULL,
      max_amount INTEGER NOT NULL,
      redeemable INTEGER NOT NULL DEFAULT 1,
      penalty_bps INTEGER NOT NULL DEFAULT 200,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS lockup_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES lockup_products(id),
      principal INTEGER NOT NULL CHECK (principal > 0),
      status TEXT NOT NULL CHECK (status IN ('active', 'redeemed')),
      started_at INTEGER NOT NULL,
      matures_at INTEGER NOT NULL,
      redeemed_at INTEGER,
      payout INTEGER,
      interest INTEGER,
      penalty INTEGER
    );
    CREATE INDEX IF NOT EXISTS lockup_orders_user ON lockup_orders(user_id, id DESC);
  `);
  const columns = new Set(db.prepare('PRAGMA table_info(lockup_products)').all().map((row) => row.name));
  if (!columns.has('name')) db.exec('ALTER TABLE lockup_products ADD COLUMN name TEXT');
  if (!columns.has('asset')) db.exec("ALTER TABLE lockup_products ADD COLUMN asset TEXT NOT NULL DEFAULT 'USDT'");
  if (!columns.has('is_active')) db.exec('ALTER TABLE lockup_products ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
  db.exec("UPDATE lockup_products SET name = COALESCE(NULLIF(name, ''), 'USDT 锁仓赚币 · ' || duration_days || ' 天')");
  const insert = db.prepare(
    `INSERT OR IGNORE INTO lockup_products
      (id, duration_days, daily_rate_bps, min_amount, max_amount, redeemable, penalty_bps, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const p of LOCKUP_PRODUCTS) {
    insert.run(
      p.id, p.days, Math.round(p.rate * 100), toUnits(String(p.min)), toUnits(String(p.max)),
      p.redeemable ? 1 : 0, p.redeemable ? 200 : 0, p.id,
    );
  }
}

function productView(row) {
  return {
    id: row.id,
    name: row.name || `USDT 锁仓赚币 · ${row.duration_days} 天`,
    asset: row.asset || 'USDT',
    durationDays: row.duration_days,
    dailyRatePct: row.daily_rate_bps / 100,
    totalRatePct: Number(((row.daily_rate_bps * row.duration_days) / 100).toFixed(2)),
    minAmount: fromUnits(row.min_amount),
    maxAmount: fromUnits(row.max_amount),
    redeemable: Boolean(row.redeemable),
    penaltyPct: row.redeemable ? row.penalty_bps / 100 : 0,
    sortOrder: Number(row.sort_order) || 0,
    isActive: Boolean(row.is_active),
  };
}

function orderView(row, now = Date.now()) {
  const active = row.status === 'active';
  const matured = active && now >= row.matures_at;
  const dailyInterest = active ? Number((BigInt(row.principal) * BigInt(row.daily_rate_bps)) / 10000n) : 0;
  const totalInterest = active
    ? Number((BigInt(row.principal) * BigInt(row.daily_rate_bps) * BigInt(row.duration_days)) / 10000n)
    : (row.interest || 0);
  return {
    id: row.id,
    productId: row.product_id,
    productName: `${row.duration_days} 天 · ${row.daily_rate_bps / 100}% 日收益率`,
    asset: 'USDT',
    principal: fromUnits(row.principal),
    status: row.status,
    active,
    matured,
    startedAt: row.started_at,
    maturesAt: row.matures_at,
    redeemedAt: row.redeemed_at,
    durationDays: row.duration_days,
    dailyRatePct: row.daily_rate_bps / 100,
    dailyInterest: fromUnits(dailyInterest),
    expectedInterest: fromUnits(totalInterest),
    expectedPayout: fromUnits(row.principal + totalInterest),
    payout: row.payout == null ? null : fromUnits(row.payout),
    interest: row.interest == null ? null : fromUnits(row.interest),
    penalty: row.penalty == null ? null : fromUnits(row.penalty),
    redeemable: Boolean(row.redeemable),
    penaltyPct: row.redeemable ? row.penalty_bps / 100 : 0,
    canRedeem: active && (matured || Boolean(row.redeemable)),
  };
}

const ORDER_SELECT = `SELECT o.*, p.duration_days, p.daily_rate_bps, p.redeemable, p.penalty_bps,
    p.name AS product_name, p.asset AS asset
  FROM lockup_orders o JOIN lockup_products p ON p.id = o.product_id`;

export function listLockupProducts(db, { includeInactive = false } = {}) {
  const where = includeInactive ? '' : 'WHERE is_active = 1';
  return db.prepare(`SELECT * FROM lockup_products ${where} ORDER BY sort_order, id`).all().map(productView);
}

export function listLockupOrders(db, userId) {
  const now = Date.now();
  return db.prepare(`${ORDER_SELECT} WHERE o.user_id = ? ORDER BY o.id DESC`).all(userId).map((row) => orderView(row, now));
}

export function subscribeLockup(db, userId, input) {
  if (!input || typeof input !== 'object') throw new AppError('BAD_REQUEST', '请填写锁仓信息', 400);
  const productId = Number(input.productId);
  const product = Number.isSafeInteger(productId)
    ? db.prepare('SELECT * FROM lockup_products WHERE id = ?').get(productId) : null;
  if (!product || !product.is_active) throw new AppError('PRODUCT_NOT_FOUND', '锁仓产品不存在或已下架', 404);
  let principal;
  try { principal = toUnits(String(input.amount ?? ''), '金额'); } catch (error) {
    throw new AppError('INVALID_AMOUNT', error.message, 400);
  }
  if (principal < product.min_amount) {
    throw new AppError('AMOUNT_TOO_SMALL', `起投金额为 ${fromUnits(product.min_amount)} USDT`, 400);
  }
  if (principal > product.max_amount) {
    throw new AppError('AMOUNT_TOO_LARGE', `单笔上限为 ${fromUnits(product.max_amount)} USDT`, 400);
  }
  const now = Date.now();
  const asset = product.asset || 'USDT';
  return withTransaction(db, () => {
    const balance = getBalance(db, userId, asset);
    if (balance.available < principal) throw new AppError('INSUFFICIENT_FUNDS', `可用 ${asset} 不足，无法锁仓该金额`, 400);
    const maturesAt = now + product.duration_days * DAY_MS;
    const result = db.prepare(
      `INSERT INTO lockup_orders (user_id, product_id, principal, status, started_at, matures_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
    ).run(userId, product.id, principal, now, maturesAt);
    const id = Number(result.lastInsertRowid);
    const next = changeBalance(db, userId, asset, -principal, principal);
    writeLedger(db, {
      userId, asset, kind: 'lockup_lock', amount: -principal,
      balanceAfter: next.available, refId: id,
      note: `锁仓赚币：${product.duration_days} 天 · 日收益率 ${product.daily_rate_bps / 100}%`,
      createdAt: now,
    });
    const row = db.prepare(`${ORDER_SELECT} WHERE o.id = ?`).get(id);
    return orderView(row, now);
  });
}

export function redeemLockup(db, userId, orderId) {
  const id = Number(orderId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '锁仓订单编号不正确', 400);
  const now = Date.now();
  return withTransaction(db, () => {
    const row = db.prepare(`${ORDER_SELECT} WHERE o.id = ? AND o.user_id = ?`).get(id, userId);
    if (!row) throw notFound('锁仓订单不存在');
    if (row.status !== 'active') throw new AppError('ALREADY_REDEEMED', '该锁仓订单已经结束', 409);
    const matured = now >= row.matures_at;
    if (!matured && !row.redeemable) throw new AppError('NOT_REDEEMABLE', '该产品到期前不可提前赎回', 409);
    let interest = 0;
    let penalty = 0;
    if (matured) {
      interest = Number((BigInt(row.principal) * BigInt(row.daily_rate_bps) * BigInt(row.duration_days)) / 10000n);
    } else {
      penalty = Number((BigInt(row.principal) * BigInt(row.penalty_bps)) / 10000n);
    }
    const payout = row.principal + interest - penalty;
    const asset = row.asset || 'USDT';
    const next = changeBalance(db, userId, asset, payout, -row.principal);
    db.prepare(
      `UPDATE lockup_orders SET status = 'redeemed', redeemed_at = ?, payout = ?, interest = ?, penalty = ? WHERE id = ?`,
    ).run(now, payout, interest, penalty, id);
    writeLedger(db, {
      userId, asset, kind: 'lockup_redeem', amount: payout,
      balanceAfter: next.available, refId: id,
      note: matured ? '锁仓到期赎回（返还本金与收益）' : '提前赎回（已扣违约金）',
      createdAt: now,
    });
    return {
      orderId: id,
      payout: fromUnits(payout),
      interest: fromUnits(interest),
      penalty: fromUnits(penalty),
      matured,
    };
  });
}

/* ---------- 后台：锁仓挖矿产品管理 ---------- */

function lockupAdminView(row) {
  return {
    ...productView(row),
    penaltyPct: row.penalty_bps / 100,
    ordersCount: row.orders_count == null ? undefined : Number(row.orders_count),
    createdAt: row.created_at ?? null,
  };
}

export function listLockupProductsForAdmin(db) {
  const rows = db.prepare(`
    SELECT p.*, (SELECT COUNT(*) FROM lockup_orders o WHERE o.product_id = p.id) AS orders_count
    FROM lockup_products p ORDER BY p.is_active DESC, p.sort_order, p.id`).all();
  return { items: rows.map(lockupAdminView), active: rows.filter((row) => row.is_active).length };
}

function adminLockupFields(input, existing = null) {
  const raw = input && typeof input === 'object' ? input : {};
  const pick = (key) => raw[key] !== undefined && raw[key] !== null && raw[key] !== '' ? raw[key] : null;
  const days = Number(pick('durationDays') ?? existing?.duration_days);
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new AppError('INVALID_LOCKUP_PRODUCT', '锁仓期限需为 1–3650 天的整数', 400);
  const ratePct = Number(pick('dailyRatePct') ?? (existing ? existing.daily_rate_bps / 100 : NaN));
  if (!Number.isFinite(ratePct) || ratePct <= 0 || ratePct > 50) throw new AppError('INVALID_LOCKUP_PRODUCT', '日收益率需大于 0 且不超过 50%', 400);
  const bps = Math.round(ratePct * 100);
  let minAmount; let maxAmount;
  try {
    minAmount = toUnits(String(pick('minAmount') ?? (existing ? fromUnits(existing.min_amount) : '')));
    maxAmount = toUnits(String(pick('maxAmount') ?? (existing ? fromUnits(existing.max_amount) : '')));
  } catch (error) { throw new AppError('INVALID_LOCKUP_PRODUCT', error.message, 400); }
  if (minAmount <= 0 || maxAmount < minAmount) throw new AppError('INVALID_LOCKUP_PRODUCT', '起投金额必须大于 0，且不能高于单笔上限', 400);
  const redeemable = pick('redeemable') === null ? Boolean(existing?.redeemable ?? true) : Boolean(raw.redeemable);
  const penaltyPct = Number(pick('penaltyPct') ?? (existing ? existing.penalty_bps / 100 : 2));
  if (!Number.isFinite(penaltyPct) || penaltyPct < 0 || penaltyPct > 50) throw new AppError('INVALID_LOCKUP_PRODUCT', '提前赎回违约金比例需在 0–50% 之间', 400);
  const sortOrder = Number(pick('sortOrder') ?? (existing?.sort_order ?? 100));
  if (!Number.isInteger(sortOrder) || sortOrder < 0) throw new AppError('INVALID_LOCKUP_PRODUCT', '排序应为非负整数', 400);
  const name = String(pick('name') ?? existing?.name ?? `USDT 锁仓赚币 · ${days} 天`).trim().slice(0, 60);
  if (!name) throw new AppError('INVALID_LOCKUP_PRODUCT', '请填写产品名称', 400);
  return { name, days, bps, minAmount, maxAmount, redeemable, penaltyBps: redeemable ? Math.round(penaltyPct * 100) : 0, sortOrder };
}

export function createLockupProduct(db, input) {
  const f = adminLockupFields(input);
  const defaults = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM lockup_products').get().next;
  const result = db.prepare(`
    INSERT INTO lockup_products (name, asset, duration_days, daily_rate_bps, min_amount, max_amount, redeemable, penalty_bps, sort_order, is_active)
    VALUES (?, 'USDT', ?, ?, ?, ?, ?, ?, ?, 1)`)
    .run(f.name, f.days, f.bps, f.minAmount, f.maxAmount, f.redeemable ? 1 : 0, f.penaltyBps,
      input.sortOrder == null || input.sortOrder === '' ? defaults : f.sortOrder);
  const row = db.prepare('SELECT *, 0 AS orders_count FROM lockup_products WHERE id = ?').get(Number(result.lastInsertRowid));
  return lockupAdminView(row);
}

export function updateLockupProduct(db, id, input) {
  const productId = Number(id);
  const existing = Number.isSafeInteger(productId) ? db.prepare('SELECT * FROM lockup_products WHERE id = ?').get(productId) : null;
  if (!existing) throw notFound('锁仓产品不存在');
  const f = adminLockupFields(input, existing);
  const active = input?.isActive === undefined ? existing.is_active : (input.isActive ? 1 : 0);
  db.prepare(`
    UPDATE lockup_products SET name = ?, duration_days = ?, daily_rate_bps = ?, min_amount = ?, max_amount = ?,
      redeemable = ?, penalty_bps = ?, sort_order = ?, is_active = ? WHERE id = ?`)
    .run(f.name, f.days, f.bps, f.minAmount, f.maxAmount, f.redeemable ? 1 : 0, f.penaltyBps, f.sortOrder, active ? 1 : 0, productId);
  return lockupAdminView(db.prepare(`
    SELECT p.*, (SELECT COUNT(*) FROM lockup_orders o WHERE o.product_id = p.id) AS orders_count
    FROM lockup_products p WHERE p.id = ?`).get(productId));
}

export function deleteLockupProduct(db, id) {
  const productId = Number(id);
  const existing = Number.isSafeInteger(productId) ? db.prepare('SELECT * FROM lockup_products WHERE id = ?').get(productId) : null;
  if (!existing) throw notFound('锁仓产品不存在');
  const used = db.prepare('SELECT COUNT(*) AS count FROM lockup_orders WHERE product_id = ?').get(productId).count;
  if (used > 0) {
    db.prepare('UPDATE lockup_products SET is_active = 0 WHERE id = ?').run(productId);
    return { id: productId, deleted: true, archived: true };
  }
  db.prepare('DELETE FROM lockup_products WHERE id = ?').run(productId);
  return { id: productId, deleted: true, archived: false };
}
