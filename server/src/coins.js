import { fromUnits, percentChange, toUnits } from './money.js';
import { AppError, notFound } from './errors.js';
import { MARKET_SEEDS } from './db.js';
import {
  autoCoinIconDataUrl, coinIconUrl, COIN_ICON_STYLES, normalizeIconGlyph, validateUploadedIcon,
} from './coin-icons.js';
import {
  initKlineCatalog, KLINE_INTERVALS, KLINE_PATTERNS, regenerateKline,
} from './kline.js';

/** Starting period returns used by the built-in market simulator. */
const SEED_PERIODS = {
  BTC: [0.18, 4.62], ETH: [-0.12, 7.18], BNB: [0.07, 2.14], SOL: [0.84, -3.56],
  XRP: [-0.26, 8.42], DOGE: [0.42, 12.35], ADA: [-0.31, -1.21], TRX: [0.04, 3.08],
  LINK: [-0.15, -2.44], AVAX: [0.20, 5.76], DOT: [-0.48, -4.12], LTC: [0.06, 1.95],
  BCH: [0.11, -0.88], EOS: [-0.22, 6.34], GOLD: [-0.03, 1.32],
};

/** Add admin-managed fields to existing local databases without losing data. */
export function initCoinCatalog(db) {
  const columns = new Set(db.prepare('PRAGMA table_info(markets)').all().map((row) => row.name));
  const additions = [
    ['is_active', 'INTEGER NOT NULL DEFAULT 1'],
    ['is_custom', 'INTEGER NOT NULL DEFAULT 0'],
    ['change_1h_pct', 'REAL'],
    ['change_7d_pct', 'REAL'],
    ['circulating_supply', 'REAL'],
    ['sort_order', 'INTEGER NOT NULL DEFAULT 1000'],
  ];
  for (const [name, definition] of additions) {
    if (!columns.has(name)) db.exec(`ALTER TABLE markets ADD COLUMN ${name} ${definition}`);
  }
  const updateSeed = db.prepare(`
    UPDATE markets SET
      change_1h_pct = COALESCE(change_1h_pct, ?),
      change_7d_pct = COALESCE(change_7d_pct, ?),
      circulating_supply = COALESCE(NULLIF(circulating_supply, 0), ?),
      sort_order = CASE WHEN sort_order = 1000 THEN ? ELSE sort_order END
    WHERE symbol = ?`);
  MARKET_SEEDS.forEach((seed, index) => {
    const [hour, week] = SEED_PERIODS[seed.baseAsset] || [0, 0];
    updateSeed.run(hour, week, seed.circulatingSupply || 0, index, seed.symbol);
  });
  initKlineCatalog(db);
}

function numberField(value, label, { min = -Infinity, max = Infinity, fallback = null, integer = false } = {}) {
  if ((value === undefined || value === null || value === '') && fallback !== null) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new AppError('INVALID_COIN_FIELD', `${label}参数不正确`, 400);
  }
  return n;
}

function unitsField(value, label, { fallback = null } = {}) {
  if ((value === undefined || value === null || value === '') && fallback !== null) return fallback;
  try { return toUnits(String(value ?? ''), label); } catch (error) {
    throw new AppError('INVALID_COIN_FIELD', error.message, 400);
  }
}

function coinAdminView(row) {
  const price = fromUnits(row.price);
  return {
    symbol: row.symbol,
    baseAsset: row.base_asset,
    quoteAsset: row.quote_asset || 'USDT',
    name: row.name,
    tone: row.tone,
    price,
    change1hPct: row.change_1h_pct == null ? 0 : Number(row.change_1h_pct),
    change24hPct: Number(percentChange(row.price, row.open24).toFixed(2)),
    change7dPct: row.change_7d_pct == null ? 0 : Number(row.change_7d_pct),
    high24: fromUnits(row.high24),
    low24: fromUnits(row.low24),
    volume24: Number(row.volume24) || 0,
    circulatingSupply: Number(row.circulating_supply) || 0,
    sigmaBps: Number(row.sigma_bps) || 0,
    isActive: Boolean(row.is_active),
    isCustom: Boolean(row.is_custom),
    marketLocked: !row.is_custom,
    sortOrder: Number(row.sort_order) || 0,
    iconUrl: coinIconUrl(row),
    iconStyle: row.icon_style || 'orb',
    iconGlyph: row.icon_glyph || row.base_asset,
    iconSource: row.icon_source || (row.icon_data ? 'upload' : 'auto'),
    klineMinutes: Number(row.kline_minutes) || 15,
    klineCount: Number(row.kline_count) || 120,
    klinePattern: KLINE_PATTERNS.includes(row.kline_pattern) ? row.kline_pattern : 'follow',
    klineVolatilityBps: row.kline_volatility_bps == null ? 250 : Number(row.kline_volatility_bps),
    updatedAt: row.updated_at,
  };
}

