import { labelOrigin, matchLabels, pilotEnabled, type Box } from '../domain/labels';
import type { Reading } from './labelReader';

export const labelPilot =
  typeof window !== 'undefined' &&
  window === window.top &&
  pilotEnabled(
    process.env.EXPO_PUBLIC_LABEL_PILOT,
    window.location.origin,
    document.querySelector<HTMLMetaElement>('meta[name="fridge-labels"]')?.content,
  );

function crop(canvas: HTMLCanvasElement, box: Box) {
  const tile = document.createElement('canvas');
  const w = Math.max(1, canvas.width * box.width);
  const h = Math.max(1, canvas.height * box.height);
  tile.width = 320;
  tile.height = 100;
  const scale = Math.min(280 / w, 66 / h);
  const context = tile.getContext('2d')!;
  context.drawImage(
    canvas,
    160 - (canvas.width * box.x + w / 2) * scale,
    50 - (canvas.height * box.y + h / 2) * scale,
    canvas.width * scale,
    canvas.height * scale,
  );
  return tile.toDataURL('image/jpeg', 0.86);
}

export async function readLabels(source: string, signal: AbortSignal): Promise<Reading> {
  if (
    !labelPilot ||
    !(source.startsWith('blob:' + labelOrigin + '/') || source.startsWith('data:image/jpeg;base64,'))
  )
    throw new Error('Local images only');
  signal.throwIfAborted();
  const image = new Image();
  const canvas = document.createElement('canvas');
  const stop = () => image.removeAttribute('src');
  signal.addEventListener('abort', stop, { once: true });
  try {
    image.src = source;
    await image.decode();
    signal.throwIfAborted();
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h || w * h > 48000000) throw new Error('Image too large');
    const scale = Math.min(1, 1600 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // One flattened JPEG only. Never forward the original file, metadata or movie.
    const body = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!body?.size || body.type !== 'image/jpeg' || body.size > 2097152) throw new Error('Cannot encode');
    signal.throwIfAborted();
    const response = await fetch('/api/read-labels', {
      method: 'POST',
      body,
      signal,
      credentials: 'omit',
      mode: 'same-origin',
      redirect: 'error',
      referrerPolicy: 'origin',
      cache: 'no-store',
      headers: { 'X-Fridge-Labels': 'H' },
    });
    const size = Number(response.headers.get('content-length'));
    if (
      !response.ok ||
      !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '') ||
      !Number.isInteger(size) ||
      size < 2 ||
      size > 98304
    )
      throw new Error('Reader unavailable');
    const labels = matchLabels(await response.json());
    signal.throwIfAborted();
    return { ...labels, crops: labels.matches.map(({ box }) => crop(canvas, box)) };
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
    canvas.width = canvas.height = 0;
  }
}
