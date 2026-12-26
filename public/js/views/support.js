import { api } from '../api.js';
import { icon } from '../icons.js';
import { escapeHtml, fmtTime } from '../format.js';
import { state } from '../state.js';
import { confirmDialog, toast } from '../ui.js';

const STATUS_META = {
  bot: { label: '智能客服在线', icon: 'robot', tone: 'bot' },
  waiting: { label: '等待人工客服', icon: 'clock', tone: 'waiting' },
  assigned: { label: '人工客服处理中', icon: 'headset', tone: 'assigned' },
  closed: { label: '会话已结束', icon: 'check', tone: 'closed' },
};

const QUICK_TOPIC_ICONS = {
  deposit: 'arrowDownLeft',
  withdraw: 'arrowUpRight',
  kyc: 'idCard',
  security: 'shield',
  trading: 'contracts',
  app: 'download',
  human: 'headset',
  general: 'chat',
};

let rememberedConversationId = null;

function toneFor(status) {
  return STATUS_META[status] || STATUS_META.bot;
}

function oneLine(text, max = 64) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function formatClock(timestamp) {
  try {
    return new Date(timestamp).toLocaleTimeString('zh-CN', {
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
  } catch {
    return '';
  }
}

function bodyHtml(text) {
  return escapeHtml(text)
    .replaceAll('\n', '<br>')
    .replaceAll('「/download」', '<a href="#/download">「官方安装页」</a>')
    .replaceAll('/download', '<a href="#/download">/download</a>');
}

function suggestionsFrom(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.sender !== 'bot') continue;
    const suggestions = message.meta?.suggestions;
    if (Array.isArray(suggestions) && suggestions.length) return suggestions;
  }
  return [];
}

function signatureOf(detail) {
  const last = detail.messages[detail.messages.length - 1];
  const c = detail.conversation;
  return [c.status, c.assignedName || '', c.rating || '', detail.messages.length, last?.id || 0].join('|');
}

