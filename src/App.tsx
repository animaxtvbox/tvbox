import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Newspaper,
  Play,
  Radio,
  RefreshCw,
  Search,
  Tv,
  X,
} from 'lucide-react';
import { AnimeCard } from './components/AnimeCard';
import { HeroCarousel } from './components/HeroCarousel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TopNav } from './components/TopNav';
import {
  apiGetAnimes,
  apiGetFeatured,
  apiGetUpdates,
  apiPath,
  apiTriggerSync,
  hasLiveBackend,
} from './lib/staticApi';
import {
  appUrl,
  clearWatchHistory,
  FALLBACK_POSTER_URL,
  formatTimeSeconds,
  getGlobalPushEnabled,
  getProxiedImage,
  loadFavorites,
  loadHistory,
  loadSeriesNotifs,
  removeFavorite,
  removeWatchHistoryItem,
  saveFavorite,
  saveSeriesNotif,
  setGlobalPushEnabled,
  upsertWatchHistory,
} from './lib/storage';
import { useTvSpatialNavigation } from './lib/tvNavigation';
import type {
  AnimeSummary,
  AppSection,
  ContentUpdateEvent,
  FavoriteCategory,
  FavoriteItem,
  SeriesNotificationPref,
  WatchHistoryItem,
} from './types';

