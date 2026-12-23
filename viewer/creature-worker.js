// Builds the mesh of a creature away from the page, so the sliders stay smooth.
import { buildBeast } from './beasts.js';
import { buildBones } from './bones.js';
import { express } from './sim/genome.js';

onmessage = ({ data: { id, genome, q, bones } }) => {
  const plan = express(genome), mesh = buildBeast(plan, q), frame = bones ? buildBones(plan) : null;
  postMessage({ id, q, mesh, frame }, [mesh.buffer, ...(frame ? [frame.buffer] : [])]);
};
