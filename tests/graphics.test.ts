import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { Building, Kind, TEAMS } from '../src/game/config';
import { cloneRuntimeModel, mergeSkinnedMeshes } from '../src/view/asset-loader';
import { createAssetTroop } from '../src/view/cartoon-models';
import { DRESSING_POINTS } from '../src/view/cartoon-map';
import { walkable } from '../src/game/navigation';
import { animationClip, assetForBuilding, assetForKind, GATE_ASSETS, QUALITY, teamColour } from '../src/view/graphics';

test('every gameplay kind has an explicit runtime asset mapping', () => {
  const kinds: Kind[] = ['hero', 'footman', 'archer', 'musketeer', 'knight', 'base', 'boss', 'gate'];
  for (const kind of kinds) assert.ok(assetForKind(kind), `missing mapping for ${kind}`);
  assert.equal(assetForKind('boss').procedural, true);
  assert.equal(assetForKind('footman').procedural, false);
});

test('every gameplay building and tier has an explicit model choice', () => {
  const buildings: Building[] = ['base', 'barracks', 'crafting', 'goldmine', 'forest', 'quarry'];
  for (const building of buildings) for (const level of [0, 1, 2, 3]) {
    assert.ok(assetForBuilding(building, level), `missing mapping for ${building}/${level}`);
  }
  assert.equal(assetForBuilding('base', 1).asset, 'building_castle');
  assert.equal(assetForBuilding('crafting', 1).asset, 'building_blacksmith');
});

test('animation state selection prioritizes death, hit, attack, movement, then idle', () => {
  assert.equal(animationClip({ moving: true, attacking: true, attackKind: 'melee', hit: true, dead: true, combatStyle: 'melee' }), 'Death_A');
  assert.equal(animationClip({ moving: false, attacking: false, attackKind: 'melee', hit: true, dead: false, combatStyle: 'melee' }), 'Hit_A');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'ranged', hit: false, dead: false, combatStyle: 'ranged' }), '1H_Ranged_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'arrow', hit: false, dead: false, combatStyle: 'melee' }), '1H_Ranged_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'shot', hit: false, dead: false, combatStyle: 'melee' }), '1H_Ranged_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'warcry', hit: false, dead: false, combatStyle: 'melee' }), 'Spellcast_Shoot');
  assert.equal(animationClip({ moving: false, attacking: true, attackKind: 'spell', hit: false, dead: false, combatStyle: 'melee' }), 'Spellcast_Shoot');
  assert.equal(animationClip({ moving: true, attacking: false, attackKind: undefined, hit: false, dead: false, combatStyle: 'melee' }), 'Running_A');
  assert.equal(animationClip({ moving: false, attacking: false, attackKind: undefined, hit: false, dead: false, combatStyle: 'melee' }), 'Idle');
});

test('quality table encodes the three requested rendering budgets', () => {
  assert.equal(QUALITY.low.pixelRatio, 0.75);
  assert.equal(QUALITY.low.shadows, false);
  assert.equal(QUALITY.medium.pixelRatio, 1);
  assert.equal(QUALITY.medium.shadows, true);
  assert.equal(QUALITY.medium.shadowMap, 1024);
  assert.equal(QUALITY.high.shadowMap, 2048);
  assert.ok(QUALITY.high.pixelRatio <= 1.5);
});

test('team recolour uses the authoritative team colour exactly', () => {
  TEAMS.forEach((team, index) => assert.equal(teamColour(index), team.color));
});

test('generated manifest points only at existing runtime files and credits cover used packs', () => {
  const manifest = JSON.parse(readFileSync(path.join(process.cwd(), 'public/models/manifest.json'), 'utf8')) as Record<string, unknown>;
  const paths: string[] = [];
  const collect = (value: unknown) => { if (typeof value === 'string' && value.startsWith('models/')) paths.push(value); else if (Array.isArray(value)) value.forEach(collect); else if (value && typeof value === 'object') Object.values(value).forEach(collect); };
  collect(manifest);
  for (const file of paths) assert.equal(existsSync(path.join(process.cwd(), 'public', file)), true, file);
  const credits = readFileSync(path.join(process.cwd(), 'docs/asset-credits.md'), 'utf8');
  assert.match(credits, /Character Pack/);
  assert.match(credits, /Medieval Hexagon Pack/);
  assert.match(credits, /CC0 1\.0/);
});

