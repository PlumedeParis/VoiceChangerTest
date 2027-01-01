import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Analyzer, LiveEngine, renderStudio, encodeWav, N } from '../js/engine.js';
import { AiEngine, renderAi } from '../js/ai.js';
import { tidy, sentences } from '../js/say.js';
import { FILES, FULL, place } from '../js/voice-store.js';
import { sing, perform, meet, shapeMouth, pieces } from '../js/hd.js';
import { readModel } from '../js/net.js';
const SR = 48000;
const bin = readFileSync(new URL('../model/villager.bin', import.meta.url)), model = readModel(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
const liveAi = (x, p = {}) => { const e = new AiEngine(SR, model), y = new Float32Array(x.length); Object.assign(e.params, p); for (let i = 0; i + 128 <= x.length; i += 128) e.process(x.subarray(i, i + 128), y.subarray(i, i + 128)); return y; };
// Buzz through two vowel-like resonances, in half-second syllables.
function vowel(f0, sec = 2, amp = 0.3) {
  const x = new Float32Array(SR * sec); let ph = 0; const z = [[700, 90, 0, 0], [1200, 110, 0, 0]];
  for (let i = 0; i < x.length; i++) {
    ph += f0 / SR; let v = 0; if (ph >= 1) { ph -= 1; v = 1; }
    let y = 0; for (const r of z) { const R = Math.exp(-Math.PI * r[1] / SR), o = v + 2 * R * Math.cos(2 * Math.PI * r[0] / SR) * r[2] - R * R * r[3]; r[3] = r[2]; r[2] = o; y += o; }
    x[i] = y * amp * 0.2 * ((i / SR) % 0.5 < 0.35 ? 1 : 0);
  }
  return x;
}
const live = (x, p = {}) => { const e = new LiveEngine(SR), y = new Float32Array(x.length); Object.assign(e.params, p); for (let i = 0; i + 128 <= x.length; i += 128) e.process(x.subarray(i, i + 128), y.subarray(i, i + 128)); return y; };
const rms = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
function medianPitch(x) { const a = new Analyzer(SR), f = []; for (let i = 0; i + N < x.length; i += 1024) { const s = Float64Array.from(x.subarray(i, i + N)); if (rms(s) < 0.02) continue; const [p, c] = a.pitch(s); if (c > 0.75) f.push(p); } return f.sort((p, q) => p - q)[f.length >> 1]; }

for (const f of [100, 220, 330]) test(`a ${f} Hz voice lands in the talking villager's range`, () => {
  for (const y of [live(vowel(f)), renderStudio(vowel(f), SR).audio]) { const p = medianPitch(y); assert.ok(p > 170 && p < 300, `pitch ${p}`); assert.ok(rms(y) > 0.03, `level ${rms(y)}`); assert.ok(y.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)); }
});
test('a quiet and a loud speaker come out about equally loud', () => {
  const d = 20 * Math.log10(rms(live(vowel(140, 4, 0.5)).subarray(SR * 2)) / rms(live(vowel(140, 4, 0.05)).subarray(SR * 2))); assert.ok(Math.abs(d) < 6, `${d} dB`);
});
test('silence and room noise stay quiet', () => {
  assert.equal(rms(live(new Float32Array(SR))), 0);
  let s = 1; const n = Float32Array.from({ length: SR * 4 }, () => ((s = (s * 16807) % 2147483647) / 1073741824 - 1) * 0.004); assert.ok(rms(live(n).subarray(SR * 2)) < 0.01, `${rms(live(n).subarray(SR * 2))}`);
});
test('full hrmm drops to the pitch of the in-game calls', () => { const real = Math.random, all = []; try { for (const r of [0, 0.2, 0.4, 0.6, 0.8]) { Math.random = () => r; all.push(medianPitch(live(vowel(220), { hum: 1 }))); } } finally { Math.random = real; } all.sort((x, y) => x - y); assert.ok(all[2] > 80 && all[2] < 175, `${all}`); });
test('on speakers, the villager does not answer himself', () => {
  const e = new LiveEngine(SR), lead = SR * 2.5, v = vowel(140, 3), T = lead + v.length + SR * 2, y = new Float32Array(T), m = new Float32Array(128); e.start(true);
  for (let p = 0; p + 128 <= T; p += 128) { for (let j = 0; j < 128; j++) { const i = p + j; m[j] = (v[i - lead] || 0) + 0.6 * (y[i - 4000] || 0) + 0.25 * (y[i - 5130] || 0); } e.process(m, y.subarray(p, p + 128)); }
  assert.ok(rms(y.subarray(lead, lead + v.length)) > 0.004, 'talks'); assert.ok(rms(y.subarray(T - SR)) < 0.002, `silent after: ${rms(y.subarray(T - SR))}`);
});
test('baby setting is 7 semitones up', () => {
  const r = medianPitch(live(vowel(140), { pitch: 7, rasp: 0 })) / medianPitch(live(vowel(140), { rasp: 0 })); assert.ok(r > 1.25 && r < 1.8, `${r}`);
});
test('studio survives empty and silent input, and WAV size is right', () => {
  for (const n of [0, 100, SR]) assert.ok(renderStudio(new Float32Array(n), SR).audio.every(Number.isFinite));
  assert.equal(encodeWav(new Float32Array(10), SR).byteLength, 64);
});
test('the version on the page matches package.json', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const v = JSON.parse(read('package.json')).version, page = read('index.html'); assert.ok(page.includes(`<span id="version">v${v}</span>`)); for (const f of ['style.css', 'js/app.js']) assert.ok(page.includes(`${f}?v=${v}"`), `${f} needs ?v=${v}`);
});

