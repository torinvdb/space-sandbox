#!/usr/bin/env node
// The command line tool. Every stage of the generator is one command here, and
// this is the only surface that people, scripts and AI agents need.

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellOfDirection } from './core/cubesphere.ts';
import { BIOMES, SEABEDS, bakeGlobe } from './core/globe.ts';
import { makeGrid } from './core/grid.ts';
import { bakeCountry } from './core/country.ts';
import { hash3, seedFromString } from './core/hash.ts';
import { LANDFORMS, volcanoOf } from './core/landforms.ts';
import { bakeRegion, type Coast } from './core/region.ts';
import { CREATURE_FORMAT, ROLES, checkRole, creatureFile, removeCreature, roleOf, worldOf, writeCreature } from './creature.ts';
import { launchWebGpuBrowser, runDirector } from './director.ts';
import { runDoctor } from './doctor.ts';
import { DEFAULTS, validateRecipe, type Recipe } from './recipe.ts';
import { ANIMALS, TRAITS, animal, evolve, express, fitness, randomCreature, readGenome, type Genome } from '../viewer/sim/genome.js';
import { buildBeast } from '../viewer/beasts.js';
import { exportGlb } from '../viewer/gltf.js';
import { systemEvents } from '../viewer/sim/smallbodies.js';
import { SYSTEM_DEFAULTS, buildSystem, validateSystemRecipe, type StarSystem, type SystemRecipe } from './core/system.ts';
import { planetHistory, regionHistory } from './life.ts';
import { readFit, readRegionInfo, writeCountry, writeRegion } from './regionstore.ts';
import { encodePng } from './render/png.ts';
import { renderRegionSheet } from './render/regionsheet.ts';
import { renderSheet } from './render/sheet.ts';
import { measureGlobe } from './report/metrics.ts';
import { startViewer } from './serve.ts';
import { hashGlobe, readGlobe, readManifest, writeGlobe } from './store.ts';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXAMPLES = join(PACKAGE_ROOT, 'recipes');
const VERSION = (JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string }).version;

function exampleNames(): string[] {
  return readdirSync(EXAMPLES).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
}

const HELP = `space-sandbox ${VERSION}

Start here:
  doctor                         Check that this machine can run everything.
  demo                           Bake a Sun-like star system and ground on its temperate world, then open the viewer.

Recipes:
  new <id> [--system]            Write <id>.json: a planet recipe, or a star system recipe with --system.
  validate <recipe>              Check a recipe and list the defaults it relies on.
  bake <recipe> [options]        Bake a planet, or a star system and every rocky world in it.
      --out <dir>                Output folder. Default: out/<recipe id>
      --size <n>                 Cells along a cube face edge. Default: 256 for a planet, 128 for system worlds.
      --no-sheet                 Skip the check sheets.

Planets:
  measure <planet>               Print the numbers file for a baked planet.
  sheet <planet>                 Render the check sheet again.
  verify <planet>                Bake again from the stored recipe and compare every map hash.
  region <planet> [options]      Bake one explorable patch of ground on a baked planet.
      --biome <name>             A typical spot in that biome, on a river where there is one.
      --coast                    Lay the patch across a shoreline. Narrow it down with --biome, --landform or --seabed
      --landform <name>          Or the clearest case of a landform: volcano, canyon, glacial valley, fjord, delta, ...
      --seabed <name>            Or a spot on that kind of sea floor: coral reef, kelp forest, seagrass meadow, ...
      --lat <deg> --lon <deg>    Or an exact spot.
      --km <n>                   Edge length in km, 0.5 to 64. Default: 4
      --size <n>                 Cells along an edge, 64 to 2048. Default: 768
      --name <name>              Folder name under <planet>/regions. Default: the biome name.
      --no-around                Leave out the land around the patch, out to the horizon. Saves about 20 seconds.
      --around <name>            Only bake the land around a patch that is already baked.

  history <planet>               Work out the planet's ice ages: cooling, ice, sea level and biomes, up to today.
      --years <n>                Default: 400000
  life <planet> --region <name>  Let the plants and animals of a patch live on for some years, and list what happened.
                             On a sea floor, only flyers and swimmers of your own.
      --years <n>                Default: 100
      --warming <C>              Change the climate by this much from the first day. Default: 0

Creatures:
  creature [file] [options]      Make a creature, change it, let it evolve, or put it on a planet. Prints it with its weight, speed and fitness.
      --list                     The animals to start from, and every trait with its range.
      --like <animal>            Start from a known animal.
      --random <seed>            Draw one nobody has seen. The same seed gives the same creature.
      --wild <n>                 How strange a random one may be, 0 to 1. Default: 0.6
      --set <trait>=<value>      Change a trait. Can be repeated.
      --on <planet>              Judge it for that planet. Default: Earth
      --evolve <n>               Let it adapt to that planet for n generations. --seed <n> gives another line.
      --place [--role <role>]    Let it live on that planet as grazer, heavy, hunter, flyer or swimmer. Default: what it is made for
      --remove <role>            Give that role back to the planet's own animals.
      --out <file>               Save the creature JSON.
      --glb <file>               Export the creature mesh as a glTF 2.0 binary (.glb).

Star systems:
  events <system> [options]      List dated events: comets at their closest, meteor showers.
      --from <y> --to <y>        Years since the start. Default: 0 to 10

Viewing:
  view [dir] [options]           Serve the viewers for everything baked under dir. Default: out
      --port <n>                 Default: 4173
      --host <addr>              Default: 127.0.0.1. Use 0.0.0.0 inside Docker.
  shot <target> --out <png>      Save a picture with no window. Needs Playwright.
    A star system:
      --day --focus --dist       Days since the start, body to look at, camera distance in AU.
      --yaw --pitch --boost      Camera angles in radians, smallest body size on screen in pixels.
      --mode rails|gravity       Kepler orbits or N-body gravity.
      --orbits --comets --belts  0 hides them.
      --frames --fps --speed     A run of numbered pictures, at --speed days for each second of film.
    A planet:
      --lon --lat --dist         Camera longitude and latitude in degrees, distance in planet radii.
      --sun --sunh               Sun direction and height in degrees. The height also sets the season.
      --clouds --air --size WxH  Cloud amount 0 to 100, air density percent, picture size.
      --hours --aurora           Hours of weather since the start, aurora 0 to 100.
      --ago <years>              The planet up to 400,000 years ago: ice sheets, sea level and biomes of that age.
      --airheight <n>            Air drawn n tenths as tall as true scale, 10 to 150. Default: 80
    A patch of ground (--region <name>):
      --x --z --h --yaw --pitch  Eye position (metres east and south of centre, height) and view angles.
      --hour --clouds --rain --wind  Time of day 0 to 24, weather 0 to 100.
      --month --hours --auto 1  Time of year 1 to 12, and weather from the global simulation at that hour.
      --years --warming --fire   Years of plant and animal life to pass first (0 for today's), C of climate change, hours since a fire was lit.
      --snow --temp --aurora     Snow on the ground 0 to 1, air temperature in C, aurora 0 to 100.
      --shower --meteors         Meteor shower by number from 0, and how many times its real rate.
      --web 1 --webx --webz --webyaw  Hang a spider's web at that spot, turned by that many degrees.
      --aperture --samples       Lens opening in millimetres and eye positions per picture, for the blur close to the web.
    A creature (a file, or the name of a known animal):
      --act <movement>           stand, walk, trot, run, graze, stalk, rest, fly, swim or sprint. Default: walk
      --yaw --pitch --far        Camera angles in radians, and how far off it stands. Default distance: 2.35
      --bones                    Show the skeleton inside the skin.
      --frames --fps             A run of numbered pictures.
    deep-space:
      --ly <n>                   Distance from the Sun in light years, 3 to 900 million. Default: 120000
      --yaw --pitch --fov        Camera angles in radians, field of view in degrees.

<recipe> is a path to a JSON file or the name of an example: ${exampleNames().join(', ')}.
<planet> is a baked planet folder, a planet id under out/, or <system>/<body> for a world in a system.

Output is JSON on stdout. Errors are JSON on stderr when stdout is not a terminal.
Exit codes: 0 success, 1 a check failed, 2 bad input.
`;

