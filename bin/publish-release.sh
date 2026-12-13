#!/usr/bin/env bash
set -euo pipefail
cd /opt/samba-manager

CUR=$(cat VERSION 2>/dev/null || echo "0.7.2")
IFS='.' read -r MAJ MIN PAT <<< "$CUR"
if [[ "${1:-}" == "--keep-version" ]]; then
  NEXT="$CUR"
  shift
else
  NEXT="${MAJ}.${MIN}.$((PAT + 1))"
fi

echo "$NEXT" > VERSION
git add -A
if git diff --cached --quiet; then
  echo "Aucun changement à publier (v${NEXT})."
  exit 0
fi

git commit -m "${1:-Release v${NEXT}}"
git push origin main
echo "✅ Version v${NEXT} poussée sur https://github.com/danrn26/isrbox"
