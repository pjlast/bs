#!/usr/bin/env bash
# Manage pinned, reproducible real-world JavaScript & HTML benchmark/test corpora.
# Stores checkouts in gitignored `.cache/corpora` (or `$BS_CORPUS_DIR`) and
# automatically reuses `/tmp/three.js` when it matches our pinned commit SHA.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CORPUS_DIR="${BS_CORPUS_DIR:-"$ROOT_DIR/.cache/corpora"}"

THREE_REPO="https://github.com/mrdoob/three.js.git"
THREE_SHA="050286de156c9fefaa89d3cc578ec6f81af8d22c"

ACORN_REPO="https://github.com/acornjs/acorn.git"
ACORN_SHA="4d4ed27f90168e110b5e505c842e7f5efb774c93"

EXPRESS_REPO="https://github.com/expressjs/express.git"
EXPRESS_SHA="1faf228935aa0a13111f92c28ee795be64ce3f0f"

usage() {
  cat <<'EOF'
Usage:
  ./tools/corpora.sh status            Show local availability & commit SHAs of pinned corpora
  ./tools/corpora.sh fetch [--full]    Fetch default pinned corpora (`three-src`, `acorn`, `express`; `--full` adds `three-full`)
  ./tools/corpora.sh path <name>       Print resolved directory path for `three-src`, `three-full`, `acorn`, or `express`
  ./tools/corpora.sh clean             Remove `.cache/corpora`
EOF
}

git_head() {
  local dir="$1"
  git -C "$dir" rev-parse HEAD 2>/dev/null || true
}

resolve_three_src() {
  if [[ -d "$CORPUS_DIR/three-src/src" ]] && [[ "$(git_head "$CORPUS_DIR/three-src")" == "$THREE_SHA" ]]; then
    printf '%s\n' "$CORPUS_DIR/three-src"
    return 0
  fi
  if [[ -d "/tmp/three.js/src" ]] && [[ "$(git_head "/tmp/three.js")" == "$THREE_SHA" ]]; then
    printf '%s\n' "/tmp/three.js"
    return 0
  fi
  return 1
}

resolve_corpus_path() {
  local name="$1"
  case "$name" in
    three-src)
      resolve_three_src
      ;;
    three-full)
      [[ -d "$CORPUS_DIR/three-full/examples" ]] && [[ "$(git_head "$CORPUS_DIR/three-full")" == "$THREE_SHA" ]] && printf '%s\n' "$CORPUS_DIR/three-full"
      ;;
    acorn)
      [[ -d "$CORPUS_DIR/acorn/acorn/src" ]] && [[ "$(git_head "$CORPUS_DIR/acorn")" == "$ACORN_SHA" ]] && printf '%s\n' "$CORPUS_DIR/acorn"
      ;;
    express)
      [[ -d "$CORPUS_DIR/express/lib" ]] && [[ "$(git_head "$CORPUS_DIR/express")" == "$EXPRESS_SHA" ]] && printf '%s\n' "$CORPUS_DIR/express"
      ;;
    *)
      echo "error: unknown corpus '$name' (expected three-src, three-full, acorn, or express)" >&2
      return 2
      ;;
  esac
}

fetch_sparse_sha() {
  local dest="$1"
  local repo="$2"
  local sha="$3"
  shift 3
  local sparse_paths=("$@")

  if [[ -d "$dest/.git" ]] && [[ "$(git_head "$dest")" == "$sha" ]]; then
    echo "ok: $(basename "$dest") already at $sha"
    return 0
  fi

  rm -rf "$dest"
  mkdir -p "$dest"
  git -C "$dest" init -q
  git -C "$dest" remote add origin "$repo"
  if (( ${#sparse_paths[@]} > 0 )); then
    git -C "$dest" sparse-checkout init --cone
    git -C "$dest" sparse-checkout set "${sparse_paths[@]}"
  fi
  echo "fetching $(basename "$dest") @ ${sha:0:10}..."
  git -C "$dest" fetch --depth 1 origin "$sha"
  git -C "$dest" checkout -q FETCH_HEAD
}

cmd_status() {
  printf '%-14s %-12s %-12s %s\n' "CORPUS" "STATUS" "PINNED" "LOCATION"
  for name in three-src three-full acorn express; do
    local expected=""
    case "$name" in
      three-src|three-full) expected="${THREE_SHA:0:10}" ;;
      acorn) expected="${ACORN_SHA:0:10}" ;;
      express) expected="${EXPRESS_SHA:0:10}" ;;
    esac
    if loc="$(resolve_corpus_path "$name" 2>/dev/null)"; then
      printf '%-14s %-12s %-12s %s\n' "$name" "ready" "$expected" "$loc"
    elif [[ "$name" == "three-full" ]]; then
      printf '%-14s %-12s %-12s %s\n' "$name" "missing" "$expected" "(run ./tools/corpora.sh fetch --full)"
    else
      printf '%-14s %-12s %-12s %s\n' "$name" "missing" "$expected" "(run ./tools/corpora.sh fetch)"
    fi
  done
}

cmd_fetch() {
  local full=0
  if [[ "${1:-}" == "--full" ]]; then
    full=1
  fi
  mkdir -p "$CORPUS_DIR"

  if loc="$(resolve_three_src 2>/dev/null)"; then
    echo "ok: three-src ready at $loc ($THREE_SHA)"
  else
    fetch_sparse_sha "$CORPUS_DIR/three-src" "$THREE_REPO" "$THREE_SHA" src
  fi

  fetch_sparse_sha "$CORPUS_DIR/acorn" "$ACORN_REPO" "$ACORN_SHA" acorn/src
  fetch_sparse_sha "$CORPUS_DIR/express" "$EXPRESS_REPO" "$EXPRESS_SHA" lib

  if (( full == 1 )); then
    fetch_sparse_sha "$CORPUS_DIR/three-full" "$THREE_REPO" "$THREE_SHA" src examples build
  fi
}

main() {
  local sub="${1:-status}"
  case "$sub" in
    status)
      cmd_status
      ;;
    fetch)
      shift || true
      cmd_fetch "${1:-}"
      ;;
    path)
      shift || true
      if [[ -z "${1:-}" ]]; then
        echo "error: 'path' requires a corpus name" >&2
        exit 2
      fi
      resolve_corpus_path "$1"
      ;;
    clean)
      rm -rf "$CORPUS_DIR"
      echo "removed $CORPUS_DIR"
      ;;
    -h|--help|help)
      usage
      ;;
    *)
      echo "error: unknown command '$sub'" >&2
      usage >&2
      exit 2
      ;;
  esac
}

main "$@"
