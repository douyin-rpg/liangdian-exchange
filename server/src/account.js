import { randomBytes } from 'node:crypto';
import { AppError, notFound } from './errors.js';
import { fromUnits } from './money.js';
import {
  changeBalance,
  getBalance,
  withTransaction,
  writeLedger,
} from './db.js';
import { hashPassword, verifyPassword } from './auth.js';
import { recordAudit } from './admin.js';
import { vipSummary } from './vip.js';

/**
 * Local account services: referral graph, KYC review, bank cards, team stats
 * and business rules. Every monetary reward is still only a local USDT ledger
 * entry; no real payment rail or identity registry is contacted.
 */

export const ACCOUNT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS kyc_applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level INTEGER NOT NULL CHECK (level IN (1, 2)),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    full_name TEXT NOT NULL,
    country TEXT NOT NULL,
    document_type TEXT NOT NULL CHECK (document_type IN ('id_card', 'passport')),
    document_number TEXT NOT NULL,
    document_front TEXT NOT NULL,
    document_back TEXT,
    selfie TEXT,
    review_reason TEXT,
    reviewed_by INTEGER,
    reviewed_username TEXT,
    reviewed_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS kyc_user ON kyc_applications(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS kyc_status ON kyc_applications(status, id DESC);

  CREATE TABLE IF NOT EXISTS bank_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    brand TEXT NOT NULL,
    cardholder TEXT NOT NULL,
    card_number TEXT NOT NULL,
    card_last4 TEXT NOT NULL,
    expiry_month INTEGER NOT NULL,
    expiry_year INTEGER NOT NULL,
    country TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bank_cards_user ON bank_cards(user_id, id DESC);

  CREATE TABLE IF NOT EXISTS referral_rebates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deposit_id INTEGER NOT NULL REFERENCES deposit_orders(id) ON DELETE CASCADE,
    beneficiary_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level INTEGER NOT NULL CHECK (level IN (1, 2, 3)),
    rate_bps INTEGER NOT NULL,
    reward_amount INTEGER NOT NULL,
    ledger_id INTEGER,
    created_at INTEGER NOT NULL,
    UNIQUE (deposit_id, level)
  );
  CREATE INDEX IF NOT EXISTS referral_rebate_beneficiary ON referral_rebates(beneficiary_user_id, id DESC);
