import { AppError } from './errors.js';
import { accruedInterest, fromUnits, quoteAmount, UNIT } from './money.js';
import { contractOverview } from './contracts.js';

const DAY_MS = 86_400_000;
const LOAN_DAILY_RATE_BPS = 5;
const LOAN_MAX_DAYS = 30;
const RANGE_DAYS = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '180d': 180, '360d': 360 };
const PERIOD_KEYS = new Set([...Object.keys(RANGE_DAYS), 'custom']);

export function initAnalytics(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS asset_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      captured_at INTEGER NOT NULL,
      net_worth INTEGER NOT NULL,
      spot_value INTEGER NOT NULL DEFAULT 0,
      contract_equity INTEGER NOT NULL DEFAULT 0,
      receivables INTEGER NOT NULL DEFAULT 0,
      liabilities INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS asset_snapshots_user_time
      ON asset_snapshots(user_id, captured_at DESC);
  `);
}

function activePriceMap(db) {
  return new Map(db.prepare('SELECT base_asset, price FROM markets').all()
    .map((row) => [row.base_asset, Number(row.price) || 0]));
}

function toUnitsRounded(value) {
  return Math.round((Number(value) || 0) * UNIT);
}

function lockupReceivableUnits(db, userId, now) {
  const rows = db.prepare(`
    SELECT o.principal, o.started_at, o.matures_at, p.daily_rate_bps
    FROM lockup_orders o JOIN lockup_products p ON p.id = o.product_id
    WHERE o.user_id = ? AND o.status = 'active'
  `).all(userId);
  let total = 0;
  for (const row of rows) {
    const term = Math.max(0, row.matures_at - row.started_at);
    const elapsed = Math.max(0, Math.min(now - row.started_at, term));
    total += Number(
      (BigInt(row.principal) * BigInt(row.daily_rate_bps) * BigInt(elapsed))
      / (10000n * BigInt(DAY_MS)),
    );
  }
  return total;
}

function earnReceivableUnits(db, userId, now) {
  const rows = db.prepare(`
    SELECT o.principal, o.started_at, p.apr_bps, p.duration_days
    FROM earn_orders o JOIN earn_products p ON p.id = o.product_id
    WHERE o.user_id = ? AND o.status = 'active'
  `).all(userId);
  let total = 0;
  for (const row of rows) {
    total += accruedInterest(
      row.principal, row.apr_bps, now - row.started_at, row.duration_days * DAY_MS,
    );
  }
  return total;
}

function loanLiabilityUnits(db, userId, now, priceByAsset) {
  const rows = db.prepare("SELECT asset, principal, borrowed_at FROM loan_positions WHERE user_id = ? AND status = 'active'").all(userId);
  let total = 0;
  for (const row of rows) {
    const elapsed = Math.max(0, Math.min(now - row.borrowed_at, LOAN_MAX_DAYS * DAY_MS));
    const interest = Number(
      (BigInt(row.principal) * BigInt(LOAN_DAILY_RATE_BPS) * BigInt(elapsed))
      / (10000n * BigInt(DAY_MS)),
    );
    const due = row.principal + interest;
    const price = priceByAsset.get(row.asset) || 0;
    total += quoteAmount(due, price);
  }
  return total;
}

function netWorthBreakdown(db, userId, now) {
  const priceByAsset = activePriceMap(db);
  let spotValue = 0;
  for (const row of db.prepare('SELECT asset, available, locked FROM balances WHERE user_id = ?').all(userId)) {
    const held = row.available + row.locked;
    spotValue += row.asset === 'USDT' ? held : quoteAmount(held, priceByAsset.get(row.asset) || 0);
  }
  const contract = contractOverview(db, userId);
  const contractEquity = toUnitsRounded(contract.account.equity);
  const receivables = lockupReceivableUnits(db, userId, now) + earnReceivableUnits(db, userId, now);
  const liabilities = loanLiabilityUnits(db, userId, now, priceByAsset);
  return {
    now,
    spotValue,
    contractEquity,
    receivables,
    liabilities,
    netWorth: spotValue + contractEquity + receivables - liabilities,
  };
}

function recordAssetSnapshot(db, userId, at, state) {
  const existing = db.prepare(
    'SELECT * FROM asset_snapshots WHERE user_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1',
  ).get(userId);
  if (existing && at - existing.captured_at < 60_000) return existing;
  const result = db.prepare(`
    INSERT INTO asset_snapshots
      (user_id, captured_at, net_worth, spot_value, contract_equity, receivables, liabilities)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId, at, state.netWorth, state.spotValue, state.contractEquity,
    state.receivables, state.liabilities,
  );
  return db.prepare('SELECT * FROM asset_snapshots WHERE id = ?').get(Number(result.lastInsertRowid));
}

