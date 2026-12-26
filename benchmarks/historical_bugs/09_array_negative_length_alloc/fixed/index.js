function makeBuckets(count) {
  if (count < 0) {
    throw new RangeError("negative bucket count");
  }
  return [];
}

const buckets = makeBuckets(0);
if (buckets.length !== 0) process.exit(2);
