#!/usr/bin/env bash
# Builds public/engine/qsp-<ver>.wasm (libqsp + Oniguruma + shim) with wasi-sdk.
# WASI_SDK=.. ONIG_SRC=.. QSP_SRC_595=<qsp @ 5.9.5> QSP_SRC_596=<qsp master> ./build.sh [595|596|all]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${WASI_SDK:?}"; : "${ONIG_SRC:?}"
WHICH="${1:-all}"
if [ "$WHICH" = all ]; then "$0" 595 && "$0" 596; exit $?; fi
if [ "$WHICH" = 595 ]; then QSP_SRC="${QSP_SRC_595:?}"; VER=5.9.5; MIN=5.9.4; XDEF=-DQW_595; else QSP_SRC="${QSP_SRC_596:?}"; VER=5.9.6; MIN=5.9.6; XDEF=; fi
OUT="$HERE/../public/engine"; B="$HERE/.build-$WHICH"; rm -rf "$B"; mkdir -p "$OUT" "$B/inc"
CC="$WASI_SDK/bin/clang"
printf '#ifndef QSP_CONFIG_H\n#define QSP_CONFIG_H\n#define QSP_VER_STR "%s"\n#define QSP_GAMEMINVER_STR "%s"\n#endif\n' "$VER" "$MIN" > "$B/inc/qsp_config.h"
cp "$HERE/qsp_export.h" "$B/inc/"
cat > "$B/inc/config.h" <<'CFG'
#define HAVE_STDINT_H 1
#define HAVE_INTTYPES_H 1
#define HAVE_STDLIB_H 1
#define HAVE_STRING_H 1
#define HAVE_SYS_TYPES_H 1
#define SIZEOF_INT 4
#define SIZEOF_LONG 4
#define SIZEOF_LONG_LONG 8
#define SIZEOF_VOIDP 4
#define SIZEOF_SHORT 2
#define STDC_HEADERS 1
CFG
QSPC=("$QSP_SRC"/qsp/*.c "$QSP_SRC"/qsp/bindings/default/*.c)
QSPC=($(printf '%s\n' "${QSPC[@]}" | grep -v memwatch))
ONIGC=($(ls "$ONIG_SRC"/src/*.c | grep -vE 'mktable|regposix|regposerr|reggnu|onig_init|_data\.c|_data_posix\.c'))
$CC --target=wasm32-wasip1 -O2 -fno-exceptions -D_UNICODE -DNDEBUG $XDEF -std=gnu11 -Wno-everything \
  -I"$B/inc" -I"$QSP_SRC/qsp/bindings" -I"$QSP_SRC/qsp/bindings/default" -I"$ONIG_SRC/src" -I"$HERE" \
  "${QSPC[@]}" "${ONIGC[@]}" "$HERE/qspweb.c" -mexec-model=reactor \
  -Wl,--export=malloc -Wl,--export=free -Wl,--export=_initialize \
  -Wl,-z,stack-size=8388608 -Wl,--initial-memory=33554432 -Wl,--max-memory=1073741824 -Wl,--gc-sections -Wl,--strip-all \
  -o "$OUT/qsp-$VER.wasm"
ls -la "$OUT/qsp-$VER.wasm"
