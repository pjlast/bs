function makeBuckets(count) {
  if (count < 0) {
    throw new RangeError("negative bucket count");
  }
  return [];
}

const buckets = makeBuckets(-1);
if (!buckets) process.exit(2);
