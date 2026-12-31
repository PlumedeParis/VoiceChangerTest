import { Mouth } from './mouth.js';
let mouth;
onmessage = ({ data: d }) => {
  if (d.module) { mouth = new Mouth(d.module, { shared: d.shared }).use(d.id); return postMessage(true); }
  const a = mouth.run(d.z, d.src); postMessage(a, [a.buffer]);
};
