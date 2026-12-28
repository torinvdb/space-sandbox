import { describe, expect, it } from 'vitest';
import { fitShape } from '../viewer/camera.js';
import { search } from '../viewer/palette.js';

const items = [
  { label: 'savanna, sunlike f', group: 'Place', words: 'ground walk' },
  { label: 'Open or save a project', group: 'Command' },
  { label: 'Iron (Fe)', group: 'Element', words: 'transition metal 26' },
  { label: 'Weather: Thunderstorm', group: 'This place', words: 'sky storm wind' },
];
const names = (query: string) => search(items, query).map((i) => i.label);

describe('command palette', () => {
  it('puts names that start with the query first', () => { expect(names('sa')).toEqual(['savanna, sunlike f', 'Open or save a project']); });
  it('needs every word, in any order', () => {
    expect(names('sunlike sav')).toEqual(['savanna, sunlike f']);
    expect(names('savanna fe')).toEqual([]);
  });
  it('finds things by related words', () => { expect(names('wind')).toEqual(['Weather: Thunderstorm']); expect(names('26')).toEqual(['Iron (Fe)']); });
  it('takes signs in a query as plain text', () => { expect(names('(fe)')).toEqual(['Iron (Fe)']); expect(names('.*')).toEqual([]); });
  it('lists everything in order with no query', () => { expect(names(' ')).toHaveLength(4); });
});

describe('camera frame', () => {
  it('fits a shape inside the window, centred', () => {
    expect(fitShape(1600, 900, 1)).toEqual({ left: 350, top: 0, width: 900, height: 900 });
    expect(fitShape(1000, 1000, 2)).toEqual({ left: 0, top: 250, width: 1000, height: 500 });
    expect(fitShape(1600, 900, 0)).toEqual({ left: 0, top: 0, width: 1600, height: 900 });
  });
});
