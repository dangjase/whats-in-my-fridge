import { candidate, type PhotoCandidate, type PhotoProvider, type PhotoReview } from './photo';

export const videoCameraProps = {
  mode: 'video',
  mute: true,
  videoQuality: '720p',
  videoBitrate: 4_500_000,
} as const;
export const videoPickerOptions = {
  mediaTypes: ['videos'] as ['videos'],
  allowsMultipleSelection: false,
  allowsEditing: false,
  shouldDownloadFromNetwork: false,
};
export const videoRecordingOptions = {
  codec: 'avc1',
  maxDuration: 300, // Expo camera uses seconds, picker metadata uses milliseconds.
  maxFileSize: 384 * 1024 * 1024,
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

export const sectionMs = 15_000;
export function sectionOf(clip: Clip, index: number) {
  if (!validClip(clip) || !Number.isInteger(index) || index < 0) return null;
  const start = index * sectionMs;
  if (start >= clip.durationMs) return null;
  const end = Math.min(start + sectionMs, clip.durationMs);
  return { index, start, end, count: Math.ceil(clip.durationMs / sectionMs), durationMs: clip.durationMs };
}
export type VideoSection = NonNullable<ReturnType<typeof sectionOf>>;

export function clockTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function rangeLabel(start: number, end: number) {
  return clockTime(start) + '–' + clockTime(Math.ceil(end / 1000) * 1000);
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
    sectionIndex = 0,
  }: {
    sectionIndex?: number;
    signal?: AbortSignal;
    onProgress?: (completed: number, total: number) => void;
  } = {},
): Promise<VideoReview> {
  if (signal?.aborted) return { kind: 'cancelled' };
  const section = sectionOf({ durationMs, sizeBytes }, sectionIndex);
  if (!section) return { kind: 'invalid-clip' };
  if (!provider) return { kind: 'unavailable' };

  // Sample the midpoint of each interval, never the end of the file.
  const span = section.end - section.start;
  const total = Math.ceil(span / 2000);
  const frames = new Set<string>();
  const items = new Map<string, PhotoCandidate>();
  try {
    onProgress?.(0, total);
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) return { kind: 'cancelled' };
      const seconds = (section.start + ((i + 0.5) * span) / total) / 1000;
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

// Camera recordings only. The caller takes ownership of the file even on cancellation.
// Stop keeps the clip for processing. Abort stops and discards even a late result.
export async function recordVideo(
  camera: Recorder,
  signal: AbortSignal,
  reviewLocal: (uri: string, signal: AbortSignal) => Promise<VideoReview>,
  releaseRecording: (uri: string) => void | Promise<void>,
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
    await releaseRecording(recording.uri);
  } catch {
    // Even a cancelled attempt must surface unsuccessful cleanup.
    return { kind: 'failed' };
  }
  return signal.aborted ? { kind: 'cancelled' } : result;
}
