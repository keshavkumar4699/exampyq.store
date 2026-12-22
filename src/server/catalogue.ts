// The Worker's view of the catalogue: bundle titles, prices and file ids only,
// generated at build time by integrations/catalogue-index.mjs.
import data from '../generated/catalogue.json';

export interface WorkerBundle {
  title: string;
  price_paise: number;
  files: string[];
}

const bundles = (data as { bundles: Record<string, WorkerBundle> }).bundles;

export function getBundle(id: string): WorkerBundle | null {
  return Object.hasOwn(bundles, id) ? bundles[id] : null;
}

/** A bundle can be bought once it has at least one file. */
export function isBuyable(id: string): boolean {
  return (getBundle(id)?.files.length ?? 0) > 0;
}

export function bundleHasFile(bundleId: string, fileId: string): boolean {
  return getBundle(bundleId)?.files.includes(fileId) ?? false;
}
