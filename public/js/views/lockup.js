import { api } from '../api.js';
import { daysLeft, escapeHtml, fmtDate, fmtTime, fmtUsdt } from '../format.js';
import { icon } from '../icons.js';
import { closeModal, confirmDialog, openModal, toast } from '../ui.js';

const TIER_TONES = ['#64d8bd', '#ff9a3d', '#f3c85b', '#6fb8ff', '#b897ff', '#ff8c86', '#ffb466'];
const TIER_NAMES = ['灵动一天', '一周稳健', '半月进阶', '月度成长', '双月增值', '季度坚守', '长期定力'];

function tierIndex(product) {
 const index = [...TIER_TONES.keys()].find((n) => n === product.id - 1) ?? 0;
 return Math.max(0, Math.min(TIER_TONES.length - 1, index));
}

function rate(value, digits = 2) {
 return `${(Number(value) || 0).toFixed(digits)}%`;
}

function productCard(product, index) {
 const tone = TIER_TONES[index % TIER_TONES.length];
 const rule = product.redeemable
 ? `可提前赎回 · 违约金 ${rate(product.penaltyPct, 0)}`
 : '到期前不可提前赎回';
 return `<article class="lockup-tier" data-lockup-product="${product.id}" style="--tier-tone:${tone}">
 <div class="lockup-tier-top">
 <span class="lockup-tier-icon">${icon('lock', 18)}</span>
 <span class="lockup-tier-level">${TIER_NAMES[index] || '固定期限'}</span>
 </div>
 <div class="lockup-tier-term"><strong>${product.durationDays}</strong><span>天</span><small>锁仓期限</small></div>
 <div class="lockup-tier-rate">
 <div><strong>${rate(product.dailyRatePct)}</strong><span>日收益率</span></div>
 <em>总回报 ${rate(product.totalRatePct)}</em>
 </div>
 <div class="lockup-tier-meta">
 <div><span>起投金额</span><strong>${fmtUsdt(product.minAmount, 0)} <small>USDT</small></strong></div>
 <div><span>单笔上限</span><strong>${fmtUsdt(product.maxAmount, 0)} <small>USDT</small></strong></div>
 </div>
 <div class="lockup-tier-rule ${product.redeemable ? 'is-redeemable' : 'is-fixed'}">${icon(product.redeemable ? 'check' : 'clock', 13)} ${rule}</div>
 <button type="button" class="btn btn-lime btn-block lockup-open" data-lockup-open="${product.id}">开始锁仓 ${icon('arrowRight', 15)}</button>
 </article>`;
}

function timeProgress(order, now) {
 if (!order.active) return 100;
 const span = Math.max(1, order.maturesAt - order.startedAt);
 return Math.max(0, Math.min(100, ((now - order.startedAt) / span) * 100));
}

