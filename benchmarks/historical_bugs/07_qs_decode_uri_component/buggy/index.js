function decodeQueryParam(raw) {
  return decodeURIComponent(raw);
}

const val = decodeQueryParam("%E0%A4%A");
if (!val) process.exit(2);
