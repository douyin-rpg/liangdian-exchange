import { api } from '../api.js';
import { icon } from '../icons.js';
import { fmtTime, escapeHtml } from '../format.js';

const CATEGORY_FALLBACK = [
  { key: 'latest', label: '最新公告' },
  { key: 'product', label: '产品更新' },
  { key: 'rules', label: '规则说明' },
  { key: 'risk', label: '风险提示' },
  { key: 'maintenance', label: '维护通知' },
];

function categoryMeta(key) {
  return CATEGORY_FALLBACK.find((item) => item.key === key) || CATEGORY_FALLBACK[0];
}

function bodyMarkup(body) {
  return String(body || '').split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph.trim())}</p>`).join('');
}

function listMarkup(data) {
  const counts = data.counts || {};
  const tabs = CATEGORY_FALLBACK.map((cat) => {
    const active = (data.category || 'all') === cat.key;
    return `<button class="ann-cat ${active ? 'is-active' : ''}" type="button" data-ann-cat="${cat.key}">${escapeHtml(cat.label)}${cat.key !== 'latest' ? `<em>${counts[cat.key] || 0}</em>` : ''}</button>`;
  }).join('');
  const items = data.items || [];
  const rows = items.length ? items.map((item, index) => {
    const cat = categoryMeta(item.category);
    return `
      <article class="ann-list-item ${item.pinned ? 'is-pinned' : ''}" data-ann-open="${item.id}">
        <div class="ann-item-index">${String((data.page - 1) * data.pageSize + index + 1).padStart(2, '0')}</div>
        <div class="ann-item-main">
          <div class="ann-item-meta">
            <span class="ann-tag ann-tag-${escapeHtml(item.category)}">${escapeHtml(cat.label)}</span>
            ${item.pinned ? `<span class="ann-pin">${icon('star', 12)}置顶</span>` : ''}
            <time>${fmtTime(item.publishedAt, { withSeconds: false, withDate: true })}</time>
          </div>
          <h3>${escapeHtml(item.title)}</h3>
          <p>${escapeHtml(item.summary || '查看公告详情与最新规则说明。')}</p>
        </div>
        <button class="ann-open" type="button" aria-label="查看 ${escapeHtml(item.title)}">${icon('arrowRight', 18)}</button>
      </article>`;
  }).join('') : `<div class="ann-empty"><div class="ann-empty-icon">${icon('ledger', 28)}</div><h3>没有找到相关公告</h3><p>请更换关键词或分类后重试。</p></div>`;
  const pageButtons = data.totalPages > 1 ? Array.from({ length: data.totalPages }, (_, i) => i + 1).map((n) => `<button class="ann-page-btn ${n === data.page ? 'is-active' : ''}" type="button" data-ann-page="${n}">${n}</button>`).join('') : '';
  return `
    <section class="ann-page" data-ann-page-wrap>
      <div class="ann-hero">
        <div class="ann-hero-glow"></div>
        <div class="ann-hero-top"><span class="ann-kicker">${icon('ledger', 13)} LUMEN ANNOUNCEMENTS</span><span class="ann-hero-count">${data.total} STORIES · UPDATED REGULARLY</span></div>
        <h1>平台公告 <span>&</span> 规则中心</h1>
        <p>产品更新、交易规则、充提说明与风险提示，一处查阅。<br>订阅市场之前，先读懂每一次变化。</p>
        <div class="ann-hero-tags"><span>${icon('shield', 13)}风险提示</span><span>${icon('markets', 13)}官方公告</span><span>${icon('bolt', 13)}产品动态</span></div>
      </div>
      <div class="ann-controls">
        <div class="ann-cats" role="tablist" aria-label="公告分类">${tabs}</div>
        <form class="ann-search" data-ann-search-form>
          <span>${icon('search', 16)}</span>
          <input name="search" type="search" maxlength="80" value="${escapeHtml(data.search || '')}" placeholder="搜索公告标题或内容…" aria-label="搜索公告">
          <button type="submit">搜索</button>
        </form>
      </div>
      <div class="ann-result-line"><span>${icon('portfolio', 14)} 全部公告</span><em>${data.total} 篇</em></div>
      <div class="ann-list">${rows}</div>
      ${pageButtons ? `<nav class="ann-pagination" aria-label="公告分页">${pageButtons}</nav>` : ''}
      <div class="ann-bottom-note">${icon('supportShield', 16)}<span>所有公告均为 Lumen Exchange 官方发布。数字资产行情波动较大，请以平台实际规则为准并注意风险。</span></div>
    </section>`;
}

function detailMarkup(item, related) {
  const cat = categoryMeta(item.category);
  const rel = (related || []).map((row) => `
    <button class="ann-related-item" type="button" data-ann-open="${row.id}">
      <span class="ann-tag ann-tag-${escapeHtml(row.category)}">${escapeHtml(categoryMeta(row.category).label)}</span>
      <strong>${escapeHtml(row.title)}</strong>
      <small>${fmtTime(row.publishedAt, { withSeconds: false })}</small>
    </button>`).join('');
  return `
    <article class="ann-page ann-article">
      <div class="ann-article-top">
        <a class="ann-back" href="#/announcements">${icon('arrowLeft', 15)} 返回公告列表</a>
        <span>${icon('supportShield', 14)} LUMEN OFFICIAL</span>
      </div>
      <header class="ann-article-head">
        <div class="ann-article-tags"><span class="ann-tag ann-tag-${escapeHtml(item.category)}">${escapeHtml(cat.label)}</span>${item.pinned ? `<span class="ann-pin">${icon('star', 12)}置顶公告</span>` : ''}</div>
        <h1>${escapeHtml(item.title)}</h1>
        <p class="ann-article-summary">${escapeHtml(item.summary || '')}</p>
        <div class="ann-article-meta"><span>${icon('clock', 14)} ${fmtTime(item.publishedAt, { withSeconds: false })}</span><span>${icon('search', 14)} ${Number(item.viewCount || 0).toLocaleString('zh-CN')} 次阅读</span><span>Lumen Exchange 官方公告</span></div>
      </header>
      <div class="ann-article-layout">
        <div class="ann-article-body">${bodyMarkup(item.body)}<div class="ann-article-end">— 完 —</div></div>
        <aside class="ann-article-side">
          <div class="ann-side-card"><h3>继续阅读</h3>${rel || '<p class="ann-side-empty">暂无相关公告</p>'}</div>
          <div class="ann-side-card ann-side-help"><h3>需要帮助？</h3><p>在线客服 7×24 小时为你解答账户与交易问题。</p><a href="#/support">联系在线客服 ${icon('arrowRight', 14)}</a></div>
        </aside>
      </div>
    </article>`;
}

export async function render(root, ctx = {}) {
  const query = ctx.query || {};
  if (query.id) {
    const item = await api(`/api/announcements/${encodeURIComponent(query.id)}`);
    const listing = await api('/api/announcements?pageSize=4');
    const related = (listing.items || []).filter((row) => row.id !== item.id).slice(0, 3);
    root.innerHTML = detailMarkup(item, related);
  } else {
    const params = new URLSearchParams();
    if (query.category) params.set('category', query.category);
    if (query.search) params.set('search', query.search);
    params.set('page', query.page || '1');
    params.set('pageSize', '8');
    const data = await api(`/api/announcements?${params.toString()}`);
    root.innerHTML = listMarkup(data);
  }
  const go = (hash) => { window.location.hash = hash; };
  const listRoot = root.querySelector('[data-ann-page-wrap]');
  if (listRoot) {
    listRoot.addEventListener('click', (event) => {
      const cat = event.target.closest('[data-ann-cat]');
      if (cat) { go(`#/announcements?category=${cat.dataset.annCat}`); return; }
      const page = event.target.closest('[data-ann-page]');
      if (page) { const next = new URLSearchParams(); if (query.category) next.set('category', query.category); if (query.search) next.set('search', query.search); next.set('page', page.dataset.annPage); go(`#/announcements?${next.toString()}`); return; }
      const item = event.target.closest('[data-ann-open]');
      if (item) go(`#/announcements?id=${item.dataset.annOpen}`);
    });
    const form = listRoot.querySelector('[data-ann-search-form]');
    form?.addEventListener('submit', (event) => { event.preventDefault(); const q = new FormData(form).get('search'); go(q ? `#/announcements?search=${encodeURIComponent(String(q))}` : '#/announcements'); });
  }
  root.addEventListener('click', (event) => {
    const item = event.target.closest('[data-ann-open]');
    if (item && !event.target.closest('[data-ann-page-wrap]')) go(`#/announcements?id=${item.dataset.annOpen}`);
  });
}
