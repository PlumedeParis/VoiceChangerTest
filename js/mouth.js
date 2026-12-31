// Runs engine/mouth.c: the part of the full voice that makes the sound. Memory is laid out here, the maths is in the wasm.
export const HOP = 400, CTX = 12, CHUNK = 60; // samples per frame; frames needed around a piece; frames per piece
const CH = [256, 128, 64, 32], UP = [10, 10, 2, 2], KU = [16, 16, 4, 4], HOPS = [40, 4, 2, 1], KS = [3, 7, 11], WORK = 4.4e6;

export async function build(cores) { // the fastest version this browser can run
  for (const fast of ['-fma', '']) { const bytes = await load(`mouth${fast}${cores ? '-cores' : ''}.wasm`); if (WebAssembly.validate(bytes)) return WebAssembly.compile(bytes); }
  throw new Error('No sound engine for this browser');
}
export async function load(name) { const url = new URL(`./${name}`, import.meta.url), r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); }

export class Mouth {
  // first of its kind: give the weights. Others share its memory: give `shared` = first.share()
  constructor(module, { weights, workers = 1, cores = false, shared } = {}) {
    if (shared) { this.at = shared.at; this.memory = shared.memory; } else { this.memory = new WebAssembly.Memory({ initial: 32, maximum: 16384, shared: cores }); this.at = { workers }; }
    this.x = new WebAssembly.Instance(module, { env: { memory: this.memory } }).exports; this.id = 0;
    if (!shared) this.#lay(weights, workers);
  }
  share() { return { at: this.at, memory: this.memory }; }
  use(id) { this.id = id; this.x.__stack_pointer.value = this.at.stacks + (id + 1) * 65536; return this; }
  #grab(floats) { const p = this.top; this.top = (p + floats * 4 + 63) & ~63; const need = this.top - this.memory.buffer.byteLength; if (need > 0) this.memory.grow(Math.ceil(need / 65536)); return p; }
  #put(a) { const p = this.#grab(a.length); new Float32Array(this.memory.buffer, p, a.length).set(a); return p; }
  #lay(W, workers) {
    this.top = (this.x.__heap_base.value + 63) & ~63; const { x } = this, m = [], raw = this.#grab(512 * 256 * 16), F = (p, n) => new Float32Array(this.memory.buffer, p, n);
    const taps = (a, k, so, si, Ci, Co) => { F(raw, a.length).set(a); const p = this.#grab(k * Ci * Co); for (let j = 0; j < k; j++) x.pack(raw + j * 4, so, si, Ci, Co, p + j * Ci * Co * 4); return p; };
    const turn = (a, C, k) => { const o = new Float32Array(C * k); for (let c = 0; c < C; c++) for (let j = 0; j < k; j++) o[j * C + c] = a[c * k + j]; return o; }; // [channel][tap] -> [tap][channel]
    m.push(taps(W.pre, 7, 192 * 7, 7, 192, 512), this.#put(W.preb), this.#put(turn(W.post, 32, 7)));
    CH.forEach((C, q) => {
      const Ci = C * 2, k = KU[q]; m.push(Ci, C, k, UP[q], HOPS[q], taps(W[`up${q}`], k, k, C * k, Ci, C), this.#put(W[`up${q}b`]), this.#put(turn(W[`src${q}`], C, q === 3 ? 1 : 2 * HOPS[q])), this.#put(W[`src${q}b`]));
      for (let g = 0; g < 3; g++) { const w = [], b = []; for (let e = 0; e < 6; e++) { const a = W[`res${q}${g}${e}`]; F(raw, a.length).set(a); const p = this.#grab(x.fast_size(KS[g], C)); x.fast_pack(raw, KS[g], C, p); w.push(p); b.push(this.#put(W[`res${q}${g}${e}b`])); } m.push(...w, ...b); }
    });
    if (m.length * 4 !== x.model_size()) throw new Error('Sound engine layout'); const model = this.#grab(m.length); new Int32Array(this.memory.buffer, model, m.length).set(m);
    const at = this.at; at.model = model; at.stacks = this.#grab((workers + 1) * 16384); at.z = this.#grab(workers * (CHUNK + 2 * CTX) * 192); at.src = this.#grab(workers * (CHUNK + 2 * CTX) * HOP); at.out = this.#grab(workers * CHUNK * HOP); at.work = this.#grab(workers * WORK);
  }
  // compare sounds with remembered ones (rows of D numbers)
  remember(rows, D) { const p = this.#put(rows), K = rows.length / D, q = this.#grab(256 * D), o = this.#grab(256 * K), F = (a, n) => new Float32Array(this.memory.buffer, a, n);
    return (f) => { const n = f.length / D, out = new Float32Array(n * K); for (let i = 0; i < n; i += 256) { const m = Math.min(256, n - i); F(q, m * D).set(f.subarray(i * D, (i + m) * D)); this.x.alike(q, m, p, K, D, o); out.set(F(o, m * K), i * K); } return out; }; }
  // z: frames of 192, src: 400 samples per frame; both hold CTX frames more on each side. Returns the sound between.
  run(z, src) {
    const { at, id, x } = this, n = z.length / 192, N = CHUNK + 2 * CTX, a = at.z + id * N * 768, b = at.src + id * N * HOP * 4, o = at.out + id * CHUNK * HOP * 4, F = (p, k) => new Float32Array(this.memory.buffer, p, k);
    F(a, z.length).set(z); F(b, src.length).set(src); x.decode(at.model, a, b, n, o, at.work + id * WORK * 4); return F(o, (n - 2 * CTX) * HOP).slice().map(Math.tanh);
  }
}

// file: [length][list of name, shape, 8-bit or not] then the numbers; 8-bit ones have one scale per row
export function readWeights(bytes) {
  const buf = bytes.buffer, o = bytes.byteOffset, n = new DataView(buf, o).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n))), W = {}; let at = 4 + n;
  const floats = (k) => { const a = new Float32Array(buf.slice(o + at, o + at + k * 4)); at += k * 4; return a; };
  for (const [name, rows, size, small] of list) { if (!small) { W[name] = floats(rows * size); continue; } const s = floats(rows), a = new Float32Array(rows * size); for (let r = 0; r < rows; r++) for (let i = 0; i < size; i++) a[r * size + i] = ((bytes[at++] << 24) >> 24) * s[r]; W[name] = a; }
  return W;
}
