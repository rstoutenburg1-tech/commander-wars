import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportMap } from '../src/game/core';
import { MAPS, terrainHeightAt, type MapDefinition } from '../src/game/maps';
import { encodeRgbaPng } from './art/png';

// Usage: pnpm tsx scripts/layout-png.ts [name] [--out <file>] [--scale <pixels per metre>]
// Writes a top-down picture of a Map's layout: relief shading, walkable ground (light), unwalkable ground (dark), deep
// water, fords, bridges, river centrelines, lanes, bases, gates and gate walls, Structure Sites, the arena, the merchant
// and the boss. +x runs right and +z runs down (the export's orientation). A colour key runs along the bottom edge.
const args = process.argv.slice(2);
let name = 'default', out = 'out/default-layout.png', scale = 2;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i] ?? out;
  else if (args[i] === '--scale') scale = Number(args[++i] ?? scale);
  else name = args[i];
}
type Rgb = [number, number, number];
const COLOURS = {
  unwalkable: [74, 86, 66] as Rgb, walkable: [190, 184, 150] as Rgb, deepWater: [48, 98, 150] as Rgb, ford: [128, 196, 214] as Rgb,
  bridge: [150, 98, 52] as Rgb, cliff: [56, 56, 62] as Rgb, riverLine: [168, 214, 244] as Rgb, lane: [255, 255, 255] as Rgb,
  base: [210, 60, 60] as Rgb, gate: [255, 30, 30] as Rgb, gateWall: [20, 20, 20] as Rgb, site: [250, 214, 40] as Rgb,
  arena: [120, 200, 120] as Rgb, boss: [160, 60, 200] as Rgb, merchant: [240, 150, 30] as Rgb, key: [24, 24, 24] as Rgb,
};
const KEY: [string, Rgb][] = [
  ['unwalkable', COLOURS.unwalkable], ['walkable', COLOURS.walkable], ['deep water', COLOURS.deepWater], ['ford', COLOURS.ford], ['bridge', COLOURS.bridge],
  ['cliff', COLOURS.cliff], ['river line', COLOURS.riverLine], ['lane axis', COLOURS.lane], ['base', COLOURS.base], ['gate', COLOURS.gate],
  ['gate wall', COLOURS.gateWall], ['site', COLOURS.site], ['arena', COLOURS.arena], ['boss', COLOURS.boss], ['merchant', COLOURS.merchant],
];

const map: MapDefinition = MAPS[name];
if (!map) throw new Error(`Unknown Map: ${name}`);
const data = exportMap(name), { grid } = data.terrain, half = map.size.half, size = Math.round(half * 2 * scale), keyHeight = 28, height = size + keyHeight;
const pixels = new Uint8Array(size * height * 4);
const put = (px: number, py: number, [r, g, b]: Rgb, alpha = 1) => {
  if (px < 0 || py < 0 || px >= size || py >= size) return;
  const o = (py * size + px) * 4;
  pixels[o] = Math.round(pixels[o] * (1 - alpha) + r * alpha); pixels[o + 1] = Math.round(pixels[o + 1] * (1 - alpha) + g * alpha); pixels[o + 2] = Math.round(pixels[o + 2] * (1 - alpha) + b * alpha); pixels[o + 3] = 255;
};
const toPx = (x: number, z: number): [number, number] => [(x + half) * scale, (z + half) * scale];

// Ground: kind, walkability and relief shading per pixel.
const kindNames = ['open', 'cliff', 'deepWater', 'ford', 'bridge'];
for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
  const x = -half + (px + 0.5) / scale, z = -half + (py + 0.5) / scale;
  const tc = Math.min(grid.terrainColumns - 1, Math.floor((x + half) / grid.terrainCell)), tr = Math.min(grid.terrainRows - 1, Math.floor((z + half) / grid.terrainCell));
  const kind = kindNames[Number(data.terrain.kinds[tr][tc])];
  const wc = Math.min(grid.walkColumns - 1, Math.floor((x + half) / grid.walkCell)), wr = Math.min(grid.walkRows - 1, Math.floor((z + half) / grid.walkCell));
  const walkable = data.terrain.walkableGround[wr][wc] === '1';
  const base = kind === 'cliff' ? COLOURS.cliff : kind === 'deepWater' ? COLOURS.deepWater : kind === 'ford' ? COLOURS.ford : kind === 'bridge' ? COLOURS.bridge : walkable ? COLOURS.walkable : COLOURS.unwalkable;
  // Relief: lit from the north-west, so a slope facing it is brighter.
  const slope = (terrainHeightAt(map, x - 2, z - 2) - terrainHeightAt(map, x + 2, z + 2)) / 4;
  const shade = 1 + Math.max(-0.3, Math.min(0.3, slope * 1.2));
  put(px, py, [Math.min(255, base[0] * shade), Math.min(255, base[1] * shade), Math.min(255, base[2] * shade)]);
}

