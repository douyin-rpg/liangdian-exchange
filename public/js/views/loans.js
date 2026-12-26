import { api } from '../api.js';
import { icon } from '../icons.js';
import { confirmDialog, toast } from '../ui.js';
import { escapeHtml, fmtPrice, fmtQty, fmtTime, fmtUsdt } from '../format.js';

function riskLabel(risk) { return { healthy: '抵押充足', warning: '需要关注', liquidation: '接近强平' }[risk] || risk; }

function activeLoanCard(loan) {
  return `<article class="loan-card">
    <div class="loan-card-head">
      <div><div class="loan-asset"><span class="loan-asset-badge">${escapeHtml(loan.asset.slice(0, 1))}</span><div><b>借入 ${escapeHtml(loan.asset)}</b><small>${escapeHtml(loan.assetName)} · ${fmtTime(loan.borrowedAt)}</small></div></div></div>
      <span class="loan-risk ${loan.risk}">${riskLabel(loan.risk)} · LTV ${loan.ltvPct.toFixed(2)}%</span>
    </div>
    <div class="loan-card-grid">
      <div><span>待还本金</span><b>${fmtQty(loan.principal, 8)} ${escapeHtml(loan.asset)}</b></div>
      <div><span>累计利息</span><b>${fmtQty(loan.interest, 8)} ${escapeHtml(loan.asset)}</b></div>
      <div><span>应还合计</span><b>${fmtQty(loan.totalDue, 8)} ${escapeHtml(loan.asset)}</b></div>
      <div><span>占用保证金</span><b>${fmtUsdt(loan.collateral, 2)} USDT</b></div>
      <div><span>当前参考价格</span><b>$${fmtPrice(loan.price)}</b></div>
      <div><span>当前债务价值</span><b>$${fmtUtq(loan.debtValue)}</b></div>
    </div>
    <div class="loan-card-foot">
      <span>强平线 LTV ${loan.liquidationLtvPct}% · 最长 ${loan.maxDurationDays} 天</span>
      <button class="btn btn-lime btn-sm" data-loan-repay="${loan.id}">归还借币 ${icon('arrowRight', 14)}</button>
    </div>
  </article>`;
}

function fmtUtq(value) { return fmtUsdt(Number(value || 0)); }

function loanHistoryRow(loan) {
  return `<tr>
    <td data-label="资产">${escapeHtml(loan.asset)}</td>
    <td data-label="借入本金">${fmtQty(loan.principal, 8)} ${escapeHtml(loan.asset)}</td>
    <td data-label="已还利息">${fmtQty(loan.interest, 8)} ${escapeHtml(loan.asset)}</td>
    <td data-label="已释放保证金">${fmtUsdt(loan.collateral)} USDT</td>
    <td data-label="时间"><span>${fmtTime(loan.borrowedAt)}</span><small class="table-sub">还清 ${fmtTime(loan.repaidAt)}</small></td>
  </tr>`;
}

