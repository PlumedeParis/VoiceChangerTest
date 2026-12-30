import { LiveEngine } from './engine.js';
import { AiEngine } from './ai.js';

class Villager extends AudioWorkletProcessor {
  constructor({ processorOptions: { model } = {} }) {
    super(); this.e = model ? new AiEngine(sampleRate, model) : new LiveEngine(sampleRate); this.n = 0;
    this.port.onmessage = (m) => { if (m.data.start) this.e.start(m.data.speakers); else Object.assign(this.e.params, m.data); };
  }
  process([i], [o]) {
    const out = o[0], inp = i[0];
    this.e.process(inp || (this.zero ||= new Float32Array(out.length)), out);
    for (let c = 1; c < o.length; c++) o[c].set(out);
    if (++this.n % 8 === 0) this.port.postMessage({ greeting: this.e.greet >= 0, level: this.e.level, mouth: this.e.mouth, f0: this.e.f0, late: this.e.latency });
    return true;
  }
}
class Tape extends AudioWorkletProcessor {
  process([i]) { if (i[0]) this.port.postMessage(i[0].slice()); return true; }
}
registerProcessor('villager', Villager);
registerProcessor('tape', Tape);
