import type {
  AnimaxTvProgram,
  AnimeDetail,
  AnimeSummary,
  ContentUpdateEvent,
  DoramaDetail,
  DoramaSummary,
  EpisodeComment,
  EpisodeStreamResponse,
  NewsArticleDetail,
  NewsSnapshot,
  RadioStation,
  StreamQualityOption,
  TvChannel,
} from '../types';
import { ANIME_DETAIL_SHARDS, DORAMA_DETAIL_SHARDS, slugShard } from './shardHash';
import { appUrl, setStaticModeRuntime } from './storage';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const FORCE_STATIC = import.meta.env.VITE_STATIC_MODE === 'true';
const LINEAR_TV_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

let backendModePromise: Promise<boolean> | null = null;
let backendAvailableCache: boolean | null = FORCE_STATIC ? false : API_BASE ? true : null;
if (FORCE_STATIC) setStaticModeRuntime(true);

export function isKnownStaticMode(): boolean {
  return backendAvailableCache === false;
}

export async function hasLiveBackend(): Promise<boolean> {
  if (FORCE_STATIC) {
    setStaticModeRuntime(true);
    return false;
  }
  if (API_BASE) {
    setStaticModeRuntime(false);
    return true;
  }
  if (backendAvailableCache !== null) return backendAvailableCache;
  if (backendModePromise) return backendModePromise;

  backendModePromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/updates`, {
        signal: AbortSignal.timeout(2500),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const ok = res.ok && ct.includes('application/json');
      backendAvailableCache = ok;
      setStaticModeRuntime(!ok);
      return ok;
    } catch {
      backendAvailableCache = false;
      setStaticModeRuntime(true);
      return false;
    } finally {
      backendModePromise = null;
    }
  })();

  return backendModePromise;
}

export function apiPath(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${clean}` : clean;
}

// ============================================================
// Static JSON caches
// ============================================================

interface AnimesIndexPayload {
  items: AnimeSummary[];
  updates: ContentUpdateEvent[];
  lastSyncAt: string | null;
  genres: { slug: string; label: string }[];
}

interface DoramasIndexPayload {
  items: DoramaSummary[];
  genres: { slug: string; label: string }[];
  lastSyncAt: string | null;
}

interface StaticQueuesPayload {
  kpopJpop: {
    id: string;
    showTitle: string;
    itemTitle: string;
    identifier: string;
    filePath: string;
    lowFilePath?: string;
    height?: number;
    durationSeconds: number;
  }[];
  durations: Record<string, number>;
  customEpisodes: {
    id: string;
    showTitle: string;
    title: string;
    durationSeconds: number;
    streamUrl: string;
  }[];
}

let animesIndexCache: AnimesIndexPayload | null = null;
let animesIndexPromise: Promise<AnimesIndexPayload> | null = null;
const animeShardCache = new Map<number, Record<string, AnimeDetail>>();

let doramasIndexCache: DoramasIndexPayload | null = null;
let doramasIndexPromise: Promise<DoramasIndexPayload> | null = null;
const doramaShardCache = new Map<number, Record<string, DoramaDetail>>();

let newsCache: NewsSnapshot | null = null;
let queuesCache: StaticQueuesPayload | null = null;

async function fetchStaticJson<T>(relPath: string): Promise<T> {
  const res = await fetch(appUrl(relPath));
  if (!res.ok) throw new Error(`Static asset missing: ${relPath}`);
  return (await res.json()) as T;
}

async function loadAnimesIndex(): Promise<AnimesIndexPayload> {
  if (animesIndexCache) return animesIndexCache;
  if (animesIndexPromise) return animesIndexPromise;
  animesIndexPromise = fetchStaticJson<AnimesIndexPayload>('static-data/animes-index.json').then(
    (data) => {
      animesIndexCache = data;
      return data;
    }
  );
  try {
    return await animesIndexPromise;
  } finally {
    animesIndexPromise = null;
  }
}

async function loadDoramasIndex(): Promise<DoramasIndexPayload> {
  if (doramasIndexCache) return doramasIndexCache;
  if (doramasIndexPromise) return doramasIndexPromise;
  doramasIndexPromise = fetchStaticJson<DoramasIndexPayload>('static-data/doramas-index.json').then(
    (data) => {
      doramasIndexCache = data;
      return data;
    }
  );
  try {
    return await doramasIndexPromise;
  } finally {
    doramasIndexPromise = null;
  }
}

async function loadStaticQueues(): Promise<StaticQueuesPayload> {
  if (queuesCache) return queuesCache;
  queuesCache = await fetchStaticJson<StaticQueuesPayload>('static-data/animax-tv-queues.json');
  return queuesCache;
}

