"""Erzeugt die editierbare Blender-Szene und den Echtzeit-Export für Electron."""
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import urllib.request

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import anatomy

motion = json.loads(subprocess.check_output(['node', HERE/'motion.mjs']))
cache = Path(os.environ.get('SQUIRREL_CACHE', Path.home()/'.cache'/'sciurus'))
cache.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.name = 'Sciurus vulgaris • Bodenlauf'
sc.frame_end = len(motion['samples'])
sc.render.fps = 60
sc.unit_settings.system = 'METRIC'
sc.unit_settings.length_unit = 'MILLIMETERS'
L = motion['lengths']
frames = motion['frames']
assert frames['nut'] == 46 and frames['head'] == 11 and frames['count'] == 47
# Die Eingabematrizen sind spaltenweise gespeichert. Umrechnung Y-up nach Z-up.
rot = np.array([[1,0,0,0],[0,0,-1,0],[0,1,0,0],[0,0,0,1]])
poses = rot @ np.array([s['matrices'] for s in motion['samples']]).reshape(sc.frame_end,47,4,4).transpose(0,1,3,2)
poses[:,46,1,3] = 4  # Die separate Nuss bleibt außerhalb der Laufstrecke.
poses[:,:,:,3] -= np.array([poses[0,1,0,3],0,0,0])
rest = poses[0].copy()
# Gerader Rücken und gestreckter Schwanz in der Bindepose.
for i in [*range(12),*range(31,46)]:
    x = [-.04,*np.linspace(0,L['spine'],9),.113,.132][i] if i<12 else -.04-(i-31)*L['tail']/14
    rest[i] = rot @ np.diag([1,1,1,1] if i<12 else [-1,1,-1,1])
    rest[i,:3,3] = [x,0,.074]
for i in range(12,15):
    rest[i] = rest[11] @ np.linalg.inv(poses[0,11]) @ poses[0,i]
names = ['Sacrum']+[f'Rücken.{i:02}' for i in range(9)]+['Hals','Schädel','Mandibula','Ohr.L','Ohr.R']
parents = [None,*range(11),11,11,11]
lengths = [.04]+[L['spine']/8]*8+[.008,L['neck'],L['skull'],.035,.025,.025]
for group, keys, parent in [(['Femur','Tibia','Metatarsus','Zehen'],['femur','tibia','metatarsus','toes'],1),
                            (['Scapula','Humerus','Radius','Hand'],['scapula','humerus','forearm','palm'],8)]:
    for side in ['L','R']:
        parents += [parent,*range(len(names),len(names)+3)]
        names += [n+'.'+side for n in group]
        lengths += [L[k] + (L['fingers'] if k=='palm' else 0) for k in keys]
names += [f'Cauda.{i:02}' for i in range(15)]+['Haselnuss']
parents += [0,*range(31,45),None]
lengths += [L['tail']/14]*14+[.004,.018]


def collection(name):
    col = bpy.data.collections.new(name)
    sc.collection.children.link(col)
    return col


def new(name,data,col):
    obj = bpy.data.objects.new(name,data)
    col.objects.link(obj)
    return obj


animal = collection('01   Sciurus vulgaris')
groom = collection('02   Fell • Kurven')
scene = collection('03   Waldlicht')
rig = new('Bewegungsapparat',bpy.data.armatures.new('Sciurus'),animal)
rig.show_in_front = True
rig.data.display_type = 'STICK'
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for i,name in enumerate(names):
    bone = rig.data.edit_bones.new(name)
    bone.head = rest[i,:3,3]
    bone.tail = rest[i,:3,3]+lengths[i]*rest[i,:3,0]
    bone.align_roll(Vector(rest[i,:3,1]))
    if parents[i] is not None:
        bone.parent = rig.data.edit_bones[names[parents[i]]]
