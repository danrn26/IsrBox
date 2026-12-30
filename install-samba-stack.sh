#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
   echo "Error / Erreur : Run with sudo (sudo bash install-samba-stack.sh)"
   exit 1
fi

REPO_URL="${REPO_URL:-https://github.com/danrn26/isrbox.git}"
REPO_BRANCH="${REPO_BRANCH:-main}"
APP_DIR="/opt/samba-manager"
BIN_DIR="${APP_DIR}/bin"
CFG_DIR="${APP_DIR}/config"
WEB_DIR="${APP_DIR}/web"
TMP_DIR="${APP_DIR}/tmp"

# Configuration automatique (surchargeable via variables d'environnement)
INST_LANG="${INST_LANG:-fr}"
DATA_DIR="${DATA_DIR:-/data}"
BACKUP_DIR="${BACKUP_DIR:-/mnt/backup-data}"
ADMIN_USER="${ADMIN_USER:-dan}"
ADMIN_PASS="${ADMIN_PASS:-}"
ADMIN_QUOTA="${ADMIN_QUOTA:-0}"
WG_PORT="${WG_PORT:-51820}"
WG_SUBNET="${WG_SUBNET:-10.66.66}"
WG_ENDPOINT="${WG_ENDPOINT:-}"
AUTO_UPDATE="${AUTO_UPDATE:-0}"

DATA_DIR="${DATA_DIR%/}"
[[ -z "$DATA_DIR" || "$DATA_DIR" == "/" ]] && DATA_DIR="/data"
BACKUP_DIR="${BACKUP_DIR%/}"
[[ -z "$BACKUP_DIR" || "$BACKUP_DIR" == "/" ]] && BACKUP_DIR="/mnt/backup-data"
ADMIN_USER=$(echo "$ADMIN_USER" | tr -cd 'a-zA-Z0-9._-')
[[ -z "$ADMIN_USER" ]] && ADMIN_USER="dan"

msg() {
   if [[ "$INST_LANG" == "en" ]]; then echo "$2"; else echo "$1"; fi
}

echo "================================================================="
echo " Samba Manager Stack — Automated Installer (Ubuntu 24.04 / 26.04)"
echo "================================================================="

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl ca-certificates rsync

# Synchronisation initiale avec GitHub pour obtenir toute l'arborescence (web, js, api, VERSION)
if [[ ! -d "${APP_DIR}/.git" ]]; then
   TMP_CLONE=$(mktemp -d)
   git clone --branch "${REPO_BRANCH}" "${REPO_URL}" "${TMP_CLONE}"
   mkdir -p "${APP_DIR}"
   rsync -a --exclude='config/mariadb.cnf' --exclude='config/ssl/' "${TMP_CLONE}/" "${APP_DIR}/"
   rm -rf "${TMP_CLONE}"
else
   git -C "${APP_DIR}" fetch origin
   git -C "${APP_DIR}" reset --hard "origin/${REPO_BRANCH}"
fi

# Détection automatique du mode : Mise à jour si config existante, sinon Installation neuve
OLD_CNF=""
if [[ -f "${CFG_DIR}/mariadb.cnf" ]]; then
   OLD_CNF="${CFG_DIR}/mariadb.cnf"
elif [[ -f "/etc/samba/mariadb.cnf" ]]; then
   OLD_CNF="/etc/samba/mariadb.cnf"
fi

if [[ -n "$OLD_CNF" && "${FORCE_FRESH:-0}" != "1" ]]; then
   INSTALL_MODE="2"
   msg "-> Mode détecté : Mise à jour & conservation des données (${APP_DIR})" \
       "-> Detected mode: Update & data preservation (${APP_DIR})"
   source "$OLD_CNF"
   EXISTING_DDIR=$(MYSQL_PWD="${DB_PASS}" mariadb -N -B -u "${DB_USER}" -h "${DB_HOST:-127.0.0.1}" "${DB_NAME}" -e "SELECT v FROM settings WHERE k='data_dir' LIMIT 1;" 2>/dev/null || true)
   EXISTING_BDIR=$(MYSQL_PWD="${DB_PASS}" mariadb -N -B -u "${DB_USER}" -h "${DB_HOST:-127.0.0.1}" "${DB_NAME}" -e "SELECT v FROM settings WHERE k='backup_dir' LIMIT 1;" 2>/dev/null || true)
   EXISTING_ADMINS=$(MYSQL_PWD="${DB_PASS}" mariadb -N -B -u "${DB_USER}" -h "${DB_HOST:-127.0.0.1}" "${DB_NAME}" -e "SELECT v FROM settings WHERE k='admin_users' LIMIT 1;" 2>/dev/null || true)
   [[ -n "$EXISTING_DDIR" ]] && DATA_DIR="$EXISTING_DDIR"
   [[ -n "$EXISTING_BDIR" ]] && BACKUP_DIR="$EXISTING_BDIR"
   [[ -n "$EXISTING_ADMINS" ]] && ADMIN_USER=$(echo "$EXISTING_ADMINS" | cut -d',' -f1)
