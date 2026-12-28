import { type Storage, LockUnavailable } from './domain/storage';

export const storage: Storage = {
  async getItem(key) {
    return localStorage.getItem(key);
  },
  async setItemAsync(key, update) {
    // localStorage alone does not make a read/compare/write sequence atomic across tabs.
    if (!navigator.locks) throw new LockUnavailable();
    await navigator.locks.request(key, () => {
      const next = update(localStorage.getItem(key));
      localStorage.setItem(key, next);
    });
  },
};
