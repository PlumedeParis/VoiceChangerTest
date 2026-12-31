// Studio's full voice: the large villager model, run on the whole recording.
// clean -> what was said (content) -> his melody (perform) -> how he moves (tune) -> his sound (mouth.js) -> polish
import { clamp, median } from './engine.js';
import { makeFFT } from './echo.js';
import { CTX, CHUNK } from './mouth.js';
import { Ears, VillagerNet, Downsampler, RATE, STEP } from './net.js';

const T = 500, SAMPLES = 80080, EDGE = 30, DIM = 768, OUT = 40000, HOP = OUT / 100;
// Average loudness of a real villager in third-octave bands from 100 Hz, in dB.
const TONE = [-14.5, -6.3, 3.4, 6.8, 9.7, 9.3, 4.4, 3.5, 1.2, -5.4, -4.8, -4.9, -3.7, -9.1, -10.3, -14.5, -23.4, -24.7, -24.4];
// Who is talking: how high he speaks, how lively, and his tone.
const WHO = { news: { tone: TONE, style: {} }, goofy: { tone: [1, 4, 3, -4, -5, -1, 0, 2, 8, 8, 6, 2, 2, 0, -4, -8, -12, -22, -23], /* honky, a bit through the nose */ style: { base: 165, low: 75 }, clean: true } }; // clean: his clips had a room in them, and he learned that too
const DEFAULTS = { who: 'news', pitch: 0, rasp: 1, drawl: 1, hum: 0, act: 1, lang: 'en' };
const st = (f) => 12 * Math.log2(Math.max(f, 1) / 100);

