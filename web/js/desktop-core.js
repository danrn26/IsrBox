const windowsRegistry = new Map();
let internalDragItems = null;
let pickerTargetWinId = null;

const WIN_GEOM_KEY = 'win11_geom_' + CUR_USER;
const WIN_SESSION_KEY = 'isrbox_open_windows_' + CUR_USER;
let __restoringWinSession = false;

function loadWinGeom(key) {
  try { return (JSON.parse(localStorage.getItem(WIN_GEOM_KEY) || '{}'))[key] || null; }
  catch (e) { return null; }
}
function saveWinGeom(key, winEl) {
  if (!key || !winEl || winEl.classList.contains('minimized')) return;
  try {
    const all = JSON.parse(localStorage.getItem(WIN_GEOM_KEY) || '{}');
    const isMax = winEl.classList.contains('maximized');
    const prev = all[key] || {};
    all[key] = isMax ? { ...prev, maximized: true } : {
      left: winEl.offsetLeft, top: winEl.offsetTop,
      width: winEl.offsetWidth, height: winEl.offsetHeight, maximized: false
    };
    localStorage.setItem(WIN_GEOM_KEY, JSON.stringify(all));
  } catch (e) {}
}

function extractWindowSessionState(m) {
  if (!m) return {};
  if (m.type === 'explorer' && m.explorerState) {
    const st = m.explorerState;
    const actTab = (st.tabs || []).find(tb => tb.id === st.activeTabId) || (st.tabs || [])[0];
    return {
      share: st.data?.current_share || actTab?.share || 'home',
      path: st.data?.rel_path ?? actTab?.path ?? ''
    };
  }
  if (m.type === 'admin') {
    return { tab: m.adminActiveTab || 'overview' };
  }
  if (m.type === 'settings') {
    return { tab: m.settingsActiveTab || 'overview' };
  }
  if (m.type === 'viewer' && m.viewerFile) {
    return {
      share: m.viewerFile.share || 'home',
      rel: m.viewerFile.rel || '',
      name: m.viewerFile.name || ''
    };
  }
  if (m.type === 'archive' && m.archiveState) {
    const a = m.archiveState;
    return {
      mode: a.mode || 'browse',
      share: (a.arcShare && a.arcShare !== '__temp__') ? a.arcShare : '',
      rel: (a.arcShare && a.arcShare !== '__temp__') ? (a.arcRel || '') : '',
      name: (a.arcShare && a.arcShare !== '__temp__') ? (a.arcName || '') : ''
    };
  }
  if (m.sessionFile && (m.type === 'notepad' || m.type === 'epub' || m.type === 'photo' || m.type === 'pdf' || m.type === 'office')) {
    return {
      share: m.sessionFile.share || 'home',
      rel: m.sessionFile.rel || '',
      name: m.sessionFile.name || ''
    };
  }
  return {};
}

function saveOpenWindowsSession() {
  if (__restoringWinSession) return;
  try {
    const persistableTypes = new Set([
      'explorer', 'admin', 'settings', 'calculator', 'solitaire', 'mines', 'photos', 'mail', 'chat', 'notes',
      'notepad', 'epub', 'photo', 'pdf', 'archive', 'office', 'firefox', 'viewer'
    ]);
    const list = Array.from(windowsRegistry.values())
      .filter(m => m && m.el && m.el.isConnected && persistableTypes.has(m.type))
      .sort((a, b) => (parseInt(a.el.style.zIndex || '0', 10) || 0) - (parseInt(b.el.style.zIndex || '0', 10) || 0))
      .map(m => ({
        type: m.type,
        singletonKey: m.singletonKey || null,
        minimized: m.el.classList.contains('minimized'),
        maximized: m.el.classList.contains('maximized'),
        focused: (m.id === focusedWindowId) && !m.el.classList.contains('minimized'),
        state: extractWindowSessionState(m)
      }));
    localStorage.setItem(WIN_SESSION_KEY, JSON.stringify({ v: 1, windows: list }));
  } catch (e) {}
}

function restoreOpenWindowsSession(initShare = 'home', initPath = '') {
  const urlParams = new URLSearchParams(window.location.search);
  const hasUrlNav = urlParams.has('share') || urlParams.has('path');
  let saved = null;
  try {
    const raw = localStorage.getItem(WIN_SESSION_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.windows)) saved = parsed.windows;
    }
  } catch (e) {
    saved = null;
  }

  const uPrefs = window.IsrPrefs ? window.IsrPrefs.get() : null;
  const effShare = (!hasUrlNav && uPrefs && uPrefs.defaultShare) ? uPrefs.defaultShare : initShare;

  // First visit ever or restoreSession disabled: open default Explorer
  if (saved === null || (uPrefs && uPrefs.restoreSession === false)) {
    openExplorerWindow(effShare, initPath, null, true);
    return;
  }

  __restoringWinSession = true;
  let focusTargetId = null;
  let restoredExplorer = false;
  try {
    for (const w of saved) {
      if (!w || !w.type) continue;
      const st = w.state || {};
      let meta = null;
      try {
        switch (w.type) {
          case 'explorer': {
            const sh = st.share || initShare || 'home';
            const pt = st.path ?? '';
            const matchInit = (sh === initShare && pt === (initPath || ''));
            meta = openExplorerWindow(sh, pt, null, matchInit);
            restoredExplorer = true;
            break;
          }
          case 'admin':
            if (IS_ADMIN && typeof openAdminWindow === 'function') {
              meta = openAdminWindow(st.tab || 'overview');
            }
            break;
          case 'settings':
            if (typeof openSettingsWindow === 'function') meta = openSettingsWindow(st.tab || 'overview');
            break;
          case 'calculator':
            if (typeof openCalculatorWindow === 'function') meta = openCalculatorWindow();
            break;
          case 'solitaire':
            if (typeof openSolitaireWindow === 'function') meta = openSolitaireWindow();
            break;
          case 'mines':
            if (typeof openMinesWindow === 'function') meta = openMinesWindow();
            break;
          case 'photos':
            if (typeof openPhotosWindow === 'function') meta = openPhotosWindow();
            break;
          case 'mail':
            if (typeof openMailWindow === 'function') meta = openMailWindow();
            break;
          case 'chat':
            if (typeof openChatWindow === 'function') meta = openChatWindow();
            break;
          case 'notes':
            if (typeof openNotesWindow === 'function') meta = openNotesWindow();
            break;
          case 'notepad':
            if (st.rel && typeof openNotepadWithFile === 'function') {
              meta = openNotepadWithFile(st.share || 'home', st.rel, st.name || st.rel);
            } else if (typeof openNotepadWindow === 'function') {
              meta = openNotepadWindow();
            }
            break;
          case 'epub':
            if (typeof openEpubEditor === 'function') {
              meta = openEpubEditor(st.share || 'home', st.rel || '', st.name || '');
            }
            break;
          case 'photo':
            if (typeof openPhotoEditorWindow === 'function') {
              meta = openPhotoEditorWindow(st.share || '', st.rel || '', st.name || '');
            }
            break;
          case 'pdf':
            if (typeof openPdfEditorWindow === 'function') {
              meta = openPdfEditorWindow(st.share || '', st.rel || '', st.name || '');
            }
            break;
          case 'archive':
            if (typeof openArchiveWindow === 'function') {
              meta = openArchiveWindow(st.share || '', st.rel || '', st.name || '', { mode: st.mode || 'browse' });
            }
            break;
          case 'office':
            if (typeof openOfficeWindow === 'function') {
              meta = openOfficeWindow(st.share || '', st.rel || '', st.name || '');
            }
            break;
          case 'firefox':
            if (typeof openFirefoxWindow === 'function') meta = openFirefoxWindow();
            break;
          case 'viewer':
            if (st.rel && typeof openViewerWindow === 'function') {
              meta = openViewerWindow(st.share || 'home', st.rel, st.name || st.rel);
            }
            break;
          default:
            break;
        }
      } catch (e) {
        meta = null;
      }

      if (meta && meta.el) {
        if (w.maximized && !meta.el.classList.contains('no-resize')) {
          meta.el.classList.add('maximized');
        } else if (w.maximized === false) {
          meta.el.classList.remove('maximized');
        }
        if (w.minimized) {
          meta.el.classList.add('minimized');
          meta.el.classList.remove('focused');
          meta.taskBtn.classList.add('is-minimized');
          meta.taskBtn.classList.remove('is-focused');
        } else if (w.focused) {
          focusTargetId = meta.id;
        }
      }
    }

    if (hasUrlNav && !restoredExplorer) {
      const m = openExplorerWindow(initShare, initPath, null, true);
      if (m) focusTargetId = m.id;
    }

    if (focusTargetId && windowsRegistry.has(focusTargetId)) {
      const fm = windowsRegistry.get(focusTargetId);
      if (fm && !fm.el.classList.contains('minimized')) {
        focusOSWindow(focusTargetId);
      }
    } else {
      const visible = Array.from(windowsRegistry.values()).filter(m => !m.el.classList.contains('minimized'));
      if (visible.length) {
        focusOSWindow(visible[visible.length - 1].id);
      } else {
        focusedWindowId = null;
        windowsRegistry.forEach(m => {
          m.el.classList.remove('focused');
          m.taskBtn.classList.remove('is-focused');
        });
      }
    }
  } finally {
    __restoringWinSession = false;
    saveOpenWindowsSession();
  }
}

window.addEventListener('beforeunload', () => saveOpenWindowsSession());

/* ── Contextual Window Tutorials (? badge in every window title bar) ─────── */
function _winTutoLang() {
  const raw = (typeof CUR_LANG !== 'undefined' && CUR_LANG)
    ? CUR_LANG
    : (localStorage.getItem('win_ui_lang') || 'fr');
  return raw === 'en' ? 'en' : (raw === 'es' ? 'es' : 'fr');
}

