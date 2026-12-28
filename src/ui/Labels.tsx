import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import type { Draft } from '../domain/intake';
import { readLabels, type Reading } from './labelReader';
import { Button, Sheet, color, s } from './shared';

export function Evidence({ label }: { label: NonNullable<Draft['label']> }) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={s.overline}>{label.source} · Possible match</Text>
      <Image
        source={{ uri: label.crop }}
        resizeMode="contain"
        accessible={false}
        style={{ width: 160, maxWidth: '100%', height: 50, borderRadius: 6, backgroundColor: color.line }}
      />
      <Text style={s.detail}>
        Read “{label.quote}”. {label.unclear ? 'Text unclear. ' : ''}Check this is the product name.
      </Text>
    </View>
  );
}

// Mounted only by an explicit Read labels press. Closing this sheet cancels the
// request before returning to the list. No camera, file picker or timers can start a read.
export function ReadingSheet({
  source,
  cancel,
  done,
}: {
  source: string;
  cancel: () => void;
  done: (result?: Reading) => void;
}) {
  const attempt = useRef<AbortController | null>(null);
  const [complete] = useState(() => done);
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    attempt.current = request;
    const timer = setTimeout(() => {
      if (!signal.aborted) {
        request.abort();
        complete();
      }
    }, 20000);
    function finish(result?: Reading) {
      clearTimeout(timer);
      if (!signal.aborted) complete(result);
    }
    void readLabels(source, signal).then(finish, () => finish());
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [source, complete]);
  function stop() {
    attempt.current?.abort();
    cancel();
  }
  return (
    <Sheet title="Reading labels…" focusID="cancel-read" close={stop}>
      <Text accessibilityLiveRegion="polite" style={s.body}>
        Apple Vision is checking this image on your Mac. Your groceries haven’t changed.
      </Text>
      <Button nativeID="cancel-read" title="Cancel" kind="outline" onPress={stop} />
    </Sheet>
  );
}
