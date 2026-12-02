#!/usr/bin/env node
/**
 * Bloom flower asset pipeline (PROJECT_PLAN_v2 §8.3–8.5, docs/ASSET_SPEC.md).
 *
 *   node pipeline.mjs build    [--src raw] [--out output] [--only rose,peony] [--base-url /uploads/flowers/]
 *                              [--skip-textures] [--keep-embedded-textures]
 *   node pipeline.mjs validate <file.glb> [...more.glb]
 *   node pipeline.mjs budget   [manifest=output/manifest.json] [--json]
 *   node pipeline.mjs selftest
 *
 * `build` / `validate` / `selftest` need `npm install` in this folder (gltf-transform + meshoptimizer; this folder
 * is NOT part of the pnpm workspace). `build` also needs KTX-Software's `toktx` on PATH for KTX2 textures
 * (or pass --skip-textures). `budget` only uses Node built-ins, so CI can run it without installing anything.
 *
 * Input layout (one folder per flower type, see README.md):
 *   raw/rose/rose.glb                      retopologised source (≥ LOD0 detail), stem base at 0,0,0, head +Y, UVs
 *   raw/rose/rose_normal.png               shared maps (all optional): normal, roughness, ao, thickness, mask
 *   raw/rose/rose_red_albedo.png           one albedo per colour variant (`rose_albedo.png` = base, colour "base")
 *   raw/rose/flower.json                   optional: { "lod0": 35000, "lod1": 12000, "lod2": 4000 } target overrides
 *
 * Output:
 *   output/rose/rose_lod0.glb rose_lod1.glb rose_lod2.glb          meshopt-compressed, textures stripped
 *   output/rose/rose_normal.ktx2 (1K)  rose_normal_2k.ktx2  rose_normal_512.ktx2   (same for every map/albedo)
 *   output/manifest.json                                           sizes, triangles, URLs, tier totals
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const KB = 1024;
const MB = 1024 * 1024;

// ---------------------------------------------------------------- §8.5 targets and budgets

/** Triangle targets per LOD: simplify towards `target`, never exceed `max`; `min` below → warning only. */
export const LOD_TARGETS = {
  lod0: { min: 25_000, target: 35_000, max: 40_000 },
  lod1: { min: 8_000, target: 12_000, max: 15_000 },
  lod2: { min: 2_000, target: 4_000, max: 5_000 },
};

/** Texture tiers: suffix "" is the canonical (Balanced, 1K) file whose URL goes into the admin. */
export const TEXTURE_TIERS = [
  { id: "2k", size: 2048, suffix: "_2k" },
  { id: "1k", size: 1024, suffix: "" },
  { id: "512", size: 512, suffix: "_512" },
];

export const BUDGETS = {
  high: { lod: "lod0", textures: "2k", maxBytes: 2.5 * MB, label: "High (LOD0 + 2K maps)" },
  balanced: { lod: "lod1", textures: "1k", maxBytes: 800 * KB, label: "Balanced (LOD1 + 1K maps)" },
  low: { lod: "lod2", textures: "512", maxBytes: 300 * KB, label: "Low (LOD2 + 512 maps)" },
  firstPaint: 3 * MB, // LOD2 + 512 maps + every colour's 512 albedo, summed over the palette
  highSession: 15 * MB, // every type at High, streamed
};

/** Shared maps. ETC1S for colour-ish data, UASTC for normals (§8.3 step 5). */
export const MAP_KINDS = {
  normal: { encode: "uastc", oetf: "linear" },
  roughness: { encode: "etc1s", oetf: "linear" },
  ao: { encode: "etc1s", oetf: "linear" },
  thickness: { encode: "etc1s", oetf: "linear" },
  mask: { encode: "etc1s", oetf: "linear" },
};
const ALBEDO = { encode: "etc1s", oetf: "srgb" };

// ---------------------------------------------------------------- small helpers (built-ins only)

