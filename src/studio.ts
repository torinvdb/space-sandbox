import { project } from './project.ts';
// The studio's side of the local server: a library of everything baked, quick
// previews while editing, and bakes run as child processes with their progress.
// Everything stays under the output folder. Nothing leaves the machine.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAtmosphere, elementsOf, estimateAir, massForRadius, rockyComposition } from './core/composition.ts';
import { ELEMENTS } from './core/elements.ts';
import { cellOfDirection } from './core/cubesphere.ts';
import { BIOMES, SEABEDS } from './core/globe.ts';
import { EDIT_RANGES, SYSTEM_DEFAULTS, SYSTEM_RANGES, buildSystem, validateSystemRecipe } from './core/system.ts';
import { ATMOSPHERES, DEFAULTS, RANGES, validateRecipe } from './recipe.ts';

const ext = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
const CLI = fileURLToPath(new URL(`./cli${ext}`, import.meta.url));
const RECIPES = fileURLToPath(new URL('../recipes', import.meta.url));
const STUDIO = '.studio';

interface Job {
  id: string;
  kind: 'bake' | 'region';
  title: string;
  state: 'running' | 'done' | 'failed';
  started: number;
  seconds: number;
  /** Worlds baked so far and in all, for a system. */
  done: number;
  total: number;
  log: string[];
  result: unknown;
  error: string | null;
  /** What to open when it finishes: a system id, a planet id or a region. */
  open: { system?: string; planet?: string; region?: string };
}

const jobs: Job[] = [];
let nextJob = 1;

const json = (res: ServerResponse, status: number, value: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
};

function inside(root: string, path: string): string | null {
  const full = resolve(root, path);
  return full.startsWith(root + sep) ? full : null;
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((done, fail) => {
    let text = '';
    req.on('data', (c) => { text += c; if (text.length > 1e6) { fail(new Error('Request too large.')); req.destroy(); } });
    req.on('end', () => { try { done(text ? JSON.parse(text) : {}); } catch { fail(new Error('The request is not valid JSON.')); } });
  });
}

const readJson = (path: string) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };

function regionsOf(dir: string) {
  const root = join(dir, 'regions');
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((r) => existsSync(join(root, r, 'region.json'))).sort().map((name) => {
    const info = readJson(join(root, name, 'region.json'));
    return { name, setting: info?.setting ?? null, numbers: info?.numbers ? { lowestM: info.numbers.lowestM, highestM: info.numbers.highestM, waterShare: info.numbers.waterShare, plantCount: info.numbers.plantCount } : null, centre: info?.centre ?? null, sizeM: info?.sizeM ?? null };
  });
}

function planetEntry(dataRoot: string, id: string) {
  const dir = join(dataRoot, id);
  const metrics = readJson(join(dir, 'metrics.json'));
  return {
    id, faceSize: readJson(join(dir, 'manifest.json'))?.faceSize, recipe: readJson(join(dir, 'recipe.json')), regions: regionsOf(dir),
    metrics: metrics ? { landFraction: metrics.landFraction, biomeShare: metrics.biomeShare, seabedShare: metrics.seabedShare, highestM: metrics.heightM?.max, lowestM: metrics.heightM?.min } : null,
    bakedAt: statSync(join(dir, 'manifest.json')).mtimeMs,
  };
}

/** Everything baked under the output folder. */
export function library(dataRoot: string) {
  const systems = [], planets = [];
  for (const d of existsSync(dataRoot) ? readdirSync(dataRoot).sort() : []) {
    if (d.startsWith('.')) continue;
    if (existsSync(join(dataRoot, d, 'manifest.json'))) planets.push(planetEntry(dataRoot, d));
    const sys = readJson(join(dataRoot, d, 'system.json'));
    if (sys) {
      const worlds: Record<string, unknown> = {};
      for (const b of sys.bodies) if (existsSync(join(dataRoot, d, 'worlds', b.id, 'manifest.json'))) worlds[b.id] = planetEntry(dataRoot, `${d}/worlds/${b.id}`);
      systems.push({ id: d, system: sys, worlds, bakedAt: statSync(join(dataRoot, d, 'system.json')).mtimeMs });
    }
  }
  return { systems, planets };
}

