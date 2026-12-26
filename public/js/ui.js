import { escapeHtml } from './format.js';
import { icon } from './icons.js';

let dismissHandler = null;
let lastFocused = null;

export function toast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  node.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'error' ? 'info' : type === 'success' ? 'check' : 'info';
  node.innerHTML = `${icon(iconName, 18)}<span>${escapeHtml(message)}</span>`;
  root.append(node);
  requestAnimationFrame(() => node.classList.add('toast-visible'));
  window.setTimeout(() => {
    node.classList.remove('toast-visible');
    window.setTimeout(() => node.remove(), 280);
  }, 3800);
}

export function openModal({ title, eyebrow = '', content, size = '', onDismiss = null }) {
  closeModal();
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dismissHandler = onDismiss;
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-backdrop" data-modal-dismiss>
    <section class="modal ${size ? `modal-${size}` : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-head">
        <div>
          ${eyebrow ? `<span class="eyebrow">${escapeHtml(eyebrow)}</span>` : ''}
          <h2 id="modal-title">${escapeHtml(title)}</h2>
        </div>
        <button type="button" class="icon-button modal-close" data-modal-dismiss aria-label="关闭弹窗">${icon('x', 20)}</button>
      </div>
      ${content}
    </section>
  </div>`;
  document.body.classList.add('modal-open');
  root.querySelector('.modal-backdrop')?.addEventListener('mousedown', (event) => {
    if (event.target === event.currentTarget || event.target.closest('[data-modal-dismiss]')?.classList.contains('modal-close')) {
      closeModal(false);
    }
  });
  root.querySelector('.modal-backdrop')?.addEventListener('click', (event) => {
    if (event.target.closest('button[data-modal-dismiss]')) closeModal(false);
  });
  window.setTimeout(() => {
    const focusable = root.querySelector('input, select, [data-autofocus], button:not(.modal-close)');
    focusable?.focus({ preventScroll: true });
  }, 30);
}

export function closeModal(result = undefined) {
  const root = document.getElementById('modal-root');
  if (!root || !root.firstElementChild) return;
  root.innerHTML = '';
  document.body.classList.remove('modal-open');
  const handler = dismissHandler;
  dismissHandler = null;
  lastFocused?.focus?.({ preventScroll: true });
  lastFocused = null;
  handler?.(result);
}

export function confirmDialog({ title, message, confirmLabel = '确认', cancelLabel = '先不操作', tone = 'primary' }) {
  return new Promise((resolve) => {
    openModal({
      title,
      size: 'sm',
      content: `<p class="modal-message">${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-confirm-cancel>${escapeHtml(cancelLabel)}</button>
          <button type="button" class="btn ${tone === 'danger' ? 'btn-soft-danger' : 'btn-lime'}" data-confirm-ok>${escapeHtml(confirmLabel)}</button>
        </div>`,
      onDismiss: (result) => resolve(result === true),
    });
    const root = document.getElementById('modal-root');
    root.querySelector('[data-confirm-ok]')?.addEventListener('click', () => closeModal(true));
    root.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => closeModal(false));
  });
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.body.classList.contains('modal-open')) closeModal(false);
});
