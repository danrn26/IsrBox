#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/danrn26/IsrBox.git"
APP_BASE="/opt/samba-manager"
DATA_DIR="/data"
BACKUP_DIR="/mnt/backup-data"

if [[ $EUID -ne 0 ]]; then
  echo "❌ Please run this script as root (sudo bash)."
  exit 1
fi

# Helper: trilingual output (FR / EN / ES)
UI_LANG="fr"
msg() {
  local fr="$1" en="$2" es="$3"
  case "$UI_LANG" in
    en) printf '%s' "$en" ;;
    es) printf '%s' "$es" ;;
    *)  printf '%s' "$fr" ;;
  esac
}

# Helper: read from /dev/tty so "curl ... | sudo bash" stays interactive
tty_read() {
  local prompt="$1" varname="$2" default_val="${3:-}" val=""
  if [[ -r /dev/tty ]]; then
    read -rp "$prompt" val < /dev/tty || val="$default_val"
  else
    val="$default_val"
  fi
  printf -v "$varname" '%s' "${val:-$default_val}"
}

tty_read_secret() {
  local prompt="$1" varname="$2" val=""
  if [[ -r /dev/tty ]]; then
    read -rsp "$prompt" val < /dev/tty || val=""
    echo "" > /dev/tty
  fi
  printf -v "$varname" '%s' "$val"
}

is_yes() {
  [[ "${1:-}" =~ ^[YyOoSs] ]]
}

clear 2>/dev/null || true
echo "============================================================"
echo "     🛡️  IsrBox — Interactive Installer (Ubuntu / Debian)"
echo "============================================================"
echo ""

# ------------------------------------------------------------
# 1. LANGUAGE / LANGUE / IDIOMA
# ------------------------------------------------------------
echo "1) Choisissez la langue / Choose language / Elige el idioma:"
echo "   [1] Français (défaut)"
echo "   [2] English"
echo "   [3] Español"
tty_read "   👉 Choix [1/2/3] (défaut: 1): " LANG_CHOICE "1"
case "${LANG_CHOICE,,}" in
  2|en|english)  UI_LANG="en" ;;
  3|es|spanish|espanol|español) UI_LANG="es" ;;
  *)             UI_LANG="fr" ;;
esac
echo ""

# ------------------------------------------------------------
# 2. NETWORK MODE: LAN vs INTERNET vs GATEWAY (INTERNET + LAN)
# ------------------------------------------------------------
echo "2) $(msg \
  "Choisissez le mode réseau du serveur (modifiable plus tard dans Admin) :" \
  "Choose server network mode (switchable later in Admin):" \
  "Elige el modo de red del servidor (cambiable después en Admin):")"
echo "   [1] $(msg \
  "LAN uniquement — Réseau local SANS pare-feu (port 8088, SMB local ouvert)" \
  "LAN Only — Local network WITHOUT firewall (port 8088, local SMB open)" \
  "Solo LAN — Red local SIN cortafuegos (puerto 8088, SMB local abierto)")"
echo "   [2] $(msg \
  "Web Internet — Exposé publiquement AVEC pare-feu strict (port 443, WebDAV HTTPS)" \
  "Web Internet — Publicly exposed WITH strict firewall (port 443, WebDAV HTTPS)" \
  "Web Internet — Expuesto públicamente CON cortafuegos estricto (puerto 443, WebDAV)")"
echo "   [3] $(msg \
  "Web Internet + LAN (Gateway) — Pare-feu WAN + Passerelle NAT + DHCP/DNS (port 443)" \
  "Web Internet + LAN (Gateway) — WAN Firewall + NAT Gateway + DHCP/DNS (port 443)" \
  "Web Internet + LAN (Gateway) — Cortafuegos WAN + NAT + DHCP/DNS (puerto 443)")"

tty_read "   👉 $(msg "Choix [1/2/3] (défaut: 1): " "Choice [1/2/3] (default: 1): " "Opción [1/2/3] (predeterminado: 1): ")" NET_CHOICE "1"
GW_WAN_IFACE=""
GW_LAN_IFACE=""
GW_LAN_CIDR="192.168.50.1/24"
GW_DHCP_ENABLED="false"
if [[ "${NET_CHOICE,,}" == "3" || "${NET_CHOICE,,}" == "gateway" || "${NET_CHOICE,,}" == "gw" ]]; then
  NET_MODE="gateway"
  DEFAULT_PORT="443"
  DEF_WAN="$(ip -4 route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
  AVAIL_NICS="$(ip -o link show 2>/dev/null | awk -F': ' '$2 !~ /^(lo|wg|docker|br-|veth|virbr)/ {print $2}' | tr '\n' ' ')"
  DEF_LAN="$(for n in $AVAIL_NICS; do [[ "$n" != "$DEF_WAN" ]] && { echo "$n"; break; }; done)"
  echo "   🔌 $(msg "Cartes réseau détectées" "Detected network interfaces" "Tarjetas de red detectadas"): ${AVAIL_NICS:-none}"
  tty_read "   🌍 $(msg "Interface WAN / Internet (défaut: ${DEF_WAN:-eth0}): " "WAN / Internet interface (default: ${DEF_WAN:-eth0}): " "Interfaz WAN / Internet (pred.: ${DEF_WAN:-eth0}): ")" GW_WAN_IFACE "${DEF_WAN:-eth0}"
  tty_read "   🏠 $(msg "Interface LAN / Réseau local (défaut: ${DEF_LAN:-eth1}): " "LAN / Local network interface (default: ${DEF_LAN:-eth1}): " "Interfaz LAN / Red local (pred.: ${DEF_LAN:-eth1}): ")" GW_LAN_IFACE "${DEF_LAN:-eth1}"
  tty_read "   🔢 $(msg "IP Passerelle LAN / CIDR (défaut: 192.168.50.1/24): " "LAN Gateway IP / CIDR (default: 192.168.50.1/24): " "IP Puerta de enlace LAN / CIDR (pred.: 192.168.50.1/24): ")" GW_LAN_CIDR "192.168.50.1/24"
  tty_read "   🧭 $(msg "Activer le serveur DHCP + DNS local (dnsmasq) sur le LAN ? [O/n]: " "Enable built-in DHCP + Local DNS (dnsmasq) on LAN? [Y/n]: " "¿Activar servidor DHCP + DNS local (dnsmasq) en LAN? [S/n]: ")" INP_DHCP "y"
  is_yes "$INP_DHCP" && GW_DHCP_ENABLED="true"
elif [[ "${NET_CHOICE,,}" == "2" || "${NET_CHOICE,,}" == "internet" || "${NET_CHOICE,,}" == "wan" || "${NET_CHOICE,,}" == "public" ]]; then
  NET_MODE="internet"
  DEFAULT_PORT="443"
else
  NET_MODE="lan"
  DEFAULT_PORT="8088"
fi
echo ""

