#!/usr/bin/env bash
set -euo pipefail

REPO_URL="https://github.com/danrn26/IsrBox.git"
APP_BASE="/opt/samba-manager"
DATA_DIR="/data"
BACKUP_DIR="/mnt/backup-data"
WEB_PORT="8088"

if [[ $EUID -ne 0 ]]; then
  echo "❌ Please run this script as root (sudo bash)."
  exit 1
fi

echo "============================================================"
echo "   IsrBox / Samba Manager — Full Installer (Ubuntu / Debian)"
echo "============================================================"
echo ""

# Lecture interactive compatible avec "curl ... | sudo bash"
read -rp "Default UI language [en/fr/es] (default: en): " UI_LANG < /dev/tty || UI_LANG="en"
UI_LANG="${UI_LANG:-en}"
[[ "$UI_LANG" != "fr" && "$UI_LANG" != "es" ]] && UI_LANG="en"

read -rp "First admin username (default: admin): " ADMIN_USER < /dev/tty || ADMIN_USER="admin"
ADMIN_USER="${ADMIN_USER:-admin}"

while true; do
  read -rsp "Password for ${ADMIN_USER} (min 4 chars): " ADMIN_PASS < /dev/tty
  echo ""
  if [[ ${#ADMIN_PASS} -ge 4 ]]; then
    break
  fi
  echo "⚠️  Password must be at least 4 characters."
done

read -rp "Web HTTPS port (default: 8088, or 443 for public domain): " INP_PORT < /dev/tty || INP_PORT="8088"
INP_PORT="${INP_PORT:-8088}"
if [[ "$INP_PORT" =~ ^[0-9]+$ ]] && (( INP_PORT >= 1 && INP_PORT <= 65535 )); then
  WEB_PORT="$INP_PORT"
fi

read -rp "Install Calibre for EPUB <-> DOCX/MOBI/AZW3 conversion? [Y/n]: " INSTALL_CALIBRE < /dev/tty || INSTALL_CALIBRE="y"
INSTALL_CALIBRE="${INSTALL_CALIBRE:-y}"

echo ""
echo "📦 [1/6] Installing system dependencies..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
PKGS=(
  git curl rsync quota iptables
  samba smbclient wsdd-server avahi-daemon
  mariadb-server
  apache2 php libapache2-mod-php php-mysql php-mbstring php-xml php-zip
  python3 python3-pymysql python3-fitz python3-pil ghostscript unattended-upgrades fail2ban
  wireguard wireguard-tools qrencode
)
if [[ "$INSTALL_CALIBRE" =~ ^[YyOo]$ ]]; then
  PKGS+=(calibre)
fi
apt-get install -y -qq "${PKGS[@]}"

echo "📁 [2/6] Deploying Samba Manager into ${APP_BASE}..."
mkdir -p "${APP_BASE}" "${APP_BASE}/config" "${APP_BASE}/tmp" \
         "${DATA_DIR}/global" "${DATA_DIR}/users" "${DATA_DIR}/groups" \
         "${BACKUP_DIR}"

TMP_CLONE="$(mktemp -d)"
trap 'rm -rf "${TMP_CLONE}"' EXIT
git clone --depth 1 "${REPO_URL}" "${TMP_CLONE}"

cp -r "${TMP_CLONE}/bin" "${APP_BASE}/"
cp -r "${TMP_CLONE}/web" "${APP_BASE}/"
[[ -d "${TMP_CLONE}/clients" ]] && cp -r "${TMP_CLONE}/clients" "${APP_BASE}/"
cp "${TMP_CLONE}/VERSION" "${APP_BASE}/VERSION"

# Appliquer la langue par défaut choisie
sed -i "s/const DEFAULT_UI_LANG = '[^']*';/const DEFAULT_UI_LANG = '${UI_LANG}';/" "${APP_BASE}/web/index.php"

groupadd -f smbusers
chown -R root:root "${APP_BASE}/bin"
chown -R www-data:www-data "${APP_BASE}/web"
[[ -d "${APP_BASE}/clients" ]] && chown -R root:www-data "${APP_BASE}/clients" && chmod -R u=rwX,go=rX "${APP_BASE}/clients"
chown root:www-data "${APP_BASE}/tmp"
for pyf in samba-manager-db.py samba-manager-socketd.py firefox_manager.py pdf_manager.py security_manager.py mail_helper.py epub_helper.py webdav_manager.py webdav_server.py office_manager.py office_wopi_server.py; do
  [[ -f "${APP_BASE}/bin/${pyf}" ]] && chmod 750 "${APP_BASE}/bin/${pyf}"
done
for shf in smb-dfree.sh samba-manager publish-release.sh; do
  [[ -f "${APP_BASE}/bin/${shf}" ]] && chmod 755 "${APP_BASE}/bin/${shf}"
done
chmod -R u=rwX,go=rX "${APP_BASE}/web"
chmod 770 "${APP_BASE}/tmp"
chown root:smbusers "${DATA_DIR}/global"
chmod 2775 "${DATA_DIR}/global"

echo "🗄️  [3/6] Configuring MariaDB..."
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

echo "🌐 [4/6] Configuring Apache2 on port ${WEB_PORT}..."
PHP_VER="$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')"
cat <<PHPINI > "/etc/php/${PHP_VER}/apache2/conf.d/99-samba-manager.ini"
upload_max_filesize = 2G
post_max_size = 2G
max_execution_time = 300
memory_limit = 512M
expose_php = Off
session.use_strict_mode = 1
session.use_only_cookies = 1
session.cookie_httponly = 1
PHPINI

if [[ "${WEB_PORT}" != "443" ]]; then
  grep -Eq "^[[:space:]]*Listen[[:space:]]+${WEB_PORT}([[:space:]]|$)" /etc/apache2/ports.conf || echo "Listen ${WEB_PORT}" >> /etc/apache2/ports.conf
else
  a2dissite default-ssl.conf >/dev/null 2>&1 || true
fi

a2enmod ssl headers deflate expires proxy proxy_http proxy_wstunnel rewrite >/dev/null
SERVER_IP_TLS="$(hostname -I | awk '{print $1}')"
if [[ ! -f /etc/ssl/certs/samba-manager.crt ]]; then
  openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
    -keyout /etc/ssl/private/samba-manager.key \
    -out /etc/ssl/certs/samba-manager.crt \
    -subj "/CN=$(hostname)" \
    -addext "subjectAltName=DNS:$(hostname),DNS:localhost,IP:127.0.0.1,IP:${SERVER_IP_TLS}" >/dev/null 2>&1
  chmod 600 /etc/ssl/private/samba-manager.key
fi

cat <<VHOST > /etc/apache2/sites-available/samba-manager.conf
<VirtualHost *:${WEB_PORT}>
    DocumentRoot ${APP_BASE}/web
    SSLEngine on
    SSLCertificateFile /etc/ssl/certs/samba-manager.crt
    SSLCertificateKeyFile /etc/ssl/private/samba-manager.key
    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set Referrer-Policy "same-origin"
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
        AllowOverride All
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
    ProxyPassMatch ^(/webdav)$ http://127.0.0.1:8089$1/ flushpackets=on timeout=3600 disablereuse=On
    # End IsrBox WebDAV Proxy
    ErrorLog \${APACHE_LOG_DIR}/samba-manager-error.log
    CustomLog \${APACHE_LOG_DIR}/samba-manager-access.log combined
</VirtualHost>
VHOST

a2ensite samba-manager.conf >/dev/null
systemctl enable --now apache2
systemctl reload apache2

echo "⚙️  [5/6] Installing systemd API daemon & Samba..."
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

groupadd -f smbusers
cp -n /etc/samba/smb.conf /etc/samba/smb.conf.orig 2>/dev/null || true
cat << 'SMBCONF' > /etc/samba/smb.conf
[global]
   workgroup = WORKGROUP
   server string = %h Samba Server
   server role = standalone server
   security = user
   map to guest = Bad User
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
systemctl enable --now samba-manager-api.service

sleep 2

echo "👤 [6/6] Creating initial admin user (${ADMIN_USER})..."

WG_PORT="51820"
WG_SUBNET="10.66.66"
WG_HOST="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || curl -4 -fsS --max-time 5 https://ifconfig.me 2>/dev/null || ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -n1)"
WG_HOST="${WG_HOST:-127.0.0.1}"

if ! id "${ADMIN_USER}" >/dev/null 2>&1; then
  if getent group "${ADMIN_USER}" >/dev/null 2>&1; then
    useradd -m -g "${ADMIN_USER}" -s /usr/sbin/nologin "${ADMIN_USER}" || true
  else
    useradd -m -s /usr/sbin/nologin "${ADMIN_USER}" || true
  fi
fi

python3 "${APP_BASE}/bin/samba-manager-db.py" --init-db >/dev/null 2>&1 || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-wg-settings "${WG_HOST}" "${WG_PORT}" "${WG_SUBNET}.0/24" "1.1.1.1" >/dev/null 2>&1 || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-add-user "${ADMIN_USER}" "${ADMIN_PASS}" "0"
usermod -aG smbusers "${ADMIN_USER}" || true
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-set-admins "${ADMIN_USER}" || true

echo "🦊 Installing native Firefox & noVNC runtime (on-demand browser)..."
python3 -c "import sys; sys.path.insert(0, '${APP_BASE}/bin'); import firefox_manager as fm; fm.firefox_install()" || echo "⚠️ Firefox auto-install will complete automatically on first launch."

echo "🛡️ Applying Apache TLS hardening & Fail2ban protection..."
python3 "${APP_BASE}/bin/samba-manager-db.py" --api-sec-set-settings '{"require_2fa_admins":false,"require_2fa_all":false,"session_idle_timeout_min":60,"hsts_enabled":false,"fail2ban_enabled":true,"fail2ban_maxretry":5,"fail2ban_findtime_min":15,"fail2ban_bantime_min":60,"fail2ban_protect_ssh":true,"trust_proxy_headers":false}' >/dev/null 2>&1 || echo "⚠️ Security hardening can be configured anytime in Admin -> Security."

# Ouvrir les ports dans UFW si actif
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "${WEB_PORT}/tcp" >/dev/null || true
  ufw allow from 10.0.0.0/8 to any port 445 proto tcp >/dev/null || true
  ufw allow from 172.16.0.0/12 to any port 445 proto tcp >/dev/null || true
  ufw allow from 192.168.0.0/16 to any port 445 proto tcp >/dev/null || true
  ufw allow 51820/udp >/dev/null || true
fi

SERVER_IP="$(hostname -I | awk '{print $1}')"
echo ""
echo "============================================================"
echo "✅ Samba Manager installed successfully!"
echo "============================================================"
echo "🌐 Web Desktop : https://${SERVER_IP}:${WEB_PORT}"
echo "👤 Admin user  : ${ADMIN_USER}"
echo "📁 Data path   : ${DATA_DIR}"
echo "💾 Backups     : ${BACKUP_DIR}"
echo "🔌 Ports       : ${WEB_PORT}/tcp (Web), 445/tcp (SMB), 51820/udp (WireGuard)"
echo "============================================================"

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
