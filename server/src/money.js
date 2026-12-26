export const UNIT = 100_000_000;
const UNIT_BIG = BigInt(UNIT);

/** Parse a positive decimal string into fixed-point units (8 decimals). */
export function toUnits(value, label = '金额') {
  const s = String(value ?? '').trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(s)) {
    throw new Error(`${label}格式不正确，最多支持 8 位小数`);
  }
  const [whole, fraction = ''] = s.split('.');
  const units = BigInt(whole) * UNIT_BIG + BigInt((fraction + '00000000').slice(0, 8));
  if (units > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${label}超出允许范围`);
  }
  return Number(units);
}

export function fromUnits(units) {
  return Number(units) / UNIT;
}

export function roundUnits(value) {
  return Math.max(0, Math.round(value));
}

/** quantity(units) × price(units) / UNIT, rounded to the nearest unit. */
export function quoteAmount(quantityUnits, priceUnits) {
  const numerator = BigInt(quantityUnits) * BigInt(priceUnits);
  return Number((numerator + UNIT_BIG / 2n) / UNIT_BIG);
}

export function feeFor(amountUnits, feeBps) {
  return Number((BigInt(amountUnits) * BigInt(feeBps) + 5000n) / 10000n);
}

/** Simple, non-compounding simulated interest. */
export function accruedInterest(principalUnits, aprBps, elapsedMs, capMs) {
  const time = BigInt(Math.max(0, Math.min(elapsedMs, capMs)));
  const numerator = BigInt(principalUnits) * BigInt(aprBps) * time;
  return Number(numerator / (10000n * 365n * 86_400_000n));
}

export function percentChange(priceUnits, openUnits) {
  if (!openUnits) return 0;
  return ((priceUnits - openUnits) / openUnits) * 100;
}