function blur(x, s) { // gaussian
  const r = Math.ceil(s * 3), w = Float64Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / s) ** 2)), t = w.reduce((a, b) => a + b), n = x.length;
  return Float64Array.from(x, (_, i) => { let v = 0; for (let j = -r; j <= r; j++) v += w[j + r] * x[clamp(i + j, 0, n - 1)]; return v / t; });
}
const pick = (a, q) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// Your melody -> his performance. High and wide everywhere, and then every word is acted for what it is:
// a long "ohhh" swells, wavers and is held longer, a short punchy "donk" starts high and drops, a question keeps rising.
// Returns his pitch, how much longer to hold each moment, and how much louder to say it (dB).
export function perform(f0, loud, { base = 265, spread = 4, stress = 2, droop = 4, scoop = 3, act = 1, low = 95 } = {}) {
  const n = f0.length, raw = Uint8Array.from(f0, (f) => (f > 0 ? 1 : 0)), v = raw.map((_, i) => median(raw, i, 2)), hz = new Float64Array(n), hold = new Float64Array(n).fill(1), push = new Float64Array(n), known = []; for (let i = 0; i < n; i++) if (raw[i]) known.push(i);
  if (known.length < 5) return { hz, hold, push };
  let l = new Float64Array(n); for (let i = 0, k = 0; i < n; i++) { while (k < known.length - 1 && known[k + 1] <= i) k++; const a = known[k], b = known[Math.min(k + 1, known.length - 1)], u = b > a ? clamp((i - a) / (b - a), 0, 1) : 0; l[i] = st(f0[a]) * (1 - u) + st(f0[b]) * u; }
  l = blur(l.map((_, i) => median(l, i, 3)), 1.5);
  const on = []; for (let i = 0; i < n; i++) if (v[i]) on.push(i); if (!on.length) return { hz, hold, push };
  const vals = on.map((i) => l[i]), m = pick(vals, 0.5), mean = vals.reduce((a, b) => a + b) / vals.length, sd = Math.max(1.2, Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length)), g = clamp((spread + 0.8 * act) / sd, 1, 2.6);
  const top = pick(loud, 0.95), e = blur(loud.map((x) => Math.max(x, top - 30)), 3), slow = blur(e, 35), o = l.map((x, i) => (x - m) * g + stress * clamp((e[i] - slow[i]) / 5, -1.5, 1.5));
  // words: voiced stretches
  const words = []; for (let i = 0; i < n; i++) if (v[i] && !v[i - 1]) { let b = i; while (b + 1 < n && v[b + 1]) b++; words.push({ a: i, b, len: b - i + 1 }); i = b; }
  words.forEach((w, k) => {
    w.before = k ? w.a - words[k - 1].b : 99; w.after = k < words.length - 1 ? words[k + 1].a - w.b : 99; let pk = -99, mid = 0; for (let i = w.a; i <= w.b; i++) { pk = Math.max(pk, e[i]); mid += l[i] / w.len; } w.loud = pk; w.mid = mid;
    const q = Math.min(12, w.len - 1); w.rise = l[w.b] - l[w.b - q]; w.last = w.after > 20;
  });
  const usual = words.reduce((a, w) => a + w.loud, 0) / words.length;
  for (const w of words) {
    const strong = clamp((w.loud - usual) / 4 + (w.mid - m) / 5, -0.5, 1.5), question = w.last && w.rise > 1.8 && w.len > 24 && strong < 0.8, span = w.len;
    const long = clamp((span - 38) / 25, 0, 1), punch = span < 32 && (w.before > 7 || w.after > 7) && w.after > 5 ? clamp(0.5 + strong, 0, 1) * (question ? 0 : 1) : 0;
    let own = 0; for (let i = w.a; i <= w.b; i++) own += o[i] / span; // your own shape of this word, bigger
    for (let i = w.a; i <= w.b; i++) {
      const u = (i - w.a) / Math.max(1, span - 1), t = (i - w.a) / 100; let d = (o[i] - own) * 0.25 * act;
      d += act * Math.max(0, strong) * 1.6;                                                                 // stressed words jump up
      d += act * long * (3.2 * Math.sin(Math.PI * Math.min(1, u * 1.25)) - 1.2 + (u > 0.35 ? 0.55 * (u - 0.35) / 0.65 * Math.sin(2 * Math.PI * 5.6 * t) : 0)); // ohhh
      d += act * punch * (3 - 10 * u ** 1.3);                                                                // donk
      if (i - w.a < 9) d -= scoop * (0.45 + 0.55 * Math.max(long, clamp(strong, 0, 1))) * (1 - punch) * (1 - (i - w.a) / 9) ** 2;
      const L = Math.min(30, Math.floor(span / 3) + 1), z = (i - w.b + L) / L; if (w.last && z > 0) d += question ? act * 3 * z ** 1.5 : -droop * (1 - 0.7 * punch) * z ** 1.6;
      o[i] += d; push[i] = act * (1.6 * strong + 1.5 * punch); hold[i] = 1 + act * (0.3 * long * Math.sin(Math.PI * clamp(u, 0.12, 0.88)) + (w.last && !punch ? 0.12 : 0));
    }
  }
  // The more you act yourself, the less is added: the whole swing stays what was measured on a real newsreader (about 4.6 semitones).
  let avg = 0, wide = 0; for (const i of on) avg += o[i] / on.length; for (const i of on) wide += (o[i] - avg) ** 2 / on.length; const fit = Math.min(1, (3.6 + 0.8 * act) / Math.sqrt(wide || 1)); for (const i of on) o[i] = avg + (o[i] - avg) * fit;
  const mid = pick(on.map((i) => o[i]), 0.5), W = 11 + 3 * act; for (const i of on) { const w = o[i] > mid ? 9 + act : W; hz[i] = clamp(base * 2 ** (w * Math.tanh((o[i] - mid) / w) / 12), low, 700); } // he dips deep but never squeaks: his real shouts stop near 430 Hz
  // What he holds longer he makes up for in the rest of that sentence, so he never falls behind you.
  const held = blur(hold, 3); for (let a = 0; a < words.length;) {
    let b = a; while (words[b].after <= 20 && b < words.length - 1) b++; const from = Math.max(0, words[a].a - 12), to = Math.min(n, words[b].b + 13, b < words.length - 1 ? words[b + 1].a - 12 : n);
    let s = 0; for (let i = from; i < to; i++) s += held[i]; s /= to - from; for (let i = from; i < to; i++) held[i] /= s; a = b + 1;
  }
  return { hz, hold: held, push: blur(push, 2) };
}
// French words live in your own melody, so there he meets you halfway: your tune at his height, mixed with his.
export function meet(hz, f0, base = 265, low = 95) {
  const known = f0.filter((f) => f > 0); if (!known.length) return hz; const up = base / 2 ** (pick(Float64Array.from(known, Math.log2), 0.5));
  return hz.map((h, i) => (h && f0[i] > 0 ? Math.sqrt(h * clamp(f0[i] * up, low, 560)) : h));
}
export const sing = (f0, loud, q) => perform(f0, loud, q).hz;

