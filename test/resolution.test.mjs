import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { appendDataRecord, dataDir, findDataRecord, readDataPool, resolveIdentifier } from "../src/resolve-an-identifier.js";
import { resolveIdentifier as local } from "../src/local.js";

async function fixture(t) {
  const unit = await mkdtemp(join(tmpdir(), "identifier-"));
  t.after(() => rm(unit, { recursive: true, force: true }));
  await writeFile(join(unit, "package.json"), '{"name":"@example/desk"}');
  return unit;
}

test("read old JSON and dated logs but append only to the current pool", async t => {
  const unit = await fixture(t);
  const base = dataDir(unit, "requirements");
  assert.equal(base, join(unit, "data/records/requirements-records"));
  const legacy = join(unit, "data/records/requirements");
  const nested = join(legacy, "2026/09/02");
  await mkdir(nested, { recursive: true });
  await writeFile(join(legacy, "first.json"), '{"id":"first"}');
  await writeFile(join(nested, "2026-09-02-desk-requirements.jsonl"), '{"id":"a","v":1}\n');
  for (const v of [0, 2]) {
    const { file } = appendDataRecord(base, "requirements", { id: "a", v }, { date: "2026-09-0" + (v + 1) });
    assert.equal(file, join(base, "2026-09-0" + (v + 1) + "-desk-requirements.jsonl"));
  }
  assert.deepEqual(readDataPool(base, "requirements").map(({ record }) => record.v ?? record.id), ["first", 0, 1, 2]);
  assert.equal(findDataRecord(base, "requirements", "a").record.v, 2);
  assert.equal(findDataRecord(legacy, "requirements", "a").record.v, 1);
});

test("the task entry point refuses broader lookups while the main API supports global search", async t => {
  const unit = await fixture(t);
  const dir = join(unit, "content/offices");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "editor.json"), "{}");
  const ref = "emsenn/offices/editor";
  assert.equal(local(ref, { from: unit }).seat, join(dir, "editor.json"));
  assert.equal(local(ref, { from: unit, multiSeat: true }).ok, false);
  assert.equal(local(ref, { strategy: "global", root: unit }).ok, false);
  assert.equal(local("editor", { from: unit, kind: "../offices" }).ok, false);
  assert.equal(resolveIdentifier(ref, { strategy: "global", root: unit }).seat, join(dir, "editor.json"));
});
