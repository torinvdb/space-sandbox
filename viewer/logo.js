// The Space Sandbox logo: a wooden sandbox whose sand holds galaxies. Stars drop into the
// sand, and every ripple bends the galaxies it passes. One WebGL 2 fragment shader draws the
// box and sand, points draw the falling stars, and a blur pass adds the glow.
// `film` uses it for the closing shot, and docs/logo.* are frames of it.

/** Seconds from the empty box to the finished logo. */
export const LOGO_DURATION = 6;
/** Seconds after which `loop` frames repeat. */
export const LOGO_LOOP = 8;
/** Width over height of the whole lockup. */
export const LOGO_ASPECT = 1920 / 640;

/** Where stars land, and when in each loop: x, y, seconds. */
const DROPS = [[0.02, 0.05, 0.9], [-1.02, 0.82, 2.9], [1.0, -0.72, 4.9], [0.92, 0.98, 6.7]];
const EYE = { yaw: 0.62, pitch: 0.90, distance: 13, fov: 0.222, aim: [0, 0, -0.08] };

const COMMON = `#version 300 es
precision highp float; precision highp int;
uniform vec2 size; uniform float time, loopLength, looping, reveal, boxIn;
uniform vec3 eye, right, up, ahead; uniform float fov; uniform vec4 frame; uniform vec3 back;
uniform vec3 drops[4];
`;

