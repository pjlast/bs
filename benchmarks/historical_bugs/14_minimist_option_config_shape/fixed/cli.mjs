export function readAlias(opts) {
  if (opts.alias === null) {
    return "v";
  }
  return opts.alias.verbose;
}