// Errors carry a fix, so a person or an agent knows the next step.
function fail(error: string, fix?: string, code = 2): never {
  if (process.stderr.isTTY) process.stderr.write(`error: ${error}\n${fix ? `fix:   ${fix}\n` : ''}`);
  else process.stderr.write(JSON.stringify({ ok: false, error, fix }) + '\n');
  process.exit(code);
}

function print(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  if (value === undefined || value.startsWith('--')) fail(`${name} needs a value.`, `space-sandbox help`);
  return value;
}

function numberOption(args: string[], name: string, fallback: number, min: number, max: number, whole = false): number {
  const raw = option(args, name);
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
    fail(`${name} must be ${whole ? 'a whole number' : 'a number'} from ${min} to ${max}, got ${raw}.`);
  }
  return value;
}

/** A recipe argument is a file path, or the name of a bundled example. */
function recipePath(arg: string | undefined): string {
  if (!arg) fail('Missing recipe.', `Pass a recipe file, or an example name: ${exampleNames().join(', ')}`);
  if (existsSync(arg)) return arg;
  const example = join(EXAMPLES, `${arg.replace(/\.json$/, '')}.json`);
  if (existsSync(example)) return example;
  fail(`No recipe file or example named "${arg}".`, `Examples: ${exampleNames().join(', ')}. Or write one with: space-sandbox new ${arg}`);
}

function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (err) {
    fail(`${path} is not valid JSON: ${(err as Error).message}`, 'Fix the JSON syntax, or start again with: space-sandbox new <id>');
  }
}

const isSystem = (value: unknown) => typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'system';

function loadSystemRecipe(path: string): { recipe: SystemRecipe; defaulted: string[] } {
  const result = validateSystemRecipe(readJson(path));
  if (!result.recipe) fail(`${path} has ${result.errors.length} problem(s): ${result.errors.join(' ')}`, 'The fields and their ranges are in schema/system.schema.json.');
  return { recipe: result.recipe, defaulted: result.defaulted };
}

function loadRecipe(path: string): { recipe: Recipe; defaulted: string[] } {
  const parsed = readJson(path);
  if (isSystem(parsed)) fail(`${path} is a star system recipe.`, `Bake it with: space-sandbox bake ${path}`);
  const result = validateRecipe(parsed);
  if (!result.recipe) fail(`${path} has ${result.errors.length} problem(s): ${result.errors.join(' ')}`, 'The fields and their ranges are in schema/recipe.schema.json.');
  return { recipe: result.recipe, defaulted: result.defaulted };
}

/** A planet argument is a baked folder, or an id under out/. */
function planetDir(arg: string | undefined): string {
  if (!arg) fail('Missing planet folder.', 'Bake one first: space-sandbox bake temperate');
  const [system, body] = arg.split('/');
  const tries = [arg, join('out', arg)];
  if (system && body) tries.push(join('out', system, 'worlds', body));
  for (const dir of tries) {
    if (existsSync(join(dir, 'manifest.json'))) return dir;
  }
  if (existsSync(join(arg, 'system.json')) || existsSync(join('out', arg, 'system.json'))) {
    fail(`${arg} is a star system, not a planet.`, `Name a world in it, for example ${basename(arg)}/b. The worlds are listed in system.json.`);
  }
  fail(`${arg} is not a baked planet (no manifest.json).`, `Bake it first: space-sandbox bake ${basename(arg)}`);
}

function storedRecipe(dir: string): Recipe {
  return JSON.parse(readFileSync(join(dir, 'recipe.json'), 'utf8')) as Recipe;
}

function writeSheet(dir: string, recipe: Recipe): void {
  const sheet = renderSheet(readGlobe(dir), recipe);
  writeFileSync(join(dir, 'sheet.png'), encodePng(sheet.width, sheet.height, sheet.rgb));
}

