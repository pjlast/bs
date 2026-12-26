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
  ./tools/corpora.sh status                          Show local availability & commit SHAs of pinned corpora
  ./tools/corpora.sh fetch [--full]                  Fetch default pinned corpora (`three-src`, `acorn`, `express`; `--full` adds `three-full`)
  ./tools/corpora.sh path <name>                     Print resolved directory path for `three-src`, `three-full`, `acorn`, or `express`
  ./tools/corpora.sh check [--quick] [--bin <path>]  Run `bs check` against corpora and enforce precision & wall-clock ratchets
  ./tools/corpora.sh clean                           Remove `.cache/corpora`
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

now_ms() {
  local ts
  ts="$(date +%s%3N 2>/dev/null || true)"
  if [[ "$ts" =~ ^[0-9]+$ ]]; then
    printf '%s\n' "$ts"
  else
    python3 -c 'import time; print(int(time.time() * 1000))'
  fi
}

resolve_check_target() {
  local name="$1"
  case "$name" in
    three-js)
      if [[ -d "$CORPUS_DIR/three-full/src" ]]; then
        printf '%s\n' "$CORPUS_DIR/three-full/src"
        return 0
      fi
      local base
      if base="$(resolve_three_src 2>/dev/null)"; then
        printf '%s\n' "$base/src"
        return 0
      fi
      return 1
      ;;
    acorn)          printf '%s\n' "$CORPUS_DIR/acorn/acorn/src" ;;
    express)        printf '%s\n' "$CORPUS_DIR/express/lib" ;;
    koa)            printf '%s\n' "$CORPUS_DIR/koa/lib" ;;
    commander)      printf '%s\n' "$CORPUS_DIR/commander/lib" ;;
    chartjs)        printf '%s\n' "$CORPUS_DIR/chartjs/src" ;;
    axios)          printf '%s\n' "$CORPUS_DIR/axios/lib" ;;
    undici)         printf '%s\n' "$CORPUS_DIR/undici/lib" ;;
    jquery)         printf '%s\n' "$CORPUS_DIR/jquery/src" ;;
    dayjs)          printf '%s\n' "$CORPUS_DIR/dayjs/src" ;;
    fastify)        printf '%s\n' "$CORPUS_DIR/fastify/lib" ;;
    marked)         printf '%s\n' "$CORPUS_DIR/marked/bin" ;;
    lodash)         printf '%s\n' "$CORPUS_DIR/lodash/lodash.js" ;;
    eslint)         printf '%s\n' "$CORPUS_DIR/eslint/lib" ;;
    moment)         printf '%s\n' "$CORPUS_DIR/moment/src" ;;
    prettier)       printf '%s\n' "$CORPUS_DIR/prettier/src" ;;
    three-examples) printf '%s\n' "$CORPUS_DIR/three-full/examples" ;;
    webpack)        printf '%s\n' "$CORPUS_DIR/webpack/lib" ;;
    *)
      echo "error: unknown check corpus '$name'" >&2
      return 2
      ;;
  esac
}

