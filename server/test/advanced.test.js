import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { settleContracts } from '../src/contracts.js';
import { MARKET_SEEDS } from '../src/db.js';

test('platform coins, swap, contracts and crypto loans', async (t) => {
  const app = createApp({
    dbPath: ':memory:', tickMs: 0, liveData: false, legacyFixtures: true,
    adminInitialPassword: 'AdvAdmin9!',
  });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());

  async function request(path, { method = 'GET', body, cookie } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await res.json();
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, payload, cookie: setCookie ? setCookie.split(';')[0] : cookie };
  }

  const user = await request('/api/auth/demo', { method: 'POST' });
  assert.equal(user.status, 200);
  const cookie = user.cookie;

  await t.test('admin can publish, edit, disable and delete a platform coin', async () => {
    const login = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: 'AdvAdmin9!' },
    });
    assert.equal(login.status, 200);
    const adminCookie = login.cookie;
    const initial = await request('/api/admin/coins', { cookie: adminCookie });
    assert.equal(initial.payload.data.items.length, MARKET_SEEDS.length);
    assert.equal(initial.payload.data.active, MARKET_SEEDS.length);
    assert.equal(initial.payload.data.items.find((row) => row.symbol === 'BTC/USDT').change7dPct, 4.62);

    const created = await request('/api/admin/coins', {
      method: 'POST', cookie: adminCookie,
      body: {
        symbol: 'LUM/USDT', name: 'Lumen Test', tone: '#5aa9ff', price: '12.50',
        change24hPct: '2.5', change1hPct: '0.4', change7dPct: '9.1',
        high24: '13', low24: '11', volume24: '123456', circulatingSupply: '1000000', sigmaBps: '90',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.payload.data.symbol, 'LUM/USDT');
    assert.equal(created.payload.data.change24hPct, 2.5);
    assert.equal(created.payload.data.change7dPct, 9.1);

    const markets = await request('/api/markets');
    assert.equal(markets.payload.data.length, MARKET_SEEDS.length + 1);
    const lum = markets.payload.data.find((row) => row.symbol === 'LUM/USDT');
    assert.ok(lum);
    assert.equal(lum.price, 12.5);
    assert.equal(lum.marketCap, 12_500_000);

    const updated = await request('/api/admin/coins/LUM', {
      method: 'PATCH', cookie: adminCookie, body: { price: '20', name: 'Lumen Updated', isActive: true },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.payload.data.price, 20);
    assert.equal(updated.payload.data.name, 'Lumen Updated');
    assert.equal(updated.payload.data.change7dPct, 9.1);

    const removed = await request('/api/admin/coins/LUM', { method: 'DELETE', cookie: adminCookie });
    assert.equal(removed.status, 200);
    assert.equal(removed.payload.data.deleted, true);
    assert.equal((await request('/api/markets')).payload.data.length, MARKET_SEEDS.length);
    assert.equal((await request('/api/swap/quote?fromAsset=USDT&toAsset=LUM&amount=10', { cookie })).status, 400);
  });

  await t.test('swap quote and execution charge a 0.30% fee and move balances', async () => {
    const quote = await request('/api/swap/quote?fromAsset=USDT&toAsset=ETH&amount=1000', { cookie });
    assert.equal(quote.status, 200);
    assert.equal(quote.payload.data.feeBps, 30);
    assert.ok(quote.payload.data.fee > 0);
    assert.ok(quote.payload.data.toAmount > 0.2);
    assert.equal(quote.payload.data.canSwap, true);

    const traded = await request('/api/swap', {
      method: 'POST', cookie, body: { fromAsset: 'USDT', toAsset: 'ETH', amount: '1000' },
    });
    assert.equal(traded.status, 201);
    assert.equal(traded.payload.data.toAmount, quote.payload.data.toAmount);
    const history = await request('/api/swap/history', { cookie });
    assert.equal(history.payload.data[0].fromAsset, 'USDT');
    assert.equal((await request('/api/swap', {
      method: 'POST', cookie, body: { fromAsset: 'USDT', toAsset: 'USDT', amount: '1' },
    })).status, 400);
  });

  await t.test('spot portfolio keeps average cost in USDT per token after fees', async () => {
    const before = (await request('/api/markets')).payload.data.find((row) => row.symbol === 'BTC/USDT');
    const order = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: '0.01' },
    });
    assert.equal(order.status, 201);
    assert.equal(order.payload.data.status, 'filled');
    const portfolio = await request('/api/portfolio', { cookie });
    const position = portfolio.payload.data.spotPositions.find((row) => row.symbol === 'BTC/USDT');
    assert.ok(position?.hasCostBasis);
    // A market buy adds its fee to cost basis. The unit price must remain in
    // USDT/token (about 49k), not be divided by the fixed-point scale twice.
    const expectedAverage = order.payload.data.averagePrice * (1 + order.payload.data.feeBps / 10000);
    assert.ok(Math.abs(position.averageCost - expectedAverage) < 0.02,
      `averageCost ${position.averageCost} should be near ${expectedAverage}`);
    assert.ok(position.averageCost > before.price * 0.9 && position.averageCost < before.price * 1.1);
    assert.ok(Math.abs(position.costBasis - position.quantity * position.averageCost) < 0.01);
    assert.ok(position.marketValue > 0);
    assert.ok(position.returnPct != null);
  });

  let margin;
  await t.test('contract account transfer, leverage limits and manual close', async () => {
    const transfer = await request('/api/contracts/transfer', {
      method: 'POST', cookie, body: { direction: 'in', amount: '1000' },
    });
    assert.equal(transfer.status, 201);
    assert.equal(transfer.payload.data.account.balance, 1000);

    const bad = await request('/api/contracts/positions', {
      method: 'POST', cookie, body: { symbol: 'BTC', side: 'long', margin: '100', leverage: 51 },
    });
    assert.equal(bad.status, 400);

    const opened = await request('/api/contracts/positions', {
      method: 'POST', cookie,
      body: { symbol: 'BTC', side: 'long', margin: '100', leverage: 10, takeProfitPrice: '999999', stopLossPrice: '1' },
    });
    assert.equal(opened.status, 201);
    assert.equal(opened.payload.data.side, 'long');
    assert.equal(opened.payload.data.leverage, 10);
    assert.equal(opened.payload.data.margin, 100);
    assert.equal(opened.payload.data.status, 'open');
    assert.ok(opened.payload.data.liquidationPrice > 0);
    margin = opened.payload.data.id;

    const overview = await request('/api/contracts/overview', { cookie });
    assert.equal(overview.payload.data.openPositions.length, 1);
    assert.equal(overview.payload.data.account.balance, 900);
    assert.equal(overview.payload.data.account.marginUsed, 100);

    const closed = await request(`/api/contracts/positions/${margin}/close`, { method: 'POST', cookie });
    assert.equal(closed.status, 200);
    assert.equal(closed.payload.data.status, 'closed');
    assert.equal(closed.payload.data.closeReason, 'manual');
    assert.equal((await request('/api/contracts/overview', { cookie })).payload.data.openPositions.length, 0);
  });

  await t.test('contract engine settles take-profit and liquidates an under-margined position', async () => {
    const market = (await request('/api/markets')).payload.data.find((row) => row.symbol === 'ETH/USDT');
    const opened = await request('/api/contracts/positions', {
      method: 'POST', cookie,
      body: { symbol: 'ETH', side: 'long', margin: '50', leverage: 5, takeProfitPrice: (market.price * 1.03).toFixed(3) },
    });
    assert.equal(opened.status, 201);
    const tp = Number((market.price * 1.035).toFixed(8));
    app.db.prepare('UPDATE markets SET price = ? WHERE symbol = ?').run(Math.round(tp * 1e8), 'ETH/USDT');
    settleContracts(app.db, [{ symbol: 'ETH/USDT', price: tp }]);
    let overview = (await request('/api/contracts/overview', { cookie })).payload.data;
    assert.equal(overview.openPositions.length, 0);
    assert.equal(overview.history[0].closeReason, 'take_profit');
    assert.ok(overview.history[0].pnl > 0);

    const btc = (await request('/api/markets')).payload.data.find((row) => row.symbol === 'BTC/USDT');
    const liquidated = await request('/api/contracts/positions', {
      method: 'POST', cookie,
      body: { symbol: 'BTC', side: 'long', margin: '50', leverage: 20 },
    });
    assert.equal(liquidated.status, 201);
    settleContracts(app.db, [{ symbol: 'BTC/USDT', price: btc.price * 0.5 }]);
    overview = (await request('/api/contracts/overview', { cookie })).payload.data;
    assert.equal(overview.openPositions.length, 0);
    assert.equal(overview.history[0].closeReason, 'liquidation');
    assert.equal(overview.history[0].status, 'liquidated');
  });

  await t.test('borrow crypto against USDT collateral and repay principal plus interest', async () => {
    const overview = await request('/api/loans/overview', { cookie });
    assert.equal(overview.status, 200);
    assert.equal(overview.payload.data.rules.maxLtvPercent, 50);
    assert.ok(overview.payload.data.coins.find((row) => row.asset === 'ETH'));

    const borrowed = await request('/api/loans/borrow', {
      method: 'POST', cookie, body: { asset: 'ETH', amount: '0.001' },
    });
    assert.equal(borrowed.status, 201);
    assert.equal(borrowed.payload.data.status, 'active');
    assert.ok(borrowed.payload.data.collateral > 0);
    const id = borrowed.payload.data.id;

    const withLoan = await request('/api/loans/overview', { cookie });
    assert.equal(withLoan.payload.data.active.length, 1);
    assert.ok(withLoan.payload.data.collateralLocked >= borrowed.payload.data.collateral);

    const repaid = await request(`/api/loans/${id}/repay`, { method: 'POST', cookie });
    assert.equal(repaid.status, 200);
    assert.equal(repaid.payload.data.status, 'repaid');
    const after = await request('/api/loans/overview', { cookie });
    assert.equal(after.payload.data.active.length, 0);
    assert.equal(after.payload.data.history[0].status, 'repaid');
  });
});
