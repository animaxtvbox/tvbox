import React from 'react';
import { Clock, Play, Trash2 } from 'lucide-react';
import { FALLBACK_POSTER_URL, formatTimeSeconds, getProxiedImage } from '../lib/storage';
import type { WatchHistoryItem } from '../types';

interface HistoryViewProps {
  history: WatchHistoryItem[];
  onResumeEpisode: (item: WatchHistoryItem) => void;
  onRemoveItem: (epSlug: string) => void;
  onClearAll: () => void;
  onBrowseCatalog: () => void;
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  onResumeEpisode,
  onRemoveItem,
  onClearAll,
  onBrowseCatalog,
}) => {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Historial de Visualización
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Retoma exactamente en el segundo donde dejaste cada episodio en español latino.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#12121a] px-4 py-2 text-xs font-medium text-zinc-300 hover:border-rose-500/40 hover:text-rose-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Limpiar historial</span>
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div className="mt-12 rounded-xl border border-white/10 bg-[#12121a] p-10 text-center">
          <Clock className="mx-auto h-10 w-10 text-zinc-600" />
          <h2 className="mt-4 font-display text-lg font-semibold text-white">
            Tu historial está vacío
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400">
            Cuando reproduzcas un episodio se guardará automáticamente tu progreso aquí.
          </p>
          <button
            type="button"
            onClick={onBrowseCatalog}
            className="mt-5 rounded-lg bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
          >
            Ver catálogo
          </button>
        </div>
      ) : (
        <div className="mt-8 space-y-3">
          {history.map((item) => {
            const pct =
              item.durationSeconds > 0
                ? Math.min(100, Math.round((item.positionSeconds / item.durationSeconds) * 100))
                : 0;
            return (
              <article
                key={item.epSlug}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#12121a] p-4"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                    <img
                      src={getProxiedImage(item.poster)}
                      alt={item.animeTitle}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                      }}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-800">
                      <div className="h-full bg-rose-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-semibold text-white">
                      {item.animeTitle}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-zinc-300">
                      Episodio {item.epNumber} · {item.epTitle}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <span className="font-mono-num text-rose-400">
                        {formatTimeSeconds(item.positionSeconds)} / {formatTimeSeconds(item.durationSeconds)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <time className="font-mono-num">
                        {new Date(item.watchedAt).toLocaleString('es-MX', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </time>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onResumeEpisode(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Continuar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.epSlug)}
                    aria-label="Eliminar del historial"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
