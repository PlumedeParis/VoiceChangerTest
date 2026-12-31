// Instant's voice (model/voice.bin): it learned Studio's own sound. Every 10 ms a small network hears what you say,
// a little ahead, and shapes a hum at his pitch and a hiss into the villager. The sums run in js/voice.wasm.
import { makeFFT } from './echo.js';
export const RATE = 24000, HOP = 240, LOOK = 8;
const N = 1024, B = N / 2 + 1, FR = 480, PRE = 160, NM = 64, fft = makeFFT(N);
export const BEHIND = HOP + PRE; // samples between hearing a step (after LOOK) and its sound being complete
export class Voice {
  constructor({ wasm, model }) { // both are plain bytes
    const dv = new DataView(model), n = dv.getUint32(0, true); let text = ''; for (const c of new Uint8Array(model, 4, n)) text += String.fromCharCode(c); // audio threads have no TextDecoder
    const { cfg, list } = JSON.parse(text), base = 4 + n, { d, e, dil, mid } = cfg, memory = new WebAssembly.Memory({ initial: 16 + Math.ceil((model.byteLength + d * 4 * dil.reduce((a, q) => a + 6 * q + 1, 0)) / 65536) + 2, maximum: 2048 });
    const x = this.x = new WebAssembly.Instance(new WebAssembly.Module(wasm), { env: { memory } }).exports; let top = (x.__heap_base.value + 63) & ~63; const grab = (b) => { const p = top; top = (top + b + 63) & ~63; return p; };
    const all = grab(model.byteLength - base); new Uint8Array(memory.buffer, all).set(new Uint8Array(model, base)); const at = {}, shape = {}; for (const [name, r, c, o] of list) { at[name] = all + o; shape[name] = [r, c]; }
    const net = this.net = grab(x.net_size()), I = new Int32Array(memory.buffer); let p = net >> 2; const put = (...v) => { for (const q of v) I[p++] = q; }, lin = (k) => put(at[`${k}.w`], at[`${k}.s`], at[`${k}.b`], ...shape[`${k}.w`]);
    put(d, e, dil.length, mid); lin('i'); lin('c'); lin('o'); put(at.nw, at.nb); this.layers = dil.length;
    dil.forEach((q, j) => { const b = `bs.${j}.`, len = 6 * q + 1; put(at[`${b}dw`], at[`${b}db`], at[`${b}nw`], at[`${b}nb`], at[`${b}g`]); lin(`${b}a`); lin(`${b}b`); put(grab(len * d * 4), q, len, 0); });
    const F = (k) => { const a = grab(k * 4); return [a, new Float32Array(memory.buffer, a, k)]; }; [this.pm, this.mel] = F(NM); [this.ps, this.sing] = F(4); [this.po, this.o] = F(4 * B);
    this.win = Float64Array.from({ length: FR }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / FR)); this.hum = new Float64Array(FR); this.hiss = new Float64Array(FR); this.turn = 0; this.flip = 0; this.buf = new Float64Array(N + HOP); this.seed = 1; this.quiet = 1; this.out = new Float32Array(HOP);
    this.ar = new Float64Array(N); this.ai = new Float64Array(N);
  }
  rnd() { // Gaussian enough, and cheap
    let s = 0; for (let i = 0; i < 4; i++) { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; s += this.seed / 4294967296 - 0.5; } return s * 1.732;
  }
  // One step: loudness bands (already LOOK steps ahead), his pitch in Hz or 0. Returns 240 samples; `shift` in semitones also moves his mouth size.
  step(mel, hz, shift = 0, rasp = 1) {
    const { hum, hiss, win, ar, ai, buf, out, o } = this, up = 2 ** (shift / 12), f = hz * up;
    this.mel.set(mel.subarray(0, NM)); const v = hz > 0 ? 1 : 0; this.sing[0] = v * Math.log2(Math.max(50, hz) / 265); this.sing[1] = v; this.sing[2] = 1 - v; this.x.run(this.net, this.pm, this.ps, this.po, 0, this.layers);
    hum.copyWithin(0, HOP); hiss.copyWithin(0, HOP); const H = Math.floor(11800 / Math.max(60, f)), amp = Math.sqrt(2 * f / 12000), rough = Math.max(0, rasp - 1) * 0.35;
    for (let i = HOP; i < FR; i++) { hiss[i] = this.rnd(); let s = 0; if (v) { this.turn += f / RATE; if (this.turn >= 1) { this.turn -= 1; this.flip = !this.flip; } const a = Math.PI * this.turn, q = Math.sin(a); s = (Math.abs(q) < 1e-5 ? 2 * H : Math.sin((2 * H + 1) * a) / q - 1) * 0.5 * amp * (this.flip ? 1 - rough : 1 + rough * 0.5); } hum[i] = s; }
    ar.fill(0); ai.fill(0); for (let i = 0; i < FR; i++) { ar[PRE + i] = hum[i] * win[i]; ai[PRE + i] = hiss[i] * win[i]; } fft(ar, ai, false);
    const c = 1 / up, X = new Float64Array(2), at = (r, k) => { const p = Math.min(B - 1.001, k * c), i = p | 0, t = p - i; return o[r * B + i] * (1 - t) + o[r * B + i + 1] * t; };
    for (let k = 0; k < B; k++) { const j = (N - k) & (N - 1), pr = (ar[k] + ar[j]) / 2, pi = (ai[k] - ai[j]) / 2, zr = (ai[k] + ai[j]) / 2, zi = (ar[j] - ar[k]) / 2; // two real signals from one transform
      const m = Math.exp(Math.max(-14, Math.min(5, at(0, k)))), r = at(1, k), q = at(2, k), n = m / Math.sqrt(r * r + q * q + 1e-6), g = Math.exp(Math.max(-14, Math.min(5, at(3, k)))), hr = r * n, hi = q * n;
      this.yr ??= new Float64Array(B); this.yi ??= new Float64Array(B); this.yr[k] = pr * hr - pi * hi + zr * g; this.yi[k] = pr * hi + pi * hr + zi * g; }
    for (let k = 0; k < B; k++) { ar[k] = this.yr[k]; ai[k] = k % (N / 2) ? this.yi[k] : 0; if (k % (N / 2)) { ar[N - k] = ar[k]; ai[N - k] = -ai[k]; } } fft(ar, ai, true);
    for (let i = 0; i < N; i++) buf[i] += ar[i]; for (let i = 0; i < HOP; i++) out[i] = buf[i]; buf.copyWithin(0, HOP); buf.fill(0, N); return out; // out[0] is the start of this step's window minus PRE
  }
}
// 24 kHz -> the sound card's rate
export class Upsampler {
  constructor(sr) { this.step = RATE / sr; this.x = new Float64Array(4096); this.n = 0; this.p = 0; const H = this.half = 12; this.tab = Float64Array.from({ length: H * 256 + 2 }, (_, i) => { const t = i / 256, c = Math.min(1, sr / RATE) * 0.97; return t >= H ? 0 : (t ? Math.sin(Math.PI * t * c) / (Math.PI * t) : c) * (0.42 + 0.5 * Math.cos(Math.PI * t / H) + 0.08 * Math.cos(2 * Math.PI * t / H)); }); }
  push(block, emit) {
    const { x, tab, half } = this; for (const v of block) x[this.n++ & 4095] = v;
    while (Math.floor(this.p) + half < this.n) { const i = Math.floor(this.p), t = this.p - i; let s = 0; for (let j = 1 - half; j <= half; j++) { const u = Math.abs(j - t) * 256, k = u | 0; s += (x[(i + j) & 4095] || 0) * (tab[k] + (tab[k + 1] - tab[k]) * (u - k)); } emit(s); this.p += this.step; }
  }
}
