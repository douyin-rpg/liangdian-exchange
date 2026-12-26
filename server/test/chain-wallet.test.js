import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

const ADMIN_PASSWORD = 'ChainAdmin9!';
const PASSWORD = 'ChainPass9!';
const ONE_USDT = 100_000_000n;

function makeFakeGateway() {
  const state = {
    heads: { TRC20: 1000, ERC20: 1000 },
    deposits: [],
    transfers: [],
    broadcasts: [],
    statuses: new Map(),
    prepareError: null,
    broadcastError: null,
  };
  const gateway = {
    kind: 'fake-onchain',
    mnemonicFingerprint: 'test-fingerprint',
    addressFor(network, index) {
      if (network === 'ERC20') return `0x${(Number(index) + 1).toString(16).padStart(40, '0')}`;
      if (network === 'TRC20') return `T${String(Number(index) + 1).replace(/0/g, '1').padStart(33, '1').slice(-33)}`;
      throw new Error(`unsupported network ${network}`);
    },
    async head(network) { return state.heads[network]; },
    async scanDeposits({ network, addresses, fromBlock, toBlock, knownKeys }) {
      const allowed = new Set(addresses);
      return state.deposits
        .filter((log) => log.network === network && allowed.has(log.to)
          && log.blockNumber >= fromBlock && log.blockNumber <= toBlock
          && !knownKeys.has(log.chainKey))
        .map(({ network: _network, ...log }) => log);
    },
    async txStatus(network, txHash) {
      return state.statuses.get(txHash) || { state: 'pending', confirmations: 0, blockNumber: null };
    },
    async prepareTransfer({ network, to, amountRaw6, orderId }) {
      if (state.prepareError) throw new Error(state.prepareError);
      const n = state.transfers.length + 1;
      const txHash = `${network === 'ERC20' ? '0x' : ''}${String(n).padStart(64, 'a')}`;
      state.transfers.push({ network, to, amountRaw6: String(amountRaw6), orderId, txHash });
      return { txHash, rawTx: `signed:${txHash}` };
    },
    async broadcastPrepared(network, rawTx) {
      const txHash = String(rawTx).replace(/^signed:/, '');
      state.broadcasts.push(txHash);
      if (state.broadcastError) throw new Error(state.broadcastError);
      if (!state.statuses.has(txHash)) {
        state.statuses.set(txHash, { state: 'pending', confirmations: 0, blockNumber: null });
      }
      return { txHash };
    },
    close() {},
  };
  return { gateway, state };
}

