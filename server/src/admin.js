import { randomBytes } from 'node:crypto';
import {
  hashPassword,
  parseCookies,
  tokenHash,
  verifyPassword,
} from './auth.js';
import { AppError, notFound } from './errors.js';
import { listLockupOrders } from './lockup.js';
import { fromUnits, toUnits } from './money.js';
import {
  listEarnOrders,
  listLedger,
  listOrders,
  listTrades,
  portfolioSnapshot,
} from './services.js';
import {
  changeBalance,
  getBalance,
  withTransaction,
  writeLedger,
} from './db.js';
import { generateTotpSecret, otpauthUrl, verifyTotp } from './totp.js';

export const ADMIN_COOKIE = 'lumen_admin_session';
export const ADMIN_ROLES = ['super_admin', 'operator', 'auditor'];

const ROLE_PERMISSIONS = Object.freeze({
  super_admin: [
    'overview:read', 'users:read', 'users:write', 'audit:read',
    'admins:read', 'admins:write', 'finance:read', 'finance:review', 'finance:payout',
    'kyc:read', 'kyc:review', 'settings:read', 'settings:write',
    'coins:read', 'coins:write', 'lockups:read', 'lockups:write',
    'support:read', 'support:write', 'announcements:read', 'announcements:write',
  ],
  operator: [
    'overview:read', 'users:read', 'users:write', 'audit:read', 'finance:read', 'finance:review',
    'kyc:read', 'kyc:review', 'settings:read', 'coins:read', 'coins:write',
    'lockups:read', 'lockups:write', 'support:read', 'support:write', 'announcements:read', 'announcements:write',
  ],
  auditor: [
    'overview:read', 'users:read', 'audit:read', 'finance:read', 'kyc:read', 'settings:read',
    'coins:read', 'lockups:read',
    'support:read', 'announcements:read',
  ],
});

const ADMIN_SCHEMA = `
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'operator', 'auditor')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    created_at INTEGER NOT NULL,
    last_login_at INTEGER,
    password_changed_at INTEGER,
    totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    idle_expires_at INTEGER NOT NULL,
    ip TEXT,
    user_agent TEXT
  );
  CREATE INDEX IF NOT EXISTS admin_sessions_admin ON admin_sessions(admin_id);

  CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER,
    actor_username TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure')),
    target_type TEXT,
    target_id TEXT,
    summary TEXT NOT NULL DEFAULT '',
    detail TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS admin_audit_created ON admin_audit_logs(id DESC);
  CREATE INDEX IF NOT EXISTS admin_audit_action ON admin_audit_logs(action, id DESC);
`;

function roundMoney(value) {
  return Number(value.toFixed(2));
}

function sessionLimits(config = {}) {
  return {
    absoluteMs: Math.max(1, Number(config.adminSessionHours) || 8) * 60 * 60 * 1000,
    idleMs: Math.max(1, Number(config.adminIdleMinutes) || 30) * 60 * 1000,
  };
}

function requestMeta(req) {
  const ip = String(req?.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 64);
  const userAgent = String(req?.headers?.['user-agent'] || '').slice(0, 220);
  return { ip, userAgent };
}

export function permissionsFor(role) {
  return [...(ROLE_PERMISSIONS[role] || [])];
}

export function hasPermission(role, permission) {
  return permissionsFor(role).includes(permission);
}

function validateAdminPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 72) {
    throw new AppError('INVALID_ADMIN_PASSWORD', '管理员密码长度需为 10–72 位', 400);
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new AppError('INVALID_ADMIN_PASSWORD', '管理员密码需同时包含字母和数字', 400);
  }
  return password;
}

function normalizeAdminUsername(raw) {
  const username = String(raw || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    throw new AppError('INVALID_ADMIN_USERNAME', '管理员用户名需为 3–24 位小写字母、数字或下划线', 400);
  }
  return username;
}

function cleanDisplayName(raw, fallback) {
  const display = String(raw || fallback).trim();
  if (display.length < 1 || display.length > 24) {
    throw new AppError('INVALID_DISPLAY_NAME', '显示名称长度需为 1–24 个字符', 400);
  }
  return display;
}

function cleanReason(raw, required = false, fallback = '') {
  const reason = String(raw || '').trim();
  if (required && reason.length < 2) {
    throw new AppError('REASON_REQUIRED', '请填写至少 2 个字符的操作原因', 400);
  }
  if (reason.length > 160) throw new AppError('REASON_TOO_LONG', '操作原因不能超过 160 个字符', 400);
  return reason || fallback;
}