const WIN_TUTORIALS = {
  explorer: {
    icon: '📁',
    fr: {
      title: 'Explorateur de fichiers',
      desc: 'Parcourez, organisez et partagez vos dossiers personnels et partagés IsrBox.',
      steps: [
        'Ouvrez plusieurs dossiers côte à côte grâce aux onglets en haut.',
        'Glissez-déposez des fichiers depuis votre ordinateur pour les envoyer directement.',
        'Faites un clic droit sur un fichier pour renommer, copier, compresser, éditer ou partager.',
        'Double-cliquez sur un document, une photo ou un PDF pour l\'ouvrir dans son studio dédié.'
      ],
      tip: 'Double-cliquez sur la barre de titre pour agrandir ou réduire la fenêtre.'
    },
    en: {
      title: 'File Explorer',
      desc: 'Browse, organize and share your personal and shared IsrBox folders.',
      steps: [
        'Open multiple folders side by side using the top tab bar.',
        'Drag and drop files from your computer to upload them directly.',
        'Right-click any item to rename, copy, zip, edit or share.',
        'Double-click documents, photos or PDFs to open them in their built-in app.'
      ],
      tip: 'Double-click the window title bar to maximize or restore.'
    },
    es: {
      title: 'Explorador de archivos',
      desc: 'Explora, organiza y comparte tus carpetas personales y compartidas de IsrBox.',
      steps: [
        'Abre varias carpetas a la vez con las pestañas superiores.',
        'Arrastra y suelta archivos desde tu equipo para subirlos al instante.',
        'Haz clic derecho para renombrar, copiar, comprimir, editar o compartir.',
        'Haz doble clic en documentos, fotos o PDF para abrirlos en su app integrada.'
      ],
      tip: 'Haz doble clic en la barra de título para maximizar o restaurar.'
    }
  },
  store: {
    icon: '🏪',
    fr: {
      title: 'IsrBox App Store',
      desc: 'Découvrez et épinglez sur votre bureau les applications autorisées par votre administrateur.',
      steps: [
        'Filtrez par catégorie (Bureautique, Médias, Utilitaires, Jeux) ou utilisez la barre de recherche.',
        'Cliquez sur « + Ajouter au bureau » pour afficher une application sur votre Bureau.',
        'Cliquez sur « Retirer » à tout moment pour alléger votre Bureau sans perdre vos données.',
        'Cliquez sur « Ouvrir » pour lancer une application directement depuis le magasin.'
      ],
      tip: 'Votre sélection d\'applications est sauvegardée sur le serveur et vous suit sur tous vos appareils.'
    },
    en: {
      title: 'IsrBox App Store',
      desc: 'Browse and pin applications enabled for your account by your server administrator.',
      steps: [
        'Filter by category (Office, Media, Tools, Games) or search by keyword.',
        'Click "+ Add to desktop" to pin an app onto your personal desktop.',
        'Click "Remove" anytime to declutter your desktop without losing data.',
        'Click "Open" to launch any authorized application directly from the store.'
      ],
      tip: 'Your desktop app selection is saved per account on the server.'
    },
    es: {
      title: 'IsrBox App Store',
      desc: 'Explora y fija en tu escritorio las aplicaciones autorizadas por tu administrador.',
      steps: [
        'Filtra por categoría (Ofimática, Multimedia, Utilidades, Juegos) o usa el buscador.',
        'Pulsa «+ Añadir al escritorio» para mostrar una app en tu escritorio.',
        'Pulsa «Quitar» en cualquier momento para mantener tu escritorio limpio.',
        'Pulsa «Abrir» para iniciar una aplicación directamente desde la tienda.'
      ],
      tip: 'Tu selección de apps se guarda en el servidor y te acompaña en todos tus dispositivos.'
    }
  },
  ai: {
    icon: '✨',
    fr: {
      title: 'IsrBox AI (IA Locale)',
      desc: 'Assistant IA 100 % privé exécuté localement sur votre serveur IsrBox (compatible sans carte graphique).',
      steps: [
        'Choisissez un mode (Assistant, Résumer, Rédiger, Traduire, Code) et discutez en direct.',
        'Cliquez sur 📎 pour joindre un PDF, DOCX, EPUB, XLSX ou fichier texte de vos dossiers IsrBox.',
        'Retrouvez vos conversations enregistrées à gauche et exportez toute réponse vers vos fichiers ou le Bloc-notes.',
        'Utilisez aussi les boutons « ✨ IA » intégrés dans le Bloc-notes Pro, la Messagerie et le clic droit de l\'Explorateur.'
      ],
      tip: 'Aucune donnée ne sort de votre serveur. L\'administrateur gère les modèles dans Administration → IA Locale.'
    },
    en: {
      title: 'IsrBox AI (Local AI)',
      desc: '100% private AI assistant running locally on your IsrBox server (CPU-only ready).',
      steps: [
        'Pick a mode (Assistant, Summarize, Write, Translate, Code) and chat with live streaming.',
        'Click 📎 to attach a PDF, DOCX, EPUB, XLSX or text file from your IsrBox folders.',
        'Resume past conversations on the left and save any reply straight to your files or Notepad.',
        'Also use the built-in "✨ AI" buttons inside Notepad Pro, Mail and File Explorer right-click.'
      ],
      tip: 'Zero data leaves your server. Admins manage models in Administration → Local AI.'
    },
    es: {
      title: 'IsrBox AI (IA Local)',
      desc: 'Asistente IA 100 % privado ejecutado localmente en tu servidor IsrBox (compatible sin GPU).',
      steps: [
        'Elige un modo (Asistente, Resumir, Redactar, Traducir, Código) y chatea en vivo.',
        'Pulsa 📎 para adjuntar un PDF, DOCX, EPUB, XLSX o texto desde tus carpetas IsrBox.',
        'Consulta tu historial a la izquierda y guarda cualquier respuesta en tus archivos.',
        'Usa también los botones «✨ IA» integrados en Bloc de notas Pro, Correo y el Explorador.'
      ],
      tip: 'Ningún dato sale de tu servidor. El administrador gestiona los modelos en Administración → IA Local.'
    }
  },
  admin: {
    icon: '🛡️',
    fr: {
      title: 'Administration IsrBox',
      desc: 'Pilotez tout votre serveur : comptes, disques, sécurité, VPN et modules.',
      steps: [
        'Utilisez la barre latérale ou le filtre de recherche pour accéder vite à chaque section.',
        'Les pastilles de couleur indiquent en direct l\'état de chaque service.',
        'Survolez ? sur n\'importe quel onglet pour afficher l\'aide dédiée à cette section.'
      ],
      tip: 'Astuce : la plupart des réglages s\'appliquent sans redémarrer le serveur.'
    },
    en: {
      title: 'IsrBox Administration',
      desc: 'Control your entire server: accounts, storage, security, VPN and modules.',
      steps: [
        'Use the left sidebar or search filter to jump straight to any section.',
        'Colored status dots show live service health at a glance.',
        'Hover ? on any tab to view guidance tailored to that section.'
      ],
      tip: 'Tip: most settings apply live without rebooting the server.'
    },
    es: {
      title: 'Administración de IsrBox',
      desc: 'Gestiona todo tu servidor: cuentas, almacenamiento, seguridad, VPN y módulos.',
      steps: [
        'Usa la barra lateral o el buscador para ir rápido a cada sección.',
        'Los puntos de color muestran el estado en vivo de cada servicio.',
        'Pasa el ratón por ? en cualquier pestaña para ver ayuda específica.'
      ],
      tip: 'Consejo: la mayoría de los cambios se aplican sin reiniciar el servidor.'
    },
    tabs: {
      overview: {
        fr: {
          badge: 'Vue d\'ensemble',
          desc: 'Tableau de bord en temps réel de votre serveur IsrBox et de ses services.',
          steps: [
            'Surveillez CPU, RAM, espace disque et nombre d\'utilisateurs actifs.',
            'Cliquez sur une carte de service pour accéder directement à sa configuration.',
            'Installez ou mettez à jour les modules optionnels (Firefox, Office, Calibre) en 1 clic.'
          ],
          tip: 'Utilisez les Actions rapides en bas pour lancer une sauvegarde ou changer de mode réseau.'
        },
        en: {
          badge: 'Overview',
          desc: 'Real-time health dashboard for your IsrBox server and services.',
          steps: [
            'Monitor CPU, RAM, disk capacity and active users at a glance.',
            'Click any service card to jump straight to its configuration.',
            'Install optional modules (Firefox, Office, Calibre) in one click.'
          ],
          tip: 'Use Quick Actions at the bottom to trigger a backup or switch network mode.'
        },
        es: {
          badge: 'Resumen',
          desc: 'Panel en tiempo real de tu servidor IsrBox y sus servicios.',
          steps: [
            'Supervisa CPU, RAM, disco y usuarios activos de un vistazo.',
            'Haz clic en cualquier tarjeta de servicio para ir a su configuración.',
            'Instala módulos opcionales (Firefox, Office, Calibre) en un clic.'
          ],
          tip: 'Usa las Acciones rápidas abajo para crear una copia o cambiar el modo de red.'
        }
      },
      users: {
        fr: {
          badge: 'Utilisateurs',
          desc: 'Créez et gérez les comptes Samba, WebDAV, Office et Mobile.',
          steps: [
            'Créez un utilisateur avec son mot de passe et son quota disque (en Go).',
            'Activez le rôle Admin uniquement pour les personnes de confiance.',
            'Un même compte fonctionne automatiquement sur le bureau web, Samba, WebDAV et Mobile.'
          ],
          tip: 'Vous pouvez réinitialiser un mot de passe ou ajuster un quota à tout moment.'
        },
        en: {
          badge: 'Users',
          desc: 'Create and manage unified Samba, WebDAV, Office and Mobile accounts.',
          steps: [
            'Create users with their password and storage quota (in GB).',
            'Grant Admin privileges only to trusted operators.',
            'Each account works seamlessly across Web Desktop, Samba, WebDAV and Mobile.'
          ],
          tip: 'You can reset passwords or adjust quotas at any time.'
        },
        es: {
          badge: 'Usuarios',
          desc: 'Crea y gestiona cuentas unificadas de Samba, WebDAV, Office y Móvil.',
          steps: [
            'Crea usuarios con su contraseña y cuota de disco (en GB).',
            'Asigna permisos de Admin solo a personas de confianza.',
            'Una misma cuenta sirve para escritorio web, Samba, WebDAV y móvil.'
          ],
          tip: 'Puedes restablecer contraseñas o cambiar cuotas en cualquier momento.'
        }
      },
      groups: {
        fr: {
          badge: 'Groupes & Partages',
          desc: 'Créez des dossiers partagés d\'équipe et contrôlez qui y accède.',
          steps: [
            'Créez un groupe pour générer automatiquement son dossier partagé.',
            'Ajoutez ou retirez des membres pour donner ou révoquer l\'accès en lecture/écriture.',
            'Définissez un quota global par dossier partagé pour éviter de saturer le disque.'
          ],
          tip: 'Les dossiers partagés apparaissent instantanément dans l\'Explorateur et WebDAV.'
        },
        en: {
          badge: 'Groups & Shares',
          desc: 'Create shared team folders and control who can access them.',
          steps: [
            'Create a group to automatically provision its shared folder.',
            'Add or remove members to grant or revoke read/write access.',
            'Set a folder quota to prevent any share from filling up the disk.'
          ],
          tip: 'Shared folders appear immediately in File Explorer and WebDAV.'
        },
        es: {
          badge: 'Grupos y Carpetas',
          desc: 'Crea carpetas compartidas de equipo y controla quién accede.',
          steps: [
            'Crea un grupo para generar automáticamente su carpeta compartida.',
            'Añade o quita miembros para dar o revocar acceso.',
            'Define una cuota por carpeta para evitar llenar el disco.'
          ],
          tip: 'Las carpetas compartidas aparecen al instante en el Explorador y WebDAV.'
        }
      },
      disk: {
        fr: {
          badge: 'Stockage & Disques',
          desc: 'Gérez le montage du disque /data et surveillez l\'espace disponible.',
          steps: [
            'Vérifiez l\'occupation des partitions et l\'état de vos disques détectés.',
            'Formatez ou montez un disque dédié pour stocker vos données IsrBox.',
            'Contrôlez la répartition d\'espace entre les utilisateurs et les groupes.'
          ],
          tip: 'Pensez à conserver au moins 15 % d\'espace libre pour les sauvegardes et mises à jour.'
        },
        en: {
          badge: 'Storage & Disks',
          desc: 'Manage your /data drive mount and monitor free capacity.',
          steps: [
            'Inspect partition usage and detected physical drives.',
            'Mount or attach a dedicated data disk for IsrBox storage.',
            'Review space distribution across users and shared groups.'
          ],
          tip: 'Keep at least 15% free space for backups and updates.'
        },
        es: {
          badge: 'Discos y Almacenamiento',
          desc: 'Gestiona el montaje de /data y supervisa el espacio libre.',
          steps: [
            'Revisa el uso de particiones y los discos detectados.',
            'Monta o asigna un disco dedicado para los datos de IsrBox.',
            'Controla el espacio ocupado por usuarios y grupos.'
          ],
          tip: 'Mantén al menos un 15 % de espacio libre para copias y actualizaciones.'
        }
      },
      backups: {
        fr: {
          badge: 'Sauvegardes',
          desc: 'Protégez vos données avec des snapshots manuels ou planifiés.',
          steps: [
            'Lancez une sauvegarde immédiate avant toute opération sensible.',
            'Configurez une planification automatique (quotidienne ou hebdomadaire) et la rétention.',
            'Restaurez un instantané précédent en cas d\'erreur ou de suppression accidentelle.'
          ],
          tip: 'Les sauvegardes incluent la base IsrBox, la configuration et les dossiers.'
        },
        en: {
          badge: 'Backups',
          desc: 'Protect your data with manual or scheduled snapshots.',
          steps: [
            'Run a manual backup before making major changes.',
            'Configure automatic scheduling (daily/weekly) and retention count.',
            'Restore any previous snapshot in case of accidental deletion.'
          ],
          tip: 'Backups cover the IsrBox database, configuration and folders.'
        },
        es: {
          badge: 'Copias de seguridad',
          desc: 'Protege tus datos con instantáneas manuales o programadas.',
          steps: [
            'Crea una copia manual antes de cambios importantes.',
            'Programa copias automáticas (diarias o semanales) y su retención.',
            'Restaura cualquier instantánea anterior ante un borrado accidental.'
          ],
          tip: 'Las copias incluyen la base de datos IsrBox, ajustes y carpetas.'
        }
      },
      security: {
        fr: {
          badge: 'Sécurité & Firewall',
          desc: 'Centralisez pare-feu iptables, mode LAN / Internet, SSL Let\'s Encrypt, 2FA et réglages Fail2ban.',
          steps: [
            'Onglet « Sécurité, 2FA & SSL » : basculez LAN ↔ Internet, activez 2FA, HSTS, Fail2ban et certificat Let\'s Encrypt.',
            'Onglet « Pare-feu (Firewall) » : choisissez un profil (Strict / Standard) et gérez vos règles iptables et cartes réseau.',
            'Les jails actives et IP bannies Fail2ban sont consultables en direct dans Monitoring.'
          ],
          tip: 'Les ports essentiels (SSH et interface web IsrBox) sont protégés contre l\'auto-blocage.'
        },
        en: {
          badge: 'Security & Firewall',
          desc: 'Manage iptables firewall, LAN / Internet mode, Let\'s Encrypt SSL, 2FA and Fail2ban policies.',
          steps: [
            'Security, 2FA & SSL tab: switch LAN ↔ Internet, enforce 2FA, HSTS, Fail2ban and issue Let\'s Encrypt SSL.',
            'Firewall tab: pick a profile (Strict / Standard) and manage iptables rules and network interfaces.',
            'Live Fail2ban jails and banned IPs are available in Monitoring.'
          ],
          tip: 'Essential management ports (SSH and IsrBox Web UI) are protected against lockout.'
        },
        es: {
          badge: 'Seguridad y Firewall',
          desc: 'Gestiona cortafuegos iptables, modo LAN / Internet, SSL Let\'s Encrypt, 2FA y reglas Fail2ban.',
          steps: [
            'Pestaña « Seguridad, 2FA y SSL »: cambia LAN ↔ Internet, activa 2FA, HSTS, Fail2ban y certificado SSL.',
            'Pestaña « Cortafuegos »: elige perfil (Estricto / Estándar) y gestiona reglas iptables y tarjetas de red.',
            'Las jails activas e IPs baneadas de Fail2ban se consultan en vivo en Monitorización.'
          ],
          tip: 'Los puertos esenciales (SSH e interfaz web) están protegidos contra bloqueos.'
        }
      },
      vpn: {
        fr: {
          badge: 'VPN & WebDAV',
          desc: 'Accès distant QuickConnect, VPN WireGuard et lecteur réseau HTTPS WebDAV.',
          steps: [
            '⚡ QuickConnect : reliez une box LAN à un serveur Hub pour obtenir une adresse HTTPS + QR mobile sans app VPN.',
            '🔒 WireGuard VPN : créez un tunnel chiffré classique avec QR code pour mobiles ou PC.',
            '🌐 WebDAV HTTPS : activez le lecteur réseau (/webdav/) pour Windows, macOS, Linux et l\'app IsrBox Drive.'
          ],
          tip: 'QuickConnect et WebDAV fonctionnent sur HTTPS sans ouvrir de ports supplémentaires.'
        },
        en: {
          badge: 'VPN & WebDAV',
          desc: 'QuickConnect remote access, WireGuard VPN and HTTPS WebDAV network drive.',
          steps: [
            '⚡ QuickConnect: link a LAN box to a Hub server for an instant HTTPS URL + mobile QR code with zero VPN app.',
            '🔒 WireGuard VPN: create classic encrypted VPN tunnels with QR codes for phones and PCs.',
            '🌐 WebDAV HTTPS: enable the (/webdav/) network drive for Windows, macOS, Linux and IsrBox Drive.'
          ],
          tip: 'QuickConnect and WebDAV run over HTTPS with no extra firewall ports needed.'
        },
        es: {
          badge: 'VPN y WebDAV',
          desc: 'Acceso remoto QuickConnect, VPN WireGuard y unidad de red HTTPS WebDAV.',
          steps: [
            '⚡ QuickConnect: enlaza una caja LAN con un Hub para tener URL HTTPS + QR móvil sin app VPN.',
            '🔒 WireGuard VPN: crea túneles cifrados clásicos con código QR para móviles y PC.',
            '🌐 WebDAV HTTPS: activa la unidad de red (/webdav/) para Windows, macOS, Linux e IsrBox Drive.'
          ],
          tip: 'QuickConnect y WebDAV funcionan por HTTPS sin abrir puertos extra.'
        }
      },
      office: {
        fr: {
          badge: 'Suite Office',
          desc: 'Gérez Collabora Online pour éditer Word, Excel et PowerPoint dans le navigateur.',
          steps: [
            'Activez le service pour ouvrir directement vos fichiers .docx, .xlsx, .pptx et .odt.',
            'Réglez la taille maximale des fichiers et le mode lecture seule si souhaité.',
            'Utilisez le bouton Diagnostic pour vérifier Collabora et le pont WOPI en un clic.'
          ],
          tip: 'Collabora nécessite environ 1 à 2 Go de RAM libre pour un confort optimal.'
        },
        en: {
          badge: 'Office Suite',
          desc: 'Manage Collabora Online to edit Word, Excel and PowerPoint in the browser.',
          steps: [
            'Enable the service to open .docx, .xlsx, .pptx and .odt files directly.',
            'Configure maximum file size and optional read-only mode.',
            'Use the Diagnostic button to verify Collabora and WOPI health in one click.'
          ],
          tip: 'Collabora runs best with at least 1–2 GB of available RAM.'
        },
        es: {
          badge: 'Suite Office',
          desc: 'Gestiona Collabora Online para editar Word, Excel y PowerPoint en el navegador.',
          steps: [
            'Activa el servicio para abrir directamente .docx, .xlsx, .pptx y .odt.',
            'Ajusta el tamaño máximo de archivo y el modo de solo lectura si lo deseas.',
            'Usa el botón Diagnóstico para comprobar Collabora y el puente WOPI.'
          ],
          tip: 'Collabora funciona mejor con al menos 1–2 GB de RAM disponible.'
        }
      },
      firefox: {
        fr: {
          badge: 'Firefox Distant',
          desc: 'Configurez le navigateur Firefox isolé accessible directement dans IsrBox.',
          steps: [
            'Activez ou limitez le nombre de sessions simultanées et les ressources (RAM/CPU).',
            'Surveillez les sessions ouvertes et fermez une session bloquée si nécessaire.',
            'Lancez le Diagnostic pour tester Xvfb, x11vnc, websockify et le proxy WebSocket.'
          ],
          tip: 'Utile pour naviguer sur votre réseau interne ou consulter des sites isolés.'
        },
        en: {
          badge: 'Remote Firefox',
          desc: 'Configure the isolated Firefox browser running inside IsrBox.',
          steps: [
            'Enable or cap concurrent sessions and resource limits (RAM/CPU).',
            'Monitor active sessions and stop any stuck session cleanly.',
            'Run Diagnostics to verify Xvfb, x11vnc, websockify and WebSocket proxy.'
          ],
          tip: 'Great for browsing internal LAN services or isolated web pages.'
        },
        es: {
          badge: 'Firefox Remoto',
          desc: 'Configura el navegador Firefox aislado dentro de IsrBox.',
          steps: [
            'Activa o limita las sesiones simultáneas y los recursos (RAM/CPU).',
            'Supervisa sesiones activas y cierra cualquiera bloqueada.',
            'Ejecuta el Diagnóstico para probar Xvfb, x11vnc, websockify y WebSocket.'
          ],
          tip: 'Útil para acceder a servicios internos de tu LAN o navegar aislado.'
        }
      },
      monitoring: {
        fr: {
          badge: 'Monitoring & Fail2ban',
          desc: 'Suivez les performances système, les sessions SMB, les jails Fail2ban et le journal d\'audit.',
          steps: [
            'Consultez en direct CPU, RAM, réseau et sessions Samba actives.',
            'Surveillez les jails Fail2ban, les derniers échecs de connexion et débannissez une IP en 1 clic.',
            'Filtrez entre Vue complète, SMB & Réseau, Fail2ban et Journal d\'audit.'
          ],
          tip: 'Les métriques se rafraîchissent automatiquement tant que cet onglet est ouvert.'
        },
        en: {
          badge: 'Monitoring & Fail2ban',
          desc: 'Track live system performance, SMB sessions, Fail2ban jails and audit history.',
          steps: [
            'Inspect live CPU, RAM, network and active Samba session metrics.',
            'Monitor Fail2ban jails, recent auth failures and unban any IP in one click.',
            'Switch between Full view, SMB & Network, Fail2ban and Audit log.'
          ],
          tip: 'Metrics refresh automatically while this tab stays open.'
        },
        es: {
          badge: 'Monitor y Fail2ban',
          desc: 'Sigue el rendimiento del sistema, sesiones SMB, jails Fail2ban e historial de auditoría.',
          steps: [
            'Consulta métricas en vivo de CPU, RAM, red y sesiones Samba.',
            'Supervisa las jails de Fail2ban, fallos de acceso y desbanea cualquier IP en un clic.',
            'Filtra entre Vista completa, SMB y Red, Fail2ban y Registro de auditoría.'
          ],
          tip: 'Las métricas se actualizan automáticamente mientras esta pestaña está abierta.'
        }
      }
    }
  },
  settings: {
    icon: '⚙️',
    fr: {
      title: 'Paramètres utilisateur',
      desc: 'Personnalisez votre bureau, sécurisez votre compte et connectez vos appareils.',
      steps: [
        'Changez la langue, le thème (Clair / Gris / Sombre) et le fond d\'écran.',
        'Activez la double authentification (2FA) ou modifiez votre mot de passe.',
        'Connectez Windows/Linux en WebDAV, téléchargez votre VPN ou consultez vos quotas.'
      ],
      tip: 'Vos préférences d\'affichage sont mémorisées automatiquement.'
    },
    en: {
      title: 'User Settings',
      desc: 'Personalize your desktop, secure your account and connect your devices.',
      steps: [
        'Switch language, theme (Light / Gray / Dark) and desktop wallpaper.',
        'Enable two-factor authentication (2FA) or update your password.',
        'Mount WebDAV on Windows/Linux, download your VPN config or check quotas.'
      ],
      tip: 'Your appearance preferences are saved automatically.'
    },
    es: {
      title: 'Configuración de usuario',
      desc: 'Personaliza tu escritorio, protege tu cuenta y conecta tus dispositivos.',
      steps: [
        'Cambia el idioma, el tema (Claro / Gris / Oscuro) y el fondo de pantalla.',
        'Activa la autenticación en dos pasos (2FA) o cambia tu contraseña.',
        'Conecta WebDAV en Windows/Linux, descarga tu VPN o revisa tus cuotas.'
      ],
      tip: 'Tus preferencias visuales se guardan automáticamente.'
    },
    tabs: {
      appearance: {
        fr: {
          badge: 'Apparence',
          desc: 'Adaptez la langue et le style visuel de votre bureau IsrBox.',
          steps: [
            'Choisissez entre Français, English ou Español.',
            'Sélectionnez le thème Clair, Gris intermédiaire ou Sombre.',
            'Réinitialisez la position des fenêtres si besoin.'
          ],
          tip: 'Le changement de thème s\'applique instantanément à toutes les fenêtres.'
        },
        en: {
          badge: 'Appearance',
          desc: 'Tailor the language and visual theme of your IsrBox desktop.',
          steps: [
            'Switch between Français, English or Español.',
            'Pick Light, Mid Gray or Dark theme.',
            'Reset saved window positions if needed.'
          ],
          tip: 'Theme changes apply immediately to all open windows.'
        },
        es: {
          badge: 'Apariencia',
          desc: 'Adapta el idioma y el estilo visual de tu escritorio IsrBox.',
          steps: [
            'Elige entre Français, English o Español.',
            'Selecciona el tema Claro, Gris o Oscuro.',
            'Restablece la posición de las ventanas si lo necesitas.'
          ],
          tip: 'El cambio de tema se aplica al instante en todas las ventanas.'
        }
      },
      wallpaper: {
        fr: {
          badge: 'Fond d\'écran',
          desc: 'Personnalisez l\'arrière-plan de votre bureau.',
          steps: [
            'Cliquez sur un modèle prédéfini pour l\'appliquer aussitôt.',
            'Importez une image depuis votre PC ou choisissez-en une dans vos fichiers IsrBox.',
            'Ajustez le cadrage (Remplir, Ajuster ou Centrer).'
          ],
          tip: 'Les images HD en format paysage (16:9) offrent le meilleur rendu.'
        },
        en: {
          badge: 'Wallpaper',
          desc: 'Customize your desktop background image.',
          steps: [
            'Click any preset wallpaper to apply it immediately.',
            'Upload an image from your PC or pick one from your IsrBox files.',
            'Adjust fit mode (Cover, Contain or Center).'
          ],
          tip: 'Landscape HD images (16:9) look sharpest across all screen sizes.'
        },
        es: {
          badge: 'Fondo de pantalla',
          desc: 'Personaliza la imagen de fondo de tu escritorio.',
          steps: [
            'Haz clic en una plantilla para aplicarla de inmediato.',
            'Sube una imagen desde tu PC o elige una de tus archivos en IsrBox.',
            'Ajusta el encuadre (Rellenar, Ajustar o Centrar).'
          ],
          tip: 'Las imágenes HD horizontales (16:9) ofrecen el mejor resultado.'
        }
      },
      account: {
        fr: {
          badge: 'Compte & 2FA',
          desc: 'Sécurisez l\'accès à votre compte personnel.',
          steps: [
            'Modifiez votre mot de passe (mis à jour pour le Web, Samba et WebDAV).',
            'Activez la 2FA en scannant le QR code avec Google Authenticator ou Authy.',
            'Conservez votre clé de secours en lieu sûr.'
          ],
          tip: 'Une fois la 2FA activée, créez un mot de passe d\'application pour WebDAV.'
        },
        en: {
          badge: 'Account & 2FA',
          desc: 'Keep your personal account strongly protected.',
          steps: [
            'Update your password (syncs across Web, Samba and WebDAV).',
            'Enable 2FA by scanning the QR code with Google Authenticator or Authy.',
            'Store your recovery secret in a safe place.'
          ],
          tip: 'With 2FA enabled, use an App Password in the WebDAV tab for network drives.'
        },
        es: {
          badge: 'Cuenta y 2FA',
          desc: 'Mantén tu cuenta personal protegida.',
          steps: [
            'Cambia tu contraseña (se sincroniza en Web, Samba y WebDAV).',
            'Activa el 2FA escaneando el QR con Google Authenticator o Authy.',
            'Guarda la clave de recuperación en un lugar seguro.'
          ],
          tip: 'Con 2FA activo, crea una contraseña de aplicación en la pestaña WebDAV.'
        }
      },
      webdav: {
        fr: {
          badge: 'WebDAV & Lecteur réseau',
          desc: 'Accédez à vos dossiers IsrBox comme un disque dur local sur votre PC.',
          steps: [
            'Sur Windows : téléchargez et lancez l\'assistant 1-clic pour monter votre lecteur réseau.',
            'Sur Linux / macOS : utilisez l\'adresse davs:// ou https:// affichée avec vos identifiants.',
            'Si la 2FA est active, générez un mot de passe d\'application dédié ici.'
          ],
          tip: 'Vos permissions et quotas IsrBox s\'appliquent exactement à l\'identique en WebDAV.'
        },
        en: {
          badge: 'WebDAV Drive',
          desc: 'Access your IsrBox folders like a local hard drive on your computer.',
          steps: [
            'On Windows: download and run the 1-click helper to map your network drive.',
            'On Linux / macOS: connect using the displayed davs:// or https:// address.',
            'If 2FA is enabled, generate a dedicated App Password right here.'
          ],
          tip: 'All your IsrBox folder permissions and quotas apply identically over WebDAV.'
        },
        es: {
          badge: 'Unidad WebDAV',
          desc: 'Accede a tus carpetas IsrBox como un disco local en tu ordenador.',
          steps: [
            'En Windows: descarga y ejecuta el asistente 1 clic para montar la unidad.',
            'En Linux / macOS: conéctate con la dirección davs:// o https:// mostrada.',
            'Si tienes 2FA activo, genera aquí una contraseña de aplicación.'
          ],
          tip: 'Tus permisos y cuotas de IsrBox se aplican igual en WebDAV.'
        }
      },
      vpn: {
        fr: {
          badge: 'Mon VPN WireGuard',
          desc: 'Connectez votre téléphone ou PC portable à votre réseau IsrBox à distance.',
          steps: [
            'Installez l\'application officielle WireGuard sur votre appareil.',
            'Scannez le QR code (mobile) ou téléchargez le fichier .conf (PC).',
            'Activez le tunnel dès que vous êtes hors de chez vous.'
          ],
          tip: 'Si l\'administrateur a activé QuickConnect, vous n\'avez même pas besoin du VPN sur mobile.'
        },
        en: {
          badge: 'My WireGuard VPN',
          desc: 'Connect your phone or laptop back to your IsrBox network remotely.',
          steps: [
            'Install the official WireGuard app on your device.',
            'Scan the QR code (mobile) or download the .conf file (PC).',
            'Toggle the tunnel on whenever you are away from home.'
          ],
          tip: 'If your admin enabled QuickConnect, you don\'t even need a VPN app on mobile.'
        },
        es: {
          badge: 'Mi VPN WireGuard',
          desc: 'Conecta tu móvil o portátil a tu red IsrBox de forma remota.',
          steps: [
            'Instala la app oficial de WireGuard en tu dispositivo.',
            'Escanea el código QR (móvil) o descarga el archivo .conf (PC).',
            'Activa el túnel cuando estés fuera de casa.'
          ],
          tip: 'Si tu admin activó QuickConnect, ni siquiera necesitas VPN en el móvil.'
        }
      },
      quotas: {
        fr: {
          badge: 'Quotas disque',
          desc: 'Consultez l\'espace utilisé dans votre dossier personnel et vos groupes.',
          steps: [
            'Vérifiez la jauge de remplissage de votre espace privé.',
            'Consultez la consommation des dossiers partagés dont vous êtes membre.',
            'Libérez de l\'espace dans l\'Explorateur si une barre approche des 90 %.'
          ],
          tip: 'Contactez votre administrateur si vous avez besoin d\'augmenter votre quota.'
        },
        en: {
          badge: 'Storage Quotas',
          desc: 'Check disk usage across your private folder and shared groups.',
          steps: [
            'Check the usage bar for your personal storage quota.',
            'Review capacity used by each shared group folder you belong to.',
            'Free up space in File Explorer if a bar approaches 90%.'
          ],
          tip: 'Ask your administrator if you need a larger quota.'
        },
        es: {
          badge: 'Cuotas de disco',
          desc: 'Consulta el espacio usado en tu carpeta personal y tus grupos.',
          steps: [
            'Comprueba la barra de uso de tu espacio personal.',
            'Revisa el consumo de las carpetas compartidas de las que eres miembro.',
            'Libera espacio en el Explorador si alguna barra se acerca al 90 %.'
          ],
          tip: 'Pide a tu administrador ampliar la cuota si necesitas más espacio.'
        }
      }
    }
  },
  mail: {
    icon: '✉️',
    fr: {
      title: 'Courrier, Contacts & Agenda',
      desc: 'Gérez tous vos comptes e-mail IMAP/SMTP, vos contacts et votre calendrier.',
      steps: [
        'Ajoutez un ou plusieurs comptes e-mail via le bouton Comptes / Paramètres.',
        'Basculez entre Courrier, Contacts et Agenda depuis la barre supérieure.',
        'Cliquez sur Nouveau message pour ouvrir une fenêtre de rédaction indépendante.',
        'Enregistrez des pièces jointes directement dans vos dossiers IsrBox.'
      ],
      tip: 'Vous pouvez rédiger plusieurs e-mails en même temps tout en lisant votre boîte.'
    },
    en: {
      title: 'Mail, Contacts & Calendar',
      desc: 'Manage all your IMAP/SMTP email accounts, contacts and calendar.',
      steps: [
        'Add one or more email accounts using the Accounts / Settings button.',
        'Switch between Mail, Contacts and Calendar from the top bar.',
        'Click Compose to open a standalone message window.',
        'Save attachments directly into your IsrBox folders.'
      ],
      tip: 'You can draft multiple emails at once while browsing your inbox.'
    },
    es: {
      title: 'Correo, Contactos y Agenda',
      desc: 'Gestiona tus cuentas de correo IMAP/SMTP, contactos y calendario.',
      steps: [
        'Añade una o varias cuentas desde el botón Cuentas / Ajustes.',
        'Alterna entre Correo, Contactos y Agenda en la barra superior.',
        'Haz clic en Redactar para abrir una ventana independiente.',
        'Guarda archivos adjuntos directamente en tus carpetas IsrBox.'
      ],
      tip: 'Puedes redactar varios correos a la vez mientras lees tu bandeja.'
    }
  },
  mail_compose: {
    icon: '📝',
    fr: {
      title: 'Rédaction d\'e-mail',
      desc: 'Composez un e-mail enrichi avec pièces jointes depuis votre PC ou IsrBox.',
      steps: [
        'Renseignez le destinataire, l\'objet et choisissez le compte d\'envoi.',
        'Mettez en forme votre texte (gras, listes, liens, couleurs) via la barre d\'outils.',
        'Joignez des fichiers depuis votre ordinateur ou directement depuis IsrBox.'
      ],
      tip: 'Cette fenêtre est déplaçable : consultez d\'autres fenêtres sans perdre votre brouillon.'
    },
    en: {
      title: 'Compose Email',
      desc: 'Write rich formatted emails with attachments from your PC or IsrBox.',
      steps: [
        'Enter recipients, subject and select the sending account.',
        'Format text (bold, lists, links, colors) using the rich toolbar.',
        'Attach files from your computer or straight from IsrBox.'
      ],
      tip: 'This window moves freely so you can reference other windows while writing.'
    },
    es: {
      title: 'Redactar correo',
      desc: 'Escribe correos con formato enriquecido y adjuntos desde tu PC o IsrBox.',
      steps: [
        'Indica destinatarios, asunto y la cuenta de envío.',
        'Da formato al texto (negrita, listas, enlaces) con la barra superior.',
        'Adjunta archivos desde tu PC o directamente desde IsrBox.'
      ],
      tip: 'Puedes mover esta ventana libremente para consultar otras mientras escribes.'
    }
  },
  firefox: {
    icon: '🦊',
    fr: {
      title: 'Firefox Distant',
      desc: 'Un vrai navigateur Firefox exécuté de manière isolée directement sur votre serveur.',
      steps: [
        'Naviguez normalement : l\'affichage s\'adapte automatiquement quand vous agrandissez ou réduisez la fenêtre.',
        'Utilisez la barre d\'outils en haut pour reconnecter, passer en plein écran ou copier/coller.',
        'Idéal pour accéder aux interfaces de votre réseau local (routeur, NAS, caméras) depuis l\'extérieur.'
      ],
      tip: 'Chaque utilisateur dispose de sa propre session isolée.'
    },
    en: {
      title: 'Remote Firefox',
      desc: 'A full isolated Firefox browser running directly on your IsrBox server.',
      steps: [
        'Browse normally: screen resolution adapts automatically when you resize the window.',
        'Use the top toolbar to reconnect, toggle fullscreen or sync clipboard.',
        'Ideal for reaching internal LAN devices (router, NAS, cameras) from anywhere.'
      ],
      tip: 'Each user gets their own isolated browser session.'
    },
    es: {
      title: 'Firefox Remoto',
      desc: 'Un navegador Firefox aislado ejecutándose directamente en tu servidor IsrBox.',
      steps: [
        'Navega con normalidad: la resolución se adapta automáticamente al redimensionar la ventana.',
        'Usa la barra superior para reconectar, pantalla completa o portapapeles.',
        'Ideal para abrir dispositivos de tu LAN (router, NAS, cámaras) desde fuera.'
      ],
      tip: 'Cada usuario dispone de su propia sesión aislada.'
    }
  },
  office: {
    icon: '📄',
    fr: {
      title: 'IsrBox Office (Collabora)',
      desc: 'Éditez vos documents Word, Excel et PowerPoint directement dans le navigateur.',
      steps: [
        'Modifiez vos fichiers .docx, .xlsx, .pptx et .odt avec la mise en page complète.',
        'Cliquez sur Enregistrer (ou Ctrl+S) : le fichier est sauvegardé directement dans IsrBox.',
        'Exportez facilement en PDF ou téléchargez une copie depuis le menu Fichier.'
      ],
      tip: 'Pensez à enregistrer avant de fermer la fenêtre après une modification.'
    },
    en: {
      title: 'IsrBox Office (Collabora)',
      desc: 'Edit Word, Excel and PowerPoint documents right inside your browser.',
      steps: [
        'Edit .docx, .xlsx, .pptx and .odt files with full formatting support.',
        'Click Save (or Ctrl+S): changes save directly back to IsrBox.',
        'Export to PDF or download a copy anytime from the File menu.'
      ],
      tip: 'Remember to save before closing the window after making edits.'
    },
    es: {
      title: 'IsrBox Office (Collabora)',
      desc: 'Edita documentos de Word, Excel y PowerPoint directamente en el navegador.',
      steps: [
        'Edita archivos .docx, .xlsx, .pptx y .odt con formato completo.',
        'Pulsa Guardar (o Ctrl+S): los cambios se guardan directamente en IsrBox.',
        'Exporta a PDF o descarga una copia desde el menú Archivo.'
      ],
      tip: 'Recuerda guardar antes de cerrar la ventana tras editar.'
    }
  },
  photo: {
    icon: '🎨',
    fr: {
      title: 'Studio Photo',
      desc: 'Retouchez, recadrez, redimensionnez et convertissez vos images en un clin d\'œil.',
      steps: [
        'Ajustez luminosité, contraste, saturation ou appliquez des filtres visuels.',
        'Recadrez, pivotez ou redimensionnez l\'image aux dimensions exactes voulues.',
        'Enregistrez par-dessus l\'original ou exportez en PNG, JPG ou WebP dans IsrBox.'
      ],
      tip: 'Vous pouvez aussi ouvrir n\'importe quelle image depuis l\'Explorateur par clic droit.'
    },
    en: {
      title: 'Photo Studio',
      desc: 'Retouch, crop, resize and convert your images effortlessly.',
      steps: [
        'Adjust brightness, contrast, saturation or apply visual filters.',
        'Crop, rotate or resize images to exact pixel dimensions.',
        'Overwrite the original or export as PNG, JPG or WebP back into IsrBox.'
      ],
      tip: 'You can also right-click any image in File Explorer to open it here.'
    },
    es: {
      title: 'Estudio de Fotos',
      desc: 'Retoca, recorta, redimensiona y convierte tus imágenes al instante.',
      steps: [
        'Ajusta brillo, contraste, saturación o aplica filtros visuales.',
        'Recorta, rota o redimensiona a dimensiones exactas.',
        'Guarda sobre el original o exporta en PNG, JPG o WebP en IsrBox.'
      ],
      tip: 'También puedes abrir cualquier imagen desde el Explorador con clic derecho.'
    }
  },
  pdf: {
    icon: '📕',
    fr: {
      title: 'Éditeur PDF',
      desc: 'Annotez, remplissez des formulaires, signez, recherchez, réorganisez et sécurisez vos PDF.',
      steps: [
        'Ajoutez texte, cases ✓/✗, date du jour, post-it, surlignage, biffage définitif, formes, images IsrBox et signature (dessinée ou tapée).',
        'Réorganisez vos pages par glisser-déposer à gauche ou via le menu ⋯ (pivoter tout, inverser, extraire la page).',
        'Appuyez sur Ctrl+F pour rechercher un mot dans tout le PDF avec surlignage sur la page.',
        'Dans Optimiser : compressez, convertissez en N&B, ajoutez filigrane, en-tête/pied de page, numéros et chiffrement AES-256.'
      ],
      tip: 'Utilisez Ctrl+Molette pour zoomer, Ctrl+D pour dupliquer une annotation et 📑/🛠️ pour replier les panneaux.'
    },
    en: {
      title: 'PDF Studio',
      desc: 'Annotate, fill forms, sign, search text, reorganize pages and secure your PDFs.',
      steps: [
        'Add text, ✓/✗ checkmarks, today\'s date, sticky notes, highlights, redactions, shapes, IsrBox images and drawn or typed signatures.',
        'Drag & drop page thumbnails on the left or open ⋯ to rotate all, reverse order or extract the current page.',
        'Press Ctrl+F to search text across the entire PDF with live highlights.',
        'Under Optimize: compress, convert to grayscale, add watermarks, headers/footers, page numbers and AES-256 permissions.'
      ],
      tip: 'Use Ctrl+Scroll to zoom, Ctrl+D to duplicate an annotation and 📑/🛠️ to toggle side panels.'
    },
    es: {
      title: 'Editor PDF',
      desc: 'Anota, rellena formularios, firma, busca texto, reordena páginas y protege tus PDF.',
      steps: [
        'Añade texto, marcas ✓/✗, fecha, notas adhesivas, resaltado, censura, formas, imágenes de IsrBox y firma (dibujada o escrita).',
        'Arrastra las miniaturas a la izquierda o usa ⋯ para rotar todo, invertir orden o extraer la página actual.',
        'Pulsa Ctrl+F para buscar texto en todo el PDF con resaltado en vivo.',
        'En Optimizar: comprime, pasa a escala de grises, añade marca de agua, encabezado/pie, numeración y cifrado AES-256.'
      ],
      tip: 'Usa Ctrl+Rueda para zoom, Ctrl+D para duplicar una anotación y 📑/🛠️ para plegar paneles.'
    }
  },
  archive: {
    icon: '📦',
    fr: {
      title: 'Archiveur IsrBox',
      desc: 'Compressez, décompressez, explorez, chiffrez et convertissez vos archives (ZIP, 7Z, RAR, TAR, GZ, XZ, ZST).',
      steps: [
        'Double-cliquez sur une archive dans l’Explorateur ou déposez-la ici pour parcourir son arborescence.',
        'Prévisualisez instantanément textes, codes et images à l’intérieur sans tout extraire.',
        'Passez en mode Compresser pour créer une archive (.zip, .7z, .tar.gz, .tar.xz…) avec mot de passe AES-256.',
        'Testez l’intégrité CRC32, ajoutez/supprimez des fichiers ou convertissez le format en un clic.'
      ],
      tip: 'Faites un clic droit sur plusieurs fichiers dans l’Explorateur → « Compresser en archive… » pour les ajouter directement.'
    },
    en: {
      title: 'IsrBox Archive Studio',
      desc: 'Compress, extract, inspect, encrypt and convert archives (ZIP, 7Z, RAR, TAR, GZ, XZ, ZST).',
      steps: [
        'Double-click any archive in File Explorer or drop one here to browse its folder tree.',
        'Instantly preview text, code and images inside an archive without extracting everything.',
        'Switch to Compress mode to build .zip, .7z, .tar.gz or .tar.xz archives with optional AES-256 encryption.',
        'Verify integrity, add/delete entries inside ZIP/7Z archives or convert formats in one click.'
      ],
      tip: 'Right-click selected files in File Explorer → "Compress to Archive…" to queue them instantly.'
    },
    es: {
      title: 'Archivador IsrBox',
      desc: 'Comprime, descomprime, explora, cifra y convierte archivos (ZIP, 7Z, RAR, TAR, GZ, XZ, ZST).',
      steps: [
        'Haz doble clic en cualquier archivo en el Explorador o suéltalo aquí para explorar su contenido.',
        'Previsualiza textos, código e imágenes dentro del archivo sin extraerlo todo.',
        'Cambia al modo Comprimir para crear archivos .zip, .7z, .tar.gz o .tar.xz con cifrado AES-256.',
        'Verifica integridad, añade/elimina entradas en ZIP/7Z o convierte formatos con un clic.'
      ],
      tip: 'Haz clic derecho sobre archivos en el Explorador → "Comprimir en archivo…" para añadirlos al instante.'
    }
  },
  solitaire: {
    icon: '🃏',
    fr: {
      title: 'Solitaire (Klondike)',
      desc: 'Empilez les 4 familles de l’As au Roi en haut à droite en alternant rouge et noir sur le tableau.',
      steps: [
        'Glissez-déposez une carte (ou toute une suite visible) sur une colonne compatible.',
        'Double-cliquez sur une carte pour l’envoyer automatiquement au meilleur emplacement (ou clic droit vers les fondations).',
        'Choisissez Pioche 1 ou 3 cartes, 4 thèmes de tapis, Annuler (Ctrl+Z), Indice (H) et Finition auto.'
      ],
      tip: 'Votre partie en cours et vos records (score, temps, séries) sont sauvegardés automatiquement.'
    },
    en: {
      title: 'Solitaire (Klondike)',
      desc: 'Build all four suits from Ace to King in the top-right foundations using alternating colors on the tableau.',
      steps: [
        'Drag and drop any face-up card (or valid stack) onto a compatible column or foundation.',
        'Double-click a card to auto-move it to the best spot (or right-click to send directly to foundation).',
        'Switch Draw 1/3 mode, pick from 4 table themes, use Undo (Ctrl+Z), Hint (H) and Auto-Finish.'
      ],
      tip: 'Your current game and personal bests (score, time, streaks) are saved automatically.'
    },
    es: {
      title: 'Solitario (Klondike)',
      desc: 'Ordena los 4 palos del As al Rey arriba a la derecha alternando rojo y negro en el tablero.',
      steps: [
        'Arrastra y suelta cualquier carta (o escalera visible) sobre una columna compatible.',
        'Haz doble clic en una carta para moverla automáticamente (o clic derecho hacia las fundaciones).',
        'Elige 1 o 3 cartas, 4 temas de tapete, Deshacer (Ctrl+Z), Pista (H) y Autocompletar.'
      ],
      tip: 'Tu partida actual y tus récords se guardan automáticamente.'
    }
  },
  mines: {
    icon: '💣',
    fr: {
      title: 'Démineur (Mines)',
      desc: 'Découvrez toutes les cases sûres du plateau sans déclencher de mine grâce aux chiffres indicateurs.',
      steps: [
        'Clic gauche pour révéler une case (le premier clic est toujours sûr et ouvre une zone libre).',
        'Clic droit (ou mode Drapeau 🚩 / appui long tactile) pour marquer une mine suspectée.',
        'Cliquez sur un chiffre déjà entouré du bon nombre de drapeaux pour ouvrir instantanément toutes ses voisines.',
        'Choisissez Débutant, Intermédiaire, Expert ou Grille personnalisée, avec Indice intelligent (H), Pause (P) et 4 thèmes.'
      ],
      tip: 'Vos parties en cours et vos meilleurs temps par niveau sont sauvegardés automatiquement.'
    },
    en: {
      title: 'Mines (Minesweeper)',
      desc: 'Uncover every safe tile on the board without detonating a mine using the adjacent number clues.',
      steps: [
        'Left-click to reveal a tile (your first click is always guaranteed safe with an open pocket).',
        'Right-click (or toggle Flag mode 🚩 / long-press on touch) to flag suspected mines.',
        'Click any revealed number whose adjacent flags match its count to chord-open all remaining neighbors.',
        'Play Beginner, Medium, Expert, or Custom grids with Smart Hints (H), Pause (P), SFX, and 4 board themes.'
      ],
      tip: 'Your in-progress game and best times per difficulty are automatically saved.'
    },
    es: {
      title: 'Buscaminas (Mines)',
      desc: 'Descubre todas las casillas seguras del tablero sin detonar ninguna mina usando los números guía.',
      steps: [
        'Clic izquierdo para revelar una casilla (el primer clic siempre es seguro).',
        'Clic derecho (o modo Bandera 🚩 / pulsación larga) para marcar minas.',
        'Haz clic en un número rodeado por suficientes banderas para abrir al instante sus vecinas.',
        'Elige Principiante, Medio, Experto o Personalizado, con Pista inteligente (H), Pausa (P) y 4 temas.'
      ],
      tip: 'Tu partida actual y tus mejores tiempos se guardan automáticamente.'
    }
  },
  photos: {
    icon: '🖼️',
    fr: {
      title: 'Photos IsrBox',
      desc: 'Visionnez, triez, classez par date et organisez toute votre photothèque en albums et favoris.',
      steps: [
        'Parcourez toutes vos photos par chronologie mensuelle, dossier, album, étiquette, favoris ou doublons.',
        'Cliquez sur une photo pour ouvrir la visionneuse cinéma (zoom, diaporama, rotation, infos EXIF, note ★, tags).',
        'Cochez plusieurs photos pour les ajouter à un album, les déplacer, les compresser ou les supprimer en lot.',
        'Utilisez ✨ Classer pour ranger automatiquement un dossier en sous-dossiers Année/Mois selon la date EXIF.'
      ],
      tip: 'Raccourcis visionneuse : ← / → naviguer, Espace diaporama, F favori, R pivoter, I infos EXIF.'
    },
    en: {
      title: 'IsrBox Photos',
      desc: 'Browse, sort, auto-organize by date and manage your entire photo library with albums and favorites.',
      steps: [
        'Browse all your photos by monthly timeline, folder, album, tags, favorites or exact duplicate detector.',
        'Click any photo to open the cinema viewer (zoom, slideshow, rotate, EXIF info, ★ rating, tags).',
        'Check multiple photos to batch-add to albums, move, compress or delete them.',
        'Use ✨ Auto-Sort to organize any folder into clean Year/Month subfolders by EXIF date.'
      ],
      tip: 'Viewer shortcuts: ← / → navigate, Space slideshow, F favorite, R rotate, I EXIF info.'
    },
    es: {
      title: 'Fotos IsrBox',
      desc: 'Visualiza, ordena por fecha y organiza toda tu fototeca con álbumes y favoritos.',
      steps: [
        'Explora tus fotos por cronología mensual, carpeta, álbum, etiquetas, favoritos o detector de duplicados.',
        'Haz clic en una foto para abrir el visor cine (zoom, presentación, rotar, datos EXIF, ★ y etiquetas).',
        'Selecciona varias fotos para añadirlas a un álbum, moverlas, comprimirlas o eliminarlas en lote.',
        'Usa ✨ Clasificar para ordenar carpetas automáticamente por Año/Mes según fecha EXIF.'
      ],
      tip: 'Atajos del visor: ← / → navegar, Espacio presentación, F favorito, R rotar, I info EXIF.'
    }
  },
  notepad: {
    icon: '🗒️',
    fr: {
      title: 'Bloc-notes',
      desc: 'Éditeur léger pour vos notes, fichiers texte, scripts et configurations.',
      steps: [
        'Modifiez vos fichiers .txt, .md, .json, .csv ou scripts directement.',
        'Cliquez sur Enregistrer (ou Ctrl+S) pour écrire vos modifications sur le serveur.',
        'Créez un nouveau fichier texte à la volée dans le dossier courant.'
      ],
      tip: 'Parfait pour éditer rapidement un fichier de configuration ou une note.'
    },
    en: {
      title: 'Notepad',
      desc: 'Lightweight editor for plain notes, text files, scripts and configs.',
      steps: [
        'Edit .txt, .md, .json, .csv or script files directly.',
        'Click Save (or Ctrl+S) to persist changes straight to the server.',
        'Create new text files on the fly in any folder.'
      ],
      tip: 'Great for quick notes or editing configuration files.'
    },
    es: {
      title: 'Bloc de notas',
      desc: 'Editor ligero para notas, archivos de texto, scripts y configuraciones.',
      steps: [
        'Edita archivos .txt, .md, .json, .csv o scripts directamente.',
        'Pulsa Guardar (o Ctrl+S) para guardar los cambios en el servidor.',
        'Crea nuevos archivos de texto al instante en cualquier carpeta.'
      ],
      tip: 'Perfecto para notas rápidas o archivos de configuración.'
    }
  },
  epub: {
    icon: '📚',
    fr: {
      title: 'Éditeur EPUB 3',
      desc: 'Rédigez, mettez en page, validez et publiez vos livres EPUB 3 (LTR & RTL).',
      steps: [
        'Organisez vos chapitres, pages préliminaires (dédicace, prologue, colophon), statuts et notes privées dans le panneau gauche.',
        'Utilisez les menus « ＋ Insérer » et « ✨ Outils » pour lettrines, encadrés, notes de bas de page, images IsrBox et liens internes.',
        'Basculez entre feuille Jour/Sépia/Nuit, Aperçu Live, code XHTML ou la Liseuse double page.',
        'Vérifiez votre livre avec le Validateur EPUB 3 / XHTML puis exportez en EPUB, PDF, DOCX ou MOBI.'
      ],
      tip: 'Les titres H2 génèrent automatiquement une table des matières multi-niveaux dans votre EPUB.'
    },
    en: {
      title: 'EPUB 3 Studio',
      desc: 'Write, typeset, validate and publish complete EPUB 3 books (LTR & RTL).',
      steps: [
        'Organize chapters, front/back matter (dedication, prologue, colophon), status badges and private notes in the left panel.',
        'Use the "+ Insert" and "Tools" menus for drop caps, callouts, footnotes, IsrBox images and chapter links.',
        'Switch between Day/Sepia/Night paper sheets, Live Preview, XHTML source or the 2-Page E-Reader.',
        'Validate XHTML & ISBN in the Stats tab, then export to EPUB, PDF, DOCX or MOBI.'
      ],
      tip: 'H2 headings automatically build a nested multi-level Table of Contents inside your EPUB.'
    },
    es: {
      title: 'Estudio EPUB 3',
      desc: 'Escribe, maqueta, valida y publica libros EPUB 3 completos (LTR y RTL).',
      steps: [
        'Organiza capítulos, secciones (dedicatoria, prólogo, colofón), estados y notas privadas en el panel izquierdo.',
        'Usa los menús «＋ Insertar» y «✨ Herramientas» para capitulares, recuadros, notas al pie, imágenes de IsrBox y enlaces internos.',
        'Alterna entre papel Día/Sepia/Noche, Vista previa, código XHTML o el Lector a doble página.',
        'Valida XHTML e ISBN en Datos y exporta a EPUB, PDF, DOCX o MOBI.'
      ],
      tip: 'Los títulos H2 generan automáticamente un índice multinivel dentro del archivo EPUB.'
    }
  },
  viewer: {
    icon: '👁️',
    fr: {
      title: 'Visionneuse rapide',
      desc: 'Prévisualisez vos images, PDF, vidéos et fichiers audio sans téléchargement.',
      steps: [
        'Consultez le fichier en grand format ou agrandissez la fenêtre pour plus de confort.',
        'Utilisez les boutons en haut pour télécharger ou ouvrir dans un éditeur si disponible.',
        'Les vidéos et audios se lisent en streaming direct (avance rapide incluse).'
      ],
      tip: 'Double-cliquez sur la barre de titre pour passer en mode plein écran.'
    },
    en: {
      title: 'Quick Viewer',
      desc: 'Preview images, PDFs, videos and audio instantly without downloading.',
      steps: [
        'Inspect files comfortably and maximize the window for full detail.',
        'Use the top buttons to download or open in an editor when available.',
        'Videos and audio stream smoothly with full seeking support.'
      ],
      tip: 'Double-click the title bar to expand to full screen.'
    },
    es: {
      title: 'Visor rápido',
      desc: 'Previsualiza imágenes, PDF, vídeos y audio sin descargar nada.',
      steps: [
        'Visualiza el archivo en grande o maximiza la ventana para mayor comodidad.',
        'Usa los botones superiores para descargar o abrir en un editor.',
        'Los vídeos y audios se reproducen en streaming con avance rápido.'
      ],
      tip: 'Haz doble clic en la barra de título para ver a pantalla completa.'
    }
  },
  calculator: {
    icon: '🧮',
    fr: {
      title: 'Calculatrice',
      desc: '4 modes intégrés : Standard, Scientifique, Convertisseur d\'unités et Finance / TVA.',
      steps: [
        'Standard & Scientifique : priorité opératoire, parenthèses ( ), trigonométrie (DEG/RAD), mémoire (MC/MR/M+/M−) et historique cliquable (🕘).',
        'Unités : convertissez en direct stockage (Go/To/GiB), longueurs, poids, températures, surfaces, volumes, vitesses et temps.',
        'TVA / Finance : calculez HT ↔ TTC (18%, 20%…), remises et mensualités de crédit en un clin d\'œil.',
        'Cliquez sur le résultat (ou Ctrl+C) pour copier et utilisez Ctrl+V pour coller un nombre.'
      ],
      tip: 'Tous les raccourcis clavier (+, -, *, /, ^, %, (, ), Entrée, Échap) fonctionnent directement.'
    },
    en: {
      title: 'Calculator',
      desc: '4 built-in modes: Standard, Scientific, Unit Converter and Finance / VAT.',
      steps: [
        'Standard & Scientific: full operator precedence, parentheses, trigonometry (DEG/RAD), memory (MC/MR/M+/M−) and clickable history (🕘).',
        'Converter: instant conversion for storage (GB/TB/GiB), length, weight, temperature, area, volume, speed and time.',
        'Finance / VAT: compute tax-excl. ↔ tax-incl., discounts and monthly loan payments live.',
        'Click the display (or press Ctrl+C) to copy and Ctrl+V to paste any number.'
      ],
      tip: 'Full keyboard input (+, -, *, /, ^, %, (, ), Enter, Esc) works out of the box.'
    },
    es: {
      title: 'Calculadora',
      desc: '4 modos integrados: Estándar, Científica, Conversor de unidades y Finanzas / IVA.',
      steps: [
        'Estándar y Científica: precedencia de operadores, paréntesis, trigonometría (DEG/RAD), memoria (MC/MR/M+/M−) e historial (🕘).',
        'Unidades: convierte al instante datos (GB/TB/GiB), longitud, peso, temperatura, área, volumen, velocidad y tiempo.',
        'Finanzas / IVA: calcula sin/con IVA, descuentos y cuotas mensuales de préstamo.',
        'Haz clic en el resultado (o Ctrl+C) para copiar y Ctrl+V para pegar un número.'
      ],
      tip: 'Funciona con todos los atajos de teclado (+, -, *, /, ^, %, (, ), Enter, Esc).'
    }
  },
  generic: {
    icon: '💡',
    fr: {
      title: 'Fenêtre IsrBox',
      desc: 'Gérez librement vos fenêtres comme sur un vrai bureau.',
      steps: [
        'Déplacez la fenêtre en glissant sa barre de titre.',
        'Redimensionnez depuis le coin inférieur droit ou double-cliquez la barre de titre pour agrandir.',
        'Réduisez dans la barre des tâches en bas pour y revenir plus tard.'
      ],
      tip: 'Vos fenêtres ouvertes sont restaurées automatiquement si vous actualisez la page.'
    },
    en: {
      title: 'IsrBox Window',
      desc: 'Arrange your windows freely just like a desktop operating system.',
      steps: [
        'Drag the title bar to move the window anywhere.',
        'Resize from the bottom-right corner or double-click the title bar to maximize.',
        'Minimize to the bottom taskbar to resume later.'
      ],
      tip: 'Open windows are automatically restored when you refresh the page.'
    },
    es: {
      title: 'Ventana IsrBox',
      desc: 'Organiza tus ventanas libremente como en un escritorio real.',
      steps: [
        'Arrastra la barra de título para mover la ventana.',
        'Redimensiona desde la esquina inferior derecha o haz doble clic en el título para maximizar.',
        'Minimiza a la barra de tareas inferior para volver más tarde.'
      ],
      tip: 'Las ventanas abiertas se restauran automáticamente al recargar la página.'
    }
  }
};

let __winTutoPop = null;
let __winTutoShowTimer = null;
let __winTutoHideTimer = null;
let __winTutoActiveBtn = null;
let __winTutoPinned = false;

function _ensureWinTutoPopover() {
  if (__winTutoPop) return __winTutoPop;
  const pop = document.createElement('div');
  pop.id = 'os-win-tuto-popover';
  pop.setAttribute('role', 'tooltip');
  document.body.appendChild(pop);

  pop.addEventListener('mouseenter', () => {
    if (__winTutoHideTimer) { clearTimeout(__winTutoHideTimer); __winTutoHideTimer = null; }
  });
  pop.addEventListener('mouseleave', () => {
    if (!__winTutoPinned) _scheduleHideWinTuto(180);
  });
  document.addEventListener('mousedown', (e) => {
    if (!__winTutoPop || !__winTutoPop.classList.contains('visible')) return;
    if (e.target.closest('#os-win-tuto-popover') || e.target.closest('.os-win-help-btn')) return;
    hideWinTutorial();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && __winTutoPop && __winTutoPop.classList.contains('visible')) {
      hideWinTutorial();
    }
  });
  window.addEventListener('resize', () => {
    if (__winTutoPop && __winTutoPop.classList.contains('visible')) hideWinTutorial();
  });

  __winTutoPop = pop;
  return pop;
}

function _resolveWinTutorial(meta) {
  const lang = _winTutoLang();
  const base = WIN_TUTORIALS[meta?.type] || WIN_TUTORIALS.generic;
  const loc = base[lang] || base.fr;
  let tabLoc = null;
  if (meta?.type === 'admin' && base.tabs && meta.adminActiveTab && base.tabs[meta.adminActiveTab]) {
    tabLoc = base.tabs[meta.adminActiveTab][lang] || base.tabs[meta.adminActiveTab].fr;
  } else if (meta?.type === 'settings' && base.tabs && meta.settingsActiveTab && base.tabs[meta.settingsActiveTab]) {
    tabLoc = base.tabs[meta.settingsActiveTab][lang] || base.tabs[meta.settingsActiveTab].fr;
  }
  return {
    icon: base.icon || '💡',
    title: loc.title,
    badge: tabLoc?.badge || '',
    desc: tabLoc?.desc || loc.desc,
    steps: tabLoc?.steps || loc.steps || [],
    tip: tabLoc?.tip || loc.tip || ''
  };
}

