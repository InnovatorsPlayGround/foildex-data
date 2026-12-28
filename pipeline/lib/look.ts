// Turns a picture of a card into the 128 numbers the scanner knows it by, the same way as ml/pictures.py and ml/index.py
// did for all the cards at first. This one needs no Python, so it can run every day on a plain server.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import type { Card } from '../../src/lib/catalog.ts';
import { pictures } from '../../src/lib/images.ts';
import { DIM, toRow } from '../../src/scan/engine.ts';
import { get } from './web.ts';

/** Raw pixels, three or four bytes each. */
export interface Pixels {
  data: Uint8Array;
  w: number;
  h: number;
  channels: 3 | 4;
}
/** What the pictures were shrunk to first, and what the network looks at. */
const FIRST = [168, 234] as const,
  NET = [112, 160] as const;

/** Which source pixels a row or column is made of, and how much each counts. */
function shares(from: number, to: number): [at: number, part: number][][] {
  const k = from / to;
  return Array.from({ length: to }, (_, d) => {
    const a = d * k,
      b = a + k,
      cell = Math.min(k, from - a),
      last = Math.min(Math.floor(b), from - 1),
      first = Math.min(Math.ceil(a), last),
      out: [number, number][] = [];
    if (first - a > 1e-3) out.push([first - 1, (first - a) / cell]);
    for (let s = first; s < last; s++) out.push([s, 1 / cell]);
    if (b - last > 1e-3) out.push([last, Math.min(b - last, 1, cell) / cell]);
    return out;
  });
}
/** Rounds halves to the even number, as OpenCV does. */
const even = (v: number) => {
  const f = Math.floor(v),
    d = v - f;
  return d > 0.5 || (d === 0.5 && f % 2) ? f + 1 : f;
};
/** Averages areas, like OpenCV's INTER_AREA: the network learned from pictures made that way. */
export function shrink(data: Uint8Array, w: number, h: number, to: readonly [number, number]): Uint8Array {
  const [W, H] = to,
    xs = shares(w, W),
    ys = shares(h, H),
    out = new Uint8Array(W * H * 3),
    line = new Float64Array(W * 3);
  ys.forEach((rows, y) => {
    line.fill(0);
    for (const [sy, py] of rows)
      for (let x = 0; x < W; x++)
        for (const [sx, px] of xs[x])
          for (let c = 0; c < 3; c++) line[x * 3 + c] += data[(sy * w + sx) * 3 + c] * px * py;
    for (let i = 0; i < line.length; i++) out[y * W * 3 + i] = Math.min(255, even(line[i]));
  });
  return out;
}
/** A few cards are printed sideways, and see-through corners take the colour of the border beside them. */
function upright(p: Pixels): { data: Uint8Array; w: number; h: number } {
  const turn = p.h < p.w,
    w = turn ? p.h : p.w,
    h = turn ? p.w : p.h,
    out = new Uint8Array(w * h * 3),
    at = (x: number, y: number) => (turn ? ((p.h - 1 - x) * p.w + y) * p.channels : (y * p.w + x) * p.channels);
  const edge = [0, 0, 0];
  if (p.channels === 4) {
    const x = Math.max(2, Math.floor(w / 60)),
      mid = h >> 1;
    for (let y = mid - 9; y < mid + 9; y++)
      for (const k of [at(x, y), at(w - 1 - x, y)]) for (let c = 0; c < 3; c++) edge[c] += p.data[k + c] / 36;
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = at(x, y),
        a = p.channels === 4 ? p.data[k + 3] / 255 : 1;
      for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = p.data[k + c] * a + edge[c] * (1 - a);
    }
  return { data: out, w, h };
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(n: number): number;
  free(p: number, n: number): void;
  out(): number;
  load_net(slot: number, p: number, n: number): void;
  embed_raw(p: number): void;
}
export class Looks {
  private e: Exports;
  private x: number;
  private constructor(e: Exports, net: Uint8Array) {
    this.e = e;
    const p = e.alloc(net.length);
    new Uint8Array(e.memory.buffer, p, net.length).set(net);
    e.load_net(1, p, net.length);
    e.free(p, net.length);
    this.x = e.alloc(NET[0] * NET[1] * 12);
  }
  static async open(folder = 'public/engine'): Promise<Looks> {
    const { instance } = await WebAssembly.instantiate(readFileSync(`${folder}/engine.wasm`), {});
    return new Looks(instance.exports as unknown as Exports, readFileSync(`${folder}/embed.bbn`));
  }
  /** What a card looks like, as a row of the index. Nothing if the picture can't be a whole card. */
  of(p: Pixels): Int8Array | null {
    if (Math.min(p.w, p.h) < 100) return null;
    const u = upright(p);
    if (u.w / u.h <= 0.6 || u.w / u.h >= 0.85) return null;
    const small = shrink(shrink(u.data, u.w, u.h, FIRST), ...FIRST, NET),
      n = NET[0] * NET[1] * 3;
    new Float32Array(this.e.memory.buffer, this.x, n).set(Float32Array.from(small, (v) => v / 127.5 - 1));
    this.e.embed_raw(this.x);
    return toRow(new Float32Array(this.e.memory.buffer, this.e.out(), DIM));
  }
}
/** How alike two rows are, 1 for the same. */
export function likeness(a: Int8Array, b: Int8Array): number {
  let dot = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    x += a[i] ** 2;
    y += b[i] ** 2;
  }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}

/** Fetches a card's picture from the first place that has it, and says which picture it was. */
export async function photo(c: Card): Promise<{ pixels: Pixels; is: string } | null> {
  for (const u of pictures(c, 'small'))
    try {
      const r = await get(u, 3),
        b = Buffer.from(await r.arrayBuffer());
      if (b.length < 900 || !/^image\//.test(r.headers.get('content-type') ?? '')) continue;
      const { data, info } = await sharp(b).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
      if (info.channels !== 3 && info.channels !== 4) continue;
      return {
        pixels: { data, w: info.width, h: info.height, channels: info.channels },
        is: createHash('sha256').update(b).digest('hex'),
      };
    } catch {
      /* the next place may have it */
    }
  return null;
}