function normStr(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// ============================================================
// Catalog & Doramas API (Backend OR Static)
// ============================================================

export async function apiGetAnimes(params: URLSearchParams) {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/animes?${params.toString()}`));
    if (res.ok) return res.json();
  }

  const idx = await loadAnimesIndex();
  const q = (params.get('q') || '').trim();
  const genero = (params.get('genero') || '').trim();
  const anio = (params.get('anio') || '').trim();
  const formato = (params.get('formato') || '').trim();
  const sort = (params.get('sort') || 'recent').trim();
  const page = Math.max(1, Number(params.get('page') || 1));
  const limit = Math.min(60, Math.max(6, Number(params.get('limit') || 24)));

  let items = [...idx.items];

  if (q) {
    const ql = q.toLowerCase();
    items = items.filter(
      (a) =>
        a.title.toLowerCase().includes(ql) ||
        (a.synopsis || '').toLowerCase().includes(ql) ||
        a.genres.some((g) => g.toLowerCase().includes(ql))
    );
  }

  if (genero) {
    const target = normStr(idx.genres.find((g) => g.slug === genero)?.label || genero);
    items = items.filter((a) => a.genres.some((g) => normStr(g) === target));
  }

  if (anio) {
    items = items.filter((a) => a.year === anio);
  }

  if (formato && formato !== 'Todos') {
    items = items.filter((a) => a.format === formato);
  }

  if (sort === 'alpha') {
    items.sort((a, b) => a.title.localeCompare(b.title, 'es'));
  } else if (sort === 'year') {
    items.sort((a, b) => Number(b.year) - Number(a.year) || a.title.localeCompare(b.title, 'es'));
  } else {
    items.sort(
      (a, b) =>
        Number(b.year) - Number(a.year) ||
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  const yearSet = new Set<string>();
  for (const a of idx.items) {
    if (/^\d{4}$/.test(a.year)) yearSet.add(a.year);
  }
  for (let y = new Date().getFullYear(); y >= 1985; y--) yearSet.add(String(y));

  const total = items.length;
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    catalogTotal: idx.items.length,
    genres: idx.genres,
    years: Array.from(yearSet).sort((a, b) => Number(b) - Number(a)),
    lastSyncAt: idx.lastSyncAt,
  };
}

export async function apiGetFeatured(): Promise<{ items: AnimeSummary[] }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath('/api/featured'));
    if (res.ok) return res.json();
  }

  const idx = await loadAnimesIndex();
  const all = idx.items.filter((a) => a.poster && a.synopsis && a.synopsis.trim().length >= 60);
  const picked: AnimeSummary[] = [];
  const seenGenres = new Set<string>();
  const seenSlugs = new Set<string>();

  for (const item of all) {
    if (picked.length >= 24) break;
    const g = (item.genres && item.genres[0]) || 'General';
    if (!seenGenres.has(g)) {
      seenGenres.add(g);
      seenSlugs.add(item.slug);
      picked.push(item);
    }
  }
  for (const item of all) {
    if (picked.length >= 24) break;
    if (!seenSlugs.has(item.slug)) {
      seenSlugs.add(item.slug);
      picked.push(item);
    }
  }
  return { items: picked };
}

export async function apiGetUpdates(): Promise<{
  updates: ContentUpdateEvent[];
  lastSyncAt: string | null;
}> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath('/api/updates'));
    if (res.ok) return res.json();
  }
  const idx = await loadAnimesIndex();
  return { updates: idx.updates || [], lastSyncAt: idx.lastSyncAt || null };
}

export async function apiTriggerSync(): Promise<{ lastSyncAt?: string | null }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath('/api/sync'), { method: 'POST' });
    if (res.ok) return res.json();
  }
  const idx = await loadAnimesIndex();
  return { lastSyncAt: idx.lastSyncAt };
}

export async function apiGetAnimeDetail(slug: string): Promise<AnimeDetail | null> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/anime/${encodeURIComponent(slug)}`));
    if (res.ok) return res.json();
  }
  const shardId = slugShard(slug, ANIME_DETAIL_SHARDS);
  let shard = animeShardCache.get(shardId);
  if (!shard) {
    shard = await fetchStaticJson<Record<string, AnimeDetail>>(
      `static-data/anime-details/${shardId}.json`
    );
    animeShardCache.set(shardId, shard);
  }
  if (shard[slug]) return shard[slug];
  const idx = await loadAnimesIndex();
  const fallback = idx.items.find((a) => a.slug === slug);
  return fallback ? { ...fallback, episodes: [] } : null;
}

const ARCHIVE_ANIME_MAP: Record<
  string,
  { identifier: string; singleFile?: string }
> = {
  'hack-sign-latino': { identifier: 'hacklegendoftwilight' },
  'hellsing-latino': { identifier: 'hellsing-latino_202010' },
  'bleach-latino': { identifier: 'bleach-latino' },
  'serial-experiments-lain-latino': { identifier: 'serial-experiments-lain-1x-09-protocolo' },
  'cowboy-bebop-redoblaje-latino': { identifier: 'cowboy-bebop-movie-bd-latino' },
  'blood-latino': { identifier: 'blood_last_vampire', singleFile: 'blood_last_vampire.mp4' },
};

function encodeArchivePath(filePath: string): string {
  return filePath
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
}

const archiveFilesCache = new Map<
  string,
  { filePath: string; lowFilePath?: string; height?: number; durationSeconds: number }[]
>();

async function getArchiveCollectionFiles(identifier: string, fallbackDuration = 1400) {
  const existing = archiveFilesCache.get(identifier);
  if (existing) return existing;
  try {
    const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      files?: { name?: string; length?: string; height?: string }[];
    };
    const allFiles = json.files || [];
    const iaSet = new Set(allFiles.map((f) => f.name || '').filter((n) => /\.ia\.mp4$/i.test(n)));
    const mp4s = allFiles
      .filter((f) => {
        const name = f.name || '';
        return /\.mp4$/i.test(name) && !/\.ia\.mp4$/i.test(name);
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { numeric: true }))
      .map((f) => {
        const filePath = f.name || '';
        const base = filePath.replace(/\.mp4$/i, '');
        const lowFilePath = iaSet.has(`${base}.ia.mp4`) ? `${base}.ia.mp4` : undefined;
        const len = Math.round(Number(f.length || 0));
        return {
          filePath,
          lowFilePath,
          height: Number(f.height || 0) || undefined,
          durationSeconds: len >= 20 ? len : fallbackDuration,
        };
      });
    archiveFilesCache.set(identifier, mp4s);
    return mp4s;
  } catch {
    return [];
  }
}

