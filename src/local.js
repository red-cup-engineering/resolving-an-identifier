import { main as run, resolveIdentifier as resolve } from "./resolve-an-identifier.js";
export * from "./resolve-an-identifier.js";

// The task tools accept lookups inside one package only.
export function resolveIdentifier(ref, options = {}) {
  if (options.strategy !== undefined && options.strategy !== "nearest") {
    return { ok: false, error: "Only nearest identifier resolution is available here." };
  }
  return resolve(ref, options);
}

export function main() {
  run(resolveIdentifier);
}
