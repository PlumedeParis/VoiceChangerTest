// Makes a Minecraft (Java Edition) resource pack with your own villager sounds.
// Names and files checked against the game's own sounds.json in 1.20, 1.21.8 and 26.4.1.
import { GAME, JOBS, WORK, model, mouthPicture } from './pack-mods.js';
export const MOMENTS = [
  { id: 'talk', name: 'Talking', hint: 'Now and then, all day long', events: ['ambient'], old: ['idle1', 'idle2', 'idle3'] },
  { id: 'trade', name: 'Trading', hint: 'While you look at his trades', events: ['trade'], old: ['haggle1', 'haggle2', 'haggle3'] },
  { id: 'yes', name: 'Yes', hint: 'When a trade works', events: ['yes', 'celebrate'], old: ['yes1', 'yes2', 'yes3'] },
  { id: 'no', name: 'No', hint: 'When he refuses', events: ['no'], old: ['no1', 'no2', 'no3'] },
  { id: 'hurt', name: 'Hurt', hint: 'When he is hit', events: ['hurt'], old: ['hit1', 'hit2', 'hit3', 'hit4'] },
  { id: 'dead', name: 'Dying', hint: 'When he dies', events: ['death'], old: ['death'] },
];
const FIRST = 15, LAST = 999; // pack numbers: 15 is Minecraft 1.20; the end is left open, so newer versions accept it too
// pack: { name, off: ['idle1', …], clips: [{ to, ogg, seconds, lips, jobs: ['farmer', …] or none for everyone }], set: { lips, style, often } }, quiet: a silent sound
export function files(pack, about = '', quiet = new Uint8Array()) {
  const json = (x) => new TextEncoder().encode(JSON.stringify(x, null, 1)), text = (l) => new TextEncoder().encode(`${l.join('\n')}\n`), out = {}, sounds = {}, off = new Set(pack.off), V = 'entity.villager.', esf = 'assets/minecraft/esf/entity/villager/', count = {}, set = { lips: true, style: 'lively', often: 'normal', ...pack.set };
  out['pack.mcmeta'] = json({ pack: { description: `${pack.name}${about ? `\n${about}` : ''}`, pack_format: FIRST, supported_formats: [FIRST, LAST], min_format: FIRST, max_format: LAST } });
  const clips = pack.clips.map((c) => { const n = (count[c.to] = (count[c.to] ?? 0) + 1), path = `villager/${c.to}${n}`; out[`assets/villager_talker/sounds/${path}.ogg`] = c.ogg; return { ...c, jobs: c.jobs ?? [], id: `villager_talker.${c.to}${n}`, sound: { name: `villager_talker:${path}`, pitch: STEADY, ...(c.seconds > 10 ? { stream: true } : {}) } }; });
  const named = (name) => ({ name }), working = JOBS.filter((j) => clips.some((c) => c.jobs.includes(j))), silence = 'villager_talker:villager/quiet', hush = () => { out['assets/villager_talker/sounds/villager/quiet.ogg'] = quiet; return [named(silence)]; };
  for (const m of MOMENTS) {
    const here = clips.filter((c) => c.to === m.id), all = here.filter((c) => !c.jobs.length), jobs = working.filter((j) => here.some((c) => c.jobs.includes(j))), left = m.old.filter((o) => !off.has(o)).map((o) => `mob/villager/${o}`), self = set.lips && m.id === 'talk';
    const changed = all.length || left.length < m.old.length; if (!changed && !jobs.length && !self) continue; // untouched: the game's own
    for (const e of m.events) {
      if (changed) sounds[V + e] = { replace: true, subtitle: `subtitles.${V}${e}`, sounds: [...left, ...all.map((c) => c.sound)] };
      // with the mods, the first rule that fits wins: children keep the game's own sounds, then each job, then everyone
      const rules = [], put = (when, list) => { const n = rules.length + 1; rules.push([`sounds.${n}=${n + 1}`, `${when[0]}.${n}=${when[1]}`]); out[`${esf}${e}${n + 1}.json`] = json({ sounds: list }); };
      put(['baby', 'true'], left.length ? left.map(named) : hush());
      if (self) put(['baby', 'false'], hush()); // he starts his lines from his model: or he would talk twice
      else for (const j of jobs) put(['professions', j], here.filter((c) => !c.jobs.length || c.jobs.includes(j)).map((c) => c.sound));
      out[`${esf}${e}.properties`] = text(rules.flat());
    }
  }
  const talk = clips.filter((c) => c.to === 'talk'), line = (c) => ({ id: c.id, seconds: c.seconds, lips: c.lips ?? GAME.idle2.lips }), speak = (id, sound) => { sounds[id] = { subtitle: `subtitles.${V}ambient`, sounds: [sound] }; };
  // without the mods, a job can only be told apart while he works: his lines are heard there too
  for (const j of working.filter((k) => WORK[k])) { const own = talk.filter((c) => c.jobs.includes(j)); if (!own.length) continue; const e = `work_${j}`; sounds[V + e] = { sounds: own.map((c) => c.sound) }; out[`${esf}${e}.properties`] = text(['sounds.1=2']); out[`${esf}${e}2.json`] = json({ sounds: WORK[j] }); }
  if (set.lips) { // with the mods: lips, and each villager starts his own lines
    const old = MOMENTS[0].old.filter((o) => !off.has(o)), game = old.map((o) => ({ id: `villager_talker.${o}`, ...GAME[o] })), cem = 'assets/minecraft/emf/cem/villager', hears = (c, j) => !c.jobs.length || c.jobs.includes(j);
    old.forEach((o) => speak(`villager_talker.${o}`, `mob/villager/${o}`)); for (const c of talk) speak(c.id, c.sound);
    const body = (first, j) => { // a moment with a single sound: his lips say exactly that one
      const own = {}; for (const m of MOMENTS.slice(1)) { const mine = clips.filter((c) => c.to === m.id && hears(c, j)), alone = mine.some((c) => c.jobs.length) || m.old.every((o) => off.has(o)); if (alone && mine.length === 1) for (const e of m.events) own[e] = line(mine[0]); }
      return json(model([...first, ...talk.filter((c) => hears(c, j)).map(line)], { ...set, own }));
    };
    out[`${cem}.jem`] = body(game, null); working.forEach((j, i) => { out[`${cem}${i + 2}.jem`] = body(talk.some((c) => c.jobs.includes(j)) ? [] : game, j); });
    if (working.length) out[`${cem}.properties`] = text([...working.flatMap((j, i) => [`models.${i + 1}=${i + 2}`, `professions.${i + 1}=${j}`]), `models.${working.length + 1}=1`]);
    out['assets/villager_talker/textures/entity/mouth.png'] = mouthPicture();
  }
  out['villager-talker.json'] = json({ about: 'The game ignores this file. villager-talker reads it when you open the pack there again.', name: pack.name, off: [...off], set, clips: clips.map((c) => ({ to: c.to, name: c.name ?? c.to, jobs: c.jobs, file: `assets/villager_talker/sounds/${c.sound.name.split(':')[1]}.ogg` })) });
  out['assets/minecraft/sounds.json'] = json(sounds); return out;
}
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export const crc = (b) => { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(all) { // a plain .zip; sound is already small, so nothing is squeezed again
  const parts = [], dir = []; let at = 0; const names = new TextEncoder();
  for (const [name, data] of Object.entries(all)) {
    const n = names.encode(name), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46)), sum = crc(data);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true); h.setUint32(14, sum, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, n.length, true);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 0x21, true); d.setUint32(16, sum, true); d.setUint32(20, data.length, true); d.setUint32(24, data.length, true); d.setUint16(28, n.length, true); d.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), n, data); dir.push(new Uint8Array(d.buffer), n); at += 30 + n.length + data.length;
  }
  const size = dir.reduce((n, x) => n + x.length, 0), end = new DataView(new ArrayBuffer(22)), many = Object.keys(all).length; end.setUint32(0, 0x06054b50, true); end.setUint16(8, many, true); end.setUint16(10, many, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22); let o = 0; for (const x of [...parts, ...dir, new Uint8Array(end.buffer)]) { out.set(x, o); o += x.length; } return out;
}
export function tidyClip(x, sr) { // no silence around it, and as loud as the game's own sounds
  let top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); if (top < 0.003) return null; const quiet = top * 0.02, pad = Math.round(sr * 0.03); let a = 0, b = x.length - 1; while (Math.abs(x[a]) < quiet) a++; while (Math.abs(x[b]) < quiet) b--;
  a = Math.max(0, a - pad); b = Math.min(x.length, b + pad); return Float32Array.from(x.subarray(a, b), (v) => v * 0.89 / top);
}
let encoder = null;
// Minecraft plays a villager at a random speed (0.8 to 1.2, babies up to 1.7), which bends a voice. But it never goes past double speed.
// So the sound is stored at half speed and asks for 4 times: the game always stops at exactly 2, and the voice is always right, without any mod.
export const STEADY = 4;
export function halfSpeed(x, sr) { // the same samples, called half as fast; low rates are first doubled, so no treble is lost
  if (sr >= 32000) return { x, sr: sr / 2 }; const y = new Float32Array(x.length * 2), N = 16, h = Float32Array.from({ length: N }, (_, k) => { const t = k + 0.5; return (Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos(Math.PI * t / N)); });
  for (let i = 0; i < x.length; i++) { let v = 0; for (let k = 0; k < N; k++) v += h[k] * ((x[i - k] ?? 0) + (x[i + 1 + k] ?? 0)); y[2 * i] = x[i]; y[2 * i + 1] = Math.max(-1, Math.min(1, v)); } return { x: y, sr };
}
export async function toOgg(x, sr, make) { // one ear only: the game places the sound around you
  const e = await (encoder ??= (make ? make() : import('../vendor/ogg/encoder.min.js').then(() => globalThis.WasmMediaEncoder.createEncoder('audio/ogg', new URL('../vendor/ogg/ogg.wasm', import.meta.url).href))).catch((err) => { encoder = null; throw err; }));
  e.configure({ channels: 1, sampleRate: sr, vbrQuality: 6 }); const got = []; for (let i = 0; i < x.length; i += 16384) got.push(e.encode([x.subarray(i, i + 16384)]).slice()); got.push(e.finalize().slice());
  const out = new Uint8Array(got.reduce((n, g) => n + g.length, 0)); let at = 0; for (const g of got) { out.set(g, at); at += g.length; } return out;
}
// Your unfinished pack is kept on this device, so leaving the page loses nothing.
const open = () => new Promise((ok, no) => { const r = indexedDB.open('hrmm-pack', 1); r.onupgradeneeded = () => r.result.createObjectStore('pack'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const act = async (mode, f) => { const db = await open(); try { return await new Promise((ok, no) => { const tx = db.transaction('pack', mode), r = f(tx.objectStore('pack')); tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error); }); } finally { db.close(); } };
export const loadPack = () => act('readonly', (s) => s.get('mine')), savePack = (p) => act('readwrite', (s) => s.put(p, 'mine'));
