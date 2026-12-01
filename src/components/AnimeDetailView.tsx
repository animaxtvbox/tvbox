import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Bookmark,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Play,
  Server,
  WifiOff,
} from 'lucide-react';
import { listOfflineEpisodes } from '../lib/offlineStorage';
import { apiGetAnimeDetail, apiGetEpisodeStreams } from '../lib/staticApi';
import { FALLBACK_POSTER_URL, getProxiedImage } from '../lib/storage';
import { TV_CHANNEL_EVENT } from '../lib/tvNavigation';
import type {
  AnimeDetail,
  AnimeSummary,
  EpisodeStreamResponse,
  EpisodeSummary,
  FavoriteCategory,
  SeriesNotificationPref,
  VerifiedServer,
  WatchHistoryItem,
} from '../types';
import { CommentsSection } from './CommentsSection';
import { NativeVideoPlayer } from './NativeVideoPlayer';

interface AnimeDetailViewProps {
  anime: AnimeSummary;
  initialEpisodeSlug?: string;
  initialResumeTime?: number;
  favoriteCategory?: FavoriteCategory;
  notifPref?: SeriesNotificationPref;
  historyItems: WatchHistoryItem[];
  onBack: () => void;
  onSetFavoriteCategory: (anime: AnimeSummary, category: FavoriteCategory | null) => void;
  onSaveNotifPref: (pref: SeriesNotificationPref) => void;
  onRecordHistory: (item: WatchHistoryItem) => void;
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

const SHELF_LABELS: { id: FavoriteCategory; label: string }[] = [
  { id: 'viendo', label: 'Viendo ahora' },
  { id: 'pendiente', label: 'Por ver' },
  { id: 'completado', label: 'Completado' },
  { id: 'favorito', label: 'Favorito' },
];

export const AnimeDetailView: React.FC<AnimeDetailViewProps> = ({
  anime,
  initialEpisodeSlug,
  initialResumeTime = 0,
  favoriteCategory,
  notifPref,
  historyItems,
  onBack,
  onSetFavoriteCategory,
  onSaveNotifPref,
  onRecordHistory,
}) => {
  const [detail, setDetail] = useState<AnimeDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [activeEp, setActiveEp] = useState<EpisodeSummary | null>(null);
  const [streamData, setStreamData] = useState<EpisodeStreamResponse | null>(null);
  const [loadingServers, setLoadingServers] = useState(false);
  const [selectedServer, setSelectedServer] = useState<VerifiedServer | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [offlineSlugs, setOfflineSlugs] = useState<Set<string>>(new Set());
  const [showNotifConfig, setShowNotifConfig] = useState(false);

  const currentNotif: SeriesNotificationPref = notifPref || {
    slug: anime.slug,
    title: anime.title,
    poster: anime.poster,
    enabled: false,
    notifyNewEpisodes: true,
    notifyServerUpdates: false,
    reminderLabel: 'Al estrenarse nuevo episodio',
  };

  useEffect(() => {
    listOfflineEpisodes().then((rows) => {
      setOfflineSlugs(new Set(rows.map((r) => r.epSlug)));
    });
  }, [activeEp]);

  useEffect(() => {
    let active = true;
    setLoadingDetail(true);
    apiGetAnimeDetail(anime.slug)
      .then((data) => {
        if (!active) return;
        const resolved = data || { ...anime, episodes: [] };
        setDetail(resolved);
        if (resolved.episodes?.length) {
          const target =
            (initialEpisodeSlug && resolved.episodes.find((ep) => ep.slug === initialEpisodeSlug)) ||
            resolved.episodes[0];
          setActiveEp(target);
        }
      })
      .catch(() => {
        if (active) {
          setDetail({ ...anime, episodes: [] });
        }
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [anime.slug, initialEpisodeSlug]);

  useEffect(() => {
    if (!activeEp) return;
    let active = true;
    setLoadingServers(true);
    setServerError(null);
    setStreamData(null);
    setSelectedServer(null);

    if (!navigator.onLine && offlineSlugs.has(activeEp.slug)) {
      const offlineServer: VerifiedServer = {
        id: 'offline-local',
        name: 'Copia Offline Guardada',
        provider: 'Almacenamiento local',
        mode: 'native',
        streamUrl: '',
        quality: 'Offline HD',
        supportsOffline: true,
        supportsChromecast: false,
        verified: true,
      };
      setStreamData({
        epSlug: activeEp.slug,
        title: activeEp.title,
        servers: [offlineServer],
        downloads: [],
        checkedAt: new Date().toISOString(),
      });
      setSelectedServer(offlineServer);
      setLoadingServers(false);
      return;
    }

    apiGetEpisodeStreams(activeEp.slug, anime.slug, activeEp.number, activeEp.url)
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
        if (active) setServerError('Error verificando los servidores del episodio.');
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
  const activeHistory = activeEp ? historyMap.get(activeEp.slug) : undefined;
  const resumeAt =
    activeEp?.slug === initialEpisodeSlug && initialResumeTime > 0
      ? initialResumeTime
      : activeHistory?.positionSeconds || 0;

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
  }, [detail?.episodes, activeEpIdx]);

  const displayInfo = detail || anime;

  return (
    <div className="mx-auto w-full max-w-7xl overflow-x-hidden px-4 py-5 sm:px-6 sm:py-6 lg:px-10">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-zinc-400 hover:text-white cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Volver al catálogo</span>
      </button>

      {/* Series Header & Organizer */}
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
            {displayInfo.synopsis || 'Serie disponible con audio oficial en español latino.'}
          </p>

          {/* Favorites Organizer + Per-Series Notifications */}
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#12121a] p-1">
              <span className="px-2 text-xs font-medium text-zinc-400">
                <Bookmark className="mr-1 inline h-3.5 w-3.5" />
                Lista:
              </span>
              {SHELF_LABELS.map((shelf) => {
                const active = favoriteCategory === shelf.id;
                return (
                  <button
                    key={shelf.id}
                    type="button"
                    onClick={() => onSetFavoriteCategory(displayInfo, active ? null : shelf.id)}
                    className={`min-h-[36px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'bg-rose-600 text-white' : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {active && <Check className="mr-1 inline h-3 w-3" />}
                    {shelf.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowNotifConfig((v) => !v)}
              className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                currentNotif.enabled
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-white/10 bg-[#12121a] text-zinc-300 hover:bg-white/5'
              }`}
            >
              {currentNotif.enabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
              <span>{currentNotif.enabled ? 'Notificaciones activas' : 'Configurar avisos'}</span>
            </button>
          </div>

          {showNotifConfig && (
            <div className="mt-4 max-w-2xl rounded-xl border border-white/10 bg-[#12121a] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-sm font-semibold text-white">
                  Alertas personalizadas para esta serie
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    onSaveNotifPref({
                      ...currentNotif,
                      enabled: !currentNotif.enabled,
                    })
                  }
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    currentNotif.enabled ? 'bg-rose-600 text-white' : 'bg-white/10 text-zinc-200'
                  }`}
                >
                  {currentNotif.enabled ? 'Activadas' : 'Activar alertas'}
                </button>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={currentNotif.notifyNewEpisodes}
                    onChange={(e) =>
                      onSaveNotifPref({
                        ...currentNotif,
                        enabled: true,
                        notifyNewEpisodes: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-rose-600"
                  />
                  <span>Avisar al estrenarse nuevo capítulo</span>
                </label>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={currentNotif.notifyServerUpdates}
                    onChange={(e) =>
                      onSaveNotifPref({
                        ...currentNotif,
                        enabled: true,
                        notifyServerUpdates: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-rose-600"
                  />
                  <span>Avisar mejoras de audio o servidores</span>
                </label>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span>Frecuencia:</span>
                {['Inmediata al subirse', 'Resumen diario', 'Solo fines de semana'].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      onSaveNotifPref({
                        ...currentNotif,
                        enabled: true,
                        reminderLabel: opt,
                      })
                    }
                    className={`rounded-md px-2.5 py-1.5 transition-colors cursor-pointer ${
                      currentNotif.reminderLabel === opt
                        ? 'bg-white/15 text-white font-medium'
                        : 'text-zinc-400 hover:bg-white/5'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          )}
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
                    Verificando servidores en español latino...
                  </p>
                </div>
              ) : selectedServer ? (
                <NativeVideoPlayer
                  key={`${activeEp.slug}-${selectedServer.id}`}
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
                  supportsOffline={selectedServer.supportsOffline}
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

              {/* Verified Universal Native Servers Selector */}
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

              {/* Download-Only Options (including MEGA strictly for download, never player) */}
              {streamData && streamData.downloads && streamData.downloads.length > 0 && (
                <div className="mt-3 flex w-full flex-col gap-2.5 rounded-xl border border-white/10 bg-[#12121a] p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-3.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                    <Download className="h-4 w-4 shrink-0 text-amber-400" />
                    <span>Opciones de descarga:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {streamData.downloads.map((dl) => (
                      <a
                        key={dl.id}
                        href={dl.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={dl.isExternal ? undefined : `${activeEp.slug}.mp4`}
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
                  : 'Esta serie aún no tiene episodios indexados.'}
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
                const isSavedOffline = offlineSlugs.has(ep.slug);

                return (
                  <button
                    key={ep.slug}
                    type="button"
                    onClick={() => setActiveEp(ep)}
                    className={`tv-list-item flex min-h-[60px] w-full items-center gap-3 rounded-lg border p-2 text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'border-rose-500/50 bg-rose-600/15'
                        : 'border-white/5 bg-[#09090d] hover:border-white/15'
                    }`}
                  >
                    <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md bg-zinc-900">
                      <img
                        src={getProxiedImage(ep.thumbnail || displayInfo.poster)}
                        alt={ep.title}
                        loading="lazy"
                        decoding="async"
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
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-xs font-semibold text-rose-400">
                          Ep. {ep.number}
                        </span>
                        {isSavedOffline && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                            <WifiOff className="h-3 w-3" />
                            Offline
                          </span>
                        )}
                      </div>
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
};
