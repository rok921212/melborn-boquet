"""
Bloom — bake normal, AO and thickness maps from a high-poly flower onto its low-poly (LOD0) mesh.
PROJECT_PLAN_v2 §8.3 step 2, docs/ASSET_SPEC.md §5.

Run headless with Blender 3.6+ / 4.x (Cycles):

    blender rose_work.blend --background --python assets-pipeline/blender/bake_maps.py -- \
        --high rose_high --low rose_low --name rose --out assets-pipeline/raw/rose --size 2048

Options (after the `--`):
    --high NAME          high-poly object (scan / sculpt)                                [required]
    --low NAME           low-poly retopologised object with non-overlapping UVs (UV map 0) [required]
    --name NAME          flower type name used in file names (rose → rose_normal.png)   [required]
    --out DIR            output folder (the pipeline's raw/<type>/ folder)               [default: //baked]
    --size N             bake resolution, square power of two                            [default: 2048]
    --extrusion M        cage extrusion in metres for selected-to-active bakes            [default: 0.01]
    --ray-distance M     max ray distance for selected-to-active                         [default: 0.02]
    --ao-distance M      AO distance (world AO setting)                                  [default: 0.1]
    --thickness-distance M  max petal thickness the inverted-AO trick can "see"            [default: 0.02]
    --samples N          Cycles samples for AO/thickness                                 [default: 128]
    --mask-attribute NAME   also bake a hue mask from this colour attribute on the low mesh (optional,
                         white = petal (hue-shifted), black = keep e.g. sepals/stem)    [default: hue_mask]
    --margin N           bake margin in pixels                                           [default: 16]

Outputs (16-bit PNG for normal, 8-bit for the rest) into --out:
    <name>_normal.png     tangent-space, OpenGL (+Y) convention as glTF expects
    <name>_ao.png         ambient occlusion (high → low)
    <name>_thickness.png  white = thin / translucent, black = thick (see "thickness" below)
    <name>_mask.png       only when the low mesh has the colour attribute named by --mask-attribute

Thickness ("inverted-normal AO trick"):
    1. Duplicate the LOW mesh and flip its normals, so AO rays are cast *into* the petal.
    2. Bake AO on the flipped copy with the AO distance set to the maximum thickness of interest.
       Where the petal is thin, inward rays hit the opposite surface almost immediately → dark;
       where it is thick (stem, cup base) rays travel further → bright.
    3. Invert the result, so the map reads white = thin = lets light through. The builder's fake
       subsurface term multiplies the back-light by this value.
    The flipped duplicate is deleted afterwards; the .blend file is not saved.

Roughness is authored by hand (or from the scan's albedo/specular) — bake it separately if needed.
Albedo per colour is photo-sourced/projected; export one PNG per colour as <name>_<colour>_albedo.png.

Then run:  cd assets-pipeline && node pipeline.mjs build --only <name>
"""

import argparse
import os
import sys

import bpy  # type: ignore  (only available inside Blender)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="bake_maps.py")
    p.add_argument("--high", required=True)
    p.add_argument("--low", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--out", default="//baked")
    p.add_argument("--size", type=int, default=2048)
    p.add_argument("--extrusion", type=float, default=0.01)
    p.add_argument("--ray-distance", type=float, default=0.02)
    p.add_argument("--ao-distance", type=float, default=0.1)
    p.add_argument("--thickness-distance", type=float, default=0.02)
    p.add_argument("--samples", type=int, default=128)
    p.add_argument("--mask-attribute", default="hue_mask")
    p.add_argument("--margin", type=int, default=16)
    return p.parse_args(argv)


def fail(msg):
    print(f"bake_maps.py: {msg}", file=sys.stderr)
    sys.exit(1)


def get_object(name):
    ob = bpy.data.objects.get(name)
    if ob is None or ob.type != "MESH":
        fail(f"no mesh object called {name!r} (objects: {[o.name for o in bpy.data.objects if o.type == 'MESH']})")
    return ob


def new_image(name, size, float_buffer=False, non_color=True):
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, width=size, height=size, alpha=False, float_buffer=float_buffer)
    img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
    return img


def ensure_material(ob):
    if not ob.data.materials:
        ob.data.materials.append(bpy.data.materials.new(f"{ob.name}_bake"))
    for slot in ob.material_slots:
        if slot.material is None:
            slot.material = bpy.data.materials.new(f"{ob.name}_bake")
        slot.material.use_nodes = True


def set_bake_target(ob, img):
    """Cycles bakes into the active Image Texture node of every material on the target object."""
    nodes_added = []
    for slot in ob.material_slots:
        tree = slot.material.node_tree
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        node.select = True
        tree.nodes.active = node
        nodes_added.append((tree, node))
    return nodes_added


def clear_bake_target(nodes_added):
    for tree, node in nodes_added:
        tree.nodes.remove(node)


def select_only(*objs, active):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_set(False)
        o.hide_render = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def save_png(img, path, depth="8"):
    scene = bpy.context.scene
    settings = scene.render.image_settings
    settings.file_format = "PNG"
    settings.color_mode = "RGB"
    settings.color_depth = depth
    img.save_render(path, scene=scene)
    print(f"  wrote {path}")


