export interface DetailPreset {
  scale: number;
  lod: number;
  quality: number;
  grass: number;
  clutter: number;
  far: number;
  relief: boolean;
}

export interface DetailProfile extends DetailPreset {
  name: 'full' | 'balanced' | 'fast';
}

export const DETAIL_PRESETS: Record<'full' | 'balanced' | 'fast', DetailPreset>;
export function resolveDetail(presetName: string, query?: URLSearchParams): DetailProfile;
export function keepDetail(kind: string): HTMLSelectElement | null;
export function detailName(): 'full' | 'balanced' | 'fast';
export function detailProfile(): DetailProfile;
export function renderScale(): number;
export function lodScale(): number;
export function qualityScale(): number;
