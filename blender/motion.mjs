// Die Koordinaten der Desktop-App werden in build.py nach Blender übertragen.
// Hier bleiben alle Matrizen im lokalen Format von writeSkeletonFrames.
import { DESKTOP_GAIT, SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { FRAME, createBodyLofts } from '../src/render/squirrel/bodyShape.js';
import { writeSkeletonFrames } from '../src/render/squirrel/skeletonFrames.js';

const sim = new SquirrelSimulation(undefined, DESKTOP_GAIT);
sim.placeAt('ground', 0.12, 1);
const samples = [];
for (let frame = 1; frame <= 300; frame++) {
  if (frame === 12) sim.setPointer([1.27, 0.06]);
  if (frame === 60) sim.gaze = [1.54, 0.22];
  if (frame === 181) {
    sim.gaze = undefined;
    sim.setPointer([0.24, 0.06]);
  }
  const matrices = writeSkeletonFrames(sim.pose, sim.tail.frames, sim.nut, new Float32Array(FRAME.count * 16));
  samples.push({ matrices: [...matrices], activity: sim.activity, stance: sim.feet.map(f => f.planted) });
  for (let k = 0; k < 4; k++) sim.step(1 / 240);
}
console.log(JSON.stringify({
  samples, landmarks: DESKTOP_GAIT.landmarks, lengths: DESKTOP_GAIT.lengths, frames: FRAME,
  nut: createBodyLofts().find(loft => loft.region === 'nut').rings,
}));
