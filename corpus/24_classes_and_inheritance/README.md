# 24 — Classes and Inheritance

This concept covers ES6 `class` declarations: constructors, public class field initializers, instance methods, `get`/`set` accessors, `static` fields and methods, fluent `return this` chaining, `extends`/`super(...)`/`super.method()`, polymorphic constructor instantiation (`Box(42)` vs `Box("hi")`), `instanceof` narrowing across hierarchies, and `super({})` guard pruning.

## Key Rules

| Feature | Example |
| --- | --- |
| Public field initializer | `class Counter { step = 1; }` |
| Getters / setters | `get value() { return this._v; } set value(v) { this._v = v; }` |
| Static members | `static defaultStep = 1; static unit() { ... }` |
| Fluent chaining | `bump() { this.n += 1; return this; }` |
| Inheritance | `class Dog extends Animal { constructor(name) { super(name); } }` |
| Polymorphic isolation | `new Box(42)` yields `Box` with `42`, isolated from `new Box("hi")` |
| `super({})` guard pruning | `if ("hook" in cfg) cfg.hook()` pruned when called via `super({})` |

## Runtime Edge Cases

1. **Calling a class without `new`**: `class C {} C();` throws `TypeError: Class constructor C cannot be invoked without 'new'`.
2. **Null passed through `super(x)`**: If a derived constructor forwards `null` to `super(x)` and the base constructor reads `x.foo`, V8 throws `TypeError`.
3. **Missing method on primitive**: Calling a method that does not exist on a concrete primitive (`const n = 42; n.missing()`) throws `TypeError`.
4. **Class definition-time vs. instance-time TDZ**: Non-`static` instance field initializers run when `new Widget()` executes, so referencing a later lexical `const` (`width = DEFAULT_WIDTH;`) succeeds with zero TDZ errors. By contrast, `extends LaterBase`, `static x = LATER_CONST`, and computed keys `[LATER_KEY]` evaluate at class definition time and throw `ReferenceError` (verified in `errors.js`).
5. **Prototype alias method attachment**: Attaching a method through `const wProto = Widget.prototype; wProto.describeWidth = function () { ... }` runs cleanly in V8 with zero Tier-1 errors.
