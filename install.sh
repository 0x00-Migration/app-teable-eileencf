#!/bin/sh
# Installs Teable on Dopame OS (x86_64 Linux):
#
#   curl -fsSL https://raw.githubusercontent.com/0x00-Migration/app-teable-eileencf/main/install.sh | sh
#
# Downloads the package this repository's CI built and tested (the latest release, or the one
# named by TEABLE_VERSION, e.g. TEABLE_VERSION=build-12; TEABLE_BASE_URL fetches from elsewhere,
# for tests), checks its SHA-256, and puts it where Dopame looks for apps:
# ${XDG_DATA_HOME:-~/.local/share}/acde/packages/teable. A running Dopame session picks it up by
# itself when that folder existed already when the session started; otherwise (the first app
# installed this way) log out and back in. Then open Teable from the app launcher.
#
# Running it again updates Teable. The data (accounts, tables, attachments) lives elsewhere and is
# kept: in ~/.local/share/acde/storage/app-teable/backend-data on the Dopame OS of 2026-12-03 (see
# src/server.ts), in ~/.local/share/acde/apps/teable where Dopame keeps that folder on disk.
# Close Teable's windows before updating.
set -eu

repo=0x00-Migration/app-teable-eileencf
asset=teable-linux-x64.tar.gz
version=${TEABLE_VERSION:-latest}

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) ;;
  *) echo "Teable for Dopame OS is built for x86_64 Linux; this is $(uname -s) $(uname -m)." >&2; exit 1 ;;
esac

if [ -n "${TEABLE_BASE_URL:-}" ]; then
  base=$TEABLE_BASE_URL
elif [ "$version" = latest ]; then
  base=https://github.com/$repo/releases/latest/download
else
  base=https://github.com/$repo/releases/download/$version
fi

# A download of this size breaks off now and then on a poor connection (measured: at 32 % on the
# first try in a Dopame OS guest): it is taken up where it stopped, not started again.
download() { # url file
  if command -v curl >/dev/null 2>&1; then
    tries=0
    while :; do
      code=0
      curl -fL --retry 3 --connect-timeout 30 -C - --progress-bar -o "$2" "$1" || code=$?
      [ "$code" = 0 ] && break
      tries=$((tries + 1))
      # 22: the server answered with an error (no such release, ...); asking again does not help.
      if [ "$code" = 22 ] || [ "$tries" -ge 20 ]; then
        echo "could not download $1 (curl: $code); check the connection and run again" >&2
        exit 1
      fi
      echo "the connection broke off; continuing the download (try $((tries + 1)))" >&2
      sleep 2
    done
  elif command -v wget >/dev/null 2>&1; then wget -q --show-progress -c --tries=20 -O "$2" "$1"
  else echo "needs curl or wget" >&2; exit 1
  fi
}

packages=${XDG_DATA_HOME:-$HOME/.local/share}/acde/packages
dest=$packages/teable
# A session watches the folder only when it was there at login.
new_folder=no
[ -d "$packages" ] || new_folder=yes
mkdir -p "$packages"
# A scratch directory next to the destination, so the final move is a rename on the same disk.
tmp=$(mktemp -d "$packages/.teable-install.XXXXXX")
trap 'rm -rf "$tmp"' EXIT INT TERM

echo "Downloading Teable ($version, about 480 MB)"
download "$base/$asset" "$tmp/$asset"
download "$base/$asset.sha256" "$tmp/$asset.sha256"
(cd "$tmp" && sha256sum -c "$asset.sha256" >/dev/null) || { echo "checksum mismatch: the download is damaged; run again" >&2; exit 1; }

echo "Unpacking"
mkdir "$tmp/package"
tar -xzf "$tmp/$asset" -C "$tmp/package"
[ -f "$tmp/package/package.json" ] || { echo "the download has no package.json; not a Teable package" >&2; exit 1; }

# Swap the whole directory in, so there is never half a package in place.
[ -e "$dest" ] && mv "$dest" "$tmp/previous"
mv "$tmp/package" "$dest"

echo "Installed Teable into $dest"
if [ "$new_folder" = yes ]; then
  echo "This is the first app in $packages: log out of Dopame and back in, so the app launcher finds it."
  echo "这是该目录下第一个应用：请注销 Dopame 再重新登录，应用启动器才能找到 Teable。"
fi
echo "Open Teable from the app launcher. The first start sets up its database and takes about a minute."
echo "从应用启动器打开 Teable。第一次打开要初始化数据库，约 1 分钟。"
