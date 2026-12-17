"""Blender -b --factory-startup --python-exit-code 1 -P assets/build_pedestrian.py -- /path/to/hoodie.glb

Hoodie Character by Quaternius, CC0 1.0, https://poly.pizza/m/gKLBoRsyKe
Source: https://static.poly.pizza/bcd66ec5-5e81-4901-a222-47abc875fe2a.glb
"""
import bpy
import sys
from pathlib import Path

source = Path(sys.argv[sys.argv.index('--')+1]).resolve()
output = Path(__file__).resolve().parents[1] / 'public/assets/pedestrian.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
rig = bpy.data.objects['CharacterArmature']
anim = rig.animation_data
anim.action = None
for track in list(anim.nla_tracks):
    name = track.name.split('|')[-1]
    if name not in ('Idle_Neutral', 'Walk'):
        anim.nla_tracks.remove(track)
        continue
    track.name = 'Idle' if name == 'Idle_Neutral' else name
    track.mute = False
    track.strips[0].frame_start_ui = 0

# Keep the dark trousers but make the hoodie visible against grey asphalt.
coat = bpy.data.materials['Purple']
coat.name = 'Amber'
shader = next(n for n in coat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
shader.inputs['Base Color'].default_value = (0.94, 0.34, 0.025, 1)
for obj in list(bpy.context.scene.objects):
    if obj.type == 'EMPTY' and not obj.children:
        bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB',
    export_animation_mode='NLA_TRACKS', export_optimize_animation_size=True,
    export_force_sampling=True, export_frame_range=False)
