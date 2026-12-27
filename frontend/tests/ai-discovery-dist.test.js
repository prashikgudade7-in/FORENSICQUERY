import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "dist");
test("production build publishes AI discovery assets", async () => {
  for (const path of ["llms.txt", "ai/overview.md", "ai/features.json", "ai/workflows.md", "ai/architecture.md", "ai/api-reference.md", "robots.txt"]) {
    await access(resolve(root, path));
  }
  const registry = JSON.parse(await readFile(resolve(root, "ai/features.json"), "utf8"));
  assert.equal(registry.product, "FORENSICQUERY");
});
