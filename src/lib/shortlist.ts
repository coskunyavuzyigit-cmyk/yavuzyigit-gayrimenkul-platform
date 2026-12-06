import { useSyncExternalStore } from 'react';

// Favoriler ve karşılaştırma listesi: yalnız ziyaretçinin tarayıcısında (localStorage) tutulur.
// Depolama kapalıysa (gizli sekme vb.) sayfa açık kaldığı sürece bellekte çalışır.

export const COMPARE_MAX = 3;
const FAV_KEY = 'mertyapi:favoriler';
const CMP_KEY = 'mertyapi:karsilastir';

function read(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function write(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    /* depolama kapalı: bellekte kalır */
  }
}

let favs: string[] = typeof window === 'undefined' ? [] : read(FAV_KEY);
let cmp: string[] = typeof window === 'undefined' ? [] : read(CMP_KEY);
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function subscribe(f: () => void) {
  subs.add(f);
  const onStorage = (e: StorageEvent) => {
    if (e.key === FAV_KEY) { favs = read(FAV_KEY); f(); }
    if (e.key === CMP_KEY) { cmp = read(CMP_KEY); f(); }
  };
  window.addEventListener('storage', onStorage);
  return () => { subs.delete(f); window.removeEventListener('storage', onStorage); };
}

export function useFavorites(): string[] {
  return useSyncExternalStore(subscribe, () => favs, () => favs);
}

export function useCompare(): string[] {
  return useSyncExternalStore(subscribe, () => cmp, () => cmp);
}

export function toggleFavorite(id: string) {
  favs = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
  write(FAV_KEY, favs);
  emit();
}

/** false döner: liste dolu (en fazla 3 ilan). */
export function toggleCompare(id: string): boolean {
  if (cmp.includes(id)) cmp = cmp.filter((x) => x !== id);
  else if (cmp.length >= COMPARE_MAX) return false;
  else cmp = [...cmp, id];
  write(CMP_KEY, cmp);
  emit();
  return true;
}

export function clearCompare() {
  cmp = [];
  write(CMP_KEY, cmp);
  emit();
}
