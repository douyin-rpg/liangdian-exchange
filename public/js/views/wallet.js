import { api } from '../api.js';
import { escapeHtml, fmtDate, fmtTime, fmtUsdt } from '../format.js';
import { icon } from '../icons.js';
import { confirmDialog, toast } from '../ui.js';
import qrcode from '../vendor/qrcode.mjs';

const STATUS = {
 pending: ['待审核', 'status-neutral'],
 reviewed: ['待打款', 'status-neutral'],
 approved: ['已入账', 'status-positive'],
 paid: ['已打款', 'status-positive'],
 rejected: ['已驳回', 'status-negative'],
 cancelled: ['已撤回', 'status-muted'],
};
const MONTHS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const COUNTRIES = [['CN', '中国'], ['US', '美国'], ['GB', '英国'], ['CA', '加拿大'], ['AU', '澳大利亚'], ['SG', '新加坡'], ['HK', '中国香港'], ['JP', '日本'], ['KR', '韩国'], ['DE', '德国'], ['FR', '法国'], ['ES', '西班牙'], ['OTHER', '其他']];

function money(value, digits = 2) {
 return `${fmtUsdt(value, digits)} <small>USDT</small>`;
}

function statusPill(row, kind) {
 let label;
 let cls;
 if (kind === 'withdrawal' && row.chainStatus === 'pending_confirmation') {
 [label, cls] = ['链上确认中', 'status-neutral'];
 } else if (kind === 'withdrawal' && row.chainStatus === 'broadcast_failed') {
 [label, cls] = ['广播失败 · 待重试', 'status-negative'];
 } else if (kind === 'withdrawal' && row.chainStatus === 'failed' && row.status === 'rejected') {
 [label, cls] = ['链上失败 · 已退回', 'status-negative'];
 } else {
 [label, cls] = STATUS[row.status] || [row.status, 'status-neutral'];
 }
 return `<span class="funding-status ${cls}">${escapeHtml(label)}</span>`;
}

function short(value, head = 12, tail = 6) {
 const clean = String(value || '');
 return clean.length > head + tail + 3 ? `${clean.slice(0, head)}…${clean.slice(-tail)}` : clean;
}

function explorerTx(network, hash) {
 if (!hash) return '';
 return network === 'TRC20'
 ? `https://tronscan.org/#/transaction/${encodeURIComponent(hash)}`
 : `https://etherscan.io/tx/${encodeURIComponent(hash)}`;
}

function txLink(network, hash) {
 return `<a class="wallet-tx-link" href="${escapeHtml(explorerTx(network, hash))}" target="_blank" rel="noopener noreferrer" title="在区块浏览器查看交易">${escapeHtml(short(hash, 14, 8))} ↗</a>`;
}

function empty(title, text, action = '') {
 return `<div class="funding-empty"><span>${icon('wallet', 25)}</span><strong>${title}</strong><p>${text}</p>${action}</div>`;
}

function kycGate(ctx, title, text) {
 return `<section class="panel acct-kyc-gate"><span class="acct-kyc-gate-icon">${icon('idCard', 30)}</span><span class="eyebrow">KYC REQUIRED</span><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p><div><a class="btn btn-lime" href="#/kyc">${icon('idCard', 15)} 前往身份认证</a></div></section>`;
}

function networkCards(data) {
 const onchain = data.walletMode === 'onchain';
 return data.networks.map((net) => {
 let qrMarkup = '';
 try {
 const qr = qrcode(0, 'M');
 qr.addData(String(net.depositAddress || ''));
 qr.make();
 qrMarkup = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true, alt: { text: `${net.network} USDT 充值地址二维码` }, title: { text: `${net.network} USDT deposit address` } });
 } catch { /* the address and copy button still work if QR rendering fails */ }
 return `
 <article class="funding-network" data-funding-network="${escapeHtml(net.network)}">
 <div class="funding-network-head">
 <span class="funding-network-glyph">${icon(net.network === 'TRC20' ? 'bolt' : 'shield', 18)}</span>
 <div><strong>${escapeHtml(net.network)}</strong><small>${escapeHtml(net.label)}</small></div>
 <span class="funding-network-confirm">${net.confirmations} 次确认</span>
 </div>
 <div class="wallet-deposit-body">
 <div class="wallet-deposit-qr">${qrMarkup}</div>
 <div class="wallet-deposit-copy">
 <div class="funding-address-row">
 <code class="funding-address" data-deposit-address="${escapeHtml(net.network)}">${escapeHtml(net.depositAddress)}</code>
 <button type="button" class="icon-button" data-copy-address="${escapeHtml(net.depositAddress)}" aria-label="复制充值地址">${icon('copy', 15)}</button>
 </div>
 <small>只支持 ${escapeHtml(net.asset || 'USDT')} · ${escapeHtml(net.chain)}</small>
 </div>
 </div>
 <p>${onchain ? `向此专属地址转入 USDT，达到 ${net.confirmations} 次网络确认后自动入账。请勿使用其他网络或转入其他资产。` : `最低充值 ${fmtUsdt(net.minDeposit, 0)} USDT，提交凭证后等待管理员审核。`}</p>
 </article>`;
 }).join('');
}