function startJob(dataRoot: string, kind: Job['kind'], title: string, args: string[], open: Job['open']): Job {
  const job: Job = { id: String(nextJob++), kind, title, state: 'running', started: Date.now(), seconds: 0, done: 0, total: 0, log: [], result: null, error: null, open };
  jobs.unshift(job);
  if (jobs.length > 30) jobs.length = 30;
  const child = spawn(process.execPath, [CLI, ...args], { cwd: dataRoot, env: { ...process.env, SPACE_SANDBOX_PROGRESS: '1' } });
  let out = '', err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => {
    err += c;
    for (const line of String(c).split('\n').map((l) => l.trim()).filter(Boolean)) {
      job.log.push(line);
      const m = /\((\d+)\/(\d+)\)$/.exec(line);
      if (m) { job.done = Number(m[1]); job.total = Number(m[2]); }
    }
  });
  child.on('close', (code) => {
    job.seconds = (Date.now() - job.started) / 1000;
    if (code === 0) { job.state = 'done'; try { job.result = JSON.parse(out); } catch { job.result = out; } }
    else {
      job.state = 'failed';
      const last = err.trim().split('\n').pop() ?? '';
      try { const e = JSON.parse(last); job.error = e.fix ? `${e.error} ${e.fix}` : e.error; } catch { job.error = last || `Exited with code ${code}.`; }
    }
  });
  return job;
}

/**
 * A baked globe resampled to a small latitude and longitude grid for the holo
 * table: height in metres (int16) and biome index (uint8), both base64. Row 0 is
 * the north pole row; column 0 is longitude -180. Same axes as the globe maps:
 * y is north, longitude 0 faces +x and longitude 90 faces -z.
 */
export function holoMap(dir: string, w = 192, h = 96) {
  const manifest = readJson(join(dir, 'manifest.json'));
  if (!manifest) return null;
  const n = manifest.faceSize;
  const hb = readFileSync(join(dir, 'globe', 'height.i16'));
  const heights = new Int16Array(hb.buffer, hb.byteOffset, hb.byteLength / 2);
  const biomes = readFileSync(join(dir, 'globe', 'biome.u8'));
  const height = new Int16Array(w * h), biome = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const lat = (0.5 - (j + 0.5) / h) * Math.PI;
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w - 0.5) * 2 * Math.PI;
      const c = Math.cos(lat);
      const cell = cellOfDirection(n, c * Math.cos(lon), Math.sin(lat), -c * Math.sin(lon));
      height[j * w + i] = heights[cell];
      biome[j * w + i] = biomes[cell];
    }
  }
  const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  return { w, h, height: b64(height), biome: b64(biome), biomes: manifest.biomes, recipe: readJson(join(dir, 'recipe.json')) };
}

const previewSlot = (recipe: unknown) => createHash('sha1').update(JSON.stringify(recipe)).digest('hex').slice(0, 12);

/** Runs one quick command and answers with what it prints. */
function runCommand(res: ServerResponse, dataRoot: string, args: string[]): Promise<void> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: dataRoot });
    let out = '', err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => {
      if (code === 0) json(res, 200, JSON.parse(out));
      else {
        const last = err.trim().split('\n').pop() ?? '';
        try { const e = JSON.parse(last); json(res, 400, { errors: [e.fix ? `${e.error} ${e.fix}` : e.error] }); } catch { json(res, 500, { errors: [last || 'The command failed.'] }); }
      }
      done();
    });
  });
}

