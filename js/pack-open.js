// Opens a villager resource pack (.zip) again: ours from any version, and other packs that change villager sounds.
// Packs made from 0.29 on carry a small note with names and settings; for the rest we read the same files the game and the mods read.
import { MOMENTS } from './pack.js';
import { JOBS } from './pack-mods.js';
export const NOTE = 'villager-talker.json';
const BIG = 64e6, MANY = 20000, say = new TextDecoder(); // limits, so a broken or nasty file cannot fill the device
export function unzip(bytes) { // name -> how to get its bytes; nothing is unpacked before it is needed
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), bad = () => { throw new Error('not a zip'); }; let e = bytes.length - 22; while (e >= 0 && e > bytes.length - 65558 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0 || d.getUint32(e, true) !== 0x06054b50) bad(); const n = d.getUint16(e + 10, true), out = new Map(); let at = d.getUint32(e + 16, true); if (n > MANY) bad();
  for (let i = 0; i < n; i++) {
    if (at + 46 > bytes.length || d.getUint32(at, true) !== 0x02014b50) bad(); const flags = d.getUint16(at + 8, true), how = d.getUint16(at + 10, true), size = d.getUint32(at + 20, true), len = d.getUint16(at + 28, true), from = d.getUint32(at + 42, true), name = say.decode(bytes.subarray(at + 46, at + 46 + len)).replace(/\\/g, '/');
    if (!name.endsWith('/')) out.set(name, async () => {
      if (flags & 1 || (how !== 0 && how !== 8) || from + 30 > bytes.length) bad(); const a = from + 30 + d.getUint16(from + 26, true) + d.getUint16(from + 28, true), raw = bytes.subarray(a, a + size); if (!how) return raw;
      const r = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), got = []; let sum = 0; for (;;) { const { done, value } = await r.read(); if (done) break; if ((sum += value.length) > BIG) { r.cancel(); bad(); } got.push(value); }
      const x = new Uint8Array(sum); let o = 0; for (const g of got) { x.set(g, o); o += g.length; } return x;
    }); at += 46 + len + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
  } return out;
}
const clean = (s, n) => (typeof s === 'string' ? s.replace(/§./g, '').split('\n')[0].trim().slice(0, n) : '');
const setOf = (s) => ({ ...(typeof s?.lips === 'boolean' ? { lips: s.lips } : {}), ...(['calm', 'lively'].includes(s?.style) ? { style: s.style } : {}), ...(['rare', 'normal', 'often'].includes(s?.often) ? { often: s.often } : {}) });
// gives { name, off, set, clips: [{ to, name, jobs, speed, get }] }; speed: how many times faster the game plays that file
export async function readPack(bytes) {
  const zip = unzip(bytes), meta = [...zip.keys()].filter((n) => /(^|\/)pack\.mcmeta$/.test(n)).sort((a, b) => a.length - b.length)[0], top = meta ? meta.slice(0, -11) : ''; // some packs sit in a folder inside the zip
  const has = (n) => zip.has(top + n), get = (n) => zip.get(top + n)(), text = async (n) => (has(n) ? say.decode(await get(n)).replace(/^\uFEFF/, '') : ''), json = async (n) => { try { return JSON.parse(await text(n)); } catch { return null; } };
  const olds = MOMENTS.flatMap((m) => m.old), moment = (e) => MOMENTS.find((m) => m.events.includes(e)), note = await json(NOTE), about = (await json('pack.mcmeta'))?.pack?.description, name = clean(note?.name, 40) || clean(typeof about === 'string' ? about : about?.text, 40);
  if (Array.isArray(note?.clips)) return { name, off: olds.filter((o) => note.off?.includes?.(o)), set: setOf(note.set), clips: note.clips.filter((c) => MOMENTS.some((m) => m.id === c?.to) && typeof c.file === 'string' && has(c.file)).map((c) => ({ to: c.to, name: clean(c.name, 60) || c.to, jobs: JOBS.filter((j) => c.jobs?.includes?.(j)), speed: 2, get: () => get(c.file) })) };
  const sounds = (await json('assets/minecraft/sounds.json')) ?? {}, clips = new Map(), off = new Set(), V = 'entity.villager.';
  const file = (s) => { const n = typeof s === 'string' ? s : s?.name; if (typeof n !== 'string') return null; const [space, path] = n.includes(':') ? n.split(':') : ['minecraft', n]; return { space, path, at: `assets/${space}/sounds/${path}.ogg`, speed: Math.max(0.5, Math.min(2, Number(s.pitch) || 1)) }; };
  const list = (e) => (Array.isArray(sounds[e]?.sounds) ? sounds[e].sounds : []);
  const add = (m, s, job) => { // heard by everyone once, or only by some jobs
    if (s?.type === 'event') return; const f = file(s); if (!f || !has(f.at) || /(^|\/)quiet$/.test(f.path)) return; const k = `${m.id} ${f.at}`, c = clips.get(k) ?? { to: m.id, name: f.path.split('/').pop(), jobs: new Set(), all: false, speed: f.speed, get: () => get(f.at) }; if (job) c.jobs.add(job); else c.all = true; clips.set(k, c);
  };
  for (const m of MOMENTS) {
    for (const o of m.old) if (has(`assets/minecraft/sounds/mob/villager/${o}.ogg`)) { off.add(o); add(m, `mob/villager/${o}`); } // his own file in place of the game's
    for (const e of m.events) { const s = list(V + e); if (sounds[V + e]?.replace) for (const o of m.old) if (!s.some((x) => file(x)?.path === `mob/villager/${o}`)) off.add(o); s.forEach((x) => add(m, x)); }
  }
  const rules = async (n) => { const r = {}; for (const [, k, i, v] of (await text(n)).matchAll(/^\s*(\w+)\.(\d+)\s*=\s*(.*?)\s*$/gm)) (r[i] ??= {})[k] = v; return Object.values(r).map((x) => ({ ...x, jobs: JOBS.filter((j) => (x.professions ?? '').split(/\s+/).includes(j)) })).filter((x) => x.jobs.length); };
  for (const m of MOMENTS) for (const e of m.events) for (const r of await rules(`assets/minecraft/esf/entity/villager/${e}.properties`)) for (const s of (await json(`assets/minecraft/esf/entity/villager/${e}${r.sounds}.json`))?.sounds ?? []) for (const j of r.jobs) add(m, s, j);
  const cem = 'assets/minecraft/emf/cem/villager'; for (const r of await rules(`${cem}.properties`)) for (const [, id] of (await text(`${cem}${r.models}.jem`)).matchAll(/playsound\(([\w.]+)/g)) for (const s of list(id)) for (const j of r.jobs) add(MOMENTS[0], s, j);
  for (const j of JOBS) for (const s of list(`${V}work_${j}`)) add(MOMENTS[0], s, j);
  const all = [...clips.values()].map((c) => ({ ...c, jobs: c.all ? [] : JOBS.filter((j) => c.jobs.has(j)) })); return { name, off: olds.filter((o) => off.has(o)), set: has('assets/minecraft/esf/entity/villager/ambient.properties') && !has(`${cem}.jem`) ? { lips: false } : {}, clips: all };
}
export function oggRate(b) { // written in the first lines of every Ogg Vorbis file
  const h = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let i = 27; i + 16 < Math.min(b.length, 400); i++) if (b[i] === 1 && say.decode(b.subarray(i + 1, i + 7)) === 'vorbis') { const r = h.getUint32(i + 12, true); return r >= 8000 && r <= 96000 ? r : 48000; } return 48000;
}
