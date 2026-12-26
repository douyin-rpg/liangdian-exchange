import { randomBytes } from 'node:crypto';
import {
  adjustPlatformUserBalance,
  adminCookie,
  authenticateAdmin,
  beginTwoFactorSetup,
  changeOwnPassword,
  clearedAdminCookie,
  createAdminAccount,
  createAdminSession,
  disableTwoFactor,
  destroyAdminSession,
  enableTwoFactor,
  getAdminSession,
  getPlatformUser,
  getTwoFactorStatus,
  hasPermission,
  listAdmins,
  listAuditLogs,
  listPlatformUsers,
  overviewForAdmin,
  permissionsFor,
  publicAdmin,
  recordAudit,
  resetAdminPassword,
  setAdminStatus,
  setPlatformUserStatus,
} from './admin.js';
import { AppError, notFound } from './errors.js';
import {
  getBusinessSettings,
  getKycForAdmin,
  listKycForAdmin,
  reviewKycApplication,
  updateBusinessSettings,
} from './account.js';
import {
  financeRisk,
  financeSummary,
  fundingNetworks,
  fundingRules,
  listDepositsForAdmin,
  listWithdrawalsForAdmin,
  payWithdrawal,
  reviewDeposit,
  reviewWithdrawal,
} from './funding.js';
import { verifyTotp } from './totp.js';
import { createCoin, deleteCoin, listCoinsForAdmin, previewCoinIcon, updateCoin } from './coins.js';
import {
  createLockupProduct,
  deleteLockupProduct,
  listLockupProductsForAdmin,
  updateLockupProduct,
} from './lockup.js';
import {
  adminSupportOverview,
  closeSupportConversationAsAdmin,
  createSupportQuickReply,
  deleteSupportQuickReply,
  getAdminSupportConversation,
  getSupportAiSettings,
  listSupportQuickReplies,
  reopenSupportConversationAsAdmin,
  replyToSupportConversation,
  saveSupportAiSettings,
  setSupportConversationPriority,
  testSupportAiConnection,
  updateSupportQuickReply,
} from './support.js';
import {
  createAnnouncement,
  deleteAnnouncement,
  listAdminAnnouncements,
  updateAnnouncement,
} from './announcements.js';

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const TWO_FACTOR_CHALLENGE_MS = 5 * 60 * 1000;
const TWO_FACTOR_MAX_FAILURES = 5;

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '编号不正确', 400);
  return id;
}

