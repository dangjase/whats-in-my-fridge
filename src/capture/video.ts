import { candidate, type PhotoCandidate, type PhotoProvider, type PhotoReview } from './photo';

export const videoCameraProps = { mode: 'video', mute: true, videoQuality: '720p' } as const;
export const videoPickerOptions = {
  mediaTypes: ['videos'] as ['videos'],
  allowsMultipleSelection: false,
  allowsEditing: false,
  shouldDownloadFromNetwork: false,
};
export const videoRecordingOptions = {
  maxDuration: 15, // Expo camera uses seconds, picker metadata uses milliseconds.
  maxFileSize: 40 * 1024 * 1024,
  progressUpdateInterval: 0.5,
} as const;

export type Clip = { durationMs: number; sizeBytes: number };
function validClip({ durationMs, sizeBytes }: Clip) {
  return (
    Number.isFinite(durationMs) &&
    durationMs > 0 &&
    durationMs <= videoRecordingOptions.maxDuration * 1000 &&
    Number.isSafeInteger(sizeBytes) &&
    sizeBytes > 0 &&
    sizeBytes <= videoRecordingOptions.maxFileSize
  );
}

// Only accept the local picker result. Ownership and cleanup stay with the
// caller. Missing metadata must be measured before retrying this check.
export function clipFromPicker(asset: {
  type?: string | null;
  uri: string;
  duration?: number | null;
  fileSize?: number;
}): (Clip & { uri: string }) | null {
  if (asset.type !== 'video' || !asset.uri.startsWith('file:///')) return null;
  const clip = { durationMs: asset.duration ?? 0, sizeBytes: asset.fileSize ?? 0 };
  return validClip(clip) ? { ...clip, uri: asset.uri } : null;
}

export type VideoReview = PhotoReview | { kind: 'invalid-clip' | 'cancelled' };
export type VideoProvider = {
  source: PhotoProvider['source'];
  // Bound to one local clip. Return the actual frame identity when available.
  detectFrame: (
    seconds: number,
    signal?: AbortSignal,
  ) => Promise<{
    frameId: string;
    observations: unknown;
  }>;
};

export async function reviewVideo(
  { durationMs, sizeBytes }: Clip,
  provider?: VideoProvider,
  {
    signal,
    onProgress,
  }: {
    signal?: AbortSignal;
    onProgress?: (completed: number, total: number) => void;
  } = {},
): Promise<VideoReview> {
  if (signal?.aborted) return { kind: 'cancelled' };
  if (!validClip({ durationMs, sizeBytes })) return { kind: 'invalid-clip' };
  if (!provider) return { kind: 'unavailable' };

  // Sample the midpoint of each interval, never the end of the file.
  const total = Math.ceil(durationMs / 2000);
  const frames = new Set<string>();
  const items = new Map<string, PhotoCandidate>();
  try {
    onProgress?.(0, total);
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) return { kind: 'cancelled' };
      const seconds = ((i + 0.5) * durationMs) / (1000 * total);
      const { frameId, observations } = await provider.detectFrame(seconds, signal);
      if (signal?.aborted) return { kind: 'cancelled' };
      if (
        typeof frameId !== 'string' ||
        !frameId.trim() ||
        frameId.length > 64 ||
        !Array.isArray(observations) ||
        observations.length > 100
      )
        return { kind: 'failed' };
      if (!frames.has(frameId)) {
        frames.add(frameId);
        for (const raw of observations) {
          const item = candidate(raw);
          if (!item) continue;
          // A frame-local ID may be recycled on the next frame. Only an
          // explicit clip-wide track can identify a package across frames.
          const track = raw.trackId;
          const id =
            typeof track === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(track)
              ? 'track-' + track
              : 'frame-' + i + '-' + item.objectId;
          if (!items.has(id)) items.set(id, { ...item, objectId: id });
          if (items.size > 100) return { kind: 'failed' };
        }
      }
      onProgress?.(i + 1, total);
    }
    if (signal?.aborted) return { kind: 'cancelled' };
    return { kind: 'review', source: provider.source, candidates: [...items.values()] };
  } catch {
    return { kind: signal?.aborted ? 'cancelled' : 'failed' };
  }
}

type Recorder = {
  recordAsync(options: typeof videoRecordingOptions): Promise<{ uri: string } | undefined>;
  stopRecording(): void;
};

// Camera recordings only. Never pass a library original to the cleanup hook.
// Stop keeps the clip for processing. Abort stops and discards even a late result.
export async function recordVideo(
  camera: Recorder,
  signal: AbortSignal,
  reviewLocal: (uri: string, signal: AbortSignal) => Promise<VideoReview>,
  discardRecording: (uri: string) => void | Promise<void>,
): Promise<VideoReview> {
  if (signal.aborted) return { kind: 'cancelled' };
  const stop = () => {
    try {
      camera.stopRecording();
    } catch {
      // Preview may already have stopped. Still await the file for cleanup.
    }
  };
  let recording: { uri: string } | undefined;
  signal.addEventListener('abort', stop);
  try {
    recording = await camera.recordAsync(videoRecordingOptions);
  } catch {
    return { kind: signal.aborted ? 'cancelled' : 'failed' };
  } finally {
    signal.removeEventListener('abort', stop);
  }
  if (!recording?.uri.startsWith('file:///')) return { kind: signal.aborted ? 'cancelled' : 'failed' };
  let result: VideoReview = { kind: 'cancelled' };
  try {
    if (!signal.aborted) result = await reviewLocal(recording.uri, signal);
  } catch {
    result = { kind: 'failed' };
  }
  try {
    await discardRecording(recording.uri);
  } catch {
    // Even a cancelled attempt must surface unsuccessful cleanup.
    return { kind: 'failed' };
  }
  return signal.aborted ? { kind: 'cancelled' } : result;
}
