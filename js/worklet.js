import { LiveEngine } from './engine.js';
import { AiEngine, NewsEngine } from './ai.js';
import { Grunter } from './grunts.js';

class Villager extends AudioWorkletProcessor {
  constructor({ processorOptions: { model, grunts, voice } = {} }) {
    super(); this.e = model && voice ? new NewsEngine(sampleRate, model, voice) : model ? new AiEngine(sampleRate, model) : new LiveEngine(sampleRate); this.n = 0; if (grunts) this.e.useGrunts(new Grunter(sampleRate, grunts));
    this.port.onmessage = (m) => { if (m.data.start) this.e.start(m.data.speakers); else { const { e } = this; Object.assign(e.params, m.data); if (e.grunts && m.data.hum != null) { e.hum = m.data.hum; e.params.hum = Math.min(0.1, e.hum); } } };
  }
  process([i], [o]) {
    const out = o[0], inp = i[0];
    this.e.process(inp || (this.zero ||= new Float32Array(out.length)), out);
    for (let c = 1; c < o.length; c++) o[c].set(out);
    if (++this.n % 8 === 0) this.port.postMessage({ greeting: this.e.greet >= 0, ...(this.e.grunts?.level > 0.08 && (this.e.grunts.words < 0.5 || this.e.greet >= 0) ? { level: this.e.grunts.level, mouth: this.e.grunts.level, f0: this.e.grunts.f0 } : { level: this.e.level, mouth: this.e.mouth, f0: this.e.f0 }), late: this.e.latency });
    return true;
  }
}
class Tape extends AudioWorkletProcessor {
  process([i]) { if (i[0]) this.port.postMessage(i[0].slice()); return true; }
}
registerProcessor('villager', Villager);
registerProcessor('tape', Tape);
