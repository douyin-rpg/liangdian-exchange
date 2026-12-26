import { AppError, notFound } from './errors.js';
import { getBusinessSettings } from './account.js';
import { withTransaction } from './db.js';

const SUPPORT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS support_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT 'general',
    status TEXT NOT NULL DEFAULT 'bot' CHECK (status IN ('bot', 'waiting', 'assigned', 'closed')),
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    assigned_admin_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_message_at INTEGER NOT NULL,
    user_last_read_at INTEGER,
    admin_last_read_at INTEGER,
    first_response_at INTEGER,
    escalated_at INTEGER,
    closed_at INTEGER,
    rating INTEGER CHECK (rating BETWEEN 1 AND 5),
    rating_comment TEXT,
    rated_at INTEGER,
    unread_user INTEGER NOT NULL DEFAULT 0,
    unread_admin INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_support_conv_user
    ON support_conversations(user_id, last_message_at DESC);
  CREATE INDEX IF NOT EXISTS idx_support_conv_work
    ON support_conversations(status, last_message_at DESC);
  CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
    sender TEXT NOT NULL CHECK (sender IN ('user', 'bot', 'agent', 'system')),
    admin_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
    admin_name TEXT,
    body TEXT NOT NULL,
    meta TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_support_messages_conversation
    ON support_messages(conversation_id, id);
  CREATE TABLE IF NOT EXISTS support_quick_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS support_ai_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    endpoint TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    system_prompt TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );
