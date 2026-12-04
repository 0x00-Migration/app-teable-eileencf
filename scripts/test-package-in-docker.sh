#!/usr/bin/env bash
# Runs scripts/test-package.sh in a linux/amd64 container, for testing a Linux package on a Mac.
#   scripts/test-package-in-docker.sh [package dir]       default: .acde
# BUN_LINUX: a Linux x64 bun binary to use (otherwise bun 1.4.4 is installed from npm in the
# container; NPM_REGISTRY picks the registry).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
pkg=$(cd "${1:-$root/.acde}" && pwd)
bun_mount=() bun_setup='npm install --prefix /tmp/bun ${NPM_REGISTRY:+--registry=$NPM_REGISTRY} bun@1.4.4 >/dev/null && export PATH=/tmp/bun/node_modules/.bin:$PATH'
if [ -n "${BUN_LINUX:-}" ]; then
  bun_mount=(-v "$BUN_LINUX:/opt/bun/bin/bun:ro") bun_setup='export PATH=/opt/bun/bin:$PATH'
fi
# As a user, not root: PostgreSQL refuses to run as root. (${a[@]+...}: the bash of macOS, 3.2,
# takes an empty array for an unset variable under set -u.)
exec docker run --rm --platform linux/amd64 --user node \
  -v "$root:/work:ro" -v "$pkg:/pkg:ro" ${bun_mount[@]+"${bun_mount[@]}"} -e NPM_REGISTRY \
  node:24.22.2-bookworm \
  bash -c "$bun_setup && bun --version && exec bash /work/scripts/test-package.sh /pkg"
