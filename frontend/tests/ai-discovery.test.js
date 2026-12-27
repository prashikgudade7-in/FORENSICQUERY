import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "frontend/public");
const read = (path) => readFile(resolve(root, path), "utf8");

test("public AI discovery documents exist and are linked from llms.txt", async () => {
  const llms = await read("llms.txt");
  for (const path of ["ai/overview.md", "ai/features.json", "ai/workflows.md", "ai/architecture.md", "ai/api-reference.md"]) {
    assert.ok(llms.includes(path), "llms.txt should link " + path);
    assert.ok((await read(path)).trim().length > 50, path + " should contain useful documentation");
  }
});

test("feature registry is valid JSON and names the correct product", async () => {
  const registry = JSON.parse(await read("ai/features.json"));
  assert.equal(registry.schema_version, "1.0");
  assert.equal(registry.product, "FORENSICQUERY");
  assert.ok(Array.isArray(registry.features) && registry.features.length > 0);
});

test("robots permits public AI docs and does not grant API access", async () => {
  const robots = await read("robots.txt");
  assert.match(robots, /Allow:\s*\/llms\.txt/);
  assert.match(robots, /Allow:\s*\/ai\//);
  assert.match(robots, /Disallow:\s*\/api\//);
});
