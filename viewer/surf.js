// Keeps the map of the swell (sim/shore.js) for the patch on show, and moves its waves along.
import { SECOND, seawardOf, shoreMap, swellWay, waveShape } from './sim/shore.js';

const G = 9.81, TAU = 2 * Math.PI, FADE = 5;
/** Drops and puffs of mist to a cell of the surf zone, how many cells may throw them at once, and how far off, in metres. */
export const SPRAY = 44;
const SITES = 700, SPLASHES = 48, SPRAY_FAR = 180;

/** Returns null where the patch has no sea to speak of. */
export function createSurf(device, region) {
  const { n, cellM, level, height: ground } = region, isSea = (c) => Math.abs(level[c]) < 0.05 && ground[c] < 0;
  let wet = 0;
  for (let c = 0; c < n * n; c += 7) if (isSea(c)) wet++;
  if (wet < 30) return null;
  const seaward = seawardOf(n, isSea), depth = (c) => (isSea(c) ? -ground[c] : 0);
  const texture = (format) => device.createTexture({ size: [n, n], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const phase = texture('rgba32float'), slope = texture('rgba16float');
  let map = null, turned = 0, age = 0, height = 0;
  // Cells where waves of some size may break, and the ones near the eye that are sent to the shaders.
  const sites = device.createBuffer({ size: (SITES + SPLASHES) * 16, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  let zone = [], zoneFor = 0, near = 0, nearAt = null;

  const draw = (dir, length) => {
    map = shoreMap(n, cellM, depth, { dir, length }); zoneFor = 0;
    device.queue.writeTexture({ texture: phase }, map.phase, { bytesPerRow: n * 16 }, [n, n]);
    device.queue.writeTexture({ texture: slope }, halves(map.slope), { bytesPerRow: n * 8 }, [n, n]);
  };
  function breakers(eye) {
    if (!map || height < 0.3) return 0;
    if (Math.abs(Math.log(height / (zoneFor || 1e-9))) > 0.08) {
      zone = []; zoneFor = height; nearAt = null;
      for (let q = 0; q < n * n; q++) { const d = depth(q), top = height * map.phase[q * 4 + 2]; if (d < 0.25 || d > 3 * height || top < 0.2) continue; const { over } = waveShape(0, top, d, map.length); if (over > 0.6 && over < 2.4) zone.push([((q % n) + 0.5) * cellM - region.size / 2, region.size / 2 - (Math.floor(q / n) + 0.5) * cellM, q % 8191]); }
    }
    if (!nearAt || Math.hypot(eye[0] - nearAt[0], eye[2] - nearAt[2]) > 8) {
      nearAt = [...eye];
      const list = zone.map((s) => [Math.hypot(s[0] - eye[0], s[1] - eye[2]), s]).filter(([d]) => d < SPRAY_FAR).sort((a, b) => a[0] - b[0]).slice(0, SITES);
      near = list.length; if (near) device.queue.writeBuffer(sites, 0, new Float32Array(list.flatMap(([, s]) => [...s, cellM])));
    }
    return near;
  }
  return {
    phase, slope, sites,
    /** Picks the cells round the eye that may throw spray, adds the splashes of animals ([x, z, seconds ago, how hard]), and returns how many there are. */
    spray(eye, splashes = []) {
      const extra = splashes.slice(-SPLASHES), waves = breakers(eye);
      if (extra.length) device.queue.writeBuffer(sites, waves * 16, new Float32Array(extra.flatMap(([x, z, since, hard]) => [x, z, since, -hard])));
      return waves + extra.length;
    },
    /** The two vec4f the shaders read first: phases, height offshore, length. */
    get uniforms() { return map ? [turned % (TAU * 4096), secondPhase() % (TAU * 4096), height, map.length] : [0, 0, 0, 0]; },
    step(dt, flow, swell) {
      const dir = swellWay(flow.dir, seaward), length = Math.min(140, Math.max(flow.waves.length, 34 + 16 * swell));
      const off = map ? Math.max(Math.abs(Math.log(length / map.length)) / 0.25, Math.acos(Math.min(1, dir[0] * map.dir[0] + dir[1] * map.dir[1])) / 0.35) : 9;
      // A new wind asks for a new map. The old swell dies down first and the new one grows from nothing.
      if (off > 1 && map) age = Math.min(age, FADE) - dt * 2; else age += dt;
      if (!map || age < 0) { draw(dir, length); age = map ? Math.max(age, 0) : 0; if (turned === 0) age = FADE; }
      turned += Math.sqrt((TAU * G) / map.length) * dt || 1e-9;
      height = Math.hypot(swell, flow.waves.hs * 0.7) * Math.min(1, age / FADE);
    },
    /** Height of the sea over still water at a point, without the small chop. The same sum as surfAt, less its ragged crests. */
    liftAt(x, z, deep) {
      if (!map || deep <= 0) return 0;
      const i = Math.max(0, Math.min(n - 1, Math.round((x / region.size + 0.5) * n - 0.5))), j = Math.max(0, Math.min(n - 1, Math.round((0.5 - z / region.size) * n - 0.5))), q = (j * n + i) * 4;
      return [turned, secondPhase()].reduce((sum, now, t) => sum + waveShape(map.phase[q + t] - now, height * map.phase[q + 2] * (t ? SECOND.height : 1), deep, map.length * (t ? SECOND.length : 1)).lift, 0);
    },
  };
  function secondPhase() { return turned / Math.sqrt(SECOND.length); }
}

/** Which part of the sea the fan of rings has to cover: its middle direction and half its spread, nearest and farthest ring. */
export function seaFan(eye, yaw, pitch, tanHalf, aspect, far) {
  const above = Math.max(Math.abs(eye[1]), 0.5), low = pitch - Math.atan(tanHalf), steep = -low;
  if (steep > 1.35 || pitch > 1.1) return [yaw, Math.PI, 0.15, far];
  // The lower corners of the picture reach farthest to the side.
  const c = Math.cos(pitch), s = Math.sin(pitch), side = Math.max(...[-1, 1].map((v) => Math.atan2(tanHalf * aspect, Math.max(c - v * tanHalf * s, 0.02))));
  const near = steep > 0.05 ? (above / Math.tan(steep)) * 0.75 : far * 0.3;
  return [yaw, Math.min(Math.PI, side + 0.34), Math.max(0.15, Math.min(near - 4, far * 0.3)), far];
}

function halves(from) {
  const out = new Uint16Array(from.length), one = new Float32Array(1), bits = new Uint32Array(one.buffer);
  for (let i = 0; i < from.length; i++) {
    one[0] = from[i];
    const b = bits[0], sign = (b >>> 16) & 0x8000, e = ((b >>> 23) & 255) - 112;
    out[i] = e <= 0 ? sign : e >= 31 ? sign | 0x7bff : sign | (e << 10) | ((b >>> 13) & 1023);
  }
  return out;
}
