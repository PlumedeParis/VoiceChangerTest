import { renderStudio } from './engine.js';
import { renderAi } from './ai.js';
onmessage = ({ data: { audio, sr, opts, model } }) => {
  const tell = (p) => postMessage({ progress: p }), r = model ? renderAi(audio, sr, model, opts, tell) : renderStudio(audio, sr, opts, tell);
  postMessage({ done: true, audio: r.audio, track: r.track }, [r.audio.buffer]);
};
