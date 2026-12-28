import { type Batch, type Place, activeStock, validate } from './inventory';
import { ingredient } from './recipes';
import { readBarcode, type ScanResult } from '../capture/barcode';

export type Method = 'scan' | 'photo' | 'video';
export type Draft = {
  batch: Batch;
  rawAmount: string;
  selected: boolean;
  code?: string;
  // Only the editable batch crosses the storage boundary. Never persist label evidence.
  label?: { source: string; crop: string; quote: string; unclear: boolean };
  confidence?: 'likely' | 'possible';
};
export type Product = Extract<ScanResult, { kind: 'product' }>;

export function blankFood(id: string, place: Place, product?: Product): Draft {
  return {
    batch: {
      id,
      name: product?.name ?? '',
      amount: 1000,
      unit: 'item',
      place,
      sample: false,
      date: null,
      source: 'unknown',
      cookedOn: null,
      leftover: false,
    },
    rawAmount: '1',
    selected: true,
    code: product?.gtin,
  };
}

// A code can suggest a name only while a confirmed, linked batch remains in this kitchen.
export function localNames(stock: Batch[]) {
  const names = new Map<string, string>();
  for (const b of stock) {
    if (!b.sample && b.gtin && !names.has(b.gtin)) names.set(b.gtin, b.name);
  }
  return names;
}

export function typedCode(input: string, names: ReadonlyMap<string, string>) {
  const data = input.trim();
  const type = data.length === 12 ? 'upc_a' : data.length === 13 ? 'ean13' : 'ean8';
  return readBarcode({ type, data }, names);
}

export function sameFood(a: Batch, b: Batch) {
  const key = (s: string) => ingredient(s) ?? s.normalize('NFKC').trim().toLowerCase();
  return (
    !b.sample &&
    a.id !== b.id &&
    ((!!a.gtin && a.gtin === b.gtin) || (!!a.name && key(a.name) === key(b.name)))
  );
}

// Validate the entire selection before constructing one replacement inventory.
// An ID collision after reloading a different snapshot must never replace an existing lot.
export function prepareIntake(stock: Batch[], rows: Draft[], today: string) {
  const selected = rows.filter((row) => row.selected);
  if (!selected.length) throw new Error('Select at least one food.');
  const ids = new Set(stock.map((b) => b.id));
  for (const { batch } of selected) {
    const problem = validate(batch, today);
    if (problem) throw new Error(problem);
    if (batch.sample || ids.has(batch.id)) throw new Error('Add each batch only once.');
    ids.add(batch.id);
  }
  return activeStock([...selected.map((row) => row.batch), ...stock]);
}
