import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { type Batch, deduct, samples } from '../src/domain/inventory';
import { afterClose } from '../src/panels';
import {
  defaultUseAmount,
  ingredient,
  recipeDetails,
  recipes,
  searchName,
  shortage,
  suggest,
} from '../src/domain/recipes';

const today = '2028-02-29';
const stock = samples(today);
const rice = stock.find((b) => b.name === 'Cooked rice')!;
const sauce = stock.find((b) => b.name === 'Soy sauce')!;
const egg = stock.find((b) => b.name === 'Eggs')!;
const oil: Batch = { ...sauce, name: 'Canola oil', id: 'oil', amount: 1000 };
const friedRice = (inventory: Batch[]) =>
  suggest(inventory, today).find((m) => m.recipe.name === 'Egg fried rice')!;

test('recognizes curated aliases and scripts, with no fuzzy substitutions', () => {
  for (const name of ['葱', '蔥', ' Green   ONIONS ', 'scallion', 'hành lá']) {
    assert.equal(ingredient(name), 'Scallions');
    assert.ok(searchName(name, 'spring on'));
  }
  assert.equal(ingredient('밥'), 'Cooked rice');
  assert.equal(ingredient('米饭'), 'Cooked rice');
  for (const name of [
    'rice',
    'uncooked rice',
    'rice milk',
    'fried rice',
    'eggplant',
    'soy sauce chicken',
    'mapo tofu',
  ]) {
    assert.equal(ingredient(name), undefined);
  }
  assert.equal(searchName('Mapo tofu', 'TOFU'), true);
});

test('no suggestions for empty, past-date or staple-only stock', () => {
  assert.deepEqual(suggest([], today), []);
  assert.deepEqual(suggest([sauce, oil, { ...rice, date: '2028-02-28' }], today), []);
  assert.ok(suggest([{ ...rice, date: null, source: 'unknown' }], today).length);
});

test('complete dishes rank first, use-soon breaks ties, and the next day drops past-date ingredients', () => {
  const ranked = suggest(stock, today);
  assert.equal(ranked[0]!.recipe.name, 'Kimchi fried rice');
  assert.deepEqual(
    ranked[0]!.soon.map((s) => s.name),
    ['Cooked rice', 'Scallions'],
  );
  assert.ok(ranked[0]!.ready);
  const next = suggest(stock, '2028-03-01');
  assert.equal(next[0]!.recipe.name, 'Garlic bok choy');
  assert.equal(next.find((m) => m.recipe.name === 'Kimchi fried rice')!.gaps[0]!.name, 'Cooked rice');
  assert.ok(
    suggest(stock, today, 'Bok choy').every((m) => m.recipe.needs.some((n) => n.name === 'Bok choy')),
  );
});

test('every staple counts, availability responds to partial use and restocking', () => {
  assert.deepEqual(
    friedRice(stock).gaps.map((p) => p.name),
    ['Cooking oil'],
  );
  const full = [...stock, oil];
  assert.equal(friedRice(full).ready, true);
  const short = deduct(full, { [egg.id]: 3000 });
  const match = friedRice(short);
  assert.equal(match.ready, false);
  assert.equal(match.gaps[0]!.status, 'Short 1 item');
  assert.equal(shortage(match.gaps[0]!), 'Need 1 egg');
  assert.equal(friedRice([...short, { ...egg, amount: 1000, id: 'extra' }]).ready, true);
});

test('different storage locations can cover one need once, incompatible units require a check', () => {
  const rest = stock.filter((b) => b.id !== rice.id);
  const split: Batch[] = [
    { ...rice, amount: 500 },
    { ...rice, id: 'second', place: 'Freezer', amount: 1500 },
  ];
  assert.ok(friedRice([...rest, oil, ...split]).ready);
  const mixed = friedRice([...rest, oil, split[0]!, { ...split[1]!, unit: 'portion' }]);
  assert.equal(mixed.ready, false);
  assert.equal(mixed.gaps[0]!.short, 1500);
  assert.equal(mixed.gaps[0]!.status, 'Check amount');
});

