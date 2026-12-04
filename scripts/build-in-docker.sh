#!/usr/bin/env bash
# Runs scripts/build-teable.sh in a linux/amd64 container (Teable's own base image), for packaging
# on a Mac or in CI: writes teable/linux-x64 and vendor/linux-x64. The scratch directory and the
# pnpm store live in the Docker volume teable-build, so a second run is much faster.
#   NPM_REGISTRY=https://registry.npmmirror.com scripts/build-in-docker.sh
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
exec docker run --rm --platform linux/amd64 \
  -v "$root:/work" -v teable-build:/build \
  -e TEABLE_WORK=/build -e NPM_REGISTRY -e SKIP_TEABLE -e SKIP_SERVICES \
  node:24.22.2-bookworm \
  bash -c 'git config --global --add safe.directory "*" && exec bash /work/scripts/build-teable.sh'
