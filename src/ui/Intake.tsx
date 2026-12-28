import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Image, Platform, Text, View, useWindowDimensions } from 'react-native';
import { Image as FrameImage } from 'expo-image';
import { labelDraft } from '../domain/labels';
import { labelPilot } from './labelReader';
import { Evidence, ReadingSheet } from './Labels';
import { clockTime } from '../capture/video';
import { LoadSection, SectionControls, TimePicker, type VideoReference } from './VideoSections';
import { VideoInput } from './VideoInput';
import type { Stills } from './videoFrames';
import { videoDrafts } from '../domain/videoReview';
import Plus from 'lucide-react-native/icons/plus';
import ScanBarcode from 'lucide-react-native/icons/scan-barcode';
import { dateLabel } from '../domain/dates';
import { type Batch, quantity, validate } from '../domain/inventory';
import {
  type Draft,
  type Method,
  type Product,
  blankFood,
  localNames,
  prepareIntake,
  sameFood,
} from '../domain/intake';
import { CaptureInput } from './CaptureInput';
import { releasePhoto } from './Lens';
import { Editor } from './Forms';
import { Button, ErrorText, Sheet, Toggle, color, s } from './shared';

type Props = ComponentProps<typeof Editor> & {
  saveList: (stock: Batch[], count: number, finish: boolean) => Promise<boolean>;
  reloadList: () => Promise<boolean>;
};
type Page = 'manual' | Method | 'review' | 'discard' | 'food' | 'reading' | 'jump' | 'loading';

function draftId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function StillsViewer({
  frames,
  busy,
  index,
  setIndex,
  section,
}: {
  section?: Stills['section'];
  frames: Stills['frames'];
  busy: boolean;
  index: number;
  setIndex: (index: number) => void;
}) {
  const frame = frames[index]!;
  const { width, fontScale, height } = useWindowDimensions();
  const narrow = width / fontScale < 320;
  const [failed, setFailed] = useState(false);
  function move(next: number) {
    setFailed(false);
    setIndex(next);
    // When a boundary disables the focused button, leave focus on the way back.
    if (Platform.OS === 'web' && (next === 0 || next === frames.length - 1))
      requestAnimationFrame(() =>
        document.getElementById(next === 0 ? 'next-image' : 'previous-image')?.focus(),
      );
  }
  return (
    <View style={s.block}>
      <FrameImage
        onError={() => setFailed(true)}
        source={frame.source}
        accessible
        accessibilityLabel={'Shelf image ' + (index + 1) + ' of ' + frames.length}
        cachePolicy="none"
        contentFit="contain"
        style={{
          height: height < 610 && section && section.count > 1 ? 132 : 170,
          width: '100%',
          backgroundColor: color.ink,
          borderRadius: 14,
        }}
      />
      {failed && <ErrorText message="Couldn’t display this still. Try another image or replace the video." />}
      {(frames.length > 1 || (section && section.count > 1)) && (
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Button
            title={narrow || (section && section.count > 1) ? '‹' : 'Previous'}
            nativeID="previous-image"
            label="Previous image"
            kind="light"
            disabled={busy || index === 0}
            onPress={() => move(index - 1)}
          />
          <Text accessibilityLiveRegion="polite" style={[s.label, { flexShrink: 1 }]}>
            {section && section.count > 1 ? clockTime(frame.timeMs) + ' · ' : ''}
            {index + 1} / {frames.length}
          </Text>
          <Button
            title={narrow || (section && section.count > 1) ? '›' : 'Next'}
            nativeID="next-image"
            label="Next image"
            kind="light"
            disabled={busy || index === frames.length - 1}
            onPress={() => move(index + 1)}
          />
        </View>
      )}
      {!labelPilot && <Text style={s.detail}>AI recognition unavailable · Enter foods by hand.</Text>}
    </View>
  );
}