cmd_check() {
  local quick=0
  local bs_bin="${BS_BIN:-"$ROOT_DIR/bs"}"

  while (( $# > 0 )); do
    case "$1" in
      --quick|--quick-corpora)
        quick=1
        shift
        ;;
      --bin)
        if (( $# < 2 )) || [[ -z "$2" ]]; then
          echo "error: '--bin' requires a path" >&2
          exit 2
        fi
        bs_bin="$2"
        shift 2
        ;;
      --bin=*)
        bs_bin="${1#--bin=}"
        if [[ -z "$bs_bin" ]]; then
          echo "error: '--bin=' requires a path" >&2
          exit 2
        fi
        shift
        ;;
      *)
        echo "error: unknown option '$1' for 'check'" >&2
        usage >&2
        exit 2
        ;;
    esac
  done

  if [[ ! -x "$bs_bin" ]]; then
    echo "building bs release binary at $ROOT_DIR/bs..."
    (cd "$ROOT_DIR" && PATH="$HOME/.blood/bin:$PATH" blood build --release app/bs -o "$ROOT_DIR/bs")
    bs_bin="$ROOT_DIR/bs"
  fi

  local -a specs=(
    # name|required|quick|max_non_jsdoc|max_total|max_wall_ms
    "acorn|1|1|0|0|450"
    "express|1|1|0|2|1200"
    "koa|0|1|0|4|250"
    "commander|0|1|0|1|400"
    "chartjs|0|1|0|12|1200"
    "axios|0|1|0|16|3500"
    "undici|0|1|0|15|3000"
    "jquery|0|0|0|0|3500"
    "dayjs|0|1|0|0|2200"
    "fastify|0|0|4|4|1200"
    "marked|0|0|0|0|400"
    "lodash|0|0|1|60|3200"
    "eslint|0|1|5|120|4500"
    "moment|0|0|0|0|3800"
    "prettier|0|0|0|12|6800"
    "three-js|1|1|0|89|11500"
    "three-examples|0|0|14|67|12500"
    "webpack|0|0|17|246|72000"
  )

  printf '%-16s | %-18s | %-18s | %-18s | %-18s | %s\n' \
    "CORPUS" "STATUS" "NON_JSDOC (<=MAX)" "TOTAL_ERR (<=MAX)" "WALL_MS (<=MAX)" "WARNINGS"
  printf '%s\n' \
    "-----------------+--------------------+--------------------+--------------------+--------------------+---------"

  local total_start total_end total_elapsed
  local failures=0
  local checked=0
  local skipped=0
  local missing_required=0
  local tmp_out
  tmp_out="$(mktemp)"
  trap 'rm -f "'"$tmp_out"'"' EXIT

  total_start="$(now_ms)"

  local spec name is_req is_quick max_nj max_tot max_ms target_path
  for spec in "${specs[@]}"; do
    IFS='|' read -r name is_req is_quick max_nj max_tot max_ms <<< "$spec"
    if (( quick == 1 && is_quick == 0 )); then
      continue
    fi

    if ! target_path="$(resolve_check_target "$name" 2>/dev/null)" || [[ ! -e "$target_path" ]]; then
      if (( is_req == 1 )); then
        printf '%-16s | %-18s | %-18s | %-18s | %-18s | %s\n' \
          "$name" "MISSING (required)" "-" "-" "-" "-"
        echo "error: required corpus '$name' is missing; run ./tools/corpora.sh fetch" >&2
        missing_required=1
      else
        printf '%-16s | %-18s | %-18s | %-18s | %-18s | %s\n' \
          "$name" "SKIP (not cached)" "-" "-" "-" "-"
        skipped=$((skipped + 1))
      fi
      continue
    fi

    checked=$((checked + 1))
    local start_ms end_ms wall_ms rc total_errors non_jsdoc_errors warnings
    local trapped=0
    start_ms="$(now_ms)"
    rc=0
    "$bs_bin" check "$target_path" >"$tmp_out" 2>&1 || rc=$?
    end_ms="$(now_ms)"
    wall_ms=$((end_ms - start_ms))

    if (( rc >= 2 )) || grep -Eq '__blood_trap|Segmentation fault|SIGSEGV|SIGABRT' "$tmp_out"; then
      trapped=1
    fi

    read -r total_errors non_jsdoc_errors warnings < <(
      awk '
        /^error(\[|:)/ {
          tot++
          if (!/^error\[jsdoc_/) nj++
        }
        /^warning\[/ { warn++ }
        END { printf "%d %d %d\n", tot+0, nj+0, warn+0 }
      ' "$tmp_out"
    )

    local -a reasons=()
    local status="PASS"
    if (( trapped == 1 )); then
      status="FAIL (trap/exit $rc)"
      reasons+=("trap/exit=$rc")
    else
      if (( non_jsdoc_errors > max_nj )); then
        reasons+=("non_jsdoc=$non_jsdoc_errors>$max_nj")
      fi
      if (( total_errors > max_tot )); then
        reasons+=("total_err=$total_errors>$max_tot")
      fi
      if (( wall_ms > max_ms )); then
        reasons+=("wall_ms=$wall_ms>$max_ms")
      fi
      if (( ${#reasons[@]} > 0 )); then
        status="FAIL"
      fi
    fi

    printf '%-16s | %-18s | %-18s | %-18s | %-18s | %s\n' \
      "$name" \
      "$status" \
      "${non_jsdoc_errors} (<=${max_nj})" \
      "${total_errors} (<=${max_tot})" \
      "${wall_ms} (<=${max_ms})" \
      "$warnings"

    if [[ "$status" != "PASS" ]]; then
      failures=$((failures + 1))
      echo "  -> ratchet failed for $name: ${reasons[*]}" >&2
    fi
  done

  total_end="$(now_ms)"
  total_elapsed=$((total_end - total_start))
  printf '\nSummary: checked=%d skipped=%d failed=%d elapsed=%dms (bin=%s)\n' \
    "$checked" "$skipped" "$failures" "$total_elapsed" "$bs_bin"

  if (( missing_required == 1 )); then
    exit 2
  fi
  if (( failures > 0 )); then
    exit 1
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
    check)
      shift || true
      cmd_check "$@"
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
