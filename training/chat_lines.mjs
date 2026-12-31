// node training/chat_lines.mjs <folder> : packs his recorded answers -> model/studio/chat-lines-en.0 and -fr.0
// The folder holds, for every text in FIXED and PHRASES (js/chat.js), e<number> or f<number>: .opus (the sound, made with js/say.js and
// the Studio voice) and .json [text, 0, step, level, mouth, f0].
import fs from 'node:fs'; import zlib from 'node:zlib'; import { FIXED, PHRASES } from '../js/chat.js';
for (const fr of [false, true]) {
  const list = [], data = [], have = new Map(fs.readdirSync(process.argv[2]).filter((f) => f.endsWith('.json') && f[0] === (fr ? 'f' : 'e')).map((f) => { const j = JSON.parse(fs.readFileSync(`${process.argv[2]}/${f}`)); return [j[0], [f, j]]; }));
  for (const t of [...FIXED(fr), ...PHRASES(fr)]) { const h = have.get(t); if (!h) { console.log('not recorded:', t); continue; } const b = fs.readFileSync(`${process.argv[2]}/${h[0].replace('json', 'opus')}`); h[1][1] = b.length; list.push(h[1]); data.push(b); }
  const head = Buffer.from(JSON.stringify(list)), n = Buffer.alloc(4); n.writeUInt32LE(head.length); const all = Buffer.concat([n, head, ...data]), z = zlib.gzipSync(all, { level: 9 }); fs.writeFileSync(new URL(`../model/studio/chat-lines-${fr ? 'fr' : 'en'}.0`, import.meta.url), z); console.log(fr ? 'fr' : 'en', list.length, 'lines', z.length, 'bytes,', all.length, 'unzipped');
}
