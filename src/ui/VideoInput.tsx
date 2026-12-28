import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform, Text, View } from 'react-native';
import type { CameraView } from 'expo-camera';
import * as Picker from 'expo-image-picker';
import type { VideoReference } from './VideoSections';
import { clockTime, recordVideo, videoPickerOptions, videoRecordingOptions } from '../capture/video';
import { labelPilot } from './labelReader';
import { Lens } from './Lens';
import { discardClip, videoFrames, type Stills } from './videoFrames';
import { Button, ErrorText, Sheet, color, s } from './shared';

type Props = {
  cancel: () => void;
  manual: () => void;
  done: (sample: Stills, clip?: VideoReference) => void;
};
type Phase = 'idle' | 'camera' | 'recording' | 'stopping' | 'picking' | 'processing';
const limit = videoRecordingOptions.maxDuration;
const maxMiB = videoRecordingOptions.maxFileSize / 1048576;
const bounds = clockTime(limit * 1000) + ' and ' + maxMiB + ' MiB';
const invalid = 'Choose a video up to ' + bounds + '.';
const failed = 'Couldn’t read this video. Try another clip or type your foods.';

function cleanup(uri: string) {
  try {
    discardClip(uri);
  } catch {
    Alert.alert('Video cleanup incomplete', 'A temporary video may remain in the app cache.');
  }
}