export function listCoinsForAdmin(db) {
  const rows = db.prepare('SELECT * FROM markets ORDER BY is_active DESC, sort_order, rowid').all();
  return { items: rows.map(coinAdminView), active: rows.filter((row) => row.is_active).length };
}

/** Preview an auto-generated icon before publishing a coin. */
export function previewCoinIcon(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const baseAsset = String(raw.baseAsset || 'COIN').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'COIN';
  const tone = /^#[0-9a-fA-F]{6}$/.test(String(raw.tone || '')) ? String(raw.tone) : '#FF9D4A';
  const iconStyle = COIN_ICON_STYLES.includes(raw.iconStyle) ? raw.iconStyle : 'orb';
  const iconGlyph = normalizeIconGlyph(raw.iconGlyph, baseAsset);
  if (raw.iconSource === 'upload') {
    if (!raw.iconData) throw new AppError('INVALID_COIN_ICON', '请选择要上传的图标图片', 400);
    return { iconData: validateUploadedIcon(raw.iconData), iconStyle, iconGlyph, iconSource: 'upload' };
  }
  return { iconData: autoCoinIconDataUrl(tone, iconStyle, iconGlyph), iconStyle, iconGlyph, iconSource: 'auto' };
}

function readCoinFields(input, existing = null) {
  const raw = input && typeof input === 'object' ? input : {};
  const has = (key) => raw[key] !== undefined && raw[key] !== null && raw[key] !== '';
  const current = existing ? coinAdminView(existing) : null;

  let symbol = existing?.symbol || String(raw.symbol || '').trim().toUpperCase();
  if (!existing) {
    if (!/^[A-Z0-9]{2,12}\/USDT$/.test(symbol)) {
      throw new AppError('INVALID_COIN_SYMBOL', '交易对格式应为 BASE/USDT，例如 PEPE/USDT', 400);
    }
  }
  const baseAsset = symbol.split('/')[0];
  const name = String(has('name') ? raw.name : (current?.name || baseAsset)).trim().slice(0, 48);
  if (!name) throw new AppError('INVALID_COIN_FIELD', '请填写币种名称', 400);
  let tone = String(has('tone') ? raw.tone : (current?.tone || '#FF9D4A')).trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(tone)) tone = '#FF9D4A';

  const price = unitsField(has('price') ? raw.price : (current?.price ?? ''), '币种价格');
  if (price <= 0) throw new AppError('INVALID_COIN_FIELD', '币种价格必须大于 0', 400);
  const change24hPct = numberField(has('change24hPct') ? raw.change24hPct : current?.change24hPct, '24h 涨跌幅', { min: -95, max: 5000, fallback: 0 });
  let high24 = unitsField(has('high24') ? raw.high24 : (current?.high24 ?? ''), '24h 最高价', { fallback: price });
  let low24 = unitsField(has('low24') ? raw.low24 : (current?.low24 ?? ''), '24h 最低价', { fallback: price });
  if (high24 < price) high24 = price;
  if (low24 > price) low24 = price;
  if (low24 <= 0) low24 = price;
  const open24 = Math.max(1, Math.round(price * 100 / (100 + change24hPct)));
  const volume24 = numberField(has('volume24') ? raw.volume24 : (current?.volume24 ?? 0), '24h 成交量', { min: 0, max: 1e15, fallback: 0 });
  const circulatingSupply = numberField(has('circulatingSupply') ? raw.circulatingSupply : (current?.circulatingSupply ?? 0), '流通量', { min: 0, max: 1e18, fallback: 0 });
  const change1hPct = numberField(has('change1hPct') ? raw.change1hPct : (current?.change1hPct ?? 0), '1h 涨跌幅', { min: -95, max: 5000, fallback: 0 });
  const change7dPct = numberField(has('change7dPct') ? raw.change7dPct : (current?.change7dPct ?? 0), '7d 涨跌幅', { min: -95, max: 5000, fallback: 0 });
  const sigmaBps = numberField(has('sigmaBps') ? raw.sigmaBps : (current?.sigmaBps ?? 8), '波动率', { min: 0, max: 200, fallback: 8 });
  const sortOrder = numberField(has('sortOrder') ? raw.sortOrder : (current?.sortOrder ?? 1000), '排序', { min: 0, max: 100000, integer: true, fallback: 1000 });
  const iconStyle = COIN_ICON_STYLES.includes(String(raw.iconStyle || ''))
    ? String(raw.iconStyle) : (current?.iconStyle || 'orb');
  const iconGlyph = normalizeIconGlyph(has('iconGlyph') ? raw.iconGlyph : current?.iconGlyph, baseAsset);
  const klineMinutes = numberField(has('klineMinutes') ? raw.klineMinutes : (current?.klineMinutes ?? 15), 'K线周期', { min: 1, max: 1440, integer: true, fallback: 15 });
  if (!KLINE_INTERVALS.includes(klineMinutes)) {
    throw new AppError('INVALID_COIN_FIELD', 'K线周期不正确', 400);
  }
  const klineCount = numberField(has('klineCount') ? raw.klineCount : (current?.klineCount ?? 120), 'K线数量', { min: 12, max: 240, integer: true, fallback: 120 });
  const klinePattern = has('klinePattern') ? String(raw.klinePattern) : (current?.klinePattern || 'follow');
  if (!KLINE_PATTERNS.includes(klinePattern)) {
    throw new AppError('INVALID_COIN_FIELD', 'K线走势类型不正确', 400);
  }
  const klineVolatilityBps = numberField(
    has('klineVolatilityBps') ? raw.klineVolatilityBps : (current?.klineVolatilityBps ?? 250),
    'K线波动幅度', { min: 0, max: 5000, integer: true, fallback: 250 },
  );

  return {
    symbol, baseAsset, name, tone, price, open24, high24, low24, volume24, circulatingSupply,
    change1hPct, change7dPct, sigmaBps, sortOrder, iconStyle, iconGlyph, iconSourceRaw: raw.iconSource,
    iconDataRaw: raw.iconData, klineMinutes, klineCount, klinePattern, klineVolatilityBps,
  };
}

