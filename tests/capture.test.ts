import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  createScanSession,
  readBarcode,
  reviewPhoto,
  type PhotoProvider,
  clipFromPicker,
  recordVideo,
  reviewVideo,
  videoCameraProps,
  videoRecordingOptions,
  videoPickerOptions,
  type VideoProvider,
} from '../src/capture';

// Synthetic catalogue and scanner events. No production mappings or photos.
const gtin = '00012345678905';
const names = new Map([[gtin, 'Demo oats']]);
const upc = { type: 'upc_a', data: '012345678905' };
const qr = { type: 'qr', data: 'https://example.invalid/01/00012345678905/10/DEMO?17=280229' };

test('UPC-A, zero-prefixed EAN-13 and supported QR forms use the same local key only', () => {
  for (const event of [
    upc,
    { type: 'ean13', data: '0012345678905' },
    qr,
    { type: 'qr', data: 'https://id.gs1.org/01/' + gtin },
    { type: 'qr', data: '(01)' + gtin },
    { type: 'qr', data: ']Q301' + gtin },
  ]) {
    assert.deepEqual(readBarcode(event, names), { kind: 'product', gtin, name: 'Demo oats' });
  }
  assert.deepEqual(readBarcode(upc), { kind: 'product', gtin, name: null });
});

test('valid EAN without a local mapping asks for a name', () => {
  assert.deepEqual(readBarcode({ type: 'ean13', data: '4006381333931' }, names), {
    kind: 'product',
    gtin: '04006381333931',
    name: null,
  });
  assert.deepEqual(readBarcode({ type: 'ean8', data: '96385074' }, names), {
    kind: 'product',
    gtin: '00000096385074',
    name: null,
  });
});

test('UPC-E expands before check digit validation, including each suppression rule', () => {
  for (const [data, full] of [
    ['04252614', '042100005264'],
    ['01234505', '012000003455'],
    ['01234531', '012300000451'],
    ['01234543', '012340000053'],
    ['01234565', '012345000065'],
  ] as const) {
    assert.deepEqual(readBarcode({ type: 'upc_e', data }), {
      kind: 'product',
      gtin: '00' + full,
      name: null,
    });
  }
});

test('bad checksums, wrong symbologies and arbitrary QR content never escape the parser', () => {
  for (const event of [
    { type: 'upc_a', data: '012345678906' },
    { type: 'upc_e', data: '04252615' },
    { type: 'ean13', data: upc.data },
    { type: 'ean8', data: '00000000' },
    { type: 'code128', data: upc.data },
    ...[
      'https://example.invalid/test',
      'https://example.invalid/?redirect=/01/' + gtin,
      'javascript:alert(1)',
      'https://example.invalid/01/00012345678906',
      'https://example.invalid/01/' + gtin + '/01/' + gtin,
      'https://example.invalid/01/' + gtin + '?01=09520123456788',
      'https://example.invalid/01/' + gtin + '?url=https://bad.invalid',
      'https://example.invalid/01/' + gtin + '?10=' + 'x'.repeat(512),
      gtin,
      'Free food',
      '',
    ].map((data) => ({ type: 'qr', data })),
  ])
    assert.deepEqual(readBarcode(event, names), { kind: 'unsupported' });
});

test('one review per preview, rearming allows a separate batch even with the same GTIN', () => {
  const first = createScanSession(names);
  const product = first(upc);
  assert.equal(product?.kind, 'product');
  assert.equal(first(upc), null);
  assert.equal(first(qr), null);
  assert.equal(first({ type: 'ean8', data: '96385074' }), null);
  assert.deepEqual(createScanSession(names)(upc), product);
  const retry = createScanSession();
  assert.deepEqual(retry({ type: 'qr', data: 'unknown' }), { kind: 'unsupported' });
  assert.equal(retry(upc), null);
});

// Test-only mock, never bound to a camera or included in the app.
function fixture(response: unknown): PhotoProvider {
  return { source: 'fixture', detect: async () => response };
}
const carton = { objectId: 'left', name: 'Oat milk', visible: true, confidence: 'possible' };

test('mock photo review keeps separate visible cartons, drops repeated IDs and hidden guesses', async () => {
  const mock = fixture([
    carton,
    carton,
    { ...carton, objectId: 'right' },
    { ...carton, objectId: 'back', visible: false },
    { name: 'Eggs' },
    null,
    { ...carton, objectId: 'x', confidence: 0.99 },
  ]);
  const review = await reviewPhoto(mock);
  assert.deepEqual(review, {
    kind: 'review',
    source: 'fixture',
    candidates: [
      { objectId: 'left', name: 'Oat milk', confidence: 'possible' },
      { objectId: 'right', name: 'Oat milk', confidence: 'possible' },
    ],
  });
  if (review.kind !== 'review') assert.fail();
  review.candidates[0]!.name = 'Soy milk';
  assert.equal(carton.name, 'Oat milk');
  assert.equal(review.candidates[1]!.name, 'Oat milk');
});