const SCENE = `${COMMON}
out vec4 color;
const float IN = 1.6, WALL = 0.24, TOP = 0.30, FLOOR = -0.42;

float hash(vec2 p) { uvec2 q = uvec2(ivec2(floor(p)) + 32768); uint n = q.x * 1597334677u ^ q.y * 3812015801u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; return float(n & 0xffffffu) / 16777216.; }
float noise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7; a *= .5; } return s; }
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

/** Seconds since drop i last landed, or a negative number before the first. */
float since(int i) { float a = time - drops[i].z; return looping > .5 ? mod(a, loopLength) : (a < 0. ? a : mod(a, loopLength)); }

/** Height of the ripples at p in x, and how bright their crests are in y. */
vec2 ripples(vec2 p) {
  vec2 sum = vec2(0);
  for (int i = 0; i < 4; i++) {
    float s = since(i); if (s <= 0.) continue;
    float r = length(p - drops[i].xy), front = s * .78, d = r - front;
    float fade = exp(-.27 * s) * smoothstep(0., .18, s) * (1. - smoothstep(4.6, 7.2, s)) / (1. + .5 * front);
    float packet = exp(-d * d / (d < 0. ? .20 + .22 * front : .014));
    float w = cos(d * 19.);
    sum += fade * packet * vec2(.15 * w, .5 + .5 * w);
  }
  return sum;
}
float dunes(vec2 p) {
  float r = length(p);
  return .05 * exp(-r * r * 5.) + .045 * sin(p.x * 2.3 + 1.7 * sin(p.y * 1.4) + .6) * sin(p.y * 1.9 - .4) + .03;
}
float ground(vec2 p) { return dunes(p) + ripples(p).x; }

/** Light held by one spiral galaxy. q is in galaxy radii. */
vec3 galaxy(vec2 q, float spin, float wind, vec3 arm, vec3 edge, vec3 heart) {
  float r = length(q); if (r > 1.5) return vec3(0);
  vec2 s = turn(spin) * q;
  // Noise that is the same half a turn away, so half a turn closes the loop.
  float warp = fbm(s * 2.6 + 9.) + fbm(9. - s * 2.6) - .94, clump = .5 * (fbm(s * 6.5 + 31.) + fbm(31. - s * 6.5));
  float phase = 2. * atan(s.y, s.x) + wind * log(r + .05) + warp * 1.25 * min(1., r * 2.);
  float a = .5 + .5 * cos(phase), disc = exp(-pow(r / .78, 2.6));
  float band = pow(a, 3.) * (.25 + 1.7 * smoothstep(.36, .62, clump));
  float dust = smoothstep(.45, .95, .5 + .5 * cos(phase + 1.35)) * smoothstep(.12, .35, r);
  float knots = smoothstep(.56, .66, clump) * smoothstep(.45, .95, a) * smoothstep(.2, .45, r);
  vec3 c = mix(arm, edge, smoothstep(.25, .85, r)) * (band * 1.15 + .05) * disc;
  c += vec3(1.5, .28, .62) * knots * disc * .8;
  c *= 1. - .72 * dust;
  return c + heart * (1.7 * exp(-pow(r / .065, 1.3)) + .42 * exp(-pow(r / .2, 1.5)));
}
float open_(vec2 p) { return smoothstep(0., .4, reveal - length(p - drops[0].xy)); }

vec3 sky(vec2 p) {
  float spin = 3.14159265 * time / loopLength;
  float a = fbm(p * 1.1 + 4.), b = fbm(p * 1.7 + 17.);
  vec3 c = vec3(.004, .007, .024) + vec3(.004, .05, .085) * smoothstep(.45, .8, a) + vec3(.07, .012, .11) * smoothstep(.5, .8, b);
  c += galaxy((p - vec2(.02, .05)) / 1.12, spin, 5.6, vec3(.42, .72, 1.5), vec3(.35, .3, 1.35), vec3(1.5, 1., .52));
  c += galaxy(turn(.5) * (p - vec2(-1.02, .82)) * vec2(1., 1.5) / .56, spin + 1., 5., vec3(1.3, .42, 1.1), vec3(.55, .25, 1.2), vec3(1.5, .85, .7)) * .9;
  c += galaxy(turn(-.7) * (p - vec2(1., -.72)) * vec2(1., 1.35) / .54, -spin + 2., -5., vec3(.3, 1.1, 1.05), vec3(.15, .5, 1.1), vec3(1.3, 1.15, .8)) * .9;
  c += galaxy(turn(.2) * (p - vec2(.92, .98)) * vec2(1., 1.9) / .42, spin + .6, 5., vec3(1.4, .72, .34), vec3(.9, .3, .4), vec3(1.5, 1.1, .7)) * .85;
  return c;
}

float slab(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float side(vec3 p) { // two stacked planks, the end posts and the seat board on one wall
  float y = p.y - IN - WALL * .5;
  float d = slab(vec3(p.x, y, p.z - .105), vec3(IN + WALL, WALL * .5 - .03, .125), .03);
  d = min(d, slab(vec3(p.x, y, p.z + .20), vec3(IN + WALL, WALL * .5 - .03, .15), .03));
  return d;
}
float wood(vec3 p) {
  vec3 q = p; if (abs(q.x) > abs(q.y)) q = vec3(q.y, q.x, q.z);
  float d = side(vec3(q.x, abs(q.y), q.z));
  vec3 s = vec3(abs(p.xy) - (IN + WALL * .5), p.z);           // corner posts
  d = min(d, slab(s - vec3(0, 0, -.03), vec3(WALL * .5 + .035, WALL * .5 + .035, .37), .035));
  // The rim: one flat board on each side, with mitred corners.
  float ring = max(abs(p.x), abs(p.y)) - IN - WALL * .5, w = WALL * .5 + .07;
  vec2 k = vec2(abs(ring) - w, abs(p.z - .265) - .04) + .02;
  float rim = length(max(k, 0.)) + min(max(k.x, k.y), 0.) - .02;
  float miter = abs(abs(p.x) - abs(p.y)) * .7071;
  return min(d, max(rim, .007 - miter));
}
vec2 scene(vec3 p) {
  float w = wood(p), s = max(max(max(abs(p.x), abs(p.y)) - IN - .02, -.3 - p.z), (p.z - ground(p.xy)) * .62);
  return s < w ? vec2(s, 1.) : vec2(w, 0.);
}
vec3 facing(vec3 p) { vec2 e = vec2(.0025, -.0025); return normalize(e.xyy * wood(p + e.xyy) + e.yyx * wood(p + e.yyx) + e.yxy * wood(p + e.yxy) + e.xxx * wood(p + e.xxx)); }
float shade(vec3 p, vec3 l) { float s = 1., t = .03; for (int i = 0; i < 22; i++) { float h = wood(p + l * t); s = min(s, 9. * h / t); t += clamp(h, .025, .2); if (s < .01 || t > 3.) break; } return clamp(s, 0., 1.); }

const vec3 SUN = normalize(vec3(-.75, .30, .85));

vec3 sand(vec3 p, float shadow) {
  vec2 xy = p.xy; float e = .012, z = ground(xy);
  vec2 slope = vec2(ground(xy + vec2(e, 0)) - z, ground(xy + vec2(0, e)) - z) / e;
  vec2 rip = ripples(xy), at = xy - slope * .09;              // the crests bend what lies in the sand
  // The nearest grain, and where on its round top this point is.
  float grain = .0125; vec2 g = (xy - slope * .018) / grain, cell = floor(g), off = vec2(0), id = cell; float best = 9.;
  for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { vec2 c = cell + vec2(i, j), o = g - c - .15 - .7 * vec2(hash(c), hash(c + 191.)); float d = dot(o, o); if (d < best) { best = d; off = o; id = c; } }
  off *= 1.5; float q = min(1., dot(off, off)), a = hash(id + 57.), b = hash(id + 411.), c = hash(id + 733.);
  vec3 n = normalize(vec3(-slope * 1.3 + off * .75, sqrt(1. - q * .92)));
  float lit = max(0., dot(n, SUN)) * shadow, o = open_(xy);
  vec3 light = sky(at) * o; float l = dot(light, vec3(.3, .5, .2));
  vec3 dry = mix(vec3(.80, .56, .30), vec3(.95, .76, .48), a) * (.75 + .5 * b);
  vec3 body = mix(dry, mix(vec3(.060, .056, .095), light / (.5 + l), .45), o * .97);
  vec3 col = body * (lit * vec3(1.05, .92, .74) * mix(.95, .62, o) + vec3(.13, .16, .27));
  col += light * (.38 + .85 * a * a) * (1. + 1.4 * rip.y);
  col += vec3(.25, .55, .85) * rip.y * (.10 + .22 * a) * o;
  float star = step(.9925, b), blink = .55 + .45 * sin(6.2831853 * (time / loopLength * (2. + floor(c * 4.)) + a));
  col += star * o * exp(-q * 1.5) * blink * (1. + 5. * c * c) * mix(vec3(1., .8, .55), vec3(.65, .85, 1.), step(.45, c)) * (1. + 2. * rip.y);
  vec3 half_ = normalize(SUN - ahead); col += pow(max(0., dot(n, half_)), 50.) * shadow * (c > .8 ? .9 : .08);
  float rim = min(IN - abs(xy.x), IN - abs(xy.y));
  return col * (.32 + .68 * smoothstep(0., .22, rim));
}
vec3 plank(vec3 p, float shadow) {
  vec3 n = facing(p), q = p; bool swap = abs(p.x) > abs(p.y); if (swap) { q.xy = q.yx; }
  float board = floor(q.y * .5) * 7. + (p.z > .22 ? 3. : p.z > -.035 ? 1. : 2.) + (swap ? 11. : 0.);
  vec2 along = vec2(q.x * .55 + board * 3.1, (abs(n.z) > .6 ? q.y : p.z) * 9. + board);
  float ringy = fbm(along * vec2(1., 1.3)), line = .5 + .5 * sin((along.y * 1.6 + ringy * 5.) * 4.), fine = fbm(along * vec2(9., 14.));
  vec3 c = mix(vec3(.26, .105, .032), vec3(.62, .31, .115), .25 + .5 * ringy + .25 * line) * (.72 + .5 * fine);
  float lit = max(0., dot(n, SUN)) * shadow;
  vec3 col = c * (lit * vec3(1.5, 1.3, 1.05) + vec3(.16, .2, .32) * (.55 + .45 * n.z) + max(0., dot(n, normalize(vec3(.8, -.5, .2)))) * vec3(.10, .16, .30));
  // Light from the galaxies on the inner faces, and a lamp line between the planks outside.
  float inner = smoothstep(IN + .05, IN - .02, max(abs(p.x), abs(p.y)));
  if (inner > 0. && p.z < TOP) { vec3 g = sky(p.xy * .93) * open_(p.xy); col += c * g * 1.1 * inner * exp(-max(0., p.z - ground(p.xy)) * 6.); }
  float gap = exp(-abs(p.z + .035) * 38.) * step(IN + WALL * .5, max(abs(p.x), abs(p.y)));
  col += gap * vec3(.10, .75, 1.15) * smoothstep(0., 1., reveal) * .9;
  return col + pow(max(0., dot(n, normalize(SUN - ahead))), 28.) * .12 * shadow;
}
vec4 look(vec2 px) {
  vec2 uv = (px - frame.xy) / frame.z;
  vec3 dir = normalize(ahead + (right * uv.x + up * uv.y) * fov), p; float t = 9.; vec2 h = vec2(1);
  for (int i = 0; i < 90; i++) { p = eye + dir * t; h = scene(p); if (h.x < .0012 * 1.0 || t > 18.) break; t += h.x; }
  if (t > 18.) {                                                 // glow on the table around the box
    float s = (-.42 - eye.z) / dir.z; vec2 g = eye.xy + dir.xy * s; vec2 k = max(abs(g) - IN - WALL, 0.); float d = length(k);
    return vec4(vec3(.05, .30, .46) * exp(-d * 3.8) * .42 * (1. - smoothstep(.8, 1.8, d)) * smoothstep(0., 1., reveal), .6 * exp(-d * 5.)) * boxIn;
  }
  float shadow = shade(p + (h.y > .5 ? vec3(0, 0, .012) : facing(p) * .012), SUN);
  return vec4(min((h.y > .5 ? sand(p, shadow) : plank(p, shadow)), 6.) * boxIn, boxIn);
}
void main() {
  color = vec4(0);
  if (abs(gl_FragCoord.x - frame.x) > frame.z * 1.9 || boxIn <= 0.) return;
  for (int i = 0; i < 4; i++) color += look(gl_FragCoord.xy + vec2(i & 1, i >> 1) * .5 - .25) * .25; // four samples a pixel
}`;