export function listen(audio, sr, model) { // 16 kHz sound, and pitch and loudness every 10 ms
  const x = [], down = new Downsampler(sr), c = new Float64Array(1024); let lp = 0;
  const pad = audio.length + sr * 0.05; for (let i = 0; i < pad; i += 1024) { for (let j = 0; j < 1024; j++) c[j] = audio[i + j] || 0; down.push(c, (s) => { lp += (s - lp) * 0.025; x.push(s - lp); }); } // rumble below 60 Hz goes
  let pk = 1e-4; for (const v of x) pk = Math.max(pk, Math.abs(v)); const y = Float32Array.from(x, (v) => v * 0.7 / pk), F = Math.max(1, Math.ceil(audio.length / sr * 100));
  const net = new VillagerNet(model), ears = new Ears(), w = new Float64Array(512), f0 = new Float64Array(F), loud = new Float64Array(F);
  for (let i = -20; i < F + net.look; i++) {
    const a = i * STEP - 256; let e = 0; for (let j = 0; j < 512; j++) { w[j] = y[a + j] || 0; e += w[j] * w[j]; } if (i >= 0 && i < F) loud[i] = 10 * Math.log10(e / 512 + 1e-10);
    const [f, p] = net.pitch(ears.hear(w)); if (i >= net.look && p > 0.5) f0[i - net.look] = f;
  }
  return { y, f0, loud, F };
}

// Pull what was said toward the nearest sounds the real villagers made.
// `alike` gives the dot products: all of them at once, from the fast engine.
export function recall(f, { n, c, len }, rate, alike, k = 8) {
  const best = new Float64Array(k), id = new Int32Array(k), dots = alike(f, n);
  for (let t = 0, r = 0; t < f.length; t += DIM, r += n) {
    let q = 0; for (let i = 0; i < DIM; i++) q += f[t + i] ** 2; best.fill(1e9);
    for (let j = 0; j < n; j++) { const D = q + len[j] - 2 * dots[r + j]; if (D < best[k - 1]) { let p = k - 1; while (p && best[p - 1] > D) { best[p] = best[p - 1]; id[p] = id[p - 1]; p--; } best[p] = D; id[p] = j; } }
    let s = 0; const w = Array.from(best, (D) => { const v = 1 / Math.max(D, 1e-6) ** 2; s += v; return v; });
    for (let i = 0; i < DIM; i++) { let v = 0; for (let p = 0; p < k; p++) v += w[p] * c[id[p] * DIM + i]; f[t + i] = f[t + i] * (1 - rate) + rate * v / s; }
  }
}
export function readMemory(buf) { const [n, d] = new Uint32Array(buf, 0, 2), s = new Float32Array(buf, 8, n), q = new Int8Array(buf, 8 + n * 4), c = new Float32Array(n * d), len = new Float32Array(n); for (let j = 0; j < n; j++) { let e = 0; for (let i = 0; i < d; i++) { const v = c[j * d + i] = q[j * d + i] * s[j]; e += v * v; } len[j] = e; } return { n, c, len }; }

// Cut into windows, joining where he is quietest.
function windows(loud) {
  const F = loud.length, w = []; let at = 0;
  while (at < F) { let to = Math.min(F, at + T - 2 * EDGE); if (to < F) { let b = to; for (let i = to; i > to - 180; i--) if (loud[i] < loud[b] - 0.5) b = i; to = b; } w.push([at, to]); at = to; } return w;
}