function bakeWorld(recipe: Recipe, dir: string, size: number, sheet: boolean) {
  const globe = bakeGlobe(recipe, size);
  const manifest = writeGlobe(dir, recipe, globe);
  const metrics = measureGlobe(globe, recipe.oceanFraction > 0, recipe.radiusKm);
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
  if (sheet) writeSheet(dir, recipe);
  return { manifest, metrics };
}

/** Bakes a star system: system.json, then a globe for every rocky body. */
function bakeSystem(recipe: SystemRecipe, args: string[]) {
  const dir = option(args, '--out') ?? join('out', recipe.id);
  const size = numberOption(args, '--size', 128, 16, 1024, true);
  const started = Date.now();
  const system = buildSystem(recipe);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'system.json'), JSON.stringify(system, null, 2) + '\n');
  const worlds: { id: string; out: string; kind: string; landFraction: number }[] = [];
  const total = system.bodies.filter((b) => b.world).length;
  for (const body of system.bodies) {
    if (!body.world) continue;
    // Moons are small and seen from far away, so they get half the cells.
    const n = body.parent === 'star' ? size : Math.max(16, size >> 1);
    const out = join(dir, 'worlds', body.id);
    const { metrics } = bakeWorld(body.world, out, n, !args.includes('--no-sheet'));
    worlds.push({ id: body.id, out, kind: body.kind, landFraction: metrics.landFraction });
    if (process.stderr.isTTY || process.env.SPACE_SANDBOX_PROGRESS) process.stderr.write(`  baked ${body.name} (${worlds.length}/${total})\n`);
  }
  return {
    ok: true, out: dir, seconds: (Date.now() - started) / 1000,
    star: system.star.blackHole ? `black hole, ${system.star.massSun} Sun masses` : `${system.star.spectralClass} class, ${system.star.massSun} Sun masses, ${system.star.temperatureK} K`,
    ...(system.companion ? { companion: `${system.companion.mode} pair, ${system.companion.spectralClass} class, ${system.companion.massSun} Sun masses, ${system.companion.orbit.a} AU away` } : {}),
    bodies: system.bodies.length, comets: system.comets.length, belts: system.belts.length, worlds: worlds.length, habitable: habitableWorlds(system),
  };
}

