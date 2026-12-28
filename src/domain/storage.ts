import { type Batch, activeStock, validate } from './inventory';

export interface Storage {
  getItem(key: string): Promise<string | null>;
  // The adapter must run the callback and write its result under one lock or transaction.
  setItemAsync(key: string, update: (current: string | null) => string): Promise<void>;
}

export type Snapshot = { stock: Batch[]; raw: string | null; revision: number };
export class StockConflict extends Error {}
export class LockUnavailable extends Error {}

const key = 'fridge.inventory';
function isBatch(value: unknown): value is Batch {
  if (!value || typeof value !== 'object') return false;
  const b = value as Batch;
  return (
    typeof b.id === 'string' &&
    /^[a-zA-Z0-9-]+$/.test(b.id) &&
    typeof b.name === 'string' &&
    typeof b.sample === 'boolean' &&
    typeof b.leftover === 'boolean' &&
    (b.date === null || typeof b.date === 'string') &&
    (b.cookedOn === null || typeof b.cookedOn === 'string') &&
    !validate(b)
  );
}

function validStock(stock: unknown): stock is Batch[] {
  return (
    Array.isArray(stock) && stock.every(isBatch) && new Set(stock.map((b) => b.id)).size === stock.length
  );
}

export async function readStock(storage: Storage): Promise<Snapshot> {
  const raw = await storage.getItem(key);
  if (raw === null) return { raw, revision: 0, stock: [] };
  const data = JSON.parse(raw);
  const revision = data?.revision ?? 0;
  if (data?.version !== 1 || !Number.isSafeInteger(revision) || revision < 0 || !validStock(data.stock)) {
    throw new Error('Unreadable inventory version or contents.');
  }
  // Never rewrite during hydration. The raw value also protects legacy saves without revisions.
  return { raw, revision, stock: activeStock(data.stock) };
}

export async function writeStock(storage: Storage, base: Snapshot, stock: Batch[]): Promise<Snapshot> {
  if (
    !validStock(stock) ||
    (stock.some((b) => b.sample) && [...base.stock, ...stock].some((b) => !b.sample))
  ) {
    throw new Error('Invalid inventory or attempted replacement of personal stock with demo items.');
  }
  const revision = base.revision + 1;
  const raw = JSON.stringify({ version: 1, revision, stock });
  await storage.setItemAsync(key, (current) => {
    if (current !== base.raw) throw new StockConflict('Inventory changed since it was opened.');
    return raw;
  });
  return { raw, revision, stock };
}
