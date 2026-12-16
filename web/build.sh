#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
MRUBY_CONFIG=web rake
linked=build/web/linked
config=build/web/host-bin/mruby-config
mkdir -p "$linked"
# Use the target's ABI/exception settings for both the VM and the bridge.
read -ra cflags <<< "$("$config" --cflags)"
read -ra ldflags <<< "$("$config" --ldflags)"
read -ra libs <<< "$("$config" --libs)"
link() {
  local name=$1
  shift
  emcc "${cflags[@]}" web/bridge.c "${ldflags[@]}" "${libs[@]}" \
    --no-entry -O2 -g0 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=worker \
    -sEXPORTED_RUNTIME_METHODS=ccall -sSTACK_SIZE=2097152 \
    -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=67108864 \
    "$@" -o "$linked/$name.mjs"
}
link run
link debug -Wl,--wrap=mrb_keep_backtrace -DWEB_DEBUG -sJSPI -sJSPI_EXPORTS=run_ruby
# Only publish the names of gems linked by this build. The catalog determines
# which features to show, and exercises its examples against the actual VM.
ruby -rjson -e 'puts "export const activeGems = #{File.readlines(ARGV[0], chomp: true).to_json};"' \
  build/web/mrbgems/active_gems.txt > "$linked/gems.js"
sdk=$(dirname "$(command -v emcc)")
{
  for notice in LICENSE LEGAL mrbgems/mruby-compiler/vendor/prism/LICENSE.md; do
    printf '\n=== mruby/%s ===\n\n' "$notice"
    cat "$notice"
  done
  for notice in LICENSE system/lib/libc/musl/COPYRIGHT system/lib/compiler-rt/LICENSE.TXT; do
    printf '\n=== Emscripten/%s ===\n\n' "$notice"
    cat "$sdk/$notice"
  done
} > "$linked/LICENSES.txt"
python3 web/package.py
