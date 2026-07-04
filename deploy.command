#!/bin/bash
# Double-click this file to deploy: commits all changes and pushes to GitHub,
# which triggers Vercel to redeploy the live site (~1 minute).
cd "$(dirname "$0")"
echo "Deploying family-tree..."
git add -A
if git diff --cached --quiet; then
  echo "Nothing new to deploy."
else
  git commit -m "Update $(date '+%Y-%m-%d %H:%M')"
  git push && echo "" && echo "✓ Pushed — Vercel is deploying now (~1 min)."
fi
echo ""
read -n 1 -s -r -p "Press any key to close..."
