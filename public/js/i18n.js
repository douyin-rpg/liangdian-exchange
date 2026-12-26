import { cleanCopy } from './copy.js';
import { MESSAGES as BASE_MESSAGES } from './i18n-data.js';
import { EXTRA_MESSAGES } from './i18n-extra.js';
import { POLISH_MESSAGES } from './i18n-polish.js';
import { V2_MESSAGES } from './i18n-v2.js';
import { OFFICIAL_MESSAGES } from './i18n-official.js';
import { MOBILE_PRO_MESSAGES } from './i18n-mobile-pro.js';
import { CHART_OPS_MESSAGES } from './i18n-chart-ops.js';
import { PROTECTION_MESSAGES } from './i18n-protection.js';

// The freshly extracted layer covers every string currently rendered by the
// app. Its long, complete sentences take priority over the earlier fragment
// dictionary, which remains as a fallback for strings added later.
const MESSAGES = {};
for (const locale of ['en', 'ja', 'ko', 'es']) {
  MESSAGES[locale] = {
    ...(BASE_MESSAGES[locale] || {}),
    ...(EXTRA_MESSAGES[locale] || {}),
    ...(POLISH_MESSAGES[locale] || {}),
    ...(V2_MESSAGES[locale] || {}),
    ...(OFFICIAL_MESSAGES[locale] || {}),
    ...(MOBILE_PRO_MESSAGES[locale] || {}),
    ...(CHART_OPS_MESSAGES[locale] || {}),
    ...(PROTECTION_MESSAGES[locale] || {}),
  };
}

export const LOCALES = [
  { code: 'zh-CN', label: '简体中文', short: '中文' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ja', label: '日本語', short: '日本語' },
  { code: 'ko', label: '한국어', short: '한국어' },
  { code: 'es', label: 'Español', short: 'ES' },
];

const STORAGE_KEY = 'lumen_locale';
const SUPPORTED = new Set(LOCALES.map((item) => item.code));
const HAN = /[\u3400-\u9fff]/;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA']);
const ATTRS = ['placeholder', 'aria-label', 'title'];

function detectLocale() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored && SUPPORTED.has(stored)) return stored;
  } catch { /* storage can be unavailable in private contexts */ }
  // Lumen is built for an international audience. First-time visitors get the
  // English experience regardless of the browser's regional language; their
  // explicit choice is persisted in localStorage and always wins on return.
  return 'en';
}

let currentLocale = detectLocale();
let observer = null;
let installed = false;
const textRecords = new Map();
const attrRecords = new Map();
const keyOrder = {};
const numberTokens = /\d[\d,.]*/g;
const numberTemplates = {};
for (const locale of Object.keys(MESSAGES)) {
  keyOrder[locale] = Object.keys(MESSAGES[locale]).filter((key) => HAN.test(key)).sort((a, b) => b.length - a.length);
  const templates = new Map();
  for (const [key, value] of Object.entries(MESSAGES[locale])) {
    if (!HAN.test(key) || !/\d/.test(key)) continue;
    const normalized = key.replace(numberTokens, '{{n}}');
    if (!normalized.includes('{{n}}')) continue;
    const sourceNumbers = key.match(numberTokens) || [];
    const targetNumbers = String(value).match(numberTokens) || [];
    if (sourceNumbers.length !== targetNumbers.length) continue;
    if (!templates.has(normalized)) templates.set(normalized, String(value).replace(numberTokens, '{{n}}'));
  }
  numberTemplates[locale] = templates;
}

export function getLocale() {
  return currentLocale;
}

export function getLocaleMeta(code = currentLocale) {
  return LOCALES.find((item) => item.code === code) || LOCALES[0];
}

function tidyPunctuation(text, locale) {
  if (locale === 'zh-CN') return text;
  if (locale === 'ja' || locale === 'ko') {
    return text
      .replace(/，\s*/g, locale === 'ja' ? '、' : ', ')
      .replace(/；\s*/g, locale === 'ja' ? '；' : '; ')
      .replace(/：\s*/g, locale === 'ja' ? '：' : ': ')
      .replace(/,\s*(?=[\p{L}])/gu, ', ')
      .replace(/:\s*(?=[\p{L}])/gu, ': ')
      .replace(/\s+$/, '');
  }
  return text
    .replace(/，\s*/g, ', ')
    .replace(/。\s*/g, '. ')
    .replace(/；\s*/g, '; ')
    .replace(/：\s*/g, ': ')
    .replace(/！\s*/g, '! ')
    .replace(/？\s*/g, '? ')
    .replace(/、\s*/g, ', ')
    .replace(/（\s*/g, ' (')
    .replace(/\s*）/g, ')')
    .replace(/\s*」/g, '”')
    .replace(/「\s*/g, '“')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/,\s*(?=[\p{L}])/gu, ', ')
    .replace(/:\s*(?=[\p{L}])/gu, ': ')
    .replace(/;\s*(?=[\p{L}])/gu, '; ')
    // Do not split decimal numbers ("49,040.50") when tidying English copy.
    .replace(/(?<!\d)([.!?])(?=[\p{L}\p{N}])/gu, '$1 ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+$/, '');
}

/** Translate a Chinese source string (or already-clean copy) into the active locale. */
export function translateText(source, locale = currentLocale) {
  if (source == null) return source;
  let text = cleanCopy(String(source)).replace(/\s+/g, ' ').trim();
  if (locale === 'zh-CN' || !HAN.test(text)) return text;
  const dict = MESSAGES[locale];
  if (!dict) return text;
  const exact = dict[text];
  if (exact) return tidyPunctuation(exact, locale);
  if (/\d/.test(text)) {
    const template = numberTemplates[locale]?.get(text.replace(numberTokens, '{{n}}'));
    if (template) {
      const values = text.match(numberTokens) || [];
      let index = 0;
      return tidyPunctuation(template.replace(/\{\{n\}\}/g, () => values[index++] ?? ''), locale);
    }
  }
  for (const key of keyOrder[locale] || []) {
    if (!text.includes(key)) continue;
    text = text.split(key).join(dict[key]);
    if (!HAN.test(text)) break;
  }
  return tidyPunctuation(text, locale);
}