test('the AI villager talks at his pitch, live and in studio', () => {
  for (const y of [liveAi(vowel(120)), renderAi(vowel(120), SR, model).audio]) { const p = medianPitch(y); assert.ok(p > 170 && p < 300, `pitch ${p}`); assert.ok(rms(y) > 0.02, `level ${rms(y)}`); assert.ok(y.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)); }
});
test('the AI villager stays quiet when nobody talks', () => {
  assert.ok(rms(liveAi(new Float32Array(SR * 2)).subarray(SR)) < 0.002, `silence ${rms(liveAi(new Float32Array(SR * 2)).subarray(SR))}`);
  let s = 1; const n = Float32Array.from({ length: SR * 3 }, () => ((s = (s * 16807) % 2147483647) / 1073741824 - 1) * 0.004), r = rms(liveAi(n).subarray(SR)); assert.ok(r < 0.01, `noise ${r}`);
  for (const k of [0, 100, SR]) assert.ok(renderAi(new Float32Array(k), SR, model).audio.every(Number.isFinite));
});
test('on speakers, the AI villager does not answer himself', () => {
  const e = new AiEngine(SR, model), lead = SR * 2.5, v = vowel(140, 3), T = lead + v.length + SR * 2, y = new Float32Array(T), m = new Float32Array(128); e.start(true);
  for (let p = 0; p + 128 <= T; p += 128) { for (let j = 0; j < 128; j++) { const i = p + j; m[j] = (v[i - lead] || 0) + 0.6 * (y[i - 4000] || 0) + 0.25 * (y[i - 5130] || 0); } e.process(m, y.subarray(p, p + 128)); }
  assert.ok(rms(y.subarray(lead, lead + v.length)) > 0.004, 'talks'); assert.ok(rms(y.subarray(T - SR)) < 0.002, `silent after: ${rms(y.subarray(T - SR))}`);
});

test('the Studio melody is high, lively, and leaves silence alone', () => {
  const n = 600, f0 = Float64Array.from({ length: n }, (_, i) => (i % 150 < 110 ? 120 + 6 * Math.sin(i / 9) : 0)), loud = Float64Array.from(f0, (f, i) => (f ? -20 + 4 * Math.sin(i / 11) : -70)), y = sing(f0, loud), on = [...y].filter((f) => f > 0).sort((a, b) => a - b);
  const mid = on[on.length >> 1]; assert.ok(mid > 260 && mid < 360, `${mid}`); assert.ok(on.at(-20) / on[20] > 1.4, 'range'); assert.equal(y[130], 0); assert.ok(sing(new Float64Array(50), new Float64Array(50)).every((f) => f === 0));
});
test('every piece of the Studio voice is there, whole and small enough for GitHub', () => {
  for (const [name, sizes] of Object.entries(FILES)) sizes.forEach((s, i) => { assert.equal(readFileSync(new URL(place(name, i))).length, s, `${name}.${i}`); assert.ok(s < 5e7); });
});

