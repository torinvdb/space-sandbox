type Shares = [string, number][];
export function mineralTints(elements?: Shares): Record<'sand' | 'soil' | 'rock', number[]>;
export function surfaceInfo(id: string): Promise<{ elements?: Shares; kelvin?: number }>;
