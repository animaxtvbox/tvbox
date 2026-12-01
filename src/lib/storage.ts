import type {
  AnimeSummary,
  FavoriteCategory,
  FavoriteItem,
  SeriesNotificationPref,
  WatchHistoryItem,
} from '../types';

const FAVORITES_KEY = 'animax_favorites_v1';
const HISTORY_KEY = 'animax_history_v1';
const NOTIFS_KEY = 'animax_series_notifs_v1';
const GLOBAL_PUSH_KEY = 'animax_global_push_v1';
const USERNAME_KEY = 'animax_username_v1';

const STATIC_BASE = import.meta.env.BASE_URL || './';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
let staticModeRuntime = import.meta.env.VITE_STATIC_MODE === 'true';

export function setStaticModeRuntime(isStatic: boolean): void {
  staticModeRuntime = isStatic;
}

export function appUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '');
  return STATIC_BASE.endsWith('/') ? `${STATIC_BASE}${clean}` : `${STATIC_BASE}/${clean}`;
}

export const FALLBACK_POSTER_URL = appUrl('src/assets/images/offline_fallback_poster_1795413603506.jpg');

export function getProxiedImage(url?: string): string {
  if (!url) return FALLBACK_POSTER_URL;
  if (url.startsWith('./') || url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (url.startsWith('/src/') || url.startsWith('/assets/')) return appUrl(url);
  if (url.startsWith('/api/')) return API_BASE ? `${API_BASE}${url}` : url;
  if (staticModeRuntime) return url;
  return `${API_BASE}/api/img?url=${encodeURIComponent(url)}`;
}

export function loadFavorites(): FavoriteItem[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    return raw ? (JSON.parse(raw) as FavoriteItem[]) : [];
  } catch {
    return [];
  }
}

export function saveFavorite(anime: AnimeSummary, category: FavoriteCategory): FavoriteItem[] {
  const list = loadFavorites();
  const idx = list.findIndex((f) => f.anime.slug === anime.slug);
  const entry: FavoriteItem = {
    anime,
    category,
    addedAt: idx >= 0 ? list[idx].addedAt : new Date().toISOString(),
  };
  if (idx >= 0) list[idx] = entry;
  else list.unshift(entry);
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
  return list;
}

export function removeFavorite(slug: string): FavoriteItem[] {
  const next = loadFavorites().filter((f) => f.anime.slug !== slug);
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  return next;
}

export function loadHistory(): WatchHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as WatchHistoryItem[]) : [];
  } catch {
    return [];
  }
}

export function upsertWatchHistory(item: WatchHistoryItem): WatchHistoryItem[] {
  const list = loadHistory().filter((h) => h.epSlug !== item.epSlug);
  list.unshift(item);
  const trimmed = list.slice(0, 80);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
  return trimmed;
}

export function removeWatchHistoryItem(epSlug: string): WatchHistoryItem[] {
  const next = loadHistory().filter((h) => h.epSlug !== epSlug);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function clearWatchHistory(): WatchHistoryItem[] {
  localStorage.removeItem(HISTORY_KEY);
  return [];
}

export function loadSeriesNotifs(): Record<string, SeriesNotificationPref> {
  try {
    const raw = localStorage.getItem(NOTIFS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, SeriesNotificationPref>) : {};
  } catch {
    return {};
  }
}

export function saveSeriesNotif(pref: SeriesNotificationPref): Record<string, SeriesNotificationPref> {
  const map = loadSeriesNotifs();
  map[pref.slug] = pref;
  localStorage.setItem(NOTIFS_KEY, JSON.stringify(map));
  return map;
}

export function getGlobalPushEnabled(): boolean {
  return localStorage.getItem(GLOBAL_PUSH_KEY) !== 'false';
}

export function setGlobalPushEnabled(enabled: boolean): void {
  localStorage.setItem(GLOBAL_PUSH_KEY, enabled ? 'true' : 'false');
}

export function getStoredUsername(): string {
  return localStorage.getItem(USERNAME_KEY) || '';
}

export function setStoredUsername(name: string): void {
  localStorage.setItem(USERNAME_KEY, name.trim().slice(0, 40));
}

export function formatTimeSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}