function netExternalFlow(db, userId, fromAt, toAt) {
  const rows = db.prepare(`
    SELECT kind, amount, ref_id, created_at FROM ledger_entries
    WHERE user_id = ? AND created_at > ? AND created_at <= ?
  `).all(userId, fromAt, toAt);
  const withdrawalFee = db.prepare('SELECT fee FROM withdrawal_orders WHERE id = ? AND user_id = ?');
  let flow = 0;
  for (const row of rows) {
    if (row.kind === 'deposit' || row.kind === 'admin_adjustment' || row.kind === 'welcome_bonus') {
      flow += row.amount;
    } else if (row.kind === 'withdrawal') {
      flow += row.amount;
      // A withdrawal debits the gross amount. The fee never left the platform,
      // so only (gross - fee) is an external capital flow.
      flow += withdrawalFee.get(row.ref_id, userId)?.fee || 0;
    }
  }
  return flow;
}

export function netContributions(db, userId, toAt = Date.now()) {
  return netExternalFlow(db, userId, -1, toAt);
}

// Keep the asset curve alive for users who are not currently looking at the
// analytics page. The recorder itself throttles to at most one row per minute.
export function captureAnalyticsSnapshots(db, { now = Date.now() } = {}) {
  const users = db.prepare("SELECT id FROM users WHERE status = 'active'").all();
  let captured = 0;
  for (const user of users) {
    const state = netWorthBreakdown(db, user.id, now);
    const existing = db.prepare(
      'SELECT captured_at FROM asset_snapshots WHERE user_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1',
    ).get(user.id);
    if (existing && now - existing.captured_at < 60_000) continue;
    recordAssetSnapshot(db, user.id, now, state);
    captured += 1;
  }
  return captured;
}

function roundPct(value) {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(2));
}

function returnPct(profitUnits, basisUnits) {
  if (basisUnits <= 0) return null;
  return roundPct((profitUnits / basisUnits) * 100);
}

function localDayStart(now) {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function analyticsOverview(db, userId, { now = Date.now(), capture = true } = {}) {
  const state = netWorthBreakdown(db, userId, now);
  const contributions = netContributions(db, userId, now);
  const totalPnl = state.netWorth - contributions;
  const dayStart = localDayStart(now);
  const previous = db.prepare(`
    SELECT captured_at, net_worth FROM asset_snapshots
    WHERE user_id = ? AND captured_at < ? ORDER BY captured_at DESC, id DESC LIMIT 1
  `).get(userId, dayStart);
  const fallback = previous ? null : db.prepare(`
    SELECT captured_at, net_worth FROM asset_snapshots
    WHERE user_id = ? AND captured_at >= ? AND captured_at <= ?
    ORDER BY captured_at ASC, id ASC LIMIT 1
  `).get(userId, dayStart, now);
  const baseline = previous || fallback || null;
  // The snapshot timestamp is the accounting boundary. Flows before it are
  // already reflected in its net worth and must not be subtracted twice.
  const todayFlowFrom = baseline?.captured_at ?? now;
  const todayFlow = netExternalFlow(db, userId, todayFlowFrom, now);
  const todayPnl = baseline ? state.netWorth - baseline.net_worth - todayFlow : 0;
  if (capture) recordAssetSnapshot(db, userId, now, state);
  return {
    generatedAt: now,
    totalAssets: fromUnits(state.netWorth),
    totalPnl: fromUnits(totalPnl),
    totalReturnPct: returnPct(totalPnl, contributions),
    totalNetContributions: fromUnits(contributions),
    todayPnl: fromUnits(todayPnl),
    todayReturnPct: baseline ? returnPct(todayPnl, baseline.net_worth) : null,
    todayBaselineAt: baseline?.captured_at || null,
    components: {
      spot: fromUnits(state.spotValue),
      contract: fromUnits(state.contractEquity),
      receivables: fromUnits(state.receivables),
      liabilities: fromUnits(state.liabilities),
    },
  };
}

function parseDateOnly(value, fallback) {
  if (!value) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError('INVALID_RANGE', '自定义日期格式应为 YYYY-MM-DD', 400);
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) throw new AppError('INVALID_RANGE', '自定义日期无效', 400);
  return parsed.getTime();
}