function habitableWorlds(system: StarSystem): string[] {
  return system.bodies.filter((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310).map((b) => b.id);
}

function bake(recipeArg: string | undefined, args: string[]) {
  const path = recipePath(recipeArg);
  if (isSystem(readJson(path))) return bakeSystem(loadSystemRecipe(path).recipe, args);
  const { recipe } = loadRecipe(path);
  const size = numberOption(args, '--size', 256, 16, 4096, true);
  const dir = option(args, '--out') ?? join('out', recipe.id);
  const started = Date.now();
  const { manifest, metrics } = bakeWorld(recipe, dir, size, !args.includes('--no-sheet'));
  return { ok: true, out: dir, faceSize: size, seconds: (Date.now() - started) / 1000, landFraction: metrics.landFraction, heightSha256: manifest.maps.height.sha256 };
}

/** Bakes the land around a patch that is already on disk. */
function around(dir: string, globe: ReturnType<typeof readGlobe>, recipe: ReturnType<typeof storedRecipe>) {
  const info = readRegionInfo(dir);
  const levels = bakeCountry(globe, {
    centre: info.centre.direction, sizeM: info.sizeM, n: info.cells, radiusKm: recipe.radiusKm, hasSea: recipe.oceanFraction > 0,
    hasAir: recipe.atmosphere !== 'none', wetness: recipe.wetness, seed: seedFromString(recipe.seed) ^ 0x3003, coast: info.setting.coast,
  }, readFit(dir));
  writeCountry(dir, levels);
  return levels.length ? levels[levels.length - 1].sizeM / 1000 : 0;
}

/** Finds a place where the land asked for meets the sea, and the way inland from there. */
function shoreline(globe: ReturnType<typeof readGlobe>, hasSea: boolean, biome: string | undefined, landform: string | undefined, seabed: string | undefined, target: string): { direction: [number, number, number]; coast: Coast } {
  if (!hasSea) fail('This planet has no sea, so it has no coast.', 'Choose a planet whose recipe has oceanFraction above 0.', 1);
  const pick = (names: readonly string[], value: string | undefined, what: string) => {
    const kind = value === undefined ? -1 : names.indexOf(value);
    if (value !== undefined && kind < 1) fail(`Unknown ${what} "${value}".`, `Choose one of: ${names.slice(1).join(', ')}`);
    return kind;
  };
  const b = pick(BIOMES, biome, 'biome'), l = pick(LANDFORMS, landform, 'landform'), s = pick(SEABEDS, seabed, 'seabed'), grid = makeGrid(globe.n);
  let best = -1, over = -1, bestScore = -Infinity;
  for (let c = 0; c < grid.cells; c++) {
    if (globe.seabed[c] || (b > 0 && globe.biome[c] !== b) || (l > 0 && globe.landform[c] !== l)) continue;
    let wet = 0, to = -1;
    for (let k = 0; k < 8; k++) { const nb = grid.nb[c * 8 + k]; if (globe.biome[nb] !== 0) continue; wet++; if (s > 0 ? globe.seabed[nb] === s : to < 0) to = nb; }
    if (to < 0) continue;
    // About half sea, warm and green where there is a choice, and no big river to drown the beach.
    const score = -Math.abs(wet - 3) * 4 + Math.min(20, globe.temp[c] / 100) * 0.4 + (globe.biome[c] === 7 || globe.biome[c] === 8 || globe.biome[c] === 4 ? 4 : 0) + (globe.landform[c] === 2 ? 4 : 0) - (globe.flow[c] > 12 ? 12 : 0) + hash3(11, c, 0, 0) / 4294967296;
    if (score > bestScore) { bestScore = score; best = c; over = to; }
  }
  if (best < 0) fail('This planet has no such coast.', `Leave out --biome, --landform or --seabed, or see ${join(target, 'metrics.json')} for what it has.`, 1);
  const mid = [0, 1, 2].map((e) => grid.dir[best * 3 + e] + grid.dir[over * 3 + e]), size = Math.hypot(...mid);
  const [x, y, z] = mid.map((v) => v / size), way = [0, 1, 2].map((e) => grid.dir[best * 3 + e] - grid.dir[over * 3 + e]);
  const flat = Math.sqrt(x * x + z * z) || 1, east = (way[0] * z - way[2] * x) / flat, north = (-way[0] * x * y + way[1] * (x * x + z * z) - way[2] * z * y) / flat, long = Math.sqrt(east * east + north * north) || 1;
  return { direction: [x, y, z], coast: { cell: best, inland: [east / long, north / long] } };
}

function region(planetArg: string | undefined, args: string[]) {
  const target = planetDir(planetArg);
  const recipe = storedRecipe(target);
  if (args.includes('--around')) {
    const name = option(args, '--around') as string, dir = join(target, 'regions', name), started = Date.now();
    if (!existsSync(join(dir, 'region.json'))) fail(`${basename(target)} has no region named ${name}.`, `space-sandbox region ${basename(target)} --biome <name> --name ${name}`);
    return { ok: true, out: dir, name, countryKm: around(dir, readGlobe(target), recipe), seconds: (Date.now() - started) / 1000 };
  }
  const globe = readGlobe(target);
  let direction: [number, number, number];
  const wanted = option(args, '--biome');
  const wantedBed = option(args, '--seabed');
  const wantedForm = option(args, '--landform');
  let coast: Coast | undefined;
  if (args.includes('--coast')) {
    ({ direction, coast } = shoreline(globe, recipe.oceanFraction > 0, wanted, wantedForm, wantedBed, target));
  } else if (wantedForm) {
    const kind = (LANDFORMS as readonly string[]).indexOf(wantedForm);
    if (kind < 1) fail(`Unknown landform "${wantedForm}".`, `Choose one of: ${LANDFORMS.slice(1).join(', ')}`);
    // The clearest case of it: the most relief for high country, the biggest river for low, and green if there is a choice.
    const grid = makeGrid(globe.n), rivers = kind >= 13, flat = kind === 1 || kind === 4 || kind === 11 || kind === 12;
    let best = -1, bestScore = -Infinity;
    for (let c = 0; c < grid.cells; c++) {
      if (globe.landform[c] !== kind) continue;
      let same = 0, lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 8; k++) { const nb = grid.nb[c * 8 + k], v = Math.max(0, globe.height[nb]); if (globe.landform[nb] === kind) same++; if (v < lo) lo = v; if (v > hi) hi = v; }
      const relief = Math.min(1600, hi - lo);
      const score = same * 6 + (rivers ? Math.min(900, globe.flow[c]) * 0.05 : flat ? -relief * 0.01 : relief * 0.03) + (globe.biome[c] === 1 && kind !== 11 ? -60 : 0) + (kind === 8 ? Math.min(400, globe.flow[c]) * 0.08 : 0)
        // An erupting volcano makes the better picture.
        + ((kind === 5 || kind === 6) && volcanoOf(seedFromString(recipe.seed), c, kind === 6).active ? 60 : 0);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best < 0) fail(`This planet has no ${wantedForm}.`, `See landformShare in ${join(target, 'metrics.json')} for the landforms it has.`, 1);
    direction = [grid.dir[best * 3], grid.dir[best * 3 + 1], grid.dir[best * 3 + 2]];
  } else if (wantedBed) {
    const kind = (SEABEDS as readonly string[]).indexOf(wantedBed);
    if (kind < 1) fail(`Unknown seabed "${wantedBed}".`, `Choose one of: ${SEABEDS.slice(1).join(', ')}`);
    // A typical spot inside that kind of sea floor; for shallow kinds, one beside the coast.
    const grid = makeGrid(globe.n);
    const shallow = kind >= 2 && kind <= 5;
    let best = -1, bestScore = -Infinity;
    for (let c = 0; c < grid.cells; c++) {
      if (globe.seabed[c] !== kind) continue;
      let same = 0, land = 0;
      for (let k = 0; k < 8; k++) { const nb = grid.nb[c * 8 + k]; if (globe.seabed[nb] === kind) same++; if (!globe.seabed[nb]) land++; }
      const score = same * 10 + (shallow && land ? 25 - land * 2 : 0) + (hash3(7, c, 0, 0) / 4294967296);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best < 0) fail(`This planet has no ${wantedBed}.`, `See seabedShare in ${join(target, 'metrics.json')} for the sea floor it has.`, 1);
    direction = [grid.dir[best * 3], grid.dir[best * 3 + 1], grid.dir[best * 3 + 2]];
  } else if (wanted) {
    const kind = (BIOMES as readonly string[]).indexOf(wanted);
    if (kind < 0) fail(`Unknown biome "${wanted}".`, `Choose one of: ${BIOMES.join(', ')}`);
    // A typical spot: deep inside the biome, on a middling river if there is one.
    const grid = makeGrid(globe.n);
    let best = -1, bestScore = -Infinity;
    for (let c = 0; c < grid.cells; c++) {
      if (globe.biome[c] !== kind) continue;
      let same = 0;
      for (let k = 0; k < 8; k++) if (globe.biome[grid.nb[c * 8 + k]] === kind) same++;
      const score = same * 10 - Math.abs(globe.flow[c] - 35) * 0.2;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best < 0) fail(`This planet has no ${wanted}.`, `See biomeShare in ${join(target, 'metrics.json')} for the biomes it has.`, 1);
    direction = [grid.dir[best * 3], grid.dir[best * 3 + 1], grid.dir[best * 3 + 2]];
  } else {
    if (option(args, '--lat') === undefined && option(args, '--lon') === undefined) {
      fail('region needs a place.', `Pass --biome <name>, --landform <name>, --seabed <name>, --coast or --lat <deg> --lon <deg>. Biomes: ${BIOMES.join(', ')}`);
    }
    const lat = (numberOption(args, '--lat', 0, -90, 90) * Math.PI) / 180;
    const lon = (numberOption(args, '--lon', 0, -180, 180) * Math.PI) / 180;
    direction = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  }
  // A volcano or a trough needs more room than a meadow.
  const km = numberOption(args, '--km', wantedForm && /volcano|glacial|fjord|canyon/.test(wantedForm) ? 8 : 4, 0.5, 64);
  const size = numberOption(args, '--size', 768, 64, 2048, true);
  const latDeg = (Math.asin(direction[1]) * 180) / Math.PI, lonDeg = (Math.atan2(direction[0], direction[2]) * 180) / Math.PI;
  const started = Date.now();
  const patch = bakeRegion(globe, {
    centre: direction, sizeM: km * 1000, n: size, radiusKm: recipe.radiusKm, hasSea: recipe.oceanFraction > 0,
    hasAir: recipe.atmosphere !== 'none', wetness: recipe.wetness, seed: seedFromString(recipe.seed) ^ 0x3003, coast,
  });
  const name = option(args, '--name') ?? (coast ? [wantedForm ?? wantedBed ?? wanted, 'coast'].filter(Boolean).join(' ').replace(/ /g, '-') : undefined) ?? (wantedForm ?? wantedBed ?? BIOMES[globe.biome[cellOfDirection(globe.n, direction[0], direction[1], direction[2])]]).replace(/ /g, '-');
  const dir = join(target, 'regions', name);
  const info = writeRegion(dir, name, { latDeg: Math.round(latDeg * 100) / 100, lonDeg: Math.round(lonDeg * 100) / 100, direction }, patch);
  const sheet = renderRegionSheet(patch);
  writeFileSync(join(dir, 'sheet.png'), encodePng(sheet.width, sheet.height, sheet.rgb));
  const countryKm = args.includes('--no-around') ? 0 : around(dir, globe, recipe);
  return { ok: true, out: dir, name, countryKm, seconds: (Date.now() - started) / 1000, setting: info.setting, numbers: info.numbers };
}

