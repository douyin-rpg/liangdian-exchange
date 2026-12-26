import { api } from '../api.js';
import { coinMark, sparkline } from '../charts.js';
import {
  changeTone, escapeHtml, fmtCompactUsd, fmtPct, fmtPrice,
} from '../format.js';
import { icon } from '../icons.js';
import { setMarkets, state, subscribe } from '../state.js';
import { openModal } from '../ui.js';

const FILTERS = [
  { id: 'all', label: '全部交易对' },
  { id: 'gainers', label: '涨幅榜' },
  { id: 'losers', label: '跌幅榜' },
  { id: 'volume', label: '成交额榜' },
  { id: 'favorites', label: '自选' },
];

const SORTS = [
  { id: 'marketCap', label: '市值' },
  { id: 'volume24', label: '24H 成交额' },
  { id: 'change24hPct', label: '24H 涨跌幅' },
  { id: 'change1hPct', label: '1H 涨跌幅' },
  { id: 'change7dPct', label: '7D 涨跌幅' },
  { id: 'name', label: '名称 A–Z' },
];

const ASSET_ZH_NAMES = {
  BTC: '比特币', ETH: '以太坊', BNB: '币安币', SOL: 'Solana', XRP: '瑞波币',
  DOGE: '狗狗币', ADA: '艾达币', AVAX: 'Avalanche', TRX: '波场', DOT: '波卡',
  LINK: 'Chainlink', BCH: '比特币现金', LTC: '莱特币', GOLD: '黄金代币', EOS: 'EOS',
  HYPE: 'Hyperliquid', ZEC: '大零币', XLM: '恒星币', NEAR: 'NEAR', UNI: 'Uniswap',
  SUI: 'Sui', HBAR: 'Hedera', TAO: 'Bittensor', SHIB: '柴犬币', ENA: 'Ethena',
  AAVE: 'Aave', WLD: '世界币', ALGO: '阿尔戈兰', ICP: '互联网计算机', ONDO: 'Ondo',
  ARB: 'Arbitrum', JUP: 'Jupiter', INJ: 'Injective', ATOM: 'Cosmos', STRK: 'Starknet',
  FIL: '文件币', APT: 'Aptos', TIA: 'Celestia', CRV: 'Curve', FET: 'Fetch.ai',
  LDO: 'Lido', BONK: 'Bonk', OP: 'Optimism',
};

const FAVORITES_KEY = 'lumen-favorite-markets';
const VALUE_TONES = [
  '#f7931a', '#627eea', '#f3ba2f', '#9945ff', '#23a7df', '#cab16a', '#2f6bea', '#e84142', '#ff060a', '#e84142',
  '#e6007a', '#345d9d', '#8dc351', '#f28c28', '#f5c443',
  '#2BB7A0', '#E6A92E', '#0AA4D8', '#3ED6B0', '#F054A2', '#3D95F5', '#18A990', '#F05A3E', '#F00500', '#57B8F0',
  '#B6509E', '#333333', '#0A9FC4', '#F05C35', '#2D59D9', '#28A0F0', '#44B47A', '#00A3E8', '#6F4FD8', '#6956D9',
  '#0891E8', '#4F9CF5', '#8C5DEB', '#E1A937', '#2CB5A8', '#179DE8', '#D99722', '#EF3359',
];

function totalCap(markets) {
  return markets.reduce((sum, market) => sum + Number(market.marketCap || 0), 0);
}

function totalVolume(markets) {
  return markets.reduce((sum, market) => sum + Number(market.volume24 || 0), 0);
}

function breadth(markets) {
  return {
    up: markets.filter((market) => market.change24hPct > 0).length,
    down: markets.filter((market) => market.change24hPct < 0).length,
  };
}

function readFavorites() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function writeFavorites(favorites) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([...favorites]));
  } catch {
    // Favourites are a convenience; a private window can keep them in memory.
  }
}

