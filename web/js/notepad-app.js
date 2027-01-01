/* Dedicated Notepad Pro Application — Multi-tab Code, Markdown & Rich Text Editor */
(function () {
  const U = () => window.EditorUtils;
  const npT = (en, fr, es) => U().t(en, fr, es);

  const LANG_MAP = {
    txt: 'Plain Text', md: 'Markdown', markdown: 'Markdown', json: 'JSON',
    html: 'HTML', htm: 'HTML', css: 'CSS', js: 'JavaScript', ts: 'TypeScript',
    py: 'Python', php: 'PHP', sh: 'Shell/Bash', bash: 'Shell/Bash', sql: 'SQL',
    xml: 'XML', yml: 'YAML', yaml: 'YAML', ini: 'INI', conf: 'Config', cfg: 'Config',
    csv: 'CSV', log: 'Log'
  };

  function detectLang(name) {
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    return LANG_MAP[ext] || 'UTF-8';
  }

  function isMarkdownName(name) {
    return /\.(md|markdown)$/i.test(String(name || ''));
  }

  function getTemplates() {
    const today = (typeof fmtUserDate === 'function') ? fmtUserDate(new Date()) : new Date().toLocaleDateString();
    return {
      meeting: {
        name: 'meeting-notes.md',
        mode: 'md',
        content: npT(
          `# Meeting Notes — ${today}\n\n**Participants:** \n**Agenda:** \n\n## Key Points\n- \n- \n\n## Action Items\n- [ ] Task 1 (@owner)\n- [ ] Task 2 (@owner)\n\n## Next Steps\n`,
          `# Compte-rendu de réunion — ${today}\n\n**Participants :** \n**Ordre du jour :** \n\n## Points clés\n- \n- \n\n## Actions à mener\n- [ ] Tâche 1 (@responsable)\n- [ ] Tâche 2 (@responsable)\n\n## Prochaines étapes\n`,
          `# Acta de reunión — ${today}\n\n**Participantes:** \n**Orden del día:** \n\n## Puntos clave\n- \n- \n\n## Tareas pendientes\n- [ ] Tarea 1 (@responsable)\n- [ ] Tarea 2 (@responsable)\n\n## Próximos pasos\n`
        )
      },
      todo: {
        name: 'checklist.md',
        mode: 'md',
        content: npT(
          `# Checklist — ${today}\n\n## High Priority\n- [ ] \n- [ ] \n\n## In Progress\n- [ ] \n\n## Completed\n- [x] Created checklist\n`,
          `# Liste de tâches — ${today}\n\n## Prioritaire\n- [ ] \n- [ ] \n\n## En cours\n- [ ] \n\n## Terminé\n- [x] Liste créée\n`,
          `# Lista de tareas — ${today}\n\n## Alta prioridad\n- [ ] \n- [ ] \n\n## En curso\n- [ ] \n\n## Completado\n- [x] Lista creada\n`
        )
      },
      readme: {
        name: 'README.md',
        mode: 'md',
        content: `# Project Name\n\nShort description of the project.\n\n## Features\n- Feature 1\n- Feature 2\n\n## Installation\n\`\`\`bash\ngit clone https://example.com/repo.git\n\`\`\`\n\n## Usage\n\n| Command | Description |\n| --- | --- |\n| \`start\` | Launch app |\n| \`test\` | Run tests |\n`
      },
      json: {
        name: 'config.json',
        mode: 'text',
        content: '{\n  "name": "my-config",\n  "version": "1.0.0",\n  "enabled": true,\n  "items": []\n}\n'
      }
    };
  }

  let activeNotepadCtrl = null;

  function ensureNotepadWindow() {
    if (activeNotepadCtrl && activeNotepadCtrl.meta && activeNotepadCtrl.meta.el && activeNotepadCtrl.meta.el.isConnected) {
      focusOSWindow(activeNotepadCtrl.meta.id);
      return activeNotepadCtrl;
    }

    const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
    const langVal = (typeof currentLang !== 'undefined' ? currentLang : 'en');

    const meta = createOSWindow({
      title: npT('Notepad Pro', 'Bloc-notes Pro'),
      icon: '📝',
      width: 1020,
      height: 690,
      type: 'notepad',
      singletonKey: 'notepad_pro_main'
    });

    const ctrl = {
      meta,
      tabs: [],
      activeTabId: null,
      wrap: true,
      showGutter: true,
      showToc: false,
      focusMode: false,
      fontStyle: 'mono', // 'mono' | 'sans' | 'serif'
      fontSize: 14,
      speaking: false,
      matchPositions: [],
      matchIdx: -1
    };

    meta.bodyEl.innerHTML = `
      <div class="np-wrap">
        <!-- Document Tabs Bar -->
        <div class="np-tabs-bar">
          <div class="np-tabs-list"></div>
          <button type="button" class="cmd-btn np-tab-add" title="${npT('New tab (Ctrl+Alt+N)', 'Nouvel onglet')}">＋</button>
          <select class="np-tpl-sel" title="${npT('New from template', 'Nouveau depuis un modèle')}" style="width:auto;padding:2px 6px;font-size:.74rem;margin-left:auto">
            <option value="">✨ ${npT('Templates...', 'Modèles...')}</option>
            <option value="meeting">📋 ${npT('Meeting notes (.md)', 'Compte-rendu (.md)')}</option>
            <option value="todo">☑️ ${npT('Checklist (.md)', 'Liste de tâches (.md)')}</option>
            <option value="readme">📘 README (.md)</option>
            <option value="json">🧩 JSON Config</option>
          </select>
        </div>

        <!-- Primary Toolbar -->
        <div class="np-toolbar">
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn np-open" title="${npT('Open from server', 'Ouvrir depuis le serveur')}">📂 ${npT('Open', 'Ouvrir')}</button>
            <button type="button" class="cmd-btn np-open-local" title="${npT('Import local file from PC', 'Importer un fichier local')}">📥</button>
            <input type="file" class="np-local-inp" accept=".txt,.md,.markdown,.json,.html,.htm,.css,.js,.ts,.py,.php,.sh,.sql,.xml,.yml,.yaml,.ini,.conf,.cfg,.csv,.log" style="display:none">
            <input type="text" class="np-path" placeholder="note.txt" style="width:175px;padding:4px 8px;font-size:.8rem">
            <button type="button" class="cmd-btn primary np-save" title="${npT('Save (Ctrl+S)', 'Enregistrer (Ctrl+S)')}">💾 ${npT('Save', 'Enregistrer')}</button>
            <button type="button" class="cmd-btn np-saveas" title="${npT('Save as...', 'Enregistrer sous...')}">📁 ${npT('Save as', 'Sous...')}</button>
            <button type="button" class="cmd-btn np-dl" style="display:none" title="${npT('Download from server', 'Télécharger')}">⬇️</button>
            <select class="np-exp-sel" title="${npT('Export document', 'Exporter le document')}" style="width:auto;padding:3px 6px;font-size:.76rem">
              <option value="">📤 ${npT('Export', 'Exporter')}</option>
              <option value="txt">📄 .txt</option>
              <option value="md">📝 .md</option>
              <option value="html">🌐 .html</option>
              <option value="print">🖨️ ${npT('Print / PDF', 'Imprimer / PDF')}</option>
            </select>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <button type="button" class="cmd-btn np-find-toggle" title="${npT('Find & Replace (Ctrl+F)', 'Rechercher & Remplacer (Ctrl+F)')}">🔍</button>
            <button type="button" class="cmd-btn np-goto" title="${npT('Go to line (Ctrl+G)', 'Aller à la ligne (Ctrl+G)')}">#</button>
            <button type="button" class="cmd-btn np-speak" title="${npT('Read aloud (TTS)', 'Lecture à voix haute')}">🔊</button>
            <button type="button" class="cmd-btn np-ai-btn" title="${npT('IsrBox AI Assistant (Fix, Summarize, Translate, Code)', 'Assistant IsrBox AI (Corriger, Résumer, Traduire, Code)')}">✨ IA</button>
            <button type="button" class="cmd-btn np-focus-btn" title="${npT('Focus / Zen Mode', 'Mode Focus / Zen')}">🧘</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn np-mode-btn" data-m="text" title="${npT('Plain Text / Code mode', 'Mode Texte / Code')}">📝 ${npT('Code', 'Code')}</button>
            <button type="button" class="cmd-btn np-mode-btn" data-m="md" title="${npT('Markdown Split Preview', 'Aperçu Markdown côte à côte')}">🌗 MD</button>
            <button type="button" class="cmd-btn np-mode-btn" data-m="rich" title="${npT('Rich WYSIWYG mode', 'Mode Riche WYSIWYG')}">✨ ${npT('Rich', 'Riche')}</button>
          </div>
        </div>

        <!-- Secondary Tools Subbar (Text & Dev Utilities) -->
        <div class="np-subbar np-tools-bar">
          <button type="button" class="cmd-btn np-gutter-btn" title="${npT('Toggle line numbers', 'Afficher/masquer numéros de ligne')}">123</button>
          <button type="button" class="cmd-btn np-wrap-btn" title="${npT('Toggle word wrap', 'Retour à la ligne')}">↩️</button>
          <button type="button" class="cmd-btn np-font-btn" title="${npT('Cycle font (Mono / Sans / Serif)', 'Police (Mono / Sans / Serif)')}">Aa</button>
          <button type="button" class="cmd-btn np-zout" title="${npT('Smaller text', 'Réduire')}">A-</button>
          <button type="button" class="cmd-btn np-zin" title="${npT('Larger text', 'Agrandir')}">A+</button>
          <div class="cmd-sep"></div>
          <select class="np-text-ops" style="width:auto;padding:3px 6px;font-size:.76rem">
            <option value="">🔧 ${npT('Text & Line Tools...', 'Outils Texte & Lignes...')}</option>
            <option value="upper">${npT('UPPERCASE', 'MAJUSCULES')}</option>
            <option value="lower">${npT('lowercase', 'minuscules')}</option>
            <option value="title">${npT('Title Case', 'Majuscule par mot')}</option>
            <option value="sort_asc">${npT('Sort lines A → Z', 'Trier lignes A → Z')}</option>
            <option value="sort_desc">${npT('Sort lines Z → A', 'Trier lignes Z → A')}</option>
            <option value="dedup">${npT('Remove duplicate lines', 'Supprimer les doublons')}</option>
            <option value="rm_empty">${npT('Remove blank lines', 'Supprimer lignes vides')}</option>
            <option value="trim">${npT('Trim trailing spaces', 'Nettoyer espaces en fin de ligne')}</option>
            <option value="num_lines">${npT('Number lines', 'Numéroter les lignes')}</option>
            <option value="rev_lines">${npT('Reverse line order', 'Inverser ordre des lignes')}</option>
          </select>
          <select class="np-dev-ops" style="width:auto;padding:3px 6px;font-size:.76rem">
            <option value="">⚙️ ${npT('Dev & Insert...', 'Outils Dev & Insertion...')}</option>
            <option value="json_fmt">${npT('Format / Validate JSON', 'Formater / Valider JSON')}</option>
            <option value="json_min">${npT('Minify JSON', 'Minifier JSON')}</option>
            <option value="b64_enc">${npT('Base64 Encode (sel/all)', 'Encoder Base64 (sél/tout)')}</option>
            <option value="b64_dec">${npT('Base64 Decode (sel/all)', 'Décoder Base64 (sél/tout)')}</option>
            <option value="url_enc">${npT('URL Encode (sel/all)', 'Encoder URL (sél/tout)')}</option>
            <option value="url_dec">${npT('URL Decode (sel/all)', 'Décoder URL (sél/tout)')}</option>
            <option value="ins_date">${npT('Insert Date & Time', 'Insérer Date & Heure')}</option>
            <option value="ins_iso">${npT('Insert ISO Date (YYYY-MM-DD)', 'Insérer Date ISO (AAAA-MM-JJ)')}</option>
            <option value="ins_uuid">${npT('Insert UUID v4', 'Insérer UUID v4')}</option>
          </select>
          <button type="button" class="cmd-btn np-toc-btn" style="display:none;margin-left:auto" title="${npT('Toggle Markdown Outline', 'Afficher/masquer le sommaire')}">📑 ${npT('Outline', 'Sommaire')}</button>
        </div>

        <!-- Auto-save Draft Recovery Banner -->
        <div class="np-draft-bar" style="display:none;padding:6px 12px;background:rgba(245,158,11,0.18);border-bottom:1px solid #f59e0b;align-items:center;justify-content:space-between;gap:8px;font-size:.8rem;flex-shrink:0">
          <span class="np-draft-msg"></span>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary np-draft-restore">${npT('Restore', 'Restaurer')}</button>
            <button type="button" class="cmd-btn np-draft-discard">${npT('Discard', 'Ignorer')}</button>
          </div>
        </div>

        <!-- Advanced Find & Replace Bar -->
        <div class="np-findbar">
          <input type="text" class="np-find-in" placeholder="${npT('Find...', 'Rechercher...')}">
          <input type="text" class="np-repl-in" placeholder="${npT('Replace with...', 'Remplacer par...')}">
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px" title="${npT('Match case', 'Respecter la casse')}"><input type="checkbox" class="np-find-case"> Aa</label>
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px" title="${npT('Whole word', 'Mot entier')}"><input type="checkbox" class="np-find-word"> \\b</label>
          <label style="font-size:.75rem;display:flex;align-items:center;gap:3px" title="${npT('Regular expression', 'Expression régulière')}"><input type="checkbox" class="np-find-regex"> .*</label>
          <span class="np-match-cnt">0/0</span>
          <button type="button" class="cmd-btn np-find-prev" title="${npT('Previous', 'Précédent')}">↑</button>
          <button type="button" class="cmd-btn np-find-next" title="${npT('Next', 'Suivant')}">↓</button>
          <button type="button" class="cmd-btn np-repl-one">${npT('Replace', 'Remplacer')}</button>
          <button type="button" class="cmd-btn np-repl-all">${npT('All', 'Tout')}</button>
          <button type="button" class="cmd-btn np-find-close" style="margin-left:auto" title="${npT('Close (Esc)', 'Fermer')}">✖</button>
        </div>

        <!-- Rich WYSIWYG Formatting Bar -->
        <div class="np-subbar np-fmt-bar" style="display:none">
          <button type="button" class="cmd-btn" data-cmd="undo" title="${npT('Undo', 'Annuler')}">↶</button>
          <button type="button" class="cmd-btn" data-cmd="redo" title="${npT('Redo', 'Rétablir')}">↷</button>
          <div class="cmd-sep"></div>
          <select class="np-rich-font" style="width:auto;padding:2px 6px;font-size:.76rem">
            <option value="'Segoe UI', Arial, sans-serif">Segoe UI</option>
            <option value="Georgia, serif">Georgia</option>
            <option value="Arial, sans-serif">Arial</option>
            <option value="'Times New Roman', serif">Times New Roman</option>
            <option value="Verdana, sans-serif">Verdana</option>
            <option value="'Courier New', monospace">Courier New</option>
          </select>
          <button type="button" class="cmd-btn" data-cmd="bold" title="${npT('Bold', 'Gras')}"><b>B</b></button>
          <button type="button" class="cmd-btn" data-cmd="italic" title="${npT('Italic', 'Italique')}"><i>I</i></button>
          <button type="button" class="cmd-btn" data-cmd="underline" title="${npT('Underline', 'Souligné')}"><u>U</u></button>
          <button type="button" class="cmd-btn" data-cmd="strikeThrough" title="${npT('Strikethrough', 'Barré')}"><s>S</s></button>
          <label class="cmd-btn" title="${npT('Text color', 'Couleur')}" style="gap:2px;padding:2px 5px">🎨<input type="color" class="np-fore-color" value="#1a1a1a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
          <label class="cmd-btn" title="${npT('Highlight', 'Surligner')}" style="gap:2px;padding:2px 5px">🖍️<input type="color" class="np-hilite-color" value="#fef08a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-blk="H1">H1</button>
          <button type="button" class="cmd-btn" data-blk="H2">H2</button>
          <button type="button" class="cmd-btn" data-blk="H3">H3</button>
          <button type="button" class="cmd-btn" data-blk="P">P</button>
          <button type="button" class="cmd-btn" data-blk="BLOCKQUOTE" title="${npT('Quote', 'Citation')}">❝</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn" data-cmd="insertUnorderedList" title="${npT('Bulleted list', 'Puces')}">•</button>
          <button type="button" class="cmd-btn" data-cmd="insertOrderedList" title="${npT('Numbered list', 'Numérotée')}">1.</button>
          <button type="button" class="cmd-btn" data-cmd="justifyLeft">⬅</button>
          <button type="button" class="cmd-btn" data-cmd="justifyCenter">⬌</button>
          <button type="button" class="cmd-btn" data-cmd="justifyRight">➡</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn np-ins-img" title="${npT('Insert image', 'Insérer image')}">🖼️</button>
          <input type="file" class="np-ins-img-inp" accept="image/*" style="display:none">
          <button type="button" class="cmd-btn np-ins-tbl" title="${npT('Insert table', 'Insérer tableau')}">▦</button>
          <button type="button" class="cmd-btn np-ins-link" title="${npT('Insert link', 'Insérer lien')}">🔗</button>
          <button type="button" class="cmd-btn" data-cmd="insertHorizontalRule" title="${npT('Horizontal rule', 'Ligne')}">―</button>
          <button type="button" class="cmd-btn" data-cmd="removeFormat" title="${npT('Clear format', 'Effacer format')}">🧹</button>
        </div>

        <!-- Main Editor Workspace -->
        <div class="np-body-split">
          <div class="np-md-toc" style="display:none"></div>
          <div class="np-gutter">1</div>
          <textarea class="np-editor np-plain" spellcheck="false"></textarea>
          <div class="np-md-preview" style="display:none"></div>
          <div class="np-rich-area" contenteditable="true" style="display:none"></div>
        </div>

        <!-- Status Bar -->
        <div class="np-statusbar">
          <span class="np-cursor-lbl">Ln 1, Col 1</span>
          <span class="np-stats-lbl">0 ${npT('words', 'mots')}</span>
          <span class="np-autosave-lbl" style="color:var(--ok)"></span>
          <span class="np-lang-lbl">UTF-8</span>
        </div>
      </div>
    `;

    const b = meta.bodyEl;
    const tabsList = b.querySelector('.np-tabs-list');
    const pathInp = b.querySelector('.np-path');
    const dlBtn = b.querySelector('.np-dl');
    const toolsBar = b.querySelector('.np-tools-bar');
    const fmtBar = b.querySelector('.np-fmt-bar');
    const findBar = b.querySelector('.np-findbar');
    const draftBar = b.querySelector('.np-draft-bar');
    const draftMsg = b.querySelector('.np-draft-msg');
    const tocEl = b.querySelector('.np-md-toc');
    const tocBtn = b.querySelector('.np-toc-btn');
    const gutterEl = b.querySelector('.np-gutter');
    const plainEl = b.querySelector('.np-plain');
    const mdPreviewEl = b.querySelector('.np-md-preview');
    const richEl = b.querySelector('.np-rich-area');
    const cursorLbl = b.querySelector('.np-cursor-lbl');
    const statsLbl = b.querySelector('.np-stats-lbl');
    const autoSaveLbl = b.querySelector('.np-autosave-lbl');
    const langLbl = b.querySelector('.np-lang-lbl');
    const speakBtn = b.querySelector('.np-speak');
    const focusBtn = b.querySelector('.np-focus-btn');
    const findIn = b.querySelector('.np-find-in');
    const replIn = b.querySelector('.np-repl-in');
    const caseCb = b.querySelector('.np-find-case');
    const wordCb = b.querySelector('.np-find-word');
    const regexCb = b.querySelector('.np-find-regex');
    const matchCntEl = b.querySelector('.np-match-cnt');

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

    function getActiveTab() {
      return ctrl.tabs.find(t => t.id === ctrl.activeTabId) || null;
    }

    function syncActiveTabFromDOM() {
      const tab = getActiveTab();
      if (!tab) return;
      tab.text = plainEl.value;
      tab.richHtml = richEl.innerHTML;
      tab.scrollTop = plainEl.scrollTop;
      tab.selStart = plainEl.selectionStart || 0;
      tab.selEnd = plainEl.selectionEnd || 0;
    }

    let lastGutterCount = -1;
    function updateGutter() {
      const tab = getActiveTab();
      if (!tab || tab.mode === 'rich' || !ctrl.showGutter) {
        gutterEl.classList.add('hidden');
        return;
      }
      gutterEl.classList.remove('hidden');
      let count = 1;
      const val = plainEl.value;
      for (let i = 0; i < val.length; i++) if (val.charCodeAt(i) === 10) count++;
      if (count !== lastGutterCount) {
        lastGutterCount = count;
        const lines = new Array(count);
        for (let i = 0; i < count; i++) lines[i] = i + 1;
        gutterEl.textContent = lines.join('\n');
      }
      gutterEl.scrollTop = plainEl.scrollTop;
    }

    let mdPreviewTimer = null;
    function scheduleMdPreview() {
      clearTimeout(mdPreviewTimer);
      mdPreviewTimer = setTimeout(renderMdPreview, 120);
    }

    function renderMdPreview() {
      const tab = getActiveTab();
      if (!tab || tab.mode !== 'md') return;
      mdPreviewEl.innerHTML = U().markdownToHtml(plainEl.value);
      if (ctrl.showToc) {
        const heads = mdPreviewEl.querySelectorAll('h1, h2, h3, h4');
        if (!heads.length) {
          tocEl.innerHTML = `<div style="padding:8px;color:var(--win-muted);font-size:.76rem">${npT('No headings yet', 'Aucun titre')}</div>`;
        } else {
          tocEl.innerHTML = `<div style="font-weight:700;font-size:.76rem;padding:4px 6px;border-bottom:1px solid var(--win-border);margin-bottom:4px">📑 ${npT('Outline', 'Sommaire')}</div>` +
            Array.from(heads).map((h, i) => {
              const lvl = parseInt(h.tagName.slice(1), 10);
              return `<div class="np-toc-item" data-hi="${i}" style="padding:3px 6px 3px ${(lvl - 1) * 10 + 6}px;font-size:.76rem;cursor:pointer;border-radius:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(h.textContent)}</div>`;
            }).join('');
          tocEl.querySelectorAll('.np-toc-item').forEach(el => {
            el.onclick = () => {
              const target = heads[parseInt(el.dataset.hi, 10)];
              if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
          });
        }
      }
    }

    function updateCursorAndStats() {
      const tab = getActiveTab();
      if (!tab) return;
      const txt = tab.mode === 'rich' ? (richEl.innerText || '') : (plainEl.value || '');
      const trimmed = txt.trim();
      const words = trimmed ? trimmed.split(/\s+/).length : 0;
      const lines = txt ? txt.split('\n').length : 1;
      const mins = Math.max(1, Math.ceil(words / 220));
      statsLbl.textContent = `${words} ${npT('words', 'mots')} (~${mins} min) · ${txt.length} ${npT('chars', 'car.')} · ${lines} ${npT('line(s)', 'ligne(s)')}`;
      langLbl.textContent = tab.mode === 'rich' ? 'HTML / Rich' : detectLang(tab.name);

      if (tab.mode !== 'rich') {
        const pos = plainEl.selectionStart || 0;
        const end = plainEl.selectionEnd || 0;
        const before = plainEl.value.slice(0, pos);
        const ln = (before.match(/\n/g) || []).length + 1;
        const col = pos - before.lastIndexOf('\n');
        const sel = end > pos ? ` · ${npT('Sel:', 'Sél :')} ${end - pos}` : '';
        cursorLbl.textContent = `Ln ${ln}, Col ${col}${sel}`;
      } else {
        const selLen = (window.getSelection()?.toString() || '').length;
        cursorLbl.textContent = selLen ? `${npT('Sel:', 'Sél :')} ${selLen}` : 'WYSIWYG';
      }
    }

    function renderTabs() {
      tabsList.innerHTML = ctrl.tabs.map(t => `
        <div class="np-tab ${t.id === ctrl.activeTabId ? 'active' : ''}" data-tid="${escHtml(t.id)}" title="${escHtml(t.rel || t.name)}">
          <span class="np-tab-name">${t.dirty ? '<span class="np-dirty-dot">●</span> ' : ''}${escHtml(t.name)}</span>
          <button type="button" class="np-tab-x" data-tid="${escHtml(t.id)}" title="${npT('Close tab', 'Fermer')}">×</button>
        </div>
      `).join('');

      tabsList.querySelectorAll('.np-tab').forEach(el => {
        el.onclick = (e) => {
          if (e.target.closest('.np-tab-x')) return;
          switchToTab(el.dataset.tid);
        };
      });
      tabsList.querySelectorAll('.np-tab-x').forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          closeTab(btn.dataset.tid);
        };
      });

      const act = getActiveTab();
      if (act && meta.titleEl) {
        meta.titleEl.textContent = `${npT('Notepad Pro', 'Bloc-notes Pro')} — ${act.name}${act.dirty ? ' *' : ''}`;
      }
    }

    function applyModeUI(mode) {
      b.querySelectorAll('.np-mode-btn').forEach(btn => {
        btn.classList.toggle('primary', btn.dataset.m === mode);
      });
      plainEl.style.display = (mode === 'text' || mode === 'md') ? 'block' : 'none';
      mdPreviewEl.style.display = mode === 'md' ? 'block' : 'none';
      richEl.style.display = mode === 'rich' ? 'block' : 'none';
      fmtBar.style.display = (mode === 'rich' && !ctrl.focusMode) ? 'flex' : 'none';
      tocBtn.style.display = mode === 'md' ? 'inline-flex' : 'none';
      tocEl.style.display = (mode === 'md' && ctrl.showToc) ? 'block' : 'none';
      updateGutter();
      if (mode === 'md') renderMdPreview();
      updateCursorAndStats();
    }

    function setTabMode(newMode) {
      const tab = getActiveTab();
      if (!tab || tab.mode === newMode) return;
      if (tab.mode === 'rich' && newMode !== 'rich') {
        plainEl.value = newMode === 'md' ? U().htmlToMarkdown(richEl.innerHTML) : (richEl.innerText || '');
        tab.text = plainEl.value;
      } else if (tab.mode !== 'rich' && newMode === 'rich') {
        const src = plainEl.value;
        richEl.innerHTML = tab.mode === 'md'
          ? U().sanitizeHtml(U().markdownToHtml(src))
          : (src.includes('<') && /<\/[a-z]+>/i.test(src)
              ? U().sanitizeHtml(src)
              : ('<p>' + escHtml(src).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br/>') + '</p>'));
        tab.richHtml = richEl.innerHTML;
      }
      tab.mode = newMode;
      applyModeUI(newMode);
    }

    function checkDraftForTab(tab) {
      draftBar.style.display = 'none';
      try {
        const raw = localStorage.getItem(tab.draftKey);
        if (!raw) return;
        const snap = JSON.parse(raw);
        if (!snap || !snap.ts) return;
        const dt = new Date(snap.ts).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        draftMsg.textContent = `💾 ${npT('Auto-saved draft found', 'Brouillon auto-sauvegardé trouvé')} (${dt}).`;
        draftBar.style.display = 'flex';
        b.querySelector('.np-draft-restore').onclick = () => {
          tab.text = snap.text || '';
          tab.richHtml = snap.richHtml || '';
          tab.mode = snap.mode || tab.mode;
          plainEl.value = tab.text;
          richEl.innerHTML = U().sanitizeHtml(tab.richHtml);
          tab.dirty = true;
          draftBar.style.display = 'none';
          applyModeUI(tab.mode);
          renderTabs();
          showToast(npT('Draft restored!', 'Brouillon restauré !'), 'ok');
        };
        b.querySelector('.np-draft-discard').onclick = () => {
          localStorage.removeItem(tab.draftKey);
          draftBar.style.display = 'none';
        };
      } catch (e) {}
    }

    function switchToTab(tid) {
      syncActiveTabFromDOM();
      const tab = ctrl.tabs.find(t => t.id === tid);
      if (!tab) return;
      ctrl.activeTabId = tab.id;
      pathInp.value = tab.rel || tab.name;
      dlBtn.style.display = tab.isBoundToFile ? 'inline-flex' : 'none';
      plainEl.value = tab.text || '';
      richEl.innerHTML = U().sanitizeHtml(tab.richHtml || '');
      plainEl.scrollTop = tab.scrollTop || 0;
      applyModeUI(tab.mode);
      renderTabs();
      checkDraftForTab(tab);
      if (findBar.classList.contains('open')) runFindScan();
    }

    function createTab(opts = {}) {
      syncActiveTabFromDOM();
      const share = opts.share || 'home';
      const rel = opts.rel || '';
      const name = opts.name || (rel ? rel.split('/').pop() : `note-${ctrl.tabs.length + 1}.txt`);
      const existing = rel ? ctrl.tabs.find(t => t.isBoundToFile && t.share === share && t.rel === rel) : null;
      if (existing) {
        switchToTab(existing.id);
        return existing;
      }

      const initMode = opts.mode || (isMarkdownName(name) ? 'md' : 'text');
      const tab = {
        id: 'npt_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
        share,
        rel,
        name,
        mode: initMode,
        text: opts.content || '',
        richHtml: '',
        dirty: !!opts.dirty,
        isBoundToFile: !!rel,
        scrollTop: 0,
        selStart: 0,
        selEnd: 0,
        draftKey: 'np_draft_' + userKey + '_' + (rel ? (share + '::' + rel) : ('new_' + name))
      };
      ctrl.tabs.push(tab);
      switchToTab(tab.id);
      return tab;
    }

    function closeTab(tid) {
      const idx = ctrl.tabs.findIndex(t => t.id === tid);
      if (idx === -1) return;
      const tab = ctrl.tabs[idx];
      if (tab.dirty && !confirm(npT(
        `Close "${tab.name}" without saving changes?`,
        `Fermer « ${tab.name} » sans enregistrer les modifications ?`,
        `¿Cerrar «${tab.name}» sin guardar los cambios?`
      ))) {
        return;
      }
      ctrl.tabs.splice(idx, 1);
      if (!ctrl.tabs.length) {
        createTab();
      } else if (ctrl.activeTabId === tid) {
        switchToTab(ctrl.tabs[Math.max(0, idx - 1)].id);
      } else {
        renderTabs();
      }
    }

    async function openFileInTab(share, rel, name) {
      const existing = ctrl.tabs.find(t => t.isBoundToFile && t.share === share && t.rel === rel);
      if (existing) {
        switchToTab(existing.id);
        return existing;
      }
      const res = await postExplorerAction({ action: 'ajax_read_file', share, item_rel: rel });
      if (!res.ok) {
        showAjaxError(res.error || npT('Read error', 'Erreur de lecture'));
        return null;
      }
      const fname = name || rel.split('/').pop();
      // Replace single clean untitled tab if empty
      const cur = getActiveTab();
      if (cur && !cur.isBoundToFile && !cur.dirty && !cur.text && ctrl.tabs.length === 1) {
        ctrl.tabs.pop();
      }
      return createTab({
        share,
        rel,
        name: fname,
        content: res.content || '',
        mode: isMarkdownName(fname) ? 'md' : 'text',
        dirty: false
      });
    }

    async function performSaveTab(tab, targetShare, targetRel) {
      syncActiveTabFromDOM();
      const content = tab.mode === 'rich' ? tab.richHtml : tab.text;
      const res = await postExplorerAction({
        action: 'ajax_write_file',
        share: targetShare,
        item_rel: targetRel,
        content
      });
      if (!res.ok) {
        showAjaxError(res.error || npT('Save error', 'Erreur de sauvegarde'));
        return false;
      }
      tab.share = targetShare;
      tab.rel = res.rel || targetRel;
      tab.name = res.name || tab.rel.split('/').pop();
      tab.isBoundToFile = true;
      tab.dirty = false;
      localStorage.removeItem(tab.draftKey);
      tab.draftKey = 'np_draft_' + userKey + '_' + tab.share + '::' + tab.rel;
      if (getActiveTab()?.id === tab.id) {
        pathInp.value = tab.rel;
        dlBtn.style.display = 'inline-flex';
        draftBar.style.display = 'none';
        autoSaveLbl.textContent = '';
      }
      renderTabs();
      updateCursorAndStats();
      showToast(npT('File saved!', 'Fichier enregistré !'), 'ok');
      if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
      return true;
    }

    async function saveActiveTab(forceModal = false) {
      const tab = getActiveTab();
      if (!tab) return;
      const typedRel = pathInp.value.trim();
      const changedPath = tab.isBoundToFile && typedRel && typedRel !== tab.rel;
      if (forceModal || !tab.isBoundToFile || changedPath) {
        U().openServerFileModal({
          mode: 'save',
          initialShare: tab.share,
          initialRel: typedRel || tab.rel || tab.name,
          defaultExt: tab.mode === 'md' ? '.md' : (tab.mode === 'rich' ? '.html' : '.txt'),
          onConfirm: (sh, fullRel) => performSaveTab(tab, sh, fullRel)
        });
      } else {
        await performSaveTab(tab, tab.share, tab.rel);
      }
    }

    // Find & Replace engine (Regex / Whole word / Case-sensitive / Match counter)
    function buildSearchRegex(globalFlag = true) {
      const q = findIn.value;
      if (!q) return null;
      let pattern = regexCb.checked ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (wordCb.checked) pattern = `\\b(?:${pattern})\\b`;
      const flags = (globalFlag ? 'g' : '') + (caseCb.checked ? '' : 'i');
      try {
        return new RegExp(pattern, flags);
      } catch (e) {
        matchCntEl.textContent = 'RegEx!';
        return null;
      }
    }

    function runFindScan() {
      ctrl.matchPositions = [];
      ctrl.matchIdx = -1;
      const rx = buildSearchRegex(true);
      if (!rx) { matchCntEl.textContent = '0/0'; return; }
      const text = plainEl.value;
      let m;
      while ((m = rx.exec(text)) !== null) {
        ctrl.matchPositions.push({ start: m.index, end: m.index + m[0].length });
        if (m[0].length === 0) rx.lastIndex++;
        if (ctrl.matchPositions.length > 5000) break;
      }
      matchCntEl.textContent = ctrl.matchPositions.length ? `0/${ctrl.matchPositions.length}` : '0/0';
    }

    function jumpMatch(dir = 1) {
      const tab = getActiveTab();
      if (!tab || tab.mode === 'rich') return;
      if (!ctrl.matchPositions.length) runFindScan();
      if (!ctrl.matchPositions.length) return;
      if (ctrl.matchIdx === -1) {
        const curPos = plainEl.selectionStart || 0;
        ctrl.matchIdx = ctrl.matchPositions.findIndex(p => p.start >= curPos);
        if (ctrl.matchIdx === -1) ctrl.matchIdx = 0;
      } else {
        ctrl.matchIdx = (ctrl.matchIdx + dir + ctrl.matchPositions.length) % ctrl.matchPositions.length;
      }
      const hit = ctrl.matchPositions[ctrl.matchIdx];
      plainEl.focus();
      plainEl.setSelectionRange(hit.start, hit.end);
      // Scroll roughly to the line
      const lineIdx = plainEl.value.slice(0, hit.start).split('\n').length - 1;
      plainEl.scrollTop = Math.max(0, lineIdx * (ctrl.fontSize * 1.5) - plainEl.clientHeight / 3);
      matchCntEl.textContent = `${ctrl.matchIdx + 1}/${ctrl.matchPositions.length}`;
      updateCursorAndStats();
    }

    // Apply transformation on selection or whole text
    function transformPlainText(fn) {
      const tab = getActiveTab();
      if (!tab || tab.mode === 'rich') {
        showToast(npT('Switch to Code or MD mode to use this tool.', 'Passez en mode Code ou MD pour utiliser cet outil.'), 'err');
        return false;
      }
      const s = plainEl.selectionStart;
      const e = plainEl.selectionEnd;
      try {
        if (s !== e) {
          const out = fn(plainEl.value.slice(s, e), true);
          plainEl.value = plainEl.value.slice(0, s) + out + plainEl.value.slice(e);
          plainEl.setSelectionRange(s, s + out.length);
        } else {
          plainEl.value = fn(plainEl.value, false);
        }
        tab.dirty = true;
        tab.text = plainEl.value;
        updateGutter();
        if (tab.mode === 'md') renderMdPreview();
        updateCursorAndStats();
        renderTabs();
        return true;
      } catch (err) {
        showToast(err.message || 'Error', 'err');
        return false;
      }
    }

    function insertTextAtCursor(str) {
      const tab = getActiveTab();
      if (!tab) return;
      if (tab.mode === 'rich') {
        restoreSelection();
        document.execCommand('insertText', false, str);
        tab.richHtml = richEl.innerHTML;
      } else {
        const s = plainEl.selectionStart || 0;
        const e = plainEl.selectionEnd || 0;
        plainEl.value = plainEl.value.slice(0, s) + str + plainEl.value.slice(e);
        plainEl.setSelectionRange(s + str.length, s + str.length);
        tab.text = plainEl.value;
        updateGutter();
        if (tab.mode === 'md') renderMdPreview();
      }
      tab.dirty = true;
      updateCursorAndStats();
      renderTabs();
    }

    // Bind events
    b.querySelector('.np-tab-add').onclick = () => createTab();
    b.querySelector('.np-tpl-sel').onchange = (e) => {
      const k = e.target.value;
      e.target.value = '';
      if (!k) return;
      const tpl = getTemplates()[k];
      if (tpl) createTab({ name: tpl.name, mode: tpl.mode, content: tpl.content, dirty: true });
    };

    b.querySelector('.np-open').onclick = () => {
      const tab = getActiveTab();
      U().openServerFileModal({
        mode: 'open',
        initialShare: tab ? tab.share : 'home',
        filterFn: (fname) => !window.isEpubFile(fname) && (typeof isTextEditable === 'function' ? isTextEditable(fname) : true),
        onConfirm: (sh, rel, name) => openFileInTab(sh, rel, name)
      });
    };

    const localInp = b.querySelector('.np-local-inp');
    b.querySelector('.np-open-local').onclick = () => localInp.click();
    localInp.onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        createTab({ name: f.name, content: String(rd.result || ''), mode: isMarkdownName(f.name) ? 'md' : 'text', dirty: true });
      };
      rd.readAsText(f);
      localInp.value = '';
    };

    b.querySelector('.np-save').onclick = () => saveActiveTab(false);
    b.querySelector('.np-saveas').onclick = () => saveActiveTab(true);
    dlBtn.onclick = () => {
      const tab = getActiveTab();
      if (tab && tab.rel) window.location.href = `/?share=${encodeURIComponent(tab.share)}&download_file=${encodeURIComponent(tab.rel)}`;
    };

    b.querySelector('.np-exp-sel').onchange = (e) => {
      const fmt = e.target.value;
      e.target.value = '';
      const tab = getActiveTab();
      if (!fmt || !tab) return;
      syncActiveTabFromDOM();
      const base = tab.name.replace(/\.[^.]+$/, '') || 'document';
      if (fmt === 'txt') {
        const out = tab.mode === 'rich' ? (richEl.innerText || '') : tab.text;
        U().downloadBlob(out, base + '.txt', 'text/plain;charset=utf-8');
      } else if (fmt === 'md') {
        const out = tab.mode === 'rich' ? U().htmlToMarkdown(tab.richHtml) : tab.text;
        U().downloadBlob(out, base + '.md', 'text/markdown;charset=utf-8');
      } else if (fmt === 'html' || fmt === 'print') {
        const body = tab.mode === 'rich'
          ? U().sanitizeHtml(tab.richHtml)
          : (tab.mode === 'md'
              ? U().markdownToHtml(tab.text)
              : `<pre style="white-space:pre-wrap;font-family:Consolas,monospace">${escHtml(tab.text)}</pre>`);
        const cspMeta = fmt === 'print' ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';">` : '';
        const fullHtml = `<!DOCTYPE html><html><head><meta charset="UTF-8">${cspMeta}<title>${escHtml(tab.name)}</title><style>body{font-family:'Segoe UI',Georgia,serif;max-width:820px;margin:28px auto;padding:0 18px;line-height:1.65;color:#1f2937}pre{background:#f3f4f6;padding:12px;border-radius:6px;overflow:auto}code{background:#f3f4f6;padding:2px 5px;border-radius:4px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:6px 8px}blockquote{border-left:3px solid #3b82f6;margin:12px 0;padding-left:12px;color:#4b5563}</style></head><body>${body}</body></html>`;
        if (fmt === 'html') {
          U().downloadBlob(fullHtml, base + '.html', 'text/html;charset=utf-8');
        } else {
          const iframe = document.createElement('iframe');
          iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
          iframe.srcdoc = fullHtml;
          document.body.appendChild(iframe);
          iframe.onload = () => {
            try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch (_) {}
            setTimeout(() => iframe.remove(), 60000);
          };
        }
      }
    };

    b.querySelectorAll('.np-mode-btn').forEach(btn => {
      btn.onclick = () => setTabMode(btn.dataset.m);
    });

    b.querySelector('.np-gutter-btn').onclick = () => { ctrl.showGutter = !ctrl.showGutter; updateGutter(); };
    b.querySelector('.np-wrap-btn').onclick = () => {
      ctrl.wrap = !ctrl.wrap;
      plainEl.classList.toggle('nowrap', !ctrl.wrap);
    };
    b.querySelector('.np-font-btn').onclick = () => {
      const order = ['mono', 'sans', 'serif'];
      ctrl.fontStyle = order[(order.indexOf(ctrl.fontStyle) + 1) % order.length];
      plainEl.classList.remove('sans', 'serif');
      if (ctrl.fontStyle !== 'mono') plainEl.classList.add(ctrl.fontStyle);
    };
    b.querySelector('.np-zin').onclick = () => {
      ctrl.fontSize = Math.min(30, ctrl.fontSize + 2);
      plainEl.style.fontSize = gutterEl.style.fontSize = richEl.style.fontSize = ctrl.fontSize + 'px';
    };
    b.querySelector('.np-zout').onclick = () => {
      ctrl.fontSize = Math.max(10, ctrl.fontSize - 2);
      plainEl.style.fontSize = gutterEl.style.fontSize = richEl.style.fontSize = ctrl.fontSize + 'px';
    };
    tocBtn.onclick = () => {
      ctrl.showToc = !ctrl.showToc;
      tocEl.style.display = ctrl.showToc ? 'block' : 'none';
      if (ctrl.showToc) renderMdPreview();
    };
    focusBtn.onclick = () => {
      ctrl.focusMode = !ctrl.focusMode;
      toolsBar.style.display = ctrl.focusMode ? 'none' : 'flex';
      const tab = getActiveTab();
      fmtBar.style.display = (tab && tab.mode === 'rich' && !ctrl.focusMode) ? 'flex' : 'none';
      focusBtn.classList.toggle('primary', ctrl.focusMode);
    };

    b.querySelector('.np-goto').onclick = () => {
      const tab = getActiveTab();
      if (!tab || tab.mode === 'rich') return;
      const maxLn = plainEl.value.split('\n').length;
      const ans = prompt(npT(`Go to line (1 - ${maxLn}):`, `Aller à la ligne (1 - ${maxLn}) :`, `Ir a la línea (1 - ${maxLn}):`), '1');
      if (!ans) return;
      const targetLn = Math.max(1, Math.min(maxLn, parseInt(ans, 10) || 1));
      const lines = plainEl.value.split('\n');
      let pos = 0;
      for (let i = 0; i < targetLn - 1; i++) pos += lines[i].length + 1;
      plainEl.focus();
      plainEl.setSelectionRange(pos, pos);
      plainEl.scrollTop = Math.max(0, (targetLn - 1) * (ctrl.fontSize * 1.5) - plainEl.clientHeight / 3);
      updateCursorAndStats();
    };

    b.querySelector('.np-text-ops').onchange = (e) => {
      const op = e.target.value;
      e.target.value = '';
      if (!op) return;
      if (op === 'upper') transformPlainText(s => s.toUpperCase());
      else if (op === 'lower') transformPlainText(s => s.toLowerCase());
      else if (op === 'title') transformPlainText(s => s.replace(/\b\w/g, c => c.toUpperCase()));
      else if (op === 'sort_asc') transformPlainText(s => s.split('\n').sort((a, c) => a.localeCompare(c)).join('\n'));
      else if (op === 'sort_desc') transformPlainText(s => s.split('\n').sort((a, c) => c.localeCompare(a)).join('\n'));
      else if (op === 'dedup') transformPlainText(s => [...new Set(s.split('\n'))].join('\n'));
      else if (op === 'rm_empty') transformPlainText(s => s.split('\n').filter(l => l.trim() !== '').join('\n'));
      else if (op === 'trim') transformPlainText(s => s.split('\n').map(l => l.replace(/[ \t]+$/, '')).join('\n'));
      else if (op === 'num_lines') transformPlainText(s => s.split('\n').map((l, i) => `${i + 1}. ${l}`).join('\n'));
      else if (op === 'rev_lines') transformPlainText(s => s.split('\n').reverse().join('\n'));
    };

    b.querySelector('.np-dev-ops').onchange = (e) => {
      const op = e.target.value;
      e.target.value = '';
      if (!op) return;
      if (op === 'json_fmt') {
        if (transformPlainText(s => JSON.stringify(JSON.parse(s), null, 2))) {
          showToast(npT('Valid JSON formatted!', 'JSON valide formaté !'), 'ok');
        }
      } else if (op === 'json_min') {
        transformPlainText(s => JSON.stringify(JSON.parse(s)));
      } else if (op === 'b64_enc') {
        transformPlainText(s => btoa(unescape(encodeURIComponent(s))));
      } else if (op === 'b64_dec') {
        transformPlainText(s => decodeURIComponent(escape(atob(s.trim()))));
      } else if (op === 'url_enc') {
        transformPlainText(s => encodeURIComponent(s));
      } else if (op === 'url_dec') {
        transformPlainText(s => decodeURIComponent(s));
      } else if (op === 'ins_date') {
        insertTextAtCursor((typeof fmtUserDateTime === 'function') ? fmtUserDateTime(new Date()) : new Date().toLocaleString());
      } else if (op === 'ins_iso') {
        insertTextAtCursor(new Date().toISOString().slice(0, 10));
      } else if (op === 'ins_uuid') {
        const uid = (crypto && crypto.randomUUID)
          ? crypto.randomUUID()
          : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
              const r = Math.random() * 16 | 0;
              return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
            });
        insertTextAtCursor(uid);
      }
    };

    // TTS
    speakBtn.onclick = () => {
      if (!window.speechSynthesis) { showToast('TTS unavailable', 'err'); return; }
      if (ctrl.speaking) {
        window.speechSynthesis.cancel();
        ctrl.speaking = false;
        speakBtn.textContent = '🔊';
        return;
      }
      const tab = getActiveTab();
      const txt = (tab && tab.mode === 'rich' ? richEl.innerText : plainEl.value).trim();
      if (!txt) return;
      const u = new SpeechSynthesisUtterance(txt.slice(0, 15000));
      u.lang = (typeof getUILocale === 'function') ? getUILocale() : (langVal === 'fr' ? 'fr-FR' : langVal === 'es' ? 'es-ES' : 'en-US');
      u.onend = () => { ctrl.speaking = false; speakBtn.textContent = '🔊'; };
      ctrl.speaking = true;
      speakBtn.textContent = '⏹️';
      window.speechSynthesis.speak(u);
    };

    const npAiBtn = b.querySelector('.np-ai-btn');
    if (npAiBtn) {
      npAiBtn.onclick = () => {
        if (typeof window.openAiAssistModal !== 'function') return;
        const tab = getActiveTab();
        const isRich = !!(tab && tab.mode === 'rich');
        let selStart = 0, selEnd = 0, hasSel = false, srcText = '';
        if (isRich) {
          srcText = (richEl.innerText || '').trim();
        } else {
          selStart = plainEl.selectionStart || 0;
          selEnd = plainEl.selectionEnd || 0;
          hasSel = selEnd > selStart;
          srcText = hasSel ? plainEl.value.slice(selStart, selEnd) : plainEl.value;
        }
        window.openAiAssistModal({
          title: '✨ IsrBox AI — ' + (tab?.name || npT('Notepad', 'Bloc-notes')),
          sourceText: srcText,
          defaultTask: 'improve',
          applyLabel: hasSel
            ? npT('Replace selection', 'Remplacer la sélection')
            : npT('Apply to document', 'Appliquer au document'),
          onApply: (aiText) => {
            if (isRich) {
              richEl.innerText = aiText;
              richEl.dispatchEvent(new Event('input', { bubbles: true }));
            } else if (hasSel) {
              plainEl.value = plainEl.value.slice(0, selStart) + aiText + plainEl.value.slice(selEnd);
              plainEl.dispatchEvent(new Event('input', { bubbles: true }));
            } else {
              plainEl.value = aiText;
              plainEl.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }
        });
      };
    }

    // Find & Replace bindings
    b.querySelector('.np-find-toggle').onclick = () => {
      findBar.classList.toggle('open');
      if (findBar.classList.contains('open')) { findIn.focus(); findIn.select(); runFindScan(); }
    };
    b.querySelector('.np-find-close').onclick = () => findBar.classList.remove('open');
    [findIn, caseCb, wordCb, regexCb].forEach(el => el.addEventListener('input', runFindScan));
    [caseCb, wordCb, regexCb].forEach(el => el.addEventListener('change', runFindScan));
    findIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); jumpMatch(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') findBar.classList.remove('open');
    });
    b.querySelector('.np-find-next').onclick = () => jumpMatch(1);
    b.querySelector('.np-find-prev').onclick = () => jumpMatch(-1);
    b.querySelector('.np-repl-one').onclick = () => {
      const tab = getActiveTab();
      if (!tab || tab.mode === 'rich') return;
      if (ctrl.matchIdx === -1 || !ctrl.matchPositions[ctrl.matchIdx]) { jumpMatch(1); return; }
      const hit = ctrl.matchPositions[ctrl.matchIdx];
      plainEl.value = plainEl.value.slice(0, hit.start) + replIn.value + plainEl.value.slice(hit.end);
      tab.text = plainEl.value;
      tab.dirty = true;
      updateGutter();
      if (tab.mode === 'md') renderMdPreview();
      updateCursorAndStats();
      renderTabs();
      runFindScan();
      jumpMatch(0);
    };
    b.querySelector('.np-repl-all').onclick = () => {
      const tab = getActiveTab();
      if (!tab) return;
      const rx = buildSearchRegex(true);
      if (!rx) return;
      if (tab.mode === 'rich') {
        let count = 0;
        const walker = document.createTreeWalker(richEl, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let n;
        while ((n = walker.nextNode())) nodes.push(n);
        for (const tn of nodes) {
          const val = tn.nodeValue || '';
          const m = val.match(rx);
          if (m && m.length) {
            count += m.length;
            tn.nodeValue = val.replace(rx, () => replIn.value);
          }
        }
        tab.richHtml = richEl.innerHTML;
        showToast(npT(`Replaced ${count} occurrence(s).`, `${count} occurrence(s) remplacée(s).`, `${count} coincidencia(s) reemplazada(s).`), 'ok');
      } else {
        const m = plainEl.value.match(rx);
        plainEl.value = plainEl.value.replace(rx, () => replIn.value);
        tab.text = plainEl.value;
        updateGutter();
        if (tab.mode === 'md') renderMdPreview();
        runFindScan();
        showToast(npT(`Replaced ${m ? m.length : 0} occurrence(s).`, `${m ? m.length : 0} occurrence(s) remplacée(s).`, `${m ? m.length : 0} coincidencia(s) reemplazada(s).`), 'ok');
      }
      tab.dirty = true;
      updateCursorAndStats();
      renderTabs();
    };

    // Rich WYSIWYG bindings
    fmtBar.querySelectorAll('[data-cmd]').forEach(btn => btn.onclick = () => {
      restoreSelection();
      document.execCommand(btn.dataset.cmd, false, null);
      const tab = getActiveTab(); if (tab) { tab.dirty = true; tab.richHtml = richEl.innerHTML; }
      updateCursorAndStats(); renderTabs();
    });
    fmtBar.querySelectorAll('[data-blk]').forEach(btn => btn.onclick = () => {
      restoreSelection();
      document.execCommand('formatBlock', false, btn.dataset.blk);
      const tab = getActiveTab(); if (tab) { tab.dirty = true; tab.richHtml = richEl.innerHTML; }
      updateCursorAndStats(); renderTabs();
    });
    fmtBar.querySelector('.np-rich-font').onchange = (e) => {
      restoreSelection();
      document.execCommand('fontName', false, e.target.value);
    };
    fmtBar.querySelector('.np-fore-color').oninput = (e) => {
      restoreSelection();
      document.execCommand('foreColor', false, e.target.value);
    };
    fmtBar.querySelector('.np-hilite-color').oninput = (e) => {
      restoreSelection();
      if (!document.execCommand('hiliteColor', false, e.target.value)) document.execCommand('backColor', false, e.target.value);
    };
    const imgInp = fmtBar.querySelector('.np-ins-img-inp');
    fmtBar.querySelector('.np-ins-img').onclick = () => { saveSelection(); imgInp.click(); };
    imgInp.onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        restoreSelection();
        document.execCommand('insertHTML', false, `<img src="${rd.result}" style="max-width:100%;height:auto;border-radius:4px;margin:6px 0"/>`);
        const tab = getActiveTab(); if (tab) { tab.dirty = true; tab.richHtml = richEl.innerHTML; }
        renderTabs();
      };
      rd.readAsDataURL(f);
      imgInp.value = '';
    };
    fmtBar.querySelector('.np-ins-tbl').onclick = () => {
      saveSelection();
      const dim = prompt(npT('Table dimensions (rows x cols, e.g. 3x3):', 'Dimensions (lignes x colonnes, ex : 3x3) :'), '3x3');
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
    };
    fmtBar.querySelector('.np-ins-link').onclick = () => {
      saveSelection();
      const rawUrl = prompt(npT('Link URL (https://...):', 'URL du lien (https://...) :'), 'https://');
      const url = (rawUrl || '').trim();
      if (!url || url === 'https://') return;
      if (!/^(?:https?:\/\/|mailto:)/i.test(url)) {
        showToast(npT('Only http://, https:// or mailto: links are allowed.', 'Seuls les liens http://, https:// ou mailto: sont autorisés.'), 'err');
        return;
      }
      restoreSelection();
      const sel = window.getSelection();
      if (sel && sel.toString().trim()) document.execCommand('createLink', false, url);
      else {
        const lbl = prompt(npT('Link text:', 'Texte du lien :'), url) || url;
        document.execCommand('insertHTML', false, `<a href="${escHtml(url)}" target="_blank" rel="noopener">${escHtml(lbl)}</a>`);
      }
    };

    // Editor input / scroll / Tab indent / shortcuts
    plainEl.addEventListener('scroll', () => { gutterEl.scrollTop = plainEl.scrollTop; });
    plainEl.addEventListener('input', () => {
      const tab = getActiveTab();
      const wasDirty = tab ? tab.dirty : true;
      if (tab) { tab.text = plainEl.value; tab.dirty = true; }
      updateGutter();
      if (tab && tab.mode === 'md') scheduleMdPreview();
      updateCursorAndStats();
      if (!wasDirty) renderTabs();
    });
    plainEl.addEventListener('keyup', updateCursorAndStats);
    plainEl.addEventListener('click', updateCursorAndStats);
    plainEl.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const s = plainEl.selectionStart;
        const end = plainEl.selectionEnd;
        const val = plainEl.value;
        if (!e.shiftKey) {
          plainEl.value = val.slice(0, s) + '  ' + val.slice(end);
          plainEl.setSelectionRange(s + 2, s + 2);
        } else {
          const lineStart = val.lastIndexOf('\n', s - 1) + 1;
          if (val.slice(lineStart, lineStart + 2) === '  ') {
            plainEl.value = val.slice(0, lineStart) + val.slice(lineStart + 2);
            plainEl.setSelectionRange(Math.max(lineStart, s - 2), Math.max(lineStart, end - 2));
          }
        }
        const tab = getActiveTab();
        if (tab) { tab.text = plainEl.value; tab.dirty = true; }
        updateCursorAndStats();
      }
    });
    richEl.addEventListener('input', () => {
      const tab = getActiveTab();
      const wasDirty = tab ? tab.dirty : true;
      if (tab) { tab.richHtml = richEl.innerHTML; tab.dirty = true; }
      updateCursorAndStats();
      if (!wasDirty) renderTabs();
    });

    b.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveActiveTab(false); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h')) {
        e.preventDefault(); findBar.classList.add('open'); findIn.focus(); findIn.select(); runFindScan();
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') { e.preventDefault(); b.querySelector('.np-goto').click(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        const exp = b.querySelector('.np-exp-sel');
        exp.value = 'print'; exp.dispatchEvent(new Event('change'));
      }
    });

    // Auto-save drafts every 15s
    const autoSaveTimer = setInterval(() => {
      syncActiveTabFromDOM();
      let savedAny = false;
      ctrl.tabs.forEach(tab => {
        if (!tab.dirty) return;
        try {
          localStorage.setItem(tab.draftKey, JSON.stringify({ ts: Date.now(), mode: tab.mode, text: tab.text, richHtml: tab.richHtml }));
          savedAny = true;
        } catch (e) {}
      });
      if (savedAny) {
        const hm = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        autoSaveLbl.textContent = `${npT('Auto-draft:', 'Brouillon auto :')} ${hm}`;
      }
    }, 15000);

    meta.cleanups.push(() => {
      clearTimeout(mdPreviewTimer);
      clearInterval(autoSaveTimer);
      if (ctrl.speaking && window.speechSynthesis) window.speechSynthesis.cancel();
      if (activeNotepadCtrl === ctrl) activeNotepadCtrl = null;
    });

    ctrl.createTab = createTab;
    ctrl.openFileInTab = openFileInTab;
    activeNotepadCtrl = ctrl;
    return ctrl;
  }

  window.__notepadProLoaded = true;
  window.openNotepadWindow = function () {
    const ctrl = ensureNotepadWindow();
    if (!ctrl.tabs.length) ctrl.createTab();
    return ctrl.meta;
  };
  window.openNotepadWithFile = function (share, rel, name) {
    if (window.isEpubFile(name || rel) && typeof window.openEpubEditor === 'function') {
      return window.openEpubEditor(share, rel, name);
    }
    const ctrl = ensureNotepadWindow();
    ctrl.meta.sessionFile = { share: share || 'home', rel: rel || '', name: name || '' };
    if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();
    ctrl.openFileInTab(share || 'home', rel, name);
    return ctrl.meta;
  };
})();
