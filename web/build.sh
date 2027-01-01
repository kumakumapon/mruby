#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
MRUBY_CONFIG=web rake
linked=build/web/linked
config=build/web/host-bin/mruby-config
mkdir -p "$linked"
# Use the target's ABI/exception settings for both the VM and the bridge.
link() {
  local name=$1
  local -a cflags ldflags libs
  shift
  read -ra cflags <<< "$("$config" --cflags)"
  read -ra ldflags <<< "$("$config" --ldflags)"
  read -ra libs <<< "$("$config" --libs)"
  emcc "${cflags[@]}" web/bridge.c "${ldflags[@]}" "${libs[@]}" \
    --no-entry -Os -g0 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=worker \
    -sEXPORTED_RUNTIME_METHODS=ccall -sSTACK_SIZE=2097152 \
    -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=67108864 \
    "$@" -o "$linked/$name.mjs"
  if [[ "$name" != debug ]]; then
    # Same ABI and linked gems, with a build-only main for method discovery.
    emcc "${cflags[@]}" web/bridge.c "${ldflags[@]}" "${libs[@]}" \
      -DWEB_API_INDEX -O1 -g0 -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=node -sSTACK_SIZE=2097152 \
      -o "build/web/$name-index.mjs"
  fi
}
compiler=mrbgems/mruby-compiler
link run -DWEB_STUDY -Ibuild/prism/include -I"$compiler/vendor/prism/include"
link debug -Wl,--wrap=mrb_keep_backtrace -DWEB_DEBUG -sJSPI -sJSPI_EXPORTS=run_ruby
# Pin the actual 4.0.0 release tree. Never mix headers or libraries between VMs.
release=831da26b9021de0369d17b71b5667e2941a1a32d
legacy=build/compare40
mkdir -p "$legacy"
git archive "$release" | tar -x -C "$legacy"
cp web/compare.rb "$legacy/build_config/web.rb"
(cd "$legacy" && MRUBY_CONFIG=web rake)
config=$legacy/build/web/host-bin/mruby-config
link legacy
# Only publish the names of gems linked by this build. The catalog determines
# which features to show, and exercises its examples against the actual VM.
ruby -rjson -e 'puts "export const activeGems = #{File.readlines(ARGV[0], chomp: true).to_json};"' \
  build/web/mrbgems/active_gems.txt > "$linked/gems.js"
sdk=$(dirname "$(command -v emcc)")
{
  for notice in LICENSE LEGAL web/uqr.LICENSE mrbgems/mruby-compiler/vendor/prism/LICENSE.md; do
    printf '\n=== mruby/%s ===\n\n' "$notice"
    cat "$notice"
  done
  for notice in LICENSE LEGAL; do
    printf '\n=== mruby 4.0.0/%s ===\n\n' "$notice"
    cat "$legacy/$notice"
  done
  for notice in LICENSE system/lib/libc/musl/COPYRIGHT system/lib/compiler-rt/LICENSE.TXT; do
    printf '\n=== Emscripten/%s ===\n\n' "$notice"
    cat "$sdk/$notice"
  done
} > "$linked/LICENSES.txt"
python3 web/package.py
