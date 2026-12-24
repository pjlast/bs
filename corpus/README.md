# `corpus/` — JavaScript Specification & Differential Verification Suite

`corpus/` is `bs`'s bottom-up, pedagogical specification, live demo suite, and differential **`bs` ↔ `node`** verification corpus.

Every concept builds strictly on the concepts before it—starting from primitive literals and `let` bindings (`01_primitives_and_let`) and progressing through control flow, functions, objects, classes, exceptions, async/await, ES modules, JSDoc, and browser HTML `<script>`/DOM integration (`36_html_scripts_and_dom`).

## Folder Contract

Each `corpus/NN_concept_name/` directory contains:

| File | Purpose |
| --- | --- |
| `README.md` | Concept specification, ECMAScript runtime rules, subtle edge cases, and what `bs` infers. |
| `examples.js` | Clean, runnable JS demo. `node corpus/NN_.../examples.js` exits `0` and prints deterministic runtime observations; `bs` checks every `// ^?` expectation with **0 hard errors** and **no `unknown`/`dynamic` collapse** (unless explicitly opted in for opaque-boundary concepts). |
| `errors.js` | *(When the concept has runtime crashes or guaranteed throws)* Contains `// @case <fn_name> \| <ExpectedJsError>` directives paired with `function <fn_name>() { ... }` and `<fn_name>(); // @error: ...`. Each case is verified in **both** `bs` (exact `// @error:` span/message) and `node` (isolated execution must exit non-zero and throw `<ExpectedJsError>` in V8). |
| `examples_test.blood` | Automated Blood test calling `corpus.verify_examples(...)` (and `corpus.verify_errors(...)`) so `blood test corpus` runs the full differential check. |

## Running the Corpus

```sh
node corpus/01_primitives_and_let/examples.js
blood check corpus
blood lint corpus
blood test corpus
```

## 36-Concept Curriculum

### Tier 1 — Values, Bindings & Expressions
| # | Folder | Focus |
| --- | --- | --- |
| 01 | `01_primitives_and_let` | All 7 ECMAScript primitives, `let`, literal singleton types, `NaN`/`Infinity`/`-0`, `typeof null` quirk |
| 02 | `02_const_and_scoping` | `const`, block scoping, shadowing, TDZ, `var` hoisting, re-assignment rules |
| 03 | `03_arithmetic_and_bigint` | Numeric operators, BigInt arithmetic, `BigInt` ↔ `number` mixing errors, `**`, `%`, unary `+`/`-` |
| 04 | `04_strings_and_templates` | String literals, escapes, concatenation, template literals, raw/tagged templates |
| 05 | `05_booleans_and_equality` | Strict `===`/`!==`, loose `==`/`!=`, `NaN`/`-0` semantics, truthiness, `&&`/`||`/`??`/`!` |
| 06 | `06_bitwise_and_shifts` | Bitwise `&`, `|`, `^`, `~`, `<<`, `>>`, `>>>`, `ToInt32`/`ToUint32`, BigInt bitwise ops |

### Tier 2 — Control Flow & Narrowing
| # | Folder | Focus |
| --- | --- | --- |
| 07 | `07_if_else_and_ternary` | `if`/`else`, conditional `?:`, branch joining, reachability, dead branches |
| 08 | `08_switch_and_labels` | `switch` strict equality, fallthrough, `break`/`continue`, labeled statements |
| 09 | `09_loops_and_iteration` | `while`, `do`/`while`, `for`, `for..in`, `for..of`, loop-carried union widening |
| 10 | `10_type_narrowing_guards` | `typeof`, `===`/`!==`, `== null`, truthiness, `instanceof`, `in`, Kleene 3-valued guards |
| 11 | `11_optional_chaining_and_nullish` | `?.`, `?.()`, `?.[]`, `??`, `&&=`/`||=`/`??=`, short-circuit place narrowing |

