import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sectionOf, rangeLabel } from '../src/capture/video';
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
  for (const size of [NaN, 0, -1, 384 * 1024 * 1024 + 1]) assert.equal(videoSizeAllowed(size), false);
  assert.ok(videoSizeAllowed(384 * 1024 * 1024));
  for (const bounds of [{ durationMs: 300001 }, { sizeBytes: 384 * 1024 * 1024 + 1 }, { durationMs: 0 }]) {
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

const full = { durationMs: 300_000, sizeBytes: 384 * 1024 * 1024 };

test('time sections cover a partial tail and never add a phantom section at either boundary', () => {
  for (const durationMs of [14_999, 15_000, 15_001, 16_000, 299_999, 300_000]) {
    const input = { ...full, durationMs };
    const count = Math.ceil(durationMs / 15_000);
    let end = 0;
    for (let index = 0; index < count; index++) {
      const section = sectionOf(input, index)!;
      assert.equal(section.start, end);
      assert.equal(section.count, count);
      assert.ok(section.end > end && section.end - end <= 15_000);
      end = section.end;
    }
    assert.equal(end, durationMs);
    assert.equal(sectionOf(input, count), null);
  }
  assert.equal(rangeLabel(285_000, 300_000), '4:45–5:00');
  assert.equal(rangeLabel(15_000, 15_001), '0:15–0:16');
});

test('a jump reads only eight samples in the chosen section, without scanning intervening shelves', async () => {
  const times: number[] = [];
  const read = async (seconds: number) => {
    times.push(seconds);
    return { id: String(seconds), source: seconds, release() {} };
  };
  for (const index of [-1, 0.5, NaN, 20]) {
    const invalid = await sampleVideo(full, read, signal(), noProgress, undefined, index);
    assert.equal(invalid.result.kind, 'invalid-clip');
  }
  assert.deepEqual(times, []);
  const last = await sampleVideo(full, read, signal(), noProgress, undefined, 19);
  assert.deepEqual(
    times,
    Array.from({ length: 8 }, (_, i) => 285.9375 + 1.875 * i),
  );
  assert.equal(last.section?.index, 19);
  assert.equal(last.result.kind, 'unavailable');
  assert.equal(last.frames.length, 8);
  assert.ok(last.frames.every((f) => f.timeMs >= 285000 && f.timeMs < 300000));
  times.length = 0;
  const tail = await sampleVideo({ ...full, durationMs: 16000 }, read, signal(), noProgress, undefined, 1);
  assert.deepEqual(times, [15.5]);
  assert.equal(tail.frames[0]?.timeMs, 15500);
});

test('a cancelled section finishing after the next one frees only its own frame', async () => {
  let resolve!: () => void;
  const pending = new Promise<void>((done) => {
    resolve = done;
  });
  const old = new AbortController();
  const released: string[] = [];
  const image = (source: string) => ({
    id: 'same',
    source,
    release: () => {
      released.push(source);
    },
  });
  const late = sampleVideo(
    full,
    async () => {
      await pending;
      return image('old');
    },
    old.signal,
    noProgress,
    undefined,
    10,
  );
  old.abort();
  const current = await sampleVideo(
    { ...full, durationMs: 16000 },
    async () => image('current'),
    signal(),
    noProgress,
    undefined,
    1,
  );
  resolve();
  assert.deepEqual(await late, { result: { kind: 'cancelled' }, frames: [] });
  assert.deepEqual(released, ['old']);
  assert.equal(current.frames[0]?.source, 'current');
  current.frames[0]!.release();
  assert.deepEqual(released, ['old', 'current']);
});
