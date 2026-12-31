// The full Studio voice on this device: what it is made of, where it is kept, and how to remove it.
export const STORE = 'hrmm-voice-1';
// Pieces small enough for GitHub, sizes in bytes.
export const FILES = {content: [25000000, 25000000, 25000000, 25000000, 4770849], voice: [25000000, 25000000, 13983106], memory: [3162120], engine: [14848852]};
export const TOTAL = Object.values(FILES).flat().reduce((a, b) => a + b);
export const place = (name, i) => new URL(name === 'engine' ? '../vendor/ort/ort-wasm-simd-threaded.wasm' : `../model/studio/${name}.${i}`, import.meta.url).href;
const pieces = Object.entries(FILES).flatMap(([name, sizes]) => sizes.map((size, i) => ({ url: place(name, i), size })));

// Bytes really present right now, looked up piece by piece.
export async function stored() {
  if (!self.caches || !await caches.has(STORE)) return 0;
  const have = new Set((await (await caches.open(STORE)).keys()).map((r) => r.url)); return pieces.reduce((n, p) => n + (have.has(p.url) ? p.size : 0), 0);
}
export async function remove() { if (self.caches) await caches.delete(STORE); return stored(); }
