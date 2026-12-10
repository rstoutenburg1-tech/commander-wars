import { mkdir, rm, cp, writeFile, readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'tsx/esm/api';
import { NodeIO } from '@gltf-transform/core';
import { dedup, joinPrimitives, prune, quantize, resample, weld, simplify } from '@gltf-transform/functions';

register();
const { UNIT_DEFINITION_DATA } = await import('../src/game/unit-registry.ts');

const root = process.cwd();
const cache = path.join(root, '.asset-cache');
const out = path.join(root, 'public', 'models');
const { MeshoptSimplifier } = await import('meshoptimizer').catch(async () => import(pathToFileURL(path.join(root, 'node_modules', '.pnpm', 'meshoptimizer@0.22.0', 'node_modules', 'meshoptimizer', 'index.module.js')).href));
async function walk(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...await walk(full)); else result.push(full);
  }
  return result;
}
const cachedFiles = await walk(cache);
const characterRoot = path.dirname(cachedFiles.find(f => f.endsWith(`${path.sep}Characters${path.sep}gltf${path.sep}Knight.glb`)) ?? '');
const hexMarker = cachedFiles.find(f => f.includes('KayKit-Medieval-Hexagon-Pack-1.0') && f.includes(`${path.sep}Assets${path.sep}gltf${path.sep}`));
const hexRoot = hexMarker ? hexMarker.slice(0, hexMarker.indexOf(`${path.sep}Assets${path.sep}gltf${path.sep}`) + `${path.sep}Assets${path.sep}gltf`.length) : '';
const horseSource = cachedFiles.find(f => f.endsWith(`${path.sep}quaternius${path.sep}animated-animals${path.sep}glTF${path.sep}Horse.gltf`));
if (!characterRoot || !hexRoot || !horseSource) throw new Error('Phase 4 asset cache is incomplete');
await rm(out, { recursive: true, force: true });
await rm(path.join(root, 'public', 'assets'), { recursive: true, force: true });
await mkdir(out, { recursive: true });
const hexTemp = path.join(out, '.hex-transform');
await mkdir(hexTemp, { recursive: true });

const files = [];
const copyFile = async (source, relative) => { const target = path.join(out, relative); await mkdir(path.dirname(target), { recursive: true }); await cp(source, target); files.push(`models/${relative.replaceAll('\\', '/')}`); };
const sourceByName = async (base, name) => { const hit = cachedFiles.find(f => f.endsWith(`${path.sep}${name}`) && (!base || f.includes(base))); if (!hit) throw new Error(`Missing cached asset ${name}`); return hit; };

