// The villager network at work: live (AiEngine) and on whole recordings (renderAi).
import { PROFILE } from './profile.js';
import { LiveEngine, Morpher, Synth, HOP, K, N, clamp, lerp, tune, resize, grunting, gestureAt, median, DEFAULTS } from './engine.js';
import { Voice, Upsampler, LOOK, BEHIND, RATE as VRATE } from './voice.js';
import { Ears, VillagerNet, Downsampler, RATE, STEP, BANDS, BAND_HZ } from './net.js';

// The network's own voice: the newsreader's pitch (Hz, as in Studio), and small tone corrections (Hz, dB) measured against him.
const NEWS = { ...PROFILE, talk: { ...PROFILE.talk, pitch: 292 } }, FIX = [[0, 0], [250, 0], [317, -1], [400, -3], [504, -2], [635, 0], [1600, 1], [2540, 1], [4032, 0], [5080, 1], [6400, 3], [24000, 3]];
const LOUD = 1, QUIET = -4; // output gain, and the softest speech level the network knows
const WIN = 512, dB = (p) => 10 * Math.log10(p + 1e-13);

// 80 bands -> the synthesiser's bins, for any sample rate
class Spread {
  constructor(sr) {
    this.i = new Uint8Array(K); this.t = new Float64Array(K); this.cut = new Float64Array(K); this.gain = 10 * Math.log10(sr / 24000);
    for (let k = 0, j = 0; k < K; k++) { const f = k * sr / N; while (j < BANDS - 2 && f > BAND_HZ[j + 1]) j++; this.i[k] = j; this.t[k] = clamp((f - BAND_HZ[j]) / (BAND_HZ[j + 1] - BAND_HZ[j]), 0, 1); let q = 0; while (q < FIX.length - 2 && f > FIX[q + 1][0]) q++; const [[a, u], [b, v]] = [FIX[q], FIX[q + 1]]; this.cut[k] = Math.max(0, f - 11800) / 1000 * 5 - lerp(u, v, clamp((f - a) / (b - a), 0, 1)); }
  }
  tone(b, out) { for (let k = 0; k < K; k++) { const i = this.i[k]; out[k] = b[i] + (b[i + 1] - b[i]) * this.t[k] - this.cut[k] + this.gain; } return out; }
  air(b, out) { for (let k = 0; k < K; k++) { const i = this.i[k]; out[k] = 10 ** ((b[i] + (b[i + 1] - b[i]) * this.t[k]) / 10); } return out; }
}

// Turns one step of network output into what the synthesiser needs, mixing in wordless calls when asked.
class Actor {
  constructor(sr, model, profile) { this.net = new VillagerNet(model); this.spread = new Spread(sr); this.mo = new Morpher(sr, profile); this.p = profile; this.raw = new Float64Array(K); }
  step(feat, f0, voiced, call, q) { // f0: his pitch before the pitch slider; call: { mouth, level } of the current grunt
    this.net.paint(feat, f0, voiced); const g = grunting(q.hum), env = this.spread.tone(this.net.tone, this.raw), lvl = this.level = this.mo.norm(env);
    this.mouth = lerp(1 / (1 + Math.exp(-(this.mo.openness(env) + 3) / 4)), call.mouth, g);
    if (g) for (let k = 0; k < K; k++) env[k] = lerp(env[k], this.mo.villager(k, call.mouth) + lvl + call.level * 0.4, g);
    return { env: resize(env, q.pitch, new Float32Array(K)), air: resize(this.spread.air(this.net.air, this.raw), q.pitch, new Float32Array(K)), f0: f0 * 2 ** (q.pitch / 12), voiced: voiced ? 1 : 0, level: clamp((lvl + 62) / 42, 0, 1), mouth: this.mouth, rasp: this.p.growl * q.rasp * lerp(0.2, 1, g) };
  }
}
const MIX = { env: new Float64Array(K), air: new Float64Array(K) };
function between(a, b, c, gain) { // blend two steps
  const same = a.voiced === b.voiced, u = same ? c : c < 0.5 ? 0 : 1, { env, air } = MIX;
  for (let k = 0; k < K; k++) { env[k] = a.env[k] + (b.env[k] - a.env[k]) * c; air[k] = a.air[k] + (b.air[k] - a.air[k]) * u; }
  return { env, air, f0: same && a.voiced ? a.f0 * (b.f0 / a.f0) ** c : u ? b.f0 : a.f0, voiced: u ? b.voiced : a.voiced, rasp: a.rasp, gain };
}

