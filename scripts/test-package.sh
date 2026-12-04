#!/usr/bin/env bash
# Tests a built package (acdev build) the way Dopame OS runs it, without the desktop: starts the
# package's backend as the runtime does (a fresh environment, the app's data directory as the
# working directory, a socket directory, acdev's listen preload, Bun), then
#
#   1. e2e/core-api.ts      core features: sign-up, fields, filter / sort, formula, link and rollup,
#                           CSV import, kanban
#   2. e2e/persist.ts write 200 rows and an attachment
#   3. restarts the backend as Dopame OS does on a page load (SIGTERM to its process group): the
#      engine (Teable, PostgreSQL, Redis; see src/server.ts) keeps running and the new backend has
#      to answer within 5 s; e2e/persist.ts check
#   4. closes the app as Dopame OS does (its sandbox goes: everything is killed with SIGKILL),
#      starts it again on the same data directory and runs e2e/persist.ts check
#
#   scripts/test-package.sh [package dir]          default: .acde
#
# Linux only, as the package carries Linux builds; on a Mac run scripts/test-package-in-docker.sh.
# Needs bun and curl. Each run uses a new data directory (kept, printed at the end, with the log).
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
pkg=$(cd "${1:-$root/.acde}" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/teable-package.XXXXXX")
data=$work/data sock=$work/sock log=$work/backend.log
mkdir -p "$data" "$sock"
pid= took=

start() {
  local begin=$SECONDS
  # setsid: a process group of its own, as the runtime gives the backend.
  ( cd "$data" && exec setsid env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 \
      ACDE_APP_ID=teable ACDE_APP_DATA="$data" ACDE_APP_SOCKETS="$sock" PORT=3000 NODE_ENV=production TEABLE_WINDOWS=one \
      bun --preload "$pkg/backend/src/acde-listen.js" "$pkg/backend/src/server.js" ) >>"$log" 2>&1 &
  pid=$!
  # Teable's health check, answered once the engine is up (the backend holds the request until then).
  until curl -sf -o /dev/null --unix-socket "$sock/3000.sock" http://localhost:3000/health 2>/dev/null; do
    if ! kill -0 "$pid" 2>/dev/null; then echo "backend exited while starting; last lines of $log:"; tail -40 "$log"; exit 1; fi
    if (( SECONDS - begin > 600 )); then echo "backend not answering after 600 s; see $log"; exit 1; fi
    sleep 1
  done
  took=$(( SECONDS - begin ))
  echo "== backend answers after $took s"
}

# The backend only: SIGTERM to its process group, SIGKILL 3 s later (the runtime's restart).
stop_backend() {
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 0
  kill -TERM -- "-$pid" 2>/dev/null || true
  for _ in 1 2 3 4 5 6; do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
  kill -KILL -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
}

# The engine's process number, from the backend's log line "engine started (pid N)".
engine_pid() { sed -n 's/.*engine started (pid \([0-9]*\)).*/\1/p' "$log" | tail -1; }
engines_started() { grep -c 'engine started' "$log" || true; }

# The whole app: the backend and the engine's process group, all at once with SIGKILL.
close_app() {
  local engine
  engine=$(engine_pid)
  [ -n "$pid" ] && kill -KILL -- "-$pid" 2>/dev/null || true
  [ -n "$engine" ] && kill -KILL -- "-$engine" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
  for _ in $(seq 1 20); do pgrep -f "$data/postgres" >/dev/null || return 0; sleep 0.5; done
  echo "PostgreSQL still running after the app was closed"; exit 1
}
trap close_app EXIT

run() { TEABLE_SOCKET="$sock/3000.sock" bun "$root/e2e/$1" "${@:2}"; }

echo "== package $pkg, data $data"
start
run core-api.ts
run persist.ts write "$work/state.json"
started=$(engines_started)
stop_backend
echo "== backend restarted (as on a page load)"
start
(( took <= 5 )) || { echo "the backend took $took s after a restart"; exit 1; }
[ "$(engines_started)" = "$started" ] || { echo "the engine was started again"; exit 1; }
run persist.ts check "$work/state.json"
close_app
echo "== app closed (everything killed); starting again on the same data"
start
run persist.ts check "$work/state.json"
close_app
echo "== passed; data and log in $work"