test('catalog has distinct requirements, positive quantities and reproducible complete matches', () => {
  for (const recipe of recipes) {
    assert.equal(new Set(recipe.needs.map((n) => n.name)).size, recipe.needs.length);
    assert.ok(recipe.needs.every((n) => n.amount > 0));
    const batches = recipe.needs.map(({ name, amount, unit }, i) => ({
      ...sauce,
      name,
      amount,
      unit,
      id: String(i),
    }));
    const matches = suggest(batches, today);
    assert.ok(matches.find((m) => m.recipe.name === recipe.name)?.ready);
    assert.deepEqual(matches, suggest([...batches].reverse(), today));
  }
});

test('recipe Use defaults to requirement, caps at stock, and refuses to guess unmatched units', () => {
  const dish = suggest(stock, today).find((m) => m.recipe.name === 'Garlic bok choy')!;
  const need = dish.parts.find((p) => p.name === 'Soy sauce')!;
  const context = { recipe: dish.recipe, need };
  const amount = defaultUseAmount(sauce, context);
  assert.equal(amount, 1000);
  assert.equal(defaultUseAmount(sauce), 8000);
  assert.equal(defaultUseAmount({ ...sauce, amount: 500 }, context), 500);
  assert.equal(defaultUseAmount({ ...sauce, unit: 'bottle' }, context), null);
  const updated = deduct(stock, { [sauce.id]: amount });
  const details = recipeDetails(context.recipe, updated, today);
  assert.equal(details.recipe.name, 'Garlic bok choy');
  assert.equal(details.parts.find((p) => p.name === 'Soy sauce')!.batches[0]!.amount, 7000);
  assert.equal(need.batches[0]!.amount, 8000);
  const fried = friedRice(stock);
  const eggs = fried.parts.find((p) => p.name === 'Eggs')!;
  assert.equal(defaultUseAmount(egg, { recipe: fried.recipe, need: eggs }), 2000);
});

test('detail remains usable after consuming the last main ingredient and reflects Undo', () => {
  const only = [rice, sauce];
  const dish = friedRice(only);
  const context = { recipe: dish.recipe, need: dish.parts.find((part) => part.name === 'Cooked rice')! };
  const use = { type: 'use' as const, item: rice, context };
  const target = afterClose(use, true);
  assert.equal(target?.type, 'recipe');
  assert.equal(target.recipe, dish.recipe);
  assert.equal(target.focusID, 'undo-use');
  assert.deepEqual(afterClose(use), { ...target, focusID: 'use-' + rice.id });
  assert.equal(afterClose(target), undefined);
  assert.equal(afterClose({ type: 'use', item: rice }), undefined);
  const empty = deduct(only, { [rice.id]: rice.amount });
  assert.deepEqual(suggest(empty, today), []);
  const updated = recipeDetails(target.recipe, empty, today);
  assert.equal(updated.recipe.name, 'Egg fried rice');
  assert.equal(updated.parts.find((p) => p.name === 'Cooked rice')!.status, 'Missing');
  assert.deepEqual(recipeDetails(dish.recipe, only, today), dish);
});

test('personal udon cannot borrow demo groceries and personal cooking oil cannot unlock a sample recipe', () => {
  const udon: Batch = { ...sauce, sample: false, id: 'my-udon', name: 'Udon', amount: 2000, unit: 'pack' };
  const personalOil = { ...oil, sample: false };
  for (const mixed of [
    [...stock, udon],
    [udon, ...stock],
  ]) {
    const dish = suggest(mixed, today).find((m) => m.recipe.name === 'Bok choy udon')!;
    assert.equal(dish.ready, false);
    assert.deepEqual(
      dish.gaps.map((p) => p.name),
      ['Bok choy', 'Garlic', 'Soy sauce', 'Sesame oil'],
    );
    assert.deepEqual(
      dish.parts.flatMap((p) => p.batches),
      [udon],
    );
    assert.deepEqual(recipeDetails(dish.recipe, mixed, today), dish);
  }
  assert.deepEqual(suggest([personalOil, ...stock], today), []);
  const fromMixed = recipeDetails(friedRice(stock).recipe, [...stock, personalOil], today);
  assert.equal(fromMixed.ready, false);
  assert.equal(fromMixed.gaps.length, 5);
});