function showWinTutorial(meta, anchorBtn, pin = false) {
  if (!anchorBtn || !document.body.contains(anchorBtn)) return;
  if (__winTutoShowTimer) { clearTimeout(__winTutoShowTimer); __winTutoShowTimer = null; }
  if (__winTutoHideTimer) { clearTimeout(__winTutoHideTimer); __winTutoHideTimer = null; }

  const pop = _ensureWinTutoPopover();
  const data = _resolveWinTutorial(meta);
  const tipPrefix = _winTutoLang() === 'en' ? 'Tip:' : (_winTutoLang() === 'es' ? 'Consejo:' : 'Astuce :');

  const tutoIco = (window.IsrIcons && meta && meta.type && window.IsrIcons.hasApp(meta.type))
    ? window.IsrIcons.app(meta.type, 'sm')
    : data.icon;

  pop.innerHTML = `
    <div class="tuto-head">
      <div class="tuto-head-main">
        <span class="tuto-head-ico">${tutoIco}</span>
        <span>${escHtml(data.title)}</span>
      </div>
      ${data.badge ? `<span class="tuto-badge">${escHtml(data.badge)}</span>` : ''}
    </div>
    <p class="tuto-desc">${escHtml(data.desc)}</p>
    ${data.steps.length ? `<ul class="tuto-steps">${data.steps.map((s, i) => `<li><span class="tuto-step-dot">${i + 1}</span><span>${escHtml(s)}</span></li>`).join('')}</ul>` : ''}
    ${data.tip ? `<div class="tuto-tip"><span>💡</span><span><strong>${escHtml(tipPrefix)}</strong> ${escHtml(data.tip.replace(/^(Astuce\s*:\s*|Tip\s*:\s*|Consejo\s*:\s*)/i, ''))}</span></div>` : ''}
  `;

  if (__winTutoActiveBtn && __winTutoActiveBtn !== anchorBtn) {
    __winTutoActiveBtn.classList.remove('is-open');
  }
  __winTutoActiveBtn = anchorBtn;
  __winTutoPinned = !!pin;
  anchorBtn.classList.add('is-open');

  // Measure and clamp inside viewport (never clipped by window overflow or taskbar)
  pop.style.left = '-9999px';
  pop.style.top = '-9999px';
  pop.classList.add('visible');
  const popW = pop.offsetWidth || 336;
  const popH = pop.offsetHeight || 220;
  const rect = anchorBtn.getBoundingClientRect();
  const margin = 12;
  const left = Math.max(margin, Math.min(window.innerWidth - popW - margin, rect.left - 12));
  let top = rect.bottom + 8;
  if (top + popH > window.innerHeight - 54) {
    top = Math.max(margin, rect.top - popH - 8);
  }
  pop.style.left = Math.round(left) + 'px';
  pop.style.top = Math.round(top) + 'px';
}

function hideWinTutorial(onlyForBtn = null) {
  if (onlyForBtn && __winTutoActiveBtn !== onlyForBtn) return;
  if (__winTutoShowTimer) { clearTimeout(__winTutoShowTimer); __winTutoShowTimer = null; }
  if (__winTutoHideTimer) { clearTimeout(__winTutoHideTimer); __winTutoHideTimer = null; }
  if (__winTutoPop) __winTutoPop.classList.remove('visible');
  if (__winTutoActiveBtn) {
    __winTutoActiveBtn.classList.remove('is-open');
    __winTutoActiveBtn = null;
  }
  __winTutoPinned = false;
}

function _scheduleHideWinTuto(delayMs = 220) {
  if (__winTutoShowTimer) { clearTimeout(__winTutoShowTimer); __winTutoShowTimer = null; }
  if (__winTutoHideTimer) clearTimeout(__winTutoHideTimer);
  __winTutoHideTimer = setTimeout(() => {
    __winTutoHideTimer = null;
    if (!__winTutoPinned) hideWinTutorial();
  }, delayMs);
}

function createOSWindow({ title, icon, width = 940, height = 600, type = 'generic', singletonKey = null, resizable = true }) {
  if (singletonKey) {
    for (const [id, meta] of windowsRegistry.entries()) {
      if (meta.singletonKey === singletonKey) {
        if (meta.el.classList.contains('minimized')) {
          meta.el.classList.remove('minimized');
          meta.taskBtn.classList.remove('is-minimized');
        }
        focusOSWindow(id);
        return meta;
      }
    }
  }

  windowCounter++;
  const winId = 'oswin_' + windowCounter;
  const offset = ((windowCounter - 1) % 7) * 28;
  const geomKey = singletonKey || type;
  const savedGeom = loadWinGeom(geomKey);
  const safeW = Math.min(window.innerWidth - 40, savedGeom?.width || width);
  const safeH = Math.min(window.innerHeight - 70, savedGeom?.height || height);
  const defLeft = Math.max(16, Math.min(window.innerWidth - safeW - 16, 120 + offset));
  const defTop = Math.max(12, Math.min(window.innerHeight - safeH - 56, 24 + offset));

  const winEl = document.createElement('div');
  winEl.className = 'os-window' + (resizable ? '' : ' no-resize');
  winEl.id = winId;
  winEl.style.width = safeW + 'px';
  winEl.style.height = safeH + 'px';
  winEl.style.left = Math.max(0, Math.min(window.innerWidth - 100, savedGeom?.left ?? defLeft)) + 'px';
  winEl.style.top = Math.max(0, Math.min(window.innerHeight - 90, savedGeom?.top ?? defTop)) + 'px';
  if (resizable && savedGeom?.maximized) winEl.classList.add('maximized');

  const winIconHtml = (window.IsrIcons && window.IsrIcons.hasApp(type)) ? window.IsrIcons.app(type, 'sm') : icon;
  const taskIconHtml = (window.IsrIcons && window.IsrIcons.hasApp(type)) ? window.IsrIcons.app(type, 'sm') : icon;

  winEl.innerHTML = `
    <div class="os-win-header">
      <div class="os-win-title">
        <span class="os-win-title-ico">${winIconHtml}</span>
        <span class="os-win-title-text">${escHtml(title)}</span>
        <button type="button" class="os-win-help-btn" aria-label="?" tabindex="-1">?</button>
      </div>
      <div class="os-win-controls">
        <button type="button" class="os-ctrl-btn act-min">—</button>
        ${resizable ? '<button type="button" class="os-ctrl-btn act-max">□</button>' : ''}
        <button type="button" class="os-ctrl-btn close act-close">✕</button>
      </div>
    </div>
    <div class="os-win-body"></div>
  `;
  document.body.appendChild(winEl);

  const taskBtn = document.createElement('button');
  taskBtn.type = 'button';
  taskBtn.className = 'taskbar-app-btn';
  taskBtn.innerHTML = `<span class="tb-ico">${taskIconHtml}</span> <span class="tb-lbl">${escHtml(title)}</span>`;
  document.getElementById('taskbar-apps').appendChild(taskBtn);

  const meta = {
    id: winId,
    el: winEl,
    bodyEl: winEl.querySelector('.os-win-body'),
    titleEl: winEl.querySelector('.os-win-title-text'),
    helpBtn: winEl.querySelector('.os-win-help-btn'),
    taskBtn,
    taskLabelEl: taskBtn.querySelector('.tb-lbl'),
    type,
    singletonKey,
    explorerState: null,
    cleanups: []
  };
  windowsRegistry.set(winId, meta);

  // Wire contextual hover/click tutorial on the title bar ? button
  if (meta.helpBtn) {
    meta.helpBtn.addEventListener('mousedown', (e) => e.stopPropagation());
    meta.helpBtn.addEventListener('dblclick', (e) => e.stopPropagation());
    meta.helpBtn.addEventListener('mouseenter', () => {
      if (__winTutoHideTimer) { clearTimeout(__winTutoHideTimer); __winTutoHideTimer = null; }
      const alreadyOpen = __winTutoPop && __winTutoPop.classList.contains('visible');
      if (alreadyOpen) {
        showWinTutorial(meta, meta.helpBtn, false);
      } else {
        if (__winTutoShowTimer) clearTimeout(__winTutoShowTimer);
        __winTutoShowTimer = setTimeout(() => {
          __winTutoShowTimer = null;
          showWinTutorial(meta, meta.helpBtn, false);
        }, 110);
      }
    });
    meta.helpBtn.addEventListener('mouseleave', () => {
      if (__winTutoShowTimer) { clearTimeout(__winTutoShowTimer); __winTutoShowTimer = null; }
      if (!__winTutoPinned) _scheduleHideWinTuto(220);
    });
    meta.helpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isSamePinned = __winTutoPinned && __winTutoActiveBtn === meta.helpBtn && __winTutoPop && __winTutoPop.classList.contains('visible');
      if (isSamePinned) hideWinTutorial();
      else showWinTutorial(meta, meta.helpBtn, true);
    });
  }

  winEl.addEventListener('mousedown', () => focusOSWindow(winId));

  const header = winEl.querySelector('.os-win-header');
  let dragging = false, startX = 0, startY = 0;

  header.addEventListener('mousedown', (e) => {
    if (e.target.closest('.os-win-controls') || e.target.closest('.os-win-help-btn') || winEl.classList.contains('maximized')) return;
    hideWinTutorial(meta.helpBtn);
    dragging = true;
    startX = e.clientX - winEl.offsetLeft;
    startY = e.clientY - winEl.offsetTop;
    focusOSWindow(winId);
  });

  const onWinMove = (e) => {
    if (!dragging) return;
    const maxL = window.innerWidth - 100;
    const maxT = window.innerHeight - 90;
    winEl.style.left = Math.max(-winEl.offsetWidth + 100, Math.min(maxL, e.clientX - startX)) + 'px';
    winEl.style.top = Math.max(0, Math.min(maxT, e.clientY - startY)) + 'px';
  };
  const onWinUp = () => {
    if (dragging) { dragging = false; saveWinGeom(geomKey, winEl); }
  };
  window.addEventListener('mousemove', onWinMove);
  window.addEventListener('mouseup', onWinUp);
  meta.cleanups.push(() => {
    window.removeEventListener('mousemove', onWinMove);
    window.removeEventListener('mouseup', onWinUp);
    hideWinTutorial(meta.helpBtn);
  });

  if (resizable) {
    winEl.addEventListener('mouseup', () => {
      if (!winEl.classList.contains('maximized')) saveWinGeom(geomKey, winEl);
    });
    header.addEventListener('dblclick', (e) => {
      if (!e.target.closest('.os-win-controls') && !e.target.closest('.os-win-help-btn')) {
        hideWinTutorial(meta.helpBtn);
        winEl.classList.toggle('maximized');
        saveWinGeom(geomKey, winEl);
        saveOpenWindowsSession();
      }
    });
    winEl.querySelector('.act-max').addEventListener('click', (e) => {
      e.stopPropagation();
      hideWinTutorial(meta.helpBtn);
      winEl.classList.toggle('maximized');
      saveWinGeom(geomKey, winEl);
      focusOSWindow(winId);
      saveOpenWindowsSession();
    });
  }

  winEl.querySelector('.act-min').addEventListener('click', (e) => {
    e.stopPropagation();
    hideWinTutorial(meta.helpBtn);
    winEl.classList.add('minimized');
    taskBtn.classList.add('is-minimized');
    taskBtn.classList.remove('is-focused');
    if (focusedWindowId === winId) focusedWindowId = null;
    saveOpenWindowsSession();
  });

  winEl.querySelector('.act-close').addEventListener('click', (e) => {
    e.stopPropagation();
    hideWinTutorial(meta.helpBtn);
    meta.cleanups.forEach(fn => { try { fn(); } catch (_) {} });
    winEl.remove();
    taskBtn.remove();
    windowsRegistry.delete(winId);
    if (focusedWindowId === winId) {
      const rem = Array.from(windowsRegistry.keys());
      focusedWindowId = rem.length ? rem[rem.length - 1] : null;
      if (focusedWindowId) focusOSWindow(focusedWindowId);
    }
    saveOpenWindowsSession();
  });

  taskBtn.addEventListener('click', () => {
    if (winEl.classList.contains('minimized')) {
      winEl.classList.remove('minimized');
      taskBtn.classList.remove('is-minimized');
      focusOSWindow(winId);
    } else if (focusedWindowId === winId) {
      winEl.classList.add('minimized');
      taskBtn.classList.add('is-minimized');
      taskBtn.classList.remove('is-focused');
      focusedWindowId = null;
      saveOpenWindowsSession();
    } else {
      focusOSWindow(winId);
    }
  });

  focusOSWindow(winId);
  return meta;
}

function focusOSWindow(winId) {
  const meta = windowsRegistry.get(winId);
  if (!meta) return;
  if (focusedWindowId === winId && meta.el.classList.contains('focused') && !meta.el.classList.contains('minimized')) {
    return;
  }
  focusedWindowId = winId;
  meta.el.style.zIndex = ++topZIndex;
  windowsRegistry.forEach((m, id) => {
    const isFoc = id === winId && !m.el.classList.contains('minimized');
    m.el.classList.toggle('focused', isFoc);
    m.taskBtn.classList.toggle('is-focused', isFoc);
  });
  saveOpenWindowsSession();
}

function getActiveExplorerMeta() {
  if (focusedWindowId && windowsRegistry.has(focusedWindowId)) {
    const m = windowsRegistry.get(focusedWindowId);
    if (m.type === 'explorer' && !m.el.classList.contains('minimized')) return m;
  }
  for (const m of Array.from(windowsRegistry.values()).reverse()) {
    if (m.type === 'explorer' && !m.el.classList.contains('minimized')) return m;
  }
  return null;
}

function tileOpenWindows() {
  const openWins = Array.from(windowsRegistry.values()).filter(m => !m.el.classList.contains('minimized'));
  if (!openWins.length) return;
  const cols = Math.ceil(Math.sqrt(openWins.length));
  const rows = Math.ceil(openWins.length / cols);
  const availW = window.innerWidth - 130;
  const availH = window.innerHeight - 54;
  const w = Math.floor(availW / cols);
  const h = Math.floor(availH / rows);

  openWins.forEach((m, idx) => {
    m.el.classList.remove('maximized');
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    m.el.style.left = (124 + c * w) + 'px';
    m.el.style.top = (6 + r * h) + 'px';
    m.el.style.width = (w - 8) + 'px';
    m.el.style.height = (h - 8) + 'px';
  });
}

function filterStartMenuApps(query) {
  const norm = String(query || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const grid = document.getElementById('start-apps-grid');
  if (!grid) return;
  grid.querySelectorAll('.start-app-tile').forEach(tile => {
    const hay = ((tile.textContent || '') + ' ' + (tile.dataset.kw || ''))
      .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    tile.style.display = (!norm || hay.includes(norm)) ? '' : 'none';
  });
}

function toggleStartMenu(forceState = null) {
  const sm = document.getElementById('start-menu');
  if (!sm) return;
  if (forceState === null) sm.classList.toggle('open');
  else sm.classList.toggle('open', forceState);
  if (sm.classList.contains('open')) {
    toggleAppearancePopover(false);
    if (typeof toggleNotificationCenter === 'function') toggleNotificationCenter(false);
    const inp = document.getElementById('start-app-search');
    if (inp) {
      inp.value = '';
      filterStartMenuApps('');
      setTimeout(() => inp.focus(), 40);
    }
  }
}
function toggleAppearancePopover(forceState = null) {
  const pop = document.getElementById('appearance-popover');
  const btn = document.getElementById('tray-theme-btn');
  if (!pop) return;
  const open = forceState === null ? !pop.classList.contains('open') : Boolean(forceState);
  pop.classList.toggle('open', open);
  if (btn) btn.classList.toggle('open', open);
  if (open) {
    toggleStartMenu(false);
    if (typeof toggleNotificationCenter === 'function') toggleNotificationCenter(false);
    syncAppearanceUI();
  }
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#start-menu') && !e.target.closest('.start-btn')) toggleStartMenu(false);
  if (!e.target.closest('#appearance-popover') && !e.target.closest('#tray-theme-btn')) toggleAppearancePopover(false);
});

function getDesktopShortcuts() {
  try { return JSON.parse(localStorage.getItem(DESK_SC_KEY) || '[]'); }
  catch (e) { return []; }
}

function saveDesktopShortcuts(list) {
  localStorage.setItem(DESK_SC_KEY, JSON.stringify(list));
  renderDesktopShortcuts();
}

function addDesktopShortcutsFromItems(srcShare, items) {
  const list = getDesktopShortcuts();
  for (const it of items) {
    if (!list.some(x => x.share === srcShare && x.rel === it.rel)) {
      list.push({
        share: srcShare,
        rel: it.rel,
        name: it.name,
        is_dir: !!it.is_dir
      });
    }
  }
  saveDesktopShortcuts(list);
}

function removeDesktopShortcut(share, rel) {
  const list = getDesktopShortcuts().filter(x => !(x.share === share && x.rel === rel));
  try {
    const pos = loadDesktopIconPositions();
    delete pos['sc:' + share + '::' + rel];
    saveDesktopIconPositions(pos);
  } catch (e) {}
  saveDesktopShortcuts(list);
}