`;

const SETTING_DEFAULTS = Object.freeze({
  withdrawal_fee_bps: 200,
  referral_level1_bps: 100,
  referral_level2_bps: 10,
  referral_level3_bps: 1,
});

export const SUPPORTED_CURRENCIES = Object.freeze(['USD', 'EUR', 'CNY', 'JPY', 'GBP', 'HKD']);
export const SUPPORTED_AVATARS = Object.freeze(Array.from({ length: 8 }, (_, index) => `avatar-${index + 1}`));

export function initAccount(db) {
  db.exec(ACCOUNT_SCHEMA);
  const now = Date.now();
  const insert = db.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
  );
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) insert.run(key, String(value), now);
}

function numericSetting(db, key) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  const n = Number(row?.value ?? SETTING_DEFAULTS[key]);
  return Number.isFinite(n) ? n : SETTING_DEFAULTS[key];
}

export function getBusinessSettings(db) {
  const withdrawalFeeBps = numericSetting(db, 'withdrawal_fee_bps');
  const referralBps = {
    level1: numericSetting(db, 'referral_level1_bps'),
    level2: numericSetting(db, 'referral_level2_bps'),
    level3: numericSetting(db, 'referral_level3_bps'),
  };
  return {
    withdrawalFeeBps,
    referralBps,
    withdrawalFeePercent: withdrawalFeeBps / 100,
    referralPercent: {
      level1: referralBps.level1 / 100,
      level2: referralBps.level2 / 100,
      level3: referralBps.level3 / 100,
    },
    updatedAt: Math.max(
      ...db.prepare('SELECT updated_at FROM app_settings').all().map((row) => Number(row.updated_at) || 0),
      0,
    ),
  };
}

function percentBps(raw, label, maxPercent = 20) {
  if (raw === '' || raw === null || raw === undefined) {
    throw new AppError('INVALID_SETTING', `${label}不能为空`, 400);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > maxPercent) {
    throw new AppError('INVALID_SETTING', `${label}需在 0–${maxPercent}% 之间`, 400);
  }
  return Math.round(value * 100);
}

export function updateBusinessSettings(db, { admin, input = {}, req = null }) {
  const previous = getBusinessSettings(db);
  const withdrawalFeeBps = percentBps(input.withdrawalFeePercent ?? previous.withdrawalFeePercent, '提现手续费', 20);
  const rates = input.referralRates || {};
  const levels = [
    ['level1', rates.level1 ?? previous.referralPercent.level1],
    ['level2', rates.level2 ?? previous.referralPercent.level2],
    ['level3', rates.level3 ?? previous.referralPercent.level3],
  ];
  const referralBps = {};
  let totalReferral = 0;
  for (const [key, raw] of levels) {
    const bps = percentBps(raw, `${key === 'level1' ? '一代' : key === 'level2' ? '二代' : '三代'}返利比例`, 20);
    referralBps[key] = bps;
    totalReferral += bps;
  }
  if (totalReferral > 2000) {
    throw new AppError('INVALID_SETTING', '三级返利合计不能超过 20%', 400);
  }
  const now = Date.now();
  return withTransaction(db, () => {
    const update = db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    );
    update.run('withdrawal_fee_bps', String(withdrawalFeeBps), now);
    update.run('referral_level1_bps', String(referralBps.level1), now);
    update.run('referral_level2_bps', String(referralBps.level2), now);
    update.run('referral_level3_bps', String(referralBps.level3), now);
    recordAudit(db, {
      actor: admin,
      action: 'settings.updated',
      targetType: 'settings',
      targetId: 'business_rules',
      summary: '更新提现手续费与三级邀请返利规则',
      detail: {
        before: {
          withdrawalFeePercent: previous.withdrawalFeePercent,
          referralPercent: previous.referralPercent,
        },
        after: {
          withdrawalFeePercent: withdrawalFeeBps / 100,
          referralPercent: {
            level1: referralBps.level1 / 100,
            level2: referralBps.level2 / 100,
            level3: referralBps.level3 / 100,
          },
        },
      },
      req,
      createdAt: now,
    });
    return getBusinessSettings(db);
  });
}

export function updateUserPreferences(db, userId, input = {}) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) throw notFound('用户不存在');
  let displayName = row.display_name;
  if (input.displayName !== undefined) {
    displayName = String(input.displayName || '').trim();
    if (displayName.length < 1 || displayName.length > 24) {
      throw new AppError('INVALID_DISPLAY_NAME', '昵称长度需为 1–24 个字符', 400);
    }
  }
  let defaultCurrency = row.default_currency || 'USD';
  if (input.defaultCurrency !== undefined) {
    defaultCurrency = String(input.defaultCurrency || '').trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(defaultCurrency)) {
      throw new AppError('INVALID_CURRENCY', '请选择受支持的默认法币', 400);
    }
  }
  let avatar = row.avatar || 'avatar-1';
  if (input.avatar !== undefined) {
    avatar = String(input.avatar || '').trim();
    if (!SUPPORTED_AVATARS.includes(avatar)) {
      throw new AppError('INVALID_AVATAR', '请选择系统提供的头像', 400);
    }
  }
  db.prepare('UPDATE users SET display_name = ?, default_currency = ?, avatar = ? WHERE id = ?')
    .run(displayName, defaultCurrency, avatar, userId);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

export function changeAccountPassword(db, userId, { currentPassword, newPassword } = {}) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) throw notFound('用户不存在');
  if (typeof currentPassword !== 'string'
    || !verifyPassword(currentPassword, row.password_salt, row.password_hash)) {
    throw new AppError('INVALID_CURRENT_PASSWORD', '当前密码不正确', 400);
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 72) {
    throw new AppError('INVALID_PASSWORD', '新密码长度需为 8–72 位', 400);
  }
  if (newPassword === currentPassword) {
    throw new AppError('PASSWORD_UNCHANGED', '新密码不能与当前密码相同', 400);
  }
  const secret = hashPassword(newPassword);
  db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
    .run(secret.hash, secret.salt, userId);
  return { changed: true };
}

/* ----------------------------------------------------------------------- */
/* KYC                                                                     */
/* ----------------------------------------------------------------------- */

const KYC_COUNTRIES = new Set([
  'CN', 'HK', 'MO', 'TW', 'US', 'GB', 'CA', 'AU', 'NZ', 'SG', 'MY', 'JP', 'KR',
  'DE', 'FR', 'ES', 'IT', 'NL', 'CH', 'SE', 'AE', 'TH', 'VN', 'ID', 'PH', 'IN', 'BR', 'MX', 'OTHER',
]);

function cleanText(raw, label, min, max) {
  const value = String(raw || '').trim();
  if (value.length < min || value.length > max) {
    throw new AppError('BAD_REQUEST', `${label}长度需为 ${min}–${max} 个字符`, 400);
  }
  return value;
}

function cleanImage(raw, label, required = true) {
  const value = typeof raw === 'string' ? raw : '';
  if (!value) {
    if (required) throw new AppError('KYC_IMAGE_REQUIRED', `请上传${label}`, 400);
    return null;
  }
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(value)) {
    throw new AppError('INVALID_KYC_IMAGE', `${label}需为 JPG、PNG 或 WebP 图片`, 400);
  }
  if (value.length > 2_800_000) {
    throw new AppError('KYC_IMAGE_TOO_LARGE', `${label}过大，请压缩到 2 MB 以内`, 413);
  }
  return value;
}

function maskDocumentNumber(value) {
  const text = String(value || '');
  if (text.length <= 4) return '••••';
  return `${text.slice(0, 2)}${'•'.repeat(Math.max(3, text.length - 4))}${text.slice(-2)}`;
}

export function publicKycApplication(row, { includeImages = false, admin = false } = {}) {
  if (!row) return null;
  const out = {
    id: row.id,
    userId: row.user_id,
    level: row.level,
    status: row.status,
    fullName: row.full_name,
    country: row.country,
    documentType: row.document_type,
    documentNumber: admin ? row.document_number : maskDocumentNumber(row.document_number),
    reviewReason: row.review_reason || '',
    reviewedBy: row.reviewed_username || null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (admin) {
    out.username = row.username ?? undefined;
    out.displayName = row.display_name ?? undefined;
    out.userKycLevel = row.user_kyc_level ?? undefined;
  }
  if (includeImages) {
    out.documentFront = row.document_front;
    out.documentBack = row.document_back || null;
    out.selfie = row.selfie || null;
  }
  return out;
}

export function kycSummary(db, userId) {
  const user = db.prepare('SELECT kyc_level FROM users WHERE id = ?').get(userId);
  const latest = db.prepare(
    'SELECT * FROM kyc_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1',
  ).get(userId);
  return {
    level: Number(user?.kyc_level || 0),
    latest: latest ? publicKycApplication(latest) : null,
    history: db.prepare('SELECT * FROM kyc_applications WHERE user_id = ? ORDER BY id DESC LIMIT 8')
      .all(userId).map((row) => publicKycApplication(row)),
  };
}

export function submitKycApplication(db, userId, input = {}) {
  const level = Number(input.level);
  if (![1, 2].includes(level)) throw new AppError('INVALID_KYC_LEVEL', '请选择基础认证或高级认证', 400);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) throw notFound('用户不存在');
  const currentLevel = Number(user.kyc_level || 0);
  if (currentLevel >= level) {
    throw new AppError('KYC_ALREADY_VERIFIED', level === 1 ? '已完成基础认证' : '已完成高级认证', 409);
  }
  if (level === 2 && currentLevel < 1) {
    throw new AppError('KYC_LEVEL_REQUIRED', '请先通过基础认证，再提交高级认证', 409);
  }
  if (db.prepare("SELECT id FROM kyc_applications WHERE user_id = ? AND status = 'pending' LIMIT 1").get(userId)) {
    throw new AppError('KYC_PENDING', '已有一份认证申请正在审核，请勿重复提交', 409);
  }

  let fullName = '';
  let country = '';
  let documentType = '';
  let documentNumber = '';
  let documentFront;
  let documentBack = null;
  let selfie = null;

  if (level === 1) {
    fullName = cleanText(input.fullName, '姓名', 2, 80);
    country = String(input.country || '').trim().toUpperCase();
    documentType = String(input.documentType || '').trim().toLowerCase();
    documentNumber = cleanText(input.documentNumber, '证件号码', 4, 40).toUpperCase();
    if (!['CN', 'HK', 'MO', 'TW', 'US', 'GB', 'CA', 'AU', 'NZ', 'SG', 'MY', 'JP', 'KR', 'DE', 'FR', 'ES', 'IT', 'NL', 'CH', 'SE', 'AE', 'TH', 'VN', 'ID', 'PH', 'IN', 'BR', 'MX', 'OTHER'].includes(country)) {
      throw new AppError('INVALID_COUNTRY', '请选择证件签发国家或地区', 400);
    }
    if (!['id_card', 'passport'].includes(documentType)) {
      throw new AppError('INVALID_DOCUMENT_TYPE', '证件类型仅支持身份证或护照', 400);
    }
    if (!/^[A-Z0-9-]{4,40}$/.test(documentNumber)) {
      throw new AppError('INVALID_DOCUMENT_NUMBER', '证件号码格式不正确', 400);
    }
    documentFront = cleanImage(input.documentFront, '证件正面照片', true);
    documentBack = cleanImage(input.documentBack, documentType === 'id_card' ? '证件反面照片' : '证件背面照片', documentType === 'id_card');
  } else {
    const previous = db.prepare(
      `SELECT * FROM kyc_applications
        WHERE user_id = ? AND level = 1 AND status = 'approved'
        ORDER BY id DESC LIMIT 1`,
    ).get(userId);
    if (!previous) throw new AppError('KYC_LEVEL_REQUIRED', '请先通过基础认证', 409);
    fullName = previous.full_name;
    country = previous.country;
    documentType = previous.document_type;
    documentNumber = previous.document_number;
    documentFront = previous.document_front;
    documentBack = previous.document_back || null;
    selfie = cleanImage(input.selfie, '手持证件自拍照', true);
  }

  const now = Date.now();
  const inserted = db.prepare(
    `INSERT INTO kyc_applications
       (user_id, level, status, full_name, country, document_type, document_number,
        document_front, document_back, selfie, created_at, updated_at)
     VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(userId, level, fullName, country, documentType, documentNumber, documentFront, documentBack, selfie, now, now);
  return kycSummary(db, userId);
}