const SQUARE = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

// Stars that fall into the sand, and the grains each one throws up.
const SPARKS = `${COMMON}
out vec4 tint;
float h(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  int i = gl_VertexID / 40, k = gl_VertexID % 40; vec3 d = drops[i]; float s = time - d.z; if (looping > .5) { s = mod(s, loopLength); if (s > loopLength - .7) s -= loopLength; }
  else if (s > loopLength - .7) s = mod(s + .7, loopLength) - .7;
  vec3 p; float a = 0., r = 0.;
  if (k < 14) { float u = s - float(k) * .012; if (u > -.7 && s < 0.02) { p = vec3(d.xy + vec2(.55, .25) * -u, .05 + u * u * 3.4 - u * .9); a = (1. - float(k) / 14.) * smoothstep(-.7, -.45, u); r = 9. * (1. - float(k) / 18.); } tint = vec4(1., .93, .75, 1.) * a * a; }
  else { float n = float(gl_VertexID) * 1.37, g = h(n) * 6.2832, v = .25 + .55 * h(n + 3.), z = .9 + 1.1 * h(n + 7.); if (s > 0. && s < 1.3) { p = vec3(d.xy + vec2(cos(g), sin(g)) * v * s, .04 + z * s - 2.4 * s * s); if (p.z > 0.) { a = 1. - s / 1.3; r = 2. + 3.4 * h(n + 11.); } } tint = mix(vec4(1., .78, .42, 1.), vec4(.6, .88, 1., 1.), step(.5, h(n + 5.))) * a; }
  vec3 v = p - eye; float z = dot(v, ahead); vec2 uv = vec2(dot(v, right), dot(v, up)) / z / fov;
  gl_Position = a > 0. ? vec4((uv * frame.z + frame.xy) / size * 2. - 1., 0., 1.) : vec4(9, 9, 9, 1); gl_PointSize = max(1., r * frame.z / 300.);
}`;
const SPARK = `#version 300 es
precision highp float; in vec4 tint; out vec4 color;
void main() { vec2 p = gl_PointCoord * 2. - 1.; color = tint * exp(-dot(p, p) * 4.) * 1.6; color.a = 0.; }`;

