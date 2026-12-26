import { api } from '../api.js';
import { icon } from '../icons.js';
import { escapeHtml, fmtTime, fmtUsdt, kindLabel } from '../format.js';
import { toast } from '../ui.js';

const FILTERS = [
 { id: 'all', label: '全部记录' },
 { id: 'trade', label: '现货与委托' },
 { id: 'earn', label: '理财与锁仓' },
 { id: 'funding', label: '充值提现' },
 { id: 'bonus', label: '初始奖励' },
 { id: 'adjust', label: '后台调整' },
];

function categoryOf(kind) {
 if (kind === 'welcome_bonus') return 'bonus';
 if (kind === 'admin_adjustment') return 'adjust';
  if (kind.startsWith('earn_') || kind.startsWith('lockup_')) return 'earn';
  if (kind.startsWith('bot_')) return 'trade';
 if (['deposit', 'withdrawal', 'withdrawal_hold', 'withdrawal_refund'].includes(kind)) return 'funding';
 return 'trade';
}

function iconFor(entry) {
 const category = categoryOf(entry.kind);
 if (category === 'bonus') return 'bolt';
 if (category === 'adjust') return 'wallet';
 if (category === 'earn') return entry.kind === 'earn_lock' || entry.kind === 'lockup_lock' ? 'lock' : 'earn';
 if (category === 'funding') return entry.kind === 'deposit' ? 'arrowDownLeft' : 'wallet';
 if (entry.kind === 'trade_buy') return 'arrowDownLeft';
 if (entry.kind === 'trade_sell') return 'arrowUpRight';
 if (entry.kind.includes('cancel')) return 'refresh';
 return 'clock';
}

function formatAssetAmount(value, asset, { sign = false } = {}) {
 const number = Number(value) || 0;
 const formatted = asset === 'USDT' ? fmtUsdt(Math.abs(number), 4) : new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(Math.abs(number));
 if (!sign) return formatted;
 return `${number > 0 ? '+' : number < 0 ? '−' : ''}${formatted}`;
}

function csvCell(value) {
 const text = String(value ?? '');
 return `"${text.replaceAll('"', '""')}"`;
}

