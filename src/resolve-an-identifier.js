#!/usr/bin/env node
import { argValue } from "@red-cup-engineering/parse-javascript-argv-service";
/**
 * @skill resolving-an-identifier
 * @verb-phrase resolving an identifier
 * @closure-kind process
 * @description Resolve a slug or emsenn/<kind>/<slug> from a package or an explicit global root.
 *
 * Use dataDir and readDataPool for records stored in JSON files or daily logs.
 * Use resolveIdentifier for content files. The nearest strategy searches a
 * single package. Global resolution reports every matching file below root.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve as resolvePath } from "node:path";
import { dataKindDirectory } from "@red-cup-engineering/eavt-engineering-services-section/data-artifact-address";

const DATA_KINDS = new Set([
  "tasks", "dispatches", "work-items", "anomalies", "ideas",
  "decision-records", "requirement-events", "requirements", "movements", "books",
]);

export function isDataKind(kind) {
  return DATA_KINDS.has(kind);
}

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/u;
const NAMESPACED = /^emsenn\/([a-z0-9-]+)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/u;

const SKIP_DIRS = new Set(["node_modules", ".git", ".claude", "dist", "build", "archive", "_archive", "triage", "preservation", "fixtures"]);

// An explicit kind names the pool even when the reference uses a singular noun.
export function parseRef(ref, defaultKind) {
  if (defaultKind != null && (typeof defaultKind !== "string" || !KEBAB.test(defaultKind))) {
    return { error: "kind must be a kebab-case pool name" };
  }
  if (typeof ref !== "string" || !ref.trim()) {
    return { error: "ref is empty or not a string — nothing to resolve" };
  }
  const namespaced = NAMESPACED.exec(ref);
  if (namespaced) return { kind: defaultKind ?? namespaced[1], slug: namespaced[2] };
  if (!KEBAB.test(ref)) {
    return { error: `ref '${ref}' is neither kebab-case nor emsenn/<kind>/<slug>` };
  }
  if (!defaultKind) {
    return { error: `ref '${ref}' is a bare slug and no kind was given — a slug alone does not say which pool it lives in` };
  }
  return { kind: defaultKind, slug: ref };
}

// The first package manifest on the way up marks the caller's unit.
export function findUnit(from) {
  let d = resolvePath(from);
  for (;;) {
    if (existsSync(join(d, "package.json"))) return d;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export function poolsFor(kind, unit, { multiSeat = false } = {}) {
  if (!unit) return [];
  const content = join(unit, "content", kind);
  if (multiSeat) return [];
  if (existsSync(content)) return [content];
  return [];
}

// Prefer JSON, then accept the older schema and Markdown paths.
export function seatForms(pool, slug) {
  return [
    join(pool, `${slug}.json`),
    join(pool, `${slug}.schema.json`),
    join(pool, `${slug}.md`),
    join(pool, slug, `${slug}.md`),
  ].filter(existsSync);
}

// EAVT supplies the directory names for these tiers. Unmapped kinds use data/<kind>.
const DATA_KIND_BUCKETS = {
  tasks: "state",
  dispatches: "state",
  "work-items": "state",
  anomalies: "record",
  ideas: "record",
  "decision-records": "record",
  "requirement-events": "log",
  requirements: "record",
};

export function dataDir(unit, kind) {
  const bucket = DATA_KIND_BUCKETS[kind];
  return bucket ? dataKindDirectory(unit, bucket, kind) : join(unit, "data", kind);
}

// Best-effort date a record itself states, never filesystem mtime — the same
// discipline project-pools-to-eavt.js's own header states for time. Checked
// in the order a record is most likely to carry it.
export function recordDate(record) {
  const provenance = record?.["x-provenance"]?.["recorded-on"];
  if (typeof provenance === "string") return provenance;
  const direct = record?.["recorded-on"];
  if (typeof direct === "string") return direct;
  const at = record?.at;
  if (typeof at === "string" && at.length >= 10) return at.slice(0, 10);
  return null;
}

function dayFileFor(base, kind, dateStr) {
  // Derive the log name from the package, regardless of the data directory depth.
  const nodeRoot = findUnit(base) ?? dirname(dirname(base));
  let node = "node";
  try {
    const manifest = JSON.parse(readFileSync(join(nodeRoot, "package.json"), "utf8"));
    node = String(manifest.name ?? "node").replace(/^@[^/]+\//u, "");
  } catch {
    // A missing manifest is handled by the caller's node-boundary admission.
  }
  return join(base, `${dateStr}-${node}-${kind}.jsonl`);
}

export function dataDayFile(base, kind, dateStr) {
  return dayFileFor(base, kind, dateStr);
}

function byDay(a, b) {
  return basename(a).slice(0, 10).localeCompare(basename(b).slice(0, 10));
}

// Every day-file a data pool currently holds, oldest first. A pool written
// before the tiers were filed by kind keeps its day-files under year/month/day
// directories; the walk reads them there until they are migrated.
export function listDataDayFiles(base, kind) {
  const files = [];
  if (!existsSync(base)) return files;
  (function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = join(dir, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && entry.name.endsWith(`-${kind}.jsonl`)) files.push(child);
    }
  })(base);
  return files.sort(byDay);
}

// One-file JSON records predate the day-log convention but are still live in
// several Executive Office pools.  They remain readable until they are
// explicitly migrated; silently omitting them makes an audit of an otherwise
// healthy pool report an empty or partial history.
export function listLegacyDataRecordFiles(base) {
  const files = [];
  if (!existsSync(base)) return files;
  (function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = join(dir, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && entry.name.endsWith(".json")) files.push(child);
    }
  })(base);
  return files.sort();
}

// The older resolver wrote to unsuffixed directories. Read both generations
// only when the caller names the canonical pool. Explicit paths stay isolated.
function readablePools(base, kind) {
  const tier = DATA_KIND_BUCKETS[kind];
  if (!tier) return [base];
  const unit = dirname(dirname(dirname(base)));
  if (resolvePath(dataDir(unit, kind)) !== resolvePath(base)) return [base];
  const legacy = tier === "log" ? join(unit, "data", "journals", kind) : join(dirname(base), kind);
  return existsSync(legacy) ? [legacy, base] : [base];
}

// Every record a data pool currently holds across legacy JSON and day logs,
// each carrying the file and 1-indexed line it came from — a caller naming where a record lives (an
// anomaly, a --verify failure) has that without re-deriving it.
export function readDataPool(base, kind) {
  const records = [];
  // Legacy records are replayed first.  A later append-log snapshot of the
  // same id therefore remains the authoritative last observation.
  const pools = readablePools(base, kind);
  for (const file of pools.flatMap(listLegacyDataRecordFiles)) {
    let record;
    try {
      record = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`${file}:1 is not valid JSON: ${e.message}`);
    }
    records.push({ file, line: 1, record });
  }
  const logs = pools.flatMap((pool) => listDataDayFiles(pool, kind));
  // Dates lead each filename. Nested legacy paths must not outrank newer flat files.
  if (pools.length > 1) logs.sort(byDay);
  for (const file of logs) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      let record;
      try {
        record = JSON.parse(line);
      } catch (e) {
        throw new Error(`${file}:${i + 1} is not valid JSON: ${e.message}`);
      }
      records.push({ file, line: i + 1, record });
    });
  }
  return records;
}

// Append one record to its day's file, creating the file and every
// intermediate directory the first time that day writes anything for this
// kind. date (default: recordDate(record), then today) decides which file —
// never mtime, and never silently "whichever file happens to be newest".
export function appendDataRecord(base, kind, record, { date } = {}) {
  const dateStr = date ?? recordDate(record) ?? new Date().toISOString().slice(0, 10);
  const file = dayFileFor(base, kind, dateStr);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(record)}\n`);
  return { file, date: dateStr };
}

// A later snapshot of an ID supersedes its earlier records.
export function findDataRecord(base, kind, id) {
  const matches = readDataPool(base, kind).filter((r) => r.record?.id === id);
  return matches.length ? matches[matches.length - 1] : null;
}

function resolveNearest(kind, slug, { from, multiSeat } = {}) {
  const unit = findUnit(from ?? process.cwd());
  const pools = poolsFor(kind, unit, { multiSeat });
  const seats = pools.flatMap((pool) => seatForms(pool, slug));
  return { unit, pools, seats };
}

// Global lookup collects every matching directory below the explicit root.
export function findGlobalPools(kind, root) {
  const found = [];
  (function walk(dir) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
      const child = join(dir, entry.name);
      if (entry.name === kind) found.push(child);
      else walk(child);
    }
  })(resolvePath(root));
  return found;
}

function resolveGlobal(kind, slug, { root } = {}) {
  const pools = findGlobalPools(kind, root ?? process.cwd());
  const seats = pools.flatMap((pool) => seatForms(pool, slug));
  return { pools, seats };
}

/**
 * Resolve ref (bare slug or emsenn/<kind>/<slug>) to its pool(s) and assigned
 * file(s). opts: { kind, from, root, strategy: "nearest" | "global", multiSeat }.
 * Returns { ok, error? } on refusal, or { ok: true, ref, kind, slug,
 * strategy, unit?, pools, seats, seat } — seat is seats[0] ?? null, offered
 * for the common case of a caller that just wants ONE answer and is
 * prepared to treat a genuine tie as its own problem (write-an-office.js's
 * resolveFrom, not this module's job).
 */