const fmt = (n) => (n >= MB ? `${(n / MB).toFixed(2)} MB` : `${(n / KB).toFixed(0)} KB`);
const posix = (p) => p.split(sep).join("/");

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2);
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

/** Width/height from a PNG header (texture sources must be PNG so dimensions are known without decoding). */
export function pngSize(file) {
  const b = readFileSync(file);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) throw new Error(`${file} is not a PNG`);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

const floorPot = (n) => 2 ** Math.floor(Math.log2(Math.max(1, n)));

/** Power-of-two size that fits within `max`, keeping the aspect ratio, never upscaling. */
export function tierSize({ width, height }, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(4, floorPot(width * scale)), height: Math.max(4, floorPot(height * scale)) };
}

// ---------------------------------------------------------------- budget (no dependencies)

/**
 * Recomputes per-tier totals from a manifest. When `manifestDir` is given and a file exists next to the
 * manifest, its real size on disk is used (so a stale manifest can't hide a bigger file).
 */
export function evaluateBudget(manifest, manifestDir) {
  const size = (entry) => {
    if (!entry) return 0;
    if (manifestDir && entry.file) {
      const p = join(manifestDir, entry.file);
      if (existsSync(p)) return statSync(p).size;
    }
    return entry.bytes ?? 0;
  };
  const failures = [];
  const rows = [];
  let firstPaint = 0;
  let highSession = 0;
  for (const t of manifest.types ?? []) {
    const maps = Object.values(t.maps ?? {});
    const albedos = Object.values(t.albedos ?? {});
    for (const [tier, rule] of Object.entries(BUDGETS)) {
      if (typeof rule !== "object") continue;
      const lod = t.lods?.[rule.lod];
      if (!lod) continue;
      const mapBytes = maps.reduce((s, m) => s + size(m[rule.textures]), 0);
      const albedoBytes = Math.max(0, ...albedos.map((a) => size(a[rule.textures])));
      const bytes = size(lod) + mapBytes + albedoBytes;
      const ok = bytes <= rule.maxBytes;
      rows.push({ type: t.name, tier, bytes, budget: rule.maxBytes, ok });
      if (!ok) failures.push(`${t.name}: ${rule.label} is ${fmt(bytes)}, budget ${fmt(rule.maxBytes)}`);
      if (tier === "high") highSession += bytes;
    }
    if (t.lods?.lod2) {
      firstPaint += size(t.lods.lod2) + maps.reduce((s, m) => s + size(m["512"]), 0) + albedos.reduce((s, a) => s + size(a["512"]), 0);
    }
  }
  if (firstPaint > BUDGETS.firstPaint) failures.push(`First paint (all LOD2 + 512 maps + albedos) is ${fmt(firstPaint)}, budget ${fmt(BUDGETS.firstPaint)}`);
  if (highSession > BUDGETS.highSession) failures.push(`High-tier session (all types at LOD0 + 2K) is ${fmt(highSession)}, budget ${fmt(BUDGETS.highSession)}`);
  return { rows, firstPaint, highSession, failures, ok: failures.length === 0 };
}

function cmdBudget(args) {
  const file = resolve(args._[0] ?? join(HERE, "output", "manifest.json"));
  if (!existsSync(file)) {
    console.error(`No manifest at ${file}. Run \`node pipeline.mjs build\` first.`);
    return 2;
  }
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  const r = evaluateBudget(manifest, dirname(file));
  if (args.json) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    console.log("type                 tier        size      budget");
    for (const row of r.rows) {
      console.log(`${row.type.padEnd(20)} ${row.tier.padEnd(9)} ${fmt(row.bytes).padStart(9)}  ${fmt(row.budget).padStart(9)}  ${row.ok ? "ok" : "OVER"}`);
    }
    console.log(`first paint ${fmt(r.firstPaint)} / ${fmt(BUDGETS.firstPaint)};  high session ${fmt(r.highSession)} / ${fmt(BUDGETS.highSession)}`);
    for (const f of r.failures) console.error(`✗ ${f}`);
    console.log(r.ok ? "✓ All asset budgets met (PROJECT_PLAN_v2 §8.5)." : "✗ Asset budget exceeded.");
  }
  return r.ok ? 0 : 1;
}