bpy.ops.object.mode_set(mode='OBJECT')
bind = np.array([rig.data.bones[n].matrix_local[:] for n in names])
inv = np.linalg.inv(bind)
last = {}
for t,pose in enumerate(poses,1):
    world = pose @ np.linalg.inv(rest) @ bind
    for i,name in enumerate(names):
        b = rig.pose.bones[name]
        p = parents[i]
        local = world[i] if p is None else bind[p] @ np.linalg.inv(world[p]) @ world[i]
        loc,quat,_ = Matrix(inv[i] @ local).decompose()
        if i in last and quat.dot(last[i]) < 0:
            quat.negate()
        last[i] = quat
        b.location,b.rotation_quaternion = loc,quat
        for key in ('location','rotation_quaternion'):
            b.keyframe_insert(key,frame=t,group=name)
rig.animation_data.action.name = 'Antritt • Sprunglauf • Abfangen • Sichern'
rig.hide_set(True)


def bind_mesh(obj, ids, weights=None):
    for name in names:
        obj.vertex_groups.new(name=name)
    for i in np.unique(ids):
        selected = np.flatnonzero(ids==i)
        if weights is None:
            obj.vertex_groups[i].add(selected.tolist(),1,'REPLACE')
        else:
            for w in np.unique(weights[selected]):
                if w:
                    obj.vertex_groups[i].add(selected[weights[selected]==w].tolist(),float(w),'REPLACE')


def armature(obj):
    mod = obj.modifiers.new('Skelett','ARMATURE')
    mod.object = rig


def attr(mesh,name,values,kind='FLOAT_VECTOR',field='vector'):
    field_data = mesh.attributes.new(name,kind,'POINT')
    field_data.data.foreach_set(field,np.asarray(values,dtype='f').ravel())


def material(name,color,roughness=.54):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*color,1)
    bs = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value = (*color,1)
    bs.inputs['Roughness'].default_value = roughness
    return m,bs


sc['Schwarzbraun'] = False


def pigment(m):
    nt = m.node_tree
    mix = nt.nodes.new('ShaderNodeMixRGB')
    mix.location = (-490,180)
    for i,name in enumerate(['Pigment','Schwarzbraun']):
        n = nt.nodes.new('ShaderNodeAttribute')
        n.attribute_name = name
        n.location = (-770,300-i*250)
        nt.links.new(n.outputs[0],mix.inputs[i+1])
    driver = mix.inputs[0].driver_add('default_value').driver
    driver.type = 'AVERAGE'
    var = driver.variables.new()
    var.targets[0].id_type = 'SCENE'
    var.targets[0].id = sc
    var.targets[0].data_path = '["Schwarzbraun"]'
    return mix.outputs[0]


def black_brown_coat(color, root, bone, material=0):
    # Die Grenze des hellen Bauchfells folgt dem Pigment der Wurzel.
    # Helle Spitzen der Rückenhaare dürfen dabei keine weißen Flecken bilden.
    white = anatomy.fade((root[...,1]/np.maximum(root[...,0],1e-6)-.74)*6)
    white = np.where(bone==12,1,white)
    white = np.where(bone<=12,white,0)
    # Fast schwarze Unterwolle, warme Kastanienreflexe in den helleren Grannen.
    shade = np.array([.005,.0038,.0032]) + color[...,0,None]**1.21*[.122,.053,.024]
    # Am Kopf bleiben die hellen, beigefarbenen Säume auch im dunklen Fell erkennbar.
    cream = anatomy.fade((root[...,1]-.24)/.19) * (bone==11)
    shade = anatomy.blend(shade,color*[.48,.41,.35],cream)
    # Kurzes Fell an Wangen, Ohrmuscheln und Armen im Gegenlicht heller.
    shade *= np.where(((bone>=11)&(bone<=14))|((bone>=23)&(bone<31)),1.28,1)[...,None]
    bib = np.minimum(color[...,0,None]*[1,.975,.936],1.2)
    return np.where(np.asarray(material)[...,None]!=0,color,anatomy.blend(shade,bib,white))