test('view asset lookups are keys in the generated manifest', () => {
  const manifest = JSON.parse(readFileSync(path.join(process.cwd(), 'public/models/manifest.json'), 'utf8')) as {
    characters: Record<string, string>; buildings: Record<string, string>; gates: Record<string, string>;
  };
  for (const kind of ['hero', 'footman', 'archer', 'musketeer', 'knight'] as Kind[]) {
    const key = assetForKind(kind).asset;
    assert.ok(manifest.characters[key], `missing character manifest key ${key} for ${kind}`);
  }
  for (const building of ['base', 'barracks', 'crafting', 'goldmine', 'forest', 'quarry'] as Building[]) {
    for (const level of [0, 1, 2, 3]) {
      const key = assetForBuilding(building, level, building === 'base').asset;
      assert.ok(manifest.buildings[key], `missing building manifest key ${key} for ${building}/${level}`);
    }
  }
  assert.ok(manifest.gates[GATE_ASSETS.wall]);
  assert.ok(manifest.gates[GATE_ASSETS.gate]);
});

test('generated animation samplers have valid value counts and all mapped clips exist', () => {
  const bytes = readFileSync(path.join(process.cwd(), 'public/models/characters/animations.glb'));
  const jsonLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8').trim()) as {
    animations: { name?: string; channels: { sampler: number }[]; samplers: { input: number; output: number; interpolation?: string }[] }[];
    accessors: { count: number }[];
  };
  const names = new Set(gltf.animations.map(animation => animation.name));
  for (const animation of gltf.animations) for (const channel of animation.channels) {
    const sampler = animation.samplers[channel.sampler];
    const input = gltf.accessors[sampler.input].count, output = gltf.accessors[sampler.output].count;
    assert.equal(output, input * (sampler.interpolation === 'CUBICSPLINE' ? 3 : 1), `${animation.name} sampler count`);
  }
  for (const clip of ['Idle', 'Running_A', '1H_Melee_Attack_Chop', '1H_Ranged_Shoot', 'Death_A', 'Hit_A', 'Spellcast_Shoot']) assert.ok(names.has(clip), clip);
});

test('runtime model cloning and skinned merging preserve valid material shapes', () => {
  const source = new THREE.Group();
  source.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  const bone = new THREE.Bone();
  const skeleton = new THREE.Skeleton([bone]);
  for (let i = 0; i < 2; i++) {
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    skinned.add(bone.clone());
    skinned.bind(skeleton);
    source.add(skinned);
  }
  const cloned = cloneRuntimeModel(source, '#ff0000');
  mergeSkinnedMeshes(cloned);
  const meshes: THREE.Mesh[] = [];
  cloned.traverse(object => { if (object instanceof THREE.Mesh) meshes.push(object); });
  assert.equal(meshes.filter(mesh => mesh instanceof THREE.SkinnedMesh).length, 1);
  for (const mesh of meshes) assert.equal(Array.isArray(mesh.material), false);
});

test('GLTF dressing points are kept off walkable terrain', () => {
  for (const [x, z] of DRESSING_POINTS) assert.equal(walkable({ x, z }), false, `dressing point ${x},${z} is walkable`);
});

test('generated character GLBs retain the props selected by each unit mapping', () => {
  const manifest = JSON.parse(readFileSync(path.join(process.cwd(), 'public/models/manifest.json'), 'utf8')) as { characters: Record<string, string> };
  const jsonFor = (kind: Kind) => {
    const bytes = readFileSync(path.join(process.cwd(), 'public', manifest.characters[assetForKind(kind).asset]));
    const length = bytes.readUInt32LE(12);
    return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8').trim()) as { nodes?: { name?: string }[] };
  };
  const expected: [Kind, string[]][] = [
    ['footman', ['1H_Sword', 'Round_Shield', 'Knight_Helmet']],
    ['archer', ['1H_Crossbow', 'Rogue_Head_Hooded']],
    ['musketeer', ['Rogue_Cape']],
    ['hero', ['1H_Axe', 'Barbarian_Cape', 'Barbarian_Hat']],
    ['knight', ['2H_Sword', 'Knight_Cape', 'Knight_Helmet']],
  ];
  for (const [kind, names] of expected) {
    const nodes = new Set((jsonFor(kind).nodes ?? []).map(node => node.name));
    for (const name of names) assert.ok(nodes.has(name), `${kind} is missing ${name}`);
  }
  assert.ok(assetForKind('musketeer').props?.includes('procedural_musket'));
});

