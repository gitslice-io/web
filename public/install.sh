#!/bin/sh
# Install the Gitslice CLI (gs) from the latest release.
#
#   curl -fsSL https://gitslice.io/install.sh | sh
#
# It downloads the prebuilt gs for this OS and CPU from gitslice.io, checks it
# against the release's checksums, and installs it. Where there is no prebuilt
# gs (or the download fails) and Go is installed, it builds gs from source
# instead: go install gitslice.io/gitslice/cmd/gs@<version>.
#
# Environment:
#   GS_INSTALL_DIR         where to put gs (default: $HOME/.local/bin)
#   GS_VERSION             a release tag such as v0.4.3 (default: latest)
#   GS_FROM_SOURCE         1 to build from source with go install instead
#   GS_INSTALL_SKILL       1 to run 'gs skill install' for detected coding agents (0 to skip)
#   GS_INSTALL_RUNNER      1 to install and start the local runner service ('gs runner install', 0 to skip)
#   GS_ATTACH_CONVERSATION messages (or 1), full, or 0/no to configure automatic scoped agent conversation attachment
#   GS_NON_INTERACTIVE     1 to skip interactive prompts (also skipped when CI is set or no TTY)
#   GS_DOWNLOAD_BASE       alternative download base URL (mirrors, testing)
set -eu

releases="https://gitslice.io/releases"
module="gitslice.io/gitslice/cmd/gs"
install_dir="${GS_INSTALL_DIR:-$HOME/.local/bin}"
version="${GS_VERSION:-latest}"
install_skill="${GS_INSTALL_SKILL:-}"
install_runner="${GS_INSTALL_RUNNER:-}"
attach_conversation="${GS_ATTACH_CONVERSATION:-}"
non_interactive="${GS_NON_INTERACTIVE:-0}"

for arg in "$@"; do
  case "$arg" in
    --with-skill) install_skill=1 ;;
    --no-skill) install_skill=0 ;;
    --with-runner) install_runner=1 ;;
    --no-runner) install_runner=0 ;;
    --attach-conversation | --attach-conversation=messages) attach_conversation=messages ;;
    --attach-conversation=full) attach_conversation=full ;;
    --no-attach-conversation) attach_conversation=off ;;
    --non-interactive) non_interactive=1 ;;
  esac
done

fail() {
  echo "gs install: $*" >&2
  exit 1
}

validate_version() {
  v="$1"
  case "$v" in
    latest) return 0 ;;
    "" | *"
"* | *..* | */* | *\\*) return 1 ;;
  esac
  printf '%s\n' "$v" | awk '
    NR == 1 && /^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/ { ok = 1 }
    END { exit !(ok && NR == 1) }
  '
}
validate_version "$version" || fail "invalid GS_VERSION '$version' (expected 'latest' or a semantic version such as v0.4.3)"

is_valid_sha256() {
  case "$1" in
    "" | *"
"*) return 1 ;;
  esac
  printf '%s\n' "$1" | awk '
    NR == 1 && length($0) == 64 && /^[0-9a-fA-F]+$/ { ok = 1 }
    END { exit !(ok && NR == 1) }
  '
}

normalize_attach_conversation() {
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in
    "") printf '' ;;
    1 | y | yes | true | m | message | messages) printf 'messages' ;;
    f | full) printf 'full' ;;
    0 | n | no | false | off | none) printf 'off' ;;
    *) fail "invalid GS_ATTACH_CONVERSATION value '$1' (expected messages, full, or off)" ;;
  esac
}
attach_conversation="$(normalize_attach_conversation "$attach_conversation")"

prompt_dev=""
can_prompt() {
  [ "$non_interactive" != 1 ] || return 1
  [ -z "${CI:-}" ] || return 1
  if [ -n "${GS_PROMPT_TTY:-}" ]; then
    [ -r "$GS_PROMPT_TTY" ] || return 1
    prompt_dev="$GS_PROMPT_TTY"
    return 0
  fi
  [ -t 1 ] || return 1
  if [ -t 0 ]; then
    prompt_dev=""
    return 0
  fi
  if [ -r /dev/tty ] && ( : </dev/tty ) 2>/dev/null; then
    prompt_dev="/dev/tty"
    return 0
  fi
  return 1
}

prompt_yn() {
  question="$1"
  default="$2"
  if [ "$default" = y ]; then
    suffix="[Y/n]"
  else
    suffix="[y/N]"
  fi
  printf "%s %s " "$question" "$suffix" >&2
  answer=""
  IFS= read -r answer <&3 || answer=""
  case "$answer" in
    [Yy] | [Yy][Ee][Ss]) return 0 ;;
    [Nn] | [Nn][Oo]) return 1 ;;
    "")
      [ "$default" = y ]
      return $?
      ;;
    *) return 1 ;;
  esac
}

