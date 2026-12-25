#!/usr/bin/env bash
# Builds the static GitHub Pages interactive tutorial bundle in `site/`:
#   1. Compiles `pkg/wasm` to `site/wasm/bs.wasm` (`wasm32-unknown-unknown --emit cdylib`).
#   2. Vendors CodeMirror 6 into `site/vendor/codemirror.js` (if missing or `--refresh-vendor`).
#   3. Generates `site/data/curriculum.js` from all 36 `corpus/` chapters.
#   4. Verifies all 36 chapters and 64 presets through `site/wasm/bs.wasm` in Node.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.blood/bin:$PATH"

REFRESH_VENDOR=0
for arg in "$@"; do
  case "$arg" in
    --refresh-vendor) REFRESH_VENDOR=1 ;;
    *)
      echo "usage: $0 [--refresh-vendor]" >&2
      exit 1
      ;;
  esac
done

mkdir -p site/wasm site/vendor site/data

echo "==> Building pkg/wasm -> site/wasm/bs.wasm (wasm32-unknown-unknown --release)"
blood build wasm --release --target wasm32-unknown-unknown --emit cdylib -o site/wasm/bs.wasm
ls -lh site/wasm/bs.wasm

if [[ ! -s site/vendor/codemirror.js || "$REFRESH_VENDOR" -eq 1 ]]; then
  echo "==> Bundling self-contained CodeMirror 6 -> site/vendor/codemirror.js"
  TMP_CM="$(mktemp -d /tmp/bs-cm6.XXXXXX)"
  trap 'rm -rf "$TMP_CM"' EXIT
  cat > "$TMP_CM/package.json" <<'EOF'
{
  "name": "bs-cm6-vendor",
  "private": true,
  "type": "module",
  "dependencies": {
    "@codemirror/autocomplete": "^6.18.0",
    "@codemirror/commands": "^6.7.0",
    "@codemirror/lang-html": "^6.4.9",
    "@codemirror/lang-javascript": "^6.2.2",
    "@codemirror/language": "^6.10.6",
    "@codemirror/state": "^6.5.0",
    "@codemirror/view": "^6.35.0",
    "@lezer/highlight": "^1.2.1",
    "esbuild": "^0.25.0"
  }
}
EOF
  cat > "$TMP_CM/entry.js" <<'EOF'
export {
  EditorState,
  StateField,
  StateEffect,
  Compartment,
  RangeSetBuilder,
  Prec,
} from "@codemirror/state";
export {
  EditorView,
  Decoration,
  WidgetType,
  ViewPlugin,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  hoverTooltip,
} from "@codemirror/view";
export {
  history,
  defaultKeymap,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
export {
  syntaxHighlighting,
  HighlightStyle,
  defaultHighlightStyle,
  bracketMatching,
  indentOnInput,
  foldGutter,
  foldKeymap,
} from "@codemirror/language";
export {
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
export { javascript } from "@codemirror/lang-javascript";
export { html } from "@codemirror/lang-html";
export { tags } from "@lezer/highlight";
EOF
  (
    cd "$TMP_CM"
    npm install --no-audit --no-fund --silent
    ./node_modules/.bin/esbuild entry.js \
      --bundle \
      --format=esm \
      --minify \
      --banner:js="/* CodeMirror 6 bundle (MIT License - Marijn Haverbeke & contributors) */" \
      --outfile=codemirror.js
  )
  cp "$TMP_CM/codemirror.js" site/vendor/codemirror.js
fi

echo "==> Generating site/data/curriculum.js from corpus/01_*..36_*"
python3 tools/build_site.py

echo "==> Verifying all 36 chapters and 64 presets through site/wasm/bs.wasm"
node tools/verify_site_wasm.mjs

echo "==> Ready! Serve locally with: python3 -m http.server -d site 8080"
