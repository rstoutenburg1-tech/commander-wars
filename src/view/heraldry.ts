import { BONE_TRIM, INSET_BLACK, TEAM_BEASTS } from './team-palette';

export type HeraldicBeast = typeof TEAM_BEASTS[number];
export interface HeraldicPoint { x: number; y: number }
export interface BeastEmblemPaths {
  silhouette: string;
  details: readonly string[];
  /** One low-vertex outline per connected shape, kept legible at 16 px. */
  minimap: readonly HeraldicPoint[];
}

const BEAST_DRAWINGS: Record<HeraldicBeast, BeastEmblemPaths> = {
  hawk: {
    silhouette: 'M45 29 L38 26 30 12 27 27 19 6 20 31 11 13 15 36 5 20 10 43 17 51 39 55 45 48 Z M55 29 L62 26 70 12 73 27 81 6 80 31 89 13 85 36 95 20 90 43 83 51 61 55 55 48 Z M54 8 C59 10 60 15 57 19 L62 21 58 24 55 27 C59 35 60 49 57 60 L59 67 55 70 51 66 47 70 42 67 44 60 C40 49 39 35 44 27 L41 24 38 23 40 20 31 17 38 14 42 12 C45 9 49 7 54 8 Z M44 62 L37 76 31 88 40 84 49 94 51 81 62 90 57 76 55 64 Z M44 60 L42 70 38 74 33 73 37 77 42 77 45 73 47 66 Z M56 60 L58 70 62 74 67 73 63 77 58 77 55 73 53 66 Z',
    details: ['M17 33 L27 43 39 49 26 46 Z', 'M28 25 L35 38 42 42 34 38 Z', 'M83 33 L73 43 61 49 74 46 Z', 'M72 25 L65 38 58 42 66 38 Z', 'M45 42 L49 51 47 58 Z', 'M55 42 L51 51 53 58 Z', 'M44 15 C46 13 48 14 48 17 C47 19 45 18 44 16 Z'],
    minimap: [
      { x: 54, y: 8 }, { x: 46, y: 11 }, { x: 39, y: 14 }, { x: 29, y: 17 }, { x: 37, y: 19 },
      { x: 34, y: 24 }, { x: 42, y: 28 }, { x: 30, y: 12 }, { x: 19, y: 6 }, { x: 5, y: 20 },
      { x: 16, y: 51 }, { x: 44, y: 68 }, { x: 31, y: 88 }, { x: 50, y: 94 }, { x: 63, y: 89 },
      { x: 56, y: 68 }, { x: 60, y: 55 }, { x: 83, y: 51 }, { x: 95, y: 20 }, { x: 81, y: 6 },
    ],
  },
  wolf: {
    silhouette: 'M17 82 L18 47 27 54 29 22 45 39 58 30 68 35 77 43 96 49 84 55 92 62 81 66 86 71 75 68 72 77 65 72 61 80 53 75 52 82 43 92 34 80 Z',
    details: ['M69 47 C72 43 77 44 78 48 C77 51 72 51 69 49 Z', 'M75 59 L94 61 82 66 72 64 Z', 'M29 41 L39 49 33 52 Z'],
    minimap: [
      { x: 17, y: 84 }, { x: 18, y: 46 }, { x: 27, y: 53 }, { x: 29, y: 20 }, { x: 45, y: 38 },
      { x: 60, y: 29 }, { x: 72, y: 38 }, { x: 97, y: 48 }, { x: 84, y: 56 }, { x: 92, y: 62 },
      { x: 77, y: 70 }, { x: 69, y: 85 }, { x: 51, y: 78 }, { x: 42, y: 93 }, { x: 33, y: 80 },
    ],
  },
  lion: {
    silhouette: 'M33 5 C39 5 43 8 45 12 L51 9 49 16 55 19 50 24 53 29 47 32 48 37 42 36 38 42 33 37 28 40 26 34 20 36 22 30 15 29 19 24 15 20 22 18 20 12 27 14 30 7 33 11 Z M40 17 C35 14 29 15 25 19 L15 21 20 25 15 29 23 31 29 28 34 32 41 27 Z M39 35 C47 33 54 38 59 44 L71 57 76 64 72 71 66 74 57 68 50 62 44 54 38 47 34 42 Z M40 35 C35 31 30 27 25 25 L19 25 16 29 20 32 12 31 10 35 16 38 24 37 32 42 39 44 Z M39 42 C34 43 29 47 24 50 L18 51 14 54 10 53 12 58 18 57 21 60 25 56 32 54 40 51 45 47 Z M67 66 C61 69 56 74 50 76 L44 73 41 76 36 74 39 80 45 80 53 78 64 74 70 70 Z M68 67 C73 72 73 79 69 86 L67 92 73 93 72 97 56 97 57 93 62 89 61 80 59 73 Z M71 65 C78 59 80 52 76 47 C72 42 76 35 83 30 L86 33 C81 37 80 42 83 46 C88 53 83 62 76 69 Z M84 31 C80 27 81 22 86 18 L88 10 93 16 98 17 95 22 99 26 92 26 89 33 Z',
    details: ['M28 19 C30 17 33 18 33 20 C32 22 29 21 28 19 Z', 'M16 26 L22 26 27 28 23 31 17 30 Z', 'M14 21 L18 21 16 24 Z', 'M38 14 L40 11 43 15 40 18 Z', 'M10 31 L15 35 12 35 Z', 'M14 31 L18 35 15 36 Z', 'M18 31 L21 35 18 35 Z', 'M10 53 L15 56 12 56 Z', 'M15 52 L19 56 16 57 Z', 'M20 52 L24 55 21 56 Z', 'M37 74 L41 77 38 78 Z', 'M42 73 L46 76 43 78 Z'],
    minimap: [
      { x: 26, y: 12 }, { x: 32, y: 5 }, { x: 39, y: 11 }, { x: 45, y: 5 }, { x: 52, y: 18 },
      { x: 48, y: 29 }, { x: 43, y: 39 }, { x: 72, y: 62 }, { x: 84, y: 41 }, { x: 91, y: 31 },
      { x: 98, y: 16 }, { x: 87, y: 24 }, { x: 84, y: 49 }, { x: 80, y: 60 }, { x: 70, y: 68 },
      { x: 68, y: 91 }, { x: 73, y: 95 }, { x: 56, y: 95 }, { x: 43, y: 77 }, { x: 17, y: 29 },
    ],
  },
  stag: {
    silhouette: 'M43 48 C37 41 30 34 23 27 L14 18 8 7 5 4 6 15 13 26 17 32 27 41 37 50 Z M35 41 L35 31 38 24 42 22 44 25 41 30 40 43 Z M29 35 L28 24 31 16 35 11 38 13 34 21 35 37 Z M22 27 L21 17 24 9 28 5 31 7 27 14 28 31 Z M57 48 C63 41 70 34 77 27 L86 18 92 7 95 4 94 15 87 26 83 32 73 41 63 50 Z M65 41 L65 31 62 24 58 22 56 25 59 30 60 43 Z M71 35 L72 24 69 16 65 11 62 13 66 21 65 37 Z M78 27 L79 17 76 9 72 5 69 7 73 14 72 31 Z M42 44 L37 39 32 41 34 47 26 43 23 46 32 54 39 55 40 69 44 82 48 91 52 91 56 82 60 69 61 55 68 54 77 46 74 43 66 47 68 41 63 39 57 44 53 42 47 42 Z',
    details: ['M42 56 C44 53 47 54 48 57 C46 60 43 59 42 57 Z', 'M53 57 C54 54 58 53 60 56 C59 59 55 60 53 58 Z', 'M47 83 L50 79 53 83 50 87 Z'],
    minimap: [
      { x: 8, y: 5 }, { x: 12, y: 27 }, { x: 24, y: 46 }, { x: 38, y: 56 }, { x: 43, y: 75 },
      { x: 50, y: 92 }, { x: 57, y: 75 }, { x: 62, y: 56 }, { x: 76, y: 46 }, { x: 88, y: 27 },
      { x: 92, y: 5 }, { x: 82, y: 17 }, { x: 66, y: 25 }, { x: 66, y: 8 }, { x: 57, y: 31 },
      { x: 50, y: 41 }, { x: 43, y: 31 }, { x: 34, y: 8 }, { x: 34, y: 25 }, { x: 18, y: 17 },
    ],
  },
};