// He learned to talk from English villagers, so French sounds come out wrong. This moves his mouth like yours did:
// per moment and per band, his loudness follows yours (his average tone stays his), and part of your s, ch, t and f is let through.
const BANDS = 26, mels = (f) => 2595 * Math.log10(1 + f / 700), EDGES = Float64Array.from({ length: BANDS + 2 }, (_, i) => 700 * (10 ** ((mels(80) + (mels(7600) - mels(80)) * i / (BANDS + 1)) / 2595) - 1));
function bands(x, rate, hop, F) { // smoothed band loudness in dB, one row per 10 ms
  const L = hop * 4, N = 2 ** Math.ceil(Math.log2(L)), fft = makeFFT(N), re = new Float64Array(N), im = new Float64Array(N), E = Array.from({ length: BANDS }, () => new Float64Array(F));
  for (let t = 0; t < F; t++) {
    re.fill(0); im.fill(0); for (let i = 0; i < L; i++) re[i] = (x[t * hop - L / 2 + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / L)) / L; fft(re, im, false);
    for (let b = 0; b < BANDS; b++) { const [lo, mid, hi] = EDGES.subarray(b, b + 3); let s = 0, w = 0; for (let k = Math.ceil(lo * N / rate); k <= hi * N / rate; k++) { const f = k * rate / N, g = Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid)); if (g > 0) { s += g * (re[k] ** 2 + im[k] ** 2); w += g; } } E[b][t] = w ? s / w : 0; }
  }
  return E.map((e) => blur(e, 1).map((v) => 10 * Math.log10(v + 1e-13)));
}
export function shapeMouth(his, yours, f0, loud, line, amount = 0.8, breath = 0.5) {
  const N = line.length, you = bands(yours, RATE, STEP, f0.length), him = bands(his, OUT, HOP, N), top = pick(loud, 0.95), on = line.map((k) => loud[k] > top - 32), n = Math.max(1, on.filter(Boolean).length);
  const mean = (row) => { let s = 0; for (let t = 0; t < N; t++) if (on[t]) s += row(t); return s / n; }, my = you.map((e) => mean((t) => e[line[t]])), mh = him.map((e) => mean((t) => e[t]));
  let G = Array.from({ length: BANDS }, () => new Float64Array(N));
  for (let t = 0; t < N; t++) { let s = 0, w = 0; const g = new Float64Array(BANDS); for (let b = 0; b < BANDS; b++) { g[b] = you[b][line[t]] - my[b] - him[b][t] + mh[b]; const v = 10 ** (him[b][t] / 20); s += v * g[b]; w += v; }
    const m = 0.7 * s / (w || 1), k = blur(g.map((v) => v - m), 0.8); for (let b = 0; b < BANDS; b++) { const v = clamp(k[b] * amount, -12, 12); G[b][t] = on[t] ? v : Math.min(v, 0); } }
  G = G.map((r) => blur(r, 0.8));
  const M = 2048, L = HOP * 4, fft = makeFFT(M), re = new Float64Array(M), im = new Float64Array(M), y = new Float32Array(his.length), at = Array.from({ length: M / 2 + 1 }, (_, k) => { const f = k * OUT / M; let b = 0; while (b < BANDS - 2 && f > EDGES[b + 2]) b++; return [b, clamp((f - EDGES[b + 1]) / (EDGES[b + 2] - EDGES[b + 1]), 0, 1)]; }), win = Float64Array.from({ length: L }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / L));
  for (let t = -2; t < N + 2; t++) {
    const c = clamp(t, 0, N - 1), s = t * HOP - L / 2; re.fill(0); im.fill(0); for (let i = 0; i < L; i++) re[i] = (his[s + i] || 0) * win[i]; fft(re, im, false);
    for (let k = 0; k <= M / 2; k++) { const [b, u] = at[k], g = 10 ** ((G[b][c] * (1 - u) + G[b + 1][c] * u) / 20); re[k] *= g; im[k] *= g; if (k && k < M / 2) { re[M - k] *= g; im[M - k] *= g; } }
    fft(re, im, true); for (let i = 0; i < L; i++) if (s + i >= 0 && s + i < y.length) y[s + i] += re[i] * win[i] / 1.5;
  }
  const raw = resample(yours, RATE, OUT), whisper = blur(line.map((k) => (!(f0[k] > 0) && loud[k] > top - 34 ? 1 : 0)), 1), power = (x, hop, at_) => { let s = 0, c = 0; for (let t = 0; t < N; t++) if (f0[line[t]] > 0) for (let i = 0; i < hop; i += 2) { s += (x[at_(t) * hop + i] || 0) ** 2; c++; } return Math.sqrt(s / Math.max(1, c)); };
  const level = power(y, HOP, (t) => t) / (power(raw, HOP, (t) => line[t]) || 1), air = new Float32Array(y.length);
  for (let t = 0; t < N; t++) if (whisper[t] > 0.01 || whisper[t + 1] > 0.01 || whisper[t - 1] > 0.01) for (let i = 0; i < 2 * HOP; i++) { const p = (t - 1) * HOP + i; if (p >= 0 && p < air.length) air[p] += (raw[(line[t] - 1) * HOP + i] || 0) * (0.5 - 0.5 * Math.cos(Math.PI * i / HOP)); }
  for (let i = 0; i < y.length; i++) { const p = i / HOP, k = Math.floor(p), w = breath * clamp((whisper[k] || 0) * (1 - p + k) + (whisper[k + 1] || 0) * (p - k), 0, 1); y[i] = y[i] * Math.sqrt(1 - w) + air[i] * w * level; }
  return y;
}

