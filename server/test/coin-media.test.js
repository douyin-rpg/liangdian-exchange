import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

const pngData = `data:image/png;base64,${readFileSync(new URL('../../public/assets/coins/btc.png', import.meta.url)).toString('base64')}`;

test('admin coin icons and generated K-line settings', async (t) => {
  const app = createApp({
    dbPath: ':memory:', tickMs: 0, liveData: false, legacyFixtures: true,
    adminInitialPassword: 'CoinAdmin9!',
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

  const login = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'admin', password: 'CoinAdmin9!' },
  });
  assert.equal(login.status, 200);
  const adminCookie = login.cookie;

  let initialCandles;
  await t.test('built-in and preview icons are generated and validated', async () => {
    const list = await request('/api/admin/coins', { cookie: adminCookie });
    const btc = list.payload.data.items.find((row) => row.baseAsset === 'BTC');
    assert.equal(btc.iconSource, 'auto');
    assert.equal(btc.klineMinutes, 15);
    assert.equal(btc.klineCount, 120);

    const preview = await request('/api/admin/coins/icon-preview', {
      method: 'POST', cookie: adminCookie,
      body: { baseAsset: 'QRL', tone: '#112233', iconStyle: 'ring', iconGlyph: 'Q' },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.payload.data.iconSource, 'auto');
    assert.match(preview.payload.data.iconData, /^data:image\/svg\+xml;base64,/);

    const invalid = await request('/api/admin/coins/icon-preview', {
      method: 'POST', cookie: adminCookie,
      body: { iconSource: 'upload', iconData: 'data:image/png;base64,AAAA' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.payload.error.code, 'INVALID_COIN_ICON');
  });

  await t.test('a new coin exposes its icon and configured K-line series', async () => {
    const created = await request('/api/admin/coins', {
      method: 'POST', cookie: adminCookie,
      body: {
        symbol: 'QRL/USDT', name: 'Qurlium', tone: '#112233', price: '4.25',
        change24hPct: '3.2', change1hPct: '0.3', change7dPct: '8.4',
        high24: '4.4', low24: '4.0', volume24: '987654', circulatingSupply: '2500000',
        sigmaBps: '30', sortOrder: '2000',
        iconSource: 'auto', iconStyle: 'tile', iconGlyph: 'QR',
        klineMinutes: '30', klineCount: '48', klinePattern: 'pump', klineVolatilityBps: '420',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.payload.data.iconSource, 'auto');
    assert.equal(created.payload.data.iconStyle, 'tile');
    assert.equal(created.payload.data.iconGlyph, 'QR');
    assert.equal(created.payload.data.klineMinutes, 30);
    assert.equal(created.payload.data.klineCount, 48);
    assert.equal(created.payload.data.klinePattern, 'pump');
    assert.equal(created.payload.data.klineVolatilityBps, 420);

    const markets = await request('/api/markets');
    const qrl = markets.payload.data.find((row) => row.baseAsset === 'QRL');
    assert.ok(qrl?.iconUrl);
    assert.equal(qrl.klineMinutes, 30);
    assert.equal(qrl.klineCount, 48);
    assert.equal(qrl.klinePattern, 'pump');

    const history = await request('/api/markets/QRL%2FUSDT/history?points=120');
    initialCandles = history.payload.data.candles;
    assert.equal(initialCandles.length, 48);
    assert.ok(['open', 'high', 'low', 'close', 'volume'].every((key) => Number.isFinite(Number(initialCandles[0][key]))));
    assert.ok(initialCandles.at(-1).close > initialCandles[0].open);

    const icon = await fetch(base + qrl.iconUrl);
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get('content-type'), /^image\/svg\+xml/);
    assert.match(await icon.text(), /^<svg/);

    const invalid = await request('/api/admin/coins', {
      method: 'POST', cookie: adminCookie,
      body: {
        symbol: 'BAD/USDT', name: 'Bad', tone: '#112233', price: '1',
        klineMinutes: '2', klineCount: '24', klinePattern: 'range', klineVolatilityBps: '100',
      },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.payload.error.code, 'INVALID_COIN_FIELD');
  });

  await t.test('editing an uploaded icon and pattern updates the API output', async () => {
    const updated = await request('/api/admin/coins/QRL', {
      method: 'PATCH', cookie: adminCookie,
      body: {
        iconSource: 'upload', iconData: pngData,
        klineMinutes: '1', klineCount: '24', klinePattern: 'dump', klineVolatilityBps: '100',
      },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.payload.data.iconSource, 'upload');
    assert.equal(updated.payload.data.klinePattern, 'dump');
    assert.equal(updated.payload.data.klineMinutes, 1);
    assert.equal(updated.payload.data.klineCount, 24);

    const icon = await fetch(base + updated.payload.data.iconUrl);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get('content-type'), 'image/png');
    assert.ok((await icon.arrayBuffer()).byteLength > 100);

    const history = await request('/api/markets/QRL%2FUSDT/history?points=120');
    assert.equal(history.payload.data.candles.length, 24);
    assert.notDeepEqual(history.payload.data.candles, initialCandles);

    const missing = await request('/api/admin/coins/QRL', {
      method: 'PATCH', cookie: adminCookie, body: { iconSource: 'upload', iconData: 'data:image/png;base64,AAAA' },
    });
    assert.equal(missing.status, 400);
    assert.equal(missing.payload.error.code, 'INVALID_COIN_ICON');
  });

  await t.test('built-in live volume and K-line settings cannot be changed through the admin API', async () => {
    const before = await request('/api/admin/coins', { cookie: adminCookie });
    const btcBefore = before.payload.data.items.find((row) => row.baseAsset === 'BTC');
    const blocked = await request('/api/admin/coins/BTC', {
      method: 'PATCH', cookie: adminCookie,
      body: { volume24: '1', change24hPct: '999', klinePattern: 'pump', klineMinutes: '5' },
    });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.payload.error.code, 'LIVE_MARKET_LOCKED');
    const after = await request('/api/admin/coins', { cookie: adminCookie });
    const btcAfter = after.payload.data.items.find((row) => row.baseAsset === 'BTC');
    assert.equal(btcAfter.volume24, btcBefore.volume24);
    assert.equal(btcAfter.change24hPct, btcBefore.change24hPct);
    assert.equal(btcAfter.klinePattern, btcBefore.klinePattern);
    assert.equal(btcAfter.klineMinutes, btcBefore.klineMinutes);
    assert.equal(btcAfter.marketLocked, true);
  });
});