function rangeBounds(query, now) {
  const key = query.range == null ? '7d' : String(query.range);
  if (!PERIOD_KEYS.has(key)) throw new AppError('INVALID_RANGE', '不支持的统计区间', 400);
  if (key !== 'custom') {
    const days = RANGE_DAYS[key];
    return { key, days, startAt: now - days * DAY_MS, endAt: now };
  }
  let startAt = parseDateOnly(query.start, null);
  if (startAt == null) throw new AppError('INVALID_RANGE', '请选择自定义开始日期', 400);
  const endDay = parseDateOnly(query.end, null);
  const endAt = endDay == null ? now : endDay + DAY_MS - 1;
  if (startAt >= endAt) throw new AppError('INVALID_RANGE', '开始日期必须早于结束日期', 400);
  if (endAt - startAt > 367 * DAY_MS) throw new AppError('INVALID_RANGE', '自定义区间不能超过 366 天', 400);
  if (startAt > now + DAY_MS) throw new AppError('INVALID_RANGE', '开始日期不能晚于今天', 400);
  return { key, days: Math.ceil((endAt - startAt) / DAY_MS), startAt, endAt: Math.min(endAt, now) };
}

function sampleSeries(points, max = 90) {
  if (points.length <= max) return points;
  const sampled = [];
  const last = points.length - 1;
  for (let i = 0; i < max; i += 1) sampled.push(points[Math.round((i * last) / (max - 1))]);
  return sampled;
}

function spotRealizedPnl(db, userId, fromAt, toAt) {
  const rows = db.prepare(`
    SELECT id, symbol, side, quantity, quote_amount, fee, created_at
    FROM trades WHERE user_id = ? AND created_at <= ? ORDER BY created_at ASC, id ASC
  `).all(userId, toAt);
  const lots = new Map();
  let count = 0;
  let pnlUnits = 0;
  let fees = 0;
  for (const row of rows) {
    const inPeriod = row.created_at >= fromAt;
    if (inPeriod) {
      count += 1;
      fees += row.fee;
    }
    const held = lots.get(row.symbol) || { quantity: 0, cost: 0 };
    if (row.side === 'buy') {
      held.quantity += row.quantity;
      held.cost += row.quote_amount + row.fee;
    } else {
      const averageCost = held.quantity > 0 ? held.cost / held.quantity : 0;
      const cost = averageCost * row.quantity;
      if (inPeriod) pnlUnits += Number(row.quote_amount) - Number(row.fee) - cost;
      held.quantity = Math.max(0, held.quantity - row.quantity);
      held.cost = Math.max(0, held.cost - cost);
    }
    lots.set(row.symbol, held);
  }
  return { count, pnlUnits, fees };
}

function contractClosedStats(db, userId, fromAt, toAt) {
  const row = db.prepare(`
    SELECT COUNT(*) AS count, COALESCE(SUM(realized_pnl), 0) AS pnl
    FROM contract_positions
    WHERE user_id = ? AND status != 'open' AND closed_at >= ? AND closed_at <= ?
  `).get(userId, fromAt, toAt);
  return { count: Number(row.count) || 0, pnlUnits: Number(row.pnl) || 0 };
}

