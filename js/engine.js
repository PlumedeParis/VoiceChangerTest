// Villager voice. Speech is cut into one slice per vocal-cord pulse. The slices are re-spaced
// to follow a villager's tune and re-coloured to his tone, so the words inside them survive.
// Wordless "hrmm" is synthesised from scratch instead.
import { PROFILE } from './profile.js';
import { EchoCanceller, makeFFT } from './echo.js';

export const N = 2048;
export const K = N / 2 + 1;
const HALF = N / 2;
const LN_DB = Math.LN10 / 20;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;

const fft = makeFFT(N);

// --- Analysis --------------------------------------------------------------
const F0_MIN = 70, F0_MAX = 500;

export class Analyzer {
  constructor(sr) {
    this.sr = sr; this.dec = Math.max(1, Math.floor(sr / 15000)); this.dsr = sr / this.dec;
    this.small = new Float64Array(Math.floor(N / this.dec));
    this.re = new Float64Array(N); this.im = new Float64Array(N); this.cum = new Float64Array(K + 1);
    this.maxLag = Math.min(Math.ceil(this.dsr / F0_MIN) + 1, (this.small.length >> 1));
    this.d = new Float64Array(this.maxLag + 2);
    this.lo = Math.round(100 * N / sr); this.hi = Math.round(6000 * N / sr);
  }
  // YIN on a decimated copy. Returns [f0, periodicity 0..1].
  pitch(x) {
    const { small: s, dec, d, maxLag, dsr } = this;
    for (let i = 0; i < s.length; i++) { let a = 0; for (let j = 0; j < dec; j++) a += x[i * dec + j]; s[i] = a / dec; }
    const W = s.length - maxLag, minLag = Math.max(2, Math.floor(dsr / F0_MAX));
    let sum = 0, tau = 0; d[0] = 1;
    for (let l = 1; l <= maxLag; l++) {
      let a = 0;
      // keep the compared pair centred on the frame
      const o = (maxLag - l) >> 1;
      for (let i = o; i < o + W; i++) { const e = s[i] - s[i + l]; a += e * e; }
      sum += a; d[l] = sum > 1e-12 ? a * l / sum : 1;
    }
    for (let l = minLag; l < maxLag; l++) if (d[l] < 0.15 && d[l] <= d[l + 1]) { tau = l; break; }
    if (!tau) { let m = 9; for (let l = minLag; l < maxLag; l++) if (d[l] < m) { m = d[l]; tau = l; } }
    const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a - 2 * b + c;
    const f = dsr / (tau + (den > 1e-9 ? clamp((a - c) / (2 * den), -0.5, 0.5) : 0));
    return [clamp(f, F0_MIN, F0_MAX), clamp(1 - b, 0, 1)];
  }
  // Pitch-adaptive smooth spectrum (dB), so no harmonics of the old voice leak through.
  envelope(x, f0, out) {
    const { re, im, sr, cum } = this;
    const w = Math.min(HALF, Math.round(1.5 * sr / f0)); let norm = 0;
    re.fill(0); im.fill(0);
    for (let i = -w + 1; i < w; i++) { const g = 0.5 + 0.5 * Math.cos(Math.PI * i / w); re[HALF + i] = x[HALF + i] * g; norm += g * g; }
    fft(re, im, false);
    cum[0] = 0; for (let k = 0; k < K; k++) cum[k + 1] = cum[k] + (re[k] * re[k] + im[k] * im[k]) / norm;
    const r = Math.max(1, f0 * N / sr / 2), at = (p) => { p = clamp(p, 0, K); const i = Math.min(K - 1, p | 0); return cum[i] + (cum[i + 1] - cum[i]) * (p - i); };
    let pw = 0;
    for (let k = 0; k < K; k++) {
      const a = Math.max(0, k + 0.5 - r), b = Math.min(K, k + 0.5 + r);
      const v = (at(b) - at(a)) / (b - a);
      if (k >= this.lo && k <= this.hi) pw += v;
      out[k] = 10 * Math.log10(v + 1e-13);
    }
    return 10 * Math.log10(pw * 2 / N + 1e-13); // frame level, dBFS
  }
}

// --- Villager target -------------------------------------------------------
function curve(freqs, vals, sr) {
  const o = new Float64Array(K); let j = 0;
  for (let k = 0; k < K; k++) {
    const f = k * sr / N;
    while (j < freqs.length - 2 && f > freqs[j + 1]) j++;
    o[k] = lerp(vals[j], vals[j + 1], clamp((f - freqs[j]) / (freqs[j + 1] - freqs[j]), 0, 1));
  }
  return o;
}
// Average spoken spectrum at the talking profile's frequencies; used until we have heard enough of this speaker.
const SPEECH = [-5, 6, 8, 10, 11, 12, 12, 12, 12, 11, 10, 9, 7, 4, 1, -4, -7, -8, -9, -14, -15, -20, -22, -27, -33, -37, -44, -47, -50, -80];
// The Hrmm slider travels from talking (0) to wordless calls (1).
export const grunting = (hum) => clamp((hum - 0.3) / 0.4, 0, 1);