export async function render(root, ctx) {
 const entries = await api('/ledger?limit=200');
 if (!ctx.isActive()) return;

 let filter = 'all';
 const usdtEntries = entries.filter((entry) => entry.asset === 'USDT');
 const usdtNet = usdtEntries.reduce((sum, entry) => sum + entry.amount, 0);
 const earnEntries = entries.filter((entry) => categoryOf(entry.kind) === 'earn');
 const tradeCount = entries.filter((entry) => categoryOf(entry.kind) === 'trade').length;

 root.innerHTML = `<div class="page-stack">
 <section class="page-heading-row">
 <div>
 <span class="eyebrow">LEDGER · 资金流水</span>
 <h1>每一笔变化，都有迹可循</h1>
 <p>初始奖励、现货买卖、委托冻结与理财结算都会在这里留下不可编辑的记录。</p>
 </div>
 <button type="button" class="btn btn-ghost" id="ledger-export">${icon('download', 16)} 导出 CSV</button>
 </section>

 <section class="ledger-summary-grid">
 <article class="ledger-stat"><span class="ledger-stat-icon">${icon('ledger', 20)}</span><span>流水记录</span><strong>${entries.length} <small>条</small></strong><p>最多展示最近 200 条</p></article>
 <article class="ledger-stat"><span class="ledger-stat-icon">${icon('wallet', 20)}</span><span>USDT 记录净变动</span><strong class="${usdtNet >= 0 ? 'tone-positive' : 'tone-negative'}">${usdtNet >= 0 ? '+' : '−'}${fmtUsdt(Math.abs(usdtNet), 2)} <small>USDT</small></strong><p>含初始奖励、交易、冻结与赎回</p></article>
 <article class="ledger-stat"><span class="ledger-stat-icon">${icon('trade', 20)}</span><span>交易与委托记录</span><strong>${tradeCount} <small>条</small></strong><p>买卖、冻结与返还明细</p></article>
 <article class="ledger-stat"><span class="ledger-stat-icon">${icon('earn', 20)}</span><span>理财与锁仓记录</span><strong>${earnEntries.length} <small>条</small></strong><p>年化与挖矿锁仓流水</p></article>
 </section>

 <section class="panel ledger-panel">
 <div class="panel-head ledger-head">
 <div><span class="eyebrow">TRANSACTION HISTORY</span><h2>资金账单</h2></div>
 <div class="ledger-filters" role="tablist" aria-label="筛选流水类型">
 ${FILTERS.map((item) => {
 const count = item.id === 'all' ? entries.length : entries.filter((entry) => categoryOf(entry.kind) === item.id).length;
 return `<button type="button" role="tab" class="ledger-filter ${item.id === filter ? 'is-active' : ''}" aria-selected="${item.id === filter}" data-ledger-filter="${item.id}">${item.label}<span>${count}</span></button>`;
 }).join('')}
 </div>
 </div>
 <div class="ledger-body" data-ledger-body></div>
 </section>
 </div>`;

 const body = root.querySelector('[data-ledger-body]');

 function paint() {
 const visible = filter === 'all' ? entries : entries.filter((entry) => categoryOf(entry.kind) === filter);
 if (!visible.length) {
 body.innerHTML = `<div class="activity-empty activity-empty-lg">${icon('ledger', 30)}<strong>这个分类还没有记录</strong><span>完成对应的操作后，资金变化会自动出现在这里。</span></div>`;
 return;
 }
 body.innerHTML = visible.map((entry) => {
 const category = categoryOf(entry.kind);
 const positive = entry.amount >= 0;
 return `<article class="ledger-row" data-category="${category}">
 <span class="ledger-row-icon category-${category}">${icon(iconFor(entry), 19)}</span>
 <div class="ledger-row-main"><strong>${escapeHtml(kindLabel(entry.kind))}</strong><span>${escapeHtml(entry.note || '资金记录')}</span><small>${fmtTime(entry.createdAt)}${entry.refId ? ` · 关联编号 #${entry.refId}` : ''}</small></div>
 <div class="ledger-row-asset"><strong>${escapeHtml(entry.asset)}</strong><span>余额 ${formatAssetAmount(entry.balanceAfter, entry.asset)}</span></div>
 <div class="ledger-row-amount ${positive ? 'is-positive' : 'is-negative'}"><strong>${formatAssetAmount(entry.amount, entry.asset, { sign: true })}</strong><span>${escapeHtml(entry.asset)}</span></div>
 </article>`;
 }).join('');
 }

 root.querySelectorAll('[data-ledger-filter]').forEach((button) => {
 button.addEventListener('click', () => {
 filter = button.dataset.ledgerFilter;
 for (const candidate of root.querySelectorAll('[data-ledger-filter]')) {
 const active = candidate.dataset.ledgerFilter === filter;
 candidate.classList.toggle('is-active', active);
 candidate.setAttribute('aria-selected', String(active));
 }
 paint();
 });
 });

 root.querySelector('#ledger-export').addEventListener('click', () => {
 const rows = [
 ['时间', '资产', '类型', '变动金额', '变动后余额', '关联编号', '备注'].map(csvCell).join(','),
 ...entries.map((entry) => [
 new Date(entry.createdAt).toISOString(), entry.asset, kindLabel(entry.kind),
 entry.amount, entry.balanceAfter, entry.refId ?? '', entry.note ?? '',
 ].map(csvCell).join(',')),
 ];
 const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
 const url = URL.createObjectURL(blob);
 const link = document.createElement('a');
 link.href = url;
 link.download = `lumen-sandbox-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
 document.body.append(link);
 link.click();
 link.remove();
 window.setTimeout(() => URL.revokeObjectURL(url), 1000);
 toast(`已导出 ${entries.length} 条资金记录`, 'success');
 });

 paint();
}
