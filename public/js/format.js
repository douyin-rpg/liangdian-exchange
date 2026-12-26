const compactUsdFormatter = new Intl.NumberFormat('en-US', {
 style: 'currency',
 currency: 'USD',
 notation: 'compact',
 maximumFractionDigits: 2,
});
const compactNumberFormatter = new Intl.NumberFormat('en-US', {
 notation: 'compact',
 maximumFractionDigits: 2,
});

export function decimalsForPrice(value) {
 const abs = Math.abs(Number(value));
 if (abs >= 1000) return 2;
 if (abs >= 1) return 2;
 return 4;
}

export function fmtPrice(value, decimals = decimalsForPrice(value)) {
 return new Intl.NumberFormat('en-US', {
 minimumFractionDigits: decimals,
 maximumFractionDigits: decimals,
 }).format(Number(value) || 0);
}

export function fmtUsdt(value, decimals = 2) {
 return new Intl.NumberFormat('en-US', {
 minimumFractionDigits: decimals,
 maximumFractionDigits: decimals,
 }).format(Number(value) || 0);
}

export function fmtQty(value, maxDecimals = 8) {
 return new Intl.NumberFormat('en-US', {
 minimumFractionDigits: 0,
 maximumFractionDigits: maxDecimals,
 }).format(Number(value) || 0);
}

export function fmtSignedQty(value) {
 const number = Number(value) || 0;
 const sign = number > 0 ? '+' : number < 0 ? '−' : '';
 return `${sign}${fmtQty(Math.abs(number))}`;
}

export function fmtPct(value, digits = 2) {
 const number = Number(value) || 0;
 return `${number > 0 ? '+' : ''}${number.toFixed(digits)}%`;
}

export function fmtApy(value) {
 return `${(Number(value) || 0).toFixed(2)}%`;
}

export function fmtCompactUsd(value) {
 return compactUsdFormatter.format(Number(value) || 0);
}

export function fmtCompactNumber(value) {
 return compactNumberFormatter.format(Number(value) || 0);
}

export function changeTone(value) {
 const number = Number(value) || 0;
 return number > 0 ? 'positive' : number < 0 ? 'negative' : 'flat';
}

function pad(value) {
 return String(value).padStart(2, '0');
}

export function fmtTime(timestamp, { withSeconds = true, withDate = true } = {}) {
 const date = new Date(Number(timestamp));
 if (Number.isNaN(date.getTime())) return '—';
 const datePart = withDate ? `${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : '';
 const time = `${pad(date.getHours())}:${pad(date.getMinutes())}${withSeconds ? `:${pad(date.getSeconds())}` : ''}`;
 return datePart ? `${datePart} ${time}` : time;
}

export function fmtDate(timestamp) {
 const date = new Date(Number(timestamp));
 if (Number.isNaN(date.getTime())) return '—';
 return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function daysLeft(timestamp) {
 const ms = Number(timestamp) - Date.now();
 if (ms <= 0) return 0;
 return Math.ceil(ms / 86_400_000);
}

export function escapeHtml(value) {
 return String(value ?? '')
 .replaceAll('&', '&amp;')
 .replaceAll('<', '&lt;')
 .replaceAll('>', '&gt;')
 .replaceAll('"', '&quot;')
 .replaceAll("'", '&#39;');
}

export function greetingForNow() {
 const hour = new Date().getHours();
 if (hour < 6) return '夜深了';
 if (hour < 12) return '早上好';
 if (hour < 18) return '下午好';
 return '晚上好';
}

export function sideLabel(side) {
 return side === 'buy' ? '买入' : '卖出';
}

export function orderStatusLabel(status) {
 return { open: '委托中', filled: '已成交', cancelled: '已撤销' }[status] || status;
}

export function kindLabel(kind) {
 return {
 welcome_bonus: '初始奖励',
 trade_buy: '现货买入',
 trade_sell: '现货卖出',
 order_lock: '委托冻结',
 order_refund: '价差返还',
 order_cancel_refund: '解冻返还',
 earn_lock: '锁仓',
 earn_redeem: '锁仓赎回',
 lockup_lock: '锁仓挖矿',
 lockup_redeem: '挖矿赎回',
 admin_adjustment: '后台调整',
 deposit: '充值入账',
  withdrawal_hold: '提现申请冻结',
  withdrawal_refund: '提现冻结退回',
  withdrawal: '链上提现出款',
  swap_sell: '兑换支付',
  swap_buy: '兑换所得',
  contract_transfer_in: '划入合约账户',
  contract_transfer_out: '合约账户划出',
  loan_collateral: '借币保证金',
  loan_borrow: '借币到账',
  loan_repay: '归还借币本息',
  loan_collateral_return: '借币保证金释放',
  bot_allocate: '交易机器人投入',
  bot_release: '交易机器人释放',
  }[kind] || kind;
}
