import { randomBytes } from 'node:crypto';
import { AppError, notFound } from './errors.js';
import { fromUnits, toUnits } from './money.js';
import {
  changeBalance,
  getBalance,
  withTransaction,
  writeLedger,
} from './db.js';
import { recordAudit } from './admin.js';
import { creditReferralBonuses, getBusinessSettings } from './account.js';
import { vipSummary } from './vip.js';

/**
 * Sandbox funding operations.
 *
 * These records intentionally live only on this machine. No blockchain RPC,
 * payment processor, exchange account or real custody is connected here. The
 * "network" addresses are fixed demo addresses and every balance movement is
 * a local ledger entry.
 */
export const FUNDING_NETWORKS = Object.freeze({
  TRC20: Object.freeze({
    network: 'TRC20',
    asset: 'USDT',
    label: 'Tether USDT · TRON',
    chain: 'TRON',
    depositAddress: 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE',
    confirmations: 19,
  }),
  ERC20: Object.freeze({
    network: 'ERC20',
    asset: 'USDT',
    label: 'Tether USDT · Ethereum',
    chain: 'Ethereum',
    depositAddress: '0x52908400098527886E0F7030069857D2E4169EE7',
    confirmations: 12,
  }),
});

export const FUNDING_LIMITS = Object.freeze({
  depositMin: 20,
  depositMax: 500_000,
  withdrawalMin: 20,
  withdrawalMax: 100_000,
  withdrawalFee: 1,
  dualReviewThreshold: 1_000,
  maxAddresses: 10,
});

export const FUNDING_SCHEMA = `
  CREATE TABLE IF NOT EXISTS user_addresses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    asset TEXT NOT NULL DEFAULT 'USDT',
    network TEXT NOT NULL CHECK (network IN ('TRC20', 'ERC20')),
    address TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, asset, network, address)
  );
  CREATE INDEX IF NOT EXISTS user_addresses_user ON user_addresses(user_id, id DESC);

  CREATE TABLE IF NOT EXISTS deposit_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network TEXT NOT NULL CHECK (network IN ('TRC20', 'ERC20')),
    address TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    tx_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    review_reason TEXT,
    reviewed_by INTEGER REFERENCES admin_users(id),
    reviewed_username TEXT,
    reviewed_at INTEGER,
    ledger_id INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deposit_orders_user ON deposit_orders(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS deposit_orders_status ON deposit_orders(status, id DESC);

  CREATE TABLE IF NOT EXISTS withdrawal_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network TEXT NOT NULL CHECK (network IN ('TRC20', 'ERC20', 'BANK')),
    method TEXT NOT NULL DEFAULT 'wallet' CHECK (method IN ('wallet', 'bank')),
    payout_id INTEGER,
    address TEXT NOT NULL,
    address_label TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL CHECK (amount > 0),
    fee INTEGER NOT NULL CHECK (fee >= 0),
    net_amount INTEGER NOT NULL CHECK (net_amount > 0),
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'reviewed', 'paid', 'rejected', 'cancelled')),
    review_reason TEXT,
    reviewed_by INTEGER REFERENCES admin_users(id),
    reviewed_username TEXT,
    reviewed_at INTEGER,
    paid_by INTEGER REFERENCES admin_users(id),
    paid_username TEXT,
    paid_at INTEGER,
    tx_hash TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS withdrawal_orders_user ON withdrawal_orders(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS withdrawal_orders_status ON withdrawal_orders(status, id DESC);
`;

export function initFunding(db) {
  db.exec(FUNDING_SCHEMA);
  const tableSql = db.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'withdrawal_orders'",
  ).get()?.sql || '';
  const columns = new Set(db.prepare('PRAGMA table_info(withdrawal_orders)').all().map((row) => row.name));
  if (!tableSql.includes("'BANK'") || !columns.has('method') || !columns.has('payout_id')) {
    // Preserve all historical rows while widening the network enum for bank payouts.
    const legacyRows = db.prepare('SELECT * FROM withdrawal_orders').all();
    withTransaction(db, () => {
      db.exec('DROP TABLE withdrawal_orders');
      db.exec(FUNDING_SCHEMA);
      const insert = db.prepare(
        `INSERT INTO withdrawal_orders
           (id, reference, user_id, network, address, address_label, amount, fee, net_amount,
            status, review_reason, reviewed_by, reviewed_username, reviewed_at,
            paid_by, paid_username, paid_at, tx_hash, created_at, method, payout_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'wallet', NULL)`,
      );
      for (const row of legacyRows) {
        insert.run(
          row.id, row.reference, row.user_id, row.network, row.address, row.address_label || '',
          row.amount, row.fee, row.net_amount, row.status, row.review_reason ?? null,
          row.reviewed_by ?? null, row.reviewed_username ?? null, row.reviewed_at ?? null,
          row.paid_by ?? null, row.paid_username ?? null, row.paid_at ?? null,
          row.tx_hash ?? null, row.created_at,
        );
      }
    });
  }
}

