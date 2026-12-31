"""Build editable Blender scenes and export the game's GLB files."""
from argparse import ArgumentParser
from json import loads
from math import copysign, exp, cos, pi, sin, sqrt, tau
from pathlib import Path
from random import Random
from sys import argv

from mathutils import Vector

import bmesh
import bpy

ROOT = Path(__file__).resolve().parents[1]
RANDOM = Random(42)
CAR_DIMENSIONS = "CarDimensions"


def color(value):
    name = value.removeprefix("#")
    rgb = [int(name[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)


materials = {}


def paint(obj, name, shade, metallic=0):
    if name not in materials:
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = material.node_tree.nodes["Principled BSDF"]
        shader.inputs["Base Color"].default_value = (*color(shade), 1)
        shader.inputs["Metallic"].default_value = metallic
        shader.inputs["Roughness"].default_value = 0.72
        materials[name] = material
    obj.data.materials.append(materials[name])
    return obj


def block(name, position, size, shade, material=None, bevel=0):
    x, h, z = position
    sx, sy, sz = size
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, h))
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = (sx, sz, sy)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        modifier = obj.modifiers.new("Rounded edges", "BEVEL")
        modifier.width = bevel
        modifier.segments = 2
        obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    return paint(obj, material or shade, shade)


def mesh(name, points, faces, shade, material=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata([(x, -z, h) for x, h, z in points], [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return paint(obj, material or shade, shade)


def detail(name, center, size, shade, material=None):
    # Direct mesh construction keeps the cost of repeated joinery low.
    points = [tuple(c+s*v/2 for c,s,v in zip(center,size,corner)) for corner in
              [(-1,-1,-1),(1,-1,-1),(1,-1,1),(-1,-1,1),
               (-1,1,-1),(1,1,-1),(1,1,1),(-1,1,1)]]
    return mesh(name, points, [(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),
                               (2,6,7,3),(3,7,4,0)], shade, material)


def weathered_wall(name, center, size, shade, style):
    obj = detail(name, center, size, shade, f"Stucco Weathered {style}")
    layer = obj.data.uv_layers.new(name="Wall layout")
    # Horizontal position runs along each facade, vertical starts at its base.
    for face in obj.data.polygons:
        axis = 1 if abs(face.normal.x) > .7 else 0
        width = size[2] if axis == 1 else size[0]
        for index in face.loop_indices:
            v = obj.data.vertices[obj.data.loops[index].vertex_index].co
            origin = -center[2] if axis == 1 else center[0]
            layer.data[index].uv = (
                (v[axis]-origin)/width+.5, (v.z-center[1])/size[1]+.5,
            )
    return obj


def tiled_roof(x, h, z, a, b, tile):
    # A hipped roof built from overlapping courses of curved ceramic tiles.
    points, faces = [], []
    rise = 1.46
    hip = min(a, b*.82)
    for axis in range(2):
        depth, span = (a,b) if axis == 0 else (hip,a)
        rows = round(depth/.31)
        for side in (-1,1):
            for row in range(rows):
                t0, t1 = row/rows, (row+1)/rows
                length = span - (hip if axis == 0 else a)*t0
                count = max(1,round(2*length/.255))
                samples = 8 if abs(z-8)<35 else 3
                for i in range(count):
                    base = len(points)
                    for j in range(samples+1):
                        u = (i+j/samples)/count*2-1
                        wave = .032*cos(tau*j/samples)
                        for t, lip in ((t0,-.052),(t0,.024),(t1,0)):
                            along = u*(span-(hip if axis == 0 else a)*t)
                            across = side*(depth*(1-t)+(b-hip if axis else 0))
                            dx,dz = (across,along) if not axis else (along,across)
                            points.append((x+dx,h+t*rise+wave+lip,z+dz))
                        if j:
                            k = base+j*3
                            for p in (k,k+1):
                                face = (p-3,p,p+1,p-2)
                                faces.append(face if side == (-1 if axis == 0 else 1) else face[::-1])
    mesh("Kawara courses",points,faces,tile,"Tile "+tile)
    detail("Ridge cap",(x,h+rise+.065,z),(.26,.18,2*(b-hip)+.3),tile,"Tile "+tile)
    for sx in (-1,1):
        for sz in (-1,1):
            start = Vector((x+sx*a,h+.07,z+sz*b))
            end = Vector((x,h+rise+.07,z+sz*(b-hip)))
            line = end-start
            center = (start+end)/2
            obj = detail("Hip cap",(0,0,0),(.16,.14,line.length+.09),tile,"Tile "+tile)
            obj.location = (center.x,-center.z,center.y)
            obj.rotation_euler = Vector((line.x,-line.z,line.y)).to_track_quat('Y','Z').to_euler()
    detail("Eaves",(x,h-.085,z),(2*a,.14,2*b),"#493930")


def street_entry(face, sign, z, d, style):
    # All fittings are measured from the gate, in the local frame of the house.
    # The junction generator also rotates this entire assembly for cross streets.
    dark, stone, metal = "#403c3a", "#adaca1", "#78756e"
    cedar = ("#594137", "#996441", "#493930")[style]
    def gate(name, inset, y, dz, depth, height, width, shade):
        detail(name, (-sign*(3.07+inset),y,z+dz), (depth,height,width),shade)

    run = abs(face)-.81-2.84
    steps = max(1,round(run/.48))
    gate("Path joints",run/2-.23,.02,0,run,.04,1.46,metal)
    for i in range(steps):
        gate("Paving slab",(i+.5)*run/steps-.23,.056,0,run/steps-.018,.04,1.44,stone)
    for side in (-1,1):
        dz = side*.93
        gate("Pillar plinth",0,.19,dz,.38,.37,.38,metal)
        gate("Pillar cap",0,1.19,dz,.39,.065,.39,metal)
        gate("Gate light",0,1.29,dz,.21,.14,.21,"#f5eee0")
        gate("Lamp hood",0,1.38,dz,.28,.045,.28,dark)
        length = d/2-1.15
        center = side*(1.11+length/2)
        if style == 1:
            for i in range(5):
                gate("Cedar screen",0,.78+i*.095,center,.065,.072,length,cedar)
            for i in (-1,0,1):
                gate("Fence upright",.065,.96,center+i*(length/2-.07),.07,.53,.07,dark)
        else:
            for i in (-1,1):
                gate("Vent recess",-.098,.51,center+i*.24,.015,.135,.43,dark)
                for j in (-1,0,1):
                    gate("Vent rib",-.11,.51,center+i*.24+j*.11,.03,.15,.035,stone)
        if style == 2:
            for i in range(8):
                gate("Entry lattice",.11,.51,side*(.055+.095*i),.05,.84,.045,cedar)
            gate("Gate pull",.065,.72,side*.055,.055,.21,.03,metal)
            for y in (.15,.9):
                gate("Lattice rail",.15,y,side*.4,.07,.05,.77,dark)
    gate("Letter box",-.19,.84,-.93,.14,.39,.4,cedar)
    gate("Mail slot",-.264,.91,-.93,.02,.044,.32,dark)
    gate("Letter flap",-.28,.95,-.93,.067,.027,.43,metal)
    gate("Intercom",-.17,1,.93,.044,.2,.125,stone)
    gate("Door camera",-.195,1.04,.93,.014,.055,.075,dark)
    gate("Call button",-.195,.956,.93,.014,.044,.045,metal)


def street_drain(x,z,base=0):
    marker("fixture_drain",x,z).location.z = base


def build_drain(x=0,z=0,base=0):
    detail("Drain surround",(x,base+.058,z),(.345,.012,.66),"#78756e")
    detail("Drain channel",(x,base+.065,z),(.30,.006,.61),"#403c3a")
    for i in range(-6,7):
        detail("Grate rib",(x,base+.071,z+i*.046),(.31,.01,.019),"#adaca1")
    detail("Grate spine",(x,base+.072,z),(.026,.012,.62),"#adaca1")


def street_gable(x,h,z,a,b,style,wall,tile):
    # A standing-seam roof with its ridge facing the street.
    rise = 1.66 if style == 0 else 1.12
    crest = z if style == 0 else z+b*.34
    for side in (-1,1):
        edge = z+side*b
        span = crest-edge
        corners = [(x+dx,h+y,t) for y,t in ((0,edge),(rise,crest)) for dx in (-a,a)]
        sheet = corners+[(px,y-.12,pz) for px,y,pz in corners]
        faces = [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]
        mesh("Folded roof",sheet,faces if side<0 else [f[::-1] for f in faces],tile,"Tile "+tile)
        for end in (-1,1):
            px = x+end*(a-.64)
            # Follow the pitch up from the wall, leaving the overhang clear.
            eave = edge-side*.46
            panel = [(px,h,eave),(px,h+rise*.46/abs(span)-.06,eave),
                     (px,h+rise-.06,crest),(px,h,crest)]
            mesh("Gable plaster",panel,[(0,1,2,3) if end == -side else (3,2,1,0)],wall,"Stucco "+wall)
        battens = Tubes()
        for i in range(17):
            px = x+a*(i/8-1)
            battens.add([(px,h+.012,edge),(px,h+rise+.012,crest)],[.026,.026],4)
        battens.finish("Standing seams","#403c3a")
        detail("Eave channel",(x,h-.07,edge),(2*a,.14,.14),"#403c3a")
    detail("Roof crown",(x,h+rise,crest),(2*a+.04,.105,.18),"#403c3a")


def condenser(x,z,side):
    # Wall-mounted condenser with a recessed fan grille on the side elevation.
    y = .59
    def panel(name,dx,dy,out,w,h,d,shade):
        detail(name,(x+dx,y+dy,z+side*out),(w,h,d),shade)
    panel("Condenser",0,0,.235,.89,.59,.34,"#ded8c9")
    for dx in (-.31,.31):
        panel("Mounting shoe",dx,-.325,.22,.08,.065,.44,"#78756e")
    grille = Tubes()
    grille.add([(x-.115,y,z+side*k) for k in (.402,.413)],[.241,.241],24)
    grille.finish("Fan well","#403c3a")
    bars = Tubes()
    for j in range(-6,7):
        dx = j*.036
        dy = sqrt(.236**2-dx**2)
        bars.add([(x-.115+dx,y+t*dy,z+side*.422) for t in (-1,1)],[.005,.005],4)
    bars.add([(x-.115,y,z+side*k) for k in (.41,.434)],[.067,.067],12)
    bars.finish("Fan guard","#adaca1")
    panel("Service hatch",.282,0,.413,.23,.5,.018,"#adaca1")
    panel("Service label",.282,.145,.425,.145,.04,.012,"#536673")


# Maps contain transformed collection instances in Blender, and only their
# transforms and model keys in glTF. Both formats use the same gate/trunk pivot.
def marker(key, x, z, rotation=0):
    obj = bpy.data.objects.new(key, None)
    bpy.context.collection.objects.link(obj)
    obj.location = (x,-z,0)
    obj.rotation_euler.z = rotation
    obj["model"] = key
    return obj


def house(x, z, w, d, floors, wall, tile, detailed=True):
    side = -1 if x < 0 else 1
    style = (int(abs(z)//12)+2+int(side<0)) % 3
    variant = "_far" if abs(z)>80 else ""
    if style == 2 and detailed and abs(z-8)<42:
        variant = "_tiles"
    obj = marker(f"house_{floors}_{style}{variant}", side*3.07, z, pi if side>0 else 0)
    # Keep the garden gate on the street edge and the back wall on the lot.
    obj.scale = ((abs(x)+w/2-3.07)/(7.45+2.6-3.07), d/7.4, 1)
    obj["wall"],obj["tile"] = wall,tile
    return obj


def tree(x,z,pink=False):
    height = RANDOM.uniform(3.3,4.25)
    rng = Random(f"placement:{x}:{z}")
    variant = rng.randrange(3) if abs(z)<82 and abs(x)<55 else 3
    species = "cherry" if pink else "green"
    obj = marker(f"tree_{species}_{variant}",x,z,rng.random()*tau)
    width = rng.uniform(.92,1.06)
    obj.scale = (width,width,height/3.8)


def link_models():
    instances = [o for o in bpy.context.scene.objects if "model" in o]
    for library, prefix in (("trees","tree_"),("houses","house_"),("fixtures","fixture_")):
        keys = {o["model"] for o in instances if o["model"].startswith(prefix)}
        if not keys:
            continue
        with bpy.data.libraries.load(str(ROOT/"assets"/f"{library}.blend"),link=True) as (src,dst):
            if keys.difference(src.collections):
                raise ValueError(f"Rebuild {library} before exporting this map")
            dst.collections = sorted(keys)
        models = {c.name:c for c in dst.collections}
        for obj in instances:
            if obj["model"] in models:
                obj.instance_type = 'COLLECTION'
                obj.instance_collection = models[obj["model"]]
    return instances


def model_library(name):
    leaves.seed(101)
    variants = []
    def collect(key):
        collection = bpy.data.collections.new(key)
        for obj in list(bpy.context.collection.objects):
            if obj.type == "MESH":
                collection.objects.link(obj)
                bpy.context.collection.objects.unlink(obj)
        i = len(variants)
        preview = marker(key,i%4*14,i//4*13)
        preview.instance_type = 'COLLECTION'
        preview.instance_collection = collection
        variants.append(preview)

    if name == "trees":
        for species in ("green","cherry"):
            for i in range(4):
                key = f"tree_{species}_{i}"
                build_tree(species=="cherry",key,i!=3)
                collect(key)
    elif name == "fixtures":
        build_drain()
        collect("fixture_drain")
        for sign in (-1,1):
            for i in range(2):
                build_pole(0,0,sign,i)
                collect(f"fixture_pole_{sign}_{i}")
        build_wire_span(0,0,24)
        collect("fixture_wires")
        for kind in ("rural","street"):
            build_stop_sign(0,0,kind)
            collect(f"fixture_stop_{kind}")
        for key,label,size,color in ROAD_FIXTURES:
            detail(label,(0,0,0),size,color)
            collect(key)
    else:
        for floors in (1,2):
            for style,variant in ((0,""),(1,""),(2,""),(2,"_tiles"),
                                  (0,"_far"),(1,"_far"),(2,"_far")):
                build_house(floors,style,variant)
                for obj in bpy.context.collection.objects:
                    if obj.type == "MESH":
                        obj.location.x += 3.07
                collect(f"house_{floors}_{style}{variant}")

    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/"assets"/f"{name}.blend"),compress=True)
    # Unpack only for the library GLB, grouping by variant as well as material.
    for root in variants:
        collection = root.instance_collection
        root.instance_type = 'NONE'
        root.instance_collection = None
        root.location = (0,0,0)
        bpy.context.scene.collection.children.link(collection)
        for obj in collection.objects:
            obj.parent = root
    groups = {}
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            groups.setdefault((obj.active_material,obj.parent),[]).append(obj)
    merge_street(groups)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/"public"/"assets"/f"{name}.glb"),export_format="GLB")


def build_house(floors,style,variant):
    x,z,w,d = -7.45,0,5.2,7.4
    wall,tile = "#ffffff","#ffffff"
    h = floors * 2.55 + 0.28
    sign, face, nearby = 1, x+w/2, variant != "_far"
    wood, trim = ("#594137", "#996441", "#493930")[style], "#403c3a"
    def front(name, offset, y, dz, depth, height, width, shade, material=None):
        return detail(name,(face+sign*offset,y,z+dz),(depth,height,width),shade,material)

    detail("Foundation",(x,0.12,z),(w+0.14,0.52,d+0.14),"#99938a")
    weathered_wall("Plaster",(x,h/2,z),(w,h,d),wall,f"house-{floors}")
    # Long eaves parallel to the road with a raised ridge.
    a,b = w/2+0.64,d/2+0.46
    gable = style != 2
    if gable:
        street_gable(x,h,z,a,b,style,wall,tile)
        dz = 0 if style == 0 else b*.34
        for i in range(5):
            front("Attic vent",.045,h+.29+i*.075,dz,.11,.047,.64,trim)
    elif variant == "_tiles":
        tiled_roof(x,h,z,a,b,tile)
    else:
        points = [(x+dx,h+dy,z+dz) for dx,dy,dz in
                  [(-a,0,-b),(a,0,-b),(a,0,b),(-a,0,b),(0,1.5,-b),(0,1.5,b)]]
        mesh("Ceramic tiles",points,[(0,3,5,4),(1,4,5,2)],tile,"Tile "+tile)
        mesh("Gables",points,[(0,4,1),(3,2,5),(0,1,2,3)],wood)
    for side in (-1,1):
        if not gable:
            detail("Fascia",(x+side*a,h-.06,z),(.14,.19,2*b),trim)
        detail("Rain pipe",(face+sign*.08,h/2,z+side*(d/2-.14)),(.11,h,.11),trim)
        detail("Side window",(x,1.53,z+side*(d/2+.03)),(1.75,1.14,.09),"#536673","Window")
        detail("Side awning",(x,2.18,z+side*(d/2+.15)),(2,.09,.46),trim)
        if nearby:
            for dx in (-.88,0,.88):
                detail("Side sash",(x+dx,1.53,z+side*(d/2+.09)),(.05,1.18,.045),trim)
            detail("Side sill",(x,.923,z+side*(d/2+.11)),(1.94,.08,.24),trim)
            detail("Side transom",(x,1.82,z+side*(d/2+.09)),(1.8,.05,.05),trim)
    if nearby:
        street_entry(face,sign,z,d,style)
        condenser(x+sign*.98,z+d/2,1)
        if style == 1:
            for j in range(13):
                front("Cedar backing",.026,1.31,(j-6)*.127,.042,2.34,.119,wood)
            for side in (-1,1):
                for i in range(9):
                    detail("Cedar kickboard",(x,.37+.135*i,z+side*(d/2+.024)),(w,.126,.038),wood)
        elif style == 2:
            for side in (-1,1):
                front("Corner post",.04,h/2,side*(d/2-.045),.105,h,.09,wood)
            front("Beam",.056,2.57,0,.15,.15,d,wood)
        if floors>1:
            for side in (-1,1):
                detail("Upper sash",(x,4.12,z+side*(d/2+.05)),(2.23,1.3,.105),"#536673","Window")
                for dx in (-1.12,0,1.12):
                    detail("Upper stile",(x+dx,4.12,z+side*(d/2+.115)),(.072,1.36,.055),trim)
                detail("Upper sill",(x,3.44,z+side*(d/2+.14)),(2.4,.092,.28),trim)
                detail("Upper awning",(x,4.86,z+side*(d/2+.18)),(2.56,.12,.54),trim)
        front("Porch lining",.41,2.269,0,.97,.045,1.78,wood)
        front("Porch light",.47,2.224,0,.19,.045,.47,"#f5eee0")
        for side in (-1,1):
            front("Door surround",.19,1.17,side*.665,.21,2.27,.10,wood)
            front("Porch bracket",.32,2.16,side*.81,.62,.115,.09,trim)
        front("Nameplate",.072,1.51,-.85,.07,.11,.235,"#adaca1")
    for floor in range(floors):
        y = 1.52+floor*2.55
        for dz in (-d*.275,d*.275):
            front("Cedar frame",.05,y,dz,.15,1.52,2.04,wood)
            front("Sliding window",.135,y,dz,.05,1.36,1.88,"#536673","Window")
            for col in (-.87,0,.87):
                front("Mullion",.18,y,dz+col,.06,1.36,.055,trim)
            if nearby:
                front("Transom",.182,y+.35,dz,.059,.046,1.84,trim)
                for col in (-.45,.45):
                    front("Sash divider",.17,y+.515,dz+col,.05,.3,.032,wood)
                if style == 2 or (style == 0 and floor == 0):
                    for i in range(-6,7):
                        front("Window screen",.30,y-.38,dz+i*.14,.056,.65,.036,wood)
                    front("Screen rail",.30,y-.045,dz,.075,.061,1.98,wood)
            front("Sill",.16,y-.74,dz,.36,.095,2.14,trim)
            front("Sun shade",.22,y+.83,dz,.63,.105,2.34,trim)
        if floor:
            center = d*.24 if style == 1 else 0
            width = d*(.44 if style == 1 else .83)
            front("Balcony",.34,y-.93,center,.97,.16,width,trim)
            front("Handrail",.79,y+.02,center,.08,.07,width,trim)
            if style == 0:
                front("Balcony parapet",.77,y-.5,center,.11,.78,width,wall,"Stucco "+wall)
            else:
                count = round(width/.17)
                for j in range(count+1):
                    front("Baluster",.79,y-.47,center+width*(j/count-.5),.05,.94,.065,wood)
            for side in (-1,1):
                front("Balcony return",.42,y+.02,center+side*width/2,.77,.07,.07,trim)
    front("Entry",.08,1.18,0,.24,2.23,1.27,trim)
    for j in range(-4,5):
        front("Cedar slat",.22,1.19,j*.12,.064,2.1,.085,wood)
    front("Handle",.28,1.16,.41,.06,.49,.04,"#bfafa0")
    if nearby:
        for dz in (-d*.275,d*.275):
            for floor in range(floors):
                y = 1.52+floor*2.55
                for edge in (-.97,.97):
                    front("Window frame recess",.154,y,dz+edge,.036,1.46,.046,trim)
                front("Drip flashing",.185,y+.716,dz,.24,.034,2.07,"#716d66")
                front("Sill underside",.135,y-.79,dz,.29,.042,2.03,wood)
        for dz in (-d/2+.19,d/2-.19):
            front("Downspout joint",.082,1.03,dz,.12,.12,.125,"#716d66")
        front("Door threshold",.29,.088,0,.31,.035,1.34,"#b4afa2")

    front("Porch",.41,2.37,0,1.07,.16,1.96,trim)
    front("Step",.38,.08,0,.86,.16,1.62,"#99938a")
    # Keep the garden inside the gutter and clear of the driveway.
    for side in (-1,1):
        l = d/2-.87
        mid = z+side*(.87+l/2)
        detail("Garden wall",(-sign*3.07,.26,mid),(.19,.8,l),"#afa99e","Masonry")
        detail("Coping",(-sign*3.07,.68,mid),(.24,.075,l),"#78756e")
        detail("Gatepost",(-sign*3.07,.51,z+side*.93),(.32,1.3,.32),trim)
        if nearby:
            panels = round(l/.48)
            for i in range(1,panels):
                joint = mid-l/2+i*l/panels
                if style == 1 or abs(joint-(z+side*(1.11+(d/2-1.15)/2))) > .48:
                    detail("Wall joint",(-sign*2.972,.34,joint),(.008,.6,.012),"#78756e")
        detail("Hedge",(-sign*3.57,.61,mid),(.53,.86,l-.24),"#67813f","Hedge")
        foliage(-sign*3.57,1.16,mid,l,False,True,density=int(l*(25 if nearby else 10)))


leaves = Random(101)


def foliage(x,h,z,width,pink,hedge=False,density=None):
    points,faces = [],[]
    nearby = abs(z-8) < 28
    if density is None:
        density = int(width*(50 if nearby else 10)) if hedge else (285 if nearby else 80)
    for i in range(density):
        theta = leaves.random()*tau
        r = leaves.random()**.5*width
        dx, dz = r*cos(theta),r*sin(theta)
        y = h+leaves.uniform(-.58,.63)-.28*r*r
        size = leaves.uniform(.54,1.05) if nearby else leaves.uniform(.94,1.64)
        if hedge:
            dx,dz = leaves.uniform(-.39,.39),leaves.uniform(-width*.46,width*.46)
            y,size = h+leaves.uniform(-.34,.12),leaves.uniform(.43,.74)
        a = leaves.random()*tau
        idx = len(points)
        for u,v in ((-1,-1),(1,-1),(1,1),(-1,1)):
            points.append((x+dx+u*size*cos(a)/2,y+v*size*.45,z+dz+u*size*sin(a)/2))
        faces.append(tuple(range(idx,idx+4)))
    leaf_mesh(points,faces,pink)


def leaf_mesh(points,faces,pink):
    obj = mesh("Leaf sprays",points,faces,"#ffffff","Sakura" if pink else "Leaves")
    uv = obj.data.uv_layers.new()
    for i,loop in enumerate(uv.data):
        loop.uv = ((0,0),(1,0),(1,1),(0,1))[i%4]


class Tubes:
    """Batch tapered branches, cables and turned fittings into one mesh per finish."""
    def __init__(self):
        self.vertices, self.faces = [], []

    def add(self, path, radii, sides=8):
        path = list(map(Vector, path))
        start = len(self.vertices)
        axis = (path[1]-path[0]).orthogonal().normalized()
        for i, (p, r) in enumerate(zip(path, radii, strict=True)):
            tangent = (path[min(i+1,len(path)-1)]-path[max(0,i-1)]).normalized()
            normal = tangent.cross(axis).normalized()
            axis = normal.cross(tangent)
            ring = len(self.vertices)
            for j in range(sides):
                a = j*tau/sides
                self.vertices.append(p+r*(axis*cos(a)+normal*sin(a)))
                if i:
                    k, l = ring+j, ring+(j+1)%sides
                    self.faces.append((k-sides,l-sides,l,k))
        self.faces.extend([tuple(reversed(range(start,start+sides))),tuple(range(ring,ring+sides))])

    def finish(self, name, shade, material=None):
        mesh(name,self.vertices,self.faces,shade,material)


def build_tree(pink,key,near):
    x,z,h = 0,0,3.8
    rng = Random(key)
    wood = Tubes()
    radius = rng.uniform(.11,.155)
    lean = rng.uniform(-.18,.18)
    trunk = [Vector((x+lean*t+.055*sin(t*8),h*t,z+.075*sin(t*6))) for t in (-.03,.065,.26,.48,.69,.87,1)]
    wood.add(trunk,[radius*s for s in (1.65,1.02,.95,.78,.56,.29,.06)],18 if near else 7)
    if near:
        for i in range(5):
            angle = i*tau/5
            wood.add([trunk[1],(x+.34*cos(angle),-.045,z+.34*sin(angle))],[.085,.027],6)
    # Uneven whorls with a high central leader and wider, drooping outer fans.
    crowns = [(trunk[-1],.98)]
    spread = rng.uniform(1.32,1.74) if pink else rng.uniform(.98,1.48)
    for i in range(8):
        a = i*2.4+rng.uniform(-.32,.32)
        radial = Vector((cos(a),0,sin(a)))
        lateral = Vector((-sin(a),0,cos(a)))
        length = spread*rng.uniform(.78,1.14)*(1-.045*i)
        start = trunk[3+i//4]
        elbow = start+radial*length*.38+Vector((0,rng.uniform(.36,.68),0))
        tip = start+radial*length+lateral*rng.uniform(-.3,.3)
        tip.y = max(elbow.y+.23,h+rng.uniform(-.64,.03)+.062*i)
        fork = elbow.lerp(tip,.55)+lateral*rng.uniform(-.16,.16)
        wood.add([start,elbow,fork,tip],[.071,.047,.031,.009],8 if near else 5)
        crowns.append((tip,rng.uniform(.58,.85)))
        for side in (-1,1):
            end = fork+lateral*side*rng.uniform(.31,.62)+Vector((0,rng.uniform(.14,.6),0))
            wood.add([elbow,fork.lerp(end,.52),end],[.033,.02,.005],5)
            crowns.append((end,.53))
            if near:
                wood.add([fork,tip.lerp(end,.35),end+radial*.23],[.021,.012,.004],5)
    wood.finish("Cherry trunk" if pink else "Garden tree","#523c34" if pink else "#564534", "Bark Cherry" if pink else "Bark Garden")
    points, faces = [], []
    for center, size in crowns:
        for _ in range(round(size*(33 if near else 8))):
            a = rng.random()*tau
            r = size*sqrt(rng.random())
            p = center+Vector((r*cos(a),rng.uniform(-.42,.53)*size-.32*r*r,r*sin(a)))
            yaw, tilt = rng.random()*tau, rng.uniform(-.8,.8)
            half = rng.uniform(.15,.34) if near else rng.uniform(.34,.55)
            u = Vector((cos(yaw),0,sin(yaw)))*half
            v = Vector((-sin(yaw)*sin(tilt),cos(tilt),cos(yaw)*sin(tilt)))*half
            k = len(points)
            points.extend([p-u-v,p+u-v,p+u+v,p-u+v])
            faces.append((k,k+1,k+2,k+3))
    leaf_mesh(points,faces,pink)


ROAD_FIXTURES = (
    ("fixture_rail_post","Rail support",(.14,.86,.15),"#334550"),
    ("fixture_rail_reflector","Reflector",(.13,.14,.09),"#ffb42e"),
    ("fixture_ramp_post","Ramp post",(.15,.82,.14),"#334550"),
    ("fixture_ramp_reflector","Reflector",(.13,.12,.08),"#ffb42e"),
    ("fixture_field_reflector","Reflector",(.09,.087,.098),"#e8ac48"),
)


def road_fixture(key,x,y,z):
    marker("fixture_"+key,x,z).location.z = y


def utility_row(x,poles):
    sign = 1 if x>0 else -1
    for i,z in enumerate(poles):
        marker(f"fixture_pole_{sign}_{i%2}",x,z)
    for start,end in zip(poles,poles[1:]):
        span = marker("fixture_wires",x,min(start,end))
        span.scale.y = abs(end-start)/24


def build_wire_span(x,start,end):
    wire = Tubes()
    for dx,height,sag,r in ((-.55,6.69,.64,.014),(0,6.69,.67,.014),(.55,6.69,.64,.014),(0,5.87,.78,.023)):
        wire.add([(x+dx,height-4*sag*t*(1-t),start+(end-start)*t)
                  for t in (j/12 for j in range(13))],[r]*13,5)
    wire.finish("Distribution lines","#37363a")


def build_pole(x,z,sign,i):
    concrete, metal, ceramic, wire, yellow = (Tubes() for _ in range(5))
    def post(batch,dx,heights,radii,sides=12):
        batch.add([(x+dx,h,z) for h in heights],radii,sides)
    post(concrete,0,[-.06,.36,6.82],[.159,.15,.092],16)
    for y in (.28,1.23,3.88,5.28,6.28):
        r = .168-.009*y
        post(metal,0,[y,y+.06],[r,r])
    for j in range(3):
        y = .39+j*.255
        post(yellow,0,[y,y+.13],[.155,.155])
    metal.add([(x-.72,6.4,z),(x+.72,6.4,z)],[.068,.068],6)
    for side in (-1,1):
        metal.add([(x,5.93,z),(x+side*.55,6.4,z)],[.028,.028],6)
    for dx in (-.55,0,.55):
        post(ceramic,dx,[6.45,6.52,6.55,6.61,6.64,6.7],[.05,.088,.045,.088,.045,.064],8)
    if i%2 == 0:
        # Ribbed transformer canister and its two insulated jumpers.
        offset = sign*.39
        metal.add([(x,4.67,z),(x+offset,4.67,z)],[.075,.075])
        post(concrete,offset,[4.7,4.76,5.46,5.5],[.18,.235,.235,.26],16)
        for y in (4.76,5.03,5.31,5.48):
            post(metal,offset,[y,y+.035],[.25,.25],16)
        for dx in (-.12,.12):
            post(ceramic,offset+dx,[5.51,5.63,5.69],[.042,.064,.034],8)
            wire.add([(x+offset+dx,5.68,z),(x+offset+dx,5.9,z+.22),
                      (x+dx,6.08,z+.25),(x+dx,6.4,z)],[.017]*4,5)
    else:
        metal.add([(x,4.25,z),(x-sign*.38,4.56,z),(x-sign*.94,4.56,z)],[.042]*3)
        detail("Street light",(x-sign*.94,4.55,z),(.64,.12,.24),"#403c3a")
        detail("Lamp diffuser",(x-sign*.94,4.477,z),(.56,.045,.207),"#f5eee0")
    for batch,name,shade in ((concrete,"Spun concrete","#827f77"),(metal,"Steel fittings","#464441"),
                            (wire,"Distribution lines","#37363a"),(ceramic,"Insulators","#c4c3b8"),
                            (yellow,"Pole reflector","#d59f36")):
        batch.finish(name,shade)


def build_stop_sign(x,z,kind):
    if kind == "rural":
        post = Tubes()
        post.add([(x,-.15,z-.075),(x,2.75,z-.075)],[.048,.048])
        post.finish("Stop post","#dddcd3")
        for offset,size,top,tip,shade in ((0,.54,2.82,1.88,"#fff9e7"),(.012,.48,2.78,1.96,"#cc261d")):
            mesh("Stop board",[(x-size,top,z+offset),(x,tip,z+offset),(x+size,top,z+offset)],[(0,1,2)],shade)
    else:
        detail("Stop sign pole", (x+.085,1.38,z), (0.11,2.76,0.11), "#a9aead")
        for offset, shade, size, top, tip in ((0,"#f3eee3",0.51,2.78,1.88),
                                              (-0.018,"#ed2724",0.44,2.72,1.99)):
            x = x + offset
            mesh("Inverted triangular stop sign", [(x,top,z-size),(x,top,z+size),(x,tip,z)],
                 [(0,2,1)],shade)


def bake_cabin():
    # Store contact shading in vertex colours, keeping UVs free for the PBR maps.
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.select_all(action="DESELECT")
    interior = {"Molded graphite", "Headliner fabric", "Satin dashboard insert",
                "Satin nickel trim", "Warm ivory roof paint", "Woven seat cloth", "Cabin carpet",
                "Stalk polymer", "Stalk selector"}
    glass = []
    for obj in scene.objects:
        if obj.type != "MESH":
            continue
        if obj.active_material.surface_render_method == "BLENDED":
            obj.hide_render = True
            glass.append(obj)
        if obj.active_material.name not in interior:
            continue
        bpy.context.view_layer.objects.active = obj
        for modifier in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        obj.data.color_attributes.new(name="CabinAO", type="BYTE_COLOR", domain="CORNER")
        obj.select_set(True)
    bpy.ops.object.bake(type="AO")
    for obj in bpy.context.selected_objects:
        for sample in obj.data.color_attributes["CabinAO"].data:
            # Keep some indirect light even in fully enclosed creases.
            level = .44 + .56 * sqrt(sample.color[0])
            sample.color = (level, level, level, 1)
    for obj in glass:
        obj.hide_render = False


def merge_street(groups):
    # Thousands of individual join operations are costly in large junctions.
    # Library roots are at identity during export. Keep the individual leaf UVs.
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    originals = []
    for (material, parent), objects in groups.items():
        if len(objects) == 1 and not objects[0].modifiers:
            continue
        verts, faces, uv = [], [], []
        for obj in objects:
            source = obj.evaluated_get(depsgraph) if obj.modifiers else obj
            data = source.data
            offset = len(verts)
            transform = source.matrix_world.copy()
            verts.extend(transform @ v.co for v in data.vertices)
            faces.extend(tuple(offset+i for i in poly.vertices) for poly in data.polygons)
            if material.name in ("Sakura","Leaves") or material.name.startswith("Stucco Weathered "):
                uv.extend(tuple(loop.uv) for loop in data.uv_layers.active.data)
        data = bpy.data.meshes.new(material.name)
        data.from_pydata(verts, [], faces)
        if uv:
            layer = data.uv_layers.new()
            for loop, coords in zip(layer.data,uv,strict=True):
                loop.uv = coords
        data.materials.append(material)
        merged = bpy.data.objects.new(material.name,data)
        bpy.context.collection.objects.link(merged)
        merged.parent = parent
        originals.extend(objects)
    bpy.data.batch_remove(ids=originals)


def export(name):
    instances = link_models() if name != "kei-car" else []
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets" / f"{name}.blend"), compress=True)
    for obj in instances:
        obj.instance_type = 'NONE'
        obj.instance_collection = None
    if name == "kei-car":
        bake_cabin()
    # Keep each glass pane independent so Three.js can sort translucent surfaces.
    groups = {}
    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH" or (obj.parent and obj.parent.name not in {
            CAR_DIMENSIONS, "CockpitDetail", "WiperStalk", "SignalStalk",
        }):
            continue
        material = obj.active_material
        if material.surface_render_method != "BLENDED":
            groups.setdefault((material,obj.parent), []).append(obj)
    if name != "kei-car":
        merge_street(groups)
        groups.clear()
    for (material, parent), objects in groups.items():
        if len(objects) == 1:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
            if not obj.modifiers:
                continue
            bpy.context.view_layer.objects.active = obj
            for modifier in list(obj.modifiers):
                bpy.ops.object.modifier_apply(modifier=modifier.name)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.object.join()
        objects[0].name = f"{name} {material.name}"
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "public" / "assets" / f"{name}.glb"),
        export_format="GLB",
        export_extras=True,
        export_apply=name == "kei-car",
        export_vertex_color="ACTIVE" if name in {"kei-car", "uturn"} else "MATERIAL",
    )