export async function render(root, ctx) {
  const data = await api('/loans/overview');
  if (!ctx.isActive()) return;
  const { rules, coins, active, history } = data;
  const firstCoin = coins[0];

  root.innerHTML = `<div class="page-stack products-page loans-page">
    <div class="page-heading-row">
      <div>
        <div class="eyebrow">CRYPTO CREDIT · 借币</div>
        <h1>借币</h1>
        <p class="page-subtitle">以 USDT 作为保证金借入平台币种，按日计息，随借随还。借款资产立即到账钱包，还清后保证金自动释放。</p>
      </div>
      <span class="risk-tag">${icon('shield', 14)} 足额抵押 · 风控透明</span>
    </div>

    <div class="loan-rules-bar">
      <div><span>最高 LTV</span><b>${rules.maxLtvPercent}%</b></div>
      <div><span>强平线</span><b>${rules.liquidationLtvPercent}%</b></div>
      <div><span>日利率</span><b>${rules.dailyRatePercent}%</b></div>
      <div><span>最长借期</span><b>${rules.maxDurationDays} 天</b></div>
      <div><span>可用保证金 USDT</span><b class="text-accent">${fmtUsdt(data.collateralAvailable)}</b></div>
      <div><span>已锁定保证金</span><b>${fmtUsdt(data.collateralLocked)}</b></div>
    </div>

    <div class="loan-grid">
      <section class="panel loan-borrow">
        <div class="panel-head"><div><div class="eyebrow">BORROW</div><h2>借入币种</h2></div><span class="risk-tag">借款即到账</span></div>
        <form id="loan-form" data-loan-form autocomplete="off">
          <div class="field"><label for="loan-asset">选择借入币种</label><select id="loan-asset" data-loan-asset>${coins.map((coin) => `<option value="${escapeHtml(coin.asset)}">${escapeHtml(coin.asset)} · ${escapeHtml(coin.name)} · $${fmtPrice(coin.price)}</option>`).join('')}</select></div>
          <div class="field"><label for="loan-amount">借入数量 <span data-loan-asset-unit>${escapeHtml(firstCoin?.asset || '')}</span></label><input id="loan-amount" data-loan-amount type="number" min="0" step="any" inputmode="decimal" placeholder="0.00"></div>
          <div class="loan-quote">
            <div><span>需要锁定保证金</span><b><span data-loan-collateral>—</span> USDT</b></div>
            <div><span>当前可借上限</span><b data-loan-max>—</b></div>
            <div><span>预计日利息</span><b><span data-loan-daily>—</span> <span data-loan-unit>${escapeHtml(firstCoin?.asset || '')}</span></b></div>
          </div>
          <div class="form-error" data-loan-error role="alert" hidden></div>
          <button class="btn btn-lime btn-block" data-loan-submit type="submit">${icon('loans', 16)} 确认借币</button>
          <p class="swap-footnote">${icon('info', 13)} 保证金按最高 LTV 自动计算；利息按实际借用时间累计，提前还款只收取已产生利息。</p>
        </form>
      </section>

      <aside class="panel loan-info">
        <div class="panel-head"><div><div class="eyebrow">LOAN TERMS</div><h2>借币规则</h2></div></div>
        <div class="loan-steps">
          <div><b>01</b><span>选择想要借入的币种与数量。</span></div>
          <div><b>02</b><span>系统按最高 ${rules.maxLtvPercent}% LTV 锁定 USDT 保证金。</span></div>
          <div><b>03</b><span>借入币种到账钱包，可随时归还本息并释放保证金。</span></div>
        </div>
        <div class="loan-note">
          <b>风险提示</b>
          <p>保证金价值或借入资产价格变化都会影响 LTV。当 LTV 达到 ${rules.liquidationLtvPercent}% 时，订单将被强制平仓并处置保证金。</p>
        </div>
      </aside>
    </div>

    <section class="panel loan-active-panel">
      <div class="panel-head"><div><div class="eyebrow">ACTIVE LOANS</div><h2>进行中的借币 <span class="count-pill">${active.length}</span></h2></div><span class="risk-tag">按日计息</span></div>
      ${active.length ? `<div class="loan-cards">${active.map(activeLoanCard).join('')}</div>` : `<div class="empty-state compact">${icon('loans', 28)}<h3>暂无进行中的借币</h3><p>选择上方币种，用 USDT 保证金开启第一笔借币。</p></div>`}
    </section>

    <section class="panel loan-history-panel">
      <div class="panel-head"><div><div class="eyebrow">LOAN HISTORY</div><h2>借币记录</h2></div><span class="risk-tag">已还清 ${history.length} 笔</span></div>
      ${history.length ? `<div class="table-wrap"><table class="data-table loan-history-table">
        <thead><tr><th>资产</th><th>借入本金</th><th>已还利息</th><th>已释放保证金</th><th>借入 / 还清时间</th></tr></thead>
        <tbody>${history.map(loanHistoryRow).join('')}</tbody>
      </table></div>` : `<div class="empty-state compact">${icon('clock', 28)}<h3>还没有借币记录</h3><p>还清后的借币记录会显示在这里。</p></div>`}
    </section>
  </div>`;

  const form = root.querySelector('[data-loan-form]');
  const assetSelect = root.querySelector('[data-loan-asset]');
  const amountInput = root.querySelector('[data-loan-amount]');
  const errorBox = root.querySelector('[data-loan-error]');
  const submit = root.querySelector('[data-loan-submit]');
  const coin = () => coins.find((item) => item.asset === assetSelect.value) || firstCoin;

  function syncPreview() {
    const selected = coin();
    const amount = Number(amountInput.value) || 0;
    const collateral = amount > 0 ? amount * selected.price / (rules.maxLtvPercent / 100) : 0;
    root.querySelector('[data-loan-asset-unit]').textContent = selected.asset;
    root.querySelector('[data-loan-unit]').textContent = selected.asset;
    root.querySelector('[data-loan-collateral]').textContent = collateral > 0 ? fmtUsdt(collateral) : '—';
    root.querySelector('[data-loan-max]').textContent = `${fmtQty(selected.maxBorrow, 8)} ${selected.asset}`;
    root.querySelector('[data-loan-daily]').textContent = amount > 0 ? fmtQty(amount * rules.dailyRatePercent / 100, 8) : '—';
  }
  assetSelect.addEventListener('change', syncPreview);
  amountInput.addEventListener('input', () => { errorBox.hidden = true; syncPreview(); });
  syncPreview();

  form.addEventListener('submit', async (event) => {
    event.preventDefault(); errorBox.hidden = true;
    submit.disabled = true;
    try { await api('/loans/borrow', { method: 'POST', body: { asset: assetSelect.value, amount: amountInput.value } }); toast('借币成功，借入资产已到账钱包', 'success'); await ctx.refresh(); }
    catch (error) { errorBox.hidden = false; errorBox.textContent = error.message; submit.disabled = false; }
  });

  root.querySelectorAll('[data-loan-repay]').forEach((button) => button.addEventListener('click', async () => {
    const loan = active.find((item) => String(item.id) === button.dataset.loanRepay);
    if (!loan) return;
    const accepted = await confirmDialog({ title: '确认归还借币', message: `将归还 ${fmtQty(loan.totalDue, 8)} ${loan.asset}（本金与利息），并释放 ${fmtUsdt(loan.collateral)} USDT 保证金。`, confirmLabel: '确认还款', cancelLabel: '暂不还款' });
    if (!accepted) return;
    button.disabled = true;
    try { await api(`/loans/${loan.id}/repay`, { method: 'POST' }); toast('借币已还清，保证金已释放', 'success'); await ctx.refresh(); }
    catch (error) { toast(error.message, 'error'); button.disabled = false; }
  }));
}
