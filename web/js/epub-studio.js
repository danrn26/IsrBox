/* Dedicated EPUB Studio Application — Ergonomic EPUB 3 Authoring & Publishing Suite */
(function () {
  const U = () => window.EditorUtils;
  const epT = (en, fr, es) => U().t(en, fr, es);

  const BASE_EDITORIAL_CSS = `
.scene-break { text-align: center; margin: 1.6em 0; letter-spacing: 0.45em; color: #666; }
.dropcap { float: left; font-size: 3.2em; line-height: 0.85; padding: 4px 8px 0 0; font-weight: 700; }
[dir="rtl"] .dropcap { float: right; padding: 4px 0 0 8px; }
.callout { border-left: 4px solid #3b82f6; background: #f3f6fb; padding: 0.9em 1.1em; margin: 1.2em 0; border-radius: 4px; }
[dir="rtl"] .callout { border-left: none; border-right: 4px solid #3b82f6; }
.epigraph { margin: 1.5em 2.2em; font-style: italic; text-align: right; color: #555; }
[dir="rtl"] .epigraph { text-align: left; }
figure { text-align: center; margin: 1.2em auto; }
figcaption { font-size: 0.86em; font-style: italic; color: #555; margin-top: 0.4em; }
aside[epub\\:type="footnote"], .footnote { font-size: 0.85em; border-top: 1px solid #d1d5db; padding-top: 0.5em; margin-top: 1.4em; color: #444; }
.page-break { page-break-before: always; break-before: page; }`;

  const CSS_PRESETS = {
    novel: `body { font-family: Georgia, "Times New Roman", serif; line-height: 1.72; margin: 1.4em; text-align: justify; }
h1, h2, h3 { font-family: Georgia, serif; text-align: center; margin: 1.5em 0 0.8em; page-break-after: avoid; }
p { text-indent: 1.4em; margin: 0.35em 0; }
blockquote { margin: 1em 2em; font-style: italic; color: #374151; }` + BASE_EDITORIAL_CSS,
    modern: `body { font-family: "Segoe UI", Arial, sans-serif; line-height: 1.65; margin: 1.2em; color: #1f2937; text-align: left; }
h1, h2, h3 { font-weight: 700; color: #111827; margin: 1.3em 0 0.5em; page-break-after: avoid; }
p { margin: 0.7em 0; text-indent: 0; }
blockquote { border-left: 3px solid #3b82f6; padding-left: 1em; color: #4b5563; }` + BASE_EDITORIAL_CSS,
    tech: `body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.6; margin: 1.2em; text-align: left; }
h1, h2, h3 { border-bottom: 1px solid #d1d5db; padding-bottom: 0.25em; page-break-after: avoid; }
p { margin: 0.65em 0; }
code, pre { font-family: Consolas, monospace; background: #f3f4f6; padding: 2px 5px; border-radius: 4px; }
pre { padding: 10px; overflow-x: auto; }` + BASE_EDITORIAL_CSS,
    poetry: `body { font-family: Georgia, "Palatino Linotype", serif; line-height: 1.85; margin: 1.8em; text-align: center; }
h1, h2 { font-weight: 400; letter-spacing: 0.08em; text-transform: uppercase; margin: 1.6em 0 1em; }
p { margin: 0.9em 0; text-indent: 0; }` + BASE_EDITORIAL_CSS,
    editorial: `body { font-family: "Palatino Linotype", Georgia, serif; line-height: 1.68; margin: 1.4em; text-align: justify; color: #1c1917; }
h1 { font-size: 1.9em; border-bottom: 2px solid #78716c; padding-bottom: 0.3em; margin: 1.4em 0 0.8em; }
h2 { font-size: 1.35em; color: #44403c; margin: 1.2em 0 0.5em; }
p { text-indent: 1.1em; margin: 0.45em 0; }` + BASE_EDITORIAL_CSS,
    rtl: `body { direction: rtl; font-family: "David Libre", "Frank Ruhl Libre", Georgia, serif; line-height: 1.8; margin: 1.4em; text-align: right; }
h1, h2, h3 { text-align: center; margin: 1.4em 0 0.7em; page-break-after: avoid; }
p { margin: 0.5em 0; }
blockquote { border-right: 3px solid #3b82f6; padding-right: 1em; margin: 1em 1.5em; font-style: italic; }` + BASE_EDITORIAL_CSS
  };

  function makeChapter(title, html, status = 'draft', note = '') {
    return {
      id: 'chap_' + Date.now() + '_' + Math.floor(Math.random() * 9999),
      title,
      html,
      status,
      note
    };
  }

  function getBookTemplates(userKey, langVal) {
    const today = new Date().toISOString().slice(0, 10);
    const yr = new Date().getFullYear();
    return {
      blank: () => ({
        metadata: { title: epT('Untitled Book', 'Livre sans titre', 'Libro sin título'), subtitle: '', author: userKey, language: langVal, direction: 'ltr', publisher: '', description: '', isbn: '', rights: '', subjects: '', pubdate: today, series: '', series_index: '' },
        chapters: [makeChapter(epT('Chapter 1', 'Chapitre 1', 'Capítulo 1'), `<h1>${epT('Chapter 1', 'Chapitre 1', 'Capítulo 1')}</h1><p></p>`)],
        css: CSS_PRESETS.novel,
        cover_b64: ''
      }),
      novel: () => ({
        metadata: { title: epT('My Novel', 'Mon Roman', 'Mi Novela'), subtitle: epT('A Novel', 'Roman', 'Novela'), author: userKey, language: langVal, direction: 'ltr', publisher: '', description: '', isbn: '', rights: `© ${yr} ${userKey}`, subjects: epT('Fiction, Novel', 'Fiction, Roman', 'Ficción, Novela'), pubdate: today, series: '', series_index: '' },
        chapters: [
          makeChapter(epT('Dedication', 'Dédicace', 'Dedicatoria'), `<p style="text-align:center;font-style:italic;margin-top:4em">${epT('For those who dream between the lines.', 'À celles et ceux qui rêvent entre les lignes.', 'Para quienes sueñan entre líneas.')}</p>`, 'done'),
          makeChapter(epT('Prologue', 'Prologue', 'Prólogo'), `<h1>${epT('Prologue', 'Prologue', 'Prólogo')}</h1><p>${epT('The rain had been falling since dawn...', 'La pluie tombait sans relâche depuis l\'aube...', 'La lluvia caía sin cesar desde el alba...')}</p>`, 'draft'),
          makeChapter(epT('Chapter 1', 'Chapitre 1', 'Capítulo 1'), `<h1>${epT('Chapter 1', 'Chapitre 1', 'Capítulo 1')}</h1><p>${epT('<span class="dropcap">I</span>t all began on an ordinary Tuesday.', '<span class="dropcap">I</span>l était une fois un mardi ordinaire.', '<span class="dropcap">T</span>odo comenzó un martes ordinario.')}</p>`, 'draft')
        ],
        css: CSS_PRESETS.novel,
        cover_b64: ''
      }),
      tech: () => ({
        metadata: { title: epT('Technical Guide', 'Guide Technique', 'Guía Técnica'), subtitle: epT('Practical Handbook', 'Manuel pratique', 'Manual práctico'), author: userKey, language: langVal, direction: 'ltr', publisher: '', description: '', isbn: '', rights: `© ${yr} ${userKey}`, subjects: epT('Technology, Guide', 'Technologie, Guide', 'Tecnología, Guía'), pubdate: today, series: '', series_index: '' },
        chapters: [
          makeChapter(epT('Preface', 'Préface', 'Prefacio'), `<h1>${epT('Preface', 'Préface', 'Prefacio')}</h1><p>${epT('Who this guide is for and how to read it.', 'À qui s\'adresse ce guide et comment l\'utiliser.', 'A quién va dirigida esta guía y cómo leerla.')}</p><aside class="callout"><p><strong>💡 ${epT('Tip', 'Astuce', 'Consejo')} :</strong> ${epT('Use the Insert menu to add callouts, code blocks and footnotes.', 'Utilisez le menu Insérer pour ajouter encadrés, code et notes.', 'Usa el menú Insertar para añadir recuadros, código y notas.')}</p></aside>`),
          makeChapter(epT('1. Getting Started', '1. Premiers pas', '1. Primeros pasos'), `<h1>${epT('1. Getting Started', '1. Premiers pas', '1. Primeros pasos')}</h1><h2>${epT('Installation', 'Installation', 'Instalación')}</h2><p>${epT('Step-by-step introduction.', 'Introduction étape par étape.', 'Introducción paso a paso.')}</p><pre><code># Example\necho "Hello EPUB 3"</code></pre>`),
          makeChapter(epT('2. Reference', '2. Référence', '2. Referencia'), `<h1>${epT('2. Reference', '2. Référence', '2. Referencia')}</h1><p></p>`)
        ],
        css: CSS_PRESETS.tech,
        cover_b64: ''
      }),
      poetry: () => ({
        metadata: { title: epT('Collected Poems', 'Recueil de Poèmes', 'Poemas Reunidos'), subtitle: '', author: userKey, language: langVal, direction: 'ltr', publisher: '', description: '', isbn: '', rights: `© ${yr} ${userKey}`, subjects: epT('Poetry', 'Poésie', 'Poesía'), pubdate: today, series: '', series_index: '' },
        chapters: [
          makeChapter(epT('I. Dawn', 'I. Aurore', 'I. Alba'), `<h1>${epT('I. Dawn', 'I. Aurore', 'I. Alba')}</h1><p>${epT('First light across the quiet hills,<br/>A silver breath upon the glass.', 'Première lueur sur les collines,<br/>Un souffle d\'argent sur la vitre.', 'Primera luz sobre las colinas,<br/>Un aliento de plata en el cristal.')}</p>`),
          makeChapter(epT('II. Dusk', 'II. Crépuscule', 'II. Crepúsculo'), `<h1>${epT('II. Dusk', 'II. Crépuscule', 'II. Crepúsculo')}</h1><p></p>`)
        ],
        css: CSS_PRESETS.poetry,
        cover_b64: ''
      }),
      rtl_book: () => ({
        metadata: { title: 'ספר חדש', subtitle: '', author: userKey, language: 'he', direction: 'rtl', publisher: '', description: '', isbn: '', rights: `© ${yr} ${userKey}`, subjects: '', pubdate: today, series: '', series_index: '' },
        chapters: [
          makeChapter('פרק ראשון', '<h1>פרק ראשון</h1><p>התחל לכתוב את הספר שלך כאן מימין לשמאל...</p>')
        ],
        css: CSS_PRESETS.rtl,
        cover_b64: ''
      })
    };
  }

  function getSpecialSectionTemplate(kind, meta) {
    const m = meta || {};
    const title = escHtml(m.title || epT('Book Title', 'Titre du livre', 'Título del libro'));
    const sub = m.subtitle ? `<p style="font-style:italic;font-size:1.1em">${escHtml(m.subtitle)}</p>` : '';
    const author = escHtml(m.author || '');
    const pub = escHtml(m.publisher || '');
    const rights = escHtml(m.rights || `© ${new Date().getFullYear()} ${m.author || ''}`);
    const isbn = m.isbn ? `<p>ISBN : ${escHtml(m.isbn)}</p>` : '';
    const map = {
      titlepage: {
        title: epT('Title Page', 'Page de titre', 'Portadilla'),
        pos: 'start',
        html: `<div style="text-align:center;margin-top:4em"><h1>${title}</h1>${sub}<p class="scene-break">* * *</p><p style="font-size:1.15em;font-weight:600;margin-top:2em">${author}</p>${pub ? `<p style="margin-top:3em;font-size:.9em;color:#666">${pub}</p>` : ''}</div>`
      },
      dedication: {
        title: epT('Dedication', 'Dédicace', 'Dedicatoria'),
        pos: 'start',
        html: `<p style="text-align:center;font-style:italic;margin-top:5em">${epT('To everyone who made this book possible.', 'À toutes les personnes qui ont rendu ce livre possible.', 'A todas las personas que hicieron posible este libro.')}</p>`
      },
      prologue: {
        title: epT('Prologue', 'Prologue', 'Prólogo'),
        pos: 'start',
        html: `<h1>${epT('Prologue', 'Prologue', 'Prólogo')}</h1><p></p>`
      },
      epilogue: {
        title: epT('Epilogue', 'Épilogue', 'Epílogo'),
        pos: 'end',
        html: `<h1>${epT('Epilogue', 'Épilogue', 'Epílogo')}</h1><p></p>`
      },
      acknowledgments: {
        title: epT('Acknowledgments', 'Remerciements', 'Agradecimientos'),
        pos: 'end',
        html: `<h1>${epT('Acknowledgments', 'Remerciements', 'Agradecimientos')}</h1><p>${epT('I would like to thank...', 'Je tiens à remercier chaleureusement...', 'Quiero agradecer especialmente a...')}</p>`
      },
      about_author: {
        title: epT('About the Author', 'À propos de l\'auteur', 'Sobre el autor'),
        pos: 'end',
        html: `<h1>${epT('About the Author', 'À propos de l\'auteur', 'Sobre el autor')}</h1><p><strong>${author || epT('The Author', 'L\'auteur', 'El autor')}</strong> ${epT('writes about...', 'est auteur de...', 'es autor de...')}</p>`
      },
      colophon: {
        title: epT('Copyright & Colophon', 'Mentions légales', 'Derechos y Colofón'),
        pos: 'end',
        html: `<div style="font-size:.88em;margin-top:3em"><h2>${title}</h2><p>${rights}</p>${isbn}<p>${epT('All rights reserved. No part of this publication may be reproduced without permission.', 'Tous droits réservés. Toute reproduction sans autorisation préalable est interdite.', 'Todos los derechos reservados. Queda prohibida la reproducción sin permiso.')}</p><p style="margin-top:1.5em;color:#666">${epT('Typeset with IsrBox EPUB Studio.', 'Composé avec IsrBox EPUB Studio.', 'Maquetado con IsrBox EPUB Studio.')}</p></div>`
      }
    };
    return map[kind] || null;
  }

  function generateCoverDataUrl(meta, themeKey) {
    const palettes = {
      navy: { bg1: '#0f172a', bg2: '#1e3a5f', accent: '#f59e0b', text: '#f8fafc', sub: '#cbd5e1' },
      ivory: { bg1: '#faf6ee', bg2: '#ebe1cf', accent: '#7c2d12', text: '#1c1917', sub: '#57534e' },
      emerald: { bg1: '#064e3b', bg2: '#065f46', accent: '#6ee7b7', text: '#ecfdf5', sub: '#a7f3d0' },
      burgundy: { bg1: '#4c0519', bg2: '#881337', accent: '#fda4af', text: '#fff1f2', sub: '#fecdd3' },
      ocean: { bg1: '#0c4a6e', bg2: '#0369a1', accent: '#7dd3fc', text: '#f0f9ff', sub: '#bae6fd' },
      terracotta: { bg1: '#7c2d12', bg2: '#c2410c', accent: '#fed7aa', text: '#fff7ed', sub: '#ffedd5' },
      minimal: { bg1: '#18181b', bg2: '#27272a', accent: '#60cdff', text: '#fafafa', sub: '#a1a1aa' }
    };
    const p = palettes[themeKey] || palettes.navy;
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const grad = ctx.createLinearGradient(0, 0, 800, 1200);
    grad.addColorStop(0, p.bg1);
    grad.addColorStop(1, p.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 800, 1200);

    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 48, 704, 1104);
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5;
    ctx.strokeRect(64, 64, 672, 1072);
    ctx.globalAlpha = 1;

    function drawWrapped(text, cx, y, maxW, lineH, font, color) {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      const words = String(text || '').trim().split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      words.forEach(w => {
        const test = cur ? (cur + ' ' + w) : w;
        if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; }
        else cur = test;
      });
      if (cur) lines.push(cur);
      lines.slice(0, 5).forEach((ln, idx) => ctx.fillText(ln, cx, y + idx * lineH));
      return y + lines.slice(0, 5).length * lineH;
    }

    if (meta.series) {
      const sLbl = meta.series_index ? `${meta.series.toUpperCase()} — #${meta.series_index}` : meta.series.toUpperCase();
      drawWrapped(sLbl, 400, 150, 600, 32, '600 22px "Segoe UI", sans-serif', p.accent);
    }
    const afterTitle = drawWrapped(meta.title || 'Untitled Book', 400, 380, 600, 74, 'bold 62px Georgia, serif', p.text);
    ctx.fillStyle = p.accent;
    ctx.fillRect(320, afterTitle + 18, 160, 4);
    if (meta.subtitle) {
      drawWrapped(meta.subtitle, 400, afterTitle + 78, 580, 40, 'italic 30px Georgia, serif', p.sub);
    }
    drawWrapped(meta.author || '', 400, 1010, 600, 44, '600 34px "Segoe UI", sans-serif', p.text);
    if (meta.publisher) {
      drawWrapped(meta.publisher.toUpperCase(), 400, 1095, 580, 28, '500 18px "Segoe UI", sans-serif', p.sub);
    }
    return canvas.toDataURL('image/png');
  }

  function applySmartTypography(htmlStr, lang) {
    try {
      const doc = new DOMParser().parseFromString(String(htmlStr || ''), 'text/html');
      const isFr = String(lang || '').toLowerCase().startsWith('fr');
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null);
      const nodes = [];
      let n;
      while ((n = walker.nextNode())) {
        const pTag = n.parentElement ? n.parentElement.tagName : '';
        if (pTag !== 'CODE' && pTag !== 'PRE') nodes.push(n);
      }
      nodes.forEach(tn => {
        let s = tn.nodeValue || '';
        s = s.replace(/\.\.\./g, '…');
        s = s.replace(/--/g, '—');
        if (isFr) {
          s = s.replace(/"([^"]+)"/g, '«\u00A0$1\u00A0»');
          s = s.replace(/\s+([;:!?»])/g, '\u00A0$1');
          s = s.replace(/([«])\s+/g, '$1\u00A0');
          s = s.replace(/([a-zA-ZÀ-ÿ])'([a-zA-ZÀ-ÿ])/g, '$1’$2');
        } else {
          s = s.replace(/"([^"]+)"/g, '“$1”');
          s = s.replace(/([a-zA-Z])'([a-zA-Z])/g, '$1’$2');
        }
        tn.nodeValue = s;
      });
      return doc.body.innerHTML;
    } catch (e) {
      return htmlStr;
    }
  }

  function cleanChapterWhitespace(htmlStr) {
    try {
      const doc = new DOMParser().parseFromString(String(htmlStr || ''), 'text/html');
      // Remove consecutive empty paragraphs
      let prevEmpty = false;
      Array.from(doc.body.children).forEach(el => {
        const isEmptyP = el.tagName === 'P' && !el.querySelector('img,br') && !el.textContent.replace(/\u00a0/g, '').trim();
        if (isEmptyP && prevEmpty) el.remove();
        prevEmpty = isEmptyP;
      });
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, null);
      let n;
      while ((n = walker.nextNode())) {
        const pTag = n.parentElement ? n.parentElement.tagName : '';
        if (pTag !== 'CODE' && pTag !== 'PRE') {
          n.nodeValue = (n.nodeValue || '').replace(/[ \t]{2,}/g, ' ');
        }
      }
      return doc.body.innerHTML;
    } catch (e) {
      return htmlStr;
    }
  }

  function prettyFormatXhtml(rawHtml) {
    let s = String(rawHtml || '').trim();
    s = s.replace(/<(br|hr)(\s[^>]*)?(?<!\/)>/gi, '<$1$2/>');
    s = s.replace(/<(img)(\s[^>]*?)(?<!\/)>/gi, '<$1$2/>');
    s = s.replace(/>\s*</g, '>\n<');
    const blocks = new Set(['H1', 'H2', 'H3', 'H4', 'P', 'DIV', 'SECTION', 'ASIDE', 'BLOCKQUOTE', 'FIGURE', 'UL', 'OL', 'TABLE', 'PRE', 'HR']);
    return s.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
      const m = line.match(/^<([a-z0-9]+)/i);
      return (m && blocks.has(m[1].toUpperCase())) ? line : ('  ' + line);
    }).join('\n');
  }

  function repairChapterXhtml(rawHtml) {
    try {
      const doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
      const ser = new XMLSerializer();
      const parts = Array.from(doc.body.childNodes).map(n => {
        let str = ser.serializeToString(n);
        str = str.replace(/\s+xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
        return str;
      });
      return parts.join('\n').replace(/&nbsp;/g, '&#160;');
    } catch (e) {
      return rawHtml;
    }
  }

  function isValidIsbn(raw) {
    const clean = String(raw || '').replace(/[-\s]/g, '').toUpperCase();
    if (!clean) return true;
    if (/^\d{9}[\dX]$/.test(clean)) {
      let sum = 0;
      for (let i = 0; i < 10; i++) sum += (clean[i] === 'X' ? 10 : parseInt(clean[i], 10)) * (10 - i);
      return sum % 11 === 0;
    }
    if (/^\d{13}$/.test(clean)) {
      let sum = 0;
      for (let i = 0; i < 13; i++) sum += parseInt(clean[i], 10) * (i % 2 === 0 ? 1 : 3);
      return sum % 10 === 0;
    }
    return false;
  }

  function checkXhtmlWellFormed(bodyHtml) {
    try {
      const safe = String(bodyHtml || '')
        .replace(/<(br|hr|wbr)(\s[^>]*)?(?<!\/)>/gi, '<$1$2/>')
        .replace(/<(img|col)(\s[^>]*?)(?<!\/)>/gi, '<$1$2/>')
        .replace(/&nbsp;/g, '&#160;');
      const wrapped = `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>${safe}</body></html>`;
      const xml = new DOMParser().parseFromString(wrapped, 'application/xhtml+xml');
      const err = xml.querySelector('parsererror');
      return err ? (err.textContent || 'XML parse error').slice(0, 120) : '';
    } catch (e) {
      return '';
    }
  }

  function validateEpubBook(book) {
    const issues = [];
    const m = book.metadata || {};
    if (!String(m.title || '').trim()) {
      issues.push({ level: 'err', msg: epT('Book title is missing.', 'Le titre du livre est manquant.', 'Falta el título del libro.'), tab: 'meta' });
    }
    if (!String(m.author || '').trim()) {
      issues.push({ level: 'warn', msg: epT('Author name is empty.', 'Le nom de l\'auteur est vide.', 'El nombre del autor está vacío.'), tab: 'meta' });
    }
    if (!String(m.language || '').trim()) {
      issues.push({ level: 'err', msg: epT('Language code (dc:language) is required.', 'Le code langue (dc:language) est requis.', 'El código de idioma (dc:language) es obligatorio.'), tab: 'meta' });
    }
    if (String(m.isbn || '').trim() && !isValidIsbn(m.isbn)) {
      issues.push({ level: 'warn', msg: epT('ISBN checksum looks invalid (expected valid ISBN-10 or ISBN-13).', 'Le format ISBN semble invalide (ISBN-10 ou ISBN-13 attendu).', 'El ISBN no parece válido (se espera ISBN-10 o ISBN-13).'), tab: 'meta' });
    }
    if (!U().isSafeCoverUri(book.cover_b64)) {
      issues.push({ level: 'info', msg: epT('No cover image set (upload or generate one in Book tab).', 'Aucune couverture définie (importez ou générez-en une dans Livre).', 'Sin portada definida (sube o genera una en Libro).'), tab: 'meta' });
    }
    if (!book.chapters || !book.chapters.length) {
      issues.push({ level: 'err', msg: epT('Book has no chapters.', 'Le livre ne contient aucun chapitre.', 'El libro no tiene capítulos.'), tab: 'chapters' });
    } else {
      book.chapters.forEach((ch, idx) => {
        const plain = U().stripHtmlToText(ch.html);
        if (!String(ch.title || '').trim()) {
          issues.push({ level: 'warn', msg: epT(`Chapter ${idx + 1} has no title.`, `Le chapitre ${idx + 1} n'a pas de titre.`, `El capítulo ${idx + 1} no tiene título.`), tab: 'chapters', chIdx: idx });
        }
        if (!plain && !/<img\b/i.test(ch.html || '')) {
          issues.push({ level: 'warn', msg: epT(`Chapter ${idx + 1} ("${ch.title}") is empty.`, `Le chapitre ${idx + 1} (« ${ch.title} ») est vide.`, `El capítulo ${idx + 1} («${ch.title}») está vacío.`), tab: 'chapters', chIdx: idx });
        }
        if (/<img\b[^>]*src=["']\s*["']/i.test(ch.html || '')) {
          issues.push({ level: 'err', msg: epT(`Chapter ${idx + 1} contains an image with an empty src.`, `Le chapitre ${idx + 1} contient une image sans source.`, `El capítulo ${idx + 1} contiene una imagen sin origen.`), tab: 'chapters', chIdx: idx });
        }
        const xmlErr = checkXhtmlWellFormed(ch.html);
        if (xmlErr) {
          issues.push({ level: 'err', msg: epT(`Chapter ${idx + 1} XHTML syntax warning — click Auto-Repair.`, `Chapitre ${idx + 1} : balisage XHTML invalide — cliquez sur Auto-réparer.`, `Capítulo ${idx + 1}: error XHTML — pulsa Auto-reparar.`), tab: 'chapters', chIdx: idx });
        }
      });
    }
    return issues;
  }

  async function fetchServerImageAsDataUrl(share, rel) {
    const url = `/?share=${encodeURIComponent(share || 'home')}&download_file=${encodeURIComponent(rel)}&inline=1&_t=${Date.now()}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    if (!blob.type.startsWith('image/')) throw new Error('Not an image');
    return await new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onload = () => resolve(String(rd.result || ''));
      rd.onerror = () => reject(new Error('Read error'));
      rd.readAsDataURL(blob);
    });
  }

  function buildEpubStudio(share = 'home', rel = '', name = '') {
    const isNew = !rel;
    const winKey = isNew ? ('epub_studio_' + Date.now()) : ('epub_studio_' + share + '::' + rel);
    const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
    const langVal = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    const draftKey = 'epub_studio_draft_' + userKey + '_' + (isNew ? 'untitled' : (share + '::' + rel));
    const goalKey = 'epub_studio_goal_' + userKey;
    const paperKey = 'epub_studio_paper_' + userKey;

    const meta = createOSWindow({
      title: isNew ? epT('EPUB Studio — New Book', 'Éditeur EPUB — Nouveau livre', 'Estudio EPUB — Nuevo libro') : (epT('EPUB Studio — ', 'Éditeur EPUB — ', 'Estudio EPUB — ') + (name || rel)),
      icon: '📖',
      width: 1240,
      height: 760,
      type: 'epub',
      singletonKey: winKey
    });
    if (!isNew) {
      meta.sessionFile = { share: share || 'home', rel: rel || '', name: name || '' };
      if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();
    }
    if (meta.bodyEl.hasChildNodes()) return meta;

    const templates = getBookTemplates(userKey, langVal);
    const state = {
      share: share || 'home',
      rel: rel || '',
      name: name || 'book.epub',
      viewMode: 'visual', // 'visual' | 'split' | 'xhtml'
      sideTab: 'chapters', // 'chapters' | 'meta' | 'css' | 'stats' | 'export'
      sidebarOpen: true,
      paperTheme: localStorage.getItem(paperKey) || 'day', // 'day' | 'sepia' | 'night'
      previewTheme: 'day',
      fontSize: 16,
      curCh: 0,
      chFilter: '',
      notesOpen: false,
      dirty: false,
      isBoundToFile: !isNew,
      focusMode: false,
      speaking: false,
      wordGoal: parseInt(localStorage.getItem(goalKey) || '20000', 10) || 20000,
      book: templates.blank()
    };

    const STATUS_ORDER = ['draft', 'review', 'done'];
    function statusMeta(st) {
      if (st === 'done') return { cls: 'st-done', ico: '●', lbl: epT('Done', 'Terminé', 'Listo') };
      if (st === 'review') return { cls: 'st-review', ico: '●', lbl: epT('Review', 'Révision', 'Revisión') };
      return { cls: 'st-draft', ico: '●', lbl: epT('Draft', 'Brouillon', 'Borrador') };
    }

    meta.bodyEl.innerHTML = `
      <div class="ep-wrap">
        <!-- Row 1: Clean Document & Mode Bar -->
        <div class="ep-top-bar">
          <div class="ep-top-left">
            <button type="button" class="cmd-btn ep-toggle-side" title="${epT('Toggle sidebar', 'Afficher / masquer le panneau latéral', 'Mostrar/ocultar panel')}">☰</button>
            <div class="ep-menu-wrap">
              <button type="button" class="cmd-btn ep-menu-trigger" data-menu="new">✨ ${epT('New', 'Nouveau', 'Nuevo')} ▾</button>
              <div class="ep-dropdown" data-drop="new">
                <div class="ep-drop-sec">${epT('Book Templates', 'Modèles de livre', 'Plantillas de libro')}</div>
                <button type="button" class="ep-drop-item ep-new-item" data-tpl="blank"><span class="ep-di-ico">📄</span><span>${epT('Blank Book', 'Livre vierge', 'Libro en blanco')}</span></button>
                <button type="button" class="ep-drop-item ep-new-item" data-tpl="novel"><span class="ep-di-ico">📖</span><span>${epT('Classic Novel', 'Roman classique', 'Novela clásica')}</span></button>
                <button type="button" class="ep-drop-item ep-new-item" data-tpl="tech"><span class="ep-di-ico">💻</span><span>${epT('Technical Guide', 'Guide technique', 'Guía técnica')}</span></button>
                <button type="button" class="ep-drop-item ep-new-item" data-tpl="poetry"><span class="ep-di-ico">🪶</span><span>${epT('Poetry Collection', 'Recueil de poésie', 'Poemario')}</span></button>
                <div class="ep-drop-sep"></div>
                <button type="button" class="ep-drop-item ep-new-item" data-tpl="rtl_book"><span class="ep-di-ico">🇮🇱</span><span>${epT('Hebrew / RTL Book', 'Livre Hébreu / RTL', 'Libro Hebreo / RTL')}</span></button>
              </div>
            </div>
            <button type="button" class="cmd-btn ep-open" title="${epT('Open EPUB from server', 'Ouvrir un EPUB du serveur', 'Abrir EPUB del servidor')}">📂 ${epT('Open', 'Ouvrir', 'Abrir')}</button>
            <div class="ep-file-pill" title="${epT('Book file path', 'Chemin du fichier EPUB', 'Ruta del archivo EPUB')}">
              <span class="ep-dirty-badge" title="${epT('Unsaved changes', 'Modifications non enregistrées', 'Cambios sin guardar')}"></span>
              <input type="text" class="ep-path" value="${escHtml(state.rel || state.name)}" placeholder="book.epub">
            </div>
            <button type="button" class="cmd-btn primary ep-save" title="${epT('Save EPUB (Ctrl+S)', 'Enregistrer EPUB (Ctrl+S)', 'Guardar EPUB (Ctrl+S)')}">💾 ${epT('Save', 'Enregistrer', 'Guardar')}</button>
            <button type="button" class="cmd-btn ep-saveas" title="${epT('Save as...', 'Enregistrer sous...', 'Guardar como...')}">📁</button>
            <button type="button" class="cmd-btn ep-dl" ${isNew ? 'style="display:none"' : ''} title="${epT('Download .epub', 'Télécharger .epub', 'Descargar .epub')}">⬇️</button>
          </div>
          <div class="ep-top-right">
            <div class="ep-seg-group" role="tablist">
              <button type="button" class="ep-seg-btn ep-view-btn active" data-vm="visual">✨ ${epT('Write', 'Rédiger', 'Escribir')}</button>
              <button type="button" class="ep-seg-btn ep-view-btn" data-vm="split">🌗 ${epT('Preview', 'Aperçu', 'Vista')}</button>
              <button type="button" class="ep-seg-btn ep-view-btn" data-vm="xhtml">&lt;/&gt; XHTML</button>
            </div>
            <button type="button" class="cmd-btn ep-find-btn" title="${epT('Find & Replace (Ctrl+F)', 'Rechercher & Remplacer (Ctrl+F)', 'Buscar y Reemplazar (Ctrl+F)')}">🔍</button>
            <button type="button" class="cmd-btn ep-reader-modal-btn" title="${epT('Full E-Reader Preview', 'Liseuse plein écran', 'Lector pantalla completa')}">👁️ ${epT('Reader', 'Liseuse', 'Lector')}</button>
            <button type="button" class="cmd-btn ep-focus" title="${epT('Zen Focus Mode', 'Mode Focus Zen', 'Modo Zen')}">🧘</button>
          </div>
        </div>

        <!-- Auto-save Draft Banner -->
        <div class="ep-draft-bar" style="display:none;padding:6px 12px;background:rgba(245,158,11,0.16);border-bottom:1px solid #f59e0b;align-items:center;justify-content:space-between;gap:8px;font-size:.8rem;flex-shrink:0">
          <span class="ep-draft-msg"></span>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary ep-draft-restore">${epT('Restore', 'Restaurer', 'Restaurar')}</button>
            <button type="button" class="cmd-btn ep-draft-discard">${epT('Discard', 'Ignorer', 'Descartar')}</button>
          </div>
        </div>

        <!-- Whole-Book Find & Replace Bar -->
        <div class="np-findbar ep-findbar">
          <input type="text" class="ep-find-in" placeholder="${epT('Find in book...', 'Rechercher dans le livre...', 'Buscar en el libro...')}">
          <input type="text" class="ep-repl-in" placeholder="${epT('Replace with...', 'Remplacer par...', 'Reemplazar por...')}">
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px"><input type="checkbox" class="ep-find-case"> Aa</label>
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px"><input type="checkbox" class="ep-find-allbook" checked> ${epT('All chapters', 'Tout le livre', 'Todo el libro')}</label>
          <button type="button" class="cmd-btn ep-find-go">${epT('Search', 'Chercher', 'Buscar')}</button>
          <button type="button" class="cmd-btn ep-repl-go">${epT('Replace all', 'Tout remplacer', 'Reemplazar todo')}</button>
          <span class="ep-find-info" style="font-size:.76rem;color:var(--win-muted)"></span>
          <button type="button" class="cmd-btn ep-find-close" style="margin-left:auto">✖</button>
        </div>

        <!-- Row 2: Organized Formatting Ribbon -->
        <div class="ep-fmt-bar">
          <div class="ep-fmt-group">
            <button type="button" class="cmd-btn" data-cmd="undo" title="${epT('Undo', 'Annuler', 'Deshacer')}">↶</button>
            <button type="button" class="cmd-btn" data-cmd="redo" title="${epT('Redo', 'Rétablir', 'Rehacer')}">↷</button>
          </div>

          <select class="ep-blk-sel" title="${epT('Paragraph style', 'Style de paragraphe', 'Estilo de párrafo')}">
            <option value="P">${epT('Paragraph', 'Paragraphe', 'Párrafo')}</option>
            <option value="H1">${epT('Heading 1 (Chapter)', 'Titre 1 (Chapitre)', 'Título 1 (Capítulo)')}</option>
            <option value="H2">${epT('Heading 2 (Section)', 'Titre 2 (Section)', 'Título 2 (Sección)')}</option>
            <option value="H3">${epT('Heading 3', 'Titre 3', 'Título 3')}</option>
            <option value="BLOCKQUOTE">${epT('Blockquote', 'Citation', 'Cita')}</option>
            <option value="PRE">${epT('Code block', 'Bloc de code', 'Bloque de código')}</option>
          </select>

          <div class="ep-fmt-group">
            <button type="button" class="cmd-btn" data-cmd="bold" title="${epT('Bold (Ctrl+B)', 'Gras (Ctrl+B)', 'Negrita')}"><b>B</b></button>
            <button type="button" class="cmd-btn" data-cmd="italic" title="${epT('Italic (Ctrl+I)', 'Italique (Ctrl+I)', 'Cursiva')}"><i>I</i></button>
            <button type="button" class="cmd-btn" data-cmd="underline" title="${epT('Underline (Ctrl+U)', 'Souligné (Ctrl+U)', 'Subrayado')}"><u>U</u></button>
            <button type="button" class="cmd-btn" data-cmd="strikeThrough" title="${epT('Strikethrough', 'Barré', 'Tachado')}"><s>S</s></button>
            <button type="button" class="cmd-btn" data-cmd="superscript" title="${epT('Superscript', 'Exposant', 'Superíndice')}">x²</button>
            <button type="button" class="cmd-btn" data-cmd="subscript" title="${epT('Subscript', 'Indice', 'Subíndice')}">x₂</button>
            <label class="ep-color-pill" title="${epT('Text color', 'Couleur du texte', 'Color del texto')}">A<input type="color" class="ep-fore-color" value="#1c1917"></label>
            <label class="ep-color-pill" title="${epT('Highlight', 'Surligner', 'Resaltar')}">🖍️<input type="color" class="ep-hilite-color" value="#fef08a"></label>
          </div>

          <div class="ep-fmt-group">
            <button type="button" class="cmd-btn" data-cmd="insertUnorderedList" title="${epT('Bulleted list', 'Liste à puces', 'Viñetas')}">•</button>
            <button type="button" class="cmd-btn" data-cmd="insertOrderedList" title="${epT('Numbered list', 'Liste numérotée', 'Numerada')}">1.</button>
            <button type="button" class="cmd-btn" data-cmd="justifyLeft" title="${epT('Align left', 'Aligner à gauche', 'Izquierda')}">⬅</button>
            <button type="button" class="cmd-btn" data-cmd="justifyCenter" title="${epT('Center', 'Centrer', 'Centrar')}">⬌</button>
            <button type="button" class="cmd-btn" data-cmd="justifyRight" title="${epT('Align right', 'Aligner à droite', 'Derecha')}">➡</button>
            <button type="button" class="cmd-btn" data-cmd="justifyFull" title="${epT('Justify', 'Justifier', 'Justificar')}">☰</button>
          </div>

          <button type="button" class="cmd-btn ep-dir-btn" title="${epT('Toggle reading direction (LTR / RTL)', 'Changer le sens de lecture (LTR / RTL)', 'Cambiar dirección (LTR / RTL)')}">LTR</button>

          <!-- Clean Insert Menu -->
          <div class="ep-menu-wrap">
            <button type="button" class="cmd-btn primary ep-menu-trigger" data-menu="insert">＋ ${epT('Insert', 'Insérer', 'Insertar')} ▾</button>
            <div class="ep-dropdown" data-drop="insert">
              <div class="ep-drop-sec">${epT('Book Elements', 'Blocs éditoriaux', 'Bloques editoriales')}</div>
              <button type="button" class="ep-drop-item ep-ins-scene"><span class="ep-di-ico">✦</span><span>${epT('Scene break (* * *)', 'Séparateur de scène', 'Separador de escena')}</span><span class="ep-di-sub">* * *</span></button>
              <button type="button" class="ep-drop-item ep-ins-dropcap"><span class="ep-di-ico">🄳</span><span>${epT('Drop cap (selected letter)', 'Lettrine (1re lettre)', 'Letra capitular')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-callout"><span class="ep-di-ico">📌</span><span>${epT('Callout / Note box', 'Encadré / Remarque', 'Recuadro / Nota')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-epigraph"><span class="ep-di-ico">❝</span><span>${epT('Epigraph / Opening quote', 'Épigraphe / Citation', 'Epígrafe / Cita')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-footnote"><span class="ep-di-ico">[1]</span><span>${epT('EPUB 3 Footnote', 'Note de bas de page EPUB', 'Nota al pie EPUB')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-pagebreak"><span class="ep-di-ico">📄</span><span>${epT('Page break', 'Saut de page', 'Salto de página')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-code"><span class="ep-di-ico">⌘</span><span>${epT('Code block', 'Bloc de code', 'Bloque de código')}</span></button>
              <div class="ep-drop-sep"></div>
              <div class="ep-drop-sec">${epT('Media, Tables & Links', 'Médias, Tableaux & Liens', 'Medios, Tablas y Enlaces')}</div>
              <button type="button" class="ep-drop-item ep-ins-img"><span class="ep-di-ico">🖼️</span><span>${epT('Image from PC (+ caption)', 'Image depuis le PC', 'Imagen desde PC')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-img-srv"><span class="ep-di-ico">☁️</span><span>${epT('Image from IsrBox', 'Image depuis IsrBox', 'Imagen desde IsrBox')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-tbl"><span class="ep-di-ico">▦</span><span>${epT('Table (rows × cols)', 'Tableau', 'Tabla')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-link"><span class="ep-di-ico">🔗</span><span>${epT('Web link (https://)', 'Lien web (https://)', 'Enlace web')}</span></button>
              <button type="button" class="ep-drop-item ep-ins-chlink"><span class="ep-di-ico">🔖</span><span>${epT('Internal chapter link', 'Lien vers un chapitre', 'Enlace a un capítulo')}</span></button>
            </div>
            <input type="file" class="ep-ins-img-inp" accept="image/jpeg,image/png,image/webp,image/gif" style="display:none">
          </div>

          <!-- Clean Writing Tools Menu -->
          <div class="ep-menu-wrap" style="margin-left:auto">
            <button type="button" class="cmd-btn ep-menu-trigger" data-menu="tools">✨ ${epT('Tools', 'Outils', 'Herramientas')} ▾</button>
            <div class="ep-dropdown align-right" data-drop="tools">
              <div class="ep-drop-sec">${epT('Typography & Cleanup', 'Typographie & Nettoyage', 'Tipografía y Limpieza')}</div>
              <button type="button" class="ep-drop-item ep-smart-typo"><span class="ep-di-ico">«»</span><span>${epT('Smart typography (chapter)', 'Typo intelligente (chapitre)', 'Tipografía (capítulo)')}</span></button>
              <button type="button" class="ep-drop-item ep-smart-typo-all"><span class="ep-di-ico">📚</span><span>${epT('Smart typography (whole book)', 'Typo intelligente (tout le livre)', 'Tipografía (todo el libro)')}</span></button>
              <button type="button" class="ep-drop-item ep-clean-ws"><span class="ep-di-ico">🫧</span><span>${epT('Clean extra spaces & empty lines', 'Nettoyer espaces & lignes vides', 'Limpiar espacios y líneas vacías')}</span></button>
              <button type="button" class="ep-drop-item" data-cmd="removeFormat"><span class="ep-di-ico">🧹</span><span>${epT('Clear selection formatting', 'Effacer le format sélectionné', 'Borrar formato')}</span></button>
              <div class="ep-drop-sep"></div>
              <div class="ep-drop-sec">${epT('Reading & Display', 'Lecture & Affichage', 'Lectura y Pantalla')}</div>
              <button type="button" class="ep-drop-item ep-speak"><span class="ep-di-ico">🔊</span><span class="ep-speak-lbl">${epT('Read chapter aloud (TTS)', 'Lire le chapitre à voix haute', 'Leer en voz alta')}</span></button>
              <div style="display:flex;align-items:center;justify-content:space-between;padding:5px 9px;font-size:.76rem">
                <span>${epT('Editor font size', 'Taille du texte', 'Tamaño texto')}</span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="cmd-btn ep-zout">A-</button>
                  <button type="button" class="cmd-btn ep-zin">A+</button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 3-Pane Studio Workspace -->
        <div class="ep-workspace">
          <!-- Left Labeled 5-Tab Studio Sidebar -->
          <div class="ep-sidebar">
            <div class="ep-side-tabs">
              <button type="button" class="ep-stab active" data-st="chapters"><span class="ep-stab-ico">📑</span><span class="ep-stab-lbl">${epT('Chapters', 'Chapitres', 'Capítulos')}</span></button>
              <button type="button" class="ep-stab" data-st="meta"><span class="ep-stab-ico">ℹ️</span><span class="ep-stab-lbl">${epT('Book', 'Livre', 'Libro')}</span></button>
              <button type="button" class="ep-stab" data-st="css"><span class="ep-stab-ico">🎨</span><span class="ep-stab-lbl">${epT('Design', 'Design', 'Diseño')}</span></button>
              <button type="button" class="ep-stab" data-st="stats"><span class="ep-stab-ico">📊</span><span class="ep-stab-lbl">${epT('Stats', 'Stats', 'Datos')}</span></button>
              <button type="button" class="ep-stab" data-st="export"><span class="ep-stab-ico">📤</span><span class="ep-stab-lbl">${epT('Export', 'Export', 'Exportar')}</span></button>
            </div>
            <div class="ep-side-body"></div>
          </div>

          <!-- Center Editor Column -->
          <div class="ep-main-col">
            <div class="ep-ch-header">
              <button type="button" class="cmd-btn ep-ch-prev" title="${epT('Previous chapter', 'Chapitre précédent', 'Capítulo anterior')}">◀</button>
              <span class="ep-ch-idx-badge">1/1</span>
              <input type="text" class="ep-ch-title" placeholder="${epT('Chapter title...', 'Titre du chapitre...', 'Título del capítulo...')}">
              <button type="button" class="ep-status-pill st-draft" title="${epT('Click to cycle chapter status', 'Cliquer pour changer le statut', 'Cambiar estado')}"></button>
              <button type="button" class="cmd-btn ep-notes-toggle" title="${epT('Author notes for this chapter', 'Notes d\'auteur pour ce chapitre', 'Notas del autor')}">📝 ${epT('Notes', 'Notes', 'Notas')}</button>
              <div class="ep-seg-group" title="${epT('Writing paper theme', 'Thème de la feuille', 'Tema de hoja')}">
                <button type="button" class="ep-seg-btn ep-paper-btn" data-pt="day">☀️</button>
                <button type="button" class="ep-seg-btn ep-paper-btn" data-pt="sepia">📜</button>
                <button type="button" class="ep-seg-btn ep-paper-btn" data-pt="night">🌙</button>
              </div>
              <button type="button" class="cmd-btn ep-ch-split-cursor" title="${epT('Split chapter at cursor', 'Scinder le chapitre au curseur', 'Dividir aquí')}">✂️</button>
              <button type="button" class="cmd-btn ep-ch-next" title="${epT('Next chapter', 'Chapitre suivant', 'Capítulo siguiente')}">▶</button>
            </div>

            <!-- Collapsible Chapter Author Notes Drawer -->
            <div class="ep-note-drawer">
              <div style="display:flex;align-items:center;justify-content:space-between;font-size:.73rem;font-weight:700;color:var(--win-muted)">
                <span>📝 ${epT('Chapter author notes & synopsis (private — not exported to readers)', 'Notes d\'auteur & synopsis du chapitre (privé — non visible par les lecteurs)', 'Notas privadas del capítulo (no visibles en el libro)')}</span>
                <button type="button" class="cmd-btn ep-notes-close" style="padding:1px 6px">✖</button>
              </div>
              <textarea class="ep-note-inp" placeholder="${epT('Plot reminders, research notes, TODOs for this chapter...', 'Idées, synopsis, éléments à vérifier pour ce chapitre...', 'Ideas, sinopsis o recordatorios para este capítulo...')}"></textarea>
            </div>

            <div class="ep-editor-host">
              <div class="ep-sheet-scroll">
                <div class="ep-rich" contenteditable="true" style="font-size:${state.fontSize}px"></div>
              </div>
              <div class="ep-xhtml-wrap">
                <div class="ep-xhtml-bar">
                  <span>&lt;/&gt; ${epT('Chapter XHTML source (EPUB 3)', 'Code source XHTML du chapitre (EPUB 3)', 'Código fuente XHTML (EPUB 3)')}</span>
                  <div style="display:flex;gap:6px">
                    <button type="button" class="cmd-btn ep-xhtml-fmt">✨ ${epT('Format XHTML', 'Indenter', 'Formatear')}</button>
                    <button type="button" class="cmd-btn ep-xhtml-chk">✅ ${epT('Check XML', 'Vérifier XML', 'Verificar XML')}</button>
                  </div>
                </div>
                <textarea class="ep-xhtml" spellcheck="false" style="font-size:${state.fontSize}px"></textarea>
              </div>
            </div>
          </div>

          <!-- Right Live E-Reader Preview Pane (visible in split mode) -->
          <div class="ep-live-pane" style="display:none">
            <div class="ep-live-bar">
              <strong>👁️ ${epT('Live E-Reader', 'Liseuse Live', 'Vista Lector')}</strong>
              <div class="win-cmd-group">
                <button type="button" class="cmd-btn ep-lth" data-th="day">☀️</button>
                <button type="button" class="cmd-btn ep-lth" data-th="sepia">📜</button>
                <button type="button" class="cmd-btn ep-lth" data-th="night">🌙</button>
                <select class="ep-lsize" style="width:auto;padding:2px 4px;font-size:.72rem">
                  <option value="360px">📱 Mobile</option>
                  <option value="100%" selected>📖 Full</option>
                </select>
              </div>
            </div>
            <div class="ep-live-wrap">
              <iframe class="ep-live-frame" sandbox=""></iframe>
            </div>
          </div>
        </div>

        <!-- Status Bar -->
        <div class="np-statusbar">
          <span class="ep-stats-lbl">0 ${epT('words', 'mots', 'palabras')}</span>
          <span class="ep-autosave-lbl" style="color:var(--ok)"></span>
          <span class="ep-status-right">EPUB 3.0 · LTR</span>
        </div>
      </div>
    `;

    const b = meta.bodyEl;
    const pathInp = b.querySelector('.ep-path');
    const dirtyBadge = b.querySelector('.ep-dirty-badge');
    const dlBtn = b.querySelector('.ep-dl');
    const fmtBar = b.querySelector('.ep-fmt-bar');
    const blkSel = b.querySelector('.ep-blk-sel');
    const dirBtn = b.querySelector('.ep-dir-btn');
    const findBar = b.querySelector('.ep-findbar');
    const draftBar = b.querySelector('.ep-draft-bar');
    const draftMsg = b.querySelector('.ep-draft-msg');
    const sidebar = b.querySelector('.ep-sidebar');
    const sideBody = b.querySelector('.ep-side-body');
    const chTitleInp = b.querySelector('.ep-ch-title');
    const chIdxBadge = b.querySelector('.ep-ch-idx-badge');
    const statusPill = b.querySelector('.ep-status-pill');
    const noteDrawer = b.querySelector('.ep-note-drawer');
    const noteInp = b.querySelector('.ep-note-inp');
    const noteToggleBtn = b.querySelector('.ep-notes-toggle');
    const sheetScroll = b.querySelector('.ep-sheet-scroll');
    const richEl = b.querySelector('.ep-rich');
    const xhtmlWrap = b.querySelector('.ep-xhtml-wrap');
    const xhtmlEl = b.querySelector('.ep-xhtml');
    const livePane = b.querySelector('.ep-live-pane');
    const liveFrame = b.querySelector('.ep-live-frame');
    const statsLbl = b.querySelector('.ep-stats-lbl');
    const autoSaveLbl = b.querySelector('.ep-autosave-lbl');
    const statusRight = b.querySelector('.ep-status-right');
    const speakLbl = b.querySelector('.ep-speak-lbl');
    const focusBtn = b.querySelector('.ep-focus');

    let savedRange = null;
    let liveDebounce = null;
    let outlineDebounce = null;
    let statsDebounce = null;
    let closeActiveEreader = null;
    let dragSrcIdx = null;

    // Dropdown management
    function closeAllDrops() {
      b.querySelectorAll('.ep-dropdown.open').forEach(d => d.classList.remove('open'));
    }
    b.querySelectorAll('.ep-menu-trigger').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const target = b.querySelector(`.ep-dropdown[data-drop="${btn.dataset.menu}"]`);
        const wasOpen = target && target.classList.contains('open');
        closeAllDrops();
        if (target && !wasOpen) {
          saveSelection();
          target.classList.add('open');
        }
      };
    });
    const onDocClickCloseDrops = (e) => {
      if (!e.target.closest('.ep-menu-wrap')) closeAllDrops();
    };
    document.addEventListener('click', onDocClickCloseDrops);

    function applyPaperTheme(pt) {
      state.paperTheme = (pt === 'sepia' || pt === 'night') ? pt : 'day';
      localStorage.setItem(paperKey, state.paperTheme);
      richEl.classList.remove('paper-sepia', 'paper-night');
      if (state.paperTheme === 'sepia') richEl.classList.add('paper-sepia');
      if (state.paperTheme === 'night') richEl.classList.add('paper-night');
      b.querySelectorAll('.ep-paper-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.pt === state.paperTheme));
    }
    applyPaperTheme(state.paperTheme);
    b.querySelectorAll('.ep-paper-btn').forEach(btn => btn.onclick = () => applyPaperTheme(btn.dataset.pt));

    function applyDirection(dir) {
      const d = dir === 'rtl' ? 'rtl' : 'ltr';
      state.book.metadata.direction = d;
      richEl.setAttribute('dir', d);
      chTitleInp.setAttribute('dir', d);
      dirBtn.textContent = d.toUpperCase();
      dirBtn.classList.toggle('is-active', d === 'rtl');
      statusRight.textContent = `EPUB 3.0 · ${d.toUpperCase()}`;
    }

    function saveSelection() {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && richEl.contains(sel.anchorNode)) {
        savedRange = sel.getRangeAt(0).cloneRange();
      }
    }
    function restoreSelection() {
      richEl.focus();
      if (savedRange) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(savedRange);
      }
    }
    function refreshFmtState() {
      if (state.viewMode === 'xhtml') return;
      ['bold', 'italic', 'underline', 'strikeThrough', 'superscript', 'subscript', 'insertUnorderedList', 'insertOrderedList', 'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'].forEach(cmd => {
        const btn = fmtBar.querySelector(`[data-cmd="${cmd}"]`);
        if (!btn) return;
        let on = false;
        try { on = document.queryCommandState(cmd); } catch (_) {}
        btn.classList.toggle('is-active', !!on);
      });
      try {
        const rawBlk = String(document.queryCommandValue('formatBlock') || '').replace(/[<>]/g, '').toUpperCase();
        const valid = ['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'PRE'];
        blkSel.value = valid.includes(rawBlk) ? rawBlk : 'P';
      } catch (_) {}
    }
    richEl.addEventListener('mouseup', () => { saveSelection(); refreshFmtState(); });
    richEl.addEventListener('keyup', () => { saveSelection(); refreshFmtState(); });

    function countWords(str) {
      const t = String(str || '').trim();
      return t ? t.split(/\s+/).length : 0;
    }

    function markDirty(val = true) {
      state.dirty = !!val;
      dirtyBadge.classList.toggle('is-dirty', state.dirty);
    }

    function syncChapterFromEditor() {
      const ch = state.book.chapters[state.curCh];
      if (!ch) return;
      ch.title = chTitleInp.value.trim() || (epT('Chapter ', 'Chapitre ', 'Capítulo ') + (state.curCh + 1));
      ch.html = state.viewMode === 'xhtml' ? xhtmlEl.value : richEl.innerHTML;
      ch.note = noteInp.value || '';
    }

    function updateChapterStatusPill() {
      const ch = state.book.chapters[state.curCh];
      if (!ch) return;
      const st = ch.status || 'draft';
      const sm = statusMeta(st);
      statusPill.className = 'ep-status-pill ' + sm.cls;
      statusPill.innerHTML = `<span>${sm.ico}</span><span>${escHtml(sm.lbl)}</span>`;
      const hasNote = Boolean((ch.note || '').trim());
      noteToggleBtn.classList.toggle('primary', state.notesOpen || hasNote);
    }

    function updateLivePreview() {
      if (state.viewMode !== 'split') return;
      const dir = state.book.metadata.direction === 'rtl' ? 'rtl' : 'ltr';
      const palette = {
        day: 'body { background:#ffffff !important; color:#1a1a1a !important; }',
        sepia: 'body { background:#f4ecd8 !important; color:#5b4636 !important; }',
        night: 'body { background:#18181b !important; color:#e4e4e7 !important; } a { color:#60cdff; } .callout { background:#27272a !important; color:#e4e4e7 !important; }'
      }[state.previewTheme] || '';
      const rawHtml = state.viewMode === 'xhtml' ? xhtmlEl.value : richEl.innerHTML;
      liveFrame.srcdoc = `<!DOCTYPE html><html dir="${dir}"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';"><style>${U().sanitizeCss(state.book.css || '')}\n${palette}\nimg{max-width:100%;height:auto;}</style></head><body>${U().sanitizeHtml(rawHtml)}</body></html>`;
    }

    function scheduleLivePreview() {
      if (state.viewMode === 'split') {
        clearTimeout(liveDebounce);
        liveDebounce = setTimeout(updateLivePreview, 180);
      }
      if (state.sideTab === 'chapters') {
        clearTimeout(outlineDebounce);
        outlineDebounce = setTimeout(refreshOutlineInSidebar, 400);
      }
    }

    function scheduleUpdateStats() {
      dirtyBadge.classList.toggle('is-dirty', state.dirty);
      clearTimeout(statsDebounce);
      statsDebounce = setTimeout(updateStats, 180);
    }

    function updateStats() {
      const curTxt = state.viewMode === 'xhtml' ? U().stripHtmlToText(xhtmlEl.value) : (richEl.innerText || '');
      const chW = countWords(curTxt);
      let totalW = 0;
      let doneCnt = 0;
      state.book.chapters.forEach((c, i) => {
        totalW += i === state.curCh ? chW : countWords(U().stripHtmlToText(c.html));
        if (c.status === 'done') doneCnt++;
      });
      const pages = Math.max(1, Math.ceil(totalW / 275));
      const mins = Math.max(1, Math.ceil(totalW / 220));
      const pctGoal = state.wordGoal > 0 ? Math.min(100, Math.round((totalW / state.wordGoal) * 100)) : 0;
      statsLbl.textContent = `${epT('Ch.', 'Ch.', 'Cap.')} ${state.curCh + 1}: ${chW} ${epT('words', 'mots', 'pal.')}  ·  📚 ${totalW.toLocaleString()} (~${pages} p., ${mins} min)  ·  ✅ ${doneCnt}/${state.book.chapters.length}  ·  🎯 ${pctGoal}%`;
      chIdxBadge.textContent = `${state.curCh + 1}/${state.book.chapters.length}`;
      dirtyBadge.classList.toggle('is-dirty', state.dirty);
      if (meta.titleEl) {
        const tLabel = state.book.metadata.title || state.name;
        meta.titleEl.textContent = `${epT('EPUB Studio', 'Éditeur EPUB', 'Estudio EPUB')} — ${tLabel}${state.dirty ? ' *' : ''}`;
      }
    }

    function loadChapterToEditor(idx) {
      state.curCh = Math.max(0, Math.min(state.book.chapters.length - 1, idx));
      const ch = state.book.chapters[state.curCh];
      if (!ch.status) ch.status = 'draft';
      if (typeof ch.note !== 'string') ch.note = '';
      chTitleInp.value = ch.title || '';
      richEl.innerHTML = U().sanitizeHtml(ch.html || '');
      xhtmlEl.value = ch.html || '';
      noteInp.value = ch.note || '';
      applyDirection(state.book.metadata.direction || 'ltr');
      updateChapterStatusPill();
      updateStats();
      updateLivePreview();
      if (state.sideTab === 'chapters' || state.sideTab === 'stats') renderSidebar();
    }

    function setViewMode(vm) {
      if (vm === state.viewMode) return;
      if (state.viewMode === 'xhtml') {
        richEl.innerHTML = U().sanitizeHtml(xhtmlEl.value);
      } else {
        xhtmlEl.value = richEl.innerHTML;
      }
      state.viewMode = vm;
      b.querySelectorAll('.ep-view-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.vm === vm));
      const isXhtml = vm === 'xhtml';
      sheetScroll.style.display = isXhtml ? 'none' : 'flex';
      xhtmlWrap.style.display = isXhtml ? 'flex' : 'none';
      fmtBar.style.display = (!isXhtml && !state.focusMode) ? 'flex' : 'none';
      livePane.style.display = vm === 'split' ? 'flex' : 'none';
      if (vm === 'split') updateLivePreview();
      updateStats();
    }

    function buildFullBookHtml(forPrint = false) {
      syncChapterFromEditor();
      const m = state.book.metadata;
      const dir = m.direction === 'rtl' ? 'rtl' : 'ltr';
      const safeCover = U().isSafeCoverUri(state.book.cover_b64) ? state.book.cover_b64 : '';
      const subHtml = m.subtitle ? `<h2 style="font-weight:400;font-style:italic">${escHtml(m.subtitle)}</h2>` : '';
      const coverSec = safeCover
        ? `<div class="book-cover" style="text-align:center;page-break-after:always;margin-bottom:2em"><img src="${escHtml(safeCover)}" style="max-width:100%;max-height:85vh;border-radius:6px"/><h1>${escHtml(m.title || '')}</h1>${subHtml}<p style="font-style:italic">${escHtml(m.author || '')}</p></div>`
        : `<div class="book-title" style="text-align:center;page-break-after:always;margin:3em 0"><h1>${escHtml(m.title || '')}</h1>${subHtml}<p style="font-style:italic">${escHtml(m.author || '')}</p></div>`;
      const tocSec = `<nav class="book-toc" style="page-break-after:always;margin-bottom:2em"><h2>${epT('Table of Contents', 'Table des matières', 'Índice')}</h2><ol>${state.book.chapters.map((c, i) => `<li><a href="#ch_${i + 1}">${escHtml(c.title)}</a></li>`).join('')}</ol></nav>`;
      const bodySec = state.book.chapters.map((c, i) =>
        `<section id="ch_${i + 1}" class="book-chapter" style="${forPrint ? 'page-break-before:always;' : 'margin-top:2.5em;'}">${U().sanitizeHtml(c.html)}</section>`
      ).join('\n');

      return `<!DOCTYPE html>
<html lang="${escHtml(m.language || 'en')}" dir="${dir}">
<head>
<meta charset="UTF-8">
${forPrint ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';">` : ''}
<meta name="author" content="${escHtml(m.author || '')}">
<title>${escHtml(m.title || 'Book')}</title>
<style>
${U().sanitizeCss(state.book.css || '')}
body { max-width: 780px; margin: 2em auto; padding: 0 1.2em; }
img { max-width: 100%; height: auto; }
@media print { body { max-width: none; margin: 1.5cm; } }
</style>
</head>
<body>
${coverSec}
${tocSec}
${bodySec}
</body>
</html>`;
    }

    function exportBookAs(fmt) {
      syncChapterFromEditor();
      const baseName = (state.book.metadata.title || 'book').replace(/[^a-zA-Z0-9._-]+/g, '_');
      if (fmt === 'html') {
        U().downloadBlob(buildFullBookHtml(false), baseName + '.html', 'text/html;charset=utf-8');
        showToast(epT('Exported to HTML!', 'Exporté en HTML !', '¡Exportado a HTML!'), 'ok');
      } else if (fmt === 'md') {
        const m = state.book.metadata;
        let out = `# ${m.title || 'Book'}\n\n*${m.author || ''}*\n\n---\n\n`;
        state.book.chapters.forEach(c => { out += `## ${c.title}\n\n${U().htmlToMarkdown(c.html)}\n\n---\n\n`; });
        U().downloadBlob(out, baseName + '.md', 'text/markdown;charset=utf-8');
        showToast(epT('Exported to Markdown!', 'Exporté en Markdown !', '¡Exportado a Markdown!'), 'ok');
      } else if (fmt === 'txt') {
        const m = state.book.metadata;
        let out = `${(m.title || 'Book').toUpperCase()}\n${m.author || ''}\n${'='.repeat(40)}\n\n`;
        state.book.chapters.forEach((c, i) => { out += `\n\n--- ${i + 1}. ${c.title} ---\n\n${U().htmlToMarkdown(c.html)}\n`; });
        U().downloadBlob(out.trim() + '\n', baseName + '.txt', 'text/plain;charset=utf-8');
        showToast(epT('Exported to TXT!', 'Exporté en TXT !', '¡Exportado a TXT!'), 'ok');
      } else if (fmt === 'json') {
        U().downloadBlob(JSON.stringify(state.book, null, 2), baseName + '.isrbook.json', 'application/json;charset=utf-8');
        showToast(epT('Project backup saved!', 'Sauvegarde projet téléchargée !', '¡Copia del proyecto guardada!'), 'ok');
      } else if (fmt === 'pdf') {
        const iframe = document.createElement('iframe');
        iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
        iframe.srcdoc = buildFullBookHtml(true);
        document.body.appendChild(iframe);
        iframe.onload = () => {
          try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch (_) {}
          setTimeout(() => iframe.remove(), 60000);
        };
      }
    }

    function autoSplitChapters() {
      syncChapterFromEditor();
      const rawHtml = state.book.chapters[state.curCh]?.html || '';
      const rawText = state.viewMode === 'xhtml' ? U().stripHtmlToText(xhtmlEl.value) : (richEl.innerText || '');
      let parts = [];

      if (/<h[12][^>]*>/i.test(rawHtml) && rawHtml.split(/<h[12][^>]*>/i).length > 2) {
        const tokens = rawHtml.split(/(?=<h[12][^>]*>)/i).map(x => x.trim()).filter(Boolean);
        tokens.forEach((tok, idx) => {
          const m = tok.match(/<h[12][^>]*>(.*?)<\/h[12]>/i);
          const title = m ? m[1].replace(/<[^>]+>/g, '').trim() : (epT('Chapter ', 'Chapitre ', 'Capítulo ') + (idx + 1));
          parts.push(makeChapter(title, tok));
        });
      } else {
        const lines = rawText.split(/\r?\n/);
        let curTitle = null;
        let curBuf = [];
        const headingRx = /^(?:#{1,2}\s+|(?:chapter|chapitre|capítulo|partie|part|פרק)\s+[0-9ivxlcdmא-ת]+[:.\-\s]*)(.*)$/i;
        lines.forEach(line => {
          const tr = line.trim();
          if (headingRx.test(tr)) {
            if (curTitle !== null || curBuf.some(l => l.trim())) {
              const tName = curTitle || 'Prologue';
              const bodyHtml = curBuf.filter(l => l.trim()).map(l => `<p>${escHtml(l)}</p>`).join('');
              parts.push(makeChapter(tName, `<h1>${escHtml(tName)}</h1>${bodyHtml || '<p></p>'}`));
            }
            curTitle = tr.replace(/^#{1,2}\s+/, '').trim();
            curBuf = [];
          } else curBuf.push(line);
        });
        if (curTitle !== null || curBuf.some(l => l.trim())) {
          const tName = curTitle || (epT('Chapter ', 'Chapitre ', 'Capítulo ') + (parts.length + 1));
          const bodyHtml = curBuf.filter(l => l.trim()).map(l => `<p>${escHtml(l)}</p>`).join('');
          parts.push(makeChapter(tName, `<h1>${escHtml(tName)}</h1>${bodyHtml || '<p></p>'}`));
        }
      }

      if (parts.length < 2) {
        showToast(epT('No chapter headings found (use H1/H2 or "Chapter 1" / "Chapitre 1").', 'Aucun titre de chapitre détecté (utilisez H1/H2 ou « Chapitre 1 »).', 'No se detectaron títulos de capítulo.'), 'err');
        return;
      }
      if (!confirm(epT(`Split into ${parts.length} chapters?`, `Découper en ${parts.length} chapitres ?`, `¿Dividir en ${parts.length} capítulos?`))) return;
      state.book.chapters.splice(state.curCh, 1, ...parts);
      markDirty(true);
      loadChapterToEditor(state.curCh);
      showToast(epT(`Split into ${parts.length} chapters!`, `Découpé en ${parts.length} chapitres !`, `¡Dividido en ${parts.length} capítulos!`), 'ok');
    }

    function splitChapterAtCursor() {
      syncChapterFromEditor();
      if (state.viewMode === 'xhtml') {
        const pos = xhtmlEl.selectionStart || 0;
        if (pos <= 0 || pos >= xhtmlEl.value.length) {
          showToast(epT('Place the cursor inside the chapter to split.', 'Placez le curseur au milieu du chapitre pour scinder.', 'Coloca el cursor en el texto para dividir.'), 'err');
          return;
        }
        const before = xhtmlEl.value.slice(0, pos).trim();
        const after = xhtmlEl.value.slice(pos).trim();
        const newTitle = prompt(epT('New chapter title:', 'Titre du nouveau chapitre :', 'Título del nuevo capítulo:'), epT('Chapter ', 'Chapitre ', 'Capítulo ') + (state.book.chapters.length + 1));
        if (!newTitle) return;
        state.book.chapters[state.curCh].html = before;
        state.book.chapters.splice(state.curCh + 1, 0, makeChapter(newTitle.trim(), `<h1>${escHtml(newTitle.trim())}</h1>\n` + after));
        markDirty(true);
        loadChapterToEditor(state.curCh + 1);
        return;
      }

      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !richEl.contains(sel.anchorNode)) {
        showToast(epT('Click inside the chapter text where you want to split.', 'Cliquez dans le texte à l\'endroit où scinder le chapitre.', 'Haz clic en el texto donde quieras dividir.'), 'err');
        return;
      }
      const newTitle = prompt(epT('Title for the new chapter:', 'Titre du nouveau chapitre :', 'Título del nuevo capítulo:'), epT('Chapter ', 'Chapitre ', 'Capítulo ') + (state.book.chapters.length + 1));
      if (!newTitle) return;

      const tailRange = document.createRange();
      tailRange.setStart(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
      tailRange.setEnd(richEl, richEl.childNodes.length);
      const frag = tailRange.extractContents();
      const wrap = document.createElement('div');
      wrap.appendChild(frag);
      const afterHtml = wrap.innerHTML.trim() || '<p></p>';
      state.book.chapters[state.curCh].html = richEl.innerHTML;
      state.book.chapters.splice(state.curCh + 1, 0, makeChapter(newTitle.trim(), `<h1>${escHtml(newTitle.trim())}</h1>` + afterHtml));
      markDirty(true);
      loadChapterToEditor(state.curCh + 1);
      showToast(epT('Chapter split!', 'Chapitre scindé !', '¡Capítulo dividido!'), 'ok');
    }

    // Upgraded Full E-Reader Modal (Keyboard Nav + 2-Page Spread + Progress Bar)
    function openFullEreaderModal() {
      syncChapterFromEditor();
      if (typeof closeActiveEreader === 'function') {
        closeActiveEreader();
      } else {
        const old = document.getElementById('ep-ereader-modal');
        if (old) old.remove();
      }

      const modal = document.createElement('div');
      modal.id = 'ep-ereader-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:1040px;width:95vw;height:90vh;display:flex;flex-direction:column;padding:12px;gap:8px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding-bottom:8px;border-bottom:1px solid var(--win-border)">
            <strong>📖 ${escHtml(state.book.metadata.title || epT('E-Reader Preview', 'Aperçu Liseuse', 'Vista Lector'))}</strong>
            <div class="win-cmd-group">
              <button type="button" class="cmd-btn" id="er-prev" title="←">◀</button>
              <select id="er-ch-sel" style="width:auto;max-width:210px;padding:3px 6px;font-size:.78rem"></select>
              <button type="button" class="cmd-btn" id="er-next" title="→">▶</button>
              <div class="cmd-sep"></div>
              <button type="button" class="cmd-btn er-th" data-th="day">☀️</button>
              <button type="button" class="cmd-btn er-th" data-th="sepia">📜</button>
              <button type="button" class="cmd-btn er-th" data-th="night">🌙</button>
              <button type="button" class="cmd-btn" id="er-zout">A-</button>
              <button type="button" class="cmd-btn" id="er-zin">A+</button>
              <select id="er-size" style="width:auto;padding:3px 6px;font-size:.78rem">
                <option value="390px">📱 Mobile</option>
                <option value="540px" selected>📖 ${epT('E-Reader 6"', 'Liseuse 6"', 'Lector 6"')}</option>
                <option value="860px">💻 ${epT('Tablet', 'Tablette', 'Tableta')}</option>
                <option value="spread">📚 ${epT('2-Page Spread', 'Double page', 'Doble página')}</option>
              </select>
              <button type="button" class="btn-win sec" id="er-close">✖</button>
            </div>
          </div>
          <div style="flex:1;min-height:0;display:flex;justify-content:center;padding:12px;background:rgba(0,0,0,0.35);border-radius:8px;overflow:auto">
            <iframe id="er-frame" sandbox="" style="width:540px;height:100%;border:1px solid var(--win-border);border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.45)"></iframe>
          </div>
          <div style="display:flex;align-items:center;gap:10px;font-size:.75rem;color:var(--win-muted)">
            <span id="er-prog-lbl"></span>
            <div class="bar" style="flex:1;height:6px"><div id="er-prog-bar" style="width:0%"></div></div>
            <span>${epT('Use ← / → keys to flip chapters', 'Touches ← / → pour changer de chapitre', 'Usa ← / → para cambiar de capítulo')}</span>
          </div>
        </div>
      `;

      const frame = modal.querySelector('#er-frame');
      const chSel = modal.querySelector('#er-ch-sel');
      const sizeSel = modal.querySelector('#er-size');
      const progLbl = modal.querySelector('#er-prog-lbl');
      const progBar = modal.querySelector('#er-prog-bar');
      let erTheme = state.paperTheme || state.previewTheme || 'day';
      let erZoom = 100;
      let erSpread = false;
      const hasCover = U().isSafeCoverUri(state.book.cover_b64);
      const minIdx = hasCover ? -1 : 0;
      let erIdx = hasCover ? -1 : state.curCh;

      const onErKey = (e) => {
        if (e.key === 'Escape') closeModal();
        else if (e.key === 'ArrowRight') { if (erIdx < state.book.chapters.length - 1) { erIdx++; renderFrame(); } }
        else if (e.key === 'ArrowLeft') { if (erIdx > minIdx) { erIdx--; renderFrame(); } }
      };
      function closeModal() {
        document.removeEventListener('keydown', onErKey);
        if (closeActiveEreader === closeModal) closeActiveEreader = null;
        modal.remove();
      }
      closeActiveEreader = closeModal;
      modal.onclick = (e) => { if (e.target === modal) closeModal(); };
      document.addEventListener('keydown', onErKey);
      document.body.appendChild(modal);

      if (hasCover) {
        const opt = document.createElement('option');
        opt.value = '-1';
        opt.textContent = '🖼️ ' + epT('Cover', 'Couverture', 'Portada');
        chSel.appendChild(opt);
      }
      state.book.chapters.forEach((c, i) => {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `${i + 1}. ${c.title}`;
        chSel.appendChild(opt);
      });
      chSel.value = String(erIdx);

      function renderFrame() {
        chSel.value = String(erIdx);
        const dir = state.book.metadata.direction === 'rtl' ? 'rtl' : 'ltr';
        const palette = {
          day: 'body { background:#ffffff !important; color:#1a1a1a !important; }',
          sepia: 'body { background:#f4ecd8 !important; color:#5b4636 !important; }',
          night: 'body { background:#18181b !important; color:#e4e4e7 !important; } a { color:#60cdff; } .callout { background:#27272a !important; color:#e4e4e7 !important; }'
        }[erTheme] || '';
        const spreadCss = (erSpread && erIdx >= 0) ? 'body { column-count: 2; column-gap: 3em; column-rule: 1px solid rgba(128,128,128,0.25); padding: 1.5em 2em; }' : '';
        const safeCover = hasCover ? state.book.cover_b64 : '';
        const content = erIdx === -1
          ? `<div style="text-align:center;padding:10px"><img src="${escHtml(safeCover)}" style="max-width:100%;max-height:85vh;border-radius:6px"/></div>`
          : U().sanitizeHtml(state.book.chapters[erIdx]?.html || '');
        frame.srcdoc = `<!DOCTYPE html><html dir="${dir}"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';"><style>${U().sanitizeCss(state.book.css || '')}\nbody{font-size:${erZoom}% !important;}\n${palette}\n${spreadCss}\nimg{max-width:100%;height:auto;}</style></head><body>${content}</body></html>`;
        const totalSlots = state.book.chapters.length + (hasCover ? 1 : 0);
        const curSlot = erIdx - minIdx + 1;
        const pct = Math.round((curSlot / Math.max(1, totalSlots)) * 100);
        progLbl.textContent = `${curSlot} / ${totalSlots} (${pct}%)`;
        progBar.style.width = pct + '%';
        modal.querySelectorAll('.er-th').forEach(btn => btn.classList.toggle('primary', btn.dataset.th === erTheme));
      }

      chSel.onchange = () => { erIdx = parseInt(chSel.value, 10); renderFrame(); };
      modal.querySelector('#er-prev').onclick = () => { if (erIdx > minIdx) { erIdx--; renderFrame(); } };
      modal.querySelector('#er-next').onclick = () => { if (erIdx < state.book.chapters.length - 1) { erIdx++; renderFrame(); } };
      modal.querySelector('#er-zin').onclick = () => { erZoom = Math.min(180, erZoom + 10); renderFrame(); };
      modal.querySelector('#er-zout').onclick = () => { erZoom = Math.max(70, erZoom - 10); renderFrame(); };
      sizeSel.onchange = () => {
        if (sizeSel.value === 'spread') { erSpread = true; frame.style.width = '100%'; }
        else { erSpread = false; frame.style.width = sizeSel.value; }
        renderFrame();
      };
      modal.querySelectorAll('.er-th').forEach(btn => btn.onclick = () => { erTheme = btn.dataset.th; renderFrame(); });
      modal.querySelector('#er-close').onclick = closeModal;
      renderFrame();
    }

    function refreshOutlineInSidebar() {
      const box = sideBody.querySelector('.ep-outline-list');
      if (!box) return;
      const headings = Array.from(richEl.querySelectorAll('h2, h3')).filter(h => (h.textContent || '').trim());
      if (!headings.length) {
        box.innerHTML = `<div style="font-size:.72rem;color:var(--win-muted);padding:3px 2px">${epT('Add H2/H3 headings to build a sub-outline & nested TOC.', 'Ajoutez des titres H2/H3 pour créer un plan & une table des matières imbriquée.', 'Añade títulos H2/H3 para crear un esquema e índice anidado.')}</div>`;
        return;
      }
      box.innerHTML = headings.map((h, i) => `
        <button type="button" class="ep-outline-item lvl-${h.tagName === 'H3' ? '3' : '2'}" data-hi="${i}">
          <span>${h.tagName === 'H3' ? '↳' : '§'}</span>
          <span style="overflow:hidden;text-overflow:ellipsis">${escHtml(h.textContent.trim())}</span>
        </button>`).join('');
      box.querySelectorAll('.ep-outline-item').forEach(btn => {
        btn.onclick = () => {
          const target = headings[parseInt(btn.dataset.hi, 10)];
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        };
      });
    }

    function renderSidebar() {
      sidebar.querySelectorAll('.ep-stab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.st === state.sideTab);
      });

      if (state.sideTab === 'chapters') {
        const q = (state.chFilter || '').trim().toLowerCase();
        const rows = state.book.chapters.map((c, i) => {
          const titleLow = String(c.title || '').toLowerCase();
          const hiddenStyle = (q && !titleLow.includes(q)) ? ' style="display:none"' : '';
          const wCnt = i === state.curCh
            ? countWords(state.viewMode === 'xhtml' ? U().stripHtmlToText(xhtmlEl.value) : (richEl.innerText || ''))
            : countWords(U().stripHtmlToText(c.html));
          const sm = statusMeta(c.status || 'draft');
          const hasNote = Boolean((c.note || '').trim());
          return `
            <div class="ep-ch-row ${i === state.curCh ? 'active' : ''}" data-i="${i}" data-title="${escHtml(titleLow)}" draggable="true"${hiddenStyle}>
              <span class="ep-drag-handle" title="${epT('Drag to reorder', 'Glisser pour réordonner', 'Arrastrar')}">⋮⋮</span>
              <span class="ep-ch-dot ${sm.cls}" title="${escHtml(sm.lbl)}"></span>
              <div class="ep-ch-meta">
                <div class="ep-ch-name">${i + 1}. ${escHtml(c.title)}</div>
                <div class="ep-ch-sub"><span>${wCnt} ${epT('words', 'mots', 'pal.')}</span>${hasNote ? '<span title="Notes">📝</span>' : ''}</div>
              </div>
              <div class="ep-ch-acts">
                <button type="button" class="cmd-btn ep-up" data-i="${i}" title="${epT('Move up', 'Monter', 'Subir')}">↑</button>
                <button type="button" class="cmd-btn ep-dn" data-i="${i}" title="${epT('Move down', 'Descendre', 'Bajar')}">↓</button>
                <button type="button" class="cmd-btn ep-dup" data-i="${i}" title="${epT('Duplicate', 'Dupliquer', 'Duplicar')}">⧉</button>
                ${i < state.book.chapters.length - 1 ? `<button type="button" class="cmd-btn ep-mrg" data-i="${i}" title="${epT('Merge with next', 'Fusionner avec le suivant', 'Combinar')}">⛓️</button>` : ''}
                <button type="button" class="cmd-btn ep-rm" data-i="${i}" title="${epT('Delete', 'Supprimer', 'Eliminar')}">🗑️</button>
              </div>
            </div>`;
        }).join('');

        sideBody.innerHTML = `
          <div class="ep-card">
            <div style="display:flex;gap:5px">
              <button type="button" class="btn-win ep-add-ch" style="flex:1;font-size:.75rem">＋ ${epT('Chapter', 'Chapitre', 'Capítulo')}</button>
              <div class="ep-menu-wrap">
                <button type="button" class="btn-win sec ep-sec-trigger" style="font-size:.75rem">＋ ${epT('Section', 'Section', 'Sección')} ▾</button>
                <div class="ep-dropdown align-right ep-sec-drop">
                  <div class="ep-drop-sec">${epT('Front Matter', 'Début du livre', 'Inicio del libro')}</div>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="titlepage"><span class="ep-di-ico">🏷️</span><span>${epT('Title Page', 'Page de titre', 'Portadilla')}</span></button>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="dedication"><span class="ep-di-ico">💌</span><span>${epT('Dedication', 'Dédicace', 'Dedicatoria')}</span></button>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="prologue"><span class="ep-di-ico">🌅</span><span>${epT('Prologue', 'Prologue', 'Prólogo')}</span></button>
                  <div class="ep-drop-sep"></div>
                  <div class="ep-drop-sec">${epT('Back Matter', 'Fin du livre', 'Final del libro')}</div>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="epilogue"><span class="ep-di-ico">🌇</span><span>${epT('Epilogue', 'Épilogue', 'Epílogo')}</span></button>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="acknowledgments"><span class="ep-di-ico">🙏</span><span>${epT('Acknowledgments', 'Remerciements', 'Agradecimientos')}</span></button>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="about_author"><span class="ep-di-ico">✍️</span><span>${epT('About the Author', 'À propos de l\'auteur', 'Sobre el autor')}</span></button>
                  <button type="button" class="ep-drop-item ep-add-sec" data-sec="colophon"><span class="ep-di-ico">©️</span><span>${epT('Copyright / Colophon', 'Mentions légales', 'Derechos / Colofón')}</span></button>
                </div>
              </div>
            </div>
            <input type="text" class="ep-ch-filter" value="${escHtml(state.chFilter)}" placeholder="🔍 ${epT('Filter chapters...', 'Filtrer les chapitres...', 'Filtrar capítulos...')}" style="padding:5px 8px;font-size:.76rem;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border)">
            <div style="display:flex;gap:4px">
              <button type="button" class="cmd-btn ep-auto-split" style="flex:1;justify-content:center;font-size:.71rem" title="${epT('Auto-split current text into chapters', 'Découper le texte en chapitres', 'Dividir automáticamente')}">✂️ ${epT('Split', 'Découper', 'Dividir')}</button>
              <button type="button" class="cmd-btn ep-renum-ch" style="flex:1;justify-content:center;font-size:.71rem" title="${epT('Renumber chapters sequentially', 'Renuméroter les chapitres', 'Renumerar capítulos')}">🔢 ${epT('Number', 'Numéroter', 'Numerar')}</button>
              <button type="button" class="cmd-btn ep-imp-ch" style="flex:1;justify-content:center;font-size:.71rem" title="${epT('Import .txt/.md/.html as chapter', 'Importer .txt/.md/.html', 'Importar .txt/.md/.html')}">📥 ${epT('Import', 'Importer', 'Importar')}</button>
              <input type="file" class="ep-imp-ch-inp" accept=".txt,.md,.markdown,.html,.htm" style="display:none">
            </div>
          </div>

          <div class="ep-ch-list">${rows}<div class="ep-ch-empty" style="display:${state.book.chapters.some(c => !q || String(c.title || '').toLowerCase().includes(q)) ? 'none' : 'block'};padding:8px;color:var(--win-muted);font-size:.76rem;text-align:center">${epT('No chapters match.', 'Aucun chapitre.', 'Sin resultados.')}</div></div>

          <div class="ep-card">
            <div class="ep-card-head"><span>🧭 ${epT('Chapter Outline (H2/H3)', 'Plan du chapitre (H2/H3)', 'Esquema (H2/H3)')}</span></div>
            <div class="ep-outline-list"></div>
          </div>
        `;
        refreshOutlineInSidebar();

        const secTrig = sideBody.querySelector('.ep-sec-trigger');
        const secDrop = sideBody.querySelector('.ep-sec-drop');
        if (secTrig && secDrop) {
          secTrig.onclick = (e) => {
            e.stopPropagation();
            const was = secDrop.classList.contains('open');
            closeAllDrops();
            if (!was) secDrop.classList.add('open');
          };
        }
        sideBody.querySelectorAll('.ep-add-sec').forEach(btn => btn.onclick = () => {
          closeAllDrops();
          syncChapterFromEditor();
          const tpl = getSpecialSectionTemplate(btn.dataset.sec, state.book.metadata);
          if (!tpl) return;
          const ch = makeChapter(tpl.title, tpl.html, 'draft');
          let newIdx = state.book.chapters.length;
          if (tpl.pos === 'start') {
            state.book.chapters.unshift(ch);
            newIdx = 0;
          } else {
            state.book.chapters.push(ch);
          }
          markDirty(true);
          loadChapterToEditor(newIdx);
          showToast(epT(`Added "${tpl.title}"`, `Section « ${tpl.title} » ajoutée`, `Sección «${tpl.title}» añadida`), 'ok');
        });

        sideBody.querySelector('.ep-ch-filter').oninput = (e) => {
          state.chFilter = e.target.value;
          const fq = state.chFilter.trim().toLowerCase();
          let vis = 0;
          sideBody.querySelectorAll('.ep-ch-row').forEach(row => {
            const ok = !fq || (row.dataset.title || '').includes(fq);
            row.style.display = ok ? '' : 'none';
            if (ok) vis++;
          });
          const emptyEl = sideBody.querySelector('.ep-ch-empty');
          if (emptyEl) emptyEl.style.display = vis === 0 ? 'block' : 'none';
        };
        sideBody.querySelector('.ep-add-ch').onclick = () => {
          syncChapterFromEditor();
          const n = state.book.chapters.length + 1;
          const chName = epT('Chapter ', 'Chapitre ', 'Capítulo ') + n;
          state.book.chapters.push(makeChapter(chName, `<h1>${chName}</h1><p></p>`));
          markDirty(true);
          loadChapterToEditor(state.book.chapters.length - 1);
        };
        sideBody.querySelector('.ep-auto-split').onclick = autoSplitChapters;
        sideBody.querySelector('.ep-renum-ch').onclick = () => {
          syncChapterFromEditor();
          const prefix = prompt(epT('Prefix for numbered chapters:', 'Préfixe des chapitres numérotés :', 'Prefijo para numerar capítulos:'), epT('Chapter', 'Chapitre', 'Capítulo'));
          if (prefix === null) return;
          const cleanPref = prefix.trim();
          state.book.chapters.forEach((c, idx) => {
            const stripped = String(c.title || '').replace(/^(?:chapter|chapitre|capítulo|part|partie|פרק)?\s*\d+\s*[:.\-—]?\s*/i, '').trim();
            c.title = cleanPref ? (stripped ? `${cleanPref} ${idx + 1} — ${stripped}` : `${cleanPref} ${idx + 1}`) : `${idx + 1}. ${stripped || (idx + 1)}`;
          });
          markDirty(true);
          loadChapterToEditor(state.curCh);
          showToast(epT('Chapters renumbered!', 'Chapitres renumérotés !', '¡Capítulos renumerados!'), 'ok');
        };
        const impInp = sideBody.querySelector('.ep-imp-ch-inp');
        sideBody.querySelector('.ep-imp-ch').onclick = () => impInp.click();
        impInp.onchange = (e) => {
          const f = e.target.files[0]; if (!f) return;
          const rd = new FileReader();
          rd.onload = () => {
            syncChapterFromEditor();
            const raw = String(rd.result || '');
            const baseT = f.name.replace(/\.[^.]+$/, '');
            let bodyHtml = '';
            if (/\.html?$/i.test(f.name)) {
              const mb = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
              bodyHtml = U().sanitizeHtml(mb ? mb[1].trim() : raw);
            } else if (/\.(md|markdown)$/i.test(f.name)) {
              bodyHtml = U().markdownToHtml(raw);
            } else {
              bodyHtml = `<h1>${escHtml(baseT)}</h1>` + raw.split(/\r?\n\r?\n+/).map(p => `<p>${escHtml(p).replace(/\r?\n/g, '<br/>')}</p>`).join('');
            }
            state.book.chapters.push(makeChapter(baseT, bodyHtml));
            markDirty(true);
            loadChapterToEditor(state.book.chapters.length - 1);
            showToast(epT('Chapter imported!', 'Chapitre importé !', '¡Capítulo importado!'), 'ok');
          };
          rd.readAsText(f);
          impInp.value = '';
        };

        sideBody.querySelectorAll('.ep-ch-row').forEach(row => {
          const idx = parseInt(row.dataset.i, 10);
          row.onclick = (e) => {
            if (e.target.closest('button')) return;
            syncChapterFromEditor();
            loadChapterToEditor(idx);
          };
          row.ondragstart = () => { dragSrcIdx = idx; row.style.opacity = '0.45'; };
          row.ondragend = () => { dragSrcIdx = null; row.style.opacity = '1'; };
          row.ondragover = (e) => { e.preventDefault(); row.style.borderColor = 'var(--win-accent)'; };
          row.ondragleave = () => { row.style.borderColor = ''; };
          row.ondrop = (e) => {
            e.preventDefault();
            if (dragSrcIdx === null || dragSrcIdx === idx) return;
            syncChapterFromEditor();
            const [moved] = state.book.chapters.splice(dragSrcIdx, 1);
            state.book.chapters.splice(idx, 0, moved);
            markDirty(true);
            loadChapterToEditor(idx);
          };
        });
        sideBody.querySelectorAll('.ep-up').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          if (i > 0) { [state.book.chapters[i - 1], state.book.chapters[i]] = [state.book.chapters[i], state.book.chapters[i - 1]]; markDirty(true); loadChapterToEditor(i - 1); }
        });
        sideBody.querySelectorAll('.ep-dn').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          if (i < state.book.chapters.length - 1) { [state.book.chapters[i + 1], state.book.chapters[i]] = [state.book.chapters[i], state.book.chapters[i + 1]]; markDirty(true); loadChapterToEditor(i + 1); }
        });
        sideBody.querySelectorAll('.ep-dup').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          const src = state.book.chapters[i];
          state.book.chapters.splice(i + 1, 0, makeChapter(src.title + ' (copy)', src.html, src.status, src.note));
          markDirty(true);
          loadChapterToEditor(i + 1);
        });
        sideBody.querySelectorAll('.ep-mrg').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          if (i < state.book.chapters.length - 1) {
            state.book.chapters[i].html += '\n<p class="scene-break">* * *</p>\n' + state.book.chapters[i + 1].html;
            state.book.chapters.splice(i + 1, 1);
            markDirty(true);
            loadChapterToEditor(i);
          }
        });
        sideBody.querySelectorAll('.ep-rm').forEach(btn => btn.onclick = () => {
          if (state.book.chapters.length <= 1) return;
          if (!confirm(epT('Delete this chapter?', 'Supprimer ce chapitre ?', '¿Eliminar este capítulo?'))) return;
          syncChapterFromEditor();
          state.book.chapters.splice(parseInt(btn.dataset.i, 10), 1);
          markDirty(true);
          loadChapterToEditor(Math.min(state.curCh, state.book.chapters.length - 1));
        });

      } else if (state.sideTab === 'meta') {
        const m = state.book.metadata;
        const isbnOk = !m.isbn || isValidIsbn(m.isbn);
        const hasCov = U().isSafeCoverUri(state.book.cover_b64);
        sideBody.innerHTML = `
          <div class="ep-card">
            <div class="ep-card-head"><span>📖 ${epT('Book Identity', 'Identité du livre', 'Identidad del libro')}</span></div>
            <label class="ep-fld">${epT('Title', 'Titre', 'Título')}<input type="text" data-mk="title" value="${escHtml(m.title || '')}"></label>
            <label class="ep-fld">${epT('Subtitle', 'Sous-titre', 'Subtítulo')}<input type="text" data-mk="subtitle" value="${escHtml(m.subtitle || '')}"></label>
            <label class="ep-fld">${epT('Author', 'Auteur', 'Autor')}<input type="text" data-mk="author" value="${escHtml(m.author || '')}"></label>
            <div class="ep-fld-row">
              <label class="ep-fld">${epT('Language', 'Langue', 'Idioma')}<input type="text" data-mk="language" value="${escHtml(m.language || 'en')}" placeholder="fr, en, he..."></label>
              <label class="ep-fld">${epT('Direction', 'Sens de lecture', 'Dirección')}
                <select data-mk="direction">
                  <option value="ltr" ${(m.direction || 'ltr') !== 'rtl' ? 'selected' : ''}>LTR (→)</option>
                  <option value="rtl" ${m.direction === 'rtl' ? 'selected' : ''}>RTL (← He/Ar)</option>
                </select>
              </label>
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head"><span>🖼️ ${epT('Book Cover', 'Couverture du livre', 'Portada del libro')}</span></div>
            <div class="ep-cover-stage">
              ${hasCov
                ? `<img src="${escHtml(state.book.cover_b64)}" alt="Cover">`
                : `<div style="font-size:.74rem;color:var(--win-muted);padding:14px 6px;text-align:center">${epT('No cover yet — upload or generate one below', 'Aucune couverture — importez ou générez-en une', 'Sin portada — sube o genera una abajo')}</div>`}
              <div style="display:flex;gap:5px;width:100%">
                <button type="button" class="btn-win sec ep-cov-pc" style="flex:1;font-size:.72rem">📤 ${epT('From PC', 'PC', 'PC')}</button>
                <button type="button" class="btn-win sec ep-cov-srv" style="flex:1;font-size:.72rem">☁️ IsrBox</button>
                ${hasCov ? `<button type="button" class="btn-win sec ep-rm-cov" style="font-size:.72rem" title="${epT('Remove cover', 'Retirer', 'Quitar')}">🗑️</button>` : ''}
              </div>
              <input type="file" class="ep-cov-inp" accept="image/jpeg,image/png,image/webp" style="display:none">
            </div>
            <div class="ep-card-sub">${epT('1-click generated covers:', 'Générateur de couverture en 1 clic :')}</div>
            <div class="ep-swatch-grid">
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="navy"><span class="ep-swatch-dot" style="background:#1e3a5f"></span>Navy</button>
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="ivory"><span class="ep-swatch-dot" style="background:#ebe1cf"></span>${epT('Ivory', 'Ivoire', 'Marfil')}</button>
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="emerald"><span class="ep-swatch-dot" style="background:#065f46"></span>${epT('Emerald', 'Émeraude', 'Esmeralda')}</button>
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="burgundy"><span class="ep-swatch-dot" style="background:#881337"></span>${epT('Burgundy', 'Bordeaux', 'Burdeos')}</button>
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="ocean"><span class="ep-swatch-dot" style="background:#0369a1"></span>${epT('Ocean', 'Océan', 'Océano')}</button>
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="terracotta"><span class="ep-swatch-dot" style="background:#c2410c"></span>Terracotta</button>
              <button type="button" class="ep-theme-btn ep-gen-cov" data-ct="minimal" style="grid-column:span 2"><span class="ep-swatch-dot" style="background:#27272a"></span>Minimal Dark</button>
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head"><span>🏷️ ${epT('Publishing & Series', 'Édition & Série', 'Publicación y Serie')}</span></div>
            <div class="ep-fld-row">
              <label class="ep-fld">${epT('Publisher', 'Éditeur', 'Editorial')}<input type="text" data-mk="publisher" value="${escHtml(m.publisher || '')}"></label>
              <label class="ep-fld">${epT('Pub. date', 'Date pub.', 'Fecha')}<input type="date" data-mk="pubdate" value="${escHtml(m.pubdate || '')}"></label>
            </div>
            <div style="display:flex;gap:6px">
              <label class="ep-fld" style="flex:2">${epT('Series', 'Série', 'Serie')}<input type="text" data-mk="series" value="${escHtml(m.series || '')}"></label>
              <label class="ep-fld" style="flex:1">#<input type="text" data-mk="series_index" value="${escHtml(m.series_index || '')}" placeholder="1"></label>
            </div>
            <label class="ep-fld">${epT('ISBN / Identifier', 'ISBN / Identifiant', 'ISBN')} ${m.isbn ? (isbnOk ? '<span style="color:var(--ok)">✓</span>' : '<span style="color:#f59e0b">⚠️</span>') : ''}<input type="text" data-mk="isbn" value="${escHtml(m.isbn || '')}" placeholder="978-..."></label>
            <label class="ep-fld">${epT('Subjects / Tags', 'Genres / Mots-clés', 'Géneros / Etiquetas')}<input type="text" data-mk="subjects" value="${escHtml(m.subjects || '')}" placeholder="Fiction, Sci-Fi"></label>
            <label class="ep-fld">${epT('Rights / Copyright', 'Droits / Copyright', 'Derechos')}<input type="text" data-mk="rights" value="${escHtml(m.rights || '')}" placeholder="© 2026"></label>
            <label class="ep-fld">${epT('Summary / Blurb', 'Résumé / 4e de couverture', 'Sinopsis')}<textarea data-mk="description" rows="3">${escHtml(m.description || '')}</textarea></label>
          </div>
        `;
        sideBody.querySelectorAll('[data-mk]').forEach(el => {
          const ev = el.tagName === 'SELECT' ? 'onchange' : 'oninput';
          el[ev] = (e) => {
            state.book.metadata[el.dataset.mk] = e.target.value;
            markDirty(true);
            if (el.dataset.mk === 'title') updateStats();
            if (el.dataset.mk === 'direction') { applyDirection(e.target.value); updateLivePreview(); }
            if (el.dataset.mk === 'language' && /^(he|iw|ar|fa)/i.test(e.target.value.trim()) && state.book.metadata.direction !== 'rtl') {
              applyDirection('rtl');
              renderSidebar();
            }
          };
        });
        const covInp = sideBody.querySelector('.ep-cov-inp');
        sideBody.querySelector('.ep-cov-pc').onclick = () => covInp.click();
        covInp.onchange = (e) => {
          const f = e.target.files[0]; if (!f) return;
          const rd = new FileReader();
          rd.onload = () => { state.book.cover_b64 = rd.result; markDirty(true); renderSidebar(); };
          rd.readAsDataURL(f);
        };
        sideBody.querySelector('.ep-cov-srv').onclick = () => {
          U().openServerFileModal({
            mode: 'open',
            title: '🖼️ ' + epT('Choose cover image from IsrBox', 'Choisir une couverture dans IsrBox', 'Elegir portada en IsrBox'),
            initialShare: state.share,
            filterFn: (fname) => /\.(jpe?g|png|webp|gif)$/i.test(fname),
            onConfirm: async (sh, itemRel) => {
              try {
                state.book.cover_b64 = await fetchServerImageAsDataUrl(sh, itemRel);
                markDirty(true);
                renderSidebar();
                showToast(epT('Cover updated!', 'Couverture mise à jour !', '¡Portada actualizada!'), 'ok');
              } catch (err) {
                showAjaxError(epT('Failed to load image from IsrBox.', 'Impossible de charger l\'image.', 'Error al cargar la imagen.'));
              }
            }
          });
        };
        sideBody.querySelectorAll('.ep-gen-cov').forEach(btn => btn.onclick = () => {
          const dataUrl = generateCoverDataUrl(state.book.metadata, btn.dataset.ct);
          if (dataUrl) {
            state.book.cover_b64 = dataUrl;
            markDirty(true);
            renderSidebar();
            showToast(epT('Cover generated!', 'Couverture générée !', '¡Portada generada!'), 'ok');
          }
        });
        const rmc = sideBody.querySelector('.ep-rm-cov');
        if (rmc) rmc.onclick = () => { state.book.cover_b64 = ''; markDirty(true); renderSidebar(); };

      } else if (state.sideTab === 'css') {
        sideBody.innerHTML = `
          <div class="ep-card">
            <div class="ep-card-head"><span>🎨 ${epT('Book Themes', 'Thèmes de mise en page', 'Temas del libro')}</span></div>
            <div class="ep-swatch-grid">
              <button type="button" class="ep-theme-btn ep-css-pre" data-p="novel">📖 ${epT('Novel', 'Roman', 'Novela')}</button>
              <button type="button" class="ep-theme-btn ep-css-pre" data-p="modern">✨ ${epT('Modern', 'Moderne', 'Moderno')}</button>
              <button type="button" class="ep-theme-btn ep-css-pre" data-p="tech">💻 ${epT('Tech', 'Technique', 'Técnico')}</button>
              <button type="button" class="ep-theme-btn ep-css-pre" data-p="poetry">🪶 ${epT('Poetry', 'Poésie', 'Poesía')}</button>
              <button type="button" class="ep-theme-btn ep-css-pre" data-p="editorial">🏛️ ${epT('Editorial', 'Éditorial', 'Editorial')}</button>
              <button type="button" class="ep-theme-btn ep-css-pre" data-p="rtl">🇮🇱 ${epT('Hebrew / RTL', 'Hébreu / RTL', 'Hebreo / RTL')}</button>
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head"><span>🎛️ ${epT('Quick Typography', 'Typographie rapide', 'Tipografía rápida')}</span></div>
            <div class="ep-fld-row">
              <label class="ep-fld">${epT('Font', 'Police', 'Fuente')}
                <select class="ep-q-font">
                  <option value="Georgia, serif">Georgia</option>
                  <option value="'Palatino Linotype', Georgia, serif">Palatino</option>
                  <option value="'Segoe UI', Arial, sans-serif">Segoe UI</option>
                  <option value="'Times New Roman', serif">Times</option>
                  <option value="'David Libre', 'Frank Ruhl Libre', serif">David / Hebrew</option>
                </select>
              </label>
              <label class="ep-fld">${epT('Align', 'Alignement', 'Alineación')}
                <select class="ep-q-align">
                  <option value="justify">${epT('Justify', 'Justifié', 'Justificado')}</option>
                  <option value="left">${epT('Left', 'Gauche', 'Izquierda')}</option>
                  <option value="right">${epT('Right', 'Droite', 'Derecha')}</option>
                  <option value="center">${epT('Center', 'Centré', 'Centrado')}</option>
                </select>
              </label>
            </div>
            <div class="ep-fld-row">
              <label class="ep-fld">${epT('Line height', 'Interligne', 'Interlineado')}<input type="number" class="ep-q-lh" value="1.7" step="0.05" min="1.1" max="2.5"></label>
              <label class="ep-fld">${epT('Indent (em)', 'Retrait (em)', 'Sangría (em)')}<input type="number" class="ep-q-ind" value="1.4" step="0.2" min="0" max="3"></label>
            </div>
            <button type="button" class="btn-win ep-q-apply" style="width:100%;font-size:.75rem">${epT('Apply typography', 'Appliquer la typographie', 'Aplicar tipografía')}</button>
          </div>

          <div class="ep-card" style="flex:1;min-height:220px">
            <div class="ep-card-head">
              <span>💻 ${epT('Custom CSS', 'Feuille CSS avancée', 'CSS personalizado')}</span>
              <button type="button" class="cmd-btn ep-css-reset" style="font-size:.69rem">↺ Reset</button>
            </div>
            <textarea class="ep-css-ed" spellcheck="false" style="flex:1;min-height:190px;width:100%;font-family:Consolas,monospace;font-size:.74rem;padding:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);border-radius:7px">${escHtml(state.book.css || '')}</textarea>
          </div>
        `;
        const ed = sideBody.querySelector('.ep-css-ed');
        ed.oninput = (e) => { state.book.css = e.target.value; markDirty(true); scheduleLivePreview(); };
        sideBody.querySelectorAll('.ep-css-pre').forEach(btn => btn.onclick = () => {
          const p = btn.dataset.p;
          state.book.css = CSS_PRESETS[p] || CSS_PRESETS.novel;
          ed.value = state.book.css;
          if (p === 'rtl') applyDirection('rtl');
          markDirty(true);
          updateLivePreview();
          showToast(epT('Book theme applied!', 'Thème CSS appliqué !', '¡Tema aplicado!'), 'ok');
        });
        sideBody.querySelector('.ep-css-reset').onclick = () => {
          state.book.css = CSS_PRESETS.novel;
          ed.value = state.book.css;
          markDirty(true);
          updateLivePreview();
        };
        sideBody.querySelector('.ep-q-apply').onclick = () => {
          const ff = sideBody.querySelector('.ep-q-font').value;
          const al = sideBody.querySelector('.ep-q-align').value;
          const lh = sideBody.querySelector('.ep-q-lh').value || '1.7';
          const ind = sideBody.querySelector('.ep-q-ind').value || '1.4';
          const dirRule = state.book.metadata.direction === 'rtl' ? 'direction: rtl; ' : '';
          state.book.css = `body { ${dirRule}font-family: ${ff}; line-height: ${lh}; margin: 1.4em; text-align: ${al}; }\nh1, h2, h3 { text-align: center; margin: 1.4em 0 0.7em; page-break-after: avoid; }\np { text-indent: ${ind}em; margin: 0.4em 0; }\nblockquote { margin: 1em 2em; font-style: italic; }` + BASE_EDITORIAL_CSS;
          ed.value = state.book.css;
          markDirty(true);
          updateLivePreview();
          showToast(epT('Typography updated!', 'Typographie appliquée !', '¡Tipografía actualizada!'), 'ok');
        };

      } else if (state.sideTab === 'stats') {
        syncChapterFromEditor();
        const chCounts = state.book.chapters.map(c => countWords(U().stripHtmlToText(c.html)));
        const totalW = chCounts.reduce((a, v) => a + v, 0);
        const maxW = Math.max(1, ...chCounts);
        const pages = Math.max(1, Math.ceil(totalW / 275));
        const mins = Math.max(1, Math.ceil(totalW / 220));
        const doneCnt = state.book.chapters.filter(c => c.status === 'done').length;
        const pct = state.wordGoal > 0 ? Math.min(100, Math.round((totalW / state.wordGoal) * 100)) : 0;
        const issues = validateEpubBook(state.book);

        sideBody.innerHTML = `
          <div class="ep-card">
            <div class="ep-card-head"><span>📊 ${epT('Book Progress', 'Avancement du livre', 'Progreso del libro')}</span></div>
            <div class="ep-kpi-grid">
              <div class="ep-kpi-box"><span>${epT('Words', 'Mots', 'Palabras')}</span><strong>${totalW.toLocaleString()}</strong></div>
              <div class="ep-kpi-box"><span>${epT('Est. pages', 'Pages est.', 'Páginas')}</span><strong>~${pages}</strong></div>
              <div class="ep-kpi-box"><span>${epT('Read time', 'Lecture', 'Lectura')}</span><strong>~${mins} min</strong></div>
              <div class="ep-kpi-box"><span>${epT('Completed', 'Terminés', 'Listos')}</span><strong>${doneCnt}/${state.book.chapters.length}</strong></div>
            </div>
            <div style="display:flex;align-items:center;gap:6px;font-size:.74rem;margin-top:2px">
              <span>🎯 ${epT('Goal:', 'Objectif :', 'Meta:')}</span>
              <input type="number" class="ep-goal-inp" value="${state.wordGoal}" min="100" step="500" style="width:92px;padding:3px 6px;font-size:.74rem;border-radius:6px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border)">
              <strong style="margin-left:auto">${pct}%</strong>
            </div>
            <div class="bar"><div style="width:${pct}%"></div></div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head"><span>📑 ${epT('Words per chapter', 'Mots par chapitre', 'Palabras por capítulo')}</span></div>
            <div style="display:flex;flex-direction:column;gap:5px">
              ${state.book.chapters.map((c, i) => {
                const sm = statusMeta(c.status || 'draft');
                return `
                  <div class="ep-bar-row" data-i="${i}" style="cursor:pointer">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:.72rem">
                      <span style="display:flex;align-items:center;gap:5px;min-width:0"><span class="ep-ch-dot ${sm.cls}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${i + 1}. ${escHtml(c.title)}</span></span>
                      <strong>${chCounts[i]}</strong>
                    </div>
                    <div class="bar" style="height:5px;margin-top:2px"><div style="width:${Math.round((chCounts[i] / maxW) * 100)}%"></div></div>
                  </div>`;
              }).join('')}
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head">
              <span>✅ ${epT('EPUB 3 Validator', 'Validateur EPUB 3', 'Validador EPUB 3')} (${issues.length})</span>
              <button type="button" class="cmd-btn ep-repair-all" style="font-size:.69rem" title="${epT('Auto-repair XHTML tags in all chapters', 'Réparer automatiquement le XHTML', 'Reparar XHTML')}">🔧 ${epT('Repair', 'Réparer', 'Reparar')}</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px">
              ${issues.length
                ? issues.map((iss, idx) => `
                  <div class="ep-issue ep-iss-${iss.level}" data-ii="${idx}">
                    <span>${iss.level === 'err' ? '❌' : (iss.level === 'warn' ? '⚠️' : 'ℹ️')} ${escHtml(iss.msg)}</span>
                  </div>`).join('')
                : `<div style="padding:8px;border-radius:7px;background:rgba(22,163,74,0.16);border:1px solid var(--ok);font-size:.75rem">✅ ${epT('No issues found! Book is EPUB 3 ready.', 'Aucun problème détecté ! Le livre est prêt à publier.', '¡Sin problemas! El libro está listo.')}</div>`}
            </div>
          </div>
        `;
        sideBody.querySelector('.ep-goal-inp').onchange = (e) => {
          state.wordGoal = Math.max(100, parseInt(e.target.value, 10) || 20000);
          localStorage.setItem(goalKey, String(state.wordGoal));
          updateStats();
          renderSidebar();
        };
        sideBody.querySelectorAll('.ep-bar-row').forEach(row => row.onclick = () => {
          syncChapterFromEditor();
          loadChapterToEditor(parseInt(row.dataset.i, 10));
        });
        sideBody.querySelectorAll('.ep-issue').forEach(el => el.onclick = () => {
          const iss = issues[parseInt(el.dataset.ii, 10)];
          if (!iss) return;
          if (typeof iss.chIdx === 'number') {
            syncChapterFromEditor();
            loadChapterToEditor(iss.chIdx);
          }
          if (iss.tab) { state.sideTab = iss.tab; renderSidebar(); }
        });
        sideBody.querySelector('.ep-repair-all').onclick = () => {
          syncChapterFromEditor();
          state.book.chapters.forEach(c => { c.html = repairChapterXhtml(c.html); });
          markDirty(true);
          loadChapterToEditor(state.curCh);
          renderSidebar();
          showToast(epT('XHTML normalized across all chapters!', 'XHTML nettoyé et réparé sur tous les chapitres !', '¡XHTML reparado en todos los capítulos!'), 'ok');
        };

      } else {
        sideBody.innerHTML = `
          <div class="ep-card">
            <div class="ep-card-head"><span>📤 ${epT('Quick Export', 'Export rapide', 'Exportación rápida')}</span></div>
            <button type="button" class="btn-win ep-exp-btn" data-fmt="pdf" style="width:100%">📕 ${epT('Print / Book PDF', 'Imprimer / PDF Livre', 'Imprimir / PDF')}</button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">
              <button type="button" class="btn-win sec ep-exp-btn" data-fmt="html" style="font-size:.74rem">🌐 HTML</button>
              <button type="button" class="btn-win sec ep-exp-btn" data-fmt="md" style="font-size:.74rem">📝 Markdown</button>
              <button type="button" class="btn-win sec ep-exp-btn" data-fmt="txt" style="font-size:.74rem">📄 TXT</button>
              <button type="button" class="btn-win sec ep-open-reader" style="font-size:.74rem">👁️ ${epT('Reader', 'Liseuse', 'Lector')}</button>
            </div>
            <div style="display:flex;gap:5px">
              <button type="button" class="btn-win sec ep-exp-btn" data-fmt="json" style="flex:1;font-size:.73rem">💾 ${epT('Backup JSON', 'Projet JSON', 'Backup JSON')}</button>
              <button type="button" class="btn-win sec ep-imp-json" style="flex:1;font-size:.73rem">📂 ${epT('Load JSON', 'Charger JSON', 'Cargar JSON')}</button>
              <input type="file" class="ep-imp-json-inp" accept=".json" style="display:none">
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head"><span>⚙️ ${epT('Server Conversion (Calibre)', 'Conversion serveur (Calibre)', 'Conversión (Calibre)')}</span></div>
            <div class="ep-card-sub">${epT('Convert and save directly into your IsrBox folder.', 'Convertit et enregistre directement dans votre dossier IsrBox.', 'Convierte y guarda en tu carpeta IsrBox.')}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px">
              <button type="button" class="btn-win ep-srv-conv" data-fmt="docx" style="font-size:.73rem">📘 DOCX</button>
              <button type="button" class="btn-win ep-srv-conv" data-fmt="pdf" style="font-size:.73rem">📕 PDF</button>
              <button type="button" class="btn-win ep-srv-conv" data-fmt="mobi" style="font-size:.73rem">📱 MOBI</button>
              <button type="button" class="btn-win sec ep-srv-conv" data-fmt="azw3" style="font-size:.73rem">📖 AZW3</button>
              <button type="button" class="btn-win sec ep-srv-conv" data-fmt="odt" style="font-size:.73rem">📄 ODT</button>
              <button type="button" class="btn-win sec ep-srv-conv" data-fmt="rtf" style="font-size:.73rem">📝 RTF</button>
            </div>
          </div>

          <div class="ep-card">
            <div class="ep-card-head"><span>📥 ${epT('Import Document → EPUB', 'Importer un document → EPUB', 'Importar → EPUB')}</span></div>
            <div class="ep-card-sub">${epT('Convert Word, PDF, MOBI, AZW3, ODT or FB2 into an editable EPUB.', 'Convertit un fichier Word, PDF, MOBI, ODT ou FB2 en EPUB éditable.', 'Convierte Word, PDF, MOBI u ODT en un EPUB editable.')}</div>
            <button type="button" class="btn-win sec ep-srv-imp" style="width:100%;font-size:.75rem">📥 ${epT('Choose file to import...', 'Choisir un fichier à importer...', 'Elegir archivo...')}</button>
            <input type="file" class="ep-srv-imp-inp" accept=".docx,.odt,.mobi,.azw3,.rtf,.fb2,.pdf,.epub" style="display:none">
          </div>
        `;
        sideBody.querySelectorAll('.ep-exp-btn').forEach(btn => btn.onclick = () => exportBookAs(btn.dataset.fmt));
        sideBody.querySelector('.ep-open-reader').onclick = openFullEreaderModal;

        const impJsonInp = sideBody.querySelector('.ep-imp-json-inp');
        sideBody.querySelector('.ep-imp-json').onclick = () => impJsonInp.click();
        impJsonInp.onchange = (e) => {
          const f = e.target.files[0]; if (!f) return;
          const rd = new FileReader();
          rd.onload = () => {
            try {
              const parsed = JSON.parse(String(rd.result || '{}'));
              if (!parsed || !Array.isArray(parsed.chapters) || !parsed.chapters.length) throw new Error('Invalid project file');
              state.book = parsed;
              markDirty(true);
              state.sideTab = 'chapters';
              loadChapterToEditor(0);
              showToast(epT('Project loaded!', 'Projet chargé !', '¡Proyecto cargado!'), 'ok');
            } catch (err) {
              showToast(epT('Invalid JSON project file.', 'Fichier projet JSON invalide.', 'Archivo JSON inválido.'), 'err');
            }
          };
          rd.readAsText(f);
          impJsonInp.value = '';
        };

        sideBody.querySelectorAll('.ep-srv-conv').forEach(btn => btn.onclick = async () => {
          syncChapterFromEditor();
          const fmt = btn.dataset.fmt;
          const origTxt = btn.textContent;
          btn.disabled = true; btn.textContent = '⏳...';
          const curRel = pathInp.value.trim() || state.rel || 'book.epub';
          const slash = curRel.lastIndexOf('/');
          const relDir = slash >= 0 ? curRel.slice(0, slash) : '';
          const baseName = slash >= 0 ? curRel.slice(slash + 1) : curRel;
          const res = await postExplorerAction({
            action: 'ajax_epub_convert',
            share: state.share || 'home',
            rel_dir: relDir,
            base_name: baseName,
            out_fmt: fmt,
            payload: JSON.stringify(state.book)
          });
          btn.disabled = false; btn.textContent = origTxt;
          if (!res.ok) { showAjaxError(res.error || 'Conversion error'); return; }
          showToast(epT(`Converted & saved: ${res.name}`, `Converti & enregistré : ${res.name}`, `Convertido y guardado: ${res.name}`), 'ok');
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          window.location.href = `/?share=${encodeURIComponent(state.share || 'home')}&download_file=${encodeURIComponent(res.rel)}`;
        });

        const srvImpInp = sideBody.querySelector('.ep-srv-imp-inp');
        const srvImpBtn = sideBody.querySelector('.ep-srv-imp');
        srvImpBtn.onclick = () => srvImpInp.click();
        srvImpInp.onchange = async (e) => {
          const f = e.target.files[0]; if (!f) return;
          const origTxt = srvImpBtn.textContent;
          srvImpBtn.disabled = true;
          srvImpBtn.textContent = '⏳ ' + epT('Converting to EPUB...', 'Conversion en EPUB...', 'Convirtiendo...');
          const fd = new FormData();
          fd.append('csrf', CSRF_TOKEN);
          fd.append('action', 'ajax_epub_import');
          fd.append('file', f);
          try {
            const r = await fetch('/', { method: 'POST', body: fd });
            const res = await r.json();
            if (!res.ok) { showAjaxError(res.error || 'Import error'); }
            else {
              state.book.metadata = Object.assign(templates.blank().metadata, res.metadata || {});
              state.book.chapters = (res.chapters && res.chapters.length) ? res.chapters : state.book.chapters;
              state.book.css = res.css || state.book.css;
              state.book.cover_b64 = res.cover_b64 || '';
              state.isBoundToFile = false;
              markDirty(true);
              pathInp.value = res.name || (f.name.replace(/\.[^.]+$/, '') + '.epub');
              state.sideTab = 'chapters';
              loadChapterToEditor(0);
              showToast(epT(`Imported "${f.name}" as EPUB!`, `« ${f.name} » importé en EPUB !`, `¡«${f.name}» importado como EPUB!`), 'ok');
            }
          } catch (err) {
            showAjaxError('Network error during import');
          } finally {
            srvImpBtn.disabled = false;
            srvImpBtn.textContent = origTxt;
            srvImpInp.value = '';
          }
        };
      }
    }

    // Sidebar tab & toggle clicks
    sidebar.querySelectorAll('.ep-stab').forEach(btn => btn.onclick = () => {
      syncChapterFromEditor();
      state.sideTab = btn.dataset.st;
      renderSidebar();
    });
    b.querySelector('.ep-toggle-side').onclick = () => {
      state.sidebarOpen = !state.sidebarOpen;
      sidebar.classList.toggle('collapsed', !state.sidebarOpen);
    };

    // New book from template menu
    b.querySelectorAll('.ep-new-item').forEach(btn => btn.onclick = () => {
      closeAllDrops();
      const k = btn.dataset.tpl;
      if (!k || !templates[k]) return;
      if (state.dirty && !confirm(epT('Start a new book? Unsaved changes in this window will be replaced.', 'Créer un nouveau livre ? Les modifications non enregistrées seront remplacées.', '¿Crear un libro nuevo? Los cambios sin guardar se perderán.'))) return;
      state.book = templates[k]();
      state.isBoundToFile = false;
      state.rel = '';
      state.name = 'book.epub';
      markDirty(true);
      pathInp.value = 'book.epub';
      dlBtn.style.display = 'none';
      state.sideTab = 'chapters';
      loadChapterToEditor(0);
    });

    async function loadEpubFromServer(sh, itemRel, fname) {
      const res = await postExplorerAction({ action: 'ajax_epub_read', share: sh, item_rel: itemRel });
      if (!res.ok) { showAjaxError(res.error || epT('EPUB open error', 'Erreur ouverture EPUB', 'Error al abrir EPUB')); return; }
      state.share = sh;
      state.rel = res.rel || itemRel;
      state.name = res.name || fname || itemRel.split('/').pop();
      state.isBoundToFile = true;
      markDirty(false);
      state.book.metadata = Object.assign(templates.blank().metadata, res.metadata || {});
      state.book.chapters = (res.chapters && res.chapters.length) ? res.chapters : templates.blank().chapters;
      state.book.css = res.css || CSS_PRESETS.novel;
      state.book.cover_b64 = res.cover_b64 || '';
      pathInp.value = state.rel;
      dlBtn.style.display = 'inline-flex';
      loadChapterToEditor(0);
    }

    b.querySelector('.ep-open').onclick = () => {
      U().openServerFileModal({
        mode: 'open',
        title: '📖 ' + epT('Open EPUB book from server', 'Ouvrir un livre EPUB du serveur', 'Abrir EPUB del servidor'),
        initialShare: state.share,
        filterFn: (fname) => window.isEpubFile(fname),
        onConfirm: (sh, itemRel, fname) => loadEpubFromServer(sh, itemRel, fname)
      });
    };

    async function performSave(targetShare, targetRel) {
      syncChapterFromEditor();
      const res = await postExplorerAction({
        action: 'ajax_epub_save',
        share: targetShare,
        item_rel: targetRel,
        payload: JSON.stringify(state.book)
      });
      if (!res.ok) { showAjaxError(res.error || epT('EPUB save error', 'Erreur sauvegarde EPUB', 'Error al guardar EPUB')); return; }
      state.share = targetShare;
      state.rel = res.rel;
      state.name = res.name;
      state.isBoundToFile = true;
      markDirty(false);
      pathInp.value = res.rel;
      dlBtn.style.display = 'inline-flex';
      localStorage.removeItem(draftKey);
      draftBar.style.display = 'none';
      autoSaveLbl.textContent = '';
      updateStats();
      showToast(epT('EPUB saved!', 'EPUB enregistré !', '¡EPUB guardado!'), 'ok');
      if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
    }

    async function saveBook(forceModal = false) {
      const typedRel = pathInp.value.trim();
      const changedPath = state.isBoundToFile && typedRel && typedRel !== state.rel;
      if (forceModal || !state.isBoundToFile || changedPath) {
        U().openServerFileModal({
          mode: 'save',
          title: '💾 ' + epT('Save EPUB book', 'Enregistrer le livre EPUB', 'Guardar libro EPUB'),
          initialShare: state.share,
          initialRel: typedRel || state.rel || state.name,
          defaultExt: '.epub',
          forceExt: '.epub',
          placeholder: 'my-book.epub',
          onConfirm: (sh, fullRel) => performSave(sh, fullRel)
        });
      } else {
        await performSave(state.share, state.rel);
      }
    }

    b.querySelector('.ep-save').onclick = () => saveBook(false);
    b.querySelector('.ep-saveas').onclick = () => saveBook(true);
    dlBtn.onclick = () => {
      if (state.rel) window.location.href = `/?share=${encodeURIComponent(state.share)}&download_file=${encodeURIComponent(state.rel)}`;
    };

    b.querySelectorAll('.ep-view-btn').forEach(btn => btn.onclick = () => setViewMode(btn.dataset.vm));
    b.querySelector('.ep-reader-modal-btn').onclick = openFullEreaderModal;
    b.querySelector('.ep-zin').onclick = () => { state.fontSize = Math.min(30, state.fontSize + 2); richEl.style.fontSize = xhtmlEl.style.fontSize = state.fontSize + 'px'; };
    b.querySelector('.ep-zout').onclick = () => { state.fontSize = Math.max(11, state.fontSize - 2); richEl.style.fontSize = xhtmlEl.style.fontSize = state.fontSize + 'px'; };
    b.querySelector('.ep-ch-prev').onclick = () => { if (state.curCh > 0) { syncChapterFromEditor(); loadChapterToEditor(state.curCh - 1); } };
    b.querySelector('.ep-ch-next').onclick = () => { if (state.curCh < state.book.chapters.length - 1) { syncChapterFromEditor(); loadChapterToEditor(state.curCh + 1); } };
    b.querySelector('.ep-ch-split-cursor').onclick = splitChapterAtCursor;

    // Chapter Status cycling & Author Notes Drawer
    statusPill.onclick = () => {
      const ch = state.book.chapters[state.curCh];
      if (!ch) return;
      const curIdx = STATUS_ORDER.indexOf(ch.status || 'draft');
      ch.status = STATUS_ORDER[(curIdx + 1) % STATUS_ORDER.length];
      markDirty(true);
      updateChapterStatusPill();
      updateStats();
      if (state.sideTab === 'chapters' || state.sideTab === 'stats') renderSidebar();
    };
    noteToggleBtn.onclick = () => {
      state.notesOpen = !state.notesOpen;
      noteDrawer.classList.toggle('open', state.notesOpen);
      updateChapterStatusPill();
      if (state.notesOpen) noteInp.focus();
    };
    b.querySelector('.ep-notes-close').onclick = () => {
      state.notesOpen = false;
      noteDrawer.classList.remove('open');
      updateChapterStatusPill();
    };
    noteInp.oninput = () => {
      const ch = state.book.chapters[state.curCh];
      if (ch) { ch.note = noteInp.value; markDirty(true); updateChapterStatusPill(); }
    };

    // Direction toggle button
    dirBtn.onclick = () => {
      const next = state.book.metadata.direction === 'rtl' ? 'ltr' : 'rtl';
      applyDirection(next);
      markDirty(true);
      updateLivePreview();
      if (state.sideTab === 'meta') renderSidebar();
      showToast(next === 'rtl'
        ? epT('Reading direction set to RTL (Right-to-Left).', 'Sens de lecture : Droite à Gauche (RTL).', 'Dirección: Derecha a Izquierda (RTL).')
        : epT('Reading direction set to LTR (Left-to-Right).', 'Sens de lecture : Gauche à Droite (LTR).', 'Dirección: Izquierda a Derecha (LTR).'), 'ok');
    };

    // XHTML toolbar actions
    b.querySelector('.ep-xhtml-fmt').onclick = () => {
      xhtmlEl.value = prettyFormatXhtml(xhtmlEl.value);
      markDirty(true);
      showToast(epT('XHTML formatted!', 'XHTML indenté !', '¡XHTML formateado!'), 'ok');
    };
    b.querySelector('.ep-xhtml-chk').onclick = () => {
      const err = checkXhtmlWellFormed(xhtmlEl.value);
      if (!err) showToast(epT('Valid XHTML!', 'XHTML parfaitement valide !', '¡XHTML válido!'), 'ok');
      else showToast(epT('XHTML issue: ', 'Erreur XHTML : ', 'Error XHTML: ') + err, 'err');
    };

    focusBtn.onclick = () => {
      state.focusMode = !state.focusMode;
      sidebar.classList.toggle('collapsed', state.focusMode || !state.sidebarOpen);
      fmtBar.style.display = (state.focusMode || state.viewMode === 'xhtml') ? 'none' : 'flex';
      focusBtn.classList.toggle('primary', state.focusMode);
    };

    b.querySelector('.ep-speak').onclick = () => {
      closeAllDrops();
      if (!window.speechSynthesis) { showToast('TTS unavailable', 'err'); return; }
      if (state.speaking) {
        window.speechSynthesis.cancel();
        state.speaking = false;
        speakLbl.textContent = epT('Read chapter aloud (TTS)', 'Lire le chapitre à voix haute', 'Leer en voz alta');
        return;
      }
      const txt = (state.viewMode === 'xhtml' ? U().stripHtmlToText(xhtmlEl.value) : richEl.innerText).trim();
      if (!txt) return;
      const u = new SpeechSynthesisUtterance(txt.slice(0, 15000));
      u.lang = state.book.metadata.language || (typeof getUILocale === 'function' ? getUILocale() : (langVal === 'fr' ? 'fr-FR' : langVal === 'es' ? 'es-ES' : 'en-US'));
      u.onend = () => {
        state.speaking = false;
        speakLbl.textContent = epT('Read chapter aloud (TTS)', 'Lire le chapitre à voix haute', 'Leer en voz alta');
      };
      state.speaking = true;
      speakLbl.textContent = epT('Stop reading aloud', 'Arrêter la lecture vocale', 'Detener lectura');
      window.speechSynthesis.speak(u);
    };

    // Live preview controls
    b.querySelectorAll('.ep-lth').forEach(btn => btn.onclick = () => { state.previewTheme = btn.dataset.th; updateLivePreview(); });
    b.querySelector('.ep-lsize').onchange = (e) => { liveFrame.style.width = e.target.value; };

    // Whole-book Find & Replace
    const findIn = b.querySelector('.ep-find-in');
    const replIn = b.querySelector('.ep-repl-in');
    const caseCb = b.querySelector('.ep-find-case');
    const allBookCb = b.querySelector('.ep-find-allbook');
    const findInfo = b.querySelector('.ep-find-info');
    b.querySelector('.ep-find-btn').onclick = () => { findBar.classList.toggle('open'); if (findBar.classList.contains('open')) findIn.focus(); };
    b.querySelector('.ep-find-close').onclick = () => findBar.classList.remove('open');

    let lastSearchChapter = -1;
    b.querySelector('.ep-find-go').onclick = () => {
      const q = findIn.value;
      if (!q) return;
      syncChapterFromEditor();
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseCb.checked ? 'g' : 'gi');
      let totalHits = 0;
      const matchingChs = [];
      state.book.chapters.forEach((c, idx) => {
        const m = U().stripHtmlToText(c.html).match(rx);
        if (m && m.length) { totalHits += m.length; matchingChs.push(idx); }
      });
      findInfo.textContent = `${totalHits} ${epT('hit(s)', 'résultat(s)', 'resultado(s)')} (${matchingChs.length} ch.)`;
      if (matchingChs.length) {
        const nextCh = matchingChs.find(i => i > lastSearchChapter) ?? matchingChs[0];
        lastSearchChapter = nextCh;
        if (nextCh !== state.curCh) loadChapterToEditor(nextCh);
      }
    };
    b.querySelector('.ep-repl-go').onclick = () => {
      const q = findIn.value;
      if (!q) return;
      syncChapterFromEditor();
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseCb.checked ? 'g' : 'gi');
      let count = 0;
      const targets = allBookCb.checked ? state.book.chapters : [state.book.chapters[state.curCh]];
      targets.forEach(c => {
        const m = c.html.match(rx);
        if (m) count += m.length;
        c.html = c.html.replace(rx, replIn.value);
      });
      markDirty(true);
      loadChapterToEditor(state.curCh);
      findInfo.textContent = `${count} ${epT('replaced', 'remplacé(s)', 'reemplazado(s)')}`;
      showToast(epT(`Replaced ${count} occurrence(s).`, `${count} occurrence(s) remplacée(s).`, `${count} coincidencia(s) reemplazada(s).`), 'ok');
    };

    // Formatting Ribbon bindings
    fmtBar.querySelectorAll('[data-cmd]').forEach(btn => btn.onclick = () => {
      closeAllDrops();
      restoreSelection();
      document.execCommand(btn.dataset.cmd, false, null);
      markDirty(true); updateStats(); scheduleLivePreview(); refreshFmtState();
    });
    blkSel.onchange = () => {
      restoreSelection();
      document.execCommand('formatBlock', false, blkSel.value);
      markDirty(true); updateStats(); scheduleLivePreview(); refreshFmtState();
    };
    fmtBar.querySelector('.ep-fore-color').oninput = (e) => { restoreSelection(); document.execCommand('foreColor', false, e.target.value); markDirty(true); scheduleLivePreview(); };
    fmtBar.querySelector('.ep-hilite-color').oninput = (e) => {
      restoreSelection();
      if (!document.execCommand('hiliteColor', false, e.target.value)) document.execCommand('backColor', false, e.target.value);
      markDirty(true); scheduleLivePreview();
    };

    // Insert Menu Actions
    fmtBar.querySelector('.ep-ins-scene').onclick = () => {
      closeAllDrops(); restoreSelection();
      document.execCommand('insertHTML', false, '<p class="scene-break">* * *</p><p></p>');
      markDirty(true); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-dropcap').onclick = () => {
      closeAllDrops(); restoreSelection();
      const sel = window.getSelection();
      const txt = sel ? sel.toString().trim() : '';
      if (!txt) {
        showToast(epT('Select the first letter of a paragraph first.', 'Sélectionnez d\'abord la première lettre d\'un paragraphe.', 'Selecciona primero la primera letra.'), 'err');
        return;
      }
      document.execCommand('insertHTML', false, `<span class="dropcap">${escHtml(txt[0])}</span>${escHtml(txt.slice(1))}`);
      markDirty(true); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-callout').onclick = () => {
      closeAllDrops(); restoreSelection();
      document.execCommand('insertHTML', false, `<aside class="callout"><p><strong>💡 ${epT('Note', 'Remarque', 'Nota')} :</strong> ${epT('Write your callout text here...', 'Saisissez votre encadré ici...', 'Escribe tu texto aquí...')}</p></aside><p></p>`);
      markDirty(true); updateStats(); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-epigraph').onclick = () => {
      closeAllDrops(); restoreSelection();
      document.execCommand('insertHTML', false, `<blockquote class="epigraph"><p>« ${epT('A memorable quote to open the chapter.', 'Une citation marquante pour ouvrir le chapitre.', 'Una cita memorable para abrir el capítulo.')} »</p><p>— ${epT('Author', 'Auteur', 'Autor')}</p></blockquote><p></p>`);
      markDirty(true); updateStats(); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-footnote').onclick = () => {
      closeAllDrops(); saveSelection();
      const noteText = prompt(epT('Footnote text:', 'Texte de la note de bas de page :', 'Texto de la nota al pie:'));
      if (!noteText || !noteText.trim()) return;
      const existing = (richEl.innerHTML.match(/id="fn-\d+"/g) || []).length + 1;
      restoreSelection();
      document.execCommand('insertHTML', false, `<sup><a epub:type="noteref" href="#fn-${existing}">[${existing}]</a></sup>`);
      richEl.insertAdjacentHTML('beforeend', `<aside id="fn-${existing}" epub:type="footnote" class="footnote"><p><strong>[${existing}]</strong> ${escHtml(noteText.trim())}</p></aside>`);
      markDirty(true); updateStats(); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-pagebreak').onclick = () => {
      closeAllDrops(); restoreSelection();
      document.execCommand('insertHTML', false, '<div class="page-break"></div><p></p>');
      markDirty(true); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-code').onclick = () => {
      closeAllDrops(); restoreSelection();
      document.execCommand('insertHTML', false, `<pre><code>${epT('// Your code here', '// Votre code ici', '// Tu código aquí')}</code></pre><p></p>`);
      markDirty(true); updateStats(); scheduleLivePreview();
    };

    const imgInp = fmtBar.querySelector('.ep-ins-img-inp');
    fmtBar.querySelector('.ep-ins-img').onclick = () => { closeAllDrops(); saveSelection(); imgInp.click(); };
    imgInp.onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const caption = prompt(epT('Image caption (optional):', 'Légende de l\'image (optionnel) :', 'Pie de foto (opcional):'), '') || '';
      const rd = new FileReader();
      rd.onload = () => {
        restoreSelection();
        const capHtml = caption.trim() ? `<figcaption>${escHtml(caption.trim())}</figcaption>` : '';
        document.execCommand('insertHTML', false, `<figure><img src="${rd.result}" alt="${escHtml(caption.trim() || f.name)}" style="max-width:100%;height:auto;border-radius:4px"/>${capHtml}</figure><p></p>`);
        markDirty(true); updateStats(); scheduleLivePreview();
      };
      rd.readAsDataURL(f);
      imgInp.value = '';
    };
    fmtBar.querySelector('.ep-ins-img-srv').onclick = () => {
      closeAllDrops(); saveSelection();
      U().openServerFileModal({
        mode: 'open',
        title: '🖼️ ' + epT('Insert image from IsrBox', 'Insérer une image depuis IsrBox', 'Insertar imagen desde IsrBox'),
        initialShare: state.share,
        filterFn: (fname) => /\.(jpe?g|png|webp|gif)$/i.test(fname),
        onConfirm: async (sh, itemRel, fname) => {
          try {
            const dataUrl = await fetchServerImageAsDataUrl(sh, itemRel);
            const caption = prompt(epT('Image caption (optional):', 'Légende de l\'image (optionnel) :', 'Pie de foto (opcional):'), '') || '';
            restoreSelection();
            const capHtml = caption.trim() ? `<figcaption>${escHtml(caption.trim())}</figcaption>` : '';
            document.execCommand('insertHTML', false, `<figure><img src="${dataUrl}" alt="${escHtml(caption.trim() || fname || 'image')}" style="max-width:100%;height:auto;border-radius:4px"/>${capHtml}</figure><p></p>`);
            markDirty(true); updateStats(); scheduleLivePreview();
          } catch (err) {
            showAjaxError(epT('Could not load image from IsrBox.', 'Impossible de charger l\'image.', 'Error al cargar la imagen.'));
          }
        }
      });
    };
    fmtBar.querySelector('.ep-ins-tbl').onclick = () => {
      closeAllDrops(); saveSelection();
      const dim = prompt(epT('Table dimensions (rows x cols, e.g. 3x3):', 'Dimensions (lignes x colonnes, ex : 3x3) :', 'Dimensiones (filas x cols, ej. 3x3):'), '3x3');
      if (!dim) return;
      const m = dim.match(/(\d+)\s*[xX×,]\s*(\d+)/);
      const rows = Math.max(1, Math.min(20, parseInt(m ? m[1] : 3, 10)));
      const cols = Math.max(1, Math.min(12, parseInt(m ? m[2] : 3, 10)));
      let html = '<table style="border-collapse:collapse;width:100%;margin:10px 0"><tbody>';
      for (let r = 0; r < rows; r++) {
        html += '<tr>';
        for (let c = 0; c < cols; c++) {
          const tag = r === 0 ? 'th' : 'td';
          const bg = r === 0 ? 'background:#e5e7eb;font-weight:600;' : '';
          html += `<${tag} style="border:1px solid #9ca3af;padding:6px 8px;${bg}">${r === 0 ? 'Col ' + (c + 1) : '&nbsp;'}</${tag}>`;
        }
        html += '</tr>';
      }
      html += '</tbody></table><p></p>';
      restoreSelection();
      document.execCommand('insertHTML', false, html);
      markDirty(true); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-link').onclick = () => {
      closeAllDrops(); saveSelection();
      const rawUrl = prompt(epT('Link URL (https://...):', 'URL du lien (https://...) :', 'URL del enlace (https://...):'), 'https://');
      const url = (rawUrl || '').trim();
      if (!url || url === 'https://') return;
      if (!/^(?:https?:\/\/|mailto:|#)/i.test(url)) {
        showToast(epT('Only http://, https://, mailto: or # anchors are allowed.', 'Seuls http://, https://, mailto: ou ancres # sont autorisés.', 'Solo se permiten http://, https://, mailto: o #.'), 'err');
        return;
      }
      restoreSelection();
      const sel = window.getSelection();
      if (sel && sel.toString().trim()) document.execCommand('createLink', false, url);
      else {
        const lbl = prompt(epT('Link text:', 'Texte du lien :', 'Texto del enlace:'), url) || url;
        document.execCommand('insertHTML', false, `<a href="${escHtml(url)}">${escHtml(lbl)}</a>`);
      }
      markDirty(true); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-chlink').onclick = () => {
      closeAllDrops(); saveSelection();
      const listTxt = state.book.chapters.map((c, i) => `${i + 1}. ${c.title}`).join('\n');
      const ans = prompt(epT(`Target chapter number:\n${listTxt}`, `Numéro du chapitre cible :\n${listTxt}`, `Número de capítulo destino:\n${listTxt}`), '1');
      const num = parseInt(ans || '', 10);
      if (!num || num < 1 || num > state.book.chapters.length) return;
      const targetCh = state.book.chapters[num - 1];
      const href = `chap_${num}.xhtml`;
      restoreSelection();
      const sel = window.getSelection();
      if (sel && sel.toString().trim()) document.execCommand('createLink', false, href);
      else document.execCommand('insertHTML', false, `<a href="${href}">${escHtml(targetCh.title)}</a>`);
      markDirty(true); scheduleLivePreview();
    };

    // Writing Tools Menu Actions
    fmtBar.querySelector('.ep-smart-typo').onclick = () => {
      closeAllDrops();
      richEl.innerHTML = U().sanitizeHtml(applySmartTypography(richEl.innerHTML, state.book.metadata.language));
      markDirty(true); scheduleLivePreview();
      showToast(epT('Smart typography applied to chapter!', 'Typographie intelligente appliquée au chapitre !', '¡Tipografía aplicada al capítulo!'), 'ok');
    };
    fmtBar.querySelector('.ep-smart-typo-all').onclick = () => {
      closeAllDrops();
      syncChapterFromEditor();
      state.book.chapters.forEach(c => { c.html = applySmartTypography(c.html, state.book.metadata.language); });
      markDirty(true);
      loadChapterToEditor(state.curCh);
      showToast(epT('Smart typography applied to whole book!', 'Typographie intelligente appliquée à tout le livre !', '¡Tipografía aplicada a todo el libro!'), 'ok');
    };
    fmtBar.querySelector('.ep-clean-ws').onclick = () => {
      closeAllDrops();
      richEl.innerHTML = U().sanitizeHtml(cleanChapterWhitespace(richEl.innerHTML));
      markDirty(true); updateStats(); scheduleLivePreview();
      showToast(epT('Extra spaces & empty paragraphs cleaned!', 'Espaces doubles et lignes vides nettoyés !', '¡Espacios y líneas vacías limpiados!'), 'ok');
    };

    // Input & keyboard shortcuts
    richEl.addEventListener('input', () => { markDirty(true); scheduleUpdateStats(); scheduleLivePreview(); });
    xhtmlEl.addEventListener('input', () => { markDirty(true); scheduleUpdateStats(); scheduleLivePreview(); });
    chTitleInp.addEventListener('input', () => {
      if (state.book.chapters[state.curCh]) state.book.chapters[state.curCh].title = chTitleInp.value;
      markDirty(true);
      if (state.sideTab === 'chapters') renderSidebar();
    });
    b.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveBook(false); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); findBar.classList.add('open'); findIn.focus(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); exportBookAs('pdf'); }
    });

    // Auto-save draft every 20s
    function checkDraft() {
      try {
        const raw = localStorage.getItem(draftKey);
        if (!raw) return;
        const snap = JSON.parse(raw);
        if (!snap || !snap.ts || !snap.book) return;
        const dt = new Date(snap.ts).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        draftMsg.textContent = `💾 ${epT('Auto-saved book draft found', 'Brouillon de livre auto-sauvegardé trouvé', 'Borrador guardado encontrado')} (${dt}).`;
        draftBar.style.display = 'flex';
        b.querySelector('.ep-draft-restore').onclick = () => {
          state.book = snap.book;
          markDirty(true);
          draftBar.style.display = 'none';
          loadChapterToEditor(0);
          showToast(epT('Book draft restored!', 'Brouillon restauré !', '¡Borrador restaurado!'), 'ok');
        };
        b.querySelector('.ep-draft-discard').onclick = () => {
          localStorage.removeItem(draftKey);
          draftBar.style.display = 'none';
        };
      } catch (e) {}
    }

    const autoSaveTimer = setInterval(() => {
      if (!state.dirty) return;
      try {
        syncChapterFromEditor();
        localStorage.setItem(draftKey, JSON.stringify({ ts: Date.now(), book: state.book }));
        const hm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        autoSaveLbl.textContent = `${epT('Auto-draft:', 'Brouillon auto :', 'Auto-borrador:')} ${hm}`;
      } catch (e) {}
    }, 20000);

    meta.cleanups.push(() => {
      clearInterval(autoSaveTimer);
      clearTimeout(liveDebounce);
      clearTimeout(outlineDebounce);
      clearTimeout(statsDebounce);
      if (typeof closeActiveEreader === 'function') closeActiveEreader();
      document.removeEventListener('click', onDocClickCloseDrops);
      if (state.speaking && window.speechSynthesis) window.speechSynthesis.cancel();
    });

    if (!isNew) {
      loadEpubFromServer(state.share, state.rel, state.name).then(checkDraft);
    } else {
      loadChapterToEditor(0);
      renderSidebar();
      checkDraft();
    }

    return meta;
  }

  window.__epubStudioLoaded = true;
  window.openEpubEditor = function (share = 'home', rel = '', name = '') {
    return buildEpubStudio(share, rel, name);
  };
})();