def uturn_corner_house():
    x, z, width, depth, height = 20.1, 13, 5.4, 7.4, 2.9
    front = x - width/2
    wall, tile, trim = "#c6b8a5", "#424b50", "#44403a"
    stucco = "Stucco " + wall

    plaster_panels = []

    def facade(name, offset, y, dz, thickness, rise, span, shade, material=None):
        obj = detail(name, (front+offset,y,z+dz), (thickness,rise,span), shade, material)
        if material == stucco:
            data = bmesh.new()
            data.from_mesh(obj.data)
            street_face = min(data.faces, key=lambda face: face.calc_center_median().x)
            bmesh.ops.delete(data, geom=[street_face], context="FACES_ONLY")
            data.to_mesh(obj.data)
            data.free()
            plaster_panels.append((y-rise/2, y+rise/2, dz-span/2, dz+span/2))
        return obj

    detail("Corner house foundation",(x,.04,z),(width+.12,.32,depth+.12),"#888077")
    # A setback behind the street-facing panels makes the doorway and glazing recesses real.
    detail("Corner house shell",(x+.19,1.55,z),(width-.38,2.7,depth),wall,stucco)
    for left,right in ((-3.7,-2.36),(-1.04,.47),(2.53,3.7)):
        facade("Corner house plaster",.19,1.55,(left+right)/2,.38,2.7,right-left,wall,stucco)
    facade("Entry lintel",.19,2.59,-1.7,.38,.62,1.32,wall,stucco)
    facade("Window apron",.19,.6,1.5,.38,.8,2.06,wall,stucco)
    facade("Window header",.19,2.56,1.5,.38,.68,2.06,wall,stucco)
    street_gable(x,height,z,width/2+.64,depth/2+.46,0,wall,tile)
    facade("Street eave fascia",-.62,2.86,0,.12,.2,depth+.92,trim)
    facade("Rainwater downpipe",-.10,1.56,3.47,.095,2.61,.095,trim)

    facade("Recessed timber entry",.31,1.23,-1.7,.11,2.06,1.12,"#6e5140")
    for dz in (-2.28,-1.12):
        facade("Entry jamb",.03,1.26,dz,.15,2.12,.085,trim)
    facade("Door latch",.238,1.19,-1.28,.05,.19,.032,"#948a75")
    facade("Entry step",-.36,.09,-1.7,1.18,.18,1.56,"#979184")
    facade("Entry landing",-.20,.165,-1.7,.79,.15,1.36,"#aba293")
    facade("Porch canopy",-.48,2.39,-1.7,1.16,.16,1.73,trim)
    facade("Porch fixture housing",-.42,2.30,-1.7,.24,.075,.25,trim)
    facade("Corner porch diffuser",-.42,2.25,-1.7,.17,.04,.17,"#ddd4bd","Corner porch lens")
    detail("Corner house walkway",(13.55,.012,z-1.7),(6.6,.04,1.05),"#85837d","Concrete")

    for dz,material in ((.99,"Corner house dark glazing"),(2.01,"Corner house warm glazing")):
        facade("Recessed glazing",.26,1.59,dz,.07,1.16,.96,"#78818a",material)
    for dz in (.49,1.5,2.51):
        facade("Window mullion",.07,1.59,dz,.17,1.26,.075,trim)
    for y in (1.02,2.18):
        facade("Horizontal window frame",.07,y,1.5,.16,.072,2.08,trim)
    facade("Window sill",-.045,.99,1.5,.30,.08,2.20,"#756c5f")
    facade("Window drip edge",-.14,2.24,1.5,.37,.085,2.22,trim)

    # Bake the eaves, recess shading and rain runoff into the front plaster.
    # The existing stucco texture still supplies the small-scale grain.
    points, faces, shades = [], [], []
    for bottom, top, left, right in plaster_panels:
        rows, columns = round((top-bottom)/.08), round((right-left)/.045)
        base = len(points)
        for row in range(rows+1):
            y = bottom + (top-bottom)*row/rows
            for column in range(columns+1):
                dz = left + (right-left)*column/columns
                points.append((front,y,z+dz))
                eaves = .33*exp(-(max(0,height-y)/.33)**2)
                ground = .17*exp(-(max(0,y-.2)/.36)**2)
                lintel = .20*exp(-((y-2.27)/.15)**2-((dz-1.5)/1.19)**8)
                entry = .22*exp(-((y-2.27)/.19)**2-((dz+1.7)/.78)**8)
                runoff = 0
                for origin, start, fall, strength in (
                    (.56,1.01,.48,.20), (2.44,1.01,.62,.23),
                    (3.43,2.63,1.34,.18), (-2.38,2.30,.88,.12),
                ):
                    if y < start:
                        age = start-y
                        center = origin + .017*sin(age*7+origin)
                        runoff += strength*exp(-((dz-center)/(.053+.027*age))**2-age/fall)
                shade = max(.52, 1-eaves-ground-lintel-entry-runoff)
                shades.append((shade, shade, min(1,shade+.23*runoff), 1))
        for row in range(rows):
            for column in range(columns):
                i = base + row*(columns+1) + column
                faces.append((i, i+1, i+columns+2, i+columns+1))
    plaster = mesh("Corner house weathered facade",points,faces,wall,"Stucco Corner facade")
    baked = plaster.data.color_attributes.new(name="Facade weathering", type="BYTE_COLOR", domain="POINT")
    for vertex, shade in zip(baked.data,shades,strict=True):
        vertex.color = shade


