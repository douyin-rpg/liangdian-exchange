import { AppError } from './errors.js';

export const COIN_ICON_STYLES = ['orb', 'ring', 'tile', 'mono'];
const UPLOAD_MIME_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/;
const MAX_UPLOAD_CHARS = 420_000;

function escapeXml(value) {
  return String(value).replace(/[<>&"\']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));
}

function cleanTone(tone) {
  return /^#[0-9a-fA-F]{6}$/.test(String(tone || '')) ? String(tone) : '#FF9D4A';
}

export function normalizeIconGlyph(value, baseAsset) {
  const cleaned = String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4);
  return cleaned || String(baseAsset || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || '?';
}

export function coinIconUrl(row) {
  if (!row?.icon_data) return null;
  return `/api/coin-icons/${encodeURIComponent(row.base_asset)}?v=${Number(row.updated_at) || 0}`;
}

/** Produce a self-contained SVG data URL that is served from /api/coin-icons. */
export function autoCoinIconDataUrl(tone, style = 'orb', glyph = '?') {
  const color = cleanTone(tone);
  const text = escapeXml(normalizeIconGlyph(glyph, '?'));
  const fontSize = [...text].length >= 4 ? 30 : [...text].length >= 3 ? 36 : 46;
  let art;
  if (style === 'ring') {
    art = `<rect width="128" height="128" rx="36" fill="#0b111a"/>
      <rect x="10" y="10" width="108" height="108" rx="30" fill="none" stroke="${color}" stroke-width="7"/>
      <circle cx="64" cy="64" r="43" fill="${color}" fill-opacity=".10"/>
      <text x="64" y="78" text-anchor="middle" fill="${color}" font-family="Arial, sans-serif" font-weight="800" font-size="${fontSize}">${text}</text>`;
  } else if (style === 'tile') {
    art = `<rect width="128" height="128" rx="34" fill="${color}"/>
      <path d="M0 92 L92 0 H128 V28 L28 128 H0 Z" fill="#fff" fill-opacity=".16"/>
      <path d="M70 128 L128 70 V128 Z" fill="#06101a" fill-opacity=".17"/>
      <text x="64" y="78" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif" font-weight="800" font-size="${fontSize}">${text}</text>`;
  } else if (style === 'mono') {
    art = `<rect width="128" height="128" rx="36" fill="#0b111a"/>
      <rect x="12" y="12" width="104" height="104" rx="28" fill="${color}" fill-opacity=".08"/>
      <text x="64" y="77" text-anchor="middle" fill="${color}" font-family="Arial, sans-serif" font-weight="800" font-size="${fontSize}">${text}</text>
      <rect x="39" y="97" width="50" height="5" rx="2.5" fill="${color}" fill-opacity=".8"/>`;
  } else {
    art = `<defs>
        <radialGradient id="coinGrad" cx="30%" cy="25%" r="90%">
          <stop offset="0" stop-color="#ffffff" stop-opacity=".42"/>
          <stop offset=".45" stop-color="${color}"/>
          <stop offset="1" stop-color="#0a111c"/>
        </radialGradient>
      </defs>
      <rect width="128" height="128" rx="64" fill="url(#coinGrad)"/>
      <circle cx="64" cy="64" r="55" fill="none" stroke="#fff" stroke-opacity=".30" stroke-width="2.5"/>
      <circle cx="64" cy="64" r="48" fill="#07111b" fill-opacity=".20"/>
      <text x="64" y="78" text-anchor="middle" fill="#fff" font-family="Arial, sans-serif" font-weight="800" font-size="${fontSize}">${text}</text>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="${text} coin icon">${art}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

/** Validate an uploaded raster image. SVG uploads are intentionally not accepted. */
export function validateUploadedIcon(value) {
  const raw = String(value ?? '');
  if (!raw) throw new AppError('INVALID_COIN_ICON', '请选择要上传的图标图片', 400);
  if (raw.length > MAX_UPLOAD_CHARS) throw new AppError('INVALID_COIN_ICON', '图标图片过大，请控制在 300KB 以内', 400);
  const match = raw.match(UPLOAD_MIME_RE);
  if (!match) throw new AppError('INVALID_COIN_ICON', '图标仅支持 PNG、JPEG 或 WebP 图片', 400);
  const mime = match[1] === 'jpeg' ? 'jpeg' : match[1];
  let bytes;
  try { bytes = Buffer.from(match[2].replace(/\s/g, ''), 'base64'); } catch { bytes = null; }
  if (!bytes || !bytes.length) throw new AppError('INVALID_COIN_ICON', '图标图片内容不正确', 400);
  if (bytes.length > 300 * 1024) throw new AppError('INVALID_COIN_ICON', '图标图片过大，请控制在 300KB 以内', 400);
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!((mime === 'png' && png) || (mime === 'jpeg' && jpeg) || (mime === 'webp' && webp))) {
    throw new AppError('INVALID_COIN_ICON', '图标文件内容与图片格式不一致', 400);
  }
  return `data:image/${mime};base64,${bytes.toString('base64')}`;
}

export function storedIconPayload(iconData) {
  const raw = String(iconData || '');
  const match = raw.match(/^data:image\/(png|jpeg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return { mime: match[1] === 'svg+xml' ? 'image/svg+xml' : `image/${match[1]}`, buffer: Buffer.from(match[2], 'base64') };
}