`;

export const SUPPORT_TOPICS = Object.freeze([
  { id: 'deposit', label: '充值到账', prompt: '我的充值还没有到账，怎么办？' },
  { id: 'withdraw', label: '提现审核', prompt: '提现一般多久可以到账？' },
  { id: 'kyc', label: '身份认证', prompt: '身份认证需要准备什么材料？' },
  { id: 'security', label: '账户安全', prompt: '如何提升我的账户安全性？' },
  { id: 'trading', label: '交易问题', prompt: '现货交易的市价单和限价单有什么区别？' },
  { id: 'app', label: '安装到桌面', prompt: '怎样把 Lumen 安装到手机主屏幕？' },
  { id: 'human', label: '转人工客服', prompt: '我要转人工客服' },
]);

export const SUPPORT_STATUS_LABELS = Object.freeze({
  bot: '智能客服',
  waiting: '等待人工客服',
  assigned: '人工客服处理中',
  closed: '已结束',
});

export const SUPPORT_PRIORITY_LABELS = Object.freeze({
  low: '低',
  normal: '普通',
  high: '高',
  urgent: '紧急',
});

const TOPIC_NAMES = Object.fromEntries(SUPPORT_TOPICS.map((topic) => [topic.id, topic.label]));
const VALID_PRIORITIES = new Set(Object.keys(SUPPORT_PRIORITY_LABELS));
const VALID_TOPICS = new Set(Object.keys(TOPIC_NAMES));
const MAX_MESSAGE_LENGTH = 2000;

const DEFAULT_SUGGESTIONS = [
  '充值没有到账怎么办？',
  '提现一般多久到账？',
  '身份认证需要什么材料？',
  '怎么转人工客服？',
];

const INTENTS = [
  {
    id: 'human',
    keywords: ['转人工', '人工客服', '真人客服', '人工', '专员', '投诉', '举报', '客服电话'],
    answer: '',
  },
  {
    id: 'deposit',
    keywords: ['充值', '入账', '未到账', '没到账', '没有到账', '链上转账', 'txid', 'tx hash', '交易哈希', 'trc20', 'erc20'],
    answer: () => '充值 USDT 时，请在「钱包 → 充值」选择网络，并只向你的专属地址转入相同网络的 USDT。转账达到页面要求的网络确认数后会自动入账，无需人工审核。\n\n如果链上已经确认但余额未变化，请把交易哈希（TxID）、转账网络和金额发给人工客服，我们会为你核对。',
    suggestions: ['充值没有到账怎么办？', '转人工客服'],
  },
  {
    id: 'withdraw',
    keywords: ['提现', '出金', '提现手续费', '提现冻结', '提现审核'],
    answer: (db) => {
      const fee = getBusinessSettings(db).withdrawalFeePercent;
      return `提现前需要完成 Lv1 基础身份认证，并先绑定本人的 USDT 地址。提交申请后由平台审核，通过后才会进入链上打款流程。\n\n当前提现手续费为申请金额的 ${fee}%，最低/最高提现金额以钱包页展示为准。如果提现长时间处于待审核状态，请提供提现编号并联系人工客服。`;
    },
    suggestions: ['如何绑定提现地址？', '身份认证需要什么材料？', '转人工客服'],
  },
  {
    id: 'kyc',
    keywords: ['身份认证', '实名认证', '实名', 'kyc', '证件', '护照', '身份证', '人脸'],
    answer: () => 'Lv1 基础身份认证需要填写与证件一致的姓名、证件号码，并上传证件照；审核通过后可解锁提现、绑定钱包地址和银行卡。\n\nLv2 高级认证还需上传手持证件自拍。所有材料由管理员人工审核，请确保证件清晰、在有效期内，提交后留意审核结果。',
    suggestions: ['查看认证状态', '转人工客服'],
  },
  {
    id: 'contracts',
    keywords: ['合约', '杠杆', '强平', '爆仓', '保证金', '永续', '做多', '做空', '止盈', '止损'],
    answer: () => '合约交易使用 USDT 作为保证金，支持做多、做空、逐仓杠杆及止盈止损。标记价格来自实时公开行情，当保证金率不足时会触发强平并自动平仓。\n\n请先了解强平规则，并根据自身风险承受能力控制仓位和杠杆倍数。',
    suggestions: ['合约强平怎么计算？', '转人工客服'],
  },
  {
    id: 'loans',
    keywords: ['借币', '借款', '借入', '贷款', '借贷', '质押借币'],
    answer: () => '「借币」使用 USDT 作为保证金，系统会按 LTV 规则锁定保证金，并把借入的资产划入钱包。利息按实际借用时间计算，还清本息后会释放保证金。\n\n当 LTV 达到强平线时，系统可能执行强制平仓来偿还债务。具体可借额度请以借币页面为准。',
    suggestions: ['借币利息怎么算？', '转人工客服'],
  },
  {
    id: 'lockup',
    keywords: ['锁仓', '锁仓挖矿', '定期产品', '锁仓产品', '锁仓收益', '提前赎回'],
    answer: () => '锁仓产品按页面显示的期限和日收益率单利计息，到期可一次性返还本金与收益。部分产品支持提前赎回，但可能收取违约金或不结算收益，具体以产品说明为准。\n\n你可以直接在「锁仓挖矿」页面选择合适的期限并开始锁仓。',
    suggestions: ['锁仓可以提前赎回吗？', '转人工客服'],
  },
  {
    id: 'swap',
    keywords: ['兑换', '闪兑', '币币兑换', '兑换手续费', '换币'],
    answer: () => '「兑换」支持账户内 USDT 与已上架平台币之间的即时兑换。系统参考实时公开价格计算预估到账，并扣除兑换手续费，成交后余额会立即更新并写入资金账单。\n\n最终汇率、手续费和到账数量请以确认页为准。',
    suggestions: ['兑换手续费是多少？', '转人工客服'],
  },
  {
    id: 'referral',
    keywords: ['邀请', '邀请码', '团队', '返利', '推荐', '拉新', '三代'],
    answer: () => '你可以在「团队」和「分享」页面查看邀请码、邀请链接、三级团队成员以及返利记录。好友通过你的链接注册后，会绑定邀请关系。\n\n当被邀请好友的充值审核通过后，系统会按当前规则将对应比例的返利发放到你的可用余额。',
    suggestions: ['返利规则是什么？', '转人工客服'],
  },
  {
    id: 'security',
    keywords: ['密码', '2fa', '两步验证', '安全设置', '登录异常', '被盗', '钓鱼', '账户安全'],
    answer: () => '请勿向任何人透露登录密码、验证码或钱包私钥。你可以在「我的 → 设置 → 安全」修改登录密码；如怀疑账号异常，请尽快修改密码并联系人工客服。\n\n平台工作人员不会向你索取密码或验证码。',
    suggestions: ['如何修改登录密码？', '转人工客服'],
  },
  {
    id: 'app',
    keywords: ['安装', '下载', 'pwa', '主屏幕', '桌面', 'app', '安卓', '苹果', 'ios', '鸿蒙', 'harmonyos'],
    answer: () => '打开「/download」官方安装页，页面会识别你的设备并给出对应步骤：iPhone / iPad 使用 Safari 的「分享 → 添加到主屏幕」；Android 使用 Chrome 菜单中的「安装应用 / 添加到主屏幕」；HarmonyOS 在浏览器菜单中选择「添加到桌面」。\n\n这是浏览器安装的网页应用，不是 App Store / IPA / APK 原生包。',
    suggestions: ['打开官方安装页', '转人工客服'],
    href: '#/download',
  },
  {
    id: 'markets',
    keywords: ['行情', 'k线', '盘口', '涨跌', '市值', '交易所', '币价', '价格'],
    answer: () => '行情页提供公开市场的实时价格、24 小时涨跌、成交额与市值；交易台提供实时 K 线、十档盘口和下单入口。\n\n公开行情数据来自第三方聚合，仅供参考，请结合自身风险承受能力独立判断。',
    suggestions: ['如何看 K 线？', '转人工客服'],
  },
  {
    id: 'trade',
    keywords: ['现货', '市价单', '限价单', '下单', '买币', '卖币', '交易台', '委托', '撤单'],
    answer: () => '现货交易台支持市价单和限价单。市价单会按当前公开市场价格立即成交；限价单会进入「当前委托」，只有价格达到你的委托价后才会成交，未成交前可以撤单。\n\n下单前请确认交易对、买卖方向、数量与可用余额。',
    suggestions: ['怎么看现货 K 线？', '转人工客服'],
  },
  {
    id: 'ledger',
    keywords: ['账单', '流水', '资金记录', '导出', 'csv'],
    answer: () => '「账单」页汇总充值、提现、现货交易、锁仓、利息与返利等余额变动，最多展示最近 200 条，并支持导出 CSV。\n\n如果你对某笔资金变动有疑问，可以携带流水时间与金额联系人工客服核对。',
    suggestions: ['转人工客服'],
  },
];

function cleanMessage(raw) {
  const text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) throw new AppError('INVALID_SUPPORT_MESSAGE', '请输入消息内容', 400);
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw new AppError('SUPPORT_MESSAGE_TOO_LONG', `消息不能超过 ${MAX_MESSAGE_LENGTH} 个字符`, 400);
  }
  return text;
}

function parseMeta(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function messageView(row) {
  const meta = parseMeta(row.meta);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    sender: row.sender,
    body: row.body,
    meta,
    adminId: row.admin_id ?? null,
    adminName: row.admin_name || null,
    createdAt: Number(row.created_at),
  };
}

function summaryView(row) {
  return {
    id: row.id,
    userId: row.user_id,
    subject: row.subject,
    topic: row.topic,
    topicLabel: TOPIC_NAMES[row.topic] || '在线客服咨询',
    status: row.status,
    statusLabel: SUPPORT_STATUS_LABELS[row.status] || row.status,
    priority: row.priority || 'normal',
    priorityLabel: SUPPORT_PRIORITY_LABELS[row.priority || 'normal'] || '普通',
    assignedAdminId: row.assigned_admin_id ?? null,
    assignedName: row.assigned_admin_name || null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    lastMessageAt: Number(row.last_message_at),
    closedAt: row.closed_at == null ? null : Number(row.closed_at),
    firstResponseAt: row.first_response_at == null ? null : Number(row.first_response_at),
    rating: row.rating ?? null,
    ratingComment: row.rating_comment || '',
    unreadUser: Number(row.unread_user || 0),
    unreadAdmin: Number(row.unread_admin || 0),
    lastMessage: row.last_message || '',
    lastSender: row.last_sender || null,
    messageCount: Number(row.message_count || 0),
  };
}

const CONVERSATION_SELECT = `
  SELECT c.*, u.username, u.display_name AS user_display_name,
    a.display_name AS assigned_admin_name,
    (SELECT m.body FROM support_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message,
    (SELECT m.sender FROM support_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_sender,
    (SELECT COUNT(*) FROM support_messages m WHERE m.conversation_id = c.id) AS message_count
  FROM support_conversations c
  JOIN users u ON u.id = c.user_id
  LEFT JOIN admin_users a ON a.id = c.assigned_admin_id
`;

function ownedConversationRow(db, userId, id) {
  const row = db.prepare(`${CONVERSATION_SELECT} WHERE c.id = ? AND c.user_id = ?`).get(id, userId);
  if (!row) throw notFound('客服会话不存在');
  return row;
}

function anyConversationRow(db, id) {
  const row = db.prepare(`${CONVERSATION_SELECT} WHERE c.id = ?`).get(id);
  if (!row) throw notFound('客服会话不存在');
  return row;
}

function messagesFor(db, conversationId) {
  return db.prepare(
    'SELECT * FROM support_messages WHERE conversation_id = ? ORDER BY id ASC',
  ).all(conversationId).map(messageView);
}

function insertMessage(db, conversationId, sender, body, { admin = null, meta = null, createdAt = Date.now() } = {}) {
  const info = db.prepare(`
    INSERT INTO support_messages (conversation_id, sender, admin_id, admin_name, body, meta, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    conversationId,
    sender,
    admin ? admin.id : null,
    admin ? (admin.displayName || admin.username || '平台专员') : null,
    body,
    meta ? JSON.stringify(meta) : null,
    createdAt,
  );
  return Number(info.lastInsertRowid);
}

function detectIntent(db, text) {
  const input = String(text || '').toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const intent of INTENTS) {
    let score = 0;
    for (const keyword of intent.keywords) {
      if (input.includes(keyword.toLowerCase())) score += Math.max(1, keyword.length);
    }
    if (score > bestScore) {
      best = intent;
      bestScore = score;
    }
  }
  if (best) {
    const answer = typeof best.answer === 'function' ? best.answer(db) : best.answer;
    return {
      id: best.id,
      answer,
      meta: best.suggestions ? { suggestions: best.suggestions } : null,
    };
  }
  if (/^(你好|您好|嗨|hi|hello|在吗|有人吗|哈喽)[!！。.?\s]*$/i.test(input) || input.length <= 3) {
    return {
      id: 'greeting',
      answer: '你好，我是 Lumen 智能客服。请直接描述你遇到的问题，或选择下方的常见话题；需要专员跟进时发送「转人工客服」即可。',
      meta: { suggestions: DEFAULT_SUGGESTIONS },
    };
  }
  if (/(谢谢|感谢|thanks|thank you|解决了)/i.test(input)) {
    return {
      id: 'thanks',
      answer: '不客气，很高兴能帮到你。如果还有其他问题，可以继续留言，或随时发起新的咨询。',
      meta: { suggestions: ['转人工客服', '返回总览'] },
    };
  }
  return {
    id: 'fallback',
    answer: '我暂时没有找到完全匹配的答案。你可以换一种说法，或补充更多细节；如果问题仍未解决，可以发送「转人工客服」，由专员继续为你跟进。',
    meta: { suggestions: DEFAULT_SUGGESTIONS },
  };
}