// ---------------------------------------------------------------- gltf-transform (lazy: only build/validate/selftest)

async function loadGltf() {
  try {
    const core = await import("@gltf-transform/core");
    const fns = await import("@gltf-transform/functions");
    const { ALL_EXTENSIONS } = await import("@gltf-transform/extensions");
    const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = await import("meshoptimizer");
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
    const io = new core.NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
    return { core, fns, io, MeshoptEncoder, MeshoptSimplifier };
  } catch (err) {
    if (err?.code === "ERR_MODULE_NOT_FOUND") {
      console.error("Missing dependencies. Run `npm install` inside assets-pipeline/ (it is not part of the pnpm workspace).");
      process.exit(2);
    }
    throw err;
  }
}

function primitiveTris(prim) {
  const idx = prim.getIndices();
  const pos = prim.getAttribute("POSITION");
  const n = idx ? idx.getCount() : pos ? pos.getCount() : 0;
  const mode = prim.getMode();
  if (mode === 4) return Math.floor(n / 3); // TRIANGLES
  if (mode === 5 || mode === 6) return Math.max(0, n - 2); // STRIP / FAN
  return 0;
}

/** Triangles drawn by the default scene (a mesh used by two nodes counts twice). */
export function sceneTris(doc) {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  let tris = 0;
  scene?.traverse((node) => {
    for (const p of node.getMesh()?.listPrimitives() ?? []) tris += primitiveTris(p);
  });
  return tris;
}

/**
 * Convention checks (ASSET_SPEC §3): stem base at the origin, head facing +Y, sane scale, UVs present.
 * Returns { errors, warnings, bounds, height }.
 */
export function validateDocument(doc, fns, { needUvs = false } = {}) {
  const errors = [];
  const warnings = [];
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene || root.listMeshes().length === 0) return { errors: ["No scene or meshes in the file"], warnings, bounds: null, height: 0 };
  const { min, max } = fns.getBounds(scene);
  const [dx, height, dz] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const r = (n) => Number(n.toFixed(4));
  const bounds = { min: min.map(r), max: max.map(r) };
  if (!(height > 0)) return { errors: ["Model has no height"], warnings, bounds, height };

  if (height > 10 || height < 0.02) errors.push(`Height is ${r(height)} units: wrong export scale? (expected ≈ 0.2–2; check cm/mm units and apply scale)`);
  else if (height > 2 || height < 0.2) warnings.push(`Height is ${r(height)} units; a focal flower is ≈ 0.42 units wide on a unit dome`);

  const tolY = Math.max(0.002, 0.02 * height);
  if (Math.abs(min[1]) > tolY) errors.push(`Lowest point is at y=${r(min[1])}: the stem base must sit at y=0 (origin at the stem base)`);

  const tolXZ = 0.05 * height;
  if (min[0] > tolXZ || max[0] < -tolXZ || min[2] > tolXZ || max[2] < -tolXZ) {
    errors.push(`The flower doesn't sit over the origin (x ${r(min[0])}…${r(max[0])}, z ${r(min[2])}…${r(max[2])}): put the stem base at 0,0,0`);
  } else {
    const cx = (min[0] + max[0]) / 2;
    const cz = (min[2] + max[2]) / 2;
    if (Math.hypot(cx, cz) > 0.25 * height) warnings.push(`Bounding-box centre is ${r(Math.hypot(cx, cz))} units off the Y axis: is the stem leaning?`);
  }

  const wide = Math.max(dx, dz);
  if (height < 0.5 * wide) errors.push(`Model is ${r(wide)} wide but only ${r(height)} tall: exported Z-up or lying down? The head must face +Y`);
  else if (height < wide) warnings.push(`Model is wider (${r(wide)}) than tall (${r(height)}); fine for greenery, otherwise check +Y up`);

  let missingUv = 0;
  let nonTri = 0;
  for (const mesh of root.listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      if (!p.getAttribute("TEXCOORD_0")) missingUv++;
      if (p.getMode() !== 4) nonTri++;
    }
  }
  if (missingUv) (needUvs ? errors : warnings).push(`${missingUv} primitive(s) have no UVs (TEXCOORD_0): baked maps and albedo textures need UVs`);
  if (nonTri) warnings.push(`${nonTri} primitive(s) are not plain triangles`);
  if (root.listAnimations().length) warnings.push("Animations will be stripped");
  return { errors, warnings, bounds, height: r(height) };
}