function clientIp(req) {
  return String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

/**
 * Separate admin HTTP surface. A separate cookie, session table, role policy
 * and audit stream keep platform operations isolated from the trading demo.
 */
export function createAdminRouter({ db, config, readJson, ok, getDataStatus = () => null, walletService = null }) {
  const loginAttempts = new Map();
  const pendingTwoFactor = new Map();

  return async function handleAdminApi(req, res, url) {
    const pathname = url.pathname;
    const method = req.method || 'GET';

    if (method === 'POST' && pathname === '/api/admin/auth/login') {
      const body = await readJson(req);
      const rawUsername = String(body.username || '').trim().toLowerCase().slice(0, 64);
      const password = typeof body.password === 'string' ? body.password : '';
      const now = Date.now();
      const key = `${clientIp(req)}|${rawUsername}`;
      let attempt = loginAttempts.get(key);
      if (attempt && attempt.resetAt <= now) {
        loginAttempts.delete(key);
        attempt = null;
      }
      if (attempt && attempt.count >= LOGIN_MAX_FAILURES) {
        recordAudit(db, {
          actorUsername: rawUsername,
          action: 'auth.login_blocked',
          outcome: 'failure',
          summary: '后台登录因连续失败被暂时限制',
          detail: { username: rawUsername, retryAt: attempt.resetAt },
          req,
          createdAt: now,
        });
        throw new AppError('TOO_MANY_ATTEMPTS', '登录尝试次数过多，请稍后再试', 429);
      }
      const admin = authenticateAdmin(db, rawUsername, password);
      if (!admin) {
        attempt = attempt || { count: 0, resetAt: now + LOGIN_WINDOW_MS };
        attempt.count += 1;
        loginAttempts.set(key, attempt);
        recordAudit(db, {
          actorUsername: rawUsername || '(empty)',
          action: 'auth.login_failed',
          outcome: 'failure',
          summary: '后台登录失败：账号、密码不正确或账号不可用',
          detail: { username: rawUsername || '(empty)' },
          req,
          createdAt: now,
        });
        if (loginAttempts.size > 2000) {
          for (const [attemptKey, value] of loginAttempts) {
            if (value.resetAt <= now) loginAttempts.delete(attemptKey);
          }
        }
        throw new AppError('ADMIN_LOGIN_FAILED', '管理员账号或密码不正确', 401);
      }
      loginAttempts.delete(key);
      if (admin.totp_enabled) {
        for (const [token, item] of pendingTwoFactor) {
          if (item.expiresAt <= now) pendingTwoFactor.delete(token);
        }
        const challengeToken = randomBytes(24).toString('base64url');
        const expiresAt = now + TWO_FACTOR_CHALLENGE_MS;
        pendingTwoFactor.set(challengeToken, { adminId: admin.id, expiresAt, attempts: 0 });
        recordAudit(db, {
          actor: admin,
          action: 'auth.2fa_challenge',
          summary: '管理员密码校验通过，等待 TOTP 两步验证',
          req,
          createdAt: now,
        });
        ok(res, { requires2fa: true, challengeToken, expiresAt });
        return;
      }
      db.prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?').run(now, admin.id);
      const session = createAdminSession(db, admin.id, req, config, now);
      const fresh = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(admin.id);
      recordAudit(db, {
        actor: fresh,
        action: 'auth.login',
        summary: '管理员登录后台成功',
        req,
        createdAt: now,
      });
      ok(res, {
        admin: publicAdmin(fresh),
        permissions: permissionsFor(fresh.role),
      }, 200, { 'Set-Cookie': adminCookie(session.token, session.expiresAt) });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/auth/2fa') {
      const body = await readJson(req);
      const challengeToken = String(body.challengeToken || '');
      const now = Date.now();
      const challenge = pendingTwoFactor.get(challengeToken);
      if (!challenge || challenge.expiresAt <= now) {
        pendingTwoFactor.delete(challengeToken);
        throw new AppError('TWO_FACTOR_CHALLENGE_INVALID', '两步验证请求已过期，请重新登录', 401);
      }
      const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(challenge.adminId);
      if (!row || row.status !== 'active' || !row.totp_enabled || !verifyTotp(row.totp_secret, body.code)) {
        challenge.attempts += 1;
        recordAudit(db, {
          actor: row || null,
          actorUsername: row?.username || '(unknown)',
          action: 'auth.2fa_failed',
          outcome: 'failure',
          summary: '后台两步验证码校验失败',
          detail: { adminId: challenge.adminId, attempts: challenge.attempts },
          req,
          createdAt: now,
        });
        if (challenge.attempts >= TWO_FACTOR_MAX_FAILURES) pendingTwoFactor.delete(challengeToken);
        throw new AppError('INVALID_TOTP_CODE', '两步验证码不正确或已过期', 401);
      }
      pendingTwoFactor.delete(challengeToken);
      db.prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?').run(now, row.id);
      const session = createAdminSession(db, row.id, req, config, now);
      const fresh = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(row.id);
      recordAudit(db, {
        actor: fresh,
        action: 'auth.login',
        summary: '管理员通过密码与 TOTP 登录后台成功',
        req,
        createdAt: now,
      });
      ok(res, {
        admin: publicAdmin(fresh),
        permissions: permissionsFor(fresh.role),
      }, 200, { 'Set-Cookie': adminCookie(session.token, session.expiresAt) });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/auth/logout') {
      const existing = getAdminSession(db, req, config);
      destroyAdminSession(db, req);
      if (existing) {
        recordAudit(db, {
          actor: existing,
          action: 'auth.logout',
          summary: '管理员退出后台',
          req,
        });
      }
      ok(res, { loggedOut: true }, 200, { 'Set-Cookie': clearedAdminCookie() });
      return;
    }

    const admin = getAdminSession(db, req, config);
    const requireAdmin = (permission = null) => {
      if (!admin) throw new AppError('ADMIN_AUTH_REQUIRED', '请先登录管理后台', 401);
      if (permission && !hasPermission(admin.role, permission)) {
        recordAudit(db, {
          actor: admin,
          action: 'auth.permission_denied',
          outcome: 'failure',
          summary: `无权限执行 ${method} ${pathname}`,
          detail: { method, path: pathname, permission, role: admin.role },
          req,
        });
        throw new AppError('FORBIDDEN', '当前管理员角色无权执行此操作', 403);
      }
      return admin;
    };

    if (method === 'GET' && pathname === '/api/admin/auth/me') {
      const current = requireAdmin();
      ok(res, { admin: publicAdmin(current), permissions: permissionsFor(current.role) });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/auth/password') {
      const current = requireAdmin();
      const body = await readJson(req);
      ok(res, changeOwnPassword(db, {
        admin: current,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        req,
      }), 200, { 'Set-Cookie': clearedAdminCookie() });
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/auth/2fa') {
      const current = requireAdmin();
      ok(res, { ...getTwoFactorStatus(db, current.id), admin: publicAdmin(current) });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/auth/2fa/setup') {
      const current = requireAdmin();
      ok(res, beginTwoFactorSetup(db, { admin: current, req }));
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/auth/2fa/enable') {
      const current = requireAdmin();
      const body = await readJson(req);
      ok(res, { admin: enableTwoFactor(db, { admin: current, code: body.code, req }) });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/auth/2fa/disable') {
      const current = requireAdmin();
      const body = await readJson(req);
      ok(res, {
        admin: disableTwoFactor(db, { admin: current, password: body.password, code: body.code, req }),
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/overview') {
      requireAdmin('overview:read');
      ok(res, { ...overviewForAdmin(db), dataStatus: getDataStatus() });
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/users') {
      requireAdmin('users:read');
      ok(res, listPlatformUsers(db, {
        search: url.searchParams.get('search') || '',
        status: url.searchParams.get('status') || 'all',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }

    const userMatch = pathname.match(/^\/api\/admin\/users\/(\d+)$/);
    if (method === 'GET' && userMatch) {
      requireAdmin('users:read');
      const id = parseId(userMatch[1]);
      const detail = getPlatformUser(db, id);
      ok(res, walletService?.enabled
        ? { ...detail, depositAddresses: walletService.adminDepositAddresses(id) }
        : { ...detail, depositAddresses: [] });
      return;
    }

    const userDepositAddressMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/deposit-addresses\/([^/]+)$/);
    if (method === 'PATCH' && userDepositAddressMatch) {
      const current = requireAdmin('users:write');
      if (!walletService?.enabled) {
        throw new AppError('WALLET_NOT_ONCHAIN', '当前不是链上钱包模式，无法修改充值地址', 409);
      }
      const body = await readJson(req);
      const result = walletService.setDepositAddressByAdmin({
        admin: current,
        userId: parseId(userDepositAddressMatch[1]),
        network: decodeURIComponent(userDepositAddressMatch[2]).toUpperCase(),
        address: body.address,
        reason: body.reason,
        req,
      });
      ok(res, result);
      return;
    }

    const userStatusMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/status$/);
    if (method === 'PATCH' && userStatusMatch) {
      const current = requireAdmin('users:write');
      const body = await readJson(req);
      ok(res, setPlatformUserStatus(db, {
        admin: current,
        targetId: parseId(userStatusMatch[1]),
        status: body.status,
        reason: body.reason,
        req,
      }));
      return;
    }

    const userBalanceMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/balance-adjustments$/);
    if (method === 'POST' && userBalanceMatch) {
      const current = requireAdmin('users:write');
      const body = await readJson(req);
      ok(res, adjustPlatformUserBalance(db, {
        admin: current,
        targetId: parseId(userBalanceMatch[1]),
        direction: body.direction,
        amount: body.amount,
        reason: body.reason,
        req,
      }), 201);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/finance/summary') {
      requireAdmin('finance:read');
      ok(res, {
        ...financeSummary(db),
        risk: financeRisk(db, config),
        rules: fundingRules(config, db),
        networks: fundingNetworks(config, db),
        wallet: walletService?.status() || null,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/finance/deposits') {
      requireAdmin('finance:read');
      ok(res, listDepositsForAdmin(db, {
        status: url.searchParams.get('status') || 'all',
        search: url.searchParams.get('search') || '',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }

    const adminDepositReviewMatch = pathname.match(/^\/api\/admin\/finance\/deposits\/(\d+)\/review$/);
    if (method === 'POST' && adminDepositReviewMatch) {
      const current = requireAdmin('finance:review');
      const body = await readJson(req);
      ok(res, reviewDeposit(db, {
        admin: current,
        id: parseId(adminDepositReviewMatch[1]),
        decision: body.decision,
        reason: body.reason,
        req,
      }));
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/finance/withdrawals') {
      requireAdmin('finance:read');
      ok(res, listWithdrawalsForAdmin(db, {
        status: url.searchParams.get('status') || 'all',
        search: url.searchParams.get('search') || '',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }

    const adminWithdrawReviewMatch = pathname.match(/^\/api\/admin\/finance\/withdrawals\/(\d+)\/review$/);
    if (method === 'POST' && adminWithdrawReviewMatch) {
      const current = requireAdmin('finance:review');
      const body = await readJson(req);
      ok(res, reviewWithdrawal(db, {
        admin: current,
        id: parseId(adminWithdrawReviewMatch[1]),
        decision: body.decision,
        reason: body.reason,
        req,
      }));
      return;
    }

    const adminWithdrawPayMatch = pathname.match(/^\/api\/admin\/finance\/withdrawals\/(\d+)\/pay$/);
    if (method === 'POST' && adminWithdrawPayMatch) {
      const current = requireAdmin('finance:payout');
      const body = await readJson(req);
      const payoutId = parseId(adminWithdrawPayMatch[1]);
      ok(res, walletService?.enabled
        ? await walletService.payWithdrawal({
          admin: current, id: payoutId, reason: body.reason, req,
        })
        : payWithdrawal(db, {
          admin: current, id: payoutId, reason: body.reason, req,
        }));
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/kyc') {
      requireAdmin('kyc:read');
      ok(res, listKycForAdmin(db, {
        status: url.searchParams.get('status') || 'all',
        search: url.searchParams.get('search') || '',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }

    const adminKycMatch = pathname.match(/^\/api\/admin\/kyc\/(\d+)$/);
    if (method === 'GET' && adminKycMatch) {
      requireAdmin('kyc:read');
      ok(res, getKycForAdmin(db, parseId(adminKycMatch[1])));
      return;
    }

    const adminKycReviewMatch = pathname.match(/^\/api\/admin\/kyc\/(\d+)\/review$/);
    if (method === 'POST' && adminKycReviewMatch) {
      const current = requireAdmin('kyc:review');
      const body = await readJson(req, 2 * 1024 * 1024);
      ok(res, reviewKycApplication(db, {
        admin: current,
        id: parseId(adminKycReviewMatch[1]),
        decision: body.decision,
        reason: body.reason,
        req,
      }));
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/settings') {
      requireAdmin('settings:read');
      ok(res, getBusinessSettings(db));
      return;
    }

    if (method === 'PUT' && pathname === '/api/admin/settings') {
      const current = requireAdmin('settings:write');
      const body = await readJson(req);
      ok(res, updateBusinessSettings(db, { admin: current, input: body, req }));
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/coins') {
      requireAdmin('coins:read');
      ok(res, listCoinsForAdmin(db));
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/coins') {
      const current = requireAdmin('coins:write');
      const coin = createCoin(db, await readJson(req, 1024 * 1024));
      recordAudit(db, {
        actor: current, action: 'coin.created', targetType: 'market', targetId: coin.symbol,
        summary: `上架平台币种 ${coin.symbol}`, detail: { coin }, req,
      });
      ok(res, coin, 201);
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/coins/icon-preview') {
      requireAdmin('coins:write');
      ok(res, previewCoinIcon(await readJson(req, 1024 * 1024)));
      return;
    }

    const adminCoinMatch = pathname.match(/^\/api\/admin\/coins\/([A-Za-z0-9]+)$/);
    if (method === 'PATCH' && adminCoinMatch) {
      const current = requireAdmin('coins:write');
      const body = await readJson(req, 1024 * 1024);
      const existing = listCoinsForAdmin(db).items.find((item) => item.baseAsset.toUpperCase() === adminCoinMatch[1].toUpperCase());
      const liveFields = [
        'price', 'change24hPct', 'high24', 'low24', 'volume24', 'circulatingSupply',
        'change1hPct', 'change7dPct', 'sigmaBps', 'klineMinutes', 'klineCount', 'klinePattern', 'klineVolatilityBps',
      ];
      if (existing && !existing.isCustom && liveFields.some((key) => body?.[key] !== undefined)) {
        throw new AppError('LIVE_MARKET_LOCKED', '内置币种的实时行情、成交额与 K 线由 Gate.io 同步，不能手动修改', 400);
      }
      const coin = updateCoin(db, adminCoinMatch[1], body);
      recordAudit(db, {
        actor: current, action: 'coin.updated', targetType: 'market', targetId: coin.symbol,
        summary: `更新平台币种 ${coin.symbol}`, detail: { coin }, req,
      });
      ok(res, coin);
      return;
    }
    if (method === 'DELETE' && adminCoinMatch) {
      const current = requireAdmin('coins:write');
      const result = deleteCoin(db, adminCoinMatch[1]);
      recordAudit(db, {
        actor: current, action: 'coin.deleted', targetType: 'market', targetId: adminCoinMatch[1].toUpperCase(),
        summary: `下架平台币种 ${adminCoinMatch[1].toUpperCase()}`, detail: result, req,
      });
      ok(res, result);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/lockups') {
      requireAdmin('lockups:read');
      ok(res, listLockupProductsForAdmin(db));
      return;
    }
    if (method === 'POST' && pathname === '/api/admin/lockups') {
      const current = requireAdmin('lockups:write');
      const product = createLockupProduct(db, await readJson(req));
      recordAudit(db, {
        actor: current, action: 'lockup.created', targetType: 'lockup_product', targetId: String(product.id),
        summary: `新增锁仓产品 #${product.id} ${product.name}`, detail: { product }, req,
      });
      ok(res, product, 201);
      return;
    }
    const adminLockupMatch = pathname.match(/^\/api\/admin\/lockups\/(\d+)$/);
    if (method === 'PATCH' && adminLockupMatch) {
      const current = requireAdmin('lockups:write');
      const id = parseId(adminLockupMatch[1]);
      const product = updateLockupProduct(db, id, await readJson(req));
      recordAudit(db, {
        actor: current, action: 'lockup.updated', targetType: 'lockup_product', targetId: String(id),
        summary: `更新锁仓产品 #${id} ${product.name}`, detail: { product }, req,
      });
      ok(res, product);
      return;
    }
    if (method === 'DELETE' && adminLockupMatch) {
      const current = requireAdmin('lockups:write');
      const id = parseId(adminLockupMatch[1]);
      const result = deleteLockupProduct(db, id);
      recordAudit(db, {
        actor: current, action: 'lockup.deleted', targetType: 'lockup_product', targetId: String(id),
        summary: `删除锁仓产品 #${id}`, detail: result, req,
      });
      ok(res, result);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/admins') {
      requireAdmin('admins:read');
      ok(res, { items: listAdmins(db) });
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/admins') {
      const current = requireAdmin('admins:write');
      ok(res, createAdminAccount(db, {
        admin: current,
        input: await readJson(req),
        req,
      }), 201);
      return;
    }

    const adminStatusMatch = pathname.match(/^\/api\/admin\/admins\/(\d+)\/status$/);
    if (method === 'PATCH' && adminStatusMatch) {
      const current = requireAdmin('admins:write');
      const body = await readJson(req);
      ok(res, setAdminStatus(db, {
        admin: current,
        targetId: parseId(adminStatusMatch[1]),
        status: body.status,
        req,
      }));
      return;
    }

    const adminResetMatch = pathname.match(/^\/api\/admin\/admins\/(\d+)\/reset-password$/);
    if (method === 'POST' && adminResetMatch) {
      const current = requireAdmin('admins:write');
      const body = await readJson(req);
      ok(res, resetAdminPassword(db, {
        admin: current,
        targetId: parseId(adminResetMatch[1]),
        newPassword: body.newPassword,
        req,
      }));
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/audit-logs') {
      requireAdmin('audit:read');
      ok(res, listAuditLogs(db, {
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
        outcome: url.searchParams.get('outcome') || 'all',
        action: url.searchParams.get('action') || '',
        search: url.searchParams.get('search') || '',
      }));
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/announcements') {
      requireAdmin('announcements:read');
      ok(res, listAdminAnnouncements(db, {
        status: url.searchParams.get('status') || 'all',
        search: url.searchParams.get('search') || '',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }

    if (method === 'POST' && pathname === '/api/admin/announcements') {
      const current = requireAdmin('announcements:write');
      const body = await readJson(req);
      const created = createAnnouncement(db, body);
      recordAudit(db, {
        actor: current, action: 'announcement.created', targetType: 'announcement', targetId: String(created.id),
        summary: `发布平台公告「${created.title}」`, detail: { status: created.status, category: created.category }, req,
      });
      ok(res, created, 201);
      return;
    }

    const adminAnnouncementMatch = pathname.match(/^\/api\/admin\/announcements\/(\d+)$/);
    if (method === 'PATCH' && adminAnnouncementMatch) {
      const current = requireAdmin('announcements:write');
      const id = parseId(adminAnnouncementMatch[1]);
      const updated = updateAnnouncement(db, id, await readJson(req));
      recordAudit(db, {
        actor: current, action: 'announcement.updated', targetType: 'announcement', targetId: String(id),
        summary: `更新平台公告「${updated.title}」`, detail: { status: updated.status, category: updated.category }, req,
      });
      ok(res, updated);
      return;
    }
    if (method === 'DELETE' && adminAnnouncementMatch) {
      const current = requireAdmin('announcements:write');
      const id = parseId(adminAnnouncementMatch[1]);
      const removed = deleteAnnouncement(db, id);
      recordAudit(db, {
        actor: current, action: 'announcement.deleted', targetType: 'announcement', targetId: String(id),
        summary: `删除平台公告「${removed.title}」`, detail: {}, req,
      });
      ok(res, removed);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/support') {
      requireAdmin('support:read');
      ok(res, adminSupportOverview(db, {
        status: url.searchParams.get('status') || 'all',
        search: url.searchParams.get('search') || '',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }

    const adminSupportMatch = pathname.match(/^\/api\/admin\/support\/conversations\/(\d+)$/);
    if (method === 'GET' && adminSupportMatch) {
      requireAdmin('support:read');
      ok(res, getAdminSupportConversation(db, parseId(adminSupportMatch[1])));
      return;
    }

    const adminSupportReplyMatch = pathname.match(/^\/api\/admin\/support\/conversations\/(\d+)\/reply$/);
    if (method === 'POST' && adminSupportReplyMatch) {
      const current = requireAdmin('support:write');
      const id = parseId(adminSupportReplyMatch[1]);
      const body = await readJson(req);
      const result = replyToSupportConversation(db, current, id, body);
      recordAudit(db, {
        actor: current, action: 'support.reply', targetType: 'support_conversation', targetId: String(id),
        summary: `客服回复会话 #${id}`, detail: { preview: String(body.body || '').slice(0, 120) }, req,
      });
      ok(res, result);
      return;
    }

    const adminSupportCloseMatch = pathname.match(/^\/api\/admin\/support\/conversations\/(\d+)\/close$/);
    if (method === 'POST' && adminSupportCloseMatch) {
      const current = requireAdmin('support:write');
      const id = parseId(adminSupportCloseMatch[1]);
      const result = closeSupportConversationAsAdmin(db, current, id);
      recordAudit(db, {
        actor: current, action: 'support.closed', targetType: 'support_conversation', targetId: String(id),
        summary: `结束客服会话 #${id}`, detail: { status: 'closed' }, req,
      });
      ok(res, result);
      return;
    }

    const adminSupportReopenMatch = pathname.match(/^\/api\/admin\/support\/conversations\/(\d+)\/reopen$/);
    if (method === 'POST' && adminSupportReopenMatch) {
      const current = requireAdmin('support:write');
      const id = parseId(adminSupportReopenMatch[1]);
      const result = reopenSupportConversationAsAdmin(db, current, id);
      recordAudit(db, {
        actor: current, action: 'support.reopened', targetType: 'support_conversation', targetId: String(id),
        summary: `重新打开客服会话 #${id}`, detail: { status: 'assigned' }, req,
      });
      ok(res, result);
      return;
    }

    const adminSupportPriorityMatch = pathname.match(/^\/api\/admin\/support\/conversations\/(\d+)\/priority$/);
    if (method === 'PATCH' && adminSupportPriorityMatch) {
      const current = requireAdmin('support:write');
      const id = parseId(adminSupportPriorityMatch[1]);
      const body = await readJson(req);
      const result = setSupportConversationPriority(db, current, id, body);
      recordAudit(db, {
        actor: current, action: 'support.priority_changed', targetType: 'support_conversation', targetId: String(id),
        summary: `调整客服会话 #${id} 优先级`, detail: { priority: result.conversation.priority }, req,
      });
      ok(res, result);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/support/quick-replies') {
      requireAdmin('support:read');
      ok(res, { items: listSupportQuickReplies(db) });
      return;
    }
    if (method === 'POST' && pathname === '/api/admin/support/quick-replies') {
      const current = requireAdmin('support:write');
      const created = createSupportQuickReply(db, await readJson(req));
      recordAudit(db, { actor: current, action: 'support.quick_reply_created', targetType: 'quick_reply', targetId: String(created.id), summary: `新增快捷话术「${created.title}」`, detail: {}, req });
      ok(res, created, 201);
      return;
    }
    const adminQuickReplyMatch = pathname.match(/^\/api\/admin\/support\/quick-replies\/(\d+)$/);
    if (method === 'PATCH' && adminQuickReplyMatch) {
      const current = requireAdmin('support:write');
      const updated = updateSupportQuickReply(db, parseId(adminQuickReplyMatch[1]), await readJson(req));
      recordAudit(db, { actor: current, action: 'support.quick_reply_updated', targetType: 'quick_reply', targetId: String(updated.id), summary: `更新快捷话术「${updated.title}」`, detail: {}, req });
      ok(res, updated);
      return;
    }
    if (method === 'DELETE' && adminQuickReplyMatch) {
      const current = requireAdmin('support:write');
      const removed = deleteSupportQuickReply(db, parseId(adminQuickReplyMatch[1]));
      recordAudit(db, { actor: current, action: 'support.quick_reply_deleted', targetType: 'quick_reply', targetId: String(removed.id), summary: '删除客服快捷话术', detail: {}, req });
      ok(res, removed);
      return;
    }

    if (method === 'GET' && pathname === '/api/admin/support/ai-settings') {
      requireAdmin('support:read');
      ok(res, getSupportAiSettings(db));
      return;
    }
    if (method === 'PUT' && pathname === '/api/admin/support/ai-settings') {
      const current = requireAdmin('support:write');
      const saved = saveSupportAiSettings(db, await readJson(req));
      recordAudit(db, { actor: current, action: 'support.ai_settings_updated', targetType: 'support', targetId: 'ai', summary: saved.enabled ? '更新并启用 AI 客服接口' : '更新 AI 客服接口设置', detail: { enabled: saved.enabled, model: saved.model }, req });
      ok(res, saved);
      return;
    }
    if (method === 'POST' && pathname === '/api/admin/support/ai-settings/test') {
      requireAdmin('support:write');
      ok(res, await testSupportAiConnection(db, await readJson(req)));
      return;
    }

    throw notFound('管理接口不存在');
  };
}
