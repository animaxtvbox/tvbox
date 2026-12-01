import React, { useEffect, useState } from 'react';
import { Bell, BellRing, Check, HardDrive, Play, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { deleteOfflineEpisode, listOfflineEpisodes } from '../lib/offlineStorage';
import { appUrl, FALLBACK_POSTER_URL, formatBytes, getProxiedImage } from '../lib/storage';
import type { ContentUpdateEvent, OfflineEpisode, SeriesNotificationPref } from '../types';
import { NativeVideoPlayer } from './NativeVideoPlayer';
import { PWAInstallButton } from './PWAInstallButton';

interface OfflineAndAlertsViewProps {
  updates: ContentUpdateEvent[];
  lastSyncAt: string | null;
  globalPushEnabled: boolean;
  seriesNotifs: Record<string, SeriesNotificationPref>;
  onToggleGlobalPush: (enabled: boolean) => void;
  onSaveSeriesNotif: (pref: SeriesNotificationPref) => void;
  onSyncNow: () => Promise<void>;
  onOpenAnimeSlug: (slug: string, title: string, poster: string) => void;
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

export const OfflineAndAlertsView: React.FC<OfflineAndAlertsViewProps> = ({
  updates,
  lastSyncAt,
  globalPushEnabled,
  seriesNotifs,
  onToggleGlobalPush,
  onSaveSeriesNotif,
  onSyncNow,
  onOpenAnimeSlug,
}) => {
  const [offlineEpisodes, setOfflineEpisodes] = useState<OfflineEpisode[]>([]);
  const [playingOffline, setPlayingOffline] = useState<OfflineEpisode | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [notifStatusMsg, setNotifStatusMsg] = useState<string | null>(null);

  const refreshOfflineList = () => {
    listOfflineEpisodes().then(setOfflineEpisodes);
  };

  useEffect(() => {
    refreshOfflineList();
  }, []);

  const totalBytes = offlineEpisodes.reduce((acc, e) => acc + e.sizeBytes, 0);

  const handleDeleteOffline = async (epSlug: string) => {
    await deleteOfflineEpisode(epSlug);
    if (playingOffline?.epSlug === epSlug) setPlayingOffline(null);
    refreshOfflineList();
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotifStatusMsg('Este navegador no soporta notificaciones push nativas.');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      onToggleGlobalPush(true);
      new Notification('Animax Latino', {
        body: 'Notificaciones activadas: te avisaremos al estrenarse nuevos animes y capítulos en español latino.',
        icon: appUrl('pwa-192x192.png'),
      });
      setNotifStatusMsg('Notificaciones push activadas correctamente.');
    } else {
      setNotifStatusMsg('Permiso denegado en el navegador. Actívalo en la configuración del sitio.');
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  };

  const seriesNotifList = Object.values(seriesNotifs);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Header + PWA Install */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Modo Offline, Push y Sincronización
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Descarga episodios para verlos sin internet y administra tus alertas automáticas de estrenos en español latino.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <PWAInstallButton />
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#12121a] px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Sincronizando...' : 'Buscar estrenos ahora'}</span>
          </button>
        </div>
      </div>

      {/* Offline Video Player if playing an offline episode */}
      {playingOffline && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">
              Reproduciendo sin conexión: {playingOffline.animeTitle} — Ep. {playingOffline.epNumber}
            </h2>
            <button
              type="button"
              onClick={() => setPlayingOffline(null)}
              className="text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
            >
              Cerrar reproductor
            </button>
          </div>
          <NativeVideoPlayer
            key={playingOffline.epSlug}
            title={playingOffline.epTitle}
            subtitle={`${playingOffline.animeTitle} · Modo Offline`}
            poster={getProxiedImage(playingOffline.poster)}
            streamUrl=""
            epSlug={playingOffline.epSlug}
            animeSlug={playingOffline.animeSlug}
            animeTitle={playingOffline.animeTitle}
            epNumber={playingOffline.epNumber}
            supportsOffline={true}
          />
        </section>
      )}

      {/* Downloaded Offline Episodes */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <WifiOff className="h-5 w-5 text-emerald-400" />
            <h2 className="font-display text-lg font-semibold text-white">Episodios descargados</h2>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <HardDrive className="h-4 w-4" />
            <span className="font-mono-num">
              {offlineEpisodes.length} episodios · {formatBytes(totalBytes)} en caché local
            </span>
          </div>
        </div>

        {offlineEpisodes.length === 0 ? (
          <div className="mt-4 rounded-xl border border-white/10 bg-[#12121a] p-8 text-center">
            <p className="text-sm text-zinc-300">
              Aún no has guardado episodios para ver sin conexión.
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Abre cualquier episodio con servidor Directo HD y pulsa «Guardar offline» en el reproductor.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {offlineEpisodes.map((ep) => (
              <article
                key={ep.epSlug}
                className="flex items-center gap-3.5 rounded-xl border border-white/10 bg-[#12121a] p-3.5"
              >
                <img
                  src={getProxiedImage(ep.poster)}
                  alt={ep.animeTitle}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                  }}
                  className="h-20 w-16 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-display text-sm font-semibold text-white">
                    {ep.animeTitle}
                  </h3>
                  <p className="truncate text-xs text-zinc-300">
                    Episodio {ep.epNumber} · {formatBytes(ep.sizeBytes)}
                  </p>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPlayingOffline(ep)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Ver offline</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteOffline(ep.epSlug)}
                      aria-label="Eliminar descarga"
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Push Notifications & Per-Series Alerts */}
      <section className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-white/10 bg-[#12121a] p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-5 w-5 text-rose-500" />
            <h2 className="font-display text-lg font-semibold text-white">Notificaciones Push</h2>
          </div>
          <p className="mt-2 text-sm text-zinc-400">
            Recibe avisos en tu dispositivo cada vez que se suba un nuevo anime o episodio en español latino.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {notifPermission === 'granted' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <Check className="h-4 w-4" />
                Permiso push concedido
              </span>
            ) : (
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                <Bell className="h-3.5 w-3.5" />
                <span>Activar notificaciones push</span>
              </button>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={globalPushEnabled}
                onChange={(e) => onToggleGlobalPush(e.target.checked)}
                className="h-4 w-4 accent-rose-600"
              />
              <span>Alertar nuevos estrenos globales</span>
            </label>
          </div>

          {notifStatusMsg && <p className="mt-3 text-xs text-amber-400">{notifStatusMsg}</p>}

          <div className="mt-6 border-t border-white/10 pt-4">
            <h3 className="font-display text-sm font-semibold text-white">
              Alertas personalizadas por serie ({seriesNotifList.length})
            </h3>
            {seriesNotifList.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500">
                Abre cualquier anime y pulsa «Configurar avisos» para personalizar notificaciones por serie.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {seriesNotifList.map((pref) => (
                  <div
                    key={pref.slug}
                    className="flex items-center justify-between gap-3 rounded-lg border border-white/5 bg-[#09090d] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white">{pref.title}</p>
                      <p className="text-[11px] text-zinc-500">{pref.reminderLabel}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSaveSeriesNotif({ ...pref, enabled: !pref.enabled })}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                        pref.enabled ? 'bg-rose-600 text-white' : 'bg-white/10 text-zinc-400'
                      }`}
                    >
                      {pref.enabled ? 'Activa' : 'Pausada'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Auto-Sync Real-Time Updates Log */}
        <div className="rounded-xl border border-white/10 bg-[#12121a] p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-white">
              Actualizaciones automáticas
            </h2>
            {lastSyncAt && (
              <span className="font-mono-num text-[11px] text-zinc-400">
                Último escaneo:{' '}
                {new Date(lastSyncAt).toLocaleTimeString('es-MX', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-zinc-400">
            El catálogo y los episodios se actualizan automáticamente cada 2 minutos buscando estrenos doblados al español latino.
          </p>

          <div className="mt-4 max-h-72 space-y-2.5 overflow-y-auto pr-1">
            {updates.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">
                Catálogo al día. Cuando se suban nuevos episodios o series aparecerán aquí al instante.
              </p>
            ) : (
              updates.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onOpenAnimeSlug(ev.animeSlug, ev.animeTitle, ev.poster)}
                  className="flex w-full items-center gap-3 rounded-lg border border-white/5 bg-[#09090d] p-2.5 text-left hover:border-white/15 cursor-pointer"
                >
                  <img
                    src={getProxiedImage(ev.poster)}
                    alt={ev.animeTitle}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                    }}
                    className="h-12 w-9 shrink-0 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">{ev.animeTitle}</p>
                    <p className="truncate text-[11px] text-rose-400">
                      {ev.type === 'new-episode'
                        ? `Nuevo episodio: ${ev.episodeTitle || ''}`
                        : 'Nuevo anime agregado en Español Latino'}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
