import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import { videoCameraProps } from '../capture/video';
import { barcodeTypes } from '../capture/barcode';
import type { LensProps } from './cameraTypes';
import { Button, color, s } from './shared';

export function releasePhoto(uri: string) {
  // This only runs on results returned directly by Camera or ImagePicker.
  try {
    const file = new File(uri);
    if (!file.uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/')) return;
    if (file.exists) file.delete();
  } catch {
    Alert.alert('Photo cleanup incomplete', 'A temporary photo may still be in the app cache.');
  }
}

export function Lens(props: LensProps) {
  const { method, onProblem } = props;
  const [permission, request, refresh] = useCameraPermissions();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [ready, setReady] = useState(false);
  const [taking, setTaking] = useState(false);
  const camera = useRef<CameraView>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(active);
  const [checked, setChecked] = useState(true);
  useEffect(() => {
    live.current = AppState.currentState === 'active';
    function abandon() {
      if (pending.current !== null) clearTimeout(pending.current);
      pending.current = null;
    }
    const sub = AppState.addEventListener('change', (state) => {
      live.current = state === 'active';
      abandon();
      setTaking(false);
      setActive(live.current);
      setReady(false);
      setChecked(false);
      if (live.current)
        void refresh()
          .then(() => setChecked(true))
          .catch(() => onProblem('Couldn’t check camera access.'));
    });
    return () => {
      live.current = false;
      abandon();
      sub.remove();
    };
  }, [refresh, onProblem]);

  if (!permission || !active || !checked) return <Text style={s.detail}>Checking camera access…</Text>;
  if (!permission.granted)
    return (
      <View style={s.block}>
        <Text style={s.body}>
          {permission.status === 'denied' ? 'Camera access is off. ' : ''}
          {method === 'scan'
            ? 'Allow the camera to read a product code on this device.'
            : method === 'video'
              ? 'Allow the camera to record a silent shelf video.'
              : 'Allow the camera to photograph your groceries on this device.'}
        </Text>
        <Button
          title={
            permission.canAskAgain
              ? permission.status === 'denied'
                ? 'Try again'
                : 'Allow camera'
              : 'Open settings'
          }
          onPress={async () => {
            try {
              if (permission.canAskAgain) await request();
              else await Linking.openSettings();
            } catch {
              onProblem('Camera access is unavailable.');
            }
          }}
        />
      </View>
    );
  async function take() {
    const view = camera.current;
    if (!view || !ready || pending.current) return;
    // The Android camera service can restart without resolving takePictureAsync.
    // A timed-out or backgrounded attempt must not supersede a later photo.
    const timeout = setTimeout(() => {
      pending.current = null;
      setTaking(false);
      onProblem('The camera didn’t respond. Try again or choose a photo.');
    }, 12000);
    pending.current = timeout;
    setTaking(true);
    try {
      const result = await view.takePictureAsync({ quality: 0.75, exif: false });
      if (!result?.uri) throw new Error();
      if (pending.current !== timeout || !live.current || camera.current !== view) releasePhoto(result.uri);
      else if (props.method === 'photo') props.onPhoto(result.uri);
    } catch {
      if (pending.current === timeout && live.current && camera.current === view)
        onProblem('Couldn’t take a photo. Try again or choose a photo.');
    } finally {
      if (pending.current === timeout) {
        clearTimeout(timeout);
        pending.current = null;
        setTaking(false);
      }
    }
  }
  return (
    <View style={s.block}>
      <View
        style={{
          height: method === 'video' ? 198 : 234,
          borderRadius: 18,
          overflow: 'hidden',
          backgroundColor: color.ink,
        }}
      >
        <CameraView
          ref={camera}
          style={s.flex}
          facing="back"
          {...(props.method === 'video' ? videoCameraProps : {})}
          onRecordingProgress={
            props.method === 'video' ? (e) => props.progress(e.duration, e.fileSize) : undefined
          }
          onCameraReady={() => setReady(true)}
          onMountError={() => onProblem('Camera unavailable. Try another input.')}
          barcodeScannerSettings={method === 'scan' ? { barcodeTypes } : undefined}
          onBarcodeScanned={
            method === 'scan'
              ? (event) => {
                  if (live.current && camera.current && props.method === 'scan') props.onScan(event);
                }
              : undefined
          }
        />
      </View>
      {props.method === 'video' && !props.recording && (
        <Button
          title="Start recording"
          disabled={!ready}
          onPress={() => {
            if (camera.current && live.current) props.start(camera.current);
          }}
        />
      )}
      {method === 'photo' && (
        <Button title={taking ? 'Taking photo…' : 'Take photo'} disabled={!ready || taking} onPress={take} />
      )}
    </View>
  );
}