function onchainDepositPanel(data) {
 return `<section class="funding-panel" data-funding-panel="deposit">
 <div class="funding-section-head">
 <div><span class="funding-kicker">USDT DEPOSIT</span><h2>充值 USDT</h2><p>下方是您的专属充值地址。链上转账经网络确认后，USDT 会自动记入可用余额。</p></div>
 <span class="funding-badge">${icon('shield', 13)} 链上直充</span>
 </div>
 <div class="funding-network-grid">${networkCards(data)}</div>
 <div class="wallet-deposit-notes">
 <div>${icon('info', 15)}<span>仅支持 USDT · TRC20 与 USDT · ERC20。请务必选择与页面一致的网络；错误网络或错误资产可能无法找回。</span></div>
 <div>${icon('clock', 15)}<span>每笔充值需达到对应网络的确认数后自动入账；入账金额以链上实际到账为准，无需提交人工审核。</span></div>
 <div>${icon('shield', 15)}<span>个人充值地址仅属于当前账户。充值记录和链上交易哈希可在下方随时查询。</span></div>
 </div>
 </section>`;
}

function manualDepositPanel(data) {
 return `<section class="funding-panel" data-funding-panel="deposit">
 <div class="funding-section-head">
 <div><span class="funding-kicker">DEPOSIT REQUEST</span><h2>充值</h2><p>提交充值申请后进入「待审核」，管理员审核通过后才会增加可用余额；同一凭证不能重复提交。</p></div>
 <span class="funding-badge">${icon('shield', 13)} 账本</span>
 </div>
 <div class="funding-network-grid">${networkCards(data)}</div>
 <form class="funding-form" data-funding-deposit novalidate>
 <div class="funding-field"><label for="funding-network">充值网络</label>
 <select id="funding-network" name="network" class="funding-control">${data.networks.map((net) => `<option value="${escapeHtml(net.network)}">${escapeHtml(net.network)} · ${escapeHtml(net.chain)}</option>`).join('')}</select>
 </div>
 <div class="funding-field"><label for="funding-deposit-amount">充值金额</label>
 <div class="funding-input-wrap"><input id="funding-deposit-amount" name="amount" class="funding-control" inputmode="decimal" placeholder="最低 ${fmtUsdt(data.rules.depositMin, 0)}" autocomplete="off" required><span>USDT</span></div>
 </div>
 <div class="funding-field funding-field-wide"><label for="funding-deposit-tx">充值凭证</label>
 <div class="funding-input-wrap"><input id="funding-deposit-tx" name="txHash" class="funding-control" placeholder="16–96 位十六进制字符串" autocomplete="off" spellcheck="false" required><button type="button" class="funding-text-btn" data-demo-hash>生成示例凭证</button></div>
 <small>记录凭证后由人工审核，审核通过后计入可用余额。</small>
 </div>
 <div class="funding-form-foot"><span>${icon('info', 14)} 当前可用 ${fmtUsdt(data.balance.available)} USDT</span><button type="submit" class="btn btn-lime" data-submit-deposit>${icon('arrowDownLeft', 15)} 提交充值申请</button></div>
 </form>
 </section>`;
}

function depositPanel(data) {
 return data.walletMode === 'onchain' ? onchainDepositPanel(data) : manualDepositPanel(data);
}

function addressOptions(data) {
 return data.addresses.map((address) => `<option value="${address.id}">${escapeHtml(address.network)} · ${escapeHtml(address.label || '已绑定地址')} · ${escapeHtml(short(address.address, 10, 5))}</option>`).join('');
}

