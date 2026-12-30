// node tests/render-ai.mjs model.bin in.wav out.wav live|studio [json options]
import fs from 'node:fs';
import { encodeWav } from '../js/engine.js';
import { AiEngine, renderAi } from '../js/ai.js';
import { readModel } from '../js/net.js';
const [, , m, src, dst, mode, opt = '{}'] = process.argv, b = fs.readFileSync(src), at = b.indexOf('data') + 8, sr = b.readUInt32LE(24), n = (b.length - at) >> 1;
const load = (f) => { const a = fs.readFileSync(f); return readModel(a.buffer.slice(a.byteOffset, a.byteOffset + a.length)); };
const x = Float32Array.from({ length: n }, (_, i) => b.readInt16LE(at + i * 2) / 32768), model = load(m), t0 = performance.now(); let y;
if (mode === 'live') { const e = new AiEngine(sr, model), pad = e.latency; Object.assign(e.params, JSON.parse(opt)); y = new Float32Array(n + pad); const z = new Float32Array(n + pad); z.set(x); for (let i = 0; i + 128 <= y.length; i += 128) e.process(z.subarray(i, i + 128), y.subarray(i, i + 128)); y = y.subarray(pad); } else y = renderAi(x, sr, model, JSON.parse(opt)).audio;
console.log(mode, 'x realtime', (n / sr / ((performance.now() - t0) / 1000)).toFixed(1), 'peak', y.reduce((a, v) => Math.max(a, Math.abs(v)), 0).toFixed(2), 'nan', y.some(Number.isNaN));
fs.writeFileSync(dst, Buffer.from(encodeWav(y, sr)));
