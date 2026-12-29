import { describe, expect, it } from 'vitest';
import { DETAIL_PRESETS, resolveDetail } from '../viewer/embed.js';
import { fmtCount } from '../viewer/perf.js';

describe('detail presets and LOD resolution', () => {
  it('shrinks LOD distance on Fast and never turns detail=fast into NaN', () => {
    const fast = resolveDetail('fast', new URLSearchParams('detail=fast'));
    expect(Number.isFinite(fast.lod)).toBe(true);
    expect(fast.lod).toBe(DETAIL_PRESETS.fast.lod);
    expect(fast.lod).toBeLessThan(DETAIL_PRESETS.balanced.lod);
    expect(DETAIL_PRESETS.balanced.lod).toBeLessThan(DETAIL_PRESETS.full.lod);
    expect(fast.scale).toBe(0.5);
    expect(fast.quality).toBe(0.5);
    expect(fast.clutter).toBe(0);
    expect(fast.relief).toBe(false);
  });

  it('honours dedicated lod, scale, and quality URL overrides without collision', () => {
    const custom = resolveDetail('fast', new URLSearchParams('detail=fast&lod=0.35&scale=0.6&quality=0.8'));
    expect(custom.name).toBe('fast');
    expect(custom.lod).toBe(0.35);
    expect(custom.scale).toBe(0.6);
    expect(custom.quality).toBe(0.8);
  });

  it('keeps numeric ?detail=0.6 working for backwards compatibility', () => {
    const legacy = resolveDetail('full', new URLSearchParams('detail=0.6'));
    expect(legacy.lod).toBe(0.6);
    expect(legacy.scale).toBe(1);
  });
});

describe('performance HUD formatting', () => {
  it('formats triangle and instance counts cleanly', () => {
    expect(fmtCount(0)).toBe('0');
    expect(fmtCount(842)).toBe('842');
    expect(fmtCount(12460)).toBe('12.5k');
    expect(fmtCount(428000)).toBe('428k');
    expect(fmtCount(1420000)).toBe('1.42M');
  });
});