function cardOptions(data) {
 return data.bankCards.map((card) => `<option value="${card.id}">${escapeHtml(card.brand)} •••• ${escapeHtml(card.last4)} · ${escapeHtml(card.cardholder)}</option>`).join('');
}

function withdrawPanel(data, ctx) {
 const kycOk = Number(data.kyc.level) >= 1;
 const hasWallet = data.addresses.length > 0;
 const onchain = data.walletMode === 'onchain';
 const hasBank = !onchain && data.bankCards.length > 0;
 if (!kycOk) return kycGate(ctx, '提现前请先完成基础认证', '完成 Lv1 身份认证后，才能绑定收款地址或银行卡并发起提现。');
 if (!hasWallet && !hasBank) {
 return `<section class="funding-panel" data-funding-panel="withdraw"><div class="funding-section-head"><div><span class="funding-kicker">WITHDRAWAL</span><h2>提现</h2><p>提现只能转入本人已绑定的收款方式。请先完成基础认证并绑定 USDT 钱包地址。</p></div></div>${empty('还没有可用的收款方式', '绑定 USDT 提现地址后，就可以发起提现申请。', `<a class="btn btn-lime" href="#/wallet?tab=addresses">绑定提现地址</a>`)}</section>`;
 }
 const feePercent = Number(data.settings.withdrawalFeePercent || 0);
 const vip = data.vip || null;
 const vipWithdrawNote = vip
  ? `<div class="funding-vip-note">${icon('shield', 14)} <span>当前 ${escapeHtml(vip.name)} · 单笔提现上限 ${fmtUsdt(vip.withdrawalLimit, 0)} USDT</span><a href="#/account">查看 VIP 权益 ${icon('arrowUpRight', 12)}</a></div>`
  : '';
 return `<section class="funding-panel" data-funding-panel="withdraw">
 <div class="funding-section-head">
  <div><span class="funding-kicker">WITHDRAWAL</span><h2>提现</h2><p>${onchain ? '提交后冻结对应 USDT。管理员审核通过后通过 USDT 链上转账出款，达到网络确认数后完成提现。' : '提交后立即冻结对应可用 USDT；待审核阶段可自行撤回，由管理员审核并确认出款。'}</p></div>
 <span class="funding-badge">${icon('lock', 13)} 可用 ${fmtUsdt(data.balance.available)} USDT</span>
 </div>
 <form class="funding-form acct-withdraw-form" data-funding-withdraw novalidate>
 <div class="funding-field funding-field-wide"><label>提现方式</label>
 <div class="acct-segment" role="group" aria-label="提现方式">
 <button type="button" class="acct-segment-btn ${hasWallet ? 'is-active' : ''}" data-withdraw-method="wallet" ${hasWallet ? '' : 'disabled'}>${icon('wallet', 15)} 钱包地址</button>
 ${onchain ? '' : `<button type="button" class="acct-segment-btn ${!hasWallet && hasBank ? 'is-active' : ''}" data-withdraw-method="bank" ${hasBank ? '' : 'disabled'}>${icon('bank', 15)} 银行卡</button>`}
 </div>
 </div>
 <div class="funding-field funding-field-wide" data-method-panel="wallet" ${hasWallet ? '' : 'hidden'}><label for="funding-withdraw-address">接收钱包地址</label><select id="funding-withdraw-address" name="addressId" class="funding-control">${addressOptions(data)}</select></div>
 ${onchain ? '' : `<div class="funding-field funding-field-wide" data-method-panel="bank" ${hasWallet ? 'hidden' : ''}><label for="funding-withdraw-card">接收银行卡</label><select id="funding-withdraw-card" name="bankCardId" class="funding-control">${cardOptions(data)}</select></div>`}
 <div class="funding-field"><label for="funding-withdraw-amount">提现金额</label>
 <div class="funding-input-wrap"><input id="funding-withdraw-amount" name="amount" class="funding-control" inputmode="decimal" placeholder="${fmtUsdt(data.rules.withdrawalMin, 0)} 起" autocomplete="off" required><span>USDT</span></div>
 </div>
 <div class="funding-quote" aria-live="polite">
 <div><span>手续费（${feePercent}%）</span><strong data-withdraw-fee>—</strong></div>
 <div><span>预计到账</span><strong data-withdraw-net>—</strong></div>
 </div>
 ${vipWithdrawNote}
 <div class="funding-form-foot"><span>${icon('info', 14)} 最低提现 ${fmtUsdt(data.rules.withdrawalMin, 0)} USDT；手续费按当前规则 ${feePercent}% 计算，从提现金额中扣除。</span><button type="submit" class="btn btn-lime" data-submit-withdraw>${icon('arrowUpRight', 15)} 提交提现申请</button></div>
 </form>
 </section>`;
}

