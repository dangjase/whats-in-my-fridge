import { group } from './dates';
import { type Batch, type Unit, activeStock, byDate, quantity } from './inventory';

const aliases = {
  'Cooked rice': [
    'leftover rice',
    'steamed rice',
    'cooked white rice',
    'cooked jasmine rice',
    '米饭',
    '米飯',
    '白飯',
    'ご飯',
    '밥',
    'cơm',
  ],
  Scallions: [
    'scallion',
    'green onions',
    'green onion',
    'spring onion',
    'spring onions',
    '葱',
    '蔥',
    '青葱',
    '青蔥',
    'ネギ',
    '파',
    'hành lá',
  ],
  Eggs: ['egg', '鸡蛋', '雞蛋', '卵', '계란', 'trứng'],
  'Bok choy': [
    'baby bok choy',
    'pak choi',
    'bok choi',
    '青江菜',
    '小白菜',
    '上海青',
    'チンゲン菜',
    '청경채',
    'cải thìa',
  ],
  Tofu: ['firm tofu', 'extra firm tofu', 'extra-firm tofu', '豆腐', '두부', 'đậu phụ'],
  'Soy sauce': ['light soy sauce', '酱油', '醬油', '生抽', '醤油', '간장', 'nước tương'],
  'Sesame oil': ['toasted sesame oil', '香油', '芝麻油', 'ごま油', '참기름', 'dầu mè'],
  Garlic: ['garlic cloves', 'garlic clove', '蒜', '大蒜', 'にんにく', '마늘', 'tỏi'],
  Kimchi: ['napa kimchi', 'cabbage kimchi', '김치', 'キムチ', '韩式泡菜', '韓式泡菜'],
  Peas: ['frozen peas', 'green peas', '豌豆', '青豆', '완두콩'],
  Udon: ['udon noodles', 'frozen udon', 'うどん', '烏冬', '乌冬面', '우동'],
  Tomatoes: ['tomato', '西红柿', '番茄', 'トマト', '토마토', 'cà chua'],
  Cucumber: ['cucumbers', '黄瓜', '黃瓜', 'きゅうり', '오이', 'dưa leo'],
  'Rice vinegar': ['米醋', '米酢', '쌀식초', 'giấm gạo'],
  Miso: ['miso paste', 'white miso', '味噌'],
  'Green cabbage': ['cabbage', '卷心菜', '高麗菜', '양배추'],
  Ginger: ['ginger root', '生姜', '薑', 'しょうが', '생강', 'gừng'],
  'Cooking oil': ['vegetable oil', 'canola oil', 'neutral oil', 'sunflower oil', '食用油'],
};

export type Ingredient = keyof typeof aliases;
const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const names = new Map<string, Ingredient>();
for (const key of Object.keys(aliases) as Ingredient[]) {
  for (const alias of [key, ...aliases[key]]) names.set(normalize(alias), key);
}
export function ingredient(name: string) {
  return names.get(normalize(name));
}

export function searchName(name: string, query: string): boolean {
  const needle = normalize(query);
  const key = ingredient(name);
  return (
    normalize(name).includes(needle) ||
    (!!key && [key, ...aliases[key]].some((alias) => normalize(alias).includes(needle)))
  );
}

type Need = { name: Ingredient; amount: number; unit: Unit; main: boolean };
const need = (name: Ingredient, count: number, unit: Unit, main = false): Need => ({
  name,
  amount: count * 1000,
  unit,
  main,
});
export type Recipe = {
  name: string;
  dish: 'rice' | 'greens' | 'soup' | 'eggs' | 'salad' | 'noodles' | 'tofu';
  minutes: number;
  servings: number;
  needs: Need[];
  steps: string[];
};

const oil = need('Cooking oil', 1, 'tbsp');
const sesame = need('Sesame oil', 1, 'tsp');
const soy = need('Soy sauce', 1, 'tbsp');
const onion = need('Scallions', 0.25, 'bunch');
const rice = need('Cooked rice', 2, 'cup', true);
const eggs = need('Eggs', 2, 'item', true);
const garlic = need('Garlic', 2, 'clove');
const tofu = need('Tofu', 1, 'block', true);
const greens = need('Bok choy', 1, 'bunch', true);
const kimchi = need('Kimchi', 0.5, 'cup', true);

