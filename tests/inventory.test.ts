import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  dateLabel,
  daysUntil,
  group,
  localDay,
  pickerDate,
  pickerDay,
  prettyDay,
  shiftDay,
  validDay,
} from '../src/domain/dates';
import {
  type Batch,
  byDate,
  deduct,
  parseAmount,
  quantity,
  samples,
  saveBatch,
  undatedLeftovers,
  validate,
} from '../src/domain/inventory';

const today = '2028-02-29';
const base = samples(today)[0]!;

test('calendar boundaries, leap years and impossible dates', () => {
  for (const invalid of [
    '2027-02-29',
    '2028-04-31',
    '2028-13-01',
    '2028-00-01',
    '2028-01-00',
    '2028-1-01',
    '',
    'tomorrow',
    today + 'Z',
  ]) {
    assert.equal(validDay(invalid), false, invalid);
  }
  assert.ok(validDay(today));
  assert.equal(shiftDay(today, 1), '2028-03-01');
  assert.equal(shiftDay('2027-12-31', 1), '2028-01-01');
  assert.equal(daysUntil('2028-03-01', '2028-02-28'), 2);
  const days = [-1, 0, 1, 2, 3, 4].map((n) => shiftDay(today, n));
  assert.deepEqual(
    days.map((day) => group(day, today)),
    ['past', 'soon', 'soon', 'soon', 'soon', 'later'],
  );
  assert.deepEqual(
    days.map((day) => dateLabel(day, today)),
    ['Past date · Feb 28', 'Today', 'Tomorrow', 'In 2 days', 'In 3 days', 'Mar 4'],
  );
  assert.equal(group(null, today), 'unknown');
  assert.equal(dateLabel(null, today), 'No date');
});

test('local calendar follows zone changes while saved days stay fixed across DST', () => {
  const old = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    const now = new Date('2026-03-08T04:00:00Z');
    assert.equal(localDay(now), '2026-03-07');
    for (const day of ['2026-03-08', '2026-11-01']) {
      assert.equal(pickerDay(pickerDate(day)), day);
      assert.equal(daysUntil(shiftDay(day, 1), day), 1);
    }
    process.env.TZ = 'Asia/Tokyo';
    assert.equal(localDay(now), '2026-03-08');
    assert.equal(pickerDay(pickerDate('2026-03-07')), '2026-03-07');
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});

test('resuming in another time zone changes today while picker and cooked-on labels stay put', () => {
  const old = process.env.TZ;
  const clock = new Date('2026-12-28T00:15:00Z');
  // Simulate the local getters retaining the launch zone as observed on Android Hermes.
  clock.getFullYear = () => 2026;
  clock.getMonth = () => 11;
  clock.getDate = () => 27;
  const reminder = '2026-12-27';
  try {
    for (const [zone, expected] of [
      ['America/Los_Angeles', '2026-12-27'],
      ['Asia/Tokyo', '2026-12-28'],
      ['Pacific/Kiritimati', '2026-12-28'],
      ['Pacific/Pago_Pago', '2026-12-27'],
      ['America/Los_Angeles', '2026-12-27'],
    ] as const) {
      process.env.TZ = zone;
      assert.equal(localDay(clock), expected, zone);
      assert.equal(group(reminder, localDay(clock)), expected === reminder ? 'soon' : 'past', zone);
      assert.equal(pickerDay(pickerDate(reminder)), reminder, zone);
      assert.equal(prettyDay('2026-12-26', expected), 'Dec 26', zone);
    }
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});

test('decimal input accepts a comma or period and rejects zero, excessive precision and invalid amounts', () => {
  for (const bad of ['-1', '0', '', '3.0001', '1e3', '1 2', '1.2.3', '1000000', 'Infinity', '0.000'])
    assert.equal(parseAmount(bad), null);
  assert.equal(parseAmount(' .5 '), 500);
  assert.equal(parseAmount('1,25'), 1250);
  assert.equal(parseAmount('999999.999'), 999999999);
  assert.equal(quantity(1500, 'bunch'), '1.5 bunches');
  assert.equal(quantity(200000, 'g'), '200 g');
});

test('validation requires name, valid amount, date provenance and sensible leftover dates', () => {
  for (const patch of [
    { name: '  ' },
    { amount: 0 },
    { amount: -1 },
    { date: '' },
    { date: null },
    { leftover: false },
    { cookedOn: shiftDay(today, 1) },
    { date: shiftDay(today, -3) },
  ]) {
    assert.ok(validate({ ...base, ...patch }, today));
  }
  assert.equal(validate({ ...base, date: null, source: 'unknown' }, today), null);
});

test('edit, move and deduct affect one batch only and never mutate earlier snapshots', () => {
  const other = { ...base, id: 'other' };
  const stock = [base, other];
  const moved = saveBatch(stock, { ...base, place: 'Freezer', amount: 1500 }, today);
  assert.equal(moved.length, 2);
  assert.equal(moved[0]!.date, base.date);
  assert.equal(stock[0]!.place, 'Fridge');
  assert.throws(() => deduct(moved, { [base.id]: 1501 }));
  assert.throws(() => deduct(moved, { missing: 500 }));
  assert.throws(() => deduct(moved, { [base.id]: 0 }));
  const partial = deduct(moved, { [base.id]: 500 });
  assert.equal(partial[0]!.amount, 1000);
  assert.deepEqual(deduct(partial, { [base.id]: 1000 }), [other]);
  assert.equal(moved[0]!.amount, 1500);
});

test('same day ties favor leftovers, then names, with unknown dates last', () => {
  const regular = { ...base, leftover: false, cookedOn: null };
  const rows = [
    regular,
    { ...regular, date: null, source: 'unknown' as const },
    { ...regular, name: 'A' },
    base,
  ];
  assert.deepEqual(
    rows.sort(byDate).map((b) => b.name + b.leftover),
    ['Cooked ricetrue', 'Afalse', 'Cooked ricefalse', 'Cooked ricefalse'],
  );
  assert.equal(rows.at(-1)!.date, null);
});

test('undated leftovers stay visible oldest cooked first without creating reminders', () => {
  const mapo: Batch = {
    ...base,
    name: 'Mapo tofu',
    date: null,
    source: 'unknown',
    cookedOn: '2028-02-27',
    unit: 'portion',
    amount: 1000,
  };
  const later = { ...mapo, id: 'two', cookedOn: '2028-02-28' };
  const undated = { ...mapo, id: 'three', cookedOn: null };
  const regular = { ...undated, id: 'four', leftover: false };
  const result = undatedLeftovers([base, regular, later, undated, mapo]);
  assert.deepEqual(result, [mapo, later, undated]);
  assert.ok(result.every((item) => group(item.date, today) === 'unknown'));
  assert.deepEqual(undatedLeftovers(deduct([mapo], { [mapo.id]: 1000 })), []);
});
