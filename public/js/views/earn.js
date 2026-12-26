import { api } from '../api.js';
import {
 daysLeft, escapeHtml, fmtApy, fmtDate, fmtTime, fmtUsdt,
} from '../format.js';
import { icon } from '../icons.js';
import { closeModal, confirmDialog, openModal, toast } from '../ui.js';

const DAY_MS = 86_400_000;

function accruedNow(order, now = Date.now()) {
 if (order.status !== 'active') return 0;
 const span = Math.max(1, order.maturesAt - order.startedAt);
 return order.interestAtMaturity * Math.min(1, Math.max(0, (now - order.startedAt) / span));
}

function productCard(product) {
 return `<article class="earn-product" style="--asset-tone:${escapeHtml(product.tone)}">
 <div class="earn-product-top">
 <span class="earn-glyph">${icon('trendUp', 22)}</span>
 <span class="tag">${escapeHtml(product.tag)}</span>
 </div>
 <span class="eyebrow">FLEXIBLE PRACTICE</span>
 <h2>${escapeHtml(product.name)}</h2>
 <p class="earn-blurb">${escapeHtml(product.blurb)}</p>
 <div class="earn-rate"><strong>${fmtApy(product.aprPct)}</strong><span>年化<br>简单计息</span></div>
 <div class="earn-meta">
 <div><span>期限</span><strong>${product.durationDays} 天</strong></div>
 <div><span>起投 / 上限</span><strong>${fmtUsdt(product.minAmount, 0)} – ${fmtUsdt(product.maxAmount, 0)}</strong></div>
 <div><span>计息资产</span><strong>${escapeHtml(product.asset)}</strong></div>
 </div>
 <button type="button" class="btn btn-lime btn-block" data-open-earn="${escapeHtml(product.id)}">开始 ${icon('arrowRight', 16)}</button>
 </article>`;
}

function positionCard(order, now = Date.now()) {
 const isActive = order.status === 'active';
 const matured = isActive && now >= order.maturesAt;
 const span = Math.max(1, order.maturesAt - order.startedAt);
 const progress = isActive ? Math.min(100, Math.max(0, ((now - order.startedAt) / span) * 100)) : 100;
 const accrued = accruedNow(order, now);
 const tone = escapeHtml(order.productTone || '#D8FA86');
 return `<article class="earn-position" style="--asset-tone:${tone}" data-earn-order="${order.id}">
 <div class="earn-position-head">
 <div>
 <span class="earn-position-name">${escapeHtml(order.productName)}</span>
 <span class="status-pill ${isActive ? (matured ? 'status-positive' : 'status-neutral') : 'status-muted'}" data-earn-state>${isActive ? (matured ? '已到期' : '计息中') : '已赎回'}</span>
 </div>
 <span class="earn-position-id">#${order.id} · ${fmtApy(order.aprPct)}</span>
 </div>
 <div class="earn-position-values">
 <div><span>${isActive ? '已累积收益' : '实际结算收益'}</span><strong>${isActive ? `<span data-earn-accrued>+${fmtUsdt(accrued, 4)}</span>` : `+${fmtUsdt(order.redeemedInterest || 0, 4)}`}<small> USDT</small></strong></div>
 <div><span>锁定本金</span><strong>${fmtUsdt(order.principal, 2)}<small> USDT</small></strong></div>
 <div><span>${isActive ? '到期预计可得' : '赎回实得'}</span><strong>${fmtUsdt(isActive ? order.expectedPayout : order.payout || 0, 2)}<small> USDT</small></strong></div>
 </div>
 <div class="earn-progress">
 <div class="progress-track"><span data-earn-progress style="width:${progress}%"></span></div>
 <div class="earn-progress-meta">
 <span data-earn-remaining>${isActive ? (matured ? '已到可赎回时间' : `还剩 ${daysLeft(order.maturesAt)}`) : `已于 ${fmtDate(order.redeemedAt)} 赎回`}</span>
 <span>到期 ${fmtDate(order.maturesAt)}</span>
 </div>
 </div>
 ${isActive ? `<div class="earn-position-actions">
 <span class="earn-hint">${icon('info', 14)} ${matured ? '到期赎回可结算全部收益。' : '提前赎回仅返还本金，不计收益。'}</span>
 <button type="button" class="btn btn-ghost btn-sm" data-redeem-order="${order.id}" data-redeem-label>${matured ? '到期赎回' : '提前赎回'}</button>
 </div>` : `<div class="earn-position-actions"><span class="earn-hint">${icon('clock', 14)} 赎回时间 ${fmtTime(order.redeemedAt)}，记录已写入账单。</span></div>`}
 </article>`;
}

