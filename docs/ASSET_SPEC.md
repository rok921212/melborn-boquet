# Bloom flower asset spec (Phase 8)

For 3D artists, scanning studios and whoever buys asset packs. It turns PROJECT_PLAN_v2 Part B (§8.2–8.5) into
deliverable rules. Tools: [`assets-pipeline/`](../assets-pipeline/README.md).

**Goal:** a rendered bouquet should be hard to tell from a photo of the real one on desktop, and a mid-range Android
must still hold 30 fps. Good source assets matter more than any shader.

First flower types: **rose, peony, eucalyptus**.

---

## 1. Deliverables per flower type

| # | File | Notes |
|---|---|---|
| 1 | `rose.glb` (source) **or** `rose_lod0.glb`, `rose_lod1.glb`, `rose_lod2.glb` | Retopologised mesh with UVs. If you only deliver LOD0, the pipeline generates LOD1/LOD2. Hand-made LODs are welcome and preferred for petal cards |
| 2 | `rose_normal.png` | Tangent space, **OpenGL (+Y green)**, 16-bit, baked high → low |
| 3 | `rose_roughness.png` | Linear, grayscale |
| 4 | `rose_ao.png` | Linear, grayscale, baked high → low |
| 5 | `rose_thickness.png` | Linear, grayscale, **white = thin / translucent** |
| 6 | `rose_mask.png` (optional) | Hue mask: white = petal (may shift hue), black = keep (sepals, stem, leaves) |
| 7 | `rose_<colour>_albedo.png` | One per colour sold, e.g. `rose_red_albedo.png`, `rose_white_albedo.png`. sRGB, **no baked lighting or AO** |
| 8 | Reference photos | The real stems photographed under the same diffuse light, front/side/top, with a colour checker |
| 9 | Source files | `.blend` (or equivalent) with high poly, low poly, cage and UVs; licence document |

Maps 2–6 are **shared by every colour** and every LOD of the type (same UVs everywhere). Textures are delivered as
PNG at 2048²; the pipeline makes the 2K/1K/512 KTX2 versions.

## 2. Sourcing (§8.3)

| Option | When | Notes |
|---|---|---|
| **Photogrammetry of the shop's own stems** | Best match to what is sold | RealityScan, Polycam, or a turntable + DSLR. See §2.1 |
| **Buy scanned/sculpted assets** | Quick start | **Licence must allow real-time web distribution** (§8). Most "editorial/render only" licences don't |
| **Commission a 3D artist** | Most consistent hero assets | Send this document, reference photos and the scale/origin rules |

### 2.1 Photogrammetry guidance

- **Light:** fully diffuse, no direct sun or flash. A light tent or overcast daylight; cross-polarised flash
  (polariser on lens and light) is ideal, it removes petal glare so albedo stays clean.
- **Petals are thin and shiny:** expect holes and fused petals. Scan the **cup/head** for shape and colour, then rebuild
  outer petals as clean geometry or cards in Blender. Dulling spray (e.g. scanning spray) is fine for a *shape* pass;
  shoot an unsprayed pass for colour.
- **Capture:** 80–150 photos, 60–80 % overlap, three heights (low, level, top-down) on a turntable; fixed exposure,
  white balance and focus; f/8–f/11; ISO ≤ 400; colour checker in the first frame.
- **Freshness:** scan within an hour of cutting; petals wilt and move between frames. Mount the stem rigidly, no wind.
- **One colour per type is enough for geometry.** Other colours: photograph petals flat (or project photos) for
  albedo only.
- Cleanup: remove the turntable and mount, fill holes, fix fused petals, then **retopologise** (§3).

## 3. Geometry

### 3.1 Scale, origin, orientation (unchanged v1 convention)

- **Stem base at `0, 0, 0`.** The lowest point of the model is the cut end of the stem, at y = 0.
- **Flower faces +Y** (glTF up). In Blender the head points +Z; the glTF exporter's "+Y Up" converts it.
- **Units:** builder units ≈ metres. A focal flower head (rose, peony) is ≈ 0.42 units wide (slots sit on a unit
  dome); stem length about 0.5–0.7. The pipeline rejects heights under 0.02 or over 10 (a cm/mm export) and warns
  outside 0.2–2.
- **Apply all transforms** (Blender: Ctrl+A → All Transforms) before export. No parenting offsets, no animations,
  cameras or lights.
- Stem roughly vertical; a natural lean is fine (the bounding-box centre should stay within ¼ of the height of the Y
  axis).

### 3.2 Triangle targets (§8.5)