def uturn():
    layout = loads((ROOT / "assets" / "lesson_layout.json").read_text())["uturn"]
    lane, cross = layout["laneWidth"], layout["crossHalfWidth"]
    full, start = layout["pocketFull"], layout["pocketStart"]
    stop = layout["stopLine"]
    walk = stop - 2.4
    half = 2*lane
    side_stops = {-1: half+lane+layout["sideStopOffset"], 1: half+layout["sideStopOffset"]}
    white = "#f4f0df"

    def stripe(name, x0, z0, x1, z1, width, shade=white, height=.014, material=None):
        mesh(name, [(x0-width/2,height,z0),(x0+width/2,height,z0),
                    (x1+width/2,height,z1),(x1-width/2,height,z1)],
             [(0,3,2,1)], shade, material)

    def shift(z):
        return lane*min(1,max(0,(start-z)/(start-full)))

    def sidewalk(x, z, width, length):
        detail("Corner sidewalk",(x,.013,z),(width,.13,length),"#b2afa4","Concrete")

    def kerb(near, far, ramp, edge, side, along_main):
        for a,b in ((near,ramp-1.25),(ramp+1.25,far)):
            if b > a:
                center = side*(a+b)/2
                position = (edge,center) if along_main else (center,edge)
                size = (.24,b-a) if along_main else (b-a,.24)
                detail("Kerb beside crossing",(position[0],.056,position[1]),
                       (size[0],.13,size[1]),"#918e84","Kerb")

    detail("Ground",(0,-.27,0),(220,.38,240),"#819354","Grass")
    detail("Main road",(0,-.06,0),(2*half,.12,140),"#686971","Asphalt")
    detail("Side road",(0,-.062,0),(96,.12,2*cross),"#686971","Asphalt")
    for z0,z1,w0,w1 in ((cross,full,lane,lane),(full,start,lane,0)):
        mesh("Widened approach", [(-half-w0,0,z0),(-half,0,z0),
                                 (-half,0,z1),(-half-w1,0,z1)],
             [(0,3,2,1)] if w1 else [(0,2,1)], "#686971", "Asphalt")

    for z0,z1 in ((stop,full),(full,start),(start,70)):
        stripe("Approach shoulder",-half-shift(z0)+.14,z0,-half-shift(z1)+.14,z1,.13)
        stripe("Approach verge",-half-shift(z0)-.8,z0,-half-shift(z1)-.8,z1,
               1.25,"#879553",-.003,"Grass")
    stripe("Right-turn lane line",-lane,stop,-lane,12,.12)
    for z in range(14,int(start)-2,4):
        stripe("Right-turn entry dash",-shift(z),z,-shift(z+1.8),z+1.8,.12)

    turn_arrow = [(-.10,1.8),(.10,1.8),(.10,-.43),(.48,-.43),(.48,-.07),
                  (1.18,-.54),(.48,-1.01),(.48,-.65),(-.10,-.65)]
    through_arrow = [(-.10,1.8),(.10,1.8),(.10,-.82),(.55,-.52),
                     (0,-1.97),(-.55,-.52),(-.10,-.82)]
    for z in (13,21):
        for index,points in enumerate((turn_arrow,through_arrow,through_arrow)):
            center = -lane*(index+.5)
            mesh("Right arrow" if index == 0 else "Through arrow",
                 [(center+x,.024,z+d) for x,d in points],[tuple(range(len(points)))],white)

    for side in (-1,1):
        width = half + (lane if side > 0 else 0)
        approach = width if side > 0 else half
        detail("Main stop line",(-side*approach/2,.018,side*stop),
               (approach-.30,.022,.27),white)
        count = round((width+half)/.78)
        spacing = (width+half)/count
        for i in range(count):
            x = -width+(i+.5)*spacing
            detail("Main zebra stripe",(x,.018,side*walk),(.43,.022,2.2),white)
        for z in range(12,69,5):
            center = side*z
            detail("Center dash",(0,.008,center),(.11,.012,2.6),"#eae1ca")
            detail("Through divider",(lane,.014,center),(.11,.012,2.6),white)
            if side > 0:
                stripe("Through divider",-lane-shift(z-1.3),z-1.3,
                       -lane-shift(z+1.3),z+1.3,.11)
            else:
                detail("Through divider",(-lane,.014,center),(.11,.012,2.6),white)
        for x in (-1,1):
            widened = x < 0 and side > 0
            edge = half + (lane if widened else 0)
            branch_walk = side_stops[x] - 2.4
            sidewalk(x*(edge+.69),side*(cross+16)/2,1.38,16-cross)
            sidewalk(x*(edge+1.38+21)/2,side*(cross+.69),21-edge-1.38,1.38)
            kerb(cross,16,walk,x*(edge+.12),side,True)
            kerb(edge+.24,21,branch_walk,side*(cross+.12),x,False)
            detail("Main crossing tactile paving",(x*(edge+.56),.082,side*walk),
                   (.4,.012,1.48),"#d5a435","Tactile paving")
            detail("Side crossing tactile paving",(x*branch_walk,.082,side*(cross+.56)),
                   (1.48,.012,.4),"#d5a435","Tactile paving")
            for z in (13,26,39,52):
                if x > 0 and side > 0 and z == 13:
                    uturn_corner_house()
                else:
                    house(x*13,side*z,5.2,7.4,1,"#e6d9c1","#4d5358").location.x += x*(
                        6.2 + (shift(z) if widened else 0))
                tree(x*(9+(shift(z+4) if widened else 0)),side*(z+4),pink=z==26)
            if x > 0 or side < 0:
                detail("Edge stripe",(x*(half-.14),.009,side*(70+stop)/2),
                       (.13,.012,70-stop),white)
                detail("Corner verge",(x*(half+.8),-.04,side*35),(1.25,.075,60),"#879553","Grass")

        branch_stop = side_stops[side]
        branch_walk = branch_stop - 2.4
        detail("Side stop line",(side*branch_stop,.018,side*cross/2),
               (.27,.022,cross-.30),white)
        for i in range(-4,5):
            detail("Side zebra stripe",(side*branch_walk,.018,i*.78),(2.2,.022,.43),white)
        for curb in (-1,1):
            detail("Side shoulder",(side*(48+branch_stop)/2,.009,curb*(cross-.14)),
                   (48-branch_stop,.012,.13),white)
        for x in range(13,48,5):
            if x-1.3 >= branch_stop:
                detail("Side center dash",(side*x,.008,0),(2.6,.012,.11),"#eae1ca")
    export("uturn")


