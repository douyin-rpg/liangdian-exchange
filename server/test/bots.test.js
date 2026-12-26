import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase, getBalance, changeBalance } from '../src/db.js';
import { initCoinCatalog } from '../src/coins.js';
import { initAccount } from '../src/account.js';
import {
  botDetail, botsOverview, createBot, initBots, listBotStrategies, settleBots, stopBot,
} from '../src/bots.js';
import { registerAccount } from '../src/services.js';
import { fromUnits } from '../src/money.js';

const UNIT = 100_000_000;

function setup() {
  const db = openDatabase(':memory:');
  initCoinCatalog(db);
  initAccount(db);
  initBots(db);
  const user = registerAccount(db, { username: 'bot_owner', password: 'BotsTest123!' });
  changeBalance(db, user.id, 'USDT', 10_000 * UNIT, 0);
  const price = db.prepare("SELECT price FROM markets WHERE symbol = 'BTC/USDT'").get().price;
  return { db, user, price };
}

test('bot catalog and creation reserve USDT while preserving total equity', () => {
  const { db, user, price } = setup();
  const ids = listBotStrategies().map((item) => item.id);
  assert.ok(ids.includes('spot_grid'));
  assert.ok(ids.includes('futures_grid'));
  assert.ok(ids.includes('futures_martingale'));
  assert.ok(ids.includes('trend_following'));
  assert.ok(ids.includes('cash_carry'));

  const before = getBalance(db, user.id, 'USDT');
  const lower = ((price * 0.9) / UNIT).toFixed(2);
  const upper = ((price * 1.1) / UNIT).toFixed(2);
  const bot = createBot(db, user.id, {
    strategy: 'spot_grid', symbol: 'BTC/USDT', amount: '1000',
    lowerPrice: lower, upperPrice: upper, gridCount: 10,
  });
  assert.equal(bot.status, 'running');
  assert.equal(bot.principal, 1000);
  assert.equal(bot.value, 1000);
  const after = getBalance(db, user.id, 'USDT');
  assert.equal(after.available, before.available - 1000 * UNIT);
  assert.equal(after.locked, 1000 * UNIT);
  assert.equal(after.available + after.locked, before.available);
  assert.equal(botsOverview(db, user.id).summary.running, 1);
  assert.ok(db.prepare("SELECT 1 AS found FROM ledger_entries WHERE kind = 'bot_allocate'").get());

  assert.throws(
    () => createBot(db, user.id, { strategy: 'spot_grid', symbol: 'BTC/USDT', amount: '999999999' }),
    /余额不足|金|区间|amount|AMOUNT/i,
  );
  db.close();
});

test('spot grid buys lower levels and sells them back higher with a round trip profit', () => {
  const { db, user, price } = setup();
  const bot = createBot(db, user.id, {
    strategy: 'spot_grid', symbol: 'BTC/USDT', amount: '1000',
    lowerPrice: ((price * 0.9) / UNIT).toFixed(2),
    upperPrice: ((price * 1.1) / UNIT).toFixed(2), gridCount: 10,
  });
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 0.955 }]);
  const afterDrop = botDetail(db, user.id, bot.id);
  assert.ok(afterDrop.trades.filter((row) => row.side === 'buy').length >= 3);
  assert.ok(afterDrop.bot.value < 1000);
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) }]);
  const afterRoundTrip = botDetail(db, user.id, bot.id);
  assert.ok(afterRoundTrip.trades.some((row) => row.side === 'sell' && row.pnl > 0));
  assert.ok(afterRoundTrip.bot.value > 1000);
  assert.ok(afterRoundTrip.bot.pnl > 0);
  db.close();
});

test('martingale adds exposure at the drawdown step and takes profit on the rebound', () => {
  const { db, user, price } = setup();
  const bot = createBot(db, user.id, {
    strategy: 'futures_martingale', symbol: 'BTC/USDT', amount: '1000', leverage: 3,
    addStepPct: 2, takeProfitPct: 3, maxAdds: 2, direction: 'long',
  });
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 0.98 }]);
  let detail = botDetail(db, user.id, bot.id);
  assert.equal(detail.bot.state.adds, 1);
  assert.ok(detail.trades.some((row) => row.reason.includes('加仓')));
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 1.02 }]);
  detail = botDetail(db, user.id, bot.id);
  assert.equal(detail.bot.state.adds, 0);
  assert.ok(detail.bot.pnl > 0);
  assert.ok(detail.bot.value > 1000);
  assert.ok(detail.trades.some((row) => row.reason.includes('止盈')));
  db.close();
});