const io = new NodeIO();
const clips = ['Idle', 'Running_A', '1H_Melee_Attack_Chop', '2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '1H_Ranged_Shoot', 'Death_A', 'Hit_A', 'Spellcast_Shoot'];
const validateAnimationSamplers = async (file) => {
  const bytes = await readFile(file);
  if (bytes.readUInt32LE(0) !== 0x46546c67) throw new Error(`Invalid GLB written: ${file}`);
  const jsonLength = bytes.readUInt32LE(12), json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8').trim());
  for (const animation of json.animations ?? []) for (const channel of animation.channels ?? []) {
    const sampler = animation.samplers[channel.sampler], input = json.accessors[sampler.input]?.count, output = json.accessors[sampler.output]?.count;
    const expected = input * (sampler.interpolation === 'CUBICSPLINE' ? 3 : 1);
    if (!Number.isInteger(input) || output !== expected) throw new Error(`Invalid animation sampler in ${file}: ${animation.name ?? '<unnamed>'}, input=${input}, output=${output}, expected=${expected}`);
  }
};
const propSource = {};
for (const definition of Object.values(UNIT_DEFINITION_DATA)) {
  if (definition.model.type !== 'character' || definition.category === 'boss') continue;
  const byKind = propSource[definition.model.asset] ??= {};
  byKind[definition.id] = definition.model.visibleProps ?? [];
}
const keptProps = {
  Knight: new Set([...propSource.character_knight.footman, ...propSource.character_knight.knight]),
  Barbarian: new Set(propSource.character_barbarian.hero),
  Rogue: new Set(['1H_Crossbow', '2H_Crossbow', 'Rogue_Cape']),
  Rogue_Hooded: new Set(['1H_Crossbow', ...propSource.character_rogue_hooded.archer]),
};
const writeCharacter = async (name, keepAnimations, outputName = name.toLowerCase(), animationOnly = false) => {
  const doc = await io.read(await sourceByName(characterRoot, `${name}.glb`));
  for (const animation of doc.getRoot().listAnimations()) {
    if (!keepAnimations || !clips.includes(animation.getName())) {
      // Animation.dispose() removes the clip graph but not its sampler
      // accessors; dispose those explicitly or every unused clip remains in
      // the binary payload.
      for (const sampler of animation.listSamplers()) sampler.dispose();
      animation.dispose();
      continue;
    }
    for (const channel of animation.listChannels()) {
      const target = channel.getTargetNode()?.getName() ?? '';
      if (/^(?:IK-|kneeIK|elbowIK|control-)/.test(target)) animation.removeChannel(channel);
    }
  }
  for (const node of doc.getRoot().listNodes()) {
    const nodeName = node.getName();
    if (nodeName && /(?:Sword|Shield|Axe|Crossbow|Knife|Cape)/i.test(nodeName) && !keptProps[name].has(nodeName)) node.detach();
  }
  if (animationOnly) for (const node of doc.getRoot().listNodes()) { node.setMesh(null); node.setSkin(null); }
  // Do not quantize character JOINTS_0: quantize() rewrites packed skin
  // indices as generic vertex data in this asset set. Positions/normals are
  // already reduced by simplify and the resulting files remain small.
  const transforms = [resample({ tolerance: 1e-3 }), weld(), dedup(), prune()];
  if (!animationOnly) transforms.unshift(simplify({ simplifier: MeshoptSimplifier, ratio: 0.24, error: 0.05 }));
  await doc.transform(...transforms);
  // Some transforms materialize one Skin per body part. Collapse those
  // equivalent skins after transforms, when the final node graph is known.
  if (!animationOnly) {
    const skinNodes = doc.getRoot().listNodes().filter(node => node.getSkin());
    const canonicalSkin = skinNodes[0]?.getSkin();
    if (canonicalSkin) {
      for (const node of skinNodes) node.setSkin(canonicalSkin);
      for (const skin of doc.getRoot().listSkins()) if (skin !== canonicalSkin) skin.dispose();
    }
  }
  const target = path.join(out, 'characters', `${outputName}.glb`);
  await mkdir(path.dirname(target), { recursive: true }); await io.write(target, doc);
  await validateAnimationSamplers(target);
  files.push(`models/characters/${outputName}.glb`);
};
for (const name of ['Knight', 'Barbarian', 'Rogue', 'Rogue_Hooded']) await writeCharacter(name, false);
await writeCharacter('Knight', true, 'animations', true);

const horseClips = ['Idle', 'Walk', 'Gallop', 'Attack_Kick', 'Attack_Headbutt', 'Idle_HitReact1', 'Death'];
const horseDoc = await io.read(horseSource);
for (const animation of horseDoc.getRoot().listAnimations()) {
  if (!horseClips.includes(animation.getName())) { for (const sampler of animation.listSamplers()) sampler.dispose(); animation.dispose(); }
}
const horsePalette = horseDoc.createMaterial('HorseVertexPalette').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.8);
for (const mesh of horseDoc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
  const sourceMaterial = primitive.getMaterial();
  const color = sourceMaterial?.getBaseColorFactor() ?? [1, 1, 1, 1];
  const position = primitive.getAttribute('POSITION');
  if (!position) continue;
  const colors = new Float32Array(position.getCount() * 4);
  for (let i = 0; i < position.getCount(); i++) colors.set(color, i * 4);
  const colorAccessor = horseDoc.createAccessor(`${mesh.getName() ?? 'Horse'}Color`).setType('VEC4').setArray(colors);
  primitive.setAttribute('COLOR_0', colorAccessor).setMaterial(horsePalette);
}
for (const mesh of horseDoc.getRoot().listMeshes()) {
  const primitives = mesh.listPrimitives();
  if (primitives.length > 1) { const joined = joinPrimitives(primitives); primitives.forEach(primitive => primitive.dispose()); mesh.addPrimitive(joined); }
}
await horseDoc.transform(resample({ tolerance: 1e-3 }), weld(), dedup(), prune());
const horseTarget = path.join(out, 'animals', 'horse.glb'); await mkdir(path.dirname(horseTarget), { recursive: true }); await io.write(horseTarget, horseDoc); await validateAnimationSamplers(horseTarget); files.push('models/animals/horse.glb');