test('only explicit label evidence can suggest package size and a calendar date', async () => {
  const review = await reviewPhoto(
    fixture([
      { ...carton, quantityText: '1,5 L', dateText: 'Best before 2028-02-29' },
      { ...carton, objectId: 'b', quantity: 2, date: '2028-01-01', dateText: 'Packed 2028-01-01' },
      { ...carton, objectId: 'c', quantityText: '0 g', dateText: 'Use by 2027-02-29' },
      { ...carton, objectId: 'd', quantityText: 'about 2 kg', dateText: '03/04/28' },
    ]),
  );
  if (review.kind !== 'review') assert.fail();
  assert.deepEqual(review.candidates[0]?.quantity, { amount: 1500, unit: 'L', evidence: '1,5 L' });
  assert.deepEqual(review.candidates[0]?.date, { day: '2028-02-29', evidence: 'Best before 2028-02-29' });
  assert.equal(review.candidates.length, 4);
  for (const item of review.candidates.slice(1)) {
    assert.equal(item.quantity, undefined);
    assert.equal(item.date, undefined);
  }
});

test('missing, failed and empty photo recognition remain distinct, with no fake fallback', async () => {
  assert.deepEqual(await reviewPhoto(), { kind: 'unavailable' });
  assert.deepEqual(await reviewPhoto(fixture([])), { kind: 'review', source: 'fixture', candidates: [] });
  for (const response of [null, {}, Array(101).fill(carton)]) {
    assert.deepEqual(await reviewPhoto(fixture(response)), { kind: 'failed' });
  }
  assert.deepEqual(
    await reviewPhoto({
      source: 'fixture',
      detect: async () => {
        throw Error('private path');
      },
    }),
    { kind: 'failed' },
  );
});

// Synthetic metadata and frames only. No files, cameras, decoders or AI calls.
const clip = { durationMs: 15000, sizeBytes: 384 * 1024 * 1024 };
const uri = 'file:///test-cache/synthetic.mp4';

test('one local video only, measured durations and file sizes are bounded before detection', async () => {
  const asset = { type: 'video', uri, duration: clip.durationMs, fileSize: clip.sizeBytes };
  assert.deepEqual(videoPickerOptions.mediaTypes, ['videos']);
  assert.equal(videoPickerOptions.allowsMultipleSelection, false);
  assert.deepEqual(clipFromPicker(asset), { ...clip, uri });
  for (const invalid of [
    { uri: 'https://example.invalid/movie' },
    { uri: 'blob:https://example.invalid/clip', duration: 19 },
    { type: 'image' },
    { duration: null },
    { duration: 300001 },
    { fileSize: undefined },
    { fileSize: clip.sizeBytes + 1 },
  ]) {
    assert.equal(clipFromPicker({ ...asset, ...invalid }), null);
  }
  let calls = 0;
  const provider: VideoProvider = {
    source: 'fixture',
    detectFrame: async () => {
      calls++;
      return { frameId: '1', observations: [] };
    },
  };
  for (const invalid of [
    { durationMs: NaN },
    { durationMs: 0 },
    { durationMs: 300001 },
    { sizeBytes: -1 },
    { sizeBytes: Infinity },
    { sizeBytes: clip.sizeBytes + 1 },
  ]) {
    assert.deepEqual(await reviewVideo({ ...clip, ...invalid }, provider), { kind: 'invalid-clip' });
  }
  assert.equal(calls, 0);
  assert.deepEqual(await reviewVideo(clip), { kind: 'unavailable' });
});

