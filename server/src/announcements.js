import { AppError } from './errors.js';

export const ANNOUNCEMENT_CATEGORIES = [
  { key: 'latest', label: '最新公告', tone: 'info' },
  { key: 'product', label: '产品更新', tone: 'accent' },
  { key: 'rules', label: '规则说明', tone: 'muted' },
  { key: 'risk', label: '风险提示', tone: 'danger' },
  { key: 'maintenance', label: '维护通知', tone: 'warning' },
];

const CATEGORY_KEYS = new Set(ANNOUNCEMENT_CATEGORIES.map((item) => item.key));
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'latest',
    summary TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'published',
    published_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    view_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_announcements_published ON announcements(status, pinned DESC, published_at DESC);
`;

const SEED = [
  {
    title: 'Lumen Exchange 平台上线公告',
    category: 'latest',
    summary: '一个账户，连接公开行情、现货与合约交易、链上钱包与策略机器人。',
    pinned: 1,
    body: [
      'Lumen Exchange 现已上线。我们把公开市场行情、现货交易、永续合约、链上钱包与模拟策略机器人放在同一个工作台中，让每一次操作都有清晰的路径。',
      '新用户注册后即可查看全市场行情。充值 USDT 到专属的 TRC20 或 ERC20 地址，经网络确认后自动计入可用余额；现货与合约交易记录都会写入资金账本。',
      '数字资产价格波动较大。请先了解产品规则，根据自身风险承受能力谨慎决策。',
    ],
  },
  {
    title: '合约交易与策略机器人：风险与规则说明',
    category: 'risk',
    summary: '杠杆会同时放大收益与亏损；策略机器人当前为平台内模拟引擎。',
    body: [
      '合约交易采用逐仓保证金模式。当标记价格触及预估强平价或保证金率低于维持保证金要求时，仓位可能被自动平仓。请谨慎设置杠杆与止损价格。',
      '交易机器人是平台内的模拟策略工具：它使用公开市场行情和独立的策略账本计算模拟成交与浮动盈亏，不会连接第三方交易所，也不会动用真实外部账户下单。',
      '策略展示的历史表现或参数不是未来收益的保证。请勿投入超过自身风险承受能力的资金。',
    ],
  },
  {
    title: 'USDT 充值地址与网络确认说明',
    category: 'product',
    summary: '充值时请核对网络、地址与确认数；错误的网络或地址可能导致资产无法找回。',
    body: [
      '每个账户拥有专属的 USDT 充值地址。选择「钱包 → 充值」后，页面会分别展示 TRC20 与 ERC20 地址。',
      'TRC20 充值在达到 19 次网络确认后入账，ERC20 充值在达到 12 次确认后入账。链上确认时间取决于网络状态，通常需要数分钟。',
      '请只向地址转入页面标注的对应网络 USDT。充值前请先核对地址前后几位，必要时使用复制按钮。平台记录每一笔链上充值及确认状态。',
    ],
  },
  {
    title: '身份认证（KYC）分层说明',
    category: 'rules',
    summary: 'Lv1 基础认证解锁充值地址绑定、银行卡与提现申请，Lv2 高级认证需人工审核。',
    body: [
      'Lv1 基础认证需要提交证件信息及证件照片。审核通过后，可绑定加密货币地址、银行卡并发起提现申请。',
      'Lv2 高级认证是在基础认证通过后补充手持本人证件的自拍照。高级认证可用于提升账户信任等级并展示高级认证标识。',
      '提交的资料仅用于平台账户审核与合规管理。审核结果与历史记录可在「身份认证」页面查看。',
    ],
  },
  {
    title: 'Lumen 网页应用（PWA）安装指南',
    category: 'product',
    summary: 'iPhone、Android、HarmonyOS 与桌面浏览器可通过同一个官方入口安装到主屏幕。',
    body: [
      'Lumen 提供 Progressive Web App（PWA）体验。在浏览器打开下载页，选择对应设备的安装步骤，即可将 Lumen 添加到主屏幕。',
      'iOS 用户请使用 Safari 的分享菜单选择「添加到主屏幕」；Android 用户可在 Chrome、Edge 或系统浏览器菜单中选择「安装应用」；HarmonyOS 用户可在华为浏览器或系统浏览器中选择「添加到桌面」。',
      '网页应用需要联网才能使用行情、账户和交易服务。离线时仅显示离线提示页，恢复网络后可重新打开。',
    ],
  },
];

function nowMs() { return Date.now(); }

function textValue(value, max = 4000) {
  return String(value ?? '').trim().slice(0, max);
}

function categoryView(row) {
  return ANNOUNCEMENT_CATEGORIES.find((item) => item.key === row.category) || ANNOUNCEMENT_CATEGORIES[0];
}

function view(row, { includeBody = true } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    categoryLabel: categoryView(row).categoryLabel || categoryView(row).label,
    summary: row.summary,
    ...(includeBody ? { body: row.body } : {}),
    pinned: Boolean(row.pinned),
    status: row.status,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    viewCount: row.view_count,
  };
}

export function initAnnouncements(db) {
  db.exec(SCHEMA);
  const count = Number(db.prepare('SELECT COUNT(*) AS n FROM announcements').get()?.n || 0);
  if (count === 0) {
    const insert = db.prepare(`
      INSERT INTO announcements (title, category, summary, body, pinned, status, published_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'published', ?, ?, ?)
    `);
    const base = nowMs();
    SEED.forEach((item, index) => {
      const at = base - (index + 1) * 86_400_000;
      insert.run(item.title, item.category, item.summary, item.body.join('\n\n'), item.pinned || 0, at, at, at);
    });
  }
}

export function listPublicAnnouncements(db, query = {}) {
  const pageSize = Math.min(30, Math.max(1, Number(query.pageSize) || 8));
  const page = Math.max(1, Number(query.page) || 1);
  const category = String(query.category || 'all');
  const search = String(query.search || '').trim().slice(0, 80);
  const clauses = ["status = 'published'"];
  const args = [];
  if (CATEGORY_KEYS.has(category)) { clauses.push('category = ?'); args.push(category); }
  if (search) { clauses.push('(title LIKE ? OR summary LIKE ? OR body LIKE ?)'); args.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  const where = clauses.join(' AND ');
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM announcements WHERE ${where}`).get(...args)?.n || 0);
  const rows = db.prepare(`SELECT * FROM announcements WHERE ${where} ORDER BY pinned DESC, published_at DESC LIMIT ? OFFSET ?`)
    .all(...args, pageSize, (page - 1) * pageSize);
  const counts = Object.fromEntries(ANNOUNCEMENT_CATEGORIES.map((item) => [item.key, 0]));
  for (const row of db.prepare("SELECT category, COUNT(*) AS n FROM announcements WHERE status = 'published' GROUP BY category").all()) {
    counts[row.category] = row.n;
  }
  return { items: rows.map((row) => view(row, { includeBody: false })), total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)), category, search, counts };
}

