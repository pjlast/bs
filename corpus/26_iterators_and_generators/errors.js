// @case new_generator_not_ctor | TypeError
function new_generator_not_ctor() {
  function* gen() {
    yield 1;
  }
  return new gen();
//       ^^^^^^^^^ @error: constructor
}
new_generator_not_ctor();
