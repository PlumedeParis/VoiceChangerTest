import { renderStudio, grunting } from './engine.js';
import { renderAi } from './ai.js';
import { renderHd, readMemory } from './hd.js';

// The full voice, in pieces small enough for GitHub. Sizes in bytes; kept by the browser after the first time.
const STORE = 'hrmm-voice-1', FILES = {content: [25000000, 25000000, 25000000, 25000000, 4770849], voice: [25000000, 25000000, 13983106], memory: [3162120]}, TOTAL = Object.values(FILES).flat().reduce((a, b) => a + b);
const place = (name, i) => new URL(`../model/studio/${name}.${i}`, import.meta.url).href;
async function fetchVoice(tell) {
  const store = await caches.open(STORE).catch(() => null), spare = {}; let got = 0;
  for (const [name, sizes] of Object.entries(FILES)) for (let i = 0; i < sizes.length; i++) {
    const url = place(name, i); if (await store?.match(url)) { got += sizes[i]; continue; }
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const bytes = new Uint8Array(sizes[i]), from = r.body.getReader(); let at = 0;
    for (;;) { const { done, value } = await from.read(); if (done) break; bytes.set(value, at); at += value.length; tell((got + at) / TOTAL); }
    if (at !== sizes[i]) throw new Error(`${url} is incomplete`);
    got += at; await store?.put(url, new Response(bytes)).catch(() => { spare[url] = bytes; }); if (!store) spare[url] = bytes;
  }
  return async (name) => { const all = new Uint8Array(FILES[name].reduce((a, b) => a + b)); let at = 0; for (let i = 0; i < FILES[name].length; i++) { const url = place(name, i); all.set(spare[url] ?? new Uint8Array(await (await store.match(url)).arrayBuffer()), at); at += FILES[name][i]; } return all; };
}
async function full({ audio, sr, opts, model }) {
  const read = await fetchVoice((p) => postMessage({ stage: 'fetch', progress: p, mb: Math.round(TOTAL / 1e6) }));
  const ort = await import('../vendor/ort/ort.wasm.min.mjs'); ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, Math.max(1, navigator.hardwareConcurrency - 1 || 1)) : 1;
  const open = async (name) => ort.InferenceSession.create(await read(name), { executionProviders: ['wasm'] });
  return renderHd(audio, sr, model, { ort, open, memory: readMemory((await read('memory')).buffer) }, opts, (p) => postMessage({ stage: 'voice', progress: p }));
}
onmessage = async ({ data }) => {
  const { audio, sr, opts, model } = data, tell = (p) => postMessage({ progress: p }); let r, basic = false;
  if (model && grunting(opts.hum) < 0.2) { try { r = await full(data); } catch (e) { console.warn('Full voice failed, using the small one.', e); basic = true; } }
  r ??= model ? renderAi(audio, sr, model, opts, tell) : renderStudio(audio, sr, opts, tell);
  postMessage({ done: true, basic, audio: r.audio, track: r.track }, [r.audio.buffer]);
};
