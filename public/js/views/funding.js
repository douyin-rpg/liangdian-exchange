import { api } from '../api.js';
import { escapeHtml, fmtDate, fmtTime, fmtUsdt } from '../format.js';
import { icon } from '../icons.js';
import { confirmDialog, toast } from '../ui.js';

const STATUS = {
 pending: ['待审核', 'status-neutral'],
 reviewed: ['待打款', 'status-neutral'],
 approved: ['已入账', 'status-positive'],
 paid: ['已出款', 'status-positive'],
 rejected: ['已驳回', 'status-negative'],
 cancelled: ['已撤回', 'status-muted'],
};

let activeTab = 'deposit';

function money(value, digits = 2) {
 return `${fmtUsdt(value, digits)} <small>USDT</small>`;
}

function statusPill(status, kind) {
 const [label, cls] = status === 'pending' && kind === 'withdrawal'
 ? ['待初审', 'status-neutral']
 : (STATUS[status] || [status, 'status-neutral']);
 return `<span class="funding-status ${cls}">${escapeHtml(label)}</span>`;
}

function short(value, head = 12, tail = 6) {
 const clean = String(value || '');
 return clean.length > head + tail + 3 ? `${clean.slice(0, head)}…${clean.slice(-tail)}` : clean;
}

function networkCards(data) {
 return data.networks.map((net) => `
 <article class="funding-network" data-funding-network="${escapeHtml(net.network)}">
 <div class="funding-network-head">
 <span class="funding-network-glyph">${icon(net.network === 'TRC20' ? 'bolt' : 'shield', 18)}</span>
 <div><strong>${escapeHtml(net.network)}</strong><small>${escapeHtml(net.label)}</small></div>
 <span class="funding-network-confirm">${net.confirmations} 次确认</span>
 </div>
 <div class="funding-address-row">
 <code class="funding-address" data-deposit-address="${escapeHtml(net.network)}">${escapeHtml(net.depositAddress)}</code>
 <button type="button" class="icon-button" data-copy-address="${escapeHtml(net.depositAddress)}" aria-label="复制充值地址">${icon('copy', 15)}</button>
 </div>
 <p>充值到账时间以网络确认和平台审核为准。最低充值 ${fmtUsdt(net.minDeposit, 0)} USDT。</p>
 </article>`).join('');
}

function empty(title, text, action = '') {
 return `<div class="funding-empty"><span>${icon('wallet', 25)}</span><strong>${title}</strong><p>${text}</p>${action}</div>`;
}

function depositPanel(data) {
 return `
 <section class="funding-panel" data-funding-panel="deposit">
 <div class="funding-section-head">
 <div><span class="funding-kicker">DEPOSIT REQUEST</span><h2>充值</h2><p>提交后进入「待审核」，由管理后台审核通过后计入可用余额；同一交易哈希不能重复提交。</p></div>
 <span class="funding-badge">${icon('shield', 13)} 仅账本</span>
 </div>
 <div class="funding-network-grid">${networkCards(data)}</div>
 <form class="funding-form" data-funding-deposit novalidate>
 <div class="funding-field"><label for="funding-network">充值网络</label>
 <select id="funding-network" name="network" class="funding-control">${data.networks.map((net) => `<option value="${escapeHtml(net.network)}">${escapeHtml(net.network)} · ${escapeHtml(net.chain)}</option>`).join('')}</select>
 </div>
 <div class="funding-field"><label for="funding-deposit-amount">充值金额</label>
 <div class="funding-input-wrap"><input id="funding-deposit-amount" name="amount" class="funding-control" inputmode="decimal" placeholder="最低 ${fmtUsdt(data.rules.depositMin, 0)}" autocomplete="off" required><span>USDT</span></div>
 </div>
 <div class="funding-field funding-field-wide"><label for="funding-deposit-tx">交易哈希</label>
 <div class="funding-input-wrap"><input id="funding-deposit-tx" name="txHash" class="funding-control" placeholder="16–96 位十六进制哈希" autocomplete="off" spellcheck="false" required><button type="button" class="funding-text-btn" data-demo-hash>填入测试哈希</button></div>
 <small>请填写链上交易哈希，同一交易不能重复提交。</small>
 </div>
 <div class="funding-form-foot"><span>${icon('info', 14)} 当前可用 ${fmtUsdt(data.balance.available)} USDT</span><button type="submit" class="btn btn-lime" data-submit-deposit>${icon('arrowDownLeft', 15)} 提交充值申请</button></div>
 </form>
 </section>`;
}

