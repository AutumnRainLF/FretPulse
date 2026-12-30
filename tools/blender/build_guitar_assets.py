"""
Headless Blender 4.5 script to generate lean PBR glTF 2.0 (.glb) assets for FretPulse 3D highway.

Bakes organic, glare-free PBR textures via numpy directly into guitar_neck.glb:
  - RosewoodAlbedo (512x512)       : deep oiled Indian rosewood grain + subtle edge darkening
  - RosewoodNormal (512x512)       : tangent-space wood-pore normal map
  - RosewoodRoughness (512x512)    : satin wood roughness (0.56..0.78)
  - BrushedMetalRoughness (256x256): fine satin brushed metal roughness (0.38..0.56)

Outputs under <repo>/public/models/:
  - guitar_neck.glb   (beveled rosewood neck + cream bindings + bone nut + inlays + pickup + bridge)
  - note_gem.glb      (chamfered hexagonal pick gem with satin GemBody & GemRim materials)
  - chord_bar.glb     (beveled chord strike bar with satin ChordBody & ChordCap materials)

Run:
  E:\\Agy\\Environment\\blender\\blender.exe --background --python e:\\Agy\\Project\\guitar\\tools\\blender\\build_guitar_assets.py
"""

import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "public", "models")
TEX_CACHE = os.path.join(SCRIPT_DIR, "_tex_cache")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_CACHE, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_image_from_rgba(name, rgba_u8, colorspace="sRGB", save_jpg=False):
    h, w, _ = rgba_u8.shape
    ext = "jpg" if save_jpg else "png"
    path = os.path.join(TEX_CACHE, f"{name}.{ext}")

    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    # Blender expects float32 pixels flattened bottom-to-top
    f = (rgba_u8.astype(np.float32) / 255.0).ravel()
    img.pixels.foreach_set(f)
    img.filepath_raw = path
    img.file_format = "JPEG" if save_jpg else "PNG"
    img.save()

    reloaded = bpy.data.images.load(path)
    reloaded.name = name
    reloaded.colorspace_settings.name = colorspace
    reloaded.pack()
    return reloaded