function inIgnoredContext(node) {
  const parent = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return Boolean(parent?.closest?.('[data-i18n-ignore]'));
}

function localizeTextNode(node) {
  if (!node || node.nodeType !== Node.TEXT_NODE || !node.isConnected || inIgnoredContext(node)) return;
  if (node.parentElement && SKIP_TAGS.has(node.parentElement.tagName)) return;
  let record = textRecords.get(node);
  if (!record) {
    if (!HAN.test(node.nodeValue) && cleanCopy(node.nodeValue) === node.nodeValue) return;
    record = { original: node.nodeValue, last: node.nodeValue };
    textRecords.set(node, record);
  } else if (node.nodeValue !== record.last) {
    if (!HAN.test(node.nodeValue) && cleanCopy(node.nodeValue) === node.nodeValue) {
      textRecords.delete(node);
      return;
    }
    record.original = node.nodeValue;
  }
  const next = translateText(record.original);
  record.last = next;
  if (node.nodeValue !== next) node.nodeValue = next;
}

function localizeElementAttributes(element) {
  if (!element || element.nodeType !== Node.ELEMENT_NODE || inIgnoredContext(element)) return;
  let map = attrRecords.get(element);
  if (!map) {
    map = new Map();
    attrRecords.set(element, map);
  }
  for (const name of ATTRS) {
    if (!element.hasAttribute(name)) continue;
    const raw = element.getAttribute(name);
    let entry = map.get(name);
    if (!entry) {
      if (!HAN.test(raw) && cleanCopy(raw) === raw) continue;
      entry = { original: raw, last: raw };
      map.set(name, entry);
    } else if (raw !== entry.last) {
      if (!HAN.test(raw) && cleanCopy(raw) === raw) {
        map.delete(name);
        continue;
      }
      entry.original = raw;
    }
    const next = translateText(entry.original);
    entry.last = next;
    if (raw !== next) element.setAttribute(name, next);
  }
}

function localizeSubtree(root) {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    localizeTextNode(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) {
    if (root.closest?.('[data-i18n-ignore]')) return;
    localizeElementAttributes(root);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) localizeTextNode(node);
    else localizeElementAttributes(node);
    node = walker.nextNode();
  }
}

function updateSwitcherValues() {
  for (const select of document.querySelectorAll('[data-locale-select]')) {
    if (select.value !== currentLocale) select.value = currentLocale;
  }
}

function applyAll() {
  if (observer) observer.disconnect();
  try {
    for (const [node, record] of textRecords) {
      if (!node.isConnected) {
        textRecords.delete(node);
        continue;
      }
      const next = translateText(record.original);
      record.last = next;
      if (node.nodeValue !== next) node.nodeValue = next;
    }
    for (const [element, map] of attrRecords) {
      if (!element.isConnected) {
        attrRecords.delete(element);
        continue;
      }
      for (const [name, record] of map) {
        const next = translateText(record.original);
        record.last = next;
        if (element.getAttribute(name) !== next) element.setAttribute(name, next);
      }
    }
    localizeSubtree(document.body);
    document.documentElement.lang = currentLocale;
    updateSwitcherValues();
  } finally {
    if (observer) observe();
  }
}

function observe() {
  if (!observer) return;
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
}

function onMutations(records) {
  if (!records.length) return;
  if (observer) observer.disconnect();
  try {
    for (const record of records) {
      if (record.type === 'characterData') {
        localizeTextNode(record.target);
      } else if (record.type === 'attributes') {
        localizeElementAttributes(record.target);
      } else {
        for (const node of record.addedNodes) localizeSubtree(node);
      }
    }
    document.documentElement.lang = currentLocale;
    updateSwitcherValues();
  } finally {
    if (observer) observe();
  }
}

export function setLocale(locale) {
  if (!SUPPORTED.has(locale) || locale === currentLocale) {
    updateSwitcherValues();
    return;
  }
  currentLocale = locale;
  try { window.localStorage.setItem(STORAGE_KEY, locale); } catch { /* ignore */ }
  applyAll();
  window.dispatchEvent(new CustomEvent('lumen:locale', { detail: { locale } }));
}

/** Markup for the compact global language control. Native select keeps it accessible and one-tap. */
export function localeSwitcher(variant = 'header') {
  const options = LOCALES.map((item) => `<option value="${item.code}"${item.code === currentLocale ? ' selected' : ''}>${item.label}</option>`).join('');
  return `<label class="language-switch language-switch-${variant}" data-i18n-ignore aria-label="界面语言 / Language">
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.7 12h16.6M12 3.5c2.4 2.3 3.5 5.1 3.5 8.5s-1.1 6.2-3.5 8.5c-2.4-2.3-3.5-5.1-3.5-8.5s1.1-6.2 3.5-8.5Z"/></svg>
    <select data-locale-select aria-label="界面语言 / Language">${options}</select>
  </label>`;
}

function onLocaleChange(event) {
  const select = event.target?.closest?.('[data-locale-select]');
  if (select) setLocale(select.value);
}

export function installI18n() {
  if (installed) return;
  installed = true;
  if (typeof MutationObserver !== 'undefined') observer = new MutationObserver(onMutations);
  document.addEventListener('change', onLocaleChange);
  localizeSubtree(document.body);
  document.documentElement.lang = currentLocale;
  observe();
}
