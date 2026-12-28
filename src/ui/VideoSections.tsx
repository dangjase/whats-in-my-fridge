import { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import ChevronRight from 'lucide-react-native/icons/chevron-right';
import { clockTime, rangeLabel, sectionMs, type VideoSection } from '../capture/video';
import { videoFrames, type Stills } from './videoFrames';
import { Button, Sheet, s } from './shared';

export type VideoReference = { uri: string; bytes: number | undefined; dispose: () => void };

export function SectionControls({
  section,
  busy,
  jump,
  load,
}: {
  section: VideoSection;
  busy: boolean;
  jump: () => void;
  load: (index: number) => void;
}) {
  const { index, count, start, end } = section;
  return (
    <View style={s.row}>
      <Button
        title=""
        kind="light"
        label="Previous section"
        icon={ChevronLeft}
        style={{ paddingHorizontal: 8 }}
        disabled={busy || !index}
        onPress={() => load(index - 1)}
      />
      <Button
        nativeID="jump-time"
        kind="outline"
        disabled={busy}
        style={{ flex: 1, paddingHorizontal: 3 }}
        title={'Jump · ' + rangeLabel(start, end)}
        label={'Jump to time, ' + rangeLabel(start, end)}
        onPress={jump}
      />
      <Button
        title=""
        kind="light"
        label="Next section"
        icon={ChevronRight}
        style={{ paddingHorizontal: 8 }}
        disabled={busy || index + 1 >= count}
        onPress={() => load(index + 1)}
      />
    </View>
  );
}

export function TimePicker({
  section,
  close,
  load,
}: {
  section: VideoSection;
  close: () => void;
  load: (index: number) => void;
}) {
  return (
    <Sheet title="Jump to time" close={close} focusID="active-time">
      <Text style={s.body}>
        Choose a section of your {clockTime(Math.ceil(section.durationMs / 1000) * 1000)} video. Only this
        section will load.
      </Text>
      <View style={s.wrap}>
        {Array.from({ length: section.count }, (_, i) => {
          const range = rangeLabel(i * sectionMs, Math.min((i + 1) * sectionMs, section.durationMs));
          const current = section.index === i;
          return (
            <Button
              key={i}
              nativeID={current ? 'active-time' : undefined}
              title={range}
              label={(current ? 'Current section ' : 'Load section ') + range}
              style={{ flexGrow: 1, flexBasis: 116, paddingHorizontal: 5 }}
              kind={current ? 'primary' : 'outline'}
              onPress={() => (current ? close() : load(i))}
            />
          );
        })}
      </View>
    </Sheet>
  );
}

// Keep the last good section mounted in the parent. A cancelled or failed seek
// returns to that exact still. Only a successful seek replaces those frames.
export function LoadSection({
  clip,
  index,
  finish,
}: {
  clip: VideoReference;
  index: number;
  finish: (result?: Stills, warning?: string) => void;
}) {
  const [request] = useState(() => new AbortController());
  const [complete] = useState(() => finish);
  const [progress, setProgress] = useState('Opening section…');
  function stop(warning?: string) {
    if (request.signal.aborted) return;
    request.abort();
    complete(undefined, warning);
  }
  useEffect(() => {
    const timeout = setTimeout(
      () => stop('Loading timed out. Try another section or add a food by hand.'),
      25000,
    );
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stop('Section loading cancelled when you left the app.');
    });
    void videoFrames(
      clip.uri,
      request.signal,
      (n, total) => {
        if (!request.signal.aborted)
          setProgress('Preparing image ' + Math.min(n + 1, total) + ' of ' + total);
      },
      clip.bytes,
      index,
    )
      .then((result) => {
        if (request.signal.aborted) {
          result.frames.forEach((frame) => frame.release());
        } else if (result.frames.length) {
          clearTimeout(timeout);
          request.abort();
          complete(result);
        } else stop('Couldn’t load this section. Try another or add a food by hand.');
      })
      .catch(() => stop('Couldn’t open the clip. Replace the video or add a food by hand.'));
    return () => {
      sub.remove();
      clearTimeout(timeout);
      request.abort();
    };
  }, [clip, index, request, complete]);
  return (
    <Sheet
      title={'Loading from ' + clockTime(index * sectionMs)}
      close={() => stop()}
      focusID="cancel-section"
    >
      <Text style={s.body} accessibilityLiveRegion="polite">
        {progress}
      </Text>
      <Button nativeID="cancel-section" title="Cancel loading" kind="outline" onPress={() => stop()} />
    </Sheet>
  );
}
