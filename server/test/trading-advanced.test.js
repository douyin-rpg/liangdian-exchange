import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { settleCrossedOrders } from '../src/services.js';

test('advanced order ticket — stop-limit conditional orders and post-only', async (t) => {
  const app = createApp({ dbPath: ':memory:', tickMs: 0, liveData: false, legacyFixtures: true });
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
    const cookieHeader = res.headers.get('set-cookie');
    return { status: res.status, payload, cookie: cookieHeader ? cookieHeader.split(';')[0] : cookie };
  }

  const registered = await request('/api/auth/register', {
    method: 'POST', body: { username: 'advancedtrader', password: 'Advanced123!', displayName: 'Advanced' },
  });
  assert.equal(registered.status, 201);
  const cookie = registered.cookie;
  const market = (await request('/api/markets')).payload.data.find((row) => row.symbol === 'BTC/USDT');
  const symbol = market.symbol;
  const encodedSymbol = encodeURIComponent(symbol);
  const buy = (body) => request('/api/orders', { method: 'POST', cookie, body: { symbol, side: 'buy', ...body } });

  await t.test('stop-limit stays armed until its trigger trades, then fills as a limit order', async () => {
    const stopPrice = Number((market.price * 1.02).toFixed(2));
    const limitPrice = Number((market.price * 1.03).toFixed(2));
    const before = (await request('/api/dashboard', { cookie })).payload.data;
    const placed = await buy({
      type: 'stop-limit', quantity: '0.01', stopPrice: String(stopPrice), limitPrice: String(limitPrice),
    });
    assert.equal(placed.status, 201);
    assert.equal(placed.payload.data.type, 'stop-limit');
    assert.equal(placed.payload.data.status, 'open');
    assert.equal(placed.payload.data.triggerPrice, stopPrice);
    assert.equal(placed.payload.data.triggeredAt, null);
    assert.ok(placed.payload.data.reserved > 0);

    const afterPlace = (await request('/api/dashboard', { cookie })).payload.data;
    assert.ok(Math.abs(afterPlace.availableUsdt - (before.availableUsdt - placed.payload.data.reserved)) < 1e-6);

    // Price has not reached the trigger: the resting condition must remain untouched.
    settleCrossedOrders(app.db, [{ symbol, price: stopPrice - 10 }]);
    let list = await request(`/api/orders?symbol=${encodedSymbol}&limit=10`, { cookie });
    let row = list.payload.data.find((item) => item.id === placed.payload.data.id);
    assert.equal(row.status, 'open');
    assert.equal(row.triggeredAt, null);

    // Move the market through the stop, but keep it below the buy limit: it should trigger and fill.
    app.db.prepare('UPDATE markets SET price = ? WHERE symbol = ?').run(Math.round(stopPrice * 1e8), symbol);
    settleCrossedOrders(app.db, [{ symbol, price: stopPrice }]);
    list = await request(`/api/orders?symbol=${encodedSymbol}&limit=10`, { cookie });
    row = list.payload.data.find((item) => item.id === placed.payload.data.id);
    assert.equal(row.status, 'filled');
    assert.ok(Number.isFinite(row.triggeredAt));
    assert.equal(row.type, 'stop-limit');
    assert.ok(Math.abs(row.averagePrice - stopPrice) < 1e-8);

    const ledger = await request('/api/ledger?limit=20', { cookie });
    assert.ok(ledger.payload.data.some((entry) => entry.kind === 'trade_buy' && entry.asset === 'BTC'));
  });

  await t.test('post-only rejects a marketable limit and accepts a resting limit', async () => {
    const before = (await request('/api/dashboard', { cookie })).payload.data;
    const crossing = await buy({
      type: 'limit', quantity: '0.01', limitPrice: String(Number((market.price * 1.1).toFixed(2))), postOnly: true,
    });
    assert.equal(crossing.status, 400);
    assert.equal(crossing.payload.error.code, 'POST_ONLY_REJECTED');
    const after = (await request('/api/dashboard', { cookie })).payload.data;
    assert.equal(after.availableUsdt, before.availableUsdt);

    const resting = await buy({
      type: 'limit', quantity: '0.01', limitPrice: String(Number((market.price * 0.8).toFixed(2))), postOnly: true,
    });
    assert.equal(resting.status, 201);
    assert.equal(resting.payload.data.status, 'open');
    const cancelled = await request(`/api/orders/${resting.payload.data.id}/cancel`, { method: 'POST', cookie });
    assert.equal(cancelled.status, 200);
  });

  await t.test('invalid trigger prices and unsupported option combinations are rejected', async () => {
    const bad = await buy({
      type: 'stop-limit', quantity: '0.01', stopPrice: '-1', limitPrice: String(market.price),
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.payload.error.code, 'INVALID_TRIGGER_PRICE');
    const wrongOption = await buy({ type: 'market', quantity: '0.01', postOnly: true });
    assert.equal(wrongOption.status, 400);
    assert.equal(wrongOption.payload.error.code, 'INVALID_ORDER_OPTION');
  });
});
