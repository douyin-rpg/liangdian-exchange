import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { creditReferralBonuses } from '../src/account.js';

const ADMIN_PASSWORD = 'RootAdmin9!';
const PASSWORD = 'AccountPass9!';
const ID_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2fQAAAABJRU5ErkJggg==';

test('Lumen accounts — zero-balance signup, KYC, team rebates, bank cards and configurable fees', async (t) => {
  const app = createApp({
    dbPath: ':memory:',
    tickMs: 0,
    liveData: false,
    walletMode: 'ledger',
    adminInitialPassword: ADMIN_PASSWORD,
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
    const setCookieRaw = res.headers.get('set-cookie') || '';
    return {
      status: res.status,
      payload,
      cookie: setCookieRaw ? setCookieRaw.split(';')[0] : (cookie || ''),
    };
  }

  async function register(username, displayName, referralCode) {
    return request('/api/auth/register', {
      method: 'POST',
      body: { username, displayName, password: PASSWORD, referralCode },
    });
  }

  const alice = await register('acct_alice', 'Alice Root');
  assert.equal(alice.status, 201);
  assert.equal(alice.payload.data.user.kycLevel, 0);
  assert.match(alice.payload.data.user.referralCode, /^[A-Z0-9]{8}$/);
  const aliceCookie = alice.cookie;
  const aliceCode = alice.payload.data.user.referralCode;

  const bob = await register('acct_bob', 'Bob Direct', aliceCode);
  assert.equal(bob.status, 201);
  const bobCookie = bob.cookie;
  const bobCode = bob.payload.data.user.referralCode;
  const carol = await register('acct_carol', 'Carol Second', bobCode);
  assert.equal(carol.status, 201);
  const carolCookie = carol.cookie;
  const carolCode = carol.payload.data.user.referralCode;
  const dave = await register('acct_dave', 'Dave Third', carolCode);
  assert.equal(dave.status, 201);
  assert.equal(dave.payload.data.user.referralCode.length, 8);
  const daveCookie = dave.cookie;

  await t.test('fresh signup starts empty and the legacy demo entry point is gone', async () => {
    const wallet = await request('/api/wallet/overview', { cookie: aliceCookie });
    assert.equal(wallet.status, 200);
    assert.equal(wallet.payload.data.balance.available, 0);
    assert.equal(wallet.payload.data.balance.locked, 0);
    assert.deepEqual(wallet.payload.data.bankCards, []);
    assert.equal(wallet.payload.data.kyc.level, 0);
    assert.equal(wallet.payload.data.rules.withdrawalFeePercent, 2);
    assert.deepEqual(wallet.payload.data.settings.referralPercent, {
      level1: 1, level2: 0.1, level3: 0.01,
    });
    const ledger = await request('/api/ledger', { cookie: aliceCookie });
    assert.equal(ledger.status, 200);
    assert.deepEqual(ledger.payload.data, []);
    const demo = await request('/api/auth/demo', { method: 'POST' });
    assert.equal(demo.status, 404);
    const health = await request('/api/health');
    assert.equal(health.payload.data.mode, 'local');
    assert.equal(health.payload.data.demoOnly, false);
    const badRef = await register('acct_badref', 'Bad Ref', 'NOPE0000');
    assert.equal(badRef.status, 400);
    assert.equal(badRef.payload.error.code, 'INVALID_REFERRAL_CODE');
  });

  const rootLogin = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(rootLogin.status, 200);
  const rootCookie = rootLogin.cookie;
  const operator = await request('/api/admin/admins', {
    method: 'POST', cookie: rootCookie,
    body: { username: 'acct_ops', displayName: '认证运营', role: 'operator', password: 'OperatorPass9!' },
  });
  assert.equal(operator.status, 201);
  const operatorLogin = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'acct_ops', password: 'OperatorPass9!' },
  });
  const operatorCookie = operatorLogin.cookie;
  const auditor = await request('/api/admin/admins', {
    method: 'POST', cookie: rootCookie,
    body: { username: 'acct_audit', displayName: '认证审计', role: 'auditor', password: 'AuditorPass9!' },
  });
  assert.equal(auditor.status, 201);
  const auditorLogin = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'acct_audit', password: 'AuditorPass9!' },
  });
  const auditorCookie = auditorLogin.cookie;

  await t.test('only super admin can change fees and three-level rebate rates', async () => {
    assert.ok(operatorLogin.payload.data.permissions.includes('kyc:review'));
    assert.ok(!operatorLogin.payload.data.permissions.includes('settings:write'));
    assert.ok(auditorLogin.payload.data.permissions.includes('kyc:read'));
    assert.ok(!auditorLogin.payload.data.permissions.includes('kyc:review'));
    const denied = await request('/api/admin/settings', {
      method: 'PUT', cookie: operatorCookie,
      body: { withdrawalFeePercent: 3, referralRates: { level1: 2, level2: 0.5, level3: 0.1 } },
    });
    assert.equal(denied.status, 403);
    const invalid = await request('/api/admin/settings', {
      method: 'PUT', cookie: rootCookie,
      body: { withdrawalFeePercent: 3, referralRates: { level1: 15, level2: 5, level3: 1 } },
    });
    assert.equal(invalid.status, 400);
    const updated = await request('/api/admin/settings', {
      method: 'PUT', cookie: rootCookie,
      body: { withdrawalFeePercent: 3, referralRates: { level1: 2, level2: 0.5, level3: 0.1 } },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.payload.data.withdrawalFeeBps, 300);
    assert.deepEqual(updated.payload.data.referralBps, { level1: 200, level2: 50, level3: 10 });
    const publicRules = await request('/api/public/settings');
    assert.equal(publicRules.payload.data.withdrawalFeePercent, 3);
    assert.deepEqual(publicRules.payload.data.referralPercent, { level1: 2, level2: 0.5, level3: 0.1 });
    const readByAuditor = await request('/api/admin/settings', { cookie: auditorCookie });
    assert.equal(readByAuditor.status, 200);
  });

  const txHash = 'ab'.repeat(32);
  const deposit = await request('/api/funding/deposits', {
    method: 'POST', cookie: daveCookie,
    body: { network: 'TRC20', amount: '1000', txHash },
  });
  assert.equal(deposit.status, 201);
  const depositId = deposit.payload.data.id;
  const approvedDeposit = await request(`/api/admin/finance/deposits/${depositId}/review`, {
    method: 'POST', cookie: operatorCookie,
    body: { decision: 'approve', reason: '账户测试入账' },
  });
  assert.equal(approvedDeposit.status, 200);

  await t.test('approving a 1000 USDT deposit pays 2%, 0.5%, 0.1% to three upline levels', async () => {
    for (const [cookie, expected] of [[daveCookie, 1000], [carolCookie, 20], [bobCookie, 5], [aliceCookie, 1]]) {
      const wallet = await request('/api/wallet/overview', { cookie });
      assert.equal(wallet.payload.data.balance.available, expected);
    }
    const aliceLedger = await request('/api/ledger', { cookie: aliceCookie });
    assert.equal(aliceLedger.payload.data[0].kind, 'referral_rebate');
    assert.equal(aliceLedger.payload.data[0].amount, 1);
    const bobLedger = await request('/api/ledger', { cookie: bobCookie });
    assert.equal(bobLedger.payload.data[0].amount, 5);
    const carolLedger = await request('/api/ledger', { cookie: carolCookie });
    assert.equal(carolLedger.payload.data[0].amount, 20);
    // Calling the crediting primitive again must never double pay the same deposit.
    const before = await request('/api/wallet/overview', { cookie: aliceCookie });
    creditReferralBonuses(app.db, {
      userId: dave.payload.data.user.id,
      depositId,
      amount: 1000 * 100000000,
    });
    const after = await request('/api/wallet/overview', { cookie: aliceCookie });
    assert.equal(after.payload.data.balance.available, before.payload.data.balance.available);
    const team = await request('/api/team', { cookie: aliceCookie });
    assert.equal(team.status, 200);
    assert.equal(team.payload.data.summary.totalMembers, 3);
    assert.equal(team.payload.data.summary.totalDeposit, 1000);
    assert.deepEqual(team.payload.data.levels.map((level) => level.count), [1, 1, 1]);
    assert.equal(team.payload.data.rewards.totalReward, 1);
    const carolTeam = await request('/api/team', { cookie: carolCookie });
    assert.equal(carolTeam.payload.data.rewards.directReward, 20);
    assert.equal(carolTeam.payload.data.rewards.totalReward, 20);
  });

  await t.test('binding and withdrawal require KYC; KYC supports basic documents then live selfie review', async () => {
    const cardBeforeKyc = await request('/api/wallet/bank-cards', {
      method: 'POST', cookie: daveCookie,
      body: { cardNumber: '4242424242424242', cardholder: 'DAVE TEST', expiryMonth: 12, expiryYear: 2099 },
    });
    assert.equal(cardBeforeKyc.status, 403);
    assert.equal(cardBeforeKyc.payload.error.code, 'KYC_REQUIRED');
    const withdrawBeforeKyc = await request('/api/wallet/withdrawals', {
      method: 'POST', cookie: daveCookie,
      body: { method: 'bank', bankCardId: 1, amount: '50' },
    });
    assert.equal(withdrawBeforeKyc.status, 403);
    const basic = await request('/api/kyc', {
      method: 'POST', cookie: daveCookie,
      body: {
        level: 1, fullName: 'DAVE TEST', country: 'CN', documentType: 'id_card',
        documentNumber: '110101199001011234',
        documentFront: ID_IMAGE, documentBack: ID_IMAGE,
      },
    });
    assert.equal(basic.status, 201);
    assert.equal(basic.payload.data.latest.status, 'pending');
    assert.equal(basic.payload.data.level, 0);
    const kycId = basic.payload.data.latest.id;
    const list = await request('/api/admin/kyc?status=pending&search=acct_dave', { cookie: operatorCookie });
    assert.equal(list.status, 200);
    assert.equal(list.payload.data.total, 1);
    assert.equal(list.payload.data.items[0].id, kycId);
    const detail = await request(`/api/admin/kyc/${kycId}`, { cookie: auditorCookie });
    assert.equal(detail.status, 200);
    assert.ok(detail.payload.data.documentFront.startsWith('data:image/png'));
    const forbidden = await request(`/api/admin/kyc/${kycId}/review`, {
      method: 'POST', cookie: auditorCookie, body: { decision: 'approve' },
    });
    assert.equal(forbidden.status, 403);
    const approve = await request(`/api/admin/kyc/${kycId}/review`, {
      method: 'POST', cookie: operatorCookie, body: { decision: 'approve', reason: '基础证件清晰' },
    });
    assert.equal(approve.status, 200);
    assert.equal(approve.payload.data.status, 'approved');
    assert.equal((await request('/api/kyc', { cookie: daveCookie })).payload.data.level, 1);
    const advanced = await request('/api/kyc', {
      method: 'POST', cookie: daveCookie, body: { level: 2, selfie: ID_IMAGE },
    });
    assert.equal(advanced.status, 201, JSON.stringify(advanced.payload));
    const advancedId = advanced.payload.data.latest.id;
    const reviewAdvanced = await request(`/api/admin/kyc/${advancedId}/review`, {
      method: 'POST', cookie: operatorCookie, body: { decision: 'approve', reason: '高级认证审核通过' },
    });
    assert.equal(reviewAdvanced.status, 200);
    assert.equal((await request('/api/kyc', { cookie: daveCookie })).payload.data.level, 2);
    const audit = await request('/api/admin/audit-logs?action=kyc.approved', { cookie: rootCookie });
    assert.equal(audit.status, 200);
    assert.ok(audit.payload.data.items.length >= 2);
  });

  let cardId;
  let withdrawalId;
  await t.test('verified customers can bind cards and withdraw with a configured 3% fee', async () => {
    const badCard = await request('/api/wallet/bank-cards', {
      method: 'POST', cookie: daveCookie,
      body: { cardNumber: '4242424242424241', cardholder: 'DAVE TEST', expiryMonth: 12, expiryYear: 2099 },
    });
    assert.equal(badCard.status, 400);
    const card = await request('/api/wallet/bank-cards', {
      method: 'POST', cookie: daveCookie,
      body: {
        cardNumber: '4242 4242 4242 4242', cardholder: 'DAVE TEST',
        expiryMonth: 12, expiryYear: 2099, country: 'US',
      },
    });
    assert.equal(card.status, 201);
    assert.equal(card.payload.data.brand, 'Visa');
    assert.equal(card.payload.data.last4, '4242');
    assert.equal(card.payload.data.cardNumber, undefined);
    cardId = card.payload.data.id;
    const walletAddress = await request('/api/wallet/addresses', {
      method: 'POST', cookie: daveCookie,
      body: { network: 'TRC20', address: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', label: '自有钱包' },
    });
    assert.equal(walletAddress.status, 201);
    const withdrawal = await request('/api/wallet/withdrawals', {
      method: 'POST', cookie: daveCookie,
      body: { method: 'bank', bankCardId: cardId, amount: '100' },
    });
    assert.equal(withdrawal.status, 201);
    assert.equal(withdrawal.payload.data.method, 'bank');
    assert.equal(withdrawal.payload.data.network, 'BANK');
    assert.equal(withdrawal.payload.data.amount, 100);
    assert.equal(withdrawal.payload.data.fee, 3);
    assert.equal(withdrawal.payload.data.netAmount, 97);
    assert.match(withdrawal.payload.data.address, /4242/);
    withdrawalId = withdrawal.payload.data.id;
    const frozen = await request('/api/wallet/overview', { cookie: daveCookie });
    assert.equal(frozen.payload.data.balance.available, 900);
    assert.equal(frozen.payload.data.balance.locked, 100);
    const inUse = await request(`/api/wallet/bank-cards/${cardId}`, { method: 'DELETE', cookie: daveCookie });
    assert.equal(inUse.status, 409);
    const review = await request(`/api/admin/finance/withdrawals/${withdrawalId}/review`, {
      method: 'POST', cookie: operatorCookie, body: { decision: 'approve', reason: '身份和银行卡已核验' },
    });
    assert.equal(review.status, 200);
    const paid = await request(`/api/admin/finance/withdrawals/${withdrawalId}/pay`, {
      method: 'POST', cookie: rootCookie, body: { reason: '本地人工打款确认' },
    });
    assert.equal(paid.status, 200);
    assert.equal(paid.payload.data.status, 'paid');
    const after = await request('/api/wallet/overview', { cookie: daveCookie });
    assert.equal(after.payload.data.balance.available, 900);
    assert.equal(after.payload.data.balance.locked, 0);
    const removed = await request(`/api/wallet/bank-cards/${cardId}`, { method: 'DELETE', cookie: daveCookie });
    assert.equal(removed.status, 200);
    assert.equal((await request('/api/wallet/bank-cards', { cookie: daveCookie })).payload.data.length, 0);
  });

  await t.test('preferences, password change and settings audit trail persist', async () => {
    const prefs = await request('/api/account/preferences', {
      method: 'PATCH', cookie: aliceCookie, body: { displayName: 'Alice Updated', defaultCurrency: 'JPY' },
    });
    assert.equal(prefs.status, 200);
    assert.equal(prefs.payload.data.user.defaultCurrency, 'JPY');
    const badPrefs = await request('/api/account/preferences', {
      method: 'PATCH', cookie: aliceCookie, body: { defaultCurrency: 'XYZ' },
    });
    assert.equal(badPrefs.status, 400);
    const wrong = await request('/api/account/password', {
      method: 'POST', cookie: aliceCookie, body: { currentPassword: 'WrongPass1!', newPassword: 'NewAlicePass9!' },
    });
    assert.equal(wrong.status, 400);
    const changed = await request('/api/account/password', {
      method: 'POST', cookie: aliceCookie, body: { currentPassword: PASSWORD, newPassword: 'NewAlicePass9!' },
    });
    assert.equal(changed.status, 200);
    const oldLogin = await request('/api/auth/login', {
      method: 'POST', body: { username: 'acct_alice', password: PASSWORD },
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await request('/api/auth/login', {
      method: 'POST', body: { username: 'acct_alice', password: 'NewAlicePass9!' },
    });
    assert.equal(newLogin.status, 200);
    const audit = await request('/api/admin/audit-logs?action=settings.updated', { cookie: rootCookie });
    assert.equal(audit.status, 200);
    assert.ok(audit.payload.data.items.some((item) => item.action === 'settings.updated'));
    const finance = await request('/api/admin/finance/summary', { cookie: rootCookie });
    assert.equal(finance.status, 200);
    assert.equal(finance.payload.data.rules.withdrawalFeePercent, 3);
  });
});
