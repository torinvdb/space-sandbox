import { isDeepStrictEqual } from 'node:util';
import { buildSystem, validateSystemRecipe } from './core/system.ts';
import { validateRecipe } from './recipe.ts';

type Fields = Record<string, unknown>;
const format = 'space-sandbox';
const maxBytes = 256 * 1024;

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function object(value: unknown, keys?: string[]): Fields {
  check(value && typeof value === 'object' && !Array.isArray(value), 'Expected a project object.');
  const fields = value as Fields;
  if (keys) check(Object.keys(fields).every((k) => keys.includes(k)), 'Unknown project setting.');
  return fields;
}

function inspect(value: unknown, depth = 0) {
  check(depth < 9, 'Project nested too deeply.');
  if (typeof value === 'string') check(value.length <= 4096, 'Text exceeds 4096 characters.');
  if (typeof value === 'number') check(Number.isFinite(value), 'Non-finite value.');
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    check(entries.length <= 128, 'Too many fields.');
    for (const [key, child] of entries) {
      check(key.length <= 64 && !Object.hasOwn(Object.prototype, key) && key !== 'prototype', 'Invalid field name.');
      inspect(child, depth + 1);
    }
  }
}

// Only recipes drive generation. The orbit snapshot detects incompatible generators.
export function project(input: unknown, saving = false) {
  inspect(input);
  const file = object(input);
  check(Buffer.byteLength(JSON.stringify(file)) <= maxBytes, 'Project exceeds 256 KiB.');
  const legacy = !saving && !('format' in file);
  if (!legacy) {
    object(file, ['format', 'version', 'recipe', 'settings', 'bodies']);
    check(file.format === format && file.version === 1, 'Unsupported project format or version.');
  }
  const raw = object(legacy ? file : file.recipe);
  check(typeof raw.id === 'string' && typeof raw.seed === 'string', 'A recipe needs an id and seed.');
  const system = raw.kind === 'system';
  const parsed = system ? validateSystemRecipe(raw) : validateRecipe(raw);
  check(parsed.recipe, parsed.errors.slice(0, 3).join(' '));
  check(legacy || saving || !parsed.defaulted.length, 'Incomplete project recipe.');
  const recipe = parsed.recipe;
  const settings = legacy ? {} : object(file.settings, ['mode', 'tab', ...(system ? ['selected'] : ['size', 'physics'])]);
  if (!saving && !legacy) {
    for (const key of ['mode', 'tab', ...(system ? ['selected'] : ['size', 'physics'])]) {
      check(settings[key] != null, `Missing project setting ${key}.`);
    }
  }
  const mode = settings.mode ?? 'holo';
  const tabs = system ? ['star', 'planets', 'name'] : ['basics', 'shape', 'climate', 'makeup'];
  const tab = settings.tab ?? tabs[0];
  check((mode === 'holo' || mode === 'real') && typeof tab === 'string' && tabs.includes(tab), 'Invalid view or tab.');
  const base = { format, version: 1, recipe };
  if ('kind' in recipe) {
    const bodies = buildSystem(recipe).bodies.map(({ id, name, parent, orbit }) => ({ id, name, parent, orbit }));
    const selected = settings.selected ?? bodies[0].id;
    check(bodies.some((b) => b.id === selected), 'Selected body is missing.');
    check(legacy || saving || isDeepStrictEqual(bodies, file.bodies), 'The saved hierarchy or orbits differ from this generator.');
    return { ...base, settings: { mode, tab, selected }, bodies };
  }
  check(!('bodies' in file), 'A single planet cannot contain system orbits.');
  const size = settings.size ?? 256;
  const { iron, water } = object(settings.physics ?? { iron: 0.32, water: 0.0005 }, ['iron', 'water']);
  check(size === 128 || size === 256 || size === 512, 'Unsupported face size.');
  check(typeof iron === 'number' && iron >= 0.01 && iron <= 0.9 && typeof water === 'number' && water >= 0 && water <= 0.6 && iron + water <= 0.98, 'Invalid make-up.');
  return { ...base, settings: { mode, tab, size, physics: { iron, water } } };
}