export class Morpher {
  constructor(sr, profile = PROFILE) {
    this.sr = sr; this.p = profile;
    this.talk = this.level(curve(profile.talk.freqs, profile.talk.tone, sr));
    this.closed = this.level(curve(profile.freqs, profile.closed, sr));
    this.mid = this.level(curve(profile.freqs, profile.mid, sr));
    this.open = this.level(curve(profile.freqs, profile.open, sr));
    this.mean = this.level(curve(profile.talk.freqs, SPEECH, sr));
    this.tmp = new Float64Array(K);
    this.openMean = 0; this.f0Mean = 140; this.heard = 0;
  }
  norm(e) { let s = 0; const a = Math.round(100 * N / this.sr), b = Math.round(6000 * N / this.sr); for (let k = a; k <= b; k++) s += 10 ** (e[k] / 10); return 10 * Math.log10(s * 2 / N + 1e-13); }
  level(e) { const l = this.norm(e); for (let k = 0; k < K; k++) e[k] -= l; return e; }
  openness(e) {
    const b = (lo, hi) => { let s = 1e-13; for (let k = Math.round(lo * N / this.sr), z = Math.round(hi * N / this.sr); k <= z; k++) s += 10 ** (e[k] / 10); return 10 * Math.log10(s); };
    return b(550, 1300) - b(120, 450);
  }
  // Learn the speaker's own average voice; it is subtracted before the villager's is added.
  learn(e, lvl, f0, rate) {
    for (let k = 0; k < K; k++) this.mean[k] += (e[k] - lvl - this.mean[k]) * rate;
    this.openMean += (this.openness(e) - this.openMean) * rate;
    this.f0Mean *= (f0 / this.f0Mean) ** rate;
  }
  villager(k, mouth) { return mouth < 0.5 ? lerp(this.closed[k], this.mid[k], mouth * 2) : lerp(this.mid[k], this.open[k], mouth * 2 - 1); }
  // e: input envelope dB, lvl: its level. Returns level-0 villager envelope, sets this.mouth.
  morph(e, lvl, voiced, hum, out, sung) {
    const { mean, sr } = this;
    const mouth = this.mouth = lerp(1 / (1 + Math.exp(-(this.openness(e) - this.openMean) / 4)), sung, Math.min(1, 1.3 * hum));
    // Everybody ends up with the same (male, long) vocal tract.
    const warp = clamp((this.f0Mean / 125) ** lerp(0.12, 0.3, hum), 0.95, 1.3);
    const keep = 1 - hum ** 2.5, fric = 1 - voiced, top = Math.min(K - 1, Math.round(8000 * N / sr)), g = grunting(hum), dv = lerp(1.15, 1, hum);
    for (let k = 0; k < K; k++) {
      const p = Math.min(K - 1.001, k * warp), i = p | 0, t = p - i;
      const mine = e[i] + (e[i + 1] - e[i]) * t - lvl, avg = mean[i] + (mean[i + 1] - mean[i]) * t;
      const target = lerp(this.talk[k], g ? this.villager(k, mouth) : 0, g);
      let dev = clamp(mine - avg, -22, 22);
      if (k > top) dev *= Math.max(0, 1 - (k - top) / 200);
      out[k] = lerp(target + keep * dv * dev, mine + (this.talk[k] - this.mean[k]) * 0.5, fric * Math.min(1, 1.25 * keep));
    }
    return this.level(out);
  }
}

// --- Synthesis -------------------------------------------------------------
// The game pitches villagers by playing calls faster or slower, so mouth size moves with pitch
// (a baby villager is an adult at 1.5x). Stretch the envelope to match.
export function resize(env, semis, out) {
  const c = 2 ** (-semis / 12);
  for (let k = 0; k < K; k++) { const p = k * c, i = Math.min(K - 2, p | 0); out[k] = p >= K - 1 ? env[K - 1] : env[i] + (env[i + 1] - env[i]) * (p - i); }
  return out;
}

