import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { type Batch, deduct, samples, saveBatch } from '../src/domain/inventory';
import { group } from '../src/domain/dates';
import { searchName, suggest } from '../src/domain/recipes';
import { type Storage, LockUnavailable, StockConflict, readStock, writeStock } from '../src/domain/storage';
import { storage as webStorage } from '../src/storage.web';

const today = '2028-02-29';
const demo = samples(today);
const bokChoy: Batch = { ...demo[1]!, sample: false, id: 'mine', name: 'Bok choy' };
const carrots: Batch = { ...bokChoy, name: 'Carrots', amount: 1250, id: 'carrots' };

function memory(raw: string | null = null) {
  const client = (): Storage => ({
    async getItem() {
      return raw;
    },
    async setItemAsync(_, update) {
      raw = update(raw);
    },
  });
  return { client, raw: () => raw };
}

test('reopens saved states including empty and never rewrites on read', async () => {
  const db = memory();
  let base = await readStock(db.client());
  assert.deepEqual(base.stock, []);
  for (const stock of [[bokChoy], deduct([bokChoy], { mine: 100 }), []]) {
    const written = await writeStock(db.client(), base, stock);
    base = await readStock(db.client());
    assert.deepEqual(base.stock, stock);
    assert.deepEqual(base, written);
  }
});

test('broth lots keep separate balances and dates as freezer scallions enter and leave a soup match', async () => {
  const db = memory();
  let snapshot = await readStock(db.client());
  async function save(batch: Batch) {
    await writeStock(db.client(), snapshot, saveBatch(snapshot.stock, batch, today));
    snapshot = await readStock(db.client());
  }
  const lot = (id: string) => snapshot.stock.find((b) => b.id === id)!;
  const broth: Batch = { ...bokChoy, id: 'opened', name: 'Chicken broth', amount: 1_000_000, unit: 'ml' };
  await save(broth);
  await save({ ...broth, id: 'sealed', place: 'Pantry', date: null, source: 'unknown' });
  await save({ ...bokChoy, name: 'Scallions', id: 'greens', amount: 1000, date: today });
  assert.equal(snapshot.stock.filter((b) => group(b.date, today) === 'soon').length, 2);
  snapshot = await writeStock(db.client(), snapshot, deduct(snapshot.stock, { opened: 250_000 }));
  await save({ ...lot('opened'), place: 'Freezer' });
  await save({ ...lot('greens'), place: 'Freezer' });
  assert.equal(lot('opened').date, '2028-03-01');
  assert.equal(lot('greens').date, today);
  assert.ok(searchName(lot('greens').name, 'green onion'));
  for (const [date, expected] of [
    ['2028-03-04', 'later'],
    ['2028-02-28', 'past'],
    [null, 'unknown'],
  ] as const) {
    await save({ ...lot('opened'), date, source: date ? 'user' : 'unknown' });
    assert.equal(group(lot('opened').date, today), expected);
  }
  assert.equal(lot('opened').amount, 750_000);
  assert.equal(lot('sealed').amount, 1_000_000);
  assert.equal(lot('sealed').date, null);
  const undated = lot('sealed');
  await save({ ...undated, id: 'tofu', name: 'Tofu', amount: 500, unit: 'block' });
  await save({ ...undated, id: 'miso', name: 'Miso', amount: 2000, unit: 'tbsp' });
  const soup = () => suggest(snapshot.stock, today).find((m) => m.recipe.name === 'Miso tofu soup')!;
  assert.ok(soup().ready);
  await save({ ...lot('greens'), date: '2028-02-28' });
  assert.deepEqual(
    soup().gaps.map((g) => [g.name, g.short]),
    [['Scallions', 250]],
  );
  await save({ ...lot('greens'), date: today });
  assert.ok(soup().ready);
  assert.equal(snapshot.stock.length, 5);
});

test('legacy mixed saves show every personal batch and preserve original bytes until the next save', async () => {
  const raw = JSON.stringify({ version: 1, stock: [...demo, bokChoy, carrots] });
  const db = memory(raw);
  const older = await readStock(db.client());
  assert.deepEqual(older.stock, [bokChoy, carrots]);
  assert.equal(db.raw(), raw);
  await writeStock(db.client(), older, deduct(older.stock, { mine: 500 }));
  const saved = await readStock(db.client());
  assert.deepEqual(saved.stock, [{ ...bokChoy, amount: 1000 }, carrots]);
});

