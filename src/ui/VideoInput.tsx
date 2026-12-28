import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform, Text, View } from 'react-native';
import type { CameraView } from 'expo-camera';
import * as Picker from 'expo-image-picker';
import { recordVideo, videoPickerOptions, videoRecordingOptions } from '../capture/video';
import { labelPilot } from './labelReader';
import { Lens } from './Lens';
import { discardClip, videoFrames, type Stills } from './videoFrames';
import { Button, ErrorText, Sheet, color, s } from './shared';

type Props = { cancel: () => void; manual: () => void; done: (sample: Stills) => void };
type Phase = 'idle' | 'camera' | 'recording' | 'stopping' | 'picking' | 'processing';
const invalid = 'Choose a video up to 15 seconds and 40 MiB.';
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
  const limit = videoRecordingOptions.maxDuration;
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
    timer.current = setTimeout(
      () => reset('Video timed out. Try a shorter clip or enter foods by hand.'),
      delay,
    );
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
    let error = failed;
    async function decode(uri: string, bytes?: number) {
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
        setProgress({ text: 'Recording · 0 / ' + limit + ' s', fraction: 0 });
        setPhase('recording');
        deadline(22000);
        const result = await recordVideo(view, signal, (uri) => decode(uri), cleanup);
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
          cleanup(asset.uri);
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
        done(sample);
      } else {
        sample?.frames.forEach((f) => f.release());
        if (current) reset(error);
      }
    }
  }
  function stop() {
    if (phase !== 'recording') return;
    setPhase('stopping');
    deadline(8000);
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
            Sweep slowly across one shelf. Up to 15 seconds and 40 MiB.{' '}
            {labelPilot
              ? 'The video stays in your browser. No audio playback.'
              : 'No upload or audio playback.'}{' '}
            Temporary copies are cleared after processing.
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
                  seconds.toFixed(1) +
                  ' / ' +
                  limit +
                  ' s · ' +
                  (bytes / 1048576).toFixed(1) +
                  ' MiB',
                fraction: Math.min(1, seconds / limit),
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