export async function apiGetEpisodeStreams(
  epSlug: string,
  animeSlug?: string,
  epNumber?: number,
  epExternalUrl?: string
): Promise<EpisodeStreamResponse> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/episode/${encodeURIComponent(epSlug)}`));
    if (res.ok) return res.json();
  }

  const archiveMatch = animeSlug ? ARCHIVE_ANIME_MAP[animeSlug] : undefined;
  if (archiveMatch) {
    const files = await getArchiveCollectionFiles(archiveMatch.identifier);
    const chosen =
      (archiveMatch.singleFile && files.find((f) => f.filePath === archiveMatch.singleFile)) ||
      files[Math.max(0, (epNumber || 1) - 1)] ||
      files[0];
    if (chosen) {
      const hdUrl = `https://archive.org/download/${encodeURIComponent(archiveMatch.identifier)}/${encodeArchivePath(chosen.filePath)}`;
      const lowUrl = chosen.lowFilePath
        ? `https://archive.org/download/${encodeURIComponent(archiveMatch.identifier)}/${encodeArchivePath(chosen.lowFilePath)}`
        : undefined;
      const qualities: StreamQualityOption[] = [
        { label: '1080p / Original', streamKind: 'mp4', streamUrl: hdUrl },
        ...(lowUrl
          ? [{ label: '480p (Fluido)', streamKind: 'mp4' as const, streamUrl: lowUrl }]
          : []),
      ];
      return {
        epSlug,
        title: epSlug.replace(/-/g, ' '),
        servers: [
          {
            id: `archive-${archiveMatch.identifier}`,
            name: 'HD Directo (Archive.org)',
            provider: 'Archive.org',
            mode: 'native',
            streamKind: 'mp4',
            streamUrl: hdUrl,
            quality: 'HD MP4',
            qualities,
            supportsOffline: true,
            supportsChromecast: true,
            verified: true,
          },
        ],
        downloads: [
          {
            id: `dl-archive-${archiveMatch.identifier}`,
            label: 'Descargar MP4 directo',
            provider: 'Archive.org',
            url: hdUrl,
            isExternal: false,
          },
        ],
        checkedAt: new Date().toISOString(),
      };
    }
  }

  const externalUrl =
    epExternalUrl || `https://latanime.org/ver/${encodeURIComponent(epSlug)}`;

  return {
    epSlug,
    title: epSlug.replace(/-/g, ' '),
    servers: [],
    downloads: [
      {
        id: `ext-${epSlug}`,
        label: 'Abrir episodio en servidor externo (Modo estático GitHub Pages)',
        provider: 'Latanime',
        url: externalUrl,
        isExternal: true,
      },
    ],
    checkedAt: new Date().toISOString(),
  };
}

export async function apiGetDoramas(params: URLSearchParams) {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/doramas?${params.toString()}`));
    if (res.ok) return res.json();
  }

  const idx = await loadDoramasIndex();
  const q = (params.get('q') || '').trim();
  const origen = (params.get('origen') || '').trim();
  const genero = (params.get('genero') || '').trim();
  const anio = (params.get('anio') || '').trim();
  const formato = (params.get('formato') || '').trim();
  const sort = (params.get('sort') || 'recent').trim();
  const page = Math.max(1, Number(params.get('page') || 1));
  const limit = Math.min(60, Math.max(6, Number(params.get('limit') || 24)));

  let items = [...idx.items];

  if (q) {
    const ql = q.toLowerCase();
    items = items.filter(
      (d) =>
        d.title.toLowerCase().includes(ql) ||
        (d.synopsis || '').toLowerCase().includes(ql) ||
        d.origin.toLowerCase().includes(ql) ||
        d.genres.some((g) => g.toLowerCase().includes(ql))
    );
  }
  if (origen && origen !== 'Todos') items = items.filter((d) => d.origin === origen);
  if (genero) {
    const target = normStr(idx.genres.find((g) => g.slug === genero)?.label || genero);
    items = items.filter((d) => d.genres.some((g) => normStr(g) === target));
  }
  if (anio) items = items.filter((d) => d.year === anio);
  if (formato && formato !== 'Todos') items = items.filter((d) => d.format === formato);

  if (sort === 'alpha') {
    items.sort((a, b) => a.title.localeCompare(b.title, 'es'));
  } else if (sort === 'year') {
    items.sort((a, b) => Number(b.year) - Number(a.year) || a.title.localeCompare(b.title, 'es'));
  } else {
    items.sort(
      (a, b) =>
        Number(b.year) - Number(a.year) ||
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  const originCounts: Record<string, number> = {
    Todos: idx.items.length,
    'Corea (K-Drama)': 0,
    'China (C-Drama)': 0,
    'Japón (J-Drama)': 0,
    'Película Latino': 0,
    'Asia & Otros': 0,
  };
  const yearSet = new Set<string>();
  for (const d of idx.items) {
    originCounts[d.origin] = (originCounts[d.origin] || 0) + 1;
    if (/^\d{4}$/.test(d.year)) yearSet.add(d.year);
  }

  const total = items.length;
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    catalogTotal: idx.items.length,
    originCounts,
    genres: idx.genres,
    years: Array.from(yearSet).sort((a, b) => Number(b) - Number(a)),
    lastSyncAt: idx.lastSyncAt,
  };
}

export async function apiGetDoramaDetail(slug: string): Promise<DoramaDetail | null> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/dorama/${encodeURIComponent(slug)}`));
    if (res.ok) return res.json();
  }
  const shardId = slugShard(slug, DORAMA_DETAIL_SHARDS);
  let shard = doramaShardCache.get(shardId);
  if (!shard) {
    shard = await fetchStaticJson<Record<string, DoramaDetail>>(
      `static-data/dorama-details/${shardId}.json`
    );
    doramaShardCache.set(shardId, shard);
  }
  if (shard[slug]) return shard[slug];
  const idx = await loadDoramasIndex();
  const fallback = idx.items.find((d) => d.slug === slug);
  return fallback ? { ...fallback, episodes: [] } : null;
}

export async function apiGetDoramaEpisodeStreams(
  epSlug: string,
  epExternalUrl?: string
): Promise<EpisodeStreamResponse> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/dorama-episode/${encodeURIComponent(epSlug)}`));
    if (res.ok) return res.json();
  }

  const fallbackUrl = epExternalUrl || `https://www.doramasyt.com/ver/${encodeURIComponent(epSlug)}`;
  return {
    epSlug,
    title: epSlug.replace(/-/g, ' '),
    servers: [],
    downloads: [
      {
        id: `ext-dorama-${epSlug}`,
        label: 'Abrir episodio en DoramasYT (Modo estático GitHub Pages)',
        provider: 'DoramasYT',
        url: fallbackUrl,
        isExternal: true,
      },
    ],
    checkedAt: new Date().toISOString(),
  };
}