const BLUR = `#version 300 es
precision highp float; uniform sampler2D image; uniform vec2 step_; uniform float cut; out vec4 color;
void main() { vec2 s = 1. / vec2(textureSize(image, 0)), at = cut > 0. ? gl_FragCoord.xy * 4. * s : gl_FragCoord.xy * s; vec3 c = vec3(0); float w = 0.;
  if (cut > 0.) { for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { vec3 v = texelFetch(image, ivec2(gl_FragCoord.xy) * 4 + ivec2(i, j), 0).rgb; c += max(v - cut, 0.); } color = vec4(min(c / 16., 3.), 1.); return; }
  for (int i = -14; i < 15; i++) { float k = exp(-float(i * i) / 60.); c += texture(image, at + float(i) * step_ * s).rgb * k; w += k; } color = vec4(c / w, 1.); }`;

const FINISH = `${COMMON}
uniform sampler2D image, bloom, words; uniform vec4 wordBox; uniform float wordsIn, stars; out vec4 color;
float hash(vec2 p) { uvec2 q = uvec2(ivec2(floor(p)) + 32768); uint n = q.x * 1597334677u ^ q.y * 3812015801u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; return float(n & 0xffffffu) / 16777216.; }
vec3 film(vec3 x) { x = max(x, 0.) * .92; return pow(clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
void main() {
  vec4 s = texelFetch(image, ivec2(gl_FragCoord.xy), 0); vec3 glow = texture(bloom, gl_FragCoord.xy / size).rgb;
  vec3 c = back * (1. - s.a); vec2 px = gl_FragCoord.xy; float unit = frame.z / 300.;
  vec2 cell = floor(px / (9. * unit)), o = fract(px / (9. * unit)) - .2 - .6 * vec2(hash(cell + 5.), hash(cell + 77.)); float pick = hash(cell);
  c += stars * step(.988, pick) * (1. - s.a) * exp(-dot(o, o) * 60.) * vec3(.55, .7, 1.) * (.3 + .7 * hash(cell + 9.));
  c = c + film(s.rgb + glow * .55);
  vec2 w = (px - wordBox.xy) / wordBox.zw;                       // lettering: red is SPACE, green is SANDBOX
  if (wordsIn > 0. && all(greaterThan(w, vec2(-.1))) && all(lessThan(w, vec2(1.1)))) {
    vec2 at = vec2(w.x, 1. - w.y); vec4 m = texture(words, at); float halo = textureLod(words, at, 4.5).r + textureLod(words, at, 4.5).g;
    float d = distance(px, frame.xy) / frame.z, sweep = 0.;
    // Each ripple that leaves the box runs on over the letters as light.
    for (int i = 0; i < 4; i++) { float a = time - drops[i].z; if (looping > .5) a = mod(a, loopLength); else if (a < 0.) continue; else a = mod(a, loopLength); float x = d - .2 - a * .95; sweep += exp(-x * x * 26.) * smoothstep(5.5, 3., a); }
    float shown = smoothstep(0., .25, wordsIn * 1.35 - w.x), g = hash(px / max(1., 1.6 * unit) + 90.), h = hash(px / max(1., 1.6 * unit) + 300.);
    vec3 steel = mix(vec3(.62, .80, .95), vec3(1.), smoothstep(.40, .95, w.y)), dune = mix(vec3(.86, .52, .22), vec3(1., .80, .48), smoothstep(0., .34, w.y)) * (.74 + .42 * g);
    dune += step(.985, h) * vec3(.5, .55, .6);
    halo *= smoothstep(0., .08, min(min(w.x, 1. - w.x) + .1, min(w.y, 1. - w.y) + .1));
    c += halo * shown * mix(vec3(.02, .08, .13), vec3(.12, .42, .62), min(1., sweep)) * .5;
    c = mix(c, steel * (.93 + .3 * sweep), m.r * shown); c = mix(c, dune * (1. + .55 * sweep) + sweep * vec3(.02, .08, .12), m.g * shown);
  }
  color = vec4(c, 1.);
}`;

