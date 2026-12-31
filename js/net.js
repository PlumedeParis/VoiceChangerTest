// The villager network: a small causal neural net that listens to speech in 10 ms steps and
// says how a villager would sound: his pitch input, tone (80 bands) and breathiness (80 bands).
// Plain JavaScript so it can run inside the audio thread. Mirrors training/student.py.
import { makeFFT } from './echo.js';

const NM = 64, NL = 96, NB = 80, PB = 116, FMIN = 62, WIN = 512, HOP = 160, NF = 1024;
export const RATE = 16000, STEP = HOP, BANDS = NB;
const mel = (f) => 1127 * Math.log(1 + f / 700), hz = (m) => 700 * (Math.exp(m / 1127) - 1);
export const BAND_HZ = Float64Array.from({ length: NB }, (_, i) => hz(mel(40) + (mel(11800) - mel(40)) * i / (NB - 1)));

// --- weights: a JSON header, then 16-bit integers with one scale per row
export function readModel(buffer) {
  const v = new DataView(buffer), n = v.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  let o = 4 + n; o += (4 - o % 4) % 4; const w = {};
  for (const [name, shape, small] of head.tensors) {
    const rows = shape[0], cols = shape.slice(1).reduce((a, b) => a * b, 1), out = new Float32Array(rows * cols), scale = new Float32Array(buffer, o, rows); o += rows * 4;
    const q = new (small ? Int8Array : Int16Array)(buffer, o, rows * cols); o += rows * cols * (small ? 1 : 2); o += (4 - o % 4) % 4;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * scale[r];
    w[name] = out;
  }
  return { cfg: head.cfg, w };
}

function mul(W, x, y, b) { // y = W x + b
  const m = x.length, n = y.length;
  for (let i = 0; i < n; i++) {
    let s = 0, t = 0, u = 0, v = 0, j = 0; const o = i * m;
    for (; j + 3 < m; j += 4) { s += W[o + j] * x[j]; t += W[o + j + 1] * x[j + 1]; u += W[o + j + 2] * x[j + 2]; v += W[o + j + 3] * x[j + 3]; }
    for (; j < m; j++) s += W[o + j] * x[j];
    y[i] = s + t + u + v + b[i];
  }
  return y;
}
function norm(x, w, b, y) {
  const n = x.length; let m = 0, v = 0; for (let i = 0; i < n; i++) m += x[i]; m /= n; for (let i = 0; i < n; i++) v += (x[i] - m) ** 2;
  const s = 1 / Math.sqrt(v / n + 1e-5); for (let i = 0; i < n; i++) y[i] = (x[i] - m) * s * w[i] + b[i]; return y;
}
class Block {
  constructor(w, p, d, k, dil) {
    this.g = (n) => w[`${p}.${n}`]; Object.assign(this, { dw: this.g('dw.weight'), db: this.g('dw.bias'), nw: this.g('n.weight'), nb: this.g('n.bias'), aw: this.g('a.weight'), ab: this.g('a.bias'), bw: this.g('b.weight'), bb: this.g('b.bias'), d, k, dil });
    this.len = (k - 1) * dil + 1; this.past = new Float32Array(this.len * d); this.at = 0; this.t = new Float32Array(d); this.h = new Float32Array(this.ab.length); this.r = new Float32Array(d);
  }
  run(x) {
    const { d, k, dil, len, past, t, h, r } = this; past.set(x, this.at * d);
    for (let i = 0; i < d; i++) t[i] = this.db[i];
    for (let j = 0; j < k; j++) { const o = ((this.at - (k - 1 - j) * dil + len * 2) % len) * d; for (let i = 0; i < d; i++) t[i] += past[o + i] * this.dw[i * k + j]; }
    this.at = (this.at + 1) % len; norm(t, this.nw, this.nb, t); mul(this.aw, t, h, this.ab); for (let i = 0; i < h.length; i++) if (h[i] < 0) h[i] = 0;
    mul(this.bw, h, r, this.bb); for (let i = 0; i < d; i++) x[i] += r[i]; return x;
  }
}
class Gru {
  constructor(w, p, n) { this.wi = w[`${p}.weight_ih_l0`]; this.wh = w[`${p}.weight_hh_l0`]; this.bi = w[`${p}.bias_ih_l0`]; this.bh = w[`${p}.bias_hh_l0`]; this.n = n; this.h = new Float32Array(n); this.a = new Float32Array(3 * n); this.b = new Float32Array(3 * n); }
  run(x) {
    const { n, h, a, b } = this; mul(this.wi, x, a, this.bi); mul(this.wh, h, b, this.bh);
    for (let i = 0; i < n; i++) { const r = 1 / (1 + Math.exp(-a[i] - b[i])), z = 1 / (1 + Math.exp(-a[n + i] - b[n + i])); h[i] = (1 - z) * Math.tanh(a[2 * n + i] + r * b[2 * n + i]) + z * h[i]; }
    return h;
  }
}