export async function apiSyncDoramas(): Promise<{ lastSyncAt?: string | null }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath('/api/doramas/sync'), { method: 'POST' });
    if (res.ok) return res.json();
  }
  const idx = await loadDoramasIndex();
  return { lastSyncAt: idx.lastSyncAt };
}

// ============================================================
// Live TV Channels & 24/7 Synchronized Linear Channels
// ============================================================

interface StaticQueueEntry {
  id: string;
  showTitle: string;
  itemTitle: string;
  epNumber: number;
  poster: string;
  durationSeconds: number;
  streamUrl: string;
  qualities?: StreamQualityOption[];
}

const DISNEY_XD_ARCHIVE_COLLECTIONS = [
  { show: 'Estoy en la Banda', identifier: 'estoy-en-la-banda-disney' },
  { show: 'Kick Buttowski', identifier: 'kick-buttowski-medio-doble-de-riesgo' },
  { show: 'Kick Buttowski', identifier: 'kick-buttoski-latino' },
  { show: 'Zeke y Luther', identifier: 'z-l-01x-12-luther-lider' },
  { show: 'Zeke y Luther', identifier: 'z-l-02x-03-cabezas-de-aire' },
  { show: 'Los Guerreros Wasabi', identifier: 'los-guerreros-wasabi-temporada-1' },
  { show: '¡Ey, Ese Es Mi Fantasma!', identifier: 'dude-that-s-my-ghost-latin-american-spanish' },
];

const DISNEY_XD_SINGLES: StaticQueueEntry[] = [
  {
    id: 'par-de-reyes-1x01',
    showTitle: 'Par de Reyes',
    itemTitle: 'El Regreso de los Reyes (Latino)',
    epNumber: 1,
    poster: appUrl('assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png'),
    durationSeconds: 1320,
    streamUrl: 'https://archive.org/download/par-de-reyes-el-regreso-de-los-reyes-2010-espanol-latino/PAR%20DE%20REYES%2C%20el%20regreso.mp4',
  },
  {
    id: 'kvk-01x02',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 2 (Latino)',
    epNumber: 2,
    poster: appUrl('assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png'),
    durationSeconds: 700,
    streamUrl: 'https://archive.org/download/kvk-01x-02-serieslan.com/KVK-01x02%20-%20Serieslan.com.mp4',
  },
  {
    id: 'gw-1x02',
    showTitle: 'Galaxia Wander',
    itemTitle: 'El Huevo (Latino)',
    epNumber: 2,
    poster: appUrl('assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png'),
    durationSeconds: 700,
    streamUrl: 'https://archive.org/download/s-1-e-002-lat-wander-over-yonder/%5BS1-E002-LAT%5D-_Wander_Over_Yonder.mp4',
  },
  {
    id: 'gf-1x12',
    showTitle: 'Gravity Falls',
    itemTitle: 'Un Verano de Misterios · Ep. 12 (Latino)',
    epNumber: 12,
    poster: appUrl('assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png'),
    durationSeconds: 1320,
    streamUrl: 'https://archive.org/download/gravity-falls-un-verano-de-misterios-temporada-1-temporada-1-12/Gravity%20Falls_%20Un%20verano%20de%20misterios%20Temporada%201%20-%20Temporada%201%20-%2012.mp4',
  },
];

const CLASICOS_ARCHIVE_SERIES = [
  { show: '.hack//Legend of the Twilight (Latino)', identifier: 'hacklegendoftwilight', maxEps: 12 },
  { show: 'Di Gi Charat Nyo (Latino)', identifier: 'dgc-nyo-latino', maxEps: 24 },
  { show: 'Candidate for Goddess (Latino)', identifier: 'candidate-for-goddess_es', maxEps: 13 },
  { show: 'Bleach (Latino)', identifier: 'bleach-latino', maxEps: 30 },
  { show: 'Hellsing (Latino)', identifier: 'hellsing-latino_202010', maxEps: 13 },
  { show: 'Serial Experiments Lain (Latino)', identifier: 'serial-experiments-lain-1x-09-protocolo', maxEps: 13 },
  { show: 'Trinity Blood (Latino)', identifier: 'tbcap20', maxEps: 24 },
  { show: 'Burst Angel (Latino)', identifier: 'burst-angel-latino', maxEps: 25 },
  { show: 'Saber Marionette J Again (Latino)', identifier: 'saber-marionette-j-again-latino', maxEps: 6 },
];

