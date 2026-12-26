#!/usr/bin/env bash
# Unified two-tier soundness & conformance verification entrypoint for `bs`
# (`docs/SOUNDNESS_VERIFICATION_PLAN.md` §4 Wave 4 & §5 Exit Criteria):
#
#   ./tools/verify_all.sh --fast   Mandatory pre-commit gate:
#     1. blood check && blood lint && blood test --all-reaching (--verify-invariants + 5,040 V8 guard table)
#     2. Release native `./bs` + WebAssembly `site/wasm/bs.wasm` (36 chapters, 65 presets, 455 Twoslash pills)
#     3. python3 tools/check_dead_code.py --summary
#     4. node tools/fuzz_v8_soundness.mjs --iterations 2000 (differential V8 soundness + native parity)
#     5. node tools/fuzz_metamorphic.mjs --iterations 500 (M1 JSDoc non-masking, M2 5-layout split, M3 monotonicity)
#     6. ./tools/corpora.sh check --quick (10-repo precision, wall-clock, unexplained_unknown & dynamic_pct ratchets)
#
#   ./tools/verify_all.sh --full   CI / Pre-Release Proof Suite:
#     Runs Steps 1-3 above, plus:
#     4. 50,000 differential V8 soundness seeds + 200 native `./bs` parity checks (`0` counterexamples)
#     5. 5,000 metamorphic transformations across M1, M2, and M3 (`0` violations)
#     6. 200 25-step stateful incremental `bs lsp` vs cold `bs check` episodes (`0` divergences)
#     7. 10 blind holdout repositories (`./tools/corpora.sh check --holdout`)
#     8. All 18 primary real-world repositories (`./tools/corpora.sh check`)
#     9. Real-repository mutation recall (`tools/mutation_recall.py --check-floors`)
#    10. 45-pair historical OSS bug-fix bi-directional benchmark (`tools/historical_bugs.py --check-floors`)
#    11. Official TC39 `test262` conformance & zero-trap gate (`tools/test262_runner.py --check-floors`)

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.blood/bin:$PATH"

MODE="--fast"
if (( $# > 0 )); then
  case "$1" in
    --fast|--full)
      MODE="$1"
      shift
      ;;
    -h|--help)
      sed -n '2,23p' "$0"
      exit 0
      ;;
    *)
      echo "usage: $0 [--fast | --full]" >&2
      exit 2
      ;;
  esac
fi

if (( $# > 0 )); then
  echo "error: unexpected trailing arguments: $*" >&2
  exit 2
fi

T0="$(date +%s)"
step() {
  echo ""
  echo "================================================================================"
  echo "[verify_all $MODE] $*"
  echo "================================================================================"
}

step "1. Blood type-check, lint, and full unit/property/V8-guard-table test suite"
blood check
blood lint
blood test --all-reaching

step "2. Release native binary (./bs) & WebAssembly tutorial verification (site/wasm/bs.wasm)"
blood build --release app/bs -o ./bs
./tools/build_site.sh

step "3. Package-wide dead-code hygiene check"
python3 tools/check_dead_code.py --summary

if [[ "$MODE" == "--fast" ]]; then
  step "4. Differential V8 runtime soundness fuzzer (2,000 seeds + native parity)"
  node tools/fuzz_v8_soundness.mjs --iterations 2000 --seed 0x5EED --native-parity-every 100 --bs-bin ./bs

  step "5. Metamorphic soundness law fuzzer (500 M1/M2/M3 transformations)"
  node tools/fuzz_metamorphic.mjs --iterations 500 --seed 0x5EED

  step "6. 10-repository quick precision, latency & epistemic non-collapse ratchet"
  ./tools/corpora.sh check --quick --bin ./bs
else
  step "4. Differential V8 runtime soundness fuzzer (50,000 seeds + 200 native parity checks)"
  node tools/fuzz_v8_soundness.mjs --iterations 50000 --seed 0x5EED --native-parity-every 250 --bs-bin ./bs

  step "5. Metamorphic soundness law fuzzer (5,000 M1/M2/M3 transformations)"
  node tools/fuzz_metamorphic.mjs --iterations 5000 --seed 0x5EED

  step "6. Stateful incremental LSP vs cold check equivalence fuzzer (200 x 25-step episodes)"
  python3 tools/fuzz_lsp_incremental.py --episodes 200 --steps-per-episode 25 --bs-bin ./bs

  step "7. Blind 10-repository holdout precision & epistemic non-collapse ratchet"
  ./tools/corpora.sh check --holdout --bin ./bs

  step "8. All 18 primary real-world corpora precision, latency & epistemic non-collapse ratchet"
  ./tools/corpora.sh check --bin ./bs

  step "9. Real-repository mutation-testing recall gate (M1-M8 floors)"
  python3 tools/mutation_recall.py --bs-bin ./bs --repos acorn,express,axios,fastify,three-js --max-per-cat 10 --workers 2 --check-floors

  step "10. Historical open-source bug-fix bi-directional recall & 0-FP post-fix gate"
  python3 tools/historical_bugs.py --bs-bin ./bs --check-floors

  step "11. Official TC39 test262 ES2024 conformance & zero-trap gate"
  python3 tools/test262_runner.py --test262-dir .cache/test262 --bs-bin ./bs --workers 16 --check-floors
fi

ELAPSED=$(( $(date +%s) - T0 ))
echo ""
echo "================================================================================"
echo "[verify_all $MODE] ALL GATES PASSED (${ELAPSED}s)"
echo "================================================================================"
