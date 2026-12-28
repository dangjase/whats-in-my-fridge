import { sampleVideo, videoSizeAllowed, type FrameProgress, type Sample } from '../domain/videoReview';
export type Stills = Sample<string>;

export function discardClip(uri: string) {
  if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
}

export async function videoFrames(
  uri: string,
  signal: AbortSignal,
  progress: FrameProgress,
  sizeBytes = 0,
): Promise<Stills> {
  if (!uri.startsWith('blob:') || !videoSizeAllowed(sizeBytes))
    return { frames: [], result: { kind: 'invalid-clip' } };
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  function waitFor(event: string, start: () => void) {
    return new Promise<void>((resolve, reject) => {
      function done() {
        clear();
        resolve();
      }
      function failed() {
        clear();
        reject(new Error('Cannot read video'));
      }
      function clear() {
        video.removeEventListener(event, done);
        video.removeEventListener('error', failed);
        signal.removeEventListener('abort', failed);
      }
      if (signal.aborted) return failed();
      signal.addEventListener('abort', failed, { once: true });
      video.addEventListener(event, done);
      video.addEventListener('error', failed);
      start();
    });
  }
  try {
    await waitFor('loadedmetadata', () => {
      video.src = uri;
    });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context || !canvas.width || !canvas.height) throw new Error('Missing video');
    const ids = new Map<string, string>();
    return await sampleVideo(
      { durationMs: video.duration * 1000, sizeBytes },
      async (seconds) => {
        await waitFor('seeked', () => {
          video.currentTime = seconds;
        });
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const source = canvas.toDataURL('image/jpeg', 0.82);
        const id = ids.get(source) ?? String(ids.size);
        ids.set(source, id);
        return { id, source, release: () => {} };
      },
      signal,
      progress,
    );
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