/* ── Desktop Icon Snap-to-Grid & Drag Persistence ───────────────────────── */
const DESK_ICON_POS_KEY = 'isrbox_desk_pos_' + (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
const DESK_CELL_W = 112;
const DESK_CELL_H = 104;
const DESK_PAD_X = 16;
const DESK_PAD_Y = 16;
let __deskGridBound = false;
let __deskJustDragged = false;
let __deskResizeTimer = null;

function loadDesktopIconPositions() {
  try {
    const raw = localStorage.getItem(DESK_ICON_POS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveDesktopIconPositions(posMap) {
  try {
    localStorage.setItem(DESK_ICON_POS_KEY, JSON.stringify(posMap || {}));
  } catch (e) {}
}

function getDesktopGridBounds() {
  const desk = document.getElementById('desktop-area');
  const w = desk ? desk.clientWidth : window.innerWidth;
  const h = desk ? desk.clientHeight : (window.innerHeight - 50);
  return {
    maxCols: Math.max(1, Math.floor((w - DESK_PAD_X * 2) / DESK_CELL_W)),
    maxRows: Math.max(1, Math.floor((h - DESK_PAD_Y * 2) / DESK_CELL_H))
  };
}

function deskCellToPx(col, row) {
  return {
    left: DESK_PAD_X + col * DESK_CELL_W,
    top: DESK_PAD_Y + row * DESK_CELL_H
  };
}

function deskPxToCell(left, top, bounds) {
  const b = bounds || getDesktopGridBounds();
  const col = Math.max(0, Math.min(b.maxCols - 1, Math.round((left - DESK_PAD_X) / DESK_CELL_W)));
  const row = Math.max(0, Math.min(b.maxRows - 1, Math.round((top - DESK_PAD_Y) / DESK_CELL_H)));
  return { col, row };
}

function layoutDesktopIcons() {
  const desk = document.getElementById('desktop-area');
  if (!desk) return;
  const icons = Array.from(desk.querySelectorAll('.desktop-icon:not(.store-hidden):not(.user-desk-hidden)'));
  const bounds = getDesktopGridBounds();
  const saved = loadDesktopIconPositions();
  const occupied = new Set();

  const findFreeCell = () => {
    for (let c = 0; c < Math.max(bounds.maxCols, 32); c++) {
      for (let r = 0; r < bounds.maxRows; r++) {
        const key = `${c},${r}`;
        if (!occupied.has(key)) return { col: c, row: r };
      }
    }
    return { col: 0, row: 0 };
  };

  // First pass: place icons that already have a valid saved cell (clamped inside viewport)
  const unplaced = [];
  icons.forEach((el, idx) => {
    const id = el.dataset.deskId || ('icon_' + idx);
    el.dataset.deskId = id;
    const p = saved[id];
    if (p && Number.isInteger(p.col) && Number.isInteger(p.row) && p.col >= 0 && p.row >= 0) {
      const col = Math.min(p.col, bounds.maxCols - 1);
      const row = Math.min(p.row, bounds.maxRows - 1);
      const key = `${col},${row}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        const px = deskCellToPx(col, row);
        el.style.left = px.left + 'px';
        el.style.top = px.top + 'px';
        el.dataset.gridCol = String(col);
        el.dataset.gridRow = String(row);
        return;
      }
    }
    unplaced.push(el);
  });

  // Second pass: neatly fill remaining icons column-by-column, top-to-bottom
  unplaced.forEach(el => {
    const cell = findFreeCell();
    occupied.add(`${cell.col},${cell.row}`);
    const px = deskCellToPx(cell.col, cell.row);
    el.style.left = px.left + 'px';
    el.style.top = px.top + 'px';
    el.dataset.gridCol = String(cell.col);
    el.dataset.gridRow = String(cell.row);
  });
}

function resetDesktopIconPositions() {
  try { localStorage.removeItem(DESK_ICON_POS_KEY); } catch (e) {}
  layoutDesktopIcons();
  if (typeof showToast === 'function') {
    const msg = (typeof currentLang !== 'undefined' && currentLang === 'en')
      ? 'Desktop icons aligned.'
      : ((typeof currentLang !== 'undefined' && currentLang === 'es') ? 'Iconos del escritorio alineados.' : 'Icônes du Bureau réorganisées et alignées.');
    showToast(msg, 'ok');
  }
}
window.resetDesktopIconPositions = resetDesktopIconPositions;

function initDesktopIconsGrid() {
  const desk = document.getElementById('desktop-area');
  if (!desk) return;
  layoutDesktopIcons();
  if (__deskGridBound) return;
  __deskGridBound = true;

  const ghost = document.getElementById('desk-grid-ghost');

  // Block click opening app right after dragging an icon
  desk.addEventListener('click', (e) => {
    if (__deskJustDragged) {
      e.preventDefault();
      e.stopPropagation();
      __deskJustDragged = false;
    }
  }, true);

  desk.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.d-del-btn')) return;
    const iconEl = e.target.closest('.desktop-icon');
    if (!iconEl || !desk.contains(iconEl)) return;

    const deskRect = desk.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = parseFloat(iconEl.style.left) || (iconEl.getBoundingClientRect().left - deskRect.left);
    const origTop = parseFloat(iconEl.style.top) || (iconEl.getBoundingClientRect().top - deskRect.top);
    const origCol = parseInt(iconEl.dataset.gridCol || '0', 10) || 0;
    const origRow = parseInt(iconEl.dataset.gridRow || '0', 10) || 0;
    let dragging = false;
    let targetCell = { col: origCol, row: origRow };

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!dragging && Math.hypot(dx, dy) < 6) return;
      if (!dragging) {
        dragging = true;
        iconEl.classList.add('is-dragging');
        if (ghost) ghost.classList.add('visible');
      }
      const curLeft = Math.max(0, Math.min(deskRect.width - 104, origLeft + dx));
      const curTop = Math.max(0, Math.min(deskRect.height - 98, origTop + dy));
      iconEl.style.left = curLeft + 'px';
      iconEl.style.top = curTop + 'px';

      const bounds = getDesktopGridBounds();
      targetCell = deskPxToCell(curLeft, curTop, bounds);
      if (ghost) {
        const gPx = deskCellToPx(targetCell.col, targetCell.row);
        ghost.style.left = gPx.left + 'px';
        ghost.style.top = gPx.top + 'px';
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!dragging) return;

      __deskJustDragged = true;
      setTimeout(() => { __deskJustDragged = false; }, 120);
      iconEl.classList.remove('is-dragging');
      if (ghost) ghost.classList.remove('visible');

      const icons = Array.from(desk.querySelectorAll('.desktop-icon'));
      const posMap = loadDesktopIconPositions();
      // Persist current positions of all icons first so unmoved icons keep their exact cells
      icons.forEach(ic => {
        const id = ic.dataset.deskId;
        if (id && !posMap[id]) {
          posMap[id] = {
            col: parseInt(ic.dataset.gridCol || '0', 10) || 0,
            row: parseInt(ic.dataset.gridRow || '0', 10) || 0
          };
        }
      });

      const draggedId = iconEl.dataset.deskId;
      // If another icon occupies targetCell, swap it into the dragged icon's original cell
      const occupant = icons.find(ic =>
        ic !== iconEl &&
        parseInt(ic.dataset.gridCol || '-1', 10) === targetCell.col &&
        parseInt(ic.dataset.gridRow || '-1', 10) === targetCell.row
      );
      if (occupant && occupant.dataset.deskId) {
        posMap[occupant.dataset.deskId] = { col: origCol, row: origRow };
        const oPx = deskCellToPx(origCol, origRow);
        occupant.style.left = oPx.left + 'px';
        occupant.style.top = oPx.top + 'px';
        occupant.dataset.gridCol = String(origCol);
        occupant.dataset.gridRow = String(origRow);
      }

      posMap[draggedId] = { col: targetCell.col, row: targetCell.row };
      const tPx = deskCellToPx(targetCell.col, targetCell.row);
      iconEl.style.left = tPx.left + 'px';
      iconEl.style.top = tPx.top + 'px';
      iconEl.dataset.gridCol = String(targetCell.col);
      iconEl.dataset.gridRow = String(targetCell.row);
      saveDesktopIconPositions(posMap);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });

  window.addEventListener('resize', () => {
    clearTimeout(__deskResizeTimer);
    __deskResizeTimer = setTimeout(() => layoutDesktopIcons(), 80);
  });
}
window.initDesktopIconsGrid = initDesktopIconsGrid;
window.layoutDesktopIcons = layoutDesktopIcons;

function renderDesktopShortcuts() {
  const container = document.getElementById('desktop-shortcuts-container');
  if (!container) return;
  container.innerHTML = '';
  const list = getDesktopShortcuts();

  list.forEach(sc => {
    const el = document.createElement('div');
    el.className = 'desktop-icon';
    el.dataset.deskId = 'sc:' + sc.share + '::' + sc.rel;
    el.title = `${sc.share} / ${sc.rel}`;
    const ico = getFileThumbHtml(sc.share, sc.rel, sc.name, sc.is_dir, 'desktop');

    el.innerHTML = `
      <button type="button" class="d-del-btn" title="${escHtml(t('del_shortcut'))}">×</button>
      <span class="d-ico">${ico}<span class="d-shortcut-badge">↗</span></span>
      <span class="d-lbl">${escHtml(sc.name)}</span>
    `;

    el.querySelector('.d-del-btn').onclick = (e) => {
      e.stopPropagation();
      removeDesktopShortcut(sc.share, sc.rel);
    };

    el.onclick = () => {
      if (sc.is_dir) {
        openExplorerWindow(sc.share, sc.rel, sc.name);
      } else if (window.isArchiveFile && window.isArchiveFile(sc.name) && typeof openArchiveWindow === 'function') {
        openArchiveWindow(sc.share, sc.rel, sc.name);
      } else if (window.isOfficeFile && window.isOfficeFile(sc.name) && typeof openOfficeWindow === 'function') {
        openOfficeWindow(sc.share, sc.rel, sc.name);
      } else if (window.isEpubFile && window.isEpubFile(sc.name)) {
        openEpubEditor(sc.share, sc.rel, sc.name);
      } else if (isTxtFile(sc.name)) {
        openNotepadWithFile(sc.share, sc.rel, sc.name);
      } else if (isPreviewable(sc.name)) {
        openViewerWindow(sc.share, sc.rel, sc.name);
      } else {
        window.location.href = `/?share=${encodeURIComponent(sc.share)}&download_file=${encodeURIComponent(sc.rel)}`;
      }
    };

    container.appendChild(el);
  });

  if (typeof layoutDesktopIcons === 'function') layoutDesktopIcons();
}

function triggerCreateDesktopShortcutSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  addDesktopShortcutsFromItems(meta.explorerState.data.current_share || 'home', selList);
  hideContextMenus();
}

(function bindDesktopDropZone() {
  const desk = document.getElementById('desktop-area');
  desk.addEventListener('dragover', (e) => {
    if (!internalDragItems) return;
    if (e.target.closest('.os-window')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'link';
    desk.classList.add('desktop-drop-active');
  });
  desk.addEventListener('dragleave', (e) => {
    if (e.target === desk) desk.classList.remove('desktop-drop-active');
  });
  desk.addEventListener('drop', (e) => {
    desk.classList.remove('desktop-drop-active');
    if (!internalDragItems) return;
    if (e.target.closest('.os-window')) return;
    e.preventDefault();
    e.stopPropagation();
    addDesktopShortcutsFromItems(internalDragItems.srcShare, internalDragItems.items);
    internalDragItems = null;
  });
  desk.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.os-window') || e.target.closest('.desktop-icon')) return;
    e.preventDefault();
    showDesktopContextMenu(e.clientX, e.clientY);
  });
})();

/* Safe recursive-descent math expression evaluator (no eval) */
function _calcSafeEval(rawExpr) {
  const tokens = [];
  const s = String(rawExpr || '').replace(/,/g, '.').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
      if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
        num += s[i++];
        if (i < s.length && (s[i] === '+' || s[i] === '-')) num += s[i++];
        while (i < s.length && /[0-9]/.test(s[i])) num += s[i++];
      }
      const v = parseFloat(num);
      if (Number.isNaN(v)) return NaN;
      tokens.push({ t: 'num', v });
      continue;
    }
    if (s.slice(i, i + 3).toLowerCase() === 'mod') {
      tokens.push({ t: 'op', v: 'mod' });
      i += 3;
      continue;
    }
    if ('+-*/^()'.includes(ch)) {
      tokens.push({ t: ch === '(' || ch === ')' ? ch : 'op', v: ch });
      i++;
      continue;
    }
    return NaN;
  }
  if (!tokens.length) return 0;

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = consume().v;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseMulDiv() {
    let left = parsePower();
    while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === 'mod')) {
      const op = consume().v;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') left = right === 0 ? NaN : left / right;
      else left = right === 0 ? NaN : left % right;
    }
    return left;
  }
  function parsePower() {
    let base = parseUnary();
    if (peek() && peek().t === 'op' && peek().v === '^') {
      consume();
      const exp = parsePower(); // right-associative
      base = Math.pow(base, exp);
    }
    return base;
  }
  function parseUnary() {
    if (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = consume().v;
      const v = parseUnary();
      return op === '-' ? -v : v;
    }
    return parsePrimary();
  }
  function parsePrimary() {
    const tk = peek();
    if (!tk) return NaN;
    if (tk.t === 'num') { consume(); return tk.v; }
    if (tk.t === '(') {
      consume();
      const v = parseAddSub();
      if (peek() && peek().t === ')') consume();
      return v;
    }
    return NaN;
  }

  const out = parseAddSub();
  return pos === tokens.length ? out : NaN;
}

function openCalculatorWindow() {
  const meta = createOSWindow({
    title: t('desk_calc'),
    icon: '🧮',
    width: 392,
    height: 555,
    type: 'calculator',
    singletonKey: 'app_calculator',
    resizable: true
  });
  if (meta.bodyEl.hasChildNodes()) return meta;

  const cT = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  const histKey = 'isrbox_calc_hist_' + (typeof CUR_USER !== 'undefined' ? CUR_USER : 'u');
  const memKey = 'isrbox_calc_mem_' + (typeof CUR_USER !== 'undefined' ? CUR_USER : 'u');

  meta.bodyEl.innerHTML = `
    <div class="calc-wrap">
      <div class="calc-topbar">
        <div class="calc-mode-tabs" role="tablist">
          <button type="button" class="calc-mode-btn active" data-cmode="std">🧮 ${escHtml(cT('Standard', 'Standard', 'Estándar'))}</button>
          <button type="button" class="calc-mode-btn" data-cmode="sci">🔬 ${escHtml(cT('Scientific', 'Scientif.', 'Cient.'))}</button>
          <button type="button" class="calc-mode-btn" data-cmode="conv">📐 ${escHtml(cT('Convert', 'Unités', 'Unid.'))}</button>
          <button type="button" class="calc-mode-btn" data-cmode="fin">💰 ${escHtml(cT('Finance', 'TVA / €', 'Finanz.'))}</button>
        </div>
        <button type="button" class="calc-hist-toggle" title="${escHtml(cT('Calculation history', 'Historique des calculs', 'Historial'))}">🕘</button>
      </div>

      <!-- PANE 1: Standard & Scientific Calculator -->
      <div class="calc-pane active" data-cpane="calc">
        <div class="calc-display">
          <div class="calc-disp-top">
            <div class="calc-disp-badges">
              <span class="calc-pill calc-mem-pill" style="display:none">M</span>
              <span class="calc-pill calc-ang-pill" style="display:none">DEG</span>
            </div>
            <div class="calc-expr"></div>
            <button type="button" class="calc-copy-btn" title="${escHtml(cT('Copy result (Ctrl+C)', 'Copier le résultat (Ctrl+C)', 'Copiar resultado'))}">📋</button>
          </div>
          <div class="calc-val" title="${escHtml(cT('Click to copy', 'Cliquer pour copier', 'Clic para copiar'))}">0</div>
        </div>

        <div class="calc-membar">
          <button type="button" class="calc-mbtn" data-m="mc" disabled title="${escHtml(cT('Memory Clear', 'Effacer mémoire', 'Borrar memoria'))}">MC</button>
          <button type="button" class="calc-mbtn" data-m="mr" disabled title="${escHtml(cT('Memory Recall', 'Rappeler mémoire', 'Recuperar'))}">MR</button>
          <button type="button" class="calc-mbtn" data-m="m+" title="${escHtml(cT('Memory Add', 'Ajouter à la mémoire', 'Sumar'))}">M+</button>
          <button type="button" class="calc-mbtn" data-m="m-" title="${escHtml(cT('Memory Subtract', 'Soustraire de la mémoire', 'Restar'))}">M−</button>
          <button type="button" class="calc-mbtn" data-m="ms" title="${escHtml(cT('Memory Store', 'Mémoriser', 'Guardar'))}">MS</button>
        </div>

        <!-- Scientific Extension Rows (shown in Scientific mode) -->
        <div class="calc-sci-strip">
          <button type="button" class="calc-btn sci calc-2nd-btn" data-k="2nd">2nd</button>
          <button type="button" class="calc-btn sci calc-ang-btn" data-k="deg">DEG</button>
          <button type="button" class="calc-btn sci" data-k="pi">π</button>
          <button type="button" class="calc-btn sci" data-k="e">e</button>
          <button type="button" class="calc-btn sci" data-k="abs">|x|</button>

          <button type="button" class="calc-btn sci calc-trig" data-k="sin" data-alt="asin">sin</button>
          <button type="button" class="calc-btn sci calc-trig" data-k="cos" data-alt="acos">cos</button>
          <button type="button" class="calc-btn sci calc-trig" data-k="tan" data-alt="atan">tan</button>
          <button type="button" class="calc-btn sci calc-trig" data-k="ln" data-alt="exp">ln</button>
          <button type="button" class="calc-btn sci calc-trig" data-k="log" data-alt="pow10">log</button>

          <button type="button" class="calc-btn sci" data-k="(">(</button>
          <button type="button" class="calc-btn sci" data-k=")">)</button>
          <button type="button" class="calc-btn sci" data-k="^">xʸ</button>
          <button type="button" class="calc-btn sci" data-k="fact">n!</button>
          <button type="button" class="calc-btn sci" data-k="mod">mod</button>
        </div>

        <div class="calc-keys">
          <button type="button" class="calc-btn fn" data-k="pct">%</button>
          <button type="button" class="calc-btn clr" data-k="ce">CE</button>
          <button type="button" class="calc-btn clr" data-k="c">C</button>
          <button type="button" class="calc-btn fn" data-k="bs">⌫</button>

          <button type="button" class="calc-btn fn" data-k="inv">1/x</button>
          <button type="button" class="calc-btn fn calc-trig" data-k="sqr" data-alt="cube">x²</button>
          <button type="button" class="calc-btn fn calc-trig" data-k="sqrt" data-alt="cbrt">√x</button>
          <button type="button" class="calc-btn op" data-k="/">÷</button>

          <button type="button" class="calc-btn num" data-k="7">7</button>
          <button type="button" class="calc-btn num" data-k="8">8</button>
          <button type="button" class="calc-btn num" data-k="9">9</button>
          <button type="button" class="calc-btn op" data-k="*">×</button>

          <button type="button" class="calc-btn num" data-k="4">4</button>
          <button type="button" class="calc-btn num" data-k="5">5</button>
          <button type="button" class="calc-btn num" data-k="6">6</button>
          <button type="button" class="calc-btn op" data-k="-">−</button>

          <button type="button" class="calc-btn num" data-k="1">1</button>
          <button type="button" class="calc-btn num" data-k="2">2</button>
          <button type="button" class="calc-btn num" data-k="3">3</button>
          <button type="button" class="calc-btn op" data-k="+">+</button>

          <button type="button" class="calc-btn fn" data-k="neg">±</button>
          <button type="button" class="calc-btn num" data-k="0">0</button>
          <button type="button" class="calc-btn num" data-k=".">,</button>
          <button type="button" class="calc-btn eq" data-k="=">=</button>
        </div>
      </div>

      <!-- PANE 2: Unit Converter (8 everyday categories) -->
      <div class="calc-pane" data-cpane="conv">
        <div class="calc-scroll-pane">
          <div class="calc-card">
            <div class="calc-card-head"><span>📐 ${escHtml(cT('Category', 'Catégorie', 'Categoría'))}</span></div>
            <div class="calc-cat-pills calc-conv-cats"></div>
          </div>
          <div class="calc-card">
            <div class="calc-card-head">
              <span>${escHtml(cT('From', 'Depuis', 'Desde'))}</span>
              <button type="button" class="cmd-btn calc-conv-swap" style="padding:2px 8px;font-size:.72rem">⇄ ${escHtml(cT('Swap', 'Inverser', 'Invertir'))}</button>
            </div>
            <div class="calc-conv-row">
              <input type="number" step="any" class="calc-conv-inp" value="1">
              <select class="calc-conv-from" style="width:110px;padding:7px;border-radius:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-weight:600"></select>
            </div>
            <div class="calc-card-head" style="margin-top:4px"><span>${escHtml(cT('To', 'Vers', 'Hacia'))}</span></div>
            <div class="calc-conv-row">
              <div class="calc-conv-out" title="${escHtml(cT('Click to copy', 'Cliquer pour copier', 'Clic para copiar'))}">
                <span style="font-size:.74rem;opacity:.75">📋</span>
                <span class="calc-conv-res">1</span>
              </div>
              <select class="calc-conv-to" style="width:110px;padding:7px;border-radius:8px;background:var(--win-bg);color:var(--win-text);border:1px solid var(--win-border);font-weight:600"></select>
            </div>
          </div>
          <div class="calc-card">
            <div class="calc-card-head"><span>⚡ ${escHtml(cT('All equivalents', 'Toutes les équivalences', 'Todas las equivalencias'))}</span></div>
            <div class="calc-res-grid calc-conv-all"></div>
          </div>
        </div>
      </div>

      <!-- PANE 3: Finance, VAT (TVA), Discounts & Loan -->
      <div class="calc-pane" data-cpane="fin">
        <div class="calc-scroll-pane">
          <!-- VAT / TVA Calculator -->
          <div class="calc-card">
            <div class="calc-card-head">
              <span>🧾 ${escHtml(cT('VAT / Tax (Excl. ↔ Incl.)', 'TVA (HT ↔ TTC)', 'IVA (Sin ↔ Con IVA)'))}</span>
              <div style="display:flex;gap:3px">
                <button type="button" class="calc-cat-pill calc-vat-pre" data-r="18">18%</button>
                <button type="button" class="calc-cat-pill calc-vat-pre" data-r="20">20%</button>
                <button type="button" class="calc-cat-pill calc-vat-pre" data-r="10">10%</button>
                <button type="button" class="calc-cat-pill calc-vat-pre" data-r="5.5">5.5%</button>
              </div>
            </div>
            <div class="calc-fld-grid">
              <label class="calc-fld">${escHtml(cT('Amount', 'Montant', 'Importe'))}<input type="number" step="any" class="calc-vat-amt" value="100"></label>
              <label class="calc-fld">${escHtml(cT('VAT rate (%)', 'Taux TVA (%)', 'Tasa (%)'))}<input type="number" step="any" class="calc-vat-rate" value="18"></label>
            </div>
            <div class="calc-res-grid">
              <div class="calc-res-box accent"><span>${escHtml(cT('HT → TTC (+VAT)', 'HT → TTC (+TVA)', 'Con IVA'))}</span><strong class="calc-vat-ttc">118,00</strong></div>
              <div class="calc-res-box"><span>${escHtml(cT('VAT amount', 'Montant TVA', 'Importe IVA'))}</span><strong class="calc-vat-tax">18,00</strong></div>
              <div class="calc-res-box"><span>${escHtml(cT('TTC → HT (Excl.)', 'TTC → HT (Hors TVA)', 'Sin IVA'))}</span><strong class="calc-vat-ht">84,75</strong></div>
              <div class="calc-res-box"><span>${escHtml(cT('VAT included', 'TVA incluse', 'IVA incluido'))}</span><strong class="calc-vat-inc">15,25</strong></div>
            </div>
          </div>

          <!-- Discount & % Change -->
          <div class="calc-card">
            <div class="calc-card-head"><span>🏷️ ${escHtml(cT('Discount & % Change', 'Remise & Variation %', 'Descuento y Variación %'))}</span></div>
            <div class="calc-fld-grid">
              <label class="calc-fld">${escHtml(cT('Original price', 'Prix initial', 'Precio inicial'))}<input type="number" step="any" class="calc-disc-price" value="250"></label>
              <label class="calc-fld">${escHtml(cT('Discount (%)', 'Remise (%)', 'Descuento (%)'))}<input type="number" step="any" class="calc-disc-pct" value="20"></label>
            </div>
            <div class="calc-res-grid">
              <div class="calc-res-box accent"><span>${escHtml(cT('Final price', 'Prix final', 'Precio final'))}</span><strong class="calc-disc-final">200,00</strong></div>
              <div class="calc-res-box"><span>${escHtml(cT('You save', 'Économie', 'Ahorro'))}</span><strong class="calc-disc-save">50,00</strong></div>
            </div>
          </div>

          <!-- Loan / Monthly Payment -->
          <div class="calc-card">
            <div class="calc-card-head"><span>🏦 ${escHtml(cT('Loan Monthly Payment', 'Mensualité de crédit', 'Cuota de préstamo'))}</span></div>
            <div style="display:grid;grid-template-columns:1.2fr .9fr .9fr;gap:6px">
              <label class="calc-fld">${escHtml(cT('Principal', 'Montant', 'Capital'))}<input type="number" step="any" class="calc-loan-amt" value="10000"></label>
              <label class="calc-fld">${escHtml(cT('Rate %/yr', 'Taux %/an', 'Interés %'))}<input type="number" step="any" class="calc-loan-rate" value="4.5"></label>
              <label class="calc-fld">${escHtml(cT('Months', 'Mois', 'Meses'))}<input type="number" min="1" max="600" class="calc-loan-mo" value="36"></label>
            </div>
            <div class="calc-res-grid">
              <div class="calc-res-box accent"><span>${escHtml(cT('Monthly payment', 'Mensualité', 'Cuota mensual'))}</span><strong class="calc-loan-pmt">297,47</strong></div>
              <div class="calc-res-box"><span>${escHtml(cT('Total interest', 'Intérêts totaux', 'Intereses'))}</span><strong class="calc-loan-int">708,88</strong></div>
            </div>
          </div>
        </div>
      </div>

      <!-- Slide-over History Drawer -->
      <div class="calc-hist-drawer">
        <div class="calc-hist-head">
          <span>🕘 ${escHtml(cT('History', 'Historique', 'Historial'))}</span>
          <div style="display:flex;gap:5px">
            <button type="button" class="cmd-btn danger-txt calc-hist-clear" style="padding:2px 7px;font-size:.71rem">🗑️ ${escHtml(cT('Clear', 'Vider', 'Limpiar'))}</button>
            <button type="button" class="cmd-btn calc-hist-close" style="padding:2px 7px;font-size:.71rem">✖</button>
          </div>
        </div>
        <div class="calc-hist-list"></div>
      </div>
    </div>
  `;

  const wrap = meta.bodyEl.querySelector('.calc-wrap');
  const exprEl = wrap.querySelector('.calc-expr');
  const valEl = wrap.querySelector('.calc-val');
  const memPill = wrap.querySelector('.calc-mem-pill');
  const angPill = wrap.querySelector('.calc-ang-pill');
  const copyBtn = wrap.querySelector('.calc-copy-btn');
  const histDrawer = wrap.querySelector('.calc-hist-drawer');
  const histList = wrap.querySelector('.calc-hist-list');
  const histToggle = wrap.querySelector('.calc-hist-toggle');

  let mode = 'std'; // 'std' | 'sci' | 'conv' | 'fin'
  let angleDeg = true;
  let secondFn = false;
  let exprTokens = []; // array of strings for multi-term / parentheses expressions
  let current = '0';
  let resetNext = false;
  let lastEvalExpr = '';
  let memoryVal = (() => {
    const raw = localStorage.getItem(memKey);
    const n = raw !== null ? parseFloat(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  })();
  let historyArr = (() => {
    try { return JSON.parse(localStorage.getItem(histKey) || '[]') || []; } catch (_) { return []; }
  })();

  const fmtDisplay = (rawStr) => {
    if (rawStr === 'Error' || rawStr === 'NaN' || rawStr === 'Infinity' || rawStr === '-Infinity') return 'Error';
    const str = String(rawStr);
    if (str.includes('e') || str.includes('E')) return str.replace('.', ',');
    const neg = str.startsWith('-');
    const body = neg ? str.slice(1) : str;
    const [intPart, decPart] = body.split(',');
    const grouped = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
    return (neg ? '−' : '') + grouped + (decPart !== undefined ? ',' + decPart : '');
  };
  const fmtNum = (n) => {
    if (!Number.isFinite(n)) return 'Error';
    if (Math.abs(n) !== 0 && (Math.abs(n) >= 1e13 || Math.abs(n) < 1e-9)) {
      return n.toExponential(6).replace(/\.?0+e/, 'e').replace('.', ',');
    }
    const rounded = Math.round(n * 1e11) / 1e11;
    return String(rounded).replace('.', ',');
  };
  const parseNum = (s) => {
    const v = parseFloat(String(s).replace(/\u202F|\s/g, '').replace('−', '-').replace(',', '.'));
    return Number.isFinite(v) ? v : 0;
  };
  const opSym = (op) => ({ '+': '+', '-': '−', '*': '×', '/': '÷', '^': '^', 'mod': 'mod' }[op] || op);

  function saveHistory() {
    try { localStorage.setItem(histKey, JSON.stringify(historyArr.slice(0, 30))); } catch (_) {}
  }
  function pushCalcHistory(exprTxt, resStr) {
    if (!exprTxt || resStr === 'Error') return;
    historyArr.unshift({ expr: exprTxt, res: resStr });
    if (historyArr.length > 30) historyArr.length = 30;
    saveHistory();
    renderHistory();
  }
  function renderHistory() {
    if (!historyArr.length) {
      histList.innerHTML = `<div style="text-align:center;color:var(--win-muted);font-size:.77rem;padding:24px 8px">${escHtml(cT('No calculations yet.', 'Aucun calcul enregistré.', 'Sin historial aún.'))}</div>`;
      return;
    }
    histList.innerHTML = historyArr.map((it, idx) => `
      <button type="button" class="calc-hist-item" data-hi="${idx}">
        <small>${escHtml(it.expr)}</small>
        <strong>${escHtml(fmtDisplay(it.res))}</strong>
      </button>`).join('');
    histList.querySelectorAll('.calc-hist-item').forEach(btn => {
      btn.onclick = () => {
        const it = historyArr[parseInt(btn.dataset.hi, 10)];
        if (!it) return;
        current = it.res;
        resetNext = true;
        histDrawer.classList.remove('open');
        histToggle.classList.remove('active');
        refreshDisplay();
      };
    });
  }
  renderHistory();

  function syncMemoryUI() {
    const has = memoryVal !== null;
    memPill.style.display = has ? '' : 'none';
    if (has) memPill.textContent = `M ${fmtDisplay(fmtNum(memoryVal))}`;
    wrap.querySelector('[data-m="mc"]').disabled = !has;
    wrap.querySelector('[data-m="mr"]').disabled = !has;
    wrap.querySelector('[data-m="mr"]').classList.toggle('has-mem', has);
  }
  syncMemoryUI();

  function refreshDisplay(customExpr = null) {
    const pretty = fmtDisplay(current);
    valEl.textContent = pretty;
    valEl.classList.remove('sz-md', 'sz-sm');
    if (pretty.length > 16) valEl.classList.add('sz-sm');
    else if (pretty.length > 11) valEl.classList.add('sz-md');
    if (customExpr !== null) {
      exprEl.textContent = customExpr;
    } else if (exprTokens.length) {
      exprEl.textContent = exprTokens.map(tk => opSym(tk)).join(' ');
    } else {
      exprEl.textContent = lastEvalExpr;
    }
  }

  function copyCurrentVal() {
    const clean = current.replace(',', '.');
    if (navigator.clipboard) {
      navigator.clipboard.writeText(clean).then(() => {
        copyBtn.textContent = '✓';
        setTimeout(() => { copyBtn.textContent = '📋'; }, 1000);
        showToast(cT('Result copied!', 'Résultat copié !', '¡Resultado copiado!'), 'ok');
      }).catch(() => {});
    }
  }
  copyBtn.onclick = copyCurrentVal;
  valEl.onclick = copyCurrentVal;

  function factorial(n) {
    if (n < 0 || !Number.isInteger(n) || n > 170) return NaN;
    let r = 1;
    for (let i = 2; i <= n; i++) r *= i;
    return r;
  }

  function applyUnary(fnKey) {
    const v = parseNum(current);
    const toRad = (x) => angleDeg ? (x * Math.PI / 180) : x;
    const fromRad = (x) => angleDeg ? (x * 180 / Math.PI) : x;
    let res = NaN;
    let label = '';
    switch (fnKey) {
      case 'inv': res = v === 0 ? NaN : 1 / v; label = `1/(${fmtNum(v)})`; break;
      case 'sqr': res = v * v; label = `(${fmtNum(v)})²`; break;
      case 'cube': res = v * v * v; label = `(${fmtNum(v)})³`; break;
      case 'sqrt': res = v < 0 ? NaN : Math.sqrt(v); label = `√(${fmtNum(v)})`; break;
      case 'cbrt': res = Math.cbrt(v); label = `∛(${fmtNum(v)})`; break;
      case 'abs': res = Math.abs(v); label = `|${fmtNum(v)}|`; break;
      case 'fact': res = factorial(v); label = `${fmtNum(v)}!`; break;
      case 'sin': res = Math.sin(toRad(v)); label = `sin(${fmtNum(v)})`; break;
      case 'cos': res = Math.cos(toRad(v)); label = `cos(${fmtNum(v)})`; break;
      case 'tan': res = Math.tan(toRad(v)); label = `tan(${fmtNum(v)})`; break;
      case 'asin': res = fromRad(Math.asin(v)); label = `asin(${fmtNum(v)})`; break;
      case 'acos': res = fromRad(Math.acos(v)); label = `acos(${fmtNum(v)})`; break;
      case 'atan': res = fromRad(Math.atan(v)); label = `atan(${fmtNum(v)})`; break;
      case 'ln': res = v <= 0 ? NaN : Math.log(v); label = `ln(${fmtNum(v)})`; break;
      case 'log': res = v <= 0 ? NaN : Math.log10(v); label = `log(${fmtNum(v)})`; break;
      case 'exp': res = Math.exp(v); label = `e^(${fmtNum(v)})`; break;
      case 'pow10': res = Math.pow(10, v); label = `10^(${fmtNum(v)})`; break;
      default: return;
    }
    current = fmtNum(res);
    lastEvalExpr = `${label} =`;
    resetNext = true;
    refreshDisplay(lastEvalExpr);
  }

  const handleKey = (k) => {
    if (mode === 'conv' || mode === 'fin') return;
    if (k === 'copy') { copyCurrentVal(); return; }
    if (k === '2nd') {
      secondFn = !secondFn;
      wrap.querySelector('.calc-2nd-btn').classList.toggle('active', secondFn);
      const lbls = {
        sin: ['sin', 'sin⁻¹'], cos: ['cos', 'cos⁻¹'], tan: ['tan', 'tan⁻¹'],
        ln: ['ln', 'eˣ'], log: ['log', '10ˣ'], sqr: ['x²', 'x³'], sqrt: ['√x', '∛x']
      };
      wrap.querySelectorAll('.calc-trig').forEach(btn => {
        const base = btn.dataset.k;
        if (lbls[base]) btn.textContent = secondFn ? lbls[base][1] : lbls[base][0];
      });
      return;
    }
    if (k === 'deg') {
      angleDeg = !angleDeg;
      const txt = angleDeg ? 'DEG' : 'RAD';
      wrap.querySelector('.calc-ang-btn').textContent = txt;
      angPill.textContent = txt;
      return;
    }
    if (k === 'pi') { current = fmtNum(Math.PI); resetNext = true; lastEvalExpr = ''; refreshDisplay(); return; }
    if (k === 'e') { current = fmtNum(Math.E); resetNext = true; lastEvalExpr = ''; refreshDisplay(); return; }

    if (/^[0-9]$/.test(k)) {
      if (resetNext || current === '0' || current === 'Error') {
        current = k; resetNext = false; lastEvalExpr = '';
      } else if (current.replace('-', '').length < 16) {
        current += k;
      }
    } else if (k === '.' || k === ',') {
      if (resetNext || current === 'Error') {
        current = '0,'; resetNext = false; lastEvalExpr = '';
      } else if (!current.includes(',')) {
        current += ',';
      }
    } else if (k === 'c') {
      current = '0'; exprTokens = []; lastEvalExpr = ''; resetNext = false;
    } else if (k === 'ce') {
      current = '0'; resetNext = false;
    } else if (k === 'bs') {
      if (resetNext || current === 'Error') {
        current = '0';
      } else {
        current = current.slice(0, -1);
        if (!current || current === '-') current = '0';
      }
    } else if (k === 'neg') {
      if (current !== '0' && current !== 'Error') {
        current = current.startsWith('-') ? current.slice(1) : '-' + current;
      }
    } else if (k === 'pct') {
      const v = parseNum(current);
      // Classic percentage: if adding/subtracting after a number, compute % of previous base
      let base = null;
      if (exprTokens.length >= 2 && ['+', '-'].includes(exprTokens[exprTokens.length - 1])) {
        base = _calcSafeEval(exprTokens.slice(0, -1).join(' '));
      }
      current = fmtNum(base !== null && Number.isFinite(base) ? (base * v / 100) : (v / 100));
      resetNext = true;
    } else if (k === '(') {
      if (exprTokens.length && !['+', '-', '*', '/', '^', 'mod', '('].includes(exprTokens[exprTokens.length - 1])) {
        exprTokens.push('*');
      }
      exprTokens.push('(');
      resetNext = true;
    } else if (k === ')') {
      const openCnt = exprTokens.filter(x => x === '(').length;
      const closeCnt = exprTokens.filter(x => x === ')').length;
      if (openCnt > closeCnt) {
        if (!resetNext || exprTokens[exprTokens.length - 1] !== ')') exprTokens.push(current);
        exprTokens.push(')');
        resetNext = true;
      }
    } else if (['+', '-', '*', '/', '^', 'mod'].includes(k)) {
      const lastTok = exprTokens[exprTokens.length - 1];
      if (resetNext && ['+', '-', '*', '/', '^', 'mod'].includes(lastTok)) {
        exprTokens[exprTokens.length - 1] = k;
      } else {
        if (lastTok !== ')') exprTokens.push(current);
        // Live partial evaluation when no unclosed parentheses in standard mode
        const openCnt = exprTokens.filter(x => x === '(').length;
        const closeCnt = exprTokens.filter(x => x === ')').length;
        if (openCnt === closeCnt) {
          const partial = _calcSafeEval(exprTokens.join(' '));
          if (Number.isFinite(partial)) current = fmtNum(partial);
        }
        exprTokens.push(k);
      }
      lastEvalExpr = '';
      resetNext = true;
    } else if (k === '=') {
      if (exprTokens.length) {
        const finalTokens = exprTokens.slice();
        const lastTok = finalTokens[finalTokens.length - 1];
        if (lastTok !== ')') finalTokens.push(current);
        let openCnt = finalTokens.filter(x => x === '(').length;
        let closeCnt = finalTokens.filter(x => x === ')').length;
        while (openCnt > closeCnt) { finalTokens.push(')'); closeCnt++; }
        const fullExpr = finalTokens.join(' ');
        const prettyExpr = finalTokens.map(tk => opSym(tk)).join(' ') + ' =';
        const res = _calcSafeEval(fullExpr);
        current = fmtNum(res);
        exprTokens = [];
        lastEvalExpr = prettyExpr;
        resetNext = true;
        pushCalcHistory(prettyExpr, current);
        refreshDisplay(prettyExpr);
        return;
      }
    } else if (['inv', 'sqr', 'cube', 'sqrt', 'cbrt', 'abs', 'fact', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'ln', 'log', 'exp', 'pow10'].includes(k)) {
      applyUnary(k);
      return;
    }
    refreshDisplay();
  };

  // Wire buttons
  wrap.querySelectorAll('.calc-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = (secondFn && btn.dataset.alt) ? btn.dataset.alt : btn.dataset.k;
      handleKey(k);
    });
  });

  // Memory buttons
  wrap.querySelectorAll('.calc-mbtn').forEach(btn => {
    btn.onclick = () => {
      const m = btn.dataset.m;
      const v = parseNum(current);
      if (m === 'mc') { memoryVal = null; localStorage.removeItem(memKey); }
      else if (m === 'mr' && memoryVal !== null) { current = fmtNum(memoryVal); resetNext = true; refreshDisplay(); }
      else if (m === 'ms') { memoryVal = v; localStorage.setItem(memKey, String(memoryVal)); resetNext = true; }
      else if (m === 'm+') { memoryVal = (memoryVal || 0) + v; localStorage.setItem(memKey, String(memoryVal)); resetNext = true; }
      else if (m === 'm-') { memoryVal = (memoryVal || 0) - v; localStorage.setItem(memKey, String(memoryVal)); resetNext = true; }
      syncMemoryUI();
    };
  });

  // History drawer toggles
  histToggle.onclick = () => {
    const open = histDrawer.classList.toggle('open');
    histToggle.classList.toggle('active', open);
    if (open) renderHistory();
  };
  wrap.querySelector('.calc-hist-close').onclick = () => {
    histDrawer.classList.remove('open');
    histToggle.classList.remove('active');
  };
  wrap.querySelector('.calc-hist-clear').onclick = () => {
    historyArr = [];
    saveHistory();
    renderHistory();
  };

  // Mode Switcher
  function setCalcMode(m) {
    mode = m;
    wrap.querySelectorAll('.calc-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.cmode === m));
    const isCalc = (m === 'std' || m === 'sci');
    wrap.classList.toggle('is-sci', m === 'sci');
    angPill.style.display = m === 'sci' ? '' : 'none';
    histToggle.style.display = isCalc ? '' : 'none';
    if (!isCalc) { histDrawer.classList.remove('open'); histToggle.classList.remove('active'); }
    wrap.querySelectorAll('.calc-pane').forEach(p => {
      const target = isCalc ? 'calc' : m;
      p.classList.toggle('active', p.dataset.cpane === target);
    });
  }
  wrap.querySelectorAll('.calc-mode-btn').forEach(btn => {
    btn.onclick = () => setCalcMode(btn.dataset.cmode);
  });

  // ── PANE 2: 8-Category Unit Converter ──
  const CONV_CATS = {
    data: {
      lbl: cT('Data', 'Stockage', 'Datos'),
      units: [
        { k: 'B', l: 'Bytes (B)', f: 1 },
        { k: 'KB', l: 'KB (10³)', f: 1e3 },
        { k: 'MB', l: 'MB (10⁶)', f: 1e6 },
        { k: 'GB', l: 'GB (10⁹)', f: 1e9 },
        { k: 'TB', l: 'TB (10¹²)', f: 1e12 },
        { k: 'KiB', l: 'KiB (2¹⁰)', f: 1024 },
        { k: 'MiB', l: 'MiB (2²⁰)', f: 1048576 },
        { k: 'GiB', l: 'GiB (2³⁰)', f: 1073741824 },
      ],
      defFrom: 'GB', defTo: 'MB'
    },
    length: {
      lbl: cT('Length', 'Longueur', 'Longitud'),
      units: [
        { k: 'mm', l: 'mm', f: 0.001 }, { k: 'cm', l: 'cm', f: 0.01 }, { k: 'm', l: 'm', f: 1 }, { k: 'km', l: 'km', f: 1000 },
        { k: 'in', l: 'pouce (in)', f: 0.0254 }, { k: 'ft', l: 'pied (ft)', f: 0.3048 }, { k: 'yd', l: 'yard', f: 0.9144 }, { k: 'mi', l: 'mile', f: 1609.344 }
      ],
      defFrom: 'm', defTo: 'cm'
    },
    mass: {
      lbl: cT('Weight', 'Poids', 'Peso'),
      units: [
        { k: 'mg', l: 'mg', f: 1e-6 }, { k: 'g', l: 'g', f: 0.001 }, { k: 'kg', l: 'kg', f: 1 },
        { k: 't', l: 'tonne', f: 1000 }, { k: 'oz', l: 'oz', f: 0.028349523 }, { k: 'lb', l: 'lb', f: 0.45359237 }
      ],
      defFrom: 'kg', defTo: 'lb'
    },
    temp: {
      lbl: cT('Temp.', 'Temp.', 'Temp.'),
      units: [{ k: 'C', l: '°C' }, { k: 'F', l: '°F' }, { k: 'K', l: 'Kelvin (K)' }],
      defFrom: 'C', defTo: 'F',
      custom: (v, from, to) => {
        let c = from === 'C' ? v : (from === 'F' ? (v - 32) * 5 / 9 : v - 273.15);
        return to === 'C' ? c : (to === 'F' ? c * 9 / 5 + 32 : c + 273.15);
      }
    },
    area: {
      lbl: cT('Area', 'Surface', 'Área'),
      units: [
        { k: 'cm2', l: 'cm²', f: 1e-4 }, { k: 'm2', l: 'm²', f: 1 }, { k: 'ha', l: 'hectare', f: 1e4 },
        { k: 'km2', l: 'km²', f: 1e6 }, { k: 'ft2', l: 'ft²', f: 0.09290304 }
      ],
      defFrom: 'm2', defTo: 'ft2'
    },
    vol: {
      lbl: cT('Volume', 'Volume', 'Volumen'),
      units: [
        { k: 'mL', l: 'mL', f: 0.001 }, { k: 'cL', l: 'cL', f: 0.01 }, { k: 'L', l: 'Litre (L)', f: 1 },
        { k: 'm3', l: 'm³', f: 1000 }, { k: 'gal', l: 'Gallon US', f: 3.785411784 }
      ],
      defFrom: 'L', defTo: 'mL'
    },
    speed: {
      lbl: cT('Speed', 'Vitesse', 'Veloc.'),
      units: [
        { k: 'ms', l: 'm/s', f: 1 }, { k: 'kmh', l: 'km/h', f: 1 / 3.6 },
        { k: 'mph', l: 'mph', f: 0.44704 }, { k: 'kn', l: 'nœud (kn)', f: 0.514444 }
      ],
      defFrom: 'kmh', defTo: 'mph'
    },
    time: {
      lbl: cT('Time', 'Temps', 'Tiempo'),
      units: [
        { k: 'ms', l: 'ms', f: 0.001 }, { k: 's', l: 'sec', f: 1 }, { k: 'min', l: 'min', f: 60 },
        { k: 'h', l: 'heure', f: 3600 }, { k: 'd', l: 'jour', f: 86400 }
      ],
      defFrom: 'h', defTo: 'min'
    }
  };

  let activeConvCat = 'data';
  const convCatsEl = wrap.querySelector('.calc-conv-cats');
  const convInp = wrap.querySelector('.calc-conv-inp');
  const convFromSel = wrap.querySelector('.calc-conv-from');
  const convToSel = wrap.querySelector('.calc-conv-to');
  const convResEl = wrap.querySelector('.calc-conv-res');
  const convAllEl = wrap.querySelector('.calc-conv-all');

  function convertVal(catKey, val, fk, tk) {
    const cat = CONV_CATS[catKey];
    if (!cat || !Number.isFinite(val)) return NaN;
    if (cat.custom) return cat.custom(val, fk, tk);
    const fu = cat.units.find(u => u.k === fk);
    const tu = cat.units.find(u => u.k === tk);
    if (!fu || !tu) return NaN;
    return (val * fu.f) / tu.f;
  }

  function updateConverter() {
    const cat = CONV_CATS[activeConvCat];
    const v = parseFloat(convInp.value);
    const fk = convFromSel.value;
    const tk = convToSel.value;
    const out = convertVal(activeConvCat, Number.isFinite(v) ? v : 0, fk, tk);
    convResEl.textContent = fmtDisplay(fmtNum(out));
    convAllEl.innerHTML = cat.units.map(u => {
      const r = convertVal(activeConvCat, Number.isFinite(v) ? v : 0, fk, u.k);
      return `<div class="calc-res-box"><span>${escHtml(u.l)}</span><strong>${escHtml(fmtDisplay(fmtNum(r)))}</strong></div>`;
    }).join('');
  }

  function selectConvCat(catKey) {
    activeConvCat = catKey;
    const cat = CONV_CATS[catKey];
    convCatsEl.querySelectorAll('.calc-cat-pill').forEach(p => p.classList.toggle('active', p.dataset.cc === catKey));
    const opts = cat.units.map(u => `<option value="${escHtml(u.k)}">${escHtml(u.l)}</option>`).join('');
    convFromSel.innerHTML = opts;
    convToSel.innerHTML = opts;
    convFromSel.value = cat.defFrom;
    convToSel.value = cat.defTo;
    updateConverter();
  }

  convCatsEl.innerHTML = Object.entries(CONV_CATS).map(([k, v]) =>
    `<button type="button" class="calc-cat-pill" data-cc="${k}">${escHtml(v.lbl)}</button>`
  ).join('');
  convCatsEl.querySelectorAll('.calc-cat-pill').forEach(btn => { btn.onclick = () => selectConvCat(btn.dataset.cc); });
  convInp.oninput = updateConverter;
  convFromSel.onchange = updateConverter;
  convToSel.onchange = updateConverter;
  wrap.querySelector('.calc-conv-swap').onclick = () => {
    const a = convFromSel.value;
    convFromSel.value = convToSel.value;
    convToSel.value = a;
    updateConverter();
  };
  wrap.querySelector('.calc-conv-out').onclick = () => {
    const raw = convResEl.textContent.replace(/\u202F|\s/g, '').replace('−', '-').replace(',', '.');
    if (navigator.clipboard) navigator.clipboard.writeText(raw).then(() => showToast(cT('Copied!', 'Copié !', '¡Copiado!'), 'ok'));
  };
  selectConvCat('data');

  // ── PANE 3: Finance (VAT / Discount / Loan) ──
  const fmtMoney = (n) => Number.isFinite(n) ? fmtDisplay(n.toFixed(2).replace('.', ',')) : '—';
  function updateFinance() {
    const amt = parseFloat(wrap.querySelector('.calc-vat-amt').value) || 0;
    const rate = parseFloat(wrap.querySelector('.calc-vat-rate').value) || 0;
    const ttc = amt * (1 + rate / 100);
    const tax = ttc - amt;
    const ht = rate > -100 ? amt / (1 + rate / 100) : 0;
    const inc = amt - ht;
    wrap.querySelector('.calc-vat-ttc').textContent = fmtMoney(ttc);
    wrap.querySelector('.calc-vat-tax').textContent = fmtMoney(tax);
    wrap.querySelector('.calc-vat-ht').textContent = fmtMoney(ht);
    wrap.querySelector('.calc-vat-inc').textContent = fmtMoney(inc);

    const dp = parseFloat(wrap.querySelector('.calc-disc-price').value) || 0;
    const pct = parseFloat(wrap.querySelector('.calc-disc-pct').value) || 0;
    const save = dp * (pct / 100);
    wrap.querySelector('.calc-disc-final').textContent = fmtMoney(dp - save);
    wrap.querySelector('.calc-disc-save').textContent = fmtMoney(save);

    const P = Math.max(0, parseFloat(wrap.querySelector('.calc-loan-amt').value) || 0);
    const yr = Math.max(0, parseFloat(wrap.querySelector('.calc-loan-rate').value) || 0);
    const n = Math.max(1, parseInt(wrap.querySelector('.calc-loan-mo').value, 10) || 1);
    const r = yr / 100 / 12;
    const pmt = r === 0 ? (P / n) : (P * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1));
    const totInt = Math.max(0, pmt * n - P);
    wrap.querySelector('.calc-loan-pmt').textContent = fmtMoney(pmt);
    wrap.querySelector('.calc-loan-int').textContent = fmtMoney(totInt);
  }
  wrap.querySelectorAll('.calc-vat-amt, .calc-vat-rate, .calc-disc-price, .calc-disc-pct, .calc-loan-amt, .calc-loan-rate, .calc-loan-mo').forEach(el => {
    el.addEventListener('input', updateFinance);
  });
  wrap.querySelectorAll('.calc-vat-pre').forEach(btn => {
    btn.onclick = () => {
      wrap.querySelector('.calc-vat-rate').value = btn.dataset.r;
      updateFinance();
    };
  });
  updateFinance();

  // Paste number support (Ctrl+V)
  const onPaste = (e) => {
    if (focusedWindowId !== meta.id || (mode !== 'std' && mode !== 'sci')) return;
    const txt = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    const v = parseNum(txt);
    if (txt.trim() && Number.isFinite(v)) {
      e.preventDefault();
      current = fmtNum(v);
      resetNext = false;
      refreshDisplay();
    }
  };
  window.addEventListener('paste', onPaste);
  meta.cleanups.push(() => window.removeEventListener('paste', onPaste));

  meta.calcHandler = handleKey;
  return meta;
}

async function renderDetailedQuotas(container) {
  if (!container) return;
  let fdata = INITIAL_FDATA;
  try {
    const r = await fetch('/?ajax_list=1&share=home&path=');
    const j = await r.json();
    if (j.ok) fdata = j;
  } catch (e) {}

  let html = '';
  const uq = fdata.user_quota || { used_kb: 0, hard_kb: 0 };
  const uUsed = (uq.used_kb / 1048576).toFixed(2);
  if (uq.hard_kb > 0) {
    const uHard = Math.round(uq.hard_kb / 1048576);
    const pct = Math.min(100, Math.round((uq.used_kb / uq.hard_kb) * 100));
    html += `<div class="quota-detail-row">
      <div style="display:flex;justify-content:space-between"><strong>🏠 Home (${escHtml(CUR_USER)})</strong><span>${uUsed} / ${uHard} GB (${pct}%)</span></div>
      <div class="bar ${pct>=95?'crit':(pct>=80?'warn':'')}"><div style="width:${pct}%"></div></div>
    </div>`;
  } else {
    html += `<div class="quota-detail-row"><div style="display:flex;justify-content:space-between"><strong>🏠 Home (${escHtml(CUR_USER)})</strong><span>${uUsed} GB / ${t('unlimited')}</span></div></div>`;
  }

  (fdata.group_quotas || []).forEach(gq => {
    const gUsed = (gq.used_kb / 1048576).toFixed(2);
    if (gq.hard_kb > 0) {
      const gHard = Math.round(gq.hard_kb / 1048576);
      const gpct = Math.min(100, Math.round((gq.used_kb / gq.hard_kb) * 100));
      html += `<div class="quota-detail-row">
        <div style="display:flex;justify-content:space-between"><strong>👥 ${escHtml(gq.label)}</strong><span>${gUsed} / ${gHard} GB (${gpct}%)</span></div>
        <div class="bar ${gpct>=95?'crit':(gpct>=80?'warn':'')}"><div style="width:${gpct}%"></div></div>
      </div>`;
    } else {
      html += `<div class="quota-detail-row"><div style="display:flex;justify-content:space-between"><strong>👥 ${escHtml(gq.label)}</strong><span>${gUsed} GB / ${t('unlimited')}</span></div></div>`;
    }
  });

  if (fdata.server_disk) {
    const sd = fdata.server_disk;
    const spct = sd.total_gb > 0 ? Math.min(100, Math.round((sd.used_gb / sd.total_gb) * 100)) : 0;
    html += `<div class="quota-detail-row">
      <div style="display:flex;justify-content:space-between"><strong>🌐 Public (${escHtml(sd.path || '/data')})</strong><span>${sd.used_gb} / ${sd.total_gb} GB (${spct}%)</span></div>
      <div class="bar"><div style="width:${spct}%"></div></div>
    </div>`;
  }
  container.innerHTML = html;
}

async function renderUserWireGuardBox(container) {
  if (!container) return;
  const res = await postExplorerAction({ action: 'ajax_wg_my_config' });
  if (!res.ok) {
    container.innerHTML = `<small style="color:var(--win-muted)">${escHtml(res.error || 'WireGuard unavailable')}</small>`;
    return;
  }
  const statusBadge = res.enabled
    ? `<span class="tag" style="border-color:var(--ok);color:var(--ok)">● ${escHtml(t('wg_active'))}</span>`
    : `<span class="tag" style="border-color:var(--danger);color:var(--danger)">● ${escHtml(t('wg_disabled'))}</span>`;

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <div style="font-size:.83rem">
        ${statusBadge}
        <strong>IP VPN :</strong> ${escHtml(res.ip)} &nbsp;|&nbsp;
        <strong>Endpoint :</strong> ${escHtml(res.endpoint)}:${escHtml(res.port)}<br>
        <small style="color:var(--win-muted)">SMB VPN : \\\\${escHtml(res.server_ip)}\\Public &nbsp;•&nbsp; Web VPN : https://${escHtml(res.server_ip)}:8088</small>
      </div>
      <div class="act-row">
        <button type="button" class="btn-win sec" id="btn-user-wg-qr">📱 QR / Config</button>
        <a class="btn-win" href="?download_wg=1">⬇️ .conf</a>
      </div>
    </div>`;
  const qrBtn = container.querySelector('#btn-user-wg-qr');
  if (qrBtn) qrBtn.onclick = () => showWgConfigModal(res);
}

function setGetSectionForTab(tab) {
  if (!tab || tab === 'overview') return 'overview';
  if (tab === 'appearance' || tab === 'wallpaper' || tab === 'desktop') return 'personalize';
  if (tab === 'language' || tab === 'datetime') return 'regional';
  if (tab === 'account' || tab === 'password') return 'security';
  if (tab === 'quotas' || tab === 'webdav' || tab === 'vpn') return 'access';
  return 'overview';
}

function setGetSectionMeta(sec) {
  const tri = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  const map = {
    overview:    { ico: '🏠', title: t('desk_settings') || 'Paramètres', sub: tri('Choose a category to personalize your IsrBox space.', 'Choisissez une catégorie pour personnaliser votre espace IsrBox.', 'Elige una categoría para personalizar tu espacio IsrBox.') },
    personalize: { ico: '🎨', title: tri('Appearance & Desktop', 'Apparence & Bureau', 'Apariencia y Escritorio'), sub: tri('Theme, accent color, wallpaper, icons and notifications.', 'Thème, couleurs, fond d\'écran, bureau et notifications.', 'Tema, colores, fondo de pantalla, escritorio y notificaciones.') },
    regional:    { ico: '🌍', title: tri('Language & Time', 'Langue & Heure', 'Idioma y Hora'), sub: tri('Interface language, regional presets, clock and timezone.', 'Langue de l\'interface, formats régionaux, horloge et fuseau.', 'Idioma de la interfaz, formatos regionales, reloj y zona horaria.') },
    security:    { ico: '🔐', title: tri('Account & Security', 'Compte & Sécurité', 'Cuenta y Seguridad'), sub: tri('Two-factor authentication (2FA) and Samba password.', 'Double authentification (2FA) et mot de passe Samba.', 'Autenticación en dos pasos (2FA) y contraseña Samba.') },
    access:      { ico: '🌐', title: tri('Access & Storage', 'Accès & Stockage', 'Acceso y Almacenamiento'), sub: tri('Your disk quotas, HTTPS WebDAV drive and personal VPN.', 'Vos quotas disque, lecteur réseau WebDAV et VPN personnel.', 'Tus cuotas de disco, unidad WebDAV y VPN personal.') },
  };
  return map[sec] || map.overview;
}

function setGetSectionPills(sec) {
  const tri = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  if (sec === 'personalize') return [
    { tab: 'appearance', ico: '🎨', label: tri('Theme & Display', 'Thème & Affichage', 'Tema y Pantalla'), kw: 'theme clair gris sombre dark light accent couleur police font compact lisibilite animations' },
    { tab: 'wallpaper',  ico: '🖼️', label: t('set_tab_wallpaper') || 'Fond d\'écran', kw: 'wallpaper fond ecran bureau image photo prisme aurore fluide background' },
    { tab: 'desktop',    ico: '🖥️', label: tri('Desktop & Notifs', 'Bureau & Notifs', 'Escritorio y Notifs'), kw: 'bureau desktop icones icons taille explorateur session fenetres mosaique notifications sons export import reset' },
  ];
  if (sec === 'regional') return [
    { tab: 'language', ico: '🌐', label: tri('Language', 'Langue', 'Idioma'), kw: 'langue language francais english espanol traduction interface' },
    { tab: 'datetime', ico: '🕒', label: tri('Date, Time & Timezone', 'Date, Heure & Fuseau', 'Fecha, Hora y Zona'), kw: 'date heure time horloge clock format 24h 12h region fuseau timezone calendrier semaine week secondes' },
  ];
  if (sec === 'security') return [
    { tab: 'account',  ico: '🛡️', label: tri('Two-Factor (2FA)', 'Double auth (2FA)', 'Doble factor (2FA)'), kw: '2fa totp authenticator securite security double authentification qr code' },
    { tab: 'password', ico: '🔑', label: tri('Password', 'Mot de passe', 'Contraseña'), kw: 'password mot de passe compte account samba changer modifier' },
  ];
  if (sec === 'access') return [
    { tab: 'quotas', ico: '📊', label: tri('My Quotas', 'Mes quotas', 'Mis cuotas'), kw: 'quotas stockage disque espace storage shares partages home' },
    { tab: 'webdav', ico: '🌐', label: 'WebDAV', kw: 'webdav lecteur reseau network drive windows raidrive app password https davs' },
    { tab: 'vpn',    ico: '🔒', label: t('set_tab_vpn') || 'Mon VPN', kw: 'vpn wireguard tunnel distant remote qr conf' },
  ];
  return [];
}

function setNavTo(tab) {
  for (const m of windowsRegistry.values()) {
    if (m.type === 'settings') {
      m.settingsActiveTab = tab || 'overview';
      renderSettingsHub(m);
      return;
    }
  }
  if (typeof openSettingsWindow === 'function') openSettingsWindow(tab || 'overview');
}
window.setNavTo = setNavTo;

function renderSettingsOverview(box) {
  if (!box) return;
  const tri = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  const lang = typeof currentLang !== 'undefined' ? currentLang : 'fr';
  const langLbl = lang === 'en' ? '🇬🇧 English' : (lang === 'es' ? '🇪🇸 Español' : '🇫🇷 Français');
  const theme = typeof getSavedTheme === 'function' ? getSavedTheme() : 'dark';
  const themeLbl = theme === 'light'
    ? tri('Light', 'Clair', 'Claro')
    : (theme === 'mid' ? tri('Gray', 'Gris', 'Gris') : tri('Dark', 'Sombre', 'Oscuro'));
  const P = window.IsrPrefs;
  const now = new Date();
  const clk = P ? P.formatClock(now) : { time: now.toLocaleTimeString(), date: now.toLocaleDateString() };
  const fdata = (typeof INITIAL_FDATA !== 'undefined' && INITIAL_FDATA) ? INITIAL_FDATA : {};
  const uq = fdata.user_quota || { used_kb: 0, hard_kb: 0 };
  const uUsed = ((uq.used_kb || 0) / 1048576).toFixed(2);
  const hasQuota = (uq.hard_kb || 0) > 0;
  const uHard = hasQuota ? Math.round(uq.hard_kb / 1048576) : 0;
  const qPct = hasQuota ? Math.min(100, Math.round((uq.used_kb / uq.hard_kb) * 100)) : 0;
  const qBarCls = qPct >= 90 ? 'crit' : (qPct >= 75 ? 'warn' : '');
  const roleLbl = (typeof IS_ADMIN !== 'undefined' && IS_ADMIN)
    ? tri('Administrator', 'Administrateur', 'Administrador')
    : tri('Standard user', 'Utilisateur', 'Usuario');

  box.innerHTML = `
    <div class="adm-zen-health">
      <div class="adm-zen-health-head">
        <div class="adm-zen-status">
          <div class="adm-side-brand-ico set-user-avatar" style="width:40px;height:40px;font-size:1.05rem">${escHtml(String(CUR_USER || 'U').slice(0, 1).toUpperCase())}</div>
          <div>
            <h3>${escHtml(CUR_USER || '')}</h3>
            <small>${escHtml(HOSTNAME || '')} · ${escHtml(roleLbl)}</small>
          </div>
        </div>
        <button type="button" class="btn-win sec" onclick="setNavTo('account')">🔐 ${escHtml(tri('Security & 2FA', 'Sécurité & 2FA', 'Seguridad y 2FA'))}</button>
      </div>
      <div class="adm-zen-meters">
        <div class="adm-zen-meter set-zen-info-box" onclick="setNavTo('appearance')" style="cursor:pointer">
          <div class="adm-zen-meter-top"><span>🎨 ${escHtml(tri('Appearance', 'Apparence', 'Apariencia'))}</span><strong>${escHtml(themeLbl)}</strong></div>
          <small style="color:var(--win-muted);font-size:.74rem">${escHtml(langLbl)}</small>
        </div>
        <div class="adm-zen-meter set-zen-info-box" onclick="setNavTo('datetime')" style="cursor:pointer">
          <div class="adm-zen-meter-top"><span>🕒 ${escHtml(tri('Clock', 'Horloge', 'Reloj'))}</span><strong>${escHtml(clk.time)}</strong></div>
          <small style="color:var(--win-muted);font-size:.74rem">${escHtml(clk.date)}</small>
        </div>
        <div class="adm-zen-meter" onclick="setNavTo('quotas')" style="cursor:pointer">
          <div class="adm-zen-meter-top">
            <span>📊 ${escHtml(tri('My storage', 'Mon espace', 'Mi espacio'))}</span>
            <strong>${hasQuota ? `${uUsed} / ${uHard} GB` : `${uUsed} GB`}</strong>
          </div>
          ${hasQuota
            ? `<div class="adm-zen-bar ${qBarCls}"><span style="width:${qPct}%"></span></div>`
            : `<small style="color:var(--win-muted);font-size:.74rem">${escHtml(t('unlimited') || 'Illimité')}</small>`}
        </div>
      </div>
    </div>

    <div class="adm-zen-grid set-zen-grid">
      <button type="button" class="adm-zen-tile" onclick="setNavTo('appearance')">
        <div class="adm-zen-tile-top">
          <span class="adm-zen-tile-ico">🎨</span>
          <span class="adm-zen-tile-stat">${escHtml(themeLbl)}</span>
        </div>
        <strong>${escHtml(tri('Appearance & Desktop', 'Apparence & Bureau', 'Apariencia y Escritorio'))}</strong>
        <span>${escHtml(tri('Theme, accent color, wallpaper, icons and notifications.', 'Thème, couleurs, fond d\'écran, bureau et notifications.', 'Tema, colores, fondo de pantalla, escritorio y notificaciones.'))}</span>
      </button>

      <button type="button" class="adm-zen-tile" onclick="setNavTo('language')">
        <div class="adm-zen-tile-top">
          <span class="adm-zen-tile-ico">🌍</span>
          <span class="adm-zen-tile-stat">${escHtml(lang.toUpperCase())}</span>
        </div>
        <strong>${escHtml(tri('Language & Time', 'Langue & Heure', 'Idioma y Hora'))}</strong>
        <span>${escHtml(tri('Interface language, date/time format and timezone.', 'Langue de l\'interface, format date/heure et fuseau.', 'Idioma de interfaz, formato de fecha/hora y zona horaria.'))}</span>
      </button>

      <button type="button" class="adm-zen-tile" onclick="setNavTo('account')">
        <div class="adm-zen-tile-top">
          <span class="adm-zen-tile-ico">🔐</span>
          <span class="adm-zen-tile-stat">2FA</span>
        </div>
        <strong>${escHtml(tri('Account & Security', 'Compte & Sécurité', 'Cuenta y Seguridad'))}</strong>
        <span>${escHtml(tri('Protect sign-in with 2FA Authenticator and change password.', 'Protéger la connexion par 2FA et changer le mot de passe.', 'Proteger acceso con 2FA y cambiar contraseña.'))}</span>
      </button>

      <button type="button" class="adm-zen-tile" onclick="setNavTo('quotas')">
        <div class="adm-zen-tile-top">
          <span class="adm-zen-tile-ico">🌐</span>
          <span class="adm-zen-tile-stat">${hasQuota ? `${qPct}%` : `${uUsed} GB`}</span>
        </div>
        <strong>${escHtml(tri('Access & Storage', 'Accès & Stockage', 'Acceso y Almacenamiento'))}</strong>
        <span>${escHtml(tri('Disk quotas, HTTPS WebDAV drive and personal WireGuard VPN.', 'Quotas disque, lecteur réseau WebDAV et VPN WireGuard.', 'Cuotas de disco, unidad WebDAV y VPN WireGuard.'))}</span>
      </button>
    </div>

    <div class="adm-zen-quick">
      <button type="button" class="adm-quick-btn" onclick="setNavTo('wallpaper')">🖼️ ${escHtml(tri('Change wallpaper', 'Changer le fond d\'écran', 'Cambiar fondo'))}</button>
      <button type="button" class="adm-quick-btn" onclick="setNavTo('password')">🔑 ${escHtml(tri('Change password', 'Changer le mot de passe', 'Cambiar contraseña'))}</button>
      <button type="button" class="adm-quick-btn" onclick="setNavTo('webdav')">🌐 ${escHtml(tri('WebDAV drive', 'Lecteur WebDAV', 'Unidad WebDAV'))}</button>
    </div>`;
}

function renderUserDisplayExtra(box) {
  if (!box || !window.IsrPrefs) return;
  const tri = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  const lang = typeof currentLang !== 'undefined' ? currentLang : 'fr';
  const p = window.IsrPrefs.get();

  const swatches = window.IsrPrefs.ACCENT_PALETTE.map(c => {
    const active = (p.accentColor || '') === c.hex;
    const bg = c.hex || 'linear-gradient(135deg,#38bdf8,#6366f1)';
    const lbl = (c.label && (c.label[lang] || c.label.fr)) || c.id;
    return `<button type="button" class="set-accent-dot ${active ? 'active' : ''}" data-acc="${escHtml(c.hex)}" style="background:${bg}" title="${escHtml(lbl)}">${active ? '✓' : ''}</button>`;
  }).join('');

  box.innerHTML = `
    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>✨ ${escHtml(tri('Accent Color & Readability', 'Couleur d\'accentuation & Lisibilité', 'Color de acento y Legibilidad'))}</h3>
      </div>
      <div style="margin-bottom:12px">
        <div style="font-size:.8rem;color:var(--win-muted);margin-bottom:7px">${escHtml(tri('Accent color', 'Couleur d\'accentuation', 'Color de acento'))}</div>
        <div class="set-accent-row">${swatches}</div>
      </div>
      <div class="set-form-grid" style="margin-bottom:12px">
        <label class="ep-fld" style="font-size:.82rem">
          🔤 ${escHtml(tri('Interface text size', 'Taille du texte de l\'interface', 'Tamaño del texto'))}
          <select id="set-font-scale" style="margin-top:4px">
            <option value="92" ${p.fontScale === 92 ? 'selected' : ''}>${escHtml(tri('Compact (92%)', 'Compact (92 %)', 'Compacto (92%)'))}</option>
            <option value="100" ${p.fontScale === 100 ? 'selected' : ''}>${escHtml(tri('Normal (100%)', 'Normal (100 %)', 'Normal (100%)'))}</option>
            <option value="108" ${p.fontScale === 108 ? 'selected' : ''}>${escHtml(tri('Comfort (108%)', 'Confort (108 %)', 'Cómodo (108%)'))}</option>
            <option value="116" ${p.fontScale === 116 ? 'selected' : ''}>${escHtml(tri('Large (116%)', 'Grand (116 %)', 'Grande (116%)'))}</option>
          </select>
        </label>
        <div style="display:flex;flex-direction:column;justify-content:center;gap:7px;font-size:.82rem">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
            <input type="checkbox" id="set-compact-lists" ${p.compactLists ? 'checked' : ''}>
            📐 ${escHtml(tri('Compact lists (Files, Mail, Contacts)', 'Mode compact des listes (Fichiers, Mail, Contacts)', 'Listas compactas (Archivos, Correo, Contactos)'))}
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
            <input type="checkbox" id="set-reduce-motion" ${p.reduceMotion ? 'checked' : ''}>
            🧘 ${escHtml(tri('Reduce animations & transitions', 'Réduire les animations et transitions', 'Reducir animaciones y transiciones'))}
          </label>
        </div>
      </div>
    </div>`;

  box.querySelectorAll('.set-accent-dot').forEach(btn => {
    btn.onclick = () => {
      window.IsrPrefs.set({ accentColor: btn.dataset.acc || '' });
      renderUserDisplayExtra(box);
      showToast(tri('Accent color updated!', 'Couleur d\'accentuation appliquée !', '¡Color de acento aplicado!'), 'ok');
    };
  });
  box.querySelector('#set-font-scale').onchange = (e) => {
    window.IsrPrefs.set({ fontScale: parseInt(e.target.value, 10) || 100 });
    showToast(tri('Text size updated!', 'Taille du texte mise à jour !', '¡Tamaño de texto actualizado!'), 'ok');
  };
  box.querySelector('#set-compact-lists').onchange = (e) => {
    window.IsrPrefs.set({ compactLists: e.target.checked });
  };
  box.querySelector('#set-reduce-motion').onchange = (e) => {
    window.IsrPrefs.set({ reduceMotion: e.target.checked });
  };
}

function renderUserDateTimeBox(box) {
  if (!box || !window.IsrPrefs) return;
  const tri = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  const lang = typeof currentLang !== 'undefined' ? currentLang : 'fr';
  const P = window.IsrPrefs;
  const p = P.get();
  const sampleNow = new Date();
  const samplePast = new Date(sampleNow.getFullYear(), 11, 31, 16, 45, 8);
  const clk = P.formatClock(sampleNow);

  const presetCards = P.PRESETS.map(pr => {
    const isAct = p.dateFormat === pr.dateFormat && p.timeFormat === pr.timeFormat && Number(p.weekStart) === Number(pr.weekStart);
    const exDate = P.formatDate(samplePast, { dateFormat: pr.dateFormat });
    const exTime = P.formatTime(samplePast, { timeFormat: pr.timeFormat });
    const wsLbl = pr.weekStart === 0 ? tri('Sun', 'Dim', 'Dom') : tri('Mon', 'Lun', 'Lun');
    const lbl = (pr.label && (pr.label[lang] || pr.label.fr)) || pr.id;
    return `
      <button type="button" class="set-preset-card ${isAct ? 'active' : ''}" data-preset="${escHtml(pr.id)}">
        <div style="font-weight:700;font-size:.84rem">${pr.flag} ${escHtml(lbl)}</div>
        <small>${escHtml(exDate)} · ${escHtml(exTime)} · ${escHtml(tri('Week:', 'Sem. :', 'Sem.:'))} ${escHtml(wsLbl)}</small>
      </button>`;
  }).join('');

  const dateOpts = P.DATE_FORMAT_OPTIONS.map(fmt => {
    const ex = P.formatDate(samplePast, { dateFormat: fmt });
    return `<option value="${escHtml(fmt)}" ${p.dateFormat === fmt ? 'selected' : ''}>${escHtml(ex)}   (${escHtml(fmt)})</option>`;
  }).join('');

  const timeOpts = P.TIME_FORMAT_OPTIONS.map(opt => {
    const ex = P.formatTime(samplePast, { timeFormat: opt.id });
    const lbl = (opt.label && (opt.label[lang] || opt.label.fr)) || opt.id;
    return `<option value="${escHtml(opt.id)}" ${p.timeFormat === opt.id ? 'selected' : ''}>${escHtml(ex)} — ${escHtml(lbl)}</option>`;
  }).join('');

  const tzOpts = P.TIMEZONE_OPTIONS.map(opt => {
    const lbl = (opt.label && (opt.label[lang] || opt.label.fr)) || opt.id;
    return `<option value="${escHtml(opt.id)}" ${p.timeZone === opt.id ? 'selected' : ''}>${escHtml(lbl)}</option>`;
  }).join('');

  box.innerHTML = `
    <div class="set-dt-preview">
      <div class="set-dt-prev-box">
        <small>🕒 ${escHtml(tri('Taskbar Clock', 'Horloge bureau', 'Reloj barra'))}</small>
        <strong>${escHtml(clk.time)} · ${escHtml(clk.date)}</strong>
      </div>
      <div class="set-dt-prev-box">
        <small>📧 ${escHtml(tri('Mail & Files (Today)', 'Mail & Fichiers (Aujourd\'hui)', 'Correo y Archivos (Hoy)'))}</small>
        <strong>${escHtml(P.formatSmartDate(sampleNow))}</strong>
      </div>
      <div class="set-dt-prev-box">
        <small>📅 ${escHtml(tri('Calendar & Archive', 'Calendrier & Historique', 'Calendario e Historial'))}</small>
        <strong>${escHtml(P.formatDateTime(samplePast))}</strong>
      </div>
    </div>

    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>⚡ ${escHtml(tri('Preconfigured Regional Presets', 'Modèles régionaux préconfigurés', 'Perfiles regionales preconfigurados'))}</h3>
      </div>
      <div class="set-preset-cards">${presetCards}</div>
    </div>

    <details class="sec-details" id="set-dt-custom-det" ${box.querySelector('#set-dt-custom-det')?.open ? 'open' : ''} style="margin-bottom:14px">
      <summary><span>🛠️ ${escHtml(tri('Advanced customization (format, timezone, clock)', 'Personnalisation avancée (formats, fuseau, horloge)', 'Personalización avanzada (formatos, zona, reloj)'))}</span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
      <div class="set-form-grid" style="margin:12px 0">
        <label class="ep-fld" style="font-size:.82rem">
          📆 ${escHtml(tri('Date format', 'Format de la date', 'Formato de fecha'))}
          <select id="set-dt-datefmt" style="margin-top:4px">${dateOpts}</select>
        </label>
        <label class="ep-fld" style="font-size:.82rem">
          ⏰ ${escHtml(tri('Time format', 'Format de l\'heure', 'Formato de hora'))}
          <select id="set-dt-timefmt" style="margin-top:4px">${timeOpts}</select>
        </label>
        <label class="ep-fld" style="font-size:.82rem">
          📅 ${escHtml(tri('First day of week (Calendar)', 'Premier jour de la semaine (Calendrier)', 'Primer día de la semana (Calendario)'))}
          <select id="set-dt-weekstart" style="margin-top:4px">
            <option value="1" ${Number(p.weekStart) === 1 ? 'selected' : ''}>${escHtml(tri('Monday (Europe / ISO)', 'Lundi (Europe / ISO)', 'Lunes (Europa / ISO)'))}</option>
            <option value="0" ${Number(p.weekStart) === 0 ? 'selected' : ''}>${escHtml(tri('Sunday (Israel / US)', 'Dimanche (Israël / US)', 'Domingo (Israel / EE. UU.)'))}</option>
            <option value="6" ${Number(p.weekStart) === 6 ? 'selected' : ''}>${escHtml(tri('Saturday', 'Samedi', 'Sábado'))}</option>
          </select>
        </label>
        <label class="ep-fld" style="font-size:.82rem">
          🌍 ${escHtml(tri('Time zone', 'Fuseau horaire', 'Zona horaria'))}
          <select id="set-dt-tz" style="margin-top:4px">${tzOpts}</select>
        </label>
      </div>
      <div class="set-toggle-list">
        <div class="set-toggle-row">
          <label><input type="checkbox" id="set-dt-rel" ${p.relativeDates ? 'checked' : ''}> ✨ ${escHtml(tri('Use relative dates ("Today", "Yesterday") in Mail & Files', 'Dates relatives (« Aujourd\'hui », « Hier ») dans Mail & Fichiers', 'Fechas relativas ("Hoy", "Ayer") en Correo y Archivos'))}</label>
        </div>
        <div class="set-toggle-row">
          <label><input type="checkbox" id="set-dt-wkday" ${p.clockShowWeekday ? 'checked' : ''}> 📆 ${escHtml(tri('Show day of week in taskbar clock', 'Afficher le jour de la semaine dans l\'horloge', 'Mostrar día de la semana en el reloj'))}</label>
        </div>
        <div class="set-toggle-row">
          <label><input type="checkbox" id="set-dt-sec" ${p.clockShowSeconds ? 'checked' : ''}> ⏱️ ${escHtml(tri('Show live seconds in taskbar clock', 'Afficher les secondes en direct dans l\'horloge', 'Mostrar segundos en vivo en el reloj'))}</label>
        </div>
      </div>
    </details>`;

  const applyAndRedraw = (patch, msg) => {
    P.set(patch);
    renderUserDateTimeBox(box);
    if (msg) showToast(msg, 'ok');
  };

  box.querySelectorAll('.set-preset-card').forEach(btn => {
    btn.onclick = () => {
      const pr = P.PRESETS.find(x => x.id === btn.dataset.preset);
      if (!pr) return;
      applyAndRedraw(
        { dateFormat: pr.dateFormat, timeFormat: pr.timeFormat, weekStart: pr.weekStart, relativeDates: pr.relativeDates },
        tri('Regional format applied across your profile!', 'Format régional appliqué à tout votre profil !', '¡Formato regional aplicado a todo tu perfil!')
      );
    };
  });
  box.querySelector('#set-dt-datefmt').onchange = (e) => applyAndRedraw({ dateFormat: e.target.value }, tri('Date format updated!', 'Format de date mis à jour !', '¡Formato de fecha actualizado!'));
  box.querySelector('#set-dt-timefmt').onchange = (e) => applyAndRedraw({ timeFormat: e.target.value }, tri('Time format updated!', 'Format de l\'heure mis à jour !', '¡Formato de hora actualizado!'));
  box.querySelector('#set-dt-weekstart').onchange = (e) => applyAndRedraw({ weekStart: parseInt(e.target.value, 10) }, tri('Calendar week start updated!', 'Début de semaine mis à jour !', '¡Inicio de semana actualizado!'));
  box.querySelector('#set-dt-tz').onchange = (e) => applyAndRedraw({ timeZone: e.target.value }, tri('Time zone updated!', 'Fuseau horaire mis à jour !', '¡Zona horaria actualizada!'));
  box.querySelector('#set-dt-rel').onchange = (e) => applyAndRedraw({ relativeDates: e.target.checked });
  box.querySelector('#set-dt-wkday').onchange = (e) => applyAndRedraw({ clockShowWeekday: e.target.checked });
  box.querySelector('#set-dt-sec').onchange = (e) => applyAndRedraw({ clockShowSeconds: e.target.checked });
}

function renderUserDesktopBox(box) {
  if (!box || !window.IsrPrefs) return;
  const tri = (en, fr, es) => (typeof i18nTri === 'function' ? i18nTri(en, fr, es) : fr);
  const P = window.IsrPrefs;
  const p = P.get();

  box.innerHTML = `
    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>🖥️ ${escHtml(tri('Desktop & Explorer Defaults', 'Bureau & Explorateur de fichiers', 'Escritorio y Explorador'))}</h3>
      </div>
      <div class="set-form-grid" style="margin-bottom:12px">
        <label class="ep-fld" style="font-size:.82rem">
          🧩 ${escHtml(tri('Desktop icon size', 'Taille des icônes du bureau', 'Tamaño de iconos del escritorio'))}
          <select id="set-desk-iconsz" style="margin-top:4px">
            <option value="sm" ${p.desktopIconSize === 'sm' ? 'selected' : ''}>${escHtml(tri('Small', 'Petites', 'Pequeños'))}</option>
            <option value="md" ${p.desktopIconSize === 'md' ? 'selected' : ''}>${escHtml(tri('Medium (default)', 'Moyennes (défaut)', 'Medianos (defecto)'))}</option>
            <option value="lg" ${p.desktopIconSize === 'lg' ? 'selected' : ''}>${escHtml(tri('Large', 'Grandes', 'Grandes'))}</option>
          </select>
        </label>
        <label class="ep-fld" style="font-size:.82rem">
          📂 ${escHtml(tri('Default Explorer folder', 'Dossier par défaut de l\'Explorateur', 'Carpeta predeterminada del Explorador'))}
          <select id="set-desk-share" style="margin-top:4px">
            <option value="home" ${p.defaultShare === 'home' ? 'selected' : ''}>🏠 ${escHtml(tri('Personal Home', 'Espace personnel (Home)', 'Carpeta personal (Home)'))}</option>
            <option value="public" ${p.defaultShare === 'public' ? 'selected' : ''}>🌐 ${escHtml(tri('Public Share', 'Partage Public', 'Carpeta Pública'))}</option>
          </select>
        </label>
      </div>
      <div class="set-toggle-list" style="margin-bottom:10px">
        <div class="set-toggle-row">
          <label><input type="checkbox" id="set-desk-hidden" ${p.showHiddenFiles ? 'checked' : ''}> 👁️ ${escHtml(tri('Show hidden files (starting with ".") in Explorer', 'Afficher les fichiers cachés (commençant par « . »)', 'Mostrar archivos ocultos (que empiezan por ".")'))}</label>
        </div>
        <div class="set-toggle-row">
          <label><input type="checkbox" id="set-desk-confirm" ${p.confirmDelete ? 'checked' : ''}> 🛡️ ${escHtml(tri('Ask for confirmation before deleting files', 'Demander confirmation avant de supprimer des fichiers', 'Pedir confirmación antes de eliminar archivos'))}</label>
        </div>
        <div class="set-toggle-row">
          <label><input type="checkbox" id="set-desk-restore" ${p.restoreSession ? 'checked' : ''}> 🪟 ${escHtml(tri('Restore open windows automatically on sign-in', 'Restaurer automatiquement les fenêtres ouvertes à la reconnexion', 'Restaurar ventanas abiertas al iniciar sesión'))}</label>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn-win sec" id="set-desk-align">📐 ${escHtml(tri('Realign desktop icons', 'Réaligner les icônes du bureau', 'Realignar iconos del escritorio'))}</button>
        <button type="button" class="btn-win sec" id="set-desk-resetwin">🪟 ${escHtml(tri('Reset saved window positions', 'Réinitialiser la position des fenêtres', 'Restablecer posiciones de ventanas'))}</button>
        <button type="button" class="btn-win sec" onclick="if(typeof tileOpenWindows==='function') tileOpenWindows()">⊞ ${escHtml(t('btn_tile') || 'Mosaïque automatique')}</button>
      </div>
    </div>

    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>🔔 ${escHtml(tri('Notifications & Sounds', 'Notifications & Sons', 'Notificaciones y Sonidos'))}</h3>
      </div>
      <div class="set-form-grid" style="margin-bottom:10px">
        <label class="ep-fld" style="font-size:.82rem">
          ⏱️ ${escHtml(tri('Notification banner duration', 'Durée d\'affichage des notifications', 'Duración de notificaciones'))}
          <select id="set-desk-toast" style="margin-top:4px">
            <option value="2" ${Number(p.toastDurationSec) === 2 ? 'selected' : ''}>2 s (${escHtml(tri('Short', 'Court', 'Corto'))})</option>
            <option value="4" ${Number(p.toastDurationSec) === 4 ? 'selected' : ''}>4 s (${escHtml(tri('Normal', 'Normal', 'Normal'))})</option>
            <option value="7" ${Number(p.toastDurationSec) === 7 ? 'selected' : ''}>7 s (${escHtml(tri('Long', 'Long', 'Largo'))})</option>
          </select>
        </label>
        <div style="display:flex;flex-direction:column;justify-content:center;gap:8px">
          <label style="display:flex;align-items:center;gap:8px;font-size:.82rem;cursor:pointer">
            <input type="checkbox" id="set-desk-sounds" ${p.uiSounds ? 'checked' : ''}> 🔊 ${escHtml(tri('Enable subtle UI & mail sounds', 'Activer les sons d\'interface et de messagerie', 'Activar sonidos de interfaz y correo'))}
          </label>
          <button type="button" class="btn-win sec" id="set-desk-testnot" style="align-self:flex-start;font-size:.76rem">🔔 ${escHtml(tri('Test browser notification', 'Tester une notification bureau', 'Probar notificación'))}</button>
        </div>
      </div>
    </div>

    <details class="sec-details">
      <summary><span>💾 ${escHtml(tri('Profile Preferences Backup (Export / Import / Reset)', 'Sauvegarde des préférences du profil (Export / Import / Reset)', 'Copia de preferencias del perfil (Exportar / Importar)'))}</span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
      <div style="font-size:.78rem;color:var(--win-muted);margin:10px 0">
        ${escHtml(tri('Your profile preferences are automatically synced across all your devices on IsrBox.', 'Vos préférences sont synchronisées automatiquement sur tous vos appareils IsrBox (PC & Mobile).', 'Tus preferencias se sincronizan automáticamente en todos tus dispositivos IsrBox.'))}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn-win sec" id="set-prefs-export">📤 ${escHtml(tri('Export JSON', 'Exporter (JSON)', 'Exportar JSON'))}</button>
        <button type="button" class="btn-win sec" id="set-prefs-import">📥 ${escHtml(tri('Import JSON', 'Importer (JSON)', 'Importar JSON'))}</button>
        <button type="button" class="btn-win sec" id="set-prefs-reset" style="color:#ef4444">♻️ ${escHtml(tri('Reset to defaults', 'Réinitialiser par défaut', 'Restablecer valores'))}</button>
        <input type="file" id="set-prefs-file" accept=".json,application/json" style="display:none">
      </div>
    </details>`;

  box.querySelector('#set-desk-iconsz').onchange = (e) => {
    P.set({ desktopIconSize: e.target.value });
    if (typeof layoutDesktopIconsGrid === 'function') { try { layoutDesktopIconsGrid(false); } catch (_) {} }
  };
  box.querySelector('#set-desk-share').onchange = (e) => P.set({ defaultShare: e.target.value });
  box.querySelector('#set-desk-hidden').onchange = (e) => P.set({ showHiddenFiles: e.target.checked });
  box.querySelector('#set-desk-confirm').onchange = (e) => P.set({ confirmDelete: e.target.checked });
  box.querySelector('#set-desk-restore').onchange = (e) => P.set({ restoreSession: e.target.checked });
  box.querySelector('#set-desk-toast').onchange = (e) => P.set({ toastDurationSec: parseInt(e.target.value, 10) || 4 });
  box.querySelector('#set-desk-sounds').onchange = (e) => P.set({ uiSounds: e.target.checked });

  box.querySelector('#set-desk-align').onclick = () => {
    if (typeof resetDesktopIconPositions === 'function') resetDesktopIconPositions();
    else if (typeof initDesktopIconsGrid === 'function') initDesktopIconsGrid(true);
    showToast(tri('Desktop icons realigned!', 'Icônes du bureau réalignées !', '¡Iconos del escritorio realineados!'), 'ok');
  };
  box.querySelector('#set-desk-resetwin').onclick = () => {
    try { localStorage.removeItem(WIN_GEOM_KEY); } catch (_) {}
    showToast(tri('Window positions reset!', 'Positions des fenêtres réinitialisées !', '¡Posiciones de ventanas restablecidas!'), 'ok');
  };
  box.querySelector('#set-desk-testnot').onclick = async () => {
    if (!('Notification' in window)) {
      showToast(tri('Browser notifications are not supported.', 'Notifications navigateur non supportées.', 'Notificaciones no soportadas.'), 'warn');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm === 'granted') {
      new Notification('IsrBox', { body: tri('Desktop notifications are working!', 'Les notifications bureau fonctionnent !', '¡Las notificaciones funcionan!') });
      showToast(tri('Notification sent!', 'Notification envoyée !', '¡Notificación enviada!'), 'ok');
    } else {
      showToast(tri('Notifications blocked by browser.', 'Notifications bloquées par le navigateur.', 'Notificaciones bloqueadas por el navegador.'), 'warn');
    }
  };
  box.querySelector('#set-prefs-export').onclick = () => {
    const blob = new Blob([JSON.stringify(P.get(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `isrbox-prefs-${CUR_USER || 'user'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const fileIn = box.querySelector('#set-prefs-file');
  box.querySelector('#set-prefs-import').onclick = () => fileIn.click();
  fileIn.onchange = async () => {
    const f = fileIn.files && fileIn.files[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      P.set(parsed);
      renderUserDesktopBox(box);
      showToast(tri('Profile preferences imported!', 'Préférences importées !', '¡Preferencias importadas!'), 'ok');
    } catch (_) {
      showToast(tri('Invalid JSON file.', 'Fichier JSON invalide.', 'Archivo JSON inválido.'), 'err');
    }
    fileIn.value = '';
  };
  box.querySelector('#set-prefs-reset').onclick = () => {
    if (!confirm(tri('Reset all profile preferences to defaults?', 'Réinitialiser toutes vos préférences aux valeurs par défaut ?', '¿Restablecer todas las preferencias?'))) return;
    P.reset();
    renderUserDesktopBox(box);
    showToast(tri('Preferences reset to defaults!', 'Préférences réinitialisées !', '¡Preferencias restablecidas!'), 'ok');
  };
}

function renderSettingsHub(meta) {
  if (!meta || !meta.bodyEl) return;
  const b = meta.bodyEl;
  const tab = meta.settingsActiveTab || 'overview';
  const activeSec = setGetSectionForTab(tab);
  const secMeta = setGetSectionMeta(activeSec);
  const pills = setGetSectionPills(activeSec);
  const curPill = pills.find(p => p.tab === tab);
  const winSuffix = curPill ? curPill.label : secMeta.title;

  if (meta.titleEl) meta.titleEl.textContent = (activeSec === 'overview') ? (t('desk_settings') || 'Paramètres') : `${t('desk_settings') || 'Paramètres'} — ${winSuffix}`;
  if (meta.taskLabelEl) meta.taskLabelEl.textContent = t('desk_settings');

  const pgIco = b.querySelector('.set-page-ico');
  const pgTitle = b.querySelector('.set-page-title');
  const pgSub = b.querySelector('.set-page-sub');
  if (pgIco) pgIco.textContent = secMeta.ico;
  if (pgTitle) pgTitle.textContent = secMeta.title;
  if (pgSub) pgSub.textContent = secMeta.sub;

  // Highlight active section in 5-item sidebar & sync trilingual label
  const regLbl = b.querySelector('.set-sec-btn[data-ssec="regional"] .adm-nav-lbl');
  if (regLbl) regLbl.textContent = setGetSectionMeta('regional').title;
  b.querySelectorAll('.set-sec-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.ssec === activeSec);
  });

  // Render horizontal section tabs when section has multiple views
  const subBar = b.querySelector('.set-subnav-bar');
  if (subBar) {
    if (pills.length > 1) {
      subBar.style.display = 'flex';
      subBar.innerHTML = pills.map(p => `
        <button type="button" class="adm-subtab-pill ${p.tab === tab ? 'active' : ''}" data-stab="${escHtml(p.tab)}">
          <span>${p.ico}</span><span>${escHtml(p.label)}</span>
        </button>`).join('');
      subBar.querySelectorAll('.adm-subtab-pill').forEach(btn => {
        btn.onclick = () => {
          meta.settingsActiveTab = btn.dataset.stab;
          renderSettingsHub(meta);
        };
      });
    } else {
      subBar.style.display = 'none';
      subBar.innerHTML = '';
    }
  }

  // Show active pane
  b.querySelectorAll('.set-pane').forEach(pane => {
    pane.classList.toggle('is-active', pane.dataset.spane === tab);
  });

  if (tab === 'overview') renderSettingsOverview(b.querySelector('.settings-overview-box'));
  else if (tab === 'appearance') renderUserDisplayExtra(b.querySelector('.settings-display-extra'));
  else if (tab === 'datetime') renderUserDateTimeBox(b.querySelector('.settings-datetime-box'));
  else if (tab === 'desktop') renderUserDesktopBox(b.querySelector('.settings-desktop-box'));
  if (typeof syncAppearanceUI === 'function') syncAppearanceUI();
  if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();
}
window.renderSettingsHub = renderSettingsHub;

function openSettingsWindow(initialTab = null) {
  const meta = createOSWindow({
    title: `${t('desk_settings')} — ${CUR_USER}`,
    icon: '⚙️',
    width: 1000,
    height: 660,
    type: 'settings',
    singletonKey: 'app_settings'
  });
  if (!meta.bodyEl.hasChildNodes()) {
    const tpl = document.getElementById('tpl-settings-body');
    meta.bodyEl.appendChild(tpl.content.cloneNode(true));
    meta.settingsActiveTab = initialTab || 'overview';

    // Sidebar 5 sections navigation
    meta.bodyEl.querySelectorAll('.set-sec-btn').forEach(btn => {
      btn.onclick = () => {
        meta.settingsActiveTab = btn.dataset.stab || 'overview';
        renderSettingsHub(meta);
      };
    });

    // Collapsible sidebar toggle
    const shell = meta.bodyEl.querySelector('.set-shell');
    const colBtn = meta.bodyEl.querySelector('.set-collapse-btn');
    if (shell && colBtn) {
      colBtn.onclick = () => {
        const collapsed = shell.classList.toggle('is-collapsed');
        colBtn.textContent = collapsed ? '▶' : '◀';
      };
    }

    // Global instant search across all sections & sub-tabs
    const navSearch = meta.bodyEl.querySelector('.set-nav-search');
    const searchRes = meta.bodyEl.querySelector('.set-search-results');
    if (navSearch && searchRes) {
      const buildSearchItems = () => {
        const secs = ['personalize', 'regional', 'security', 'access'];
        const items = [];
        secs.forEach(s => {
          const sm = setGetSectionMeta(s);
          setGetSectionPills(s).forEach(p => {
            items.push({
              tab: p.tab,
              ico: p.ico,
              label: p.label,
              cat: sm.title,
              hay: `${p.label} ${sm.title} ${p.kw || ''}`.toLowerCase(),
            });
          });
        });
        return items;
      };
      const renderSearchDrop = () => {
        const q = navSearch.value.trim().toLowerCase();
        if (!q) { searchRes.style.display = 'none'; searchRes.innerHTML = ''; return; }
        const matches = buildSearchItems().filter(it => it.hay.includes(q)).slice(0, 8);
        if (!matches.length) {
          searchRes.innerHTML = `<div class="adm-search-empty">—</div>`;
        } else {
          searchRes.innerHTML = matches.map(m => `
            <button type="button" class="adm-search-item" data-stab="${escHtml(m.tab)}">
              <span>${m.ico}</span>
              <span>${escHtml(m.label)}</span>
              <small>${escHtml(m.cat)}</small>
            </button>`).join('');
          searchRes.querySelectorAll('.adm-search-item').forEach(btn => {
            btn.onclick = () => {
              meta.settingsActiveTab = btn.dataset.stab;
              navSearch.value = '';
              searchRes.style.display = 'none';
              renderSettingsHub(meta);
            };
          });
        }
        searchRes.style.display = 'block';
      };
      navSearch.addEventListener('input', renderSearchDrop);
      navSearch.addEventListener('focus', renderSearchDrop);
      navSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const first = searchRes.querySelector('.adm-search-item');
          if (first) first.click();
        } else if (e.key === 'Escape') {
          navSearch.value = '';
          searchRes.style.display = 'none';
        }
      });
      meta.bodyEl.addEventListener('click', (ev) => {
        if (!ev.target.closest('.adm-search-wrap')) searchRes.style.display = 'none';
      });
    }
  } else if (initialTab) {
    meta.settingsActiveTab = initialTab;
  }
  applyTranslations(meta.el);
  syncAppearanceUI();
  renderSettingsHub(meta);
  renderUserDisplayExtra(meta.bodyEl.querySelector('.settings-display-extra'));
  renderUserDateTimeBox(meta.bodyEl.querySelector('.settings-datetime-box'));
  renderUserDesktopBox(meta.bodyEl.querySelector('.settings-desktop-box'));
  renderDetailedQuotas(meta.bodyEl.querySelector('.settings-quota-details'));
  renderUserWireGuardBox(meta.bodyEl.querySelector('.settings-wg-box'));
  renderUser2faBox(meta.bodyEl.querySelector('.settings-2fa-box'));
  renderUserWebdavBox(meta.bodyEl.querySelector('.settings-webdav-box'));
  return meta;
}

window.addEventListener('isrbox:prefs-changed', () => {
  // Re-render open Explorer & Settings windows live when Date/Time or Display preferences change
  if (typeof windowsRegistry !== 'undefined') {
    windowsRegistry.forEach(m => {
      if (m.type === 'explorer' && typeof renderExplorerWindow === 'function') {
        try { renderExplorerWindow(m); } catch (_) {}
      } else if (m.type === 'settings' && m.bodyEl) {
        try { renderSettingsHub(m); } catch (_) {}
      }
    });
  }
});

window.addEventListener('isrbox:themechange', () => {
  if (typeof windowsRegistry !== 'undefined') {
    windowsRegistry.forEach(m => {
      if (m.type === 'settings' && m.bodyEl && (m.settingsActiveTab || 'overview') === 'overview') {
        try { renderSettingsOverview(m.bodyEl.querySelector('.settings-overview-box')); } catch (_) {}
      }
    });
  }
});

function isTxtFile(name) {
  return /\.txt$/i.test(String(name || ''));
}
const IMG_EXTS = new Set(['jpg','jpeg','png','gif','webp','bmp']);
const THUMB_IMG_EXTS = new Set(['jpg','jpeg','png','gif','webp','bmp','svg','avif','heic','heif','tif','tiff']);
function isImageFile(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return IMG_EXTS.has(ext);
}
function isThumbImageFile(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return THUMB_IMG_EXTS.has(ext);
}
function getFileThumbHtml(share, rel, name, isDir, variant = 'grid', mtimeTs = 0) {
  const fallback = getFileIcon(name, isDir);
  if (isDir || !rel || !isThumbImageFile(name)) return fallback;
  const dim = variant === 'list' ? 120 : (variant === 'desktop' ? 180 : 220);
  const bust = mtimeTs ? `&t=${encodeURIComponent(String(mtimeTs))}` : '';
  const url = `/api/photos.php?thumb=1&share=${encodeURIComponent(share || 'home')}&rel=${encodeURIComponent(rel)}&dim=${dim}${bust}`;
  return `<span class="isr-thumb-wrap isr-thumb-${variant}"><span class="isr-thumb-fallback">${fallback}</span><img class="isr-thumb-img" loading="lazy" decoding="async" draggable="false" src="${escHtml(url)}" alt="" onload="this.classList.add('loaded');var f=this.previousElementSibling;if(f)f.style.display='none';" onerror="this.remove();"></span>`;
}
function isPreviewable(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return ext === 'pdf' || IMG_EXTS.has(ext);
}
function openViewerWindow(share, rel, name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  const isPdf = ext === 'pdf';
  const urlInline = `/?share=${encodeURIComponent(share)}&download_file=${encodeURIComponent(rel)}&inline=1`;
  const urlDl = `/?share=${encodeURIComponent(share)}&download_file=${encodeURIComponent(rel)}`;

  const meta = createOSWindow({
    title: name,
    icon: isPdf ? '📕' : '🖼️',
    width: 920,
    height: 650,
    type: 'viewer',
    singletonKey: 'view_' + share + '::' + rel
  });
  meta.viewerFile = { share: share || 'home', rel: rel || '', name: name || '' };
  saveOpenWindowsSession();
  if (meta.bodyEl.hasChildNodes()) return meta;

  let zoom = 100;
  meta.bodyEl.innerHTML = `
    <div class="np-toolbar">
      <div class="win-cmd-group">
        <strong style="font-size:.84rem;padding:0 6px">${escHtml(name)}</strong>
      </div>
      <div class="win-cmd-group">
        ${isPdf ? `
          <button type="button" class="cmd-btn primary vw-edit-pdf">📕 ${escHtml(t('ctx_pdf'))}</button>
          <div class="cmd-sep"></div>
        ` : `
          <button type="button" class="cmd-btn vw-zout">➖</button>
          <span class="vw-zlbl" style="font-size:.8rem;min-width:44px;text-align:center">100%</span>
          <button type="button" class="cmd-btn vw-zin">➕</button>
          <button type="button" class="cmd-btn vw-zfit">1:1</button>
          <div class="cmd-sep"></div>
          <button type="button" class="cmd-btn primary vw-edit-photo">🎨 ${escHtml(t('ctx_photo'))}</button>
          <button type="button" class="cmd-btn vw-set-wp">🖼️ ${escHtml(t('ctx_set_wp'))}</button>
          <div class="cmd-sep"></div>
        `}
        <a class="cmd-btn" href="${urlInline}" target="_blank" rel="noopener">↗️</a>
        <a class="cmd-btn primary" href="${urlDl}">⬇️</a>
      </div>
    </div>
    <div class="vw-stage" style="flex:1;min-height:0;overflow:auto;background:#111;display:flex;align-items:center;justify-content:center">
      ${isPdf
        ? `<iframe src="${urlInline}" style="width:100%;height:100%;border:none;background:#fff"></iframe>`
        : `<img class="vw-img" src="${urlInline}" alt="${escHtml(name)}" style="max-width:100%;max-height:100%;object-fit:contain;transition:transform .12s">`
      }
    </div>
  `;

  if (isPdf) {
    const editPdfBtn = meta.bodyEl.querySelector('.vw-edit-pdf');
    if (editPdfBtn) editPdfBtn.onclick = () => { if (typeof openPdfEditorWindow === 'function') openPdfEditorWindow(share, rel, name); };
  } else {
    const img = meta.bodyEl.querySelector('.vw-img');
    const lbl = meta.bodyEl.querySelector('.vw-zlbl');
    const applyZoom = () => {
      lbl.textContent = zoom + '%';
      img.style.transform = `scale(${zoom / 100})`;
    };
    meta.bodyEl.querySelector('.vw-zin').onclick = () => { zoom = Math.min(400, zoom + 25); applyZoom(); };
    meta.bodyEl.querySelector('.vw-zout').onclick = () => { zoom = Math.max(25, zoom - 25); applyZoom(); };
    meta.bodyEl.querySelector('.vw-zfit').onclick = () => { zoom = 100; applyZoom(); };
    const editBtn = meta.bodyEl.querySelector('.vw-edit-photo');
    if (editBtn) editBtn.onclick = () => { if (typeof openPhotoEditorWindow === 'function') openPhotoEditorWindow(share, rel, name); };
    const wpBtn = meta.bodyEl.querySelector('.vw-set-wp');
    if (wpBtn) wpBtn.onclick = () => setDesktopWallpaper('custom', urlInline, name);
  }
  return meta;
}
function isTextEditable(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return TEXT_EXTS.has(ext);
}

function showToast(msg, kind = 'ok') {
  const el = document.getElementById('ajax-flash');
  el.className = 'desktop-toast ' + kind;
  const ico = kind === 'ok' ? '✅ ' : (kind === 'warn' ? '⚠️ ' : '❌ ');
  el.textContent = ico + msg;
  el.style.display = 'block';
  clearTimeout(el._timer);
  const durMs = (window.IsrPrefs ? (Number(window.IsrPrefs.get().toastDurationSec) || 4) : 4.5) * 1000;
  el._timer = setTimeout(() => { el.style.display = 'none'; }, durMs);
}

function renderSafeQrSvg(svgStr, altText = 'QR Code') {
  const s = String(svgStr || '').trim();
  if (!s || !/^<svg[\s>]/i.test(s)) return '';
  try {
    const b64 = btoa(unescape(encodeURIComponent(s)));
    return `<img src="data:image/svg+xml;base64,${b64}" alt="${escHtml(altText)}" style="width:100%;height:100%;object-fit:contain;display:block">`;
  } catch (_) {
    return '';
  }
}

/* ==================== NOTEPAD & WIREGUARD HELPERS ==================== */
function triggerOpenNotepadSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  hideContextMenus();
  openNotepadWithFile(meta.explorerState.data.current_share || 'home', selList[0].rel, selList[0].name);
}

function triggerOpenEpubSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  hideContextMenus();
  openEpubEditor(meta.explorerState.data.current_share || 'home', selList[0].rel, selList[0].name);
}

function showWgConfigModal(wgData) {
  document.getElementById('wg-qr-title').textContent = `🔒 WireGuard — ${wgData.username} (${wgData.ip})`;
  const svgBox = document.getElementById('wg-qr-svg');
  const safeImg = renderSafeQrSvg(wgData.qr_svg, 'WireGuard QR');
  if (safeImg) {
    svgBox.innerHTML = safeImg;
    svgBox.style.display = 'inline-flex';
  } else {
    svgBox.style.display = 'none';
  }
  document.getElementById('wg-qr-conf').textContent = wgData.config_text || '';
  document.getElementById('wg-qr-dl').href = `?download_wg=${encodeURIComponent(wgData.username)}`;
  openModal('modal-wg-qr');
}

function copyWgModalConf() {
  const txt = document.getElementById('wg-qr-conf').textContent;
  navigator.clipboard?.writeText(txt).then(() => showToast(t('wg_copied'), 'ok'));
}

/* ==================== UNIFIED ADMIN HUB (AJAX, PERSISTENT WINDOW) ==================== */

async function runAppUpdate(meta) {
  if (!confirm(t('upd_confirm'))) return;
  const busy = meta && meta.bodyEl.querySelector('.admin-busy-bar');
  if (busy) busy.style.display = 'block';
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'do_update');
    const r = await fetch('/', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok) {
      showToast(j.message || t('upd_installed'), 'ok');
      setTimeout(() => window.location.reload(), 2500);
    } else {
      showToast(j.error || t('upd_failed'), 'err');
      if (busy) busy.style.display = 'none';
    }
  } catch (e) {
    showToast(t('upd_restarting'), 'ok');
    setTimeout(() => window.location.reload(), 3000);
  }
}



async function submitAdminAction(payloadObj, triggerBtn) {
  const meta = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  const busy = meta && meta.bodyEl.querySelector('.admin-busy-bar');
  if (busy) busy.style.display = 'block';
  const busyLbl = (typeof CUR_LANG !== 'undefined' && CUR_LANG === 'en')
    ? 'Working…'
    : ((typeof CUR_LANG !== 'undefined' && CUR_LANG === 'es') ? 'Procesando…' : 'Opération en cours…');
  let origHtml = '';
  let origDis = false;
  if (triggerBtn && triggerBtn.tagName === 'BUTTON') {
    origHtml = triggerBtn.innerHTML;
    origDis = !!triggerBtn.disabled;
    triggerBtn.disabled = true;
    triggerBtn.classList.add('adm-btn-loading');
    triggerBtn.innerHTML = `<span class="adm-spinner"></span><span>${busyLbl}</span>`;
  }
  if (typeof window.isrAdmSetBusy === 'function') window.isrAdmSetBusy(true, busyLbl);
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    for (const [k, v] of Object.entries(payloadObj)) {
      if (Array.isArray(v)) {
        v.forEach(item => fd.append(k + '[]', item));
      } else {
        fd.append(k, v);
      }
    }
    const resp = await fetch('/', { method: 'POST', body: fd });
    const rawTxt = await resp.text();
    let res = null;
    try { res = JSON.parse(rawTxt); } catch (_) { res = null; }
    if (!res) {
      showToast(`${t('err_network')} (HTTP ${resp.status})`, 'err');
      if (meta && typeof refreshAdminStatus === 'function') setTimeout(() => refreshAdminStatus(meta, { silent: true }), 2000);
      return;
    }
    if (res.status) adminStatusData = res.status;
    if (res.qc_created_box) window._lastQcCreatedBox = res.qc_created_box;
    if (res.ok) {
      showToast(res.message || 'OK', 'ok');
      if (res.port_changed && res.new_url) {
        const redirMsg = (typeof CUR_LANG !== 'undefined' && CUR_LANG === 'en')
          ? `Port changed — redirecting to ${res.new_url} ...`
          : ((typeof CUR_LANG !== 'undefined' && CUR_LANG === 'es')
            ? `Puerto cambiado — redirigiendo a ${res.new_url} ...`
            : `Port modifié — redirection vers ${res.new_url} ...`);
        showToast(redirMsg, 'ok');
        setTimeout(() => { window.location.href = res.new_url; }, 2400);
        return;
      }
    } else {
      showToast(res.error || 'Error', 'err');
    }
    if (meta) renderAdminHub(meta);
    reloadAllExplorerWindows();
  } catch (e) {
    showToast(t('err_network'), 'err');
    if (meta && typeof refreshAdminStatus === 'function') setTimeout(() => refreshAdminStatus(meta, { silent: true }), 2000);
  } finally {
    if (busy) busy.style.display = 'none';
    if (typeof window.isrAdmSetBusy === 'function') window.isrAdmSetBusy(false);
    if (triggerBtn && triggerBtn.tagName === 'BUTTON' && triggerBtn.isConnected) {
      triggerBtn.classList.remove('adm-btn-loading');
      triggerBtn.innerHTML = origHtml;
      triggerBtn.disabled = origDis;
    }
  }
}

function handleAdminForm(e, formEl) {
  e.preventDefault();
  const payload = {};
  const fd = new FormData(formEl);
  for (const [k, v] of fd.entries()) {
    if (k.endsWith('[]')) {
      const cleanK = k.slice(0, -2);
      if (!payload[cleanK]) payload[cleanK] = [];
      payload[cleanK].push(v);
    } else {
      payload[k] = v;
    }
  }
  const btn = (e && e.submitter) || (formEl && formEl.querySelector('button[type="submit"], button:not([type])')) || null;
  submitAdminAction(payload, btn);
}



function pickDataMountPath(pathStr) {
  const inp = document.getElementById('inp-admin-data-dir');
  if (inp) { inp.value = pathStr; inp.focus(); }
}
function pickBackupMountPath(pathStr) {
  const inp = document.getElementById('inp-admin-backup-dir');
  if (inp) { inp.value = pathStr; inp.focus(); }
}
function openExplorerWindow(initialShare = 'home', initialPath = '', initialTitle = null, useInitialCache = false) {
  const title = initialTitle || (initialPath ? initialPath.split('/').pop() : (initialShare === 'public' ? 'Public' : `Home (${CUR_USER})`));
  const meta = createOSWindow({
    title: `${t('desk_explorer')} — ${title}`,
    icon: '📁',
    width: 960,
    height: 610,
    type: 'explorer',
    singletonKey: 'app_explorer'
  });

  // Strictly ONE Explorer window per user: if already open, switch to existing tab or open a new tab inside it
  if (meta.explorerState && meta.bodyEl.hasChildNodes()) {
    const st = meta.explorerState;
    const reqShare = initialShare || 'home';
    const reqPath = initialPath || '';
    const existingTab = st.tabs.find(tb => tb.share === reqShare && (tb.path || '') === reqPath);
    if (existingTab) {
      if (st.activeTabId !== existingTab.id) {
        st.activeTabId = existingTab.id;
        navigateExplorerWindowTab(meta, existingTab.id, existingTab.share, existingTab.path);
      }
    } else {
      const newTabId = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      st.tabs.push({ id: newTabId, share: reqShare, path: reqPath, title });
      st.activeTabId = newTabId;
      navigateExplorerWindowTab(meta, newTabId, reqShare, reqPath);
    }
    return meta;
  }

  const tpl = document.getElementById('tpl-explorer-body');
  meta.bodyEl.appendChild(tpl.content.cloneNode(true));
  applyTranslations(meta.el);

  const firstTabId = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  const state = {
    tabs: [{ id: firstTabId, share: initialShare, path: initialPath, title }],
    activeTabId: firstTabId,
    data: useInitialCache ? INITIAL_FDATA : { current_share: initialShare, rel_path: initialPath, entries: [] },
    renderedEntries: [],
    selectedRels: new Set(),
    lastSelectedIndex: -1,
    sortField: localStorage.getItem('win_explorer_sort_field') || 'name',
    sortDir: localStorage.getItem('win_explorer_sort_dir') || 'asc',
    viewMode: localStorage.getItem('win_explorer_view') || 'list',
    treeExpanded: new Set([`${initialShare || 'home'}::`]),
    treeCache: new Map(),
    treeLoading: new Set()
  };
  meta.explorerState = state;

  bindExplorerWindowEvents(meta);
  setWindowExplorerView(meta, state.viewMode);

  if (useInitialCache) renderExplorerWindow(meta, INITIAL_FDATA);
  else navigateExplorerWindowTab(meta, firstTabId, initialShare, initialPath);
  return meta;
}

function bindExplorerWindowEvents(meta) {
  const b = meta.bodyEl;
  const st = meta.explorerState;

  b.querySelector('.new-tab-btn').onclick = () => {
    const tid = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    st.tabs.push({ id: tid, share: 'home', path: '', title: `Home (${CUR_USER})` });
    st.activeTabId = tid;
    navigateExplorerWindowTab(meta, tid, 'home', '');
  };

  b.querySelector('.act-mkdir').onclick = () => { focusOSWindow(meta.id); openModal('modal-mkdir'); };
  b.querySelector('.act-up-files').onclick = () => { pickerTargetWinId = meta.id; document.getElementById('picker-files').click(); };
  b.querySelector('.act-up-folder').onclick = () => { pickerTargetWinId = meta.id; document.getElementById('picker-folder').click(); };
  b.querySelector('.act-cut').onclick = () => { focusOSWindow(meta.id); triggerClipboard('cut'); };
  b.querySelector('.act-copy').onclick = () => { focusOSWindow(meta.id); triggerClipboard('copy'); };
  b.querySelector('.act-paste').onclick = () => { focusOSWindow(meta.id); triggerPaste(); };
  b.querySelector('.act-rename').onclick = () => { focusOSWindow(meta.id); triggerRenameSelected(); };
  b.querySelector('.act-pin').onclick = () => { focusOSWindow(meta.id); triggerPinSelected(); };
  b.querySelector('.act-download').onclick = () => { focusOSWindow(meta.id); triggerDownloadSelected(); };
  b.querySelector('.act-delete').onclick = () => { focusOSWindow(meta.id); triggerDeleteSelected(); };

  b.querySelector('.act-sel-all').onclick = () => { focusOSWindow(meta.id); selectAllItemsInWindow(meta); };
  b.querySelector('.act-view-list').onclick = () => setWindowExplorerView(meta, 'list');
  b.querySelector('.act-view-grid').onclick = () => setWindowExplorerView(meta, 'grid');
  b.querySelector('.act-reload').onclick = () => reloadExplorerWindow(meta);

  b.querySelector('.act-nav-up').onclick = () => {
    const rel = st.data.rel_path || '';
    if (!rel) return;
    const parts = rel.split('/');
    parts.pop();
    navigateExplorerWindowTab(meta, st.activeTabId, st.data.current_share, parts.join('/'));
  };

  b.querySelector('.filter-input').oninput = (e) => {
    const term = e.target.value.trim().toLowerCase();
    b.querySelectorAll('.explorer-item').forEach(el => {
      el.style.display = el.dataset.name.toLowerCase().includes(term) ? '' : 'none';
    });
  };

  b.querySelector('.chk-select-all').onchange = (e) => {
    if (e.target.checked) selectAllItemsInWindow(meta);
    else clearSelectionInWindow(meta);
  };

  b.querySelectorAll('th.sortable').forEach(th => {
    th.onclick = () => {
      const f = th.dataset.sort;
      if (st.sortField === f) st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
      else { st.sortField = f; st.sortDir = (f === 'mtime' || f === 'size') ? 'desc' : 'asc'; }
      localStorage.setItem('win_explorer_sort_field', st.sortField);
      localStorage.setItem('win_explorer_sort_dir', st.sortDir);
      renderExplorerWindow(meta, st.data);
    };
  });

  const mainArea = b.querySelector('.explorer-dropzone');
  mainArea.oncontextmenu = (e) => {
    if (e.target.closest('.explorer-item')) return;
    e.preventDefault();
    focusOSWindow(meta.id);
    clearSelectionInWindow(meta);
    const menu = document.getElementById('win-bg-ctx-menu');
    const cb = getClipboard();
    const hasCb = cb && cb.items && cb.items.length > 0;
    const bgPaste = document.getElementById('bg-ctx-paste');
    bgPaste.style.opacity = hasCb ? '1' : '0.4';
    bgPaste.style.pointerEvents = hasCb ? 'auto' : 'none';
    menu.style.display = 'block';
    menu.style.left = Math.min(e.clientX, window.innerWidth - 260) + 'px';
    menu.style.top = Math.min(e.clientY, window.innerHeight - 170) + 'px';
  };

  bindInternalDropTarget(mainArea, () => ({
    dstShare: st.data.current_share || 'home',
    dstRel: st.data.rel_path || ''
  }));

  let dragCounter = 0;
  mainArea.addEventListener('dragenter', (e) => {
    if (internalDragItems) return;
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    dragCounter++;
    mainArea.classList.add('drag-over');
  });
  mainArea.addEventListener('dragover', (e) => {
    if (internalDragItems) return;
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
  });
  mainArea.addEventListener('dragleave', (e) => {
    if (internalDragItems) return;
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) { dragCounter = 0; mainArea.classList.remove('drag-over'); }
  });
  mainArea.addEventListener('drop', async (e) => {
    if (internalDragItems) return;
    e.preventDefault();
    dragCounter = 0;
    mainArea.classList.remove('drag-over');
    focusOSWindow(meta.id);

    const items = e.dataTransfer?.items;
    const queue = [];
    if (items && items.length > 0 && items[0].webkitGetAsEntry) {
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry();
        if (entry) await traverseEntry(entry, '', queue);
      }
    } else if (e.dataTransfer?.files) {
      for (const f of e.dataTransfer.files) queue.push({ file: f, relPath: f.name });
    }
    if (queue.length > 0) await uploadQueueToWindow(meta, queue);
  });

  const scrollArea = b.querySelector('.files-scroll-area');
  const lasso = document.getElementById('lasso-box');
  let isLasso = false, sx = 0, sy = 0, initSel = new Set();

  scrollArea.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.explorer-item') || e.target.closest('th') || e.target.closest('input') || e.target.closest('a')) return;
    hideContextMenus();
    isLasso = true;
    sx = e.clientX;
    sy = e.clientY;
    if (e.ctrlKey || e.metaKey) initSel = new Set(st.selectedRels);
    else { st.selectedRels.clear(); initSel = new Set(); syncWindowSelectionUI(meta); }

    lasso.style.left = sx + 'px';
    lasso.style.top = sy + 'px';
    lasso.style.width = '0px';
    lasso.style.height = '0px';
    lasso.style.display = 'block';
  });

  const onLassoMove = (e) => {
    if (!isLasso) return;
    const left = Math.min(sx, e.clientX);
    const top = Math.min(sy, e.clientY);
    const width = Math.abs(e.clientX - sx);
    const height = Math.abs(e.clientY - sy);
    lasso.style.left = left + 'px';
    lasso.style.top = top + 'px';
    lasso.style.width = width + 'px';
    lasso.style.height = height + 'px';
    if (width < 4 && height < 4) return;

    const nextSel = new Set(initSel);
    const isGrid = b.querySelector('.view-grid').classList.contains('active');
    const selector = isGrid ? '.view-grid .explorer-item' : '.explorer-tbody .explorer-item';
    b.querySelectorAll(selector).forEach(el => {
      if (el.style.display === 'none') return;
      const r = el.getBoundingClientRect();
      if (!(r.right < left || r.left > left + width || r.bottom < top || r.top > top + height)) {
        nextSel.add(el.dataset.rel);
      }
    });
    st.selectedRels = nextSel;
    syncWindowSelectionUI(meta);
  };
  const onLassoUp = () => {
    if (isLasso) { isLasso = false; lasso.style.display = 'none'; }
  };
  window.addEventListener('mousemove', onLassoMove);
  window.addEventListener('mouseup', onLassoUp);
  meta.cleanups.push(() => {
    window.removeEventListener('mousemove', onLassoMove);
    window.removeEventListener('mouseup', onLassoUp);
  });
}

function renderExplorerTabsInWindow(meta) {
  const st = meta.explorerState;
  const strip = meta.bodyEl.querySelector('.exp-tabs-strip');
  strip.innerHTML = '';

  st.tabs.forEach((tab, idx) => {
    const btn = document.createElement('div');
    btn.className = 'win-tab' + (tab.id === st.activeTabId ? ' active' : '');
    btn.title = tab.title;
    btn.onclick = () => {
      st.activeTabId = tab.id;
      navigateExplorerWindowTab(meta, tab.id, tab.share, tab.path);
    };

    const lbl = document.createElement('span');
    lbl.className = 'win-tab-title';
    lbl.textContent = '📁 ' + tab.title;
    btn.appendChild(lbl);

    if (st.tabs.length > 1) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'tab-close-btn';
      closeBtn.textContent = '×';
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        st.tabs.splice(idx, 1);
        if (st.activeTabId === tab.id) {
          const nxt = st.tabs[Math.max(0, idx - 1)];
          st.activeTabId = nxt.id;
          navigateExplorerWindowTab(meta, nxt.id, nxt.share, nxt.path);
        } else {
          renderExplorerTabsInWindow(meta);
        }
      };
      btn.appendChild(closeBtn);
    }
    strip.appendChild(btn);
  });
}

async function navigateExplorerWindowTab(meta, tabId, share, path) {
  try {
    const resp = await fetch(`/?ajax_list=1&share=${encodeURIComponent(share)}&path=${encodeURIComponent(path)}`);
    const res = await resp.json();
    if (!res.ok) { showAjaxError(res.error || 'Error'); return; }
    const st = meta.explorerState;
    const tab = st.tabs.find(t => t.id === tabId);
    const shortTitle = res.rel_path ? res.rel_path.split('/').pop() : res.current_label;
    if (tab) {
      tab.share = res.current_share;
      tab.path = res.rel_path;
      tab.title = shortTitle;
    }
    if (tabId === st.activeTabId) {
      st.data = res;
      meta.titleEl.textContent = `${t('desk_explorer')} — ${shortTitle}`;
      meta.taskLabelEl.textContent = `${t('desk_explorer')} — ${shortTitle}`;
      renderExplorerTabsInWindow(meta);
      renderExplorerWindow(meta, res);
      saveOpenWindowsSession();
    }
  } catch (e) {
    showAjaxError('Network error');
  }
}

function getSidebarFolderIcon(name) {
  const n = String(name || '').toLowerCase();
  if (n === 'pictures' || n === 'images') return '🖼️';
  if (n === 'documents') return '📄';
  if (n === 'musique' || n === 'music') return '🎵';
  if (n === 'videos' || n === 'vidéos') return '🎬';
  if (n === 'downloads' || n === 'téléchargements') return '⬇️';
  return '📁';
}

function getTreeNodeKey(share, rel) {
  return `${share || 'home'}::${rel || ''}`;
}

async function fetchSidebarTreeChildren(meta, share, rel, force = false) {
  const st = meta.explorerState;
  if (!st) return;
  const key = getTreeNodeKey(share, rel);
  if (!force && st.treeCache.has(key)) return;
  if (st.treeLoading.has(key)) return;
  st.treeLoading.add(key);
  renderSidebarTreeInWindow(meta);
  try {
    const resp = await fetch(`/?ajax_list=1&share=${encodeURIComponent(share)}&path=${encodeURIComponent(rel || '')}`);
    const res = await resp.json();
    if (res && res.ok) {
      const dirs = (res.entries || [])
        .filter(e => e.is_dir)
        .map(e => ({ name: e.name, rel: e.rel }))
        .sort((a, b) => a.name.localeCompare(b.name, currentLang, { numeric: true, sensitivity: 'base' }));
      st.treeCache.set(key, dirs);
    }
  } catch (e) {
    // Keep silent if offline or canceled
  } finally {
    st.treeLoading.delete(key);
    renderSidebarTreeInWindow(meta);
  }
}

function renderSidebarTreeInWindow(meta) {
  const st = meta.explorerState;
  if (!st || !meta.bodyEl) return;
  const sb = meta.bodyEl.querySelector('.shares-sidebar-list');
  if (!sb) return;
  const fdata = st.data || {};
  const curShare = fdata.current_share || 'home';
  const curRel = fdata.rel_path || '';
  const shares = fdata.shares || [];
  sb.innerHTML = '';

  const buildBranch = (shareKey, rel, label, icon, depth) => {
    const key = getTreeNodeKey(shareKey, rel);
    const isExpanded = st.treeExpanded.has(key);
    const isLoading = st.treeLoading.has(key);
    const cached = st.treeCache.has(key) ? st.treeCache.get(key) : null;
    const isEmptyKnown = Array.isArray(cached) && cached.length === 0;
    const isAct = curShare === shareKey && curRel === (rel || '');

    const branch = document.createElement('div');
    branch.className = 'tree-branch';

    const row = document.createElement('div');
    row.className = 'tree-row' + (isAct ? ' active' : '');

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'tree-toggle' + (isLoading ? ' is-loading' : (isEmptyKnown ? ' is-empty' : ''));
    toggleBtn.textContent = isLoading ? '…' : (isExpanded ? '▾' : '▸');
    toggleBtn.title = isExpanded ? '−' : '+';
    toggleBtn.onclick = (e) => {
      e.stopPropagation();
      if (isEmptyKnown && !isExpanded) return;
      if (st.treeExpanded.has(key)) {
        st.treeExpanded.delete(key);
        renderSidebarTreeInWindow(meta);
      } else {
        st.treeExpanded.add(key);
        renderSidebarTreeInWindow(meta);
        if (!st.treeCache.has(key)) fetchSidebarTreeChildren(meta, shareKey, rel);
      }
    };

    const lblWrap = document.createElement('div');
    lblWrap.className = 'tree-label-wrap';
    lblWrap.innerHTML = `<span>${icon}</span><span class="tree-label-txt">${escHtml(label)}</span>`;

    row.appendChild(toggleBtn);
    row.appendChild(lblWrap);

    row.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, shareKey, rel || '');
    row.ondblclick = (e) => {
      e.stopPropagation();
      toggleBtn.click();
    };
    row.onauxclick = (e) => {
      if (e.button === 1) {
        e.preventDefault();
        openExplorerWindow(shareKey, rel || '', label);
      }
    };
    bindInternalDropTarget(row, () => ({ dstShare: shareKey, dstRel: rel || '' }));
    branch.appendChild(row);

    if (isExpanded && depth < 12) {
      if (Array.isArray(cached)) {
        if (cached.length > 0) {
          const childrenBox = document.createElement('div');
          childrenBox.className = 'tree-children';
          cached.forEach(dir => {
            const subIco = (shareKey === 'home' && !rel) ? getSidebarFolderIcon(dir.name) : '📁';
            childrenBox.appendChild(buildBranch(shareKey, dir.rel, dir.name, subIco, depth + 1));
          });
          branch.appendChild(childrenBox);
        }
      } else if (!isLoading) {
        fetchSidebarTreeChildren(meta, shareKey, rel);
      }
    }
    return branch;
  };

  shares.forEach(sh => {
    const ico = sh.key === 'home' ? '🏠' : (sh.key === 'public' ? '🌐' : '👥');
    sb.appendChild(buildBranch(sh.key, '', sh.label, ico, 0));
  });
}

function reloadExplorerWindow(meta) {
  const st = meta.explorerState;
  if (st.treeCache) st.treeCache.clear();
  const tab = st.tabs.find(t => t.id === st.activeTabId) || st.tabs[0];
  navigateExplorerWindowTab(meta, tab.id, tab.share, tab.path);
  if (st.treeExpanded) {
    st.treeExpanded.forEach(key => {
      const idx = key.indexOf('::');
      if (idx === -1) return;
      const sh = key.slice(0, idx);
      const rp = key.slice(idx + 2);
      if (!(sh === tab.share && rp === (tab.path || ''))) {
        fetchSidebarTreeChildren(meta, sh, rp, true);
      }
    });
  }
}

function reloadAllExplorerWindows() {
  windowsRegistry.forEach(m => { if (m.type === 'explorer') reloadExplorerWindow(m); });
}

function renderExplorerWindow(meta, fdata) {
  const st = meta.explorerState;
  const b = meta.bodyEl;
  st.selectedRels.clear();
  st.lastSelectedIndex = -1;
  b.querySelector('.filter-input').value = '';
  applyTranslations(b);

  const curShare = fdata.current_share || 'home';
  const relPath = fdata.rel_path || '';

  ['name', 'owner', 'mtime', 'type', 'size'].forEach(col => {
    const th = b.querySelector(`th[data-sort="${col}"]`);
    const ind = b.querySelector(`.sort-ind-${col}`);
    if (!th || !ind) return;
    if (col === st.sortField) {
      th.classList.add('sort-active');
      ind.textContent = st.sortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sort-active');
      ind.textContent = '';
    }
  });

  const mult = st.sortDir === 'asc' ? 1 : -1;
  const entries = [...(fdata.entries || [])].sort((a, bItem) => {
    if (a.is_dir !== bItem.is_dir) return a.is_dir ? -1 : 1;
    let cmp = 0;
    if (st.sortField === 'name') cmp = a.name.localeCompare(bItem.name, currentLang, { numeric: true, sensitivity: 'base' });
    else if (st.sortField === 'owner') cmp = (a.owner || '').localeCompare(bItem.owner || '', currentLang, { sensitivity: 'base' });
    else if (st.sortField === 'mtime') cmp = (a.mtime_ts || 0) - (bItem.mtime_ts || 0);
    else if (st.sortField === 'type') cmp = (a.ext || '').localeCompare(bItem.ext || '', currentLang, { sensitivity: 'base' });
    else if (st.sortField === 'size') cmp = (a.size || 0) - (bItem.size || 0);
    return cmp * mult;
  });
  st.renderedEntries = entries;

  b.querySelector('.drop-target-label').textContent = `→ ${fdata.current_label}${relPath ? '/' + relPath : ''}`;
  b.querySelector('.act-nav-up').disabled = !relPath;

  const addr = b.querySelector('.address-box');
  addr.innerHTML = '<span>💻</span>';
  const hostLink = document.createElement('a');
  hostLink.textContent = HOSTNAME;
  hostLink.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, '');
  bindInternalDropTarget(hostLink, () => ({ dstShare: curShare, dstRel: '' }));
  addr.appendChild(hostLink);

  addr.insertAdjacentHTML('beforeend', '<span style="color:var(--win-muted)">›</span>');
  const rootLink = document.createElement('a');
  rootLink.innerHTML = `<strong>${escHtml(fdata.current_label || curShare)}</strong>`;
  rootLink.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, '');
  bindInternalDropTarget(rootLink, () => ({ dstShare: curShare, dstRel: '' }));
  addr.appendChild(rootLink);

  let acc = '';
  relPath.split('/').filter(Boolean).forEach(part => {
    acc = acc ? `${acc}/${part}` : part;
    const targetRel = acc;
    addr.insertAdjacentHTML('beforeend', '<span style="color:var(--win-muted)">›</span>');
    const segLink = document.createElement('a');
    segLink.textContent = part;
    segLink.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, targetRel);
    bindInternalDropTarget(segLink, () => ({ dstShare: curShare, dstRel: targetRel }));
    addr.appendChild(segLink);
  });

  // Update tree cache directly from loaded entries & auto-expand active path ancestors
  const curDirs = (fdata.entries || [])
    .filter(e => e.is_dir)
    .map(e => ({ name: e.name, rel: e.rel }))
    .sort((a, bItem) => a.name.localeCompare(bItem.name, currentLang, { numeric: true, sensitivity: 'base' }));
  st.treeCache.set(getTreeNodeKey(curShare, relPath), curDirs);
  if (relPath) {
    st.treeExpanded.add(getTreeNodeKey(curShare, ''));
    let anc = '';
    const parts = relPath.split('/').filter(Boolean);
    for (let i = 0; i < parts.length - 1; i++) {
      anc = anc ? `${anc}/${parts[i]}` : parts[i];
      st.treeExpanded.add(getTreeNodeKey(curShare, anc));
    }
  }
  renderSidebarTreeInWindow(meta);

  renderQuickAccessInWindow(meta);

  const uUsedKb = (fdata.user_quota && fdata.user_quota.used_kb) || 0;
  const uHardKb = (fdata.user_quota && fdata.user_quota.hard_kb) || 0;
  const uUsedGb = (uUsedKb / 1048576).toFixed(2);
  const qTextEl = b.querySelector('.sidebar-quota-text');
  const qBarEl = b.querySelector('.sidebar-quota-bar');
  const qFillEl = b.querySelector('.sidebar-quota-fill');
  if (uHardKb > 0) {
    const uHardGb = Math.round(uHardKb / 1048576);
    const pct = Math.min(100, Math.round((uUsedKb / uHardKb) * 100));
    qTextEl.textContent = `${uUsedGb} / ${uHardGb} GB (${pct}%)`;
    qBarEl.style.display = 'block';
    qBarEl.className = 'bar sidebar-quota-bar ' + (pct >= 95 ? 'crit' : (pct >= 80 ? 'warn' : ''));
    qFillEl.style.width = pct + '%';
  } else {
    qTextEl.textContent = `${uUsedGb} GB / ${t('unlimited')}`;
    qBarEl.style.display = 'none';
  }

  const tbody = b.querySelector('.explorer-tbody');
  const grid = b.querySelector('.view-grid');
  const isGridView = st.viewMode === 'grid';
  tbody.innerHTML = '';
  grid.innerHTML = '';

  if (!isGridView && relPath) {
    const pParts = relPath.split('/');
    pParts.pop();
    const pRel = pParts.join('/');
    const trUp = document.createElement('tr');
    trUp.className = 'file-row';
    trUp.innerHTML = `<td></td><td colspan="5"><div class="item-name-cell"><span>⬆️</span><a>${escHtml(t('parent_dir'))}</a></div></td>`;
    const goUp = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, pRel);
    trUp.ondblclick = goUp;
    trUp.querySelector('a').onclick = (e) => { e.stopPropagation(); goUp(); };
    bindInternalDropTarget(trUp, () => ({ dstShare: curShare, dstRel: pRel }));
    tbody.appendChild(trUp);
  }

  const showHidden = !window.IsrPrefs || window.IsrPrefs.get().showHiddenFiles !== false;
  const frag = document.createDocumentFragment();
  entries.forEach((ent, idx) => {
    if (!showHidden && String(ent.name || '').startsWith('.')) return;
    const ico = getFileThumbHtml(curShare, ent.rel, ent.name, ent.is_dir, isGridView ? 'grid' : 'list', ent.mtime_ts || 0);
    const sizeLabel = ent.is_dir ? '—' : formatBytes(ent.size);
    const mtimeSrc = ent.mtime_ts || ent.mtime;
    const mtimeDisp = (typeof fmtUserSmartDate === 'function' && mtimeSrc) ? fmtUserSmartDate(mtimeSrc) : (ent.mtime || '');
    const mtimeFull = (typeof fmtUserDateTime === 'function' && mtimeSrc) ? fmtUserDateTime(mtimeSrc) : (ent.mtime || '');

    if (!isGridView) {
      const typeLabel = ent.is_dir ? t('dir_type') : `${t('file_type')} ${ent.ext}`;
      const tr = document.createElement('tr');
      tr.className = 'file-row explorer-item';
      tr.dataset.idx = idx;
      tr.dataset.rel = ent.rel;
      tr.dataset.name = ent.name;
      tr.dataset.isdir = ent.is_dir ? '1' : '0';

      tr.innerHTML = `
        <td style="text-align:center"><input type="checkbox" class="row-chk"></td>
        <td><div class="item-name-cell"><span>${ico}</span><a>${escHtml(ent.name)}</a></div></td>
        <td style="color:var(--win-muted)">👤 ${escHtml(ent.owner || '-')}</td>
        <td style="color:var(--win-muted)" title="${escHtml(mtimeFull)}">${escHtml(mtimeDisp)}</td>
        <td style="color:var(--win-muted)">${escHtml(typeLabel)}</td>
        <td style="color:var(--win-muted)">${escHtml(sizeLabel)}</td>
      `;
      bindItemRowEvents(meta, tr, ent, idx);
      frag.appendChild(tr);
    } else {
      const card = document.createElement('div');
      card.className = 'grid-card explorer-item';
      card.dataset.idx = idx;
      card.dataset.rel = ent.rel;
      card.dataset.name = ent.name;
      card.dataset.isdir = ent.is_dir ? '1' : '0';
      card.title = `${ent.name}\n${t('col_owner')}: ${ent.owner}\n${mtimeFull}\n${t('col_size')}: ${sizeLabel}`;
      card.innerHTML = `<div class="big-ico">${ico}</div><div class="grid-lbl">${escHtml(ent.name)}</div>`;
      bindItemRowEvents(meta, card, ent, idx);
      frag.appendChild(card);
    }
  });
  (isGridView ? grid : tbody).appendChild(frag);

  if (!entries.length && !relPath) {
    if (!isGridView) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--win-muted);padding:34px">${escHtml(t('empty_dir'))}</td></tr>`;
    } else {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--win-muted);padding:34px">${escHtml(t('empty_dir'))}</div>`;
    }
  }

  syncWindowSelectionUI(meta);
}

function bindItemRowEvents(meta, el, ent, idx) {
  const st = meta.explorerState;
  const curShare = st.data.current_share || 'home';
  const chk = el.querySelector('.row-chk');
  const link = el.querySelector('a');

  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    focusOSWindow(meta.id);
    if (!st.selectedRels.has(ent.rel)) {
      st.selectedRels.clear();
      st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
      syncWindowSelectionUI(meta);
    }
    const items = getWindowSelectedList(meta);
    internalDragItems = {
      srcWinId: meta.id,
      srcShare: curShare,
      items
    };
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', JSON.stringify(internalDragItems));
  });
  el.addEventListener('dragend', () => {
    internalDragItems = null;
    document.querySelectorAll('.internal-drop-target').forEach(x => x.classList.remove('internal-drop-target'));
    document.getElementById('desktop-area').classList.remove('desktop-drop-active');
  });

  if (ent.is_dir) {
    bindInternalDropTarget(el, () => ({
      dstShare: curShare,
      dstRel: ent.rel
    }));
  }

  const openAction = () => {
    if (ent.is_dir) navigateExplorerWindowTab(meta, st.activeTabId, curShare, ent.rel);
    else if (window.isArchiveFile && window.isArchiveFile(ent.name) && typeof openArchiveWindow === 'function') openArchiveWindow(curShare, ent.rel, ent.name);
    else if (window.isOfficeFile && window.isOfficeFile(ent.name) && typeof openOfficeWindow === 'function') openOfficeWindow(curShare, ent.rel, ent.name);
    else if (window.isEpubFile && window.isEpubFile(ent.name)) openEpubEditor(curShare, ent.rel, ent.name);
    else if (isTxtFile(ent.name)) openNotepadWithFile(curShare, ent.rel, ent.name);
    else if (isPreviewable(ent.name)) openViewerWindow(curShare, ent.rel, ent.name);
    else window.location.href = `/?share=${encodeURIComponent(curShare)}&download_file=${encodeURIComponent(ent.rel)}`;
  };

  if (link) {
    link.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openAction(); };
    link.onauxclick = (e) => {
      if (e.button === 1 && ent.is_dir) { e.preventDefault(); openExplorerWindow(curShare, ent.rel, ent.name); }
    };
  }

  if (chk) {
    chk.onclick = (e) => {
      e.stopPropagation();
      focusOSWindow(meta.id);
      if (chk.checked) st.selectedRels.add(ent.rel);
      else st.selectedRels.delete(ent.rel);
      st.lastSelectedIndex = idx;
      syncWindowSelectionUI(meta);
    };
  }

  el.onclick = (e) => {
    if (e.target.closest('a') || e.target.closest('input')) return;
    focusOSWindow(meta.id);
    if (e.shiftKey && st.lastSelectedIndex >= 0) {
      const start = Math.min(st.lastSelectedIndex, idx);
      const end = Math.max(st.lastSelectedIndex, idx);
      if (!e.ctrlKey && !e.metaKey) st.selectedRels.clear();
      for (let i = start; i <= end; i++) {
        if (st.renderedEntries[i]) st.selectedRels.add(st.renderedEntries[i].rel);
      }
    } else if (e.ctrlKey || e.metaKey) {
      if (st.selectedRels.has(ent.rel)) st.selectedRels.delete(ent.rel);
      else st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
    } else {
      st.selectedRels.clear();
      st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
    }
    syncWindowSelectionUI(meta);
  };

  el.ondblclick = (e) => {
    if (e.target.closest('input')) return;
    openAction();
  };

  el.oncontextmenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    focusOSWindow(meta.id);
    if (!st.selectedRels.has(ent.rel)) {
      st.selectedRels.clear();
      st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
      syncWindowSelectionUI(meta);
    }
    showItemContextMenu(e.clientX, e.clientY, meta);
  };
}

function bindInternalDropTarget(el, getTargetFn) {
  el.addEventListener('dragover', (e) => {
    if (!internalDragItems) return;
    const tgt = getTargetFn();
    if (internalDragItems.srcShare === tgt.dstShare) {
      const invalid = internalDragItems.items.some(it =>
        it.rel === tgt.dstRel || (it.is_dir && tgt.dstRel.startsWith(it.rel + '/'))
      );
      if (invalid) return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
    el.classList.add('internal-drop-target');
  });

  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('internal-drop-target');
  });

  el.addEventListener('drop', async (e) => {
    el.classList.remove('internal-drop-target');
    if (!internalDragItems) return;
    e.preventDefault();
    e.stopPropagation();

    const dragData = internalDragItems;
    internalDragItems = null;
    const tgt = getTargetFn();
    const opMode = e.ctrlKey ? 'copy' : 'cut';

    if (dragData.srcShare === tgt.dstShare) {
      const sameDir = dragData.items.every(it => {
        const parent = it.rel.includes('/') ? it.rel.slice(0, it.rel.lastIndexOf('/')) : '';
        return parent === tgt.dstRel;
      });
      if (sameDir && opMode === 'cut') return;
    }

    for (const item of dragData.items) {
      const res = await postExplorerAction({
        action: 'ajax_paste',
        cb_mode: opMode,
        src_share: dragData.srcShare,
        src_rel: item.rel,
        dst_share: tgt.dstShare,
        dst_path: tgt.dstRel
      });
      if (!res.ok) { showAjaxError(res.error || 'Error'); break; }
    }
    reloadAllExplorerWindows();
  });
}

function getWindowSelectedList(meta) {
  const st = meta.explorerState;
  return (st.renderedEntries || []).filter(e => st.selectedRels.has(e.rel));
}

function syncWindowSelectionUI(meta) {
  const st = meta.explorerState;
  const b = meta.bodyEl;
  const cb = getClipboard();
  const hasCb = cb && cb.items && cb.items.length > 0;
  const curShare = st.data.current_share || 'home';
  const cutSet = new Set((cb && cb.mode === 'cut' && cb.share === curShare) ? cb.items.map(i => i.rel) : []);

  b.querySelectorAll('.explorer-item').forEach(el => {
    const rel = el.dataset.rel;
    const isSel = st.selectedRels.has(rel);
    el.classList.toggle('selected', isSel);
    el.classList.toggle('cut-ghost', cutSet.has(rel));
    const chk = el.querySelector('.row-chk');
    if (chk) chk.checked = isSel;
  });

  const selList = getWindowSelectedList(meta);
  const count = selList.length;
  const totalCount = (st.renderedEntries || []).length;

  const chkAll = b.querySelector('.chk-select-all');
  if (chkAll) {
    chkAll.checked = totalCount > 0 && count === totalCount;
    chkAll.indeterminate = count > 0 && count < totalCount;
  }

  b.querySelector('.act-cut').disabled = count === 0;
  b.querySelector('.act-copy').disabled = count === 0;
  b.querySelector('.act-delete').disabled = count === 0;
  b.querySelector('.act-rename').disabled = count !== 1;
  b.querySelector('.act-download').disabled = !(count === 1 && !selList[0].is_dir);
  b.querySelector('.act-pin').disabled = !selList.some(x => x.is_dir);

  const btnPaste = b.querySelector('.act-paste');
  btnPaste.disabled = !hasCb;
  btnPaste.classList.toggle('paste-ready', hasCb);

  let statusTxt = `${totalCount} ${t('items_cnt')}`;
  if (count > 0) {
    const filesOnly = selList.filter(x => !x.is_dir);
    const bytesSum = filesOnly.reduce((acc, x) => acc + (x.size || 0), 0);
    statusTxt += `  |  ${count} ${count > 1 ? t('selected_many') : t('selected_one')}`;
    if (bytesSum > 0) statusTxt += ` (${formatBytes(bytesSum)})`;
  }
  b.querySelector('.status-count').textContent = statusTxt;
  b.querySelector('.clipboard-status').textContent = hasCb
    ? `📋 ${cb.items.length} (${cb.mode === 'cut' ? t('cmd_cut') : t('cmd_copy')})`
    : t('hint_bar');
}

function selectAllItemsInWindow(meta) {
  const st = meta.explorerState;
  (st.renderedEntries || []).forEach(e => st.selectedRels.add(e.rel));
  syncWindowSelectionUI(meta);
}

function selectAllItems() {
  const meta = getActiveExplorerMeta();
  if (meta) selectAllItemsInWindow(meta);
}

function clearSelectionInWindow(meta) {
  meta.explorerState.selectedRels.clear();
  meta.explorerState.lastSelectedIndex = -1;
  syncWindowSelectionUI(meta);
}

function setWindowExplorerView(meta, mode) {
  const changed = meta.explorerState.viewMode !== mode;
  meta.explorerState.viewMode = mode;
  localStorage.setItem('win_explorer_view', mode);
  const b = meta.bodyEl;
  const isGrid = mode === 'grid';
  b.querySelector('.view-list').style.display = isGrid ? 'none' : 'block';
  b.querySelector('.view-grid').classList.toggle('active', isGrid);
  b.querySelector('.act-view-list').classList.toggle('active-toggle', !isGrid);
  b.querySelector('.act-view-grid').classList.toggle('active-toggle', isGrid);
  if (changed && meta.explorerState.data && meta.explorerState.data.entries) {
    renderExplorerWindow(meta, meta.explorerState.data);
  }
}

function reloadActiveExplorer() {
  const meta = getActiveExplorerMeta();
  if (meta) reloadExplorerWindow(meta);
}

function getQuickAccess() {
  try { return JSON.parse(localStorage.getItem(QA_STORAGE_KEY) || '[]'); }
  catch (e) { return []; }
}
function saveQuickAccess(list) {
  localStorage.setItem(QA_STORAGE_KEY, JSON.stringify(list));
  windowsRegistry.forEach(m => { if (m.type === 'explorer') renderQuickAccessInWindow(m); });
}
function renderQuickAccessInWindow(meta) {
  const st = meta.explorerState;
  const b = meta.bodyEl;
  const list = getQuickAccess();
  const sec = b.querySelector('.quick-access-section');
  const box = b.querySelector('.quick-access-list');
  box.innerHTML = '';
  if (!list.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';

  list.forEach(item => {
    const isAct = st.data.current_share === item.share && (st.data.rel_path || '') === item.path;
    const row = document.createElement('div');
    row.className = 'side-item' + (isAct ? ' active' : '');
    row.title = `${item.share}/${item.path}`;
    row.innerHTML = `<div class="side-item-left"><span>📁</span><span>${escHtml(item.label)}</span></div>`;
    row.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, item.share, item.path);
    row.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); openExplorerWindow(item.share, item.path, item.label); } };
    bindInternalDropTarget(row, () => ({ dstShare: item.share, dstRel: item.path }));

    const unpin = document.createElement('button');
    unpin.type = 'button';
    unpin.className = 'unpin-btn';
    unpin.textContent = '×';
    unpin.onclick = (e) => {
      e.stopPropagation();
      saveQuickAccess(getQuickAccess().filter(x => !(x.share === item.share && x.path === item.path)));
    };
    row.appendChild(unpin);
    box.appendChild(row);
  });
}

function triggerPinSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const dirs = getWindowSelectedList(meta).filter(x => x.is_dir);
  if (!dirs.length) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  const list = getQuickAccess();
  dirs.forEach(d => {
    if (!list.some(x => x.share === curShare && x.path === d.rel)) {
      list.push({ share: curShare, path: d.rel, label: d.name });
    }
  });
  saveQuickAccess(list);
  hideContextMenus();
}

