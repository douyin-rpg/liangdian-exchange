import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase, changeBalance, getBalance, writeLedger } from '../src/db.js';
import { initCoinCatalog } from '../src/coins.js';
import { initAccount } from '../src/account.js';
import { initFunding } from '../src/funding.js';
import { initSwap } from '../src/swap.js';
import { initContracts } from '../src/contracts.js';
import { initLoans } from '../src/loans.js';
import { initLockup } from '../src/lockup.js';
import { initAnalytics, analyticsOverview, assetReport, captureAnalyticsSnapshots } from '../src/analytics.js';
import { registerAccount } from '../src/services.js';
import { fromUnits, toUnits, UNIT } from '../src/money.js';

const DAY = 86_400_000;

function setup() {
  const db = openDatabase(':memory:');
  initCoinCatalog(db);
  initAccount(db);
  initFunding(db);
  initSwap(db);
  initContracts(db);
  initLoans(db);
  initLockup(db);
  initAnalytics(db);
  return db;
}

test('analytics reports zero and no return for a brand-new account', () => {
  const db = setup();
  const user = registerAccount(db, { username: 'analytics_empty', password: 'Analytics123!' });
  const now = Date.now() + 10;
  const overview = analyticsOverview(db, user.id, { now });
  assert.equal(overview.totalAssets, 0);
  assert.equal(overview.totalPnl, 0);
  assert.equal(overview.totalReturnPct, null);
  assert.equal(overview.todayPnl, 0);
  assert.equal(overview.todayReturnPct, null);
  const report = assetReport(db, user.id, { range: '90d' }, { now: now + 10 });
  assert.equal(report.summary.startValue, 0);
  assert.equal(report.summary.endValue, 0);
  assert.equal(report.summary.pnl, 0);
  assert.equal(report.summary.returnPct, null);
  assert.equal(report.trading.count, 0);
  assert.ok(Array.isArray(report.series));
  db.close();
});

test('background snapshot capture is throttled to one row per user per minute', () => {
  const db = setup();
  const now = Date.now() + 10;
  const user = registerAccount(db, { username: 'analytics_capture', password: 'Analytics123!' });
  assert.equal(captureAnalyticsSnapshots(db, { now }), 1);
  assert.equal(captureAnalyticsSnapshots(db, { now: now + 30_000 }), 0);
  assert.equal(captureAnalyticsSnapshots(db, { now: now + 61_000 }), 1);
  const rows = db.prepare('SELECT captured_at FROM asset_snapshots WHERE user_id = ? ORDER BY captured_at').all(user.id);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].captured_at, now);
  assert.equal(rows[1].captured_at, now + 61_000);
  db.close();
});

test('asset return excludes deposits and records profit and today PnL', () => {
  const db = setup();
  const now = Date.now() + 10;
  const user = registerAccount(
    db,
    { username: 'analytics_profit', password: 'Analytics123!' },
    { initialUnits: 10_000 * UNIT },
  );
  const first = analyticsOverview(db, user.id, { now });
  assert.equal(first.totalAssets, 10_000);
  assert.equal(first.totalNetContributions, 10_000);
  assert.equal(first.totalPnl, 0);
  assert.equal(first.totalReturnPct, 0);
  assert.equal(first.todayPnl, 0);

  const later = now + DAY;
  const credited = 100 * UNIT;
  const nextBalance = changeBalance(db, user.id, 'USDT', credited, 0);
  writeLedger(db, {
    userId: user.id,
    asset: 'USDT',
    kind: 'referral_rebate',
    amount: credited,
    balanceAfter: nextBalance.available,
    note: 'analytics test profit',
    createdAt: later - 1000,
  });
  const overview = analyticsOverview(db, user.id, { now: later });
  assert.equal(overview.totalAssets, 10_100);
  assert.equal(overview.totalPnl, 100);
  assert.equal(overview.totalReturnPct, 1);
  assert.equal(overview.todayPnl, 100);

  const report = assetReport(db, user.id, { range: '7d' }, { now: later });
  assert.equal(report.summary.startValue, 10_000);
  assert.equal(report.summary.endValue, 10_100);
  assert.equal(report.summary.netFlow, 0);
  assert.equal(report.summary.pnl, 100);
  assert.equal(report.summary.returnPct, 1);
  assert.equal(report.summary.changePct, 1);
  assert.equal(report.summary.hasBaseline, true);
  assert.ok(report.series.length >= 2);
  assert.equal(report.series.at(-1).value, 10_100);

  const deposit = 500 * UNIT;
  const fundedBalance = changeBalance(db, user.id, 'USDT', deposit, 0);
  writeLedger(db, {
    userId: user.id,
    asset: 'USDT',
    kind: 'deposit',
    amount: deposit,
    balanceAfter: fundedBalance.available,
    note: 'analytics test deposit',
    createdAt: later + 1000,
  });
  const afterDeposit = assetReport(db, user.id, { range: '7d' }, { now: later + 2 * DAY });
  assert.equal(afterDeposit.summary.startValue, 10_000);
  assert.equal(afterDeposit.summary.endValue, 10_600);
  assert.equal(afterDeposit.summary.change, 600);
  assert.equal(afterDeposit.summary.netFlow, 500);
  assert.equal(afterDeposit.summary.pnl, 100);
  assert.equal(afterDeposit.summary.returnPct, 1);
  assert.equal(afterDeposit.summary.changePct, 6);
  db.close();
});

