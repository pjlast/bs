#!/usr/bin/env bash
# Manage pinned, reproducible real-world JavaScript & HTML benchmark/test corpora,
# blind holdout repositories, and TC39 test262 conformance checkouts.
# Stores checkouts in gitignored `.cache/{corpora,holdout,test262}` (overridable via
# `$BS_CORPUS_DIR`, `$BS_HOLDOUT_DIR`, `$BS_TEST262_DIR`) and automatically reuses
# `/tmp/three.js` when it matches our pinned commit SHA.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CORPUS_DIR="${BS_CORPUS_DIR:-"$ROOT_DIR/.cache/corpora"}"
HOLDOUT_DIR="${BS_HOLDOUT_DIR:-"$ROOT_DIR/.cache/holdout"}"
TEST262_DIR="${BS_TEST262_DIR:-"$ROOT_DIR/.cache/test262"}"

THREE_REPO="https://github.com/mrdoob/three.js.git"
THREE_SHA="050286de156c9fefaa89d3cc578ec6f81af8d22c"

ACORN_REPO="https://github.com/acornjs/acorn.git"
ACORN_SHA="4d4ed27f90168e110b5e505c842e7f5efb774c93"

EXPRESS_REPO="https://github.com/expressjs/express.git"
EXPRESS_SHA="1faf228935aa0a13111f92c28ee795be64ce3f0f"

TEST262_REPO="https://github.com/tc39/test262.git"
TEST262_SHA="3bdf15a6e251c469fea90cc613486b84272785a7"

# Holdout repositories (10 untouched pure-JS repos for blind anti-overfitting checks).
# Note: `nanoevents` replaces `mitt` (whose `src/index.js` uses Flowtype syntax rather than standard JS).
SEMVER_REPO="https://github.com/npm/node-semver.git"
SEMVER_SHA="10745038c12c6f98e0079b3f28365f28bf74f8e2"

CHALK_REPO="https://github.com/chalk/chalk.git"
CHALK_SHA="96a79b9fd859b1d0b9e2d2a6ea53803262f22a7f"

WS_REPO="https://github.com/websockets/ws.git"
WS_SHA="3a8b9b9eda836eeaf96149b123d6fae52eec4bb0"

CHEERIO_REPO="https://github.com/cheeriojs/cheerio.git"
CHEERIO_SHA="e7c035fd3aedbe449e37d2b1c59fb619375a493a"

PLIMIT_REPO="https://github.com/sindresorhus/p-limit.git"
PLIMIT_SHA="a8a6fbec4e0e866d6d779b10889bb4f5567e70eb"

MINIMIST_REPO="https://github.com/minimistjs/minimist.git"
MINIMIST_SHA="ecfdaea23e7931c0d529c52b743c711c3278a8ce"

DOTENV_REPO="https://github.com/motdotla/dotenv.git"
DOTENV_SHA="4c5450405612e4368e0d46d44da01942cf22a707"

NANOEVENTS_REPO="https://github.com/ai/nanoevents.git"
NANOEVENTS_SHA="081aa8995d82321b8d5d4bb64f97d63cb04380d7"

KLEUR_REPO="https://github.com/lukeed/kleur.git"
KLEUR_SHA="fa3454483899ddab550d08c18c028e6db1aab0e5"

ACORN_WALK_REPO="https://github.com/acornjs/acorn.git"
ACORN_WALK_SHA="4d4ed27f90168e110b5e505c842e7f5efb774c93"