function cancelButton(row) {
 if (row.status !== 'pending') return '';
 return `<button type="button" class="btn btn-ghost btn-sm" data-cancel-withdrawal="${row.id}">撤回申请</button>`;
}

function history(data) {
 const onchain = data.walletMode === 'onchain';
 const confirmationsFor = (row) => data.networks.find((net) => net.network === row.network)?.confirmations || 0;
 const rows = [
 ...data.deposits.map((item) => ({ ...item, kind: 'deposit' })),
 ...data.withdrawals.map((item) => ({ ...item, kind: 'withdrawal' })),
 ].sort((a, b) => b.createdAt - a.createdAt);
 return `<section class="funding-panel funding-history">
  <div class="funding-section-head"><div><span class="funding-kicker">TRANSACTIONS</span><h2>充提记录</h2><p>${onchain ? '每笔链上充值、提现审核及网络确认状态都可以在这里查询。' : '每笔申请、审核和出款的状态变化都会记录。'}</p></div><span class="funding-badge">${rows.length} 笔</span></div>
 ${rows.length ? `<div class="funding-history-list">${rows.map((row) => {
 const incoming = row.kind === 'deposit';
 const isBank = row.method === 'bank' || row.network === 'BANK';
 const title = incoming ? `${row.network} 充值` : isBank ? '银行卡提现申请' : `${row.network} 提现申请`;
 const depositHash = row.chainTxHash || row.txHash;
 const meta = incoming
 ? (onchain ? `链上交易 ${txLink(row.network, depositHash)}` : `凭证 ${short(depositHash, 12, 6)}`)
 : `${isBank ? '到账银行卡' : '到账地址'} ${short(row.address, 12, 6)} · 手续费 ${fmtUsdt(row.fee)}`;
 const reason = row.reviewReason ? `<small>审核备注：${escapeHtml(row.reviewReason)}</small>` : '';
 const need = confirmationsFor(row);
 const proof = incoming
 ? (onchain && row.confirmations ? `<small>${icon('check', 12)} ${row.confirmations} 次网络确认${row.blockNumber ? ` · 区块 ${row.blockNumber}` : ''}</small>` : '')
 : row.txHash
 ? `<small class="mono">${onchain ? `链上交易 ${txLink(row.network, row.txHash)}${need ? ` · ${row.confirmations || 0}/${need} 次确认` : ''}` : `打款备注：${escapeHtml(row.txHash)}`}</small>`
 : '';
 const error = !incoming && row.lastError ? `<small class="wallet-error-line">${escapeHtml(row.lastError)}</small>` : '';
 return `<article class="funding-history-row" data-funding-order="${row.kind}" data-status="${row.status}">
 <span class="funding-history-icon ${incoming ? 'is-in' : 'is-out'}">${icon(incoming ? 'arrowDownLeft' : 'arrowUpRight', 17)}</span>
 <div class="funding-history-main"><div><strong>${title}</strong><code>${row.reference}</code>${statusPill(row, row.kind)}</div><p>${meta} · ${fmtTime(row.createdAt)}</p>${reason}${proof}${error}</div>
 <div class="funding-history-amount"><strong>${incoming ? '+' : '−'}${fmtUsdt(row.amount)} <small>USDT</small></strong>${!incoming ? `<small>到账 ${fmtUsdt(row.netAmount)} USDT</small>` : ''}${cancelButton(row)}</div>
 </article>`;
 }).join('')}</div>` : empty('还没有充提记录', '提交第一笔充值申请或提现后，会在这里显示完整状态。')}
 </section>`;
}

