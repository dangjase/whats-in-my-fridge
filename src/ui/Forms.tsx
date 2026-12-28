import { useRef, useState } from 'react';
import { Keyboard, ScrollView, Text, View, type TextInput, useWindowDimensions } from 'react-native';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import Trash2 from 'lucide-react-native/icons/trash-2';
import ScanBarcode from 'lucide-react-native/icons/scan-barcode';
import Video from 'lucide-react-native/icons/video';
import KeyboardIcon from 'lucide-react-native/icons/keyboard';
import Camera from 'lucide-react-native/icons/camera';
import type { Draft, Method } from '../domain/intake';
import { dateLabel, group, prettyDay, shiftDay } from '../domain/dates';
import { type RecipeUse, defaultUseAmount, progress, suggestedUnit } from '../domain/recipes';
import {
  type Batch,
  type Place,
  type Unit,
  parseAmount,
  places,
  quantity,
  units,
  validate,
} from '../domain/inventory';
import { Button, Chip, Field, Sheet, Toggle, color, reminder, s } from './shared';
import { Evidence } from './Labels';
import { Calendar } from './Calendar';

function DateField({
  value,
  today,
  onChange,
  cooked = false,
  sample,
}: {
  value: string | null;
  today: string;
  onChange: (day: string | null) => void;
  cooked?: boolean;
  sample?: boolean;
}) {
  const label = cooked ? 'Cooked on' : 'Expiry or reminder';
  const other = shiftDay(today, cooked ? -1 : 1);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label} · Optional</Text>
      <View style={s.wrap}>
        <Chip context={label} label="No date" selected={value === null} onPress={() => onChange(null)} />
        <Chip context={label} label="Today" selected={value === today} onPress={() => onChange(today)} />
        <Chip
          context={label}
          label={cooked ? 'Yesterday' : 'Tomorrow'}
          selected={value === other}
          onPress={() => onChange(other)}
        />
      </View>
      <Calendar label={label} today={today} value={value} onChange={onChange} />
      {!cooked && (
        <Text style={s.detail}>
          {value ? (sample ? 'Demo reminder.' : 'Entered by you.') : 'Date unknown.'} {reminder}
        </Text>
      )}
    </View>
  );
}

type Common = { today: string; close: () => void; error: string; busy: boolean; reload?: () => void };

