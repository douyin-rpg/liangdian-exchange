import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  clearedSessionCookie,
  createSession,
  getSessionUser,
  parseCookies,
  publicUser,
  SESSION_COOKIE,
  sessionCookie,
  tokenHash,
} from './auth.js';
import { initAdmin } from './admin.js';
import { createAdminRouter } from './admin-routes.js';
import { loadConfig, PUBLIC_DIR, SANDBOX } from './config.js';
import { ChainWalletService } from './chain-wallet.js';
import { ensureDemoUser, openDatabase } from './db.js';
import { AppError, notFound, unauthorized } from './errors.js';

function normalizedHostHeader(value) {
  const raw = String(value || '').split(',')[0].trim();
  if (!raw) return '';
  try { return new URL(`http://${raw}`).host.toLowerCase(); } catch { return ''; }
}

function isAllowedWriteOrigin(req, origin) {
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const effectiveProto = req.socket?.encrypted ? 'https' : (forwardedProto || 'http');
  if (parsed.protocol !== `${effectiveProto}:`) return false;
  const allowedHosts = [
    normalizedHostHeader(req.headers.host),
    normalizedHostHeader(req.headers['x-forwarded-host']),
  ].filter(Boolean);
  return allowedHosts.includes(parsed.host.toLowerCase());
}
import {
  accountOverview,
  changeAccountPassword,
  createBankCard,
  deleteBankCard,
  getBusinessSettings,
  initAccount,
  kycSummary,
  listBankCards,
  submitKycApplication,
  teamOverview,
  updateUserPreferences,
} from './account.js';
import {
  cancelWithdrawal,
  createAddress,
  deleteAddress,
  fundingOverview,
  initFunding,
  listAddresses,
  submitDeposit,
  submitWithdrawal,
} from './funding.js';
import { MarketDataService } from './live-data.js';
import {
  initLockup,
  listLockupOrders,
  listLockupProducts,
  redeemLockup,
  subscribeLockup,
} from './lockup.js';
import { MarketSimulator } from './market.js';
import { initCoinCatalog } from './coins.js';
import { analyticsOverview, assetReport, captureAnalyticsSnapshots, initAnalytics } from './analytics.js';
import { chartCandles } from './kline.js';
import { storedIconPayload } from './coin-icons.js';
import { executeSwap, initSwap, listSwapTrades, swapConfig, swapQuote } from './swap.js';
import {
  closeContractPosition,
  contractOverview,
  initContracts,
  openContractPosition,
  settleContracts,
  transferContractFunds,
  updateContractProtection,
} from './contracts.js';
import { borrowAsset, initLoans, loanOverview, repayLoan } from './loans.js';
import {
  botDetail,
  botsOverview,
  createBot,
  initBots,
  settleBots,
  stopBot,
} from './bots.js';
import {
  closeSupportConversation,
  createSupportConversation,
  escalateSupportConversation,
  getSupportConversation,
  initSupport,
  rateSupportConversation,
  reopenSupportConversation,
  sendSupportMessage,
  supportOverview,
} from './support.js';
import {
  getPublicAnnouncement,
  initAnnouncements,
  listPublicAnnouncements,
} from './announcements.js';
import {
  authenticateAccount,
  cancelOrder,
  dashboardSnapshot,
  listEarnOrders,
  listEarnProducts,
  listLedger,
  listOrders,
  listTrades,
  portfolioSnapshot,
  redeemEarn,
  registerAccount,
  settleCrossedOrders,
  submitOrder,
  subscribeEarn,
} from './services.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: https://api.coin-stats.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' wss://api.gateio.ws; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  );
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function ok(res, data, status = 200, extraHeaders = {}) {
  sendJson(res, status, { ok: true, data }, extraHeaders);
}

function fail(res, error) {
  const status = error instanceof AppError ? error.status : 500;
  const code = error instanceof AppError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof AppError ? error.message : '服务器开小差了，请查看终端日志';
  sendJson(res, status, { ok: false, error: { code, message } });
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > limit) { tooLarge = true; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new AppError('PAYLOAD_TOO_LARGE', '请求内容过大', 413));
        return;
      }
      if (bytes === 0) { resolve({}); return; }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new AppError('BAD_REQUEST', '请求内容必须是 JSON 对象', 400));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new AppError('BAD_REQUEST', '请求内容不是有效的 JSON', 400));
      }
    });
    req.on('error', reject);
  });
}

function positiveId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError('BAD_REQUEST', '编号不正确', 400);
  return id;
}

