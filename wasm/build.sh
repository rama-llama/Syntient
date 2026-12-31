#!/bin/sh
# Turns the C files into the files the browser runs. All of them, or only the ones named: sh wasm/build.sh lab
cd "$(dirname "$0")" || exit 1
for f in ${@:-pairs model lab}; do
  clang --target=wasm32 -mbulk-memory -O3 -nostdlib -Wall -Wl,--no-entry -Wl,--export=__heap_base -Wl,-z,stack-size=16384 -o ../assets/js/wb/$f.wasm $f.c || exit 1
done
