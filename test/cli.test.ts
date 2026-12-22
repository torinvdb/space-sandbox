import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CLI = join(import.meta.dirname, '..', 'src', 'cli.ts');

function cli(args: string[], cwd = mkdtempSync(join(tmpdir(), 'planet-'))) {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { code: run.status, out: run.stdout, err: run.stderr, cwd };
}

describe('cli', () => {
  it('validates every example by name', () => {
    for (const name of ['airless', 'desert', 'ice', 'ocean', 'temperate', 'volcanic', 'sunlike', 'red-dwarf', 'black-hole']) {
      const run = cli(['validate', name]);
      expect(run.code).toBe(0);
      expect(JSON.parse(run.out).id).toBe(name);
    }
  });
  it('reports bad input as JSON with a fix and exit code 2', () => {
    const run = cli(['bake', 'no-such-recipe']);
    expect(run.code).toBe(2);
    const error = JSON.parse(run.err);
    expect(error.ok).toBe(false);
    expect(error.fix).toMatch(/temperate/);
  });
  it('points at bake when a planet folder is missing', () => {
    const run = cli(['region', 'nowhere', '--biome', 'desert']);
    expect(run.code).toBe(2);
    expect(JSON.parse(run.err).fix).toMatch(/space-sandbox bake/);
  });
  it('writes a new recipe that validates', () => {
    const made = cli(['new', 'my-world']);
    expect(made.code).toBe(0);
    expect(JSON.parse(readFileSync(join(made.cwd, 'my-world.json'), 'utf8')).id).toBe('my-world');
    expect(cli(['validate', 'my-world.json'], made.cwd).code).toBe(0);
  });
  it('passes doctor on a working machine', () => {
    const run = cli(['doctor', '--port', '0']);
    expect(run.code).toBe(0);
    expect(JSON.parse(run.out).ok).toBe(true);
  });
  it('lists the comets and meteor showers of a star system', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'planet-'));
    expect(cli(['bake', 'red-dwarf', '--size', '16', '--no-sheet'], cwd).code).toBe(0);
    const run = cli(['events', 'red-dwarf', '--to', '2'], cwd);
    expect(run.code).toBe(0);
    const { events } = JSON.parse(run.out);
    expect(events.some((e: { kind: string }) => e.kind === 'comet')).toBe(true);
    expect(cli(['events', 'nowhere'], cwd).code).toBe(2);
  });
  it('bakes a star system with a globe for every rocky body', () => {
    const baked = cli(['bake', 'red-dwarf', '--size', '16', '--no-sheet']);
    expect(baked.code).toBe(0);
    const result = JSON.parse(baked.out);
    expect(result.worlds).toBeGreaterThan(2);
    const first = cli(['measure', 'red-dwarf/b'], baked.cwd);
    expect(first.code).toBe(0);
  });
  it('bakes a patch of sea floor by its kind', () => {
    const baked = cli(['bake', 'ocean', '--size', '32', '--no-sheet']);
    expect(baked.code).toBe(0);
    const patch = cli(['region', 'ocean', '--seabed', 'continental shelf', '--size', '64', '--km', '1'], baked.cwd);
    expect(patch.code).toBe(0);
    const result = JSON.parse(patch.out);
    expect(result.setting.seabedName).toBe('continental shelf');
    expect(result.numbers.covers.water).toBeGreaterThan(0.5);
  });
  it('bakes a small planet into out/<id> and verifies it', () => {
    const baked = cli(['bake', 'airless', '--size', '32', '--no-sheet']);
    expect(baked.code).toBe(0);
    expect(JSON.parse(baked.out).out).toBe(join('out', 'airless'));
    const verified = cli(['verify', 'airless'], baked.cwd);
    expect(verified.code).toBe(0);
    expect(JSON.parse(verified.out).differing).toEqual([]);
  });
});