# ------------------------------------------------------------
# 3. ADMIN USERNAME & PASSWORD
# ------------------------------------------------------------
echo "3) $(msg \
  "Compte administrateur principal :" \
  "Primary administrator account:" \
  "Cuenta de administrador principal:")"
while true; do
  tty_read "   👉 $(msg "Nom de l'administrateur (défaut: admin): " "Admin username (default: admin): " "Nombre del administrador (predeterminado: admin): ")" ADMIN_USER "admin"
  ADMIN_USER="$(printf '%s' "$ADMIN_USER" | tr -d '[:space:]')"
  if [[ "$ADMIN_USER" == "root" ]]; then
    echo "   ⚠️  $(msg "Utilisez un autre nom que 'root'." "Please choose a username other than 'root'." "Elige un nombre distinto de 'root'.")"
    continue
  fi
  if [[ "$ADMIN_USER" =~ ^[a-zA-Z][a-zA-Z0-9._-]{1,31}$ ]]; then
    break
  fi
  echo "   ⚠️  $(msg "Nom invalide (lettres, chiffres, '.', '_' ou '-', 2 à 32 caractères)." "Invalid username (letters, digits, '.', '_' or '-', 2-32 chars)." "Nombre inválido (letras, dígitos, '.', '_' o '-', 2-32 caracteres).")"
done

