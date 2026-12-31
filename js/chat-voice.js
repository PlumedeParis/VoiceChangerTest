// The chat's voice: a plain reading voice says the answer, and the Instant villager turns it into his own.
import { NewsEngine } from './ai.js';
import { speak, SAY_RATE } from './say.js';
export const CHAT_RATE = 48000;
const FRAME = 480; // one mouth position every 10 ms
export function villager(x, from, model, singer, params = {}) { // not live: as fast as this device can
  const e = new NewsEngine(CHAT_RATE, model, singer), late = e.latency, step = from / CHAT_RATE, n = Math.floor(x.length / step), z = new Float32Array(Math.ceil((n + late) / 128) * 128), y = new Float32Array(z.length); Object.assign(e.params, params, { hum: 0.1 });
  for (let i = 0; i < n; i++) { const p = i * step, a = Math.floor(p); z[i] = 0.9 * (x[a] + ((x[a + 1] ?? 0) - x[a]) * (p - a)); }
  const k = Math.ceil(n / FRAME) + 1, track = { step: FRAME / CHAT_RATE, level: new Float32Array(k), mouth: new Float32Array(k), f0: new Float32Array(k).fill(103) };
  for (let i = 0; i < z.length; i += 128) { e.process(z.subarray(i, i + 128), y.subarray(i, i + 128)); const at = Math.floor((i - late) / FRAME); if (at >= 0 && at < k) { track.level[at] = e.level; track.mouth[at] = e.mouth; track.f0[at] = e.f0; } }
  for (let i = 1; i < k; i++) if (!track.level[i] && track.f0[i] === 103) { track.level[i] = track.level[i - 1] * 0.7; track.mouth[i] = track.mouth[i - 1] * 0.7; track.f0[i] = track.f0[i - 1]; }
  return { audio: y.slice(late, late + n), track };
}
// A reading voice only knows real words. Stretched words get their normal length ("noooo" -> "no"),
// and noises ("hrmm", "orgggg", "grrr") become his own real grunts.
const DOUBLE = /^(cool|good|food|boom|soon|moon|too|see|need|feel|free|sweet|week|look|book|door|bee|tree|three|deep|sleep|keep|feet|room|zoom|poor|wood|foot|loot|ooh|all|well|hello|will|kill|full|off|stuff|yes+|boss|pass|less|class|creeper|really|happy|sorry|pretty|funny|elle|belle|quelle|bonne|homme|comme|merci+)$/;
const SOUND = /^(h*[hr]+[hr]*m+h*|h+m+|m{2,}h*|h+u+h+|u+h+|u+h+m+|e+r+m+|h+e+h*u+|e+u+h+|[ao]+r+g+h*|u+r*g+h*|g+r+|b+r{2,}|p+f+t*|p+s+t+|t+s+k+|s+h{2,}|z{2,}|b+l+[ea]+h+|b+[ea]+u*r+k+|w+a+h+|r+a+w*r+|e{3,}h*|u{3,}h*|e+h{2,}|a+[iï]+e+|o+u+f+|b+a+h+|b+o+f+|h+i+c+)$/;
const plainWord = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function noiseOf(word) { // 'huh', 'hrmm' (the long one), or nothing
  const w = plainWord(word); if (/^(ah|oh|eh|ha|he|hm|um|uh|ooh|aah|ouh|eau|oui|ouais|ouai|euh)$/.test(w) && !/^(uh|um|hm|euh)$/.test(w)) return null;
  if (/^(a+h*|o+h*)$/.test(w)) return null; // "Ah!" and "Oh!" he can say
  if (SOUND.test(w) || (/(.)\1\1/.test(w) && !/[aeiouy]/.test(w)) || (/^[b-df-hj-np-tv-xz]{5,}$/.test(w))) return w.length > 4 || /r/.test(w) ? 'hrmm' : 'huh'; return null;
}
export function calm(word) { // "whaaaat" -> "what", "hahahaha" -> "ha ha"
  if (/^[IVX]+$/.test(word)) return word;
  if (word.length > 2 && word === word.toUpperCase() && /[AEIOUY]/i.test(plainWord(word)) && !/^([IVX]+|USA|DNA|URL|VIP|ISO|UFO|HUD|EXP|USB|FAQ|APK|AFK|IRL)$/.test(word)) word = word.toLowerCase(); // CAPITALS would be spelled out
  const l = plainWord(word); if (/^a+h{2,}$|^a{2,}h*$/.test(l)) return 'Ah'; if (/^o+h{2,}$|^o{3,}h*$/.test(l)) return 'Oh'; if (/^(ha|ah){3,}h?$|^(hé|he|eh){3,}h?$|^(hi|ih){3,}h?$/.test(l)) return l.includes('a') ? 'ha ha ha' : l.includes('i') ? 'hi hi hi' : 'he he he'; if (!/(\p{L})\1\1/iu.test(word)) return word;
  const one = word.replace(/(\p{L})\1{2,}/giu, '$1'), two = word.replace(/(\p{L})\1{2,}/giu, '$1$1'); return DOUBLE.test(plainWord(two)) ? two : one;
}
export function script(text, most = 170) {
  const out = []; let some = ''; const flush = () => { for (const x of some.match(/(?:[^.!?…]|[.!?…](?!\s|$|[»"”.!?…]))+[.!?…]*[»"”]?\s*|[.!?…]+\s*/g) ?? []) { const l = out[out.length - 1]; if (l?.say && l.say.length + x.length < most) l.say += x; else if (/[\p{L}\p{N}]/u.test(x)) out.push({ say: x }); } some = ''; };
  let drop = false; for (const m of text.matchAll(/[\p{L}\p{M}]+|[^\p{L}\p{M}]+/gu)) { if (!/\p{L}/u.test(m[0])) { some += drop ? m[0].replace(/^[\s.,!?…:;*~-]+/, '') : m[0]; drop = false; continue; } const n = noiseOf(m[0]); if (n) { flush(); if (out[out.length - 1]?.noise !== n || !m.index || out.length < 6) out.push({ noise: n }); drop = true; } else { some += calm(m[0]); drop = false; } } flush();
  for (const p of out) if (p.say) { p.say = p.say.trim().replace(/^[«"»”,\s]+/, '').replace(/[,;:]$/, '.'); p.say = p.say.replace(/\b3114\b/g, '31 14').replace(/(?<=\p{L} )(II|III|IV)\b/gu, (r) => ({ II: 2, III: 3, IV: 4 })[r]); p.say = p.say[0].toUpperCase() + p.say.slice(1); } return out;
}
// The reading voice leaves holes of up to 1.5 s. Keep only a short breath.
export function tighten(x, sr, most = 0.16, edge = 0.05) {
  const w = Math.round(sr / 100), n = Math.floor(x.length / w), loud = new Float32Array(n); let top = 0; for (let i = 0; i < n; i++) { let e = 0; for (let j = i * w; j < (i + 1) * w; j++) e += x[j] * x[j]; loud[i] = Math.sqrt(e / w); top = Math.max(top, loud[i]); }
  const on = Array.from(loud, (v) => v > top * 0.02), first = on.indexOf(true), last = on.lastIndexOf(true); if (first < 0) return x.slice(0, 0); const keep = []; const add = (a, b) => keep.push([Math.max(0, a) * w, Math.min(n, b) * w]);
  const E = Math.round(edge * 100), M = Math.round(most * 100); let from = first - E; for (let i = first; i <= last; i++) if (!on[i]) { let j = i; while (!on[j]) j++; if (j - i > M) { add(from, i + (M >> 1)); from = j - (M - (M >> 1)); } i = j; } add(from, last + 1 + E);
  const fade = Math.round(sr * 0.004), out = new Float32Array(keep.reduce((s, [a, b]) => s + b - a, 0)); let at = 0; for (const [a, b] of keep) { for (let i = a; i < b; i++) out[at + i - a] = x[i] * Math.min(1, (i - a + 1) / fade, (b - i) / fade); at += b - a; } return out;
}
// His recorded answers: { text: { bytes: an Opus sound, track: how his mouth moves } }
export function readLines(all) { const n = new DataView(all.buffer, all.byteOffset).getUint32(0, true), list = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))), out = {}; let at = 4 + n; for (const [text, size, step, level, mouth, f0] of list) { out[text] = { bytes: all.subarray(at, at + size), track: { step, level: level.map((v) => v / 99), mouth: mouth.map((v) => v / 99), f0 } }; at += size; } return out; }
// One of his noises as plain sound; a villager's own voice, so it stays in character.
export const kinds = (bank, kind) => (bank ?? []).filter((g) => (g.x.length / g.rate > 0.7) === (kind === 'hrmm'));
export function noise(kind, bank, sr) { const list = kinds(bank, kind); if (!list.length) return new Float32Array(sr * 0.2); const g = list[Math.floor(Math.random() * list.length)], k = g.rate / sr; return Float32Array.from({ length: Math.floor((g.x.length - 2) / k) }, (_, i) => { const p = i * k, a = Math.floor(p); return (g.x[a] + (g.x[a + 1] - g.x[a]) * (p - a)) * 1.2; }); }
