// Turns a sentence into its meaning: 384 numbers that are close together for sentences that mean the same,
// in English or French. The network is a trimmed MiniLM; this file cuts the text into the word pieces it knows.
export const SIZE = 384;
export function readWords(text) { const map = new Map(); let long = 0; text.split('\n').forEach((l, i) => { const [w, s] = l.split('\t'); map.set(w, [i, -s]); long = Math.max(long, w.length); }); return { map, long }; }
export const plain = (t) => t.normalize('NFKC').toLowerCase().replace(/[‘`´]/g, '’').replace(/'/g, '’').replace(/\s+/g, ' ').trim();
export function pieces(text, { map, long }) { // the likeliest way to cut each word
  const ids = [0];
  for (const word of plain(text).replace(/’/g, "'").split(' ')) {
    if (!word) continue; const w = `▁${word}`, n = w.length, best = new Float64Array(n + 1).fill(-Infinity), from = new Int32Array(n + 1), id = new Int32Array(n + 1); best[0] = 0;
    for (let i = 0; i < n; i++) { let any = false; for (let j = i + 1; j <= Math.min(n, i + long); j++) { const p = map.get(w.slice(i, j)); if (p && best[i] + p[1] > best[j]) { best[j] = best[i] + p[1]; from[j] = i; id[j] = p[0]; } any ||= !!p && j === i + 1; } if (!any && best[i] - 30 > best[i + 1]) { best[i + 1] = best[i] - 30; from[i + 1] = i; id[i + 1] = 3; } }
    const out = []; for (let j = n; j > 0; j = from[j]) out.unshift(id[j]); ids.push(...out); if (ids.length > 126) break;
  }
  return [...ids.slice(0, 126), 2];
}
export async function meaning(text, words, net, ort) { const ids = pieces(text, words), r = await net.run({ ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]) }); return r.meaning.data; }
// The examples he learned, as small numbers: one row each.
export const alike = (v, bank, row) => { let s = 0; for (let i = 0; i < SIZE; i++) s += v[i] * bank[row * SIZE + i]; return s / 127 / 2.5; };