export function getPublicAnnouncement(db, id) {
  const key = Number(id);
  if (!Number.isSafeInteger(key) || key <= 0) throw new AppError('ANNOUNCEMENT_NOT_FOUND', '公告不存在或尚未发布', 404);
  const row = db.prepare("SELECT * FROM announcements WHERE id = ? AND status = 'published'").get(key);
  if (!row) throw new AppError('ANNOUNCEMENT_NOT_FOUND', '公告不存在或尚未发布', 404);
  db.prepare('UPDATE announcements SET view_count = view_count + 1 WHERE id = ?').run(key);
  return view({ ...row, view_count: row.view_count + 1 });
}

export function listAdminAnnouncements(db, query = {}) {
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize) || 20));
  const page = Math.max(1, Number(query.page) || 1);
  const status = String(query.status || 'all');
  const search = String(query.search || '').trim().slice(0, 80);
  const clauses = ['1 = 1'];
  const args = [];
  if (status === 'published' || status === 'draft') { clauses.push('status = ?'); args.push(status); }
  if (search) { clauses.push('(title LIKE ? OR summary LIKE ? OR body LIKE ?)'); args.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  const where = clauses.join(' AND ');
  const total = Number(db.prepare(`SELECT COUNT(*) AS n FROM announcements WHERE ${where}`).get(...args)?.n || 0);
  const items = db.prepare(`SELECT * FROM announcements WHERE ${where} ORDER BY pinned DESC, published_at DESC LIMIT ? OFFSET ?`)
    .all(...args, pageSize, (page - 1) * pageSize).map((row) => view(row));
  const stats = db.prepare("SELECT status, COUNT(*) AS n FROM announcements GROUP BY status").all();
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)), stats: Object.fromEntries(stats.map((row) => [row.status, row.n])) };
}

