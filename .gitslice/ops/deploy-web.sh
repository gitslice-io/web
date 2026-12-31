#!/usr/bin/env bash
# Cloudflare runbook for //gitslice/web (.gitslice/workflows/deploy-web.yaml, rollback-web.yaml).
# Runs on @gitslice/prod-vm-runners with checkout: folder (cwd is //gitslice/web).
set -euo pipefail

op="${OP:?OP names the operation}"
account="02fa014ee5c259f9cb1e01cf224ae197"
export CLOUDFLARE_ACCOUNT_ID="$account" WRANGLER_SEND_METRICS=false CI=1
if [ -n "${GITSLICE_DEPLOY_CACHE_ROOT:-}" ]; then
  CACHE_ROOT="$GITSLICE_DEPLOY_CACHE_ROOT"
elif [ -d /var/lib/gitslice-deployer ] && { [ -w /var/lib/gitslice-deployer/.cache ] || [ -w /var/lib/gitslice-deployer ]; }; then
  CACHE_ROOT="/var/lib/gitslice-deployer/.cache/gitslice-deploy"
else
  CACHE_ROOT="${HOME:-/tmp}/.cache/gitslice-deploy"
fi
PNPM_VERSION="11.5.0"
export pnpm_config_store_dir="$CACHE_ROOT/pnpm-store"
export pnpm_config_verify_deps_before_run=false
mkdir -p "$pnpm_config_store_dir"
if command -v flock >/dev/null 2>&1; then
  exec 9>>"$CACHE_ROOT/.prune.lock"
  flock -s 9
fi

if ! command -v pnpm >/dev/null 2>&1; then
  pnpm_tool="$CACHE_ROOT/pnpm-tool-$PNPM_VERSION"
  if [ ! -x "$pnpm_tool/node_modules/.bin/pnpm" ]; then
    echo "[cache] installing pnpm@$PNPM_VERSION into $pnpm_tool"
    rm -rf "$pnpm_tool"
    mkdir -p "$pnpm_tool"
    npm --prefix "$pnpm_tool" install --no-audit --no-fund --loglevel=error "pnpm@$PNPM_VERSION"
  fi
  export PATH="$pnpm_tool/node_modules/.bin:$PATH"
fi

copy_tree() {
  local src="$1" dst="$2"
  local dst_parent src_dev dst_dev
  dst_parent="$(dirname "$dst")"
  mkdir -p "$dst_parent"
  rm -rf "$dst"
  src_dev="$(stat -c '%d' "$src" 2>/dev/null || stat -f '%d' "$src" 2>/dev/null || true)"
  dst_dev="$(stat -c '%d' "$dst_parent" 2>/dev/null || stat -f '%d' "$dst_parent" 2>/dev/null || true)"
  if [ -n "$src_dev" ] && [ "$src_dev" = "$dst_dev" ]; then
    if cp -al "$src" "$dst" 2>/dev/null; then
      return 0
    fi
    rm -rf "$dst"
  fi
  cp -a "$src" "$dst"
}

remove_tree() {
  local target="$1"
  [ -e "$target" ] || [ -L "$target" ] || return 0
  chmod -R u+w "$target" 2>/dev/null || true
  rm -rf "$target" 2>/dev/null || {
    echo "[cache] warning: could not remove $target (ignoring)" >&2
    return 0
  }
}

ensure_node_modules() {
  local lock_hash cache_nm tmp_nm old_cache
  lock_hash="$(cat pnpm-lock.yaml pnpm-workspace.yaml 2>/dev/null | sha256sum | awk '{print substr($1,1,16)}')"
  cache_nm="$CACHE_ROOT/nm-web-${lock_hash}"
  if [ -d "$cache_nm" ]; then
    if [ -f "$cache_nm/.modules.yaml" ]; then
      echo "[cache] node_modules hit (web/$lock_hash)"
      if copy_tree "$cache_nm" node_modules && [ -f node_modules/.modules.yaml ]; then
        return 0
      fi
      echo "[cache] node_modules restore failed (web/$lock_hash); rebuilding"
    else
      echo "[cache] node_modules invalid (web/$lock_hash); rebuilding"
    fi
    remove_tree "$cache_nm"
    rm -rf node_modules
  fi
  echo "[cache] node_modules miss (web/$lock_hash); running pnpm install"
  pnpm install --frozen-lockfile --prefer-offline
  tmp_nm="$CACHE_ROOT/.nm-web-${lock_hash}.$$"
  if copy_tree node_modules "$tmp_nm" && [ -f "$tmp_nm/.modules.yaml" ]; then
    if [ ! -d "$cache_nm" ]; then
      mv "$tmp_nm" "$cache_nm" || remove_tree "$tmp_nm"
    else
      remove_tree "$tmp_nm"
    fi
    while IFS= read -r old_cache; do
      [ -n "$old_cache" ] && remove_tree "$old_cache"
    done < <(ls -dt "$CACHE_ROOT"/nm-web-* 2>/dev/null | tail -n +3 || true)
  else
    remove_tree "$tmp_nm"
  fi
}

api() {
  local path="$1"
  shift
  curl -fsS --retry 3 --retry-all-errors -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
    -H 'Content-Type: application/json' "https://api.cloudflare.com/client/v4/accounts/$account/$path" "$@"
}
json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);console.log(eval(process.argv[1])??"")})' "$1"; }

case "$op" in
  deploy-web)
    ensure_node_modules
    set -a
    . "./build.production.vars"
    set +a
    # Vite client+SSR+Nitro exceeds 1536 MiB V8 heap; 2048 MiB fits under prod-vm's MemoryMax=2560M.
    export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=2048"
    pnpm run build 2>&1 | tail -25
    deploy_log="$(mktemp)"
    trap 'rm -f "${deploy_log:-}"' EXIT
    pnpm exec wrangler deploy --env production --message "gitslice workflow $op" 2>&1 | grep -v -i token | tee "$deploy_log" | tail -6
    deployed_version="$(grep 'Current Version ID:' "$deploy_log" | grep -Eo '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' | tail -n 1 || true)"
    rm -f "$deploy_log"
    if [ -z "$deployed_version" ]; then
      deployed_version="$(api workers/scripts/gitslice-web-production/deployments | json 'v.result.deployments[0]?.versions?.[0]?.version_id' || true)"
    fi
    echo "==> Deployed Worker Version ID: ${deployed_version:-<unknown>}"
    EXPECTED_BUILD_ID="$deployed_version" node scripts/post-deploy-smoke.mjs "https://gitslice.io"
    ;;

  rollback-web)
    version="${INPUT_VERSION:?input version is required}"
    [[ "$version" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || { echo "version must be a Worker version id" >&2; exit 1; }
    echo "recent deployments of gitslice-web-production:"
    api workers/scripts/gitslice-web-production/deployments | json 'v.result.deployments.slice(0, 5).map(d => d.created_on + "  " + d.versions.map(x => x.version_id + "@" + x.percentage + "%").join(" ")).join("\n")'
    api workers/scripts/gitslice-web-production/deployments -X POST \
      -d "{\"strategy\":\"percentage\",\"versions\":[{\"version_id\":\"$version\",\"percentage\":100}],\"annotations\":{\"workers/message\":\"gitslice workflow rollback-web\"}}" >/dev/null
    echo "gitslice-web-production serves version $version; the next deploy-web or push to main moves it back"
    EXPECTED_BUILD_ID="$version" node scripts/post-deploy-smoke.mjs "https://gitslice.io"
    ;;

  *)
    echo "not an operation: $op" >&2
    exit 1
    ;;
esac