test('asset report validates ranges and includes contract realized PnL', () => {
  const db = setup();
  const now = Date.now() + 10;
  const user = registerAccount(db, { username: 'analytics_contract', password: 'Analytics123!' });
  assert.throws(() => assetReport(db, user.id, { range: 'nonsense' }, { now }), /统计区间/);
  assert.throws(() => assetReport(db, user.id, { range: 'custom', start: '2026-01-01', end: '2025-01-01' }, { now }), /开始日期/);
  assert.throws(() => assetReport(db, user.id, { range: 'custom', start: '2024-01-01' }, { now }), /不能超过/);
  db.prepare(`
    INSERT INTO contract_positions
      (user_id, symbol, side, margin, leverage, quantity, entry_price, liquidation_price, status, realized_pnl, close_price, close_reason, created_at, closed_at)
    VALUES (?, 'BTC/USDT', 'long', ?, 5, ?, ?, 0, 'closed', ?, ?, 'manual', ?, ?)
  `).run(user.id, 100 * UNIT, UNIT, 100 * UNIT, 15 * UNIT, 110 * UNIT, now - 2 * DAY, now - DAY);
  const report = assetReport(db, user.id, { range: '7d' }, { now });
  assert.equal(report.trading.contract.count, 1);
  assert.equal(report.trading.contract.pnl, 15);
  assert.equal(report.trading.count, 1);
  assert.equal(report.trading.pnl, 15);
  assert.equal(report.trading.categories.find((item) => item.key === 'contract').pnl, 15);
  db.close();
});

test('analytics HTTP endpoints work and require an authenticated session', async (t) => {
  const { createApp } = await import('../src/app.js');
  const app = createApp({ dbPath: ':memory:', tickMs: 0, liveData: false, legacyFixtures: false });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());
  const anonymous = await fetch(`${base}/api/analytics/overview`);
  assert.equal(anonymous.status, 401);
  const registered = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'analytics_http', password: 'Analytics123!' }),
  });
  assert.equal(registered.status, 201);
  const cookie = registered.headers.get('set-cookie').split(';')[0];
  const overview = await fetch(`${base}/api/analytics/overview`, { headers: { Cookie: cookie } });
  assert.equal(overview.status, 200);
  const overviewData = (await overview.json()).data;
  assert.equal(overviewData.totalAssets, 0);
  assert.ok(Object.hasOwn(overviewData, 'totalReturnPct'));
  const reportResponse = await fetch(`${base}/api/analytics/report?range=90d`, { headers: { Cookie: cookie } });
  assert.equal(reportResponse.status, 200);
  const report = (await reportResponse.json()).data;
  assert.equal(report.range.key, '90d');
  assert.equal(report.summary.endValue, 0);
  const invalid = await fetch(`${base}/api/analytics/report?range=invalid`, { headers: { Cookie: cookie } });
  assert.equal(invalid.status, 400);
});
