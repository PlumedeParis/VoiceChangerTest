// A small, strict copy of how EMF reads an animation line (its rules, our code): true/false and numbers never mix,
// && and || have the same rank, and a name or a function it does not know is refused. In the game one refused line stops them all.
const SEES = { age: 'n', time: 'n', frame_time: 'n', distance: 'n', hurt_time: 'n', death_time: 'n', is_child: 'b', is_hovered: 'b' };
const FN = { sin: 1, cos: 1, floor: 1, random: [0, 1], clamp: 3, min: [2, 99], max: [2, 99], keyframe: [3, 999], keyframeloop: [3, 999] }, WORDS = { playsound: 'sbnnnn', playingsound: 's', nbt: 'ss' };
const RANK = [['*', '/', '%'], ['+', '-'], ['==', '!=', '<', '<=', '>', '>='], ['&&', '||']];
export function read(text, parts) {
  const tk = text.match(/\d+(?:\.\d+)?|[a-zA-Z_][\w.]*(?::\w+)?|&&|\|\||[<>=!]=|[-+*/%<>!(),]/g); let p = 0; if (tk.join('') !== text.replace(/\s/g, '')) throw new Error(`strange sign in ${text}`);
  const bad = (m) => { throw new Error(`${m} in: ${text}`); }, need = (x, type) => (x.type === type ? x : bad(`expected ${type}`));
  const list = () => { const out = []; p++; while (tk[p] !== ')') { out.push(expr()); if (tk[p] === ',') p++; else if (tk[p] !== ')') bad('missing )'); } p++; return out; };
  function one() {
    const t = tk[p++]; if (t === '-') { const x = need(one(), 'n'); return { type: 'n', run: (c) => -x.run(c) }; } if (t === '!') { const x = need(one(), 'b'); return { type: 'b', run: (c) => !x.run(c) }; }
    if (t === '(') { const x = expr(); if (tk[p++] !== ')') bad('missing )'); return x; } if (/^\d/.test(t)) return { type: 'n', run: () => Number(t) }; if (t === 'true' || t === 'false') return { type: 'b', run: () => t === 'true' };
    if (!/^[a-z]/i.test(t ?? '')) bad(`stray ${t}`);
    if (tk[p] !== '(') { const type = SEES[t] ?? (/^(global_)?varb\.\w+$/.test(t) ? 'b' : /^(global_)?var\.\w+$/.test(t) ? 'n' : /^\w+\.[trs][xyz]$/.test(t) && parts.has(t.split('.')[0]) ? 'n' : bad(`unknown ${t}`)); return { type, run: (c) => c.get(t) }; }
    if (WORDS[t]) { const w = WORDS[t], args = []; p++; for (const k of w) { if (k === 's') { let s = ''; while (tk[p] !== ',' && tk[p] !== ')') s += tk[p++]; args.push({ run: () => s }); } else args.push(need(expr(), k)); if (tk[p] === ',') p++; } if (tk[p++] !== ')') bad('too much'); return { type: 'b', run: (c) => c[t](...args.map((a) => a.run(c))) }; }
    const a = list(); if (t === 'if' || t === 'ifb') { const type = t === 'if' ? 'n' : 'b'; if (a.length < 3 || a.length % 2 === 0) bad('if'); a.forEach((x, i) => need(x, i < a.length - 1 && i % 2 === 0 ? 'b' : type)); return { type, run: (c) => { for (let i = 0; i + 1 < a.length; i += 2) if (a[i].run(c)) return a[i + 1].run(c); return a.at(-1).run(c); } }; }
    const n = FN[t] ?? bad(`unknown ${t}()`), [lo, hi] = [n].flat().length > 1 ? n : [n, n]; if (a.length < lo || a.length > hi) bad(`${t} takes ${n}`); a.forEach((x) => need(x, 'n')); return { type: 'n', run: (c) => c[t](...a.map((x) => x.run(c))) };
  }
  function expr() {
    const x = [one()], ops = []; while (RANK.flat().includes(tk[p])) { ops.push(tk[p++]); x.push(one()); }
    RANK.forEach((rank, r) => { for (let i = 0; i < ops.length;) { if (!rank.includes(ops[i])) { i++; continue; } const o = ops[i], k = r === 3 ? 'b' : 'n', a = need(x[i], k), b = need(x[i + 1], k); x.splice(i, 2, { type: r > 1 ? 'b' : 'n', run: (c) => DO[o](a.run(c), b.run(c)) }); ops.splice(i, 1); } }); return x[0];
  }
  const out = expr(); if (p !== tk.length) bad('left over'); return out;
}
const DO = { '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b, '+': (a, b) => a + b, '-': (a, b) => a - b, '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '&&': (a, b) => a && b, '||': (a, b) => a || b };
const frames = (k, a) => { const i = Math.floor(k); if (i >= a.length - 1) return a.at(-1); if (i <= 0) return a[0]; const t = k - i, [x, y, z, w] = [a[i - 1], a[i], a[i + 1], a[Math.min(a.length - 1, i + 2)]]; return 0.5 * (2 * y + (z - x) * t + (2 * x - 5 * y + 4 * z - w) * t * t + (3 * y - x - 3 * z + w) * t ** 3); };
const noise = (v) => { const b = new Int32Array(new Float32Array([v]).buffer)[0]; let x = b ^ 61 ^ (b >> 16); x = (x + (x << 3)) | 0; x ^= x >> 4; x = Math.imul(x, 668265261); return Math.abs(x ^ (x >> 15)) / 2147483648; };
export const MATH = { sin: Math.sin, cos: Math.cos, floor: Math.floor, min: Math.min, max: Math.max, clamp: (v, a, b) => Math.max(a, Math.min(b, v)), keyframe: (k, ...a) => frames(k, a), keyframeloop: (k, ...a) => frames(k % a.length, a) };
// folk: [{ child, asleep: (t) => …, extra }]; events: [{ at, who, id }]; gives every picture to see()
export function village(lines, folk, { seconds, sounds, events = [], fps = 30, passes = 1, see }) {
  const parts = new Set(['head', 'body', 'arms', 'nose', 'mouth', 'hole', 'teeth', 'tongue', 'face', 'eye1', 'eye2', 'pupil1', 'pupil2', 'brow1', 'brow2']), prog = Object.entries(lines).map(([k, e]) => { const x = read(e, parts), type = /^(global_)?varb\./.test(k) ? 'b' : 'n'; if (x.type !== type) throw new Error(`${k} is not ${type}: ${e}`); return [k, x]; });
  let seed = 7, T = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, playing = [], global = {}, mem = folk.map(() => ({})), last = {}; const said = [];
  for (let f = 0; f < seconds * fps; f++) {
    T = f / fps; for (const e of events) if (!e.done && e.at <= T) { e.done = true; playing.push({ id: e.id, who: e.who, from: T, to: T + sounds[e.id] }); } for (let i = playing.length; i--;) if (Math.max(playing[i].to, playing[i].from + 1) < T) playing.splice(i, 1); // the game remembers a short sound for a second
    folk.forEach((me, who) => { for (let n = 0; n < passes; n++) {
      const hit = events.some((e) => e.who === who && /hurt/.test(e.id) && T >= e.at && T < e.at + 0.5), now = { age: T * 20 + who * 731, time: 500 + T * 20, frame_time: 1 / fps, distance: 3 + who, hurt_time: hit ? 5 : 0, death_time: 0, is_child: !!me.child, is_hovered: events.some((e) => e.who === who && T >= e.at - 0.1 && T < e.at + 0.2) };
      const store = (k) => (k.startsWith('global_') ? global : mem[who]), pose = {};
      const c = { ...MATH, random: (s) => (s === undefined ? rnd() : noise(s)), nbt: () => !!me.asleep?.(T), playingsound: (id) => playing.some((p) => p.id === id), get: (k) => now[k] ?? pose[k] ?? store(k)[k] ?? (/varb\./.test(k) ? false : /\.s[xyz]$/.test(k) ? 1 : 0),
        playsound: (id, go) => { const tick = Math.floor(T * 20); if (!go || last[id] === tick) return false; if (!sounds[id]) throw new Error(`no sound ${id}`); last[id] = tick; playing.push({ id, who, from: T, to: T + sounds[id] }); said.push({ id, who, at: T }); return true; } };
      for (const [k, x] of prog) { const v = x.run(c); if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`${k} is ${v}`); if (/^(global_)?varb?\./.test(k)) store(k)[k] = v; else pose[k] = v; }
      if (n === passes - 1) see?.({ t: T, who, pose, mem: mem[who], heard: playing.filter((p) => p.who === who && T < p.to), any: playing });
    } });
  }
  return said;
}
