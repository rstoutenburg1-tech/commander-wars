import { deflateSync, inflateSync } from 'node:zlib';
import path from 'node:path';
import { nodeFs, type ArtFileSystem } from './spend.ts';

export type TurnaroundView = 'front' | 'left' | 'back' | 'right';
export type FourViewPngs = Record<TurnaroundView, Uint8Array>;

interface DecodedPng { width: number; height: number; rgba: Uint8Array }

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const payload = Buffer.concat([name, Buffer.from(data)]);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(payload));
  return Buffer.concat([length, payload, checksum]);
}

function decodePng(png: Uint8Array): DecodedPng {
  const source = Buffer.from(png);
  if (source.length < 33 || !source.subarray(0, 8).equals(SIGNATURE)) throw new Error('Input is not a valid PNG.');
  let width = 0, height = 0, bitDepth = 0, colourType = -1, interlace = -1;
  let palette: Buffer | undefined, transparency: Buffer | undefined;
  const compressed: Buffer[] = [];
  for (let offset = 8; offset + 12 <= source.length;) {
    const size = source.readUInt32BE(offset);
    const end = offset + 12 + size;
    if (end > source.length) throw new Error('PNG contains a truncated chunk.');
    const type = source.toString('ascii', offset + 4, offset + 8);
    const data = source.subarray(offset + 8, offset + 8 + size);
    const expectedCrc = source.readUInt32BE(offset + 8 + size);
    if (crc32(source.subarray(offset + 4, offset + 8 + size)) !== expectedCrc) throw new Error(`PNG ${type} chunk checksum is invalid.`);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colourType = data[9]; interlace = data[12];
    } else if (type === 'PLTE') palette = Buffer.from(data);
    else if (type === 'tRNS') transparency = Buffer.from(data);
    else if (type === 'IDAT') compressed.push(Buffer.from(data));
    else if (type === 'IEND') break;
    offset = end;
  }
  if (!width || !height || width > 65535 || height > 65535) throw new Error('PNG has invalid dimensions.');
  if (bitDepth !== 8 || interlace !== 0 || CHANNELS[colourType] === undefined) {
    throw new Error('PNG must use 8-bit, non-interlaced pixels in grayscale, RGB, indexed, grayscale-alpha or RGBA format.');
  }
  if (colourType === 3 && (!palette || palette.length % 3 !== 0)) throw new Error('Indexed PNG is missing a valid palette.');
  const channels = CHANNELS[colourType], bytesPerPixel = channels;
  const rowBytes = width * channels;
  const decoded = inflateSync(Buffer.concat(compressed));
  if (decoded.length !== (rowBytes + 1) * height) throw new Error('PNG pixel data size does not match its dimensions.');
  const pixels = new Uint8Array(rowBytes * height);
  let inputOffset = 0;
  for (let y = 0; y < height; y++) {
    const filter = decoded[inputOffset++];
    const rowOffset = y * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const raw = decoded[inputOffset++];
      const left = x >= bytesPerPixel ? pixels[rowOffset + x - bytesPerPixel] : 0;
      const above = y > 0 ? pixels[rowOffset + x - rowBytes] : 0;
      const upperLeft = y > 0 && x >= bytesPerPixel ? pixels[rowOffset + x - rowBytes - bytesPerPixel] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = above;
      else if (filter === 3) predictor = Math.floor((left + above) / 2);
      else if (filter === 4) {
        const p = left + above - upperLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - above), pc = Math.abs(p - upperLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? above : upperLeft;
      } else if (filter !== 0) throw new Error(`PNG uses unsupported filter ${filter}.`);
      pixels[rowOffset + x] = (raw + predictor) & 0xff;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < pixels.length; i += channels, p += 4) {
    if (colourType === 6) rgba.set(pixels.subarray(i, i + 4), p);
    else if (colourType === 2) { rgba[p] = pixels[i]; rgba[p + 1] = pixels[i + 1]; rgba[p + 2] = pixels[i + 2]; rgba[p + 3] = 255; }
    else if (colourType === 0) { rgba[p] = rgba[p + 1] = rgba[p + 2] = pixels[i]; rgba[p + 3] = 255; }
    else if (colourType === 4) { rgba[p] = rgba[p + 1] = rgba[p + 2] = pixels[i]; rgba[p + 3] = pixels[i + 1]; }
    else {
      const index = pixels[i], paletteOffset = index * 3;
      if (paletteOffset + 2 >= palette!.length) throw new Error('PNG palette index is out of range.');
      rgba[p] = palette![paletteOffset]; rgba[p + 1] = palette![paletteOffset + 1]; rgba[p + 2] = palette![paletteOffset + 2]; rgba[p + 3] = transparency?.[index] ?? 255;
    }
  }
  return { width, height, rgba };
}

