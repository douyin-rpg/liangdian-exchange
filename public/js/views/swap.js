import { api } from '../api.js';
import { coinMark, setCoinIcons } from '../charts.js';
import { icon } from '../icons.js';
import { escapeHtml, fmtPrice, fmtQty, fmtTime, fmtUsdt } from '../format.js';
import { toast } from '../ui.js';

const TONES = {
  USDT: '#26a17b', BTC: '#f7931a', ETH: '#627eea', BNB: '#f3ba2f', SOL: '#9945ff',
  XRP: '#23292f', DOGE: '#c2a633', ADA: '#0033ad', AVAX: '#e84142', TRX: '#ef0027',
  DOT: '#e6007a', LINK: '#2a5ada', BCH: '#8dc351', LTC: '#345d9d', GOLD: '#d4af37', EOS: '#777777',
};

function coinBadge(asset, tone = TONES[asset] || '#64748b') {
  return coinMark(asset, tone, 'sm');
}

function optionsHtml(assets, selected) {
  return assets.map((asset) => `<option value="${escapeHtml(asset.asset)}" ${asset.asset === selected ? 'selected' : ''}>${escapeHtml(asset.asset)} · ${escapeHtml(asset.name || asset.asset)}</option>`).join('');
}

export async function render(root, ctx) {
  const [portfolio, markets, history] = await Promise.all([
    api('/portfolio'), api('/markets'), api('/swap/history'),
  ]);
  if (!ctx.isActive()) return;
  setCoinIcons(markets);
  const assets = [
    { asset: 'USDT', name: 'Tether USD', price: 1, tone: TONES.USDT },
    ...markets.map((market) => ({
      asset: market.baseAsset, name: market.name, price: Number(market.price), tone: market.tone || TONES[market.baseAsset],
    })),
  ];
  const toneFor = (asset) => assets.find((item) => item.asset === asset)?.tone || TONES[asset] || '#64748b';
  const balances = new Map((portfolio.balances || []).map((item) => [item.asset, item]));
  const recent = (history.items || history || []).slice(0, 12);
  let state = { from: 'USDT', to: 'ETH', amount: '', quote: null, pending: 0 };

  root.innerHTML = `
    <div class="page-stack products-page swap-page">
      <div class="page-heading-row">
        <div>
          <div class="eyebrow">CONVERT · 币币兑换</div>
          <h1>币币兑换</h1>
          <p class="page-subtitle">按实时公开价格，在账户内的 USDT 与平台币种之间即时兑换，成交后余额立即入账。</p>
        </div>
        <a class="btn btn-ghost btn-sm" href="#/wallet">${icon('wallet', 15)} 打开钱包</a>
      </div>

      <div class="swap-grid">
        <section class="panel swap-card">
          <div class="panel-head">
            <div><div class="eyebrow">INSTANT SWAP</div><h2>即时兑换</h2></div>
            <span class="risk-tag">手续费 0.30%</span>
          </div>
          <form id="swap-form" data-swap-form autocomplete="off">
            <div class="swap-side">
              <div class="swap-side-head"><span>支付</span><span>可用 <b data-swap-from-balance>0</b> <span data-swap-from-unit>USDT</span></span></div>
              <div class="swap-input-row">
                <label class="swap-select">${coinBadge('USDT')}<select name="fromAsset" data-swap-from aria-label="支付币种">${optionsHtml(assets, 'USDT')}</select></label>
                <input id="swap-amount" data-swap-amount name="amount" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00" aria-label="支付数量">
              </div>
              <div class="swap-quick">
                <button type="button" class="swap-pct" data-swap-pct="25">25%</button>
                <button type="button" class="swap-pct" data-swap-pct="50">50%</button>
                <button type="button" class="swap-pct" data-swap-pct="75">75%</button>
                <button type="button" class="swap-pct" data-swap-pct="100">全部</button>
              </div>
            </div>

            <button type="button" class="swap-flip" data-swap-flip title="交换方向" aria-label="交换方向">${icon('swap', 20)}</button>

            <div class="swap-side">
              <div class="swap-side-head"><span>获得</span><span>可用 <b data-swap-to-balance>0</b> <span data-swap-to-unit>ETH</span></span></div>
              <div class="swap-input-row">
                <label class="swap-select">${coinBadge('ETH')}<select name="toAsset" data-swap-to aria-label="获得币种">${optionsHtml(assets, 'ETH')}</select></label>
                <output class="swap-receive" data-swap-receive>—</output>
              </div>
            </div>

            <div class="swap-summary">
              <div><span>参考汇率</span><strong data-swap-rate>—</strong></div>
              <div><span>手续费</span><strong data-swap-fee>—</strong></div>
              <div class="swap-summary-total"><span>预计到账</span><strong><span data-swap-net>—</span> <span data-swap-net-unit>ETH</span></strong></div>
            </div>
            <div class="form-error swap-error" data-swap-error role="alert" hidden></div>
            <button class="btn btn-lime btn-block" id="swap-submit" data-swap-submit type="submit" disabled>${icon('swap', 16)} 确认兑换</button>
            <p class="swap-footnote">${icon('shield', 13)} 报价以确认时的公开市场价格为准，手续费从获得币种中扣除。</p>
          </form>
        </section>

        <aside class="panel swap-info">
          <div class="panel-head"><div><div class="eyebrow">HOW IT WORKS</div><h2>兑换说明</h2></div></div>
          <ol class="swap-steps">
            <li><b>01</b><span>选择支付币种与获得币种。</span></li>
            <li><b>02</b><span>输入数量，即时查看汇率、手续费与预计到账。</span></li>
            <li><b>03</b><span>确认成交，新余额立即计入钱包并写入资金账本。</span></li>
          </ol>
          <div class="swap-note">
            <h3>实时公开行情</h3>
            <p>平台以 CoinGecko 的公开行情作为定价参考，支持 USDT 与全部已上架平台币之间的双向兑换。</p>
          </div>
          <a class="swap-info-link" href="#/contracts">前往合约 <span>${icon('arrowRight', 15)}</span></a>
          <a class="swap-info-link" href="#/loans">前往借币 <span>${icon('arrowRight', 15)}</span></a>
        </aside>
      </div>

      <section class="panel swap-history">
        <div class="panel-head">
          <div><div class="eyebrow">CONVERSION HISTORY</div><h2>兑换记录</h2></div>
          <span class="risk-tag">${recent.length} 笔</span>
        </div>
        ${recent.length ? `<div class="table-wrap"><table class="data-table swap-history-table">
          <thead><tr><th>时间</th><th>支付</th><th>获得</th><th>汇率</th><th>手续费</th></tr></thead>
          <tbody>${recent.map((row) => `<tr>
            <td data-label="时间">${fmtTime(row.createdAt)}</td>
            <td data-label="支付"><span class="swap-history-asset">${coinBadge(row.fromAsset)}${fmtQty(row.fromAmount, 8)} ${escapeHtml(row.fromAsset)}</span></td>
            <td data-label="获得"><span class="swap-history-asset">${coinBadge(row.toAsset)}${fmtQty(row.toAmount, 8)} ${escapeHtml(row.toAsset)}</span></td>
            <td data-label="汇率">${fmtPrice(row.rate, 6)}</td>
            <td data-label="手续费">${fmtQty(row.fee, 8)} ${escapeHtml(row.toAsset)}</td>
          </tr>`).join('')}</tbody>
        </table></div>` : `<div class="empty-state compact">${icon('swap', 28)}<h3>还没有兑换记录</h3><p>完成第一笔币币兑换后，记录会显示在这里。</p></div>`}
      </section>
    </div>`;

  const form = root.querySelector('[data-swap-form]');
  const fromSelect = root.querySelector('[data-swap-from]');
  const toSelect = root.querySelector('[data-swap-to]');
  const amountInput = root.querySelector('[data-swap-amount]');
  const submit = root.querySelector('[data-swap-submit]');
  const errorBox = root.querySelector('[data-swap-error]');
  let timer = null;

  const balanceFor = (asset) => Number(balances.get(asset)?.available || 0);
  const assetMeta = (asset) => assets.find((item) => item.asset === asset) || { asset, name: asset };
  const setText = (selector, value) => { const node = root.querySelector(selector); if (node) node.textContent = value; };
  const setError = (message) => { errorBox.hidden = !message; errorBox.textContent = message || ''; };

  function syncAssetChrome() {
    root.querySelectorAll('.swap-side').forEach((side, index) => {
      const asset = index === 0 ? state.from : state.to;
      const badge = side.querySelector('.swap-select .coin-mark');
      if (badge) badge.outerHTML = coinBadge(asset, toneFor(asset));
    });
    setText('[data-swap-from-balance]', fmtQty(balanceFor(state.from), 6));
    setText('[data-swap-to-balance]', fmtQty(balanceFor(state.to), 6));
    setText('[data-swap-from-unit]', state.from);
    setText('[data-swap-to-unit]', state.to);
    setText('[data-swap-net-unit]', state.to);
    setText('[data-swap-receive]', state.quote?.toAmount != null ? fmtQty(state.quote.toAmount, 8) : '—');
  }

  function clearQuote(message = '') {
    state.quote = null;
    submit.disabled = true;
    setText('[data-swap-rate]', '—');
    setText('[data-swap-fee]', '—');
    setText('[data-swap-net]', '—');
    setText('[data-swap-receive]', '—');
    if (message) setError(message); else setError('');
  }

  async function requestQuote() {
    const seq = ++state.pending;
    const amount = Number(state.amount);
    if (!Number.isFinite(amount) || amount <= 0) { clearQuote(); return; }
    if (state.from === state.to) { clearQuote('请选择不同的支付币种和获得币种'); return; }
    try {
      const quote = await api(`/swap/quote?fromAsset=${encodeURIComponent(state.from)}&toAsset=${encodeURIComponent(state.to)}&amount=${encodeURIComponent(state.amount)}`);
      if (seq !== state.pending || !ctx.isActive()) return;
      state.quote = quote;
      setText('[data-swap-rate]', `1 ${state.from} ≈ ${fmtPrice(quote.rate, 8)} ${state.to}`);
      setText('[data-swap-fee]', `${fmtQty(quote.fee, 8)} ${state.to}`);
      setText('[data-swap-net]', fmtQty(quote.toAmount, 8));
      setText('[data-swap-receive]', fmtQty(quote.toAmount, 8));
      setError(quote.canSwap ? '' : '可用余额不足，无法完成本次兑换');
      submit.disabled = !quote.canSwap;
    } catch (error) {
      if (seq !== state.pending || !ctx.isActive()) return;
      clearQuote(error.message);
    }
  }

  fromSelect.addEventListener('change', () => { state.from = fromSelect.value; syncAssetChrome(); requestQuote(); });
  toSelect.addEventListener('change', () => { state.to = toSelect.value; syncAssetChrome(); requestQuote(); });
  amountInput.addEventListener('input', () => {
    state.amount = amountInput.value.trim();
    setError(''); clearQuote(); clearTimeout(timer); timer = setTimeout(requestQuote, 180);
  });
  root.querySelector('[data-swap-flip]').addEventListener('click', () => {
    const nextFrom = state.to; const nextTo = state.from;
    state.from = nextFrom; state.to = nextTo;
    fromSelect.value = state.from; toSelect.value = state.to;
    if (state.quote?.toAmount != null) { state.amount = String(state.quote.toAmount); amountInput.value = state.amount; }
    syncAssetChrome(); requestQuote();
  });
  form.querySelectorAll('[data-swap-pct]').forEach((button) => button.addEventListener('click', () => {
    const pct = Number(button.dataset.swapPct);
    const raw = balanceFor(state.from) * pct / 100;
    const digits = state.from === 'USDT' ? 2 : 6;
    const factor = 10 ** digits;
    state.amount = raw > 0 ? String(Math.floor(raw * factor) / factor) : '0';
    amountInput.value = state.amount;
    setError(''); requestQuote();
  }));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.quote?.canSwap) return;
    submit.disabled = true; setError('');
    try {
      const result = await api('/swap', { method: 'POST', body: { fromAsset: state.from, toAsset: state.to, amount: state.amount } });
      toast(`已兑换：支付 ${fmtQty(result.fromAmount, 8)} ${result.fromAsset}，获得 ${fmtQty(result.toAmount, 8)} ${result.toAsset}`, 'success');
      await ctx.refresh();
    } catch (error) { setError(error.message); submit.disabled = false; }
  });

  syncAssetChrome();
}