export function publicAdmin(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
    passwordChangedAt: row.password_changed_at ?? null,
    twoFactorEnabled: Boolean(row.totp_enabled),
    permissions: permissionsFor(row.role),
  };
}

export function recordAudit(db, {
  actor = null,
  actorUsername = '',
  action,
  outcome = 'success',
  targetType = null,
  targetId = null,
  summary = '',
  detail = null,
  req = null,
  createdAt = Date.now(),
}) {
  const meta = requestMeta(req);
  const serialized = detail == null
    ? null
    : (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 4000);
  const inserted = db.prepare(
    `INSERT INTO admin_audit_logs
       (admin_id, actor_username, action, outcome, target_type, target_id, summary, detail, ip, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    actor?.id ?? null,
    String(actor?.username || actorUsername || 'system').slice(0, 40),
    String(action).slice(0, 80),
    outcome === 'failure' ? 'failure' : 'success',
    targetType == null ? null : String(targetType).slice(0, 40),
    targetId == null ? null : String(targetId).slice(0, 80),
    String(summary || '').slice(0, 240),
    serialized,
    meta.ip,
    meta.userAgent,
    createdAt,
  );
  return Number(inserted.lastInsertRowid);
}

export function initAdmin(db, config = {}) {
  db.exec(ADMIN_SCHEMA);
  const columns = new Set(db.prepare('PRAGMA table_info(admin_users)').all().map((column) => column.name));
  if (!columns.has('totp_secret')) db.exec('ALTER TABLE admin_users ADD COLUMN totp_secret TEXT');
  if (!columns.has('totp_enabled')) db.exec('ALTER TABLE admin_users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0');
  const existing = db.prepare('SELECT id FROM admin_users LIMIT 1').get();
  if (existing) return;
  const password = validateAdminPassword(config.adminInitialPassword || 'Admin1234!');
  const secret = hashPassword(password);
  const now = Date.now();
  db.prepare(
    `INSERT INTO admin_users
       (username, display_name, password_hash, password_salt, role, status, created_at, password_changed_at)
     VALUES ('admin', '平台管理员', ?, ?, 'super_admin', 'active', ?, ?)`,
  ).run(secret.hash, secret.salt, now, now);
}

export function authenticateAdmin(db, username, password) {
  const normalized = String(username || '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(normalized);
  if (!row || typeof password !== 'string'
    || !verifyPassword(password, row.password_salt, row.password_hash)) return null;
  if (row.status !== 'active') return null;
  return row;
}

/** Begin TOTP enrollment. The secret is not active until a valid code is confirmed. */
export function beginTwoFactorSetup(db, { admin, req = null }) {
  if (admin.totp_enabled) {
    throw new AppError('TWO_FACTOR_ALREADY_ENABLED', '当前账号已开启两步验证，请先验证并关闭后再重新绑定', 409);
  }
  const secret = generateTotpSecret();
  db.prepare('UPDATE admin_users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(secret, admin.id);
  recordAudit(db, {
    actor: admin,
    action: 'admin.2fa_setup_started',
    targetType: 'admin',
    targetId: admin.id,
    summary: '开始绑定 TOTP 两步验证',
    req,
  });
  return {
    secret,
    account: admin.username,
    issuer: 'Lumen Exchange Admin',
    otpauthUrl: otpauthUrl({ secret, account: admin.username }),
    periodSeconds: 30,
    digits: 6,
    algorithm: 'SHA1',
  };
}

export function getTwoFactorStatus(db, adminId) {
  const row = db.prepare('SELECT totp_enabled, totp_secret FROM admin_users WHERE id = ?').get(adminId);
  return { enabled: Boolean(row?.totp_enabled), pendingSetup: Boolean(row?.totp_secret && !row?.totp_enabled) };
}

export function enableTwoFactor(db, { admin, code, req = null }) {
  const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(admin.id);
  if (!row) throw notFound('管理员不存在');
  if (row.totp_enabled) throw new AppError('TWO_FACTOR_ALREADY_ENABLED', '两步验证已经开启', 409);
  if (!row.totp_secret) throw new AppError('TWO_FACTOR_NOT_STARTED', '请先生成并扫描两步验证密钥', 400);
  if (!verifyTotp(row.totp_secret, code)) {
    recordAudit(db, {
      actor: admin, action: 'admin.2fa_verify_failed', outcome: 'failure',
      targetType: 'admin', targetId: admin.id, summary: 'TOTP 验证码校验失败', req,
    });
    throw new AppError('INVALID_TOTP_CODE', '两步验证码不正确或已过期', 400);
  }
  db.prepare('UPDATE admin_users SET totp_enabled = 1 WHERE id = ?').run(admin.id);
  recordAudit(db, {
    actor: admin, action: 'admin.2fa_enabled', targetType: 'admin', targetId: admin.id,
    summary: '开启 TOTP 两步验证', req,
  });
  return publicAdmin(db.prepare('SELECT * FROM admin_users WHERE id = ?').get(admin.id));
}

export function disableTwoFactor(db, { admin, password, code, req = null }) {
  const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(admin.id);
  if (!row) throw notFound('管理员不存在');
  if (!row.totp_enabled) throw new AppError('TWO_FACTOR_NOT_ENABLED', '当前账号未开启两步验证', 400);
  if (!verifyPassword(password, row.password_salt, row.password_hash)) {
    throw new AppError('INVALID_PASSWORD', '当前登录密码不正确', 400);
  }
  if (!verifyTotp(row.totp_secret, code)) {
    throw new AppError('INVALID_TOTP_CODE', '两步验证码不正确或已过期', 400);
  }
  db.prepare('UPDATE admin_users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(admin.id);
  recordAudit(db, {
    actor: admin, action: 'admin.2fa_disabled', targetType: 'admin', targetId: admin.id,
    summary: '关闭 TOTP 两步验证', req,
  });
  return publicAdmin(db.prepare('SELECT * FROM admin_users WHERE id = ?').get(admin.id));
}

function adminToken(req) {
  return parseCookies(req?.headers?.cookie || '')[ADMIN_COOKIE] || '';
}

export function createAdminSession(db, adminId, req, config = {}, now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  const { absoluteMs, idleMs } = sessionLimits(config);
  const expiresAt = now + absoluteMs;
  const idleExpiresAt = Math.min(expiresAt, now + idleMs);
  const meta = requestMeta(req);
  db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ? OR idle_expires_at <= ?')
    .run(now, now);
  db.prepare(
    `INSERT INTO admin_sessions
       (token_hash, admin_id, created_at, expires_at, idle_expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(tokenHash(token), adminId, now, expiresAt, idleExpiresAt, meta.ip, meta.userAgent);
  return { token, expiresAt, idleExpiresAt };
}

export function getAdminSession(db, req, config = {}, now = Date.now()) {
  const token = adminToken(req);
  if (!token) return null;
  const hash = tokenHash(token);
  const row = db.prepare(
    `SELECT a.*, s.expires_at AS session_expires_at, s.idle_expires_at AS session_idle_expires_at
       FROM admin_sessions s JOIN admin_users a ON a.id = s.admin_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND s.idle_expires_at > ? AND a.status = 'active'`,
  ).get(hash, now, now);
  if (!row) return null;
  const { idleMs } = sessionLimits(config);
  const nextIdle = Math.min(row.session_expires_at, now + idleMs);
  db.prepare('UPDATE admin_sessions SET idle_expires_at = ? WHERE token_hash = ?').run(nextIdle, hash);
  return row;
}

export function destroyAdminSession(db, req) {
  const token = adminToken(req);
  if (token) db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash(token));
}

export function adminCookie(token, expiresAt) {
  const maxAge = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  return `${ADMIN_COOKIE}=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

export function clearedAdminCookie() {
  return `${ADMIN_COOKIE}=; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=0`;
}

function publicPlatformUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    status: row.status || 'active',
    statusReason: row.status_reason || null,
    statusChangedAt: row.status_changed_at ?? null,
    statusChangedBy: row.status_changed_by || null,
    createdAt: row.created_at,
  };
}

function financials(db, userId) {
  const rows = db.prepare(
    `SELECT b.asset, b.available, b.locked,
            COALESCE(m.price, CASE WHEN b.asset = 'USDT' THEN 100000000 ELSE 0 END) AS price
       FROM balances b LEFT JOIN markets m ON m.base_asset = b.asset
      WHERE b.user_id = ?`,
  ).all(userId);
  let equity = 0;
  let availableUsdt = 0;
  let lockedUsdt = 0;
  for (const row of rows) {
    const available = row.available / 1e8;
    const locked = row.locked / 1e8;
    const price = row.asset === 'USDT' ? 1 : Number(row.price || 0) / 1e8;
    equity += (available + locked) * price;
    if (row.asset === 'USDT') {
      availableUsdt += available;
      lockedUsdt += locked;
    }
  }
  return {
    equity: roundMoney(equity),
    availableUsdt: roundMoney(availableUsdt),
    lockedUsdt: roundMoney(lockedUsdt),
    openOrders: Number(db.prepare(
      "SELECT COUNT(*) AS count FROM orders WHERE user_id = ? AND status = 'open'",
    ).get(userId).count),
    activeEarn: Number(db.prepare(
      "SELECT COUNT(*) AS count FROM earn_orders WHERE user_id = ? AND status = 'active'",
    ).get(userId).count),
    activeLockup: Number(db.prepare(
      "SELECT COUNT(*) AS count FROM lockup_orders WHERE user_id = ? AND status = 'active'",
    ).get(userId).count),
    assetCount: rows.filter((row) => row.available + row.locked > 0).length,
  };
}

function boundedPage(rawPage, rawPageSize, defaultSize = 15, maxSize = 50) {
  const page = Math.max(1, Math.floor(Number(rawPage) || 1));
  const pageSize = Math.min(maxSize, Math.max(1, Math.floor(Number(rawPageSize) || defaultSize)));
  return { page, pageSize };
}

export function listPlatformUsers(db, { search = '', status = 'all', page = 1, pageSize = 15 } = {}) {
  const safe = boundedPage(page, pageSize, 15, 50);
  const q = String(search || '').trim().slice(0, 80);
  const wanted = ['active', 'disabled'].includes(status) ? status : 'all';
  const where = [];
  const params = [];
  if (wanted !== 'all') { where.push('u.status = ?'); params.push(wanted); }
  if (q) {
    where.push("(instr(lower(u.username), lower(?)) > 0 OR instr(lower(u.display_name), lower(?)) > 0 OR CAST(u.id AS TEXT) = ?)");
    params.push(q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(db.prepare(`SELECT COUNT(*) AS count FROM users u ${whereSql}`).get(...params).count);
  const totalPages = Math.max(1, Math.ceil(total / safe.pageSize));
  const currentPage = Math.min(safe.page, totalPages);
  const rows = db.prepare(
    `SELECT u.* FROM users u ${whereSql} ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?`,
  ).all(...params, safe.pageSize, (currentPage - 1) * safe.pageSize);
  return {
    items: rows.map((row) => ({ ...publicPlatformUser(row), financials: financials(db, row.id) })),
    total,
    page: currentPage,
    pageSize: safe.pageSize,
    totalPages,
    search: q,
    status: wanted,
  };
}

export function getPlatformUser(db, userId) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId));
  if (!row) throw notFound('用户不存在');
  let portfolio;
  try { portfolio = portfolioSnapshot(db, row.id); } catch { portfolio = null; }
  return {
    user: { ...publicPlatformUser(row), financials: financials(db, row.id) },
    portfolio,
    orders: listOrders(db, row.id, { limit: 20 }),
    trades: listTrades(db, row.id, { limit: 20 }),
    ledger: listLedger(db, row.id, { limit: 30 }),
    earnOrders: listEarnOrders(db, row.id),
    lockupOrders: listLockupOrders(db, row.id),
  };
}

export function setPlatformUserStatus(db, { admin, targetId, status, reason, req = null }) {
  if (!['active', 'disabled'].includes(status)) {
    throw new AppError('INVALID_USER_STATUS', '用户状态只能为正常或停用', 400);
  }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(targetId));
  if (!row) throw notFound('用户不存在');
  if (row.username === 'demo' && status === 'disabled') {
    throw new AppError('DEMO_ACCOUNT_PROTECTED', '演示账号 demo 受保护，不能停用', 400);
  }
  if ((row.status || 'active') === status) {
    throw new AppError('USER_STATUS_UNCHANGED', status === 'disabled' ? '该账户已经停用' : '该账户已经是正常状态', 400);
  }
  const note = cleanReason(reason, status === 'disabled', status === 'disabled' ? '' : '管理员恢复账户');
  const now = Date.now();
  withTransaction(db, () => {
    db.prepare(
      `UPDATE users SET status = ?, status_reason = ?, status_changed_at = ?, status_changed_by = ?
        WHERE id = ?`,
    ).run(status, note || null, now, admin.username, row.id);
    if (status === 'disabled') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    recordAudit(db, {
      actor: admin,
      action: 'user.status_changed',
      outcome: 'success',
      targetType: 'user',
      targetId: row.id,
      summary: status === 'disabled'
        ? `停用用户 @${row.username}：${note}`
        : `恢复用户 @${row.username}：${note}`,
      detail: { username: row.username, from: row.status || 'active', to: status, reason: note },
      req,
      createdAt: now,
    });
  });
  return publicPlatformUser(db.prepare('SELECT * FROM users WHERE id = ?').get(row.id));
}

/**
 * Adjust only a customer's available USDT. The balance mutation, customer
 * ledger entry and admin audit record are committed as one transaction.
 * Locked balances, positions, orders and earn/lockup principals are untouched.
 */
export function adjustPlatformUserBalance(db, {
  admin,
  targetId,
  direction,
  amount,
  reason,
  req = null,
}) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(targetId));
  if (!row) throw notFound('用户不存在');
  if (!['credit', 'debit'].includes(direction)) {
    throw new AppError('INVALID_ADJUSTMENT_DIRECTION', '调整方向只能为增加或扣减', 400);
  }
  const rawAmount = typeof amount === 'number' && Number.isFinite(amount) ? String(amount) : String(amount ?? '').trim();
  if (!/^(0|[1-9]\d{0,8})(\.\d{1,8})?$/.test(rawAmount)) {
    throw new AppError('INVALID_ADJUSTMENT_AMOUNT', '调整金额格式不正确，最多支持 8 位小数', 400);
  }
  let units;
  try {
    units = toUnits(rawAmount, '调整金额');
  } catch {
    throw new AppError('INVALID_ADJUSTMENT_AMOUNT', '调整金额格式不正确或超出允许范围', 400);
  }
  if (units <= 0) throw new AppError('INVALID_ADJUSTMENT_AMOUNT', '调整金额必须大于 0', 400);
  const maxUnits = toUnits('1000000');
  if (units > maxUnits) {
    throw new AppError('ADJUSTMENT_LIMIT_EXCEEDED', '单次调整上限为 1,000,000 USDT，请分多次操作', 400);
  }
  const note = cleanReason(reason, true);
  const now = Date.now();
  const signedUnits = direction === 'credit' ? units : -units;
  const signedText = `${direction === 'credit' ? '+' : '-'}${fromUnits(units)}`;
  let beforeAvailable = 0;
  let afterAvailable = 0;
  let ledgerId = 0;

  withTransaction(db, () => {
    beforeAvailable = getBalance(db, row.id, 'USDT').available;
    if (beforeAvailable + signedUnits < 0) {
      throw new AppError('INSUFFICIENT_FUNDS', '该用户可用 USDT 不足，无法扣减', 400);
    }
    afterAvailable = changeBalance(db, row.id, 'USDT', signedUnits, 0).available;
    ledgerId = writeLedger(db, {
      userId: row.id,
      asset: 'USDT',
      kind: 'admin_adjustment',
      amount: signedUnits,
      balanceAfter: afterAvailable,
      note: `管理员 @${admin.username} ${direction === 'credit' ? '增加' : '扣减'}可用 USDT：${note}`,
      createdAt: now,
    });
    recordAudit(db, {
      actor: admin,
      action: 'user.balance_adjusted',
      outcome: 'success',
      targetType: 'user',
      targetId: row.id,
      summary: `调整用户 @${row.username} 可用 USDT ${signedText}：${note}`,
      detail: {
        username: row.username,
        asset: 'USDT',
        direction,
        amount: fromUnits(units),
        beforeAvailable: fromUnits(beforeAvailable),
        afterAvailable: fromUnits(afterAvailable),
        reason: note,
        ledgerId,
      },
      req,
      createdAt: now,
    });
  });

  return {
    ...getPlatformUser(db, row.id),
    adjustment: {
      asset: 'USDT',
      direction,
      amount: fromUnits(units),
      beforeAvailable: fromUnits(beforeAvailable),
      afterAvailable: fromUnits(afterAvailable),
      ledgerId,
      createdAt: now,
    },
  };
}

export function listAdmins(db) {
  return db.prepare('SELECT * FROM admin_users ORDER BY id ASC').all().map(publicAdmin);
}

export function createAdminAccount(db, { admin, input = {}, req = null }) {
  const username = normalizeAdminUsername(input.username);
  const displayName = cleanDisplayName(input.displayName, username);
  const role = String(input.role || '');
  if (!ADMIN_ROLES.includes(role)) throw new AppError('INVALID_ADMIN_ROLE', '管理员角色不正确', 400);
  const password = validateAdminPassword(input.password);
  const existing = db.prepare('SELECT id FROM admin_users WHERE username = ?').get(username);
  if (existing) throw new AppError('ADMIN_USERNAME_TAKEN', '该管理员用户名已被使用', 409);
  const secret = hashPassword(password);
  const now = Date.now();
  let id;
  withTransaction(db, () => {
    const result = db.prepare(
      `INSERT INTO admin_users
         (username, display_name, password_hash, password_salt, role, status, created_at, password_changed_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).run(username, displayName, secret.hash, secret.salt, role, now, now);
    id = Number(result.lastInsertRowid);
    recordAudit(db, {
      actor: admin, action: 'admin.created', targetType: 'admin', targetId: id,
      summary: `创建管理员 @${username}（${roleLabel(role)}）`,
      detail: { username, role }, req, createdAt: now,
    });
  });
  return publicAdmin(db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id));
}