const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

/** Letters as a texture: SPACE in red, SANDBOX under it in green, both the same width. */
function lettering(width, family) {
  const c = new OffscreenCanvas(width, Math.round(width * 0.42)), g = c.getContext('2d');
  g.globalCompositeOperation = 'lighter';
  const line = (text, fill, bottom, weight, gap) => {
    const wide = (px) => { g.font = `${weight} ${px}px ${family}`; const w = [...text].map((l) => g.measureText(l).width); return { w, sum: w.reduce((a, b) => a + b, 0) + gap * px * (text.length - 1) }; };
    const px = (100 * width * 0.985) / wide(100).sum, { w } = wide(px); let x = width * 0.0075;
    g.fillStyle = fill; for (const [i, l] of [...text].entries()) { g.fillText(l, x, bottom); x += w[i] + gap * px; }
  };
  line('SPACE', '#f00', c.height * 0.585, 800, 0.075);
  line('SANDBOX', '#0f0', c.height * 0.965, 700, 0.09);
  return c;
}

/**
 * Sets up the logo on a canvas. options: `font` a CSS family that is already loaded,
 * `words` false for the box alone, `background` as [r, g, b] from 0 to 1, `stars` for a
 * faint star field behind it, `scale` for a margin. Returns draw(seconds, { loop }).
 */
