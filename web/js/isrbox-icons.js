/* IsrBox Modern Vector Icon Pack — Custom Squircle App Icons & Crisp File Icons */
(function () {
  // Unique gradient prefix per rendered SVG instance to prevent ID collisions in DOM
  let _gid = 0;

  function squircle(bg1, bg2, innerSvg, glowColor) {
    const id = 'isrg_' + (++_gid);
    const hi = 'isrh_' + _gid;
    return `<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${id}" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
        <linearGradient id="${hi}" x1="24" y1="2" x2="24" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="12.5" fill="url(#${id})"/>
      <rect x="2.6" y="2.6" width="42.8" height="42.8" rx="12" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.1"/>
      <path d="M14.5 2.5H33.5C40.1 2.5 45.5 7.9 45.5 14.5V22C36 25.5 12 25.5 2.5 22V14.5C2.5 7.9 7.9 2.5 14.5 2.5Z" fill="url(#${hi})"/>
      ${glowColor ? `<circle cx="38" cy="10" r="9" fill="${glowColor}" fill-opacity="0.18"/>` : ''}
      ${innerSvg}
    </svg>`;
  }

  const APP_BUILDERS = {
    isrbox: () => squircle('#38bdf8', '#1d4ed8', `
      <path d="M24 11L35.5 17.5V30.5L24 37L12.5 30.5V17.5L24 11Z" fill="#ffffff" fill-opacity="0.18" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M12.5 17.5L24 24L35.5 17.5" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M24 24V37" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="24" cy="18.2" r="2.2" fill="#e0f2fe"/>
    `, '#7dd3fc'),

    explorer: () => squircle('#38bdf8', '#0369a1', `
      <path d="M11 16.5C11 14.6 12.6 13 14.5 13H20.3C21.2 13 22 13.4 22.6 14.1L24.5 16.2H33.5C35.4 16.2 37 17.8 37 19.7V32.5C37 34.4 35.4 36 33.5 36H14.5C12.6 36 11 34.4 11 32.5V16.5Z" fill="#fbbf24"/>
      <path d="M11 20.5C11 18.8 12.3 17.5 14 17.5H34C35.7 17.5 37 18.8 37 20.5V32.5C37 34.4 35.4 36 33.5 36H14.5C12.6 36 11 34.4 11 32.5V20.5Z" fill="#fde68a"/>
      <rect x="15" y="21.5" width="18" height="2" rx="1" fill="#ffffff" fill-opacity="0.65"/>
    `, '#bae6fd'),

    public: () => squircle('#34d399', '#047857', `
      <circle cx="24" cy="24" r="11.5" stroke="#ffffff" stroke-width="2.2" fill="#ffffff" fill-opacity="0.14"/>
      <ellipse cx="24" cy="24" rx="5.5" ry="11.5" stroke="#ffffff" stroke-width="1.9"/>
      <path d="M13 20.5H35M13 27.5H35" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
    `, '#a7f3d0'),

    notepad: () => squircle('#818cf8', '#4338ca', `
      <rect x="13" y="10.5" width="22" height="27" rx="4" fill="#ffffff" fill-opacity="0.95"/>
      <path d="M17.5 17H30.5M17.5 22H30.5M17.5 27H25.5" stroke="#6366f1" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M27.5 32.5L34.5 25.5L37.5 28.5L30.5 35.5L26.5 36.5L27.5 32.5Z" fill="#f59e0b" stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/>
    `, '#c7d2fe'),

    epub: () => squircle('#c084fc', '#7e22ce', `
      <path d="M11.5 14.5C15.5 13 20.5 13.5 24 16.5C27.5 13.5 32.5 13 36.5 14.5V33.5C32.5 32 27.5 32.5 24 35.5C20.5 32.5 15.5 32 11.5 33.5V14.5Z" fill="#ffffff" fill-opacity="0.94"/>
      <path d="M24 16.5V35.5" stroke="#9333ea" stroke-width="2"/>
      <path d="M28.5 14V22.5L31 20.5L33.5 22.5V13.8" fill="#f43f5e"/>
    `, '#e9d5ff'),

    photo: () => squircle('#fb7185', '#db2777', `
      <rect x="11" y="13" width="26" height="22" rx="4.5" fill="#ffffff" fill-opacity="0.95"/>
      <circle cx="18.5" cy="20" r="2.7" fill="#f59e0b"/>
      <path d="M13 32L20.5 24.5L25.5 29.2L30 23.5L35 32H13Z" fill="#ec4899"/>
      <path d="M22.5 32L30 23.5L35 32H22.5Z" fill="#be185d"/>
    `, '#fbcfe8'),

    pdf: () => squircle('#f87171', '#b91c1c', `
      <path d="M14 10.5H27.5L34.5 17.5V35.5C34.5 36.9 33.4 38 32 38H14C12.6 38 11.5 36.9 11.5 35.5V13C11.5 11.6 12.6 10.5 14 10.5Z" fill="#ffffff" fill-opacity="0.96"/>
      <path d="M27.5 10.5V17.5H34.5" fill="#fecaca"/>
      <rect x="14.5" y="24" width="17" height="8.5" rx="2.5" fill="#dc2626"/>
      <text x="23" y="30.5" text-anchor="middle" fill="#ffffff" font-size="7.2" font-weight="800" font-family="system-ui,sans-serif">PDF</text>
    `, '#fecaca'),

    office: () => squircle('#22d3ee', '#0284c7', `
      <rect x="11.5" y="11.5" width="11" height="11" rx="3" fill="#ffffff"/>
      <rect x="25.5" y="11.5" width="11" height="11" rx="3" fill="#ffffff" fill-opacity="0.72"/>
      <rect x="11.5" y="25.5" width="11" height="11" rx="3" fill="#ffffff" fill-opacity="0.72"/>
      <rect x="25.5" y="25.5" width="11" height="11" rx="3" fill="#fde047"/>
    `, '#a5f3fc'),

    mail: () => squircle('#60a5fa', '#2563eb', `
      <rect x="10.5" y="14" width="27" height="20" rx="4" fill="#ffffff" fill-opacity="0.96"/>
      <path d="M11.5 16L24 25.5L36.5 16" stroke="#2563eb" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M12.5 32.5L19.5 25.5M35.5 32.5L28.5 25.5" stroke="#93c5fd" stroke-width="1.8" stroke-linecap="round"/>
    `, '#bfdbfe'),

    chat: () => squircle('#34d399', '#059669', `
      <path d="M12 16C12 13.5 14 11.5 16.5 11.5H31.5C34 11.5 36 13.5 36 16V26.5C36 29 34 31 31.5 31H21L14.5 36.2V31H16.5C14 31 12 29 12 26.5V16Z" fill="#ffffff" fill-opacity="0.96"/>
      <circle cx="19" cy="21.2" r="2" fill="#059669"/>
      <circle cx="24" cy="21.2" r="2" fill="#059669"/>
      <circle cx="29" cy="21.2" r="2" fill="#059669"/>
    `, '#a7f3d0'),

    notes: () => squircle('#fbbf24', '#d97706', `
      <path d="M13 11.5H35C36.4 11.5 37.5 12.6 37.5 14V29L29.5 37H13C11.6 37 10.5 35.9 10.5 34.5V14C10.5 12.6 11.6 11.5 13 11.5Z" fill="#fffbeb" fill-opacity="0.98"/>
      <path d="M29.5 29H37.5L29.5 37V29Z" fill="#f59e0b"/>
      <rect x="14.5" y="16.5" width="18" height="2.4" rx="1.2" fill="#d97706"/>
      <rect x="14.5" y="21.5" width="15" height="2.2" rx="1.1" fill="#f59e0b" fill-opacity="0.85"/>
      <rect x="14.5" y="26.5" width="11" height="2.2" rx="1.1" fill="#f59e0b" fill-opacity="0.72"/>
    `, '#fde68a'),

    mail_compose: () => squircle('#60a5fa', '#1d4ed8', `
      <rect x="11" y="14" width="24" height="19" rx="3.5" fill="#ffffff" fill-opacity="0.95"/>
      <path d="M12 16L23 24.5L34 16" stroke="#2563eb" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="34.5" cy="32.5" r="5.5" fill="#22c55e" stroke="#ffffff" stroke-width="1.5"/>
      <path d="M34.5 29.8V35.2M31.8 32.5H37.2" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
    `),

    contacts: () => squircle('#2dd4bf', '#0f766e', `
      <rect x="11.5" y="10.5" width="23" height="27" rx="4" fill="#ffffff" fill-opacity="0.96"/>
      <rect x="34.5" y="14" width="3.5" height="5" rx="1.2" fill="#fde047"/>
      <rect x="34.5" y="21" width="3.5" height="5" rx="1.2" fill="#38bdf8"/>
      <rect x="34.5" y="28" width="3.5" height="5" rx="1.2" fill="#fb7185"/>
      <circle cx="23" cy="20" r="4.3" fill="#0d9488"/>
      <path d="M15.8 31.8C16.4 27.6 19.3 25.6 23 25.6C26.7 25.6 29.6 27.6 30.2 31.8" fill="#0d9488"/>
    `, '#99f6e4'),

    calendar: () => squircle('#fb7185', '#be123c', `
      <rect x="11" y="13.5" width="26" height="24" rx="4.5" fill="#ffffff" fill-opacity="0.96"/>
      <path d="M11 18C11 15.5 13 13.5 15.5 13.5H32.5C35 13.5 37 15.5 37 18V20.5H11V18Z" fill="#e11d48"/>
      <rect x="16.5" y="10" width="2.8" height="6" rx="1.4" fill="#ffe4e6"/>
      <rect x="28.7" y="10" width="2.8" height="6" rx="1.4" fill="#ffe4e6"/>
      <rect x="15" y="23.5" width="4.2" height="4.2" rx="1" fill="#cbd5e1"/>
      <rect x="21.9" y="23.5" width="4.2" height="4.2" rx="1" fill="#e11d48"/>
      <rect x="28.8" y="23.5" width="4.2" height="4.2" rx="1" fill="#cbd5e1"/>
      <rect x="15" y="30" width="4.2" height="4.2" rx="1" fill="#cbd5e1"/>
      <rect x="21.9" y="30" width="4.2" height="4.2" rx="1" fill="#cbd5e1"/>
      <rect x="28.8" y="30" width="4.2" height="4.2" rx="1" fill="#38bdf8"/>
    `, '#fecdd3'),

    firefox: () => squircle('#fb923c', '#9333ea', `
      <circle cx="24" cy="24" r="12" fill="#f97316"/>
      <circle cx="24.5" cy="25" r="7.2" fill="#38bdf8"/>
      <path d="M33.5 17C31.2 13.4 26.8 11.4 22.2 12.2C26.5 13.8 28.4 17.6 27.2 21.4C29.8 21.6 31.6 23.6 31.2 26.6C30.8 29.6 28.2 31.8 25 32C29.8 33.4 35 30 35.8 24.5C36.2 21.8 35.3 19.2 33.5 17Z" fill="#fde047"/>
      <circle cx="22.5" cy="23.5" r="2.2" fill="#ffffff" fill-opacity="0.85"/>
    `, '#fed7aa'),

    calculator: () => squircle('#475569', '#0f172a', `
      <rect x="13" y="10.5" width="22" height="8" rx="2.5" fill="#94a3b8" fill-opacity="0.35" stroke="#ffffff" stroke-opacity="0.28"/>
      <rect x="13" y="21.5" width="5.5" height="5" rx="1.5" fill="#ffffff" fill-opacity="0.88"/>
      <rect x="21.2" y="21.5" width="5.5" height="5" rx="1.5" fill="#ffffff" fill-opacity="0.88"/>
      <rect x="29.5" y="21.5" width="5.5" height="5" rx="1.5" fill="#38bdf8"/>
      <rect x="13" y="29.5" width="5.5" height="5" rx="1.5" fill="#ffffff" fill-opacity="0.88"/>
      <rect x="21.2" y="29.5" width="5.5" height="5" rx="1.5" fill="#ffffff" fill-opacity="0.88"/>
      <rect x="29.5" y="29.5" width="5.5" height="5" rx="1.5" fill="#f59e0b"/>
    `, '#94a3b8'),

    settings: () => squircle('#64748b', '#1e293b', `
      <path d="M24 12.2L26.2 15.1L29.8 14.6L30.8 18.1L34.3 19.2L33.7 22.8L36.5 25.1L34.1 27.9L34.9 31.4L31.4 32.5L30.2 35.9L26.6 35.2L24 37.8L21.4 35.2L17.8 35.9L16.6 32.5L13.1 31.4L13.9 27.9L11.5 25.1L14.3 22.8L13.7 19.2L17.2 18.1L18.2 14.6L21.8 15.1L24 12.2Z" fill="#e2e8f0" stroke="#ffffff" stroke-width="0.9"/>
      <circle cx="24" cy="25" r="5" fill="#334155" stroke="#ffffff" stroke-width="1.6"/>
    `, '#cbd5e1'),

    admin: () => squircle('#10b981', '#065f46', `
      <path d="M24 10.5L35 15V23.8C35 30.2 30.3 35.3 24 37.5C17.7 35.3 13 30.2 13 23.8V15L24 10.5Z" fill="#ffffff" fill-opacity="0.95"/>
      <path d="M19.2 24.2L22.6 27.6L29.2 20.6" stroke="#059669" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    `, '#6ee7b7'),

    viewer: () => squircle('#38bdf8', '#4f46e5', `
      <path d="M11 24C14.2 18.2 18.8 15.5 24 15.5C29.2 15.5 33.8 18.2 37 24C33.8 29.8 29.2 32.5 24 32.5C18.8 32.5 14.2 29.8 11 24Z" fill="#ffffff" fill-opacity="0.94"/>
      <circle cx="24" cy="24" r="4.5" fill="#4f46e5"/>
      <circle cx="25.5" cy="22.5" r="1.4" fill="#ffffff"/>
    `),

    lock: () => squircle('#f59e0b', '#b45309', `
      <path d="M18 22V17.5C18 14.2 20.7 11.5 24 11.5C27.3 11.5 30 14.2 30 17.5V22" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round"/>
      <rect x="14" y="21.5" width="20" height="15" rx="4" fill="#ffffff" fill-opacity="0.96"/>
      <circle cx="24" cy="28" r="2.2" fill="#b45309"/>
      <path d="M24 29.5V32.5" stroke="#b45309" stroke-width="2" stroke-linecap="round"/>
    `, '#fde68a'),

    archive: () => squircle('#fbbf24', '#b45309', `
      <rect x="11.5" y="11" width="25" height="26" rx="4.5" fill="#ffffff" fill-opacity="0.95"/>
      <rect x="21.2" y="11" width="5.6" height="26" fill="#fef3c7"/>
      <path d="M21.8 13.5H24.2V15.5H21.8ZM23.8 16.5H26.2V18.5H23.8ZM21.8 19.5H24.2V21.5H21.8ZM23.8 22.5H26.2V24.5H23.8Z" fill="#b45309"/>
      <rect x="20.6" y="25.8" width="6.8" height="7.4" rx="2.2" fill="#d97706"/>
      <circle cx="24" cy="30.6" r="1.4" fill="#ffffff"/>
    `, '#fef08a'),

    solitaire: () => squircle('#10b981', '#065f46', `
      <g transform="rotate(-10 21 25)">
        <rect x="10.5" y="12" width="16.5" height="23" rx="3" fill="#e2e8f0" stroke="#ffffff" stroke-width="0.9"/>
        <text x="18.7" y="27" text-anchor="middle" fill="#dc2626" font-size="11.5" font-weight="800" font-family="system-ui,sans-serif">♥</text>
      </g>
      <g transform="rotate(8 28 24)">
        <rect x="19.5" y="11.5" width="17" height="24" rx="3.2" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.8"/>
        <text x="23" y="18.5" fill="#0f172a" font-size="6.2" font-weight="800" font-family="system-ui,sans-serif">A</text>
        <text x="28" y="27.5" text-anchor="middle" fill="#0f172a" font-size="11.5" font-weight="800" font-family="system-ui,sans-serif">♠</text>
      </g>
    `, '#6ee7b7'),

    photos: () => squircle('#ffffff', '#e2e8f0', `
      <g opacity="0.92">
        <rect x="20.5" y="9.5" width="7" height="13" rx="3.5" fill="#f97316"/>
        <rect x="20.5" y="25.5" width="7" height="13" rx="3.5" fill="#3b82f6"/>
        <rect x="9.5" y="20.5" width="13" height="7" rx="3.5" fill="#ec4899"/>
        <rect x="25.5" y="20.5" width="13" height="7" rx="3.5" fill="#22c55e"/>
        <rect x="20.5" y="9.5" width="7" height="13" rx="3.5" fill="#facc15" transform="rotate(45 24 24)"/>
        <rect x="20.5" y="25.5" width="7" height="13" rx="3.5" fill="#a855f7" transform="rotate(45 24 24)"/>
        <rect x="9.5" y="20.5" width="13" height="7" rx="3.5" fill="#ef4444" transform="rotate(45 24 24)"/>
        <rect x="25.5" y="20.5" width="13" height="7" rx="3.5" fill="#06b6d4" transform="rotate(45 24 24)"/>
      </g>
      <circle cx="24" cy="24" r="3.4" fill="#ffffff"/>
    `, '#bae6fd'),

    mines: () => squircle('#f43f5e', '#881337', `
      <g stroke="#ffffff" stroke-width="2.6" stroke-linecap="round">
        <line x1="24" y1="10.5" x2="24" y2="37.5"/>
        <line x1="10.5" y1="24" x2="37.5" y2="24"/>
        <line x1="14.5" y1="14.5" x2="33.5" y2="33.5"/>
        <line x1="33.5" y1="14.5" x2="14.5" y2="33.5"/>
      </g>
      <circle cx="24" cy="24" r="9.4" fill="#0f172a" stroke="#ffffff" stroke-width="1.6"/>
      <circle cx="20.6" cy="20.6" r="2.7" fill="#ffffff" fill-opacity="0.88"/>
      <circle cx="34.2" cy="13.8" r="3.4" fill="#fde047"/>
    `, '#fda4af'),

    store: () => squircle('#38bdf8', '#4f46e5', `
      <path d="M13 18.5C13 17.1 14.1 16 15.5 16H32.5C33.9 16 35 17.1 35 18.5L36.5 34.5C36.6 36.2 35.3 37.6 33.6 37.6H14.4C12.7 37.6 11.4 36.2 11.5 34.5L13 18.5Z" fill="#ffffff" fill-opacity="0.95"/>
      <path d="M18.5 17V14.5C18.5 11.5 21 9.2 24 9.2C27 9.2 29.5 11.5 29.5 14.5V17" stroke="#ffffff" stroke-width="2.7" stroke-linecap="round"/>
      <path d="M24 21.5L29 32.5M24 21.5L19 32.5M20.7 29.2H27.3" stroke="#4f46e5" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="33.5" cy="15.5" r="3.2" fill="#34d399" stroke="#ffffff" stroke-width="1.4"/>
    `, '#bae6fd'),

    ai: () => squircle('#a855f7', '#2563eb', `
      <path d="M24 9.5L27.4 20.6L38.5 24L27.4 27.4L24 38.5L20.6 27.4L9.5 24L20.6 20.6Z" fill="#ffffff" fill-opacity="0.96"/>
      <path d="M34.5 11.2L35.7 14.3L38.8 15.5L35.7 16.7L34.5 19.8L33.3 16.7L30.2 15.5L33.3 14.3Z" fill="#fde047"/>
      <circle cx="14.5" cy="33.5" r="2.2" fill="#67e8f9"/>
    `, '#e9d5ff')
  };

  function renderAppIcon(key, size = 'md') {
    const fn = APP_BUILDERS[key] || APP_BUILDERS.isrbox;
    return `<span class="isr-app-ico isr-sz-${size}" data-ico-key="${key}">${fn()}</span>`;
  }

  function fileSvg(color1, color2, badgeText, glyphSvg) {
    const id = 'isrf_' + (++_gid);
    return `<span class="isr-ficon"><svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="5" y1="3" x2="27" y2="29" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${color1}"/><stop offset="100%" stop-color="${color2}"/></linearGradient></defs>
      <path d="M7 4.5C7 3.4 7.9 2.5 9 2.5H19.5L25.5 8.5V27.5C25.5 28.6 24.6 29.5 23.5 29.5H9C7.9 29.5 7 28.6 7 27.5V4.5Z" fill="url(#${id})"/>
      <path d="M19.5 2.5V8.5H25.5" fill="#ffffff" fill-opacity="0.38"/>
      ${glyphSvg || ''}
      ${badgeText ? `<rect x="8.5" y="18.5" width="15" height="7.5" rx="2" fill="#0f172a" fill-opacity="0.34"/><text x="16" y="24.2" text-anchor="middle" fill="#ffffff" font-size="6.4" font-weight="800" font-family="system-ui,sans-serif">${badgeText}</text>` : ''}
    </svg></span>`;
  }

  function folderSvg() {
    const id = 'isrf_' + (++_gid);
    return `<span class="isr-ficon"><svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="4" y1="6" x2="28" y2="27" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#fcd34d"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient></defs>
      <path d="M3.5 8.5C3.5 6.8 4.8 5.5 6.5 5.5H12.2C13 5.5 13.7 5.9 14.2 6.5L15.8 8.3H25.5C27.2 8.3 28.5 9.6 28.5 11.3V24C28.5 25.7 27.2 27 25.5 27H6.5C4.8 27 3.5 25.7 3.5 24V8.5Z" fill="#d97706"/>
      <path d="M3.5 11.5C3.5 10.1 4.6 9 6 9H26C27.4 9 28.5 10.1 28.5 11.5V24C28.5 25.7 27.2 27 25.5 27H6.5C4.8 27 3.5 25.7 3.5 24V11.5Z" fill="url(#${id})"/>
      <rect x="7" y="12.5" width="18" height="1.6" rx="0.8" fill="#ffffff" fill-opacity="0.5"/>
    </svg></span>`;
  }

  function renderFileIcon(name, isDir) {
    if (isDir) return folderSvg();
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return fileSvg('#f87171', '#b91c1c', 'PDF');
    if (ext === 'epub') return fileSvg('#c084fc', '#7e22ce', 'EPUB');
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'heic'].includes(ext)) {
      return fileSvg('#fb7185', '#db2777', 'IMG', '<circle cx="13" cy="12" r="2" fill="#fde047"/><path d="M9.5 17L13.5 13.5L16.5 16L19.5 12.8L23 17H9.5Z" fill="#ffffff" fill-opacity="0.9"/>');
    }
    if (['mp4', 'mkv', 'avi', 'mov', 'webm', 'm4v'].includes(ext)) {
      return fileSvg('#818cf8', '#4338ca', 'VID', '<path d="M13.5 10.5L20.5 14L13.5 17.5V10.5Z" fill="#ffffff"/>');
    }
    if (['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'].includes(ext)) {
      return fileSvg('#2dd4bf', '#0f766e', 'MP3', '<path d="M15 16.5V10.5L20.5 9.5V15.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/><circle cx="13.5" cy="16.5" r="1.8" fill="#ffffff"/><circle cx="19" cy="15.5" r="1.8" fill="#ffffff"/>');
    }
    if (['zip', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', '7z', 'rar', 'xz', 'txz', 'zst', 'tzst', 'cbz', 'cbr', 'jar'].includes(ext)) {
      return fileSvg('#fbbf24', '#b45309', ext.toUpperCase().slice(0, 4), '<path d="M15 6H17V9H15ZM15 11H17V14H15ZM14 15H18V17H14Z" fill="#ffffff" fill-opacity="0.9"/>');
    }
    if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) return fileSvg('#60a5fa', '#1d4ed8', 'DOC');
    if (['xls', 'xlsx', 'ods', 'csv'].includes(ext)) return fileSvg('#34d399', '#047857', 'XLS');
    if (['ppt', 'pptx', 'odp'].includes(ext)) return fileSvg('#fb923c', '#c2410c', 'PPT');
    if (['txt', 'md', 'json', 'js', 'ts', 'py', 'php', 'html', 'css', 'sh', 'xml', 'yml', 'yaml', 'ini', 'conf', 'log'].includes(ext)) {
      return fileSvg('#94a3b8', '#475569', ext.toUpperCase().slice(0, 4), '<path d="M10.5 11.5H18.5M10.5 14.8H21.5" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round"/>');
    }
    return fileSvg('#94a3b8', '#64748b', '', '<path d="M10.5 12H18.5M10.5 16H21.5M10.5 20H18.5" stroke="#ffffff" stroke-width="1.7" stroke-linecap="round" stroke-opacity="0.85"/>');
  }

  function hydrateIsrIcons(root = document) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('[data-app-icon]').forEach(el => {
      const key = el.getAttribute('data-app-icon');
      const sz = el.getAttribute('data-icon-size') || 'lg';
      el.innerHTML = renderAppIcon(key, sz);
    });
    if (root === document) {
      document.querySelectorAll('template').forEach(tpl => {
        if (tpl.content) hydrateIsrIcons(tpl.content);
      });
    }
  }

  window.IsrIcons = {
    app: renderAppIcon,
    file: renderFileIcon,
    hydrate: hydrateIsrIcons,
    hasApp: (k) => Boolean(APP_BUILDERS[k])
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => hydrateIsrIcons());
  } else {
    hydrateIsrIcons();
  }
})();
