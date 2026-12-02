# 3D asset pipeline

How flower models and textures get from a scan, sculpt or purchased pack into the 3D builder.
The artist-facing rules (scale, origin, triangle targets, maps, naming, licences, acceptance checklist) are in
[`docs/ASSET_SPEC.md`](../docs/ASSET_SPEC.md). This folder holds the tools.

| File | What it does |
|---|---|
| `pipeline.mjs` | **v2 pipeline** (PROJECT_PLAN_v2 §8.3–8.5): validate conventions → LOD0/1/2 → meshopt → KTX2 per tier → `manifest.json` → budget check |
| `blender/bake_maps.py` | Blender script: bake normal, AO, thickness (inverted-normal AO) and an optional hue mask from high → low poly |
| `compress.mjs` | v1 one-shot compressor (single low-poly GLB, WebP, < 300 KB). Still works for v1-style models |

## Setup

This folder is **not** part of the pnpm workspace and has its own `package-lock.json`. Do not add these packages to
the root.

```bash
cd assets-pipeline
npm install          # @gltf-transform/core|functions|extensions 4.5 + meshoptimizer (local node_modules only)
node pipeline.mjs selftest
```

External tools:

| Tool | Needed for | Install |
|---|---|---|
| Node 20+ | everything | |
| **KTX-Software `toktx` ≥ 4.3** | KTX2 textures in `build` | <https://github.com/KhronosGroup/KTX-Software/releases>, then check `toktx --version`. Without it, `build` stops with an install hint. Use `--skip-textures` to build only the GLBs |
| **Blender 3.6+ / 4.x** | `blender/bake_maps.py` | <https://www.blender.org/download/> |

`node pipeline.mjs budget` uses only Node built-ins, so CI runs it without `npm install`.

## Input layout

One folder per flower type, lowercase (`rose`, `peony`, `eucalyptus`):

```
raw/rose/
  rose.glb                  retopologised source: ≥ LOD0 detail, UVs, stem base at 0,0,0, head facing +Y
  rose_normal.png           shared maps (each optional): _normal _roughness _ao _thickness _mask
  rose_roughness.png
  rose_ao.png
  rose_thickness.png
  rose_mask.png             hue mask (white = petal, black = keep: sepals, stem, leaves)
  rose_red_albedo.png       one albedo per colour variant
  rose_white_albedo.png
  rose_albedo.png           optional base albedo (colour "base"), the source for hue-shifted variants
  flower.json               optional LOD target overrides: { "lod0": 30000, "lod1": 10000, "lod2": 3000 }
```

Texture sources must be **PNG** (so sizes can be read without decoding). Square power-of-two (2048²) is best.
Files that don't follow the naming are reported and ignored.

**Mesh / material names inside the .glb matter.** The builder picks a material per part from the mesh or
material name (case-insensitive):

| Name contains | Part | Material |
|---|---|---|
| `petal`, `bloom`, `flower`, `head` | petal | sheen + translucency, colour variant albedo / hue shift |
| `leaf`, `stem`, `sepal`, `calyx` | green | standard, never hue-shifted |
| anything else | centre | standard |

## Commands

```bash
node pipeline.mjs build                                   # every folder in raw/ → output/
node pipeline.mjs build --only rose,peony                 # a subset
node pipeline.mjs build --base-url https://cdn.example.com/flowers/   # fill manifest URLs
node pipeline.mjs build --skip-textures                   # geometry only (no toktx needed)
node pipeline.mjs build --src ~/scans --out /tmp/out      # other folders
node pipeline.mjs validate raw/rose/rose.glb              # convention checks + triangle count only
node pipeline.mjs budget                                  # check output/manifest.json against §8.5 (exit 1 if over)
node pipeline.mjs budget path/to/manifest.json --json
node pipeline.mjs selftest                                # generates a 75k-tri sample flower and runs everything
```

npm scripts: `npm run build`, `npm run build:geometry`, `npm run validate -- file.glb`, `npm run budget`, `npm run selftest`.

### What `build` does per flower type

1. **Validate** (bounding box): lowest point at `y = 0` (±2 % of height), the flower over the origin in X/Z,
   taller than wide (`+Y` up; a Z-up export fails), height 0.02–10 units (warns outside 0.2–2; cm/mm exports fail),
   UVs present when maps are supplied. Errors stop that type; warnings are printed.
2. **LODs** with meshoptimizer simplification (`weld` → `simplify`), aiming at the target and never above the max:

   | LOD | Tier | Target | Range |
   |---|---|---|---|
   | `rose_lod0.glb` | High | 35k | 25–40k |
   | `rose_lod1.glb` | Balanced | 12k | 8–15k |
   | `rose_lod2.glb` | Low / first paint | 4k | 2–5k |

   A source already under a LOD's max is kept as-is (no upsampling); under the range's minimum only warns.
3. **Compress**: textures stripped from the GLBs (maps ship separately and are shared by all LODs and colours;
   `--keep-embedded-textures` keeps them), animations/cameras removed, `prune` + `dedup` + **meshopt**
   (`EXT_meshopt_compression`, quantised). drei's `useGLTF` decodes meshopt out of the box.