test('video mock samples bounded times and reports progress, merges tracks and preserves two identical packs', async () => {
  const times: number[] = [];
  const progress: number[][] = [];
  const result = await reviewVideo(
    clip,
    {
      source: 'fixture',
      detectFrame: async (seconds) => {
        times.push(seconds);
        return {
          frameId: String(seconds),
          observations: [
            { ...carton, objectId: 'first' + times.length, trackId: 'left', date: '2028-02-29', quantity: 8 },
            { ...carton, objectId: 'second', trackId: 'right', dateText: 'Use by 2028-02-29' },
            { ...carton, objectId: 'back', trackId: 'hidden', visible: false },
          ],
        };
      },
    },
    { onProgress: (done, total) => progress.push([done, total]) },
  );
  assert.equal(times.length, 8);
  assert.ok(times.every((t, i) => t > 0 && t < 15 && t > (times[i - 1] ?? 0)));
  assert.deepEqual(
    progress,
    Array.from({ length: 9 }, (_, i) => [i, 8]),
  );
  if (result.kind !== 'review') assert.fail();
  assert.equal(result.source, 'fixture');
  assert.deepEqual(
    result.candidates.map((item) => item.name),
    ['Oat milk', 'Oat milk'],
  );
  assert.equal(result.candidates[0]?.quantity, undefined);
  assert.equal(result.candidates[0]?.date, undefined);
  assert.equal(result.candidates[1]?.date?.day, '2028-02-29');
});

test('repeated decoded frames collapse, recycled local object IDs in different frames stay separate', async () => {
  let calls = 0;
  const result = await reviewVideo(
    { ...clip, durationMs: 6000 },
    {
      source: 'fixture',
      detectFrame: async () => ({ frameId: ++calls <= 2 ? 'same' : 'other', observations: [carton, carton] }),
    },
  );
  if (result.kind !== 'review') assert.fail();
  assert.equal(result.candidates.length, 2);
  assert.notEqual(result.candidates[0]?.objectId, result.candidates[1]?.objectId);
});

test('video abort ignores a late frame, and failure never returns a partial list', async () => {
  const cancel = new AbortController();
  let calls = 0;
  const provider: VideoProvider = {
    source: 'fixture',
    detectFrame: async (_, signal) => {
      calls++;
      assert.equal(signal, cancel.signal);
      cancel.abort();
      return { frameId: 'late', observations: [carton] };
    },
  };
  assert.deepEqual(await reviewVideo(clip, provider, { signal: cancel.signal }), { kind: 'cancelled' });
  assert.deepEqual(await reviewVideo(clip, provider, { signal: cancel.signal }), { kind: 'cancelled' });
  assert.equal(calls, 1);
  assert.deepEqual(
    await reviewVideo(clip, {
      source: 'fixture',
      detectFrame: async () => {
        if (calls++ > 1) throw Error('private file path');
        return { frameId: 'ok', observations: [carton] };
      },
    }),
    { kind: 'failed' },
  );
});

test('cancelled silent recording stops once and discards a late cache file without review', async () => {
  const cancel = new AbortController();
  const removed: string[] = [];
  let stops = 0;
  let reviews = 0;
  const camera = {
    recordAsync: async (options: typeof videoRecordingOptions) => {
      assert.equal(options.maxDuration, 300);
      assert.equal(options.maxFileSize, clip.sizeBytes);
      return { uri };
    },
    stopRecording: () => {
      stops++;
    },
  };
  assert.deepEqual(videoCameraProps, {
    mode: 'video',
    mute: true,
    videoQuality: '720p',
    videoBitrate: 4_500_000,
  });
  const pending = recordVideo(
    camera,
    cancel.signal,
    async () => {
      reviews++;
      return { kind: 'unavailable' };
    },
    (file) => {
      removed.push(file);
    },
  );
  cancel.abort();
  assert.deepEqual(await pending, { kind: 'cancelled' });
  assert.equal(reviews, 0);
  assert.equal(stops, 1);
  assert.deepEqual(removed, [uri]);
});

test('temporary recordings are released after review and after a decoder failure', async () => {
  const camera = { recordAsync: async () => ({ uri }), stopRecording: () => {} };
  const removed: string[] = [];
  const discard = (file: string) => {
    removed.push(file);
  };
  const { signal } = new AbortController();
  assert.deepEqual(
    await recordVideo(
      camera,
      signal,
      async (file) => {
        assert.equal(file, uri);
        return reviewVideo(clip);
      },
      discard,
    ),
    { kind: 'unavailable' },
  );
  assert.deepEqual(
    await recordVideo(
      camera,
      signal,
      async () => {
        throw Error('decode');
      },
      discard,
    ),
    { kind: 'failed' },
  );
  assert.deepEqual(removed, [uri, uri]);
});

test('a cancelled recording cannot mask a failed cleanup or leave a review visible', async () => {
  const cancel = new AbortController();
  const result = await recordVideo(
    { recordAsync: async () => ({ uri }), stopRecording: () => {} },
    cancel.signal,
    async () => {
      cancel.abort();
      return { kind: 'review', source: 'fixture', candidates: [] };
    },
    () => {
      throw Error('private file path');
    },
  );
  assert.deepEqual(result, { kind: 'failed' });
});
