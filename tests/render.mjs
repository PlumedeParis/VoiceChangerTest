// node tests/render.mjs in.wav(16-bit mono) out.wav live|studio [json options]
import fs from 'node:fs';
import { LiveEngine, renderStudio, encodeWav } from '../js/engine.js';
const [, , src, dst, mode, opt = '{}'] = process.argv, b = fs.readFileSync(src);
const at = b.indexOf('data') + 8, sr = b.readUInt32LE(24), n = (b.length - at) >> 1;
const x = Float32Array.from({ length: n }, (_, i) => b.readInt16LE(at + i * 2) / 32768), t0 = performance.now();
let y;
if (mode === 'live') {
  const e = new LiveEngine(sr); Object.assign(e.params, JSON.parse(opt)); y = new Float32Array(n);
  for (let i = 0; i + 128 <= n; i += 128) e.process(x.subarray(i, i + 128), y.subarray(i, i + 128));
} else y = renderStudio(x, sr, JSON.parse(opt)).audio;
console.log(mode, 'x realtime:', (n / sr / ((performance.now() - t0) / 1000)).toFixed(1), 'peak', Math.max(...Array.from({ length: Math.ceil(y.length / 1e4) }, (_, i) => y.subarray(i * 1e4, i * 1e4 + 1e4).reduce((a, v) => Math.max(a, Math.abs(v)), 0))).toFixed(3), 'dur', (y.length / sr).toFixed(2), 'nan', y.some(Number.isNaN));
fs.writeFileSync(dst, Buffer.from(encodeWav(y, sr)));