test('on-chain USDT wallet — unique deposit addresses, automatic credits and confirmed payouts', async (t) => {
  const { gateway, state } = makeFakeGateway();
  const app = createApp({
    dbPath: ':memory:',
    tickMs: 0,
    liveData: false,
    adminInitialPassword: ADMIN_PASSWORD,
    walletMode: 'onchain',
    walletGateway: gateway,
    walletConfirmPollMs: 0,
    walletStartLookback: 100,
    walletMaxBlockRange: 100,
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
    const rawCookie = res.headers.get('set-cookie') || '';
    return {
      status: res.status,
      payload,
      cookie: rawCookie ? rawCookie.split(';')[0] : (cookie || ''),
    };
  }

  async function register(username, referralCode) {
    return request('/api/auth/register', {
      method: 'POST',
      body: { username, displayName: username, password: PASSWORD, referralCode },
    });
  }

  const root = await register('chain_root');
  assert.equal(root.status, 201);
  const rootCookie = root.cookie;
  const rootId = root.payload.data.user.id;
  const rootCode = root.payload.data.user.referralCode;
  const child = await register('chain_child', rootCode);
  assert.equal(child.status, 201);
  const childCookie = child.cookie;
  const childId = child.payload.data.user.id;

  const rootWallet = (await request('/api/wallet/overview', { cookie: rootCookie })).payload.data;
  const wallet = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
  const rootTrc = rootWallet.networks.find((item) => item.network === 'TRC20').depositAddress;
  const rootEth = rootWallet.networks.find((item) => item.network === 'ERC20').depositAddress;
  const childTrc = wallet.networks.find((item) => item.network === 'TRC20').depositAddress;
  const childEth = wallet.networks.find((item) => item.network === 'ERC20').depositAddress;

  await t.test('new accounts use unique personal on-chain addresses, not shared deposit addresses', async () => {
    const health = await request('/api/health');
    assert.equal(health.payload.data.walletMode, 'onchain');
    assert.equal(wallet.walletMode, 'onchain');
    assert.equal(wallet.sandboxNotice, null);
    assert.equal(wallet.balance.available, 0);
    assert.equal(wallet.gateway.mode, 'onchain');
    assert.equal(wallet.gateway.enabled, true);
    assert.notEqual(rootTrc, childTrc);
    assert.notEqual(rootEth, childEth);
    assert.notEqual(rootTrc, rootEth);
    const again = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    assert.equal(again.networks.find((item) => item.network === 'TRC20').depositAddress, childTrc);
    assert.equal(again.networks.find((item) => item.network === 'ERC20').depositAddress, childEth);
  });

  await t.test('manual fake deposits are closed in on-chain mode', async () => {
    const manual = await request('/api/funding/deposits', {
      method: 'POST', cookie: childCookie,
      body: { network: 'TRC20', amount: 100, txHash: 'a'.repeat(64) },
    });
    assert.equal(manual.status, 409);
    assert.equal(manual.payload.error.code, 'DEPOSIT_BY_CHAIN_TRANSFER');

    const preKyc = await request('/api/wallet/addresses', {
      method: 'POST', cookie: childCookie,
      body: { network: 'TRC20', address: gateway.addressFor('TRC20', 900), label: 'cold' },
    });
    assert.equal(preKyc.status, 403);
    assert.equal(preKyc.payload.error.code, 'KYC_REQUIRED');
  });

  const trcHash = 'b'.repeat(64);
  const ethHash = `0x${'c'.repeat(64)}`;
  state.deposits.push({
    network: 'TRC20', chainKey: `TRC20:${trcHash}:0`, txHash: trcHash, logIndex: 0, blockNumber: 950,
    from: `T${'2'.repeat(33)}`, to: childTrc, units: 1000n * ONE_USDT,
  });
  state.deposits.push({
    network: 'ERC20', chainKey: `ERC20:${ethHash}:0`, txHash: ethHash, logIndex: 0, blockNumber: 950,
    from: `0x${'d'.repeat(40)}`, to: childEth, units: 50n * ONE_USDT,
  });
  await t.test('confirmed scans credit the right owner exactly once and pay three-level rebate rules', async () => {
    await app.walletService.tick();
    let childWallet = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    let updatedRootWallet = (await request('/api/wallet/overview', { cookie: rootCookie })).payload.data;
    assert.equal(childWallet.balance.available, 1050);
    assert.equal(childWallet.deposits.length, 2);
    assert.equal(childWallet.deposits.every((item) => item.status === 'approved' && item.source === 'chain'), true);
    assert.equal(childWallet.deposits.every((item) => item.confirmations > 0), true);
    assert.equal(childWallet.deposits.some((item) => item.chainTxHash === trcHash), true);
    // Direct-sponsor rebate: 1% of the child's 1,000 + 50 deposits.
    assert.equal(updatedRootWallet.balance.available, 10.5);
    assert.equal(childWallet.gateway.networks.TRC20.online, true);
    assert.equal(childWallet.gateway.networks.TRC20.height, 1000);
    assert.equal(childWallet.gateway.networks.ERC20.height, 1000);

    // Force a rewind to prove the unique chain key prevents double credit.
    app.db.prepare("UPDATE wallet_chain_state SET last_block = 900 WHERE network = 'TRC20'").run();
    await app.walletService.tick();
    childWallet = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    updatedRootWallet = (await request('/api/wallet/overview', { cookie: rootCookie })).payload.data;
    assert.equal(childWallet.balance.available, 1050);
    assert.equal(updatedRootWallet.balance.available, 10.5);
  });

  let childAddress;
  await t.test('KYC blocks address binding and withdrawals until approved', async () => {
    const noKyc = await request('/api/wallet/addresses', {
      method: 'POST', cookie: childCookie,
      body: { network: 'TRC20', address: gateway.addressFor('TRC20', 900), label: 'cold' },
    });
    assert.equal(noKyc.status, 403);
    assert.equal(noKyc.payload.error.code, 'KYC_REQUIRED');

    app.db.prepare('UPDATE users SET kyc_level = 1 WHERE id = ?').run(childId);
    const addressResponse = await request('/api/wallet/addresses', {
      method: 'POST', cookie: childCookie,
      body: { network: 'TRC20', address: gateway.addressFor('TRC20', 900), label: 'cold' },
    });
    assert.equal(addressResponse.status, 201);
    childAddress = addressResponse.payload.data;
    assert.equal(childAddress.network, 'TRC20');

    const card = await request('/api/wallet/bank-cards', {
      method: 'POST', cookie: childCookie,
      body: { cardNumber: '4242424242424242', cardholder: 'CHAIN CHILD', expiryMonth: 12, expiryYear: 2030, country: 'US' },
    });
    assert.equal(card.status, 201);
    const bank = await request('/api/wallet/withdrawals', {
      method: 'POST', cookie: childCookie,
      body: { method: 'bank', bankCardId: card.payload.data.id, amount: 50 },
    });
    assert.equal(bank.status, 400);
    assert.equal(bank.payload.error.code, 'PAYOUT_METHOD_UNAVAILABLE');
  });

  let firstWithdrawal;
  let adminCookie;
  await t.test('an approved withdrawal is signed, broadcast, confirmed by chain status and only then settled', async () => {
    const login = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(login.status, 200);
    adminCookie = login.cookie;

    const submitted = await request('/api/wallet/withdrawals', {
      method: 'POST', cookie: childCookie,
      body: { method: 'wallet', addressId: childAddress.id, amount: 100 },
    });
    assert.equal(submitted.status, 201);
    firstWithdrawal = submitted.payload.data;
    assert.equal(firstWithdrawal.status, 'pending');
    assert.equal(firstWithdrawal.fee, 2);
    assert.equal(firstWithdrawal.netAmount, 98);
    let overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    assert.equal(overview.balance.available, 950);
    assert.equal(overview.balance.locked, 100);

    const paid = await request(`/api/admin/finance/withdrawals/${firstWithdrawal.id}/pay`, {
      method: 'POST', cookie: adminCookie, body: { reason: '链上出款测试' },
    });
    assert.equal(paid.status, 200);
    assert.equal(paid.payload.data.status, 'reviewed');
    assert.equal(paid.payload.data.chainStatus, 'pending_confirmation');
    assert.ok(paid.payload.data.txHash);
    assert.equal(state.transfers.length, 1);
    assert.equal(state.transfers[0].amountRaw6, '98000000');
    assert.equal(state.transfers[0].network, 'TRC20');
    assert.equal(paid.payload.data.netAmount, 98);

    const repeat = await request(`/api/admin/finance/withdrawals/${firstWithdrawal.id}/pay`, {
      method: 'POST', cookie: adminCookie, body: { reason: '重复点击' },
    });
    assert.equal(repeat.status, 200);
    assert.equal(state.transfers.length, 1, 'a second click must not sign another transfer');

    overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    assert.equal(overview.balance.available, 950);
    assert.equal(overview.balance.locked, 100, 'funds stay locked until on-chain confirmation');
    assert.equal(overview.withdrawals[0].status, 'reviewed');

    const txHash = paid.payload.data.txHash;
    state.statuses.set(txHash, { state: 'pending', confirmations: 5, blockNumber: 980 });
    await app.walletService.tick();
    overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    assert.equal(overview.withdrawals[0].status, 'reviewed');
    assert.equal(overview.withdrawals[0].confirmations, 5);
    assert.equal(overview.balance.locked, 100);

    state.statuses.set(txHash, { state: 'confirmed', confirmations: 19, blockNumber: 980 });
    await app.walletService.tick();
    overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    assert.equal(overview.withdrawals[0].status, 'paid');
    assert.equal(overview.withdrawals[0].chainStatus, 'confirmed');
    assert.equal(overview.withdrawals[0].confirmations, 19);
    assert.equal(overview.balance.available, 950);
    assert.equal(overview.balance.locked, 0);
    await app.walletService.tick();
    assert.equal((await request('/api/wallet/overview', { cookie: childCookie })).payload.data.balance.available, 950);
  });

  await t.test('a failed on-chain execution refunds locked funds and records the reason', async () => {
    const submitted = await request('/api/wallet/withdrawals', {
      method: 'POST', cookie: childCookie,
      body: { method: 'wallet', addressId: childAddress.id, amount: 50 },
    });
    assert.equal(submitted.status, 201);
    const order = submitted.payload.data;
    const paid = await request(`/api/admin/finance/withdrawals/${order.id}/pay`, {
      method: 'POST', cookie: adminCookie, body: { reason: '失败退款测试' },
    });
    assert.equal(paid.status, 200);
    state.statuses.set(paid.payload.data.txHash, {
      state: 'failed', confirmations: 1, blockNumber: 981, error: 'execution reverted',
    });
    await app.walletService.tick();
    const overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    const failed = overview.withdrawals.find((item) => item.id === order.id);
    assert.equal(failed.status, 'rejected');
    assert.equal(failed.chainStatus, 'failed');
    assert.match(failed.lastError, /reverted/);
    assert.equal(overview.balance.available, 950);
    assert.equal(overview.balance.locked, 0);
    const ledger = (await request('/api/ledger?limit=20', { cookie: childCookie })).payload.data;
    assert.ok(ledger.some((entry) => entry.kind === 'withdrawal_refund' && entry.amount === 50));
  });

  await t.test('a rejected broadcast can be retried without re-signing and then settles', async () => {
    const submitted = await request('/api/wallet/withdrawals', {
      method: 'POST', cookie: childCookie,
      body: { method: 'wallet', addressId: childAddress.id, amount: 20 },
    });
    assert.equal(submitted.status, 201);
    const order = submitted.payload.data;
    const transferCount = state.transfers.length;
    state.broadcastError = 'temporary RPC failure';
    const failed = await request(`/api/admin/finance/withdrawals/${order.id}/pay`, {
      method: 'POST', cookie: adminCookie, body: { reason: '广播失败重试测试' },
    });
    assert.equal(failed.status, 502);
    assert.equal(failed.payload.error.code, 'CHAIN_BROADCAST_FAILED');
    let overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    let row = overview.withdrawals.find((item) => item.id === order.id);
    assert.equal(row.status, 'reviewed');
    assert.equal(row.chainStatus, 'broadcast_failed');
    assert.equal(overview.balance.available, 930);
    assert.equal(overview.balance.locked, 20);
    const savedHash = row.txHash;
    assert.equal(state.transfers.length, transferCount + 1, 'signing happened once before the broadcast attempt');

    state.broadcastError = null;
    const retried = await request(`/api/admin/finance/withdrawals/${order.id}/pay`, {
      method: 'POST', cookie: adminCookie, body: { reason: '重试广播' },
    });
    assert.equal(retried.status, 200);
    assert.equal(retried.payload.data.chainStatus, 'pending_confirmation');
    assert.equal(retried.payload.data.txHash, savedHash);
    assert.equal(state.transfers.length, transferCount + 1, 'retry reuses the signed raw transaction');

    state.statuses.set(savedHash, { state: 'confirmed', confirmations: 19, blockNumber: 983 });
    await app.walletService.tick();
    overview = (await request('/api/wallet/overview', { cookie: childCookie })).payload.data;
    row = overview.withdrawals.find((item) => item.id === order.id);
    assert.equal(row.status, 'paid');
    assert.equal(row.chainStatus, 'confirmed');
    assert.equal(overview.balance.available, 930);
    assert.equal(overview.balance.locked, 0);
  });

  await t.test('admin address changes are audited and tampered rows stop wallet access', async () => {
    const replacement = gateway.addressFor('TRC20', 90);
    const missingReason = await request(`/api/admin/users/${rootId}/deposit-addresses/TRC20`, {
      method: 'PATCH', cookie: adminCookie, body: { address: replacement },
    });
    assert.equal(missingReason.status, 400);

    const changed = await request(`/api/admin/users/${rootId}/deposit-addresses/TRC20`, {
      method: 'PATCH', cookie: adminCookie,
      body: { address: replacement, reason: '管理员核实后的充值地址变更' },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.payload.data.address, replacement);
    assert.equal(changed.payload.data.addressSource, 'admin');

    let walletOverview = (await request('/api/wallet/overview', { cookie: rootCookie })).payload.data;
    assert.equal(walletOverview.networks.find((item) => item.network === 'TRC20').depositAddress, replacement);

    const restored = await request(`/api/admin/users/${rootId}/deposit-addresses/TRC20`, {
      method: 'PATCH', cookie: adminCookie,
      body: { address: '', reason: '恢复系统派生的充值地址' },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.payload.data.addressSource, 'derived');
    assert.equal(restored.payload.data.address, rootTrc);
    walletOverview = (await request('/api/wallet/overview', { cookie: rootCookie })).payload.data;
    assert.equal(walletOverview.networks.find((item) => item.network === 'TRC20').depositAddress, rootTrc);

    app.db.prepare(
      'UPDATE wallet_deposit_addresses SET address = ? WHERE user_id = ? AND network = ?',
    ).run(gateway.addressFor('TRC20', 91), rootId, 'TRC20');
    const tampered = await request('/api/wallet/overview', { cookie: rootCookie });
    assert.equal(tampered.status, 409);
    assert.equal(tampered.payload.error.code, 'DEPOSIT_ADDRESS_TAMPERED');
    const adminView = await request(`/api/admin/users/${rootId}`, { cookie: adminCookie });
    const checked = adminView.payload.data.depositAddresses.find((item) => item.network === 'TRC20');
    assert.equal(checked.status, 'tampered');
  });
});
