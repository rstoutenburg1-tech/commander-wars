import bpy, sys, json
argv = sys.argv[sys.argv.index('--')+1:]
out = {}
for path in argv:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
    res = {}
    for act in bpy.data.actions:
        if 'Chop' not in act.name and 'Slice' not in act.name and 'Shoot' not in act.name: continue
        arm.animation_data.action = act
        f0, f1 = map(int, act.frame_range)
        scene = bpy.context.scene; fps = scene.render.fps
        hb = next(b for b in arm.pose.bones if b.name.endswith('RightHand'))
        pts = []
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            p = arm.matrix_world @ hb.head
            pts.append((f, p.x, p.y, p.z))
        sp = [((pts[i][1]-pts[i-1][1])**2+(pts[i][2]-pts[i-1][2])**2+(pts[i][3]-pts[i-1][3])**2)**0.5 for i in range(1, len(pts))]
        i = max(range(len(sp)), key=lambda k: sp[k])
        lowest = min(pts, key=lambda q: q[3])
        res[act.name+'_speed'] = ' '.join(str(int(s*100)) for s in sp); res[act.name] = {'fps': fps, 'frames': [f0, f1], 'duration': (f1 - f0) / fps, 'peakSpeedFrame': pts[i+1][0], 'lowestHandFrame': lowest[0]}
    out[path.split('/')[-2] if '/' in path else path] = res
print('RESULT', json.dumps(out))