export function roleLabel(role) {
  return { super_admin: '超级管理员', operator: '运营管理员', auditor: '审计员' }[role] || role;
}

export function setAdminStatus(db, { admin, targetId, status, req = null }) {
  if (!['active', 'disabled'].includes(status)) {
    throw new AppError('INVALID_ADMIN_STATUS', '管理员状态只能为正常或停用', 400);
  }
  const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(Number(targetId));
  if (!row) throw notFound('管理员不存在');
  if (row.id === admin.id) throw new AppError('CANNOT_DISABLE_SELF', '不能停用当前登录的管理员账户', 400);
  if (row.status === status) throw new AppError('ADMIN_STATUS_UNCHANGED', '管理员状态没有变化', 400);
  if (row.role === 'super_admin' && status === 'disabled') {
    const otherActive = Number(db.prepare(
      "SELECT COUNT(*) AS count FROM admin_users WHERE role = 'super_admin' AND status = 'active' AND id <> ?",
    ).get(row.id).count);
    if (otherActive === 0) throw new AppError('LAST_SUPER_ADMIN', '必须至少保留一名正常状态的超级管理员', 400);
  }
  const now = Date.now();
  withTransaction(db, () => {
    db.prepare('UPDATE admin_users SET status = ? WHERE id = ?').run(status, row.id);
    if (status === 'disabled') db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(row.id);
    recordAudit(db, {
      actor: admin, action: 'admin.status_changed', targetType: 'admin', targetId: row.id,
      summary: `${status === 'disabled' ? '停用' : '恢复'}管理员 @${row.username}`,
      detail: { username: row.username, role: row.role, to: status }, req, createdAt: now,
    });
  });
  return publicAdmin(db.prepare('SELECT * FROM admin_users WHERE id = ?').get(row.id));
}