usage() {
  cat <<'EOF'
Usage:
  ./tools/corpora.sh status                                     Show local availability & commit SHAs of primary, holdout, and test262 checkouts
  ./tools/corpora.sh fetch [--full | --holdout | --test262]     Fetch pinned corpora (`--full` adds `three-full`; `--holdout` fetches 10 blind repos; `--test262` fetches TC39 test262)
  ./tools/corpora.sh path <name>                                Print resolved directory path for a primary corpus, holdout repo, or `test262`
  ./tools/corpora.sh check [--quick] [--holdout] [--bin <path>] Run `bs check --verify-invariants --stats` and enforce precision, wall-clock & epistemic ratchets
  ./tools/corpora.sh clean                                      Remove `.cache/corpora`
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
    test262)
      [[ -d "$TEST262_DIR/test" ]] && [[ "$(git_head "$TEST262_DIR")" == "$TEST262_SHA" ]] && printf '%s\n' "$TEST262_DIR"
      ;;
    semver)
      [[ -d "$HOLDOUT_DIR/semver/classes" ]] && [[ "$(git_head "$HOLDOUT_DIR/semver")" == "$SEMVER_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/semver"
      ;;
    chalk)
      [[ -d "$HOLDOUT_DIR/chalk/source" ]] && [[ "$(git_head "$HOLDOUT_DIR/chalk")" == "$CHALK_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/chalk"
      ;;
    ws)
      [[ -d "$HOLDOUT_DIR/ws/lib" ]] && [[ "$(git_head "$HOLDOUT_DIR/ws")" == "$WS_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/ws"
      ;;
    cheerio)
      [[ -d "$HOLDOUT_DIR/cheerio/lib" ]] && [[ "$(git_head "$HOLDOUT_DIR/cheerio")" == "$CHEERIO_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/cheerio"
      ;;
    p-limit)
      [[ -e "$HOLDOUT_DIR/p-limit/index.js" ]] && [[ "$(git_head "$HOLDOUT_DIR/p-limit")" == "$PLIMIT_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/p-limit"
      ;;
    minimist)
      [[ -e "$HOLDOUT_DIR/minimist/index.js" ]] && [[ "$(git_head "$HOLDOUT_DIR/minimist")" == "$MINIMIST_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/minimist"
      ;;
    dotenv)
      [[ -d "$HOLDOUT_DIR/dotenv/lib" ]] && [[ "$(git_head "$HOLDOUT_DIR/dotenv")" == "$DOTENV_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/dotenv"
      ;;
    nanoevents)
      [[ -e "$HOLDOUT_DIR/nanoevents/index.js" ]] && [[ "$(git_head "$HOLDOUT_DIR/nanoevents")" == "$NANOEVENTS_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/nanoevents"
      ;;
    kleur)
      [[ -e "$HOLDOUT_DIR/kleur/index.mjs" ]] && [[ "$(git_head "$HOLDOUT_DIR/kleur")" == "$KLEUR_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/kleur"
      ;;
    acorn-walk)
      [[ -d "$HOLDOUT_DIR/acorn-walk/acorn-walk/src" ]] && [[ "$(git_head "$HOLDOUT_DIR/acorn-walk")" == "$ACORN_WALK_SHA" ]] && printf '%s\n' "$HOLDOUT_DIR/acorn-walk"
      ;;
    *)
      echo "error: unknown corpus '$name'" >&2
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

  echo ""
  printf '%-14s %-12s %-12s %s\n' "HOLDOUT" "STATUS" "PINNED" "LOCATION"
  for name in semver chalk ws cheerio p-limit minimist dotenv nanoevents kleur acorn-walk; do
    local expected="" note=""
    case "$name" in
      semver)     expected="${SEMVER_SHA:0:10}" ;;
      chalk)      expected="${CHALK_SHA:0:10}" ;;
      ws)         expected="${WS_SHA:0:10}" ;;
      cheerio)    expected="${CHEERIO_SHA:0:10}" ;;
      p-limit)    expected="${PLIMIT_SHA:0:10}" ;;
      minimist)   expected="${MINIMIST_SHA:0:10}" ;;
      dotenv)     expected="${DOTENV_SHA:0:10}" ;;
      nanoevents) expected="${NANOEVENTS_SHA:0:10}"; note=" (replaces mitt: Flowtype syntax)" ;;
      kleur)      expected="${KLEUR_SHA:0:10}" ;;
      acorn-walk) expected="${ACORN_WALK_SHA:0:10}" ;;
    esac
    if loc="$(resolve_corpus_path "$name" 2>/dev/null)"; then
      printf '%-14s %-12s %-12s %s%s\n' "$name" "ready" "$expected" "$loc" "$note"
    else
      printf '%-14s %-12s %-12s %s%s\n' "$name" "missing" "$expected" "(run ./tools/corpora.sh fetch --holdout)" "$note"
    fi
  done

  echo ""
  printf '%-14s %-12s %-12s %s\n' "SUITE" "STATUS" "PINNED" "LOCATION"
  if loc="$(resolve_corpus_path test262 2>/dev/null)"; then
    printf '%-14s %-12s %-12s %s\n' "test262" "ready" "${TEST262_SHA:0:10}" "$loc"
  else
    printf '%-14s %-12s %-12s %s\n' "test262" "missing" "${TEST262_SHA:0:10}" "(run ./tools/corpora.sh fetch --test262)"
  fi
}

