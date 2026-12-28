import type { CameraView } from 'expo-camera';
import type { ScanEvent } from '../capture/barcode';

export type LensProps = { onProblem: (message: string) => void } & (
  | {
      method: 'scan' | 'photo';
      onScan: (event: ScanEvent) => void;
      onPhoto: (uri: string) => void;
    }
  | {
      method: 'video';
      start: (camera: CameraView) => void;
      recording: boolean;
      progress: (seconds: number, bytes: number) => void;
    }
);
