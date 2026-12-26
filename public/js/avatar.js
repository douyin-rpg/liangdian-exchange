import { icon } from './icons.js';

export const SYSTEM_AVATARS = [
  { id: 'avatar-1', label: '极光蓝', glyph: 'user' },
  { id: 'avatar-2', label: '星云紫', glyph: 'star' },
  { id: 'avatar-3', label: '薄荷绿', glyph: 'shield' },
  { id: 'avatar-4', label: '琥珀橙', glyph: 'bolt' },
  { id: 'avatar-5', label: '月夜蓝', glyph: 'moon' },
  { id: 'avatar-6', label: '珊瑚粉', glyph: 'pie' },
  { id: 'avatar-7', label: '岩层灰', glyph: 'sliders' },
  { id: 'avatar-8', label: '翡翠青', glyph: 'globe' },
];

export const DEFAULT_AVATAR = SYSTEM_AVATARS[0].id;

export function normalizeAvatar(id) {
  return SYSTEM_AVATARS.some((avatar) => avatar.id === id) ? id : DEFAULT_AVATAR;
}

export function avatarMarkup(id, size = 32, extraClass = '') {
  const avatar = normalizeAvatar(id);
  const glyphSize = Math.max(13, Math.round(size * 0.5));
  return `<span class="sys-avatar sys-${avatar}${extraClass ? ` ${extraClass}` : ''}" data-avatar-id="${avatar}" style="--avatar-size:${Number(size) || 32}px" aria-hidden="true">${icon(avatar === 'avatar-1' ? 'user' : avatar === 'avatar-2' ? 'star' : avatar === 'avatar-3' ? 'shield' : avatar === 'avatar-4' ? 'bolt' : avatar === 'avatar-5' ? 'moon' : avatar === 'avatar-6' ? 'pie' : avatar === 'avatar-7' ? 'sliders' : 'globe', glyphSize)}<i></i></span>`;
}