const modelNames = ['building_castle', 'building_barracks', 'building_blacksmith', 'building_mine', 'building_lumbermill', 'building_tower_base', 'building_tower_A', 'building_scaffolding', 'wall_straight', 'wall_straight_gate', 'tree_single_A', 'tree_single_B', 'rock_single_A', 'rock_single_B', 'hill_single_A', 'mountain_A'];
const teamUvRegions = {};
for (const name of modelNames) {
  const sourceName = name === 'building_scaffolding' ? name : name.startsWith('building_') ? `${name}_blue` : name;
  const source = await sourceByName(hexRoot, `${sourceName}.gltf`);
  const transformed = await io.read(source);
  await transformed.transform(dedup(), prune(), quantize());
  const buffer = transformed.getRoot().listBuffers()[0];
  if (buffer) buffer.setURI(`${name}.bin`);
  for (const texture of transformed.getRoot().listTextures()) texture.setURI('hexagons_medieval.png');
  const tempGltf = path.join(hexTemp, `${name}.gltf`);
  await io.write(tempGltf, transformed);
  const targetGltf = path.join(out, 'hex', `${name}.gltf`); await mkdir(path.dirname(targetGltf), { recursive: true });
  await cp(tempGltf, targetGltf); files.push(`models/hex/${name}.gltf`);
  const transformedBin = path.join(hexTemp, `${name}.bin`);
  if (existsSync(transformedBin)) await cp(transformedBin, path.join(out, 'hex', `${name}.bin`));
  files.push(`models/hex/${name}.bin`);
  if (name.startsWith('building_') && name !== 'building_scaffolding') {
    const greenSource = await sourceByName(hexRoot, `${name}_green.gltf`);
    const blueDoc = await io.read(source), greenDoc = await io.read(greenSource), changedCells = new Map();
    const blueMeshes = blueDoc.getRoot().listMeshes(), greenMeshes = greenDoc.getRoot().listMeshes();
    for (let meshIndex = 0; meshIndex < blueMeshes.length; meshIndex++) {
      const bluePrimitives = blueMeshes[meshIndex].listPrimitives(), greenPrimitives = greenMeshes[meshIndex]?.listPrimitives() ?? [];
      for (let primitiveIndex = 0; primitiveIndex < bluePrimitives.length; primitiveIndex++) {
        const buv = bluePrimitives[primitiveIndex].getAttribute('TEXCOORD_0')?.getArray();
        const guv = greenPrimitives[primitiveIndex]?.getAttribute('TEXCOORD_0')?.getArray();
        if (!buv || !guv) continue;
        for (let i = 0; i < Math.min(buv.length, guv.length); i += 2) if (Math.abs(buv[i] - guv[i]) > 1e-5 || Math.abs(buv[i + 1] - guv[i + 1]) > 1e-5) {
          const cell = `${Math.floor(buv[i] * 64)},${Math.floor(buv[i + 1] * 64)}`; changedCells.set(cell, [Math.floor(buv[i] * 64), Math.floor(buv[i + 1] * 64)]);
        }
      }
    }
    const ranges = [...changedCells.values()].map(([u, v]) => [u / 64, v / 64, (u + 1) / 64, (v + 1) / 64]);
    teamUvRegions[name] = ranges;
  }
}
const atlas = await sourceByName(hexRoot, 'hexagons_medieval.png'); await copyFile(atlas, 'hex/hexagons_medieval.png');

const manifest = {
  version: 1,
  characters: { character_knight: 'models/characters/knight.glb', character_rogue_hooded: 'models/characters/rogue_hooded.glb', character_rogue: 'models/characters/rogue.glb', character_barbarian: 'models/characters/barbarian.glb', animations: 'models/characters/animations.glb' },
  horse: 'models/animals/horse.glb',
  buildings: Object.fromEntries(['castle', 'barracks', 'blacksmith', 'mine', 'lumbermill', 'tower_base', 'tower_A', 'scaffolding'].map(n => [`building_${n}`, `models/hex/building_${n}.gltf`])),
  gates: { wall: 'models/hex/wall_straight.gltf', gate: 'models/hex/wall_straight_gate.gltf' },
  nature: ['tree_single_A', 'tree_single_B', 'rock_single_A', 'rock_single_B', 'hill_single_A', 'mountain_A'].map(n => `models/hex/${n}.gltf`),
  atlas: 'models/hex/hexagons_medieval.png',
  teamUvRegions,
  characterTeamMeshes: {
    character_knight: ['Round_Shield', 'Knight_Cape'],
    character_rogue_hooded: ['Rogue_Cape'],
    character_rogue: ['Rogue_Cape'],
    character_barbarian: ['Barbarian_Cape', 'Barbarian_Round_Shield'],
  },
  files: [...files].sort(),
};
await writeFile(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const credits = '# Asset credits\n\nAll runtime models and textures in this phase are from KayKit by Kay Lousberg and are released under CC0 1.0.\n\n- [KayKit Character Pack: Adventures](https://kaylousberg.itch.io/kaykit-adventurers) — pinned commit 672074b73ba276876a19e8816ecdc5241817ab47.\n- [KayKit Medieval Hexagon Pack](https://kaylousberg.itch.io/kaykit-medieval-hexagon-pack) — pinned commit 84fa4e91af6a88989be7c99e0891cede11f2ca38.\n\nThe Iron Golem, musket, selection indicators, UI labels, terrain floor, and combat effects remain project-authored.\n';
const creditText = `${credits.replace('The Iron Golem, musket,', 'The musket,')}\n- Quaternius LowPoly Animals by Quaternius — CC0 1.0, Horse.gltf, downloaded by hand on 2026-12-09 (quaternius.com).\n\nPhase 4B presents the Iron Golem with the KayKit Knight runtime model; no external golem model is used.\n`;
await writeFile(path.join(root, 'docs', 'asset-credits.md'), creditText);
await writeFile(path.join(out, 'asset-credits.md'), creditText);
await rm(hexTemp, { recursive: true, force: true });
console.log(`Built ${files.length} runtime assets in public/models`);
