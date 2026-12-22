export type Item = { label: string; group?: string; words?: string; keys?: string; run?: () => void };
export function score(query: string, item: Item): number;
export function search<T extends Item>(items: T[], query: string, most?: number): T[];
export function createPalette(dialog: unknown, listItems: () => Item[]): { open(): void };