export function Intake({ saveList, reloadList, ...props }: Props) {
  const { stock, initialPlace, today, busy, error, close, reload } = props;
  const [page, setPage] = useState<Page>('manual');
  const [manual, setManual] = useState<Draft>();
  const [rows, setRows] = useState<Draft[]>([]);
  const [editing, setEditing] = useState<Draft>();
  const [focused, setFocused] = useState<string>();
  const [uri, setUri] = useState('');
  const [stills, setStills] = useState<Stills>();
  const [clip, setClip] = useState<VideoReference>();
  const [target, setTarget] = useState(0);
  useEffect(() => () => clip?.dispose(), [clip]);
  function load(index: number) {
    setTarget(index);
    setPage('loading');
  }
  const [frameIndex, setFrameIndex] = useState(0);
  const [readFrames, setReadFrames] = useState<number[]>([]);
  const [mediaNumber, setMediaNumber] = useState(0);
  const currentImage = stills ? stills.frames[frameIndex]?.source : uri;
  const timeMs = stills?.frames[frameIndex]?.timeMs ?? 0;
  const alreadyRead = readFrames.includes(timeMs);
  function newReference(fallback: string) {
    setStarted(true);
    setMediaNumber((n) => n + 1);
    setReadFrames([]);
    setMessage('');
    setWarning('');
    setFocused(labelPilot ? 'read-labels' : fallback);
    setPage('review');
  }
  useEffect(
    () => () => {
      stills?.frames.forEach((f) => f.release());
    },
    [stills],
  );
  const [warning, setWarning] = useState('');
  const [message, setMessage] = useState('');
  function report(text: string) {
    setMessage(text);
    if (Platform.OS === 'web')
      requestAnimationFrame(() => {
        const receipt = document.getElementById('list-receipt');
        if (receipt) {
          receipt.tabIndex = -1;
          receipt.focus();
          receipt.scrollIntoView({ block: 'nearest' });
        }
      });
  }
  const [started, setStarted] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const stack = width / fontScale < 355;
  const owned = useRef('');
  useEffect(
    () => () => {
      if (owned.current) releasePhoto(owned.current);
    },
    [],
  );
  const demo = stock.some((b) => b.sample);
  const count = rows.filter((row) => row.selected).length;
  const total = count + ' ' + (count === 1 ? 'item' : 'items');

  function review(id?: string) {
    setFocused(id ? 'review-' + id : 'add-food');
    setPage('review');
  }
  function edit(draft: Draft) {
    setEditing(draft);
    setPage('food');
  }
  function newFood(product?: Product) {
    edit(blankFood(draftId(), initialPlace, product));
  }
  function back() {
    if (started) review();
    else setPage('manual');
  }
  function replacePhoto(next: string) {
    if (owned.current) releasePhoto(owned.current);
    owned.current = next;
    setUri(next);
  }
  function exit() {
    if (busy) return;
    if (rows.length || uri || stills) setPage('discard');
    else close();
  }
  async function confirm() {
    if (!count || busy) return;
    const invalid = rows.find((r) => r.selected && validate(r.batch, today));
    if (invalid) {
      edit(invalid);
      return;
    }
    let inventory: Batch[];
    try {
      inventory = prepareIntake(stock, rows, today);
    } catch {
      setWarning('Check the food names and amounts. Each batch needs a separate entry.');
      return;
    }
    const remaining = rows.filter((r) => !r.selected);
    if (await saveList(inventory, count, !remaining.length)) {
      if (remaining.length) {
        setRows(remaining);
        report('Added ' + total + '. Unchecked foods are still here.');
      }
    }
  }

  if (props.item) return <Editor {...props} />;
  if (page === 'manual')
    return (
      <Editor
        {...props}
        draft={manual}
        capture={(method, draft, dirty) => {
          setManual(draft);
          setRows(dirty ? [{ ...draft, batch: { ...draft.batch, name: draft.batch.name.trim() } }] : []);
          setPage(method);
        }}
      />
    );

  if (page === 'video')
    return (
      <VideoInput
        cancel={back}
        manual={() => (started ? newFood() : setPage('manual'))}
        done={(sample, reference) => {
          setClip(reference);
          setFrameIndex(0);
          setStills(sample);
          setRows((current) => [...current, ...videoDrafts(sample.result, initialPlace, draftId)]);
          newReference('add-food');
          if (reference) setFocused('jump-time');
        }}
      />
    );

  if (page === 'scan' || page === 'photo')
    return (
      <CaptureInput
        method={page}
        names={localNames(stock)}
        cancel={back}
        manual={() => (started ? newFood() : setPage('manual'))}
        product={(result) => {
          setStarted(true);
          newFood(result);
        }}
        photo={(next) => {
          replacePhoto(next);
          newReference('retake');
        }}
      />
    );

  function returnToSection(next?: Stills, problem = '') {
    if (next) {
      setFrameIndex(0);
      setStills(next);
      setMessage('');
    }
    setWarning(problem);
    setFocused('jump-time');
    setPage('review');
  }
  if (page === 'jump' && stills?.section) {
    return <TimePicker section={stills.section} close={() => returnToSection()} load={load} />;
  }
  if (page === 'loading' && clip) {
    return <LoadSection key={target} clip={clip} index={target} finish={returnToSection} />;
  }

  if (page === 'reading' && labelPilot && typeof currentImage === 'string') {
    const source = stills
      ? 'Clip ' + mediaNumber + ' · ' + (clip ? clockTime(timeMs) : 'Still ' + (frameIndex + 1))
      : 'Photo ' + mediaNumber;
    return (
      <ReadingSheet
        source={currentImage}
        cancel={() => {
          setFocused('read-labels');
          setPage('review');
        }}
        done={(result) => {
          setPage('review');
          setFocused('read-labels');
          if (!result) {
            setWarning('Couldn’t read labels on this Mac. Try again or add a food by hand.');
            return;
          }
          if (!result.matches.length) {
            setWarning(
              result.context
                ? 'This looks like serving or ingredient text. Choose a front label or add a food by hand.'
                : 'No familiar food labels found. Try a clearer view or add a food by hand.',
            );
            return;
          }
          const suggestions = result.matches.map((match, i) =>
            labelDraft(match, source, result.crops[i]!, draftId(), initialPlace),
          );
          setRows((current) => [...suggestions, ...current]);
          setReadFrames((previous) => [...previous, timeMs]);
          setFocused('list-receipt');
          setMessage(
            source +
              ' · ' +
              (result.limited
                ? 'First 12 suggestions'
                : suggestions.length === 1
                  ? '1 possible name'
                  : suggestions.length + ' possible names') +
              '. Check each name and set an amount. A package may appear twice.',
          );
        }}
      />
    );
  }
  if (page === 'discard')
    return (
      <Sheet key="discard" title="Discard draft?" close={() => review()}>
        <Text style={s.body}>
          This clears unsaved foods and temporary images. Saved groceries stay as they are.
        </Text>
        <Button title="Keep reviewing" onPress={() => review()} />
        <Button kind="delete" title="Discard draft" onPress={close} />
      </Sheet>
    );

  const reference = stills ? (
    <View style={s.block}>
      {clip && stills.section && page === 'review' && (
        <SectionControls section={stills.section} busy={busy} jump={() => setPage('jump')} load={load} />
      )}
      <StillsViewer
        key={stills.section?.index}
        section={stills.section}
        frames={stills.frames}
        busy={busy}
        index={frameIndex}
        setIndex={(next) => {
          setFrameIndex(next);
          setWarning('');
        }}
      />
    </View>
  ) : uri ? (
    <View style={s.block}>
      <Image
        accessibilityLabel="Your fridge photo, manual reference"
        source={{ uri }}
        resizeMode="contain"
        style={{ height: 160, width: '100%', backgroundColor: color.ink, borderRadius: 14 }}
        onError={() => setWarning('Couldn’t display this photo. Retake it or continue by hand.')}
      />
      {!labelPilot && <Text style={s.detail}>AI recognition unavailable · Enter foods by hand.</Text>}
    </View>
  ) : undefined;
  if (page === 'food' && editing)
    return (
      <Editor
        review
        draft={editing}
        reference={reference}
        initialPlace={initialPlace}
        stock={stock}
        today={today}
        error=""
        busy={busy}
        close={() => review(rows.includes(editing) ? editing.batch.id : undefined)}
        onSave={(batch) => {
          const next = {
            ...editing,
            batch,
            rawAmount: String(batch.amount / 1000),
            selected: editing.label && !editing.batch.amount ? true : editing.selected,
          };
          setRows(
            rows.some((r) => r.batch.id === batch.id)
              ? rows.map((r) => (r.batch.id === batch.id ? next : r))
              : [...rows, next],
          );
          review(batch.id);
        }}
      />
    );

  const addFood = (
    <Button
      nativeID="add-food"
      title="Add a food"
      disabled={busy}
      kind="light"
      icon={Plus}
      style={{ flexGrow: 1, paddingHorizontal: 6 }}
      onPress={() => newFood()}
    />
  );
  return (
    <Sheet
      key="review"
      title="Review groceries"
      busy={busy}
      focusID={focused}
      close={exit}
      error={error}
      footer={
        reload ? (
          <View style={s.block}>
            <ErrorText message="Your kitchen changed elsewhere. Reload to keep this list and check the latest stock before adding." />
            <Button
              nativeID="reload-kitchen"
              title="Reload kitchen"
              disabled={busy}
              onPress={async () => {
                if (await reloadList()) {
                  report('Kitchen reloaded. Check the list before confirming.');
                }
              }}
            />
          </View>
        ) : (
          <Button
            nativeID="retry-save"
            title={
              busy
                ? 'Saving ' + total + '…'
                : error
                  ? 'Retry'
                  : (demo ? 'Start my kitchen with ' : 'Add ') + total
            }
            disabled={!count || busy}
            onPress={confirm}
          />
        )
      }
    >
      {reference}
      {labelPilot && currentImage && (
        <View style={{ gap: 6 }}>
          {alreadyRead ? (
            <Text style={s.label}>Labels already read for this image.</Text>
          ) : (
            <Button
              title="Read labels"
              nativeID="read-labels"
              disabled={busy}
              onPress={() => {
                setWarning('');
                setMessage('');
                setPage('reading');
              }}
            />
          )}
          <Text style={s.detail}>
            {stills ? 'Only the displayed still' : 'Only this photo'} goes to Apple Vision on this Mac. Labels
            can be wrong or missed.
          </Text>
          {!!warning && <ErrorText message={warning} />}
        </View>
      )}
      {(uri || stills) && (
        <View style={width / fontScale < 285 ? s.block : [s.row, { alignItems: 'stretch' }]}>
          {(stills || labelPilot) && addFood}
          <Button
            style={{ flexGrow: 1, paddingHorizontal: 8, flexShrink: 1 }}
            disabled={busy}
            nativeID="retake"
            title={stills ? 'Replace video' : 'Retake'}
            kind="outline"
            onPress={() => setPage(stills ? 'video' : 'photo')}
          />
        </View>
      )}
      {!!warning && !(labelPilot && currentImage) && <ErrorText message={warning} />}
      {!!message && (
        <View
          nativeID="list-receipt"
          tabIndex={-1}
          {...(labelPilot && focused === 'list-receipt'
            ? { onFocus: () => document.getElementById('list-receipt')?.scrollIntoView({ block: 'start' }) }
            : {})}
        >
          <Text accessibilityLiveRegion="polite" style={s.label}>
            {message}
          </Text>
        </View>
      )}
      {demo && (
        <Text style={s.body}>Adding these foods replaces the demo groceries. Cancel to keep exploring.</Text>
      )}
      <Text accessibilityLiveRegion="polite" style={s.detail}>
        {rows.length
          ? total + ' selected · Each saves as a separate batch.'
          : 'Add foods to this list, then confirm them together.'}
      </Text>
      {rows.map(({ batch: b, selected, confidence, label: evidence }, i) => {
        const name = b.name || 'Unnamed food';
        const label = name + ', row ' + (i + 1);
        const existing = stock.find((other) => sameFood(b, other));
        const duplicate = rows.some((r) => sameFood(b, r.batch));
        const needsAmount = !!evidence && !b.amount;
        const invalid = needsAmount ? null : validate(b, today);
        return (
          <View key={b.id} style={[s.card, { paddingHorizontal: 12, paddingBottom: 10, gap: 6 }]}>
            <Toggle
              label={name}
              accessibilityLabel={'Include ' + label}
              disabled={busy}
              checked={selected}
              onPress={() =>
                needsAmount
                  ? edit(rows[i]!)
                  : setRows(rows.map((r) => (r.batch.id === b.id ? { ...r, selected: !selected } : r)))
              }
            />
            {evidence && <Evidence label={evidence} />}
            <Text style={s.body}>
              {b.amount ? quantity(b.amount, b.unit) : needsAmount ? 'Amount needed' : 'Check amount'} ·{' '}
              {b.place} · {dateLabel(b.date, today)}
            </Text>
            {confidence && (
              <Text style={s.detail}>
                {confidence === 'likely' ? 'Likely' : 'Possible'} · Check this suggestion
              </Text>
            )}
            {invalid && <ErrorText message={invalid} />}
            {existing && (
              <Text style={[s.detail, { color: color.orange }]}>
                Already in {existing.place} · {quantity(existing.amount, existing.unit)}
              </Text>
            )}
            {duplicate && (
              <Text style={[s.detail, { color: color.orange }]}>
                Also on this list. Keep both for separate packages.
              </Text>
            )}
            <View style={width / fontScale < 255 ? s.block : s.row}>
              <Button
                nativeID={'review-' + b.id}
                kind="light"
                title={needsAmount ? 'Edit details' : 'Edit'}
                disabled={busy}
                label={(needsAmount ? 'Edit details for ' : 'Edit ') + label}
                style={{ flexGrow: 1 }}
                onPress={() => edit(rows[i]!)}
              />
              <Button
                kind="plain"
                title="Remove"
                disabled={busy}
                label={'Remove ' + label}
                style={{ flexGrow: 1 }}
                onPress={() => {
                  setRows(rows.filter((r) => r.batch.id !== b.id));
                  if (evidence) setMessage('');
                  if (Platform.OS === 'web')
                    requestAnimationFrame(() => document.getElementById('add-food')?.focus());
                }}
              />
            </View>
          </View>
        );
      })}
      <View style={stack ? s.block : s.row}>
        {!stills && !(labelPilot && uri) && addFood}
        <Button
          title="Scan another"
          disabled={busy}
          kind="outline"
          icon={ScanBarcode}
          style={{ flexGrow: 1, paddingHorizontal: 8 }}
          onPress={() => setPage('scan')}
        />
      </View>
      {!uri && !stills && (
        <View style={[s.row, s.center]}>
          <Button
            disabled={busy}
            title="Take photo"
            kind="plain"
            style={{ flexGrow: 1 }}
            onPress={() => setPage('photo')}
          />
          <Button
            disabled={busy}
            title="Video"
            kind="plain"
            style={{ flexGrow: 1 }}
            onPress={() => setPage('video')}
          />
        </View>
      )}
    </Sheet>
  );
}
