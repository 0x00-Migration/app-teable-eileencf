#!/usr/bin/env bash
# Runs scripts/build-teable.sh in a linux/amd64 container (Teable's own base image), for packaging
# on a Mac or in CI: writes teable/linux-x64 and vendor/linux-x64. The scratch directory and the
# pnpm store live in the Docker volume teable-build, so a second run is much faster. What it
# writes belongs to the calling user afterwards.
#   NPM_REGISTRY=https://registry.npmmirror.com scripts/build-in-docker.sh
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
# The container builds as root. On a Linux host (CI) its files would stay root-owned, some of
# them unreadable for the calling user, who runs the next steps (acdev build, the package
# test): hand them over. Docker Desktop on a Mac maps the owner by itself and refuses chown.
owner=
[ "$(uname -s)" != Linux ] || owner="$(id -u):$(id -g)"
exec docker run --rm --platform linux/amd64 \
  -v "$root:/work" -v teable-build:/build \
  -e TEABLE_WORK=/build -e NPM_REGISTRY -e SKIP_TEABLE -e SKIP_SERVICES -e HOST_OWNER="$owner" \
  node:24.22.2-bookworm \
  bash -c 'git config --global --add safe.directory "*" && bash /work/scripts/build-teable.sh &&
    if [ -n "$HOST_OWNER" ]; then
      for d in /work/teable/linux-x64 /work/vendor/linux-x64; do [ ! -e "$d" ] || chown -R "$HOST_OWNER" "$d"; done
    fi'
