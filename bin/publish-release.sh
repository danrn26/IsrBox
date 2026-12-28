#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

CUR=$(cat VERSION 2>/dev/null || echo "0.8.0")
IFS='.' read -r MAJ MIN PAT <<< "$CUR"
MAJ="${MAJ:-0}"
MIN="${MIN:-0}"
PAT="${PAT:-0}"

case "${1:-}" in
  --keep-version)
    NEXT="$CUR"
    shift
    ;;
  --feature|--minor)
    NEXT="${MAJ}.$((MIN + 1)).0"
    shift
    ;;
  --major)
    NEXT="$((MAJ + 1)).0.0"
    shift
    ;;
  --patch)
    NEXT="${MAJ}.${MIN}.$((PAT + 1))"
    shift
    ;;
  *)
    # Default: minor fix / optimization -> patch bump (e.g. 0.7.4 -> 0.7.5)
    NEXT="${MAJ}.${MIN}.$((PAT + 1))"
    ;;
esac

printf '%s\n' "$NEXT" > VERSION
git add -A
if git diff --cached --quiet; then
  echo "Aucun changement à publier (v${NEXT})."
  exit 0
fi

git commit -m "${1:-Release v${NEXT}}"
git push origin main
echo "✅ Version v${NEXT} poussée sur origin/main"
