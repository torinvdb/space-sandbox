// Cliffs with real depth. The height map holds one height for each spot, so on its own a cliff is
// a smooth sheet stretched between two rows of cells. Here every steep cell gets a mesh of its own,
// pushed out from that sheet by the shape of broken rock: beds of uneven thickness, cut into blocks
// by two sets of upright joints. Hard beds stand out as ledges, soft ones lie back under them and
// open into alcoves. The same function shapes the mesh, the light on it and the shade under a ledge.
//
// The push is never inward, so the plain sheet stays hidden behind and no gap can show through.

/** How many squares a side a steep cell is cut into, and how far away each count is used, as a multiple of the length of the cell down its slope. */
export const CRAG_LODS = [{ side: 96, reach: 1.2 }, { side: 48, reach: 4 }, { side: 20, reach: 13 }, { side: 8, reach: 45 }];
const CRAG_FAR = 1500;
export const CRAG_MOST = 9;

export const CRAG_WGSL = /* wgsl */ `
struct Crag { out: f32, shade: f32, tone: f32 };
// The seam under bed i, moved up or down by an amount of its own.
fn seamAt(i: f32, size: f32) -> f32 { return i + 0.6 * (hash2(vec2f(i, size * 7.0)) - 0.5); }
fn hardAt(bed: f32, size: f32) -> f32 { return smoothstep(0.25, 0.75, hash2(vec2f(bed * 1.7 + 3.0, size * 3.1))); }
// Blocks of one size, added to o. p is a point on the plain sheet, h its height within the beds.
fn course(o: ptr<function, Crag>, p: vec3f, h: f32, size: f32, deep: f32, pixel: f32) {
  let seen = 1.0 - smoothstep(0.15, 0.5, pixel / size);
  if (seen <= 0.0 || deep <= 0.0) { (*o).out += deep * 0.5; return; }
  let row = (h + size * 0.45 * (vnoise(p.xz / (size * 5.0) + size) - 0.5)) / size;
  var bed = floor(row);
  if (row < seamAt(bed, size)) { bed -= 1.0; } else if (row > seamAt(bed + 1.0, size)) { bed += 1.0; }
  let low = seamAt(bed, size); let thick = max(seamAt(bed + 1.0, size) - low, 0.05); let t = clamp((row - low) / thick, 0.0, 1.0);
  let hard = hardAt(bed, size); let over = hardAt(bed + 1.0, size);
  // Two sets of joints, nearly square to each other, spaced wider in thick beds and leaning a little.
  let wide = size * (0.9 + 1.5 * hash2(vec2f(bed, 5.0 + size))) * (0.6 + 0.4 * thick);
  let turned = vec2f(p.x * 0.88 + p.z * 0.47, p.z * 0.92 - p.x * 0.39);
  let q = turned / wide + vec2f(hash2(vec2f(bed, 9.0)), hash2(vec2f(bed, 19.0))) * 17.0 + 0.5 * vec2f(vnoise(turned.yx / wide * 0.9 + row), vnoise(turned / wide * 0.9 - row));
  let k = floor(q); let f = q - k; let block = hash2(k + bed * vec2f(3.3, 7.1) + size);
  let joint = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * wide; let seam = min(t, 1.0 - t) * thick * size;
  // Edges are worn: rounded on top, sharper below, and cracks open and close along their length.
  let bevel = max(size * (0.05 + 0.1 * block), pixel * 3.0);
  let open = 0.35 + 0.65 * smoothstep(0.35, 0.7, vnoise(vec2f(turned.x + turned.y, h) / size * vec2f(0.7, 1.1) + size));
  // Both sides of an edge ease to the same depth there, so a mesh or a pixel too coarse for the step sees a slope, never teeth.
  let within = smoothstep(0.0, bevel, joint) * smoothstep(0.0, bevel, seam);
  let next = mix(hardAt(bed - 1.0, size), over, step(0.5, t)); let firm = mix(0.5 * (hard + next), hard, smoothstep(0.0, bevel, seam));
  // Some blocks have fallen out and left a socket.
  let fallen = step(0.86, block);
  var rise = (0.5 * firm + 0.5 * mix(0.45, block * (1.0 - 0.95 * fallen), within)) * mix(1.0 - 0.3 * open, 1.0, within);
  // Alcoves: a soft bed under a hard one is hollowed out, deepest near its roof.
  let hollow = (1.0 - hard) * over * smoothstep(0.5, 0.75, vnoise(turned / (size * 2.6) + bed * 5.0)) * sqrt(max(0.0, 1.0 - pow(abs(t * 1.7 - 1.0), 2.0)));
  rise *= 1.0 - 0.9 * hollow;
  (*o).out += deep * mix(0.5, rise, seen);
  let crack = max(1.0 - smoothstep(0.0, bevel * 0.7, joint), (1.0 - smoothstep(0.0, bevel * 0.7, seam)) * 0.8) * open;
  let roof = smoothstep(0.45, 1.0, t) * max(0.0, over - hard);
  let part = min(1.0, deep / (size * 0.12)) * seen;
  (*o).shade *= 1.0 - part * (1.0 - (1.0 - 0.42 * crack) * (1.0 - 0.5 * roof) * (1.0 - 0.45 * hollow) * (1.0 - 0.3 * fallen));
  (*o).tone *= mix(1.0, (0.84 + 0.2 * hard) * (1.0 + mix(0.07, 0.26, smoothstep(1.0, 6.0, size)) * (hash2(k.yx + bed) - 0.5)), seen);
}
// How far broken rock stands out from the plain sheet at p, up to about deep metres.
fn cragOut(p: vec3f, deep: f32, pixel: f32) -> Crag {
  var o = Crag(0.0, 1.0, 1.0);
  // Beds dip gently and sag over tens of metres.
  let h = p.y + 7.0 * (fbm(p.xz * 0.011, 2) - 0.5) + 0.03 * p.x;
  // Buttresses and bays: the whole face swells and draws back along its length.
  o.out += deep * 0.45 * smoothstep(0.25, 0.75, vnoise(p.xz / 34.0 + p.y * 0.004));
  // Clefts: where joints run close together the rock has gone from top to bottom, leaving pillars between.
  let line = abs(vnoise(p.xz / 13.0 + vec2f(p.y * 0.006, 40.0)) * 0.7 + vnoise(p.xz / 5.0 + 9.0) * 0.3 - 0.5);
  let cleft = 1.0 - smoothstep(0.0, max(0.11, pixel * 0.12), line);
  o.out += deep * 0.3 * (1.0 - cleft); o.shade *= 1.0 - 0.5 * cleft * cleft * (1.0 - smoothstep(2.0, 8.0, pixel));
  course(&o, p, h, 19.0, min(deep * 0.5, 4.2), pixel);
  course(&o, p, h, 5.6, min(deep * 0.32, 1.7), pixel);
  course(&o, p, h, 1.5, min(deep * 0.14, 0.42), pixel);
  if (pixel < 0.12) { course(&o, p, h, 0.42, min(deep * 0.05, 0.07), pixel); }
  return o;
}
// The way out of the hill at a corner of the height map (xyz) and how deep the rock may be broken there (w).
fn cragCorner(cell: vec2i) -> vec4f {
  let n = i32(u.region.y); let s = i32(u.region.w); let m = u.region.x / u.region.y * f32(s); let last = vec2i(n - 1);
  let e = vec2i(s, 0); let r = vec2i(0, s); let c = clamp(cell, vec2i(0), last);
  let gx = textureLoad(heightTex, min(c + e, last), 0).r - textureLoad(heightTex, max(c - e, vec2i(0)), 0).r;
  let gz = textureLoad(heightTex, max(c - r, vec2i(0)), 0).r - textureLoad(heightTex, min(c + r, last), 0).r;
  let slope = length(vec2f(gx, gz)) / (2.0 * m);
  if (slope < 0.95) { return vec4f(0.0, 1.0, 0.0, 0.0); }
  let a = textureLoad(heightTex, min(c + 3 * e, last), 0).r - textureLoad(heightTex, max(c - 3 * e, vec2i(0)), 0).r;
  let b = textureLoad(heightTex, min(c + 3 * r, last), 0).r - textureLoad(heightTex, max(c - 3 * r, vec2i(0)), 0).r;
  return vec4f(normalize(vec3f(-gx, 0.5 * m, -gz)), smoothstep(0.95, 1.8, slope) * min(${CRAG_MOST}.0, 0.11 * length(vec2f(a, b))));
}
struct CragPoint { base: vec3f, out: vec4f, world: vec3f };
fn cragPoint(cell: vec2i, corner: vec2f, fine: f32) -> CragPoint {
  let s = i32(u.region.w); let n = u.region.y; let size = u.region.x; let last = vec2i(i32(n) - 1);
  // The same two triangles as the coarse mesh.
  let upper = corner.x + corner.y > 1.0;
  let i0 = min(cell + select(vec2i(0), vec2i(s), upper), last); let i1 = min(cell + select(vec2i(s, 0), vec2i(0, s), upper), last); let i2 = min(cell + select(vec2i(0, s), vec2i(s, 0), upper), last);
  let w = select(corner, 1.0 - corner, upper); let w0 = 1.0 - w.x - w.y;
  let h = textureLoad(heightTex, i0, 0).r * w0 + textureLoad(heightTex, i1, 0).r * w.x + textureLoad(heightTex, i2, 0).r * w.y;
  let at = vec2f(cell) + corner * f32(s);
  var o: CragPoint;
  o.base = vec3f(((at.x + 0.5) / n - 0.5) * size, h, -((at.y + 0.5) / n - 0.5) * size);
  let a = cragCorner(i0); let b = cragCorner(i1); let c = cragCorner(i2);
  let way = normalize(a.xyz * w0 + b.xyz * w.x + c.xyz * w.y); let deep = a.w * w0 + b.w * w.x + c.w * w.y;
  o.out = vec4f(way, deep);
  // The rock draws back round the eye, so standing against a wall never puts the eye inside it.
  let room = smoothstep(1.5, 1.5 + ${CRAG_MOST}.0, length(o.base - u.eye.xyz));
  // Beds too thin for the mesh to follow are left to the shading. On a steep cell the squares are drawn out down the slope.
  let slope = length(way.xz) / max(4.0 * way.y, 0.02);
  o.world = o.base + way * cragOut(o.base, deep, fine * sqrt(1.0 + slope * slope)).out * room;
  return o;
}
`;

