import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { localDay } from './domain/dates';
import type { Batch } from './domain/inventory';
import { type Snapshot, LockUnavailable, StockConflict, readStock, writeStock } from './domain/storage';
import { storage } from './storage';

type Notice = { message: string; previous?: Batch[]; recipe?: string; batchID?: string };

export function useToday() {
  const [today, setToday] = useState(() => localDay(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = new Date();
      setToday(localDay(now));
      // Align with the next minute (including midnight) without cached local offsets.
      timer = setTimeout(refresh, 60_000 - (now.getTime() % 60_000) + 50);
    };
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []);
  return today;
}

export function useKitchen() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const locked = useRef(false);

  async function load() {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      setSnapshot(await readStock(storage));
      setNotice(undefined);
      setConflict(false);
      return true;
    } catch {
      setError('Couldn’t read your kitchen. Your saved data has been left untouched.');
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    // Keep Undo available until the next save, dismissal or reload.
    if (!notice || notice.previous) return;
    const timer = setTimeout(() => setNotice(undefined), 9000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function commit(
    next: Batch[],
    message: string,
    { undoable = true, recipe, batchID }: { undoable?: boolean; recipe?: string; batchID?: string } = {},
  ) {
    if (locked.current || !snapshot || conflict) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      setSnapshot(await writeStock(storage, snapshot, next));
      setNotice({ message, previous: undoable ? snapshot.stock : undefined, recipe, batchID });
      return true;
    } catch (failure) {
      if (failure instanceof StockConflict) {
        setNotice(undefined);
        setConflict(true);
      } else if (failure instanceof LockUnavailable) {
        setError('Saving requires a browser with Web Locks. Open the app on localhost or HTTPS.');
      } else {
        setError('Couldn’t save on this device. Check available space and retry.');
      }
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return {
    stock: snapshot?.stock,
    conflict,
    load,
    commit,
    busy,
    error,
    notice,
    dismiss: () => setNotice(undefined),
    clearError: () => setError(''),
  };
}