const CLASICOS_STATIC_BASE: StaticQueueEntry[] = [
  {
    id: 'cl-smr-01',
    showTitle: 'Saber Marionette R (Latino)',
    itemTitle: 'Episodio 1 (Español Latino)',
    epNumber: 1,
    poster: appUrl('assets/logos/animax-clasico.png?v=3'),
    durationSeconds: 1500,
    streamUrl: 'https://archive.org/download/SMR01/SM_R%2001.mp4',
  },
  {
    id: 'cl-smr-02',
    showTitle: 'Saber Marionette R (Latino)',
    itemTitle: 'Episodio 2 (Español Latino)',
    epNumber: 2,
    poster: appUrl('assets/logos/animax-clasico.png?v=3'),
    durationSeconds: 1500,
    streamUrl: 'https://archive.org/download/SMR02/SM_R%2002.mp4',
  },
  {
    id: 'cl-movie-cowboy-bebop',
    showTitle: "Cowboy Bebop: Knockin' on Heaven's Door",
    itemTitle: 'Película Completa (Español Latino)',
    epNumber: 1,
    poster: appUrl('assets/logos/animax-clasico.png?v=3'),
    durationSeconds: 6900,
    streamUrl: 'https://archive.org/download/cowboy-bebop-movie-bd-latino/Cowboy%20Bebop%20Movie%20BD%20Latino.mp4',
  },
  {
    id: 'cl-movie-tokyo-godfathers',
    showTitle: 'Tokyo Godfathers',
    itemTitle: 'Película Completa · Animax Latino',
    epNumber: 1,
    poster: appUrl('assets/logos/animax-clasico.png?v=3'),
    durationSeconds: 5520,
    streamUrl: 'https://archive.org/download/tokyo-godfathers-tv-rip-animax-latino/Tokyo%20Godfathers%20Latino%20by%20basaki.mp4',
  },
  {
    id: 'cl-movie-blood-vampire',
    showTitle: 'Blood: The Last Vampire',
    itemTitle: 'Película Completa (Español Latino)',
    epNumber: 1,
    poster: appUrl('assets/logos/animax-clasico.png?v=3'),
    durationSeconds: 2880,
    streamUrl: 'https://archive.org/download/blood_last_vampire/blood_last_vampire.mp4',
  },
];

const staticChannelQueueCache = new Map<string, StaticQueueEntry[]>();

function interleaveStaticBuckets(showMap: Map<string, StaticQueueEntry[]>): StaticQueueEntry[] {
  const buckets = Array.from(showMap.values()).filter((b) => b.length > 0);
  if (buckets.length === 0) return [];
  const maxLen = Math.max(...buckets.map((b) => b.length));
  const out: StaticQueueEntry[] = [];
  for (let r = 0; r < maxLen; r++) {
    const offset = (r * 3) % buckets.length;
    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[(i + offset) % buckets.length];
      if (r < b.length) out.push(b[r]);
    }
  }
  return out;
}

async function getStaticChannelQueue(channelId: string): Promise<StaticQueueEntry[]> {
  const cached = staticChannelQueueCache.get(channelId);
  if (cached && cached.length > 0) return cached;

  const queues = await loadStaticQueues().catch(() => null);

  if (channelId === 'animax-kpop-jpop-24-7' && queues?.kpopJpop?.length) {
    const poster = appUrl('assets/logos/animax-kpop-jpop.png?v=3');
    const built: StaticQueueEntry[] = queues.kpopJpop.map((t, idx) => {
      const hdUrl = `https://archive.org/download/${encodeURIComponent(t.identifier)}/${encodeArchivePath(t.filePath)}`;
      const lowUrl = t.lowFilePath
        ? `https://archive.org/download/${encodeURIComponent(t.identifier)}/${encodeArchivePath(t.lowFilePath)}`
        : undefined;
      const baseH = t.height || 1080;
      const qualities: StreamQualityOption[] = [
        { label: '1080p Full HD', streamKind: 'mp4', streamUrl: hdUrl },
        ...(lowUrl ? [{ label: '480p (Fluido)', streamKind: 'mp4' as const, streamUrl: lowUrl }] : []),
      ];
      return {
        id: t.id,
        showTitle: t.showTitle,
        itemTitle: t.itemTitle,
        epNumber: idx + 1,
        poster,
        durationSeconds: Math.max(60, t.durationSeconds || 210),
        streamUrl: baseH >= 900 && lowUrl ? lowUrl : hdUrl,
        qualities,
      };
    });
    staticChannelQueueCache.set(channelId, built);
    return built;
  }

  if (channelId === 'disney-xd-24-7') {
    const poster = appUrl('assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png');
    const showMap = new Map<string, StaticQueueEntry[]>();
    for (const s of DISNEY_XD_SINGLES) {
      const arr = showMap.get(s.showTitle) || [];
      arr.push(s);
      showMap.set(s.showTitle, arr);
    }
    const fetched = await Promise.all(
      DISNEY_XD_ARCHIVE_COLLECTIONS.map(async (c) => ({
        show: c.show,
        identifier: c.identifier,
        files: await getArchiveCollectionFiles(c.identifier, 1320),
      }))
    );
    for (const col of fetched) {
      const arr = showMap.get(col.show) || [];
      col.files.forEach((f, idx) => {
        const hdUrl = `https://archive.org/download/${encodeURIComponent(col.identifier)}/${encodeArchivePath(f.filePath)}`;
        arr.push({
          id: `dxd-${col.identifier}-${idx}`,
          showTitle: col.show,
          itemTitle: `Episodio ${idx + 1} (Latino)`,
          epNumber: idx + 1,
          poster,
          durationSeconds: f.durationSeconds,
          streamUrl: hdUrl,
        });
      });
      if (arr.length > 0) showMap.set(col.show, arr);
    }
    const built = interleaveStaticBuckets(showMap);
    const finalQueue = built.length > 0 ? built : DISNEY_XD_SINGLES;
    staticChannelQueueCache.set(channelId, finalQueue);
    return finalQueue;
  }

  // Animax Clásico / Animax Latino / Animax Doramas in static mode use CORS-enabled Archive.org Latino roster
  const poster = appUrl(
    channelId === 'animax-clasicos-24-7'
      ? 'assets/logos/animax-clasico.png?v=3'
      : 'assets/logos/animax-latino.png?v=3'
  );
  const showMap = new Map<string, StaticQueueEntry[]>();
  const fetched = await Promise.all(
    CLASICOS_ARCHIVE_SERIES.map(async (s) => ({
      ...s,
      files: (await getArchiveCollectionFiles(s.identifier, 1420)).slice(0, s.maxEps),
    }))
  );
  for (const col of fetched) {
    if (col.files.length === 0) continue;
    showMap.set(
      col.show,
      col.files.map((f, idx) => ({
        id: `cl-${col.identifier}-${idx}`,
        showTitle: col.show,
        itemTitle: `Episodio ${idx + 1} (Español Latino)`,
        epNumber: idx + 1,
        poster,
        durationSeconds: f.durationSeconds,
        streamUrl: `https://archive.org/download/${encodeURIComponent(col.identifier)}/${encodeArchivePath(f.filePath)}`,
      }))
    );
  }
  const interleaved = interleaveStaticBuckets(showMap);
  const combined =
    channelId === 'animax-latino-principal'
      ? [...interleaved.slice().reverse(), ...CLASICOS_STATIC_BASE]
      : [...CLASICOS_STATIC_BASE, ...interleaved];
  staticChannelQueueCache.set(channelId, combined);
  return combined;
}