export const recipes: Recipe[] = [
  {
    name: 'Kimchi fried rice',
    dish: 'rice',
    minutes: 15,
    servings: 2,
    needs: [rice, kimchi, onion, sesame, soy],
    steps: [
      'Chop the kimchi and slice the scallions, keeping whites and greens separate.',
      'Warm the sesame oil in a nonstick pan. Stir-fry the whites and kimchi until fragrant.',
      'Break up the rice in the pan. Stir in soy sauce and toss until hot throughout. Top with the scallion greens.',
    ],
  },
  {
    name: 'Garlic bok choy',
    dish: 'greens',
    minutes: 10,
    servings: 2,
    needs: [greens, garlic, sesame, soy],
    steps: [
      'Rinse and halve the bok choy. Slice the garlic thinly.',
      'Warm the sesame oil in a skillet and gently cook the garlic until fragrant.',
      'Add bok choy and soy sauce. Cover and steam until the stems are tender, then toss.',
    ],
  },
  {
    name: 'Egg fried rice',
    dish: 'rice',
    minutes: 15,
    servings: 2,
    needs: [rice, eggs, need('Peas', 100, 'g'), onion, oil, soy],
    steps: [
      'Beat the eggs and slice the scallions. Heat the oil in a large skillet.',
      'Scramble the eggs until set. Set aside and stir-fry the peas and scallion whites until cooked.',
      'Add the rice and soy sauce. Toss until hot throughout, then fold in eggs and scallion greens.',
    ],
  },
  {
    name: 'Scallion tofu bowl',
    dish: 'tofu',
    minutes: 20,
    servings: 2,
    needs: [tofu, rice, onion, soy, sesame],
    steps: [
      'Drain and cube the tofu. Slice scallions and separate whites from greens.',
      'Cook the tofu and scallion whites in sesame oil in a nonstick skillet. Turn the tofu to brown the edges.',
      'Toss with soy sauce. Divide the hot rice between bowls and finish with tofu and scallion greens.',
    ],
  },
  {
    name: 'Tomato & egg stir-fry',
    dish: 'eggs',
    minutes: 15,
    servings: 2,
    needs: [need('Tomatoes', 2, 'item', true), eggs, oil, soy],
    steps: [
      'Cut tomatoes into wedges and beat the eggs.',
      'Heat half the oil, scramble eggs until set and slide onto a plate.',
      'Add remaining oil and cook the tomatoes until juicy. Fold in eggs and soy sauce.',
    ],
  },
  {
    name: 'Miso tofu soup',
    dish: 'soup',
    minutes: 15,
    servings: 2,
    needs: [need('Tofu', 0.5, 'block', true), need('Miso', 2, 'tbsp', true), onion],
    steps: [
      'Cube tofu and slice scallions. Bring 3 cups of water to a simmer.',
      'Add tofu and gently simmer until hot. Turn off the heat.',
      'Dissolve miso in a ladle of the broth. Stir back into the pot and finish with scallions.',
    ],
  },
  {
    name: 'Kimchi udon',
    dish: 'noodles',
    minutes: 20,
    servings: 2,
    needs: [need('Udon', 2, 'pack', true), kimchi, soy, sesame, onion],
    steps: [
      'Cook udon according to the package and drain. Chop kimchi and scallions.',
      'Sauté kimchi in sesame oil, then toss in the udon and soy sauce.',
      'Stir until hot and scatter scallions on top.',
    ],
  },
  {
    name: 'Sesame cucumber salad',
    dish: 'salad',
    minutes: 10,
    servings: 2,
    needs: [
      need('Cucumber', 1, 'item', true),
      need('Rice vinegar', 1, 'tbsp'),
      sesame,
      soy,
      need('Garlic', 1, 'clove'),
    ],
    steps: [
      'Rinse and lightly crush the cucumber with a rolling pin. Cut into bite-sized pieces.',
      'Mix minced garlic, vinegar, sesame oil and soy sauce. Toss with cucumber just before serving.',
    ],
  },
  {
    name: 'Ginger cabbage & tofu',
    dish: 'tofu',
    minutes: 20,
    servings: 2,
    needs: [need('Green cabbage', 0.5, 'item', true), tofu, need('Ginger', 10, 'g'), oil, soy],
    steps: [
      'Slice the cabbage, grate ginger and cube the drained tofu.',
      'Heat oil in a wide pan and sear tofu on both sides.',
      'Toss in ginger, cabbage and soy sauce. Stir-fry until the cabbage softens.',
    ],
  },
  {
    name: 'Bok choy udon',
    dish: 'noodles',
    minutes: 15,
    servings: 2,
    needs: [greens, need('Udon', 2, 'pack', true), garlic, soy, sesame],
    steps: [
      'Cook udon according to the package. Drain and set aside.',
      'Sauté sliced garlic in sesame oil, add chopped bok choy and cook until tender.',
      'Add the noodles and soy sauce. Toss together until hot.',
    ],
  },
];

export function suggestedUnit(name: string) {
  const key = ingredient(name);
  if (!key) return;
  const units = new Set(recipes.flatMap((r) => r.needs.filter((n) => n.name === key).map((n) => n.unit)));
  if (units.size === 1 && !units.has('item')) return [...units][0];
}

export type RecipeLog = readonly Pick<Need, 'name' | 'amount' | 'unit'>[];
export type RecipeUse = { recipe: Recipe; need: Need; log?: RecipeLog };

