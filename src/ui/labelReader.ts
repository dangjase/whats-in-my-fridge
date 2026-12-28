import type { Labels } from '../domain/labels';

// Native builds never use the Mac service.
export const labelPilot = false;
export type Reading = Labels & { crops: string[] };
export async function readLabels(_source: string, _signal: AbortSignal): Promise<Reading> {
  throw new Error('Unavailable');
}
