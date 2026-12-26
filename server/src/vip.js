import { SANDBOX } from './config.js';
import { UNIT, quoteAmount } from './money.js';

const DAY_MS = 86_400_000;

export const VIP_TIERS = Object.freeze([
  { level: 0, name: 'VIP 0', minVolume: 0, feeBps: 10, withdrawalLimit: 100_000 },
  { level: 1, name: 'VIP 1', minVolume: 10_000, feeBps: 8, withdrawalLimit: 150_000 },
  { level: 2, name: 'VIP 2', minVolume: 50_000, feeBps: 6, withdrawalLimit: 250_000 },
  { level: 3, name: 'VIP 3', minVolume: 250_000, feeBps: 4, withdrawalLimit: 500_000 },
  { level: 4, name: 'VIP 4', minVolume: 1_000_000, feeBps: 2, withdrawalLimit: 1_000_000 },
  { level: 5, name: 'VIP 5', minVolume: 5_000_000, feeBps: 0, withdrawalLimit: 2_000_000 },
]);

const FEE_FACTORS = [1, 0.8, 0.6, 0.4, 0.2, 0];

function tierTable(baseFeeBps) {
  const base = Math.max(0, Math.round(Number(baseFeeBps) || 0));
  return VIP_TIERS.map((tier, index) => {
    const feeBps = Math.min(base, Math.max(0, Math.round(base * FEE_FACTORS[index])));
    return {
      ...tier,
      feeBps,
      feePct: feeBps / 100,
      feeDiscountPct: base > 0 ? Number((((base - feeBps) / base) * 100).toFixed(1)) : 0,
    };
  });
}

/**
 * Rolling 30-day qualifying volume: filled spot turnover plus the opening
 * notional of perpetual positions. It is derived from recorded activity, so a
 * user cannot promote themselves by editing a profile field.
 */
export function vipVolume30dUnits(db, userId, now = Date.now()) {
  const since = now - 30 * DAY_MS;
  let total = 0n;
  for (const row of db.prepare(
    'SELECT quote_amount AS amount FROM trades WHERE user_id = ? AND created_at >= ?',
  ).all(userId, since)) {
    total += BigInt(row.amount || 0);
  }
  for (const row of db.prepare(
    'SELECT quantity, entry_price FROM contract_positions WHERE user_id = ? AND created_at >= ?',
  ).all(userId, since)) {
    total += BigInt(quoteAmount(row.quantity, row.entry_price));
  }
  return total;
}

export function vipSummary(db, userId, options = {}) {
  const now = options.now ?? Date.now();
  const baseFeeBps = options.baseFeeBps ?? SANDBOX.feeBps;
  const tiers = tierTable(baseFeeBps);
  const volumeUnits = vipVolume30dUnits(db, userId, now);
  const volume30d = Number(volumeUnits) / UNIT;

  let current = tiers[0];
  for (const tier of tiers) {
    if (volumeUnits >= BigInt(tier.minVolume) * BigInt(UNIT)) current = tier;
  }
  const nextTier = tiers.find((tier) => tier.level === current.level + 1) || null;
  let progressPct = 100;
  let remainingVolume = 0;
  if (nextTier) {
    const floor = BigInt(current.minVolume) * BigInt(UNIT);
    const ceiling = BigInt(nextTier.minVolume) * BigInt(UNIT);
    const earned = volumeUnits > floor ? volumeUnits - floor : 0n;
    const span = ceiling - floor;
    progressPct = Number((earned * 10000n) / span) / 100;
    remainingVolume = Math.max(0, Number(ceiling - volumeUnits) / UNIT);
  }

  return {
    level: current.level,
    name: current.name,
    minVolume: current.minVolume,
    volume30d: Number(volume30d.toFixed(2)),
    feeBps: current.feeBps,
    feePct: current.feePct,
    baseFeeBps,
    baseFeePct: baseFeeBps / 100,
    feeDiscountPct: current.feeDiscountPct,
    withdrawalLimit: current.withdrawalLimit,
    next: nextTier ? {
      level: nextTier.level,
      name: nextTier.name,
      minVolume: nextTier.minVolume,
      remainingVolume: Number(remainingVolume.toFixed(2)),
      feePct: nextTier.feePct,
      withdrawalLimit: nextTier.withdrawalLimit,
    } : null,
    progressPct: Math.max(0, Math.min(100, progressPct)),
    tiers: tiers.map((tier) => ({
      level: tier.level,
      name: tier.name,
      minVolume: tier.minVolume,
      feeBps: tier.feeBps,
      feePct: tier.feePct,
      feeDiscountPct: tier.feeDiscountPct,
      withdrawalLimit: tier.withdrawalLimit,
      isCurrent: tier.level === current.level,
      isUnlocked: tier.level <= current.level,
    })),
  };
}

export function vipFeeBps(db, userId, now = Date.now()) {
  return vipSummary(db, userId, { now }).feeBps;
}

export function vipWithdrawalLimit(db, userId, now = Date.now()) {
  return vipSummary(db, userId, { now }).withdrawalLimit;
}
