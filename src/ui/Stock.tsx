import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import ArrowRight from 'lucide-react-native/icons/arrow-right';
import CalendarClock from 'lucide-react-native/icons/calendar-clock';
import CircleAlert from 'lucide-react-native/icons/circle-alert';
import Search from 'lucide-react-native/icons/search';
import Sprout from 'lucide-react-native/icons/sprout';
import Plus from 'lucide-react-native/icons/plus';
import Pencil from 'lucide-react-native/icons/pencil';
import Snowflake from 'lucide-react-native/icons/snowflake';
import Refrigerator from 'lucide-react-native/icons/refrigerator';
import Package from 'lucide-react-native/icons/package';
import { type Batch, type Place, places, quantity } from '../domain/inventory';
import { type Group, group, dateLabel, prettyDay, shiftDay } from '../domain/dates';
import { type Ingredient, ingredient, searchName } from '../domain/recipes';
import { Button, Chip, Close, Field, Pill, color, reminder, s } from './shared';
import { Kitchen } from './Art';

const symbols: Partial<Record<Ingredient, string>> = {
  'Cooked rice': '🍚',
  'Bok choy': '🥬',
  Scallions: '🌱',
  Tofu: '◻️',
  Eggs: '🥚',
  Garlic: '🧄',
  Peas: '🫛',
  Tomatoes: '🍅',
  Udon: '🍜',
  'Soy sauce': '🍶',
  Kimchi: '🌶️',
  Cucumber: '🥒',
  'Green cabbage': '🥬',
  Ginger: '🫚',
  'Sesame oil': '🫗',
  'Cooking oil': '🫗',
  Miso: '🥣',
};
function symbol(b: Batch) {
  const key = ingredient(b.name);
  if (key && symbols[key]) return symbols[key];
  if (b.leftover) return '🍱';
  if (/milk|奶/i.test(b.name)) return '🥛';
  if (/apple|苹果/i.test(b.name)) return '🍎';
  if (/chicken/i.test(b.name)) return '🍗';
  if (/banana/i.test(b.name)) return '🍌';
  if (/rice/i.test(b.name)) return '🌾';
  if (/bread/i.test(b.name)) return '🍞';
  if (/carrot/i.test(b.name)) return '🥕';
  if (/mushroom/i.test(b.name)) return '🍄';
  return '🥡';
}

export function Empty({ add, demo, busy }: { add: () => void; demo: () => void; busy: boolean }) {
  const { height } = useWindowDimensions();
  return (
    <View style={[s.center, { gap: height < 660 ? 12 : 18 }]}>
      <View style={{ width: '100%', height: Math.min(255, Math.max(98, height - 425)) }}>
        <Kitchen />
      </View>
      <View style={{ gap: 6, maxWidth: 345 }}>
        <Text accessibilityRole="header" style={[s.title, { fontSize: 26, textAlign: 'center' }]}>
          Stock your kitchen
        </Text>
        <Text style={[s.body, { color: color.muted, textAlign: 'center' }]}>
          Track groceries and leftovers. See what to use soon and what to cook.
        </Text>
      </View>
      <View style={{ width: '100%', maxWidth: 340, gap: 8 }}>
        <Button title="Add your first item" icon={Plus} onPress={add} style={{ minHeight: 54 }} />
        <Button
          nativeID="load-demo"
          title="Try a demo kitchen"
          icon={Sprout}
          kind="outline"
          onPress={demo}
          disabled={busy}
          style={{ minHeight: 54 }}
        />
      </View>
      <Text style={[s.detail, { textAlign: 'center' }]}>Saved on this device · No account</Text>
    </View>
  );
}