function polish(x, TONE, clean) {
  const N = 4096, fft = makeFFT(N), re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(N / 2); // his average tone
  for (let p = 0; p + N <= Math.max(x.length, N); p += N / 2) { im.fill(0); for (let i = 0; i < N; i++) re[i] = (x[p + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); fft(re, im, false); for (let k = 0; k < N / 2; k++) P[k] += re[k] ** 2 + im[k] ** 2; }
  const hz = TONE.map((_, i) => 100 * 2 ** (i / 3)), have = hz.map((c) => { let s = 0, n = 0; for (let k = 1; k < N / 2; k++) { const f = k * OUT / N; if (f >= c * 0.84 && f < c * 1.19) { s += P[k]; n++; } } return 10 * Math.log10(s / Math.max(1, n) + 1e-14); });
  const mid = have.slice(2, 15).reduce((a, b) => a + b) / 13, g = hz.map((_, i) => clamp(TONE[i] - (have[i] - mid), -9, 9)), s = g.map((v, i) => clamp((g[i - 1] ?? v) / 4 + v / 2 + (g[i + 1] ?? v) / 4, -9, 7));
  const gain = new Float64Array(N / 2 + 1); for (let k = 0; k <= N / 2; k++) { const f = k * OUT / N, u = 3 * Math.log2(Math.max(f, 1) / 100), i = clamp(Math.floor(u), 0, s.length - 2), d = u < 0 ? Math.max(-25, s[0] + 14 * u / 2) : s[i] + (s[i + 1] - s[i]) * clamp(u - i, 0, 1); gain[k] = 10 ** (d / 20); }
  const y = new Float32Array(x.length), H = N / 4;
  for (let p = -N; p < x.length; p += H) { im.fill(0); const w = (i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); for (let i = 0; i < N; i++) re[i] = (x[p + i] || 0) * w(i); fft(re, im, false); for (let k = 0; k < N; k++) { const q = gain[k <= N / 2 ? k : N - k]; re[k] *= q; im[k] *= q; } fft(re, im, true); for (let i = 0; i < N; i++) if (p + i >= 0 && p + i < y.length) y[p + i] += re[i] * w(i) / 1.5; }
  const L = 1200, e = new Float64Array(y.length); let sum = 0; for (let i = 0; i < y.length + L / 2; i++) { sum += (y[i] || 0) ** 2 - (y[i - L] || 0) ** 2; if (i >= L / 2) e[i - L / 2] = Math.sqrt(Math.max(0, sum) / L) + 1e-6; }
  const ref = pick(e.filter((_, i) => i % 200 === 0), 0.9); let pk = 1e-6; for (let i = 0; i < y.length; i++) { y[i] *= clamp((ref / Math.max(e[i], ref * 0.05)) ** 0.22, 0.75, 1.4); if (clean) y[i] *= clamp((e[i] / (ref * 0.06)) ** 1.5, 0.05, 1); /* the room left after a word */ pk = Math.max(pk, Math.abs(y[i])); }
  for (let i = 0; i < y.length; i++) { const a = Math.abs(y[i] / pk * 1.25); y[i] = Math.sign(y[i]) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25)); } return y; // only the very tips are rounded off
}
function resample(x, from, to) {
  if (from === to) return x; const n = Math.round(x.length * to / from), y = new Float32Array(n), c = Math.min(1, to / from) * 0.96, L = Math.ceil(16 / c);
  for (let i = 0; i < n; i++) { const p = i * from / to, a = Math.floor(p); let s = 0; for (let j = a - L + 1; j <= a + L; j++) { const u = p - j, h = u ? Math.sin(Math.PI * c * u) / (Math.PI * u) : c; if (j >= 0 && j < x.length) s += x[j] * h * (0.5 + 0.5 * Math.cos(Math.PI * u / (L + 1))); } y[i] = s; } return y;
}

