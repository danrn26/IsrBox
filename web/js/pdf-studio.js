/* IsrPDF Studio — Modern Interactive PDF Editor for IsrBox (FR / EN / ES) */
(function () {
  function pdfT(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    if (l === 'fr') return fr;
    if (l === 'es') return es || en;
    return en;
  }

  function formatBytes(n) {
    const v = Math.max(0, Number(n) || 0);
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function renderStampDataUrl(text, color = '#dc2626', includeDate = false) {
    const w = 420, h = 150;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.08);
    const bw = 356, bh = includeDate ? 104 : 84;
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
    ctx.lineWidth = 2;
    ctx.strokeRect(-bw / 2 + 7, -bh / 2 + 7, bw - 14, bh - 14);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cleanTxt = String(text || 'APPROVED').trim().slice(0, 24);
    const fsize = cleanTxt.length > 14 ? 28 : 38;
    ctx.font = `900 ${fsize}px system-ui, -apple-system, sans-serif`;
    ctx.fillText(cleanTxt, 0, includeDate ? -12 : 1);
    if (includeDate) {
      const dateStr = new Date().toISOString().slice(0, 10);
      ctx.font = '700 18px system-ui, -apple-system, sans-serif';
      ctx.fillText(dateStr, 0, 26);
    }
    ctx.restore();
    return c.toDataURL('image/png');
  }

  function renderTypedSignatureDataUrl(name, styleKey = 'script', color = '#0f172a') {
    const c = document.createElement('canvas');
    c.width = 480; c.height = 150;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    const fonts = {
      script: 'italic 58px "Brush Script MT", "Segoe Script", "Apple Chancery", Georgia, cursive',
      elegant: 'italic 50px "Palatino Linotype", "Book Antiqua", Georgia, serif',
      hand: '600 italic 44px "Comic Sans MS", "Segoe Print", cursive, sans-serif'
    };
    ctx.fillStyle = color || '#0f172a';
    ctx.font = fonts[styleKey] || fonts.script;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const txt = String(name || '').trim().slice(0, 36);
    if (!txt) return '';
    ctx.fillText(txt, 240, 72, 440);
    // Subtle signature flourish underline
    ctx.strokeStyle = color || '#0f172a';
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(95, 114);
    ctx.quadraticCurveTo(240, 104, 385, 112);
    ctx.stroke();
    return c.toDataURL('image/png');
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

  async function pdfApiCall(action, fields = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    Object.keys(fields).forEach(k => {
      if (fields[k] !== undefined && fields[k] !== null) {
        fd.append(k, fields[k]);
      }
    });
    const resp = await fetch('/api/pdf.php', { method: 'POST', body: fd });
    return await resp.json();
  }

  const STAMP_PRESETS = [
    { key: 'approved', en: 'APPROVED', fr: 'APPROUVÉ', es: 'APROBADO', color: '#16a34a' },
    { key: 'confidential', en: 'CONFIDENTIAL', fr: 'CONFIDENTIEL', es: 'CONFIDENCIAL', color: '#dc2626' },
    { key: 'draft', en: 'DRAFT', fr: 'BROUILLON', es: 'BORRADOR', color: '#d97706' },
    { key: 'urgent', en: 'URGENT', fr: 'URGENT', es: 'URGENTE', color: '#e11d48' },
    { key: 'paid', en: 'PAID', fr: 'PAYÉ', es: 'PAGADO', color: '#0284c7' },
    { key: 'copy', en: 'COPY', fr: 'COPIE', es: 'COPIA', color: '#475569' },
  ];

  const SHAPE_META = {
    pen: { ico: '✏️', en: 'Pen', fr: 'Stylo', es: 'Lápiz' },
    line: { ico: '📏', en: 'Line', fr: 'Ligne', es: 'Línea' },
    arrow: { ico: '➡️', en: 'Arrow', fr: 'Flèche', es: 'Flecha' },
    rect: { ico: '▭', en: 'Rectangle', fr: 'Rectangle', es: 'Rectángulo' },
    ellipse: { ico: '◯', en: 'Ellipse', fr: 'Ellipse', es: 'Elipse' },
  };

  function openPdfEditorWindow(initialShare = '', initialRel = '', initialName = '') {
    const meta = createOSWindow({
      title: pdfT('PDF Studio', 'Éditeur PDF', 'Editor PDF'),
      icon: '📕',
      width: 1240,
      height: 770,
      type: 'pdf',
      singletonKey: 'app_pdf_studio'
    });
    if (initialShare && initialRel) {
      meta.sessionFile = { share: initialShare, rel: initialRel, name: initialName || '' };
      if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();
    }

    if (meta.pdfApi && meta.bodyEl.hasChildNodes()) {
      if (initialShare && initialRel) {
        meta.pdfApi.loadFromServer(initialShare, initialRel, initialName);
      }
      return meta;
    }

    const b = meta.bodyEl;
    b.innerHTML = `
      <div class="pdf-app">
        <!-- Row 1: Clean Document & Actions Bar -->
        <div class="pdf-topbar">
          <div class="pdf-topgroup">
            <button type="button" class="cmd-btn pdf-toggle-pages" title="${escHtml(pdfT('Toggle Pages Panel', 'Afficher / masquer les miniatures', 'Mostrar/ocultar páginas'))}">📑</button>
            <button type="button" class="cmd-btn pdf-act-new" title="${escHtml(pdfT('New Blank PDF', 'Nouveau PDF vierge', 'Nuevo PDF'))}">📄 ${escHtml(pdfT('New', 'Nouveau', 'Nuevo'))}</button>
            <button type="button" class="cmd-btn pdf-act-open" title="${escHtml(pdfT('Open PDF from IsrBox', 'Ouvrir depuis IsrBox', 'Abrir'))}">📁 ${escHtml(pdfT('Open', 'Ouvrir', 'Abrir'))}</button>
            <button type="button" class="cmd-btn pdf-act-import" title="${escHtml(pdfT('Import PDF from PC', 'Importer du PC', 'Importar'))}">💻</button>
            <div class="pdf-file-pill" title="${escHtml(pdfT('Current PDF document', 'Document PDF ouvert', 'Documento PDF'))}">
              <span class="pdf-dirty-dot" title="${escHtml(pdfT('Unsaved changes', 'Modifications non enregistrées', 'Cambios sin guardar'))}"></span>
              <span class="pdf-file-name">${escHtml(pdfT('No document', 'Aucun PDF', 'Sin PDF'))}</span>
            </div>
            <button type="button" class="cmd-btn primary pdf-act-save" disabled title="${escHtml(pdfT('Save (Ctrl+S)', 'Enregistrer (Ctrl+S)', 'Guardar (Ctrl+S)'))}">💾 ${escHtml(pdfT('Save', 'Enregistrer', 'Guardar'))}</button>
            <button type="button" class="cmd-btn pdf-act-saveas" disabled title="${escHtml(pdfT('Save As to IsrBox', 'Enregistrer sous…', 'Guardar como…'))}">📁</button>
            <button type="button" class="cmd-btn pdf-act-dl" disabled title="${escHtml(pdfT('Download edited PDF', 'Télécharger le PDF', 'Descargar PDF'))}">⬇️</button>
            <button type="button" class="cmd-btn pdf-act-print" disabled title="${escHtml(pdfT('Print PDF', 'Imprimer le PDF', 'Imprimir PDF'))}">🖨️</button>
          </div>
          <div class="pdf-topgroup">
            <button type="button" class="cmd-btn pdf-act-undo" disabled title="${escHtml(pdfT('Undo (Ctrl+Z)', 'Annuler (Ctrl+Z)', 'Deshacer'))}">↩️</button>
            <button type="button" class="cmd-btn pdf-act-redo" disabled title="${escHtml(pdfT('Redo (Ctrl+Y)', 'Rétablir (Ctrl+Y)', 'Rehacer'))}">↪️</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn pdf-act-search" disabled title="${escHtml(pdfT('Search text in PDF (Ctrl+F)', 'Rechercher dans le PDF (Ctrl+F)', 'Buscar en el PDF (Ctrl+F)'))}">🔍 ${escHtml(pdfT('Find', 'Chercher', 'Buscar'))}</button>
            <button type="button" class="cmd-btn pdf-act-dup-ann" disabled title="${escHtml(pdfT('Duplicate selected annotation (Ctrl+D)', 'Dupliquer l\'annotation (Ctrl+D)', 'Duplicar anotación'))}">⧉</button>
            <button type="button" class="cmd-btn danger-txt pdf-act-del-ann" disabled title="${escHtml(pdfT('Delete selected annotation (Del)', 'Supprimer l\'annotation (Suppr)', 'Eliminar anotación'))}">🗑️</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn pdf-toggle-insp" title="${escHtml(pdfT('Toggle Inspector Panel', 'Afficher / masquer le panneau droit', 'Mostrar/ocultar inspector'))}">🛠️</button>
          </div>
        </div>

        <!-- Row 2: Organized Annotation Ribbon -->
        <div class="pdf-optbar">
          <div class="pdf-tool-pill">
            <button type="button" class="pdf-tool-btn active" data-tool="select" title="${escHtml(pdfT('Select / Move / Resize (Esc)', 'Sélectionner / Déplacer (Échap)', 'Seleccionar (Esc)'))}">👆 ${escHtml(pdfT('Select', 'Sélect.', 'Selec.'))}</button>
          </div>

          <div class="pdf-tool-pill" title="${escHtml(pdfT('Text & Form Filling', 'Texte & Remplissage de formulaires', 'Texto y Formularios'))}">
            <button type="button" class="pdf-tool-btn" data-tool="text" title="${escHtml(pdfT('Add Text Box', 'Ajouter du texte', 'Añadir texto'))}">🔤 ${escHtml(pdfT('Text', 'Texte', 'Texto'))}</button>
            <button type="button" class="pdf-tool-btn" data-tool="check" title="${escHtml(pdfT('Place Checkmark (✓)', 'Case cochée (✓)', 'Marca (✓)'))}">✓</button>
            <button type="button" class="pdf-tool-btn" data-tool="cross" title="${escHtml(pdfT('Place Cross (✗)', 'Croix (✗)', 'Cruz (✗)'))}">✗</button>
            <button type="button" class="pdf-tool-btn pdf-quick-date" title="${escHtml(pdfT('Insert today\'s date', 'Insérer la date du jour', 'Insertar fecha de hoy'))}">📅</button>
            <button type="button" class="pdf-tool-btn" data-tool="note" title="${escHtml(pdfT('Add Sticky Note', 'Ajouter un Post-it', 'Añadir nota'))}">💬</button>
          </div>

          <div class="pdf-tool-pill" title="${escHtml(pdfT('Highlight & Redact', 'Surligner & Masquer', 'Resaltar y Censurar'))}">
            <button type="button" class="pdf-tool-btn" data-tool="highlight" title="${escHtml(pdfT('Highlight', 'Surligner', 'Resaltar'))}">🖍️ ${escHtml(pdfT('Highlight', 'Surligner', 'Resaltar'))}</button>
            <button type="button" class="pdf-tool-btn" data-tool="whiteout" title="${escHtml(pdfT('Whiteout (Cover with white)', 'Masque blanc', 'Corrector blanco'))}">⬜</button>
            <button type="button" class="pdf-tool-btn" data-tool="redact" title="${escHtml(pdfT('Redact (Permanently destroy text)', 'Biffer définitivement', 'Censurar'))}">⬛ ${escHtml(pdfT('Redact', 'Biffer', 'Censurar'))}</button>
          </div>

          <!-- Grouped Draw & Shapes Dropdown -->
          <div class="pdf-menu-wrap">
            <button type="button" class="pdf-tool-btn pdf-shape-trigger pdf-menu-trigger" data-menu="shapes" title="${escHtml(pdfT('Draw & Shapes', 'Dessin & Formes', 'Dibujo y Formas'))}">✏️ ${escHtml(pdfT('Draw', 'Dessin', 'Dibujo'))} ▾</button>
            <div class="pdf-dropdown" data-drop="shapes">
              <div class="pdf-drop-sec">${escHtml(pdfT('Drawing & Shapes', 'Dessin & Formes', 'Dibujo y Formas'))}</div>
              <button type="button" class="pdf-drop-item pdf-shape-opt" data-tool="pen"><span>✏️</span><span>${escHtml(pdfT('Freehand Pen', 'Stylo libre', 'Lápiz libre'))}</span></button>
              <button type="button" class="pdf-drop-item pdf-shape-opt" data-tool="line"><span>📏</span><span>${escHtml(pdfT('Straight Line', 'Ligne droite', 'Línea recta'))}</span></button>
              <button type="button" class="pdf-drop-item pdf-shape-opt" data-tool="arrow"><span>➡️</span><span>${escHtml(pdfT('Arrow', 'Flèche', 'Flecha'))}</span></button>
              <button type="button" class="pdf-drop-item pdf-shape-opt" data-tool="rect"><span>▭</span><span>${escHtml(pdfT('Rectangle', 'Rectangle', 'Rectángulo'))}</span></button>
              <button type="button" class="pdf-drop-item pdf-shape-opt" data-tool="ellipse"><span>◯</span><span>${escHtml(pdfT('Circle / Ellipse', 'Cercle / Ellipse', 'Círculo / Elipse'))}</span></button>
            </div>
          </div>

          <!-- Grouped Sign & Media Dropdown -->
          <div class="pdf-menu-wrap">
            <button type="button" class="pdf-tool-btn pdf-menu-trigger" data-menu="insert">✍️ ${escHtml(pdfT('Sign / Media', 'Signer / Image', 'Firmar / Media'))} ▾</button>
            <div class="pdf-dropdown" data-drop="insert">
              <button type="button" class="pdf-drop-item pdf-quick-sig"><span>✍️</span><span>${escHtml(pdfT('Sign PDF (Draw or Type)', 'Signer (Dessiner ou Taper)', 'Firmar (Dibujar o Escribir)'))}</span></button>
              <button type="button" class="pdf-drop-item pdf-quick-stamps"><span>🔖</span><span>${escHtml(pdfT('Stamps Gallery', 'Galerie de tampons', 'Galería de sellos'))}</span></button>
              <div class="pdf-drop-sep"></div>
              <button type="button" class="pdf-drop-item pdf-quick-img"><span>🖼️</span><span>${escHtml(pdfT('Image from PC', 'Image depuis le PC', 'Imagen desde PC'))}</span></button>
              <button type="button" class="pdf-drop-item pdf-quick-img-srv"><span>☁️</span><span>${escHtml(pdfT('Image from IsrBox', 'Image depuis IsrBox', 'Imagen desde IsrBox'))}</span></button>
            </div>
          </div>

          <!-- Contextual Style Controls (live-updates selected annotation too!) -->
          <div class="pdf-opt-controls">
            <div class="pdf-swatches">
              <button type="button" class="pdf-swatch" data-col="#111827" style="background:#111827" title="Noir"></button>
              <button type="button" class="pdf-swatch" data-col="#dc2626" style="background:#dc2626" title="Rouge"></button>
              <button type="button" class="pdf-swatch" data-col="#2563eb" style="background:#2563eb" title="Bleu"></button>
              <button type="button" class="pdf-swatch" data-col="#16a34a" style="background:#16a34a" title="Vert"></button>
              <button type="button" class="pdf-swatch" data-col="#fde047" style="background:#fde047" title="Jaune"></button>
            </div>
            <input type="color" class="pdf-opt-color" value="#2563eb" title="${escHtml(pdfT('Custom color', 'Couleur personnalisée', 'Color'))}">
            <label>${escHtml(pdfT('Size', 'Taille', 'Tam.'))} <input type="number" class="pdf-opt-size" min="1" max="96" value="14" style="width:48px"></label>
            <label class="pdf-opt-fill-wrap"><input type="checkbox" class="pdf-opt-fill"> ${escHtml(pdfT('Fill', 'Remplir', 'Rellenar'))}</label>
          </div>
        </div>

        <!-- Collapsible In-PDF Full-Text Search Bar -->
        <div class="pdf-searchbar">
          <input type="text" class="pdf-search-in" placeholder="${escHtml(pdfT('Search text inside PDF…', 'Rechercher un mot dans le PDF…', 'Buscar texto en el PDF…'))}">
          <button type="button" class="cmd-btn primary pdf-search-go">${escHtml(pdfT('Search', 'Chercher', 'Buscar'))}</button>
          <button type="button" class="cmd-btn pdf-search-prev" disabled>◀</button>
          <button type="button" class="cmd-btn pdf-search-next" disabled>▶</button>
          <span class="pdf-search-stat"></span>
          <button type="button" class="cmd-btn pdf-search-clear" style="margin-left:auto">✖</button>
        </div>

        <div class="pdf-workspace">
          <!-- Left Collapsible Pages Rail -->
          <aside class="pdf-pages-rail">
            <div class="pdf-pages-head">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:.74rem;font-weight:700">
                <span>📑 ${escHtml(pdfT('Pages', 'Pages', 'Páginas'))}</span>
                <span class="pdf-pg-count" style="color:var(--win-accent)">0</span>
              </div>
              <div class="pdf-pages-actions">
                <button type="button" class="cmd-btn pdf-pg-add" title="${escHtml(pdfT('Insert blank page', 'Insérer page vierge', 'Añadir página'))}">➕</button>
                <button type="button" class="cmd-btn pdf-pg-rotl" title="${escHtml(pdfT('Rotate -90°', 'Pivoter -90°', 'Rotar -90°'))}">↺</button>
                <button type="button" class="cmd-btn pdf-pg-rotr" title="${escHtml(pdfT('Rotate +90°', 'Pivoter +90°', 'Rotar +90°'))}">↻</button>
                <div class="pdf-menu-wrap" style="width:100%">
                  <button type="button" class="cmd-btn pdf-menu-trigger" data-menu="pgmore" style="width:100%;justify-content:center" title="${escHtml(pdfT('More page actions', 'Plus d\'actions sur les pages', 'Más acciones'))}">⋯</button>
                  <div class="pdf-dropdown" data-drop="pgmore">
                    <button type="button" class="pdf-drop-item pdf-pg-dup"><span>📋</span><span>${escHtml(pdfT('Duplicate page', 'Dupliquer la page', 'Duplicar página'))}</span></button>
                    <button type="button" class="pdf-drop-item pdf-pg-extract"><span>📄</span><span>${escHtml(pdfT('Extract this page as PDF', 'Extraire cette page en PDF', 'Extraer esta página'))}</span></button>
                    <div class="pdf-drop-sep"></div>
                    <button type="button" class="pdf-drop-item pdf-pg-up"><span>⬆️</span><span>${escHtml(pdfT('Move page up', 'Monter la page', 'Subir página'))}</span></button>
                    <button type="button" class="pdf-drop-item pdf-pg-down"><span>⬇️</span><span>${escHtml(pdfT('Move page down', 'Descendre la page', 'Bajar página'))}</span></button>
                    <button type="button" class="pdf-drop-item pdf-pg-rotall"><span>🔄</span><span>${escHtml(pdfT('Rotate ALL pages +90°', 'Pivoter TOUTES les pages +90°', 'Rotar TODAS +90°'))}</span></button>
                    <button type="button" class="pdf-drop-item pdf-pg-reverse"><span>⇅</span><span>${escHtml(pdfT('Reverse page order', 'Inverser l\'ordre des pages', 'Invertir orden'))}</span></button>
                    <div class="pdf-drop-sep"></div>
                    <button type="button" class="pdf-drop-item pdf-pg-del" style="color:var(--danger)"><span>🗑️</span><span>${escHtml(pdfT('Delete current page', 'Supprimer la page', 'Eliminar página'))}</span></button>
                  </div>
                </div>
              </div>
            </div>
            <div class="pdf-pages-list"></div>
          </aside>

          <!-- Center Document Stage -->
          <div class="pdf-viewport">
            <div class="pdf-welcome">
              <div style="font-size:2.7rem">📕</div>
              <h3 style="margin:0;font-size:1.12rem">${escHtml(pdfT('IsrBox PDF Studio', 'Éditeur PDF IsrBox', 'Editor PDF IsrBox'))}</h3>
              <p style="margin:0;color:var(--win-muted);font-size:.82rem;line-height:1.45">
                ${escHtml(pdfT(
                  'Annotate, fill forms, sign, redact, search text, reorder pages, merge, split, compress, add headers/watermarks and encrypt PDFs directly on IsrBox.',
                  'Annotez, remplissez des formulaires, signez, biffez, recherchez, réorganisez par glisser-déposer, fusionnez, divisez, compressez et chiffrez vos PDF sur IsrBox.',
                  'Anota, rellena formularios, firma, censura, busca texto, reordena, combina, divide, comprime y cifra tus PDF en IsrBox.'
                ))}
              </p>
              <div class="pdf-welcome-grid">
                <button type="button" class="cmd-btn primary pdf-wel-open">📁 ${escHtml(pdfT('Open PDF from IsrBox', 'Ouvrir un PDF', 'Abrir PDF'))}</button>
                <button type="button" class="cmd-btn pdf-wel-new">📄 ${escHtml(pdfT('Create Blank PDF', 'Nouveau PDF', 'Nuevo PDF'))}</button>
                <button type="button" class="cmd-btn pdf-wel-import">💻 ${escHtml(pdfT('Import from PC', 'Importer du PC', 'Importar del PC'))}</button>
                <button type="button" class="cmd-btn pdf-wel-tools">📑 ${escHtml(pdfT('Merge / Images → PDF', 'Fusionner / Images → PDF', 'Combinar / Imágenes → PDF'))}</button>
              </div>
              <div style="font-size:.74rem;color:var(--win-muted)">${escHtml(pdfT('Tip: Drag & drop any .pdf file here, or use Ctrl+Scroll to zoom.', 'Astuce : glissez-déposez un .pdf ici, et utilisez Ctrl+Molette pour zoomer.', 'Consejo: arrastra un .pdf aquí y usa Ctrl+Rueda para hacer zoom.'))}</div>
            </div>
            <div class="pdf-stage" style="display:none">
              <canvas class="pdf-canvas-page"></canvas>
              <canvas class="pdf-canvas-overlay"></canvas>
            </div>
          </div>

          <!-- Right Collapsible 4-Tab Inspector -->
          <aside class="pdf-inspector">
            <div class="pdf-insp-tabs">
              <button type="button" class="pdf-insp-tab active" data-pane="stamps"><span class="pdf-it-ico">✍️</span><span class="pdf-it-lbl">${escHtml(pdfT('Annotate', 'Annoter', 'Anotar'))}</span></button>
              <button type="button" class="pdf-insp-tab" data-pane="tools"><span class="pdf-it-ico">📑</span><span class="pdf-it-lbl">${escHtml(pdfT('Tools', 'Outils', 'Herram.'))}</span></button>
              <button type="button" class="pdf-insp-tab" data-pane="optimize"><span class="pdf-it-ico">🛡️</span><span class="pdf-it-lbl">${escHtml(pdfT('Optimize', 'Optimiser', 'Optimiz.'))}</span></button>
              <button type="button" class="pdf-insp-tab" data-pane="text"><span class="pdf-it-ico">📝</span><span class="pdf-it-lbl">${escHtml(pdfT('Text/Info', 'Texte', 'Texto'))}</span></button>
            </div>
            <div class="pdf-insp-body">
              <!-- TAB 1: Signature, Stamps, Annotations -->
              <div class="pdf-pane active" data-pane="stamps">
                <div class="pdf-card">
                  <div class="pdf-card-title"><span>✍️ ${escHtml(pdfT('Signature', 'Signature', 'Firma'))}</span></div>
                  <div class="pdf-sig-preview-wrap" style="display:none;background:#fff;border:1px solid var(--win-border);border-radius:7px;padding:6px;text-align:center">
                    <img class="pdf-sig-preview" style="max-width:100%;max-height:54px;object-fit:contain" alt="">
                  </div>
                  <div style="display:flex;gap:5px">
                    <button type="button" class="cmd-btn primary pdf-btn-draw-sig" style="flex:1;justify-content:center">✍️ ${escHtml(pdfT('Draw / Type', 'Créer', 'Crear'))}</button>
                    <button type="button" class="cmd-btn pdf-btn-place-sig" style="display:none">➕ ${escHtml(pdfT('Place', 'Placer', 'Colocar'))}</button>
                  </div>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title"><span>🔖 ${escHtml(pdfT('Quick Stamps', 'Tampons rapides', 'Sellos rápidos'))}</span></div>
                  <div class="pdf-stamp-grid"></div>
                  <div style="display:flex;gap:5px;margin-top:2px">
                    <input type="text" class="pdf-custom-stamp-txt" placeholder="${escHtml(pdfT('Custom stamp…', 'Tampon personnalisé…', 'Sello…'))}" style="flex:1;padding:5px 7px;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.75rem">
                    <button type="button" class="cmd-btn pdf-btn-custom-stamp">➕</button>
                  </div>
                  <label class="pdf-check-row">
                    <input type="checkbox" class="pdf-stamp-date" checked> ${escHtml(pdfT('Include today\'s date', 'Inclure la date du jour', 'Incluir fecha'))}
                  </label>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title">
                    <span>📌 ${escHtml(pdfT('Page Annotations', 'Annotations de la page', 'Anotaciones'))}</span>
                    <button type="button" class="cmd-btn danger-txt pdf-btn-clear-anns" style="padding:2px 6px;font-size:.69rem">${escHtml(pdfT('Clear', 'Vider', 'Limpiar'))}</button>
                  </div>
                  <div class="pdf-ann-list"></div>
                </div>
              </div>

              <!-- TAB 2: PDF Tools (Merge, Split, Images <-> PDF) -->
              <div class="pdf-pane" data-pane="tools">
                <div class="pdf-card">
                  <div class="pdf-card-title"><span>🔗 ${escHtml(pdfT('Merge PDFs', 'Fusionner des PDF', 'Combinar PDF'))}</span></div>
                  <div class="pdf-file-list pdf-merge-list"></div>
                  <div style="display:flex;gap:5px">
                    <button type="button" class="cmd-btn pdf-merge-add" style="flex:1;justify-content:center">➕ ${escHtml(pdfT('Add PDF…', 'Ajouter PDF…', 'Añadir…'))}</button>
                    <button type="button" class="cmd-btn pdf-merge-addcur" title="${escHtml(pdfT('Add current open PDF', 'Ajouter le PDF ouvert', 'Añadir actual'))}">📄+</button>
                  </div>
                  <button type="button" class="cmd-btn primary pdf-merge-run" style="width:100%;justify-content:center">🔗 ${escHtml(pdfT('Merge & Save PDF', 'Fusionner & Enregistrer', 'Combinar y Guardar'))}</button>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title">
                    <span>✂️ ${escHtml(pdfT('Split / Extract Pages', 'Diviser / Extraire', 'Dividir / Extraer'))}</span>
                    <button type="button" class="cmd-btn pdf-split-cur-btn" style="padding:2px 6px;font-size:.68rem">${escHtml(pdfT('Current pg', 'Page act.', 'Pág. act.'))}</button>
                  </div>
                  <label class="pdf-field">${escHtml(pdfT('Page ranges (e.g. 1-3, 5 or all)', 'Plages (ex: 1-3, 5 ou all)', 'Rangos (ej: 1-3, 5 o all)'))}
                    <input type="text" class="pdf-split-ranges" value="all" placeholder="1-3, 4-6">
                  </label>
                  <label class="pdf-field">${escHtml(pdfT('Base filename', 'Nom de base', 'Nombre base'))}
                    <input type="text" class="pdf-split-base" value="split">
                  </label>
                  <button type="button" class="cmd-btn primary pdf-split-run" style="width:100%;justify-content:center">✂️ ${escHtml(pdfT('Split into Documents/', 'Diviser dans Documents/', 'Dividir en Documents/'))}</button>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title"><span>🖼️ ${escHtml(pdfT('Images → PDF', 'Images → PDF', 'Imágenes → PDF'))}</span></div>
                  <div class="pdf-file-list pdf-i2p-list"></div>
                  <div style="display:flex;gap:5px;align-items:center">
                    <button type="button" class="cmd-btn pdf-i2p-add" style="flex:1;justify-content:center">➕ ${escHtml(pdfT('Add Image…', 'Ajouter image…', 'Añadir…'))}</button>
                    <select class="pdf-i2p-mode" style="width:auto;padding:4px 6px;border-radius:6px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.74rem">
                      <option value="fit">${escHtml(pdfT('Fit', 'Ajusté', 'Ajustar'))}</option>
                      <option value="a4">A4</option>
                    </select>
                  </div>
                  <button type="button" class="cmd-btn primary pdf-i2p-run" style="width:100%;justify-content:center">📕 ${escHtml(pdfT('Create PDF from Images', 'Créer le PDF', 'Crear PDF'))}</button>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title"><span>📸 ${escHtml(pdfT('Export PDF → Images', 'Exporter PDF → Images', 'Exportar a Imágenes'))}</span></div>
                  <div class="pdf-inline-pair">
                    <label>${escHtml(pdfT('Format', 'Format', 'Formato'))}
                      <select class="pdf-p2i-fmt">
                        <option value="png">PNG</option>
                        <option value="jpg">JPEG</option>
                        <option value="webp">WebP</option>
                      </select>
                    </label>
                    <label>DPI
                      <select class="pdf-p2i-dpi">
                        <option value="100">100</option>
                        <option value="150" selected>150</option>
                        <option value="200">200</option>
                        <option value="300">300</option>
                      </select>
                    </label>
                  </div>
                  <label class="pdf-field">${escHtml(pdfT('Pages (all or 1-3, 5)', 'Pages (all ou 1-3, 5)', 'Páginas (all o 1-3, 5)'))}
                    <input type="text" class="pdf-p2i-pages" value="all">
                  </label>
                  <button type="button" class="cmd-btn primary pdf-p2i-run" style="width:100%;justify-content:center">📸 ${escHtml(pdfT('Export to Pictures/', 'Exporter vers Pictures/', 'Exportar a Pictures/'))}</button>
                </div>
              </div>

              <!-- TAB 3: Optimize (Compress, Grayscale, Watermark, Header/Footer, Page Numbers, Security) -->
              <div class="pdf-pane" data-pane="optimize">
                <div class="pdf-card">
                  <div class="pdf-card-title"><span>🗜️ ${escHtml(pdfT('Compress & Grayscale', 'Compression & Niveaux de gris', 'Compresión y Grises'))}</span></div>
                  <label class="pdf-field">${escHtml(pdfT('Compression Profile', 'Niveau de compression', 'Nivel'))}
                    <select class="pdf-opt-compress">
                      <option value="none">${escHtml(pdfT('No compression (lossless)', 'Aucune compression', 'Sin compresión'))}</option>
                      <option value="screen">${escHtml(pdfT('Maximum — Screen (72 DPI)', 'Maximum — Écran (72 DPI)', 'Máxima (72 DPI)'))}</option>
                      <option value="ebook">${escHtml(pdfT('Balanced — Web/Email (150 DPI)', 'Équilibré — Web/Email (150 DPI)', 'Equilibrado (150 DPI)'))}</option>
                      <option value="printer">${escHtml(pdfT('High Quality — Print (300 DPI)', 'Haute qualité — Impression (300 DPI)', 'Alta calidad (300 DPI)'))}</option>
                      <option value="prepress">${escHtml(pdfT('Prepress (Color Accurate)', 'Prépresse (Couleurs fidèles)', 'Preimpresión'))}</option>
                    </select>
                  </label>
                  <label class="pdf-check-row"><input type="checkbox" class="pdf-opt-gray"> 🖤 ${escHtml(pdfT('Convert to Grayscale on save', 'Convertir en niveaux de gris (N&B) à la sauvegarde', 'Convertir a escala de grises'))}</label>
                  <button type="button" class="cmd-btn pdf-btn-compress-now" style="width:100%;justify-content:center">🗜️ ${escHtml(pdfT('Compress Current PDF Now…', 'Compresser maintenant…', 'Comprimir ahora…'))}</button>
                  <div class="pdf-compress-result" style="font-size:.73rem;color:var(--win-muted)"></div>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title">
                    <span>💧 ${escHtml(pdfT('Watermark', 'Filigrane', 'Marca de agua'))}</span>
                    <input type="checkbox" class="pdf-wm-en">
                  </div>
                  <input type="text" class="pdf-wm-text" placeholder="CONFIDENTIEL" value="CONFIDENTIEL" style="padding:5px 7px;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.76rem">
                  <div class="pdf-inline-pair">
                    <label>${escHtml(pdfT('Color', 'Couleur', 'Color'))}<input type="color" class="pdf-wm-color" value="#dc2626" style="height:28px;width:100%"></label>
                    <label>${escHtml(pdfT('Opacity', 'Opacité', 'Opacidad'))} (<span class="pdf-wm-opval">18%</span>)<input type="range" class="pdf-wm-op" min="5" max="70" value="18"></label>
                  </div>
                  <div class="pdf-inline-pair">
                    <label>${escHtml(pdfT('Size', 'Taille', 'Tamaño'))}<input type="number" class="pdf-wm-size" min="16" max="120" value="54"></label>
                    <label>${escHtml(pdfT('Angle (°)', 'Angle (°)', 'Ángulo (°)'))}<input type="number" class="pdf-wm-angle" min="-75" max="75" value="40"></label>
                  </div>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title">
                    <span>📄 ${escHtml(pdfT('Header & Footer', 'En-tête & Pied de page', 'Encabezado y Pie'))}</span>
                    <input type="checkbox" class="pdf-hf-en">
                  </div>
                  <div class="pdf-inline-pair">
                    <label>${escHtml(pdfT('Header left', 'En-tête gauche', 'Encab. izq.'))}<input type="text" class="pdf-hf-hl" placeholder="${escHtml(pdfT('Document title', 'Titre…', 'Título…'))}"></label>
                    <label>${escHtml(pdfT('Header right', 'En-tête droite', 'Encab. der.'))}<input type="text" class="pdf-hf-hr" placeholder="${new Date().toISOString().slice(0, 10)}"></label>
                  </div>
                  <div class="pdf-inline-pair">
                    <label>${escHtml(pdfT('Footer left', 'Pied gauche', 'Pie izq.'))}<input type="text" class="pdf-hf-fl" placeholder="${escHtml(pdfT('Confidential', 'Confidentiel', 'Confidencial'))}"></label>
                    <label>${escHtml(pdfT('Footer right', 'Pied droite', 'Pie der.'))}<input type="text" class="pdf-hf-fr" placeholder="{n}/{total}"></label>
                  </div>
                  <label class="pdf-check-row"><input type="checkbox" class="pdf-hf-skip1"> ${escHtml(pdfT('Skip first page (cover)', 'Ignorer la 1re page (couverture)', 'Omitir primera página'))}</label>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title">
                    <span>🔢 ${escHtml(pdfT('Page Numbers', 'Numéros de page', 'Numeración'))}</span>
                    <input type="checkbox" class="pdf-pn-en">
                  </div>
                  <div class="pdf-inline-pair">
                    <label>${escHtml(pdfT('Position', 'Position', 'Posición'))}
                      <select class="pdf-pn-pos">
                        <option value="bottom-center">${escHtml(pdfT('Bottom Center', 'Bas Centre', 'Abajo Centro'))}</option>
                        <option value="bottom-right">${escHtml(pdfT('Bottom Right', 'Bas Droite', 'Abajo Derecha'))}</option>
                        <option value="bottom-left">${escHtml(pdfT('Bottom Left', 'Bas Gauche', 'Abajo Izquierda'))}</option>
                        <option value="top-right">${escHtml(pdfT('Top Right', 'Haut Droite', 'Arriba Derecha'))}</option>
                      </select>
                    </label>
                    <label>${escHtml(pdfT('Format', 'Format', 'Formato'))}
                      <input type="text" class="pdf-pn-fmt" value="{n} / {total}">
                    </label>
                  </div>
                  <div class="pdf-inline-pair" style="align-items:center">
                    <label>${escHtml(pdfT('Start at', 'Commencer à', 'Empezar en'))}<input type="number" class="pdf-pn-start" min="1" max="999" value="1"></label>
                    <label class="pdf-check-row" style="margin-top:14px"><input type="checkbox" class="pdf-pn-skip1"> ${escHtml(pdfT('Skip p. 1', 'Sauter p. 1', 'Omitir p. 1'))}</label>
                  </div>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title"><span>🔒 ${escHtml(pdfT('Security (AES-256)', 'Sécurité (AES-256)', 'Seguridad (AES-256)'))}</span></div>
                  <select class="pdf-sec-mode" style="padding:5px 7px;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.76rem">
                    <option value="keep">${escHtml(pdfT('Keep current protection', 'Conserver l\'état actuel', 'Mantener actual'))}</option>
                    <option value="protect">${escHtml(pdfT('Protect with password', 'Protéger par mot de passe', 'Proteger con contraseña'))}</option>
                    <option value="unlock">${escHtml(pdfT('Remove password (unlock)', 'Retirer le mot de passe', 'Quitar contraseña'))}</option>
                  </select>
                  <div class="pdf-sec-pw-box" style="display:none;flex-direction:column;gap:6px">
                    <input type="password" class="pdf-sec-upw" placeholder="${escHtml(pdfT('Open password (user)', 'Mot de passe d\'ouverture', 'Contraseña apertura'))}" style="padding:5px 7px;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.76rem">
                    <input type="password" class="pdf-sec-opw" placeholder="${escHtml(pdfT('Owner password (optional)', 'Mot de passe propriétaire (optionnel)', 'Contraseña propietario'))}" style="padding:5px 7px;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.76rem">
                    <label class="pdf-check-row"><input type="checkbox" class="pdf-perm-print" checked> 🖨️ ${escHtml(pdfT('Allow printing', 'Autoriser l\'impression', 'Permitir imprimir'))}</label>
                    <label class="pdf-check-row"><input type="checkbox" class="pdf-perm-copy" checked> 📋 ${escHtml(pdfT('Allow copying text', 'Autoriser la copie du texte', 'Permitir copiar texto'))}</label>
                    <label class="pdf-check-row"><input type="checkbox" class="pdf-perm-annot" checked> ✏️ ${escHtml(pdfT('Allow annotations', 'Autoriser les annotations', 'Permitir anotaciones'))}</label>
                  </div>
                </div>
              </div>

              <!-- TAB 4: Search Results, Text Extraction & Metadata -->
              <div class="pdf-pane" data-pane="text">
                <div class="pdf-card pdf-search-card" style="display:none">
                  <div class="pdf-card-title">
                    <span>🔍 ${escHtml(pdfT('Search Results', 'Résultats de recherche', 'Resultados'))}</span>
                    <span class="pdf-search-card-cnt" style="color:var(--win-accent)">0</span>
                  </div>
                  <div class="pdf-search-hits"></div>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title"><span>📝 ${escHtml(pdfT('Extract Text', 'Extraire le texte', 'Extraer texto'))}</span></div>
                  <div style="display:flex;gap:5px">
                    <button type="button" class="cmd-btn pdf-txt-page" style="flex:1;justify-content:center">${escHtml(pdfT('Current Page', 'Page actuelle', 'Página actual'))}</button>
                    <button type="button" class="cmd-btn primary pdf-txt-all" style="flex:1;justify-content:center">${escHtml(pdfT('Entire PDF', 'Tout le PDF', 'Todo el PDF'))}</button>
                  </div>
                  <textarea class="pdf-text-out" readonly placeholder="${escHtml(pdfT('Extracted text will appear here…', 'Le texte extrait apparaîtra ici…', 'El texto extraído aparecerá aquí…'))}"></textarea>
                  <div style="display:flex;gap:5px">
                    <button type="button" class="cmd-btn pdf-txt-copy" style="flex:1;justify-content:center">📋 ${escHtml(pdfT('Copy', 'Copier', 'Copiar'))}</button>
                    <button type="button" class="cmd-btn pdf-txt-notepad" style="flex:1;justify-content:center">📝 ${escHtml(pdfT('Notepad', 'Bloc-Notes', 'Notas'))}</button>
                  </div>
                </div>

                <div class="pdf-card">
                  <div class="pdf-card-title"><span>🏷️ ${escHtml(pdfT('Document Metadata', 'Métadonnées du PDF', 'Metadatos'))}</span></div>
                  <label class="pdf-field">${escHtml(pdfT('Title', 'Titre', 'Título'))}<input type="text" class="pdf-meta-title"></label>
                  <label class="pdf-field">${escHtml(pdfT('Author', 'Auteur', 'Autor'))}<input type="text" class="pdf-meta-author"></label>
                  <label class="pdf-field">${escHtml(pdfT('Subject', 'Sujet', 'Asunto'))}<input type="text" class="pdf-meta-subject"></label>
                  <label class="pdf-field">${escHtml(pdfT('Keywords', 'Mots-clés', 'Palabras clave'))}<input type="text" class="pdf-meta-keywords"></label>
                  <label class="pdf-check-row"><input type="checkbox" class="pdf-meta-strip"> 🧹 ${escHtml(pdfT('Strip all metadata on save (privacy)', 'Effacer toutes les métadonnées (confidentialité)', 'Borrar metadatos al guardar'))}</label>
                  <div class="pdf-meta-stats" style="font-size:.72rem;color:var(--win-muted)"></div>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <!-- Bottom Navigation & Zoom Bar -->
        <div class="pdf-statusbar">
          <div class="pdf-status-group">
            <span class="pdf-st-file">${escHtml(pdfT('No document open', 'Aucun document ouvert', 'Sin documento'))}</span>
            <span class="pdf-st-dims"></span>
          </div>
          <div class="pdf-nav-btns">
            <button type="button" class="pdf-nav-prev" title="←">◀</button>
            <input type="number" class="pdf-nav-inp" min="1" value="1" title="${escHtml(pdfT('Jump to page', 'Aller à la page', 'Ir a página'))}">
            <span class="pdf-nav-tot">/ 0</span>
            <button type="button" class="pdf-nav-next" title="→">▶</button>
          </div>
          <div class="pdf-zoom-btns">
            <button type="button" class="pdf-z-out">−</button>
            <span class="pdf-z-lbl" style="min-width:42px;text-align:center">100%</span>
            <button type="button" class="pdf-z-in">+</button>
            <button type="button" class="pdf-z-fit">${escHtml(pdfT('Fit Page', 'Page', 'Página'))}</button>
            <button type="button" class="pdf-z-fitw">${escHtml(pdfT('Fit Width', 'Largeur', 'Ancho'))}</button>
            <button type="button" class="pdf-z-100">100%</button>
          </div>
        </div>

        <input type="file" class="pdf-import-input" accept="application/pdf,.pdf" style="display:none">
        <input type="file" class="pdf-img-input" accept="image/*" style="display:none">

        <!-- New Blank PDF Modal -->
        <div class="pdf-modal-backdrop pdf-new-modal">
          <div class="pdf-modal-card">
            <h4>📄 ${escHtml(pdfT('Create New Blank PDF', 'Créer un nouveau PDF vierge', 'Crear nuevo PDF'))}</h4>
            <div class="pdf-inline-pair">
              <label>${escHtml(pdfT('Page Size', 'Format de page', 'Tamaño'))}
                <select class="pdf-new-size">
                  <option value="A4" selected>A4 (210 × 297 mm)</option>
                  <option value="Letter">Letter (US)</option>
                  <option value="A3">A3 (297 × 420 mm)</option>
                  <option value="A5">A5 (148 × 210 mm)</option>
                  <option value="Legal">Legal</option>
                </select>
              </label>
              <label>${escHtml(pdfT('Orientation', 'Orientation', 'Orientación'))}
                <select class="pdf-new-orient">
                  <option value="portrait" selected>${escHtml(pdfT('Portrait', 'Portrait', 'Vertical'))}</option>
                  <option value="landscape">${escHtml(pdfT('Landscape', 'Paysage', 'Horizontal'))}</option>
                </select>
              </label>
            </div>
            <label class="pdf-field">${escHtml(pdfT('Number of pages', 'Nombre de pages', 'Número de páginas'))}
              <input type="number" class="pdf-new-pages" min="1" max="50" value="1">
            </label>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">
              <button type="button" class="btn-win sec pdf-new-cancel">${escHtml(pdfT('Cancel', 'Annuler', 'Cancelar'))}</button>
              <button type="button" class="btn-win pdf-new-ok">${escHtml(pdfT('Create', 'Créer', 'Crear'))}</button>
            </div>
          </div>
        </div>

        <!-- Text Box / Sticky Note Modal -->
        <div class="pdf-modal-backdrop pdf-text-modal">
          <div class="pdf-modal-card">
            <h4 class="pdf-tm-title">🔤 ${escHtml(pdfT('Insert / Edit Text', 'Insérer / Modifier du texte', 'Insertar / Editar texto'))}</h4>
            <textarea class="pdf-tm-text" rows="4" placeholder="${escHtml(pdfT('Type your text here…', 'Saisissez votre texte ici…', 'Escribe tu texto aquí…'))}" style="padding:8px;border-radius:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.82rem"></textarea>
            <div class="pdf-inline-pair pdf-tm-fontrow">
              <label>${escHtml(pdfT('Font', 'Police', 'Fuente'))}
                <select class="pdf-tm-fam">
                  <option value="sans">Sans-Serif</option>
                  <option value="serif">Serif</option>
                  <option value="mono">Monospace</option>
                </select>
              </label>
              <label>${escHtml(pdfT('Font Size (pt)', 'Taille (pt)', 'Tamaño (pt)'))}
                <input type="number" class="pdf-tm-size" min="6" max="96" value="14">
              </label>
            </div>
            <div class="pdf-tm-stylerow" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:.78rem">
              <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" class="pdf-tm-bold"> <b>${escHtml(pdfT('Bold', 'Gras', 'Negrita'))}</b></label>
              <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" class="pdf-tm-italic"> <i>${escHtml(pdfT('Italic', 'Italique', 'Cursiva'))}</i></label>
              <label style="display:inline-flex;align-items:center;gap:4px">${escHtml(pdfT('Color', 'Couleur', 'Color'))} <input type="color" class="pdf-tm-color" value="#111827"></label>
              <label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" class="pdf-tm-bg"> ${escHtml(pdfT('White box background', 'Fond blanc (remplacer)', 'Fondo blanco'))}</label>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px">
              <button type="button" class="btn-win sec pdf-tm-cancel">${escHtml(pdfT('Cancel', 'Annuler', 'Cancelar'))}</button>
              <button type="button" class="btn-win pdf-tm-ok">✅ ${escHtml(pdfT('Apply', 'Appliquer', 'Aplicar'))}</button>
            </div>
          </div>
        </div>

        <!-- Upgraded Signature Modal (Draw OR Typed Cursive) -->
        <div class="pdf-modal-backdrop pdf-sig-modal">
          <div class="pdf-modal-card">
            <h4>✍️ ${escHtml(pdfT('Create Your Signature', 'Créer votre signature', 'Crear tu firma'))}</h4>
            <div class="pdf-sig-tabs">
              <button type="button" class="pdf-sig-tab active" data-smode="draw">✍️ ${escHtml(pdfT('Draw', 'Dessiner', 'Dibujar'))}</button>
              <button type="button" class="pdf-sig-tab" data-smode="type">⌨️ ${escHtml(pdfT('Type Name', 'Taper un nom', 'Escribir'))}</button>
            </div>
            <div class="pdf-sig-draw-pane" style="display:flex;flex-direction:column;gap:8px">
              <canvas class="pdf-sig-canvas" width="420" height="170"></canvas>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <div style="display:flex;align-items:center;gap:8px;font-size:.78rem">
                  <label>${escHtml(pdfT('Ink', 'Encre', 'Tinta'))} <input type="color" class="pdf-sig-color" value="#0f172a"></label>
                  <label>${escHtml(pdfT('Width', 'Trait', 'Grosor'))} <input type="range" class="pdf-sig-w" min="1" max="8" value="3" style="width:72px"></label>
                </div>
                <button type="button" class="cmd-btn pdf-sig-clear">🧹 ${escHtml(pdfT('Clear', 'Effacer', 'Limpiar'))}</button>
              </div>
            </div>
            <div class="pdf-sig-type-pane" style="display:none;flex-direction:column;gap:8px">
              <input type="text" class="pdf-sig-name-inp" placeholder="${escHtml(pdfT('Type your full name…', 'Tapez votre nom complet…', 'Escribe tu nombre…'))}" style="padding:7px 10px;border-radius:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-size:.86rem">
              <div class="pdf-inline-pair">
                <label>${escHtml(pdfT('Style', 'Style', 'Estilo'))}
                  <select class="pdf-sig-style-sel">
                    <option value="script">${escHtml(pdfT('Calligraphy', 'Calligraphie', 'Caligrafía'))}</option>
                    <option value="elegant">${escHtml(pdfT('Elegant Serif', 'Élégant', 'Elegante'))}</option>
                    <option value="hand">${escHtml(pdfT('Handwritten', 'Manuscrite', 'Manuscrita'))}</option>
                  </select>
                </label>
                <label>${escHtml(pdfT('Ink Color', 'Couleur d\'encre', 'Color tinta'))}
                  <input type="color" class="pdf-sig-tcolor" value="#0f172a" style="height:30px;width:100%">
                </label>
              </div>
              <div class="pdf-sig-typed-preview"><img class="pdf-sig-typed-img" style="max-width:100%;max-height:104px;object-fit:contain" alt=""></div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px">
              <button type="button" class="btn-win sec pdf-sig-cancel">${escHtml(pdfT('Cancel', 'Annuler', 'Cancelar'))}</button>
              <button type="button" class="btn-win pdf-sig-ok">✅ ${escHtml(pdfT('Save & Place on Page', 'Enregistrer & Placer', 'Guardar y Colocar'))}</button>
            </div>
          </div>
        </div>

        <!-- Password Prompt Modal -->
        <div class="pdf-modal-backdrop pdf-pw-modal">
          <div class="pdf-modal-card" style="max-width:360px">
            <h4>🔒 ${escHtml(pdfT('Password Protected PDF', 'PDF protégé par mot de passe', 'PDF protegido'))}</h4>
            <p style="margin:0;font-size:.8rem;color:var(--win-muted)">${escHtml(pdfT('Enter the password to open this document:', 'Saisissez le mot de passe pour ouvrir ce document :', 'Introduce la contraseña:'))}</p>
            <input type="password" class="pdf-pw-input" placeholder="••••••••" style="padding:7px 9px;border-radius:7px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border)">
            <div style="display:flex;justify-content:flex-end;gap:8px">
              <button type="button" class="btn-win sec pdf-pw-cancel">${escHtml(pdfT('Cancel', 'Annuler', 'Cancelar'))}</button>
              <button type="button" class="btn-win pdf-pw-ok">🔓 ${escHtml(pdfT('Unlock', 'Ouvrir', 'Abrir'))}</button>
            </div>
          </div>
        </div>

        <div class="pdf-loading-bar">
          <div class="pdf-loading-pill">
            <span class="pdf-loading-spin">⏳</span>
            <span class="pdf-loading-msg">${escHtml(pdfT('Processing PDF…', 'Traitement PDF…', 'Procesando PDF…'))}</span>
          </div>
        </div>
      </div>
    `;

    // DOM refs
    const pagesRail = b.querySelector('.pdf-pages-rail');
    const inspector = b.querySelector('.pdf-inspector');
    const pagesListEl = b.querySelector('.pdf-pages-list');
    const pgCountEl = b.querySelector('.pdf-pg-count');
    const fileNameEl = b.querySelector('.pdf-file-name');
    const dirtyDotEl = b.querySelector('.pdf-dirty-dot');
    const viewportEl = b.querySelector('.pdf-viewport');
    const welcomeEl = b.querySelector('.pdf-welcome');
    const stageEl = b.querySelector('.pdf-stage');
    const pageCanvas = b.querySelector('.pdf-canvas-page');
    const pageCtx = pageCanvas.getContext('2d');
    const overlayCanvas = b.querySelector('.pdf-canvas-overlay');
    const overlayCtx = overlayCanvas.getContext('2d');
    const annListEl = b.querySelector('.pdf-ann-list');
    const loadingBar = b.querySelector('.pdf-loading-bar');
    const loadingMsg = b.querySelector('.pdf-loading-msg');
    const optColor = b.querySelector('.pdf-opt-color');
    const optSize = b.querySelector('.pdf-opt-size');
    const optFill = b.querySelector('.pdf-opt-fill');
    const shapeTrigger = b.querySelector('.pdf-shape-trigger');
    const searchBar = b.querySelector('.pdf-searchbar');
    const searchIn = b.querySelector('.pdf-search-in');
    const searchStat = b.querySelector('.pdf-search-stat');
    const navInp = b.querySelector('.pdf-nav-inp');
    const navTot = b.querySelector('.pdf-nav-tot');
    const importInput = b.querySelector('.pdf-import-input');
    const imgInput = b.querySelector('.pdf-img-input');

    // Document state
    const doc = {
      loaded: false,
      share: '',
      rel: '',
      name: '',
      password: '',
      fileSize: 0,
      encrypted: false,
      pages: [], // [{ id, src, blank, w, h, rot, thumb, annotations: [] }]
      curPageIdx: 0,
      zoom: 1.0,
      renderDpi: 150,
      pageCache: new Map(),
      imgCache: new Map(),
      thumbStore: new Map(),
      assetStore: new Map(),
      assetRev: new Map(),
      selectedAnnId: null,
      dirty: false,
      stackReady: false,
      history: [],
      historyIdx: -1,
      nextId: 1,
      mergeFiles: [],
      i2pFiles: [],
      searchResults: [], // [{ page: srcIdx, count, snippet, boxes: [{nx,ny,nw,nh}] }]
      searchFlat: [],    // [{ pageIdx, boxIdx }]
      searchActiveFlat: -1,
    };

    const PDF_SIG_KEY = 'isrbox_pdf_sig_' + (typeof CUR_USER !== 'undefined' ? CUR_USER : 'u');
    const toolState = {
      tool: 'select',
      drawing: false,
      dragMode: null,
      startX: 0, startY: 0,
      curX: 0, curY: 0,
      penPoints: [],
      origAnn: null,
      pendingTextPos: null,
      pendingTextKind: 'text', // 'text' | 'note'
      editingAnnId: null,
      savedSig: localStorage.getItem(PDF_SIG_KEY) || localStorage.getItem('isrbox_pdf_sig') || '',
      dragThumbIdx: null,
    };

    // Dropdown management
    function closeAllDrops() {
      b.querySelectorAll('.pdf-dropdown.open').forEach(d => d.classList.remove('open'));
    }
    b.querySelectorAll('.pdf-menu-trigger').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const drop = b.querySelector(`.pdf-dropdown[data-drop="${btn.dataset.menu}"]`);
        const wasOpen = drop && drop.classList.contains('open');
        closeAllDrops();
        if (drop && !wasOpen) drop.classList.add('open');
      };
    });
    const onDocClickCloseDrops = (e) => {
      if (!e.target.closest('.pdf-menu-wrap')) closeAllDrops();
    };
    document.addEventListener('click', onDocClickCloseDrops);

    // Collapsible Side Panels
    b.querySelector('.pdf-toggle-pages').onclick = () => {
      pagesRail.classList.toggle('collapsed');
    };
    b.querySelector('.pdf-toggle-insp').onclick = () => {
      inspector.classList.toggle('collapsed');
    };

    function internAssetDataUrl(dataUrl) {
      if (!dataUrl || typeof dataUrl !== 'string') return '';
      if (doc.assetRev.has(dataUrl)) return doc.assetRev.get(dataUrl);
      const id = 'as_' + (doc.nextId++);
      doc.assetStore.set(id, dataUrl);
      doc.assetRev.set(dataUrl, id);
      return id;
    }

    function setLoading(show, msg = '') {
      loadingBar.classList.toggle('open', !!show);
      if (msg) loadingMsg.textContent = msg;
    }

    function curPage() {
      return doc.pages[doc.curPageIdx] || null;
    }

    function markDirty() {
      doc.dirty = true;
      updateHeaderAndStatus();
    }

    function snapshotState() {
      return JSON.stringify({
        curPageIdx: doc.curPageIdx,
        pages: doc.pages.map(p => {
          if (p.thumb && p.src >= 0 && !doc.thumbStore.has(p.src)) {
            doc.thumbStore.set(p.src, p.thumb);
          }
          return {
            id: p.id, src: p.src, blank: p.blank, w: p.w, h: p.h, rot: p.rot,
            annotations: p.annotations.map(a => {
              const copy = JSON.parse(JSON.stringify(a));
              if (copy.dataUrl && copy.dataUrl.length > 128) {
                copy._assetRef = internAssetDataUrl(copy.dataUrl);
                delete copy.dataUrl;
              }
              return copy;
            })
          };
        })
      });
    }

    function pushHistory() {
      const snap = snapshotState();
      if (doc.historyIdx >= 0 && doc.history[doc.historyIdx] === snap) return;
      doc.history = doc.history.slice(0, doc.historyIdx + 1);
      doc.history.push(snap);
      if (doc.history.length > 35) doc.history.shift();
      doc.historyIdx = doc.history.length - 1;
      syncUndoRedoButtons();
    }

    function syncUndoRedoButtons() {
      b.querySelector('.pdf-act-undo').disabled = doc.historyIdx <= 0;
      b.querySelector('.pdf-act-redo').disabled = doc.historyIdx >= doc.history.length - 1;
      b.querySelector('.pdf-act-del-ann').disabled = !doc.selectedAnnId;
      b.querySelector('.pdf-act-dup-ann').disabled = !doc.selectedAnnId;
    }

    function restoreHistory(idx) {
      if (idx < 0 || idx >= doc.history.length) return;
      doc.historyIdx = idx;
      const st = JSON.parse(doc.history[idx]);
      doc.pages = (st.pages || []).map(p => ({
        ...p,
        thumb: (!p.blank && p.src >= 0) ? (doc.thumbStore.get(p.src) || '') : '',
        annotations: (p.annotations || []).map(a => {
          if (a._assetRef) {
            a.dataUrl = doc.assetStore.get(a._assetRef) || '';
            delete a._assetRef;
          }
          return a;
        })
      }));
      doc.curPageIdx = Math.max(0, Math.min(doc.pages.length - 1, st.curPageIdx));
      doc.selectedAnnId = null;
      syncUndoRedoButtons();
      renderPagesRail();
      renderCurrentPage();
      renderAnnList();
      updateHeaderAndStatus();
    }

    function updateHeaderAndStatus() {
      const hasDoc = doc.loaded && doc.pages.length > 0;
      b.querySelector('.pdf-act-save').disabled = !hasDoc;
      b.querySelector('.pdf-act-saveas').disabled = !hasDoc;
      b.querySelector('.pdf-act-dl').disabled = !hasDoc;
      b.querySelector('.pdf-act-print').disabled = !hasDoc;
      b.querySelector('.pdf-act-search').disabled = !hasDoc;
      pgCountEl.textContent = String(doc.pages.length);

      const stFile = b.querySelector('.pdf-st-file');
      const stDims = b.querySelector('.pdf-st-dims');
      const zLbl = b.querySelector('.pdf-z-lbl');

      if (!hasDoc) {
        fileNameEl.textContent = pdfT('No document', 'Aucun PDF', 'Sin PDF');
        dirtyDotEl.classList.remove('is-dirty');
        stFile.textContent = pdfT('No document open', 'Aucun document ouvert', 'Sin documento');
        stDims.textContent = '';
        navInp.value = '1';
        navTot.textContent = '/ 0';
        zLbl.textContent = '100%';
        return;
      }
      const p = curPage();
      fileNameEl.textContent = doc.name || 'document.pdf';
      dirtyDotEl.classList.toggle('is-dirty', doc.dirty);
      stFile.textContent = `${doc.name || 'document.pdf'}${doc.dirty ? ' •' : ''}`;
      if (p) {
        const rot90 = (Math.abs(p.rot) % 180) === 90;
        const wPt = rot90 ? p.h : p.w;
        const hPt = rot90 ? p.w : p.h;
        const wMm = Math.round(wPt * 25.4 / 72);
        const hMm = Math.round(hPt * 25.4 / 72);
        stDims.textContent = `${wMm} × ${hMm} mm (${formatBytes(doc.fileSize)})${doc.encrypted ? ' 🔒' : ''}`;
      }
      navInp.max = String(doc.pages.length);
      navInp.value = String(doc.curPageIdx + 1);
      navTot.textContent = `/ ${doc.pages.length}`;
      zLbl.textContent = `${Math.round(doc.zoom * 100)}%`;
      if (meta.titleEl) {
        meta.titleEl.textContent = `${pdfT('PDF Studio', 'Éditeur PDF', 'Editor PDF')} — ${doc.name || 'document.pdf'}${doc.dirty ? ' *' : ''}`;
      }
      syncUndoRedoButtons();
    }

    async function ensureStackReady() {
      if (doc.stackReady) return true;
      setLoading(true, pdfT('Checking PDF engine…', 'Vérification du moteur PDF…', 'Comprobando motor PDF…'));
      try {
        const st = await pdfApiCall('status');
        if (st.ok && st.installed) {
          doc.stackReady = true;
          return true;
        }
        setLoading(true, pdfT(
          'Installing PDF engine (PyMuPDF + Ghostscript)… please wait (~30s)',
          'Installation automatique du moteur PDF (PyMuPDF + Ghostscript)… (~30s)',
          'Instalando motor PDF (PyMuPDF + Ghostscript)… (~30s)'
        ));
        const ins = await pdfApiCall('install');
        if (!ins.ok) { showAjaxError(ins.error || 'PDF engine install failed'); return false; }
        doc.stackReady = true;
        showToast(pdfT('PDF engine ready!', 'Moteur PDF prêt !', '¡Motor PDF listo!'), 'ok');
        return true;
      } catch (err) {
        showAjaxError(String(err && err.message ? err.message : err));
        return false;
      } finally {
        setLoading(false);
      }
    }

    // Inspector Tabs
    function switchInspectorTab(pane) {
      b.querySelectorAll('.pdf-insp-tab').forEach(t => t.classList.toggle('active', t.dataset.pane === pane));
      b.querySelectorAll('.pdf-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === pane));
      inspector.classList.remove('collapsed');
    }
    b.querySelectorAll('.pdf-insp-tab').forEach(tab => {
      tab.onclick = () => switchInspectorTab(tab.dataset.pane);
    });

    // Stamp gallery setup
    const stampGrid = b.querySelector('.pdf-stamp-grid');
    STAMP_PRESETS.forEach(st => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pdf-stamp-btn';
      btn.style.color = st.color;
      btn.textContent = pdfT(st.en, st.fr, st.es);
      btn.onclick = () => placeStamp(pdfT(st.en, st.fr, st.es), st.color);
      stampGrid.appendChild(btn);
    });

    function placeStamp(label, color) {
      const pg = curPage();
      if (!pg) { showToast(pdfT('Open or create a PDF first.', 'Ouvrez ou créez un PDF d\'abord.', 'Abre o crea un PDF primero.'), 'warn'); return; }
      const withDate = b.querySelector('.pdf-stamp-date').checked;
      const dataUrl = renderStampDataUrl(label, color, withDate);
      const ann = { id: 'a' + (doc.nextId++), type: 'stamp', text: label, color, dataUrl, nx: 0.32, ny: 0.12, nw: 0.32, nh: 0.09 };
      pg.annotations.push(ann);
      doc.selectedAnnId = ann.id;
      selectTool('select');
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
    }

    b.querySelector('.pdf-btn-custom-stamp').onclick = () => {
      const txt = b.querySelector('.pdf-custom-stamp-txt').value.trim();
      if (!txt) return;
      placeStamp(txt.toUpperCase(), optColor.value || '#dc2626');
    };

    // Quick Date Insert (form filling)
    b.querySelector('.pdf-quick-date').onclick = () => {
      const pg = curPage();
      if (!pg) { showToast(pdfT('Open or create a PDF first.', 'Ouvrez ou créez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      const locale = (typeof getUILocale === 'function') ? getUILocale() : 'fr-FR';
      const dateStr = (typeof fmtUserDate === 'function') ? fmtUserDate(new Date()) : new Date().toLocaleDateString(locale);
      const ann = {
        id: 'a' + (doc.nextId++),
        type: 'text',
        text: dateStr,
        family: 'sans',
        fontSize: 13,
        bold: false,
        italic: false,
        color: '#111827',
        bgColor: 'transparent',
        nx: 0.68, ny: 0.82, nw: 0, nh: 0,
      };
      pg.annotations.push(ann);
      doc.selectedAnnId = ann.id;
      selectTool('select');
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
      showToast(`📅 ${dateStr}`, 'ok');
    };

    // Saved signature UI sync
    function syncSavedSigUI() {
      const wrap = b.querySelector('.pdf-sig-preview-wrap');
      const img = b.querySelector('.pdf-sig-preview');
      const placeBtn = b.querySelector('.pdf-btn-place-sig');
      if (toolState.savedSig) {
        img.src = toolState.savedSig;
        wrap.style.display = '';
        placeBtn.style.display = '';
      } else {
        wrap.style.display = 'none';
        placeBtn.style.display = 'none';
      }
    }
    syncSavedSigUI();

    function placeSignatureOnPage(dataUrl) {
      const pg = curPage();
      if (!pg) { showToast(pdfT('Open or create a PDF first.', 'Ouvrez ou créez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      const ann = { id: 'a' + (doc.nextId++), type: 'signature', dataUrl, nx: 0.56, ny: 0.78, nw: 0.30, nh: 0.10 };
      pg.annotations.push(ann);
      doc.selectedAnnId = ann.id;
      selectTool('select');
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
    }
    b.querySelector('.pdf-btn-place-sig').onclick = () => {
      if (toolState.savedSig) placeSignatureOnPage(toolState.savedSig);
    };

    // Upgraded Signature Modal (Draw + Typed Cursive)
    const sigModal = b.querySelector('.pdf-sig-modal');
    const sigCanvas = b.querySelector('.pdf-sig-canvas');
    const sigCtx = sigCanvas.getContext('2d');
    const sigColorInp = b.querySelector('.pdf-sig-color');
    const sigWInp = b.querySelector('.pdf-sig-w');
    const sigDrawPane = b.querySelector('.pdf-sig-draw-pane');
    const sigTypePane = b.querySelector('.pdf-sig-type-pane');
    const sigNameInp = b.querySelector('.pdf-sig-name-inp');
    const sigStyleSel = b.querySelector('.pdf-sig-style-sel');
    const sigTColor = b.querySelector('.pdf-sig-tcolor');
    const sigTypedImg = b.querySelector('.pdf-sig-typed-img');
    let sigMode = 'draw';
    let sigDrawing = false, sigHasInk = false;

    function updateTypedSigPreview() {
      const url = renderTypedSignatureDataUrl(sigNameInp.value || 'Dan', sigStyleSel.value, sigTColor.value);
      sigTypedImg.src = url;
    }
    b.querySelectorAll('.pdf-sig-tab').forEach(tab => {
      tab.onclick = () => {
        sigMode = tab.dataset.smode;
        b.querySelectorAll('.pdf-sig-tab').forEach(t => t.classList.toggle('active', t.dataset.smode === sigMode));
        sigDrawPane.style.display = sigMode === 'draw' ? 'flex' : 'none';
        sigTypePane.style.display = sigMode === 'type' ? 'flex' : 'none';
        if (sigMode === 'type') { updateTypedSigPreview(); sigNameInp.focus(); }
      };
    });
    sigNameInp.oninput = updateTypedSigPreview;
    sigStyleSel.onchange = updateTypedSigPreview;
    sigTColor.oninput = updateTypedSigPreview;

    function openSigModal() {
      closeAllDrops();
      sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
      sigHasInk = false;
      if (!sigNameInp.value && typeof CUR_USER !== 'undefined') sigNameInp.value = CUR_USER;
      updateTypedSigPreview();
      sigModal.classList.add('open');
    }
    b.querySelector('.pdf-btn-draw-sig').onclick = openSigModal;
    b.querySelector('.pdf-quick-sig').onclick = openSigModal;
    b.querySelector('.pdf-quick-stamps').onclick = () => { closeAllDrops(); switchInspectorTab('stamps'); };
    b.querySelector('.pdf-sig-cancel').onclick = () => sigModal.classList.remove('open');
    b.querySelector('.pdf-sig-clear').onclick = () => {
      sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
      sigHasInk = false;
    };

    function sigPoint(ev) {
      const r = sigCanvas.getBoundingClientRect();
      return {
        x: (ev.clientX - r.left) * (sigCanvas.width / r.width),
        y: (ev.clientY - r.top) * (sigCanvas.height / r.height)
      };
    }
    sigCanvas.addEventListener('pointerdown', (e) => {
      sigDrawing = true; sigHasInk = true;
      sigCanvas.setPointerCapture(e.pointerId);
      const pt = sigPoint(e);
      sigCtx.strokeStyle = sigColorInp.value || '#0f172a';
      sigCtx.lineWidth = Number(sigWInp.value) || 3;
      sigCtx.lineCap = 'round'; sigCtx.lineJoin = 'round';
      sigCtx.beginPath(); sigCtx.moveTo(pt.x, pt.y);
    });
    sigCanvas.addEventListener('pointermove', (e) => {
      if (!sigDrawing) return;
      const pt = sigPoint(e);
      sigCtx.lineTo(pt.x, pt.y);
      sigCtx.stroke();
    });
    sigCanvas.addEventListener('pointerup', () => { sigDrawing = false; });

    b.querySelector('.pdf-sig-ok').onclick = () => {
      let url = '';
      if (sigMode === 'type') {
        const nm = sigNameInp.value.trim();
        if (!nm) { showToast(pdfT('Type your name first.', 'Saisissez votre nom d\'abord.', 'Escribe tu nombre primero.'), 'warn'); return; }
        url = renderTypedSignatureDataUrl(nm, sigStyleSel.value, sigTColor.value);
      } else {
        if (!sigHasInk) { showToast(pdfT('Draw your signature first.', 'Dessinez votre signature d\'abord.', 'Dibuja tu firma primero.'), 'warn'); return; }
        url = sigCanvas.toDataURL('image/png');
      }
      toolState.savedSig = url;
      try { localStorage.setItem(PDF_SIG_KEY, url); } catch (_) {}
      syncSavedSigUI();
      sigModal.classList.remove('open');
      if (doc.loaded) placeSignatureOnPage(url);
    };

    // Tool selector
    function selectTool(tool) {
      toolState.tool = tool;
      b.querySelectorAll('.pdf-tool-btn[data-tool]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tool === tool);
      });
      b.querySelectorAll('.pdf-shape-opt').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tool === tool);
      });
      const isShape = Boolean(SHAPE_META[tool]);
      shapeTrigger.classList.toggle('active', isShape);
      if (isShape) {
        const sm = SHAPE_META[tool];
        shapeTrigger.textContent = `${sm.ico} ${pdfT(sm.en, sm.fr, sm.es)} ▾`;
      } else {
        shapeTrigger.textContent = `✏️ ${pdfT('Draw', 'Dessin', 'Dibujo')} ▾`;
      }

      if (tool === 'highlight') optColor.value = '#fde047';
      else if (tool === 'whiteout') optColor.value = '#ffffff';
      else if (tool === 'redact') optColor.value = '#000000';
      else if (tool === 'check') { optColor.value = '#16a34a'; optSize.value = '3'; }
      else if (tool === 'cross') { optColor.value = '#dc2626'; optSize.value = '3'; }
      else if (tool === 'note') { optColor.value = '#ca8a04'; optSize.value = '10'; }
      else if (tool === 'text') { optColor.value = '#111827'; optSize.value = '14'; }
      else if (isShape) {
        if (optColor.value === '#ffffff' || optColor.value === '#fde047') optColor.value = '#dc2626';
        optSize.value = '3';
      }
      overlayCanvas.style.cursor = tool === 'select' ? 'default' : (tool === 'text' ? 'text' : 'crosshair');
    }
    b.querySelectorAll('.pdf-tool-btn[data-tool]').forEach(btn => {
      btn.onclick = () => selectTool(btn.dataset.tool);
    });
    b.querySelectorAll('.pdf-shape-opt').forEach(btn => {
      btn.onclick = () => { closeAllDrops(); selectTool(btn.dataset.tool); };
    });

    // Quick color swatches + Live style updates on selected annotation!
    function applyStyleToSelected() {
      const pg = curPage();
      if (!pg || !doc.selectedAnnId) return;
      const ann = pg.annotations.find(a => a.id === doc.selectedAnnId);
      if (!ann) return;
      ann.color = optColor.value;
      const sz = Math.max(1, Math.min(96, Number(optSize.value) || 3));
      if (ann.type === 'text' || ann.type === 'note') { ann.fontSize = sz; ann.nw = 0; ann.nh = 0; }
      else if (['pen', 'line', 'arrow', 'rect', 'ellipse', 'check', 'cross'].includes(ann.type)) ann.strokeWidth = Math.min(24, sz);
      if (ann.type === 'rect' || ann.type === 'ellipse') {
        ann.filled = optFill.checked;
        ann.fillColor = optColor.value;
      }
      markDirty();
      renderOverlay();
    }
    b.querySelectorAll('.pdf-swatch').forEach(sw => {
      sw.onclick = () => { optColor.value = sw.dataset.col; applyStyleToSelected(); };
    });
    optColor.addEventListener('input', applyStyleToSelected);
    optSize.addEventListener('change', applyStyleToSelected);
    optFill.addEventListener('change', applyStyleToSelected);

    // Insert image helper (PC or IsrBox)
    function insertImageDataUrlToPage(dataUrl) {
      const im = new Image();
      im.onload = () => {
        const pg = curPage();
        if (!pg) return;
        const aspect = im.naturalHeight / Math.max(1, im.naturalWidth);
        const nw = 0.32;
        const nh = Math.max(0.06, Math.min(0.6, nw * aspect * (pg.w / Math.max(1, pg.h))));
        const ann = { id: 'a' + (doc.nextId++), type: 'image', dataUrl, nx: 0.34, ny: 0.28, nw, nh };
        pg.annotations.push(ann);
        doc.selectedAnnId = ann.id;
        selectTool('select');
        pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
      };
      im.src = dataUrl;
    }

    b.querySelector('.pdf-quick-img').onclick = () => {
      closeAllDrops();
      if (!curPage()) { showToast(pdfT('Open or create a PDF first.', 'Ouvrez ou créez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      imgInput.value = '';
      imgInput.click();
    };
    imgInput.onchange = () => {
      const f = imgInput.files && imgInput.files[0];
      if (!f || !curPage()) return;
      const reader = new FileReader();
      reader.onload = () => insertImageDataUrlToPage(reader.result);
      reader.readAsDataURL(f);
    };
    b.querySelector('.pdf-quick-img-srv').onclick = () => {
      closeAllDrops();
      if (!curPage()) { showToast(pdfT('Open or create a PDF first.', 'Ouvrez ou créez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      if (!window.EditorUtils) return;
      window.EditorUtils.openServerFileModal({
        mode: 'open',
        title: '☁️ ' + pdfT('Insert image from IsrBox', 'Insérer une image depuis IsrBox', 'Insertar imagen desde IsrBox'),
        initialShare: (doc.share && doc.share !== '__temp__') ? doc.share : 'home',
        filterFn: (n) => /\.(png|jpe?g|webp|gif)$/i.test(n),
        onConfirm: async (sh, rel) => {
          try {
            const url = await fetchServerImageAsDataUrl(sh, rel);
            insertImageDataUrlToPage(url);
          } catch (err) {
            showAjaxError(pdfT('Could not load image.', 'Impossible de charger l\'image.', 'Error al cargar imagen.'));
          }
        }
      });
    };

    // Page rendering
    function getPageEffectivePt(pg) {
      const rot90 = (Math.abs(pg.rot) % 180) === 90;
      return rot90 ? { w: pg.h, h: pg.w } : { w: pg.w, h: pg.h };
    }

    async function renderCurrentPage() {
      const pg = curPage();
      if (!doc.loaded || !pg) {
        welcomeEl.style.display = '';
        stageEl.style.display = 'none';
        updateHeaderAndStatus();
        return;
      }
      welcomeEl.style.display = 'none';
      stageEl.style.display = 'inline-block';

      const eff = getPageEffectivePt(pg);
      const baseW = Math.max(120, Math.round(eff.w * (doc.renderDpi / 72)));
      const baseH = Math.max(120, Math.round(eff.h * (doc.renderDpi / 72)));
      const dispW = Math.max(100, Math.round(eff.w * 1.25 * doc.zoom));
      const dispH = Math.max(100, Math.round(eff.h * 1.25 * doc.zoom));

      pageCanvas.width = baseW; pageCanvas.height = baseH;
      pageCanvas.style.width = dispW + 'px'; pageCanvas.style.height = dispH + 'px';
      overlayCanvas.width = baseW; overlayCanvas.height = baseH;
      overlayCanvas.style.width = dispW + 'px'; overlayCanvas.style.height = dispH + 'px';

      if (pg.blank) {
        pageCtx.fillStyle = '#ffffff';
        pageCtx.fillRect(0, 0, baseW, baseH);
        renderOverlay();
        updateHeaderAndStatus();
        return;
      }

      const cacheKey = `${doc.share}:${doc.rel}:${pg.src}:${pg.rot}:${doc.renderDpi}`;
      if (doc.pageCache.has(cacheKey)) {
        const im = doc.pageCache.get(cacheKey);
        doc.pageCache.delete(cacheKey);
        doc.pageCache.set(cacheKey, im);
        pageCtx.fillStyle = '#ffffff';
        pageCtx.fillRect(0, 0, baseW, baseH);
        pageCtx.drawImage(im, 0, 0, baseW, baseH);
        renderOverlay();
        updateHeaderAndStatus();
        return;
      }

      pageCtx.fillStyle = '#f8fafc';
      pageCtx.fillRect(0, 0, baseW, baseH);
      pageCtx.fillStyle = '#64748b';
      pageCtx.font = '600 22px system-ui, sans-serif';
      pageCtx.textAlign = 'center';
      pageCtx.fillText(pdfT('Rendering page…', 'Rendu de la page…', 'Renderizando…'), baseW / 2, baseH / 2);

      const res = await pdfApiCall('render_page', {
        share: doc.share, rel: doc.rel, page: pg.src,
        dpi: doc.renderDpi, password: doc.password, extra_rot: pg.rot
      });
      if (!res.ok) { showAjaxError(res.error || 'Page render failed'); return; }
      const im = new Image();
      im.onload = () => {
        if (doc.pageCache.size >= 20) {
          const oldestKey = doc.pageCache.keys().next().value;
          if (oldestKey !== undefined) doc.pageCache.delete(oldestKey);
        }
        doc.pageCache.set(cacheKey, im);
        if (curPage() === pg) {
          pageCtx.fillStyle = '#ffffff';
          pageCtx.fillRect(0, 0, baseW, baseH);
          pageCtx.drawImage(im, 0, 0, baseW, baseH);
          renderOverlay();
          updateHeaderAndStatus();
        }
      };
      im.src = res.image;
    }

    function getCachedImg(dataUrl, onReady) {
      if (!dataUrl) return null;
      if (doc.imgCache.has(dataUrl)) {
        const im = doc.imgCache.get(dataUrl);
        return im.complete ? im : null;
      }
      const im = new Image();
      im.onload = () => onReady && onReady();
      im.src = dataUrl;
      doc.imgCache.set(dataUrl, im);
      return null;
    }

    function getAnnBoundsPx(ann, W, H) {
      if (ann.type === 'line' || ann.type === 'arrow') {
        const x1 = ann.nx1 * W, y1 = ann.ny1 * H, x2 = ann.nx2 * W, y2 = ann.ny2 * H;
        return { x: Math.min(x1, x2) - 6, y: Math.min(y1, y2) - 6, w: Math.abs(x2 - x1) + 12, h: Math.abs(y2 - y1) + 12 };
      }
      if (ann.type === 'pen' && ann.points && ann.points.length) {
        let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
        ann.points.forEach(([nx, ny]) => {
          const px = nx * W, py = ny * H;
          if (px < minX) minX = px; if (py < minY) minY = py;
          if (px > maxX) maxX = px; if (py > maxY) maxY = py;
        });
        return { x: minX - 6, y: minY - 6, w: Math.max(16, maxX - minX + 12), h: Math.max(16, maxY - minY + 12) };
      }
      return {
        x: (ann.nx || 0) * W,
        y: (ann.ny || 0) * H,
        w: Math.max(18, (ann.nw || 0.12) * W),
        h: Math.max(18, (ann.nh || 0.05) * H),
      };
    }

    function drawSingleAnn(ctx, ann, W, H, ptToPx) {
      ctx.save();
      const t = ann.type;
      if (t === 'whiteout' || t === 'redact') {
        ctx.fillStyle = ann.color || (t === 'redact' ? '#000000' : '#ffffff');
        ctx.fillRect(ann.nx * W, ann.ny * H, ann.nw * W, ann.nh * H);
        if (t === 'whiteout') {
          ctx.strokeStyle = 'rgba(148,163,184,0.45)';
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1;
          ctx.strokeRect(ann.nx * W, ann.ny * H, ann.nw * W, ann.nh * H);
        }
      } else if (t === 'highlight') {
        ctx.globalAlpha = ann.opacity || 0.38;
        ctx.fillStyle = ann.color || '#fde047';
        ctx.fillRect(ann.nx * W, ann.ny * H, ann.nw * W, ann.nh * H);
      } else if (t === 'check' || t === 'cross') {
        const x = ann.nx * W, y = ann.ny * H, w = (ann.nw || 0.032) * W, h = (ann.nh || 0.024) * H;
        ctx.strokeStyle = ann.color || (t === 'check' ? '#16a34a' : '#dc2626');
        ctx.lineWidth = Math.max(2, (ann.strokeWidth || 2.8) * ptToPx);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        if (t === 'check') {
          ctx.moveTo(x + w * 0.14, y + h * 0.54);
          ctx.lineTo(x + w * 0.42, y + h * 0.84);
          ctx.lineTo(x + w * 0.88, y + h * 0.18);
        } else {
          ctx.moveTo(x + w * 0.18, y + h * 0.18); ctx.lineTo(x + w * 0.82, y + h * 0.82);
          ctx.moveTo(x + w * 0.82, y + h * 0.18); ctx.lineTo(x + w * 0.18, y + h * 0.82);
        }
        ctx.stroke();
      } else if (t === 'note') {
        const x = ann.nx * W, y = ann.ny * H, w = Math.max(90, (ann.nw || 0.24) * W), h = Math.max(46, (ann.nh || 0.11) * H);
        ctx.fillStyle = ann.bgColor || '#fef08a';
        ctx.strokeStyle = ann.color || '#ca8a04';
        ctx.lineWidth = Math.max(1.2, 1.4 * ptToPx);
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        const fpx = Math.max(9, (ann.fontSize || 10) * ptToPx);
        ctx.font = `${fpx}px sans-serif`;
        ctx.fillStyle = '#1f2937';
        ctx.textBaseline = 'top';
        const words = String(ann.text || '').split(/\s+/);
        let line = '', ly = y + 6 * ptToPx;
        const maxW = w - 12 * ptToPx;
        words.forEach(wd => {
          const test = line ? (line + ' ' + wd) : wd;
          if (ctx.measureText(test).width > maxW && line) {
            if (ly + fpx < y + h - 4) ctx.fillText(line, x + 6 * ptToPx, ly);
            line = wd; ly += fpx * 1.3;
          } else line = test;
        });
        if (line && ly + fpx < y + h - 2) ctx.fillText(line, x + 6 * ptToPx, ly);
      } else if (t === 'rect' || t === 'ellipse') {
        const x = ann.nx * W, y = ann.ny * H, w = ann.nw * W, h = ann.nh * H;
        ctx.strokeStyle = ann.color || '#2563eb';
        ctx.lineWidth = Math.max(1, (ann.strokeWidth || 2) * ptToPx);
        ctx.beginPath();
        if (t === 'rect') ctx.rect(x, y, w, h);
        else ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
        if (ann.filled) {
          ctx.save();
          ctx.globalAlpha = ann.fillOpacity || 0.25;
          ctx.fillStyle = ann.fillColor || ann.color || '#2563eb';
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (t === 'line' || t === 'arrow') {
        const x1 = ann.nx1 * W, y1 = ann.ny1 * H, x2 = ann.nx2 * W, y2 = ann.ny2 * H;
        const sw = Math.max(1.5, (ann.strokeWidth || 2.5) * ptToPx);
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.fillStyle = ann.color || '#dc2626';
        ctx.lineWidth = sw; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        if (t === 'arrow') {
          const ang = Math.atan2(y2 - y1, x2 - x1);
          const hl = Math.max(12, sw * 4.2);
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - hl * Math.cos(ang - 0.45), y2 - hl * Math.sin(ang - 0.45));
          ctx.lineTo(x2 - hl * Math.cos(ang + 0.45), y2 - hl * Math.sin(ang + 0.45));
          ctx.closePath(); ctx.fill();
        }
      } else if (t === 'pen' && ann.points && ann.points.length > 1) {
        ctx.strokeStyle = ann.color || '#1d4ed8';
        ctx.lineWidth = Math.max(1.5, (ann.strokeWidth || 2.5) * ptToPx);
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        ann.points.forEach(([nx, ny], i) => {
          if (i === 0) ctx.moveTo(nx * W, ny * H);
          else ctx.lineTo(nx * W, ny * H);
        });
        ctx.stroke();
      } else if (t === 'text') {
        const x = ann.nx * W, y = ann.ny * H;
        const fpx = Math.max(8, (ann.fontSize || 14) * ptToPx);
        const famMap = { sans: 'sans-serif', serif: 'Georgia, serif', mono: 'monospace' };
        ctx.font = `${ann.italic ? 'italic ' : ''}${ann.bold ? 'bold ' : ''}${fpx}px ${famMap[ann.family] || 'sans-serif'}`;
        const lines = String(ann.text || '').split('\n');
        let maxW = 40;
        lines.forEach(ln => { maxW = Math.max(maxW, ctx.measureText(ln).width); });
        const boxW = Math.max(maxW + 12, (ann.nw || 0) * W);
        const boxH = Math.max(lines.length * fpx * 1.32 + 8, (ann.nh || 0) * H);
        ann.nw = boxW / W;
        ann.nh = boxH / H;
        if (ann.bgColor && ann.bgColor !== 'transparent') {
          ctx.fillStyle = ann.bgColor;
          ctx.fillRect(x, y, boxW, boxH);
        }
        ctx.fillStyle = ann.color || '#111827';
        ctx.textBaseline = 'top';
        lines.forEach((ln, idx) => ctx.fillText(ln, x + 4, y + 4 + idx * fpx * 1.32));
      } else if (t === 'image' || t === 'signature' || t === 'stamp') {
        const im = getCachedImg(ann.dataUrl, () => renderOverlay());
        if (im) ctx.drawImage(im, ann.nx * W, ann.ny * H, ann.nw * W, ann.nh * H);
      }
      ctx.restore();
    }

    function renderOverlay(previewAnn = null) {
      const pg = curPage();
      const W = overlayCanvas.width, H = overlayCanvas.height;
      overlayCtx.clearRect(0, 0, W, H);
      if (!pg) return;
      const eff = getPageEffectivePt(pg);
      const ptToPx = W / Math.max(1, eff.w);

      // Search hit highlights on current page (when unrotated source matches)
      if (!pg.blank && pg.rot === 0 && doc.searchResults.length) {
        const pgHits = doc.searchResults.find(r => r.page === pg.src);
        if (pgHits && pgHits.boxes) {
          const activeHit = doc.searchFlat[doc.searchActiveFlat];
          pgHits.boxes.forEach((bx, bi) => {
            const isCur = activeHit && activeHit.pageIdx === doc.curPageIdx && activeHit.boxIdx === bi;
            overlayCtx.save();
            overlayCtx.fillStyle = isCur ? 'rgba(249, 115, 22, 0.45)' : 'rgba(250, 204, 21, 0.36)';
            overlayCtx.fillRect(bx.nx * W, bx.ny * H, bx.nw * W, bx.nh * H);
            if (isCur) {
              overlayCtx.strokeStyle = '#ea580c';
              overlayCtx.lineWidth = 2;
              overlayCtx.strokeRect(bx.nx * W, bx.ny * H, bx.nw * W, bx.nh * H);
            }
            overlayCtx.restore();
          });
        }
      }

      // Draw annotations
      pg.annotations.forEach(ann => drawSingleAnn(overlayCtx, ann, W, H, ptToPx));
      if (previewAnn) drawSingleAnn(overlayCtx, previewAnn, W, H, ptToPx);

      // Live Watermark preview
      if (b.querySelector('.pdf-wm-en').checked) {
        const wmTxt = b.querySelector('.pdf-wm-text').value.trim();
        if (wmTxt) {
          overlayCtx.save();
          overlayCtx.translate(W / 2, H / 2);
          overlayCtx.rotate(-((Number(b.querySelector('.pdf-wm-angle').value) || 40) * Math.PI) / 180);
          overlayCtx.globalAlpha = (Number(b.querySelector('.pdf-wm-op').value) || 18) / 100;
          overlayCtx.fillStyle = b.querySelector('.pdf-wm-color').value || '#dc2626';
          const wmPx = Math.max(18, (Number(b.querySelector('.pdf-wm-size').value) || 54) * ptToPx);
          overlayCtx.font = `900 ${wmPx}px sans-serif`;
          overlayCtx.textAlign = 'center'; overlayCtx.textBaseline = 'middle';
          overlayCtx.fillText(wmTxt, 0, 0);
          overlayCtx.restore();
        }
      }

      // Live Header & Footer preview
      if (b.querySelector('.pdf-hf-en').checked && !(b.querySelector('.pdf-hf-skip1').checked && doc.curPageIdx === 0)) {
        const mx = 28 * ptToPx;
        const fpx = Math.max(9, 9 * ptToPx);
        const rep = (s) => String(s || '').trim().replace('{n}', String(doc.curPageIdx + 1)).replace('{total}', String(doc.pages.length));
        const hl = rep(b.querySelector('.pdf-hf-hl').value);
        const hr = rep(b.querySelector('.pdf-hf-hr').value);
        const fl = rep(b.querySelector('.pdf-hf-fl').value);
        const fr = rep(b.querySelector('.pdf-hf-fr').value);
        overlayCtx.save();
        overlayCtx.fillStyle = '#475569';
        overlayCtx.font = `${fpx}px sans-serif`;
        if (hl) { overlayCtx.textAlign = 'left'; overlayCtx.fillText(hl, mx, 20 * ptToPx); }
        if (hr) { overlayCtx.textAlign = 'right'; overlayCtx.fillText(hr, W - mx, 20 * ptToPx); }
        if (fl) { overlayCtx.textAlign = 'left'; overlayCtx.fillText(fl, mx, H - 16 * ptToPx); }
        if (fr) { overlayCtx.textAlign = 'right'; overlayCtx.fillText(fr, W - mx, H - 16 * ptToPx); }
        overlayCtx.restore();
      }

      // Live Page Number preview
      if (b.querySelector('.pdf-pn-en').checked) {
        const skip1 = b.querySelector('.pdf-pn-skip1').checked;
        if (!(skip1 && doc.curPageIdx === 0)) {
          const startN = Math.max(1, parseInt(b.querySelector('.pdf-pn-start').value, 10) || 1);
          const totalN = Math.max(1, doc.pages.length + startN - 1 - (skip1 ? 1 : 0));
          const curN = startN + doc.curPageIdx - (skip1 ? 1 : 0);
          const fmt = b.querySelector('.pdf-pn-fmt').value || '{n} / {total}';
          const lbl = fmt.replace('{n}', String(curN)).replace('{total}', String(totalN));
          const pos = b.querySelector('.pdf-pn-pos').value;
          overlayCtx.save();
          overlayCtx.fillStyle = '#475569';
          overlayCtx.font = `${Math.max(10, 10 * ptToPx)}px sans-serif`;
          const mx = 28 * ptToPx, my = 22 * ptToPx;
          const y = pos.startsWith('top') ? my : H - my;
          let x = W / 2;
          overlayCtx.textAlign = 'center';
          if (pos.endsWith('left')) { x = mx; overlayCtx.textAlign = 'left'; }
          else if (pos.endsWith('right')) { x = W - mx; overlayCtx.textAlign = 'right'; }
          overlayCtx.fillText(lbl, x, y);
          overlayCtx.restore();
        }
      }

      // Selection bounding box + resize handle
      if (doc.selectedAnnId) {
        const sel = pg.annotations.find(a => a.id === doc.selectedAnnId);
        if (sel) {
          const box = getAnnBoundsPx(sel, W, H);
          overlayCtx.save();
          overlayCtx.strokeStyle = '#2563eb';
          overlayCtx.lineWidth = 2;
          overlayCtx.setLineDash([6, 4]);
          overlayCtx.strokeRect(box.x, box.y, box.w, box.h);
          overlayCtx.setLineDash([]);
          if (!['pen', 'line', 'arrow'].includes(sel.type)) {
            overlayCtx.fillStyle = '#2563eb';
            overlayCtx.fillRect(box.x + box.w - 7, box.y + box.h - 7, 14, 14);
            overlayCtx.strokeStyle = '#ffffff';
            overlayCtx.lineWidth = 2;
            overlayCtx.strokeRect(box.x + box.w - 7, box.y + box.h - 7, 14, 14);
          }
          overlayCtx.restore();
        }
      }
    }

    // Live overlay refresh when Optimize inputs change
    ['.pdf-wm-en', '.pdf-wm-text', '.pdf-wm-color', '.pdf-wm-op', '.pdf-wm-size', '.pdf-wm-angle',
     '.pdf-hf-en', '.pdf-hf-hl', '.pdf-hf-hr', '.pdf-hf-fl', '.pdf-hf-fr', '.pdf-hf-skip1',
     '.pdf-pn-en', '.pdf-pn-pos', '.pdf-pn-fmt', '.pdf-pn-start', '.pdf-pn-skip1'].forEach(sel => {
      const el = b.querySelector(sel);
      if (el) {
        el.addEventListener('input', () => {
          if (sel === '.pdf-wm-op') b.querySelector('.pdf-wm-opval').textContent = el.value + '%';
          renderOverlay();
        });
        el.addEventListener('change', () => { markDirty(); renderOverlay(); });
      }
    });

    // Security mode toggle
    const secModeSel = b.querySelector('.pdf-sec-mode');
    const secPwBox = b.querySelector('.pdf-sec-pw-box');
    secModeSel.onchange = () => {
      secPwBox.style.display = secModeSel.value === 'protect' ? 'flex' : 'none';
      markDirty();
    };

    // Canvas pointer interaction
    function canvasNormPt(ev) {
      const r = overlayCanvas.getBoundingClientRect();
      return {
        nx: Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))),
        ny: Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height))),
        px: ((ev.clientX - r.left) / Math.max(1, r.width)) * overlayCanvas.width,
        py: ((ev.clientY - r.top) / Math.max(1, r.height)) * overlayCanvas.height,
      };
    }

    function hitTestAnn(px, py) {
      const pg = curPage();
      if (!pg) return null;
      const W = overlayCanvas.width, H = overlayCanvas.height;
      for (let i = pg.annotations.length - 1; i >= 0; i--) {
        const ann = pg.annotations[i];
        const box = getAnnBoundsPx(ann, W, H);
        if (px >= box.x - 4 && px <= box.x + box.w + 4 && py >= box.y - 4 && py <= box.y + box.h + 4) {
          const onResize = !['pen', 'line', 'arrow'].includes(ann.type)
            && px >= box.x + box.w - 14 && py >= box.y + box.h - 14;
          return { ann, onResize };
        }
      }
      return null;
    }

    // Text Box & Sticky Note Modal
    const textModal = b.querySelector('.pdf-text-modal');
    function openTextModal(nx, ny, existingAnn = null, kind = 'text') {
      toolState.pendingTextPos = { nx, ny };
      toolState.pendingTextKind = existingAnn ? existingAnn.type : kind;
      toolState.editingAnnId = existingAnn ? existingAnn.id : null;
      const isNote = toolState.pendingTextKind === 'note';
      b.querySelector('.pdf-tm-title').textContent = isNote
        ? '💬 ' + pdfT('Sticky Note / Comment', 'Post-it / Commentaire', 'Nota adhesiva')
        : '🔤 ' + pdfT('Insert / Edit Text', 'Insérer / Modifier du texte', 'Insertar / Editar texto');
      b.querySelector('.pdf-tm-fontrow').style.display = isNote ? 'none' : 'grid';
      b.querySelector('.pdf-tm-stylerow').style.display = isNote ? 'none' : 'flex';
      b.querySelector('.pdf-tm-text').value = existingAnn ? existingAnn.text : '';
      b.querySelector('.pdf-tm-fam').value = existingAnn ? (existingAnn.family || 'sans') : 'sans';
      b.querySelector('.pdf-tm-size').value = existingAnn ? (existingAnn.fontSize || 14) : (Number(optSize.value) || 14);
      b.querySelector('.pdf-tm-bold').checked = existingAnn ? !!existingAnn.bold : false;
      b.querySelector('.pdf-tm-italic').checked = existingAnn ? !!existingAnn.italic : false;
      b.querySelector('.pdf-tm-color').value = existingAnn ? (existingAnn.color || '#111827') : (optColor.value || '#111827');
      b.querySelector('.pdf-tm-bg').checked = existingAnn ? (existingAnn.bgColor === '#ffffff') : false;
      textModal.classList.add('open');
      setTimeout(() => b.querySelector('.pdf-tm-text').focus(), 40);
    }
    b.querySelector('.pdf-tm-cancel').onclick = () => textModal.classList.remove('open');
    b.querySelector('.pdf-tm-ok').onclick = () => {
      const txt = b.querySelector('.pdf-tm-text').value.trim();
      textModal.classList.remove('open');
      const pg = curPage();
      if (!pg || !txt) return;
      const isNote = toolState.pendingTextKind === 'note';
      const fields = isNote
        ? { text: txt, color: '#ca8a04', bgColor: '#fef08a', fontSize: 10 }
        : {
          text: txt,
          family: b.querySelector('.pdf-tm-fam').value,
          fontSize: Math.max(6, Math.min(96, Number(b.querySelector('.pdf-tm-size').value) || 14)),
          bold: b.querySelector('.pdf-tm-bold').checked,
          italic: b.querySelector('.pdf-tm-italic').checked,
          color: b.querySelector('.pdf-tm-color').value || '#111827',
          bgColor: b.querySelector('.pdf-tm-bg').checked ? '#ffffff' : 'transparent',
        };
      if (toolState.editingAnnId) {
        const target = pg.annotations.find(a => a.id === toolState.editingAnnId);
        if (target) Object.assign(target, fields, isNote ? {} : { nw: 0, nh: 0 });
      } else if (toolState.pendingTextPos) {
        const ann = Object.assign({
          id: 'a' + (doc.nextId++),
          type: isNote ? 'note' : 'text',
          nx: toolState.pendingTextPos.nx,
          ny: toolState.pendingTextPos.ny,
          nw: isNote ? 0.25 : 0,
          nh: isNote ? 0.11 : 0,
        }, fields);
        pg.annotations.push(ann);
        doc.selectedAnnId = ann.id;
      }
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
    };

    overlayCanvas.addEventListener('dblclick', (e) => {
      if (!curPage()) return;
      const pt = canvasNormPt(e);
      const hit = hitTestAnn(pt.px, pt.py);
      if (hit && (hit.ann.type === 'text' || hit.ann.type === 'note')) {
        openTextModal(hit.ann.nx, hit.ann.ny, hit.ann, hit.ann.type);
      }
    });

    overlayCanvas.addEventListener('pointerdown', (e) => {
      const pg = curPage();
      if (!pg) return;
      const pt = canvasNormPt(e);
      if (toolState.tool === 'text' || toolState.tool === 'note') {
        openTextModal(pt.nx, pt.ny, null, toolState.tool);
        return;
      }
      if (toolState.tool === 'check' || toolState.tool === 'cross') {
        const ann = {
          id: 'a' + (doc.nextId++),
          type: toolState.tool,
          color: optColor.value || (toolState.tool === 'check' ? '#16a34a' : '#dc2626'),
          strokeWidth: Math.max(2, Math.min(10, Number(optSize.value) || 2.8)),
          nx: Math.max(0, pt.nx - 0.016),
          ny: Math.max(0, pt.ny - 0.012),
          nw: 0.032,
          nh: 0.024,
        };
        pg.annotations.push(ann);
        doc.selectedAnnId = ann.id;
        pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
        return;
      }
      if (toolState.tool === 'select') {
        const hit = hitTestAnn(pt.px, pt.py);
        if (!hit) {
          doc.selectedAnnId = null;
          syncUndoRedoButtons(); renderOverlay(); renderAnnList();
          return;
        }
        doc.selectedAnnId = hit.ann.id;
        if (hit.ann.color) optColor.value = hit.ann.color;
        if (hit.ann.fontSize) optSize.value = String(hit.ann.fontSize);
        else if (hit.ann.strokeWidth) optSize.value = String(hit.ann.strokeWidth);
        toolState.drawing = true;
        toolState.dragMode = hit.onResize ? 'resize' : 'move';
        toolState.startX = pt.nx; toolState.startY = pt.ny;
        toolState.origAnn = JSON.parse(JSON.stringify(hit.ann));
        overlayCanvas.setPointerCapture(e.pointerId);
        syncUndoRedoButtons(); renderOverlay(); renderAnnList();
        return;
      }

      toolState.drawing = true;
      toolState.dragMode = 'create';
      toolState.startX = pt.nx; toolState.startY = pt.ny;
      toolState.curX = pt.nx; toolState.curY = pt.ny;
      toolState.penPoints = [[pt.nx, pt.ny]];
      overlayCanvas.setPointerCapture(e.pointerId);
    });

    function buildPreviewAnn() {
      const t = toolState.tool;
      const x0 = Math.min(toolState.startX, toolState.curX);
      const y0 = Math.min(toolState.startY, toolState.curY);
      const w = Math.abs(toolState.curX - toolState.startX);
      const h = Math.abs(toolState.curY - toolState.startY);
      const sw = Math.max(1, Math.min(20, Number(optSize.value) || 2.5));
      if (t === 'pen') return { type: 'pen', color: optColor.value, strokeWidth: sw, points: toolState.penPoints.slice() };
      if (t === 'line' || t === 'arrow') return { type: t, color: optColor.value, strokeWidth: sw, nx1: toolState.startX, ny1: toolState.startY, nx2: toolState.curX, ny2: toolState.curY };
      if (t === 'whiteout' || t === 'redact' || t === 'highlight') return { type: t, color: optColor.value, opacity: t === 'highlight' ? 0.38 : 1.0, nx: x0, ny: y0, nw: w, nh: h };
      if (t === 'rect' || t === 'ellipse') return { type: t, color: optColor.value, fillColor: optColor.value, filled: optFill.checked, fillOpacity: 0.25, strokeWidth: sw, nx: x0, ny: y0, nw: w, nh: h };
      return null;
    }

    overlayCanvas.addEventListener('pointermove', (e) => {
      if (!toolState.drawing || !curPage()) return;
      const pt = canvasNormPt(e);
      if (toolState.dragMode === 'move' || toolState.dragMode === 'resize') {
        const ann = curPage().annotations.find(a => a.id === doc.selectedAnnId);
        if (!ann || !toolState.origAnn) return;
        const dx = pt.nx - toolState.startX;
        const dy = pt.ny - toolState.startY;
        if (toolState.dragMode === 'move') {
          if (ann.type === 'line' || ann.type === 'arrow') {
            ann.nx1 = toolState.origAnn.nx1 + dx; ann.ny1 = toolState.origAnn.ny1 + dy;
            ann.nx2 = toolState.origAnn.nx2 + dx; ann.ny2 = toolState.origAnn.ny2 + dy;
          } else if (ann.type === 'pen') {
            ann.points = toolState.origAnn.points.map(([x, y]) => [x + dx, y + dy]);
          } else {
            ann.nx = Math.max(0, Math.min(0.98, toolState.origAnn.nx + dx));
            ann.ny = Math.max(0, Math.min(0.98, toolState.origAnn.ny + dy));
          }
        } else {
          ann.nw = Math.max(0.02, Math.min(1 - ann.nx, toolState.origAnn.nw + dx));
          ann.nh = Math.max(0.02, Math.min(1 - ann.ny, toolState.origAnn.nh + dy));
        }
        renderOverlay();
        return;
      }

      toolState.curX = pt.nx; toolState.curY = pt.ny;
      if (toolState.tool === 'pen') {
        const last = toolState.penPoints[toolState.penPoints.length - 1];
        if (!last || Math.hypot(pt.nx - last[0], pt.ny - last[1]) > 0.0025) {
          toolState.penPoints.push([pt.nx, pt.ny]);
        }
      }
      renderOverlay(buildPreviewAnn());
    });

    overlayCanvas.addEventListener('pointerup', () => {
      if (!toolState.drawing) return;
      const mode = toolState.dragMode;
      toolState.drawing = false; toolState.dragMode = null;
      const pg = curPage();
      if (!pg) return;

      if (mode === 'move' || mode === 'resize') {
        pushHistory(); markDirty(); renderOverlay();
        return;
      }

      const ann = buildPreviewAnn();
      if (!ann) return;
      const valid = ann.type === 'pen'
        ? (ann.points.length >= 2)
        : ((ann.type === 'line' || ann.type === 'arrow')
          ? Math.hypot(ann.nx2 - ann.nx1, ann.ny2 - ann.ny1) > 0.008
          : ((ann.nw || 0) > 0.008 && (ann.nh || 0) > 0.008));

      if (valid) {
        ann.id = 'a' + (doc.nextId++);
        pg.annotations.push(ann);
        doc.selectedAnnId = ann.id;
        pushHistory(); markDirty(); renderAnnList(); renderPagesRail();
      }
      renderOverlay();
    });

    // Annotations list panel + duplicate/delete
    function duplicateSelectedAnnotation() {
      const pg = curPage();
      if (!pg || !doc.selectedAnnId) return;
      const src = pg.annotations.find(a => a.id === doc.selectedAnnId);
      if (!src) return;
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = 'a' + (doc.nextId++);
      if (copy.type === 'line' || copy.type === 'arrow') {
        copy.nx1 += 0.02; copy.ny1 += 0.02; copy.nx2 += 0.02; copy.ny2 += 0.02;
      } else if (copy.type === 'pen' && copy.points) {
        copy.points = copy.points.map(([x, y]) => [x + 0.02, y + 0.02]);
      } else {
        copy.nx = Math.min(0.92, (copy.nx || 0) + 0.025);
        copy.ny = Math.min(0.92, (copy.ny || 0) + 0.025);
      }
      pg.annotations.push(copy);
      doc.selectedAnnId = copy.id;
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
    }

    function deleteSelectedAnnotation() {
      const pg = curPage();
      if (!pg || !doc.selectedAnnId) return;
      pg.annotations = pg.annotations.filter(a => a.id !== doc.selectedAnnId);
      doc.selectedAnnId = null;
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
    }

    function renderAnnList() {
      const pg = curPage();
      annListEl.innerHTML = '';
      if (!pg || !pg.annotations.length) {
        annListEl.innerHTML = `<div style="font-size:.73rem;color:var(--win-muted);text-align:center;padding:6px">${escHtml(pdfT('No annotations on this page', 'Aucune annotation sur cette page', 'Sin anotaciones'))}</div>`;
        return;
      }
      const icons = { text: '🔤', note: '💬', check: '✓', cross: '✗', whiteout: '⬜', redact: '⬛', highlight: '🖍️', pen: '✏️', line: '📏', arrow: '➡️', rect: '▭', ellipse: '◯', signature: '✍️', stamp: '🔖', image: '🖼️' };
      pg.annotations.forEach((ann, idx) => {
        const row = document.createElement('div');
        row.className = 'pdf-ann-item' + (ann.id === doc.selectedAnnId ? ' active' : '');
        const label = ann.text ? ann.text.slice(0, 22) : `${ann.type} #${idx + 1}`;
        row.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${icons[ann.type] || '📌'} ${escHtml(label)}</span><div style="display:flex;gap:2px"><button type="button" class="cmd-btn pdf-ai-dup" style="padding:1px 4px;font-size:.68rem" title="Dupliquer">⧉</button><button type="button" class="cmd-btn danger-txt pdf-ai-del" style="padding:1px 5px;font-size:.68rem">✕</button></div>`;
        row.onclick = () => {
          doc.selectedAnnId = ann.id;
          selectTool('select');
          renderOverlay(); renderAnnList(); syncUndoRedoButtons();
        };
        row.querySelector('.pdf-ai-dup').onclick = (ev) => {
          ev.stopPropagation(); doc.selectedAnnId = ann.id; duplicateSelectedAnnotation();
        };
        row.querySelector('.pdf-ai-del').onclick = (ev) => {
          ev.stopPropagation();
          pg.annotations = pg.annotations.filter(a => a.id !== ann.id);
          if (doc.selectedAnnId === ann.id) doc.selectedAnnId = null;
          pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
        };
        annListEl.appendChild(row);
      });
    }

    b.querySelector('.pdf-act-dup-ann').onclick = duplicateSelectedAnnotation;
    b.querySelector('.pdf-act-del-ann').onclick = deleteSelectedAnnotation;
    b.querySelector('.pdf-btn-clear-anns').onclick = () => {
      const pg = curPage();
      if (!pg || !pg.annotations.length) return;
      pg.annotations = []; doc.selectedAnnId = null;
      pushHistory(); markDirty(); renderOverlay(); renderAnnList(); renderPagesRail();
    };

    // Left Pages Rail (with Drag & Drop Reordering + Search Hit Badges)
    function isSafePdfThumb(u) {
      return typeof u === 'string' && /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(u.trim());
    }

    function updatePagesRailActive() {
      pagesListEl.querySelectorAll('.pdf-thumb-card').forEach((c, i) => c.classList.toggle('active', i === doc.curPageIdx));
    }

    function renderPagesRail() {
      pagesListEl.innerHTML = '';
      const frag = document.createDocumentFragment();
      doc.pages.forEach((pg, idx) => {
        const card = document.createElement('div');
        card.className = 'pdf-thumb-card' + (idx === doc.curPageIdx ? ' active' : '');
        card.draggable = true;
        const thumbHtml = pg.blank || !isSafePdfThumb(pg.thumb)
          ? `<div class="pdf-thumb-blank">${escHtml(pdfT('Blank Page', 'Page vierge', 'En blanco'))}</div>`
          : `<img class="pdf-thumb-img" src="${escHtml(pg.thumb)}" style="transform:rotate(${Number(pg.rot) || 0}deg)" alt="">`;
        const annBadge = pg.annotations.length ? `<span class="pdf-thumb-badge">✎ ${pg.annotations.length}</span>` : '';
        const hitRec = (!pg.blank && doc.searchResults.length) ? doc.searchResults.find(r => r.page === pg.src) : null;
        const hitBadge = hitRec ? `<span class="pdf-thumb-hit">🔍 ${hitRec.count}</span>` : '';
        card.innerHTML = `${thumbHtml}<div class="pdf-thumb-foot"><span>#${idx + 1}${pg.rot ? ` (${Number(pg.rot) || 0}°)` : ''}</span><span style="display:flex;gap:3px">${hitBadge}${annBadge}</span></div>`;
        card.onclick = () => {
          doc.curPageIdx = idx;
          doc.selectedAnnId = null;
          updatePagesRailActive(); renderCurrentPage(); renderAnnList();
        };
        card.ondragstart = () => { toolState.dragThumbIdx = idx; card.style.opacity = '0.45'; };
        card.ondragend = () => { toolState.dragThumbIdx = null; card.style.opacity = '1'; pagesListEl.querySelectorAll('.drag-target').forEach(x => x.classList.remove('drag-target')); };
        card.ondragover = (e) => { e.preventDefault(); card.classList.add('drag-target'); };
        card.ondragleave = () => card.classList.remove('drag-target');
        card.ondrop = (e) => {
          e.preventDefault();
          card.classList.remove('drag-target');
          if (toolState.dragThumbIdx === null || toolState.dragThumbIdx === idx) return;
          const [moved] = doc.pages.splice(toolState.dragThumbIdx, 1);
          doc.pages.splice(idx, 0, moved);
          doc.curPageIdx = idx;
          pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage(); renderAnnList();
        };
        frag.appendChild(card);
      });
      pagesListEl.appendChild(frag);
      pgCountEl.textContent = String(doc.pages.length);
    }

    // Page operations
    b.querySelector('.pdf-pg-add').onclick = () => {
      if (!doc.loaded) return;
      const ref = curPage() || { w: 595, h: 842 };
      const blank = { id: 'p' + (doc.nextId++), src: -1, blank: true, w: ref.w, h: ref.h, rot: 0, thumb: '', annotations: [] };
      doc.pages.splice(doc.curPageIdx + 1, 0, blank);
      doc.curPageIdx++;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage(); renderAnnList();
    };
    b.querySelector('.pdf-pg-dup').onclick = () => {
      closeAllDrops();
      const pg = curPage();
      if (!pg) return;
      const copy = JSON.parse(JSON.stringify(pg));
      copy.id = 'p' + (doc.nextId++);
      copy.annotations.forEach(a => { a.id = 'a' + (doc.nextId++); });
      doc.pages.splice(doc.curPageIdx + 1, 0, copy);
      doc.curPageIdx++;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage(); renderAnnList();
    };
    b.querySelector('.pdf-pg-rotl').onclick = () => {
      const pg = curPage();
      if (!pg) return;
      pg.rot = (pg.rot + 270) % 360;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage();
    };
    b.querySelector('.pdf-pg-rotr').onclick = () => {
      const pg = curPage();
      if (!pg) return;
      pg.rot = (pg.rot + 90) % 360;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage();
    };
    b.querySelector('.pdf-pg-rotall').onclick = () => {
      closeAllDrops();
      if (!doc.loaded || !doc.pages.length) return;
      doc.pages.forEach(p => { p.rot = (p.rot + 90) % 360; });
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage();
      showToast(pdfT('All pages rotated +90°!', 'Toutes les pages pivotées de +90° !', '¡Todas las páginas rotadas +90°!'), 'ok');
    };
    b.querySelector('.pdf-pg-reverse').onclick = () => {
      closeAllDrops();
      if (!doc.loaded || doc.pages.length < 2) return;
      doc.pages.reverse();
      doc.curPageIdx = doc.pages.length - 1 - doc.curPageIdx;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage(); renderAnnList();
      showToast(pdfT('Page order reversed!', 'Ordre des pages inversé !', '¡Orden invertido!'), 'ok');
    };
    b.querySelector('.pdf-pg-extract').onclick = async () => {
      closeAllDrops();
      if (!doc.loaded) return;
      const pageNum = doc.curPageIdx + 1;
      const base = (doc.name || 'page').replace(/\.pdf$/i, '');
      const dstShare = (doc.share && doc.share !== '__temp__') ? doc.share : 'home';
      setLoading(true, pdfT('Extracting page…', 'Extraction de la page…', 'Extrayendo página…'));
      try {
        const res = await pdfApiCall('split', {
          src_share: doc.share, src_rel: doc.rel, dst_share: dstShare, dst_dir: 'Documents',
          base_name: base, ranges: String(pageNum), password: doc.password,
        });
        if (!res.ok) { showAjaxError(res.error || 'Extract failed'); return; }
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        showToast(`📄 ${(res.files && res.files[0]) || 'page.pdf'} → Documents/`, 'ok');
      } finally {
        setLoading(false);
      }
    };
    b.querySelector('.pdf-pg-up').onclick = () => {
      closeAllDrops();
      if (doc.curPageIdx <= 0) return;
      const t = doc.pages[doc.curPageIdx];
      doc.pages[doc.curPageIdx] = doc.pages[doc.curPageIdx - 1];
      doc.pages[doc.curPageIdx - 1] = t;
      doc.curPageIdx--;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage();
    };
    b.querySelector('.pdf-pg-down').onclick = () => {
      closeAllDrops();
      if (doc.curPageIdx >= doc.pages.length - 1) return;
      const t = doc.pages[doc.curPageIdx];
      doc.pages[doc.curPageIdx] = doc.pages[doc.curPageIdx + 1];
      doc.pages[doc.curPageIdx + 1] = t;
      doc.curPageIdx++;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage();
    };
    b.querySelector('.pdf-pg-del').onclick = () => {
      closeAllDrops();
      if (doc.pages.length <= 1) {
        showToast(pdfT('A PDF must contain at least one page.', 'Un PDF doit contenir au moins une page.', 'Un PDF debe tener al menos una página.'), 'warn');
        return;
      }
      doc.pages.splice(doc.curPageIdx, 1);
      doc.curPageIdx = Math.max(0, Math.min(doc.pages.length - 1, doc.curPageIdx));
      doc.selectedAnnId = null;
      pushHistory(); markDirty(); renderPagesRail(); renderCurrentPage(); renderAnnList();
    };

    // Navigation & Zoom (including Page Jump & Ctrl+Wheel)
    function goToPage(idx) {
      if (!doc.pages.length) return;
      doc.curPageIdx = Math.max(0, Math.min(doc.pages.length - 1, idx));
      doc.selectedAnnId = null;
      updatePagesRailActive();
      renderCurrentPage();
      renderAnnList();
    }
    b.querySelector('.pdf-nav-prev').onclick = () => { if (doc.curPageIdx > 0) goToPage(doc.curPageIdx - 1); };
    b.querySelector('.pdf-nav-next').onclick = () => { if (doc.curPageIdx < doc.pages.length - 1) goToPage(doc.curPageIdx + 1); };
    navInp.addEventListener('change', () => {
      const n = parseInt(navInp.value, 10);
      if (n >= 1 && n <= doc.pages.length) goToPage(n - 1);
      else navInp.value = String(doc.curPageIdx + 1);
    });

    function fitZoom() {
      const pg = curPage();
      if (!pg) return;
      const eff = getPageEffectivePt(pg);
      const availW = Math.max(240, viewportEl.clientWidth - 52);
      const availH = Math.max(240, viewportEl.clientHeight - 52);
      const z = Math.min(availW / (eff.w * 1.25), availH / (eff.h * 1.25), 1.6);
      doc.zoom = Math.max(0.3, Math.min(3.0, Math.round(z * 20) / 20));
      renderCurrentPage();
    }
    function fitWidth() {
      const pg = curPage();
      if (!pg) return;
      const eff = getPageEffectivePt(pg);
      const availW = Math.max(240, viewportEl.clientWidth - 52);
      const z = availW / (eff.w * 1.25);
      doc.zoom = Math.max(0.3, Math.min(3.0, Math.round(z * 20) / 20));
      renderCurrentPage();
    }
    b.querySelector('.pdf-z-in').onclick = () => { doc.zoom = Math.min(3.0, Math.round((doc.zoom + 0.15) * 20) / 20); renderCurrentPage(); };
    b.querySelector('.pdf-z-out').onclick = () => { doc.zoom = Math.max(0.3, Math.round((doc.zoom - 0.15) * 20) / 20); renderCurrentPage(); };
    b.querySelector('.pdf-z-fit').onclick = fitZoom;
    b.querySelector('.pdf-z-fitw').onclick = fitWidth;
    b.querySelector('.pdf-z-100').onclick = () => { doc.zoom = 1.0; renderCurrentPage(); };
    viewportEl.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || !doc.loaded) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      doc.zoom = Math.max(0.3, Math.min(3.0, Math.round((doc.zoom + delta) * 20) / 20));
      renderCurrentPage();
    }, { passive: false });

    // In-PDF Full-Text Search
    const searchCard = b.querySelector('.pdf-search-card');
    const searchCardCnt = b.querySelector('.pdf-search-card-cnt');
    const searchHitsEl = b.querySelector('.pdf-search-hits');
    const searchPrevBtn = b.querySelector('.pdf-search-prev');
    const searchNextBtn = b.querySelector('.pdf-search-next');

    function clearSearch() {
      doc.searchResults = [];
      doc.searchFlat = [];
      doc.searchActiveFlat = -1;
      searchStat.textContent = '';
      searchPrevBtn.disabled = true;
      searchNextBtn.disabled = true;
      searchCard.style.display = 'none';
      searchHitsEl.innerHTML = '';
      renderPagesRail();
      renderOverlay();
    }
    function jumpToSearchHit(flatIdx) {
      if (!doc.searchFlat.length) return;
      doc.searchActiveFlat = ((flatIdx % doc.searchFlat.length) + doc.searchFlat.length) % doc.searchFlat.length;
      const item = doc.searchFlat[doc.searchActiveFlat];
      searchStat.textContent = `${doc.searchActiveFlat + 1} / ${doc.searchFlat.length}`;
      if (item.pageIdx !== doc.curPageIdx) goToPage(item.pageIdx);
      else renderOverlay();
    }
    async function runPdfSearch() {
      if (!doc.loaded) return;
      const q = searchIn.value.trim();
      if (!q) { clearSearch(); return; }
      setLoading(true, pdfT('Searching PDF…', 'Recherche dans le PDF…', 'Buscando…'));
      try {
        const res = await pdfApiCall('search', { share: doc.share, rel: doc.rel, query: q, password: doc.password });
        if (!res.ok) { showAjaxError(res.error || 'Search error'); return; }
        doc.searchResults = res.pages || [];
        doc.searchFlat = [];
        doc.pages.forEach((pg, pi) => {
          if (pg.blank) return;
          const rec = doc.searchResults.find(r => r.page === pg.src);
          if (rec && rec.boxes) {
            rec.boxes.forEach((_, bi) => doc.searchFlat.push({ pageIdx: pi, boxIdx: bi }));
          }
        });
        searchPrevBtn.disabled = doc.searchFlat.length === 0;
        searchNextBtn.disabled = doc.searchFlat.length === 0;
        searchCard.style.display = doc.searchResults.length ? 'flex' : 'none';
        searchCardCnt.textContent = String(doc.searchFlat.length);
        searchHitsEl.innerHTML = doc.searchResults.map(r => {
          const pi = doc.pages.findIndex(p => !p.blank && p.src === r.page);
          return `<button type="button" class="pdf-hit-row" data-pi="${pi >= 0 ? pi : 0}"><strong>${pdfT('Page', 'Page', 'Pág.')} ${(pi >= 0 ? pi : r.page) + 1} (${r.count})</strong><small>${escHtml(r.snippet || q)}</small></button>`;
        }).join('');
        searchHitsEl.querySelectorAll('.pdf-hit-row').forEach(btn => {
          btn.onclick = () => goToPage(parseInt(btn.dataset.pi, 10));
        });
        renderPagesRail();
        if (doc.searchFlat.length) {
          jumpToSearchHit(0);
        } else {
          searchStat.textContent = pdfT('0 matches', '0 résultat', '0 resultados');
          renderOverlay();
        }
      } finally {
        setLoading(false);
      }
    }
    b.querySelector('.pdf-act-search').onclick = () => {
      searchBar.classList.toggle('open');
      if (searchBar.classList.contains('open')) searchIn.focus();
    };
    b.querySelector('.pdf-search-go').onclick = runPdfSearch;
    searchIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') runPdfSearch(); });
    searchPrevBtn.onclick = () => jumpToSearchHit(doc.searchActiveFlat - 1);
    searchNextBtn.onclick = () => jumpToSearchHit(doc.searchActiveFlat + 1);
    b.querySelector('.pdf-search-clear').onclick = () => { searchBar.classList.remove('open'); clearSearch(); };

    // Password prompt flow
    const pwModal = b.querySelector('.pdf-pw-modal');
    const pwInput = b.querySelector('.pdf-pw-input');
    let pwPendingArgs = null;
    b.querySelector('.pdf-pw-cancel').onclick = () => { pwModal.classList.remove('open'); pwPendingArgs = null; };
    b.querySelector('.pdf-pw-ok').onclick = () => {
      const pw = pwInput.value;
      pwModal.classList.remove('open');
      if (pwPendingArgs) {
        const a = pwPendingArgs; pwPendingArgs = null;
        loadFromServer(a.share, a.rel, a.name, pw);
      }
    };
    pwInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') b.querySelector('.pdf-pw-ok').click(); });

    // Load PDF from IsrBox
    async function loadFromServer(share, rel, name = '', password = '') {
      if (!(await ensureStackReady())) return;
      setLoading(true, pdfT('Opening PDF…', 'Ouverture du PDF…', 'Abriendo PDF…'));
      try {
        const info = await pdfApiCall('info', { share, rel, password });
        if (!info.ok) {
          if (String(info.error || '').includes('PASSWORD_REQUIRED')) {
            pwPendingArgs = { share, rel, name };
            pwInput.value = '';
            pwModal.classList.add('open');
            setTimeout(() => pwInput.focus(), 50);
            return;
          }
          showAjaxError(info.error || 'Failed to open PDF');
          return;
        }
        doc.loaded = true;
        doc.share = share;
        doc.rel = rel;
        doc.name = name || rel.split('/').pop() || 'document.pdf';
        doc.password = password || '';
        doc.fileSize = info.file_size || 0;
        doc.encrypted = !!info.encrypted;
        doc.pageCache.clear();
        doc.imgCache.clear();
        doc.thumbStore.clear();
        doc.assetStore.clear();
        doc.assetRev.clear();
        doc.searchResults = [];
        doc.searchFlat = [];
        doc.searchActiveFlat = -1;
        searchCard.style.display = 'none';
        searchStat.textContent = '';

        doc.pages = (info.pages || []).map(p => ({
          id: 'p' + (doc.nextId++),
          src: p.index, blank: false, w: p.width, h: p.height, rot: 0,
          thumb: p.thumb || '', annotations: [],
        }));
        doc.curPageIdx = 0;
        doc.selectedAnnId = null;
        doc.dirty = false;
        doc.history = [];
        doc.historyIdx = -1;

        const m = info.metadata || {};
        b.querySelector('.pdf-meta-title').value = m.title || '';
        b.querySelector('.pdf-meta-author').value = m.author || '';
        b.querySelector('.pdf-meta-subject').value = m.subject || '';
        b.querySelector('.pdf-meta-keywords').value = m.keywords || '';
        b.querySelector('.pdf-meta-strip').checked = false;
        b.querySelector('.pdf-meta-stats').textContent = `${info.page_count} ${pdfT('pages', 'pages', 'páginas')} • ${formatBytes(info.file_size)} • ${info.encrypted ? '🔒 ' + pdfT('Encrypted', 'Protégé', 'Protegido') : '🔓 ' + pdfT('Unprotected', 'Non protégé', 'Sin contraseña')}`;
        b.querySelector('.pdf-split-base').value = doc.name.replace(/\.pdf$/i, '') || 'split';
        b.querySelector('.pdf-text-out').value = '';
        b.querySelector('.pdf-compress-result').textContent = '';

        pushHistory();
        renderPagesRail();
        renderAnnList();
        requestAnimationFrame(fitZoom);
      } catch (err) {
        showAjaxError(String(err && err.message ? err.message : err));
      } finally {
        setLoading(false);
      }
    }

    // Import PDF from PC
    async function importLocalPdfFile(file) {
      if (!file) return;
      if (!(await ensureStackReady())) return;
      setLoading(true, pdfT('Uploading PDF…', 'Importation du PDF…', 'Importando PDF…'));
      try {
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', 'upload_temp');
        fd.append('file', file, file.name);
        const resp = await fetch('/api/pdf.php', { method: 'POST', body: fd });
        const res = await resp.json();
        if (!res.ok) { showAjaxError(res.error || 'Import failed'); return; }
        await loadFromServer(res.share, res.rel, res.name);
      } catch (err) {
        showAjaxError(String(err && err.message ? err.message : err));
      } finally {
        setLoading(false);
      }
    }

    // Drag & drop PDF into viewport
    viewportEl.addEventListener('dragover', (e) => { e.preventDefault(); viewportEl.classList.add('drag-over'); });
    viewportEl.addEventListener('dragleave', () => viewportEl.classList.remove('drag-over'));
    viewportEl.addEventListener('drop', (e) => {
      e.preventDefault();
      viewportEl.classList.remove('drag-over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && /\.pdf$/i.test(f.name)) importLocalPdfFile(f);
    });

    // Build Save Operations Payload
    function buildSaveOps() {
      return {
        pages: doc.pages.map(p => ({
          src: p.src, blank: !!p.blank, w: p.w, h: p.h, rot: p.rot || 0, annotations: p.annotations,
        })),
        watermark: {
          enabled: b.querySelector('.pdf-wm-en').checked,
          text: b.querySelector('.pdf-wm-text').value.trim(),
          color: b.querySelector('.pdf-wm-color').value || '#dc2626',
          opacity: (Number(b.querySelector('.pdf-wm-op').value) || 18) / 100,
          fontSize: Number(b.querySelector('.pdf-wm-size').value) || 54,
          angle: Number(b.querySelector('.pdf-wm-angle').value) || 40,
        },
        headerFooter: {
          enabled: b.querySelector('.pdf-hf-en').checked,
          headerLeft: b.querySelector('.pdf-hf-hl').value,
          headerRight: b.querySelector('.pdf-hf-hr').value,
          footerLeft: b.querySelector('.pdf-hf-fl').value,
          footerRight: b.querySelector('.pdf-hf-fr').value,
          skipFirst: b.querySelector('.pdf-hf-skip1').checked,
          fontSize: 9,
          color: '#475569',
        },
        pageNumbers: {
          enabled: b.querySelector('.pdf-pn-en').checked,
          position: b.querySelector('.pdf-pn-pos').value,
          format: b.querySelector('.pdf-pn-fmt').value || '{n} / {total}',
          start: Math.max(1, parseInt(b.querySelector('.pdf-pn-start').value, 10) || 1),
          skipFirst: b.querySelector('.pdf-pn-skip1').checked,
          fontSize: 10,
          color: '#475569',
        },
        metadata: {
          title: b.querySelector('.pdf-meta-title').value,
          author: b.querySelector('.pdf-meta-author').value,
          subject: b.querySelector('.pdf-meta-subject').value,
          keywords: b.querySelector('.pdf-meta-keywords').value,
        },
        stripMetadata: b.querySelector('.pdf-meta-strip').checked,
        compress: b.querySelector('.pdf-opt-compress').value || 'none',
        grayscale: b.querySelector('.pdf-opt-gray').checked,
        security: {
          mode: secModeSel.value || 'keep',
          userPassword: b.querySelector('.pdf-sec-upw').value,
          ownerPassword: b.querySelector('.pdf-sec-opw').value,
          allowPrint: b.querySelector('.pdf-perm-print').checked,
          allowCopy: b.querySelector('.pdf-perm-copy').checked,
          allowAnnotate: b.querySelector('.pdf-perm-annot').checked,
        },
      };
    }

    async function savePdfTo(dstShare, dstRel, mode = 'save') {
      if (!doc.loaded) return;
      if (!(await ensureStackReady())) return;
      setLoading(true, mode === 'print'
        ? pdfT('Preparing PDF for print…', 'Préparation de l\'impression…', 'Preparando impresión…')
        : pdfT('Saving PDF…', 'Enregistrement du PDF…', 'Guardando PDF…'));
      try {
        const ops = buildSaveOps();
        const res = await pdfApiCall('save', {
          src_share: doc.share, src_rel: doc.rel, dst_share: dstShare, dst_rel: dstRel,
          ops_json: JSON.stringify(ops), password: doc.password,
        });
        if (!res.ok) { showAjaxError(res.error || 'PDF save failed'); return; }
        if ((mode === 'download' || mode === 'print') && res.download_token) {
          const dlUrl = `/api/pdf.php?download_temp=${encodeURIComponent(res.download_token)}&name=${encodeURIComponent(doc.name || 'document.pdf')}`;
          if (mode === 'print') {
            const ifr = document.createElement('iframe');
            ifr.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
            ifr.src = dlUrl;
            document.body.appendChild(ifr);
            ifr.onload = () => {
              try { ifr.contentWindow.focus(); ifr.contentWindow.print(); } catch (_) { window.open(dlUrl, '_blank'); }
              setTimeout(() => ifr.remove(), 60000);
            };
          } else {
            const a = document.createElement('a');
            a.href = dlUrl; a.download = doc.name || 'document.pdf';
            document.body.appendChild(a); a.click(); a.remove();
            showToast(`⬇️ ${doc.name || 'document.pdf'} (${formatBytes(res.final_size)})`, 'ok');
          }
          return;
        }
        const savedInfo = res.saved_pct > 0 ? ` (−${res.saved_pct}%)` : '';
        showToast(`💾 ${dstRel.split('/').pop()} (${formatBytes(res.final_size)})${savedInfo}`, 'ok');
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        const nextPw = ops.security.mode === 'protect'
          ? (ops.security.userPassword || ops.security.ownerPassword)
          : (ops.security.mode === 'unlock' ? '' : doc.password);
        b.querySelector('.pdf-wm-en').checked = false;
        b.querySelector('.pdf-hf-en').checked = false;
        b.querySelector('.pdf-pn-en').checked = false;
        b.querySelector('.pdf-opt-gray').checked = false;
        secModeSel.value = 'keep';
        secPwBox.style.display = 'none';
        await loadFromServer(dstShare, res.saved_rel || dstRel, dstRel.split('/').pop(), nextPw);
      } catch (err) {
        showAjaxError(String(err && err.message ? err.message : err));
      } finally {
        setLoading(false);
      }
    }

    function triggerSaveAs() {
      if (!doc.loaded) return;
      const base = (doc.name || 'document.pdf').replace(/\.pdf$/i, '') + '.pdf';
      const initRel = (doc.share && doc.share !== '__temp__' && doc.rel) ? doc.rel : `Documents/${base}`;
      if (window.EditorUtils && typeof window.EditorUtils.openServerFileModal === 'function') {
        window.EditorUtils.openServerFileModal({
          mode: 'save',
          title: '💾 ' + pdfT('Save PDF to IsrBox', 'Enregistrer le PDF sur IsrBox', 'Guardar PDF'),
          initialShare: (doc.share && doc.share !== '__temp__') ? doc.share : 'home',
          initialRel: initRel, defaultExt: '.pdf',
          onConfirm: (sh, rel) => savePdfTo(sh, rel, 'save')
        });
      }
    }

    // Topbar & Welcome buttons
    const newModal = b.querySelector('.pdf-new-modal');
    function openNewModal() { newModal.classList.add('open'); }
    b.querySelector('.pdf-act-new').onclick = openNewModal;
    b.querySelector('.pdf-wel-new').onclick = openNewModal;
    b.querySelector('.pdf-new-cancel').onclick = () => newModal.classList.remove('open');
    b.querySelector('.pdf-new-ok').onclick = async () => {
      const sz = b.querySelector('.pdf-new-size').value;
      const orient = b.querySelector('.pdf-new-orient').value;
      const pages = Math.max(1, Math.min(50, parseInt(b.querySelector('.pdf-new-pages').value, 10) || 1));
      newModal.classList.remove('open');
      if (!(await ensureStackReady())) return;
      const fname = `Document_${new Date().toISOString().slice(0, 10)}.pdf`;
      if (window.EditorUtils && typeof window.EditorUtils.openServerFileModal === 'function') {
        window.EditorUtils.openServerFileModal({
          mode: 'save',
          title: '📄 ' + pdfT('Where to create the new PDF?', 'Où créer le nouveau PDF ?', '¿Dónde crear el PDF?'),
          initialShare: 'home', initialRel: `Documents/${fname}`, defaultExt: '.pdf',
          onConfirm: async (sh, rel) => {
            setLoading(true, pdfT('Creating PDF…', 'Création du PDF…', 'Creando PDF…'));
            try {
              const res = await pdfApiCall('create', { dst_share: sh, dst_rel: rel, size: sz, orientation: orient, pages });
              if (!res.ok) { showAjaxError(res.error || 'Create failed'); return; }
              if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
              await loadFromServer(sh, res.saved_rel || rel, rel.split('/').pop());
            } finally { setLoading(false); }
          }
        });
      }
    };

    function openPdfPicker() {
      if (window.EditorUtils && typeof window.EditorUtils.openServerFileModal === 'function') {
        window.EditorUtils.openServerFileModal({
          mode: 'open',
          title: '📁 ' + pdfT('Open PDF from IsrBox', 'Ouvrir un PDF depuis IsrBox', 'Abrir PDF'),
          initialShare: (doc.share && doc.share !== '__temp__') ? doc.share : 'home',
          initialRel: 'Documents/', filterFn: (name) => /\.pdf$/i.test(name),
          onConfirm: (sh, rel, name) => loadFromServer(sh, rel, name)
        });
      }
    }
    b.querySelector('.pdf-act-open').onclick = openPdfPicker;
    b.querySelector('.pdf-wel-open').onclick = openPdfPicker;
    b.querySelector('.pdf-act-import').onclick = () => { importInput.value = ''; importInput.click(); };
    b.querySelector('.pdf-wel-import').onclick = () => { importInput.value = ''; importInput.click(); };
    importInput.onchange = () => { const f = importInput.files && importInput.files[0]; if (f) importLocalPdfFile(f); };
    b.querySelector('.pdf-wel-tools').onclick = () => switchInspectorTab('tools');

    b.querySelector('.pdf-act-save').onclick = () => {
      if (doc.share && doc.share !== '__temp__' && doc.rel) savePdfTo(doc.share, doc.rel, 'save');
      else triggerSaveAs();
    };
    b.querySelector('.pdf-act-saveas').onclick = triggerSaveAs;
    b.querySelector('.pdf-act-dl').onclick = () => savePdfTo('__temp__', 'export.pdf', 'download');
    b.querySelector('.pdf-act-print').onclick = () => savePdfTo('__temp__', 'print.pdf', 'print');
    b.querySelector('.pdf-act-undo').onclick = () => restoreHistory(doc.historyIdx - 1);
    b.querySelector('.pdf-act-redo').onclick = () => restoreHistory(doc.historyIdx + 1);

    // TOOLS: Merge PDFs (with reorder ↑/↓)
    const mergeListEl = b.querySelector('.pdf-merge-list');
    function renderMergeList() {
      mergeListEl.innerHTML = '';
      if (!doc.mergeFiles.length) {
        mergeListEl.innerHTML = `<div style="font-size:.72rem;color:var(--win-muted);text-align:center;padding:4px">${escHtml(pdfT('Add 2+ PDFs to merge', 'Ajoutez 2+ PDF à fusionner', 'Añade 2+ PDF'))}</div>`;
        return;
      }
      doc.mergeFiles.forEach((it, idx) => {
        const row = document.createElement('div');
        row.className = 'pdf-file-row';
        row.innerHTML = `<span title="${escHtml(it.rel)}">${idx + 1}. ${escHtml(it.name)}</span><div style="display:flex;gap:2px"><button type="button" class="cmd-btn m-up" style="padding:1px 4px;font-size:.66rem">↑</button><button type="button" class="cmd-btn m-dn" style="padding:1px 4px;font-size:.66rem">↓</button><button type="button" class="cmd-btn danger-txt m-rm" style="padding:1px 5px;font-size:.66rem">✕</button></div>`;
        row.querySelector('.m-up').onclick = () => { if (idx > 0) { [doc.mergeFiles[idx - 1], doc.mergeFiles[idx]] = [doc.mergeFiles[idx], doc.mergeFiles[idx - 1]]; renderMergeList(); } };
        row.querySelector('.m-dn').onclick = () => { if (idx < doc.mergeFiles.length - 1) { [doc.mergeFiles[idx + 1], doc.mergeFiles[idx]] = [doc.mergeFiles[idx], doc.mergeFiles[idx + 1]]; renderMergeList(); } };
        row.querySelector('.m-rm').onclick = () => { doc.mergeFiles.splice(idx, 1); renderMergeList(); };
        mergeListEl.appendChild(row);
      });
    }
    renderMergeList();

    b.querySelector('.pdf-merge-add').onclick = () => {
      if (!window.EditorUtils) return;
      window.EditorUtils.openServerFileModal({
        mode: 'open', title: '🔗 ' + pdfT('Select PDF to add to merge', 'Sélectionner un PDF à ajouter', 'Seleccionar PDF'),
        initialShare: 'home', initialRel: 'Documents/', filterFn: (n) => /\.pdf$/i.test(n),
        onConfirm: (sh, rel, name) => { doc.mergeFiles.push({ share: sh, rel, name: name || rel.split('/').pop() }); renderMergeList(); }
      });
    };
    b.querySelector('.pdf-merge-addcur').onclick = () => {
      if (!doc.loaded) return;
      doc.mergeFiles.push({ share: doc.share, rel: doc.rel, name: doc.name });
      renderMergeList();
    };
    b.querySelector('.pdf-merge-run').onclick = async () => {
      if (doc.mergeFiles.length < 2) { showToast(pdfT('Add at least 2 PDF files first.', 'Ajoutez au moins 2 fichiers PDF.', 'Añade 2+ PDF.'), 'warn'); return; }
      if (!(await ensureStackReady())) return;
      window.EditorUtils.openServerFileModal({
        mode: 'save', title: '🔗 ' + pdfT('Save Merged PDF', 'Enregistrer le PDF fusionné', 'Guardar PDF combinado'),
        initialShare: 'home', initialRel: 'Documents/merged.pdf', defaultExt: '.pdf',
        onConfirm: async (sh, rel) => {
          setLoading(true, pdfT('Merging PDFs…', 'Fusion des PDF…', 'Combinando PDF…'));
          try {
            const res = await pdfApiCall('merge', { sources_json: JSON.stringify(doc.mergeFiles), dst_share: sh, dst_rel: rel });
            if (!res.ok) { showAjaxError(res.error || 'Merge failed'); return; }
            doc.mergeFiles = []; renderMergeList();
            if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            showToast(`🔗 ${rel.split('/').pop()} (${res.page_count} pages)`, 'ok');
            await loadFromServer(sh, res.saved_rel || rel, rel.split('/').pop());
          } finally { setLoading(false); }
        }
      });
    };

    // TOOLS: Split PDF
    b.querySelector('.pdf-split-cur-btn').onclick = () => {
      if (doc.loaded) b.querySelector('.pdf-split-ranges').value = String(doc.curPageIdx + 1);
    };
    b.querySelector('.pdf-split-run').onclick = async () => {
      if (!doc.loaded) { showToast(pdfT('Open a PDF first.', 'Ouvrez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      if (!(await ensureStackReady())) return;
      const ranges = b.querySelector('.pdf-split-ranges').value.trim() || 'all';
      const base = b.querySelector('.pdf-split-base').value.trim() || 'split';
      const dstShare = (doc.share && doc.share !== '__temp__') ? doc.share : 'home';
      setLoading(true, pdfT('Splitting PDF…', 'Découpage du PDF…', 'Dividiendo PDF…'));
      try {
        const res = await pdfApiCall('split', { src_share: doc.share, src_rel: doc.rel, dst_share: dstShare, dst_dir: 'Documents', base_name: base, ranges, password: doc.password });
        if (!res.ok) { showAjaxError(res.error || 'Split failed'); return; }
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        showToast(`✂️ ${res.count} ${pdfT('PDF files created in Documents/', 'fichiers PDF créés dans Documents/', 'archivos creados en Documents/')}`, 'ok');
      } finally { setLoading(false); }
    };

    // TOOLS: Images -> PDF (with reorder ↑/↓)
    const i2pListEl = b.querySelector('.pdf-i2p-list');
    function renderI2pList() {
      i2pListEl.innerHTML = '';
      if (!doc.i2pFiles.length) {
        i2pListEl.innerHTML = `<div style="font-size:.72rem;color:var(--win-muted);text-align:center;padding:4px">${escHtml(pdfT('Add images to convert to PDF', 'Ajoutez des images à convertir', 'Añade imágenes'))}</div>`;
        return;
      }
      doc.i2pFiles.forEach((it, idx) => {
        const row = document.createElement('div');
        row.className = 'pdf-file-row';
        row.innerHTML = `<span title="${escHtml(it.rel)}">${idx + 1}. ${escHtml(it.name)}</span><div style="display:flex;gap:2px"><button type="button" class="cmd-btn i-up" style="padding:1px 4px;font-size:.66rem">↑</button><button type="button" class="cmd-btn i-dn" style="padding:1px 4px;font-size:.66rem">↓</button><button type="button" class="cmd-btn danger-txt i-rm" style="padding:1px 5px;font-size:.66rem">✕</button></div>`;
        row.querySelector('.i-up').onclick = () => { if (idx > 0) { [doc.i2pFiles[idx - 1], doc.i2pFiles[idx]] = [doc.i2pFiles[idx], doc.i2pFiles[idx - 1]]; renderI2pList(); } };
        row.querySelector('.i-dn').onclick = () => { if (idx < doc.i2pFiles.length - 1) { [doc.i2pFiles[idx + 1], doc.i2pFiles[idx]] = [doc.i2pFiles[idx], doc.i2pFiles[idx + 1]]; renderI2pList(); } };
        row.querySelector('.i-rm').onclick = () => { doc.i2pFiles.splice(idx, 1); renderI2pList(); };
        i2pListEl.appendChild(row);
      });
    }
    renderI2pList();

    b.querySelector('.pdf-i2p-add').onclick = () => {
      if (!window.EditorUtils) return;
      window.EditorUtils.openServerFileModal({
        mode: 'open', title: '🖼️ ' + pdfT('Select image to add', 'Sélectionner une image', 'Seleccionar imagen'),
        initialShare: 'home', initialRel: 'Pictures/', filterFn: (n) => /\.(png|jpe?g|webp|bmp|gif)$/i.test(n),
        onConfirm: (sh, rel, name) => { doc.i2pFiles.push({ share: sh, rel, name: name || rel.split('/').pop() }); renderI2pList(); }
      });
    };
    b.querySelector('.pdf-i2p-run').onclick = async () => {
      if (!doc.i2pFiles.length) { showToast(pdfT('Add at least one image first.', 'Ajoutez au moins une image.', 'Añade una imagen.'), 'warn'); return; }
      if (!(await ensureStackReady())) return;
      const mode = b.querySelector('.pdf-i2p-mode').value || 'fit';
      window.EditorUtils.openServerFileModal({
        mode: 'save', title: '📕 ' + pdfT('Save PDF from Images', 'Enregistrer le PDF créé', 'Guardar PDF'),
        initialShare: 'home', initialRel: 'Documents/images.pdf', defaultExt: '.pdf',
        onConfirm: async (sh, rel) => {
          setLoading(true, pdfT('Building PDF from images…', 'Création du PDF…', 'Creando PDF…'));
          try {
            const res = await pdfApiCall('images_to_pdf', { sources_json: JSON.stringify(doc.i2pFiles), dst_share: sh, dst_rel: rel, page_mode: mode });
            if (!res.ok) { showAjaxError(res.error || 'Images to PDF failed'); return; }
            doc.i2pFiles = []; renderI2pList();
            if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            showToast(`📕 ${rel.split('/').pop()} (${res.page_count} pages)`, 'ok');
            await loadFromServer(sh, res.saved_rel || rel, rel.split('/').pop());
          } finally { setLoading(false); }
        }
      });
    };

    // TOOLS: PDF -> Images
    b.querySelector('.pdf-p2i-run').onclick = async () => {
      if (!doc.loaded) { showToast(pdfT('Open a PDF first.', 'Ouvrez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      if (!(await ensureStackReady())) return;
      const fmt = b.querySelector('.pdf-p2i-fmt').value;
      const dpi = b.querySelector('.pdf-p2i-dpi').value;
      const pages = b.querySelector('.pdf-p2i-pages').value.trim() || 'all';
      const base = (doc.name || 'page').replace(/\.pdf$/i, '');
      const dstShare = (doc.share && doc.share !== '__temp__') ? doc.share : 'home';
      setLoading(true, pdfT('Exporting PDF pages to images…', 'Exportation des pages en images…', 'Exportando…'));
      try {
        const res = await pdfApiCall('to_images', { src_share: doc.share, src_rel: doc.rel, dst_share: dstShare, dst_dir: 'Pictures', base_name: base, fmt, dpi, pages, password: doc.password });
        if (!res.ok) { showAjaxError(res.error || 'PDF to images failed'); return; }
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        showToast(`📸 ${res.count} ${pdfT('images exported to Pictures/', 'images exportées dans Pictures/', 'imágenes exportadas')}`, 'ok');
      } finally { setLoading(false); }
    };

    // OPTIMIZE: Instant Compress
    b.querySelector('.pdf-btn-compress-now').onclick = async () => {
      if (!doc.loaded) { showToast(pdfT('Open a PDF first.', 'Ouvrez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      if (!(await ensureStackReady())) return;
      let preset = b.querySelector('.pdf-opt-compress').value;
      if (preset === 'none') { preset = 'ebook'; b.querySelector('.pdf-opt-compress').value = 'ebook'; }
      const base = (doc.name || 'document').replace(/\.pdf$/i, '') + '_compressed.pdf';
      window.EditorUtils.openServerFileModal({
        mode: 'save', title: '🗜️ ' + pdfT('Save Compressed PDF', 'Enregistrer le PDF compressé', 'Guardar PDF comprimido'),
        initialShare: (doc.share && doc.share !== '__temp__') ? doc.share : 'home',
        initialRel: `Documents/${base}`, defaultExt: '.pdf',
        onConfirm: async (sh, rel) => {
          setLoading(true, pdfT('Compressing PDF…', 'Compression du PDF…', 'Comprimiendo PDF…'));
          try {
            const res = await pdfApiCall('compress', { src_share: doc.share, src_rel: doc.rel, dst_share: sh, dst_rel: rel, preset, password: doc.password });
            if (!res.ok) { showAjaxError(res.error || 'Compress failed'); return; }
            const msg = `${formatBytes(res.original_size)} → ${formatBytes(res.final_size)} (${res.saved_pct > 0 ? '−' + res.saved_pct : '+' + Math.abs(res.saved_pct)}%)`;
            b.querySelector('.pdf-compress-result').textContent = '✅ ' + msg;
            if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            showToast(`🗜️ ${rel.split('/').pop()} — ${msg}`, 'ok');
          } finally { setLoading(false); }
        }
      });
    };

    // TEXT EXTRACTION
    async function runExtractText(scope) {
      if (!doc.loaded) { showToast(pdfT('Open a PDF first.', 'Ouvrez un PDF d\'abord.', 'Abre un PDF primero.'), 'warn'); return; }
      const pg = curPage();
      if (scope === 'page' && pg && pg.blank) { b.querySelector('.pdf-text-out').value = ''; return; }
      setLoading(true, pdfT('Extracting text…', 'Extraction du texte…', 'Extrayendo…'));
      try {
        const res = await pdfApiCall('extract_text', { share: doc.share, rel: doc.rel, page: scope === 'page' && pg ? String(pg.src) : 'all', password: doc.password });
        if (!res.ok) { showAjaxError(res.error || 'Extract failed'); return; }
        b.querySelector('.pdf-text-out').value = res.text || '';
      } finally { setLoading(false); }
    }
    b.querySelector('.pdf-txt-page').onclick = () => runExtractText('page');
    b.querySelector('.pdf-txt-all').onclick = () => runExtractText('all');
    b.querySelector('.pdf-txt-copy').onclick = () => {
      const txt = b.querySelector('.pdf-text-out').value;
      if (!txt) return;
      navigator.clipboard.writeText(txt).then(() => showToast(pdfT('Copied!', 'Copié !', '¡Copiado!'), 'ok'));
    };
    b.querySelector('.pdf-txt-notepad').onclick = () => {
      const txt = b.querySelector('.pdf-text-out').value;
      if (!txt || typeof window.openNotepadWindow !== 'function') return;
      const np = window.openNotepadWindow();
      setTimeout(() => {
        const ta = np && np.bodyEl && np.bodyEl.querySelector('textarea');
        if (ta) { ta.value = txt; ta.dispatchEvent(new Event('input')); }
      }, 150);
    };

    // Keyboard shortcuts
    const onKeyDown = (e) => {
      if (typeof focusedWindowId !== 'undefined' && focusedWindowId !== meta.id) return;
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) restoreHistory(doc.historyIdx + 1);
        else restoreHistory(doc.historyIdx - 1);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); restoreHistory(doc.historyIdx + 1); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); b.querySelector('.pdf-act-save').click(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); searchBar.classList.add('open'); searchIn.focus(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && doc.selectedAnnId) { e.preventDefault(); duplicateSelectedAnnotation(); return; }
      if (e.key === 'Escape') {
        closeAllDrops();
        if (doc.selectedAnnId) { doc.selectedAnnId = null; syncUndoRedoButtons(); renderOverlay(); renderAnnList(); }
        selectTool('select');
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && doc.selectedAnnId) { e.preventDefault(); deleteSelectedAnnotation(); return; }
      if (e.key === 'ArrowLeft') b.querySelector('.pdf-nav-prev').click();
      else if (e.key === 'ArrowRight') b.querySelector('.pdf-nav-next').click();
    };
    window.addEventListener('keydown', onKeyDown);
    meta.cleanups.push(() => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onDocClickCloseDrops);
      doc.pageCache.clear();
      doc.imgCache.clear();
    });

    meta.pdfApi = { loadFromServer };

    if (initialShare && initialRel) {
      loadFromServer(initialShare, initialRel, initialName);
    } else {
      ensureStackReady();
    }
    return meta;
  }

  window.openPdfEditorWindow = openPdfEditorWindow;
})();
