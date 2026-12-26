#!/bin/sh
set -eu
umask 077
unset NODE_OPTIONS NODE_PATH NODE_V8_COVERAGE NODE_COMPILE_CACHE NODE_EXTRA_CA_CERTS NODE_USE_ENV_PROXY NODE_REDIRECT_WARNINGS NODE_DEBUG
export NODE_DISABLE_COMPILE_CACHE=1
root=$(CDPATH='' cd -P "$(dirname "$0")" && pwd)
if [ -x "$root/runtime/node" ]; then
  node="$root/runtime/node"
else
  node=$(command -v node) || { echo "Provide an approved local Node.js 24 runtime" >&2; exit 1; }
fi
cd "$root"
exec "$node" --no-addons "$root/src/cli.ts" "$@"