function detailMarkup(market, tone) {
  const change = Number(market.change24hPct || 0);
  const positive = changeTone(change);
  const weekValues = Array.isArray(market.sparkline7d) && market.sparkline7d.length > 2 ? market.sparkline7d : market.sparkline;
  const num = (value) => (Number(value) > 0 ? fmtCompactUsd(Number(value)) : '—');
  const dayRange = Number(market.low24) > 0 && Number(market.high24) > 0
    ? `$${fmtPrice(market.low24)} – $${fmtPrice(market.high24)}`
    : '—';
  return `<div class="gate-market-info" data-market-detail-panel>
    <div class="gate-market-detail-head">
      ${coinMark(market.baseAsset, tone, 'lg')}
      <div><strong>${escapeHtml(market.name || market.baseAsset)}</strong><span>${escapeHtml(market.symbol)} · ${escapeHtml(ASSET_ZH_NAMES[market.baseAsset] || market.baseAsset)}</span></div>
      <div class="gate-market-detail-quote"><strong>$${fmtPrice(market.price)}</strong><span class="cs-change ${positive}">${fmtPct(change)}</span></div>
    </div>
    <div class="gate-market-detail-grid">
      <div><span>24H 最高</span><strong>${Number(market.high24) > 0 ? `$${fmtPrice(market.high24)}` : '—'}</strong></div>
      <div><span>24H 最低</span><strong>${Number(market.low24) > 0 ? `$${fmtPrice(market.low24)}` : '—'}</strong></div>
      <div><span>24H 成交额</span><strong>${num(market.volume24)}</strong></div>
      <div><span>市值</span><strong>${num(market.marketCap)}</strong></div>
      <div><span>流通量</span><strong>${num(market.circulatingSupply)}</strong></div>
      <div><span>24H 价格区间</span><strong>${dayRange}</strong></div>
    </div>
    <div class="gate-market-detail-spark">${sparkline(weekValues || [], { width: 540, height: 90, color: change >= 0 ? '#e6465d' : '#0a9b74' })}</div>
    <div class="gate-market-detail-foot"><span>数据来源：Gate.io 实时市场接口 · 仅供参考</span><a class="gate-market-trade" href="#/trade?symbol=${encodeURIComponent(market.symbol)}">前往交易 ${icon('arrowUpRight', 13)}</a></div>
  </div>`;
}

