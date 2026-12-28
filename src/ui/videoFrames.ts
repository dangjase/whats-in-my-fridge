import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { createVideoPlayer, type VideoThumbnail } from 'expo-video';
import { sampleVideo, videoSizeAllowed, type FrameProgress, type Sample } from '../domain/videoReview';

export type Stills = Sample<VideoThumbnail | string>;

export function discardClip(uri: string) {
  const file = new File(uri);
  const cache = Paths.cache.uri.replace(/\/$/, '') + '/';
  // The iOS picker may put its generated copy directly in the cache root.
  // Only camera/picker results reach here. Never touch a library original.
  if (!file.uri.startsWith(cache)) return;
  if (file.exists) file.delete();
  if (file.exists) throw new Error('Temporary clip remains');
}

export async function videoFrames(
  uri: string,
  signal: AbortSignal,
  progress: FrameProgress,
  _pickerSize?: number,
  sectionIndex = 0,
): Promise<Stills> {
  if (!uri.startsWith('file:///')) throw new Error('Expected a local video');
  const file = new File(uri);
  const sizeBytes = file.size;
  if (!videoSizeAllowed(sizeBytes)) return { frames: [], result: { kind: 'invalid-clip' } };
  const player = createVideoPlayer(null);
  try {
    player.muted = true;
    player.pause();
    const durationMs = await new Promise<number>((resolve, reject) => {
      const failed = () => reject(new Error('Cannot open video'));
      if (signal.aborted) return failed();
      signal.addEventListener('abort', failed, { once: true });
      player.addListener('sourceLoad', ({ duration }) => resolve(duration * 1000));
      player.addListener('statusChange', ({ status }) => {
        if (status === 'error') failed();
      });
      // Android’s retriever reads raw paths. The scoped Expo Go cache contains escaped names.
      const source = Platform.OS === 'android' ? file.contentUri : uri;
      void player.replaceAsync({ uri: source, useCaching: false, contentType: 'progressive' }).catch(failed);
    });
    return await sampleVideo(
      { durationMs, sizeBytes },
      async (seconds) => {
        // The SDK 58 native bridge expects an array even for a single timestamp.
        const [image] = await player.generateThumbnailsAsync([seconds], { maxWidth: 800, maxHeight: 800 });
        if (!image) throw new Error('Missing still');
        return {
          id: String(Number.isFinite(image.actualTime) ? image.actualTime : seconds),
          source: image,
          release: () => image.release(),
        };
      },
      signal,
      progress,
      undefined,
      sectionIndex,
    );
  } finally {
    player.release();
  }
}
