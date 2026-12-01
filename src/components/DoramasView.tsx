import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Download,
  ExternalLink,
  Play,
  RefreshCw,
  Search,
  Server,
} from 'lucide-react';
import {
  apiGetDoramaDetail,
  apiGetDoramaEpisodeStreams,
  apiGetDoramas,
  apiSyncDoramas,
} from '../lib/staticApi';
import { appUrl, FALLBACK_POSTER_URL, getProxiedImage } from '../lib/storage';
import { TV_CHANNEL_EVENT } from '../lib/tvNavigation';
import type {
  DoramaDetail,
  DoramaOrigin,
  DoramaSummary,
  EpisodeStreamResponse,
  EpisodeSummary,
  VerifiedServer,
  WatchHistoryItem,
} from '../types';
import { CommentsSection } from './CommentsSection';
import { NativeVideoPlayer } from './NativeVideoPlayer';

interface DoramasResponse {
  items: DoramaSummary[];
  total: number;
  page: number;
  totalPages: number;
  catalogTotal: number;
  originCounts: Record<string, number>;
  genres: { slug: string; label: string }[];
  years: string[];
  lastSyncAt: string | null;
}

interface DoramasViewProps {
  historyItems: WatchHistoryItem[];
  onRecordHistory: (item: WatchHistoryItem) => void;
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;
const DORAMAS_BANNER_LOGO = appUrl('assets/logos/animax-doramas.png');

const ORIGIN_TABS: ('Todos' | DoramaOrigin)[] = [
  'Todos',
  'Corea (K-Drama)',
  'China (C-Drama)',
  'Japón (J-Drama)',
  'Película Latino',
  'Asia & Otros',
];

export const DoramasView: React.FC<DoramasViewProps> = ({ historyItems, onRecordHistory }) => {
  const [doramas, setDoramas] = useState<DoramaSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [originCounts, setOriginCounts] = useState<Record<string, number>>({});
  const [genres, setGenres] = useState<{ slug: string; label: string }[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedOrigin, setSelectedOrigin] = useState<'Todos' | DoramaOrigin>('Todos');
  const [selectedGenre, setSelectedGenre] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'year' | 'alpha'>('recent');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Detail & player state
  const [selectedDorama, setSelectedDorama] = useState<DoramaSummary | null>(null);
  const [detail, setDetail] = useState<DoramaDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeEp, setActiveEp] = useState<EpisodeSummary | null>(null);
  const [streamData, setStreamData] = useState<EpisodeStreamResponse | null>(null);
  const [loadingServers, setLoadingServers] = useState(false);
  const [selectedServer, setSelectedServer] = useState<VerifiedServer | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 320);
    return () => clearTimeout(t);
  }, [query]);

  const fetchDoramas = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (selectedOrigin && selectedOrigin !== 'Todos') params.set('origen', selectedOrigin);
      if (selectedGenre) params.set('genero', selectedGenre);
      if (selectedYear) params.set('anio', selectedYear);
      params.set('sort', sortBy);
      params.set('page', String(page));
      params.set('limit', '24');

      const data = (await apiGetDoramas(params)) as DoramasResponse;
      setDoramas(data.items || []);
      setTotalFiltered(data.total || 0);
      setTotalPages(data.totalPages || 1);
      setCatalogTotal(data.catalogTotal || 0);
      if (data.originCounts) setOriginCounts(data.originCounts);
      if (data.genres?.length) setGenres(data.genres);
      if (data.years?.length) setYears(data.years);
      if (data.lastSyncAt) setLastSyncAt(data.lastSyncAt);
    } catch {
      // keep previous list if transient error
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, selectedOrigin, selectedGenre, selectedYear, sortBy, page]);

  useEffect(() => {
    fetchDoramas();
  }, [fetchDoramas]);

  const handleSyncDoramas = async () => {
    setSyncing(true);
    try {
      const data = await apiSyncDoramas();
      if (data.lastSyncAt) setLastSyncAt(data.lastSyncAt);
      await fetchDoramas();
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!selectedDorama) return;
    let active = true;
    setLoadingDetail(true);
    setDetail(null);
    setActiveEp(null);
    setStreamData(null);
    setSelectedServer(null);

    apiGetDoramaDetail(selectedDorama.slug)
      .then((data) => {
        if (!active) return;
        const resolved = data || { ...selectedDorama, episodes: [] };
        setDetail(resolved);
        if (resolved.episodes?.length) {
          setActiveEp(resolved.episodes[0]);
        }
      })
      .catch(() => {
        if (active) setDetail({ ...selectedDorama, episodes: [] });
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });

    return () => {
      active = false;
    };
  }, [selectedDorama?.slug]);

  useEffect(() => {
    if (!activeEp) return;
    let active = true;
    setLoadingServers(true);
    setServerError(null);
    setStreamData(null);
    setSelectedServer(null);

    apiGetDoramaEpisodeStreams(activeEp.slug, activeEp.url)
      .then((data: EpisodeStreamResponse) => {
        if (!active) return;
        setStreamData(data);
        if (data.servers && data.servers.length > 0) {
          setSelectedServer(data.servers[0]);
        } else {
          setServerError(
            data.downloads?.length
              ? 'No hay servidor de streaming directo activo para este episodio en este entorno; usa las opciones externas abajo.'
              : 'No se encontraron servidores disponibles para este episodio en este momento.'
          );
        }
      })
      .catch(() => {
        if (active) setServerError('Error verificando los servidores del dorama.');
      })
      .finally(() => {
        if (active) setLoadingServers(false);
      });

    return () => {
      active = false;
    };
  }, [activeEp?.slug]);

  const handleFallbackNextServer = () => {
    if (!streamData || !selectedServer) return;
    const idx = streamData.servers.findIndex((s) => s.id === selectedServer.id);
    if (idx >= 0 && idx + 1 < streamData.servers.length) {
      setSelectedServer(streamData.servers[idx + 1]);
    }
  };

  const historyMap = new Map(historyItems.map((h) => [h.epSlug, h]));

  const activeEpIdx =
    activeEp && detail?.episodes.length
      ? detail.episodes.findIndex((e) => e.slug === activeEp.slug)
      : -1;
  const hasNextEp = Boolean(detail?.episodes.length && activeEpIdx >= 0 && activeEpIdx + 1 < detail.episodes.length);

  const handleGoNextEpisode = () => {
    if (!detail?.episodes.length || activeEpIdx < 0 || activeEpIdx + 1 >= detail.episodes.length) return;
    setActiveEp(detail.episodes[activeEpIdx + 1]);
  };

  useEffect(() => {
    if (!selectedDorama) return;
    const onStep = (e: Event) => {
      const delta = (e as CustomEvent<{ delta: -1 | 1 }>).detail?.delta;
      if (!detail?.episodes.length || activeEpIdx < 0) return;
      const targetIdx = activeEpIdx + (delta === 1 ? 1 : -1);
      if (targetIdx >= 0 && targetIdx < detail.episodes.length) {
        setActiveEp(detail.episodes[targetIdx]);
      }
    };
    window.addEventListener(TV_CHANNEL_EVENT, onStep);
    return () => window.removeEventListener(TV_CHANNEL_EVENT, onStep);
  }, [selectedDorama, detail?.episodes, activeEpIdx]);

  if (selectedDorama) {
    const displayInfo = detail || selectedDorama;
    const activeHistory = activeEp ? historyMap.get(activeEp.slug) : undefined;
    const resumeAt = activeHistory?.positionSeconds || 0;

    return (
      <div className="mx-auto w-full max-w-7xl overflow-x-hidden px-4 py-5 sm:px-6 sm:py-6 lg:px-10">
        <button
          type="button"
          onClick={() => {
            setSelectedDorama(null);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-zinc-400 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a Doramas Latino</span>
        </button>

        {/* Dorama Header */}
        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr] items-start">
          <div className="mx-auto w-40 sm:w-48 lg:w-full overflow-hidden rounded-xl border border-white/10 bg-[#12121a]">
            <img
              src={getProxiedImage(displayInfo.poster)}
              alt={displayInfo.title}
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
              }}
              className="aspect-[3/4] w-full object-cover"
            />
          </div>

          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight text-white sm:text-3xl text-balance">
              {displayInfo.title}
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span className="font-semibold text-rose-400">Doblaje Español Latino</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-sky-400">{displayInfo.origin}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num text-amber-400">{displayInfo.year}</span>
              <span aria-hidden="true">·</span>
              <span>{displayInfo.format}</span>
              {displayInfo.genres.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{displayInfo.genres.join(' / ')}</span>
                </>
              )}
            </div>

            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-zinc-300">
              {displayInfo.synopsis || 'Dorama disponible con audio oficial en español latino.'}
            </p>
          </div>
        </div>

        {/* Player + Episode Selector Split */}
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px] items-start">
          <div className="min-w-0 w-full">
            {activeEp ? (
              <>
                {loadingServers ? (
                  <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-white/10 bg-[#12121a]">
                    <div className="h-9 w-9 animate-spin rounded-full border-2 border-zinc-700 border-t-rose-500" />
                    <p className="mt-3 px-4 text-center text-xs text-zinc-400">
                      Verificando servidores de dorama en español latino...
                    </p>
                  </div>
                ) : selectedServer ? (
                  <NativeVideoPlayer
                    key={`dorama-${activeEp.slug}-${selectedServer.id}`}
                    title={activeEp.title}
                    subtitle={`${displayInfo.title} · Audio Latino`}
                    poster={getProxiedImage(activeEp.thumbnail || displayInfo.poster)}
                    streamUrl={selectedServer.streamUrl}
                    qualities={selectedServer.qualities}
                    epSlug={activeEp.slug}
                    animeSlug={displayInfo.slug}
                    animeTitle={displayInfo.title}
                    epNumber={activeEp.number}
                    initialTime={resumeAt}
                    supportsOffline={false}
                    hasFallbackServer={
                      Boolean(
                        streamData &&
                          streamData.servers.findIndex((s) => s.id === selectedServer.id) + 1 <
                            streamData.servers.length
                      )
                    }
                    onStreamError={handleFallbackNextServer}
                    onNextEpisode={hasNextEp ? handleGoNextEpisode : undefined}
                    onEnded={hasNextEp ? handleGoNextEpisode : undefined}
                    onProgress={(pos, dur) => {
                      onRecordHistory({
                        animeSlug: displayInfo.slug,
                        animeTitle: displayInfo.title,
                        poster: displayInfo.poster,
                        epSlug: activeEp.slug,
                        epNumber: activeEp.number,
                        epTitle: activeEp.title,
                        positionSeconds: pos,
                        durationSeconds: dur,
                        watchedAt: new Date().toISOString(),
                      });
                    }}
                  />
                ) : (
                  <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-white/10 bg-[#12121a] p-6 text-center">
                    <p className="text-sm text-zinc-300">
                      {serverError || 'Selecciona un episodio de la lista para reproducir.'}
                    </p>
                  </div>
                )}

                {streamData && streamData.servers.length > 0 && (
                  <div className="mt-4 flex w-full flex-col gap-2.5 rounded-xl border border-white/10 bg-[#12121a] p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-3.5">
                    <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                      <Server className="h-4 w-4 shrink-0 text-rose-500" />
                      <span>Servidores verificados activos:</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {streamData.servers.map((srv) => {
                        const active = selectedServer?.id === srv.id;
                        return (
                          <button
                            key={srv.id}
                            type="button"
                            onClick={() => setSelectedServer(srv)}
                            className={`inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-rose-600 text-white'
                                : 'border border-white/10 bg-[#09090d] text-zinc-300 hover:bg-white/5'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            <span className="break-words">{srv.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {streamData && streamData.downloads && streamData.downloads.length > 0 && (
                  <div className="mt-3 flex w-full flex-col gap-2.5 rounded-xl border border-white/10 bg-[#12121a] p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-3.5">
                    <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                      <Download className="h-4 w-4 shrink-0 text-amber-400" />
                      <span>Enlaces externos de descarga:</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {streamData.downloads.map((dl) => (
                        <a
                          key={dl.id}
                          href={dl.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-[#09090d] px-3 py-1.5 text-left text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-300"
                        >
                          <Download className="h-3.5 w-3.5 shrink-0" />
                          <span className="break-words">{dl.label}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <CommentsSection epSlug={activeEp.slug} epTitle={activeEp.title} />
              </>
            ) : (
              <div className="flex aspect-video w-full items-center justify-center rounded-xl border border-white/10 bg-[#12121a] p-8 text-center">
                <p className="text-sm text-zinc-400">
                  {loadingDetail
                    ? 'Cargando episodios en español latino...'
                    : 'Este dorama aún no tiene episodios indexados.'}
                </p>
              </div>
            )}
          </div>

          {/* Episode List Sidebar */}
          <aside className="min-w-0 w-full rounded-xl border border-white/10 bg-[#12121a] p-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="font-display text-base font-semibold text-white">Episodios</h2>
              <span className="font-mono-num text-xs text-zinc-400">
                {detail?.episodes.length ?? 0} caps
              </span>
            </div>

            <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pr-1">
              {loadingDetail ? (
                <p className="py-6 text-center text-xs text-zinc-500">Cargando lista de capítulos...</p>
              ) : !detail?.episodes.length ? (
                <p className="py-6 text-center text-xs text-zinc-500">Sin episodios disponibles.</p>
              ) : (
                detail.episodes.map((ep) => {
                  const isActive = activeEp?.slug === ep.slug;
                  const hist = historyMap.get(ep.slug);
                  const pct =
                    hist && hist.durationSeconds > 0
                      ? Math.min(100, Math.round((hist.positionSeconds / hist.durationSeconds) * 100))
                      : 0;

                  return (
                    <button
                      key={ep.slug}
                      type="button"
                      onClick={() => setActiveEp(ep)}
                      className={`flex min-h-[56px] w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'border-rose-500/50 bg-rose-600/15'
                          : 'border-white/5 bg-[#09090d] hover:border-white/15'
                      }`}
                    >
                      <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md bg-zinc-900">
                        <img
                          src={getProxiedImage(ep.thumbnail || displayInfo.poster)}
                          alt={ep.title}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                          }}
                          className="h-full w-full object-cover"
                        />
                        {isActive && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                            <Play className="h-4 w-4 text-rose-400 fill-current" />
                          </div>
                        )}
                        {pct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-800">
                            <div className="h-full bg-rose-500" style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <span className="font-mono-num text-xs font-semibold text-rose-400">
                          Ep. {ep.number}
                        </span>
                        <p className="mt-0.5 truncate text-xs text-zinc-200">{ep.title}</p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl overflow-x-hidden px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#12121a] p-5 sm:p-8">
        <div className="absolute inset-0 bg-gradient-to-r from-rose-950/35 via-[#12121a] to-sky-950/30" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <img
              src={DORAMAS_BANNER_LOGO}
              alt="Animax Doramas"
              className="hidden h-14 w-auto object-contain sm:block drop-shadow-lg"
            />
            <div>
              <h1 className="font-display text-2xl font-bold text-white sm:text-3xl text-balance">
                Doramas en Español Latino
              </h1>
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
                Series y películas coreanas (K-Drama), chinas (C-Drama) y japonesas (J-Drama) dobladas al español latino con servidores verificados dentro de la app.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSyncDoramas}
            disabled={syncing}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#09090d]/90 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Sincronizando...' : 'Actualizar Doramas'}</span>
          </button>
        </div>
      </div>

      {/* Origin Tabs (K-Drama, C-Drama, J-Drama, Películas) */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {ORIGIN_TABS.map((origin) => {
          const active = selectedOrigin === origin;
          const count = origin === 'Todos' ? catalogTotal : originCounts[origin] || 0;
          return (
            <button
              key={origin}
              type="button"
              onClick={() => {
                setSelectedOrigin(origin);
                setPage(1);
              }}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-rose-600 text-white'
                  : 'border border-white/10 bg-[#12121a] text-zinc-300 hover:bg-white/5'
              }`}
            >
              <span>{origin}</span>
              {count > 0 && (
                <span className={`font-mono-num text-[11px] ${active ? 'text-rose-100' : 'text-zinc-400'}`}>
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search & Filters */}
      <div className="mt-4 grid gap-3 rounded-xl border border-white/10 bg-[#12121a] p-3.5 sm:grid-cols-2 sm:p-4 lg:grid-cols-4">
        <div className="relative sm:col-span-2 lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar dorama coreano, chino o japonés en español latino..."
            className="min-h-[44px] w-full rounded-lg border border-white/10 bg-[#09090d] py-2.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
          />
        </div>

        <select
          value={selectedGenre}
          onChange={(e) => {
            setSelectedGenre(e.target.value);
            setPage(1);
          }}
          aria-label="Filtrar por género"
          className="min-h-[44px] rounded-lg border border-white/10 bg-[#09090d] px-3 py-2.5 text-sm text-zinc-200 focus:border-rose-500 focus:outline-none"
        >
          <option value="">Todos los géneros</option>
          {genres.map((g) => (
            <option key={g.slug} value={g.slug}>
              {g.label}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <select
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(e.target.value);
              setPage(1);
            }}
            aria-label="Filtrar por año"
            className="min-h-[44px] w-1/2 rounded-lg border border-white/10 bg-[#09090d] px-2.5 py-2.5 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
          >
            <option value="">Año</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'year' | 'alpha')}
            aria-label="Ordenar doramas"
            className="min-h-[44px] w-1/2 rounded-lg border border-white/10 bg-[#09090d] px-2.5 py-2.5 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
          >
            <option value="recent">Recientes</option>
            <option value="year">Por año</option>
            <option value="alpha">A - Z</option>
          </select>
        </div>
      </div>

      {/* Meta line */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-xs text-zinc-400 sm:justify-between sm:text-left">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span className="font-mono-num text-zinc-300">
            {totalFiltered} doramas en español latino
          </span>
          {lastSyncAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num whitespace-nowrap">
                Sincronizado{' '}
                {new Date(lastSyncAt).toLocaleTimeString('es-MX', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </>
          )}
        </div>
        {(query || selectedOrigin !== 'Todos' || selectedGenre || selectedYear) && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setDebouncedQuery('');
              setSelectedOrigin('Todos');
              setSelectedGenre('');
              setSelectedYear('');
              setPage(1);
            }}
            className="font-medium text-rose-400 hover:underline cursor-pointer"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      {/* Doramas Poster Grid */}
      {loading ? (
        <div className="mt-6 grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="animate-pulse">
              <div className="aspect-[3/4] rounded-xl bg-[#12121a]" />
              <div className="mt-2.5 h-4 w-4/5 rounded bg-[#12121a]" />
              <div className="mt-1.5 h-3 w-1/2 rounded bg-[#12121a]" />
            </div>
          ))}
        </div>
      ) : doramas.length === 0 ? (
        <div className="mt-10 rounded-xl border border-white/10 bg-[#12121a] p-10 text-center">
          <Clapperboard className="mx-auto h-10 w-10 text-zinc-600" />
          <p className="mt-3 font-display text-lg font-semibold text-white">
            No se encontraron doramas con esos filtros
          </p>
          <p className="mt-1 text-sm text-zinc-400">
            Prueba cambiar la categoría de país o actualizar el catálogo.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 sm:gap-x-4 md:grid-cols-4 lg:grid-cols-6">
          {doramas.map((dorama) => (
            <article key={dorama.slug} className="tv-grid-item group flex flex-col">
              <button
                type="button"
                onClick={() => {
                  setSelectedDorama(dorama);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-white/10 bg-[#12121a] text-left cursor-pointer"
              >
                <img
                  src={getProxiedImage(dorama.poster)}
                  alt={dorama.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                  }}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent p-2.5 pt-8">
                  <span className="inline-block rounded bg-rose-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Latino
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedDorama(dorama);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="mt-2.5 text-left cursor-pointer"
              >
                <h2 className="line-clamp-2 font-display text-sm font-semibold leading-snug text-zinc-100 group-hover:text-rose-400">
                  {dorama.title}
                </h2>
              </button>

              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-400 truncate">
                <span className="font-mono-num text-amber-400">{dorama.year}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{dorama.origin}</span>
              </div>
            </article>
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
              window.scrollTo({ top: 180, behavior: 'smooth' });
            }}
            className="inline-flex min-h-[42px] items-center gap-1 rounded-lg border border-white/10 bg-[#12121a] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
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
              window.scrollTo({ top: 180, behavior: 'smooth' });
            }}
            className="inline-flex min-h-[42px] items-center gap-1 rounded-lg border border-white/10 bg-[#12121a] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <span>Siguiente</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