export function encodeRgbaPng(width: number, height: number, pixels: Uint8Array): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function splitFourColumnPng(png: Uint8Array): FourViewPngs {
  const source = decodePng(png);
  const background = source.rgba.subarray(0, 4);
  const colourThresholdSquared = 35 * 35;
  const columns: boolean[] = new Array(source.width).fill(false);
  for (let x = 0; x < source.width; x++) {
    for (let y = 0; y < source.height; y++) {
      const offset = (y * source.width + x) * 4;
      const dr = source.rgba[offset] - background[0];
      const dg = source.rgba[offset + 1] - background[1];
      const db = source.rgba[offset + 2] - background[2];
      const alphaChanged = source.rgba[offset + 3] !== background[3];
      if (alphaChanged || dr * dr + dg * dg + db * db > colourThresholdSquared) {
        columns[x] = true;
        break;
      }
    }
  }
  const rawRuns: Array<{ start: number; end: number }> = [];
  let runStart = -1;
  for (let x = 0; x <= source.width; x++) {
    if (x < source.width && columns[x]) {
      if (runStart < 0) runStart = x;
    } else if (runStart >= 0) {
      rawRuns.push({ start: runStart, end: x - 1 });
      runStart = -1;
    }
  }
  const mergedRuns: Array<{ start: number; end: number }> = [];
  for (const run of rawRuns) {
    const previous = mergedRuns[mergedRuns.length - 1];
    if (previous && run.start - previous.end - 1 < 12) previous.end = run.end;
    else mergedRuns.push({ ...run });
  }
  const runs = mergedRuns.filter(run => run.end - run.start + 1 >= 40);
  if (runs.length !== 4) {
    throw new Error(`Turnaround sheet must contain exactly 4 figure runs after merging gaps under 12 px and dropping runs under 40 px; found ${runs.length}.`);
  }
  const widest = Math.max(...runs.map(run => run.end - run.start + 1));
  const canvasWidth = widest + 80;
  const names: TurnaroundView[] = ['front', 'left', 'back', 'right'];
  return Object.fromEntries(names.map((name, index) => {
    const run = runs[index];
    const runWidth = run.end - run.start + 1;
    const xOffset = 40 + Math.floor((widest - runWidth) / 2);
    const pixels = new Uint8Array(canvasWidth * source.height * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) pixels.set(background, offset);
    for (let y = 0; y < source.height; y++) {
      const start = (y * source.width + run.start) * 4;
      const end = start + runWidth * 4;
      pixels.set(source.rgba.subarray(start, end), (y * canvasWidth + xOffset) * 4);
    }
    return [name, encodeRgbaPng(canvasWidth, source.height, pixels)];
  })) as FourViewPngs;
}

export function whitePixelCoverage(png: Uint8Array): number {
  const image = decodePng(png);
  let white = 0;
  for (let offset = 0; offset < image.rgba.length; offset += 4) {
    if (image.rgba[offset] >= 128 && image.rgba[offset + 1] >= 128 && image.rgba[offset + 2] >= 128) white++;
  }
  return white / (image.width * image.height);
}

export async function splitTurnaroundSheet(
  sheetPath: string,
  dependencies: { cwd?: string; files?: Pick<ArtFileSystem, 'readFile' | 'writeFile' | 'mkdir'>; outputDir?: string } = {},
): Promise<{ entity: string; outputDir: string; files: Record<TurnaroundView, string> }> {
  const cwd = dependencies.cwd ?? process.cwd();
  const fs = dependencies.files ?? nodeFs;
  const source = path.resolve(cwd, sheetPath);
  const base = path.parse(source).name.replace(/^(?:turnaround|concept)-/, '');
  const entity = base || path.parse(source).name;
  const outputDir = path.resolve(cwd, dependencies.outputDir ?? path.join('art-src', 'raw', entity, 'views'));
  const views = splitFourColumnPng(await fs.readFile(source));
  await fs.mkdir(outputDir, { recursive: true });
  const files = {} as Record<TurnaroundView, string>;
  for (const view of ['front', 'left', 'back', 'right'] as const) {
    const output = path.join(outputDir, `${view}.png`);
    await fs.writeFile(output, views[view]);
    files[view] = output;
  }
  return { entity, outputDir, files };
}
