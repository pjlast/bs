# Differential V8 Soundness Fuzzer Regressions

This directory stores minimized counterexamples produced by `tools/fuzz_v8_soundness.mjs`.

## Usage

Run the fuzzer across random seeds:

```sh
node tools/fuzz_v8_soundness.mjs --iterations 2000 --seed 0x5EED --save-regressions corpus/fuzz_regressions
```

Replay a single regression seed with verbose output:

```sh
node tools/fuzz_v8_soundness.mjs --repro-seed 0x5EED
```

With an explicit native `bs` binary for parity checking:

```sh
node tools/fuzz_v8_soundness.mjs --iterations 10000 --seed 0x5EED --bs-bin /path/to/bs
```

## Violation Classes

- **V1 (Value Inhabitation):** A concrete V8 runtime value `v` does not inhabit `bs`'s inferred type or refinement predicate (`!hasJsdocViolation && !hasDynamic && !hasTruncation`).
- **V2 (Unreachable Branch Reached):** Concrete V8 execution entered a branch that `bs` marked `unreachable_code` (`!hasJsdocViolation`).
- **V3 (Silent Crash / Uncaught Throw):** Concrete V8 execution threw an uncaught synchronous exception while `bs` (`strict_throws: true`) emitted `0` diagnostics (`!hasJsdocViolation && !hasDynamic && !hasTruncation`).
- **V4 (False Tier-1 Hard Error):** An unannotated program executed every tracked branch with no uncaught exception, yet `bs` emitted `error_count > 0`.
