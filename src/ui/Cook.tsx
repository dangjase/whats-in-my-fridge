import type { ReactNode } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right';
import Check from 'lucide-react-native/icons/check';
import Clock3 from 'lucide-react-native/icons/clock-3';
import CookingPot from 'lucide-react-native/icons/cooking-pot';
import UsersRound from 'lucide-react-native/icons/users-round';
import { type Batch, quantity } from '../domain/inventory';
import { dateLabel } from '../domain/dates';
import { type Match, type RecipeUse, readiness, shortage } from '../domain/recipes';
import { Button, Close, Pill, Sheet, color, s } from './shared';
import { Dish } from './Art';

function summary(match: Match) {
  const parts = match.soon.length ? match.soon : match.parts.filter((part) => part.batches.length);
  const names = parts
    .slice(0, 2)
    .map((p) => (p.batches.find((b) => b.unit === p.unit) ?? p.batches[0]!).name.toLowerCase());
  return (match.soon.length ? 'Use soon · ' : 'With ') + names.join(' & ');
}

function gaps(match: Match) {
  return match.gaps.map(shortage).join(' · ');
}

function Meta({ match }: { match: Match }) {
  return (
    <View style={s.wrap}>
      <View style={s.row}>
        <Clock3 size={15} color={color.muted} />
        <Text style={s.detail}>~{match.recipe.minutes} min</Text>
      </View>
      <View style={s.row}>
        <UsersRound size={15} color={color.muted} />
        <Text style={s.detail}>Serves {match.recipe.servings}</Text>
      </View>
    </View>
  );
}

