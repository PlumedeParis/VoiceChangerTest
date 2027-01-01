// Your saved villager sounds. They stay in this browser, on this device: one small card each, and the sound apart, so a long list opens fast.
const open = () => new Promise((ok, no) => { const r = indexedDB.open('villager-library', 1); r.onupgradeneeded = () => { r.result.createObjectStore('cards', { keyPath: 'id' }); r.result.createObjectStore('sounds'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const act = async (mode, f) => { const db = await open(); try { return await new Promise((ok, no) => { const tx = db.transaction(['cards', 'sounds'], mode), r = f(tx.objectStore('cards'), tx.objectStore('sounds')); tx.oncomplete = () => ok(r?.result); tx.onerror = tx.onabort = () => no(tx.error); }); } finally { db.close(); } };
export const cards = async () => (await act('readonly', (c) => c.getAll())).sort((a, b) => b.at - a.at); // newest first
export async function put(name, { x, sr, track }) { // kept as whole numbers, exactly as in the WAV file
  const card = { id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, name, at: Date.now(), seconds: x.length / sr }, pcm = Int16Array.from(x, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
  await act('readwrite', (c, s) => { c.put(card); s.put({ pcm, sr, track }, card.id); }); return card;
}
export const rename = (card, name) => act('readwrite', (c) => c.put({ ...card, name }));
export const drop = (id) => act('readwrite', (c, s) => { c.delete(id); s.delete(id); });
export const sound = async (id) => { const s = await act('readonly', (c, all) => all.get(id)); if (!s) throw new Error('gone'); return { x: Float32Array.from(s.pcm, (v) => v / 32767), sr: s.sr, track: s.track }; };
export const fileName = (name) => name.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 60).trim() || 'villager'; // what every phone and computer accepts
