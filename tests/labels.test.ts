import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { labelOrigin, labelDraft, matchLabels, pilotEnabled } from '../src/domain/labels';
import { blankFood, prepareIntake } from '../src/domain/intake';
import { labelPilot, readLabels } from '../src/ui/labelReader';

const line = (text: string, x = 0.1) => ({
  text,
  confidence: 1,
  box: { x, y: 0.2, width: 0.2, height: 0.1 },
});
const today = '2026-12-27';

test('Mac labels need the H export, exact authority and served marker together', async () => {
  assert.ok(pilotEnabled('H', labelOrigin, 'H'));
  for (const origin of [
    'http://localhost:8195',
    'http://127.0.0.1:8190',
    'http://127.0.0.1:8193',
    'https://127.0.0.1:8195',
    'http://127.0.0.1:8195.example.org',
    'null',
    '',
  ]) {
    assert.equal(pilotEnabled('H', origin, 'H'), false);
  }
  assert.equal(pilotEnabled('G', labelOrigin, 'G'), false);
  assert.equal(pilotEnabled(undefined, labelOrigin, 'H'), false);
  assert.equal(pilotEnabled('H', labelOrigin, undefined), false);
  assert.equal(labelPilot, false);
  await assert.rejects(readLabels('file:///test.jpg', new AbortController().signal), /Unavailable/);
});

test('only whole food names become suggestions, with the original quote and no guessed dates or amounts', () => {
  const result = matchLabels({
    lines: [
      'OAT  MILK',
      '1 L',
      'Best before 2026-12-29',
      'Coconut milk powder',
      'Baby bok choy',
      'Gochujang',
      'serve over rice',
      '3 Eggs',
      'Rice vinegar',
    ].map((s) => line(s)),
  });
  assert.deepEqual(
    result.matches.map((m) => m.name),
    ['Oat milk', 'Baby bok choy', 'Gochujang', 'Rice vinegar'],
  );
  const row = labelDraft(result.matches[0]!, 'Photo 1', 'crop', 'oats', 'Pantry');
  assert.equal(row.label?.quote, 'OAT  MILK');
  assert.deepEqual(row.batch, { ...blankFood('oats', 'Pantry').batch, name: 'Oat milk', amount: 0 });
  assert.equal(row.selected, false);
  assert.equal(row.rawAmount, '');
  assert.throws(() => prepareIntake([], [row], today), /Select/);
  assert.throws(() => prepareIntake([], [{ ...row, selected: true }], today), /0.001/);
});

test('serving and ingredient panels with perfect transcription never claim a product', () => {
  for (const context of ['SERVING IDEAS', 'Ingredients: sesame', 'Nutrition Facts', 'Serve with']) {
    const r = matchLabels({ lines: [line('Greek yogurt'), line(context)] });
    assert.ok(r.context);
    assert.deepEqual(r.matches, []);
  }
  assert.deepEqual(matchLabels({ lines: [] }).matches, []);
  assert.equal(matchLabels({ lines: [{ ...line('Tofu'), confidence: 0.4 }] }).matches[0]?.unclear, true);
});

test('two similar packages stay separate across views and only confirmed edits reach inventory', () => {
  const { matches } = matchLabels({ lines: [line('Oat milk'), line('Oat milk', 0.7)] });
  const [a, b, c] = [matches[0]!, matches[1]!, matches[0]!].map((m, i) =>
    labelDraft(m, i === 2 ? 'Still 2' : 'Still 1', 'synthetic evidence', 'row' + i, 'Fridge'),
  );
  assert.equal(matches.length, 2);
  assert.notEqual(a!.label!.source, b!.label!.source);
  assert.notEqual(a!.label!.source, c!.label!.source);
  const saved = prepareIntake(
    [],
    [a!, { ...b!, selected: true, batch: { ...b!.batch, name: 'Oat drink', amount: 2000 } }, c!],
    today,
  );
  assert.deepEqual(saved, [{ ...blankFood('row1', 'Fridge').batch, name: 'Oat drink', amount: 2000 }]);
  assert.ok(!JSON.stringify(saved).includes('synthetic evidence'));
});

test('unsafe or malformed lines reject the response as a whole and review size is bounded', () => {
  const good = line('Milk');
  for (const bad of [
    null,
    {},
    line('Oats\u202e'),
    line('x'.repeat(181)),
    line('Milk', 0.99),
    { ...good, confidence: NaN },
    { ...good, box: { ...good.box, width: 0 } },
    { ...good, box: null },
  ]) {
    assert.throws(() => matchLabels({ lines: [good, bad] }), /Unexpected/);
  }
  assert.throws(() => matchLabels({ lines: Array(81).fill(good) }));
  const crowded = matchLabels({ lines: Array(13).fill(good) });
  assert.equal(crowded.matches.length, 12);
  assert.ok(crowded.limited);
});
