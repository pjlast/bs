function decodeQueryParam(raw) {
  try {
    return decodeURIComponent(raw);
  } catch (err) {
    return raw;
  }
}

const val = decodeQueryParam("%E0%A4%A");
if (val !== "%E0%A4%A") process.exit(2);