export class Synth {
  constructor(sr) {
    this.sr = sr; this.size = 1 << 14; this.buf = new Float64Array(this.size);
    this.next = 0; this.pos = 0; this.alt = 1; this.seed = 1234567;
    this.cr = new Float64Array(N); this.ci = new Float64Array(N); this.nr = new Float64Array(N); this.ni = new Float64Array(N);
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 2147483648 - 1; }
  // Add one glottal pulse at absolute time t (samples).
  // air: optional breathiness per bin (0..1); without it a typical one is used.
  pulse(t, period, env, gain, voiced, rasp, air) {
    const { cr, ci, nr, ni, sr, buf, size } = this, mask = size - 1, g = gain * LN_DB;
    // log magnitude -> minimum phase, via the cepstrum
    for (let k = 0; k < K; k++) { cr[k] = env[k] * LN_DB + g; if (k && k < HALF) cr[N - k] = cr[k]; }
    ci.fill(0); fft(cr, ci, true);
    for (let i = 1; i < HALF; i++) { cr[i] *= 2; cr[N - i] = 0; } ci.fill(0); fft(cr, ci, false);
    nr.fill(0); ni.fill(0);
    const L = Math.min(N >> 1, Math.round(period));
    let m = 0; for (let i = 0; i < L; i++) m += nr[i] = this.rnd() * 1.732;
    m /= L; for (let i = 0; i < L; i++) nr[i] -= m;
    fft(nr, ni, false);
    const whole = Math.floor(t), frac = t - whole, amp = Math.sqrt(period) * voiced;
    for (let k = 0; k <= HALF; k++) {
      const f = k * sr / N, mag = Math.exp(cr[k]), ph = ci[k] - 2 * Math.PI * k * frac / N;
      const breath = lerp(1, air ? air[k] : clamp(0.04 + rasp * 0.12 + (f - 2500) / 9000, 0.03, 0.7), voiced);
      const pr = amp * Math.sqrt(1 - Math.min(air ? 1 : 0.9, breath * breath * voiced)) + nr[k] * breath, pi = ni[k] * breath;
      const hp = f < 60 ? (f / 60) ** 2 : 1, a = mag * hp * Math.cos(ph), b = mag * hp * Math.sin(ph);
      const r = pr * a - pi * b, q = pr * b + pi * a;
      cr[k] = r; ci[k] = k % HALF ? q : 0; if (k % HALF) { cr[N - k] = r; ci[N - k] = -q; }
    }
    fft(cr, ci, true);
    const fade = 256;
    for (let i = 0; i < N; i++) buf[(whole + i) & mask] += cr[i] * (i > N - fade ? (N - i) / fade : 1);
  }
  // Place one slice of the real recording. x is a ring (or whole) buffer, c the centre to cut at,
  // half the half-width; corr is the change in tone to apply, in dB.
  slice(t, x, xmask, c, half, corr, gain) {
    const { cr, ci, nr, ni, buf, size } = this, mask = size - 1, whole = Math.floor(t);
    for (let k = 0; k < K; k++) { cr[k] = clamp(corr[k], -40, 30) * LN_DB; if (k && k < HALF) cr[N - k] = cr[k]; }
    ci.fill(0); fft(cr, ci, true); for (let i = 1; i < HALF; i++) { cr[i] *= 2; cr[N - i] = 0; } ci.fill(0); fft(cr, ci, false);
    nr.fill(0); ni.fill(0); const g = 10 ** (gain / 20), w = Math.min(HALF - 1, Math.round(half)); // centre sits at sample `half`
    for (let i = -w; i <= w; i++) nr[w + i] = (x[xmask ? (c + i) & xmask : c + i] || 0) * (0.5 + 0.5 * Math.cos(Math.PI * i / w)) * g;
    fft(nr, ni, false);
    for (let k = 0; k <= HALF; k++) { const m = Math.exp(cr[k]), a = m * Math.cos(ci[k]), b = m * Math.sin(ci[k]), r = nr[k] * a - ni[k] * b, q = nr[k] * b + ni[k] * a; cr[k] = r; ci[k] = k % HALF ? q : 0; if (k % HALF) { cr[N - k] = r; ci[N - k] = -q; } }
    fft(cr, ci, true);
    // starts `half` early; that is still in the future because output runs behind (see run)
    for (let i = 0; i < N; i++) buf[(whole - w + i) & mask] += cr[i] * (i > N - 256 ? (N - i) / 256 : 1);
  }
  // Nearest point to `want` that is in step with the previous slice, so pulses line up.
  align(x, xmask, want, T, lastUsable) {
    const at = (i) => x[xmask ? i & xmask : i] || 0, h = Math.round(T * 0.5); let c;
    if (this.prev == null || Math.abs(want - this.prev) > T * 6) { // start on the strongest point of a cycle
      let best = -1; c = want; for (let i = -h; i <= h; i++) { let e = 0; for (let j = -6; j <= 6; j += 3) e += at(want + i + j) ** 2; if (e > best) { best = e; c = want + i; } }
    } else {
      const guess = Math.round(this.prev + Math.round((want - this.prev) / T) * T), span = Math.round(T * 0.22), L = Math.round(T * 0.8), p = this.prev; let best = -Infinity; c = guess;
      for (let d = -span; d <= span; d += 2) { let q = 0, e = 1e-9; for (let j = -L; j <= L; j += 5) { const v = at(guess + d + j); q += v * at(p + j); e += v * v; } q = q / Math.sqrt(e) - 1e-3 * Math.abs(d) / span; if (q > best) { best = q; c = guess + d; } }
    }
    c = Math.min(c, Math.round(lastUsable - T)); return this.prev = c;
  }
  // Emit pulses up to time `end`; frame(t) describes the voice there.
  run(end, frame) {
    const { sr } = this;
    while (this.next < end + (this.lead || 0)) {
      const f = frame(this.next); let period = sr / f.f0, gain = f.gain;
      if (f.voiced > 0.4) { // vocal-fry style roughness: uneven alternate pulses
        this.alt = -this.alt;
        period *= 1 + this.rnd() * 0.012 * f.rasp + this.alt * 0.02 * f.rasp; gain += this.alt * 2.6 * f.rasp + this.rnd() * 1.5 * f.rasp;
      } else period = sr / 200;
      if (f.src) { // real speech
        const { x, mask, centre, period: T, end: usable } = f.src;
        if (f.voiced > 0.4) { if (gain > -75) this.slice(this.next, x, mask, this.align(x, mask, Math.round(centre), T, usable), T, f.env, gain - f.own + 10 * Math.log10(period / T)); }
        else { this.prev = null; if (gain > -75) this.slice(this.next, x, mask, Math.round(centre), period, f.env, gain - f.own); }
      } else { this.prev = null; if (gain > -75) this.pulse(this.next, period, f.env, gain, f.voiced, f.rasp, f.air); }
      this.next += period;
    }
  }
  read(out, off, n) { const m = this.size - 1; for (let i = 0; i < n; i++) { const p = this.pos++ & m; out[off + i] = this.buf[p]; this.buf[p] = 0; } }
}

