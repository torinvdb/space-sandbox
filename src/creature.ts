// Creatures and the planets they live on. A creature is one JSON file of traits (viewer/sim/genome.js).
// Placed on a planet it is kept at <planet>/creatures/<role>.json, where the ground view finds it.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { roleOf, type Genome, type World } from '../viewer/sim/genome.js';
import { massForRadius, rockyComposition } from './core/composition.ts';
import type { StarSystem } from './core/system.ts';
import type { Recipe } from './recipe.ts';

export const CREATURE_FORMAT = 'space-sandbox-creature-1';
/** The parts a creature can play on a planet. */
export const ROLES = ['grazer', 'heavy', 'hunter', 'flyer', 'swimmer'];

// What an animal meets in each biome: colour of the ground, share of it under plants, height of the trees in metres.
const GROUND: Record<string, [string, number, number]> = {
  ice: ['#dfe6ea', 0, 0], tundra: ['#8d8b70', 0.25, 0.3], taiga: ['#5c6242', 0.45, 18], 'temperate forest': ['#5f6237', 0.6, 22], grassland: ['#93904f', 0.7, 3],
  desert: ['#c2a06e', 0.05, 1], savanna: ['#b39a57', 0.55, 7], 'tropical forest': ['#4a5a2c', 0.7, 32], 'bare rock': ['#85796b', 0.02, 0], steppe: ['#a59a63', 0.5, 0.5],
  wetland: ['#5f6a3c', 0.7, 4], mangrove: ['#56603a', 0.6, 9], 'salt flat': ['#d8d2c4', 0, 0], 'sand sea': ['#cda56a', 0.01, 0], alpine: ['#8a8878', 0.25, 0.5], shrubland: ['#8c8650', 0.45, 2.5],
  scorched: ['#4b3b33', 0, 0], molten: ['#30211c', 0, 0],
};
/** Air at the ground in kg/m3 at 15 C, for each kind of atmosphere a recipe can name. */
const AIR: Record<string, number> = { none: 0, thin: 0.3, standard: 1.225, thick: 5 };

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

/** What a planet asks of the animals that live on it. */
export function worldOf(dir: string): Required<Omit<World, 'prey'>> {
  const recipe = read(join(dir, 'recipe.json')) as Recipe, metrics = read(join(dir, 'metrics.json')), systemFile = join(dirname(dirname(dir)), 'system.json');
  const body = basename(dirname(dir)) === 'worlds' && existsSync(systemFile) ? (read(systemFile) as StarSystem).bodies.find((b) => b.id === basename(dir)) : undefined;
  const tempC = Number(metrics.tempC.mean), bulk = { iron: 0.32, rock: 0.6795, water: 0.0005, gas: 0 };
  const gravity = body?.composition.interior.gravity ?? rockyComposition(massForRadius(recipe.radiusKm, bulk), bulk, '', tempC + 273.15).interior.gravity;
  // Ground, plants and trees are the mean of the land, weighted by how much of it each biome covers.
  const land = Object.entries(metrics.biomeShare as Record<string, number>).filter(([name]) => GROUND[name]), all = land.reduce((sum, [, share]) => sum + share, 0) || 1;
  const mean = (pick: (g: [string, number, number]) => number) => land.reduce((sum, [name, share]) => sum + share * pick(GROUND[name]), 0) / all;
  const channel = (at: number) => Math.round(mean(([colour]) => Number.parseInt(colour.slice(at, at + 2), 16))).toString(16).padStart(2, '0');
  const round = (v: number, d = 2) => Number(v.toFixed(d));
  return {
    gravity: round(gravity), tempC: round(tempC, 1), air: round((AIR[recipe.atmosphere] * 288) / (tempC + 273.15), 3), light: round(body ? (body.equilibriumK / 255) ** 4 : 1),
    ground: `#${channel(1)}${channel(3)}${channel(5)}`, water: '#2c6a78', plants: round(mean((g) => g[1])), trees: round(mean((g) => g[2]), 1),
  };
}

/** The role to give a creature, or why it cannot have the one asked for. */
export function checkRole(g: Genome, role: string): string | null {
  if ((role === 'swimmer') !== (g.life !== 'land')) return role === 'swimmer' ? `${g.name} lives on land. Change it with --set life=fish, or pick another role.` : `${g.name} lives in water. Use --role swimmer, or change it with --set life=land.`;
  if (role === 'flyer' && g.wings === 'none') return `${g.name} has no wings. Give it some with --set wings=skin or --set wings=feather.`;
  return null;
}
export { roleOf };

export function writeCreature(file: string, genome: Genome): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ format: CREATURE_FORMAT, ...genome }, null, 2) + '\n');
}

export const creatureFile = (dir: string, role: string) => join(dir, 'creatures', `${role}.json`);

/** Takes a role back from a placed creature, so that the planet's own animals return. False if there was none. */
export function removeCreature(dir: string, role: string): boolean {
  const file = creatureFile(dir, role), there = existsSync(file);
  if (there) rmSync(file);
  return there;
}