function addressOptions(data) {
 return data.addresses.map((address) => `<option value="${address.id}">${escapeHtml(address.network)} · ${escapeHtml(address.label || '已绑定地址')} · ${escapeHtml(short(address.address, 10, 5))}</option>`).join('');
}

function withdrawPanel(data) {
 if (!data.addresses.length) {
 return `<section class="funding-panel" data-funding-panel="withdraw">
  <div class="funding-section-head"><div><span class="funding-kicker">WITHDRAWAL REQUEST</span><h2>申请提现</h2><p>提现只能转入本人绑定地址，并需经过后台审核与出款。</p></div></div>
 ${empty('先绑定一个提现地址', '提现只能转入本人在地址簿中绑定的 TRC20 或 ERC20 地址。', '<button type="button" class="btn btn-lime" data-fund-tab="addresses">前往地址簿</button>')}
 </section>`;
 }
 return `<section class="funding-panel" data-funding-panel="withdraw">
 <div class="funding-section-head">
  <div><span class="funding-kicker">WITHDRAWAL REQUEST</span><h2>申请提现</h2><p>提交后立即冻结对应可用 USDT；待审核阶段可自行撤回，审核通过后由后台完成出款。</p></div>
 <span class="funding-badge">${icon('lock', 13)} 可用 ${fmtUsdt(data.balance.available)} USDT</span>
 </div>
 <form class="funding-form" data-funding-withdraw novalidate>
 <div class="funding-field funding-field-wide"><label for="funding-withdraw-address">接收地址</label>
 <select id="funding-withdraw-address" name="addressId" class="funding-control">${addressOptions(data)}</select>
 </div>
 <div class="funding-field"><label for="funding-withdraw-amount">提现金额</label>
 <div class="funding-input-wrap"><input id="funding-withdraw-amount" name="amount" class="funding-control" inputmode="decimal" placeholder="${fmtUsdt(data.rules.withdrawalMin, 0)} 起" autocomplete="off" required><span>USDT</span></div>
 </div>
 <div class="funding-quote" aria-live="polite">
 <div><span>手续费</span><strong data-withdraw-fee>${fmtUsdt(data.rules.withdrawalFee)} USDT</strong></div>
 <div><span>预计到账（）</span><strong data-withdraw-net>—</strong></div>
 </div>
 <div class="funding-form-foot"><span>${icon('info', 14)} 提交后冻结对应金额；后台审核后广播链上转账，链上确认完成后结清。</span><button type="submit" class="btn btn-lime" data-submit-withdraw>${icon('arrowUpRight', 15)} 提交提现申请</button></div>
 </form>
 </section>`;
}

function addressPanel(data) {
 return `<section class="funding-panel" data-funding-panel="addresses">
 <div class="funding-section-head">
 <div><span class="funding-kicker">ADDRESS BOOK</span><h2>提现地址簿</h2><p>最多保存 ${data.rules.maxAddresses} 个地址。提现只能转入本人已绑定的地址，已绑定地址需通过格式校验。</p></div>
 <span class="funding-badge">${icon('shield', 13)} 白名单 ${data.addresses.length} / ${data.rules.maxAddresses}</span>
 </div>
 <div class="funding-address-layout">
 <div class="funding-address-list">
 ${data.addresses.length ? data.addresses.map((address) => `
 <article class="funding-address-card" data-address-id="${address.id}">
 <span class="funding-network-glyph">${icon(address.network === 'TRC20' ? 'bolt' : 'shield', 18)}</span>
 <div><div class="funding-address-title"><strong>${escapeHtml(address.network)}</strong><span>${escapeHtml(address.label || '未命名地址')}</span></div><code>${escapeHtml(address.address)}</code><small>添加于 ${fmtDate(address.createdAt)}</small></div>
 <button type="button" class="icon-button funding-address-delete" data-delete-address="${address.id}" aria-label="删除该地址">${icon('x', 15)}</button>
 </article>`).join('') : empty('还没有提现地址', '先绑定一个地址，再提交提现申请。')}
 </div>
 <form class="funding-form funding-address-form" data-funding-address novalidate>
 <h3>绑定新地址</h3>
 <div class="funding-field"><label for="funding-address-network">网络</label><select id="funding-address-network" name="network" class="funding-control"><option value="TRC20">TRC20 · TRON</option><option value="ERC20">ERC20 · Ethereum</option></select></div>
 <div class="funding-field"><label for="funding-address-value">钱包地址</label><input id="funding-address-value" name="address" class="funding-control" placeholder="T 开头 34 位 / 0x 开头 42 位" autocomplete="off" spellcheck="false" required></div>
 <div class="funding-field"><label for="funding-address-label">地址备注</label><input id="funding-address-label" name="label" class="funding-control" placeholder="例如：我的冷钱包（选填）" maxlength="24" autocomplete="off"></div>
 <button type="submit" class="btn btn-lime btn-block">${icon('plus', 15)} 绑定地址</button>
 </form>
 </div>
 </section>`;
}

