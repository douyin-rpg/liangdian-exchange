export function brandMark(size = 'md') {
  return `<span class="brand-mark brand-mark-${size}" aria-hidden="true">
    <svg viewBox="0 0 40 40" fill="none">
      <rect width="40" height="40" rx="10" fill="url(#lumen-grad)"/>
      <path d="M12 9.5v21h16" stroke="#ffffff" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="27.5" cy="12.5" r="3.2" fill="#c8ff3c"/>
      <defs>
        <linearGradient id="lumen-grad" x1="4" y1="2" x2="38" y2="40" gradientUnits="userSpaceOnUse">
          <stop stop-color="#0A84FF"/><stop offset="1" stop-color="#0055FF"/>
        </linearGradient>
      </defs>
    </svg>
  </span>`;
}

export function brandBlock({ href = '#/dashboard', small = false } = {}) {
  return `<a class="brand ${small ? 'brand-small' : ''}" href="${href}" aria-label="Lumen Exchange 首页">
    ${brandMark(small ? 'sm' : 'md')}
    <span class="brand-words"><span class="brand-name">LUMEN</span><span class="brand-sub">EXCHANGE</span></span>
  </a>`;
}