while true; do
  tty_read_secret "   🔑 $(msg "Mot de passe pour ${ADMIN_USER} (min 4 caractères): " "Password for ${ADMIN_USER} (min 4 chars): " "Contraseña para ${ADMIN_USER} (mín. 4 caracteres): ")" ADMIN_PASS
  if [[ ${#ADMIN_PASS} -lt 4 ]]; then
    echo "   ⚠️  $(msg "Le mot de passe doit contenir au moins 4 caractères." "Password must be at least 4 characters." "La contraseña debe tener al menos 4 caracteres.")"
    continue
  fi
  tty_read_secret "   🔑 $(msg "Confirmez le mot de passe: " "Confirm password: " "Confirma la contraseña: ")" ADMIN_PASS2
  if [[ "$ADMIN_PASS" == "$ADMIN_PASS2" ]]; then
    break
  fi
  echo "   ⚠️  $(msg "Les mots de passe ne correspondent pas. Réessayez." "Passwords do not match. Please try again." "Las contraseñas no coinciden. Inténtalo de nuevo.")"
done
echo ""

# ------------------------------------------------------------
# 4. SERVER NAME (HOSTNAME)
# ------------------------------------------------------------
CUR_HOST="$(hostname 2>/dev/null || echo 'isrbox')"
[[ -z "$CUR_HOST" ]] && CUR_HOST="isrbox"
echo "4) $(msg \
  "Nom du serveur (hostname réseau, ex: isrbox ou nas.mondomaine.com) :" \
  "Server name (network hostname, e.g. isrbox or nas.mydomain.com):" \
  "Nombre del servidor (hostname de red, ej: isrbox o nas.midominio.com):")"
while true; do
  tty_read "   👉 $(msg "Nom du serveur (défaut: ${CUR_HOST}): " "Server name (default: ${CUR_HOST}): " "Nombre del servidor (predeterminado: ${CUR_HOST}): ")" SERVER_NAME "${CUR_HOST}"
  SERVER_NAME="$(printf '%s' "$SERVER_NAME" | tr -d '[:space:]')"
  if [[ "$SERVER_NAME" =~ ^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,61}[a-zA-Z0-9])?$ && "$SERVER_NAME" != *".."* ]]; then
    break
  fi
  echo "   ⚠️  $(msg "Nom de serveur invalide (lettres, chiffres, '-' et '.')." "Invalid server name (letters, digits, '-' and '.')." "Nombre de servidor inválido (letras, dígitos, '-' y '.').")"
done
SERVER_SHORT="${SERVER_NAME%%.*}"
# Samba NetBIOS name max 15 chars uppercase-safe
NETBIOS_NAME="$(printf '%s' "${SERVER_SHORT}" | tr -cd 'a-zA-Z0-9-' | cut -c1-15)"
[[ -z "$NETBIOS_NAME" ]] && NETBIOS_NAME="ISRBOX"
echo ""

# ------------------------------------------------------------
# 5. NETWORK PORT, DOMAIN (INTERNET / LOCAL), TLS & OPTIONAL MODULES
# ------------------------------------------------------------
tty_read "🌐 $(msg "Port HTTPS Web (défaut: ${DEFAULT_PORT}): " "Web HTTPS port (default: ${DEFAULT_PORT}): " "Puerto HTTPS Web (predeterminado: ${DEFAULT_PORT}): ")" INP_PORT "${DEFAULT_PORT}"
WEB_PORT="${DEFAULT_PORT}"
if [[ "$INP_PORT" =~ ^[0-9]+$ ]] && (( INP_PORT >= 1 && INP_PORT <= 65535 )); then
  WEB_PORT="$INP_PORT"
fi

DOMAIN_TYPE="local"
PUBLIC_DOMAIN=""
LE_EMAIL=""
ISSUE_LOCAL_CA="false"
REQUIRE_2FA_ADMINS="false"

if [[ "$NET_MODE" == "internet" || "$NET_MODE" == "gateway" ]]; then
  DOMAIN_TYPE="internet"
  DEFAULT_DOM=""
  [[ "$SERVER_NAME" == *.* ]] && DEFAULT_DOM="$SERVER_NAME"
  tty_read "🌍 $(msg "Type de domaine — [1] Internet public (défaut) / [2] Local (.local / .lan) [1/2]: " "Domain type — [1] Public Internet (default) / [2] Local (.local / .lan) [1/2]: " "Tipo de dominio — [1] Internet público (pred.) / [2] Local (.local / .lan) [1/2]: ")" DT_CH "1"
  [[ "${DT_CH,,}" == "2" || "${DT_CH,,}" == "local" ]] && DOMAIN_TYPE="local"
  if [[ "$DOMAIN_TYPE" == "internet" ]]; then
    tty_read "🌍 $(msg "Nom de domaine public pour Let's Encrypt (laisser vide pour auto-signé${DEFAULT_DOM:+, défaut: $DEFAULT_DOM}): " "Public domain for Let's Encrypt (leave blank for self-signed${DEFAULT_DOM:+, default: $DEFAULT_DOM}): " "Dominio público para Let's Encrypt (vacío para autofirmado${DEFAULT_DOM:+, pred.: $DEFAULT_DOM}): ")" PUBLIC_DOMAIN "${DEFAULT_DOM}"
    PUBLIC_DOMAIN="$(printf '%s' "$PUBLIC_DOMAIN" | tr -d '[:space:]')"
    if [[ -n "$PUBLIC_DOMAIN" ]]; then
      tty_read "📧 $(msg "Email pour le certificat Let's Encrypt (laisser vide pour ignorer): " "Email for Let's Encrypt certificate (leave blank to skip): " "Email para el certificado Let's Encrypt (vacío para omitir): ")" LE_EMAIL ""
      LE_EMAIL="$(printf '%s' "$LE_EMAIL" | tr -d '[:space:]')"
    fi
  else
    tty_read "🏠 $(msg "Nom de domaine local (défaut: ${SERVER_SHORT}.local): " "Local domain name (default: ${SERVER_SHORT}.local): " "Dominio local (pred.: ${SERVER_SHORT}.local): ")" PUBLIC_DOMAIN "${SERVER_SHORT}.local"
    PUBLIC_DOMAIN="$(printf '%s' "$PUBLIC_DOMAIN" | tr -d '[:space:]')"
    ISSUE_LOCAL_CA="true"
  fi
  tty_read "🔐 $(msg "Exiger la 2FA (Authenticator) pour les administrateurs ? [O/n]: " "Require 2FA (Authenticator) for administrators? [Y/n]: " "¿Exigir 2FA (Authenticator) para administradores? [S/n]: ")" INP_2FA "y"
  if is_yes "$INP_2FA"; then
    REQUIRE_2FA_ADMINS="true"
  fi
else
  DOMAIN_TYPE="local"
  tty_read "🏠 $(msg "Nom de domaine local (ex: ${SERVER_SHORT}.local ou box.maison.lan, défaut: ${SERVER_SHORT}.local): " "Local domain name (e.g. ${SERVER_SHORT}.local or box.home.lan, default: ${SERVER_SHORT}.local): " "Dominio local (ej: ${SERVER_SHORT}.local, pred.: ${SERVER_SHORT}.local): ")" PUBLIC_DOMAIN "${SERVER_SHORT}.local"
  PUBLIC_DOMAIN="$(printf '%s' "$PUBLIC_DOMAIN" | tr -d '[:space:]')"
  tty_read "🏛️  $(msg "Générer une Autorité de Certification Locale (CA) pour supprimer l'avertissement HTTPS en LAN ? [O/n]: " "Generate a Local Root CA certificate to remove LAN HTTPS browser warnings? [Y/n]: " "¿Generar CA Raíz Local para eliminar los avisos HTTPS en LAN? [S/n]: ")" INP_CA "y"
  is_yes "$INP_CA" && ISSUE_LOCAL_CA="true"
fi

tty_read "🦊 $(msg "Installer Firefox (navigateur distant + TigerVNC/noVNC) ? [O/n]: " "Install Firefox (remote browser + TigerVNC/noVNC)? [Y/n]: " "¿Instalar Firefox (navegador remoto + TigerVNC/noVNC)? [S/n]: ")" INSTALL_FIREFOX "y"
tty_read "📖 $(msg "Installer Calibre (conversion EPUB ↔ DOCX/MOBI) ? [O/n]: " "Install Calibre (EPUB <-> DOCX/MOBI conversion)? [Y/n]: " "¿Instalar Calibre (conversión EPUB <-> DOCX/MOBI)? [S/n]: ")" INSTALL_CALIBRE "y"
tty_read "📊 $(msg "Installer IsrBox Office / Collabora Online maintenant (~450 Mo) ? [o/N]: " "Install IsrBox Office / Collabora Online now (~450 MB)? [y/N]: " "¿Instalar IsrBox Office / Collabora Online ahora (~450 MB)? [s/N]: ")" INSTALL_OFFICE "n"
tty_read "✨ $(msg "Installer IsrBox AI (Ollama local sans GPU) maintenant ? [o/N]: " "Install IsrBox AI (local CPU-only Ollama) now? [y/N]: " "¿Instalar IsrBox AI (Ollama local sin GPU) ahora? [s/N]: ")" INSTALL_AI "n"

# ------------------------------------------------------------
# SUMMARY & CONFIRMATION
# ------------------------------------------------------------
LATER_HINT="$(msg "installable plus tard dans Admin" "installable later in Admin" "instalable después en Admin")"
MODE_DESC="$(msg "SANS pare-feu" "NO firewall" "SIN cortafuegos")"
if [[ "$NET_MODE" == "internet" ]]; then
  MODE_DESC="$(msg "Pare-feu STRICT + WebDAV" "STRICT firewall + WebDAV" "Cortafuegos ESTRICTO + WebDAV")"
elif [[ "$NET_MODE" == "gateway" ]]; then
  MODE_DESC="$(msg "Pare-feu WAN + Gateway NAT (${GW_WAN_IFACE}↔${GW_LAN_IFACE})" "WAN Firewall + NAT Gateway (${GW_WAN_IFACE}↔${GW_LAN_IFACE})" "Cortafuegos WAN + Gateway NAT (${GW_WAN_IFACE}↔${GW_LAN_IFACE})")"
fi
echo ""
echo "============================================================"
echo "  📋 $(msg "Récapitulatif de l'installation IsrBox" "IsrBox Installation Summary" "Resumen de instalación de IsrBox")"
echo "============================================================"
echo "  1. $(msg "Langue" "Language" "Idioma")            : ${UI_LANG^^}"
echo "  2. $(msg "Mode réseau" "Network mode" "Modo de red")       : ${NET_MODE^^} (${MODE_DESC})"
if [[ "$NET_MODE" == "gateway" ]]; then
  echo "     Gateway LAN       : ${GW_LAN_IFACE} (${GW_LAN_CIDR}) · DHCP/DNS: ${GW_DHCP_ENABLED^^}"
fi
echo "  3. $(msg "Administrateur" "Admin user" "Administrador")    : ${ADMIN_USER}"
echo "  4. $(msg "Nom du serveur" "Server name" "Servidor")    : ${SERVER_NAME}"
echo "     $(msg "Port HTTPS Web" "Web HTTPS port" "Puerto HTTPS")    : ${WEB_PORT}"
if [[ -n "$PUBLIC_DOMAIN" ]]; then
  echo "     $(msg "Domaine" "Domain" "Dominio")           : ${PUBLIC_DOMAIN} (${DOMAIN_TYPE^^})$([[ -n "$LE_EMAIL" ]] && echo " · Let's Encrypt: ${LE_EMAIL}" || ([[ "$ISSUE_LOCAL_CA" == "true" ]] && echo " · IsrBox Local CA"))"
fi
echo "     Firefox           : $(is_yes "$INSTALL_FIREFOX" && echo "ON" || echo "OFF (${LATER_HINT})")"
echo "     Calibre           : $(is_yes "$INSTALL_CALIBRE" && echo "ON" || echo "OFF (${LATER_HINT})")"
echo "     IsrBox Office     : $(is_yes "$INSTALL_OFFICE" && echo "ON" || echo "OFF (${LATER_HINT})")"
echo "     IsrBox AI (Ollama): $(is_yes "$INSTALL_AI" && echo "ON" || echo "OFF (${LATER_HINT})")"
echo "============================================================"
tty_read "🚀 $(msg "Lancer l'installation ? [O/n]: " "Start installation? [Y/n]: " "¿Iniciar la instalación? [S/n]: ")" CONFIRM_GO "y"
if ! is_yes "$CONFIRM_GO"; then
  echo "$(msg "Installation annulée." "Installation cancelled." "Instalación cancelada.")"
  exit 0
fi

# ------------------------------------------------------------
# APPLY SERVER HOSTNAME
# ------------------------------------------------------------
echo ""
echo "🏷️  [0/6] $(msg "Configuration du nom du serveur (${SERVER_NAME})..." "Configuring server hostname (${SERVER_NAME})..." "Configurando el nombre del servidor (${SERVER_NAME})...")"
if command -v hostnamectl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
  hostnamectl set-hostname "${SERVER_NAME}" || true
else
  echo "${SERVER_NAME}" > /etc/hostname
  hostname "${SERVER_NAME}" 2>/dev/null || true
fi
if [[ -f /etc/hosts ]]; then
  if grep -Eq '^127\.0\.1\.1[[:space:]]' /etc/hosts; then
    sed -i -E "s|^127\.0\.1\.1[[:space:]].*|127.0.1.1\t${SERVER_NAME} ${SERVER_SHORT}|" /etc/hosts
  else
    printf '127.0.1.1\t%s %s\n' "${SERVER_NAME}" "${SERVER_SHORT}" >> /etc/hosts
  fi
fi

# ------------------------------------------------------------
# STEP 1: CLOCK SYNC, SYSTEM UPDATE & DEPENDENCIES
# ------------------------------------------------------------
echo "🕒 [1/6] $(msg "Synchronisation de l'horloge, mise à jour du système et dépendances..." "Syncing system clock, upgrading OS & installing dependencies..." "Sincronizando reloj, actualizando el sistema e instalando dependencias...")"
export DEBIAN_FRONTEND=noninteractive

sync_system_clock() {
  if command -v timedatectl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
    timedatectl set-ntp true >/dev/null 2>&1 || true
    systemctl restart systemd-timesyncd >/dev/null 2>&1 || true
    sleep 2
  fi
  local synced="no"
  if command -v timedatectl >/dev/null 2>&1; then
    timedatectl status 2>/dev/null | grep -qi "System clock synchronized: yes" && synced="yes"
  fi
  if [[ "$synced" != "yes" ]] || [[ "${1:-}" == "force" ]]; then
    local http_date=""
    for url in "https://security.ubuntu.com" "https://archive.ubuntu.com" "https://deb.debian.org"; do
      if command -v curl >/dev/null 2>&1; then
        http_date="$(curl -fsI --max-time 8 "$url" 2>/dev/null | awk 'BEGIN{IGNORECASE=1} /^Date:/ {sub(/^Date:[ \t]*/,""); sub(/\r$/,""); print; exit}')"
      elif command -v wget >/dev/null 2>&1; then
        http_date="$(wget -qS --spider --timeout=8 "$url" 2>&1 | awk 'BEGIN{IGNORECASE=1} /^[ \t]*Date:/ {sub(/^[ \t]*Date:[ \t]*/,""); sub(/\r$/,""); print; exit}')"
      fi
      [[ -n "$http_date" ]] && break
    done
    if [[ -n "$http_date" ]]; then
      date -s "$http_date" >/dev/null 2>&1 || true
      hwclock --systohc >/dev/null 2>&1 || true
    fi
  fi
}

wait_for_apt_lock() {
  local waited=0
  while (command -v fuser >/dev/null 2>&1 && fuser /var/lib/apt/lists/lock /var/lib/dpkg/lock /var/lib/dpkg/lock-frontend >/dev/null 2>&1) \
     || pgrep -x "apt-get|apt|dpkg|unattended-upgr" >/dev/null 2>&1; do
    if (( waited == 0 )); then
      echo "⏳ $(msg "Un autre processus APT/mise à jour Ubuntu est en cours — attente de la fin..." "Another Ubuntu APT update is running in background — waiting for lock..." "Otro proceso APT de Ubuntu está en curso — esperando liberación...")"
    fi
    sleep 3
    waited=$((waited + 3))
    if (( waited >= 180 )); then
      break
    fi
  done
}

sync_system_clock
wait_for_apt_lock

APT_LOCK_OPT=(-o DPkg::Lock::Timeout=180)
APT_UPD_ERR="$(mktemp)"
if ! apt-get "${APT_LOCK_OPT[@]}" update -qq 2>"$APT_UPD_ERR"; then
  if grep -qi "not valid yet" "$APT_UPD_ERR"; then
    echo "⚠️  $(msg "Horloge décalée détectée — resynchronisation forcée de la date..." "Clock skew detected — forcing HTTP clock sync..." "Desfase horario detectado — sincronizando fecha vía HTTP...")"
    sync_system_clock force
  else
    cat "$APT_UPD_ERR" >&2
  fi
  wait_for_apt_lock
  apt-get "${APT_LOCK_OPT[@]}" update -qq
fi
rm -f "$APT_UPD_ERR"

echo "⬆️  $(msg "Mise à jour complète du système (apt upgrade)..." "Upgrading system packages (apt upgrade)..." "Actualizando el sistema (apt upgrade)...")"
wait_for_apt_lock
apt-get "${APT_LOCK_OPT[@]}" upgrade -y -qq -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold"

PKGS=(
  git curl ca-certificates openssl rsync quota iptables iproute2
  samba smbclient wsdd-server avahi-daemon
  mariadb-server
  apache2 php libapache2-mod-php php-mysql php-mbstring php-xml php-zip
  python3 python3-pymysql python3-fitz python3-pil ghostscript unattended-upgrades fail2ban
  p7zip-full zip unzip zstd
  wireguard wireguard-tools qrencode
)
if is_yes "$INSTALL_CALIBRE"; then
  PKGS+=(calibre)
fi
wait_for_apt_lock
apt-get "${APT_LOCK_OPT[@]}" install -y -qq "${PKGS[@]}"

# ------------------------------------------------------------
# STEP 2: DEPLOY FILES
# ------------------------------------------------------------
echo "📁 [2/6] $(msg "Déploiement d'IsrBox dans ${APP_BASE}..." "Deploying IsrBox into ${APP_BASE}..." "Desplegando IsrBox en ${APP_BASE}...")"
mkdir -p "${APP_BASE}" "${APP_BASE}/config" "${APP_BASE}/tmp" \
         "${DATA_DIR}/global" "${DATA_DIR}/users" "${DATA_DIR}/groups" \
         "${BACKUP_DIR}" /etc/iptables /var/lib/isrbox-photos

GIT_REPO_DIR="/root/samba-manager"
if [[ -d "${GIT_REPO_DIR}/.git" ]]; then
  git -c safe.directory='*' -C "${GIT_REPO_DIR}" fetch origin main >/dev/null 2>&1 || true
  git -c safe.directory='*' -C "${GIT_REPO_DIR}" reset --hard origin/main >/dev/null 2>&1 || true
else
  rm -rf "${GIT_REPO_DIR}"
  git clone --depth 1 "${REPO_URL}" "${GIT_REPO_DIR}"
fi
git config --global --add safe.directory "${GIT_REPO_DIR}" >/dev/null 2>&1 || true

cp -r "${GIT_REPO_DIR}/bin" "${APP_BASE}/"
cp -r "${GIT_REPO_DIR}/web" "${APP_BASE}/"
[[ -d "${GIT_REPO_DIR}/clients" ]] && cp -r "${GIT_REPO_DIR}/clients" "${APP_BASE}/"
cp "${GIT_REPO_DIR}/VERSION" "${APP_BASE}/VERSION"

# Apply chosen default UI language
sed -i "s/const DEFAULT_UI_LANG = '[^']*';/const DEFAULT_UI_LANG = '${UI_LANG}';/" "${APP_BASE}/web/index.php"

groupadd -f smbusers
chown -R root:root "${APP_BASE}/bin"
chown -R www-data:www-data "${APP_BASE}/web"
[[ -d "${APP_BASE}/clients" ]] && chown -R root:www-data "${APP_BASE}/clients" && chmod -R u=rwX,go=rX "${APP_BASE}/clients"
chown root:www-data "${APP_BASE}/tmp"
chmod 750 "${APP_BASE}/bin/"*.py
[[ -f "${APP_BASE}/bin/firefox_portal.py" ]] && chmod 755 "${APP_BASE}/bin/firefox_portal.py"
for shf in smb-dfree.sh samba-manager publish-release.sh; do
  [[ -f "${APP_BASE}/bin/${shf}" ]] && chmod 755 "${APP_BASE}/bin/${shf}"
done
[[ -f "${APP_BASE}/bin/samba-manager" ]] && ln -sf "${APP_BASE}/bin/samba-manager" /usr/local/sbin/samba-manager
chmod -R u=rwX,go=rX "${APP_BASE}/web"
chmod 770 "${APP_BASE}/tmp"
chmod 750 /var/lib/isrbox-photos
chown root:smbusers "${DATA_DIR}/global"
chmod 2775 "${DATA_DIR}/global"

# Safely enable disk quotas on DATA_DIR filesystem when supported
MOUNT_PT="$(df -P "${DATA_DIR}" | awk 'NR==2 {print $6}')"
if [[ -n "$MOUNT_PT" && -f /etc/fstab ]] && ! grep -E "^[^#]+[[:space:]]+${MOUNT_PT}[[:space:]]+" /etc/fstab | grep -q "usrquota"; then
  if grep -E "^[^#]+[[:space:]]+${MOUNT_PT}[[:space:]]+(ext4|ext3|ext2|xfs)" /etc/fstab >/dev/null 2>&1; then
    cp /etc/fstab "/etc/fstab.bak.$(date +%F_%H%M%S)"
    awk -v mp="$MOUNT_PT" '
      $0 !~ /^#/ && $2 == mp {
        if ($4 !~ /usrquota/) $4 = $4 ",usrquota"
        if ($4 !~ /grpquota/) $4 = $4 ",grpquota"
      }
      { print }
    ' /etc/fstab > /etc/fstab.tmp && mv /etc/fstab.tmp /etc/fstab
    systemctl daemon-reload >/dev/null 2>&1 || true
    mount -o remount "$MOUNT_PT" >/dev/null 2>&1 || true
  fi
