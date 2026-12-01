export interface AnimeSummary {
  slug: string;
  title: string;
  url: string;
  poster: string;
  year: string;
  format: 'Serie Latino' | 'Película Latino' | 'OVA Latino' | 'Latino Sin Censura';
  genres: string[];
  synopsis?: string;
  episodeCount?: number;
  airing?: boolean;
  addedAt: string;
  updatedAt: string;
}

export interface EpisodeSummary {
  slug: string;
  number: number;
  title: string;
  thumbnail: string;
  url: string;
}

export interface AnimeDetail extends AnimeSummary {
  altTitle?: string;
  releaseDateText?: string;
  episodes: EpisodeSummary[];
}

export interface StreamQualityOption {
  label: string;
  streamUrl: string;
  streamKind: 'mp4' | 'hls';
}

export interface VerifiedServer {
  id: string;
  name: string;
  provider: string;
  mode: 'native';
  streamKind?: 'mp4' | 'hls';
  streamUrl: string;
  quality: string;
  qualities?: StreamQualityOption[];
  supportsOffline: boolean;
  supportsChromecast: boolean;
  verified: boolean;
}

export interface DownloadOption {
  id: string;
  label: string;
  provider: string;
  url: string;
  isExternal: boolean;
}

export interface EpisodeStreamResponse {
  epSlug: string;
  title: string;
  servers: VerifiedServer[];
  downloads: DownloadOption[];
  checkedAt: string;
}

export interface TvChannel {
  id: string;
  name: string;
  language: string;
  category: string;
  logo: string;
  streamUrl: string;
  proxyUrl: string;
  quality: string;
  verified: boolean;
  lastChecked: string;
  isAnimaxChannel?: boolean;
}

export interface CustomTvEpisode {
  id: string;
  showTitle: string;
  title: string;
  durationSeconds: number;
  streamUrl: string;
}

export interface AnimaxTvProgram {
  channelId?: string;
  cursor: number;
  totalPrograms: number;
  startOffsetSeconds: number;
  durationSeconds?: number;
  serverTimeMs?: number;
  startedAtMs?: number;
  endsAtMs?: number;
  animeSlug: string;
  animeTitle: string;
  epSlug: string;
  epNumber: number;
  epTitle: string;
  poster: string;
  streamUrl: string;
  serverName: string;
  qualities?: StreamQualityOption[];
  nextProgram: {
    animeTitle: string;
    epNumber: number;
    epTitle: string;
    streamUrl?: string;
    durationSeconds?: number;
    startsAtMs?: number;
    endsAtMs?: number;
  } | null;
  upcoming: {
    cursor: number;
    animeTitle: string;
    epNumber: number;
    epTitle: string;
    durationSeconds?: number;
    startsAtMs?: number;
  }[];
}

export interface RadioStation {
  id: string;
  name: string;
  country: string;
  region: 'Japón & Asia' | 'Latinoamérica' | 'Europa & Internacional';
  genre: string;
  genreGroup?: 'Anime' | 'K-Pop' | 'J-Pop & J-Rock' | 'Vocaloid & OST';
  codec: string;
  bitrate: number;
  streamUrl: string;
  proxyUrl: string;
  favicon: string;
  verified: boolean;
  lastChecked: string;
}

export interface EpisodeComment {
  id: string;
  epSlug: string;
  author: string;
  avatarColor: string;
  text: string;
  isSpoiler: boolean;
  createdAt: string;
}

export interface ContentUpdateEvent {
  id: string;
  type: 'new-anime' | 'new-episode';
  animeSlug: string;
  animeTitle: string;
  episodeTitle?: string;
  poster: string;
  year: string;
  createdAt: string;
}

export interface NewsArticle {
  id: string;
  category: 'anime' | 'videojuegos';
  title: string;
  summary: string;
  link: string;
  image: string;
  source: string;
  publishedAt: string;
}

export interface NewsArticleDetail extends NewsArticle {
  paragraphs: string[];
  contentImages: string[];
}

export interface NewsSnapshot {
  anime: NewsArticle[];
  videojuegos: NewsArticle[];
  lastUpdatedAt: string | null;
}

export type FavoriteCategory = 'viendo' | 'pendiente' | 'completado' | 'favorito';

export interface FavoriteItem {
  anime: AnimeSummary;
  category: FavoriteCategory;
  addedAt: string;
}

export interface SeriesNotificationPref {
  slug: string;
  title: string;
  poster: string;
  enabled: boolean;
  notifyNewEpisodes: boolean;
  notifyServerUpdates: boolean;
  reminderLabel: string;
}

export interface WatchHistoryItem {
  animeSlug: string;
  animeTitle: string;
  poster: string;
  epSlug: string;
  epNumber: number;
  epTitle: string;
  positionSeconds: number;
  durationSeconds: number;
  watchedAt: string;
}

export interface OfflineEpisode {
  epSlug: string;
  animeSlug: string;
  animeTitle: string;
  epNumber: number;
  epTitle: string;
  poster: string;
  cacheKey: string;
  sizeBytes: number;
  downloadedAt: string;
}

export type DoramaOrigin =
  | 'Corea (K-Drama)'
  | 'China (C-Drama)'
  | 'Japón (J-Drama)'
  | 'Asia & Otros'
  | 'Película Latino';

export interface DoramaSummary {
  slug: string;
  title: string;
  url: string;
  poster: string;
  year: string;
  origin: DoramaOrigin;
  format: 'Dorama Latino' | 'Película Latino' | 'Live Action Latino';
  genres: string[];
  synopsis?: string;
  episodeCount?: number;
  verifiedStream?: boolean;
  addedAt: string;
  updatedAt: string;
}

export interface DoramaDetail extends DoramaSummary {
  episodes: EpisodeSummary[];
}

export type AppSection =
  | 'catalogo'
  | 'doramas'
  | 'canales'
  | 'radios'
  | 'noticias'
  | 'milista'
  | 'offline';