function orderCard(order, now = Date.now()) {
 const matured = order.status === 'active' && now >= order.maturesAt;
 const stateLabel = order.status === 'redeemed' ? '已赎回' : matured ? '已到期' : '锁仓中';
 const stateClass = order.status === 'redeemed' ? 'status-muted' : matured ? 'status-positive' : 'status-neutral';
 const progress = timeProgress(order, now);
 const tone = TIER_TONES[Math.min(TIER_TONES.length - 1, Math.max(0, order.durationDays === 1 ? 0 : TIER_NAMES.length - 1))] || TIER_TONES[0];
 const penalties = order.principal * (order.penaltyPct / 100);
 let hint = '';
 let action = '';
 if (order.status === 'redeemed') {
 hint = `${icon('check', 14)} 已于 ${fmtTime(order.redeemedAt)} 赎回 · 实得 ${fmtUsdt(order.payout)} USDT · 结算收益 ${fmtUsdt(order.interest, 2)} USDT`;
 } else if (matured) {
 hint = `${icon('clock', 14)} 已持有到期，可赎回本金与全部收益。`;
 action = `<button type="button" class="btn btn-lime btn-sm" data-lockup-redeem="${order.id}">到期赎回 ${icon('arrowRight', 14)}</button>`;
 } else if (order.redeemable) {
 hint = `${icon('info', 14)} 提前赎回将扣除 ${rate(order.penaltyPct, 0)} 违约金（${fmtUsdt(penalties)} USDT），不计收益。`;
 action = `<button type="button" class="btn btn-ghost btn-sm" data-lockup-redeem="${order.id}">提前赎回</button>`;
 } else {
 hint = `${icon('lock', 14)} 本方案到期前不可提前赎回，持有到期后可结算本金与收益。`;
 action = `<button type="button" class="btn btn-ghost btn-sm" disabled>未到期不可赎回</button>`;
 }
 return `<article class="lockup-order ${order.active ? 'is-active' : 'is-redeemed'}" data-lockup-order="${order.id}" data-lockup-state="${order.status}" style="--tier-tone:${tone}">
 <div class="lockup-order-head">
 <div><h3>USDT 锁仓赚币 · ${order.durationDays} 天</h3><span class="status-pill ${stateClass}" data-lockup-state-label>${stateLabel}</span></div>
 <span class="lockup-order-id">#${order.id} · ${rate(order.dailyRatePct)} 日收益率</span>
 </div>
 <div class="lockup-order-values">
 <div><span>锁定本金</span><strong>${fmtUsdt(order.principal)}<small> USDT</small></strong></div>
 <div><span>预计日收益</span><strong>+${fmtUsdt(order.principal * order.dailyRatePct / 100, 2)}<small> USDT</small></strong></div>
 <div><span>${order.active ? '到期预计总收益' : '已结算收益'}</span><strong class="tone-positive">+${fmtUsdt(order.active ? order.expectedInterest : order.interest, 2)}<small> USDT</small></strong></div>
 <div><span>${order.active ? '到期预计可得' : '结算实得'}</span><strong>${fmtUsdt(order.active ? order.expectedPayout : order.payout)}<small> USDT</small></strong></div>
 </div>
 <div class="lockup-progress">
 <div class="progress-track"><span data-lockup-progress style="width:${progress}%"></span></div>
 <div class="lockup-progress-meta">
 <span data-lockup-remaining>${order.active ? (matured ? '已到期，可赎回' : `还剩 ${daysLeft(order.maturesAt)} 天`) : `已于 ${fmtDate(order.redeemedAt)} 完成`}</span>
 <span>到期 ${fmtDate(order.maturesAt)}</span>
 </div>
 </div>
 <div class="lockup-order-actions"><span class="lockup-hint">${hint}</span>${action}</div>
 </article>`;
}