export async function render(root, ctx) {
 const [products, orders, portfolio] = await Promise.all([
 api('/earn/products'),
 api('/earn/orders'),
 api('/portfolio'),
 ]);
 if (!ctx.isActive()) return;

 let earnOrders = orders;
 let currentPortfolio = portfolio;
 let refreshing = false;

 root.innerHTML = `<div class="page-stack">
 <section class="page-heading-row">
 <div>
 <span class="eyebrow">EARN · 锁仓</span>
 <h1>把时间，变成收益</h1>
 <p>USDT 锁仓产品支持本金锁定、按日计息与到期赎回，产品规则清晰可查。</p>
 </div>
 <div class="earn-heading-actions"><a class="btn btn-ghost btn-sm" href="#/lockup">${icon('lock', 14)} 锁仓挖矿</a><span class="soft-pill">${icon('info', 14)} 仅资产与利息</span></div>
 </section>

 <section class="earn-overview">
 <div class="earn-overview-copy">
 <span class="eyebrow">YOUR EARN BALANCE</span>
 <span class="earn-overview-label">可用 USDT</span>
 <strong class="earn-overview-balance" data-earn-cash>${fmtUsdt(currentPortfolio.availableUsdt || 0)}</strong>
 <span class="earn-overview-note">到期后手动赎回，收益才会进入可用余额。</span>
 </div>
 <div class="earn-overview-art" aria-hidden="true">
 <span class="earn-orbit earn-orbit-one"></span><span class="earn-orbit earn-orbit-two"></span>
 <span class="earn-orb"><svg viewBox="0 0 120 120" fill="none"><circle cx="60" cy="60" r="58" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="4 8"/><path d="M34 82V38m0 44h52M79 62l12 20-12 20M70 39l9-7 9 7M55 68l14-13m0 0H57m12 0v12" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
 </div>
 <div class="earn-overview-stats">
 <div><span>进行中仓</span><strong>${currentPortfolio.earn.activeCount} <small>笔</small></strong></div>
 <div><span>锁定本金</span><strong>${fmtUsdt(currentPortfolio.earn.principal)} <small>USDT</small></strong></div>
 <div><span>已累积收益</span><strong class="tone-positive">+${fmtUsdt(currentPortfolio.earn.accrued, 4)} <small>USDT</small></strong></div>
 </div>
 </section>

 <section class="section-block">
 <div class="section-heading">
 <div><span class="eyebrow">PRACTICE PRODUCTS</span><h2>选择锁仓期限</h2></div>
 <p>年化固定，按实际经过时间线性累积；到期后手动赎回。</p>
 </div>
 <div class="earn-products-grid">${products.map(productCard).join('')}</div>
 </section>

 <section class="panel earn-positions-panel">
 <div class="panel-head">
 <div><span class="eyebrow">MY EARN POSITIONS</span><h2>我的仓 <span class="count-badge">${earnOrders.length}</span></h2></div>
 <span class="activity-hint">${icon('lock', 14)} 本金在赎回前锁定</span>
 </div>
 <div data-earn-positions></div>
 <div class="earn-disclaimer">${icon('info', 15)} <span>产品期限、收益率与违约规则以页面展示为准。数字资产价格波动较大，请根据自身风险承受能力谨慎决策。</span></div>
 </section>
 </div>`;

 const positionsEl = root.querySelector('[data-earn-positions]');

 function paintPositions() {
 positionsEl.innerHTML = earnOrders.length
 ? earnOrders.map((order) => positionCard(order)).join('')
 : `<div class="activity-empty activity-empty-lg">${icon('earn', 30)}<strong>还还没有持仓</strong><span>从上方选一款产品，用 USDT 开始第一笔锁仓。</span></div>`;
 }

 function tick() {
 if (!ctx.isActive()) return;
 const now = Date.now();
 for (const order of earnOrders) {
 if (order.status !== 'active') continue;
 const card = positionsEl.querySelector(`[data-earn-order="${order.id}"]`);
 if (!card) continue;
 const span = Math.max(1, order.maturesAt - order.startedAt);
 const progress = Math.min(100, Math.max(0, ((now - order.startedAt) / span) * 100));
 const matured = now >= order.maturesAt;
 const accruedEl = card.querySelector('[data-earn-accrued]');
 if (accruedEl) accruedEl.textContent = `+${fmtUsdt(accruedNow(order, now), 4)}`;
 const progressEl = card.querySelector('[data-earn-progress]');
 if (progressEl) progressEl.style.width = `${progress}%`;
 const stateEl = card.querySelector('[data-earn-state]');
 if (stateEl) {
 stateEl.textContent = matured ? '已到期' : '计息中';
 stateEl.className = `status-pill ${matured ? 'status-positive' : 'status-neutral'}`;
 }
 const remainingEl = card.querySelector('[data-earn-remaining]');
 if (remainingEl) remainingEl.textContent = matured ? '已到可赎回时间' : `还剩 ${daysLeft(order.maturesAt)}`;
 const redeemLabel = card.querySelector('[data-redeem-label]');
 if (redeemLabel) redeemLabel.textContent = matured ? '到期赎回' : '提前赎回';
 const hintEl = card.querySelector('.earn-hint');
 if (hintEl) hintEl.innerHTML = `${icon('info', 14)} ${matured ? '到期赎回可结算全部收益。' : '提前赎回仅返还本金，不计收益。'}`;
 }
 }

 async function reload() {
 const [nextOrders, nextPortfolio] = await Promise.all([
 api('/earn/orders'),
 api('/portfolio'),
 ]);
 if (!ctx.isActive()) return;
 earnOrders = nextOrders;
 currentPortfolio = nextPortfolio;
 paintPositions();
 const cashEl = root.querySelector('[data-earn-cash]');
 if (cashEl) cashEl.textContent = fmtUsdt(nextPortfolio.availableUsdt || 0);
 ctx.refresh();
 }

 function openSubscribe(product) {
 const maxByBalance = Math.min(product.maxAmount, Math.max(0, currentPortfolio.availableUsdt || 0));
 openModal({
 title: product.name,
  eyebrow: 'EARN · 链上资产',
 size: 'md',
 content: `<div class="earn-modal" style="--asset-tone:${escapeHtml(product.tone)}">
 <p class="modal-message">${escapeHtml(product.blurb)}</p>
 <div class="earn-modal-terms">
 <div><span>年化</span><strong>${fmtApy(product.aprPct)}</strong></div>
 <div><span>锁仓期限</span><strong>${product.durationDays} 天</strong></div>
 <div><span>单笔范围</span><strong>${fmtUsdt(product.minAmount, 0)}–${fmtUsdt(product.maxAmount, 0)}</strong></div>
 </div>
 <form id="earn-form" novalidate>
 <label class="field"><span>投入金额 <small>USDT</small></span>
 <div class="amount-input"><input id="earn-amount" type="text" inputmode="decimal" autocomplete="off" placeholder="输入 USDT 金额" data-autofocus><span>USDT</span></div>
 </label>
 <div class="earn-form-tools">
 <span>可用 ${fmtUsdt(currentPortfolio.availableUsdt || 0)} USDT</span>
 <span><button type="button" class="text-button" data-earn-fill="min">起投 ${fmtUsdt(product.minAmount, 0)}</button><button type="button" class="text-button" data-earn-fill="quarter">可用 25%</button></span>
 </div>
 <div class="earn-preview">
 <div><span>到期预计收益</span><strong data-earn-preview>—</strong></div>
 <div><span>到期预计赎回总额</span><strong data-earn-total>—</strong></div>
 </div>
 <p class="earn-form-note">${icon('info', 14)} 计息从提交时开始，按 ${fmtApy(product.aprPct)} 年化线性累积。提前赎回仅返还本金；到期后需手动赎回。</p>
 <div class="modal-actions">
 <button type="button" class="btn btn-ghost" data-modal-dismiss>取消</button>
 <button type="submit" class="btn btn-lime" id="earn-confirm">锁定 ${fmtUsdt(product.minAmount, 0)} USDT 起</button>
 </div>
 </form>
 </div>`,
 onDismiss: () => {},
 });
 const modalRoot = document.getElementById('modal-root');
 const form = modalRoot.querySelector('#earn-form');
 const amountEl = modalRoot.querySelector('#earn-amount');
 const previewEl = modalRoot.querySelector('[data-earn-preview]');
 const totalEl = modalRoot.querySelector('[data-earn-total]');
 const submitEl = modalRoot.querySelector('#earn-confirm');

 function updatePreview() {
 const amount = Number(amountEl.value);
 const valid = Number.isFinite(amount) && amount > 0;
 const interest = valid ? amount * (product.aprPct / 100) * (product.durationDays / 365) : 0;
 previewEl.textContent = valid ? `+${fmtUsdt(interest, 4)} USDT` : '—';
 totalEl.textContent = valid ? `${fmtUsdt(amount + interest)} USDT` : '—';
 submitEl.textContent = valid ? `确认锁定 ${fmtUsdt(amount)} USDT` : `锁定 ${fmtUsdt(product.minAmount, 0)} USDT 起`;
 }
 amountEl.addEventListener('input', updatePreview);
 modalRoot.querySelectorAll('[data-earn-fill]').forEach((button) => {
 button.addEventListener('click', () => {
 const value = button.dataset.earnFill === 'min'
 ? product.minAmount
 : Math.min(product.maxAmount, (currentPortfolio.availableUsdt || 0) * 0.25);
 amountEl.value = String(Math.floor(value * 1e8) / 1e8);
 updatePreview();
 });
 });
 form.addEventListener('submit', async (event) => {
 event.preventDefault();
 const raw = amountEl.value.trim();
 const amount = Number(raw);
 if (!raw || !Number.isFinite(amount) || amount <= 0) {
 toast('请输入要锁定的 USDT 金额', 'error');
 amountEl.focus();
 return;
 }
 if (amount < product.minAmount) {
 toast(`该产品起投金额为 ${fmtUsdt(product.minAmount, 0)} USDT`, 'error');
 amountEl.focus();
 return;
 }
 if (amount > product.maxAmount) {
 toast(`该产品单笔上限为 ${fmtUsdt(product.maxAmount, 0)} USDT`, 'error');
 amountEl.focus();
 return;
 }
 submitEl.disabled = true;
 submitEl.textContent = '正在确认…';
 try {
 const order = await api('/earn/orders', { method: 'POST', body: { productId: product.id, amount: raw } });
 closeModal();
 toast(`已开始锁仓：${fmtUsdt(order.principal)} USDT，${order.durationDays} 天后到期`, 'success');
 await reload();
 } catch (error) {
 toast(error.message, 'error');
 submitEl.disabled = false;
 updatePreview();
 }
 });
 updatePreview();
 }

 root.querySelectorAll('[data-open-earn]').forEach((button) => {
 button.addEventListener('click', () => {
 const product = products.find((item) => item.id === button.dataset.openEarn);
 if (product) openSubscribe(product);
 });
 });

 positionsEl.addEventListener('click', async (event) => {
 const button = event.target.closest('[data-redeem-order]');
 if (!button || refreshing) return;
 const order = earnOrders.find((item) => item.id === Number(button.dataset.redeemOrder));
 if (!order) return;
 const now = Date.now();
 const matured = now >= order.maturesAt;
 const interest = matured ? order.interestAtMaturity : 0;
 const ok = await confirmDialog({
 title: matured ? '到期赎回仓' : '提前赎回仓',
 message: matured
 ? `赎回后将返还 ${fmtUsdt(order.principal + interest, 4)} USDT（本金 ${fmtUsdt(order.principal, 2)} + 收益 ${fmtUsdt(interest, 4)}）。结算后不可撤销。`
 : `距离到期还有 ${daysLeft(order.maturesAt)}。现在提前赎回只返还本金 ${fmtUsdt(order.principal, 2)} USDT，不计已经累积的收益。`,
 confirmLabel: matured ? '确认赎回并结算' : '确认提前赎回',
 cancelLabel: '继续持有',
 });
 if (!ok) return;
 refreshing = true;
 button.disabled = true;
 try {
 const result = await api(`/earn/orders/${order.id}/redeem`, { method: 'POST', body: {} });
 toast(result.matured
 ? `赎回成功：${fmtUsdt(result.payout)} USDT 已到账，其中收益 ${fmtUsdt(result.interest, 4)} USDT`
 : `提前赎回成功：本金 ${fmtUsdt(result.payout)} USDT 已返还`, 'success');
 await reload();
 } catch (error) {
 toast(error.message, 'error');
 refreshing = false;
 button.disabled = false;
 }
 });

 paintPositions();
 const ticker = window.setInterval(tick, 1000);
 ctx.cleanup(() => window.clearInterval(ticker));
}
