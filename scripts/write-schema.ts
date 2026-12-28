// Writes the JSON Schemas in schema/ from the defaults and ranges in the source.
import { writeFileSync } from 'node:fs';
import { CENTRES, EDIT_RANGES, SYSTEM_DEFAULTS, SYSTEM_RANGES } from '../src/core/system.ts';
import { COMPANIONS } from '../src/core/companion.ts';
import { ATMOSPHERES, DEFAULTS, RANGES } from '../src/recipe.ts';

function schema(title: string, defaults: object, ranges: Record<string, [number, number]>, extra: Record<string, Record<string, unknown>>) {
  const properties: Record<string, Record<string, unknown>> = { $schema: { type: 'string' } };
  for (const [key, value] of Object.entries(defaults)) {
    const kind = typeof value === 'number' ? (['plates', 'planets', 'comets'].includes(key) ? 'integer' : 'number') : typeof value;
    const prop: Record<string, unknown> = { type: kind, default: value };
    if (ranges[key]) { prop.minimum = ranges[key][0]; prop.maximum = ranges[key][1]; }
    properties[key] = { ...prop, ...extra[key] };
  }
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', title, type: 'object', additionalProperties: false, properties };
}

const write = (name: string, value: object) => writeFileSync(new URL(`../schema/${name}`, import.meta.url), JSON.stringify(value, null, 2) + '\n');
write('recipe.schema.json', schema('Planet recipe', DEFAULTS, RANGES, {
  atmosphere: { enum: ATMOSPHERES }, id: { pattern: '^[a-z0-9][a-z0-9-]{0,63}$' },
}));
write('system.schema.json', { ...schema('Star system recipe', SYSTEM_DEFAULTS, SYSTEM_RANGES, {
  kind: { const: 'system' }, centre: { enum: CENTRES }, companion: { enum: COMPANIONS }, id: { pattern: '^[a-z0-9][a-z0-9-]{0,47}$' },
  edits: {
    description: 'Hand changes to single bodies, keyed by body id (b to m, or a moon such as c1).',
    propertyNames: { pattern: '^[b-m][1-8]?$' },
    additionalProperties: {
      type: 'object', additionalProperties: false,
      properties: Object.fromEntries(Object.entries(EDIT_RANGES).map(([k, [lo, hi]]) => [k, { type: 'number', minimum: lo, maximum: hi }])),
    },
  },
}), required: ['kind'] });