export function RecipeCard({ match, open, first }: { match: Match; open: () => void; first?: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 355;
  return (
    <Pressable
      nativeID={first ? 'first-recipe' : undefined}
      accessibilityRole="button"
      accessibilityLabel={[
        match.recipe.name,
        readiness(match),
        'About ' + match.recipe.minutes + ' minutes',
        'Serves ' + match.recipe.servings,
        summary(match),
        gaps(match),
        'View recipe',
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={open}
      style={({ pressed }) => [
        s.card,
        {
          padding: 14,
          gap: 8,
          borderColor: match.ready ? '#CEDFC9' : '#E9E3D6',
          backgroundColor: match.ready ? '#E5EFDB' : '#FFFCF5',
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <View style={[s.row, { gap: 0 }]}>
        <View style={{ flex: 1, gap: 8 }}>
          <View style={s.row}>
            {match.ready ? (
              <Check size={16} color={color.green} strokeWidth={3} />
            ) : (
              <CookingPot size={16} color={color.orange} />
            )}
            <Text style={[s.overline, { color: match.ready ? color.green : color.orange, flexShrink: 1 }]}>
              {readiness(match)}
            </Text>
          </View>
          <Text style={[s.heading, { fontSize: 22, letterSpacing: -0.7 }]}>{match.recipe.name}</Text>
          <Meta match={match} />
        </View>
        {width / fontScale >= 260 && (
          <Dish dish={match.recipe.dish} size={narrow ? 76 : Math.min(126, width * 0.27)} />
        )}
      </View>
      <View style={[s.divider, { backgroundColor: match.ready ? '#CADDC6' : color.line }]} />
      <View style={s.row}>
        <View style={[s.flex, { gap: 5 }]}>
          <Text style={[s.detail, { color: match.ready ? color.green : color.ink, fontWeight: '600' }]}>
            {summary(match)}
          </Text>
          {!match.ready && <Text style={[s.detail, { color: color.orange }]}>{gaps(match)}</Text>}
        </View>
        <ArrowUpRight size={20} color={match.ready ? color.green : color.orange} />
      </View>
    </Pressable>
  );
}

export function Cook({
  matches,
  filter,
  clear,
  open,
}: {
  matches: Match[];
  filter: string | null;
  clear: () => void;
  open: (m: Match) => void;
}) {
  return (
    <View style={{ gap: 16 }}>
      {filter !== null && (
        <View style={[s.row, s.card, { paddingLeft: 16, paddingRight: 4 }]}>
          <Text style={[s.label, s.flex]}>With {filter}</Text>
          <Close label="Clear ingredient filter" onPress={clear} />
        </View>
      )}
      {matches.length ? (
        <>
          <Text style={s.detail}>
            Complete matches first, then food to use soon. Past-date items are left out.
          </Text>
          {matches.map((m, i) => (
            <RecipeCard key={m.recipe.name} first={i === 0} match={m} open={() => open(m)} />
          ))}
        </>
      ) : (
        <View style={[s.center, { gap: 14, paddingVertical: 16 }]}>
          <Dish dish="noodles" size={165} />
          <Text accessibilityRole="header" style={s.heading}>
            No matching dishes yet
          </Text>
          <Text style={[s.body, { textAlign: 'center', color: color.muted }]}>
            {filter
              ? 'Try another ingredient or check all your matches.'
              : 'Add a main ingredient like tofu, eggs, cooked rice or bok choy. Past-date items stay out of recipes.'}
          </Text>
          {filter && <Button title="Show all recipes" onPress={clear} />}
        </View>
      )}
    </View>
  );
}

export function Details({
  match,
  focusID,
  close,
  today,
  use,
  notice,
  error,
  reload,
}: {
  match: Match;
  focusID?: string;
  close: () => void;
  today: string;
  use: (b: Batch, context: RecipeUse) => void;
  notice?: ReactNode;
  error: string;
  reload?: () => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  return (
    <Sheet title={match.recipe.name} close={close} error={error} reload={reload} focusID={focusID}>
      {notice}
      <View
        style={[
          s.row,
          { backgroundColor: match.ready ? '#E5EFDB' : '#FFF1D6', borderRadius: 18, padding: 12 },
        ]}
      >
        <View style={[s.flex, s.block]}>
          <Pill tone={match.ready ? 'green' : 'amber'}>{readiness(match)}</Pill>
          <Meta match={match} />
        </View>
        {width / fontScale >= 300 && (
          <Dish dish={match.recipe.dish} size={width / fontScale < 360 ? 82 : 108} />
        )}
      </View>
      {match.log.length > 0 && (
        <Text style={s.detail}>
          Includes amounts logged for this dish. Closing resets progress and keeps your stock changes.
        </Text>
      )}
      <Text accessibilityRole="header" style={s.heading}>
        Ingredients
      </Text>
      {match.parts.map((part) => (
        <View key={part.name} style={{ gap: 8 }}>
          <View style={s.wrap}>
            <Text style={[s.name, { flexGrow: 1, flexShrink: 1 }]}>
              {part.name} · {quantity(part.amount, part.unit)}
            </Text>
            <Pill tone={part.short ? 'amber' : 'green'}>{part.status}</Pill>
          </View>
          {!!part.progress && <Text style={s.label}>{part.progress}</Text>}
          {part.check && <Text style={s.detail}>Different units. Check the amount before cooking.</Text>}
          {part.batches.map((b) => (
            <View key={b.id} style={[width / fontScale < 265 ? s.block : s.row, { paddingLeft: 8 }]}>
              <Text style={[s.detail, width / fontScale >= 265 && s.flex]}>
                {b.name} · {quantity(b.amount, b.unit)} · {b.place} · {dateLabel(b.date, today)}
                {b.sample ? ' · Demo' : ''}
              </Text>
              <Button
                nativeID={'use-' + b.id}
                kind="light"
                title="Use"
                label={`Use ${b.name}, ${quantity(b.amount, b.unit)}, ${b.place}, ${dateLabel(b.date, today)}${b.sample ? ', demo item' : ''}`}
                onPress={() => use(b, { recipe: match.recipe, need: part, log: match.log })}
              />
            </View>
          ))}
          <View style={s.divider} />
        </View>
      ))}
      <Text accessibilityRole="header" style={s.heading}>
        Method
      </Text>
      {match.recipe.steps.map((step, index) => (
        <View key={index} style={[s.row, { alignItems: 'flex-start', gap: 12 }]}>
          <Pill>{index + 1}</Pill>
          <Text style={[s.body, s.flex]}>{step}</Text>
        </View>
      ))}
      <Text style={s.detail}>
        Times are estimates. Check your ingredients before cooking. Record what you used with Use above.
      </Text>
      <Button title="Done" onPress={close} />
    </Sheet>
  );
}
