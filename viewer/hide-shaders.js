// How the outside of an animal looks: fur, feathers, scales, thick hide, wet skin and horn. Shared by
// the ground view and the creature lab. Needs hash2 and vnoise from the shader it is put in.
import { BARE, FEATHERED, FURRED, HIDE, SCALED, SHELLS } from './sim/gait.js';

export const HIDE_WGSL = /* wgsl */ `
// The tile says how long the hair is: ${BARE} is bare skin, horn or hoof, ${FURRED} the longest hair, and lower than bare is hide, scales or feathers.
fn hairOf(tile: f32) -> f32 { return clamp((tile - (${BARE})) / ${(FURRED - BARE).toFixed(2)}, 0.0, 1.0); }
fn furLength(tile: f32) -> f32 { return 0.034 * hairOf(tile); }
// Which way hair lies on a body one unit high at the shoulder: back along the trunk, down the legs.
fn furLie(y: f32) -> vec3f { return mix(vec3f(-0.15, -1.0, 0.0), vec3f(-1.0, -0.42, 0.0), smoothstep(0.42, 0.6, y)); }
// The layer of fur, 0 for the skin itself. The fraction left over is how far the eye is shut.
fn shellOf(w: f32) -> f32 { return floor(w) / ${SHELLS}.0; }
// Below 4096 the number is the shade itself. Above, it holds the third bone, its share in 63rds and the shade in 255ths.
fn thirdOf(v: f32) -> vec2f { if (v < 4096.0) { return vec2f(0.0); } let low = v - floor(v / 4096.0) * 4096.0; let part = floor(low / 64.0); return vec2f(low - part * 64.0, part / 63.0); }
fn shadeOf(v: f32) -> f32 { return select(v, floor(v / 4096.0) / 255.0, v >= 4096.0); }

struct Fur { cover: f32, strand: f32, lock: f32, tip: f32 };
// Hair at the rest point q. layer is 0 on the skin and 1 at the tips, foot the size of a pixel there.
fn furAt(q: vec3f, hair: f32, layer: f32, foot: f32) -> Fur {
  // Across the hairs the pattern is fine and along them it is long. Round the body, z takes over from y.
  let leg = smoothstep(0.42, 0.6, q.y);
  let body = select(vec2f(q.y * 0.92 - q.x * 0.38, q.x + q.y * 0.4), vec2f(q.y * 0.62 - q.x * 0.78, q.x * 0.62 + q.y * 0.78), q.x > 0.42 && q.y > 0.7) - vec2f(abs(q.z), 0.0); let limb = vec2f(q.x + abs(q.z) * 0.9, q.y);
  let p = select(limb, body, leg > 0.5);
  var strand = 0.65 * vnoise(p * vec2f(420.0, 26.0)) + 0.35 * vnoise(p * vec2f(900.0, 44.0) + 9.0);
  var lock = vnoise(p * vec2f(95.0, 15.0) + vec2f(0.0, 3.0 * vnoise(p * 21.0)));
  // The short hair of the face and legs is a close nap with no locks in it.
  let nap = 1.0 - smoothstep(0.12, 0.26, hair);
  if (nap > 0.0) { strand = mix(strand, 0.6 * vnoise(p * vec2f(560.0, 210.0)) + 0.4 * vnoise(p * vec2f(1150.0, 420.0) + 5.0), nap); lock = mix(lock, 0.35 + 0.3 * vnoise(p * vec2f(120.0, 60.0)), nap); }
  var o = Fur(1.0, strand, lock, 0.0);
  // Hairs thin out toward their tips, and each lock ends at its own height. From afar the layers thin to nothing.
  if (layer > 0.0) { let reach = 0.55 + 0.6 * lock; o.cover = select(0.0, 1.0, hair > 0.04 && strand > 0.3 + 0.42 * layer / reach + 40.0 * max(foot - 0.004, 0.0)); }
  return o;
}

// The nearest and next nearest of a scatter of points, one to a square, the way to the nearest, and its own number.
// A colour above 1.4 is light the skin gives off. By day such a skin is only a pale tint of it.
fn skinOf(col: vec3f) -> vec3f { let most = max(col.r, max(col.g, col.b)); return select(col, clamp(col - 1.4, vec3f(0.0), vec3f(1.0)) * 0.35 + 0.06, most > 1.0); }

struct Scute { near: f32, next: f32, to: vec2f, own: f32 };
fn scuteAt(p: vec2f) -> Scute {
  let i = floor(p); var o = Scute(9.0, 9.0, vec2f(0.0), 0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let c = i + vec2f(f32(x), f32(y)); let to = c + 0.2 + 0.6 * vec2f(hash2(c), hash2(c + 57.0)) - p; let d = length(to);
    if (d < o.near) { o.next = o.near; o.near = d; o.to = to; o.own = hash2(c + 91.0); } else if (d < o.next) { o.next = d; }
  } }
  return o;
}

struct Hide { albedo: vec3f, n: vec3f };
// Colour and slope of the outside at the rest point q. tile is the kind of skin, layer the layer of fur, foot the size of a pixel, and dusty how much ground sticks to it.
fn hideAt(albedo0: vec3f, n0: vec3f, q: vec3f, tile: f32, fur: Fur, layer: f32, foot: f32, dusty: f32) -> Hide {
  var albedo = min(albedo0, vec3f(0.95)); var n = n0; let hair = hairOf(tile); let near = 1.0 - smoothstep(0.004, 0.02, foot);
  let across = normalize(cross(n, vec3f(0.3, 1.0, 0.2))); let over = cross(n, across); let lay = vec2f(q.x, q.y - abs(q.z));
  if (tile < ${((-26.48 + FEATHERED) / 2).toFixed(4)}) {
    // Small feathers and fish scales overlap in rows.
    let row = q.xy * vec2f(46.0, 60.0); let cell = fract(row + vec2f(0.0, 0.5 * floor(row.x))) - 0.5;
    albedo *= 1.0 - near * 0.35 * smoothstep(0.25, 0.5, length(cell * vec2f(1.0, 0.8)));
  } else if (tile < ${((FEATHERED + SCALED) / 2).toFixed(4)}) {
    // Body feathers: rounded tips lapped over each other toward the tail, each with a shaft and fine barbs.
    let p = vec2f(-lay.x, lay.y) * vec2f(26.0, 30.0); let lane = floor(p.y); let r = vec2f(fract(p.x + 0.5 * (lane % 2.0)), fract(p.y) - 0.5); let along = fract(r.x - 1.3 * r.y * r.y + 0.3); let own = hash2(vec2f(floor(p.x + 0.5 * (lane % 2.0) - 1.3 * r.y * r.y + 0.3), lane));
    let shaft = smoothstep(0.06, 0.0, abs(r.y)); let barb = vnoise(vec2f((r.x + abs(r.y) * 1.4) * 34.0, abs(r.y) * 5.0 + own * 40.0));
    albedo *= 1.0 + near * (0.3 * (own - 0.5) + 0.3 * smoothstep(0.55, 0.95, along) - 0.45 * smoothstep(0.13, 0.0, along) + 0.18 * shaft + 0.2 * (barb - 0.5));
    n = normalize(n + near * (over * r.y * 0.5 + across * (along - 0.5) * 0.22 + across * (barb - 0.5) * 0.12));
  } else if (tile < ${((SCALED + HIDE) / 2).toFixed(4)}) {
    // A reptile's scales: small beads on the flank, broad plates on the back and the snout, dark skin between them.
    let c = scuteAt(lay * vec2f(38.0, 46.0)); let edge = c.next - c.near; let crack = 1.0 - smoothstep(0.03, 0.16, edge);
    albedo *= 1.0 + near * (0.4 * (c.own - 0.5) - 0.6 * crack + 0.16 * smoothstep(0.35, 0.0, c.near));
    n = normalize(n - near * (across * c.to.x + over * c.to.y) * (0.55 - 0.2 * crack));
  } else if (tile < ${((HIDE + BARE) / 2).toFixed(4)}) {
    // Thick hide: folds round the joints, a net of fine cracks, and pores.
    let c = scuteAt(lay * vec2f(58.0, 74.0) + 1.6 * vnoise(lay * 13.0)); let crack = 1.0 - smoothstep(0.02, 0.12, c.next - c.near);
    let fold = vnoise(vec2f(lay.x * 34.0 + 2.0 * vnoise(lay * 9.0), lay.y * 7.0)); let line = smoothstep(0.34, 0.2, fold);
    albedo *= (0.9 + 0.2 * vnoise(lay * 6.0)) * (1.0 + near * (0.16 * (c.own - 0.5) - 0.22 * crack - 0.2 * line));
    n = normalize(n - near * ((across * c.to.x + over * c.to.y) * 0.16 + across * (fold - 0.5) * 0.3));
  } else if (hair < 0.02) {
    // Skin of the nose is pebbled. Hoof and horn are grained along their length.
    let pebble = vnoise(q.xy * 260.0 + q.z * 190.0);
    albedo *= 0.8 + 0.4 * pebble; n = normalize(n + across * near * (pebble - 0.5) * 0.6);
  } else {
    // Locks stand together, with darker hair between and at the roots. Old coats wear, fade and pick up dust low down.
    let rooted = select(0.86, mix(0.55, 1.12, layer), layer > 0.0);
    albedo *= rooted * (1.0 + near * (0.55 * (fur.lock - 0.5) + 0.35 * (fur.strand - 0.5)));
    albedo *= 0.86 + 0.28 * vnoise(q.xy * 9.0 + q.z * 5.0);
    n = normalize(n + across * near * ((fur.lock - 0.5) * 0.5 + (fur.strand - 0.5) * 0.35));
  }
  let dust = smoothstep(0.42, 0.02, q.y) * vnoise(q.xy * 31.0 + q.z * 40.0) * dusty;
  return Hide(mix(albedo, vec3f(0.23, 0.18, 0.12), dust * 0.45), n);
}
// The shine of it: v is the way to the eye, light the sun that reaches it, along the way the hair lies on the picture and wet 1 in the rain or the sea.
fn hideShine(albedo: vec3f, n: vec3f, v: vec3f, sun: vec3f, light: vec3f, sky: vec3f, tile: f32, along: vec3f, shade: f32, wet: f32) -> vec3f {
  let edge = pow(1.0 - max(dot(n, v), 0.0), 3.0); let half = normalize(v + sun); let ndl = max(dot(n, sun), 0.0); let hair = hairOf(tile); let facing = max(dot(n, half), 0.0);
  if (tile < ${((HIDE + BARE) / 2).toFixed(4)}) {
    let slick = select(select(0.05, 0.1, tile < ${((SCALED + HIDE) / 2).toFixed(4)}), 0.05, tile < ${((FEATHERED + SCALED) / 2).toFixed(4)}) + 0.3 * wet;
    return (albedo * 0.5 + 0.02) * edge * shade * sky + light * ndl * slick * pow(facing, 26.0 + 90.0 * wet) + sky * wet * (0.02 + 0.3 * edge) * shade;
  }
  // Wet skin, polished horn.
  if (hair < 0.02) { return sky * (0.03 + 0.25 * edge) * shade + light * ndl * 0.16 * pow(facing, 42.0); }
  // A hair is a thin cylinder: it shines in a cone about its own length, and lets light through at the outline (Kajiya and Kay 1989).
  let th = dot(along, half); let shine = pow(sqrt(max(1.0 - th * th, 0.0)), 60.0);
  return (albedo * 0.5 + 0.012) * shine * ndl * light * 0.28 * (1.0 - 0.5 * hair) * (1.0 + 2.0 * wet) + (albedo * 0.7 + 0.015) * edge * shade * (sky * 0.9 + light * (0.25 + 1.3 * pow(max(dot(-v, sun), 0.0), 4.0)));
}
// An eye: the lid comes down over a wet ball, which mirrors the sky. shut is 0 to 1 and up the ball's own height.
fn eyeAt(albedo: vec3f, n: vec3f, v: vec3f, sun: vec3f, light: vec3f, sky: vec3f) -> vec3f {
  let ndl = max(dot(n, sun), 0.0); let edge = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  return albedo * (sky + light * ndl) + sky * (0.04 + 0.5 * edge) + light * 2.5 * pow(max(dot(n, normalize(v + sun)), 0.0), 260.0);
}
`;