else
   INSTALL_MODE="1"
   msg "-> Mode détecté : Nouvelle installation complète" \
       "-> Detected mode: Fresh full installation"
fi

msg "=== [1/7] Installation des paquets système, Samba, MariaDB, Quotas, WireGuard & Apache/PHP ===" \
    "=== [1/7] Installing system packages, Samba, MariaDB, Quotas, WireGuard & Apache/PHP ==="
PKGS=(samba smbclient wsdd-server avahi-daemon quota rsync openssl wireguard wireguard-tools qrencode iptables python3 python3-pymysql mariadb-server apache2 libapache2-mod-php php-mysql php-mbstring php-xml php-zip)
apt-get install -y -qq -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" "${PKGS[@]}" "linux-modules-extra-$(uname -r)" 2>/dev/null || \
apt-get install -y -qq -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" "${PKGS[@]}"

msg "=== [2/7] Préparation de l'arborescence ${APP_DIR} & MariaDB ===" \
    "=== [2/7] Preparing directory ${APP_DIR} & MariaDB ==="
mkdir -p "$BIN_DIR" "$CFG_DIR" "$WEB_DIR" "$TMP_DIR"
chmod 755 "$APP_DIR" "$BIN_DIR" "$WEB_DIR"
chmod 750 "$CFG_DIR"
chown root:www-data "$CFG_DIR"
chown www-data:www-data "$TMP_DIR"
chmod 775 "$TMP_DIR"

systemctl enable --now mariadb
DB_CONF="${CFG_DIR}/mariadb.cnf"

if [[ "$INSTALL_MODE" == "2" && -f "/etc/samba/mariadb.cnf" && ! -f "$DB_CONF" ]]; then
   cp -p /etc/samba/mariadb.cnf "$DB_CONF"
fi

if [[ ! -f "$DB_CONF" ]]; then
   DB_PASS=$(python3 -c 'import secrets; print(secrets.token_hex(16))')
   cat << EOF_MY > "$DB_CONF"
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=samba_manager
DB_USER=samba_mgr
DB_PASS=${DB_PASS}
EOF_MY
fi
chown root:root "$DB_CONF"
chmod 600 "$DB_CONF"
source "$DB_CONF"

mariadb -u root << EOF_SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
EOF_SQL

msg "=== [3/7] Préparation de ${DATA_DIR}, sauvegardes, quotas & routage VPN ===" \
    "=== [3/7] Preparing ${DATA_DIR}, backups, disk quotas & VPN routing ==="
mkdir -p "${DATA_DIR}/global" "${DATA_DIR}/users" "${DATA_DIR}/groups" "$BACKUP_DIR" /etc/wireguard
chmod 700 /etc/wireguard
groupadd -f smbusers
chown root:smbusers "${DATA_DIR}/global"
chmod 2775 "${DATA_DIR}/global"
chmod 755 "${DATA_DIR}" "${DATA_DIR}/users" "${DATA_DIR}/groups" "$BACKUP_DIR"

echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/99-samba-wireguard.conf
sysctl -q -p /etc/sysctl.d/99-samba-wireguard.conf 2>/dev/null || true

MOUNT_PT=$(df -P "${DATA_DIR}" | awk 'NR==2 {print $6}')
if ! grep -E "^[^#]+[[:space:]]+${MOUNT_PT}[[:space:]]+" /etc/fstab | grep -q "usrquota"; then
   cp /etc/fstab "/etc/fstab.bak.$(date +%F_%H%M%S)"
   awk -v mp="$MOUNT_PT" '
      $0 !~ /^#/ && $2 == mp {
         if ($4 !~ /usrquota/) $4 = $4 ",usrquota"
         if ($4 !~ /grpquota/) $4 = $4 ",grpquota"
      }
      { print }
   ' /etc/fstab > /etc/fstab.tmp && mv /etc/fstab.tmp /etc/fstab
   systemctl daemon-reload
   mount -o remount "$MOUNT_PT" || true
