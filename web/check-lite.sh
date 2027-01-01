#!/usr/bin/env bash
# Optional gem footprint experiment. Never overwrite the production bundle.
set -euo pipefail
cd "$(dirname "$0")/.."
MRUBY_CONFIG=web-lite rake
dir=build/web-lite
config=$dir/host-bin/mruby-config
read -ra cflags <<< "$("$config" --cflags)"
read -ra ldflags <<< "$("$config" --ldflags)"
read -ra libs <<< "$("$config" --libs)"
emcc "${cflags[@]}" web/bridge.c "${ldflags[@]}" "${libs[@]}" \
  -DWEB_STUDY -Ibuild/prism/include -Imrbgems/mruby-compiler/vendor/prism/include \
  --no-entry -Os -g0 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=worker \
  -sEXPORTED_RUNTIME_METHODS=ccall -sSTACK_SIZE=2097152 \
  -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=67108864 -o "$dir/run.mjs"
wc -c build/web/linked/run.wasm "$dir/run.wasm"
comm -23 <(sort build/web/mrbgems/active_gems.txt) <(sort "$dir/mrbgems/active_gems.txt")