def junction(multilane=False):
    """The staggered multilane junction has a turn pocket only on the long-green side."""
    extra = 3 if multilane else 0
    RANDOM.seed(83)
    leaves.seed(27)
    detail("Ground", (0,-.24,0), (500,.42,500), "#829356", "Grass")
    detail("Main street", (0,-.08,0), (9+2*extra,.16,240), "#686971","Asphalt")
    white = "#f5f2dd"
    for sign in (-1,1):
        detail("Cross street",(sign*(43.5+extra),-.08,0),(78,.16,6+2*extra),"#686971","Asphalt")
        for side in (-1,1):
            detail("Footway",(sign*(5.24+extra),.02,side*(61.65+extra)),(1.48,.13,116.7),"#adaca1")
            detail("Sidewalk",(sign*(43.5+extra),.02,side*(3.72+extra)),(78,.13,1.44),"#adaca1")
            detail("Shoulder",(sign*(4.38+extra),.011,side*(62+extra)),(.08,.018,115),white)
            detail("Shoulder",(sign*(44+extra),.011,side*(2.86+extra)),(77,.018,.08),white)
            for k in range(9):
                z = side*(12+extra+12*k)
                if k < 7:
                    x = sign*(4.7+extra)
                    detail("Kerb stone",(x,.09,z),(.39,.026,11.96),"#99938a")
                    street_drain(x,z,base=.049)
                obj = house(sign*(7.4+RANDOM.random()*.6),z,5.1,7.4,1+(k+int(sign>0))%2,
                      ["#f0e4cb","#b2aba2","#c5c8b6"][k%3],"#515860",detailed=k==0)
                obj.location.x += sign*(3.05+extra)
                tree(sign*(6.15+extra),z+side*5, k in (0,2,5))
            for k in range(5):
                # Rotate a row of houses and their gardens toward the cross street.
                obj = house(side*7.45,sign*(17+extra+12*k),5.2,7.4,2,"#e6d9c1","#524943",detailed=False)
                x,y = obj.location.x,obj.location.y
                obj.location.x, obj.location.y = -y, x+side*(1.6+extra)
                obj.rotation_euler.z += pi/2
                tree(sign*(23+extra+12*k),side*(5.25+extra),k%2==0)
            utility_row(sign*(5.66+extra),[side*(8+extra+23*k) for k in range(6)])
        short_green = multilane and sign < 0
        stop_x = 4.5 if short_green else -sign*(1.5+extra/2)
        detail("Stop line",(stop_x,.015,sign*(7.86+extra)),(5.78 if short_green else 5.78+extra,.025,.28),white)
        detail("Side stop",(sign*(9.8+extra),.015,sign*(1.5+extra/2)),(.27,.025,2.72+extra),white)
        for k in range(11+8*multilane):
            detail("Walk stripe",((k-5-4*multilane)*.79,.012,sign*(5.52+extra)),(.42,.02,2.35),white)
        for k in range(7+8*multilane):
            detail("Side stripe",(sign*(7.43+extra),.012,(k-3-4*multilane)*.79),(2.35,.02,.42),white)
        detail("Center line",(sign*1.5,.014,sign*(63+extra)),(.11,.018,110),"#eca84d")
        if short_green:
            detail("Buffer edge",(1.5,.014,-65.5),(.1,.018,109),white)
            for z in range(-13,-119,-3):
                mesh("Buffer stripe", [(-1.45,.023,z-1),(1.45,.023,z+.75),
                                       (1.45,.023,z+1),(-1.45,.023,z-.75)], [(0,3,2,1)], white)
        else:
            detail("Turn pocket",(-sign*1.5,.014,sign*(13+extra)),(.1,.018,10),white)
            for k in range(17):
                detail("Lane divider",(-sign*1.5,.012,sign*(21+extra+6*k)),(.11,.02,3),white)
        for k in range(12):
            detail("Side divider",(sign*(11+extra+6*k),.012,0),(3,.02,.10),white)
        if multilane:
            for k in range(18):
                detail("Through divider",(sign*4.5,.012,14+6*k),(.11,.02,3),white)
                detail("Through divider",(sign*4.5,.012,-14-6*k),(.11,.02,3),white)
            for k in range(12):
                for side in (-1,1):
                    detail("Exit divider",(sign*(15+6*k),.012,side*3),(3,.02,.10),white)
        for d in (13,29,48,65,86):
            d += extra
            for lane in range(3 if multilane else 2):
                if short_green and lane == 0:
                    continue
                turn = lane == 0
                x = -sign*3*lane
                detail("Arrow stem",(x,.014,sign*(d+.6)),(.19,.02,2.4),white)
                if turn:
                    detail("Arrow elbow",(sign*.28,.014,sign*(d-.52)),(.72,.02,.2),white)
                    points=[(1.15,-.52),(.34,-.05),(.49,-.52),(.34,-.99)]
                else:
                    points=[(0,-1.97),(.55,-.52),(0,-.82),(-.55,-.52)]
                mesh("Direction",[(x+sign*a,.027,sign*(d+b)) for a,b in points],
                     [(2,1,0),(3,2,0)],white)
    export("multilane" if multilane else "junction")


