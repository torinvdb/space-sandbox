import { afterEach, describe, expect, it, vi } from 'vitest';
import { elementsOf } from '../src/core/composition.ts';
import { mineralTints, surfaceInfo } from '../viewer/materials.js';

describe('surface materials', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps standalone and older worlds neutral', async () => {
    expect(await surfaceInfo('temperate')).toEqual({});
    vi.stubGlobal('fetch', async () => Response.json({ star: { temperatureK: 5000 }, bodies: [{ id: 'f' }] }));
    const surface = await surfaceInfo('sunlike/worlds/f');
    expect(surface.kelvin).toBe(5000);
    for (const colour of Object.values(mineralTints(surface.elements))) expect(colour).toEqual([1, 1, 1]);
  });

  it('uses the selected body and preserves element shares', async () => {
    const elements = elementsOf({ iron: 0.32, rock: 0.68, water: 0, gas: 0 });
    const bodies = [{ id: 'e' }, { id: 'f', composition: { elements } }];
    const fetch = vi.fn(async () => Response.json({ star: { temperatureK: 5772 }, bodies }));
    vi.stubGlobal('fetch', fetch);
    const surface = await surfaceInfo('sunlike/worlds/f');
    expect(fetch).toHaveBeenCalledWith('data/sunlike/system.json');
    expect(mineralTints(surface.elements)).toEqual(mineralTints([...elements].reverse()));
    expect(surface.elements).toEqual(elements);
  });

  it('reddens iron, greys basalt, yellows sulphur and darkens carbon', () => {
    const iron = mineralTints([['Fe', 0.5], ['Si', 0.2]]);
    const basalt = mineralTints([['Mg', 0.5], ['Si', 0.2]]);
    const sulphur = mineralTints([['S', 0.08]]);
    const carbon = mineralTints([['C', 0.1]]);
    for (const k of ['rock', 'soil', 'sand'] as const) {
      expect(iron[k][0]).toBeGreaterThan(iron[k][2]);
      expect(basalt[k][0]).toBeLessThan(basalt[k][2]);
      expect(Math.min(...sulphur[k].slice(0, 2))).toBeGreaterThan(sulphur[k][2]);
      expect(Math.max(...carbon[k])).toBeLessThan(0.25);
    }
  });
});
