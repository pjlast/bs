// @case bigint_unsigned_right_shift | TypeError
function bigint_unsigned_right_shift() {
  return 1n >>> 1n;
  //     ^^^^^^^^^ @error: bigint
}

// @case bigint_mix_bitand | TypeError
function bigint_mix_bitand() {
  return 1n & 1;
  //     ^^^^^^ @error: bigint
}

// @case bigint_mix_bitor | TypeError
function bigint_mix_bitor() {
  return 1 | 1n;
  //     ^^^^^^ @error: bigint
}

// @case bigint_mix_shl | TypeError
function bigint_mix_shl() {
  return 1n << 2;
  //     ^^^^^^^ @error: bigint
}

bigint_unsigned_right_shift();
bigint_mix_bitand();
bigint_mix_bitor();
bigint_mix_shl();