def generate_rosewood_textures(size=512):
    rng = np.random.default_rng(2026)
    y = np.linspace(0.0, 1.0, size, endpoint=False)[:, None]
    x = np.linspace(0.0, 1.0, size, endpoint=False)[None, :]

    # Smooth longitudinal wave distortion (periodic in Y so scrolling tiles seamlessly)
    tau = 2.0 * np.pi
    warp = (
        0.045 * np.sin(tau * y * 1.0 + 1.8 * x)
        + 0.022 * np.sin(tau * y * 2.0 - 3.6 * x + 0.9)
        + 0.010 * np.cos(tau * y * 3.0 + 7.2 * x)
    )
    rings = 0.5 + 0.5 * np.sin((x * 16.0 + warp * 9.0) * tau)
    fine_grain = 0.5 + 0.5 * np.sin((x * 64.0 + warp * 18.0 + 0.35 * np.sin(tau * y * 2.0)) * tau)

    # Organic rosewood pore streaks (stretched along Y, periodic via vertical smoothing)
    raw_noise = rng.normal(0.0, 1.0, (size, size)).astype(np.float32)
    # Simple separable wrap blur along Y to form fine wood pores
    kernel = np.ones(15, dtype=np.float32) / 15.0
    pores = np.zeros_like(raw_noise)
    for k in range(-7, 8):
        pores += np.roll(raw_noise, k, axis=0) * kernel[k + 7]
    pores = np.clip((pores + 0.55) / 1.1, 0.0, 1.0)
    pore_pits = np.clip((0.36 - pores) * 2.6, 0.0, 1.0)

    # Height field for normal map & roughness variation
    height = 0.55 * rings + 0.25 * fine_grain - 0.55 * pore_pits
    height = (height - height.min()) / max(1e-5, (height.max() - height.min()))

    # Edge darkening vignette along X (fretboard sides slightly deeper oiled rosewood)
    edge = 1.0 - 0.22 * np.power(np.abs(x * 2.0 - 1.0), 1.8)

    # Warm deep Indian rosewood palette (anti-glare satin chocolate-burgundy)
    dark_col = np.array([0.095, 0.052, 0.038], dtype=np.float32)
    mid_col = np.array([0.165, 0.096, 0.068], dtype=np.float32)
    light_col = np.array([0.235, 0.142, 0.098], dtype=np.float32)

    t = np.clip(rings * 0.65 + fine_grain * 0.35, 0.0, 1.0)[..., None]
    rgb = dark_col + (mid_col - dark_col) * t + (light_col - mid_col) * (t * t * 0.6)
    rgb *= (1.0 - 0.38 * pore_pits[..., None])
    rgb *= edge[..., None]

    albedo_u8 = np.zeros((size, size, 4), dtype=np.uint8)
    albedo_u8[..., :3] = np.clip(rgb * 255.0, 0, 255).astype(np.uint8)
    albedo_u8[..., 3] = 255

    # Satin oiled-wood roughness (0.56..0.78; pores are rougher 0.78)
    rough = 0.56 + 0.14 * (1.0 - rings) + 0.10 * pore_pits
    rough_u8 = np.zeros((size, size, 4), dtype=np.uint8)
    r_ch = np.clip(rough * 255.0, 0, 255).astype(np.uint8)
    rough_u8[..., 0] = r_ch
    rough_u8[..., 1] = r_ch
    rough_u8[..., 2] = r_ch
    rough_u8[..., 3] = 255

    # Tangent-space normal map from wrapped height gradients
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 1.4
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.75
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    norm_u8 = np.zeros((size, size, 4), dtype=np.uint8)
    norm_u8[..., 0] = np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    norm_u8[..., 1] = np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    norm_u8[..., 2] = np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    norm_u8[..., 3] = 255

    img_albedo = make_image_from_rgba("RosewoodAlbedo", albedo_u8, "sRGB", save_jpg=True)
    img_rough = make_image_from_rgba("RosewoodRoughness", rough_u8, "Non-Color", save_jpg=True)
    img_norm = make_image_from_rgba("RosewoodNormal", norm_u8, "Non-Color", save_jpg=False)
    return img_albedo, img_rough, img_norm


def generate_brushed_metal_roughness(size=256):
    rng = np.random.default_rng(8080)
    # Fine horizontal brushed streaks
    raw = rng.normal(0.0, 1.0, (size, size)).astype(np.float32)
    streaks = np.zeros_like(raw)
    for k in range(-9, 10):
        streaks += np.roll(raw, k, axis=1) / 19.0
    streaks = np.clip((streaks + 0.45) / 0.9, 0.0, 1.0)
    # Satin glare-free brushed metal roughness (0.38..0.56)
    rough = 0.38 + 0.18 * streaks
    u8 = np.zeros((size, size, 4), dtype=np.uint8)
    ch = np.clip(rough * 255.0, 0, 255).astype(np.uint8)
    u8[..., 0] = ch
    u8[..., 1] = ch
    u8[..., 2] = ch
    u8[..., 3] = 255
    return make_image_from_rgba("BrushedMetalRoughness", u8, "Non-Color", save_jpg=True)