export function initSupport(db) {
  db.exec(SUPPORT_SCHEMA);
  const replies = Number(db.prepare('SELECT COUNT(*) AS n FROM support_quick_replies').get()?.n || 0);
  if (replies === 0) {
    const seedAt = Date.now();
    const items = [
      ['问候', '您好，我是 Lumen 在线客服。请问有什么可以帮您？'],
      ['充值核查', '您好，请提供充值交易哈希（TxID）、网络（TRC20 / ERC20）和转账金额，我们马上为您核查。'],
      ['提现进度', '您好，提现需先完成 Lv1 基础认证并绑定地址。请提供提现编号，我们会尽快为您查询审核进度。'],
      ['身份认证', '请提交清晰、完整且在有效期内的证件照片；Lv1 基础认证审核通过后即可申请提现。'],
      ['确认转人工', '已为您转接人工客服，请稍候。'],
      ['结束语', '感谢您的咨询。如还有其他问题，可随时重新打开会话或新建咨询。'],
    ];
    const insert = db.prepare('INSERT INTO support_quick_replies (title, content, sort_order, enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)');
    items.forEach(([title, content], index) => insert.run(title, content, (index + 1) * 10, seedAt, seedAt));
  }
  db.prepare(`INSERT OR IGNORE INTO support_ai_settings (id, updated_at) VALUES (1, ?)`).run(Date.now());
}