// c: 1 = semitones, 2 = mouth, 3 = level
export function gestureAt(pts, x, c = 1) {
  if (x <= pts[0][0]) return pts[0][c];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
    const a = pts[i - 1], b = pts[i], t = (x - a[0]) / (b[0] - a[0]);
    return lerp(a[c], b[c], t);
  }
  return pts[pts.length - 1][c];
}

export function limit(x) { const a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.29 * Math.tanh((a - 0.7) / 0.29)); }

// Talking: your own melody, higher and exaggerated. Grunting: the call's melody.
export function tune(p, hum, own, droop, bend) {
  const g = grunting(hum), t = p.talk;
  return 2 ** lerp(Math.log2(t.pitch) + (clamp(own * t.melody, -9, 9) - droop * t.droop) / 12, Math.log2(p.basePitch) + (bend + own * 0.2) / 12, g);
}
const WORDLESS = 0.7; // above this much hrmm there are no words left to keep
export const DEFAULTS = { hum: 0.1, pitch: 0, rasp: 1, gain: 1 };

// --- Live ------------------------------------------------------------------
export const HOP = 256;
const SILENT = new Float64Array(HOP), RING = 1 << 14, LEAD = 720; // slices reach at most LEAD samples back from their centre
export class LiveEngine {
  constructor(sr, profile = PROFILE) {
    this.sr = sr; this.p = profile; this.params = { ...DEFAULTS };
    this.an = new Analyzer(sr); this.mo = new Morpher(sr, profile); this.syn = new Synth(sr); this.syn.lead = LEAD; this.syn.next = LEAD;
    this.ring = new Float64Array(RING); this.heard = 0; this.hist = new Float64Array(N); this.block = new Float64Array(HOP); this.played = new Float64Array(HOP); this.fill = 0;
    this.raw = new Float64Array(K); this.env = new Float64Array(K); this.big = new Float64Array(K); this.first = true;
    this.voiced = 0; this.on = false; this.hold = 0; this.gain = -100; this.f0 = profile.basePitch; this.period = sr / 140; this.tune = 0; this.droop = 0; this.duck = 0; this.hiss = 0;
    this.floor = -65; this.loud = -28; this.dip = -100; this.gi = 0; this.gt = 9; this.level = 0; this.mouth = 0; this.greet = -1; this.echo = null;
  }
  get latency() { return HALF + HOP + LEAD; }
  // Learn the room: he says hello first, and we listen to how it comes back.
  start(cancelEcho) { if (cancelEcho) { this.echo = new EchoCanceller(); this.greet = 0; } }
  // Greeting: two hums with a breathy hiss underneath, which shows the canceller every frequency.
  hello() {
    if (this.grunts) { // real ones, and silence from the synthesiser
      const G = this.grunts, t = this.greet, dt = HOP / this.sr, at = [0, 0.62], q = this.params.pitch; at.forEach((a, i) => { if (t <= a && t + dt > a) G.start(1.2, q, i ? 0 : 7); });
      this.greet += dt; this.level = this.mouth = G.level; this.f0 = G.f0 || 180; this.out = { f0: 100, env: this.env, gain: -100, voiced: 0, rasp: 0 }; if (t > 1.65) { this.greet = -1; this.first = true; } return;
    }
    const { p, params: q, mo } = this, dt = HOP / this.sr, seq = [p.gestures[0], p.gestures[1]]; let t = this.greet; this.greet += dt;
    for (const g of seq) { if (t < g.dur) { const u = t / g.dur, m = gestureAt(g.pts, u, 2); for (let k = 0; k < K; k++) mo.tmp[k] = mo.villager(k, m); resize(mo.tmp, q.pitch, this.env);
      this.f0 = p.basePitch * 2 ** ((q.pitch + gestureAt(g.pts, u)) / 12); this.level = 0.7; this.mouth = m; return this.out = { f0: this.f0, env: this.env, gain: -17 + gestureAt(g.pts, u, 3) * 0.6, voiced: 0.85, rasp: p.growl * q.rasp }; } t -= g.dur + 0.06; }
    this.level = 0; this.out = { f0: 100, env: this.env, gain: -100, voiced: 0, rasp: 0 };
    if (t > 0.45) { this.greet = -1; this.first = true; }
  }
  // Real grunts (js/grunts.js) replace the synthetic ones when they are there.
  useGrunts(g) { this.grunts = g; }
  listen(block) { if (this.grunts && this.greet < 0) { this.grunts.duck = 10 ** (this.duck / 20); this.grunts.hear(block, HOP, this.latency - HOP, this.hum ?? 0, this.params.pitch); } }
  breath() { const e = clamp(this.greet * 8, 0, 1) * clamp((1.75 - this.greet) * 5, 0, 1); return e ? e * 0.045 * this.syn.rnd() : 0; }
  frame() {
    if (this.greet >= 0) return this.hello();
    const { an, mo, p, params: q, hist } = this, dt = HOP / this.sr;
    const [f, per] = an.pitch(hist), lvl = an.envelope(hist, per > 0.5 ? f : 160, this.raw);
    // background noise floor: falls fast, rises slowly
    this.floor = clamp(lvl < this.floor ? lerp(this.floor, lvl, 0.2) : this.floor + (per < 0.6 ? 12 : 0.7) * dt, -85, -38);
    const echo = this.echo ? 10 * Math.log10(this.echo.echo + 1e-12) + 7 : -120;
    const active = lvl > this.floor + 8 && lvl > -62 && lvl > echo; this.hold = active ? 0.12 : this.hold - dt;
    this.listen(active ? this.block : SILENT); this.on = active && per > (this.on ? 0.5 : 0.65); const v = this.on ? 1 : 0;
    this.voiced += (v - this.voiced) * 0.6;
    if (v) this.period += (this.sr / f - this.period) * (Math.abs(Math.log2(this.period * f / this.sr)) > 0.3 ? 1 : 0.6);
    if (v && per > 0.8) mo.learn(this.raw, lvl, f, Math.max(dt / 4, 1 / (30 + mo.heard++)));
    if (v) this.loud += (Math.max(lvl, -46) - this.loud) * dt * (lvl > this.loud ? 4 : 0.5);
    // new syllable = loudness climbs out of a dip
    this.dip = Math.min(this.dip + 40 * dt, lvl); this.gt += dt;
    if (active && lvl > this.dip + 7 && this.gt > 0.28) { this.dip = lvl; this.gt = 0; this.gi = (this.gi + 1 + (Math.random() * (p.gestures.length - 1) | 0)) % p.gestures.length; }
    const g = p.gestures[this.gi], u = this.gt / g.dur, bend = gestureAt(g.pts, u);
    if (v) this.tune += (clamp(12 * Math.log2(f / mo.f0Mean), -8, 8) - this.tune) * 0.45;
    // the voice sinks as a phrase dies away
    const fading = clamp((this.loud - lvl - 8) / 14, 0, 1); this.droop += (fading - this.droop) * 0.12;
    const f0 = tune(p, q.hum, this.tune, this.droop, bend) * 2 ** (q.pitch / 12);
    this.f0 += (f0 - this.f0) * 0.4; 
    mo.morph(this.raw, lvl, this.voiced, q.hum, mo.tmp, gestureAt(g.pts, u, 2)); resize(mo.tmp, q.pitch, this.big); this.mouth = mo.mouth;
    const words = q.hum < WORDLESS, ease = this.first || this.gain < -60 || words !== this.words ? 1 : 0.7; this.words = words; this.first = false;
    for (let k = 0; k < K; k++) this.env[k] += (this.big[k] - (words ? this.raw[k] - lvl : 0) - this.env[k]) * ease;
    const rel = clamp(lvl - this.loud, -40, 8), quiet = 1 - this.voiced;
    const want = this.hold > 0 ? -18 + rel * (words ? 0.9 : 0.75) - quiet * 17 * q.hum ** 2 + gestureAt(g.pts, u, 3) * 0.3 * q.hum : -100;
    this.gain = want > this.gain ? lerp(Math.max(this.gain, -60), want, 0.8) : Math.max(want, this.gain - lerp(700, 260, q.hum) * dt);
    this.level = clamp((this.gain + 55) / 40, 0, 1);
    // Loud speakers: play softer, so what comes back stays well under your own voice.
    const duck = this.echo ? clamp(this.loud - 14 - (this.echo.loop - 18), -16, 0) : 0; this.duck += (duck - this.duck) * 0.02;
    this.out = { f0: this.f0, env: this.env, gain: this.gain + this.duck, own: lvl, voiced: this.voiced, rasp: p.growl * q.rasp * (words ? 0.35 : 1), src: words ? { x: this.ring, mask: RING - 1, period: this.period, end: this.heard } : null };
  }
  process(inp, out) {
    const n = inp.length, { hist, syn, ring, block, played } = this; let i = 0;
    while (i < n) {
      const m = Math.min(n - i, HOP - this.fill); syn.read(out, i, m); this.grunts?.mix(out, i, m);
      for (let j = 0; j < m; j++) { block[this.fill + j] = inp[i + j] || 0; played[this.fill + j] = out[i + j] = limit((out[i + j] + (this.greet >= 0 ? this.breath() : 0)) * this.params.gain); }
      this.fill += m; i += m;
      if (this.fill === HOP) {
        this.fill = 0; this.echo?.run(block, played, this.greet >= 0);
        hist.copyWithin(0, HOP); hist.set(block, N - HOP); for (let j = 0; j < HOP; j++) ring[this.heard++ & (RING - 1)] = block[j];
        this.frame(); this.sing();
      }
    }
  }
  sing() {
    // a slice for output time t is cut around t - latency
    this.syn.run(this.syn.pos + HOP, (t) => { if (this.out.src) this.out.src.centre = t - LEAD - HALF - HOP; return this.out; });
  }
}