export function listKycForAdmin(db, { status = 'all', search = '', page = 1, pageSize = 12 } = {}) {
  const pageSizeSafe = Math.max(1, Math.min(50, Number(pageSize) || 12));
  const pageSafe = Math.max(1, Math.floor(Number(page) || 1));
  const where = [];
  const params = [];
  if (['pending', 'approved', 'rejected'].includes(status)) {
    where.push('k.status = ?');
    params.push(status);
  }
  const q = String(search || '').trim();
  if (q) {
    where.push('(u.username LIKE ? OR u.display_name LIKE ? OR k.full_name LIKE ? OR k.document_number LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(
    `SELECT COUNT(*) AS count FROM kyc_applications k JOIN users u ON u.id = k.user_id ${clause}`,
  ).get(...params).count;
  const rows = db.prepare(
    `SELECT k.*, u.username, u.display_name, u.kyc_level AS user_kyc_level
       FROM kyc_applications k JOIN users u ON u.id = k.user_id
       ${clause}
      ORDER BY CASE k.status WHEN 'pending' THEN 0 ELSE 1 END, k.id DESC
      LIMIT ? OFFSET ?`,
  ).all(...params, pageSizeSafe, (pageSafe - 1) * pageSizeSafe).map((row) => publicKycApplication(row, { admin: true }));
  return { items: rows, total, page: pageSafe, pageSize: pageSizeSafe, totalPages: Math.max(1, Math.ceil(total / pageSizeSafe)) };
}

export function getKycForAdmin(db, id) {
  const row = db.prepare(
    `SELECT k.*, u.username, u.display_name, u.kyc_level AS user_kyc_level
       FROM kyc_applications k JOIN users u ON u.id = k.user_id WHERE k.id = ?`,
  ).get(id);
  if (!row) throw notFound('认证申请不存在');
  return publicKycApplication(row, { admin: true, includeImages: true });
}

export function reviewKycApplication(db, { admin, id, decision: rawDecision, reason: rawReason, req = null }) {
  const decision = String(rawDecision || '').trim().toLowerCase();
  if (!['approve', 'reject'].includes(decision)) {
    throw new AppError('INVALID_DECISION', '审核结果只能是 approve 或 reject', 400);
  }
  const reason = String(rawReason || '').trim();
  if (decision === 'reject' && reason.length < 2) throw new AppError('REASON_REQUIRED', '请填写至少 2 个字符的驳回原因', 400);
  if (reason.length > 200) throw new AppError('REASON_TOO_LONG', '原因不能超过 200 个字符', 400);
  const now = Date.now();
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM kyc_applications WHERE id = ?').get(id);
    if (!row) throw notFound('认证申请不存在');
    if (row.status !== 'pending') throw new AppError('INVALID_STATE', '该认证申请已审核，不能重复处理', 409);
    if (decision === 'approve') {
      db.prepare('UPDATE users SET kyc_level = CASE WHEN kyc_level < ? THEN ? ELSE kyc_level END WHERE id = ?')
        .run(row.level, row.level, row.user_id);
    }
    db.prepare(
      `UPDATE kyc_applications
          SET status = ?, review_reason = ?, reviewed_by = ?, reviewed_username = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?`,
    ).run(decision === 'approve' ? 'approved' : 'rejected', reason, admin.id, admin.username, now, now, row.id);
    recordAudit(db, {
      actor: admin,
      action: decision === 'approve' ? 'kyc.approved' : 'kyc.rejected',
      targetType: 'kyc',
      targetId: row.id,
      summary: `${decision === 'approve' ? '通过' : '驳回'}用户 Lv${row.level} 身份认证申请`,
      detail: {
        kycId: row.id, userId: row.user_id, level: row.level,
        documentType: row.document_type, country: row.country, reason,
      },
      req,
      createdAt: now,
    });
    const updated = db.prepare(
      `SELECT k.*, u.username, u.display_name, u.kyc_level AS user_kyc_level
         FROM kyc_applications k JOIN users u ON u.id = k.user_id WHERE k.id = ?`,
    ).get(row.id);
    return publicKycApplication(updated, { admin: true });
  });
}

