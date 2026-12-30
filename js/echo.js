// Echo canceller. We know exactly what the villager played, so we learn how the room
// carries it back into the microphone and subtract that. Partitioned frequency-domain
// adaptive filter, with the step size following the estimated leftover echo (Valin 2007),
// and a trusted copy of the filter that is only replaced by a better one.
export const B = 256;
const F = B * 2, K = B + 1;

export function makeFFT(n) {
  const h = n / 2, C = new Float64Array(h), S = new Float64Array(h), R = new Uint16Array(n), b = Math.log2(n);
  for (let i = 0; i < h; i++) { C[i] = Math.cos(2 * Math.PI * i / n); S[i] = Math.sin(2 * Math.PI * i / n); }
  for (let i = 0; i < n; i++) { let r = 0; for (let j = 0; j < b; j++) r |= ((i >> j) & 1) << (b - 1 - j); R[i] = r; }
  return (re, im, inverse) => {
    for (let i = 0; i < n; i++) { const j = R[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    const s = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const m = size >> 1, step = n / size;
      for (let j = 0; j < m; j++) {
        const c = C[j * step], d = s * S[j * step];
        for (let a = j; a < n; a += size) { const e = a + m, x = re[e] * c - im[e] * d, y = re[e] * d + im[e] * c; re[e] = re[a] - x; im[e] = im[a] - y; re[a] += x; im[a] += y; }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  };
}
const fft = makeFFT(F);

export class EchoCanceller {
  constructor(parts = 72) { // 72 x 256 samples = 384 ms of delay plus room at 48 kHz
    this.P = parts; const z = () => new Float64Array(parts * K);
    this.Xr = z(); this.Xi = z(); this.Wr = z(); this.Wi = z(); this.Gr = z(); this.Gi = z(); this.at = 0; this.turn = 0;
    this.xOld = new Float64Array(B); this.a = new Float64Array(F); this.b = new Float64Array(F);
    this.power = new Float64Array(K); this.Pe = new Float64Array(K); this.Py = new Float64Array(K); this.Rey = 1e-9; this.Ryy = 1e-9;
    this.E = new Float64Array(K); this.Y = new Float64Array(K); this.yr = new Float64Array(K); this.yi = new Float64Array(K);
    this.good = 0; this.bad = 0; this.fgE = 0; this.bgE = 0; this.leak = 1; this.echo = 0; this.heard = 0;
    this.rest = 0.01; this.sum = [1e-9, 1e-9, 1e-9]; // echo left over, and [played, returned, left over] energy while quiet
    this.eb = new Float64Array(B); this.ef = new Float64Array(B); this.yb = new Float64Array(B);
  }
  // dB: how loud the villager returns to the microphone after cancelling, relative to how loud he plays
  get loop() { return 10 * Math.log10(this.sum[1] / this.sum[0] * this.rest + 1e-9); }
  filter(Wr, Wi, mic, err, est) {
    const { P, Xr, Xi, at, a, b } = this; a.fill(0); b.fill(0);
    for (let p = 0; p < P; p++) { const x = ((at + p) % P) * K, w = p * K; for (let k = 0; k < K; k++) { a[k] += Xr[x + k] * Wr[w + k] - Xi[x + k] * Wi[w + k]; b[k] += Xr[x + k] * Wi[w + k] + Xi[x + k] * Wr[w + k]; } }
    for (let k = 1; k < B; k++) { a[F - k] = a[k]; b[F - k] = -b[k]; }
    fft(a, b, true); let e = 0; for (let i = 0; i < B; i++) { const y = a[B + i]; if (est) est[i] = y; err[i] = mic[i] - y; e += err[i] * err[i]; } return e;
  }
  // mic: B samples (changed in place). ref: the B samples played at the same time. quiet: nobody is talking (greeting).
  run(mic, ref, quiet) {
    const { P, Xr, Xi, Wr, Wi, Gr, Gi, a, b, xOld, power, E, Y } = this;
    this.at = (this.at + P - 1) % P; const o = this.at * K; let rp = 0;
    for (let i = 0; i < B; i++) { a[i] = xOld[i]; a[B + i] = xOld[i] = ref[i]; rp += ref[i] * ref[i]; } b.fill(0); fft(a, b, false);
    for (let k = 0; k < K; k++) { Xr[o + k] = a[k]; Xi[o + k] = b[k]; }
    power.fill(0); for (let p = 0; p < P; p++) for (let k = 0, q = p * K; k < K; k++, q++) power[k] += Xr[q] * Xr[q] + Xi[q] * Xi[q];
    let mp = 0; for (let i = 0; i < B; i++) mp += mic[i] * mic[i];
    const eF = this.filter(Gr, Gi, mic, this.ef), eB = this.filter(Wr, Wi, mic, this.eb, this.yb);

    // spectra of what is left (E) and of the echo estimate (Y)
    a.fill(0); b.fill(0); for (let i = 0; i < B; i++) { a[B + i] = this.eb[i]; b[B + i] = this.yb[i]; } fft(a, b, false);
    const er = this.er || (this.er = new Float64Array(K)), ei = this.ei || (this.ei = new Float64Array(K)); let sy = 0, se = 0;
    for (let k = 0; k < K; k++) { // two real signals from one transform
      const m = (F - k) % F, r = (a[k] + a[m]) / 2, i = (b[k] - b[m]) / 2, yr = (b[k] + b[m]) / 2, yi = (a[m] - a[k]) / 2;
      er[k] = r; ei[k] = i; E[k] = r * r + i * i; Y[k] = yr * yr + yi * yi; sy += Y[k]; se += E[k];
    }
    const beta = 0.03 * Math.min(1, sy / (se + 1e-12)); let ey = 0, yy = 0;
    for (let k = 1; k < K; k++) { const pe = E[k] - this.Pe[k], py = Y[k] - this.Py[k]; this.Pe[k] += 0.04 * pe; this.Py[k] += 0.04 * py; ey += pe * py; yy += py * py; }
    this.Rey += beta * (ey - this.Rey); this.Ryy += beta * (yy - this.Ryy);
    this.leak = Math.min(1, Math.max(this.rest * 0.5, this.Rey / (this.Ryy + 1e-20)));
    if (rp > 1e-6 * B) this.heard++;

    // adapt
    const early = this.heard < 40;
    if (power[8] + power[16] + power[30] > 1e-9) for (let p = 0; p < P; p++) {
      const x = ((this.at + p) % P) * K, w = p * K;
      for (let k = 0; k < K; k++) {
        const mu = quiet ? 0.9 : Math.min(0.4, early ? 0.1 : 0.7 * this.leak * Y[k] / (E[k] + 1e-12)), g = mu / (power[k] + 1e-3 * P);
        Wr[w + k] += g * (Xr[x + k] * er[k] + Xi[x + k] * ei[k]); Wi[w + k] += g * (Xr[x + k] * ei[k] - Xi[x + k] * er[k]);
      }
    }
    // keep each partition causal, a few per block to stay cheap
    for (let n = 0; n < 6; n++) {
      const w = (this.turn = (this.turn + 1) % P) * K; for (let k = 0; k < K; k++) { a[k] = Wr[w + k]; b[k] = Wi[w + k]; } for (let k = 1; k < B; k++) { a[F - k] = a[k]; b[F - k] = -b[k]; } b[0] = b[B] = 0;
      fft(a, b, true); a.fill(0, B); b.fill(0); fft(a, b, false); for (let k = 0; k < K; k++) { Wr[w + k] = a[k]; Wi[w + k] = b[k]; }
    }
    // promote the learning filter when it is clearly better, restart it when it is clearly worse
    this.fgE += 0.08 * (eF - this.fgE); this.bgE += 0.08 * (eB - this.bgE);
    if (this.bgE < this.fgE * 0.97 && eB < eF) { if (++this.good > 4) { Gr.set(Wr); Gi.set(Wi); this.fgE = this.bgE; this.good = 0; } } else this.good = 0;
    if (this.bgE > this.fgE * 2 + 1e-9) { if (++this.bad > 40) { Wr.set(Gr); Wi.set(Gi); this.bgE = this.fgE; this.bad = 0; } } else this.bad = 0;
    if (quiet && rp > 1e-5 * B) { const u = this.sum; u[0] += 0.03 * (rp - u[0]); u[1] += 0.03 * (mp - u[1]); u[2] += 0.03 * (Math.min(eF, eB) - u[2]); this.rest = Math.min(1, Math.max(0.003, u[2] / u[1])); }
    // expected level of echo that is still in there
    this.echo = Math.max(this.echo * 0.9, this.leak * sy / (F * B / 2) / 2);
    for (let i = 0; i < B; i++) mic[i] = eF > mp * 1.5 && eF > 1e-9 ? mic[i] : this.ef[i];
  }
}
