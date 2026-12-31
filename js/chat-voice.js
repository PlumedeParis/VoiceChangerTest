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
// Breaks an answer into parts, so he starts talking while the rest is still being made.
export function breaths(text) { const out = []; for (const s of text.match(/[^.!?…]+[.!?…]*[»"”]?\s*/g) ?? [text]) { const last = out[out.length - 1]; if (last && last.length < (out.length > 1 ? 70 : 22)) out[out.length - 1] += s; else out.push(s); } return out.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s)); }
export async function* talk(text, lang, kit, model, singer, params) { for (const part of breaths(text)) { const x = await speak(part, lang, kit); yield { part, ...villager(x, SAY_RATE, model, singer, params) }; } }
