// Studio line drawings on a 24-unit grid. Only literal geometry goes into SVG.
const disk = 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0Z';
const paths = {
  elements: 'M3 3h7v7H3zM3 14h7v7H3zM14 14h7v7h-7zM14 3h7v7h-7z',
  library: 'M3 4h5v16H3zM3 8h5M11 4v16M14 6l4-1 4 14-4 1z',
  system: 'M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM18 5C12 4 1 12 2 17s17-1 20-9M22 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  star: 'M12 2l2 7 7 3-7 2-2 8-2-8-8-2 8-3zM5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  planet: disk + 'M3 12h18M12 3c-6 4-6 14 0 18 6-4 6-14 0-18Z',
  rocky: disk + 'M4 8l6 2 1 4 4 1-2 6M17 5l-3 4 3 2 4-1',
  'gas giant': 'M4 12a8 8 0 1 1 3 6M4 9q6 2 12-3M2 17q8 0 20-9M10 14l-7 1-1 2',
  'ice giant': disk + 'M4 8q6 4 16 1M3 13q8 4 17 1M7 17l6 1',
  moon: 'M17 4a9 9 0 1 0 3 14A10 10 0 0 1 17 4ZM7 10v1m2 5h1',
  region: 'M2 19 9 5l4 8 3-5 6 11zM7 10l2 1 2-1M13 13l2 4',
  forest: 'M12 2 6 10h3l-5 7h16l-5-7h3zM12 17v5',
  desert: 'M2 17q6-9 12-3l8 4M3 20h18M19 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM10 12l-3 5',
  sea: 'M2 9q3-4 7 0t7 0q3-3 6 0M2 15q3-4 7 0t7 0q3-3 6 0',
  grass: 'M12 20Q10 12 3 9q1 7 9 11Zm0 0q3-9 9-10-1 7-9 10ZM12 11l1-7',
  creature: 'M3 9q3-4 8-3l4 1 2-4 4 3-2 3-2 5v7m-3-6-6-1-2 7M5 11l-1 4 1 6',
  file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
  open: 'M3 18V5h6l3 3h8v2M3 19l3-7h16l-3 7z',
  save: 'M4 4h13l3 4v12H4zM8 4v6h7V4M8 20v-6h8v6',
  export: 'M10 5H4v15h15v-6M11 13 21 3m-7 0h7v7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  still: 'M3 7h5l2-3h4l2 3h5v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  natural: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16M4 11l4-2 6 5 6-4',
  relief: 'M3 12C5 3 18-1 21 11c2 10-8 8-12 10-5 1-8-3-6-9ZM7 12c2-5 9-8 10-1 1 5-3 4-6 6-4 1-6-1-4-5Zm4 0 2-1',
  height: 'M3 21V3m0 18h18M7 17v-4h4V9h4V5h5v12z',
  spin: 'M6 11a6 6 0 1 1 12 0M2 12c-3 7 17 9 20 1M6 14l-4-2-1 4M8 15q4 3 8 0',
  movie: 'M3 4h18v16H3zM9 8l6 4-6 4zM18 8v1m0 6v1',
  holo: 'M12 2 4 7v9l8 5 8-5V7zM4 7l8 5 8-5M12 12v9',
  real: disk + 'M8 9q1-2 4-2M7 18Q17 14 16 5',
  theme: disk + 'M12 3v18M8 7v10M5 10v4',
  find: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.5 15.5 21 21',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  panels: 'M3 4h18v16H3zM8 4v16M16 4v16',
  help: disk + 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 17h.01',
  plus: 'M12 4v16M4 12h16',
  back: 'M20 12H4l7-7M4 12l7 7',
  bake: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  reroll: 'M4 10a8 8 0 0 1 14-3l2 2m0-6v6h-6M20 14a8 8 0 0 1-14 3l-2-2m0 6v-6h6',
  edit: 'M4 15 16 3l5 5L9 20l-6 1zM13 6l5 5M4 15l5 5',
};

export function icon(name) {
  const key = Object.hasOwn(paths, name) ? name : 'planet';
  return `<svg class="glyph" data-icon="${key}" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
}

export function terrainIcon(setting) {
  if (setting?.seabed) return icon('sea');
  const biome = setting?.biomeName ?? '';
  if (/forest|taiga|mangrove/.test(biome)) return icon('forest');
  if (/desert|sand sea/.test(biome)) return icon('desert');
  if (/grassland|savanna|steppe/.test(biome)) return icon('grass');
  if (/ocean|lake/.test(biome)) return icon('sea');
  return icon('region');
}
