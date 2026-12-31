// node tests/render-hd.mjs <folder with ort + content.onnx, voice.onnx, memory.bin> in.wav out.wav [json options]
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { encodeWav } from '../js/engine.js';
import { readModel } from '../js/net.js';
import { renderHd, readMemory } from '../js/hd.js';
const [, , dir, src, dst, opt = '{}'] = process.argv, buf = (f) => { const a = fs.readFileSync(f); return a.buffer.slice(a.byteOffset, a.byteOffset + a.length); };
const ort = await import(pathToFileURL(`${dir}/nm/node_modules/onnxruntime-web/dist/ort.node.min.mjs`)), b = fs.readFileSync(src), at = b.indexOf('data') + 8, sr = b.readUInt32LE(24), n = (b.length - at) >> 1;
const x = Float32Array.from({ length: n }, (_, i) => b.readInt16LE(at + i * 2) / 32768), net = readModel(buf(new URL('../model/villager.bin', import.meta.url)));
const open = (f) => ort.InferenceSession.create(buf(`${dir}/onx/${f}.onnx`)), parts = { ort, open, memory: readMemory(buf(`${dir}/onx/memory.bin`)) }, t = performance.now();
const r = await renderHd(x, sr, net, parts, JSON.parse(opt)); console.log('seconds of sound', (n / sr).toFixed(1), 'took', ((performance.now() - t) / 1000).toFixed(1), 'nan', r.audio.some(Number.isNaN), 'length', (r.audio.length / sr).toFixed(1));
fs.writeFileSync(dst, Buffer.from(encodeWav(r.audio, sr)));
