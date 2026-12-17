#!/usr/bin/env sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
ENGINE_DIR="$ROOT/vendor/stockfish"
JS_NAME='stockfish-19-lite-single.js'
WASM_NAME='stockfish-19-lite-single.wasm'
JS_PATH="$ENGINE_DIR/$JS_NAME"
WASM_PATH="$ENGINE_DIR/$WASM_NAME"
mkdir -p "$ENGINE_DIR"

valid_files() {
  [ -f "$JS_PATH" ] && [ -f "$WASM_PATH" ] || return 1
  js_size=$(wc -c < "$JS_PATH" | tr -d ' ')
  wasm_size=$(wc -c < "$WASM_PATH" | tr -d ' ')
  [ "$js_size" -eq 28360 ] && [ "$wasm_size" -eq 1845971 ] || return 1
  magic=$(od -An -tx1 -N4 "$WASM_PATH" | tr -d ' \n')
  [ "$magic" = '0061736d' ]
}

if valid_files; then
  echo 'Stockfish 19 WASM local já está instalado.'
  exit 0
fi

if ! command -v curl >/dev/null 2>&1; then
  echo 'curl não encontrado. Instale curl para baixar o Stockfish.' >&2
  exit 1
fi

for base in \
  'https://unpkg.com/stockfish@19.0.2/bin/' \
  'https://cdn.jsdelivr.net/npm/stockfish@19.0.2/bin/' \
  'https://github.com/nmrugg/stockfish.js/releases/download/v19.0.2/'; do
  js_tmp="$JS_PATH.download"
  wasm_tmp="$WASM_PATH.download"
  rm -f "$js_tmp" "$wasm_tmp"
  echo "Baixando Stockfish 19 de $base"
  if curl -fLsS --retry 1 --connect-timeout 15 --max-time 120 "$base$JS_NAME" -o "$js_tmp" \
    && curl -fLsS --retry 1 --connect-timeout 15 --max-time 180 "$base$WASM_NAME" -o "$wasm_tmp"; then
    js_size=$(wc -c < "$js_tmp" | tr -d ' ')
    wasm_size=$(wc -c < "$wasm_tmp" | tr -d ' ')
    magic=$(od -An -tx1 -N4 "$wasm_tmp" | tr -d ' \n')
    if [ "$js_size" -eq 28360 ] && [ "$wasm_size" -eq 1845971 ] && [ "$magic" = '0061736d' ]; then
      mv "$js_tmp" "$JS_PATH"
      mv "$wasm_tmp" "$WASM_PATH"
      echo "Stockfish instalado: $js_size bytes de JavaScript e $wasm_size bytes de WASM."
      exit 0
    fi
    echo 'Os arquivos baixados não passaram na validação.' >&2
  fi
  rm -f "$js_tmp" "$wasm_tmp"
done

echo 'Não foi possível instalar o Stockfish 19. Verifique a conexão ou o firewall.' >&2
exit 1
