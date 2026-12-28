import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import ImagePlus from 'lucide-react-native/icons/image-plus';
import { createScanSession, type ScanResult } from '../capture/barcode';
import { type Method, type Product, typedCode } from '../domain/intake';
import { labelPilot } from './labelReader';
import { Lens, releasePhoto } from './Lens';
import { Button, ErrorText, Field, Sheet, s } from './shared';

type Props = {
  method: Exclude<Method, 'video'>;
  names: ReadonlyMap<string, string>;
  cancel: () => void;
  product: (result: Product) => void;
  photo: (uri: string) => void;
  manual: () => void;
};

export function CaptureInput({ method, names, cancel, product, photo, manual }: Props) {
  const [problem, setProblem] = useState('');
  const [digits, setDigits] = useState('');
  const [picking, setPicking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scan = useRef(createScanSession(names));
  const valid = useRef(true);
  useEffect(() => {
    valid.current = true;
    return () => {
      valid.current = false;
    };
  }, []);
  const reading = method === 'scan';
  const web = Platform.OS === 'web';
  function finish(result: ScanResult | null) {
    if (!result || !valid.current) return;
    if (result.kind === 'unsupported') {
      setProblem(
        web
          ? 'Check the 8, 12 or 13 digits printed below the barcode.'
          : 'Code not recognized. Try a UPC, EAN or GS1 product QR.',
      );
      return;
    }
    valid.current = false;
    Keyboard.dismiss();
    product(result);
  }
  function accept(uri: string) {
    if (!valid.current) {
      releasePhoto(uri);
      return;
    }
    valid.current = false;
    photo(uri);
  }
  async function choose(camera = false) {
    if (picking) return;
    setPicking(true);
    try {
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        shouldDownloadFromNetwork: false,
        exif: false,
        quality: 0.85,
      };
      const result = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const asset = result.assets[0];
      if (
        !asset ||
        !asset.width ||
        !asset.height ||
        (asset.type && asset.type !== 'image') ||
        !(web ? asset.uri.startsWith('blob:') : asset.uri.startsWith('file:///'))
      ) {
        if (asset) releasePhoto(asset.uri);
        throw new Error();
      }
      accept(asset.uri);
    } catch {
      if (valid.current) setProblem('Couldn’t open that image. Choose a different photo or type a name.');
    } finally {
      if (valid.current) setPicking(false);
    }
  }
  function leave(action: () => void) {
    valid.current = false;
    action();
  }
  return (
    <Sheet
      title={reading ? (web ? 'Enter barcode' : 'Scan barcode') : 'Fridge photo'}
      close={() => leave(cancel)}
    >
      <Text style={s.body}>
        {reading
          ? web
            ? 'Enter the UPC or EAN digits below the barcode. Live scanning is available in the mobile app.'
            : 'Point at one barcode or GS1 product QR. Links never open.'
          : labelPilot
            ? 'Choose a shelf photo. Tap Read labels to check one image with Apple Vision on this Mac, or enter foods by hand.'
            : 'AI recognition is unavailable. Use your photo as a reference and enter foods by hand.'}
      </Text>
      <Text style={s.detail}>
        {reading
          ? 'Only linked groceries on this device can suggest a name. Nothing is saved until you confirm.'
          : labelPilot
            ? 'Use a test photo. Nothing goes to the cloud. Only groceries you confirm are saved.'
            : 'No upload. We clear the preview when you finish or discard the list. Library originals stay in place.'}
      </Text>
      {problem ? (
        <View style={s.block}>
          <ErrorText message={problem} />
          <Button
            title={reading && !web ? 'Scan again' : 'Try again'}
            kind="light"
            onPress={() => {
              setDigits('');
              setProblem('');
              scan.current = createScanSession(names);
              setAttempt((n) => n + 1);
            }}
          />
        </View>
      ) : (
        !picking && (
          <Lens
            key={attempt}
            method={method}
            onScan={(event) => finish(scan.current(event))}
            onPhoto={accept}
            onProblem={setProblem}
          />
        )
      )}
      {reading ? (
        <View style={s.block}>
          <Text style={s.label}>Barcode number</Text>
          <Field
            autoFocus={web}
            accessibilityLabel="Barcode number"
            keyboardType="number-pad"
            placeholder="UPC or EAN digits"
            maxLength={30}
            value={digits}
            onChangeText={(value) => {
              setDigits(value);
              if (web) setProblem('');
            }}
          />
          <Button
            title="Check code"
            disabled={!digits.trim()}
            onPress={() => finish(typedCode(digits, names))}
          />
        </View>
      ) : (
        <>
          {web && <Button title="Take photo" disabled={picking} onPress={() => choose(true)} />}
          <Button
            icon={ImagePlus}
            kind="outline"
            title="Choose photo"
            disabled={picking}
            onPress={() => choose()}
          />
        </>
      )}
      <Button title="Type manually" kind="plain" onPress={() => leave(manual)} />
    </Sheet>
  );
}