const line = (ax: number, az: number, bx: number, bz: number, colour: Rgb, thickness = 1, dashed = false) => {
  const [x0, y0] = toPx(ax, az), [x1, y1] = toPx(bx, bz), steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= steps; i++) {
    if (dashed && Math.floor(i / 8) % 2) continue;
    const px = x0 + (x1 - x0) * i / steps, py = y0 + (y1 - y0) * i / steps;
    for (let dx = 0; dx < thickness; dx++) for (let dy = 0; dy < thickness; dy++) put(Math.round(px) + dx - (thickness >> 1), Math.round(py) + dy - (thickness >> 1), colour);
  }
};
const poly = (points: { x: number; z: number }[], colour: Rgb, thickness = 1, close = false) => {
  for (let i = 0; i + 1 < points.length; i++) line(points[i].x, points[i].z, points[i + 1].x, points[i + 1].z, colour, thickness);
  if (close && points.length > 2) line(points[points.length - 1].x, points[points.length - 1].z, points[0].x, points[0].z, colour, thickness);
};
const disc = (x: number, z: number, metres: number, colour: Rgb, ring = false) => {
  const [cx, cy] = toPx(x, z), r = metres * scale;
  for (let py = Math.floor(cy - r - 1); py <= cy + r + 1; py++) for (let px = Math.floor(cx - r - 1); px <= cx + r + 1; px++) {
    const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
    if (ring ? Math.abs(d - r) <= 0.8 : d <= r) put(px, py, colour);
  }
};

for (const river of map.terrain?.rivers ?? []) poly(river.points, COLOURS.riverLine, 1);
for (const crossing of map.terrain?.crossings ?? []) {
  const dx = crossing.end.x - crossing.start.x, dz = crossing.end.z - crossing.start.z, length = Math.hypot(dx, dz), nx = -dz / length * crossing.width / 2, nz = dx / length * crossing.width / 2;
  poly([{ x: crossing.start.x + nx, z: crossing.start.z + nz }, { x: crossing.end.x + nx, z: crossing.end.z + nz }, { x: crossing.end.x - nx, z: crossing.end.z - nz }, { x: crossing.start.x - nx, z: crossing.start.z - nz }], crossing.kind === 'bridge' ? [255, 220, 150] : [255, 255, 255], 1, true);
}
for (const lane of map.lanes) line(lane.from.x, lane.from.z, lane.to.x, lane.to.z, COLOURS.lane, 1, true);
poly([{ x: -map.arena.half, z: -map.arena.half }, { x: map.arena.half, z: -map.arena.half }, { x: map.arena.half, z: map.arena.half }, { x: -map.arena.half, z: map.arena.half }], COLOURS.arena, 1, true);
for (const territory of map.territories) {
  const b = territory.base;
  poly([{ x: b.x - b.half, z: b.z - b.half }, { x: b.x + b.half, z: b.z - b.half }, { x: b.x + b.half, z: b.z + b.half }, { x: b.x - b.half, z: b.z + b.half }], COLOURS.base, 1, true);
  for (const site of territory.structures) disc(site.x, site.z, 5, COLOURS.site);
}
for (const fortification of map.fortifications ?? []) {
  poly(fortification.baseWall, COLOURS.base, 2);
  for (const wall of fortification.gateWall) poly(wall, COLOURS.gateWall, 3);
}
for (const gate of map.gates) disc(gate.x, gate.z, 5, COLOURS.gate);
disc(map.boss.x, map.boss.z, map.boss.radius, COLOURS.boss, true);
disc(map.merchant.x, map.merchant.z, map.merchant.radius, COLOURS.merchant, true);

// Colour key: swatches in the order listed in KEY, with the key's names in the header comment above.
for (let py = size; py < height; py++) for (let px = 0; px < size; px++) { const o = (py * size + px) * 4; pixels[o] = COLOURS.key[0]; pixels[o + 1] = COLOURS.key[1]; pixels[o + 2] = COLOURS.key[2]; pixels[o + 3] = 255; }
const swatch = Math.floor(size / KEY.length);
KEY.forEach(([, colour], index) => {
  for (let py = size + 6; py < size + keyHeight - 6; py++) for (let px = index * swatch + 6; px < (index + 1) * swatch - 6; px++) {
    const o = (py * size + px) * 4;
    pixels[o] = colour[0]; pixels[o + 1] = colour[1]; pixels[o + 2] = colour[2]; pixels[o + 3] = 255;
  }
});

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, encodeRgbaPng(size, height, pixels));
console.log(`wrote ${out} (${size}x${height}); key left to right: ${KEY.map(([label]) => label).join(', ')}`);
