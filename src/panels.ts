import type { Batch, Place } from './domain/inventory';
import type { Recipe, RecipeLog, RecipeUse } from './domain/recipes';

export const tabNames = ['Today', 'Inventory', 'Cook'] as const;
export type Tab = (typeof tabNames)[number];

export function tabForKey(current: Tab, key: string): Tab | undefined {
  const index = tabNames.indexOf(current);
  if (key === 'ArrowLeft') return tabNames.at(index - 1);
  if (key === 'ArrowRight') return tabNames[(index + 1) % tabNames.length];
  if (key === 'Home') return tabNames[0];
  if (key === 'End') return tabNames.at(-1);
  if (key === ' ') return current;
  return undefined;
}

export type Panel =
  | { type: 'edit'; item?: Batch; place: Place; key: number }
  | { type: 'use'; item: Batch; context?: RecipeUse }
  | { type: 'recipe'; recipe: Recipe; log?: RecipeLog; focusID?: string }
  | { type: 'demo' };

// The same return path handles a confirmed amount, Cancel and the Android back button.
export function afterClose(panel?: Panel, saved = false): Extract<Panel, { type: 'recipe' }> | undefined {
  if (panel?.type === 'use' && panel.context) {
    return {
      type: 'recipe',
      recipe: panel.context.recipe,
      log: panel.context.log,
      focusID: saved ? 'undo-use' : 'use-' + panel.item.id,
    };
  }
  return undefined;
}

// Only advance progress after the inventory transaction succeeds.
export function afterUse(panel: Extract<Panel, { type: 'use' }>, amount: number) {
  const dish = afterClose(panel, true);
  if (!dish || !panel.context) return;
  const entry = { name: panel.context.need.name, unit: panel.item.unit, amount };
  return { ...dish, log: [...(dish.log ?? []), entry] };
}

export function afterUndo(dish: Extract<Panel, { type: 'recipe' }>, batchID: string) {
  return { ...dish, log: dish.log?.slice(0, -1), focusID: 'use-' + batchID };
}