function getClipboard() {
  try { return JSON.parse(localStorage.getItem(CB_STORAGE_KEY) || 'null'); }
  catch (e) { return null; }
}
function setClipboard(data) {
  if (!data) localStorage.removeItem(CB_STORAGE_KEY);
  else localStorage.setItem(CB_STORAGE_KEY, JSON.stringify(data));
  windowsRegistry.forEach(m => { if (m.type === 'explorer') syncWindowSelectionUI(m); });
}
function triggerClipboard(mode) {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  setClipboard({
    mode,
    share: meta.explorerState.data.current_share || 'home',
    items: selList.map(x => ({ rel: x.rel, name: x.name, is_dir: x.is_dir }))
  });
  hideContextMenus();
}
async function triggerPaste() {
  hideContextMenus();
  const meta = getActiveExplorerMeta();
  const cb = getClipboard();
  if (!meta || !cb || !cb.items || !cb.items.length) return;

  const dstShare = meta.explorerState.data.current_share || 'home';
  const dstPath = meta.explorerState.data.rel_path || '';

  for (const item of cb.items) {
    const res = await postExplorerAction({
      action: 'ajax_paste',
      cb_mode: cb.mode,
      src_share: cb.share,
      src_rel: item.rel,
      dst_share: dstShare,
      dst_path: dstPath
    });
    if (!res.ok) { showAjaxError(res.error || 'Error'); break; }
  }
  if (cb.mode === 'cut') setClipboard(null);
  reloadAllExplorerWindows();
}