def to_world(ids, local):
    M = rest[ids.astype(int)]
    return (M[:,:3,:3] @ local[...,None])[:,:,0]*.001+M[:,:3,3]


anatomy.build(motion)
materials = []
for k,(name,rough) in enumerate([('Unterfell',.74),('Hornhaut',.105),('Keratin',.36),('Schmelz',.25),('Nuss',.54)]):
    m,bs = material(name,(.32,.08,.019) if k==0 else (.024,.007,.002),rough)
    m.node_tree.links.new(pigment(m),bs.inputs['Base Color'])
    if k==1:
        bs.inputs['Coat Weight'].default_value = .19
        bs.inputs['Specular IOR Level'].default_value = .31
        bs.inputs['Coat Roughness'].default_value = .062
    elif k==2:
        # Feines Relief an Nase und Krallen, in der unverformten Haut verankert.
        nt = m.node_tree
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.location = -770,-260
        noise.inputs['Scale'].default_value = 620
        noise.inputs['Detail'].default_value = 2
        bump = nt.nodes.new('ShaderNodeBump')
        bump.location = -470,-260
        bump.inputs['Strength'].default_value = .33
        bump.inputs['Distance'].default_value = .00016
        nt.links.new(noise.outputs['Fac'],bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
    materials.append(m)

positions,normals,colors,ids,mats,triangles,regions = zip(*anatomy.skin)
start = np.cumsum([0]+[len(p) for p in positions])
triangles = np.vstack([tri+offset for tri,offset in zip(triangles,start)])
mat_ids = np.concatenate([np.full(len(p),k) for p,k in zip(positions,mats)])
ids = np.concatenate(ids)
positions,normals,colors = map(np.vstack,(positions,normals,colors))
mesh = bpy.data.meshes.new('Körper • 4 Finger / 5 Zehen')
mesh.from_pydata(to_world(ids,positions).tolist(),[],triangles.tolist())
mesh.update()
for m in materials:
    mesh.materials.append(m)
mesh.polygons.foreach_set('material_index',mat_ids[triangles[:,0]].astype('i'))
mesh.polygons.foreach_set('use_smooth',np.ones(len(triangles),bool))
attr(mesh,'Pigment',colors)
black_skin = black_brown_coat(colors,colors,ids,mat_ids)
attr(mesh,'Schwarzbraun',black_skin)
body = new('Körper • Lider • Vibrissenpolster • Krallen',mesh,animal)
bind_mesh(body,ids)
armature(body)
sub = body.modifiers.new('Oberfläche','SUBSURF')
sub.levels = 1
sub.render_levels = 2

# Strähnen als kurze Ketten im Mesh speichern. Die Armature verformt sie
# zusammen mit der Haut, Geometry Nodes erzeugt native Cycles-Haarkurven.
hair,bs = material('Deckhaar • Kupfer, Zimt und Elfenbein',(.42,.097,.022))
nt = hair.node_tree
nt.nodes.remove(bs)
bs = nt.nodes.new('ShaderNodeBsdfHairPrincipled')
bs.parametrization = 'COLOR'
bs.inputs['Roughness'].default_value = .46
nt.links.new(pigment(hair),bs.inputs['Color'])
nt.links.new(bs.outputs[0],next(n for n in nt.nodes if n.type=='OUTPUT_MATERIAL').inputs[0])
gn = bpy.data.node_groups.new('Haarschaft und Spitze','GeometryNodeTree')
for io in ['INPUT','OUTPUT']:
    gn.interface.new_socket(name='Geometry',in_out=io,socket_type='NodeSocketGeometry')


def node(kind,x,y=0):
    n = gn.nodes.new(kind)
    n.location = x,y
    return n


inp = node('NodeGroupInput',-550)
out = node('NodeGroupOutput',480)
curve = node('GeometryNodeMeshToCurve',-340)
radius = node('GeometryNodeSetCurveRadius',-75)
width = node('GeometryNodeInputNamedAttribute',-335,-200)
width.data_type = 'FLOAT'
width.inputs['Name'].default_value = 'Dicke'
setmat = node('GeometryNodeSetMaterial',215)
setmat.inputs['Material'].default_value = hair
for a,b in [(inp,curve),(curve,radius),(radius,setmat),(setmat,out)]:
    gn.links.new(a.outputs[0],b.inputs[0])
gn.links.new(width.outputs['Attribute'],radius.inputs['Radius'])


def strands(name,data,steps):
    a,b,w = data[:,:3].T
    ra,rb,d,n,base,tip = np.split(data[:,3:21],6,axis=1)
    length,r,lag,noise = data[:,21:].T
    w = np.round(w*32)/32
    t = np.linspace(0,1,steps)[None,:,None]
    root = anatomy.blend(to_world(a,ra),to_world(b,rb),w)
    # Der Schaft folgt erst stärker der Normalen und legt sich zur Spitze an.
    move = t*d[:,None,:]+t*(1-t)*n[:,None,:]*.47
    move += (.012*np.sin(10*t+noise[:,None,None]*12)*t)*np.cross(n,d)[:,None,:]
    move[:,:,1] -= .063*t[:,:,0]**2
    R = anatomy.blend(rest[a.astype(int),:3,:3],rest[b.astype(int),:3,:3],w[:,None])
    points = root[:,None,:] + (move @ R.transpose(0,2,1))*length[:,None,None]*.001
    edges = np.arange(len(data)*steps,dtype='i').reshape(-1,steps)[:,:-1].ravel()
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(points.size//3)
    mesh.vertices.foreach_set('co',points.astype('f').ravel())
    mesh.edges.add(len(edges))
    mesh.edges.foreach_set('vertices',np.column_stack((edges,edges+1)).ravel())
    mesh.update()
    attr(mesh,'Dicke',r[:,None]*(1-.96*t[:,:,0]**2)*.001,'FLOAT','value')
    tint = anatomy.blend(base[:,None,:],tip[:,None,:],t[:,:,0]**3)
    attr(mesh,'Pigment',np.clip(tint*(.29+.48*anatomy.fade(t*2)),.0001,.92))
    black = black_brown_coat(tint,base[:,None,:],a[:,None])
    attr(mesh,'Schwarzbraun',np.clip(black*(.29+.48*anatomy.fade(t*2)),.0001,.92))
    mesh.materials.append(hair)
    obj = new(name,mesh,groom)
    w[a==b] = 0
    bind_mesh(obj,np.repeat(a,steps).astype(int),np.repeat(1-w,steps))
    bind_mesh_second(obj,b,w,steps)
    armature(obj)
    obj.hide_set(True)
    obj.hide_render = True
    obj.name = name + ' • Wurzeln'
    curves = new(name,bpy.data.hair_curves.new(name),groom)
    curves.data.materials.append(hair)
    group = gn.copy()
    src = group.nodes.new('GeometryNodeObjectInfo')
    src.location = (-600,230)
    src.inputs['Object'].default_value = obj
    target = next(n for n in group.nodes if n.type=='MESH_TO_CURVE')
    group.links.new(src.outputs['Geometry'],target.inputs['Mesh'])
    curves.modifiers.new('Fell','NODES').node_group = group
    curves.hide_set(False)


def bind_mesh_second(obj,b,w,steps):
    for i in np.unique(b):
        ix = np.flatnonzero((b==i)&(w>0))
        for weight in np.unique(w[ix]):
            indices = (ix[w[ix]==weight,None]*steps+np.arange(steps)).ravel()
            obj.vertex_groups[int(i)].add(indices.tolist(),float(weight),'REPLACE')


for label,regions,steps in [('01   Rumpf',{'trunk'},5),('02   Gesicht',{'head','ear','jaw','Vibrissen','Lidfalte'},5),
                            ('03   Schwanz',{'tail'},8),('04   Läufe',None,5)]:
    group = [d for region,d in anatomy.coat if (region in regions if regions else region not in
             {'trunk','head','ear','jaw','Vibrissen','Lidfalte','tail'})]
    strands(label,np.vstack(group),steps)

# Binärformat SCV2, je Attribut ein zusammenhängender Puffer (Little Endian).
# Das Echtzeitmodell behält die Haut und eine repräsentative Teilmenge des Fells.
def export():
    sections = []
    dark = []
    for region,d in anatomy.coat:
        # Feinere, dichter gesetzte Strähnen verhindern grobe Flecken im
        # verkleinerten Gesicht, vor allem beim Blick entlang der Schnauze.
        stride = {'Vibrissen':1,'head':3,'ear':3,'Lidfalte':3,'trunk':4,'tail':4,
                  'thigh':3,'Wade':3,'Oberarm':3,'Unterarm':3}.get(region,5)
        sample = d[::stride].copy()
        sample[:,3:9] *= .001
        sample[:,21] *= .001
        sample[:,22] *= .001 * {'Vibrissen':2,'head':5.4,'ear':5.6,'Lidfalte':5.2,
                                 'trunk':7.5,'tail':9.2}.get(region,8.5)
        root = sample[:,15:18]
        dark.append([black_brown_coat(root,root,sample[:,0])*.58,
                     black_brown_coat(sample[:,18:21],root,sample[:,0])*.81])
        sample[:,15:18] *= .58
        sample[:,18:21] = np.minimum(sample[:,18:21]*.81, sample[:,15:18]*2.5+.056)
        sections.append(sample)
    fur = np.vstack(sections)
    arrays = [positions*.001,normals,colors,np.column_stack((ids,mat_ids))]
    target = HERE.parent/'assets'/'sciurus.bin'
    work = target.with_suffix('.tmp')
    with work.open('wb') as file:
        file.write(struct.pack('<4sIIII',b'SCV2',len(ids),triangles.size,len(fur),len(names)))
        for arr in arrays:
            file.write(np.asarray(arr,dtype='<f4').tobytes())
        file.write(triangles.astype('<u4').tobytes())
        for arr in np.split(fur,[3,6,9,12,15,18,21],axis=1):
            file.write(arr.astype('<f4').tobytes())
        for arr in [black_skin,*map(np.vstack,zip(*dark))]:
            file.write(arr.astype('<f4').tobytes())
    work.replace(target)
    print('Desktop:',len(ids),'vertices,',len(fur),'strands')

export()


def texture(name,folder):
    file = cache/name
    if not file.exists():
        urllib.request.urlretrieve('https://dl.polyhaven.org/file/ph-assets/'+folder+'/'+name,file)
    image = bpy.data.images.load(str(file))
    image.pack()
    return image


world = sc.world = bpy.data.worlds.new('Wald • Forest Slope')
world.use_nodes = True
nt = world.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment')
env.location = (-640,0)
env.image = texture('forest_slope_2k.hdr','HDRIs/hdr/2k')
bg = next(n for n in nt.nodes if n.type=='BACKGROUND')
bg.inputs[1].default_value = .36
nt.links.new(env.outputs[0],bg.inputs[0])
bpy.ops.mesh.primitive_grid_add(x_subdivisions=120,y_subdivisions=120,size=5,location=(.6,0,-.00015))
plane = bpy.context.object
plane.name = 'Boden • Flechten'
# Unregelmäßiger Auslauf hinter der ebenen Auftrittsfläche.
for vert in plane.data.vertices:
    x,y,_ = vert.co
    if y > .15:
        vert.co.z = min(y-.15,.27) * (.36 + .14*np.sin(9*x+3*y) + .05*np.cos(23*x-y))
for poly in plane.data.polygons:
    poly.use_smooth = True
scene.objects.link(plane)
sc.collection.objects.unlink(plane)
stone,bs = material('Moos und Schiefer',(.097,.104,.052),.87)
plane.data.materials.append(stone)
nt = stone.node_tree
uv = nt.nodes.new('ShaderNodeTexCoord')
uv.location = (-1050,0)
scale = nt.nodes.new('ShaderNodeVectorMath')
scale.operation = 'SCALE'
scale.inputs['Scale'].default_value = 6.1
scale.location = (-850,0)
nt.links.new(uv.outputs['UV'],scale.inputs[0])
for i,kind in enumerate(['diff','disp']):
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = texture('mossy_rock_'+kind+'_2k.jpg','Textures/jpg/2k/mossy_rock')
    tex.location = (-625,280-i*380)
    nt.links.new(scale.outputs[0],tex.inputs[0])
    if not i:
        nt.links.new(tex.outputs[0],bs.inputs['Base Color'])
    else:
        tex.image.colorspace_settings.name = 'Non-Color'
        bump = nt.nodes.new('ShaderNodeBump')
        bump.location = (-260,-120)
        bump.inputs['Distance'].default_value = .009
        nt.links.new(tex.outputs[0],bump.inputs['Height'])
        nt.links.new(bump.outputs[0],bs.inputs['Normal'])


def light(name,position,power,size,rgb):
    lamp = new(name,bpy.data.lights.new(name,'AREA'),scene)
    lamp.data.energy = power
    lamp.data.color = rgb
    lamp.data.shape = 'DISK'
    if name == 'Himmelslicht': lamp.visible_glossy = False
    lamp.data.size = size
    lamp.location = position
    lamp.rotation_euler = (Vector((.5,0,.065))-lamp.location).to_track_quat('-Z','Y').to_euler()
    lamp.hide_set(True)


light('Blätterdach',(1.18,-.78,1.32),16,.67,(1,.91,.8))
light('Gegenlicht',(.12,.62,.86),12,.74,(1,.76,.53))
light('Himmelslicht',(1.66,-.24,.18),2.37,1.24,(.83,.9,1))
cam = sc.camera = new('Mitfahrt',bpy.data.cameras.new('Tele'),scene)
cam.data.clip_start = .005
cam.data.lens = 84
cam.data.dof.use_dof = True
cam.data.dof.aperture_fstop = 14
cam.rotation_euler = Vector((-.42,1,-.09)).to_track_quat('-Z','Y').to_euler()
for t,sample in enumerate(motion['samples'],1):
    center = poses[t-1,1,:3,3].copy()
    center[0] -= .018
    center[2] = .12
    cam.location = center+np.array([.42,-1,.09])*1.19
    cam.keyframe_insert('location',frame=t)
    cam.data.dof.focus_distance = (cam.location-Vector(poses[t-1,11,:3,3])).length-.019
    cam.data.dof.keyframe_insert('focus_distance',frame=t)
for t,label in [(1,'Ruhe'),(12,'Antritt'),(22,'Sprunglauf'),(46,'Bremsen'),(66,'Sichern'),
                (127,'Schwanzschlag'),(143,'Zweiter Impuls'),(171,'Ausklang'),(181,'Wende'),(212,'Rückweg')]:
    sc.timeline_markers.new(label,frame=t)
sc.render.engine = 'CYCLES'
sc.cycles.samples = 48
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 5
sc.render.resolution_x = 1920
sc.render.resolution_y = 1080
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'PNG'
sc.render.filepath = '//frames/Sciurus-'
sc.render.use_persistent_data = True
sc.view_settings.look = 'AgX - Medium High Contrast'
sc.frame_set(79)
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        space = area.spaces.active
        space.clip_start = .001
        space.region_3d.view_distance = .42
        space.region_3d.view_location = poses[78,1,:3,3]
        space.region_3d.view_perspective = 'CAMERA'
        space.overlay.show_overlays = False
        space.shading.color_type = 'MATERIAL'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(HERE/'Sciurus.blend'),compress=True)