fi
quotacheck -cugm "$MOUNT_PT" >/dev/null 2>&1 || true
quotaon -ug "$MOUNT_PT" >/dev/null 2>&1 || true

# ------------------------------------------------------------
# STEP 3: MARIADB
# ------------------------------------------------------------
echo "🗄️  [3/6] $(msg "Configuration de MariaDB..." "Configuring MariaDB..." "Configurando MariaDB...")"
systemctl enable --now mariadb

DB_NAME="samba_manager"
DB_USER="samba_mgr"
DB_PASS="$(openssl rand -hex 16)"

mariadb -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
SQL

(
  umask 077
  cat <<CFG > "${APP_BASE}/config/mariadb.cnf"
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=${DB_NAME}
DB_USER=${DB_USER}
DB_PASS=${DB_PASS}
CFG
)
chown root:root "${APP_BASE}/config/mariadb.cnf"
chmod 600 "${APP_BASE}/config/mariadb.cnf"

# ------------------------------------------------------------
# STEP 4: APACHE2 & TLS
# ------------------------------------------------------------
echo "🌐 [4/6] $(msg "Configuration d'Apache2 HTTPS sur le port ${WEB_PORT}..." "Configuring Apache2 HTTPS on port ${WEB_PORT}..." "Configurando Apache2 HTTPS en el puerto ${WEB_PORT}...")"
PHP_VER="$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')"
cat <<PHPINI > "/etc/php/${PHP_VER}/apache2/conf.d/99-samba-manager.ini"
upload_max_filesize = 2G
post_max_size = 2G
max_execution_time = 300
memory_limit = 512M
pcre.jit = 0
expose_php = Off
display_errors = Off
log_errors = On
session.use_strict_mode = 1
session.use_only_cookies = 1
session.cookie_httponly = 1
session.cookie_secure = 1
session.cookie_samesite = Lax
PHPINI