prompt_conversation_mode() {
  printf "%s " "Attach scoped agent conversations to changeset patchsets? [M]essages (default) / [f]ull / [n]o:" >&2
  answer=""
  IFS= read -r answer <&3 || answer=""
  case "$(printf '%s' "$answer" | tr '[:upper:]' '[:lower:]')" in
    "" | m | message | messages | y | yes | 1) printf 'messages' ;;
    f | full | 2) printf 'full' ;;
    n | no | off | none | 0 | 3) printf 'off' ;;
    *) printf 'off' ;;
  esac
}

finish() {
  bin="$1"
  echo "Installed $("$bin" version | head -n 1) to $bin"
  case ":$PATH:" in
    *":$install_dir:"*) ;;
    *) echo "Add it to your PATH: export PATH=\"$install_dir:\$PATH\"" ;;
  esac

  prompted=0
  if { [ -z "$install_skill" ] || [ -z "$attach_conversation" ] || [ -z "$install_runner" ]; } && can_prompt; then
    prompted=1
    if [ -n "$prompt_dev" ]; then
      exec 3<"$prompt_dev"
    else
      exec 3<&0
    fi
    if [ -z "$install_skill" ]; then
      if prompt_yn "Install the Gitslice Agent Skill for detected coding agents (gs skill install)?" y; then
        install_skill=1
      else
        install_skill=0
      fi
    fi
    if [ -z "$attach_conversation" ]; then
      attach_conversation="$(prompt_conversation_mode)"
    fi
    if [ -z "$install_runner" ]; then
      if prompt_yn "Install and start the local Gitslice runner service (gs runner install)?" n; then
        install_runner=1
      else
        install_runner=0
      fi
    fi
    exec 3<&-
  fi

  if [ "$install_skill" = 1 ]; then
    "$bin" skill install || echo "warning: gs skill install failed; run it manually later." >&2
  fi
  if [ "$attach_conversation" = messages ] || [ "$attach_conversation" = full ]; then
    if "$bin" config set attach_conversation true >/dev/null 2>&1 && "$bin" config set conversation_mode "$attach_conversation" >/dev/null 2>&1; then
      echo "Enabled scoped agent conversation attachment (mode: $attach_conversation; change anytime with 'gs config set conversation_mode messages|full' or 'gs config set attach_conversation false')."
    else
      echo "warning: could not enable attach_conversation in gs config; run 'gs config set attach_conversation true && gs config set conversation_mode $attach_conversation' manually later." >&2
    fi
  fi
  if [ "$install_runner" = 1 ]; then
    "$bin" runner install || echo "warning: gs runner install failed; run 'gs runner install' (or 'gs runner start') manually later." >&2
  fi

  conv_enabled=0
  if [ "$attach_conversation" = messages ] || [ "$attach_conversation" = full ]; then
    conv_enabled=1
  fi

  if [ "$prompted" = 0 ] && { [ "$install_skill" != 1 ] || [ "$conv_enabled" != 1 ] || [ "$install_runner" != 1 ]; }; then
    echo "Optional setup (agents: ask the user whether to run these):"
    if [ "$install_skill" != 1 ]; then
      echo "  - Install Agent Skill: gs skill install  (or https://gitslice.io/SKILL.md)"
    fi
    if [ "$conv_enabled" != 1 ]; then
      echo "  - Attach scoped agent conversations: gs config set attach_conversation true && gs config set conversation_mode messages"
    fi
    if [ "$install_runner" != 1 ]; then
      echo "  - Start local runner:  gs runner install  (or gs runner start; connects once signed in)"
    fi
  fi

  echo "Next (agents): gs onboard --email <owner-email> --slice <account/slice> --install-skill"
  echo "  or with invite: gs auth join <gsi_token>"
  echo "  or (humans):    gs auth login"
  if [ "$prompted" = 1 ] && [ "$install_skill" != 1 ]; then
    echo "Agent skill: gs skill install  (or https://gitslice.io/SKILL.md)"
  fi
  if [ "$prompted" = 1 ] && [ "$conv_enabled" != 1 ]; then
    echo "Agent conversations: gs config set attach_conversation true  (mode: messages or full)"
  fi
  if [ "$prompted" = 1 ] && [ "$install_runner" != 1 ]; then
    echo "Local runner: gs runner install  (or gs runner start)"
  fi
  echo "Later, gs upgrade installs newer releases; gs doctor checks your setup."
  echo "Shell completion: gs completion --help"
}