export async function apiGetAnimaxTvProgram(
  channelId: string,
  cursor?: number
): Promise<AnimaxTvProgram | null> {
  if (await hasLiveBackend()) {
    const params = new URLSearchParams({ channel: channelId });
    if (cursor !== undefined) params.set('cursor', String(cursor));
    const res = await fetch(apiPath(`/api/animax-tv/now?${params.toString()}`));
    if (res.ok) return res.json();
  }

  const queue = await getStaticChannelQueue(channelId);
  if (queue.length === 0) return null;

  const total = queue.length;
  const nowMs = Date.now();
  const isManual = typeof cursor === 'number' && Number.isFinite(cursor);

  let idx = 0;
  let startOffsetSeconds = 0;
  let startedAtMs = nowMs;

  if (isManual) {
    idx = ((Math.floor(cursor!) % total) + total) % total;
  } else {
    let totalCycleMs = 0;
    for (const q of queue) totalCycleMs += q.durationSeconds * 1000;
    const elapsedMs = Math.max(0, nowMs - LINEAR_TV_EPOCH_MS);
    const cycleIndex = Math.floor(elapsedMs / totalCycleMs);
    const cycleStartMs = LINEAR_TV_EPOCH_MS + cycleIndex * totalCycleMs;
    let targetMs = elapsedMs % totalCycleMs;
    let prefixMs = 0;
    for (let i = 0; i < queue.length; i++) {
      const durMs = queue[i].durationSeconds * 1000;
      if (targetMs < durMs) {
        idx = i;
        startOffsetSeconds = Number((targetMs / 1000).toFixed(2));
        startedAtMs = cycleStartMs + prefixMs;
        break;
      }
      targetMs -= durMs;
      prefixMs += durMs;
    }
  }

  const item = queue[idx];
  const nextItem = queue[(idx + 1) % total];
  const endsAtMs = startedAtMs + item.durationSeconds * 1000;

  const upcoming: AnimaxTvProgram['upcoming'] = [];
  let rollingStart = endsAtMs;
  for (let u = 1; u <= 6 && u < total; u++) {
    const uIdx = (idx + u) % total;
    const uItem = queue[uIdx];
    upcoming.push({
      cursor: uIdx,
      animeTitle: uItem.showTitle,
      epNumber: uItem.epNumber,
      epTitle: uItem.itemTitle,
      durationSeconds: uItem.durationSeconds,
      startsAtMs: rollingStart,
    });
    rollingStart += uItem.durationSeconds * 1000;
  }

  return {
    channelId,
    cursor: idx,
    totalPrograms: total,
    startOffsetSeconds,
    durationSeconds: item.durationSeconds,
    serverTimeMs: nowMs,
    startedAtMs,
    endsAtMs,
    animeSlug: item.id,
    animeTitle: item.showTitle,
    epSlug: item.id,
    epNumber: item.epNumber,
    epTitle: item.itemTitle,
    poster: item.poster,
    streamUrl: item.streamUrl,
    serverName: 'HD Directo',
    ...(item.qualities ? { qualities: item.qualities } : {}),
    nextProgram: nextItem
      ? {
          animeTitle: nextItem.showTitle,
          epNumber: nextItem.epNumber,
          epTitle: nextItem.itemTitle,
          streamUrl: nextItem.streamUrl,
          durationSeconds: nextItem.durationSeconds,
          startsAtMs: endsAtMs,
          endsAtMs: endsAtMs + nextItem.durationSeconds * 1000,
        }
      : null,
    upcoming,
  };
}

export async function apiReportAnimaxTvDuration(epSlug: string, durationSeconds: number): Promise<void> {
  if (await hasLiveBackend()) {
    fetch(apiPath('/api/animax-tv/duration'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ epSlug, durationSeconds }),
    }).catch(() => {});
  }
}

async function isCorsPlayableHls(url: string): Promise<boolean> {
  try {
    const video = document.createElement('video');
    if (video.canPlayType('application/vnd.apple.mpegurl')) return true;
  } catch {
    // fallback to CORS fetch probe
  }
  try {
    const res = await fetch(url, { mode: 'cors', signal: AbortSignal.timeout(4000) });
    if (!res.ok) return false;
    const txt = await res.text();
    return txt.includes('#EXTM3U');
  } catch {
    return false;
  }
}

