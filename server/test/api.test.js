import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { MARKET_SEEDS } from '../src/db.js';

const DEMO_PASSWORD = 'Demo1234!';

test('Lumen Sandbox API — auth, simulated trading, earn and ledger', async (t) => {
  const app = createApp({ dbPath: ':memory:', tickMs: 0, liveData: false, legacyFixtures: true });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());

  async function request(path, { method = 'GET', body, cookie } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await res.json();
    const setCookie = res.headers.get('set-cookie');
    return {
      status: res.status,
      payload,
      cookie: setCookie ? setCookie.split(';')[0] : cookie,
    };
  }

  let cookie;
  let btcMarket;

  await t.test('public health and simulated markets are available', async () => {
    const health = await request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.payload.data.mode, 'sandbox');
    assert.equal(health.payload.data.demoOnly, true);

    const markets = await request('/api/markets');
    assert.equal(markets.status, 200);
    assert.equal(markets.payload.data.length, MARKET_SEEDS.length);
    btcMarket = markets.payload.data.find((item) => item.symbol === 'BTC/USDT');
    assert.equal(btcMarket.price, 68342.18);
    assert.equal(btcMarket.sparkline.length, 48);
    assert.ok(btcMarket.change24hPct > 0);
    assert.ok(btcMarket.marketCap > 1_000_000_000_000);
    assert.ok(btcMarket.circulatingSupply > 0);
    assert.ok(Number.isFinite(btcMarket.change1hPct));
    assert.ok(Number.isFinite(btcMarket.change7dPct));
    assert.equal(btcMarket.sparkline7d.length, 56);
    assert.equal(btcMarket.sparkline7d.at(-1), btcMarket.price);
    assert.ok(markets.payload.data.some((item) => item.symbol === 'LTC/USDT'));
    assert.ok(markets.payload.data.some((item) => item.symbol === 'GOLD/USDT'));

    const exchanges = await request('/api/exchanges');
    assert.equal(exchanges.status, 200);
    assert.equal(exchanges.payload.data.exchanges.length, 15);
    assert.equal(exchanges.payload.data.summary.count, 15);
    assert.equal(exchanges.payload.data.exchanges[0].id, 'binance');
    assert.ok(exchanges.payload.data.exchanges.every((item) => item.logo.startsWith('/assets/exchanges/')));
    assert.ok(Math.abs(exchanges.payload.data.exchanges.reduce((sum, item) => sum + item.share, 0) - 1) < 1e-9);
    assert.equal(exchanges.payload.data.exchanges.find((item) => item.id === 'cexio').performance24hPct, 1279.09);
    const exchangeLogo = await fetch(`${base}/assets/exchanges/binance.png`);
    assert.equal(exchangeLogo.status, 200);
    assert.match(exchangeLogo.headers.get('content-type') ?? '', /^image\/png/);
    const coinLogo = await fetch(`${base}/assets/coins/dot.jpg`);
    assert.equal(coinLogo.status, 200);
    assert.match(coinLogo.headers.get('content-type') ?? '', /^image\/jpeg/);

    const history = await request(`/api/markets/${encodeURIComponent('BTC/USDT')}/history?points=30`);
    assert.equal(history.status, 200);
    assert.equal(history.payload.data.points.length, 30);
    assert.equal(history.payload.data.market.symbol, 'BTC/USDT');
  });

  await t.test('private APIs reject anonymous callers', async () => {
    const me = await request('/api/me');
    assert.equal(me.status, 401);
    assert.equal(me.payload.ok, false);
    assert.equal(me.payload.error.code, 'UNAUTHORIZED');
    const order = await request('/api/orders', {
      method: 'POST', body: { symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: '0.01' },
    });
    assert.equal(order.status, 401);
  });

  await t.test('registration grants only virtual starting funds and rejects duplicates', async () => {
    const registered = await request('/api/auth/register', {
      method: 'POST',
      body: { username: 'alice', password: 'Password1!', displayName: 'Alice' },
    });
    assert.equal(registered.status, 201);
    assert.equal(registered.payload.data.user.username, 'alice');
    cookie = registered.cookie;
    assert.match(cookie, /^lumen_session=/);
    assert.doesNotMatch(JSON.stringify(registered.payload), /Password1|password_hash|password_salt/);

    const me = await request('/api/me', { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.payload.data.user.displayName, 'Alice');

    const dashboard = await request('/api/dashboard', { cookie });
    assert.equal(dashboard.payload.data.totalUsdt, 25_000);
    assert.equal(dashboard.payload.data.availableUsdt, 25_000);
    assert.equal(dashboard.payload.data.lockedUsdt, 0);
    assert.equal(dashboard.payload.data.openOrders, 0);
    assert.equal(dashboard.payload.data.demo, true);
    assert.equal(dashboard.payload.data.balances.find((b) => b.asset === 'USDT').available, 25_000);

    const badPassword = await request('/api/auth/login', {
      method: 'POST', body: { username: 'alice', password: 'wrong-password' },
    });
    assert.equal(badPassword.status, 401);
    assert.equal(badPassword.payload.error.code, 'INVALID_CREDENTIALS');

    const duplicate = await request('/api/auth/register', {
      method: 'POST', body: { username: 'ALICE', password: 'AnotherPass1!' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.payload.error.code, 'USERNAME_TAKEN');

    const invalid = await request('/api/auth/register', {
      method: 'POST', body: { username: 'a', password: 'x' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.payload.error.code, 'INVALID_USERNAME');

    const ledger = await request('/api/ledger', { cookie });
    assert.equal(ledger.payload.data.length, 1);
    assert.equal(ledger.payload.data[0].kind, 'welcome_bonus');
    assert.equal(ledger.payload.data[0].amount, 25_000);
    assert.equal(ledger.payload.data[0].balanceAfter, 25_000);
  });

  await t.test('market buys and sells move the simulated balances and ledger', async () => {
    const buyQty = 0.1;
    const notional = btcMarket.price * buyQty;
    const fee = Math.round(notional * 1e8 * 10 / 10000) / 1e8;
    const bought = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: String(buyQty) },
    });
    assert.equal(bought.status, 201);
    assert.equal(bought.payload.data.status, 'filled');
    assert.equal(bought.payload.data.side, 'buy');
    assert.equal(bought.payload.data.quantity, buyQty);
    assert.equal(bought.payload.data.averagePrice, btcMarket.price);
    assert.ok(Math.abs(bought.payload.data.fee - fee) < 1e-7);

    let dashboard = await request('/api/dashboard', { cookie });
    let btc = dashboard.payload.data.balances.find((b) => b.asset === 'BTC');
    assert.equal(btc.total, buyQty);
    assert.ok(Math.abs(dashboard.payload.data.availableUsdt - (25_000 - notional - fee)) < 1e-6);
    assert.ok(Math.abs(dashboard.payload.data.totalUsdt - (dashboard.payload.data.availableUsdt + notional)) < 1e-6);

    const sellQty = 0.04;
    const sellNotional = btcMarket.price * sellQty;
    const sellFee = Math.round(sellNotional * 1e8 * 10 / 10000) / 1e8;
    const sold = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'sell', type: 'market', quantity: String(sellQty) },
    });
    assert.equal(sold.status, 201);
    assert.equal(sold.payload.data.status, 'filled');
    assert.equal(sold.payload.data.side, 'sell');

    dashboard = await request('/api/dashboard', { cookie });
    btc = dashboard.payload.data.balances.find((b) => b.asset === 'BTC');
    assert.ok(Math.abs(btc.total - (buyQty - sellQty)) < 1e-9);
    const expectedUsdt = 25_000 - notional - fee + sellNotional - sellFee;
    assert.ok(Math.abs(dashboard.payload.data.availableUsdt - expectedUsdt) < 1e-5);

    const trades = await request('/api/trades?symbol=BTC%2FUSDT', { cookie });
    assert.equal(trades.payload.data.length, 2);
    assert.equal(trades.payload.data[0].side, 'sell');
    assert.equal(trades.payload.data[1].side, 'buy');

    const ledger = await request('/api/ledger?limit=20', { cookie });
    const kinds = ledger.payload.data.map((row) => row.kind);
    assert.ok(kinds.includes('trade_buy'));
    assert.ok(kinds.includes('trade_sell'));
    assert.ok(ledger.payload.data.some((row) => row.asset === 'BTC' && row.amount === buyQty));
    assert.ok(ledger.payload.data.some((row) => row.asset === 'USDT' && row.amount < 0));
  });

  await t.test('insufficient balance and invalid quantities are rejected without charging', async () => {
    const before = await request('/api/dashboard', { cookie });
    const tooBig = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: '1000' },
    });
    assert.equal(tooBig.status, 400);
    assert.equal(tooBig.payload.error.code, 'INSUFFICIENT_FUNDS');

    const tooMuchCoin = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'sell', type: 'market', quantity: '9' },
    });
    assert.equal(tooMuchCoin.status, 400);
    assert.equal(tooMuchCoin.payload.error.code, 'INSUFFICIENT_FUNDS');

    const malformed = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: '-1' },
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.payload.error.code, 'INVALID_QUANTITY');

    const after = await request('/api/dashboard', { cookie });
    assert.deepEqual(after.payload.data.balances, before.payload.data.balances);
  });

  await t.test('limit orders reserve funds, can be cancelled, and return everything', async () => {
    const before = await request('/api/dashboard', { cookie });
    const limitPrice = Number((btcMarket.price * 0.8).toFixed(2));
    const quantity = 0.05;
    const notional = limitPrice * quantity;
    const fee = Math.round(notional * 1e8 * 10 / 10000) / 1e8;
    const reserved = notional + fee;
    const placed = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'BTC/USDT', side: 'buy', type: 'limit', quantity: String(quantity), limitPrice: String(limitPrice) },
    });
    assert.equal(placed.status, 201);
    assert.equal(placed.payload.data.status, 'open');
    assert.ok(Math.abs(placed.payload.data.reserved - reserved) < 1e-5);

    let dashboard = await request('/api/dashboard', { cookie });
    assert.equal(dashboard.payload.data.openOrders, 1);
    assert.ok(Math.abs(dashboard.payload.data.availableUsdt - (before.payload.data.availableUsdt - reserved)) < 1e-5);
    assert.ok(Math.abs(dashboard.payload.data.lockedUsdt - reserved) < 1e-5);

    const open = await request('/api/orders?status=open&symbol=BTC%2FUSDT', { cookie });
    assert.equal(open.payload.data.length, 1);
    assert.equal(open.payload.data[0].id, placed.payload.data.id);

    const cancelled = await request(`/api/orders/${placed.payload.data.id}/cancel`, { method: 'POST', cookie });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.payload.data.status, 'cancelled');

    dashboard = await request('/api/dashboard', { cookie });
    assert.equal(dashboard.payload.data.openOrders, 0);
    assert.ok(Math.abs(dashboard.payload.data.availableUsdt - before.payload.data.availableUsdt) < 1e-5);
    assert.ok(Math.abs(dashboard.payload.data.lockedUsdt) < 1e-9);

    const twice = await request(`/api/orders/${placed.payload.data.id}/cancel`, { method: 'POST', cookie });
    assert.equal(twice.status, 409);
    assert.equal(twice.payload.error.code, 'ORDER_NOT_OPEN');

    const ledger = await request('/api/ledger?limit=5', { cookie });
    assert.equal(ledger.payload.data[0].kind, 'order_cancel_refund');
    assert.ok(Math.abs(ledger.payload.data[0].amount - reserved) < 1e-5);

    const marketable = await request('/api/orders', {
      method: 'POST', cookie,
      body: {
        symbol: 'BTC/USDT', side: 'buy', type: 'limit', quantity: '0.01',
        limitPrice: String(Number((btcMarket.price * 1.05).toFixed(2))),
      },
    });
    assert.equal(marketable.status, 201);
    assert.equal(marketable.payload.data.status, 'filled');
    assert.equal(marketable.payload.data.averagePrice, btcMarket.price);

    const unknown = await request('/api/orders', {
      method: 'POST', cookie,
      body: { symbol: 'NOPE/USDT', side: 'buy', type: 'market', quantity: '0.01' },
    });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.payload.error.code, 'MARKET_NOT_FOUND');
  });

  await t.test('earn locks USDT, previews accrual, and redemption handles both early and matured cases', async () => {
    const products = await request('/api/earn/products');
    assert.equal(products.payload.data.length, 3);
    const balanced = products.payload.data.find((item) => item.id === 'balanced-30');
    assert.equal(balanced.aprPct, 4.6);
    assert.equal(balanced.minAmount, 200);

    const before = await request('/api/dashboard', { cookie });
    const subscription = await request('/api/earn/orders', {
      method: 'POST', cookie, body: { productId: 'balanced-30', amount: '1000' },
    });
    assert.equal(subscription.status, 201);
    assert.equal(subscription.payload.data.status, 'active');
    assert.equal(subscription.payload.data.principal, 1000);
    const orderId = subscription.payload.data.id;

    let dashboard = await request('/api/dashboard', { cookie });
    assert.equal(dashboard.payload.data.earn.activeCount, 1);
    assert.equal(dashboard.payload.data.earn.principal, 1000);
    assert.ok(Math.abs(dashboard.payload.data.availableUsdt - (before.payload.data.availableUsdt - 1000)) < 1e-6);
    assert.ok(Math.abs(dashboard.payload.data.lockedUsdt - 1000) < 1e-6);

    const tooSmall = await request('/api/earn/orders', {
      method: 'POST', cookie, body: { productId: 'balanced-30', amount: '1' },
    });
    assert.equal(tooSmall.status, 400);
    assert.equal(tooSmall.payload.error.code, 'AMOUNT_TOO_SMALL');

    const early = await request(`/api/earn/orders/${orderId}/redeem`, { method: 'POST', cookie });
    assert.equal(early.status, 200);
    assert.equal(early.payload.data.payout, 1000);
    assert.equal(early.payload.data.interest, 0);
    assert.equal(early.payload.data.matured, false);

    const again = await request(`/api/earn/orders/${orderId}/redeem`, { method: 'POST', cookie });
    assert.equal(again.status, 409);
    assert.equal(again.payload.error.code, 'ALREADY_REDEEMED');

    const second = await request('/api/earn/orders', {
      method: 'POST', cookie, body: { productId: 'steady-7', amount: '100' },
    });
    assert.equal(second.status, 201);
    const now = Date.now();
    app.db.prepare('UPDATE earn_orders SET started_at = ?, matures_at = ? WHERE id = ?')
      .run(now - 8 * 86_400_000, now - 86_400_000, second.payload.data.id);

    const orders = await request('/api/earn/orders', { cookie });
    const maturedOrder = orders.payload.data.find((item) => item.id === second.payload.data.id);
    assert.equal(maturedOrder.matured, true);
    assert.ok(maturedOrder.accrued > 0);
    assert.ok(maturedOrder.accrued <= maturedOrder.interestAtMaturity + 1e-6);

    const redeemed = await request(`/api/earn/orders/${second.payload.data.id}/redeem`, {
      method: 'POST', cookie,
    });
    assert.equal(redeemed.status, 200);
    assert.equal(redeemed.payload.data.matured, true);
    assert.ok(redeemed.payload.data.interest > 0);
    assert.ok(Math.abs(redeemed.payload.data.payout - (100 + redeemed.payload.data.interest)) < 1e-8);

    dashboard = await request('/api/dashboard', { cookie });
    assert.equal(dashboard.payload.data.earn.activeCount, 0);
    assert.ok(Math.abs(dashboard.payload.data.lockedUsdt) < 1e-9);
    assert.ok(dashboard.payload.data.availableUsdt > before.payload.data.availableUsdt);
  });

  await t.test('the seeded demo account can enter without registration, and logout revokes the session', async () => {
    const demo = await request('/api/auth/demo', { method: 'POST', body: {} });
    assert.equal(demo.status, 200);
    assert.equal(demo.payload.data.user.username, 'demo');
    const demoMe = await request('/api/me', { cookie: demo.cookie });
    assert.equal(demoMe.status, 200);
    const demoDashboard = await request('/api/dashboard', { cookie: demo.cookie });
    assert.equal(demoDashboard.payload.data.demo, true);

    const loggedOut = await request('/api/auth/logout', { method: 'POST', cookie });
    assert.equal(loggedOut.status, 200);
    assert.equal(loggedOut.payload.data.loggedOut, true);
    const oldSession = await request('/api/me', { cookie });
    assert.equal(oldSession.status, 401);

    const manual = await request('/api/auth/login', {
      method: 'POST', body: { username: 'demo', password: DEMO_PASSWORD },
    });
    assert.equal(manual.status, 200);
    assert.equal(manual.payload.data.user.username, 'demo');
  });

  await t.test('lock-up mining follows the seven public product tiers and keeps virtual funds consistent', async () => {
    const login = await request('/api/auth/login', {
      method: 'POST', body: { username: 'alice', password: 'Password1!' },
    });
    assert.equal(login.status, 200);
    cookie = login.cookie;
    const products = await request('/api/lockup/products');
    assert.equal(products.status, 200);
    assert.equal(products.payload.data.length, 7);
    assert.equal(products.payload.data[0].durationDays, 1);
    assert.equal(products.payload.data[0].dailyRatePct, 0.7);
    assert.equal(products.payload.data[0].minAmount, 200);
    assert.equal(products.payload.data[0].maxAmount, 1000);
    assert.equal(products.payload.data[0].redeemable, true);
    assert.equal(products.payload.data[0].penaltyPct, 2);
    assert.equal(products.payload.data.at(-1).durationDays, 120);
    assert.equal(products.payload.data.at(-1).dailyRatePct, 3);
    assert.equal(products.payload.data.at(-1).redeemable, false);

    const before = (await request('/api/dashboard', { cookie })).payload.data;
    const locked = await request('/api/lockup/orders', {
      method: 'POST', cookie, body: { productId: 2, amount: 300 },
    });
    assert.equal(locked.status, 201);
    assert.equal(locked.payload.data.principal, 300);
    assert.equal(locked.payload.data.dailyRatePct, 1);
    assert.equal(locked.payload.data.expectedInterest, 21);
    assert.equal(locked.payload.data.expectedPayout, 321);
    assert.equal(locked.payload.data.redeemable, true);
    const during = (await request('/api/dashboard', { cookie })).payload.data;
    assert.ok(Math.abs(during.availableUsdt - (before.availableUsdt - 300)) < 1e-6);
    assert.ok(Math.abs(during.lockedUsdt - (before.lockedUsdt + 300)) < 1e-6);
    assert.ok(Math.abs(during.totalUsdt - before.totalUsdt) < 1e-6);

    const redeemed = await request(`/api/lockup/orders/${locked.payload.data.id}/redeem`, {
      method: 'POST', cookie, body: {},
    });
    assert.equal(redeemed.status, 200);
    assert.equal(redeemed.payload.data.matured, false);
    assert.equal(redeemed.payload.data.interest, 0);
    assert.equal(redeemed.payload.data.penalty, 6);
    assert.equal(redeemed.payload.data.payout, 294);
    const after = (await request('/api/dashboard', { cookie })).payload.data;
    assert.ok(Math.abs(after.availableUsdt - (before.availableUsdt - 6)) < 1e-6);
    assert.ok(Math.abs(after.lockedUsdt - before.lockedUsdt) < 1e-6);
    const ledger = await request('/api/ledger', { cookie });
    assert.ok(ledger.payload.data.some((entry) => entry.kind === 'lockup_lock'));
    assert.ok(ledger.payload.data.some((entry) => entry.kind === 'lockup_redeem'));

    const fixed = await request('/api/lockup/orders', {
      method: 'POST', cookie, body: { productId: 4, amount: 1000 },
    });
    assert.equal(fixed.status, 201);
    assert.equal(fixed.payload.data.redeemable, false);
    const rejected = await request(`/api/lockup/orders/${fixed.payload.data.id}/redeem`, {
      method: 'POST', cookie, body: {},
    });
    assert.equal(rejected.status, 409);
    assert.equal(rejected.payload.error.code, 'NOT_REDEEMABLE');
  });

  await t.test('the SSE stream emits a simulated price snapshot', async () => {
    const controller = new AbortController();
    const res = await fetch(`${base}/api/stream`, { signal: controller.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/event-stream/);
    const reader = res.body.getReader();
    let text = '';
    while (!text.includes('event: prices')) {
      const { value, done } = await reader.read();
      if (done) break;
      text += Buffer.from(value).toString('utf8');
    }
    controller.abort();
    assert.match(text, /event: prices/);
    const line = text.split('\n').find((item) => item.startsWith('data: '));
    const snapshot = JSON.parse(line.slice('data: '.length));
    assert.equal(snapshot.quotes.length, MARKET_SEEDS.length);
    assert.equal(snapshot.quotes[0].symbol, 'BTC/USDT');
    assert.ok(snapshot.quotes.every((quote) => quote.marketCap > 0));
  });
});
