function smFmtNetBytes(b) {
  const n = Number(b || 0);
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1);
  return (n / Math.pow(1024, i)).toFixed(2) + ' ' + u[i];
}

// Samba Manager — Module Administration Serveur (chargé si is_admin est actif)
window.SAMBA_ADMIN_LOADED = true;

// ── Global Plain-Language "?" Tutorial System (Core + Pro Admin) ─────────────
window.__isrAdmCustomHelp = window.__isrAdmCustomHelp || {};
window.__isrAdmHelpSeq = window.__isrAdmHelpSeq || 0;

function admHelpGetDocs() {
  const tr = (en, fr, es) => (typeof fwTri === 'function' ? fwTri(en, fr, es) : fr);
  return {
    users: {
      title: tr('Users', 'Utilisateurs', 'Usuarios'),
      what: tr('Create an account for each person in your home or team so everyone gets their own private folder and apps.', 'Créez un compte pour chaque membre de la famille ou de l’équipe. Chacun a son espace privé et ses propres fichiers.', 'Crea una cuenta para cada persona para que tenga su carpeta privada y sus apps.'),
      steps: [
        tr('Click “Add a new user” and pick a username and password.', 'Cliquez sur « Ajouter un nouvel utilisateur » puis choisissez un identifiant et un mot de passe.', 'Haz clic en « Añadir usuario » y elige nombre y contraseña.'),
        tr('Optionally set a storage limit in GB (0 = unlimited).', 'Indiquez si besoin une limite d’espace en Go (0 = illimité).', 'Si quieres, pon un límite en GB (0 = ilimitado).'),
        tr('Use the buttons on each row to change password, quota or delete.', 'Utilisez les boutons de chaque ligne pour changer le mot de passe ou la limite.', 'Usa los botones de cada fila para cambiar contraseña o límite.'),
      ],
    },
    groups: {
      title: tr('Shared Groups', 'Groupes partagés', 'Grupos compartidos'),
      what: tr('A group creates a shared folder visible only to the people you invite (e.g. Family, Accounting, Photos).', 'Un groupe crée un dossier commun visible uniquement par les personnes que vous choisissez (ex : Famille, Travail, Photos).', 'Un grupo crea una carpeta compartida solo para las personas que invites.'),
      steps: [
        tr('Click “Create a new group share” and give it a short name.', 'Cliquez sur « Créer un nouveau groupe » et donnez-lui un nom simple.', 'Haz clic en « Crear grupo » y dale un nombre corto.'),
        tr('Click “Members” on the row and toggle each user in or out.', 'Cliquez sur « Membres » puis cochez qui a accès à ce dossier.', 'Haz clic en « Miembros » y marca quién tiene acceso.'),
      ],
    },
    backups: {
      title: tr('Backups', 'Sauvegardes', 'Copias de seguridad'),
      what: tr('Keeps safety copies of your files and settings so you can go back in time if something is deleted by mistake.', 'Garde des copies de secours de vos fichiers et réglages pour tout récupérer en cas d’erreur ou de panne.', 'Guarda copias de seguridad de tus archivos para recuperarlos ante cualquier fallo.'),
      steps: [
        tr('Click “Run backup now” to create an immediate safety copy.', 'Cliquez sur « Lancer une sauvegarde » pour créer une copie tout de suite.', 'Haz clic en « Hacer copia ahora » para crear una copia inmediata.'),
        tr('Turn on automatic daily or weekly backups below so you never forget.', 'Activez la planification automatique pour ne plus avoir à y penser.', 'Activa la programación automática para olvidarte de hacerlo a mano.'),
      ],
    },
    backup_schedule: {
      title: tr('Automatic Schedule', 'Sauvegarde automatique', 'Programación automática'),
      what: tr('Runs backups by itself every night or every week while you sleep, and cleans up old copies automatically.', 'Lance les sauvegardes tout seul la nuit ou chaque semaine, et supprime automatiquement les copies trop anciennes.', 'Hace copias solo cada noche o semana y limpia las copias antiguas.'),
      steps: [
        tr('Choose the frequency (e.g. every day at 03:00).', 'Choisissez la fréquence (ex : tous les jours à 3h du matin).', 'Elige la frecuencia (ej. cada día a las 03:00).'),
        tr('Set how many copies to keep, then save.', 'Indiquez combien de copies garder, puis cliquez sur Enregistrer.', 'Indica cuántas copias conservar y guarda.'),
      ],
    },
    backup_offsite: {
      title: tr('Off-site Copy', 'Copie hors de la maison', 'Copia fuera de casa'),
      what: tr('Sends a second copy of your backups to another machine or server so your data survives theft or fire.', 'Envoie une seconde copie de vos sauvegardes vers un autre serveur pour protéger vos fichiers même en cas de panne ou de vol.', 'Envía una segunda copia a otro servidor para protegerte ante robos o averías.'),
      steps: [
        tr('Enter the destination server address and folder.', 'Indiquez l’adresse du serveur de secours et son dossier.', 'Introduce la dirección del servidor de respaldo y su carpeta.'),
        tr('Click Test, then enable automatic sync.', 'Cliquez sur Tester puis activez l’envoi automatique.', 'Haz clic en Probar y activa la sincronización.'),
      ],
    },
    disk: {
      title: tr('Disks & Storage', 'Disques & Espace', 'Discos y Espacio'),
      what: tr('Choose which hard drive stores your files and which drive stores your backups.', 'Permet de voir l’espace libre sur vos disques durs et de choisir sur quel disque ranger vos fichiers et sauvegardes.', 'Permite ver el espacio libre y elegir en qué disco guardar archivos y copias.'),
      steps: [
        tr('Plug in an external or internal drive and click Refresh.', 'Branchez votre disque dur puis cliquez sur Actualiser.', 'Conecta tu disco y haz clic en Actualizar.'),
        tr('Click “Use for Data” or “Use for Backups” next to the desired disk.', 'Cliquez sur « Utiliser pour les données » ou « Sauvegardes » à côté du disque choisi.', 'Elige « Usar para datos » o « Copias » junto al disco deseado.'),
      ],
    },
    net_mode: {
      title: tr('Home or Internet Mode', 'Mode Maison ou Internet', 'Modo Casa o Internet'),
      what: tr('Choose whether IsrBox is only reachable on your home Wi-Fi (LAN) or also from outside over the Internet (WAN).', 'Choisissez si IsrBox est accessible uniquement sur le Wi-Fi de la maison, ou aussi depuis l’extérieur par Internet.', 'Elige si IsrBox solo se abre en el Wi-Fi de casa o también desde Internet.'),
      steps: [
        tr('Stay in “Home (LAN)” if you only use IsrBox at home or via IsrGo Connect.', 'Restez en mode « Maison (LAN) » si vous utilisez IsrBox chez vous ou via IsrGo Connect.', 'Quédate en « Casa (LAN) » si la usas en casa o con IsrGo Connect.'),
        tr('Switch to “Internet (WAN)” only if you opened ports on your router with a domain name.', 'Passez en mode « Internet » uniquement si vous avez ouvert des ports sur votre box avec un nom de domaine.', 'Usa « Internet » solo si abriste puertos en tu router con dominio propio.'),
      ],
    },
    firewall: {
      title: tr('Firewall', 'Pare-feu', 'Cortafuegos'),
      what: tr('Blocks unwanted connections from outside and keeps only the doors needed for your IsrBox apps open.', 'Bloque automatiquement les connexions indésirables et ne laisse ouvertes que les portes utiles à votre IsrBox.', 'Bloquea conexiones no deseadas y deja abiertas solo las puertas necesarias.'),
      steps: [
        tr('Keep “Standard” mode for normal home use, or “Strict” if exposed to the Internet.', 'Laissez le mode « Standard » à la maison, ou « Strict » si le serveur est ouvert sur Internet.', 'Deja « Estándar » en casa o « Estricto » si está abierto a Internet.'),
        tr('Click Apply after changing a rule.', 'Cliquez sur Appliquer après toute modification.', 'Haz clic en Aplicar tras cualquier cambio.'),
      ],
    },
    policy_2fa: {
      title: tr('Login Protection & 2FA', 'Protection & Double validation (2FA)', 'Protección y Doble factor (2FA)'),
      what: tr('Adds a 6-digit phone code at login and strengthens website security so strangers cannot guess passwords.', 'Ajoute un code temporaire sur téléphone à la connexion et renforce la sécurité contre les intrus.', 'Añade un código temporal en el móvil al entrar y refuerza la seguridad.'),
      steps: [
        tr('Enable the security options you want and click Save.', 'Cochez les protections souhaitées puis cliquez sur Enregistrer.', 'Marca las protecciones que quieras y guarda.'),
        tr('Each user can activate 2FA from their own Settings → Security window.', 'Chaque utilisateur active ensuite son code 2FA dans Paramètres → Sécurité.', 'Cada usuario activa su 2FA en Ajustes → Seguridad.'),
      ],
    },
    fail2ban: {
      title: tr('Intruder Blocker', 'Blocage automatique des intrus', 'Bloqueo de intrusos'),
      what: tr('Automatically bans any IP address that tries too many wrong passwords.', 'Bloque automatiquement toute personne qui essaie plusieurs mauvais mots de passe à la suite.', 'Bloquea automáticamente a cualquiera que falle varias contraseñas seguidas.'),
      steps: [
        tr('Keep it enabled at all times.', 'Laissez cette protection toujours activée.', 'Déjala siempre activada.'),
        tr('If you accidentally banned your own phone, click “Unban” next to its IP.', 'Si vous avez bloqué votre propre appareil par erreur, cliquez simplement sur « Débannir ».', 'Si bloqueaste tu propio móvil por error, pulsa « Desbloquear ».'),
      ],
    },
    ssl: {
      title: tr('HTTPS Padlock (SSL)', 'Cadenas sécurisé HTTPS (SSL)', 'Candado seguro HTTPS (SSL)'),
      what: tr('Encrypts everything sent between your browser and IsrBox so nobody can spy on your connection.', 'Chiffre tout ce qui passe entre votre navigateur et IsrBox (le petit cadenas dans la barre d’adresse).', 'Cifra todo lo que viaja entre tu navegador e IsrBox.'),
      steps: [
        tr('Enter your domain name and email, then click Generate Certificate.', 'Indiquez votre nom de domaine et votre e-mail, puis cliquez sur Générer.', 'Introduce tu dominio y correo y pulsa Generar.'),
        tr('Renewal happens automatically before expiration.', 'Le renouvellement se fait ensuite tout seul.', 'La renovación es automática.'),
      ],
    },
    local_ca: {
      title: tr('Home Certificate (No Browser Warning)', 'Certificat maison (sans alerte rouge)', 'Certificado local (sin aviso)'),
      what: tr('Removes the “Not secure” warning in Chrome/Safari when opening IsrBox by its local home IP.', 'Supprime l’écran d’avertissement du navigateur quand vous ouvrez IsrBox chez vous sur le Wi-Fi.', 'Quita el aviso de seguridad del navegador al abrir IsrBox en casa.'),
      steps: [
        tr('Download the certificate file on your computer or phone.', 'Téléchargez le petit fichier certificat sur votre PC ou téléphone.', 'Descarga el archivo de certificado en tu PC o móvil.'),
        tr('Double-click it and trust it once — done forever.', 'Installez-le en « Autorité racine de confiance » une seule fois.', 'Instálalo como autoridad de confianza una sola vez.'),
      ],
    },
    quickconnect: {
      title: tr('QuickConnect (Phone Access)', 'QuickConnect (Accès téléphone)', 'QuickConnect (Acceso móvil)'),
      what: tr('Gives you a simple web link and QR code to open your IsrBox from your phone without installing any VPN app.', 'Vous donne un lien simple et un QR code à scanner avec l’appareil photo du téléphone pour ouvrir votre IsrBox.', 'Te da un enlace y un QR para abrir IsrBox desde el móvil sin instalar VPN.'),
      steps: [
        tr('Activate QuickConnect with your relay server or code.', 'Activez QuickConnect avec votre code d’activation.', 'Activa QuickConnect con tu código.'),
        tr('Scan the QR code with your phone camera to connect.', 'Scannez le QR code avec votre téléphone pour vous connecter.', 'Escanea el código QR con tu móvil.'),
      ],
    },
    wireguard: {
      title: tr('Private VPN (WireGuard)', 'VPN Privé (WireGuard)', 'VPN Privada (WireGuard)'),
      what: tr('Creates a private encrypted tunnel between your phone/laptop and your home network when you are away.', 'Crée un tunnel privé chiffré pour vous connecter à votre maison comme si vous étiez sur votre Wi-Fi.', 'Crea un túnel cifrado privado hacia tu red doméstica cuando estás fuera.'),
      steps: [
        tr('Turn on WireGuard and click “QR / Config” next to a user.', 'Activez WireGuard puis cliquez sur « QR » à côté d’un utilisateur.', 'Activa WireGuard y pulsa « QR » junto a un usuario.'),
        tr('Scan the QR code in the free WireGuard app on iPhone/Android.', 'Scannez ce QR code dans l’application gratuite WireGuard sur votre téléphone.', 'Escanea el QR con la app gratuita WireGuard en tu móvil.'),
      ],
    },
    webdav: {
      title: tr('Network Drive (WebDAV)', 'Lecteur réseau (WebDAV)', 'Unidad de red (WebDAV)'),
      what: tr('Lets your IsrBox folders appear as a regular disk drive (Z:) inside Windows Explorer, Mac Finder or mobile apps.', 'Permet d’afficher vos dossiers IsrBox comme un vrai disque dur sur Windows, Mac ou téléphone.', 'Hace aparecer tus carpetas de IsrBox como un disco más en Windows o Mac.'),
      steps: [
        tr('Turn WebDAV on here.', 'Activez WebDAV ici en un clic.', 'Activa WebDAV aquí.'),
        tr('Each user creates an app password in Settings → Access & Storage → WebDAV.', 'Chaque utilisateur récupère ensuite son lien dans Paramètres → Accès → WebDAV.', 'Cada usuario obtiene su enlace en Ajustes → Acceso → WebDAV.'),
      ],
    },
    store: {
      title: tr('App Store', 'Boutique d’applications', 'Tienda de aplicaciones'),
      what: tr('Choose which apps appear on your users’ desktop (Mail, Photos, Calendar, Notes, Chat, Office, Games…).', 'Choisissez en un clic quelles applications sont visibles sur le bureau de vos utilisateurs.', 'Elige qué aplicaciones aparecen en el escritorio de tus usuarios.'),
      steps: [
        tr('Toggle any app on or off to show or hide it immediately.', 'Activez ou désactivez une application avec son interrupteur.', 'Activa o desactiva cualquier aplicación con su interruptor.'),
        tr('Use Quick Presets to apply a Home or Office bundle in 1 click.', 'Utilisez les préréglages pour tout configurer en 1 clic (Famille, Bureau…).', 'Usa los perfiles rápidos para configurar todo en 1 clic.'),
      ],
    },
    ai_engine: {
      title: tr('Local AI', 'IA Locale (100 % privée)', 'IA Local (100% privada)'),
      what: tr('Runs an AI assistant directly on your own IsrBox — your questions and documents never leave your house.', 'Fait tourner un assistant IA directement sur votre IsrBox : vos questions et documents ne partent jamais sur Internet.', 'Ejecuta un asistente de IA en tu propia IsrBox: nada sale de casa.'),
      steps: [
        tr('Click “Install Local AI” once (automatic).', 'Cliquez sur « Installer IA Locale » une seule fois.', 'Pulsa « Instalar IA Local » una sola vez.'),
        tr('Download a recommended model, then open the IsrBox AI app from the desktop.', 'Téléchargez un modèle recommandé puis ouvrez l’application IsrBox AI.', 'Descarga un modelo recomendado y abre la app IsrBox AI.'),
      ],
    },
    ai_tasks: {
      title: tr('Automatic AI Tasks', 'Tâches automatiques de l’IA', 'Tareas automáticas de IA'),
      what: tr('Lets your local AI check your server health, backups or security automatically and write you a simple summary.', 'Votre IA vérifie toute seule la santé du serveur ou vos sauvegardes et vous rédige un résumé facile à lire.', 'Tu IA revisa sola la salud o copias del servidor y te escribe un resumen sencillo.'),
      steps: [
        tr('Pick a ready-made template below in 1 click.', 'Ajoutez un modèle prêt à l’emploi en 1 clic ci-dessous.', 'Elige una plantilla lista en 1 clic abajo.'),
        tr('Read generated summaries in the “Reports” tab.', 'Lisez ensuite les comptes-rendus dans l’onglet « Rapports ».', 'Lee los informes en la pestaña « Informes ».'),
      ],
    },
    office: {
      title: tr('IsrBox Office', 'Bureautique (Word / Excel / PowerPoint)', 'Ofimática (Word / Excel)'),
      what: tr('Lets you open and edit Word, Excel and PowerPoint files directly inside your browser, without Microsoft Office.', 'Permet d’ouvrir et modifier vos fichiers Word, Excel et PowerPoint directement dans le navigateur.', 'Permite abrir y editar Word, Excel y PowerPoint desde el navegador.'),
      steps: [
        tr('Click Install / Start once and wait for the green “Ready” badge.', 'Cliquez sur Installer / Démarrer et attendez le voyant vert « Prêt ».', 'Pulsa Instalar / Iniciar y espera al estado verde.'),
        tr('Double-click any document in Files to edit it.', 'Double-cliquez ensuite sur n’importe quel document dans Fichiers.', 'Haz doble clic en cualquier documento en Archivos.'),
      ],
    },
    firefox: {
      title: tr('Built-in Firefox', 'Navigateur Firefox intégré', 'Navegador Firefox integrado'),
      what: tr('Opens a private Firefox browser running inside IsrBox, useful to browse safely or access your home devices remotely.', 'Lance un navigateur Firefox directement dans IsrBox pour surfer isolément ou ouvrir vos appareils locaux à distance.', 'Abre un Firefox privado dentro de IsrBox para navegar de forma aislada.'),
      steps: [
        tr('Turn Firefox on and pick which users can open it.', 'Activez Firefox et cochez les utilisateurs autorisés.', 'Activa Firefox y elige qué usuarios pueden abrirlo.'),
        tr('Optionally set a daily time limit per user.', 'Vous pouvez fixer une limite de temps par jour pour chaque personne.', 'Opcionalmente fija un límite diario por persona.'),
      ],
    },
    chat: {
      title: tr('IsrBox Chat & Federation', 'Messagerie & Lien entre serveurs', 'Chat y Conexión entre servidores'),
      what: tr('Chat instantly with users on this IsrBox, or securely link two IsrBox servers together (e.g. home and office).', 'Permet de discuter entre utilisateurs de cette IsrBox, et même de relier deux IsrBox entre elles (ex : maison et famille).', 'Permite chatear entre usuarios de esta IsrBox o enlazar dos servidores IsrBox.'),
      steps: [
        tr('Give your server a friendly name (e.g. “Home”).', 'Donnez un nom simple à votre serveur (ex : « Maison »).', 'Pon un nombre sencillo a tu servidor.'),
        tr('To connect another IsrBox, share your pairing code and click Add Server.', 'Pour relier un autre IsrBox, échangez le code d’appairage et ajoutez-le.', 'Para enlazar otra IsrBox, comparte el código de emparejamiento.'),
      ],
    },
    monitoring: {
      title: tr('Server Health & Logs', 'Santé du serveur & Journaux', 'Salud del servidor y Registros'),
      what: tr('Shows live processor, memory and disk usage, plus which services are running and recent admin actions.', 'Affiche en direct si votre serveur tourne bien (processeur, mémoire, disque) et l’historique des actions.', 'Muestra en directo el rendimiento del servidor y el historial de acciones.'),
      steps: [
        tr('Green = everything is healthy; Orange/Red = check disk space or restart a service.', 'Vert = tout va bien ; Orange/Rouge = vérifiez l’espace disque ou redémarrez un service.', 'Verde = todo bien; Naranja/Rojo = revisa espacio o reinicia el servicio.'),
      ],
    },
    pro_license: {
      title: tr('IsrBox Pro License & Updates', 'Licence IsrBox Pro & Mises à jour', 'Licencia Pro y Actualizaciones'),
      what: tr('Unlocks up to 25–50 users, automatic updates, remote management and cloud services with your IsrGo key.', 'Active votre formule Pro (plus d’utilisateurs, mises à jour automatiques, accès à distance et services Cloud).', 'Activa tu plan Pro con actualizaciones automáticas, acceso remoto y servicios Cloud.'),
      steps: [
        tr('Paste your license key from isrgo.com/portal and click Activate.', 'Collez votre clé reçue sur isrgo.com/portal puis cliquez sur Activer.', 'Pega tu clave de isrgo.com/portal y pulsa Activar.'),
        tr('Turn on Automatic Updates to always stay up to date without doing anything.', 'Activez les mises à jour automatiques pour rester à jour sans rien faire.', 'Activa las actualizaciones automáticas para olvidarte.'),
      ],
    },
    pro_cloud_sub: {
      title: tr('My Web Address (*.isrgo.com)', 'Mon adresse web personnelle', 'Mi dirección web personal'),
      what: tr('Gives your IsrBox a short, easy-to-remember web address (like dupont.isrgo.com) with automatic HTTPS padlock.', 'Donne à votre IsrBox une adresse courte facile à retenir (ex : dupont.isrgo.com) avec le cadenas HTTPS automatique.', 'Da a tu IsrBox una dirección corta (ej. dupont.isrgo.com) con HTTPS automático.'),
      steps: [
        tr('Type a short name (3 to 6 letters or numbers).', 'Tapez un nom court de 3 à 6 caractères (lettres ou chiffres).', 'Escribe un nombre corto de 3 a 6 caracteres.'),
        tr('Click Activate — everything is configured automatically in a few seconds.', 'Cliquez sur Activer : tout se configure tout seul en quelques secondes.', 'Pulsa Activar y todo se configura solo.'),
        tr('Need to change it later? You can rename it once per year.', 'Besoin de changer plus tard ? Vous pouvez la renommer 1 fois par an.', 'Si cambias de idea, puedes renombrarla 1 vez al año.'),
      ],
    },
    pro_cloud_alias: {
      title: tr('My Own Domain Name (Pro+)', 'Mon propre nom de domaine', 'Mi propio dominio'),
      what: tr('Lets you use your own domain name (like mycompany.com) for your IsrBox link and Pro emails, linked to your isrgo.com address.', 'Permet d’utiliser votre propre nom de domaine (ex : monentreprise.com) pour vos e-mails et votre accès, relié à votre adresse isrgo.com.', 'Permite usar tu propio dominio (ej. miempresa.com) vinculado a tu dirección isrgo.com.'),
      steps: [
        tr('First activate your short isrgo.com address above.', 'Activez d’abord votre adresse courte isrgo.com juste au-dessus.', 'Primero activa tu dirección isrgo.com arriba.'),
        tr('At your domain provider (OVH, Cloudflare, GoDaddy…), add the A and MX records shown below.', 'Chez votre fournisseur de domaine (OVH, Cloudflare…), ajoutez les 2 lignes DNS ci-dessous.', 'En tu proveedor de dominio, añade los registros A y MX indicados abajo.'),
        tr('Enter your domain name here and click Attach.', 'Saisissez votre domaine ici puis cliquez sur Attacher.', 'Escribe tu dominio aquí y pulsa Vincular.'),
      ],
    },
    pro_cloud_tunnel: {
      title: tr('Remote Access (Zero Router Setup)', 'Accès depuis l’extérieur (sans toucher à la box)', 'Acceso desde fuera (sin abrir puertos)'),
      what: tr('Opens your IsrBox safely from your phone, office or vacation — without opening any port or touching your Internet router.', 'Permet d’ouvrir votre IsrBox depuis votre téléphone ou en voyage, sans aucun réglage compliqué sur votre box Internet.', 'Abre tu IsrBox desde el móvil o de viaje sin configurar tu router.'),
      steps: [
        tr('Select your web address in the dropdown list.', 'Choisissez votre adresse web dans la liste.', 'Elige tu dirección web en la lista.'),
        tr('Click Activate and wait 5 seconds.', 'Cliquez sur Activer et patientez 5 secondes.', 'Pulsa Activar y espera 5 segundos.'),
        tr('Click the green link to open your IsrBox from anywhere!', 'Cliquez sur le lien pour accéder à votre IsrBox depuis n’importe où !', '¡Abre el enlace desde cualquier lugar!'),
      ],
    },
    pro_cloud_ddns: {
      title: tr('Auto Home IP Update (DDNS)', 'Mise à jour automatique de l’IP maison', 'Actualización automática de IP'),
      what: tr('Automatically updates your home.domain address whenever your Internet provider changes your home IP.', 'Met à jour tout seul votre adresse « home.domaine » dès que votre opérateur Internet change l’adresse IP de votre maison.', 'Actualiza sola tu dirección home.dominio cuando cambia tu IP de casa.'),
      steps: [
        tr('Check the box and click Save.', 'Cochez simplement la case puis cliquez sur Enregistrer.', 'Marca la casilla y pulsa Guardar.'),
        tr('Useful if you connect with WireGuard VPN from outside.', 'Pratique si vous utilisez aussi le VPN WireGuard depuis l’extérieur.', 'Muy útil si usas VPN WireGuard desde fuera.'),
      ],
    },
    pro_cloud_backup: {
      title: tr('Cloud Snapshots & Restore (7 kept)', 'Sauvegarde dans le cloud (Snapshots)', 'Snapshots en la nube (7 guardados)'),
      what: tr('Your first backup is complete, then each new backup only sends changes as an encrypted snapshot. The last 7 snapshots are kept automatically.', 'La 1re sauvegarde est complète, puis les suivantes n’envoient que les nouveautés (snapshots chiffrés). Les 7 derniers snapshots sont gardés automatiquement.', 'La 1.ª copia es completa y las siguientes solo envían cambios (7 snapshots guardados).'),
      steps: [
        tr('Open “What to back up?” to pick Files/Shares, Database, and/or System settings.', 'Ouvrez « Que sauvegarder ? » pour choisir vos fichiers/partages, la base de données et/ou les réglages.', 'Abre « ¿Qué guardar? » para elegir archivos, base de datos o ajustes.'),
        tr('Choose a secret password (keep it safe!) and click Save / Backup.', 'Choisissez un mot de passe secret (à conserver !) puis lancez la sauvegarde.', 'Elige una contraseña secreta y lanza la copia.'),
        tr('To restore, click ♻️ Restore on any snapshot (or import a file downloaded from isrgo.com/portal on a fresh IsrBox) and pick what to recover.', 'Pour restaurer, cliquez sur ♻️ Restaurer sur le snapshot voulu (ou importez un fichier téléchargé depuis isrgo.com/portal sur une nouvelle IsrBox) et cochez ce que vous voulez récupérer.', 'Para restaurar, pulsa ♻️ Restaurar en cualquier snapshot o importa un archivo descargado del portal.'),
      ],
    },
    pro_cloud_alerts: {
      title: tr('24/7 Email Alerts', 'Alertes automatiques 24h/24', 'Alertas 24/7 por correo'),
      what: tr('Sends you an email right away if your IsrBox goes offline, runs low on disk space, or if a backup fails.', 'Vous prévient tout de suite par e-mail si votre IsrBox est coupée, si le disque est presque plein ou si une sauvegarde échoue.', 'Te avisa al instante por correo si tu IsrBox se desconecta o falta espacio.'),
      steps: [
        tr('Click Configure to choose your alert email and disk threshold on isrgo.com/portal.', 'Cliquez sur Régler pour choisir votre adresse e-mail d’alerte sur isrgo.com/portal.', 'Pulsa Configurar para elegir tu correo de alerta.'),
      ],
    },
    pro_cloud_mail: {
      title: tr('Pro Email Addresses', 'Mes adresses e-mail Pro', 'Mis correos Pro'),
      what: tr('Create real email addresses with your own domain (like john@dupont.isrgo.com) that work automatically inside IsrBox Mail.', 'Créez de vraies adresses e-mail professionnelles qui se branchent toutes seules dans l’application Mail d’IsrBox.', 'Crea correos profesionales que se configuran solos en IsrBox Mail.'),
      steps: [
        tr('Click “New address”, enter the name before @, a password and disk size in GB.', 'Cliquez sur « Nouvelle adresse », tapez le nom avant @, un mot de passe et la taille en Go.', 'Pulsa « Nueva dirección », escribe el nombre, contraseña y tamaño en GB.'),
        tr('Select an IsrBox user to auto-configure their Mail app in 1 click!', 'Choisissez un utilisateur IsrBox pour configurer sa boîte Mail automatiquement !', 'Elige un usuario IsrBox para configurar su correo en 1 clic.'),
      ],
    },
    pro_remote_portal: {
      title: tr('Remote Management Portal', 'Gérer cette IsrBox à distance', 'Gestión remota desde el portal'),
      what: tr('Lets you check and manage your home IsrBox from your isrgo.com/portal account, without opening any port on your router.', 'Permet de surveiller et gérer votre IsrBox depuis votre compte isrgo.com/portal, sans ouvrir aucun port sur votre box.', 'Permite controlar tu IsrBox desde isrgo.com/portal sin abrir puertos.'),
      steps: [
        tr('Give this IsrBox a clear name (e.g. “Home”) and click Activate.', 'Donnez un nom simple à cette IsrBox (ex : « Maison ») puis cliquez sur Activer.', 'Pon un nombre a esta IsrBox y pulsa Activar.'),
        tr('Open isrgo.com/portal to see it live.', 'Ouvrez ensuite isrgo.com/portal : votre machine apparaît en direct.', 'Abre isrgo.com/portal para verla en directo.'),
      ],
    },
    pro_branding: {
      title: tr('White-Label Branding', 'Personnaliser le nom et les couleurs', 'Marca blanca'),
      what: tr('Replaces the “IsrBox” name and accent color with your own family or company name across every user’s desktop.', 'Remplace le nom « IsrBox » et la couleur principale par le nom de votre famille ou entreprise pour tous les utilisateurs.', 'Cambia el nombre « IsrBox » y el color por los de tu familia o empresa.'),
      steps: [
        tr('Type your custom name and pick a color.', 'Écrivez votre nom personnalisé et choisissez une couleur.', 'Escribe tu nombre y elige un color.'),
        tr('Click Save — the change applies immediately.', 'Cliquez sur Enregistrer : le changement est immédiat.', 'Pulsa Guardar: el cambio se aplica al instante.'),
      ],
    },
  };
}

function isrAdmHelpBtn(key, customObj = null) {
  let k = String(key || '');
  if (customObj && typeof customObj === 'object') {
    window.__isrAdmHelpSeq += 1;
    k = '__c_' + window.__isrAdmHelpSeq;
    window.__isrAdmCustomHelp[k] = customObj;
  }
  return `<button type="button" class="adm-q-btn" data-adm-help="${escHtml(k)}" title="${escHtml(typeof fwTri === 'function' ? fwTri('Help & guide', 'Aide & petit tuto', 'Ayuda y guía') : 'Aide & petit tuto')}" aria-label="Aide">?</button>`;
}
window.isrAdmHelpBtn = isrAdmHelpBtn;

(function initAdmHelpPopover() {
  if (window.__isrAdmHelpBound) return;
  window.__isrAdmHelpBound = true;
  let activeBtn = null;

  function getPop() {
    let pop = document.getElementById('adm-help-popover');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'adm-help-popover';
      pop.setAttribute('role', 'dialog');
      document.body.appendChild(pop);
    }
    return pop;
  }

  function closePop() {
    const pop = document.getElementById('adm-help-popover');
    if (pop) pop.classList.remove('is-open');
    if (activeBtn) { activeBtn.classList.remove('is-open'); activeBtn = null; }
  }
  window.isrAdmCloseHelp = closePop;

  function openPop(btn) {
    const key = btn.getAttribute('data-adm-help') || '';
    const docs = admHelpGetDocs();
    const doc = (window.__isrAdmCustomHelp && window.__isrAdmCustomHelp[key]) || docs[key];
    if (!doc) return;
    if (activeBtn === btn) { closePop(); return; }
    closePop();
    activeBtn = btn;
    btn.classList.add('is-open');

    const pop = getPop();
    const steps = Array.isArray(doc.steps) ? doc.steps : [];
    const stepsLbl = typeof fwTri === 'function' ? fwTri('Quick guide', 'Petit tuto', 'Guía rápida') : 'Petit tuto';
    pop.innerHTML = `
      <div class="adm-hp-head">
        <div class="adm-hp-title"><span>💡</span><span>${escHtml(doc.title || 'Aide')}</span></div>
        <button type="button" class="adm-hp-close" aria-label="Fermer">✕</button>
      </div>
      ${doc.what ? `<p class="adm-hp-what">${escHtml(doc.what)}</p>` : ''}
      ${steps.length ? `
        <div class="adm-hp-steps-lbl">📖 ${escHtml(stepsLbl)}</div>
        <ol class="adm-hp-steps">${steps.map((s, i) => `<li><span class="adm-hp-step-n">${i + 1}</span><span>${escHtml(s)}</span></li>`).join('')}</ol>
      ` : ''}
      ${doc.tip ? `<div class="adm-hp-tip">${doc.tip}</div>` : ''}
    `;
    pop.querySelector('.adm-hp-close')?.addEventListener('click', closePop);
    pop.classList.add('is-open');

    const r = btn.getBoundingClientRect();
    const pw = pop.offsetWidth || 340;
    const ph = pop.offsetHeight || 220;
    let left = r.left - 12;
    let top = r.bottom + 8;
    if (left + pw > window.innerWidth - 12) left = window.innerWidth - pw - 12;
    if (left < 12) left = 12;
    if (top + ph > window.innerHeight - 12) top = Math.max(12, r.top - ph - 8);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }

  document.addEventListener('click', (ev) => {
    const qBtn = ev.target.closest('.adm-q-btn[data-adm-help]');
    if (qBtn) {
      ev.preventDefault();
      ev.stopPropagation();
      openPop(qBtn);
      return;
    }
    const pop = document.getElementById('adm-help-popover');
    if (pop && pop.classList.contains('is-open') && !ev.target.closest('#adm-help-popover')) {
      closePop();
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closePop();
  });
})();

function admGuessHelpKey(tab, headingText) {
  const h = String(headingText || '').toLowerCase();
  if (/fail2ban|brute/.test(h)) return 'fail2ban';
  if (/2fa|auth|totp|politique|policy/.test(h)) return 'policy_2fa';
  if (/certificat.*local|root ca|autorit/.test(h)) return 'local_ca';
  if (/ssl|let'?s encrypt|tls/.test(h)) return 'ssl';
  if (/pare-feu|firewall|r[èe]gles|rules/.test(h)) return 'firewall';
  if (/mode r[ée]seau|network mode|gateway|passerelle|dhcp/.test(h)) return 'net_mode';
  if (/quickconnect/.test(h)) return 'quickconnect';
  if (/wireguard|vpn|peer/.test(h)) return 'wireguard';
  if (/webdav/.test(h)) return 'webdav';
  if (/hors-site|off-site|3-2-1|rsync/.test(h)) return 'backup_offsite';
  if (/planif|schedule|r[ée]tention|retention/.test(h)) return 'backup_schedule';
  if (/sauvegarde|backup/.test(h)) return 'backups';
  if (/disque|disk|stockage|mount|partition/.test(h)) return 'disk';
  if (/groupe|group/.test(h)) return 'groups';
  if (/utilisateur|user|admin/.test(h)) return 'users';
  if (/store|catalogue|pr[ée]r[ée]glage|preset/.test(h)) return 'store';
  if (/t[âa]che|task/.test(h) && tab === 'ai') return 'ai_tasks';
  if (/rapport|report/.test(h) && tab === 'ai') return 'ai_tasks';
  if (/ollama|mod[èe]le|model|ia |local ai/.test(h)) return 'ai_engine';
  if (/office|collabora/.test(h)) return 'office';
  if (/firefox/.test(h)) return 'firefox';
  if (/chat|f[ée]d[ée]ration|identit/.test(h)) return 'chat';
  if (/licence|license|pro/.test(h)) return 'pro_license';
  const fallback = {
    users: 'users', groups: 'groups', backups: 'backups', disk: 'disk',
    security: 'net_mode', firewall: 'firewall', vpn: 'wireguard',
    store: 'store', ai: 'ai_engine', office: 'office', firefox: 'firefox',
    chat: 'chat', monitoring: 'monitoring', pro: 'pro_license',
  };
  return fallback[tab] || '';
}

function admDecorateAdminCards(box, tab) {
  if (!box || tab === 'overview') return;
  const docs = admHelpGetDocs();
  // Attach plain-language "?" button to any card heading that doesn't have one yet
  box.querySelectorAll('.card > .card-header h2, .sec-card > .sec-card-head h3, .adm-card > h3, .adm-card > .adm-card-top h3').forEach(h => {
    if (h.querySelector('.adm-q-btn') || h.closest('.adm-card-top')?.querySelector('.adm-q-btn')) return;
    const key = admGuessHelpKey(tab, h.textContent || '');
    if (!key || !docs[key]) return;
    const card = h.closest('.card, .sec-card, .adm-card');
    // Look for any purely explanatory verbose muted paragraph right under header and tuck it into the "?" tip!
    let extraTip = '';
    if (card) {
      card.querySelectorAll(':scope > p, :scope > .sec-sub, :scope > .adm-sub, :scope > div[style*="color:var(--win-muted)"]').forEach(el => {
        if (el.querySelector('input, button, select, textarea, a, table, form, details')) return;
        const txt = (el.textContent || '').trim();
        if (txt.length >= 75 && !el.hasAttribute('data-adm-keep')) {
          if (!extraTip) extraTip = txt;
          el.style.display = 'none';
        }
      });
    }
    const base = docs[key];
    const tmp = document.createElement('span');
    tmp.innerHTML = extraTip
      ? isrAdmHelpBtn('', { title: base.title, what: base.what, steps: base.steps, tip: escHtml(extraTip) })
      : isrAdmHelpBtn(key);
    const btn = tmp.firstElementChild;
    if (btn) h.appendChild(btn);
  });
}

// Global loading spinner ("petite roue") for long-running Administration & Pro operations
let _admBusyCount = 0;
window.isrAdmSetBusy = function(active, label, sub) {
  let pill = document.getElementById('adm-busy-pill');
  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'adm-busy-pill';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.innerHTML = `<span class="adm-spinner lg"></span><div><span class="adm-busy-lbl"></span><span class="adm-busy-sub"></span></div>`;
    document.body.appendChild(pill);
  }
  if (active) {
    _admBusyCount++;
    const lblEl = pill.querySelector('.adm-busy-lbl');
    const subEl = pill.querySelector('.adm-busy-sub');
    if (lblEl) lblEl.textContent = label || (typeof fwTri === 'function' ? fwTri('Working…', 'Opération en cours…', 'Procesando…') : 'Opération en cours…');
    if (subEl) {
      subEl.textContent = sub || '';
      subEl.style.display = sub ? 'block' : 'none';
    }
    pill.classList.add('is-open');
  } else {
    _admBusyCount = Math.max(0, _admBusyCount - 1);
    if (_admBusyCount === 0) pill.classList.remove('is-open');
  }
};

window.isrAdmBtnBusy = async function(btn, busyLabel, fn, bannerSub) {
  const lbl = busyLabel || (typeof fwTri === 'function' ? fwTri('Working…', 'En cours…', 'Procesando…') : 'En cours…');
  let origHtml = '';
  let origDisabled = false;
  if (btn) {
    if (btn.dataset.admBusy === '1') return;
    btn.dataset.admBusy = '1';
    origHtml = btn.innerHTML;
    origDisabled = !!btn.disabled;
    btn.disabled = true;
    btn.classList.add('adm-btn-loading');
    btn.innerHTML = `<span class="adm-spinner"></span><span>${escHtml(lbl)}</span>`;
  }
  window.isrAdmSetBusy(true, lbl, bannerSub || '');
  try {
    return await fn();
  } finally {
    window.isrAdmSetBusy(false);
    if (btn) {
      delete btn.dataset.admBusy;
      btn.classList.remove('adm-btn-loading');
      btn.innerHTML = origHtml;
      btn.disabled = origDisabled;
    }
  }
};



async function openAdminPeerQr(username) {
  const fd = new FormData();
  fd.append('csrf', CSRF_TOKEN);
  fd.append('action', 'ajax_admin');
  fd.append('sub_action', 'wg_peer_config');
  fd.append('user', username);
  const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
  const j = await r.json();
  if (!j.ok) { showToast(j.error || 'Error', 'err'); return; }
  showWgConfigModal(j);
}

function syncAdminTrayPills(st) {
  if (!st || !st.services) return;
  const smb = document.getElementById('tray-pill-smb');
  const vpn = document.getElementById('tray-pill-vpn');
  if (smb) {
    const ok = !!st.services.smbd;
    smb.className = 'tray-pill ' + (ok ? 'on' : 'off');
    smb.textContent = 'SMB : ' + (ok ? 'OK' : 'OFF');
  }
  if (vpn) {
    const ok = !!st.services.wg;
    vpn.className = 'tray-pill ' + (ok ? 'on' : 'off');
    vpn.textContent = 'VPN : ' + (ok ? 'OK' : 'OFF');
  }
}

function admGetTabMeta(tab) {
  const map = {
    overview: {
      ico: '🏠', catKey: null,
      sub: fwTri('Server health, active services and quick administrative actions.', 'Santé du serveur, services actifs et actions rapides.', 'Estado del servidor, servicios activos y acciones rápidas.')
    },
    users: {
      ico: '👤', catKey: 'adm_cat_accounts',
      sub: fwTri('Manage Samba/Web accounts, disk quotas, passwords and Firefox access.', 'Gérez les comptes Samba/Web, quotas disque, mots de passe et accès Firefox.', 'Gestiona cuentas Samba/Web, cuotas de disco, contraseñas y acceso a Firefox.')
    },
    groups: {
      ico: '👥', catKey: 'adm_cat_accounts',
      sub: fwTri('Organize shared folders, team memberships and group quotas.', 'Organisez les dossiers partagés, membres d\'équipe et quotas de groupe.', 'Organiza carpetas compartidas, miembros y cuotas de grupo.')
    },
    disk: {
      ico: '💿', catKey: 'adm_cat_storage',
      sub: fwTri('Configure /data and backup storage paths across mounted partitions.', 'Configurez les chemins de données (/data) et de sauvegardes sur vos disques.', 'Configura las rutas de datos (/data) y copias en las particiones montadas.')
    },
    backups: {
      ico: '💾', catKey: 'adm_cat_storage',
      sub: fwTri('Run snapshots, restore files/users and configure automatic schedules.', 'Créez des instantanés, restaurez des comptes/partages et planifiez les sauvegardes.', 'Crea instantáneas, restaura archivos/usuarios y programa copias automáticas.')
    },
    security: {
      ico: '🛡️', catKey: 'adm_cat_network',
      sub: fwTri('Firewall rules, LAN / Internet mode, 2FA, TLS/HSTS, Let\'s Encrypt SSL and Fail2ban policy.', 'Pare-feu iptables, mode LAN / Internet, 2FA, TLS/HSTS, SSL Let\'s Encrypt et réglages Fail2ban.', 'Cortafuegos iptables, modo LAN / Internet, 2FA, TLS/HSTS, SSL Let\'s Encrypt y reglas Fail2ban.')
    },
    vpn: {
      ico: '🔒', catKey: 'adm_cat_network',
      sub: fwTri('QuickConnect remote access, WireGuard VPN tunnels and HTTPS WebDAV network drive.', 'Accès distant QuickConnect, VPN WireGuard et serveur WebDAV HTTPS (lecteur réseau).', 'Acceso remoto QuickConnect, VPN WireGuard y servidor WebDAV HTTPS (unidad de red).')
    },
    store: {
      ico: '🏪', catKey: 'adm_cat_apps',
      sub: fwTri('Enable/disable applications, install Linux server modules and control access per group or user.', 'Activez ou désactivez les applications, installez les modules Linux et gérez les droits par groupe ou utilisateur.', 'Activa o desactiva aplicaciones, instala módulos Linux y controla el acceso por grupo o usuario.')
    },
    ai: {
      ico: '✨', catKey: 'adm_cat_apps',
      sub: fwTri('100% local CPU-ready AI assistant (Ollama), model manager, CPU limits and optional LAN GPU mode.', 'Assistant IA 100 % local sans carte graphique (Ollama), gestion des modèles, limites CPU et mode serveur LAN.', 'Asistente IA 100 % local sin GPU (Ollama), gestión de modelos, límites CPU y modo servidor LAN.')
    },
    office: {
      ico: '📊', catKey: 'adm_cat_apps',
      sub: fwTri('Native Collabora Online (CODE) suite for Word, Excel and PowerPoint.', 'Suite Collabora Online (LibreOffice) intégrée pour Word, Excel et PowerPoint.', 'Suite Collabora Online (LibreOffice) integrada para Word, Excel y PowerPoint.')
    },
    firefox: {
      ico: '🦊', catKey: 'adm_cat_apps',
      sub: fwTri('Isolated remote Firefox sessions, RAM/CPU limits and daily quotas.', 'Sessions Firefox isolées, limites RAM/CPU et quotas journaliers.', 'Sesiones remotas de Firefox aisladas, límites RAM/CPU y cuotas diarias.')
    },
    chat: {
      ico: '💬', catKey: 'adm_cat_apps',
      sub: fwTri('Local messaging & peer-to-peer federation between paired IsrBox servers.', 'Messagerie locale et fédération sécurisée entre serveurs IsrBox appairés.', 'Mensajería local y federación entre servidores IsrBox emparejados.')
    },
    monitoring: {
      ico: '📈', catKey: 'adm_cat_system',
      sub: fwTri('Live CPU, RAM, SMB sessions, network traffic, Fail2ban jails and audit trail.', 'CPU, RAM, sessions SMB actives, trafic réseau, jails Fail2ban et journal d\'audit en direct.', 'CPU, RAM, sesiones SMB activas, tráfico de red, jails Fail2ban y registro de auditoría en vivo.')
    },
    pro: {
      ico: '👑', catKey: 'adm_cat_system',
      sub: fwTri('Manage IsrBox Community / Pro edition, Ed25519 license key and modular Pro packs.', 'Gérez l\'édition IsrBox Community / Pro, votre clé de licence signée Ed25519 et vos modules Pro.', 'Gestiona la edición IsrBox Pro, la clave de licencia Ed25519 y los módulos Pro.')
    },
  };
  if (map[tab]) return map[tab];
  const proTabs = (window.ISRBOX_PRO && Array.isArray(window.ISRBOX_PRO.admin_tabs)) ? window.ISRBOX_PRO.admin_tabs : [];
  const pt = proTabs.find(x => x.id === tab);
  if (pt) return { ico: pt.icon || '👑', catKey: 'adm_cat_pro', sub: pt.label || pt.id, customTitle: pt.label || pt.id };
  return map.overview;
}

function _admNormalizeRoute(tab, subTab = null) {
  let tName = tab || 'overview';
  let sub = subTab || null;
  if (tName === 'firewall') {
    tName = 'security';
    if (!sub) sub = 'firewall';
  }
  return { tab: tName, subTab: sub };
}

function admNavTo(tab, subTab = null) {
  const norm = _admNormalizeRoute(tab, subTab);
  for (const m of windowsRegistry.values()) {
    if (m.type === 'admin') {
      m.adminActiveTab = norm.tab;
      if (norm.tab === 'security' && norm.subTab) m.secSubTab = norm.subTab;
      if (norm.tab === 'vpn' && norm.subTab) m.vpnSubTab = norm.subTab;
      if (norm.tab === 'monitoring' && norm.subTab) m.monSubTab = norm.subTab;
      if (norm.tab === 'ai' && norm.subTab) m.aiSubTab = norm.subTab;
      renderAdminHub(m);
      return;
    }
  }
  if (typeof openAdminWindow === 'function') openAdminWindow(norm.tab, norm.subTab);
}
window.admNavTo = admNavTo;

function syncAdminSidebarBadges(b, d) {
  const setTxt = (sel, val) => { const el = b.querySelector(sel); if (el) el.textContent = val; };
  const setDot = (sel, cls) => {
    const el = b.querySelector(sel);
    if (!el) return;
    el.className = 'adm-nav-dot' + (cls ? ' ' + cls : '');
  };
  const users = d.users || [];
  const groups = d.groups || [];
  const backups = d.backups || [];
  const diskPct = parseInt(d.disk?.used_pct ?? -1, 10);
  setTxt('.adm-badge-users', String(users.length));
  setTxt('.adm-badge-groups', String(groups.length));
  setTxt('.adm-badge-backups', String(backups.length));
  setTxt('.adm-badge-disk', diskPct >= 0 ? `${diskPct}%` : '—');
  if (d.chat && Array.isArray(d.chat.peers)) {
    setTxt('.adm-badge-chat', d.chat.peers.length ? `${d.chat.peers.length}` : '');
  }
  if (d.app_store && Number.isFinite(d.app_store.total_count) && d.app_store.total_count > 0) {
    setTxt('[data-abdg="store"]', `${d.app_store.enabled_count}/${d.app_store.total_count}`);
  }

  const fwIn = d.firewall?.chains?.INPUT;
  const fwPolicy = String(fwIn?.policy || d.firewall?.policy || '').toUpperCase();
  const sec = d.security || {};
  const f2bOn = !!(sec.settings?.fail2ban_enabled || sec.fail2ban?.active);
  setDot('.adm-dot-security', (fwPolicy === 'DROP' || f2bOn) ? 'on' : ((sec.settings || fwPolicy) ? 'warn' : ''));

  const wgAct = !!(d.wireguard?.active || d.services?.wg);
  const qcAct = !!(d.quickconnect?.hub?.active || d.quickconnect?.client?.online);
  const wdOn = !!(d.webdav?.active || d.webdav?.enabled);
  setDot('.adm-dot-vpn', (wgAct || qcAct || wdOn) ? 'on' : ((d.wireguard || d.webdav) ? 'off' : ''));

  const off = d.office || {};
  setDot('.adm-dot-office', off.ready ? 'on' : (off.enabled ? 'warn' : (off.installed ? 'off' : '')));

  const ai = d.ai || {};
  setDot('.adm-dot-ai', ai.ready ? 'on' : ((ai.pull?.running || ai.config?.enabled) ? 'warn' : (ai.installed ? 'off' : '')));

  const ff = d.firefox || {};
  const ffEn = ff.limits ? (ff.limits.enabled !== false) : null;
  setDot('.adm-dot-firefox', ffEn === null ? '' : (ffEn ? 'on' : 'off'));
}

function admGetSectionForTab(tab) {
  if (!tab || tab === 'overview') return 'overview';
  if (tab === 'users' || tab === 'groups') return 'accounts';
  if (tab === 'backups' || tab === 'disk') return 'storage';
  if (tab === 'security' || tab === 'firewall' || tab === 'vpn') return 'network_sec';
  if (tab === 'store' || tab === 'ai' || tab === 'office' || tab === 'firefox' || tab === 'chat') return 'apps';
  if (tab === 'monitoring') return 'monitoring';
  return 'pro'; // 'pro' + dynamic Pro module tabs
}

function admGetSectionMeta(sec) {
  const map = {
    overview:    { ico: '🏠', title: fwTri('Home', 'Accueil', 'Inicio'), sub: fwTri('Choose a category to configure your IsrBox.', 'Choisissez une catégorie ci-dessous.', 'Elige una categoría abajo.') },
    accounts:    { ico: '👥', title: fwTri('Accounts', 'Comptes', 'Cuentas'), sub: fwTri('Manage people and shared folders.', 'Gérez les personnes et les dossiers communs.', 'Gestiona personas y carpetas compartidas.') },
    storage:     { ico: '💾', title: fwTri('Storage', 'Stockage', 'Almacenamiento'), sub: fwTri('Safety backups and hard drives.', 'Copies de secours et disques durs.', 'Copias de seguridad y discos duros.') },
    network_sec: { ico: '🛡️', title: fwTri('Network & Security', 'Réseau & Sécurité', 'Red y Seguridad'), sub: fwTri('Access, protection and encryption.', 'Accès, protection et sécurité.', 'Acceso, protección y seguridad.') },
    apps:        { ico: '🧩', title: fwTri('Applications', 'Applications', 'Aplicaciones'), sub: fwTri('Enable and configure your apps.', 'Activez et réglez vos applications.', 'Activa y ajusta tus aplicaciones.') },
    monitoring:  { ico: '📈', title: fwTri('Health & Logs', 'Santé & Journaux', 'Salud y Registros'), sub: fwTri('Live server status and history.', 'État du serveur en direct et historique.', 'Estado del servidor en directo e historial.') },
    pro:         { ico: '👑', title: 'IsrBox Pro', sub: fwTri('License, updates and cloud services.', 'Licence, mises à jour et services en ligne.', 'Licencia, actualizaciones y servicios.') },
  };
  return map[sec] || map.overview;
}

function admGetSectionPills(sec) {
  if (sec === 'accounts') return [
    { tab: 'users',  sub: null, ico: '👤', label: t('tab_users') || 'Utilisateurs', kw: 'users utilisateurs comptes quota password mot de passe admins' },
    { tab: 'groups', sub: null, ico: '👥', label: t('tab_groups') || 'Groupes', kw: 'groups groupes partages shares samba membres' },
  ];
  if (sec === 'storage') return [
    { tab: 'backups', sub: null, ico: '💾', label: t('tab_backups') || 'Sauvegardes', kw: 'backups sauvegardes snapshots restauration schedule planification retention' },
    { tab: 'disk',    sub: null, ico: '💿', label: t('tab_disk') || 'Disques', kw: 'disk disques stockage data partitions mount espace' },
  ];
  if (sec === 'network_sec') return [
    { tab: 'security', sub: 'network',      ico: '🌍', label: t('sub_sec_network') || 'Mode réseau', kw: 'mode reseau lan internet wan port https domaine exposition' },
    { tab: 'security', sub: 'firewall',     ico: '🔥', label: t('sub_sec_firewall') || 'Pare-feu', kw: 'firewall pare-feu iptables ports regles rules strict standard cartes reseau' },
    { tab: 'security', sub: 'policy',       ico: '🔐', label: t('sub_sec_policy') || '2FA & Politique', kw: 'politique 2fa totp auth fail2ban brute force hsts apache durcir' },
    { tab: 'security', sub: 'ssl',          ico: '🔒', label: t('sub_sec_ssl') || 'SSL', kw: 'ssl tls certificat letsencrypt https domaine renouveler' },
    { tab: 'vpn',      sub: 'quickconnect', ico: '⚡', label: 'QuickConnect', kw: 'quickconnect hub tunnel distant mobile qr code' },
    { tab: 'vpn',      sub: 'wg',           ico: '🛡️', label: 'WireGuard VPN', kw: 'wireguard wg0 vpn peers clients qr conf' },
    { tab: 'vpn',      sub: 'webdav',       ico: '🌐', label: 'WebDAV', kw: 'webdav lecteur reseau https windows drive macos linux' },
  ];
  if (sec === 'apps') return [
    { tab: 'store',   sub: null, ico: '🏪', label: t('tab_store') || 'App Store', kw: 'store magasin boutique apps applications permissions catalogue installer' },
    { tab: 'ai',      sub: null, ico: '✨', label: t('tab_ai') || 'IA Locale', kw: 'ai ia intelligence artificielle ollama local llm modeles taches rapports' },
    { tab: 'office',  sub: null, ico: '📊', label: 'Office', kw: 'office collabora libreoffice word excel powerpoint wopi documents' },
    { tab: 'firefox', sub: null, ico: '🦊', label: 'Firefox', kw: 'firefox navigateur browser novnc limites quota sessions' },
    { tab: 'chat',    sub: null, ico: '💬', label: 'Chat', kw: 'chat messagerie federation serveurs appairage peers salons' },
  ];
  if (sec === 'monitoring') return [
    { tab: 'monitoring', sub: 'dashboard', ico: '🎛️', label: t('sub_mon_dashboard') || 'Santé', kw: 'compteurs jauges cpu ram disque swap charge temperature sante uptime' },
    { tab: 'monitoring', sub: 'services',  ico: '🔌', label: t('sub_mon_services') || 'Services', kw: 'services led smbd apache mariadb api ssh fail2ban wireguard collabora' },
    { tab: 'monitoring', sub: 'network',   ico: '📡', label: t('sub_mon_network') || 'SMB & Réseau', kw: 'smb sessions partages reseau interfaces rx tx wireguard peers trafic' },
    { tab: 'monitoring', sub: 'fail2ban',  ico: '🛡️', label: 'Fail2ban', kw: 'fail2ban jails ip bannies ban unban brute force tentatives' },
    { tab: 'monitoring', sub: 'audit',     ico: '📜', label: t('sub_mon_audit') || 'Audit', kw: 'audit logs journaux historique actions admin' },
  ];
  if (sec === 'pro') {
    const out = [
      { tab: 'pro', sub: null, ico: '🔑', label: fwTri('License & Updates', 'Licence & MAJ', 'Licencia y MAJ'), kw: 'pro licence license edition pack ed25519 mise a jour auto', isPro: true },
    ];
    const proTabs = (window.ISRBOX_PRO && Array.isArray(window.ISRBOX_PRO.admin_tabs)) ? window.ISRBOX_PRO.admin_tabs : [];
    proTabs.forEach(pt => {
      out.push({
        tab: pt.id, sub: null, ico: pt.icon || '👑',
        label: pt.label || pt.id,
        kw: (pt.keywords || pt.label || pt.id) + ' pro cloud portal tunnel ddns backup marque blanche',
        isPro: true,
      });
    });
    return out;
  }
  return [];
}

function renderOverviewAdminTab(d) {
  const mon = d.monitoring || {};
  const cpuPct = Math.round(parseFloat(mon.cpu_pct || 0));
  const ramPct = Math.round(parseFloat(mon.ram_pct || 0));
  const diskPct = parseInt(d.disk?.used_pct || 0, 10);
  const users = d.users || [];
  const groups = d.groups || [];
  const backups = d.backups || [];
  const smbOn = !!d.services?.smbd;
  const fwIn = d.firewall?.chains?.INPUT;
  const fwPolicy = String(fwIn?.policy || d.firewall?.policy || 'ACCEPT').toUpperCase();
  const fwOn = fwPolicy === 'DROP';
  const net = d.network || {};
  const netMode = String(net.mode || 'lan').toLowerCase();
  const isWan = (netMode === 'internet' || netMode === 'gateway');
  const proActive = !!(window.ISRBOX_PRO && window.ISRBOX_PRO.pro_active);

  const issues = [];
  if (!smbOn) issues.push(fwTri('Samba stopped', 'Samba arrêté', 'Samba detenido'));
  if (diskPct >= 90) issues.push(fwTri(`Disk ${diskPct}% full`, `Disque à ${diskPct}%`, `Disco al ${diskPct}%`));
  if (isWan && !fwOn) issues.push(fwTri('Firewall open on Internet', 'Pare-feu ouvert sur Internet', 'Firewall abierto'));

  const hCls = !smbOn || diskPct >= 95 ? 'is-crit' : (issues.length ? 'is-warn' : '');
  const hIco = hCls === 'is-crit' ? '🔴' : (hCls === 'is-warn' ? '🟠' : '🟢');
  const hTitle = issues.length
    ? fwTri('Attention needed', 'Point d’attention détecté', 'Atención requerida')
    : fwTri('Your IsrBox is running smoothly', 'Votre IsrBox fonctionne parfaitement', 'Tu IsrBox funciona perfectamente');
  const hSub = issues.length
    ? issues.join(' · ')
    : `${d.hostname || 'IsrBox'}${d.ip ? ' · ' + d.ip : ''}${mon.uptime ? ' · ' + mon.uptime : ''} · ${isWan ? '🌍 Internet' : '🏠 LAN'}`;

  const tile = (tab, sub, ico, title, desc, stat, extraCls = '') => `
    <button type="button" class="adm-zen-tile ${extraCls}" onclick="admNavTo('${tab}'${sub ? `,'${sub}'` : ''})">
      <div class="adm-zen-tile-head">
        <div class="adm-zen-tile-ico">${ico}</div>
        <span style="font-size:.82rem;color:var(--win-muted)">→</span>
      </div>
      <div>
        <div class="adm-zen-tile-title">${escHtml(title)}</div>
        <div class="adm-zen-tile-desc">${escHtml(desc)}</div>
      </div>
      <div class="adm-zen-tile-stat"><span>${escHtml(stat)}</span></div>
    </button>`;

  return `
    <div class="adm-zen-health ${hCls}">
      <div class="adm-zen-health-top">
        <div class="adm-zen-status">
          <div class="adm-zen-badge-ico">${hIco}</div>
          <div>
            <h3>${escHtml(hTitle)}</h3>
            <p>${escHtml(hSub)}</p>
          </div>
        </div>
        <button type="button" class="adm-quick-btn" onclick="admNavTo('monitoring','dashboard')">📈 ${escHtml(fwTri('Live details', 'Détails en direct', 'Detalles'))}</button>
      </div>
      <div class="adm-zen-meters">
        <div class="adm-zen-meter">
          <div class="adm-zen-meter-top"><span>CPU</span><strong>${cpuPct}%</strong></div>
          <div class="bar ${cpuPct >= 90 ? 'crit' : (cpuPct >= 75 ? 'warn' : '')}"><div style="width:${Math.min(100, cpuPct)}%"></div></div>
        </div>
        <div class="adm-zen-meter">
          <div class="adm-zen-meter-top"><span>RAM</span><strong>${escHtml(mon.ram_used_gb ?? 0)} / ${escHtml(mon.ram_total_gb ?? 0)} Go (${ramPct}%)</strong></div>
          <div class="bar ${ramPct >= 90 ? 'crit' : (ramPct >= 80 ? 'warn' : '')}"><div style="width:${Math.min(100, ramPct)}%"></div></div>
        </div>
        <div class="adm-zen-meter">
          <div class="adm-zen-meter-top"><span>${escHtml(fwTri('Disk', 'Disque', 'Disco'))}</span><strong>${escHtml(d.disk?.used_gb ?? 0)} / ${escHtml(d.disk?.total_gb ?? 0)} Go (${diskPct}%)</strong></div>
          <div class="bar ${diskPct >= 95 ? 'crit' : (diskPct >= 80 ? 'warn' : '')}"><div style="width:${diskPct}%"></div></div>
        </div>
      </div>
    </div>

    <div class="adm-zen-grid">
      ${tile('users', null, '👥',
        fwTri('Accounts & Groups', 'Comptes & Groupes', 'Cuentas y Grupos'),
        fwTri('Create users, set passwords, quotas and shared folders.', 'Créer des utilisateurs, gérer mots de passe, quotas et dossiers partagés.', 'Crear usuarios, contraseñas, cuotas y carpetas.'),
        `${users.length} ${fwTri('users', 'utilisateurs', 'usuarios')} · ${groups.length} ${fwTri('groups', 'groupes', 'grupos')}`)}

      ${tile('backups', null, '💾',
        fwTri('Storage & Backups', 'Stockage & Sauvegardes', 'Almacenamiento y Copias'),
        fwTri('Configure disks, run backups and restore snapshots in 1 click.', 'Gérer vos disques, lancer des sauvegardes et restaurer en 1 clic.', 'Gestionar discos, copias de seguridad y restauración.'),
        `${backups.length} ${fwTri('backup(s)', 'sauvegarde(s)', 'copias')} · ${diskPct}% ${fwTri('used', 'utilisé', 'usado')}`)}

      ${tile('security', 'network', '🛡️',
        fwTri('Network & Security', 'Réseau & Sécurité', 'Red y Seguridad'),
        fwTri('LAN/Internet mode, firewall, SSL certificates, 2FA, VPN and WebDAV.', 'Mode LAN/Internet, pare-feu, SSL, 2FA, VPN et lecteur WebDAV.', 'Red LAN/Internet, firewall, SSL, 2FA, VPN y WebDAV.'),
        `${isWan ? '🌍 Internet' : '🏠 LAN'} · ${fwOn ? fwTri('Firewall ON', 'Pare-feu actif', 'Firewall ON') : fwTri('Firewall open', 'Pare-feu ouvert', 'Firewall abierto')}`)}

      ${tile('store', null, '🧩',
        fwTri('Applications', 'Applications', 'Aplicaciones'),
        fwTri('Enable or install apps, Local AI, Office, Firefox and Chat.', 'Activer ou installer vos apps, IA Locale, Office, Firefox et Chat.', 'Activar o instalar apps, IA Local, Office, Firefox y Chat.'),
        (d.app_store && d.app_store.total_count) ? `${d.app_store.enabled_count}/${d.app_store.total_count} ${fwTri('active apps', 'apps actives', 'apps activas')}` : fwTri('App Store & Modules', 'App Store & Modules', 'App Store'))}

      ${tile('monitoring', 'dashboard', '📈',
        fwTri('Health & Logs', 'Santé & Journaux', 'Salud y Registros'),
        fwTri('Watch live services, active SMB sessions, Fail2ban and audit log.', 'Surveiller les services, sessions SMB, Fail2ban et le journal d’audit.', 'Servicios en vivo, sesiones SMB, Fail2ban y auditoría.'),
        `Samba ${smbOn ? 'OK' : 'OFF'} · ${(mon.sessions || []).length} SMB`)}

      ${tile('pro', null, '👑',
        'IsrBox Pro & Cloud',
        fwTri('Manage Pro license, automatic updates, isrgo.com Cloud & Remote Portal.', 'Licence Pro, mises à jour automatiques, Cloud isrgo.com et Portail distant.', 'Licencia Pro, actualizaciones auto, Cloud y Portal remoto.'),
        proActive ? fwTri('Pro active', 'Édition Pro active', 'Pro activo') : fwTri('Community Edition', 'Édition Community', 'Edición Community'),
        'is-pro-tile')}
    </div>

    <div class="adm-zen-quick">
      <span class="adm-zen-quick-lbl">⚡ ${escHtml(fwTri('Quick actions', 'Actions rapides', 'Acciones rápidas'))}</span>
      <div class="adm-zen-quick-btns">
        <form onsubmit="handleAdminForm(event, this)" style="display:contents">
          <input type="hidden" name="sub_action" value="backup_manual">
          <button type="submit" class="adm-quick-btn">💾 ${escHtml(t('btn_bkp_now'))}</button>
        </form>
        <button type="button" class="adm-quick-btn" onclick="admNavTo('users')">👤 ${escHtml(fwTri('Add user', 'Gérer les comptes', 'Usuarios'))}</button>
        <button type="button" class="adm-quick-btn" onclick="admNavTo('monitoring','audit')">📜 ${escHtml(fwTri('Recent activity', 'Journal d’audit', 'Auditoría'))}</button>
      </div>
    </div>`;
}

function openAdminWindow(initialTab = 'overview', subTab = null) {
  if (!IS_ADMIN) return;
  const norm = _admNormalizeRoute(initialTab, subTab);
  const meta = createOSWindow({
    title: t('desk_admin'),
    icon: '🛡️',
    width: 1120,
    height: 720,
    type: 'admin',
    singletonKey: 'admin_hub'
  });
  if (!meta.bodyEl.hasChildNodes()) {
    const tpl = document.getElementById('tpl-admin-hub');
    if (tpl) meta.bodyEl.appendChild(tpl.content.cloneNode(true));
    meta.adminActiveTab = norm.tab;
    if (norm.tab === 'security' && norm.subTab) meta.secSubTab = norm.subTab;
    if (norm.tab === 'vpn' && norm.subTab) meta.vpnSubTab = norm.subTab;
    if (norm.tab === 'ai' && norm.subTab) meta.aiSubTab = norm.subTab;
    if (norm.tab === 'monitoring' && norm.subTab) meta.monSubTab = (norm.subTab === 'all' ? 'dashboard' : norm.subTab);
    meta._stopMonPoll = () => {
      if (meta._monPollTimer) {
        clearInterval(meta._monPollTimer);
        meta._monPollTimer = null;
      }
      if (meta._monVisHandler) {
        document.removeEventListener('visibilitychange', meta._monVisHandler);
        meta._monVisHandler = null;
      }
    };
    if (Array.isArray(meta.cleanups)) meta.cleanups.push(meta._stopMonPoll);

    const sideEl = meta.bodyEl.querySelector('.adm-sidebar');
    const colBtn = meta.bodyEl.querySelector('.adm-collapse-btn');
    if (sideEl && localStorage.getItem('isrbox_adm_collapsed') === '1') {
      sideEl.classList.add('is-collapsed');
    }
    if (colBtn && sideEl) {
      colBtn.onclick = () => {
        const isCol = sideEl.classList.toggle('is-collapsed');
        localStorage.setItem('isrbox_adm_collapsed', isCol ? '1' : '0');
      };
    }

    // 7-section sidebar navigation
    meta.bodyEl.querySelectorAll('.admin-tab-btn').forEach(btn => {
      btn.onclick = () => {
        meta.adminActiveTab = btn.dataset.atab;
        renderAdminHub(meta);
      };
    });

    // Global instant search across all 7 sections & every sub-tab
    const navSearch = meta.bodyEl.querySelector('.adm-nav-search');
    const srBox = meta.bodyEl.querySelector('.adm-search-results');
    const buildSearchIndex = () => {
      const items = [
        { tab: 'overview', sub: null, ico: '🏠', label: t('tab_overview') || 'Accueil', parent: '', hay: 'accueil overview dashboard sante home' },
      ];
      ['accounts', 'storage', 'network_sec', 'apps', 'monitoring', 'pro'].forEach(sec => {
        const sm = admGetSectionMeta(sec);
        admGetSectionPills(sec).forEach(p => {
          items.push({
            tab: p.tab, sub: p.sub, ico: p.ico, label: p.label, parent: sm.title,
            hay: (p.label + ' ' + sm.title + ' ' + (p.kw || '')).toLowerCase(),
          });
        });
      });
      return items;
    };
    if (navSearch && srBox) {
      const closeResults = () => { srBox.style.display = 'none'; srBox.innerHTML = ''; };
      navSearch.addEventListener('input', () => {
        const q = navSearch.value.trim().toLowerCase();
        if (!q) { closeResults(); return; }
        const hits = buildSearchIndex().filter(it => it.hay.includes(q)).slice(0, 10);
        if (!hits.length) {
          srBox.innerHTML = `<div style="padding:8px 10px;font-size:.77rem;color:var(--win-muted)">${escHtml(fwTri('No matching setting', 'Aucun réglage trouvé', 'Sin resultados'))}</div>`;
          srBox.style.display = 'flex';
          return;
        }
        srBox.innerHTML = hits.map((h, idx) => `
          <button type="button" class="adm-sr-item" data-sr-idx="${idx}">
            <span>${h.ico}</span>
            <span>${escHtml(h.label)}</span>
            ${h.parent ? `<small>${escHtml(h.parent)}</small>` : ''}
          </button>`).join('');
        srBox.style.display = 'flex';
        srBox.querySelectorAll('.adm-sr-item').forEach((bEl, idx) => {
          bEl.onclick = () => {
            const h = hits[idx];
            navSearch.value = '';
            closeResults();
            admNavTo(h.tab, h.sub);
          };
        });
      });
      navSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const first = srBox.querySelector('.adm-sr-item');
          if (first) { e.preventDefault(); first.click(); }
        } else if (e.key === 'Escape') {
          navSearch.value = '';
          closeResults();
        }
      });
      meta.bodyEl.addEventListener('click', (e) => {
        if (!e.target.closest('.adm-search-wrap')) closeResults();
      });
    }

    meta.bodyEl.querySelector('.admin-refresh-btn').onclick = () => refreshAdminStatus(meta);
    meta.bodyEl.querySelector('.admin-chk-upd-btn').onclick = () => checkAppUpdate(meta, false);
    meta.bodyEl.querySelector('.admin-do-upd-btn').onclick = () => runAppUpdate(meta);
    checkAppUpdate(meta, true);
  } else if (initialTab) {
    meta.adminActiveTab = norm.tab;
    if (norm.tab === 'security' && norm.subTab) meta.secSubTab = norm.subTab;
    if (norm.tab === 'vpn' && norm.subTab) meta.vpnSubTab = norm.subTab;
    if (norm.tab === 'ai' && norm.subTab) meta.aiSubTab = norm.subTab;
    if (norm.tab === 'monitoring' && norm.subTab) meta.monSubTab = (norm.subTab === 'all' ? 'dashboard' : norm.subTab);
  }
  applyTranslations(meta.el);
  renderAdminHub(meta);
  if (!adminStatusData || !adminStatusData.services) {
    refreshAdminStatus(meta);
  }
  return meta;
}

function admGetSubMeta(tab, sub) {
  const secMap = {
    network: { ico: '🌍', key: 'sub_sec_network', sub: fwTri('Switch between private LAN and public Internet exposure, HTTPS port and public domain.', 'Mode LAN / Internet, port HTTPS et nom de domaine.', 'Cambia entre red local (LAN) e Internet.') },
    policy: { ico: '🔐', key: 'sub_sec_policy', sub: fwTri('Two-factor authentication (2FA), HSTS, idle session timeout and Fail2ban policy.', 'Double authentification (2FA), expiration de session et Fail2ban.', 'Autenticación 2FA, sesión y reglas Fail2ban.') },
    ssl: { ico: '🔒', key: 'sub_sec_ssl', sub: fwTri('Inspect TLS certificate and issue or renew free Let\'s Encrypt SSL certificates.', 'Certificat TLS actif et génération Let\'s Encrypt.', 'Certificado TLS y Let\'s Encrypt.') },
    firewall: { ico: '🔥', key: 'sub_sec_firewall', sub: fwTri('Manage iptables profiles, rules and server network interfaces.', 'Profils pare-feu, règles iptables et cartes réseau.', 'Perfiles de cortafuegos y reglas iptables.') },
  };
  const vpnMap = {
    quickconnect: { ico: '⚡', key: 'sub_vpn_qc', sub: fwTri('Zero-config HTTPS remote access and mobile QR code.', 'Accès distant HTTPS et QR mobile sans ouvrir de ports.', 'Acceso remoto HTTPS y QR móvil.') },
    wg: { ico: '🔒', key: 'sub_vpn_wg', sub: fwTri('Private WireGuard VPN server and client QR codes.', 'Serveur VPN WireGuard privé et QR codes clients.', 'Servidor VPN WireGuard y códigos QR.') },
    webdav: { ico: '🌐', key: 'sub_vpn_webdav', sub: fwTri('Native HTTPS network drive (/webdav/) for Windows, macOS and Linux.', 'Lecteur réseau HTTPS natif (/webdav/) pour Windows, macOS et Linux.', 'Unidad de red HTTPS nativa (/webdav/).') },
  };
  const aiMap = {
    engine: { ico: '⚙️', key: 'sub_ai_engine', sub: fwTri('Local Ollama engine, CPU limits and models.', 'Moteur Ollama local, limites CPU et modèles.', 'Motor Ollama local y modelos.') },
    tasks: { ico: '🤖', key: 'sub_ai_tasks', sub: fwTri('Schedule automatic briefings, audits and alerts.', 'Tâches automatiques planifiées (briefing, audit, alertes).', 'Tareas automáticas IA.') },
    reports: { ico: '📋', key: 'sub_ai_reports', sub: fwTri('Browse reports generated by your scheduled AI tasks.', 'Rapports générés par vos tâches IA.', 'Informes generados por IA.') },
  };
  const monMap = {
    dashboard: { ico: '🎛️', key: 'sub_mon_dashboard', sub: fwTri('Real-time CPU, RAM, disk and load gauges.', 'Compteurs temps réel CPU, RAM, disque et charge.', 'Indicadores en tiempo real CPU, RAM y disco.') },
    services: { ico: '🔌', key: 'sub_mon_services', sub: fwTri('Live LED health status for every system service.', 'Voyants d’état en direct de tous les services.', 'Estado LED de todos los servicios.') },
    network: { ico: '📡', key: 'sub_mon_network', sub: fwTri('Active SMB sessions, network traffic and WireGuard peers.', 'Sessions SMB actives, trafic réseau et pairs VPN.', 'Sesiones SMB activas y tráfico de red.') },
    fail2ban: { ico: '🛡️', key: 'sub_mon_fail2ban', sub: fwTri('Active Fail2ban jails and banned IP addresses.', 'Jails Fail2ban actives et adresses IP bannies.', 'Jails Fail2ban e IPs bloqueadas.') },
    audit: { ico: '📜', key: 'sub_mon_audit', sub: fwTri('Chronological audit trail of administrative actions.', 'Historique des actions d’administration.', 'Registro cronológico de auditoría.') },
  };
  if (tab === 'security') return secMap[sub] || secMap.network;
  if (tab === 'vpn') return vpnMap[sub] || vpnMap.quickconnect;
  if (tab === 'ai') return aiMap[sub] || aiMap.engine;
  if (tab === 'monitoring') return monMap[sub] || monMap.dashboard;
  return null;
}

function renderAdminHub(meta, opts = {}) {
  const b = meta.bodyEl;
  if (meta.adminActiveTab === 'firewall') {
    meta.adminActiveTab = 'security';
    if (!meta.secSubTab) meta.secSubTab = 'firewall';
  }
  const tab = meta.adminActiveTab || 'overview';
  const activeSec = admGetSectionForTab(tab);
  const activeSecSub = ['network', 'policy', 'ssl', 'firewall'].includes(meta.secSubTab) ? meta.secSubTab : 'network';
  const activeVpnSub = ['quickconnect', 'wg', 'webdav'].includes(meta.vpnSubTab) ? meta.vpnSubTab : 'quickconnect';
  const activeAiSub = ['engine', 'tasks', 'reports'].includes(meta.aiSubTab) ? meta.aiSubTab : 'engine';
  const normMon = (meta.monSubTab === 'all') ? 'dashboard' : meta.monSubTab;
  const activeMonSub = ['dashboard', 'services', 'network', 'fail2ban', 'audit'].includes(normMon) ? normMon : 'dashboard';
  const activeSub = tab === 'security' ? activeSecSub : (tab === 'vpn' ? activeVpnSub : (tab === 'ai' ? activeAiSub : (tab === 'monitoring' ? activeMonSub : null)));

  const preservePoll = !!(opts && opts.preservePoll);
  if (!preservePoll) {
    if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();
    if (typeof meta._stopMonPoll === 'function') meta._stopMonPoll();
    if (tab === 'monitoring') {
      const tickMon = () => {
        if (!meta.el || !meta.el.isConnected || meta.adminActiveTab !== 'monitoring') {
          if (typeof meta._stopMonPoll === 'function') meta._stopMonPoll();
          return;
        }
        if (document.visibilityState === 'hidden' || meta._monPollBusy) return;
        meta._monPollBusy = true;
        refreshAdminMonitoring(meta).finally(() => {
          meta._monPollBusy = false;
        });
      };
      meta._monPollTimer = setInterval(tickMon, 3000);
      meta._monVisHandler = () => { if (document.visibilityState === 'visible') tickMon(); };
      document.addEventListener('visibilitychange', meta._monVisHandler);
    } else if (tab === 'firefox') {
      const tickFx = () => {
        if (!meta.el || !meta.el.isConnected || meta.adminActiveTab !== 'firefox') {
          if (typeof meta._stopMonPoll === 'function') meta._stopMonPoll();
          return;
        }
        if (document.visibilityState === 'hidden' || meta._monPollBusy) return;
        meta._monPollBusy = true;
        refreshAdminFirefoxLive(meta).finally(() => {
          meta._monPollBusy = false;
        });
      };
      meta._monPollTimer = setInterval(tickFx, 4000);
      meta._monVisHandler = () => { if (document.visibilityState === 'visible') tickFx(); };
      document.addEventListener('visibilitychange', meta._monVisHandler);
    }
  }

  const secMeta = admGetSectionMeta(activeSec);
  const subMeta = activeSub ? admGetSubMeta(tab, activeSub) : null;
  const tabMeta = admGetTabMeta(tab);
  meta.titleEl.textContent = `${t('desk_admin')} — ${secMeta.title}`;
  meta.taskLabelEl.textContent = t('desk_admin');

  const icoWrap = b.querySelector('.adm-page-ico-wrap');
  if (icoWrap) icoWrap.textContent = secMeta.ico;
  const pgTitle = b.querySelector('.adm-page-title');
  const pgSub = b.querySelector('.adm-page-sub');
  if (pgTitle) pgTitle.textContent = secMeta.title;
  if (pgSub) pgSub.textContent = (subMeta && subMeta.sub) ? subMeta.sub : (tab === 'overview' ? secMeta.sub : (tabMeta.sub || secMeta.sub));

  // Render crisp horizontal tab bar for the active master section
  const subBar = b.querySelector('.adm-subnav-bar');
  if (subBar) {
    const pills = admGetSectionPills(activeSec);
    if (pills.length > 1) {
      subBar.style.display = 'flex';
      subBar.innerHTML = pills.map((p, idx) => {
        const isAct = p.sub ? (tab === p.tab && activeSub === p.sub) : (tab === p.tab);
        return `<button type="button" class="adm-subtab-pill ${isAct ? 'active' : ''} ${p.isPro ? 'is-pro-pill' : ''}" data-pidx="${idx}">
          <span>${p.ico}</span><span>${escHtml(p.label)}</span>
        </button>`;
      }).join('');
      subBar.querySelectorAll('.adm-subtab-pill').forEach((pBtn, idx) => {
        pBtn.onclick = () => {
          const p = pills[idx];
          meta.adminActiveTab = p.tab;
          if (p.tab === 'security' && p.sub) meta.secSubTab = p.sub;
          else if (p.tab === 'vpn' && p.sub) meta.vpnSubTab = p.sub;
          else if (p.tab === 'monitoring' && p.sub) meta.monSubTab = p.sub;
          renderAdminHub(meta);
        };
      });
    } else {
      subBar.style.display = 'none';
      subBar.innerHTML = '';
    }
  }

  // Highlight active master section in sidebar
  b.querySelectorAll('.admin-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.asec === activeSec);
  });

  const d = adminStatusData || {};
  syncAdminSidebarBadges(b, d);
  const box = b.querySelector('.admin-tab-content');
  const prevScrollTop = preservePoll && box ? box.scrollTop : 0;
  const dataPath = d.disk?.path || '/data';
  const diskPct = parseInt(d.disk?.used_pct || 0, 10);
  const bdiskPct = parseInt(d.backup_disk?.used_pct || 0, 10);
  const users = d.users || [];
  const groups = d.groups || [];
  const backups = d.backups || [];
  const logs = d.logs || [];
  const mounts = d.mounts || [];
  const wg = d.wireguard || {};
  const ffDisabledSet = new Set((d.firefox?.limits?.disabled_users) || []);

  if (tab === 'overview') {
    box.innerHTML = renderOverviewAdminTab(d);
  } else if (tab === 'users') {
    const rows = users.map(u => {
      const slug = u.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const curQ = Math.round((u.hard_kb || 0) / 1048576);
      const usedGb = ((u.used_kb || 0) / 1048576).toFixed(2);
      const filesGb = ((u.files_kb != null ? u.files_kb : (u.used_kb || 0)) / 1048576).toFixed(2);
      const mailKb = u.mail_kb || 0;
      const mailLbl = mailKb >= 1048576 ? `${(mailKb / 1048576).toFixed(2)} GB` : `${(mailKb / 1024).toFixed(1)} MB`;
      const pct = u.hard_kb > 0 ? Math.min(100, Math.round((u.used_kb / u.hard_kb) * 100)) : 0;
      const gTags = (u.groups || []).length ? u.groups.map(g => `<span class="tag">${escHtml(g)}</span>`).join('') : '-';
      const presetsHtml = QUOTA_PRESETS.map(([v, l]) => `<button type="button" class="preset-btn" onclick="setSiblingInputVal(this, ${v})">${l}</button>`).join('');
      const ffOk = !ffDisabledSet.has(u.name);
      return `<tr class="adm-user-row" data-uname="${escHtml(u.name.toLowerCase())}">
        <td><strong>${escHtml(u.name)}</strong></td>
        <td>
          <small>${u.hard_kb > 0 ? `${usedGb} / ${curQ} GB (${pct}%)` : `${usedGb} GB / ∞`}</small>
          ${mailKb > 0 ? `<div style="font-size:.71rem;color:var(--win-muted);margin-top:1px" title="${escHtml(fwTri('Unified user quota (Samba files + local mail cache)', 'Quota global utilisateur (fichiers Samba + cache mails)', 'Cuota unificada (archivos Samba + caché correo)'))}">📁 ${filesGb} GB · 📧 ${mailLbl}</div>` : ''}
          ${u.hard_kb > 0 ? `<div class="bar ${pct>=95?'crit':(pct>=80?'warn':'')}"><div style="width:${pct}%"></div></div>` : ''}
          <div style="margin-top:4px">${gTags}</div>
        </td>
        <td>
          <div class="act-row">
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'u-quota-${slug}')">Quota</button>
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'u-pass-${slug}')">Password</button>
            <button type="button" class="btn-win sec" onclick="openAdminPeerQr(${escHtml(JSON.stringify(u.name))})">🔒 VPN</button>
            <button type="button" class="btn-win ${ffOk ? 'sec' : 'danger'}" title="${escHtml(fwTri('Toggle Firefox access for this user', 'Autoriser/Bloquer Firefox pour cet utilisateur', 'Permitir/Bloquear Firefox para este usuario'))}" onclick="ffAdmToggleUser(${escHtml(JSON.stringify(u.name))}, ${ffOk ? 0 : 1})">🦊 ${ffOk ? 'ON' : 'OFF'}</button>
            <button type="button" class="btn-win danger" onclick="toggleDrawer(this, 'u-del-${slug}')">${escHtml(t('cmd_del'))}</button>
          </div>
          <div class="drawer drawer-u-quota-${slug}">
            <div class="preset-grid">${presetsHtml}</div>
            <form onsubmit="handleAdminForm(event, this)" class="act-row">
              <input type="hidden" name="sub_action" value="user_quota">
              <input type="hidden" name="user" value="${escHtml(u.name)}">
              <input type="number" name="quota" min="0" value="${curQ}" class="w-num">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </form>
          </div>
          <div class="drawer drawer-u-pass-${slug}">
            <form onsubmit="handleAdminForm(event, this)" class="act-row">
              <input type="hidden" name="sub_action" value="passwd">
              <input type="hidden" name="user" value="${escHtml(u.name)}">
              <input type="password" name="pass" placeholder="${escHtml(t('lbl_new_pass'))}" required class="w-pass">
              <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
            </form>
          </div>
          <div class="drawer danger-box drawer-u-del-${slug}">
            <form onsubmit="handleAdminForm(event, this)" class="act-stack">
              <input type="hidden" name="sub_action" value="del_user">
              <input type="hidden" name="user" value="${escHtml(u.name)}">
              <label style="font-size:.82rem;color:var(--danger);display:flex;align-items:center;gap:6px;cursor:pointer">
                <input type="checkbox" name="del_dir" value="1"> ${escHtml(dataPath)}/users/${escHtml(u.name)}
              </label>
              <div class="act-row"><button type="submit" class="btn-win danger">${escHtml(t('btn_confirm'))}</button></div>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('');

    const ulim = d.user_limit || { plan_label: 'IsrBox Free', max_users: 10, user_count: users.length, at_limit: users.length >= 10, upgrade_url: 'https://isrgo.com/#pricing' };
    const uMax = Number(ulim.max_users || 0);
    const uAtLimit = !!(uMax > 0 && users.length >= uMax);
    const uNearLimit = !!(uMax > 0 && !uAtLimit && users.length >= Math.ceil(uMax * 0.8));
    const uPillStyle = uAtLimit
      ? 'background:rgba(239,68,68,.18);color:#f87171;border:1px solid rgba(239,68,68,.38);'
      : (uNearLimit ? 'background:rgba(245,158,11,.18);color:#fbbf24;border:1px solid rgba(245,158,11,.38);' : '');
    const uCounterTxt = uMax > 0 ? `${users.length} / ${uMax}` : `${users.length}`;
    const uUpgradeUrl = String(ulim.upgrade_url || 'https://isrgo.com/#pricing');
    const limitBannerHtml = uAtLimit ? `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border-radius:10px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.4);margin-bottom:12px;font-size:.84rem;">
        <div>
          <strong style="color:#fbbf24;">👑 ${escHtml(fwTri(
            `User limit reached (${users.length}/${uMax} on ${ulim.plan_label})`,
            `Limite d'utilisateurs atteinte (${users.length}/${uMax} sur ${ulim.plan_label})`,
            `Límite de usuarios alcanzado (${users.length}/${uMax} en ${ulim.plan_label})`
          ))}</strong><br>
          <span style="color:var(--win-muted);">${escHtml(fwTri(
            'Upgrade to IsrBox Pro (25 users) or Pro+ (50 users) to add more accounts.',
            'Passez à IsrBox Pro (25 utilisateurs) ou Pro+ (50 utilisateurs) pour ajouter plus de comptes.',
            'Actualiza a IsrBox Pro (25 usuarios) o Pro+ (50 usuarios) para añadir más cuentas.'
          ))}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <a href="${escHtml(uUpgradeUrl)}" target="_blank" rel="noopener" class="btn-win" style="text-decoration:none;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0b0d12;border:none;font-weight:700;">👑 ${escHtml(fwTri('Upgrade on isrgo.com', 'Passer à Pro (isrgo.com)', 'Actualizar en isrgo.com'))}</a>
          <button type="button" class="btn-win sec" onclick="admNavTo('pro')">🔑 ${escHtml(fwTri('Activate Pro Key', 'Activer ma clé Pro', 'Activar clave Pro'))}</button>
        </div>
      </div>` : '';

    box.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2>👤 ${escHtml(t('adm_users_h'))} <span class="sec-pill" style="${uPillStyle}">${escHtml(uCounterTxt)}</span> <span class="sec-pill" style="font-size:.72rem;opacity:.88;">${escHtml(ulim.plan_label || 'IsrBox Free')}</span></h2>
          <input type="search" class="adm-inline-search" placeholder="${escHtml(fwTri('Filter users...', 'Filtrer les utilisateurs...', 'Filtrar usuarios...'))}" oninput="const q=this.value.trim().toLowerCase();this.closest('.card').querySelectorAll('.adm-user-row').forEach(tr=>{tr.style.display=!q||tr.dataset.uname.includes(q)?'':'none';})">
        </div>
        ${limitBannerHtml}
        <details class="sec-details" style="margin:0 0 12px 0">
          <summary><span>➕ ${escHtml(fwTri('Add a new user', 'Ajouter un nouvel utilisateur', 'Añadir un nuevo usuario'))}</span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
          <form onsubmit="handleAdminForm(event, this)" class="add-bar" style="margin-top:10px;margin-bottom:0">
            <input type="hidden" name="sub_action" value="add_user">
            <input type="text" name="user" placeholder="${escHtml(t('ph_username'))}" required pattern="[a-zA-Z0-9._-]+" ${uAtLimit ? 'disabled' : ''}>
            <input type="password" name="pass" placeholder="${escHtml(t('ph_password'))}" required ${uAtLimit ? 'disabled' : ''}>
            <input type="number" name="quota" placeholder="GB" min="0" value="0" ${uAtLimit ? 'disabled' : ''}>
            <button type="submit" class="btn-win" ${uAtLimit ? 'disabled' : ''}>${escHtml(t('btn_add'))}</button>
          </form>
        </details>
        <table class="win-table">
          <colgroup><col style="width:20%"><col style="width:30%"><col style="width:50%"></colgroup>
          <thead><tr><th>${escHtml(t('th_account'))}</th><th>${escHtml(t('th_qg'))}</th><th>${escHtml(t('th_mgmt'))}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <details class="sec-details" style="margin:14px 0 0 0">
          <summary><span>🛡️ ${escHtml(t('adm_adm_h'))} <span class="sec-pill">${(d.admin_users || [CUR_USER]).length}</span></span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
          <form onsubmit="handleAdminForm(event, this)" class="act-row" style="margin-top:10px">
            <input type="hidden" name="sub_action" value="set_admins">
            <input type="text" name="admin_users" value="${escHtml((d.admin_users || [CUR_USER]).join(', '))}" required style="flex:1">
            <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
          </form>
        </details>
      </div>`;
  } else if (tab === 'groups') {
    const rows = groups.map(g => {
      const slug = g.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const curQ = Math.round((g.hard_kb || 0) / 1048576);
      const usedGb = ((g.used_kb || 0) / 1048576).toFixed(2);
      const pct = g.hard_kb > 0 ? Math.min(100, Math.round((g.used_kb / g.hard_kb) * 100)) : 0;
      const mems = g.members || [];
      const presetsHtml = QUOTA_PRESETS.map(([v, l]) => `<button type="button" class="preset-btn" onclick="setSiblingInputVal(this, ${v})">${l}</button>`).join('');
      const chipsHtml = users.map(u => {
        const isM = mems.includes(u.name);
        return `<form onsubmit="handleAdminForm(event, this)" style="display:inline">
          <input type="hidden" name="sub_action" value="group_member">
          <input type="hidden" name="mode" value="${isM ? 'del' : 'add'}">
          <input type="hidden" name="group" value="${escHtml(g.name)}">
          <input type="hidden" name="user" value="${escHtml(u.name)}">
          <button type="submit" class="member-chip ${isM ? 'in-group' : ''}"><span>${escHtml(u.name)}</span><span>${isM ? '×' : '+'}</span></button>
        </form>`;
      }).join('');
      return `<tr>
        <td>
          <strong>${escHtml(g.name)}</strong><br>
          <small style="color:var(--win-muted)">\\\\${escHtml(HOSTNAME)}\\${escHtml(g.name)}</small><br>
          <small>${g.hard_kb > 0 ? `${usedGb} / ${curQ} GB (${pct}%)` : `${usedGb} GB / ∞`}</small>
          ${g.hard_kb > 0 ? `<div class="bar ${pct>=95?'crit':(pct>=80?'warn':'')}"><div style="width:${pct}%"></div></div>` : ''}
        </td>
        <td>
          <span class="tip-badge">👥 ${mems.length}${mems.length ? `<span class="tip-box">${escHtml(mems.join(', '))}</span>` : ''}</span>
        </td>
        <td>
          <div class="act-row">
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'g-mem-${slug}')">${escHtml(t('th_members'))}</button>
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'g-quota-${slug}')">Quota</button>
            <button type="button" class="btn-win danger" onclick="toggleDrawer(this, 'g-del-${slug}')">${escHtml(t('cmd_del'))}</button>
          </div>
          <div class="drawer drawer-g-mem-${slug}"><div class="member-chip-list">${chipsHtml}</div></div>
          <div class="drawer drawer-g-quota-${slug}">
            <div class="preset-grid">${presetsHtml}</div>
            <form onsubmit="handleAdminForm(event, this)" class="act-row">
              <input type="hidden" name="sub_action" value="group_quota">
              <input type="hidden" name="group" value="${escHtml(g.name)}">
              <input type="number" name="quota" min="0" value="${curQ}" class="w-num">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </form>
          </div>
          <div class="drawer danger-box drawer-g-del-${slug}">
            <form onsubmit="handleAdminForm(event, this)" class="act-stack">
              <input type="hidden" name="sub_action" value="del_group">
              <input type="hidden" name="group" value="${escHtml(g.name)}">
              <label style="font-size:.82rem;color:var(--danger);display:flex;align-items:center;gap:6px;cursor:pointer">
                <input type="checkbox" name="del_dir" value="1"> ${escHtml(dataPath)}/groups/${escHtml(g.name)}
              </label>
              <div class="act-row"><button type="submit" class="btn-win danger">${escHtml(t('btn_confirm'))}</button></div>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2>👥 ${escHtml(t('adm_groups_h'))} <span class="sec-pill">${groups.length}</span></h2>
        </div>
        <details class="sec-details" style="margin:0 0 12px 0">
          <summary><span>➕ ${escHtml(fwTri('Create a new group share', 'Créer un nouveau groupe partagé', 'Crear un nuevo grupo compartido'))}</span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
          <form onsubmit="handleAdminForm(event, this)" class="add-bar group-bar" style="margin-top:10px;margin-bottom:0">
            <input type="hidden" name="sub_action" value="add_group">
            <input type="text" name="group" placeholder="${escHtml(t('ph_group_name'))}" required pattern="[a-zA-Z0-9_-]+">
            <input type="number" name="quota" placeholder="GB" min="0" value="0">
            <button type="submit" class="btn-win">${escHtml(t('btn_create'))}</button>
          </form>
        </details>
        <table class="win-table">
          <colgroup><col style="width:32%"><col style="width:20%"><col style="width:48%"></colgroup>
          <thead><tr><th>${escHtml(t('th_group'))}</th><th>${escHtml(t('th_members'))}</th><th>${escHtml(t('th_mgmt'))}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } else if (tab === 'backups') {
    box.innerHTML = renderBackupsAdminTab(d, meta);
    if (d.backup_meta && d.backup_meta.job && d.backup_meta.job.running) {
      bkpStartProgressPoll(meta);
    }
  } else if (tab === 'disk') {
    const mountRows = mounts.map(m => {
      const base = m.mount === '/' ? '/mnt' : m.mount.replace(/\/+$/, '');
      const sugData = m.mount === '/' ? '/data' : (base + '/samba-data');
      const sugBkp = base + '/samba-backups';
      return `<tr>
        <td><strong>${escHtml(m.mount)}</strong><br><small style="color:var(--win-muted)">${escHtml(m.device)}</small></td>
        <td>
          <small>${m.used_gb} / ${m.total_gb} GB (${m.used_pct}%) — Free: ${m.free_gb} GB</small>
          <div class="bar ${m.used_pct>=95?'crit':(m.used_pct>=80?'warn':'')}"><div style="width:${m.used_pct}%"></div></div>
        </td>
        <td style="text-align:right">
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="btn-win sec" onclick="pickDataMountPath(${escHtml(JSON.stringify(sugData))})">${escHtml(t('disk_use_data'))}</button>
            <button type="button" class="btn-win sec" onclick="pickBackupMountPath(${escHtml(JSON.stringify(sugBkp))})">${escHtml(t('disk_use_bkp'))}</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-header"><h2>${escHtml(t('disk_data_h'))}</h2></div>
          <div style="margin-bottom:10px">
            <small style="color:var(--win-muted)">${escHtml(t('disk_data_cur'))}: <strong>${escHtml(dataPath)}</strong> (mount: ${escHtml(d.disk?.mount || '/')})</small><br>
            <small style="color:var(--win-muted)">${escHtml((d.disk?.used_gb ?? 0) + ' / ' + (d.disk?.total_gb ?? 0) + ' GB (' + diskPct + '%) — Free: ' + (d.disk?.free_gb ?? 0) + ' GB')}</small>
            <div class="bar ${diskPct >= 95 ? 'crit' : (diskPct >= 80 ? 'warn' : '')}"><div style="width:${diskPct}%"></div></div>
          </div>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack">
            <input type="hidden" name="sub_action" value="set_data_dir">
            <input type="text" id="inp-admin-data-dir" name="data_dir" value="${escHtml(dataPath)}" required>
            <label style="font-size:.82rem;display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:4px">
              <input type="checkbox" name="move_data" value="1">
              <span>${escHtml(t('disk_data_move_chk'))}</span>
            </label>
            <div class="act-row" style="margin-top:6px">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </div>
          </form>
        </div>

        <div class="card">
          <div class="card-header"><h2>${escHtml(t('adm_dsk_h'))}</h2></div>
          <div style="margin-bottom:10px">
            <small style="color:var(--win-muted)">${escHtml(t('disk_cur_path'))}: <strong>${escHtml(d.backup_disk?.path || '/mnt/backup-data')}</strong> (mount: ${escHtml(d.backup_disk?.mount || '/')})</small><br>
            <small style="color:var(--win-muted)">${escHtml((d.backup_disk?.used_gb ?? 0) + ' / ' + (d.backup_disk?.total_gb ?? 0) + ' GB (' + bdiskPct + '%)')}</small>
            <div class="bar ${bdiskPct >= 95 ? 'crit' : (bdiskPct >= 80 ? 'warn' : '')}"><div style="width:${bdiskPct}%"></div></div>
          </div>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack">
            <input type="hidden" name="sub_action" value="set_backup_dir">
            <input type="text" id="inp-admin-backup-dir" name="backup_dir" value="${escHtml(d.backup_disk?.path || '/mnt/backup-data')}" required>
            <label style="font-size:.82rem;display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:4px">
              <input type="checkbox" name="move_backups" value="1">
              <span>${escHtml(t('disk_move_chk'))}</span>
            </label>
            <div class="act-row" style="margin-top:6px">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </div>
          </form>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('disk_mounts_h'))}</h2></div>
        <table class="win-table">
          <colgroup><col style="width:28%"><col style="width:44%"><col style="width:28%"></colgroup>
          <thead><tr><th>Mount / Device</th><th>${escHtml(t('col_size'))}</th><th></th></tr></thead>
          <tbody>${mountRows}</tbody>
        </table>
      </div>`;
  } else if (tab === 'vpn') {
    const peers = wg.peers || [];
    const subnet = wg.subnet || '10.66.66';
    const splitVal = `${subnet}.0/24`;
    const peerRows = peers.map(p => {
      const online = p.handshake && (Math.floor(Date.now() / 1000) - p.handshake) < 180;
      const hsTxt = p.handshake ? new Date(p.handshake * 1000).toLocaleTimeString(typeof getUILocale === 'function' ? getUILocale() : 'en-GB') : '—';
      return `<tr>
        <td><strong>${escHtml(p.username)}</strong></td>
        <td><code>${escHtml(p.ip)}</code></td>
        <td>
          <span class="tag" style="border-color:${p.enabled ? (online ? 'var(--ok)' : 'var(--win-accent)') : 'var(--danger)'};color:${p.enabled ? (online ? 'var(--ok)' : 'var(--win-text)') : 'var(--danger)'}">
            ${p.enabled ? (online ? '● Online' : escHtml(t('wg_active'))) : escHtml(t('wg_disabled'))}
          </span><br>
          <small style="color:var(--win-muted)">HS: ${escHtml(hsTxt)} | ↓${smFmtNetBytes(p.rx)} ↑${smFmtNetBytes(p.tx)}</small>
        </td>
        <td>
          <div class="act-row">
            <button type="button" class="btn-win sec" onclick="openAdminPeerQr(${escHtml(JSON.stringify(p.username))})">📱 QR</button>
            <a class="btn-win sec" href="?download_wg=${encodeURIComponent(p.username)}">⬇️ .conf</a>
            <form onsubmit="handleAdminForm(event, this)" style="display:inline">
              <input type="hidden" name="sub_action" value="wg_toggle">
              <input type="hidden" name="user" value="${escHtml(p.username)}">
              <input type="hidden" name="enabled" value="${p.enabled ? '0' : '1'}">
              <button type="submit" class="btn-win sec">${p.enabled ? '⏸' : '▶'}</button>
            </form>
            <form onsubmit="handleAdminForm(event, this)" style="display:inline">
              <input type="hidden" name="sub_action" value="wg_internet">
              <input type="hidden" name="user" value="${escHtml(p.username)}">
              <input type="hidden" name="internet" value="${p.internet_access ? '0' : '1'}">
              <button type="submit" class="btn-win sec" title="${escHtml(t('btn_vpn_inet'))}">${p.internet_access ? '🌐 ON' : '🌐 OFF'}</button>
            </form>
            <form onsubmit="handleAdminForm(event, this)" style="display:inline">
              <input type="hidden" name="sub_action" value="wg_regen">
              <input type="hidden" name="user" value="${escHtml(p.username)}">
              <button type="submit" class="btn-win danger" title="${escHtml(t('wg_regen'))}">🔑</button>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('');

    const wgOnlineCount = peers.filter(p => p.handshake && (Math.floor(Date.now() / 1000) - p.handshake) < 180).length;
    const vpnSub = activeVpnSub;

    if (vpnSub === 'quickconnect') {
      box.innerHTML = renderQuickConnectSubTab(d);
    } else if (vpnSub === 'webdav') {
      box.innerHTML = renderWebdavSubTab(d);
    } else {
      box.innerHTML = `
      <div class="sec-fw-banner ${wg.active ? 'is-on' : 'is-off'}">
        <div class="sec-fw-left">
          <div class="sec-fw-icon">🔒</div>
          <div>
            <div class="sec-fw-title-row">
              <h3>WireGuard VPN (<code>wg0</code>)</h3>
              <span class="sec-pill ${wg.active ? 'ok' : 'err'}">${wg.active ? '● ACTIVE' : '● OFF'}</span>
              <span class="sec-pill">${peers.length} peer(s) · ${wgOnlineCount} online</span>
            </div>
            <div class="sec-fw-meta">
              <span>IP: <strong>${escHtml(wg.server_ip || '10.66.66.1')}/24</strong></span>
              <span>·</span>
              <span>Endpoint: <code>${escHtml(wg.endpoint || '—')}:${escHtml(wg.port || '51820')}</code></span>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <details class="sec-details" style="margin:0;border:none;background:transparent;padding:0">
          <summary style="padding:2px 0">
            <span style="font-size:.92rem;font-weight:700">⚙️ ${escHtml(t('wg_srv_h'))}</span>
            <span class="sec-pill">${escHtml(fwTri('Edit settings ▾', 'Modifier les réglages ▾', 'Editar ajustes ▾'))}</span>
          </summary>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--win-border)">
            <input type="hidden" name="sub_action" value="wg_settings">
            <div class="two-col">
              <div>
                <small style="color:var(--win-muted)">Endpoint (Public IP / Domain)</small>
                <input type="text" name="wg_endpoint" value="${escHtml(wg.endpoint || '')}" required>
              </div>
              <div>
                <small style="color:var(--win-muted)">UDP Port</small>
                <input type="number" name="wg_port" min="1" max="65535" value="${escHtml(wg.port || '51820')}" required>
              </div>
              <div>
                <small style="color:var(--win-muted)">AllowedIPs</small>
                <input type="text" id="inp-wg-allowed" name="wg_allowed_ips" value="${escHtml(wg.allowed_ips || splitVal)}" required>
                <div class="preset-grid" style="margin-top:4px">
                  <button type="button" class="preset-btn" onclick="document.getElementById('inp-wg-allowed').value=${escHtml(JSON.stringify(splitVal))}">${escHtml(t('wg_split'))}</button>
                  <button type="button" class="preset-btn" onclick="document.getElementById('inp-wg-allowed').value='0.0.0.0/0'">${escHtml(t('wg_full'))}</button>
                </div>
              </div>
              <div>
                <small style="color:var(--win-muted)">DNS (Full tunnel)</small>
                <input type="text" name="wg_dns" value="${escHtml(wg.dns || '1.1.1.1')}">
              </div>
            </div>
            <div class="act-row" style="margin-top:8px">
              <button type="submit" class="btn-win">💾 ${escHtml(t('btn_save'))}</button>
            </div>
          </form>
        </details>
      </div>

      <div class="card">
        <div class="card-header"><h2>📱 ${escHtml(t('wg_peers_h'))} <span class="sec-pill">${peers.length}</span></h2></div>
        <table class="win-table">
          <colgroup><col style="width:18%"><col style="width:16%"><col style="width:30%"><col style="width:36%"></colgroup>
          <thead><tr><th>${escHtml(t('th_account'))}</th><th>IP VPN</th><th>Status / Traffic</th><th>${escHtml(t('th_mgmt'))}</th></tr></thead>
          <tbody>${peerRows}</tbody>
        </table>
      </div>`;
    }
  } else if (tab === 'store') {
    if (!d.app_store && typeof refreshAdminStatus === 'function' && !meta._storeFetchedOnce) {
      meta._storeFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderAdminStoreTab(d, meta);
  } else if (tab === 'ai') {
    if (!d.ai && typeof refreshAdminStatus === 'function' && !meta._aiFetchedOnce) {
      meta._aiFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderAdminAiTab(d, meta);
  } else if (tab === 'firefox') {
    if (!d.firefox && typeof refreshAdminStatus === 'function' && !meta._ffFetchedOnce) {
      meta._ffFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderFirefoxAdminTab(d);
  } else if (tab === 'chat') {
    if (!d.chat && typeof refreshAdminStatus === 'function' && !meta._chatFetchedOnce) {
      meta._chatFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderAdminChatTab(d, meta);
  } else if (tab === 'office') {
    if (!d.office && typeof refreshAdminStatus === 'function' && !meta._offFetchedOnce) {
      meta._offFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderOfficeAdminTab(d);
  } else if (tab === 'security') {
    if ((!d.security || !d.firewall) && typeof refreshAdminStatus === 'function' && !meta._secFetchedOnce) {
      meta._secFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderSecurityAdminTab(d, meta);
  } else if (tab === 'monitoring') {
    if (!d.security && typeof refreshAdminStatus === 'function' && !meta._monSecFetchedOnce) {
      meta._monSecFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    const prevFailsDet = box ? box.querySelector('#mon-f2b-fails-det') : null;
    const keepFailsOpen = preservePoll && prevFailsDet ? prevFailsDet.open : null;
    const monSub = activeMonSub;

    if (preservePoll && monSub === 'dashboard' && box && box.querySelector('[data-mon-view="dashboard"]')) {
      monPatchDashboardLive(box, d);
    } else if (box) {
      box.innerHTML = renderMonitoringView(d, logs, monSub, keepFailsOpen);
    }
  } else if (tab === 'pro') {
    if (box) renderAdminProTab(box, meta);
  } else {
    const proTabs = (window.ISRBOX_PRO && Array.isArray(window.ISRBOX_PRO.admin_tabs)) ? window.ISRBOX_PRO.admin_tabs : [];
    const pt = proTabs.find(x => x.id === tab);
    if (pt && box && pt.render_fn && typeof window[pt.render_fn] === 'function') {
      box.innerHTML = '';
      window[pt.render_fn](box, { meta, status: d });
    }
  }
  if (!preservePoll && typeof window.isrAdmCloseHelp === 'function') window.isrAdmCloseHelp();
  if (box && typeof admDecorateAdminCards === 'function') admDecorateAdminCards(box, tab);
}

function monGaugeColor(pct, warnAt = 65, critAt = 85) {
  if (pct >= critAt) return { color: '#ef4444', led: 'err' };
  if (pct >= warnAt) return { color: '#f59e0b', led: 'warn' };
  return { color: '#22c55e', led: 'ok' };
}

function monBuildGaugeSpecs(d) {
  const mon = d.monitoring || {};
  const cpuPct = Math.max(0, Math.min(100, parseFloat(mon.cpu_pct || 0)));
  const ramPct = Math.max(0, Math.min(100, parseFloat(mon.ram_pct || 0)));
  const swapPct = Math.max(0, Math.min(100, parseFloat(mon.swap_pct || 0)));
  const cores = Number(mon.cores || 1);
  const load1 = (mon.load1 !== undefined && mon.load1 !== null)
    ? Number(mon.load1)
    : parseFloat(String(mon.load || '0').split('/')[0] || '0') || 0;
  const loadPct = (mon.load_pct !== undefined && mon.load_pct !== null)
    ? Math.max(0, Math.min(100, parseFloat(mon.load_pct)))
    : Math.max(0, Math.min(100, Math.round((load1 / Math.max(1, cores)) * 1000) / 10));

  const diskPct = (mon.disk_pct !== undefined && mon.disk_pct !== null)
    ? Math.max(0, Math.min(100, parseFloat(mon.disk_pct)))
    : Math.max(0, Math.min(100, parseFloat(d.disk?.used_pct || 0)));
  const diskUsed = mon.disk_used_gb ?? d.disk?.used_gb ?? 0;
  const diskTotal = mon.disk_total_gb ?? d.disk?.total_gb ?? 0;
  const diskMount = mon.disk_mount || d.disk?.mount || '/';

  const gauges = [
    {
      id: 'cpu',
      icon: '🧠',
      title: `CPU (${cores} vCPU)`,
      pct: cpuPct,
      display: `${cpuPct.toFixed(1)}%`,
      sub: `Load: ${mon.load || '—'}`,
      unitSuffix: '%',
      warnAt: 70,
      critAt: 88,
    },
    {
      id: 'ram',
      icon: '⚡',
      title: 'RAM',
      pct: ramPct,
      display: `${ramPct.toFixed(1)}%`,
      sub: `${mon.ram_used_gb ?? 0} / ${mon.ram_total_gb ?? 0} GB`,
      unitSuffix: '%',
      warnAt: 75,
      critAt: 90,
    },
    {
      id: 'disk',
      icon: '💾',
      title: fwTri('Data Disk', 'Disque Données', 'Disco Datos'),
      pct: diskPct,
      display: `${Math.round(diskPct)}%`,
      sub: `${diskUsed} / ${diskTotal} GB (${diskMount})`,
      unitSuffix: '%',
      warnAt: 75,
      critAt: 90,
    },
    {
      id: 'load',
      icon: '🏎️',
      title: fwTri('System Load', 'Charge CPU', 'Carga CPU'),
      pct: loadPct,
      display: load1.toFixed(2),
      sub: `${Math.round(loadPct)}% · ${cores} ${fwTri('cores', 'cœurs', 'núcleos')}`,
      unitSuffix: '%',
      warnAt: 70,
      critAt: 90,
    },
    {
      id: 'swap',
      icon: '🔄',
      title: 'Swap',
      pct: swapPct,
      display: `${swapPct.toFixed(1)}%`,
      sub: Number(mon.swap_total_gb || 0) > 0
        ? `${mon.swap_used_gb ?? 0} / ${mon.swap_total_gb ?? 0} GB`
        : fwTri('No swap', 'Aucun swap', 'Sin swap'),
      unitSuffix: '%',
      warnAt: 60,
      critAt: 85,
    },
  ];

  if (mon.cpu_temp_c !== null && mon.cpu_temp_c !== undefined && !isNaN(Number(mon.cpu_temp_c))) {
    const tempC = Number(mon.cpu_temp_c);
    gauges.push({
      id: 'temp',
      icon: '🌡️',
      title: fwTri('CPU Temp', 'Température CPU', 'Temp. CPU'),
      pct: Math.max(0, Math.min(100, tempC)),
      display: `${tempC.toFixed(1)}°C`,
      sub: tempC >= 80 ? fwTri('Hot!', 'Chaud !', '¡Caliente!') : (tempC >= 65 ? fwTri('Warm', 'Tiède', 'Templado') : fwTri('Normal', 'Normal', 'Normal')),
      unitSuffix: '°',
      warnAt: 65,
      critAt: 80,
    });
  } else if (d.backup_disk && Number(d.backup_disk.total_gb || 0) > 0) {
    const bp = Math.max(0, Math.min(100, parseFloat(d.backup_disk.used_pct || 0)));
    gauges.push({
      id: 'bdisk',
      icon: '🗄️',
      title: fwTri('Backup Disk', 'Disque Sauvegarde', 'Disco Copias'),
      pct: bp,
      display: `${Math.round(bp)}%`,
      sub: `${d.backup_disk.used_gb ?? 0} / ${d.backup_disk.total_gb ?? 0} GB`,
      unitSuffix: '%',
      warnAt: 75,
      critAt: 90,
    });
  } else {
    const rp = Math.max(0, Math.min(100, parseFloat(mon.root_disk_pct || 0)));
    gauges.push({
      id: 'rdisk',
      icon: '🖥️',
      title: fwTri('Root Disk (/)', 'Disque Système (/)', 'Disco Sistema (/)'),
      pct: rp,
      display: `${Math.round(rp)}%`,
      sub: `${mon.root_disk_used_gb ?? 0} / ${mon.root_disk_total_gb ?? 0} GB`,
      unitSuffix: '%',
      warnAt: 75,
      critAt: 90,
    });
  }
  return gauges;
}

const MON_GAUGE_ARC_LEN = 301.59; // 240 deg arc at r=72

function monBuildCarGaugeCard(g) {
  const pct = Math.max(0, Math.min(100, Number(g.pct || 0)));
  const { color, led } = monGaugeColor(pct, g.warnAt, g.critAt);
  const dashOffset = (MON_GAUGE_ARC_LEN * (1 - pct / 100)).toFixed(2);
  const needleDeg = (-120 + (pct / 100) * 240).toFixed(1);
  const suf = g.unitSuffix || '%';

  // Generate graduated automotive dial ticks along 150deg..390deg
  const cx = 100, cy = 104;
  let ticksSvg = '';
  for (let i = 0; i <= 20; i++) {
    const isMajor = (i % 2 === 0);
    const deg = 150 + (i / 20) * 240;
    const rad = (deg * Math.PI) / 180;
    const rOut = 61;
    const rIn = isMajor ? 53 : 56.5;
    const x1 = (cx + Math.cos(rad) * rIn).toFixed(1);
    const y1 = (cy + Math.sin(rad) * rIn).toFixed(1);
    const x2 = (cx + Math.cos(rad) * rOut).toFixed(1);
    const y2 = (cy + Math.sin(rad) * rOut).toFixed(1);
    const isRedZone = (i / 20) * 100 >= (g.critAt || 85);
    ticksSvg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="mon-gauge-tick ${isMajor ? 'major' : ''}" stroke-width="${isMajor ? 1.8 : 1.1}"${isRedZone ? ' style="stroke:#ef4444;opacity:.9"' : ''}/>`;
    if (i === 0 || i === 5 || i === 10 || i === 15 || i === 20) {
      const rLbl = 43.5;
      const lx = (cx + Math.cos(rad) * rLbl).toFixed(1);
      const ly = (cy + Math.sin(rad) * rLbl + 3).toFixed(1);
      const lblVal = Math.round((i / 20) * 100);
      ticksSvg += `<text x="${lx}" y="${ly}" class="mon-gauge-tick-lbl">${lblVal}${suf === '°' ? '°' : ''}</text>`;
    }
  }

  return `
    <div class="mon-gauge-card" data-gauge-id="${escHtml(g.id)}">
      <div class="mon-gauge-head">
        <span class="mon-gauge-title"><span>${g.icon}</span><span>${escHtml(g.title)}</span></span>
        <span class="mon-led sm ${led}" data-gauge-led></span>
      </div>
      <svg class="mon-gauge-svg" viewBox="0 0 200 150" role="img" aria-label="${escHtml(g.title)}: ${escHtml(g.display)}">
        <!-- Outer subtle bezel arc -->
        <path class="mon-gauge-bezel" d="M 29.0 145.0 A 82 82 0 1 1 171.0 145.0"/>
        <!-- Outer redline zone indicator (85%..100%) -->
        <path fill="none" stroke="#ef4444" stroke-width="2.6" stroke-linecap="round" opacity=".75" d="M 177.5 77.6 A 82 82 0 0 1 171.0 145.0"/>
        <!-- Main recessed track -->
        <path class="mon-gauge-track" d="M 37.65 140.0 A 72 72 0 1 1 162.35 140.0"/>
        <!-- Active colored value arc -->
        <path class="mon-gauge-arc-val" data-gauge-arc d="M 37.65 140.0 A 72 72 0 1 1 162.35 140.0"
          stroke="${color}" stroke-dasharray="${MON_GAUGE_ARC_LEN}" stroke-dashoffset="${dashOffset}"/>
        <!-- Graduations -->
        ${ticksSvg}
        <!-- Car Speedometer Needle -->
        <g class="mon-gauge-needle-g" data-gauge-needle style="transform:rotate(${needleDeg}deg)">
          <polygon points="100,40 103.6,104 100,114 96.4,104" fill="${color}" stroke="rgba(0,0,0,0.35)" stroke-width="0.8"/>
        </g>
        <!-- Metallic center hub -->
        <circle cx="100" cy="104" r="8.5" fill="var(--win-layer)" stroke="var(--win-border-strong)" stroke-width="2"/>
        <circle cx="100" cy="104" r="3.8" fill="${color}" data-gauge-hub/>
      </svg>
      <div class="mon-gauge-val-box">
        <div class="mon-gauge-val" data-gauge-val>${escHtml(g.display)}</div>
        <div class="mon-gauge-sub" data-gauge-sub title="${escHtml(g.sub)}">${escHtml(g.sub)}</div>
      </div>
    </div>`;
}

function monResolveServicesList(d) {
  const mon = d.monitoring || {};
  if (Array.isArray(mon.services_detail) && mon.services_detail.length) {
    return mon.services_detail;
  }
  // Graceful fallback if backend hasn't been restarted yet
  const svcs = d.services || {};
  const f2b = (d.security && d.security.fail2ban) || {};
  const off = d.office || {};
  const mk = (unit, label, group, icon, isOk, isInstalled = true) => ({
    unit, label, group, icon,
    load_state: isInstalled ? 'loaded' : 'not-found',
    active_state: isOk ? 'active' : (isInstalled ? 'inactive' : 'unknown'),
    sub_state: isOk ? 'running' : 'dead',
    led: isOk ? 'ok' : (isInstalled ? 'err' : 'warn'),
  });
  return [
    mk('smbd', 'Samba (SMB)', 'core', '📁', !!svcs.smbd),
    mk('apache2', 'Apache HTTPS / WebDAV', 'core', '🌐', true),
    mk('wsdd-server', 'Windows Discovery (WSDD)', 'network', '🪟', !!svcs.wsdd),
    mk('avahi-daemon', 'mDNS Discovery (Avahi)', 'network', '🍏', !!svcs.avahi),
    mk('wg-quick@wg0', 'WireGuard VPN', 'network', '🔒', !!(svcs.wg || d.wireguard?.active)),
    mk('fail2ban', 'Fail2ban', 'network', '🛡️', !!f2b.active, f2b.installed !== false),
    mk('coolwsd', 'Collabora Office', 'apps', '📊', !!off.cool_active, !!off.installed),
    mk('isrbox-wopi', 'IsrBox WOPI', 'apps', '📝', !!off.wopi_active, !!off.installed),
  ];
}

function monServiceStateLabel(svc) {
  const act = String(svc.active_state || '').toLowerCase();
  const load = String(svc.load_state || '').toLowerCase();
  if (act === 'active') return fwTri('OK', 'OK', 'OK');
  if (act === 'failed') return fwTri('Failed', 'Échec', 'Fallo');
  if (load === 'loaded' && act === 'inactive') return fwTri('Stopped', 'Arrêté', 'Detenido');
  if (load === 'not-found') return fwTri('Not installed', 'Non installé', 'No instalado');
  if (act === 'activating' || act === 'reloading' || act === 'deactivating') return fwTri('Busy…', 'En cours…', 'En curso…');
  if (load === 'masked') return fwTri('Masked', 'Masqué', 'Enmascarado');
  return fwTri('Other', 'Autre', 'Otro');
}

function monBuildServicesInnerHtml(d, grouped = false) {
  const list = monResolveServicesList(d);
  const okCount = list.filter(s => s.led === 'ok').length;
  const errCount = list.filter(s => s.led === 'err').length;
  const warnCount = list.filter(s => s.led !== 'ok' && s.led !== 'err').length;

  const renderItem = (s) => {
    const led = s.led === 'ok' ? 'ok' : (s.led === 'err' ? 'err' : 'warn');
    const stLbl = monServiceStateLabel(s);
    const tip = `${s.unit} — load=${s.load_state || '?'}, active=${s.active_state || '?'} (${s.sub_state || '-'})`;
    return `
      <div class="mon-svc-item st-${led}" title="${escHtml(tip)}">
        <div class="mon-svc-left">
          <span class="mon-led ${led}" aria-label="${escHtml(stLbl)}"></span>
          <div class="mon-svc-info">
            <span class="mon-svc-name">${s.icon || '⚙️'} ${escHtml(s.label || s.unit)}</span>
            <span class="mon-svc-unit">${escHtml(s.unit)}</span>
          </div>
        </div>
        <span class="mon-svc-state ${led}">${escHtml(stLbl)}</span>
      </div>`;
  };

  let bodyHtml = '';
  if (grouped) {
    const groups = [
      { key: 'core', title: fwTri('Core System Services', 'Services Système & Cœur', 'Servicios del Sistema') },
      { key: 'network', title: fwTri('Network, VPN & Security', 'Réseau, VPN & Sécurité', 'Red, VPN y Seguridad') },
      { key: 'apps', title: fwTri('Applications & Scheduled Tasks', 'Applications & Tâches', 'Aplicaciones y Tareas') },
    ];
    groups.forEach(g => {
      const items = list.filter(s => s.group === g.key);
      if (items.length) {
        bodyHtml += `<div class="mon-svc-group-title">${escHtml(g.title)}</div><div class="mon-svc-grid">${items.map(renderItem).join('')}</div>`;
      }
    });
  } else {
    bodyHtml = `<div class="mon-svc-grid">${list.map(renderItem).join('')}</div>`;
  }

  return { okCount, errCount, warnCount, bodyHtml };
}

function renderMonitoringServicesCard(d, grouped = false) {
  const { okCount, errCount, warnCount, bodyHtml } = monBuildServicesInnerHtml(d, grouped);
  return `
    <div class="card" id="mon-svc-card">
      <div class="card-header" style="flex-wrap:wrap;gap:8px">
        <h2>🔌 ${escHtml(fwTri('Services Status (LEDs)', 'État des Services (LEDs)', 'Estado de Servicios (LEDs)'))}</h2>
        <div class="mon-svc-summary" id="mon-svc-summary">
          <span class="mon-led-badge"><span class="mon-led sm ok"></span> ${okCount} OK</span>
          <span class="mon-led-badge"><span class="mon-led sm err"></span> ${errCount} ${escHtml(fwTri('Down', 'Arrêtés', 'Detenidos'))}</span>
          <span class="mon-led-badge"><span class="mon-led sm warn"></span> ${warnCount} ${escHtml(fwTri('Other', 'Autre', 'Otro'))}</span>
          ${!grouped ? `<button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.74rem" onclick="admSwitchMonSubTab('services')">${escHtml(fwTri('Grouped view →', 'Vue détaillée →', 'Vista detallada →'))}</button>` : ''}
        </div>
      </div>
      <div id="mon-svc-rack-inner" data-grouped="${grouped ? '1' : '0'}">${bodyHtml}</div>
    </div>`;
}

function renderMonitoringView(d, logs, monSub, keepFailsOpen) {
  const mon = d.monitoring || {};
  const f2b = (d.security && d.security.fail2ban) || {};
  const totalBanned = (f2b.jails || []).reduce((acc, j) => acc + Number(j.currently_banned || 0), 0);

  if (monSub === 'services') {
    return `<div data-mon-view="services">${renderMonitoringServicesCard(d, true)}</div>`;
  }

  if (monSub === 'fail2ban') {
    return `<div data-mon-view="fail2ban">${renderFail2banMonitorCard(d, keepFailsOpen)}</div>`;
  }

  if (monSub === 'audit') {
    const logRows = (logs || []).map(l => `<tr>
      <td><small style="color:var(--win-muted)">${escHtml(l.dt)}</small></td>
      <td><span class="tag">${escHtml(l.action)}</span></td>
      <td><strong>${escHtml(l.target)}</strong></td>
      <td>${escHtml(l.details)}</td>
    </tr>`).join('');
    return `
      <div data-mon-view="audit">
        <div class="card">
          <div class="card-header"><h2>📜 ${escHtml(t('adm_log_h'))}</h2></div>
          <table class="win-table">
            <colgroup><col style="width:18%"><col style="width:18%"><col style="width:22%"><col style="width:42%"></colgroup>
            <thead><tr><th>Date</th><th>Action</th><th>${escHtml(t('th_target'))}</th><th>${escHtml(t('th_details'))}</th></tr></thead>
            <tbody>${logRows}</tbody>
          </table>
        </div>
      </div>`;
  }

  if (monSub === 'network') {
    const sessRows = (mon.sessions || []).map(s => `<tr>
      <td><code>${escHtml(s.pid)}</code></td>
      <td><strong>${escHtml(s.user)}</strong> <small style="color:var(--win-muted)">(${escHtml(s.group)})</small></td>
      <td>${escHtml(s.machine)}</td>
      <td><span class="tag">${escHtml(s.protocol)}</span></td>
    </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(t('mon_no_sess'))}</td></tr>`;

    const shareRows = (mon.shares || []).map(sh => `<tr>
      <td><strong>${escHtml(sh.service)}</strong></td>
      <td><code>${escHtml(sh.pid)}</code></td>
      <td>${escHtml(sh.machine)}</td>
      <td><small style="color:var(--win-muted)">${escHtml(sh.connected)}</small></td>
    </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(t('mon_no_sess'))}</td></tr>`;

    return `
      <div data-mon-view="network">
        <div class="card">
          <div class="card-header"><h2>📡 ${escHtml(t('mon_smb_h'))}</h2></div>
          <table class="win-table">
            <colgroup><col style="width:14%"><col style="width:28%"><col style="width:36%"><col style="width:22%"></colgroup>
            <thead><tr><th>PID</th><th>${escHtml(t('th_account'))}</th><th>Machine / IP</th><th>Protocole</th></tr></thead>
            <tbody>${sessRows}</tbody>
          </table>
        </div>
        <div class="card">
          <div class="card-header"><h2>📂 ${escHtml(t('mon_shares_h'))}</h2></div>
          <table class="win-table">
            <colgroup><col style="width:24%"><col style="width:14%"><col style="width:30%"><col style="width:32%"></colgroup>
            <thead><tr><th>${escHtml(t('btn_share'))}</th><th>PID</th><th>Machine / IP</th><th>Date</th></tr></thead>
            <tbody>${shareRows}</tbody>
          </table>
        </div>
        <div class="card">
          <div class="card-header"><h2>🌐 ${escHtml(t('mon_net_h'))}</h2></div>
          <table class="win-table" style="table-layout:fixed;width:100%;margin-bottom:14px">
            <colgroup><col style="width:40%"><col style="width:30%"><col style="width:30%"></colgroup>
            <thead><tr><th>Interface</th><th>RX</th><th>TX</th></tr></thead>
            <tbody>${(((mon && mon.network && mon.network.interfaces) || []).length
              ? (mon.network.interfaces).map(it => `<tr><td><strong>${escHtml(it.iface || '')}</strong></td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(it.rx_bytes))}</td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(it.tx_bytes))}</td></tr>`).join('')
              : `<tr><td colspan="3" class="muted">${escHtml(t('mon_no_iface'))}</td></tr>`)}</tbody>
          </table>
          <table class="win-table" style="table-layout:fixed;width:100%">
            <colgroup><col style="width:14%"><col style="width:20%"><col style="width:15%"><col style="width:16%"><col style="width:17%"><col style="width:9%"><col style="width:9%"></colgroup>
            <thead><tr><th>${escHtml(t('mon_user'))}</th><th>Peer</th><th>AllowedIPs</th><th>Endpoint</th><th>Handshake</th><th>RX</th><th>TX</th></tr></thead>
            <tbody>${(((mon && mon.network && mon.network.peers) || []).length
              ? (mon.network.peers).map(pr => {
                  const hs = pr.latest_handshake ? escHtml(new Date(Number(pr.latest_handshake) * 1000).toLocaleString()) : '—';
                  const pk = escHtml(((pr.public_key || '').slice(0, 12)) + ((pr.public_key || '').length > 12 ? '…' : ''));
                  return `<tr><td><strong>${escHtml(pr.username || '—')}</strong></td><td><code>${pk}</code></td><td>${escHtml(pr.allowed_ips || '')}</td><td>${escHtml(pr.endpoint || '')}</td><td>${hs}</td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(pr.rx_bytes))}</td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(pr.tx_bytes))}</td></tr>`;
                }).join('')
              : `<tr><td colspan="7" class="muted">${escHtml(t('mon_no_wg'))}</td></tr>`)}</tbody>
          </table>
        </div>
      </div>`;
  }

  // Default: 'dashboard' — Automotive Gauge Cluster + Telemetry Strip + Services LED Rack
  const gaugesHtml = monBuildGaugeSpecs(d).map(monBuildCarGaugeCard).join('');
  return `
    <div data-mon-view="dashboard">
      <div class="mon-gauge-grid">${gaugesHtml}</div>
      <div class="mon-meta-strip">
        <div class="mon-meta-pill">
          <span class="mon-meta-ico">⏱️</span>
          <div class="mon-meta-txt">
            <span class="mon-meta-lbl">Uptime</span>
            <span class="mon-meta-val" data-mon-meta="uptime">${escHtml(mon.uptime || '—')}</span>
          </div>
        </div>
        <div class="mon-meta-pill">
          <span class="mon-meta-ico">⚙️</span>
          <div class="mon-meta-txt">
            <span class="mon-meta-lbl">${escHtml(fwTri('Processes', 'Processus', 'Procesos'))}</span>
            <span class="mon-meta-val" data-mon-meta="procs">${escHtml(String(mon.proc_count ?? '—'))}</span>
          </div>
        </div>
        <button type="button" class="mon-meta-pill" onclick="admSwitchMonSubTab('network')">
          <span class="mon-meta-ico">📡</span>
          <div class="mon-meta-txt">
            <span class="mon-meta-lbl">${escHtml(fwTri('SMB Sessions', 'Sessions SMB', 'Sesiones SMB'))}</span>
            <span class="mon-meta-val" data-mon-meta="smb">${(mon.sessions || []).length}</span>
          </div>
        </button>
        <button type="button" class="mon-meta-pill" onclick="admSwitchMonSubTab('fail2ban')">
          <span class="mon-meta-ico">🛡️</span>
          <div class="mon-meta-txt">
            <span class="mon-meta-lbl">Fail2ban</span>
            <span class="mon-meta-val" data-mon-meta="f2b">${totalBanned} ${escHtml(fwTri('banned', 'bannie(s)', 'baneadas'))}</span>
          </div>
        </button>
      </div>
      ${renderMonitoringServicesCard(d, false)}
      ${renderMonitoringPerfCard(d)}
    </div>`;
}

function monBuildPerfInnerHtml(d) {
  const perf = (d.monitoring && d.monitoring.perf) || {};
  const dc = perf.daemon_cache || {};
  const pool = perf.db_pool || {};
  const srv = perf.server || {};
  const mdb = srv.mariadb || {};
  const opc = srv.php_opcache || {};
  const ap = srv.apache || {};
  const rec = srv.recommended || {};

  const hitPct = (dc.hit_rate_pct !== undefined && dc.hit_rate_pct !== null) ? `${Number(dc.hit_rate_pct).toFixed(1)}%` : '—';
  const cacheSub = dc.max_entries
    ? `${dc.hits ?? 0} hits / ${dc.misses ?? 0} miss · ${dc.entries ?? 0}/${dc.max_entries} ${fwTri('entries', 'entrées', 'entradas')}`
    : fwTri('Daemon cache warming up…', 'Cache RAM en cours d’initialisation…', 'Inicializando caché RAM…');

  const poolPct = pool.enabled ? `${Number(pool.reuse_rate_pct || 0).toFixed(1)}%` : fwTri('Off', 'Inactif', 'Inactivo');
  const poolSub = pool.enabled
    ? `${pool.in_use ?? 0} ${fwTri('busy', 'actives', 'activas')} · ${pool.idle ?? 0} ${fwTri('idle', 'libres', 'libres')} (max ${pool.max_size ?? 24})`
    : fwTri('Restart daemon to enable pool', 'Redémarrer le daemon pour activer', 'Reiniciar daemon para activar');

  const bpMb = mdb.buffer_pool_mb ? `${mdb.buffer_pool_mb} Mo` : '—';
  const bpHit = (mdb.buffer_hit_pct !== null && mdb.buffer_hit_pct !== undefined) ? ` · hit ${mdb.buffer_hit_pct}%` : '';
  const sqlSub = mdb.max_connections
    ? `${mdb.threads_connected ?? 0}/${mdb.max_connections} conn. · ${mdb.qps ?? 0} req/s${bpHit}`
    : fwTri('Waiting for MariaDB metrics…', 'En attente des métriques MariaDB…', 'Esperando métricas de MariaDB…');

  const webVal = ap.mpm && ap.mpm !== 'unknown' ? ap.mpm.replace('mpm_', '').toUpperCase() : 'Apache2';
  const webSub = `${ap.http2_loaded ? 'HTTP/2 · ' : ''}KeepAlive · RAM ${srv.total_ram_mb || '—'} Mo`;

  const mkLedItem = (icon, title, detail, isOk) => {
    const led = isOk ? 'ok' : 'warn';
    const stLbl = isOk ? fwTri('Optimized', 'Optimisé', 'Optimizado') : fwTri('Default', 'Standard', 'Estándar');
    return `
      <div class="mon-svc-item st-${led}" title="${escHtml(title + ' — ' + detail)}">
        <div class="mon-svc-left">
          <span class="mon-led ${led}" aria-label="${escHtml(stLbl)}"></span>
          <div class="mon-svc-info">
            <span class="mon-svc-name">${icon} ${escHtml(title)}</span>
            <span class="mon-svc-unit">${escHtml(detail)}</span>
          </div>
        </div>
        <span class="mon-svc-state ${led}">${escHtml(stLbl)}</span>
      </div>`;
  };

  const mdbDetail = mdb.tuned
    ? `InnoDB ${mdb.buffer_pool_mb || rec.innodb_buffer_pool_mb || '?'}M · flush=${mdb.flush_trx_commit ?? 2} · ${mdb.max_connections || 200} conn.`
    : `${fwTri('Rec.', 'Rec.', 'Rec.')} ${rec.innodb_buffer_pool_mb || 512}M · 200 conn.`;
  const opcDetail = opc.tuned
    ? `OPcache ${rec.opcache_memory_mb || 128}M (${opc.conf_dirs_count || 1} SAPI)`
    : `${fwTri('Rec.', 'Rec.', 'Rec.')} OPcache ${rec.opcache_memory_mb || 128}M RAM`;
  const apDetail = ap.tuned
    ? `KeepAlive · ${rec.apache_max_workers || 75} workers${ap.http2_loaded ? ' · H2' : ''}`
    : `${fwTri('Rec.', 'Rec.', 'Rec.')} KeepAlive · ${rec.apache_max_workers || 75} workers`;

  return `
    <div class="mon-meta-strip" style="margin-bottom:12px">
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">⚡</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Daemon RAM Cache', 'Cache RAM Daemon', 'Caché RAM Daemon'))}</span>
          <span class="mon-meta-val">${escHtml(hitPct)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(cacheSub)}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">🔗</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('MariaDB Pool Reuse', 'Pool MariaDB', 'Pool MariaDB'))}</span>
          <span class="mon-meta-val">${escHtml(poolPct)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(poolSub)}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">🗄️</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">MariaDB InnoDB</span>
          <span class="mon-meta-val">${escHtml(bpMb)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(sqlSub)}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">🌐</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Web Engine', 'Moteur Web', 'Motor Web'))}</span>
          <span class="mon-meta-val">${escHtml(webVal)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(webSub)}</span>
        </div>
      </div>
    </div>
    <div class="mon-svc-grid">
      ${mkLedItem('🗄️', 'MariaDB Tuning', mdbDetail, !!mdb.tuned)}
      ${mkLedItem('🐘', 'PHP OPcache', opcDetail, !!opc.tuned)}
      ${mkLedItem('🌐', 'Apache KeepAlive', apDetail, !!ap.tuned)}
    </div>`;
}

function renderMonitoringPerfCard(d) {
  return `
    <div class="card" id="mon-perf-card">
      <div class="card-header" style="flex-wrap:wrap;gap:8px">
        <h2>⚡ ${escHtml(fwTri('Performance & Cache (SQL / Web / Daemon)', 'Performances & Cache (SQL / Web / Daemon)', 'Rendimiento y Caché (SQL / Web / Daemon)'))}</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-win sec" style="padding:5px 10px;font-size:.78rem" onclick="admPerfClearCache(this)">🧹 ${escHtml(fwTri('Clear RAM cache', 'Vider le cache RAM', 'Vaciar caché RAM'))}</button>
          <button type="button" class="btn-win" style="padding:5px 11px;font-size:.78rem" onclick="admPerfApplyTuning(this)">⚡ ${escHtml(fwTri('Optimize SQL / PHP / Apache', 'Optimiser SQL / PHP / Apache', 'Optimizar SQL / PHP / Apache'))}</button>
        </div>
      </div>
      <div id="mon-perf-card-body">${monBuildPerfInnerHtml(d)}</div>
    </div>`;
}

async function admPerfClearCache(btn) {
  if (btn) btn.disabled = true;
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'perf_clear_cache');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok) {
      showToast('🧹 ' + (j.message || fwTri('RAM cache cleared.', 'Cache RAM vidé.', 'Caché RAM vaciada.')), 'ok');
      const adminWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
      if (adminWin) await refreshAdminMonitoring(adminWin);
    } else {
      showToast(j.error || 'Error', 'err');
    }
  } catch (e) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function admPerfApplyTuning(btn) {
  const ok = confirm(
    fwTri(
      'Apply RAM-scaled tuning for MariaDB (InnoDB buffer pool), PHP OPcache, and Apache2 KeepAlive/Workers? MariaDB will restart briefly (2-5s) and Apache will reload safely.',
      'Appliquer l’optimisation automatique adaptée à la RAM pour MariaDB (InnoDB buffer pool), PHP OPcache et Apache2 (KeepAlive & Workers) ?\n\nMariaDB redémarrera brièvement (2-5 s) et Apache sera rechargé en toute sécurité.',
      '¿Aplicar la optimización automática para MariaDB, PHP OPcache y Apache2? MariaDB se reiniciará brevemente (2-5 s).'
    )
  );
  if (!ok) return;
  const orig = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '⏳ ' + escHtml(fwTri('Optimizing…', 'Optimisation…', 'Optimizando…'));
  }
  const adminWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'perf_apply');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok) {
      showToast('⚡ ' + (j.message || fwTri('Server tuning applied.', 'Optimisation serveur appliquée.', 'Optimización aplicada.')), 'ok');
      if (adminWin) await refreshAdminMonitoring(adminWin);
    } else {
      showToast(j.error || 'Error', 'err');
    }
  } catch (e) {
    // Apache reload may briefly drop the in-flight connection; re-check live status after 1.8s
    await new Promise(res => setTimeout(res, 1800));
    if (adminWin) await refreshAdminMonitoring(adminWin);
    const allOk = !!(adminStatusData && adminStatusData.monitoring && adminStatusData.monitoring.perf && adminStatusData.monitoring.perf.server && adminStatusData.monitoring.perf.server.all_tuned);
    if (allOk) {
      showToast('⚡ ' + fwTri('Server tuning applied (Apache reloaded).', 'Optimisation serveur appliquée (Apache rechargé).', 'Optimización aplicada (Apache recargado).'), 'ok');
    } else {
      showToast(t('err_network'), 'err');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  }
}

window.admPerfClearCache = admPerfClearCache;
window.admPerfApplyTuning = admPerfApplyTuning;

function admConfirmRestore(e, formEl, scope, target, bkpName) {
  e.preventDefault();
  const label = bkpName ? `« ${bkpName} »` : '';
  let msg = '';
  if (scope === 'all_with_sys') {
    msg = fwTri(
      `100% FULL RESTORE from ${label}?\n\nThis will overwrite ALL files, Samba accounts/groups, MariaDB database (Mail, Contacts, Calendar, Prefs, 2FA, App Store, AI) AND System configs (WireGuard, Firewall, SSL, Modules).`,
      `RESTAURATION 100 % COMPLÈTE depuis ${label} ?\n\nCeci écrasera TOUS les fichiers, comptes/groupes Samba, la base MariaDB (Mails, Contacts, Calendrier, Préférences, 2FA, App Store, IA) ET les configurations système (WireGuard, Firewall, SSL, Modules).`,
      `¿RESTAURACIÓN 100 % COMPLETA desde ${label}? Sobrescribirá archivos, Samba, MariaDB y configuraciones del sistema.`
    );
  } else if (scope === 'db_only') {
    msg = fwTri(
      `Restore MariaDB database ONLY from ${label}?\n\nMail accounts/cache, Contacts, Calendar, Preferences, 2FA, App Store & AI settings will be restored. User files will NOT be touched.`,
      `Restaurer uniquement la base MariaDB depuis ${label} ?\n\nLes mails, contacts, calendrier, préférences, 2FA, App Store et IA seront restaurés. Les fichiers utilisateurs ne seront PAS modifiés.`,
      `¿Restaurar solo la base de datos MariaDB desde ${label}? Los archivos no se modificarán.`
    );
  } else if (scope === 'sys_only') {
    msg = fwTri(
      `Restore System configs ONLY from ${label}?\n\nWireGuard VPN, Firewall rules, SSL/CA certificates and Module configs will be restored. User files & DB will NOT be touched.`,
      `Restaurer uniquement la configuration système depuis ${label} ?\n\nWireGuard VPN, pare-feu, certificats SSL/CA et configurations des modules seront restaurés. Les fichiers et la base SQL ne seront PAS modifiés.`,
      `¿Restaurar solo configuraciones del sistema desde ${label}?`
    );
  } else if (scope === 'user') {
    msg = fwTri(
      `Restore user "${target}" (files, mail cache & Samba account) from ${label}?`,
      `Restaurer l’utilisateur « ${target} » (fichiers, cache PJ mail et compte Samba) depuis ${label} ?`,
      `¿Restaurar el usuario "${target}" desde ${label}?`
    );
  } else if (scope === 'group') {
    msg = fwTri(
      `Restore group share "${target}" from ${label}?`,
      `Restaurer le partage de groupe « ${target} » depuis ${label} ?`,
      `¿Restaurar el grupo "${target}" desde ${label}?`
    );
  } else if (scope === 'public') {
    msg = fwTri(
      `Restore Public share from ${label}?`,
      `Restaurer le partage Public depuis ${label} ?`,
      `¿Restaurar la carpeta Public desde ${label}?`
    );
  } else {
    msg = fwTri(
      `Restore Files, Samba accounts/groups AND MariaDB apps data from ${label}?`,
      `Restaurer les Fichiers, comptes/groupes Samba ET la base MariaDB des applications (Mails, Contacts, Calendrier, Préférences, 2FA, App Store, IA) depuis ${label} ?`,
      `¿Restaurar Archivos, Samba y base MariaDB desde ${label}?`
    );
  }
  if (!confirm(msg)) return false;
  handleAdminForm(e, formEl);
  return false;
}
window.admConfirmRestore = admConfirmRestore;

function monPatchDashboardLive(box, d) {
  const mon = d.monitoring || {};
  const f2b = (d.security && d.security.fail2ban) || {};
  const totalBanned = (f2b.jails || []).reduce((acc, j) => acc + Number(j.currently_banned || 0), 0);

  monBuildGaugeSpecs(d).forEach(g => {
    const card = box.querySelector(`.mon-gauge-card[data-gauge-id="${g.id}"]`);
    if (!card) return;
    const pct = Math.max(0, Math.min(100, Number(g.pct || 0)));
    const { color, led } = monGaugeColor(pct, g.warnAt, g.critAt);
    const dashOffset = (MON_GAUGE_ARC_LEN * (1 - pct / 100)).toFixed(2);
    const needleDeg = (-120 + (pct / 100) * 240).toFixed(1);

    const arc = card.querySelector('[data-gauge-arc]');
    if (arc) {
      arc.setAttribute('stroke', color);
      arc.setAttribute('stroke-dashoffset', dashOffset);
    }
    const needle = card.querySelector('[data-gauge-needle]');
    if (needle) {
      needle.style.transform = `rotate(${needleDeg}deg)`;
      const poly = needle.querySelector('polygon');
      if (poly) poly.setAttribute('fill', color);
    }
    const hub = card.querySelector('[data-gauge-hub]');
    if (hub) hub.setAttribute('fill', color);
    const ledEl = card.querySelector('[data-gauge-led]');
    if (ledEl) ledEl.className = `mon-led sm ${led}`;
    const valEl = card.querySelector('[data-gauge-val]');
    if (valEl) valEl.textContent = g.display;
    const subEl = card.querySelector('[data-gauge-sub]');
    if (subEl) {
      subEl.textContent = g.sub;
      subEl.title = g.sub;
    }
  });

  const upEl = box.querySelector('[data-mon-meta="uptime"]');
  if (upEl) upEl.textContent = mon.uptime || '—';
  const prEl = box.querySelector('[data-mon-meta="procs"]');
  if (prEl) prEl.textContent = String(mon.proc_count ?? '—');
  const smbEl = box.querySelector('[data-mon-meta="smb"]');
  if (smbEl) smbEl.textContent = String((mon.sessions || []).length);
  const f2bEl = box.querySelector('[data-mon-meta="f2b"]');
  if (f2bEl) f2bEl.textContent = `${totalBanned} ${fwTri('banned', 'bannie(s)', 'baneadas')}`;

  const svcInner = box.querySelector('#mon-svc-rack-inner');
  const svcSum = box.querySelector('#mon-svc-summary');
  if (svcInner) {
    const grouped = svcInner.dataset.grouped === '1';
    const { okCount, errCount, warnCount, bodyHtml } = monBuildServicesInnerHtml(d, grouped);
    svcInner.innerHTML = bodyHtml;
    if (svcSum) {
      svcSum.innerHTML = `
        <span class="mon-led-badge"><span class="mon-led sm ok"></span> ${okCount} OK</span>
        <span class="mon-led-badge"><span class="mon-led sm err"></span> ${errCount} ${escHtml(fwTri('Down', 'Arrêtés', 'Detenidos'))}</span>
        <span class="mon-led-badge"><span class="mon-led sm warn"></span> ${warnCount} ${escHtml(fwTri('Other', 'Autre', 'Otro'))}</span>
        ${!grouped ? `<button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.74rem" onclick="admSwitchMonSubTab('services')">${escHtml(fwTri('Grouped view →', 'Vue détaillée →', 'Vista detallada →'))}</button>` : ''}`;
    }
  }

  const perfBody = box.querySelector('#mon-perf-card-body');
  if (perfBody) {
    perfBody.innerHTML = monBuildPerfInnerHtml(d);
  }
}

async function checkAppUpdate(meta, silent = false) {
  const bar = meta && meta.bodyEl.querySelector('.admin-update-bar');
  const msgEl = meta && meta.bodyEl.querySelector('.admin-update-msg');
  const verBadge = meta && meta.bodyEl.querySelector('.admin-ver-badge');
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'check_update');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j.ok) {
      if (!silent) showToast(j.error || 'Error', 'err');
      return;
    }
    if (verBadge && j.current_version) verBadge.textContent = 'v' + j.current_version;
    const coreUpd = !!(j.core_update_available !== undefined ? j.core_update_available : (j.update_available && !j.pro_update_available));
    const proUpd = !!j.pro_update_available;
    if ((coreUpd || proUpd) && bar && msgEl) {
      const parts = [];
      if (coreUpd && j.remote_version) {
        parts.push(`IsrBox <strong>v${escHtml(j.remote_version)}</strong> (${escHtml(t('upd_current'))} : v${escHtml(j.current_version)})`);
      }
      if (proUpd && j.pro_remote_version) {
        const curP = j.pro_current_version ? `v${escHtml(j.pro_current_version)}` : 'non installé';
        parts.push(`👑 Pack Pro <strong>v${escHtml(j.pro_remote_version)}</strong> (${escHtml(t('upd_current'))} : ${curP})`);
      }
      msgEl.innerHTML = `🚀 <strong>${escHtml(t('upd_new_avail'))} :</strong> ${parts.join(' &nbsp;+&nbsp; ')}`;
      bar.style.display = 'flex';
      if (!silent) {
        const shortParts = [];
        if (coreUpd && j.remote_version) shortParts.push(`IsrBox v${j.remote_version}`);
        if (proUpd && j.pro_remote_version) shortParts.push(`Pro v${j.pro_remote_version}`);
        showToast(`${t('upd_new_avail')} : ${shortParts.join(' + ')}`, 'ok');
      }
    } else {
      if (bar) bar.style.display = 'none';
      if (!silent) {
        if (j.error) showToast(j.error, 'err');
        else {
          const proTxt = (j.pro_licensed && j.pro_current_version) ? ` · Pro v${j.pro_current_version}` : '';
          showToast(`${t('upd_uptodate')} (v${j.current_version}${proTxt})`, 'ok');
        }
      }
    }
  } catch (e) {
    if (!silent) showToast(t('err_network'), 'err');
  }
}

async function refreshAdminStatus(meta, opts = {}) {
  const silent = !!(opts && opts.silent);
  const busy = !silent && meta && meta.bodyEl.querySelector('.admin-busy-bar');
  if (busy) busy.style.display = 'block';
  try {
    const r = await fetch('/api/admin.php?ajax_admin_status=1');
    const j = await r.json();
    if (j.ok && j.status) {
      adminStatusData = j.status;
      syncAdminTrayPills(adminStatusData);
      if (meta) renderAdminHub(meta);
    } else if (!silent) {
      showToast(j.error || 'Error', 'err');
    }
  } catch (e) {
    if (!silent) showToast(t('err_network'), 'err');
  } finally {
    if (busy) busy.style.display = 'none';
  }
}

async function refreshAdminMonitoring(meta) {
  try {
    const r = await fetch('/api/admin.php?ajax_admin_monitoring=1');
    const j = await r.json();
    if (j.ok && j.monitoring) {
      if (!adminStatusData || typeof adminStatusData !== 'object') adminStatusData = {};
      adminStatusData.monitoring = j.monitoring;
      if (Array.isArray(j.logs)) adminStatusData.logs = j.logs;
      if (meta && meta.adminActiveTab === 'monitoring') {
        const box = meta.bodyEl.querySelector('.admin-tab-content');
        const prevY = box ? box.scrollTop : 0;
        renderAdminHub(meta, { preservePoll: true });
        if (box) box.scrollTop = prevY;
      }
    }
  } catch (e) {}
}

window.openAdminWindow = openAdminWindow;
if (typeof IS_ADMIN !== 'undefined' && IS_ADMIN) {
  setTimeout(() => {
    if (!adminStatusData || !adminStatusData.services) {
      refreshAdminStatus(null, { silent: true });
    } else {
      syncAdminTrayPills(adminStatusData);
    }
  }, 80);
}


function fwTri(en, fr, es) {
  if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
  const l = (typeof currentLang !== 'undefined' ? currentLang : 'en');
  return l === 'fr' ? fr : (l === 'es' ? (es || en) : en);
}

function fwSubmitQuick(payload) {
  const form = document.createElement('form');
  form.style.display = 'none';
  for (const [k, v] of Object.entries(payload)) {
    const inp = document.createElement('input');
    inp.type = 'hidden';
    inp.name = k;
    inp.value = String(v ?? '');
    form.appendChild(inp);
  }
  document.body.appendChild(form);
  handleAdminForm(new Event('submit', { cancelable: true }), form);
  setTimeout(() => form.remove(), 1000);
}

function fwSelectChain(chain) {
  window.__fwActiveChain = chain;
  const adminWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  if (adminWin && typeof renderAdminHub === 'function') {
    renderAdminHub(adminWin);
  }
}

function fwOnProtoChange(sel) {
  const form = sel.closest('form') || sel.closest('tr');
  if (!form) return;
  const portInp = form.querySelector('input[name="fw_port"], .fw-edit-port');
  if (!portInp) return;
  const p = (sel.value || 'tcp').toLowerCase();
  const needsPort = (p === 'tcp' || p === 'udp' || p === 'tcp+udp');
  portInp.disabled = !needsPort;
  portInp.required = needsPort;
  if (!needsPort) portInp.value = '';
}

function fwFillService(proto, port, comment) {
  const form = document.getElementById('fw-add-form');
  if (!form) return;
  const pSel = form.querySelector('select[name="fw_proto"]');
  const pInp = form.querySelector('input[name="fw_port"]');
  const cInp = form.querySelector('input[name="fw_comment"]');
  const aSel = form.querySelector('select[name="fw_action"]');
  if (aSel) aSel.value = 'ACCEPT';
  if (pSel) { pSel.value = proto; fwOnProtoChange(pSel); }
  if (pInp && port) pInp.value = String(port);
  if (cInp) cInp.value = comment || '';
  if (pInp && !pInp.disabled) pInp.focus();
}

function fwFocusIface(ifName) {
  const form = document.getElementById('fw-add-form');
  if (!form) return;
  const sel = form.querySelector('select[name="fw_iface"]');
  if (sel) {
    sel.value = ifName;
    sel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    sel.focus();
  }
}

function fwApplyDefaultProfile(profile) {
  const msgs = {
    standard: fwTri(
      'Apply recommended IsrBox firewall rules? (INPUT=DROP, allows SSH, Web HTTPS, Samba SMB, WireGuard VPN, Loopback & Ping)',
      'Appliquer les règles pare-feu par défaut IsrBox ? (INPUT=DROP, autorise SSH, Web HTTPS, Samba SMB, WireGuard VPN, Loopback & Ping)',
      '¿Aplicar las reglas predeterminadas de IsrBox? (INPUT=DROP, permite SSH, Web HTTPS, Samba SMB, WireGuard VPN, Loopback y Ping)'
    ),
    strict: fwTri(
      'Apply strict IsrBox rules? (Samba SMB restricted to LAN/VPN RFC1918 subnets only)',
      'Appliquer les règles IsrBox Strictes ? (Samba SMB limité uniquement aux réseaux locaux/VPN privés)',
      '¿Aplicar reglas estrictas de IsrBox? (Samba SMB restringido solo a redes LAN/VPN privadas)'
    ),
    open: fwTri(
      'Reset INPUT firewall to ACCEPT all traffic and flush custom INPUT rules?',
      'Réinitialiser le pare-feu INPUT en mode TOUT AUTORISER (ACCEPT) et vider les règles INPUT ?',
      '¿Restablecer el firewall INPUT a ACCEPT y limpiar las reglas personalizadas?'
    ),
  };
  if (!confirm(msgs[profile] || msgs.standard)) return;
  fwSubmitQuick({ sub_action: 'fw_defaults', fw_profile: profile });
}

function fwChangePolicy(chain, policy) {
  if (policy === 'DROP' && chain === 'INPUT') {
    const ok = confirm(fwTri(
      'Set INPUT default policy to DROP? (SSH, Web UI, Loopback and Established connections are automatically protected against lockout.)',
      'Passer la politique par défaut INPUT en DROP (bloquer tout sauf règles) ? (SSH, interface Web, Loopback et connexions établies seront automatiquement protégés.)',
      '¿Establecer política predeterminada INPUT en DROP? (SSH, Web, Loopback y conexiones establecidas se protegerán automáticamente.)'
    ));
    if (!ok) return;
  }
  fwSubmitQuick({ sub_action: 'fw_policy', fw_chain: chain, fw_policy: policy });
}

function fwMoveRule(chain, num, dir) {
  fwSubmitQuick({ sub_action: 'fw_move', fw_chain: chain, fw_rule_num: String(num), fw_dir: dir });
}

function fwZeroCounters(chain) {
  fwSubmitQuick({ sub_action: 'fw_zero', fw_chain: chain || '' });
}

function fwToggleRawDump() {
  const el = document.getElementById('fw-raw-dump-box');
  if (el) el.classList.toggle('open');
}

function fwStartEditRow(btn, num, chain, action, proto, port, srcIp, dstIp, iface, comment, ifacesList) {
  const tr = btn.closest('tr');
  if (!tr) return;
  if (!tr.dataset.origHtml) tr.dataset.origHtml = tr.innerHTML;
  const cleanSrc = (!srcIp || srcIp === '0.0.0.0/0') ? '' : srcIp;
  const cleanDst = (!dstIp || dstIp === '0.0.0.0/0') ? '' : dstIp;
  const curIf = (!iface || iface === '*') ? '' : iface;
  const curProto = ['tcp', 'udp', 'icmp', 'all'].includes(proto) ? proto : 'tcp';
  const curAct = ['ACCEPT', 'DROP', 'REJECT'].includes(action) ? action : 'ACCEPT';
  const allIfs = Array.from(new Set(['', ...(Array.isArray(ifacesList) ? ifacesList : []), curIf].filter(Boolean)));
  const ifOpts = [`<option value="">${escHtml(t('fw_all_ifaces'))}</option>`, ...allIfs.map(n => `<option value="${escHtml(n)}" ${curIf === n ? 'selected' : ''}>${escHtml(n)}</option>`)].join('');
  const needsPort = (curProto === 'tcp' || curProto === 'udp');

  tr.innerHTML = `
    <td><strong>#${escHtml(String(num))}</strong></td>
    <td colspan="4">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:6px;align-items:center">
        <select class="fw-edit-action" style="padding:4px 6px">
          <option value="ACCEPT" ${curAct === 'ACCEPT' ? 'selected' : ''}>✅ ACCEPT</option>
          <option value="DROP" ${curAct === 'DROP' ? 'selected' : ''}>🚫 DROP</option>
          <option value="REJECT" ${curAct === 'REJECT' ? 'selected' : ''}>⛔ REJECT</option>
        </select>
        <select class="fw-edit-proto" style="padding:4px 6px" onchange="fwOnProtoChange(this)">
          <option value="tcp" ${curProto === 'tcp' ? 'selected' : ''}>TCP</option>
          <option value="udp" ${curProto === 'udp' ? 'selected' : ''}>UDP</option>
          <option value="icmp" ${curProto === 'icmp' ? 'selected' : ''}>ICMP</option>
          <option value="all" ${curProto === 'all' ? 'selected' : ''}>ALL</option>
        </select>
        <input type="text" class="fw-edit-port" value="${escHtml(needsPort ? String(port || '') : '')}" ${needsPort ? '' : 'disabled'} placeholder="Port / a:b" style="padding:4px 6px">
        <select class="fw-edit-iface" style="padding:4px 6px">${ifOpts}</select>
        <input type="text" class="fw-edit-src" value="${escHtml(cleanSrc)}" placeholder="Src CIDR" style="padding:4px 6px">
        <input type="text" class="fw-edit-dst" value="${escHtml(cleanDst)}" placeholder="Dst CIDR" style="padding:4px 6px">
        <input type="text" class="fw-edit-cmt" value="${escHtml(comment || '')}" placeholder="${escHtml(fwTri('Comment', 'Commentaire', 'Comentario'))}" style="padding:4px 6px">
      </div>
    </td>
    <td style="white-space:nowrap">
      <div class="act-row" style="gap:5px;flex-wrap:nowrap">
        <button type="button" class="btn-win" onclick="fwSaveEditRow(this, ${escHtml(JSON.stringify(String(num)))}, ${escHtml(JSON.stringify(chain))})">${escHtml(t('btn_save'))}</button>
        <button type="button" class="btn-win sec" onclick="fwCancelEditRow(this)">${escHtml(t('btn_cancel'))}</button>
      </div>
    </td>`;
}

function fwCancelEditRow(btn) {
  const tr = btn.closest('tr');
  if (tr && tr.dataset.origHtml) {
    tr.innerHTML = tr.dataset.origHtml;
  }
}

function fwSaveEditRow(btn, num, chain) {
  const tr = btn.closest('tr');
  if (!tr) return;
  const action = (tr.querySelector('.fw-edit-action')?.value || 'ACCEPT').trim().toUpperCase();
  const proto = (tr.querySelector('.fw-edit-proto')?.value || 'tcp').trim().toLowerCase();
  const iface = (tr.querySelector('.fw-edit-iface')?.value || '').trim();
  const port = (tr.querySelector('.fw-edit-port')?.value || '').trim();
  const srcIp = (tr.querySelector('.fw-edit-src')?.value || '').trim();
  const dstIp = (tr.querySelector('.fw-edit-dst')?.value || '').trim();
  const comment = (tr.querySelector('.fw-edit-cmt')?.value || '').trim();
  if ((proto === 'tcp' || proto === 'udp') && !/^\d{1,5}(?::\d{1,5})?$/.test(port)) {
    showToast(t('fw_invalid_port'), 'err');
    return;
  }
  fwSubmitQuick({
    sub_action: 'fw_edit',
    fw_rule_num: String(num),
    fw_chain: chain || 'INPUT',
    fw_action: action,
    fw_proto: proto,
    fw_port: (proto === 'tcp' || proto === 'udp') ? port : '',
    fw_source: srcIp,
    fw_dest: dstIp,
    fw_iface: iface,
    fw_comment: comment
  });
}

function fwDetectActiveProfile(inChain, det) {
  const pol = String(inChain?.policy || 'ACCEPT').toUpperCase();
  const rules = Array.isArray(inChain?.rules) ? inChain.rules : [];
  if (pol === 'ACCEPT' && rules.length === 0) return 'open';
  if (pol !== 'DROP') return 'custom';
  const raws = rules.map(r => String(r.raw || '') + ' ' + String(r.src || '') + ' ' + String(r.comment || ''));
  const hasStrictSmb = raws.some(s => /\b445\b/.test(s) && (/(192\.168\.|10\.|172\.16\.|wg0|Strict|LAN)/i.test(s)));
  if (hasStrictSmb) return 'strict';
  const hasOpenSmb = raws.some(s => /\b445\b/.test(s) && !/(192\.168\.|10\.|172\.16\.|wg0)/i.test(s));
  if (hasOpenSmb) return 'standard';
  return 'custom';
}

function fwDescribeRule(r, det) {
  const raw = String(r.raw || '');
  const port = String(r.port || ((raw.match(/dpts?:(\d+(?::\d+)?)/) || [])[1] || ''));
  const proto = String(r.prot || 'all').toLowerCase();
  const iface = String(r.iface || '*');
  const src = String(r.src || '0.0.0.0/0');
  const webP = String(det.web || 8088);
  const sshP = String(det.ssh || 22);
  const wgP = String(det.wg || 51820);

  if (/ctstate|state\s+(?:RELATED|ESTABLISHED)/i.test(raw)) {
    return { icon: '🔁', label: fwTri('Established connections (auto)', 'Connexions déjà établies (système)', 'Conexiones establecidas (sistema)'), isSystem: true };
  }
  if (iface === 'lo' && !port) {
    return { icon: '🏠', label: fwTri('Local server traffic (lo)', 'Trafic interne serveur (loopback lo)', 'Tráfico local del servidor (lo)'), isSystem: true };
  }
  if (port === webP) {
    return { icon: '🌐', label: `IsrBox Web UI (${proto.toUpperCase()} ${port})`, isSystem: false };
  }
  if (port === sshP || port === '22') {
    return { icon: '🔑', label: `SSH (${proto.toUpperCase()} ${port})`, isSystem: false };
  }
  if (port === '445' || port === '139' || /\b445\b/.test(raw)) {
    const scope = (src !== '0.0.0.0/0' || iface === 'wg0') ? fwTri(' (LAN/VPN only)', ' (LAN/VPN uniquement)', ' (solo LAN/VPN)') : '';
    return { icon: '📂', label: `Samba SMB (${port || '445/139'})${scope}`, isSystem: false };
  }
  if (port === wgP || port === '51820') {
    return { icon: '🛡️', label: `WireGuard VPN (UDP ${port})`, isSystem: false };
  }
  if (port === '80' || port === '443') {
    return { icon: '🌐', label: `${port === '443' ? 'HTTPS' : 'HTTP'} Web (${proto.toUpperCase()} ${port})`, isSystem: false };
  }
  if (port === '53') {
    return { icon: '🧭', label: `DNS (${proto.toUpperCase()} 53)`, isSystem: false };
  }
  if (port === '993' || port === '587' || port === '465') {
    return { icon: '📧', label: `Mail (${proto.toUpperCase()} ${port})`, isSystem: false };
  }
  if (proto === 'icmp') {
    return { icon: '📡', label: fwTri('ICMP Ping', 'Ping réseau (ICMP)', 'Ping de red (ICMP)'), isSystem: false };
  }
  if (r.comment) {
    return { icon: '📌', label: `${r.comment}${port ? ` (${proto.toUpperCase()} ${port})` : ''}`, isSystem: false };
  }
  if (port) {
    return { icon: '🔌', label: `${fwTri('Port', 'Port', 'Puerto')} ${port} (${proto.toUpperCase()})`, isSystem: false };
  }
  return { icon: '⚙️', label: fwTri(`All ${proto.toUpperCase()} traffic`, `Tout le trafic ${proto.toUpperCase()}`, `Todo el tráfico ${proto.toUpperCase()}`), isSystem: false };
}

function renderFirewallTab(d) {
  const fw = (d && (d.firewall || (d.data && d.data.firewall) || (d.status && d.status.firewall))) || { policy: 'ACCEPT', rules: [], interfaces: [], network_cards: [], chains: {} };
  const chains = fw.chains && fw.chains.INPUT ? fw.chains : {
    INPUT: { policy: fw.policy || 'ACCEPT', pkts: '0', bytes: '0', rules: fw.rules || [] },
    OUTPUT: { policy: 'ACCEPT', pkts: '0', bytes: '0', rules: [] },
    FORWARD: { policy: 'ACCEPT', pkts: '0', bytes: '0', rules: [] },
  };
  const activeChain = ['INPUT', 'OUTPUT', 'FORWARD'].includes(window.__fwActiveChain) ? window.__fwActiveChain : 'INPUT';
  const curChainData = chains[activeChain] || chains.INPUT;
  const rules = curChainData.rules || [];
  const curPol = (curChainData.policy || 'ACCEPT').toUpperCase();
  const inPol = String(chains.INPUT?.policy || 'ACCEPT').toUpperCase();
  const inCount = (chains.INPUT?.rules || []).length;
  const fwProtected = (inPol === 'DROP');
  const ifaces = Array.isArray(fw.interfaces) && fw.interfaces.length ? fw.interfaces : [];
  const cards = Array.isArray(fw.network_cards) ? fw.network_cards : [];
  const det = fw.detected_ports || { web: 8088, ssh: 22, wg: 51820, smb: [445, 139] };
  const activeProfile = fwDetectActiveProfile(chains.INPUT, det);
  window.__fwInterfacesCache = ifaces;

  const ifaceOptions = [`<option value="">${escHtml(t('fw_iface_all_opt'))}</option>`, ...ifaces.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`)].join('');

  const profileLabels = {
    standard: fwTri('IsrBox Standard', 'Profil IsrBox Standard', 'Perfil IsrBox Estándar'),
    strict: fwTri('IsrBox Strict (LAN/VPN)', 'Profil IsrBox Strict (LAN/VPN)', 'Perfil IsrBox Estricto (LAN/VPN)'),
    open: fwTri('Disabled (Open)', 'Désactivé (Tout autorisé)', 'Desactivado (Abierto)'),
    custom: fwTri('Custom Rules', 'Règles personnalisées', 'Reglas personalizadas'),
  };

  // 1. Network Interface Cards HTML
  const kindIcon = (k) => k === 'wifi' ? '📶' : (k === 'vpn' ? '🛡️' : (k === 'bridge' ? '🔀' : (k === 'loopback' ? '🔁' : (k === 'virtual' ? '🧩' : '🔌'))));
  const kindLabel = (k) => ({
    ethernet: 'Ethernet',
    wifi: 'Wi-Fi',
    vpn: 'VPN WireGuard',
    bridge: fwTri('Bridge', 'Pont / Bridge', 'Puente / Bridge'),
    virtual: fwTri('Virtual', 'Virtuel', 'Virtual'),
    loopback: 'Loopback'
  }[k] || k);

  const nicCardsHtml = cards.length ? cards.map(c => {
    const stCls = c.state === 'UP' ? 'up' : (c.state === 'DOWN' ? 'down' : 'other');
    const v4Str = (c.ipv4 && c.ipv4.length) ? c.ipv4.join(', ') : fwTri('No IPv4', 'Aucune IPv4', 'Sin IPv4');
    const v6Str = (c.ipv6 && c.ipv6.length) ? c.ipv6[0] : '';
    const spdStr = c.speed_mbps > 0 ? (c.speed_mbps >= 1000 ? `${(c.speed_mbps / 1000).toFixed(c.speed_mbps % 1000 ? 1 : 0)} Gbps` : `${c.speed_mbps} Mbps`) : '';
    const rxStr = typeof formatBytes === 'function' ? formatBytes(c.rx_bytes || 0) : `${c.rx_bytes || 0} B`;
    const txStr = typeof formatBytes === 'function' ? formatBytes(c.tx_bytes || 0) : `${c.tx_bytes || 0} B`;
    return `
      <div class="nic-card ${c.is_default ? 'is-default' : ''}">
        <div class="nic-head">
          <div class="nic-name">
            <span>${kindIcon(c.kind)}</span>
            <span>${escHtml(c.name)}</span>
            ${c.is_default ? `<span class="tag" style="font-size:.66rem;padding:1px 6px">⭐ ${escHtml(fwTri('Default', 'Défaut', 'Predet.'))}</span>` : ''}
          </div>
          <span class="nic-state ${stCls}">${escHtml(c.state)}</span>
        </div>
        <div class="nic-meta">
          <div>${escHtml(kindLabel(c.kind))}${spdStr ? ` &bull; <strong>${escHtml(spdStr)}</strong>` : ''}${c.mtu ? ` &bull; MTU ${c.mtu}` : ''}</div>
          <div>IPv4 : <code>${escHtml(v4Str)}</code></div>
          ${v6Str ? `<div>IPv6 : <code style="font-size:.71rem">${escHtml(v6Str)}</code></div>` : ''}
          ${c.gateway ? `<div>${escHtml(fwTri('Gateway', 'Passerelle', 'Puerta de enlace'))} : <code>${escHtml(c.gateway)}</code></div>` : ''}
          ${c.mac ? `<div>MAC : <code>${escHtml(c.mac)}</code>${c.driver ? ` (${escHtml(c.driver)})` : ''}</div>` : ''}
        </div>
        <div class="nic-foot">
          <span>⬇️ ${escHtml(rxStr)} &nbsp; ⬆️ ${escHtml(txStr)}</span>
          ${c.name !== 'lo' ? `<button type="button" class="fw-chip" style="padding:2px 7px;font-size:.7rem" onclick="fwFocusIface(${escHtml(JSON.stringify(c.name))})">+ ${escHtml(fwTri('Rule', 'Règle', 'Regla'))}</button>` : ''}
        </div>
      </div>`;
  }).join('') : `<div style="color:var(--win-muted);font-size:.82rem">${escHtml(fwTri('No network interfaces detected.', 'Aucune carte réseau détectée.', 'No se detectaron tarjetas de red.'))}</div>`;

  // 2. Rules Table HTML
  const protectedPorts = new Set([22, Number(det.ssh || 22), Number(det.web || 8088)]);
  const rows = rules.map((r, idx) => {
    const raw = r.raw || '';
    const sugPort = r.port || ((raw.match(/dpts?:(\d+(?::\d+)?)/) || [])[1] || '');
    const sugProto = (r.prot || 'all').toLowerCase();
    const sugSrc = r.src || '0.0.0.0/0';
    const sugDst = r.dst || '0.0.0.0/0';
    const sugIface = r.iface || '*';
    const sugAct = (r.target || 'ACCEPT').toUpperCase();
    const actCls = sugAct === 'ACCEPT' ? 'accept' : (sugAct === 'DROP' ? 'drop' : (sugAct === 'REJECT' ? 'reject' : 'other'));
    const actHuman = sugAct === 'ACCEPT'
      ? fwTri('ALLOW', 'AUTORISER', 'PERMITIR')
      : (sugAct === 'DROP' ? fwTri('BLOCK', 'BLOQUER', 'BLOQUEAR') : (sugAct === 'REJECT' ? fwTri('REJECT', 'REJETER', 'RECHAZAR') : sugAct));
    let isProtected = false;
    if (activeChain === 'INPUT') {
      for (const pp of protectedPorts) {
        if (new RegExp(`\\bdpt:${pp}\\b|\\bdports\\s+[^\\s]*\\b${pp}\\b`).test(raw)) {
          isProtected = true;
          break;
        }
      }
    }
    const lockTitle = escHtml(fwTri(
      'Protected SSH / IsrBox Web UI rule (anti-lockout)',
      'Règle SSH / Interface Web IsrBox protégée (anti-coupure)',
      'Regla SSH / Web IsrBox protegida (antibloqueo)'
    ));
    const desc = fwDescribeRule(r, det);
    const pktNum = parseInt(String(r.pkts || '0').replace(/[^0-9]/g, ''), 10) || 0;
    const isComplex = /ctstate|state\s+RELATED|state\s+ESTABLISHED|lo\b/.test(raw) && !sugPort;
    const srcLabel = sugSrc === '0.0.0.0/0' ? fwTri('Anywhere (*)', 'Partout (*)', 'Cualquiera (*)') : sugSrc;
    const srcDstStr = (sugDst && sugDst !== '0.0.0.0/0') ? `${srcLabel} → ${sugDst}` : srcLabel;

    return `
    <tr class="fw-rule-row act-${actCls}">
      <td><strong>#${escHtml(r.num || '')}</strong></td>
      <td>
        <span class="fw-state-dot ${pktNum > 0 ? '' : 'idle'}" title="${escHtml(fwTri('Rule is active in kernel iptables', 'Règle active dans le pare-feu Linux', 'Regla activa en iptables'))}">
          ● ${escHtml(fwTri('Active', 'Active', 'Activa'))}
        </span>
      </td>
      <td><span class="fw-badge ${actCls}">${escHtml(actHuman)}</span></td>
      <td>
        <div class="fw-rule-title">
          <span>${desc.icon} ${escHtml(desc.label)}</span>
          ${isProtected ? `<span class="tag" style="font-size:.66rem;padding:1px 6px" title="${lockTitle}">🔒 ${escHtml(fwTri('Protected', 'Protégée', 'Protegida'))}</span>` : ''}
          ${(r.comment && !desc.label.includes(r.comment)) ? `<span class="tag" style="font-size:.66rem;padding:1px 6px">💬 ${escHtml(r.comment)}</span>` : ''}
        </div>
        <div class="fw-rule-tech">${escHtml(sugProto.toUpperCase())} &bull; ${escHtml(sugIface === '*' ? fwTri('All NICs', 'Toutes cartes', 'Todas') : sugIface)} &bull; ${escHtml(srcDstStr)}${r.extra ? ` &bull; ${escHtml(r.extra)}` : ''}</div>
      </td>
      <td style="font-size:.74rem;color:var(--win-muted);white-space:nowrap">
        <strong>${escHtml(r.pkts || '0')}</strong> <small>${escHtml(fwTri('pkts', 'paq.', 'paq.'))}</small><br>
        <small>${escHtml(r.bytes || '0')}</small>
      </td>
      <td style="white-space:nowrap">
        <div class="act-row" style="gap:4px;flex-wrap:nowrap">
          <button type="button" class="btn-win sec" style="padding:3px 6px" ${idx === 0 ? 'disabled' : ''} title="${escHtml(fwTri('Move up', 'Monter', 'Subir'))}" onclick="fwMoveRule(${escHtml(JSON.stringify(activeChain))}, ${escHtml(JSON.stringify(String(r.num || '')))}, 'up')">▲</button>
          <button type="button" class="btn-win sec" style="padding:3px 6px" ${idx === rules.length - 1 ? 'disabled' : ''} title="${escHtml(fwTri('Move down', 'Descendre', 'Bajar'))}" onclick="fwMoveRule(${escHtml(JSON.stringify(activeChain))}, ${escHtml(JSON.stringify(String(r.num || '')))}, 'down')">▼</button>
          <button type="button" class="btn-win sec" style="padding:3px 7px" ${(isProtected || isComplex) ? `disabled title="${isProtected ? lockTitle : escHtml(fwTri('System stateful rule', 'Règle système', 'Regla del sistema'))}"` : ''} onclick="fwStartEditRow(this,${escHtml(JSON.stringify(String(r.num || '')))},${escHtml(JSON.stringify(activeChain))},${escHtml(JSON.stringify(sugAct))},${escHtml(JSON.stringify(sugProto))},${escHtml(JSON.stringify(String(sugPort)))},${escHtml(JSON.stringify(sugSrc))},${escHtml(JSON.stringify(sugDst))},${escHtml(JSON.stringify(sugIface))},${escHtml(JSON.stringify(r.comment || ''))},window.__fwInterfacesCache)">✏️</button>
          <form onsubmit="handleAdminForm(event, this)" style="display:inline;margin:0">
            <input type="hidden" name="sub_action" value="fw_del">
            <input type="hidden" name="fw_chain" value="${escHtml(activeChain)}">
            <input type="hidden" name="fw_rule_num" value="${escHtml(r.num || '')}">
            <button type="submit" class="btn-win danger" style="padding:3px 7px" ${(isProtected && curPol === 'DROP') ? `disabled title="${lockTitle}"` : ''} title="${escHtml(t('cmd_del'))}">🗑️</button>
          </form>
        </div>
      </td>
    </tr>`;
  }).join('');

  const chBtn = (name, icon, lbl) => {
    const cd = chains[name] || { policy: 'ACCEPT', rules: [] };
    const polCls = cd.policy === 'DROP' ? 'drop' : 'accept';
    return `<button type="button" class="fw-chain-tab ${activeChain === name ? 'active' : ''}" onclick="fwSelectChain('${name}')">
      <span>${icon} ${escHtml(lbl)}</span>
      <span class="tag" style="font-size:.69rem;padding:1px 6px">${(cd.rules || []).length}</span>
      <span class="fw-badge ${polCls}" style="font-size:.66rem;padding:1px 5px">${escHtml(cd.policy || 'ACCEPT')}</span>
    </button>`;
  };

  const profCard = (key, icon, title, desc, btnLabel, dangerBtn = false) => {
    const isAct = activeProfile === key;
    const actClass = isAct ? (key === 'open' ? 'is-active-open' : 'is-active') : '';
    return `
      <div class="fw-prof-card ${actClass}">
        <div>
          <div class="fw-prof-head">
            <span class="fw-prof-title">${icon} ${escHtml(title)}</span>
            ${isAct ? `<span class="sec-pill ${key === 'open' ? 'err' : 'ok'}">✓ ${escHtml(fwTri('ACTIVE', 'ACTIF', 'ACTIVO'))}</span>` : ''}
          </div>
          <div class="fw-prof-desc" style="margin-top:6px">${escHtml(desc)}</div>
        </div>
        <div class="fw-prof-foot">
          <small style="color:var(--win-muted)">${key === 'open' ? 'INPUT: ACCEPT' : 'INPUT: DROP'}</small>
          ${isAct
            ? `<button type="button" class="btn-win sec" style="padding:4px 10px;font-size:.75rem" onclick="fwApplyDefaultProfile('${key}')">🔄 ${escHtml(fwTri('Re-apply', 'Réappliquer', 'Reaplicar'))}</button>`
            : `<button type="button" class="btn-win ${dangerBtn ? 'danger' : ''}" style="padding:4px 11px;font-size:.75rem" onclick="fwApplyDefaultProfile('${key}')">${escHtml(btnLabel)}</button>`}
        </div>
      </div>`;
  };

  const emptyMsg = curPol === 'ACCEPT'
    ? fwTri(
        'No active rules in this chain — default policy ACCEPT currently allows all traffic. Choose an IsrBox profile above to protect the server.',
        'Aucune règle active sur cette chaîne — la politique par défaut ACCEPT autorise actuellement tout le trafic. Choisissez un profil IsrBox ci-dessus pour protéger le serveur.',
        'Sin reglas activas — la política ACCEPT permite todo el tráfico. Elige un perfil IsrBox arriba para proteger el servidor.'
      )
    : fwTri(
        'No exception rules — default policy DROP blocks all traffic on this chain.',
        'Aucune règle d\'exception — la politique DROP bloque tout le trafic sur cette chaîne.',
        'Sin excepciones — la política DROP bloquea todo el tráfico.'
      );

  return `
  <!-- 1. Clear Live Firewall Status Banner -->
  <div class="sec-fw-banner ${fwProtected ? 'is-on' : 'is-off'}">
    <div class="sec-fw-left">
      <div class="sec-fw-icon">${fwProtected ? '🛡️' : '🔓'}</div>
      <div>
        <div class="sec-fw-title-row">
          <h3>🔥 ${escHtml(fwTri('Server Firewall Status', 'État du Pare-feu (Firewall)', 'Estado del Cortafuegos'))}</h3>
          <span class="sec-pill ${fwProtected ? 'ok' : 'err'}">
            ● ${escHtml(fwProtected ? fwTri('ACTIVE — PROTECTED', 'ACTIF — PROTÉGÉ', 'ACTIVO — PROTEGIDO') : fwTri('DISABLED — ALL OPEN', 'DÉSACTIVÉ — TOUT OUVERT', 'DESACTIVADO — ABIERTO'))}
          </span>
          <span class="sec-pill">${escHtml(profileLabels[activeProfile])}</span>
        </div>
        <div class="sec-fw-meta">
          <span>INPUT: <strong>${escHtml(inPol)}</strong> (${inCount} ${escHtml(fwTri('active rule(s)', 'règle(s) active(s)', 'regla(s) activa(s)'))})</span>
          <span>&bull;</span>
          <span class="tag" style="font-size:.7rem;padding:1px 6px">Web :${escHtml(String(det.web || 8088))}</span>
          <span class="tag" style="font-size:.7rem;padding:1px 6px">SSH :${escHtml(String(det.ssh || 22))}</span>
          <span class="tag" style="font-size:.7rem;padding:1px 6px">SMB :445/139</span>
          <span class="tag" style="font-size:.7rem;padding:1px 6px">VPN :${escHtml(String(det.wg || 51820))}</span>
        </div>
      </div>
    </div>
    <div class="sec-fw-actions">
      <button type="button" class="btn-win ${fwProtected ? 'danger' : ''}" onclick="secAdmToggleFirewall(${fwProtected ? 'true' : 'false'})">
        ${fwProtected
          ? '🔓 ' + escHtml(fwTri('Disable Firewall', 'Désactiver', 'Desactivar'))
          : '🛡️ ' + escHtml(fwTri('Enable Firewall', 'Activer (Strict)', 'Activar (Estricto)'))}
      </button>
    </div>
  </div>

  <!-- 2. Profile Cards (clearly highlights which mode is ACTIVE) -->
  <div class="fw-profile-grid">
    ${profCard(
      'strict',
      '🔒',
      fwTri('IsrBox Strict (Internet)', 'IsrBox Strict (Recommandé Internet)', 'IsrBox Estricto (Internet)'),
      fwTri(`Allows Web (:${det.web || 8088}), SSH (:${det.ssh || 22}), VPN (:${det.wg || 51820}). Samba SMB restricted to LAN & VPN only. Blocks everything else.`,
            `Autorise Web (:${det.web || 8088}), SSH (:${det.ssh || 22}), VPN (:${det.wg || 51820}). Samba SMB limité au LAN & VPN uniquement. Bloque tout le reste.`,
            `Permite Web, SSH y VPN. SMB solo en LAN y VPN. Bloquea todo lo demás.`),
      fwTri('Activate Strict', 'Activer Strict', 'Activar Estricto')
    )}
    ${profCard(
      'standard',
      '🛡️',
      fwTri('IsrBox Standard (LAN)', 'IsrBox Standard (Réseau local)', 'IsrBox Estándar (LAN)'),
      fwTri(`Allows Web (:${det.web || 8088}), SSH (:${det.ssh || 22}), SMB (:445/139) and VPN (:${det.wg || 51820}). Blocks all other ports.`,
            `Autorise Web (:${det.web || 8088}), SSH (:${det.ssh || 22}), SMB (:445/139) et VPN (:${det.wg || 51820}). Bloque tous les autres ports.`,
            `Permite Web, SSH, SMB y VPN. Bloquea el resto de puertos.`),
      fwTri('Activate Standard', 'Activer Standard', 'Activar Estándar')
    )}
    ${profCard(
      'open',
      '🔓',
      fwTri('Disabled (Open)', 'Désactivé (Tout autoriser)', 'Desactivado (Abierto)'),
      fwTri('Removes all inbound filtering rules and allows all incoming traffic (INPUT = ACCEPT).',
            'Supprime les règles entrantes et autorise tout le trafic entrant sans filtrage (INPUT = ACCEPT).',
            'Elimina las reglas entrantes y permite todo el tráfico (INPUT = ACCEPT).'),
      fwTri('Disable Firewall', 'Désactiver', 'Desactivar'),
      true
    )}
  </div>

  <!-- 3. Active Rules & Rule Builder -->
  <div class="sec-card" style="margin-bottom:14px">
    <div class="sec-card-head">
      <h3>📋 ${escHtml(fwTri('Active Rules', 'Règles actives', 'Reglas activas'))} — ${escHtml(activeChain)}</h3>
      <div class="act-row" style="gap:6px;flex-wrap:wrap;align-items:center">
        <span style="font-size:.76rem;color:var(--win-muted)">${escHtml(fwTri('Default policy:', 'Par défaut :', 'Por defecto:'))}</span>
        <button type="button" class="btn-win ${curPol === 'ACCEPT' ? '' : 'sec'}" style="padding:4px 9px;font-size:.74rem" onclick="fwChangePolicy('${activeChain}','ACCEPT')">✅ ACCEPT</button>
        <button type="button" class="btn-win ${curPol === 'DROP' ? 'danger' : 'sec'}" style="padding:4px 9px;font-size:.74rem" onclick="fwChangePolicy('${activeChain}','DROP')">🚫 DROP</button>
        <button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.74rem" onclick="fwZeroCounters(${escHtml(JSON.stringify(activeChain))})">📊 ${escHtml(fwTri('Zero', 'Zéro', 'Cero'))}</button>
        <button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.74rem" onclick="fwToggleRawDump()">📄 iptables-save</button>
      </div>
    </div>

    <pre id="fw-raw-dump-box" class="fw-raw-dump" style="margin-top:0">${escHtml(fw.iptables_save || '(empty)')}</pre>

    <div class="fw-chain-tabs" style="margin-bottom:4px">
      ${chBtn('INPUT', '📥', fwTri('Inbound (INPUT)', 'Entrant (INPUT)', 'Entrante (INPUT)'))}
      ${chBtn('OUTPUT', '📤', fwTri('Outbound (OUTPUT)', 'Sortant (OUTPUT)', 'Saliente (OUTPUT)'))}
      ${chBtn('FORWARD', '🔀', fwTri('Forward / VPN (FORWARD)', 'Routage / VPN (FORWARD)', 'Reenvío / VPN (FORWARD)'))}
    </div>

    <div class="fw-add-panel">
      <div class="fw-presets-bar" style="margin-bottom:0">
        <span style="font-size:.74rem;color:var(--win-muted);font-weight:700">⚡ ${escHtml(fwTri('Quick add:', 'Pré-remplir :', 'Rápido:'))}</span>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp','80','HTTP Web')">HTTP 80</button>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp','443','HTTPS Web')">HTTPS 443</button>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp','${escHtml(String(det.web || 8088))}','IsrBox Web')">IsrBox ${escHtml(String(det.web || 8088))}</button>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp','445','Samba SMB')">SMB 445</button>
        <button type="button" class="fw-chip" onclick="fwFillService('udp','${escHtml(String(det.wg || 51820))}','WireGuard VPN')">VPN ${escHtml(String(det.wg || 51820))}</button>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp+udp','53','DNS')">DNS 53</button>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp','993','IMAPS Mail')">IMAPS 993</button>
        <button type="button" class="fw-chip" onclick="fwFillService('tcp','587','SMTP Mail')">SMTP 587</button>
        <button type="button" class="fw-chip" onclick="fwFillService('icmp','','ICMP Ping')">Ping ICMP</button>
      </div>

      <form id="fw-add-form" onsubmit="handleAdminForm(event, this)" class="fw-add-grid">
        <input type="hidden" name="sub_action" value="fw_add">
        <input type="hidden" name="fw_chain" value="${escHtml(activeChain)}">
        <label class="sec-field">
          <span>Action</span>
          <select name="fw_action">
            <option value="ACCEPT">✅ ${escHtml(fwTri('ALLOW (ACCEPT)', 'AUTORISER', 'PERMITIR'))}</option>
            <option value="DROP">🚫 ${escHtml(fwTri('BLOCK (DROP)', 'BLOQUER', 'BLOQUEAR'))}</option>
            <option value="REJECT">⛔ ${escHtml(fwTri('REJECT', 'REJETER', 'RECHAZAR'))}</option>
          </select>
        </label>
        <label class="sec-field">
          <span>${escHtml(fwTri('Protocol', 'Protocole', 'Protocolo'))}</span>
          <select name="fw_proto" onchange="fwOnProtoChange(this)">
            <option value="tcp">TCP</option>
            <option value="udp">UDP</option>
            <option value="tcp+udp">TCP+UDP</option>
            <option value="icmp">ICMP</option>
            <option value="all">ALL</option>
          </select>
        </label>
        <label class="sec-field">
          <span>${escHtml(fwTri('Port / Range', 'Port / Plage', 'Puerto / Rango'))}</span>
          <input type="text" name="fw_port" placeholder="8080 / 8000:8080" required>
        </label>
        <label class="sec-field">
          <span>Interface</span>
          <select name="fw_iface">${ifaceOptions}</select>
        </label>
        <label class="sec-field">
          <span>${escHtml(fwTri('Source IP/CIDR', 'Source (IP/CIDR)', 'Origen (IP/CIDR)'))}</span>
          <input type="text" name="fw_source" placeholder="192.168.1.0/24">
        </label>
        <label class="sec-field">
          <span>${escHtml(fwTri('Destination', 'Destination', 'Destino'))}</span>
          <input type="text" name="fw_dest" placeholder="${escHtml(fwTri('Optional', 'Optionnel', 'Opcional'))}">
        </label>
        <label class="sec-field">
          <span>${escHtml(fwTri('Label / Comment', 'Nom / Commentaire', 'Comentario'))}</span>
          <input type="text" name="fw_comment" maxlength="64" placeholder="${escHtml(fwTri('e.g. Web server', 'ex: Serveur Web', 'ej: Servidor Web'))}">
        </label>
        <div class="sec-field">
          <span>&nbsp;</span>
          <button type="submit" class="btn-win" style="width:100%">➕ ${escHtml(fwTri('Add Rule', 'Ajouter la règle', 'Añadir regla'))}</button>
        </div>
      </form>
    </div>

    <table class="win-table">
      <colgroup>
        <col style="width:5%">
        <col style="width:11%">
        <col style="width:12%">
        <col style="width:45%">
        <col style="width:11%">
        <col style="width:16%">
      </colgroup>
      <thead>
        <tr>
          <th>#</th>
          <th>${escHtml(fwTri('Status', 'État', 'Estado'))}</th>
          <th>Action</th>
          <th>${escHtml(fwTri('Service & Technical Rule', 'Service & Détail de la règle', 'Servicio y Regla'))}</th>
          <th>${escHtml(fwTri('Traffic', 'Trafic', 'Tráfico'))}</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>${rows || `<tr><td colspan="6"><div class="fw-empty-banner">${escHtml(emptyMsg)}</div></td></tr>`}</tbody>
    </table>
  </div>

  <!-- 4. Server Network Cards (clean collapsible section) -->
  <details class="sec-details" open>
    <summary>
      <span>🌐 ${escHtml(fwTri('Server Network Cards', 'Cartes réseau du serveur', 'Tarjetas de red del servidor'))}</span>
      <span class="sec-pill">${cards.length} ${escHtml(fwTri('interface(s)', 'interface(s)', 'interfaz(ces)'))}</span>
    </summary>
    <div class="nic-grid" style="margin-top:10px">${nicCardsHtml}</div>
  </details>`;
}

function ffAdmFmtDur(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (s < 60) return s + 's';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}

function ffAdmToggleUser(username, allow) {
  fwSubmitQuick({ sub_action: 'firefox_toggle_user', user: username, allow: allow ? '1' : '0' });
}

function ffAdmKillUser(username) {
  fwSubmitQuick({ sub_action: 'firefox_kill', user: username });
}

function ffAdmKillAll() {
  if (!confirm(fwTri('Terminate all active Firefox sessions immediately?', 'Couper immédiatement toutes les sessions Firefox actives ?', '¿Cerrar todas las sesiones activas de Firefox ahora?'))) return;
  fwSubmitQuick({ sub_action: 'firefox_kill_all' });
}

function ffAdmResetUsage(username) {
  fwSubmitQuick({ sub_action: 'firefox_reset_usage', user: username });
}

function ffAdmOnFilterChange(sel) {
  const box = sel.closest('form');
  if (!box) return;
  const v = sel.value;
  const bWrap = box.querySelector('.ff-blk-wrap');
  const aWrap = box.querySelector('.ff-alw-wrap');
  if (bWrap) bWrap.style.display = v === 'blacklist' ? '' : 'none';
  if (aWrap) aWrap.style.display = v === 'whitelist' ? '' : 'none';
}

function renderFirefoxLiveKpiHtml(ff) {
  const lim = ff.limits || {};
  const activeCnt = Number(ff.active_count || 0);
  const maxConc = Number(lim.max_concurrent || 0);
  const totalRam = Number(ff.total_ram_mb || 0);
  const enabled = lim.enabled !== false;
  return `
    <div class="kpi">
      <span>🦊 ${escHtml(fwTri('Active Sessions', 'Sessions actives', 'Sesiones activas'))}</span>
      <strong>${activeCnt}${maxConc > 0 ? ' / ' + maxConc : ' / ∞'}</strong>
      <small style="color:${enabled ? 'var(--ok)' : 'var(--danger)'}">${enabled ? '● ' + escHtml(fwTri('Service Enabled', 'Service activé', 'Servicio activo')) : '● ' + escHtml(fwTri('Service Disabled', 'Service désactivé', 'Servicio desactivado'))}</small>
    </div>
    <div class="kpi">
      <span>🧠 ${escHtml(fwTri('Total Firefox RAM', 'RAM totale Firefox', 'RAM total Firefox'))}</span>
      <strong>${totalRam.toFixed(1)} MB</strong>
      <small style="color:var(--win-muted)">${lim.max_ram_mb > 0 ? escHtml(fwTri('Limit:', 'Plafond :', 'Límite:')) + ' ' + lim.max_ram_mb + ' MB / user' : escHtml(fwTri('No RAM cap', 'Sans plafond RAM', 'Sin límite RAM'))}</small>
    </div>
    <div class="kpi">
      <span>⚙️ ${escHtml(fwTri('Isolation (cgroups v2)', 'Isolation (cgroups v2)', 'Aislamiento (cgroups v2)'))}</span>
      <strong>${ff.cgroups_available ? '✅ Active' : '⚠️ Fallback'}</strong>
      <small style="color:var(--win-muted)">CPU: ${lim.max_cpu_pct > 0 ? lim.max_cpu_pct + '%' : '∞'} • Tasks: ${lim.max_tasks > 0 ? lim.max_tasks : '∞'}</small>
    </div>
    <div class="kpi">
      <span>🛡️ ${escHtml(fwTri('Mozilla Policies', 'Règles Mozilla', 'Políticas Mozilla'))}</span>
      <strong>${ff.policies_active ? '✅ policies.json' : '—'}</strong>
      <small style="color:var(--win-muted)">${escHtml(fwTri('Filter:', 'Filtre :', 'Filtro:'))} ${escHtml(lim.filter_mode || 'off')}</small>
    </div>`;
}

function renderFirefoxLiveSessionsRowsHtml(ff) {
  const lim = ff.limits || {};
  const maxRam = Number(lim.max_ram_mb || 0);
  const sessions = ff.active_sessions || [];
  if (!sessions.length) {
    return `<tr><td colspan="7" style="text-align:center;color:var(--win-muted)">${escHtml(fwTri('No active Firefox sessions right now (0 MB used).', 'Aucune session Firefox active pour le moment (0 Mo utilisé).', 'No hay sesiones activas de Firefox ahora (0 MB usados).'))}</td></tr>`;
  }
  return sessions.map(s => {
    const ramPct = maxRam > 0 ? Math.min(100, Math.round((s.ram_mb / maxRam) * 100)) : 0;
    const remTxt = s.remaining_sec === null || s.remaining_sec === undefined
      ? '∞'
      : ffAdmFmtDur(s.remaining_sec);
    const remColor = (s.remaining_sec !== null && s.remaining_sec !== undefined && s.remaining_sec < 300) ? 'var(--danger)' : 'var(--win-text)';
    return `<tr>
      <td><strong>👤 ${escHtml(s.username)}</strong><br><small style="color:var(--win-muted)">Display :${escHtml(String(s.display ?? '?'))}</small></td>
      <td>${escHtml(ffAdmFmtDur(s.elapsed_sec))}</td>
      <td>${escHtml(ffAdmFmtDur(s.idle_sec))}</td>
      <td>
        <strong>${Number(s.ram_mb || 0).toFixed(1)} MB</strong>${maxRam > 0 ? ` <small style="color:var(--win-muted)">/ ${maxRam} MB (${ramPct}%)</small>` : ''}
        ${maxRam > 0 ? `<div class="bar ${ramPct >= 90 ? 'crit' : (ramPct >= 75 ? 'warn' : '')}"><div style="width:${ramPct}%"></div></div>` : ''}
      </td>
      <td><span class="tag">${Number(s.procs || 0)}</span></td>
      <td style="color:${remColor};font-weight:700">${escHtml(remTxt)}</td>
      <td>
        <button type="button" class="btn-win danger" style="padding:4px 9px;font-size:.76rem" onclick="ffAdmKillUser(${escHtml(JSON.stringify(s.username))})">⏹️ ${escHtml(fwTri('Stop', 'Couper', 'Cortar'))}</button>
      </td>
    </tr>`;
  }).join('');
}

async function refreshAdminFirefoxLive(meta) {
  try {
    const r = await fetch('/api/admin.php?ajax_admin_firefox=1');
    const j = await r.json();
    if (j.ok && j.firefox) {
      if (!adminStatusData || typeof adminStatusData !== 'object') adminStatusData = {};
      adminStatusData.firefox = j.firefox;
      if (meta && meta.adminActiveTab === 'firefox' && meta.bodyEl) {
        const kpiEl = meta.bodyEl.querySelector('.ff-live-kpi');
        const tbodyEl = meta.bodyEl.querySelector('.ff-live-sessions-body');
        if (kpiEl) kpiEl.innerHTML = renderFirefoxLiveKpiHtml(j.firefox);
        if (tbodyEl) tbodyEl.innerHTML = renderFirefoxLiveSessionsRowsHtml(j.firefox);
      }
    }
  } catch (e) {}
}

function renderFirefoxAdminTab(d) {
  const ff = d.firefox || {};
  const lim = ff.limits || {
    enabled: true, max_concurrent: 5, max_ram_mb: 1536, max_cpu_pct: 100,
    max_tasks: 1024, max_content_procs: 4, idle_timeout_min: 20,
    max_session_min: 120, daily_quota_min: 0, filter_mode: 'off',
    blocked_domains: [], allowed_domains: [],
    disable_addons: false, disable_private: false, disable_downloads: false, disable_about_config: false,
  };
  const usersMeta = ff.users || (d.users || []).map(u => ({
    username: u.name, allowed: true, daily_used_sec: 0, custom_quota_min: null, effective_quota_min: lim.daily_quota_min || 0, running: false
  }));

  const userRows = usersMeta.map(u => {
    const usedMin = Math.floor((u.daily_used_sec || 0) / 60);
    const effQ = Number(u.effective_quota_min || 0);
    const qPct = effQ > 0 ? Math.min(100, Math.round(((u.daily_used_sec || 0) / (effQ * 60)) * 100)) : 0;
    return `<tr>
      <td>
        <strong>${escHtml(u.username)}</strong>
        ${u.running ? `<span class="tag" style="background:rgba(22,163,74,0.2);color:#16a34a;margin-left:6px">● ${escHtml(fwTri('Active', 'Actif', 'Activo'))}</span>` : ''}
      </td>
      <td>
        <button type="button" class="btn-win ${u.allowed ? '' : 'danger'}" style="padding:4px 10px;font-size:.76rem" onclick="ffAdmToggleUser(${escHtml(JSON.stringify(u.username))}, ${u.allowed ? 0 : 1})">
          ${u.allowed ? '✅ ' + escHtml(fwTri('Allowed', 'Autorisé', 'Permitido')) : '🚫 ' + escHtml(fwTri('Blocked', 'Bloqué', 'Bloqueado'))}
        </button>
      </td>
      <td>
        <small>${usedMin} min ${effQ > 0 ? `/ ${effQ} min (${qPct}%)` : '/ ∞'}</small>
        ${effQ > 0 ? `<div class="bar ${qPct >= 95 ? 'crit' : (qPct >= 80 ? 'warn' : '')}"><div style="width:${qPct}%"></div></div>` : ''}
      </td>
      <td>
        <form onsubmit="handleAdminForm(event, this)" class="act-row" style="gap:5px">
          <input type="hidden" name="sub_action" value="firefox_user_quota">
          <input type="hidden" name="user" value="${escHtml(u.username)}">
          <input type="number" name="quota_min" min="0" max="1440" value="${u.custom_quota_min !== null && u.custom_quota_min !== undefined ? u.custom_quota_min : ''}" placeholder="${escHtml(fwTri('Default', 'Défaut', 'Defecto'))}" style="width:92px">
          <button type="submit" class="btn-win sec" style="padding:4px 8px;font-size:.75rem">💾</button>
          <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.75rem" title="${escHtml(fwTri('Reset today\'s usage counter', 'Réinitialiser le compteur du jour', 'Reiniciar uso de hoy'))}" onclick="ffAdmResetUsage(${escHtml(JSON.stringify(u.username))})">🔄 0</button>
        </form>
      </td>
    </tr>`;
  }).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">—</td></tr>`;

  const fMode = lim.filter_mode || 'off';
  const blkText = (lim.blocked_domains || []).join('\n');
  const alwText = (lim.allowed_domains || []).join('\n');

  const ffNotInstalledBanner = (ff.installed === false) ? `
    <div class="sec-fw-banner is-off" style="margin-bottom:14px">
      <div class="sec-fw-left">
        <div class="sec-fw-icon">🦊</div>
        <div>
          <div class="sec-fw-title-row">
            <h3>${escHtml(fwTri('Firefox is not installed yet', 'Firefox n\'est pas encore installé', 'Firefox aún no está instalado'))}</h3>
            <span class="sec-pill warn">${escHtml(fwTri('Optional Module', 'Module optionnel', 'Módulo opcional'))}</span>
          </div>
          <div class="sec-fw-meta">
            <span>${escHtml(fwTri('Install native Firefox (.deb) + TigerVNC & noVNC in 1 click (~2–3 min).', 'Installe Firefox natif (.deb) + TigerVNC & noVNC en 1 clic (~2–3 min).', 'Instala Firefox nativo (.deb) + TigerVNC y noVNC en 1 clic (~2–3 min).'))}</span>
          </div>
        </div>
      </div>
      <div class="sec-fw-actions">
        <button type="button" class="btn-win" onclick="admInstallOptionalModule('firefox')">
          📥 ${escHtml(fwTri('Install Firefox Now', 'Installer Firefox maintenant', 'Instalar Firefox ahora'))}
        </button>
      </div>
    </div>` : '';

  return `
    ${ffNotInstalledBanner}
    <div class="kpi-grid ff-live-kpi">${renderFirefoxLiveKpiHtml(ff)}</div>

    <div class="card">
      <div class="card-header" style="flex-wrap:wrap;gap:8px">
        <h2>🟢 ${escHtml(fwTri('Live Firefox Sessions', 'Sessions Firefox en direct', 'Sesiones activas de Firefox'))}</h2>
        <div class="act-row" style="gap:6px">
          <button type="button" class="btn-win danger" style="padding:5px 10px;font-size:.78rem" onclick="ffAdmKillAll()">⏹️ ${escHtml(fwTri('Stop All Sessions', 'Tout couper', 'Cerrar todas'))}</button>
        </div>
      </div>
      <table class="win-table">
        <thead>
          <tr>
            <th>${escHtml(fwTri('User', 'Utilisateur', 'Usuario'))}</th>
            <th>${escHtml(fwTri('Session Time', 'Durée', 'Duración'))}</th>
            <th>${escHtml(fwTri('Idle', 'Inactivité', 'Inactividad'))}</th>
            <th>RAM (Live)</th>
            <th>Procs</th>
            <th>${escHtml(fwTri('Remaining', 'Temps restant', 'Restante'))}</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody class="ff-live-sessions-body">${renderFirefoxLiveSessionsRowsHtml(ff)}</tbody>
      </table>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>⚙️ ${escHtml(fwTri('Resource Limits, Quotas & Mozilla Policies', 'Limites serveur, Quotas & Règles Mozilla', 'Límites, Cuotas y Políticas Mozilla'))}</h2>
      </div>
      <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:12px">
        <input type="hidden" name="sub_action" value="firefox_set_limits">

        <label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer">
          <input type="checkbox" name="ff_enabled" value="1" ${lim.enabled !== false ? 'checked' : ''}>
          🦊 ${escHtml(fwTri('Enable Firefox on this server (global switch)', 'Activer Firefox sur ce serveur (interrupteur global)', 'Activar Firefox en este servidor (global)'))}
        </label>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px">
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Max Concurrent Sessions (0 = ∞)', 'Sessions simultanées max (0 = ∞)', 'Sesiones simultáneas máx (0 = ∞)'))}
            <input type="number" name="ff_max_concurrent" min="0" max="50" value="${Number(lim.max_concurrent ?? 5)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Max RAM / user (MB, 0 = ∞)', 'RAM max / utilisateur (Mo, 0 = ∞)', 'RAM máx / usuario (MB, 0 = ∞)'))}
            <input type="number" name="ff_max_ram_mb" min="0" max="32768" step="128" value="${Number(lim.max_ram_mb ?? 1536)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Max CPU / user (%, 100 = 1 core)', 'CPU max / utilisateur (%, 100 = 1 cœur)', 'CPU máx / usuario (%, 100 = 1 núcleo)'))}
            <input type="number" name="ff_max_cpu_pct" min="0" max="1600" step="25" value="${Number(lim.max_cpu_pct ?? 100)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Max OS Processes (TasksMax)', 'Processus max (TasksMax)', 'Procesos máx (TasksMax)'))}
            <input type="number" name="ff_max_tasks" min="0" max="8192" value="${Number(lim.max_tasks ?? 1024)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Firefox Content Procs (1–8)', 'Processus contenu Firefox (1–8)', 'Procesos contenido Firefox (1–8)'))}
            <input type="number" name="ff_max_content_procs" min="1" max="8" value="${Number(lim.max_content_procs ?? 4)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Idle Auto-Stop (min, 0 = off)', 'Arrêt auto inactivité (min, 0 = off)', 'Cierre por inactividad (min, 0 = off)'))}
            <input type="number" name="ff_idle_timeout_min" min="0" max="1440" value="${Number(lim.idle_timeout_min ?? 20)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Max Session Duration (min, 0 = ∞)', 'Durée max par session (min, 0 = ∞)', 'Duración máx sesión (min, 0 = ∞)'))}
            <input type="number" name="ff_max_session_min" min="0" max="1440" value="${Number(lim.max_session_min ?? 120)}">
          </label>
          <label class="act-stack" style="gap:3px;font-size:.78rem;color:var(--win-muted)">
            ${escHtml(fwTri('Default Daily Quota (min, 0 = ∞)', 'Quota journalier / défaut (min, 0 = ∞)', 'Cuota diaria defecto (min, 0 = ∞)'))}
            <input type="number" name="ff_daily_quota_min" min="0" max="1440" value="${Number(lim.daily_quota_min ?? 0)}">
          </label>
        </div>

        <div style="border-top:1px solid var(--win-border);padding-top:10px;display:flex;flex-direction:column;gap:10px">
          <strong style="font-size:.84rem">🛡️ ${escHtml(fwTri('Browser Restrictions (Mozilla Enterprise policies.json)', 'Restrictions de navigation (Mozilla Enterprise policies.json)', 'Restricciones de navegación (policies.json)'))}</strong>
          <div style="display:flex;flex-wrap:wrap;gap:14px;font-size:.82rem">
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
              <input type="checkbox" name="ff_disable_addons" value="1" ${lim.disable_addons ? 'checked' : ''}>
              🧩 ${escHtml(fwTri('Block extensions/add-ons', 'Bloquer les extensions', 'Bloquear extensiones'))}
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
              <input type="checkbox" name="ff_disable_private" value="1" ${lim.disable_private ? 'checked' : ''}>
              🕶️ ${escHtml(fwTri('Disable Private Browsing', 'Bloquer la navigation privée', 'Bloquear navegación privada'))}
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
              <input type="checkbox" name="ff_disable_downloads" value="1" ${lim.disable_downloads ? 'checked' : ''}>
              📥 ${escHtml(fwTri('Disable file downloads', 'Bloquer les téléchargements', 'Bloquear descargas'))}
            </label>
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
              <input type="checkbox" name="ff_disable_about_config" value="1" ${lim.disable_about_config ? 'checked' : ''}>
              🔧 ${escHtml(fwTri('Block about:config & DevTools', 'Bloquer about:config & DevTools', 'Bloquear about:config y DevTools'))}
            </label>
          </div>

          <label class="act-stack" style="gap:4px;font-size:.8rem;color:var(--win-muted);max-width:340px">
            ${escHtml(fwTri('Website Filter Mode', 'Filtrage des sites Web', 'Filtro de sitios Web'))}
            <select name="ff_filter_mode" onchange="ffAdmOnFilterChange(this)">
              <option value="off" ${fMode === 'off' ? 'selected' : ''}>${escHtml(fwTri('Off (Allow all websites)', 'Désactivé (Tous les sites autorisés)', 'Desactivado (Todos permitidos)'))}</option>
              <option value="blacklist" ${fMode === 'blacklist' ? 'selected' : ''}>${escHtml(fwTri('Blacklist (Block listed domains)', 'Liste noire (Bloquer ces domaines)', 'Lista negra (Bloquear dominios)'))}</option>
              <option value="whitelist" ${fMode === 'whitelist' ? 'selected' : ''}>${escHtml(fwTri('Whitelist (Allow ONLY listed domains)', 'Liste blanche (Autoriser UNIQUEMENT ces domaines)', 'Lista blanca (Permitir SOLO estos dominios)'))}</option>
            </select>
          </label>

          <label class="act-stack ff-blk-wrap" style="gap:4px;font-size:.78rem;color:var(--win-muted);display:${fMode === 'blacklist' ? '' : 'none'}">
            ${escHtml(fwTri('Blocked domains (one per line, e.g. youtube.com)', 'Domaines bloqués (un par ligne, ex: youtube.com)', 'Dominios bloqueados (uno por línea, ej: youtube.com)'))}
            <textarea name="ff_blocked_domains" rows="3" placeholder="youtube.com&#10;tiktok.com&#10;netflix.com">${escHtml(blkText)}</textarea>
          </label>

          <label class="act-stack ff-alw-wrap" style="gap:4px;font-size:.78rem;color:var(--win-muted);display:${fMode === 'whitelist' ? '' : 'none'}">
            ${escHtml(fwTri('Allowed domains ONLY (one per line, e.g. wikipedia.org)', 'Domaines autorisés UNIQUEMENT (un par ligne, ex: wikipedia.org)', 'Dominios permitidos SOLAMENTE (uno por línea)'))}
            <textarea name="ff_allowed_domains" rows="3" placeholder="wikipedia.org&#10;google.com">${escHtml(alwText)}</textarea>
          </label>
        </div>

        <div class="act-row" style="justify-content:flex-end">
          <button type="submit" class="btn-win">💾 ${escHtml(fwTri('Save Limits & Apply Policies', 'Enregistrer les limites & règles', 'Guardar límites y políticas'))}</button>
        </div>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>👥 ${escHtml(fwTri('Per-User Firefox Access & Daily Quotas', 'Accès Firefox & Quotas journaliers par utilisateur', 'Acceso Firefox y Cuotas diarias por usuario'))}</h2>
      </div>
      <table class="win-table">
        <thead>
          <tr>
            <th>${escHtml(fwTri('User', 'Utilisateur', 'Usuario'))}</th>
            <th>${escHtml(fwTri('Access', 'Accès', 'Acceso'))}</th>
            <th>${escHtml(fwTri('Used Today', 'Utilisé aujourd\'hui', 'Usado hoy'))}</th>
            <th>${escHtml(fwTri('Custom Daily Quota (min)', 'Quota perso / jour (min)', 'Cuota diaria pers. (min)'))}</th>
          </tr>
        </thead>
        <tbody>${userRows}</tbody>
      </table>
    </div>`;
}

function secAdmUnban(jail, ip) {
  fwSubmitQuick({ sub_action: 'sec_f2b_unban', jail, ip });
}

function secAdmReset2fa(username) {
  if (!confirm(fwTri(`Reset/disable 2FA for ${username}?`, `Réinitialiser et désactiver la 2FA pour ${username} ?`, `¿Restablecer 2FA para ${username}?`))) return;
  fwSubmitQuick({ sub_action: 'sec_2fa_reset_user', user: username });
}

function secAdmHardenNow(hsts) {
  fwSubmitQuick({ sub_action: 'sec_apply_hardening', sec_hsts: hsts ? '1' : '0' });
}

function secAdmOpenFirewallTab() {
  admNavTo('security', 'firewall');
}

function admSwitchSecSubTab(subTab) {
  const meta = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  if (!meta) return;
  meta.adminActiveTab = 'security';
  meta.secSubTab = ['network', 'policy', 'ssl', 'firewall'].includes(subTab) ? subTab : 'network';
  if (meta._openTrees) meta._openTrees.add('security');
  renderAdminHub(meta);
}
window.admSwitchSecSubTab = admSwitchSecSubTab;

function admSwitchMonSubTab(subTab) {
  const meta = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  if (!meta) return;
  const norm = (subTab === 'all') ? 'dashboard' : subTab;
  meta.adminActiveTab = 'monitoring';
  meta.monSubTab = ['dashboard', 'services', 'network', 'fail2ban', 'audit'].includes(norm) ? norm : 'dashboard';
  if (meta._openTrees) meta._openTrees.add('monitoring');
  renderAdminHub(meta);
}
window.admSwitchMonSubTab = admSwitchMonSubTab;

function secAdmToggleFirewall(currentlyActive) {
  if (currentlyActive) {
    if (!confirm(fwTri(
      'Disable Firewall? All inbound connections will be accepted (INPUT policy = ACCEPT).',
      'Désactiver le Firewall ? Toutes les connexions entrantes seront autorisées (politique INPUT = ACCEPT).',
      '¿Desactivar el Firewall? Se aceptarán todas las conexiones entrantes (INPUT = ACCEPT).'
    ))) return;
    fwSubmitQuick({ sub_action: 'fw_defaults', fw_profile: 'open' });
  } else {
    fwSubmitQuick({ sub_action: 'fw_defaults', fw_profile: 'strict' });
  }
}

function admInstallOptionalModule(modKey) {
  const names = {
    firefox: 'Firefox + TigerVNC/noVNC',
    calibre: 'Calibre (EPUB ↔ DOCX/MOBI)',
    office: 'IsrBox Office / Collabora Online (~450 MB)',
  };
  const label = names[modKey] || modKey;
  const q = fwTri(
    `Install "${label}" now? This may take 1 to 5 minutes in the background.`,
    `Installer « ${label} » maintenant ? Cela peut prendre 1 à 5 minutes.`,
    `¿Instalar "${label}" ahora? Puede tardar de 1 a 5 minutos.`
  );
  if (!confirm(q)) return;
  showToast(fwTri(`Installing ${label}...`, `Installation de ${label} en cours...`, `Instalando ${label}...`), 'ok');
  fwSubmitQuick({ sub_action: 'install_module', module: modKey });
}

function secAdmSelectNetMode(btnEl, mode) {
  const form = btnEl && btnEl.closest('form');
  if (!form) return;
  const hidden = form.querySelector('input[name="net_mode"]');
  if (hidden) hidden.value = mode;
  form.querySelectorAll('.net-mode-card').forEach(c => {
    c.classList.toggle('active', c.dataset.mode === mode);
  });
  secAdmOnNetModeChange(hidden || { value: mode, closest: () => form });
}
window.secAdmSelectNetMode = secAdmSelectNetMode;

function secAdmOnNetModeChange(el) {
  const form = el && typeof el.closest === 'function' ? el.closest('form') : null;
  if (!form) return;
  const mode = el.value || 'lan';
  const portInp = form.querySelector('input[name="net_port"]');
  const wanOpts = form.querySelector('.sec-net-wan-opts');
  const gwOpts = form.querySelector('.sec-net-gw-opts');
  const domTypeSel = form.querySelector('select[name="net_domain_type"]');
  if (portInp) {
    if ((mode === 'internet' || mode === 'gateway') && (portInp.value === '' || portInp.value === '8088')) portInp.value = '443';
    if (mode === 'lan' && (portInp.value === '' || portInp.value === '443')) portInp.value = '8088';
  }
  if (wanOpts) wanOpts.style.display = (mode === 'internet' || mode === 'gateway') ? '' : 'none';
  if (gwOpts) gwOpts.style.display = (mode === 'gateway') ? '' : 'none';
  if (domTypeSel && !form.dataset.domTypeTouched) {
    domTypeSel.value = (mode === 'lan') ? 'local' : 'internet';
    secAdmOnDomainTypeChange(domTypeSel);
  }
}
window.secAdmOnNetModeChange = secAdmOnNetModeChange;

function secAdmOnDomainTypeChange(sel) {
  const form = sel && sel.closest('form');
  if (!form) return;
  form.dataset.domTypeTouched = '1';
  const isLocal = sel.value === 'local';
  const domInp = form.querySelector('input[name="net_domain"]');
  const caRow = form.querySelector('.sec-net-local-ca-row');
  if (domInp) {
    domInp.placeholder = isLocal ? 'isrbox.local / box.maison.lan' : 'box.mondomaine.com';
  }
  if (caRow) caRow.style.display = isLocal ? '' : 'none';
}
window.secAdmOnDomainTypeChange = secAdmOnDomainTypeChange;

function secAdmToggleDhcpPanel(cb) {
  const form = cb && cb.closest('form');
  if (!form) return;
  const box = form.querySelector('.sec-net-dhcp-fields');
  if (box) box.style.display = cb.checked ? 'flex' : 'none';
}
window.secAdmToggleDhcpPanel = secAdmToggleDhcpPanel;

async function secAdmCheckDomainDns(btn) {
  const form = btn && btn.closest('form');
  const dom = (form?.querySelector('input[name="net_domain"]')?.value || '').trim();
  const out = form?.querySelector('.net-dns-result');
  if (!dom) {
    showToast(fwTri('Enter a domain name first.', 'Saisissez d\'abord un nom de domaine.', 'Introduce primero un dominio.'), 'err');
    return;
  }
  if (out) {
    out.style.display = '';
    out.textContent = fwTri('Checking DNS...', 'Vérification DNS en cours...', 'Comprobando DNS...');
  }
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('sub_action', 'sec_dns_check');
    fd.append('domain', dom);
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j.ok || !j.dns) {
      if (out) out.innerHTML = `<span style="color:var(--danger)">❌ ${escHtml(j.error || 'DNS error')}</span>`;
      return;
    }
    const d = j.dns;
    if (d.ok) {
      const matchPub = d.matches_public ? ' · ✅ ' + fwTri('Matches server public IP', 'Correspond à l\'IP publique du serveur', 'Coincide con la IP pública') : '';
      const matchLan = d.matches_lan ? ' · ✅ ' + fwTri('Matches server LAN IP', 'Correspond à l\'IP LAN du serveur', 'Coincide con la IP LAN') : '';
      const warnDiff = (!d.matches_public && !d.matches_lan)
        ? ` · ⚠️ ${fwTri('Server IP:', 'IP serveur :', 'IP servidor:')} ${d.public_ip || d.lan_ip || '?'}`
        : '';
      if (out) out.innerHTML = `✅ <strong>${escHtml(d.domain)}</strong> → <code>${escHtml((d.ips || []).join(', '))}</code>${escHtml(matchPub + matchLan + warnDiff)}`;
    } else {
      if (out) out.innerHTML = `⚠️ <strong>${escHtml(d.domain)}</strong> : ${escHtml(fwTri('Not resolved yet', 'Non résolu pour l\'instant', 'Aún no resuelve'))} (${escHtml(d.error || 'NXDOMAIN')})`;
    }
  } catch (e) {
    if (out) out.innerHTML = `<span style="color:var(--danger)">❌ ${escHtml(String(e))}</span>`;
  }
}
window.secAdmCheckDomainDns = secAdmCheckDomainDns;

async function secAdmIssueLocalCa(btn, domInputSelector = '') {
  let dom = '';
  if (domInputSelector) {
    const el = document.querySelector(domInputSelector);
    if (el) dom = (el.value || '').trim();
  }
  const origTxt = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ ' + fwTri('Signing...', 'Signature...', 'Firmando...');
  }
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('sub_action', 'sec_local_ca_issue');
    fd.append('domain', dom);
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j.ok) {
      showToast(j.error || 'Error', 'err');
      return;
    }
    showToast(j.message || fwTri('Local CA certificate signed!', 'Certificat signé par la CA Locale !', '¡Certificado firmado por la CA Local!'), 'ok');
    const meta = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
    setTimeout(() => { if (meta) refreshAdminStatus(meta); }, 1800);
  } catch (e) {
    showToast(String(e), 'err');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origTxt;
    }
  }
}
window.secAdmIssueLocalCa = secAdmIssueLocalCa;

function secAdmSwitchNetworkMode(e, formEl) {
  e.preventDefault();
  const mode = (formEl.querySelector('input[name="net_mode"]')?.value || formEl.querySelector('select[name="net_mode"]')?.value || 'lan');
  const port = (formEl.querySelector('input[name="net_port"]')?.value || '').trim();
  const curPort = String(formEl.dataset.curPort || '8088');
  const portChanged = (port && port !== curPort);
  const redirNote = portChanged
    ? fwTri('\n\nYour browser will automatically redirect to the new port.', '\n\nVotre navigateur sera automatiquement redirigé vers le nouveau port.', '\n\nTu navegador se redirigirá automáticamente al nuevo puerto.')
    : '';
  let msg = '';
  if (mode === 'gateway') {
    const wan = formEl.querySelector('select[name="net_wan_iface"]')?.value || '';
    const lan = formEl.querySelector('select[name="net_lan_iface"]')?.value || '';
    if (wan && lan && wan === lan) {
      showToast(fwTri('WAN and LAN interfaces must be different.', 'Les interfaces WAN et LAN doivent être différentes.', 'Las interfaces WAN y LAN deben ser distintas.'), 'err');
      return;
    }
    msg = fwTri(
      `Switch server to GATEWAY mode (HTTPS :${port || '443'}, strict WAN firewall on ${wan || 'WAN'}, trusted LAN on ${lan || 'LAN'}, NAT routing + optional DHCP/DNS)?${redirNote}`,
      `Passer le serveur en mode GATEWAY (HTTPS :${port || '443'}, pare-feu strict sur ${wan || 'WAN'}, LAN autorisé sur ${lan || 'LAN'}, routage NAT + DHCP/DNS) ?${redirNote}`,
      `¿Cambiar a modo GATEWAY (HTTPS :${port || '443'}, cortafuegos en ${wan || 'WAN'}, LAN en ${lan || 'LAN'}, NAT + DHCP/DNS)?${redirNote}`
    );
  } else if (mode === 'internet') {
    msg = fwTri(
      `Switch server to INTERNET mode (HTTPS :${port || '443'}, strict firewall blocking WAN SMB 445, WebDAV HTTPS ON)?${redirNote}`,
      `Passer le serveur en mode INTERNET (HTTPS :${port || '443'}, pare-feu strict bloquant SMB 445 sur WAN, WebDAV HTTPS activé) ?${redirNote}`,
      `¿Cambiar a modo INTERNET (HTTPS :${port || '443'}, cortafuegos estricto, WebDAV HTTPS activado)?${redirNote}`
    );
  } else {
    msg = fwTri(
      `Switch server to LAN ONLY mode (HTTPS :${port || '8088'}, firewall disabled / ACCEPT all, SMB open on LAN)?${redirNote}`,
      `Passer le serveur en mode LAN UNIQUEMENT (HTTPS :${port || '8088'}, sans pare-feu / ACCEPT, SMB ouvert sur le LAN) ?${redirNote}`,
      `¿Cambiar a modo SOLO LAN (HTTPS :${port || '8088'}, sin cortafuegos / ACCEPT, SMB abierto en LAN)?${redirNote}`
    );
  }
  if (!confirm(msg)) return;
  handleAdminForm(e, formEl);
}
window.secAdmSwitchNetworkMode = secAdmSwitchNetworkMode;

function secBuildToggleRow(name, checked, title, sub = '') {
  return `
    <label class="sec-toggle-row">
      <div class="sec-toggle-info">
        <span class="sec-toggle-title">${escHtml(title)}</span>
        ${sub ? `<span class="sec-toggle-sub">${escHtml(sub)}</span>` : ''}
      </div>
      <span class="sec-switch">
        <input type="checkbox" name="${escHtml(name)}" value="1" ${checked ? 'checked' : ''}>
        <span class="sec-switch-slider"></span>
      </span>
    </label>`;
}

function renderWebdavSubTab(d) {
  const wd = (d && d.webdav) || {};
  const wdUrl = `${window.location.origin}${wd.url_path || '/webdav/'}`;
  const wdRunning = !!(wd.enabled && wd.active);
  return `
    <div class="sec-fw-banner ${wdRunning ? 'is-on' : 'is-off'}">
      <div class="sec-fw-left">
        <div class="sec-fw-icon">🌐</div>
        <div>
          <div class="sec-fw-title-row">
            <h3>${escHtml(fwTri('WebDAV Server (HTTPS Network Drive)', 'Serveur WebDAV (Lecteur réseau HTTPS)', 'Servidor WebDAV (Unidad de red HTTPS)'))}</h3>
            <span class="sec-pill ${wdRunning ? 'ok' : (wd.enabled ? 'warn' : 'err')}">
              ${wdRunning
                ? '● ' + escHtml(fwTri('Running', 'Actif', 'Activo'))
                : (wd.enabled ? '⏳ ' + escHtml(fwTri('Enabled (Stopped)', 'Activé (Arrêté)', 'Activado (Detenido)')) : '● ' + escHtml(fwTri('Disabled', 'Désactivé', 'Desactivado')))}
            </span>
            ${wd.read_only ? `<span class="sec-pill warn">👁️ ${escHtml(fwTri('Read-Only', 'Lecture seule', 'Solo lectura'))}</span>` : ''}
            <span class="sec-pill ${wd.proxy_configured ? 'ok' : ''}">Apache ${wd.proxy_configured ? '✓' : '—'}</span>
            <span class="sec-pill">🔑 ${Number(wd.app_passwords_total || 0)} ${escHtml(fwTri('app pass', 'mdp app', 'claves app'))}</span>
          </div>
          <div class="sec-fw-meta">
            <span>${escHtml(fwTri('Endpoint URL:', 'URL WebDAV :', 'URL WebDAV:'))} <code>${escHtml(wdUrl)}</code></span>
          </div>
        </div>
      </div>
      <div class="sec-fw-actions">
        <button type="button" class="btn-win sec" onclick="secAdmCopyWebdavUrl(${escHtml(JSON.stringify(wdUrl))})">📋 ${escHtml(fwTri('Copy URL', 'Copier URL', 'Copiar URL'))}</button>
        <a href="/api/security.php?download_win_drive=1&amp;lang=${encodeURIComponent(typeof currentLang !== 'undefined' ? currentLang : 'fr')}" class="btn-win sec" style="text-decoration:none">🪟 IsrBox Drive (Windows)</a>
      </div>
    </div>

    <div class="sec-card">
      <div class="sec-card-head">
        <h3>⚙️ ${escHtml(fwTri('WebDAV Configuration & Diagnostics', 'Configuration & Diagnostic WebDAV', 'Configuración y Diagnóstico WebDAV'))}</h3>
      </div>
      <p style="margin:0;font-size:.82rem;color:var(--win-muted)">
        ${escHtml(fwTri(
          'Uses the exact same Samba users, Linux UID/GID permissions, group shares, quotas & Fail2ban protection. 2FA users authenticate via revocable App Passwords.',
          'Utilise exactement les mêmes utilisateurs Samba, permissions Linux UID/GID, partages de groupes, quotas et protection Fail2ban. Les comptes 2FA utilisent des mots de passe d\'application révocables.',
          'Usa los mismos usuarios Samba, permisos Linux UID/GID, carpetas de grupo, cuotas y Fail2ban. Usuarios con 2FA usan contraseñas de aplicación revocables.'
        ))}
      </p>
      <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:10px">
        <input type="hidden" name="sub_action" value="webdav_set">
        <div class="sec-toggle-list">
          ${secBuildToggleRow('webdav_enabled', !!wd.enabled,
            fwTri('Enable WebDAV over HTTPS (/webdav/)', 'Activer WebDAV via HTTPS (/webdav/)', 'Activar WebDAV por HTTPS (/webdav/)'),
            fwTri('Mounts /Home, /Public and /Groups on Windows, macOS, Linux & Mobile without extra firewall ports', 'Monte /Home, /Public et /Groups sur Windows, macOS, Linux et Mobile sans port supplémentaire', 'Monta /Home, /Public y /Groups en Windows, macOS, Linux y móvil sin puertos adicionales'))}
          ${secBuildToggleRow('webdav_read_only', !!wd.read_only,
            fwTri('Global Read-Only Mode', 'Mode lecture seule global', 'Modo solo lectura global'),
            fwTri('Blocks uploads, edits, moves and deletions over WebDAV for all users', 'Bloque les ajouts, modifications, déplacements et suppressions via WebDAV', 'Bloquea subidas, ediciones, movimientos y borrados por WebDAV'))}
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-win sec" onclick="secAdmDiagnoseWebdav(this)">🔍 ${escHtml(fwTri('Diagnose WebDAV', 'Diagnostiquer WebDAV', 'Diagnosticar WebDAV'))}</button>
          <button type="submit" class="btn-win">💾 ${escHtml(fwTri('Apply WebDAV Settings', 'Appliquer WebDAV', 'Aplicar WebDAV'))}</button>
        </div>
      </form>
      <div class="sec-webdav-diag-out" style="display:none;margin-top:8px"></div>
    </div>`;
}

function renderFail2banMonitorCard(d, forceFailsOpen = null) {
  const sec = (d && d.security) || {};
  const f2b = sec.fail2ban || {};
  const fails = sec.recent_failures || [];
  const totalBanned = (f2b.jails || []).reduce((acc, j) => acc + Number(j.currently_banned || 0), 0);

  const jailRows = (f2b.jails || []).map(j => {
    const ipBadges = (j.banned_ips || []).length
      ? j.banned_ips.map(ip => `<span class="tag" style="background:rgba(220,38,38,0.18);color:#ef4444;display:inline-flex;align-items:center;gap:4px;margin:2px">${escHtml(ip)} <button type="button" style="border:none;background:transparent;color:inherit;cursor:pointer;font-weight:800;padding:0 2px" title="${escHtml(fwTri('Unban IP', 'Débannir IP', 'Desbanear IP'))}" onclick="secAdmUnban(${escHtml(JSON.stringify(j.name))}, ${escHtml(JSON.stringify(ip))})">✕</button></span>`).join('')
      : `<small style="color:var(--win-muted)">${escHtml(fwTri('None', 'Aucune', 'Ninguna'))}</small>`;
    return `<tr>
      <td><strong>${escHtml(j.name)}</strong></td>
      <td>${Number(j.currently_failed || 0)} <small style="color:var(--win-muted)">(total ${Number(j.total_failed || 0)})</small></td>
      <td><strong>${Number(j.currently_banned || 0)}</strong> <small style="color:var(--win-muted)">(total ${Number(j.total_banned || 0)})</small></td>
      <td>${ipBadges}</td>
    </tr>`;
  }).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(f2b.installed ? fwTri('No active Fail2ban jails yet. Configure Fail2ban in Security & Firewall.', 'Aucune jail Fail2ban active. Activez Fail2ban dans Sécurité & Firewall.', 'Sin jails activas. Activa Fail2ban en Seguridad y Firewall.') : fwTri('Fail2ban is not installed yet (auto-installed when enabled in Security & Firewall).', 'Fail2ban n\'est pas encore installé (installation auto depuis Sécurité & Firewall).', 'Fail2ban aún no está instalado.'))}</td></tr>`;

  const failRows = fails.map(f => `<tr>
    <td><small style="color:var(--win-muted)">${escHtml(f.dt)}</small></td>
    <td><code>${escHtml(f.ip)}</code></td>
    <td><strong>${escHtml(f.user)}</strong></td>
    <td><span class="tag">${escHtml(f.reason)}</span></td>
  </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(fwTri('No recent authentication failures.', 'Aucun échec de connexion récent.', 'Sin fallos de acceso recientes.'))}</td></tr>`;

  const detOpen = (forceFailsOpen !== null) ? forceFailsOpen : (fails.length > 0);
  return `
    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>🛡️ ${escHtml(fwTri('Fail2ban — Active Jails & Banned IPs', 'Fail2ban — Jails actives & IP bannies', 'Fail2ban — Jails activas e IPs baneadas'))}</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <span class="sec-pill ${f2b.active ? 'ok' : ''}">${f2b.active ? '● ' + escHtml(fwTri('Running', 'Actif', 'Activo')) : escHtml(fwTri('Inactive', 'Inactif', 'Inactivo'))}</span>
          <span class="sec-pill ${totalBanned > 0 ? 'err' : 'ok'}">${totalBanned} ${escHtml(fwTri('banned IP(s)', 'IP bannie(s)', 'IP(s) baneada(s)'))}</span>
          <button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.74rem" onclick="admNavTo('security','policy')">⚙️ ${escHtml(fwTri('Configure', 'Régler', 'Configurar'))}</button>
        </div>
      </div>
      <table class="win-table">
        <thead>
          <tr>
            <th>Jail</th>
            <th>${escHtml(fwTri('Failures', 'Échecs', 'Fallos'))}</th>
            <th>${escHtml(fwTri('Banned', 'Bannies', 'Baneadas'))}</th>
            <th>${escHtml(fwTri('Banned IP list (click ✕ to unban)', 'IP bannies (cliquer ✕ pour débannir)', 'IPs baneadas (clic ✕ para desbanear)'))}</th>
          </tr>
        </thead>
        <tbody>${jailRows}</tbody>
      </table>
      <details id="mon-f2b-fails-det" class="sec-details" ${detOpen ? 'open' : ''}>
        <summary>
          <span>📋 ${escHtml(fwTri('Recent Auth Failures', 'Derniers échecs de connexion', 'Últimos fallos de acceso'))} <small style="color:var(--win-muted);font-weight:400">(${escHtml(f2b.log_file || '/var/log/isrbox-auth.log')})</small></span>
          <span class="sec-pill">${fails.length}</span>
        </summary>
        <div style="margin-top:8px">
          <table class="win-table">
            <thead>
              <tr><th>Date</th><th>IP</th><th>${escHtml(fwTri('User', 'Utilisateur', 'Usuario'))}</th><th>${escHtml(fwTri('Reason', 'Raison', 'Motivo'))}</th></tr>
            </thead>
            <tbody>${failRows}</tbody>
          </table>
        </div>
      </details>
    </div>`;
}

function renderSecurityAdminTab(d, meta = null) {
  const sec = d.security || {};
  const cfg = sec.settings || {
    require_2fa_admins: false, require_2fa_all: false,
    session_idle_timeout_min: 60, hsts_enabled: false,
    fail2ban_enabled: false, fail2ban_maxretry: 5,
    fail2ban_findtime_min: 15, fail2ban_bantime_min: 60,
    fail2ban_protect_ssh: true, trust_proxy_headers: false,
    le_domain: '', le_email: '',
  };
  const tls = sec.tls || {};
  const f2b = sec.fail2ban || {};
  const u2fa = sec.users_2fa || [];
  const tfaCount = u2fa.filter(u => u.enabled).length;
  const totalBanned = (f2b.jails || []).reduce((acc, j) => acc + Number(j.currently_banned || 0), 0);

  // Live Firewall status from adminStatusData.firewall
  const fw = d.firewall || {};
  const fwIn = (fw.chains && fw.chains.INPUT) ? fw.chains.INPUT : { policy: fw.policy || 'ACCEPT', rules: fw.rules || [] };
  const fwPolicy = String(fwIn.policy || 'ACCEPT').toUpperCase();
  const fwRuleCount = Array.isArray(fwIn.rules) ? fwIn.rules.length : 0;
  const fwActive = (fwPolicy === 'DROP');
  const det = fw.detected_ports || { web: 8088, ssh: 22, wg: 51820 };
  const net = d.network || { mode: (Number(det.web) === 443 ? 'internet' : 'lan'), web_port: det.web || 8088, lan_ip: '', public_domain: cfg.le_domain || '' };
  const netMode = ['lan', 'internet', 'gateway'].includes(String(net.mode || '').toLowerCase()) ? String(net.mode).toLowerCase() : 'lan';
  const isWanMode = (netMode === 'internet' || netMode === 'gateway');
  const isGwMode = (netMode === 'gateway');
  const netModeLabel = isGwMode ? '🛡️ GATEWAY' : (netMode === 'internet' ? '🌍 INTERNET' : '🏠 LAN');
  const curWebPort = Number(net.web_port || det.web || 8088);
  const domType = (net.domain_type === 'local' || net.domain_type === 'internet') ? net.domain_type : (netMode === 'lan' ? 'local' : 'internet');
  const curDomain = net.domain || net.public_domain || cfg.le_domain || '';
  const localCa = net.local_ca || {};
  const dnsmasq = net.dnsmasq || {};
  const nics = Array.isArray(net.interfaces) ? net.interfaces : [];
  const secSub = (meta && ['network', 'policy', 'ssl', 'firewall'].includes(meta.secSubTab)) ? meta.secSubTab : 'network';
  const kpiActiveStyle = (key) => (secSub === key
    ? 'border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 22%,transparent)'
    : '');

  const sslBadgeLabel = tls.is_letsencrypt
    ? '✅ Let\'s Encrypt'
    : (localCa.server_cert_signed ? '✅ Local CA' : '⚠️ Self-Signed');

  const localCaCardHtml = `
    <div class="sec-card" style="margin-top:14px">
      <div class="sec-card-head">
        <h3>🏛️ ${escHtml(fwTri('IsrBox Local Root CA (Remove LAN HTTPS Warning)', 'Autorité de Certification Locale (Supprimer l\'avertissement HTTPS)', 'CA Raíz Local IsrBox (Eliminar aviso HTTPS)'))}</h3>
        <span class="sec-pill ${localCa.server_cert_signed ? 'ok' : (localCa.exists ? 'warn' : '')}">
          ${localCa.server_cert_signed
            ? '✅ ' + escHtml(fwTri('Active on Apache', 'Actif sur Apache', 'Activo en Apache'))
            : (localCa.exists ? '⏳ ' + escHtml(fwTri('CA Ready', 'CA prête', 'CA lista')) : escHtml(fwTri('Not generated', 'Non générée', 'No generada')))}
        </span>
      </div>
      <p style="margin:0 0 10px;font-size:.81rem;color:var(--win-muted)">
        ${escHtml(fwTri(
          'Generates a private Root CA on your server and signs Apache\'s HTTPS certificate for your local domain & LAN IP. Import IsrBox-Local-CA.crt once on your PC/phone to get a clean padlock with zero browser warnings.',
          'Génère une Autorité de Certification privée sur votre serveur et signe le certificat HTTPS Apache pour votre domaine local et votre IP LAN. Importez IsrBox-Local-CA.crt une seule fois sur votre PC/téléphone pour obtenir un cadenas sans aucun avertissement.',
          'Genera una CA raíz privada en tu servidor y firma el certificado HTTPS de Apache para tu dominio local e IP LAN. Importa IsrBox-Local-CA.crt una vez en tu PC/móvil para eliminar los avisos del navegador.'
        ))}
      </p>
      ${localCa.exists ? `
        <div class="sec-cert-box" style="margin-bottom:10px">
          <div><strong>SHA-256 :</strong> <code style="font-size:.72rem">${escHtml(localCa.fingerprint || '—')}</code></div>
          <div><strong>${escHtml(fwTri('CA Expires:', 'Expiration CA :', 'Expira CA:'))}</strong> ${escHtml(localCa.not_after || '—')}</div>
        </div>` : ''}
      <div class="act-row" style="gap:8px;flex-wrap:wrap;justify-content:space-between">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-win" onclick="secAdmIssueLocalCa(this, '#sec-net-domain-inp')">
            🔐 ${escHtml(fwTri('Sign HTTPS Cert with Local CA', 'Signer le certificat avec la CA Locale', 'Firmar certificado con CA Local'))}
          </button>
          <a class="btn-win sec" href="/api/admin.php?download_local_ca=1" download="IsrBox-Local-CA.crt" style="text-decoration:none;display:inline-flex;align-items:center;gap:5px">
            ⬇️ ${escHtml(fwTri('Download IsrBox-Local-CA.crt', 'Télécharger IsrBox-Local-CA.crt', 'Descargar IsrBox-Local-CA.crt'))}
          </a>
        </div>
      </div>
      <details style="margin-top:8px">
        <summary style="cursor:pointer;font-size:.78rem;font-weight:700;color:var(--win-accent)">
          📖 ${escHtml(fwTri('How to trust IsrBox-Local-CA.crt (Windows, macOS, Linux, Mobile)', 'Comment installer IsrBox-Local-CA.crt (Windows, macOS, Linux, Mobile)', 'Cómo instalar IsrBox-Local-CA.crt (Windows, macOS, Linux, Móvil)'))}
        </summary>
        <div class="net-ca-guide">
          <div><strong>🪟 Windows :</strong> ${escHtml(fwTri('Double-click IsrBox-Local-CA.crt → Install Certificate → Local Machine → Trusted Root Certification Authorities.', 'Double-clic sur IsrBox-Local-CA.crt → Installer le certificat → Ordinateur local → Autorités de certification racines de confiance.', 'Doble clic en IsrBox-Local-CA.crt → Instalar certificado → Equipo local → Entidades de certificación raíz de confianza.'))}</div>
          <div><strong>🍎 macOS :</strong> ${escHtml(fwTri('Double-click → Keychain Access (System) → Trust → Always Trust.', 'Double-clic → Trousseau d\'accès (Système) → Se fier → Toujours approuver.', 'Doble clic → Acceso a Llaveros (Sistema) → Confiar siempre.'))}</div>
          <div><strong>🐧 Linux :</strong> <code>sudo cp IsrBox-Local-CA.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates</code></div>
          <div><strong>📱 Android / iOS :</strong> ${escHtml(fwTri('Android: Settings → Security → Install CA cert. iOS: Install Profile → Settings → General → About → Certificate Trust Settings.', 'Android : Paramètres → Sécurité → Installer un certificat CA. iOS : Installer le profil → Réglages → Général → Informations → Réglages des certificats.', 'Android: Ajustes → Seguridad → Instalar certificado CA. iOS: Instalar perfil → Ajustes → General → Información → Confianza en certificados.'))}</div>
        </div>
      </details>
    </div>`;

  const user2faRows = u2fa.map(u => `<tr>
    <td><strong>👤 ${escHtml(u.username)}</strong></td>
    <td>${u.enabled
      ? `<span class="sec-pill ok">✅ ${escHtml(fwTri('Enabled', 'Activée', 'Activada'))}</span>`
      : `<span class="sec-pill">— ${escHtml(fwTri('Disabled', 'Désactivée', 'Desactivada'))}</span>`}</td>
    <td>${u.enabled ? `<code>${Number(u.recovery_remaining || 0)} / 8</code>` : '<small style="color:var(--win-muted)">—</small>'}</td>
    <td style="text-align:right">${u.enabled
      ? `<button type="button" class="btn-win danger" style="padding:4px 9px;font-size:.74rem" onclick="secAdmReset2fa(${escHtml(JSON.stringify(u.username))})">🔄 ${escHtml(fwTri('Reset', 'Réinit.', 'Restab.'))}</button>`
      : `<small style="color:var(--win-muted)">—</small>`}</td>
  </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">—</td></tr>`;

  const headerHtml = `
    <!-- Unified KPI Summary Strip (1-to-1 with left sub-menus) -->
    <div class="kpi-grid" style="margin-bottom:14px">
      <button type="button" class="kpi sec-kpi-btn" style="${kpiActiveStyle('network')}" onclick="admSwitchSecSubTab('network')">
        <span>🌍 ${escHtml(fwTri('Network Mode', 'Mode réseau', 'Modo de red'))}</span>
        <strong>${netModeLabel}</strong>
        <small style="color:var(--win-muted)">HTTPS :${escHtml(String(curWebPort))}${curDomain ? ' · ' + escHtml(curDomain) : ''}</small>
      </button>
      <button type="button" class="kpi sec-kpi-btn" style="${kpiActiveStyle('policy')}" onclick="admSwitchSecSubTab('policy')">
        <span>🔐 ${escHtml(fwTri('Policy, 2FA & Fail2ban', 'Politique, 2FA & Fail2ban', 'Política, 2FA y Fail2ban'))}</span>
        <strong>${f2b.active ? `✅ ${totalBanned} ${escHtml(fwTri('banned', 'bannie(s)', 'baneadas'))}` : '⏸️ ' + escHtml(fwTri('Inactive', 'Inactif', 'Inactivo'))}</strong>
        <small style="color:var(--win-muted)">🔐 2FA: ${tfaCount}/${u2fa.length} · ${cfg.require_2fa_admins ? 'Admin 2FA ON' : 'Admin 2FA OFF'}</small>
      </button>
      <button type="button" class="kpi sec-kpi-btn" style="${kpiActiveStyle('ssl')}" onclick="admSwitchSecSubTab('ssl')">
        <span>🔒 ${escHtml(fwTri('SSL Certificate', 'Certificat SSL', 'Certificado SSL'))}</span>
        <strong>${sslBadgeLabel}</strong>
        <small style="color:var(--win-muted)">${tls.days_left !== null && tls.days_left !== undefined ? `${tls.days_left} ${escHtml(fwTri('days left', 'jours restants', 'días restantes'))}` : escHtml(tls.server_name || 'Local')}</small>
      </button>
      <button type="button" class="kpi sec-kpi-btn" style="${kpiActiveStyle('firewall')}" onclick="admSwitchSecSubTab('firewall')">
        <span>🔥 ${escHtml(fwTri('Firewall (iptables)', 'Pare-feu (Firewall)', 'Cortafuegos'))}</span>
        <strong>${fwActive ? '✅ ' + escHtml(fwTri('Protected', 'Protégé', 'Protegido')) : '🔓 ' + escHtml(fwTri('Disabled / Open', 'Désactivé / Ouvert', 'Desactivado / Abierto'))}</strong>
        <small style="color:var(--win-muted)">INPUT: ${escHtml(fwPolicy)} · ${fwRuleCount} ${escHtml(fwTri('rule(s)', 'règle(s)', 'regla(s)'))}</small>
      </button>
    </div>`;

  if (secSub === 'firewall') {
    return headerHtml + renderFirewallTab(d);
  }

  if (secSub === 'network') {
    const nicOptions = (selectedVal) => {
      const opts = nics.map(n => {
        const lbl = `${n.name} (${n.ipv4 || n.state}${n.is_default_wan ? ' · WAN' : ''})`;
        return `<option value="${escHtml(n.name)}" ${n.name === selectedVal ? 'selected' : ''}>${escHtml(lbl)}</option>`;
      });
      if (selectedVal && !nics.some(n => n.name === selectedVal)) {
        opts.unshift(`<option value="${escHtml(selectedVal)}" selected>${escHtml(selectedVal)}</option>`);
      }
      if (!opts.length) opts.push(`<option value="">—</option>`);
      return opts.join('');
    };
    const recLines = (net.local_dns_records || []).map(r => `${r.host}=${r.ip}`).join('\n');
    const leaseRows = (dnsmasq.leases || []).map(l => `<tr>
      <td><strong>${escHtml(l.hostname)}</strong></td>
      <td><code>${escHtml(l.ip)}</code></td>
      <td><code>${escHtml(l.mac)}</code></td>
      <td><small style="color:var(--win-muted)">${escHtml(l.expires)}</small></td>
    </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(fwTri('No active DHCP leases.', 'Aucun bail DHCP actif.', 'Sin concesiones DHCP activas.'))}</td></tr>`;

    return headerHtml + `
      <div class="sec-card">
        <div class="sec-card-head">
          <h3>🌍 ${escHtml(fwTri('Network Mode, Gateway & Domain', 'Mode réseau, Passerelle (Gateway) & Domaine', 'Modo de red, Puerta de enlace y Dominio'))}</h3>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span class="sec-pill ${isWanMode ? 'ok' : ''}">${netModeLabel}</span>
            <span class="sec-pill">HTTPS :${escHtml(String(curWebPort))}</span>
            ${dnsmasq.active ? `<span class="sec-pill ok">🧭 DHCP/DNS ON</span>` : ''}
            ${net.wg_endpoint ? `<span class="sec-pill">VPN: ${escHtml(net.wg_endpoint)}</span>` : ''}
          </div>
        </div>

        <form onsubmit="secAdmSwitchNetworkMode(event, this)" data-cur-port="${escHtml(String(curWebPort))}" class="act-stack" style="gap:12px">
          <input type="hidden" name="sub_action" value="sec_switch_mode">
          <input type="hidden" name="net_mode" value="${escHtml(netMode)}">
          <input type="hidden" name="net_require_2fa_admins_present" value="1">

          <!-- 3 Visual Mode Cards -->
          <div class="net-mode-grid">
            <button type="button" class="net-mode-card ${netMode === 'lan' ? 'active' : ''}" data-mode="lan" onclick="secAdmSelectNetMode(this, 'lan')">
              <div class="net-mode-top">
                <span class="net-mode-title">🏠 ${escHtml(fwTri('1. LAN Only', '1. LAN uniquement', '1. Solo LAN'))}</span>
                <span class="sec-pill">${escHtml(fwTri('No Firewall', 'Sans Firewall', 'Sin Firewall'))}</span>
              </div>
              <div class="net-mode-desc">${escHtml(fwTri('Local network server behind your router. Firewall disabled (ACCEPT), port 8088, SMB & mDNS open.', 'Serveur interne derrière votre box. Pas de pare-feu (ACCEPT), port 8088, SMB & découverte locale ouverts.', 'Servidor local detrás del router. Sin cortafuegos (ACCEPT), puerto 8088, SMB abierto.'))}</div>
            </button>

            <button type="button" class="net-mode-card ${netMode === 'internet' ? 'active' : ''}" data-mode="internet" onclick="secAdmSelectNetMode(this, 'internet')">
              <div class="net-mode-top">
                <span class="net-mode-title">🌍 ${escHtml(fwTri('2. Web Internet', '2. Web Internet', '2. Web Internet'))}</span>
                <span class="sec-pill ok">${escHtml(fwTri('Firewall', 'Firewall', 'Firewall'))}</span>
              </div>
              <div class="net-mode-desc">${escHtml(fwTri('Publicly exposed server. Strict iptables firewall (SMB blocked on WAN), port 443, WebDAV HTTPS & Fail2ban.', 'Serveur exposé sur Internet. Pare-feu strict (SMB bloqué sur WAN), port 443, WebDAV HTTPS & Fail2ban.', 'Servidor expuesto a Internet. Cortafuegos estricto (SMB bloqueado en WAN), puerto 443 y WebDAV.'))}</div>
            </button>

            <button type="button" class="net-mode-card ${netMode === 'gateway' ? 'active' : ''}" data-mode="gateway" onclick="secAdmSelectNetMode(this, 'gateway')">
              <div class="net-mode-top">
                <span class="net-mode-title">🛡️ ${escHtml(fwTri('3. Internet + LAN', '3. Internet + LAN', '3. Internet + LAN'))}</span>
                <span class="sec-pill ok">FW + Gateway</span>
              </div>
              <div class="net-mode-desc">${escHtml(fwTri('WAN Internet + LAN Router. Strict WAN firewall, NAT Masquerade for LAN PCs, built-in DHCP & Split-DNS.', 'Exposé Internet + connecté à un LAN. Pare-feu WAN strict, passerelle NAT pour les PC du LAN, DHCP & DNS local.', 'Internet + Router LAN. Cortafuegos WAN, NAT para PCs LAN, DHCP y DNS local.'))}</div>
            </button>
          </div>

          <!-- Domain & HTTPS Port Configuration -->
          <div class="net-subbox">
            <div class="net-subbox-head">
              <span>🌐 ${escHtml(fwTri('Domain Name (Internet or Local) & HTTPS Port', 'Nom de domaine (Internet ou Local) & Port HTTPS', 'Nombre de dominio (Internet o Local) y Puerto HTTPS'))}</span>
              <span class="sec-pill">${domType === 'local' ? '🏠 Local' : '🌍 Internet'}</span>
            </div>
            <div class="sec-num-grid" style="grid-template-columns:repeat(auto-fit,minmax(175px,1fr))">
              <label class="sec-field">
                <span>${escHtml(fwTri('Domain Type', 'Type de domaine', 'Tipo de dominio'))}</span>
                <select name="net_domain_type" onchange="secAdmOnDomainTypeChange(this)">
                  <option value="local" ${domType === 'local' ? 'selected' : ''}>🏠 ${escHtml(fwTri('Local (.local / .lan)', 'Local (.local / .lan)', 'Local (.local / .lan)'))}</option>
                  <option value="internet" ${domType === 'internet' ? 'selected' : ''}>🌍 ${escHtml(fwTri('Internet (Public DNS)', 'Internet (DNS public)', 'Internet (DNS público)'))}</option>
                </select>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('Domain Name', 'Nom de domaine', 'Nombre de dominio'))}</span>
                <div style="display:flex;gap:6px">
                  <input id="sec-net-domain-inp" type="text" name="net_domain" value="${escHtml(curDomain)}" placeholder="${domType === 'local' ? 'isrbox.local / box.maison.lan' : 'box.mondomaine.com'}" style="flex:1;min-width:120px">
                  <button type="button" class="btn-win sec" style="padding:5px 9px;white-space:nowrap" onclick="secAdmCheckDomainDns(this)">🔍 DNS</button>
                </div>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('Web HTTPS Port', 'Port HTTPS Web', 'Puerto HTTPS Web'))}</span>
                <input type="number" name="net_port" min="1" max="65535" value="${escHtml(String(curWebPort))}" required>
              </label>
            </div>
            <div class="net-dns-result" style="display:none"></div>
            <div class="sec-net-local-ca-row" style="${domType === 'local' ? '' : 'display:none'}">
              ${secBuildToggleRow('net_issue_local_ca', false,
                fwTri('Sign HTTPS certificate with IsrBox Local Root CA when applying', 'Signer le certificat HTTPS avec la CA Locale IsrBox lors de l\'application', 'Firmar el certificado HTTPS con la CA Local al aplicar'),
                fwTri('Includes the local domain & LAN IP in SANs so browsers show a trusted padlock once IsrBox-Local-CA.crt is imported.', 'Inclut le domaine local et l\'IP LAN dans le certificat pour supprimer l\'alerte HTTPS une fois IsrBox-Local-CA.crt importé.', 'Incluye el dominio local e IP LAN en el certificado para eliminar alertas HTTPS.'))}
            </div>
          </div>

          <!-- Mode 3: Gateway Interfaces + DHCP & DNS (dnsmasq) -->
          <div class="net-subbox sec-net-gw-opts" style="${isGwMode ? '' : 'display:none'}">
            <div class="net-subbox-head">
              <span>🔀 ${escHtml(fwTri('Gateway Routing (WAN ↔ LAN) & DHCP / DNS Server', 'Passerelle (WAN ↔ LAN) & Serveur DHCP / DNS', 'Puerta de enlace (WAN ↔ LAN) y Servidor DHCP / DNS'))}</span>
              <span class="sec-pill ${nics.length >= 2 ? 'ok' : 'warn'}">${nics.length} ${escHtml(fwTri('NIC(s) detected', 'carte(s) détectée(s)', 'tarjeta(s) detectadas'))}</span>
            </div>
            ${nics.length < 2 ? `<div style="font-size:.78rem;color:var(--warn)">⚠️ ${escHtml(fwTri('Only 1 network interface detected. Add a second NIC (or USB/VLAN adapter) for full WAN + LAN gateway routing.', 'Une seule carte réseau détectée. Ajoutez une 2e carte réseau (ou adaptateur USB/VLAN) pour le routage WAN + LAN complet.', 'Solo se detectó 1 tarjeta de red. Añade una segunda tarjeta para el enrutamiento WAN + LAN completo.'))}</div>` : ''}
            <div class="sec-num-grid" style="grid-template-columns:repeat(auto-fit,minmax(175px,1fr))">
              <label class="sec-field">
                <span>🌍 ${escHtml(fwTri('WAN Interface (Internet)', 'Interface WAN (Internet)', 'Interfaz WAN (Internet)'))}</span>
                <select name="net_wan_iface">${nicOptions(net.wan_iface || net.default_wan || '')}</select>
              </label>
              <label class="sec-field">
                <span>🏠 ${escHtml(fwTri('LAN Interface (Local Network)', 'Interface LAN (Réseau local)', 'Interfaz LAN (Red local)'))}</span>
                <select name="net_lan_iface">${nicOptions(net.lan_iface || '')}</select>
              </label>
              <label class="sec-field">
                <span>🔢 ${escHtml(fwTri('LAN Gateway IP / CIDR', 'IP Passerelle LAN / CIDR', 'IP Puerta de enlace LAN / CIDR'))}</span>
                <input type="text" name="net_lan_cidr" value="${escHtml(net.lan_cidr || '192.168.50.1/24')}" placeholder="192.168.50.1/24">
              </label>
            </div>

            <label class="sec-toggle-row">
              <div class="sec-toggle-info">
                <span class="sec-toggle-title">🧭 ${escHtml(fwTri('Enable built-in DHCP & Local/Split-DNS server (dnsmasq)', 'Activer le serveur DHCP & DNS local / Split-DNS (dnsmasq)', 'Activar servidor DHCP y DNS local / Split-DNS (dnsmasq)'))}</span>
                <span class="sec-toggle-sub">${escHtml(fwTri('Automatically assigns LAN IPs, sets IsrBox as gateway, and resolves your local/public domain directly on the LAN.', 'Attribue automatiquement les IP aux PC du LAN, définit IsrBox comme passerelle et résout votre domaine local/public directement sur le LAN.', 'Asigna IPs LAN automáticamente, establece IsrBox como puerta de enlace y resuelve tu dominio en la LAN.'))}</span>
              </div>
              <span class="sec-switch">
                <input type="checkbox" name="net_dhcp_enabled" value="1" ${net.dhcp_enabled ? 'checked' : ''} onchange="secAdmToggleDhcpPanel(this)">
                <span class="sec-switch-slider"></span>
              </span>
            </label>

            <div class="sec-net-dhcp-fields" style="${net.dhcp_enabled ? '' : 'display:none'};display:${net.dhcp_enabled ? 'flex' : 'none'};flex-direction:column;gap:9px">
              <div class="sec-num-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
                <label class="sec-field">
                  <span>${escHtml(fwTri('DHCP Start IP', 'Début plage DHCP', 'Inicio DHCP'))}</span>
                  <input type="text" name="net_dhcp_start" value="${escHtml(net.dhcp_start || '')}" placeholder="192.168.50.100">
                </label>
                <label class="sec-field">
                  <span>${escHtml(fwTri('DHCP End IP', 'Fin plage DHCP', 'Fin DHCP'))}</span>
                  <input type="text" name="net_dhcp_end" value="${escHtml(net.dhcp_end || '')}" placeholder="192.168.50.240">
                </label>
                <label class="sec-field">
                  <span>${escHtml(fwTri('Lease Time', 'Durée bail', 'Duración'))}</span>
                  <input type="text" name="net_dhcp_lease" value="${escHtml(net.dhcp_lease || '24h')}" placeholder="24h">
                </label>
                <label class="sec-field">
                  <span>${escHtml(fwTri('Upstream DNS', 'DNS amont', 'DNS externo'))}</span>
                  <input type="text" name="net_dns_upstream" value="${escHtml(net.dns_upstream || '1.1.1.1,9.9.9.9')}" placeholder="1.1.1.1,9.9.9.9">
                </label>
              </div>
              <label class="sec-field">
                <span>📋 ${escHtml(fwTri('Custom Local DNS Entries (optional, one per line: host=ip)', 'Entrées DNS locales personnalisées (optionnel, 1 par ligne : nom=ip)', 'Entradas DNS locales (opcional, una por línea: host=ip)'))}</span>
                <textarea name="net_local_dns_records" rows="2" placeholder="printer.maison.lan=192.168.50.20&#10;cam.maison.lan=192.168.50.21" style="font-family:monospace;font-size:.78rem">${escHtml(recLines)}</textarea>
              </label>
            </div>
          </div>

          <div class="sec-net-wan-opts" style="${isWanMode ? '' : 'display:none'}">
            ${secBuildToggleRow('net_require_2fa_admins', cfg.require_2fa_admins,
              fwTri('Require 2FA for administrators (recommended for Internet / Gateway)', 'Exiger la 2FA pour les administrateurs (recommandé sur Internet / Gateway)', 'Exigir 2FA para administradores (recomendado en Internet / Gateway)'),
              fwTri('For public domains, open SSL Certificates on the left to issue a free Let\'s Encrypt certificate.', 'Pour un domaine public, ouvrez « Certificats SSL » à gauche pour générer un certificat Let\'s Encrypt gratuit.', 'Para dominios públicos, abre «Certificados SSL» a la izquierda para emitir Let\'s Encrypt.'))}
          </div>

          <div class="act-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn-win sec" onclick="admSwitchSecSubTab('ssl')">🔒 ${escHtml(fwTri('SSL Certificates', 'Certificats SSL', 'Certificados SSL'))}</button>
              <button type="button" class="btn-win sec" onclick="admSwitchSecSubTab('firewall')">🔥 ${escHtml(fwTri('Firewall Rules', 'Règles Pare-feu', 'Reglas Cortafuegos'))}</button>
            </div>
            <button type="submit" class="btn-win">
              🔄 ${escHtml(fwTri('Apply Network Configuration', 'Appliquer la configuration réseau', 'Aplicar configuración de red'))}
            </button>
          </div>
        </form>
      </div>

      ${dnsmasq.active ? `
      <div class="sec-card" style="margin-top:14px">
        <div class="sec-card-head">
          <h3>🧭 ${escHtml(fwTri('Active LAN DHCP Leases (dnsmasq)', 'Baux DHCP actifs sur le LAN (dnsmasq)', 'Concesiones DHCP activas (dnsmasq)'))}</h3>
          <span class="sec-pill ok">${(dnsmasq.leases || []).length} ${escHtml(fwTri('client(s)', 'client(s)', 'cliente(s)'))}</span>
        </div>
        <table class="win-table">
          <thead><tr><th>Hostname</th><th>IP</th><th>MAC</th><th>${escHtml(fwTri('Expires', 'Expiration', 'Expira'))}</th></tr></thead>
          <tbody>${leaseRows}</tbody>
        </table>
      </div>` : ''}

      ${localCaCardHtml}`;
  }

  if (secSub === 'ssl') {
    return headerHtml + `
      <div class="sec-grid-2">
        <div class="sec-card">
          <div class="sec-card-head">
            <h3>🔒 ${escHtml(fwTri('SSL Certificate (Let\'s Encrypt)', 'Certificat SSL (Let\'s Encrypt)', 'Certificado SSL (Let\'s Encrypt)'))}</h3>
            <span class="sec-pill ${tls.is_letsencrypt ? 'ok' : (localCa.server_cert_signed ? 'ok' : 'warn')}">${tls.is_letsencrypt ? 'Let\'s Encrypt' : (localCa.server_cert_signed ? 'Local CA' : escHtml(fwTri('Self-Signed', 'Auto-signé', 'Autofirmado')))}</span>
          </div>
          <div class="sec-cert-box">
            <div><strong>${escHtml(fwTri('Domain:', 'Domaine :', 'Dominio:'))}</strong> <code>${escHtml(tls.server_name || curDomain || '—')}</code></div>
            <div><strong>${escHtml(fwTri('Issuer:', 'Émetteur :', 'Emisor:'))}</strong> ${escHtml(tls.issuer || '—')}</div>
            <div><strong>${escHtml(fwTri('Expires:', 'Expiration :', 'Expira:'))}</strong> ${escHtml(tls.not_after || '—')}${tls.days_left !== null && tls.days_left !== undefined ? ` <strong>(${tls.days_left}j)</strong>` : ''}</div>
          </div>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:9px">
            <input type="hidden" name="sub_action" value="sec_letsencrypt">
            <div class="sec-num-grid">
              <label class="sec-field">
                <span>${escHtml(fwTri('Domain (DNS A record)', 'Nom de domaine (DNS A)', 'Dominio (DNS A)'))}</span>
                <input type="text" name="le_domain" value="${escHtml(cfg.le_domain || (domType === 'internet' ? curDomain : '') || tls.server_name || '')}" placeholder="box.mondomaine.com" required>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('Admin Email', 'Email de contact', 'Correo admin'))}</span>
                <input type="email" name="le_email" value="${escHtml(cfg.le_email || '')}" placeholder="admin@mondomaine.com" required>
              </label>
            </div>
            <div class="act-row" style="gap:8px;justify-content:space-between;flex-wrap:wrap">
              <select name="le_mode" style="min-width:175px">
                <option value="standalone">Standalone (Port 80)</option>
                <option value="webroot">Webroot (Apache 80)</option>
              </select>
              <button type="submit" class="btn-win">🔒 ${escHtml(fwTri('Issue / Renew SSL', 'Générer / Renouveler SSL', 'Emitir / Renovar SSL'))}</button>
            </div>
          </form>
        </div>

        <div class="sec-card">
          <div class="sec-card-head">
            <h3>🛡️ ${escHtml(fwTri('Apache TLS & Security Headers', 'Durcissement TLS & En-têtes Apache', 'Endurecimiento TLS y Cabeceras Apache'))}</h3>
            <span class="sec-pill ${tls.hardened ? 'ok' : 'warn'}">${tls.hardened ? 'TLS 1.2+' : 'Standard'}</span>
          </div>
          <p style="margin:0 0 12px;font-size:.82rem;color:var(--win-muted)">
            ${escHtml(fwTri(
              'Applies modern TLS 1.2/1.3 cipher suites, disables legacy SSL/TLS protocols, and configures security headers (X-Frame-Options, X-Content-Type-Options, Referrer-Policy, optional HSTS).',
              'Applique les suites cryptographiques TLS 1.2/1.3 modernes, désactive les anciens protocoles SSL/TLS et configure les en-têtes de sécurité (X-Frame-Options, X-Content-Type-Options, Referrer-Policy, HSTS optionnel).',
              'Aplica cifrados TLS 1.2/1.3 modernos, desactiva protocolos SSL/TLS antiguos y configura cabeceras de seguridad (X-Frame-Options, X-Content-Type-Options, Referrer-Policy, HSTS opcional).'
            ))}
          </p>
          <div class="sec-cert-box" style="margin-bottom:12px">
            <div><strong>HTTPS Port :</strong> <code>${escHtml(String(curWebPort))}</code></div>
            <div><strong>TLS Hardened :</strong> ${tls.hardened ? '✅ ' + escHtml(fwTri('Active', 'Actif', 'Activo')) : '⚠️ ' + escHtml(fwTri('Not applied', 'Non appliqué', 'No aplicado'))}</div>
            <div><strong>HSTS :</strong> ${tls.hsts_enabled || cfg.hsts_enabled ? '✅ ' + escHtml(fwTri('Enabled', 'Activé', 'Activado')) : '⏸️ ' + escHtml(fwTri('Disabled', 'Désactivé', 'Desactivado'))}</div>
          </div>
          <div class="act-row" style="justify-content:flex-end;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn-win sec" onclick="admSwitchSecSubTab('policy')">⚙️ ${escHtml(fwTri('HSTS & Policy', 'HSTS & Politique', 'HSTS y Política'))}</button>
            <button type="button" class="btn-win" onclick="secAdmHardenNow(${cfg.hsts_enabled ? 'true' : 'false'})">
              🛡️ ${escHtml(fwTri('Harden Apache Now', 'Durcir Apache maintenant', 'Endurecer Apache ahora'))}
            </button>
          </div>
        </div>
      </div>
      ${localCaCardHtml}`;
  }

  // Default / 'policy': Authentication, 2FA, Fail2ban Settings & Users 2FA Status
  return headerHtml + `
    <form onsubmit="handleAdminForm(event, this)">
      <input type="hidden" name="sub_action" value="sec_set_settings">
      <div class="sec-grid-2">
        <div class="sec-card">
          <div class="sec-card-head">
            <h3>🔐 ${escHtml(fwTri('Authentication, 2FA & Web', 'Authentification, 2FA & Web', 'Autenticación, 2FA y Web'))}</h3>
          </div>
          <div class="sec-toggle-list">
            ${secBuildToggleRow('sec_require_2fa_admins', cfg.require_2fa_admins,
              fwTri('Require 2FA for Administrators', 'Exiger la 2FA pour les Administrateurs', 'Exigir 2FA para Administradores'),
              fwTri('Mandatory TOTP code on admin sign-in', 'Code TOTP obligatoire à la connexion admin', 'Código TOTP obligatorio para admins'))}
            ${secBuildToggleRow('sec_require_2fa_all', cfg.require_2fa_all,
              fwTri('Require 2FA for all users', 'Exiger la 2FA pour tous les utilisateurs', 'Exigir 2FA para todos los usuarios'),
              fwTri('Prompts users without 2FA to configure it', 'Invite chaque utilisateur à activer la 2FA', 'Solicita activar 2FA a cada usuario'))}
            ${secBuildToggleRow('sec_hsts', cfg.hsts_enabled,
              fwTri('Enable HSTS (Strict-Transport-Security)', 'Activer HSTS (HTTPS strict)', 'Activar HSTS (HTTPS estricto)'),
              fwTri('Recommended with a valid Let\'s Encrypt cert', 'Recommandé avec un certificat Let\'s Encrypt', 'Recomendado con Let\'s Encrypt'))}
            ${secBuildToggleRow('sec_trust_proxy', cfg.trust_proxy_headers,
              fwTri('Trust Reverse Proxy IP headers', 'Lire l\'IP via Reverse Proxy', 'Confiar en cabeceras Reverse Proxy'),
              fwTri('Enable only behind Cloudflare / Nginx', 'Activer uniquement derrière Cloudflare / Nginx', 'Activar solo detrás de Cloudflare / Nginx'))}
          </div>
          <div class="sec-field" style="margin-top:2px">
            <span>⏱️ ${escHtml(fwTri('Web Idle Auto-Logout (minutes, 0 = disabled)', 'Déconnexion automatique après inactivité (min, 0 = off)', 'Cierre automático por inactividad (min, 0 = off)'))}</span>
            <input type="number" name="sec_idle_min" min="0" max="1440" value="${Number(cfg.session_idle_timeout_min ?? 60)}" style="max-width:180px">
          </div>
        </div>

        <div class="sec-card">
          <div class="sec-card-head">
            <h3>🚫 ${escHtml(fwTri('Fail2ban Brute-Force Protection', 'Protection Brute-Force (Fail2ban)', 'Protección Fuerza Bruta (Fail2ban)'))}</h3>
            <div style="display:flex;gap:6px;align-items:center">
              <span class="sec-pill ${f2b.active ? 'ok' : ''}">${f2b.active ? '● ' + escHtml(fwTri('Running', 'Actif', 'Activo')) : escHtml(fwTri('Stopped', 'Inactif', 'Detenido'))}</span>
              <button type="button" class="btn-win sec" style="padding:3px 8px;font-size:.73rem" onclick="admNavTo('monitoring','fail2ban')">📈 ${escHtml(fwTri('Jails', 'Jails', 'Jails'))} (${totalBanned})</button>
            </div>
          </div>
          <div class="sec-toggle-list">
            ${secBuildToggleRow('sec_f2b_enabled', cfg.fail2ban_enabled,
              fwTri('Enable Fail2ban auto-banning', 'Activer le bannissement auto Fail2ban', 'Activar bloqueo automático Fail2ban'),
              fwTri('Automatically installs Fail2ban if missing', 'Installe Fail2ban automatiquement si absent', 'Instala Fail2ban automáticamente si falta'))}
            ${secBuildToggleRow('sec_f2b_ssh', cfg.fail2ban_protect_ssh !== false,
              fwTri('Also protect SSH (sshd)', 'Protéger aussi le port SSH (sshd)', 'Proteger también SSH (sshd)'),
              fwTri('Bans repeated SSH login failures', 'Bannit les attaques brute-force sur SSH', 'Bloquea ataques de fuerza bruta en SSH'))}
          </div>
          <div class="sec-num-grid" style="margin-top:4px">
            <label class="sec-field">
              <span>🚫 ${escHtml(fwTri('Max attempts', 'Tentatives max', 'Intentos máx'))}</span>
              <input type="number" name="sec_f2b_maxretry" min="2" max="20" value="${Number(cfg.fail2ban_maxretry ?? 5)}">
            </label>
            <label class="sec-field">
              <span>🔎 ${escHtml(fwTri('Window (min)', 'Fenêtre (min)', 'Ventana (min)'))}</span>
              <input type="number" name="sec_f2b_findtime" min="1" max="1440" value="${Number(cfg.fail2ban_findtime_min ?? 15)}">
            </label>
            <label class="sec-field">
              <span>⛔ ${escHtml(fwTri('Ban time (min)', 'Durée ban (min)', 'Duración ban (min)'))}</span>
              <input type="number" name="sec_f2b_bantime" min="5" max="43200" value="${Number(cfg.fail2ban_bantime_min ?? 60)}">
            </label>
          </div>
        </div>
      </div>

      <div class="sec-form-footer">
        <button type="button" class="btn-win sec" onclick="secAdmHardenNow(${cfg.hsts_enabled ? 'true' : 'false'})">
          🛡️ ${escHtml(fwTri('Harden Apache Now', 'Durcir Apache maintenant', 'Endurecer Apache ahora'))}
        </button>
        <button type="submit" class="btn-win">
          💾 ${escHtml(fwTri('Save & Apply Security Policy', 'Enregistrer & Appliquer', 'Guardar y Aplicar'))}
        </button>
      </div>
    </form>

    <div class="sec-card">
      <div class="sec-card-head">
        <h3>👤 ${escHtml(fwTri('Users 2FA Status', 'État 2FA des utilisateurs', 'Estado 2FA de usuarios'))}</h3>
        <span class="sec-pill">${tfaCount} / ${u2fa.length}</span>
      </div>
      <table class="win-table">
        <thead>
          <tr>
            <th>${escHtml(fwTri('User', 'Utilisateur', 'Usuario'))}</th>
            <th>2FA</th>
            <th>${escHtml(fwTri('Backup', 'Secours', 'Respaldo'))}</th>
            <th style="text-align:right">Action</th>
          </tr>
        </thead>
        <tbody>${user2faRows}</tbody>
      </table>
    </div>`;
}

function secAdmCopyWebdavUrl(url) {
  if (!url) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      showToast(fwTri('WebDAV URL copied!', 'URL WebDAV copiée !', '¡URL WebDAV copiada!'), 'ok');
    }).catch(() => {});
  }
}
window.secAdmCopyWebdavUrl = secAdmCopyWebdavUrl;

async function secAdmDiagnoseWebdav(btnEl) {
  const card = btnEl && btnEl.closest('.sec-card');
  const out = card && card.querySelector('.sec-webdav-diag-out');
  if (!out) return;
  out.style.display = 'block';
  out.innerHTML = `<small style="color:var(--win-muted)">⏳ ${escHtml(fwTri('Running WebDAV diagnostic...', 'Diagnostic WebDAV en cours...', 'Ejecutando diagnóstico WebDAV...'))}</small>`;
  try {
    const r = await fetch('/api/admin.php?ajax_admin_webdav_diag=1');
    const j = await r.json();
    if (!j.ok || !j.diag) {
      out.innerHTML = `<small style="color:var(--danger)">${escHtml(j.error || 'Error')}</small>`;
      return;
    }
    const d = j.diag;
    const fmtProbe = (p) => p && p.ok
      ? `HTTP ${p.status} ${p.reason || ''}${p.dav ? ` (DAV: ${p.dav})` : ''}${p.www_auth ? ` [${p.www_auth}]` : ''}`
      : `ERR: ${(p && p.error) || 'unreachable'}`;
    const lines = [
      '=== ISRBOX WEBDAV DIAGNOSTIC ===',
      `${d.enabled ? '✅' : '❌'} Config enabled: ${d.enabled} (read_only=${d.read_only})`,
      `${d.service_active ? '✅' : '❌'} Service isrbox-webdav: ${d.service_active ? 'Active' : 'Stopped'}`,
      `${d.proxy_configured ? '✅' : '❌'} Apache Proxy v3: ${d.proxy_configured ? 'OK' : 'Missing'} (vhosts: ${(d.vhosts || []).join(', ')})`,
      `${d.direct_options?.status === 200 ? '✅' : '❌'} Direct 127.0.0.1:8089 OPTIONS /webdav/: ${fmtProbe(d.direct_options)}`,
      `${d.direct_propfind?.status === 401 ? '✅' : '❌'} Direct 127.0.0.1:8089 PROPFIND /webdav/: ${fmtProbe(d.direct_propfind)}`,
      `${d.apache_options?.status === 200 ? '✅' : '❌'} Apache HTTPS :${d.web_port} OPTIONS /webdav/: ${fmtProbe(d.apache_options)}`,
      `${d.apache_propfind?.status === 401 ? '✅' : '❌'} Apache HTTPS :${d.web_port} PROPFIND /webdav/: ${fmtProbe(d.apache_propfind)}`,
      `${d.apache_propfind_noslash?.status === 401 ? '✅' : '❌'} Apache HTTPS :${d.web_port} PROPFIND /webdav (Linux GVfs): ${fmtProbe(d.apache_propfind_noslash)}`,
      `${d.apache_root_options?.status === 200 && !d.apache_root_options?.dav ? '✅' : '⚠️'} Apache HTTPS :${d.web_port} OPTIONS / (no DAV for Linux GVfs): ${fmtProbe(d.apache_root_options)}`,
      `apache2ctl configtest: ${d.apache_configtest || '—'}`,
      '',
      '--- journalctl -u isrbox-webdav ---',
      d.journal_tail || '(empty)',
      '',
      '--- apache error.log ---',
      d.apache_error_tail || '(empty)',
    ].join('\n');
    out.innerHTML = `
      <div style="border:1px solid var(--win-border);border-radius:8px;padding:10px;background:var(--win-layer)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <strong style="font-size:.82rem">🔍 ${escHtml(fwTri('WebDAV Diagnostic Report', 'Rapport de diagnostic WebDAV', 'Informe de diagnóstico WebDAV'))}</strong>
          <button type="button" class="btn-win sec wd-diag-copy" style="padding:3px 8px;font-size:.74rem">📋 ${escHtml(fwTri('Copy report', 'Copier le rapport', 'Copiar informe'))}</button>
        </div>
        <pre style="margin:0;max-height:260px;overflow:auto;font-size:.74rem;line-height:1.45;white-space:pre-wrap;background:var(--input-bg);padding:8px;border-radius:6px;border:1px solid var(--win-border)">${escHtml(lines)}</pre>
      </div>`;
    const cp = out.querySelector('.wd-diag-copy');
    if (cp) cp.onclick = () => navigator.clipboard?.writeText(lines).then(() => showToast(fwTri('Report copied!', 'Rapport copié !', '¡Informe copiado!'), 'ok'));
  } catch (e) {
    out.innerHTML = `<small style="color:var(--danger)">${escHtml(String(e))}</small>`;
  }
}
window.secAdmDiagnoseWebdav = secAdmDiagnoseWebdav;

function renderOfficeAdminTab(d) {
  const off = d.office || {};
  const installed = !!off.installed;
  const enabled = !!off.enabled;
  const ready = !!off.ready;
  const ramTotal = Number(off.ram_total_mb || 0);
  const ramAvail = Number(off.ram_avail_mb || 0);

  const swRow = (name, checked, title, sub = '') => `
    <label class="sec-toggle-row">
      <div class="sec-toggle-info">
        <span class="sec-toggle-title">${escHtml(title)}</span>
        ${sub ? `<span class="sec-toggle-sub">${escHtml(sub)}</span>` : ''}
      </div>
      <span class="sec-switch">
        <input type="checkbox" name="${escHtml(name)}" value="1" ${checked ? 'checked' : ''}>
        <span class="sec-switch-slider"></span>
      </span>
    </label>`;

  const ramWarn = (ramTotal > 0 && ramTotal < 1800)
    ? `<div style="padding:10px 12px;border-radius:8px;background:rgba(245,158,11,0.14);border:1px solid #f59e0b;color:#f59e0b;font-size:.82rem;margin-bottom:12px">⚠️ ${escHtml(fwTri(
        `Your server has ${ramTotal} MB RAM. Collabora Online recommends at least 2 GB RAM (add swap if needed).`,
        `Votre serveur dispose de ${ramTotal} Mo de RAM. Collabora Online recommande au moins 2 Go de RAM (prévoyez du swap si besoin).`,
        `Tu servidor tiene ${ramTotal} MB de RAM. Collabora Online recomienda al menos 2 GB de RAM.`
      ))}</div>`
    : '';

  return `
    ${ramWarn}
    <div class="kpi-grid" style="margin-bottom:14px">
      <div class="kpi">
        <span>📊 Collabora Online (CODE)</span>
        <strong>${installed ? (off.coolwsd_active ? '✅ ' + escHtml(fwTri('Running', 'Actif', 'Activo')) : '⏸️ ' + escHtml(fwTri('Stopped', 'Arrêté', 'Detenido'))) : '📦 ' + escHtml(fwTri('Not Installed', 'Non installé', 'No instalado'))}</strong>
        <small style="color:var(--win-muted)">coolwsd (127.0.0.1:9980)</small>
      </div>
      <div class="kpi">
        <span>🔌 ${escHtml(fwTri('WOPI Bridge', 'Pont WOPI IsrBox', 'Puente WOPI'))}</span>
        <strong>${off.wopi_active ? '✅ ' + escHtml(fwTri('Active', 'Actif', 'Activo')) : '⏸️ ' + escHtml(fwTri('Stopped', 'Arrêté', 'Detenido'))}</strong>
        <small style="color:var(--win-muted)">127.0.0.1:8090 (${escHtml(fwTri('Samba UID/GID', 'UID/GID Samba', 'UID/GID Samba'))})</small>
      </div>
      <div class="kpi">
        <span>🌐 ${escHtml(fwTri('Apache HTTPS Proxy', 'Proxy Apache HTTPS', 'Proxy Apache HTTPS'))}</span>
        <strong>${off.proxy_configured ? '✅ OK' : '⚠️ ' + escHtml(fwTri('Pending', 'En attente', 'Pendiente'))}</strong>
        <small style="color:var(--win-muted)">${off.discovery_ok ? `✅ Discovery (${Number(off.discovered_exts || 0)} formats)` : '— Discovery'}</small>
      </div>
      <div class="kpi">
        <span>🧠 ${escHtml(fwTri('Server Memory', 'Mémoire Serveur', 'Memoria del Servidor'))}</span>
        <strong>${ramAvail ? `${ramAvail} MB` : '—'}</strong>
        <small style="color:var(--win-muted)">${ramTotal ? `${escHtml(fwTri('available of', 'dispo sur', 'disponibles de'))} ${ramTotal} MB` : ''}</small>
      </div>
    </div>

    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>📊 ${escHtml(fwTri('IsrBox Office — Collabora Online (LibreOffice)', 'IsrBox Office — Collabora Online (LibreOffice)', 'IsrBox Office — Collabora Online (LibreOffice)'))}</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <span class="sec-pill ${ready ? 'ok' : (installed ? 'warn' : '')}">
            ${ready
              ? '● ' + escHtml(fwTri('Ready', 'Prêt', 'Listo'))
              : (installed ? '⏳ ' + escHtml(fwTri('Installed', 'Installé', 'Instalado')) : escHtml(fwTri('Not Installed', 'Non installé', 'No instalado')))}
          </span>
          ${ready ? `<button type="button" class="btn-win sec" style="padding:4px 10px;font-size:.76rem" onclick="if(typeof openOfficeWindow==='function')openOfficeWindow()">📊 ${escHtml(fwTri('Open Office', 'Ouvrir Office', 'Abrir Office'))}</button>` : ''}
        </div>
      </div>

      <div class="sec-cert-box" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
        <div style="flex:1;min-width:240px">
          <div style="font-size:.83rem">
            ${escHtml(fwTri(
              '100% open-source, unlimited users, native Ubuntu package (no Docker needed). Edits DOCX, XLSX, PPTX, ODT, ODS, ODP collaboratively using IsrBox Samba permissions & quotas.',
              '100 % open-source, utilisateurs illimités, paquet Ubuntu natif (sans Docker). Édite DOCX, XLSX, PPTX, ODT, ODS, ODP en collaboration directe avec les permissions et quotas Samba d\'IsrBox.',
              '100 % código abierto, usuarios ilimitados, paquete nativo de Ubuntu (sin Docker). Edita DOCX, XLSX, PPTX, ODT, ODS y ODP en colaboración.'
            ))}
          </div>
          <small style="color:var(--win-muted);display:block;margin-top:4px">
            ${escHtml(fwTri('First installation downloads ~450 MB from official Collabora APT repository (takes 1–3 minutes).', 'La première installation télécharge ~450 Mo depuis le dépôt officiel Collabora (1 à 3 minutes).', 'La primera instalación descarga ~450 MB desde el repositorio oficial de Collabora (1–3 minutos).'))}
          </small>
        </div>
        <button type="button" class="btn-win" onclick="offAdmInstall(this)">
          ${installed
            ? '🔄 ' + escHtml(fwTri('Reinstall / Repair Collabora', 'Réinstaller / Réparer Collabora', 'Reinstalar / Reparar Collabora'))
            : '⬇️ ' + escHtml(fwTri('Install & Enable Collabora Online', 'Installer & Activer Collabora Online', 'Instalar y Activar Collabora Online'))}
        </button>
      </div>

      <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:10px;margin-top:10px">
        <input type="hidden" name="sub_action" value="office_set">
        <div class="sec-toggle-list">
          ${swRow('office_enabled', enabled,
            fwTri('Enable IsrBox Office (Collabora Online)', 'Activer IsrBox Office (Collabora Online)', 'Activar IsrBox Office (Collabora Online)'),
            fwTri('Starts coolwsd + local WOPI bridge and exposes Collabora over HTTPS (same port, zero extra firewall rule)', 'Démarre coolwsd + pont WOPI local via le même port HTTPS (aucune règle pare-feu supplémentaire)', 'Inicia coolwsd + puente WOPI local por el mismo puerto HTTPS'))}
          ${swRow('office_read_only', !!off.read_only,
            fwTri('Global Read-Only Mode', 'Mode lecture seule global', 'Modo solo lectura global'),
            fwTri('Users can view/print Office documents but cannot save changes', 'Les utilisateurs peuvent consulter/imprimer sans modifier les fichiers', 'Los usuarios pueden ver/imprimir pero no guardar cambios'))}
        </div>
        <div class="sec-field" style="max-width:260px">
          <span>📦 ${escHtml(fwTri('Max editable file size (MB)', 'Taille max par document (Mo)', 'Tamaño máximo por archivo (MB)'))}</span>
          <input type="number" name="office_max_mb" min="5" max="1024" value="${Number(off.max_file_mb || 100)}">
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-win sec" onclick="offAdmDiagnose(this)">🔍 ${escHtml(fwTri('Diagnose Office', 'Diagnostiquer Office', 'Diagnosticar Office'))}</button>
          <button type="submit" class="btn-win" ${installed ? '' : 'disabled'}>💾 ${escHtml(fwTri('Apply Office Settings', 'Appliquer Office', 'Aplicar Office'))}</button>
        </div>
      </form>
      <div class="sec-office-diag-out" style="display:none;margin-top:8px"></div>
    </div>`;
}

function offAdmInstall(btn) {
  if (!confirm(fwTri(
    'Install & configure Collabora Online (CODE) from the official Collabora APT repository? This downloads ~450 MB and takes 1–3 minutes.',
    'Installer et configurer Collabora Online (CODE) depuis le dépôt officiel Collabora ? (~450 Mo, durée 1 à 3 minutes).',
    '¿Instalar y configurar Collabora Online (CODE) desde el repositorio oficial? (~450 MB, 1–3 minutos).'
  ))) return;
  if (btn) btn.disabled = true;
  showToast('⏳ ' + fwTri('Installing Collabora Online (1–3 min)...', 'Installation de Collabora Online en cours (1 à 3 min)...', 'Instalando Collabora Online (1–3 min)...'), 'ok');
  fwSubmitQuick({ sub_action: 'office_install' });
}
window.offAdmInstall = offAdmInstall;

async function offAdmDiagnose(btnEl) {
  const card = btnEl && btnEl.closest('.sec-card');
  const out = card && card.querySelector('.sec-office-diag-out');
  if (!out) return;
  out.style.display = 'block';
  out.innerHTML = `<small style="color:var(--win-muted)">⏳ ${escHtml(fwTri('Running Office diagnostic...', 'Diagnostic Office en cours...', 'Ejecutando diagnóstico Office...'))}</small>`;
  try {
    const r = await fetch('/api/admin.php?ajax_admin_office_diag=1');
    const j = await r.json();
    if (!j.ok || !j.diag) {
      out.innerHTML = `<small style="color:var(--danger)">${escHtml(j.error || 'Error')}</small>`;
      return;
    }
    const d = j.diag;
    const fmt = (p) => p && p.ok ? `HTTP ${p.status} ${p.reason || ''} (${p.bytes || 0} B)` : `ERR: ${(p && p.error) || 'unreachable'}`;
    const lines = [
      '=== ISRBOX OFFICE (COLLABORA) DIAGNOSTIC ===',
      `${d.installed ? '✅' : '❌'} coolwsd installed: ${d.installed}`,
      `${d.enabled ? '✅' : '❌'} Config enabled: ${d.enabled} (read_only=${d.read_only}, max=${d.max_file_mb}MB)`,
      `${d.coolwsd_active ? '✅' : '❌'} Service coolwsd: ${d.coolwsd_active ? 'Active' : 'Stopped'}`,
      `${d.wopi_active ? '✅' : '❌'} Service isrbox-wopi (127.0.0.1:8090): ${d.wopi_active ? 'Active' : 'Stopped'}`,
      `${d.proxy_configured ? '✅' : '❌'} Apache Collabora Proxy v3: ${d.proxy_configured ? 'OK' : 'Missing'} (vhosts: ${(d.vhosts || []).join(', ')})`,
      `${d.wopi_health?.status === 200 ? '✅' : '❌'} Direct WOPI health (127.0.0.1:8090): ${fmt(d.wopi_health)}`,
      `${d.direct_discovery?.status === 200 ? '✅' : '❌'} Direct coolwsd discovery (127.0.0.1:9980): ${fmt(d.direct_discovery)}`,
      `${d.apache_discovery?.status === 200 ? '✅' : '❌'} Apache HTTPS :${d.web_port} /hosting/discovery: ${fmt(d.apache_discovery)}`,
      `RAM: ${d.ram_avail_mb || 0} MB available / ${d.ram_total_mb || 0} MB total`,
      `apache2ctl configtest: ${d.apache_configtest || '—'}`,
      '',
      '--- journalctl -u isrbox-wopi ---',
      d.wopi_journal || '(empty)',
      '',
      '--- journalctl -u coolwsd ---',
      d.coolwsd_journal || '(empty)',
    ].join('\n');
    out.innerHTML = `
      <div style="border:1px solid var(--win-border);border-radius:8px;padding:10px;background:var(--win-layer)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <strong style="font-size:.82rem">🔍 ${escHtml(fwTri('Office Diagnostic Report', 'Rapport de diagnostic Office', 'Informe de diagnóstico Office'))}</strong>
          <button type="button" class="btn-win sec off-diag-copy" style="padding:3px 8px;font-size:.74rem">📋 ${escHtml(fwTri('Copy report', 'Copier le rapport', 'Copiar informe'))}</button>
        </div>
        <pre style="margin:0;max-height:260px;overflow:auto;font-size:.74rem;line-height:1.45;white-space:pre-wrap;background:var(--input-bg);padding:8px;border-radius:6px;border:1px solid var(--win-border)">${escHtml(lines)}</pre>
      </div>`;
    const cp = out.querySelector('.off-diag-copy');
    if (cp) cp.onclick = () => navigator.clipboard?.writeText(lines).then(() => showToast(fwTri('Report copied!', 'Rapport copié !', '¡Informe copiado!'), 'ok'));
  } catch (e) {
    out.innerHTML = `<small style="color:var(--danger)">${escHtml(String(e))}</small>`;
  }
}
window.offAdmDiagnose = offAdmDiagnose;

function admSwitchVpnSubTab(subTab) {
  const meta = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  if (!meta) return;
  meta.adminActiveTab = 'vpn';
  meta.vpnSubTab = ['quickconnect', 'wg', 'webdav'].includes(subTab) ? subTab : 'quickconnect';
  if (meta._openTrees) meta._openTrees.add('vpn');
  renderAdminHub(meta);
}

function connectCopyText(txt) {
  if (!txt) return;
  navigator.clipboard?.writeText(String(txt)).then(() => {
    showToast(fwTri('Copied to clipboard!', 'Copié !', '¡Copiado!'), 'ok');
  }).catch(() => {});
}

window.admSwitchVpnSubTab = admSwitchVpnSubTab;
window.connectCopyText = connectCopyText;

/* ============================================================================
 * IsrBox QuickConnect — Synology-style 1-Link / 1-QR Remote Access (Zero-Geek)
 * ========================================================================== */

function qcClientDeactivate() {
  const q = fwTri(
    'Disconnect QuickConnect on this LAN server?',
    'Désactiver QuickConnect sur ce serveur LAN ?',
    '¿Desactivar QuickConnect en este servidor LAN?'
  );
  if (!confirm(q)) return;
  fwSubmitQuick({ sub_action: 'qc_client_deactivate' });
}

function qcHubToggle(slug, enable) {
  fwSubmitQuick({ sub_action: 'qc_hub_toggle', qc_slug: slug, qc_enable: enable ? '1' : '0' });
}

function qcHubDelete(slug) {
  const q = fwTri(
    `Delete QuickConnect box "${slug}" and revoke its tunnel?`,
    `Supprimer la box QuickConnect « ${slug} » et révoquer son tunnel ?`,
    `¿Eliminar la box QuickConnect "${slug}" y revocar su túnel?`
  );
  if (!confirm(q)) return;
  fwSubmitQuick({ sub_action: 'qc_hub_del', qc_slug: slug });
}

function qcHubIssueSsl(slug, defaultEmail) {
  const em = prompt(
    fwTri(
      `Enter admin email for Let's Encrypt SSL certificate (${slug}):`,
      `Email admin pour le certificat SSL Let's Encrypt (${slug}) :`,
      `Correo admin para el certificado SSL Let's Encrypt (${slug}):`
    ),
    defaultEmail || ''
  );
  if (!em || !em.trim()) return;
  showToast(fwTri('Requesting Let\'s Encrypt SSL...', 'Demande du certificat Let\'s Encrypt...', 'Solicitando SSL Let\'s Encrypt...'), 'ok');
  fwSubmitQuick({ sub_action: 'qc_hub_ssl', qc_slug: slug, qc_le_email: em.trim() });
}

function qcShowQrModal(title, url, qrDataUri) {
  const old = document.getElementById('qc-qr-modal');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qc-qr-modal';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px';
  wrap.innerHTML = `
    <div style="background:var(--win-surface,#1e293b);color:var(--win-text,#f8fafc);border:1px solid var(--win-border);border-radius:14px;padding:20px;max-width:360px;width:100%;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.45)">
      <div style="font-weight:700;font-size:1rem;margin-bottom:8px">📱 ${escHtml(title)}</div>
      ${qrDataUri ? `<img src="${escHtml(qrDataUri)}" alt="QR" style="width:210px;height:210px;border-radius:12px;background:#fff;padding:8px;margin:8px auto;display:block">` : ''}
      <div style="font-size:.82rem;word-break:break-all;margin:8px 0 14px"><code>${escHtml(url)}</code></div>
      <div style="display:flex;gap:8px;justify-content:center">
        <button type="button" class="btn-win sec" onclick="connectCopyText(${escHtml(JSON.stringify(url))})">📋 ${escHtml(fwTri('Copy URL', 'Copier', 'Copiar'))}</button>
        <button type="button" class="btn-win" onclick="document.getElementById('qc-qr-modal').remove()">OK</button>
      </div>
    </div>`;
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  document.body.appendChild(wrap);
}

function renderQuickConnectSubTab(d) {
  const qc = d.quickconnect || {};
  const cl = qc.client || {};
  const hub = qc.hub || {};
  const secCfg = (d.security && d.security.settings) || {};
  const tls = (d.security && d.security.tls) || {};
  const net = d.network || {};
  const defHost = hub.hub_host || net.public_domain || tls.server_name || window.location.hostname;
  const hostParts = String(defHost || '').split('.');
  const defBaseDom = hub.base_domain || (hostParts.length >= 2 ? hostParts.slice(-2).join('.') : '');
  const createdBox = window._lastQcCreatedBox || null;
  const boxes = Array.isArray(hub.clients) ? hub.clients : [];

  const safeUrl = (u) => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '#';
  const boxRows = boxes.length ? boxes.map(b => `
    <tr>
      <td>
        <strong>${escHtml(b.slug)}</strong>
        ${b.note ? `<small style="color:var(--win-muted);margin-left:6px">(${escHtml(b.note)})</small>` : ''}
        <br><a href="${escHtml(safeUrl(b.public_url))}" target="_blank" rel="noopener noreferrer" style="font-size:.8rem">${escHtml(b.public_url)}</a>
      </td>
      <td>
        ${b.has_letsencrypt
          ? `<span class="sec-pill ok">🔒 Let's Encrypt</span>`
          : `<button type="button" class="btn-win sec" style="padding:3px 8px;font-size:.73rem" onclick="qcHubIssueSsl(${escHtml(JSON.stringify(b.slug))}, ${escHtml(JSON.stringify(secCfg.le_email || ''))})">🔒 ${escHtml(fwTri('Issue SSL', 'Activer SSL', 'Activar SSL'))}</button>`}
      </td>
      <td>
        <span class="sec-pill ${b.enabled ? (b.online ? 'ok' : 'warn') : ''}">
          ${!b.enabled ? escHtml(fwTri('Paused', 'En pause', 'En pausa')) : (b.online ? '● Online' : escHtml(fwTri('Waiting…', 'En attente…', 'Esperando…')))}
        </span><br>
        <small style="color:var(--win-muted)"><code>${escHtml(b.tunnel_ip)}</code> · ↓${smFmtNetBytes(b.rx_bytes)} ↑${smFmtNetBytes(b.tx_bytes)}</small>
      </td>
      <td style="text-align:right">
        <div class="act-row" style="justify-content:flex-end;gap:5px">
          <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.75rem" onclick="connectCopyText(${escHtml(JSON.stringify(b.activation_code))})" title="${escHtml(fwTri('Copy Activation Code', 'Copier le code d\'activation', 'Copiar código'))}">📋 Code</button>
          <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.75rem" onclick="qcShowQrModal(${escHtml(JSON.stringify(b.fqdn))}, ${escHtml(JSON.stringify(b.mobile_url))}, ${escHtml(JSON.stringify(b.qr_data_uri || ''))})">📱 QR</button>
          <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.75rem" onclick="qcHubToggle(${escHtml(JSON.stringify(b.slug))}, ${b.enabled ? 'false' : 'true'})">${b.enabled ? '⏸' : '▶'}</button>
          <button type="button" class="btn-win danger" style="padding:4px 8px;font-size:.75rem" onclick="qcHubDelete(${escHtml(JSON.stringify(b.slug))})">🗑️</button>
        </div>
      </td>
    </tr>
  `).join('') : `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(fwTri('No LAN boxes created yet. Create one above to get an activation code!', 'Aucune box LAN créée. Créez-en une ci-dessus pour obtenir son code d\'activation !', 'Aún no hay cajas LAN creadas.'))}</td></tr>`;

  return `
    <!-- CLIENT SECTION (Home LAN Box: 1 paste, 0 open ports, 0 VPN app on phone!) -->
    ${!hub.enabled ? `
    <div class="sec-fw-banner ${cl.online ? 'is-on' : 'is-off'}" style="margin-bottom:14px">
      <div class="sec-fw-left">
        <div class="sec-fw-icon">⚡</div>
        <div>
          <div class="sec-fw-title-row">
            <h3>${escHtml(fwTri('IsrBox QuickConnect — Direct Phone Access (No VPN App!)', 'IsrBox QuickConnect — Accès téléphone direct (sans appli VPN !)', 'IsrBox QuickConnect — Acceso móvil directo (¡sin app VPN!)'))}</h3>
            <span class="sec-pill ${cl.online ? 'ok' : (cl.enabled ? 'warn' : '')}">
              ${cl.online
                ? '● ' + escHtml(fwTri('Online', 'En ligne', 'En línea'))
                : (cl.enabled ? '⏳ ' + escHtml(fwTri('Connecting…', 'Connexion…', 'Conectando…')) : escHtml(fwTri('Inactive', 'Inactif', 'Inactivo')))}
            </span>
          </div>
          <div class="sec-fw-meta">
            ${cl.enabled
              ? `<span>URL: <strong><a href="${escHtml(safeUrl(cl.public_url))}" target="_blank" rel="noopener noreferrer">${escHtml(cl.public_url)}</a></strong></span>
                 <span>·</span>
                 <span>Hub: <code>${escHtml(cl.hub_host)}</code></span>
                 <span>·</span>
                 <span>↓${smFmtNetBytes(cl.rx_bytes)} ↑${smFmtNetBytes(cl.tx_bytes)}</span>`
              : `<span>${escHtml(fwTri('Access this home LAN IsrBox from any phone with a clean HTTPS link — zero open ports, no fixed IP, no VPN app needed!', 'Accédez à cet IsrBox LAN depuis n\'importe quel téléphone via un simple lien HTTPS — 0 port ouvert sur la box, 0 IP fixe, 0 appli VPN !', 'Accede a este IsrBox LAN desde cualquier teléfono con un simple enlace HTTPS — 0 puertos abiertos, sin IP fija ni app VPN.'))}</span>`}
          </div>
        </div>
      </div>
      <div class="sec-fw-actions">
        ${cl.enabled ? `<button type="button" class="btn-win danger" onclick="qcClientDeactivate()">⏹️ ${escHtml(fwTri('Disconnect', 'Déconnecter', 'Desconectar'))}</button>` : ''}
      </div>
    </div>

    ${cl.enabled ? `
    <div class="sec-card" style="margin-bottom:14px;border-color:rgba(34,197,94,0.45)">
      <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap">
        ${cl.qr_data_uri ? `<div style="text-align:center"><img src="${escHtml(cl.qr_data_uri)}" alt="QR Mobile" style="width:160px;height:160px;border-radius:12px;background:#fff;padding:8px;box-shadow:0 4px 16px rgba(0,0,0,.2)"></div>` : ''}
        <div style="flex:1;min-width:240px">
          <h3 style="margin:0 0 8px">📱 ${escHtml(fwTri('Scan with Your Phone Camera!', 'Scannez avec l\'appareil photo du téléphone !', '¡Escanea con la cámara de tu teléfono!'))}</h3>
          <p style="margin:0 0 10px;font-size:.84rem;color:var(--win-muted)">
            ${escHtml(fwTri('No VPN app required — scan this QR code or open the link below on any iPhone or Android to launch IsrBox Mobile:', 'Aucune appli VPN à installer — scannez ce QR code ou ouvrez le lien ci-dessous sur iPhone ou Android pour lancer IsrBox Mobile :', 'Sin app VPN — escanea este QR o abre el enlace en iPhone o Android:'))}
          </p>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
            <code style="font-size:.95rem;padding:6px 10px">${escHtml(cl.mobile_url || cl.public_url)}</code>
            <button type="button" class="btn-win sec" style="padding:5px 10px;font-size:.78rem" onclick="connectCopyText(${escHtml(JSON.stringify(cl.mobile_url || cl.public_url))})">📋 ${escHtml(fwTri('Copy Link', 'Copier le lien', 'Copiar enlace'))}</button>
          </div>
          <small style="color:var(--win-muted)">🖥️ ${escHtml(fwTri('Desktop URL:', 'Bureau complet :', 'Escritorio:'))} <a href="${escHtml(safeUrl(cl.public_url))}" target="_blank" rel="noopener noreferrer">${escHtml(cl.public_url)}</a></small>
        </div>
      </div>
    </div>` : `
    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>🏠 ${escHtml(fwTri('Link This Home LAN Server (1-Step Activation)', 'Relier ce serveur LAN (Activation en 1 clic)', 'Enlazar este servidor LAN (Activación en 1 clic)'))}</h3>
      </div>
      <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:10px">
        <input type="hidden" name="sub_action" value="qc_client_activate">
        <label class="sec-field">
          <span>${escHtml(fwTri('Paste your QuickConnect Activation Code (ISRBOX-QC-...)', 'Collez votre code d\'activation QuickConnect (ISRBOX-QC-...)', 'Pega tu código de activación QuickConnect (ISRBOX-QC-...)'))}</span>
          <textarea name="qc_code" rows="2" placeholder="ISRBOX-QC-eyJ2IjoxLCJzbHVnIjoi..." required style="font-family:ui-monospace,monospace;font-size:.82rem"></textarea>
        </label>
        <div class="act-row" style="justify-content:flex-end">
          <button type="submit" class="btn-win">⚡ ${escHtml(fwTri('Activate QuickConnect', 'Activer QuickConnect', 'Activar QuickConnect'))}</button>
        </div>
      </form>
    </div>`}` : ''}

    <!-- HUB SECTION (Public VPS e.g. sr7.isrbox.com hosting *.isrbox.com for home boxes) -->
    ${!cl.enabled ? `
    <div class="sec-card" style="margin-bottom:14px">
      <details ${hub.enabled ? 'open' : ''} class="sec-details" style="margin:0;border:none;background:transparent;padding:0">
        <summary style="padding:2px 0">
          <span style="font-size:.96rem;font-weight:700">🌐 ${escHtml(fwTri('QuickConnect Hub Server (Host *.domain.com on this Public VPS)', 'Serveur Hub QuickConnect (Héberger *.isrbox.com sur ce serveur public)', 'Servidor Hub QuickConnect (Alojar *.dominio.com en este VPS)'))}</span>
          <span class="sec-pill ${hub.active ? 'ok' : ''}">${hub.active ? `● ACTIVE · ${hub.online_count || 0}/${boxes.length} online` : escHtml(fwTri('Setup Hub ▾', 'Configurer le Hub ▾', 'Configurar Hub ▾'))}</span>
        </summary>
        <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--win-border)">
          <p style="margin:0 0 10px;font-size:.82rem;color:var(--win-muted)">
            ${escHtml(fwTri(
              'DNS prerequisite: create a wildcard A record *.yourdomain.com pointing to this server\'s public IP (or individual A records per box).',
              'Prérequis DNS : ajoutez 1 enregistrement DNS wildcard *.isrbox.com pointant vers l\'IP publique de ce serveur (ou 1 enregistrement A par box).',
              'Requisito DNS: crea un registro A wildcard *.tudominio.com apuntando a la IP pública de este servidor.'
            ))}
          </p>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:10px">
            <input type="hidden" name="sub_action" value="qc_hub_setup">
            <div class="sec-num-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
              <label class="sec-field">
                <span>${escHtml(fwTri('Base Domain (e.g. isrbox.com)', 'Domaine racine (ex: isrbox.com)', 'Dominio raíz (ej: isrbox.com)'))}</span>
                <input type="text" name="qc_base_domain" value="${escHtml(defBaseDom)}" placeholder="isrbox.com" required>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('Public Hub Host', 'Hôte public du Hub', 'Host público del Hub'))}</span>
                <input type="text" name="qc_hub_host" value="${escHtml(defHost)}" placeholder="sr7.isrbox.com" required>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('HTTPS Port (443 recommended)', 'Port HTTPS (443 conseillé)', 'Puerto HTTPS (443 rec.)'))}</span>
                <input type="number" name="qc_https_port" min="1" max="65535" value="${Number(hub.https_port || 443)}" required>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('Tunnel UDP Port', 'Port UDP tunnel', 'Puerto UDP túnel'))}</span>
                <input type="number" name="qc_wg_port" min="1" max="65535" value="${Number(hub.wg_port || 51821)}" required>
              </label>
              <label class="sec-field">
                <span>${escHtml(fwTri('Bandwidth Cap (Mbps, 0 = ∞)', 'Limite débit (Mbps, 0 = ∞)', 'Límite ancho banda (Mbps)'))}</span>
                <input type="number" name="qc_rate_limit" min="0" max="10000" value="${Number(hub.rate_limit_mbps || 0)}">
              </label>
            </div>
            <div class="act-row" style="justify-content:flex-end">
              <button type="submit" class="btn-win">🚀 ${escHtml(hub.enabled ? fwTri('Save Hub Settings', 'Enregistrer le Hub', 'Guardar Hub') : fwTri('Enable QuickConnect Hub', 'Activer le Hub QuickConnect', 'Activar Hub QuickConnect'))}</button>
            </div>
          </form>
        </div>
      </details>
    </div>

    ${hub.enabled ? `
    ${createdBox && createdBox.activation_code ? `
    <div class="sec-card" style="margin-bottom:14px;border-color:rgba(34,197,94,0.5)">
      <div class="sec-card-head">
        <h3>🎉 ${escHtml(fwTri('Activation Code Ready for', 'Code d\'activation prêt pour', 'Código de activación listo para'))} <code>${escHtml(createdBox.fqdn)}</code></h3>
        <button type="button" class="btn-win" style="padding:4px 10px;font-size:.76rem" onclick="connectCopyText(${escHtml(JSON.stringify(createdBox.activation_code))})">📋 ${escHtml(fwTri('Copy Activation Code', 'Copier le code', 'Copiar código'))}</button>
      </div>
      <div style="font-size:.82rem;word-break:break-all;padding:8px 10px;border-radius:8px;background:var(--win-layer);border:1px solid var(--win-border);font-family:ui-monospace,monospace">
        ${escHtml(createdBox.activation_code)}
      </div>
      <small style="display:block;margin-top:6px;color:var(--win-muted)">
        ${escHtml(fwTri('Send this code to the LAN IsrBox admin → Admin → VPN → QuickConnect → Paste & Activate!', 'Collez ce code dans l\'IsrBox LAN (Admin → VPN → QuickConnect) → Activer !', 'Pega este código en el IsrBox LAN (Admin → VPN → QuickConnect) → ¡Activar!'))}
      </small>
    </div>` : ''}

    <div class="sec-card" style="margin-bottom:14px">
      <div class="sec-card-head">
        <h3>➕ ${escHtml(fwTri('Create a New LAN Box Access', 'Créer un nouvel accès Box LAN', 'Crear nuevo acceso Box LAN'))}</h3>
        <span class="sec-pill">*.${escHtml(hub.base_domain)}</span>
      </div>
      <form onsubmit="handleAdminForm(event, this)" class="act-stack" style="gap:10px">
        <input type="hidden" name="sub_action" value="qc_hub_add">
        <div class="sec-num-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
          <label class="sec-field">
            <span>${escHtml(fwTri('Box Subdomain (e.g. home1)', 'Nom de la Box (ex: maison1)', 'Subdominio Box (ej: casa1)'))}</span>
            <input type="text" name="qc_slug" placeholder="maison1" pattern="[a-zA-Z0-9][a-zA-Z0-9-]{0,31}" required>
          </label>
          <label class="sec-field">
            <span>${escHtml(fwTri('LAN Box HTTPS Port', 'Port HTTPS de la box LAN', 'Puerto HTTPS caja LAN'))}</span>
            <input type="number" name="qc_local_port" min="1" max="65535" value="8088" required>
          </label>
          <label class="sec-field">
            <span>${escHtml(fwTri('Label / Owner (optional)', 'Libellé / Propriétaire (optionnel)', 'Etiqueta / Dueño (opcional)'))}</span>
            <input type="text" name="qc_note" placeholder="Famille / Client">
          </label>
        </div>
        <div class="act-row" style="justify-content:flex-end">
          <button type="submit" class="btn-win">⚡ ${escHtml(fwTri('Create Box & Generate Code', 'Créer la Box & Générer le code', 'Crear Box y Generar código'))}</button>
        </div>
      </form>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>📡 ${escHtml(fwTri('Connected QuickConnect Boxes', 'Box QuickConnect enregistrées', 'Cajas QuickConnect registradas'))} <span class="sec-pill">${boxes.length}</span></h2>
      </div>
      <table class="win-table">
        <thead>
          <tr>
            <th>${escHtml(fwTri('Box / Public URL', 'Box / Adresse publique', 'Box / URL pública'))}</th>
            <th>SSL</th>
            <th>${escHtml(fwTri('Status / Traffic', 'Statut / Trafic', 'Estado / Tráfico'))}</th>
            <th style="text-align:right">Action</th>
          </tr>
        </thead>
        <tbody>${boxRows}</tbody>
      </table>
    </div>` : ''}` : ''}`;
}

window.qcClientDeactivate = qcClientDeactivate;
window.qcHubToggle = qcHubToggle;
window.qcHubDelete = qcHubDelete;
window.qcHubIssueSsl = qcHubIssueSsl;
window.qcShowQrModal = qcShowQrModal;

/* ═══════════════════════════════════════════════════════════════════════════
   ADMIN APP STORE (2-TIER CATALOG + SERVER MODULES + GROUP/USER ACLs)
   ═══════════════════════════════════════════════════════════════════════════ */
window.__admStoreCat = 'all';
window.__admStoreQuery = '';
window.__admStoreOpenAcl = {};

function _admStoreLoc(obj, fallback) {
  if (!obj || typeof obj !== 'object') return fallback || '';
  const l = (typeof currentLang !== 'undefined' ? currentLang : 'fr');
  return obj[l] || obj.fr || obj.en || fallback || '';
}

function _admStoreRerender() {
  for (const m of windowsRegistry.values()) {
    if (m.type === 'admin' && typeof renderAdminHub === 'function') {
      renderAdminHub(m);
    }
  }
}

async function admStorePost(payload, busyMsg = null) {
  if (busyMsg && typeof showToast === 'function') showToast(busyMsg, 'ok');
  const fd = new FormData();
  fd.append('action', 'ajax_admin');
  fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
  for (const [k, v] of Object.entries(payload)) {
    fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''));
  }
  try {
    const resp = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const res = await resp.json();
    if (res && res.ok) {
      if (res.status && typeof res.status === 'object') {
        adminStatusData = res.status;
      }
      _admStoreRerender();
      if (typeof window.refreshUserAppStore === 'function') {
        window.refreshUserAppStore();
      }
      if (typeof showToast === 'function' && res.message) showToast(res.message, 'ok');
    } else if (typeof showToast === 'function') {
      showToast((res && (res.error || res.message)) || fwTri('App Store update failed.', 'Erreur App Store.', 'Error en App Store.'), 'err');
    }
    return res;
  } catch (e) {
    if (typeof showToast === 'function') showToast(String(e.message || e), 'err');
    return null;
  }
}

function admStoreQuickToggle(appId, field, checked) {
  const payload = { sub_action: 'store_admin_save', app_id: appId };
  payload[field] = checked ? '1' : '0';
  admStorePost(payload);
}

function admStoreBulk(preset) {
  if (preset === 'disable_games' && !confirm(fwTri('Disable all games for every user?', 'Désactiver tous les jeux pour tous les utilisateurs ?', '¿Desactivar todos los juegos?'))) {
    return;
  }
  admStorePost({ sub_action: 'store_admin_bulk', preset });
}

function admStoreInstallModule(appId, modKey, btnEl) {
  if (!confirm(fwTri(
    `Install the Linux server module "${modKey}" now? This may take 1 to 4 minutes.`,
    `Installer le module serveur Linux « ${modKey} » maintenant ? Cela peut prendre 1 à 4 minutes.`,
    `¿Instalar el módulo Linux "${modKey}" ahora? Puede tardar de 1 a 4 minutos.`
  ))) return;
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ ' + fwTri('Installing…', 'Installation…', 'Instalando…');
  }
  admStorePost(
    { sub_action: 'store_admin_install', app_id: appId, module: modKey },
    '⏳ ' + fwTri(`Installing ${modKey}…`, `Installation de ${modKey} en cours…`, `Instalando ${modKey}…`)
  );
}

function admStoreFilterCat(cat) {
  window.__admStoreCat = cat || 'all';
  _admStoreRerender();
}

function admStoreSearchInput(val) {
  window.__admStoreQuery = String(val || '');
  const box = document.querySelector('.admin-content-box');
  if (!box) return;
  const q = window.__admStoreQuery.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  box.querySelectorAll('.adm-store-card').forEach(card => {
    const hay = String(card.dataset.hay || '');
    card.style.display = (!q || hay.includes(q)) ? '' : 'none';
  });
}

function admStoreToggleAclDrawer(appId) {
  window.__admStoreOpenAcl[appId] = !window.__admStoreOpenAcl[appId];
  _admStoreRerender();
}

function admStoreOnAclModeChange(appId, mode) {
  const drawer = document.getElementById('adm-store-acl-' + appId);
  if (!drawer) return;
  const lists = drawer.querySelector('.adm-store-acl-lists');
  const hint = drawer.querySelector('.adm-store-acl-hint');
  if (lists) lists.style.display = (mode === 'all') ? 'none' : '';
  if (hint) {
    if (mode === 'allow') {
      hint.textContent = fwTri(
        'Only checked groups or users can see & use this app (Admins always keep access).',
        'Seuls les groupes ou utilisateurs cochés voient et utilisent cette app (les admins gardent toujours l\'accès).',
        'Solo los grupos o usuarios marcados ven y usan esta app (los admins mantienen acceso).'
      );
    } else if (mode === 'deny') {
      hint.textContent = fwTri(
        'Everyone can use this app EXCEPT the checked groups or users.',
        'Tout le monde peut utiliser cette app SAUF les groupes ou utilisateurs cochés.',
        'Todos pueden usar esta app EXCEPTO los grupos o usuarios marcados.'
      );
    } else {
      hint.textContent = fwTri(
        'All accounts on this server can add and use this application.',
        'Tous les comptes du serveur peuvent ajouter et utiliser cette application.',
        'Todas las cuentas del servidor pueden añadir y usar esta aplicación.'
      );
    }
  }
}

function admStoreSaveAcl(appId) {
  const drawer = document.getElementById('adm-store-acl-' + appId);
  if (!drawer) return;
  const modeSel = drawer.querySelector('select[name="access_mode"]');
  const mode = modeSel ? modeSel.value : 'all';
  const checkedGroups = Array.from(drawer.querySelectorAll('input[name="acl_group"]:checked')).map(i => i.value);
  const checkedUsers = Array.from(drawer.querySelectorAll('input[name="acl_user"]:checked')).map(i => i.value);

  const payload = {
    sub_action: 'store_admin_save',
    app_id: appId,
    access_mode: mode,
    allowed_groups: mode === 'allow' ? checkedGroups : [],
    allowed_users: mode === 'allow' ? checkedUsers : [],
    denied_groups: mode === 'deny' ? checkedGroups : [],
    denied_users: mode === 'deny' ? checkedUsers : [],
  };
  admStorePost(payload);
}

function renderAdminStoreTab(d, meta) {
  const st = d.app_store || null;
  if (!st || !Array.isArray(st.apps)) {
    return `<div class="card"><div class="card-header"><h2>🏪 App Store</h2></div>
      <p style="opacity:.75;margin:12px 0">⏳ ${escHtml(fwTri('Loading App Store catalog…', 'Chargement du catalogue App Store…', 'Cargando catálogo App Store…'))}</p></div>`;
  }

  const apps = st.apps;
  const users = Array.isArray(d.users) ? d.users : [];
  const groups = Array.isArray(d.groups) ? d.groups : [];
  const enabledCnt = apps.filter(a => a.enabled).length;
  const pinnedDefCnt = apps.filter(a => a.enabled && a.default_pinned).length;
  const restrictedCnt = apps.filter(a => a.access_mode && a.access_mode !== 'all').length;

  const activeCat = window.__admStoreCat || 'all';
  const cats = [
    { id: 'all',        ico: '✨', lbl: fwTri('All', 'Tout', 'Todo'), cnt: apps.length },
    { id: 'office',     ico: '📄', lbl: fwTri('Office', 'Bureautique', 'Ofimática'), cnt: apps.filter(a => a.category === 'office').length },
    { id: 'media',      ico: '🖼️', lbl: fwTri('Media', 'Médias', 'Multimedia'), cnt: apps.filter(a => a.category === 'media').length },
    { id: 'tools',      ico: '🧰', lbl: fwTri('Utilities', 'Utilitaires', 'Utilidades'), cnt: apps.filter(a => a.category === 'tools').length },
    { id: 'games',      ico: '🎮', lbl: fwTri('Games', 'Jeux', 'Juegos'), cnt: apps.filter(a => a.category === 'games').length },
    { id: 'restricted', ico: '🔒', lbl: fwTri('Restricted', 'Restreintes', 'Restringidas'), cnt: restrictedCnt },
  ];

  const catLabels = {
    office: fwTri('Office', 'Bureautique', 'Ofimática'),
    media:  fwTri('Media', 'Média', 'Multimedia'),
    tools:  fwTri('Utility', 'Utilitaire', 'Utilidad'),
    games:  fwTri('Game', 'Jeu', 'Juego'),
  };

  const filtered = apps.filter(a => {
    if (activeCat === 'restricted') return a.access_mode && a.access_mode !== 'all';
    if (activeCat !== 'all' && a.category !== activeCat) return false;
    return true;
  });

  const qNorm = String(window.__admStoreQuery || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

  const cardsHtml = filtered.map(a => {
    const name = _admStoreLoc(a.name, a.id);
    const desc = _admStoreLoc(a.desc, '');
    const icoHtml = window.IsrIcons ? window.IsrIcons.app(a.icon || a.id, 'lg') : escHtml(a.emoji || '📦');
    const am = a.access_mode || 'all';
    const selGroups = new Set(am === 'allow' ? (a.allowed_groups || []) : (am === 'deny' ? (a.denied_groups || []) : []));
    const selUsers = new Set(am === 'allow' ? (a.allowed_users || []) : (am === 'deny' ? (a.denied_users || []) : []));
    const drawerOpen = !!window.__admStoreOpenAcl[a.id];

    let aclPill = `<span class="adm-store-acl-pill is-all">🌍 ${escHtml(fwTri('Everyone', 'Tous', 'Todos'))}</span>`;
    if (am === 'allow') {
      aclPill = `<span class="adm-store-acl-pill is-allow">✅ ${escHtml(fwTri('Allowlist', 'Autorisés', 'Permitidos'))} (${selGroups.size}g · ${selUsers.size}u)</span>`;
    } else if (am === 'deny') {
      aclPill = `<span class="adm-store-acl-pill is-deny">🚫 ${escHtml(fwTri('Denylist', 'Exclus', 'Excluidos'))} (${selGroups.size}g · ${selUsers.size}u)</span>`;
    }

    let modBadge = '';
    if (a.server_module) {
      if (a.module_installed) {
        modBadge = `<span class="adm-store-mod-pill ok">✓ ${escHtml(fwTri('Server module ready', 'Module Linux prêt', 'Módulo Linux listo'))} (${escHtml(a.server_module)})</span>`;
      } else {
        modBadge = `<button type="button" class="btn-win sm" onclick="admStoreInstallModule('${escHtml(a.id)}','${escHtml(a.server_module)}',this)">⬇️ ${escHtml(fwTri('Install module', 'Installer module', 'Instalar módulo'))} (${escHtml(a.server_module)})</button>`;
      }
    }

    const hay = (name + ' ' + desc + ' ' + a.id + ' ' + a.category).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const hideBySearch = qNorm && !hay.includes(qNorm) ? ' style="display:none"' : '';

    const groupChecks = groups.length
      ? groups.map(g => {
          const gn = g.name || '';
          const chk = selGroups.has(gn) ? 'checked' : '';
          return `<label class="adm-acl-chk"><input type="checkbox" name="acl_group" value="${escHtml(gn)}" ${chk}><span>👥 ${escHtml(gn)}</span></label>`;
        }).join('')
      : `<span class="adm-acl-empty">${escHtml(fwTri('No groups yet.', 'Aucun groupe.', 'Sin grupos.'))}</span>`;

    const userChecks = users.length
      ? users.map(u => {
          const un = u.name || '';
          const chk = selUsers.has(un) ? 'checked' : '';
          return `<label class="adm-acl-chk"><input type="checkbox" name="acl_user" value="${escHtml(un)}" ${chk}><span>👤 ${escHtml(un)}</span></label>`;
        }).join('')
      : `<span class="adm-acl-empty">${escHtml(fwTri('No users.', 'Aucun utilisateur.', 'Sin usuarios.'))}</span>`;

    const aclHint = am === 'allow'
      ? fwTri('Only checked groups or users can see & use this app (Admins always keep access).', 'Seuls les groupes ou utilisateurs cochés voient et utilisent cette app (les admins gardent toujours l\'accès).', 'Solo los grupos o usuarios marcados ven y usan esta app (los admins mantienen acceso).')
      : (am === 'deny'
        ? fwTri('Everyone can use this app EXCEPT the checked groups or users.', 'Tout le monde peut utiliser cette app SAUF les groupes ou utilisateurs cochés.', 'Todos pueden usar esta app EXCEPTO los grupos o usuarios marcados.')
        : fwTri('All accounts on this server can add and use this application.', 'Tous les comptes du serveur peuvent ajouter et utiliser cette application.', 'Todas las cuentas del servidor pueden añadir y usar esta aplicación.'));

    return `
      <div class="adm-store-card ${a.enabled ? 'is-enabled' : 'is-disabled'}" data-hay="${escHtml(hay)}"${hideBySearch}>
        <div class="adm-store-card-head">
          <div class="adm-store-card-ico">${icoHtml}</div>
          <div class="adm-store-card-info">
            <div class="adm-store-card-title">
              <h4>${escHtml(name)}</h4>
              <span class="adm-store-cat-tag">${escHtml(catLabels[a.category] || a.category)}</span>
            </div>
            <p>${escHtml(desc)}</p>
          </div>
        </div>

        <div class="adm-store-card-controls">
          <label class="adm-store-switch">
            <input type="checkbox" ${a.enabled ? 'checked' : ''} onchange="admStoreQuickToggle('${escHtml(a.id)}','enabled',this.checked)">
            <span>${escHtml(fwTri('Enabled on server', 'Activée sur le serveur', 'Activada en servidor'))}</span>
          </label>
          <label class="adm-store-switch ${!a.enabled ? 'is-muted' : ''}">
            <input type="checkbox" ${a.default_pinned ? 'checked' : ''} ${!a.enabled ? 'disabled' : ''} onchange="admStoreQuickToggle('${escHtml(a.id)}','default_pinned',this.checked)">
            <span>${escHtml(fwTri('Pinned by default', 'Sur le bureau par défaut', 'Fija por defecto'))}</span>
          </label>
        </div>

        <div class="adm-store-card-foot">
          <div class="adm-store-card-pills">
            ${aclPill}
            ${modBadge}
          </div>
          <button type="button" class="btn-win sec sm" onclick="admStoreToggleAclDrawer('${escHtml(a.id)}')">
            👥 ${escHtml(fwTri('Permissions', 'Permissions', 'Permisos'))} ${drawerOpen ? '▴' : '▾'}
          </button>
        </div>

        ${drawerOpen ? `
        <div class="adm-store-acl" id="adm-store-acl-${escHtml(a.id)}">
          <div class="adm-store-acl-row">
            <label><strong>${escHtml(fwTri('Access policy:', 'Politique d\'accès :', 'Política de acceso:'))}</strong></label>
            <select name="access_mode" onchange="admStoreOnAclModeChange('${escHtml(a.id)}', this.value)">
              <option value="all" ${am === 'all' ? 'selected' : ''}>🌍 ${escHtml(fwTri('All users', 'Tous les utilisateurs', 'Todos los usuarios'))}</option>
              <option value="allow" ${am === 'allow' ? 'selected' : ''}>✅ ${escHtml(fwTri('Allow only selected groups / users', 'Autoriser uniquement les groupes / utilisateurs cochés', 'Permitir solo grupos / usuarios seleccionados'))}</option>
              <option value="deny" ${am === 'deny' ? 'selected' : ''}>🚫 ${escHtml(fwTri('Block selected groups / users', 'Bloquer les groupes / utilisateurs cochés', 'Bloquear grupos / usuarios seleccionados'))}</option>
            </select>
          </div>
          <div class="adm-store-acl-hint">${escHtml(aclHint)}</div>
          <div class="adm-store-acl-lists" ${am === 'all' ? 'style="display:none"' : ''}>
            <div class="adm-acl-col">
              <div class="adm-acl-col-title">👥 ${escHtml(fwTri('Groups', 'Groupes', 'Grupos'))}</div>
              <div class="adm-acl-grid">${groupChecks}</div>
            </div>
            <div class="adm-acl-col">
              <div class="adm-acl-col-title">👤 ${escHtml(fwTri('Users', 'Utilisateurs', 'Usuarios'))}</div>
              <div class="adm-acl-grid">${userChecks}</div>
            </div>
          </div>
          <div class="adm-store-acl-actions">
            <button type="button" class="btn-win sm" onclick="admStoreSaveAcl('${escHtml(a.id)}')">💾 ${escHtml(fwTri('Save permissions', 'Enregistrer les droits', 'Guardar permisos'))}</button>
            <button type="button" class="btn-win sec sm" onclick="admStoreToggleAclDrawer('${escHtml(a.id)}')">${escHtml(fwTri('Close', 'Fermer', 'Cerrar'))}</button>
          </div>
        </div>` : ''}
      </div>
    `;
  }).join('');

  return `
    <div class="adm-store-kpis">
      <div class="adm-store-kpi-card">
        <span class="kpi-val">${enabledCnt} / ${apps.length}</span>
        <span class="kpi-lbl">${escHtml(fwTri('Enabled on server', 'Apps actives sur le serveur', 'Apps activas en servidor'))}</span>
      </div>
      <div class="adm-store-kpi-card">
        <span class="kpi-val">${pinnedDefCnt}</span>
        <span class="kpi-lbl">${escHtml(fwTri('Pinned by default', 'Épinglées par défaut', 'Fijas por defecto'))}</span>
      </div>
      <div class="adm-store-kpi-card">
        <span class="kpi-val">${restrictedCnt}</span>
        <span class="kpi-lbl">${escHtml(fwTri('Custom ACL rules', 'Avec droits personnalisés', 'Con reglas de acceso'))}</span>
      </div>
      <div class="adm-store-kpi-card is-action">
        <button type="button" class="btn-win" onclick="if(typeof openAppStoreWindow==='function') openAppStoreWindow()">🏪 ${escHtml(fwTri('Open User Store', 'Voir le Store utilisateur', 'Abrir Store usuario'))}</button>
        <small>${escHtml(fwTri('Core apps (Explorer, Store, Settings) are always available.', 'Explorateur, Store et Paramètres restent toujours actifs.', 'Explorador, Store y Ajustes siempre están activos.'))}</small>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>⚡ ${escHtml(fwTri('Quick Presets', 'Préréglages rapides', 'Ajustes rápidos'))}</h2>
      </div>
      <div class="adm-store-presets">
        <button type="button" class="btn-win sec sm" onclick="admStoreBulk('enable_all')">✅ ${escHtml(fwTri('Enable all apps', 'Tout activer', 'Activar todo'))}</button>
        <button type="button" class="btn-win sec sm" onclick="admStoreBulk('pin_all_default')">📌 ${escHtml(fwTri('Pin all by default', 'Tout sur le bureau par défaut', 'Fijar todo por defecto'))}</button>
        <button type="button" class="btn-win sec sm" onclick="admStoreBulk('minimal_default')">🧹 ${escHtml(fwTri('Minimal desktop for new users', 'Bureau minimaliste (nouveaux comptes)', 'Escritorio mínimo (nuevos)'))}</button>
        <button type="button" class="btn-win sec sm" onclick="admStoreBulk('disable_games')">🚫 ${escHtml(fwTri('Disable games', 'Désactiver les jeux', 'Desactivar juegos'))}</button>
        <button type="button" class="btn-win sec sm" onclick="admStoreBulk('enable_games')">🎮 ${escHtml(fwTri('Enable games', 'Activer les jeux', 'Activar juegos'))}</button>
      </div>
    </div>

    <div class="card">
      <div class="card-header adm-store-catalog-hdr">
        <h2>🏪 ${escHtml(fwTri('Server Application Catalog', 'Catalogue des applications du serveur', 'Catálogo de aplicaciones del servidor'))}</h2>
        <input type="search" class="adm-store-search" value="${escHtml(window.__admStoreQuery || '')}" oninput="admStoreSearchInput(this.value)" placeholder="${escHtml(fwTri('Filter apps…', 'Filtrer une app…', 'Filtrar apps…'))}" autocomplete="off">
      </div>
      <div class="adm-store-cats">
        ${cats.map(c => `
          <button type="button" class="adm-store-cat-pill ${activeCat === c.id ? 'active' : ''}" onclick="admStoreFilterCat('${c.id}')">
            <span>${c.ico}</span><span>${escHtml(c.lbl)}</span><span class="cnt">${c.cnt}</span>
          </button>`).join('')}
      </div>
      <div class="adm-store-grid">
        ${cardsHtml || `<p style="opacity:.7;padding:12px">${escHtml(fwTri('No apps in this category.', 'Aucune application dans cette catégorie.', 'Sin aplicaciones en esta categoría.'))}</p>`}
      </div>
    </div>
  `;
}

window.admStoreQuickToggle = admStoreQuickToggle;
window.admStoreBulk = admStoreBulk;
window.admStoreInstallModule = admStoreInstallModule;
window.admStoreFilterCat = admStoreFilterCat;
window.admStoreSearchInput = admStoreSearchInput;
window.admStoreToggleAclDrawer = admStoreToggleAclDrawer;
window.admStoreOnAclModeChange = admStoreOnAclModeChange;
window.admStoreSaveAcl = admStoreSaveAcl;

/* ═══════════════════════════════════════════════════════════════════════════
   ADMIN LOCAL AI PANEL (OLLAMA CPU-READY + MODELS + LIVE PULL PROGRESS)
   ═══════════════════════════════════════════════════════════════════════════ */
window.__admAiPullTimer = null;
window.__admAiSubTab = 'engine'; // 'engine' | 'tasks' | 'reports'
window.__admAiEditTask = null;

function _admAiStopPullPoll() {
  if (window.__admAiPullTimer) {
    clearInterval(window.__admAiPullTimer);
    window.__admAiPullTimer = null;
  }
}

function _admAiHasActiveBgWork(aiObj) {
  if (!aiObj) return false;
  if (aiObj.pull && aiObj.pull.running) return true;
  if (Array.isArray(aiObj.admin_tasks) && aiObj.admin_tasks.some(t => t.last_status === 'running')) return true;
  return false;
}

function _admAiEnsurePullPoll() {
  if (window.__admAiPullTimer) return;
  window.__admAiPullTimer = setInterval(async () => {
    const hasOpenAiTab = Array.from(windowsRegistry.values()).some(m => m.type === 'admin' && m.adminActiveTab === 'ai');
    if (!hasOpenAiTab) { _admAiStopPullPoll(); return; }
    try {
      const fd = new FormData();
      fd.append('action', 'ajax_admin');
      fd.append('sub_action', 'ai_pull_status');
      fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
      const resp = await fetch('/api/admin.php', { method: 'POST', body: fd });
      const res = await resp.json();
      if (res && res.ok) {
        if (!adminStatusData || typeof adminStatusData !== 'object') adminStatusData = {};
        adminStatusData.ai = res;
        _admStoreRerender();
        if (!_admAiHasActiveBgWork(res)) {
          _admAiStopPullPoll();
          if (typeof window.refreshUserAppStore === 'function') window.refreshUserAppStore();
        }
      }
    } catch (e) {}
  }, 2500);
}

async function admAiPost(payload, busyMsg = null) {
  const res = await admStorePost(payload, busyMsg);
  if (res && res.ok && ['ai_pull', 'ai_install', 'ai_task_run'].includes(payload.sub_action)) {
    _admAiEnsurePullPoll();
  }
  return res;
}

function admAiSetSubTab(sub) {
  const s = ['engine', 'tasks', 'reports'].includes(sub) ? sub : 'engine';
  window.__admAiSubTab = s;
  if (typeof admNavTo === 'function') {
    admNavTo('ai', s);
  } else {
    _admStoreRerender();
  }
}

function admAiInstall(btnEl) {
  if (!confirm(fwTri(
    'Install Ollama locally (bound to 127.0.0.1:11434) and download the recommended CPU model?',
    'Installer Ollama localement (verrouillé sur 127.0.0.1:11434) et télécharger le modèle CPU recommandé ?',
    '¿Instalar Ollama localmente (127.0.0.1:11434) y descargar el modelo CPU recomendado?'
  ))) return;
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '⏳ ' + fwTri('Installing Ollama…', 'Installation d\'Ollama…', 'Instalando Ollama…');
  }
  admAiPost(
    { sub_action: 'ai_install' },
    '⏳ ' + fwTri('Installing local Ollama engine…', 'Installation du moteur IA local Ollama en cours…', 'Instalando motor IA Ollama…')
  );
}

function admAiService(act) {
  admAiPost({ sub_action: act === 'start' ? 'ai_start' : 'ai_stop' });
}

function admAiPullModel(modelId) {
  const m = String(modelId || '').trim();
  if (!m) return;
  admAiPost(
    { sub_action: 'ai_pull', model: m },
    '⬇️ ' + fwTri(`Downloading ${m}…`, `Téléchargement de ${m} lancé…`, `Descargando ${m}…`)
  );
}

function admAiPullCustom(formEl) {
  const inp = formEl?.querySelector('input[name="custom_model"]');
  const m = inp ? inp.value.trim() : '';
  if (!m) return;
  admAiPullModel(m);
}

function admAiDeleteModel(modelId) {
  if (!confirm(fwTri(`Delete model "${modelId}" from disk?`, `Supprimer le modèle « ${modelId} » du disque ?`, `¿Eliminar el modelo "${modelId}"?`))) return;
  admAiPost({ sub_action: 'ai_delete_model', model: modelId });
}

function admAiSaveConfig(formEl) {
  if (!formEl) return;
  const payload = {
    sub_action: 'ai_save',
    enabled: formEl.querySelector('[name="enabled"]')?.checked ? '1' : '0',
    mode: formEl.querySelector('[name="mode"]')?.value || 'local',
    remote_url: formEl.querySelector('[name="remote_url"]')?.value || '',
    default_model: formEl.querySelector('[name="default_model"]')?.value || '',
    cpu_threads: formEl.querySelector('[name="cpu_threads"]')?.value || '0',
    max_tokens: formEl.querySelector('[name="max_tokens"]')?.value || '1024',
    context_chars: formEl.querySelector('[name="context_chars"]')?.value || '12000',
    temperature: formEl.querySelector('[name="temperature"]')?.value || '0.4',
    system_prompt: formEl.querySelector('[name="system_prompt"]')?.value || '',
  };
  admAiPost(payload);
}

function admAiOnModeChange(sel) {
  const row = sel?.closest('form')?.querySelector('.adm-ai-remote-row');
  if (row) row.style.display = sel.value === 'remote' ? '' : 'none';
}

/* ── Admin AI Scheduled Tasks & Reports Handlers ─────────────────────────── */
function admAiAddPresetTask(taskType) {
  const ai = adminStatusData?.ai || {};
  const presets = Array.isArray(ai.task_presets) ? ai.task_presets : [];
  const pr = presets.find(p => p.task_type === taskType);
  if (!pr) return;
  if (taskType === 'custom_admin') {
    window.__admAiEditTask = {
      id: '',
      name: _admStoreLoc(pr.name, 'Tâche Admin IA'),
      task_type: 'custom_admin',
      enabled: true,
      schedule_kind: pr.default_schedule || 'daily',
      schedule_time: pr.default_time || '08:30',
      schedule_dow: 0,
      model: '',
      custom_prompt: '',
      threshold_disk_pct: 85,
      save_to_home: true,
      save_owner: typeof CUR_USER !== 'undefined' ? CUR_USER : '',
    };
    _admStoreRerender();
    return;
  }
  admAiPost({
    sub_action: 'ai_task_save',
    name: _admStoreLoc(pr.name, taskType),
    task_type: taskType,
    enabled: '1',
    schedule_kind: pr.default_schedule || 'daily',
    schedule_time: pr.default_time || '07:30',
    schedule_dow: '0',
    threshold_disk_pct: '85',
    save_to_home: '1',
    save_owner: typeof CUR_USER !== 'undefined' ? CUR_USER : '',
  });
}

function admAiEditTask(taskId) {
  const tasks = adminStatusData?.ai?.admin_tasks || [];
  const found = tasks.find(t => t.id === taskId);
  window.__admAiEditTask = found ? { ...found } : {
    id: '',
    name: fwTri('Server Health Briefing', 'Briefing santé serveur', 'Resumen del servidor'),
    task_type: 'server_briefing',
    enabled: true,
    schedule_kind: 'daily',
    schedule_time: '07:30',
    schedule_dow: 0,
    model: '',
    custom_prompt: '',
    threshold_disk_pct: 85,
    save_to_home: true,
    save_owner: typeof CUR_USER !== 'undefined' ? CUR_USER : '',
  };
  _admStoreRerender();
}

function admAiCancelEditTask() {
  window.__admAiEditTask = null;
  _admStoreRerender();
}

async function admAiSaveTaskForm(formEl) {
  if (!formEl) return;
  const payload = {
    sub_action: 'ai_task_save',
    task_id: formEl.querySelector('[name="task_id"]')?.value || '',
    name: formEl.querySelector('[name="name"]')?.value || '',
    task_type: formEl.querySelector('[name="task_type"]')?.value || 'server_briefing',
    enabled: formEl.querySelector('[name="enabled"]')?.checked ? '1' : '0',
    schedule_kind: formEl.querySelector('[name="schedule_kind"]')?.value || 'daily',
    schedule_time: formEl.querySelector('[name="schedule_time"]')?.value || '07:30',
    schedule_dow: formEl.querySelector('[name="schedule_dow"]')?.value || '0',
    model: formEl.querySelector('[name="model"]')?.value || '',
    threshold_disk_pct: formEl.querySelector('[name="threshold_disk_pct"]')?.value || '85',
    custom_prompt: formEl.querySelector('[name="custom_prompt"]')?.value || '',
    save_to_home: formEl.querySelector('[name="save_to_home"]')?.checked ? '1' : '0',
    save_owner: formEl.querySelector('[name="save_owner"]')?.value || (typeof CUR_USER !== 'undefined' ? CUR_USER : ''),
  };
  const res = await admAiPost(payload);
  if (res && res.ok) {
    window.__admAiEditTask = null;
    _admStoreRerender();
  }
}

function admAiTaskToggle(taskId, checked) {
  admAiPost({ sub_action: 'ai_task_toggle', task_id: taskId, enabled: checked ? '1' : '0' });
}

function admAiTaskDelete(taskId) {
  if (!confirm(fwTri('Delete this scheduled AI task?', 'Supprimer cette tâche automatique IA ?', '¿Eliminar esta tarea automática?'))) return;
  admAiPost({ sub_action: 'ai_task_del', task_id: taskId });
}

function admAiTaskRunNow(taskId) {
  admAiPost(
    { sub_action: 'ai_task_run', task_id: taskId },
    '🤖 ' + fwTri('Running Admin AI task in background…', 'Exécution de la tâche IA en arrière-plan…', 'Ejecutando tarea IA…')
  );
}

function admAiDeleteRun(runId) {
  if (!confirm(fwTri('Delete this AI report?', 'Supprimer ce rapport IA ?', '¿Eliminar este informe?'))) return;
  admAiPost({ sub_action: 'ai_run_del', run_id: runId });
}

function _admRenderSimpleMd(raw) {
  let s = escHtml(String(raw || ''));
  s = s.replace(/`([^`\n]+)`/g, '<code class="ai-inline-code">$1</code>');
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
  s = s.replace(/^###\s+(.+)$/gm, '<h4>$1</h4>');
  s = s.replace(/^##\s+(.+)$/gm, '<h3>$1</h3>');
  s = s.replace(/^#\s+(.+)$/gm, '<h2 style="margin:0 0 8px">$1</h2>');
  s = s.replace(/^(?:[-•*])\s+(.+)$/gm, '<li>$1</li>');
  s = s.replace(/(<li>[\s\S]*?<\/li>)(?=\n|$)/g, '<ul>$1</ul>');
  s = s.replace(/<\/ul>\n<ul>/g, '');
  return s.replace(/\n/g, '<br>');
}

async function admAiOpenReport(runId) {
  try {
    const fd = new FormData();
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'ai_run_get');
    fd.append('run_id', runId);
    fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
    const resp = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const res = await resp.json();
    if (!res || !res.ok || !res.run) {
      if (typeof showToast === 'function') showToast((res && res.error) || 'Report unavailable', 'err');
      return;
    }
    const r = res.run;
    const w = createOSWindow({
      title: `📋 ${r.task_name} — ${r.created_at}`,
      icon: '🤖',
      width: 780,
      height: 600,
      type: 'ai',
    });
    const body = w.bodyEl;
    if (!body) return;
    body.style.padding = '0';
    body.style.overflow = 'hidden';
    body.innerHTML = `
      <div class="adm-ai-rep-modal">
        <div class="adm-ai-rep-bar">
          <div class="adm-ai-rep-meta">
            <span class="adm-ai-pill ${r.status === 'ok' ? 'ok' : 'err'}">${r.status === 'ok' ? '✓ OK' : '⚠️ Erreur'}</span>
            <span>🧠 ${escHtml(r.model || '—')}</span>
            <span>⏱️ ${Number(r.duration_s || 0)}s</span>
            ${r.saved_path ? `<span>💾 ${escHtml(r.saved_path)}</span>` : ''}
          </div>
          <div class="act-row">
            <button type="button" class="btn-win sec sm rep-copy">📋 ${escHtml(fwTri('Copy', 'Copier', 'Copiar'))}</button>
            <button type="button" class="btn-win sec sm rep-np">📝 ${escHtml(fwTri('Notepad', 'Bloc-notes', 'Bloc de notas'))}</button>
          </div>
        </div>
        <div class="adm-ai-rep-body ai-msg-md">${_admRenderSimpleMd(r.report_md)}</div>
      </div>
    `;
    body.querySelector('.rep-copy').onclick = () => {
      navigator.clipboard?.writeText(r.report_md || '').then(() => {
        if (typeof showToast === 'function') showToast('📋 ' + fwTri('Copied!', 'Copié !', '¡Copiado!'), 'ok');
      }).catch(() => {});
    };
    body.querySelector('.rep-np').onclick = () => {
      if (typeof openNotepadWindow === 'function') {
        const np = openNotepadWindow();
        setTimeout(() => {
          const ta = np?.bodyEl?.querySelector('textarea');
          if (ta) { ta.value = r.report_md || ''; ta.dispatchEvent(new Event('input', { bubbles: true })); }
        }, 120);
      }
    };
  } catch (e) {
    if (typeof showToast === 'function') showToast(String(e.message || e), 'err');
  }
}

function _admAiSchedLabel(t) {
  const days = [
    fwTri('Mon', 'Lun', 'Lun'), fwTri('Tue', 'Mar', 'Mar'), fwTri('Wed', 'Mer', 'Mié'),
    fwTri('Thu', 'Jeu', 'Jue'), fwTri('Fri', 'Ven', 'Vie'), fwTri('Sat', 'Sam', 'Sáb'), fwTri('Sun', 'Dim', 'Dom')
  ];
  const k = t.schedule_kind || 'daily';
  if (k === 'manual') return fwTri('Manual only', 'Manuel uniquement', 'Solo manual');
  if (k === 'hourly') return fwTri('Every hour', 'Toutes les heures', 'Cada hora');
  if (k === 'interval_6h') return fwTri('Every 6 hours', 'Toutes les 6 heures', 'Cada 6 horas');
  if (k === 'weekly') return `${fwTri('Weekly', 'Hebdo', 'Semanal')} · ${days[Number(t.schedule_dow || 0)] || days[0]} ${t.schedule_time || '07:00'}`;
  return `${fwTri('Daily', 'Tous les jours', 'Diario')} · ${t.schedule_time || '07:30'}`;
}

function admAiOnTaskFormChange(formEl) {
  if (!formEl) return;
  const sk = formEl.querySelector('[name="schedule_kind"]')?.value || 'daily';
  const tt = formEl.querySelector('[name="task_type"]')?.value || 'server_briefing';
  const timeRow = formEl.querySelector('.adm-task-time-fld');
  const dowRow = formEl.querySelector('.adm-task-dow-fld');
  const thrRow = formEl.querySelector('.adm-task-thr-fld');
  if (timeRow) timeRow.style.display = (sk === 'daily' || sk === 'weekly') ? '' : 'none';
  if (dowRow) dowRow.style.display = (sk === 'weekly') ? '' : 'none';
  if (thrRow) thrRow.style.display = (tt === 'alert_watchdog') ? '' : 'none';
}

function renderAdminAiTab(d, meta) {
  const ai = d.ai || null;
  if (!ai || !ai.hardware) {
    return `<div class="card"><div class="card-header"><h2>✨ ${escHtml(fwTri('Local AI (Ollama)', 'IA Locale (Ollama)', 'IA Local (Ollama)'))}</h2></div>
      <p style="opacity:.75;margin:12px 0">⏳ ${escHtml(fwTri('Loading Local AI status…', 'Chargement de l\'état de l\'IA Locale…', 'Cargando estado de IA Local…'))}</p></div>`;
  }

  const hw = ai.hardware || {};
  const cfg = ai.config || {};
  const models = Array.isArray(ai.models) ? ai.models : [];
  const catalog = Array.isArray(ai.catalog) ? ai.catalog : [];
  const pull = ai.pull || {};
  const tasks = Array.isArray(ai.admin_tasks) ? ai.admin_tasks : [];
  const runs = Array.isArray(ai.admin_runs) ? ai.admin_runs : [];
  const presets = Array.isArray(ai.task_presets) ? ai.task_presets : [];
  const installedSet = new Set(models.map(m => m.name));
  const sub = (meta && ['engine', 'tasks', 'reports'].includes(meta.aiSubTab)) ? meta.aiSubTab : (window.__admAiSubTab || 'engine');
  window.__admAiSubTab = sub;
  const users = Array.isArray(d.users) ? d.users : [];
  const activeTasksCnt = tasks.filter(t => t.enabled).length;

  if (_admAiHasActiveBgWork(ai)) {
    setTimeout(_admAiEnsurePullPoll, 50);
  } else {
    _admAiStopPullPoll();
  }

  const statusPill = ai.ready
    ? `<span class="adm-ai-pill ok">🟢 ${escHtml(fwTri('Ready', 'Opérationnelle', 'Lista'))}</span>`
    : (pull.running
      ? `<span class="adm-ai-pill warn">⬇️ ${escHtml(fwTri('Downloading model', 'Téléchargement', 'Descargando'))} (${Number(pull.pct || 0)}%)</span>`
      : (ai.installed
        ? (ai.reachable
          ? `<span class="adm-ai-pill warn">📦 ${escHtml(fwTri('Download a model', 'Télécharger un modèle', 'Descargar modelo'))}</span>`
          : `<span class="adm-ai-pill err">🔴 ${escHtml(fwTri('Stopped', 'Arrêté', 'Detenido'))}</span>`)
        : `<span class="adm-ai-pill">⏸️ ${escHtml(fwTri('Not installed (on-demand)', 'Non installé (à la demande)', 'No instalado'))}</span>`));

  const hwBadge = hw.has_gpu
    ? `🎮 GPU (${escHtml(hw.gpu_name || 'Detected')}) · ${hw.cpu_cores || '?'} CPU · ${hw.ram_total_gb || '?'} Go RAM`
    : `🖥️ CPU uniquement (${hw.cpu_cores || '?'} cœurs) · ${hw.ram_total_gb || '?'} Go RAM (${hw.ram_avail_gb || '?'} Go libre)`;

  const pullBarHtml = pull.running ? `
    <div class="adm-ai-pull-box">
      <div class="adm-ai-pull-head">
        <span>⬇️ ${escHtml(fwTri('Downloading model:', 'Téléchargement du modèle :', 'Descargando modelo:'))} <strong>${escHtml(pull.model || '')}</strong></span>
        <span><strong>${Number(pull.pct || 0)}%</strong> · <small>${escHtml(pull.status || '')}</small></span>
      </div>
      <div class="adm-ai-pull-track"><div class="adm-ai-pull-fill" style="width:${Math.max(4, Number(pull.pct || 0))}%"></div></div>
    </div>` : (pull.error ? `<div class="adm-ai-pull-box is-err">⚠️ ${escHtml(pull.error)}</div>` : '');

  const subTabsBar = `
    <div class="adm-mini-seg" role="tablist">
      <button type="button" class="${sub === 'engine' ? 'active' : ''}" onclick="admAiSetSubTab('engine')">⚙️ ${escHtml(fwTri('Engine & Models', 'Moteur & Modèles', 'Motor y Modelos'))}</button>
      <button type="button" class="${sub === 'tasks' ? 'active' : ''}" onclick="admAiSetSubTab('tasks')">🤖 ${escHtml(fwTri('Auto-tasks', 'Tâches auto', 'Tareas auto'))}${tasks.length ? ` (${tasks.length})` : ''}</button>
      <button type="button" class="${sub === 'reports' ? 'active' : ''}" onclick="admAiSetSubTab('reports')">📋 ${escHtml(fwTri('Reports', 'Rapports', 'Informes'))}${runs.length ? ` (${runs.length})` : ''}</button>
    </div>`;

  let bodyHtml = '';

  if (sub === 'tasks') {
    const typeIcons = {
      server_briefing: '🛡️',
      security_audit: '🔒',
      storage_backup_audit: '💾',
      alert_watchdog: '⚠️',
      custom_admin: '✍️',
    };
    const editObj = window.__admAiEditTask;
    const taskRows = tasks.length ? tasks.map(t => {
      const ico = typeIcons[t.task_type] || '🤖';
      const isRunning = t.last_status === 'running';
      let stBadge = `<span class="adm-ai-pill">— ${escHtml(fwTri('Never run', 'Jamais lancée', 'Sin ejecutar'))}</span>`;
      if (isRunning) stBadge = `<span class="adm-ai-pill warn">⏳ ${escHtml(fwTri('Running…', 'En cours…', 'Ejecutando…'))}</span>`;
      else if (t.last_status === 'ok') stBadge = `<span class="adm-ai-pill ok">✓ OK (${Number(t.last_duration_s || 0)}s)</span>`;
      else if (t.last_status === 'skipped_ok') stBadge = `<span class="adm-ai-pill ok">✅ ${escHtml(fwTri('Healthy (0% AI)', 'RAS (0 % CPU)', 'OK (0 % CPU)'))}</span>`;
      else if (t.last_status === 'error') stBadge = `<span class="adm-ai-pill err">🔴 ${escHtml(fwTri('Error', 'Erreur', 'Error'))}</span>`;

      return `
        <tr>
          <td>
            <label class="adm-store-switch">
              <input type="checkbox" ${t.enabled ? 'checked' : ''} onchange="admAiTaskToggle('${escHtml(t.id)}',this.checked)">
              <span><strong>${ico} ${escHtml(t.name)}</strong></span>
            </label>
            <div style="font-size:.72rem;opacity:.72;margin-left:22px">${t.save_to_home ? `💾 ${escHtml(t.save_owner || CUR_USER)}/Rapports-IA/` : escHtml(fwTri('Admin DB only', 'Base Admin uniquement', 'Solo BD Admin'))}${t.model ? ` · 🧠 ${escHtml(t.model)}` : ''}</div>
          </td>
          <td><span style="font-size:.78rem">${escHtml(_admAiSchedLabel(t))}</span></td>
          <td>
            ${stBadge}
            ${t.last_run_at ? `<div style="font-size:.7rem;opacity:.68;margin-top:2px">${escHtml(t.last_run_at)}</div>` : ''}
          </td>
          <td style="text-align:right;white-space:nowrap">
            <button type="button" class="btn-win sm" ${(!ai.ready || isRunning) ? 'disabled' : ''} onclick="admAiTaskRunNow('${escHtml(t.id)}')" title="${escHtml(fwTri('Run now', 'Exécuter maintenant', 'Ejecutar ahora'))}">${isRunning ? '⏳' : '▶️ ' + escHtml(fwTri('Run', 'Tester', 'Probar'))}</button>
            <button type="button" class="btn-win sec sm" onclick="admAiEditTask('${escHtml(t.id)}')" title="${escHtml(fwTri('Edit', 'Modifier', 'Editar'))}">✏️</button>
            <button type="button" class="btn-win danger sm" onclick="admAiTaskDelete('${escHtml(t.id)}')" title="${escHtml(fwTri('Delete', 'Supprimer', 'Eliminar'))}">🗑️</button>
          </td>
        </tr>
      `;
    }).join('') : `<tr><td colspan="4" style="text-align:center;opacity:.72;padding:16px">${escHtml(fwTri('No scheduled Admin AI tasks yet. Add one from the ready-made templates below!', 'Aucune tâche automatique configurée. Ajoutez-en une en 1 clic ci-dessous !', 'Sin tareas automáticas aún.'))}</td></tr>`;

    const presetCards = presets.map(p => `
      <div class="adm-ai-cat-card">
        <div class="adm-ai-cat-top">
          <strong>${p.icon || '🤖'} ${escHtml(_admStoreLoc(p.name, p.task_type))}</strong>
          <span class="adm-ai-size-pill">${escHtml(p.default_schedule)}${p.default_schedule === 'daily' || p.default_schedule === 'weekly' ? ' · ' + escHtml(p.default_time) : ''}</span>
        </div>
        <p>${escHtml(_admStoreLoc(p.desc, ''))}</p>
        <div class="adm-ai-cat-foot">
          <small style="opacity:.7">${p.task_type === 'alert_watchdog' ? '⚡ 0 % CPU si RAS' : '📄 Rapport Markdown'}</small>
          <button type="button" class="btn-win sm" onclick="admAiAddPresetTask('${escHtml(p.task_type)}')">➕ ${escHtml(fwTri('Add', 'Ajouter', 'Añadir'))}</button>
        </div>
      </div>
    `).join('');

    const editorCard = editObj ? `
      <div class="card adm-ai-task-editor">
        <div class="card-header">
          <h2>${editObj.id ? '✏️ ' + escHtml(fwTri('Edit Admin AI Task', 'Modifier la tâche IA', 'Editar tarea IA')) : '➕ ' + escHtml(fwTri('New Admin AI Task', 'Nouvelle tâche automatique IA', 'Nueva tarea IA'))}</h2>
          <button type="button" class="btn-win sec sm" onclick="admAiCancelEditTask()">✕ ${escHtml(fwTri('Cancel', 'Annuler', 'Cancelar'))}</button>
        </div>
        <form onsubmit="event.preventDefault(); admAiSaveTaskForm(this)" onchange="admAiOnTaskFormChange(this)">
          <input type="hidden" name="task_id" value="${escHtml(editObj.id || '')}">
          <div class="adm-ai-form-grid">
            <label class="sec-field">
              <span>${escHtml(fwTri('Task Name', 'Nom de la tâche', 'Nombre'))}</span>
              <input type="text" name="name" value="${escHtml(editObj.name || '')}" required>
            </label>
            <label class="sec-field">
              <span>${escHtml(fwTri('Task Type', 'Type d\'analyse', 'Tipo de tarea'))}</span>
              <select name="task_type">
                ${presets.map(p => `<option value="${escHtml(p.task_type)}" ${editObj.task_type === p.task_type ? 'selected' : ''}>${p.icon || ''} ${escHtml(_admStoreLoc(p.name, p.task_type))}</option>`).join('')}
              </select>
            </label>
            <label class="sec-field">
              <span>${escHtml(fwTri('Schedule', 'Fréquence', 'Frecuencia'))}</span>
              <select name="schedule_kind">
                <option value="daily" ${editObj.schedule_kind === 'daily' ? 'selected' : ''}>📅 ${escHtml(fwTri('Daily', 'Chaque jour', 'Diario'))}</option>
                <option value="weekly" ${editObj.schedule_kind === 'weekly' ? 'selected' : ''}>🗓️ ${escHtml(fwTri('Weekly', 'Chaque semaine', 'Semanal'))}</option>
                <option value="hourly" ${editObj.schedule_kind === 'hourly' ? 'selected' : ''}>⏱️ ${escHtml(fwTri('Every hour', 'Toutes les heures', 'Cada hora'))}</option>
                <option value="interval_6h" ${editObj.schedule_kind === 'interval_6h' ? 'selected' : ''}>🕕 ${escHtml(fwTri('Every 6 hours', 'Toutes les 6 heures', 'Cada 6 horas'))}</option>
                <option value="manual" ${editObj.schedule_kind === 'manual' ? 'selected' : ''}>▶️ ${escHtml(fwTri('Manual only', 'Manuel uniquement', 'Solo manual'))}</option>
              </select>
            </label>
            <label class="sec-field adm-task-time-fld" ${(editObj.schedule_kind === 'daily' || editObj.schedule_kind === 'weekly') ? '' : 'style="display:none"'}>
              <span>${escHtml(fwTri('Run Time (HH:MM)', 'Heure d\'exécution (HH:MM)', 'Hora (HH:MM)'))}</span>
              <input type="time" name="schedule_time" value="${escHtml(editObj.schedule_time || '07:30')}">
            </label>
            <label class="sec-field adm-task-dow-fld" ${editObj.schedule_kind === 'weekly' ? '' : 'style="display:none"'}>
              <span>${escHtml(fwTri('Day of Week', 'Jour de la semaine', 'Día'))}</span>
              <select name="schedule_dow">
                ${[
                  [0, fwTri('Monday', 'Lundi', 'Lunes')], [1, fwTri('Tuesday', 'Mardi', 'Martes')],
                  [2, fwTri('Wednesday', 'Mercredi', 'Miércoles')], [3, fwTri('Thursday', 'Jeudi', 'Jueves')],
                  [4, fwTri('Friday', 'Vendredi', 'Viernes')], [5, fwTri('Saturday', 'Samedi', 'Sábado')],
                  [6, fwTri('Sunday', 'Dimanche', 'Domingo')]
                ].map(([v, l]) => `<option value="${v}" ${Number(editObj.schedule_dow || 0) === v ? 'selected' : ''}>${escHtml(l)}</option>`).join('')}
              </select>
            </label>
            <label class="sec-field adm-task-thr-fld" ${editObj.task_type === 'alert_watchdog' ? '' : 'style="display:none"'}>
              <span>${escHtml(fwTri('Disk Alert Threshold (%)', 'Seuil d\'alerte disque (%)', 'Umbral disco (%)'))}</span>
              <input type="number" name="threshold_disk_pct" min="50" max="98" value="${Number(editObj.threshold_disk_pct || 85)}">
            </label>
            <label class="sec-field">
              <span>${escHtml(fwTri('AI Model', 'Modèle IA', 'Modelo IA'))}</span>
              <select name="model">
                <option value="">${escHtml(fwTri('Default model', 'Modèle par défaut', 'Modelo por defecto'))}</option>
                ${models.map(m => `<option value="${escHtml(m.name)}" ${editObj.model === m.name ? 'selected' : ''}>${escHtml(m.name)}</option>`).join('')}
              </select>
            </label>
            <label class="sec-field">
              <span>${escHtml(fwTri('Save .md report into Home of:', 'Enregistrer le rapport .md dans le Home de :', 'Guardar informe en Home de:'))}</span>
              <select name="save_owner">
                ${users.map(u => `<option value="${escHtml(u.name)}" ${(editObj.save_owner || CUR_USER) === u.name ? 'selected' : ''}>👤 ${escHtml(u.name)}</option>`).join('') || `<option value="${escHtml(CUR_USER)}">${escHtml(CUR_USER)}</option>`}
              </select>
            </label>
            <label class="adm-store-switch">
              <input type="checkbox" name="enabled" ${editObj.enabled !== false ? 'checked' : ''}>
              <span>${escHtml(fwTri('Task active', 'Tâche active', 'Tarea activa'))}</span>
            </label>
            <label class="adm-store-switch">
              <input type="checkbox" name="save_to_home" ${editObj.save_to_home !== false ? 'checked' : ''}>
              <span>${escHtml(fwTri('Export .md file to Rapports-IA/', 'Exporter aussi en fichier .md dans Rapports-IA/', 'Exportar archivo .md'))}</span>
            </label>
            <label class="sec-field" style="grid-column:1 / -1">
              <span>${escHtml(fwTri('Custom / Extra AI Instructions', 'Consigne personnalisée ou complémentaire pour l\'IA', 'Instrucciones personalizadas'))}</span>
              <textarea name="custom_prompt" rows="3" placeholder="${escHtml(fwTri('Optional: e.g. "Highlight any SSH/Fail2ban activity and list users above 80% quota."', 'Optionnel : ex. « Insiste sur l\'activité Fail2ban et liste les utilisateurs au-dessus de 80 % de quota. »', 'Opcional…'))}" style="width:100%;resize:vertical">${escHtml(editObj.custom_prompt || '')}</textarea>
            </label>
          </div>
          <div class="act-row" style="justify-content:flex-end;margin-top:10px">
            <button type="button" class="btn-win sec" onclick="admAiCancelEditTask()">${escHtml(fwTri('Cancel', 'Annuler', 'Cancelar'))}</button>
            <button type="submit" class="btn-win">💾 ${escHtml(fwTri('Save Task', 'Enregistrer la tâche', 'Guardar tarea'))}</button>
          </div>
        </form>
      </div>
    ` : '';

    bodyHtml = `
      <div class="adm-ai-timer-banner ${ai.timer_active ? 'is-ok' : 'is-warn'}">
        <span>${ai.timer_active
          ? '🟢 ' + escHtml(fwTri('Scheduler active (systemd timer every 5 min · low CPU priority Nice=15 · 1 AI job at a time)', 'Planificateur actif (vérification toutes les 5 min · priorité CPU basse Nice=15 · file d\'attente partagée avec le chat)', 'Planificador activo (cada 5 min)'))
          : '⏸️ ' + escHtml(fwTri('Scheduler timer inactive — save a task to activate automatically.', 'Planificateur en attente — enregistrez une tâche pour l\'activer automatiquement.', 'Planificador en espera.'))}</span>
        <span>🔒 ${escHtml(fwTri('Read-only analysis (no autonomous destructive changes)', 'Analyse en lecture seule (aucune action destructive autonome)', 'Solo lectura'))}</span>
      </div>

      ${editorCard}

      <div class="card">
        <div class="card-header">
          <h2>🤖 ${escHtml(fwTri('Configured Admin AI Tasks', 'Tâches automatiques Administrateur', 'Tareas automáticas Admin'))} <span class="sec-pill">${tasks.length}</span></h2>
          <button type="button" class="btn-win sm" onclick="admAiEditTask('')">➕ ${escHtml(fwTri('New custom task', 'Nouvelle tâche', 'Nueva tarea'))}</button>
        </div>
        <table class="win-table">
          <thead>
            <tr>
              <th>${escHtml(fwTri('Task', 'Tâche', 'Tarea'))}</th>
              <th>${escHtml(fwTri('Schedule', 'Planification', 'Frecuencia'))}</th>
              <th>${escHtml(fwTri('Last Run', 'Dernière exécution', 'Última ejecución'))}</th>
              <th style="text-align:right">Action</th>
            </tr>
          </thead>
          <tbody>${taskRows}</tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>⚡ ${escHtml(fwTri('1-Click Admin AI Task Templates', 'Modèles de tâches prêts à l\'emploi (1 clic)', 'Plantillas listas en 1 clic'))}</h2>
        </div>
        <div class="adm-ai-cat-grid">${presetCards}</div>
      </div>
    `;
  } else if (sub === 'reports') {
    const runRows = runs.length ? runs.map(r => `
      <tr>
        <td>
          <strong>${escHtml(r.task_name)}</strong>
          <div style="font-size:.74rem;opacity:.75;margin-top:2px;max-width:440px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(r.summary || r.error_msg || '')}</div>
          ${r.saved_path ? `<div style="font-size:.7rem;opacity:.65">💾 ${escHtml(r.saved_path)}</div>` : ''}
        </td>
        <td>
          <span class="adm-ai-pill ${r.status === 'ok' ? 'ok' : 'err'}">${r.status === 'ok' ? '✓ OK' : '⚠️ Err'}</span>
          <div style="font-size:.7rem;opacity:.7;margin-top:2px">${escHtml(r.model || '—')} · ${Number(r.duration_s || 0)}s</div>
        </td>
        <td style="font-size:.76rem;white-space:nowrap">${escHtml(r.created_at || '')}</td>
        <td style="text-align:right;white-space:nowrap">
          <button type="button" class="btn-win sm" onclick="admAiOpenReport('${escHtml(r.id)}')">👁️ ${escHtml(fwTri('Read', 'Lire', 'Leer'))}</button>
          <button type="button" class="btn-win danger sm" onclick="admAiDeleteRun('${escHtml(r.id)}')">🗑️</button>
        </td>
      </tr>
    `).join('') : `<tr><td colspan="4" style="text-align:center;opacity:.72;padding:18px">${escHtml(fwTri('No AI reports generated yet. Create a task and click ▶️ Run to generate your first server report!', 'Aucun rapport généré pour l\'instant. Créez une tâche dans « Tâches automatiques » et cliquez sur ▶️ Tester !', 'Sin informes generados aún.'))}</td></tr>`;

    bodyHtml = `
      <div class="card">
        <div class="card-header">
          <h2>📋 ${escHtml(fwTri('Generated Admin AI Reports', 'Rapports générés par IsrBox AI', 'Informes generados por IA'))} <span class="sec-pill">${runs.length}</span></h2>
          <button type="button" class="btn-win sec sm" onclick="admAiSetSubTab('tasks')">🤖 ${escHtml(fwTri('Manage tasks', 'Gérer les tâches', 'Gestionar tareas'))}</button>
        </div>
        <table class="win-table">
          <thead>
            <tr>
              <th>${escHtml(fwTri('Report / Summary', 'Rapport & Aperçu', 'Informe'))}</th>
              <th>${escHtml(fwTri('Status', 'Statut', 'Estado'))}</th>
              <th>Date</th>
              <th style="text-align:right">Action</th>
            </tr>
          </thead>
          <tbody>${runRows}</tbody>
        </table>
      </div>
    `;
  } else {
    const installedRows = models.length ? models.map(m => `
      <tr>
        <td><strong>${escHtml(m.name)}</strong> ${m.name === ai.active_model ? `<span class="adm-ai-pill ok" style="margin-left:6px">★ ${escHtml(fwTri('Default', 'Par défaut', 'Por defecto'))}</span>` : ''}</td>
        <td>${m.size_gb ? `${m.size_gb} Go` : '—'}</td>
        <td>${escHtml([m.parameter_size, m.quantization].filter(Boolean).join(' · ') || '—')}</td>
        <td style="text-align:right">
          ${m.name !== ai.active_model ? `<button type="button" class="btn-win sec sm" onclick="admAiPost({sub_action:'ai_save',default_model:'${escHtml(m.name)}'})">★ ${escHtml(fwTri('Set default', 'Définir par défaut', 'Por defecto'))}</button>` : ''}
          <button type="button" class="btn-win danger sm" onclick="admAiDeleteModel('${escHtml(m.name)}')">🗑️</button>
        </td>
      </tr>
    `).join('') : `<tr><td colspan="4" style="opacity:.7;text-align:center;padding:12px">${escHtml(fwTri('No models downloaded yet. Pick one from the CPU catalog below!', 'Aucun modèle installé. Choisissez-en un dans le catalogue CPU ci-dessous !', 'Ningún modelo instalado aún.'))}</td></tr>`;

    const catCards = catalog.map(cm => {
      const isInst = installedSet.has(cm.id) || installedSet.has(cm.id + ':latest');
      const isRec = cm.id === hw.recommended_model;
      const tooHeavy = !hw.has_gpu && (Number(hw.ram_total_gb || 0) > 0) && (Number(hw.ram_total_gb) < Number(cm.min_ram_gb || 0));
      const speedTxt = _admStoreLoc(cm.speed, '');
      const descTxt = _admStoreLoc(cm.desc, '');
      return `
        <div class="adm-ai-cat-card ${isRec ? 'is-rec' : ''} ${tooHeavy ? 'is-heavy' : ''}">
          <div class="adm-ai-cat-top">
            <div>
              <strong>${escHtml(cm.label)}</strong>
              ${isRec ? `<span class="adm-ai-pill ok">⭐ ${escHtml(fwTri('Recommended for your PC', 'Recommandé pour ce PC', 'Recomendado'))}</span>` : ''}
            </div>
            <span class="adm-ai-size-pill">${cm.size_gb} Go · RAM ≥ ${cm.min_ram_gb} Go</span>
          </div>
          <div class="adm-ai-cat-speed">${escHtml(speedTxt)}</div>
          <p>${escHtml(descTxt)}</p>
          <div class="adm-ai-cat-foot">
            <code>${escHtml(cm.id)}</code>
            ${isInst
              ? `<span class="adm-ai-pill ok">✓ ${escHtml(fwTri('Installed', 'Installé', 'Instalado'))}</span>`
              : `<button type="button" class="btn-win sm" ${(!ai.reachable || pull.running) ? 'disabled' : ''} onclick="admAiPullModel('${escHtml(cm.id)}')">⬇️ ${escHtml(fwTri('Download', 'Télécharger', 'Descargar'))}</button>`}
          </div>
        </div>
      `;
    }).join('');

    bodyHtml = `
      <div class="card">
        <div class="card-header">
          <h2>⚙️ ${escHtml(fwTri('Engine, CPU Protection & Access', 'Moteur Ollama, Protection CPU & Paramètres', 'Motor Ollama, Protección CPU y Ajustes'))}</h2>
          <div class="act-row">
            ${ai.installed ? (ai.service_active
              ? `<button type="button" class="btn-win sec sm" onclick="admAiService('stop')">⏹️ ${escHtml(fwTri('Stop Ollama', 'Arrêter Ollama', 'Detener'))}</button>`
              : `<button type="button" class="btn-win sm" onclick="admAiService('start')">▶️ ${escHtml(fwTri('Start Ollama', 'Démarrer Ollama', 'Iniciar'))}</button>`) : ''}
            <button type="button" class="btn-win sec sm" onclick="admNavTo('store')">👥 ${escHtml(fwTri('User / Group Permissions', 'Droits Groupes / Utilisateurs', 'Permisos'))}</button>
          </div>
        </div>

        <form onsubmit="event.preventDefault(); admAiSaveConfig(this)">
          <div class="adm-ai-form-grid">
            <label class="adm-store-switch" style="grid-column:1 / -1">
              <input type="checkbox" name="enabled" ${cfg.enabled ? 'checked' : ''}>
              <span>${escHtml(fwTri('Enable IsrBox AI for authorized users (also synced with App Store)', 'Activer IsrBox AI pour les utilisateurs autorisés (synchronisé avec l\'App Store)', 'Activar IsrBox AI para usuarios autorizados'))}</span>
            </label>

            <label class="sec-field">
              <span>${escHtml(fwTri('Execution Mode', 'Mode d\'exécution', 'Modo de ejecución'))}</span>
              <select name="mode" onchange="admAiOnModeChange(this)">
                <option value="local" ${cfg.mode !== 'remote' ? 'selected' : ''}>🖥️ ${escHtml(fwTri('Local on this IsrBox (127.0.0.1:11434 — 100% private)', 'Local sur ce serveur IsrBox (127.0.0.1:11434 — 100 % privé)', 'Local en este servidor'))}</option>
                <option value="remote" ${cfg.mode === 'remote' ? 'selected' : ''}>🌐 ${escHtml(fwTri('Remote Ollama server on LAN (e.g. PC with GPU)', 'Serveur Ollama distant sur le LAN (ex : PC fixe avec GPU)', 'Servidor Ollama remoto en LAN'))}</option>
              </select>
            </label>

            <label class="sec-field adm-ai-remote-row" ${cfg.mode === 'remote' ? '' : 'style="display:none"'}>
              <span>${escHtml(fwTri('Remote Ollama URL', 'URL du serveur Ollama LAN', 'URL servidor Ollama LAN'))}</span>
              <input type="url" name="remote_url" value="${escHtml(cfg.remote_url || '')}" placeholder="http://192.168.1.50:11434">
            </label>

            <label class="sec-field">
              <span>${escHtml(fwTri('Default Model', 'Modèle par défaut', 'Modelo por defecto'))}</span>
              <select name="default_model">
                <option value="">${escHtml(fwTri('Auto (first available)', 'Automatique', 'Automático'))}</option>
                ${models.map(m => `<option value="${escHtml(m.name)}" ${m.name === (cfg.default_model || ai.active_model) ? 'selected' : ''}>${escHtml(m.name)}</option>`).join('')}
              </select>
            </label>

            <label class="sec-field">
              <span>${escHtml(fwTri(`CPU Threads Limit (0 = Auto: ${hw.recommended_threads || 2})`, `Limite threads CPU (0 = Auto : ${hw.recommended_threads || 2} cœurs)`, `Límite hilos CPU (0 = Auto)`))}</span>
              <input type="number" name="cpu_threads" min="0" max="${hw.cpu_cores || 32}" value="${Number(cfg.cpu_threads || 0)}">
            </label>

            <label class="sec-field">
              <span>${escHtml(fwTri('Max Reply Length (tokens)', 'Longueur max des réponses (tokens)', 'Longitud máx. (tokens)'))}</span>
              <input type="number" name="max_tokens" min="128" max="4096" step="128" value="${Number(cfg.max_tokens || 1024)}">
            </label>

            <label class="sec-field">
              <span>${escHtml(fwTri('Max File Text Context (chars)', 'Limite lecture fichiers joints (caractères)', 'Límite contexto archivos'))}</span>
              <input type="number" name="context_chars" min="2000" max="40000" step="1000" value="${Number(cfg.context_chars || 12000)}">
            </label>

            <label class="sec-field">
              <span>${escHtml(fwTri('Creativity (Temperature 0.0 – 1.2)', 'Créativité (Température 0.0 – 1.2)', 'Temperatura (0.0 – 1.2)'))}</span>
              <input type="number" name="temperature" min="0" max="1.2" step="0.1" value="${Number(cfg.temperature ?? 0.4)}">
            </label>

            <label class="sec-field" style="grid-column:1 / -1">
              <span>${escHtml(fwTri('System Instructions (Assistant Personality)', 'Consignes système de l\'assistant IsrBox', 'Instrucciones del sistema'))}</span>
              <textarea name="system_prompt" rows="2" style="width:100%;resize:vertical">${escHtml(cfg.system_prompt || '')}</textarea>
            </label>
          </div>
          <div class="act-row" style="justify-content:flex-end;margin-top:10px">
            <button type="submit" class="btn-win">💾 ${escHtml(fwTri('Save AI Configuration', 'Enregistrer la configuration IA', 'Guardar configuración IA'))}</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>📦 ${escHtml(fwTri('Installed Models on Server', 'Modèles installés sur ce serveur', 'Modelos instalados'))} <span class="sec-pill">${models.length}</span></h2>
          <form class="act-row" onsubmit="event.preventDefault(); admAiPullCustom(this)">
            <input type="text" name="custom_model" placeholder="ex: phi3:mini" style="width:160px;padding:5px 9px;font-size:.78rem">
            <button type="submit" class="btn-win sec sm" ${(!ai.reachable || pull.running) ? 'disabled' : ''}>⬇️ ${escHtml(fwTri('Pull custom', 'Télécharger', 'Descargar'))}</button>
          </form>
        </div>
        <table class="win-table">
          <thead>
            <tr>
              <th>${escHtml(fwTri('Model', 'Modèle', 'Modelo'))}</th>
              <th>${escHtml(fwTri('Size', 'Taille', 'Tamaño'))}</th>
              <th>${escHtml(fwTri('Details', 'Détails', 'Detalles'))}</th>
              <th style="text-align:right">Action</th>
            </tr>
          </thead>
          <tbody>${installedRows}</tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>🧠 ${escHtml(fwTri('Recommended CPU-Friendly Models Catalog', 'Catalogue de modèles optimisés sans carte graphique', 'Catálogo de modelos optimizados CPU'))}</h2>
        </div>
        <div class="adm-ai-cat-grid">${catCards}</div>
      </div>
    `;
  }

  return `
    <div class="adm-store-kpis">
      <div class="adm-store-kpi-card">
        <span class="kpi-val">${statusPill}</span>
        <span class="kpi-lbl">${escHtml(fwTri('Engine status', 'État du moteur IA', 'Estado motor IA'))}</span>
      </div>
      <div class="adm-store-kpi-card">
        <span class="kpi-val">${models.length}</span>
        <span class="kpi-lbl">${escHtml(fwTri('Installed models', 'Modèles installés', 'Modelos instalados'))}</span>
      </div>
      <div class="adm-store-kpi-card">
        <span class="kpi-val">${activeTasksCnt} / ${tasks.length}</span>
        <span class="kpi-lbl">${escHtml(fwTri('Active auto-tasks', 'Tâches auto actives', 'Tareas auto activas'))}</span>
      </div>
      <div class="adm-store-kpi-card is-action">
        ${ai.ready
          ? `<button type="button" class="btn-win" onclick="if(typeof openAiWindow==='function') openAiWindow()">✨ ${escHtml(fwTri('Open IsrBox AI', 'Ouvrir IsrBox AI', 'Abrir IsrBox AI'))}</button>`
          : (!ai.installed
            ? `<button type="button" class="btn-win" onclick="admAiInstall(this)">⬇️ ${escHtml(fwTri('Install Local AI (Ollama)', 'Installer IA Locale (Ollama)', 'Instalar IA Local'))}</button>`
            : `<button type="button" class="btn-win" onclick="admAiService('start')">▶️ ${escHtml(fwTri('Start Ollama', 'Démarrer Ollama', 'Iniciar Ollama'))}</button>`)}
        <small>${hwBadge}</small>
      </div>
    </div>

    ${pullBarHtml}
    ${subTabsBar}
    ${bodyHtml}
  `;
}

window.admAiInstall = admAiInstall;
window.admAiService = admAiService;
window.admAiPullModel = admAiPullModel;
window.admAiPullCustom = admAiPullCustom;
window.admAiDeleteModel = admAiDeleteModel;
window.admAiSaveConfig = admAiSaveConfig;
window.admAiOnModeChange = admAiOnModeChange;
window.admAiPost = admAiPost;
window.admAiSetSubTab = admAiSetSubTab;
window.admAiAddPresetTask = admAiAddPresetTask;
window.admAiEditTask = admAiEditTask;
window.admAiCancelEditTask = admAiCancelEditTask;
window.admAiSaveTaskForm = admAiSaveTaskForm;
window.admAiTaskToggle = admAiTaskToggle;
window.admAiTaskDelete = admAiTaskDelete;
window.admAiTaskRunNow = admAiTaskRunNow;
window.admAiOpenReport = admAiOpenReport;
window.admAiDeleteRun = admAiDeleteRun;
window.admAiOnTaskFormChange = admAiOnTaskFormChange;

/* ============================================================================
   BACKUP STUDIO v3 — KPIs, Live Async Progress, Restore Assistant,
   SHA-256 Verification, Lock/Notes, AES-256 Crypto, Import & Off-site 3-2-1
   ============================================================================ */

window._bkpFilter = window._bkpFilter || 'all';
window._bkpPollTimer = null;

function bkpFmtBytes(bytes) {
  const b = Number(bytes || 0);
  if (!b || b <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let idx = 0;
  let val = b;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function bkpRelativeTime(tsSec) {
  const t0 = Number(tsSec || 0);
  if (!t0) return '—';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - t0);
  if (diff < 60) return fwTri('Just now', 'À l’instant', 'Ahora mismo');
  if (diff < 3600) {
    const m = Math.floor(diff / 60);
    return fwTri(`${m} min ago`, `Il y a ${m} min`, `Hace ${m} min`);
  }
  if (diff < 86400) {
    const h = Math.floor(diff / 3600);
    return fwTri(`${h}h ago`, `Il y a ${h} h`, `Hace ${h} h`);
  }
  const d = Math.floor(diff / 86400);
  return fwTri(`${d}d ago`, `Il y a ${d} j`, `Hace ${d} d`);
}

function bkpComputeNextScheduled(sched) {
  const timeStr = String((sched && sched.time) || '02:30');
  const m = timeStr.match(/^(\d{1,2}):(\d{2})$/);
  const hh = m ? parseInt(m[1], 10) : 2;
  const mm = m ? parseInt(m[2], 10) : 30;
  const rawDays = String((sched && sched.days) || '*');
  const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayNamesFr = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const allowed = rawDays === '*' ? new Set(dayNamesEn) : new Set(rawDays.split(',').map(s => s.trim()).filter(Boolean));
  if (!allowed.size) return fwTri('Disabled', 'Désactivée', 'Desactivada');

  const now = new Date();
  for (let offset = 0; offset <= 7; offset++) {
    const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hh, mm, 0);
    if (cand.getTime() <= now.getTime()) continue;
    const dow = cand.getDay();
    if (allowed.has(dayNamesEn[dow])) {
      const hm = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      if (offset === 0) return fwTri(`Today at ${hm}`, `Aujourd’hui à ${hm}`, `Hoy a las ${hm}`);
      if (offset === 1) return fwTri(`Tomorrow at ${hm}`, `Demain à ${hm}`, `Mañana a las ${hm}`);
      return `${fwTri(dayNamesEn[dow], dayNamesFr[dow], dayNamesEn[dow])} · ${hm}`;
    }
  }
  return timeStr;
}

function bkpRenderLiveJobHtml(job) {
  if (!job) return '';
  if (job.running) {
    const pct = Math.max(4, Math.min(99, Number(job.pct || 8)));
    const dur = job.started_at ? Math.max(0, Math.round(Date.now() / 1000 - Number(job.started_at))) : Math.round(Number(job.duration_sec || 0));
    return `
      <div class="bkp-job-bar running">
        <div class="bkp-job-top">
          <span>⏳ <strong>${escHtml(fwTri('Backup in progress', 'Sauvegarde en cours', 'Copia en progreso'))}</strong> — ${escHtml(job.label || '…')}</span>
          <span>${escHtml(String(job.step_num || 1))}/${escHtml(String(job.total_steps || 5))} · ${pct}% · ${dur}s</span>
        </div>
        <div class="bar" style="height:8px;margin-top:6px"><div style="width:${pct}%;transition:width .35s ease"></div></div>
      </div>`;
  }
  if (job.ok === false && job.error && job.finished_at && (Date.now() / 1000 - Number(job.finished_at)) < 300) {
    return `
      <div class="bkp-job-bar err">
        <div class="bkp-job-top">
          <span>❌ <strong>${escHtml(fwTri('Last backup failed', 'Dernière sauvegarde échouée', 'Última copia fallida'))} :</strong> ${escHtml(job.error)}</span>
          <button type="button" class="btn-win sec" style="padding:2px 8px;font-size:.74rem" onclick="this.closest('.bkp-job-bar').remove()">✕</button>
        </div>
      </div>`;
  }
  return '';
}

function bkpStartProgressPoll(meta) {
  if (window._bkpPollTimer) return;
  window._bkpPollTimer = setInterval(async () => {
    if (document.visibilityState === 'hidden') return;
    try {
      const r = await fetch('/api/admin.php?ajax_admin_backup_progress=1');
      const j = await r.json();
      if (!j || !j.ok || !j.job) return;
      const job = j.job;
      if (adminStatusData && adminStatusData.backup_meta) {
        adminStatusData.backup_meta.job = job;
      }
      const slot = document.getElementById('bkp-live-job-slot');
      if (slot) slot.innerHTML = bkpRenderLiveJobHtml(job);
      if (!job.running) {
        clearInterval(window._bkpPollTimer);
        window._bkpPollTimer = null;
        if (job.ok === true) {
          showToast('✅ ' + (job.label || fwTri('Backup completed!', 'Sauvegarde terminée !', '¡Copia completada!')), 'ok');
        } else if (job.ok === false && job.error) {
          showToast('❌ ' + job.error, 'err');
        }
        const admWin = meta || Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
        if (admWin && typeof refreshAdminStatus === 'function') {
          await refreshAdminStatus(admWin, { silent: true });
        }
      }
    } catch (_) {}
  }, 1200);
}

function bkpSetFilter(f) {
  window._bkpFilter = f || 'all';
  const admWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  if (admWin && typeof renderAdminHub === 'function') renderAdminHub(admWin);
}

function renderBackupsAdminTab(d, meta) {
  const backups = d.backups || [];
  const bDisk = d.backup_disk || {};
  const bMeta = d.backup_meta || {};
  const dedup = bMeta.dedup || {};
  const offsite = bMeta.offsite || {};
  const job = bMeta.job || {};

  const curDays = (d.schedule?.days || '*') === '*' ? WEEK_DAYS.map(x => x[0]) : String(d.schedule.days).split(',');
  const dayChecks = WEEK_DAYS.map(([en]) => `<label class="day-chk"><input type="checkbox" name="sched_days[]" value="${en}" ${curDays.includes(en) ? 'checked' : ''}> ${escHtml(t('day_' + en.toLowerCase()))}</label>`).join('');

  const diskPct = Number(bDisk.used_pct || 0);
  const diskCls = diskPct >= 90 ? 'crit' : (diskPct >= 75 ? 'warn' : '');
  const realB = Number(dedup.real_bytes || 0);
  const appB = Number(dedup.apparent_bytes || 0);
  const savedPct = Number(dedup.saved_pct || 0);
  const dedupVal = realB > 0 ? bkpFmtBytes(realB) : (backups[0]?.data_size || '0 o');
  const dedupSub = appB > realB
    ? `${fwTri('vs', 'vs', 'vs')} ${bkpFmtBytes(appB)} ${fwTri('apparent', 'apparents', 'aparentes')} · -${savedPct}%`
    : `${backups.length} ${fwTri('snapshot(s)', 'instantané(s)', 'instantánea(s)')}`;

  const latest = backups[0] || null;
  const lastVal = latest ? bkpRelativeTime(latest.created_ts) : fwTri('None', 'Aucune', 'Ninguna');
  const lastSub = latest
    ? `${latest.name}${latest.duration_sec ? ` · ${latest.duration_sec}s` : ''}`
    : fwTri('Create your first backup', 'Créez votre première sauvegarde', 'Crea tu primera copia');

  const nextRun = bkpComputeNextScheduled(d.schedule);
  const offSub = offsite.enabled
    ? `☁️ ${fwTri('Off-site ON', 'Hors-site actif', 'Remoto ON')} (${offsite.host || ''})`
    : fwTri('Local disk only', 'Disque local uniquement', 'Solo disco local');

  // Filter counts
  const cntAll = backups.length;
  const cntMan = backups.filter(b => !b.is_auto).length;
  const cntAuto = backups.filter(b => b.is_auto).length;
  const cntLock = backups.filter(b => b.locked).length;
  const activeFilter = window._bkpFilter || 'all';
  const filtered = backups.filter(b => {
    if (activeFilter === 'manual') return !b.is_auto;
    if (activeFilter === 'auto') return !!b.is_auto;
    if (activeFilter === 'locked') return !!b.locked;
    return true;
  });

  const rowsHtml = filtered.map(bk => {
    const bId = parseInt(bk.id, 10);
    const uList = bk.saved_users || [];
    const gList = bk.saved_groups || [];
    const comps = Array.isArray(bk.components) ? bk.components : [];
    const isV2 = !!bk.is_v2;
    const hasDb = !!bk.has_db;
    const safeName = escHtml(bk.name || '');

    const compBadges = [];
    if (hasDb) compBadges.push(`<span class="tip-badge">🗄️ SQL<span class="tip-box">MariaDB (${escHtml(String(bk.db_tables || '?'))} tables · ${escHtml(String(bk.db_size_kb || 0))} Ko)</span></span>`);
    if (comps.includes('wireguard')) compBadges.push(`<span class="tip-badge">🔒 VPN<span class="tip-box">WireGuard (/etc/wireguard)</span></span>`);
    if (comps.includes('firewall')) compBadges.push(`<span class="tip-badge">🛡️ FW<span class="tip-box">Firewall (/etc/iptables)</span></span>`);
    if (comps.includes('ssl')) compBadges.push(`<span class="tip-badge">🔐 SSL<span class="tip-box">Certificats SSL / CA / Let’s Encrypt</span></span>`);
    if (comps.includes('modules')) compBadges.push(`<span class="tip-badge">🧩 Mod.<span class="tip-box">Modules (WebDAV, Office, QuickConnect, Firefox, IA)</span></span>`);

    const vBadge = bk.verify_ok === true
      ? `<span class="bkp-mini-ok" title="${escHtml(fwTri('Verified on', 'Vérifiée le', 'Verificada el') + ' ' + (bk.verified_at || ''))}">✅ ${escHtml(fwTri('Verified', 'Vérifiée', 'OK'))}</span>`
      : (bk.verify_ok === false
        ? `<span class="bkp-mini-err" title="${escHtml(bk.verified_at || '')}">⚠️ ${escHtml(fwTri('Check failed', 'Erreur', 'Error'))}</span>`
        : '');
    const durTag = bk.duration_sec > 0 ? `<span class="bkp-mini-muted">⏱️ ${escHtml(String(bk.duration_sec))}s</span>` : '';
    const noteHtml = bk.note
      ? `<div class="bkp-note-line" onclick="bkpEditNote(${bId})" title="${escHtml(fwTri('Click to edit note', 'Cliquer pour modifier la note', 'Editar nota'))}">📝 ${escHtml(bk.note)}</div>`
      : `<button type="button" class="bkp-add-note-btn" onclick="bkpEditNote(${bId})">+ ${escHtml(fwTri('note', 'note', 'nota'))}</button>`;

    return `<tr class="${bk.locked ? 'bkp-row-locked' : ''}">
      <td>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <strong>${safeName}</strong>
          ${isV2 ? '<span class="tag" style="font-size:.66rem;padding:1px 5px">v2</span>' : ''}
          ${bk.locked ? `<span class="tag" style="font-size:.68rem;padding:1px 6px;border-color:var(--win-accent);color:var(--win-accent)">📌 ${escHtml(fwTri('Locked', 'Verrouillée', 'Fija'))}</span>` : ''}
        </div>
        ${noteHtml}
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:3px">
          ${durTag}
          ${vBadge}
          ${bk.sha256 ? `<span class="bkp-mini-muted" title="SHA-256: ${escHtml(bk.sha256)}">🔑 ${escHtml(bk.sha256.slice(0, 8))}…</span>` : ''}
        </div>
      </td>
      <td><span class="tag ${bk.is_auto ? 'plan' : ''}">${escHtml(bk.is_auto ? t('bkp_auto') : t('bkp_man'))}</span></td>
      <td>
        <div style="display:flex;flex-wrap:wrap;gap:4px">
          <span class="tip-badge">👤 ${uList.length}${uList.length ? `<span class="tip-box">${escHtml(uList.join(', '))}</span>` : ''}</span>
          <span class="tip-badge">👥 ${gList.length}${gList.length ? `<span class="tip-box">${escHtml(gList.join(', '))}</span>` : ''}</span>
          ${compBadges.join('')}
        </div>
      </td>
      <td>
        <small>
          <strong>${escHtml(bk.data_size)}</strong><br>
          <span style="color:var(--win-muted)">${isV2 ? 'Bundle' : 'Conf'}: ${escHtml(bk.conf_kb)} Ko</span>
        </small>
      </td>
      <td>
        <div class="bkp-act-row">
          <button type="button" class="btn-win" style="padding:5px 11px;font-size:.79rem" onclick="bkpOpenRestoreModal(${bId})">🔄 ${escHtml(fwTri('Restore…', 'Restaurer…', 'Restaurar…'))}</button>
          <button type="button" class="btn-win sec bkp-ico-btn" onclick="bkpOpenDownloadModal(${bId})" title="${escHtml(fwTri('Download bundle (.tar.gz / AES-256 encrypted)', 'Télécharger le bundle (.tar.gz ou chiffré AES-256)', 'Descargar paquete'))}">📦</button>
          <button type="button" class="btn-win sec bkp-ico-btn" onclick="bkpVerify(${bId}, this)" title="${escHtml(fwTri('Verify integrity (SHA-256 + Archive + SQL)', 'Vérifier l’intégrité (SHA-256 + Archive + SQL)', 'Verificar integridad'))}">✅</button>
          <button type="button" class="btn-win sec bkp-ico-btn" onclick="bkpToggleLock(${bId}, ${bk.locked ? '0' : '1'})" title="${escHtml(bk.locked ? fwTri('Unlock backup', 'Déverrouiller', 'Desbloquear') : fwTri('Lock backup (prevent deletion & rotation)', 'Verrouiller (protège contre suppression & rotation)', 'Bloquear copia'))}">${bk.locked ? '🔓' : '📌'}</button>
          <button type="button" class="btn-win danger bkp-ico-btn" ${bk.locked ? 'disabled style="opacity:.4;cursor:not-allowed"' : `onclick="bkpDelete(${bId}, '${safeName}')"`} title="${escHtml(bk.locked ? fwTri('Unlock before deleting', 'Déverrouillez avant de supprimer', 'Desbloquea primero') : t('cmd_del'))}">🗑️</button>
        </div>
      </td>
    </tr>`;
  }).join('') || `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--win-muted)">${escHtml(fwTri('No backups match this filter.', 'Aucune sauvegarde dans ce filtre.', 'No hay copias en este filtro.'))}</td></tr>`;

  const mkFilterBtn = (key, label, count) =>
    `<button type="button" class="btn-win ${activeFilter === key ? '' : 'sec'}" style="padding:4px 10px;font-size:.76rem" onclick="bkpSetFilter('${key}')">${escHtml(label)} <span style="opacity:.8">(${count})</span></button>`;

  const offLastBadge = offsite.last_run
    ? `<span class="tag" style="font-size:.74rem;${offsite.last_ok === false ? 'border-color:#ef4444;color:#ef4444' : 'border-color:#22c55e;color:#22c55e'}">${offsite.last_ok === false ? '⚠️' : '✅'} ${escHtml(offsite.last_run)} — ${escHtml(offsite.last_msg || '')}</span>`
    : `<small style="color:var(--win-muted)">${escHtml(fwTri('Never synchronized yet.', 'Jamais synchronisé.', 'Aún no sincronizado.'))}</small>`;

  return `
    <div class="mon-meta-strip" style="margin-bottom:14px">
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">💾</span>
        <div class="mon-meta-txt" style="width:100%">
          <span class="mon-meta-lbl">${escHtml(fwTri('Backup Disk', 'Disque Sauvegarde', 'Disco Copias'))}</span>
          <span class="mon-meta-val">${escHtml(String(bDisk.used_gb ?? 0))} / ${escHtml(String(bDisk.total_gb ?? 0))} Go <small style="font-weight:500;color:var(--win-muted)">(${diskPct}%)</small></span>
          <div class="bar ${diskCls}" style="height:5px;margin:4px 0 2px"><div style="width:${diskPct}%"></div></div>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(fwTri('Free', 'Libre', 'Libre'))}: ${escHtml(String(bDisk.free_gb ?? 0))} Go · ${escHtml(bDisk.path || '/mnt/backup-data')}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">📦</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Real Deduplicated Size', 'Espace réel dédupliqué', 'Espacio real deduplicado'))}</span>
          <span class="mon-meta-val">${escHtml(dedupVal)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(dedupSub)}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">🕒</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Last Backup', 'Dernière sauvegarde', 'Última copia'))}</span>
          <span class="mon-meta-val">${escHtml(lastVal)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(lastSub)}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">📅</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Next Scheduled', 'Prochaine planifiée', 'Próxima programada'))}</span>
          <span class="mon-meta-val">${escHtml(nextRun)}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(offSub)}</span>
        </div>
      </div>
    </div>

    <div id="bkp-live-job-slot">${bkpRenderLiveJobHtml(job)}</div>

    <div class="card">
      <div class="card-header" style="flex-wrap:wrap;gap:10px">
        <div>
          <h2>💾 ${escHtml(t('adm_bkp_h'))}</h2>
          <small style="color:var(--win-muted)">${escHtml(fwTri('100% Complete v2: Files + Samba + Full MariaDB SQL + WireGuard/Firewall/SSL/Modules', 'Sauvegarde 100 % complète v2 : Fichiers + Samba + MariaDB SQL + WireGuard/Firewall/SSL/Modules', 'Copia 100 % completa v2'))}</small>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn-win sec" onclick="bkpOpenImportModal()">📥 ${escHtml(fwTri('Import Bundle', 'Importer un bundle', 'Importar paquete'))}</button>
          <button type="button" class="btn-win" onclick="bkpOpenCreateModal()">+ ${escHtml(fwTri('New Backup', 'Nouvelle sauvegarde', 'Nueva copia'))}</button>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${mkFilterBtn('all', fwTri('All', 'Toutes', 'Todas'), cntAll)}
          ${mkFilterBtn('manual', fwTri('Manual', 'Manuelles', 'Manuales'), cntMan)}
          ${mkFilterBtn('auto', fwTri('Scheduled', 'Planifiées', 'Programadas'), cntAuto)}
          ${mkFilterBtn('locked', '📌 ' + fwTri('Locked', 'Verrouillées', 'Fijas'), cntLock)}
        </div>
        <small style="color:var(--win-muted)">${escHtml(fwTri('Standalone recovery files saved in .isrbox-system/', 'Copie autonome de reprise enregistrée dans .isrbox-system/', 'Copia autónoma en .isrbox-system/'))}</small>
      </div>

      <table class="win-table">
        <colgroup><col style="width:28%"><col style="width:10%"><col style="width:22%"><col style="width:12%"><col style="width:28%"></colgroup>
        <thead>
          <tr>
            <th>${escHtml(t('th_bkp'))}</th>
            <th>Type</th>
            <th>${escHtml(t('th_inc'))}</th>
            <th>${escHtml(t('col_size'))}</th>
            <th>${escHtml(fwTri('Actions', 'Actions', 'Acciones'))}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <div class="two-col" style="margin-top:14px">
      <div class="card">
        <div class="card-header"><h2>📅 ${escHtml(t('adm_sch_h'))}</h2></div>
        <form onsubmit="handleAdminForm(event, this)">
          <input type="hidden" name="sub_action" value="set_schedule">
          <div class="day-grid">${dayChecks}</div>
          <div class="act-row" style="margin-top:12px">
            <input type="time" name="sched_time" value="${escHtml(d.schedule?.time || '02:30')}" required style="width:120px">
            <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
          </div>
        </form>
      </div>
      <div class="card">
        <div class="card-header"><h2>♻️ ${escHtml(t('adm_ret_h'))}</h2></div>
        <form onsubmit="handleAdminForm(event, this)" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <input type="hidden" name="sub_action" value="set_retention">
          <label style="font-size:.86rem">${escHtml(t('lbl_ret'))}</label>
          <input type="number" name="count" min="1" max="365" value="${parseInt(d.retention?.count || 10, 10)}" style="width:88px;flex:0 0 88px">
          <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
        </form>
        <p style="margin:10px 0 0;font-size:.78rem;color:var(--win-muted)">
          📌 ${escHtml(fwTri('Locked backups and manual backups are never purged by automatic rotation.', 'Les sauvegardes verrouillées (📌) et manuelles ne sont jamais supprimées par la rotation automatique.', 'Las copias fijadas y manuales nunca se purgan.'))}
        </p>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-header" style="flex-wrap:wrap;gap:8px">
        <div>
          <h2>☁️ ${escHtml(fwTri('Off-site Synchronization (3-2-1 Rule · SSH / rsync)', 'Synchronisation Hors-Site (Règle 3-2-1 · SSH / rsync)', 'Sincronización Remota (Regla 3-2-1 · SSH / rsync)'))}</h2>
          <small style="color:var(--win-muted)">${escHtml(fwTri('Replicate your latest backup automatically to a remote NAS or Linux server over SSH.', 'Répliquez automatiquement votre dernière sauvegarde vers un autre NAS ou serveur distant via SSH.', 'Replica automáticamente tu copia a otro servidor vía SSH.'))}</small>
        </div>
        ${offLastBadge}
      </div>
      <form onsubmit="bkpSaveOffsite(event, this)">
        <div class="bkp-offsite-grid">
          <label class="bkp-field">
            <span>${escHtml(fwTri('Status', 'Activation', 'Estado'))}</span>
            <label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer">
              <input type="checkbox" name="enabled" value="1" ${offsite.enabled ? 'checked' : ''}>
              <span>${escHtml(fwTri('Enable off-site sync', 'Activer la synchro hors-site', 'Activar sincronización remota'))}</span>
            </label>
          </label>
          <label class="bkp-field">
            <span>${escHtml(fwTri('Remote SSH Host / IP', 'Hôte / IP distante', 'Host / IP remoto'))}</span>
            <input type="text" name="host" value="${escHtml(offsite.host || '')}" placeholder="nas-backup.local ou 192.168.1.50">
          </label>
          <label class="bkp-field">
            <span>${escHtml(fwTri('SSH Port', 'Port SSH', 'Puerto SSH'))}</span>
            <input type="number" name="port" min="1" max="65535" value="${parseInt(offsite.port || 22, 10)}">
          </label>
          <label class="bkp-field">
            <span>${escHtml(fwTri('SSH User', 'Utilisateur SSH', 'Usuario SSH'))}</span>
            <input type="text" name="user" value="${escHtml(offsite.user || '')}" placeholder="backup">
          </label>
          <label class="bkp-field">
            <span>${escHtml(fwTri('Remote Destination Path', 'Dossier distant', 'Ruta remota'))}</span>
            <input type="text" name="remote_path" value="${escHtml(offsite.remote_path || '/backups/isrbox')}" placeholder="/backups/isrbox">
          </label>
          <label class="bkp-field">
            <span>${escHtml(fwTri('Sync Scope', 'Contenu synchronisé', 'Contenido'))}</span>
            <select name="sync_mode">
              <option value="system_only" ${offsite.sync_mode !== 'full' ? 'selected' : ''}>${escHtml(fwTri('SQL + System Configs only (fast)', 'SQL + Configs système seuls (rapide)', 'Solo SQL + Configs (rápido)'))}</option>
              <option value="full" ${offsite.sync_mode === 'full' ? 'selected' : ''}>${escHtml(fwTri('Complete (Files + SQL + Configs)', 'Complet (Fichiers + SQL + Configs)', 'Completo (Archivos + SQL + Configs)'))}</option>
            </select>
          </label>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin:10px 0;font-size:.84rem;cursor:pointer">
          <input type="checkbox" name="auto_after_backup" value="1" ${offsite.auto_after_backup !== false ? 'checked' : ''}>
          <span>${escHtml(fwTri('Run automatically after each backup', 'Lancer automatiquement après chaque sauvegarde', 'Ejecutar automáticamente tras cada copia'))}</span>
        </label>
        ${offsite.pub_key ? `
          <div style="margin:10px 0;padding:9px 11px;border-radius:8px;border:1px solid var(--win-border);background:var(--win-layer)">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px">
              <small style="font-weight:700">🔑 ${escHtml(fwTri('IsrBox SSH Public Key (paste into remote ~/.ssh/authorized_keys)', 'Clé publique SSH IsrBox (à ajouter dans ~/.ssh/authorized_keys du serveur distant)', 'Clave pública SSH IsrBox'))}</small>
              <button type="button" class="btn-win sec" style="padding:3px 9px;font-size:.74rem" onclick="bkpCopyOffsiteKey(this)" data-key="${escHtml(offsite.pub_key)}">📋 ${escHtml(fwTri('Copy key', 'Copier la clé', 'Copiar clave'))}</button>
            </div>
            <code style="display:block;font-size:.72rem;word-break:break-all;color:var(--win-muted)">${escHtml(offsite.pub_key)}</code>
          </div>` : ''}
        <div class="act-row" style="margin-top:10px;gap:8px">
          <button type="submit" class="btn-win">💾 ${escHtml(t('btn_save'))}</button>
          <button type="button" class="btn-win sec" onclick="bkpTestOffsite(this)">🔌 ${escHtml(fwTri('Test SSH', 'Tester SSH', 'Probar SSH'))}</button>
          <button type="button" class="btn-win sec" onclick="bkpRunOffsite(this)">☁️ ${escHtml(fwTri('Sync now', 'Synchroniser maintenant', 'Sincronizar ahora'))}</button>
        </div>
      </form>
    </div>`;
}

function bkpCloseModal() {
  const m = document.getElementById('isrbox-bkp-modal');
  if (m) m.remove();
}

function bkpMountModal(title, bodyHtml, widthPx = 620) {
  bkpCloseModal();
  const ov = document.createElement('div');
  ov.id = 'isrbox-bkp-modal';
  ov.className = 'bkp-modal-overlay';
  ov.onclick = (ev) => { if (ev.target === ov) bkpCloseModal(); };
  ov.innerHTML = `
    <div class="bkp-modal-box" style="max-width:${widthPx}px" onclick="event.stopPropagation()">
      <div class="bkp-modal-head">
        <h3>${title}</h3>
        <button type="button" class="btn-win sec" style="padding:3px 9px" onclick="bkpCloseModal()">✕</button>
      </div>
      <div class="bkp-modal-body">${bodyHtml}</div>
    </div>`;
  document.body.appendChild(ov);
  return ov;
}

function bkpOpenCreateModal() {
  const html = `
    <p style="margin:0 0 10px;font-size:.84rem;color:var(--win-muted)">
      ${escHtml(fwTri(
        'Runs in background with live progress: Files (incremental hard-links), Samba accounts, Full MariaDB SQL dump, WireGuard/Firewall/SSL/Modules configs & SHA-256 checksum.',
        'S’exécute en arrière-plan avec barre de progression en direct : Fichiers (liens durs incrémentaux), comptes Samba, dump SQL MariaDB complet, configs WireGuard/Firewall/SSL/Modules et empreinte SHA-256.',
        'Se ejecuta en segundo plano con progreso en vivo.'
      ))}
    </p>
    <label class="bkp-field" style="margin-bottom:10px">
      <span>📝 ${escHtml(fwTri('Optional note / label', 'Note / libellé optionnel', 'Nota opcional'))}</span>
      <input type="text" id="bkp-new-note" maxlength="200" placeholder="${escHtml(fwTri('e.g. Before v0.49 update', 'ex. Avant mise à jour ou migration', 'ej. Antes de actualizar'))}">
    </label>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
      <button type="button" class="btn-win sec" style="padding:3px 8px;font-size:.74rem" onclick="document.getElementById('bkp-new-note').value='Avant mise à jour'">Avant mise à jour</button>
      <button type="button" class="btn-win sec" style="padding:3px 8px;font-size:.74rem" onclick="document.getElementById('bkp-new-note').value='Avant modif réseau / sécurité'">Avant modif réseau</button>
      <button type="button" class="btn-win sec" style="padding:3px 8px;font-size:.74rem" onclick="document.getElementById('bkp-new-note').value='Archive mensuelle'">Archive mensuelle</button>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px">
      <button type="button" class="btn-win sec" onclick="bkpCloseModal()">${escHtml(fwTri('Cancel', 'Annuler', 'Cancelar'))}</button>
      <button type="button" class="btn-win" onclick="bkpLaunchAsync(this)">🚀 ${escHtml(fwTri('Start Backup', 'Lancer la sauvegarde', 'Iniciar copia'))}</button>
    </div>`;
  bkpMountModal('💾 ' + escHtml(fwTri('New Complete Backup', 'Nouvelle sauvegarde complète', 'Nueva copia completa')), html, 520);
  const inp = document.getElementById('bkp-new-note');
  if (inp) inp.focus();
}

async function bkpLaunchAsync(btn) {
  const noteEl = document.getElementById('bkp-new-note');
  const note = noteEl ? noteEl.value.trim() : '';
  if (btn) btn.disabled = true;
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'backup_start');
    fd.append('note', note);
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok) {
      bkpCloseModal();
      showToast('🚀 ' + (j.message || 'Sauvegarde lancée…'), 'ok');
      const slot = document.getElementById('bkp-live-job-slot');
      if (slot && j.job) slot.innerHTML = bkpRenderLiveJobHtml(j.job);
      const admWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
      bkpStartProgressPoll(admWin);
    } else {
      showToast(j.error || 'Error', 'err');
    }
  } catch (e) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function bkpOpenRestoreModal(backupId) {
  const bk = ((adminStatusData && adminStatusData.backups) || []).find(x => Number(x.id) === Number(backupId));
  if (!bk) return;
  const bId = parseInt(bk.id, 10);
  const safeName = escHtml(bk.name || '');
  const uList = bk.saved_users || [];
  const gList = bk.saved_groups || [];
  const userOpts = uList.map(u => `<option value="user:${escHtml(u)}">👤 ${escHtml(u)}</option>`).join('');
  const shareOpts = `<option value="public">🌐 Public</option>` + gList.map(g => `<option value="group:${escHtml(g)}">👥 ${escHtml(g)}</option>`).join('');

  const html = `
    <div style="margin-bottom:12px;font-size:.82rem;color:var(--win-muted)">
      ${escHtml(fwTri('Backup', 'Sauvegarde', 'Copia'))} : <strong style="color:var(--win-text)">${safeName}</strong>
      ${bk.note ? ` · <em>${escHtml(bk.note)}</em>` : ''}
      · ${escHtml(bk.data_size)}
    </div>
    <div class="bkp-restore-grid">
      <div class="bkp-rest-card">
        <div class="bkp-rest-title">⚡ ${escHtml(fwTri('Full Data + Apps SQL', 'Fichiers + Samba + MariaDB', 'Archivos + Samba + MariaDB'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Restores all files, Samba accounts/groups AND MariaDB apps (Mail, Contacts, Calendar, Prefs, 2FA, App Store, AI).', 'Restaure tous les fichiers, comptes/groupes Samba ET la base MariaDB (Mails, Contacts, Calendrier, Préfs, 2FA, App Store, IA).', 'Restaura archivos, Samba y MariaDB.'))}</div>
        <button type="button" class="btn-win" onclick="bkpRunRestore(${bId}, 'all', '', '${safeName}')">${escHtml(fwTri('Restore Data + SQL', 'Restaurer Données + SQL', 'Restaurar Datos + SQL'))}</button>
      </div>
      <div class="bkp-rest-card ${bk.has_sys ? '' : 'disabled'}">
        <div class="bkp-rest-title">🔥 ${escHtml(fwTri('100% Complete (+ System)', '100 % Complet (+ Système)', '100 % Completo (+ Sistema)'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Everything above PLUS WireGuard VPN, Firewall iptables, SSL/CA certificates & module configs.', 'Tout ce qui précède PLUS WireGuard VPN, Firewall iptables, certificats SSL/CA et configs modules.', 'Todo lo anterior más VPN, Firewall, SSL y Módulos.'))}</div>
        <button type="button" class="btn-win danger" ${bk.has_sys ? `onclick="bkpRunRestore(${bId}, 'all_with_sys', '', '${safeName}')"` : 'disabled'}>${escHtml(fwTri('100% Full Restore', 'Restauration 100 %', 'Restauración 100 %'))}</button>
      </div>
      <div class="bkp-rest-card ${bk.has_db ? '' : 'disabled'}">
        <div class="bkp-rest-title">🗄️ ${escHtml(fwTri('MariaDB Database Only', 'Base MariaDB seule', 'Solo Base MariaDB'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Restores Mail, Contacts, Calendar, Prefs, 2FA, App Store & AI without touching user files.', 'Restaure Mails, Contacts, Calendrier, Préférences, 2FA, App Store & IA sans toucher aux fichiers.', 'Solo base de datos sin tocar archivos.'))}</div>
        <button type="button" class="btn-win sec" ${bk.has_db ? `onclick="bkpRunRestore(${bId}, 'db_only', '', '${safeName}')"` : 'disabled'}>${escHtml(fwTri('Restore MariaDB', 'Restaurer MariaDB', 'Restaurar MariaDB'))}</button>
      </div>
      <div class="bkp-rest-card ${bk.has_sys ? '' : 'disabled'}">
        <div class="bkp-rest-title">🔧 ${escHtml(fwTri('System Configs Only', 'Configs système seules', 'Solo Configs Sistema'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Restores WireGuard VPN, Firewall, SSL/CA & Module configs without touching files or SQL.', 'Restaure WireGuard VPN, Firewall, SSL/CA & Modules sans toucher aux fichiers ni à MariaDB.', 'Solo configuraciones de sistema.'))}</div>
        <button type="button" class="btn-win sec" ${bk.has_sys ? `onclick="bkpRunRestore(${bId}, 'sys_only', '', '${safeName}')"` : 'disabled'}>${escHtml(fwTri('Restore System', 'Restaurer Système', 'Restaurar Sistema'))}</button>
      </div>
      <div class="bkp-rest-card ${uList.length ? '' : 'disabled'}">
        <div class="bkp-rest-title">👤 ${escHtml(fwTri('Single User', 'Un utilisateur précis', 'Un usuario'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Restores home files, cached mail attachments, quota & Samba account for one user.', 'Restaure le dossier personnel, cache PJ mail, quota et compte Samba d’un utilisateur.', 'Restaura archivos y cuenta de un usuario.'))}</div>
        <div style="display:flex;gap:6px">
          <select id="bkp-rest-user-sel" style="flex:1">${userOpts || '<option value="">—</option>'}</select>
          <button type="button" class="btn-win sec" ${uList.length ? `onclick="bkpRunRestoreSelect(${bId}, 'bkp-rest-user-sel', '${safeName}')"` : 'disabled'}>OK</button>
        </div>
      </div>
      <div class="bkp-rest-card">
        <div class="bkp-rest-title">📂 ${escHtml(fwTri('Single Share (Public / Group)', 'Un partage (Public / Groupe)', 'Una carpeta compartida'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Restores Public or one shared group folder & its permissions.', 'Restaure le dossier Public ou un partage de groupe et ses droits.', 'Restaura Public o un grupo.'))}</div>
        <div style="display:flex;gap:6px">
          <select id="bkp-rest-share-sel" style="flex:1">${shareOpts}</select>
          <button type="button" class="btn-win sec" onclick="bkpRunRestoreSelect(${bId}, 'bkp-rest-share-sel', '${safeName}')">OK</button>
        </div>
      </div>
    </div>`;
  bkpMountModal('🔄 ' + escHtml(fwTri('Restore Assistant', 'Assistant de Restauration', 'Asistente de Restauración')), html, 740);
}

function bkpRunRestoreSelect(backupId, selectId, safeName) {
  const sel = document.getElementById(selectId);
  if (!sel || !sel.value) return;
  const val = sel.value;
  if (val.startsWith('user:')) bkpRunRestore(backupId, 'user', val.slice(5), safeName);
  else if (val.startsWith('group:')) bkpRunRestore(backupId, 'group', val.slice(6), safeName);
  else bkpRunRestore(backupId, 'public', 'Public', safeName);
}

function bkpRunRestore(backupId, scope, target, safeName) {
  const fakeForm = document.createElement('form');
  const scopeVal = scope === 'user' ? `user:${target}` : (scope === 'group' ? `group:${target}` : scope);
  fakeForm.innerHTML = `<input name="sub_action" value="restore"><input name="backup_id" value="${backupId}"><input name="restore_scope" value="${escHtml(scopeVal)}">`;
  const fakeEv = { preventDefault() {} };
  const ok = admConfirmRestore(fakeEv, fakeForm, scope, target, safeName);
  if (ok !== false) bkpCloseModal();
  else bkpCloseModal();
}

function bkpOpenDownloadModal(backupId) {
  const bk = ((adminStatusData && adminStatusData.backups) || []).find(x => Number(x.id) === Number(backupId));
  if (!bk) return;
  const bId = parseInt(bk.id, 10);
  const html = `
    <p style="margin:0 0 12px;font-size:.84rem;color:var(--win-muted)">
      ${escHtml(fwTri(
        'Contains Samba accounts, full MariaDB SQL dump, WireGuard, Firewall, SSL/CA & Module configs — ready for bare-metal disaster recovery.',
        'Contient les comptes Samba, le dump SQL complet MariaDB, WireGuard, Firewall, SSL/CA et configs Modules — prêt pour reprise sur un serveur neuf.',
        'Contiene Samba, volcado SQL MariaDB, VPN, Firewall, SSL y Módulos.'
      ))}
    </p>
    <div class="bkp-restore-grid" style="grid-template-columns:1fr 1fr">
      <div class="bkp-rest-card">
        <div class="bkp-rest-title">📦 ${escHtml(fwTri('Standard Archive (.tar.gz)', 'Archive standard (.tar.gz)', 'Archivo estándar'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Direct download, readable with tar/gzip.', 'Téléchargement direct, lisible par tar/gzip.', 'Descarga directa.'))}</div>
        <a class="btn-win" style="text-align:center" href="?download_id=${bId}" onclick="setTimeout(bkpCloseModal, 300)">⬇️ ${escHtml(fwTri('Download', 'Télécharger', 'Descargar'))} (${escHtml(bk.conf_kb)} Ko)</a>
      </div>
      <div class="bkp-rest-card">
        <div class="bkp-rest-title">🔐 ${escHtml(fwTri('AES-256 Encrypted (.tar.gz.enc)', 'Chiffrée AES-256 (.tar.gz.enc)', 'Cifrada AES-256'))}</div>
        <div class="bkp-rest-desc">${escHtml(fwTri('Protected with a password (OpenSSL PBKDF2) — safe to store on USB or cloud.', 'Protégée par mot de passe (OpenSSL PBKDF2) — idéale pour clé USB ou cloud.', 'Protegida con contraseña AES-256.'))}</div>
        <input type="password" id="bkp-enc-pw" placeholder="${escHtml(fwTri('Encryption password (min 4 chars)', 'Mot de passe (min 4 car.)', 'Contraseña (min 4 car.)'))}" style="margin-bottom:8px">
        <button type="button" class="btn-win sec" onclick="bkpTriggerEncDownload(${bId})">🔐 ${escHtml(fwTri('Download Encrypted', 'Télécharger chiffrée', 'Descargar cifrada'))}</button>
      </div>
    </div>
    ${bk.sha256 ? `
      <div style="margin-top:12px;padding:8px 10px;border-radius:8px;border:1px solid var(--win-border);background:var(--win-layer);font-size:.74rem">
        <strong>SHA-256 :</strong> <code style="word-break:break-all">${escHtml(bk.sha256)}</code>
      </div>` : ''}`;
  bkpMountModal('📦 ' + escHtml(bk.name || 'Bundle'), html, 620);
}

function bkpTriggerEncDownload(backupId) {
  const pwEl = document.getElementById('bkp-enc-pw');
  const pw = pwEl ? pwEl.value : '';
  if (!pw || pw.length < 4) {
    showToast(fwTri('Enter a password of at least 4 characters.', 'Saisissez un mot de passe d’au moins 4 caractères.', 'Contraseña de al menos 4 caracteres.'), 'err');
    if (pwEl) pwEl.focus();
    return;
  }
  const f = document.createElement('form');
  f.method = 'POST';
  f.action = '/api/admin.php';
  f.style.display = 'none';
  const add = (k, v) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); };
  add('csrf', CSRF_TOKEN);
  add('action', 'ajax_admin');
  add('sub_action', 'backup_download_enc');
  add('backup_id', String(backupId));
  add('enc_password', pw);
  document.body.appendChild(f);
  f.submit();
  setTimeout(() => { f.remove(); bkpCloseModal(); }, 600);
}

function bkpOpenImportModal() {
  const html = `
    <p style="margin:0 0 12px;font-size:.84rem;color:var(--win-muted)">
      ${escHtml(fwTri(
        'Upload a previously downloaded IsrBox bundle (.tar.gz or AES-256 .tar.gz.enc) to inspect and restore MariaDB data and/or system configurations (bare-metal recovery / migration).',
        'Importez un bundle IsrBox téléchargé précédemment (.tar.gz ou .tar.gz.enc chiffré) pour analyser et restaurer la base MariaDB et/ou les configs système (migration ou reprise après sinistre).',
        'Sube un paquete IsrBox (.tar.gz o .tar.gz.enc) para restaurar MariaDB y/o sistema.'
      ))}
    </p>
    <div style="display:flex;flex-direction:column;gap:10px">
      <label class="bkp-field">
        <span>📦 ${escHtml(fwTri('Bundle file (.tar.gz or .tar.gz.enc)', 'Fichier archive (.tar.gz ou .tar.gz.enc)', 'Archivo (.tar.gz o .tar.gz.enc)'))}</span>
        <input type="file" id="bkp-imp-file" accept=".gz,.tgz,.enc">
      </label>
      <label class="bkp-field">
        <span>🔐 ${escHtml(fwTri('Password (only if .enc encrypted)', 'Mot de passe (uniquement si archive .enc chiffrée)', 'Contraseña (solo si está cifrada)'))}</span>
        <input type="password" id="bkp-imp-pw" placeholder="Optionnel">
      </label>
      <div id="bkp-imp-preview" style="display:none;padding:10px;border-radius:8px;border:1px solid var(--win-border);background:var(--win-layer);font-size:.8rem"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:4px">
        <button type="button" class="btn-win sec" onclick="bkpRunImport('inspect', this)">🔍 ${escHtml(fwTri('Inspect Archive', 'Analyser l’archive', 'Analizar'))}</button>
        <button type="button" class="btn-win sec" onclick="bkpRunImport('db_only', this)">🗄️ ${escHtml(fwTri('Restore MariaDB', 'Restaurer MariaDB', 'Restaurar SQL'))}</button>
        <button type="button" class="btn-win sec" onclick="bkpRunImport('sys_only', this)">🔧 ${escHtml(fwTri('Restore System', 'Restaurer Système', 'Restaurar Sistema'))}</button>
        <button type="button" class="btn-win" onclick="bkpRunImport('db_and_sys', this)">🔥 ${escHtml(fwTri('Restore SQL + System', 'Restaurer SQL + Système', 'Restaurar Todo'))}</button>
      </div>
    </div>`;
  bkpMountModal('📥 ' + escHtml(fwTri('Import Backup Bundle', 'Importer un bundle de sauvegarde', 'Importar paquete')), html, 620);
}

async function bkpRunImport(mode, btn) {
  const fInp = document.getElementById('bkp-imp-file');
  const pwInp = document.getElementById('bkp-imp-pw');
  const prevBox = document.getElementById('bkp-imp-preview');
  if (!fInp || !fInp.files || !fInp.files[0]) {
    showToast(fwTri('Select an archive file first.', 'Sélectionnez d’abord un fichier archive.', 'Selecciona un archivo.'), 'err');
    return;
  }
  if (mode !== 'inspect') {
    const q = fwTri(
      `Import and restore (${mode}) from "${fInp.files[0].name}"? Current settings/database will be overwritten (a safety pre-restore dump is taken first).`,
      `Importer et restaurer (${mode}) depuis « ${fInp.files[0].name} » ? Les données actuelles seront remplacées (un dump de sécurité est créé avant).`,
      `¿Importar y restaurar (${mode}) desde "${fInp.files[0].name}"?`
    );
    if (!confirm(q)) return;
  }
  const orig = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳…'; }
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'backup_import');
    fd.append('import_mode', mode);
    fd.append('enc_password', pwInp ? pwInp.value : '');
    fd.append('bundle_file', fInp.files[0]);
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j.ok) {
      showToast(j.error || 'Error', 'err');
      return;
    }
    if (mode === 'inspect' && j.import_result && prevBox) {
      const ir = j.import_result;
      prevBox.style.display = 'block';
      prevBox.innerHTML = `
        <strong>✅ ${escHtml(fwTri('Valid archive detected', 'Archive valide détectée', 'Archivo válido'))}</strong>
        ${ir.encrypted ? ' · 🔐 AES-256' : ''}
        ${ir.created_at ? ` · 📅 ${escHtml(ir.created_at)}` : ''}<br>
        🗄️ MariaDB : <strong>${ir.has_db ? `Oui (${ir.db_tables || '?'} tables)` : 'Non'}</strong> ·
        🔧 Configs système : <strong>${ir.has_sys ? 'Oui' : 'Non'}</strong><br>
        👤 Utilisateurs : ${escHtml((ir.users || []).join(', ') || '—')} ·
        👥 Groupes : ${escHtml((ir.groups || []).join(', ') || '—')}`;
      showToast('🔍 ' + (j.message || 'Archive analysée'), 'ok');
    } else {
      showToast('✅ ' + (j.message || 'Import restauré'), 'ok');
      bkpCloseModal();
      const admWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
      if (admWin && typeof refreshAdminStatus === 'function') await refreshAdminStatus(admWin);
    }
  } catch (e) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

async function bkpVerify(backupId, btn) {
  const orig = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳'; }
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'backup_verify');
    fd.append('backup_id', String(backupId));
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.status) adminStatusData = j.status;
    if (j.ok) {
      const v = j.verify || {};
      const detail = v.members_count ? ` (${v.members_count} fichiers, SQL ${bkpFmtBytes(v.sql_uncompressed_bytes || 0)})` : '';
      showToast('✅ ' + (j.message || 'Intégrité OK') + detail, 'ok');
    } else {
      showToast('❌ ' + (j.error || 'Vérification échouée'), 'err');
    }
    const admWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
    if (admWin && typeof renderAdminHub === 'function') renderAdminHub(admWin);
  } catch (e) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

async function bkpToggleLock(backupId, nextVal) {
  await submitAdminAction({ sub_action: 'backup_lock', backup_id: String(backupId), locked: String(nextVal) });
}

async function bkpEditNote(backupId) {
  const bk = ((adminStatusData && adminStatusData.backups) || []).find(x => Number(x.id) === Number(backupId));
  const cur = bk ? (bk.note || '') : '';
  const val = prompt(fwTri('Backup note / label (leave empty to clear):', 'Note / libellé de la sauvegarde (laisser vide pour effacer) :', 'Nota de la copia:'), cur);
  if (val === null) return;
  await submitAdminAction({ sub_action: 'backup_note', backup_id: String(backupId), note: val.trim() });
}

async function bkpDelete(backupId, safeName) {
  if (!confirm(fwTri(`Delete backup "${safeName}" permanently?`, `Supprimer définitivement la sauvegarde « ${safeName} » ?`, `¿Eliminar "${safeName}"?`))) return;
  await submitAdminAction({ sub_action: 'del_backup', backup_id: String(backupId) });
}

function bkpCopyOffsiteKey(btn) {
  const k = btn && btn.dataset ? btn.dataset.key : '';
  if (!k) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(k).then(() => showToast('📋 ' + fwTri('SSH public key copied!', 'Clé publique SSH copiée !', '¡Clave SSH copiada!'), 'ok'));
  } else {
    prompt('SSH Public Key:', k);
  }
}

async function bkpSaveOffsite(e, formEl) {
  e.preventDefault();
  const fd = new FormData(formEl);
  await submitAdminAction({
    sub_action: 'backup_offsite_save',
    enabled: fd.get('enabled') ? '1' : '0',
    host: fd.get('host') || '',
    port: fd.get('port') || '22',
    user: fd.get('user') || '',
    remote_path: fd.get('remote_path') || '/backups/isrbox',
    sync_mode: fd.get('sync_mode') || 'system_only',
    auto_after_backup: fd.get('auto_after_backup') ? '1' : '0',
  });
}

async function bkpTestOffsite(btn) {
  const orig = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳…'; }
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'backup_offsite_test');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok) showToast('✅ ' + (j.message || 'SSH OK'), 'ok');
    else showToast('❌ ' + (j.error || 'SSH Error'), 'err');
  } catch (e) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

async function bkpRunOffsite(btn) {
  const orig = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳…'; }
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'backup_offsite_run');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.status) adminStatusData = j.status;
    if (j.ok) showToast('☁️ ' + (j.message || 'Synchronisation terminée'), 'ok');
    else showToast('❌ ' + (j.error || 'Erreur synchro'), 'err');
    const admWin = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
    if (admWin && typeof renderAdminHub === 'function') renderAdminHub(admWin);
  } catch (e) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

window.bkpSetFilter = bkpSetFilter;
window.bkpCloseModal = bkpCloseModal;
window.bkpOpenCreateModal = bkpOpenCreateModal;
window.bkpLaunchAsync = bkpLaunchAsync;
window.bkpOpenRestoreModal = bkpOpenRestoreModal;
window.bkpRunRestoreSelect = bkpRunRestoreSelect;
window.bkpRunRestore = bkpRunRestore;
window.bkpOpenDownloadModal = bkpOpenDownloadModal;
window.bkpTriggerEncDownload = bkpTriggerEncDownload;
window.bkpOpenImportModal = bkpOpenImportModal;
window.bkpRunImport = bkpRunImport;
window.bkpVerify = bkpVerify;
window.bkpToggleLock = bkpToggleLock;
window.bkpEditNote = bkpEditNote;
window.bkpDelete = bkpDelete;
window.bkpCopyOffsiteKey = bkpCopyOffsiteKey;
window.bkpSaveOffsite = bkpSaveOffsite;
window.bkpTestOffsite = bkpTestOffsite;
window.bkpRunOffsite = bkpRunOffsite;

/* ============================================================================
   ADMIN PANEL — CHAT & INTER-SERVER FEDERATION
   ============================================================================ */

function renderAdminChatTab(d, meta) {
  const ch = d.chat || {};
  const cfg = ch.config || {};
  const peers = Array.isArray(ch.peers) ? ch.peers : [];
  const stats = ch.stats || {};
  const lastCode = window._admLastChatPairCode || '';

  const peerRows = peers.map(p => {
    const pid = parseInt(p.id, 10);
    const uList = Array.isArray(p.users) ? p.users : [];
    const led = !p.enabled ? 'warn' : (String(p.last_status || '').toLowerCase().includes('erreur') ? 'err' : 'ok');
    return `<tr>
      <td>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="mon-led sm ${led}"></span>
          <div>
            <strong>${escHtml(p.peer_name || p.peer_server_id)}</strong><br>
            <small style="color:var(--win-muted)"><code>${escHtml(p.peer_server_id)}</code></small>
          </div>
        </div>
      </td>
      <td>
        <code style="font-size:.76rem">${escHtml(p.peer_url || '')}</code>
        ${p.is_private_peer ? `<br><span style="display:inline-block;margin-top:3px;font-size:.68rem;padding:1px 6px;border-radius:999px;background:rgba(14,165,233,.16);color:#38bdf8;border:1px solid rgba(14,165,233,.35)">🔄 NAT Pull</span>` : ''}
      </td>
      <td>
        <span class="tip-badge">👤 ${uList.length}${uList.length ? `<span class="tip-box">${escHtml(uList.join(', '))}</span>` : ''}</span>
      </td>
      <td>
        <small>${escHtml(p.last_status || '—')}<br><span style="color:var(--win-muted)">${escHtml(p.last_seen || '')}</span></small>
      </td>
      <td>
        <div class="bkp-act-row">
          <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.76rem" onclick="admChatPeerPing(${pid}, this)" title="${escHtml(fwTri('Test & sync user directory', 'Tester & synchroniser l’annuaire', 'Probar y sincronizar'))}">🔄 Sync</button>
          <button type="button" class="btn-win sec bkp-ico-btn" onclick="admChatPeerToggle(${pid}, ${p.enabled ? '0' : '1'})" title="${escHtml(p.enabled ? fwTri('Pause peer', 'Mettre en pause', 'Pausar') : fwTri('Enable peer', 'Activer', 'Activar'))}">${p.enabled ? '⏸️' : '▶️'}</button>
          <button type="button" class="btn-win danger bkp-ico-btn" onclick="admChatPeerDel(${pid}, '${escHtml(p.peer_name || p.peer_server_id)}')" title="${escHtml(t('cmd_del'))}">🗑️</button>
        </div>
      </td>
    </tr>`;
  }).join('') || `<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--win-muted)">${escHtml(fwTri('No paired IsrBox servers yet. Generate or paste an ISRBOX-PEER code above to link two servers!', 'Aucun serveur IsrBox appairé pour le moment. Générez ou collez un code ISRBOX-PEER ci-dessus pour relier deux serveurs !', 'Aún no hay servidores emparejados.'))}</td></tr>`;

  return `
    <div class="mon-meta-strip" style="margin-bottom:14px">
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">💬</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Rooms & Messages', 'Salons & Messages', 'Salas y Mensajes'))}</span>
          <span class="mon-meta-val">${escHtml(String(stats.rooms ?? 0))} / ${escHtml(String(stats.messages ?? 0))}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${escHtml(cfg.server_id || '—')}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">🌐</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Paired IsrBox Servers', 'Serveurs appairés', 'Servidores emparejados'))}</span>
          <span class="mon-meta-val">${peers.filter(x => x.enabled).length} / ${peers.length}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${cfg.federation_enabled ? (cfg.is_nat_mode ? fwTri('🔄 Auto NAT Pull active', '🔄 NAT Pull auto actif', '🔄 NAT Pull activo') : fwTri('Federation active', 'Fédération active', 'Federación activa')) : fwTri('Federation paused', 'Fédération désactivée', 'Pausada')}</span>
        </div>
      </div>
      <div class="mon-meta-pill">
        <span class="mon-meta-ico">📤</span>
        <div class="mon-meta-txt">
          <span class="mon-meta-lbl">${escHtml(fwTri('Federation Outbox', 'File d’attente fédération', 'Cola de federación'))}</span>
          <span class="mon-meta-val">${escHtml(String(stats.outbox_pending ?? 0))} ${escHtml(fwTri('pending', 'en attente', 'pendientes'))}</span>
          <span style="font-size:.72rem;color:var(--win-muted)">${stats.outbox_failed ? `⚠️ ${stats.outbox_failed} échec(s)` : '✅ OK'}</span>
        </div>
      </div>
    </div>

    <div class="two-col" style="margin-bottom:14px">
      <div class="card">
        <div class="card-header"><h2>🏷️ ${escHtml(fwTri('Server Identity & Federation Settings', 'Identité du serveur & Fédération', 'Identidad y Federación'))}</h2></div>
        <form onsubmit="admChatSaveConfig(event, this)" style="display:flex;flex-direction:column;gap:10px">
          <label class="bkp-field">
            <span>${escHtml(fwTri('Server Display Name', 'Nom affiché aux autres serveurs', 'Nombre visible'))}</span>
            <input type="text" name="display_name" value="${escHtml(cfg.display_name || d.hostname || 'IsrBox')}" required>
          </label>
          <label class="bkp-field">
            <span>${escHtml(fwTri('Public HTTPS URL (QuickConnect, Domain or IP:port)', 'URL HTTPS publique (QuickConnect, Domaine ou IP:port)', 'URL HTTPS pública'))}</span>
            <div style="display:flex;gap:6px;align-items:center">
              <input type="text" id="adm-chat-pub-url" name="public_url" value="${escHtml(cfg.public_url || '')}" placeholder="https://monbox.isrbox.com ou https://IP:8088" style="flex:1">
              <button type="button" class="btn-win sec" style="padding:5px 9px;font-size:.76rem;white-space:nowrap" onclick="admChatUseCurrentUrl()" title="${escHtml(window.location.origin)}">📍 ${escHtml(fwTri('Current URL', 'URL actuelle', 'URL actual'))}</button>
            </div>
            ${(window.location.origin && cfg.public_url && cfg.public_url.replace(/\/+$/, '') !== window.location.origin.replace(/\/+$/, ''))
              ? `<small style="color:#f59e0b;margin-top:3px;display:block">⚠️ ${escHtml(fwTri('Browser is connected via', 'Navigateur connecté via', 'Navegador conectado vía'))} <code>${escHtml(window.location.origin)}</code> — ${escHtml(fwTri('click "Current URL" then Save if the port/domain differs.', 'cliquez sur « URL actuelle » puis Enregistrer si le port ou domaine diffère.', 'usa «URL actual» y guarda si el puerto/dominio difiere.'))}</small>`
              : ''}
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:.84rem;cursor:pointer">
            <input type="checkbox" name="federation_enabled" value="1" ${cfg.federation_enabled !== false ? 'checked' : ''}>
            <span>🌐 ${escHtml(fwTri('Enable inter-server federation', 'Autoriser la messagerie entre serveurs IsrBox', 'Activar federación entre servidores'))}</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:.84rem;cursor:pointer">
            <input type="checkbox" name="share_directory" value="1" ${cfg.share_directory !== false ? 'checked' : ''}>
            <span>👥 ${escHtml(fwTri('Share user directory with paired servers', 'Partager la liste des utilisateurs avec les serveurs appairés', 'Compartir directorio de usuarios'))}</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:.84rem;cursor:pointer">
            <input type="checkbox" name="allow_self_signed" value="1" ${cfg.allow_self_signed !== false ? 'checked' : ''}>
            <span>🔐 ${escHtml(fwTri('Allow self-signed HTTPS certs (useful on LAN)', 'Autoriser les certificats HTTPS auto-signés (utile sur réseau local)', 'Permitir certificados autofirmados'))}</span>
          </label>
          <div class="act-row" style="margin-top:4px">
            <button type="submit" class="btn-win">💾 ${escHtml(t('btn_save'))}</button>
            <button type="button" class="btn-win sec" onclick="openChatWindow()">💬 ${escHtml(fwTri('Open Chat', 'Ouvrir Chat', 'Abrir Chat'))}</button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="card-header"><h2>🔗 ${escHtml(fwTri('1-Click Server Pairing', 'Appairage en 1 clic entre 2 IsrBox', 'Emparejamiento en 1 clic'))}</h2></div>
        <div style="display:flex;flex-direction:column;gap:12px">
          <div style="padding:10px;border-radius:8px;border:1px solid var(--win-border);background:var(--win-layer)">
            <div style="font-weight:700;font-size:.84rem;margin-bottom:6px">1. ${escHtml(fwTri('Invite another IsrBox server', 'Inviter un autre serveur IsrBox', 'Invitar otro servidor'))}</div>
            <button type="button" class="btn-win" onclick="admChatGenPair(this)">🔑 ${escHtml(fwTri('Generate Pairing Code (30 min)', 'Générer un code d’appairage (30 min)', 'Generar código (30 min)'))}</button>
            <div id="adm-chat-pair-out" style="${lastCode ? 'display:block' : 'display:none'};margin-top:8px">
              <div style="display:flex;gap:6px;align-items:center">
                <input type="text" id="adm-chat-pair-val" readonly value="${escHtml(lastCode)}" style="flex:1;font-family:monospace;font-size:.76rem">
                <button type="button" class="btn-win sec" onclick="admChatCopyCode()">📋 ${escHtml(fwTri('Copy', 'Copier', 'Copiar'))}</button>
              </div>
              <small id="adm-chat-pair-url" style="color:var(--win-muted);display:block;margin-top:4px">${cfg.public_url ? `🌐 URL encodée : ${escHtml(cfg.public_url)}` : ''}</small>
              <small style="color:var(--win-muted)">${escHtml(fwTri('Paste this code in Admin → Chat & Federation on the other IsrBox.', 'Collez ce code dans Admin → Chat & Fédération sur l’autre serveur IsrBox.', 'Pega este código en el otro servidor IsrBox.'))}</small>
            </div>
          </div>

          <form onsubmit="admChatAcceptPair(event, this)" style="padding:10px;border-radius:8px;border:1px solid var(--win-border);background:var(--win-layer);display:flex;flex-direction:column;gap:7px">
            <div style="font-weight:700;font-size:.84rem">2. ${escHtml(fwTri('Join / Pair with an existing code', 'Rejoindre un serveur avec son code', 'Emparejar con un código'))}</div>
            <div style="display:flex;gap:6px">
              <input type="text" name="pairing_code" placeholder="ISRBOX-PEER-..." required style="flex:1;font-family:monospace;font-size:.8rem">
              <button type="submit" class="btn-win">🔗 ${escHtml(fwTri('Pair', 'Appairer', 'Emparejar'))}</button>
            </div>
            <input type="text" name="override_url" placeholder="${escHtml(fwTri('Optional: override remote URL (e.g. https://box.domain.com or https://IP:8088)', 'Optionnel : forcer l’URL distante (ex. https://sr7.isrbox.com ou https://IP:8088)', 'Opcional: forzar URL remota'))}" style="font-size:.78rem">
          </form>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header" style="flex-wrap:wrap;gap:8px">
        <h2>🌐 ${escHtml(fwTri('Paired Trusted IsrBox Servers', 'Serveurs IsrBox appairés (Liste de confiance)', 'Servidores IsrBox emparejados'))}</h2>
        <button type="button" class="btn-win sec" style="padding:5px 10px;font-size:.78rem" onclick="admChatFlushOutbox(this)">🚀 ${escHtml(fwTri('Retry Outbox', 'Relancer la file d’attente', 'Reintentar cola'))}</button>
      </div>
      <table class="win-table">
        <colgroup><col style="width:24%"><col style="width:26%"><col style="width:12%"><col style="width:20%"><col style="width:18%"></colgroup>
        <thead>
          <tr>
            <th>${escHtml(fwTri('Server', 'Serveur', 'Servidor'))}</th>
            <th>URL</th>
            <th>${escHtml(fwTri('Users', 'Utilisateurs', 'Usuarios'))}</th>
            <th>${escHtml(fwTri('Status', 'État', 'Estado'))}</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${peerRows}</tbody>
      </table>
    </div>`;
}

async function admChatSaveConfig(e, formEl) {
  e.preventDefault();
  const fd = new FormData(formEl);
  await submitAdminAction({
    sub_action: 'chat_admin_save',
    display_name: fd.get('display_name') || '',
    public_url: fd.get('public_url') || '',
    federation_enabled: fd.get('federation_enabled') ? '1' : '0',
    share_directory: fd.get('share_directory') ? '1' : '0',
    allow_self_signed: fd.get('allow_self_signed') ? '1' : '0',
  });
}

function admChatUseCurrentUrl() {
  const inp = document.getElementById('adm-chat-pub-url');
  if (!inp) return;
  inp.value = window.location.origin;
  inp.focus();
  showToast('📍 ' + window.location.origin + ' — ' + fwTri('click Save to apply', 'cliquez sur Enregistrer pour valider', 'pulsa Guardar para aplicar'), 'ok');
}

async function admChatGenPair(btn) {
  if (btn) btn.disabled = true;
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'chat_pair_gen');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok && j.pairing && j.pairing.code) {
      window._admLastChatPairCode = j.pairing.code;
      const box = document.getElementById('adm-chat-pair-out');
      const inp = document.getElementById('adm-chat-pair-val');
      const urlEl = document.getElementById('adm-chat-pair-url');
      if (inp) inp.value = j.pairing.code;
      if (urlEl && j.pairing.public_url) urlEl.textContent = '🌐 URL encodée : ' + j.pairing.public_url;
      if (box) box.style.display = 'block';
      showToast('🔑 ' + (j.message || 'Code généré'), 'ok');
    } else {
      showToast(j.error || 'Erreur', 'err');
    }
  } catch (_) {
    showToast(t('err_network'), 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function admChatCopyCode() {
  const inp = document.getElementById('adm-chat-pair-val');
  if (!inp || !inp.value) return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(inp.value).then(() => showToast('📋 ' + fwTri('Pairing code copied!', 'Code d’appairage copié !', '¡Código copiado!'), 'ok'));
  } else {
    inp.select();
    document.execCommand('copy');
  }
}

async function admChatAcceptPair(e, formEl) {
  e.preventDefault();
  const fd = new FormData(formEl);
  const code = String(fd.get('pairing_code') || '').trim();
  const ovUrl = String(fd.get('override_url') || '').trim();
  if (!code) return;
  const payload = { sub_action: 'chat_pair_accept', pairing_code: code };
  if (ovUrl) payload.override_url = ovUrl;
  await submitAdminAction(payload);
  formEl.reset();
}

async function admChatPeerPing(peerId, btn) {
  const orig = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳'; }
  try {
    await submitAdminAction({ sub_action: 'chat_peer_ping', peer_id: String(peerId) });
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = orig; }
  }
}

async function admChatPeerToggle(peerId, nextVal) {
  await submitAdminAction({ sub_action: 'chat_peer_toggle', peer_id: String(peerId), enabled: String(nextVal) });
}

async function admChatPeerDel(peerId, name) {
  if (!confirm(fwTri(`Remove paired server "${name}"?`, `Supprimer le serveur pair « ${name} » ?`, `¿Eliminar servidor "${name}"?`))) return;
  await submitAdminAction({ sub_action: 'chat_peer_del', peer_id: String(peerId) });
}

async function admChatFlushOutbox(btn) {
  if (btn) btn.disabled = true;
  try {
    await submitAdminAction({ sub_action: 'chat_flush_outbox' });
  } finally {
    if (btn) btn.disabled = false;
  }
}

window.admChatSaveConfig = admChatSaveConfig;
window.admChatUseCurrentUrl = admChatUseCurrentUrl;
window.admChatGenPair = admChatGenPair;
window.admChatCopyCode = admChatCopyCode;
window.admChatAcceptPair = admChatAcceptPair;
window.admChatPeerPing = admChatPeerPing;
window.admChatPeerToggle = admChatPeerToggle;
window.admChatPeerDel = admChatPeerDel;
window.admChatFlushOutbox = admChatFlushOutbox;

/* ============================================================================
   ADMIN TAB: PRO EDITION, ED25519 LICENSE & MODULAR PRO PACKS (v0.54.0)
   ============================================================================ */
async function admProApi(action, params = {}, fileObj = null) {
  const fd = new FormData();
  if (typeof CSRF_TOKEN !== 'undefined' && CSRF_TOKEN) fd.append('csrf_token', CSRF_TOKEN);
  fd.append('action', action);
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  });
  if (fileObj) fd.append('pack', fileObj, fileObj.name || 'isrbox-pro.tar.gz');
  const r = await fetch('/api/pro.php', { method: 'POST', body: fd, credentials: 'same-origin' });
  return await r.json();
}

async function renderAdminProTab(box, meta) {
  box.innerHTML = `<div class="adm-card" style="padding:20px;color:var(--win-muted);">⏳ ${escHtml(fwTri('Loading Pro Edition status…', 'Chargement du statut Édition Pro…', 'Cargando…'))}</div>`;
  let st = null;
  try {
    st = await admProApi('status');
  } catch (e) {
    box.innerHTML = `<div class="adm-card" style="padding:18px;color:#f87171;">⚠️ ${escHtml(e.message || 'Error')}</div>`;
    return;
  }
  if (!st || !st.ok) {
    box.innerHTML = `<div class="adm-card" style="padding:18px;color:#f87171;">⚠️ ${escHtml((st && st.error) || 'Erreur')}</div>`;
    return;
  }

  const lic = st.license || {};
  const isPro = !!st.pro_active;
  const mods = Array.isArray(st.modules) ? st.modules : [];
  const ucfg = st.update_config || { update_url: '', channel: 'stable' };

  const statusBadge = isPro
    ? `<span class="tag" style="background:rgba(245,158,11,.22);color:#fbbf24;border:1px solid rgba(245,158,11,.45);font-weight:700;">👑 IsrBox Pro ${escHtml(st.pro_version || '')}</span>`
    : `<span class="tag" style="background:rgba(56,189,248,.16);color:#38bdf8;border:1px solid rgba(56,189,248,.35);font-weight:700;">🌐 IsrBox Community (AGPLv3)</span>`;

  let licSummary = '';
  if (st.license_valid) {
    const expTxt = lic.expires_at
      ? `${escHtml(lic.expires_at)}${lic.days_left !== null && lic.days_left !== undefined ? ` (${lic.days_left} j)` : ''}`
      : fwTri('Perpetual', 'Perpétuelle', 'Perpetua');
    const maxUTxt = lic.max_users > 0 ? `${st.user_count} / ${lic.max_users}` : `${st.user_count} / ∞`;
    licSummary = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:12px;">
        <div class="adm-stat-mini"><small>${escHtml(fwTri('Customer', 'Titulaire', 'Cliente'))}</small><strong>${escHtml(lic.customer || '—')}</strong></div>
        <div class="adm-stat-mini"><small>${escHtml(fwTri('Plan', 'Formule', 'Plan'))}</small><strong style="text-transform:uppercase;color:#fbbf24;">${escHtml(lic.plan || 'pro')}</strong></div>
        <div class="adm-stat-mini"><small>${escHtml(fwTri('Expiration', 'Expiration', 'Caducidad'))}</small><strong>${expTxt}</strong></div>
        <div class="adm-stat-mini"><small>${escHtml(fwTri('Users', 'Utilisateurs', 'Usuarios'))}</small><strong style="${st.user_limit_exceeded ? 'color:#f87171;' : ''}">${escHtml(maxUTxt)}</strong></div>
      </div>
      ${st.user_limit_exceeded ? `<div style="margin-top:10px;padding:8px 11px;border-radius:8px;background:rgba(239,68,68,.16);color:#f87171;font-size:.82rem;">⚠️ ${escHtml(fwTri('User quota exceeded for this license.', 'Nombre d’utilisateurs dépassé pour cette licence.', 'Límite de usuarios excedido.'))}</div>` : ''}
    `;
  } else {
    const reasonLabels = {
      no_license: fwTri('No Pro license installed. All Community features remain 100% free and active.', 'Aucune licence Pro installée. Toutes les fonctions Community restent 100 % libres et actives.', 'Sin licencia Pro.'),
      pubkey_not_configured: fwTri('Ed25519 public key (bin/pro_public.pem) is not configured yet.', 'Clé publique Ed25519 (bin/pro_public.pem) pas encore configurée.', 'Clave pública no configurada.'),
      expired: fwTri('Pro license has expired.', 'Votre licence Pro a expiré.', 'Licencia caducada.'),
      invalid_signature: fwTri('Invalid Ed25519 signature.', 'Signature Ed25519 invalide.', 'Firma inválida.'),
    };
    licSummary = `<p style="margin:10px 0 0;font-size:.84rem;color:var(--win-muted);">${escHtml(reasonLabels[st.license_reason] || st.license_reason)}</p>`;
  }

  const modsHtml = mods.length
    ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;margin-top:10px;">
        ${mods.map(m => `
          <div style="padding:10px 12px;border-radius:10px;border:1px solid var(--win-border);background:var(--win-layer);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong>${escHtml(m.icon || '👑')} ${escHtml(m.name)}</strong>
              <span class="tag" style="font-size:.7rem;margin:0;">v${escHtml(m.version || st.pro_version)}</span>
            </div>
            ${m.description ? `<div style="font-size:.78rem;color:var(--win-muted);margin-top:5px;">${escHtml(m.description)}</div>` : ''}
          </div>
        `).join('')}
      </div>`
    : `<p style="margin:8px 0 0;font-size:.82rem;color:var(--win-muted);">${escHtml(fwTri('No Pro module pack installed in /opt/samba-manager/pro/.', 'Aucun pack de modules Pro installé dans /opt/samba-manager/pro/.', 'Sin módulos Pro instalados.'))}</p>`;

  box.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:12px;">
      <div class="adm-card">
        <div class="adm-card-top is-slim">
          <div class="adm-card-title-row">
            <h3>👑 ${escHtml(fwTri('My Pro License', 'Ma licence Pro', 'Mi licencia Pro'))}</h3>
            ${isrAdmHelpBtn('pro_license')}
          </div>
          ${statusBadge}
        </div>
        ${licSummary}
        <details class="sec-details" ${!st.license_valid ? 'open' : ''} style="margin-top:12px;">
          <summary><span>🔑 ${escHtml(st.license_valid ? fwTri('Change or remove license key', 'Modifier ou retirer ma clé de licence', 'Cambiar clave') : fwTri('Activate a Pro license key', 'Activer une clé de licence Pro', 'Activar clave Pro'))}</span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
          <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
            <textarea id="adm-pro-key-inp" rows="2" placeholder="ISRBOX-PRO.eyJ..." style="width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--win-border);background:var(--input-bg);color:var(--win-text);font-family:monospace;font-size:.8rem;">${escHtml(st.license_masked || '')}</textarea>
            <div class="adm-row-bar">
              <button type="button" class="cmd-btn primary" id="adm-pro-key-save">🔑 ${escHtml(fwTri('Activate', 'Activer', 'Activar'))}</button>
              ${st.license_masked ? `<button type="button" class="cmd-btn" id="adm-pro-key-clear" style="color:#f87171;">🗑️ ${escHtml(fwTri('Remove', 'Retirer', 'Quitar'))}</button>` : ''}
            </div>
          </div>
        </details>
      </div>

      <div class="adm-card">
        <div class="adm-card-top is-slim">
          <div class="adm-card-title-row">
            <h3>🔄 ${escHtml(fwTri('Automatic Updates', 'Mises à jour automatiques', 'Actualizaciones automáticas'))}</h3>
            ${isrAdmHelpBtn('', {
              title: fwTri('Automatic Updates', 'Mises à jour automatiques', 'Actualizaciones automáticas'),
              what: fwTri('Keeps your IsrBox and Pro modules up to date automatically in the background without manual action.', 'Garde votre IsrBox et vos modules Pro toujours à jour tout seul, sans aucune manipulation.', 'Mantiene tu IsrBox siempre al día automáticamente.'),
              steps: [
                fwTri('Check “Automatic updates” and pick how often to check.', 'Cochez « Mises à jour automatiques » et choisissez la fréquence.', 'Marca « Actualizaciones automáticas » y elige la frecuencia.'),
                fwTri('Click Save — or click “Update now” to check immediately.', 'Cliquez sur Enregistrer — ou sur « Mettre à jour » pour vérifier tout de suite.', 'Pulsa Guardar o « Actualizar ahora ».'),
              ],
            })}
          </div>
          ${st.license_valid ? (
            st.autoupdate_timer_active
              ? `<span class="adm-pill-st ok">🟢 ${escHtml(fwTri('Active', 'Actif', 'Activo'))}</span>`
              : `<span class="adm-pill-st">${escHtml(fwTri('Paused', 'En pause', 'En pausa'))}</span>`
          ) : ''}
        </div>

        <div class="adm-row-bar" style="margin-bottom:10px;">
          <label style="display:inline-flex;align-items:center;gap:7px;font-size:.84rem;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="adm-pro-auto-en" ${ucfg.auto_update !== false ? 'checked' : ''} ${!st.license_valid ? 'disabled' : ''}>
            <span>${escHtml(fwTri('Auto-update Pro pack', 'Mise à jour auto (Pro)', 'Auto-actualizar Pro'))}</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:.82rem;color:var(--win-muted);cursor:pointer;">
            <input type="checkbox" id="adm-pro-auto-core" ${ucfg.auto_update_core !== false ? 'checked' : ''} ${!st.license_valid ? 'disabled' : ''}>
            <span>${escHtml(fwTri('+ IsrBox Core', '+ IsrBox Core', '+ IsrBox Core'))}</span>
          </label>
          <select id="adm-pro-auto-iv" ${!st.license_valid ? 'disabled' : ''}>
            <option value="6h" ${(ucfg.auto_update_interval || '6h') === '6h' ? 'selected' : ''}>${escHtml(fwTri('Every 6h', 'Toutes les 6h', 'Cada 6h'))}</option>
            <option value="12h" ${ucfg.auto_update_interval === '12h' ? 'selected' : ''}>${escHtml(fwTri('Every 12h', 'Toutes les 12h', 'Cada 12h'))}</option>
            <option value="daily" ${ucfg.auto_update_interval === 'daily' ? 'selected' : ''}>${escHtml(fwTri('Daily (03:30)', 'Chaque nuit', 'Cada noche'))}</option>
          </select>
        </div>

        <div class="adm-row-bar">
          <button type="button" class="cmd-btn" id="adm-pro-upd-save">💾 ${escHtml(fwTri('Save', 'Enregistrer', 'Guardar'))}</button>
          ${st.license_valid ? `<button type="button" class="cmd-btn" id="adm-pro-upd-chk">🔍 ${escHtml(fwTri('Check', 'Vérifier', 'Comprobar'))}</button>` : ''}
          ${ucfg.update_url && st.license_valid ? `<button type="button" class="cmd-btn primary" id="adm-pro-upd-run">⬆️ ${escHtml(fwTri('Update now', 'Mettre à jour', 'Actualizar'))}</button>` : ''}
          ${st.license_valid ? `<button type="button" class="cmd-btn" id="adm-pro-auto-now">⚡ ${escHtml(fwTri('Core + Pro', 'Tout MAJ (Core + Pro)', 'Todo'))}</button>` : ''}
        </div>
        ${st.autoupdate_status && st.autoupdate_status.checked_at ? `
          <div class="adm-meta-note">🕒 ${escHtml(st.autoupdate_status.checked_at)} — ${escHtml(st.autoupdate_status.message || st.autoupdate_status.status || '')}${st.autoupdate_status.error ? ` <span style="color:#f87171;">(${escHtml(st.autoupdate_status.error)})</span>` : ''}</div>
        ` : ''}
        <div id="adm-pro-upd-check-msg" style="display:none;margin-top:10px;padding:9px 12px;border-radius:8px;font-size:.82rem;"></div>

        <details class="sec-details" style="margin-top:12px;">
          <summary><span>⚙️ ${escHtml(fwTri('Advanced (update URL & manual .tar.gz)', 'Options avancées (serveur MAJ & installation manuelle)', 'Avanzado'))}</span><span style="font-size:.73rem;color:var(--win-muted)">▾</span></summary>
          <div class="adm-row-bar" style="margin-top:10px;">
            <input type="url" id="adm-pro-upd-url" class="adm-grow" value="${escHtml(ucfg.update_url || 'https://isrgo.com/api/pro/latest.tar.gz')}" placeholder="https://isrgo.com/api/pro/latest.tar.gz">
            <select id="adm-pro-upd-ch">
              <option value="stable" ${ucfg.channel === 'stable' ? 'selected' : ''}>Stable</option>
              <option value="beta" ${ucfg.channel === 'beta' ? 'selected' : ''}>Beta</option>
            </select>
            <label class="cmd-btn" style="cursor:pointer;">
              📦 ${escHtml(fwTri('Install .tar.gz', 'Importer .tar.gz', 'Importar .tar.gz'))}
              <input type="file" id="adm-pro-pack-file" accept=".tar.gz,.tgz,application/gzip" style="display:none;">
            </label>
            ${st.pro_installed ? `<button type="button" class="cmd-btn" id="adm-pro-pack-del" style="color:#f87171;">🗑️</button>` : ''}
          </div>
          ${modsHtml}
        </details>
      </div>
    </div>
  `;

  box.querySelector('#adm-pro-key-save')?.addEventListener('click', (e) => {
    const val = (box.querySelector('#adm-pro-key-inp')?.value || '').trim();
    if (!val || val.includes('…')) {
      showToast(fwTri('Please paste a full ISRBOX-PRO key.', 'Collez la clé complète ISRBOX-PRO.', 'Pega la clave completa.'), 'err');
      return;
    }
    window.isrAdmBtnBusy(e.currentTarget, fwTri('Activating…', 'Activation…', 'Activando…'), async () => {
      const r = await admProApi('license_save', { license_key: val });
      if (r && r.ok) {
        showToast(fwTri('Pro license activated! Reload page to load Pro UI modules.', 'Licence Pro activée ! Rechargez la page pour charger les modules Pro.', 'Licencia activada.'), 'ok');
        renderAdminProTab(box, meta);
      } else {
        showToast((r && r.error) || 'Erreur', 'err');
      }
    });
  });

  box.querySelector('#adm-pro-key-clear')?.addEventListener('click', (e) => {
    if (!confirm(fwTri('Remove stored Pro license key?', 'Retirer la clé de licence Pro ?', '¿Eliminar licencia?'))) return;
    window.isrAdmBtnBusy(e.currentTarget, fwTri('Removing…', 'Retrait…', 'Eliminando…'), async () => {
      const r = await admProApi('license_clear');
      if (r && r.ok) {
        showToast(fwTri('License removed.', 'Licence retirée.', 'Licencia eliminada.'), 'ok');
        renderAdminProTab(box, meta);
      }
    });
  });

  box.querySelector('#adm-pro-pack-file')?.addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    window.isrAdmSetBusy(true, fwTri('Installing Pro pack…', 'Installation du pack Pro…', 'Instalando…'), f.name);
    try {
      const r = await admProApi('pack_install', {}, f);
      e.target.value = '';
      if (r && r.ok) {
        showToast(fwTri('Pro pack installed! Reloading UI recommended.', 'Pack Pro installé ! Rechargez la page (F5) pour activer les modules.', 'Pack Pro instalado.'), 'ok');
        renderAdminProTab(box, meta);
      } else {
        showToast((r && r.error) || 'Erreur installation', 'err');
      }
    } finally {
      window.isrAdmSetBusy(false);
    }
  });

  box.querySelector('#adm-pro-pack-del')?.addEventListener('click', (e) => {
    if (!confirm(fwTri('Uninstall all Pro modules? Community features are untouched.', 'Désinstaller le pack Pro ? Les fonctions Community restent intactes.', '¿Desinstalar pack Pro?'))) return;
    window.isrAdmBtnBusy(e.currentTarget, fwTri('Removing…', 'Suppression…', 'Eliminando…'), async () => {
      const r = await admProApi('pack_remove');
      if (r && r.ok) {
        showToast(fwTri('Pro pack removed.', 'Pack Pro désinstallé.', 'Pack eliminado.'), 'ok');
        renderAdminProTab(box, meta);
      }
    });
  });

  box.querySelector('#adm-pro-upd-save')?.addEventListener('click', (e) => {
    const url = (box.querySelector('#adm-pro-upd-url')?.value || '').trim();
    const ch = box.querySelector('#adm-pro-upd-ch')?.value || 'stable';
    const autoEn = box.querySelector('#adm-pro-auto-en')?.checked ? '1' : '0';
    const autoCore = box.querySelector('#adm-pro-auto-core')?.checked ? '1' : '0';
    const autoIv = box.querySelector('#adm-pro-auto-iv')?.value || '6h';
    window.isrAdmBtnBusy(e.currentTarget, fwTri('Saving…', 'Enregistrement…', 'Guardando…'), async () => {
      const r = await admProApi('update_cfg', {
        update_url: url,
        channel: ch,
        auto_update: autoEn,
        auto_update_core: autoCore,
        auto_update_interval: autoIv,
      });
      if (r && r.ok) {
        showToast(fwTri('Pro update config & timer saved.', 'Configuration et planificateur enregistrés.', 'Guardado.'), 'ok');
        renderAdminProTab(box, meta);
      } else {
        showToast((r && r.error) || 'Erreur', 'err');
      }
    });
  });

  box.querySelector('#adm-pro-upd-chk')?.addEventListener('click', (e) => {
    const msgBox = box.querySelector('#adm-pro-upd-check-msg');
    window.isrAdmBtnBusy(e.currentTarget, fwTri('Checking…', 'Vérification…', 'Comprobando…'), async () => {
      const r = await admProApi('check_update');
      if (msgBox) {
        msgBox.style.display = 'block';
        if (!r || !r.ok || r.error) {
          msgBox.style.background = 'rgba(239,68,68,.14)';
          msgBox.style.color = '#f87171';
          msgBox.textContent = '⚠️ ' + ((r && r.error) || 'Erreur vérification');
        } else if (r.update_available) {
          msgBox.style.background = 'rgba(34,197,94,.16)';
          msgBox.style.color = '#4ade80';
          msgBox.innerHTML = `🚀 <strong>Pack Pro v${escHtml(r.remote_version)} disponible</strong> (actuelle : ${r.current_version ? 'v' + escHtml(r.current_version) : 'non installé'})${r.notes ? ' — ' + escHtml(r.notes) : ''}`;
        } else {
          msgBox.style.background = 'rgba(56,189,248,.14)';
          msgBox.style.color = '#38bdf8';
          msgBox.textContent = `✅ Pack Pro à jour (v${r.current_version || r.remote_version || '?'})`;
        }
      }
      if (meta) checkAppUpdate(meta, true);
    });
  });

  box.querySelector('#adm-pro-upd-run')?.addEventListener('click', (e) => {
    window.isrAdmBtnBusy(
      e.currentTarget,
      fwTri('Updating Pro…', 'Mise à jour Pro…', 'Actualizando…'),
      async () => {
        const r = await admProApi('update_online');
        if (r && r.ok) {
          showToast(fwTri('Pro updated! Reload page to apply.', 'IsrBox Pro mis à jour ! Rechargez la page.', 'Actualizado.'), 'ok');
          renderAdminProTab(box, meta);
          if (meta) checkAppUpdate(meta, true);
        } else {
          showToast((r && r.error) || 'Erreur mise à jour Pro', 'err');
        }
      },
      fwTri('Downloading & installing Pro pack…', 'Téléchargement et installation du pack Pro…', 'Descargando…')
    );
  });

  box.querySelector('#adm-pro-auto-now')?.addEventListener('click', (e) => {
    window.isrAdmBtnBusy(
      e.currentTarget,
      fwTri('Updating…', 'Mise à jour…', 'Actualizando…'),
      async () => {
        const r = await admProApi('autoupdate_run');
        if (r && r.ok) {
          showToast(r.message || fwTri('Auto-update check complete.', 'Vérification terminée.', 'Listo.'), r.error ? 'err' : 'ok');
          if (r.core_updated || r.pro_updated) {
            setTimeout(() => window.location.reload(), 2500);
          } else {
            renderAdminProTab(box, meta);
          }
        } else {
          showToast((r && r.error) || 'Erreur', 'err');
        }
      },
      fwTri('Checking Core & Pro updates…', 'Vérification et installation des mises à jour…', 'Comprobando…')
    );
  });
}










