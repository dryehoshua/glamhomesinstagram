#!/bin/zsh
set -eu
cd -- "${0:A:h}"
if command -v node >/dev/null 2>&1; then
  glam_node="$(command -v node)"
elif [[ -x /Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node ]]; then
  glam_node=/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node
else
  print 'Se necesita Node.js 22 o posterior: https://nodejs.org/'
  exit 1
fi
if [[ -f .env ]]; then
  exec "$glam_node" --env-file=.env chat.mjs "$@"
else
  exec "$glam_node" chat.mjs "$@"
fi
