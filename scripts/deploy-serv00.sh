#!/usr/bin/env bash
# Upload release/serv00/ to Serv00 and restart the game.
#
# Used by .github/workflows/deploy-serv00.yml, and runnable by hand from Git Bash,
# WSL, macOS or Linux after `pnpm build && pnpm package:serv00`.
#
# Required environment:
#   SERV00_HOST    SSH server from the Serv00 welcome email, e.g. s1.serv00.com
#   SERV00_USER    Serv00 login
#   SERV00_DOMAIN  website name, e.g. commanderwars.serv00.net
# Optional:
#   SERV00_SSH_OPTS extra ssh/scp options (the workflow passes its key file here)
#
# Restarting ends any lobbies and matches in progress. Deploy between sessions.
set -euo pipefail

: "${SERV00_HOST:?set SERV00_HOST}" "${SERV00_USER:?set SERV00_USER}" "${SERV00_DOMAIN:?set SERV00_DOMAIN}"
case "$SERV00_DOMAIN" in *[!A-Za-z0-9.-]*|'') echo "SERV00_DOMAIN has invalid characters" >&2; exit 1;; esac
release=release/serv00
for file in "$release/app.js" "$release/dist-server/server.mjs" "$release/dist/index.html"; do
  [ -f "$file" ] || { echo "$file missing: run pnpm build && pnpm package:serv00" >&2; exit 1; }
done

remote="$SERV00_USER@$SERV00_HOST"
# shellcheck disable=SC2086
ssh_opts=(${SERV00_SSH_OPTS:-} -o ServerAliveInterval=15)
archive=$(mktemp -t commander-wars-XXXXXX.tgz)
trap 'rm -f "$archive"' EXIT
tar czf "$archive" -C "$release" .

echo "Uploading $(du -h "$archive" | cut -f1) to $remote ..."
scp "${ssh_opts[@]}" "$archive" "$remote:commander-wars-release.tgz"

echo "Installing into ~/domains/$SERV00_DOMAIN/public_nodejs and restarting ..."
# shellcheck disable=SC2029
ssh "${ssh_opts[@]}" "$remote" "SERV00_DOMAIN='$SERV00_DOMAIN' sh -s" <<'REMOTE'
set -eu
site="$HOME/domains/$SERV00_DOMAIN"
app="$site/public_nodejs"
stage="$site/.commander-wars-incoming"
[ -d "$site" ] || { echo "No website $SERV00_DOMAIN on this account. Create it first (docs/serv00-hosting.md)." >&2; exit 1; }

rm -rf "$stage"; mkdir -p "$stage" "$app"
tar xzf "$HOME/commander-wars-release.tgz" -C "$stage"
[ -f "$stage/app.js" ] && [ -f "$stage/dist-server/server.mjs" ] && [ -f "$stage/dist/index.html" ] \
  || { echo "Uploaded release is incomplete; nothing changed." >&2; exit 1; }

# Swap in the new build. Keep the previous one until the swap succeeds.
rm -rf "$app/dist.previous" "$app/dist-server.previous"
[ ! -d "$app/dist" ] || mv "$app/dist" "$app/dist.previous"
[ ! -d "$app/dist-server" ] || mv "$app/dist-server" "$app/dist-server.previous"
mv "$stage/dist" "$stage/dist-server" "$app/"
mv -f "$stage/app.js" "$app/app.js"
# Serv00's placeholder page would be served instead of the game.
rm -f "$app/public/index.html"
rm -rf "$app/dist.previous" "$app/dist-server.previous" "$stage" "$HOME/commander-wars-release.tgz"

devil www restart "$SERV00_DOMAIN"
echo "Restarted $SERV00_DOMAIN"
REMOTE

url="https://$SERV00_DOMAIN"
echo "Checking $url/health (first request starts the app) ..."
for attempt in 1 2 3 4 5 6; do
  if body=$(curl -fsS --max-time 20 "$url/health" 2>/dev/null) && printf '%s' "$body" | grep -q '"game":"commander-wars"'; then
    echo "Healthy: $body"; exit 0
  fi
  sleep 10
done
echo "Deployed, but $url/health did not answer as expected. Check ~/domains/$SERV00_DOMAIN/logs/error.log" >&2
exit 1
