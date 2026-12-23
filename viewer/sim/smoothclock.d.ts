export interface SmoothClock {
  readonly hour: number;
  follow(target: number, seconds: number, jump?: number): number;
}
export function createSmoothClock(hour?: number): SmoothClock;