function incomeStats(db, userId, fromAt, toAt) {
  const referral = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total FROM ledger_entries
    WHERE user_id = ? AND kind = 'referral_rebate' AND created_at >= ? AND created_at <= ?
  `).get(userId, fromAt, toAt).total;
  const lockup = db.prepare(`
    SELECT COALESCE(SUM(COALESCE(interest, 0) - COALESCE(penalty, 0)), 0) AS total
    FROM lockup_orders WHERE user_id = ? AND status = 'redeemed'
      AND redeemed_at >= ? AND redeemed_at <= ?
  `).get(userId, fromAt, toAt).total;
  const earn = db.prepare(`
    SELECT COALESCE(SUM(redeemed_interest), 0) AS total FROM earn_orders
    WHERE user_id = ? AND status = 'redeemed' AND redeemed_at >= ? AND redeemed_at <= ?
  `).get(userId, fromAt, toAt).total;
  return { referral: fromUnits(referral), lockup: fromUnits(lockup), earn: fromUnits(earn) };
}

export function assetReport(db, userId, query = {}, { now = Date.now(), capture = true } = {}) {
  const bounds = rangeBounds(query || {}, now);
  const state = netWorthBreakdown(db, userId, now);
  const previous = db.prepare(`
    SELECT captured_at, net_worth FROM asset_snapshots
    WHERE user_id = ? AND captured_at < ? ORDER BY captured_at DESC, id DESC LIMIT 1
  `).get(userId, bounds.startAt);
  const rangeRows = db.prepare(`
    SELECT captured_at, net_worth FROM asset_snapshots
    WHERE user_id = ? AND captured_at >= ? AND captured_at <= ?
    ORDER BY captured_at ASC, id ASC
  `).all(userId, bounds.startAt, bounds.endAt);
  const base = previous || rangeRows[0] || null;
  const startValue = base ? base.net_worth : state.netWorth;
  // A fresh account has no snapshot at the requested start. The earliest
  // in-range snapshot then becomes the effective baseline; flows before it
  // are already reflected in that baseline and must not be subtracted again.
  const flowFrom = base?.captured_at ?? bounds.startAt;
  const flow = base ? netExternalFlow(db, userId, flowFrom, bounds.endAt) : 0;
  const change = state.netWorth - startValue;
  const pnl = change - flow;
  const seriesMap = new Map();
  seriesMap.set(bounds.startAt, startValue);
  for (const row of rangeRows) seriesMap.set(row.captured_at, row.net_worth);
  seriesMap.set(now, state.netWorth);
  const series = sampleSeries(
    [...seriesMap.entries()].sort((a, b) => a[0] - b[0]).map(([ts, value]) => ({ ts, value: fromUnits(value) })),
    90,
  );
  const values = series.map((point) => point.value);
  const spot = spotRealizedPnl(db, userId, bounds.startAt, bounds.endAt);
  const contract = contractClosedStats(db, userId, bounds.startAt, bounds.endAt);
  const income = incomeStats(db, userId, bounds.startAt, bounds.endAt);
  const result = {
    generatedAt: now,
    range: { key: bounds.key, days: bounds.days, startAt: bounds.startAt, endAt: bounds.endAt },
    summary: {
      startValue: fromUnits(startValue),
      endValue: fromUnits(state.netWorth),
      change: fromUnits(change),
      changePct: returnPct(change, startValue),
      netFlow: fromUnits(flow),
      pnl: fromUnits(pnl),
      returnPct: returnPct(pnl, startValue),
      high: values.length ? Math.max(...values) : 0,
      low: values.length ? Math.min(...values) : 0,
      hasBaseline: Boolean(base),
      baselineAt: base?.captured_at || null,
      effectiveStartAt: flowFrom,
      snapshotCount: rangeRows.length,
    },
    series,
    trading: {
      count: spot.count + contract.count,
      pnl: fromUnits(spot.pnlUnits + contract.pnlUnits),
      categories: [
        { key: 'spot', count: spot.count, pnl: fromUnits(spot.pnlUnits), fees: fromUnits(spot.fees) },
        { key: 'contract', count: contract.count, pnl: fromUnits(contract.pnlUnits), fees: 0 },
      ],
      spot: { count: spot.count, pnl: fromUnits(spot.pnlUnits), fees: fromUnits(spot.fees) },
      contract: { count: contract.count, pnl: fromUnits(contract.pnlUnits) },
    },
    income,
    components: {
      spot: fromUnits(state.spotValue),
      contract: fromUnits(state.contractEquity),
      receivables: fromUnits(state.receivables),
      liabilities: fromUnits(state.liabilities),
    },
  };
  if (capture) recordAssetSnapshot(db, userId, now, state);
  return result;
}