const AnimeDetailView = lazy(() =>
  import('./components/AnimeDetailView').then((m) => ({ default: m.AnimeDetailView }))
);
const DoramasView = lazy(() =>
  import('./components/DoramasView').then((m) => ({ default: m.DoramasView }))
);
const TvChannelsView = lazy(() =>
  import('./components/TvChannelsView').then((m) => ({ default: m.TvChannelsView }))
);
const RadiosView = lazy(() =>
  import('./components/RadiosView').then((m) => ({ default: m.RadiosView }))
);
const NoticiasView = lazy(() =>
  import('./components/NoticiasView').then((m) => ({ default: m.NoticiasView }))
);
const FavoritesView = lazy(() =>
  import('./components/FavoritesView').then((m) => ({ default: m.FavoritesView }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const OfflineAndAlertsView = lazy(() =>
  import('./components/OfflineAndAlertsView').then((m) => ({ default: m.OfflineAndAlertsView }))
);

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

const ViewFallback: React.FC = () => (
  <div className="mx-auto flex min-h-[55vh] max-w-7xl flex-col items-center justify-center px-4 py-12">
    <div className="h-9 w-9 animate-spin rounded-full border-2 border-zinc-700 border-t-rose-500" />
    <p className="mt-3 text-xs font-medium text-zinc-400">Cargando sección...</p>
  </div>
);

interface CatalogResponse {
  items: AnimeSummary[];
  total: number;
  page: number;
  totalPages: number;
  catalogTotal: number;
  genres: { slug: string; label: string }[];
  years: string[];
  lastSyncAt: string | null;
}

export default function App() {
  const [section, setSection] = useState<AppSection>('catalogo');
  const [newsInitialTab, setNewsInitialTab] = useState<'todas' | 'anime' | 'videojuegos'>('todas');
  const [miListaTab, setMiListaTab] = useState<'favoritos' | 'historial'>('favoritos');
  const [selectedAnime, setSelectedAnime] = useState<AnimeSummary | null>(null);
  const [initialEpSlug, setInitialEpSlug] = useState<string | undefined>(undefined);
  const [initialResumeTime, setInitialResumeTime] = useState<number>(0);

  // Catalog & Advanced Search state
  const [animes, setAnimes] = useState<AnimeSummary[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [genres, setGenres] = useState<{ slug: string; label: string }[]>([]);
  const [years, setYears] = useState<string[]>([]);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedFormat, setSelectedFormat] = useState('Todos');
  const [sortBy, setSortBy] = useState<'recent' | 'year' | 'alpha'>('recent');

  // Client collections
  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => loadFavorites());
  const [history, setHistory] = useState<WatchHistoryItem[]>(() => loadHistory());
  const [seriesNotifs, setSeriesNotifs] = useState<Record<string, SeriesNotificationPref>>(() =>
    loadSeriesNotifs()
  );
  const [globalPush, setGlobalPush] = useState<boolean>(() => getGlobalPushEnabled());

  // Live updates & sync state
  const [updates, setUpdates] = useState<ContentUpdateEvent[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [liveToast, setLiveToast] = useState<ContentUpdateEvent | null>(null);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // Featured items for isolated HeroCarousel
  const [featuredItems, setFeaturedItems] = useState<AnimeSummary[]>([]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const handleTvBack = useCallback((): boolean => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return true;
    }
    if (liveToast) {
      setLiveToast(null);
      return true;
    }
    if (selectedAnime) {
      setSelectedAnime(null);
      return true;
    }
    if (section !== 'catalogo') {
      setSection('catalogo');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    return false;
  }, [liveToast, selectedAnime, section]);

  const isRemoteMode = useTvSpatialNavigation({ onBack: handleTvBack });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 320);
    return () => clearTimeout(t);
  }, [query]);

  const fetchCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (selectedGenre) params.set('genero', selectedGenre);
      if (selectedYear) params.set('anio', selectedYear);
      if (selectedFormat && selectedFormat !== 'Todos') params.set('formato', selectedFormat);
      params.set('sort', sortBy);
      params.set('page', String(page));
      params.set('limit', '24');

      const data = (await apiGetAnimes(params)) as CatalogResponse;
      setAnimes(data.items || []);
      setTotalFiltered(data.total || 0);
      setTotalPages(data.totalPages || 1);
      setCatalogTotal(data.catalogTotal || 0);
      if (data.genres?.length) setGenres(data.genres);
      if (data.years?.length) setYears(data.years);
      if (data.lastSyncAt) setLastSyncAt(data.lastSyncAt);
    } catch {
      // Keep previous cached view if offline
    } finally {
      setLoadingCatalog(false);
    }
  }, [debouncedQuery, selectedGenre, selectedYear, selectedFormat, sortBy, page]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    apiGetFeatured()
      .then((d) => {
        if (d.items?.length) setFeaturedItems(d.items);
      })
      .catch(() => {});
  }, []);

  const activeFeaturedList = useMemo(
    () =>
      featuredItems.length > 0
        ? featuredItems
        : animes.filter((a) => a.poster && a.synopsis && a.synopsis.trim().length > 20).slice(0, 8),
    [featuredItems, animes]
  );

  useEffect(() => {
    apiGetUpdates()
      .then((d) => {
        if (d.updates) setUpdates(d.updates);
        if (d.lastSyncAt) setLastSyncAt(d.lastSyncAt);
      })
      .catch(() => {});

    let sse: EventSource | null = null;
    let cancelled = false;

    hasLiveBackend().then((live) => {
      if (cancelled || !live) return;
      sse = new EventSource(apiPath('/api/events'));
      sse.addEventListener('new-content', (msg) => {
        try {
          const ev = JSON.parse((msg as MessageEvent).data) as ContentUpdateEvent;
          setUpdates((prev) => [ev, ...prev].slice(0, 60));
          setLiveToast(ev);
          fetchCatalog();

          const seriesPref = loadSeriesNotifs()[ev.animeSlug];
          const shouldNotify =
            (seriesPref?.enabled &&
              ((ev.type === 'new-episode' && seriesPref.notifyNewEpisodes) ||
                ev.type === 'new-anime')) ||
            getGlobalPushEnabled();

          if (shouldNotify && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(`Animax Latino: ${ev.animeTitle}`, {
              body:
                ev.type === 'new-episode'
                  ? `Nuevo episodio en español latino: ${ev.episodeTitle || ''}`
                  : 'Nuevo anime agregado con doblaje español latino.',
              icon: appUrl('pwa-192x192.png'),
            });
          }
        } catch {
          // ignore malformed event
        }
      });
    });

    return () => {
      cancelled = true;
      sse?.close();
    };
  }, [fetchCatalog]);

  const handleSelectSection = useCallback((sec: AppSection) => {
    setSelectedAnime(null);
    setSection(sec);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenSearch = useCallback(() => {
    setSelectedAnime(null);
    setSection('catalogo');
    window.setTimeout(() => {
      searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      searchInputRef.current?.focus();
    }, 60);
  }, []);

  const handleOpenAnime = useCallback((anime: AnimeSummary, epSlug?: string, resumeSec = 0) => {
    setSelectedAnime(anime);
    setInitialEpSlug(epSlug);
    setInitialResumeTime(resumeSec);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleToggleFavorite = useCallback((anime: AnimeSummary) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.anime.slug === anime.slug);
      return exists ? removeFavorite(anime.slug) : saveFavorite(anime, 'favorito');
    });
  }, []);

  const handleSetFavoriteCategory = useCallback((anime: AnimeSummary, cat: FavoriteCategory | null) => {
    setFavorites(cat ? saveFavorite(anime, cat) : removeFavorite(anime.slug));
  }, []);

  const handleSaveNotifPref = useCallback((pref: SeriesNotificationPref) => {
    setSeriesNotifs(saveSeriesNotif(pref));
  }, []);

  const handleToggleSeriesNotifQuick = useCallback(
    (anime: AnimeSummary) => {
      const current = seriesNotifs[anime.slug];
      const next: SeriesNotificationPref = current
        ? { ...current, enabled: !current.enabled }
        : {
            slug: anime.slug,
            title: anime.title,
            poster: anime.poster,
            enabled: true,
            notifyNewEpisodes: true,
            notifyServerUpdates: false,
            reminderLabel: 'Inmediata al subirse',
          };
      handleSaveNotifPref(next);
    },
    [seriesNotifs, handleSaveNotifPref]
  );

  const handleRecordHistory = useCallback((item: WatchHistoryItem) => {
    setHistory(upsertWatchHistory(item));
  }, []);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const data = await apiTriggerSync();
      if (data.lastSyncAt) setLastSyncAt(data.lastSyncAt);
      await fetchCatalog();
    } finally {
      setSyncing(false);
    }
  }, [fetchCatalog]);

  const showPushNotice = (msg: string) => {
    setPushNotice(msg);
    window.setTimeout(() => {
      setPushNotice((prev) => (prev === msg ? null : prev));
    }, 5500);
  };

  const handleEnablePushQuick = async () => {
    if (globalPush) {
      setGlobalPush(false);
      setGlobalPushEnabled(false);
      showPushNotice('Avisos de estrenos desactivados.');
      return;
    }

    setGlobalPush(true);
    setGlobalPushEnabled(true);

    if (typeof Notification === 'undefined') {
      showPushNotice('Avisos en la app activados.');
      return;
    }

    try {
      let perm: NotificationPermission = Notification.permission;
      if (perm === 'default' && typeof Notification.requestPermission === 'function') {
        perm = await Notification.requestPermission();
      }

      if (perm === 'granted') {
        try {
          const swReg = await navigator.serviceWorker?.ready;
          if (swReg?.showNotification) {
            await swReg.showNotification('Animax Latino', {
              body: 'Avisos activados para nuevos estrenos en español latino.',
              icon: appUrl('pwa-192x192.png'),
            });
          } else {
            new Notification('Animax Latino', {
              body: 'Avisos activados para nuevos estrenos en español latino.',
              icon: appUrl('pwa-192x192.png'),
            });
          }
        } catch {
          try {
            new Notification('Animax Latino', {
              body: 'Avisos activados para nuevos estrenos en español latino.',
              icon: appUrl('pwa-192x192.png'),
            });
          } catch {
            // Browser/iframe blocked direct Notification constructor
          }
        }
        showPushNotice('Avisos activados para nuevos estrenos.');
      } else {
        showPushNotice('Avisos en la app activados (tu navegador bloqueó notificaciones externas).');
      }
    } catch {
      showPushNotice('Avisos en la app activados.');
    }
  };

  const favoriteMap = useMemo(() => new Map(favorites.map((f) => [f.anime.slug, f.category])), [favorites]);
  const favoriteSlugs = useMemo(() => new Set(favorites.map((f) => f.anime.slug)), [favorites]);

  const hasActiveFilters = Boolean(query || selectedGenre || selectedYear || selectedFormat !== 'Todos');

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#09090d] text-zinc-100 pb-24 md:pb-12 lg:pl-[84px]">
      <TopNav
        activeSection={section}
        onSelectSection={handleSelectSection}
        onOpenSearch={handleOpenSearch}
      />

      {/* Live New Content Toast */}
      {liveToast && (
        <div
          role="status"
          className="fixed right-4 top-16 z-50 flex max-w-sm items-start gap-3 rounded-xl border border-rose-500/40 bg-[#12121a] p-3.5 shadow-xl sm:right-6 sm:top-6"
        >
          <Bell className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white">Nuevo contenido en Español Latino</p>
            <p className="mt-0.5 truncate text-xs text-zinc-300">{liveToast.animeTitle}</p>
            <button
              type="button"
              onClick={() => {
                setLiveToast(null);
                handleOpenAnime({
                  slug: liveToast.animeSlug,
                  title: liveToast.animeTitle,
                  url: `https://latanime.org/anime/${liveToast.animeSlug}`,
                  poster: liveToast.poster,
                  year: liveToast.year,
                  format: 'Serie Latino',
                  genres: [],
                  addedAt: liveToast.createdAt,
                  updatedAt: liveToast.createdAt,
                });
              }}
              className="mt-2 text-xs font-semibold text-rose-400 hover:underline cursor-pointer"
            >
              Ver ahora
            </button>
          </div>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Cerrar aviso"
            className="text-zinc-500 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <Suspense fallback={<ViewFallback />}>
        {selectedAnime ? (
          <AnimeDetailView
            anime={selectedAnime}
            initialEpisodeSlug={initialEpSlug}
            initialResumeTime={initialResumeTime}
            favoriteCategory={favoriteMap.get(selectedAnime.slug)}
            notifPref={seriesNotifs[selectedAnime.slug]}
            historyItems={history}
            onBack={() => setSelectedAnime(null)}
            onSetFavoriteCategory={handleSetFavoriteCategory}
            onSaveNotifPref={handleSaveNotifPref}
            onRecordHistory={handleRecordHistory}
          />
        ) : section === 'doramas' ? (
          <DoramasView historyItems={history} onRecordHistory={handleRecordHistory} />
        ) : section === 'canales' ? (
          <TvChannelsView />
        ) : section === 'radios' ? (
          <RadiosView />
        ) : section === 'noticias' ? (
          <NoticiasView key={newsInitialTab} initialTab={newsInitialTab} />
        ) : section === 'milista' ? (
          <div>
            <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-10">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#12121a] p-1 sm:inline-flex">
                <button
                  type="button"
                  onClick={() => setMiListaTab('favoritos')}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    miListaTab === 'favoritos' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Bookmark className="h-4 w-4" />
                  <span>Favoritos ({favorites.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMiListaTab('historial')}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    miListaTab === 'historial' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Clock className="h-4 w-4" />
                  <span>Historial ({history.length})</span>
                </button>
              </div>
            </div>

            {miListaTab === 'favoritos' ? (
              <FavoritesView
                favorites={favorites}
                seriesNotifs={seriesNotifs}
                onOpenAnime={(a) => handleOpenAnime(a)}
                onChangeCategory={(a, cat) => handleSetFavoriteCategory(a, cat)}
                onRemoveFavorite={(slug) => setFavorites(removeFavorite(slug))}
                onToggleSeriesNotif={handleToggleSeriesNotifQuick}
                onBrowseCatalog={() => setSection('catalogo')}
              />
            ) : (
              <HistoryView
                history={history}
                onResumeEpisode={(h) =>
                  handleOpenAnime(
                    {
                      slug: h.animeSlug,
                      title: h.animeTitle,
                      url: `https://latanime.org/anime/${h.animeSlug}`,
                      poster: h.poster,
                      year: '2025',
                      format: 'Serie Latino',
                      genres: [],
                      addedAt: h.watchedAt,
                      updatedAt: h.watchedAt,
                    },
                    h.epSlug,
                    h.positionSeconds
                  )
                }
                onRemoveItem={(epSlug) => setHistory(removeWatchHistoryItem(epSlug))}
                onClearAll={() => setHistory(clearWatchHistory())}
                onBrowseCatalog={() => setSection('catalogo')}
              />
            )}
          </div>
        ) : section === 'offline' ? (
          <OfflineAndAlertsView
            updates={updates}
            lastSyncAt={lastSyncAt}
            globalPushEnabled={globalPush}
            seriesNotifs={seriesNotifs}
            onToggleGlobalPush={(val) => {
              setGlobalPush(val);
              setGlobalPushEnabled(val);
            }}
            onSaveSeriesNotif={handleSaveNotifPref}
            onSyncNow={handleSyncNow}
            onOpenAnimeSlug={(slug, title, poster) =>
              handleOpenAnime({
                slug,
                title,
                url: `https://latanime.org/anime/${slug}`,
                poster,
                year: '2026',
                format: 'Serie Latino',
                genres: [],
                addedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              })
            }
          />
        ) : (
          /* 10-Foot TV Box Catalog Showcase */
          <main>
            <section className="relative overflow-hidden border-b border-white/10">
              <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8 lg:px-10">
                <HeroCarousel
                  items={activeFeaturedList}
                  favoriteSlugs={favoriteSlugs}
                  onOpenAnime={(a) => handleOpenAnime(a)}
                  onToggleFavorite={handleToggleFavorite}
                  onExplore={handleOpenSearch}
                />

                {/* 4 TV Box Quick-Launch Tiles */}
                <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => handleSelectSection('doramas')}
                    className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12121a] px-4 py-3.5 text-left transition-colors hover:border-rose-500/50 hover:bg-[#171722] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate lg:text-base">
                        Doramas Latino
                      </p>
                      <p className="text-xs text-zinc-400 truncate">
                        Coreanos, chinos y japoneses
                      </p>
                    </div>
                    <Clapperboard className="h-6 w-6 shrink-0 text-emerald-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectSection('canales')}
                    className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12121a] px-4 py-3.5 text-left transition-colors hover:border-rose-500/50 hover:bg-[#171722] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate lg:text-base">
                        Canales TV 24/7
                      </p>
                      <p className="text-xs text-zinc-400 truncate">Anime y caricaturas en vivo</p>
                    </div>
                    <Tv className="h-6 w-6 shrink-0 text-amber-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectSection('radios')}
                    className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12121a] px-4 py-3.5 text-left transition-colors hover:border-rose-500/50 hover:bg-[#171722] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate lg:text-base">
                        Radios Anime
                      </p>
                      <p className="text-xs text-zinc-400 truncate">Emisoras de todo el mundo</p>
                    </div>
                    <Radio className="h-6 w-6 shrink-0 text-sky-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNewsInitialTab('todas');
                      handleSelectSection('noticias');
                    }}
                    className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12121a] px-4 py-3.5 text-left transition-colors hover:border-rose-500/50 hover:bg-[#171722] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white truncate lg:text-base">
                        Info y Estrenos
                      </p>
                      <p className="text-xs text-zinc-400 truncate">Anime y videojuegos al día</p>
                    </div>
                    <Newspaper className="h-6 w-6 shrink-0 text-rose-500" />
                  </button>
                </div>
              </div>
            </section>

            {/* TV Continue Watching Shelf */}
            {history.length > 0 && !hasActiveFilters && page === 1 && (
              <section className="mx-auto max-w-7xl px-4 pt-7 sm:px-6 lg:px-10">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-display text-lg font-bold text-white sm:text-xl">
                    Seguir viendo
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setMiListaTab('historial');
                      handleSelectSection('milista');
                    }}
                    className="text-xs font-semibold text-rose-400 hover:underline cursor-pointer"
                  >
                    Ver historial completo
                  </button>
                </div>

                <div className="no-scrollbar mt-3.5 flex gap-4 overflow-x-auto pb-2">
                  {history.slice(0, 10).map((item) => {
                    const pct =
                      item.durationSeconds > 0
                        ? Math.min(100, Math.round((item.positionSeconds / item.durationSeconds) * 100))
                        : 0;
                    return (
                      <button
                        key={item.epSlug}
                        type="button"
                        onClick={() =>
                          handleOpenAnime(
                            {
                              slug: item.animeSlug,
                              title: item.animeTitle,
                              url: `https://latanime.org/anime/${item.animeSlug}`,
                              poster: item.poster,
                              year: '2025',
                              format: 'Serie Latino',
                              genres: [],
                              addedAt: item.watchedAt,
                              updatedAt: item.watchedAt,
                            },
                            item.epSlug,
                            item.positionSeconds
                          )
                        }
                        className="group flex w-60 shrink-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12121a] text-left transition-colors hover:border-rose-500/50 sm:w-64 cursor-pointer"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-zinc-900">
                          <img
                            src={getProxiedImage(item.poster)}
                            alt={item.animeTitle}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                            }}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-85 transition-opacity group-hover:opacity-100">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg">
                              <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                            </span>
                          </div>
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-800">
                            <div className="h-full bg-rose-500" style={{ width: `${pct}%` }} />
                          </div>
                        </div>

                        <div className="p-3">
                          <p className="truncate font-display text-sm font-semibold text-white group-hover:text-rose-400">
                            {item.animeTitle}
                          </p>
                          <p className="mt-0.5 truncate font-mono-num text-xs text-zinc-400">
                            Ep. {item.epNumber} · {formatTimeSeconds(item.positionSeconds)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Advanced Search & Filter Workspace Toolbar */}
            <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
              <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-400 sm:text-sm">
                  <span className="font-display text-lg font-bold text-white sm:text-xl">
                    Catálogo Español Latino
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num text-zinc-300">{catalogTotal} series</span>
                  {lastSyncAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num whitespace-nowrap text-zinc-400">
                        Actualizado{' '}
                        {new Date(lastSyncAt).toLocaleTimeString('es-MX', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleEnablePushQuick}
                    className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      globalPush
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                        : 'border-white/10 bg-[#12121a] text-zinc-200 hover:bg-white/5'
                    }`}
                  >
                    <Bell className={`h-4 w-4 ${globalPush ? 'text-emerald-400' : 'text-rose-500'}`} />
                    <span>{globalPush ? 'Avisos activos' : 'Activar avisos'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSyncNow}
                    disabled={syncing}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/10 bg-[#12121a] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Actualizando...' : 'Sincronizar'}</span>
                  </button>
                </div>
              </div>

              {pushNotice && (
                <p role="status" className="mt-2 text-xs font-medium text-emerald-400">
                  {pushNotice}
                </p>
              )}

              {/* TV-Ready Filter Bar */}
              <div className="mt-4 grid gap-2.5 rounded-xl border border-white/10 bg-[#12121a] p-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="relative sm:col-span-2 lg:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar título, sinopsis o temática..."
                    className="min-h-[44px] w-full rounded-lg border border-white/10 bg-[#09090d] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                  />
                </div>

                <select
                  value={selectedGenre}
                  onChange={(e) => {
                    setSelectedGenre(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filtrar por género"
                  className="min-h-[44px] rounded-lg border border-white/10 bg-[#09090d] px-3 py-2 text-sm text-zinc-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="">Todos los géneros</option>
                  {genres.map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.label}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filtrar por año de estreno"
                  className="min-h-[44px] rounded-lg border border-white/10 bg-[#09090d] px-3 py-2 text-sm text-zinc-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="">Todos los años</option>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      Estreno {y}
                    </option>
                  ))}
                </select>

                <div className="flex gap-2">
                  <select
                    value={selectedFormat}
                    onChange={(e) => {
                      setSelectedFormat(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filtrar por formato"
                    className="min-h-[44px] w-1/2 rounded-lg border border-white/10 bg-[#09090d] px-2.5 py-2 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none sm:text-sm"
                  >
                    <option value="Todos">Formato</option>
                    <option value="Serie Latino">Series</option>
                    <option value="Película Latino">Películas</option>
                    <option value="OVA Latino">OVAs</option>
                    <option value="Latino Sin Censura">Sin Censura</option>
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'recent' | 'year' | 'alpha')}
                    aria-label="Ordenar catálogo"
                    className="min-h-[44px] w-1/2 rounded-lg border border-white/10 bg-[#09090d] px-2.5 py-2 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none sm:text-sm"
                  >
                    <option value="recent">Recientes</option>
                    <option value="year">Por año</option>
                    <option value="alpha">A - Z</option>
                  </select>
                </div>
              </div>

              {hasActiveFilters && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="font-mono-num">
                    Mostrando {totalFiltered} resultados en español latino
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setDebouncedQuery('');
                      setSelectedGenre('');
                      setSelectedYear('');
                      setSelectedFormat('Todos');
                      setPage(1);
                    }}
                    className="font-medium text-rose-400 hover:underline cursor-pointer"
                  >
                    Limpiar filtros
                  </button>
                </div>
              )}

              {/* Catalog Grid */}
              {loadingCatalog ? (
                <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="animate-pulse">
                      <div className="aspect-[3/4] rounded-xl bg-[#12121a]" />
                      <div className="mt-2.5 h-4 w-4/5 rounded bg-[#12121a]" />
                      <div className="mt-1.5 h-3 w-1/2 rounded bg-[#12121a]" />
                    </div>
                  ))}
                </div>
              ) : animes.length === 0 ? (
                <div className="mt-10 rounded-xl border border-white/10 bg-[#12121a] p-10 text-center">
                  <p className="font-display text-lg font-semibold text-white">
                    No se encontraron animes con esos filtros
                  </p>
                  <p className="mt-1 text-sm text-zinc-400">
                    Prueba otro género, año de estreno o término de búsqueda.
                  </p>
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                  {animes.map((anime) => (
                    <AnimeCard
                      key={anime.slug}
                      anime={anime}
                      isFavorite={favoriteMap.has(anime.slug)}
                      onOpen={handleOpenAnime}
                      onToggleFavorite={handleToggleFavorite}
                    />
                  ))}
                </div>
              )}

              {totalPages > 1 && (
                <div className="mt-10 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => {
                      setPage((p) => Math.max(1, p - 1));
                      window.scrollTo({ top: 340, behavior: 'smooth' });
                    }}
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#12121a] px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Anterior</span>
                  </button>
                  <span className="font-mono-num text-xs text-zinc-400">
                    Página {page} de {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => {
                      setPage((p) => Math.min(totalPages, p + 1));
                      window.scrollTo({ top: 340, behavior: 'smooth' });
                    }}
                    className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#12121a] px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Siguiente</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </section>
          </main>
        )}
      </Suspense>

      <footer className="mt-12 border-t border-white/10 py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-zinc-500 sm:px-6 lg:px-10">
          <div className="flex items-center gap-2.5">
            <img
              src={appUrl('assets/logos/animax-latino.png?v=3')}
              alt="Animax"
              className="h-5 w-auto object-contain"
            />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => handleSelectSection('catalogo')} className="hover:text-zinc-300 cursor-pointer">
              Catálogo Latino
            </button>
            <button type="button" onClick={() => handleSelectSection('doramas')} className="hover:text-zinc-300 cursor-pointer">
              Doramas Latino
            </button>
            <button type="button" onClick={() => handleSelectSection('canales')} className="hover:text-zinc-300 cursor-pointer">
              Canales TV
            </button>
            <button type="button" onClick={() => handleSelectSection('radios')} className="hover:text-zinc-300 cursor-pointer">
              Radios Anime
            </button>
            <button type="button" onClick={() => handleSelectSection('noticias')} className="hover:text-zinc-300 cursor-pointer">
              Info Anime y Videojuegos
            </button>
            <button type="button" onClick={() => handleSelectSection('offline')} className="hover:text-zinc-300 cursor-pointer">
              Modo Offline y Push
            </button>
          </div>
        </div>
      </footer>

      {/* Active TV Remote Control Hint (only shown when navigating via D-Pad / Remote) */}
      {isRemoteMode && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 hidden lg:flex items-center gap-3 rounded-xl border border-white/15 bg-[#12121a]/95 px-4 py-2 text-xs text-zinc-300 shadow-2xl backdrop-blur"
        >
          <span>Flechas: Mover</span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span>OK: Abrir</span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span>Atrás/Esc: Volver</span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span>CH±: Canal/Ep</span>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
