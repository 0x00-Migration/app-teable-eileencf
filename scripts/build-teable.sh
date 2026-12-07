#!/usr/bin/env bash
# Builds what the backend runs for this machine's platform:
#
#   teable/<platform>/                  Teable's built monorepo, production dependencies only
#   vendor/<platform>/postgresql/       PostgreSQL 15 (bin, lib, share), with pg_trgm
#   vendor/<platform>/redis-server      Redis 7.2
#
# <platform> is Node's process.platform-process.arch, which is what src/server.ts looks for:
# linux-x64 for the package (Dopame OS is x86_64 Linux), darwin-arm64 for `acdev dev` on an Apple
# silicon Mac. To package on a Mac, build linux-x64 through scripts/build-in-docker.sh.
#
# The steps follow Teable's own image (upstream/dockers/teable/Dockerfile): install, build,
# delete sources (scripts/post-build-cleanup.mjs), install production dependencies again,
# generate the Prisma client, then take the same files the image's runner stage takes.
#
# Needs git, curl, tar, make and a C compiler (for Redis); on Linux, Node 24 and pnpm are fetched
# when the machine has none (a clean Dopame OS has what it takes). About 5 GB of disk.
#
# Environment:
#   TEABLE_WORK     scratch directory (default .dev/work-<platform>); kept, so a second run reuses
#                   the pnpm store
#   NPM_REGISTRY    npm registry for pnpm (default: pnpm's own)
#   SKIP_TEABLE=1   only the services;  SKIP_SERVICES=1  only Teable
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
# PostgreSQL builds from theseus-rs/postgresql-binaries (self-contained: they carry their own
# OpenSSL, ICU and so on), with their SHA-256.
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) platform=linux-x64 pg_target=x86_64-unknown-linux-gnu
    pg_sha256=2eec5422941fc12339d86c18542753a6b3ca6822149b18d036a05717d5f58e26 ;;
  Darwin-arm64) platform=darwin-arm64 pg_target=aarch64-apple-darwin
    pg_sha256=b4f28bbbcb5f195df3f84b5ad9ab8ee60d0fab44e60fdf4b1036f0c7e1451a79 ;;
  *) echo "unsupported platform $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac
jobs=$(getconf _NPROCESSORS_ONLN)
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }

PNPM_VERSION=12.11.2
# Teable's own image builds on Node 24 (scripts/build-in-docker.sh uses that image).
NODE_VERSION=24.22.2
NODE_SHA256=361718c444e49af2ca5a110c83ba6a8901143f23ab285ebbef0341f391f482a9
PG_VERSION=15.20.0
REDIS_VERSION=7.2.17
REDIS_SHA256=07c679c013fd82513299733bddf91999bbbc830351ec9ea985a533b09a595d76

work=${TEABLE_WORK:-$root/.dev/work-$platform}
downloads=$root/.dev/dl
out=$root/teable/$platform
vendor=$root/vendor/$platform
mkdir -p "$work" "$downloads"

log() { printf '\n== %s\n' "$*"; }

fetch() { # url file sha256
  local url=$1 file=$2 sum=$3
  if [ ! -f "$file" ] || ! echo "$sum  $file" | sha256 -c - >/dev/null 2>&1; then
    curl -fL --retry 3 -o "$file.part" "$url"
    mv "$file.part" "$file"
  fi
  echo "$sum  $file" | sha256 -c -
}

pnpm_() { pnpm ${NPM_REGISTRY:+--config.registry="$NPM_REGISTRY"} "$@"; }