export function resolveIdentifier(ref, opts = {}) {
  const parsed = parseRef(ref, opts.kind);
  if (parsed.error) return { ok: false, error: parsed.error };

  const strategy = opts.strategy ?? "nearest";
  if (strategy !== "nearest" && strategy !== "global") {
    return { ok: false, error: `strategy '${strategy}' is neither nearest nor global — refused` };
  }
  if (opts.multiSeat === true) {
    return { ok: false, error: "multi-seat resolution is a central-pool migration artifact, not a node-local operation" };
  }

  const result =
    strategy === "global"
      ? resolveGlobal(parsed.kind, parsed.slug, { root: opts.root ?? process.cwd() })
      : resolveNearest(parsed.kind, parsed.slug, opts);

  return {
    ok: true,
    ref,
    kind: parsed.kind,
    slug: parsed.slug,
    strategy,
    ...result,
    seat: result.seats[0] ?? null,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────


function out(value, code = 0) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
  process.exit(code);
}

function printUsage() {
  process.stdout.write(
    [
      "Usage:",
      "  node resolve-an-identifier.js <ref> [--kind K] [--from DIR] [--root DIR]",
      "                                 [--global] [--help]",
      "",
      "  <ref>       a bare kebab slug (needs --kind) or emsenn/<kind>/<slug>",
      "  --kind      the pool name (e.g. offices, ideas, decision-records)",
      "  --from      asking point for nearest resolution (default: cwd)",
      "  --root      root for global resolution (default: cwd)",
      "  --global    use the global (walk-down, tree-wide) strategy instead of nearest",
      "",
      "Output is JSON: { ok, kind, slug, strategy, pools, seats, seat }.",
    ].join("\n") + "\n",
  );
}

function relativizeAll(result, from) {
  const rel = (p) => (typeof p === "string" ? relative(from, p) : p);
  return {
    ...result,
    ...(result.unit ? { unit: rel(result.unit) } : {}),
    ...(result.pools ? { pools: result.pools.map(rel) } : {}),
    ...(result.seats ? { seats: result.seats.map(rel) } : {}),
    ...(result.seat !== undefined ? { seat: rel(result.seat) } : {}),
  };
}

export function main(lookup = resolveIdentifier) {
  if (process.argv.includes("--help")) { printUsage(); return; }
  const ref = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : undefined;
  if (!ref) { printUsage(); out({ ok: false, error: "no ref given" }, 1); }

  const from = argValue("--from") ?? process.cwd();
  const root = argValue("--root") ?? process.cwd();
  const global = process.argv.includes("--global");
  const opts = {
    kind: argValue("--kind"),
    from,
    root,
    strategy: global ? "global" : "nearest",
    multiSeat: process.argv.includes("--multi-seat"),
  };

  const result = lookup(ref, opts);
  if (!result.ok) out(result, 1);
  out(relativizeAll(result, global ? root : from));
}

if (import.meta.main) main();
