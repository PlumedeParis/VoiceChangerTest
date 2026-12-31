// His wordless "huhhh"s. They were made once by the full Studio voice, from hums and melodies like the villagers', so
// they sound as real as his words. At each syllable he either says your word or grunts; the Hrmm slider sets how often.
export const often = (hum) => Math.max(0, Math.min(1, (hum - 0.25) / 0.45)); // 0: only words, 1: only grunts
export function readGrunts(buf) {
  const n = new DataView(buf).getUint32(0, true), { rate, clips } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), q = new Int8Array(buf, 4 + n); let at = 0;
  return clips.map(([len, f0]) => { const x = new Float32Array(len + 2); for (let i = 0; i < len; i++) { const v = q[at++] / 127; x[i] = Math.sign(v) * (256 ** Math.abs(v) - 1) / 255 / 1.6; } return { x, f0, rate }; }); // each has a loudness of 0.1
}
export class Grunter {
  constructor(sr, bank, random = Math.random) { this.sr = sr; this.bank = bank; this.random = random; this.now = null; this.old = null; this.words = 1; this.want = 1; this.last = -1; this.pow = 0; this.dip = -90; this.wait = 9; this.level = 0; this.f0 = 0; this.duck = 1; this.todo = []; }
  // Say one: gain 1 is a normal speaking level.
  start(gain = 1, semis = 0, which = -1) {
    if (which < 0) { which = Math.floor(this.random() * (this.bank.length - 1)); if (which >= this.last) which++; } this.last = which; this.old = this.now ?? this.old;
    const c = this.bank[which]; this.now = { c, at: 0, step: c.rate / this.sr * 2 ** ((semis + this.random() * 3 - 1.5) / 12), gain: gain * 1.25, fade: 1 };
  }
  // Watch a block of speech for new syllables; `ahead` samples later its sound comes out.
  hear(block, n, ahead, hum, pitch) {
    const dt = n / this.sr; let e = 0; for (let i = 0; i < n; i++) e += block[i] * block[i]; this.pow += (e / n - this.pow) * Math.min(1, dt / 0.015); const l = 10 * Math.log10(this.pow + 1e-10), p = often(hum);
    this.dip = Math.min(this.dip + 40 * dt, l); this.wait += dt; if (!p) { this.want = 1; this.todo.length = 0; return; }
    if (l > -52 && l > this.dip + 7 && this.wait > 0.28) { this.dip = l; this.wait = 0; this.todo.push({ in: ahead, grunt: this.random() < p, gain: 10 ** (Math.max(-9, Math.min(3, (l + 26) * 0.4)) / 20) * this.duck, pitch }); }
  }
  // Mix into what he is saying.
  mix(out, from, n) {
    const { sr } = this; let e = 0;
    for (let i = from; i < from + n; i++) {
      for (const d of this.todo) if (--d.in <= 0) { this.want = d.grunt ? 0 : 1; if (d.grunt) this.start(d.gain, d.pitch); else if (this.now) { this.old = this.now; this.now = null; } }
      if (this.todo[0]?.in <= 0) this.todo.shift();
      this.words += (this.want - this.words) * (1 / (0.008 * sr)); let v = 0;
      for (const k of ['old', 'now']) { const g = this[k]; if (!g) continue; const p = g.at | 0; v += (g.c.x[p] + (g.c.x[p + 1] - g.c.x[p]) * (g.at - p)) * g.gain * g.fade; g.at += g.step; if (k === 'old') g.fade -= 1 / (0.05 * sr); if (g.at >= g.c.x.length - 2 || g.fade <= 0) this[k] = null; }
      out[i] = out[i] * this.words + v; e += v * v;
    }
    const l = Math.sqrt(e / n); this.level += (Math.min(1, l * 6) - this.level) * 0.3; if (this.now) this.f0 = (this.now.c.f0[Math.floor(this.now.at / this.now.c.rate * 20)] || this.f0 || 180) * this.now.step * sr / this.now.c.rate;
  }
}
// The same for a finished clip. With `pauses`, he also grunts where nobody has spoken for a while.
export function gruntOver(x, sr, bank, { hum = 0, pitch = 0, pauses = false }, track) {
  if (!bank || (!often(hum) && !pauses)) return x;
  let seed = 11; const g = new Grunter(sr, bank, () => (seed = (seed * 16807) % 2147483647) / 2147483647), n = 256, ahead = Math.round(sr * 0.03), out = new Float32Array(x.length), at = (i) => x[i] || 0; let quiet = 0, spoke = false, pw = 0;
  let top = 0; for (const v of x) top += v * v; const norm = 0.1 / Math.sqrt(top / x.length + 1e-9); // hear() expects ordinary speech
  for (let i = 0; i < x.length; i += n) {
    const m = Math.min(n, x.length - i), b = new Float32Array(m); for (let j = 0; j < m; j++) { b[j] = at(i + j + ahead) * norm; out[i + j] = x[i + j]; } g.hear(b, m, ahead / 2, hum, pitch);
    if (pauses) { let e = 0; for (const v of b) e += v * v; pw += (e / m - pw) * 0.2; const loud = pw > 1e-5; if (loud) { spoke = true; quiet = 0; } else if (spoke && (quiet += m / sr) > 0.45) { spoke = false; if (x.length - i > sr * 0.8) g.start(0.7, pitch); } }
    g.mix(out, i, m);
    if (track && (g.now || g.old)) { const k = Math.floor(i / sr / track.step); if (k < track.f0.length) { track.f0[k] = g.f0; track.level[k] = track.mouth[k] = g.level; } }
  }
  let pk = 1e-6; for (const v of out) pk = Math.max(pk, Math.abs(v)); if (pk > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / pk; return out;
}