export class AiEngine extends LiveEngine {
  constructor(sr, model, profile = NEWS) {
    super(sr, profile); this.syn = new Synth(sr); this.actor = new Actor(sr, model, profile); this.ears = new Ears(); this.down = new Downsampler(sr); this.r = sr / RATE;
    this.x = new Float64Array(4096); this.n = 0; this.i = 0; this.look = new Float64Array(WIN); this.q = []; this.mean = 0; this.known = 0; this.v = false; this.own = 0; this.high = -90; this.mute = 0; this.hush = new Float64Array(HOP);
    this.delay = Math.ceil((this.actor.net.look * STEP + WIN / 2 + STEP) * this.r + this.down.half + HOP + 2);
  }
  get latency() { return this.delay + HOP; }
  frame() {
    const { x, look, block } = this; let input = block;
    if (this.greet >= 0) { this.hello(); input = this.hush; }
    else if (this.echo) { // what is left of his own voice must not count as yours
      let e = 0; for (const v of block) e += v * v; const now = dB(e / HOP); if (now < dB(this.echo.echo) + 5) this.mute += (1 - this.mute) * 0.3; else this.mute *= 0.4;
      if (now > this.loud - 12 && now > -55) this.loud += (now - this.loud) * 0.02;
      const duck = clamp(this.loud - 14 - (this.echo.loop - 18), -16, 0); this.duck += (duck - this.duck) * 0.02;
      if (this.mute > 0.02) { const g = 1 - this.mute; input = this.hush; for (let j = 0; j < HOP; j++) input[j] = block[j] * g; }
    }
    this.listen(input); this.down.push(input, (s) => { x[this.n++ & 4095] = s; });
    if (input === this.hush) this.hush.fill(0);
    while (this.n >= this.i * STEP + WIN / 2) { const a = this.i * STEP - WIN / 2; for (let j = 0; j < WIN; j++) look[j] = a + j < 0 ? 0 : x[(a + j) & 4095]; this.think(this.ears.hear(look)); this.i++; }
  }
  think(feat) {
    const { p, params: q, actor } = this, dt = STEP / RATE, [f, pv] = actor.net.pitch(feat); this.v = pv > (this.v ? 0.4 : 0.55);
    if (this.v) { const l = Math.log2(f); if (pv > 0.8) { this.known++; this.mean += (l - this.mean) * Math.max(1 / this.known, 0.0025); } this.own += (clamp(12 * (l - (this.mean || l)), -9, 9) - this.own) * (this.was ? 0.7 : 1); }
    this.was = this.v;
    // a new call starts when loudness climbs out of a dip
    const lvl = actor.level ?? -90; this.dip = Math.min(this.dip + 40 * dt, lvl); this.gt += dt; this.high = Math.max(lvl, this.high - 6 * dt);
    if (lvl > -50 && lvl > this.dip + 7 && this.gt > 0.28) { this.dip = lvl; this.gt = 0; this.gi = (this.gi + 1 + (Math.random() * (p.gestures.length - 1) | 0)) % p.gestures.length; }
    this.droop += (clamp((this.high - lvl - 10) / 16, 0, 1) - this.droop) * 0.1;
    const c = p.gestures[this.gi], u = this.gt / c.dur, hz = tune(p, q.hum, this.own, this.droop * 0.7, gestureAt(c.pts, u));
    const s = actor.step(feat, hz, this.v, { mouth: gestureAt(c.pts, u, 2), level: gestureAt(c.pts, u, 3) }, q);
    s.at = (this.i - actor.net.look) * STEP * this.r + this.delay; this.q.push(s); if (this.q.length > 40) this.q.shift();
    if (this.greet < 0) { this.level = s.level; this.mouth = s.mouth; this.f0 = s.f0; }
  }
  sing() {
    const { q } = this;
    this.syn.run(this.syn.pos + HOP, (t) => {
      if (this.greet >= 0) return this.out;
      while (q.length > 2 && q[1].at <= t) q.shift();
      if (q.length < 2) return { env: MIX.env, f0: 200, voiced: 0, rasp: 0, gain: -100 };
      return between(q[0], q[1], clamp((t - q[0].at) / (q[1].at - q[0].at), 0, 1), this.duck);
    });
  }
}