# Build and install gs with the Go toolchain, from the gitslice.io module.
from_source() {
  command -v go >/dev/null 2>&1 || fail "$1; install Go (https://go.dev/dl) to build gs from source, or download a build from $releases"
  echo "$1; building gs from source: go install $module@$version"
  mkdir -p "$install_dir"
  GOBIN="$install_dir" go install "$module@$version" || fail "go install $module@$version failed"
  bin="$install_dir/gs"
  [ -x "$bin" ] || bin="$install_dir/gs.exe"
  finish "$bin"
  exit 0
}

if [ "${GS_FROM_SOURCE:-}" = 1 ]; then
  from_source "GS_FROM_SOURCE=1"
fi

ext=tar.gz
exe=gs
case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  MINGW* | MSYS* | CYGWIN*) os=windows ext=zip exe=gs.exe ;;
  *) from_source "no prebuilt gs for $(uname -s)" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=amd64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) from_source "no prebuilt gs for $(uname -m) CPUs" ;;
esac

if [ -n "${GS_DOWNLOAD_BASE:-}" ]; then
  base="${GS_DOWNLOAD_BASE%/}"
  case "$base" in
    https://* | http://*) ;;
    *) fail "invalid GS_DOWNLOAD_BASE '$GS_DOWNLOAD_BASE' (expected https:// or http:// URL)" ;;
  esac
elif [ "$version" = latest ]; then
  base="$releases/latest/download"
else
  base="$releases/download/$version"
fi
asset="gs_${os}_${arch}.${ext}"

if command -v curl >/dev/null 2>&1; then
  fetch() {
    case "$1" in
      https://*) curl --proto '=https' --tlsv1.2 -fsSL -o "$2" -- "$1" ;;
      http://*) curl --proto '=http,https' -fsSL -o "$2" -- "$1" ;;
      *) fail "unsupported download URL scheme: $1" ;;
    esac
  }
elif command -v wget >/dev/null 2>&1; then
  wget_help="$(wget --help 2>&1 || true)"
  wget_https_only=""
  wget_tls12=""
  case "$wget_help" in
    *--https-only*) wget_https_only="--https-only" ;;
  esac
  case "$wget_help" in
    *--secure-protocol*) wget_tls12="--secure-protocol=TLSv1_2" ;;
  esac
  fetch() {
    url="$1"
    out="$2"
    case "$url" in
      https://*)
        set -- -q -O "$out"
        if [ -n "$wget_tls12" ]; then
          set -- "$wget_tls12" "$@"
        fi
        if [ -n "$wget_https_only" ]; then
          set -- "$wget_https_only" "$@"
        fi
        wget "$@" -- "$url"
        ;;
      http://*)
        wget -q -O "$out" -- "$url"
        ;;
      *)
        fail "unsupported download URL scheme: $url"
        ;;
    esac
  }
else
  fail "curl or wget is required"
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM

echo "Downloading $asset ($version)..."
fetch "$base/$asset" "$tmp/$asset" || from_source "download failed: $base/$asset"
fetch "$base/checksums.txt" "$tmp/checksums.txt" || fail "download failed: $base/checksums.txt"

expected="$(awk -v f="$asset" '
  {
    sub(/\r$/, "")
    if (NF == 2 && ($2 == f || $2 == "*" f)) {
      print $1
    }
  }
' "$tmp/checksums.txt")"
[ -n "$expected" ] || fail "no checksum for $asset"
is_valid_sha256 "$expected" || fail "invalid checksum for $asset"
expected="$(printf '%s' "$expected" | tr '[:upper:]' '[:lower:]')"
if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "$tmp/$asset" | awk '{ print $1 }')"
else
  actual="$(shasum -a 256 "$tmp/$asset" | awk '{ print $1 }')"
fi
is_valid_sha256 "$actual" || fail "could not compute SHA-256 for $asset"
actual="$(printf '%s' "$actual" | tr '[:upper:]' '[:lower:]')"
[ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"

if [ "$ext" = zip ]; then
  command -v unzip >/dev/null 2>&1 || fail "unzip is required to install the Windows build"
  unzip -q -o "$tmp/$asset" -d "$tmp"
else
  tar -C "$tmp" -xzf "$tmp/$asset"
fi
mkdir -p "$install_dir"
install -m 0755 "$tmp/$exe" "$install_dir/$exe" 2>/dev/null || { cp "$tmp/$exe" "$install_dir/$exe" && chmod 0755 "$install_dir/$exe"; }

finish "$install_dir/$exe"