// A manual deduction in another unit cannot be translated into a remaining recipe amount.
export function progress(need: Need, log: RecipeLog = []) {
  const totals = new Map<Unit, number>();
  for (const entry of log) {
    if (entry.name === need.name) totals.set(entry.unit, (totals.get(entry.unit) ?? 0) + entry.amount);
  }
  const remaining = Math.max(0, need.amount - (totals.get(need.unit) ?? 0));
  const uncertain = remaining > 0 && [...totals.keys()].some((unit) => unit !== need.unit);
  const logged = [...totals].map(([unit, amount]) => quantity(amount, unit)).join(' + ');
  const label = !logged
    ? ''
    : 'Logged ' +
      logged +
      ' · ' +
      (uncertain
        ? 'Check amount'
        : remaining
          ? quantity(remaining, need.unit) + ' left to log'
          : 'Requirement met');
  return { remaining, uncertain, label };
}

function matchNeed(need: Need, eligible: Batch[], today: string, log: RecipeLog) {
  const batches = eligible.filter((b) => ingredient(b.name) === need.name);
  const { remaining, uncertain, label } = progress(need, log);
  let short = remaining;
  let soon = false;
  for (const b of batches) {
    if (b.unit !== need.unit || !short) continue;
    const take = Math.min(short, b.amount);
    short -= take;
    if (group(b.date, today) === 'soon') soon = true;
  }
  const check = short > 0 && (uncertain || batches.some((b) => b.unit !== need.unit));
  const status = !remaining
    ? 'Logged'
    : !short
      ? 'On hand'
      : check
        ? 'Check amount'
        : !batches.length && !label
          ? 'Missing'
          : 'Short ' + quantity(short, need.unit);
  return { ...need, batches, short, soon, check, status, progress: label };
}

export function shortage(part: Match['parts'][number]) {
  if (part.check) return 'Check ' + part.name.toLowerCase();
  const count = part.short / 1000;
  if (part.unit === 'item') {
    const noun = {
      Eggs: 'egg',
      Tomatoes: 'tomato',
      Cucumber: 'cucumber',
      'Green cabbage': 'green cabbage',
    } as const;
    const name =
      count <= 1 && part.name in noun
        ? noun[part.name as keyof typeof noun]
        : part.name === 'Cucumber'
          ? 'cucumbers'
          : part.name.toLowerCase();
    return `Need ${count} ${name}`;
  }
  return 'Need ' + quantity(part.short, part.unit) + ' ' + part.name.toLowerCase();
}

export function readiness(match: Match) {
  if (match.ready) return 'Can make';
  const checks = match.gaps.filter((part) => part.check).length;
  const missing = match.gaps.length - checks;
  return [
    missing && missing + ' missing',
    checks && checks + (checks === 1 ? ' amount to check' : ' amounts to check'),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function recipeBatchIDs(matches: Match[]) {
  return new Set(matches.flatMap((m) => m.parts.flatMap((p) => p.batches.map((b) => b.id))));
}

// Inventory Use defaults to all. A recipe must never guess a conversion between units.
export function defaultUseAmount(batch: Batch, context?: RecipeUse): number | null {
  if (!context) return batch.amount;
  const { need } = context;
  const { remaining, uncertain } = progress(need, context.log);
  return batch.unit === need.unit && !uncertain && remaining > 0 ? Math.min(batch.amount, remaining) : null;
}

function eligibleBatches(stock: Batch[], today: string) {
  return activeStock(stock)
    .filter((b) => group(b.date, today) !== 'past' && b.amount > 0)
    .sort(byDate);
}

function match(recipe: Recipe, eligible: Batch[], today: string, log: RecipeLog = []) {
  const parts = recipe.needs.map((n) => matchNeed(n, eligible, today, log));
  const gaps = parts.filter((part) => part.short > 0);
  const soon = parts.filter((part) => part.soon);
  return { recipe, parts, gaps, soon, ready: gaps.length === 0, log };
}

// An open dish remains available even after the last main ingredient is used.
export function recipeDetails(recipe: Recipe, stock: Batch[], today: string, log?: RecipeLog) {
  return match(recipe, eligibleBatches(stock, today), today, log);
}

export function suggest(stock: Batch[], today: string, filter?: Ingredient) {
  const eligible = eligibleBatches(stock, today);
  return recipes
    .flatMap((recipe) => {
      if (filter && !recipe.needs.some((n) => n.name === filter)) return [];
      const result = match(recipe, eligible, today);
      return result.parts.some((part) => part.main && part.batches.length) ? [result] : [];
    })
    .sort(
      (a, b) =>
        Number(b.ready) - Number(a.ready) ||
        b.soon.length - a.soon.length ||
        a.gaps.length - b.gaps.length ||
        a.recipe.name.localeCompare(b.recipe.name, 'en'),
    );
}

export type Match = ReturnType<typeof match>;
