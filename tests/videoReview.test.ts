import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sampleVideo, videoDrafts, videoSizeAllowed } from '../src/domain/videoReview';
import { prepareIntake } from '../src/domain/intake';

const clip = { durationMs: 12000, sizeBytes: 90000 };
const noProgress = () => {};
const signal = () => new AbortController().signal;

test('a real reference without an inference provider has six local stills and no suggested foods', async () => {
  const progress: number[] = [];
  const { frames, result } = await sampleVideo(
    clip,
    async (seconds) => ({ id: String(seconds), source: seconds, release() {} }),
    signal(),
    (step) => progress.push(step),
  );
  assert.deepEqual(result, { kind: 'unavailable' });
  assert.deepEqual(
    frames.map((f) => f.source),
    [1, 3, 5, 7, 9, 11],
  );
  assert.deepEqual(progress, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(
    videoDrafts(result, 'Fridge', () => assert.fail()),
    [],
  );
});

test('repeat frames are released and tracked cartons remain separate unchecked drafts with unknown dates', async () => {
  let released = 0;
  let detections = 0;
  const { frames, result } = await sampleVideo(
    clip,
    async (seconds) => ({
      id: seconds < 5 ? 'first' : String(seconds),
      source: seconds,
      release() {
        released++;
      },
    }),
    signal(),
    noProgress,
    async () => {
      detections++;
      return ['a', 'b'].map((trackId) => ({
        trackId,
        objectId: trackId,
        name: 'Oat milk',
        visible: true,
        confidence: 'likely',
        dateText: 'Use by 2028-03-01',
        quantityText: '1000 ml',
      }));
    },
  );
  assert.equal(released, 1);
  assert.equal(detections, 5);
  assert.equal(result.kind, 'review');
  assert.deepEqual(
    videoDrafts({ ...result, source: 'fixture' }, 'Pantry', () => assert.fail()),
    [],
  );
  let count = 0;
  const rows = videoDrafts(result, 'Pantry', () => String(++count));
  assert.equal(rows.length, 2);
  assert.throws(() => prepareIntake([], rows, '2028-02-29'));
  for (const row of rows) {
    assert.equal(row.selected, false);
    assert.equal(row.confidence, 'likely');
    assert.equal(row.batch.amount, 1000);
    assert.equal(row.batch.unit, 'item');
    assert.equal(row.batch.date, null);
    assert.equal(row.batch.cookedOn, null);
    assert.equal(row.batch.source, 'unknown');
    assert.equal(row.batch.place, 'Pantry');
  }
  rows[0]!.selected = true;
  rows[0]!.batch.name = 'Oats';
  const stock = prepareIntake([], rows, '2028-02-29');
  assert.deepEqual(
    stock.map((b) => b.name),
    ['Oats'],
  );
  assert.equal(rows[1]!.batch.name, 'Oat milk');
  assert.doesNotMatch(JSON.stringify(stock), /trackId|frame|confidence|video|likely/);
  frames.forEach((f) => f.release());
  assert.equal(released, 6);
});

test('oversize or overlong clips cannot request a single frame', async () => {
  for (const size of [NaN, 0, -1, 40 * 1024 * 1024 + 1]) assert.equal(videoSizeAllowed(size), false);
  assert.ok(videoSizeAllowed(40 * 1024 * 1024));
  for (const bounds of [{ durationMs: 15001 }, { sizeBytes: 40 * 1024 * 1024 + 1 }, { durationMs: 0 }]) {
    const sample = await sampleVideo({ ...clip, ...bounds }, async () => assert.fail(), signal(), noProgress);
    assert.deepEqual(sample, { result: { kind: 'invalid-clip' }, frames: [] });
  }
});

test('cancellation releases a late decoded still and all prior images, including after decoder failure', async () => {
  for (const cancel of [true, false]) {
    const control = new AbortController();
    const freed: number[] = [];
    const sample = await sampleVideo(
      clip,
      async (seconds) => {
        if (seconds === 5) {
          if (cancel) control.abort();
          else throw new Error('decode failed');
        }
        return {
          id: String(seconds),
          source: seconds,
          release() {
            freed.push(seconds);
          },
        };
      },
      control.signal,
      noProgress,
    );
    assert.deepEqual(sample, { frames: [], result: { kind: cancel ? 'cancelled' : 'failed' } });
    assert.deepEqual(freed.sort(), cancel ? [1, 3, 5] : [1, 3]);
  }
});