async function makeLod(g, srcDoc, { target, max }) {
  const srcTris = sceneTris(srcDoc);
  if (srcTris <= max) return { doc: g.fns.cloneDocument(srcDoc), tris: srcTris, simplified: false };
  let ratio = target / srcTris;
  let error = 0.01;
  for (let attempt = 0; attempt < 8; attempt++) {
    const doc = g.fns.cloneDocument(srcDoc);
    await doc.transform(g.fns.simplify({ simplifier: g.MeshoptSimplifier, ratio, error, lockBorder: false }));
    const tris = sceneTris(doc);
    if (tris <= max) return { doc, tris, simplified: true };
    error = Math.min(1, error * 4);
    ratio *= Math.max(0.5, target / tris);
  }
  throw new Error(`Couldn't simplify ${srcTris} triangles below ${max}`);
}

async function writeLod(g, doc, file, { keepTextures }) {
  doc.setLogger(new g.core.Logger(g.core.Logger.Verbosity.WARN));
  const root = doc.getRoot();
  for (const a of root.listAnimations()) a.dispose();
  for (const c of root.listCameras()) c.dispose();
  // Maps ship as separate KTX2 files shared across LODs and colours (§8.4), so LOD GLBs carry geometry + material only.
  if (!keepTextures) for (const t of root.listTextures()) t.dispose();
  await doc.transform(g.fns.prune(), g.fns.dedup(), g.fns.meshopt({ encoder: g.MeshoptEncoder, level: "medium" }));
  const bytes = await g.io.writeBinary(doc);
  writeFileSync(file, bytes);
  return bytes.byteLength;
}

// ---------------------------------------------------------------- KTX2 via toktx

function findToktx() {
  const r = spawnSync("toktx", ["--version"], { encoding: "utf8" });
  if (r.error || r.status !== 0) return null;
  return (r.stdout || r.stderr).trim();
}

const TOKTX_MISSING = `KTX2 textures need KTX-Software's \`toktx\` (v4.3+) on PATH.
  Install: https://github.com/KhronosGroup/KTX-Software/releases (Windows .exe installer, macOS .pkg, Linux .deb/.rpm)
  then check \`toktx --version\`. Or rerun with --skip-textures to build only the LOD .glb files.`;

function toKtx2(input, output, { width, height }, { encode, oetf }) {
  const args = ["--t2", "--genmipmap", "--resize", `${width}x${height}`, "--assign_oetf", oetf];
  if (encode === "uastc") args.push("--encode", "uastc", "--uastc_quality", "2", "--uastc_rdo_l", "1", "--zcmp", "18");
  else args.push("--encode", "etc1s", "--clevel", "2", "--qlevel", "128");
  args.push(output, input);
  const r = spawnSync("toktx", args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`toktx failed for ${basename(input)}:\n${r.stderr || r.stdout}`);
  return statSync(output).size;
}

// ---------------------------------------------------------------- build