async function view(root: string, args: string[]) {
  const port = numberOption(args, '--port', 4173, 0, 65535, true);
  const host = option(args, '--host') ?? '127.0.0.1';
  try {
    const started = await startViewer(root, port, host);
    const shown = host === '0.0.0.0' ? '127.0.0.1' : host;
    const base = `http://${shown}:${started.port}/`;
    return { ok: true, url: base, studio: base, planet: `${base}index.html`, system: `${base}system.html`, ground: `${base}ground.html`, serving: root };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') fail(`Port ${port} is in use.`, `space-sandbox view ${root} --port ${port + 1}`);
    throw err;
  }
}

function systemDir(arg: string | undefined): string | null {
  if (!arg) return null;
  for (const dir of [arg, join('out', arg)]) if (existsSync(join(dir, 'system.json'))) return dir;
  return null;
}

const isCreature = (arg: string | undefined) => !!arg && ((arg in ANIMALS && !existsSync(join('out', arg))) || (arg.endsWith('.json') && existsSync(arg) && (readJson(arg) as { format?: string }).format === CREATURE_FORMAT));
function genomeFrom(make: () => Genome): Genome {
  try { return make(); } catch (err) { fail((err as Error).message, 'See every trait and animal with: space-sandbox creature --list'); }
}

function creature(args: string[]) {
  if (args.includes('--list')) return { ok: true, animals: Object.keys(ANIMALS), roles: ROLES, traits: TRAITS };
  const file = args[0] && !args[0].startsWith('--') ? args[0] : undefined, on = option(args, '--on'), dir = on === undefined ? null : resolve(planetDir(on));
  const planet = () => dir ?? fail('Say which planet.', 'Add --on <planet>.');
  const gone = option(args, '--remove');
  if (gone !== undefined) {
    if (!ROLES.includes(gone)) fail(`Unknown role "${gone}".`, `Choose one of: ${ROLES.join(', ')}`);
    return { ok: true, planet: planet(), role: gone, removed: removeCreature(planet(), gone) };
  }
  const like = option(args, '--like'), seed = option(args, '--random');
  if (file && !existsSync(file)) fail(`No creature file ${file}.`, 'Make one: space-sandbox creature --random 1 --out creature.json');
  let genome = genomeFrom(() => {
    if (file) return readGenome(readJson(file));
    if (seed !== undefined) return randomCreature(seed, { wild: numberOption(args, '--wild', 0.6, 0, 1) });
    if (like !== undefined && !(like in ANIMALS)) throw new Error(`No animal called "${like}".`);
    return animal(like ?? fail('creature needs something to start from.', 'Pass a creature file, --like <animal> or --random <seed>.'));
  });
  const set: Record<string, unknown> = {};
  args.forEach((arg, i) => {
    if (arg !== '--set') return;
    const [key, ...rest] = (args[i + 1] ?? '').split('='), text = rest.join('=');
    if (!rest.length) fail('--set needs <trait>=<value>.', 'For example: --set size=2.5');
    set[key] = TRAITS[key]?.range ? Number(text) : text;
  });
  if (Object.keys(set).length) genome = genomeFrom(() => readGenome({ ...genome, ...set }));
  const world = dir ? worldOf(dir) : {}, generations = option(args, '--evolve') === undefined ? 0 : numberOption(args, '--evolve', 60, 1, 2000, true), before = fitness(genome, world).fit;
  if (generations) genome = evolve(genome, world, { generations, seed: option(args, '--seed') ?? '1' }).creature;
  const out = option(args, '--out');
  if (out) writeCreature(out, genome);
  const glb = option(args, '--glb');
  if (glb) {
    mkdirSync(dirname(resolve(glb)), { recursive: true });
    writeFileSync(glb, exportGlb(buildBeast(express(genome), 0), { name: genome.name, scale: genome.size }));
  }
  let placed: { role: string; file: string } | undefined;
  if (args.includes('--place')) {
    const role = option(args, '--role') ?? roleOf(genome);
    if (!ROLES.includes(role)) fail(`Unknown role "${role}".`, `Choose one of: ${ROLES.join(', ')}`);
    const problem = checkRole(genome, role);
    if (problem) fail(problem);
    if (role === 'swimmer' && !(storedRecipe(planet()).oceanFraction > 0)) fail('This planet has no sea.', 'Choose a planet whose recipe has oceanFraction above 0.', 1);
    placed = { role, file: creatureFile(planet(), role) };
    writeCreature(placed.file, genome);
  }
  const now = fitness(genome, world), round = (v: number) => Number(v.toPrecision(3));
  return {
    ok: true, creature: genome, massKg: round(now.massKg), topSpeedKmh: round(now.speedMs * 3.6), fit: round(now.fit), reasons: Object.fromEntries(Object.entries(now.reasons).map(([k, v]) => [k, round(v)])),
    ...(dir ? { planet: dir, world } : {}), ...(generations ? { generations, fitBefore: round(before) } : {}), ...(out ? { file: out } : {}), ...(glb ? { glb } : {}), ...(placed ? { placed } : {}),
  };
}