export function resetAdminPassword(db, { admin, targetId, newPassword, req = null }) {
  const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(Number(targetId));
  if (!row) throw notFound('管理员不存在');
  if (row.id === admin.id) {
    throw new AppError('USE_CHANGE_PASSWORD', '修改自己的密码请使用「修改密码」功能', 400);
  }
  const password = validateAdminPassword(newPassword);
  const secret = hashPassword(password);
  const now = Date.now();
  withTransaction(db, () => {
    db.prepare(
      'UPDATE admin_users SET password_hash = ?, password_salt = ?, password_changed_at = ? WHERE id = ?',
    ).run(secret.hash, secret.salt, now, row.id);
    db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(row.id);
    recordAudit(db, {
      actor: admin, action: 'admin.password_reset', targetType: 'admin', targetId: row.id,
      summary: `重置管理员 @${row.username} 的登录密码（已撤销其全部会话）`,
      detail: { username: row.username }, req, createdAt: now,
    });
  });
  return { reset: true };
}

export function changeOwnPassword(db, { admin, currentPassword, newPassword, req = null }) {
  const row = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(admin.id);
  if (!row || !verifyPassword(String(currentPassword || ''), row.password_salt, row.password_hash)) {
    throw new AppError('INVALID_CURRENT_PASSWORD', '当前密码不正确', 400);
  }
  const password = validateAdminPassword(newPassword);
  if (password === currentPassword) {
    throw new AppError('PASSWORD_REUSE', '新密码不能与当前密码相同', 400);
  }
  const secret = hashPassword(password);
  const now = Date.now();
  withTransaction(db, () => {
    db.prepare(
      'UPDATE admin_users SET password_hash = ?, password_salt = ?, password_changed_at = ? WHERE id = ?',
    ).run(secret.hash, secret.salt, now, row.id);
    db.prepare('DELETE FROM admin_sessions WHERE admin_id = ?').run(row.id);
    recordAudit(db, {
      actor: row, action: 'auth.password_changed',
      summary: '修改自己的登录密码，全部后台会话已撤销', detail: { username: row.username },
      req, createdAt: now,
    });
  });
  return { changed: true, reloginRequired: true };
}