cmd_fetch() {
  local mode="${1:-default}"
  case "$mode" in
    ""|default)
      mkdir -p "$CORPUS_DIR"
      if loc="$(resolve_three_src 2>/dev/null)"; then
        echo "ok: three-src ready at $loc ($THREE_SHA)"
      else
        fetch_sparse_sha "$CORPUS_DIR/three-src" "$THREE_REPO" "$THREE_SHA" src
      fi
      fetch_sparse_sha "$CORPUS_DIR/acorn" "$ACORN_REPO" "$ACORN_SHA" acorn/src
      fetch_sparse_sha "$CORPUS_DIR/express" "$EXPRESS_REPO" "$EXPRESS_SHA" lib
      ;;
    --full)
      mkdir -p "$CORPUS_DIR"
      if loc="$(resolve_three_src 2>/dev/null)"; then
        echo "ok: three-src ready at $loc ($THREE_SHA)"
      else
        fetch_sparse_sha "$CORPUS_DIR/three-src" "$THREE_REPO" "$THREE_SHA" src
      fi
      fetch_sparse_sha "$CORPUS_DIR/acorn" "$ACORN_REPO" "$ACORN_SHA" acorn/src
      fetch_sparse_sha "$CORPUS_DIR/express" "$EXPRESS_REPO" "$EXPRESS_SHA" lib
      fetch_sparse_sha "$CORPUS_DIR/three-full" "$THREE_REPO" "$THREE_SHA" src examples build
      ;;
    --holdout)
      mkdir -p "$HOLDOUT_DIR"
      fetch_sparse_sha "$HOLDOUT_DIR/semver" "$SEMVER_REPO" "$SEMVER_SHA" classes functions ranges internal index.js preload.js
      fetch_sparse_sha "$HOLDOUT_DIR/chalk" "$CHALK_REPO" "$CHALK_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/ws" "$WS_REPO" "$WS_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/cheerio" "$CHEERIO_REPO" "$CHEERIO_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/p-limit" "$PLIMIT_REPO" "$PLIMIT_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/minimist" "$MINIMIST_REPO" "$MINIMIST_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/dotenv" "$DOTENV_REPO" "$DOTENV_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/nanoevents" "$NANOEVENTS_REPO" "$NANOEVENTS_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/kleur" "$KLEUR_REPO" "$KLEUR_SHA"
      fetch_sparse_sha "$HOLDOUT_DIR/acorn-walk" "$ACORN_WALK_REPO" "$ACORN_WALK_SHA" acorn-walk/src
      ;;
    --test262)
      mkdir -p "$TEST262_DIR"
      fetch_sparse_sha "$TEST262_DIR" "$TEST262_REPO" "$TEST262_SHA" test harness
      ;;
    *)
      echo "error: unknown option '$mode' for 'fetch' (expected --full, --holdout, or --test262)" >&2
      usage >&2
      exit 2
      ;;
  esac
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

# Populates global array `TARGET_PATHS` for a given primary or holdout corpus name.
resolve_check_targets() {
  local name="$1"
  TARGET_PATHS=()
  case "$name" in
    three-js)
      if [[ -d "$CORPUS_DIR/three-full/src" ]]; then
        TARGET_PATHS=("$CORPUS_DIR/three-full/src")
        return 0
      fi
      local base
      if base="$(resolve_three_src 2>/dev/null)"; then
        TARGET_PATHS=("$base/src")
        return 0
      fi
      return 1
      ;;
    acorn)          TARGET_PATHS=("$CORPUS_DIR/acorn/acorn/src") ;;
    express)        TARGET_PATHS=("$CORPUS_DIR/express/lib") ;;
    koa)            TARGET_PATHS=("$CORPUS_DIR/koa/lib") ;;
    commander)      TARGET_PATHS=("$CORPUS_DIR/commander/lib") ;;
    chartjs)        TARGET_PATHS=("$CORPUS_DIR/chartjs/src") ;;
    axios)          TARGET_PATHS=("$CORPUS_DIR/axios/lib") ;;
    undici)         TARGET_PATHS=("$CORPUS_DIR/undici/lib") ;;
    jquery)         TARGET_PATHS=("$CORPUS_DIR/jquery/src") ;;
    dayjs)          TARGET_PATHS=("$CORPUS_DIR/dayjs/src") ;;
    fastify)        TARGET_PATHS=("$CORPUS_DIR/fastify/lib") ;;
    marked)         TARGET_PATHS=("$CORPUS_DIR/marked/bin") ;;
    lodash)         TARGET_PATHS=("$CORPUS_DIR/lodash/lodash.js") ;;
    eslint)         TARGET_PATHS=("$CORPUS_DIR/eslint/lib") ;;
    moment)         TARGET_PATHS=("$CORPUS_DIR/moment/src") ;;
    prettier)       TARGET_PATHS=("$CORPUS_DIR/prettier/src") ;;
    three-examples) TARGET_PATHS=("$CORPUS_DIR/three-full/examples") ;;
    webpack)        TARGET_PATHS=("$CORPUS_DIR/webpack/lib") ;;
    # Holdout 10 corpora
    semver)
      TARGET_PATHS=(
        "$HOLDOUT_DIR/semver/classes"
        "$HOLDOUT_DIR/semver/functions"
        "$HOLDOUT_DIR/semver/ranges"
        "$HOLDOUT_DIR/semver/internal"
        "$HOLDOUT_DIR/semver/index.js"
        "$HOLDOUT_DIR/semver/preload.js"
      )
      ;;
    chalk)          TARGET_PATHS=("$HOLDOUT_DIR/chalk/source") ;;
    ws)             TARGET_PATHS=("$HOLDOUT_DIR/ws/lib") ;;
    cheerio)        TARGET_PATHS=("$HOLDOUT_DIR/cheerio/lib") ;;
    p-limit)        TARGET_PATHS=("$HOLDOUT_DIR/p-limit/index.js") ;;
    minimist)       TARGET_PATHS=("$HOLDOUT_DIR/minimist/index.js") ;;
    dotenv)         TARGET_PATHS=("$HOLDOUT_DIR/dotenv/lib") ;;
    nanoevents)     TARGET_PATHS=("$HOLDOUT_DIR/nanoevents/index.js") ;;
    kleur)          TARGET_PATHS=("$HOLDOUT_DIR/kleur/index.mjs") ;;
    acorn-walk)     TARGET_PATHS=("$HOLDOUT_DIR/acorn-walk/acorn-walk/src") ;;
    *)
      echo "error: unknown check corpus '$name'" >&2
      return 2
      ;;
  esac
}