test('trend following opens on a breakout, exits on take profit and can be stopped for a refund', () => {
  const { db, user, price } = setup();
  const bot = createBot(db, user.id, {
    strategy: 'trend_following', symbol: 'BTC/USDT', amount: '1000', leverage: 2,
    direction: 'long', breakoutPct: 1, takeProfitPct: 5, stopLossPct: 2, trailingStopPct: 10,
  });
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 1.02 }]);
  let detail = botDetail(db, user.id, bot.id);
  assert.equal(detail.bot.state.side, 'long');
  assert.ok(detail.bot.state.qty > 0);
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 1.08 }]);
  detail = botDetail(db, user.id, bot.id);
  assert.equal(detail.bot.state.side, null);
  assert.ok(detail.bot.value > 1000);
  assert.ok(detail.trades.some((row) => row.reason.includes('止盈')));

  const beforeStop = getBalance(db, user.id, 'USDT');
  const stopped = stopBot(db, user.id, bot.id);
  assert.equal(stopped.status, 'stopped');
  const afterStop = getBalance(db, user.id, 'USDT');
  assert.equal(afterStop.locked, beforeStop.locked - Math.round(stopped.value * UNIT));
  assert.ok(Math.abs(afterStop.available - beforeStop.available - stopped.value * UNIT) < 2);
  assert.throws(() => stopBot(db, user.id, bot.id), /已.*停止|BOT_NOT_RUNNING/i);
  db.close();
});

test('cash-carry accrues with elapsed time and another user cannot access the bot', () => {
  const { db, user } = setup();
  const bot = createBot(db, user.id, {
    strategy: 'cash_carry', symbol: 'BTC/USDT', amount: '1000', aprPct: 8,
  });
  const row = db.prepare('SELECT state FROM trading_bots WHERE id = ?').get(bot.id);
  const state = JSON.parse(row.state);
  state.lastAt = Date.now() - 365 * 86_400_000;
  db.prepare('UPDATE trading_bots SET state = ? WHERE id = ?').run(JSON.stringify(state), bot.id);
  settleBots(db, [{ symbol: 'BTC/USDT', price: 50000 }]);
  const detail = botDetail(db, user.id, bot.id);
  assert.ok(detail.bot.pnl >= 79.9);
  const other = registerAccount(db, { username: 'bot_other', password: 'BotsTest123!' });
  assert.throws(() => botDetail(db, other.id, bot.id), /不存在/);
  assert.throws(() => stopBot(db, other.id, bot.id), /不存在/);
  db.close();
});

test('leveraged futures grid gains on a round trip and liquidates on a crash', () => {
  const { db, user, price } = setup();
  const bot = createBot(db, user.id, {
    strategy: 'futures_grid', symbol: 'BTC/USDT', amount: '1000', leverage: 5,
    lowerPrice: ((price * 0.9) / UNIT).toFixed(2),
    upperPrice: ((price * 1.1) / UNIT).toFixed(2), gridCount: 10,
  });
  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 0.955 }]);
  const afterDrop = botDetail(db, user.id, bot.id);
  assert.ok(afterDrop.trades.some((row) => row.side === 'buy'));
  assert.ok(afterDrop.bot.value < 1000);

  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) }]);
  const afterRoundTrip = botDetail(db, user.id, bot.id);
  assert.ok(afterRoundTrip.trades.some((row) => row.side === 'sell' && row.pnl > 0));
  assert.ok(afterRoundTrip.bot.value > afterDrop.bot.value);

  settleBots(db, [{ symbol: 'BTC/USDT', price: fromUnits(price) * 0.12 }]);
  const afterCrash = botDetail(db, user.id, bot.id);
  assert.equal(afterCrash.bot.status, 'stopped');
  assert.equal(afterCrash.bot.value, 0);
  assert.equal(getBalance(db, user.id, 'USDT').locked, 0);
  db.close();
});