export function createCoin(db, input) {
  const f = readCoinFields(input);
  if (db.prepare('SELECT 1 AS found FROM markets WHERE symbol = ?').get(f.symbol)) {
    throw new AppError('COIN_EXISTS', '该交易对已存在，可编辑现有币种或使用其他代码', 409);
  }
  const now = Date.now();
  let iconSource = 'auto';
  let iconData;
  if (f.iconSourceRaw === 'upload' || (f.iconDataRaw && f.iconSourceRaw !== 'auto')) {
    iconSource = 'upload';
    iconData = validateUploadedIcon(f.iconDataRaw);
  } else {
    iconData = autoCoinIconDataUrl(f.tone, f.iconStyle, f.iconGlyph);
  }
  db.prepare(`
    INSERT INTO markets
      (symbol, base_asset, quote_asset, name, tone, price, open24, high24, low24, volume24,
       sigma_bps, updated_at, is_active, is_custom, change_1h_pct, change_7d_pct, circulating_supply, sort_order,
       icon_data, icon_style, icon_glyph, icon_source, kline_minutes, kline_count, kline_pattern, kline_volatility_bps)
    VALUES (?, ?, 'USDT', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1,
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(f.symbol, f.baseAsset, f.name, f.tone, f.price, f.open24, f.high24, f.low24, f.volume24,
      f.sigmaBps, now, f.change1hPct, f.change7dPct, f.circulatingSupply, f.sortOrder,
      iconData, f.iconStyle, f.iconGlyph, iconSource, f.klineMinutes, f.klineCount, f.klinePattern, f.klineVolatilityBps);
  const created = db.prepare('SELECT * FROM markets WHERE symbol = ?').get(f.symbol);
  regenerateKline(db, f.symbol, created);
  return coinAdminView(created);
}

export function updateCoin(db, baseAsset, input) {
  const existing = db.prepare('SELECT * FROM markets WHERE base_asset = ? COLLATE NOCASE').get(String(baseAsset || ''));
  if (!existing) throw notFound('币种不存在');
  // Built-in assets are mapped to Gate.io's live market. Never allow a stale
  // admin form to overwrite their live price, turnover, supply or K-line policy.
  const marketLocked = !existing.is_custom;
  const safeInput = marketLocked ? {
    name: input?.name, tone: input?.tone, sortOrder: input?.sortOrder, isActive: input?.isActive,
    iconSource: input?.iconSource, iconStyle: input?.iconStyle, iconGlyph: input?.iconGlyph, iconData: input?.iconData,
  } : input;
  const f = readCoinFields(safeInput, existing);
  if (marketLocked) {
    Object.assign(f, {
      price: existing.price, open24: existing.open24, high24: existing.high24, low24: existing.low24,
      volume24: Number(existing.volume24) || 0, sigmaBps: Number(existing.sigma_bps) || 0,
      change1hPct: existing.change_1h_pct == null ? 0 : Number(existing.change_1h_pct),
      change7dPct: existing.change_7d_pct == null ? 0 : Number(existing.change_7d_pct),
      circulatingSupply: Number(existing.circulating_supply) || 0,
      klineMinutes: Number(existing.kline_minutes) || 15, klineCount: Number(existing.kline_count) || 120,
      klinePattern: existing.kline_pattern || 'follow',
      klineVolatilityBps: existing.kline_volatility_bps == null ? 250 : Number(existing.kline_volatility_bps),
    });
  }
  const active = input?.isActive === undefined ? existing.is_active : (input.isActive ? 1 : 0);
  const previousSource = existing.icon_source === 'upload' ? 'upload' : 'auto';
  const iconSource = f.iconSourceRaw === 'auto' || f.iconSourceRaw === 'upload' ? f.iconSourceRaw : previousSource;
  let iconData;
  if (iconSource === 'upload') {
    if (f.iconDataRaw) iconData = validateUploadedIcon(f.iconDataRaw);
    else if (previousSource === 'upload' && existing.icon_data) iconData = existing.icon_data;
    else throw new AppError('INVALID_COIN_ICON', '请选择要上传的图标图片', 400);
  } else {
    iconData = autoCoinIconDataUrl(f.tone, f.iconStyle, f.iconGlyph);
  }
  db.prepare(`
    UPDATE markets SET name = ?, tone = ?, price = ?, open24 = ?, high24 = ?, low24 = ?, volume24 = ?,
      sigma_bps = ?, updated_at = ?, is_active = ?, change_1h_pct = ?, change_7d_pct = ?,
      circulating_supply = ?, sort_order = ?, icon_data = ?, icon_style = ?, icon_glyph = ?, icon_source = ?,
      kline_minutes = ?, kline_count = ?, kline_pattern = ?, kline_volatility_bps = ?
    WHERE symbol = ?`)
    .run(f.name, f.tone, f.price, f.open24, f.high24, f.low24, f.volume24, f.sigmaBps, Date.now(), active ? 1 : 0,
      f.change1hPct, f.change7dPct, f.circulatingSupply, f.sortOrder, iconData, f.iconStyle, f.iconGlyph, iconSource,
      f.klineMinutes, f.klineCount, f.klinePattern, f.klineVolatilityBps, existing.symbol);
  const changed = db.prepare('SELECT * FROM markets WHERE symbol = ?').get(existing.symbol);
  if (!marketLocked) regenerateKline(db, existing.symbol, changed);
  return coinAdminView(changed);
}

export function deleteCoin(db, baseAsset) {
  const existing = db.prepare('SELECT * FROM markets WHERE base_asset = ? COLLATE NOCASE').get(String(baseAsset || ''));
  if (!existing) throw notFound('币种不存在');
  // Keep historical price points, orders and trades. A removed coin disappears
  // from the catalog and all trading screens without erasing old accounting data.
  if (existing.is_active) {
    db.prepare('UPDATE markets SET is_active = 0, updated_at = ? WHERE symbol = ?').run(Date.now(), existing.symbol);
  }
  return { symbol: existing.symbol, deleted: true };
}

export function activeCoins(db) {
  return db.prepare('SELECT symbol, base_asset, name, tone, price, updated_at FROM markets WHERE is_active = 1 ORDER BY sort_order, rowid').all();
}
