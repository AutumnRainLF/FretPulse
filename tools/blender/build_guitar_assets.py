"""
Headless Blender 4.5 script to generate lean PBR glTF 2.0 (.glb) assets for FretPulse 3D highway.

Outputs under <repo>/public/models/:
  - guitar_neck.glb   (beveled rosewood neck, cream bindings, bone nut, pearl inlays, pickup + bridge)
  - note_gem.glb      (chamfered hexagonal guitar pick gem with GemBody & GemRim materials)
  - chord_bar.glb     (beveled chord strike bar with ChordBody & ChordCap materials)

Run:
  E:\\Agy\\Environment\\blender\\blender.exe --background --python e:\\Agy\\Project\\guitar\\tools\\blender\\build_guitar_assets.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "public", "models")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_color, metallic=0.0, roughness=0.45, emission=None, emission_strength=0.0):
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


def add_beveled_box(name, size, location, bevel_width=0.03, segments=2, mat=None):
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
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    obj.location = Vector(location)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def export_glb(filename):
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
    )
    size_kb = os.path.getsize(out_path) / 1024.0
    print(f"[FretPulse Blender] Exported {out_path} ({size_kb:.1f} KB)")


def build_guitar_neck():
    """
    Note Blender is Z-up, Y-forward; glTF export_yup=True maps:
      Blender (X, Y, Z) -> Three.js (X, Z, -Y)
    So Three.js coordinates target:
      neck width X = 6.2, thickness Y_three = 0.36 centered at Y_three = -0.22
      length Z_three = 36.0 spanning Z_three = [-31.8, +4.2] (center Z_three = -13.8)
    In Blender coords: Y_blender = -Z_three, Z_blender = Y_three.
    """
    clear_scene()

    mat_rosewood = make_pbr_mat(
        "RosewoodDeck",
        base_color=(0.095, 0.055, 0.042, 1.0),
        metallic=0.04,
        roughness=0.52,
    )
    mat_binding = make_pbr_mat(
        "CreamBinding",
        base_color=(0.86, 0.83, 0.76, 1.0),
        metallic=0.05,
        roughness=0.32,
    )
    mat_bone = make_pbr_mat(
        "BoneNut",
        base_color=(0.94, 0.91, 0.84, 1.0),
        metallic=0.02,
        roughness=0.28,
    )
    mat_pearl = make_pbr_mat(
        "PearlInlay",
        base_color=(0.82, 0.88, 0.93, 1.0),
        metallic=0.35,
        roughness=0.18,
    )
    mat_chrome = make_pbr_mat(
        "BrushedChrome",
        base_color=(0.76, 0.80, 0.85, 1.0),
        metallic=0.92,
        roughness=0.24,
    )
    mat_pickup_body = make_pbr_mat(
        "PickupBody",
        base_color=(0.04, 0.045, 0.055, 1.0),
        metallic=0.18,
        roughness=0.34,
    )
    mat_pickup_ring = make_pbr_mat(
        "PickupBezel",
        base_color=(0.14, 0.16, 0.19, 1.0),
        metallic=0.45,
        roughness=0.32,
    )
    mat_dark_slot = make_pbr_mat(
        "DarkRail",
        base_color=(0.02, 0.025, 0.032, 1.0),
        metallic=0.25,
        roughness=0.6,
    )

    neck_center_y = 13.8  # maps to Z_three = -13.8

    # Main beveled rosewood fretboard slab
    add_beveled_box(
        "FretboardDeck",
        size=(6.2, 36.0, 0.36),
        location=(0.0, neck_center_y, -0.22),
        bevel_width=0.045,
        segments=2,
        mat=mat_rosewood,
    )

    # Recessed under-neck structural spine for silhouette depth
    add_beveled_box(
        "NeckCore",
        size=(5.4, 35.6, 0.24),
        location=(0.0, neck_center_y, -0.44),
        bevel_width=0.04,
        segments=1,
        mat=mat_dark_slot,
    )

    # Cream side bindings
    for side in (-1.0, 1.0):
        add_beveled_box(
            f"Binding_{'L' if side < 0 else 'R'}",
            size=(0.16, 36.05, 0.41),
            location=(side * 3.12, neck_center_y, -0.19),
            bevel_width=0.025,
            segments=2,
            mat=mat_binding,
        )

    # Bone nut at far end (Z_three = -30.5 -> Y_blender = 30.5)
    add_beveled_box(
        "BoneNut",
        size=(6.22, 0.22, 0.18),
        location=(0.0, 30.5, 0.01),
        bevel_width=0.02,
        segments=2,
        mat=mat_bone,
    )

    # Pearl trapezoid inlays along the neck center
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
        bm.to_mesh(mesh)
        bm.free()
        obj.location = Vector((0.0, yb, -0.036))
        obj.data.materials.append(mat_pearl)

    # Low-profile Humbucker Pickup frame centered at hit zone (Z_three = 0.15 -> Y_blender = -0.15)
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
        # 6 chrome pole pieces per bobbin aligned with strings X = -2.5..+2.5
        for s_idx in range(6):
            sx = -2.5 + s_idx * 1.0
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=10,
                radius=0.095,
                depth=0.06,
                location=(sx, bobbin_y, 0.005),
            )
            pole = bpy.context.active_object
            pole.name = f"Pole_{bobbin_y:.2f}_{s_idx}"
            pole.data.materials.append(mat_chrome)
            for poly in pole.data.polygons:
                poly.use_smooth = True

    # Brushed chrome Tune-O-Matic style bridge near Z_three = +1.45 -> Y_blender = -1.45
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

    # Tailpiece studs on the left/right edges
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

    export_glb("guitar_neck.glb")


def build_note_gem():
    """
    Chamfered hexagonal pick-shaped gem (~0.80 x 0.30 x 0.66 in Three.js X, Y, Z).
    Two named materials:
      - GemBody (main body colored dynamically per string in Three.js)
      - GemRim  (specular metallic rim highlight)
    """
    clear_scene()

    mat_body = make_pbr_mat(
        "GemBody",
        base_color=(0.22, 0.74, 0.97, 1.0),
        metallic=0.28,
        roughness=0.20,
        emission=(0.22, 0.74, 0.97, 1.0),
        emission_strength=0.35,
    )
    mat_rim = make_pbr_mat(
        "GemRim",
        base_color=(0.94, 0.97, 1.0, 1.0),
        metallic=0.92,
        roughness=0.14,
    )

    # Main beveled hexagonal pick body (Blender Z is Three.js Y)
    mesh = bpy.data.meshes.new("NoteGemBody_Mesh")
    obj = bpy.data.objects.new("NoteGemBody", mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    # Hexagonal profile in X-Y (maps to X-Z in Three.js)
    pts = [
        (-0.40, -0.08),
        (-0.24, -0.32),
        (0.24, -0.32),
        (0.40, -0.08),
        (0.22, 0.31),
        (-0.22, 0.31),
    ]
    h = 0.14
    bot = [bm.verts.new((x, y, -h)) for x, y in pts]
    top = [bm.verts.new((x * 0.86, y * 0.86, h)) for x, y in pts]
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i]))

    bmesh.ops.bevel(
        bm,
        geom=list(bm.edges),
        offset=0.042,
        segments=2,
        affect='EDGES',
        clamp_overlap=True,
    )
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj.data.materials.append(mat_body)

    # Subtle outer metallic rim collar
    rim_mesh = bpy.data.meshes.new("NoteGemRim_Mesh")
    rim_obj = bpy.data.objects.new("NoteGemRim", rim_mesh)
    bpy.context.collection.objects.link(rim_obj)

    bm2 = bmesh.new()
    outer = [bm2.verts.new((x * 1.03, y * 1.03, -0.055)) for x, y in pts]
    outer_top = [bm2.verts.new((x * 1.03, y * 1.03, 0.025)) for x, y in pts]
    inner = [bm2.verts.new((x * 0.90, y * 0.90, -0.055)) for x, y in pts]
    inner_top = [bm2.verts.new((x * 0.90, y * 0.90, 0.025)) for x, y in pts]
    for i in range(n):
        j = (i + 1) % n
        bm2.faces.new((outer[i], outer[j], outer_top[j], outer_top[i]))
        bm2.faces.new((inner_top[i], inner_top[j], inner[j], inner[i]))
        bm2.faces.new((outer_top[i], outer_top[j], inner_top[j], inner_top[i]))
        bm2.faces.new((inner[i], inner[j], outer[j], outer[i]))

    bmesh.ops.bevel(
        bm2,
        geom=list(bm2.edges),
        offset=0.01,
        segments=1,
        affect='EDGES',
        clamp_overlap=True,
    )
    bm2.to_mesh(rim_mesh)
    bm2.free()
    for poly in rim_mesh.polygons:
        poly.use_smooth = True
    rim_obj.data.materials.append(mat_rim)

    export_glb("note_gem.glb")


def build_chord_bar():
    """
    Beveled chord strike bar (5.85 x 0.24 x 0.56 in Three.js X, Y, Z).
    Two named materials:
      - ChordBody (translucent/emissive bar body tinted dynamically)
      - ChordCap  (brushed metal end-caps)
    """
    clear_scene()

    mat_body = make_pbr_mat(
        "ChordBody",
        base_color=(0.96, 0.62, 0.04, 1.0),
        metallic=0.32,
        roughness=0.26,
        emission=(0.96, 0.62, 0.04, 1.0),
        emission_strength=0.4,
    )
    mat_cap = make_pbr_mat(
        "ChordCap",
        base_color=(0.88, 0.91, 0.96, 1.0),
        metallic=0.92,
        roughness=0.2,
    )

    add_beveled_box(
        "ChordBarBody",
        size=(5.45, 0.52, 0.22),
        location=(0.0, 0.0, 0.0),
        bevel_width=0.045,
        segments=2,
        mat=mat_body,
    )
    for side in (-1.0, 1.0):
        add_beveled_box(
            f"ChordCap_{'L' if side < 0 else 'R'}",
            size=(0.24, 0.58, 0.26),
            location=(side * 2.81, 0.0, 0.0),
            bevel_width=0.035,
            segments=2,
            mat=mat_cap,
        )

    export_glb("chord_bar.glb")


def main():
    build_guitar_neck()
    build_note_gem()
    build_chord_bar()
    print("[FretPulse Blender] All 3 GLB assets built successfully.")


if __name__ == "__main__":
    main()