function discoverSources(typeDir, name) {
  const files = readdirSync(typeDir);
  const glb = files.find((f) => f.toLowerCase() === `${name}.glb`) ?? files.find((f) => f.toLowerCase().endsWith(".glb"));
  const maps = {};
  for (const kind of Object.keys(MAP_KINDS)) {
    const f = files.find((x) => x.toLowerCase() === `${name}_${kind}.png`);
    if (f) maps[kind] = join(typeDir, f);
  }
  const albedos = {};
  for (const f of files) {
    const m = f.toLowerCase().match(new RegExp(`^${name}(?:_([a-z0-9-]+))?_albedo\\.png$`));
    if (m) albedos[m[1] ?? "base"] = join(typeDir, f);
  }
  const unknownPng = files.filter((f) => f.toLowerCase().endsWith(".png") && !Object.values(maps).concat(Object.values(albedos)).includes(join(typeDir, f)));
  let targets = {};
  if (files.includes("flower.json")) targets = JSON.parse(readFileSync(join(typeDir, "flower.json"), "utf8"));
  return { glb: glb ? join(typeDir, glb) : null, maps, albedos, unknownPng, targets };
}

async function buildType(g, { name, typeDir, outDir, manifestDir, baseUrl, skipTextures, keepTextures }) {
  const src = discoverSources(typeDir, name);
  const warnings = src.unknownPng.map((f) => `Ignored ${f}: name textures <type>_<map>.png or <type>_<colour>_albedo.png`);
  if (!src.glb) return { name, errors: [`No .glb in ${typeDir}`], warnings };
  const doc = await g.io.read(src.glb);
  const hasTextures = Object.keys(src.maps).length + Object.keys(src.albedos).length > 0;
  const v = validateDocument(doc, g.fns, { needUvs: hasTextures });
  warnings.push(...v.warnings);
  if (v.errors.length) return { name, errors: v.errors, warnings };
  await doc.transform(g.fns.weld());

  const typeOut = join(outDir, name);
  mkdirSync(typeOut, { recursive: true });
  const entry = (file, extra) => {
    const rel = posix(relative(manifestDir, file));
    return { file: rel, url: baseUrl ? `${baseUrl.replace(/\/?$/, "/")}${posix(relative(outDir, file))}` : null, ...extra };
  };

  const record = { name, source: { file: basename(src.glb), tris: sceneTris(doc), bounds: v.bounds, height: v.height }, lods: {}, maps: {}, albedos: {}, warnings, errors: [] };
  for (const [lod, defaults] of Object.entries(LOD_TARGETS)) {
    const t = { ...defaults, ...(typeof src.targets[lod] === "number" ? { target: src.targets[lod], max: Math.max(defaults.max, src.targets[lod]) } : {}) };
    const out = await makeLod(g, doc, t);
    if (out.tris < t.min) warnings.push(`${lod}: ${out.tris} triangles, below the ${t.min}–${t.max} target (fine for simple greenery)`);
    const file = join(typeOut, `${name}_${lod}.glb`);
    const bytes = await writeLod(g, out.doc, file, { keepTextures });
    record.lods[lod] = entry(file, { bytes, tris: out.tris, simplified: out.simplified });
  }

  if (hasTextures && !skipTextures) {
    const encodeSet = (input, stem, how) => {
      const dims = pngSize(input);
      if (dims.width !== dims.height) warnings.push(`${basename(input)} is ${dims.width}×${dims.height}; square power-of-two textures are recommended`);
      const tiers = {};
      for (const tier of TEXTURE_TIERS) {
        const size = tierSize(dims, tier.size);
        const file = join(typeOut, `${stem}${tier.suffix}.ktx2`);
        const bytes = toKtx2(input, file, size, how);
        tiers[tier.id] = entry(file, { bytes, ...size, encoding: how.encode });
      }
      return tiers;
    };
    for (const [kind, input] of Object.entries(src.maps)) record.maps[kind] = encodeSet(input, `${name}_${kind}`, MAP_KINDS[kind]);
    for (const [colour, input] of Object.entries(src.albedos)) {
      record.albedos[colour] = encodeSet(input, colour === "base" ? `${name}_albedo` : `${name}_${colour}_albedo`, ALBEDO);
    }
  } else if (hasTextures) {
    warnings.push("Textures skipped (--skip-textures); budgets below cover geometry only");
  }
  return record;
}