export function supportOverview(db, userId) {
  const rows = db.prepare(`
    ${CONVERSATION_SELECT}
    WHERE c.user_id = ?
    ORDER BY c.last_message_at DESC, c.id DESC
    LIMIT 50
  `).all(userId);
  return {
    conversations: rows.map(summaryView),
    quickTopics: SUPPORT_TOPICS,
    service: {
      bot: 'online',
      human: 'workbench',
      notice: '智能客服 7×24 小时在线；需要人工协助时会话将进入客服工作台，由专员回复。',
    },
    statusLabels: SUPPORT_STATUS_LABELS,
  };
}

export function createSupportConversation(db, userId, input = {}) {
  const topic = VALID_TOPICS.has(input.topic) ? input.topic : 'general';
  const subject = TOPIC_NAMES[topic] || '在线客服咨询';
  const now = Date.now();
  let conversationId;
  withTransaction(db, () => {
    const info = db.prepare(`
      INSERT INTO support_conversations
        (user_id, subject, topic, status, priority, created_at, updated_at, last_message_at, user_last_read_at)
      VALUES (?, ?, ?, 'bot', 'normal', ?, ?, ?, ?)
    `).run(userId, subject, topic, now, now, now, now);
    conversationId = Number(info.lastInsertRowid);
    insertMessage(
      db,
      conversationId,
      'bot',
      '你好，我是 Lumen 智能客服。我可以帮你了解充值到账、提现审核、身份认证、交易与账户安全等问题。\n请直接描述你的问题，或点击下方常见话题；需要专员跟进时，发送「转人工客服」即可。',
      { meta: { suggestions: DEFAULT_SUGGESTIONS }, createdAt: now },
    );
  });
  return getSupportConversation(db, userId, conversationId);
}

export function getSupportConversation(db, userId, conversationId) {
  const row = ownedConversationRow(db, userId, conversationId);
  if (Number(row.unread_user || 0) > 0 || !row.user_last_read_at) {
    const now = Date.now();
    db.prepare('UPDATE support_conversations SET unread_user = 0, user_last_read_at = ? WHERE id = ?')
      .run(now, conversationId);
    row.unread_user = 0;
    row.user_last_read_at = now;
  }
  return { conversation: summaryView(row), messages: messagesFor(db, conversationId) };
}

function escalateInside(db, conversationId, { reason = '用户请求转人工客服' } = {}) {
  const now = Date.now();
  db.prepare(`
    UPDATE support_conversations
    SET status = 'waiting', escalated_at = COALESCE(escalated_at, ?),
        unread_admin = unread_admin + 1, updated_at = ?, last_message_at = ?
    WHERE id = ? AND status = 'bot'
  `).run(now, now, now, conversationId);
  insertMessage(
    db,
    conversationId,
    'system',
    '已收到你的转接请求。人工客服会在工作台查看并回复，你无需重复发送，也可以继续补充问题。',
    { meta: { reason }, createdAt: now },
  );
}