function history(data) {
 const rows = [
 ...data.deposits.map((item) => ({ ...item, kind: 'deposit' })),
 ...data.withdrawals.map((item) => ({ ...item, kind: 'withdrawal' })),
 ].sort((a, b) => b.createdAt - a.createdAt);
 return `<section class="funding-panel funding-history">
 <div class="funding-section-head"><div><span class="funding-kicker">FUND TRANSFERS</span><h2>充提记录</h2><p>每笔充值与提现的状态变化均可追溯。</p></div><span class="funding-badge">${rows.length} 笔</span></div>
 ${rows.length ? `<div class="funding-history-list">${rows.map((row) => {
 const incoming = row.kind === 'deposit';
 const title = incoming ? `${row.network} 充值` : `${row.network} 提现申请`;
 const meta = incoming ? `哈希 ${short(row.txHash, 12, 6)}` : `地址 ${short(row.address, 12, 6)} · 手续费 ${fmtUsdt(row.fee)}`;
 const cancel = !incoming && row.status === 'pending' ? `<button type="button" class="btn btn-ghost btn-sm" data-cancel-withdrawal="${row.id}">撤回申请</button>` : '';
 const reason = row.reviewReason ? `<small>审核备注：${escapeHtml(row.reviewReason)}</small>` : '';
 const tx = !incoming && row.txHash ? `<small class="mono">出款凭证：${escapeHtml(row.txHash)}</small>` : '';
 return `<article class="funding-history-row" data-funding-order="${row.kind}" data-status="${row.status}">
 <span class="funding-history-icon ${incoming ? 'is-in' : 'is-out'}">${icon(incoming ? 'arrowDownLeft' : 'arrowUpRight', 17)}</span>
 <div class="funding-history-main"><div><strong>${title}</strong><code>${row.reference}</code>${statusPill(row.status, row.kind)}</div><p>${meta} · ${fmtTime(row.createdAt)}</p>${reason}${tx}</div>
 <div class="funding-history-amount"><strong>${incoming ? '+' : '−'}${fmtUsdt(row.amount)} <small>USDT</small></strong>${cancel}</div>
 </article>`;
 }).join('')}</div>` : empty('还没有充提记录', '提交第一笔充值或提现后，会在这里生成可追溯的记录。')}
 </section>`;
}

