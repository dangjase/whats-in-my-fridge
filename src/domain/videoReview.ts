import type { Place } from './inventory';
import {
  sectionOf,
  type VideoSection,
  reviewVideo,
  videoRecordingOptions,
  type Clip,
  type VideoReview,
} from '../capture/video';
import { blankFood, type Draft } from './intake';

export type Frame<T> = { id: string; source: T; release: () => void };
export type FrameProgress = (completed: number, total: number) => void;
export type Sample<T> = {
  section?: VideoSection;
  frames: (Frame<T> & { timeMs: number })[];
  result: VideoReview;
};

export function videoSizeAllowed(bytes: number) {
  return Number.isSafeInteger(bytes) && bytes > 0 && bytes <= videoRecordingOptions.maxFileSize;
}

// The same bounded sampling pass supplies the manual preview and an optional
// on-device detector. With no detector, decoding alone never creates a food.
export async function sampleVideo<T>(
  clip: Clip,
  read: (seconds: number) => Promise<Frame<T>>,
  signal: AbortSignal,
  onProgress: FrameProgress,
  detect?: (image: T, signal: AbortSignal) => Promise<unknown>,
  sectionIndex = 0,
): Promise<Sample<T>> {
  const section = sectionOf(clip, sectionIndex);
  if (!section) return { frames: [], result: { kind: 'invalid-clip' } };
  const frames = new Map<string, Sample<T>['frames'][number]>();
  const result = await reviewVideo(
    clip,
    {
      source: 'on-device',
      async detectFrame(seconds) {
        const frame = await read(seconds);
        if (signal.aborted || frames.has(frame.id)) {
          frame.release();
          return { frameId: frame.id, observations: [] };
        }
        frames.set(frame.id, { ...frame, timeMs: Math.round(seconds * 1000) });
        const observations = detect ? await detect(frame.source, signal) : [];
        return { frameId: frame.id, observations };
      },
    },
    { signal, onProgress, sectionIndex },
  );
  if (result.kind !== 'review' || signal.aborted) {
    frames.forEach((frame) => frame.release());
    return { frames: [], result: signal.aborted ? { kind: 'cancelled' } : result };
  }
  return { section, frames: [...frames.values()], result: detect ? result : { kind: 'unavailable' } };
}

// Never promote a mock into a personal kitchen, or apply label dates/amounts automatically.
export function videoDrafts(result: VideoReview, place: Place, id: () => string): Draft[] {
  if (result.kind !== 'review' || result.source !== 'on-device') return [];
  return result.candidates.map((item) => {
    const draft = blankFood(id(), place);
    return {
      ...draft,
      batch: { ...draft.batch, name: item.name },
      selected: false,
      confidence: item.confidence,
    };
  });
}