cmd_check() {
  local quick=0
  local holdout=0
  local bs_bin="${BS_BIN:-"$ROOT_DIR/bs"}"

  while (( $# > 0 )); do
    case "$1" in
      --quick|--quick-corpora)
        quick=1
        shift
        ;;
      --holdout)
        holdout=1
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

  # Format: name|required|quick|max_non_jsdoc|max_total|max_wall_ms|max_unexplained_unknown|max_dynamic_pct
  local -a primary_specs=(
    "acorn|1|1|0|0|450|0|1.3"
    "express|1|1|0|2|1200|16|21.8"
    "koa|0|1|0|4|250|0|15.0"
    "commander|0|1|0|1|400|0|3.5"
    "chartjs|0|1|0|12|1200|6|8.8"
    "axios|0|1|0|16|3500|20|12.1"
    "undici|0|1|0|15|3000|79|7.3"
    "jquery|0|0|0|0|3500|70|20.3"
    "dayjs|0|1|0|0|2200|0|3.4"
    "fastify|0|0|4|4|1200|77|8.1"
    "marked|0|0|0|0|400|0|20.1"
    "lodash|0|0|1|60|3200|156|11.7"
    "eslint|0|1|5|120|4500|93|5.0"
    "moment|0|0|0|0|3800|75|13.9"
    "prettier|0|0|0|12|7500|75|6.4"
    "three-js|1|1|0|89|11500|202|10.9"
    "three-examples|0|0|14|67|12500|15711|30.5"
    "webpack|0|0|17|246|72000|59029|16.7"
  )

  # 10 blind pure-JS holdout repositories.
  # `ws` and `cheerio` enforce max_non_jsdoc=0 (cheerio allows 1 genuine css.js:88 JSDoc mismatch).
  local -a holdout_specs=(
    "semver|0|0|0|0|5000|0|1.8"
    "chalk|0|0|0|0|500|0|9.2"
    "ws|0|0|0|0|12500|60|7.1"
    "cheerio|0|0|0|1|1000|17|13.8"
    "p-limit|0|0|0|0|250|0|17.7"
    "minimist|0|0|0|0|8000|0|1.7"
    "dotenv|0|0|0|0|250|0|8.6"
    "nanoevents|0|0|0|0|250|0|0.3"
    "kleur|0|0|0|0|250|0|5.8"
    "acorn-walk|0|0|0|0|250|9|0.3"
  )

  local -a specs=()
  local missing_hint="./tools/corpora.sh fetch"
  if (( holdout == 1 )); then
    specs=("${holdout_specs[@]}")
    missing_hint="./tools/corpora.sh fetch --holdout"
  else
    specs=("${primary_specs[@]}")
  fi

  printf '%-16s | %-18s | %-17s | %-17s | %-16s | %-17s | %-16s | %s\n' \
    "CORPUS" "STATUS" "NON_JSDOC (<=MAX)" "TOTAL_ERR (<=MAX)" "WALL_MS (<=MAX)" "UNEXP_UNK (<=MAX)" "DYN_% (<=MAX)" "WARNINGS"
  printf '%s\n' \
    "-----------------+--------------------+-------------------+-------------------+------------------+-------------------+------------------+---------"

  local total_start total_end total_elapsed
  local failures=0
  local checked=0
  local skipped=0
  local missing_required=0
  local tmp_out
  tmp_out="$(mktemp)"
  trap 'rm -f "'"$tmp_out"'"' EXIT

  total_start="$(now_ms)"

  local spec name is_req is_quick max_nj max_tot max_ms max_unexp max_dyn p all_exist
  for spec in "${specs[@]}"; do
    IFS='|' read -r name is_req is_quick max_nj max_tot max_ms max_unexp max_dyn <<< "$spec"
    if (( holdout == 0 && quick == 1 && is_quick == 0 )); then
      continue
    fi

    all_exist=0
    if resolve_check_targets "$name" 2>/dev/null && (( ${#TARGET_PATHS[@]} > 0 )); then
      all_exist=1
      for p in "${TARGET_PATHS[@]}"; do
        if [[ ! -e "$p" ]]; then
          all_exist=0
          break
        fi
      done
    fi

    if (( all_exist == 0 )); then
      if (( is_req == 1 )); then
        printf '%-16s | %-18s | %-17s | %-17s | %-16s | %-17s | %-16s | %s\n' \
          "$name" "MISSING (required)" "-" "-" "-" "-" "-" "-"
        echo "error: required corpus '$name' is missing; run $missing_hint" >&2
        missing_required=1
      else
        printf '%-16s | %-18s | %-17s | %-17s | %-16s | %-17s | %-16s | %s\n' \
          "$name" "SKIP (not cached)" "-" "-" "-" "-" "-" "-"
        skipped=$((skipped + 1))
      fi
      continue
    fi

    checked=$((checked + 1))
    local start_ms end_ms wall_ms rc total_errors non_jsdoc_errors warnings unexp_unk dyn_pct
    local trapped=0
    start_ms="$(now_ms)"
    rc=0
    "$bs_bin" check --verify-invariants --stats "${TARGET_PATHS[@]}" >"$tmp_out" 2>&1 || rc=$?
    end_ms="$(now_ms)"
    wall_ms=$((end_ms - start_ms))

    if (( rc >= 2 )) || grep -Eq '__blood_trap|Segmentation fault|SIGSEGV|SIGABRT' "$tmp_out"; then
      trapped=1
    fi

    read -r total_errors non_jsdoc_errors warnings unexp_unk dyn_pct < <(
      awk '
        BEGIN { tot=0; nj=0; warn=0; unexp="NA"; dyn="NA" }
        /^error(\[|:)/ {
          tot++
          if (!/^error\[jsdoc_/) nj++
        }
        /^warning\[/ { warn++ }
        /^coverage:/ {
          if (match($0, /unexplained=[0-9]+/)) {
            unexp = substr($0, RSTART + 12, RLENGTH - 12)
          }
          if (match($0, /dynamic=[0-9]+(\.[0-9]+)?%/)) {
            dyn = substr($0, RSTART + 8, RLENGTH - 9)
          }
        }
        END { printf "%d %d %d %s %s\n", tot, nj, warn, unexp, dyn }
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
      if [[ "$unexp_unk" == "NA" || "$dyn_pct" == "NA" ]]; then
        reasons+=("missing_coverage_stats")
      else
        if (( unexp_unk > max_unexp )); then
          reasons+=("unexplained_unknown=$unexp_unk>$max_unexp")
        fi
        if awk -v d="$dyn_pct" -v m="$max_dyn" 'BEGIN { exit !(d > m + 1e-6) }'; then
          reasons+=("dynamic_pct=$dyn_pct%>$max_dyn%")
        fi
      fi
      if (( ${#reasons[@]} > 0 )); then
        status="FAIL"
      fi
    fi

    local unexp_col="${unexp_unk} (<=${max_unexp})"
    local dyn_col="${dyn_pct}% (<=${max_dyn}%)"
    if [[ "$unexp_unk" == "NA" ]]; then unexp_col="NA (<=${max_unexp})"; fi
    if [[ "$dyn_pct" == "NA" ]]; then dyn_col="NA (<=${max_dyn}%)"; fi

    printf '%-16s | %-18s | %-17s | %-17s | %-16s | %-17s | %-16s | %s\n' \
      "$name" \
      "$status" \
      "${non_jsdoc_errors} (<=${max_nj})" \
      "${total_errors} (<=${max_tot})" \
      "${wall_ms} (<=${max_ms})" \
      "$unexp_col" \
      "$dyn_col" \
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