def toll_plaza():
    RANDOM.seed(86)
    leaves.seed(208)
    p = loads((ROOT / "assets" / "lesson_layout.json").read_text())["etc"]
    entry, end, center, half, bar = (p[k] for k in ("entry","exit","center","halfWidth","bar"))
    edge = center+half
    white, steel, dark = "#f2eee1","#95a8ac","#334550"
    detail("Meadow",(0,-.35,-55),(620,.44,800),"#819457","Grass")
    fork = p["fork"]
    length = 110-fork
    midpoint = (110+fork)/2
    detail("Approach",(0,-.11,midpoint),(edge*2,.22,length),"#686971","Asphalt")

    # Continue the two lanes around a protected gore. Use the same parabola
    # as the simulation, then extend the tangent beyond the finish.
    def bend(d):
        t = min(d,32)
        return p["curve"]*t*(2*d-t)

    def ribbon(side, name, offset, width, height, shade, material=None):
        points = []
        faces = []
        for d in range(81):
            x = side*(bend(d)+offset)
            points.extend([(x-width/2,height,fork-d),(x+width/2,height,fork-d)])
            if d:
                k = d*2
                faces.append((k-2,k-1,k+1,k))
        mesh(name,points,faces,shade,material)

    # Guide sign truss, crash cushion and striped nose.
    for offset in p["signOffsets"]:
        for x in (-4.65,4.65):
            detail("Sign support",(x,3.2,fork+offset),(.25,6.4,.25),steel)
        for h in (4.8,6.1):
            detail("Gantry",(0,h,fork+offset),(10,.24,.28),steel)
    for i in range(6):
        detail("Cushion",(0,.11+i*.20,fork-.55),(1.15,.20,1.1),dark if i%2 else "#ffb327")
    for i in range(4):
        z = fork+1+i*1.3
        w = .56-i*.12
        mesh("Gore paint",[(-w,.014,z), (0,.014,z+.65), (w,.014,z),
                           (w,.014,z-.34),(0,.014,z+.31),(-w,.014,z-.34)],
             [(0,1,4,5),(1,2,3,4)],white)
    for side in (-1,1):
        x = side*edge
        detail("Edge line",(x-side*.12,.005,midpoint),(.13,.01,length),white)
        detail("Crash rail",(x+side*.14,.68,midpoint),(.16,.36,length),steel)
        ribbon(side,"Ramp",center,2*half,0,"#686971","Asphalt")
        for boundary,sign in ((edge,1),(center-half,-1)):
            ribbon(side,"White line",boundary-sign*.12,.13,.012,white)
            for d in range(0,80,2):
                a = side*(bend(d)+boundary+sign*.12)
                b = side*(bend(d+2)+boundary+sign*.12)
                # Shift each end to meet its next post.
                rail = detail("Ramp rail",(a,.68,fork-d-1),(.16,.36,2),steel)
                for vertex in rail.data.vertices:
                    if vertex.co.y > -fork+d+1:
                        vertex.co.x += b-a
                road_fixture("ramp_post",a,.39,fork-d)
                road_fixture("ramp_reflector",a,.9,fork-d)
        for z in range(fork,100,5):
            road_fixture("rail_post",x+side*.23,.36,z)
            road_fixture("rail_reflector",x+side*.13,.92,z)
        for i,z in enumerate(range(fork+3,84,9)):
            tree(side*(9+i%4),z+side*2,i%8==2)
        for z in range(fork+20,80,24):
            detail("Light pole",(side*5,4,z),(.14,8,.14),steel)
            detail("Lamp",(side*4.1,8,z),(2,.15,.36),dark)
            detail("Lens",(side*3.6,7.9,z),(1,.08,.32),white,"ETC canopy lens")
        for z in (entry+7,entry+19,entry+31):
            x=side*center
            detail("Guide arrow",(x,.009,z),(.18,.014,2.9),white)
            mesh("Guide tip",[(x-.64,.017,z-1),(x+.64,.017,z-1),(x,.017,z-2.7)],[(0,1,2)],white)
        # Short transverse paint marks announce the slower approach.
        for z in (6,1,-3,-7,-10,-13,-15,-17):
            detail("Deceleration stripe",(side*3.63,.011,z),(.84,.012,.31),white)
        for z in (entry-2,bar+1):
            for dx in (-1,1):
                detail("ETC sensor",(side*center+dx*1.94,1.12,z),(.22,2.24,.38),steel)
                detail("Reader",(side*center+dx*1.94,1.91,z+.2),(.21,.32,.06),dark)
    for z in list(range(entry+3,12,5))+list(range(fork+8,end,6)):
        detail("Lane guide",(0,.006,z),(.14,.012,2.6),white)
    for x in (0,center*2,-center*2):
        detail("Island",(x,.16,(entry+end)/2),(2*(center-half),.32,entry-end),"#bfb9a8")
        for i in range(6):
            detail("Hazard band",(x,.12+.21*i,entry-.26),(1.18,.21,.51),dark if i%2 else "#efa42a")
        for z in (entry-4,bar-1):
            detail("Column",(x,2.6,z),(.47,5.2,.52),steel)
        z=bar+6
        weathered_wall("Booth",(x,1.46,z),(1.13,2.86,3.7),"#dfdfcf","booth")
        detail("Booth glazing",(x,1.96,z),(1.16,1.14,3.74),"#345361")
        for dz in (-1.82,-.72,.72,1.82):
            detail("Mullion",(x,1.96,z+dz),(1.18,1.2,.06),white,"ETC booth mullion")
        detail("Awning",(x,3,z),(1.19,.2,4.1),"#216c6e")
    detail("Canopy",(0,5.26,bar+6),(13,.54,18),steel)
    detail("Fascia",(0,5.48,bar+6),(13.2,.31,18.2),"#146a67")
    for z in range(bar-2,entry-1,2):
        detail("Truss",(0,4.89,z),(11,.22,.15),dark)
    # Keep the entire approach and the visible ramp extensions clear of the hills.
    for i in range(24):
        a=tau*i/24
        x,z=155*cos(a),midpoint+length*.5*sin(a)+135*sin(a)
        ridge=[(x,24+11*cos(i*5),z)]+[(x+62*cos(tau*j/12),-.4,z+62*sin(tau*j/12)) for j in range(12)]
        mesh("Foothills",ridge,[(0,(j+1)%12+1,j+1) for j in range(12)],"#839a88")
    export("etc")