/** Every cell steep enough to be drawn as broken rock: column, row, centre (x, y, z) and length down its slope in metres, six numbers each. */
export function cragCells(height, n, size, step = 1) {
  const m = (size / n) * step, last = Math.floor((n - 1) / step), list = [], steep = new Uint8Array((last + 1) * (last + 1));
  const h = (i, j) => height[Math.min(last, Math.max(0, j)) * step * n + Math.min(last, Math.max(0, i)) * step];
  for (let j = 0; j <= last; j++) for (let i = 0; i <= last; i++) steep[j * (last + 1) + i] = Math.hypot(h(i + 1, j) - h(i - 1, j), h(i, j + 1) - h(i, j - 1)) / (2 * m) > 0.95 ? 1 : 0;
  for (let j = 0; j < last; j++) for (let i = 0; i < last; i++) {
    const c = j * (last + 1) + i;
    if (!(steep[c] | steep[c + 1] | steep[c + last + 1] | steep[c + last + 2])) continue;
    list.push(i * step, j * step, (((i + 0.5) * step + 0.5) / n - 0.5) * size, (h(i, j) + h(i + 1, j) + h(i, j + 1) + h(i + 1, j + 1)) / 4, -(((j + 0.5) * step + 0.5) / n - 0.5) * size,
      Math.hypot(m, Math.max(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)) - Math.min(h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1))));
  }
  return new Float32Array(list);
}