export function VideoInput({ cancel, manual, done }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [problem, setProblem] = useState('');
  const [progress, setProgress] = useState({ text: '', fraction: 0 });
  const active = useRef<AbortController | null>(null);
  const camera = useRef<CameraView | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recording = phase === 'recording' || phase === 'stopping';
  const busy = recording || phase === 'processing' || phase === 'picking';
  const web = Platform.OS === 'web';

  function reset(message = '') {
    clearTimeout(timer.current);
    timer.current = undefined;
    active.current?.abort();
    active.current = null;
    camera.current = null;
    setPhase('idle');
    setProblem(message);
  }
  // Picker completion can resolve before React commits the replacement controls.
  useEffect(() => {
    if (!web) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(busy ? 'cancel-video' : 'choose-video')?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [web, busy]);
  function deadline(delay: number) {
    clearTimeout(timer.current);
    const owner = active.current;
    timer.current = setTimeout(() => {
      if (owner && active.current === owner)
        reset('Video timed out. Try a shorter clip or enter foods by hand.');
    }, delay);
  }
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      // The system picker itself moves the app out of the foreground.
      if (state !== 'active' && (camera.current || (timer.current !== undefined && active.current))) {
        reset('Video cancelled when you left the app.');
      }
    });
    return () => {
      sub.remove();
      clearTimeout(timer.current);
      active.current?.abort();
      active.current = null;
    };
  }, []);
  async function capture(view?: CameraView) {
    if (active.current) return;
    const attempt = (active.current = new AbortController());
    const { signal } = attempt;
    setProblem('');
    let sample: Stills | undefined;
    let retained: VideoReference | undefined;
    // Short videos need no later seeks. Only transfer a longer clip if a
    // successful first section is still owned by this exact request.
    function releaseOrTransfer(uri: string, bytes?: number) {
      if (
        sample?.frames.length &&
        sample.section &&
        sample.section.count > 1 &&
        active.current === attempt &&
        !signal.aborted
      ) {
        retained = { uri, bytes, dispose: () => cleanup(uri) };
      } else cleanup(uri);
    }
    let error = failed;
    async function decode(uri: string, bytes?: number) {
      if (signal.aborted) throw new Error('Cancelled');
      setPhase('processing');
      deadline(25000);
      setProgress({ text: 'Checking video…', fraction: 0 });
      const output = await videoFrames(
        uri,
        signal,
        (step, total) => {
          if (!signal.aborted)
            setProgress({
              text: 'Preparing image ' + Math.min(step + 1, total) + ' of ' + total,
              fraction: step / total,
            });
        },
        bytes,
      );
      sample = output;
      if (output.result.kind === 'invalid-clip') error = invalid;
      return output.result;
    }
    try {
      if (view) {
        camera.current = view;
        setProgress({ text: 'Recording · 0:00 / ' + clockTime(limit * 1000), fraction: 0 });
        setPhase('recording');
        deadline(limit * 1000 + 15000);
        const result = await recordVideo(view, signal, (uri) => decode(uri), releaseOrTransfer);
        if (result.kind === 'failed' && !sample)
          error = 'Recording unavailable. Choose a local video or type your foods.';
      } else {
        setPhase('picking');
        if (Platform.OS === 'ios' && !(await Picker.requestMediaLibraryPermissionsAsync()).granted) {
          error = 'Library access is off. Allow it in Settings, record a video or type your foods.';
          return;
        }
        if (signal.aborted) return;
        const picked = await Picker.launchImageLibraryAsync(videoPickerOptions);
        const asset = picked.assets?.[0];
        if (picked.canceled || !asset) {
          error = '';
          return;
        }
        try {
          if (signal.aborted) return;
          if (asset.type !== 'video' || !asset.uri.startsWith(web ? 'blob:' : 'file:///')) {
            error = invalid;
            return;
          }
          await decode(asset.uri, asset.fileSize);
        } finally {
          releaseOrTransfer(asset.uri, asset.fileSize);
        }
      }
    } catch {
      error = failed;
    } finally {
      const current = active.current === attempt;
      if (current) {
        clearTimeout(timer.current);
        timer.current = undefined;
        camera.current = null;
        active.current = null;
      }
      if (current && sample?.frames.length && !signal.aborted) {
        done(sample, retained);
      } else {
        retained?.dispose();
        sample?.frames.forEach((f) => f.release());
        if (current) reset(error);
      }
    }
  }
  function stop() {
    if (phase !== 'recording') return;
    setPhase('stopping');
    deadline(15000);
    try {
      camera.current?.stopRecording();
    } catch {
      reset(failed);
    }
  }
  const leave = () => {
    reset();
    cancel();
  };
  return (
    <Sheet
      title="Fridge video"
      close={leave}
      footer={
        busy ? (
          <>
            {phase === 'recording' && <Button title="Stop and review" onPress={stop} />}
            <Button nativeID="cancel-video" kind="plain" title="Cancel" onPress={() => reset()} />
          </>
        ) : undefined
      }
    >
      {!busy && (
        <>
          <Text style={s.body}>
            {labelPilot
              ? 'Pick one still to read its labels with Apple Vision on this Mac, or enter foods by hand. Use a test clip.'
              : 'AI recognition is unavailable. Review stills and enter foods by hand.'}
          </Text>
          <Text style={s.detail}>
            Up to {bounds}. Recording stops at either limit. Short shelf sweeps are easier to review.{' '}
            {labelPilot
              ? 'The video stays in your browser. No audio playback.'
              : 'No upload or audio playback.'}{' '}
            Review one 15-second section at a time. Samples can miss items. Longer clips stay local until you
            finish or discard the list.
          </Text>
          {!!problem && <ErrorText message={problem} />}
        </>
      )}
      {busy && (
        <View style={s.block}>
          <Text style={s.label} accessibilityLiveRegion="polite">
            {phase === 'picking'
              ? 'Choosing a video…'
              : phase === 'stopping'
                ? 'Finishing recording…'
                : progress.text}
          </Text>
          {phase !== 'picking' && (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Video progress"
              accessibilityValue={{ min: 0, max: 100, now: Math.round(100 * progress.fraction) }}
              style={{ height: 7, borderRadius: 8, overflow: 'hidden', backgroundColor: color.line }}
            >
              <View
                style={{
                  backgroundColor: color.green,
                  height: 7,
                  width: (100 * progress.fraction + '%') as `${number}%`,
                }}
              />
            </View>
          )}
        </View>
      )}
      {(phase === 'camera' || recording) && (
        <Lens
          method="video"
          onProblem={setProblem}
          recording={recording}
          start={capture}
          progress={(seconds, bytes) => {
            if (camera.current && phase === 'recording')
              setProgress({
                text:
                  'Recording · ' +
                  clockTime(seconds * 1000) +
                  ' / ' +
                  clockTime(limit * 1000) +
                  ' · ' +
                  (bytes / 1048576).toFixed(1) +
                  ' / ' +
                  maxMiB +
                  ' MiB',
                fraction: Math.min(1, Math.max(seconds / limit, bytes / videoRecordingOptions.maxFileSize)),
              });
          }}
        />
      )}
      {!busy && (
        <>
          {!web && phase === 'idle' && (
            <Button
              title="Record silent video"
              onPress={() => {
                setProblem('');
                setPhase('camera');
              }}
            />
          )}
          {web && <Text style={s.detail}>Record in the mobile app or choose a video on this device.</Text>}
          {Platform.OS === 'ios' && (
            <Text style={s.detail}>
              Choosing a video asks for library access. iOS may download a clip from iCloud.
            </Text>
          )}
          <Button
            nativeID="choose-video"
            title="Choose video"
            kind={web ? 'primary' : 'outline'}
            onPress={() => capture()}
          />
          <Button
            title="Type manually"
            kind="plain"
            onPress={() => {
              reset();
              manual();
            }}
          />
        </>
      )}
    </Sheet>
  );
}