/* ----------------------------------------------------------------------- */
/* Bank cards                                                              */
/* ----------------------------------------------------------------------- */

function luhnValid(digits) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

function cardBrand(num) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  if (/^62/.test(num)) return 'UnionPay';
  return 'Bank card';
}

export function publicBankCard(row) {
  return {
    id: row.id,
    brand: row.brand,
    cardholder: row.cardholder,
    last4: row.card_last4,
    maskedNumber: `${row.brand} •••• ${row.card_last4}`,
    expiryMonth: row.expiry_month,
    expiryYear: row.expiry_year,
    country: row.country || '',
    createdAt: row.created_at,
  };
}

export function listBankCards(db, userId) {
  return db.prepare('SELECT * FROM bank_cards WHERE user_id = ? ORDER BY id DESC')
    .all(userId).map(publicBankCard);
}

export function createBankCard(db, userId, input = {}) {
  const account = db.prepare('SELECT kyc_level FROM users WHERE id = ?').get(userId);
  if (Number(account?.kyc_level || 0) < 1) {
    throw new AppError('KYC_REQUIRED', '请先完成基础实名认证，再绑定银行卡', 403);
  }
  const number = String(input.cardNumber || '').replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(number) || !luhnValid(number)) {
    throw new AppError('INVALID_CARD_NUMBER', '银行卡号不正确，请核对后重新输入', 400);
  }
  const cardholder = cleanText(input.cardholder, '持卡人姓名', 2, 60);
  const expiryMonth = Number(input.expiryMonth);
  const expiryYear = Number(input.expiryYear);
  if (!Number.isInteger(expiryMonth) || expiryMonth < 1 || expiryMonth > 12) {
    throw new AppError('INVALID_EXPIRY', '请输入有效的有效期月份', 400);
  }
  if (!Number.isInteger(expiryYear) || expiryYear < 2020 || expiryYear > 2099) {
    throw new AppError('INVALID_EXPIRY', '请输入有效的有效期年份', 400);
  }
  const nowDate = new Date();
  if (expiryYear < nowDate.getFullYear() || (expiryYear === nowDate.getFullYear() && expiryMonth < nowDate.getMonth() + 1)) {
    throw new AppError('CARD_EXPIRED', '银行卡已过期', 400);
  }
  const country = String(input.country || '').trim().toUpperCase().slice(0, 30);
  const existing = db.prepare('SELECT id FROM bank_cards WHERE user_id = ? AND card_number = ?').get(userId, number);
  if (existing) throw new AppError('BANK_CARD_EXISTS', '该银行卡已绑定', 409);
  const brand = cardBrand(number);
  const result = db.prepare(
    `INSERT INTO bank_cards
       (user_id, brand, cardholder, card_number, card_last4, expiry_month, expiry_year, country, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(userId, brand, cardholder, number, number.slice(-4), expiryMonth, expiryYear, country, Date.now());
  return publicBankCard(db.prepare('SELECT * FROM bank_cards WHERE id = ?').get(Number(result.lastInsertRowid)));
}

export function deleteBankCard(db, userId, id) {
  const row = db.prepare('SELECT * FROM bank_cards WHERE id = ? AND user_id = ?').get(id, userId);
  if (!row) throw notFound('银行卡不存在');
  const used = db.prepare(
    "SELECT id FROM withdrawal_orders WHERE user_id = ? AND method = 'bank' AND payout_id = ? AND status IN ('pending', 'reviewed') LIMIT 1",
  ).get(userId, id);
  if (used) throw new AppError('BANK_CARD_IN_USE', '该银行卡有正在处理的提现申请，暂不能解绑', 409);
  db.prepare('DELETE FROM bank_cards WHERE id = ?').run(id);
  return { deleted: true };
}

/* ----------------------------------------------------------------------- */
/* Referral graph and team view                                            */
/* ----------------------------------------------------------------------- */

export function creditReferralBonuses(db, { userId, depositId, amount, now = Date.now() }) {
  const rates = getBusinessSettings(db).referralBps;
  let current = db.prepare('SELECT referred_by FROM users WHERE id = ?').get(userId)?.referred_by;
  const source = db.prepare('SELECT username FROM users WHERE id = ?').get(userId);
  let paid = 0;
  for (let level = 1; level <= 3 && current; level += 1) {
    const beneficiary = db.prepare('SELECT id, username, referred_by FROM users WHERE id = ?').get(current);
    if (!beneficiary) break;
    const bps = Number(rates[`level${level}`] || 0);
    if (bps > 0 && amount > 0) {
      const reward = Number((BigInt(amount) * BigInt(bps)) / 10_000n);
      if (reward > 0) {
        const inserted = db.prepare(
          `INSERT OR IGNORE INTO referral_rebates
             (deposit_id, beneficiary_user_id, source_user_id, level, rate_bps, reward_amount, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(depositId, beneficiary.id, userId, level, bps, reward, now);
        if (inserted.changes > 0) {
          changeBalance(db, beneficiary.id, 'USDT', reward, 0);
          const after = getBalance(db, beneficiary.id, 'USDT').available;
          const ledgerId = writeLedger(db, {
            userId: beneficiary.id,
            asset: 'USDT',
            kind: 'referral_rebate',
            amount: reward,
            balanceAfter: after,
            refId: depositId,
            note: `${['', '一代直推', '二代团队', '三代团队'][level]}充值返利 · 来自 @${source?.username || 'member'}`,
            createdAt: now,
          });
          db.prepare('UPDATE referral_rebates SET ledger_id = ? WHERE id = ?')
            .run(ledgerId, Number(inserted.lastInsertRowid));
          paid += 1;
        }
      }
    }
    current = beneficiary.referred_by;
  }
  return { paid };
}