export async function apiGetTvChannels(force = false): Promise<{ channels: TvChannel[] }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/tv-channels${force ? '?refresh=1' : ''}`));
    if (res.ok) return res.json();
  }

  const now = new Date().toISOString();
  const builtins: TvChannel[] = [
    {
      id: 'animax-latino-principal',
      name: 'Animax Latino',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: appUrl('assets/logos/animax-latino.png?v=3'),
      streamUrl: '',
      proxyUrl: '',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
    {
      id: 'animax-clasicos-24-7',
      name: 'Animax Clásico',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: appUrl('assets/logos/animax-clasico.png?v=3'),
      streamUrl: '',
      proxyUrl: '',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
    {
      id: 'animax-kpop-jpop-24-7',
      name: 'Animax K-POP and J-POP!',
      language: 'K-POP & J-POP',
      category: 'Anime 24/7',
      logo: appUrl('assets/logos/animax-kpop-jpop.png?v=3'),
      streamUrl: '',
      proxyUrl: '',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
    {
      id: 'MAXAnimeLatAm',
      name: 'MAX Anime Latino',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: 'https://i.imgur.com/Oj3hEBh.jpg',
      streamUrl: 'https://cdnlive.klicgo.net/maxanime/live/playlist.m3u8',
      proxyUrl: 'https://cdnlive.klicgo.net/maxanime/live/playlist.m3u8',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
    },
    {
      id: 'disney-xd-24-7',
      name: 'Disney XD',
      language: 'Español Latino',
      category: 'Caricaturas & Clásicos',
      logo: appUrl('assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png'),
      streamUrl: '',
      proxyUrl: '',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
  ];

  // Probe optional CORS-friendly live HLS channels (Pluto works in native HLS Safari/TV, or CORS HLS from iptv-org)
  const extraHlsCandidates: TvChannel[] = [
    {
      id: 'PlutoTVAnimeLatAm',
      name: 'Pluto TV Anime Latino',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: 'https://images.pluto.tv/channels/5dcde17bf6591d0009839e02/colorLogoPNG_1785346475723.png',
      streamUrl: 'https://jmp2.uk/plu-5dcde17bf6591d0009839e02.m3u8',
      proxyUrl: 'https://jmp2.uk/plu-5dcde17bf6591d0009839e02.m3u8',
      quality: '720p HD',
      verified: true,
      lastChecked: now,
    },
    {
      id: 'NarutoLatAm',
      name: 'Naruto Latino',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: 'https://images.pluto.tv/channels/5ee92e72fb286e0007285fec/colorLogoPNG.png',
      streamUrl: 'https://jmp2.uk/plu-5ee92e72fb286e0007285fec.m3u8',
      proxyUrl: 'https://jmp2.uk/plu-5ee92e72fb286e0007285fec.m3u8',
      quality: '720p HD',
      verified: true,
      lastChecked: now,
    },
    {
      id: 'OnePieceLatAm',
      name: 'One Piece Latino',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: 'https://images.pluto.tv/channels/5ff4b9ccf938f8000779eb99/colorLogoPNG-1663941540755.png',
      streamUrl: 'https://jmp2.uk/plu-5ff4b9ccf938f8000779eb99.m3u8',
      proxyUrl: 'https://jmp2.uk/plu-5ff4b9ccf938f8000779eb99.m3u8',
      quality: '720p HD',
      verified: true,
      lastChecked: now,
    },
    {
      id: 'AvatarLaLeyenda',
      name: 'Avatar: La Leyenda de Aang',
      language: 'Español Latino',
      category: 'Caricaturas & Clásicos',
      logo: 'https://images.pluto.tv/channels/6759ee82bd523200083b4f0f/colorLogoPNG.png',
      streamUrl: 'https://jmp2.uk/plu-6759ee82bd523200083b4f0f.m3u8',
      proxyUrl: 'https://jmp2.uk/plu-6759ee82bd523200083b4f0f.m3u8',
      quality: '720p HD',
      verified: true,
      lastChecked: now,
    },
  ];

  const verifiedExtras = (
    await Promise.all(
      extraHlsCandidates.map(async (ch) => ((await isCorsPlayableHls(ch.streamUrl)) ? ch : null))
    )
  ).filter((c): c is TvChannel => c !== null);

  return { channels: [...builtins, ...verifiedExtras] };
}

// ============================================================
// Live Radios (Direct HTTPS + CORS Radio-Browser)
// ============================================================

const CURATED_STATIC_RADIOS: Omit<RadioStation, 'verified' | 'lastChecked' | 'proxyUrl'>[] = [
  {
    id: 'listen-moe-jpop',
    name: 'LISTEN.moe J-Pop & Anime',
    country: 'Japón',
    region: 'Japón & Asia',
    genre: 'Anime OST · J-Pop',
    genreGroup: 'Anime',
    codec: 'OGG',
    bitrate: 192,
    streamUrl: 'https://listen.moe/stream',
    favicon: 'https://listen.moe/images/share.jpg',
  },
  {
    id: 'listen-moe-kpop',
    name: 'LISTEN.moe K-Pop',
    country: 'Corea del Sur',
    region: 'Japón & Asia',
    genre: 'K-Pop · Asian Pop',
    genreGroup: 'K-Pop',
    codec: 'OGG',
    bitrate: 192,
    streamUrl: 'https://listen.moe/kpop/stream',
    favicon: 'https://listen.moe/images/share.jpg',
  },
  {
    id: 'gensokyo-radio',
    name: 'Gensokyo Radio',
    country: 'Japón',
    region: 'Japón & Asia',
    genre: 'Touhou · Anime Remix',
    genreGroup: 'Vocaloid & OST',
    codec: 'MP3',
    bitrate: 192,
    streamUrl: 'https://stream.gensokyoradio.net/3',
    favicon: 'https://gensokyoradio.net/favicon.ico',
  },
  {
    id: 'radio-anime-nexus',
    name: 'Radio Anime Nexus',
    country: 'México',
    region: 'Latinoamérica',
    genre: 'Anime Latino · Openings',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://cast.animenexusla.com/radio/8000/animenexus',
    favicon: 'https://animenexus.net/favicon.ico',
  },
  {
    id: 'animecol-radio',
    name: 'Animecol Radio',
    country: 'Colombia',
    region: 'Latinoamérica',
    genre: 'Anisong · Doblaje Latino',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://stream.zeno.fm/6bfysacxc6quv',
    favicon: '',
  },
  {
    id: 'r-a-dio',
    name: 'R/a/dio',
    country: 'Internacional',
    region: 'Europa & Internacional',
    genre: 'Anime Music 24/7',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 192,
    streamUrl: 'https://stream.r-a-d.io/main.mp3',
    favicon: 'https://r-a-d.io/assets/logo_image_small.png',
  },
  {
    id: 'animealive-de',
    name: 'AnimeAlive',
    country: 'Alemania',
    region: 'Europa & Internacional',
    genre: 'Anisong · J-Rock',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://stream.laut.fm/animealive',
    favicon: '',
  },
];

let staticRadiosCache: RadioStation[] | null = null;

export async function apiGetRadios(force = false): Promise<{ stations: RadioStation[] }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/radios${force ? '?refresh=1' : ''}`));
    if (res.ok) return res.json();
  }

  if (!force && staticRadiosCache && staticRadiosCache.length > 0) {
    return { stations: staticRadiosCache };
  }

  const now = new Date().toISOString();
  const list: RadioStation[] = CURATED_STATIC_RADIOS.map((st) => ({
    ...st,
    proxyUrl: st.streamUrl,
    verified: true,
    lastChecked: now,
  }));
  const seen = new Set(list.map((s) => s.streamUrl));

  try {
    const queries = ['tag=anime&limit=120', 'tag=kpop&limit=100', 'tag=jpop&limit=100', 'tag=vocaloid&limit=60'];
    const batches = await Promise.all(
      queries.map(async (q) => {
        try {
          const r = await fetch(
            `https://de1.api.radio-browser.info/json/stations/search?${q}&hidebroken=true&lastcheckok=1&order=clickcount&reverse=true`,
            { signal: AbortSignal.timeout(6500) }
          );
          return r.ok ? ((await r.json()) as Record<string, unknown>[]) : [];
        } catch {
          return [];
        }
      })
    );

    for (const batch of batches) {
      for (const s of batch) {
        const url = String(s.url_resolved || s.url || '').trim();
        if (!url.startsWith('https://') || /\.(m3u|m3u8|pls|asx)(\?|$)/i.test(url) || seen.has(url)) continue;
        seen.add(url);
        const name = String(s.name || '').trim();
        if (!name) continue;
        const tags = String(s.tags || '');
        const cc = String(s.countrycode || '').toUpperCase();
        const hay = `${name} ${tags}`.toLowerCase();
        const genreGroup: RadioStation['genreGroup'] =
          /k-pop|kpop|korean/.test(hay) || cc === 'KR'
            ? 'K-Pop'
            : /anime|anisong|otaku/.test(hay)
              ? 'Anime'
              : /vocaloid|touhou|ost|soundtrack/.test(hay)
                ? 'Vocaloid & OST'
                : 'J-Pop & J-Rock';
        const region: RadioStation['region'] = ['JP', 'KR', 'TW', 'ID', 'PH'].includes(cc)
          ? 'Japón & Asia'
          : ['MX', 'CO', 'AR', 'CL', 'PE', 'BR'].includes(cc)
            ? 'Latinoamérica'
            : 'Europa & Internacional';

        list.push({
          id: `rb-${String(s.stationuuid || list.length)}`,
          name,
          country: String(s.country || 'Internacional'),
          region,
          genre: tags.split(',').slice(0, 3).join(' · ') || genreGroup,
          genreGroup,
          codec: String(s.codec || 'MP3').toUpperCase(),
          bitrate: Number(s.bitrate || 128) || 128,
          streamUrl: url,
          proxyUrl: url,
          favicon: String(s.favicon || '').startsWith('https://') ? String(s.favicon) : '',
          verified: true,
          lastChecked: now,
        });
      }
    }
  } catch {
    // keep curated radios
  }

  staticRadiosCache = list;
  return { stations: list };
}