export function listAuditLogs(db, {
  page = 1, pageSize = 20, outcome = 'all', action = '', search = '',
} = {}) {
  const safe = boundedPage(page, pageSize, 20, 100);
  const where = [];
  const params = [];
  if (['success', 'failure'].includes(outcome)) { where.push('outcome = ?'); params.push(outcome); }
  if (action) { where.push('action = ?'); params.push(String(action).slice(0, 80)); }
  const q = String(search || '').trim().slice(0, 80);
  if (q) {
    where.push("(instr(lower(actor_username), lower(?)) > 0 OR instr(lower(summary), lower(?)) > 0 OR instr(lower(target_id), lower(?)) > 0)");
    params.push(q, q, q);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(db.prepare(`SELECT COUNT(*) AS count FROM admin_audit_logs ${whereSql}`).get(...params).count);
  const totalPages = Math.max(1, Math.ceil(total / safe.pageSize));
  const currentPage = Math.min(safe.page, totalPages);
  const rows = db.prepare(
    `SELECT * FROM admin_audit_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
  ).all(...params, safe.pageSize, (currentPage - 1) * safe.pageSize);
  return {
    items: rows.map((row) => {
      let detail = null;
      if (row.detail) {
        try { detail = JSON.parse(row.detail); } catch { detail = row.detail; }
      }
      return {
        id: row.id,
        adminId: row.admin_id,
        actorUsername: row.actor_username,
        action: row.action,
        outcome: row.outcome,
        targetType: row.target_type,
        targetId: row.target_id,
        summary: row.summary,
        detail,
        ip: row.ip,
        userAgent: row.user_agent,
        createdAt: row.created_at,
      };
    }),
    total,
    page: currentPage,
    pageSize: safe.pageSize,
    totalPages,
  };
}

export function overviewForAdmin(db, now = Date.now()) {
  const since = now - 7 * 24 * 60 * 60 * 1000;
  const userCounts = db.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN status = 'disabled' THEN 1 ELSE 0 END) AS disabled,
            SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new7d
       FROM users`,
  ).get(since);
  const allUsers = db.prepare('SELECT id FROM users').all();
  let totalEquity = 0;
  let availableUsdt = 0;
  let lockedUsdt = 0;
  for (const row of allUsers) {
    const f = financials(db, row.id);
    totalEquity += f.equity;
    availableUsdt += f.availableUsdt;
    lockedUsdt += f.lockedUsdt;
  }
  const countOf = (sql) => Number(db.prepare(sql).get().count);
  const admins = db.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active FROM admin_users",
  ).get();
  return {
    generatedAt: now,
    users: {
      total: Number(userCounts.total || 0),
      active: Number(userCounts.active || 0),
      disabled: Number(userCounts.disabled || 0),
      new7d: Number(userCounts.new7d || 0),
    },
    assets: {
      totalEquity: roundMoney(totalEquity),
      availableUsdt: roundMoney(availableUsdt),
      lockedUsdt: roundMoney(lockedUsdt),
    },
    activity: {
      openOrders: countOf("SELECT COUNT(*) AS count FROM orders WHERE status = 'open'"),
      activeEarn: countOf("SELECT COUNT(*) AS count FROM earn_orders WHERE status = 'active'"),
      activeLockup: countOf("SELECT COUNT(*) AS count FROM lockup_orders WHERE status = 'active'"),
    },
    admins: { total: Number(admins.total || 0), active: Number(admins.active || 0) },
    recentAudit: listAuditLogs(db, { page: 1, pageSize: 6 }).items,
  };
}

export { validateAdminPassword, normalizeAdminUsername, cleanReason };
