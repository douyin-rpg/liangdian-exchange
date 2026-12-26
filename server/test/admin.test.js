import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

const ADMIN_PASSWORD = 'RootAdmin9!';

test('Lumen Admin API — isolated auth, RBAC, user operations and audit trail', async (t) => {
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
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await res.json();
    const setCookieRaw = res.headers.get('set-cookie') || '';
    return {
      status: res.status,
      payload,
      setCookieRaw,
      cookie: setCookieRaw ? setCookieRaw.split(';')[0] : cookie,
    };
  }

  let superCookie;
  let superAdmin;
  let operatorId;
  let operatorCookie;
  let auditorId;
  let auditorCookie;
  let aliceId;
  let aliceCookie;
  let demoId;

  await t.test('admin surface is separate from customer session and uses hardened cookie', async () => {
    const anonymous = await request('/api/admin/auth/me');
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.payload.error.code, 'ADMIN_AUTH_REQUIRED');

    const customer = await request('/api/auth/demo', { method: 'POST' });
    assert.equal(customer.status, 200);
    assert.match(customer.cookie, /^lumen_session=/);
    const crossed = await request('/api/admin/auth/me', { cookie: customer.cookie });
    assert.equal(crossed.status, 401);
    const customerPrivate = await request('/api/me', { cookie: customer.cookie });
    assert.equal(customerPrivate.status, 200);

    const failed = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: 'WrongPassword9!' },
    });
    assert.equal(failed.status, 401);
    assert.equal(failed.payload.error.code, 'ADMIN_LOGIN_FAILED');

    const login = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(login.status, 200);
    superCookie = login.cookie;
    superAdmin = login.payload.data.admin;
    assert.equal(superAdmin.role, 'super_admin');
    assert.equal(superAdmin.username, 'admin');
    assert.ok(superAdmin.permissions.includes('admins:write'));
    assert.match(login.setCookieRaw, /^lumen_admin_session=/);
    assert.match(login.setCookieRaw, /HttpOnly/);
    assert.match(login.setCookieRaw, /SameSite=Strict/);
    assert.match(login.setCookieRaw, /Path=\/api\/admin/);
    assert.doesNotMatch(JSON.stringify(login.payload), /RootAdmin9!|password_hash|password_salt/);
    assert.doesNotMatch(JSON.stringify({ ...login.payload, ...login.setCookieRaw }), /RootAdmin9!/);

    const me = await request('/api/admin/auth/me', { cookie: superCookie });
    assert.equal(me.status, 200);
    assert.equal(me.payload.data.admin.id, superAdmin.id);
    assert.ok(me.payload.data.permissions.includes('users:write'));

    // The admin cookie is deliberately named differently and is not a customer credential.
    const adminOnCustomerApi = await request('/api/me', { cookie: superCookie });
    assert.equal(adminOnCustomerApi.status, 401);
  });

  await t.test('super admin can create operator and read-only auditor accounts', async () => {
    const operator = await request('/api/admin/admins', {
      method: 'POST', cookie: superCookie,
      body: { username: 'ops_one', displayName: '运营一号', role: 'operator', password: 'OperatorPass9!' },
    });
    assert.equal(operator.status, 201);
    operatorId = operator.payload.data.id;
    assert.equal(operator.payload.data.role, 'operator');
    assert.doesNotMatch(JSON.stringify(operator.payload), /OperatorPass9!|password_hash|password_salt/);

    const auditor = await request('/api/admin/admins', {
      method: 'POST', cookie: superCookie,
      body: { username: 'audit_one', displayName: '审计一号', role: 'auditor', password: 'AuditPass9!' },
    });
    assert.equal(auditor.status, 201);
    auditorId = auditor.payload.data.id;
    assert.equal(auditor.payload.data.role, 'auditor');

    const weak = await request('/api/admin/admins', {
      method: 'POST', cookie: superCookie,
      body: { username: 'weak_admin', role: 'auditor', password: 'short' },
    });
    assert.equal(weak.status, 400);
    assert.equal(weak.payload.error.code, 'INVALID_ADMIN_PASSWORD');

    const opLogin = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'ops_one', password: 'OperatorPass9!' },
    });
    assert.equal(opLogin.status, 200);
    operatorCookie = opLogin.cookie;
    assert.ok(opLogin.payload.data.permissions.includes('users:write'));
    assert.ok(!opLogin.payload.data.permissions.includes('admins:read'));

    const auditLogin = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'audit_one', password: 'AuditPass9!' },
    });
    assert.equal(auditLogin.status, 200);
    auditorCookie = auditLogin.cookie;
    assert.ok(auditLogin.payload.data.permissions.includes('audit:read'));
    assert.ok(!auditLogin.payload.data.permissions.includes('users:write'));

    const admins = await request('/api/admin/admins', { cookie: superCookie });
    assert.equal(admins.status, 200);
    assert.ok(admins.payload.data.items.some((item) => item.username === 'ops_one'));
    assert.equal(admins.payload.data.items.length, 3);
  });

  await t.test('server-side RBAC denies privileged calls and records failures', async () => {
    const auditorAdminList = await request('/api/admin/admins', { cookie: auditorCookie });
    assert.equal(auditorAdminList.status, 403);
    assert.equal(auditorAdminList.payload.error.code, 'FORBIDDEN');

    const auditorUsers = await request('/api/admin/users', { cookie: auditorCookie });
    assert.equal(auditorUsers.status, 200);
    assert.ok(auditorUsers.payload.data.items.length >= 1);

    const auditorWrite = await request('/api/admin/users/1/status', {
      method: 'PATCH', cookie: auditorCookie, body: { status: 'disabled', reason: '无权操作' },
    });
    assert.equal(auditorWrite.status, 403);

    const operatorAdminList = await request('/api/admin/admins', { cookie: operatorCookie });
    assert.equal(operatorAdminList.status, 403);
    const operatorCreate = await request('/api/admin/admins', {
      method: 'POST', cookie: operatorCookie,
      body: { username: 'nope_admin', role: 'auditor', password: 'NoPermission9!' },
    });
    assert.equal(operatorCreate.status, 403);

    const logs = await request('/api/admin/audit-logs?outcome=failure&pageSize=100', { cookie: superCookie });
    assert.equal(logs.status, 200);
    assert.ok(logs.payload.data.total >= 5);
    assert.ok(logs.payload.data.items.every((item) => item.outcome === 'failure'));
    const denied = logs.payload.data.items.filter((item) => item.action === 'auth.permission_denied');
    assert.ok(denied.length >= 3);
    assert.ok(denied.every((item) => item.actorUsername && item.ip));
  });

  await t.test('user listing, search, detail snapshot and financial data work', async () => {
    const registered = await request('/api/auth/register', {
      method: 'POST', body: { username: 'alice', password: 'AlicePass1!', displayName: 'Alice' },
    });
    assert.equal(registered.status, 201);
    aliceId = registered.payload.data.user.id;
    aliceCookie = registered.cookie;

    // Give the detail view some real local activity to show.
    const bought = await request('/api/orders', {
      method: 'POST', cookie: aliceCookie,
      body: { symbol: 'BTC/USDT', side: 'buy', type: 'market', quantity: '0.01' },
    });
    assert.equal(bought.status, 201);

    const users = await request('/api/admin/users?page=1&pageSize=2', { cookie: auditorCookie });
    assert.equal(users.status, 200);
    assert.equal(users.payload.data.items.length, 2);
    assert.equal(users.payload.data.total, 2);
    assert.ok(users.payload.data.items.every((item) => item.financials && item.financials.equity >= 0));
    assert.doesNotMatch(JSON.stringify(users.payload), /password_hash|password_salt|AlicePass1/);

    const found = await request('/api/admin/users?search=alice', { cookie: auditorCookie });
    assert.equal(found.payload.data.items.length, 1);
    assert.equal(found.payload.data.items[0].id, aliceId);
    assert.equal(found.payload.data.items[0].status, 'active');
    assert.ok(found.payload.data.items[0].financials.equity > 24900);
    assert.ok(found.payload.data.items[0].financials.equity <= 25000);
    assert.ok(found.payload.data.items[0].financials.availableUsdt < 25000);
    demoId = (await request('/api/admin/users?search=demo', { cookie: auditorCookie })).payload.data.items[0].id;

    const detail = await request(`/api/admin/users/${aliceId}`, { cookie: auditorCookie });
    assert.equal(detail.status, 200);
    assert.equal(detail.payload.data.user.username, 'alice');
    assert.ok(detail.payload.data.orders.length >= 1);
    assert.ok(detail.payload.data.trades.length >= 1);
    assert.ok(detail.payload.data.ledger.length >= 2);
    assert.ok(detail.payload.data.portfolio.balances.some((item) => item.asset === 'BTC'));
    assert.doesNotMatch(JSON.stringify(detail.payload), /password_hash|password_salt|AlicePass1/);
  });

  await t.test('operator can adjust available USDT atomically with ledger and audit records', async () => {
    const beforeDetail = await request(`/api/admin/users/${aliceId}`, { cookie: operatorCookie });
    assert.equal(beforeDetail.status, 200);
    const before = beforeDetail.payload.data.user.financials;
    const beforeLedgerCount = beforeDetail.payload.data.ledger.length;
    const beforeUsdtBalance = beforeDetail.payload.data.portfolio.balances.find((item) => item.asset === 'USDT');
    assert.ok(beforeUsdtBalance);

    const auditorAttempt = await request(`/api/admin/users/${aliceId}/balance-adjustments`, {
      method: 'POST', cookie: auditorCookie,
      body: { direction: 'credit', amount: '100', reason: '越权尝试' },
    });
    assert.equal(auditorAttempt.status, 403);
    assert.equal(auditorAttempt.payload.error.code, 'FORBIDDEN');

    const invalidCases = [
      [{ direction: 'credit', amount: '0', reason: '金额为零' }, 'INVALID_ADJUSTMENT_AMOUNT'],
      [{ direction: 'credit', amount: '-10', reason: '负数金额' }, 'INVALID_ADJUSTMENT_AMOUNT'],
      [{ direction: 'credit', amount: '1.123456789', reason: '小数超限' }, 'INVALID_ADJUSTMENT_AMOUNT'],
      [{ direction: 'credit', amount: '1000000.01', reason: '超过单笔上限' }, 'ADJUSTMENT_LIMIT_EXCEEDED'],
      [{ direction: 'credit', amount: '10', reason: '' }, 'REASON_REQUIRED'],
      [{ direction: 'sideways', amount: '10', reason: '非法方向' }, 'INVALID_ADJUSTMENT_DIRECTION'],
      [{ direction: 'debit', amount: String(before.availableUsdt + 1), reason: '余额不足测试' }, 'INSUFFICIENT_FUNDS'],
    ];
    for (const [body, code] of invalidCases) {
      const invalid = await request(`/api/admin/users/${aliceId}/balance-adjustments`, {
        method: 'POST', cookie: operatorCookie, body,
      });
      assert.equal(invalid.status, 400);
      assert.equal(invalid.payload.error.code, code);
    }
    const missing = await request('/api/admin/users/999999/balance-adjustments', {
      method: 'POST', cookie: operatorCookie,
      body: { direction: 'credit', amount: '10', reason: '不存在用户' },
    });
    assert.equal(missing.status, 404);

    const credit = await request(`/api/admin/users/${aliceId}/balance-adjustments`, {
      method: 'POST', cookie: operatorCookie,
      body: { direction: 'credit', amount: '125.5', reason: '模拟活动奖励入账' },
    });
    assert.equal(credit.status, 201);
    assert.equal(credit.payload.data.adjustment.asset, 'USDT');
    assert.equal(credit.payload.data.adjustment.direction, 'credit');
    assert.equal(credit.payload.data.adjustment.amount, 125.5);
    assert.equal(credit.payload.data.adjustment.beforeAvailable, beforeUsdtBalance.available);
    assert.equal(credit.payload.data.adjustment.afterAvailable, Number((beforeUsdtBalance.available + 125.5).toFixed(8)));
    assert.equal(credit.payload.data.user.financials.availableUsdt, Number((before.availableUsdt + 125.5).toFixed(2)));
    assert.equal(credit.payload.data.user.financials.equity, Number((before.equity + 125.5).toFixed(2)));
    assert.equal(credit.payload.data.user.financials.lockedUsdt, before.lockedUsdt);
    assert.equal(credit.payload.data.ledger.length, beforeLedgerCount + 1);
    assert.equal(credit.payload.data.ledger[0].kind, 'admin_adjustment');
    assert.equal(credit.payload.data.ledger[0].amount, 125.5);
    assert.equal(credit.payload.data.ledger[0].asset, 'USDT');
    assert.equal(credit.payload.data.ledger[0].balanceAfter, credit.payload.data.adjustment.afterAvailable);
    assert.match(credit.payload.data.ledger[0].note, /管理员 @ops_one.*模拟活动奖励入账/);
    assert.equal(credit.payload.data.portfolio.balances.find((item) => item.asset === 'USDT').available, credit.payload.data.adjustment.afterAvailable);
    const afterCredit = credit.payload.data.user.financials;

    const debit = await request(`/api/admin/users/${aliceId}/balance-adjustments`, {
      method: 'POST', cookie: operatorCookie,
      body: { direction: 'debit', amount: '25.25', reason: '模拟错误入账冲正' },
    });
    assert.equal(debit.status, 201);
    assert.equal(debit.payload.data.adjustment.direction, 'debit');
    assert.equal(debit.payload.data.user.financials.availableUsdt, Number((afterCredit.availableUsdt - 25.25).toFixed(2)));
    assert.equal(debit.payload.data.user.financials.lockedUsdt, before.lockedUsdt);
    assert.equal(debit.payload.data.ledger[0].kind, 'admin_adjustment');
    assert.equal(debit.payload.data.ledger[0].amount, -25.25);
    assert.equal(debit.payload.data.ledger[0].balanceAfter, debit.payload.data.adjustment.afterAvailable);
    assert.equal(debit.payload.data.ledger[0].balanceAfter, debit.payload.data.portfolio.balances.find((item) => item.asset === 'USDT').available);

    const customerLedger = await request('/api/ledger?limit=10', { cookie: aliceCookie });
    assert.equal(customerLedger.status, 200);
    assert.equal(customerLedger.payload.data[0].kind, 'admin_adjustment');
    assert.equal(customerLedger.payload.data[0].amount, -25.25);
    assert.equal(customerLedger.payload.data[1].amount, 125.5);

    const adjustments = await request('/api/admin/audit-logs?action=user.balance_adjusted&pageSize=20', { cookie: auditorCookie });
    assert.equal(adjustments.status, 200);
    assert.equal(adjustments.payload.data.total, 2);
    assert.ok(adjustments.payload.data.items.every((item) => item.actorUsername === 'ops_one'));
    assert.ok(adjustments.payload.data.items[0].summary.includes('调整用户 @alice 可用 USDT -25.25'));
    assert.equal(adjustments.payload.data.items[0].detail.beforeAvailable, credit.payload.data.adjustment.afterAvailable);
    assert.equal(adjustments.payload.data.items[0].detail.afterAvailable, debit.payload.data.adjustment.afterAvailable);
    assert.equal(adjustments.payload.data.items[0].detail.ledgerId, debit.payload.data.adjustment.ledgerId);
  });

  await t.test('operator can disable and restore users; disabled sessions are invalidated', async () => {
    const missingReason = await request(`/api/admin/users/${aliceId}/status`, {
      method: 'PATCH', cookie: operatorCookie, body: { status: 'disabled', reason: '' },
    });
    assert.equal(missingReason.status, 400);
    assert.equal(missingReason.payload.error.code, 'REASON_REQUIRED');

    const disabled = await request(`/api/admin/users/${aliceId}/status`, {
      method: 'PATCH', cookie: operatorCookie,
      body: { status: 'disabled', reason: '风险演练：临时保护性停用' },
    });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.payload.data.status, 'disabled');
    assert.equal(disabled.payload.data.statusChangedBy, 'ops_one');

    const staleSession = await request('/api/me', { cookie: aliceCookie });
    assert.equal(staleSession.status, 401);
    const blockedLogin = await request('/api/auth/login', {
      method: 'POST', body: { username: 'alice', password: 'AlicePass1!' },
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.payload.error.code, 'ACCOUNT_DISABLED');

    const filtered = await request('/api/admin/users?status=disabled&search=alice', { cookie: auditorCookie });
    assert.equal(filtered.payload.data.items.length, 1);
    assert.ok(filtered.payload.data.items[0].statusReason.includes('风险演练'));

    const protectedDemo = await request(`/api/admin/users/${demoId}/status`, {
      method: 'PATCH', cookie: operatorCookie,
      body: { status: 'disabled', reason: '测试演示账号保护' },
    });
    assert.equal(protectedDemo.status, 400);
    assert.equal(protectedDemo.payload.error.code, 'DEMO_ACCOUNT_PROTECTED');

    const restored = await request(`/api/admin/users/${aliceId}/status`, {
      method: 'PATCH', cookie: operatorCookie, body: { status: 'active', reason: '核验通过，恢复账户' },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.payload.data.status, 'active');

    const stillStale = await request('/api/me', { cookie: aliceCookie });
    assert.equal(stillStale.status, 401);
    const relogin = await request('/api/auth/login', {
      method: 'POST', body: { username: 'alice', password: 'AlicePass1!' },
    });
    assert.equal(relogin.status, 200);
    aliceCookie = relogin.cookie;
    assert.equal((await request('/api/me', { cookie: aliceCookie })).status, 200);

    const logs = await request('/api/admin/audit-logs?action=user.status_changed&pageSize=20', { cookie: auditorCookie });
    assert.equal(logs.status, 200);
    assert.equal(logs.payload.data.total, 2);
    assert.ok(logs.payload.data.items.every((item) => item.actorUsername === 'ops_one'));
    assert.ok(logs.payload.data.items.some((item) => item.summary.includes('停用用户 @alice')));
    assert.ok(logs.payload.data.items.some((item) => item.summary.includes('恢复用户 @alice')));
  });

  await t.test('admin self-protection, password reset and session revocation work', async () => {
    const selfDisable = await request(`/api/admin/admins/${superAdmin.id}/status`, {
      method: 'PATCH', cookie: superCookie, body: { status: 'disabled' },
    });
    assert.equal(selfDisable.status, 400);
    assert.equal(selfDisable.payload.error.code, 'CANNOT_DISABLE_SELF');

    const selfReset = await request(`/api/admin/admins/${superAdmin.id}/reset-password`, {
      method: 'POST', cookie: superCookie, body: { newPassword: 'NewRootAdmin9!' },
    });
    assert.equal(selfReset.status, 400);
    assert.equal(selfReset.payload.error.code, 'USE_CHANGE_PASSWORD');

    const reset = await request(`/api/admin/admins/${operatorId}/reset-password`, {
      method: 'POST', cookie: superCookie, body: { newPassword: 'OperatorNew9!' },
    });
    assert.equal(reset.status, 200);
    assert.equal((await request('/api/admin/auth/me', { cookie: operatorCookie })).status, 401);
    assert.equal((await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'ops_one', password: 'OperatorPass9!' },
    })).status, 401);
    const newOpLogin = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'ops_one', password: 'OperatorNew9!' },
    });
    assert.equal(newOpLogin.status, 200);
    operatorCookie = newOpLogin.cookie;

    const disabled = await request(`/api/admin/admins/${operatorId}/status`, {
      method: 'PATCH', cookie: superCookie, body: { status: 'disabled' },
    });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.payload.data.status, 'disabled');
    assert.equal((await request('/api/admin/auth/me', { cookie: operatorCookie })).status, 401);
    const disabledLogin = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'ops_one', password: 'OperatorNew9!' },
    });
    assert.equal(disabledLogin.status, 401);

    const restored = await request(`/api/admin/admins/${operatorId}/status`, {
      method: 'PATCH', cookie: superCookie, body: { status: 'active' },
    });
    assert.equal(restored.status, 200);
    assert.equal((await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'ops_one', password: 'OperatorNew9!' },
    })).status, 200);

    const wrongCurrent = await request('/api/admin/auth/password', {
      method: 'POST', cookie: auditorCookie,
      body: { currentPassword: 'WrongCurrent9!', newPassword: 'AuditorNew9!' },
    });
    assert.equal(wrongCurrent.status, 400);
    assert.equal(wrongCurrent.payload.error.code, 'INVALID_CURRENT_PASSWORD');

    const changed = await request('/api/admin/auth/password', {
      method: 'POST', cookie: auditorCookie,
      body: { currentPassword: 'AuditPass9!', newPassword: 'AuditorNew9!' },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.payload.data.reloginRequired, true);
    assert.match(changed.setCookieRaw, /Max-Age=0/);
    assert.equal((await request('/api/admin/auth/me', { cookie: auditorCookie })).status, 401);
    const newAuditor = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'audit_one', password: 'AuditorNew9!' },
    });
    assert.equal(newAuditor.status, 200);
    auditorCookie = newAuditor.cookie;
  });

  await t.test('audit trail contains failures/successes and never stores secrets', async () => {
    const all = await request('/api/admin/audit-logs?pageSize=100', { cookie: superCookie });
    assert.equal(all.status, 200);
    assert.ok(all.payload.data.total >= 15);
    assert.ok(all.payload.data.items.some((item) => item.action === 'auth.login' && item.outcome === 'success'));
    assert.ok(all.payload.data.items.some((item) => item.action === 'auth.login_failed' && item.outcome === 'failure'));
    assert.ok(all.payload.data.items.some((item) => item.action === 'admin.password_reset'));
    assert.ok(all.payload.data.items.some((item) => item.action === 'auth.password_changed'));
    assert.ok(all.payload.data.items.some((item) => item.action === 'admin.created'));
    assert.ok(all.payload.data.items.every((item) => item.createdAt > 0 && item.summary));

    const serialized = JSON.stringify(all.payload);
    for (const secret of [ADMIN_PASSWORD, 'WrongPassword9!', 'OperatorPass9!', 'AuditPass9!', 'AuditorNew9!']) {
      assert.ok(!serialized.includes(secret), `audit payload must not contain ${secret}`);
    }
    const filtered = await request('/api/admin/audit-logs?action=auth.login_failed&search=admin', { cookie: superCookie });
    assert.equal(filtered.status, 200);
    assert.ok(filtered.payload.data.items.every((item) => item.action === 'auth.login_failed'));
  });

  await t.test('repeated failed admin logins are rate limited', async () => {
    for (let i = 0; i < 5; i += 1) {
      const failed = await request('/api/admin/auth/login', {
        method: 'POST', body: { username: 'ghost_admin', password: 'WrongPassword9!' },
      });
      assert.equal(failed.status, 401);
    }
    const blocked = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'ghost_admin', password: 'WrongPassword9!' },
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.payload.error.code, 'TOO_MANY_ATTEMPTS');
    const logs = await request('/api/admin/audit-logs?action=auth.login_blocked&pageSize=20', { cookie: superCookie });
    assert.ok(logs.payload.data.items.some((item) => item.actorUsername === 'ghost_admin'));
  });
});