export function fundingRules(config = {}, db = null) {
  const dualReviewThreshold = Number(config.fundingDualReviewThreshold ?? FUNDING_LIMITS.dualReviewThreshold);
  const legacy = Boolean(config.legacyFixtures);
  const settings = db && !legacy ? getBusinessSettings(db) : null;
  const withdrawalFee = legacy
    ? Number(config.fundingWithdrawalFee ?? FUNDING_LIMITS.withdrawalFee)
    : (settings?.withdrawalFeePercent ?? 2);
  return {
    depositMin: FUNDING_LIMITS.depositMin,
    depositMax: FUNDING_LIMITS.depositMax,
    withdrawalMin: FUNDING_LIMITS.withdrawalMin,
    withdrawalMax: FUNDING_LIMITS.withdrawalMax,
    withdrawalFee: Number.isFinite(withdrawalFee) ? withdrawalFee : FUNDING_LIMITS.withdrawalFee,
    withdrawalFeePercent: legacy ? null : (settings?.withdrawalFeePercent ?? 2),
    dualReviewThreshold: Number.isFinite(dualReviewThreshold) ? dualReviewThreshold : FUNDING_LIMITS.dualReviewThreshold,
    maxAddresses: FUNDING_LIMITS.maxAddresses,
  };
}

function networkOf(raw) {
  const key = String(raw || '').trim().toUpperCase();
  if (!FUNDING_NETWORKS[key]) {
    throw new AppError('INVALID_NETWORK', '仅支持 USDT-TRC20 或 USDT-ERC20 网络', 400);
  }
  return FUNDING_NETWORKS[key];
}

export function validAddress(network, raw) {
  const address = String(raw || '').trim();
  if (network === 'TRC20' && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return address;
  if (network === 'ERC20' && /^0x[0-9a-fA-F]{40}$/.test(address)) return address;
  throw new AppError(
    'INVALID_ADDRESS',
    network === 'TRC20' ? 'TRC20 地址应为 T 开头的 34 位 Base58 地址' : 'ERC20 地址应为 0x 开头的 42 位十六进制地址',
    400,
  );
}

function amountUnits(raw, label, min, max) {
  let units;
  try {
    units = toUnits(raw, label);
  } catch (error) {
    throw new AppError('INVALID_AMOUNT', error.message, 400);
  }
  if (units < toUnits(String(min)) || units > toUnits(String(max))) {
    throw new AppError('AMOUNT_OUT_OF_RANGE', `${label}需在 ${min}–${max} USDT 之间`, 400);
  }
  return units;
}

function cleanReason(raw, required = false, fallback = '') {
  const reason = String(raw || '').trim();
  if (required && reason.length < 2) {
    throw new AppError('REASON_REQUIRED', '请填写至少 2 个字符的原因', 400);
  }
  if (reason.length > 160) throw new AppError('REASON_TOO_LONG', '原因不能超过 160 个字符', 400);
  return reason || fallback;
}

function cleanLabel(raw) {
  return String(raw || '').trim().slice(0, 24);
}

function randomReference(prefix) {
  return `${prefix}-${randomBytes(5).toString('hex').toUpperCase()}`;
}

function normalizeTxHash(network, raw) {
  const value = String(raw || '').trim();
  const stripped = value.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{16,96}$/.test(stripped)) {
    throw new AppError('INVALID_TX_HASH', '交易哈希应为 16–96 位十六进制字符', 400);
  }
  return network === 'ERC20' ? `0x${stripped.toLowerCase()}` : stripped.toLowerCase();
}

export function publicAddress(row) {
  return {
    id: row.id,
    asset: row.asset,
    network: row.network,
    address: row.address,
    label: row.label || '',
    createdAt: row.created_at,
  };
}

export function listAddresses(db, userId) {
  return db.prepare(
    'SELECT * FROM user_addresses WHERE user_id = ? ORDER BY id DESC',
  ).all(userId).map(publicAddress);
}

