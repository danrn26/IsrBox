/* Shared utilities for Notepad Pro & EPUB Studio */
(function () {
  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'en'));
    if (l === 'fr') return fr;
    if (l === 'es') return es || en;
    return en;
  }

  window.isEpubFile = function (name) {
    return /\.epub$/i.test(String(name || ''));
  };

  function isSafeCoverUri(uri) {
    return /^data:image\/(?:jpeg|jpg|png|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(uri || '').trim());
  }

  function sanitizeCss(rawCss) {
    let s = String(rawCss || '');
    // Neutralize any HTML tag breakout (<style> / </style>), remote url(), and dangerous CSS directives
    s = s.replace(/</g, '\\3c ').replace(/-->/g, '');
    s = s.replace(/@import\b[^;\n]*;?/gi, '');
    s = s.replace(/expression\s*\(/gi, 'blocked(');
    s = s.replace(/-moz-binding\s*:/gi, 'x-blocked:');
    s = s.replace(/\bbehavior\s*:/gi, 'x-blocked:');
    s = s.replace(/url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (_, q, inner) => {
      const v = String(inner || '').trim();
      if (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(v)) {
        return `url(${q}${v}${q})`;
      }
      return 'url(about:invalid)';
    });
    return s;
  }

  const SAFE_HTML_TAGS = new Set([
    'A', 'ABBR', 'ADDRESS', 'ARTICLE', 'ASIDE', 'B', 'BDI', 'BDO', 'BIG', 'BLOCKQUOTE', 'BR',
    'CAPTION', 'CENTER', 'CITE', 'CODE', 'COL', 'COLGROUP', 'DD', 'DEL', 'DETAILS', 'DFN',
    'DIV', 'DL', 'DT', 'EM', 'FIGCAPTION', 'FIGURE', 'FONT', 'FOOTER', 'H1', 'H2', 'H3',
    'H4', 'H5', 'H6', 'HEADER', 'HR', 'I', 'IMG', 'INS', 'KBD', 'LI', 'MAIN', 'MARK', 'NAV',
    'OL', 'P', 'PRE', 'Q', 'S', 'SAMP', 'SECTION', 'SMALL', 'SPAN', 'STRIKE', 'STRONG',
    'SUB', 'SUMMARY', 'SUP', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TIME', 'TR',
    'TT', 'U', 'UL', 'VAR', 'WBR'
  ]);

  const SAFE_HTML_ATTRS = new Set([
    'id', 'epub:type', 'href', 'src', 'alt', 'title', 'class', 'style', 'width', 'height', 'colspan', 'rowspan',
    'align', 'valign', 'border', 'cellpadding', 'cellspacing', 'bgcolor', 'color', 'face',
    'size', 'dir', 'lang', 'start', 'type', 'target', 'rel'
  ]);

  const SAFE_EDITOR_CLASSES = new Set([
    'callout', 'epigraph', 'dropcap', 'page-break', 'footnote', 'note', 'quote', 'caption', 'center', 'dedication'
  ]);

  const SAFE_CSS_PROPS = new Set([
    'color', 'background-color', 'font', 'font-family', 'font-size', 'font-weight',
    'font-style', 'font-variant', 'line-height', 'letter-spacing', 'word-spacing',
    'text-align', 'text-decoration', 'text-indent', 'text-transform', 'white-space',
    'direction', 'unicode-bidi',
    'word-wrap', 'overflow-wrap', 'word-break', 'vertical-align',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border', 'border-top', 'border-right', 'border-bottom', 'border-left',
    'border-color', 'border-style', 'border-width', 'border-radius', 'border-collapse',
    'width', 'max-width', 'min-width', 'height', 'max-height', 'display',
    'list-style', 'list-style-type', 'float', 'clear', 'box-sizing'
  ]);

  function sanitizeInlineStyle(rawStyle) {
    const out = [];
    for (const decl of String(rawStyle || '').split(';')) {
      const idx = decl.indexOf(':');
      if (idx === -1) continue;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      const val = decl.slice(idx + 1).trim();
      if (!SAFE_CSS_PROPS.has(prop) || !val) continue;
      const vLow = val.replace(/\/\*[\s\S]*?\*\//g, '').toLowerCase();
      if (/url\s*\(|expression\s*\(|@import|javascript:|vbscript:|behavior|-moz-binding|fixed|sticky/i.test(vLow)) {
        continue;
      }
      if (prop === 'display' && !/^(?:block|inline|inline-block|table|table-row|table-cell|list-item|flex|none)$/i.test(vLow)) {
        continue;
      }
      out.push(`${prop}: ${val}`);
    }
    return out.join('; ');
  }

  function sanitizeHtml(rawHtml) {
    try {
      const doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
      doc.querySelectorAll('script,iframe,object,embed,applet,form,meta,base,link,style,svg,math,template,noscript,textarea,title,xmp,audio,video,source,track').forEach(el => el.remove());

      const walk = (parent) => {
        for (const node of Array.from(parent.childNodes)) {
          if (node.nodeType === 8) { // comment
            node.remove();
            continue;
          }
          if (node.nodeType !== 1) continue;
          const tag = node.tagName.toUpperCase();
          if (!SAFE_HTML_TAGS.has(tag)) {
            walk(node);
            while (node.firstChild) parent.insertBefore(node.firstChild, node);
            node.remove();
            continue;
          }
          for (const attr of Array.from(node.attributes)) {
            const n = attr.name.toLowerCase();
            if (!SAFE_HTML_ATTRS.has(n)) {
              node.removeAttribute(attr.name);
              continue;
            }
            if (n === 'id') {
              const cleanId = String(attr.value || '').replace(/[^a-zA-Z0-9_-]/g, '');
              if (cleanId) node.setAttribute('id', cleanId.startsWith('ed-') ? cleanId : ('ed-' + cleanId));
              else node.removeAttribute('id');
            } else if (n === 'class') {
              const kept = String(attr.value || '').split(/\s+/).filter(c => SAFE_EDITOR_CLASSES.has(c.toLowerCase()));
              if (kept.length) node.setAttribute('class', kept.join(' '));
              else node.removeAttribute('class');
            } else if (n === 'style') {
              const cleanStyle = sanitizeInlineStyle(attr.value);
              if (cleanStyle) node.setAttribute('style', cleanStyle);
              else node.removeAttribute('style');
            } else if (n === 'href') {
              if (tag !== 'A') { node.removeAttribute(attr.name); continue; }
              const rawV = String(attr.value || '').trim();
              const normV = rawV.replace(/[\x00-\x20]+/g, '').toLowerCase();
              const isSafeUrl = /^(?:https?:\/\/|mailto:|#)/i.test(normV);
              const isSafeEpubLink = /^chap_\d+\.xhtml(?:#[a-z0-9_-]+)?$/i.test(normV);
              if (!isSafeUrl && !isSafeEpubLink) node.removeAttribute(attr.name);
              else {
                node.setAttribute('target', '_blank');
                node.setAttribute('rel', 'noopener noreferrer');
              }
            } else if (n === 'src') {
              if (tag !== 'IMG') { node.removeAttribute(attr.name); continue; }
              const rawV = String(attr.value || '').trim();
              const normV = rawV.replace(/[\x00-\x20]+/g, '').toLowerCase();
              const isSafeDataImg = /^data:image\/(?:jpeg|jpg|png|gif|webp);base64,/i.test(normV);
              if (!isSafeDataImg) {
                node.removeAttribute(attr.name);
              } else {
                node.setAttribute('referrerpolicy', 'no-referrer');
              }
            } else if (n === 'target') {
              node.setAttribute('target', '_blank');
              node.setAttribute('rel', 'noopener noreferrer');
            }
          }
          walk(node);
        }
      };

      walk(doc.body);
      return doc.body.innerHTML;
    } catch (e) {
      return escHtml(rawHtml || '');
    }
  }

  function stripHtmlToText(h) {
    return String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function htmlToMarkdown(html) {
    let s = String(html || '');
    s = s.replace(/<h1[^>]*>(.*?)<\/h1>/gis, '\n# $1\n\n');
    s = s.replace(/<h2[^>]*>(.*?)<\/h2>/gis, '\n## $1\n\n');
    s = s.replace(/<h3[^>]*>(.*?)<\/h3>/gis, '\n### $1\n\n');
    s = s.replace(/<h4[^>]*>(.*?)<\/h4>/gis, '\n#### $1\n\n');
    s = s.replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '\n```\n$1\n```\n\n');
    s = s.replace(/<code[^>]*>(.*?)<\/code>/gis, '`$1`');
    s = s.replace(/<blockquote[^>]*>(.*?)<\/blockquote>/gis, '\n> $1\n\n');
    s = s.replace(/<(strong|b)[^>]*>(.*?)<\/\1>/gis, '**$2**');
    s = s.replace(/<(em|i)[^>]*>(.*?)<\/\1>/gis, '*$2*');
    s = s.replace(/<(s|del|strike)[^>]*>(.*?)<\/\1>/gis, '~~$2~~');
    s = s.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gis, '[$2]($1)');
    s = s.replace(/<li[^>]*>(.*?)<\/li>/gis, '- $1\n');
    s = s.replace(/<hr[^>]*\/?>/gi, '\n---\n\n');
    s = s.replace(/<br[^>]*\/?>/gi, '\n');
    s = s.replace(/<\/p>/gi, '\n\n');
    s = s.replace(/<[^>]+>/g, '');
    const tmp = document.createElement('textarea');
    tmp.innerHTML = s;
    return tmp.value.replace(/\n{3,}/g, '\n\n').trim();
  }

  function formatInlineMd(text) {
    let s = escHtml(text);
    // Inline code first (placeholder to avoid formatting inside backticks)
    const codeSpans = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => {
      codeSpans.push(`<code>${c}</code>`);
      return `\x00C${codeSpans.length - 1}\x00`;
    });
    // Links [label](url) — allow http/https/mailto/#
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, lbl, url) => {
      const clean = url.replace(/&amp;/g, '&').trim();
      if (/^(?:https?:\/\/|mailto:|#)/i.test(clean)) {
        return `<a href="${escHtml(clean)}" target="_blank" rel="noopener">${lbl}</a>`;
      }
      return lbl;
    });
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/(^|[^a-zA-Z0-9])_([^_]+)_(?=[^a-zA-Z0-9]|$)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\x00C(\d+)\x00/g, (_, idx) => codeSpans[Number(idx)] || '');
    return s;
  }

  function markdownToHtml(mdText) {
    const lines = String(mdText || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      const fence = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);
      if (fence) {
        const lang = escHtml(fence[1] || '');
        const buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++; // skip closing fence
        out.push(`<pre><code class="lang-${lang}">${escHtml(buf.join('\n'))}</code></pre>`);
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
        out.push('<hr/>');
        i++;
        continue;
      }

      // Headings
      const hm = line.match(/^(#{1,6})\s+(.+)$/);
      if (hm) {
        const lvl = hm[1].length;
        const rawT = hm[2].replace(/\s+#+\s*$/, '').trim();
        const slug = rawT.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/gi, '-').replace(/^-|-$/g, '') || ('h-' + i);
        out.push(`<h${lvl} id="${escHtml(slug)}">${formatInlineMd(rawT)}</h${lvl}>`);
        i++;
        continue;
      }

      // Markdown table
      if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
        const splitRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const headers = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        let thtml = '<table><thead><tr>' + headers.map(h => `<th>${formatInlineMd(h)}</th>`).join('') + '</tr></thead><tbody>';
        rows.forEach(r => {
          thtml += '<tr>' + headers.map((_, ci) => `<td>${formatInlineMd(r[ci] || '')}</td>`).join('') + '</tr>';
        });
        thtml += '</tbody></table>';
        out.push(thtml);
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const qbuf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qbuf.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(`<blockquote><p>${qbuf.map(formatInlineMd).join('<br/>')}</p></blockquote>`);
        continue;
      }

      // Unordered / Task list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const rawItem = lines[i].replace(/^\s*[-*+]\s+/, '');
          const tm = rawItem.match(/^\[([ xX])\]\s+(.*)$/);
          if (tm) {
            const chk = tm[1].toLowerCase() === 'x';
            items.push(`<li style="list-style:none">${chk ? '☑️' : '⬜'} ${formatInlineMd(tm[2])}</li>`);
          } else {
            items.push(`<li>${formatInlineMd(rawItem)}</li>`);
          }
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${formatInlineMd(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      // Paragraph
      const pbuf = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(?:```|#{1,6}\s|\s*>\s?|\s*[-*+]\s+|\s*\d+\.\s+|\s*(?:---+|\*\*\*+|___+)\s*$)/.test(lines[i])
      ) {
        pbuf.push(lines[i]);
        i++;
      }
      out.push(`<p>${pbuf.map(formatInlineMd).join('<br/>')}</p>`);
    }

    return out.join('\n');
  }

  function suggestUniqueFilename(fname, existingSet) {
    const dot = fname.lastIndexOf('.');
    const base = dot > 0 ? fname.slice(0, dot) : fname;
    const ext = dot > 0 ? fname.slice(dot) : '';
    const cleanBase = base.replace(/\s*\(\d+\)$/, '');
    let n = 1;
    let cand = `${cleanBase} (${n})${ext}`;
    while (existingSet.has(cand.toLowerCase())) {
      n++;
      cand = `${cleanBase} (${n})${ext}`;
    }
    return cand;
  }

  function openServerFileModal(opts) {
    const mode = opts.mode === 'open' ? 'open' : 'save';
    const modalId = 'ed-server-file-modal';
    const oldModal = document.getElementById(modalId);
    if (oldModal) oldModal.remove();

    const defaultExt = opts.defaultExt || '.txt';
    const forceExt = opts.forceExt || '';
    const filterFn = typeof opts.filterFn === 'function' ? opts.filterFn : null;
    const title = opts.title || (mode === 'open'
      ? ('📂 ' + tr('Open file from server', 'Ouvrir un fichier du serveur'))
      : ('💾 ' + tr('Save file', 'Enregistrer le fichier')));

    const modal = document.createElement('div');
    modal.id = modalId;
    modal.className = 'win-modal-bg';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:580px">
        <h3>${escHtml(title)}</h3>
        <div class="act-row" style="margin-bottom:8px">
          <select id="ed-fm-share" style="flex:1"></select>
          <button type="button" class="btn-win sec" id="ed-fm-up" title="${tr('Parent folder', 'Dossier parent')}">⬆️</button>
          ${mode === 'save' ? `<button type="button" class="btn-win sec" id="ed-fm-mkdir" title="${tr('New folder', 'Nouveau dossier')}">➕ ${tr('Folder', 'Dossier')}</button>` : ''}
        </div>
        <div class="act-row" style="margin-bottom:6px;justify-content:space-between;gap:8px">
          <div style="font-size:.8rem;color:var(--win-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${tr('Location:', 'Emplacement :')} <strong id="ed-fm-curpath" style="color:var(--win-text)">/</strong>
          </div>
          <input type="text" id="ed-fm-filter" placeholder="🔍 ${tr('Filter...', 'Filtrer...')}" style="width:165px;padding:3px 8px;font-size:.78rem">
        </div>
        <div id="ed-fm-list" class="np-open-list" style="max-height:260px;margin-bottom:10px"></div>
        ${mode === 'save' ? `
          <div style="margin-bottom:8px">
            <small style="color:var(--win-muted)">${tr('File name', 'Nom du fichier')}</small>
            <input type="text" id="ed-fm-fname" placeholder="${escHtml(opts.placeholder || ('file' + defaultExt))}" required>
          </div>
          <div id="ed-fm-warn" style="display:none;margin-bottom:10px;padding:8px 10px;border-radius:6px;background:rgba(245,158,11,0.18);border:1px solid #f59e0b;color:#fcd34d;font-size:.82rem"></div>
        ` : ''}
        <div class="act-row" style="justify-content:flex-end">
          <button type="button" class="btn-win sec" id="ed-fm-cancel">${tr('Cancel', 'Annuler')}</button>
          ${mode === 'save' ? `<button type="button" class="btn-win" id="ed-fm-ok">💾 ${tr('Save here', 'Enregistrer ici')}</button>` : ''}
        </div>
      </div>
    `;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    document.body.appendChild(modal);

    const selShare = modal.querySelector('#ed-fm-share');
    const curPathLbl = modal.querySelector('#ed-fm-curpath');
    const filterInp = modal.querySelector('#ed-fm-filter');
    const listEl = modal.querySelector('#ed-fm-list');
    const fnameInp = modal.querySelector('#ed-fm-fname');
    const warnEl = modal.querySelector('#ed-fm-warn');

    const shares = (typeof INITIAL_FDATA !== 'undefined' && INITIAL_FDATA && INITIAL_FDATA.shares && INITIAL_FDATA.shares.length)
      ? INITIAL_FDATA.shares
      : [{ key: 'home', label: 'Home' }, { key: 'public', label: 'Public' }];
    selShare.innerHTML = shares.map(s => `<option value="${escHtml(s.key)}">${escHtml(s.label)}</option>`).join('');

    let browseShare = opts.initialShare || 'home';
    const initRel = String(opts.initialRel || '').trim();
    const slashIdx = initRel.lastIndexOf('/');
    let browseDir = slashIdx >= 0 ? initRel.slice(0, slashIdx) : '';
    const initName = slashIdx >= 0 ? initRel.slice(slashIdx + 1) : (initRel || ('untitled' + defaultExt));
    let existingFiles = new Set();
    let cachedEntries = [];

    selShare.value = browseShare;
    if (fnameInp) fnameInp.value = initName;

    function renderEntries() {
      const q = (filterInp.value || '').trim().toLowerCase();
      listEl.innerHTML = '';
      const dirs = cachedEntries.filter(e => e.is_dir && (!q || e.name.toLowerCase().includes(q)));
      const files = cachedEntries.filter(e => !e.is_dir && (!q || e.name.toLowerCase().includes(q)));

      if (!dirs.length && !files.length) {
        listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('Empty folder', 'Dossier vide')}</div>`;
        return;
      }

      dirs.forEach(d => {
        const row = document.createElement('div');
        row.className = 'np-open-row';
        row.innerHTML = `<span>📁 ${escHtml(d.name)}</span><small style="color:var(--win-muted)">${tr('Open →', 'Ouvrir →')}</small>`;
        row.onclick = () => loadDir(browseShare, d.rel);
        listEl.appendChild(row);
      });

      files.forEach(f => {
        const matches = !filterFn || filterFn(f.name);
        if (mode === 'open' && !matches) return;
        const row = document.createElement('div');
        row.className = 'np-open-row';
        const ico = typeof getFileIcon === 'function' ? getFileIcon(f.name, false) : '📄';
        if (mode === 'open') {
          const sz = typeof formatBytes === 'function' ? formatBytes(f.size || 0) : '';
          row.innerHTML = `<span>${ico} ${escHtml(f.name)}</span><small style="color:var(--win-muted)">${escHtml(sz)}</small>`;
          row.onclick = async () => {
            modal.remove();
            if (typeof opts.onConfirm === 'function') await opts.onConfirm(browseShare, f.rel, f.name);
          };
        } else {
          row.style.opacity = '0.7';
          row.innerHTML = `<span>${ico} ${escHtml(f.name)}</span><small style="color:var(--win-muted)">${tr('existing', 'existant')}</small>`;
          row.onclick = () => {
            if (fnameInp) { fnameInp.value = f.name; fnameInp.focus(); }
          };
        }
        listEl.appendChild(row);
      });

      if (!listEl.hasChildNodes()) {
        listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('No matching files in this folder', 'Aucun fichier correspondant dans ce dossier')}</div>`;
      }
    }

    async function loadDir(sh, dir) {
      browseShare = sh;
      browseDir = dir;
      curPathLbl.textContent = `${sh} / ${dir}`;
      listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('Loading...', 'Chargement...')}</div>`;
      if (warnEl) warnEl.style.display = 'none';
      try {
        const r = await fetch(`/?ajax_list=1&share=${encodeURIComponent(sh)}&path=${encodeURIComponent(dir)}`);
        const j = await r.json();
        if (!j.ok) {
          listEl.innerHTML = `<div style="padding:10px;color:var(--danger)">${escHtml(j.error || tr('Error', 'Erreur'))}</div>`;
          return;
        }
        cachedEntries = j.entries || [];
        existingFiles = new Set(cachedEntries.filter(e => !e.is_dir).map(e => String(e.name).toLowerCase()));
        renderEntries();
      } catch (e) {
        listEl.innerHTML = `<div style="padding:10px;color:var(--danger)">${tr('Network error', 'Erreur réseau')}</div>`;
      }
    }

    selShare.onchange = () => loadDir(selShare.value, '');
    filterInp.oninput = renderEntries;
    modal.querySelector('#ed-fm-up').onclick = () => {
      if (!browseDir) return;
      const p = browseDir.split('/');
      p.pop();
      loadDir(browseShare, p.join('/'));
    };

    const mkdirBtn = modal.querySelector('#ed-fm-mkdir');
    if (mkdirBtn) {
      mkdirBtn.onclick = async () => {
        const dname = prompt(tr('New folder name:', 'Nom du nouveau dossier :'));
        if (!dname || !dname.trim()) return;
        const res = await postExplorerAction({ action: 'ajax_mkdir', share: browseShare, path: browseDir, folder_name: dname.trim() });
        if (!res.ok) { showAjaxError(res.error || tr('Folder creation error', 'Erreur création dossier')); return; }
        loadDir(browseShare, browseDir);
      };
    }

    modal.querySelector('#ed-fm-cancel').onclick = () => modal.remove();

    if (mode === 'save') {
      let overwriteConfirmedFor = '';
      const confirmSave = async () => {
        let fname = fnameInp.value.trim().replace(/[\\/]/g, '');
        if (!fname) { fnameInp.focus(); return; }
        if (forceExt && !fname.toLowerCase().endsWith(forceExt.toLowerCase())) {
          fname += forceExt;
        } else if (!fname.includes('.')) {
          fname += defaultExt;
        }
        fnameInp.value = fname;

        if (existingFiles.has(fname.toLowerCase()) && overwriteConfirmedFor !== fname.toLowerCase()) {
          const suggested = suggestUniqueFilename(fname, existingFiles);
          warnEl.textContent = tr(
            `⚠️ "${fname}" already exists here. Suggested name: "${suggested}" (or keep the original name and click Save again to overwrite).`,
            `⚠️ « ${fname} » existe déjà dans ce dossier. Nom proposé : « ${suggested} » (ou conservez le nom d'origine et cliquez à nouveau sur Enregistrer pour remplacer).`,
            `⚠️ «${fname}» ya existe en esta carpeta. Nombre sugerido: «${suggested}» (o mantén el nombre original y haz clic en Guardar de nuevo para sobrescribir).`
          );
          warnEl.style.display = 'block';
          overwriteConfirmedFor = fname.toLowerCase();
          fnameInp.value = suggested;
          fnameInp.focus();
          fnameInp.select();
          return;
        }

        const fullRel = browseDir ? `${browseDir}/${fname}` : fname;
        modal.remove();
        if (typeof opts.onConfirm === 'function') await opts.onConfirm(browseShare, fullRel, fname);
      };

      modal.querySelector('#ed-fm-ok').onclick = confirmSave;
      fnameInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmSave(); } };
    }

    modal.classList.add('open');
    loadDir(browseShare, browseDir);
    if (fnameInp) setTimeout(() => { fnameInp.focus(); fnameInp.select(); }, 60);
    else setTimeout(() => filterInp.focus(), 60);
  }

  window.EditorUtils = {
    t: tr,
    isSafeCoverUri,
    sanitizeCss,
    sanitizeHtml,
    stripHtmlToText,
    downloadBlob,
    htmlToMarkdown,
    markdownToHtml,
    suggestUniqueFilename,
    openServerFileModal
  };
})();