// ============================================================
// News & Comments (Static fallback + LocalStorage)
// ============================================================

export async function apiGetNews(): Promise<NewsSnapshot> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath('/api/news'));
    if (res.ok) return res.json();
  }
  if (!newsCache) {
    newsCache = await fetchStaticJson<NewsSnapshot>('static-data/news.json');
  }
  return newsCache;
}

export async function apiSyncNews(): Promise<NewsSnapshot> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath('/api/news/sync'), { method: 'POST' });
    if (res.ok) return res.json();
  }
  return apiGetNews();
}

export async function apiGetNewsArticle(id: string): Promise<NewsArticleDetail | null> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/news/article/${encodeURIComponent(id)}`));
    if (res.ok) return res.json();
  }
  const snap = await apiGetNews();
  const item = [...snap.anime, ...snap.videojuegos].find((a) => a.id === id);
  if (!item) return null;
  return {
    ...item,
    paragraphs: item.summary ? [item.summary] : [],
    contentImages: item.image ? [item.image] : [],
  };
}

const STATIC_COMMENTS_KEY = 'animax_static_comments_v1';

function loadStaticCommentsMap(): Record<string, EpisodeComment[]> {
  try {
    const raw = localStorage.getItem(STATIC_COMMENTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, EpisodeComment[]>) : {};
  } catch {
    return {};
  }
}

export async function apiGetComments(epSlug: string): Promise<{ comments: EpisodeComment[] }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/comments/${encodeURIComponent(epSlug)}`));
    if (res.ok) return res.json();
  }
  const map = loadStaticCommentsMap();
  return { comments: map[epSlug] || [] };
}

export async function apiPostComment(
  epSlug: string,
  payload: { author: string; text: string; isSpoiler: boolean }
): Promise<{ comments?: EpisodeComment[]; error?: string }> {
  if (await hasLiveBackend()) {
    const res = await fetch(apiPath(`/api/comments/${encodeURIComponent(epSlug)}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.json();
  }

  const palette = ['#e11d48', '#d97706', '#059669', '#0284c7', '#7c3aed'];
  const map = loadStaticCommentsMap();
  const current = map[epSlug] || [];
  const entry: EpisodeComment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    epSlug,
    author: payload.author.trim().slice(0, 40),
    avatarColor: palette[payload.author.trim().length % palette.length],
    text: payload.text.trim().slice(0, 600),
    isSpoiler: payload.isSpoiler,
    createdAt: new Date().toISOString(),
  };
  const updated = [entry, ...current].slice(0, 50);
  map[epSlug] = updated;
  localStorage.setItem(STATIC_COMMENTS_KEY, JSON.stringify(map));
  return { comments: updated };
}
