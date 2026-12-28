import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { type Batch, deduct, samples } from '../src/domain/inventory';
import {
  defaultUseAmount,
  ingredient,
  progress,
  readiness,
  recipeBatchIDs,
  recipeDetails,
  recipes,
  suggest,
  suggestedUnit,
  type RecipeLog,
} from '../src/domain/recipes';
import { afterClose, afterUndo, afterUse } from '../src/panels';

const today = '2026-12-27';
const demo = samples(today);
const eggs: Batch = {
  ...demo.find((b) => b.name === 'Eggs')!,
  sample: false,
  id: 'carton',
  date: null,
  source: 'unknown',
};
const single: Batch = { ...eggs, name: 'Egg', id: 'first', amount: 1000, date: '2026-12-28', source: 'user' };
const recipe = recipes.find((r) => r.name === 'Tomato & egg stir-fry')!;
const need = recipe.needs.find((n) => n.name === 'Eggs')!;
function using(item: Batch, log?: RecipeLog) {
  return { type: 'use' as const, item, context: { recipe, need, log } };
}

test('split batches propose 1 + 1, Undo restores 4 and a one-egg proposal, closing starts fresh', () => {
  const first = using(single);
  const amount = defaultUseAmount(first.item, first.context);
  assert.equal(amount, 1000);
  const stock = deduct([single, eggs], { first: amount });
  const one = afterUse(first, amount)!;
  const second = using(eggs, one.log);
  const proposal = defaultUseAmount(eggs, second.context);
  assert.equal(proposal, 1000);
  const rest = deduct(stock, { carton: proposal });
  assert.equal(rest[0]!.amount, 3000);
  const done = afterUse(second, proposal)!;
  assert.equal(defaultUseAmount(rest[0]!, using(rest[0]!, done.log).context), null);
  assert.equal(progress(need, done.log).label, 'Logged 2 items · Requirement met');
  const restored = afterUndo(done, eggs.id);
  assert.equal(restored.focusID, 'use-carton');
  assert.equal(stock[0]!.amount, 4000);
  assert.equal(progress(need, restored.log).label, 'Logged 1 item · 1 item left to log');
  assert.equal(defaultUseAmount(eggs, using(eggs, restored.log).context), 1000);
  assert.equal(afterClose(restored), undefined);
  assert.equal(defaultUseAmount(eggs, using(eggs).context), 2000);
});

test('only confirmed amounts contribute, including manual overrides and partial batches', () => {
  const one = afterUse(using(single), 500)!;
  const next = using(eggs, one.log);
  const cancelled = afterClose(next)!;
  assert.equal(cancelled.log, one.log);
  assert.equal(cancelled.focusID, 'use-carton');
  assert.equal(defaultUseAmount(eggs, next.context), 1500);
  const override = afterUse(next, 2500)!;
  assert.equal(progress(need, override.log).label, 'Logged 3 items · Requirement met');
  assert.equal(defaultUseAmount(eggs, using(eggs, override.log).context), null);
  assert.equal(progress(need, one.log).remaining, 1500);
  assert.equal(progress(recipe.needs[0]!, override.log).label, '');
  assert.equal(afterUse({ type: 'use', item: eggs }, 1000), undefined);
});

test('an incomparable manual use suppresses later guesses for that ingredient until Undo', () => {
  const pack = { ...single, unit: 'pack' as const };
  const saved = afterUse(using(pack), 500)!;
  assert.equal(defaultUseAmount(eggs, using(eggs, saved.log).context), null);
  assert.equal(progress(need, saved.log).label, 'Logged 0.5 pack · Check amount');
  const part = recipeDetails(recipe, [], today, saved.log).parts.find((p) => p.name === 'Eggs')!;
  assert.equal(part.status, 'Check amount');
  const restored = afterUndo(saved, pack.id);
  assert.equal(defaultUseAmount(eggs, using(eggs, restored.log).context), 2000);
});

test('opening a dish uses its own logged quantities without manufacturing new stock or matches', () => {
  const ingredients = recipe.needs.map((n, i) => ({
    ...eggs,
    name: n.name,
    amount: n.amount,
    unit: n.unit,
    id: String(i),
  }));
  const lot = ingredients.find((b) => b.name === 'Eggs')!;
  const saved = afterUse(using(lot), lot.amount)!;
  const left = deduct(ingredients, { [lot.id]: lot.amount });
  const details = recipeDetails(recipe, left, today, saved.log);
  assert.equal(readiness(details), 'Can make');
  assert.equal(details.parts.find((p) => p.name === 'Eggs')!.status, 'Logged');
  assert.equal(readiness(recipeDetails(recipe, left, today)), '1 missing');
  assert.equal(suggest(left, today).find((m) => m.recipe === recipe)!.ready, false);
});

test('row Recipes is available only on eligible matched lots and filtering is read-only', () => {
  const past = { ...single, id: 'past', date: '2026-12-26' };
  const bok = demo.find((b) => b.name === 'Baby bok choy')!;
  const before = JSON.stringify(demo);
  const ids = recipeBatchIDs(suggest(demo, today));
  assert.ok(ids.has(bok.id));
  assert.ok(!ids.has(demo.find((b) => b.name === 'Oat milk')!.id));
  assert.deepEqual(
    suggest(demo, today, ingredient(bok.name)).map((m) => m.recipe.name),
    ['Garlic bok choy', 'Bok choy udon'],
  );
  assert.equal(JSON.stringify(demo), before);
  assert.deepEqual([...recipeBatchIDs(suggest([past, eggs, ...demo], today))], [eggs.id]);
  assert.equal(
    recipeBatchIDs(
      suggest(
        demo.filter((b) => b.name === 'Soy sauce'),
        today,
      ),
    ).size,
    0,
  );
});

test('readiness distinguishes missing stock from an unverified amount', () => {
  const udon: Batch = { ...eggs, id: 'u', name: 'Udon', unit: 'pack', amount: 2000 };
  const soy: Batch = { ...eggs, id: 's', name: 'Soy sauce', unit: 'bottle', amount: 1000 };
  const dish = recipes.find((r) => r.name === 'Bok choy udon')!;
  assert.equal(readiness(recipeDetails(dish, [udon], today)), '4 missing');
  assert.equal(readiness(recipeDetails(dish, [udon, soy], today)), '3 missing · 1 amount to check');
  assert.equal(
    readiness(recipeDetails(dish, [{ ...udon, unit: 'bag' }, soy], today)),
    '3 missing · 2 amounts to check',
  );
});

test('unit shortcuts come from exact catalog aliases and never suggest a unit for unknown foods', () => {
  assert.equal(suggestedUnit('Frozen udon'), 'pack');
  assert.equal(suggestedUnit('小白菜'), 'bunch');
  assert.equal(suggestedUnit('Egg'), undefined);
  assert.equal(suggestedUnit('Mapo tofu'), undefined);
});