export async function sendSupportMessage(db, userId, conversationId, input = {}) {
  const body = cleanMessage(input.body);
  let botMode = false;
  withTransaction(db, () => {
    const row = ownedConversationRow(db, userId, conversationId);
    if (row.status === 'closed') {
      throw new AppError('SUPPORT_CONVERSATION_CLOSED', '本次会话已结束，请新建咨询或重新打开会话', 409);
    }
    const now = Date.now();
    insertMessage(db, conversationId, 'user', body, { createdAt: now });
    if (row.status === 'bot') {
      botMode = true;
      db.prepare('UPDATE support_conversations SET updated_at = ?, last_message_at = ?, user_last_read_at = ? WHERE id = ?')
        .run(now, now, now, conversationId);
    } else {
      db.prepare(`
        UPDATE support_conversations
        SET updated_at = ?, last_message_at = ?, user_last_read_at = ?,
            unread_admin = unread_admin + 1
        WHERE id = ?
      `).run(now, now, now, conversationId);
    }
  });
  if (botMode) {
    const intent = detectIntent(db, body);
    if (intent.id === 'human') {
      withTransaction(db, () => {
        const row = ownedConversationRow(db, userId, conversationId);
        if (row.status === 'bot') escalateInside(db, conversationId, { reason: '用户主动请求人工客服' });
      });
      return getSupportConversation(db, userId, conversationId);
    }
    let answer = intent.answer;
    let meta = intent.meta || {};
    const ai = readAiSettings(db);
    if (ai.enabled && ai.apiKey && ai.endpoint && ai.model) {
      try {
        const history = db.prepare('SELECT sender, body FROM support_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 16').all(conversationId).reverse();
        const messages = [{ role: 'system', content: ai.systemPrompt }];
        for (const item of history) {
          if (item.sender === 'user') messages.push({ role: 'user', content: item.body });
          else if (item.sender === 'bot' || item.sender === 'agent') messages.push({ role: 'assistant', content: item.body });
        }
        const aiText = await callSupportAi(ai, messages);
        if (aiText) { answer = aiText; meta = { ...meta, generatedBy: 'ai' }; }
      } catch {
        meta = { ...meta, generatedBy: 'rules', aiFallback: true };
      }
    }
    withTransaction(db, () => {
      const row = ownedConversationRow(db, userId, conversationId);
      if (row.status !== 'bot') return;
      insertMessage(db, conversationId, 'bot', answer, { meta, createdAt: Date.now() });
      db.prepare('UPDATE support_conversations SET updated_at = ?, last_message_at = ?, user_last_read_at = ?, unread_user = 0 WHERE id = ?')
        .run(Date.now(), Date.now(), Date.now(), conversationId);
    });
  }
  return getSupportConversation(db, userId, conversationId);
}

/* ---------- AI settings and agent quick replies ---------- */

const DEFAULT_AI_PROMPT = '你是 Lumen Exchange 的在线客服。请用简洁、友善、准确的中文回答用户关于充值、提现、KYC、交易、合约、机器人和 PWA 安装的问题。不要承诺收益，不要索要密码、验证码或私钥；遇到账户调查或投诉，请引导用户转人工客服。';

function readAiSettings(db) {
  const row = db.prepare('SELECT * FROM support_ai_settings WHERE id = 1').get() || {};
  return {
    enabled: Boolean(row.enabled),
    endpoint: String(row.endpoint || ''),
    model: String(row.model || ''),
    apiKey: String(row.api_key || ''),
    systemPrompt: String(row.system_prompt || DEFAULT_AI_PROMPT) || DEFAULT_AI_PROMPT,
    updatedAt: row.updated_at || null,
  };
}

export function getSupportAiSettings(db) {
  const value = readAiSettings(db);
  return { enabled: value.enabled, endpoint: value.endpoint, model: value.model, hasApiKey: Boolean(value.apiKey), systemPrompt: value.systemPrompt, updatedAt: value.updatedAt };
}