// --- Studio (sees the whole recording) --------------------------------------
export function median(a, i, r) { const w = []; for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) w.push(a[j]); w.sort((x, y) => x - y); return w[w.length >> 1]; }
const quantile = (a, q) => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };

export function renderStudio(input, sr, opts = {}, onProgress = () => {}, profile = PROFILE) {
  const q = { ...DEFAULTS, drawl: 1.1, chatter: true, ...opts };
  const an = new Analyzer(sr), mo = new Morpher(sr, profile), syn = new Synth(sr);
  const F = Math.max(1, Math.ceil(input.length / HOP)), x = new Float64Array(N), dt = HOP / sr;
  const load = (i) => { const c = i * HOP - HALF; for (let j = 0; j < N; j++) x[j] = input[c + j] || 0; };
  let f0 = new Float64Array(F), per = new Float64Array(F), lvl = new Float64Array(F);
  for (let i = 0; i < F; i++) { load(i); [f0[i], per[i]] = an.pitch(x); if (i % 200 === 0) onProgress(0.3 * i / F); }
  // clean pitch track: fold octave slips to the local median
  const sure = []; for (let i = 0; i < F; i++) if (per[i] > 0.85) sure.push(f0[i]);
  const centre = sure.length ? quantile(sure, 0.5) : 140;
  for (let i = 0; i < F; i++) { if (f0[i] > centre * 1.9) f0[i] /= 2; else if (f0[i] < centre / 1.9) f0[i] *= 2; }
  const smooth = f0.map((_, i) => median(f0, i, 4));
  const envs = [], own = [], words = q.hum < WORDLESS;
  for (let i = 0; i < F; i++) { load(i); const e = new Float32Array(K); lvl[i] = an.envelope(x, per[i] > 0.5 ? smooth[i] : 160, e); envs.push(e); if (words) own.push(e.slice()); if (i % 200 === 0) onProgress(0.3 + 0.2 * i / F); }
  // noise floor: subtract the quietest frames' spectrum
  const loud = quantile(lvl, 0.95), quiet = quantile(lvl, 0.05), gate = Math.max(-68, loud - 36, Math.min(quiet + 8, loud - 28));
  const hush = envs.filter((_, i) => lvl[i] <= quiet + 2);
  if (quiet < loud - 20 && hush.length) {
    const noise = new Float64Array(K); for (const e of hush) for (let k = 0; k < K; k++) noise[k] += 10 ** (e[k] / 10) / hush.length;
    for (const e of envs) for (let k = 0; k < K; k++) { const pw = 10 ** (e[k] / 10); e[k] = 10 * Math.log10(Math.max(pw * 0.15, pw - 0.8 * noise[k]) + 1e-13); }
  }
  // who is speaking: exact averages
  const vo = new Float64Array(F), on = new Uint8Array(F); let n = 0;
  for (let i = 0; i < F; i++) { on[i] = lvl[i] > gate ? 1 : 0; vo[i] = on[i] && median(per, i, 2) > 0.62 ? 1 : 0; }
  for (let i = 0; i < F; i++) if (vo[i] && lvl[i] > loud - 25) { mo.learn(envs[i], lvl[i], smooth[i], 1 / ++n); }
  const sv = vo.map((_, i) => { let s = 0; for (let j = -2; j <= 2; j++) s += vo[clamp(i + j, 0, F - 1)]; return s / 5; });
  const sl = lvl.map((_, i) => { let s = 0, w = 0; for (let j = -5; j <= 5; j++) if (i + j >= 0 && i + j < F) { const g = 6 - Math.abs(j); s += lvl[i + j] * g; w += g; } return s / w; });

  const near = on.map((_, i) => { for (let j = -20; j <= 20; j++) if (on[i + j]) return 1; return 0; });

  // syllables: split where loudness dips by 4 dB or more
  const syl = []; let a = -1, peak = -200, low = 200, lowAt = 0;
  const close = (b) => { if (a >= 0 && b - a > 0.05 / dt) syl.push({ a, b }); a = -1; };
  let off = 0;
  for (let i = 0; i < F; i++) {
    if (!on[i]) { if (++off > 0.12 / dt || i === F - 1) close(i - off + 1); continue; }
    off = 0;
    if (a < 0) { a = i; peak = sl[i]; low = 200; }
    if (sl[i] > peak && low === 200) peak = sl[i];
    if (sl[i] < peak - 4 && sl[i] < low) { low = sl[i]; lowAt = i; }
    if (low < 200 && sl[i] > low + 4 && i - a > 0.16 / dt) { close(lowAt); a = lowAt; peak = sl[i]; low = 200; }
  }
  close(F);

  // timeline: villagers drawl, hold the last hum of a phrase, and grunt in the gaps
  const G = profile.gestures, T = []; // output frames
  const warpEnv = new Float64Array(K); 
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const frameOut = (src, st, gain, voiced, sung) => {
    const i = clamp(Math.round(src), 0, F - 1); mo.morph(envs[i], lvl[i], sv[i], q.hum, warpEnv, sung);
    const e = resize(warpEnv, q.pitch, new Float32Array(K)); if (words) for (let k = 0; k < K; k++) e[k] -= own[i][k] - lvl[i];
    T.push({ env: e, st, gain, voiced, rasp: 1, mouth: mo.mouth, src: words ? src : null, own: lvl[i], sized: true });
  };
  const silence = (count) => { for (let i = 0; i < count; i++) T.push({ env: T.length ? T[T.length - 1].env : new Float32Array(K).fill(-100), st: 0, gain: -100, voiced: 0, rasp: 0 }); };
  // breathy "h" that leads into a call
  const breath = (sec, mouth, gain) => {
    const e = new Float32Array(K), len = Math.round(sec / dt); for (let k = 0; k < K; k++) e[k] = mo.villager(k, mouth);
    for (let i = 0; i < len; i++) T.push({ env: e, st: T.length ? T[T.length - 1].st : 0, gain: gain + 12 * (i / len - 1), voiced: 0, rasp: 0 });
  };
  const grunt = () => { // a whole wordless "hrrm"
    const g = G[Math.floor(rnd() * 3)], len = Math.round(g.dur / dt);
    breath(g.breath || 0.05, 0.8, -30);
    for (let i = 0; i < len; i++) {
      const u = i / len, e = new Float32Array(K), m = gestureAt(g.pts, u, 2);
      for (let k = 0; k < K; k++) e[k] = mo.villager(k, m);
      T.push({ env: e, st: gestureAt(g.pts, u), gain: -21 + gestureAt(g.pts, u, 3), voiced: 1, rasp: 1, mouth: m });
    }
  };
  // One call spans one to three syllables, as long as a real one lasts.
  const calls = []; for (const s of syl) {
    const c = calls[calls.length - 1];
    if (c && (s.a - c.a) * dt < 0.3 && (s.b - c.a) * dt < 0.75 && s.a - c.b < 0.06 / dt) c.b = s.b; else calls.push({ a: s.a, b: s.b });
  }
  // Pick the call whose tune and length best match how it was actually said.
  let used = -1;
  const pick = (c) => {
    const at = (u) => 12 * Math.log2(smooth[clamp(Math.round(lerp(c.a, c.b, u)), 0, F - 1)] / mo.f0Mean);
    const start = (at(0.15) + at(0.3)) / 2, end = (at(0.7) + at(0.85)) / 2, sec = (c.b - c.a) * dt; let best = 1e9, bi = 0;
    G.forEach((g, i) => {
      const gs = gestureAt(g.pts, 0.2), ge = gestureAt(g.pts, 0.8), gm = (gs + ge) / 2 - 5;
      const cost = Math.abs(clamp((end - start) * 2 - 3, -14, 10) - (ge - gs)) + 0.5 * Math.abs((start + end) / 2 - gm) + 6 * Math.abs(Math.log(sec / g.dur)) + (i === used ? 6 : 0) + rnd() * 3;
      if (cost < best) { best = cost; bi = i; }
    });
    used = bi; return G[bi];
  };
  let cursor = 0;
  calls.forEach((s, si) => {
    const nextGap = si + 1 < calls.length ? (calls[si + 1].a - s.b) * dt : 9, last = nextGap > 0.18;
    const gap = s.a - cursor;
    if (gap > 0) {
      const need = 0.95;
      if (q.chatter && si && gap * dt > need) { silence(Math.round(0.2 / dt)); const n0 = T.length; grunt(); silence(Math.max(Math.round(0.15 / dt), gap - Math.round(0.2 / dt) - (T.length - n0))); }
      else silence(gap);
    }
    const len = s.b - s.a, stretch = q.drawl * (last ? 1 + (q.drawl - 1) : 1), M = Math.round(len * stretch);
    const g = pick(s); s.end = 12 * Math.log2(median(smooth, clamp(Math.round(s.b - 0.06 / dt), 0, F - 1), 6) / mo.f0Mean);
    if (q.hum > 0.45 && (gap * dt > 0.15 || !si)) { const n = Math.min(Math.round(0.07 / dt), T.length); T.length -= n; breath(0.07, 0.8, -31); }
    for (let i = 0; i < M; i++) {
      const src = s.a + i * len / M, j = clamp(Math.round(src), 0, F - 1);
      const own = clamp(12 * Math.log2(smooth[j] / mo.f0Mean), -8, 8), left = (M - i) * dt, asks = s.end > 2.5;
      const droop = last && !asks ? clamp(1 - left / 0.38, 0, 1) ** 1.3 : 0;
      const voiced = words ? sv[j] : lerp(sv[j], Math.max(sv[j], 0.85), q.hum * q.hum);
      const gain = !near[j] ? -60 : -19 + clamp(lvl[j] - loud, -30, 6) * (words ? 0.9 : 0.7) + 3 - (1 - sv[j]) * 16 * q.hum ** 2 + gestureAt(g.pts, i / M, 3) * 0.6 * q.hum;
      frameOut(src, 12 * Math.log2(tune(profile, q.hum, own, droop, gestureAt(g.pts, i / M)) / profile.basePitch), gain, voiced, gestureAt(g.pts, i / M, 2));
    }
    cursor = s.b;
  });
  silence(Math.round(0.25 / dt));

  if (q.pitch) { const seen = new Map(); for (const t of T) { if (t.sized) continue; if (!seen.has(t.env)) seen.set(t.env, resize(t.env, q.pitch, new Float32Array(K))); t.env = seen.get(t.env); } }

  // smooth parameters over time, then sing it
  const st = Float64Array.from(T, (t) => t.st), gn = Float64Array.from(T, (t) => t.gain), W = 4;
  T.forEach((t, i) => {
    let s = 0, w = 0, g = 0, gw = 0;
    for (let j = -W; j <= W; j++) { const o = T[i + j]; if (!o) continue; const c = W + 1 - Math.abs(j); if (o.gain > -90) { s += st[i + j] * c; w += c; } if (Math.abs(j) < 3) { g += 10 ** (gn[i + j] / 20) * (3 - Math.abs(j)); gw += 3 - Math.abs(j); } }
    t.f0 = profile.basePitch * 2 ** ((q.pitch + (w ? s / w : 0)) / 12); t.gain = 20 * Math.log10(g / gw + 1e-6);
    t.rasp *= profile.growl * q.rasp * (t.src != null ? 0.35 : 1);
  });
  const total = T.length * HOP, out = new Float32Array(total), mix = new Float64Array(K);
  syn.lead = 1024;
  for (let p = 0; p < total; p += HOP) {
    const end = p + HOP;
    syn.run(end, (t) => {
      const u = t / HOP, i = Math.min(T.length - 1, u | 0), A = T[i], B = T[Math.min(T.length - 1, i + 1)], c = u - i;
      const real = A.src != null, same = real === (B.src != null);
      for (let k = 0; k < K; k++) mix[k] = same ? A.env[k] + (B.env[k] - A.env[k]) * c : A.env[k];
      const s = real ? A.src + (same && B.src - A.src < 3 && B.src >= A.src ? (B.src - A.src) * c : 0) : 0, i0 = clamp(Math.round(s), 0, F - 1);
      return { src: real ? { x: input, mask: 0, centre: s * HOP, period: sr / smooth[i0], end: input.length + N } : null, own: real && same ? lerp(A.own, B.own, c) : A.own, env: mix, f0: lerp(A.f0, B.f0, c), gain: lerp(A.gain, B.gain, c), voiced: lerp(A.voiced, B.voiced, c), rasp: lerp(A.rasp, B.rasp, c) };
    });
    syn.read(out, p, HOP); if ((p / HOP) % 100 === 0) onProgress(0.5 + 0.5 * p / total);
  }
  let pk = 1e-6; for (const v of out) pk = Math.max(pk, Math.abs(v));
  for (let i = 0; i < total; i++) out[i] *= 0.89 / pk;
  onProgress(1);
  const track = { step: HOP / sr, f0: Float32Array.from(T, (t) => t.f0), level: Float32Array.from(T, (t) => clamp((t.gain + 50) / 38, 0, 1)), mouth: Float32Array.from(T, (t) => t.mouth || 0) };
  return { audio: out, calls: calls.length, track };
}

export function encodeWav(x, sr) {
  const v = new DataView(new ArrayBuffer(44 + x.length * 2)), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.round(clamp(x[i], -1, 1) * 32767), true);
  return v.buffer;
}
