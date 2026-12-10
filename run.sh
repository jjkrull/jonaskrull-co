#!/bin/sh
# run.sh <cmd...> — führt einen Befehl im Node-Container im Projektordner aus (k63, ohne lokales Node)
exec docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 -e CI=1 \
  -v "$PWD:/app" -v "$HOME/projekte/jonaskrull-vorschau/.cache:/tmp/.cache" -v "$HOME/projekte/jonaskrull-vorschau/.pnpm-store:/tmp/.pnpm-store" \
  -e npm_config_prefix=/tmp/.cache/npm-global -e npm_config_store_dir=/tmp/.pnpm-store -w /app node:22-slim sh -c "$*"
