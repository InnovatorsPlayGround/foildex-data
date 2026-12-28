// A typed handle on the WebAssembly scan engine (see /engine). Runs in a worker or in Node.
export type Quad = [x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number];
export const LETTERS = ' 0123456789/-ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  DIM = 128;
/** Where to read: the bottom left, the bottom right, or higher on the right (cards of the e-Card era). */
export type Corner = 0 | 1 | 2;
/** An embedding as the index stores it. SCALE matches engine/src/lib.rs and ml/index.py. */
const SCALE = 300;
export const toRow = (v: ArrayLike<number>) =>
  Int8Array.from(v as ArrayLike<number>, (x) => Math.max(-127, Math.min(127, Math.round(x * SCALE))));
export interface EngineFiles {
  wasm: BufferSource;
  locate: Uint8Array;
  embed: Uint8Array;
  read: Uint8Array;
  script: Uint8Array;
  index: Uint8Array;
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(n: number): number;
  free(p: number, n: number): void;
  out(): number;
  ids(): number;
  load_net(slot: number, p: number, n: number): void;
  load_index(p: number, n: number): void;
  load_mask(p: number, n: number): void;
  set_row(i: number, p: number): void;
  locate(p: number, w: number, h: number, roi: number): void;
  embed(p: number, w: number, h: number, q: number): void;
  set_query(p: number): void;
  search(k: number): number;
  similarity(i: number): number;
  read(p: number, w: number, h: number, q: number, side: number): number;
  spells(p: number, n: number, side: number): number;
  script(p: number, w: number, h: number, q: number): number;
  sharpness(p: number, w: number, h: number, q: number): number;
  flatten(p: number, w: number, h: number, q: number, dst: number, ow: number, oh: number): void;
}

export class Engine {
  readonly size: number;
  private e: Exports;
  private quad: number;
  private text: number;
  private vec: number;
  private frames = [
    { p: 0, n: 0, w: 0, h: 0 },
    { p: 0, n: 0, w: 0, h: 0 },
  ];

  private constructor(e: Exports, f: EngineFiles) {
    this.e = e;
    this.quad = e.alloc(32);
    this.text = e.alloc(64);
    this.vec = e.alloc(DIM * 4);
    this.size = f.index.length / DIM;
    [f.locate, f.embed, f.read, f.script].forEach((b, i) => {
      const p = this.put(b);
      e.load_net(i, p, b.length);
      e.free(p, b.length);
    });
    const p = this.put(f.index);
    e.load_index(p, this.size);
    e.free(p, f.index.length);
  }
  static async open(f: EngineFiles): Promise<Engine> {
    const { instance } = await WebAssembly.instantiate(f.wasm, {});
    return new Engine(instance.exports as unknown as Exports, f);
  }

  private put(b: Uint8Array): number {
    const p = this.e.alloc(b.length);
    new Uint8Array(this.e.memory.buffer, p, b.length).set(b);
    return p;
  }
  private floats(p: number, n: number) {
    return new Float32Array(this.e.memory.buffer, p, n);
  }
  /** Slot 0 is the working frame, slot 1 a sharper cut-out for small print. */
  frame(rgba: ArrayLike<number> & { length: number }, w: number, h: number, slot = 0) {
    const f = this.frames[slot],
      n = w * h * 4;
    if (f.n < n) {
      if (f.n) this.e.free(f.p, f.n);
      f.p = this.e.alloc(n);
      f.n = n;
    }
    f.w = w;
    f.h = h;
    new Uint8Array(this.e.memory.buffer, f.p, n).set(rgba);
  }
  private q(q: ArrayLike<number>) {
    this.floats(this.quad, 8).set(q);
    return this.quad;
  }
  /** Replaces what one card looks like. The row has the same form as the index: 128 signed bytes. */
  teach(i: number, row: Int8Array) {
    const p = this.put(new Uint8Array(row.buffer, row.byteOffset, DIM));
    this.e.set_row(i, p);
    this.e.free(p, DIM);
  }
  mask(m: Uint8Array) {
    const p = this.put(m);
    this.e.load_mask(p, m.length);
    this.e.free(p, m.length);
  }
  locate(roi: Quad): { quad: Quad; score: number } {
    const f = this.frames[0];
    this.e.locate(f.p, f.w, f.h, this.q(roi));
    const o = this.floats(this.e.out(), 9);
    return { quad: Array.from(o.subarray(0, 8)) as Quad, score: o[8] };
  }
  embed(quad: Quad): Float32Array {
    const f = this.frames[0];
    this.e.embed(f.p, f.w, f.h, this.q(quad));
    return this.floats(this.e.out(), DIM).slice();
  }
  query(v: Float32Array) {
    this.floats(this.vec, DIM).set(v);
    this.e.set_query(this.vec);
  }
  search(k: number): { i: number; sim: number }[] {
    const n = this.e.search(k),
      ids = new Uint32Array(this.e.memory.buffer, this.e.ids(), n),
      s = this.floats(this.e.out(), n);
    return Array.from(ids, (i, j) => ({ i, sim: s[j] }));
  }
  similarity(i: number): number {
    return this.e.similarity(i);
  }
  read(quad: Quad, side: Corner, slot = 0): { text: string; lp: number } {
    const f = this.frames[slot],
      n = this.e.read(f.p, f.w, f.h, this.q(quad), side),
      o = this.floats(this.e.out(), n + 1);
    let text = '';
    for (let i = 0; i < n; i++) text += LETTERS[o[i]];
    return { text, lp: o[n] };
  }
  /** How likely the last strip read there says exactly `s` (natural log). */
  spells(s: string, side: Corner): number {
    const b = new Uint8Array(this.e.memory.buffer, this.text, 64);
    let n = 0;
    for (const ch of s) {
      const c = LETTERS.indexOf(ch);
      if (c > 0 && n < 64) b[n++] = c;
    }
    return this.e.spells(this.text, n, side);
  }
  /** Whether the card's text is Japanese (above 0) or English (below 0). Close to 0 where none can be made out. */
  script(quad: Quad): number {
    const f = this.frames[0];
    return this.e.script(f.p, f.w, f.h, this.q(quad));
  }
  sharpness(quad: Quad): number {
    const f = this.frames[0];
    return this.e.sharpness(f.p, f.w, f.h, this.q(quad));
  }
  flatten(quad: Quad, w: number, h: number, slot = 0): Uint8ClampedArray<ArrayBuffer> {
    const f = this.frames[slot],
      n = w * h * 4,
      p = this.e.alloc(n);
    this.e.flatten(f.p, f.w, f.h, this.q(quad), p, w, h);
    const r = new Uint8ClampedArray(n);
    r.set(new Uint8Array(this.e.memory.buffer, p, n));
    this.e.free(p, n);
    return r;
  }
}
