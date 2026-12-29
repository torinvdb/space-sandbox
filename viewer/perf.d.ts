export function fmtCount(n: number): string;
export function createPerfHud(opts?: { kind?: string; adapter?: unknown }): {
  tick(now: number, info?: Record<string, unknown>): void;
};