/** Handles /api/studio/*. Returns false if the path is not one of ours. */
export async function handleStudio(req: IncomingMessage, res: ServerResponse, path: string, dataRoot: string): Promise<boolean> {
  if (!path.startsWith('/api/studio/')) return false;
  const route = path.slice('/api/studio/'.length);
  try {
    if (route === 'library' && req.method === 'GET') { json(res, 200, library(dataRoot)); return true; }
    if (route === 'elements' && req.method === 'GET') { json(res, 200, ELEMENTS); return true; }
    if (route === 'defaults' && req.method === 'GET') {
      const examples = readdirSync(RECIPES).filter((f) => f.endsWith('.json')).sort().map((f) => ({ name: f.slice(0, -5), recipe: readJson(join(RECIPES, f)) }));
      json(res, 200, {
        planet: DEFAULTS, planetRanges: RANGES, atmospheres: ATMOSPHERES,
        system: SYSTEM_DEFAULTS, systemRanges: SYSTEM_RANGES, editRanges: EDIT_RANGES,
        biomes: BIOMES, seabeds: SEABEDS.slice(1), examples,
      });
      return true;
    }
    if (route === 'holo' && req.method === 'GET') {
      const planet = new URL(req.url ?? '', 'http://localhost').searchParams.get('planet') ?? '';
      const dir = inside(dataRoot, planet);
      const map = dir && existsSync(join(dir, 'manifest.json')) ? holoMap(dir) : null;
      if (!map) { json(res, 404, { errors: [`No baked planet ${planet}.`] }); return true; }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'max-age=60' });
      res.end(JSON.stringify(map));
      return true;
    }
    if (route === 'jobs' && req.method === 'GET') { json(res, 200, jobs.map((j) => ({ ...j, seconds: j.state === 'running' ? (Date.now() - j.started) / 1000 : j.seconds, log: j.log.slice(-6) }))); return true; }

    if (req.method !== 'POST') { json(res, 405, { error: 'Use POST.' }); return true; }
    const body = (await readBody(req)) as Record<string, unknown>;

    if (route === 'project/open' || route === 'project/save') {
      try { json(res, 200, project(body, route === 'project/save')); }
      catch (err) { json(res, 400, { errors: [(err as Error).message] }); }
      return true;
    }
    if (route === 'system/preview') {
      const v = validateSystemRecipe(body.recipe);
      if (!v.recipe) { json(res, 400, { errors: v.errors }); return true; }
      json(res, 200, buildSystem(v.recipe));
      return true;
    }
    if (route === 'planet/physics') {
      // A standalone planet sets its radius: find the mass its layers need, then everything that follows.
      const radiusKm = Number(body.radiusKm), iron = Number(body.iron ?? 0.32), water = Number(body.water ?? 0.0005), meanC = Number(body.meanC ?? 15);
      if (!(radiusKm >= 200 && radiusKm <= 30000)) { json(res, 400, { errors: ['Physics needs a radius from 200 to 30000 km.'] }); return true; }
      const bulk = { iron, rock: Math.max(0, 1 - iron - water), water, gas: 0 };
      const mass = massForRadius(radiusKm, bulk);
      // The mean surface temperature stands in for the equilibrium temperature here.
      const comp = rockyComposition(mass, bulk, '', meanC + 273.15);
      comp.atmosphere = checkAtmosphere(comp.interior.escapeKms, Math.max(30, meanC + 273.15 - 33));
      comp.air = estimateAir(comp.atmosphere.kept, meanC + 273.15, comp.waterLayerKm > 0.05, false);
      comp.elements = elementsOf(bulk);
      json(res, 200, { massEarth: mass, composition: comp });
      return true;
    }
    if (route === 'planet/preview') {
      const v = validateRecipe(body.recipe);
      if (!v.recipe) { json(res, 400, { errors: v.errors }); return true; }
      // A small, fast bake into a scratch folder, shown in the globe viewer.
      const slot = `${STUDIO}/preview/${previewSlot(v.recipe)}`;
      const dir = join(dataRoot, slot);
      if (!existsSync(join(dir, 'manifest.json'))) {
        const file = join(dataRoot, STUDIO, 'preview-recipe.json');
        mkdirSync(join(dataRoot, STUDIO), { recursive: true });
        writeFileSync(file, JSON.stringify(v.recipe));
        const ok = await new Promise<boolean>((done) => {
          const c = spawn(process.execPath, [CLI, 'bake', file, '--out', dir, '--size', '64', '--no-sheet'], { cwd: dataRoot });
          c.on('close', (code) => done(code === 0));
        });
        if (!ok) { json(res, 500, { errors: ['The preview bake failed.'] }); return true; }
      }
      json(res, 200, { planet: slot, metrics: readJson(join(dir, 'metrics.json')) });
      return true;
    }
    if (route === 'bake') {
      const recipe = body.recipe as Record<string, unknown>;
      const system = recipe && recipe.kind === 'system';
      const v = system ? validateSystemRecipe(recipe) : validateRecipe(recipe);
      if (!v.recipe) { json(res, 400, { errors: v.errors }); return true; }
      const id = v.recipe.id;
      const recipes = join(dataRoot, STUDIO, 'recipes');
      mkdirSync(recipes, { recursive: true });
      const file = join(recipes, `${id}.json`);
      writeFileSync(file, JSON.stringify(recipe, null, 2) + '\n');
      const args = ['bake', file, '--out', join(dataRoot, id)];
      if (!system && typeof body.size === 'number') args.push('--size', String(body.size));
      json(res, 200, startJob(dataRoot, 'bake', `Bake ${id}`, args, system ? { system: id } : { planet: id }));
      return true;
    }
    if (route === 'creature/world' || route === 'creature/place') {
      const planet = String(body.planet ?? ''), dir = inside(dataRoot, planet);
      if (!dir || !existsSync(join(dir, 'manifest.json'))) { json(res, 400, { errors: [`No baked planet ${planet}.`] }); return true; }
      if (route === 'creature/world') { await runCommand(res, dataRoot, ['creature', '--like', 'red deer', '--on', dir]); return true; }
      const file = join(dataRoot, STUDIO, 'creature.json');
      mkdirSync(join(dataRoot, STUDIO), { recursive: true });
      writeFileSync(file, JSON.stringify(body.creature));
      await runCommand(res, dataRoot, ['creature', file, '--on', dir, '--place', ...(body.role ? ['--role', String(body.role)] : [])]);
      return true;
    }
    if (route === 'region') {
      const planet = String(body.planet ?? '');
      const dir = inside(dataRoot, planet);
      if (!dir || !existsSync(join(dir, 'manifest.json'))) { json(res, 400, { errors: [`No baked planet ${planet}.`] }); return true; }
      const args = ['region', dir];
      for (const key of ['biome', 'landform', 'seabed', 'lat', 'lon', 'km', 'name']) if (body[key] !== undefined && body[key] !== '') args.push(`--${key}`, String(body[key]));
      const name = String(body.name || body.seabed || body.landform || body.biome || 'place').replace(/ /g, '-');
      json(res, 200, startJob(dataRoot, 'region', `Bake a place on ${planet.replace('/worlds/', ' ')}`, args, { planet, region: name }));
      return true;
    }
    if (route === 'delete') {
      // Only whole systems, planets and places: never anything outside the output folder.
      const target = String(body.path ?? '');
      const dir = inside(dataRoot, target);
      const known = dir && (existsSync(join(dir, 'system.json')) || existsSync(join(dir, 'manifest.json')) || existsSync(join(dir, 'region.json')));
      if (!dir || !known) { json(res, 400, { errors: [`${target} is not a system, planet or place.`] }); return true; }
      rmSync(dir, { recursive: true, force: true });
      json(res, 200, { ok: true });
      return true;
    }
    json(res, 404, { error: `No studio route ${route}.` });
  } catch (err) {
    json(res, 500, { errors: [(err as Error).message] });
  }
  return true;
}