export async function render(root, ctx) {
 const data = await api('/funding');
 if (!ctx.isActive()) return;
 const tabs = [['deposit', '充值', 'arrowDownLeft'], ['withdraw', '申请提现', 'arrowUpRight'], ['addresses', '地址簿', 'wallet']];
 root.innerHTML = `<div class="funding-page">
 <header class="funding-hero">
 <div class="funding-hero-copy"><span class="eyebrow">FUNDING CENTER</span><h1>资金中心</h1><p>管理 USDT 充值与链上提现，交易与提现记录可随时查询。</p></div>
 <div class="funding-hero-side"><span class="funding-badge">${icon('shield', 14)} ACCOUNT FUNDS</span><a class="btn btn-ghost btn-sm" href="#/ledger">${icon('ledger', 14)} 查看资金账本</a></div>
 </header>
 <section class="funding-balance-bar" aria-label="资金概览">
 <div><span>可用 USDT</span><strong data-funding-available>${fmtUsdt(data.balance.available)}</strong><small>可下单、理财或申请提现</small></div>
 <div><span>提现冻结</span><strong>${fmtUsdt(data.balance.locked)}</strong><small>待审核或待打款的提现</small></div>
 <div><span>资金合计</span><strong>${fmtUsdt(data.balance.total)}</strong><small>资产</small></div>
 <div class="funding-balance-note">${icon('info', 15)} <span>${escapeHtml(data.sandboxNotice)}</span></div>
 </section>
 <div class="funding-tabs" role="tablist" aria-label="资金功能">
 ${tabs.map(([key, label, glyph]) => `<button type="button" role="tab" aria-selected="${activeTab === key}" class="funding-tab ${activeTab === key ? 'is-active' : ''}" data-fund-tab="${key}">${icon(glyph, 15)} ${label}</button>`).join('')}
 </div>
 ${activeTab === 'deposit' ? depositPanel(data) : activeTab === 'withdraw' ? withdrawPanel(data) : addressPanel(data)}
 ${history(data)}
 </div>`;

 const reload = () => ctx.refresh();

 root.querySelectorAll('[data-fund-tab]').forEach((button) => button.addEventListener('click', () => {
 activeTab = button.dataset.fundTab;
 reload();
 }));

 root.querySelectorAll('[data-copy-address]').forEach((button) => button.addEventListener('click', async () => {
 try {
 await navigator.clipboard.writeText(button.dataset.copyAddress);
 toast('充值地址已复制');
 } catch {
 toast('浏览器未允许复制，请手动选择地址', 'error');
 }
 }));

 const demoHash = root.querySelector('[data-demo-hash]');
 if (demoHash) demoHash.addEventListener('click', () => {
 const input = root.querySelector('#funding-deposit-tx');
 if (input) {
 const bytes = crypto.getRandomValues(new Uint8Array(16));
 input.value = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
 input.focus();
 }
 });

 const depositForm = root.querySelector('[data-funding-deposit]');
 if (depositForm) depositForm.addEventListener('submit', async (event) => {
 event.preventDefault();
 const form = new FormData(depositForm);
 const button = depositForm.querySelector('[data-submit-deposit]');
 button.disabled = true;
 try {
 const order = await api('/funding/deposits', { method: 'POST', body: { network: form.get('network'), amount: form.get('amount'), txHash: form.get('txHash') } });
 toast(`充值单 ${order.reference} 已提交，等待运营审核`);
 await reload();
 } catch (error) {
 toast(error.message || '充值提交失败', 'error');
 button.disabled = false;
 }
 });

 const withdrawForm = root.querySelector('[data-funding-withdraw]');
 if (withdrawForm) {
 const amount = withdrawForm.querySelector('[name=amount]');
 const fee = Number(data.rules.withdrawalFee);
 const net = withdrawForm.querySelector('[data-withdraw-net]');
 const update = () => {
 const value = Number(amount.value);
 net.textContent = Number.isFinite(value) && value > fee ? `${fmtUsdt(value - fee)} USDT` : '—';
 };
 amount.addEventListener('input', update);
 withdrawForm.addEventListener('submit', async (event) => {
 event.preventDefault();
 const form = new FormData(withdrawForm);
 const button = withdrawForm.querySelector('[data-submit-withdraw]');
 button.disabled = true;
 try {
 await api('/funding/withdrawals', { method: 'POST', body: { addressId: Number(form.get('addressId')), amount: form.get('amount') } });
 toast('提现申请已提交，对应金额已冻结');
 await reload();
 } catch (error) {
 toast(error.message || '提现提交失败', 'error');
 button.disabled = false;
 }
 });
 }

 const addressForm = root.querySelector('[data-funding-address]');
 if (addressForm) addressForm.addEventListener('submit', async (event) => {
 event.preventDefault();
 const form = new FormData(addressForm);
 const button = addressForm.querySelector('button[type=submit]');
 button.disabled = true;
 try {
 await api('/funding/addresses', { method: 'POST', body: { network: form.get('network'), address: form.get('address'), label: form.get('label') } });
 toast('提现地址已绑定');
 await reload();
 } catch (error) {
 toast(error.message || '地址绑定失败', 'error');
 button.disabled = false;
 }
 });

 root.querySelectorAll('[data-delete-address]').forEach((button) => button.addEventListener('click', async () => {
 const ok = await confirmDialog({ title: '删除这个地址？', message: '删除后不会影响历史提现记录；仍被待审核提现引用的地址不能删除。', confirmLabel: '确认删除', tone: 'danger' });
 if (!ok) return;
 try {
 await api(`/funding/addresses/${button.dataset.deleteAddress}`, { method: 'DELETE' });
 toast('地址已删除');
 await reload();
 } catch (error) {
 toast(error.message || '地址删除失败', 'error');
 }
 }));

 root.querySelectorAll('[data-cancel-withdrawal]').forEach((button) => button.addEventListener('click', async () => {
 const ok = await confirmDialog({ title: '撤回这笔提现申请？', message: '只有在等待初审的提现可以撤回；冻结的 USDT 会立即退回可用余额。', confirmLabel: '确认撤回', tone: 'danger' });
 if (!ok) return;
 try {
 await api(`/funding/withdrawals/${button.dataset.cancelWithdrawal}/cancel`, { method: 'POST' });
 toast('提现已撤回，冻结资金已退回可用余额');
 await reload();
 } catch (error) {
 toast(error.message || '撤回失败', 'error');
 }
 }));
}
