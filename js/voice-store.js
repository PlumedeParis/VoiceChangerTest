// The full Studio voice on this device: what it is made of, where it is kept, and how to remove it.
export const STORE = 'hrmm-voice-2', OLD = ['hrmm-voice-1'];
// Zipped, in pieces small enough for GitHub: bytes per piece, and bytes once unzipped.
export const FILES = {content: [25000000, 25000000, 16693672], tune: [11729271], sound: [12231592], memory: [2416409], engine: [3792479],
  'say-time': [646946], 'say-text': [6238625], 'say-flow': [25000000, 3595773], 'say-sound': [21733160], 'say-style': [33426]};
export const FULL = {content: 98475251, tune: 16136375, sound: 14429364, memory: 3162120, engine: 14848852,
  'say-time': 796989, 'say-text': 7185496, 'say-flow': 33968066, 'say-sound': 25642643, 'say-style': 304784};
// What each job needs. The engine is shared, so it is only fetched once.
export const VOICE = ['content', 'tune', 'sound', 'memory', 'engine'], SPEECH = ['engine', 'say-time', 'say-text', 'say-flow', 'say-sound', 'say-style'];
export const sizeOf = (names) => names.flatMap((n) => FILES[n]).reduce((a, b) => a + b, 0);
export const TOTAL = sizeOf(VOICE);
export const place = (name, i) => new URL(`../model/studio/${name}.${i}`, import.meta.url).href;
const pieces = Object.entries(FILES).flatMap(([name, sizes]) => sizes.map((size, i) => ({ url: place(name, i), size })));

// Bytes really present right now, looked up piece by piece.
export async function stored() {
  if (!self.caches || !await caches.has(STORE)) return 0;
  const have = new Set((await (await caches.open(STORE)).keys()).map((r) => r.url)); return pieces.reduce((n, p) => n + (have.has(p.url) ? p.size : 0), 0);
}
export async function forgetOld() { if (self.caches) for (const k of OLD) await caches.delete(k);
  if (self.caches && await caches.has(STORE)) { const c = await caches.open(STORE), good = new Set(pieces.map((p) => p.url)); for (const r of await c.keys()) if (!good.has(r.url)) await c.delete(r); } // pieces an update replaced
}
export async function remove() { if (self.caches) await caches.delete(STORE); await forgetOld(); return stored(); }
