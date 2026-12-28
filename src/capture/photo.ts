import { validDay } from '../domain/dates';
import { parseAmount } from '../domain/inventory';

// Providers bind to a single selected image. No file/URI is needed by this
// module, and no detection, real or simulated, runs without an explicit adapter.
export type PhotoProvider = {
  source: 'fixture' | 'on-device';
  detect: () => Promise<unknown>;
};

export type PhotoCandidate = {
  objectId: string;
  name: string;
  confidence: 'possible' | 'likely';
  quantity?: { amount: number; unit: 'g' | 'kg' | 'ml' | 'L'; evidence: string };
  date?: { day: string; evidence: string };
};

export type PhotoReview =
  | { kind: 'unavailable' | 'failed' }
  | { kind: 'review'; source: PhotoProvider['source']; candidates: PhotoCandidate[] };

// Only explicit, legible package text can suggest fields. A package size
// doesn't establish how much remains. All suggestions still need review.
export function candidate(raw: unknown): PhotoCandidate | null {
  if (!raw || typeof raw !== 'object') return null;
  const { objectId, name, confidence, visible, quantityText, dateText } = raw as Record<string, unknown>;
  if (
    visible !== true ||
    typeof objectId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(objectId) ||
    typeof name !== 'string' ||
    name.length > 80 ||
    !name.trim() ||
    /[\r\n]|:\/\//.test(name) ||
    (confidence !== 'possible' && confidence !== 'likely')
  )
    return null;

  const result: PhotoCandidate = { objectId, name: name.trim(), confidence };
  if (typeof quantityText === 'string' && quantityText.length <= 32) {
    const match = /^(\d+(?:[.,]\d{1,3})?) *(g|kg|ml|L)$/.exec(quantityText);
    const amount = match?.[1] && parseAmount(match[1]);
    const unit = match?.[2];
    if (amount && (unit === 'g' || unit === 'kg' || unit === 'ml' || unit === 'L')) {
      result.quantity = { amount, unit, evidence: quantityText };
    }
  }
  if (typeof dateText === 'string' && dateText.length <= 40) {
    const day = /^(?:use by|best before|expires) (\d{4}-\d{2}-\d{2})$/i.exec(dateText)?.[1];
    if (day && validDay(day)) result.date = { day, evidence: dateText };
  }
  return result;
}

export async function reviewPhoto(provider?: PhotoProvider): Promise<PhotoReview> {
  if (!provider) return { kind: 'unavailable' };
  try {
    const observations = await provider.detect();
    if (!Array.isArray(observations) || observations.length > 100) return { kind: 'failed' };
    // Repeated views of the same object share an ID within one image only.
    // Another carton, even of the same product, must have a distinct ID.
    const candidates = new Map<string, PhotoCandidate>();
    for (const raw of observations) {
      const item = candidate(raw);
      if (item && !candidates.has(item.objectId)) candidates.set(item.objectId, item);
    }
    return { kind: 'review', source: provider.source, candidates: [...candidates.values()] };
  } catch {
    return { kind: 'failed' };
  }
}
