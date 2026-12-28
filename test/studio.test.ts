import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startViewer } from '../src/serve.ts';

let base = '';
let root = '';
let stop: () => void = () => {};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'studio-'));
  const started = await startViewer(root, 0);
  base = `http://127.0.0.1:${started.port}`;
  stop = () => started.server.close();
});
afterAll(() => stop());

const get = (path: string) => fetch(base + path).then(async (r) => ({ status: r.status, body: await r.json() }));
const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, body: await r.json() }));

async function waitFor(id: string) {
  for (let i = 0; i < 200; i++) {
    const jobs = (await get('/api/studio/jobs')).body as { id: string; state: string; error: string | null }[];
    const job = jobs.find((j) => j.id === id)!;
    if (job.state !== 'running') return job;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('The bake did not finish.');
}

describe('studio', () => {
  it('serves the studio page at the root', async () => {
    const page = await fetch(base + '/').then((r) => r.text());
    expect(page).toMatch(/studio\.js/);
  });
  it('lists the elements and the recipe defaults', async () => {
    expect((await get('/api/studio/elements')).body).toHaveLength(118);
    const d = (await get('/api/studio/defaults')).body;
    expect(d.biomes).toContain('taiga');
    expect(d.examples.map((e: { name: string }) => e.name)).toContain('sunlike');
  });
  it('previews a star system with the physics of every body', async () => {
    const { status, body } = await post('/api/studio/system/preview', { recipe: { kind: 'system', id: 'p', seed: 'preview', starMass: 1 } });
    expect(status).toBe(200);
    for (const b of body.bodies) expect(b.composition.interior.density).toBeGreaterThan(100);
  });
  it('answers a bad recipe with the reasons', async () => {
    const { status, body } = await post('/api/studio/system/preview', { recipe: { kind: 'system', starMass: 0.01 } });
    expect(status).toBe(400);
    expect(body.errors[0]).toMatch(/brown dwarf/);
  });
  it('works out the mass a planet of a given radius needs', async () => {
    const { body } = await post('/api/studio/planet/physics', { radiusKm: 6371, iron: 0.325, water: 0 });
    expect(body.massEarth).toBeGreaterThan(0.95);
    expect(body.massEarth).toBeLessThan(1.05);
  });
  it('bakes a planet in the background, lists it, then deletes it', async () => {
    const started = await post('/api/studio/bake', { recipe: { id: 'little', seed: 'little', radiusKm: 2000, oceanFraction: 0.2 }, size: 24 });
    expect(started.status).toBe(200);
    const job = await waitFor(started.body.id);
    expect(job.error).toBeNull();
    expect(job.state).toBe('done');
    const lib = (await get('/api/studio/library')).body;
    expect(lib.planets.map((p: { id: string }) => p.id)).toEqual(['little']);
    // The holo table's map: a latitude and longitude grid of height and biome.
    const holo = (await get('/api/studio/holo?planet=little')).body;
    expect(holo.w * holo.h).toBe(192 * 96);
    expect(Buffer.from(holo.height, 'base64').length).toBe(holo.w * holo.h * 2);
    const biomes = Buffer.from(holo.biome, 'base64');
    expect(biomes.length).toBe(holo.w * holo.h);
    expect(new Set(biomes).size).toBeGreaterThan(1);
    expect((await get('/api/studio/holo?planet=..')).status).toBe(404);
    expect((await post('/api/studio/delete', { path: 'little' })).status).toBe(200);
    expect(existsSync(join(root, 'little'))).toBe(false);
  });
  it('serves the creature maker and says no to a creature it cannot place', async () => {
    const page = await fetch(base + '/creature.html');
    expect(page.status).toBe(200);
    expect((await get('/api/creatures?planet=nowhere')).body).toEqual({});
    const bad = await post('/api/studio/creature/place', { planet: 'nowhere', creature: {} });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatch(/nowhere/);
  });
  it('refuses to delete anything that is not a system, planet or place', async () => {
    expect((await post('/api/studio/delete', { path: '..' })).status).toBe(400);
    expect((await post('/api/studio/delete', { path: '.studio' })).status).toBe(400);
  });
});