const fft = makeFFT(NF);
export class Ears { // sound -> what the network looks at: loudness per band, and self-similarity per possible pitch
  constructor() {
    this.win = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN)); this.re = new Float64Array(NF); this.im = new Float64Array(NF); this.P = new Float64Array(NF / 2 + 1); this.out = new Float32Array(NM + NL);
    const p = Array.from({ length: NM + 2 }, (_, i) => hz(mel(50) + (mel(7600) - mel(50)) * i / (NM + 1)));
    this.fb = Array.from({ length: NM }, (_, i) => { const l = []; let s = 1e-9; for (let k = 0; k <= NF / 2; k++) { const f = k * RATE / NF, v = Math.min((f - p[i]) / (p[i + 1] - p[i]), (p[i + 2] - f) / (p[i + 2] - p[i + 1])); if (v > 0) { l.push([k, v]); s += v; } } return l.map(([k, v]) => [k, v / s]); });
    this.lags = Float32Array.from({ length: NL }, (_, i) => RATE / (FMIN * 2 ** (i / NL * 3.15)));
    this.power(this.win, null); this.acf(); this.wa = Float64Array.from({ length: NF / 2 }, (_, i) => Math.max(0.05, this.re[i] / this.re[0]));
  }
  power(x, w) { const { re, im, P } = this; re.fill(0); im.fill(0); for (let i = 0; i < WIN; i++) re[i] = w ? x[i] * w[i] : x[i]; fft(re, im, false); for (let k = 0; k <= NF / 2; k++) P[k] = re[k] * re[k] + im[k] * im[k]; }
  acf() { const { re, im, P } = this; im.fill(0); for (let k = 0; k <= NF / 2; k++) { re[k] = P[k]; if (k && k < NF / 2) re[NF - k] = P[k]; } fft(re, im, true); }
  hear(x) {
    const { P, out, fb, re, wa, lags } = this; this.power(x, this.win);
    for (let i = 0; i < NM; i++) { let s = 0; for (const [k, v] of fb[i]) s += P[k] * v; out[i] = (Math.log10(s + 1e-7) + 2.5) / 1.5; }
    this.acf(); const z = re[0] + 1e-4, at = (i) => re[i] / z / wa[i];
    for (let i = 0; i < NL; i++) { const l = lags[i] | 0, f = lags[i] - l; out[NM + i] = Math.max(-1, Math.min(1.5, at(l) * (1 - f) + at(l + 1) * f)); }
    return out;
  }
}

export class VillagerNet {
  constructor({ cfg, w }) {
    this.cfg = cfg; this.look = cfg.look; this.w = w; const { d, dp, dg, k, dil } = cfg;
    this.pb = [new Block(w, 'pb.0', dp, 5, 1), new Block(w, 'pb.1', dp, 5, 2)]; this.pg = new Gru(w, 'pg', dp); this.ph = new Float32Array(dp); this.po = new Float32Array(PB + 1);
    this.bs = dil.map((q, i) => new Block(w, `bs.${i}`, d, k, q)); this.g = new Gru(w, 'g', dg); this.ci = new Float32Array(NM + 2); this.h = new Float32Array(d); this.gp = new Float32Array(d); this.o = new Float32Array(NB * 2);
    this.tone = new Float32Array(NB); this.air = new Float32Array(NB);
  }
  // Your pitch, `look` steps ago. Returns [Hz, chance of a voiced sound].
  pitch(f) {
    const { w, ph, po } = this; mul(w['pi.weight'], f, ph, w['pi.bias']); for (let i = 0; i < ph.length; i++) if (ph[i] < 0) ph[i] = 0;
    for (const b of this.pb) b.run(ph); const g = this.pg.run(ph); for (let i = 0; i < ph.length; i++) ph[i] += g[i]; mul(w['po.weight'], ph, po, w['po.bias']);
    let m = 0; for (let i = 1; i < PB; i++) if (po[i] > po[m]) m = i;
    let s = 0, t = 0; for (let i = Math.max(0, m - 3); i <= Math.min(PB - 1, m + 3); i++) { const e = Math.exp(po[i] - po[m]); s += e; t += e * i; }
    return [FMIN * 2 ** (t / s / 36), 1 / (1 + Math.exp(-po[PB]))];
  }
  // The villager's tone and breathiness in dB, for the pitch he is going to use.
  paint(f, target, voiced) {
    const { w, ci, h, gp, o, tone, air } = this, v = voiced ? 1 : 0; for (let i = 0; i < NM; i++) ci[i] = f[i]; ci[NM] = v * Math.log2(Math.max(50, target) / 225); ci[NM + 1] = v;
    mul(w['ci.weight'], ci, h, w['ci.bias']); for (let i = 0; i < 3; i++) this.bs[i].run(h); mul(w['gp.weight'], this.g.run(h), gp, w['gp.bias']); for (let i = 0; i < h.length; i++) h[i] += gp[i];
    for (let i = 3; i < this.bs.length; i++) this.bs[i].run(h); norm(h, w['n.weight'], w['n.bias'], h); mul(w['o.weight'], h, o, w['o.bias']);
    for (let i = 0; i < NB; i++) { tone[i] = o[i] * 20 - 50; air[i] = Math.min(0, o[NB + i] * 10 - 10); }
  }
}

// Any sample rate -> 16 kHz, streaming.
export class Downsampler {
  constructor(sr) {
    this.r = sr / RATE; this.half = Math.ceil(12 * this.r); this.buf = new Float64Array(8192); this.n = 0; this.next = 0; const c = 0.94 / this.r, S = 64, L = this.half; this.S = S;
    this.tab = Array.from({ length: S + 1 }, (_, q) => { const t = new Float64Array(2 * L + 1); let s = 0; for (let i = -L; i <= L; i++) { const x = i - q / S, u = x / (L + 1); t[i + L] = (x ? Math.sin(Math.PI * c * x) / (Math.PI * x) : c) * (Math.abs(u) < 1 ? 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u) : 0); s += t[i + L]; } return t.map((v) => v / s); });
  }
  push(x, emit) {
    const { buf, half: L, S } = this, m = buf.length - 1; for (let i = 0; i < x.length; i++) buf[this.n++ & m] = x[i];
    for (;;) { const c = this.next * this.r, a = Math.floor(c); if (a + L >= this.n) return; const t = this.tab[Math.round((c - a) * S)]; let s = 0; for (let i = -L; i <= L; i++) if (a + i >= 0) s += buf[(a + i) & m] * t[i + L]; emit(s); this.next++; }
  }
}
