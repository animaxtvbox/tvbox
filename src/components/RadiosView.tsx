import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Pause, Play, Radio, RefreshCw, Search, Volume2, VolumeX } from 'lucide-react';
import { apiGetRadios } from '../lib/staticApi';
import { getProxiedImage } from '../lib/storage';
import type { RadioStation } from '../types';

type RegionFilter = 'Todas' | 'Japón & Asia' | 'Latinoamérica' | 'Europa & Internacional';
type GenreFilter = 'Todas' | 'Anime' | 'K-Pop' | 'J-Pop & J-Rock' | 'Vocaloid & OST';

const REGIONS: RegionFilter[] = [
  'Todas',
  'Japón & Asia',
  'Latinoamérica',
  'Europa & Internacional',
];

const GENRES: GenreFilter[] = ['Todas', 'Anime', 'K-Pop', 'J-Pop & J-Rock', 'Vocaloid & OST'];
const PAGE_SIZE = 48;

export const RadiosView: React.FC = () => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('Todas');
  const [genreFilter, setGenreFilter] = useState<GenreFilter>('Todas');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [activeStation, setActiveStation] = useState<RadioStation | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const loadStations = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await apiGetRadios(force);
      const list = data.stations || [];
      setStations(list);
      if (list.length > 0 && !activeStation) {
        setActiveStation(list[0]);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadStations(false);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const playStation = (station: RadioStation) => {
    setActiveStation(station);
    setAudioError(null);
    setBuffering(true);
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.src = station.proxyUrl;
    audio.volume = muted ? 0 : volume;
    audio.load();
    audio
      .play()
      .then(() => {
        setIsPlaying(true);
        setBuffering(false);
      })
      .catch(() => {
        setBuffering(false);
        setIsPlaying(false);
      });
  };

  const togglePlayPause = () => {
    const audio = audioRef.current;
    if (!audio || !activeStation) return;
    if (!audio.src) {
      playStation(activeStation);
      return;
    }
    if (audio.paused) {
      setBuffering(true);
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setBuffering(false);
        })
        .catch(() => {
          setBuffering(false);
          setAudioError('Pulsa de nuevo para iniciar la transmisión de audio.');
        });
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    setMuted(val === 0);
    if (audioRef.current) {
      audioRef.current.volume = val;
      audioRef.current.muted = val === 0;
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (audioRef.current) {
      audioRef.current.muted = next;
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stations.filter((s) => {
      if (regionFilter !== 'Todas' && s.region !== regionFilter) return false;
      if (genreFilter !== 'Todas') {
        const g = s.genreGroup || 'Anime';
        if (g !== genreFilter) return false;
      }
      if (q) {
        const hay = `${s.name} ${s.country} ${s.genre}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [stations, regionFilter, genreFilter, query]);

  const displayedStations = filtered.slice(0, visibleLimit);

  return (
    <div className="mx-auto w-full max-w-7xl overflow-x-hidden px-3 py-6 sm:px-6 sm:py-8 lg:px-8">
      <audio
        ref={audioRef}
        onPlaying={() => {
          setIsPlaying(true);
          setBuffering(false);
          setAudioError(null);
        }}
        onWaiting={() => setBuffering(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => {
          setBuffering(false);
          setIsPlaying(false);
          setAudioError('No se pudo conectar con esta emisora. Prueba otra estación de la lista.');
        }}
      />

      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Radios de Anime, K-Pop y J-Pop del Mundo
          </h1>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
            <span className="font-mono-num font-semibold text-emerald-400">{stations.length}</span> emisoras activas verificadas con Anime, Anisong, K-Pop, J-Pop, J-Rock, Vocaloid y bandas sonoras de todo el mundo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadStations(true)}
          disabled={refreshing}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#12121a] px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Actualizando directorio...' : 'Actualizar emisoras'}</span>
        </button>
      </div>

      {/* Live Radio Console */}
      {activeStation && (
        <section className="mt-6 rounded-xl border border-white/10 bg-[#12121a] p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#09090d] p-1.5">
                {activeStation.favicon ? (
                  <img
                    src={getProxiedImage(activeStation.favicon)}
                    alt={activeStation.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <Radio className="h-6 w-6 text-rose-500" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  {isPlaying && (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                      AL AIRE
                    </span>
                  )}
                  <span>{activeStation.country}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{activeStation.genre}</span>
                </div>
                <h2 className="mt-0.5 truncate font-display text-lg font-bold text-white sm:text-xl">
                  {activeStation.name}
                </h2>
                <p className="font-mono-num text-xs text-zinc-400">
                  {activeStation.codec} · {activeStation.bitrate} kbps
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={togglePlayPause}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {buffering ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
                <span>{buffering ? 'Conectando...' : isPlaying ? 'Pausar' : 'Escuchar en vivo'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Activar audio' : 'Silenciar'}
                  className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#09090d] text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Volumen de la radio"
                  className="hidden sm:block h-1 w-24 cursor-pointer accent-rose-600"
                />
              </div>
            </div>
          </div>

          {audioError && (
            <p className="mt-3 text-xs text-amber-400" role="status">
              {audioError}
            </p>
          )}
        </section>
      )}

      {/* Search + Genre + Region Filters */}
      <div className="mt-6 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
            {GENRES.map((g) => {
              const active = genreFilter === g;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setGenreFilter(g);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-rose-600 text-white'
                      : 'border border-white/10 bg-[#12121a] text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  {g}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Buscar emisora, K-Pop, país..."
              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#12121a] py-2 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
            {REGIONS.map((region) => {
              const active = regionFilter === region;
              return (
                <button
                  key={region}
                  type="button"
                  onClick={() => {
                    setRegionFilter(region);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white/15 text-white'
                      : 'border border-white/10 bg-[#12121a] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {region}
                </button>
              );
            })}
          </div>
          <span className="font-mono-num text-xs text-zinc-400">
            Mostrando {displayedStations.length} de {filtered.length} emisoras
          </span>
        </div>
      </div>

      {/* Stations Grid */}
      {loading && stations.length === 0 ? (
        <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-24 animate-pulse rounded-xl border border-white/10 bg-[#12121a]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-8 rounded-xl border border-white/10 bg-[#12121a] p-8 text-center">
          <Radio className="mx-auto h-9 w-9 text-zinc-600" />
          <p className="mt-3 text-sm text-zinc-300">No se encontraron emisoras con ese filtro.</p>
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {displayedStations.map((station) => {
              const active = activeStation?.id === station.id;
              return (
                <button
                  key={station.id}
                  type="button"
                  onClick={() => playStation(station)}
                  className={`flex min-h-[76px] w-full min-w-0 items-center gap-3.5 overflow-hidden rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-rose-500/60 bg-rose-600/15'
                      : 'border-white/10 bg-[#12121a] hover:border-white/25'
                  }`}
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#09090d] p-1">
                    {station.favicon ? (
                      <img
                        src={getProxiedImage(station.favicon)}
                        alt={station.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <Globe className="h-5 w-5 text-zinc-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-sm font-semibold text-white">
                      {station.name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-zinc-400">
                      {station.country} · {station.genre}
                    </p>
                    <p className="mt-0.5 font-mono-num text-[11px] text-zinc-500">
                      {station.codec} · {station.bitrate} kbps
                    </p>
                  </div>

                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-rose-400">
                    {active && isPlaying ? (
                      <Pause className="h-4 w-4" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {displayedStations.length < filtered.length && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
                className="min-h-[44px] rounded-lg border border-white/15 bg-[#12121a] px-6 py-2.5 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                Cargar más emisoras ({filtered.length - displayedStations.length} restantes)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