function showItemContextMenu(x, y, meta) {
  hideContextMenus();
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  const singleDir = selList.length === 1 && selList[0].is_dir;
  const cb = getClipboard();
  const hasCb = cb && cb.items && cb.items.length > 0;

  document.getElementById('ctx-open').style.display = selList.length === 1 ? 'flex' : 'none';
  const ctxOffice = document.getElementById('ctx-office');
  if (ctxOffice) ctxOffice.style.display = (selList.length === 1 && !selList[0].is_dir && window.isOfficeFile && window.isOfficeFile(selList[0].name)) ? 'flex' : 'none';
  document.getElementById('ctx-notepad').style.display = (selList.length === 1 && !selList[0].is_dir && isTextEditable(selList[0].name)) ? 'flex' : 'none';
  const ctxEpub = document.getElementById('ctx-epub');
  if (ctxEpub) ctxEpub.style.display = (selList.length === 1 && !selList[0].is_dir && window.isEpubFile && window.isEpubFile(selList[0].name)) ? 'flex' : 'none';
  const ctxPhoto = document.getElementById('ctx-photo');
  if (ctxPhoto) ctxPhoto.style.display = (selList.length === 1 && !selList[0].is_dir && isImageFile(selList[0].name)) ? 'flex' : 'none';
  const ctxPdf = document.getElementById('ctx-pdf');
  if (ctxPdf) ctxPdf.style.display = (selList.length === 1 && !selList[0].is_dir && /\.pdf$/i.test(selList[0].name)) ? 'flex' : 'none';
  const ctxAi = document.getElementById('ctx-ai');
  if (ctxAi) {
    const aiExtRe = /\.(pdf|docx|odt|xlsx|epub|txt|md|markdown|csv|tsv|json|xml|yml|yaml|log|py|php|js|ts|html|htm|css|sql|sh|conf|ini|cfg)$/i;
    const aiOk = (typeof window.isAppAllowedForUser !== 'function' || window.isAppAllowedForUser('ai'));
    ctxAi.style.display = (aiOk && selList.length === 1 && !selList[0].is_dir && aiExtRe.test(selList[0].name)) ? 'flex' : 'none';
  }
  const isSingleArc = selList.length === 1 && !selList[0].is_dir && window.isArchiveFile && window.isArchiveFile(selList[0].name);
  const ctxArcOpen = document.getElementById('ctx-archive-open');
  if (ctxArcOpen) ctxArcOpen.style.display = isSingleArc ? 'flex' : 'none';
  const ctxArcExt = document.getElementById('ctx-archive-extract');
  if (ctxArcExt) ctxArcExt.style.display = isSingleArc ? 'flex' : 'none';
  const ctxArcCmp = document.getElementById('ctx-archive-compress');
  if (ctxArcCmp) ctxArcCmp.style.display = (selList.length >= 1) ? 'flex' : 'none';
  const ctxWp = document.getElementById('ctx-set-wp');
  if (ctxWp) ctxWp.style.display = (selList.length === 1 && !selList[0].is_dir && isImageFile(selList[0].name)) ? 'flex' : 'none';
  document.getElementById('ctx-newtab').style.display = singleDir ? 'flex' : 'none';
  const ctxNewWin = document.getElementById('ctx-newwin');
  if (ctxNewWin) ctxNewWin.style.display = 'none';
  document.getElementById('ctx-pin').style.display = selList.some(i => i.is_dir) ? 'flex' : 'none';
  document.getElementById('ctx-rename').style.display = selList.length === 1 ? 'flex' : 'none';
  document.getElementById('ctx-paste').style.display = hasCb ? 'flex' : 'none';

  const menu = document.getElementById('win-ctx-menu');
  menu.style.display = 'block';
  menu.style.left = Math.min(x, window.innerWidth - 260) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - 380) + 'px';
}