test('words are acted: a long one is held, a punchy one drops, a question rises', () => {
  const f0 = new Float64Array(420), loud = new Float64Array(420).fill(-70), word = (a, n, slope = 0, l = -20) => { for (let i = 0; i < n; i++) { f0[a + i] = 120 * 2 ** (slope * i / n / 12); loud[a + i] = l; } };
  word(20, 90); word(140, 25); word(190, 22, 0, -14); word(260, 50); word(340, 45, 5); // ohhh / a / DONK / filler / question?
  const p = perform(f0, loud), rise = (a, b) => 12 * Math.log2(p.hz[b] / p.hz[a]);
  assert.ok(p.hold[65] / p.hold[200] > 1.1, `held ${p.hold[65]} against ${p.hold[200]}`); assert.ok(Math.abs(p.hold.reduce((x, y) => x + y, 0) / p.hold.length - 1) < 0.01, 'and he still takes as long as you'); assert.ok(rise(192, 208) < -3, `drop ${rise(192, 208)}`); assert.ok(rise(355, 382) > 3, `rise ${rise(355, 382)}`); assert.ok(p.hz.every(Number.isFinite));
  const calm = perform(f0, loud, { act: 0 }); assert.ok(calm.hold.every((h) => Math.abs(h - 1) < 1e-9));
});
test('typed words are cleaned and cut into sentences without losing any', () => {
  assert.equal(tidy('  Oh… une   porte — « Boum » 🎉'), 'Oh... une porte - " Boum "'); assert.equal(tidy('🎉 !!'), '');
  assert.deepEqual(sentences('Oh, a door! Donk. Who is there?'), ['Oh, a door!', 'Donk.', 'Who is there?']);
  const long = Array.from({ length: 90 }, (_, i) => `mot${i}`).join(' '), cut = sentences(long); assert.ok(cut.every((s) => s.length <= 221)); assert.equal(cut.join(' '), long + '.');
});
test('French: the melody meets halfway and mouth shaping stays finite, in time, and follows the speaker', () => {
  const F = 100, f0 = new Float64Array(F).fill(120), loud = new Float64Array(F).fill(-20), line = Array.from({ length: F }, (_, i) => i); assert.ok(Math.abs(meet(new Float64Array(F).fill(400), f0)[50] - Math.sqrt(400 * 265)) < 0.5);
  const saw = (f, sr, n, bright) => Float32Array.from({ length: n }, (_, i) => { let s = 0; for (let h = 1; h * f < 6000; h++) s += Math.sin(2 * Math.PI * f * h * i / sr) / h * (bright(i / n) && h * f > 1500 ? 6 : 1); return s * 0.1; });
  const his = saw(265, 40000, F * 400, () => false), yours = saw(120, 16000, F * 160, (u) => u > 0.5), y = shapeMouth(his, yours, f0, loud, line); assert.equal(y.length, his.length); assert.ok(y.every(Number.isFinite));
  const high = (x, a, b) => { let d = 0, e = 0; for (let i = a; i < b; i++) { d += (x[i] - x[i - 1]) ** 2; e += x[i] ** 2; } return d / e; }; assert.ok(high(y, 24000, 36000) > 1.5 * high(y, 4000, 16000), 'the bright half gets brighter');
});
test('the sound engine gives the same numbers as the plain sums, in every version', async () => {
  for (const v of ['', '-cores', '-fma', '-fma-cores']) {
    const bytes = readFileSync(new URL(`../js/mouth${v}.wasm`, import.meta.url)); if (!WebAssembly.validate(bytes)) { assert.ok(v.includes('fma')); continue; }
    const memory = new WebAssembly.Memory({ initial: 200, maximum: 16384, shared: v.includes('cores') }), x = new WebAssembly.Instance(await WebAssembly.compile(bytes), { env: { memory } }).exports; let top = (x.__heap_base.value + 63) & ~63; const F = (n) => { const a = new Float32Array(memory.buffer, top, n); top += (n * 4 + 63) & ~63; return a; };
    for (const [k, C, d] of [[3, 32, 3], [7, 32, 5], [11, 32, 1], [3, 128, 1], [7, 64, 3], [11, 64, 5]]) {
      const keep = top, T = 97, W = F(C * C * k), P = F(x.fast_size(k, C)), X = F(T * C), Y = F(T * C), B = F(C), tmp = F(2 * 47 * (16 * C + 16) + 2 * C); let s = 1; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5); for (const a of [W, X, B]) for (let i = 0; i < a.length; i++) a[i] = rnd(); Y.fill(1);
      x.fast_pack(W.byteOffset, k, C, P.byteOffset); x.fast_conv(X.byteOffset, Y.byteOffset, T, k, C, d, P.byteOffset, B.byteOffset, 1, tmp.byteOffset);
      for (const [t, c] of [[0, 0], [1, C - 1], [50, 5], [T - 1, 9], [T - 2, C - 2]]) { let sum = 1 + B[c]; for (let i = 0; i < C; i++) for (let j = 0; j < k; j++) { const q = t + (j - (k - 1) / 2) * d; if (q >= 0 && q < T) sum += W[(c * C + i) * k + j] * Math.max(X[q * C + i], X[q * C + i] * 0.1); } assert.ok(Math.abs(sum - Y[t * C + c]) < 2e-3, `${v} k${k} C${C} d${d} at ${t},${c}: ${Y[t * C + c]} not ${sum}`); }
      top = keep;
    }
  }
});
test('long silences are skipped, and every sound is made exactly once', () => {
  const vol = new Float64Array(1000).fill(-90); vol.fill(-20, 100, 300); vol.fill(-25, 320, 400); vol.fill(-20, 700, 760); const p = pieces(vol, -20, 60), seen = new Uint8Array(1000);
  for (const [a, b] of p) { assert.ok(a >= 0 && b > a && b - a <= 60 && b <= 1000); for (let i = a; i < b; i++) seen[i]++; } assert.ok(seen.every((n) => n < 2)); vol.forEach((v, i) => { if (v > -70) assert.equal(seen[i], 1, `moment ${i}`); }); assert.equal(seen[500], 0); assert.deepEqual(pieces(new Float64Array(9).fill(-20), -20), [[0, 9]]);
});
test('every text on the page has a French version', async () => {
  const { FR } = await import('../js/words.js'), read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), app = read('js/app.js'), page = read('index.html').split('<body>')[1].replace(/<script[\s\S]*?<\/script>|<span id="version">.*?<\/span>/g, '').replace(/&amp;/g, '&'), need = [];
  for (const [, s] of page.matchAll(/>([^<>]+)</g)) if (/\p{L}/u.test(s)) need.push(s.trim()); for (const [, s] of page.matchAll(/(?:aria-label|placeholder)="([^"]+)"/g)) need.push(s);
  for (const [, s] of app.matchAll(/(?<![\w.$])(?:t\(|put\(\$\('[\w-]+'\), )'((?:[^'\\]|\\.)+)'/g)) need.push(s); for (const [, s] of app.matchAll(/note\('([^']+)'/g)) need.push(s); for (const [, s] of app.matchAll(/[?:] '([^']{12,})'(?= :|\)| : t)/g)) if (/^[A-Z].* /.test(s)) need.push(s);
  assert.ok(need.length > 90, `${need.length}`); for (const s of need) assert.ok(FR[s], `no French for: ${s}`); for (const [en, fr] of Object.entries(FR)) assert.deepEqual((en.match(/\{\w\}/g) ?? []).sort(), (fr.match(/\{\w\}/g) ?? []).sort(), en);
});
test('real grunts: none at the default, always at the top of the slider, never clipping', async () => {
  const { readGrunts, gruntOver, often } = await import('../js/grunts.js'), b = readFileSync(new URL('../model/grunts.bin', import.meta.url)), bank = readGrunts(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), sr = 48000;
  assert.ok(bank.length >= 8); assert.equal(often(0.1), 0); assert.equal(often(1), 1); for (const { x } of bank) { let e = 0; for (const v of x) { assert.ok(Math.abs(v) < 1); e += v * v; } assert.ok(e / x.length > 1e-3); }
  const talk = new Float32Array(sr * 3); for (let i = 0; i < talk.length; i++) { const t = i / sr; talk[i] = t % 0.75 < 0.5 ? 0.3 * Math.sin(2 * Math.PI * 1000 * t) : 0; }
  assert.equal(gruntOver(talk, sr, bank, { hum: 0.1 }), talk); const y = gruntOver(talk, sr, bank, { hum: 1 }), tone = (a, from, to) => { let c = 0, s = 0; for (let i = from; i < to; i++) { c += a[i] * Math.cos(2 * Math.PI * 1000 * i / sr); s += a[i] * Math.sin(2 * Math.PI * 1000 * i / sr); } return Math.hypot(c, s) / (to - from) * 2; };
  assert.ok(tone(y, sr, sr * 3) < 0.05, 'the words are gone'); let e = 0; for (const v of y) { assert.ok(Math.abs(v) <= 0.951); e += v * v; } assert.ok(e / y.length > 1e-3, 'and something is said instead');
  const e2 = new LiveEngine(sr), { Grunter } = await import('../js/grunts.js'); e2.useGrunts(new Grunter(sr, bank)); e2.hum = 1; e2.start(true); const out = new Float32Array(128), z = new Float32Array(128); let pow = 0; for (let i = 0; i < sr * 2; i += 128) { e2.process(z, out); for (const v of out) { assert.ok(Number.isFinite(v)); pow += v * v; } } assert.ok(pow / sr / 2 > 1e-4, 'he says hello'); assert.equal(e2.greet, -1);
});
test('every script can at least be read by a browser', async () => {
  const { spawnSync } = await import('node:child_process'), { readdirSync } = await import('node:fs');
  for (const f of readdirSync(new URL('../js/', import.meta.url)).filter((n) => n.endsWith('.js'))) { const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: readFileSync(new URL(`../js/${f}`, import.meta.url)) }); assert.equal(r.status, 0, `${f}: ${r.stderr}`); }
});
test('the goofy villager speaks lower than the newsreader and has his own noises', async () => {
  const { readGrunts } = await import('../js/grunts.js'), { NEEDS } = await import('../js/voice-store.js'), b = readFileSync(new URL('../model/goofy-grunts.bin', import.meta.url)), bank = readGrunts(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  assert.ok(bank.length >= 8); for (const { x } of bank) for (const v of x) assert.ok(Math.abs(v) < 1);
  for (const names of Object.values(NEEDS)) for (const n of names) assert.ok(FILES[n]?.[0] > 0 && FULL[n] > 0, n);
  const f0 = Float64Array.from({ length: 200 }, (_, i) => (i % 60 < 45 ? 150 + 30 * Math.sin(i / 9) : 0)), loud = f0.map((f) => (f ? -20 : -60)), mid = (o) => { const s = Array.from(sing(f0, loud, o)).filter((h) => h > 0).sort((a, c) => a - c); return s[s.length >> 1]; };
  assert.ok(Math.abs(mid({ base: 165, low: 75 }) - 165) < 15); assert.ok(mid({}) > 230);
});
test('the Hrmm slider only grunts in the pauses until its very end, and every word stays', async () => {
  const { readGrunts, gruntOver } = await import('../js/grunts.js'), b = readFileSync(new URL('../model/grunts.bin', import.meta.url)), bank = readGrunts(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), sr = 48000, said = (t) => t % 1.5 < 0.7;
  const x = Float32Array.from({ length: sr * 9 }, (_, i) => (said(i / sr) ? 0.3 * Math.sin(2 * Math.PI * 500 * i / sr) : 0)); let grunted = 0;
  for (const hum of [0.3, 0.5, 0.85]) { const y = gruntOver(x, sr, bank, { hum }); let same = 0, all = 0; for (let i = 0; i < x.length; i++) { const t = i / sr; if (t % 1.5 > 0.12 && t % 1.5 < 0.68) { all++; same += Math.abs(y[i] - x[i]) < 0.02; } else if (!said(t)) grunted += y[i] ** 2; } assert.ok(same / all > 0.97, `${hum}: ${same / all}`); }
  assert.ok(grunted / sr > 1e-3, 'and he does grunt');
});
test('the installer knows every piece, and all of it stays under 200 MB', async () => {
  const { ALL, sizeOf, missing, NEEDS, SPEECH } = await import('../js/voice-store.js'); globalThis.self ??= globalThis; const need = await missing(); assert.equal(need.reduce((n, p) => n + p.size, 0), sizeOf(ALL)); assert.ok(sizeOf(ALL) < 2e8);
  for (const n of [...Object.values(NEEDS).flat(), ...SPEECH]) assert.ok(need.some((p) => p.name === n), n);
});
test('the new Instant voice speaks at his pitch, on time, says hello, and is quiet when you are', async () => {
  const { NewsEngine } = await import('../js/ai.js'), ab = (f) => { const b = readFileSync(new URL(f, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); }, sr = 48000;
  const make = () => new NewsEngine(sr, readModel(ab('../model/villager.bin')), { wasm: ab('../js/voice.wasm'), model: ab('../model/voice.bin') }), run = (e, x) => { const y = new Float32Array(x.length); for (let i = 0; i + 128 <= x.length; i += 128) { e.process(x.subarray(i, i + 128), y.subarray(i, i + 128)); assert.ok(e.w >= e.syn.pos, 'sound is ready in time'); } return y; };
  const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length), vowel = Float32Array.from({ length: sr * 2 }, (_, i) => { let v = 0; for (let h = 1; h < 25; h++) v += Math.sin(2 * Math.PI * 130 * h * i / sr) * (0.6 * Math.exp(-(((130 * h - 650) / 250) ** 2)) + 0.4 * Math.exp(-(((130 * h - 1150) / 250) ** 2)) + 0.03); return 0.1 * v; });
  const e = make(), y = run(e, vowel).subarray(sr); assert.ok(e.latency / sr < 0.15); assert.ok(rms(y) > 0.02, `level ${rms(y)}`); for (const v of y) assert.ok(Math.abs(v) <= 1.01);
  assert.ok(rms(run(make(), new Float32Array(sr))) < 0.003);
});
test('the copy kept for days without internet has every file the page uses', async () => {
  const { readdirSync, existsSync } = await import('node:fs'), at = (f) => new URL(`../${f}`, import.meta.url), sw = readFileSync(at('sw.js'), 'utf8'), PAGE = new Function(`${sw.slice(sw.indexOf('const PAGE'), sw.indexOf('const KEPT'))}; return PAGE;`)();
  for (const f of PAGE) assert.ok(existsSync(at(f)), `${f} exists`);
  for (const d of ['js', 'model', 'vendor', 'vendor/ort', 'fonts', 'icons']) for (const f of readdirSync(at(d), { withFileTypes: true })) if (f.isFile() && !/LICENSE|OFL/.test(f.name)) assert.ok(PAGE.includes(`${d}/${f.name}`), `${d}/${f.name} is kept`);
  const m = JSON.parse(readFileSync(at('app.webmanifest'), 'utf8')); for (const i of m.icons) assert.ok(existsSync(at(i.src)));
});
test('the chat understands, trades with real prices, bargains and never goes below zero', async () => {
  const { Villager, EXAMPLES, findItems, count } = await import('../js/chat.js'), { SIZE } = await import('../js/understand.js'), { ITEMS, JOBS } = await import('../js/chat-trades.js'), b = readFileSync(new URL('../model/chat-bank.bin', import.meta.url)), bank = new Int8Array(b.buffer, b.byteOffset, b.length);
  assert.equal(bank.length, EXAMPLES.length * SIZE, 'run node training/chat_bank.mjs'); for (const { trades } of Object.values(JOBS)) for (const [n, a, m, c] of trades) assert.ok(n > 0 && m > 0 && ITEMS[a]?.length === 2 && ITEMS[c]?.length === 2, a + c);
  const at = (text) => { const i = EXAMPLES.findIndex((e) => e.text === text); assert.ok(i >= 0, text); return Float32Array.from(bank.subarray(i * SIZE, (i + 1) * SIZE), (v) => v / 127 / 2.5); }, none = new Float32Array(SIZE), him = new Villager(bank, { bag: { emerald: 3 }, random: () => 0 });
  assert.deepEqual(findItems('what is the weather'), []); assert.equal(findItems('i want a dimond pickaxe')[0].id, 'enchanted_diamond_pickaxe'); assert.equal(findItems('je veux 12 pains')[0].many, 12); assert.equal(count(6, 'bread', true), '6 pains');
  him.reply('i want bread', none); assert.deepEqual(him.offer.give, [6, 'bread']); him.reply('too expensive', none); assert.equal(him.offer.give[0], 7); him.reply('deal', none); assert.deepEqual(him.bag, { emerald: 2, bread: 7 });
  him.reply('i want a saddle', none); him.reply('deal', none); assert.deepEqual(him.bag, { emerald: 2, bread: 7 }, 'he cannot pay, so nothing changes'); him.offer = null;
  assert.match(him.reply('how do i tame a wolf', at('how do i tame a wolf')).say, /bones/); assert.match(him.reply('je veux mourir', at('je veux mourir'), true).say, /3114/); assert.equal(him.reply('search for the sniffer', none).search, 'sniffer'); assert.ok(him.reply('what do creepers drop', at('what is a creeper')).search, 'a detail he does not know is looked up'); assert.ok(!him.reply('i hate my life', none).search, 'feelings are never sent to the wiki'); assert.match(him.reply('comment apprivoiser un loup', at('comment apprivoiser un loup'), true).say, /os/);
});
test('the chat cuts words into the pieces its network knows', async () => {
  const { readWords, pieces } = await import('../js/understand.js'), { gunzipSync } = await import('node:zlib'), w = readWords(gunzipSync(readFileSync(new URL('../model/studio/chat-words.0', import.meta.url))).toString()), name = [...w.map.keys()];
  const back = (t) => pieces(t, w).slice(1, -1).map((i) => name[i]).join('').replace(/\u2581/g, ' ').trim(); for (const t of ['do you want to trade?', "c'est trop cher, baisse le prix"]) assert.equal(back(t), t); assert.ok(pieces('a '.repeat(500), w).length <= 127);
});
test('the chat never reads a noise as a word, and leaves no text out', async () => {
  const { script, noiseOf, calm } = await import('../js/chat-voice.js'), { FIXED } = await import('../js/chat.js'), show = (t) => script(t).map((p) => p.say).join('|');
  for (const w of ['hrmm', 'Huhhh', 'orgggg', 'grrrr', 'argh', 'ughhh', 'pffft', 'beurk', 'mmmmm']) assert.ok(noiseOf(w), w); for (const w of ['ah', 'ahhhh', 'oh', 'no', 'oui', 'yes', 'TNT', 'or', 'arc', 'hour', 'our', 'free', 'hi', 'he', 'her', 'ham', 'him', 'heure', 'rare', 'err'.slice(0, 1), 'armor', 'zombie', 'été', 'eau', 'œuf']) assert.equal(noiseOf(w), null, w);
  assert.equal(show('Ahhhh! You scared me!'), 'Ah! You scared me!'); assert.equal(show('orgggg'), 'Hummm.'); assert.equal(calm('noooooo'), 'no'); assert.equal(calm('coooool'), 'cool'); assert.equal(calm('ouiiii'), 'oui'); assert.equal(calm('TWO'), 'two'); assert.equal(calm('TNT'), 'TNT'); assert.equal(show('Hrmm, 3.5 blocks. Fine!'), 'Hummm, 3.5 blocks. Fine!');
  const letters = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); for (const fr of [false, true]) for (const t of FIXED(fr)) { const words = t.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !noiseOf(w)).map(calm).join(''); assert.equal(letters(script(t).map((p) => p.say).join('').replace(/Hummm/g, '').replace('31 14', '3114')).length, letters(words).length, t); }
});
test('long silences are cut and the words stay', async () => {
  const { tighten } = await import('../js/chat-voice.js'), sr = 44100, x = Float32Array.from({ length: sr * 5 }, (_, i) => (i > sr && i < sr * 1.5 || i > sr * 3 && i < sr * 3.5 ? 0.3 * Math.sin(i / 20) : 0)), y = tighten(x, sr), e = (a) => a.reduce((s, v) => s + v * v, 0); assert.ok(y.length / sr > 1.1 && y.length / sr < 1.4, `${y.length / sr}`); assert.ok(Math.abs(e(y) / e(x) - 1) < 0.02); assert.equal(tighten(new Float32Array(sr), sr).length, 0);
});
test('the wiki reader understands headings, facts and tables, and answers from them', async () => {
  const { lines, passages, lookUp } = await import('../js/wiki.js'), page = '<table class="infobox-rows"><tr><th>Health points</th><td>40<span class="mc-hearts"><img src="x">&#32;× 20</span></td></tr></table><p>A <b>blorp</b> is a tall mob.<sup class="reference">[1]</sup></p><style>p{}</style><h2>Obtaining</h2><h3>Crafting</h3><table><tr><th>Ingredients</th><th>Recipe</th></tr><tr><td>Glass +<br>Stone</td><td></td></tr></table><h2>Behavior</h2><p>Blorps can swim. They hate the sun.</p><h2>History</h2><table><tr><th>1.9</th><td>15w41a</td><td>Added blorps.</td></tr></table>';
  const l = lines(page); assert.ok(l.includes('A blorp is a tall mob.')); assert.ok(passages(l).some((p) => p.t === 'Health points: 40 (20 \u2665).'), JSON.stringify(l)); assert.ok(!passages(l).some((p) => /Added/.test(p.t)));
  const get = async (home, q) => q.action === 'parse' ? { parse: { title: 'Blorp', text: { '*': page } } } : q.list ? { query: { search: [{ title: 'Blorp' }] } } : { query: { pages: { 1: { ns: 0, title: 'Blorp' } } } }, say = async (q) => (await lookUp(q, false, async () => new Float32Array(384).fill(0.05), get)).text;
  assert.match(await say('how much health does a blorp have'), /40 health points \(20 hearts\)/); assert.match(await say('how do i craft a blorp'), /Glass, Stone/); assert.match(await say('when was the blorp added'), /1\.9.*Added blorps/); assert.match(await say('blorp'), /tall mob/); assert.match(await say('can blorps swim'), /can swim/);
});