if [[ "${WEB_PORT}" != "443" ]]; then
  grep -Eq "^[[:space:]]*Listen[[:space:]]+${WEB_PORT}([[:space:]]|$)" /etc/apache2/ports.conf || echo "Listen ${WEB_PORT}" >> /etc/apache2/ports.conf
else
  a2dissite default-ssl.conf >/dev/null 2>&1 || true
fi

a2enmod ssl headers deflate expires proxy proxy_http proxy_wstunnel rewrite >/dev/null
SERVER_IP_TLS="$(hostname -I | awk '{print $1}')"
SAN_LIST="DNS:${SERVER_NAME},DNS:${SERVER_SHORT}.local,DNS:localhost,IP:127.0.0.1"
[[ -n "${SERVER_IP_TLS}" ]] && SAN_LIST="${SAN_LIST},IP:${SERVER_IP_TLS}"
[[ -n "${PUBLIC_DOMAIN}" && "${PUBLIC_DOMAIN}" != "${SERVER_NAME}" ]] && SAN_LIST="DNS:${PUBLIC_DOMAIN},${SAN_LIST}"

if [[ ! -f /etc/ssl/certs/samba-manager.crt ]]; then
  (umask 077 && openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
    -keyout /etc/ssl/private/samba-manager.key \
    -out /etc/ssl/certs/samba-manager.crt \
    -subj "/CN=${PUBLIC_DOMAIN:-${SERVER_NAME}}" \
    -addext "subjectAltName=${SAN_LIST}" >/dev/null 2>&1)
  chmod 600 /etc/ssl/private/samba-manager.key
  chmod 644 /etc/ssl/certs/samba-manager.crt