function showDesktopContextMenu(x, y) {
  hideContextMenus();
  const menu = document.getElementById('desktop-ctx-menu');
  if (!menu) return;
  menu.style.display = 'block';
  menu.style.left = Math.min(x, window.innerWidth - 265) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - 230) + 'px';
}

function hideContextMenus() {
  const m1 = document.getElementById('win-ctx-menu');
  const m2 = document.getElementById('win-bg-ctx-menu');
  const m3 = document.getElementById('desktop-ctx-menu');
  if (m1) m1.style.display = 'none';
  if (m2) m2.style.display = 'none';
  if (m3) m3.style.display = 'none';
  if (typeof hideShellContextMenu === 'function') hideShellContextMenu();
}
document.addEventListener('click', (e) => { if (!e.target.closest('.ctx-menu')) hideContextMenus(); });

function triggerAiAnalyzeSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (typeof openAiWindow === 'function') {
    openAiWindow({ share: curShare, rel: selList[0].rel, name: selList[0].name, mode: 'summarize', autoSend: true });
  }
}
window.triggerAiAnalyzeSelected = triggerAiAnalyzeSelected;

function triggerEditPhotoSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir || !isImageFile(selList[0].name)) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (typeof openPhotoEditorWindow === 'function') {
    openPhotoEditorWindow(curShare, selList[0].rel, selList[0].name);
  }
}

function triggerEditPdfSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir || !/\.pdf$/i.test(selList[0].name)) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (typeof openPdfEditorWindow === 'function') {
    openPdfEditorWindow(curShare, selList[0].rel, selList[0].name);
  }
}

function triggerOpenArchiveSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (typeof openArchiveWindow === 'function') {
    openArchiveWindow(curShare, selList[0].rel, selList[0].name, { mode: 'browse' });
  }
}
window.triggerOpenArchiveSelected = triggerOpenArchiveSelected;

function triggerExtractArchiveSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (typeof openArchiveWindow === 'function') {
    openArchiveWindow(curShare, selList[0].rel, selList[0].name, { mode: 'browse', autoExtract: true });
  }
}
window.triggerExtractArchiveSelected = triggerExtractArchiveSelected;

function triggerCompressSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  const curDir = meta.explorerState.data.rel_path || '';
  const items = selList.map(it => ({
    share: curShare, rel: it.rel, name: it.name, is_dir: !!it.is_dir, size: it.size || 0
  }));
  hideContextMenus();
  if (typeof openArchiveWindow === 'function') {
    openArchiveWindow('', '', '', { mode: 'create', items, dstShare: curShare, dstDir: curDir });
  }
}
window.triggerCompressSelected = triggerCompressSelected;

function triggerSetWallpaperSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir || !isImageFile(selList[0].name)) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  const url = `/?share=${encodeURIComponent(curShare)}&download_file=${encodeURIComponent(selList[0].rel)}&inline=1`;
  hideContextMenus();
  setDesktopWallpaper('custom', url, selList[0].name);
}

function triggerOpenOfficeSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (typeof openOfficeWindow === 'function') {
    openOfficeWindow(curShare, selList[0].rel, selList[0].name);
  }
}
window.triggerOpenOfficeSelected = triggerOpenOfficeSelected;

function triggerOpenSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1) return;
  const item = selList[0];
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (item.is_dir) navigateExplorerWindowTab(meta, meta.explorerState.activeTabId, curShare, item.rel);
  else if (window.isArchiveFile && window.isArchiveFile(item.name) && typeof openArchiveWindow === 'function') openArchiveWindow(curShare, item.rel, item.name);
  else if (window.isOfficeFile && window.isOfficeFile(item.name) && typeof openOfficeWindow === 'function') openOfficeWindow(curShare, item.rel, item.name);
  else if (window.isEpubFile && window.isEpubFile(item.name)) openEpubEditor(curShare, item.rel, item.name);
  else if (isTxtFile(item.name)) openNotepadWithFile(curShare, item.rel, item.name);
  else if (isPreviewable(item.name)) openViewerWindow(curShare, item.rel, item.name);
  else window.location.href = `/?share=${encodeURIComponent(curShare)}&download_file=${encodeURIComponent(item.rel)}`;
}
function triggerOpenNewTabSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || !selList[0].is_dir) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  const tid = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  meta.explorerState.tabs.push({ id: tid, share: curShare, path: selList[0].rel, title: selList[0].name });
  meta.explorerState.activeTabId = tid;
  hideContextMenus();
  navigateExplorerWindowTab(meta, tid, curShare, selList[0].rel);
}
function triggerOpenNewWindowSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || !selList[0].is_dir) return;
  hideContextMenus();
  openExplorerWindow(meta.explorerState.data.current_share || 'home', selList[0].rel, selList[0].name);
}
function triggerDownloadSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length === 1 && !selList[0].is_dir) {
    window.location.href = `/?share=${encodeURIComponent(meta.explorerState.data.current_share || 'home')}&download_file=${encodeURIComponent(selList[0].rel)}`;
  }
}
function triggerRenameSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1) return;
  document.getElementById('rename-item-rel').value = selList[0].rel;
  document.getElementById('inp-rename-name').value = selList[0].name;
  hideContextMenus();
  openModal('modal-rename');
}
async function triggerDeleteSelected() {
  hideContextMenus();
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  const msg = selList.length === 1
    ? t('confirm_del_one').replace('{name}', selList[0].name)
    : t('confirm_del_many').replace('{count}', selList.length);
  if (!confirm(msg)) return;

  const curShare = meta.explorerState.data.current_share || 'home';
  for (const item of selList) {
    const res = await postExplorerAction({ action: 'ajax_delete', share: curShare, item_rel: item.rel });
    if (!res.ok) { showAjaxError(res.error || 'Error'); break; }
  }
  reloadAllExplorerWindows();
}

async function postExplorerAction(payloadObj) {
  const fd = new FormData();
  fd.append('csrf', CSRF_TOKEN);
  for (const [k, v] of Object.entries(payloadObj)) fd.append(k, v);
  const resp = await fetch('/', { method: 'POST', body: fd });
  return await resp.json();
}
async function submitMkdir(e) {
  e.preventDefault();
  const meta = getActiveExplorerMeta();
  const name = document.getElementById('inp-mkdir-name').value.trim();
  if (!meta || !name) return;
  const res = await postExplorerAction({
    action: 'ajax_mkdir',
    share: meta.explorerState.data.current_share || 'home',
    path: meta.explorerState.data.rel_path || '',
    folder_name: name
  });
  closeModal('modal-mkdir');
  if (!res.ok) showAjaxError(res.error || 'Error');
  else reloadAllExplorerWindows();
}
async function submitRename(e) {
  e.preventDefault();
  const meta = getActiveExplorerMeta();
  const itemRel = document.getElementById('rename-item-rel').value;
  const newName = document.getElementById('inp-rename-name').value.trim();
  if (!meta || !itemRel || !newName) return;
  const res = await postExplorerAction({
    action: 'ajax_rename',
    share: meta.explorerState.data.current_share || 'home',
    item_rel: itemRel,
    new_name: newName
  });
  closeModal('modal-rename');
  if (!res.ok) showAjaxError(res.error || 'Error');
  else reloadAllExplorerWindows();
}