export function createAddress(db, userId, { network: rawNetwork, address: rawAddress, label } = {}, config = {}) {
  if (!config.legacyFixtures) {
    const user = db.prepare('SELECT kyc_level FROM users WHERE id = ?').get(userId);
    if (Number(user?.kyc_level || 0) < 1) {
      throw new AppError('KYC_REQUIRED', '请先完成基础实名认证，再绑定提现地址', 403);
    }
  }
  const net = networkOf(rawNetwork);
  const address = validAddress(net.network, rawAddress);
  const cleanLabelText = cleanLabel(label);
  const count = db.prepare('SELECT COUNT(*) AS count FROM user_addresses WHERE user_id = ?').get(userId).count;
  if (count >= FUNDING_LIMITS.maxAddresses) {
    throw new AppError('ADDRESS_LIMIT', `最多保存 ${FUNDING_LIMITS.maxAddresses} 个提现地址`, 409);
  }
  const existing = db.prepare(
    'SELECT id FROM user_addresses WHERE user_id = ? AND asset = ? AND network = ? AND address = ?',
  ).get(userId, net.asset, net.network, address);
  if (existing) throw new AppError('ADDRESS_EXISTS', '该地址已在地址簿中', 409);
  const result = db.prepare(
    `INSERT INTO user_addresses (user_id, asset, network, address, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(userId, net.asset, net.network, address, cleanLabelText, Date.now());
  return publicAddress(db.prepare('SELECT * FROM user_addresses WHERE id = ?').get(Number(result.lastInsertRowid)));
}

export function deleteAddress(db, userId, addressId) {
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM user_addresses WHERE id = ? AND user_id = ?').get(addressId, userId);
    if (!row) throw notFound('地址不存在');
    const used = db.prepare(
      `SELECT id FROM withdrawal_orders
        WHERE user_id = ? AND network = ? AND address = ? AND status IN ('pending', 'reviewed')
        LIMIT 1`,
    ).get(userId, row.network, row.address);
    if (used) throw new AppError('ADDRESS_IN_USE', '该地址有正在审核的提现单，暂不能删除', 409);
    db.prepare('DELETE FROM user_addresses WHERE id = ?').run(addressId);
    return { deleted: true };
  });
}

export function publicDeposit(row) {
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    username: row.username ?? undefined,
    displayName: row.display_name ?? undefined,
    network: row.network,
    address: row.address,
    amount: fromUnits(row.amount),
    txHash: row.tx_hash,
    source: row.source || 'manual',
    chainTxHash: row.chain_tx_hash || null,
    confirmations: Number(row.confirmations || 0),
    blockNumber: row.block_number ?? null,
    creditedAt: row.credited_at ?? null,
    status: row.status,
    reviewReason: row.review_reason || '',
    reviewedBy: row.reviewed_username || null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at,
  };
}

export function publicWithdrawal(row) {
  return {
    id: row.id,
    reference: row.reference,
    userId: row.user_id,
    username: row.username ?? undefined,
    displayName: row.display_name ?? undefined,
    method: row.method || 'wallet',
    payoutId: row.payout_id ?? null,
    network: row.network,
    address: row.address,
    addressLabel: row.address_label || '',
    amount: fromUnits(row.amount),
    fee: fromUnits(row.fee),
    netAmount: fromUnits(row.net_amount),
    status: row.status,
    reviewReason: row.review_reason || '',
    reviewedBy: row.reviewed_username || null,
    reviewedAt: row.reviewed_at ?? null,
    paidBy: row.paid_username || null,
    paidAt: row.paid_at ?? null,
    txHash: row.tx_hash || null,
    chainStatus: row.chain_status || null,
    confirmations: Number(row.confirmations || 0),
    broadcastAt: row.broadcast_at ?? null,
    confirmedAt: row.confirmed_at ?? null,
    lastError: row.last_error || null,
    createdAt: row.created_at,
  };
}

export function fundingNetworks(config = {}, db = null) {
  const rules = fundingRules(config, db);
  return Object.values(FUNDING_NETWORKS).map((net) => ({
    network: net.network,
    asset: net.asset,
    label: net.label,
    chain: net.chain,
    depositAddress: net.depositAddress,
    confirmations: net.confirmations,
    minDeposit: rules.depositMin,
    minWithdrawal: rules.withdrawalMin,
    withdrawalFee: rules.withdrawalFee,
  }));
}

export function fundingOverview(db, userId, config = {}, walletService = null) {
  const balance = getBalance(db, userId, 'USDT');
  const vip = vipSummary(db, userId);
  const rules = fundingRules(config, db);
  rules.withdrawalMax = vip.withdrawalLimit;
  const deposits = db.prepare(
    'SELECT * FROM deposit_orders WHERE user_id = ? ORDER BY id DESC LIMIT 30',
  ).all(userId).map(publicDeposit);
  const withdrawals = db.prepare(
    'SELECT * FROM withdrawal_orders WHERE user_id = ? ORDER BY id DESC LIMIT 30',
  ).all(userId).map(publicWithdrawal);
  const overview = {
    rules,
    vip,
    networks: fundingNetworks(config, db),
    balance: {
      asset: 'USDT',
      available: fromUnits(balance.available),
      locked: fromUnits(balance.locked),
      total: fromUnits(balance.available + balance.locked),
    },
    addresses: listAddresses(db, userId),
    deposits,
    withdrawals,
    pendingDeposits: deposits.filter((item) => item.status === 'pending').length,
    pendingWithdrawals: withdrawals.filter((item) => ['pending', 'reviewed'].includes(item.status)).length,
    sandboxNotice: config.legacyFixtures ? '账本演示模式：不进行链上广播。' : null,
  };
  return walletService?.enabled ? walletService.decorateOverview(overview, userId) : overview;
}

export function submitDeposit(db, userId, { network: rawNetwork, amount: rawAmount, txHash: rawTx } = {}, config = {}) {
  if (!config.legacyFixtures && config.walletMode !== 'ledger') {
    throw new AppError(
      'DEPOSIT_BY_CHAIN_TRANSFER',
      '充值请直接向您的个人 USDT 充值地址转账，系统确认链上到账后自动入账。',
      409,
    );
  }
  const net = networkOf(rawNetwork);
  const rules = FUNDING_LIMITS;
  const amount = amountUnits(rawAmount, '充值金额', rules.depositMin, rules.depositMax);
  const txHash = normalizeTxHash(net.network, rawTx);
  return withTransaction(db, () => {
    const duplicate = db.prepare('SELECT id FROM deposit_orders WHERE tx_hash = ?').get(txHash);
    if (duplicate) throw new AppError('DEPOSIT_TX_DUPLICATE', '该交易哈希已提交过，不能重复入账', 409);
    const reference = randomReference('DEP');
    const now = Date.now();
    const result = db.prepare(
      `INSERT INTO deposit_orders
         (reference, user_id, network, address, amount, tx_hash, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
    ).run(reference, userId, net.network, net.depositAddress, amount, txHash, now);
    return publicDeposit(db.prepare('SELECT * FROM deposit_orders WHERE id = ?').get(Number(result.lastInsertRowid)));
  });
}