fi

cat <<VHOST > /etc/apache2/sites-available/samba-manager.conf
<VirtualHost *:${WEB_PORT}>
    ServerName ${PUBLIC_DOMAIN:-${SERVER_NAME}}
    DocumentRoot ${APP_BASE}/web
    SSLEngine on
    SSLCertificateFile /etc/ssl/certs/samba-manager.crt
    SSLCertificateKeyFile /etc/ssl/private/samba-manager.key
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set Referrer-Policy "same-origin"
    Header always set Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=(), usb=()"
    Header always set Content-Security-Policy "object-src 'none'; base-uri 'self'; frame-ancestors 'self'"
    <IfModule mod_deflate.c>
        AddOutputFilterByType DEFLATE text/html text/plain text/css text/javascript application/javascript application/json image/svg+xml
    </IfModule>
    <IfModule mod_expires.c>
        ExpiresActive On
        <LocationMatch "^/(js|css|img)/">
            ExpiresDefault "access plus 1 year"
            Header set Cache-Control "public, max-age=31536000, immutable"
        </LocationMatch>
    </IfModule>
    <Directory ${APP_BASE}/web>
        Options -Indexes +FollowSymLinks
        AllowOverride None
        Require all granted
    </Directory>
    # IsrBox Firefox noVNC Proxy v3
    ProxyTimeout 3600
    ProxyPass /firefox-vnc/websockify ws://127.0.0.1:6080/websockify
    ProxyPassReverse /firefox-vnc/websockify ws://127.0.0.1:6080/websockify
    ProxyPass /firefox-vnc/ http://127.0.0.1:6080/
    ProxyPassReverse /firefox-vnc/ http://127.0.0.1:6080/
    # End IsrBox Firefox noVNC Proxy
    # IsrBox WebDAV Proxy v3
    <Location /webdav>
        LimitRequestBody 0
        RequestHeader set X-Forwarded-Proto "https"
    </Location>
    ProxyPass /webdav/ http://127.0.0.1:8089/webdav/ flushpackets=on timeout=3600 disablereuse=On
    ProxyPassReverse /webdav/ http://127.0.0.1:8089/webdav/
    ProxyPassMatch ^(/webdav)$ http://127.0.0.1:8089\$1/ flushpackets=on timeout=3600 disablereuse=On
    # End IsrBox WebDAV Proxy
    ErrorLog \${APACHE_LOG_DIR}/samba-manager-error.log
    CustomLog \${APACHE_LOG_DIR}/samba-manager-access.log combined
</VirtualHost>
VHOST

a2ensite samba-manager.conf >/dev/null
systemctl enable --now apache2
systemctl reload apache2

# ------------------------------------------------------------
# STEP 5: SYSTEMD UNITS & SAMBA
# ------------------------------------------------------------
echo "⚙️  [5/6] $(msg "Installation des services systemd & Samba (${NETBIOS_NAME})..." "Installing systemd services & Samba (${NETBIOS_NAME})..." "Instalando servicios systemd y Samba (${NETBIOS_NAME})...")"
cat <<UNIT > /etc/systemd/system/samba-manager-api.service
[Unit]
Description=Samba Manager Socket API Daemon
After=network.target mariadb.service smbd.service

[Service]
Type=simple
User=root
WorkingDirectory=${APP_BASE}/bin
ExecStart=/usr/bin/python3 ${APP_BASE}/bin/samba-manager-socketd.py
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT

cat <<UNIT > /etc/systemd/system/isrbox-webdav.service
[Unit]
Description=IsrBox Native WebDAV Server (Samba Users & Permissions)
After=network.target mariadb.service smbd.service

[Service]
Type=simple
User=root
WorkingDirectory=${APP_BASE}/bin
ExecStart=/usr/bin/python3 ${APP_BASE}/bin/webdav_server.py
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

cat <<UNIT > /etc/systemd/system/isrbox-wopi.service
[Unit]
Description=IsrBox Native WOPI Server for Collabora Online (Samba Users & Quotas)
After=network.target mariadb.service smbd.service

[Service]
Type=simple
User=root
WorkingDirectory=${APP_BASE}/bin
ExecStart=/usr/bin/python3 ${APP_BASE}/bin/office_wopi_server.py
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

cat <<UNIT > /etc/systemd/system/isrbox-mail-queue.service
[Unit]
Description=IsrBox Mail Cache Sync, Offline Queue & Scheduled Send
After=network-online.target mariadb.service

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 ${APP_BASE}/bin/samba-manager-db.py --run-mail-queue
UNIT

cat <<UNIT > /etc/systemd/system/isrbox-mail-queue.timer
[Unit]
Description=Run IsrBox Mail Queue & Cache Sync every minute

[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
Unit=isrbox-mail-queue.service

[Install]
WantedBy=timers.target
UNIT

groupadd -f smbusers
cp -n /etc/samba/smb.conf /etc/samba/smb.conf.orig 2>/dev/null || true
cat << SMBCONF > /etc/samba/smb.conf
[global]
   workgroup = WORKGROUP
   netbios name = ${NETBIOS_NAME}
   server string = ${SERVER_NAME} IsrBox Server
   server role = standalone server
   security = user
   map to guest = Bad User
   server min protocol = SMB2_10
   smb encrypt = desired
   load printers = no
   disable spoolss = yes
   log file = /var/log/samba/log.%m
   max log size = 1000
   logging = file
   panic action = /usr/share/samba/panic-action %d
   obey pam restrictions = yes
   unix password sync = yes
   passwd program = /usr/bin/passwd %u
   passwd chat = *Enter\snew\s*\spassword:* %n\n *Retype\snew\s*\spassword:* %n\n *password\supdated\ssuccessfully* .
   pam password change = yes
   usershare allow guests = no

[homes]
   comment = Home Directories
   path = /data/users/%S
   browseable = no
   read only = no
   create mask = 0660
   directory mask = 0770
   valid users = %S
   dfree command = /opt/samba-manager/bin/smb-dfree.sh

[Public]
   comment = Shared Public Folder
   path = /data/global
   browseable = yes
   read only = no
   guest ok = no
   valid users = @smbusers
   force group = smbusers
   create mask = 0664
   directory mask = 2775
SMBCONF

systemctl daemon-reload
systemctl enable --now smbd nmbd || systemctl enable --now smbd
systemctl enable --now avahi-daemon wsdd-server >/dev/null 2>&1 || true
systemctl enable --now samba-manager-api.service
systemctl enable --now isrbox-mail-queue.timer >/dev/null 2>&1 || true

sleep 2

# ------------------------------------------------------------
# STEP 6: ADMIN USER, SECURITY, FIREWALL, FIREFOX & OPTIONAL OFFICE
# ------------------------------------------------------------
echo "👤 [6/6] $(msg "Création du compte admin (${ADMIN_USER}) et sécurisation (${NET_MODE^^})..." "Creating admin user (${ADMIN_USER}) & applying ${NET_MODE^^} profile..." "Creando administrador (${ADMIN_USER}) y aplicando perfil ${NET_MODE^^}...")"

WG_PORT="51820"
WG_SUBNET="10.66.66"
LAN_IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -n1)"
[[ -z "$LAN_IP" ]] && LAN_IP="$(hostname -I | awk '{print $1}')"
if [[ "$NET_MODE" == "internet" ]]; then
  if [[ -n "$PUBLIC_DOMAIN" ]]; then
    WG_HOST="$PUBLIC_DOMAIN"
  else
    WG_HOST="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null || echo "${LAN_IP}")"
  fi