async function handlePickerFiles(fileList) {
  const meta = (pickerTargetWinId && windowsRegistry.get(pickerTargetWinId)) || getActiveExplorerMeta();
  if (!meta || !fileList || !fileList.length) return;
  const queue = [];
  for (const f of fileList) queue.push({ file: f, relPath: f.webkitRelativePath || f.name });
  await uploadQueueToWindow(meta, queue);
  document.getElementById('picker-files').value = '';
  document.getElementById('picker-folder').value = '';
}
function traverseEntry(entry, prefix, queue) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file((file) => { queue.push({ file, relPath: prefix + file.name }); resolve(); }, () => resolve());
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const readAll = () => {
        reader.readEntries(async (entries) => {
          if (!entries.length) { resolve(); return; }
          for (const ent of entries) await traverseEntry(ent, prefix + entry.name + '/', queue);
          readAll();
        }, () => resolve());
      };
      readAll();
    } else resolve();
  });
}
function uploadFormDataWithProgress(url, fd, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) onProgress(ev.loaded, ev.total);
      };
    }
    xhr.onload = () => {
      try {
        const res = JSON.parse(xhr.responseText || '{}');
        resolve(res);
      } catch (e) {
        reject(new Error(`HTTP ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error'));
    xhr.onabort = () => reject(new Error('Upload aborted'));
    xhr.send(fd);
  });
}

async function uploadQueueToWindow(meta, queue) {
  const b = meta.bodyEl;
  const prog = b.querySelector('.upload-progress');
  const txt = b.querySelector('.upload-status-text');
  const fill = b.querySelector('.upload-bar-fill');
  prog.style.display = 'block';
  fill.style.width = '0%';

  const curShare = meta.explorerState.data.current_share || 'home';
  const curPath = meta.explorerState.data.rel_path || '';
  const totalBytes = queue.reduce((sum, it) => sum + ((it.file && it.file.size) || 0), 0);
  let completedBytes = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    const fileSize = (item.file && item.file.size) || 0;
    txt.textContent = `⏳ (${i + 1}/${queue.length}) 0% : ${item.relPath}`;

    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_upload');
    fd.append('share', curShare);
    fd.append('path', curPath);
    fd.append('rel_file_path', item.relPath);
    fd.append('file', item.file);

    try {
      const res = await uploadFormDataWithProgress('/', fd, (loaded, total) => {
        const filePct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
        const overallPct = totalBytes > 0
          ? Math.min(100, Math.round(((completedBytes + Math.min(loaded, fileSize)) / totalBytes) * 100))
          : Math.min(100, Math.round(((i + (total > 0 ? loaded / total : 0)) / queue.length) * 100));
        fill.style.width = overallPct + '%';
        txt.textContent = `⏳ (${i + 1}/${queue.length}) ${filePct}% (${formatBytes(loaded)} / ${formatBytes(total)}) : ${item.relPath}`;
      });
      completedBytes += fileSize;
      const donePct = totalBytes > 0
        ? Math.min(100, Math.round((completedBytes / totalBytes) * 100))
        : Math.round(((i + 1) / queue.length) * 100);
      fill.style.width = donePct + '%';
      if (!res.ok) { showAjaxError(res.error || `Error: ${item.relPath}`); break; }
    } catch (err) {
      showAjaxError(`Network error: ${item.relPath}`);
      break;
    }
  }
  prog.style.display = 'none';
  reloadAllExplorerWindows();
}

const ISRBOX_THEMES = ['light', 'mid', 'dark'];
const ISRBOX_WALLPAPERS = {
  default: { id: 'default', url: '', thumb: '' },
  prism: { id: 'prism', url: '/img/wallpapers/prism.webp', thumb: '/img/wallpapers/prism-thumb.webp' },
  aurora: { id: 'aurora', url: '/img/wallpapers/aurora.webp', thumb: '/img/wallpapers/aurora-thumb.webp' },
  spectrum: { id: 'spectrum', url: '/img/wallpapers/spectrum.webp', thumb: '/img/wallpapers/spectrum-thumb.webp' },
};
const WP_STORAGE_KEY = 'win_desktop_wallpaper_' + (typeof CUR_USER !== 'undefined' ? CUR_USER : 'u');

function normalizeTheme(raw) {
  if (raw === 'win11-light' || raw === 'light') return 'light';
  if (raw === 'mid') return 'mid';
  return 'dark';
}

function getSavedTheme() {
  const raw = localStorage.getItem('win_explorer_theme') || 'dark';
  const norm = normalizeTheme(raw);
  if (raw !== norm) localStorage.setItem('win_explorer_theme', norm);
  return norm;
}

function getWallpaperPref() {
  try {
    const raw = JSON.parse(localStorage.getItem(WP_STORAGE_KEY) || localStorage.getItem('win_desktop_wallpaper') || 'null');
    if (raw && typeof raw === 'object') {
      const id = String(raw.id || 'default');
      const fit = ['cover', 'contain', '100% 100%'].includes(raw.fit) ? raw.fit : 'cover';
      if (id === 'custom' && typeof raw.url === 'string' && raw.url) {
        return { id: 'custom', url: raw.url, name: String(raw.name || ''), fit };
      }
      if (ISRBOX_WALLPAPERS[id]) {
        return { id, url: ISRBOX_WALLPAPERS[id].url, name: '', fit };
      }
    }
  } catch (e) {}
  return { id: 'default', url: '', name: '', fit: 'cover' };
}

function applyWallpaperPref(pref) {
  const p = pref || getWallpaperPref();
  const fit = ['cover', 'contain', '100% 100%'].includes(p.fit) ? p.fit : 'cover';
  if (p.id !== 'default' && p.url) {
    const safeUrl = String(p.url).replace(/["'\\\r\n]/g, '');
    document.body.style.setProperty('--wallpaper-image', `url("${safeUrl}")`);
    document.body.style.setProperty('--wallpaper-fit', fit);
    document.body.classList.add('has-wallpaper');
  } else {
    document.body.style.removeProperty('--wallpaper-image');
    document.body.style.removeProperty('--wallpaper-fit');
    document.body.classList.remove('has-wallpaper');
  }
}

function syncAppearanceUI() {
  const theme = getSavedTheme();
  const wp = getWallpaperPref();
  document.querySelectorAll('[data-set-theme]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.setTheme === theme);
  });
  document.querySelectorAll('[data-set-wp]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.setWp === wp.id);
  });
  document.querySelectorAll('.wp-fit-sel').forEach(sel => {
    sel.value = wp.fit || 'cover';
  });
  document.querySelectorAll('.wp-custom-card').forEach(card => {
    if (wp.id === 'custom' && wp.url) {
      card.style.display = 'flex';
      const th = card.querySelector('.wp-thumb');
      if (th) {
        const safeUrl = String(wp.url).replace(/["'\\\r\n]/g, '');
        th.style.backgroundImage = `url("${safeUrl}")`;
        th.textContent = '';
      }
    } else {
      card.style.display = 'none';
    }
  });
}

function setExplorerTheme(theme) {
  const valid = normalizeTheme(theme);
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem('win_explorer_theme', valid);
  syncAppearanceUI();
  try {
    window.dispatchEvent(new CustomEvent('isrbox:themechange', { detail: { theme: valid } }));
  } catch (e) {}
}

function cycleExplorerTheme() {
  const cur = getSavedTheme();
  const idx = ISRBOX_THEMES.indexOf(cur);
  setExplorerTheme(ISRBOX_THEMES[(idx + 1) % ISRBOX_THEMES.length]);
}

function setDesktopWallpaper(id, customUrl = '', customName = '', silent = false) {
  const cur = getWallpaperPref();
  const fit = cur.fit || 'cover';
  let next;
  if (id === 'custom' && customUrl) {
    next = { id: 'custom', url: String(customUrl), name: String(customName || ''), fit };
  } else if (ISRBOX_WALLPAPERS[id]) {
    next = { id, url: ISRBOX_WALLPAPERS[id].url, name: '', fit };
  } else {
    next = { id: 'default', url: '', name: '', fit };
  }
  try {
    localStorage.setItem(WP_STORAGE_KEY, JSON.stringify(next));
  } catch (e) {
    showAjaxError(t('wp_too_large'));
    return false;
  }
  applyWallpaperPref(next);
  syncAppearanceUI();
  if (!silent && typeof showToast === 'function') showToast(t('wp_applied'), 'ok');
  return true;
}

function setWallpaperFit(fit) {
  const cur = getWallpaperPref();
  cur.fit = ['cover', 'contain', '100% 100%'].includes(fit) ? fit : 'cover';
  try { localStorage.setItem(WP_STORAGE_KEY, JSON.stringify(cur)); } catch (e) {}
  applyWallpaperPref(cur);
  syncAppearanceUI();
}

function triggerUploadWallpaper() {
  const inp = document.getElementById('picker-wallpaper');
  if (inp) { inp.value = ''; inp.click(); }
}

function handleWallpaperFile(files) {
  if (!files || !files.length) return;
  const file = files[0];
  if (!file.type || !file.type.startsWith('image/')) {
    showAjaxError(t('wp_invalid_img'));
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxW = 1920, maxH = 1080;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/webp', 0.86);
        if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        setDesktopWallpaper('custom', dataUrl, file.name);
      } catch (e) {
        setDesktopWallpaper('custom', reader.result, file.name);
      }
    };
    img.onerror = () => showAjaxError(t('wp_decode_err'));
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function pickSambaWallpaper() {
  toggleAppearancePopover(false);
  if (!window.EditorUtils || typeof window.EditorUtils.openServerFileModal !== 'function') {
    openSettingsWindow();
    return;
  }
  window.EditorUtils.openServerFileModal({
    mode: 'open',
    title: '🖼️ ' + t('set_wp_title'),
    filterFn: (name) => isImageFile(name),
    onConfirm: (share, rel, name) => {
      const url = `/?share=${encodeURIComponent(share)}&download_file=${encodeURIComponent(rel)}&inline=1`;
      setDesktopWallpaper('custom', url, name);
    }
  });
}

function initAppearance() {
  setExplorerTheme(getSavedTheme());
  applyWallpaperPref(getWallpaperPref());
  syncAppearanceUI();
}

async function submitOwnPasswordChange(e, formEl) {
  e.preventDefault();
  const msgEl = formEl.querySelector('.own-pass-msg');
  msgEl.style.display = 'none';
  const res = await postExplorerAction({
    action: 'ajax_change_own_pass',
    old_pass: formEl.querySelector('.inp-own-old-pass').value,
    new_pass: formEl.querySelector('.inp-own-new-pass').value,
    confirm_pass: formEl.querySelector('.inp-own-cnf-pass').value
  });
  msgEl.style.display = 'block';
  if (res.ok) {
    msgEl.style.color = 'var(--ok)';
    msgEl.textContent = t('pass_ok');
    formEl.reset();
  } else {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = '❌ ' + (res.error || 'Error');
  }
}



document.addEventListener('keydown', (e) => {
  const ae = document.activeElement;
  if (ae && (['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName) || ae.isContentEditable || (ae.closest && ae.closest('[contenteditable="true"]')))) {
    return;
  }

  if (focusedWindowId && windowsRegistry.has(focusedWindowId)) {
    const activeWin = windowsRegistry.get(focusedWindowId);
    if (activeWin.type === 'calculator' && !activeWin.el.classList.contains('minimized') && activeWin.calcHandler) {
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c') { e.preventDefault(); activeWin.calcHandler('copy'); return; }
      if (/^[0-9+\-*/.,^()]$/.test(k)) { e.preventDefault(); activeWin.calcHandler(k); return; }
      if (k === '%') { e.preventDefault(); activeWin.calcHandler('pct'); return; }
      if (k === 'Enter' || k === '=') { e.preventDefault(); activeWin.calcHandler('='); return; }
      if (k === 'Backspace') { e.preventDefault(); activeWin.calcHandler('bs'); return; }
      if (k === 'Escape') { e.preventDefault(); activeWin.calcHandler('c'); return; }
    }
  }

  if (e.key === 'Escape') {
    toggleAppearancePopover(false);
    toggleStartMenu(false);
    hideContextMenus();
  }

  // Only fire Explorer file shortcuts when an Explorer window is actually the focused window
  const focWin = focusedWindowId ? windowsRegistry.get(focusedWindowId) : null;
  if (!focWin || focWin.type !== 'explorer' || focWin.el.classList.contains('minimized')) return;
  const meta = focWin;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllItemsInWindow(meta); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); triggerClipboard('copy'); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') { e.preventDefault(); triggerClipboard('cut'); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); triggerPaste(); }
  else if (e.key === 'F2') { e.preventDefault(); triggerRenameSelected(); }
  else if (e.key === 'Delete') { e.preventDefault(); triggerDeleteSelected(); }
  else if (e.key === 'Escape') { clearSelectionInWindow(meta); }
});

function openModal(id) {
  document.getElementById(id).classList.add('open');
  const inp = document.querySelector(`#${id} input[type="text"]`);
  if (inp) { inp.focus(); inp.select(); }
}
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
function toggleDrawer(btn, drawerSlug) {
  const row = btn.closest('tr');
  const target = row.querySelector('.drawer-' + drawerSlug);
  const wasOpen = target.classList.contains('open');
  row.querySelectorAll('.drawer').forEach(d => d.classList.remove('open'));
  if (!wasOpen) target.classList.add('open');
}
function setSiblingInputVal(btn, val) {
  btn.closest('.drawer').querySelector('input[type="number"]').value = val;
}
function showAjaxError(msg) {
  showToast(msg, 'err');
}
function formatBytes(bytes) {
  const isFr = typeof currentLang !== 'undefined' && currentLang === 'fr';
  const units = isFr ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  if (!bytes || bytes <= 0) return '0 ' + units[0];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return (i === 0 ? val : val.toFixed(1)) + ' ' + units[i];
}
function getFileIcon(name, isDir) {
  if (window.IsrIcons && typeof window.IsrIcons.file === 'function') {
    return window.IsrIcons.file(name, isDir);
  }
  if (isDir) return '📁';
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext)) return '🖼️';
  if (['mp4','mkv','avi','mov','webm'].includes(ext)) return '🎬';
  if (['mp3','wav','flac','ogg'].includes(ext)) return '🎵';
  if (['zip','tar','gz','7z','rar'].includes(ext)) return '📦';
  if (['pdf'].includes(ext)) return '📕';
  if (ext === 'epub') return '📖';
  if (['doc','docx','odt','txt','md'].includes(ext)) return '📝';
  if (['xls','xlsx','csv','ods'].includes(ext)) return '📊';
  return '📄';
}

if (typeof createOSWindow === 'function') window.createOSWindow = createOSWindow;
if (typeof focusOSWindow === 'function') window.focusOSWindow = focusOSWindow;
if (typeof getActiveExplorerMeta === 'function') window.getActiveExplorerMeta = getActiveExplorerMeta;
if (typeof tileOpenWindows === 'function') window.tileOpenWindows = tileOpenWindows;
if (typeof openCalculatorWindow === 'function') window.openCalculatorWindow = openCalculatorWindow;
if (typeof openSettingsWindow === 'function') window.openSettingsWindow = openSettingsWindow;
if (typeof isTxtFile === 'function') window.isTxtFile = isTxtFile;
if (typeof isImageFile === 'function') window.isImageFile = isImageFile;
if (typeof openViewerWindow === 'function') window.openViewerWindow = openViewerWindow;
if (typeof showWgConfigModal === 'function') window.showWgConfigModal = showWgConfigModal;
if (typeof openExplorerWindow === 'function') window.openExplorerWindow = openExplorerWindow;
if (typeof bindExplorerWindowEvents === 'function') window.bindExplorerWindowEvents = bindExplorerWindowEvents;
if (typeof renderExplorerTabsInWindow === 'function') window.renderExplorerTabsInWindow = renderExplorerTabsInWindow;
if (typeof navigateExplorerWindowTab === 'function') window.navigateExplorerWindowTab = navigateExplorerWindowTab;
if (typeof reloadExplorerWindow === 'function') window.reloadExplorerWindow = reloadExplorerWindow;
if (typeof reloadAllExplorerWindows === 'function') window.reloadAllExplorerWindows = reloadAllExplorerWindows;
if (typeof renderExplorerWindow === 'function') window.renderExplorerWindow = renderExplorerWindow;
if (typeof bindInternalDropTarget === 'function') window.bindInternalDropTarget = bindInternalDropTarget;
if (typeof getWindowSelectedList === 'function') window.getWindowSelectedList = getWindowSelectedList;
if (typeof syncWindowSelectionUI === 'function') window.syncWindowSelectionUI = syncWindowSelectionUI;
if (typeof selectAllItemsInWindow === 'function') window.selectAllItemsInWindow = selectAllItemsInWindow;
if (typeof clearSelectionInWindow === 'function') window.clearSelectionInWindow = clearSelectionInWindow;
if (typeof setWindowExplorerView === 'function') window.setWindowExplorerView = setWindowExplorerView;
if (typeof reloadActiveExplorer === 'function') window.reloadActiveExplorer = reloadActiveExplorer;
if (typeof getQuickAccess === 'function') window.getQuickAccess = getQuickAccess;
if (typeof saveQuickAccess === 'function') window.saveQuickAccess = saveQuickAccess;
if (typeof renderQuickAccessInWindow === 'function') window.renderQuickAccessInWindow = renderQuickAccessInWindow;
if (typeof getClipboard === 'function') window.getClipboard = getClipboard;
if (typeof setClipboard === 'function') window.setClipboard = setClipboard;
if (typeof triggerClipboard === 'function') window.triggerClipboard = triggerClipboard;
if (typeof triggerOpenNewWindowSelected === 'function') window.triggerOpenNewWindowSelected = triggerOpenNewWindowSelected;
if (typeof triggerEditPhotoSelected === 'function') window.triggerEditPhotoSelected = triggerEditPhotoSelected;
if (typeof triggerSetWallpaperSelected === 'function') window.triggerSetWallpaperSelected = triggerSetWallpaperSelected;
if (typeof postExplorerAction === 'function') window.postExplorerAction = postExplorerAction;
if (typeof handlePickerFiles === 'function') window.handlePickerFiles = handlePickerFiles;
if (typeof uploadQueueToWindow === 'function') window.uploadQueueToWindow = uploadQueueToWindow;
if (typeof setExplorerTheme === 'function') window.setExplorerTheme = setExplorerTheme;
if (typeof cycleExplorerTheme === 'function') window.cycleExplorerTheme = cycleExplorerTheme;
if (typeof setDesktopWallpaper === 'function') window.setDesktopWallpaper = setDesktopWallpaper;
if (typeof setWallpaperFit === 'function') window.setWallpaperFit = setWallpaperFit;
if (typeof triggerUploadWallpaper === 'function') window.triggerUploadWallpaper = triggerUploadWallpaper;
if (typeof handleWallpaperFile === 'function') window.handleWallpaperFile = handleWallpaperFile;
if (typeof pickSambaWallpaper === 'function') window.pickSambaWallpaper = pickSambaWallpaper;
if (typeof toggleAppearancePopover === 'function') window.toggleAppearancePopover = toggleAppearancePopover;
if (typeof initAppearance === 'function') window.initAppearance = initAppearance;
if (typeof getFileIcon === 'function') window.getFileIcon = getFileIcon;

async function secApiCall(action, fields = {}) {
  const fd = new FormData();
  fd.append('csrf', CSRF_TOKEN);
  fd.append('action', action);
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v ?? ''));
  const r = await fetch('/api/security.php', { method: 'POST', body: fd });
  return await r.json();
}

function secT(en, fr, es) {
  if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
  const l = (typeof currentLang !== 'undefined' ? currentLang : 'en');
  return l === 'fr' ? fr : (l === 'es' ? (es || en) : en);
}

function renderRecoveryCodesCard(container, codes) {
  const txt = codes.join('\n');
  container.innerHTML = `
    <div style="padding:10px;border-radius:8px;border:1px solid var(--ok);background:rgba(22,163,74,0.12);display:flex;flex-direction:column;gap:8px">
      <strong style="color:var(--ok)">✅ ${escHtml(secT('2FA is active! Save your 8 single-use recovery codes:', '2FA activée ! Conservez vos 8 codes de secours à usage unique :', '¡2FA activada! Guarda tus 8 códigos de recuperación:'))}</strong>
      <pre style="margin:0;padding:10px;border-radius:6px;background:var(--input-bg);border:1px solid var(--win-border);display:grid;grid-template-columns:1fr 1fr;gap:4px;font-family:monospace;font-size:.86rem;font-weight:700">${codes.map(c => `<span>${escHtml(c)}</span>`).join('')}</pre>
      <div class="act-row" style="gap:8px">
        <button type="button" class="btn-win sec tfa-copy-rc">📋 ${escHtml(secT('Copy codes', 'Copier les codes', 'Copiar códigos'))}</button>
        <button type="button" class="btn-win tfa-done-rc">✅ ${escHtml(secT('I saved them', 'J\'ai bien noté les codes', 'Los he guardado'))}</button>
      </div>
    </div>`;
  const cp = container.querySelector('.tfa-copy-rc');
  if (cp) cp.onclick = () => navigator.clipboard.writeText(txt).then(() => showToast(secT('Recovery codes copied!', 'Codes de secours copiés !', '¡Códigos copiados!'), 'ok'));
  const dn = container.querySelector('.tfa-done-rc');
  if (dn) dn.onclick = () => renderUser2faBox(container);
}

async function renderUser2faBox(container) {
  if (!container) return;
  container.innerHTML = `<small style="color:var(--win-muted)">⏳ ${escHtml(secT('Loading 2FA status...', 'Chargement du statut 2FA...', 'Cargando estado 2FA...'))}</small>`;
  try {
    const st = await secApiCall('2fa_status');
    if (!st.ok) {
      container.innerHTML = `<small style="color:var(--danger)">${escHtml(st.error || 'Error')}</small>`;
      return;
    }
    if (st.enabled) {
      container.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div>
            <span class="tag" style="background:rgba(22,163,74,0.2);color:#16a34a;font-weight:700">✅ ${escHtml(secT('2FA Enabled', '2FA Activée', '2FA Activada'))}</span>
            <small style="color:var(--win-muted);margin-left:8px">${escHtml(secT('Recovery codes left:', 'Codes de secours restants :', 'Códigos restantes:'))} <strong>${Number(st.recovery_remaining || 0)}</strong></small>
          </div>
          <div class="act-row" style="gap:6px">
            <button type="button" class="btn-win sec tfa-btn-regen">🔄 ${escHtml(secT('Regenerate codes', 'Régénérer codes', 'Regenerar códigos'))}</button>
            <button type="button" class="btn-win danger tfa-btn-dis">🚫 ${escHtml(secT('Disable 2FA', 'Désactiver la 2FA', 'Desactivar 2FA'))}</button>
          </div>
        </div>
        <div class="tfa-action-area" style="margin-top:8px"></div>`;
      const area = container.querySelector('.tfa-action-area');
      const askCodeForm = (btnLabel, onSubmit) => {
        area.innerHTML = `
          <form class="act-row tfa-confirm-f" style="gap:6px;flex-wrap:wrap">
            <input type="text" class="tfa-code-inp" placeholder="${escHtml(secT('Enter 6-digit code', 'Code à 6 chiffres', 'Código de 6 dígitos'))}" required style="width:185px;text-align:center;letter-spacing:.12em;font-weight:700">
            <button type="submit" class="btn-win">${escHtml(btnLabel)}</button>
            <button type="button" class="btn-win sec tfa-cancel">${escHtml(t('btn_cancel'))}</button>
          </form>`;
        area.querySelector('.tfa-cancel').onclick = () => { area.innerHTML = ''; };
        area.querySelector('.tfa-confirm-f').onsubmit = async (e) => {
          e.preventDefault();
          const code = area.querySelector('.tfa-code-inp').value.trim();
          await onSubmit(code);
        };
        area.querySelector('.tfa-code-inp').focus();
      };
      container.querySelector('.tfa-btn-regen').onclick = () => {
        askCodeForm(secT('Regenerate', 'Régénérer', 'Regenerar'), async (code) => {
          const r = await secApiCall('2fa_regen_codes', { code });
          if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
          renderRecoveryCodesCard(container, r.recovery_codes || []);
        });
      };
      container.querySelector('.tfa-btn-dis').onclick = () => {
        askCodeForm(secT('Confirm Disable', 'Confirmer désactivation', 'Confirmar'), async (code) => {
          const r = await secApiCall('2fa_disable', { code });
          if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
          showToast(secT('2FA disabled.', '2FA désactivée.', '2FA desactivada.'), 'ok');
          renderUser2faBox(container);
          const wdb = container.closest('.admin-pad')?.querySelector('.settings-webdav-box');
          if (wdb) renderUserWebdavBox(wdb);
        });
      };
      return;
    }

    const reqBanner = st.required
      ? `<div style="padding:8px 10px;border-radius:7px;background:rgba(245,158,11,0.16);border:1px solid #f59e0b;color:#f59e0b;font-size:.8rem;margin-bottom:8px">⚠️ ${escHtml(secT('Your administrator requires 2FA on this account. Please enable it now.', 'Votre administrateur exige la 2FA sur ce compte. Veuillez l\'activer maintenant.', 'Tu administrador requiere 2FA en esta cuenta. Actívala ahora.'))}</div>`
      : '';
    container.innerHTML = `
      ${reqBanner}
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <small style="color:var(--win-muted)">${escHtml(secT('Protect your account with Google Authenticator, Aegis, FreeOTP, or Bitwarden.', 'Protégez votre compte avec Google Authenticator, Aegis, FreeOTP ou Bitwarden.', 'Protege tu cuenta con Google Authenticator, Aegis, FreeOTP o Bitwarden.'))}</small>
        <button type="button" class="btn-win tfa-btn-start">🔐 ${escHtml(secT('Enable 2FA', 'Activer la 2FA', 'Activar 2FA'))}</button>
      </div>
      <div class="tfa-setup-area" style="margin-top:10px"></div>`;
    container.querySelector('.tfa-btn-start').onclick = async () => {
      const setup = await secApiCall('2fa_begin');
      if (!setup.ok) { showToast(setup.error || 'Error', 'err'); return; }
      const area = container.querySelector('.tfa-setup-area');
      area.innerHTML = `
        <div style="display:grid;grid-template-columns:auto 1fr;gap:14px;align-items:center;padding:12px;border-radius:8px;border:1px solid var(--win-border);background:var(--win-layer)">
          <div style="background:#fff;padding:8px;border-radius:8px;line-height:0;width:166px;height:166px;display:flex;align-items:center;justify-content:center">${renderSafeQrSvg(setup.qr_svg, '2FA QR') || '<small style="color:#111">QR</small>'}</div>
          <div class="act-stack" style="gap:8px">
            <div style="font-size:.82rem"><strong>1.</strong> ${escHtml(secT('Scan this QR code with your Authenticator app (or enter the key manually):', 'Scannez ce QR code avec votre appli Authenticator (ou saisissez la clé) :', 'Escanea este QR con tu app Authenticator (o introduce la clave):'))}</div>
            <div class="act-row" style="gap:6px">
              <code style="padding:4px 8px;border-radius:5px;background:var(--input-bg);border:1px solid var(--win-border);font-size:.84rem;letter-spacing:.08em">${escHtml(setup.secret)}</code>
              <button type="button" class="btn-win sec tfa-copy-sec" style="padding:4px 8px;font-size:.75rem">📋</button>
            </div>
            <div style="font-size:.82rem"><strong>2.</strong> ${escHtml(secT('Enter the 6-digit code shown in your app:', 'Entrez le code à 6 chiffres affiché dans votre appli :', 'Introduce el código de 6 dígitos:'))}</div>
            <form class="act-row tfa-verify-f" style="gap:6px">
              <input type="text" class="tfa-verify-inp" maxlength="8" placeholder="123456" required style="width:140px;text-align:center;letter-spacing:.18em;font-weight:700">
              <button type="submit" class="btn-win">✅ ${escHtml(secT('Confirm & Enable', 'Confirmer & Activer', 'Confirmar y Activar'))}</button>
            </form>
          </div>
        </div>`;
      area.querySelector('.tfa-copy-sec').onclick = () => navigator.clipboard.writeText(setup.secret).then(() => showToast(secT('Secret copied!', 'Clé copiée !', '¡Clave copiada!'), 'ok'));
      area.querySelector('.tfa-verify-f').onsubmit = async (e) => {
        e.preventDefault();
        const code = area.querySelector('.tfa-verify-inp').value.trim();
        const cnf = await secApiCall('2fa_confirm', { code });
        if (!cnf.ok) { showToast(cnf.error || 'Invalid code', 'err'); return; }
        renderRecoveryCodesCard(container, cnf.recovery_codes || []);
        const wdb = container.closest('.admin-pad')?.querySelector('.settings-webdav-box');
        if (wdb) renderUserWebdavBox(wdb);
      };
      area.querySelector('.tfa-verify-inp').focus();
    };
  } catch (e) {
    container.innerHTML = `<small style="color:var(--danger)">${escHtml(String(e))}</small>`;
  }
}
window.renderUser2faBox = renderUser2faBox;

async function renderUserWebdavBox(container, justCreated = null) {
  if (!container) return;
  container.innerHTML = `<small style="color:var(--win-muted)">⏳ ${escHtml(secT('Loading WebDAV status...', 'Chargement du statut WebDAV...', 'Cargando estado WebDAV...'))}</small>`;
  try {
    const st = await secApiCall('webdav_status');
    if (!st.ok) {
      container.innerHTML = `<small style="color:var(--danger)">${escHtml(st.error || 'Error')}</small>`;
      return;
    }
    const baseUrl = `${window.location.origin}${st.url_path || '/webdav/'}`;
    const davsUrl = baseUrl.replace(/^https:/i, 'davs:').replace(/^http:/i, 'dav:');
    const winPort = window.location.port ? `@${window.location.port}` : '';
    const winSsl = window.location.protocol === 'https:' ? '@SSL' : '';
    const winUnc = `\\\\${window.location.hostname}${winSsl}${winPort}\\DavWWWRoot\\webdav`;
    const running = !!(st.enabled && st.active);
    const list = Array.isArray(st.app_passwords) ? st.app_passwords : [];

    const statusBadge = running
      ? `<span class="tag" style="background:rgba(22,163,74,0.2);color:#16a34a;font-weight:700">✅ ${escHtml(secT('WebDAV Active', 'WebDAV Actif', 'WebDAV Activo'))}</span>`
      : (st.enabled
        ? `<span class="tag" style="background:rgba(245,158,11,0.2);color:#f59e0b;font-weight:700">⏳ ${escHtml(secT('Starting / Stopped', 'Activé (Arrêté)', 'Activado (Detenido)'))}</span>`
        : `<span class="tag" style="background:var(--win-layer);color:var(--win-muted)">⏸️ ${escHtml(secT('Disabled by administrator', 'Désactivé par l\'administrateur', 'Desactivado por el administrador'))}</span>`);

    const roBadge = st.read_only
      ? `<span class="tag" style="background:rgba(245,158,11,0.2);color:#f59e0b;font-weight:700">👁️ ${escHtml(secT('Read-Only', 'Lecture seule', 'Solo lectura'))}</span>`
      : '';

    const tfaNotice = st.user_has_2fa
      ? `<div style="padding:8px 10px;border-radius:7px;background:rgba(245,158,11,0.14);border:1px solid #f59e0b;color:#f59e0b;font-size:.8rem">🔐 ${escHtml(secT(
          '2FA is active on your account: your regular Samba password is blocked on WebDAV. Create a dedicated App Password below for each device.',
          'La 2FA est active sur votre compte : votre mot de passe Samba habituel est bloqué sur WebDAV. Créez un mot de passe d\'application dédié ci-dessous pour chaque appareil.',
          '2FA está activa en tu cuenta: tu contraseña Samba normal está bloqueada en WebDAV. Crea una contraseña de aplicación abajo para cada dispositivo.'
        ))}</div>`
      : `<small style="color:var(--win-muted)">${escHtml(secT(
          'Sign in with your Samba username and password, or generate a revocable App Password below for extra safety on mobile/shared devices.',
          'Connectez-vous avec votre identifiant et mot de passe Samba, ou générez un mot de passe d\'application révocable ci-dessous pour vos appareils.',
          'Inicia sesión con tu usuario y contraseña Samba, o genera una contraseña de aplicación revocable abajo para tus dispositivos.'
        ))}</small>`;

    const createdBanner = (justCreated && justCreated.password)
      ? `<div style="padding:10px;border-radius:8px;border:1px solid var(--ok);background:rgba(22,163,74,0.12);display:flex;flex-direction:column;gap:8px">
           <strong style="color:var(--ok)">🔑 ${escHtml(secT('App Password created — copy it now, it will not be shown again:', 'Mot de passe d\'application créé — copiez-le maintenant, il ne sera plus affiché :', 'Contraseña de aplicación creada — cópiala ahora, no volverá a mostrarse:'))}</strong>
           <div class="act-row" style="gap:8px;flex-wrap:wrap">
             <span class="tag">${escHtml(justCreated.label || 'WebDAV')}</span>
             <code style="padding:6px 10px;border-radius:6px;background:var(--input-bg);border:1px solid var(--win-border);font-size:.92rem;font-weight:700;letter-spacing:.06em">${escHtml(justCreated.password)}</code>
             <button type="button" class="btn-win sec wd-copy-new-pass">📋 ${escHtml(secT('Copy', 'Copier', 'Copiar'))}</button>
           </div>
         </div>`
      : '';

    const rows = list.map(p => `
      <tr>
        <td><strong>🔑 ${escHtml(p.label || 'WebDAV')}</strong></td>
        <td><small style="color:var(--win-muted)">${escHtml(p.created_at || '—')}</small></td>
        <td><small style="color:var(--win-muted)">${escHtml(p.last_used_at || secT('Never', 'Jamais', 'Nunca'))}</small></td>
        <td style="text-align:right">
          <button type="button" class="btn-win danger wd-revoke-btn" data-id="${Number(p.id)}" style="padding:4px 9px;font-size:.74rem">🗑️ ${escHtml(secT('Revoke', 'Révoquer', 'Revocar'))}</button>
        </td>
      </tr>`).join('')
      || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted);font-size:.8rem">${escHtml(secT('No App Passwords created yet.', 'Aucun mot de passe d\'application créé.', 'Sin contraseñas de aplicación creadas.'))}</td></tr>`;

    const dlWinUrl = `/api/security.php?download_win_drive=1&lang=${encodeURIComponent(typeof currentLang !== 'undefined' ? currentLang : 'fr')}`;

    container.innerHTML = `
      <div class="act-stack" style="gap:10px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">${statusBadge}${roBadge}</div>
          <div class="act-row" style="gap:6px;flex-wrap:wrap">
            <code style="padding:4px 8px;border-radius:6px;background:var(--input-bg);border:1px solid var(--win-border);font-size:.82rem">${escHtml(baseUrl)}</code>
            <button type="button" class="btn-win sec wd-copy-url" style="padding:4px 9px;font-size:.76rem">📋 ${escHtml(secT('Copy URL', 'Copier URL', 'Copiar URL'))}</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:8px;border:1px solid rgba(59,130,246,0.45);background:rgba(59,130,246,0.10)">
          <div style="flex:1;min-width:220px">
            <strong style="font-size:.85rem">🪟 ${escHtml(secT('IsrBox Drive for Windows (Recommended)', 'IsrBox Drive pour Windows (Recommandé)', 'IsrBox Drive para Windows (Recomendado)'))}</strong>
            <div style="font-size:.77rem;color:var(--win-muted);margin-top:2px">
              ${escHtml(secT(
                'Native Windows tray app (free, ad-free, no 50MB limit) pre-configured with your server & account. Extract the ZIP and double-click Install-IsrBox-Drive.cmd.',
                'Application Windows native avec icône barre des tâches (gratuite, sans pub, sans limite de 50 Mo), pré-configurée avec votre serveur et votre compte. Décompressez le ZIP puis double-cliquez sur Install-IsrBox-Drive.cmd.',
                'App nativa de Windows con icono en la bandeja (gratis, sin anuncios, sin límite de 50 MB), preconfigurada con tu servidor y cuenta. Extrae el ZIP y abre Install-IsrBox-Drive.cmd.'
              ))}
            </div>
          </div>
          <a href="${dlWinUrl}" class="btn-win" style="text-decoration:none;white-space:nowrap">⬇️ ${escHtml(secT('Download for Windows', 'Télécharger (Windows)', 'Descargar (Windows)'))}</a>
        </div>
        ${tfaNotice}
        ${createdBanner}
        <details style="border:1px solid var(--win-border);border-radius:8px;padding:8px 10px;background:var(--win-layer)">
          <summary style="cursor:pointer;font-weight:600;font-size:.82rem">📖 ${escHtml(secT('How to mount as a network drive (Windows / macOS / Linux / Mobile)', 'Comment monter en lecteur réseau (Windows / macOS / Linux / Mobile)', 'Cómo montar como unidad de red (Windows / macOS / Linux / Móvil)'))}</summary>
          <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px;font-size:.8rem;color:var(--win-text)">
            <div><strong>📂 ${escHtml(secT('Available folders:', 'Dossiers disponibles :', 'Carpetas disponibles:'))}</strong> <code>/Home/</code>, <code>/Public/</code>, <code>/Groups/&lt;groupe&gt;/</code></div>
            <div><strong>🪟 Windows :</strong> ${escHtml(secT('Use IsrBox Drive above (recommended), or File Explorer → Map network drive →', 'Utilisez IsrBox Drive ci-dessus (recommandé), ou Explorateur → Connecter un lecteur réseau →', 'Usa IsrBox Drive arriba (recomendado), o Explorador → Conectar unidad de red →'))} <code>${escHtml(baseUrl)}</code> ${escHtml(secT('or', 'ou', 'o'))} <code>${escHtml(winUnc)}</code></div>
            <div><strong>🍎 macOS :</strong> ${escHtml(secT('Finder → Go → Connect to Server (⌘K) →', 'Finder → Aller → Se connecter au serveur (⌘K) →', 'Finder → Ir → Conectarse al servidor (⌘K) →'))} <code>${escHtml(baseUrl)}</code></div>
            <div><strong>🐧 Linux :</strong> ${escHtml(secT('Files (Nautilus / Dolphin) →', 'Fichiers (Nautilus / Dolphin) →', 'Archivos (Nautilus / Dolphin) →'))} <code>${escHtml(davsUrl)}</code></div>
            <div><strong>📱 Android / iOS :</strong> ${escHtml(secT('Solid Explorer, CX File Explorer, Owlfiles or macOS/iOS Files with URL', 'Solid Explorer, CX File Explorer, Owlfiles ou Fichiers avec l\'URL', 'Solid Explorer, CX File Explorer, Owlfiles o Archivos con la URL'))} <code>${escHtml(baseUrl)}</code></div>
          </div>
        </details>
        <div style="border:1px solid var(--win-border);border-radius:8px;padding:10px;background:var(--win-layer)">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px">
            <strong style="font-size:.84rem">🔑 ${escHtml(secT('WebDAV App Passwords', 'Mots de passe d\'application WebDAV', 'Contraseñas de aplicación WebDAV'))}</strong>
            <form class="act-row wd-create-form" style="gap:6px;flex-wrap:wrap">
              <input type="text" class="wd-label-inp" maxlength="60" placeholder="${escHtml(secT('Device name (e.g. MacBook, iPhone)', 'Nom d\'appareil (ex: PC Portable, iPhone)', 'Nombre del dispositivo (ej: Portátil, iPhone)'))}" style="width:220px">
              <button type="submit" class="btn-win" style="padding:5px 10px;font-size:.78rem">+ ${escHtml(secT('Generate', 'Générer', 'Generar'))}</button>
            </form>
          </div>
          <table class="win-table">
            <thead>
              <tr>
                <th>${escHtml(secT('Device / Label', 'Appareil / Libellé', 'Dispositivo / Etiqueta'))}</th>
                <th>${escHtml(secT('Created', 'Créé le', 'Creado'))}</th>
                <th>${escHtml(secT('Last used', 'Dernier accès', 'Último uso'))}</th>
                <th style="text-align:right">Action</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;

    const cpUrl = container.querySelector('.wd-copy-url');
    if (cpUrl) cpUrl.onclick = () => navigator.clipboard?.writeText(baseUrl).then(() => showToast(secT('WebDAV URL copied!', 'URL WebDAV copiée !', '¡URL WebDAV copiada!'), 'ok'));
    const cpPass = container.querySelector('.wd-copy-new-pass');
    if (cpPass && justCreated && justCreated.password) {
      cpPass.onclick = () => navigator.clipboard?.writeText(justCreated.password).then(() => showToast(secT('App Password copied!', 'Mot de passe d\'application copié !', '¡Contraseña copiada!'), 'ok'));
    }
    const cf = container.querySelector('.wd-create-form');
    if (cf) {
      cf.onsubmit = async (e) => {
        e.preventDefault();
        const lbl = (container.querySelector('.wd-label-inp')?.value || '').trim() || 'WebDAV Device';
        const r = await secApiCall('webdav_app_pass_create', { label: lbl });
        if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
        showToast(secT('App Password generated!', 'Mot de passe d\'application généré !', '¡Contraseña generada!'), 'ok');
        renderUserWebdavBox(container, { label: r.label, password: r.password });
      };
    }
    container.querySelectorAll('.wd-revoke-btn').forEach(btn => {
      btn.onclick = async () => {
        const pid = btn.getAttribute('data-id');
        if (!pid) return;
        const r = await secApiCall('webdav_app_pass_revoke', { id: pid });
        if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
        showToast(secT('App Password revoked.', 'Mot de passe d\'application révoqué.', 'Contraseña revocada.'), 'ok');
        renderUserWebdavBox(container);
      };
    });
  } catch (e) {
    container.innerHTML = `<small style="color:var(--danger)">${escHtml(String(e))}</small>`;
  }
}
window.renderUserWebdavBox = renderUserWebdavBox;

// Client-side web session inactivity auto-logout monitor + mandatory 2FA prompt
(function initSecuritySessionGuards() {
  if (typeof FORCE_2FA_SETUP !== 'undefined' && FORCE_2FA_SETUP) {
    setTimeout(() => {
      if (typeof openSettingsWindow === 'function') openSettingsWindow('account');
      showToast('🔐 ' + secT('2FA setup is required for your account.', 'L\'activation de la 2FA est requise pour votre compte.', 'Se requiere configurar 2FA en tu cuenta.'), 'warn');
    }, 600);
  }
  const idleMin = (typeof SESSION_IDLE_MIN !== 'undefined') ? Number(SESSION_IDLE_MIN) : 0;
  if (!idleMin || idleMin <= 0) return;
  const idleMs = idleMin * 60 * 1000;
  let lastAct = Date.now();
  let warned = false;
  let lastThrottle = 0;
  const bump = () => {
    const now = Date.now();
    if (now - lastThrottle < 1000) return;
    lastThrottle = now;
    lastAct = now;
    warned = false;
  };
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach(ev =>
    window.addEventListener(ev, bump, { passive: true, capture: true })
  );
  setInterval(() => {
    const elapsed = Date.now() - lastAct;
    if (elapsed >= idleMs) {
      window.location.href = '/?logout=1&idle=1';
    } else if (!warned && (idleMs - elapsed) <= 60000) {
      warned = true;
      showToast('⏱️ ' + secT('Inactive session: automatic logout in 1 minute.', 'Session inactive : déconnexion automatique dans 1 minute.', 'Sesión inactiva: cierre automático en 1 minuto.'), 'warn');
    }
  }, 10000);
})();