### Tier 3 — Functions, Closures & Polymorphism
| # | Folder | Focus |
| --- | --- | --- |
| 12 | `12_functions_and_returns` | Declarations, expressions, arrows, implicit `undefined`, multiple return paths |
| 13 | `13_parameters_and_defaults` | Optional args, default values, rest `...args`, spread calls, arity rules |
| 14 | `14_closures_and_capture` | Lexical capture, mutable outer bindings, escaping closures, loop captures |
| 15 | `15_recursion_and_mutual_calls` | Self-recursion, mutual recursion, cycle termination, fixed-point widening |
| 16 | `16_polymorphism_and_callbacks` | Call-site isolation, higher-order functions, generic inference, callback typing |

### Tier 4 — Objects, Arrays, Maps & Aliasing
| # | Folder | Focus |
| --- | --- | --- |
| 17 | `17_object_literals_and_props` | Object literals, shorthand, computed keys, spread, property reads/writes |
| 18 | `18_arrays_and_tuples` | Array literals, indexing, mutation (`push`/`pop`), holes, homogeneous/heterogeneous unions |
| 19 | `19_destructuring` | Object & array destructuring, defaults, nested patterns, rest properties/elements |
| 20 | `20_aliasing_and_alloc_updates` | `AllocId` strong vs. weak updates, escaping objects/arrays, place refinement invalidation |
| 21 | `21_symbols_maps_sets` | `Symbol`, `Map`, `Set`, `WeakMap`, `WeakSet`, `Object.keys`/`entries`/`assign` |

### Tier 5 — Prototypes, Classes & `this`
| # | Folder | Focus |
| --- | --- | --- |
| 22 | `22_this_and_methods` | Method receiver `this`, detached methods, `call`/`apply`/`bind`, arrow lexical `this` |
| 23 | `23_prototypes_and_new` | Constructor functions, `prototype` chains, `new`, `Object.create`, `instanceof` |
| 24 | `24_classes_and_inheritance` | `class`, `extends`, `super`, constructors, getters/setters, `static` members |
| 25 | `25_private_fields_and_static_blocks` | `#private` fields/methods, `#x in obj`, static initialization blocks |
| 26 | `26_iterators_and_generators` | Iteration protocol, `Symbol.iterator`, `function*`, `yield`, `yield*`, `for..of` |

### Tier 6 — Exceptions, Async & Built-ins
| # | Folder | Focus |
| --- | --- | --- |
| 27 | `27_throw_and_try_catch` | `throw`, `try`/`catch`/`finally`, `Error` subclasses, unreachable `catch` warnings |
| 28 | `28_exception_rows_and_pruning` | Conditional throws, call-site guard pruning, multi-span blame, `--strict-throws` |
| 29 | `29_promises_and_rejections` | `Promise`, `then`/`catch`/`finally`, rejection rows, floating promises |
| 30 | `30_async_await_and_for_await` | `async function`, `await`, `try`/`catch` over rejections, `async function*`, `for await` |
| 31 | `31_builtins_and_dynamic_boundaries` | `JSON.parse`, `Math`, `Date`, `RegExp`, `Array`/`String` methods, `Dynamic` boundaries |

### Tier 7 — Modules, Interop & Host Environments
| # | Folder | Focus |
| --- | --- | --- |
| 32 | `32_es_modules_and_exports` | `import`/`export`, named/default/namespace, re-exports, live bindings, SCC cycles |
| 33 | `33_dynamic_import_and_commonjs` | `import()`, `require`/`module.exports`, interop boundaries |
| 34 | `34_jsdoc_and_dts_interop` | `@param`, `@returns`, `@type`, `@typedef`, `.d.ts` ambient declarations |
| 35 | `35_soundness_and_success_typing` | Two-tier error/warning laws, `Unknown` vs. `Dynamic` vs. `Never`, zero false positives |
| 36 | `36_html_scripts_and_dom` | HTML `<script>` span fidelity, classic vs. module scripts, import maps, DOM types |
