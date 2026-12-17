#!/bin/zsh
set -eu
cd "$(dirname "$0")"
if [[ -f portal.mjs && -f ../package.json ]]; then
  cd ..
elif [[ -f app/scripts/portal.mjs ]]; then
  cd app
elif [[ -f 银行卡管理/scripts/portal.mjs ]]; then
  cd 银行卡管理
elif [[ ! -f scripts/portal.mjs ]]; then
  printf '%s\n' '找不到 Orbit 项目，请把启动文件放在项目目录或其上一级。'
  exit 1
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
has_node() {
  command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>20||a===20&&b>=11 ? 0 : 1)'
}
if ! has_node; then
  for binary in "$HOME"/.nvm/versions/node/*/bin/node(NOn); do
    export PATH="$(dirname "$binary"):$PATH"
    if has_node; then break; fi
  done
fi
if ! has_node; then
  printf '%s\n' '需要 Node.js 20.11 或更高版本。'
  exit 1
fi
exec node scripts/portal.mjs --detach --open "$@"
