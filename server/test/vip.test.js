import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { fundingOverview } from '../src/funding.js';
import { fromUnits, quoteAmount, toUnits } from '../src/money.js';
import { portfolioSnapshot, registerAccount, submitOrder } from '../src/services.js';
import { VIP_TIERS, vipSummary } from '../src/vip.js';

test('VIP tiers use rolling 30-day activity, lower fees and raise withdrawal limits', async (t) => {
  const app = createApp({
    dbPath: ':memory:', tickMs: 0, liveData: false, legacyFixtures: true, walletMode: 'ledger',
  });
  t.after(() => app.close());
  const db = app.db;
  const now = Date.now() + 50;
  const user = registerAccount(
    db,
    { username: 'viptrader', password: 'VipTrader123!' },
    { initialUnits: toUnits('100000') },
  );

  let summary = vipSummary(db, user.id, { now });
  assert.equal(summary.level, 0);
  assert.equal(summary.feeBps, 10);
  assert.equal(summary.withdrawalLimit, 100000);
  assert.equal(summary.next.level, 1);
  assert.equal(summary.next.remainingVolume, 10000);

  const position = db.prepare(`
    INSERT INTO contract_positions
      (user_id, symbol, side, margin, leverage, quantity, entry_price, liquidation_price, status, created_at)
    VALUES (?, 'BTC/USDT', 'long', ?, 10, ?, ?, 1, 'closed', ?)
  `);
  // 0.01 BTC at a 1,000,000 USDT mark = 10,000 USDT of opening notional.
  position.run(user.id, toUnits('100'), toUnits('0.01'), toUnits('1000000'), now);
  // Outside the 30-day window and must not count.
  position.run(user.id, toUnits('100'), toUnits('100'), toUnits('100000'), now - 31 * 86_400_000);

  summary = vipSummary(db, user.id, { now });
  assert.equal(summary.level, 1);
  assert.equal(summary.volume30d, 10000);
  assert.equal(summary.feeBps, 8);
  assert.equal(summary.feePct, 0.08);
  assert.equal(summary.withdrawalLimit, 150000);
  assert.equal(summary.tiers.length, VIP_TIERS.length);
  assert.equal(summary.tiers[1].isCurrent, true);
  assert.equal(fundingOverview(db, user.id).rules.withdrawalMax, 150000);

  const order = submitOrder(db, user.id, {
    symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: '0.01',
  });
  assert.equal(order.feeBps, 8);
  assert.equal(order.fee, fromUnits(order.quantity ? quoteAmount(toUnits(order.quantity), toUnits(String(order.averagePrice))) : 0n) * 0.0008);
  assert.equal(portfolioSnapshot(db, user.id).vip.level, 1);

  // Push into the highest measured tier and confirm the fee floor is zero.
  position.run(user.id, toUnits('100'), toUnits('100'), toUnits('50000'), now + 1);
  summary = vipSummary(db, user.id, { now: now + 2 });
  assert.equal(summary.level, 5);
  assert.equal(summary.feeBps, 0);
  assert.equal(summary.feePct, 0);
  assert.equal(summary.withdrawalLimit, 2000000);
  assert.equal(summary.next, null);
  assert.equal(summary.progressPct, 100);
});
