#!/bin/sh
# Turns pairs.c into the file the browser runs.
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -nostdlib -Wall -Wl,--no-entry -Wl,--export=__heap_base -Wl,-z,stack-size=16384 -o ../assets/js/wb/pairs.wasm pairs.c
