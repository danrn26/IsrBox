# 🛡️ IsrBox

> **Self-hosted Web Desktop, Private Cloud & Linux NAS** — files, Office suite, Photos gallery, PDF/EPUB/Archive studios, Mail, remote Firefox, WebDAV, WireGuard VPN, QuickConnect, Mobile PWA, Firewall & live Monitoring in one sleek browser desktop.

[![Version](https://img.shields.io/badge/version-0.37.7-0284c7?style=flat-square)](./VERSION)
[![OS](https://img.shields.io/badge/OS-Ubuntu%2024.04%20%2F%2026.04%20%7C%20Debian%2012-16a34a?style=flat-square)](#installation)
[![Languages](https://img.shields.io/badge/UI-FR%20%7C%20EN%20%7C%20ES-6366f1?style=flat-square)](#web-desktop--ux)
[![Stack](https://img.shields.io/badge/Stack-PHP%20%7C%20Python%203%20%7C%20MariaDB%20%7C%20Samba%20%7C%20WireGuard-334155?style=flat-square)](#architecture)

---

## ✨ Highlights

### 🖥️ Web Desktop & UX
- **Modern Desktop OS in your browser**: bespoke SVG icon pack, movable/resizable windows, taskbar, session restore on refresh, and **Dark / Mid / Light** high-contrast themes.
- **Snap-to-Grid Draggable Icons**: freely arrange desktop icons on an aligned grid with per-user persistent positions.
- **Contextual `?` Hover Tutorials**: every window titlebar includes an interactive `?` guide showing quick tips on hover.
- **Trilingual Interface**: full **French**, **English**, and **Spanish** support across the desktop, installer, mobile app, and admin hub.

### 🧩 Built-In Applications Suite

| Application | Capabilities |
| :--- | :--- |
| 📁 **File Explorer** | Drag-and-drop uploads (up to 2 GB), folder sizes, Quick Access, Trash, share links, media preview, and one-click archive/Office/Photo actions |
| 📊 **IsrBox Office** *(Collabora Online)* | Native WOPI server for in-browser editing of `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, `.odp` respecting Samba users & disk quotas |
| 🖼️ **Photos** & 🎨 **Photo Studio** | Recursive gallery with EXIF/GPS locality & map view, albums, favorites, ratings, tags, SHA-256 duplicate finder, cinema viewer, and live **Photos ↔ Photo Studio** editing collaboration |
| 📕 **PDF Studio** | Visual page organizer (drag & drop), text search, annotations, sticky notes, form marks, typed signatures, headers/footers, grayscale, compression, and AES-256 encryption/permissions |
| 📖 **EPUB Studio** | Full EPUB 3 authoring with RTL support, nested TOC, front/back matter, chapter status/notes, XHTML validator, and Calibre export (PDF / DOCX / MOBI) |
| 🗜️ **Archive Studio** | Create, inspect, preview & extract `ZIP`, `7z`, `RAR`, `TAR`, `TAR.GZ`, `TAR.XZ`, `TAR.BZ2`, `TAR.ZST` with AES password encryption |
| 📝 **Notepad Pro** | Multi-tab text & code editor with search/replace, line sort/deduplicate, reader preview, Text-to-Speech, and PDF print |
| ✉️ **Mail, Contacts & Calendar** | Integrated IMAP/SMTP webmail client, contacts directory, and personal calendar |
| 🦊 **Remote Firefox** | Sandboxed native Linux Firefox streamed over TigerVNC (`-AcceptSetDesktopSize=1`) & noVNC with automatic dynamic resolution scaling and per-user cgroup CPU/RAM/session limits |
| 🧮 **Calculator** | 4 modes — Standard, Scientific, 8-category Unit Converter, and Finance (VAT / Loan / Margin) — with memory & history |
| 🃏 **Solitaire** & 💣 **Mines** | Modern built-in Klondike Solitaire and Minesweeper games with themes, hints, chording, undo, sound effects & statistics |

---

## 🌐 Remote Access, Mobile & Network Drives

- **📱 IsrBox Mobile PWA (`/m/`)**: installable mobile web app (Capacitor-ready) with Files, Photos/Media (HTTP Range streaming), Mail/Contacts/Calendar, Office/PDF viewing, and Account settings.
- **⚡ IsrBox QuickConnect**: Synology-style **1-link / 1-QR** HTTPS remote access for LAN boxes behind NAT/CGNAT using a dedicated WireGuard hub tunnel (`wg-qc`) + Apache HTTPS/WebSocket/WebDAV proxy — zero router port forwarding needed.
- **🌐 Native WebDAV (`/webdav/`) & IsrBox Drive (Windows)**: RFC 4918 HTTPS network drive enforcing Samba permissions with revocable **App Passwords**. Works natively with Windows Explorer, macOS Finder, Linux GVfs, and includes the **IsrBox Drive** Windows tray client (`clients/windows-drive`).
- **🔒 WireGuard VPN**: per-user VPN profiles, instant QR codes, split vs. full internet gateway toggle, and live RX/TX peer telemetry.
- **📁 Samba (SMB2/3)**: encrypted local file sharing with disk quotas (`usrquota`/`grpquota`), Windows discovery (`wsdd-server`), and macOS/Linux mDNS (`avahi-daemon`).

---

## 🛡️ Administration, Security & Real-Time Monitoring

The **Administration** window features a categorized sidebar with instant search and **collapsible nested sub-menus**:

- **🛡️ Sécurité & Firewall**:
  - `🌍 Mode réseau`: switch anytime between **LAN** (SMB open, standard firewall) and **Internet** (strict firewall, HTTPS :443, WebDAV) with automatic Apache/iptables/WireGuard reconfiguration.
  - `🔐 Politique & 2FA`: TOTP 2FA enforcement (admins or all users), recovery codes, idle auto-logout, HSTS, reverse-proxy trust, and Fail2ban policy.
  - `🔒 Certificats SSL`: inspect active TLS certificates, issue/renew free **Let's Encrypt** SSL certificates, and run 1-click Apache TLS 1.2/1.3 hardening.
  - `🔥 Pare-feu (Firewall)`: manage `iptables` Standard/Strict profiles, custom rules, and server network interfaces.
- **🔒 VPN & WebDAV**:
  - `⚡ QuickConnect`, `🔒 WireGuard VPN`, and `🌐 Serveur WebDAV` each with their own dedicated panel and diagnostics.
- **📈 Monitoring**:
  - `🎛️ Compteurs & Santé`: real-time **automotive-style speedometer gauges** (CPU, RAM, Data Disk, System Load, Swap, and CPU Temperature / Backup Disk) with smoothly animated needles every 3 seconds, plus Uptime, Processes, SMB & Fail2ban counters.
  - `🔌 Services`: hardware-style **glowing LED rack** tracking 14 services (`smbd`, `nmbd`, `apache2`, `mariadb`, `samba-manager-api`, `ssh`, `fail2ban`, `wg-quick@wg0`, `wg-quick@wg-qc`, `wsdd-server`, `avahi-daemon`, `coolwsd`, `isrbox-wopi`, `samba-auto-backup.timer`) — 🟢 **Green** = OK, 🔴 **Red** = Stopped/Failed, 🟠 **Orange** = Other / Not installed.
  - `📡 SMB & Réseau`: live SMB sessions, open shares, interface RX/TX counters, and WireGuard peers.
  - `🛡️ Fail2ban`: active jails, currently banned IPs with 1-click unban, and recent auth failures.
  - `📜 Journal d'audit`: chronological audit trail of administrative actions.
- **Users, Groups, Storage & Backups**: per-user/group disk quotas, mount point switching, scheduled automatic backups with retention, and 1-click optional module installers (Firefox, Calibre, Collabora Office).

---

## 🚀 Installation

Supported OS: **Ubuntu 24.04 LTS / 26.04 LTS** and **Debian 12+** (root privileges required).

### Option 1 — Interactive Installer (Recommended)

A guided **trilingual** (`FR / EN / ES`) wizard that asks for:
1. Language
2. Deployment mode (**LAN** or **Internet**) — switchable anytime later in Admin
3. Administrator username & password
4. Server name (hostname & NetBIOS)
5. HTTPS port, optional Let's Encrypt SSL, and optional modules (**Firefox**, **Calibre**, **IsrBox Office**) — all installable later in 1 click from Admin.

It also automatically synchronizes the system clock, waits cleanly for any Ubuntu background APT locks, upgrades OS packages, hardens Apache/PHP/Fail2ban, and configures the firewall:

```bash
curl -fsSL https://raw.githubusercontent.com/danrn26/IsrBox/main/install.sh | sudo bash
```

Or by cloning the repository first:

```bash
sudo apt update && sudo apt install -y git
git clone https://github.com/danrn26/IsrBox.git /root/samba-manager
sudo bash /root/samba-manager/install.sh
```

### Option 2 — Unattended / Automated Stack Installer

For scripted or CI deployments where all options are passed via environment variables:

```bash
curl -fsSL https://raw.githubusercontent.com/danrn26/IsrBox/main/install-samba-stack.sh -o install-samba-stack.sh
sudo ADMIN_USER="admin" \
     ADMIN_PASS="StrongPasswordHere" \
     WEB_PORT="8088" \
     DATA_DIR="/data" \
     BACKUP_DIR="/mnt/backup-data" \
     WG_ENDPOINT="vpn.example.com" \
     WG_PORT="51820" \
     INST_LANG="fr" \
     bash install-samba-stack.sh
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `ADMIN_USER` | `admin` | Initial Web & Samba administrator username |
| `ADMIN_PASS` | *(auto-generated)* | Initial administrator password |
| `WEB_PORT` | `8088` | Apache HTTPS port (`443` recommended for Internet mode) |
| `DATA_DIR` | `/data` | Root directory for Samba shares & user homes |
| `BACKUP_DIR` | `/mnt/backup-data` | Backup storage directory |
| `WG_ENDPOINT` | *(auto-detected IP)* | Public IP or hostname for WireGuard clients |
| `WG_PORT` | `51820` | WireGuard UDP listen port |
| `WG_SUBNET` | `10.66.66` | WireGuard `/24` subnet prefix |
| `INST_LANG` | `fr` | Default UI language (`fr`, `en`, or `es`) |
| `AUTO_UPDATE` | `0` | Set to `1` to enable automatic GitHub updates timer |

---

## 🔌 Access URLs & Ports

| Endpoint / Port | Purpose |
| :--- | :--- |
| `https://<SERVER>:<PORT>/` | IsrBox Web Desktop |
| `https://<SERVER>:<PORT>/m/` | IsrBox Mobile PWA |
| `https://<SERVER>:<PORT>/webdav/` | Native HTTPS WebDAV Network Drive |
| `8088/tcp` *(LAN)* or `443/tcp` *(Internet)* | HTTPS Web Portal, WebDAV, Office & noVNC |
| `51820/udp` | WireGuard VPN |
| `445/tcp` | Samba SMB *(keep LAN / WireGuard only — blocked on WAN in Internet mode)* |
| `80/tcp` *(optional)* | Let's Encrypt ACME certificate validation |

---

## 🏗️ Architecture

```text
Browser / Mobile PWA / WebDAV Client
          │  HTTPS (TLS 1.2/1.3, CSP, HSTS, Fail2ban)
          ▼
     Apache2 + PHP 8.x  (/opt/samba-manager/web)
          ├── /api/*.php ──► Unix Socket ──► samba-manager-socketd.py (root daemon)
          │                                       ├── samba-manager-db.py ──► MariaDB
          │                                       ├── security_manager.py / firewall / Fail2ban
          │                                       ├── photos_manager.py / pdf_manager.py
          │                                       ├── archive_manager.py / epub_helper.py
          │                                       ├── mail_helper.py / firefox_manager.py
          │                                       └── quickconnect_manager.py / office_manager.py
          ├── /webdav/      ──► 127.0.0.1:8089 (isrbox-webdav.service)
          ├── /firefox-vnc/ ──► 127.0.0.1:6080 (websockify + TigerVNC)
          └── /cool/ & /wopi/ ► 127.0.0.1:9980 (coolwsd) & 127.0.0.1:8090 (isrbox-wopi.service)
```

---

## 🔄 Updates & Service Verification

Update in **1 click** directly from **Administration → MAJ (Update)**, or via SSH:

```bash
cd /root/samba-manager && sudo git pull origin main
sudo cp -r bin web clients VERSION /opt/samba-manager/
sudo chmod 750 /opt/samba-manager/bin/*.py
sudo chown -R www-data:www-data /opt/samba-manager/web
sudo systemctl restart samba-manager-api.service
```

Check core service status:

```bash
sudo systemctl status samba-manager-api apache2 smbd mariadb fail2ban wg-quick@wg0
```