4. **KTX2** via `toktx`, three sizes per texture (power of two, aspect kept, never upscaled):

   | Tier | Size | File |
   |---|---|---|
   | High | 2048 | `rose_normal_2k.ktx2` |
   | Balanced (canonical) | 1024 | `rose_normal.ktx2` |
   | Low | 512 | `rose_normal_512.ktx2` |

   Normal maps: **UASTC** (`--uastc_quality 2 --uastc_rdo_l 1 --zcmp 18`), linear.
   Albedo: **ETC1S**, sRGB. Roughness/AO/thickness/mask: **ETC1S**, linear. All with mipmaps.
5. **Manifest** `output/manifest.json`: per type the source bounds, each LOD's file/URL/bytes/triangles, each
   map/albedo per tier (file/URL/bytes/size/encoding), tier totals, first-paint and session totals.
6. **Budget** (same as `budget`).

### Budgets (§8.5)

| Check | Sum | Budget |
|---|---|---|
| High per type | LOD0 + all shared maps @2K + the largest albedo @2K | ≤ 2.5 MB |
| Balanced per type | LOD1 + maps @1K + largest albedo @1K | ≤ 800 KB |
| Low per type | LOD2 + maps @512 + largest albedo @512 | ≤ 300 KB |
| First paint | Σ over the palette: LOD2 + maps @512 + **every** albedo @512 | < 3 MB |
| High session | Σ over the palette: High per type | ≤ 15 MB |

`budget` re-reads real file sizes when the files sit next to the manifest, otherwise it trusts the recorded bytes, so a
committed manifest alone can be checked. CI runs it when `assets-pipeline/output/manifest.json` or
`assets-pipeline/manifest.json` exists (see `.github/workflows/ci.yml`); `output/manifest.json` is the one file in
`output/` that git doesn't ignore.

## Publish

1. Upload in **Admin → Builder catalogue → Flower types → 3D assets**: LOD0/1/2 `.glb` and the shared maps, then per
   colour (**Flowers** tab) the `rose_<colour>_albedo.ktx2` (or a hue shift). The panel shows sizes against the
   budgets and a live preview. Uploads go to folder `models` (`.glb`, `.ktx2`, `.png`, `.webp`, ≤ 8 MB each).
   Or host `output/` on the CDN and paste the URLs (`--base-url` fills them into the manifest).
2. Upload the **unsuffixed (1K)** textures. The `_2k` / `_512` siblings are for tier-aware loading: when they are hosted
   next to the 1K file, the builder may swap the suffix for the High / Low tier (naming convention in ASSET_SPEC §6).
3. Leave `modelUrl` (v1) as is; it is the fallback when `lod2Url` is empty.

## Baking maps in Blender

```bash
blender rose_work.blend --background --python assets-pipeline/blender/bake_maps.py -- \
  --high rose_high --low rose_low --name rose --out assets-pipeline/raw/rose --size 2048
```

Writes `rose_normal.png` (16-bit, OpenGL +Y), `rose_ao.png`, `rose_thickness.png` and, if the low mesh has a colour
attribute `hue_mask`, `rose_mask.png`. All options are documented at the top of the script.

**Thickness, the inverted-normal AO trick:** the script duplicates the low poly, flips its normals and bakes AO on the
copy, so AO rays travel *into* the petal. Thin petals are hit almost at once (dark), the stem and cup base are not
(bright). The result is inverted, so the map reads **white = thin = translucent**. `--thickness-distance` (default
2 cm) is the thickness at which a surface counts as fully opaque.

## Hue-mask authoring notes

The hue mask lets one albedo serve several colours (§8.4): the shader rotates hue only where the mask is white.

- **White (1.0)** = petal surface whose hue may shift. **Black (0.0)** = keep: sepals, stem, leaves, stamens, pollen.
  Use soft grey only for a short (2–4 px at 2K) transition at the petal base, never large grey areas.
- Paint it in Blender as a colour attribute called `hue_mask` (Vertex Paint, then the bake script turns it into
  `rose_mask.png`), or paint `rose_mask.png` directly in Texture Paint/Photoshop over the UV layout.
- Same UVs as the albedo. Stored single-channel (red is read); the pipeline encodes it ETC1S linear.
- Hue-shift only works well within one colour family's lightness (blush → peach → lilac). A white or a deep red
  variant needs its own albedo; very different colours should always get their own `rose_<colour>_albedo`.
- Check it in the admin preview at the extremes (−180°/+180°): green parts must not change.

## Legacy v1 compressor

```bash
node compress.mjs            # raw/*.glb → out/*.glb (meshopt + WebP 1024), fails over 300 KB/model or 3 MB total
```

v1 rule recap: origin at the stem base, +Y up (Blender +Z up becomes glTF +Y), apply transforms, name the tintable
material `petal`/`bloom`/`flower`/`head`/`leaf` (tinted with `colourHex` when there is no albedo texture).