def make_pbr_mat(name, base_color, metallic=0.0, roughness=0.52, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_rosewood_pbr_mat(img_albedo, img_rough, img_norm):
    mat = bpy.data.materials.new(name="RosewoodDeck")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = 0.03

    tex_c = nt.nodes.new("ShaderNodeTexImage")
    tex_c.image = img_albedo
    nt.links.new(tex_c.outputs["Color"], bsdf.inputs["Base Color"])

    tex_r = nt.nodes.new("ShaderNodeTexImage")
    tex_r.image = img_rough
    nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = img_norm
    norm_node = nt.nodes.new("ShaderNodeNormalMap")
    norm_node.inputs["Strength"].default_value = 0.35
    nt.links.new(tex_n.outputs["Color"], norm_node.inputs["Color"])
    nt.links.new(norm_node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_brushed_metal_mat(name, base_color, metallic, img_rough):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    tex_r = nt.nodes.new("ShaderNodeTexImage")
    tex_r.image = img_rough
    nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    return mat


def assign_box_uvs(bm, sx, sy, sz, tile_y=1.0):
    uv_layer = bm.loops.layers.uv.verify()
    inv_x = 1.0 / max(1e-4, sx)
    inv_y = 1.0 / max(1e-4, sy)
    inv_z = 1.0 / max(1e-4, sz)
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u = co.x * inv_x + 0.5
                v = (co.y * inv_y + 0.5) * tile_y
            elif ax >= ay:
                u = co.y * inv_y + 0.5
                v = co.z * inv_z + 0.5
            else:
                u = co.x * inv_x + 0.5
                v = co.z * inv_z + 0.5
            loop[uv_layer].uv = (u, v)


def add_beveled_box(name, size, location, bevel_width=0.03, segments=2, mat=None, tile_y=1.0):
    sx, sy, sz = size
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    if bevel_width > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            segments=segments,
            affect='EDGES',
            clamp_overlap=True,
        )
    bm.normal_update()
    assign_box_uvs(bm, sx, sy, sz, tile_y=tile_y)
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    obj.location = Vector(location)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def export_glb(filename, image_format="AUTO"):
    out_path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
        export_cameras=False,
        export_lights=False,
        export_image_format=image_format,
        export_image_quality=85,
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"[FretPulse Blender] Exported {out_path} ({size_kb:.1f} KB)")