export function listDepositsForAdmin(db, { status = 'all', search = '', page = 1, pageSize = 12 } = {}) {
  const pageSizeSafe = Math.max(1, Math.min(50, Number(pageSize) || 12));
  const pageSafe = Math.max(1, Math.floor(Number(page) || 1));
  const where = [];
  const params = [];
  if (['pending', 'approved', 'rejected'].includes(status)) {
    where.push('d.status = ?');
    params.push(status);
  }
  const q = String(search || '').trim();
  if (q) {
    where.push('(d.reference LIKE ? OR d.tx_hash LIKE ? OR u.username LIKE ? OR d.network LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(
    `SELECT COUNT(*) AS count FROM deposit_orders d JOIN users u ON u.id = d.user_id ${clause}`,
  ).get(...params).count;
  const rows = db.prepare(
    `SELECT d.*, u.username, u.display_name
       FROM deposit_orders d JOIN users u ON u.id = d.user_id
       ${clause}
      ORDER BY CASE d.status WHEN 'pending' THEN 0 ELSE 1 END, d.id DESC
      LIMIT ? OFFSET ?`,
  ).all(...params, pageSizeSafe, (pageSafe - 1) * pageSizeSafe).map(publicDeposit);
  return { items: rows, total, page: pageSafe, pageSize: pageSizeSafe, totalPages: Math.max(1, Math.ceil(total / pageSizeSafe)) };
}

export function listWithdrawalsForAdmin(db, { status = 'all', search = '', page = 1, pageSize = 12 } = {}) {
  const pageSizeSafe = Math.max(1, Math.min(50, Number(pageSize) || 12));
  const pageSafe = Math.max(1, Math.floor(Number(page) || 1));
  const where = [];
  const params = [];
  if (['pending', 'reviewed', 'paid', 'rejected', 'cancelled'].includes(status)) {
    where.push('w.status = ?');
    params.push(status);
  }
  const q = String(search || '').trim();
  if (q) {
    where.push('(w.reference LIKE ? OR w.address LIKE ? OR u.username LIKE ? OR w.network LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(
    `SELECT COUNT(*) AS count FROM withdrawal_orders w JOIN users u ON u.id = w.user_id ${clause}`,
  ).get(...params).count;
  const rows = db.prepare(
    `SELECT w.*, u.username, u.display_name
       FROM withdrawal_orders w JOIN users u ON u.id = w.user_id
       ${clause}
      ORDER BY CASE w.status WHEN 'pending' THEN 0 WHEN 'reviewed' THEN 1 ELSE 2 END, w.id DESC
      LIMIT ? OFFSET ?`,
  ).all(...params, pageSizeSafe, (pageSafe - 1) * pageSizeSafe).map(publicWithdrawal);
  return { items: rows, total, page: pageSafe, pageSize: pageSizeSafe, totalPages: Math.max(1, Math.ceil(total / pageSizeSafe)) };
}

function requireDecision(raw) {
  const decision = String(raw || '').trim().toLowerCase();
  if (!['approve', 'reject'].includes(decision)) {
    throw new AppError('INVALID_DECISION', '审核结果只能是 approve 或 reject', 400);
  }
  return decision;
}

function adminDepositRow(db, id) {
  const row = db.prepare(
    `SELECT d.*, u.username, u.display_name
       FROM deposit_orders d JOIN users u ON u.id = d.user_id WHERE d.id = ?`,
  ).get(id);
  if (!row) throw notFound('充值单不存在');
  return row;
}

function adminWithdrawalRow(db, id) {
  const row = db.prepare(
    `SELECT w.*, u.username, u.display_name
       FROM withdrawal_orders w JOIN users u ON u.id = w.user_id WHERE w.id = ?`,
  ).get(id);
  if (!row) throw notFound('提现单不存在');
  return row;
}

export function reviewDeposit(db, { admin, id, decision: rawDecision, reason: rawReason, req = null }) {
  const decision = requireDecision(rawDecision);
  const reason = cleanReason(rawReason, decision === 'reject', decision === 'approve' ? '充值资料核验通过' : '');
  const now = Date.now();
  return withTransaction(db, () => {
    const row = adminDepositRow(db, id);
    if (row.status !== 'pending') {
      throw new AppError('INVALID_STATE', '该充值单已处理，不能重复审核', 409);
    }
    let ledgerId = null;
    if (decision === 'approve') {
      changeBalance(db, row.user_id, 'USDT', row.amount, 0);
      const balance = getBalance(db, row.user_id, 'USDT').available;
      ledgerId = writeLedger(db, {
        userId: row.user_id,
        asset: 'USDT',
        kind: 'deposit',
        amount: row.amount,
        balanceAfter: balance,
        refId: row.id,
        note: `充值审核通过 · ${row.network} · ${row.tx_hash.slice(0, 12)}…`,
        createdAt: now,
      });
      // Direct / second / third level rewards are paid from the same approved
      // deposit in this transaction and stay idempotent by (deposit, level).
      creditReferralBonuses(db, { userId: row.user_id, depositId: row.id, amount: row.amount, now });
    }
    db.prepare(
      `UPDATE deposit_orders
          SET status = ?, review_reason = ?, reviewed_by = ?, reviewed_username = ?, reviewed_at = ?, ledger_id = ?
        WHERE id = ?`,
    ).run(decision === 'approve' ? 'approved' : 'rejected', reason, admin.id, admin.username, now, ledgerId, row.id);
    recordAudit(db, {
      actor: admin,
      action: decision === 'approve' ? 'deposit.approved' : 'deposit.rejected',
      targetType: 'deposit',
      targetId: row.id,
      summary: `${decision === 'approve' ? '通过' : '驳回'}用户充值单 ${row.reference}`,
      detail: {
        reference: row.reference,
        userId: row.user_id,
        username: row.username,
        amount: fromUnits(row.amount),
        network: row.network,
        reason,
      },
      req,
      createdAt: now,
    });
    return publicDeposit(adminDepositRow(db, row.id));
  });
}

export function submitWithdrawal(db, userId, { addressId, bankCardId, method: rawMethod, amount: rawAmount } = {}, config = {}) {
  const rules = fundingRules(config, db);
  const vip = vipSummary(db, userId);
  const legacy = Boolean(config.legacyFixtures);
  if (!legacy) {
    const user = db.prepare('SELECT kyc_level FROM users WHERE id = ?').get(userId);
    if (Number(user?.kyc_level || 0) < 1) {
      throw new AppError('KYC_REQUIRED', '提现前请先完成基础实名认证', 403);
    }
  }
  const method = rawMethod === 'bank' ? 'bank' : (rawMethod === 'wallet' || !rawMethod ? 'wallet' : null);
  if (!method) throw new AppError('INVALID_PAYOUT_METHOD', '提现方式仅支持钱包地址或银行卡', 400);
  let destination;
  if (method === 'wallet') {
    const id = Number(addressId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '请选择绑定地址', 400);
    const addressRow = db.prepare('SELECT * FROM user_addresses WHERE id = ? AND user_id = ?').get(id, userId);
    if (!addressRow) throw new AppError('ADDRESS_NOT_FOUND', '提现只能转入本人地址簿中的已绑定地址', 400);
    destination = {
      network: networkOf(addressRow.network).network,
      address: addressRow.address,
      label: addressRow.label || '',
      payoutId: addressRow.id,
    };
  } else {
    if (config.walletMode === 'onchain') {
      throw new AppError('PAYOUT_METHOD_UNAVAILABLE', '当前仅支持 USDT 链上钱包提现，银行卡出金通道尚未接入。', 400);
    }
    const id = Number(bankCardId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '请选择已绑定的银行卡', 400);
    const card = db.prepare('SELECT * FROM bank_cards WHERE id = ? AND user_id = ?').get(id, userId);
    if (!card) throw new AppError('BANK_CARD_NOT_FOUND', '请选择本人已绑定的银行卡', 400);
    destination = {
      network: 'BANK',
      address: `${card.brand} •••• ${card.card_last4}`,
      label: card.cardholder,
      payoutId: card.id,
    };
  }
  const amount = amountUnits(rawAmount, '提现金额', rules.withdrawalMin, vip.withdrawalLimit);
  const fee = legacy
    ? toUnits(String(rules.withdrawalFee))
    : Number((BigInt(amount) * BigInt(getBusinessSettings(db).withdrawalFeeBps)) / 10_000n);
  if (amount <= fee) throw new AppError('AMOUNT_TOO_SMALL', '提现金额必须大于手续费', 400);
  const netAmount = amount - fee;
  if (config.walletMode === 'onchain' && BigInt(netAmount) % 100n !== 0n) {
    throw new AppError('AMOUNT_PRECISION', 'USDT 链上转账最多支持 6 位小数，请输入调整后可达该精度的金额。', 400);
  }
  const reference = randomReference('WDL');
  const now = Date.now();
  return withTransaction(db, () => {
    const before = getBalance(db, userId, 'USDT');
    if (before.available < amount) {
      throw new AppError('INSUFFICIENT_BALANCE', '可用 USDT 不足，无法提交提现', 409);
    }
    const inserted = db.prepare(
      `INSERT INTO withdrawal_orders
         (reference, user_id, network, address, address_label, amount, fee, net_amount, status, created_at, method, payout_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    ).run(
      reference, userId, destination.network, destination.address, destination.label,
      amount, fee, netAmount, now, method, destination.payoutId,
    );
    const orderId = Number(inserted.lastInsertRowid);
    changeBalance(db, userId, 'USDT', -amount, amount);
    const after = getBalance(db, userId, 'USDT');
    writeLedger(db, {
      userId,
      asset: 'USDT',
      kind: 'withdrawal_hold',
      amount: -amount,
      balanceAfter: after.available,
      refId: orderId,
      note: `提现申请冻结 · ${destination.network} · ${destination.address.slice(0, 16)}…`,
      createdAt: now,
    });
    return publicWithdrawal(adminWithdrawalRow(db, orderId));
  });
}

export function cancelWithdrawal(db, userId, orderId) {
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM withdrawal_orders WHERE id = ? AND user_id = ?').get(orderId, userId);
    if (!row) throw notFound('提现单不存在');
    if (row.status !== 'pending') throw new AppError('INVALID_STATE', '只有待初审的提现单可以撤回', 409);
    const now = Date.now();
    changeBalance(db, userId, 'USDT', row.amount, -row.amount);
    const after = getBalance(db, userId, 'USDT');
    writeLedger(db, {
      userId,
      asset: 'USDT',
      kind: 'withdrawal_refund',
      amount: row.amount,
      balanceAfter: after.available,
      refId: row.id,
      note: '提现申请已撤回，冻结资金退回可用余额',
      createdAt: now,
    });
    db.prepare("UPDATE withdrawal_orders SET status = 'cancelled' WHERE id = ?").run(row.id);
    return publicWithdrawal(adminWithdrawalRow(db, row.id));
  });
}

export function reviewWithdrawal(db, { admin, id, decision: rawDecision, reason: rawReason, req = null }) {
  const decision = requireDecision(rawDecision);
  const reason = cleanReason(rawReason, decision === 'reject', decision === 'approve' ? '审核通过，等待出款' : '');
  const now = Date.now();
  return withTransaction(db, () => {
    const row = adminWithdrawalRow(db, id);
    if (row.status !== 'pending') throw new AppError('INVALID_STATE', '该提现单已初审或已结束', 409);
    if (decision === 'reject') {
      changeBalance(db, row.user_id, 'USDT', row.amount, -row.amount);
      const after = getBalance(db, row.user_id, 'USDT');
      writeLedger(db, {
        userId: row.user_id,
        asset: 'USDT',
        kind: 'withdrawal_refund',
        amount: row.amount,
        balanceAfter: after.available,
        refId: row.id,
        note: '提现初审驳回，冻结资金已退回可用余额',
        createdAt: now,
      });
    }
    db.prepare(
      `UPDATE withdrawal_orders
          SET status = ?, review_reason = ?, reviewed_by = ?, reviewed_username = ?, reviewed_at = ?
        WHERE id = ?`,
    ).run(decision === 'approve' ? 'reviewed' : 'rejected', reason, admin.id, admin.username, now, row.id);
    recordAudit(db, {
      actor: admin,
      action: decision === 'approve' ? 'withdrawal.reviewed' : 'withdrawal.rejected',
      targetType: 'withdrawal',
      targetId: row.id,
      summary: `${decision === 'approve' ? '审核通过' : '驳回'}提现单 ${row.reference}`,
      detail: {
        reference: row.reference, userId: row.user_id, username: row.username,
        amount: fromUnits(row.amount), fee: fromUnits(row.fee), network: row.network, reason,
      },
      req,
      createdAt: now,
    });
    return publicWithdrawal(adminWithdrawalRow(db, row.id));
  });
}

export function payWithdrawal(db, { admin, id, reason: rawReason, req = null }) {
  const reason = cleanReason(rawReason, false, '后台审核并确认出款');
  const now = Date.now();
  return withTransaction(db, () => {
    const row = adminWithdrawalRow(db, id);
    if (!['pending', 'reviewed'].includes(row.status)) {
      throw new AppError('INVALID_STATE', '该提现单已处理，不能重复出款', 409);
    }
    const directReview = row.status === 'pending';
    changeBalance(db, row.user_id, 'USDT', 0, -row.amount);
    const balance = getBalance(db, row.user_id, 'USDT');
    const txHash = `ledger:${row.reference}:${randomBytes(5).toString('hex').toUpperCase()}`;
    writeLedger(db, {
      userId: row.user_id,
      asset: 'USDT',
      kind: 'withdrawal',
      amount: -row.amount,
      balanceAfter: balance.available,
      refId: row.id,
      note: `后台审核并确认出款 · ${row.network} · 手续费 ${fromUnits(row.fee)} USDT`,
      createdAt: now,
    });
    if (directReview) {
      db.prepare(
        `UPDATE withdrawal_orders
            SET status = 'paid', review_reason = ?, reviewed_by = ?, reviewed_username = ?, reviewed_at = ?,
                paid_by = ?, paid_username = ?, paid_at = ?, tx_hash = ?
          WHERE id = ?`,
      ).run(reason, admin.id, admin.username, now, admin.id, admin.username, now, txHash, row.id);
      recordAudit(db, {
        actor: admin,
        action: 'withdrawal.reviewed',
        targetType: 'withdrawal',
        targetId: row.id,
        summary: `审核通过提现单 ${row.reference} 并进入待出款`,
        detail: {
          reference: row.reference, userId: row.user_id, username: row.username,
          amount: fromUnits(row.amount), network: row.network, mode: 'ledger_payout', reason,
        },
        req,
        createdAt: now,
      });
    } else {
      db.prepare(
        `UPDATE withdrawal_orders
            SET status = 'paid', paid_by = ?, paid_username = ?, paid_at = ?, tx_hash = ?
          WHERE id = ?`,
      ).run(admin.id, admin.username, now, txHash, row.id);
    }
    recordAudit(db, {
      actor: admin,
      action: 'withdrawal.paid',
      targetType: 'withdrawal',
      targetId: row.id,
      summary: `后台审核并完成出款 ${row.reference}`,
      detail: {
        reference: row.reference, userId: row.user_id, username: row.username,
        amount: fromUnits(row.amount), fee: fromUnits(row.fee), netAmount: fromUnits(row.net_amount),
        network: row.network, address: row.address, firstReviewer: row.reviewed_username, note: reason, txHash,
        mode: directReview ? 'ledger_payout_after_review' : 'ledger_payout',
      },
      req,
      createdAt: now,
    });
    return publicWithdrawal(adminWithdrawalRow(db, row.id));
  });
}

export function financeSummary(db) {
  const one = (sql, ...params) => db.prepare(sql).get(...params);
  const balances = one(
    "SELECT COALESCE(SUM(available),0) AS available, COALESCE(SUM(locked),0) AS locked FROM balances WHERE asset = 'USDT'",
  );
  const pendingDeposit = one("SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM deposit_orders WHERE status = 'pending'");
  const pendingWithdrawal = one(
    "SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM withdrawal_orders WHERE status IN ('pending', 'reviewed')",
  );
  const deposits = one("SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM deposit_orders WHERE status = 'approved'");
  const paid = one(
    "SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total, COALESCE(SUM(fee),0) AS fees FROM withdrawal_orders WHERE status = 'paid'",
  );
  const users = one('SELECT COUNT(*) AS count FROM users');
  const mismatchRows = db.prepare(
    `SELECT b.user_id, u.username, b.asset, b.available, b.locked,
            (SELECT le.balance_after FROM ledger_entries le
              WHERE le.user_id = b.user_id AND le.asset = b.asset
              ORDER BY le.id DESC LIMIT 1) AS ledger_balance
       FROM balances b JOIN users u ON u.id = b.user_id`,
  ).all().filter((row) => row.ledger_balance !== row.available);
  return {
    totals: {
      users: users.count,
      availableUsdt: fromUnits(balances.available),
      lockedUsdt: fromUnits(balances.locked),
      totalUsdt: fromUnits(balances.available + balances.locked),
      approvedDeposits: deposits.count,
      approvedDepositVolume: fromUnits(deposits.total),
      paidWithdrawals: paid.count,
      paidWithdrawalVolume: fromUnits(paid.total),
      withdrawalFees: fromUnits(paid.fees),
    },
    pending: {
      deposits: pendingDeposit.count,
      depositAmount: fromUnits(pendingDeposit.total),
      withdrawals: pendingWithdrawal.count,
      withdrawalAmount: fromUnits(pendingWithdrawal.total),
    },
    reconciliation: {
      ok: mismatchRows.length === 0,
      mismatches: mismatchRows.map((row) => ({
        userId: row.user_id, username: row.username, asset: row.asset,
        available: fromUnits(row.available), ledgerBalance: row.ledger_balance == null ? null : fromUnits(row.ledger_balance),
      })),
    },
  };
}

export function financeRisk(db, config = {}) {
  const rules = fundingRules(config, db);
  const now = Date.now();
  const threshold = toUnits(String(rules.dualReviewThreshold));
  const staleBefore = now - 24 * 60 * 60 * 1000;
  const staleDeposits = db.prepare(
    "SELECT COUNT(*) AS count FROM deposit_orders WHERE status = 'pending' AND created_at < ?",
  ).get(staleBefore).count;
  const staleWithdrawals = db.prepare(
    "SELECT COUNT(*) AS count FROM withdrawal_orders WHERE status IN ('pending', 'reviewed') AND created_at < ?",
  ).get(staleBefore).count;
  const largeWithdrawals = db.prepare(
    `SELECT COUNT(*) AS count FROM withdrawal_orders
      WHERE status IN ('pending', 'reviewed') AND amount >= ?`,
  ).get(threshold).count;
  const finance = financeSummary(db);
  const signals = [];
  if (!finance.reconciliation.ok) signals.push({ level: 'high', code: 'LEDGER_MISMATCH', message: '账本余额与当前账户余额不一致' });
  if (staleWithdrawals > 0) signals.push({ level: 'medium', code: 'STALE_WITHDRAWALS', message: `${staleWithdrawals} 笔提现待处理超过 24 小时` });
  if (staleDeposits > 0) signals.push({ level: 'medium', code: 'STALE_DEPOSITS', message: `${staleDeposits} 笔充值待审核超过 24 小时` });
  if (largeWithdrawals > 0) signals.push({ level: 'info', code: 'LARGE_WITHDRAWALS', message: `${largeWithdrawals} 笔大额提现待后台审核与出款，请优先核验` });
  return {
    ok: signals.filter((s) => s.level === 'high').length === 0,
    signals,
    staleDeposits,
    staleWithdrawals,
    largePendingWithdrawals: largeWithdrawals,
    rules,
    checkedAt: now,
  };
}
