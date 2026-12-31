// Studio's full voice from the command line, with the same files the page uses:
// node tests/render-hd.mjs <folder with onnxruntime-web/dist> in.wav out.wav [json options]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { encodeWav } from '../js/engine.js';
import { readModel } from '../js/net.js';
import { renderHd, readMemory } from '../js/hd.js';
import { Mouth, readWeights } from '../js/mouth.js';
import { FILES } from '../js/voice-store.js';
const [, , dist, src, dst, opt = '{}'] = process.argv, here = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url)), part = (n) => new Uint8Array(zlib.gunzipSync(Buffer.concat(FILES[n].map((_, i) => here(`model/studio/${n}.${i}`)))));
const ort = await import(pathToFileURL(`${dist}/ort.node.min.mjs`)), b = fs.readFileSync(src), at = b.indexOf('data') + 8, sr = b.readUInt32LE(24), n = (b.length - at) >> 1; ort.env.wasm.numThreads = 2;
const x = Float32Array.from({ length: n }, (_, i) => b.readInt16LE(at + i * 2) / 32768), net = readModel(new Uint8Array(here('model/villager.bin')).buffer), t = performance.now(), W = readWeights(part('sound')), mouth = new Mouth(await WebAssembly.compile(here('js/mouth-fma.wasm')), { weights: W }).use(0);
const parts = { ort, open: (f) => ort.InferenceSession.create(part(f)), memory: readMemory(part('memory').buffer), sound: { cord: W.cord, alike: null, make: async (jobs) => jobs.map((j) => ({ at: j.at, audio: mouth.run(j.z, j.src) })) } };
parts.sound.alike = mouth.remember(parts.memory.c, 768); let last = t; const r = await renderHd(x, sr, net, parts, JSON.parse(opt), (p) => { if (process.env.TIMES) { console.log(p.toFixed(2), ((performance.now() - last) / 1000).toFixed(2)); last = performance.now(); } });
console.log('seconds of sound', (n / sr).toFixed(1), 'took', ((performance.now() - t) / 1000).toFixed(1), 'nan', r.audio.some(Number.isNaN), 'length', (r.audio.length / sr).toFixed(1));
fs.writeFileSync(dst, Buffer.from(encodeWav(r.audio, sr))); process.exit(0);