export type RowActions = {
  today: string;
  edit: (batch: Batch) => void;
  use: (batch: Batch) => void;
  matches: ReadonlySet<string>;
  onFind: (batch: Batch) => void;
};
function Row({
  item,
  today,
  edit,
  use,
  full,
  matches,
  onFind,
}: RowActions & { item: Batch; full?: boolean }) {
  const { fontScale, width } = useWindowDimensions();
  const big = width / fontScale < 335;
  const status = group(item.date, today);
  const past = status === 'past';
  const recipes = !past && matches.has(item.id);
  const date = dateLabel(item.date, today);
  const amount = quantity(item.amount, item.unit);
  const name = [
    item.name,
    item.leftover && 'leftover',
    amount,
    item.place,
    date,
    status === 'soon' && item.date && prettyDay(item.date),
    item.cookedOn && 'cooked ' + prettyDay(item.cookedOn),
    item.sample && 'demo item',
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <View style={[!big && s.row, { paddingHorizontal: 12, paddingVertical: 10, gap: 8 }]}>
      <Pressable
        nativeID={'row-edit-' + item.id}
        accessibilityRole="button"
        accessibilityLabel={(past ? 'Review ' : 'Edit ') + name}
        accessibilityHint="Edit, move or discard this batch"
        onPress={() => edit(item)}
        style={({ pressed }) => [
          s.row,
          !big && s.flex,
          { minHeight: 78, gap: 10, opacity: pressed ? 0.6 : 1 },
        ]}
      >
        {!big && (
          <View
            style={[
              s.center,
              {
                backgroundColor: item.leftover ? '#FFF0D8' : '#EFF3E8',
                borderRadius: 16,
                width: 46,
                height: 46,
              },
            ]}
          >
            <Text allowFontScaling={false} style={{ fontSize: 27 }}>
              {symbol(item)}
            </Text>
          </View>
        )}
        <View style={[s.flex, { gap: 4 }]}>
          <View style={[s.row, { gap: 6 }]}>
            <Text style={[s.name, { flexShrink: 1 }]}>{item.name}</Text>
            {!past && <Pencil size={14} color={color.muted} />}
          </View>
          <Text style={s.detail}>
            {amount} · {item.place}
            {item.leftover ? ' · Leftover' : ''}
          </Text>
          <View style={[s.wrap, { gap: 6 }]}>
            {status === 'soon' || status === 'past' ? (
              <Pill tone={status === 'past' ? 'red' : 'amber'}>{date}</Pill>
            ) : (
              <Text style={s.detail}>{date}</Text>
            )}
            {full && status === 'soon' && item.date && (
              <Text style={s.detail}>{prettyDay(item.date, today)}</Text>
            )}
            {item.cookedOn && <Text style={s.detail}>Cooked {prettyDay(item.cookedOn, today)}</Text>}
            {full && item.sample && <Text style={s.detail}>Demo</Text>}
          </View>
        </View>
        {past && <Text style={[s.label, { color: color.brick }]}>Review</Text>}
      </Pressable>
      {!past && (
        <View style={[big && width / fontScale >= 240 && s.row, { gap: 6 }]}>
          {recipes && (
            <Button
              kind="light"
              label={'Recipes for ' + name}
              title="Recipes"
              style={{ paddingHorizontal: 12, flexGrow: big ? 1 : 0 }}
              onPress={() => onFind(item)}
            />
          )}
          <Button
            nativeID={'row-use-' + item.id}
            kind={recipes ? 'outline' : 'light'}
            label={'Use ' + name}
            title="Use"
            style={{ flexGrow: big ? 1 : 0 }}
            onPress={() => use(item)}
          />
        </View>
      )}
    </View>
  );
}

export function Rows({ items, full, ...actions }: RowActions & { items: Batch[]; full?: boolean }) {
  return (
    <View style={s.card}>
      {items.map((item, index) => (
        <View key={item.id}>
          {index > 0 && <View style={[s.divider, { marginHorizontal: 14 }]} />}
          <Row item={item} {...actions} full={full} />
        </View>
      ))}
    </View>
  );
}

