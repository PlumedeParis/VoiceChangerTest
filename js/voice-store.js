// The full Studio voice on this device: what it is made of, where it is kept, and how to remove it.
export const STORE = 'hrmm-voice-3', OLD = ['hrmm-voice-1', 'hrmm-voice-2'];
// Zipped, in pieces small enough for GitHub: bytes per piece, and bytes once unzipped.
export const FILES = {content: [25000000, 23697814], tune: [7602177], sound: [8770313], memory: [2416409], engine: [3792479],
  'goofy-tune': [8162555], 'goofy-sound': [9064702],
  'say-time': [646946], 'say-text': [4098165], 'say-flow': [19875173], 'say-sound': [14197971], 'say-style': [33426]};
export const FULL = {content: 98475251, tune: 16136375, sound: 14429364, memory: 3162120, engine: 14848852,
  'goofy-tune': 16030167, 'goofy-sound': 14429364,
  'say-time': 796989, 'say-text': 7185496, 'say-flow': 33968066, 'say-sound': 25642643, 'say-style': 304784};
// What each job needs. The engine is shared, so it is only fetched once.
export const NEEDS = { news: ['content', 'tune', 'sound', 'memory', 'engine'], goofy: ['content', 'goofy-tune', 'goofy-sound', 'engine'] };
export const SPEECH = ['engine', 'say-time', 'say-text', 'say-flow', 'say-sound', 'say-style'];
export const sizeOf = (names) => names.flatMap((n) => FILES[n]).reduce((a, b) => a + b, 0);
export const place = (name, i) => new URL(`../model/studio/${name}.${i}`, import.meta.url).href;
const pieces = Object.entries(FILES).flatMap(([name, sizes]) => sizes.map((size, i) => ({ name, url: place(name, i), size })));

// Bytes really present right now, looked up piece by piece: of everything, or of some parts.
export async function stored(names = Object.keys(FILES)) {
  if (!self.caches || !await caches.has(STORE)) return 0;
  const have = new Set((await (await caches.open(STORE)).keys()).map((r) => r.url)); return pieces.reduce((n, p) => n + (names.includes(p.name) && have.has(p.url) ? p.size : 0), 0);
}
export async function forgetOld() { if (self.caches) for (const k of OLD) await caches.delete(k);
  if (self.caches && await caches.has(STORE)) { const c = await caches.open(STORE), good = new Set(pieces.map((p) => p.url)); for (const r of await c.keys()) if (!good.has(r.url)) await c.delete(r); } // pieces an update replaced
}
export async function remove() { if (self.caches) await caches.delete(STORE); await forgetOld(); return stored(); }