def rural():
    RANDOM.seed(42)
    leaves.seed(101)
    layout = loads((ROOT / "assets" / "lesson_layout.json").read_text())
    edge, lines = layout["laneWidth"],layout["rural"]["stops"]
    crossings = [line-3.4 for line in lines]
    rng = Random(513)
    detail("Valley floor",(0,-.32,-48),(650,.45,650),"#818e53","Grass")
    detail("Country road",(0,-.11,-48),(edge*2,.22,290),"#686971","Asphalt")
    for line,cross in zip(lines,crossings):
        detail("Farm crossing",(0,-.09,cross),(104,.17,4.6),"#686971","Asphalt")
        detail("Stop stripe",(-edge/2,.009,line-.16),(edge-.12,.018,.32),"#fff9e7")
    # A road legend at the first crossing, a roadside sign at the second.
    x, z = -edge-.47, lines[1]
    marker("fixture_stop_rural",x,z)
    for side in (-1,1):
        for start,end in [(-190,crossings[1]-2.3),(crossings[1]+2.3,crossings[0]-2.3),(crossings[0]+2.3,95)]:
            length = end-start
            center = (start+end)/2
            detail("Grass verge",(side*(edge+.63),-.055,center),(1.26,.105,length),"#8f9a5e","Grass")
            detail("Irrigation ditch",(side*(edge+.26),.001,center),(.48,.01,length),"#414c44")
            for dx in (.04,.47):
                detail("Drain edge",(side*(edge+dx),.016,center),(.085,.046,length),"#b6b5a6")
            for i in range(int(length//4)):
                pz = start+2+i*4
                if abs(pz-lines[1])<1 and side<0:
                    continue
                detail("Delineator",(side*(edge+.54),.35,pz),(.082,.8,.09),"#eceadd")
                road_fixture("field_reflector",side*(edge+.54),.68,pz)
            fields = max(1,round(length/19))
            for i in range(fields):
                pz = start+(i+.5)*length/fields
                depth = length/fields-.28
                shade = rng.choice(["#afbc59","#c4bb72","#769946","#6e9849"])
                detail("Paddy",(side*17,-.086,pz),(26.7,.16,depth),shade)
                detail("Bund",(side*17,.049,pz+depth/2),(26.9,.16,.28),"#728344")
                for k in range(29):
                    detail("Crop row",(side*(4+k*.84),.038,pz),(.28,.09,depth-.38),"#899944")
                if i%2 == 0:
                    tree(side*31,pz,pink=False)
        # The other farmhouses sit behind the fields.
        for i,pz in enumerate((19,-31,-54,-96,-121)):
            if i%2 != int(side>0):
                continue
            obj = house(side*7.8,pz,5.5,7.8,1+i%2,"#f2dfc4","#3f4b53")
            obj.location.x += side*11
            tree(side*13.8,pz-4.3,i%3==0)
            tree(side*14.5,pz+4.3)
        for i,pz in enumerate((32,4,-22,-43,-62,-88,-108,-131)):
            if (i+int(side>0))%3:
                tree(side*3.54,pz,i in (1,5))
    # A single-storey house on the near-right corner masks approaching traffic
    # while keeping the crossing, ditch and opposite stop sign clear.
    corner_z = crossings[1]+6.45
    detail("Corner house yard",(6.65,.055,corner_z),(7.2,.065,7.8),"#a49e83","Grass")
    house(6.7,corner_z,5.2,6.7,1,"#e4ddcb","#4d5358")
    utility_row(3.3,[48,23,-2,-27,-52,-81,-106,-131])
    # Layered wooded ridges close the horizon beyond the playable road.
    for layer,shade in enumerate(("#869d85","#98ada4","#afbfbd")):
        for i in range(16):
            a = tau*i/16+layer*.16
            distance = 158+layer*42
            x,z = cos(a)*distance,-46+sin(a)*distance
            radius = rng.uniform(45,72)
            points = [(x,rng.uniform(17,33)+layer*10,z)]
            for j in range(13):
                t = tau*j/13
                points.append((x+radius*cos(t),-.4,z+radius*sin(t)))
            mesh("Ridge",points,[(0,(j+1)%13+1,j+1) for j in range(13)],shade)
    export("rural")


def neighborhood():
    layout = loads((ROOT / "assets" / "lesson_layout.json").read_text())
    edge = layout["laneWidth"]
    exit_z = layout["drivewayZ"]
    exit_half_width = layout["drivewayWidth"] / 2
    lot_left, lot_right = layout["lotLeft"], layout["lotRight"]
    lot_depth = layout["lotDepth"]
    lot_width = lot_right - lot_left
    lot_center = (lot_left + lot_right) / 2
    road_start, road_end = layout["roadStartZ"], layout["roadEndZ"]
    road_center = (road_start + road_end) / 2
    road_length = road_start - road_end

    detail("Ground", (0,-0.195,-65), (500,0.36,550), "#829356", "Grass")
    for side in (-1,1):
        detail("Driveway edging",(-5.29,.034,exit_z+side*(exit_half_width+.08)),
               (4.82,.095,.14),"#adaca1")
    detail("Garden boundary",(12,.73,road_center),(.25,1.5,road_length),
           "#afa99e","Masonry")
    for z in (3.6,4.47):
        foliage(-6.53,.56,z,.85,False,True)
        detail("Boxwood",(-6.53,.25,z),(.76,.52,.85),"#67813f","Hedge")
    detail("Two-way residential street", (0,-0.10,road_center), (2*edge,0.20,road_length), "#686971","Asphalt")
    detail("Parking lot asphalt", (lot_center,-0.087,exit_z), (lot_width,0.19,lot_depth), "#686971","Asphalt")
    apron_width = -edge - lot_right
    detail("Driveway apron", ((lot_right-edge)/2,-0.086,exit_z),
          (apron_width,0.19,2*exit_half_width), "#686971","Asphalt")
    detail("Exit stop line", (layout["stopX"],0.026,exit_z), (0.15,0.024,4.50), "#f5eee0")

    for side in (-1,1):
        spans = [(road_end, road_start)]
        if side < 0:
            spans = [(road_end,exit_z-exit_half_width), (exit_z+exit_half_width,road_start)]
        for start, end in spans:
            length, center = end-start, (start+end)/2
            detail("Narrow concrete gutter", (side*(edge+0.20),0.015,center),
                  (0.40,0.078,length), "#adaca1")
            detail("Road edge stripe", (side*(edge-0.13),0.012,center),
                  (0.09,0.017,length), "#dedbcb")
            for z in range(int(start)+2,int(end)-1,5):
                if abs(z)<85 and (z-int(start)-2)%10 == 0:
                    street_drain(side*(edge+.2),z+.6)
                detail("Concrete drain joint", (side*(edge+0.21),0.057,z),
                      (0.32,0.009,0.034), "#817f75")
        for i, z in enumerate((17,7,-5,-17,-30,-44,-59,-75,-91,-107,-123,-139)):
            if side < 0 and z == 7:
                continue
            house(side*(6.8+RANDOM.uniform(0,1.2)),z,4.8+RANDOM.random()*1.4,7.0+RANDOM.random()*1.9,
                  1+(i+int(side>0))%2,
                  ["#d3c3a6","#f2dfc4","#e5d8bf","#b3a69a","#d7cfc4"][i%5],
                  ["#3f4b53","#4d5962","#63615d"][i%3])
            if i%2 == 0 and (side > 0 or z < 0):
                tree(side*4.06, z-2.1 if z == 17 else z-5.1, pink=i<7 and z!=17)
        x = side * (edge + 0.78)
        poles = (17,-8,-31,-56,-84,-109,-135)
        utility_row(x,poles)
    for z in range(int(road_start)-3,int(road_end)+2,-6):
        detail("Dashed center marking", (0,0.014,z), (0.09,0.018,2.9), "#eae1ca")

    for side in (-1,1):
        z = exit_z + side*(lot_depth/2 - 0.21)
        detail("Parking lot curb", (lot_center,0.08,z), (lot_width,0.16,0.20), "#bcb7a6")
        end_z = z - side*0.44
        line_z = end_z - side*1.76
        for i in range(4):
            x = lot_left + 0.65 + i*2.55
            detail("Individual parking bay line", (x,0.025,line_z), (0.075,0.022,3.52), "#e9e0c9")
            if i < 3:
                block("Concrete wheel stop", (x+1.27,0.075,end_z-side*0.36),
                      (0.86,0.15,0.15), "#aea997", bevel=0.035)
    for x in (lot_left+0.41,lot_right-0.35):
        block("Parking lot light post", (x,2.0,exit_z-6.12), (0.12,4.0,0.12), "#5b6360", bevel=0.025)
        block("Parking lot luminaire", (x,4.0,exit_z-5.86), (0.25,0.10,0.72), "#49565a", bevel=0.04)

    sign_z = exit_z + exit_half_width + 0.18
    sign_x = layout["stopX"] - 0.54
    marker("fixture_stop_street",sign_x,sign_z)
    for x,z in ((-6.5,3.14),(4.3,3.25),(-16.6,-1),(-16.4,16),(13,12),(12,-7),(-8,-51),(8,-76),(-10,-96)):
        tree(x,z,True)
    tree(4.18,10.36,True)
    tree(-11.2,.55,False)
    tree(-14.8,.24,True)
    for x,z in [(-7,4.3),(-4.8,4.58),(-4.25,11.4),(4.1,5.4),(4.1,9.5)]:
        foliage(x,.48,z,1.0,False,True)
    # Rear boundary seen through the interior mirror.
    detail("Parking boundary",(lot_left-.55,.59,exit_z),(.21,1.21,lot_depth),"#afa99e","Masonry")
    detail("Garden coping",(lot_left-.55,1.24,exit_z),(.29,.08,lot_depth),"#78756e")
    for dz in range(-6,7,2):
        foliage(lot_left-.94,1.58,exit_z+dz,2.1,False,True)
    tree(lot_left-1.2,exit_z-1.5,True)
    tree(lot_left-1.7,exit_z+2.9)
    # Light outer branches overhang the apron and break up the afternoon shadows.
    foliage(-9.5,4.12,3.03,2.36,False,density=46)
    foliage(-11.7,4.08,2.51,2.14,False,density=56)
    export("neighborhood")


def set_finish(name, roughness, metallic=0, coat=0, alpha=1):
    material = materials[name]
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Coat Weight"].default_value = coat
    shader.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        material.surface_render_method = "BLENDED"


def closed_mesh(name, points, faces, shade, material, smooth=False):
    obj = mesh(name, points, faces, shade, material)
    data = bmesh.new()
    data.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(data, faces=list(data.faces))
    data.to_mesh(obj.data)
    data.free()
    for face in obj.data.polygons:
        face.use_smooth = smooth
    return obj


def loft(name, rings, shade, material):
    size = len(rings[0])
    points = [point for ring in rings for point in ring]
    faces = [tuple(reversed(range(size)))]
    for start in range(0, len(points) - size, size):
        for index in range(size):
            a, b = start + index, start + (index + 1) % size
            faces.append((a, b, b + size, a + size))
    faces.append(tuple(range(len(points) - size, len(points))))
    return closed_mesh(name, points, faces, shade, material, smooth=True)


def trim(name, points, radius, shade, material, loop=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 2
    curve.bevel_depth = radius
    curve.bevel_resolution = 5 if "wheel" in name.lower() else 3
    curve.use_fill_caps = True
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, (x, h, z) in zip(spline.points, points):
        point.co = (x, -z, h, 1)
    spline.use_cyclic_u = loop
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    return paint(bpy.context.object, material, shade)


def rim_profile(name, center, profile, shade, material, sides=40):
    x, h, z = center
    rings = [[(x + offset, h + radius * cos(i * tau / sides), z + radius * sin(i * tau / sides))
              for i in range(sides)] for offset, radius in profile]
    return loft(name, rings, shade, material)


def shape_panel(name, corners, shade, material):
    return mesh(name, corners, [tuple(range(len(corners)))], shade, material)


def steering_wheel(steering_z):
    """Wheel-local millimetres: X right, Y up the rim, Z toward driver."""
    pivot = bpy.data.objects.new("SteeringWheel", None)
    bpy.context.collection.objects.link(pivot)
    pivot.location = (.327, -steering_z, 1.090)
    pivot.rotation_euler.x = 1.201
    batches = {}
    leather, satin, shell = "Molded graphite", "Steering satin nickel", "Control surrounds"
    thread, marker, keys, ink = "Rim stitching", "Wheel marker", "Steering keys", "Key markings"
    palette = {leather:"#233038", satin:"#8b9090", shell:"#20242a", thread:"#857969",
               marker:"#ffce52", keys:"#41464d", ink:"#e4e5dd"}

    def surface(material, rings, loop=False, caps=True):
        points, faces = batches.setdefault(material, ([], []))
        base, n = len(points), len(rings[0])
        for row in rings:
            points.extend((x*.001,z*.001,-y*.001) for x,y,z in row)
        for i in range(len(rings) if loop else len(rings)-1):
            a = base+i*n
            b = base+((i+1) % len(rings))*n
            # Two points form an open ribbon (stitches), not a closed tube.
            for j in range(1 if n == 2 else n):
                k = (j+1) % n
                faces.append((a+j,a+k,b+k,b+j))
        if caps and not loop:
            faces.append(tuple(range(base+n-1,base-1,-1)))
            faces.append(tuple(range(len(points)-n,len(points))))

    def rounded(v, power):
        return (1 if v >= 0 else -1)*abs(v)**power

    def contour(rx, ry, power=.55, steps=32):
        for j in range(steps):
            a = tau*j/steps
            yield rx*rounded(cos(a),power), ry*rounded(sin(a),power)

    def pad(material, x, y, z, w, h, depth, tilt=0, taper=0, power=.45):
        # Rounded edges, a shallow crown and a narrower lower shoulder.
        profile = ((0,.83),(.18,.98),(.45,1),(.75,.98),(.94,.88),(1,.58))
        surface(material, [[(x+u*(1+taper*v/h),y+v+tilt*u,z+d*depth)
                            for u,v in contour(w*r,h*r,power)] for d,r in profile])

    def rim(a, b, extra=0):
        # The outside circle stays fixed. Thumb rests swell inward near ten and two.
        side = sin(a)
        thumb = 7*exp(-((side-.43)/.16)**2) + 3*exp(-((side+.20)/.27)**2)
        fingers = .65*sin(36*a)*abs(cos(a))**8*max(0,-sin(b))
        radius = 174-thumb/2 + (18+thumb/2+extra)*cos(b)
        depth = (17.8+thumb*.36+extra+fingers)*sin(b)
        return (radius*cos(a),radius*sin(a),depth)

    surface(leather, [[rim(tau*i/224,tau*j/32) for j in range(32)]
                      for i in range(224)],loop=True)
    surface(marker, [[rim(pi/2+.12*(i/10-.5),tau*j/32,.56) for j in range(32)]
                     for i in range(11)],caps=False)
    # The seam follows the variable profile, including the thumb bolsters.
    for i in range(164):
        a = i*tau/164
        if abs(a-pi/2) < .076:
            continue
        for b in (1.99,2.21):
            surface(thread, [[rim(a+offset,b+db,.38) for db in (-.03,.03)]
                             for offset in (0,.024)],caps=False)

    for s in (-1,1):
        # Blend the spokes into the rim, leaving the cluster visible above.
        sections = [(38,-8,-7,36,18),(61,-7,-5,34,17),(87,-5,-3,29,16),
                    (116,-2,-1,25,15),(139,0,0,22,16),(151,0,0,25,17),
                    (161,0,0,32,18),(170,0,0,33,17)]
        surface(leather,[[(s*x,y+u,z+v) for u,v in contour(h,d,.69)]
                         for x,y,z,h,d in sections])
        # Recess the switches into the spoke and use a narrow satin edge.
        surface(satin,[[(s*x,y+u,z+v) for u,v in contour(h,2,.5,16)]
                       for x,y,z,h in [(70,-33,11,4),(89,-29,14,3),(112,-24,14,2),
                                       (129,-20,13,1.5)]])
        pad(shell,s*105,-3,9,33,21,7,s*.09,.06)
        for col in (-1,1):
            for row in (-1,1):
                x,y = s*(105+col*14), -3+row*8.2+col*1.5
                pad(keys,x,y,15.5,12.7,7.6,4,s*.09)
                if col == -1:
                    pad(ink,x,y,20,4,.78,.32,s*.09)
                    if row == 1:
                        pad(ink,x,y,20,.78,4,.32)
                else:
                    for half in (-1,1):
                        pad(ink,x+half*2.25,y,20,2.6,.85,.32,-half*row*.78)
    # One tapered lower spoke joins the horn pad to the lower rim.
    stem = [(-42,-6,47,18),(-60,-5,42,17),(-95,-4,33,14),
            (-132,-2,26,14),(-157,0,24,15),(-172,0,25,15)]
    surface(leather,[[(u,y,z+v) for u,v in contour(w,d,.64,24)] for y,z,w,d in stem])
    surface(shell,[[(u,y,z+d+v) for u,v in contour(w*.62,1.8,.58,20)]
                   for y,z,w,d in stem[1:-1]])

    pad(shell,0,-5,-32,84,60,51,taper=.14,power=.78)
    pad(leather,0,-5,9,79,56,26,taper=.15,power=.77)
    # Small original oval badge with a raised mountain line.
    pad(satin,0,-3,34,21,13,2.6,power=1)
    pad(shell,0,-3,36,18.6,10.6,1.2,power=1)
    for x1,y1,x2,y2 in [(-13,-7,-3,3),(-3,3,6,-7),(1,-1,6,3),(6,3,13,-7)]:
        surface(satin,[[(x,y+u,37.8+v) for u,v in contour(1.5,.7,.8,12)]
                       for x,y in [(x1,y1),(x2,y2)]])

    for material,(points,faces) in batches.items():
        obj = closed_mesh("Wheel "+material,points,faces,palette[material],material,smooth=True)
        obj.parent = pivot
        obj["driverOnly"] = material not in (leather, shell)
    set_finish(satin,roughness=.52,metallic=.52)
    set_finish(shell,roughness=.58,coat=.08)


def column_switch(side, steering_z):
    """Sculpt the molded knee and oval controls in millimetres from the pivot."""
    base = (.327,1.095,steering_z-.069)
    polymer, selector, ink = "Stalk polymer", "Stalk selector", "Key markings"
    parts = []

    def point(u, v, depth):
        x,y,z = base
        return x+side*u*.001,y+v*.001,z+depth*.001

    def grip(name, profiles, material=polymer, shade="#24272a"):
        rings = []
        for distance, height, depth, half_height, half_depth in profiles:
            ring = []
            for i in range(32):
                a = i*tau/32
                u,v = cos(a),sin(a)
                ring.append(point(distance,height+half_height*copysign(abs(u)**.78,u),
                                  depth+half_depth*copysign(abs(v)**.78,v)))
            rings.append(ring)
        parts.append(loft(name,rings,shade,material))

    neck = [(79,0,-1,16,18),(99,1,-1,16,17),(119,3,-3,12,13),
            (140,10,-5,9,10),(158,20,-5,10,11),(180,26,-3,13,14)]

    def mark(path, depth=12):
        parts.append(trim("Stalk marking",[point(u,v,depth) for u,v in path],
                          .00054,"#e4e5dd",ink))

    def collar(name, start, end, height, depth, h, d):
        grip(name,[(start,height,depth,h-1,d-1),(start+1,height,depth,h,d),
                   (end-1,height,depth,h,d),(end,height,depth,h-1,d-1)],selector,"#292d30")

    if side>0:
        grip("Signal switch body",neck+[(205,28,-2,15,16),(230,28,-1,15,16),
                                      (236,28,-1,14,15),(238,28,-1,13,14)])
        grip("Light selector end",[(239,28,-1,13,14),(240,28,-1,15,16),
                                   (260,27,0,15,16),(273,27,0,14,15),
                                   (278,27,0,12,13),(279,27,0,9,10)],selector,"#292d30")
        for s in (-1,1):
            mark([(218+s*2,28),(218+s*9,28),(218+s*6,31)],14.7)
            mark([(218+s*9,28),(218+s*6,25)],14.7)
        mark([(245,27),(252,27)],16.2)
    else:
        grip("Wiper switch body",neck+[(200,27,-2,14,15),(220,27,-2,13,15),
                                      (224,27,-2,12,13)])
        collar("Rear wiper selector",225,237,27,-2,14,15)
        grip("Wiper end cap",[(238,27,-2,12,13),(240,27,-2,14,15),
                              (263,26,-2,14,15),(271,26,-2,12,13),
                              (274,26,-2,9,10)],selector,"#292d30")
        mark([(199,30),(205,32),(213,32),(219,30),(216,24),(202,24),(199,30)],13.5)
        mark([(208,24),(213,30)],13.5)
        mark([(229,28),(233,28)],13.4)
        for u in (242,246,250):
            mark([(u,22),(u,23.6)],13.2)
    return base, parts


def cabin_details(z):
    """Close-range inserts; the flat vent strip and live display remain separate."""
    shell, nickel = "Control surrounds", "Steering satin nickel"
    def insert(name, pos, size, radius=.002, metal=False):
        return block(name,pos,size,"#bbbcb9" if metal else "#151921",
                     nickel if metal else shell,radius)

    # A shallow instrument bezel, chamfered lower rail and matched end caps.
    for side in (-1,1):
        insert("Display edge",(.327+side*.167,1.089,z-.102),(.004,.089,.014),.0018,True)
        insert("Vent end cap",(side*.666,.976,z+.001),(.009,.033,.004),.0015,True)
        for x in (.084,.565):
            insert("Vent tab",(side*x,.976,z+.0015),(.034,.008,.004),.0015,True)
    insert("Display chin",(.327,1.042,z-.101),(.329,.003,.013),.0014,True)
    insert("Vent shadow",(0,.995,z+.0005),(1.334,.004,.002),.0009)
    insert("Vent lower lip",(0,.957,z+.0005),(1.334,.003,.002),.0008,True)
    insert("Hazard bezel",(0,.976,z+.002),(.062,.042,.006),.0028)
    insert("Hazard key",(0,.976,z+.005),(.050,.031,.006),.0028)
    trim("Warning triangle",[(-.012,.968,z+.008),(.012,.968,z+.008),(0,.987,z+.008)],
         .00145,"#ec5139","Hazard enamel",True)

    # Recessed windscreen outlets on the sloping portion of the cowl.
    for side in (-1,1):
        for row in range(3):
            d = .204 + .010*row
            height = 1.020+(d-.163)*.066/(1.266+z-.163)
            slot = insert("Demister",(side*.311,height,z-d),(.505,.0028,.006),.0013)
            slot.rotation_euler.x = .255
    # Two lines of flat saddle stitching on either side of the upholstery join.
    trim("Pad joint",[(-.657,1.0197,z-.042),(.657,1.0197,z-.042)],.0014,"#151921",shell)
    points, faces = [], []
    for row in (-1,1):
        for i in range(164):
            x = i*.008-.655
            k = len(points)
            points.extend((x+u,1.0205,z-.042+row*.004+v)
                          for u,v in [(0,0),(.0007,.00065),(.005,.00065),(.0057,0),(.005,-.00065),(.0007,-.00065)])
            faces.append(tuple(range(k,k+6)))
    mesh("Dash stitches",points,faces,"#b49d7e","Rim stitching")

    for side in (-1,1):
        # Sunk circular tweeter set into the horizontal window sill.
        x = side*.695
        for radius, height, mat in [(.032,1.1342,nickel),(.030,1.135,shell)]:
            rings = [[(x+radius*cos(i*tau/48),level,-.658+radius*sin(i*tau/48))
                      for i in range(48)] for level in (1.133,height)]
            loft("Tweeter",rings,"#151921" if mat==shell else "#bbbcb9",mat)
        for i in range(-4,5):
            length = sqrt(.027**2-(i*.0056)**2)*2
            detail("Grille",(x+i*.0056,1.1355,-.658),(.001,.001,length),"#41464d","Steering keys")
        insert("Door inlay",(side*.653,1.062,-.535),(.006,.012,.586),.0025,True)
        insert("Handle pocket",(side*.650,1.003,-.515),(.011,.076,.215),.005)
        trim("Door release",[(side*.645,1.016,-.594),(side*.628,1.016,-.562),
                             (side*.626,1.016,-.450)],.0075,"#bbbcb9",nickel)


def upholstered_seat(x, z, *, rear=False):
    cloth = "Woven seat cloth"
    shade = "#454946"
    def contour(width, depth):
        for i in range(24):
            a = tau*i/24
            u, v = cos(a), sin(a)
            yield width*copysign(abs(u)**.55,u), depth*copysign(abs(v)**.62,v)

    if rear:
        cushion = [(-.232,.18,.649,.032),(-.196,.49,.666,.061),
                   (-.10,.613,.675,.066),(.078,.618,.660,.061),(.172,.55,.645,.035)]
        back = [(.648,.54,.146,.045),(.738,.601,.166,.075),(.972,.602,.223,.073),
                (1.153,.573,.269,.059),(1.22,.48,.281,.037)]
    else:
        cushion = [(-.249,.155,.682,.027),(-.21,.220,.687,.053),
                   (-.115,.244,.687,.056),(.064,.246,.666,.055),(.222,.209,.634,.035)]
        back = [(.632,.182,.176,.041),(.737,.220,.202,.073),(.916,.235,.250,.078),
                (1.095,.236,.294,.059),(1.211,.209,.313,.047),(1.249,.150,.326,.034)]

    # The front lip supports the thighs, while the hip point sits lower.
    loft("Rear bench cushion" if rear else "Front seat cushion",
         [[(x+u,h+v+.016*(u/width)**4*(v>0),z+depth)
           for u,v in contour(width,pad)] for depth,width,h,pad in cushion],shade,cloth)
    # Widen the shoulder region and wrap the side bolsters forward.
    loft("Rear bench backrest" if rear else "Front seat backrest",
         [[(x+u,h,z+depth+v-.023*(u/width)**4*(v<0))
           for u,v in contour(width,pad)] for h,width,depth,pad in back],shade,cloth)

    top, _, depth, _ = back[-1]
    for head_x in ((x-.348,x+.348) if rear else (x,)):
        for offset in (-.056,.056):
            trim("Head restraint post",[(head_x+offset,top-.025,z+depth),
                                        (head_x+offset,top+.083,z+depth+.016)],
                 .007,"#a7aba8","Satin nickel trim")
        block("Rear head restraint" if rear else "Front head restraint",
              (head_x,top+.124,z+depth+.005),(.244,.173,.127),
              shade,cloth,.044)


def car():
    paint_color = "#c8bda1"
    roof_color = "#e7dfc8"
    dark = "#233038"
    rubber = "#24282a"
    alloy = "#a8acac"
    glass = "#526a72"
    line = "#60594d"
    # Visual axle positions keep both overhangs short within the lesson footprint.
    axles = (-1.257, 1.324)
    # Perspective-adjusted reference: 1.067 front/rear door width and
    # 0.258 fixed/main clear glass width at mid-height, excluding seals.
    front_seam, b_post, c_post = -.767, .135, .980
    divider = -.932
    divider_top = -.745
    # All front-row fittings follow the driver eye along the car's longitudinal axis.
    eye_z = -.23
    steering_z = eye_z - .447
    dash_z = eye_z - .62
    seat_z = eye_z - .051
    mirror_z = -.818
    # Build in body coordinates. Raise the axles within the arches, then
    # place the entire assembly on the original tyre contact plane.
    suspension_drop = .070
    wheel_height = .295 + suspension_drop

    # The GLB axes are X across the car, Y up, and negative Z toward the nose.
    def painted(name, position, size, bevel=0.02):
        return block(name, position, size, paint_color, "Champagne pearl paint", bevel)

    def dark_part(name, position, size, bevel=0.012):
        return block(name, position, size, dark, "Molded graphite", bevel)

    footwell = {-1.24:.640, -.98:.476, -.46:.465, 0:.465, .53:.479, 1.10:.501, 1.50:.652}

    def body_ring(z, width, belt, base):
        # Recess the floor between the sills instead of carrying the hood across the cabin.
        cabin = z in footwell
        inner = .695 if cabin else belt+.018
        center = footwell[z] if cabin else belt+.027
        foot_edge = center if cabin else inner + (center-inner)*(1-.78/.87)
        underside = center-.042 if cabin else base
        return [
            (-width * 0.90, base, z), (-width*.85,base,z), (-width*.80,underside,z),
            (width*.80,underside,z), (width*.85,base,z), (width * 0.90, base, z),
            (width * 0.99, base + 0.035, z), (width, belt - 0.10, z),
            (width * 0.98, belt - 0.03, z), (width * 0.92, belt, z),
            (width*.89,belt+.004,z), (width*.87,inner,z),
            (width*.78,foot_edge,z), (0,center,z), (-width*.78,foot_edge,z),
            (-width*.87,inner,z), (-width*.89,belt+.004,z), (-width*.92,belt,z),
            (-width * 0.98, belt - 0.03, z), (-width, belt - 0.10, z),
            (-width * 0.99, base + 0.035, z),
        ]

    sections = [
        (-1.752,.66,.975,.46), (-1.732,.702,1.006,.46),
        (-1.665,.750,1.042,.62), (-1.51,.767,1.048,.68),
        (-1.39,.774,1.066,.69), (-1.321,.777,1.073,.69), (-1.24,.78,1.103,.69),
        (-.98,.783,1.111,.69), (-.46,.788,1.121,.69), (0,.792,1.13,.69),
        (.53,.793,1.143,.69), (1.10,.793,1.157,.69),
        (1.50,.781,1.157,.69), (1.68,.756,1.153,.54),
        (1.743,.69,1.114,.49),
    ]
    loft("Stamped body and hood", [body_ring(*section) for section in sections], paint_color, "Champagne pearl paint")
    carpet = []
    for z,width,_,_ in sections:
        if z in footwell:
            h = footwell[z]+.009
            carpet.append([(-width*.872,.709,z),(-width*.78,h,z),(width*.78,h,z),(width*.872,.709,z)])
    panels = [(i,i+4,i+5,i+1) for row in range(len(carpet)-1) for i in range(row*4,row*4+3)]
    mesh("Molded footwell carpet",[p for row in carpet for p in row],panels,"#333638","Cabin carpet")

    def body_width(z):
        for (a, wa, _, _), (b, wb, _, _) in zip(sections, sections[1:]):
            if a <= z <= b:
                return wa + (wb - wa) * (z - a) / (b - a)
        raise ValueError(f"Outside the body: {z}")

    for side in (-1, 1):
        rings = []
        for index in range(129):
            z = -1.71 + 3.42 * index / 128
            wheel_offset = min(abs(z - axle_z) for axle_z in axles)
            bottom = wheel_height + sqrt(.326**2 - wheel_offset**2) if wheel_offset < .326 else .295
            width = body_width(z)
            outer = width * (0.94 if wheel_offset > 0.345 else 0.985)
            rings.append([
                (side * width, .738, z), (side * width * 0.992, .716, z),
                (side * outer, bottom + 0.014, z), (side * (outer - 0.021), bottom, z),
                (side * (outer - 0.065), bottom + 0.013, z), (side * (width - 0.067), .738, z),
            ])
        loft("Sculpted doors and open wheel arches", rings, paint_color, "Champagne pearl paint")
        for axle_z in axles:
            arch_trim = [(side * (body_width(axle_z + 0.327 * cos(a)) * 0.988),
                          wheel_height + sin(a) * 0.326, axle_z + cos(a) * 0.327)
                         for a in (pi * i / 25 for i in range(26))]
            trim("Wheel arch edging", arch_trim, 0.008, dark, "Molded graphite")

        for z in (front_seam, b_post, c_post):
            x = side * (body_width(z) + 0.004)
            # Stop each door seam at the wheel arch or the lower sill.
            offset = min(abs(z - axle) for axle in axles)
            bottom = wheel_height + sqrt(max(0, .327**2 - offset**2)) if offset < .327 else .393
            trim("Door shut line", [(x*.951,1.123,z), (x,1.059,z), (x,.74,z),
                                    (x*(.988 if offset < .327 else .953),bottom,z)], .004, line, "Body panel seals")
        trim("Lower door seam", [(side * body_width(z) * .958, .393, z)
                                 for z in (front_seam, -.46, 0, b_post, .53, c_post)],
             .004, line, "Body panel seals")
        for z in (b_post-.13, b_post+.13):
            x = side * (body_width(z) + 0.001)
            dark_part("Door handle recess", (x, 1.044, z), (0.033, 0.052, 0.155))
            painted("Door handle", (x + side * 0.017, 1.050, z), (0.032, 0.025, 0.132))
        # Taper the back away from the driver's sightline on both sides.
        rings = []
        for depth, width, height, radius in (
            (.078,.068,.029,.013), (.081,.103,.048,.017),
            (.089,.132,.064,.015), (.101,.150,.076,.010),
            (.108,.154,.080,.008), (.112,.152,.078,.007),
        ):
            ring = []
            for corner, (sx, sy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
                for step in range(5):
                    angle = (corner+step/4)*pi/2
                    ring.append((side*(.849+.55*(.112-depth))+sx*(width/2-radius)+radius*cos(angle),
                                 1.203+sy*(height/2-radius)+radius*sin(angle), divider+depth))
            rings.append(ring)
        loft("Side mirror housing", rings, dark, "Molded graphite")
        trim("Mirror stalk", [(side*.722,1.134,divider+.070),
                              (side*.758,1.15,divider+.076),
                              (side*.805,1.184,divider+.096)], .012, dark, "Molded graphite")
        block("Side mirror glass", (side*.849,1.203,divider+.112), (.142,.069,.003),
              "#83969b", "Mirror inserts", .001)

    def window(name, corners, opacity=0.24):
        trim(f"{name} weather seal", corners, 0.015, dark, "Molded graphite", loop=True)
        return shape_panel(name, corners, glass, f"Automotive glazing {opacity}")

    # The fixed quarter light and sliding door share the same belt as the front door.
    for side in (-1,1):
        def edge(x,h,z):
            return side*x,h,z

        window("Front quarter glass", [
            edge(.73,1.122,-1.275),edge(.733,1.134,divider-.041),
            edge(.692,1.597,divider_top-.041),edge(.685,1.595,-.954)])
        side_windows = [
            [edge(.733,1.134,divider+.041),edge(.741,1.158,b_post-.102),
             edge(.702,1.61,b_post-.102),edge(.692,1.598,divider_top+.041)],
            [edge(.741,1.158,b_post+.102),edge(.739,1.175,c_post-.079),
             edge(.702,1.602,c_post-.079),edge(.702,1.61,b_post+.102)],
            [edge(.739,1.175,c_post+.079),edge(.729,1.18,1.46),edge(.721,1.20,1.501),
             edge(.714,1.24,1.515),edge(.696,1.475,1.491),edge(.694,1.53,1.46),
             edge(.695,1.572,1.414),edge(.702,1.595,c_post+.079)],
        ]
        for index, corners in enumerate(side_windows):
            window(f"Side window {index + 1}", corners, .24 if index == 0 else .66)
        trim("Front pillar", [edge(.73,1.082,-1.321),edge(.684,1.605,-1.00)], .046,
             dark,"Molded graphite")
        trim("Quarter light divider",[edge(.733,1.113,divider),edge(.692,1.623,divider_top)],
             .041,dark,"Molded graphite")
        for z,width in ((b_post,.204),(c_post,.158)):
            dark_part("Blackout pillar",edge(.722,1.38,z),(.05,.49,width),.012).rotation_euler.y = -side*.085
        painted("Tailgate pillar",edge(.69,1.37,1.578),(.121,.495,.16),.055).rotation_euler.x = -.09
        trim("Roof side rail",[edge(.69,1.625,-1.005),edge(.71,1.647,-.22),
             edge(.71,1.635,1.26),edge(.689,1.60,1.573)],.042,roof_color,"Warm ivory roof paint")
        trim("Window sill molding",[edge(.73,1.105,-1.286),edge(.733,1.12,front_seam),
             edge(.741,1.144,b_post),edge(.739,1.161,c_post),edge(.729,1.165,1.47)],
             .018,dark,"Molded graphite")
        trim("Sliding door rail",[edge(.794,.785,c_post),edge(.785,.785,1.50),
             edge(.766,.784,1.64)],.012,line,"Body panel seals")

    windshield = [(-.709,1.10,-1.321),(.709,1.10,-1.321),
                  (.672,1.596,-1.00),(-.672,1.596,-1.00)]
    window("Windscreen",windshield,.12)
    rear_glass = [(-.657,1.176,1.684),(.657,1.176,1.684),
                  (.647,1.57,1.599),(-.647,1.57,1.599)]
    window("Heated rear glass",rear_glass,.33)
    for i in range(1,9):
        f = i/9
        h,z = 1.176+.394*f,1.684-.085*f
        trim("Rear window demister",[(-.632,h,z),(.632,h,z)],.0019,"#75685a","Glass demister traces")

    def mount(name, center, parts=()):
        pivot = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(pivot)
        x, h, z = center
        pivot.location = (x, -z, h)
        bpy.context.view_layer.update()
        for part in parts:
            part.parent = pivot
            part.matrix_parent_inverse = pivot.matrix_world.inverted()
        return pivot

    # Keep the blade travel parallel to the actual glass.
    _, sill, base_z = windshield[0]
    _, header, top_z = windshield[2]
    slope = (top_z-base_z)/(header-sill)
    def blade_point(x,h):
        return x,h,base_z+(h-sill)*slope-.014
    for x, name in ((-.035,"LeftWiper"),(.570,"RightWiper")):
        base = blade_point(x,sill+.003)
        mount(name,base,[
            trim("Wiper arm",[base,blade_point(x-.22,sill+.011),blade_point(x-.31,sill+.013)],
                 .007,dark,"Molded graphite"),
            trim("Wiper blade",[blade_point(x-.09,sill+.012),blade_point(x-.50,sill+.024)],
                 .010,"#171c20","Wiper rubber"),
        ])
        bpy.data.objects[name]["glassSlope"] = slope
    for side, name in ((-1, "WiperStalk"), (1, "SignalStalk")):
        base, parts = column_switch(side, steering_z)
        mount(name, base, parts)
    dark_part("Steering column shroud",(.327,1.089,steering_z-.087),(.196,.104,.138),.034)
    set_finish("Stalk polymer", roughness=.66)
    set_finish("Stalk selector", roughness=.59)
    trim("Rear hatch wiper",[(-.08,1.212,1.695),(.1,1.24,1.690),(.45,1.25,1.688)],
         .008,dark,"Molded graphite")

    def roof_ring(z,w,h):
        return [(-w*.985,h-.126,z),(w*.985,h-.126,z),(w,h-.065,z),(w,h,z),(w*.94,h+.045,z),
                (w*.76,h+.063,z),(0,h+.076,z),(-w*.76,h+.063,z),(-w*.94,h+.045,z),(-w,h,z),(-w,h-.065,z)]
    loft("High wagon roof",[roof_ring(*r) for r in [
        (-1.046,.642,1.711),(-1.00,.698,1.732),(-.86,.717,1.742),
        (-.29,.724,1.766),(.86,.725,1.761),(1.38,.716,1.733),
        (1.584,.69,1.710),(1.628,.653,1.693)]],roof_color,"Warm ivory roof paint")
    block("High-mounted stop lamp",(0,1.695,1.636),(.38,.03,.021),"#a52330","Red lamp lens",.009)
    trim("Roof antenna",[(0,1.819,1.17),(0,1.848,1.21),(0,1.892,1.32)],.009,dark,"Molded graphite")

    for side in (-1, 1):
        for z in axles:
            tire_center = (side * 0.653, wheel_height, z)
            tire_profile = [(-0.090,0.17), (-0.093,0.244), (-0.080,0.276), (-0.055,0.292),
                            (0.055,0.292), (0.080,0.276), (0.093,0.244), (0.090,0.17)]
            rim_profile("Radial tire", tire_center, tire_profile, rubber, "Tire rubber", sides=72)
            rim_profile("Cast rim", (side * 0.725,wheel_height,z), [
                (-0.022,0.153), (0.022,0.153), (0.026,0.141)], alloy, "Machined wheel alloy")
            rim_profile("Dark wheel dish", (side * 0.751,wheel_height,z), [
                (-0.004,0.137), (0.004,0.137)], "#465054", "Wheel recesses")
            for ring in (-0.031, 0.0, 0.031):
                groove = [(tire_center[0]+ring, wheel_height + 0.291*cos(a),z+0.291*sin(a))
                          for a in (i*tau/40 for i in range(40))]
                trim("Tire tread groove", groove, 0.0028, "#15191b", "Tread grooves", loop=True)
            for index in range(8):
                angle = index * tau / 8
                start = (side*0.760, wheel_height+0.038*cos(angle), z+0.038*sin(angle))
                end = (side*0.764, wheel_height+0.134*cos(angle+0.10), z+0.134*sin(angle+0.10))
                trim("Alloy spoke", [start, end], 0.012, alloy, "Machined wheel alloy")
            rim_profile("Center cap", (side * 0.766,wheel_height,z), [
                (-0.009,0.042), (0.009,0.040)], "#afbab9", "Machined wheel alloy", sides=20)

            rim_profile("Polished rim lip", (side*.752,wheel_height,z), [
                (-.004,.149), (0,.153), (.004,.149), (0,.146), (-.004,.149)],
                "#ced7d7","Polished wheel trim",sides=64)
            for index in range(4):
                angle=index*tau/4+pi/4
                h=wheel_height+.026*cos(angle)
                dz=z+.026*sin(angle)
                rim_profile("Recessed lug nut",(side*.778,h,dz),
                            [(-.003,.0058),(.003,.0058),(.004,.0041),(.004,0)],
                            "#687577","Satin nickel trim",sides=6)
            for radius in (.19,.232):
                trim("Molded sidewall ring",
                     [(side*.746,wheel_height+radius*cos(i*tau/64),z+radius*sin(i*tau/64))
                      for i in range(64)],.0017,"#303538","Sidewall relief",loop=True)
            for i in range(38):
                angle=i*tau/38
                for shoulder in (-1,1):
                    trim("Tread shoulder sipe",
                         [(tire_center[0]+shoulder*offset,wheel_height+r*cos(angle+shift),
                           z+r*sin(angle+shift))
                          for offset,r,shift in ((.053,.292,0),(.067,.284,.035),(.078,.277,.048))],
                         .002,"#15191b","Tread grooves")

        x = side*.555
        dark_part("Headlamp bezel",(x,.844,-1.716),(.307,.235,.124),.044)
        block("Headlamp lens",(x,.847,-1.773),(.272,.192,.036),"#cbd9de","Headlamp lenses",.017)
        for h in (.79,.899):
            block("LED light guide",(x,h,-1.794),(.227,.018,.008),"#fff8df","Headlamp guide",.004)
        for radius, line_width, shade, material in (
            (.041,.006,"#53616b","Projector housing"),
            (.035,.004,"#d7e1e4","Satin nickel trim"),
            (.024,.003,"#879eae","Projector glass"),
        ):
            trim("Headlamp projector ring",
                 [(x+radius*cos(i*tau/40),.845+radius*sin(i*tau/40),-1.796)
                  for i in range(40)],line_width,shade,material,loop=True)
        block("Projector optic",(x,.845,-1.798),(.041,.041,.009),"#66879c","Projector glass",.016)
        block("Front indicator",(side*.666,.844,-1.795),(.027,.075,.009),"#cf7b27","Amber reflector",.004)
        for h in (.818,.832,.846,.860,.874):
            block("Indicator prism",(side*.666,h,-1.801),(.021,.0025,.004),
                  "#f3a249","Amber reflector detail",.001)

        x = side*.675
        dark_part("Tail lamp housing",(x,1.088,1.683),(.132,.83,.113),.034)
        block("Vertical tail lamp",(x,1.092,1.739),(.100,.795,.05),"#a52330","Red lamp lens",.024)
        for h in (.808,.948,1.088,1.228,1.368):
            block("Tail lamp optical strip", (x,h,1.764), (0.098,0.017,0.010), "#ef6d58", "Red lamp light guide", 0.005)
        block("Rear combination turn and reverse lamp", (x,.74,1.764),
              (0.101,0.025,0.015), "#e0d3ab", "Reverse lamp lenses", 0.006)
    painted("Radiused front bumper", (0,0.436,-1.656), (1.430,0.237,0.19), 0.076)
    painted("Radiused rear bumper", (0,0.443,1.70), (1.437,0.237,0.152), 0.065)
    dark_part("Front intake recess", (0,0.435,-1.773), (0.855,0.115,0.039), 0.035)
    dark_part("Rear lower valance", (0,0.384,1.742), (0.907,0.106,0.106), 0.037)
    dark_part("Upper radiator slit", (0,.863,-1.753), (.817,.185,.053), .023)
    for h,z,width in ((0.426,-1.795,0.758),(0.450,-1.795,0.776),(.812,-1.781,.76),(.866,-1.781,.76),(.919,-1.781,.76)):
        block("Satin grille slat", (0,h,z), (width,0.010,0.007), "#727b7d", "Satin nickel trim", 0.003)
    for x in (i*.031 for i in range(-11,12)):
        block("Intake grille upright",(x,.439,-1.797),(.005,.063,.007),
              "#2d3335","Grille insert",.002)
    for side in (-1,1):
        block("Rear bumper reflector surround",(side*.586,.473,1.774),(.149,.044,.012),
              "#34383b","Reflector surrounds",.014)
        block("Rear bumper reflector",(side*.586,.473,1.783),(.126,.025,.009),
              "#9f302e","Passive red reflector",.008)
        for h in (.985,1.005,1.025,1.045,1.065,1.105,1.125,1.145):
            block("Tail lens prism",(side*.675,h,1.766),(.074,.004,.006),
                  "#bd4141","Red lamp prism",.002)
    block("Hatch garnish", (0,0.803,1.736), (0.757,0.084,0.069), "#415052", "Hatch trim", 0.031)
    block("Rear hatch release", (0,0.783,1.779), (0.219,0.025,0.017), dark, "Molded graphite", 0.006)
    for z in (-1.795,1.798):
        dark_part("Number plate mount", (0,0.607,z*.982), (0.335,0.165,0.084), 0.008)
        block("Yellow kei number plate", (0,0.607,z+0.013*(1 if z>0 else -1)), (0.303,0.137,0.012),
              "#dfb54b", "Yellow number plate", 0.007)
    for z in (-1.815,1.820):
        for x in (-.112,.112):
            block("Registration plate fastener",(x,.651,z),(.012,.012,.007),
                  "#818d90","Satin nickel trim",.003)
    bpy.ops.object.text_add(location=(0,-1.820,0.606), rotation=(pi/2,0,0))
    number = bpy.context.object
    number.name = "Rear registration number"
    number.data.body = "27·53"
    number.data.size = 0.083
    number.data.align_x = "CENTER"
    number.data.align_y = "CENTER"
    bpy.ops.object.convert(target="MESH")
    paint(bpy.context.object, "Plate lettering", "#28372e")

    for side in (-1,1):
        dark_part("Door lining",(side*.695,.941,.114),(.083,.386,2.758),.016)
        dark_part("Lower door lining",(side*.662,.718,.111),(.10,.123,2.54),.038)
        dark_part("Mirror base",(side*.723,1.105,divider+.070),(.046,.085,.049),.014)
        dark_part("Seat base trim",(side*.348,.567,seat_z),(.428,.165,.376),.023)
        for offset in (-.157,.157):
            dark_part("Seat rail",(side*.348+offset,.498,seat_z),(.034,.045,.428),.008)
        dark_part("Lower sill",(side*.718,.287,.03),(.058,.045,1.854),.014)
        for axle in axles:
            dark_part("Inner wheel well",(side*.50,wheel_height+.169,axle),(.112,.337,.716),.065)

    # Only a narrow shelf remains above the belt. The cowl slopes down to the sill.
    profile = [(-1.301,.939),(-1.301,1.096),(-1.266,1.086),(dash_z-.163,1.020),
               (dash_z-.019,1.020),(dash_z,1.012),(dash_z,.890),(dash_z-.018,.878),(-1.256,.878)]
    if any(z <= base_z+(h-sill)*slope for z,h in profile):
        raise ValueError("Dashboard protrudes through the windscreen")
    count = len(profile)
    closed_mesh("Dashboard",[(x,h,z) for x in (-.686,.686) for z,h in profile],
                [tuple(range(count)),tuple(range(count,2*count))] +
                [(j,(j+1)%count,(j+1)%count+count,j+count) for j in range(count)],
                dark,"Molded graphite")
    # Export the actual mounting points for the Three.js camera and live displays.
    mount("DriverEye", (.327,1.35,eye_z))
    mount("VentMount", (0,.976,dash_z+.0005))
    mount("PanelMount", (.327,1.089,dash_z-.0945))
    mount("MirrorMount", (0,1.49,mirror_z+.024))
    block("Dashboard reveal",(0,.932,dash_z),(1.345,.006,.002),"#ada798","Satin dashboard insert")
    dark_part("Center console",(-.035,.661,dash_z+.144),(.184,.385,.396),.032)
    dark_part("Display stand",(.327,1.035,dash_z-.112),(.148,.04,.026),.005)
    block("Digital instrument frame",(.327,1.089,dash_z-.103),(.334,.095,.016),
          "#13161a","Display frame",.006)
    trim("Steering column",[(.327,.969,dash_z-.047),(.327,1.09,steering_z-.021)],.038,dark,"Molded graphite")
    for x in (-.348,.348):
        upholstered_seat(x,seat_z)
    dark_part("Rear bench base",(0,.558,.761),(1.182,.139,.399),.025)
    upholstered_seat(0,.765,rear=True)
    steering_wheel(steering_z)
    existing = set(bpy.context.scene.objects)
    cabin_details(dash_z)
    mount("CockpitDetail", (0,0,0), set(bpy.context.scene.objects)-existing)
    dark_part("Interior rear-view mirror", (0,1.49,mirror_z+.0075), (0.246,0.054,0.019), 0.008)
    block("Rear-view mirror insert", (0,1.49,mirror_z+.019), (0.235,0.044,0.007), "#79888a", "Mirror inserts", 0.004)
    trim("Interior mirror stalk", [(0,1.604,mirror_z-.047),(0,1.506,mirror_z+.004)],
         0.007, dark, "Molded graphite")

    set_finish("Champagne pearl paint", roughness=0.30, metallic=0.20, coat=0.54)
    set_finish("Warm ivory roof paint", roughness=0.32, metallic=0.13, coat=0.43)
    set_finish("Machined wheel alloy", roughness=0.34, metallic=0.49)
    set_finish("Polished wheel trim", roughness=0.23, metallic=0.72)
    set_finish("Projector glass", roughness=0.17, coat=0.42)
    set_finish("Red lamp lens", roughness=0.23, coat=0.30)
    set_finish("Headlamp lenses", roughness=0.23, coat=0.25)
    for alpha in (0.12,0.24,0.33,0.66):
        set_finish(f"Automotive glazing {alpha}", roughness=0.21, alpha=alpha)
    bpy.context.view_layer.update()
    for side in (-1,1):
        trim("Pillar upholstery",[(side*.694,1.10,-1.287),(side*.658,1.596,-.974)],.039,
             "#d6c5ac","Headliner fabric")
    block("Cabin roof liner",(0,1.603,.26),(1.34,.034,2.51),"#bcab92","Headliner fabric",.016)
    for obj in bpy.context.scene.objects:
        if obj.parent is None:
            obj.location.z -= suspension_drop
    bpy.context.view_layer.update()

    # Scale the front-to-back axis above the component pivots so the wipers
    # and other controls stay aligned with the surfaces they move against.
    scene_objects = list(bpy.context.scene.objects)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    depth = [(obj.matrix_world @ Vector(point)).y
             for obj in scene_objects if obj.type == "MESH"
             for point in obj.evaluated_get(depsgraph).bound_box]
    length = max(depth)-min(depth)
    dimensions = mount(CAR_DIMENSIONS,(0,0,0))
    for obj in scene_objects:
        if obj.parent is None:
            obj.parent = dimensions
    dimensions.scale.y = (length-.25)/length
    bpy.context.view_layer.update()
    export("kei-car")


if __name__ == "__main__":
    generators = {"uturn": uturn, "fixtures": lambda: model_library("fixtures"), "trees": lambda: model_library("trees"), "houses": lambda: model_library("houses"),
                  "etc": toll_plaza, "neighborhood": neighborhood, "rural": rural, "kei-car": car, "junction": junction, "multilane": lambda: junction(True)}
    parser = ArgumentParser()
    parser.add_argument("asset", choices=generators, nargs="?")
    args = parser.parse_args(argv[argv.index("--") + 1:] if "--" in argv else [])
    selected = (args.asset,) if args.asset else generators
    for name in selected:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.preferences.filepaths.save_version = 0
        materials.clear()
        generators[name]()