export function saveSupportAiSettings(db, input = {}) {
  const current = readAiSettings(db);
  const endpoint = String(input.endpoint ?? current.endpoint).trim().slice(0, 400);
  const model = String(input.model ?? current.model).trim().slice(0, 120);
  const systemPrompt = String(input.systemPrompt ?? current.systemPrompt).trim().slice(0, 3000) || DEFAULT_AI_PROMPT;
  let apiKey = current.apiKey;
  if (input.clearApiKey) apiKey = '';
  if (typeof input.apiKey === 'string' && input.apiKey.trim()) apiKey = input.apiKey.trim().slice(0, 500);
  const enabled = input.enabled === undefined ? current.enabled : Boolean(input.enabled);
  if (endpoint) {
    let parsed;
    try { parsed = new URL(endpoint); } catch { throw new AppError('AI_CONFIG_INVALID', 'AI 接口地址必须是合法的 HTTP(S) URL', 400); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new AppError('AI_CONFIG_INVALID', 'AI 接口地址仅支持 HTTP 或 HTTPS', 400);
  }
  if (enabled && (!endpoint || !model || !apiKey)) throw new AppError('AI_CONFIG_INCOMPLETE', '启用 AI 回复前，请填写接口地址、模型名称与 API Key', 400);
  db.prepare(`UPDATE support_ai_settings SET enabled = ?, endpoint = ?, model = ?, api_key = ?, system_prompt = ?, updated_at = ? WHERE id = 1`)
    .run(enabled ? 1 : 0, endpoint, model, apiKey, systemPrompt, Date.now());
  return getSupportAiSettings(db);
}

async function callSupportAi(settings, messages) {
  const target = /\/chat\/completions\/?$/.test(settings.endpoint)
    ? settings.endpoint
    : `${settings.endpoint.replace(/\/$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
      body: JSON.stringify({ model: settings.model, messages, temperature: 0.25, max_tokens: 500 }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`AI HTTP ${response.status}`);
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text ?? '';
    const text = Array.isArray(content) ? content.map((item) => item?.text || '').join('\n') : String(content || '');
    return text.trim().slice(0, 4000);
  } finally {
    clearTimeout(timer);
  }
}

export async function testSupportAiConnection(db, override = {}) {
  const current = readAiSettings(db);
  const endpoint = String(override.endpoint ?? current.endpoint).trim();
  const model = String(override.model ?? current.model).trim();
  const apiKey = String(override.apiKey || current.apiKey).trim();
  if (!endpoint || !model || !apiKey) throw new AppError('AI_CONFIG_INCOMPLETE', '请先填写接口地址、模型名称与 API Key', 400);
  try {
    const reply = await callSupportAi({ endpoint, model, apiKey, systemPrompt: current.systemPrompt }, [
      { role: 'user', content: '请只回复：连接成功' },
    ]);
    if (!reply) throw new Error('empty response');
    return { ok: true, preview: reply.slice(0, 160) };
  } catch (error) {
    throw new AppError('AI_CONNECTION_FAILED', `AI 接口连接失败：${String(error.message || error).slice(0, 180)}`, 502);
  }
}

function quickReplyView(row) {
  return { id: row.id, title: row.title, content: row.content, sortOrder: row.sort_order, enabled: Boolean(row.enabled), createdAt: row.created_at, updatedAt: row.updated_at };
}

export function listSupportQuickReplies(db) {
  return db.prepare('SELECT * FROM support_quick_replies ORDER BY sort_order, id').all().map(quickReplyView);
}

function quickReplyInput(input, existing = null) {
  const title = String(input.title ?? existing?.title ?? '').trim().slice(0, 80);
  const content = String(input.content ?? existing?.content ?? '').trim().slice(0, 2000);
  if (title.length < 1) throw new AppError('QUICK_REPLY_TITLE', '请填写快捷话术标题', 400);
  if (content.length < 2) throw new AppError('QUICK_REPLY_CONTENT', '快捷话术内容至少需要 2 个字符', 400);
  return { title, content, sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : Number(existing?.sort_order || 0), enabled: input.enabled === undefined ? Boolean(existing?.enabled ?? true) : Boolean(input.enabled) };
}

export function createSupportQuickReply(db, input = {}) {
  const value = quickReplyInput(input);
  const now = Date.now();
  const info = db.prepare('INSERT INTO support_quick_replies (title, content, sort_order, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(value.title, value.content, value.sortOrder, value.enabled ? 1 : 0, now, now);
  return quickReplyView(db.prepare('SELECT * FROM support_quick_replies WHERE id = ?').get(Number(info.lastInsertRowid)));
}

export function updateSupportQuickReply(db, id, input = {}) {
  const row = db.prepare('SELECT * FROM support_quick_replies WHERE id = ?').get(Number(id));
  if (!row) throw notFound('快捷话术不存在');
  const value = quickReplyInput({ ...input }, row);
  db.prepare('UPDATE support_quick_replies SET title = ?, content = ?, sort_order = ?, enabled = ?, updated_at = ? WHERE id = ?').run(value.title, value.content, value.sortOrder, value.enabled ? 1 : 0, Date.now(), row.id);
  return quickReplyView(db.prepare('SELECT * FROM support_quick_replies WHERE id = ?').get(row.id));
}

export function deleteSupportQuickReply(db, id) {
  const result = db.prepare('DELETE FROM support_quick_replies WHERE id = ?').run(Number(id));
  if (!result.changes) throw notFound('快捷话术不存在');
  return { id: Number(id), deleted: true };
}

export function escalateSupportConversation(db, userId, conversationId) {
  withTransaction(db, () => {
    const row = ownedConversationRow(db, userId, conversationId);
    if (row.status === 'closed') {
      throw new AppError('SUPPORT_CONVERSATION_CLOSED', '本次会话已结束，请新建咨询或重新打开会话', 409);
    }
    if (row.status === 'bot') escalateInside(db, conversationId);
  });
  return getSupportConversation(db, userId, conversationId);
}

export function reopenSupportConversation(db, userId, conversationId) {
  withTransaction(db, () => {
    const row = ownedConversationRow(db, userId, conversationId);
    if (row.status !== 'closed') return;
    const now = Date.now();
    db.prepare(`
      UPDATE support_conversations
      SET status = 'waiting', closed_at = NULL, escalated_at = COALESCE(escalated_at, ?),
          unread_admin = unread_admin + 1, updated_at = ?, last_message_at = ?
      WHERE id = ?
    `).run(now, now, now, conversationId);
    insertMessage(
      db,
      conversationId,
      'system',
      '你已重新打开本次会话，人工客服会继续跟进。',
      { createdAt: now },
    );
  });
  return getSupportConversation(db, userId, conversationId);
}

export function closeSupportConversation(db, userId, conversationId) {
  withTransaction(db, () => {
    const row = ownedConversationRow(db, userId, conversationId);
    if (row.status === 'closed') return;
    const now = Date.now();
    db.prepare(`
      UPDATE support_conversations
      SET status = 'closed', closed_at = ?, updated_at = ?, last_message_at = ?, unread_admin = 0
      WHERE id = ?
    `).run(now, now, now, conversationId);
    insertMessage(
      db,
      conversationId,
      'system',
      '你已结束本次会话。感谢你的反馈，如果问题仍未解决，可以重新打开或新建咨询。',
      { createdAt: now },
    );
  });
  return getSupportConversation(db, userId, conversationId);
}

export function rateSupportConversation(db, userId, conversationId, input = {}) {
  const row = ownedConversationRow(db, userId, conversationId);
  if (row.status !== 'closed') {
    throw new AppError('SUPPORT_NOT_CLOSED', '会话结束后才可以评价本次服务', 400);
  }
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new AppError('INVALID_SUPPORT_RATING', '请选择 1–5 星评价', 400);
  }
  const comment = String(input.comment ?? '').trim().slice(0, 500);
  const now = Date.now();
  db.prepare(`
    UPDATE support_conversations
    SET rating = ?, rating_comment = ?, rated_at = ?, updated_at = ?
    WHERE id = ?
  `).run(rating, comment, now, now, conversationId);
  return getSupportConversation(db, userId, conversationId);
}

function adminStats(db) {
  const row = db.prepare(`
    SELECT
      COUNT(*) AS all_count,
      SUM(CASE WHEN status = 'bot' THEN 1 ELSE 0 END) AS bot_count,
      SUM(CASE WHEN status = 'waiting' THEN 1 ELSE 0 END) AS waiting_count,
      SUM(CASE WHEN status = 'assigned' THEN 1 ELSE 0 END) AS assigned_count,
      SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closed_count,
      SUM(CASE WHEN status IN ('waiting','assigned') THEN 1 ELSE 0 END) AS open_count,
      SUM(CASE WHEN status IN ('waiting','assigned') AND unread_admin > 0 THEN 1 ELSE 0 END) AS unread_open_count,
      SUM(CASE WHEN status IN ('waiting','assigned') AND priority IN ('high','urgent') THEN 1 ELSE 0 END) AS priority_count
    FROM support_conversations
  `).get();
  return {
    all: Number(row.all_count || 0),
    bot: Number(row.bot_count || 0),
    waiting: Number(row.waiting_count || 0),
    assigned: Number(row.assigned_count || 0),
    closed: Number(row.closed_count || 0),
    open: Number(row.open_count || 0),
    unreadOpen: Number(row.unread_open_count || 0),
    priority: Number(row.priority_count || 0),
  };
}

export function adminSupportOverview(db, query = {}) {
  const status = ['all', 'bot', 'waiting', 'assigned', 'closed', 'open', 'priority'].includes(query.status)
    ? query.status
    : 'all';
  const search = String(query.search || '').trim().slice(0, 80);
  const pageSize = Math.min(50, Math.max(5, Number(query.pageSize) || 15));
  const page = Math.max(1, Number(query.page) || 1);
  const where = [];
  const params = [];
  if (status === 'open') where.push("c.status IN ('waiting','assigned')");
  else if (status === 'priority') where.push("c.status IN ('waiting','assigned') AND c.priority IN ('high','urgent')");
  else if (status !== 'all') {
    where.push('c.status = ?');
    params.push(status);
  }
  if (search) {
    const escaped = search.replace(/[\\%_]/g, '\\$&');
    where.push("(u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\' OR c.subject LIKE ? ESCAPE '\\' OR c.topic LIKE ? ESCAPE '\\')");
    const pattern = `%${escaped}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`
    SELECT COUNT(*) AS n FROM support_conversations c
    JOIN users u ON u.id = c.user_id
    ${whereSql}
  `).get(...params).n;
  const totalPages = Math.max(1, Math.ceil(Number(total) / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = db.prepare(`
    ${CONVERSATION_SELECT}
    ${whereSql}
    ORDER BY
      CASE WHEN c.status IN ('waiting','assigned') THEN 0 ELSE 1 END,
      CASE WHEN c.status IN ('waiting','assigned') AND c.unread_admin > 0 THEN 0 ELSE 1 END,
      c.last_message_at DESC, c.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, pageSize, (safePage - 1) * pageSize);
  return {
    items: rows.map((row) => ({
      ...summaryView(row),
      username: row.username,
      displayName: row.user_display_name || row.username,
    })),
    total: Number(total),
    page: safePage,
    pageSize,
    totalPages,
    status,
    search,
    stats: adminStats(db),
  };
}

export function getAdminSupportConversation(db, conversationId, { markRead = true } = {}) {
  let row = anyConversationRow(db, conversationId);
  if (markRead && Number(row.unread_admin || 0) > 0) {
    db.prepare('UPDATE support_conversations SET unread_admin = 0, admin_last_read_at = ? WHERE id = ?')
      .run(Date.now(), conversationId);
    row = anyConversationRow(db, conversationId);
  }
  return {
    conversation: {
      ...summaryView(row),
      username: row.username,
      displayName: row.user_display_name || row.username,
    },
    messages: messagesFor(db, conversationId),
  };
}

export function replyToSupportConversation(db, admin, conversationId, input = {}) {
  const body = cleanMessage(input.body);
  let firstResponse = false;
  withTransaction(db, () => {
    const row = anyConversationRow(db, conversationId);
    if (row.status === 'closed') {
      throw new AppError('SUPPORT_CONVERSATION_CLOSED', '该会话已结束，请先重新打开后再回复', 409);
    }
    const now = Date.now();
    firstResponse = !row.first_response_at;
    if (firstResponse) {
      insertMessage(
        db,
        conversationId,
        'system',
        '客服专员已接入本次会话，将为你继续处理。',
        { admin, createdAt: now },
      );
    }
    insertMessage(db, conversationId, 'agent', body, { admin, createdAt: now });
    if (row.priority === 'normal') {
      // Replying is a strong signal for the workbench ordering; priority stays explicit only.
    }
    db.prepare(`
      UPDATE support_conversations
      SET status = 'assigned',
          assigned_admin_id = COALESCE(assigned_admin_id, ?),
          first_response_at = COALESCE(first_response_at, ?),
          admin_last_read_at = ?, unread_admin = 0,
          unread_user = unread_user + 1,
          updated_at = ?, last_message_at = ?
      WHERE id = ?
    `).run(admin.id, now, now, now, now, conversationId);
  });
  return { ...getAdminSupportConversation(db, conversationId, { markRead: false }), firstResponse };
}

export function closeSupportConversationAsAdmin(db, admin, conversationId) {
  withTransaction(db, () => {
    const row = anyConversationRow(db, conversationId);
    if (row.status === 'closed') return;
    const now = Date.now();
    insertMessage(
      db,
      conversationId,
      'system',
      '客服专员已将本次会话标记为已解决。感谢你的反馈，如仍有疑问可以重新打开会话或新建咨询。',
      { admin, createdAt: now },
    );
    db.prepare(`
      UPDATE support_conversations
      SET status = 'closed', closed_at = ?, assigned_admin_id = COALESCE(assigned_admin_id, ?),
          admin_last_read_at = ?, unread_admin = 0, unread_user = unread_user + 1,
          updated_at = ?, last_message_at = ?
      WHERE id = ?
    `).run(now, admin.id, now, now, now, conversationId);
  });
  return getAdminSupportConversation(db, conversationId, { markRead: false });
}

export function reopenSupportConversationAsAdmin(db, admin, conversationId) {
  withTransaction(db, () => {
    const row = anyConversationRow(db, conversationId);
    if (row.status !== 'closed') return;
    const now = Date.now();
    insertMessage(
      db,
      conversationId,
      'system',
      '客服专员重新打开了本次会话，请继续描述你的问题。',
      { admin, createdAt: now },
    );
    db.prepare(`
      UPDATE support_conversations
      SET status = 'assigned', closed_at = NULL, assigned_admin_id = COALESCE(assigned_admin_id, ?),
          admin_last_read_at = ?, unread_admin = 0, unread_user = unread_user + 1,
          updated_at = ?, last_message_at = ?
      WHERE id = ?
    `).run(admin.id, now, now, now, conversationId);
  });
  return getAdminSupportConversation(db, conversationId, { markRead: false });
}

export function setSupportConversationPriority(db, admin, conversationId, input = {}) {
  const priority = String(input.priority || '').toLowerCase();
  if (!VALID_PRIORITIES.has(priority)) {
    throw new AppError('INVALID_SUPPORT_PRIORITY', '优先级不正确', 400);
  }
  const row = anyConversationRow(db, conversationId);
  if (row.status === 'closed') {
    throw new AppError('SUPPORT_CONVERSATION_CLOSED', '已结束的会话不能调整优先级', 409);
  }
  db.prepare('UPDATE support_conversations SET priority = ?, updated_at = ? WHERE id = ?')
    .run(priority, Date.now(), conversationId);
  return getAdminSupportConversation(db, conversationId, { markRead: false });
}
