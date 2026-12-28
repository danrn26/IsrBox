# IsrBox

A lightweight, self-hosted Web Desktop and Private Cloud environment for Linux servers. Access files, edit Office documents, manage SMB/NFS shares and WebDAV, provision per-user WireGuard VPN access, and administer the server directly from a browser.

## Key Features
- **Web Desktop**: Movable and resizable windows, internal tabs, taskbar, desktop shortcuts, saved window layouts, themes, and English/French UI.
- **Built-In Apps**: File Explorer (drag-and-drop, column sorting, folder sizes, Quick Access, Trash, sharing), Notepad Pro (search/replace, line sort, deduplicate, TTS, reader preview, PDF print), ONLYOFFICE (.docx, .xlsx, .pptx), and calculator.
- **Storage & Access**: Samba (SMB), NFS, WebDAV network drive mounting, and per-user WireGuard VPN with QR codes and internet gateway toggle.
- **Admin & Monitoring**: Users, groups, quotas, /data storage paths, backups, schedules, live CPU/RAM/disk/network/WireGuard stats, audit logs, and one-click Git updates.

## Architecture
- **Frontend**: HTML5, CSS3, vanilla JavaScript, and PHP
- **Backend**: Python 3 daemon (samba-manager-socketd) over Unix socket + MariaDB

## Installation (Ubuntu 24.04 / 26.04)

### Quick Automated Install (Recommended)

Run the automated stack installer as `root` on a Debian/Ubuntu 24.04 or 26.04 server. It installs and configures Samba, MariaDB, disk quotas, WireGuard VPN, Apache2/PHP (HTTPS with self-signed SSL on port `8088`), and the `samba-manager-api.service` daemon:

```bash
curl -fsSL https://raw.githubusercontent.com/danrn26/IsrBox/main/install-samba-stack.sh -o install-samba-stack.sh
sudo bash install-samba-stack.sh
```

Default configuration:
- **Web Portal**: `https://<SERVER_IP>:8088`
- **Admin account**: `dan` (a random password is generated and displayed at the end of installation)
- **Data directory**: `/data`
- **Backup directory**: `/mnt/backup-data`
- **WireGuard VPN**: UDP `51820` (`10.66.66.0/24`)

### Customizing the Automated Install

Override any default via environment variables before running the script:

```bash
sudo ADMIN_USER="myadmin" \
     ADMIN_PASS="StrongPasswordHere" \
     DATA_DIR="/data" \
     BACKUP_DIR="/mnt/backup-data" \
     WG_ENDPOINT="vpn.example.com" \
     WG_PORT="51820" \
     INST_LANG="fr" \
     bash install-samba-stack.sh
```

| Variable | Default | Description |
| --- | --- | --- |
| `ADMIN_USER` | `dan` | Initial Web/Samba administrator username |
| `ADMIN_PASS` | *(auto-generated)* | Initial administrator password |
| `DATA_DIR` | `/data` | Root directory for Samba shares & user homes |
| `BACKUP_DIR` | `/mnt/backup-data` | Backup storage directory |
| `WG_ENDPOINT` | *(auto-detected IP)* | Public IP or hostname for WireGuard clients |
| `WG_PORT` | `51820` | WireGuard UDP listen port |
| `WG_SUBNET` | `10.66.66` | WireGuard `/24` subnet prefix |
| `INST_LANG` | `fr` | Default UI language (`fr` or `en`) |

### Interactive Install (Alternative)

To clone the repository and use the interactive installer (custom Web port, optional Calibre install):

```bash
sudo apt update && sudo apt install -y git
git clone https://github.com/danrn26/IsrBox.git /opt/samba-manager
cd /opt/samba-manager
sudo bash install.sh --with-calibre
```

### Optional Post-Install Packages & Ports

- **EPUB export to PDF/DOCX/MOBI (Notepad Pro)**:
  ```bash
  sudo apt install -y calibre
  ```
- **Persist firewall rules across reboots** (`/etc/iptables/rules.v4`):
  ```bash
  sudo apt install -y iptables-persistent
  ```
- **Firewall ports**:
  - `8088/tcp`: HTTPS Web Portal
  - `51820/udp`: WireGuard VPN
  - `445/tcp`: Samba (keep restricted to LAN or WireGuard VPN; do not expose directly to the internet)

### Service Verification

```bash
sudo systemctl status samba-manager-api apache2 smbd mariadb wg-quick@wg0
```

## Updates

Update directly from the Admin Hub (**Update** button), or manually via SSH:

```bash
cd /opt/samba-manager && sudo git pull origin main && sudo systemctl restart samba-manager-api.service
```