// What was said and how. It does not depend on the sliders, so it is kept for the next try on the same clip.
export async function understand(audio, sr, model, { ort, open, memory, sound }, lang, onProgress = () => {}) {
  const { y, f0, loud, F } = listen(audio, sr, model), feats = new Float32Array(F * DIM), W = windows(loud); onProgress(0.1); let done = 0;
  const content = await open('content');
  for (const [a, b] of W) { // one vector every 20 ms, used twice
    const x = new Float32Array(SAMPLES), s0 = (a - EDGE) * STEP; for (let i = 0; i < SAMPLES; i++) x[i] = y[s0 + i] || 0;
    const r = (await content.run({ audio: new ort.Tensor('float32', x, [1, SAMPLES]) })).feats.data.slice(); if (memory && lang !== 'fr') recall(r, memory, 0.35, sound.alike); // the memory only knows English sounds
    for (let i = a; i < b; i++) { const j = (i - a + EDGE) >> 1; feats.set(r.subarray(j * DIM, (j + 1) * DIM), i * DIM); }
    onProgress(0.1 + 0.9 * ++done / W.length);
  }
  await content.release(); return { y, f0, loud, F, feats };
}
// Pieces worth making: everything except long silences, which stay silent anyway.
export function pieces(vol, top, most = CHUNK) {
  const N = vol.length, out = []; let from = -1, last = -1;
  const add = (a, b) => { const n = Math.ceil((b - a) / most); for (let i = 0; i < n; i++) out.push([a + Math.round((b - a) * i / n), a + Math.round((b - a) * (i + 1) / n)]); };
  for (let i = 0; i < N; i++) if (vol[i] > top - 50) { if (from < 0) from = Math.max(0, i - 10); else if (i - last > 40) { add(from, last + 11); from = i - 10; } last = i; }
  if (from >= 0) add(from, Math.min(N, last + 11)); return out;
}
// parts: { ort, open(name), memory, sound: { cord, make(jobs, tell), alike } } - one model is held at a time, for phones
export async function renderHd(audio, sr, model, parts, opts = {}, onProgress = () => {}, known = null) {
  const q = { ...DEFAULTS, ...opts }, { ort } = parts, { y, f0, loud, F, feats } = known ?? await understand(audio, sr, model, parts, q.lang, (p) => onProgress(p * 0.35)); onProgress(0.35);
  const { tone, style, clean } = WHO[q.who] ?? WHO.news;
  const tuner = await parts.open('tune');
  // his timeline: `drawl` times as long as yours
  const { hz: his, hold, push } = perform(f0, loud, { ...style, act: q.lang === 'fr' ? q.act * 0.4 : q.act }), /* strong acting blurs French words */ tune = q.lang === 'fr' ? meet(his, f0, style.base, style.low) : his, line = []; for (let p = 0; p < F - 0.01; p += 1 / (q.drawl * hold[Math.min(F - 1, Math.floor(p))])) line.push(Math.floor(p));
  const N = Math.max(1, line.length), from = (i) => line[i] ?? 0, hz = Float32Array.from({ length: N }, (_, i) => tune[from(i)] * 2 ** (q.pitch / 12)), vol = Float64Array.from({ length: N }, (_, i) => loud[from(i)]), swell = Float64Array.from({ length: N }, (_, i) => 10 ** (push[from(i)] / 20));
  const out = new Float32Array(N * HOP), top = pick(loud, 0.95), noise = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  // how his mouth and throat move, moment by moment, with a little extra before the start and after the end
  const Z = new Float32Array((N + 2 * CTX) * 192), W = windows(vol);
  for (const [a, b] of W) {
    const f = new Float32Array(T * DIM), c = new BigInt64Array(T).fill(1n);
    for (let i = 0; i < T; i++) { const s = clamp(a - EDGE + i, 0, N - 1), k = from(s), h = a - EDGE + i === s ? hz[s] : 0; f.set(feats.subarray(k * DIM, (k + 1) * DIM), i * DIM); if (h) { const m = 1127 * Math.log(1 + h / 700), lo = 1127 * Math.log(1 + 50 / 700), hi = 1127 * Math.log(1 + 1100 / 700); c[i] = BigInt(Math.round(clamp((m - lo) * 254 / (hi - lo) + 1, 1, 255))); } }
    const z = (await tuner.run({ feats: new ort.Tensor('float32', f, [1, T, DIM]), coarse: new ort.Tensor('int64', c, [1, T]), noise: new ort.Tensor('float32', Float32Array.from({ length: 192 * T }, noise), [1, 192, T]) })).z.data;
    for (let i = a ? a : -CTX; i < (b < N ? b : N + CTX); i++) for (let d = 0; d < 192; d++) Z[(i + CTX) * 192 + d] = z[d * T + i - a + EDGE];
  }
  await tuner.release(); onProgress(0.45);
  // his vocal cords: a hum at his pitch, and breath where there is none
  const [g, o] = parts.sound.cord, src = new Float32Array((N + 2 * CTX) * HOP); let turn = 0;
  for (let i = 0; i < src.length; i++) { const h = hz[Math.floor(i / HOP) - CTX] || 0; turn = (turn + h / OUT) % 1; src[i] = Math.tanh(g * (h ? 0.1 * Math.sin(2 * Math.PI * turn) + 0.003 * noise() : noise() * 0.1 / 3) + o); }
  const jobs = pieces(vol, top).map(([a, b]) => ({ at: a * HOP, z: Z.slice(a * 192, (b + 2 * CTX) * 192), src: src.slice(a * HOP, (b + 2 * CTX) * HOP) }));
  for (const { at, audio } of await parts.sound.make(jobs, (p) => onProgress(0.45 + 0.5 * p))) out.set(audio, at);
  if (q.lang === 'fr') out.set(shapeMouth(out, y, f0, loud, line));
  // silence where you were silent, and gravel when asked
  const open = blur(vol.map((l) => clamp((l - top + 48) / 10, 0, 1)), 2), rough = clamp(q.rasp - 1, 0, 1) * 0.55; let ph = 0;
  for (let i = 0; i < out.length; i++) { const p = i / HOP, k = Math.floor(p), u = p - k; ph += (hz[k] || 300) / 2 / OUT; out[i] *= (swell[k] * (1 - u) + (swell[k + 1] ?? 1) * u) * (open[k] * (1 - u) + (open[k + 1] ?? 0) * u) * (1 - rough * (0.5 + 0.5 * Math.cos(2 * Math.PI * ph))); }
  onProgress(0.97); const audioOut = resample(polish(out, tone, clean), OUT, sr); onProgress(1);
  const level = Float32Array.from(vol, (l, i) => clamp((l - top + 42) / 42, 0, 1) * open[i]);
  return { audio: audioOut, track: { step: 0.01, f0: Float32Array.from(hz, (f) => f || 200), level, mouth: level.map((l) => Math.min(1, l * 1.1)) } };
}