build_teable() {
  local src=$work/src
  log "source: upstream $(git -C "$root/upstream" rev-parse --short HEAD) + patches/teable"
  rm -rf "$src" && mkdir -p "$src"
  # The committed tree only, so local edits in upstream/ never leak into a package.
  git -C "$root/upstream" archive --format=tar HEAD | tar -x -C "$src"
  # The scratch directory is, by default, inside this repository, and the sources are no
  # repository of their own. git must not take them for a subdirectory of this one: it would
  # skip every patch without a word (git apply leaves out paths outside the current directory
  # of a repository), and the build would ask it for this repository's commit.
  export GIT_CEILING_DIRECTORIES=$work
  for patch in "$root"/patches/teable/*.patch; do
    [ -e "$patch" ] || continue
    echo "apply $(basename "$patch")"
    (cd "$src" && git apply --whitespace=nowarn "$patch" && git apply --reverse --check "$patch") ||
      { echo "patch $(basename "$patch") did not apply" >&2; exit 1; }
  done

  # On Linux the build runs on Node 24 with npm. A machine without that gets Node's own build,
  # kept in the scratch directory: a Dopame OS has a newer Node and no npm.
  if [ "$platform" = linux-x64 ] && { ! command -v npm >/dev/null ||
      [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != "${NODE_VERSION%%.*}" ]; }; then
    log "Node $NODE_VERSION"
    local node=node-v$NODE_VERSION-linux-x64.tar.gz
    fetch "https://nodejs.org/dist/v$NODE_VERSION/$node" "$downloads/$node" "$NODE_SHA256"
    rm -rf "$work/node" && mkdir -p "$work/node"
    tar -xzf "$downloads/$node" -C "$work/node" --strip-components=1
    export PATH=$work/node/bin:$PATH
  fi
  # pnpm goes into the scratch directory too: a global install needs root on most machines.
  export PATH=$work/tools/bin:$PATH
  if ! command -v pnpm >/dev/null || [ "$(pnpm --version)" != "$PNPM_VERSION" ]; then
    npm install -g --prefix "$work/tools" ${NPM_REGISTRY:+--registry="$NPM_REGISTRY"} "pnpm@$PNPM_VERSION"
  fi
  export HUSKY=0 PNPM_HOME=$work/pnpm-home npm_config_store_dir=$work/pnpm-store
  cd "$src"

  log "install"
  pnpm_ install --frozen-lockfile --prefer-offline
  pnpm_ -F @teable/db-main-prisma prisma-generate --schema ./prisma/postgres/schema.prisma

  log "build (without the plugin server, which the app does not start)"
  NODE_ENV=production NEST_BUILD_TYPE_CHECK=0 NODE_OPTIONS=--max-old-space-size=8192 \
    NEXT_BUILD_ENV_TYPECHECK=false NEXT_BUILD_ENV_SENTRY_ENABLED=false NEXT_BUILD_ENV_CSP=false \
    NEXT_BUILD_ENV_SOURCEMAPS=false \
    pnpm_ -r --filter '!@teable/plugin' run build

  log "production dependencies"
  # common-i18n's sources are the locale files; the image copies them from before the cleanup.
  rm -rf "$work/common-i18n" && cp -a packages/common-i18n "$work/common-i18n"
  rm -rf node_modules && pnpm -r exec -- rm -rf node_modules
  ROOT_DIR=$src node - <<'EOF'
// The same deletions as upstream scripts/post-build-cleanup.mjs, without needing zx.
const fs = require('node:fs'), path = require('node:path')
const root = process.env.ROOT_DIR
fs.rmSync(path.join(root, 'packages/eslint-config-bases'), { recursive: true, force: true })
fs.rmSync(path.join(root, 'apps/nextjs-app/.next/cache'), { recursive: true, force: true })
const keepDirs = ['dist', 'node_modules', 'prisma']
const keepFiles = ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.env', 'ecosystem.config.js']
const keepSrcIn = ['common-i18n'], keepScriptsIn = ['db-main-prisma', 'db-data-prisma']
function clean(dir, parent) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'src' && keepSrcIn.includes(parent)) continue
      if (entry.name === 'scripts' && keepScriptsIn.includes(parent)) continue
      if (entry.name === 'src') fs.rmSync(p, { recursive: true, force: true })
      else if (!keepDirs.includes(entry.name)) clean(p, entry.name)
    } else if (!keepFiles.includes(entry.name)) fs.rmSync(p, { force: true })
  }
}
clean(path.join(root, 'packages'), null)
EOF
  pnpm_ -F '!@teable/eslint-config-bases' --config.dedupe-peer-dependents=false install --prod --prefer-offline --frozen-lockfile
  pnpm_ -F @teable/db-main-prisma prisma-generate --schema ./prisma/postgres/schema.prisma

  log "stage into teable/$platform"
  rm -rf "$out" && mkdir -p "$out/apps/nextjs-app" "$out/apps/nestjs-backend"
  cp -a package.json node_modules "$out/"
  cp -a apps/nextjs-app/{next.config.js,next-i18next.config.js,package.json,.env,.next,node_modules,public} "$out/apps/nextjs-app/"
  cp -a apps/nestjs-backend/{dist,node_modules,package.json,static} "$out/apps/nestjs-backend/"
  cp -a packages "$out/packages"
  rm -rf "$out/packages/common-i18n" && cp -a "$work/common-i18n" "$out/packages/common-i18n"
  # Bun applies tsconfig "paths" to the files it loads, which would send @teable/* imports back
  # to TypeScript sources that are not there; the image has no tsconfig files either.
  find "$out" -name 'tsconfig*.json' -not -path '*/node_modules/.pnpm/*' -delete
  # Install scripts leave Node's compile cache behind (node_modules/.tmp, readable by the
  # builder only): not part of the app, and a package build by another user cannot copy it.
  find "$out" -type d -name .tmp -path '*/node_modules/.tmp' -prune -exec rm -rf {} +
  du -sh "$out"
}

build_services() {
  log "PostgreSQL $PG_VERSION ($pg_target)"
  local pg=postgresql-$PG_VERSION-$pg_target.tar.gz
  fetch "https://github.com/theseus-rs/postgresql-binaries/releases/download/$PG_VERSION/$pg" \
    "$downloads/$pg" "$pg_sha256"
  rm -rf "$vendor/postgresql" && mkdir -p "$vendor/postgresql"
  tar -xzf "$downloads/$pg" -C "$vendor/postgresql" --strip-components=1
  # Only what the server needs: the server and initdb, their libraries and share files.
  ( cd "$vendor/postgresql" && rm -rf include doc lib/pgxs lib/pkgconfig &&
    find bin -type f ! -name postgres ! -name initdb ! -name pg_ctl -delete )
  test -f "$vendor/postgresql/lib/pg_trgm.so" -o -f "$vendor/postgresql/lib/postgresql/pg_trgm.so" ||
    { echo "pg_trgm missing" >&2; exit 1; }

  log "Redis $REDIS_VERSION"
  local redis=redis-$REDIS_VERSION.tar.gz
  fetch "https://download.redis.io/releases/$redis" "$downloads/$redis" "$REDIS_SHA256"
  rm -rf "$work/redis" && mkdir -p "$work/redis"
  tar -xzf "$downloads/$redis" -C "$work/redis" --strip-components=1
  make -C "$work/redis" -j"$jobs" BUILD_TLS=no MALLOC=libc OPTIMIZATION=-O2 redis-server >/dev/null
  install -m 755 "$work/redis/src/redis-server" "$vendor/redis-server"
  du -sh "$vendor"
}

[ "${SKIP_SERVICES:-}" = 1 ] || build_services
[ "${SKIP_TEABLE:-}" = 1 ] || build_teable
log "done: teable/$platform, vendor/$platform"