fi
quotacheck -cugm "$MOUNT_PT" 2>/dev/null || true
quotaon -ug "$MOUNT_PT" 2>/dev/null || true

msg "=== [4/7] Configuration de Samba (/etc/samba/smb.conf) ===" \
    "=== [4/7] Configuring Samba (/etc/samba/smb.conf) ==="
HOST_SHORT=$(hostname -s)
if [[ "$INSTALL_MODE" == "2" && -f /etc/samba/smb.conf ]]; then
   cp /etc/samba/smb.conf "/etc/samba/smb.conf.pre-mig.$(date +%F_%H%M%S)"
   sed -i "s|/usr/local/bin/smb-dfree.sh|${BIN_DIR}/smb-dfree.sh|g" /etc/samba/smb.conf
   sed -i 's|^\[Commun\]$|[Public]|g' /etc/samba/smb.conf
else
   [[ -f /etc/samba/smb.conf ]] && cp /etc/samba/smb.conf "/etc/samba/smb.conf.orig.$(date +%F_%H%M%S)"
   cat << EOF_SMB > /etc/samba/smb.conf
[global]
   workgroup = WORKGROUP
   server string = File Server %h
   netbios name = ${HOST_SHORT}
   security = user
   map to guest = Bad User
   server min protocol = SMB2_10
   smb encrypt = desired

   multicast dns register = yes
   dns proxy = no
   load printers = no
   printing = bsd
   printcap name = /dev/null
   disable spoolss = yes

   unix extensions = no
   dfree command = ${BIN_DIR}/smb-dfree.sh
   dfree cache time = 30

[homes]
   comment = Personal Folder
   path = ${DATA_DIR}/users/%S
   browseable = no
   read only = no
   valid users = %S
   create mask = 0600
   directory mask = 0700

[Public]
   comment = Public Shared Folder
   path = ${DATA_DIR}/global
   browseable = yes
   read only = no
   valid users = @smbusers
   force group = smbusers
   create mask = 0664
   directory mask = 2775
EOF_SMB
fi
testparm -s >/dev/null
systemctl enable smbd nmbd wsdd-server avahi-daemon >/dev/null 2>&1
systemctl restart smbd nmbd wsdd-server avahi-daemon

msg "=== [5/7] Configuration des paramètres locaux dans ${BIN_DIR} ===" \
    "=== [5/7] Applying local parameters in ${BIN_DIR} ==="
DETECTED_EP="${WG_ENDPOINT:-$(hostname -I | awk '{print $1}')}"
[[ -f "${BIN_DIR}/samba-manager-db.py" ]] && chmod 750 "${BIN_DIR}/samba-manager-db.py"
chmod 755 "${BIN_DIR}/smb-dfree.sh" 2>/dev/null || true