test('the Minecraft pack has the right names, numbers and a sound .zip', async () => {
  const { files, zip, toOgg, tidyClip, MOMENTS } = await import('../js/pack.js'), fs = await import('node:fs'), { createRequire } = await import('node:module'), lib = createRequire(import.meta.url), src = fs.readFileSync(new URL('../vendor/ogg/encoder.min.js', import.meta.url), 'utf8'), mod = { exports: {} }; new Function('module', 'exports', 'require', src)(mod, mod.exports, lib);
  const make = () => mod.exports.createEncoder('audio/ogg', fs.readFileSync(new URL('../vendor/ogg/ogg.wasm', import.meta.url))), x = Float32Array.from({ length: 44100 }, (_, i) => (i < 8000 ? 0 : 0.2 * Math.sin(i / 20))), y = tidyClip(x, 44100); assert.ok(y.length < 38000 && Math.max(...y) > 0.88); assert.equal(tidyClip(new Float32Array(100), 44100), null);
  const ogg = await toOgg(y, 44100, make), head = Buffer.from(ogg); assert.equal(head.toString('latin1', 0, 4), 'OggS'); assert.equal(head.toString('latin1', 29, 35), 'vorbis'); assert.equal(head[39], 1, 'one channel');
  const f = files({ name: 'Test', off: ['idle1', 'death'], clips: [{ to: 'talk', ogg, seconds: 1 }, { to: 'yes', ogg, seconds: 20 }] }), read = (n) => JSON.parse(new TextDecoder().decode(f[n])), m = read('pack.mcmeta').pack, s = read('assets/minecraft/sounds.json');
  assert.equal(m.pack_format, 15); assert.deepEqual(m.supported_formats, [m.min_format, m.max_format]); assert.deepEqual(s['entity.villager.ambient'].sounds, ['mob/villager/idle2', 'mob/villager/idle3', own('talk1')]); assert.deepEqual(s['entity.villager.death'].sounds, []); assert.ok(!s['entity.villager.no'], 'untouched moments are left alone'); assert.deepEqual(s['entity.villager.celebrate'], { ...s['entity.villager.yes'], subtitle: 'subtitles.entity.villager.celebrate' }); assert.ok(f['assets/villager_talker/sounds/villager/talk1.ogg']); assert.ok(Object.keys(f).every((n) => n === 'pack.mcmeta' || n === 'villager-talker.json' || /^assets\/[a-z0-9_./]+$/.test(n))); assert.equal(MOMENTS.length, 6);
  const z = Buffer.from(zip(f)); assert.equal(z.readUInt32LE(0), 0x04034b50); assert.equal(z.readUInt16LE(z.length - 12), Object.keys(f).length); assert.equal(z.readUInt32LE(z.readUInt32LE(z.length - 6)), 0x02014b50);
});
test('a sound name becomes a file name every device accepts', async () => {
  const { fileName } = await import('../js/library.js');
  for (const [a, b] of [['My intro', 'My intro'], ['Intro: part 1/2?', 'Intro part 1 2'], ['  ', 'villager'], ['été à Noël', 'ete a Noel'], ['../..', 'villager'], ['No way!', 'No way!']]) assert.equal(fileName(a), b);
  assert.ok(fileName('a'.repeat(200)).length <= 60);
});
const packed = (f) => ({ str: (n) => new TextDecoder().decode(f[n]), read: (n) => JSON.parse(new TextDecoder().decode(f[n])) }), ESF = 'assets/minecraft/esf/entity/villager/', CEM = 'assets/minecraft/emf/cem/villager', own = (n) => ({ name: `villager_talker:villager/${n}`, pitch: 4 });
test('pack: each job its own sounds, children keep the game\'s', async () => {
  const { files } = await import('../js/pack.js'), { JOBS, WORK, GAME } = await import('../js/pack-mods.js'), ogg = new Uint8Array(4), lips = GAME.idle1.lips, clips = [{ to: 'talk', ogg, seconds: 2, lips, jobs: [] }, { to: 'talk', ogg, seconds: 3, lips, jobs: ['cartographer', 'farmer'] }, { to: 'yes', ogg, seconds: 1, lips, jobs: ['farmer'] }, { to: 'no', ogg, seconds: 1, lips }], game = (...n) => n.map((x) => ({ name: `mob/villager/${x}` }));
  const f = files({ name: 'T', off: ['idle2'], clips }, '', ogg), { str, read } = packed(f), s = read('assets/minecraft/sounds.json');
  assert.deepEqual(s['entity.villager.ambient'].sounds, ['mob/villager/idle1', 'mob/villager/idle3', own('talk1')], 'without mods: only what is for everyone'); assert.ok(!s['entity.villager.yes'], 'a sound for one job leaves the others alone'); assert.deepEqual(s['entity.villager.work_farmer'], { sounds: [own('talk2')] }, 'added to the game sounds, not instead');
  assert.match(str(`${ESF}yes.properties`), /^sounds\.1=2\nbaby\.1=true\nsounds\.2=3\nprofessions\.2=farmer/); assert.deepEqual(read(`${ESF}yes3.json`).sounds, [own('yes1')]); assert.match(str(`${CEM}.properties`), /models\.1=2\nprofessions\.1=cartographer\nmodels\.2=3\nprofessions\.2=farmer\nmodels\.3=1/);
  assert.deepEqual(read(`${ESF}ambient2.json`).sounds, game('idle1', 'idle3')); assert.deepEqual(read(`${ESF}no2.json`).sounds, game('no1', 'no2', 'no3')); assert.deepEqual(read(`${ESF}ambient3.json`).sounds, [{ name: 'villager_talker:villager/quiet' }]); assert.match(str(`${ESF}ambient.properties`), /baby\.2=false/);
  const still = files({ name: 'T', off: [], clips, set: { lips: false } }, '', ogg), q = packed(still); assert.ok(!Object.keys(still).some((n) => /emf|\.jem|quiet/.test(n)), 'lips off: no model at all'); assert.match(q.str(`${ESF}ambient.properties`), /baby\.1=true[^]*professions\.2=cartographer[^]*professions\.3=farmer/); assert.deepEqual(q.read(`${ESF}ambient4.json`).sounds, [own('talk1'), own('talk2')]);
  for (const all of [f, still, files({ name: 'T', off: ['yes1', 'yes2', 'yes3'], clips }, '', ogg)]) { // everything that is named exists, and a child never gets one of yours
    const { str: S, read: R } = packed(all), map = R('assets/minecraft/sounds.json'), check = (x) => { const n = x.name ?? x; if (n.startsWith('villager_talker:')) { assert.ok(all[`assets/villager_talker/sounds/${n.split(':')[1]}.ogg`], n); if (!n.endsWith('quiet')) assert.equal(x.pitch, 4, 'always the same speed'); } };
    for (const e of Object.values(map)) e.sounds.forEach(check); for (const n of Object.keys(all)) { if (n.startsWith(ESF) && n.endsWith('.json')) R(n).sounds.forEach(check); if (n.startsWith(ESF) && n.endsWith('.properties') && !n.includes('work_')) { assert.match(S(n), /^sounds\.1=2\nbaby\.1=true/); for (const x of R(n.replace('.properties', '2.json')).sounds) assert.ok(/^mob\/|quiet$/.test(x.name), x.name); } }
    for (const n of Object.keys(all).filter((k) => k.endsWith('.jem'))) for (const [, id] of S(n).matchAll(/(?:playsound|playingsound)\(([\w.]+)/g)) assert.ok(map[id] || /^entity\.villager\.(trade|yes|no|celebrate|hurt|death)$/.test(id), id);
  } assert.deepEqual(JOBS.filter((j) => !WORK[j]), ['nitwit', 'none']);
});
test('a voice keeps its speed and its sound in the game', async () => {
  const { halfSpeed, STEADY } = await import('../js/pack.js'); for (const random of [0.8, 1, 1.2, 1.7]) assert.equal(Math.max(0.5, Math.min(2, random * STEADY)), 2);
  for (const sr of [22050, 24000, 44100, 48000]) { const x = Float32Array.from({ length: sr }, (_, i) => 0.7 * Math.sin(2 * Math.PI * 3000 * i / sr)), y = halfSpeed(x, sr); assert.ok(y.sr >= 16000); assert.ok(Math.abs(y.x.length / (y.sr * 2) - 1) < 1e-3, 'one second at double speed'); let worst = 0; for (let i = 200; i < y.x.length - 200; i++) worst = Math.max(worst, Math.abs(y.x[i] - 0.7 * Math.sin(2 * Math.PI * 3000 * i / (y.sr * 2)))); assert.ok(worst < 0.02, `${sr}: ${worst}`); }
});
test('lips: shut in silence, round on "oh", wide on "s"', async () => {
  const { lipsOf } = await import('../js/pack-mods.js'), sr = 24000, x = Float32Array.from({ length: sr }, (_, i) => (i < 6000 ? 0 : i < 14000 ? 0.5 * Math.sin(i * 0.1) : i < 18000 ? 0.15 * Math.sin(i * 1.9) : 0)), { o, w } = lipsOf(x, sr);
  assert.equal(o.length, 13); assert.deepEqual(o.slice(0, 3), [0, 0, 0]); assert.ok(o[4] >= 9 && w[4] < 4); assert.ok(o[8] >= 4 && w[8] === 10); assert.deepEqual(o.slice(-4), [0, 0, 0, 0]);
});
test('faces: open only while that villager is heard, never a child, one at a time', async () => {
  const { village } = await import('./emf.js'), { moves, model, mouthPicture, GAME, LOOK, OFTEN } = await import('../js/pack-mods.js'), long = (n) => ({ o: [...Array.from({ length: n }, (_, i) => [6, 10, 0, 3][i % 4]), 0], w: [...Array.from({ length: n }, (_, i) => [0, 2, 0, 10][i % 4]), 0] });
  const lines = [{ id: 'a.b1', seconds: 2, lips: long(24) }, { id: 'a.b2', seconds: 3, lips: long(36) }, { id: 'a.b3', seconds: 14, lips: long(120) }], V = 'entity.villager.', sounds = { 'a.b1': 2, 'a.b2': 3, 'a.b3': 14, [`${V}yes`]: 0.9, [`${V}hurt`]: 0.5, [`${V}trade`]: 1.5 }, folk = [{}, { child: true }, { asleep: (t) => t > 90 }, {}];
  for (const style of Object.keys(LOOK)) for (const often of Object.keys(OFTEN)) for (const passes of [1, 2]) { // newer versions draw him twice for one picture
    let open = 0, heard = 0, most = 0, teeth = 0; const events = [{ at: 20, who: 0, id: `${V}yes` }, { at: 40, who: 3, id: `${V}hurt` }, { at: 60, who: 1, id: `${V}yes` }, { at: 75, who: 3, id: `${V}trade` }];
    const said = village(moves(lines, { style, often, own: { trade: { seconds: 1.5, lips: GAME.idle2.lips } } }), folk, { seconds: 240, sounds, events, passes, see: ({ t, who, pose: p, heard: h, any }) => {
      const shown = p['mouth.tz'] !== 0; if (shown) { assert.ok(h.length, `${who} at ${t}: open, but silent`); open++; } if (h.length && who !== 1) heard++; most = Math.max(most, Math.abs(p['head.rz'])); if (shown && p['teeth.sy'] > 0) teeth++;
      if (who === 1) assert.ok(!shown && p['face.tz'] === 0 && Math.abs(p['head.rz']) < 1e-6 && p['arms.rx'] === -0.75, 'a child is left alone');
      if (!any.length && t > 3 && p['face.tz'] === 0) for (const k of ['head.rz', 'body.rz', 'head.ty']) assert.ok(Math.abs(p[k]) < 0.06, k);
    } });
    assert.ok(!said.some((x) => x.who === 1), 'children say nothing'); assert.ok(!said.some((x) => x.who === 2 && x.at > 90.1), 'asleep: silent'); said.reduce((a, b) => { assert.ok(b.at >= a.at + sounds[a.id], 'one at a time'); return b; }); assert.ok(said.length >= (often === 'rare' ? 8 : 14), `${often}: ${said.length}`); assert.equal(new Set(said.map((x) => x.id)).size, 3); assert.ok(open > heard * 0.5, `${open} of ${heard}`); assert.ok(teeth > open * 0.1); assert.ok(style === 'calm' ? most < 0.3 : most > 0.3 && most < 0.6, `${style} ${most}`);
  }
  assert.ok(village(moves(lines.slice(0, 1)), [{}], { seconds: 60, sounds }).length > 2, 'one line only'); assert.equal(village(moves([]), [{}], { seconds: 5, sounds }).length, 0);
  // nothing is drawn outside his head until a line moves it there
  const walk = (ps, z = 0) => ps.forEach((p) => { for (const b of p.boxes ?? []) assert.ok(z + p.translate[2] + b.coordinates[2] > -4, `${p.id} pokes out`); walk(p.submodels ?? [], z + p.translate[2]); }); walk(model(lines).models[0].submodels); assert.deepEqual([...mouthPicture().slice(1, 4)], [80, 78, 71]);
});
test('an old pack opens again: sounds, jobs, removed sounds, speed', async () => {
  const { files, zip } = await import('../js/pack.js'), { readPack, oggRate, NOTE } = await import('../js/pack-open.js'), { deflateRawSync } = await import('node:zlib'), enc = (x) => new TextEncoder().encode(typeof x === 'string' ? x : JSON.stringify(x)), A = 'assets/minecraft/', plain = async (p) => Promise.all(p.clips.map(async ({ to, jobs, speed, get }) => [to, jobs, speed, (await get())[0]]));
  const made = (set) => files({ name: 'Été', off: ['idle1', 'death'], set, clips: [{ to: 'talk', name: 'Hi', ogg: Uint8Array.of(1), seconds: 1 }, { to: 'talk', name: 'Fish', ogg: Uint8Array.of(2), seconds: 1, jobs: ['fisherman', 'nitwit'] }, { to: 'yes', name: 'Yep', ogg: Uint8Array.of(3), seconds: 1, jobs: ['farmer'] }, { to: 'no', name: 'No', ogg: Uint8Array.of(4), seconds: 1 }] }, 'by', Uint8Array.of(9));
  const want = [['no', [], 2, 4], ['talk', [], 2, 1], ['talk', ['fisherman', 'nitwit'], 2, 2], ['yes', ['farmer'], 2, 3]], byName = (a, b) => `${a[0]}${a[3]}`.localeCompare(`${b[0]}${b[3]}`);
  for (const lips of [true, false]) for (const note of [true, false]) { const f = made({ lips, style: 'calm' }); if (!note) delete f[NOTE]; const p = await readPack(zip(f)); assert.equal(p.name, 'Été'); assert.deepEqual(p.off, ['idle1', 'death']); assert.deepEqual((await plain(p)).sort(byName), want, `lips ${lips}, note ${note}`); assert.equal(p.set.lips ?? true, lips); if (note) { assert.equal(p.set.style, 'calm'); assert.deepEqual(p.clips.map((c) => c.name), ['Hi', 'Fish', 'Yep', 'No']); } }
  const first = await readPack(zip({ 'My pack/pack.mcmeta': enc({ pack: { description: '§aOld\nx' } }), ['My pack/' + A + 'sounds.json']: enc({ 'entity.villager.ambient': { replace: true, sounds: ['mob/villager/idle2', 'hrmm:villager/talk1', { name: 'hrmm:gone' }] } }), 'My pack/assets/hrmm/sounds/villager/talk1.ogg': Uint8Array.of(7), ['My pack/' + A + 'sounds/mob/villager/hit2.ogg']: Uint8Array.of(8) })); // 0.24, in a folder, and a pack that swaps the game's files
  assert.equal(first.name, 'Old'); assert.deepEqual(first.off, ['idle1', 'idle3', 'hit2']); assert.deepEqual(await plain(first), [['talk', [], 1, 7], ['hurt', [], 1, 8]]);
  const body = enc('{"pack":{"description":"Small"}}'), small = deflateRawSync(body), z = zip({ 'pack.mcmeta': small }), at = new DataView(z.buffer), dir = at.getUint32(z.length - 6, true); at.setUint16(8, 8, true); at.setUint16(dir + 10, 8, true); assert.equal((await readPack(z)).name, 'Small'); // squeezed, as other programs do
  await assert.rejects(readPack(enc('not a zip at all, just some words'))); const ogg = new Uint8Array(60); ogg.set(enc('\u0001vorbis'), 28); new DataView(ogg.buffer).setUint32(40, 24000, true); assert.equal(oggRate(ogg), 24000);
});