export async function render(root, ctx) {
 const [products, orders, portfolio] = await Promise.all([
 api('/lockup/products'),
 api('/lockup/orders'),
 api('/portfolio'),
 ]);
 if (!ctx.isActive()) return;

 let lockupOrders = orders;
 let currentPortfolio = portfolio;
 let submitting = false;

 root.innerHTML = `<div class="page-stack lockup-page">
 <section class="page-heading-row lockup-heading">
 <div>
 <span class="eyebrow">DEFI MINING · 锁仓挖矿</span>
 <h1>锁仓挖矿</h1>
 <p>7 档固定期限、按日收益率单利计息，到期返还本金与收益。</p>
 </div>
 <span class="soft-pill">${icon('lock', 14)} USDT 锁仓</span>
 </section>

 <section class="lockup-hero">
 <div class="lockup-hero-copy">
 <span class="eyebrow">LOCK &amp; EARN</span>
 <h2>让 USDT，按日积累</h2>
 <p>选择适合自己的锁仓周期。收益按实际天数和日收益率单利计算，到期后一次性返还本金与收益。</p>
 <div class="lockup-hero-tags"><span><i></i> 7 档锁仓方案</span><span><i></i> 到期返本付息</span><span><i></i> 灵活期限</span></div>
 </div>
 <div class="lockup-hero-panel">
 <div class="lockup-balance"><span>可用 USDT</span><strong data-lockup-cash>${fmtUsdt(currentPortfolio.availableUsdt || 0)}</strong><small>用于锁仓的可用余额</small></div>
 <div class="lockup-hero-mini">
 <div><span>进行中</span><strong><span data-lockup-active-count>0</span> <small>笔</small></strong></div>
 <div><span>锁定本金</span><strong><span data-lockup-locked>0.00</span> <small>USDT</small></strong></div>
 <div><span>到期预计总收益</span><strong class="tone-positive">+<span data-lockup-pending>0.00</span> <small>USDT</small></strong></div>
 </div>
 </div>
 </section>

 <section class="section-block lockup-products-section">
 <div class="section-heading">
 <div><span class="eyebrow">FIXED-TERM PRODUCTS</span><h2>选择锁仓期限</h2></div>
 <p>参考日收益率，而非年化收益。收益 = 锁仓本金 × 日收益率 × 锁仓天数。</p>
 </div>
 <div class="lockup-grid">${products.map(productCard).join('')}</div>
 <div class="lockup-rule-strip">${icon('info', 14)} 可提前赎回的档位会扣除本金的 2% 作为违约金且不计收益；30 天及以上档位到期前不可提前赎回。<a href="#/earn">了解活期理财 ${icon('arrowRight', 13)}</a></div>
 </section>

 <section class="panel lockup-orders-panel">
 <div class="panel-head">
 <div><span class="eyebrow">MY LOCKUP ORDERS</span><h2>我的锁仓订单 <span class="count-badge" data-lockup-count>0</span></h2></div>
 <span class="activity-hint">${icon('clock', 14)} 到期后手动赎回，本金与收益才回到可用余额</span>
 </div>
 <div data-lockup-orders></div>
 <div class="earn-disclaimer">${icon('info', 15)} <span>产品期限、收益率与违约金规则以页面展示为准。数字资产价格波动较大，请根据自身风险承受能力谨慎决策。</span></div>
 </section>
 </div>`;

 const ordersEl = root.querySelector('[data-lockup-orders]');

 function activeOrders() {
 const now = Date.now();
 return lockupOrders.filter((order) => order.status === 'active');
 }

 function paintSummary() {
 const active = activeOrders();
 const locked = active.reduce((sum, order) => sum + order.principal, 0);
 const pending = active.reduce((sum, order) => sum + order.expectedInterest, 0);
 root.querySelector('[data-lockup-cash]').textContent = fmtUsdt(currentPortfolio.availableUsdt || 0);
 root.querySelector('[data-lockup-active-count]').textContent = String(active.length);
 root.querySelector('[data-lockup-locked]').textContent = fmtUsdt(locked);
 root.querySelector('[data-lockup-pending]').textContent = fmtUsdt(pending);
 root.querySelector('[data-lockup-count]').textContent = String(lockupOrders.length);
 }

 function paintOrders() {
 ordersEl.innerHTML = lockupOrders.length
 ? lockupOrders.map((order) => orderCard(order, Date.now())).join('')
 : `<div class="activity-empty activity-empty-lg lockup-empty">${icon('lock', 30)}<strong>还没有锁仓订单</strong><span>从上方选一档期限，用 USDT 开始第一笔锁仓。</span></div>`;
 paintSummary();
 }

 function tick() {
 if (!ctx.isActive()) return;
 const now = Date.now();
 for (const order of lockupOrders) {
 if (order.status !== 'active') continue;
 const card = ordersEl.querySelector(`[data-lockup-order="${order.id}"]`);
 if (!card) continue;
 const progress = card.querySelector('[data-lockup-progress]');
 if (progress) progress.style.width = `${timeProgress(order, now)}%`;
 const remaining = card.querySelector('[data-lockup-remaining]');
 if (remaining) remaining.textContent = now >= order.maturesAt ? '已到期，可赎回' : `还剩 ${daysLeft(order.maturesAt)} 天`;
 }
 }

 async function reload() {
 const [nextOrders, nextPortfolio] = await Promise.all([
 api('/lockup/orders'),
 api('/portfolio'),
 ]);
 if (!ctx.isActive()) return;
 lockupOrders = nextOrders;
 currentPortfolio = nextPortfolio;
 paintOrders();
 }

 function openSubscribe(product) {
 const maxByBalance = Math.min(product.maxAmount, Math.max(0, currentPortfolio.availableUsdt || 0));
 openModal({
 title: product.name,
  eyebrow: 'LOCKUP · 链上资产',
 size: 'md',
 content: `<div class="lockup-modal" style="--tier-tone:${TIER_TONES[Math.max(0, Math.min(TIER_TONES.length - 1, product.id - 1))]}">
 <div class="lockup-modal-terms">
 <div><span>日收益率</span><strong>${rate(product.dailyRatePct)}</strong></div>
 <div><span>锁仓期限</span><strong>${product.durationDays} 天</strong></div>
 <div><span>单笔范围</span><strong>${fmtUsdt(product.minAmount, 0)}–${fmtUsdt(product.maxAmount, 0)}</strong></div>
 </div>
 <form id="lockup-form" novalidate>
 <label class="field"><span>锁仓金额 <small>USDT</small></span>
 <div class="amount-input"><input id="lockup-amount" type="text" inputmode="decimal" autocomplete="off" placeholder="输入 USDT 金额" data-autofocus><span>USDT</span></div>
 </label>
 <div class="earn-form-tools">
 <span>可用 ${fmtUsdt(currentPortfolio.availableUsdt || 0)} USDT</span>
 <span><button type="button" class="text-button" data-lockup-fill="min">起投 ${fmtUsdt(product.minAmount, 0)}</button><button type="button" class="text-button" data-lockup-fill="quarter">可用 25%</button><button type="button" class="text-button" data-lockup-fill="max">全部可用</button></span>
 </div>
 <div class="lockup-preview">
 <div><span>预计日收益</span><strong data-lockup-day>—</strong></div>
 <div><span>到期预计总收益</span><strong data-lockup-interest>—</strong></div>
 <div><span>到期预计返还</span><strong data-lockup-total>—</strong></div>
 </div>
 <p class="earn-form-note">${icon('info', 14)} <span data-lockup-rule>${product.redeemable ? `支持提前赎回：将扣除 ${rate(product.penaltyPct, 0)} 违约金且不计收益。到期赎回按日收益率单利结算。` : '本方案到期前不可提前赎回。到期后可一次性赎回本金与全部收益。'}</span></p>
 <div class="modal-actions">
 <button type="button" class="btn btn-ghost" data-modal-dismiss>取消</button>
 <button type="submit" class="btn btn-lime" id="lockup-confirm">确认锁仓 ${fmtUsdt(product.minAmount, 0)} USDT</button>
 </div>
 </form>
 </div>`,
 });
 const modalRoot = document.getElementById('modal-root');
 const form = modalRoot.querySelector('#lockup-form');
 const amountEl = modalRoot.querySelector('#lockup-amount');
 const previewEl = modalRoot.querySelector('[data-lockup-day]');
 const interestEl = modalRoot.querySelector('[data-lockup-interest]');
 const totalEl = modalRoot.querySelector('[data-lockup-total]');
 const submitEl = modalRoot.querySelector('#lockup-confirm');

 function updatePreview() {
 const raw = amountEl.value.trim();
 const amount = Number(raw);
 const valid = raw !== '' && Number.isFinite(amount) && amount > 0;
 const daily = valid ? amount * (product.dailyRatePct / 100) : 0;
 const interest = daily * product.durationDays;
 previewEl.textContent = valid ? `+${fmtUsdt(daily)} USDT` : '—';
 interestEl.textContent = valid ? `+${fmtUsdt(interest)} USDT` : '—';
 totalEl.textContent = valid ? `${fmtUsdt(amount + interest)} USDT` : '—';
 submitEl.textContent = valid ? `确认锁仓 ${fmtUsdt(amount)} USDT` : `确认锁仓 ${fmtUsdt(product.minAmount, 0)} USDT`;
 }

 amountEl.addEventListener('input', updatePreview);
 modalRoot.querySelectorAll('[data-lockup-fill]').forEach((button) => {
 button.addEventListener('click', () => {
 const kind = button.dataset.lockupFill;
 const value = kind === 'min'
 ? product.minAmount
 : kind === 'quarter'
 ? Math.min(product.maxAmount, (currentPortfolio.availableUsdt || 0) * 0.25)
 : Math.min(product.maxAmount, Math.max(0, currentPortfolio.availableUsdt || 0));
 amountEl.value = String(Math.floor(value * 1e8) / 1e8);
 updatePreview();
 });
 });

 form.addEventListener('submit', async (event) => {
 event.preventDefault();
 if (submitting) return;
 const raw = amountEl.value.trim();
 const amount = Number(raw);
 if (!raw || !Number.isFinite(amount) || amount <= 0) {
 toast('请输入要锁仓的 USDT 金额', 'error');
 amountEl.focus();
 return;
 }
 if (amount < product.minAmount) {
 toast(`该方案起投金额为 ${fmtUsdt(product.minAmount, 0)} USDT`, 'error');
 amountEl.focus();
 return;
 }
 if (amount > product.maxAmount) {
 toast(`该方案单笔上限为 ${fmtUsdt(product.maxAmount, 0)} USDT`, 'error');
 amountEl.focus();
 return;
 }
 if (amount > (currentPortfolio.availableUsdt || 0)) {
 toast('可用 USDT 不足，请降低锁仓金额', 'error');
 amountEl.focus();
 return;
 }
 submitting = true;
 submitEl.disabled = true;
 submitEl.textContent = '正在确认…';
 try {
 const order = await api('/lockup/orders', { method: 'POST', body: { productId: product.id, amount: raw } });
 closeModal();
 toast(`已开始锁仓：${fmtUsdt(order.principal)} USDT · ${order.durationDays} 天 · 日收益率 ${rate(order.dailyRatePct)}`, 'success');
 await reload();
 } catch (error) {
 toast(error.message, 'error');
 submitEl.disabled = false;
 updatePreview();
 } finally {
 submitting = false;
 }
 });
 updatePreview();
 }

 root.querySelectorAll('[data-lockup-open]').forEach((button) => {
 button.addEventListener('click', () => {
 const product = products.find((item) => item.id === Number(button.dataset.lockupOpen));
 if (product) openSubscribe(product);
 });
 });

 ordersEl.addEventListener('click', async (event) => {
 const button = event.target.closest('[data-lockup-redeem]');
 if (!button || submitting) return;
 const order = lockupOrders.find((item) => item.id === Number(button.dataset.lockupRedeem));
 if (!order) return;
 const matured = Date.now() >= order.maturesAt;
 const penalty = order.principal * (order.penaltyPct / 100);
 const ok = await confirmDialog({
 title: matured ? '到期赎回锁仓订单' : '提前赎回锁仓订单',
 message: matured
 ? `将返还 ${fmtUsdt(order.principal + order.expectedInterest, 2)} USDT：本金 ${fmtUsdt(order.principal, 2)} USDT，加上收益 ${fmtUsdt(order.expectedInterest, 2)} USDT。`
 : `提前赎回将扣除 ${rate(order.penaltyPct, 0)} 违约金（${fmtUsdt(penalty)} USDT），不结算收益，实际到账 ${fmtUsdt(order.principal - penalty)} USDT。`,
 confirmLabel: matured ? '确认到期赎回' : '确认提前赎回',
 cancelLabel: '继续持有',
 });
 if (!ok) return;
 submitting = true;
 button.disabled = true;
 try {
 const result = await api(`/lockup/orders/${order.id}/redeem`, { method: 'POST', body: {} });
 toast(result.matured
 ? `到期赎回成功：${fmtUsdt(result.payout)} USDT 已到账，收益 ${fmtUsdt(result.interest)} USDT`
 : `提前赎回成功：${fmtUsdt(result.payout)} USDT 已返还，已扣违约金 ${fmtUsdt(result.penalty)} USDT`, 'success');
 await reload();
 } catch (error) {
 toast(error.message, 'error');
 button.disabled = false;
 } finally {
 submitting = false;
 }
 });

 paintOrders();
 const ticker = window.setInterval(tick, 1000);
 ctx.cleanup(() => window.clearInterval(ticker));
}