export function createLogo(canvas, { font = 'Orbitron, sans-serif', words = true, background = [0.024, 0.043, 0.086], stars = true, scale = 1 } = {}) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: false, antialias: false });
  if (!gl) throw new Error('This browser has no WebGL 2, which the logo needs.');
  gl.getExtension('EXT_color_buffer_float');
  const make = (vertex, fragment) => {
    const p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };
  const scene = make(SQUARE, SCENE), sparks = make(SPARKS, SPARK), blur = make(SQUARE, BLUR), finish = make(SQUARE, FINISH);
  const W = canvas.width, H = canvas.height, target = (w, h) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h };
  };
  const full = target(W, H), small = [target(W >> 2, H >> 2), target(W >> 2, H >> 2)];

  // The lockup fits the canvas: box on the left, letters on the right, or the box alone.
  const wide = scale * Math.min(W, H * LOGO_ASPECT), half = words ? wide * 0.178 : scale * Math.min(W, H) * 0.48;
  const box = words ? [W / 2 - wide * 0.293, H / 2, half, 0] : [W / 2, H / 2, half, 0];
  const text = [W / 2 - wide * 0.075, H / 2 - wide * 0.52 * 0.42 * 0.5, wide * 0.52, wide * 0.52 * 0.42];
  const letters = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, letters);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, words ? lettering(Math.ceil(text[2]), font) : new OffscreenCanvas(1, 1));
  gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const { yaw, pitch, distance, fov, aim } = EYE, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const ahead = [-sy * cp, cy * cp, -sp], right = [cy, sy, 0], up = [-sy * sp, cy * sp, cp], eye = aim.map((v, i) => v - ahead[i] * distance);
  const pass = (program, to, set) => {
    gl.useProgram(program); gl.bindFramebuffer(gl.FRAMEBUFFER, to?.f ?? null); gl.viewport(0, 0, to?.w ?? W, to?.h ?? H);
    const at = (n) => gl.getUniformLocation(program, n); set(at); return at;
  };
  const image = (at, name, unit, texture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(at(name), unit); };
  gl.bindVertexArray(gl.createVertexArray());

  return function draw(seconds, { loop = false } = {}) {
    const t = seconds, shared = (at) => {
      gl.uniform2f(at('size'), W, H); gl.uniform1f(at('time'), t); gl.uniform1f(at('loopLength'), LOGO_LOOP); gl.uniform1f(at('looping'), loop ? 1 : 0);
      gl.uniform1f(at('reveal'), loop ? 9 : Math.max(0, t - DROPS[0][2]) * 0.95); gl.uniform1f(at('boxIn'), loop ? 1 : smooth(0, 0.7, t)); gl.uniform1f(at('fov'), fov);
      for (const [n, v] of Object.entries({ eye, right, up, ahead, back: background })) gl.uniform3fv(at(n), v);
      gl.uniform4fv(at('frame'), box); gl.uniform3fv(at('drops'), DROPS.flat());
    };
    gl.disable(gl.BLEND); pass(scene, full, shared); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); pass(sparks, full, shared); gl.drawArrays(gl.POINTS, 0, 160); gl.disable(gl.BLEND);
    for (const [from, to, step, cut] of [[full, small[0], [0, 0], 0.75], [small[0], small[1], [1, 0], 0], [small[1], small[0], [0, 1], 0]]) {
      pass(blur, to, (at) => { image(at, 'image', 0, from.t); gl.uniform2fv(at('step_'), step); gl.uniform1f(at('cut'), cut); }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    pass(finish, null, (at) => {
      shared(at); image(at, 'image', 0, full.t); image(at, 'bloom', 1, small[0].t); image(at, 'words', 2, letters);
      gl.uniform4fv(at('wordBox'), text); gl.uniform1f(at('wordsIn'), !words ? 0 : loop ? 9 : smooth(1.7, 4.2, t)); gl.uniform1f(at('stars'), stars ? 1 : 0);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish();
  };
}
