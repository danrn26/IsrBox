/* IsrBox Mobile PWA — Full client (Files, Photos/Media, Mail/Contacts/Calendar, Office/PDF, Account) */
(function () {
  'use strict';

  const API = window.IsrMobileAPI;
  const BOOT = API.boot || {};

  const IMG_EXTS = new Set(['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP']);
  const VID_EXTS = new Set(['MP4', 'WEBM', 'MOV', 'M4V']);
  const AUD_EXTS = new Set(['MP3', 'WAV', 'OGG', 'M4A', 'FLAC']);
  const OFFICE_EXTS = new Set(['DOCX', 'XLSX', 'PPTX', 'ODT', 'ODS', 'ODP', 'DOC', 'XLS', 'PPT', 'RTF', 'CSV']);
  const TEXT_EXTS = new Set(['TXT', 'MD', 'JSON', 'LOG', 'INI', 'CONF', 'YML', 'YAML', 'XML', 'HTML', 'CSS', 'JS', 'PY', 'SH', 'SQL']);

  /* -------------------- i18n (FR / EN / ES) -------------------- */
  const I18N = {
    fr: {
      tab_files: 'Fichiers', tab_photos: 'Photos', tab_mail: 'Mail', tab_chat: 'Chat', tab_docs: 'Docs', tab_account: 'Compte',
      search: 'Rechercher...', empty_dir: 'Dossier vide', empty_media: 'Aucune photo ou vidéo ici',
      upload_files: 'Envoyer des fichiers', take_photo: 'Prendre photo / vidéo', new_folder: 'Nouveau dossier',
      new_doc: 'Nouveau document Office', folder_name: 'Nom du dossier', create: 'Créer', save: 'Enregistrer',
      cancel: 'Annuler', open: 'Ouvrir', download: 'Télécharger', share: 'Partager', rename: 'Renommer',
      copy: 'Copier', move: 'Déplacer', paste_here: 'Coller ici', delete: 'Supprimer',
      confirm_del: 'Supprimer définitivement cet élément ?', copied: 'Copié dans le presse-papiers',
      uploading: 'Envoi', uploaded: 'Envoi terminé !', saved: 'Enregistré !', deleted: 'Supprimé.',
      renamed: 'Renommé !', created: 'Créé !', pasted: 'Collé !',
      mail_inbox: 'Boîte', mail_contacts: 'Contacts', mail_calendar: 'Agenda', mail_no_acc: 'Aucun compte mail configuré (ajoutez-en un dans le mode Bureau).',
      mail_compose: 'Nouveau message', mail_to: 'À', mail_cc: 'Cc', mail_subj: 'Objet', mail_body: 'Message',
      mail_send: 'Envoyer', mail_sent: 'Message envoyé !', mail_reply: 'Répondre', mail_atts: 'Pièces jointes',
      mail_save_home: 'Sauver dans Home', contact_new: 'Nouveau contact', event_new: 'Nouvel événement',
      docs_title: 'Documents & Office', docs_sub: 'DOCX, XLSX, PPTX & PDF', office_off: 'IsrBox Office (Collabora) n\'est pas encore activé (Admin → Office).',
      doc_name: 'Nom du document', account_quota: 'Stockage & Quotas', account_theme: 'Apparence',
      theme_light: '☀️ Clair', theme_mid: '🌗 Gris', theme_dark: '🌙 Sombre',
      account_lang: 'Langue', account_install: 'Installer l\'application',
      install_now: '📲 Installer sur l\'écran d\'accueil',
      install_ios: 'Sur iPhone/iPad (Safari) : touchez le bouton Partager (⬆️) puis « Sur l\'écran d\'accueil ».',
      install_android: 'Sur Android (Chrome) : menu ⋮ puis « Ajouter à l\'écran d\'accueil » ou « Installer l\'application ».',
      install_done: 'Application installée en mode autonome !',
      account_sec: 'Sécurité & Accès distant', change_pass: 'Changer mon mot de passe',
      old_pass: 'Ancien mot de passe', new_pass: 'Nouveau mot de passe', confirm_pass: 'Confirmer le mot de passe',
      wg_vpn: 'VPN WireGuard (QR & Config)', webdav_title: 'Lecteur WebDAV HTTPS',
      webdav_new_pw: 'Créer un mot de passe d\'app', desktop_mode: 'Passer en mode Bureau complet',
      logout: 'Déconnexion', force_2fa: 'Configuration 2FA obligatoire : ouvrez le mode Bureau pour activer votre Authenticator.',
      name: 'Nom', email: 'Email', phone: 'Téléphone', company: 'Entreprise', title: 'Titre', start: 'Début', end: 'Fin', location: 'Lieu',
    },
    en: {
      tab_files: 'Files', tab_photos: 'Photos', tab_mail: 'Mail', tab_chat: 'Chat', tab_docs: 'Docs', tab_account: 'Account',
      search: 'Search...', empty_dir: 'Empty folder', empty_media: 'No photos or videos here',
      upload_files: 'Upload files', take_photo: 'Take photo / video', new_folder: 'New folder',
      new_doc: 'New Office document', folder_name: 'Folder name', create: 'Create', save: 'Save',
      cancel: 'Cancel', open: 'Open', download: 'Download', share: 'Share', rename: 'Rename',
      copy: 'Copy', move: 'Move', paste_here: 'Paste here', delete: 'Delete',
      confirm_del: 'Permanently delete this item?', copied: 'Copied to clipboard',
      uploading: 'Uploading', uploaded: 'Upload complete!', saved: 'Saved!', deleted: 'Deleted.',
      renamed: 'Renamed!', created: 'Created!', pasted: 'Pasted!',
      mail_inbox: 'Inbox', mail_contacts: 'Contacts', mail_calendar: 'Calendar', mail_no_acc: 'No mail account configured (add one in Desktop mode).',
      mail_compose: 'New message', mail_to: 'To', mail_cc: 'Cc', mail_subj: 'Subject', mail_body: 'Message',
      mail_send: 'Send', mail_sent: 'Message sent!', mail_reply: 'Reply', mail_atts: 'Attachments',
      mail_save_home: 'Save to Home', contact_new: 'New contact', event_new: 'New event',
      docs_title: 'Documents & Office', docs_sub: 'DOCX, XLSX, PPTX & PDF', office_off: 'IsrBox Office (Collabora) is not enabled yet (Admin → Office).',
      doc_name: 'Document name', account_quota: 'Storage & Quotas', account_theme: 'Appearance',
      theme_light: '☀️ Light', theme_mid: '🌗 Gray', theme_dark: '🌙 Dark',
      account_lang: 'Language', account_install: 'Install App',
      install_now: '📲 Install on Home Screen',
      install_ios: 'On iPhone/iPad (Safari): tap Share (⬆️) then "Add to Home Screen".',
      install_android: 'On Android (Chrome): open menu ⋮ then "Add to Home screen" or "Install app".',
      install_done: 'Running as installed standalone app!',
      account_sec: 'Security & Remote Access', change_pass: 'Change my password',
      old_pass: 'Current password', new_pass: 'New password', confirm_pass: 'Confirm password',
      wg_vpn: 'WireGuard VPN (QR & Config)', webdav_title: 'WebDAV HTTPS Drive',
      webdav_new_pw: 'Create App Password', desktop_mode: 'Switch to Full Desktop Mode',
      logout: 'Sign out', force_2fa: '2FA setup is required: open Desktop mode to activate your Authenticator.',
      name: 'Name', email: 'Email', phone: 'Phone', company: 'Company', title: 'Title', start: 'Start', end: 'End', location: 'Location',
    },
    es: {
      tab_files: 'Archivos', tab_photos: 'Fotos', tab_mail: 'Correo', tab_chat: 'Chat', tab_docs: 'Docs', tab_account: 'Cuenta',
      search: 'Buscar...', empty_dir: 'Carpeta vacía', empty_media: 'Sin fotos ni videos aquí',
      upload_files: 'Subir archivos', take_photo: 'Tomar foto / video', new_folder: 'Nueva carpeta',
      new_doc: 'Nuevo documento Office', folder_name: 'Nombre de la carpeta', create: 'Crear', save: 'Guardar',
      cancel: 'Cancelar', open: 'Abrir', download: 'Descargar', share: 'Compartir', rename: 'Renombrar',
      copy: 'Copiar', move: 'Mover', paste_here: 'Pegar aquí', delete: 'Eliminar',
      confirm_del: '¿Eliminar permanentemente este elemento?', copied: 'Copiado al portapapeles',
      uploading: 'Subiendo', uploaded: '¡Subida completada!', saved: '¡Guardado!', deleted: 'Eliminado.',
      renamed: '¡Renombrado!', created: '¡Creado!', pasted: '¡Pegado!',
      mail_inbox: 'Bandeja', mail_contacts: 'Contactos', mail_calendar: 'Agenda', mail_no_acc: 'Sin cuenta de correo configurada (añade una en modo Escritorio).',
      mail_compose: 'Nuevo mensaje', mail_to: 'Para', mail_cc: 'Cc', mail_subj: 'Asunto', mail_body: 'Mensaje',
      mail_send: 'Enviar', mail_sent: '¡Mensaje enviado!', mail_reply: 'Responder', mail_atts: 'Adjuntos',
      mail_save_home: 'Guardar en Home', contact_new: 'Nuevo contacto', event_new: 'Nuevo evento',
      docs_title: 'Documentos y Office', docs_sub: 'DOCX, XLSX, PPTX y PDF', office_off: 'IsrBox Office (Collabora) no está activado (Admin → Office).',
      doc_name: 'Nombre del documento', account_quota: 'Almacenamiento y Cuotas', account_theme: 'Apariencia',
      theme_light: '☀️ Claro', theme_mid: '🌗 Gris', theme_dark: '🌙 Oscuro',
      account_lang: 'Idioma', account_install: 'Instalar aplicación',
      install_now: '📲 Instalar en pantalla de inicio',
      install_ios: 'En iPhone/iPad (Safari): toca Compartir (⬆️) y luego "Añadir a pantalla de inicio".',
      install_android: 'En Android (Chrome): menú ⋮ y luego "Añadir a pantalla de inicio" o "Instalar aplicación".',
      install_done: '¡Ejecutándose como app instalada!',
      account_sec: 'Seguridad y Acceso remoto', change_pass: 'Cambiar mi contraseña',
      old_pass: 'Contraseña actual', new_pass: 'Nueva contraseña', confirm_pass: 'Confirmar contraseña',
      wg_vpn: 'VPN WireGuard (QR y Config)', webdav_title: 'Unidad WebDAV HTTPS',
      webdav_new_pw: 'Crear contraseña de app', desktop_mode: 'Cambiar a modo Escritorio',
      logout: 'Cerrar sesión', force_2fa: 'Configuración 2FA obligatoria: abre el modo Escritorio para activar tu Authenticator.',
      name: 'Nombre', email: 'Correo', phone: 'Teléfono', company: 'Empresa', title: 'Título', start: 'Inicio', end: 'Fin', location: 'Ubicación',
    }
  };

  let curLang = localStorage.getItem('win_ui_lang') || localStorage.getItem('win_explorer_lang') || BOOT.defaultLang || 'fr';
  if (!I18N[curLang]) curLang = 'fr';
  const t = (k) => (I18N[curLang] && I18N[curLang][k]) || I18N.fr[k] || k;

  /* -------------------- App State -------------------- */
  const state = {
    tab: 'files',
    share: (BOOT.initFiles && BOOT.initFiles.current_share) || 'home',
    path: (BOOT.initFiles && BOOT.initFiles.rel_path) || '',
    shares: (BOOT.initFiles && BOOT.initFiles.shares) || [{ key: 'home', label: 'Home' }],
    entries: (BOOT.initFiles && BOOT.initFiles.entries) || [],
    userQuota: (BOOT.initFiles && BOOT.initFiles.user_quota) || { used_kb: 0, hard_kb: 0 },
    groupQuotas: (BOOT.initFiles && BOOT.initFiles.group_quotas) || [],
    serverDisk: (BOOT.initFiles && BOOT.initFiles.server_disk) || {},
    fileSearch: '',
    clipboard: null, // { mode:'copy'|'cut', share, rel, name }

    // Photos tab
    photoFolder: 'Pictures',
    photoEntries: [],
    photoLoaded: false,
    photoError: '',

    // Docs tab
    docsEntries: [],
    docsLoaded: false,
    docsError: '',

    // Mail tab
    mailSub: 'inbox', // inbox | contacts | calendar
    mailAccounts: [],
    mailAccountId: 0,
    mailFolders: [],
    mailFolder: 'INBOX',
    mailMessages: [],
    mailSearch: '',
    mailLoaded: false,
    mailError: '',
    contacts: [],
    events: [],

    // Account tab
    tfaStatus: null,
    webdavStatus: null,
    accountLoaded: false,
    wgData: null,

    // Upload target override
    uploadTarget: null,
    deferredInstallPrompt: null,
  };

  let fileSearchTimer = null;

  /* -------------------- DOM Refs -------------------- */
  const $title = document.getElementById('m-title');
  const $sub = document.getElementById('m-subtitle');
  const $back = document.getElementById('m-back-btn');
  const $headAct = document.getElementById('m-header-actions');
  const $content = document.getElementById('m-content');
  const $fab = document.getElementById('m-fab');
  const $sheetBg = document.getElementById('m-sheet-backdrop');
  const $sheetBody = document.getElementById('m-sheet-body');
  const $overlay = document.getElementById('m-overlay');
  const $ovTitle = document.getElementById('m-overlay-title');
  const $ovAct = document.getElementById('m-overlay-actions');
  const $ovBody = document.getElementById('m-overlay-body');
  const $fileInp = document.getElementById('m-file-input');
  const $camInp = document.getElementById('m-camera-input');
  const $upBar = document.getElementById('m-upload-bar');
  const $upLbl = document.getElementById('m-upload-label');
  const $upPct = document.getElementById('m-upload-pct');
  const $upFill = document.getElementById('m-upload-fill');
  const $toasts = document.getElementById('m-toast-stack');

  /* -------------------- Helpers -------------------- */
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function sanitizeMailHtml(rawHtml) {
    try {
      const doc = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
      doc.querySelectorAll('script,iframe,object,embed,applet,form,input,button,textarea,select,meta,base,link,style,svg,math,noscript,template,audio,video,source').forEach((el) => el.remove());
      doc.body.querySelectorAll('*').forEach((el) => {
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          const val = (attr.value || '').trim();
          if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'xlink:href' || name === 'background') {
            el.removeAttribute(attr.name);
            continue;
          }
          if (name === 'style') {
            const cleanStyle = val.replace(/url\s*\([^)]*\)/gi, '').replace(/expression\s*\([^)]*\)/gi, '').replace(/@import[^;]*;?/gi, '');
            if (cleanStyle.trim()) el.setAttribute('style', cleanStyle);
            else el.removeAttribute('style');
            continue;
          }
          if (name === 'href') {
            if (el.tagName === 'A' && /^(https?:\/\/|mailto:|#)/i.test(val)) {
              el.setAttribute('target', '_blank');
              el.setAttribute('rel', 'noopener noreferrer');
            } else {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          if (name === 'src') {
            if (el.tagName === 'IMG' && /^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,/i.test(val)) {
              continue;
            }
            el.removeAttribute(attr.name);
          }
        }
      });
      return doc.body.innerHTML;
    } catch (_) {
      return `<pre>${esc(rawHtml || '')}</pre>`;
    }
  }

  function fmtBytes(n) {
    const b = Number(n || 0);
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1073741824) return `${(b / 1048576).toFixed(1)} MB`;
    return `${(b / 1073741824).toFixed(2)} GB`;
  }

  function fmtKb(kb) {
    const k = Number(kb || 0);
    if (k <= 0) return '0 MB';
    if (k < 1024) return `${k} KB`;
    if (k < 1048576) return `${(k / 1024).toFixed(1)} MB`;
    return `${(k / 1048576).toFixed(2)} GB`;
  }

  function fileIcon(e) {
    if (e.is_dir) return '📁';
    const x = String(e.ext || '').toUpperCase();
    if (IMG_EXTS.has(x)) return '🖼️';
    if (VID_EXTS.has(x)) return '🎬';
    if (AUD_EXTS.has(x)) return '🎵';
    if (x === 'PDF') return '📕';
    if (x === 'DOCX' || x === 'DOC' || x === 'ODT' || x === 'RTF') return '📘';
    if (x === 'XLSX' || x === 'XLS' || x === 'ODS' || x === 'CSV') return '📗';
    if (x === 'PPTX' || x === 'PPT' || x === 'ODP') return '📙';
    if (x === 'EPUB' || x === 'MOBI') return '📖';
    if (x === 'ZIP' || x === 'TAR' || x === 'GZ' || x === '7Z' || x === 'RAR') return '🗜️';
    if (TEXT_EXTS.has(x)) return '📝';
    return '📄';
  }

  function toast(msg, kind = 'ok') {
    const el = document.createElement('div');
    el.className = `m-toast ${kind}`;
    el.textContent = msg;
    $toasts.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, 2700);
    setTimeout(() => el.remove(), 3000);
  }

  function openSheet(html) {
    $sheetBody.innerHTML = html;
    $sheetBg.style.display = 'flex';
  }

  function closeSheet() {
    $sheetBg.style.display = 'none';
    $sheetBody.innerHTML = '';
  }

  let overlayOnClose = null;
  function openOverlay(title, bodyHtml, actionsHtml = '', onClose = null) {
    if (typeof overlayOnClose === 'function') {
      const prev = overlayOnClose;
      overlayOnClose = null;
      try { prev(); } catch (_) {}
    }
    overlayOnClose = typeof onClose === 'function' ? onClose : null;
    $ovTitle.textContent = title || '';
    $ovAct.innerHTML = actionsHtml || '';
    $ovBody.innerHTML = bodyHtml || '';
    $overlay.style.display = 'flex';
  }

  function closeOverlay() {
    const cb = overlayOnClose;
    overlayOnClose = null;
    $overlay.style.display = 'none';
    $ovBody.innerHTML = '';
    $ovAct.innerHTML = '';
    if (typeof cb === 'function') {
      try { cb(); } catch (_) {}
    }
  }

  $sheetBg.addEventListener('click', (e) => { if (e.target === $sheetBg) closeSheet(); });
  document.getElementById('m-overlay-close').addEventListener('click', closeOverlay);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    if (state.tab === 'account') render();
  });

  function applyTabLabels() {
    document.querySelectorAll('[data-ml]').forEach((el) => {
      el.textContent = t(el.dataset.ml);
    });
  }

  function setTheme(th) {
    if (!['light', 'mid', 'dark'].includes(th)) th = 'dark';
    localStorage.setItem('win_explorer_theme', th);
    document.documentElement.setAttribute('data-theme', th);
    if (state.tab === 'account') render();
  }

  function setLang(lg) {
    if (!I18N[lg]) return;
    curLang = lg;
    localStorage.setItem('win_ui_lang', lg);
    applyTabLabels();
    render();
  }

  /* -------------------- File Listing & Operations -------------------- */
  async function loadFiles(share = state.share, path = state.path) {
    const q = new URLSearchParams({ ajax_list: '1', share, path });
    const res = await API.apiGet('/?' + q.toString());
    if (!res || !res.ok) {
      if (res && !res.authRedirect) toast(res.error || 'Error', 'err');
      return;
    }
    state.share = res.current_share || share;
    state.path = res.rel_path || '';
    state.shares = res.shares || state.shares;
    state.entries = res.entries || [];
    state.userQuota = res.user_quota || state.userQuota;
    state.groupQuotas = res.group_quotas || state.groupQuotas;
    state.serverDisk = res.server_disk || state.serverDisk;
    if (state.tab === 'files') render();
  }

  async function handleFileUploadList(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const target = state.uploadTarget || { share: state.share, path: state.path };
    state.uploadTarget = null;
    $upBar.style.display = 'block';
    let okCount = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      $upLbl.textContent = `${t('uploading')} (${i + 1}/${files.length}): ${f.name}`;
      $upPct.textContent = '0%';
      $upFill.style.width = '0%';
      const r = await API.apiUpload(target.share, target.path, f, (pct) => {
        $upPct.textContent = pct + '%';
        $upFill.style.width = pct + '%';
      });
      if (r && r.ok) okCount++;
      else if (r && !r.authRedirect) toast(`${f.name}: ${r.error || 'Error'}`, 'err');
    }
    $upBar.style.display = 'none';
    if (okCount > 0) {
      toast(`${t('uploaded')} (${okCount})`, 'ok');
      if (state.tab === 'files') await loadFiles(state.share, state.path);
      else if (state.tab === 'photos') await loadPhotos(state.photoFolder);
      else if (state.tab === 'docs') await loadDocs();
    }
  }

  $fileInp.addEventListener('change', () => { handleFileUploadList($fileInp.files); $fileInp.value = ''; });
  $camInp.addEventListener('change', () => { handleFileUploadList($camInp.files); $camInp.value = ''; });

  function triggerUpload(share, path, camera = false) {
    state.uploadTarget = { share, path };
    (camera ? $camInp : $fileInp).click();
  }

  /* -------------------- Smart File Openers -------------------- */
  function openEntry(entry, share = state.share, siblingList = state.entries) {
    if (entry.is_dir) {
      state.fileSearch = '';
      loadFiles(share, entry.rel);
      return;
    }
    const ext = String(entry.ext || '').toUpperCase();
    if (IMG_EXTS.has(ext)) {
      const imgs = (siblingList || []).filter((x) => !x.is_dir && IMG_EXTS.has(String(x.ext || '').toUpperCase()));
      const idx = Math.max(0, imgs.findIndex((x) => x.rel === entry.rel));
      openLightbox(imgs.length ? imgs : [entry], idx, share);
      return;
    }
    if (VID_EXTS.has(ext)) {
      const url = API.fileDownloadUrl(share, entry.rel, true);
      const dl = API.fileDownloadUrl(share, entry.rel, false);
      openOverlay(
        entry.name,
        `<div class="m-lightbox"><video controls autoplay playsinline src="${esc(url)}"></video></div>`,
        `<a class="m-icon-btn" href="${esc(dl)}" download>⬇️</a>`
      );
      return;
    }
    if (AUD_EXTS.has(ext)) {
      const url = API.fileDownloadUrl(share, entry.rel, true);
      const dl = API.fileDownloadUrl(share, entry.rel, false);
      openOverlay(
        entry.name,
        `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:18px">
          <div style="font-size:4rem">🎵</div>
          <div style="font-weight:700;text-align:center">${esc(entry.name)}</div>
          <audio controls autoplay src="${esc(url)}" style="width:100%;max-width:420px"></audio>
        </div>`,
        `<a class="m-icon-btn" href="${esc(dl)}" download>⬇️</a>`
      );
      return;
    }
    if (ext === 'PDF') {
      const url = API.fileDownloadUrl(share, entry.rel, true);
      const dl = API.fileDownloadUrl(share, entry.rel, false);
      openOverlay(
        entry.name,
        `<iframe class="m-iframe-full" src="${esc(url)}"></iframe>`,
        `<a class="m-icon-btn" href="${esc(dl)}" download>⬇️</a>`
      );
      return;
    }
    if (OFFICE_EXTS.has(ext) && BOOT.officeReady) {
      openOfficeDocument(share, entry.rel, entry.name);
      return;
    }
    if (TEXT_EXTS.has(ext)) {
      openTextEditor(share, entry.rel, entry.name);
      return;
    }
    // Fallback download
    window.location.href = API.fileDownloadUrl(share, entry.rel, false);
  }

  function openLightbox(images, startIdx, share) {
    let idx = startIdx;
    let touchX = 0;

    function renderLb() {
      const item = images[idx];
      if (!item) return;
      const inlineUrl = API.fileDownloadUrl(share, item.rel, true);
      const dlUrl = API.fileDownloadUrl(share, item.rel, false);
      openOverlay(
        `${item.name} (${idx + 1}/${images.length})`,
        `<div class="m-lightbox" id="m-lb-stage">
          <img src="${esc(inlineUrl)}" alt="${esc(item.name)}">
          ${images.length > 1 ? `<button type="button" class="m-lb-nav prev" id="m-lb-prev">‹</button><button type="button" class="m-lb-nav next" id="m-lb-next">›</button>` : ''}
        </div>`,
        `<a class="m-icon-btn" href="${esc(dlUrl)}" download>⬇️</a>`
      );
      const stage = document.getElementById('m-lb-stage');
      if (images.length > 1) {
        document.getElementById('m-lb-prev').onclick = () => { idx = (idx - 1 + images.length) % images.length; renderLb(); };
        document.getElementById('m-lb-next').onclick = () => { idx = (idx + 1) % images.length; renderLb(); };
        stage.addEventListener('touchstart', (e) => { touchX = e.changedTouches[0].clientX; }, { passive: true });
        stage.addEventListener('touchend', (e) => {
          const dx = e.changedTouches[0].clientX - touchX;
          if (Math.abs(dx) > 45) {
            idx = dx < 0 ? (idx + 1) % images.length : (idx - 1 + images.length) % images.length;
            renderLb();
          }
        }, { passive: true });
      }
    }
    renderLb();
  }

  async function openTextEditor(share, rel, name) {
    openOverlay(name, `<div class="m-empty">⏳ ...</div>`);
    const res = await API.apiPost('/api/desktop.php', { action: 'ajax_read_file', share, item_rel: rel });
    if (!res || !res.ok) {
      openOverlay(name, `<div class="m-empty">❌ ${esc(res?.error || 'Error')}</div>`);
      return;
    }
    openOverlay(
      name,
      `<textarea id="m-txt-editor" style="flex:1;width:100%;border:none;background:var(--m-bg);color:var(--m-text);padding:14px;font-family:ui-monospace,monospace;font-size:14px;resize:none;outline:none">${esc(res.content || '')}</textarea>`,
      `<button type="button" class="m-icon-btn" id="m-txt-save">💾</button>`
    );
    document.getElementById('m-txt-save').onclick = async () => {
      const content = document.getElementById('m-txt-editor').value;
      const w = await API.apiPost('/api/desktop.php', { action: 'ajax_write_file', share, item_rel: rel, content });
      if (w && w.ok) toast(t('saved'), 'ok');
      else toast(w?.error || 'Error', 'err');
    };
  }

  async function openOfficeDocument(share, rel, name) {
    const dlUrl = API.fileDownloadUrl(share, rel, false);
    openOverlay(name, `<div class="m-empty">📊 ...</div>`, `<a class="m-icon-btn" href="${esc(dlUrl)}" download>⬇️</a>`);
    const r = await API.apiPost('/api/office.php', { action: 'open', share, rel, lang: curLang });
    if (!r || !r.ok || !r.cool_path || !r.wopi_src || !r.access_token) {
      openOverlay(name, `<div class="m-empty">❌ ${esc(r?.error || 'Collabora Office error')}<div style="margin-top:12px"><a class="m-btn primary" href="${esc(dlUrl)}" download>⬇️ ${esc(t('download'))}</a></div></div>`);
      return;
    }
    const frameName = 'm_cool_' + Date.now();
    openOverlay(
      name,
      `<iframe name="${esc(frameName)}" class="m-iframe-full" allow="clipboard-read; clipboard-write; fullscreen"></iframe>`,
      `<a class="m-icon-btn" href="${esc(dlUrl)}" download>⬇️</a>`
    );
    const coolUrl = `${window.location.origin}${r.cool_path}?WOPISrc=${encodeURIComponent(r.wopi_src)}&lang=${encodeURIComponent(r.lang || curLang)}`;
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = coolUrl;
    form.target = frameName;
    form.style.display = 'none';
    const addHidden = (k, v) => {
      const inp = document.createElement('input');
      inp.type = 'hidden'; inp.name = k; inp.value = String(v);
      form.appendChild(inp);
    };
    addHidden('access_token', r.access_token);
    addHidden('access_token_ttl', r.access_token_ttl || 0);
    document.body.appendChild(form);
    form.submit();
    setTimeout(() => form.remove(), 2000);
  }

  /* -------------------- File Action Sheets -------------------- */
  function showEntryActions(entry, share = state.share, refreshFn = () => loadFiles(state.share, state.path)) {
    const dlUrl = API.fileDownloadUrl(share, entry.rel, false);
    openSheet(`
      <div class="m-sheet-title">${fileIcon(entry)} ${esc(entry.name)}</div>
      <div class="m-sheet-list">
        <button type="button" class="m-sheet-item" id="ms-open">📂 ${esc(t('open'))}</button>
        ${!entry.is_dir ? `<a class="m-sheet-item" href="${esc(dlUrl)}" download>⬇️ ${esc(t('download'))}</a>` : ''}
        ${(!entry.is_dir && navigator.share) ? `<button type="button" class="m-sheet-item" id="ms-share">🔗 ${esc(t('share'))}</button>` : ''}
        <button type="button" class="m-sheet-item" id="ms-rename">✏️ ${esc(t('rename'))}</button>
        <button type="button" class="m-sheet-item" id="ms-copy">📋 ${esc(t('copy'))}</button>
        <button type="button" class="m-sheet-item" id="ms-cut">✂️ ${esc(t('move'))}</button>
        <button type="button" class="m-sheet-item danger" id="ms-del">🗑️ ${esc(t('delete'))}</button>
      </div>
    `);
    document.getElementById('ms-open').onclick = () => { closeSheet(); openEntry(entry, share); };
    const shareBtn = document.getElementById('ms-share');
    if (shareBtn) {
      shareBtn.onclick = async () => {
        closeSheet();
        try {
          await navigator.share({ title: entry.name, url: window.location.origin + dlUrl });
        } catch (_) {}
      };
    }
    document.getElementById('ms-rename').onclick = () => {
      openSheet(`
        <div class="m-sheet-title">✏️ ${esc(t('rename'))}</div>
        <form id="ms-ren-form" class="m-form">
          <label class="m-field">
            <span>${esc(t('name'))}</span>
            <input type="text" name="new_name" value="${esc(entry.name)}" required>
          </label>
          <div style="display:flex;gap:8px">
            <button type="button" class="m-btn ghost full" id="ms-cancel">${esc(t('cancel'))}</button>
            <button type="submit" class="m-btn primary full">${esc(t('save'))}</button>
          </div>
        </form>
      `);
      document.getElementById('ms-cancel').onclick = closeSheet;
      document.getElementById('ms-ren-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const nn = ev.target.new_name.value.trim();
        if (!nn) return;
        const r = await API.apiPost('/api/desktop.php', { action: 'ajax_rename', share, item_rel: entry.rel, new_name: nn });
        if (r && r.ok) { closeSheet(); toast(t('renamed'), 'ok'); refreshFn(); }
        else toast(r?.error || 'Error', 'err');
      };
    };
    document.getElementById('ms-copy').onclick = () => {
      state.clipboard = { mode: 'copy', share, rel: entry.rel, name: entry.name };
      closeSheet();
      toast(t('copied'), 'ok');
      render();
    };
    document.getElementById('ms-cut').onclick = () => {
      state.clipboard = { mode: 'cut', share, rel: entry.rel, name: entry.name };
      closeSheet();
      toast(t('copied'), 'ok');
      render();
    };
    document.getElementById('ms-del').onclick = async () => {
      if (!confirm(`${t('confirm_del')}\n\n${entry.name}`)) return;
      const r = await API.apiPost('/api/desktop.php', { action: 'ajax_delete', share, item_rel: entry.rel });
      if (r && r.ok) { closeSheet(); toast(t('deleted'), 'ok'); refreshFn(); }
      else toast(r?.error || 'Error', 'err');
    };
  }

  function showNewFolderSheet(share, path, refreshFn) {
    openSheet(`
      <div class="m-sheet-title">📁 ${esc(t('new_folder'))}</div>
      <form id="ms-mk-form" class="m-form">
        <label class="m-field">
          <span>${esc(t('folder_name'))}</span>
          <input type="text" name="folder_name" required autofocus>
        </label>
        <div style="display:flex;gap:8px">
          <button type="button" class="m-btn ghost full" id="ms-cancel">${esc(t('cancel'))}</button>
          <button type="submit" class="m-btn primary full">${esc(t('create'))}</button>
        </div>
      </form>
    `);
    document.getElementById('ms-cancel').onclick = closeSheet;
    document.getElementById('ms-mk-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const fn = ev.target.folder_name.value.trim();
      if (!fn) return;
      const r = await API.apiPost('/api/desktop.php', { action: 'ajax_mkdir', share, path, folder_name: fn });
      if (r && r.ok) { closeSheet(); toast(t('created'), 'ok'); refreshFn(); }
      else toast(r?.error || 'Error', 'err');
    };
  }

  function showNewOfficeDocSheet(docType = 'docx', share = state.share, parent = state.path) {
    openSheet(`
      <div class="m-sheet-title">📊 ${esc(t('new_doc'))} (.${esc(docType)})</div>
      <form id="ms-doc-form" class="m-form">
        <label class="m-field">
          <span>${esc(t('doc_name'))}</span>
          <input type="text" name="doc_name" placeholder="Document" required autofocus>
        </label>
        <div style="display:flex;gap:8px">
          <button type="button" class="m-btn ghost full" id="ms-cancel">${esc(t('cancel'))}</button>
          <button type="submit" class="m-btn primary full">${esc(t('create'))}</button>
        </div>
      </form>
    `);
    document.getElementById('ms-cancel').onclick = closeSheet;
    document.getElementById('ms-doc-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const nm = ev.target.doc_name.value.trim();
      if (!nm) return;
      const r = await API.apiPost('/api/office.php', { action: 'create', share, parent, doc_type: docType, name: nm });
      if (r && r.ok) {
        closeSheet();
        toast(t('created'), 'ok');
        if (state.tab === 'docs') await loadDocs();
        else if (state.tab === 'files') await loadFiles(share, parent);
        if (r.rel) openOfficeDocument(share, r.rel, r.name || `${nm}.${docType}`);
      } else {
        toast(r?.error || 'Error', 'err');
      }
    };
  }

  /* -------------------- TAB 1: FILES -------------------- */
  function renderFilesTab() {
    const shareObj = state.shares.find((s) => s.key === state.share) || { key: 'home', label: 'Home' };
    $title.textContent = shareObj.label;
    $sub.textContent = state.path ? '/' + state.path : `${BOOT.hostname} · ${BOOT.user}`;
    $back.style.display = state.path ? 'inline-flex' : 'none';
    $back.onclick = () => {
      const parts = state.path.split('/').filter(Boolean);
      parts.pop();
      loadFiles(state.share, parts.join('/'));
    };
    $headAct.innerHTML = `<button type="button" class="m-icon-btn" id="m-files-ref">🔄</button>`;
    document.getElementById('m-files-ref').onclick = () => loadFiles(state.share, state.path);

    $fab.style.display = 'flex';
    $fab.textContent = '＋';
    $fab.onclick = () => {
      openSheet(`
        <div class="m-sheet-title">＋ ${esc(shareObj.label)}</div>
        <div class="m-sheet-list">
          <button type="button" class="m-sheet-item" id="fab-up">⬆️ ${esc(t('upload_files'))}</button>
          <button type="button" class="m-sheet-item" id="fab-cam">📷 ${esc(t('take_photo'))}</button>
          <button type="button" class="m-sheet-item" id="fab-dir">📁 ${esc(t('new_folder'))}</button>
          ${BOOT.officeReady ? `
            <button type="button" class="m-sheet-item" id="fab-docx">📘 Word (.docx)</button>
            <button type="button" class="m-sheet-item" id="fab-xlsx">📗 Excel (.xlsx)</button>
            <button type="button" class="m-sheet-item" id="fab-pptx">📙 PowerPoint (.pptx)</button>
          ` : ''}
        </div>
      `);
      document.getElementById('fab-up').onclick = () => { closeSheet(); triggerUpload(state.share, state.path, false); };
      document.getElementById('fab-cam').onclick = () => { closeSheet(); triggerUpload(state.share, state.path, true); };
      document.getElementById('fab-dir').onclick = () => showNewFolderSheet(state.share, state.path, () => loadFiles(state.share, state.path));
      if (BOOT.officeReady) {
        document.getElementById('fab-docx').onclick = () => showNewOfficeDocSheet('docx', state.share, state.path);
        document.getElementById('fab-xlsx').onclick = () => showNewOfficeDocSheet('xlsx', state.share, state.path);
        document.getElementById('fab-pptx').onclick = () => showNewOfficeDocSheet('pptx', state.share, state.path);
      }
    };

    const q = state.fileSearch.trim().toLowerCase();
    const list = state.entries.filter((e) => !q || String(e.name || '').toLowerCase().includes(q));

    const pillsHtml = state.shares.map((s) => `
      <button type="button" class="m-pill ${s.key === state.share ? 'active' : ''}" data-sh="${esc(s.key)}">
        ${s.key === 'home' ? '🏠' : (s.key === 'public' ? '🌐' : '👥')} ${esc(s.label)}
      </button>
    `).join('');

    const parts = state.path.split('/').filter(Boolean);
    const crumbHtml = parts.length ? `
      <div class="m-crumb">
        <button type="button" data-cp="">🏠</button>
        ${parts.map((p, i) => `<span>›</span><button type="button" data-cp="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`).join('')}
      </div>` : '';

    const pasteBanner = state.clipboard ? `
      <div class="m-card" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px">
        <div style="min-width:0;font-size:.82rem">
          <strong>${state.clipboard.mode === 'cut' ? '✂️' : '📋'} ${esc(state.clipboard.name)}</strong>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          <button type="button" class="m-btn primary sm" id="m-paste-btn">${esc(t('paste_here'))}</button>
          <button type="button" class="m-btn ghost sm" id="m-paste-clr">✕</button>
        </div>
      </div>` : '';

    function buildFilesRows(filteredList) {
      return filteredList.length ? filteredList.map((e, idx) => {
        const isImg = !e.is_dir && IMG_EXTS.has(String(e.ext || '').toUpperCase());
        const thumb = isImg
          ? `<img loading="lazy" src="${esc(API.photoThumbUrl(state.share, e.rel, 160))}" alt="">`
          : fileIcon(e);
        return `
          <div class="m-row" data-idx="${idx}">
            <div class="m-row-ico">${thumb}</div>
            <div class="m-row-info">
              <div class="m-row-name">${esc(e.name)}</div>
              <div class="m-row-meta">${e.is_dir ? '📁' : fmtBytes(e.size)} · ${esc(e.mtime || '')}</div>
            </div>
            <button type="button" class="m-row-more" data-more="${idx}" aria-label="Menu">⋮</button>
          </div>`;
      }).join('') : `<div class="m-empty"><div class="m-empty-ico">📂</div>${esc(t('empty_dir'))}</div>`;
    }

    function bindFileRowEvents(listBox, filteredList) {
      listBox.querySelectorAll('.m-row').forEach((row) => {
        row.onclick = (ev) => {
          if (ev.target.closest('.m-row-more')) return;
          const item = filteredList[Number(row.dataset.idx)];
          if (item) openEntry(item, state.share, filteredList);
        };
      });
      listBox.querySelectorAll('.m-row-more').forEach((btn) => {
        btn.onclick = (ev) => {
          ev.stopPropagation();
          const item = filteredList[Number(btn.dataset.more)];
          if (item) showEntryActions(item, state.share);
        };
      });
    }

    $content.innerHTML = `
      <div class="m-pills">${pillsHtml}</div>
      ${crumbHtml}
      <div class="m-search-row">
        <input type="search" class="m-input" id="m-file-q" placeholder="🔍 ${esc(t('search'))}" value="${esc(state.fileSearch)}">
      </div>
      ${pasteBanner}
      <div class="m-list" id="m-file-list">${buildFilesRows(list)}</div>
    `;

    const listEl = document.getElementById('m-file-list');
    bindFileRowEvents(listEl, list);

    $content.querySelectorAll('[data-sh]').forEach((b) => {
      b.onclick = () => { state.fileSearch = ''; loadFiles(b.dataset.sh, ''); };
    });
    $content.querySelectorAll('[data-cp]').forEach((b) => {
      b.onclick = () => { state.fileSearch = ''; loadFiles(state.share, b.dataset.cp); };
    });
    const qInp = document.getElementById('m-file-q');
    qInp.oninput = () => {
      state.fileSearch = qInp.value;
      clearTimeout(fileSearchTimer);
      fileSearchTimer = setTimeout(() => {
        const ql = state.fileSearch.trim().toLowerCase();
        const filtered = state.entries.filter((e) => !ql || String(e.name || '').toLowerCase().includes(ql));
        const box = document.getElementById('m-file-list');
        if (!box) return;
        box.innerHTML = buildFilesRows(filtered);
        bindFileRowEvents(box, filtered);
      }, 150);
    };

    const pBtn = document.getElementById('m-paste-btn');
    if (pBtn) {
      pBtn.onclick = async () => {
        const cb = state.clipboard;
        const r = await API.apiPost('/api/desktop.php', {
          action: 'ajax_paste', cb_mode: cb.mode,
          src_share: cb.share, src_rel: cb.rel,
          dst_share: state.share, dst_path: state.path,
        });
        if (r && r.ok) {
          if (cb.mode === 'cut') state.clipboard = null;
          toast(t('pasted'), 'ok');
          loadFiles(state.share, state.path);
        } else {
          toast(r?.error || 'Error', 'err');
        }
      };
      document.getElementById('m-paste-clr').onclick = () => { state.clipboard = null; renderFilesTab(); };
    }
  }

  /* -------------------- TAB 2: PHOTOS & MEDIA -------------------- */
  async function loadPhotos(folder = state.photoFolder) {
    state.photoFolder = folder;
    state.photoError = '';
    try {
      const q = new URLSearchParams({ ajax_list: '1', share: 'home', path: folder });
      const res = await API.apiGet('/?' + q.toString());
      if (res && res.ok) {
        state.photoEntries = (res.entries || []).filter((e) => {
          if (e.is_dir) return false;
          const x = String(e.ext || '').toUpperCase();
          return IMG_EXTS.has(x) || VID_EXTS.has(x) || AUD_EXTS.has(x);
        });
      } else {
        state.photoEntries = [];
        state.photoError = res?.error || 'Error loading media';
      }
    } catch (_) {
      state.photoEntries = [];
      state.photoError = 'Network error';
    } finally {
      state.photoLoaded = true;
    }
    if (state.tab === 'photos') render();
  }

  function renderPhotosTab() {
    $title.textContent = t('tab_photos');
    $sub.textContent = `Home / ${state.photoFolder}`;
    $back.style.display = 'none';
    $headAct.innerHTML = `<button type="button" class="m-icon-btn" id="m-ph-ref">🔄</button>`;
    document.getElementById('m-ph-ref').onclick = () => loadPhotos(state.photoFolder);

    $fab.style.display = 'flex';
    $fab.textContent = '📷';
    $fab.onclick = () => {
      openSheet(`
        <div class="m-sheet-title">🖼️ Home / ${esc(state.photoFolder)}</div>
        <div class="m-sheet-list">
          <button type="button" class="m-sheet-item" id="ph-cam">📷 ${esc(t('take_photo'))}</button>
          <button type="button" class="m-sheet-item" id="ph-up">⬆️ ${esc(t('upload_files'))}</button>
        </div>
      `);
      document.getElementById('ph-cam').onclick = () => { closeSheet(); triggerUpload('home', state.photoFolder, true); };
      document.getElementById('ph-up').onclick = () => { closeSheet(); triggerUpload('home', state.photoFolder, false); };
    };

    if (!state.photoLoaded) {
      $content.innerHTML = `<div class="m-empty">⏳ ...</div>`;
      loadPhotos(state.photoFolder);
      return;
    }

    const folders = [
      { key: 'Pictures', label: '🖼️ Pictures' },
      { key: 'Videos', label: '🎬 Videos' },
      { key: 'Music', label: '🎵 Music' },
    ];
    const pills = folders.map((f) => `
      <button type="button" class="m-pill ${f.key === state.photoFolder ? 'active' : ''}" data-pf="${f.key}">${f.label}</button>
    `).join('');

    if (state.photoError) {
      $content.innerHTML = `<div class="m-pills">${pills}</div><div class="m-empty"><div class="m-empty-ico">⚠️</div><div>${esc(state.photoError)}</div><button type="button" class="m-btn primary sm" id="m-ph-retry" style="margin-top:10px">🔄 Retry</button></div>`;
      $content.querySelectorAll('[data-pf]').forEach((b) => { b.onclick = () => loadPhotos(b.dataset.pf); });
      document.getElementById('m-ph-retry').onclick = () => loadPhotos(state.photoFolder);
      return;
    }

    const imgsOnly = state.photoEntries.filter((e) => IMG_EXTS.has(String(e.ext || '').toUpperCase()));
    const tiles = state.photoEntries.length ? (
      state.photoFolder === 'Music'
        ? `<div class="m-list">${state.photoEntries.map((e, i) => `
            <div class="m-row" data-pidx="${i}">
              <div class="m-row-ico">🎵</div>
              <div class="m-row-info">
                <div class="m-row-name">${esc(e.name)}</div>
                <div class="m-row-meta">${fmtBytes(e.size)} · ${esc(e.mtime || '')}</div>
              </div>
            </div>`).join('')}</div>`
        : `<div class="m-grid">${state.photoEntries.map((e, i) => {
            const x = String(e.ext || '').toUpperCase();
            if (IMG_EXTS.has(x)) {
              return `<div class="m-photo-tile" data-pidx="${i}"><img loading="lazy" src="${esc(API.photoThumbUrl('home', e.rel, 280))}" alt="${esc(e.name)}"></div>`;
            }
            return `<div class="m-photo-tile" data-pidx="${i}" style="display:flex;align-items:center;justify-content:center;font-size:2rem">🎬<span class="m-vid-tag">${esc(x)}</span></div>`;
          }).join('')}</div>`
    ) : `<div class="m-empty"><div class="m-empty-ico">🖼️</div>${esc(t('empty_media'))}</div>`;

    $content.innerHTML = `<div class="m-pills">${pills}</div>${tiles}`;
    $content.querySelectorAll('[data-pf]').forEach((b) => { b.onclick = () => loadPhotos(b.dataset.pf); });
    $content.querySelectorAll('[data-pidx]').forEach((el) => {
      el.onclick = () => {
        const item = state.photoEntries[Number(el.dataset.pidx)];
        if (item) openEntry(item, 'home', imgsOnly);
      };
    });
  }

  /* -------------------- TAB 3: MAIL, CONTACTS & CALENDAR -------------------- */
  async function loadMailInit() {
    state.mailError = '';
    try {
      const r = await API.apiPost('/api/mail.php', { action: 'accounts_list' });
      if (r && r.ok) {
        state.mailAccounts = r.accounts || [];
        if (!state.mailAccountId && state.mailAccounts.length) {
          state.mailAccountId = Number(state.mailAccounts[0].id);
        }
        if (state.mailAccountId) {
          await Promise.all([loadMailFolders(), loadMailMessages()]);
        }
      } else {
        state.mailError = r?.error || 'Error loading mail';
      }
    } catch (_) {
      state.mailError = 'Network error';
    } finally {
      state.mailLoaded = true;
    }
    if (state.tab === 'mail') render();
  }

  async function loadMailFolders() {
    if (!state.mailAccountId) return;
    const r = await API.apiPost('/api/mail.php', { action: 'folders', account_id: state.mailAccountId });
    if (r && r.ok) state.mailFolders = r.folders || [];
  }

  async function loadMailMessages() {
    if (!state.mailAccountId) return;
    const r = await API.apiPost('/api/mail.php', {
      action: 'messages', account_id: state.mailAccountId,
      folder: state.mailFolder || 'INBOX', page: 1, limit: 35, query: state.mailSearch || '',
    });
    if (r && r.ok) state.mailMessages = r.messages || [];
    if (state.tab === 'mail') render();
  }

  async function loadContacts() {
    const r = await API.apiPost('/api/mail.php', { action: 'contacts_list' });
    if (r && r.ok) state.contacts = r.contacts || [];
    if (state.tab === 'mail') render();
  }

  async function loadEvents() {
    const r = await API.apiPost('/api/mail.php', { action: 'events_list' });
    if (r && r.ok) {
      state.events = r.events || [];
      state.sharedEvents = r.shared_events || [];
      state.tasks = r.tasks || [];
      state.calBirthdays = r.birthdays || [];
    }
    if (state.tab === 'mail') render();
  }

  async function openMailMessage(m) {
    openOverlay(m.subject || '(Sans objet)', `<div class="m-empty">⏳ ...</div>`);
    const r = await API.apiPost('/api/mail.php', {
      action: 'message_read', account_id: state.mailAccountId, folder: state.mailFolder, uid: m.uid,
    });
    if (!r || !r.ok) {
      openOverlay(m.subject || 'Mail', `<div class="m-empty">❌ ${esc(r?.error || 'Error')}</div>`);
      return;
    }
    const msg = r.message || r;
    const atts = msg.attachments || [];
    const attsHtml = atts.length ? `
      <div style="padding:10px 14px;border-top:1px solid var(--m-border);background:var(--m-surface)">
        <div style="font-size:.78rem;font-weight:700;color:var(--m-muted);margin-bottom:6px">📎 ${esc(t('mail_atts'))} (${atts.length})</div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${atts.map((a) => {
            const dl = API.fullUrl(`/api/mail.php?download_att=1&account_id=${encodeURIComponent(state.mailAccountId)}&folder=${encodeURIComponent(state.mailFolder)}&uid=${encodeURIComponent(m.uid)}&part_id=${encodeURIComponent(a.part_id || a.id || '')}`);
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:.84rem">
              <a href="${esc(dl)}" download style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📎 ${esc(a.filename || a.name || 'file')}</a>
              <button type="button" class="m-btn sm" data-save-att="${esc(a.part_id || a.id || '')}">💾 Home</button>
            </div>`;
          }).join('')}
        </div>
      </div>` : '';

    const hasHtml = !!(msg.body_html && String(msg.body_html).trim());
    const bodyEl = hasHtml
      ? `<iframe id="m-mail-frame" class="m-iframe-full" sandbox="allow-popups"></iframe>`
      : `<pre style="margin:0;padding:14px;white-space:pre-wrap;font-family:inherit;font-size:.92rem;flex:1">${esc(msg.body_text || '')}</pre>`;

    openOverlay(
      msg.subject || m.subject || '(Sans objet)',
      `<div style="padding:12px 14px;background:var(--m-surface);border-bottom:1px solid var(--m-border);font-size:.84rem">
        <div><strong>${esc(msg.from || m.from || '')}</strong></div>
        <div style="color:var(--m-muted);font-size:.78rem;margin-top:2px">${esc(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(msg.date || m.date || '') : (msg.date || m.date || ''))}${msg.to ? ' · → ' + esc(msg.to) : ''}</div>
      </div>
      ${bodyEl}
      ${attsHtml}`,
      `<button type="button" class="m-icon-btn" id="m-ml-reply">↩️</button>
       <button type="button" class="m-icon-btn" id="m-ml-del">🗑️</button>`
    );

    if (hasHtml) {
      const fr = document.getElementById('m-mail-frame');
      fr.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';"><style>body{font-family:-apple-system,sans-serif;margin:14px;color:#111;line-height:1.5;word-break:break-word}img{max-width:100%;height:auto}</style></head><body>${sanitizeMailHtml(msg.body_html)}</body></html>`;
    }

    document.getElementById('m-ml-reply').onclick = () => {
      closeOverlay();
      openComposeSheet({
        to: msg.reply_to || msg.from_email || msg.from || m.from || '',
        subject: String(msg.subject || m.subject || '').startsWith('Re:') ? (msg.subject || m.subject) : ('Re: ' + (msg.subject || m.subject || '')),
        in_reply_to: msg.message_id || '',
      });
    };
    document.getElementById('m-ml-del').onclick = async () => {
      if (!confirm(t('confirm_del'))) return;
      const dr = await API.apiPost('/api/mail.php', {
        action: 'message_action', account_id: state.mailAccountId, folder: state.mailFolder, uids: String(m.uid), op: 'delete',
      });
      if (dr && dr.ok) { closeOverlay(); toast(t('deleted'), 'ok'); loadMailMessages(); }
      else toast(dr?.error || 'Error', 'err');
    };
    $ovBody.querySelectorAll('[data-save-att]').forEach((b) => {
      b.onclick = async () => {
        const sr = await API.apiPost('/api/mail.php', {
          action: 'attachment_save_share', account_id: state.mailAccountId, folder: state.mailFolder,
          uid: m.uid, part_id: b.dataset.saveAtt, share: 'home', rel_dir: 'Documents',
        });
        if (sr && sr.ok) toast(t('saved') + ' (Home/Documents)', 'ok');
        else toast(sr?.error || 'Error', 'err');
      };
    });
  }

  function openComposeSheet(prefill = {}) {
    if (!state.mailAccountId) { toast(t('mail_no_acc'), 'err'); return; }
    const RTL_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
    const LTR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
    const detectDir = (txt) => {
      for (const ch of String(txt || '')) {
        if (RTL_RE.test(ch)) return 'rtl';
        if (LTR_RE.test(ch)) return 'ltr';
      }
      return null;
    };
    openSheet(`
      <div class="m-sheet-title">✉️ ${esc(t('mail_compose'))}</div>
      <form id="m-cmp-form" class="m-form">
        <label class="m-field"><span>${esc(t('mail_to'))}</span><input type="text" name="to" value="${esc(prefill.to || '')}" required></label>
        <label class="m-field"><span>${esc(t('mail_cc'))}</span><input type="text" name="cc" value="${esc(prefill.cc || '')}"></label>
        <label class="m-field"><span>${esc(t('mail_subj'))}</span><input type="text" name="subject" dir="auto" value="${esc(prefill.subject || '')}" required></label>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <span style="font-size:.78rem;color:var(--m-muted)">${esc(t('mail_body'))}</span>
          <div style="display:flex;gap:4px">
            <button type="button" class="m-btn ghost sm m-dir-btn" data-d="auto" style="padding:3px 7px;font-size:.72rem">Auto</button>
            <button type="button" class="m-btn ghost sm m-dir-btn" data-d="ltr" style="padding:3px 7px;font-size:.72rem">LTR ⇥</button>
            <button type="button" class="m-btn ghost sm m-dir-btn" data-d="rtl" style="padding:3px 7px;font-size:.72rem">⇤ RTL</button>
          </div>
        </div>
        <label class="m-field"><textarea name="body_text" rows="6" dir="auto" required></textarea></label>
        <label class="m-field"><span>📎 ${esc(t('mail_atts'))}</span><input type="file" name="atts" multiple></label>
        <div style="display:flex;gap:8px">
          <button type="button" class="m-btn ghost full" id="m-cmp-cancel">${esc(t('cancel'))}</button>
          <button type="submit" class="m-btn primary full">📤 ${esc(t('mail_send'))}</button>
        </div>
      </form>
    `);
    document.getElementById('m-cmp-cancel').onclick = closeSheet;
    const cmpForm = document.getElementById('m-cmp-form');
    const subjEl = cmpForm.subject;
    const bodyEl = cmpForm.body_text;
    let dirMode = 'auto';
    let curDir = 'ltr';
    const applyDir = (d) => {
      curDir = d === 'rtl' ? 'rtl' : 'ltr';
      bodyEl.dir = curDir;
      bodyEl.style.textAlign = curDir === 'rtl' ? 'right' : 'left';
      cmpForm.querySelectorAll('.m-dir-btn').forEach(b => {
        const active = (b.dataset.d === dirMode) || (dirMode !== 'auto' && b.dataset.d === curDir);
        b.classList.toggle('primary', active);
        b.classList.toggle('ghost', !active);
      });
    };
    const syncSubjDir = () => {
      const d = detectDir(subjEl.value);
      if (d) { subjEl.dir = d; subjEl.style.textAlign = d === 'rtl' ? 'right' : 'left'; }
    };
    subjEl.oninput = syncSubjDir;
    syncSubjDir();
    bodyEl.oninput = () => {
      if (dirMode !== 'auto') return;
      const d = detectDir(bodyEl.value);
      if (d) applyDir(d);
    };
    cmpForm.querySelectorAll('.m-dir-btn').forEach(btn => {
      btn.onclick = () => {
        dirMode = btn.dataset.d;
        if (dirMode === 'auto') applyDir(detectDir(bodyEl.value) || 'ltr');
        else applyDir(dirMode);
        bodyEl.focus();
      };
    });
    applyDir(detectDir(prefill.subject || '') || 'ltr');

    cmpForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const fd = new FormData();
      fd.append('csrf', BOOT.csrf || '');
      fd.append('action', 'send');
      fd.append('account_id', String(state.mailAccountId));
      const textVal = f.body_text.value;
      const sendDir = (dirMode === 'auto') ? (detectDir(textVal) || curDir || 'ltr') : curDir;
      fd.append('payload', JSON.stringify({
        to: f.to.value.trim(),
        cc: f.cc.value.trim(),
        subject: f.subject.value.trim(),
        body_text: textVal,
        body_html: `<div dir="${sendDir}" style="direction:${sendDir};text-align:${sendDir === 'rtl' ? 'right' : 'left'}">${esc(textVal).replace(/\n/g, '<br>')}</div>`,
        in_reply_to: prefill.in_reply_to || '',
      }));
      Array.from(f.atts.files || []).forEach((file) => fd.append('attachments[]', file, file.name));
      const resp = await fetch(API.fullUrl('/api/mail.php'), { method: 'POST', credentials: 'include', body: fd });
      const res = await resp.json().catch(() => ({ ok: false, error: 'Error' }));
      if (res && res.ok) {
        closeSheet();
        toast(res.queued_offline ? '📤 Hors-ligne : message mis en file d\'attente' : t('mail_sent'), 'ok');
        loadMailMessages();
      }
      else toast(res?.error || 'Error', 'err');
    };
  }

  function openContactSheet(ct = null) {
    const cleanPhone = String(ct?.phone || '').replace(/[^\d+]/g, '');
    const waNum = cleanPhone.replace(/^\+/, '');
    const quickBar = ct ? `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
        ${cleanPhone ? `<a href="tel:${esc(cleanPhone)}" class="m-btn ghost sm" style="text-decoration:none">📞 Appeler</a>` : ''}
        ${waNum ? `<a href="https://wa.me/${esc(waNum)}" target="_blank" rel="noopener" class="m-btn ghost sm" style="text-decoration:none">💬 WhatsApp</a>` : ''}
        ${ct.email ? `<button type="button" class="m-btn ghost sm" id="m-ct-email-go">✉️ Email</button>` : ''}
      </div>` : '';
    openSheet(`
      <div class="m-sheet-title">${ct?.favorite ? '⭐ ' : '👤 '}${esc(ct ? (ct.name || ct.email || ct.phone) : t('contact_new'))}</div>
      ${quickBar}
      <form id="m-ct-form" class="m-form">
        <label class="m-field"><span>${esc(t('name'))}</span><input type="text" name="name" value="${esc(ct?.name || '')}" required></label>
        <label class="m-field"><span>${esc(t('email'))}</span><input type="email" name="email" value="${esc(ct?.email || '')}"></label>
        <label class="m-field"><span>${esc(t('phone'))}</span><input type="tel" name="phone" value="${esc(ct?.phone || '')}"></label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="m-field"><span>Poste</span><input type="text" name="job_title" value="${esc(ct?.job_title || '')}"></label>
          <label class="m-field"><span>${esc(t('company'))}</span><input type="text" name="company" value="${esc(ct?.company || '')}"></label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="m-field"><span>Groupe</span><input type="text" name="category" value="${esc(ct?.category || '')}" placeholder="Personnel, Travail"></label>
          <label class="m-field"><span>Anniversaire</span><input type="date" name="birthday" value="${esc(ct?.birthday || '')}"></label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="m-field"><span>Rue</span><input type="text" name="address_street" value="${esc(ct?.address_street || '')}"></label>
          <label class="m-field"><span>Ville</span><input type="text" name="address_city" value="${esc(ct?.address_city || '')}"></label>
        </div>
        <label class="m-field"><span>Notes</span><textarea name="notes" rows="2">${esc(ct?.notes || '')}</textarea></label>
        <div style="display:flex;gap:14px;align-items:center;font-size:.86rem">
          <label style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" name="favorite" ${ct?.favorite ? 'checked' : ''}> ⭐ Favori</label>
          <label style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" name="is_shared" ${ct?.is_shared ? 'checked' : ''}> 🤝 Partagé</label>
        </div>
        <div style="display:flex;gap:8px">
          ${ct ? `<button type="button" class="m-btn danger" id="m-ct-del">🗑️</button>` : ''}
          <button type="button" class="m-btn ghost full" id="m-ct-cancel">${esc(t('cancel'))}</button>
          <button type="submit" class="m-btn primary full">${esc(t('save'))}</button>
        </div>
      </form>
    `);
    document.getElementById('m-ct-cancel').onclick = closeSheet;
    const emBtn = document.getElementById('m-ct-email-go');
    if (emBtn && ct?.email) emBtn.onclick = () => { closeSheet(); openComposeSheet({ to: ct.email }); };
    if (ct) {
      document.getElementById('m-ct-del').onclick = async () => {
        if (!confirm(t('confirm_del'))) return;
        const r = await API.apiPost('/api/mail.php', { action: 'contact_delete', contact_id: ct.id });
        if (r && r.ok) { closeSheet(); toast(t('deleted'), 'ok'); loadContacts(); }
      };
    }
    document.getElementById('m-ct-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const r = await API.apiPost('/api/mail.php', {
        action: 'contact_save',
        payload: JSON.stringify({
          id: ct ? ct.id : null,
          name: f.name.value.trim(),
          email: f.email.value.trim(),
          phone: f.phone.value.trim(),
          job_title: f.job_title.value.trim(),
          company: f.company.value.trim(),
          category: f.category.value.trim(),
          birthday: f.birthday.value.trim(),
          address_street: f.address_street.value.trim(),
          address_city: f.address_city.value.trim(),
          notes: f.notes.value.trim(),
          favorite: f.favorite.checked,
          is_shared: f.is_shared.checked,
          photo_data: ct?.photo_data || '',
          avatar_color: ct?.avatar_color || ''
        }),
      });
      if (r && r.ok) { closeSheet(); toast(t('saved'), 'ok'); loadContacts(); }
      else toast(r?.error || 'Error', 'err');
    };
  }

  function openEventSheet(evObj = null) {
    const today = new Date().toISOString().slice(0, 10);
    const stDef = evObj?.start_dt ? String(evObj.start_dt).slice(0, 16) : `${today}T09:00`;
    const enDef = evObj?.end_dt ? String(evObj.end_dt).slice(0, 16) : `${today}T10:00`;
    const rFreq = (String(evObj?.rrule || '').match(/FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)/i) || [])[1] || '';
    const quickLinks = evObj && (evObj.meeting_url || evObj.location) ? `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
        ${evObj.meeting_url ? `<a href="${esc(evObj.meeting_url)}" target="_blank" rel="noopener" class="m-btn primary sm" style="text-decoration:none">🎥 Rejoindre visio</a>` : ''}
        ${evObj.location ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(evObj.location)}" target="_blank" rel="noopener" class="m-btn ghost sm" style="text-decoration:none">🗺️ Carte</a>` : ''}
      </div>` : '';
    openSheet(`
      <div class="m-sheet-title">📅 ${esc(evObj ? evObj.title : t('event_new'))}</div>
      ${quickLinks}
      <form id="m-ev-form" class="m-form">
        <label class="m-field"><span>${esc(t('title'))}</span><input type="text" name="title" value="${esc(evObj?.title || '')}" required></label>
        <label class="m-field"><span>${esc(t('start'))}</span><input type="datetime-local" name="start_dt" value="${esc(stDef)}" required></label>
        <label class="m-field"><span>${esc(t('end'))}</span><input type="datetime-local" name="end_dt" value="${esc(enDef)}" required></label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="m-field"><span>Catégorie</span>
            <select name="category">
              <option value="blue" ${(evObj?.category || 'blue') === 'blue' ? 'selected' : ''}>🔵 Travail</option>
              <option value="green" ${evObj?.category === 'green' ? 'selected' : ''}>🟢 Personnel</option>
              <option value="amber" ${evObj?.category === 'amber' ? 'selected' : ''}>🟡 Rappel</option>
              <option value="red" ${evObj?.category === 'red' ? 'selected' : ''}>🔴 Urgent</option>
              <option value="purple" ${evObj?.category === 'purple' ? 'selected' : ''}>🟣 Famille</option>
            </select>
          </label>
          <label class="m-field"><span>🔔 Rappel</span>
            <select name="reminder_min">
              <option value="0" ${!evObj?.reminder_min ? 'selected' : ''}>Aucun</option>
              <option value="15" ${evObj?.reminder_min == 15 ? 'selected' : ''}>15 min</option>
              <option value="30" ${evObj?.reminder_min == 30 ? 'selected' : ''}>30 min</option>
              <option value="60" ${evObj?.reminder_min == 60 ? 'selected' : ''}>1 heure</option>
              <option value="1440" ${evObj?.reminder_min == 1440 ? 'selected' : ''}>1 jour</option>
            </select>
          </label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label class="m-field"><span>🔁 Récurrence</span>
            <select name="rrule_freq">
              <option value="" ${!rFreq ? 'selected' : ''}>Aucune</option>
              <option value="DAILY" ${rFreq === 'DAILY' ? 'selected' : ''}>Quotidienne</option>
              <option value="WEEKLY" ${rFreq === 'WEEKLY' ? 'selected' : ''}>Hebdomadaire</option>
              <option value="MONTHLY" ${rFreq === 'MONTHLY' ? 'selected' : ''}>Mensuelle</option>
              <option value="YEARLY" ${rFreq === 'YEARLY' ? 'selected' : ''}>Annuelle</option>
            </select>
          </label>
          <label class="m-field"><span>${esc(t('location'))}</span><input type="text" name="location" value="${esc(evObj?.location || '')}"></label>
        </div>
        <label class="m-field"><span>🎥 Visio URL</span><input type="url" name="meeting_url" value="${esc(evObj?.meeting_url || '')}" placeholder="https://meet.jit.si/..."></label>
        <label class="m-field"><span>Notes</span><textarea name="description" rows="2">${esc(evObj?.description || '')}</textarea></label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:.86rem"><input type="checkbox" name="is_shared" ${evObj?.is_shared ? 'checked' : ''}> 🤝 Partager avec IsrBox</label>
        <div style="display:flex;gap:8px">
          ${evObj && !evObj.readonly_shared ? `<button type="button" class="m-btn danger" id="m-ev-del">🗑️</button>` : ''}
          <button type="button" class="m-btn ghost full" id="m-ev-cancel">${esc(t('cancel'))}</button>
          ${!evObj?.readonly_shared ? `<button type="submit" class="m-btn primary full">${esc(t('save'))}</button>` : ''}
        </div>
      </form>
    `);
    document.getElementById('m-ev-cancel').onclick = closeSheet;
    if (evObj && !evObj.readonly_shared) {
      document.getElementById('m-ev-del').onclick = async () => {
        if (!confirm(t('confirm_del'))) return;
        const r = await API.apiPost('/api/mail.php', { action: 'event_delete', event_id: evObj.id });
        if (r && r.ok) { closeSheet(); toast(t('deleted'), 'ok'); loadEvents(); }
      };
    }
    document.getElementById('m-ev-form').onsubmit = async (ev) => {
      ev.preventDefault();
      if (evObj?.readonly_shared) return;
      const f = ev.target;
      const r = await API.apiPost('/api/mail.php', {
        action: 'event_save',
        payload: JSON.stringify({
          id: evObj ? evObj.id : null,
          title: f.title.value.trim(),
          start_dt: f.start_dt.value,
          end_dt: f.end_dt.value,
          location: f.location.value.trim(),
          meeting_url: f.meeting_url.value.trim(),
          category: f.category.value || 'blue',
          reminder_min: Number(f.reminder_min.value || 0),
          rrule: f.rrule_freq.value ? `FREQ=${f.rrule_freq.value}` : '',
          description: f.description.value.trim(),
          is_shared: f.is_shared.checked,
        }),
      });
      if (r && r.ok) { closeSheet(); toast(t('saved'), 'ok'); loadEvents(); }
      else toast(r?.error || 'Error', 'err');
    };
  }

  function renderMailTab() {
    $title.textContent = t('tab_mail');
    $sub.textContent = state.mailSub === 'inbox' ? state.mailFolder : (state.mailSub === 'contacts' ? t('mail_contacts') : t('mail_calendar'));
    $back.style.display = 'none';
    $headAct.innerHTML = `<button type="button" class="m-icon-btn" id="m-ml-ref">🔄</button>`;
    document.getElementById('m-ml-ref').onclick = () => {
      if (state.mailSub === 'inbox') loadMailMessages();
      else if (state.mailSub === 'contacts') loadContacts();
      else loadEvents();
    };

    $fab.style.display = 'flex';
    $fab.textContent = state.mailSub === 'inbox' ? '✏️' : '＋';
    $fab.onclick = () => {
      if (state.mailSub === 'inbox') openComposeSheet();
      else if (state.mailSub === 'contacts') openContactSheet(null);
      else openEventSheet(null);
    };

    const subPills = `
      <div class="m-pills">
        <button type="button" class="m-pill ${state.mailSub === 'inbox' ? 'active' : ''}" data-msub="inbox">📥 ${esc(t('mail_inbox'))}</button>
        <button type="button" class="m-pill ${state.mailSub === 'contacts' ? 'active' : ''}" data-msub="contacts">👥 ${esc(t('mail_contacts'))}</button>
        <button type="button" class="m-pill ${state.mailSub === 'calendar' ? 'active' : ''}" data-msub="calendar">📅 ${esc(t('mail_calendar'))}</button>
      </div>`;

    if (state.mailSub === 'inbox') {
      if (!state.mailLoaded) {
        $content.innerHTML = subPills + `<div class="m-empty">⏳ ...</div>`;
        bindMailSubPills();
        loadMailInit();
        return;
      }
      if (state.mailError) {
        $content.innerHTML = subPills + `<div class="m-empty"><div class="m-empty-ico">⚠️</div><div>${esc(state.mailError)}</div><button type="button" class="m-btn primary sm" id="m-ml-retry" style="margin-top:10px">🔄 Retry</button></div>`;
        bindMailSubPills();
        document.getElementById('m-ml-retry').onclick = () => { state.mailLoaded = false; renderMailTab(); };
        return;
      }
      if (!state.mailAccounts.length) {
        $content.innerHTML = subPills + `<div class="m-empty"><div class="m-empty-ico">✉️</div>${esc(t('mail_no_acc'))}</div>`;
        bindMailSubPills();
        return;
      }
      const accOpts = state.mailAccounts.map((a) => `<option value="${a.id}" ${Number(a.id) === state.mailAccountId ? 'selected' : ''}>${esc(a.label || a.email)}</option>`).join('');
      const fldOpts = (state.mailFolders.length ? state.mailFolders : [{ name: 'INBOX' }]).map((f) => {
        const fn = f.name || f.id || 'INBOX';
        return `<option value="${esc(fn)}" ${fn === state.mailFolder ? 'selected' : ''}>${esc(f.label || fn)}</option>`;
      }).join('');
      const rows = state.mailMessages.length ? state.mailMessages.map((m, i) => {
        const letter = esc(String(m.from || '?').replace(/^["'<]+/, '').slice(0, 1).toUpperCase() || '?');
        const unread = !m.seen;
        return `
          <div class="m-mail-row ${unread ? 'unread' : ''}" data-midx="${i}">
            <div class="m-mail-avatar">${letter}</div>
            <div class="m-mail-body">
              <div class="m-mail-top">
                <span class="m-mail-from">${esc(m.from || '')}</span>
                <span class="m-mail-date">${esc(typeof fmtUserSmartDate === 'function' ? fmtUserSmartDate(m.date || m.date_short || '') : (m.date_short || m.date || ''))}</span>
              </div>
              <div class="m-mail-subj">${m.has_attachments ? '📎 ' : ''}${esc(m.subject || '(Sans objet)')}</div>
              ${m.snippet ? `<div class="m-mail-snip">${esc(m.snippet)}</div>` : ''}
            </div>
          </div>`;
      }).join('') : `<div class="m-empty"><div class="m-empty-ico">📭</div>—</div>`;

      $content.innerHTML = `
        ${subPills}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
          <select id="m-ml-acc" class="m-input">${accOpts}</select>
          <select id="m-ml-fld" class="m-input">${fldOpts}</select>
        </div>
        <div class="m-list">${rows}</div>
      `;
      bindMailSubPills();
      document.getElementById('m-ml-acc').onchange = async (e) => {
        state.mailAccountId = Number(e.target.value);
        state.mailFolder = 'INBOX';
        await loadMailFolders();
        await loadMailMessages();
      };
      document.getElementById('m-ml-fld').onchange = (e) => { state.mailFolder = e.target.value; loadMailMessages(); };
      $content.querySelectorAll('[data-midx]').forEach((el) => {
        el.onclick = () => { const m = state.mailMessages[Number(el.dataset.midx)]; if (m) openMailMessage(m); };
      });
    } else if (state.mailSub === 'contacts') {
      const cq = (state.contactSearch || '').trim().toLowerCase();
      const visContacts = state.contacts
        .map((c, idx) => ({ c, idx }))
        .filter(({ c }) => !cq || `${c.name || ''} ${c.email || ''} ${c.phone || ''} ${c.company || ''} ${c.category || ''}`.toLowerCase().includes(cq))
        .sort((a, b) => (b.c.favorite ? 1 : 0) - (a.c.favorite ? 1 : 0) || (a.c.name || '').localeCompare(b.c.name || ''));
      const rows = visContacts.length ? visContacts.map(({ c, idx }) => {
        const av = c.photo_data
          ? `<img src="${esc(c.photo_data)}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0" alt="">`
          : `<div class="m-mail-avatar" style="background:${esc(c.avatar_color || '#0d9488')};color:#fff">${esc((c.name || c.email || c.phone || '?')[0].toUpperCase())}</div>`;
        const cleanPh = String(c.phone || '').replace(/[^\d+]/g, '');
        const waNum = cleanPh.replace(/^\+/, '');
        return `
        <div class="m-row" data-cidx="${idx}">
          ${av}
          <div class="m-row-info">
            <div class="m-row-name">${c.favorite ? '⭐ ' : ''}${esc(c.name || c.email || c.phone)}</div>
            <div class="m-row-meta">${esc(c.email || c.phone || '')}${c.company ? ' · ' + esc(c.company) : ''}</div>
          </div>
          <div style="display:flex;gap:4px;flex-shrink:0">
            ${cleanPh ? `<a class="m-icon-btn" href="tel:${esc(cleanPh)}" onclick="event.stopPropagation()" style="text-decoration:none">📞</a>` : ''}
            ${waNum ? `<a class="m-icon-btn" href="https://wa.me/${esc(waNum)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="text-decoration:none">💬</a>` : ''}
            ${c.email ? `<button type="button" class="m-icon-btn" data-cmail="${idx}">✉️</button>` : ''}
          </div>
        </div>`;
      }).join('') : `<div class="m-empty"><div class="m-empty-ico">👥</div>—</div>`;
      $content.innerHTML = `${subPills}
        <input type="search" id="m-ct-search" class="m-input" placeholder="🔍 Rechercher un contact..." value="${esc(state.contactSearch || '')}" style="margin-bottom:8px">
        <div class="m-list">${rows}</div>`;
      bindMailSubPills();
      const sInp = document.getElementById('m-ct-search');
      if (sInp) {
        sInp.oninput = () => {
          state.contactSearch = sInp.value;
          const pos = sInp.selectionStart;
          renderMailTab();
          const next = document.getElementById('m-ct-search');
          if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (_) {} }
        };
      }
      $content.querySelectorAll('[data-cidx]').forEach((el) => {
        el.onclick = (ev) => {
          if (ev.target.closest('[data-cmail], a')) return;
          openContactSheet(state.contacts[Number(el.dataset.cidx)]);
        };
      });
      $content.querySelectorAll('[data-cmail]').forEach((b) => {
        b.onclick = (ev) => {
          ev.stopPropagation();
          const c = state.contacts[Number(b.dataset.cmail)];
          if (c && c.email) openComposeSheet({ to: c.email });
        };
      });
    } else {
      const catHex = { blue: '#3b82f6', green: '#22c55e', amber: '#f59e0b', red: '#ef4444', purple: '#a855f7' };
      const allEvs = [...(state.events || []), ...(state.sharedEvents || [])].sort((a, b) => String(a.start_dt || '').localeCompare(String(b.start_dt || '')));
      const rows = allEvs.length ? allEvs.map((e, i) => `
        <div class="m-row" data-eidx="${i}" style="border-left:4px solid ${catHex[e.category] || '#3b82f6'}">
          <div class="m-row-ico">${e.rrule ? '🔁' : '📅'}</div>
          <div class="m-row-info">
            <div class="m-row-name">${esc(e.title)}${e.readonly_shared ? ' 🤝' : ''}</div>
            <div class="m-row-meta">${esc(String(e.start_dt || '').replace('T', ' ').slice(0, 16))}${e.location ? ' · 📍 ' + esc(e.location) : ''}${e.reminder_min > 0 ? ' · 🔔' : ''}</div>
          </div>
          ${e.meeting_url ? `<a class="m-icon-btn" href="${esc(e.meeting_url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="text-decoration:none">🎥</a>` : ''}
        </div>`).join('') : `<div class="m-empty"><div class="m-empty-ico">📅</div>—</div>`;
      const openTasks = (state.tasks || []).filter(tk => !tk.completed);
      const tasksHtml = openTasks.length ? `
        <div style="font-size:.76rem;font-weight:700;color:var(--m-muted);margin:12px 4px 6px;text-transform:uppercase">☑️ Tâches (${openTasks.length})</div>
        <div class="m-list">
          ${openTasks.map(tk => `
            <div class="m-row" data-tkid="${tk.id}">
              <input type="checkbox" class="m-tk-cb" data-tkid="${tk.id}">
              <div class="m-row-info">
                <div class="m-row-name">${tk.priority === 'high' ? '🔴 ' : ''}${esc(tk.title)}</div>
                ${tk.due_date ? `<div class="m-row-meta">📅 ${esc(tk.due_date)}</div>` : ''}
              </div>
            </div>`).join('')}
        </div>` : '';
      $content.innerHTML = `${subPills}<div class="m-list">${rows}</div>${tasksHtml}`;
      bindMailSubPills();
      $content.querySelectorAll('[data-eidx]').forEach((el) => {
        el.onclick = (ev) => {
          if (ev.target.closest('a')) return;
          openEventSheet(allEvs[Number(el.dataset.eidx)]);
        };
      });
      $content.querySelectorAll('.m-tk-cb').forEach((cb) => {
        cb.onclick = async (ev) => {
          ev.stopPropagation();
          const r = await API.apiPost('/api/mail.php', { action: 'task_toggle', task_id: cb.dataset.tkid });
          if (r && r.ok) loadEvents();
        };
      });
    }
  }

  function bindMailSubPills() {
    $content.querySelectorAll('[data-msub]').forEach((b) => {
      b.onclick = () => {
        state.mailSub = b.dataset.msub;
        if (state.mailSub === 'contacts') loadContacts();
        else if (state.mailSub === 'calendar') loadEvents();
        else render();
      };
    });
  }

  /* -------------------- TAB 4: DOCS (OFFICE & PDF) -------------------- */
  async function loadDocs() {
    state.docsError = '';
    try {
      const q = new URLSearchParams({ ajax_list: '1', share: 'home', path: 'Documents' });
      const res = await API.apiGet('/?' + q.toString());
      if (res && res.ok) {
        state.docsEntries = (res.entries || []).filter((e) => {
          if (e.is_dir) return false;
          const x = String(e.ext || '').toUpperCase();
          return x === 'PDF' || OFFICE_EXTS.has(x) || TEXT_EXTS.has(x) || x === 'EPUB';
        });
      } else {
        state.docsEntries = [];
        state.docsError = res?.error || 'Error loading documents';
      }
    } catch (_) {
      state.docsEntries = [];
      state.docsError = 'Network error';
    } finally {
      state.docsLoaded = true;
    }
    if (state.tab === 'docs') render();
  }

  async function mNotesApi(action, params = {}) {
    const fd = new FormData();
    fd.append('csrf_token', BOOT.csrf || '');
    fd.append('action', action);
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    });
    const r = await fetch('/api/notes.php', { method: 'POST', body: fd });
    return await r.json();
  }

  function renderDocsTab() {
    const subMode = state.docsSub || 'docs';
    const switcherHtml = `
      <div style="display:flex;gap:6px;margin-bottom:10px;">
        <button type="button" class="m-btn ${subMode === 'docs' ? 'primary' : ''}" data-dsub="docs" style="flex:1;padding:8px;">📄 Docs</button>
        <button type="button" class="m-btn ${subMode === 'notes' ? 'primary' : ''}" data-dsub="notes" style="flex:1;padding:8px;">🗒️ Notes</button>
      </div>
    `;
    const wireSwitcher = () => {
      $content.querySelectorAll('[data-dsub]').forEach((b) => {
        b.onclick = () => {
          state.docsSub = b.dataset.dsub;
          renderDocsTab();
        };
      });
    };

    if (subMode === 'notes') {
      renderMobileNotesTab(switcherHtml, wireSwitcher);
      return;
    }

    $title.textContent = t('docs_title');
    $sub.textContent = 'Home / Documents · ' + t('docs_sub');
    $back.style.display = 'none';
    $headAct.innerHTML = `<button type="button" class="m-icon-btn" id="m-doc-ref">🔄</button>`;
    document.getElementById('m-doc-ref').onclick = loadDocs;

    $fab.style.display = 'flex';
    $fab.textContent = '⬆️';
    $fab.onclick = () => triggerUpload('home', 'Documents', false);

    if (!state.docsLoaded) {
      $content.innerHTML = `${switcherHtml}<div class="m-empty">⏳ ...</div>`;
      wireSwitcher();
      loadDocs();
      return;
    }

    const creators = BOOT.officeReady ? `
      <div class="m-doc-creators">
        <button type="button" class="m-doc-btn" data-newdoc="docx"><span>📘</span>Word</button>
        <button type="button" class="m-doc-btn" data-newdoc="xlsx"><span>📗</span>Excel</button>
        <button type="button" class="m-doc-btn" data-newdoc="pptx"><span>📙</span>Slides</button>
      </div>` : `<div class="m-alert info">ℹ️ ${esc(t('office_off'))}</div>`;

    if (state.docsError) {
      $content.innerHTML = `${switcherHtml}${creators}<div class="m-empty"><div class="m-empty-ico">⚠️</div><div>${esc(state.docsError)}</div><button type="button" class="m-btn primary sm" id="m-doc-retry" style="margin-top:10px">🔄 Retry</button></div>`;
      wireSwitcher();
      $content.querySelectorAll('[data-newdoc]').forEach((b) => {
        b.onclick = () => showNewOfficeDocSheet(b.dataset.newdoc, 'home', 'Documents');
      });
      document.getElementById('m-doc-retry').onclick = loadDocs;
      return;
    }

    const rows = state.docsEntries.length ? state.docsEntries.map((e, i) => `
      <div class="m-row" data-didx="${i}">
        <div class="m-row-ico">${fileIcon(e)}</div>
        <div class="m-row-info">
          <div class="m-row-name">${esc(e.name)}</div>
          <div class="m-row-meta">${esc(e.ext || '')} · ${fmtBytes(e.size)} · ${esc(e.mtime || '')}</div>
        </div>
        <button type="button" class="m-row-more" data-dmore="${i}">⋮</button>
      </div>`).join('') : `<div class="m-empty"><div class="m-empty-ico">📄</div>${esc(t('empty_dir'))}</div>`;

    $content.innerHTML = `${switcherHtml}${creators}<div class="m-list">${rows}</div>`;
    wireSwitcher();
    $content.querySelectorAll('[data-newdoc]').forEach((b) => {
      b.onclick = () => showNewOfficeDocSheet(b.dataset.newdoc, 'home', 'Documents');
    });
    $content.querySelectorAll('[data-didx]').forEach((el) => {
      el.onclick = (ev) => {
        if (ev.target.closest('.m-row-more')) return;
        const item = state.docsEntries[Number(el.dataset.didx)];
        if (item) openEntry(item, 'home', state.docsEntries);
      };
    });
    $content.querySelectorAll('[data-dmore]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const item = state.docsEntries[Number(b.dataset.dmore)];
        if (item) showEntryActions(item, 'home', loadDocs);
      };
    });
  }

  async function renderMobileNotesTab(switcherHtml, wireSwitcher) {
    $title.textContent = 'IsrBox Notes';
    $sub.textContent = 'Notes, Checklists & Post-it';
    $back.style.display = 'none';
    $headAct.innerHTML = `<button type="button" class="m-icon-btn" id="m-notes-ref">🔄</button>`;
    document.getElementById('m-notes-ref').onclick = () => renderDocsTab();

    $fab.style.display = 'flex';
    $fab.textContent = '＋';
    $fab.onclick = () => openMobileNoteSheet(null);

    $content.innerHTML = `${switcherHtml}<div class="m-empty">⏳ ...</div>`;
    wireSwitcher();

    try {
      const res = await mNotesApi('workspace');
      if (!res || !res.ok) {
        $content.innerHTML = `${switcherHtml}<div class="m-empty">⚠️ ${esc((res && res.error) || 'Erreur')}</div>`;
        wireSwitcher();
        return;
      }
      const notes = (res.notes || []).filter((n) => !n.trashed && !n.archived);
      const colorMap = {
        default: 'transparent', yellow: 'rgba(234,179,8,.16)', green: 'rgba(34,197,94,.16)',
        blue: 'rgba(56,189,248,.16)', pink: 'rgba(236,72,153,.16)', purple: 'rgba(168,85,247,.16)',
        orange: 'rgba(249,115,22,.16)', teal: 'rgba(20,184,166,.16)',
      };
      const cardsHtml = notes.length ? notes.map((n) => {
        const bg = colorMap[n.color] || 'transparent';
        const badges = [
          n.pinned ? '⭐' : '',
          n.desktop_sticky ? '📌' : '',
          n.access !== 'owner' ? `👥 ${esc(n.owner)}` : ((n.shares && n.shares.length) ? `👥 ${n.shares.length}` : ''),
        ].filter(Boolean).join(' ');
        let bodyPreview = '';
        if (n.kind === 'checklist') {
          bodyPreview = (n.checklist || []).slice(0, 4).map((it, idx) => `
            <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;margin:2px 0;" data-mchk-stop="1">
              <input type="checkbox" class="m-note-chk" data-nid="${n.id}" data-idx="${idx}" ${it.done ? 'checked' : ''}>
              <span style="${it.done ? 'text-decoration:line-through;opacity:.55;' : ''}">${esc(it.text || '')}</span>
            </label>`).join('');
        } else {
          bodyPreview = `<div style="font-size:.82rem;opacity:.82;white-space:pre-wrap;max-height:76px;overflow:hidden;">${esc(String(n.content_md || '').slice(0, 180))}</div>`;
        }
        return `
          <div class="m-card m-note-card" data-nid="${n.id}" style="background:${bg};padding:12px;margin-bottom:10px;border-radius:12px;border:1px solid rgba(127,127,127,.22);cursor:pointer;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;">
              <strong style="font-size:.92rem;">${esc(n.title || 'Sans titre')}</strong>
              <span style="font-size:.76rem;opacity:.8;">${badges}</span>
            </div>
            ${bodyPreview}
          </div>`;
      }).join('') : `<div class="m-empty"><div class="m-empty-ico">🗒️</div><div>Aucune note</div></div>`;

      $content.innerHTML = `${switcherHtml}<div style="padding:2px 0 60px;">${cardsHtml}</div>`;
      wireSwitcher();

      $content.querySelectorAll('.m-note-chk').forEach((chk) => {
        chk.onchange = async (e) => {
          e.stopPropagation();
          await mNotesApi('check_toggle', { note_id: chk.dataset.nid, idx: chk.dataset.idx });
          renderDocsTab();
        };
      });
      $content.querySelectorAll('.m-note-card').forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest('[data-mchk-stop="1"]')) return;
          const note = notes.find((x) => x.id === Number(card.dataset.nid));
          if (note) openMobileNoteSheet(note);
        };
      });
    } catch (err) {
      $content.innerHTML = `${switcherHtml}<div class="m-empty">⚠️ ${esc(err.message || 'Erreur')}</div>`;
      wireSwitcher();
    }
  }

  function openMobileNoteSheet(note) {
    const isEdit = !!(note && note.id);
    const canEdit = !note || note.access === 'owner' || note.access === 'edit';
    const isOwner = !note || note.access === 'owner';
    const kind = (note && note.kind) || 'note';
    const bodyText = kind === 'checklist'
      ? (note.checklist || []).map((c) => `${c.done ? '[x] ' : ''}${c.text}`).join('\n')
      : String((note && note.content_md) || '');
    const color = (note && note.color) || 'yellow';

    openSheet(`
      <div class="m-sheet-title">🗒️ ${isEdit ? esc(note.title || 'Note') : 'Nouvelle note'}</div>
      <div style="display:flex;flex-direction:column;gap:10px;padding:6px 0 12px;">
        <input type="text" id="mn-title" value="${esc((note && note.title) || '')}" placeholder="Titre…" ${canEdit ? '' : 'readonly'} style="padding:10px;border-radius:10px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;font-weight:700;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <select id="mn-kind" ${canEdit ? '' : 'disabled'} style="padding:7px 10px;border-radius:8px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;">
            <option value="note" ${kind === 'note' ? 'selected' : ''}>📝 Note</option>
            <option value="checklist" ${kind === 'checklist' ? 'selected' : ''}>☑️ Checklist (1 ligne = 1 tâche)</option>
          </select>
          <select id="mn-color" ${canEdit ? '' : 'disabled'} style="padding:7px 10px;border-radius:8px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;">
            ${['default', 'yellow', 'green', 'blue', 'pink', 'purple', 'orange', 'teal'].map((c) => `<option value="${c}" ${c === color ? 'selected' : ''}>🎨 ${c}</option>`).join('')}
          </select>
          ${isOwner ? `<label style="display:inline-flex;align-items:center;gap:5px;font-size:.82rem;"><input type="checkbox" id="mn-sticky" ${note && note.desktop_sticky ? 'checked' : ''}> 📌 Post-it Bureau</label>` : ''}
        </div>
        <textarea id="mn-body" rows="8" placeholder="Contenu…" ${canEdit ? '' : 'readonly'} style="padding:10px;border-radius:10px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;font-family:inherit;line-height:1.45;">${esc(bodyText)}</textarea>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          ${isEdit && isOwner ? `<button type="button" class="m-btn" id="mn-trash" style="color:#f87171;">🗑️ Corbeille</button>` : ''}
          ${canEdit ? `<button type="button" class="m-btn primary" id="mn-save">💾 Enregistrer</button>` : ''}
        </div>
      </div>
    `);

    const saveBtn = document.getElementById('mn-save');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const k = document.getElementById('mn-kind').value;
        const raw = document.getElementById('mn-body').value || '';
        const checklist = k === 'checklist'
          ? raw.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => ({
              done: /^\[x\]/i.test(l),
              text: l.replace(/^\[[ xX]\]\s*/, '').trim(),
            }))
          : [];
        const r = await mNotesApi('save', {
          payload: {
            id: isEdit ? note.id : 0,
            notebook_id: (note && note.notebook_id) || 0,
            title: document.getElementById('mn-title').value.trim(),
            kind: k,
            content_md: k === 'note' ? raw : '',
            checklist,
            color: document.getElementById('mn-color').value,
            tags: (note && note.tags) || [],
            pinned: !!(note && note.pinned),
            desktop_sticky: isOwner ? !!document.getElementById('mn-sticky')?.checked : false,
            remind_at: (note && note.remind_at) || '',
          },
        });
        if (r && r.ok) {
          closeSheet();
          toast('Note enregistrée', 'ok');
          renderDocsTab();
        } else {
          toast((r && r.error) || 'Erreur', 'err');
        }
      };
    }

    const trashBtn = document.getElementById('mn-trash');
    if (trashBtn && isEdit) {
      trashBtn.onclick = async () => {
        await mNotesApi('note_action', { note_id: note.id, op: 'trash' });
        closeSheet();
        toast('Déplacée dans la corbeille', 'ok');
        renderDocsTab();
      };
    }
  }

  /* -------------------- TAB 5: ACCOUNT & TOOLS -------------------- */
  async function loadAccountExtras() {
    state.accountLoaded = true;
    try {
      const [r2fa, rWd] = await Promise.all([
        API.apiPost('/api/security.php', { action: '2fa_status' }),
        API.apiPost('/api/security.php', { action: 'webdav_status' }),
      ]);
      if (r2fa && r2fa.ok) state.tfaStatus = r2fa;
      if (rWd && rWd.ok) state.webdavStatus = rWd;
    } catch (_) {}
    if (state.tab === 'account') render();
  }

  async function openWireGuardSheet() {
    openSheet(`<div class="m-sheet-title">🔒 ${esc(t('wg_vpn'))}</div><div class="m-empty">⏳ ...</div>`);
    const r = await API.apiPost('/api/desktop.php', { action: 'ajax_wg_my_config' });
    if (!r || !r.ok || !r.config_text) {
      openSheet(`<div class="m-sheet-title">🔒 WireGuard</div><div class="m-alert warn">${esc(r?.error || 'WireGuard VPN not configured for your account.')}</div>`);
      return;
    }
    const dl = API.fullUrl('/?download_wg=1');
    openSheet(`
      <div class="m-sheet-title">🔒 ${esc(t('wg_vpn'))}</div>
      ${r.qr_data_uri ? `<div style="text-align:center;margin-bottom:12px"><img src="${esc(r.qr_data_uri)}" alt="QR" style="max-width:220px;border-radius:12px;background:#fff;padding:8px"></div>` : ''}
      <a class="m-btn primary full" href="${esc(dl)}" download>⬇️ .conf</a>
    `);
  }

  function openChangePassSheet() {
    openSheet(`
      <div class="m-sheet-title">🔑 ${esc(t('change_pass'))}</div>
      <form id="m-pw-form" class="m-form">
        <label class="m-field"><span>${esc(t('old_pass'))}</span><input type="password" name="old_pass" required></label>
        <label class="m-field"><span>${esc(t('new_pass'))}</span><input type="password" name="new_pass" minlength="6" required></label>
        <label class="m-field"><span>${esc(t('confirm_pass'))}</span><input type="password" name="confirm_pass" minlength="6" required></label>
        <div style="display:flex;gap:8px">
          <button type="button" class="m-btn ghost full" id="m-pw-cancel">${esc(t('cancel'))}</button>
          <button type="submit" class="m-btn primary full">${esc(t('save'))}</button>
        </div>
      </form>
    `);
    document.getElementById('m-pw-cancel').onclick = closeSheet;
    document.getElementById('m-pw-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const r = await API.apiPost('/api/desktop.php', {
        action: 'ajax_change_own_pass',
        old_pass: f.old_pass.value, new_pass: f.new_pass.value, confirm_pass: f.confirm_pass.value,
      });
      if (r && r.ok) { closeSheet(); toast(t('saved'), 'ok'); }
      else toast(r?.error || 'Error', 'err');
    };
  }

  function renderAccountTab() {
    $title.textContent = t('tab_account');
    $sub.textContent = `${BOOT.user} · ${BOOT.hostname}`;
    $back.style.display = 'none';
    $headAct.innerHTML = '';
    $fab.style.display = 'none';

    if (!state.accountLoaded && !BOOT.force2fa) {
      loadAccountExtras();
    }

    const q = state.userQuota || {};
    const qPct = q.hard_kb > 0 ? Math.min(100, Math.round((q.used_kb / q.hard_kb) * 100)) : 0;
    const curTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isIOS = /iPad|iPhone|iPod/i.test(navigator.userAgent);

    const wd = state.webdavStatus || {};
    const wdUrl = `${window.location.origin}${wd.url_path || '/webdav/'}`;

    $content.innerHTML = `
      <div class="m-card" style="display:flex;align-items:center;gap:14px">
        <div class="m-mail-avatar" style="width:52px;height:52px;font-size:1.35rem">${esc(String(BOOT.user || 'U').slice(0, 1).toUpperCase())}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:700;font-size:1.05rem">${esc(BOOT.user)}</div>
          <div style="font-size:.8rem;color:var(--m-muted)">${esc(BOOT.hostname)} · v${esc(BOOT.version)}</div>
        </div>
        <span class="m-badge ${BOOT.isAdmin ? 'ok' : ''}">${BOOT.isAdmin ? '🛡️ Admin' : '👤 User'}</span>
      </div>

      <div class="m-card">
        <div class="m-card-head">
          <h2>💾 ${esc(t('account_quota'))}</h2>
          <span class="m-badge">${fmtKb(q.used_kb)} ${q.hard_kb > 0 ? '/ ' + fmtKb(q.hard_kb) : '/ ∞'}</span>
        </div>
        <div class="m-progress ${qPct >= 95 ? 'crit' : (qPct >= 80 ? 'warn' : '')}"><div style="width:${q.hard_kb > 0 ? qPct : 12}%"></div></div>
        ${(state.groupQuotas || []).map((g) => {
          const gp = g.hard_kb > 0 ? Math.min(100, Math.round((g.used_kb / g.hard_kb) * 100)) : 0;
          return `<div style="margin-top:10px;font-size:.8rem;display:flex;justify-content:space-between"><span>👥 ${esc(g.label)}</span><span>${fmtKb(g.used_kb)} ${g.hard_kb > 0 ? '/ ' + fmtKb(g.hard_kb) : '/ ∞'}</span></div>
            <div class="m-progress" style="margin-top:4px"><div style="width:${g.hard_kb > 0 ? gp : 8}%"></div></div>`;
        }).join('')}
      </div>

      <div class="m-card">
        <div class="m-card-head"><h2>📲 ${esc(t('account_install'))}</h2></div>
        ${isStandalone
          ? `<span class="m-badge ok">✅ ${esc(t('install_done'))}</span>`
          : (state.deferredInstallPrompt
            ? `<button type="button" class="m-btn primary full" id="m-pwa-install">${esc(t('install_now'))}</button>`
            : `<div style="font-size:.82rem;color:var(--m-muted)">${esc(isIOS ? t('install_ios') : t('install_android'))}</div>`)}
      </div>

      <div class="m-card">
        <div class="m-card-head"><h2>🎨 ${esc(t('account_theme'))}</h2></div>
        <div class="m-seg">
          <button type="button" class="${curTheme === 'light' ? 'active' : ''}" data-th="light">${esc(t('theme_light'))}</button>
          <button type="button" class="${curTheme === 'mid' ? 'active' : ''}" data-th="mid">${esc(t('theme_mid'))}</button>
          <button type="button" class="${curTheme === 'dark' ? 'active' : ''}" data-th="dark">${esc(t('theme_dark'))}</button>
        </div>
        <div class="m-card-head" style="margin-top:14px"><h2>🌍 ${esc(t('account_lang'))}</h2></div>
        <div class="m-seg">
          <button type="button" class="${curLang === 'fr' ? 'active' : ''}" data-lg="fr">🇫🇷 Français</button>
          <button type="button" class="${curLang === 'en' ? 'active' : ''}" data-lg="en">🇬🇧 English</button>
          <button type="button" class="${curLang === 'es' ? 'active' : ''}" data-lg="es">🇪🇸 Español</button>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card-head">
          <h2>🔐 ${esc(t('account_sec'))}</h2>
          <span class="m-badge ${state.tfaStatus && state.tfaStatus.enabled ? 'ok' : 'warn'}">2FA: ${state.tfaStatus && state.tfaStatus.enabled ? 'ON' : 'OFF'}</span>
        </div>
        <div class="m-sheet-list">
          <button type="button" class="m-sheet-item" id="m-acc-pw">🔑 ${esc(t('change_pass'))}</button>
          <button type="button" class="m-sheet-item" id="m-acc-wg">🔒 ${esc(t('wg_vpn'))}</button>
          ${wd.enabled ? `<button type="button" class="m-sheet-item" id="m-acc-wd">🌐 ${esc(t('webdav_title'))} · <code>/webdav/</code></button>` : ''}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px">
        <a class="m-btn full" href="/?desktop=1" onclick="localStorage.setItem('isrbox_prefer_desktop','1')">🖥️ ${esc(t('desktop_mode'))}</a>
        <a class="m-btn danger full" href="/m/?logout=1">🚪 ${esc(t('logout'))}</a>
      </div>
    `;

    const instBtn = document.getElementById('m-pwa-install');
    if (instBtn && state.deferredInstallPrompt) {
      instBtn.onclick = async () => {
        state.deferredInstallPrompt.prompt();
        await state.deferredInstallPrompt.userChoice;
        state.deferredInstallPrompt = null;
        renderAccountTab();
      };
    }
    $content.querySelectorAll('[data-th]').forEach((b) => { b.onclick = () => setTheme(b.dataset.th); });
    $content.querySelectorAll('[data-lg]').forEach((b) => { b.onclick = () => setLang(b.dataset.lg); });
    document.getElementById('m-acc-pw').onclick = openChangePassSheet;
    document.getElementById('m-acc-wg').onclick = openWireGuardSheet;
    const wdBtn = document.getElementById('m-acc-wd');
    if (wdBtn) {
      wdBtn.onclick = () => {
        openSheet(`
          <div class="m-sheet-title">🌐 ${esc(t('webdav_title'))}</div>
          <div class="m-alert info" style="word-break:break-all"><code>${esc(wdUrl)}</code></div>
          <div style="display:flex;flex-direction:column;gap:8px">
            <button type="button" class="m-btn primary full" id="m-wd-copy">📋 URL</button>
            <button type="button" class="m-btn full" id="m-wd-gen">🔑 ${esc(t('webdav_new_pw'))}</button>
          </div>
          <div id="m-wd-new-box" style="margin-top:10px"></div>
        `);
        document.getElementById('m-wd-copy').onclick = () => {
          navigator.clipboard?.writeText(wdUrl).then(() => toast(t('copied'), 'ok')).catch(() => {});
        };
        document.getElementById('m-wd-gen').onclick = async () => {
          const r = await API.apiPost('/api/security.php', { action: 'webdav_app_pass_create', label: 'Mobile' });
          if (r && r.ok && r.password) {
            document.getElementById('m-wd-new-box').innerHTML = `<div class="m-alert warn"><strong>🔑 Password:</strong><br><code style="font-size:1rem">${esc(r.password)}</code></div>`;
          } else {
            toast(r?.error || 'Error', 'err');
          }
        };
      };
    }
  }

  /* -------------------- Master Router -------------------- */
  function render() {
    document.querySelectorAll('.m-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === state.tab);
    });
    if (BOOT.force2fa && state.tab !== 'account') {
      $title.textContent = 'IsrBox';
      $sub.textContent = '2FA';
      $back.style.display = 'none';
      $headAct.innerHTML = '';
      $fab.style.display = 'none';
      $content.innerHTML = `
        <div class="m-card">
          <div class="m-alert warn">🔐 ${esc(t('force_2fa'))}</div>
          <a class="m-btn primary full" href="/?desktop=1" onclick="localStorage.setItem('isrbox_prefer_desktop','1')">🖥️ ${esc(t('desktop_mode'))}</a>
        </div>`;
      return;
    }
    if (state.tab === 'files') renderFilesTab();
    else if (state.tab === 'photos') renderPhotosTab();
    else if (state.tab === 'mail') renderMailTab();
    else if (state.tab === 'chat') renderChatTab();
    else if (state.tab === 'docs') renderDocsTab();
    else renderAccountTab();
  }

  /* ==================== MOBILE CHAT TAB ==================== */
  async function mChatApi(action, params = {}, fileObj = null) {
    const fd = new FormData();
    fd.append('csrf', BOOT.csrf || '');
    fd.append('action', action);
    Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null) fd.append(k, String(v)); });
    if (fileObj) fd.append('file', fileObj);
    const r = await fetch('/api/chat.php', { method: 'POST', body: fd });
    return await r.json();
  }

  async function renderChatTab() {
    $title.textContent = 'IsrBox Chat';
    $sub.textContent = BOOT.hostname || '';
    $back.style.display = 'none';
    $headAct.innerHTML = `<button type="button" class="m-icon-btn" id="m-chat-ref" aria-label="Refresh">🔄</button>`;
    $fab.style.display = 'flex';
    $fab.textContent = '💬';
    $fab.onclick = () => openMobileNewChatSheet();
    document.getElementById('m-chat-ref').onclick = () => renderChatTab();

    $content.innerHTML = `<div class="m-card" style="text-align:center;opacity:.7">Chargement…</div>`;
    try {
      const res = await mChatApi('rooms');
      if (!res || !res.ok) {
        $content.innerHTML = `<div class="m-card">${esc((res && res.error) || 'Erreur Chat')}</div>`;
        return;
      }
      const rooms = res.rooms || [];
      if (!rooms.length) {
        $content.innerHTML = `
          <div class="m-card" style="text-align:center;padding:28px 16px">
            <div style="font-size:2.4rem;margin-bottom:8px">💬</div>
            <div style="font-weight:700;margin-bottom:6px">Aucune conversation</div>
            <p style="font-size:.86rem;opacity:.75;margin:0 0 14px">Démarrez une discussion avec un utilisateur local ou d’un serveur IsrBox appairé.</p>
            <button type="button" class="m-btn primary" id="m-chat-start-btn">+ Nouveau message</button>
          </div>`;
        const sb = document.getElementById('m-chat-start-btn');
        if (sb) sb.onclick = () => openMobileNewChatSheet();
        return;
      }
      $content.innerHTML = `<div class="m-list">${rooms.map(r => `
        <button type="button" class="m-row" data-m-rid="${r.id}" style="width:100%;text-align:left">
          <div class="m-row-ico" style="font-size:1.3rem">${r.is_federated ? '🌐' : (r.kind === 'group' ? '👥' : '💬')}</div>
          <div class="m-row-main">
            <div class="m-row-title">${esc(r.name)}</div>
            <div class="m-row-sub">${esc(r.last_preview || 'Nouvelle discussion')}</div>
          </div>
          ${r.unread > 0 ? `<span class="m-badge">${r.unread > 99 ? '99+' : r.unread}</span>` : ''}
        </button>`).join('')}</div>`;
      $content.querySelectorAll('[data-m-rid]').forEach(btn => {
        btn.onclick = () => openMobileChatRoom(parseInt(btn.dataset.mRid, 10), rooms.find(x => Number(x.id) === Number(btn.dataset.mRid)));
      });
    } catch (e) {
      $content.innerHTML = `<div class="m-card">Erreur réseau.</div>`;
    }
  }

  async function openMobileNewChatSheet() {
    const dir = await mChatApi('directory');
    if (!dir || !dir.ok) { toast('Erreur chargement annuaire', 'err'); return; }
    const localBtns = (dir.local_users || []).map(u => `<button type="button" class="m-btn full" data-mdm-u="${esc(u)}" data-mdm-p="0">👤 ${esc(u)}</button>`).join('');
    const fedBtns = (dir.remote_peers || []).flatMap(p => (p.users || []).map(u =>
      `<button type="button" class="m-btn full" data-mdm-u="${esc(u)}" data-mdm-p="${p.peer_id}">🌐 ${esc(u)} (${esc(p.server_name)})</button>`
    )).join('');
    openSheet(`
      <h3 style="margin:0 0 12px">💬 Nouveau message</h3>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:55vh;overflow:auto">
        ${localBtns || '<small style="opacity:.7">Aucun autre utilisateur local.</small>'}
        ${fedBtns ? `<div style="margin-top:6px;font-size:.78rem;opacity:.7;font-weight:700">Serveurs IsrBox appairés</div>${fedBtns}` : ''}
      </div>
    `);
    document.querySelectorAll('[data-mdm-u]').forEach(b => {
      b.onclick = async () => {
        closeSheet();
        const r = await mChatApi('create_dm', { target: b.dataset.mdmU, peer_id: b.dataset.mdmP });
        if (r && r.ok && r.room_id) openMobileChatRoom(r.room_id, { id: r.room_id, name: b.dataset.mdmU });
        else toast((r && r.error) || 'Erreur', 'err');
      };
    });
  }

  function openMobileChatRoom(roomId, roomMeta) {
    let pollId = null;
    const rtlRe = /[\u0590-\u05FF\u0600-\u06FF]/;
    const stop = () => { if (pollId) { clearInterval(pollId); pollId = null; } };
    openOverlay((roomMeta && roomMeta.name) || 'Chat', `
      <div style="display:flex;flex-direction:column;height:100%">
        <div id="m-chat-msgs" style="flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px"></div>
        <div style="display:flex;gap:6px;padding:10px;border-top:1px solid rgba(127,127,127,.22);align-items:center">
          <input type="file" id="m-chat-file" style="display:none">
          <button type="button" class="m-icon-btn" id="m-chat-att">📎</button>
          <input type="text" id="m-chat-inp" placeholder="Message…" style="flex:1;padding:9px 12px;border-radius:18px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit">
          <button type="button" class="m-btn primary" id="m-chat-send" style="padding:8px 14px">➤</button>
        </div>
      </div>
    `, '', () => { stop(); if (state.tab === 'chat') renderChatTab(); });

    const box = document.getElementById('m-chat-msgs');
    const inp = document.getElementById('m-chat-inp');
    const fInp = document.getElementById('m-chat-file');
    let lastId = 0;

    async function load(force = false) {
      if (document.visibilityState === 'hidden' && !force) return;
      const r = await mChatApi('messages', { room_id: roomId, after_id: 0, limit: 80 });
      if (!r || !r.ok) return;
      const msgs = r.messages || [];
      const newMax = msgs.length ? msgs[msgs.length - 1].id : 0;
      if (!force && newMax === lastId && lastId > 0) return;
      lastId = newMax;
      box.innerHTML = msgs.map(m => {
        if (m.deleted) return `<div style="align-self:${m.mine ? 'flex-end' : 'flex-start'};opacity:.5;font-size:.8rem"><em>Message supprimé</em></div>`;
        const dir = rtlRe.test(m.body || '') ? 'rtl' : 'ltr';
        const att = m.attachment && m.attachment.name
          ? (m.attachment.is_image
            ? `<img src="/api/chat.php?att_msg_id=${m.id}" style="max-width:210px;border-radius:8px;margin-top:5px;display:block">`
            : `<a href="/api/chat.php?att_msg_id=${m.id}&download=1" style="display:block;margin-top:4px;font-size:.8rem;color:inherit">📎 ${esc(m.attachment.name)}</a>`)
          : '';
        return `<div style="align-self:${m.mine ? 'flex-end' : 'flex-start'};max-width:82%;padding:8px 12px;border-radius:14px;background:${m.mine ? 'rgba(0,120,212,.25)' : 'rgba(127,127,127,.16)'};border:1px solid rgba(127,127,127,.22)">
          ${!m.mine ? `<div style="font-size:.72rem;font-weight:700;opacity:.8;margin-bottom:2px">${esc(m.sender_name)}</div>` : ''}
          ${m.body ? `<div dir="${dir}" style="font-size:.9rem;line-height:1.4;word-break:break-word">${esc(m.body).replace(/\n/g, '<br>')}</div>` : ''}
          ${att}
        </div>`;
      }).join('') || `<div style="margin:auto;opacity:.6">Aucun message.</div>`;
      box.scrollTop = box.scrollHeight;
    }

    async function sendNow() {
      const txt = inp.value.trim();
      const file = fInp.files && fInp.files[0] ? fInp.files[0] : null;
      if (!txt && !file) return;
      const r = await mChatApi('send', { room_id: roomId, body: txt }, file);
      if (r && r.ok) {
        inp.value = '';
        fInp.value = '';
        await load(true);
      } else {
        toast((r && r.error) || 'Erreur', 'err');
      }
    }

    document.getElementById('m-chat-att').onclick = () => fInp.click();
    fInp.onchange = () => { if (fInp.files && fInp.files[0]) sendNow(); };
    document.getElementById('m-chat-send').onclick = sendNow;
    inp.oninput = () => { inp.dir = rtlRe.test(inp.value) ? 'rtl' : 'ltr'; };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); sendNow(); } };

    load(true);
    pollId = setInterval(() => load(false), 3000);
  }

  document.querySelectorAll('.m-tab').forEach((btn) => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      localStorage.removeItem('isrbox_prefer_desktop');
      render();
    };
  });

  applyTabLabels();
  render();
})();