| LOD | Tier | Triangles | Textures | Material in the builder |
|---|---|---|---|---|
| LOD0 | High (desktop, recent iPhone) | **25–40k** | 2K | Physical + sheen + fake translucency |
| LOD1 | Balanced (mid-range phone) | **8–15k** | 1K | Standard + sheen |
| LOD2 | Low (weak devices, first paint) | **2–5k** | 512 | Standard |

Greenery (eucalyptus, gypsophila filler) may sit below the minimum.

### 3.3 Retopology

- Quads/tris with even density; spend triangles on the **silhouette and petal edges**, not flat inner surfaces.
- Petals are single-sided surfaces with real curl and edge waviness modelled in; **no solidify** on LOD1/LOD2 (the
  builder renders petals double-sided). LOD0 may have thickness on the outer cup petals only.
- Remove interior/hidden faces (inside the closed cup, stem inside the head).
- Separate material slots: `petal` (tintable/hue-shift), `leaf`, `stem`, `centre`. Keep material count ≤ 4.
- **UVs:** one non-overlapping UV map (UV0) shared by all LODs where possible; 4–8 px padding at 2K; petals packed
  large (they matter most), stem small. Mirror/overlap only identical leaves, and then not for the AO bake.

### 3.4 Petal cards vs geometry

| Use real geometry for | Use alpha-tested cards for |
|---|---|
| The main cup and the inner petals | Frilly edges, ruffles, outer torn petals |
| Anything seen at the silhouette from the default camera | Gypsophila sprays, tiny florets, fine eucalyptus twigs |
| Sepals and the leaf midrib | Background leaves on LOD1/LOD2 |

Cards: alpha in the albedo's alpha channel, **alpha test at 0.5** (no blended transparency), cut tight to reduce
overdraw, double-sided. LOD2 may replace whole outer petal rings with 2–4 cards.

## 4. Materials and PBR maps

| Map | Colour space | Content | Encoded as |
|---|---|---|---|
| Albedo (per colour) | sRGB | Diffuse colour only: no shadows, AO, highlights. Natural base-to-tip gradient and veins kept | KTX2 ETC1S |
| Normal | Linear | Tangent space OpenGL (+Y), baked high → low | KTX2 **UASTC** |
| Roughness | Linear | Petals ≈ 0.45–0.65, leaves 0.35–0.55, stem 0.5–0.7 | KTX2 ETC1S |
| AO | Linear | Baked high → low, cavity contact (petal overlaps) | KTX2 ETC1S |
| Thickness | Linear | **White = thin (light passes), black = thick**. Petal edges near white, cup base and stem near black | KTX2 ETC1S |
| Hue mask | Linear | White = may hue-shift; black = keep | KTX2 ETC1S |

No metalness map (flowers are dielectric, metalness 0). Petal velvet comes from the builder's sheen
(`sheen 0.7, sheenRoughness 0.45`), so don't paint sheen into the albedo.

## 5. Baking

Bake from the high poly to LOD0 with [`assets-pipeline/blender/bake_maps.py`](../assets-pipeline/blender/bake_maps.py):

```bash
blender rose_work.blend --background --python assets-pipeline/blender/bake_maps.py -- \
  --high rose_high --low rose_low --name rose --out assets-pipeline/raw/rose --size 2048
```

- Normal: tangent space, cage extrusion ≈ 1 cm, ray distance ≈ 2 cm (tune per scan).
- AO: high → low, AO distance ≈ 10 cm.
- Thickness: **inverted-normal AO trick**: duplicate the low poly, flip normals, bake AO on it with a short distance
  (≈ 2 cm, the max thickness of interest), invert. Thin petals → white.