function addressPanel(data) {
 if (Number(data.kyc.level) < 1) return kycGate({}, '绑定钱包地址需先完成认证', '完成 Lv1 基础认证后，可绑定 TRC20 / ERC20 地址用于本人提现。');
 return `<section class="funding-panel" data-funding-panel="addresses">
 <div class="funding-section-head">
 <div><span class="funding-kicker">WALLET ADDRESSES</span><h2>钱包地址簿</h2><p>最多保存 ${data.rules.maxAddresses} 个地址。提现只能转入本人已绑定的地址，已绑定地址需通过格式校验。</p></div>
 <span class="funding-badge">${icon('shield', 13)} 地址 ${data.addresses.length} / ${data.rules.maxAddresses}</span>
 </div>
 <div class="funding-address-layout">
 <div class="funding-address-list">
 ${data.addresses.length ? data.addresses.map((address) => `
 <article class="funding-address-card" data-address-id="${address.id}">
 <span class="funding-network-glyph">${icon(address.network === 'TRC20' ? 'bolt' : 'shield', 18)}</span>
 <div><div class="funding-address-title"><strong>${escapeHtml(address.network)}</strong><span>${escapeHtml(address.label || '未命名地址')}</span></div><code>${escapeHtml(address.address)}</code><small>添加于 ${fmtDate(address.createdAt)}</small></div>
 <button type="button" class="icon-button funding-address-delete" data-delete-address="${address.id}" aria-label="删除该地址">${icon('x', 15)}</button>
 </article>`).join('') : empty('还没有钱包地址', '完成基础认证后，绑定一个钱包地址，再提交提现申请。')}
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

function cardsPanel(data) {
 if (Number(data.kyc.level) < 1) return kycGate({}, '绑定银行卡需先完成认证', '完成 Lv1 基础认证后，可绑定本人银行卡用于提现。');
 const years = Array.from({ length: 16 }, (_, index) => new Date().getFullYear() + index);
 return `<section class="funding-panel" data-funding-panel="cards">
 <div class="funding-section-head">
 <div><span class="funding-kicker">BANK CARDS</span><h2>银行卡</h2><p>仅支持绑定本人名下的 Visa、Mastercard、银联等银行卡。卡号仅用于提现审核，后台与页面均脱敏显示。</p></div>
 <span class="funding-badge">${icon('bank', 13)} 已绑定 ${data.bankCards.length} 张</span>
 </div>
 <div class="funding-address-layout">
 <div class="funding-address-list">
 ${data.bankCards.length ? data.bankCards.map((card) => `<article class="funding-address-card" data-bank-card-id="${card.id}">
 <span class="funding-network-glyph">${icon('bank', 18)}</span>
 <div><div class="funding-address-title"><strong>${escapeHtml(card.brand)}</strong><span>${escapeHtml(card.cardholder)}</span></div><code>${escapeHtml(card.maskedNumber)}</code><small>有效期 ${String(card.expiryMonth).padStart(2, '0')}/${card.expiryYear}</small></div>
 <button type="button" class="icon-button funding-address-delete" data-delete-bank-card="${card.id}" aria-label="删除该银行卡">${icon('x', 15)}</button>
 </article>`).join('') : empty('还没有银行卡', '绑定一张银行卡后，可以直接提现到该卡。')}
 </div>
 <form class="funding-form funding-address-form" data-bank-card-form novalidate>
 <h3>绑定新银行卡</h3>
 <div class="funding-field"><label for="bank-card-number">银行卡号</label><input id="bank-card-number" name="cardNumber" class="funding-control" inputmode="numeric" autocomplete="cc-number" placeholder="13–19 位银行卡号" required></div>
 <div class="funding-field"><label for="bank-card-holder">持卡人姓名</label><input id="bank-card-holder" name="cardholder" class="funding-control" autocomplete="cc-name" placeholder="与银行卡预留姓名一致" required></div>
 <div class="acct-field-row"><div class="funding-field"><label for="bank-exp-month">有效期（月）</label><select id="bank-exp-month" name="expiryMonth" class="funding-control">${MONTHS.map((month) => `<option value="${Number(month)}">${month}</option>`).join('')}</select></div><div class="funding-field"><label for="bank-exp-year">有效期（年）</label><select id="bank-exp-year" name="expiryYear" class="funding-control">${years.map((year) => `<option value="${year}">${year}</option>`).join('')}</select></div></div>
 <div class="funding-field"><label for="bank-country">发卡地区</label><select id="bank-country" name="country" class="funding-control">${COUNTRIES.map(([code, label]) => `<option value="${code}">${label}</option>`).join('')}</select></div>
 <button type="submit" class="btn btn-lime btn-block">${icon('plus', 15)} 绑定银行卡</button>
 </form>
 </div>
 </section>`;
}

export async function render(root, ctx) {
 const data = await api('/wallet/overview');
 if (!ctx.isActive()) return;
 const onchain = data.walletMode === 'onchain';
 let tab = ['withdraw', 'deposit', 'addresses', 'cards'].includes(ctx.query.tab) ? ctx.query.tab : 'withdraw';
 if (onchain && tab === 'cards') tab = 'withdraw';
 const kycOk = Number(data.kyc.level) >= 1;
 const tabs = [['withdraw', '提现', 'arrowUpRight'], ['deposit', '充值', 'arrowDownLeft'], ['addresses', '钱包地址', 'wallet']];
 if (!onchain) tabs.push(['cards', '银行卡', 'bank']);
 root.innerHTML = `<div class="funding-page wallet-page" data-wallet-mode="${escapeHtml(data.walletMode || 'ledger')}">
 <header class="funding-hero">
 <div class="funding-hero-copy"><span class="eyebrow">WALLET</span><h1>钱包</h1><p>${onchain ? '管理可用余额、USDT 链上充值与提现。提现需完成基础身份认证，且只能转入本人已绑定的钱包地址。' : '管理可用余额、充值申请、提现与收款方式。提现需完成基础身份认证，且只能转入本人已绑定的钱包地址或银行卡。'}</p></div>
 <div class="funding-hero-side">${onchain ? `<span class="funding-badge wallet-node-badge"><span class="wallet-node-dot ${data.gateway?.connected ? 'is-online' : ''}"></span>${data.gateway?.connected ? '链上节点在线' : '节点连接中'}</span>` : ''}<span class="funding-badge">${icon('shield', 14)} ${kycOk ? 'KYC 已通过 Lv' + data.kyc.level : 'KYC 未认证'}</span><a class="btn btn-ghost btn-sm" href="#/ledger">${icon('ledger', 14)} 查看资金账本</a></div>
 </header>
 <section class="funding-balance-bar" aria-label="钱包余额">
 <div><span>可用 USDT</span><strong data-funding-available>${fmtUsdt(data.balance.available)}</strong><small>可用于下单、锁仓或申请提现</small></div>
 <div><span>提现冻结</span><strong>${fmtUsdt(data.balance.locked)}</strong><small>待审核或待打款的提现</small></div>
 <div><span>资金合计</span><strong>${fmtUsdt(data.balance.total)}</strong><small>账户资产合计</small></div>
 <div class="funding-balance-note">${icon('shield', 15)} <span>${onchain ? 'USDT · TRC20 / ERC20 链上钱包' : 'USDT · 账户钱包'}</span></div>
 </section>
 ${kycOk ? '' : `<div class="acct-alert is-wait wallet-kyc-alert">${icon('idCard', 17)}<div><strong>完成身份认证后即可提现</strong><p>Lv1 基础认证可解锁钱包地址和银行卡绑定；Lv2 高级认证需额外手持证件自拍。</p></div><a class="btn btn-lime btn-sm" href="#/kyc">前往认证</a></div>`}
 <div class="funding-tabs acct-tabs" role="tablist" aria-label="钱包功能">
 ${tabs.map(([key, label, glyph]) => `<a href="#/wallet?tab=${key}" role="tab" aria-selected="${tab === key}" class="funding-tab ${tab === key ? 'is-active' : ''}" data-fund-tab="${key}">${icon(glyph, 15)} ${label}</a>`).join('')}
 </div>
 ${tab === 'deposit' ? depositPanel(data) : tab === 'withdraw' ? withdrawPanel(data, ctx) : tab === 'addresses' ? addressPanel(data) : cardsPanel(data)}
 ${history(data)}
 </div>`;

 const reload = () => ctx.refresh();

 root.querySelectorAll('[data-copy-address]').forEach((button) => button.addEventListener('click', async () => {
 try {
 await navigator.clipboard.writeText(button.dataset.copyAddress);
 toast('充值地址已复制');
 } catch {
 toast('浏览器未允许复制，请手动选择地址', 'error');
 }
 }));

 root.querySelector('[data-demo-hash]')?.addEventListener('click', () => {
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
 toast(`充值单 ${order.reference} 已提交，等待管理员审核`);
 await reload();
 } catch (error) {
 toast(error.message || '充值提交失败', 'error');
 button.disabled = false;
 }
 });

 const withdrawForm = root.querySelector('[data-funding-withdraw]');
 if (withdrawForm) {
 const amount = withdrawForm.querySelector('[name=amount]');
 const feeLabel = withdrawForm.querySelector('[data-withdraw-fee]');
 const netLabel = withdrawForm.querySelector('[data-withdraw-net]');
 const feePercent = Number(data.settings.withdrawalFeePercent || 0);
 let method = data.addresses.length ? 'wallet' : 'bank';
 const setMethod = (value) => {
 method = value;
 withdrawForm.querySelectorAll('[data-withdraw-method]').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.withdrawMethod === value));
 withdrawForm.querySelectorAll('[data-method-panel]').forEach((panel) => { panel.hidden = panel.dataset.methodPanel !== value; });
 };
 withdrawForm.querySelectorAll('[data-withdraw-method]').forEach((button) => button.addEventListener('click', () => setMethod(button.dataset.withdrawMethod)));
 const update = () => {
 const value = Number(amount.value);
 const fee = value * feePercent / 100;
 const valid = Number.isFinite(value) && value > 0;
 feeLabel.textContent = valid ? `${fmtUsdt(fee)} USDT` : '—';
 netLabel.textContent = valid ? `${fmtUsdt(Math.max(0, value - fee))} USDT` : '—';
 };
 amount.addEventListener('input', update);
 withdrawForm.addEventListener('submit', async (event) => {
 event.preventDefault();
 const form = new FormData(withdrawForm);
 const body = { method, amount: form.get('amount') };
 if (method === 'wallet') body.addressId = Number(form.get('addressId'));
 else body.bankCardId = Number(form.get('bankCardId'));
 const button = withdrawForm.querySelector('[data-submit-withdraw]');
 button.disabled = true;
 try {
 await api('/wallet/withdrawals', { method: 'POST', body });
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
 await api('/wallet/addresses', { method: 'POST', body: { network: form.get('network'), address: form.get('address'), label: form.get('label') } });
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
 await api(`/wallet/addresses/${button.dataset.deleteAddress}`, { method: 'DELETE' });
 toast('地址已删除');
 await reload();
 } catch (error) {
 toast(error.message || '地址删除失败', 'error');
 }
 }));

 root.querySelector('[data-bank-card-form]')?.addEventListener('submit', async (event) => {
 event.preventDefault();
 const form = new FormData(event.currentTarget);
 const button = event.currentTarget.querySelector('button[type=submit]');
 button.disabled = true;
 try {
 await api('/wallet/bank-cards', { method: 'POST', body: {
 cardNumber: form.get('cardNumber'), cardholder: form.get('cardholder'),
 expiryMonth: Number(form.get('expiryMonth')), expiryYear: Number(form.get('expiryYear')),
 country: form.get('country'),
 } });
 toast('银行卡已绑定');
 await reload();
 } catch (error) {
 toast(error.message || '银行卡绑定失败', 'error');
 button.disabled = false;
 }
 });

 root.querySelectorAll('[data-delete-bank-card]').forEach((button) => button.addEventListener('click', async () => {
 const ok = await confirmDialog({ title: '删除这张银行卡？', message: '删除后不会影响已经提交或完成的提现记录。', confirmLabel: '确认删除', tone: 'danger' });
 if (!ok) return;
 try {
 await api(`/wallet/bank-cards/${button.dataset.deleteBankCard}`, { method: 'DELETE' });
 toast('银行卡已删除');
 await reload();
 } catch (error) {
 toast(error.message || '银行卡删除失败', 'error');
 }
 }));

 root.querySelectorAll('[data-cancel-withdrawal]').forEach((button) => button.addEventListener('click', async () => {
 const ok = await confirmDialog({ title: '撤回这笔提现申请？', message: '只有等待审核的提现可以撤回；冻结的 USDT 会立即退回可用余额。', confirmLabel: '确认撤回', tone: 'danger' });
 if (!ok) return;
 try {
 await api(`/wallet/withdrawals/${button.dataset.cancelWithdrawal}/cancel`, { method: 'POST' });
 toast('提现已撤回，冻结资金已退回可用余额');
 await reload();
 } catch (error) {
 toast(error.message || '撤回失败', 'error');
 }
 }));
}
