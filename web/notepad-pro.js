(function () {
  function npT(en, fr) {
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'en'));
    return l === 'fr' ? fr : en;
  }

  window.isEpubFile = function (name) {
    return /\.epub$/i.test(String(name || ''));
  };

  const CSS_PRESETS = {
    novel: 'body { font-family: Georgia, "Times New Roman", serif; line-height: 1.7; margin: 1.4em; text-align: justify; }\nh1, h2, h3 { font-family: Georgia, serif; text-align: center; margin: 1.4em 0 0.8em; page-break-after: avoid; }\np { text-indent: 1.4em; margin: 0.35em 0; }\nblockquote { margin: 1em 2em; font-style: italic; }',
    modern: 'body { font-family: "Segoe UI", Arial, sans-serif; line-height: 1.65; margin: 1.2em; color: #1f2937; }\nh1, h2, h3 { font-weight: 700; color: #111827; margin: 1.2em 0 0.5em; }\np { margin: 0.7em 0; }\nblockquote { border-left: 3px solid #3b82f6; padding-left: 1em; color: #4b5563; }',
    tech: 'body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.6; margin: 1.2em; }\nh1, h2, h3 { border-bottom: 1px solid #d1d5db; padding-bottom: 0.25em; }\ncode, pre { font-family: Consolas, monospace; background: #f3f4f6; padding: 2px 5px; border-radius: 4px; }\npre { padding: 10px; overflow-x: auto; }'
  };

  function htmlToMarkdown(html) {
    let s = String(html || '');
    s = s.replace(/<h1[^>]*>(.*?)<\/h1>/gis, '\n# $1\n\n');
    s = s.replace(/<h2[^>]*>(.*?)<\/h2>/gis, '\n## $1\n\n');
    s = s.replace(/<h3[^>]*>(.*?)<\/h3>/gis, '\n### $1\n\n');
    s = s.replace(/<blockquote[^>]*>(.*?)<\/blockquote>/gis, '\n> $1\n\n');
    s = s.replace(/<(strong|b)[^>]*>(.*?)<\/\1>/gis, '**$2**');
    s = s.replace(/<(em|i)[^>]*>(.*?)<\/\1>/gis, '*$2*');
    s = s.replace(/<li[^>]*>(.*?)<\/li>/gis, '- $1\n');
    s = s.replace(/<hr[^>]*\/?>/gi, '\n---\n\n');
    s = s.replace(/<br[^>]*\/?>/gi, '\n');
    s = s.replace(/<\/p>/gi, '\n\n');
    s = s.replace(/<[^>]+>/g, '');
    const tmp = document.createElement('textarea');
    tmp.innerHTML = s;
    return tmp.value.replace(/\n{3,}/g, '\n\n').trim();
  }

  function isSafeCoverUri(uri) {
    return /^data:image\/(?:jpeg|jpg|png|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(uri || '').trim());
  }

  function sanitizeCss(rawCss) {
    return String(rawCss || '').replace(/<\/style/gi, '');
  }

  function sanitizeHtml(rawHtml) {
    try {
      const doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
      doc.querySelectorAll('script,iframe,object,embed,applet,form,meta,base,link,style,svg,math,template,noscript').forEach(el => el.remove());
      doc.body.querySelectorAll('*').forEach(el => {
        for (const attr of Array.from(el.attributes)) {
          const n = attr.name.toLowerCase();
          const v = String(attr.value || '').replace(/[\x00-\x20]+/g, '').toLowerCase();
          if (n.startsWith('on') || n === 'srcdoc' || n === 'formaction') {
            el.removeAttribute(attr.name);
          } else if (n === 'href' || n === 'src' || n === 'xlink:href' || n === 'action') {
            const isSafeDataImg = n === 'src' && el.tagName === 'IMG' && /^data:image\/(?:jpeg|jpg|png|gif|webp);base64,/i.test(v);
            if (v.startsWith('javascript:') || v.startsWith('vbscript:') || (v.startsWith('data:') && !isSafeDataImg)) {
              el.removeAttribute(attr.name);
            }
          }
        }
      });
      return doc.body.innerHTML;
    } catch (e) {
      return escHtml(rawHtml || '');
    }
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

  function buildNotepadPro(share = 'home', rel = '', name = '', forceEpub = false) {
    const isEpub = forceEpub || window.isEpubFile(name || rel);
    const isNew = !rel;
    const winKey = isNew ? ('np_pro_' + Date.now()) : ('np_pro_' + share + '::' + rel);
    const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
    const langVal = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    const draftKey = 'np_pro_draft_' + userKey + '_' + (isNew ? 'untitled' : (share + '::' + rel));

    const meta = createOSWindow({
      title: isNew ? (isEpub ? 'Notepad Pro — EPUB' : 'Notepad Pro') : ('Notepad Pro — ' + (name || rel)),
      icon: isEpub ? '📖' : '📝',
      width: isEpub ? 1120 : 960,
      height: 680,
      type: 'notepad',
      singletonKey: winKey
    });
    if (meta.bodyEl.hasChildNodes()) return meta;

    let state = {
      share: share || 'home',
      rel: rel || '',
      name: name || (isEpub ? 'book.epub' : 'note.txt'),
      mode: isEpub ? 'rich' : 'text',
      epubMode: isEpub,
      epubTab: 'chapters', // 'chapters' | 'meta' | 'css' | 'export'
      wrap: true,
      fontSize: 15,
      curCh: 0,
      dirty: false,
      isBoundToFile: !isNew,
      speaking: false,
      book: {
        metadata: {
          title: npT('Untitled Book', 'Livre sans titre'),
          author: userKey,
          language: langVal,
          publisher: '',
          description: ''
        },
        chapters: [{
          id: 'chap_1',
          title: npT('Chapter 1', 'Chapitre 1'),
          html: `<h1>${npT('Chapter 1', 'Chapitre 1')}</h1><p></p>`
        }],
        css: CSS_PRESETS.novel,
        cover_b64: ''
      }
    };

    meta.bodyEl.innerHTML = `
      <div style="display:flex;flex-direction:column;height:100%;background:var(--win-bg);color:var(--win-text)">
        <!-- Main Toolbar -->
        <div class="np-toolbar" style="flex-wrap:wrap;gap:5px;padding:6px 8px">
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn np-new" title="${npT('New document', 'Nouveau document')}">📄</button>
            <input type="text" class="np-path" value="${escHtml(state.rel || state.name)}" placeholder="${npT('file.txt or book.epub', 'fichier.txt ou livre.epub')}" style="width:180px;padding:4px 8px;font-size:.8rem;background:var(--win-surface);color:var(--win-text);border:1px solid var(--win-border);border-radius:4px">
            <button type="button" class="cmd-btn primary np-save" title="${npT('Save (Ctrl+S)', 'Enregistrer (Ctrl+S)')}">💾 ${npT('Save', 'Enregistrer')}</button>
            <button type="button" class="cmd-btn np-saveas" title="${npT('Save as...', 'Enregistrer sous...')}">📁 ${npT('Save as...', 'Sous...')}</button>
            <button type="button" class="cmd-btn np-dl" ${isNew ? 'style="display:none"' : ''} title="${npT('Download', 'Télécharger')}">⬇️</button>
            <button type="button" class="cmd-btn np-print" title="${npT('Print / PDF (Ctrl+P)', 'Imprimer / PDF (Ctrl+P)')}">🖨️</button>
          </div>
          <div class="cmd-sep"></div>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn np-find-toggle" title="${npT('Find & Replace (Ctrl+F)', 'Rechercher & Remplacer (Ctrl+F)')}">🔍</button>
            <button type="button" class="cmd-btn np-wrap" title="${npT('Word wrap', 'Retour à la ligne')}">↩️</button>
            <button type="button" class="cmd-btn np-zout" title="${npT('Decrease font size', 'Réduire la police')}">A-</button>
            <button type="button" class="cmd-btn np-zin" title="${npT('Increase font size', 'Agrandir la police')}">A+</button>
            <button type="button" class="cmd-btn np-upper" title="${npT('UPPERCASE', 'MAJUSCULES')}">AA</button>
            <button type="button" class="cmd-btn np-lower" title="${npT('lowercase', 'minuscules')}">aa</button>
            <button type="button" class="cmd-btn np-sort" title="${npT('Sort lines A-Z', 'Trier les lignes A-Z')}">⇅</button>
            <button type="button" class="cmd-btn np-dedup" title="${npT('Remove duplicate lines', 'Supprimer les doublons')}">≠</button>
            <button type="button" class="cmd-btn np-date" title="${npT('Insert Date/Time', 'Insérer Date/Heure')}">🕒</button>
            <button type="button" class="cmd-btn np-speak" title="${npT('Read aloud (Text-to-Speech)', 'Lecture à voix haute')}">🔊</button>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <button type="button" class="cmd-btn np-preview-btn" style="display:${state.epubMode ? 'inline-flex' : 'none'}" title="${npT('E-Reader Preview', 'Aperçu Liseuse')}">👁️ ${npT('Preview', 'Aperçu')}</button>
            <button type="button" class="cmd-btn np-mode-btn" title="${npT('Switch Text / Rich mode', 'Basculer mode Texte / Riche')}">${state.mode === 'rich' ? ('📝 ' + npT('Text', 'Texte')) : ('✨ ' + npT('Rich', 'Riche'))}</button>
            <button type="button" class="cmd-btn np-epub-btn" title="${npT('Toggle EPUB Book Mode', 'Activer/Désactiver le mode livre EPUB')}" style="${state.epubMode ? 'background:var(--win-accent);color:#000' : ''}">📖 EPUB</button>
          </div>
        </div>

        <!-- Auto-save Recovery Banner -->
        <div class="np-draft-bar" style="display:none;padding:6px 12px;background:rgba(245,158,11,0.18);border-bottom:1px solid #f59e0b;align-items:center;justify-content:space-between;gap:8px;font-size:.8rem">
          <span class="np-draft-msg">💾 ${npT('Auto-saved draft available.', 'Brouillon auto-sauvegardé disponible.')}</span>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary np-draft-restore">${npT('Restore', 'Restaurer')}</button>
            <button type="button" class="cmd-btn np-draft-discard">${npT('Discard', 'Ignorer')}</button>
          </div>
        </div>

        <!-- Find & Replace Bar -->
        <div class="np-find-bar" style="display:none;padding:6px 10px;gap:6px;align-items:center;border-bottom:1px solid var(--win-border);background:var(--win-surface);flex-wrap:wrap">
          <input type="text" class="np-find-in" placeholder="${npT('Find...', 'Rechercher...')}" style="padding:4px 8px;font-size:.8rem;width:170px">
          <input type="text" class="np-repl-in" placeholder="${npT('Replace with...', 'Remplacer par...')}" style="padding:4px 8px;font-size:.8rem;width:170px">
          <label style="font-size:.76rem;display:flex;align-items:center;gap:4px" title="${npT('Match case', 'Respecter la casse')}"><input type="checkbox" class="np-find-case"> Aa</label>
          <label class="np-find-allbook-lbl" style="font-size:.76rem;display:${state.epubMode ? 'flex' : 'none'};align-items:center;gap:4px"><input type="checkbox" class="np-find-allbook"> ${npT('Whole book', 'Tout le livre')}</label>
          <button type="button" class="cmd-btn np-find-next">${npT('Next', 'Suivant')}</button>
          <button type="button" class="cmd-btn np-repl-all">${npT('Replace all', 'Tout remplacer')}</button>
          <button type="button" class="cmd-btn np-find-close" style="margin-left:auto" title="${npT('Close', 'Fermer')}">✖</button>
        </div>

        <!-- Rich Text WYSIWYG Bar -->
        <div class="np-fmt-bar" style="display:${state.mode === 'rich' ? 'flex' : 'none'};flex-wrap:wrap;gap:4px;padding:5px 10px;border-bottom:1px solid var(--win-border);background:var(--win-surface);align-items:center">
          <button type="button" class="cmd-btn" data-cmd="undo" title="${npT('Undo', 'Annuler')}">↶</button>
          <button type="button" class="cmd-btn" data-cmd="redo" title="${npT('Redo', 'Rétablir')}">↷</button>
          <div class="cmd-sep"></div>
          <select class="np-font-family" title="${npT('Font family', 'Police de caractères')}" style="width:auto;padding:3px 6px;font-size:.78rem">
            <option value="Georgia, serif">Georgia</option>
            <option value="'Segoe UI', Arial, sans-serif">Segoe UI</option>
            <option value="Arial, sans-serif">Arial</option>
            <option value="'Times New Roman', serif">Times New Roman</option>
            <option value="Verdana, sans-serif">Verdana</option>
            <option value="'Courier New', monospace">Courier New</option>
          </select>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-cmd="bold" title="${npT('Bold', 'Gras')}"><b>B</b></button>
          <button type="button" class="cmd-btn" data-cmd="italic" title="${npT('Italic', 'Italique')}"><i>I</i></button>
          <button type="button" class="cmd-btn" data-cmd="underline" title="${npT('Underline', 'Souligné')}"><u>U</u></button>
          <button type="button" class="cmd-btn" data-cmd="strikeThrough" title="${npT('Strikethrough', 'Barré')}"><s>S</s></button>
          <label class="cmd-btn" title="${npT('Text color', 'Couleur du texte')}" style="gap:3px;padding:3px 6px">
            🎨<input type="color" class="np-fore-color" value="#1a1a1a" style="width:18px;height:18px;padding:0;border:none;background:none;cursor:pointer">
          </label>
          <label class="cmd-btn" title="${npT('Highlight color', 'Couleur de surlignage')}" style="gap:3px;padding:3px 6px">
            🖍️<input type="color" class="np-hilite-color" value="#fef08a" style="width:18px;height:18px;padding:0;border:none;background:none;cursor:pointer">
          </label>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-blk="H1" title="${npT('Heading 1', 'Titre 1')}">H1</button>
          <button type="button" class="cmd-btn" data-blk="H2" title="${npT('Heading 2', 'Titre 2')}">H2</button>
          <button type="button" class="cmd-btn" data-blk="H3" title="${npT('Heading 3', 'Titre 3')}">H3</button>
          <button type="button" class="cmd-btn" data-blk="P" title="${npT('Paragraph', 'Paragraphe')}">P</button>
          <button type="button" class="cmd-btn" data-blk="BLOCKQUOTE" title="${npT('Quote', 'Citation')}">❝</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-cmd="insertUnorderedList" title="${npT('Bulleted list', 'Liste à puces')}">•</button>
          <button type="button" class="cmd-btn" data-cmd="insertOrderedList" title="${npT('Numbered list', 'Liste numérotée')}">1.</button>
          <button type="button" class="cmd-btn" data-cmd="justifyLeft" title="${npT('Align left', 'Aligner à gauche')}">⬅</button>
          <button type="button" class="cmd-btn" data-cmd="justifyCenter" title="${npT('Align center', 'Centrer')}">⬌</button>
          <button type="button" class="cmd-btn" data-cmd="justifyRight" title="${npT('Align right', 'Aligner à droite')}">➡</button>
          <button type="button" class="cmd-btn" data-cmd="justifyFull" title="${npT('Justify', 'Justifier')}">☰</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn np-ins-img" title="${npT('Insert image', 'Insérer une image')}">🖼️</button>
          <input type="file" class="np-ins-img-inp" accept="image/*" style="display:none">
          <button type="button" class="cmd-btn np-ins-tbl" title="${npT('Insert table', 'Insérer un tableau')}">▦</button>
          <button type="button" class="cmd-btn np-ins-link" title="${npT('Insert link', 'Insérer un lien')}">🔗</button>
          <button type="button" class="cmd-btn" data-cmd="insertHorizontalRule" title="${npT('Horizontal rule', 'Ligne horizontale')}">―</button>
          <button type="button" class="cmd-btn" data-cmd="removeFormat" title="${npT('Clear formatting', 'Effacer le formatage')}">🧹</button>
        </div>

        <!-- Main Editor Workspace -->
        <div style="display:flex;flex:1;min-height:0">
          <!-- EPUB Sidebar with Tabs -->
          <div class="np-epub-side" style="display:${state.epubMode ? 'flex' : 'none'};width:280px;flex-shrink:0;border-right:1px solid var(--win-border);flex-direction:column;background:var(--win-surface)">
            <div style="display:flex;border-bottom:1px solid var(--win-border)">
              <button type="button" class="cmd-btn np-etab" data-et="chapters" style="flex:1;border-radius:0;font-size:.74rem;padding:6px 2px">📑 ${npT('Ch.', 'Ch.')}</button>
              <button type="button" class="cmd-btn np-etab" data-et="meta" style="flex:1;border-radius:0;font-size:.74rem;padding:6px 2px">ℹ️ ${npT('Info', 'Infos')}</button>
              <button type="button" class="cmd-btn np-etab" data-et="css" style="flex:1;border-radius:0;font-size:.74rem;padding:6px 2px">🎨 CSS</button>
              <button type="button" class="cmd-btn np-etab" data-et="export" style="flex:1;border-radius:0;font-size:.74rem;padding:6px 2px">📤 ${npT('Conv.', 'Conv.')}</button>
            </div>
            <div class="np-epub-side-body" style="flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px"></div>
          </div>

          <div style="flex:1;display:flex;flex-direction:column;min-width:0">
            <div class="np-ch-bar" style="display:${state.epubMode ? 'flex' : 'none'};padding:5px 10px;gap:8px;align-items:center;border-bottom:1px solid var(--win-border);background:var(--win-bg)">
              <small style="color:var(--win-muted)">${npT('Chapter:', 'Chapitre :')}</small>
              <input type="text" class="np-ch-title" style="flex:1;padding:3px 8px;font-weight:600;background:var(--win-surface);color:var(--win-text);border:1px solid var(--win-border);border-radius:4px">
            </div>
            <textarea class="np-plain" spellcheck="false" style="display:${state.mode === 'text' ? 'block' : 'none'};flex:1;width:100%;padding:14px;border:none;outline:none;resize:none;background:var(--win-bg);color:var(--win-text);font-family:Consolas,monospace;font-size:${state.fontSize}px;line-height:1.55"></textarea>
            <div class="np-rich" contenteditable="true" style="display:${state.mode === 'rich' ? 'block' : 'none'};flex:1;overflow-y:auto;padding:22px 32px;background:#faf9f6;color:#1a1a1a;font-family:Georgia,serif;font-size:${state.fontSize}px;line-height:1.7;outline:none"></div>
          </div>
        </div>

        <!-- Status Bar -->
        <div style="padding:4px 12px;font-size:.76rem;color:var(--win-muted);border-top:1px solid var(--win-border);display:flex;justify-content:space-between;gap:10px;background:var(--win-surface)">
          <span class="np-stats">0 ${npT('words', 'mots')}</span>
          <span class="np-autosave-lbl" style="color:var(--ok)"></span>
          <span class="np-status-lbl">${state.epubMode ? 'EPUB 3' : 'UTF-8'}</span>
        </div>
      </div>
    `;

    const plainEl = meta.bodyEl.querySelector('.np-plain');
    const richEl = meta.bodyEl.querySelector('.np-rich');
    const pathInp = meta.bodyEl.querySelector('.np-path');
    const fmtBar = meta.bodyEl.querySelector('.np-fmt-bar');
    const findBar = meta.bodyEl.querySelector('.np-find-bar');
    const draftBar = meta.bodyEl.querySelector('.np-draft-bar');
    const draftMsg = meta.bodyEl.querySelector('.np-draft-msg');
    const epubSide = meta.bodyEl.querySelector('.np-epub-side');
    const epubSideBody = meta.bodyEl.querySelector('.np-epub-side-body');
    const chBar = meta.bodyEl.querySelector('.np-ch-bar');
    const chTitleInp = meta.bodyEl.querySelector('.np-ch-title');
    const statsEl = meta.bodyEl.querySelector('.np-stats');
    const autoSaveLbl = meta.bodyEl.querySelector('.np-autosave-lbl');
    const statusLbl = meta.bodyEl.querySelector('.np-status-lbl');
    const modeBtn = meta.bodyEl.querySelector('.np-mode-btn');
    const epubBtn = meta.bodyEl.querySelector('.np-epub-btn');
    const previewBtn = meta.bodyEl.querySelector('.np-preview-btn');
    const speakBtn = meta.bodyEl.querySelector('.np-speak');
    const dlBtn = meta.bodyEl.querySelector('.np-dl');
    const allBookLbl = meta.bodyEl.querySelector('.np-find-allbook-lbl');
    const allBookCb = meta.bodyEl.querySelector('.np-find-allbook');

    let savedRange = null;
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

    function stripHtmlToText(h) {
      return String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function updateStats() {
      const txt = state.mode === 'rich' ? (richEl.innerText || '') : (plainEl.value || '');
      const trimmed = txt.trim();
      const words = trimmed ? trimmed.split(/\s+/).length : 0;
      const lines = txt ? txt.split('\n').length : 1;
      const mins = Math.max(1, Math.ceil(words / 220));
      let extra = '';
      if (state.epubMode) {
        let totalW = 0;
        state.book.chapters.forEach((c, i) => {
          const tStr = i === state.curCh ? trimmed : stripHtmlToText(c.html);
          totalW += tStr ? tStr.split(/\s+/).length : 0;
        });
        const pages = Math.max(1, Math.ceil(totalW / 275));
        extra = `  |  📚 ${totalW} ${npT('total words', 'mots au total')} (~${pages} p.)`;
      }
      statsEl.textContent = `${words} ${npT('words', 'mots')} (~${mins} min) · ${txt.length} ${npT('chars', 'car.')} · ${lines} ${npT('line(s)', 'ligne(s)')}${extra}`;
    }

    function syncChapterFromEditor() {
      if (!state.epubMode || !state.book.chapters[state.curCh]) return;
      state.book.chapters[state.curCh].title = chTitleInp.value.trim() || (npT('Chapter ', 'Chapitre ') + (state.curCh + 1));
      state.book.chapters[state.curCh].html = state.mode === 'rich'
        ? richEl.innerHTML
        : ('<p>' + escHtml(plainEl.value).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br/>') + '</p>');
    }

    function loadChapterToEditor(idx) {
      state.curCh = Math.max(0, Math.min(state.book.chapters.length - 1, idx));
      const ch = state.book.chapters[state.curCh];
      chTitleInp.value = ch.title || '';
      richEl.innerHTML = sanitizeHtml(ch.html || '');
      plainEl.value = ch.html || '';
      updateStats();
      renderEpubSidebar();
    }

    // Export helpers
    function buildFullBookHtml(forPrint = false) {
      syncChapterFromEditor();
      const m = state.book.metadata;
      const safeCover = isSafeCoverUri(state.book.cover_b64) ? state.book.cover_b64 : '';
      const coverSec = safeCover
        ? `<div class="book-cover" style="text-align:center;page-break-after:always;margin-bottom:2em"><img src="${escHtml(safeCover)}" style="max-width:100%;max-height:85vh;border-radius:6px"/><h1>${escHtml(m.title || '')}</h1><p style="font-style:italic">${escHtml(m.author || '')}</p></div>`
        : `<div class="book-title" style="text-align:center;page-break-after:always;margin:3em 0"><h1>${escHtml(m.title || '')}</h1><p style="font-style:italic">${escHtml(m.author || '')}</p></div>`;
      const tocSec = `<nav class="book-toc" style="page-break-after:always;margin-bottom:2em"><h2>${npT('Table of Contents', 'Table des matières')}</h2><ol>${state.book.chapters.map((c, i) => `<li><a href="#ch_${i + 1}">${escHtml(c.title)}</a></li>`).join('')}</ol></nav>`;
      const bodySec = state.book.chapters.map((c, i) =>
        `<section id="ch_${i + 1}" class="book-chapter" style="${forPrint ? 'page-break-before:always;' : 'margin-top:2.5em;'}">${sanitizeHtml(c.html)}</section>`
      ).join('\n');

      return `<!DOCTYPE html>
<html lang="${escHtml(m.language || 'en')}">
<head>
<meta charset="UTF-8">
<meta name="author" content="${escHtml(m.author || '')}">
<title>${escHtml(m.title || 'Book')}</title>
<style>
${sanitizeCss(state.book.css || '')}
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
        downloadBlob(buildFullBookHtml(false), baseName + '.html', 'text/html;charset=utf-8');
        showToast(npT('Exported to HTML!', 'Exporté en HTML !'), 'ok');
      } else if (fmt === 'md') {
        const m = state.book.metadata;
        let out = `# ${m.title || 'Book'}\n\n*${m.author || ''}*\n\n---\n\n`;
        state.book.chapters.forEach(c => {
          out += `## ${c.title}\n\n${htmlToMarkdown(c.html)}\n\n---\n\n`;
        });
        downloadBlob(out, baseName + '.md', 'text/markdown;charset=utf-8');
        showToast(npT('Exported to Markdown!', 'Exporté en Markdown !'), 'ok');
      } else if (fmt === 'txt') {
        const m = state.book.metadata;
        let out = `${(m.title || 'Book').toUpperCase()}\n${m.author || ''}\n${'='.repeat(40)}\n\n`;
        state.book.chapters.forEach((c, i) => {
          out += `\n\n--- ${i + 1}. ${c.title} ---\n\n${htmlToMarkdown(c.html)}\n`;
        });
        downloadBlob(out.trim() + '\n', baseName + '.txt', 'text/plain;charset=utf-8');
        showToast(npT('Exported to TXT!', 'Exporté en TXT !'), 'ok');
      } else if (fmt === 'pdf') {
        const w = window.open('', '_blank', 'width=900,height=740');
        if (!w) return;
        w.document.write(buildFullBookHtml(true));
        w.document.close();
        setTimeout(() => w.print(), 250);
      }
    }

    // Auto-split current text into chapters
    function autoSplitChapters() {
      syncChapterFromEditor();
      const rawHtml = state.book.chapters[state.curCh]?.html || '';
      const rawText = state.mode === 'rich' ? (richEl.innerText || '') : (plainEl.value || '');
      let parts = [];

      // Try splitting on <h1> / <h2> first
      if (/<h[12][^>]*>/i.test(rawHtml) && rawHtml.split(/<h[12][^>]*>/i).length > 2) {
        const tokens = rawHtml.split(/(?=<h[12][^>]*>)/i).map(x => x.trim()).filter(Boolean);
        tokens.forEach((tok, idx) => {
          const m = tok.match(/<h[12][^>]*>(.*?)<\/h[12]>/i);
          const title = m ? m[1].replace(/<[^>]+>/g, '').trim() : (npT('Chapter ', 'Chapitre ') + (idx + 1));
          parts.push({ id: 'chap_' + (idx + 1), title, html: tok });
        });
      } else {
        // Split on lines starting with Chapter / Chapitre / #
        const lines = rawText.split(/\r?\n/);
        let curTitle = null;
        let curBuf = [];
        const headingRx = /^(?:#{1,2}\s+|(?:chapter|chapitre|partie|part)\s+[0-9ivxlcdm]+[:.\-\s]*)(.*)$/i;
        lines.forEach(line => {
          const tr = line.trim();
          if (headingRx.test(tr)) {
            if (curTitle !== null || curBuf.some(l => l.trim())) {
              const tName = curTitle || npT('Prologue', 'Prologue');
              const bodyHtml = curBuf.filter(l => l.trim()).map(l => `<p>${escHtml(l)}</p>`).join('');
              parts.push({ id: 'chap_' + (parts.length + 1), title: tName, html: `<h1>${escHtml(tName)}</h1>${bodyHtml || '<p></p>'}` });
            }
            curTitle = tr.replace(/^#{1,2}\s+/, '').trim();
            curBuf = [];
          } else {
            curBuf.push(line);
          }
        });
        if (curTitle !== null || curBuf.some(l => l.trim())) {
          const tName = curTitle || (npT('Chapter ', 'Chapitre ') + (parts.length + 1));
          const bodyHtml = curBuf.filter(l => l.trim()).map(l => `<p>${escHtml(l)}</p>`).join('');
          parts.push({ id: 'chap_' + (parts.length + 1), title: tName, html: `<h1>${escHtml(tName)}</h1>${bodyHtml || '<p></p>'}` });
        }
      }

      if (parts.length < 2) {
        showToast(npT('No chapter headings found (use "Chapter 1", "Chapitre 1", "# Title" or H1).', 'Aucun titre de chapitre détecté (utilisez "Chapitre 1", "Chapter 1", "# Titre" ou H1).'), 'err');
        return;
      }
      if (!confirm(npT(`Split into ${parts.length} chapters?`, `Découper en ${parts.length} chapitres ?`))) return;
      state.book.chapters.splice(state.curCh, 1, ...parts);
      state.dirty = true;
      loadChapterToEditor(state.curCh);
      showToast(npT(`Split into ${parts.length} chapters!`, `Découpé en ${parts.length} chapitres !`), 'ok');
    }

    // E-Reader Preview Modal
    function openEreaderPreview() {
      syncChapterFromEditor();
      const old = document.getElementById('np-ereader-modal');
      if (old) old.remove();

      const modal = document.createElement('div');
      modal.id = 'np-ereader-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:860px;width:94vw;height:86vh;display:flex;flex-direction:column;padding:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--win-border)">
            <strong>👁️ ${npT('E-Reader Preview', 'Aperçu Liseuse')} — ${escHtml(state.book.metadata.title || '')}</strong>
            <div class="win-cmd-group">
              <select id="er-ch-sel" style="width:auto;padding:3px 6px;font-size:.78rem"></select>
              <button type="button" class="cmd-btn er-th" data-th="day">☀️ ${npT('Day', 'Jour')}</button>
              <button type="button" class="cmd-btn er-th" data-th="sepia">📜 ${npT('Sepia', 'Sépia')}</button>
              <button type="button" class="cmd-btn er-th" data-th="night">🌙 ${npT('Night', 'Nuit')}</button>
              <select id="er-size" style="width:auto;padding:3px 6px;font-size:.78rem">
                <option value="390px">📱 Mobile</option>
                <option value="540px" selected>📖 ${npT('E-Reader 6"', 'Liseuse 6"')}</option>
                <option value="100%">💻 ${npT('Tablet', 'Tablette')}</option>
              </select>
              <button type="button" class="btn-win sec" id="er-close">✖</button>
            </div>
          </div>
          <div style="flex:1;min-height:0;display:flex;justify-content:center;padding:12px;background:rgba(0,0,0,0.3);overflow:auto">
            <iframe id="er-frame" sandbox="" style="width:540px;height:100%;border:1px solid var(--win-border);border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,0.45)"></iframe>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      const frame = modal.querySelector('#er-frame');
      const chSel = modal.querySelector('#er-ch-sel');
      const sizeSel = modal.querySelector('#er-size');
      let erTheme = 'day';
      let erIdx = state.book.cover_b64 ? -1 : state.curCh;

      if (state.book.cover_b64) {
        const opt = document.createElement('option');
        opt.value = '-1';
        opt.textContent = '🖼️ ' + npT('Cover', 'Couverture');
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
        const palette = {
          day: 'body { background:#ffffff !important; color:#1a1a1a !important; }',
          sepia: 'body { background:#f4ecd8 !important; color:#5b4636 !important; }',
          night: 'body { background:#18181b !important; color:#e4e4e7 !important; } a { color:#60cdff; }'
        }[erTheme];
        const safeCover = isSafeCoverUri(state.book.cover_b64) ? state.book.cover_b64 : '';
        const content = erIdx === -1
          ? (safeCover ? `<div style="text-align:center;padding:10px"><img src="${escHtml(safeCover)}" style="max-width:100%;max-height:85vh;border-radius:6px"/></div>` : '')
          : sanitizeHtml(state.book.chapters[erIdx]?.html || '');
        frame.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${sanitizeCss(state.book.css || '')}\n${palette}\nimg{max-width:100%;height:auto;}</style></head><body>${content}</body></html>`;
      }

      chSel.onchange = () => { erIdx = parseInt(chSel.value, 10); renderFrame(); };
      sizeSel.onchange = () => { frame.style.width = sizeSel.value; };
      modal.querySelectorAll('.er-th').forEach(b => b.onclick = () => { erTheme = b.dataset.th; renderFrame(); });
      modal.querySelector('#er-close').onclick = () => modal.remove();
      renderFrame();
    }

    // Auto-save draft
    function saveDraftLocally() {
      if (!state.dirty) return;
      try {
        if (state.epubMode) syncChapterFromEditor();
        const snap = {
          ts: Date.now(),
          mode: state.mode,
          epubMode: state.epubMode,
          plain: plainEl.value,
          rich: richEl.innerHTML,
          book: state.epubMode ? state.book : null
        };
        localStorage.setItem(draftKey, JSON.stringify(snap));
        const hm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        autoSaveLbl.textContent = `${npT('Auto-draft:', 'Brouillon auto :')} ${hm}`;
      } catch (e) {}
    }

    function checkExistingDraft() {
      try {
        const raw = localStorage.getItem(draftKey);
        if (!raw) return;
        const snap = JSON.parse(raw);
        if (!snap || !snap.ts) return;
        const dt = new Date(snap.ts).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        draftMsg.textContent = `💾 ${npT('Auto-saved draft found', 'Brouillon auto-sauvegardé trouvé')} (${dt}).`;
        draftBar.style.display = 'flex';
        meta.bodyEl.querySelector('.np-draft-restore').onclick = () => {
          if (snap.epubMode && snap.book) {
            state.book = snap.book;
            if (!state.epubMode) epubBtn.click();
            loadChapterToEditor(0);
          } else {
            if (snap.mode && snap.mode !== state.mode) setMode(snap.mode);
            plainEl.value = snap.plain || '';
            richEl.innerHTML = sanitizeHtml(snap.rich || '');
            updateStats();
          }
          state.dirty = true;
          draftBar.style.display = 'none';
          showToast(npT('Draft restored!', 'Brouillon restauré !'), 'ok');
        };
        meta.bodyEl.querySelector('.np-draft-discard').onclick = () => {
          localStorage.removeItem(draftKey);
          draftBar.style.display = 'none';
        };
      } catch (e) {}
    }

    const autoSaveTimer = setInterval(saveDraftLocally, 20000);
    meta.cleanups.push(() => {
      clearInterval(autoSaveTimer);
      if (state.speaking && window.speechSynthesis) window.speechSynthesis.cancel();
    });

    function renderEpubSidebar() {
      if (!state.epubMode) return;
      epubSide.querySelectorAll('.np-etab').forEach(b => {
        b.style.borderBottom = b.dataset.et === state.epubTab ? '2px solid var(--win-accent)' : 'none';
        b.style.fontWeight = b.dataset.et === state.epubTab ? '700' : '400';
      });

      if (state.epubTab === 'chapters') {
        epubSideBody.innerHTML = `
          <div style="display:flex;gap:4px">
            <button type="button" class="btn-win np-ep-add" style="flex:1;font-size:.76rem">+ ${npT('Chapter', 'Chapitre')}</button>
            <button type="button" class="btn-win sec np-ep-split" title="${npT('Auto-split text into chapters', 'Découper auto en chapitres')}" style="font-size:.76rem">✂️ ${npT('Split', 'Découper')}</button>
          </div>
          <button type="button" class="btn-win sec np-ep-imp" style="width:100%;font-size:.75rem">📥 ${npT('Import .txt / .md / .html', 'Importer .txt / .md / .html')}</button>
          <input type="file" class="np-ep-imp-inp" accept=".txt,.md,.html,.htm" style="display:none">
          <div style="display:flex;flex-direction:column;gap:4px">
            ${state.book.chapters.map((c, i) => `
              <div class="np-ep-row" data-i="${i}" style="display:flex;align-items:center;gap:2px;padding:5px 6px;border-radius:5px;cursor:pointer;background:${i===state.curCh?'rgba(96,205,255,0.2)':'transparent'};border:1px solid ${i===state.curCh?'var(--win-accent)':'var(--win-border)'}">
                <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.78rem">${i+1}. ${escHtml(c.title)}</span>
                <button type="button" class="cmd-btn np-ep-up" data-i="${i}" title="${npT('Move up', 'Monter')}" style="padding:1px 3px;font-size:.66rem">↑</button>
                <button type="button" class="cmd-btn np-ep-dn" data-i="${i}" title="${npT('Move down', 'Descendre')}" style="padding:1px 3px;font-size:.66rem">↓</button>
                ${i < state.book.chapters.length - 1 ? `<button type="button" class="cmd-btn np-ep-mrg" data-i="${i}" title="${npT('Merge with next', 'Fusionner avec suivant')}" style="padding:1px 3px;font-size:.66rem">⛓️</button>` : ''}
                <button type="button" class="cmd-btn np-ep-rm" data-i="${i}" title="${npT('Delete chapter', 'Supprimer')}" style="padding:1px 3px;font-size:.66rem">🗑️</button>
              </div>
            `).join('')}
          </div>
        `;
        epubSideBody.querySelector('.np-ep-add').onclick = () => {
          syncChapterFromEditor();
          const n = state.book.chapters.length + 1;
          const chName = npT('Chapter ', 'Chapitre ') + n;
          state.book.chapters.push({ id: 'chap_' + n, title: chName, html: `<h1>${chName}</h1><p></p>` });
          state.dirty = true;
          loadChapterToEditor(state.book.chapters.length - 1);
        };
        epubSideBody.querySelector('.np-ep-split').onclick = autoSplitChapters;
        const impInp = epubSideBody.querySelector('.np-ep-imp-inp');
        epubSideBody.querySelector('.np-ep-imp').onclick = () => impInp.click();
        impInp.onchange = (e) => {
          const f = e.target.files[0];
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => {
            syncChapterFromEditor();
            const raw = String(rd.result || '');
            const baseT = f.name.replace(/\.[^.]+$/, '');
            let bodyHtml = '';
            if (/\.html?$/i.test(f.name)) {
              const mb = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
              bodyHtml = mb ? mb[1].trim() : raw;
            } else {
              bodyHtml = `<h1>${escHtml(baseT)}</h1>` + raw.split(/\r?\n\r?\n+/).map(p => `<p>${escHtml(p).replace(/\r?\n/g, '<br/>')}</p>`).join('');
            }
            state.book.chapters.push({ id: 'chap_' + (state.book.chapters.length + 1), title: baseT, html: bodyHtml });
            state.dirty = true;
            loadChapterToEditor(state.book.chapters.length - 1);
            showToast(npT('Chapter imported!', 'Chapitre importé !'), 'ok');
          };
          rd.readAsText(f);
          impInp.value = '';
        };
        epubSideBody.querySelectorAll('.np-ep-row').forEach(r => r.onclick = (e) => {
          if (e.target.closest('button')) return;
          syncChapterFromEditor();
          loadChapterToEditor(parseInt(r.dataset.i, 10));
        });
        epubSideBody.querySelectorAll('.np-ep-up').forEach(b => b.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(b.dataset.i, 10);
          if (i > 0) { [state.book.chapters[i-1], state.book.chapters[i]] = [state.book.chapters[i], state.book.chapters[i-1]]; state.dirty = true; loadChapterToEditor(i-1); }
        });
        epubSideBody.querySelectorAll('.np-ep-dn').forEach(b => b.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(b.dataset.i, 10);
          if (i < state.book.chapters.length - 1) { [state.book.chapters[i+1], state.book.chapters[i]] = [state.book.chapters[i], state.book.chapters[i+1]]; state.dirty = true; loadChapterToEditor(i+1); }
        });
        epubSideBody.querySelectorAll('.np-ep-mrg').forEach(b => b.onclick = () => {
          syncChapterFromEditor();
          const i = parseInt(b.dataset.i, 10);
          if (i < state.book.chapters.length - 1) {
            state.book.chapters[i].html += '\n<hr/>\n' + state.book.chapters[i + 1].html;
            state.book.chapters.splice(i + 1, 1);
            state.dirty = true;
            loadChapterToEditor(i);
          }
        });
        epubSideBody.querySelectorAll('.np-ep-rm').forEach(b => b.onclick = () => {
          if (state.book.chapters.length <= 1) return;
          syncChapterFromEditor();
          state.book.chapters.splice(parseInt(b.dataset.i, 10), 1);
          state.dirty = true;
          loadChapterToEditor(Math.min(state.curCh, state.book.chapters.length - 1));
        });
      } else if (state.epubTab === 'meta') {
        const m = state.book.metadata;
        epubSideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">ℹ️ ${npT('EPUB Metadata', 'Métadonnées EPUB')}</div>
          <label style="font-size:.74rem;color:var(--win-muted)">${npT('Book title', 'Titre du livre')}<input type="text" class="np-ep-t" value="${escHtml(m.title||'')}" style="font-size:.78rem;padding:4px 6px;margin-top:2px"></label>
          <label style="font-size:.74rem;color:var(--win-muted)">${npT('Author', 'Auteur')}<input type="text" class="np-ep-a" value="${escHtml(m.author||'')}" style="font-size:.78rem;padding:4px 6px;margin-top:2px"></label>
          <label style="font-size:.74rem;color:var(--win-muted)">${npT('Language (en, fr)', 'Langue (en, fr)')}<input type="text" class="np-ep-l" value="${escHtml(m.language||'en')}" style="font-size:.78rem;padding:4px 6px;margin-top:2px"></label>
          <label style="font-size:.74rem;color:var(--win-muted)">${npT('Publisher', 'Éditeur')}<input type="text" class="np-ep-pub" value="${escHtml(m.publisher||'')}" style="font-size:.78rem;padding:4px 6px;margin-top:2px"></label>
          <label style="font-size:.74rem;color:var(--win-muted)">${npT('Description / Summary', 'Description / Résumé')}<textarea class="np-ep-desc" rows="3" style="width:100%;font-size:.76rem;padding:5px;margin-top:2px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);border-radius:4px">${escHtml(m.description||'')}</textarea></label>
          <label style="font-size:.74rem;color:var(--win-muted)">${npT('Cover image (JPG/PNG)', 'Couverture (JPG/PNG)')}<input type="file" class="np-ep-cov" accept="image/jpeg,image/png,image/webp" style="width:100%;font-size:.72rem;margin-top:3px"></label>
          ${isSafeCoverUri(state.book.cover_b64) ? `<img src="${escHtml(state.book.cover_b64)}" style="max-width:100%;border-radius:6px;border:1px solid var(--win-border)"><button type="button" class="btn-win sec np-ep-rmcov" style="font-size:.74rem">${npT('Remove cover', 'Retirer la couverture')}</button>` : ''}
        `;
        epubSideBody.querySelector('.np-ep-t').oninput = e => { state.book.metadata.title = e.target.value; state.dirty = true; };
        epubSideBody.querySelector('.np-ep-a').oninput = e => { state.book.metadata.author = e.target.value; state.dirty = true; };
        epubSideBody.querySelector('.np-ep-l').oninput = e => { state.book.metadata.language = e.target.value; state.dirty = true; };
        epubSideBody.querySelector('.np-ep-pub').oninput = e => { state.book.metadata.publisher = e.target.value; state.dirty = true; };
        epubSideBody.querySelector('.np-ep-desc').oninput = e => { state.book.metadata.description = e.target.value; state.dirty = true; };
        epubSideBody.querySelector('.np-ep-cov').onchange = e => {
          const f = e.target.files[0];
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => { state.book.cover_b64 = rd.result; state.dirty = true; renderEpubSidebar(); };
          rd.readAsDataURL(f);
        };
        const rmc = epubSideBody.querySelector('.np-ep-rmcov');
        if (rmc) rmc.onclick = () => { state.book.cover_b64 = ''; state.dirty = true; renderEpubSidebar(); };
      } else if (state.epubTab === 'css') {
        epubSideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">🎨 ${npT('Book CSS Stylesheet', 'Feuille de style CSS')}</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            <button type="button" class="preset-btn np-css-pre" data-p="novel">📖 ${npT('Novel', 'Roman')}</button>
            <button type="button" class="preset-btn np-css-pre" data-p="modern">✨ ${npT('Modern', 'Moderne')}</button>
            <button type="button" class="preset-btn np-css-pre" data-p="tech">💻 ${npT('Tech', 'Technique')}</button>
          </div>
          <textarea class="np-css-ed" style="flex:1;min-height:360px;width:100%;font-family:Consolas,monospace;font-size:.76rem;padding:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);border-radius:6px">${escHtml(state.book.css || '')}</textarea>
        `;
        const ed = epubSideBody.querySelector('.np-css-ed');
        ed.oninput = e => { state.book.css = e.target.value; state.dirty = true; };
        epubSideBody.querySelectorAll('.np-css-pre').forEach(b => b.onclick = () => {
          state.book.css = CSS_PRESETS[b.dataset.p] || CSS_PRESETS.novel;
          ed.value = state.book.css;
          state.dirty = true;
          showToast(npT('CSS preset applied!', 'Style CSS appliqué !'), 'ok');
        });
      } else {
        epubSideBody.innerHTML = `
          <div style="font-weight:700;font-size:.82rem">📤 ${npT('Convert & Export Book', 'Convertir & Exporter le livre')}</div>
          <small style="color:var(--win-muted)">${npT('Export your entire EPUB book (all chapters) into another format:', 'Exporter tout le livre EPUB (tous les chapitres) vers un autre format :')}</small>
          <button type="button" class="btn-win np-exp-btn" data-fmt="pdf" style="width:100%">📕 ${npT('Export / Print Book PDF', 'Exporter / Imprimer PDF Livre')}</button>
          <button type="button" class="btn-win sec np-exp-btn" data-fmt="html" style="width:100%">🌐 ${npT('Export Standalone HTML', 'Exporter en HTML autonome')}</button>
          <button type="button" class="btn-win sec np-exp-btn" data-fmt="md" style="width:100%">📝 ${npT('Export Markdown (.md)', 'Exporter en Markdown (.md)')}</button>
          <button type="button" class="btn-win sec np-exp-btn" data-fmt="txt" style="width:100%">📄 ${npT('Export Plain Text (.txt)', 'Exporter en Texte brut (.txt)')}</button>
          <hr style="border:none;border-top:1px solid var(--win-border);margin:4px 0">
          <hr style="border:none;border-top:1px solid var(--win-border);margin:4px 0">
          <div style="font-weight:700;font-size:.82rem">⚙️ ${npT('Server Conversion (Calibre)', 'Conversion Serveur (Calibre)')}</div>
          <div style="display:flex;gap:4px">
            <button type="button" class="btn-win np-srv-conv" data-fmt="docx" style="flex:1;font-size:.75rem">📘 DOCX</button>
            <button type="button" class="btn-win np-srv-conv" data-fmt="mobi" style="flex:1;font-size:.75rem">📱 MOBI</button>
            <button type="button" class="btn-win np-srv-conv" data-fmt="azw3" style="flex:1;font-size:.75rem">📖 AZW3</button>
          </div>
          <button type="button" class="btn-win sec np-srv-imp" style="width:100%;font-size:.76rem">📥 ${npT('Import DOCX / MOBI / PDF / ODT → EPUB', 'Importer DOCX / MOBI / PDF / ODT → EPUB')}</button>
          <input type="file" class="np-srv-imp-inp" accept=".docx,.odt,.mobi,.azw3,.rtf,.fb2,.pdf,.epub" style="display:none">
          <hr style="border:none;border-top:1px solid var(--win-border);margin:4px 0">
          <button type="button" class="btn-win sec np-exp-prev" style="width:100%">👁️ ${npT('Open E-Reader Preview', 'Ouvrir l\'aperçu Liseuse')}</button>
        `;
        epubSideBody.querySelectorAll('.np-exp-btn').forEach(b => b.onclick = () => exportBookAs(b.dataset.fmt));
        epubSideBody.querySelector('.np-exp-prev').onclick = openEreaderPreview;

        epubSideBody.querySelectorAll('.np-srv-conv').forEach(b => b.onclick = async () => {
          syncChapterFromEditor();
          const fmt = b.dataset.fmt;
          const origTxt = b.textContent;
          b.disabled = true; b.textContent = '⏳...';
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
          b.disabled = false; b.textContent = origTxt;
          if (!res.ok) { showAjaxError(res.error || 'Conversion error'); return; }
          showToast(npT(`Converted & saved: ${res.name}`, `Converti & enregistré : ${res.name}`), 'ok');
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          window.location.href = `/?share=${encodeURIComponent(state.share || 'home')}&download_file=${encodeURIComponent(res.rel)}`;
        });

        const srvImpInp = epubSideBody.querySelector('.np-srv-imp-inp');
        const srvImpBtn = epubSideBody.querySelector('.np-srv-imp');
        srvImpBtn.onclick = () => srvImpInp.click();
        srvImpInp.onchange = async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          const origTxt = srvImpBtn.textContent;
          srvImpBtn.disabled = true;
          srvImpBtn.textContent = '⏳ ' + npT('Converting to EPUB...', 'Conversion en EPUB...');
          const fd = new FormData();
          fd.append('csrf', CSRF_TOKEN);
          fd.append('action', 'ajax_epub_import');
          fd.append('file', f);
          try {
            const r = await fetch('/', { method: 'POST', body: fd });
            const res = await r.json();
            if (!res.ok) { showAjaxError(res.error || 'Import error'); }
            else {
              state.book.metadata = res.metadata || state.book.metadata;
              state.book.chapters = (res.chapters && res.chapters.length) ? res.chapters : state.book.chapters;
              state.book.css = res.css || state.book.css;
              state.book.cover_b64 = res.cover_b64 || '';
              state.isBoundToFile = false;
              state.dirty = true;
              pathInp.value = res.name || (f.name.replace(/\.[^.]+$/, '') + '.epub');
              state.epubTab = 'chapters';
              loadChapterToEditor(0);
              showToast(npT(`Imported "${f.name}" as EPUB!`, `« ${f.name} » importé en EPUB !`), 'ok');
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

    epubSide.querySelectorAll('.np-etab').forEach(b => b.onclick = () => {
      state.epubTab = b.dataset.et;
      renderEpubSidebar();
    });

    function setMode(newMode) {
      if (newMode === state.mode) return;
      if (newMode === 'rich') {
        richEl.innerHTML = plainEl.value.includes('<')
          ? sanitizeHtml(plainEl.value)
          : ('<p>' + escHtml(plainEl.value).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br>') + '</p>');
      } else {
        plainEl.value = state.epubMode ? richEl.innerHTML : (richEl.innerText || '');
      }
      state.mode = newMode;
      plainEl.style.display = newMode === 'text' ? 'block' : 'none';
      richEl.style.display = newMode === 'rich' ? 'block' : 'none';
      fmtBar.style.display = newMode === 'rich' ? 'flex' : 'none';
      modeBtn.textContent = newMode === 'rich' ? ('📝 ' + npT('Text', 'Texte')) : ('✨ ' + npT('Rich', 'Riche'));
      updateStats();
    }

    modeBtn.onclick = () => setMode(state.mode === 'text' ? 'rich' : 'text');
    previewBtn.onclick = openEreaderPreview;

    epubBtn.onclick = () => {
      state.epubMode = !state.epubMode;
      epubSide.style.display = state.epubMode ? 'flex' : 'none';
      chBar.style.display = state.epubMode ? 'flex' : 'none';
      previewBtn.style.display = state.epubMode ? 'inline-flex' : 'none';
      allBookLbl.style.display = state.epubMode ? 'flex' : 'none';
      epubBtn.style.background = state.epubMode ? 'var(--win-accent)' : '';
      epubBtn.style.color = state.epubMode ? '#000' : '';
      statusLbl.textContent = state.epubMode ? 'EPUB 3' : 'UTF-8';
      if (state.epubMode) {
        if (!/\.epub$/i.test(pathInp.value)) pathInp.value = (pathInp.value.replace(/\.[^.]+$/, '') || 'book') + '.epub';
        setMode('rich');
        state.book.chapters[state.curCh].html = richEl.innerHTML;
        loadChapterToEditor(state.curCh);
      } else {
        updateStats();
      }
    };

    // Text-to-Speech
    speakBtn.onclick = () => {
      if (!window.speechSynthesis) { showToast('TTS unavailable', 'err'); return; }
      if (state.speaking) {
        window.speechSynthesis.cancel();
        state.speaking = false;
        speakBtn.textContent = '🔊';
        return;
      }
      const txt = (state.mode === 'rich' ? richEl.innerText : plainEl.value).trim();
      if (!txt) return;
      const u = new SpeechSynthesisUtterance(txt.slice(0, 15000));
      u.lang = (state.epubMode && state.book.metadata.language) ? state.book.metadata.language : (langVal === 'fr' ? 'fr-FR' : 'en-US');
      u.onend = () => { state.speaking = false; speakBtn.textContent = '🔊'; };
      state.speaking = true;
      speakBtn.textContent = '⏹️';
      window.speechSynthesis.speak(u);
    };

    // Text tools
    meta.bodyEl.querySelector('.np-new').onclick = () => buildNotepadPro('home', '', '', state.epubMode);
    meta.bodyEl.querySelector('.np-wrap').onclick = () => {
      state.wrap = !state.wrap;
      plainEl.style.whiteSpace = state.wrap ? 'pre-wrap' : 'pre';
    };
    meta.bodyEl.querySelector('.np-zin').onclick = () => {
      state.fontSize = Math.min(32, state.fontSize + 2);
      plainEl.style.fontSize = richEl.style.fontSize = state.fontSize + 'px';
    };
    meta.bodyEl.querySelector('.np-zout').onclick = () => {
      state.fontSize = Math.max(10, state.fontSize - 2);
      plainEl.style.fontSize = richEl.style.fontSize = state.fontSize + 'px';
    };
    meta.bodyEl.querySelector('.np-upper').onclick = () => {
      if (state.mode === 'text') {
        const s = plainEl.selectionStart, e = plainEl.selectionEnd;
        plainEl.value = s !== e
          ? plainEl.value.slice(0, s) + plainEl.value.slice(s, e).toUpperCase() + plainEl.value.slice(e)
          : plainEl.value.toUpperCase();
        state.dirty = true; updateStats();
      }
    };
    meta.bodyEl.querySelector('.np-lower').onclick = () => {
      if (state.mode === 'text') {
        const s = plainEl.selectionStart, e = plainEl.selectionEnd;
        plainEl.value = s !== e
          ? plainEl.value.slice(0, s) + plainEl.value.slice(s, e).toLowerCase() + plainEl.value.slice(e)
          : plainEl.value.toLowerCase();
        state.dirty = true; updateStats();
      }
    };
    meta.bodyEl.querySelector('.np-sort').onclick = () => {
      if (state.mode === 'text') {
        plainEl.value = plainEl.value.split('\n').sort((a, b) => a.localeCompare(b)).join('\n');
        state.dirty = true; updateStats();
      }
    };
    meta.bodyEl.querySelector('.np-dedup').onclick = () => {
      if (state.mode === 'text') {
        plainEl.value = [...new Set(plainEl.value.split('\n'))].join('\n');
        state.dirty = true; updateStats();
      }
    };
    meta.bodyEl.querySelector('.np-date').onclick = () => {
      const stamp = new Date().toLocaleString();
      if (state.mode === 'rich') {
        restoreSelection();
        document.execCommand('insertText', false, stamp);
      } else {
        const s = plainEl.selectionStart;
        plainEl.value = plainEl.value.slice(0, s) + stamp + plainEl.value.slice(plainEl.selectionEnd);
      }
      state.dirty = true; updateStats();
    };
    meta.bodyEl.querySelector('.np-print').onclick = () => {
      if (state.epubMode) { exportBookAs('pdf'); return; }
      const w = window.open('', '_blank', 'width=820,height=700');
      if (!w) return;
      const content = state.mode === 'rich' ? sanitizeHtml(richEl.innerHTML) : ('<pre style="white-space:pre-wrap;font-family:monospace">' + escHtml(plainEl.value) + '</pre>');
      w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escHtml(pathInp.value)}</title></head><body style="font-family:Georgia,serif;padding:24px">${content}</body></html>`);
      w.document.close();
      w.print();
    };

    // Find & Replace (supports Whole Book in EPUB mode)
    const findIn = meta.bodyEl.querySelector('.np-find-in');
    const replIn = meta.bodyEl.querySelector('.np-repl-in');
    const caseCb = meta.bodyEl.querySelector('.np-find-case');
    meta.bodyEl.querySelector('.np-find-toggle').onclick = () => {
      findBar.style.display = findBar.style.display === 'none' ? 'flex' : 'none';
      if (findBar.style.display === 'flex') findIn.focus();
    };
    meta.bodyEl.querySelector('.np-find-close').onclick = () => { findBar.style.display = 'none'; };
    meta.bodyEl.querySelector('.np-find-next').onclick = () => {
      const q = findIn.value;
      if (!q || state.mode !== 'text') return;
      const src = caseCb.checked ? plainEl.value : plainEl.value.toLowerCase();
      const needle = caseCb.checked ? q : q.toLowerCase();
      let pos = src.indexOf(needle, plainEl.selectionEnd);
      if (pos === -1) pos = src.indexOf(needle, 0);
      if (pos !== -1) { plainEl.focus(); plainEl.setSelectionRange(pos, pos + q.length); }
    };
    meta.bodyEl.querySelector('.np-repl-all').onclick = () => {
      const q = findIn.value;
      if (!q) return;
      const flags = caseCb.checked ? 'g' : 'gi';
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
      if (state.epubMode && allBookCb && allBookCb.checked) {
        syncChapterFromEditor();
        let count = 0;
        state.book.chapters.forEach(c => {
          const m = c.html.match(rx);
          if (m) count += m.length;
          c.html = c.html.replace(rx, replIn.value);
        });
        loadChapterToEditor(state.curCh);
        state.dirty = true;
        showToast(npT(`Replaced ${count} occurrence(s) across the book.`, `${count} occurrence(s) remplacée(s) dans tout le livre.`), 'ok');
      } else {
        if (state.mode === 'text') plainEl.value = plainEl.value.replace(rx, replIn.value);
        else richEl.innerHTML = richEl.innerHTML.replace(rx, replIn.value);
        state.dirty = true; updateStats();
      }
    };

    // Rich formatting + Colors + Fonts + Insertions
    fmtBar.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => {
      restoreSelection();
      document.execCommand(b.dataset.cmd, false, null);
      state.dirty = true; updateStats();
    });
    fmtBar.querySelectorAll('[data-blk]').forEach(b => b.onclick = () => {
      restoreSelection();
      document.execCommand('formatBlock', false, b.dataset.blk);
      state.dirty = true; updateStats();
    });
    fmtBar.querySelector('.np-font-family').onchange = (e) => {
      restoreSelection();
      document.execCommand('fontName', false, e.target.value);
      state.dirty = true;
    };
    fmtBar.querySelector('.np-fore-color').oninput = (e) => {
      restoreSelection();
      document.execCommand('foreColor', false, e.target.value);
      state.dirty = true;
    };
    fmtBar.querySelector('.np-hilite-color').oninput = (e) => {
      restoreSelection();
      if (!document.execCommand('hiliteColor', false, e.target.value)) {
        document.execCommand('backColor', false, e.target.value);
      }
      state.dirty = true;
    };

    // Insert Image
    const imgInp = fmtBar.querySelector('.np-ins-img-inp');
    fmtBar.querySelector('.np-ins-img').onclick = () => { saveSelection(); imgInp.click(); };
    imgInp.onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        restoreSelection();
        document.execCommand('insertHTML', false, `<img src="${rd.result}" style="max-width:100%;height:auto;border-radius:4px;margin:6px 0"/>`);
        state.dirty = true; updateStats();
      };
      rd.readAsDataURL(f);
      imgInp.value = '';
    };

    // Insert Table
    fmtBar.querySelector('.np-ins-tbl').onclick = () => {
      saveSelection();
      const dim = prompt(npT('Table dimensions (rows x cols, e.g. 3x3):', 'Dimensions du tableau (lignes x colonnes, ex : 3x3) :'), '3x3');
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
      state.dirty = true; updateStats();
    };

    // Insert Link
    fmtBar.querySelector('.np-ins-link').onclick = () => {
      saveSelection();
      const rawUrl = prompt(npT('Link URL (e.g. https://...):', 'URL du lien (ex : https://...) :'), 'https://');
      const url = (rawUrl || '').trim();
      if (!url || url === 'https://') return;
      if (!/^(?:https?:\/\/|mailto:)/i.test(url)) {
        showToast(npT('Only http://, https:// or mailto: links are allowed.', 'Seuls les liens http://, https:// ou mailto: sont autorisés.'), 'err');
        return;
      }
      restoreSelection();
      const sel = window.getSelection();
      if (sel && sel.toString().trim()) {
        document.execCommand('createLink', false, url);
      } else {
        const lbl = prompt(npT('Link text:', 'Texte du lien :'), url) || url;
        document.execCommand('insertHTML', false, `<a href="${escHtml(url)}" target="_blank" rel="noopener">${escHtml(lbl)}</a>`);
      }
      state.dirty = true; updateStats();
    };

    // Save As modal with folder browser + anti-overwrite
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

    function openNotepadProSaveModal(onConfirm) {
      const oldModal = document.getElementById('np-pro-save-modal');
      if (oldModal) oldModal.remove();

      const modal = document.createElement('div');
      modal.id = 'np-pro-save-modal';
      modal.className = 'win-modal-bg';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:540px">
          <h3>💾 ${npT('Save file', 'Enregistrer le fichier')}</h3>
          <div class="act-row" style="margin-bottom:8px">
            <select id="np-sm-share" style="flex:1"></select>
            <button type="button" class="btn-win sec" id="np-sm-up" title="${npT('Parent folder', 'Dossier parent')}">⬆️</button>
            <button type="button" class="btn-win sec" id="np-sm-mkdir" title="${npT('New folder', 'Nouveau dossier')}">➕ ${npT('Folder', 'Dossier')}</button>
          </div>
          <div style="font-size:.8rem;color:var(--win-muted);margin-bottom:6px">
            ${npT('Location:', 'Emplacement :')} <strong id="np-sm-curpath" style="color:var(--win-text)">/</strong>
          </div>
          <div id="np-sm-list" class="np-open-list" style="max-height:220px;margin-bottom:10px"></div>
          <div style="margin-bottom:8px">
            <small style="color:var(--win-muted)">${npT('File name', 'Nom du fichier')}</small>
            <input type="text" id="np-sm-fname" placeholder="note.txt" required>
          </div>
          <div id="np-sm-warn" style="display:none;margin-bottom:10px;padding:8px 10px;border-radius:6px;background:rgba(245,158,11,0.18);border:1px solid #f59e0b;color:#fcd34d;font-size:.82rem"></div>
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="btn-win sec" id="np-sm-cancel">${npT('Cancel', 'Annuler')}</button>
            <button type="button" class="btn-win" id="np-sm-ok">💾 ${npT('Save here', 'Enregistrer ici')}</button>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.classList.remove('open'); };
      document.body.appendChild(modal);

      const selShare = modal.querySelector('#np-sm-share');
      const curPathLbl = modal.querySelector('#np-sm-curpath');
      const listEl = modal.querySelector('#np-sm-list');
      const fnameInp = modal.querySelector('#np-sm-fname');
      const warnEl = modal.querySelector('#np-sm-warn');

      const shares = (typeof INITIAL_FDATA !== 'undefined' && INITIAL_FDATA && INITIAL_FDATA.shares)
        ? INITIAL_FDATA.shares
        : [{ key: 'home', label: 'Home' }, { key: 'public', label: 'Public' }];
      selShare.innerHTML = shares.map(s => `<option value="${escHtml(s.key)}">${escHtml(s.label)}</option>`).join('');

      let browseShare = state.share || 'home';
      const curRelVal = (pathInp.value.trim() || state.rel || '');
      const slashIdx = curRelVal.lastIndexOf('/');
      let browseDir = slashIdx >= 0 ? curRelVal.slice(0, slashIdx) : '';
      let initName = slashIdx >= 0 ? curRelVal.slice(slashIdx + 1) : (curRelVal || (state.epubMode ? 'book.epub' : 'note.txt'));
      let existingFiles = new Set();

      selShare.value = browseShare;
      fnameInp.value = initName;
      warnEl.style.display = 'none';

      async function loadDir(sh, dir) {
        browseShare = sh;
        browseDir = dir;
        curPathLbl.textContent = `${sh} / ${dir}`;
        listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${npT('Loading...', 'Chargement...')}</div>`;
        warnEl.style.display = 'none';
        try {
          const r = await fetch(`/?ajax_list=1&share=${encodeURIComponent(sh)}&path=${encodeURIComponent(dir)}`);
          const j = await r.json();
          if (!j.ok) {
            listEl.innerHTML = `<div style="padding:10px;color:var(--danger)">${escHtml(j.error || npT('Error', 'Erreur'))}</div>`;
            return;
          }
          const entries = j.entries || [];
          existingFiles = new Set(entries.filter(e => !e.is_dir).map(e => String(e.name).toLowerCase()));
          listEl.innerHTML = '';
          const dirs = entries.filter(e => e.is_dir);
          const files = entries.filter(e => !e.is_dir);
          if (!dirs.length && !files.length) {
            listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${npT('Empty folder', 'Dossier vide')}</div>`;
          }
          dirs.forEach(d => {
            const row = document.createElement('div');
            row.className = 'np-open-row';
            row.innerHTML = `<span>📁 ${escHtml(d.name)}</span><small style="color:var(--win-muted)">${npT('Open →', 'Ouvrir →')}</small>`;
            row.onclick = () => loadDir(browseShare, d.rel);
            listEl.appendChild(row);
          });
          files.forEach(f => {
            const row = document.createElement('div');
            row.className = 'np-open-row';
            row.style.opacity = '0.65';
            row.innerHTML = `<span>📄 ${escHtml(f.name)}</span><small style="color:var(--win-muted)">${npT('existing', 'existant')}</small>`;
            listEl.appendChild(row);
          });
        } catch (e) {
          listEl.innerHTML = `<div style="padding:10px;color:var(--danger)">${npT('Network error', 'Erreur réseau')}</div>`;
        }
      }

      selShare.onchange = () => loadDir(selShare.value, '');
      modal.querySelector('#np-sm-up').onclick = () => {
        if (!browseDir) return;
        const p = browseDir.split('/');
        p.pop();
        loadDir(browseShare, p.join('/'));
      };
      modal.querySelector('#np-sm-mkdir').onclick = async () => {
        const dname = prompt(npT('New folder name:', 'Nom du nouveau dossier :'));
        if (!dname || !dname.trim()) return;
        const res = await postExplorerAction({ action: 'ajax_mkdir', share: browseShare, path: browseDir, folder_name: dname.trim() });
        if (!res.ok) { showAjaxError(res.error || npT('Folder creation error', 'Erreur création dossier')); return; }
        loadDir(browseShare, browseDir);
      };
      modal.querySelector('#np-sm-cancel').onclick = () => modal.classList.remove('open');

      const confirmSave = async () => {
        let fname = fnameInp.value.trim().replace(/[\\/]/g, '');
        if (!fname) { fnameInp.focus(); return; }
        if (state.epubMode) {
          if (!/\.epub$/i.test(fname)) fname += '.epub';
        } else if (!fname.includes('.')) {
          fname += '.txt';
        }
        fnameInp.value = fname;

        if (existingFiles.has(fname.toLowerCase())) {
          const suggested = suggestUniqueFilename(fname, existingFiles);
          warnEl.textContent = npT(
            `⚠️ "${fname}" already exists here (overwrite blocked). Suggested name: "${suggested}". Click Save again to confirm.`,
            `⚠️ « ${fname} » existe déjà dans ce dossier (écrasement interdit). Nouveau nom proposé : « ${suggested} ». Cliquez à nouveau sur Enregistrer pour valider.`
          );
          warnEl.style.display = 'block';
          fnameInp.value = suggested;
          fnameInp.focus();
          fnameInp.select();
          return;
        }

        const fullRel = browseDir ? `${browseDir}/${fname}` : fname;
        modal.classList.remove('open');
        await onConfirm(browseShare, fullRel);
      };

      modal.querySelector('#np-sm-ok').onclick = confirmSave;
      fnameInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmSave(); } };

      modal.classList.add('open');
      loadDir(browseShare, browseDir);
      setTimeout(() => { fnameInp.focus(); fnameInp.select(); }, 60);
    }

    async function performSave(targetShare, targetRel) {
      if (state.epubMode || /\.epub$/i.test(targetRel)) {
        syncChapterFromEditor();
        const res = await postExplorerAction({
          action: 'ajax_epub_save',
          share: targetShare,
          item_rel: targetRel,
          payload: JSON.stringify(state.book)
        });
        if (!res.ok) { showAjaxError(res.error || npT('EPUB save error', 'Erreur sauvegarde EPUB')); return; }
        state.share = targetShare; state.rel = res.rel; state.name = res.name;
        state.isBoundToFile = true; state.dirty = false;
        pathInp.value = res.rel;
        if (meta.titleEl) meta.titleEl.textContent = 'Notepad Pro — ' + res.name;
        localStorage.removeItem(draftKey);
        draftBar.style.display = 'none';
        autoSaveLbl.textContent = '';
        dlBtn.style.display = 'inline-flex';
        showToast(npT('EPUB saved!', 'EPUB enregistré !'), 'ok');
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
      } else {
        const content = state.mode === 'rich' ? richEl.innerHTML : plainEl.value;
        const res = await postExplorerAction({
          action: 'ajax_write_file',
          share: targetShare,
          item_rel: targetRel,
          content: content
        });
        if (!res.ok) { showAjaxError(res.error || npT('Save error', 'Erreur de sauvegarde')); return; }
        state.share = targetShare; state.rel = res.rel || targetRel;
        state.name = res.name || state.rel.split('/').pop();
        state.isBoundToFile = true; state.dirty = false;
        pathInp.value = state.rel;
        if (meta.titleEl) meta.titleEl.textContent = 'Notepad Pro — ' + state.name;
        localStorage.removeItem(draftKey);
        draftBar.style.display = 'none';
        autoSaveLbl.textContent = '';
        dlBtn.style.display = 'inline-flex';
        showToast(npT('File saved!', 'Fichier enregistré !'), 'ok');
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
      }
    }

    async function saveFile(forceModal = false) {
      const typedRel = pathInp.value.trim();
      const changedPath = state.isBoundToFile && typedRel && typedRel !== state.rel;
      if (forceModal || !state.isBoundToFile || changedPath) {
        openNotepadProSaveModal(performSave);
      } else {
        await performSave(state.share, state.rel);
      }
    }

    meta.bodyEl.querySelector('.np-save').onclick = () => saveFile(false);
    meta.bodyEl.querySelector('.np-saveas').onclick = () => saveFile(true);
    dlBtn.onclick = () => {
      if (state.rel) window.location.href = `/?share=${encodeURIComponent(state.share)}&download_file=${encodeURIComponent(state.rel)}`;
    };

    meta.bodyEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveFile(false); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); findBar.style.display = 'flex'; findIn.focus(); }
    });

    plainEl.addEventListener('input', () => { state.dirty = true; updateStats(); });
    richEl.addEventListener('input', () => { state.dirty = true; updateStats(); });
    chTitleInp.addEventListener('input', () => {
      if (state.book.chapters[state.curCh]) state.book.chapters[state.curCh].title = chTitleInp.value;
      state.dirty = true;
    });

    // Load existing file
    if (!isNew) {
      if (isEpub) {
        postExplorerAction({ action: 'ajax_epub_read', share: state.share, item_rel: state.rel }).then(res => {
          if (!res.ok) { showAjaxError(res.error || npT('EPUB open error', 'Erreur ouverture EPUB')); return; }
          state.book.metadata = res.metadata || state.book.metadata;
          state.book.chapters = (res.chapters && res.chapters.length) ? res.chapters : state.book.chapters;
          state.book.css = res.css || state.book.css;
          state.book.cover_b64 = res.cover_b64 || '';
          loadChapterToEditor(0);
          checkExistingDraft();
        });
      } else {
        postExplorerAction({ action: 'ajax_read_file', share: state.share, item_rel: state.rel }).then(res => {
          if (!res.ok) { showAjaxError(res.error || npT('Read error', 'Erreur de lecture')); return; }
          plainEl.value = res.content || '';
          updateStats();
          checkExistingDraft();
        });
      }
    } else {
      if (state.epubMode) loadChapterToEditor(0);
      checkExistingDraft();
    }

    updateStats();
    return meta;
  }

  window.__notepadProLoaded = true;
  window.openNotepadWindow = function () { return buildNotepadPro('home', '', '', false); };
  window.openNotepadWithFile = function (share, rel, name) { return buildNotepadPro(share, rel, name, window.isEpubFile(name || rel)); };
  window.openEpubEditor = function (share = 'home', rel = '', name = '') { return buildNotepadPro(share, rel, name, true); };
})();