export function Editor({
  item,
  draft,
  review,
  capture,
  reference,
  receipt,
  stock,
  today,
  initialPlace,
  close,
  onSave,
  onDiscard,
  error,
  busy,
  reload,
}: Common & {
  item?: Batch;
  draft?: Draft;
  review?: boolean;
  capture?: (method: Method, draft: Draft, dirty: boolean) => void;
  reference?: React.ReactNode;
  receipt?: string;
  stock: Batch[];
  initialPlace: Place;
  onSave: (batch: Batch, again: boolean) => void;
  onDiscard?: (batch: Batch) => void;
}) {
  const foodInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const initial = item ?? draft?.batch;
  const [name, setName] = useState(initial?.name ?? '');
  const [amount, setAmount] = useState(draft?.rawAmount ?? String((item?.amount ?? 1000) / 1000));
  const [unit, setUnit] = useState<Unit>(initial?.unit ?? 'item');
  const [linked, setLinked] = useState(!!initial?.gtin);
  const [choose, setChoose] = useState(false);
  const [place, setPlace] = useState(initial?.place ?? initialPlace);
  const [date, setDate] = useState(initial?.date ?? null);
  const [cooked, setCooked] = useState(initial?.cookedOn ?? null);
  const [leftover, setLeftover] = useState(initial?.leftover ?? false);
  const [submitted, setSubmitted] = useState(false);
  const [discard, setDiscard] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const inputAction = {
    flexGrow: 1,
    flexBasis: width / fontScale < 275 ? undefined : 0,
    paddingHorizontal: 4,
    alignSelf: 'stretch' as const,
  };
  const stackAmount = width / fontScale < 280;
  const suggestion = !item && !choose && unit === 'item' ? suggestedUnit(name) : undefined;
  const starting = !item && stock.some((b) => b.sample);
  const recent = Array.from(new Set(stock.filter((b) => !b.sample).map((b) => b.name))).slice(0, 5);
  const [id] = useState(
    () => initial?.id ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
  );
  const batch: Batch = {
    id,
    ...(linked ? { gtin: draft?.code ?? initial?.gtin } : {}),
    sample: item?.sample ?? false,
    name: name.trim(),
    amount: parseAmount(amount) ?? 0,
    date,
    source: date ? 'user' : 'unknown',
    cookedOn: leftover ? cooked : null,
    leftover,
    unit,
    place,
  };
  const problem = validate(batch, today);
  function save(again: boolean) {
    setSubmitted(true);
    if (!problem) onSave(batch, again);
  }
  const dirty = !!(name || amount !== '1' || unit !== 'item' || place !== initialPlace || date || leftover);
  function start(method: Method) {
    Keyboard.dismiss();
    capture?.(method, { batch: { ...batch, name }, rawAmount: amount, selected: true }, dirty);
  }
  if (discard && item && onDiscard)
    return (
      <Sheet
        title="Discard this batch?"
        close={() => setDiscard(false)}
        error={error}
        reload={reload}
        footer={
          <>
            <Button
              kind="delete"
              nativeID="retry-save"
              title={error ? 'Retry discard' : 'Discard batch'}
              disabled={busy}
              onPress={() => onDiscard(item)}
            />
            <Button kind="plain" title="Cancel" onPress={() => setDiscard(false)} />
          </>
        }
      >
        <Text style={s.body}>
          {quantity(item.amount, item.unit)} of {item.name} will be removed from {item.place.toLowerCase()}.
          Other batches won’t change.
        </Text>
      </Sheet>
    );
  return (
    <Sheet
      title={item ? 'Edit item' : review ? 'Review food' : 'Add item'}
      focusID={item ? undefined : 'food-name'}
      close={close}
      error={submitted && problem ? problem : error}
      reload={reload}
      footer={
        <>
          <Button
            nativeID="retry-save"
            title={
              error
                ? 'Retry save'
                : item
                  ? 'Save changes'
                  : review
                    ? draft?.label && !initial?.amount
                      ? 'Include in list'
                      : 'Keep in list'
                    : starting
                      ? 'Start my kitchen'
                      : 'Save item'
            }
            disabled={busy}
            onPress={() => save(false)}
          />
          {!item && !review && (
            <Button
              kind="plain"
              title={starting ? 'Start & add another' : 'Save & add another'}
              disabled={busy}
              onPress={() => save(true)}
            />
          )}
        </>
      }
    >
      {capture && (
        <View style={{ gap: 8 }}>
          <View style={width / fontScale < 275 ? s.block : s.row}>
            <Button
              title="Scan barcode"
              disabled={busy}
              icon={ScanBarcode}
              kind="light"
              style={inputAction}
              onPress={() => start('scan')}
            />
            <Button
              title="Take photo"
              disabled={busy}
              icon={Camera}
              kind="light"
              style={inputAction}
              onPress={() => start('photo')}
            />
          </View>
          <View style={width / fontScale < 275 ? s.block : s.row}>
            <Button
              title="Video"
              disabled={busy}
              icon={Video}
              kind="light"
              style={inputAction}
              onPress={() => start('video')}
            />
            <Button
              title="Type manually"
              disabled={busy}
              icon={KeyboardIcon}
              kind="outline"
              style={inputAction}
              onPress={() => foodInput.current?.focus()}
            />
          </View>
        </View>
      )}
      {draft?.label ? <Evidence label={draft.label} /> : reference}
      {starting && !review && (
        <Text style={[s.body, { color: color.green }]}>
          Saving your first item will remove the demo groceries. Close to keep exploring the demo.
        </Text>
      )}
      <View style={{ gap: 6 }}>
        <Text style={s.label}>Food name</Text>
        {review && draft?.code && (
          <Text style={s.detail}>
            {initial?.name ? 'Check the name and amount on this package.' : 'Code read. What is it?'}
          </Text>
        )}
        {!item && !review && (
          <Text accessibilityLiveRegion="polite" style={[s.detail, receipt ? { color: color.green } : null]}>
            {receipt ?? 'A name is enough. Add details if you like.'}
          </Text>
        )}
        <Field
          ref={foodInput}
          nativeID="food-name"
          accessibilityLabel="Food name"
          placeholder="e.g. Bok choy or leftover rice"
          value={name}
          maxLength={80}
          autoFocus={!item}
          onChangeText={setName}
          returnKeyType="done"
        />
        {(draft?.code || item?.gtin) && (
          <Toggle
            checked={linked}
            label="Remember this code while in stock"
            onPress={() => setLinked(!linked)}
          />
        )}
        {!item && !name && recent.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.row}
          >
            <Text style={s.detail}>Recent</Text>
            {recent.map((value) => (
              <Chip key={value} selected={false} label={value} onPress={() => setName(value)} />
            ))}
          </ScrollView>
        )}
        {item?.sample && <Text style={s.detail}>Demo item · Removed when you clear the demo.</Text>}
      </View>
      <View style={{ gap: 6 }}>
        <Text style={s.label}>Amount and unit</Text>
        {draft?.label && (
          <Text style={s.detail}>Enter the amount you have. Only the name was suggested.</Text>
        )}
        <View style={stackAmount ? s.block : s.row}>
          <Field
            accessibilityLabel="Amount"
            keyboardType="decimal-pad"
            selectTextOnFocus
            style={stackAmount ? undefined : s.flex}
            value={amount}
            onChangeText={setAmount}
          />
          <Button
            kind="outline"
            style={{ flex: stackAmount ? undefined : 1, minWidth: 112, minHeight: 52 }}
            title={unit}
            label={'Choose unit, ' + unit}
            icon={ChevronDown}
            onPress={() => {
              Keyboard.dismiss();
              setChoose(!choose);
            }}
          />
        </View>
        {suggestion && (
          <Button
            kind="light"
            title={'Use ' + suggestion + ' for recipe matching'}
            onPress={() => setUnit(suggestion)}
          />
        )}
        {choose && (
          <View style={s.wrap}>
            {units.map((u) => (
              <Chip
                key={u}
                label={u}
                selected={unit === u}
                onPress={() => {
                  setUnit(u);
                  setChoose(false);
                }}
              />
            ))}
          </View>
        )}
        <Toggle
          label="This is a leftover"
          checked={leftover}
          onPress={() => {
            if (!leftover && unit === 'item') setUnit('portion');
            if (leftover && unit === 'portion') setUnit('item');
            setLeftover(!leftover);
          }}
        />
      </View>
      <View style={{ gap: 4 }}>
        <Text style={s.label}>Stored in</Text>
        <View style={s.wrap}>
          {places.map((p) => (
            <Chip key={p} label={p} selected={place === p} onPress={() => setPlace(p)} />
          ))}
        </View>
      </View>
      {leftover && <DateField cooked today={today} value={cooked} onChange={setCooked} />}
      <DateField today={today} value={date} onChange={setDate} sample={item?.sample} />
      {item && <Button title="Discard" icon={Trash2} kind="danger" onPress={() => setDiscard(true)} />}
    </Sheet>
  );
}

