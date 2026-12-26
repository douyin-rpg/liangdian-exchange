import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import { AppError } from './errors.js';
import { hashPassword } from './auth.js';
import { toUnits } from './money.js';
import { SANDBOX } from './config.js';

const DEMO_USERNAME = 'demo';
const DEMO_PASSWORD = 'Demo1234!';

export const MARKET_SEEDS = [
  {
    symbol: 'BTC/USDT', baseAsset: 'BTC', name: 'Bitcoin', tone: '#F7931A',
    price: '68342.18', open: '67210.55', high: '69028.40', low: '66514.72',
    volume: 1_842_500_000, sigmaBps: 4.2, circulatingSupply: 19_800_000,
  },
  {
    symbol: 'ETH/USDT', baseAsset: 'ETH', name: 'Ethereum', tone: '#8EA5FF',
    price: '3564.82', open: '3510.25', high: '3612.70', low: '3468.11',
    volume: 742_600_000, sigmaBps: 6.1, circulatingSupply: 120_400_000,
  },
  {
    symbol: 'BNB/USDT', baseAsset: 'BNB', name: 'BNB', tone: '#F3BA2F',
    price: '602.45', open: '596.80', high: '610.20', low: '588.40',
    volume: 62_800_000, sigmaBps: 7.5, circulatingSupply: 146_000_000,
  },
  {
    symbol: 'SOL/USDT', baseAsset: 'SOL', name: 'Solana', tone: '#B797FF',
    price: '168.45', open: '171.20', high: '176.88', low: '164.32',
    volume: 186_400_000, sigmaBps: 10.5, circulatingSupply: 472_000_000,
  },
  {
    symbol: 'XRP/USDT', baseAsset: 'XRP', name: 'XRP', tone: '#5AD8E6',
    price: '0.6182', open: '0.6040', high: '0.6320', low: '0.5965',
    volume: 96_700_000, sigmaBps: 13.0, circulatingSupply: 58_000_000_000,
  },
  {
    symbol: 'DOGE/USDT', baseAsset: 'DOGE', name: 'Dogecoin', tone: '#E9C96B',
    price: '0.1425', open: '0.1382', high: '0.1498', low: '0.1341',
    volume: 48_300_000, sigmaBps: 15.0, circulatingSupply: 147_500_000_000,
  },
  {
    symbol: 'ADA/USDT', baseAsset: 'ADA', name: 'Cardano', tone: '#4F8DFF',
    price: '0.4468', open: '0.4512', high: '0.4620', low: '0.4325',
    volume: 31_400_000, sigmaBps: 12.5, circulatingSupply: 35_500_000_000,
  },
  {
    symbol: 'TRX/USDT', baseAsset: 'TRX', name: 'TRON', tone: '#FF6B6B',
    price: '0.1294', open: '0.1268', high: '0.1315', low: '0.1251',
    volume: 27_300_000, sigmaBps: 9.5, circulatingSupply: 86_000_000_000,
  },
  {
    symbol: 'LINK/USDT', baseAsset: 'LINK', name: 'Chainlink', tone: '#6B8CFF',
    price: '16.25', open: '16.58', high: '17.05', low: '15.86',
    volume: 21_600_000, sigmaBps: 11.8, circulatingSupply: 630_000_000,
  },
  {
    symbol: 'AVAX/USDT', baseAsset: 'AVAX', name: 'Avalanche', tone: '#F25D5D',
    price: '36.72', open: '36.05', high: '37.64', low: '35.12',
    volume: 18_900_000, sigmaBps: 13.8, circulatingSupply: 420_000_000,
  },
  {
    symbol: 'DOT/USDT', baseAsset: 'DOT', name: 'Polkadot', tone: '#E967B5',
    price: '6.94', open: '7.12', high: '7.26', low: '6.76',
    volume: 12_700_000, sigmaBps: 12.2, circulatingSupply: 1_490_000_000,
  },
  {
    symbol: 'LTC/USDT', baseAsset: 'LTC', name: 'Litecoin', tone: '#AAB4C3',
    price: '81.60', open: '81.25', high: '83.20', low: '79.70',
    volume: 10_800_000, sigmaBps: 9.8, circulatingSupply: 76_000_000,
  },
  {
    symbol: 'BCH/USDT', baseAsset: 'BCH', name: 'Bitcoin Cash', tone: '#8DD16A',
    price: '378.55', open: '388.20', high: '392.80', low: '371.60',
    volume: 7_900_000, sigmaBps: 11.4, circulatingSupply: 19_800_000,
  },
  {
    symbol: 'EOS/USDT', baseAsset: 'EOS', name: 'EOS', tone: '#A3ADBD',
    price: '0.7213', open: '0.7330', high: '0.7510', low: '0.7040',
    volume: 6_300_000, sigmaBps: 14.0, circulatingSupply: 1_100_000_000,
  },
  {
    symbol: 'GOLD/USDT', baseAsset: 'GOLD', name: 'Gold Token', tone: '#F2C45E',
    price: '3624.49', open: '3608.20', high: '3642.00', low: '3591.50',
    volume: 2_100_000, sigmaBps: 2.8, circulatingSupply: 1_000_000,
  },
  {
    symbol: 'HYPE/USDT', baseAsset: 'HYPE', name: 'Hyperliquid', tone: '#2BB7A0',
    price: '69.03', open: '65.9123460', high: '69.94', low: '65.18',
    volume: 18724993, sigmaBps: 12, circulatingSupply: 235134798,
  },
  {
    symbol: 'ZEC/USDT', baseAsset: 'ZEC', name: 'Zcash', tone: '#E6A92E',
    price: '752.63', open: '716.24476589', high: '766.38', low: '683.93',
    volume: 17760744, sigmaBps: 12, circulatingSupply: 17100747,
  },
  {
    symbol: 'XLM/USDT', baseAsset: 'XLM', name: 'Stellar', tone: '#0AA4D8',
    price: '0.11745', open: '0.1132703', high: '0.11772', low: '0.11233',
    volume: 1008976, sigmaBps: 12, circulatingSupply: 35779654415,
  },
  {
    symbol: 'NEAR/USDT', baseAsset: 'NEAR', name: 'NEAR Protocol', tone: '#3ED6B0',
    price: '2.234', open: '2.1530455', high: '2.277', low: '2.109',
    volume: 11713562, sigmaBps: 12, circulatingSupply: 1315218856,
  },
  {
    symbol: 'UNI/USDT', baseAsset: 'UNI', name: 'Uniswap', tone: '#F054A2',
    price: '4.449', open: '4.2230660', high: '4.556', low: '4.175',
    volume: 5144564, sigmaBps: 12, circulatingSupply: 605427632,
  },
  {
    symbol: 'SUI/USDT', baseAsset: 'SUI', name: 'Sui', tone: '#3D95F5',
    price: '0.5787', open: '0.559022', high: '0.5832', low: '0.5524',
    volume: 3750061, sigmaBps: 12, circulatingSupply: 4159640599,
  },
  {
    symbol: 'HBAR/USDT', baseAsset: 'HBAR', name: 'Hedera', tone: '#18A990',
    price: '0.04735', open: '0.044674', high: '0.0475', low: '0.04424',
    volume: 677849, sigmaBps: 12, circulatingSupply: 44348262847,
  },
  {
    symbol: 'TAO/USDT', baseAsset: 'TAO', name: 'Bittensor', tone: '#F05A3E',
    price: '169.41', open: '162.19243657', high: '172', low: '159.99',
    volume: 2266797, sigmaBps: 12, circulatingSupply: 11733079,
  },
  {
    symbol: 'SHIB/USDT', baseAsset: 'SHIB', name: 'Shiba Inu', tone: '#F00500',
    price: '0.00000322', open: '0.000003', high: '0.00000324', low: '0.00000313',
    volume: 107989, sigmaBps: 12, circulatingSupply: 589237534367525,
  },
  {
    symbol: 'ENA/USDT', baseAsset: 'ENA', name: 'Ethena', tone: '#57B8F0',
    price: '0.13246', open: '0.1199602', high: '0.13467', low: '0.11858',
    volume: 6138375, sigmaBps: 12, circulatingSupply: 13593750000,
  },
  {
    symbol: 'AAVE/USDT', baseAsset: 'AAVE', name: 'Aave', tone: '#B6509E',
    price: '94.4', open: '89.836315', high: '95.25', low: '88.61',
    volume: 4992188, sigmaBps: 12, circulatingSupply: 15446947,
  },
  {
    symbol: 'WLD/USDT', baseAsset: 'WLD', name: 'Worldcoin', tone: '#333333',
    price: '0.26531', open: '0.2455210', high: '0.27241', low: '0.24107',
    volume: 8591987, sigmaBps: 12, circulatingSupply: 3854573833,
  },
  {
    symbol: 'ALGO/USDT', baseAsset: 'ALGO', name: 'Algorand', tone: '#0A9FC4',
    price: '0.11103', open: '0.1065036', high: '0.11135', low: '0.10568',
    volume: 648394, sigmaBps: 12, circulatingSupply: 9088213231,
  },
  {
    symbol: 'ICP/USDT', baseAsset: 'ICP', name: 'Internet Computer', tone: '#F05C35',
    price: '1.4618', open: '1.42267640', high: '1.471', low: '1.4097',
    volume: 265275, sigmaBps: 12, circulatingSupply: 560068955,
  },
  {
    symbol: 'ONDO/USDT', baseAsset: 'ONDO', name: 'Ondo', tone: '#2D59D9',
    price: '0.16392', open: '0.1557435', high: '0.16732', low: '0.15361',
    volume: 5186229, sigmaBps: 12, circulatingSupply: 4869330647,
  },
  {
    symbol: 'ARB/USDT', baseAsset: 'ARB', name: 'Arbitrum', tone: '#28A0F0',
    price: '0.11022', open: '0.1040302', high: '0.11364', low: '0.10265',
    volume: 3332189, sigmaBps: 12, circulatingSupply: 7205169062,
  },
  {
    symbol: 'JUP/USDT', baseAsset: 'JUP', name: 'Jupiter', tone: '#44B47A',
    price: '0.20154', open: '0.1899171', high: '0.20352', low: '0.18666',
    volume: 219078, sigmaBps: 12, circulatingSupply: 3401817312,
  },
  {
    symbol: 'INJ/USDT', baseAsset: 'INJ', name: 'Injective', tone: '#00A3E8',
    price: '5.27', open: '4.938156', high: '5.401', low: '4.87',
    volume: 6221944, sigmaBps: 12, circulatingSupply: 100000000,
  },
  {
    symbol: 'ATOM/USDT', baseAsset: 'ATOM', name: 'Cosmos Hub', tone: '#6F4FD8',
    price: '0.954', open: '0.95639', high: '0.9671', low: '0.9353',
    volume: 27417, sigmaBps: 12, circulatingSupply: 548834271,
  },
  {
    symbol: 'STRK/USDT', baseAsset: 'STRK', name: 'Starknet', tone: '#6956D9',
    price: '0.06021', open: '0.052932', high: '0.06088', low: '0.05285',
    volume: 5553034, sigmaBps: 12, circulatingSupply: 8075703021,
  },
  {
    symbol: 'FIL/USDT', baseAsset: 'FIL', name: 'Filecoin', tone: '#0891E8',
    price: '0.4488', open: '0.436109', high: '0.4521', low: '0.43',
    volume: 221336, sigmaBps: 12, circulatingSupply: 862630994,
  },
  {
    symbol: 'APT/USDT', baseAsset: 'APT', name: 'Aptos', tone: '#4F9CF5',
    price: '0.3572', open: '0.338610', high: '0.3619', low: '0.3356',
    volume: 127856, sigmaBps: 12, circulatingSupply: 895414000,
  },
  {
    symbol: 'TIA/USDT', baseAsset: 'TIA', name: 'Celestia', tone: '#8C5DEB',
    price: '0.245', open: '0.23331', high: '0.248', low: '0.2295',
    volume: 53382, sigmaBps: 12, circulatingSupply: 1001562295,
  },
  {
    symbol: 'CRV/USDT', baseAsset: 'CRV', name: 'Curve DAO', tone: '#E1A937',
    price: '0.13668', open: '0.1308318', high: '0.13796', low: '0.12929',
    volume: 108467, sigmaBps: 12, circulatingSupply: 1597698214,
  },
  {
    symbol: 'FET/USDT', baseAsset: 'FET', name: 'Fetch.ai', tone: '#2CB5A8',
    price: '0.08064', open: '0.078966', high: '0.0817', low: '0.07692',
    volume: 938620, sigmaBps: 12, circulatingSupply: 2311508384,
  },
  {
    symbol: 'LDO/USDT', baseAsset: 'LDO', name: 'Lido DAO', tone: '#179DE8',
    price: '0.22294', open: '0.1993740', high: '0.22768', low: '0.19817',
    volume: 114840, sigmaBps: 12, circulatingSupply: 822924518,
  },
  {
    symbol: 'BONK/USDT', baseAsset: 'BONK', name: 'Bonk', tone: '#D99722',
    price: '0.00000195', open: '0.0000019', high: '0.00000197', low: '0.00000188',
    volume: 82049, sigmaBps: 12, circulatingSupply: 87994247119357,
  },
  {
    symbol: 'OP/USDT', baseAsset: 'OP', name: 'Optimism', tone: '#EF3359',
    price: '0.06609', open: '0.062185', high: '0.06654', low: '0.06142',
    volume: 158384, sigmaBps: 12, circulatingSupply: 2290771093,
  },
];