else
  WG_HOST="${LAN_IP:-127.0.0.1}"
fi
WG_HOST="${WG_HOST:-127.0.0.1}"

if ! id "${ADMIN_USER}" >/dev/null 2>&1; then
  if getent group "${ADMIN_USER}" >/dev/null 2>&1; then
    useradd -m -g "${ADMIN_USER}" -s /usr/sbin/nologin "${ADMIN_USER}" || true
  else
    useradd -m -s /usr/sbin/nologin "${ADMIN_USER}" || true
  fi
fi

python3 "${APP_BASE}/bin/samba-manager-db.py" --init-db >/dev/null 2>&1 || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --apply-timers >/dev/null 2>&1 || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-wg-settings "${WG_HOST}" "${WG_PORT}" "${WG_SUBNET}.0/24" "1.1.1.1" >/dev/null 2>&1 || true
ADMIN_USER="${ADMIN_USER}" ADMIN_PASS="${ADMIN_PASS}" python3 -c 'import json,os; print(json.dumps(["--api-add-user", os.environ["ADMIN_USER"], os.environ["ADMIN_PASS"], "0"]))' | python3 "${APP_BASE}/bin/samba-manager-db.py" --stdin-json
usermod -aG smbusers "${ADMIN_USER}" || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-set-admins "${ADMIN_USER}" || true

if is_yes "$INSTALL_FIREFOX"; then
  echo "🦊 $(msg "Installation de Firefox natif & TigerVNC/noVNC..." "Installing native Firefox & TigerVNC/noVNC..." "Instalando Firefox nativo y TigerVNC/noVNC...")"
  python3 -c "import sys; sys.path.insert(0, '${APP_BASE}/bin'); import firefox_manager as fm; fm.firefox_install()" || echo "⚠️ Firefox auto-install can be retried anytime in Admin -> Firefox."
