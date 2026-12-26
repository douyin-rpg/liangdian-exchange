import { initPwa } from './pwa.js';

const PLATFORM_LABELS = {
  ios: 'iPhone / iPad',
  android: 'Android',
  harmony: 'HarmonyOS',
  desktop: 'desktop browser',
};

const PLATFORM_HINTS = {
  ios: 'Safari: Share → Add to Home Screen',
  android: 'Chrome: menu ⋮ → Install app',
  harmony: 'Huawei Browser: menu → Add to Home Screen',
  desktop: 'Chrome / Edge: install icon in the address bar or menu → Install app',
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
  const state = standalone ? 'Installed · Running as a standalone app' : (deferredPrompt
    ? 'Ready to install · Click the button to add Lumen'
    : PLATFORM_HINTS[platform]);
  queryAll('[data-install-state]').forEach((node) => { node.textContent = state; });
  queryAll('[data-install-label]').forEach((node) => {
    node.textContent = standalone ? 'Lumen is installed' : 'Install Lumen';
  });
  document.documentElement.classList.toggle('lumen-installed', standalone);
  document.documentElement.classList.toggle('lumen-installable', Boolean(deferredPrompt));
}

function reflectDevice() {
  const platform = detectPlatform();
  const label = PLATFORM_LABELS[platform];
  document.documentElement.dataset.detectedPlatform = platform;
  queryAll('[data-detected-device]').forEach((node) => {
    node.textContent = `Detected ${label} · ${platform === 'desktop' ? 'Chrome / Edge can install directly' : 'matching install steps highlighted'}`;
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
  showToast(`Showing installation steps for ${PLATFORM_LABELS[platform]}. ${PLATFORM_HINTS[platform]}.`);
}

async function handleInstallClick(event) {
  if (standalone) {
    event.preventDefault();
    showToast('Lumen is already installed. Open it from its icon on your home screen.');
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
      showToast('Installing Lumen… The icon will appear on your home screen when it is ready.');
    } else {
      showToast('Installation dismissed. Follow the steps on this page to add Lumen manually.');
    }
  } catch {
    deferredPrompt = null;
    showToast('The browser could not complete the install prompt. Follow the steps on this page to add Lumen manually.');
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
    showToast('Lumen has been added to your device. Open it any time from your home screen.');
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
