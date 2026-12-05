# Prepares a downloaded (Sketchfab) aircraft for Vliegsim, inside Blender:
#   ns = {}; exec(open(<this file>).read(), ns)
#   o = ns['load'](scene, gltf_path)                       # import, join into one mesh
#   ns['place'](o, length, nose_axis, gear_y_from_nose)    # real size, nose to -Y, main gear at y=0, wheels 1.1 m down
#   ns['shrink'](o, {'image name': px}, default_px)        # smaller textures for the web
#   ns['export'](o, path)                                  # GLB with JPEG textures
# Axes and origin match the rest of the sim (see make_airbus.py).
import bpy, math
from mathutils import Matrix, Vector

GEAR = 1.1

def load(scene_name, path):
    sc = bpy.data.scenes.get(scene_name) or bpy.data.scenes.new(scene_name)
    bpy.context.window.scene = sc
    for o in list(sc.objects): bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=path)
    ms = [o for o in sc.objects if o.type == 'MESH']
    for o in ms:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    with bpy.context.temp_override(active_object=ms[0], selected_editable_objects=ms, selected_objects=ms):
        bpy.ops.object.join()
    o = ms[0]
    for e in [x for x in sc.objects if x.type != 'MESH']: bpy.data.objects.remove(e)
    o.data.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
    return o

def bounds(o):
    vs = [v.co for v in o.data.vertices]
    return [min(v[i] for v in vs) for i in range(3)], [max(v[i] for v in vs) for i in range(3)]

def place(o, length, nose, gear_from_nose):
    """nose: the axis the nose points along now, e.g. '+X', '-Y'. Z must already be up."""
    turn = {'+X': -90, '-X': 90, '+Y': 180, '-Y': 0}[nose]
    o.data.transform(Matrix.Rotation(math.radians(turn), 4, 'Z'))
    mn, mx = bounds(o)
    s = length / (mx[1] - mn[1])
    o.data.transform(Matrix.Scale(s, 4))
    mn, mx = bounds(o)
    o.data.transform(Matrix.Translation((-(mn[0] + mx[0]) / 2, -(mn[1] + gear_from_nose), -GEAR - mn[2])))
    o.data.update()
    mn, mx = bounds(o)
    return dict(scale=round(s, 4), dims=[round(b - a, 2) for a, b in zip(mn, mx)])

def auto_place(o, length):
    """Z up assumed. The fin marks the tail; the lowest points near the middle are the main wheels."""
    mn, mx = bounds(o)
    vs = [v.co for v in o.data.vertices]
    # the fin's points (top 15 %) sit far out along the fuselage axis, on the centre line of the span
    top = [v for v in vs if v.z > mx[2] - 0.15 * (mx[2] - mn[2])]
    fx = sum(v.x for v in top) / len(top); fy = sum(v.y for v in top) / len(top)
    cx, cy = (mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2
    if abs(fx - cx) / (mx[0] - mn[0]) > abs(fy - cy) / (mx[1] - mn[1]):
        nose = '-X' if fx > cx else '+X'
    else:
        nose = '-Y' if fy > cy else '+Y'
    turn = {'+X': -90, '-X': 90, '+Y': 180, '-Y': 0}[nose]
    o.data.transform(Matrix.Rotation(math.radians(turn), 4, 'Z'))
    mn, mx = bounds(o)
    L = mx[1] - mn[1]
    low = [v for v in o.data.vertices if v.co.z < mn[2] + 0.03 * (mx[2] - mn[2]) and 0.3 * L < v.co.y - mn[1] < 0.8 * L]
    gear = sum(v.co.y for v in low) / len(low) - mn[1]
    return dict(nose_was=nose, **place(o, length, '-Y', gear * length / L))

def shrink(o, sizes, default=512):
    done = []
    for m in o.data.materials:
        for n in (m.node_tree.nodes if m and m.node_tree else []):
            im = n.image if n.type == 'TEX_IMAGE' else None
            if im and im.size[0] > 0:
                t = sizes.get(im.name, default)
                if im.size[0] > t: im.scale(t, max(1, int(t * im.size[1] / im.size[0]))); done.append((im.name, t))
    return done

def export(o, path):
    sc = o.users_scene[0]; vl = sc.view_layers[0]; bpy.context.window.scene = sc
    for s in bpy.data.scenes:  # selection is kept per view layer: clear it everywhere, or other aircraft come along
        for v in s.view_layers:
            for x in s.objects: x.select_set(False, view_layer=v)
    o.select_set(True, view_layer=vl); vl.objects.active = o
    with bpy.context.temp_override(window=bpy.context.window, scene=sc, view_layer=vl):
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, use_active_scene=True,
                                  export_apply=True, export_image_format='JPEG', export_jpeg_quality=85)
