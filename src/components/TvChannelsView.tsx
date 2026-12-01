import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Radio, RefreshCw, Tv } from 'lucide-react';
import {
  apiGetAnimaxTvProgram,
  apiGetTvChannels,
  apiReportAnimaxTvDuration,
} from '../lib/staticApi';
import { appUrl, getProxiedImage } from '../lib/storage';
import { TV_CHANNEL_EVENT } from '../lib/tvNavigation';
import type { AnimaxTvProgram, TvChannel } from '../types';
import { NativeVideoPlayer } from './NativeVideoPlayer';

const TV_BACKDROP = appUrl('src/assets/images/tv_channel_backdrop_1795413603329.jpg');

const CATEGORY_ORDER = [
  'Todos',
  'Anime 24/7',
  'Doramas 24/7',
  'Caricaturas & Clásicos',
  'Comedia Animada',
  'Infantil & Juvenil',
] as const;

function formatClockTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms)) return '--:--';
  return new Date(ms).toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const TvChannelsView: React.FC = () => {
  const [channels, setChannels] = useState<TvChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('Todos');
  const [activeChannel, setActiveChannel] = useState<TvChannel | null>(null);

  const [animaxProgram, setAnimaxProgram] = useState<AnimaxTvProgram | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [syncNonce, setSyncNonce] = useState(0);

  const loadAnimaxProgram = useCallback(
    async (channelId: string, cursor?: number, bumpSync = false) => {
      try {
        const data = await apiGetAnimaxTvProgram(channelId, cursor);
        if (data) {
          if (data.serverTimeMs) {
            setServerClockOffsetMs(data.serverTimeMs - Date.now());
          }
          setAnimaxProgram(data);
          if (bumpSync) setSyncNonce((n) => n + 1);
        }
      } catch {
        // ignore transient error
      }
    },
    []
  );

  const loadChannels = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await apiGetTvChannels(force);
      const list = data.channels || [];
      setChannels(list);
      if (list.length > 0 && (!activeChannel || !list.some((c) => c.id === activeChannel.id))) {
        setActiveChannel(list[0]);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadChannels(false);
  }, []);

  useEffect(() => {
    if (activeChannel?.isAnimaxChannel) {
      setAnimaxProgram((prev) => (prev?.channelId === activeChannel.id ? prev : null));
      loadAnimaxProgram(activeChannel.id, undefined, true);
    }
  }, [activeChannel?.id, activeChannel?.isAnimaxChannel, loadAnimaxProgram]);

  const handleSyncNow = () => {
    if (!activeChannel?.isAnimaxChannel) return;
    loadAnimaxProgram(activeChannel.id, undefined, true);
  };

  const categoryCounts = new Map<string, number>();
  for (const ch of channels) {
    categoryCounts.set(ch.category, (categoryCounts.get(ch.category) || 0) + 1);
  }
  const extraCats = Array.from(categoryCounts.keys()).filter(
    (c) => !(CATEGORY_ORDER as readonly string[]).includes(c)
  );
  const categories = [
    ...CATEGORY_ORDER.filter((cat) => cat === 'Todos' || (categoryCounts.get(cat) || 0) > 0),
    ...extraCats,
  ];

  const visibleChannels =
    categoryFilter === 'Todos'
      ? channels
      : channels.filter((ch) => ch.category === categoryFilter);

  const handleSelectCategory = (cat: string) => {
    setCategoryFilter(cat);
    const matching = cat === 'Todos' ? channels : channels.filter((ch) => ch.category === cat);
    if (matching.length > 0 && (!activeChannel || !matching.some((ch) => ch.id === activeChannel.id))) {
      setActiveChannel(matching[0]);
    }
  };

  const handleChannelStep = useCallback(
    (delta: -1 | 1) => {
      const pool = visibleChannels.length > 0 ? visibleChannels : channels;
      if (pool.length < 2) return;
      const idx = activeChannel ? pool.findIndex((c) => c.id === activeChannel.id) : 0;
      const nextIdx = (idx + delta + pool.length) % pool.length;
      setActiveChannel(pool[nextIdx]);
    },
    [visibleChannels, channels, activeChannel]
  );

  useEffect(() => {
    const onStep = (e: Event) => {
      const delta = (e as CustomEvent<{ delta: -1 | 1 }>).detail?.delta;
      if (delta === -1 || delta === 1) {
        handleChannelStep(delta);
      }
    };
    window.addEventListener(TV_CHANNEL_EVENT, onStep);
    return () => window.removeEventListener(TV_CHANNEL_EVENT, onStep);
  }, [handleChannelStep]);

  const handleChannelError = () => {
    if (activeChannel?.isAnimaxChannel && animaxProgram) {
      loadAnimaxProgram(activeChannel.id, animaxProgram.cursor + 1, true);
      return;
    }
    const pool = visibleChannels.length > 1 ? visibleChannels : channels;
    if (!activeChannel || pool.length < 2) return;
    const idx = pool.findIndex((c) => c.id === activeChannel.id);
    const next = pool[(idx + 1) % pool.length];
    if (next) setActiveChannel(next);
  };

  return (
    <div className="mx-auto w-full max-w-7xl overflow-x-hidden px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      {/* Flexible Mobile-Safe Banner */}
      <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#12121a]">
        <img
          src={TV_BACKDROP}
          alt="Estudio de transmisión de canales de TV de anime"
          className="absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090d] via-[#09090d]/85 to-[#09090d]/45" />
        <div className="relative flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h1 className="font-display text-2xl font-bold text-white sm:text-3xl text-balance">
              Canales de TV de Anime y Caricaturas en Español
            </h1>
            <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
              Señal en vivo 24/7 sincronizada entre dispositivos y reproducción continua sin cortes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadChannels(true)}
            disabled={refreshing}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#09090d]/85 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Verificando señales...' : 'Verificar canales'}</span>
          </button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {categories.map((cat) => {
          const active = categoryFilter === cat;
          const count = cat === 'Todos' ? channels.length : categoryCounts.get(cat) || 0;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => handleSelectCategory(cat)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-rose-600 text-white'
                  : 'border border-white/10 bg-[#12121a] text-zinc-300 hover:bg-white/5'
              }`}
            >
              <span>{cat}</span>
              <span className={`font-mono-num text-[11px] ${active ? 'text-rose-100' : 'text-zinc-400'}`}>
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Player + Channel List */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_360px] items-start">
        <div className="min-w-0 w-full space-y-2.5">
          {activeChannel ? (
            activeChannel.isAnimaxChannel ? (
              animaxProgram && (!animaxProgram.channelId || animaxProgram.channelId === activeChannel.id) ? (
                <>
                  <NativeVideoPlayer
                    key={`tv24-${activeChannel.id}`}
                    title={
                      animaxProgram.epTitle && animaxProgram.epTitle !== `Episodio ${animaxProgram.epNumber}`
                        ? `${animaxProgram.animeTitle} · ${animaxProgram.epTitle}`
                        : `${animaxProgram.animeTitle} · Ep. ${animaxProgram.epNumber}`
                    }
                    subtitle={`${activeChannel.name} · Emisión Continua 24/7`}
                    poster={TV_BACKDROP}
                    channelLogo={activeChannel.logo}
                    streamUrl={animaxProgram.streamUrl}
                    qualities={animaxProgram.qualities}
                    nextStreamUrl={animaxProgram.nextProgram?.streamUrl}
                    nextTitle={
                      animaxProgram.nextProgram
                        ? `${animaxProgram.nextProgram.animeTitle} · ${animaxProgram.nextProgram.epTitle}`
                        : undefined
                    }
                    liveProgramKey={`${animaxProgram.animeTitle}::${animaxProgram.epNumber}::${animaxProgram.epTitle}`}
                    nextProgramKey={
                      animaxProgram.nextProgram
                        ? `${animaxProgram.nextProgram.animeTitle}::${animaxProgram.nextProgram.epNumber}::${animaxProgram.nextProgram.epTitle}`
                        : undefined
                    }
                    startOffsetSeconds={animaxProgram.startOffsetSeconds}
                    startedAtMs={animaxProgram.startedAtMs}
                    serverClockOffsetMs={serverClockOffsetMs}
                    syncNonce={syncNonce}
                    onSyncLive={handleSyncNow}
                    onPrevChannel={visibleChannels.length > 1 ? () => handleChannelStep(-1) : undefined}
                    onNextChannel={visibleChannels.length > 1 ? () => handleChannelStep(1) : undefined}
                    isLive={true}
                    supportsOffline={false}
                    hasFallbackServer={true}
                    onDurationDetected={(durationSeconds) => {
                      apiReportAnimaxTvDuration(animaxProgram.epSlug, durationSeconds);
                    }}
                    onStreamError={() => loadAnimaxProgram(activeChannel.id, animaxProgram.cursor + 1, true)}
                    onEnded={() => loadAnimaxProgram(activeChannel.id, animaxProgram.cursor + 1, false)}
                  />

                  {/* Compact single-strip "A continuación" bar so channel list remains immediately visible */}
                  {animaxProgram.nextProgram && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#12121a] px-3 py-2 text-xs">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-sky-400">
                          A continuación
                        </span>
                        <span className="truncate text-zinc-200">
                          <strong className="font-semibold text-white">
                            {animaxProgram.nextProgram.animeTitle}
                          </strong>
                          {animaxProgram.nextProgram.epTitle
                            ? ` · ${animaxProgram.nextProgram.epTitle}`
                            : ''}
                        </span>
                      </div>
                      <span className="font-mono-num inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-400">
                        <Clock className="h-3 w-3" />
                        {formatClockTime(animaxProgram.nextProgram.startsAtMs)}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-white/10 bg-[#12121a] p-6 text-center">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-rose-500" />
                  <p className="mt-3 text-xs text-zinc-300">
                    Sintonizando programación continua de {activeChannel.name}...
                  </p>
                </div>
              )
            ) : (
              <NativeVideoPlayer
                key={activeChannel.id}
                title={activeChannel.name}
                subtitle={`${activeChannel.language} · ${activeChannel.category} · ${activeChannel.quality}`}
                poster={TV_BACKDROP}
                streamUrl={activeChannel.proxyUrl}
                onPrevChannel={visibleChannels.length > 1 ? () => handleChannelStep(-1) : undefined}
                onNextChannel={visibleChannels.length > 1 ? () => handleChannelStep(1) : undefined}
                isLive={true}
                supportsOffline={false}
                hasFallbackServer={channels.length > 1}
                onStreamError={handleChannelError}
              />
            )
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border border-white/10 bg-[#12121a] p-6 text-center">
              <Tv className="h-10 w-10 text-zinc-600" />
              <p className="mt-3 text-sm text-zinc-400">
                {loading ? 'Comprobando señales de TV activas...' : 'No hay canales disponibles en este instante.'}
              </p>
            </div>
          )}
        </div>

        <aside className="min-w-0 w-full rounded-xl border border-white/10 bg-[#12121a] p-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display text-base font-semibold text-white">Parrilla de canales</h2>
            <span className="font-mono-num text-xs text-emerald-400">{visibleChannels.length} activos</span>
          </div>

          <div className="mt-3 max-h-[540px] space-y-2 overflow-y-auto pr-1">
            {loading ? (
              <p className="py-6 text-center text-xs text-zinc-500">Verificando streams HLS en vivo...</p>
            ) : visibleChannels.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">Sin canales en esta categoría.</p>
            ) : (
              visibleChannels.map((ch) => {
                const active = activeChannel?.id === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setActiveChannel(ch)}
                    className={`tv-list-item flex min-h-[60px] w-full min-w-0 items-center gap-3 overflow-hidden rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-rose-500/50 bg-rose-600/15'
                        : 'border-white/5 bg-[#09090d] hover:border-white/15'
                    }`}
                  >
                    <div className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-zinc-900 p-1.5">
                      {ch.logo ? (
                        <img
                          src={getProxiedImage(ch.logo)}
                          alt={ch.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                          className="h-8 w-11 object-contain"
                        />
                      ) : (
                        <Tv className="h-5 w-5 text-zinc-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate font-display text-sm font-semibold text-white">{ch.name}</p>
                        {ch.isAnimaxChannel && (
                          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-rose-400">
                            {ch.id === 'animax-latino-principal'
                              ? 'Principal'
                              : ch.id === 'animax-clasicos-24-7'
                                ? 'Clásico'
                                : ch.id === 'animax-doramas-24-7'
                                  ? 'Doramas'
                                  : '24/7'}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400 truncate">
                        <span>{ch.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{ch.language}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{ch.quality}</span>
                      </div>
                    </div>
                    {active && <Radio className="h-4 w-4 shrink-0 text-rose-500" />}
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