function referralStatsFor(db, userId) {
  const row = db.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN level = 1 THEN reward_amount ELSE 0 END), 0) AS direct_reward,
       COALESCE(SUM(reward_amount), 0) AS total_reward,
       COUNT(*) AS records
     FROM referral_rebates WHERE beneficiary_user_id = ?`,
  ).get(userId);
  const records = db.prepare(
    `SELECT r.id, r.deposit_id, r.level, r.rate_bps, r.reward_amount, r.created_at,
            u.username AS from_username, d.amount AS deposit_amount
       FROM referral_rebates r
       JOIN users u ON u.id = r.source_user_id
       JOIN deposit_orders d ON d.id = r.deposit_id
      WHERE r.beneficiary_user_id = ?
      ORDER BY r.id DESC
      LIMIT 30`,
  ).all(userId).map((item) => ({
    id: item.id,
    depositId: item.deposit_id,
    level: item.level,
    ratePercent: item.rate_bps / 100,
    reward: fromUnits(Number(item.reward_amount || 0)),
    depositAmount: fromUnits(Number(item.deposit_amount || 0)),
    fromUsername: item.from_username,
    createdAt: item.created_at,
  }));
  return {
    directReward: fromUnits(Number(row.direct_reward || 0)),
    totalReward: fromUnits(Number(row.total_reward || 0)),
    recordCount: Number(row.records || 0),
    records,
  };
}

export function teamOverview(db, userId) {
  const me = db.prepare('SELECT id, referral_code FROM users WHERE id = ?').get(userId);
  if (!me) throw notFound('用户不存在');
  let frontier = [userId];
  const levels = [];
  const seen = new Set([userId]);
  for (let depth = 1; depth <= 3; depth += 1) {
    if (!frontier.length) {
      levels.push({ level: depth, count: 0, totalDeposit: 0, totalWithdrawal: 0, members: [] });
      continue;
    }
    const marks = frontier.map(() => '?').join(',');
    const rows = db.prepare(
      `SELECT u.id, u.username, u.display_name, u.created_at, u.kyc_level,
              COALESCE((SELECT SUM(amount) FROM deposit_orders WHERE user_id = u.id AND status = 'approved'), 0) AS total_deposit,
              COALESCE((SELECT SUM(amount) FROM withdrawal_orders WHERE user_id = u.id AND status = 'paid'), 0) AS total_withdrawal
         FROM users u
        WHERE u.referred_by IN (${marks}) AND u.id NOT IN (${frontier.map(() => '?').join(',')})
        ORDER BY u.id DESC`,
    ).all(...frontier, ...frontier).filter((row) => !seen.has(row.id));
    rows.forEach((row) => seen.add(row.id));
    const members = rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      kycLevel: Number(row.kyc_level || 0),
      joinedAt: row.created_at,
      totalDeposit: fromUnits(Number(row.total_deposit || 0)),
      totalWithdrawal: fromUnits(Number(row.total_withdrawal || 0)),
    }));
    const totalDepositUnits = rows.reduce((sum, row) => sum + Number(row.total_deposit || 0), 0);
    const totalWithdrawalUnits = rows.reduce((sum, row) => sum + Number(row.total_withdrawal || 0), 0);
    levels.push({
      level: depth,
      count: rows.length,
      totalDeposit: fromUnits(totalDepositUnits),
      totalWithdrawal: fromUnits(totalWithdrawalUnits),
      members,
    });
    frontier = rows.map((row) => row.id);
  }
  const reward = referralStatsFor(db, userId);
  const rates = getBusinessSettings(db).referralPercent;
  const stats = levels.reduce((acc, item) => ({
    count: acc.count + item.count,
    totalDeposit: acc.totalDeposit + item.totalDeposit,
    totalWithdrawal: acc.totalWithdrawal + item.totalWithdrawal,
  }), { count: 0, totalDeposit: 0, totalWithdrawal: 0 });
  return {
    referralCode: me.referral_code || '',
    rates,
    levels,
    rewards: reward,
    summary: {
      totalMembers: stats.count,
      totalDeposit: Number(stats.totalDeposit.toFixed(2)),
      totalWithdrawal: Number(stats.totalWithdrawal.toFixed(2)),
      totalReward: reward.totalReward,
    },
    notice: '返利按受邀成员经确认的充值金额计算，逐级计入可用 USDT。',
  };
}

export function accountOverview(db, userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) throw notFound('用户不存在');
  return {
    settings: getBusinessSettings(db),
    vip: vipSummary(db, userId),
    kyc: kycSummary(db, userId),
    bankCards: listBankCards(db, userId),
    team: {
      referralCode: user.referral_code || '',
      directMembers: db.prepare('SELECT COUNT(*) AS count FROM users WHERE referred_by = ?').get(userId).count,
      reward: referralStatsFor(db, userId),
    },
  };
}
