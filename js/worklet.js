import { LiveEngine } from './engine.js';

class Villager extends AudioWorkletProcessor {
  constructor() {
    super(); this.e = new LiveEngine(sampleRate); this.n = 0;
    this.port.onmessage = (m) => Object.assign(this.e.params, m.data);
  }
  process([i], [o]) {
    const out = o[0], inp = i[0];
    this.e.process(inp || (this.zero ||= new Float32Array(out.length)), out);
    for (let c = 1; c < o.length; c++) o[c].set(out);
    if (++this.n % 8 === 0) this.port.postMessage({ level: this.e.level, mouth: this.e.mo.mouth, f0: this.e.f0 });
    return true;
  }
}
class Tape extends AudioWorkletProcessor {
  process([i]) { if (i[0]) this.port.postMessage(i[0].slice()); return true; }
}
registerProcessor('villager', Villager);
registerProcessor('tape', Tape);
