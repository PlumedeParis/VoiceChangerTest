import { renderStudio, grunting } from './engine.js';
import { renderAi } from './ai.js';
import { renderHd, readMemory } from './hd.js';
import { speak, SAY_RATE } from './say.js';
import { STORE, FILES, FULL, VOICE, SPEECH, sizeOf, place, forgetOld } from './voice-store.js';

async function fetchParts(names, tell) {
  await forgetOld().catch(() => {});
  const store = await caches.open(STORE).catch(() => null), spare = {}; let got = 0;
  const total = sizeOf(names);
  for (const name of names) for (let i = 0; i < FILES[name].length; i++) {
    const url = place(name, i); if (await store?.match(url)) { got += FILES[name][i]; continue; }
    const r = await fetch(url, { cache: 'no-store' }); /* one copy only, so deleting it really deletes it */ if (!r.ok) throw new Error(`${url}: ${r.status}`);
    const bytes = new Uint8Array(FILES[name][i]), from = r.body.getReader(); let at = 0;
    for (;;) { const { done, value } = await from.read(); if (done) break; bytes.set(value, at); at += value.length; tell((got + at) / total); }
    if (at !== FILES[name][i]) throw new Error(`${url} is incomplete`);
    got += at; await store?.put(url, new Response(bytes)).catch(() => { spare[url] = bytes; }); if (!store) spare[url] = bytes;
  }
  return async (name) => { // unzip straight into place, one piece at a time, to stay light on phones
    let i = 0; const zipped = new ReadableStream({ async pull(c) { if (i === FILES[name].length) return c.close(); const url = place(name, i++); c.enqueue(spare[url] ?? new Uint8Array(await (await store.match(url)).arrayBuffer())); } }, { highWaterMark: 0 });
    const all = new Uint8Array(FULL[name]), from = zipped.pipeThrough(new DecompressionStream('gzip')).getReader(); let at = 0;
    for (;;) { const { done, value } = await from.read(); if (done) break; all.set(value, at); at += value.length; } if (at !== all.length) throw new Error(`${name} did not unzip fully`); return all;
  };
}
async function engine(names) { // the parts, and the program that runs them
  const read = await fetchParts(names, (p) => postMessage({ stage: 'fetch', progress: p, mb: Math.round(sizeOf(names) / 1e6) }));
  const ort = await import('../vendor/ort/ort.wasm.min.mjs'); ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href; ort.env.wasm.wasmBinary = (await read('engine')).buffer; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(6, Math.max(1, navigator.hardwareConcurrency - 1 || 1)) : 1;
  return { ort, read, open: async (name) => ort.InferenceSession.create(await read(name), { executionProviders: ['wasm'] }) };
}
async function full({ audio, sr, opts, model }) {
  const { ort, read, open } = await engine(VOICE);
  return renderHd(audio, sr, model, { ort, open, memory: readMemory((await read('memory')).buffer) }, opts, (p) => postMessage({ stage: 'voice', progress: p }));
}
async function say({ text, lang }) {
  const { ort, read, open } = await engine(SPEECH), style = JSON.parse(new TextDecoder().decode(await read('say-style')));
  const audio = await speak(text, lang, { ort, open, style }, (p) => postMessage({ stage: 'say', progress: p })); postMessage({ done: true, audio, sr: SAY_RATE }, [audio.buffer]);
}
onmessage = async ({ data }) => {
  if (data.text) { try { await say(data); } catch (e) { console.warn('Could not say it.', e); postMessage({ failed: true }); } return; }
  const { audio, sr, opts, model } = data, tell = (p) => postMessage({ progress: p }); let r, basic = false;
  if (model && grunting(opts.hum) < 0.2) { try { r = await full(data); } catch (e) { console.warn('Full voice failed, using the small one.', e); basic = true; } }
  r ??= model ? renderAi(audio, sr, model, opts, tell) : renderStudio(audio, sr, opts, tell);
  postMessage({ done: true, basic, audio: r.audio, track: r.track }, [r.audio.buffer]);
};