test('corrupt, unsupported and duplicate lots remain untouched', async () => {
  for (const corrupt of [
    '{',
    '{"version":2,"stock":[]}',
    '{"version":1,"revision":-1,"stock":[]}',
    ...[[bokChoy, bokChoy], [null], [{ ...bokChoy, amount: 0 }]].map((stock) =>
      JSON.stringify({ version: 1, stock }),
    ),
  ]) {
    const db = memory(corrupt);
    await assert.rejects(readStock(db.client()));
    assert.equal(db.raw(), corrupt);
  }
});

test('failed write keeps the previous snapshot and can be retried once', async () => {
  const db = memory();
  const old = await readStock(db.client());
  await assert.rejects(
    writeStock(
      {
        ...db.client(),
        async setItemAsync() {
          throw Error('Disk full');
        },
      },
      old,
      [bokChoy],
    ),
  );
  assert.deepEqual(await readStock(db.client()), old);
  await writeStock(db.client(), old, [bokChoy]);
  assert.deepEqual((await readStock(db.client())).stock, [bokChoy]);
});

test('a stale empty tab cannot replace saved Bok choy with a demo or a different add', async () => {
  const db = memory();
  const tabA = await readStock(db.client());
  const tabB = await readStock(db.client());
  await writeStock(db.client(), tabA, [bokChoy]);
  await assert.rejects(writeStock(db.client(), tabB, demo), StockConflict);
  await assert.rejects(writeStock(db.client(), tabB, [carrots]), StockConflict);
  const reloaded = await readStock(db.client());
  assert.deepEqual(reloaded.stock, [bokChoy]);
  await assert.rejects(writeStock(db.client(), reloaded, demo));
  await assert.rejects(writeStock(db.client(), reloaded, [bokChoy, ...demo]));
  await writeStock(db.client(), reloaded, saveBatch(reloaded.stock, carrots, today));
  assert.deepEqual((await readStock(db.client())).stock, [carrots, bokChoy]);
});

test('stale edits, use, discard, and undo cannot overwrite a later save, even after a value repeats', async () => {
  const db = memory();
  const original = await readStock(db.client());
  const older = await writeStock(db.client(), original, [bokChoy]);
  const newer = await writeStock(db.client(), older, [carrots, bokChoy]);
  for (const stock of [
    saveBatch(older.stock, { ...bokChoy, place: 'Freezer' }, today),
    deduct(older.stock, { mine: 500 }),
    [],
    original.stock,
  ]) {
    await assert.rejects(writeStock(db.client(), older, stock), StockConflict);
    assert.deepEqual(await readStock(db.client()), newer);
  }
  await writeStock(db.client(), newer, [bokChoy]);
  await assert.rejects(writeStock(db.client(), older, []), StockConflict);
});

test('first add replaces demo in one write, stale demo changes and undo are rejected', async () => {
  const db = memory();
  const demoTab = await writeStock(db.client(), await readStock(db.client()), demo);
  const next = saveBatch(demoTab.stock, bokChoy, today);
  assert.deepEqual(next, [bokChoy]);
  const personal = await writeStock(db.client(), demoTab, next);
  await assert.rejects(writeStock(db.client(), demoTab, []), StockConflict);
  await assert.rejects(writeStock(db.client(), demoTab, demo), StockConflict);
  assert.deepEqual(await readStock(db.client()), personal);
});

test('browser adapter protects simultaneous writers under a shared Web Lock', async (t) => {
  let stored: string | null = null;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        stored = value;
      },
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  if (!globalThis.navigator?.locks) return t.skip('Node runtime lacks Web Locks');
  const a = await readStock(webStorage);
  const b = await readStock(webStorage);
  const results = await Promise.allSettled([
    writeStock(webStorage, a, [bokChoy]),
    writeStock(webStorage, b, demo),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const loser = results.find((r) => r.status === 'rejected');
  assert.ok(loser?.reason instanceof StockConflict);
  const winner = results.find((r) => r.status === 'fulfilled');
  assert.deepEqual(await readStock(webStorage), winner?.value);
});

test('browser refuses to run even the update callback without a lock manager', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  await assert.rejects(
    webStorage.setItemAsync('fridge.inventory', () => assert.fail('unlocked update')),
    LockUnavailable,
  );
});
