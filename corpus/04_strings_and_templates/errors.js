// @case symbol_plus_string | TypeError
// @case symbol_in_template | TypeError

function symbol_plus_string() {
  return Symbol("s") + "!"; // @error: symbol
}

function symbol_in_template() {
  return `${Symbol("s")}`; // @error: symbol
}

symbol_plus_string();
symbol_in_template();
