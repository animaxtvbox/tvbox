import fs from 'node:fs';
import path from 'node:path';
import type { AnimeDetail, AnimeSummary, ContentUpdateEvent, EpisodeComment } from './types.ts';

interface DbSchema {
  catalog: Record<string, AnimeSummary>;
  details: Record<string, AnimeDetail>;
  comments: Record<string, EpisodeComment[]>;
  updates: ContentUpdateEvent[];
  lastSyncAt: string | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'animax-db.json');

const initialState: DbSchema = {
  catalog: {},
  details: {},
  comments: {},
  updates: [],
  lastSyncAt: null,
};

let state: DbSchema = loadInitialDb();
let writeTimer: NodeJS.Timeout | null = null;

function loadInitialDb(): DbSchema {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DbSchema>;
      return {
        catalog: parsed.catalog ?? {},
        details: parsed.details ?? {},
        comments: parsed.comments ?? {},
        updates: Array.isArray(parsed.updates) ? parsed.updates : [],
        lastSyncAt: parsed.lastSyncAt ?? null,
      };
    }
  } catch (err) {
    console.error('[store] Error reading db, starting fresh:', err);
  }
  return structuredClone(initialState);
}

export function schedulePersist(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmpPath = `${DB_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
      fs.renameSync(tmpPath, DB_PATH);
    } catch (err) {
      console.error('[store] Failed to persist db:', err);
    }
  }, 500);
}

export function getCatalogMap(): Record<string, AnimeSummary> {
  return state.catalog;
}

export function getCatalogList(): AnimeSummary[] {
  return Object.values(state.catalog);
}

export function upsertAnimeSummary(item: AnimeSummary): { isNew: boolean } {
  const existing = state.catalog[item.slug];
  if (!existing) {
    state.catalog[item.slug] = item;
    schedulePersist();
    return { isNew: true };
  }
  state.catalog[item.slug] = {
    ...existing,
    ...item,
    genres: item.genres.length > 0 ? item.genres : existing.genres,
    synopsis: item.synopsis || existing.synopsis,
    episodeCount: item.episodeCount ?? existing.episodeCount,
    addedAt: existing.addedAt,
  };
  schedulePersist();
  return { isNew: false };
}

export function getAnimeDetailCache(slug: string): AnimeDetail | undefined {
  return state.details[slug];
}

export function saveAnimeDetailCache(detail: AnimeDetail): { newEpisodesCount: number; latestEpisodeTitle?: string } {
  const existing = state.details[detail.slug];
  const prevEpCount = existing ? existing.episodes.length : 0;
  state.details[detail.slug] = detail;
  upsertAnimeSummary({
    slug: detail.slug,
    title: detail.title,
    url: detail.url,
    poster: detail.poster,
    year: detail.year,
    format: detail.format,
    genres: detail.genres,
    synopsis: detail.synopsis,
    episodeCount: detail.episodes.length,
    airing: detail.airing,
    addedAt: existing?.addedAt || detail.addedAt,
    updatedAt: detail.updatedAt,
  });
  schedulePersist();
  if (existing && detail.episodes.length > prevEpCount) {
    const newest = detail.episodes[detail.episodes.length - 1];
    return { newEpisodesCount: detail.episodes.length - prevEpCount, latestEpisodeTitle: newest?.title };
  }
  return { newEpisodesCount: 0 };
}

export function getComments(epSlug: string): EpisodeComment[] {
  return state.comments[epSlug] ?? [];
}

export function addComment(comment: EpisodeComment): EpisodeComment[] {
  if (!state.comments[comment.epSlug]) {
    state.comments[comment.epSlug] = [];
  }
  state.comments[comment.epSlug].unshift(comment);
  if (state.comments[comment.epSlug].length > 200) {
    state.comments[comment.epSlug] = state.comments[comment.epSlug].slice(0, 200);
  }
  schedulePersist();
  return state.comments[comment.epSlug];
}

export function pushUpdateEvent(event: ContentUpdateEvent): void {
  state.updates.unshift(event);
  if (state.updates.length > 60) {
    state.updates = state.updates.slice(0, 60);
  }
  schedulePersist();
}

export function getUpdates(): ContentUpdateEvent[] {
  return state.updates;
}

export function getLastSyncAt(): string | null {
  return state.lastSyncAt;
}

export function setLastSyncAt(iso: string): void {
  state.lastSyncAt = iso;
  schedulePersist();
}
