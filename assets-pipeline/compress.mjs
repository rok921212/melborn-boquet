#!/usr/bin/env node
/**
 * Compress every .glb in ./raw into ./out with gltf-transform (meshopt geometry + WebP textures),
 * then report sizes against the builder budgets (PROJECT_PLAN §6.6).
 *
 *   node compress.mjs [rawDir=raw] [outDir=out]
 *
 * Uses `npx @gltf-transform/cli`, so there is nothing to install. Requires Node 20+.
 * Copy the results to apps/web/public/models/ (or upload via Admin → uploads, folder "models") and set
 * each FlowerVariant.modelUrl; enable rendering them with NEXT_PUBLIC_BUILDER_GLB=1.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const PER_MODEL_BUDGET = 300 * 1024; // < 300 KB per flower
const TOTAL_BUDGET = 3 * 1024 * 1024; // < 3 MB first load

const rawDir = resolve(process.argv[2] ?? "raw");
const outDir = resolve(process.argv[3] ?? "out");
mkdirSync(outDir, { recursive: true });

let files;
try {
  files = readdirSync(rawDir).filter((f) => f.toLowerCase().endsWith(".glb"));
} catch {
  console.error(`No input folder at ${rawDir}. Put source .glb files in ./raw first.`);
  process.exit(1);
}
if (files.length === 0) {
  console.error(`No .glb files found in ${rawDir}.`);
  process.exit(1);
}

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
let total = 0;
let failures = 0;
const rows = [];

for (const file of files) {
  const input = join(rawDir, file);
  const output = join(outDir, basename(file));
  const args = [
    "--yes",
    "@gltf-transform/cli",
    "optimize",
    input,
    output,
    "--compress",
    "meshopt",
    "--texture-compress",
    "webp",
    "--texture-size",
    "1024",
  ];
  console.log(`→ ${file}`);
  const res = spawnSync(npx, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (res.status !== 0) {
    failures++;
    rows.push({ file, before: statSync(input).size, after: NaN, ok: false });
    continue;
  }
  const before = statSync(input).size;
  const after = statSync(output).size;
  total += after;
  rows.push({ file, before, after, ok: after <= PER_MODEL_BUDGET });
}

console.log("\nmodel                          before     after   budget");
for (const r of rows) {
  const status = Number.isNaN(r.after) ? "FAILED" : r.ok ? "ok" : "OVER 300 KB";
  console.log(`${r.file.padEnd(30)} ${kb(r.before).padStart(8)} ${(Number.isNaN(r.after) ? "-" : kb(r.after)).padStart(9)}   ${status}`);
}
console.log(`\nTotal: ${kb(total)} (${total <= TOTAL_BUDGET ? "within" : "OVER"} the 3 MB budget)`);
console.log("Check each model: origin at the stem base (0,0,0), flower facing +Y, ~0.42 units wide for a focal flower.");
process.exit(failures || rows.some((r) => !r.ok) || total > TOTAL_BUDGET ? 1 : 0);