cat << EOF_WRAP > "${BIN_DIR}/samba-manager"
#!/usr/bin/env bash
set -euo pipefail
if [[ \$# -gt 0 ]]; then
   exec /usr/bin/python3 ${BIN_DIR}/samba-manager-db.py "\$@"
fi
VER=\$(cat ${APP_DIR}/VERSION 2>/dev/null || echo "0.7.4")
echo "Samba Manager v\${VER} (${APP_DIR}) — Web Portal: https://\$(hostname -I | awk '{print \$1}'):8088"
EOF_WRAP
chmod 750 "${BIN_DIR}/samba-manager"
ln -sf "${BIN_DIR}/samba-manager" /usr/local/sbin/samba-manager

msg "=== [6/7] Initialisation de MariaDB, compte admin & timers systemd ===" \
    "=== [6/7] Initializing MariaDB, admin account & systemd timers ==="
"${BIN_DIR}/samba-manager" --init-db >/dev/null
"${BIN_DIR}/samba-manager" --apply-timers >/dev/null

if [[ "$INSTALL_MODE" == "1" ]]; then
   MYSQL_PWD="${DB_PASS}" mariadb -u "${DB_USER}" -h "${DB_HOST:-127.0.0.1}" "${DB_NAME}" << EOF_SET
REPLACE INTO settings (k, v) VALUES
  ('data_dir', '${DATA_DIR}'),
  ('backup_dir', '${BACKUP_DIR}'),
  ('default_lang', '${INST_LANG}'),
  ('wg_endpoint', '${DETECTED_EP}'),
  ('wg_port', '${WG_PORT}'),
  ('wg_subnet', '${WG_SUBNET}');
EOF_SET
fi

ADMIN_CREATED="0"
if ! pdbedit -L 2>/dev/null | cut -d':' -f1 | grep -qx "${ADMIN_USER}"; then
   [[ -z "$ADMIN_PASS" ]] && ADMIN_PASS=$(python3 -c 'import secrets; print(secrets.token_urlsafe(12))')
   A_U="${ADMIN_USER}" A_P="${ADMIN_PASS}" A_Q="${ADMIN_QUOTA}" python3 -c 'import json, os; print(json.dumps(["--api-add-user", os.environ["A_U"], os.environ["A_P"], os.environ["A_Q"]]))' | "${BIN_DIR}/samba-manager" --stdin-json >/dev/null
   ADMIN_CREATED="1"
elif [[ -n "$ADMIN_PASS" ]]; then
   A_U="${ADMIN_USER}" A_P="${ADMIN_PASS}" python3 -c 'import json, os; print(json.dumps(["--api-passwd", os.environ["A_U"], os.environ["A_P"]]))' | "${BIN_DIR}/samba-manager" --stdin-json >/dev/null
fi
"${BIN_DIR}/samba-manager" --api-set-admins "${ADMIN_USER}" >/dev/null

# Timer d'auto-mise à jour GitHub (activé si AUTO_UPDATE=1)
cat << 'EOF_UPD_SVC' > /etc/systemd/system/samba-manager-autoupdate.service
[Unit]
Description=Samba Manager GitHub Auto-Update Check
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/bin/bash -c 'CHK=$(/opt/samba-manager/bin/samba-manager --api-check-update); echo "$CHK" | grep -q "\"update_available\": true" && /opt/samba-manager/bin/samba-manager --api-do-update || true'
EOF_UPD_SVC

cat << 'EOF_UPD_TMR' > /etc/systemd/system/samba-manager-autoupdate.timer
[Unit]
Description=Check Samba Manager updates on GitHub every 30 minutes
[Timer]
OnBootSec=3min
OnUnitActiveSec=30min
Persistent=true
[Install]
WantedBy=timers.target
EOF_UPD_TMR

if systemctl list-unit-files | grep -q "wg-quick@wg0.service"; then
   mkdir -p /etc/systemd/system/wg-quick@wg0.service.d
   cat << 'WG_DROPIN' > /etc/systemd/system/wg-quick@wg0.service.d/internet-acl.conf
[Service]
ExecStartPost=/usr/bin/python3 -c 'import importlib.util; s=importlib.util.spec_from_file_location("m","/opt/samba-manager/bin/samba-manager-db.py"); mod=importlib.util.module_from_spec(s); s.loader.exec_module(mod); c=mod.get_db(); mod.sync_wg_internet_firewall(c); c.close()'
WG_DROPIN
fi

systemctl daemon-reload
if [[ "${AUTO_UPDATE}" == "1" ]]; then
   systemctl enable --now samba-manager-autoupdate.timer >/dev/null 2>&1
fi

msg "=== [7/7] Déploiement du socket API root & du serveur Web Apache HTTPS (8088) ===" \
    "=== [7/7] Deploying root Unix socket API & Apache HTTPS Web server (8088) ==="
chmod 750 "${BIN_DIR}/samba-manager-socketd.py"

cat << EOF_UNIT > /etc/systemd/system/samba-manager-api.service
[Unit]
Description=Samba Manager Socket API Daemon
After=network.target smbd.service mariadb.service
[Service]
Type=simple
ExecStart=/usr/bin/python3 ${BIN_DIR}/samba-manager-socketd.py
Restart=always
RestartSec=2
User=root
Group=root
[Install]
WantedBy=multi-user.target
EOF_UNIT
systemctl daemon-reload
systemctl enable samba-manager-api.service >/dev/null 2>&1
systemctl restart samba-manager-api.service

[[ "${INST_LANG}" =~ ^(fr|en|es)$ ]] || INST_LANG="fr"
sed -i "s/const DEFAULT_UI_LANG = '[^']*';/const DEFAULT_UI_LANG = '${INST_LANG}';/" "${WEB_DIR}/index.php" 2>/dev/null || true
chown -R root:www-data "$WEB_DIR"
chmod -R u=rwX,g=rX,o= "$WEB_DIR"
chown root:www-data "$TMP_DIR"
chmod 770 "$TMP_DIR"

PHP_VER="$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;' 2>/dev/null || true)"
if [[ -n "$PHP_VER" && -d "/etc/php/${PHP_VER}/apache2/conf.d" ]]; then
cat << EOF_PHPINI > "/etc/php/${PHP_VER}/apache2/conf.d/99-samba-manager.ini"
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
EOF_PHPINI
fi

IP_ADDR=$(hostname -I | awk '{print $1}')
SSL_DIR="${CFG_DIR}/ssl"
mkdir -p "$SSL_DIR"
if [[ ! -f "${SSL_DIR}/server.crt" ]]; then
   (umask 077 && (openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
      -keyout "${SSL_DIR}/server.key" \
      -out "${SSL_DIR}/server.crt" \
      -subj "/CN=$(hostname -f)" \
      -addext "subjectAltName=DNS:$(hostname -f),DNS:$(hostname -s),IP:${IP_ADDR:-127.0.0.1}" >/dev/null 2>&1 || \
   openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
      -keyout "${SSL_DIR}/server.key" \
      -out "${SSL_DIR}/server.crt" \
      -subj "/CN=$(hostname -f)" >/dev/null 2>&1))
   chmod 600 "${SSL_DIR}/server.key"
   chmod 644 "${SSL_DIR}/server.crt"
fi

cat << EOF_APACHE > /etc/apache2/sites-available/samba-manager.conf
Listen 8088
<VirtualHost *:8088>
    DocumentRoot ${WEB_DIR}
    SSLEngine on
    SSLCertificateFile ${SSL_DIR}/server.crt
    SSLCertificateKeyFile ${SSL_DIR}/server.key

    php_value upload_max_filesize 2G
    php_value post_max_size 2G
    php_value max_execution_time 300
    php_value session.cookie_httponly 1
    php_value session.cookie_secure 1
    php_value session.cookie_samesite Lax

    Header always set X-Content-Type-Options "nosniff"
    Header always set X-Frame-Options "SAMEORIGIN"
    Header always set Referrer-Policy "same-origin"
    Header always set Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=(), usb=()"
    Header always set Content-Security-Policy "object-src 'none'; base-uri 'self'; frame-ancestors 'self'"

    <Directory ${WEB_DIR}>
        Options -Indexes +FollowSymLinks
        AllowOverride None
        Require all granted
    </Directory>
    ErrorLog \${APACHE_LOG_DIR}/samba-manager-error.log
    CustomLog \${APACHE_LOG_DIR}/samba-manager-access.log combined
</VirtualHost>
EOF_APACHE
sed -i '/Listen 8088/d' /etc/apache2/ports.conf 2>/dev/null || true
a2enmod ssl rewrite headers php* >/dev/null 2>&1 || true
a2ensite samba-manager.conf >/dev/null 2>&1
systemctl reload apache2

CUR_VER=$(cat "${APP_DIR}/VERSION" 2>/dev/null || echo "0.7.3")
echo ""
echo "================================================================="
msg "✅ Installation Samba Manager v${CUR_VER} terminée !" \
    "✅ Samba Manager v${CUR_VER} installation completed!"
msg "🌐 Portail Web     : https://${IP_ADDR}:8088" \
    "🌐 Web Portal      : https://${IP_ADDR}:8088"
msg "👤 Admin Web/Samba : ${ADMIN_USER}" \
    "👤 Web/Samba Admin : ${ADMIN_USER}"
if [[ "$ADMIN_CREATED" == "1" ]]; then
   msg "🔑 Mot de passe    : ${ADMIN_PASS}" \
       "🔑 Password        : ${ADMIN_PASS}"
else
   msg "🔑 Mot de passe    : (compte existant conservé)" \
       "🔑 Password        : (existing account preserved)"
fi
msg "📂 Données (/data) : ${DATA_DIR}" \
    "📂 Data Directory  : ${DATA_DIR}"
msg "💾 Sauvegardes     : ${BACKUP_DIR}" \
    "💾 Backups         : ${BACKUP_DIR}"
msg "🔒 WireGuard VPN   : UDP ${WG_PORT} (${WG_SUBNET}.0/24)" \
    "🔒 WireGuard VPN   : UDP ${WG_PORT} (${WG_SUBNET}.0/24)"
echo "================================================================="