export function Soon({ soon, seeAll, ...actions }: RowActions & { soon: Batch[]; seeAll: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 260;
  return (
    <View style={s.block}>
      <View style={stacked ? {} : s.row}>
        <View style={[!stacked && s.flex, { gap: 3 }]}>
          <View style={s.row}>
            <CalendarClock size={21} color={color.orange} />
            <Text accessibilityRole="header" style={[s.heading, { flexShrink: 1 }]}>
              Use soon
            </Text>
            <Pill tone="amber" style={{ alignSelf: 'center' }}>
              {soon.length}
            </Pill>
          </View>
          <Text style={s.detail}>Today through {prettyDay(shiftDay(actions.today, 3), actions.today)}</Text>
        </View>
        <Button kind="plain" title="See all" label="See all use soon items" onPress={seeAll} />
      </View>
      <Rows items={soon.slice(0, 3)} {...actions} />
    </View>
  );
}

export function Review({ past, review }: { past: Batch[]; review: () => void }) {
  return (
    <View style={[s.card, { padding: 16, gap: 4, backgroundColor: '#FFF3EB', borderColor: '#F4DED3' }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={'Review ' + past.length + ' past date'}
        onPress={review}
        style={[s.row, { minHeight: 48 }]}
      >
        <CircleAlert color={color.brick} size={21} />
        <Text style={[s.name, s.flex, { color: color.brick }]}>Past date ({past.length})</Text>
        <Text style={[s.label, { color: color.brick }]}>Review</Text>
        <ArrowRight color={color.brick} size={17} />
      </Pressable>
      <Text style={[s.body, { fontWeight: '500' }]}>
        {past
          .slice(0, 3)
          .map((b) => b.name)
          .join(', ')}
        {past.length > 3 ? ' and more' : ''}
      </Text>
      <Text style={s.detail}>{reminder}</Text>
    </View>
  );
}

export type Filters = { query: string; place: Place | 'All'; date?: Group };
export const all: Filters = { query: '', place: 'All' };
const filterLabels = { soon: 'Use soon', past: 'Past date', unknown: 'No date', later: 'Later' };

const placeIcons = { Fridge: Refrigerator, Freezer: Snowflake, Pantry: Package };

export function StorageSummary({ stock, open }: { stock: Batch[]; open: (filter: Filters) => void }) {
  const undated = stock.filter((b) => !b.date).length;
  return (
    <View style={s.block}>
      <Text accessibilityRole="header" style={s.heading}>
        In your kitchen
      </Text>
      <View style={[s.card, { paddingHorizontal: 16, paddingVertical: 4 }]}>
        {places.map((place, index) => {
          const Icon = placeIcons[place];
          const count = stock.filter((b) => b.place === place).length;
          return (
            <View key={place}>
              {index > 0 && <View style={s.divider} />}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${place}, ${count} ${count === 1 ? 'item' : 'items'}`}
                onPress={() => open({ ...all, place })}
                style={({ pressed }) => [s.row, { minHeight: 56, gap: 12, opacity: pressed ? 0.6 : 1 }]}
              >
                <Icon color={color.green} size={20} />
                <Text style={[s.name, s.flex]}>{place}</Text>
                <Text style={s.body}>{count}</Text>
                <ArrowRight color={color.green} size={18} />
              </Pressable>
            </View>
          );
        })}
        {undated > 0 && (
          <>
            <View style={s.divider} />
            <Button
              title={`${undated} ${undated === 1 ? 'item' : 'items'} with no date`}
              kind="plain"
              onPress={() => open({ ...all, date: 'unknown' })}
            />
          </>
        )}
      </View>
    </View>
  );
}

export function Inventory({
  stock,
  filters,
  update,
  ...actions
}: RowActions & {
  stock: Batch[];
  filters: Filters;
  update: (filters: Filters) => void;
}) {
  const { query, place, date } = filters;
  const shown = stock.filter(
    (item) =>
      (place === 'All' || item.place === place) &&
      searchName(item.name, query) &&
      (!date || group(item.date, actions.today) === date),
  );
  return (
    <View style={{ gap: 14 }}>
      <View style={[s.row, s.card, { paddingLeft: 14, borderColor: '#C6D2C5', borderRadius: 14 }]}>
        <Search size={20} color={color.muted} />
        <Field
          style={{ flex: 1, borderWidth: 0, paddingHorizontal: 2 }}
          accessibilityLabel="Search inventory"
          placeholder="Search your kitchen"
          autoCorrect={false}
          returnKeyType="search"
          value={query}
          onChangeText={(query) => update({ ...filters, query })}
        />
        {!!query && <Close label="Clear search" onPress={() => update({ ...filters, query: '' })} />}
      </View>
      <View style={[s.wrap, { gap: 6 }]}>
        {(['All', ...places] as const).map((p) => (
          <Chip key={p} label={p} selected={p === place} onPress={() => update({ ...filters, place: p })} />
        ))}
      </View>
      <View style={[s.wrap, { gap: 4 }]}>
        <Text style={[s.label, { marginRight: 8 }]}>
          {shown.length} {shown.length === 1 ? 'item' : 'items'}
        </Text>
        {date && (
          <View style={[s.row, { borderRadius: 12, backgroundColor: color.mint, paddingLeft: 12 }]}>
            <Text style={s.label}>{filterLabels[date]}</Text>
            <Close label="Clear date filter" onPress={() => update({ ...filters, date: undefined })} />
          </View>
        )}
        {!date && <Text style={s.detail}>Earliest dates first</Text>}
      </View>
      {date === 'past' && <Text style={s.body}>{reminder}</Text>}
      {shown.length > 0 ? (
        <>
          <Rows full items={shown} {...actions} />
          <Text style={[s.detail, { textAlign: 'center' }]}>Tap an item to edit, move or discard it.</Text>
        </>
      ) : (
        <View style={[s.center, { gap: 10, paddingVertical: 24 }]}>
          <Text style={s.heading}>No matching items</Text>
          <Button kind="outline" title="Clear filters" onPress={() => update(all)} />
        </View>
      )}
    </View>
  );
}