export async function render(root, ctx) {
  let overview = await api('/support');
  if (!ctx.isActive()) return;
  let conversations = overview.conversations;
  let quickTopics = overview.quickTopics || [];

  const preferred = conversations.find((item) => item.id === rememberedConversationId);
  let activeId = preferred?.id || conversations[0]?.id || null;

  if (!activeId) {
    const created = await api('/support/conversations', { method: 'POST', body: { topic: 'general' } });
    if (!ctx.isActive()) return;
    activeId = created.conversation.id;
    rememberedConversationId = activeId;
    overview = await api('/support');
    conversations = overview.conversations;
    quickTopics = overview.quickTopics || quickTopics;
  }

  let active = await api(`/support/conversations/${activeId}`);
  if (!ctx.isActive()) return;

  let draft = '';
  let ratingDraft = 0;
  let ratingComment = '';
  let busy = false;
  let lastSignature = signatureOf(active);
  let pollBusy = false;

  const isClosed = () => active.conversation.status === 'closed';
  const statusOf = (id) => conversations.find((item) => item.id === id)?.status || 'bot';

  function conversationListHtml() {
    if (!conversations.length) {
      return `<div class="sup-empty-mini">${icon('chat', 20)}<span>暂无会话</span></div>`;
    }
    return conversations.map((conversation) => {
      const tone = toneFor(conversation.status);
      const isActive = conversation.id === activeId;
      const unread = Number(conversation.unreadUser || 0);
      return `
        <button type="button" class="sup-conv ${isActive ? 'is-active' : ''}" data-support-open="${conversation.id}" aria-current="${isActive ? 'true' : 'false'}">
          <span class="sup-conv-icon tone-${tone.tone}">${icon(QUICK_TOPIC_ICONS[conversation.topic] || 'chat', 18)}</span>
          <span class="sup-conv-main">
            <span class="sup-conv-top"><strong>${escapeHtml(oneLine(conversation.subject || '在线客服咨询', 18))}</strong><time>${formatClock(conversation.lastMessageAt)}</time></span>
            <span class="sup-conv-bottom"><span>${escapeHtml(oneLine(conversation.lastMessage || '点击查看会话', 24))}</span>${unread ? `<b>${unread}</b>` : ''}</span>
          </span>
        </button>`;
    }).join('');
  }

  function messageHtml(message) {
    if (message.sender === 'system') {
      return `<div class="sup-event"><span>${icon('info', 14)} ${bodyHtml(message.body)}</span></div>`;
    }
    const isUser = message.sender === 'user';
    const isAgent = message.sender === 'agent';
    const name = isUser
      ? (state.user?.displayName || state.user?.username || '我')
      : isAgent
        ? (message.adminName || '平台专员')
        : 'Lumen 智能客服';
    const badge = isAgent
      ? '<span class="sup-agent-badge">人工客服</span>'
      : !isUser ? '<span class="sup-bot-badge">AI 助手</span>' : '';
    const avatar = isUser
      ? `<span class="sup-avatar is-user">${escapeHtml(String(name).slice(0, 1).toUpperCase())}</span>`
      : `<span class="sup-avatar ${isAgent ? 'is-agent' : 'is-bot'}">${icon(isAgent ? 'headset' : 'robot', 20)}</span>`;
    return `
      <div class="sup-message ${isUser ? 'is-user' : isAgent ? 'is-agent' : 'is-bot'}">
        ${avatar}
        <div class="sup-message-main">
          <div class="sup-message-meta"><strong>${escapeHtml(name)}</strong>${badge}<time>${formatClock(message.createdAt)}</time></div>
          <div class="sup-bubble">${bodyHtml(message.body)}</div>
        </div>
      </div>`;
  }

  function ratingHtml() {
    if (!isClosed()) return '';
    if (active.conversation.rating) {
      return `
        <div class="sup-rating sup-rating-done">
          <div class="sup-rating-title">${icon('star', 16)} 感谢你的评价</div>
          <div class="sup-stars" aria-label="已评价 ${active.conversation.rating} 星">${'★'.repeat(active.conversation.rating)}<span>${'★'.repeat(5 - active.conversation.rating)}</span></div>
          ${active.conversation.ratingComment ? `<p>${escapeHtml(active.conversation.ratingComment)}</p>` : ''}
        </div>`;
    }
    return `
      <div class="sup-rating">
        <div class="sup-rating-title">本次服务体验如何？</div>
        <div class="sup-stars" role="group" aria-label="服务评分">
          ${[1, 2, 3, 4, 5].map((value) => `<button type="button" class="${value <= (ratingDraft || 0) ? 'is-on' : ''}" data-support-rate="${value}" aria-label="${value} 星">★</button>`).join('')}
        </div>
        <div class="sup-rating-row">
          <input type="text" maxlength="300" value="${escapeHtml(ratingComment)}" data-support-rating-comment placeholder="可以再说一句（选填）" aria-label="评价内容">
          <button type="button" class="sup-rating-submit" data-support-rate-submit>提交评价</button>
        </div>
      </div>`;
  }

  function composerHtml() {
    if (isClosed()) {
      return `
        <div class="sup-closed-bar">
          <span>${icon('lockKey', 18)} 本次会话已结束，可以重新打开或新建咨询。</span>
          <button type="button" class="sup-btn sup-btn-primary" data-support-reopen>重新打开会话</button>
        </div>`;
    }
    return `
      <form class="sup-composer" data-support-form autocomplete="off">
        <label for="support-input">发送消息</label>
        <div class="sup-composer-box">
          <textarea id="support-input" data-support-input rows="1" maxlength="2000" placeholder="输入你的问题，例如：充值没有到账怎么办？" ${busy ? 'disabled' : ''}>${escapeHtml(draft)}</textarea>
          <button type="submit" class="sup-send" data-support-send ${busy || !draft.trim() ? 'disabled' : ''} aria-label="发送消息">
            ${busy ? '<span class="sup-spinner"></span>' : icon('send', 20)}<span>${busy ? '发送中' : '发送'}</span>
          </button>
        </div>
        <div class="sup-composer-foot">
          <span>${icon('shield', 13)} 不要发送密码、验证码或钱包私钥</span>
          <span><b data-support-count>${draft.length}</b> / 2000</span>
        </div>
      </form>`;
  }

  function chatHeaderHtml() {
    const tone = toneFor(active.conversation.status);
    return `
      <header class="sup-chat-header">
        <div class="sup-identity">
          <span class="sup-identity-avatar ${tone.tone}">${icon('robot', 24)}<i></i></span>
          <div>
            <div class="sup-identity-top"><h2>Lumen 在线客服</h2><span class="sup-status is-${tone.tone}"><i></i>${tone.label}</span></div>
            <p>${escapeHtml(active.conversation.subject || '在线客服咨询')} · 会话 #${active.conversation.id} · ${active.conversation.status === 'assigned' && active.conversation.assignedName ? `专员 ${escapeHtml(active.conversation.assignedName)} 正在跟进` : active.conversation.status === 'waiting' ? '正在等待专员接入，请稍候' : '通常即时回复'}</p>
          </div>
        </div>
        <div class="sup-chat-actions">
          <button type="button" class="sup-icon-btn" data-support-refresh aria-label="刷新会话" title="刷新">${icon('refresh', 17)}</button>
          ${!isClosed() && active.conversation.status === 'bot' ? `<button type="button" class="sup-text-btn" data-support-escalate>${icon('headset', 15)} 转人工客服</button>` : ''}
          ${!isClosed() ? `<button type="button" class="sup-text-btn is-quiet" data-support-close>${icon('x', 15)} 结束会话</button>` : `<button type="button" class="sup-text-btn" data-support-reopen>${icon('refresh', 15)} 重新打开</button>`}
        </div>
      </header>`;
  }

  function messagesHtml() {
    const waiting = active.conversation.status === 'waiting'
      ? `<div class="sup-waiting"><span class="sup-dots"><i></i><i></i><i></i></span><div><strong>正在为你转接人工客服</strong><p>会话已进入客服工作台队列。你可以继续补充问题，无需重复发送。</p></div></div>`
      : '';
    return `${active.messages.map(messageHtml).join('')}
      ${waiting}
      <div class="sup-messages-end"><span>${icon('lockKey', 12)} 会话内容仅用于平台客户服务</span></div>
      ${ratingHtml()}`;
  }

  function suggestionsHtml() {
    if (isClosed()) return '';
    const suggestions = suggestionsFrom(active.messages);
    if (!suggestions.length) return '';
    return `
      <div class="sup-suggestions" data-support-suggestions>
        <span>你可能想问</span>
        ${suggestions.map((item) => `<button type="button" data-support-topic="${escapeHtml(item)}">${escapeHtml(item)}</button>`).join('')}
      </div>`;
  }

  function pageHtml() {
    const userUnread = conversations.reduce((sum, item) => sum + Number(item.unreadUser || 0), 0);
    return `
      <div class="support-page" data-support-page>
        <section class="sup-page-head">
          <div>
            <span class="eyebrow">SUPPORT DESK · 在线客服</span>
            <h1>在线客服</h1>
            <p>7×24 小时智能应答，复杂问题一键转人工。会话、回复和处理进度全程留痕。</p>
          </div>
          <div class="sup-head-trust">
            <span>${icon('shield', 16)} 全程加密传输</span>
            <span>${icon('headset', 16)} 人工专员跟进</span>
          </div>
        </section>
        <div class="sup-layout">
          <aside class="sup-side panel">
            <div class="sup-side-head"><span>我的会话</span>${userUnread ? `<b>${userUnread} 条新回复</b>` : '<small>最多保留最近 50 条</small>'}</div>
            <button type="button" class="sup-new-btn" data-support-new>${icon('plus', 18)} 新建咨询</button>
            <div class="sup-conv-list" data-support-conv-list>${conversationListHtml()}</div>
            <div class="sup-side-note">
              <span class="sup-side-note-icon">${icon('clock', 18)}</span>
              <div><strong>服务时间</strong><p>智能客服 7×24 小时在线；人工客服按提交顺序处理。</p></div>
            </div>
          </aside>
          <section class="sup-chat panel" aria-label="客服聊天">
            ${chatHeaderHtml()}
            <div class="sup-messages" data-support-messages role="log" aria-live="polite" aria-label="会话消息">${messagesHtml()}</div>
            ${suggestionsHtml()}
            ${composerHtml()}
          </section>
          <aside class="sup-rail">
            <section class="sup-rail-card panel">
              <div class="sup-rail-title"><span>${icon('bolt', 18)}</span><div><strong>快速提问</strong><p>选择一个常见问题</p></div></div>
              <div class="sup-topic-list">
                ${quickTopics.filter((item) => item.id !== 'human').map((item) => `<button type="button" data-support-topic="${escapeHtml(item.prompt)}">${icon(QUICK_TOPIC_ICONS[item.id] || 'chat', 16)} ${escapeHtml(item.label)} ${icon('chevronRight', 13)}</button>`).join('')}
              </div>
            </section>
            <section class="sup-rail-card sup-rail-human panel">
              <span class="eyebrow">HUMAN SUPPORT</span>
              <h3>需要专员帮忙？</h3>
              <p>充值未到账、提现审核或账户异常，可以直接转人工。专员会查看完整会话上下文。</p>
              <button type="button" data-support-escalate ${isClosed() ? 'disabled' : ''}>${icon('headset', 17)} ${active.conversation.status === 'assigned' ? '人工客服已接入' : active.conversation.status === 'waiting' ? '已在人工队列中' : '转接人工客服'}</button>
            </section>
            <section class="sup-rail-card sup-rail-help panel">
              <div class="sup-rail-title"><span>${icon('info', 18)}</span><div><strong>服务说明</strong></div></div>
              <ul>
                <li>智能客服解答常见规则，不替代正式审核结论。</li>
                <li>人工客服接入后，消息会实时进入客服工作台。</li>
                <li>会话可以随时结束，结束后可评价本次服务。</li>
              </ul>
            </section>
          </aside>
        </div>
      </div>`;
  }

  function stickToBottom(force = false) {
    const messages = root.querySelector('[data-support-messages]');
    if (!messages) return;
    if (!force) {
      const closeToBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 140;
      if (!closeToBottom) return;
    }
    messages.scrollTop = messages.scrollHeight;
  }

  function paintAll({ forceBottom = false } = {}) {
    const previous = root.querySelector('[data-support-messages]');
    const stick = previous ? previous.scrollHeight - previous.scrollTop - previous.clientHeight < 140 : true;
    root.innerHTML = pageHtml();
    const input = root.querySelector('[data-support-input]');
    if (input) {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      if (draft) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    if (forceBottom || stick) requestAnimationFrame(() => stickToBottom(true));
  }

  function paintMessages() {
    const messages = root.querySelector('[data-support-messages]');
    if (!messages) return;
    messages.innerHTML = messagesHtml();
    const sugg = root.querySelector('[data-support-suggestions]');
    if (sugg) sugg.outerHTML = suggestionsHtml();
    else {
      const composer = root.querySelector('[data-support-form]');
      if (composer) composer.insertAdjacentHTML('beforebegin', suggestionsHtml());
    }
    const header = root.querySelector('.sup-chat-header');
    if (header) header.outerHTML = chatHeaderHtml();
    stickToBottom(false);
  }

  async function refreshOverview() {
    const fresh = await api('/support');
    conversations = fresh.conversations;
    quickTopics = fresh.quickTopics || quickTopics;
    const list = root.querySelector('[data-support-conv-list]');
    if (list) list.innerHTML = conversationListHtml();
  }

  async function openConversation(id) {
    if (!id || busy) return;
    draft = '';
    ratingDraft = 0;
    ratingComment = '';
    activeId = Number(id);
    rememberedConversationId = activeId;
    try {
      active = await api(`/support/conversations/${activeId}`);
    } catch (error) {
      toast(error.message || '无法打开该会话', 'error');
      return;
    }
    if (!ctx.isActive()) return;
    lastSignature = signatureOf(active);
    paintAll({ forceBottom: true });
    refreshOverview().catch(() => {});
  }

  async function createConversation() {
    if (busy) return;
    busy = true;
    try {
      const created = await api('/support/conversations', { method: 'POST', body: { topic: 'general' } });
      if (!ctx.isActive()) return;
      active = created;
      activeId = created.conversation.id;
      rememberedConversationId = activeId;
      draft = '';
      ratingDraft = 0;
      ratingComment = '';
      lastSignature = signatureOf(active);
      await refreshOverview();
    } catch (error) {
      toast(error.message || '新建会话失败', 'error');
    } finally {
      busy = false;
      if (ctx.isActive()) paintAll({ forceBottom: true });
    }
  }

  async function sendText(raw) {
    const text = String(raw || '').replace(/\r/g, '').trim();
    if (!text || busy || isClosed()) return;
    if (text.length > 2000) {
      toast('消息不能超过 2000 个字符', 'error');
      return;
    }
    busy = true;
    draft = '';
    active = {
      ...active,
      messages: [
        ...active.messages,
        {
          id: `pending-${Date.now()}`, conversationId: active.conversation.id,
          sender: 'user', body: text, meta: null, createdAt: Date.now(),
        },
      ],
    };
    paintAll({ forceBottom: true });
    try {
      const next = await api(`/support/conversations/${activeId}/messages`, {
        method: 'POST', body: { body: text },
      });
      if (!ctx.isActive()) return;
      active = next;
      lastSignature = signatureOf(active);
      await refreshOverview();
    } catch (error) {
      draft = text;
      toast(error.message || '消息发送失败，请稍后重试', 'error');
    } finally {
      busy = false;
      if (ctx.isActive()) paintAll({ forceBottom: true });
    }
  }

  async function escalate() {
    if (busy || isClosed() || active.conversation.status !== 'bot') return;
    busy = true;
    try {
      active = await api(`/support/conversations/${activeId}/escalate`, { method: 'POST' });
      lastSignature = signatureOf(active);
      await refreshOverview();
      toast('已为你转接人工客服，请稍候', 'success');
    } catch (error) {
      toast(error.message || '转接失败，请稍后重试', 'error');
    } finally {
      busy = false;
      if (ctx.isActive()) paintAll({ forceBottom: true });
    }
  }

  async function closeConversation() {
    if (busy || isClosed()) return;
    const confirmed = await confirmDialog({
      title: '结束本次会话？',
      message: '结束后仍可查看会话记录，并可以为本次服务评价。需要继续咨询时也可以重新打开。',
      confirmLabel: '结束会话', cancelLabel: '继续咨询', tone: 'danger',
    });
    if (!confirmed || busy) return;
    busy = true;
    try {
      active = await api(`/support/conversations/${activeId}/close`, { method: 'POST' });
      lastSignature = signatureOf(active);
      await refreshOverview();
    } catch (error) {
      toast(error.message || '结束会话失败', 'error');
    } finally {
      busy = false;
      if (ctx.isActive()) paintAll({ forceBottom: true });
    }
  }

  async function reopenConversation() {
    if (busy || !isClosed()) return;
    busy = true;
    try {
      active = await api(`/support/conversations/${activeId}/reopen`, { method: 'POST' });
      lastSignature = signatureOf(active);
      await refreshOverview();
    } catch (error) {
      toast(error.message || '重新打开失败', 'error');
    } finally {
      busy = false;
      if (ctx.isActive()) paintAll({ forceBottom: true });
    }
  }

  async function submitRating() {
    if (!ratingDraft) {
      toast('请先选择 1–5 星', 'error');
      return;
    }
    try {
      active = await api(`/support/conversations/${activeId}/rating`, {
        method: 'POST', body: { rating: ratingDraft, comment: ratingComment },
      });
      lastSignature = signatureOf(active);
      toast('评价已提交，感谢你的反馈', 'success');
      paintAll();
    } catch (error) {
      toast(error.message || '评价提交失败', 'error');
    }
  }

  async function poll() {
    if (pollBusy || busy || document.hidden) return;
    pollBusy = true;
    try {
      const [freshOverview, detail] = await Promise.all([
        api('/support'),
        api(`/support/conversations/${activeId}`),
      ]);
      if (!ctx.isActive()) return;
      conversations = freshOverview.conversations;
      quickTopics = freshOverview.quickTopics || quickTopics;
      const sig = signatureOf(detail);
      if (sig !== lastSignature) {
        active = detail;
        lastSignature = sig;
        paintAll();
        const list = root.querySelector('[data-support-conv-list]');
        if (list) list.innerHTML = conversationListHtml();
      }
    } catch {
      /* Silent polling should not interrupt an active conversation. */
    } finally {
      pollBusy = false;
    }
  }

  async function onClick(event) {
    const openButton = event.target.closest('[data-support-open]');
    if (openButton) {
      await openConversation(openButton.dataset.supportOpen);
      return;
    }
    if (event.target.closest('[data-support-new]')) {
      await createConversation();
      return;
    }
    if (event.target.closest('[data-support-refresh]')) {
      await poll();
      return;
    }
    if (event.target.closest('[data-support-escalate]')) {
      await escalate();
      return;
    }
    if (event.target.closest('[data-support-close]')) {
      await closeConversation();
      return;
    }
    if (event.target.closest('[data-support-reopen]')) {
      await reopenConversation();
      return;
    }
    const rate = event.target.closest('[data-support-rate]');
    if (rate) {
      ratingDraft = Number(rate.dataset.supportRate) || 0;
      root.querySelectorAll('[data-support-rate]').forEach((button) => {
        button.classList.toggle('is-on', Number(button.dataset.supportRate) <= ratingDraft);
      });
      return;
    }
    if (event.target.closest('[data-support-rate-submit]')) {
      await submitRating();
      return;
    }
    const topic = event.target.closest('[data-support-topic]');
    if (topic) {
      await sendText(topic.dataset.supportTopic);
    }
  }

  function onInput(event) {
    const input = event.target.closest('[data-support-input]');
    if (input) {
      draft = input.value;
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
      const counter = root.querySelector('[data-support-count]');
      if (counter) counter.textContent = String(draft.length);
      const send = root.querySelector('[data-support-send]');
      if (send) send.disabled = busy || !draft.trim();
      return;
    }
    const comment = event.target.closest('[data-support-rating-comment]');
    if (comment) ratingComment = comment.value;
  }

  async function onSubmit(event) {
    const form = event.target.closest('[data-support-form]');
    if (!form) return;
    event.preventDefault();
    await sendText(draft);
  }

  async function onKeydown(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (!event.target.closest('[data-support-input]')) return;
    event.preventDefault();
    await sendText(draft);
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('keydown', onKeydown);
  ctx.cleanup(() => {
    clearInterval(timer);
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('keydown', onKeydown);
  });

  paintAll({ forceBottom: true });
  const timer = setInterval(poll, 5000);
  window.addEventListener('focus', poll);
  ctx.cleanup(() => window.removeEventListener('focus', poll));
}