else
  echo "⏭️  $(msg "Firefox ignoré (installable en 1 clic plus tard dans Admin -> Vue d'ensemble / Firefox)." "Firefox skipped (1-click install anytime in Admin -> Overview / Firefox)." "Firefox omitido (instalable en 1 clic después en Admin -> Resumen / Firefox).")"
fi

if is_yes "$INSTALL_OFFICE"; then
  echo "📊 $(msg "Installation de Collabora Online (IsrBox Office)..." "Installing Collabora Online (IsrBox Office)..." "Instalando Collabora Online (IsrBox Office)...")"
  python3 "${APP_BASE}/bin/samba-manager-db.py" --api-office-install >/dev/null 2>&1 || echo "⚠️ Office install can be retried anytime in Admin -> Office."
fi

if is_yes "$INSTALL_AI"; then
  echo "✨ $(msg "Installation d'IsrBox AI (Ollama local 100% CPU)..." "Installing IsrBox AI (local CPU-only Ollama)..." "Instalando IsrBox AI (Ollama local CPU)...")"
  python3 "${APP_BASE}/bin/samba-manager-db.py" --api-ai-admin-install >/dev/null 2>&1 || echo "⚠️ Local AI install can be retried anytime in Admin -> IA Locale / App Store."
fi

HSTS_VAL="false"
if [[ ( "$NET_MODE" == "internet" || "$NET_MODE" == "gateway" ) && "$DOMAIN_TYPE" == "internet" && -n "$PUBLIC_DOMAIN" && -n "$LE_EMAIL" ]]; then
  echo "🔐 $(msg "Demande du certificat Let's Encrypt pour ${PUBLIC_DOMAIN}..." "Requesting Let's Encrypt certificate for ${PUBLIC_DOMAIN}..." "Solicitando certificado Let's Encrypt para ${PUBLIC_DOMAIN}...")"
  if python3 "${APP_BASE}/bin/samba-manager-db.py" --api-sec-letsencrypt "${PUBLIC_DOMAIN}" "${LE_EMAIL}" "standalone" >/dev/null 2>&1; then
    HSTS_VAL="true"
  else
    echo "⚠️ $(msg "Let's Encrypt a échoué (DNS ou port 80 non prêt) — certificat auto-signé conservé, réessayable dans Admin -> Sécurité." "Let's Encrypt failed (DNS/port 80 not ready) — keeping self-signed cert; retry anytime in Admin -> Security." "Let's Encrypt falló (DNS/puerto 80 no listo) — se mantiene autofirmado; reintenta en Admin -> Seguridad.")"
  fi
fi

echo "🛡️ $(msg "Application du mode réseau (${NET_MODE^^}), domaine, pare-feu & durcissement..." "Applying network mode (${NET_MODE^^}), domain, firewall & hardening..." "Aplicando modo de red (${NET_MODE^^}), dominio, cortafuegos y seguridad...")"
F2B_ENABLED="false"
[[ "$NET_MODE" == "internet" || "$NET_MODE" == "gateway" ]] && F2B_ENABLED="true"
SEC_JSON="{\"require_2fa_admins\":${REQUIRE_2FA_ADMINS},\"require_2fa_all\":false,\"session_idle_timeout_min\":60,\"hsts_enabled\":${HSTS_VAL},\"fail2ban_enabled\":${F2B_ENABLED},\"fail2ban_maxretry\":5,\"fail2ban_findtime_min\":15,\"fail2ban_bantime_min\":60,\"fail2ban_protect_ssh\":true,\"trust_proxy_headers\":false}"
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-sec-set-settings "${SEC_JSON}" >/dev/null 2>&1 || true

NET_PAYLOAD="$(NET_MODE="$NET_MODE" WEB_PORT="$WEB_PORT" DOMAIN_TYPE="$DOMAIN_TYPE" PUBLIC_DOMAIN="$PUBLIC_DOMAIN" GW_WAN_IFACE="$GW_WAN_IFACE" GW_LAN_IFACE="$GW_LAN_IFACE" GW_LAN_CIDR="$GW_LAN_CIDR" GW_DHCP_ENABLED="$GW_DHCP_ENABLED" ISSUE_LOCAL_CA="$ISSUE_LOCAL_CA" REQUIRE_2FA_ADMINS="$REQUIRE_2FA_ADMINS" python3 -c '
import json, os
print(json.dumps({
  "mode": os.environ["NET_MODE"],
  "web_port": os.environ["WEB_PORT"],
  "domain_type": os.environ["DOMAIN_TYPE"],
  "domain": os.environ["PUBLIC_DOMAIN"],
  "wan_iface": os.environ["GW_WAN_IFACE"],
  "lan_iface": os.environ["GW_LAN_IFACE"],
  "lan_cidr": os.environ["GW_LAN_CIDR"],
  "dhcp_enabled": os.environ["GW_DHCP_ENABLED"] == "true",
  "dns_enabled": os.environ["GW_DHCP_ENABLED"] == "true",
  "issue_local_ca": os.environ["ISSUE_LOCAL_CA"] == "true",
  "require_2fa_admins": os.environ["REQUIRE_2FA_ADMINS"] == "true",
}))
')"
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-net-apply "${NET_PAYLOAD}" >/dev/null 2>&1 || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-perf-apply >/dev/null 2>&1 || true

if [[ "$HSTS_VAL" == "true" ]]; then
  iptables -I INPUT 3 -p tcp --dport 80 -m comment --comment "Let's Encrypt ACME" -j ACCEPT >/dev/null 2>&1 || true
  iptables-save > /etc/iptables/rules.v4 2>/dev/null || true
fi

# Also open ports in UFW if UFW is active
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "${WEB_PORT}/tcp" >/dev/null || true
  [[ "$HSTS_VAL" == "true" ]] && ufw allow 80/tcp >/dev/null || true
  if [[ "$NET_MODE" == "lan" ]]; then
    ufw allow from 10.0.0.0/8 to any port 445 proto tcp >/dev/null || true
    ufw allow from 172.16.0.0/12 to any port 445 proto tcp >/dev/null || true
    ufw allow from 192.168.0.0/16 to any port 445 proto tcp >/dev/null || true
  fi
  ufw allow 51820/udp >/dev/null || true
fi

sysctl -w net.ipv4.ip_forward=1 >/dev/null 2>&1 || true
cat << 'WG_SYSCTL' > /etc/sysctl.d/99-wg-forward.conf
net.ipv4.ip_forward=1
WG_SYSCTL
sysctl --system >/dev/null 2>&1 || true

if systemctl list-unit-files | grep -q "wg-quick@wg0.service"; then
  mkdir -p /etc/systemd/system/wg-quick@wg0.service.d
  cat << 'WG_DROPIN' > /etc/systemd/system/wg-quick@wg0.service.d/internet-acl.conf
[Service]
ExecStartPost=/usr/bin/python3 -c 'import importlib.util; s=importlib.util.spec_from_file_location("m","/opt/samba-manager/bin/samba-manager-db.py"); mod=importlib.util.module_from_spec(s); s.loader.exec_module(mod); c=mod.get_db(); mod.sync_wg_internet_firewall(c); c.close()'
WG_DROPIN
  systemctl daemon-reload
fi

DISPLAY_HOST="${PUBLIC_DOMAIN:-${LAN_IP:-127.0.0.1}}"
URL_PORT_SUFFIX=":${WEB_PORT}"
[[ "${WEB_PORT}" == "443" ]] && URL_PORT_SUFFIX=""

echo ""
echo "============================================================"
echo "✅ $(msg "IsrBox installé avec succès !" "IsrBox installed successfully!" "¡IsrBox instalado correctamente!")"
echo "============================================================"
echo "🌐 $(msg "Bureau Web" "Web Desktop" "Escritorio Web") : https://${DISPLAY_HOST}${URL_PORT_SUFFIX}"
echo "📱 $(msg "App Mobile" "Mobile PWA" "App Móvil") : https://${DISPLAY_HOST}${URL_PORT_SUFFIX}/m/"
echo "🏷️  $(msg "Serveur" "Server" "Servidor")    : ${SERVER_NAME} (NetBIOS: ${NETBIOS_NAME})"
echo "🌍 $(msg "Mode" "Mode" "Modo")       : ${NET_MODE^^} ($(msg "modifiable plus tard dans Admin -> Sécurité -> Mode réseau" "switchable anytime in Admin -> Security -> Network Mode" "cambiable en Admin -> Seguridad -> Modo de red"))"
echo "👤 $(msg "Admin" "Admin" "Admin")      : ${ADMIN_USER}"
echo "📁 $(msg "Données" "Data path" "Datos")    : ${DATA_DIR}"
echo "💾 $(msg "Sauvegardes" "Backups" "Copias") : ${BACKUP_DIR}"
if [[ "$NET_MODE" == "gateway" ]]; then
  echo "🔀 Gateway    : WAN=${GW_WAN_IFACE} ↔ LAN=${GW_LAN_IFACE} (${GW_LAN_CIDR}) · DHCP/DNS=${GW_DHCP_ENABLED^^}"
  echo "🌐 WebDAV     : https://${DISPLAY_HOST}${URL_PORT_SUFFIX}/webdav/"
elif [[ "$NET_MODE" == "internet" ]]; then
  echo "🌐 WebDAV     : https://${DISPLAY_HOST}${URL_PORT_SUFFIX}/webdav/"
  echo "🔌 $(msg "Ports WAN" "WAN Ports" "Puertos WAN")  : ${WEB_PORT}/tcp (HTTPS/WebDAV), 51820/udp (WireGuard) — SMB 445 $(msg "bloqué sur WAN" "blocked on WAN" "bloqueado en WAN")"
else
  echo "🔓 $(msg "Pare-feu" "Firewall" "Cortafuegos")   : $(msg "Désactivé (Mode LAN)" "Disabled (LAN Mode)" "Desactivado (Modo LAN)") — ${WEB_PORT}/tcp, 445/tcp, 51820/udp"
fi
if [[ "$ISSUE_LOCAL_CA" == "true" ]]; then
  echo "🏛️  $(msg "CA Locale" "Local CA" "CA Local")  : $(msg "Téléchargez IsrBox-Local-CA.crt dans Admin -> Sécurité -> Mode réseau / SSL" "Download IsrBox-Local-CA.crt in Admin -> Security -> Network Mode / SSL" "Descarga IsrBox-Local-CA.crt en Admin -> Seguridad -> Modo de red / SSL")"
fi
echo "📦 $(msg "Modules" "Modules" "Módulos")    : $(msg "Firefox, Calibre et Office sont installables/gérables à tout moment dans Admin." "Firefox, Calibre & Office can be installed anytime in Admin." "Firefox, Calibre y Office se pueden instalar en cualquier momento en Admin.")"
echo "============================================================"
