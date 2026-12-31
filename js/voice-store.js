// The full Studio voice on this device: what it is made of, where it is kept, and how to remove it.
export const STORE = 'hrmm-voice-2', OLD = ['hrmm-voice-1'];
// Zipped, in pieces small enough for GitHub: bytes per piece, and bytes once unzipped.
export const FILES = {content: [25000000, 25000000, 16693672], voice: [24717139], memory: [2416409], engine: [3792479]};
export const FULL = {content: 98475251, voice: 35375363, memory: 3162120, engine: 14848852};
export const TOTAL = Object.values(FILES).flat().reduce((a, b) => a + b);
export const place = (name, i) => new URL(`../model/studio/${name}.${i}`, import.meta.url).href;
const pieces = Object.entries(FILES).flatMap(([name, sizes]) => sizes.map((size, i) => ({ url: place(name, i), size })));

// Bytes really present right now, looked up piece by piece.
export async function stored() {
  if (!self.caches || !await caches.has(STORE)) return 0;
  const have = new Set((await (await caches.open(STORE)).keys()).map((r) => r.url)); return pieces.reduce((n, p) => n + (have.has(p.url) ? p.size : 0), 0);
}
export async function forgetOld() { if (self.caches) for (const k of OLD) await caches.delete(k); }
export async function remove() { if (self.caches) await caches.delete(STORE); await forgetOld(); return stored(); }
