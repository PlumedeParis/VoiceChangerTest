// Makes a Minecraft (Java Edition) resource pack with your own villager sounds.
// Names and files checked against the game's own sounds.json in 1.20, 1.21.8 and 26.4.1.
export const MOMENTS = [
  { id: 'talk', name: 'Talking', hint: 'Now and then, all day long', events: ['ambient'], old: ['idle1', 'idle2', 'idle3'] },
  { id: 'trade', name: 'Trading', hint: 'While you look at his trades', events: ['trade'], old: ['haggle1', 'haggle2', 'haggle3'] },
  { id: 'yes', name: 'Yes', hint: 'When a trade works', events: ['yes', 'celebrate'], old: ['yes1', 'yes2', 'yes3'] },
  { id: 'no', name: 'No', hint: 'When he refuses', events: ['no'], old: ['no1', 'no2', 'no3'] },
  { id: 'hurt', name: 'Hurt', hint: 'When he is hit', events: ['hurt'], old: ['hit1', 'hit2', 'hit3', 'hit4'] },
  { id: 'dead', name: 'Dying', hint: 'When he dies', events: ['death'], old: ['death'] },
];
const FIRST = 15, LAST = 999; // pack numbers: 15 is Minecraft 1.20; the end is left open, so newer versions accept it too
export function files(pack, about = '') { // pack: { name, off: ['idle1', …], clips: [{ to, ogg, seconds }] }
  const json = (x) => new TextEncoder().encode(JSON.stringify(x, null, 2)), out = {}, sounds = {}, off = new Set(pack.off);
  out['pack.mcmeta'] = json({ pack: { description: `${pack.name}${about ? `\n${about}` : ''}`, pack_format: FIRST, supported_formats: [FIRST, LAST], min_format: FIRST, max_format: LAST } });
  for (const m of MOMENTS) {
    const mine = pack.clips.filter((c) => c.to === m.id); if (!mine.length && !m.old.some((o) => off.has(o))) continue; // untouched: the game's own
    const list = m.old.filter((o) => !off.has(o)).map((o) => `mob/villager/${o}`);
    mine.forEach((c, i) => { const n = `villager/${m.id}${i + 1}`; out[`assets/villager_talker/sounds/${n}.ogg`] = c.ogg; list.push(c.seconds > 10 ? { name: `villager_talker:${n}`, stream: true } : `villager_talker:${n}`); });
    for (const e of m.events) sounds[`entity.villager.${e}`] = { replace: true, subtitle: `subtitles.entity.villager.${e}`, sounds: list };
  }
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
export async function toOgg(x, sr, make) { // one ear only: the game places the sound around you
  const e = await (encoder ??= (make ? make() : import('../vendor/ogg/encoder.min.js').then(() => globalThis.WasmMediaEncoder.createEncoder('audio/ogg', new URL('../vendor/ogg/ogg.wasm', import.meta.url).href))).catch((err) => { encoder = null; throw err; }));
  e.configure({ channels: 1, sampleRate: sr, vbrQuality: 5 }); const got = []; for (let i = 0; i < x.length; i += 16384) got.push(e.encode([x.subarray(i, i + 16384)]).slice()); got.push(e.finalize().slice());
  const out = new Uint8Array(got.reduce((n, g) => n + g.length, 0)); let at = 0; for (const g of got) { out.set(g, at); at += g.length; } return out;
}
// Your unfinished pack is kept on this device, so leaving the page loses nothing.
const open = () => new Promise((ok, no) => { const r = indexedDB.open('hrmm-pack', 1); r.onupgradeneeded = () => r.result.createObjectStore('pack'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const act = async (mode, f) => { const db = await open(); try { return await new Promise((ok, no) => { const tx = db.transaction('pack', mode), r = f(tx.objectStore('pack')); tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error); }); } finally { db.close(); } };
export const loadPack = () => act('readonly', (s) => s.get('mine')), savePack = (p) => act('readwrite', (s) => s.put(p, 'mine'));