async function cmdBuild(args) {
  const srcDir = resolve(args.src ?? join(HERE, "raw"));
  const outDir = resolve(args.out ?? join(HERE, "output"));
  const only = typeof args.only === "string" ? args.only.toLowerCase().split(",") : null;
  const skipTextures = Boolean(args["skip-textures"]);
  if (!existsSync(srcDir)) {
    console.error(`No source folder at ${srcDir}. Put one folder per flower type in raw/ (see README.md).`);
    return 2;
  }
  const types = readdirSync(srcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z0-9-]+$/.test(d.name) && (!only || only.includes(d.name)))
    .map((d) => d.name);
  if (!types.length) {
    console.error(`No flower type folders (lowercase names like raw/rose/) in ${srcDir}.`);
    return 2;
  }
  const needsKtx = !skipTextures && types.some((t) => readdirSync(join(srcDir, t)).some((f) => f.toLowerCase().endsWith(".png")));
  if (needsKtx) {
    const v = findToktx();
    if (!v) {
      console.error(TOKTX_MISSING);
      return 2;
    }
    console.log(`Using ${v}`);
  }

  const g = await loadGltf();
  mkdirSync(outDir, { recursive: true });
  const manifest = { version: 1, generatedAt: new Date().toISOString(), budgets: BUDGETS, lodTargets: LOD_TARGETS, textureTiers: TEXTURE_TIERS, types: [] };
  let failed = 0;
  for (const name of types) {
    console.log(`→ ${name}`);
    const rec = await buildType(g, { name, typeDir: join(srcDir, name), outDir, manifestDir: outDir, baseUrl: args["base-url"], skipTextures, keepTextures: Boolean(args["keep-embedded-textures"]) });
    for (const w of rec.warnings) console.warn(`  ! ${w}`);
    if (rec.errors.length) {
      failed++;
      for (const e of rec.errors) console.error(`  ✗ ${e}`);
      continue;
    }
    for (const [lod, l] of Object.entries(rec.lods)) console.log(`  ${lod}: ${String(l.tris).padStart(6)} tris  ${fmt(l.bytes).padStart(9)}${l.simplified ? "" : "  (source kept)"}`);
    manifest.types.push(rec);
  }
  const budget = evaluateBudget(manifest, outDir);
  manifest.tiers = budget.rows;
  manifest.firstPaintBytes = budget.firstPaint;
  manifest.highSessionBytes = budget.highSession;
  const manifestFile = join(outDir, "manifest.json");
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\nWrote ${manifestFile}`);
  const b = cmdBudget({ _: [manifestFile] });
  return failed ? 1 : b;
}

async function cmdValidate(args) {
  if (!args._.length) {
    console.error("Usage: node pipeline.mjs validate <file.glb> [...]");
    return 2;
  }
  const g = await loadGltf();
  let bad = 0;
  for (const f of args._) {
    const doc = await g.io.read(resolve(f));
    const v = validateDocument(doc, g.fns);
    console.log(`${f}: ${sceneTris(doc)} tris, height ${v.height}, bounds ${JSON.stringify(v.bounds)}`);
    for (const w of v.warnings) console.warn(`  ! ${w}`);
    for (const e of v.errors) console.error(`  ✗ ${e}`);
    if (v.errors.length) bad++;
  }
  return bad ? 1 : 0;
}

// ---------------------------------------------------------------- selftest

/** A procedural "flower": cylinder stem + `petals` curved petal grids. ~74k triangles by default, with UVs. */
export function buildSampleFlower(core, { petals = 16, seg = 48, zUp = false, lift = 0 } = {}) {
  const doc = new core.Document();
  const buffer = doc.createBuffer();
  const pos = [];
  const uv = [];
  const idx = [];
  const put = (x, y, z, u, v) => {
    y += lift;
    if (zUp) pos.push(x, -z, y);
    else pos.push(x, y, z);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };
  // Stem: radius 0.012, height 0.6, from y=0.
  const ring = 24;
  const rows = 30;
  const stemStart = pos.length / 3;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= ring; i++) {
    const a = (i / ring) * Math.PI * 2;
    put(Math.cos(a) * 0.012, (j / rows) * 0.6, Math.sin(a) * 0.012, i / ring, j / rows);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < ring; i++) {
    const a = stemStart + j * (ring + 1) + i;
    const b = a + ring + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // Petals: curved cups around the top of the stem.
  for (let p = 0; p < petals; p++) {
    const yaw = (p / petals) * Math.PI * 2;
    const open = 0.35 + (p % 4) * 0.12;
    const start = pos.length / 3;
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
      const s = i / seg - 0.5; // across
      const t = j / seg; // along
      const len = 0.16 * t;
      const curl = Math.sin(t * Math.PI) * 0.02;
      const w = Math.sin(t * Math.PI) * 0.09 * s;
      const out = Math.sin(open) * len - curl;
      const up = Math.cos(open) * len + curl * 0.5;
      put(Math.cos(yaw) * out - Math.sin(yaw) * w, 0.6 + up, Math.sin(yaw) * out + Math.cos(yaw) * w, i / seg, t);
    }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = start + j * (seg + 1) + i;
      const b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const prim = doc
    .createPrimitive()
    .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute("TEXCOORD_0", doc.createAccessor().setType("VEC2").setArray(new Float32Array(uv)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(idx)).setBuffer(buffer))
    .setMaterial(doc.createMaterial("petal").setBaseColorFactor([0.9, 0.3, 0.4, 1]).setRoughnessFactor(0.6));
  const mesh = doc.createMesh("flower").addPrimitive(prim);
  doc.createScene("scene").addChild(doc.createNode("flower").setMesh(mesh));
  return doc;
}

/** Minimal RGBA PNG encoder (for selftest textures). */
export function encodePng(width, height, pixel) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw.set([r, g, b, a], y * (width * 4 + 1) + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function cmdSelftest() {
  const g = await loadGltf();
  const dir = mkdtempSync(join(tmpdir(), "bloom-assets-selftest-"));
  const results = [];
  const check = (name, ok, detail = "") => {
    results.push(ok);
    console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  };
  try {
    // 1. Convention checks.
    const good = validateDocument(buildSampleFlower(g.core), g.fns);
    check("sample flower passes origin/scale/+Y checks", good.errors.length === 0, good.errors.join("; "));
    const zUp = validateDocument(buildSampleFlower(g.core, { zUp: true, petals: 4, seg: 4 }), g.fns);
    check("Z-up export is rejected", zUp.errors.some((e) => e.includes("+Y")), zUp.errors.join("; "));
    const lifted = validateDocument(buildSampleFlower(g.core, { lift: 0.3, petals: 4, seg: 4 }), g.fns);
    check("origin not at the stem base is rejected", lifted.errors.some((e) => e.includes("y=0")), lifted.errors.join("; "));
    const cm = buildSampleFlower(g.core, { petals: 4, seg: 4 });
    cm.getRoot().listNodes()[0].setScale([100, 100, 100]);
    check("centimetre-scale export is rejected", validateDocument(cm, g.fns).errors.some((e) => e.includes("scale")));

    // 2. Full build on a generated source (+ textures when toktx is available).
    const raw = join(dir, "raw", "testrose");
    mkdirSync(raw, { recursive: true });
    const srcDoc = buildSampleFlower(g.core);
    writeFileSync(join(raw, "testrose.glb"), await g.io.writeBinary(srcDoc));
    const toktx = findToktx();
    if (toktx) {
      writeFileSync(join(raw, "testrose_normal.png"), encodePng(256, 256, () => [128, 128, 255, 255]));
      writeFileSync(join(raw, "testrose_red_albedo.png"), encodePng(256, 256, (x, y) => [200 + (x % 50), 30, 60 + (y % 40), 255]));
    } else {
      console.log("  (toktx not found: KTX2 step not exercised; install KTX-Software to cover it)");
    }
    const out = join(dir, "output");
    const code = await cmdBuild({ _: [], src: join(dir, "raw"), out, "base-url": "/uploads/flowers" });
    check("build exits 0", code === 0, `exit ${code}`);
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
    const t = manifest.types[0];
    check("source has > 40k triangles", t.source.tris > 40_000, String(t.source.tris));
    for (const [lod, target] of Object.entries(LOD_TARGETS)) {
      const l = t.lods[lod];
      check(`${lod} within ${target.max} triangles`, l && l.tris <= target.max && l.tris > 0, `${l?.tris} tris, ${fmt(l?.bytes ?? 0)}`);
      const back = await g.io.read(join(out, l.file));
      check(`${lod} re-reads with meshopt (${sceneTris(back)} tris)`, sceneTris(back) === l.tris && back.getRoot().listExtensionsUsed().some((e) => e.extensionName === "EXT_meshopt_compression"));
      check(`${lod} keeps conventions`, validateDocument(back, g.fns).errors.length === 0);
    }
    check("lod2 is smaller than lod0", t.lods.lod2.bytes < t.lods.lod0.bytes);
    check("manifest URLs use --base-url", t.lods.lod0.url === "/uploads/flowers/testrose/testrose_lod0.glb", t.lods.lod0.url);
    if (toktx) {
      check("normal map → 3 KTX2 tiers (UASTC)", Object.keys(t.maps.normal ?? {}).length === 3 && t.maps.normal["1k"].encoding === "uastc");
      check("albedo → 3 KTX2 tiers (ETC1S)", t.albedos.red?.["512"]?.encoding === "etc1s");
    }

    // 3. Budget maths.
    check("budget passes for the generated sample", evaluateBudget(manifest, out).ok);
    const fat = {
      types: [
        {
          name: "fat",
          lods: { lod0: { bytes: 2 * MB }, lod1: { bytes: 700 * KB }, lod2: { bytes: 250 * KB } },
          maps: { normal: { "2k": { bytes: 400 * KB }, "1k": { bytes: 120 * KB }, "512": { bytes: 40 * KB } } },
          albedos: { red: { "2k": { bytes: 300 * KB }, "1k": { bytes: 90 * KB }, "512": { bytes: 30 * KB } } },
        },
      ],
    };
    const fr = evaluateBudget(fat);
    check("over-budget tiers fail (high, balanced, low)", ["high", "balanced", "low"].every((tier) => fr.rows.find((r) => r.tier === tier)?.ok === false), fr.failures.join("; "));
    const many = { types: Array.from({ length: 12 }, (_, i) => ({ name: `t${i}`, lods: { lod2: { bytes: 280 * KB } } })) };
    check("first paint > 3 MB fails", evaluateBudget(many).failures.some((f) => f.startsWith("First paint")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const ok = results.every(Boolean);
  console.log(ok ? `\n✓ selftest passed (${results.length} checks)` : "\n✗ selftest failed");
  return ok ? 0 : 1;
}

// ---------------------------------------------------------------- main

const HELP = `Bloom flower asset pipeline (see README.md, docs/ASSET_SPEC.md)
  node pipeline.mjs build [--src raw] [--out output] [--only rose,peony] [--base-url URL] [--skip-textures] [--keep-embedded-textures]
  node pipeline.mjs validate <file.glb>...
  node pipeline.mjs budget [manifest.json] [--json]
  node pipeline.mjs selftest`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  switch (cmd) {
    case "build":
      return cmdBuild(args);
    case "validate":
      return cmdValidate(args);
    case "budget":
      return cmdBudget(args);
    case "selftest":
      return cmdSelftest();
    default:
      console.log(HELP);
      return cmd && cmd !== "help" && cmd !== "--help" ? 2 : 0;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code ?? 0),
    (err) => {
      console.error(err);
      process.exit(1);
    },
  );
}
