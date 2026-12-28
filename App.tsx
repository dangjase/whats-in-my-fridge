import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import ChefHat from 'lucide-react-native/icons/chef-hat';
import Plus from 'lucide-react-native/icons/plus';
import Refrigerator from 'lucide-react-native/icons/refrigerator';
import Sprout from 'lucide-react-native/icons/sprout';
import Sun from 'lucide-react-native/icons/sun';
import { group, pickerDate, prettyDay, shiftDay } from './src/domain/dates';
import {
  type Batch,
  byDate,
  deduct,
  quantity,
  samples,
  saveBatch,
  undatedLeftovers,
} from './src/domain/inventory';
import {
  type Match,
  type RecipeUse,
  ingredient,
  recipeBatchIDs,
  recipeDetails,
  suggest,
} from './src/domain/recipes';
import { useKitchen, useToday } from './src/useKitchen';
import { type Panel, type Tab, afterClose, afterUndo, afterUse, tabForKey, tabNames } from './src/panels';
import { Cook, Details, RecipeCard } from './src/ui/Cook';
import { UseForm } from './src/ui/Forms';
import { Intake } from './src/ui/Intake';
import { Empty, type Filters, Inventory, Review, Rows, Soon, StorageSummary, all } from './src/ui/Stock';
import { Button, Close, ErrorText, ReloadPrompt, Sheet, color, s, webKeys } from './src/ui/shared';

const tabs = { Today: Sun, Inventory: Refrigerator, Cook: ChefHat };