function validateInput(input, { creating = true } = {}) {
  const title = textValue(input.title, 120);
  const body = textValue(input.body, 20000);
  const summary = textValue(input.summary, 300);
  const category = CATEGORY_KEYS.has(String(input.category)) ? String(input.category) : 'latest';
  const status = input.status === 'draft' ? 'draft' : 'published';
  if (title.length < 2) throw new AppError('ANNOUNCEMENT_TITLE', '公告标题至少需要 2 个字符', 400);
  if (body.length < 10) throw new AppError('ANNOUNCEMENT_BODY', '公告正文至少需要 10 个字符', 400);
  let publishedAt = Number(input.publishedAt);
  if (!Number.isFinite(publishedAt) || publishedAt <= 0) publishedAt = nowMs();
  if (publishedAt < 1_000_000_000_000) publishedAt *= 1000;
  return { title, body, summary, category, status, pinned: input.pinned ? 1 : 0, publishedAt };
}

export function createAnnouncement(db, input = {}) {
  const value = validateInput(input);
  const now = nowMs();
  const result = db.prepare(`
    INSERT INTO announcements (title, category, summary, body, pinned, status, published_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(value.title, value.category, value.summary, value.body, value.pinned, value.status, value.publishedAt, now, now);
  return view(db.prepare('SELECT * FROM announcements WHERE id = ?').get(Number(result.lastInsertRowid)));
}

export function updateAnnouncement(db, id, input = {}) {
  const row = db.prepare('SELECT * FROM announcements WHERE id = ?').get(Number(id));
  if (!row) throw new AppError('ANNOUNCEMENT_NOT_FOUND', '公告不存在', 404);
  const merged = {
    title: input.title ?? row.title, category: input.category ?? row.category,
    summary: input.summary ?? row.summary, body: input.body ?? row.body,
    pinned: input.pinned ?? Boolean(row.pinned), status: input.status ?? row.status,
    publishedAt: input.publishedAt ?? row.published_at,
  };
  const value = validateInput(merged, { creating: false });
  db.prepare(`UPDATE announcements SET title = ?, category = ?, summary = ?, body = ?, pinned = ?, status = ?, published_at = ?, updated_at = ? WHERE id = ?`)
    .run(value.title, value.category, value.summary, value.body, value.pinned, value.status, value.publishedAt, nowMs(), row.id);
  return view(db.prepare('SELECT * FROM announcements WHERE id = ?').get(row.id));
}

export function deleteAnnouncement(db, id) {
  const row = db.prepare('SELECT id, title FROM announcements WHERE id = ?').get(Number(id));
  if (!row) throw new AppError('ANNOUNCEMENT_NOT_FOUND', '公告不存在', 404);
  db.prepare('DELETE FROM announcements WHERE id = ?').run(row.id);
  return { id: row.id, title: row.title };
}

export function announcementCategories() { return ANNOUNCEMENT_CATEGORIES; }
