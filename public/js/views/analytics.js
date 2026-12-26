import { api } from '../api.js';
import { icon } from '../icons.js';
import { areaChart, bindAreaChart } from '../charts.js';
import { escapeHtml, fmtDate, fmtTime, fmtUsdt } from '../format.js';
import { toast } from '../ui.js';

const RANGES = [
  { key: '1d', label: '1 天' },
  { key: '7d', label: '7 天' },
  { key: '30d', label: '30 天' },
  { key: '90d', label: '90 天' },
  { key: '180d', label: '180 天' },
  { key: '360d', label: '360 天' },
  { key: 'custom', label: '自定义' },
];

function signedUsdt(value, digits = 2) {
  const number = Number(value) || 0;
  const sign = number > 0 ? '+' : number < 0 ? '−' : '';
  return `${sign}${fmtUsdt(Math.abs(number), digits)}`;
}

function signedPct(value, digits = 2) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const number = Number(value);
  return `${number > 0 ? '+' : number < 0 ? '−' : ''}${Math.abs(number).toFixed(digits)}%`;
}

function tone(value) {
  const number = Number(value) || 0;
  return number > 0 ? 'is-positive' : number < 0 ? 'is-negative' : 'is-flat';
}

function dayInputValue(timestamp) {
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function rangeCaption(report) {
  if (report.range.key === 'custom') {
    return `${fmtDate(report.range.startAt)} 至 ${fmtDate(report.range.endAt)}`;
  }
  return `近 ${report.range.days} 天`;
}

function reportQuery(rangeKey, start = '', end = '') {
  const search = new URLSearchParams();
  search.set('range', rangeKey);
  if (rangeKey === 'custom') {
    search.set('start', start);
    search.set('end', end);
  }
  return `/analytics/report?${search.toString()}`;
}

function overviewMarkup(overview) {
  const returnValue = overview.totalReturnPct == null
    ? '<span class="an-kpi-missing">—</span>'
    : `<span class="an-kpi-number ${tone(overview.totalReturnPct)}">${signedPct(overview.totalReturnPct)}</span>`;
  const returnHint = overview.totalReturnPct == null
    ? '净投入为 0，暂不计算收益率'
    : `净投入 ${fmtUsdt(overview.totalNetContributions)} USDT`;
  const todayRate = overview.todayReturnPct == null
    ? ''
    : `<span class="${tone(overview.todayReturnPct)}">${signedPct(overview.todayReturnPct)}</span>`;
  return `
    <article class="an-kpi an-kpi-primary">
      <div class="an-kpi-head"><span class="an-kpi-icon">${icon('portfolio', 19)}</span><span>总资产估值</span></div>
      <strong class="an-kpi-big">${fmtUsdt(overview.totalAssets)} <small>USDT</small></strong>
      <p>现货 · 合约权益 · 在途收益 · 扣除负债</p>
    </article>
    <article class="an-kpi">
      <div class="an-kpi-head"><span class="an-kpi-icon">${icon('trendUp', 19)}</span><span>累计收益率</span></div>
      <strong class="an-kpi-big">${returnValue}</strong>
      <p>${returnHint}</p>
    </article>
    <article class="an-kpi">
      <div class="an-kpi-head"><span class="an-kpi-icon">${icon('activity', 19)}</span><span>累计盈亏</span></div>
      <strong class="an-kpi-big ${tone(overview.totalPnl)}">${signedUsdt(overview.totalPnl)} <small>USDT</small></strong>
      <p>总资产 − 累计净投入</p>
    </article>
    <article class="an-kpi">
      <div class="an-kpi-head"><span class="an-kpi-icon">${icon('clock', 19)}</span><span>今日盈亏</span></div>
      <strong class="an-kpi-big ${tone(overview.todayPnl)}">${signedUsdt(overview.todayPnl)} <small>USDT</small></strong>
      <p>${todayRate ? `今日 ${todayRate} · ` : ''}${overview.todayBaselineAt ? `基准 ${fmtTime(overview.todayBaselineAt, { withSeconds: false })}` : '建立首个资产快照后开始统计'}</p>
    </article>`;
}

function componentBars(components) {
  const total = Math.max(
    Number(components.spot) + Number(components.contract) + Number(components.receivables),
    Number(components.liabilities),
    0.01,
  );
  const rows = [
    { key: 'spot', label: '现货钱包', value: components.spot, tone: '#2f6bff' },
    { key: 'contract', label: '合约权益', value: components.contract, tone: '#0a9e73' },
    { key: 'receivables', label: '待结收益', value: components.receivables, tone: '#b77a16' },
    { key: 'liabilities', label: '负债', value: -Math.abs(Number(components.liabilities) || 0), tone: '#e24a5c' },
  ];
  return rows.map((row) => {
    const width = Math.max(0, Math.min(100, (Math.abs(Number(row.value) || 0) / total) * 100));
    return `<div class="an-composition-row" data-an-component="${row.key}">
      <div class="an-composition-label"><span><i style="background:${row.tone}"></i>${row.label}</span><strong class="${row.value < 0 ? 'is-negative' : ''}">${row.value < 0 ? '−' : ''}${fmtUsdt(Math.abs(row.value))}</strong></div>
      <div class="an-composition-track"><span style="width:${width}%;background:${row.tone}"></span></div>
    </div>`;
  }).join('');
}

function reportMarkup(report) {
  const summary = report.summary;
  const series = report.series || [];
  const values = series.map((point) => Number(point.value) || 0);
  const timestamps = series.map((point) => Number(point.ts));
  const toneClass = tone(summary.change);
  const caption = rangeCaption(report);
  const changePct = summary.changePct == null
    ? '<span class="an-flat">—</span>'
    : `<span class="${tone(summary.changePct)}">${signedPct(summary.changePct)}</span>`;
  const pnlPct = summary.returnPct == null
    ? '<span class="an-flat">—</span>'
    : `<span class="${tone(summary.returnPct)}">${signedPct(summary.returnPct)}</span>`;
  const chart = series.length >= 2
    ? areaChart(values, {
        width: 840, height: 270, color: '#2f6bff', gradientId: 'analytics-asset-area',
        label: `${caption}资产估值走势`,
      })
    : '<div class="chart-empty">暂无足够的历史快照</div>';
  const trading = report.trading;
  const spot = trading.spot;
  const contract = trading.contract;
  const income = report.income;
  const incomeRows = [
    { key: 'referral', label: '邀请返利', value: income.referral, icon: 'users' },
    { key: 'lockup', label: '锁仓收益', value: income.lockup, icon: 'lock' },
    { key: 'earn', label: '理财收益', value: income.earn, icon: 'earn' },
  ];

  return `
    <section class="an-hero panel">
      <div class="an-hero-lead">
        <div class="an-hero-meta"><span class="eyebrow">RETURN SNAPSHOT</span><span class="an-range-chip">${escapeHtml(caption)}</span></div>
        <span class="an-hero-label">区间资产变化</span>
        <div class="an-hero-value ${toneClass}"><strong data-an-change>${signedUsdt(summary.change)}</strong><span>USDT</span></div>
        <div class="an-hero-sub">${changePct} 较期初资产 <span class="an-dot">·</span> ${fmtDate(report.range.startAt)} — ${fmtDate(report.range.endAt)}</div>
      </div>
      <div class="an-facts" aria-label="区间报告摘要">
        <div><span>区间收益 <em title="已扣除外部转入与转出">?</em></span><strong class="${tone(summary.pnl)}">${signedUsdt(summary.pnl)}</strong><small>不含净转入 / 转出</small></div>
        <div><span>区间收益率</span><strong class="${tone(summary.returnPct)}">${signedPct(summary.returnPct)}</strong><small>期初资产为计算基数</small></div>
        <div><span>净转入 / 转出</span><strong>${signedUsdt(summary.netFlow)}</strong><small>充值、提现、人工调账</small></div>
        <div><span>期初 / 期末资产</span><strong class="an-pair">${fmtUsdt(summary.startValue)} <i>→</i> ${fmtUsdt(summary.endValue)}</strong><small>${summary.hasBaseline ? `自 ${fmtTime(summary.baselineAt, { withSeconds: false })} 基准起` : '建立首个快照后开始统计'}</small></div>
        <div><span>区间最高</span><strong>${fmtUsdt(summary.high)} <small>USDT</small></strong></div>
        <div><span>区间最低</span><strong>${fmtUsdt(summary.low)} <small>USDT</small></strong></div>
      </div>
    </section>

    <div class="an-content-grid">
      <section class="an-chart-card panel">
        <div class="an-card-head">
          <div><span class="eyebrow">NET WORTH CURVE</span><h2>资产走势</h2></div>
          <span class="an-chart-badge"><i></i> 账户总资产 · USDT</span>
        </div>
        <div class="an-chart-plot" data-an-chart>${chart}</div>
        <div class="an-chart-foot">
          <span>${icon('info', 13)} 图表按账户快照绘制，悬停或点击查看数值</span>
          <span>更新于 ${fmtTime(report.generatedAt)}</span>
        </div>
      </section>

      <aside class="an-side panel">
        <div class="an-card-head"><div><span class="eyebrow">COMPOSITION</span><h2>资产构成</h2></div><span class="an-small-link">当前</span></div>
        <div class="an-composition">${componentBars(report.components)}</div>
        <p class="an-side-note">${icon('shield', 14)} 以公开行情折算；负债为进行中借币本息，待结收益包含活动中的锁仓与理财应计收益。</p>
      </aside>
    </div>

    <div class="an-detail-grid">
      <section class="an-detail-card panel">
        <div class="an-card-head">
          <div><span class="eyebrow">TRADING P&amp;L</span><h2>交易分析</h2></div>
          <strong class="an-count">${trading.count} <small>笔已实现</small></strong>
        </div>
        <div class="an-detail-total"><span>区间交易盈亏</span><strong class="${tone(trading.pnl)}">${signedUsdt(trading.pnl)} <small>USDT</small></strong></div>
        <div class="an-breakdown-list">
          <div class="an-breakdown-row">
            <span class="an-breakdown-icon">${icon('trade', 18)}</span>
            <span class="an-breakdown-name"><strong>现货交易</strong><small>${spot.count} 笔 · 手续费 ${fmtUsdt(spot.fees, 4)} USDT</small></span>
            <strong class="${tone(spot.pnl)}">${signedUsdt(spot.pnl)} <small>USDT</small></strong>
          </div>
          <div class="an-breakdown-row">
            <span class="an-breakdown-icon">${icon('contracts', 18)}</span>
            <span class="an-breakdown-name"><strong>合约交易</strong><small>${contract.count} 笔 · 已平仓已实现盈亏</small></span>
            <strong class="${tone(contract.pnl)}">${signedUsdt(contract.pnl)} <small>USDT</small></strong>
          </div>
        </div>
        <p class="an-footnote">${icon('info', 13)} 现货按移动加权成本计算已实现盈亏；合约以平仓时结算的 realized PnL 计入。</p>
      </section>

      <section class="an-detail-card panel">
        <div class="an-card-head">
          <div><span class="eyebrow">INCOME SOURCES</span><h2>收益来源</h2></div>
          <strong class="an-count">${fmtUsdt(income.referral + income.lockup + income.earn)} <small>USDT</small></strong>
        </div>
        <div class="an-income-list">
          ${incomeRows.map((row) => `<div class="an-income-row"><span class="an-breakdown-icon">${icon(row.icon, 18)}</span><span><strong>${row.label}</strong><small>区间已结算</small></span><strong class="${tone(row.value)}">${signedUsdt(row.value)} <small>USDT</small></strong></div>`).join('')}
        </div>
        <p class="an-footnote">${icon('info', 13)} 返利按实际入账计；锁仓按已赎回收益减违约金，理财按已赎回利息计。</p>
      </section>
    </div>

    <section class="an-method panel">
      <span class="an-method-icon">${icon('supportShield', 21)}</span>
      <div><strong>报告口径</strong><p>区间收益 = 期末资产 − 期初资产 − 净转入转出。充值与提现不当作盈利；快照最多每分钟记录一次。已实现交易盈亏与当前持仓的浮动盈亏分开统计。</p></div>
    </section>`;
}

function paintOverview(root, overview) {
  const host = root.querySelector('[data-an-overview]');
  if (host) host.innerHTML = overviewMarkup(overview);
}

export async function render(root, ctx) {
  const query = ctx.query || {};
  let activeRange = RANGES.some((item) => item.key === query.range) ? query.range : '7d';
  let customStart = String(query.start || '');
  let customEnd = String(query.end || '');
  let report = null;
  let overview = null;
  let chartCleanup = null;
  let isLoading = false;

  const disposeChart = () => {
    if (typeof chartCleanup === 'function') chartCleanup();
    chartCleanup = null;
  };
  ctx.cleanup(disposeChart);

  function stopChart() {
    disposeChart();
  }

  async function fetchReport(key = activeRange, { quiet = false } = {}) {
    if (isLoading) return;
    isLoading = true;
    const host = root.querySelector('[data-an-report]');
    if (host) host.classList.add('is-loading');
    try {
      const path = key === 'custom'
        ? reportQuery('custom', customStart, customEnd)
        : reportQuery(key);
      const next = await api(path);
      if (!ctx.isActive()) return;
      report = next;
      activeRange = next.range.key;
      stopChart();
      if (host) host.innerHTML = reportMarkup(report);
      const selected = report.range.key;
      root.querySelectorAll('[data-an-range]').forEach((button) => {
        const isActive = button.dataset.anRange === selected;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
      });
      const customForm = root.querySelector('[data-an-custom-form]');
      if (customForm) customForm.hidden = selected !== 'custom';
      const customLabel = root.querySelector('.an-custom-dates');
      if (customLabel && selected === 'custom') {
        customLabel.textContent = `${fmtDate(report.range.startAt)} — ${fmtDate(report.range.endAt)}`;
      }
      bindReportChart();
      if (!quiet) {
        const url = new URL(window.location.href);
        const hash = new URL(`#/analytics${selected === 'custom'
          ? `?range=custom&start=${encodeURIComponent(customStart)}&end=${encodeURIComponent(customEnd)}`
          : `?range=${selected}`}`, window.location.origin);
        url.hash = hash.hash;
        window.history.replaceState(null, '', url.toString());
      }
    } catch (error) {
      if (!ctx.isActive()) return;
      if (host) host.innerHTML = `<div class="an-error panel">${icon('info', 22)}<strong>暂时无法生成报告</strong><span>${escapeHtml(error.message)}</span><button type="button" class="btn btn-ghost" data-an-retry>重新加载</button></div>`;
      toast(error.message, 'error');
      bindRetry();
    } finally {
      isLoading = false;
      if (host) host.classList.remove('is-loading');
    }
  }

  function bindReportChart() {
    const host = root.querySelector('[data-an-chart]');
    if (!host || !report?.series || report.series.length < 2) return;
    chartCleanup = bindAreaChart(host, report.series.map((point) => Number(point.value) || 0), {
      timestamps: report.series.map((point) => Number(point.ts)),
      periodMs: report.range.endAt - report.range.startAt,
      label: `${rangeCaption(report)}资产估值走势`,
      color: '#2f6bff',
    });
  }

  function bindRetry() {
    const retry = root.querySelector('[data-an-retry]');
    retry?.addEventListener('click', () => fetchReport(activeRange));
  }

  try {
    [overview, report] = await Promise.all([
      api('/analytics/overview'),
      api(reportQuery(activeRange, customStart, customEnd)),
    ]);
  } catch (error) {
    if (!ctx.isActive()) return;
    root.innerHTML = `<div class="an-error panel">${icon('info', 22)}<strong>暂时无法生成资产报告</strong><span>${escapeHtml(error.message)}</span><a class="btn btn-ghost" href="#/portfolio">返回资产</a></div>`;
    return;
  }
  if (!ctx.isActive()) return;
  activeRange = report.range.key;
  const initialStart = customStart || (activeRange === 'custom' ? dayInputValue(report.range.startAt) : '');
  const initialEnd = customEnd || (activeRange === 'custom' ? dayInputValue(report.range.endAt) : '');
  if (activeRange === 'custom') {
    customStart = initialStart;
    customEnd = initialEnd;
  }

  root.innerHTML = `<div class="page-stack analytics-page">
    <section class="page-heading-row an-heading">
      <div>
        <span class="eyebrow">ASSET ANALYTICS · 资产报告</span>
        <h1>资产分析报告</h1>
        <p>个人收益率、今日盈亏与资产变化，一页读懂每一段资金旅程。</p>
      </div>
      <div class="an-heading-actions">
        <a class="btn btn-ghost" href="#/portfolio">${icon('arrowLeft', 16)} 返回资产</a>
        <button type="button" class="btn btn-lime" data-an-refresh>${icon('refresh', 16)} 刷新报告</button>
      </div>
    </section>

    <section class="an-overview-grid" data-an-overview aria-label="个人收益率统计">${overviewMarkup(overview)}</section>

    <section class="an-range-panel panel">
      <div class="an-range-copy"><span class="eyebrow">REPORT PERIOD</span><h2>选择统计区间</h2></div>
      <div class="an-range-tabs" role="group" aria-label="报告统计区间">
        ${RANGES.map((item) => `<button type="button" class="an-range-btn ${item.key === activeRange ? 'is-active' : ''}" data-an-range="${item.key}" aria-pressed="${item.key === activeRange}">${escapeHtml(item.label)}</button>`).join('')}
      </div>
      <span class="an-custom-dates">${activeRange === 'custom' ? `${fmtDate(report.range.startAt)} — ${fmtDate(report.range.endAt)}` : ''}</span>
    </section>
    <form class="an-custom-form panel" data-an-custom-form ${activeRange === 'custom' ? '' : 'hidden'}>
      <div class="an-custom-copy"><strong>自定义报告日期</strong><span>最长支持 366 天</span></div>
      <label><span>开始日期</span><input type="date" name="start" value="${escapeHtml(initialStart)}" required></label>
      <label><span>结束日期</span><input type="date" name="end" value="${escapeHtml(initialEnd)}"></label>
      <button type="submit" class="btn btn-lime">${icon('activity', 15)} 生成报告</button>
    </form>

    <div data-an-report class="an-report-body">${reportMarkup(report)}</div>
  </div>`;
  bindReportChart();

  root.querySelectorAll('[data-an-range]').forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.anRange;
      const form = root.querySelector('[data-an-custom-form]');
      if (next === 'custom') {
        activeRange = 'custom';
        root.querySelectorAll('[data-an-range]').forEach((item) => {
          const on = item.dataset.anRange === 'custom';
          item.classList.toggle('is-active', on);
          item.setAttribute('aria-pressed', String(on));
        });
        form.hidden = false;
        if (!form.elements.start.value) form.elements.start.value = dayInputValue(Date.now() - 6 * 86_400_000);
        if (!form.elements.end.value) form.elements.end.value = dayInputValue(Date.now());
        form.elements.start.focus();
        return;
      }
      form.hidden = true;
      activeRange = next;
      fetchReport(next);
    });
  });

  root.querySelector('[data-an-custom-form]').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const start = form.elements.start.value;
    const end = form.elements.end.value;
    if (!start) { toast('请选择开始日期', 'error'); return; }
    customStart = start;
    customEnd = end;
    activeRange = 'custom';
    fetchReport('custom');
  });

  root.querySelector('[data-an-refresh]').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    try {
      const [nextOverview, nextReport] = await Promise.all([
        api('/analytics/overview'),
        api(reportQuery(activeRange, customStart, customEnd)),
      ]);
      if (!ctx.isActive()) return;
      overview = nextOverview;
      report = nextReport;
      activeRange = report.range.key;
      paintOverview(root, overview);
      stopChart();
      root.querySelector('[data-an-report]').innerHTML = reportMarkup(report);
      bindReportChart();
      toast('资产报告已刷新', 'success');
    } catch (error) {
      if (ctx.isActive()) toast(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  });

  bindRetry();
}