def build_guitar_neck():
    clear_scene()

    img_albedo, img_rough, img_norm = generate_rosewood_textures(512)
    img_metal_rough = generate_brushed_metal_roughness(256)

    mat_rosewood = make_rosewood_pbr_mat(img_albedo, img_rough, img_norm)
    mat_binding = make_pbr_mat(
        "CreamBinding",
        base_color=(0.76, 0.72, 0.65, 1.0),
        metallic=0.04,
        roughness=0.48,
    )
    mat_bone = make_pbr_mat(
        "BoneNut",
        base_color=(0.86, 0.82, 0.75, 1.0),
        metallic=0.02,
        roughness=0.42,
    )
    mat_pearl = make_pbr_mat(
        "PearlInlay",
        base_color=(0.68, 0.74, 0.80, 1.0),
        metallic=0.28,
        roughness=0.36,
    )
    mat_chrome = make_brushed_metal_mat(
        "BrushedChrome",
        base_color=(0.62, 0.66, 0.71, 1.0),
        metallic=0.78,
        img_rough=img_metal_rough,
    )
    mat_pickup_body = make_pbr_mat(
        "PickupBody",
        base_color=(0.045, 0.05, 0.06, 1.0),
        metallic=0.14,
        roughness=0.48,
    )
    mat_pickup_ring = make_brushed_metal_mat(
        "PickupBezel",
        base_color=(0.14, 0.16, 0.20, 1.0),
        metallic=0.42,
        img_rough=img_metal_rough,
    )
    mat_dark_slot = make_pbr_mat(
        "DarkRail",
        base_color=(0.025, 0.03, 0.038, 1.0),
        metallic=0.15,
        roughness=0.72,
    )

    neck_center_y = 13.8

    # Main beveled rosewood fretboard slab with tiled organic PBR grain UVs
    add_beveled_box(
        "FretboardDeck",
        size=(6.2, 36.0, 0.36),
        location=(0.0, neck_center_y, -0.22),
        bevel_width=0.045,
        segments=2,
        mat=mat_rosewood,
        tile_y=3.0,
    )

    add_beveled_box(
        "NeckCore",
        size=(5.4, 35.6, 0.24),
        location=(0.0, neck_center_y, -0.44),
        bevel_width=0.04,
        segments=1,
        mat=mat_dark_slot,
    )

    for side in (-1.0, 1.0):
        add_beveled_box(
            f"Binding_{'L' if side < 0 else 'R'}",
            size=(0.16, 36.05, 0.41),
            location=(side * 3.12, neck_center_y, -0.19),
            bevel_width=0.025,
            segments=2,
            mat=mat_binding,
        )

    add_beveled_box(
        "BoneNut",
        size=(6.22, 0.22, 0.18),
        location=(0.0, 30.5, 0.01),
        bevel_width=0.02,
        segments=2,
        mat=mat_bone,
    )

    inlay_positions_z_three = [-4.2, -9.2, -14.2, -19.2, -24.2]
    for i, zt in enumerate(inlay_positions_z_three):
        yb = -zt
        mesh = bpy.data.meshes.new(f"Inlay_{i}_Mesh")
        obj = bpy.data.objects.new(f"Inlay_{i}", mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()
        w_front = 0.62 if i % 2 == 0 else 0.46
        w_back = 0.44 if i % 2 == 0 else 0.34
        d = 0.32
        v0 = bm.verts.new((-w_front, -d, -0.008))
        v1 = bm.verts.new((w_front, -d, -0.008))
        v2 = bm.verts.new((w_back, d, -0.008))
        v3 = bm.verts.new((-w_back, d, -0.008))
        v4 = bm.verts.new((-w_front, -d, 0.012))
        v5 = bm.verts.new((w_front, -d, 0.012))
        v6 = bm.verts.new((w_back, d, 0.012))
        v7 = bm.verts.new((-w_back, d, 0.012))
        bm.faces.new((v0, v1, v2, v3))
        bm.faces.new((v4, v7, v6, v5))
        bm.faces.new((v0, v4, v5, v1))
        bm.faces.new((v1, v5, v6, v2))
        bm.faces.new((v2, v6, v7, v3))
        bm.faces.new((v3, v7, v4, v0))
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.005, segments=1, affect='EDGES', clamp_overlap=True)
        bm.normal_update()
        assign_box_uvs(bm, 1.3, 0.7, 0.04)
        bm.to_mesh(mesh)
        bm.free()
        obj.location = Vector((0.0, yb, -0.036))
        obj.data.materials.append(mat_pearl)

    add_beveled_box(
        "PickupBezel",
        size=(6.05, 1.35, 0.09),
        location=(0.0, -0.15, -0.045),
        bevel_width=0.02,
        segments=2,
        mat=mat_pickup_ring,
    )
    for bobbin_y in (0.18, -0.48):
        add_beveled_box(
            f"PickupBobbin_{bobbin_y:.2f}",
            size=(5.65, 0.52, 0.10),
            location=(0.0, bobbin_y, -0.038),
            bevel_width=0.018,
            segments=1,
            mat=mat_pickup_body,
        )
        for s_idx in range(6):
            sx = -2.5 + s_idx * 1.0
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=12,
                radius=0.095,
                depth=0.06,
                location=(sx, bobbin_y, 0.005),
            )
            pole = bpy.context.active_object
            pole.name = f"Pole_{bobbin_y:.2f}_{s_idx}"
            pole.data.materials.append(mat_chrome)
            for poly in pole.data.polygons:
                poly.use_smooth = True

    add_beveled_box(
        "BridgeBar",
        size=(6.2, 0.44, 0.16),
        location=(0.0, -1.45, -0.015),
        bevel_width=0.025,
        segments=2,
        mat=mat_chrome,
    )
    for s_idx in range(6):
        sx = -2.5 + s_idx * 1.0
        add_beveled_box(
            f"Saddle_{s_idx}",
            size=(0.36, 0.24, 0.11),
            location=(sx, -1.45, 0.04),
            bevel_width=0.015,
            segments=1,
            mat=mat_chrome,
        )

    for side in (-1.0, 1.0):
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=12,
            radius=0.14,
            depth=0.22,
            location=(side * 2.86, -1.45, -0.01),
        )
        stud = bpy.context.active_object
        stud.name = f"BridgeStud_{'L' if side < 0 else 'R'}"
        stud.data.materials.append(mat_chrome)
        for poly in stud.data.polygons:
            poly.use_smooth = True

    export_glb("guitar_neck.glb", image_format="AUTO")