- Hue mask: paint a colour attribute `hue_mask` (white petals, black elsewhere) and the script bakes it, or paint the
  PNG directly. Authoring notes: [`assets-pipeline/README.md` → Hue-mask authoring notes](../assets-pipeline/README.md#hue-mask-authoring-notes).

## 6. Naming and delivery

Lowercase, ASCII, `_` separators, the flower type name first:

| File | Purpose |
|---|---|
| `rose_lod0.glb`, `rose_lod1.glb`, `rose_lod2.glb` | LODs (meshopt, no embedded textures) |
| `rose_normal.ktx2`, `rose_roughness.ktx2`, `rose_ao.ktx2`, `rose_thickness.ktx2`, `rose_mask.ktx2` | Shared maps, **1K = canonical** (stored in the admin) |
| `rose_red_albedo.ktx2`, `rose_white_albedo.ktx2` | Per-colour albedo (1K) |
| `rose_normal_2k.ktx2`, `rose_normal_512.ktx2`, `rose_red_albedo_2k.ktx2`, … | Tier siblings: same name + `_2k` / `_512` before `.ktx2` |

The admin stores one URL per map (FlowerType: `lod0Url, lod1Url, lod2Url, normalMapUrl, roughnessMapUrl, aoMapUrl,
thicknessMapUrl, maskMapUrl`; FlowerVariant: `albedoUrl` or `hueShiftDeg`). Upload the canonical 1K files. When
the `_2k` / `_512` siblings are hosted next to them, tier-aware loaders can derive the URLs by suffix.

Run `node pipeline.mjs build` and commit or attach `output/manifest.json`; CI checks it against the budgets.

## 7. Budgets (§8.5)

| | Limit |
|---|---|
| High per flower type (LOD0 + 2K maps + one albedo) | ≤ 2.5 MB |
| Balanced per flower type (LOD1 + 1K maps + one albedo) | ≤ 800 KB |
| Low per flower type (LOD2 + 512 maps + one albedo) | ≤ 300 KB |
| First paint (LOD2 + 512 maps + all albedos, whole palette) | < 3 MB |
| High session (whole palette at High, streamed) | ≤ 15 MB |
| Single upload in the admin (`models` folder) | ≤ 8 MB |

## 8. Licence checklist (bought or commissioned assets)

A `.glb` or texture served to browsers **can be downloaded by anyone**. Before buying or accepting an asset, confirm
in writing:

- [ ] **Real-time / interactive use in a web application is allowed** (not just rendered stills or video).
- [ ] **Distribution of the model and textures in a downloadable runtime format (glTF/GLB, KTX2) is allowed**, i.e. the
      licence doesn't forbid making the files "accessible to end users" or require DRM/encryption.
- [ ] **Commercial use** for selling products (bouquets) is allowed, with no per-sale royalty.
- [ ] **Unlimited end users / page views** (no seat or impression caps) or the cap fits our traffic.
- [ ] **Modification allowed** (retopology, decimation, LODs, texture recolouring, compression).
- [ ] **Perpetual and worldwide**, survives the seller closing their store.
- [ ] Use in **marketing renders, social posts and order thumbnails** is allowed.
- [ ] **No attribution required**, or the required credit is recorded (footer/credits page).
- [ ] Not "editorial only", not AI-training-restricted in a way that conflicts with our use, no third-party trademarks.
- [ ] For commissions: **copyright assigned to Bloom** (or an exclusive, perpetual licence), including source files
      and scans; the artist may show it in a portfolio.
- [ ] For scans: the stems are ours; no third-party arrangements or packaging are visible in the textures.
- [ ] Licence PDF/receipt stored with the source files, asset name, seller, order number, date.

Examples that usually **fail**: "Standard" stock licences that forbid "real-time distribution of the source files",
Unreal-/Unity-store-only licences (engine-bound), editorial licences. CC-BY is OK with credit; CC-BY-NC is **not**
(commercial use); CC0 is ideal.

## 9. Acceptance checklist (per flower type)

Run `node pipeline.mjs validate rose.glb`, `node pipeline.mjs build --only rose`, then check in **Admin → Builder
catalogue → Flower types → 3D assets** (preview) and in `/builder`.

**Geometry**
- [ ] `validate` passes: stem base at y = 0, centred on the Y axis, head +Y, sensible scale; no warnings left unexplained.
- [ ] LOD0 25–40k, LOD1 8–15k, LOD2 2–5k triangles (greenery may be lower); `manifest.json` shows them.
- [ ] No holes, fused petals, interior faces or flipped normals; petal edges read correctly at LOD2 from 1.5 m.
- [ ] All transforms applied; no animations, cameras, lights; ≤ 4 materials, `petal` material named.
- [ ] One non-overlapping UV map shared by all LODs; textures don't swim between LODs.

**Textures**
- [ ] Albedo has no baked lighting/AO/highlights; colour matches the reference photo (colour checker) under the studio
      HDRI.
- [ ] Normal map is OpenGL (+Y): bumps don't look inverted under the turntable light.
- [ ] Thickness is white on thin petal edges, dark at the cup base and stem; a back-lit petal glows, the stem doesn't.
- [ ] Hue mask (if any) keeps sepals/stem/leaves unchanged at −180°/+180°.
- [ ] One albedo per colour sold (or an approved hue shift), named `rose_<colour>_albedo`.

**Performance**
- [ ] `node pipeline.mjs budget` passes (High ≤ 2.5 MB, Balanced ≤ 800 KB, Low ≤ 300 KB; palette first paint < 3 MB).
- [ ] `/builder` on a mid-range Android holds ≥ 30 fps with 25 stems of this type at Balanced.

**Look**
- [ ] Side-by-side with the reference photo at the default camera: hard to tell apart on desktop (High).
- [ ] Twelve instances with colour jitter don't look cloned.

**Paperwork**
- [ ] Licence checklist (§8) complete and filed; source files archived.