export function UseForm({
  item,
  context,
  today,
  close,
  onUse,
  error,
  busy,
  reload,
}: Common & {
  item: Batch;
  context?: RecipeUse;
  onUse: (amount: number) => void;
}) {
  const initial = defaultUseAmount(item, context);
  const logged = context && progress(context.need, context.log);
  const [amount, setAmount] = useState(initial === null ? '' : String(initial / 1000));
  const used = parseAmount(amount);
  const valid = used !== null && used <= item.amount;
  const past = group(item.date, today) === 'past';
  return (
    <Sheet
      title="Use item"
      close={close}
      error={error}
      reload={reload}
      footer={
        <Button
          nativeID="retry-save"
          disabled={!valid || busy}
          title={error ? 'Retry' : used === item.amount ? 'Use all' : 'Confirm amount'}
          onPress={() => {
            if (valid) onUse(used);
          }}
        />
      }
    >
      <View style={{ gap: 4 }}>
        <Text style={s.heading}>{item.name}</Text>
        <Text style={s.body}>
          {quantity(item.amount, item.unit)} · {item.place} · {dateLabel(item.date, today)}
        </Text>
        {item.cookedOn && <Text style={s.detail}>Cooked {prettyDay(item.cookedOn)}</Text>}
        {item.sample && <Text style={s.detail}>Demo item</Text>}
        {past && <Text style={[s.detail, { color: color.brick }]}>{reminder}</Text>}
      </View>
      {context && logged && (
        <View style={{ gap: 4 }}>
          <Text style={[s.body, { color: color.green }]}>
            {context.recipe.name} calls for {quantity(context.need.amount, context.need.unit)}.
          </Text>
          {!!logged.label && <Text style={s.label}>{logged.label}</Text>}
          {initial === null && (
            <Text style={s.detail}>
              {logged.remaining === 0
                ? 'Enter an amount only if you used extra.'
                : 'Different units. Enter how much you used from this batch.'}
            </Text>
          )}
        </View>
      )}
      <View style={{ gap: 6 }}>
        <Text style={s.label}>Amount used ({item.unit})</Text>
        <View style={s.row}>
          <Field
            style={s.flex}
            accessibilityLabel={'Amount used in ' + item.unit}
            keyboardType="decimal-pad"
            selectTextOnFocus
            value={amount}
            placeholder="Enter amount"
            onChangeText={setAmount}
          />
          <Button kind="light" title="All" onPress={() => setAmount(String(item.amount / 1000))} />
        </View>
        <Text
          accessibilityLiveRegion="polite"
          style={[s.body, { color: valid ? color.green : !amount ? color.muted : color.brick }]}
        >
          {valid
            ? item.amount === used
              ? 'None left in this batch'
              : quantity(item.amount - used, item.unit) + ' left'
            : !amount
              ? quantity(item.amount, item.unit) + ' available'
              : 'Enter a positive amount up to ' + item.amount / 1000 + ' with at most 3 decimal places.'}
        </Text>
      </View>
    </Sheet>
  );
}