function focusAfterChange(...ids: string[]) {
  if (Platform.OS !== 'web') return;
  requestAnimationFrame(() => {
    const target =
      ids.map((id) => document.getElementById(id)).find(Boolean) ??
      document.querySelector<HTMLElement>('[role="dialog"] [role="button"]') ??
      document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    target?.focus();
  });
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={[s.flex, { backgroundColor: color.paper }]}>
        <View style={{ width: '100%', maxWidth: 640, flex: 1, alignSelf: 'center' }}>
          <Kitchen />
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Kitchen() {
  const today = useToday();
  const kitchen = useKitchen();
  const { stock, busy, commit, error, notice, conflict } = kitchen;
  const [tab, setTab] = useState<Tab>('Today');
  const [panel, setPanel] = useState<Panel>();
  const [filters, setFilters] = useState<Filters>(all);
  const [food, setFood] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (busy) return;
    if (conflict) focusAfterChange('reload-kitchen');
    else if (error) focusAfterChange('retry-save', 'undo-use', 'load-demo');
  }, [busy, conflict, error]);
  useEffect(() => {
    if (Platform.OS !== 'web' || panel || !opener.current) return;
    const target = opener.current;
    opener.current = null;
    const frame = requestAnimationFrame(() => {
      if (target.isConnected && target !== document.body) target.focus();
      else document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [panel]);
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 260;

  if (!stock)
    return (
      <View style={[s.flex, s.center, { padding: 24, gap: 16 }]}>
        {error ? (
          <>
            <ErrorText message={error} />
            <Button nativeID="retry-save" title="Retry" onPress={kitchen.load} />
          </>
        ) : (
          <ActivityIndicator accessibilityLabel="Opening kitchen" color={color.green} />
        )}
      </View>
    );

  const sorted = [...stock].sort(byDate);
  const soon = sorted.filter((item) => group(item.date, today) === 'soon');
  const past = sorted.filter((item) => group(item.date, today) === 'past');
  const leftovers = undatedLeftovers(stock);
  const demo = stock.some((b) => b.sample);
  const matches = suggest(stock, today, food ? ingredient(food) : undefined);
  const top = matches[0];
  const date = pickerDate(today).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  const subtitle =
    tab === 'Today'
      ? date
      : tab === 'Cook'
        ? 'From your kitchen'
        : stock.length + (stock.length === 1 ? ' item' : ' items') + ' in your kitchen';

  function navigate(to: Tab, filters: Filters = all, ingredient: string | null = null) {
    Keyboard.dismiss();
    setTab(to);
    setFood(ingredient);
    setFilters(filters);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function show(next?: Panel) {
    if (busy) return;
    if (Platform.OS === 'web' && !panel && next && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement;
    }
    kitchen.clearError();
    setPanel(next);
  }
  const add = () =>
    show({
      type: 'edit',
      place: tab === 'Inventory' && filters.place !== 'All' ? filters.place : 'Fridge',
      key: 0,
    });
  const edit = (item: Batch) => show({ type: 'edit', item, place: item.place, key: 0 });
  const use = (item: Batch, context?: RecipeUse) => show({ type: 'use', item, context });
  const open = (m: Match) => show({ type: 'recipe', recipe: m.recipe });
  const close = () => show(afterClose(panel));
  const reload = conflict
    ? async () => {
        if (await kitchen.load()) {
          setPanel(undefined);
          navigate('Today');
          if (!panel) focusAfterChange('tab-Today');
        }
      }
    : undefined;
  const onFind = (b?: Batch) => {
    navigate('Cook', all, b?.name ?? null);
    focusAfterChange('first-recipe');
  };
  const actions = { today, edit, use, onFind, matches: recipeBatchIDs(matches) };
  const common = { today, close, busy, error, reload };
  const noItems = !stock.length;
  async function undo() {
    if (!notice?.previous) return;
    const { previous, recipe, batchID } = notice;
    if (!(await commit(previous, 'Change undone', { undoable: false, recipe }))) return;
    if (panel?.type === 'recipe' && recipe === panel.recipe.name && batchID) {
      const restored = afterUndo(panel, batchID);
      setPanel(restored);
      focusAfterChange(restored.focusID);
    } else {
      focusAfterChange('row-use-' + batchID, 'row-edit-' + batchID, 'first-recipe');
    }
  }
  const changeNotice = notice && (
    <View
      style={[
        stacked ? { gap: 4 } : s.row,
        { paddingLeft: 14, paddingRight: 6, backgroundColor: color.ink, borderRadius: panel ? 14 : 0 },
      ]}
    >
      <Text
        accessibilityLiveRegion="polite"
        accessibilityLabel={notice.message}
        numberOfLines={2}
        style={[s.body, !stacked && s.flex, { color: 'white', paddingVertical: 10 }]}
      >
        {notice.message}
      </Text>
      <View style={[s.row, { justifyContent: 'flex-end', paddingVertical: 6 }]}>
        {notice.previous && (
          <Button title="Undo" nativeID="undo-use" kind="light" disabled={busy} onPress={undo} />
        )}
        <View style={{ backgroundColor: color.mint, borderRadius: 24 }}>
          <Close
            label="Dismiss message"
            onPress={() => {
              kitchen.dismiss();
              if (panel) focusAfterChange('use-' + notice.batchID);
              else focusAfterChange('row-edit-' + notice.batchID, 'first-recipe');
            }}
          />
        </View>
      </View>
    </View>
  );
  const empty = (
    <Empty
      add={add}
      busy={busy}
      demo={async () => {
        if (await commit(samples(today), 'Demo kitchen loaded', { undoable: false })) {
          kitchen.dismiss();
          navigate('Today');
          focusAfterChange('first-recipe');
        }
      }}
    />
  );
  const dinner = top && (
    <View style={{ gap: 4 }}>
      <View style={s.row}>
        <Text accessibilityRole="header" style={[s.heading, s.flex]}>
          What to cook
        </Text>
        <Button kind="plain" title="All recipes" onPress={() => onFind()} />
      </View>
      <RecipeCard first match={top} open={() => open(top)} />
    </View>
  );

  return (
    <>
      <ScrollView
        ref={scroll}
        nativeID="kitchen-section"
        role={Platform.OS === 'web' ? 'tabpanel' : undefined}
        aria-labelledby={Platform.OS === 'web' ? 'tab-' + tab : undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: 14,
          paddingBottom: 28,
          gap: noItems || demo ? 12 : 16,
        }}
      >
        <View style={stacked ? s.block : s.row}>
          <View style={[!stacked && s.flex, { gap: 3 }]}>
            <Text accessibilityRole="header" style={s.title}>
              {tab}
            </Text>
            {!noItems && <Text style={s.detail}>{subtitle}</Text>}
          </View>
          {!noItems && (
            <Button
              title={width / fontScale < 340 ? 'Add' : 'Add item'}
              label="Add item"
              icon={Plus}
              onPress={add}
            />
          )}
        </View>
        {demo && (
          <View
            style={[
              stacked ? { paddingTop: 12 } : s.row,
              { backgroundColor: '#E9F0E1', borderRadius: 12, paddingHorizontal: 12 },
            ]}
          >
            <View style={[s.row, !stacked && s.flex]}>
              <Sprout size={18} color={color.green} />
              <Text style={[s.label, s.flex, { color: color.green }]}>Demo kitchen</Text>
            </View>
            <Button title="Clear demo" kind="plain" onPress={() => show({ type: 'demo' })} />
          </View>
        )}
        {noItems ? (
          empty
        ) : tab === 'Today' ? (
          <>
            {top?.ready && dinner}
            {soon.length > 0 && (
              <Soon soon={soon} {...actions} seeAll={() => navigate('Inventory', { ...all, date: 'soon' })} />
            )}
            {leftovers.length > 0 && (
              <View style={s.block}>
                <Text accessibilityRole="header" style={s.heading}>
                  Leftovers
                </Text>
                <Rows items={leftovers} {...actions} />
              </View>
            )}
            {!top?.ready && dinner}
            {past.length > 0 && (
              <Review past={past} review={() => navigate('Inventory', { ...all, date: 'past' })} />
            )}
            {!soon.length && (
              <View style={s.block}>
                <Text style={s.heading}>No reminders through {prettyDay(shiftDay(today, 3), today)}</Text>
                <Text style={s.body}>Add reminders in Inventory to see what to use soon.</Text>
              </View>
            )}
            <StorageSummary stock={stock} open={(filter) => navigate('Inventory', filter)} />
            {!top && (
              <Button
                kind="outline"
                icon={ChefHat}
                title="Find cooking ideas"
                onPress={() => navigate('Cook')}
              />
            )}
          </>
        ) : tab === 'Inventory' ? (
          <Inventory stock={sorted} filters={filters} update={setFilters} {...actions} />
        ) : (
          <Cook matches={matches} filter={food} clear={() => onFind()} open={open} />
        )}
      </ScrollView>
      {!panel && !!error && (
        <View style={{ padding: 12 }}>
          <ErrorText message={error} />
        </View>
      )}
      {!panel && reload && (
        <View style={{ padding: 16 }}>
          <ReloadPrompt reload={reload} />
        </View>
      )}
      {!panel && changeNotice}
      <View
        accessibilityRole="tablist"
        aria-label={Platform.OS === 'web' ? 'Kitchen sections' : undefined}
        style={{
          flexDirection: 'row',
          backgroundColor: color.white,
          paddingVertical: 6,
          borderTopColor: color.line,
          borderTopWidth: 1,
        }}
      >
        {tabNames.map((name) => {
          const Icon = tabs[name];
          const active = tab === name;
          const tint = active ? color.green : color.muted;
          return (
            <Pressable
              key={name}
              nativeID={'tab-' + name}
              accessibilityRole="tab"
              accessibilityLabel={name}
              accessibilityState={{ selected: active }}
              aria-selected={active}
              aria-controls={Platform.OS === 'web' ? 'kitchen-section' : undefined}
              tabIndex={Platform.OS === 'web' ? (active ? 0 : -1) : undefined}
              {...webKeys((event) => {
                const { altKey, ctrlKey, metaKey, key } = event.nativeEvent;
                if (altKey || ctrlKey || metaKey) return;
                const next = tabForKey(name, key);
                if (!next) return;
                event.preventDefault();
                if (next !== tab) navigate(next);
                document.getElementById('tab-' + next)?.focus();
              })}
              onPress={() => navigate(name)}
              style={({ pressed }) => [
                s.center,
                {
                  flex: stacked && name === 'Inventory' ? 1.55 : 1,
                  gap: 2,
                  minHeight: 60,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <View
                style={[
                  s.center,
                  {
                    borderRadius: 18,
                    width: 58,
                    height: 32,
                    backgroundColor: active ? color.mint : 'transparent',
                  },
                ]}
              >
                <Icon size={23} color={tint} strokeWidth={active ? 2.3 : 1.9} />
              </View>
              <Text
                style={{ fontSize: 13, fontWeight: active ? '700' : '500', textAlign: 'center', color: tint }}
              >
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {panel?.type === 'edit' && (
        <Intake
          key={panel.key}
          {...common}
          stock={stock}
          item={panel.item}
          receipt={panel.key > 0 ? notice?.message : undefined}
          initialPlace={panel.place}
          reloadList={kitchen.load}
          saveList={async (next, count, finish) => {
            const saved = await commit(next, 'Added ' + count + (count === 1 ? ' item' : ' items'), {
              undoable: !demo,
            });
            if (saved) {
              if (demo) navigate('Today');
              else if (tab === 'Inventory') setFilters(all);
              if (finish) setPanel(undefined);
            }
            return saved;
          }}
          onSave={async (b, again) => {
            const starting = demo && !b.sample;
            if (
              await commit(
                saveBatch(stock, b, today),
                starting && !again
                  ? 'Your kitchen is ready'
                  : panel.item
                    ? 'Changes saved'
                    : `Added ${b.name} to ${b.place}`,
                { undoable: !starting, batchID: b.id },
              )
            ) {
              if (starting) navigate('Today');
              else if (tab === 'Inventory') setFilters(all);
              setPanel(again ? { type: 'edit', key: panel.key + 1, place: b.place } : undefined);
            }
          }}
          onDiscard={async (item) => {
            if (
              await commit(
                stock.filter((b) => b.id !== item.id),
                'Batch discarded',
                { batchID: item.id },
              )
            )
              setPanel(undefined);
          }}
        />
      )}
      {panel?.type === 'use' && (
        <UseForm
          {...common}
          item={panel.item}
          context={panel.context}
          onUse={async (amount) => {
            const message = `Used ${quantity(amount, panel.item.unit)} of ${panel.item.name}`;
            if (
              await commit(deduct(stock, { [panel.item.id]: amount }), message, {
                recipe: panel.context?.recipe.name,
                batchID: panel.item.id,
              })
            )
              show(afterUse(panel, amount));
          }}
        />
      )}
      {panel?.type === 'recipe' && (
        <Details
          match={recipeDetails(panel.recipe, stock, today, panel.log)}
          focusID={panel.focusID}
          notice={notice?.recipe === panel.recipe.name ? changeNotice : undefined}
          error={error}
          reload={reload}
          close={close}
          today={today}
          use={use}
        />
      )}
      {panel?.type === 'demo' && (
        <Sheet
          title="Clear demo items?"
          close={close}
          error={error}
          reload={reload}
          footer={
            <>
              <Button
                nativeID="retry-save"
                title={error ? 'Retry' : 'Clear demo items'}
                disabled={busy}
                onPress={async () => {
                  if (
                    await commit(
                      stock.filter((b) => !b.sample),
                      'Demo items cleared',
                    )
                  ) {
                    setPanel(undefined);
                    navigate('Today');
                  }
                }}
              />
              <Button kind="plain" title="Cancel" onPress={close} />
            </>
          }
        >
          <Text style={s.body}>
            This removes the sample groceries, including edits to them. Items you added yourself will stay.
          </Text>
        </Sheet>
      )}
    </>
  );
}
