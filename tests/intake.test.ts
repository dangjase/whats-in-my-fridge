import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readBarcode } from '../src/capture/barcode';
import { type Batch, deduct, samples } from '../src/domain/inventory';
import { type Draft, blankFood, localNames, prepareIntake, sameFood, typedCode } from '../src/domain/intake';
import { type Storage, StockConflict, readStock, writeStock } from '../src/domain/storage';

const today = '2028-02-29';
const code = '00012345678905';
const sealed: Batch = {
  ...blankFood('sealed', 'Pantry').batch,
  name: 'Chicken broth',
  amount: 1000000,
  unit: 'ml',
  gtin: code,
};
const fridge: Draft = {
  selected: true,
  rawAmount: '1000',
  code,
  batch: { ...sealed, id: 'new', place: 'Fridge', date: '2028-03-01', source: 'user' },
};
const greens: Draft = {
  ...blankFood('greens', 'Freezer'),
  batch: { ...blankFood('greens', 'Freezer').batch, name: 'Scallions', unit: 'bunch' },
};
const unchecked = { ...blankFood('skip', 'Pantry'), selected: false };
const rows = [fridge, greens, unchecked];

function kitchen() {
  let raw = JSON.stringify({ version: 1, revision: 7, stock: [sealed] });
  const storage: Storage = {
    async getItem() {
      return raw;
    },
    async setItemAsync(_, update) {
      raw = update(raw);
    },
  };
  return storage;
}

test('equivalent typed, scanned and GS1 codes suggest only a name, never a date or package amount', () => {
  const names = localNames([sealed]);
  const product = typedCode(' 012345678905 ', names);
  assert.equal(product.kind, 'product');
  assert.equal(product.name, sealed.name);
  assert.deepEqual(typedCode('0012345678905', names), product);
  assert.deepEqual(readBarcode({ type: 'qr', data: 'https://id.example/01/' + code }, names), product);
  const draft = blankFood('fresh', 'Freezer', product);
  assert.deepEqual(draft.batch, { ...blankFood('fresh', 'Freezer').batch, name: sealed.name });
  assert.equal(draft.code, code);
  assert.ok(!JSON.stringify(prepareIntake([], [draft], today)).includes(code));
  assert.equal(localNames([{ ...sealed, sample: true }]).size, 0);
  assert.equal(localNames(deduct([sealed], { sealed: sealed.amount })).size, 0);
});

test('typed codes reject extra digits, QR payloads and bad checksums, and leave unknown products blank', () => {
  for (const invalid of [
    '00123456789050',
    '012345678906',
    'https://example.invalid/menu',
    '(01)' + code,
    '',
  ]) {
    assert.equal(typedCode(invalid, new Map()).kind, 'unsupported');
  }
  const unknown = typedCode('2000000000022', localNames([sealed]));
  assert.equal(unknown.kind, 'product');
  assert.equal(blankFood('unknown', 'Fridge', unknown).batch.name, '');
});

test('duplicates are hints only and never merge sibling lots or count a sample', () => {
  assert.ok(sameFood(fridge.batch, sealed));
  assert.ok(sameFood(greens.batch, { ...greens.batch, id: 'alias', name: 'Green onions' }));
  assert.ok(!sameFood(greens.batch, greens.batch));
  assert.ok(!sameFood(greens.batch, { ...greens.batch, id: 'other', sample: true }));
  assert.deepEqual(prepareIntake([sealed], rows, today), [fridge.batch, greens.batch, sealed]);
});

test('one invalid selection, a repeated id or an empty selection rejects the entire list', () => {
  const stock = [sealed];
  const original = structuredClone({ stock, rows });
  for (const change of [
    { amount: 0 },
    { amount: 1.5 },
    { name: ' ' },
    { sample: true },
    { id: 'sealed' },
    { id: 'new' },
    { date: '2028-02-30', source: 'user' as const },
    { date: today },
    { gtin: 'https://example.invalid' },
  ]) {
    const bad = { ...greens, batch: { ...greens.batch, ...change } };
    assert.throws(() => prepareIntake(stock, [fridge, bad], today));
  }
  assert.throws(() => prepareIntake(stock, [unchecked], today));
  assert.deepEqual({ stock, rows }, original);
});

test('failed confirm and double retry preserve one revision, separate balances and a single undo', async () => {
  const db = kitchen();
  const before = await readStock(db);
  const next = prepareIntake(before.stock, rows, today);
  const failing = {
    ...db,
    async setItemAsync() {
      throw new Error('full');
    },
  };
  await assert.rejects(writeStock(failing, before, next), /full/);
  assert.deepEqual(await readStock(db), before);
  const results = await Promise.allSettled([writeStock(db, before, next), writeStock(db, before, next)]);
  assert.deepEqual(
    results.map((r) => r.status),
    ['fulfilled', 'rejected'],
  );
  const after = await readStock(db);
  assert.equal(after.revision, 8);
  assert.deepEqual(after.stock, [fridge.batch, greens.batch, sealed]);
  assert.equal(localNames(after.stock).get(code), sealed.name);
  assert.deepEqual(deduct(after.stock, { new: 250000 }), [
    { ...fridge.batch, amount: 750000 },
    greens.batch,
    sealed,
  ]);
  assert.doesNotMatch(after.raw!, /rawAmount|selected|skip|uri|photo/i);
  await writeStock(db, after, before.stock);
  assert.deepEqual((await readStock(db)).stock, [sealed]);
});

test('a stale list can be reconfirmed against fresh stock without overwriting the other writer', async () => {
  const db = kitchen();
  const base = await readStock(db);
  const choice = prepareIntake(base.stock, rows, today);
  const other = { ...greens.batch, id: 'bok', name: 'Bok choy' };
  await writeStock(db, base, [other, sealed]);
  await assert.rejects(writeStock(db, base, choice), StockConflict);
  const fresh = await readStock(db);
  assert.deepEqual(fresh.stock, [other, sealed]);
  await writeStock(db, fresh, prepareIntake(fresh.stock, rows, today));
  assert.deepEqual((await readStock(db)).stock, [fridge.batch, greens.batch, other, sealed]);
});

test('a partial selection replaces demo stock only after a successful personal confirmation', async () => {
  const db = kitchen();
  const demo = samples(today);
  await db.setItemAsync('', () => JSON.stringify({ version: 1, stock: demo }));
  const before = await readStock(db);
  const next = prepareIntake(before.stock, [fridge, { ...greens, selected: false }], today);
  assert.deepEqual((await readStock(db)).stock, demo);
  await writeStock(db, before, next);
  assert.deepEqual((await readStock(db)).stock, [fridge.batch]);
});
