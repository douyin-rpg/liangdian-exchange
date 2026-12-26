import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { totpAt } from '../src/totp.js';

const ADMIN_PASSWORD = 'RootAdmin9!';

test('Lumen sandbox funding — deposits, address book, reviewed manual-payout withdrawals, reconciliation and TOTP', async (t) => {
  const app = createApp({
    dbPath: ':memory:',
    tickMs: 0,
    liveData: false,
    legacyFixtures: true,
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
      setCookieRaw,
      cookie: setCookieRaw ? setCookieRaw.split(';')[0] : (cookie || ''),
    };
  }

  const alice = await request('/api/auth/register', {
    method: 'POST',
    body: { username: 'funding_alice', displayName: '资金测试用户', password: 'AlicePass9!' },
  });
  assert.equal(alice.status, 201);
  const aliceCookie = alice.cookie;

  const rootLogin = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(rootLogin.status, 200);
  const rootCookie = rootLogin.cookie;
  assert.ok(rootLogin.payload.data.permissions.includes('finance:payout'));

  const createOperator = await request('/api/admin/admins', {
    method: 'POST', cookie: rootCookie,
    body: { username: 'funding_ops', displayName: '资金运营', role: 'operator', password: 'OperatorPass9!' },
  });
  assert.equal(createOperator.status, 201);
  const operatorLogin = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'funding_ops', password: 'OperatorPass9!' },
  });
  assert.equal(operatorLogin.status, 200);
  const operatorCookie = operatorLogin.cookie;
  assert.ok(operatorLogin.payload.data.permissions.includes('finance:review'));
  assert.ok(!operatorLogin.payload.data.permissions.includes('finance:payout'));

  const createAuditor = await request('/api/admin/admins', {
    method: 'POST', cookie: rootCookie,
    body: { username: 'funding_audit', displayName: '资金审计', role: 'auditor', password: 'AuditorPass9!' },
  });
  assert.equal(createAuditor.status, 201);
  const auditorLogin = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'funding_audit', password: 'AuditorPass9!' },
  });
  const auditorCookie = auditorLogin.cookie;
  assert.ok(auditorLogin.payload.data.permissions.includes('finance:read'));
  assert.ok(!auditorLogin.payload.data.permissions.includes('finance:review'));
  assert.ok(!auditorLogin.payload.data.permissions.includes('finance:payout'));

  let addressId;
  let depositId;
  let withdrawalId;
  let secondWithdrawalId;

  await t.test('funding overview exposes sandbox networks and limits without touching the balance', async () => {
    const overview = await request('/api/funding', { cookie: aliceCookie });
    assert.equal(overview.status, 200);
    assert.equal(overview.payload.data.networks.length, 2);
    assert.equal(overview.payload.data.rules.dualReviewThreshold, 1000);
    assert.equal(overview.payload.data.balance.available, 25000);
    assert.equal(overview.payload.data.balance.locked, 0);
    assert.match(overview.payload.data.sandboxNotice, /账本演示模式/);
    assert.equal((await request('/api/funding')).status, 401);
  });

  await t.test('address book validates network formats and requires ownership', async () => {
    const bad = await request('/api/funding/addresses', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'TRC20', address: 'not-an-address', label: '错误地址' },
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.payload.error.code, 'INVALID_ADDRESS');
    const created = await request('/api/funding/addresses', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'TRC20', address: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', label: '自有钱包' },
    });
    assert.equal(created.status, 201);
    addressId = created.payload.data.id;
    assert.equal(created.payload.data.network, 'TRC20');
    const duplicate = await request('/api/funding/addresses', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'TRC20', address: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE', label: '重复' },
    });
    assert.equal(duplicate.status, 409);
    const list = await request('/api/funding', { cookie: aliceCookie });
    assert.equal(list.payload.data.addresses.length, 1);
  });

  await t.test('deposit submission is pending, requires approval, and is idempotent', async () => {
    const tooSmall = await request('/api/funding/deposits', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'TRC20', amount: '5', txHash: '11'.repeat(32) },
    });
    assert.equal(tooSmall.status, 400);
    assert.equal(tooSmall.payload.error.code, 'AMOUNT_OUT_OF_RANGE');
    const submitted = await request('/api/funding/deposits', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'TRC20', amount: '100', txHash: 'ab'.repeat(32) },
    });
    assert.equal(submitted.status, 201);
    depositId = submitted.payload.data.id;
    assert.equal(submitted.payload.data.status, 'pending');
    assert.equal((await request('/api/funding', { cookie: aliceCookie })).payload.data.balance.available, 25000);

    const duplicate = await request('/api/funding/deposits', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'TRC20', amount: '100', txHash: 'AB'.repeat(32) },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.payload.error.code, 'DEPOSIT_TX_DUPLICATE');

    const auditorDenied = await request(`/api/admin/finance/deposits/${depositId}/review`, {
      method: 'POST', cookie: auditorCookie, body: { decision: 'approve', reason: '尝试越权审核' },
    });
    assert.equal(auditorDenied.status, 403);

    const noReason = await request(`/api/admin/finance/deposits/${depositId}/review`, {
      method: 'POST', cookie: rootCookie, body: { decision: 'reject' },
    });
    assert.equal(noReason.status, 400);
    const approved = await request(`/api/admin/finance/deposits/${depositId}/review`, {
      method: 'POST', cookie: rootCookie, body: { decision: 'approve', reason: '本地模拟交易哈希核验通过' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.payload.data.status, 'approved');
    assert.equal((await request('/api/funding', { cookie: aliceCookie })).payload.data.balance.available, 25100);
    const ledger = await request('/api/ledger', { cookie: aliceCookie });
    assert.equal(ledger.payload.data[0].kind, 'deposit');
    assert.equal(ledger.payload.data[0].amount, 100);
    const again = await request(`/api/admin/finance/deposits/${depositId}/review`, {
      method: 'POST', cookie: rootCookie, body: { decision: 'approve', reason: '重复审核应当阻止' },
    });
    assert.equal(again.status, 409);
    assert.equal((await request('/api/funding', { cookie: aliceCookie })).payload.data.balance.available, 25100);
  });

  await t.test('rejected deposits never credit a balance and still remain auditable', async () => {
    const other = await request('/api/funding/deposits', {
      method: 'POST', cookie: aliceCookie,
      body: { network: 'ERC20', amount: '50', txHash: `0x${'cd'.repeat(32)}` },
    });
    const rejected = await request(`/api/admin/finance/deposits/${other.payload.data.id}/review`, {
      method: 'POST', cookie: operatorCookie, body: { decision: 'reject', reason: '测试交易哈希无法核验' },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.payload.data.status, 'rejected');
    assert.equal((await request('/api/funding', { cookie: aliceCookie })).payload.data.balance.available, 25100);
  });

  await t.test('withdrawal freezes only available USDT, then an operator reviews and a super admin confirms manual payout', async () => {
    const submitted = await request('/api/funding/withdrawals', {
      method: 'POST', cookie: aliceCookie, body: { addressId, amount: '2000' },
    });
    assert.equal(submitted.status, 201);
    withdrawalId = submitted.payload.data.id;
    assert.equal(submitted.payload.data.status, 'pending');
    assert.equal(submitted.payload.data.fee, 1);
    assert.equal(submitted.payload.data.netAmount, 1999);
    const afterSubmit = await request('/api/funding', { cookie: aliceCookie });
    assert.equal(afterSubmit.payload.data.balance.available, 23100);
    assert.equal(afterSubmit.payload.data.balance.locked, 2000);

    const reviewed = await request(`/api/admin/finance/withdrawals/${withdrawalId}/review`, {
      method: 'POST', cookie: operatorCookie, body: { decision: 'approve', reason: '地址与限额初审通过' },
    });
    assert.equal(reviewed.status, 200);
    assert.equal(reviewed.payload.data.status, 'reviewed');
    assert.equal((await request('/api/funding', { cookie: aliceCookie })).payload.data.balance.locked, 2000);

    const operatorPay = await request(`/api/admin/finance/withdrawals/${withdrawalId}/pay`, {
      method: 'POST', cookie: operatorCookie, body: {},
    });
    assert.equal(operatorPay.status, 403);

    const duplicateReview = await request(`/api/admin/finance/withdrawals/${withdrawalId}/review`, {
      method: 'POST', cookie: rootCookie, body: { decision: 'approve', reason: '重复初审' },
    });
    assert.equal(duplicateReview.status, 409);

    // One admin with payout permission can review and confirm the manual payout in one step.
    const temp = await request('/api/funding/withdrawals', {
      method: 'POST', cookie: aliceCookie, body: { addressId, amount: '120' },
    });
    assert.equal(temp.status, 201);
    const directPaid = await request(`/api/admin/finance/withdrawals/${temp.payload.data.id}/pay`, {
      method: 'POST', cookie: rootCookie, body: { reason: '后台审核并确认人工打款' },
    });
    assert.equal(directPaid.status, 200);
    assert.equal(directPaid.payload.data.status, 'paid');
    assert.equal(directPaid.payload.data.reviewedBy, 'admin');
    assert.equal(directPaid.payload.data.paidBy, 'admin');
    const cancelled = await request(`/api/funding/withdrawals/${temp.payload.data.id}/cancel`, {
      method: 'POST', cookie: aliceCookie,
    });
    assert.equal(cancelled.status, 409);
    const beforeOriginalPay = await request('/api/funding', { cookie: aliceCookie });
    assert.equal(beforeOriginalPay.payload.data.balance.locked, 2000);

    const paid = await request(`/api/admin/finance/withdrawals/${withdrawalId}/pay`, {
      method: 'POST', cookie: rootCookie, body: { reason: '后台审核并确认人工打款' },
    });
    assert.equal(paid.status, 200);
    assert.equal(paid.payload.data.status, 'paid');
    assert.match(paid.payload.data.txHash, /^ledger:WDL-/);
    const afterPay = await request('/api/funding', { cookie: aliceCookie });
    assert.equal(afterPay.payload.data.balance.available, 22980);
    assert.equal(afterPay.payload.data.balance.locked, 0);
    const ledger = await request('/api/ledger', { cookie: aliceCookie });
    assert.equal(ledger.payload.data[0].kind, 'withdrawal');
    assert.equal(ledger.payload.data[0].amount, -2000);
    assert.equal(ledger.payload.data[1].amount, -120);
  });

  await t.test('user can cancel a pending withdrawal and a reviewer can reject another', async () => {
    const submitted = await request('/api/funding/withdrawals', {
      method: 'POST', cookie: aliceCookie, body: { addressId, amount: '20' },
    });
    assert.equal(submitted.status, 201);
    secondWithdrawalId = submitted.payload.data.id;
    const cancelled = await request(`/api/funding/withdrawals/${secondWithdrawalId}/cancel`, {
      method: 'POST', cookie: aliceCookie,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.payload.data.status, 'cancelled');

    const another = await request('/api/funding/withdrawals', {
      method: 'POST', cookie: aliceCookie, body: { addressId, amount: '30' },
    });
    const rejected = await request(`/api/admin/finance/withdrawals/${another.payload.data.id}/review`, {
      method: 'POST', cookie: operatorCookie, body: { decision: 'reject', reason: '模拟风控拒绝' },
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.payload.data.status, 'rejected');
    const overview = await request('/api/funding', { cookie: aliceCookie });
    assert.equal(overview.payload.data.balance.available, 22980);
    assert.equal(overview.payload.data.balance.locked, 0);

    const overdraw = await request('/api/funding/withdrawals', {
      method: 'POST', cookie: aliceCookie, body: { addressId, amount: '999999' },
    });
    assert.equal(overdraw.status, 400);
    assert.equal(overdraw.payload.error.code, 'AMOUNT_OUT_OF_RANGE');
  });

  await t.test('finance summary is reconciled and role-restricted', async () => {
    const auditorSummary = await request('/api/admin/finance/summary', { cookie: auditorCookie });
    assert.equal(auditorSummary.status, 200);
    assert.equal(auditorSummary.payload.data.reconciliation.ok, true);
    assert.equal(auditorSummary.payload.data.totals.availableUsdt, 47980);
    assert.equal(auditorSummary.payload.data.totals.lockedUsdt, 0);
    assert.equal(auditorSummary.payload.data.totals.approvedDepositVolume, 100);
    const auditorReview = await request(`/api/admin/finance/deposits/${depositId}/review`, {
      method: 'POST', cookie: auditorCookie, body: { decision: 'approve', reason: '审计员不能审批' },
    });
    assert.equal(auditorReview.status, 403);
    const list = await request('/api/admin/finance/withdrawals', { cookie: auditorCookie });
    assert.equal(list.status, 200);
    assert.ok(list.payload.data.items.some((item) => item.id === withdrawalId && item.status === 'paid'));
    const audit = await request('/api/admin/audit-logs?pageSize=50', { cookie: rootCookie });
    const actions = audit.payload.data.items.map((item) => item.action);
    assert.ok(actions.includes('deposit.approved'));
    assert.ok(actions.includes('withdrawal.reviewed'));
    assert.ok(actions.includes('withdrawal.paid'));
  });

  await t.test('admin TOTP enrollment, login challenge and disable flow', async () => {
    const status = await request('/api/admin/auth/2fa', { cookie: rootCookie });
    assert.equal(status.status, 200);
    assert.equal(status.payload.data.enabled, false);
    const setup = await request('/api/admin/auth/2fa/setup', { method: 'POST', cookie: rootCookie });
    assert.equal(setup.status, 200);
    const secret = setup.payload.data.secret;
    assert.match(secret, /^[A-Z2-7]{32}$/);
    assert.match(setup.payload.data.otpauthUrl, /^otpauth:\/\/totp\//);
    const wrongEnable = await request('/api/admin/auth/2fa/enable', {
      method: 'POST', cookie: rootCookie, body: { code: '000000' },
    });
    assert.equal(wrongEnable.status, 400);
    const enabled = await request('/api/admin/auth/2fa/enable', {
      method: 'POST', cookie: rootCookie, body: { code: totpAt(secret) },
    });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.payload.data.admin.twoFactorEnabled, true);

    const next = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(next.status, 200);
    assert.equal(next.payload.data.requires2fa, true);
    assert.ok(next.payload.data.challengeToken);
    assert.equal(next.setCookieRaw, '');
    assert.equal((await request('/api/admin/auth/me')).status, 401);
    const badChallenge = await request('/api/admin/auth/2fa', {
      method: 'POST', body: { challengeToken: next.payload.data.challengeToken, code: '000000' },
    });
    assert.equal(badChallenge.status, 401);
    const completed = await request('/api/admin/auth/2fa', {
      method: 'POST', body: { challengeToken: next.payload.data.challengeToken, code: totpAt(secret) },
    });
    assert.equal(completed.status, 200);
    assert.match(completed.cookie, /^lumen_admin_session=/);
    assert.equal(completed.payload.data.admin.twoFactorEnabled, true);
    const totpMe = await request('/api/admin/auth/me', { cookie: completed.cookie });
    assert.equal(totpMe.status, 200);

    const wrongDisable = await request('/api/admin/auth/2fa/disable', {
      method: 'POST', cookie: completed.cookie, body: { password: 'WrongPass9!', code: totpAt(secret) },
    });
    assert.equal(wrongDisable.status, 400);
    const disabled = await request('/api/admin/auth/2fa/disable', {
      method: 'POST', cookie: completed.cookie, body: { password: ADMIN_PASSWORD, code: totpAt(secret) },
    });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.payload.data.admin.twoFactorEnabled, false);
    const direct = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(direct.status, 200);
    assert.ok(direct.payload.data.admin);
    assert.equal(direct.payload.data.requires2fa, undefined);
  });
});