export const EARN_PRODUCT_SEEDS = [
  {
    id: 'steady-7', name: '稳健理财 · 7 天', durationDays: 7, aprBps: 280,
    min: '100', max: '5000', tone: '#43D6C2', tag: '入门',
    blurb: '短周期灵活配置，按固定期限锁定并计算收益。',
  },
  {
    id: 'balanced-30', name: '平衡理财 · 30 天', durationDays: 30, aprBps: 460,
    min: '200', max: '20000', tone: '#FF9D4A', tag: '进阶',
    blurb: '用更完整的持有周期，让收益随时间累积。',
  },
  {
    id: 'growth-90', name: '成长理财 · 90 天', durationDays: 90, aprBps: 640,
    min: '500', max: '50000', tone: '#9B8CFF', tag: '长期',
    blurb: '长期资产配置，适合有明确期限规划的资金。',
  },
];

const SCHEMA = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    status_reason TEXT,
    status_changed_at INTEGER,
    status_changed_by TEXT,
    referral_code TEXT UNIQUE,
    referred_by INTEGER REFERENCES users(id),
    default_currency TEXT NOT NULL DEFAULT 'USD',
    kyc_level INTEGER NOT NULL DEFAULT 0,
    avatar TEXT NOT NULL DEFAULT 'avatar-1'
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS balances (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    asset TEXT NOT NULL,
    available INTEGER NOT NULL DEFAULT 0 CHECK (available >= 0),
    locked INTEGER NOT NULL DEFAULT 0 CHECK (locked >= 0),
    PRIMARY KEY (user_id, asset)
  );

  CREATE TABLE IF NOT EXISTS markets (
    symbol TEXT PRIMARY KEY,
    base_asset TEXT NOT NULL,
    quote_asset TEXT NOT NULL DEFAULT 'USDT',
    name TEXT NOT NULL,
    tone TEXT NOT NULL,
    price INTEGER NOT NULL,
    open24 INTEGER NOT NULL,
    high24 INTEGER NOT NULL,
    low24 INTEGER NOT NULL,
    volume24 REAL NOT NULL DEFAULT 0,
    sigma_bps REAL NOT NULL DEFAULT 5,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS price_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL REFERENCES markets(symbol) ON DELETE CASCADE,
    ts INTEGER NOT NULL,
    price INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS price_points_lookup ON price_points(symbol, id);

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL REFERENCES markets(symbol),
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    type TEXT NOT NULL CHECK (type IN ('market', 'limit')),
    status TEXT NOT NULL CHECK (status IN ('open', 'filled', 'cancelled')),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    limit_price INTEGER,
    trigger_price INTEGER,
    triggered_at INTEGER,
    fee_bps INTEGER,
    average_price INTEGER,
    reserved INTEGER NOT NULL DEFAULT 0,
    fee INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS orders_open ON orders(status, symbol);

  CREATE TABLE IF NOT EXISTS trades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    price INTEGER NOT NULL,
    quote_amount INTEGER NOT NULL,
    fee INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS trades_user ON trades(user_id, id DESC);

  CREATE TABLE IF NOT EXISTS ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    asset TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    ref_id INTEGER,
    note TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ledger_user ON ledger_entries(user_id, id DESC);

  CREATE TABLE IF NOT EXISTS earn_products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    asset TEXT NOT NULL DEFAULT 'USDT',
    duration_days INTEGER NOT NULL,
    apr_bps INTEGER NOT NULL,
    min_amount INTEGER NOT NULL,
    max_amount INTEGER NOT NULL,
    tone TEXT NOT NULL,
    tag TEXT NOT NULL,
    blurb TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS earn_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL REFERENCES earn_products(id),
    principal INTEGER NOT NULL CHECK (principal > 0),
    status TEXT NOT NULL CHECK (status IN ('active', 'redeemed')),
    started_at INTEGER NOT NULL,
    matures_at INTEGER NOT NULL,
    redeemed_at INTEGER,
    payout INTEGER,
    redeemed_interest INTEGER
  );
  CREATE INDEX IF NOT EXISTS earn_orders_user ON earn_orders(user_id, id DESC);
