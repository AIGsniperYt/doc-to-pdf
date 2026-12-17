#!/usr/bin/env bash
# Fetch the pinned, compressed LibreOffice WebAssembly runtime.
# Usage: bash scripts/fetch-runtime.sh [site-root]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST_ROOT="${1:-$ROOT}"
OUT="$DEST_ROOT/bin"
BASE="https://github.com/eze-paz/libreoffice-wasm/releases/download/v0.2.0"

mkdir -p "$OUT"

fetch() {
  local name="$1"
  local expected="$2"
  curl --fail --location --retry 3 --silent --show-error \
    "$BASE/$name.gz" -o "$OUT/$name.gz"
  printf '%s  %s\n' "$expected" "$name.gz" | (cd "$OUT" && sha256sum --check --status -)
  # The cooperative pthread shim loads worker scripts with synchronous XHR.
  # Service workers cannot reliably intercept that path, so ship the verified
  # uncompressed file as well as the gzip source used by normal browser fetches.
  gzip --decompress --stdout "$OUT/$name.gz" > "$OUT/$name"
  test -s "$OUT/$name"
  echo "Verified $name.gz and assembled $name"
}

fetch "soffice.js" "edac977a054d0368bcb888dde14dd0316dd7b3239b893f1477996d8f44ea1fb6"
fetch "soffice.wasm" "e1c64d5c9b6064165c5db990f4ec7906c33808dab7e1e54a77e1f77d7f4b91d4"
fetch "soffice.data" "853808776c063a5a9d3268edeef8b935c2e8642cb1b39f69136b1c75f72876eb"
fetch "soffice.data.js.metadata" "3fd87295c32661396afe619810b604761520c1c56061f7a90d1690546c587c30"

echo "LibreOffice WebAssembly v0.2.0 is ready in $OUT"