// The current Instant voice: the same ears and melody, but the sound itself comes from js/voice.js. It hears 80 ms ahead.
export class NewsEngine extends AiEngine {
  constructor(sr, model, voice) {
    super(sr, model); const { rnd } = this.syn; this.voice = new Voice(voice); this.up = new Upsampler(sr); this.delay = Math.ceil(0.1135 * sr) + this.down.half + 2 * HOP + 8;
    const ring = new Float32Array(1 << 15), m = ring.length - 1; this.ring = ring; this.w = this.delay - Math.round((LOOK * 0.01 + BEHIND / VRATE) * sr); // where the first sample belongs
    this.syn = { seed: 5, rnd, pos: 0, read(out, off, n) { for (let i = 0; i < n; i++) { const p = this.pos++ & m; out[off + i] = ring[p]; ring[p] = 0; } } };
    this.f = new Float64Array(16); this.y = new Uint8Array(16); this.l = new Float64Array(16).fill(-90); this.t = 0; this.peak = -30; this.mel = new Float32Array(64); this.heardVoice = 0;
  }
  think(feat) { // t: this step; its pitch is known 3 steps late, and we sing step t - LOOK, so there is time to clean it up
    const { params: q, f, y, l, mel } = this, t = this.t++, L = this.actor.net.look, at = (i) => (i + 1600) & 15; let e = 0;
    for (let i = 0; i < 64; i++) e += 10 ** (feat[i] * 1.5 - 2.5); l[at(t)] = 10 * Math.log10(e); const [hz, pv] = this.actor.net.pitch(feat); f[at(t - L)] = Math.log2(hz); this.v = pv > (this.v ? 0.4 : 0.55); y[at(t - L)] = this.v ? 1 : 0;
    if (this.v && pv > 0.8) { this.known++; this.mean += (Math.log2(hz) - this.mean) * Math.max(1 / this.known, 0.0025); this.peak += (l[at(t - L)] - this.peak) * Math.max(1 / this.known, 0.01); }
    const m = t - LOOK, near = []; let votes = 0; for (let i = m - 2; i <= m + 2; i++) if (y[at(i)]) { votes++; near.push(f[at(i)]); } near.sort((a, b) => a - b); const on = votes > 2;
    if (on) { const own = clamp(12 * (near[near.length >> 1] - (this.mean || near[0])), -9, 9); this.own += (own - this.own) * (this.was ? 0.7 : 1); } this.was = on;
    const lvl = l[at(m)]; this.high = Math.max(lvl, this.high - 0.06); this.droop += (clamp((this.high - lvl - 10) / 16, 0, 1) - this.droop) * 0.1;
    const lift = this.known > 20 ? clamp(QUIET - this.peak, 0, 18) / 15 : 0; for (let i = 0; i < 64; i++) mel[i] = feat[i] + lift; // very soft microphones
    const target = tune(this.p, 0, this.own, this.droop * 0.7, 0), out = this.voice.step(mel, on ? target : 0, q.pitch, q.rasp), g = LOUD * 10 ** (this.duck / 20); let s2 = 0; for (const v of out) s2 += v * v;
    this.up.push(out, (s) => { this.ring[this.w++ & 32767] = s * g; });
    if (this.greet < 0) { this.level = clamp(Math.sqrt(s2 / out.length) * LOUD * 6, 0, 1); this.mouth = this.level * 0.9; this.f0 = target * 2 ** (q.pitch / 12); }
  }
  sing() {}
}

