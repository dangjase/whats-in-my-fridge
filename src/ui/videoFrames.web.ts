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
  sectionIndex = 0,
): Promise<Stills> {
  if (!uri.startsWith('blob:') || !videoSizeAllowed(sizeBytes))
    return { frames: [], result: { kind: 'invalid-clip' } };
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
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
        // WebKit can fire seeked before a detached video has a drawable frame.
        // Clear the last image first so it can never masquerade as the new one.
        for (let attempt = 0; ; attempt++) {
          if (signal.aborted) throw new Error('Cancelled');
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const pixel = context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1);
          if (pixel.data[3]) break; // Opaque black is a valid image.
          if (attempt === 10) throw new Error('Video frame unavailable');
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        const source = canvas.toDataURL('image/jpeg', 0.82);
        const id = ids.get(source) ?? String(ids.size);
        ids.set(source, id);
        return { id, source, release: () => {} };
      },
      signal,
      progress,
      undefined,
      sectionIndex,
    );
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