async function shot(planetArg: string | undefined, args: string[]) {
  const deepSpace = planetArg === 'deep-space';
  const systemAt = deepSpace ? null : systemDir(planetArg);
  const living = isCreature(planetArg);
  const dir = deepSpace || living ? join(process.cwd(), 'out') : resolve(systemAt ?? planetDir(planetArg));
  const out = option(args, '--out') ?? fail('shot needs --out <file.png>.');
  const require = createRequire(import.meta.url);
  let playwright: { chromium: { launch(o: object): Promise<any> } };
  try {
    const paths = [process.cwd(), ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean)];
    playwright = require(require.resolve('playwright', { paths }));
  } catch { fail('shot needs Playwright, which is not installed.', 'npm install --no-save playwright && npx playwright install chromium'); }
  // Keep system.json in scope for the same composition and starlight as the viewer.
  const system = dirname(dirname(dir));
  const world = !systemAt && !living && basename(dirname(dir)) === 'worlds' && existsSync(join(system, 'system.json'));
  const { server, port } = await startViewer(world ? dirname(system) : dirname(dir), 0);
  const [w, h] = (option(args, '--size') ?? '1280x800').split('x').map(Number);
  if (!(w > 0 && h > 0)) fail('--size must look like 1280x800.');
  const deg = (name: string, fallback: number) => (Number(option(args, name) ?? fallback) * Math.PI) / 180;
  const query = new URLSearchParams({
    planet: world ? `${basename(system)}/worlds/${basename(dir)}` : basename(dir), ui: '0', offscreen: '1', t: option(args, '--time') ?? '40',
    lon: String(deg('--lon', 20)), lat: String(deg('--lat', 15)), dist: option(args, '--dist') ?? '3.2',
    sun: option(args, '--sun') ?? '-40', season: option(args, '--sunh') ?? '18',
    relief: option(args, '--relief') ?? '22',
  });
  // Left out, the viewer picks the cloud amount from the planet's climate.
  const clouds = option(args, '--clouds');
  if (clouds) query.set('clouds', clouds);
  const air = option(args, '--air');
  if (air) query.set('air', air);
  const airHeight = option(args, '--airheight');
  if (airHeight) query.set('airHeight', airHeight);
  for (const name of ['hours', 'aurora', 'exposure', 'ago']) {
    const value = option(args, `--${name}`);
    if (value !== undefined) query.set(name, value);
  }
  // With --region the picture is taken on the ground, inside a baked patch.
  const regionName = option(args, '--region');
  let page = 'index.html';
  if (deepSpace) {
    page = 'cosmos.html';
    for (const key of [...query.keys()]) if (key !== 'ui' && key !== 'offscreen') query.delete(key);
    query.set('d', String(numberOption(args, '--ly', 120000, 3, 9e8)));
    for (const name of ['yaw', 'pitch', 'fov', 'seed']) {
      const value = option(args, `--${name}`);
      if (value !== undefined) query.set(name, value);
    }
  } else if (living) {
    page = 'creature.html';
    for (const key of [...query.keys()]) if (key !== 'ui' && key !== 'offscreen') query.delete(key);
    query.set('genome', JSON.stringify(genomeFrom(() => (planetArg! in ANIMALS ? animal(planetArg!) : readGenome(readJson(planetArg!))))));
    query.set('t', option(args, '--time') ?? '0.4');
    if (args.includes('--bones')) query.set('bones', '1');
    for (const name of ['act', 'yaw', 'pitch', 'far']) {
      const value = option(args, `--${name}`);
      if (value !== undefined) query.set(name, value);
    }
  } else if (systemAt) {
    page = 'system.html';
    for (const key of [...query.keys()]) if (key !== 'ui' && key !== 'offscreen') query.delete(key);
    query.set('system', basename(dir));
    query.set('t', option(args, '--day') ?? '0');
    for (const name of ['focus', 'dist', 'yaw', 'pitch', 'boost', 'exposure', 'mode', 'orbits', 'comets', 'belts', 'discK']) {
      const value = option(args, `--${name}`);
      if (value !== undefined) query.set(name, value);
    }
  } else if (regionName) {
    if (!existsSync(join(dir, 'regions', regionName, 'region.json'))) {
      fail(`${basename(dir)} has no region named ${regionName}.`, `space-sandbox region ${basename(dir)} --biome <name> --name ${regionName}`);
    }
    page = 'ground.html';
    for (const key of [...query.keys()]) if (key !== 'planet' && key !== 'ui' && key !== 'offscreen') query.delete(key);
    query.set('region', regionName);
    query.set('t', option(args, '--time') ?? '12');
    for (const name of ['x', 'z', 'h', 'yaw', 'pitch', 'hour', 'clouds', 'rain', 'wind', 'haze', 'exposure', 'fov', 'step', 'flash', 'mist', 'soak', 'quality', 'flow', 'lamp', 'moon', 'off', 'winddir', 'auto', 'shower', 'meteors', 'month', 'years', 'warming', 'fire', 'hours', 'snow', 'temp', 'aurora', 'maglat', 'web', 'webx', 'webz', 'webyaw', 'aperture', 'samples']) {
      const value = option(args, `--${name}`);
      if (value !== undefined) query.set(name, value);
    }
  }
  // Use hardware GPU WebGPU when available (100-1000x faster than CPU), with --cpu fallback to SwiftShader.
  const { browser } = await launchWebGpuBrowser(playwright, args.includes('--cpu'));
  try {
    const tab = await browser.newPage({ viewport: { width: w, height: h } });
    tab.on('console', (m: any) => { if (m.type() === 'error') process.stderr.write(m.text() + '\n'); });
    await tab.goto(`http://127.0.0.1:${port}/${page}?${query}`);
    await tab.waitForFunction(systemAt ? '(window.__loaded && window.__frames > 3) || window.__error' : 'window.__frames > 3 || window.__error', null, { timeout: 480000 });
    await tab.waitForTimeout(300);
    const problem = await tab.evaluate('window.__error');
    if (problem) fail(String(problem), 'Run space-sandbox doctor, and check that Playwright installed Chromium.', 1);
    const save = async (file: string) => {
      const dataUrl = (await tab.evaluate('window.__capture()')) as string;
      writeFileSync(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
    };
    // A ground or system view can be recorded as a run of numbered pictures, for a clip.
    const frames = regionName || systemAt || living ? numberOption(args, '--frames', 1, 1, 1000, true) : 1;
    if (frames === 1) { await save(out); return { ok: true, out }; }
    const fps = numberOption(args, '--fps', 12, 1, 60);
    const start = Number(query.get('t'));
    // Ground clips run in seconds. System clips run in days, at --speed days for each second of film.
    const rate = systemAt ? numberOption(args, '--speed', 3, 0, 1e6) : 1;
    const dot = out.lastIndexOf('.') > out.lastIndexOf('/') ? out.lastIndexOf('.') : out.length;
    const files: string[] = [];
    for (let i = 0; i < frames; i++) {
      const drawn = (await tab.evaluate(`window.__seek(${start + (i / fps) * rate})`)) as number;
      await tab.waitForFunction(`window.__frames > ${drawn + 1} || window.__error`, null, { timeout: 120000 });
      const file = `${out.slice(0, dot)}-${String(i).padStart(3, '0')}${out.slice(dot)}`;
      await save(file);
      files.push(file);
    }
    return { ok: true, frames: files.length, first: files[0], last: files[files.length - 1], fps };
  } finally { await browser.close(); server.close(); }
}

