import type { LensProps } from './cameraTypes';

export function releasePhoto(uri: string) {
  if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
}

// Do not invoke Expo Camera's automatic web fallback to an external WASM download.
export function Lens(_props: LensProps) {
  return null;
}