test('constructed character rigs keep visible props on bones and ground the body', () => {
  const kinds: Kind[] = ['footman', 'archer', 'musketeer', 'hero', 'knight'];
  const source = (names: string[]) => {
    const root = new THREE.Group(), hip = new THREE.Bone(), head = new THREE.Bone(), hand = new THREE.Bone(), handLeft = new THREE.Bone();
    hip.name = 'root'; head.name = 'head'; hand.name = 'handr'; handLeft.name = 'handl'; head.position.y = 2.1; hand.position.set(0.4, 1.3, 0); handLeft.position.set(-0.4, 1.3, 0); root.add(hip); hip.add(head, hand, handLeft);
    const skeleton = new THREE.Skeleton([hip, head, hand, handLeft]);
    const bodyGeometry = new THREE.BoxGeometry(0.8, 2.78, 0.5); bodyGeometry.translate(0, 1, 0);
    const vertexCount = bodyGeometry.getAttribute('position').count;
    bodyGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(vertexCount * 4), 4));
    bodyGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(Array.from({ length: vertexCount }, () => [1, 0, 0, 0]).flat()), 4));
    const body = new THREE.SkinnedMesh(bodyGeometry, new THREE.MeshStandardMaterial()); body.bind(skeleton); hip.add(body);
    for (const name of names) { const prop = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshStandardMaterial()); prop.name = name; (name.includes('Helmet') || name.includes('Hat') || name.includes('Hood') ? head : name.includes('Sword') || name.includes('Crossbow') ? hand : handLeft).add(prop); }
    return root;
  };
  const assets = { characters: {} as Record<string, THREE.Group>, buildings: {}, gates: {}, nature: [], animations: [], teamUvRegions: {}, characterTeamMeshes: {} } as never;
  const mappings: [Kind, string, string[]][] = [
    ['footman', 'character_knight', ['1H_Sword', 'Round_Shield', 'Knight_Helmet']],
    ['archer', 'character_rogue_hooded', ['1H_Crossbow', 'Rogue_Head_Hooded']],
    ['musketeer', 'character_rogue', ['Rogue_Cape']],
    ['hero', 'character_barbarian', ['1H_Axe', 'Barbarian_Cape', 'Barbarian_Hat']],
    ['knight', 'character_knight', ['2H_Sword', 'Knight_Cape', 'Knight_Helmet']],
  ];
  const sourceNames = new Map<string, Set<string>>();
  for (const [, asset, names] of mappings) sourceNames.set(asset, new Set([...(sourceNames.get(asset) ?? []), ...names]));
  for (const [asset, names] of sourceNames) assets.characters[asset] = source([...names]);
  for (const [kind, asset, names] of mappings) {
    const unit = { kind, team: 0 } as never;
    const rig = createAssetTroop(assets, unit);
    rig.root.updateMatrixWorld(true);
    const propName = kind === 'musketeer' ? 'procedural_musket' : names.find(name => /Sword|Crossbow|Axe/.test(name)) ?? names.find(name => /Helmet|Hat|Hood/.test(name))!;
    const prop = rig.root.getObjectByName(propName);
    assert.ok(prop, `${kind} rig is missing expected prop ${propName}`);
    let ancestor = prop.parent, hasBone = false; while (ancestor) { hasBone ||= ancestor instanceof THREE.Bone; ancestor = ancestor.parent; }
    assert.equal(prop.visible, true); assert.equal(hasBone, true, `${kind} prop lost its bone parent`);
    const propBox = new THREE.Box3().setFromObject(prop), body = rig.root.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const bodyBox = new THREE.Box3().setFromObject(body);
    assert.ok(propBox.min.y > (bodyBox.min.y + bodyBox.max.y) / 2, `${kind} prop is not above body mid-height`);
    assert.ok(Math.abs(bodyBox.min.y) < 0.03, `${kind} body is not grounded: ${bodyBox.min.y}`);
  }
});
