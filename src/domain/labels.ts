import { ingredient } from './recipes';
import { type Draft, blankFood } from './intake';
import type { Place } from './inventory';

export const labelOrigin = 'http://127.0.0.1:8193';
export function pilotEnabled(build: string | undefined, origin: string, marker: string | undefined) {
  return build === 'G' && origin === labelOrigin && marker === 'G';
}

export type Box = { x: number; y: number; width: number; height: number };
type Line = { text: string; confidence: number; box: Box };
export type Match = { name: string; quote: string; box: Box; unclear: boolean };
export type Labels = { matches: Match[]; context: boolean; limited: boolean };

const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
// Only exact whole lines. Never turn arbitrary text, a brand, quantity or printed date into stock.
const foods = [
  'Oat milk',
  'Chicken broth',
  'Firm tofu',
  'Greek yogurt',
  'Soy sauce',
  'Rice vinegar',
  'Kimchi',
  'Frozen peas',
  'Milk',
  'Oats',
  'Eggs',
  'Tofu',
  'Scallions',
  'Bok choy',
  'Garlic',
  'Cucumber',
  'Tomatoes',
  'Cheese',
  'Butter',
  'Ginger',
  'Udon',
  'Sesame oil',
  'White miso',
  'Basil',
  'Carrots',
  'Green cabbage',
  'Cream',
  'Chicken',
  'Mushrooms',
  'Peas',
  'Salt',
  'Rice',
  'Soy milk',
  'Fish sauce',
  'Chilli oil',
  'Chili oil',
  'Rice noodles',
  'Gochujang',
  'Miso paste',
  'Oyster sauce',
  'Coconut milk',
  'Rice cakes',
  'Yogurt',
];
const vocabulary = new Map(foods.map((food) => [normalize(food), food]));
function validLine(line: unknown): line is Line {
  if (!line || typeof line !== 'object') return false;
  const { text, confidence, box } = line as Line;
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 180 ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text) ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1 ||
    !box
  )
    return false;
  const { x, y, width, height } = box;
  return (
    [x, y, width, height].every(Number.isFinite) &&
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= 1.000001 &&
    y + height <= 1.000001
  );
}

export function matchLabels(response: unknown): Labels {
  const lines: unknown = (response as { lines?: unknown })?.lines;
  if (!Array.isArray(lines) || lines.length > 80 || !lines.every(validLine)) {
    throw new Error('Unexpected label response');
  }
  // A serving suggestion can contain a perfect transcription of a food that is absent.
  // Conservatively skip this view, even if that also withholds a real product.
  if (
    lines.some((line) =>
      /\b(serving (ideas?|suggestions?)|ingredients?|nutrition facts|recipe|serve with|contains)\b/.test(
        normalize(line.text),
      ),
    )
  ) {
    return { matches: [], context: true, limited: false };
  }
  const matches: Match[] = [];
  for (const line of lines) {
    const key = normalize(line.text);
    const name =
      vocabulary.get(key) ?? (ingredient(key) ? key.charAt(0).toUpperCase() + key.slice(1) : undefined);
    if (!name || name.length > 80) continue;
    if (matches.length === 12) return { matches, context: false, limited: true };
    matches.push({ name, quote: line.text.trim(), box: line.box, unclear: line.confidence < 0.8 });
  }
  return { matches, context: false, limited: false };
}

export function labelDraft(match: Match, source: string, crop: string, id: string, place: Place): Draft {
  const draft = blankFood(id, place);
  const center = match.box.x + match.box.width / 2;
  const position = center < 0.36 ? 'left' : center > 0.64 ? 'right' : 'center';
  return {
    ...draft,
    batch: { ...draft.batch, name: match.name, amount: 0 },
    rawAmount: '',
    selected: false,
    label: { source: source + ' · ' + position, crop, quote: match.quote, unclear: match.unclear },
  };
}