const [command, target, ...rest] = process.argv.slice(2);
const args = [target, ...rest].filter((a): a is string => a !== undefined);

switch (command) {
  case 'doctor': {
    const report = await runDoctor(option(args, '--out') ?? 'out', numberOption(args, '--port', 4173, 0, 65535, true));
    if (process.stdout.isTTY && !args.includes('--json')) {
      for (const c of report.checks) {
        console.log(`${c.ok ? 'ok  ' : c.optional ? 'skip' : 'FAIL'}  ${c.name.padEnd(10)} ${c.detail}`);
        if (!c.ok && c.fix) console.log(`      ${''.padEnd(10)} fix: ${c.fix}`);
      }
      console.log(`\n${report.note}`);
    } else print(report);
    if (!report.ok) process.exit(1);
    break;
  }
  case 'demo': {
    // A Sun-like star system, a patch of ground on its temperate world, and the viewer.
    const port = numberOption(args, '--port', 4173, 0, 65535, true);
    const baked = bakeSystem(loadSystemRecipe(recipePath('sunlike')).recipe, []);
    process.stderr.write(`Baked ${baked.out}: ${baked.bodies} bodies in ${baked.seconds} s.\n`);
    const home = baked.habitable[0];
    const worldDir = join(baked.out, 'worlds', home);
    const metrics = JSON.parse(readFileSync(join(worldDir, 'metrics.json'), 'utf8')) as { biomeShare: Record<string, number> };
    const biome = Object.entries(metrics.biomeShare).filter(([name]) => !['ocean', 'ice', 'lake'].includes(name)).sort((a, b) => b[1] - a[1])[0][0];
    const patch = region(worldDir, ['--biome', biome]);
    process.stderr.write(`Baked ${patch.out} in ${patch.seconds} s.\n`);
    const viewer = await view('out', ['--port', String(port), ...(option(args, '--host') ? ['--host', option(args, '--host') as string] : [])]);
    const planet = `sunlike/worlds/${home}`;
    print({ ...viewer, planet: `${viewer.planet}?planet=${planet}`, groundHere: `${viewer.ground}?planet=${planet}&region=${patch.name}` });
    process.stderr.write(`Open ${viewer.studio} for the studio, or ${viewer.system} for the star system. Ctrl+C stops the viewer.\n`);
    break;
  }
  case 'new': {
    const id = target ?? fail('new needs an id.', 'space-sandbox new my-world');
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) fail('The id must be lowercase letters, digits and hyphens.', 'space-sandbox new my-world');
    const file = `${id}.json`;
    if (existsSync(file)) fail(`${file} already exists.`, `Edit it, or pick another id.`);
    const recipe = args.includes('--system') ? { ...SYSTEM_DEFAULTS, id, seed: id } : { ...DEFAULTS, id, seed: id };
    writeFileSync(file, JSON.stringify(recipe, null, 2) + '\n');
    print({ ok: true, recipe: file, next: `space-sandbox bake ${file}` });
    break;
  }
  case 'validate': {
    const path = recipePath(target);
    const { recipe, defaulted } = isSystem(readJson(path)) ? loadSystemRecipe(path) : loadRecipe(path);
    print({ ok: true, id: recipe.id, defaulted });
    break;
  }
  case 'bake':
    print(bake(target, rest));
    break;
  case 'events': {
    const dir = systemDir(target) ?? fail(target ? `${target} is not a baked star system.` : 'events needs a star system.', 'Bake one first: space-sandbox bake sunlike');
    const system = JSON.parse(readFileSync(join(dir, 'system.json'), 'utf8')) as StarSystem;
    if (!system.comets) fail(`${dir} was baked before comets were added.`, 'Bake it again: space-sandbox bake <recipe>');
    const from = numberOption(rest, '--from', 0, -1e6, 1e6), to = numberOption(rest, '--to', from + 10, from, from + 10000);
    const events = systemEvents(system, from, to).map((e) => ({ ...e, time: Math.round(e.time * 1e5) / 1e5, day: Math.round(e.time * 365.25 * 100) / 100 }));
    print({ ok: true, from, to, count: events.length, events });
    break;
  }
  case 'creature':
    print(creature(args));
    break;
  case 'history': {
    const dir = planetDir(target), recipe = storedRecipe(dir), years = numberOption(rest, '--years', 400000, 10000, 800000, true);
    if (recipe.atmosphere === 'none' || !(recipe.wetness > 0) || recipe.poleTempC >= 40) fail(`${basename(dir)} has no ice ages: it has no air, no water or no cold.`, 'Pick a planet with an atmosphere, rain and cold poles.');
    const { frames, ...summary } = planetHistory(readGlobe(dir), recipe.radiusKm, years);
    writeFileSync(join(dir, 'history.json'), JSON.stringify({ ...summary, frames }, null, 1));
    print({ ok: true, file: join(dir, 'history.json'), steps: frames.length, ...summary });
    break;
  }
  case 'life': {
    const dir = planetDir(target), name = option(rest, '--region') ?? fail('life needs a patch of ground.', 'Add --region <name>, one of the folders under <planet>/regions.');
    const place = join(dir, 'regions', name);
    if (!existsSync(join(place, 'region.json'))) fail(`${basename(dir)} has no region named ${name}.`, `space-sandbox region ${basename(dir)} --biome <name> --name ${name}`);
    const years = numberOption(rest, '--years', 100, 1, 10000, true), warming = numberOption(rest, '--warming', 0, -15, 15);
    const info = readRegionInfo(place), recipe = storedRecipe(dir);
    const placed = Object.fromEntries(['flyer', 'swimmer'].filter((role) => existsSync(creatureFile(dir, role))).map((role) => [role, readGenome(readJson(creatureFile(dir, role)))]));
    if (info.setting?.seabed && !Object.keys(placed).length) fail(`${name} is sea floor. Only flyers and swimmers of your own are simulated there.`, `Place one with space-sandbox creature --like shark --place ${basename(dir)}, or pick a patch on land.`);
    if (recipe.atmosphere === 'none' || !(recipe.wetness > 0)) fail(`${basename(dir)} has no air or no water, so nothing grows there.`, 'Pick a planet with an atmosphere and rain.');
    const history = regionHistory(place, info, `${recipe.seed}/${name}`, years, warming, placed);
    writeFileSync(join(place, 'life.json'), JSON.stringify(history, null, 1));
    const { years: rows, ...summary } = history;
    print({ ok: true, file: join(place, 'life.json'), yearsListed: rows.length, ...summary });
    break;
  }
  case 'measure': {
    const dir = planetDir(target);
    const recipe = storedRecipe(dir);
    print(measureGlobe(readGlobe(dir), recipe.oceanFraction > 0, recipe.radiusKm));
    break;
  }
  case 'sheet': {
    const dir = planetDir(target);
    writeSheet(dir, storedRecipe(dir));
    print({ ok: true, sheet: join(dir, 'sheet.png') });
    break;
  }
  case 'verify': {
    const dir = planetDir(target);
    const { recipe } = loadRecipe(join(dir, 'recipe.json'));
    const manifest = readManifest(dir);
    const fresh = hashGlobe(bakeGlobe(recipe, manifest.faceSize));
    const stored = hashGlobe(readGlobe(dir));
    const differing = Object.keys(fresh).filter((name) => fresh[name] !== manifest.maps[name].sha256 || stored[name] !== manifest.maps[name].sha256);
    print({ ok: differing.length === 0, differing });
    if (differing.length) process.exit(1);
    break;
  }
  case 'region':
    print(region(target, rest));
    break;
  case 'view': {
    const root = target && !target.startsWith('--') ? target : 'out';
    if (!existsSync(root) || !statSync(root).isDirectory()) fail(`${root} does not exist.`, 'Bake a planet first: space-sandbox bake temperate');
    print(await view(root, args));
    break;
  }
  case 'shot':
    print(await shot(target, rest));
    break;
  case 'film': {
    if (!target || target.startsWith('--')) fail('film needs a storyboard JSON file.', 'space-sandbox film trailers/space-sandbox-trailer.json');
    if (!existsSync(target)) fail(`Storyboard file not found: ${target}`, 'Pass a JSON storyboard file.');
    const res = await runDirector(target, {
      preview: rest.includes('--preview'),
      cpu: rest.includes('--cpu'),
      out: option(rest, '--out'),
      width: rest.includes('--width') ? numberOption(rest, '--width', 1920, 320, 3840, true) : undefined,
      height: rest.includes('--height') ? numberOption(rest, '--height', 1080, 180, 2160, true) : undefined,
      fps: rest.includes('--fps') ? numberOption(rest, '--fps', 60, 12, 120, true) : undefined,
      dataDir: option(rest, '--data'),
    });
    print(res);
    break;
  }
  case '--version':
  case 'version':
    console.log(VERSION);
    break;
  case undefined:
  case 'help':
  case '--help':
  case '-h':
    process.stdout.write(HELP);
    break;
  default:
    fail(`Unknown command "${command}".`, 'space-sandbox help');
}