def build_note_gem():
    """
    3-layer sculpted hexagonal guitar pick crystal (~0.84 x 0.34 x 0.72 in Three.js X, Y, Z):
      - NoteGemBase : dark brushed-metal beveled cradle base
      - NoteGemBody : domed faceted hexagonal crystal crown (tinted per string in Three.js)
      - NoteGemRim  : glowing precision waist collar
    """
    clear_scene()

    mat_base = make_pbr_mat(
        "GemBase",
        base_color=(0.06, 0.08, 0.11, 1.0),
        metallic=0.72,
        roughness=0.45,
    )
    mat_body = make_pbr_mat(
        "GemBody",
        base_color=(0.22, 0.72, 0.94, 1.0),
        metallic=0.16,
        roughness=0.24,
        emission=(0.22, 0.72, 0.94, 1.0),
        emission_strength=0.18,
    )
    mat_rim = make_pbr_mat(
        "GemRim",
        base_color=(0.82, 0.88, 0.95, 1.0),
        metallic=0.82,
        roughness=0.22,
    )

    # Slightly rounded guitar-pick hexagonal profile in X-Y (maps to X-Z in Three.js)
    pts = [
        (-0.42, -0.06),
        (-0.26, -0.34),
        (0.26, -0.34),
        (0.42, -0.06),
        (0.24, 0.34),
        (-0.24, 0.34),
    ]
    n = len(pts)

    # 1. Dark brushed metal cradle base (z = -0.15..-0.07)
    base_mesh = bpy.data.meshes.new("NoteGemBase_Mesh")
    base_obj = bpy.data.objects.new("NoteGemBase", base_mesh)
    bpy.context.collection.objects.link(base_obj)
    bmb = bmesh.new()
    b_bot = [bmb.verts.new((x * 1.04, y * 1.04, -0.15)) for x, y in pts]
    b_top = [bmb.verts.new((x * 1.07, y * 1.07, -0.07)) for x, y in pts]
    bmb.faces.new(list(reversed(b_bot)))
    bmb.faces.new(b_top)
    for i in range(n):
        j = (i + 1) % n
        bmb.faces.new((b_bot[i], b_bot[j], b_top[j], b_top[i]))
    bmesh.ops.bevel(bmb, geom=list(bmb.edges), offset=0.016, segments=1, affect='EDGES', clamp_overlap=True)
    bmb.to_mesh(base_mesh)
    bmb.free()
    for poly in base_mesh.polygons:
        poly.use_smooth = True
    base_obj.data.materials.append(mat_base)

    # 2. Domed faceted hexagonal crystal crown (z = -0.06..+0.15)
    mesh = bpy.data.meshes.new("NoteGemBody_Mesh")
    obj = bpy.data.objects.new("NoteGemBody", mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    bot = [bm.verts.new((x * 0.96, y * 0.96, -0.06)) for x, y in pts]
    mid = [bm.verts.new((x * 0.90, y * 0.90, 0.06)) for x, y in pts]
    top = [bm.verts.new((x * 0.62, y * 0.62, 0.15)) for x, y in pts]
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], mid[j], mid[i]))
        bm.faces.new((mid[i], mid[j], top[j], top[i]))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.022, segments=2, affect='EDGES', clamp_overlap=True)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj.data.materials.append(mat_body)

    # 3. Precision glowing waist collar rim (z = -0.07..+0.01)
    rim_mesh = bpy.data.meshes.new("NoteGemRim_Mesh")
    rim_obj = bpy.data.objects.new("NoteGemRim", rim_mesh)
    bpy.context.collection.objects.link(rim_obj)
    bm2 = bmesh.new()
    outer = [bm2.verts.new((x * 1.07, y * 1.07, -0.07)) for x, y in pts]
    outer_top = [bm2.verts.new((x * 1.05, y * 1.05, 0.01)) for x, y in pts]
    inner = [bm2.verts.new((x * 0.91, y * 0.91, -0.07)) for x, y in pts]
    inner_top = [bm2.verts.new((x * 0.91, y * 0.91, 0.01)) for x, y in pts]
    for i in range(n):
        j = (i + 1) % n
        bm2.faces.new((outer[i], outer[j], outer_top[j], outer_top[i]))
        bm2.faces.new((inner_top[i], inner_top[j], inner[j], inner[i]))
        bm2.faces.new((outer_top[i], outer_top[j], inner_top[j], inner_top[i]))
        bm2.faces.new((inner[i], inner[j], outer[j], outer[i]))
    bmesh.ops.bevel(bm2, geom=list(bm2.edges), offset=0.008, segments=1, affect='EDGES', clamp_overlap=True)
    bm2.to_mesh(rim_mesh)
    bm2.free()
    for poly in rim_mesh.polygons:
        poly.use_smooth = True
    rim_obj.data.materials.append(mat_rim)

    export_glb("note_gem.glb")


