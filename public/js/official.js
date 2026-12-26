import { initPwa } from './pwa.js';

const PLATFORM_LABELS = {
  ios: 'iPhone / iPad',
  android: 'Android',
  harmony: 'HarmonyOS',
  desktop: '桌面浏览器',
};

const PLATFORM_HINTS = {
  ios: 'Safari：点分享 → 添加到主屏幕',
  android: 'Chrome：菜单 ⋮ → 安装应用',
  harmony: '华为浏览器：菜单 → 添加至桌面',
  desktop: 'Chrome / Edge：地址栏安装图标或菜单 → 安装应用',
};

/**
 * HarmonyOS user agents commonly also contain "Android", so HarmonyOS must be
 * recognised first. iPadOS may identify itself as a Mac with touch support.
 */
export function detectPlatform(userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints || 0) {
  const ua = String(userAgent || '').toLowerCase();
  if (ua.includes('harmonyos') || ua.includes('openharmony')) return 'harmony';
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')
    || (ua.includes('macintosh') && Number(touchPoints) > 1)) return 'ios';
  if (ua.includes('android')) return 'android';
  return 'desktop';
}

let deferredPrompt = null;
let standalone = false;
let toastTimer = 0;

function queryAll(selector) {
  return Array.from(document.querySelectorAll(selector));
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function showToast(message) {
  const root = document.getElementById('official-toast');
  if (!root) return;
  window.clearTimeout(toastTimer);
  root.textContent = message;
  root.classList.add('is-visible');
  toastTimer = window.setTimeout(() => root.classList.remove('is-visible'), 4600);
}

function reflectInstallState(platform = detectPlatform()) {
  const state = standalone ? '已安装 · 正在作为独立应用运行' : (deferredPrompt
    ? '已就绪 · 点击按钮即可一键安装'
    : PLATFORM_HINTS[platform]);
  queryAll('[data-install-state]').forEach((node) => { node.textContent = state; });
  queryAll('[data-install-label]').forEach((node) => {
    node.textContent = standalone ? 'Lumen 已安装' : '安装 Lumen 网页应用';
  });
  document.documentElement.classList.toggle('lumen-installed', standalone);
  document.documentElement.classList.toggle('lumen-installable', Boolean(deferredPrompt));
}

function reflectDevice() {
  const platform = detectPlatform();
  const label = PLATFORM_LABELS[platform];
  document.documentElement.dataset.detectedPlatform = platform;
  queryAll('[data-detected-device]').forEach((node) => {
    node.textContent = `检测到 ${label} · ${platform === 'desktop' ? 'Chrome / Edge 可直接安装' : '已高亮对应安装方式'}`;
  });
  queryAll('[data-platform-card]').forEach((card) => {
    const isCurrent = card.dataset.platformCard === platform;
    card.classList.toggle('is-current', isCurrent);
    if (isCurrent) card.setAttribute('aria-current', 'true');
    else card.removeAttribute('aria-current');
  });
  reflectInstallState(platform);
  return platform;
}

function prefersGuide() {
  const platform = detectPlatform();
  const target = document.querySelector(`[data-platform-card="${platform}"]`)
    || document.getElementById('install-guide');
  target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (target?.dataset.platformCard) {
    target.classList.add('is-attention');
    window.setTimeout(() => target.classList.remove('is-attention'), 1600);
  }
  showToast(`已定位到 ${PLATFORM_LABELS[platform]} 的安装步骤。${PLATFORM_HINTS[platform]}。`);
}

async function handleInstallClick(event) {
  if (standalone) {
    event.preventDefault();
    showToast('Lumen 已安装。你可以直接从主屏幕图标打开它。');
    return;
  }
  if (!deferredPrompt) {
    event.preventDefault();
    prefersGuide();
    return;
  }
  event.preventDefault();
  const prompt = deferredPrompt;
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    deferredPrompt = null;
    if (choice?.outcome === 'accepted') {
      showToast('正在安装 Lumen…安装完成后，图标会出现在主屏幕。');
    } else {
      showToast('已取消安装。你可以按页面上的步骤手动添加到主屏幕。');
    }
  } catch {
    deferredPrompt = null;
    showToast('浏览器没有完成安装请求。请按页面步骤手动添加到主屏幕。');
  }
  reflectInstallState();
}

function initOfficialPage() {
  standalone = isStandalone();
  reflectDevice();

  queryAll('[data-install-app]').forEach((node) => node.addEventListener('click', handleInstallClick));

  window.addEventListener('beforeinstallprompt', (event) => {
    // Save the browser's native install prompt for the user's explicit click.
    event.preventDefault();
    deferredPrompt = event;
    reflectInstallState();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    standalone = true;
    reflectInstallState();
    showToast('Lumen 已添加到你的设备。下次可以从主屏幕直接打开。');
  });

  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', (event) => {
    standalone = event.matches || window.navigator.standalone === true;
    reflectInstallState();
  });

  // The hash is used by the static in-page navigation. Keep keyboard focus in
  // sync so screen-reader users land at the same place as sighted visitors.
  window.addEventListener('hashchange', () => {
    const id = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    if (!id) return;
    const target = document.getElementById(id);
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });

  window.__lumenOfficial = {
    detectPlatform,
    getState: () => ({ platform: detectPlatform(), standalone, hasPrompt: Boolean(deferredPrompt) }),
  };
}

initPwa();
if (document.body.classList.contains('official-page')) initOfficialPage();
