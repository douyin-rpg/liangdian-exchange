import { icon } from './icons.js';

const STORAGE_KEY = 'lumen_theme';
const THEMES = [
  { id: 'dark', label: '曜石黑' },
  { id: 'ocean', label: '星云蓝' },
  { id: 'emerald', label: '翡翠绿' },
];
const THEME_IDS = new Set(THEMES.map((theme) => theme.id));

function storedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return THEME_IDS.has(value) ? value : null;
  } catch {
    return null;
  }
}

export function currentTheme() {
  const value = document.documentElement.dataset.theme || 'dark';
  return THEME_IDS.has(value) ? value : 'dark';
}

export function themeLabel(theme = currentTheme()) {
  return THEMES.find((item) => item.id === theme)?.label || THEMES[0].label;
}

export function setTheme(theme, { persist = true } = {}) {
  const next = THEME_IDS.has(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = next;
  document.documentElement.style.colorScheme = 'light';
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', next === 'ocean' ? '#f3f8ff' : next === 'emerald' ? '#f2fbf7' : '#ffffff');
  });
  const label = `切换主题 · 当前${themeLabel(next)}`;
  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.innerHTML = icon(next === 'emerald' ? 'activity' : next === 'ocean' ? 'globe' : 'sun', 17);
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);
  });
  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage can be blocked */ }
  }
  window.dispatchEvent(new CustomEvent('lumen:theme', { detail: { theme: next } }));
  return next;
}

export function initTheme() {
  if (window.__lumenThemeReady) return;
  window.__lumenThemeReady = true;
  setTheme(storedTheme() || 'dark', { persist: false });
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-theme-toggle]');
    if (!button) return;
    const index = THEMES.findIndex((theme) => theme.id === currentTheme());
    setTheme(THEMES[(index + 1) % THEMES.length].id);
  });
}

export function themeButton() {
  const next = currentTheme();
  const label = `切换主题 · 当前${themeLabel(next)}`;
  return `<button type="button" class="icon-button theme-toggle" data-theme-toggle aria-label="${label}" title="${label}">${icon(next === 'emerald' ? 'activity' : next === 'ocean' ? 'globe' : 'sun', 17)}</button>`;
}
