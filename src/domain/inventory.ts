import { shiftDay, validDay } from './dates';

export const places = ['Fridge', 'Freezer', 'Pantry'] as const;
export type Place = (typeof places)[number];
export const units = [
  'item',
  'portion',
  'bunch',
  'bag',
  'block',
  'pack',
  'cup',
  'g',
  'kg',
  'ml',
  'L',
  'tbsp',
  'tsp',
  'clove',
  'can',
  'bottle',
] as const;
export type Unit = (typeof units)[number];

// Integer thousandths keep repeated deductions exact. There is no unit guessing.
export type Batch = {
  id: string;
  gtin?: string;
  name: string;
  amount: number;
  unit: Unit;
  place: Place;
  date: string | null;
  source: 'user' | 'unknown';
  leftover: boolean;
  cookedOn: string | null;
  sample: boolean;
};

export function parseAmount(input: string): number | null {
  const value = input.trim().replace(',', '.');
  if (!/^(?:\d+\.?\d{0,3}|\.\d{1,3})$/.test(value)) return null;
  const scaled = Math.round(Number(value) * 1000);
  return validAmount(scaled) ? scaled : null;
}

function validAmount(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 999_999_999;
}

const invariant = new Set<Unit>(['g', 'kg', 'ml', 'L', 'tbsp', 'tsp']);
export function quantity(amount: number, unit: Unit): string {
  const suffix = amount <= 1000 || invariant.has(unit) ? '' : unit === 'bunch' ? 'es' : 's';
  return `${amount / 1000} ${unit}${suffix}`;
}

export function validate(batch: Batch, today?: string): string | null {
  if (
    batch.gtin !== undefined &&
    (typeof batch.gtin !== 'string' || !/^\d{14}$/.test(batch.gtin) || batch.sample)
  )
    return 'Invalid product code.';
  if (!batch.name.trim() || batch.name.length > 80) return 'Enter a food name up to 80 characters.';
  if (!validAmount(batch.amount)) return 'Enter 0.001 to 999999.999, with up to 3 decimal places.';
  if (!units.includes(batch.unit) || !places.includes(batch.place))
    return 'Choose a unit and storage location.';
  if (batch.date !== null && !validDay(batch.date)) return 'Enter a real date in YYYY-MM-DD format.';
  if (batch.source !== (batch.date ? 'user' : 'unknown')) return 'Check the date source.';
  if (batch.cookedOn !== null) {
    if (!batch.leftover || !validDay(batch.cookedOn)) return 'Enter a valid cooked-on date.';
    if (today && batch.cookedOn > today) return 'Cooked on cannot be in the future.';
    if (batch.date && batch.cookedOn > batch.date) return 'The reminder cannot be before the cooked-on date.';
  }
  return null;
}

export function byDate(a: Batch, b: Batch): number {
  return (
    (a.date ?? '9999-99-99').localeCompare(b.date ?? '9999-99-99') ||
    Number(b.leftover) - Number(a.leftover) ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

// Older builds could store both kinds together. Personal stock always takes precedence.
export function activeStock(stock: Batch[]): Batch[] {
  return stock.some((item) => !item.sample) ? stock.filter((item) => !item.sample) : stock;
}

export function undatedLeftovers(stock: Batch[]): Batch[] {
  return stock
    .filter((b) => b.leftover && b.date === null)
    .sort((a, b) => (a.cookedOn ?? '9999-99-99').localeCompare(b.cookedOn ?? '9999-99-99') || byDate(a, b));
}

export function saveBatch(stock: Batch[], batch: Batch, today: string): Batch[] {
  const error = validate(batch, today);
  if (error) throw new Error(error);
  return activeStock([batch, ...stock.filter((item) => item.id !== batch.id)]);
}

export type Deductions = Record<string, number>;

export function deduct(stock: Batch[], used: Deductions): Batch[] {
  for (const [id, amount] of Object.entries(used)) {
    const batch = stock.find((row) => row.id === id);
    if (!batch || !validAmount(amount) || amount > batch.amount) {
      throw new Error('Choose a positive amount no greater than the available stock.');
    }
  }
  return stock.flatMap((batch) => {
    const amount = batch.amount - (Object.hasOwn(used, batch.id) ? used[batch.id]! : 0);
    return amount > 0 ? [{ ...batch, amount }] : [];
  });
}

export function samples(today: string): Batch[] {
  const rows: [string, number, Unit, Place, number | null, boolean?][] = [
    ['Cooked rice', 2, 'cup', 'Fridge', 0, true],
    ['Baby bok choy', 1.5, 'bunch', 'Fridge', 1],
    ['Scallions', 1, 'bunch', 'Fridge', 2],
    ['Eggs', 4, 'item', 'Fridge', 6],
    ['Kimchi', 1, 'cup', 'Fridge', 10],
    ['Firm tofu', 1, 'block', 'Fridge', 4],
    ['Frozen peas', 200, 'g', 'Freezer', 30],
    ['Soy sauce', 8, 'tbsp', 'Pantry', null],
    ['Sesame oil', 4, 'tsp', 'Pantry', null],
    ['Garlic', 3, 'clove', 'Pantry', null],
    ['Oat milk', 1, 'bottle', 'Fridge', -1],
  ];
  return rows.map(([name, count, unit, place, offset, leftover = false], i) => ({
    id: 'sample-' + i,
    name,
    unit,
    place,
    amount: count * 1000,
    leftover,
    sample: true,
    cookedOn: leftover ? shiftDay(today, -1) : null,
    date: offset === null ? null : shiftDay(today, offset),
    source: offset === null ? 'unknown' : 'user',
  }));
}