def build_chord_bar():
    """
    Dual-rail chord strike beam:
      - ChordBarBase : dark recessed metal sled
      - ChordBarBody : twin-beveled glowing strike prism
      - ChordCap_L/R : brushed titanium tapered end-caps
    """
    clear_scene()

    mat_base = make_pbr_mat(
        "ChordBase",
        base_color=(0.06, 0.08, 0.11, 1.0),
        metallic=0.72,
        roughness=0.44,
    )
    mat_body = make_pbr_mat(
        "ChordBody",
        base_color=(0.90, 0.60, 0.14, 1.0),
        metallic=0.18,
        roughness=0.28,
        emission=(0.90, 0.60, 0.14, 1.0),
        emission_strength=0.22,
    )
    mat_cap = make_pbr_mat(
        "ChordCap",
        base_color=(0.76, 0.80, 0.86, 1.0),
        metallic=0.78,
        roughness=0.32,
    )

    add_beveled_box(
        "ChordBarBase",
        size=(5.65, 0.62, 0.09),
        location=(0.0, 0.0, -0.09),
        bevel_width=0.025,
        segments=1,
        mat=mat_base,
    )
    add_beveled_box(
        "ChordBarBody",
        size=(5.40, 0.46, 0.20),
        location=(0.0, 0.0, 0.03),
        bevel_width=0.05,
        segments=2,
        mat=mat_body,
    )
    for side in (-1.0, 1.0):
        add_beveled_box(
            f"ChordCap_{'L' if side < 0 else 'R'}",
            size=(0.28, 0.64, 0.28),
            location=(side * 2.83, 0.0, -0.01),
            bevel_width=0.045,
            segments=2,
            mat=mat_cap,
        )

    export_glb("chord_bar.glb")


def main():
    build_guitar_neck()
    build_note_gem()
    build_chord_bar()
    # Clean temporary image cache files
    for fname in os.listdir(TEX_CACHE):
        try:
            os.remove(os.path.join(TEX_CACHE, fname))
        except OSError:
            pass
    try:
        os.rmdir(TEX_CACHE)
    except OSError:
        pass
    print("[FretPulse Blender] All 3 PBR-textured GLB assets built successfully.")


if __name__ == "__main__":
    main()