`;

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  // Existing local databases predate the admin console. Additive migration keeps
  // every user, balance, order and ledger entry intact.
  ensureUserAdminColumns(db);
  ensureCommunityColumns(db);
  ensureOrderColumns(db);
  seedMarkets(db);
  seedEarnProducts(db);
  return db;
}

function ensureUserAdminColumns(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(users)').all().map((row) => row.name));
  const additions = [
    ['status', "TEXT NOT NULL DEFAULT 'active'"],
    ['status_reason', 'TEXT'],
    ['status_changed_at', 'INTEGER'],
    ['status_changed_by', 'TEXT'],
    ['referral_code', 'TEXT'],
    ['referred_by', 'INTEGER REFERENCES users(id)'],
    ['default_currency', "TEXT NOT NULL DEFAULT 'USD'"],
    ['kyc_level', 'INTEGER NOT NULL DEFAULT 0'],
    ['avatar', "TEXT NOT NULL DEFAULT 'avatar-1'"],
  ];
  for (const [name, definition] of additions) {
    if (!columns.has(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
  }
}

function ensureOrderColumns(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(orders)').all().map((row) => row.name));
  const additions = [
    ['trigger_price', 'INTEGER'],
    ['triggered_at', 'INTEGER'],
    ['fee_bps', 'INTEGER'],
  ];
  for (const [name, definition] of additions) {
    if (!columns.has(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${definition}`);
  }
}

function randomReferralCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(8), (byte) => alphabet[byte % alphabet.length]).join('');
}

function ensureCommunityColumns(db) {
  // Every migrated account receives a stable, unique invitation code.
  const insertCode = db.prepare('UPDATE users SET referral_code = ? WHERE id = ?');
  const missing = db.prepare("SELECT id FROM users WHERE referral_code IS NULL OR referral_code = ''").all();
  for (const row of missing) {
    let code;
    do { code = randomReferralCode(); } while (db.prepare('SELECT id FROM users WHERE referral_code = ?').get(code));
    insertCode.run(code, row.id);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code ON users(referral_code)');
}

function seedMarkets(db) {
  const now = Date.now();
  const upsert = db.prepare(
    `INSERT OR IGNORE INTO markets
       (symbol, base_asset, name, tone, price, open24, high24, low24, volume24, sigma_bps, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const m of MARKET_SEEDS) {
    upsert.run(
      m.symbol, m.baseAsset, m.name, m.tone, toUnits(m.price), toUnits(m.open),
      toUnits(m.high), toUnits(m.low), m.volume, m.sigmaBps, now,
    );
    // Keep curated presentation metadata fresh while preserving a live practice
    // database's prices, balances and order history.
    db.prepare('UPDATE markets SET name = ?, tone = ? WHERE symbol = ?')
      .run(m.name, m.tone, m.symbol);
  }
}

function seedEarnProducts(db) {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO earn_products
       (id, name, duration_days, apr_bps, min_amount, max_amount, tone, tag, blurb, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  EARN_PRODUCT_SEEDS.forEach((p, index) => {
    insert.run(
      p.id, p.name, p.durationDays, p.aprBps, toUnits(p.min), toUnits(p.max),
      p.tone, p.tag, p.blurb, index,
    );
  });
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore rollback failure */ }
    throw error;
  }
}

export function getBalance(db, userId, asset) {
  return db.prepare(
    'SELECT available, locked FROM balances WHERE user_id = ? AND asset = ?',
  ).get(userId, asset) || { available: 0, locked: 0 };
}

export function changeBalance(db, userId, asset, availableDelta = 0, lockedDelta = 0) {
  const current = getBalance(db, userId, asset);
  const available = current.available + availableDelta;
  const locked = current.locked + lockedDelta;
  if (available < 0) throw new AppError('INSUFFICIENT_FUNDS', '可用余额不足', 400);
  if (locked < 0) throw new AppError('BALANCE_MISMATCH', '锁定余额出现异常，操作已取消', 400);
  if (available === 0 && locked === 0) {
    db.prepare('DELETE FROM balances WHERE user_id = ? AND asset = ?').run(userId, asset);
  } else {
    db.prepare(
      `INSERT INTO balances (user_id, asset, available, locked) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, asset) DO UPDATE SET available = excluded.available, locked = excluded.locked`,
    ).run(userId, asset, available, locked);
  }
  return { available, locked };
}

export function writeLedger(db, { userId, asset, kind, amount, balanceAfter, refId = null, note, createdAt = Date.now() }) {
  const inserted = db.prepare(
    `INSERT INTO ledger_entries
       (user_id, asset, kind, amount, balance_after, ref_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(userId, asset, kind, amount, balanceAfter, refId, note, createdAt);
  return Number(inserted.lastInsertRowid);
}

export function createUserRecord(db, username, password, displayName, options = {}) {
  const normalized = username.trim().toLowerCase();
  const validUsername = /^[a-z0-9_]{3,20}$/.test(normalized);
  const validEmail = normalized.length <= 64 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
  const validPhone = /^\+?\d{8,15}$/.test(normalized);
  const display = (displayName || normalized).trim();
  if (!validUsername && !validEmail && !validPhone) {
    throw new AppError('INVALID_USERNAME', '请输入有效的用户名、邮箱或手机号', 400);
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    throw new AppError('INVALID_PASSWORD', '密码长度需为 8–72 位', 400);
  }
  if (display.length < 1 || display.length > 24) {
    throw new AppError('INVALID_DISPLAY_NAME', '昵称长度需为 1–24 个字符', 400);
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(normalized);
  if (existing) throw new AppError('USERNAME_TAKEN', '该用户名已被使用', 409);

  let referrer = null;
  const rawReferral = String(options.referralCode || '').trim().toUpperCase();
  if (rawReferral) {
    referrer = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(rawReferral);
    if (!referrer) throw new AppError('INVALID_REFERRAL_CODE', '邀请码无效，请核对后重新填写', 400);
  }
  let referralCode;
  do { referralCode = randomReferralCode(); } while (db.prepare('SELECT id FROM users WHERE referral_code = ?').get(referralCode));
  const initialUnits = Number.isSafeInteger(options.initialUnits) && options.initialUnits > 0
    ? options.initialUnits
    : 0;
  const now = Date.now();
  const secret = hashPassword(password);
  const result = db.prepare(
    `INSERT INTO users
       (username, display_name, password_hash, password_salt, created_at, referral_code, referred_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(normalized, display, secret.hash, secret.salt, now, referralCode, referrer?.id ?? null);
  const userId = Number(result.lastInsertRowid);
  if (initialUnits > 0) {
    db.prepare('INSERT INTO balances (user_id, asset, available, locked) VALUES (?, ?, ?, 0)')
      .run(userId, 'USDT', initialUnits);
    writeLedger(db, {
      userId, asset: 'USDT', kind: 'welcome_bonus', amount: initialUnits,
      balanceAfter: initialUnits, note: '测试夹具初始资金入账', createdAt: now,
    });
  }
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
}

export function ensureDemoUser(db) {
  const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(DEMO_USERNAME);
  if (existing) return existing;
  return withTransaction(db, () => createUserRecord(
    db, DEMO_USERNAME, DEMO_PASSWORD, '演示员', { initialUnits: SANDBOX.welcomeUnits },
  ));
}