function serveStatic(req, res, pathname) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    throw new AppError('METHOD_NOT_ALLOWED', '不支持的请求方法', 405);
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new AppError('BAD_REQUEST', '路径编码不正确', 400);
  }
  if (decoded.includes('\0')) throw new AppError('BAD_REQUEST', '路径不正确', 400);
  // Friendly entry points for the official browser-install page.
  const staticPath = decoded === '/download' || decoded === '/install' ? '/download.html' : decoded;
  const relative = staticPath === '/' ? 'index.html' : staticPath.replace(/^\/+/, '');
  const target = path.resolve(PUBLIC_DIR, relative);
  const publicPrefix = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : PUBLIC_DIR + path.sep;
  if (target !== PUBLIC_DIR && !target.startsWith(publicPrefix)) {
    throw new AppError('FORBIDDEN', '禁止访问该路径', 403);
  }
  if (!existsSync(target)) throw notFound('页面资源不存在');
  const stat = statSync(target);
  if (!stat.isFile()) throw notFound('页面资源不存在');
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(target).on('error', () => res.destroy()).pipe(res);
}

export function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  const db = openDatabase(config.dbPath);
  initCoinCatalog(db);
  initAccount(db);
  if (config.legacyFixtures) ensureDemoUser(db);
  initLockup(db);
  initAdmin(db, config);
  initFunding(db);
  initSwap(db);
  initContracts(db);
  initLoans(db);
  initSupport(db);
  initAnnouncements(db);
  initAnalytics(db);
  initBots(db);
  let walletService;
  try {
    walletService = new ChainWalletService({ db, config, gateway: overrides.walletGateway || null });
  } catch (error) {
    try { db.close(); } catch { /* noop */ }
    throw error;
  }
  const coreSimulator = new MarketSimulator(db, { tickMs: config.tickMs });
  const simulator = new MarketDataService(coreSimulator, db, {
    enabled: config.liveData,
    refreshMs: config.refreshMs,
    realtimeRefreshMs: config.realtimeRefreshMs,
    candleRefreshMs: config.candleRefreshMs,
  });
  const sseClients = new Set();
  let closed = false;
  const analyticsTimer = setInterval(() => {
    if (closed) return;
    try { captureAnalyticsSnapshots(db); } catch (error) { console.error('[analytics] snapshot failed:', error); }
  }, 60_000);
  analyticsTimer.unref?.();

  const publishPrices = (quotes) => {
    const payload = `event: prices\ndata: ${JSON.stringify({ quotes, ts: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  };
  const unsubscribe = simulator.subscribe(publishPrices);
  const adminRouter = createAdminRouter({
    db,
    config,
    readJson,
    ok,
    getDataStatus: () => simulator.status(),
    walletService,
  });

  const openStream = (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    res.write(`event: prices\ndata: ${JSON.stringify({ quotes: simulator.quotes(), ts: Date.now() })}\n\n`);
    sseClients.add(res);
    const heartbeat = setInterval(() => {
      try { res.write(': keep-alive\n\n'); } catch { /* closed */ }
    }, 15000);
    heartbeat.unref?.();
    const cleanup = () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    };
    req.on('close', cleanup);
    res.on('error', cleanup);
  };

  async function handleApi(req, res, url) {
    const pathname = url.pathname;
    const method = req.method || 'GET';
    if (method === 'GET' && pathname === '/api/stream') {
      openStream(req, res);
      return;
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const origin = req.headers.origin;
      if (origin && !isAllowedWriteOrigin(req, origin)) {
        throw new AppError('ORIGIN_NOT_ALLOWED', '不接受跨站写入请求', 403);
      }
    }

    if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
      await adminRouter(req, res, url);
      return;
    }

    const getMarkets = () => simulator.markets();

    if (method === 'GET' && pathname === '/api/health') {
      ok(res, {
        status: 'ok', mode: config.legacyFixtures ? 'sandbox' : 'local', demoOnly: config.legacyFixtures,
        name: 'Lumen Exchange', serverTime: Date.now(), walletMode: walletService.mode,
      });
      return;
    }
    if (method === 'GET' && pathname === '/api/data-status') {
      ok(res, simulator.status());
      return;
    }
    if (method === 'GET' && pathname === '/api/markets') {
      ok(res, getMarkets());
      return;
    }
    const iconMatch = pathname.match(/^\/api\/coin-icons\/([A-Za-z0-9]+)$/);
    if (method === 'GET' && iconMatch) {
      const iconRow = db.prepare('SELECT icon_data FROM markets WHERE base_asset = ? COLLATE NOCASE').get(iconMatch[1]);
      if (!iconRow?.icon_data) throw notFound('币种图标不存在');
      let icon;
      try { icon = storedIconPayload(iconRow.icon_data); } catch { throw notFound('币种图标不存在'); }
      res.writeHead(200, {
        'Content-Type': icon.mime,
        'Content-Length': icon.buffer.length,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(icon.buffer);
      return;
    }
    if (method === 'GET' && pathname === '/api/exchanges') {
      ok(res, simulator.exchangeBoard());
      return;
    }
    const historyMatch = pathname.match(/^\/api\/markets\/([^/]+)\/history$/);
    if (method === 'GET' && historyMatch) {
      let symbol;
      try { symbol = decodeURIComponent(historyMatch[1]); } catch { throw new AppError('BAD_REQUEST', '交易对编码不正确', 400); }
      if (url.searchParams.get('fresh') === '1') {
        await simulator.refreshChart(symbol, url.searchParams.get('interval'));
      }
      const points = simulator.history(symbol, url.searchParams.get('points'));
      if (!points) throw notFound('交易对不存在');
      const chart = chartCandles(db, symbol, url.searchParams.get('interval'));
      ok(res, {
        symbol, market: simulator.market(symbol), points,
        candles: chart.candles, interval: chart.interval, candleCount: chart.count,
        candleSource: chart.candleSource, isLive: Boolean(chart.isLive),
        sourceLabel: chart.sourceLabel || null, updatedAt: chart.updatedAt || 0,
      });
      return;
    }
    const orderbookMatch = pathname.match(/^\/api\/markets\/([^/]+)\/orderbook$/);
    if (method === 'GET' && orderbookMatch) {
      let symbol;
      try { symbol = decodeURIComponent(orderbookMatch[1]); } catch { throw new AppError('BAD_REQUEST', '交易对编码不正确', 400); }
      let book;
      try { book = await simulator.orderbook(symbol, url.searchParams.get('limit')); }
      catch (error) { throw new AppError('ORDERBOOK_UNAVAILABLE', `盘口暂时不可用：${error.message}`, 503); }
      if (!book) throw notFound('交易对不存在');
      ok(res, book);
      return;
    }
    if (method === 'GET' && pathname === '/api/earn/products') {
      ok(res, listEarnProducts(db));
      return;
    }
    if (method === 'GET' && pathname === '/api/lockup/products') {
      ok(res, listLockupProducts(db));
      return;
    }
    if (method === 'GET' && pathname === '/api/public/settings') {
      const settings = getBusinessSettings(db);
      ok(res, {
        withdrawalFeePercent: settings.withdrawalFeePercent,
        referralPercent: settings.referralPercent,
        swapFeePercent: swapConfig().feePercent,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJson(req);
      // New accounts start with an empty ledger. Only automated legacy suites
      // can opt into the old seeded funds via config.legacyFixtures.
      const user = registerAccount(db, body, {
        initialUnits: config.legacyFixtures ? SANDBOX.welcomeUnits : 0,
      });
      const session = createSession(db, user.id);
      ok(res, { user: publicUser(user) }, 201, { 'Set-Cookie': sessionCookie(session.token, session.expiresAt) });
      return;
    }
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJson(req);
      const user = authenticateAccount(db, body.username ?? body.identifier, body.password);
      const session = createSession(db, user.id);
      ok(res, { user: publicUser(user) }, 200, { 'Set-Cookie': sessionCookie(session.token, session.expiresAt) });
      return;
    }
    if (method === 'POST' && pathname === '/api/auth/demo') {
      if (!config.legacyFixtures) throw notFound('接口不存在');
      const user = authenticateAccount(db, config.demoUsername, config.demoPassword, true);
      const session = createSession(db, user.id);
      ok(res, { user: publicUser(user) }, 200, { 'Set-Cookie': sessionCookie(session.token, session.expiresAt) });
      return;
    }
    if (method === 'POST' && pathname === '/api/auth/logout') {
      const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
      if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
      ok(res, { loggedOut: true }, 200, { 'Set-Cookie': clearedSessionCookie() });
      return;
    }

    if (method === 'GET' && pathname === '/api/announcements') {
      ok(res, listPublicAnnouncements(db, {
        category: url.searchParams.get('category') || 'all',
        search: url.searchParams.get('search') || '',
        page: url.searchParams.get('page'),
        pageSize: url.searchParams.get('pageSize'),
      }));
      return;
    }
    const publicAnnouncementMatch = pathname.match(/^\/api\/announcements\/(\d+)$/);
    if (method === 'GET' && publicAnnouncementMatch) {
      ok(res, getPublicAnnouncement(db, positiveId(publicAnnouncementMatch[1])));
      return;
    }

    const user = getSessionUser(db, req);
    if (!user) throw unauthorized();

    if (method === 'GET' && pathname === '/api/me') {
      ok(res, { user: publicUser(user) });
      return;
    }
    if (method === 'GET' && pathname === '/api/support') {
      ok(res, supportOverview(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/support/conversations') {
      ok(res, createSupportConversation(db, user.id, await readJson(req)), 201);
      return;
    }
    const supportConversationMatch = pathname.match(/^\/api\/support\/conversations\/(\d+)$/);
    if (method === 'GET' && supportConversationMatch) {
      ok(res, getSupportConversation(db, user.id, positiveId(supportConversationMatch[1])));
      return;
    }
    const supportMessageMatch = pathname.match(/^\/api\/support\/conversations\/(\d+)\/messages$/);
    if (method === 'POST' && supportMessageMatch) {
      ok(res, await sendSupportMessage(db, user.id, positiveId(supportMessageMatch[1]), await readJson(req)), 201);
      return;
    }
    const supportEscalateMatch = pathname.match(/^\/api\/support\/conversations\/(\d+)\/escalate$/);
    if (method === 'POST' && supportEscalateMatch) {
      ok(res, escalateSupportConversation(db, user.id, positiveId(supportEscalateMatch[1])));
      return;
    }
    const supportReopenMatch = pathname.match(/^\/api\/support\/conversations\/(\d+)\/reopen$/);
    if (method === 'POST' && supportReopenMatch) {
      ok(res, reopenSupportConversation(db, user.id, positiveId(supportReopenMatch[1])));
      return;
    }
    const supportCloseMatch = pathname.match(/^\/api\/support\/conversations\/(\d+)\/close$/);
    if (method === 'POST' && supportCloseMatch) {
      ok(res, closeSupportConversation(db, user.id, positiveId(supportCloseMatch[1])));
      return;
    }
    const supportRateMatch = pathname.match(/^\/api\/support\/conversations\/(\d+)\/rating$/);
    if (method === 'POST' && supportRateMatch) {
      ok(res, rateSupportConversation(db, user.id, positiveId(supportRateMatch[1]), await readJson(req)));
      return;
    }
    if (method === 'GET' && pathname === '/api/swap/quote') {
      ok(res, swapQuote(db, user.id, {
        fromAsset: url.searchParams.get('fromAsset') || '',
        toAsset: url.searchParams.get('toAsset') || '',
        amount: url.searchParams.get('amount') || '',
      }));
      return;
    }
    if (method === 'POST' && pathname === '/api/swap') {
      ok(res, executeSwap(db, user.id, await readJson(req)), 201);
      return;
    }
    if (method === 'GET' && pathname === '/api/swap/history') {
      ok(res, listSwapTrades(db, user.id, url.searchParams.get('limit')));
      return;
    }
    if (method === 'GET' && pathname === '/api/contracts/overview') {
      ok(res, contractOverview(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/contracts/transfer') {
      ok(res, transferContractFunds(db, user.id, await readJson(req)), 201);
      return;
    }
    if (method === 'POST' && pathname === '/api/contracts/positions') {
      ok(res, openContractPosition(db, user.id, await readJson(req)), 201);
      return;
    }
    const contractCloseMatch = pathname.match(/^\/api\/contracts\/positions\/(\d+)\/close$/);
    if (method === 'POST' && contractCloseMatch) {
      ok(res, closeContractPosition(db, user.id, positiveId(contractCloseMatch[1])));
      return;
    }
    const contractProtectionMatch = pathname.match(/^\/api\/contracts\/positions\/(\d+)\/protection$/);
    if (method === 'PATCH' && contractProtectionMatch) {
      ok(res, updateContractProtection(db, user.id, positiveId(contractProtectionMatch[1]), await readJson(req)));
      return;
    }
    if (method === 'GET' && pathname === '/api/loans/overview') {
      ok(res, loanOverview(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/loans/borrow') {
      ok(res, borrowAsset(db, user.id, await readJson(req)), 201);
      return;
    }
    const repayLoanMatch = pathname.match(/^\/api\/loans\/(\d+)\/repay$/);
    if (method === 'POST' && repayLoanMatch) {
      ok(res, repayLoan(db, user.id, positiveId(repayLoanMatch[1])));
      return;
    }
    if (method === 'GET' && pathname === '/api/dashboard') {
      ok(res, dashboardSnapshot(db, user.id));
      return;
    }
    if (method === 'GET' && pathname === '/api/portfolio') {
      ok(res, portfolioSnapshot(db, user.id));
      return;
    }
    if (method === 'GET' && pathname === '/api/analytics/overview') {
      ok(res, analyticsOverview(db, user.id));
      return;
    }
    if (method === 'GET' && pathname === '/api/analytics/report') {
      ok(res, assetReport(db, user.id, Object.fromEntries(url.searchParams.entries())));
      return;
    }
    if (method === 'GET' && pathname === '/api/bots/overview') {
      settleBots(db, simulator.quotes());
      ok(res, botsOverview(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/bots') {
      ok(res, createBot(db, user.id, await readJson(req)), 201);
      return;
    }
    const botMatch = pathname.match(/^\/api\/bots\/(\d+)$/);
    if (method === 'GET' && botMatch) {
      settleBots(db, simulator.quotes());
      ok(res, botDetail(db, user.id, positiveId(botMatch[1])));
      return;
    }
    const botStopMatch = pathname.match(/^\/api\/bots\/(\d+)\/stop$/);
    if (method === 'POST' && botStopMatch) {
      settleBots(db, simulator.quotes());
      ok(res, stopBot(db, user.id, positiveId(botStopMatch[1])));
      return;
    }
    if (method === 'GET' && pathname === '/api/ledger') {
      ok(res, listLedger(db, user.id, { limit: url.searchParams.get('limit') }));
      return;
    }
    if (method === 'GET' && pathname === '/api/funding') {
      ok(res, fundingOverview(db, user.id, config, walletService));
      return;
    }
    if (method === 'GET' && pathname === '/api/account/overview') {
      const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      ok(res, { user: publicUser(fresh), ...accountOverview(db, user.id) });
      return;
    }
    if (method === 'PATCH' && pathname === '/api/account/preferences') {
      const fresh = updateUserPreferences(db, user.id, await readJson(req));
      ok(res, { user: publicUser(fresh) });
      return;
    }
    if (method === 'POST' && pathname === '/api/account/password') {
      ok(res, changeAccountPassword(db, user.id, await readJson(req)));
      return;
    }
    if (method === 'GET' && pathname === '/api/team') {
      ok(res, teamOverview(db, user.id));
      return;
    }
    if (method === 'GET' && pathname === '/api/kyc') {
      ok(res, kycSummary(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/kyc') {
      ok(res, submitKycApplication(db, user.id, await readJson(req, 6 * 1024 * 1024)), 201);
      return;
    }
    if (method === 'GET' && pathname === '/api/wallet/overview') {
      ok(res, {
        ...fundingOverview(db, user.id, config, walletService),
        kyc: kycSummary(db, user.id),
        bankCards: listBankCards(db, user.id),
        settings: getBusinessSettings(db),
        gateway: walletService.status(),
      });
      return;
    }
    if (method === 'GET' && pathname === '/api/wallet/bank-cards') {
      ok(res, listBankCards(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/wallet/bank-cards') {
      ok(res, createBankCard(db, user.id, await readJson(req)), 201);
      return;
    }
    const bankCardMatch = pathname.match(/^\/api\/wallet\/bank-cards\/(\d+)$/);
    if (method === 'DELETE' && bankCardMatch) {
      ok(res, deleteBankCard(db, user.id, positiveId(bankCardMatch[1])));
      return;
    }
    if (method === 'GET' && pathname === '/api/wallet/addresses') {
      ok(res, listAddresses(db, user.id));
      return;
    }
    if (method === 'POST' && (pathname === '/api/funding/addresses' || pathname === '/api/wallet/addresses')) {
      ok(res, createAddress(db, user.id, await readJson(req), config), 201);
      return;
    }
    const addressMatch = pathname.match(/^\/api\/(?:funding|wallet)\/addresses\/(\d+)$/);
    if (method === 'DELETE' && addressMatch) {
      ok(res, deleteAddress(db, user.id, positiveId(addressMatch[1])));
      return;
    }
    if (method === 'POST' && pathname === '/api/funding/deposits') {
      ok(res, submitDeposit(db, user.id, await readJson(req), config), 201);
      return;
    }
    if (method === 'POST' && (pathname === '/api/funding/withdrawals' || pathname === '/api/wallet/withdrawals')) {
      ok(res, submitWithdrawal(db, user.id, await readJson(req), config), 201);
      return;
    }
    const cancelWithdrawalMatch = pathname.match(/^\/api\/(?:funding|wallet)\/withdrawals\/(\d+)\/cancel$/);
    if (method === 'POST' && cancelWithdrawalMatch) {
      ok(res, cancelWithdrawal(db, user.id, positiveId(cancelWithdrawalMatch[1])));
      return;
    }
    if (method === 'GET' && pathname === '/api/orders') {
      ok(res, listOrders(db, user.id, {
        status: url.searchParams.get('status') || 'all',
        symbol: url.searchParams.get('symbol') || null,
        limit: url.searchParams.get('limit'),
      }));
      return;
    }
    if (method === 'POST' && pathname === '/api/orders') {
      const order = submitOrder(db, user.id, await readJson(req));
      ok(res, order, 201);
      return;
    }
    const cancelMatch = pathname.match(/^\/api\/orders\/(\d+)\/cancel$/);
    if (method === 'POST' && cancelMatch) {
      ok(res, cancelOrder(db, user.id, positiveId(cancelMatch[1])));
      return;
    }
    if (method === 'GET' && pathname === '/api/trades') {
      ok(res, listTrades(db, user.id, {
        symbol: url.searchParams.get('symbol') || null,
        limit: url.searchParams.get('limit'),
      }));
      return;
    }
    if (method === 'GET' && pathname === '/api/earn/orders') {
      ok(res, listEarnOrders(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/earn/orders') {
      ok(res, subscribeEarn(db, user.id, await readJson(req)), 201);
      return;
    }
    const redeemMatch = pathname.match(/^\/api\/earn\/orders\/(\d+)\/redeem$/);
    if (method === 'POST' && redeemMatch) {
      ok(res, redeemEarn(db, user.id, positiveId(redeemMatch[1])));
      return;
    }
    if (method === 'GET' && pathname === '/api/lockup/orders') {
      ok(res, listLockupOrders(db, user.id));
      return;
    }
    if (method === 'POST' && pathname === '/api/lockup/orders') {
      ok(res, subscribeLockup(db, user.id, await readJson(req)), 201);
      return;
    }
    const lockupRedeemMatch = pathname.match(/^\/api\/lockup\/orders\/(\d+)\/redeem$/);
    if (method === 'POST' && lockupRedeemMatch) {
      ok(res, redeemLockup(db, user.id, positiveId(lockupRedeemMatch[1])));
      return;
    }

    throw notFound('接口不存在');
  }

  const server = http.createServer(async (req, res) => {
    applySecurityHeaders(res);
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      fail(res, new AppError('BAD_REQUEST', '请求地址不正确', 400));
      return;
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else {
        serveStatic(req, res, url.pathname);
      }
    } catch (error) {
      if (res.headersSent) {
        try { res.end(); } catch { /* noop */ }
        return;
      }
      if (!(error instanceof AppError)) console.error('[server] unhandled error:', error);
      fail(res, error);
    }
  });

  simulator.start((quotes) => {
    try { settleCrossedOrders(db, quotes); } catch (error) { console.error('[engine] settlement failed:', error); }
    try { settleContracts(db, quotes); } catch (error) { console.error('[engine] contract settlement failed:', error); }
    try { settleBots(db, quotes); } catch (error) { console.error('[engine] bot settlement failed:', error); }
  });

  return {
    config,
    db,
    simulator,
    coreSimulator,
    walletService,
    server,
    refreshMarketData() { return simulator.refresh(); },
    listen(port = config.port, host = config.host) {
      return new Promise((resolve, reject) => {
        const onError = (error) => reject(error);
        server.once('error', onError);
        server.listen(port, host, () => {
          server.off('error', onError);
          walletService.start();
          resolve(server.address());
        });
      });
    },
    async close() {
      if (closed) return;
      closed = true;
      clearInterval(analyticsTimer);
      simulator.stop();
      unsubscribe();
      for (const client of sseClients) {
        try { client.end(); } catch { /* noop */ }
      }
      sseClients.clear();
      if (server.listening) {
        await new Promise((resolve) => server.close(resolve));
      }
      try { await walletService.stop(); } catch { /* noop */ }
      try { db.close(); } catch { /* already closed */ }
    },
  };
}

export { PUBLIC_DIR, fileURLToPath };
