import { renderStudio } from './engine.js';
onmessage = ({ data: { audio, sr, opts } }) => {
  const r = renderStudio(audio, sr, opts, (p) => postMessage({ progress: p }));
  postMessage({ done: true, audio: r.audio, track: r.track }, [r.audio.buffer]);
};