export async function render(root, ctx) {
  if (!state.markets.length) {
    const markets = await api('/markets');
    if (!ctx.isActive()) return;
    setMarkets(markets);
  }

  const allowedFilters = new Set(FILTERS.map((item) => item.id));
  let filter = allowedFilters.has(ctx.query?.filter) ? ctx.query.filter : 'all';
  let sort = 'marketCap';
  let query = '';
  const favorites = readFavorites();
  const refreshSeconds = Math.max(1, Math.round((state.dataStatus?.refreshMs || 30000) / 1000));
  const cap = totalCap(state.markets);
  const volume = totalVolume(state.markets);
  const initialBreadth = breadth(state.markets);

  root.innerHTML = `<div class="page-stack markets-page gate-markets-page">
    <header class="gate-markets-head">
      <div class="gate-markets-title">
        <span class="gate-markets-kicker">SPOT MARKETS</span>
        <h1>币对行情</h1>
        <p>实时查看全部交易对的价格、涨跌幅、成交额与市值，点击「详情」了解币种概况，或直接进入交易。</p>
      </div>
      <div class="gate-markets-status">
        <span class="gate-market-live"><i></i> 实时行情</span>
        <span>${icon('refresh', 13)} 每 ${refreshSeconds} 秒同步</span>
      </div>
    </header>

    <div class="gate-markets-overview" aria-label="市场概览">
      <span><small>总市值</small><strong>${fmtCompactUsd(cap)}</strong></span>
      <span><small>24H 成交额</small><strong>${fmtCompactUsd(volume)}</strong></span>
      <span><small>市场广度</small><strong>${initialBreadth.up} 涨 <em>/</em> ${initialBreadth.down} 跌</strong></span>
      <span class="gate-markets-overview-note">${icon('shield', 14)} 公开市场行情 · 理性决策</span>
    </div>

    <section class="gate-market-panel">
      <div class="gate-market-toolbar">
        <nav class="gate-market-tabs" aria-label="行情分类">
          ${FILTERS.map((item) => `<button type="button" class="gate-market-tab ${item.id === filter ? 'is-active' : ''}" data-market-filter="${item.id}" role="tab" aria-selected="${item.id === filter}">${item.label}${item.id === 'favorites' ? ` <span data-favorite-count>${favorites.size}</span>` : ''}</button>`).join('')}
        </nav>
        <div class="gate-market-tools">
          <div class="search-box gate-market-search">${icon('search', 16)}<input id="market-search" type="search" placeholder="搜索币种 / 交易对" aria-label="搜索市场" autocomplete="off"></div>
          <label class="gate-market-sort"><span>排序</span>
            <select id="market-sort" aria-label="排序方式">${SORTS.map((item) => `<option value="${item.id}">${item.label}</option>`).join('')}</select>
          </label>
        </div>
      </div>
      <div class="gate-market-count-row">
        <span data-market-count>${state.markets.length} 个交易对</span>
        <span>${icon('info', 12)} 价格与成交额来自 Gate.io 公共市场接口</span>
      </div>
      <div class="gate-market-table-wrap">
        <table class="cs-market-table gate-market-table">
          <thead><tr>
            <th class="col-favorite"><span class="sr-only">收藏</span></th>
            <th class="col-name">名称</th>
            <th class="align-right col-price">最新价</th>
            <th class="align-right col-change-24h">24H 涨跌幅</th>
            <th class="align-right col-volume">24H 成交额</th>
            <th class="align-right col-marketcap">市值</th>
            <th class="align-right col-action">操作</th>
          </tr></thead>
          <tbody id="market-rows"></tbody>
        </table>
      </div>
    </section>
    <div class="gate-market-footnote">${icon('info', 14)} 行情数据为公开市场信息，不构成投资建议。数字资产价格波动较大，请谨慎决策。</div>
  </div>`;

  const tbody = root.querySelector('#market-rows');
  const search = root.querySelector('#market-search');
  const sortSelect = root.querySelector('#market-sort');
  const countEl = root.querySelector('[data-market-count]');
  const tabs = [...root.querySelectorAll('[data-market-filter]')];
  const sorters = {
    marketCap: (a, b) => Number(b.marketCap || 0) - Number(a.marketCap || 0),
    volume24: (a, b) => Number(b.volume24 || 0) - Number(a.volume24 || 0),
    change24hPct: (a, b) => Number(b.change24hPct || 0) - Number(a.change24hPct || 0),
    change1hPct: (a, b) => Number(b.change1hPct || 0) - Number(a.change1hPct || 0),
    change7dPct: (a, b) => Number(b.change7dPct || 0) - Number(a.change7dPct || 0),
    name: (a, b) => String(a.name || a.baseAsset).localeCompare(String(b.name || b.baseAsset), 'en'),
  };

  function filtered() {
    const q = query.trim().toLowerCase();
    let rows = [...state.markets];
    if (filter === 'gainers') rows = rows.filter((market) => market.change24hPct > 0);
    else if (filter === 'losers') rows = rows.filter((market) => market.change24hPct < 0);
    else if (filter === 'favorites') rows = rows.filter((market) => favorites.has(market.symbol));
    const sorter = sorters[sort] || sorters.marketCap;
    if (filter === 'gainers') rows.sort((a, b) => Number(b.change24hPct || 0) - Number(a.change24hPct || 0));
    else if (filter === 'losers') rows.sort((a, b) => Number(a.change24hPct || 0) - Number(b.change24hPct || 0));
    else if (filter === 'volume' && sort === 'marketCap') rows.sort(sorters.volume24);
    else rows.sort(sorter);
    if (!q) return rows;
    return rows.filter((market) => (
      market.symbol.toLowerCase().includes(q)
      || market.name.toLowerCase().includes(q)
      || market.baseAsset.toLowerCase().includes(q)
    ));
  }

  function rowMarkup(market, index) {
    const favorite = favorites.has(market.symbol);
    const tone = market.tone || VALUE_TONES[index % VALUE_TONES.length];
    const zhName = ASSET_ZH_NAMES[market.baseAsset] || market.name || market.baseAsset;
    const change = Number(market.change24hPct || 0);
    const tradeUrl = `#/trade?symbol=${encodeURIComponent(market.symbol)}`;
    return `<tr data-market-row="${escapeHtml(market.symbol)}">
      <td class="col-favorite"><button type="button" class="cs-favorite gate-market-star ${favorite ? 'is-favorite' : ''}" data-favorite-market="${escapeHtml(market.symbol)}" aria-pressed="${favorite}" aria-label="${favorite ? '取消收藏' : '收藏'} ${escapeHtml(market.baseAsset)}">${icon('star', 17)}</button></td>
      <td class="col-name">
        <span class="market-rank sr-only">${index + 1}</span>
        <a class="gate-market-asset" href="${tradeUrl}">
          ${coinMark(market.baseAsset, tone, 'md')}
          <span class="gate-market-name"><strong>${escapeHtml(market.baseAsset)}<em>/USDT</em></strong><small>${escapeHtml(zhName)}</small></span>
        </a>
      </td>
      <td class="align-right col-price"><strong data-market-price>$${fmtPrice(market.price)}</strong><small data-market-usd>≈ $${fmtPrice(market.price)}</small></td>
      <td class="align-right col-change-24h"><span class="cs-change gate-market-change ${changeTone(change)}" data-market-change>${fmtPct(change)}</span></td>
      <td class="align-right col-volume"><span data-market-volume>${fmtCompactUsd(Number(market.volume24) || 0)}</span></td>
      <td class="align-right col-marketcap"><span data-market-marketcap>${Number(market.marketCap) > 0 ? fmtCompactUsd(Number(market.marketCap)) : '—'}</span></td>
      <td class="align-right col-action">
        <button type="button" class="gate-market-detail" data-market-detail="${escapeHtml(market.symbol)}">详情</button>
        <a class="gate-market-trade" href="${tradeUrl}">交易</a>
      </td>
    </tr>`;
  }

  function paintRows() {
    const rows = filtered();
    if (countEl) countEl.textContent = `${rows.length} 个交易对`;
    const favoriteCount = root.querySelector('[data-favorite-count]');
    if (favoriteCount) favoriteCount.textContent = String(favorites.size);
    if (!rows.length) {
      const copy = filter === 'favorites'
        ? ['还没有自选交易对', '点击交易对左侧的星标，添加你关注的币种。']
        : filter === 'gainers'
          ? ['当前没有上涨的交易对', '切换回全部交易对，查看其他币种行情。']
          : filter === 'losers'
            ? ['当前没有下跌的交易对', '切换回全部交易对，查看其他币种行情。']
            : ['没有找到匹配的交易对', '换一个关键词试试，例如 BTC、SOL 或 Ethereum。'];
      tbody.innerHTML = `<tr><td colspan="7"><div class="table-empty cs-empty gate-market-empty">${icon('search', 25)}<strong>${copy[0]}</strong><span>${copy[1]}</span></div></td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(rowMarkup).join('');
  }

  function paintTabs() {
    for (const tab of tabs) {
      const active = tab.dataset.marketFilter === filter;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
  }

  function paintLiveRows() {
    for (const market of state.markets) {
      const row = tbody.querySelector(`[data-market-row="${market.symbol}"]`);
      if (!row) continue;
      const price = row.querySelector('[data-market-price]');
      const usd = row.querySelector('[data-market-usd]');
      const change = row.querySelector('[data-market-change]');
      const volume = row.querySelector('[data-market-volume]');
      const marketcap = row.querySelector('[data-market-marketcap]');
      if (price) price.textContent = `$${fmtPrice(market.price)}`;
      if (usd) usd.textContent = `≈ $${fmtPrice(market.price)}`;
      if (change) {
        change.textContent = fmtPct(market.change24hPct);
        change.className = `cs-change gate-market-change ${changeTone(market.change24hPct)}`;
      }
      if (volume) volume.textContent = fmtCompactUsd(Number(market.volume24) || 0);
      if (marketcap) marketcap.textContent = Number(market.marketCap) > 0 ? fmtCompactUsd(Number(market.marketCap)) : '—';
    }
  }

  search.addEventListener('input', () => {
    query = search.value;
    paintRows();
  });
  sortSelect.addEventListener('change', () => {
    sort = sortSelect.value || 'marketCap';
    paintRows();
  });
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      filter = tab.dataset.marketFilter || 'all';
      sortSelect.value = (filter === 'gainers' || filter === 'losers') ? 'change24hPct' : 'marketCap';
      sort = sortSelect.value;
      paintTabs();
      paintRows();
    });
  }
  tbody.addEventListener('click', (event) => {
    const favoriteButton = event.target.closest('[data-favorite-market]');
    if (favoriteButton) {
      const symbol = favoriteButton.dataset.favoriteMarket;
      if (favorites.has(symbol)) favorites.delete(symbol);
      else favorites.add(symbol);
      writeFavorites(favorites);
      paintRows();
      return;
    }
    const detailButton = event.target.closest('[data-market-detail]');
    if (detailButton) {
      const market = state.markets.find((item) => item.symbol === detailButton.dataset.marketDetail);
      if (!market) return;
      const tone = market.tone || VALUE_TONES[Math.max(0, state.markets.indexOf(market)) % VALUE_TONES.length];
      openModal({
        title: `${market.baseAsset} 市场详情`,
        eyebrow: 'MARKET DETAIL',
        size: 'md',
        content: detailMarkup(market, tone),
      });
    }
  });

  paintRows();
  const unsubscribe = subscribe((event) => {
    if (event.type === 'prices') paintLiveRows();
    else if (event.type === 'markets') {
      paintRows();
    }
  });
  ctx.cleanup(unsubscribe);
}