export function renderAi(input, sr, model, opts = {}, onProgress = () => {}, profile = NEWS) {
  const q = { ...DEFAULTS, drawl: 1, chatter: false, ...opts }, actor = new Actor(sr, model, profile), { net } = actor, L = net.look, ears = new Ears(), down = new Downsampler(sr), x = [];
  for (let i = 0; i < input.length + sr * 0.05; i += 1024) { const c = new Float64Array(1024); for (let j = 0; j < 1024; j++) c[j] = input[i + j] || 0; down.push(c, (s) => x.push(s)); }
  const F = Math.ceil(input.length / sr * RATE / STEP) + 1, feats = [], w = new Float64Array(WIN), zero = () => { w.fill(0); return ears.hear(w).slice(); };
  for (let i = 0; i < F + L; i++) { const a = i * STEP - WIN / 2; for (let j = 0; j < WIN; j++) w[j] = x[a + j] || 0; feats.push(ears.hear(w).slice()); }
  // first pass: the whole melody
  const f0 = new Float64Array(F), pv = new Float64Array(F);
  for (let i = 0; i < 20; i++) net.pitch(zero());
  for (let i = 0; i < F + L; i++) { const [f, v] = net.pitch(feats[i]); if (i >= L) { f0[i - L] = Math.log2(f); pv[i - L] = v; } if (i % 200 === 0) onProgress(0.25 * i / F); }
  const voiced = pv.map((_, i) => (median(pv, i, 1) > 0.5 ? 1 : 0)), sure = [...f0].filter((_, i) => pv[i] > 0.8).sort((a, b) => a - b), mean = sure.length ? sure[sure.length >> 1] : 7;
  const own = f0.map((_, i) => { const l = []; for (let j = Math.max(0, i - 2); j <= Math.min(F - 1, i + 2); j++) if (voiced[j]) l.push(f0[j]); l.sort((a, b) => a - b); return l.length ? clamp(12 * (l[l.length >> 1] - mean), -9, 9) : 0; });
  // phrases end where at least 0.25 s of silence follows
  const droop = new Float64Array(F); let last = -1;
  const settle = (e) => { const rising = own[e] > 2.5; if (!rising) for (let j = Math.max(0, e - 34); j <= e; j++) droop[j] = clamp(1 - (e - j) / 34, 0, 1) ** 1.3 * 0.8; };
  for (let i = 0; i < F; i++) if (voiced[i]) { if (last >= 0 && i - last > 25) settle(last); last = i; } if (last >= 0) settle(last);
  // second pass: the voice
  const G = profile.gestures, steps = []; let gi = 0, gt = 9, dip = -90, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 40; i++) net.paint(zero(), 225, false);
  for (let i = 0; i < F + L; i++) {
    const j = Math.max(0, i - L), c = G[gi], u = gt / c.dur; gt += 0.01;
    const s = actor.step(feats[i], tune(profile, q.hum, own[j], droop[j], gestureAt(c.pts, u)), i >= L && voiced[j], { mouth: gestureAt(c.pts, u, 2), level: gestureAt(c.pts, u, 3) }, q);
    dip = Math.min(dip + 0.4, actor.level); if (actor.level > -50 && actor.level > dip + 7 && gt > 0.3) { dip = actor.level; gt = 0; gi = (gi + 1 + Math.floor(rnd() * (G.length - 1))) % G.length; }
    if (i >= L) { s.lvl = actor.level; steps.push(s); } if (i % 100 === 0) onProgress(0.25 + 0.45 * i / F);
  }
  // timeline: optional drawl, and optional grunts in long pauses
  let line = steps; if (q.chatter) {
    line = []; let quiet = 0; const full = steps.reduce((m, s) => Math.max(m, s.lvl), -90);
    steps.forEach((s, i) => { line.push(s); quiet = s.lvl < full - 32 ? quiet + 1 : 0; if (quiet === 45 && i < steps.length - 60 && i > 60) { const c = G[Math.floor(rnd() * 3)], n = Math.round(c.dur / 0.01); for (let a = 0; a < n; a++) { const u = a / n, m = gestureAt(c.pts, u, 2), env = new Float32Array(K); for (let k = 0; k < K; k++) env[k] = actor.mo.villager(k, m) + full - 8 + gestureAt(c.pts, u, 3); line.push({ ...s, env: resize(env, q.pitch, new Float32Array(K)), air: new Float32Array(K).fill(0.15), f0: profile.basePitch * 2 ** ((gestureAt(c.pts, u) + q.pitch) / 12), voiced: 1, level: 0.6, mouth: m }); } } });
  }
  const hop = STEP / RATE * sr * q.drawl, total = Math.round(line.length * hop), out = new Float32Array(total), syn = new Synth(sr);
  for (let p = 0; p < total; p += HOP) { syn.run(p + HOP, (t) => { const i = Math.min(line.length - 1, t / hop | 0); return between(line[i], line[Math.min(line.length - 1, i + 1)], clamp(t / hop - i, 0, 1), 0); }); syn.read(out, p, Math.min(HOP, total - p)); if (p % (HOP * 100) === 0) onProgress(0.7 + 0.3 * p / total); }
  let pk = 1e-6; for (const v of out) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < total; i++) out[i] *= 0.89 / pk; onProgress(1);
  return { audio: out, track: { step: hop / sr, f0: Float32Array.from(line, (s) => s.f0), level: Float32Array.from(line, (s) => s.level), mouth: Float32Array.from(line, (s) => s.mouth) } };
}