export function beastEmblemPaths(beast: HeraldicBeast): BeastEmblemPaths {
  return BEAST_DRAWINGS[beast];
}

/** Project-drawn bone heraldry shared by the lobby, banners, shields, and minimap. */
export function beastEmblemSvg(beast: HeraldicBeast): string {
  const drawing = beastEmblemPaths(beast);
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><path d="${drawing.silhouette}" fill="${BONE_TRIM}" stroke="${INSET_BLACK}" stroke-width="2.5" stroke-linejoin="round"/>${drawing.details.map(path => `<path d="${path}" fill="${INSET_BLACK}"/>`).join('')}</svg>`;
}

type SvgCommand = 'M' | 'L' | 'C' | 'Q' | 'Z';
const SVG_TOKENS = /[A-Za-z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g;

/** Flattens the absolute M/L/C/Q/Z subset used by the project-authored emblems. */
export function flattenSvgPath(d: string, segmentsPerCurve = 8): HeraldicPoint[][] {
  const tokens = d.match(SVG_TOKENS) ?? [];
  const segments = Number.isFinite(segmentsPerCurve) ? Math.max(1, Math.floor(segmentsPerCurve)) : 8;
  const paths: HeraldicPoint[][] = [];
  let path: HeraldicPoint[] = [], current = { x: 0, y: 0 }, start = { x: 0, y: 0 }, command: SvgCommand | undefined, cursor = 0;
  const flush = () => { if (path.length) paths.push(path); path = []; };
  const isCommand = (token: string) => /^[A-Za-z]$/.test(token);
  const readPoint = () => {
    const point = { x: Number(tokens[cursor++]), y: Number(tokens[cursor++]) };
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new SyntaxError(`Invalid SVG coordinate in "${d}"`);
    return point;
  };
  while (cursor < tokens.length) {
    if (isCommand(tokens[cursor])) {
      const next = tokens[cursor++];
      if (!'MLCQZ'.includes(next)) throw new SyntaxError(`Unsupported SVG command "${next}"`);
      command = next as SvgCommand;
      if (command === 'Z') {
        if (path.length && (path[path.length - 1].x !== start.x || path[path.length - 1].y !== start.y)) path.push({ ...start });
        current = { ...start }; flush(); command = undefined;
        continue;
      }
      if (command === 'M') {
        flush(); current = readPoint(); start = { ...current }; path.push({ ...current }); command = 'L';
        continue;
      }
    }
    if (!command) throw new SyntaxError(`SVG coordinates have no command in "${d}"`);
    if (command === 'L') {
      current = readPoint(); path.push({ ...current });
    } else if (command === 'C') {
      const p0 = current, p1 = readPoint(), p2 = readPoint(), p3 = readPoint();
      for (let segment = 1; segment <= segments; segment++) {
        const t = segment / segments, inverse = 1 - t;
        path.push({
          x: inverse ** 3 * p0.x + 3 * inverse ** 2 * t * p1.x + 3 * inverse * t ** 2 * p2.x + t ** 3 * p3.x,
          y: inverse ** 3 * p0.y + 3 * inverse ** 2 * t * p1.y + 3 * inverse * t ** 2 * p2.y + t ** 3 * p3.y,
        });
      }
      current = p3;
    } else if (command === 'Q') {
      const p0 = current, p1 = readPoint(), p2 = readPoint();
      for (let segment = 1; segment <= segments; segment++) {
        const t = segment / segments, inverse = 1 - t;
        path.push({ x: inverse ** 2 * p0.x + 2 * inverse * t * p1.x + t ** 2 * p2.x, y: inverse ** 2 * p0.y + 2 * inverse * t * p1.y + t ** 2 * p2.y });
      }
      current = p2;
    }
  }
  flush();
  return paths;
}

function pointInPolygon(point: HeraldicPoint, polygon: readonly HeraldicPoint[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Rasterizes even-odd heraldry with 4x4 supersampling. Full details are holes
 * inside the outer silhouette; minimap polygons omit fine detail for clarity.
 */
export function rasterizeEmblem(beast: HeraldicBeast, size: number, variant: 'full' | 'minimap'): Float32Array {
  const dimension = Number.isFinite(size) ? Math.max(1, Math.floor(size)) : 1;
  const drawing = beastEmblemPaths(beast);
  const silhouettes = variant === 'full' ? flattenSvgPath(drawing.silhouette) : [drawing.minimap];
  const holes = variant === 'full' ? drawing.details.flatMap(path => flattenSvgPath(path)) : [];
  const coverage = new Float32Array(dimension * dimension), samples = 4, inverseSamples = 1 / (samples * samples);
  for (let y = 0; y < dimension; y++) for (let x = 0; x < dimension; x++) {
    let covered = 0;
    for (let sy = 0; sy < samples; sy++) for (let sx = 0; sx < samples; sx++) {
      const point = { x: (x + (sx + 0.5) / samples) * 100 / dimension, y: (y + (sy + 0.5) / samples) * 100 / dimension };
      if (silhouettes.some(polygon => pointInPolygon(point, polygon)) && !holes.some(polygon => pointInPolygon(point, polygon))) covered++;
    }
    coverage[y * dimension + x] = covered * inverseSamples;
  }
  return coverage;
}

export interface PolygonDrawContext {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
}

/** Traces and fills simple 0–100 emblem polygons; deliberately avoids Path2D. */
export function drawEmblemPolygons(ctx: PolygonDrawContext, polygons: readonly (readonly HeraldicPoint[])[], x: number, y: number, size: number): void {
  ctx.beginPath();
  for (const polygon of polygons) {
    if (!polygon.length) continue;
    ctx.moveTo(x + polygon[0].x * size / 100, y + polygon[0].y * size / 100);
    for (const point of polygon.slice(1)) ctx.lineTo(x + point.x * size / 100, y + point.y * size / 100);
    ctx.closePath();
  }
  ctx.fill();
}