def bake(type_, *, selected_to_active, args, **kw):
    bpy.ops.object.bake(
        type=type_,
        use_selected_to_active=selected_to_active,
        cage_extrusion=args.extrusion if selected_to_active else 0.0,
        max_ray_distance=args.ray_distance if selected_to_active else 0.0,
        margin=args.margin,
        use_clear=True,
        **kw,
    )


def main():
    args = parse_args()
    if args.size & (args.size - 1):
        fail("--size must be a power of two")
    high = get_object(args.high)
    low = get_object(args.low)
    if not low.data.uv_layers:
        fail(f"{low.name} has no UV map; unwrap it first (non-overlapping UVs in UV map 0)")

    out_dir = bpy.path.abspath(args.out)
    os.makedirs(out_dir, exist_ok=True)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = args.samples
    # CPU is the safe headless default; set Preferences → System → Cycles device and change this to "GPU" for speed.
    scene.cycles.device = "CPU"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("bake_world")
    ensure_material(low)

    print(f"Baking {args.name}: {high.name} → {low.name} at {args.size}px into {out_dir}")

    # 1. Normal (tangent space, OpenGL/+Y green as glTF expects).
    img = new_image(f"{args.name}_normal", args.size, float_buffer=True)
    added = set_bake_target(low, img)
    select_only(high, low, active=low)
    bake("NORMAL", selected_to_active=True, args=args, normal_space="TANGENT", normal_r="POS_X", normal_g="POS_Y", normal_b="POS_Z")
    clear_bake_target(added)
    save_png(img, os.path.join(out_dir, f"{args.name}_normal.png"), depth="16")

    # 2. Ambient occlusion from the high poly.
    scene.world.light_settings.distance = args.ao_distance
    img = new_image(f"{args.name}_ao", args.size)
    added = set_bake_target(low, img)
    select_only(high, low, active=low)
    bake("AO", selected_to_active=True, args=args)
    clear_bake_target(added)
    save_png(img, os.path.join(out_dir, f"{args.name}_ao.png"))

    # 3. Thickness via inverted-normal AO on a flipped duplicate of the low poly.
    bpy.ops.object.select_all(action="DESELECT")
    dup = low.copy()
    dup.data = low.data.copy()
    dup.name = f"{low.name}_thickness_tmp"
    scene.collection.objects.link(dup)
    select_only(dup, active=dup)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.flip_normals()
    bpy.ops.object.mode_set(mode="OBJECT")
    high_was_hidden = high.hide_render
    low_was_hidden = low.hide_render
    high.hide_render = True  # only the flipped shell should occlude itself
    low.hide_render = True
    scene.world.light_settings.distance = args.thickness_distance
    img = new_image(f"{args.name}_thickness", args.size)
    added = set_bake_target(dup, img)
    bake("AO", selected_to_active=False, args=args)
    clear_bake_target(added)
    # Invert: thin (occluded, dark) → white.
    px = list(img.pixels)
    for i in range(0, len(px), 4):
        px[i] = 1.0 - px[i]
        px[i + 1] = 1.0 - px[i + 1]
        px[i + 2] = 1.0 - px[i + 2]
    img.pixels[:] = px
    img.update()
    save_png(img, os.path.join(out_dir, f"{args.name}_thickness.png"))
    high.hide_render = high_was_hidden
    low.hide_render = low_was_hidden
    bpy.data.objects.remove(dup, do_unlink=True)

    # 4. Optional hue mask from a colour attribute painted on the low poly (white = petal).
    attr = low.data.color_attributes.get(args.mask_attribute) if hasattr(low.data, "color_attributes") else None
    if attr is not None:
        img = new_image(f"{args.name}_mask", args.size)
        added = []
        for slot in low.material_slots:
            tree = slot.material.node_tree
            col = tree.nodes.new("ShaderNodeVertexColor")
            col.layer_name = args.mask_attribute
            emit = tree.nodes.new("ShaderNodeEmission")
            out = tree.nodes.new("ShaderNodeOutputMaterial")
            tree.links.new(col.outputs["Color"], emit.inputs["Color"])
            tree.links.new(emit.outputs["Emission"], out.inputs["Surface"])
            prev_active_output = next((n for n in tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output and n != out), None)
            out.is_active_output = True
            added.append((tree, [col, emit, out], prev_active_output))
        targets = set_bake_target(low, img)
        select_only(low, active=low)
        bake("EMIT", selected_to_active=False, args=args)
        clear_bake_target(targets)
        for tree, nodes, prev in added:
            for n in nodes:
                tree.nodes.remove(n)
            if prev is not None:
                prev.is_active_output = True
        save_png(img, os.path.join(out_dir, f"{args.name}_mask.png"))
    else:
        print(f"  (no colour attribute {args.mask_attribute!r} on {low.name}: hue mask not baked; paint it or author {args.name}_mask.png by hand)")

    print("Done. Next: node pipeline.mjs build --only", args.name)


if __name__ == "__main__":
    main()
