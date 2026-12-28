// The weather over one patch of ground, taken from the same global simulation the
// planet view shows, so a front seen from orbit is the one that arrives overhead.
import { cellOfDirection } from './data.js';
import { createGlobalWeather, weatherMaps } from './sim/globalweather.js';

async function map(base, entry, Type) {
  return new Type(await (await fetch(`${base}/${entry.file}`)).arrayBuffer());
}

/** facts: from worldFacts. centre: { latDeg, lonDeg }. season: -1 to 1. */
export async function loadLocalWeather(planetId, recipe, facts, centre, season, startHour = 0) {
  const base = `data/${planetId}`;
  const manifest = await (await fetch(`${base}/manifest.json`)).json();
  const m = manifest.maps, n = manifest.faceSize;
  const [height, temp, rain, biome, swing] = await Promise.all([
    map(base, m.height, Int16Array), map(base, m.temp, Int16Array), map(base, m.rain, Uint16Array), map(base, m.biome, Uint8Array),
    m.swing ? map(base, m.swing, Int16Array) : null,
  ]);
  const maps = weatherMaps({ height, temp, rain, biome, swing }, (x, y, z) => cellOfDirection(n, x, y, z), (c) => biome[c] === 0 || biome[c] === 11);
  const weather = createGlobalWeather({ radiusKm: recipe.radiusKm, dayHours: facts.dayHours, seed: recipe.seed, hasSea: recipe.oceanFraction > 0, wetness: recipe.wetness, maps });
  weather.reset(season, 6);
  const lat = (centre.latDeg * Math.PI) / 180, lon = (centre.lonDeg * Math.PI) / 180;
  let before = weather.at(lat, lon), after = before;
  const step = () => { before = after; weather.step(); after = weather.at(lat, lon); };
  while (weather.state.hour < startHour) step();
  return {
    /** Weather at an hour, stepping the world forward to reach it. */
    at(hour, seasonNow) {
      weather.setSeason(seasonNow);
      for (let k = 0; weather.state.hour < hour && k < 4; k++) step();
      const f = Math.min(1, Math.max(0, 1 - (weather.state.hour - hour))), mix = (a, b) => a + (b - a) * f;
      return {
        hour: Math.min(hour, weather.state.hour),
        cloud: mix(before.cloud, after.cloud), rain: mix(before.rain, after.rain), deep: mix(before.deep, after.deep), celsius: mix(before.celsius, after.celsius),
        wind: [mix(before.wind[0], after.wind[0]), mix(before.wind[1], after.wind[1])],
      };
    },
  };
}
