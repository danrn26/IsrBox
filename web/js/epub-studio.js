/* Dedicated EPUB Studio Application — Full-Featured EPUB 3 Authoring & Publishing Suite */
(function () {
  const U = () => window.EditorUtils;
  const epT = (en, fr, es) => U().t(en, fr, es);

  const BASE_EDITORIAL_CSS = `
.scene-break { text-align: center; margin: 1.6em 0; letter-spacing: 0.45em; color: #666; }
.dropcap { float: left; font-size: 3.2em; line-height: 0.85; padding: 4px 8px 0 0; font-weight: 700; }
.callout { border-left: 4px solid #3b82f6; background: #f3f6fb; padding: 0.9em 1.1em; margin: 1.2em 0; border-radius: 4px; }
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
p { text-indent: 1.1em; margin: 0.45em 0; }` + BASE_EDITORIAL_CSS
  };

  function getBookTemplates(userKey, langVal) {
    return {
      blank: () => ({
        metadata: { title: epT('Untitled Book', 'Livre sans titre'), subtitle: '', author: userKey, language: langVal, publisher: '', description: '', isbn: '', rights: '', subjects: '', pubdate: new Date().toISOString().slice(0, 10), series: '', series_index: '' },
        chapters: [{ id: 'chap_1', title: epT('Chapter 1', 'Chapitre 1'), html: `<h1>${epT('Chapter 1', 'Chapitre 1')}</h1><p></p>` }],
        css: CSS_PRESETS.novel,
        cover_b64: ''
      }),
      novel: () => ({
        metadata: { title: epT('My Novel', 'Mon Roman'), subtitle: epT('A Novel', 'Roman'), author: userKey, language: langVal, publisher: '', description: '', isbn: '', rights: `© ${new Date().getFullYear()} ${userKey}`, subjects: epT('Fiction, Novel', 'Fiction, Roman'), pubdate: new Date().toISOString().slice(0, 10), series: '', series_index: '' },
        chapters: [
          { id: 'chap_1', title: epT('Dedication', 'Dédicace'), html: `<p style="text-align:center;font-style:italic;margin-top:4em">${epT('For those who dream between the lines.', 'À celles et ceux qui rêvent entre les lignes.')}</p>` },
          { id: 'chap_2', title: epT('Prologue', 'Prologue'), html: `<h1>${epT('Prologue', 'Prologue')}</h1><p>${epT('The rain had been falling since dawn...', 'La pluie tombait sans relâche depuis l\'aube...')}</p>` },
          { id: 'chap_3', title: epT('Chapter 1', 'Chapitre 1', 'Capítulo 1'), html: `<h1>${epT('Chapter 1', 'Chapitre 1', 'Capítulo 1')}</h1><p>${epT('<span class="dropcap">I</span>t all began on an ordinary Tuesday.', '<span class="dropcap">I</span>l était une fois un mardi ordinaire.', '<span class="dropcap">T</span>odo comenzó un martes ordinario.')}</p>` }
        ],
        css: CSS_PRESETS.novel,
        cover_b64: ''
      }),
      tech: () => ({
        metadata: { title: epT('Technical Guide', 'Guide Technique'), subtitle: epT('Practical Handbook', 'Manuel pratique'), author: userKey, language: langVal, publisher: '', description: '', isbn: '', rights: `© ${new Date().getFullYear()} ${userKey}`, subjects: epT('Technology, Guide', 'Technologie, Guide'), pubdate: new Date().toISOString().slice(0, 10), series: '', series_index: '' },
        chapters: [
          { id: 'chap_1', title: epT('Preface', 'Préface'), html: `<h1>${epT('Preface', 'Préface')}</h1><p>${epT('Who this guide is for and how to read it.', 'À qui s\'adresse ce guide et comment l\'utiliser.')}</p><aside class="callout"><strong>💡 ${epT('Tip', 'Astuce')} :</strong> ${epT('Use the callout button for important notes.', 'Utilisez le bouton Encadré pour mettre en avant les points clés.')}</aside>` },
          { id: 'chap_2', title: epT('1. Getting Started', '1. Premiers pas'), html: `<h1>${epT('1. Getting Started', '1. Premiers pas')}</h1><p>${epT('Step-by-step introduction.', 'Introduction étape par étape.')}</p><pre><code># Example command\necho "Hello EPUB 3"</code></pre>` },
          { id: 'chap_3', title: epT('2. Reference', '2. Référence'), html: `<h1>${epT('2. Reference', '2. Référence')}</h1><p></p>` }
        ],
        css: CSS_PRESETS.tech,
        cover_b64: ''
      }),
      poetry: () => ({
        metadata: { title: epT('Collected Poems', 'Recueil de Poèmes'), subtitle: '', author: userKey, language: langVal, publisher: '', description: '', isbn: '', rights: `© ${new Date().getFullYear()} ${userKey}`, subjects: epT('Poetry', 'Poésie'), pubdate: new Date().toISOString().slice(0, 10), series: '', series_index: '' },
        chapters: [
          { id: 'chap_1', title: epT('I. Dawn', 'I. Aurore'), html: `<h1>${epT('I. Dawn', 'I. Aurore')}</h1><p>${epT('First light across the quiet hills,<br/>A silver breath upon the glass.', 'Première lueur sur les collines,<br/>Un souffle d\'argent sur la vitre.')}</p>` },
          { id: 'chap_2', title: epT('II. Dusk', 'II. Crépuscule'), html: `<h1>${epT('II. Dusk', 'II. Crépuscule')}</h1><p></p>` }
        ],
        css: CSS_PRESETS.poetry,
        cover_b64: ''
      })
    };
  }

  function generateCoverDataUrl(meta, themeKey) {
    const palettes = {
      navy: { bg1: '#0f172a', bg2: '#1e3a5f', accent: '#f59e0b', text: '#f8fafc', sub: '#cbd5e1' },
      ivory: { bg1: '#faf6ee', bg2: '#ebe1cf', accent: '#7c2d12', text: '#1c1917', sub: '#57534e' },
      emerald: { bg1: '#064e3b', bg2: '#065f46', accent: '#6ee7b7', text: '#ecfdf5', sub: '#a7f3d0' },
      burgundy: { bg1: '#4c0519', bg2: '#881337', accent: '#fda4af', text: '#fff1f2', sub: '#fecdd3' },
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

    // Decorative frame
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 48, 704, 1104);
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5;
    ctx.strokeRect(64, 64, 672, 1072);
    ctx.globalAlpha = 1;

    // Word-wrap helper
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

    // Accent divider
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

  function validateEpubBook(book) {
    const issues = [];
    const m = book.metadata || {};
    if (!String(m.title || '').trim()) {
      issues.push({ level: 'err', msg: epT('Book title is missing.', 'Le titre du livre est manquant.'), tab: 'meta' });
    }
    if (!String(m.author || '').trim()) {
      issues.push({ level: 'warn', msg: epT('Author name is empty.', 'Le nom de l\'auteur est vide.'), tab: 'meta' });
    }
    if (!String(m.language || '').trim()) {
      issues.push({ level: 'err', msg: epT('Language code (dc:language) is required.', 'Le code langue (dc:language) est requis.'), tab: 'meta' });
    }
    if (!U().isSafeCoverUri(book.cover_b64)) {
      issues.push({ level: 'info', msg: epT('No cover image set (you can upload or generate one in Info).', 'Aucune couverture définie (importez-en ou générez-en une dans Infos).'), tab: 'meta' });
    }
    if (!book.chapters || !book.chapters.length) {
      issues.push({ level: 'err', msg: epT('Book has no chapters.', 'Le livre ne contient aucun chapitre.'), tab: 'chapters' });
    } else {
      book.chapters.forEach((ch, idx) => {
        const plain = U().stripHtmlToText(ch.html);
        if (!String(ch.title || '').trim()) {
          issues.push({ level: 'warn', msg: epT(`Chapter ${idx + 1} has no title.`, `Le chapitre ${idx + 1} n'a pas de titre.`, `El capítulo ${idx + 1} no tiene título.`), tab: 'chapters', chIdx: idx });
        }
        if (!plain && !/<img\b/i.test(ch.html || '')) {
          issues.push({ level: 'warn', msg: epT(`Chapter ${idx + 1} ("${ch.title}") is empty.`, `Le chapitre ${idx + 1} (« ${ch.title} ») est vide.`, `El capítulo ${idx + 1} («${ch.title}») está vacío.`), tab: 'chapters', chIdx: idx });
        }
        // Check empty/broken img src
        if (/<img\b[^>]*src=["']\s*["']/i.test(ch.html || '')) {
          issues.push({ level: 'err', msg: epT(`Chapter ${idx + 1} contains an image with an empty src.`, `Le chapitre ${idx + 1} contient une image sans source.`, `El capítulo ${idx + 1} contiene una imagen sin origen (src).`), tab: 'chapters', chIdx: idx });
        }
      });
    }
    return issues;
  }

  function buildEpubStudio(share = 'home', rel = '', name = '') {
    const isNew = !rel;
    const winKey = isNew ? ('epub_studio_' + Date.now()) : ('epub_studio_' + share + '::' + rel);
    const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
    const langVal = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    const draftKey = 'epub_studio_draft_' + userKey + '_' + (isNew ? 'untitled' : (share + '::' + rel));
    const goalKey = 'epub_studio_goal_' + userKey;

    const meta = createOSWindow({
      title: isNew ? epT('EPUB Studio — New Book', 'Éditeur EPUB — Nouveau livre') : (epT('EPUB Studio — ', 'Éditeur EPUB — ') + (name || rel)),
      icon: '📖',
      width: 1200,
      height: 740,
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
      viewMode: 'visual', // 'visual' | 'xhtml' | 'split'
      sideTab: 'chapters', // 'chapters' | 'meta' | 'css' | 'stats' | 'export'
      previewTheme: 'day', // 'day' | 'sepia' | 'night'
      previewWidth: '540px',
      fontSize: 16,
      curCh: 0,
      chFilter: '',
      dirty: false,
      isBoundToFile: !isNew,
      focusMode: false,
      speaking: false,
      wordGoal: parseInt(localStorage.getItem(goalKey) || '20000', 10) || 20000,
      book: templates.blank()
    };

    meta.bodyEl.innerHTML = `
      <div class="ep-wrap">
        <!-- Studio Top Toolbar -->
        <div class="np-toolbar ep-top-bar">
          <div class="win-cmd-group">
            <select class="ep-new-tpl" title="${epT('New book from template', 'Nouveau livre depuis un modèle')}" style="width:auto;padding:3px 6px;font-size:.76rem">
              <option value="">✨ ${epT('New book...', 'Nouveau livre...')}</option>
              <option value="blank">📄 ${epT('Blank Book', 'Livre vierge')}</option>
              <option value="novel">📖 ${epT('Classic Novel', 'Roman classique')}</option>
              <option value="tech">💻 ${epT('Technical Guide', 'Guide technique')}</option>
              <option value="poetry">🪶 ${epT('Poetry Collection', 'Recueil de poésie')}</option>
            </select>
            <button type="button" class="cmd-btn ep-open" title="${epT('Open EPUB from server', 'Ouvrir un EPUB du serveur')}">📂 ${epT('Open', 'Ouvrir')}</button>
            <input type="text" class="ep-path" value="${escHtml(state.rel || state.name)}" placeholder="book.epub" style="width:170px;padding:4px 8px;font-size:.8rem">
            <button type="button" class="cmd-btn primary ep-save" title="${epT('Save EPUB (Ctrl+S)', 'Enregistrer EPUB (Ctrl+S)')}">💾 ${epT('Save', 'Enregistrer')}</button>
            <button type="button" class="cmd-btn ep-saveas" title="${epT('Save as...', 'Enregistrer sous...')}">📁 ${epT('Save as', 'Sous...')}</button>
            <button type="button" class="cmd-btn ep-dl" ${isNew ? 'style="display:none"' : ''} title="${epT('Download .epub', 'Télécharger .epub')}">⬇️</button>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <button type="button" class="cmd-btn ep-find-btn" title="${epT('Find & Replace in book (Ctrl+F)', 'Rechercher & Remplacer (Ctrl+F)')}">🔍</button>
            <button type="button" class="cmd-btn ep-zout" title="${epT('Smaller text', 'Réduire')}">A-</button>
            <button type="button" class="cmd-btn ep-zin" title="${epT('Larger text', 'Agrandir')}">A+</button>
            <button type="button" class="cmd-btn ep-speak" title="${epT('Read chapter aloud (TTS)', 'Lecture à voix haute')}">🔊</button>
            <button type="button" class="cmd-btn ep-focus" title="${epT('Focus Mode', 'Mode Focus')}">🧘</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn ep-view-btn primary" data-vm="visual">✨ ${epT('Visual', 'Visuel')}</button>
            <button type="button" class="cmd-btn ep-view-btn" data-vm="xhtml">&lt;/&gt; XHTML</button>
            <button type="button" class="cmd-btn ep-view-btn" data-vm="split">🌗 ${epT('Live Preview', 'Aperçu Live')}</button>
            <button type="button" class="cmd-btn ep-reader-modal-btn" title="${epT('Full E-Reader Preview', 'Liseuse plein écran')}">👁️</button>
          </div>
        </div>

        <!-- Auto-save Draft Banner -->
        <div class="ep-draft-bar" style="display:none;padding:6px 12px;background:rgba(245,158,11,0.18);border-bottom:1px solid #f59e0b;align-items:center;justify-content:space-between;gap:8px;font-size:.8rem;flex-shrink:0">
          <span class="ep-draft-msg"></span>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary ep-draft-restore">${epT('Restore', 'Restaurer')}</button>
            <button type="button" class="cmd-btn ep-draft-discard">${epT('Discard', 'Ignorer')}</button>
          </div>
        </div>

        <!-- Whole-Book Find & Replace Bar -->
        <div class="np-findbar ep-findbar">
          <input type="text" class="ep-find-in" placeholder="${epT('Find in chapter/book...', 'Rechercher dans le livre...')}">
          <input type="text" class="ep-repl-in" placeholder="${epT('Replace with...', 'Remplacer par...')}">
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px"><input type="checkbox" class="ep-find-case"> Aa</label>
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px"><input type="checkbox" class="ep-find-allbook" checked> ${epT('All chapters', 'Tout le livre')}</label>
          <button type="button" class="cmd-btn ep-find-go">${epT('Search', 'Chercher')}</button>
          <button type="button" class="cmd-btn ep-repl-go">${epT('Replace all', 'Tout remplacer')}</button>
          <span class="ep-find-info" style="font-size:.76rem;color:var(--win-muted)"></span>
          <button type="button" class="cmd-btn ep-find-close" style="margin-left:auto">✖</button>
        </div>

        <!-- Editorial WYSIWYG Formatting Bar -->
        <div class="np-subbar ep-fmt-bar">
          <button type="button" class="cmd-btn" data-cmd="undo" title="${epT('Undo', 'Annuler')}">↶</button>
          <button type="button" class="cmd-btn" data-cmd="redo" title="${epT('Redo', 'Rétablir')}">↷</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-cmd="bold" title="${epT('Bold', 'Gras')}"><b>B</b></button>
          <button type="button" class="cmd-btn" data-cmd="italic" title="${epT('Italic', 'Italique')}"><i>I</i></button>
          <button type="button" class="cmd-btn" data-cmd="underline" title="${epT('Underline', 'Souligné')}"><u>U</u></button>
          <button type="button" class="cmd-btn" data-cmd="strikeThrough" title="${epT('Strikethrough', 'Barré')}"><s>S</s></button>
          <button type="button" class="cmd-btn" data-cmd="superscript" title="${epT('Superscript', 'Exposant')}">x²</button>
          <button type="button" class="cmd-btn" data-cmd="subscript" title="${epT('Subscript', 'Indice')}">x₂</button>
          <label class="cmd-btn" title="${epT('Text color', 'Couleur')}" style="gap:2px;padding:2px 5px">🎨<input type="color" class="ep-fore-color" value="#1a1a1a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
          <label class="cmd-btn" title="${epT('Highlight', 'Surligner')}" style="gap:2px;padding:2px 5px">🖍️<input type="color" class="ep-hilite-color" value="#fef08a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-blk="H1" title="${epT('Chapter Heading (H1)', 'Titre chapitre (H1)')}">H1</button>
          <button type="button" class="cmd-btn" data-blk="H2" title="${epT('Section (H2)', 'Sous-titre (H2)')}">H2</button>
          <button type="button" class="cmd-btn" data-blk="H3">H3</button>
          <button type="button" class="cmd-btn" data-blk="P">P</button>
          <button type="button" class="cmd-btn" data-blk="BLOCKQUOTE" title="${epT('Quote', 'Citation')}">❝</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-cmd="insertUnorderedList" title="${epT('Bulleted list', 'Puces')}">•</button>
          <button type="button" class="cmd-btn" data-cmd="insertOrderedList" title="${epT('Numbered list', 'Numérotée')}">1.</button>
          <button type="button" class="cmd-btn" data-cmd="justifyLeft">⬅</button>
          <button type="button" class="cmd-btn" data-cmd="justifyCenter">⬌</button>
          <button type="button" class="cmd-btn" data-cmd="justifyRight">➡</button>
          <button type="button" class="cmd-btn" data-cmd="justifyFull" title="${epT('Justify', 'Justifier')}">☰</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn ep-ins-scene" title="${epT('Insert scene break (* * *)', 'Séparateur de scène (* * *)')}">* * *</button>
          <button type="button" class="cmd-btn ep-ins-dropcap" title="${epT('Drop cap (select letter)', 'Lettrine (sélectionnez 1 lettre)')}">🄳</button>
          <button type="button" class="cmd-btn ep-ins-callout" title="${epT('Insert callout box', 'Insérer un encadré')}">📌</button>
          <button type="button" class="cmd-btn ep-ins-footnote" title="${epT('Insert EPUB footnote', 'Insérer une note de bas de page')}">[1]</button>
          <button type="button" class="cmd-btn ep-ins-pagebreak" title="${epT('Insert page break', 'Saut de page')}">📄↵</button>
          <button type="button" class="cmd-btn ep-ins-img" title="${epT('Insert image with caption', 'Insérer image + légende')}">🖼️</button>
          <input type="file" class="ep-ins-img-inp" accept="image/jpeg,image/png,image/webp,image/gif" style="display:none">
          <button type="button" class="cmd-btn ep-ins-tbl" title="${epT('Insert table', 'Insérer un tableau')}">▦</button>
          <button type="button" class="cmd-btn ep-ins-link" title="${epT('Insert link', 'Insérer un lien')}">🔗</button>
          <button type="button" class="cmd-btn ep-smart-typo" title="${epT('Auto smart typography (« », —, …)', 'Typographie auto (« », —, …)')}">«»</button>
          <button type="button" class="cmd-btn" data-cmd="removeFormat" title="${epT('Clear format', 'Effacer format')}">🧹</button>
        </div>

        <!-- 3-Pane Studio Workspace -->
        <div class="ep-workspace">
          <!-- Left 5-Tab Studio Sidebar -->
          <div class="ep-sidebar">
            <div class="ep-side-tabs">
              <button type="button" class="cmd-btn ep-stab active" data-st="chapters" title="${epT('Chapters & Outline', 'Chapitres & Plan')}">📑</button>
              <button type="button" class="cmd-btn ep-stab" data-st="meta" title="${epT('Metadata & Cover', 'Métadonnées & Couverture')}">ℹ️</button>
              <button type="button" class="cmd-btn ep-stab" data-st="css" title="${epT('Design & CSS', 'Design & CSS')}">🎨</button>
              <button type="button" class="cmd-btn ep-stab" data-st="stats" title="${epT('Stats & Validator', 'Stats & Validateur')}">📊</button>
              <button type="button" class="cmd-btn ep-stab" data-st="export" title="${epT('Import & Export', 'Import & Export')}">📤</button>
            </div>
            <div class="ep-side-body"></div>
          </div>

          <!-- Center Editor Column -->
          <div class="ep-main-col">
            <div class="ep-ch-header">
              <button type="button" class="cmd-btn ep-ch-prev" title="${epT('Previous chapter', 'Chapitre précédent')}">◀</button>
              <span class="ep-ch-idx-badge">1/1</span>
              <input type="text" class="ep-ch-title" placeholder="${epT('Chapter title...', 'Titre du chapitre...')}">
              <button type="button" class="cmd-btn ep-ch-split-cursor" title="${epT('Split chapter at cursor', 'Scinder le chapitre au curseur')}">✂️ ${epT('Split here', 'Scinder ici')}</button>
              <button type="button" class="cmd-btn ep-ch-next" title="${epT('Next chapter', 'Chapitre suivant')}">▶</button>
            </div>
            <div class="ep-editor-host">
              <div class="ep-rich" contenteditable="true" style="font-size:${state.fontSize}px"></div>
              <textarea class="ep-xhtml" spellcheck="false" style="display:none;font-size:${state.fontSize}px"></textarea>
            </div>
          </div>

          <!-- Right Live E-Reader Preview Pane (visible in split mode) -->
          <div class="ep-live-pane" style="display:none">
            <div class="ep-live-bar">
              <strong>👁️ ${epT('Live E-Reader', 'Liseuse Live')}</strong>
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
          <span class="ep-stats-lbl">0 ${epT('words', 'mots')}</span>
          <span class="ep-autosave-lbl" style="color:var(--ok)"></span>
          <span class="ep-status-right">EPUB 3.0</span>
        </div>
      </div>
    `;

    const b = meta.bodyEl;
    const pathInp = b.querySelector('.ep-path');
    const dlBtn = b.querySelector('.ep-dl');
    const fmtBar = b.querySelector('.ep-fmt-bar');
    const findBar = b.querySelector('.ep-findbar');
    const draftBar = b.querySelector('.ep-draft-bar');
    const draftMsg = b.querySelector('.ep-draft-msg');
    const sidebar = b.querySelector('.ep-sidebar');
    const sideBody = b.querySelector('.ep-side-body');
    const chTitleInp = b.querySelector('.ep-ch-title');
    const chIdxBadge = b.querySelector('.ep-ch-idx-badge');
    const richEl = b.querySelector('.ep-rich');
    const xhtmlEl = b.querySelector('.ep-xhtml');
    const livePane = b.querySelector('.ep-live-pane');
    const liveFrame = b.querySelector('.ep-live-frame');
    const statsLbl = b.querySelector('.ep-stats-lbl');
    const autoSaveLbl = b.querySelector('.ep-autosave-lbl');
    const speakBtn = b.querySelector('.ep-speak');
    const focusBtn = b.querySelector('.ep-focus');

    let savedRange = null;
    let liveDebounce = null;
    let dragSrcIdx = null;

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
    richEl.addEventListener('mouseup', saveSelection);
    richEl.addEventListener('keyup', saveSelection);

    function countWords(str) {
      const t = String(str || '').trim();
      return t ? t.split(/\s+/).length : 0;
    }

    function syncChapterFromEditor() {
      const ch = state.book.chapters[state.curCh];
      if (!ch) return;
      ch.title = chTitleInp.value.trim() || (epT('Chapter ', 'Chapitre ') + (state.curCh + 1));
      ch.html = state.viewMode === 'xhtml' ? xhtmlEl.value : richEl.innerHTML;
    }

    function updateLivePreview() {
      if (state.viewMode !== 'split') return;
      const palette = {
        day: 'body { background:#ffffff !important; color:#1a1a1a !important; }',
        sepia: 'body { background:#f4ecd8 !important; color:#5b4636 !important; }',
        night: 'body { background:#18181b !important; color:#e4e4e7 !important; } a { color:#60cdff; } .callout { background:#27272a !important; color:#e4e4e7 !important; }'
      }[state.previewTheme] || '';
      const rawHtml = state.viewMode === 'xhtml' ? xhtmlEl.value : richEl.innerHTML;
      liveFrame.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${U().sanitizeCss(state.book.css || '')}\n${palette}\nimg{max-width:100%;height:auto;}</style></head><body>${U().sanitizeHtml(rawHtml)}</body></html>`;
    }

    function scheduleLivePreview() {
      if (state.viewMode !== 'split') return;
      clearTimeout(liveDebounce);
      liveDebounce = setTimeout(updateLivePreview, 180);
    }

    function updateStats() {
      const curTxt = state.viewMode === 'xhtml' ? U().stripHtmlToText(xhtmlEl.value) : (richEl.innerText || '');
      const chW = countWords(curTxt);
      let totalW = 0;
      state.book.chapters.forEach((c, i) => {
        totalW += i === state.curCh ? chW : countWords(U().stripHtmlToText(c.html));
      });
      const pages = Math.max(1, Math.ceil(totalW / 275));
      const mins = Math.max(1, Math.ceil(totalW / 220));
      const pctGoal = state.wordGoal > 0 ? Math.min(100, Math.round((totalW / state.wordGoal) * 100)) : 0;
      statsLbl.textContent = `${epT('Ch.', 'Ch.')} ${state.curCh + 1}: ${chW} ${epT('words', 'mots')}  |  📚 ${totalW} ${epT('total', 'total')} (~${pages} p., ${mins} min) · 🎯 ${pctGoal}%`;
      chIdxBadge.textContent = `${state.curCh + 1}/${state.book.chapters.length}`;
      if (meta.titleEl) {
        const tLabel = state.book.metadata.title || state.name;
        meta.titleEl.textContent = `${epT('EPUB Studio', 'Éditeur EPUB')} — ${tLabel}${state.dirty ? ' *' : ''}`;
      }
    }

    function loadChapterToEditor(idx) {
      state.curCh = Math.max(0, Math.min(state.book.chapters.length - 1, idx));
      const ch = state.book.chapters[state.curCh];
      chTitleInp.value = ch.title || '';
      richEl.innerHTML = U().sanitizeHtml(ch.html || '');
      xhtmlEl.value = ch.html || '';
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
      b.querySelectorAll('.ep-view-btn').forEach(btn => btn.classList.toggle('primary', btn.dataset.vm === vm));
      const isXhtml = vm === 'xhtml';
      richEl.style.display = isXhtml ? 'none' : 'block';
      xhtmlEl.style.display = isXhtml ? 'block' : 'none';
      fmtBar.style.display = (!isXhtml && !state.focusMode) ? 'flex' : 'none';
      livePane.style.display = vm === 'split' ? 'flex' : 'none';
      if (vm === 'split') updateLivePreview();
      updateStats();
    }

    function buildFullBookHtml(forPrint = false) {
      syncChapterFromEditor();
      const m = state.book.metadata;
      const safeCover = U().isSafeCoverUri(state.book.cover_b64) ? state.book.cover_b64 : '';
      const subHtml = m.subtitle ? `<h2 style="font-weight:400;font-style:italic">${escHtml(m.subtitle)}</h2>` : '';
      const coverSec = safeCover
        ? `<div class="book-cover" style="text-align:center;page-break-after:always;margin-bottom:2em"><img src="${escHtml(safeCover)}" style="max-width:100%;max-height:85vh;border-radius:6px"/><h1>${escHtml(m.title || '')}</h1>${subHtml}<p style="font-style:italic">${escHtml(m.author || '')}</p></div>`
        : `<div class="book-title" style="text-align:center;page-break-after:always;margin:3em 0"><h1>${escHtml(m.title || '')}</h1>${subHtml}<p style="font-style:italic">${escHtml(m.author || '')}</p></div>`;
      const tocSec = `<nav class="book-toc" style="page-break-after:always;margin-bottom:2em"><h2>${epT('Table of Contents', 'Table des matières')}</h2><ol>${state.book.chapters.map((c, i) => `<li><a href="#ch_${i + 1}">${escHtml(c.title)}</a></li>`).join('')}</ol></nav>`;
      const bodySec = state.book.chapters.map((c, i) =>
        `<section id="ch_${i + 1}" class="book-chapter" style="${forPrint ? 'page-break-before:always;' : 'margin-top:2.5em;'}">${U().sanitizeHtml(c.html)}</section>`
      ).join('\n');

      return `<!DOCTYPE html>
<html lang="${escHtml(m.language || 'en')}">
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
        showToast(epT('Exported to HTML!', 'Exporté en HTML !'), 'ok');
      } else if (fmt === 'md') {
        const m = state.book.metadata;
        let out = `# ${m.title || 'Book'}\n\n*${m.author || ''}*\n\n---\n\n`;
        state.book.chapters.forEach(c => { out += `## ${c.title}\n\n${U().htmlToMarkdown(c.html)}\n\n---\n\n`; });
        U().downloadBlob(out, baseName + '.md', 'text/markdown;charset=utf-8');
        showToast(epT('Exported to Markdown!', 'Exporté en Markdown !'), 'ok');
      } else if (fmt === 'txt') {
        const m = state.book.metadata;
        let out = `${(m.title || 'Book').toUpperCase()}\n${m.author || ''}\n${'='.repeat(40)}\n\n`;
        state.book.chapters.forEach((c, i) => { out += `\n\n--- ${i + 1}. ${c.title} ---\n\n${U().htmlToMarkdown(c.html)}\n`; });
        U().downloadBlob(out.trim() + '\n', baseName + '.txt', 'text/plain;charset=utf-8');
        showToast(epT('Exported to TXT!', 'Exporté en TXT !'), 'ok');
      } else if (fmt === 'json') {
        U().downloadBlob(JSON.stringify(state.book, null, 2), baseName + '.isrbook.json', 'application/json;charset=utf-8');
        showToast(epT('Project backup saved!', 'Sauvegarde projet téléchargée !'), 'ok');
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
          const title = m ? m[1].replace(/<[^>]+>/g, '').trim() : (epT('Chapter ', 'Chapitre ') + (idx + 1));
          parts.push({ id: 'chap_' + (idx + 1), title, html: tok });
        });
      } else {
        const lines = rawText.split(/\r?\n/);
        let curTitle = null;
        let curBuf = [];
        const headingRx = /^(?:#{1,2}\s+|(?:chapter|chapitre|partie|part)\s+[0-9ivxlcdm]+[:.\-\s]*)(.*)$/i;
        lines.forEach(line => {
          const tr = line.trim();
          if (headingRx.test(tr)) {
            if (curTitle !== null || curBuf.some(l => l.trim())) {
              const tName = curTitle || 'Prologue';
              const bodyHtml = curBuf.filter(l => l.trim()).map(l => `<p>${escHtml(l)}</p>`).join('');
              parts.push({ id: 'chap_' + (parts.length + 1), title: tName, html: `<h1>${escHtml(tName)}</h1>${bodyHtml || '<p></p>'}` });
            }
            curTitle = tr.replace(/^#{1,2}\s+/, '').trim();
            curBuf = [];
          } else curBuf.push(line);
        });
        if (curTitle !== null || curBuf.some(l => l.trim())) {
          const tName = curTitle || (epT('Chapter ', 'Chapitre ') + (parts.length + 1));
          const bodyHtml = curBuf.filter(l => l.trim()).map(l => `<p>${escHtml(l)}</p>`).join('');
          parts.push({ id: 'chap_' + (parts.length + 1), title: tName, html: `<h1>${escHtml(tName)}</h1>${bodyHtml || '<p></p>'}` });
        }
      }

      if (parts.length < 2) {
        showToast(epT('No chapter headings found (use H1/H2 or "Chapter 1" / "Chapitre 1").', 'Aucun titre de chapitre détecté (utilisez H1/H2 ou « Chapitre 1 »).'), 'err');
        return;
      }
      if (!confirm(epT(`Split into ${parts.length} chapters?`, `Découper en ${parts.length} chapitres ?`, `¿Dividir en ${parts.length} capítulos?`))) return;
      state.book.chapters.splice(state.curCh, 1, ...parts);
      state.dirty = true;
      loadChapterToEditor(state.curCh);
      showToast(epT(`Split into ${parts.length} chapters!`, `Découpé en ${parts.length} chapitres !`, `¡Dividido en ${parts.length} capítulos!`), 'ok');
    }

    function splitChapterAtCursor() {
      syncChapterFromEditor();
      if (state.viewMode === 'xhtml') {
        const pos = xhtmlEl.selectionStart || 0;
        if (pos <= 0 || pos >= xhtmlEl.value.length) {
          showToast(epT('Place the cursor inside the chapter to split.', 'Placez le curseur au milieu du chapitre pour scinder.'), 'err');
          return;
        }
        const before = xhtmlEl.value.slice(0, pos).trim();
        const after = xhtmlEl.value.slice(pos).trim();
        const newTitle = prompt(epT('New chapter title:', 'Titre du nouveau chapitre :'), epT('Chapter ', 'Chapitre ') + (state.book.chapters.length + 1));
        if (!newTitle) return;
        state.book.chapters[state.curCh].html = before;
        state.book.chapters.splice(state.curCh + 1, 0, { id: 'chap_' + Date.now(), title: newTitle.trim(), html: `<h1>${escHtml(newTitle.trim())}</h1>\n` + after });
        state.dirty = true;
        loadChapterToEditor(state.curCh + 1);
        return;
      }

      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !richEl.contains(sel.anchorNode)) {
        showToast(epT('Click inside the chapter text where you want to split.', 'Cliquez dans le texte à l\'endroit où scinder le chapitre.'), 'err');
        return;
      }
      const newTitle = prompt(epT('Title for the new chapter:', 'Titre du nouveau chapitre :'), epT('Chapter ', 'Chapitre ') + (state.book.chapters.length + 1));
      if (!newTitle) return;

      const tailRange = document.createRange();
      tailRange.setStart(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
      tailRange.setEnd(richEl, richEl.childNodes.length);
      const frag = tailRange.extractContents();
      const wrap = document.createElement('div');
      wrap.appendChild(frag);
      const afterHtml = wrap.innerHTML.trim() || '<p></p>';
      state.book.chapters[state.curCh].html = richEl.innerHTML;
      state.book.chapters.splice(state.curCh + 1, 0, {
        id: 'chap_' + Date.now(),
        title: newTitle.trim(),
        html: `<h1>${escHtml(newTitle.trim())}</h1>` + afterHtml
      });
      state.dirty = true;
      loadChapterToEditor(state.curCh + 1);
      showToast(epT('Chapter split!', 'Chapitre scindé !'), 'ok');
    }

    // Full E-Reader Modal with Prev/Next navigation & zoom
    function openFullEreaderModal() {
      syncChapterFromEditor();
      const old = document.getElementById('ep-ereader-modal');
      if (old) old.remove();

      const modal = document.createElement('div');
      modal.id = 'ep-ereader-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:920px;width:95vw;height:88vh;display:flex;flex-direction:column;padding:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding-bottom:8px;border-bottom:1px solid var(--win-border)">
            <strong>📖 ${escHtml(state.book.metadata.title || epT('E-Reader Preview', 'Aperçu Liseuse'))}</strong>
            <div class="win-cmd-group">
              <button type="button" class="cmd-btn" id="er-prev">◀</button>
              <select id="er-ch-sel" style="width:auto;max-width:210px;padding:3px 6px;font-size:.78rem"></select>
              <button type="button" class="cmd-btn" id="er-next">▶</button>
              <div class="cmd-sep"></div>
              <button type="button" class="cmd-btn er-th" data-th="day">☀️</button>
              <button type="button" class="cmd-btn er-th" data-th="sepia">📜</button>
              <button type="button" class="cmd-btn er-th" data-th="night">🌙</button>
              <button type="button" class="cmd-btn" id="er-zout">A-</button>
              <button type="button" class="cmd-btn" id="er-zin">A+</button>
              <select id="er-size" style="width:auto;padding:3px 6px;font-size:.78rem">
                <option value="390px">📱 Mobile</option>
                <option value="540px" selected>📖 ${epT('E-Reader 6"', 'Liseuse 6"')}</option>
                <option value="100%">💻 ${epT('Tablet', 'Tablette')}</option>
              </select>
              <button type="button" class="btn-win sec" id="er-close">✖</button>
            </div>
          </div>
          <div style="flex:1;min-height:0;display:flex;justify-content:center;padding:12px;background:rgba(0,0,0,0.35);overflow:auto">
            <iframe id="er-frame" sandbox="" style="width:540px;height:100%;border:1px solid var(--win-border);border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.45)"></iframe>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      const frame = modal.querySelector('#er-frame');
      const chSel = modal.querySelector('#er-ch-sel');
      const sizeSel = modal.querySelector('#er-size');
      let erTheme = state.previewTheme || 'day';
      let erZoom = 100;
      const hasCover = U().isSafeCoverUri(state.book.cover_b64);
      const minIdx = hasCover ? -1 : 0;
      let erIdx = hasCover ? -1 : state.curCh;

      if (hasCover) {
        const opt = document.createElement('option');
        opt.value = '-1';
        opt.textContent = '🖼️ ' + epT('Cover', 'Couverture');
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
        const palette = {
          day: 'body { background:#ffffff !important; color:#1a1a1a !important; }',
          sepia: 'body { background:#f4ecd8 !important; color:#5b4636 !important; }',
          night: 'body { background:#18181b !important; color:#e4e4e7 !important; } a { color:#60cdff; } .callout { background:#27272a !important; color:#e4e4e7 !important; }'
        }[erTheme];
        const safeCover = hasCover ? state.book.cover_b64 : '';
        const content = erIdx === -1
          ? `<div style="text-align:center;padding:10px"><img src="${escHtml(safeCover)}" style="max-width:100%;max-height:85vh;border-radius:6px"/></div>`
          : U().sanitizeHtml(state.book.chapters[erIdx]?.html || '');
        frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${U().sanitizeCss(state.book.css || '')}\nbody{font-size:${erZoom}% !important;}\n${palette}\nimg{max-width:100%;height:auto;}</style></head><body>${content}</body></html>`;
      }

      chSel.onchange = () => { erIdx = parseInt(chSel.value, 10); renderFrame(); };
      modal.querySelector('#er-prev').onclick = () => { if (erIdx > minIdx) { erIdx--; renderFrame(); } };
      modal.querySelector('#er-next').onclick = () => { if (erIdx < state.book.chapters.length - 1) { erIdx++; renderFrame(); } };
      modal.querySelector('#er-zin').onclick = () => { erZoom = Math.min(180, erZoom + 10); renderFrame(); };
      modal.querySelector('#er-zout').onclick = () => { erZoom = Math.max(70, erZoom - 10); renderFrame(); };
      sizeSel.onchange = () => { frame.style.width = sizeSel.value; };
      modal.querySelectorAll('.er-th').forEach(btn => btn.onclick = () => { erTheme = btn.dataset.th; renderFrame(); });
      modal.querySelector('#er-close').onclick = () => modal.remove();
      renderFrame();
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
          return `
            <div class="ep-ch-row ${i === state.curCh ? 'active' : ''}" data-i="${i}" data-title="${escHtml(titleLow)}" draggable="true"${hiddenStyle}>
              <span class="ep-drag-handle" title="${epT('Drag to reorder', 'Glisser pour réordonner')}">⋮⋮</span>
              <div style="flex:1;min-width:0">
                <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.78rem;font-weight:${i === state.curCh ? '700' : '500'}">${i + 1}. ${escHtml(c.title)}</div>
                <small style="font-size:.68rem;color:var(--win-muted)">${wCnt} ${epT('words', 'mots')}</small>
              </div>
              <div class="ep-ch-acts">
                <button type="button" class="cmd-btn ep-up" data-i="${i}" title="${epT('Move up', 'Monter')}">↑</button>
                <button type="button" class="cmd-btn ep-dn" data-i="${i}" title="${epT('Move down', 'Descendre')}">↓</button>
                <button type="button" class="cmd-btn ep-dup" data-i="${i}" title="${epT('Duplicate', 'Dupliquer')}">⧉</button>
                ${i < state.book.chapters.length - 1 ? `<button type="button" class="cmd-btn ep-mrg" data-i="${i}" title="${epT('Merge with next', 'Fusionner')}">⛓️</button>` : ''}
                <button type="button" class="cmd-btn ep-rm" data-i="${i}" title="${epT('Delete', 'Supprimer')}">🗑️</button>
              </div>
            </div>`;
        }).join('');

        sideBody.innerHTML = `
          <div style="display:flex;gap:4px">
            <button type="button" class="btn-win ep-add-ch" style="flex:1;font-size:.75rem">＋ ${epT('Chapter', 'Chapitre')}</button>
            <button type="button" class="btn-win sec ep-auto-split" title="${epT('Auto-split current text into chapters', 'Découpage auto en chapitres')}" style="font-size:.75rem">✂️ ${epT('Auto-split', 'Découper')}</button>
          </div>
          <div style="display:flex;gap:4px">
            <button type="button" class="btn-win sec ep-imp-ch" style="flex:1;font-size:.74rem">📥 ${epT('Import .txt/.md/.html', 'Importer .txt/.md/.html')}</button>
            <input type="file" class="ep-imp-ch-inp" accept=".txt,.md,.markdown,.html,.htm" style="display:none">
          </div>
          <input type="text" class="ep-ch-filter" value="${escHtml(state.chFilter)}" placeholder="🔍 ${epT('Filter chapters...', 'Filtrer les chapitres...')}" style="padding:4px 7px;font-size:.75rem">
          <div class="ep-ch-list">${rows}<div class="ep-ch-empty" style="display:${state.book.chapters.some(c => !q || String(c.title || '').toLowerCase().includes(q)) ? 'none' : 'block'};padding:8px;color:var(--win-muted);font-size:.76rem">${epT('No chapters match.', 'Aucun chapitre.')}</div></div>
        `;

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
          const chName = epT('Chapter ', 'Chapitre ') + n;
          state.book.chapters.push({ id: 'chap_' + Date.now(), title: chName, html: `<h1>${chName}</h1><p></p>` });
          state.dirty = true;
          loadChapterToEditor(state.book.chapters.length - 1);
        };
        sideBody.querySelector('.ep-auto-split').onclick = autoSplitChapters;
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
            state.book.chapters.push({ id: 'chap_' + Date.now(), title: baseT, html: bodyHtml });
            state.dirty = true;
            loadChapterToEditor(state.book.chapters.length - 1);
            showToast(epT('Chapter imported!', 'Chapitre importé !'), 'ok');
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
          row.ondragstart = () => { dragSrcIdx = idx; row.style.opacity = '0.5'; };
          row.ondragend = () => { dragSrcIdx = null; row.style.opacity = '1'; };
          row.ondragover = (e) => { e.preventDefault(); row.style.borderColor = 'var(--win-accent)'; };
          row.ondragleave = () => { row.style.borderColor = ''; };
          row.ondrop = (e) => {
            e.preventDefault();
            if (dragSrcIdx === null || dragSrcIdx === idx) return;
            syncChapterFromEditor();
            const [moved] = state.book.chapters.splice(dragSrcIdx, 1);
            state.book.chapters.splice(idx, 0, moved);
            state.dirty = true;
            loadChapterToEditor(idx);
          };
        });
        sideBody.querySelectorAll('.ep-up').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          if (i > 0) { [state.book.chapters[i - 1], state.book.chapters[i]] = [state.book.chapters[i], state.book.chapters[i - 1]]; state.dirty = true; loadChapterToEditor(i - 1); }
        });
        sideBody.querySelectorAll('.ep-dn').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          if (i < state.book.chapters.length - 1) { [state.book.chapters[i + 1], state.book.chapters[i]] = [state.book.chapters[i], state.book.chapters[i + 1]]; state.dirty = true; loadChapterToEditor(i + 1); }
        });
        sideBody.querySelectorAll('.ep-dup').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          const src = state.book.chapters[i];
          state.book.chapters.splice(i + 1, 0, { id: 'chap_' + Date.now(), title: src.title + ' (copy)', html: src.html });
          state.dirty = true;
          loadChapterToEditor(i + 1);
        });
        sideBody.querySelectorAll('.ep-mrg').forEach(btn => btn.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(btn.dataset.i, 10);
          if (i < state.book.chapters.length - 1) {
            state.book.chapters[i].html += '\n<p class="scene-break">* * *</p>\n' + state.book.chapters[i + 1].html;
            state.book.chapters.splice(i + 1, 1);
            state.dirty = true;
            loadChapterToEditor(i);
          }
        });
        sideBody.querySelectorAll('.ep-rm').forEach(btn => btn.onclick = () => {
          if (state.book.chapters.length <= 1) return;
          if (!confirm(epT('Delete this chapter?', 'Supprimer ce chapitre ?'))) return;
          syncChapterFromEditor();
          state.book.chapters.splice(parseInt(btn.dataset.i, 10), 1);
          state.dirty = true;
          loadChapterToEditor(Math.min(state.curCh, state.book.chapters.length - 1));
        });

      } else if (state.sideTab === 'meta') {
        const m = state.book.metadata;
        sideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">ℹ️ ${epT('EPUB 3 Metadata', 'Métadonnées EPUB 3')}</div>
          <label class="ep-fld">${epT('Title', 'Titre')}<input type="text" data-mk="title" value="${escHtml(m.title || '')}"></label>
          <label class="ep-fld">${epT('Subtitle', 'Sous-titre')}<input type="text" data-mk="subtitle" value="${escHtml(m.subtitle || '')}"></label>
          <label class="ep-fld">${epT('Author', 'Auteur')}<input type="text" data-mk="author" value="${escHtml(m.author || '')}"></label>
          <div style="display:flex;gap:6px">
            <label class="ep-fld" style="flex:1">${epT('Language', 'Langue')}<input type="text" data-mk="language" value="${escHtml(m.language || 'en')}" placeholder="fr, en, he..."></label>
            <label class="ep-fld" style="flex:1">${epT('Pub. date', 'Date pub.')}<input type="date" data-mk="pubdate" value="${escHtml(m.pubdate || '')}"></label>
          </div>
          <div style="display:flex;gap:6px">
            <label class="ep-fld" style="flex:2">${epT('Series', 'Série')}<input type="text" data-mk="series" value="${escHtml(m.series || '')}"></label>
            <label class="ep-fld" style="flex:1">#<input type="text" data-mk="series_index" value="${escHtml(m.series_index || '')}" placeholder="1"></label>
          </div>
          <label class="ep-fld">${epT('Publisher', 'Éditeur')}<input type="text" data-mk="publisher" value="${escHtml(m.publisher || '')}"></label>
          <label class="ep-fld">${epT('ISBN / Identifier', 'ISBN / Identifiant')}<input type="text" data-mk="isbn" value="${escHtml(m.isbn || '')}" placeholder="978-..."></label>
          <label class="ep-fld">${epT('Subjects / Tags (comma-separated)', 'Sujets / Genres (virgules)')}<input type="text" data-mk="subjects" value="${escHtml(m.subjects || '')}" placeholder="Fiction, Sci-Fi"></label>
          <label class="ep-fld">${epT('Rights / Copyright', 'Droits / Copyright')}<input type="text" data-mk="rights" value="${escHtml(m.rights || '')}" placeholder="© 2026"></label>
          <label class="ep-fld">${epT('Summary / Blurb', 'Résumé / Quatrième de couverture')}<textarea data-mk="description" rows="3">${escHtml(m.description || '')}</textarea></label>
          <hr style="border:none;border-top:1px solid var(--win-border);margin:4px 0">
          <div style="font-weight:700;font-size:.8rem">🖼️ ${epT('Book Cover', 'Couverture du livre')}</div>
          <label class="ep-fld">${epT('Upload cover (JPG/PNG/WebP)', 'Importer une couverture')}<input type="file" class="ep-cov-inp" accept="image/jpeg,image/png,image/webp"></label>
          <div style="font-size:.72rem;color:var(--win-muted)">${epT('Or generate a cover automatically:', 'Ou générer une couverture automatiquement :')}</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            <button type="button" class="preset-btn ep-gen-cov" data-ct="navy">🌌 Navy</button>
            <button type="button" class="preset-btn ep-gen-cov" data-ct="ivory">📜 ${epT('Ivory', 'Ivoire')}</button>
            <button type="button" class="preset-btn ep-gen-cov" data-ct="emerald">🌿 ${epT('Emerald', 'Émeraude')}</button>
            <button type="button" class="preset-btn ep-gen-cov" data-ct="burgundy">🍷 ${epT('Burgundy', 'Bordeaux')}</button>
            <button type="button" class="preset-btn ep-gen-cov" data-ct="minimal">⬛ Minimal</button>
          </div>
          ${U().isSafeCoverUri(state.book.cover_b64) ? `<img src="${escHtml(state.book.cover_b64)}" style="max-width:100%;border-radius:6px;border:1px solid var(--win-border);margin-top:4px"><button type="button" class="btn-win sec ep-rm-cov" style="font-size:.74rem">🗑️ ${epT('Remove cover', 'Retirer la couverture')}</button>` : ''}
        `;
        sideBody.querySelectorAll('[data-mk]').forEach(el => {
          el.oninput = (e) => {
            state.book.metadata[el.dataset.mk] = e.target.value;
            state.dirty = true;
            if (el.dataset.mk === 'title') updateStats();
          };
        });
        sideBody.querySelector('.ep-cov-inp').onchange = (e) => {
          const f = e.target.files[0]; if (!f) return;
          const rd = new FileReader();
          rd.onload = () => { state.book.cover_b64 = rd.result; state.dirty = true; renderSidebar(); };
          rd.readAsDataURL(f);
        };
        sideBody.querySelectorAll('.ep-gen-cov').forEach(btn => btn.onclick = () => {
          const dataUrl = generateCoverDataUrl(state.book.metadata, btn.dataset.ct);
          if (dataUrl) {
            state.book.cover_b64 = dataUrl;
            state.dirty = true;
            renderSidebar();
            showToast(epT('Cover generated!', 'Couverture générée !'), 'ok');
          }
        });
        const rmc = sideBody.querySelector('.ep-rm-cov');
        if (rmc) rmc.onclick = () => { state.book.cover_b64 = ''; state.dirty = true; renderSidebar(); };

      } else if (state.sideTab === 'css') {
        sideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">🎨 ${epT('Book Themes & CSS', 'Thèmes & Feuille CSS')}</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            <button type="button" class="preset-btn ep-css-pre" data-p="novel">📖 ${epT('Novel', 'Roman')}</button>
            <button type="button" class="preset-btn ep-css-pre" data-p="modern">✨ ${epT('Modern', 'Moderne')}</button>
            <button type="button" class="preset-btn ep-css-pre" data-p="tech">💻 ${epT('Tech', 'Technique')}</button>
            <button type="button" class="preset-btn ep-css-pre" data-p="poetry">🪶 ${epT('Poetry', 'Poésie')}</button>
            <button type="button" class="preset-btn ep-css-pre" data-p="editorial">🏛️ ${epT('Editorial', 'Éditorial')}</button>
          </div>
          <div class="ep-typo-box">
            <div style="font-size:.73rem;font-weight:600;margin-bottom:4px">🎛️ ${epT('Quick Typography', 'Typographie rapide')}</div>
            <div style="display:flex;gap:4px;margin-bottom:4px">
              <select class="ep-q-font" style="flex:1;font-size:.74rem;padding:3px">
                <option value="Georgia, serif">Georgia</option>
                <option value="'Palatino Linotype', Georgia, serif">Palatino</option>
                <option value="'Segoe UI', Arial, sans-serif">Segoe UI</option>
                <option value="'Times New Roman', serif">Times</option>
              </select>
              <select class="ep-q-align" style="width:86px;font-size:.74rem;padding:3px">
                <option value="justify">${epT('Justify', 'Justifié')}</option>
                <option value="left">${epT('Left', 'Gauche')}</option>
                <option value="center">${epT('Center', 'Centré')}</option>
              </select>
            </div>
            <div style="display:flex;gap:4px;align-items:center">
              <label style="font-size:.7rem;flex:1">${epT('Line H.', 'Interligne')}<input type="number" class="ep-q-lh" value="1.7" step="0.05" min="1.1" max="2.5" style="width:100%;padding:2px 4px;font-size:.74rem"></label>
              <label style="font-size:.7rem;flex:1">${epT('Indent (em)', 'Retrait')}<input type="number" class="ep-q-ind" value="1.4" step="0.2" min="0" max="3" style="width:100%;padding:2px 4px;font-size:.74rem"></label>
              <button type="button" class="btn-win ep-q-apply" style="font-size:.72rem;padding:4px 8px;margin-top:12px">OK</button>
            </div>
          </div>
          <textarea class="ep-css-ed" spellcheck="false" style="flex:1;min-height:260px;width:100%;font-family:Consolas,monospace;font-size:.75rem;padding:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);border-radius:6px">${escHtml(state.book.css || '')}</textarea>
        `;
        const ed = sideBody.querySelector('.ep-css-ed');
        ed.oninput = (e) => { state.book.css = e.target.value; state.dirty = true; scheduleLivePreview(); };
        sideBody.querySelectorAll('.ep-css-pre').forEach(btn => btn.onclick = () => {
          state.book.css = CSS_PRESETS[btn.dataset.p] || CSS_PRESETS.novel;
          ed.value = state.book.css;
          state.dirty = true;
          updateLivePreview();
          showToast(epT('Book theme applied!', 'Thème CSS appliqué !'), 'ok');
        });
        sideBody.querySelector('.ep-q-apply').onclick = () => {
          const ff = sideBody.querySelector('.ep-q-font').value;
          const al = sideBody.querySelector('.ep-q-align').value;
          const lh = sideBody.querySelector('.ep-q-lh').value || '1.7';
          const ind = sideBody.querySelector('.ep-q-ind').value || '1.4';
          state.book.css = `body { font-family: ${ff}; line-height: ${lh}; margin: 1.4em; text-align: ${al}; }\nh1, h2, h3 { text-align: center; margin: 1.4em 0 0.7em; page-break-after: avoid; }\np { text-indent: ${ind}em; margin: 0.4em 0; }\nblockquote { margin: 1em 2em; font-style: italic; }` + BASE_EDITORIAL_CSS;
          ed.value = state.book.css;
          state.dirty = true;
          updateLivePreview();
          showToast(epT('Typography updated!', 'Typographie appliquée !'), 'ok');
        };

      } else if (state.sideTab === 'stats') {
        syncChapterFromEditor();
        const chCounts = state.book.chapters.map(c => countWords(U().stripHtmlToText(c.html)));
        const totalW = chCounts.reduce((a, v) => a + v, 0);
        const maxW = Math.max(1, ...chCounts);
        const pages = Math.max(1, Math.ceil(totalW / 275));
        const mins = Math.max(1, Math.ceil(totalW / 220));
        const pct = state.wordGoal > 0 ? Math.min(100, Math.round((totalW / state.wordGoal) * 100)) : 0;
        const issues = validateEpubBook(state.book);

        sideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">📊 ${epT('Book Statistics', 'Statistiques du livre')}</div>
          <div class="ep-stat-card">
            <div><strong>${totalW.toLocaleString()}</strong> ${epT('words', 'mots')} · ~${pages} p. · ~${mins} min</div>
            <div style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:.74rem">
              <span>🎯 ${epT('Goal:', 'Objectif :')}</span>
              <input type="number" class="ep-goal-inp" value="${state.wordGoal}" min="100" step="500" style="width:90px;padding:2px 6px;font-size:.74rem">
              <strong>${pct}%</strong>
            </div>
            <div class="bar" style="margin-top:6px"><div style="width:${pct}%"></div></div>
          </div>
          <div style="font-weight:600;font-size:.76rem;margin-top:4px">${epT('Words per chapter', 'Mots par chapitre')}</div>
          <div style="display:flex;flex-direction:column;gap:4px">
            ${state.book.chapters.map((c, i) => `
              <div class="ep-bar-row" data-i="${i}" style="cursor:pointer">
                <div style="display:flex;justify-content:space-between;font-size:.72rem">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:185px">${i + 1}. ${escHtml(c.title)}</span>
                  <strong>${chCounts[i]}</strong>
                </div>
                <div class="bar" style="height:5px;margin-top:2px"><div style="width:${Math.round((chCounts[i] / maxW) * 100)}%"></div></div>
              </div>`).join('')}
          </div>
          <hr style="border:none;border-top:1px solid var(--win-border);margin:6px 0">
          <div style="font-weight:700;font-size:.82rem">✅ ${epT('EPUB 3 Validator', 'Validateur EPUB 3')} (${issues.length})</div>
          <div style="display:flex;flex-direction:column;gap:4px">
            ${issues.length
              ? issues.map((iss, idx) => `
                <div class="ep-issue ep-iss-${iss.level}" data-ii="${idx}">
                  <span>${iss.level === 'err' ? '❌' : (iss.level === 'warn' ? '⚠️' : 'ℹ️')} ${escHtml(iss.msg)}</span>
                </div>`).join('')
              : `<div style="padding:8px;border-radius:6px;background:rgba(22,163,74,0.16);border:1px solid var(--ok);font-size:.76rem">✅ ${epT('No issues found! Book is ready to publish.', 'Aucun problème détecté ! Le livre est prêt à être publié.')}</div>`}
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

      } else {
        sideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">📤 ${epT('Quick Export (Client)', 'Export Rapide (Client)')}</div>
          <button type="button" class="btn-win ep-exp-btn" data-fmt="pdf" style="width:100%">📕 ${epT('Print / Book PDF', 'Imprimer / PDF Livre')}</button>
          <button type="button" class="btn-win sec ep-exp-btn" data-fmt="html" style="width:100%">🌐 ${epT('Standalone HTML', 'HTML autonome')}</button>
          <button type="button" class="btn-win sec ep-exp-btn" data-fmt="md" style="width:100%">📝 Markdown (.md)</button>
          <button type="button" class="btn-win sec ep-exp-btn" data-fmt="txt" style="width:100%">📄 ${epT('Plain Text (.txt)', 'Texte brut (.txt)')}</button>
          <div style="display:flex;gap:4px">
            <button type="button" class="btn-win sec ep-exp-btn" data-fmt="json" style="flex:1;font-size:.73rem">💾 ${epT('Backup JSON', 'Projet JSON')}</button>
            <button type="button" class="btn-win sec ep-imp-json" style="flex:1;font-size:.73rem">📂 ${epT('Load JSON', 'Charger JSON')}</button>
            <input type="file" class="ep-imp-json-inp" accept=".json" style="display:none">
          </div>
          <hr style="border:none;border-top:1px solid var(--win-border);margin:4px 0">
          <div style="font-weight:700;font-size:.82rem">⚙️ ${epT('Server Conversion (Calibre)', 'Conversion Serveur (Calibre)')}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px">
            <button type="button" class="btn-win ep-srv-conv" data-fmt="docx" style="font-size:.74rem">📘 DOCX</button>
            <button type="button" class="btn-win ep-srv-conv" data-fmt="pdf" style="font-size:.74rem">📕 PDF</button>
            <button type="button" class="btn-win ep-srv-conv" data-fmt="mobi" style="font-size:.74rem">📱 MOBI</button>
            <button type="button" class="btn-win sec ep-srv-conv" data-fmt="azw3" style="font-size:.74rem">📖 AZW3</button>
            <button type="button" class="btn-win sec ep-srv-conv" data-fmt="odt" style="font-size:.74rem">📄 ODT</button>
            <button type="button" class="btn-win sec ep-srv-conv" data-fmt="rtf" style="font-size:.74rem">📝 RTF</button>
          </div>
          <button type="button" class="btn-win sec ep-srv-imp" style="width:100%;font-size:.75rem;margin-top:4px">📥 ${epT('Import DOCX / PDF / MOBI / ODT → EPUB', 'Importer DOCX / PDF / MOBI / ODT → EPUB')}</button>
          <input type="file" class="ep-srv-imp-inp" accept=".docx,.odt,.mobi,.azw3,.rtf,.fb2,.pdf,.epub" style="display:none">
          <hr style="border:none;border-top:1px solid var(--win-border);margin:4px 0">
          <button type="button" class="btn-win sec ep-open-reader" style="width:100%">👁️ ${epT('Open Full E-Reader', 'Ouvrir la Liseuse complète')}</button>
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
              state.dirty = true;
              state.sideTab = 'chapters';
              loadChapterToEditor(0);
              showToast(epT('Project loaded!', 'Projet chargé !'), 'ok');
            } catch (err) {
              showToast(epT('Invalid JSON project file.', 'Fichier projet JSON invalide.'), 'err');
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
          srvImpBtn.textContent = '⏳ ' + epT('Converting to EPUB...', 'Conversion en EPUB...');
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
              state.dirty = true;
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

    // Sidebar tab clicks
    sidebar.querySelectorAll('.ep-stab').forEach(btn => btn.onclick = () => {
      syncChapterFromEditor();
      state.sideTab = btn.dataset.st;
      renderSidebar();
    });

    // Top bar actions
    b.querySelector('.ep-new-tpl').onchange = (e) => {
      const k = e.target.value; e.target.value = '';
      if (!k || !templates[k]) return;
      if (state.dirty && !confirm(epT('Start a new book? Unsaved changes in this window will be replaced.', 'Créer un nouveau livre ? Les modifications non enregistrées seront remplacées.'))) return;
      state.book = templates[k]();
      state.isBoundToFile = false;
      state.rel = '';
      state.name = 'book.epub';
      state.dirty = true;
      pathInp.value = 'book.epub';
      dlBtn.style.display = 'none';
      state.sideTab = 'chapters';
      loadChapterToEditor(0);
    };

    async function loadEpubFromServer(sh, itemRel, fname) {
      const res = await postExplorerAction({ action: 'ajax_epub_read', share: sh, item_rel: itemRel });
      if (!res.ok) { showAjaxError(res.error || epT('EPUB open error', 'Erreur ouverture EPUB')); return; }
      state.share = sh;
      state.rel = res.rel || itemRel;
      state.name = res.name || fname || itemRel.split('/').pop();
      state.isBoundToFile = true;
      state.dirty = false;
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
        title: '📖 ' + epT('Open EPUB book from server', 'Ouvrir un livre EPUB du serveur'),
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
      if (!res.ok) { showAjaxError(res.error || epT('EPUB save error', 'Erreur sauvegarde EPUB')); return; }
      state.share = targetShare;
      state.rel = res.rel;
      state.name = res.name;
      state.isBoundToFile = true;
      state.dirty = false;
      pathInp.value = res.rel;
      dlBtn.style.display = 'inline-flex';
      localStorage.removeItem(draftKey);
      draftBar.style.display = 'none';
      autoSaveLbl.textContent = '';
      updateStats();
      showToast(epT('EPUB saved!', 'EPUB enregistré !'), 'ok');
      if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
    }

    async function saveBook(forceModal = false) {
      const typedRel = pathInp.value.trim();
      const changedPath = state.isBoundToFile && typedRel && typedRel !== state.rel;
      if (forceModal || !state.isBoundToFile || changedPath) {
        U().openServerFileModal({
          mode: 'save',
          title: '💾 ' + epT('Save EPUB book', 'Enregistrer le livre EPUB'),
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

    focusBtn.onclick = () => {
      state.focusMode = !state.focusMode;
      sidebar.style.display = state.focusMode ? 'none' : 'flex';
      fmtBar.style.display = (state.focusMode || state.viewMode === 'xhtml') ? 'none' : 'flex';
      focusBtn.classList.toggle('primary', state.focusMode);
    };

    speakBtn.onclick = () => {
      if (!window.speechSynthesis) { showToast('TTS unavailable', 'err'); return; }
      if (state.speaking) {
        window.speechSynthesis.cancel();
        state.speaking = false;
        speakBtn.textContent = '🔊';
        return;
      }
      const txt = (state.viewMode === 'xhtml' ? U().stripHtmlToText(xhtmlEl.value) : richEl.innerText).trim();
      if (!txt) return;
      const u = new SpeechSynthesisUtterance(txt.slice(0, 15000));
      u.lang = state.book.metadata.language || (typeof getUILocale === 'function' ? getUILocale() : (langVal === 'fr' ? 'fr-FR' : langVal === 'es' ? 'es-ES' : 'en-US'));
      u.onend = () => { state.speaking = false; speakBtn.textContent = '🔊'; };
      state.speaking = true;
      speakBtn.textContent = '⏹️';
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
      findInfo.textContent = `${totalHits} ${epT('hit(s)', 'résultat(s)')} (${matchingChs.length} ch.)`;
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
      state.dirty = true;
      loadChapterToEditor(state.curCh);
      findInfo.textContent = `${count} ${epT('replaced', 'remplacé(s)')}`;
      showToast(epT(`Replaced ${count} occurrence(s).`, `${count} occurrence(s) remplacée(s).`, `${count} coincidencia(s) reemplazada(s).`), 'ok');
    };

    // Editorial WYSIWYG bindings
    fmtBar.querySelectorAll('[data-cmd]').forEach(btn => btn.onclick = () => {
      restoreSelection();
      document.execCommand(btn.dataset.cmd, false, null);
      state.dirty = true; updateStats(); scheduleLivePreview();
    });
    fmtBar.querySelectorAll('[data-blk]').forEach(btn => btn.onclick = () => {
      restoreSelection();
      document.execCommand('formatBlock', false, btn.dataset.blk);
      state.dirty = true; updateStats(); scheduleLivePreview();
    });
    fmtBar.querySelector('.ep-fore-color').oninput = (e) => { restoreSelection(); document.execCommand('foreColor', false, e.target.value); state.dirty = true; scheduleLivePreview(); };
    fmtBar.querySelector('.ep-hilite-color').oninput = (e) => {
      restoreSelection();
      if (!document.execCommand('hiliteColor', false, e.target.value)) document.execCommand('backColor', false, e.target.value);
      state.dirty = true; scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-scene').onclick = () => {
      restoreSelection();
      document.execCommand('insertHTML', false, '<p class="scene-break">* * *</p><p></p>');
      state.dirty = true; scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-dropcap').onclick = () => {
      restoreSelection();
      const sel = window.getSelection();
      const txt = sel ? sel.toString().trim() : '';
      if (!txt) {
        showToast(epT('Select the first letter of a paragraph first.', 'Sélectionnez d\'abord la première lettre d\'un paragraphe.'), 'err');
        return;
      }
      const first = escHtml(txt[0]);
      const rest = escHtml(txt.slice(1));
      document.execCommand('insertHTML', false, `<span class="dropcap">${first}</span>${rest}`);
      state.dirty = true; scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-callout').onclick = () => {
      restoreSelection();
      document.execCommand('insertHTML', false, `<aside class="callout"><p><strong>💡 ${epT('Note', 'Remarque')} :</strong> ${epT('Write your callout text here...', 'Saisissez votre encadré ici...')}</p></aside><p></p>`);
      state.dirty = true; updateStats(); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-footnote').onclick = () => {
      saveSelection();
      const noteText = prompt(epT('Footnote text:', 'Texte de la note de bas de page :'));
      if (!noteText || !noteText.trim()) return;
      const existing = (richEl.innerHTML.match(/id="fn-\d+"/g) || []).length + 1;
      restoreSelection();
      document.execCommand('insertHTML', false, `<sup><a epub:type="noteref" href="#fn-${existing}">[${existing}]</a></sup>`);
      richEl.insertAdjacentHTML('beforeend', `<aside id="fn-${existing}" epub:type="footnote" class="footnote"><p><strong>[${existing}]</strong> ${escHtml(noteText.trim())}</p></aside>`);
      state.dirty = true; updateStats(); scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-pagebreak').onclick = () => {
      restoreSelection();
      document.execCommand('insertHTML', false, '<div class="page-break"></div><p></p>');
      state.dirty = true; scheduleLivePreview();
    };
    const imgInp = fmtBar.querySelector('.ep-ins-img-inp');
    fmtBar.querySelector('.ep-ins-img').onclick = () => { saveSelection(); imgInp.click(); };
    imgInp.onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const caption = prompt(epT('Image caption (optional):', 'Légende de l\'image (optionnel) :'), '') || '';
      const rd = new FileReader();
      rd.onload = () => {
        restoreSelection();
        const capHtml = caption.trim() ? `<figcaption>${escHtml(caption.trim())}</figcaption>` : '';
        document.execCommand('insertHTML', false, `<figure><img src="${rd.result}" alt="${escHtml(caption.trim() || f.name)}" style="max-width:100%;height:auto;border-radius:4px"/>${capHtml}</figure><p></p>`);
        state.dirty = true; updateStats(); scheduleLivePreview();
      };
      rd.readAsDataURL(f);
      imgInp.value = '';
    };
    fmtBar.querySelector('.ep-ins-tbl').onclick = () => {
      saveSelection();
      const dim = prompt(epT('Table dimensions (rows x cols, e.g. 3x3):', 'Dimensions (lignes x colonnes, ex : 3x3) :'), '3x3');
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
      state.dirty = true; scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-ins-link').onclick = () => {
      saveSelection();
      const rawUrl = prompt(epT('Link URL (https://...):', 'URL du lien (https://...) :'), 'https://');
      const url = (rawUrl || '').trim();
      if (!url || url === 'https://') return;
      if (!/^(?:https?:\/\/|mailto:|#)/i.test(url)) {
        showToast(epT('Only http://, https://, mailto: or # anchors are allowed.', 'Seuls http://, https://, mailto: ou ancres # sont autorisés.'), 'err');
        return;
      }
      restoreSelection();
      const sel = window.getSelection();
      if (sel && sel.toString().trim()) document.execCommand('createLink', false, url);
      else {
        const lbl = prompt(epT('Link text:', 'Texte du lien :'), url) || url;
        document.execCommand('insertHTML', false, `<a href="${escHtml(url)}">${escHtml(lbl)}</a>`);
      }
      state.dirty = true; scheduleLivePreview();
    };
    fmtBar.querySelector('.ep-smart-typo').onclick = () => {
      richEl.innerHTML = U().sanitizeHtml(applySmartTypography(richEl.innerHTML, state.book.metadata.language));
      state.dirty = true;
      scheduleLivePreview();
      showToast(epT('Smart typography applied to chapter!', 'Typographie intelligente appliquée au chapitre !'), 'ok');
    };

    // Input & keyboard shortcuts
    richEl.addEventListener('input', () => { state.dirty = true; updateStats(); scheduleLivePreview(); });
    xhtmlEl.addEventListener('input', () => { state.dirty = true; updateStats(); scheduleLivePreview(); });
    chTitleInp.addEventListener('input', () => {
      if (state.book.chapters[state.curCh]) state.book.chapters[state.curCh].title = chTitleInp.value;
      state.dirty = true;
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
        draftMsg.textContent = `💾 ${epT('Auto-saved book draft found', 'Brouillon de livre auto-sauvegardé trouvé')} (${dt}).`;
        draftBar.style.display = 'flex';
        b.querySelector('.ep-draft-restore').onclick = () => {
          state.book = snap.book;
          state.dirty = true;
          draftBar.style.display = 'none';
          loadChapterToEditor(0);
          showToast(epT('Book draft restored!', 'Brouillon restauré !'), 'ok');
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
        autoSaveLbl.textContent = `${epT('Auto-draft:', 'Brouillon auto :')} ${hm}`;
      } catch (e) {}
    }, 20000);

    meta.cleanups.push(() => {
      clearInterval(autoSaveTimer);
      clearTimeout(liveDebounce);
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