/** Sorts the cells ahead of the eye by how far they are. fwd is the way it looks. Returns the cells to draw, two numbers each, and [first, count] for each level of detail. */
export function pickCrags(cells, eye, fwd) {
  const lists = CRAG_LODS.map(() => []);
  for (let k = 0; k < cells.length; k += 6) {
    const x = cells[k + 2] - eye[0], y = cells[k + 3] - eye[1], z = cells[k + 4] - eye[2], far = Math.hypot(x, y, z), long = cells[k + 5], d = Math.max(0, far - long * 0.5);
    // Leaves out what is behind. The margin covers wide views and some turning.
    if (d > CRAG_FAR || d > 60 && x * fwd[0] + y * fwd[1] + z * fwd[2] < far * 0.3) continue;
    const lod = CRAG_LODS.findIndex((l) => d < l.reach * long);
    if (lod >= 0) lists[lod].push(cells[k], cells[k + 1]);
  }
  const data = new Float32Array(lists.reduce((sum, l) => sum + l.length, 0)), ranges = [];
  let at = 0;
  for (const l of lists) { data.set(l, at); ranges.push([at / 2, l.length / 2]); at += l.length; }
  return { data, ranges };
}

/** Triangles of a square cut into side by side squares, wound like the coarse mesh. */
export function gridIndex(side, rows = side) {
  const index = new Uint32Array(side * rows * 6), row = side + 1;
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < side; i++) {
    const a = j * row + i;
    index[k++] = a; index[k++] = a + 1; index[k++] = a + row; index[k++] = a + 1; index[k++] = a + row + 1; index[k++] = a + row;
  }
  return index;
}
