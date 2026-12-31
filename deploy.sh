#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "-> Déploiement vers /opt/samba-manager..."
[[ -f VERSION ]] && sudo cp VERSION /opt/samba-manager/VERSION
sudo cp -r bin/* /opt/samba-manager/bin/
sudo cp -r web/* /opt/samba-manager/web/
[[ -d clients ]] && sudo mkdir -p /opt/samba-manager/clients && sudo cp -r clients/* /opt/samba-manager/clients/ && sudo chown -R root:www-data /opt/samba-manager/clients
sudo chown -R www-data:www-data /opt/samba-manager/web
sudo chmod 750 /opt/samba-manager/bin/*.py
[[ -f /opt/samba-manager/bin/firefox_portal.py ]] && sudo chmod 755 /opt/samba-manager/bin/firefox_portal.py
sudo chmod 755 /opt/samba-manager/bin/smb-dfree.sh /opt/samba-manager/bin/samba-manager
sudo systemctl restart samba-manager-api.service

if [[ -n "${1:-}" ]]; then
  echo "-> Envoi sur GitHub..."
  git add .
  git commit -m "$1" || true
  git push
fi

echo "✅ Déploiement terminé !"
