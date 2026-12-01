import React, { useState } from 'react';
import { Bell, BellOff, Bookmark, Play, Trash2 } from 'lucide-react';
import { FALLBACK_POSTER_URL, getProxiedImage } from '../lib/storage';
import type {
  AnimeSummary,
  FavoriteCategory,
  FavoriteItem,
  SeriesNotificationPref,
} from '../types';

interface FavoritesViewProps {
  favorites: FavoriteItem[];
  seriesNotifs: Record<string, SeriesNotificationPref>;
  onOpenAnime: (anime: AnimeSummary) => void;
  onChangeCategory: (anime: AnimeSummary, category: FavoriteCategory) => void;
  onRemoveFavorite: (slug: string) => void;
  onToggleSeriesNotif: (anime: AnimeSummary) => void;
  onBrowseCatalog: () => void;
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

const TABS: { id: FavoriteCategory | 'todos'; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'viendo', label: 'Viendo ahora' },
  { id: 'pendiente', label: 'Por ver' },
  { id: 'completado', label: 'Completado' },
  { id: 'favorito', label: 'Favoritos' },
];

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  favorites,
  seriesNotifs,
  onOpenAnime,
  onChangeCategory,
  onRemoveFavorite,
  onToggleSeriesNotif,
  onBrowseCatalog,
}) => {
  const [filter, setFilter] = useState<FavoriteCategory | 'todos'>('todos');

  const filtered = filter === 'todos' ? favorites : favorites.filter((f) => f.category === filter);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Mi Lista y Favoritos
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Organiza tus series en español latino por estado y personaliza sus alertas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#12121a] p-1">
          {TABS.map((tab) => {
            const active = filter === tab.id;
            const count =
              tab.id === 'todos'
                ? favorites.length
                : favorites.filter((f) => f.category === tab.id).length;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-12 rounded-xl border border-white/10 bg-[#12121a] p-10 text-center">
          <Bookmark className="mx-auto h-10 w-10 text-zinc-600" />
          <h2 className="mt-4 font-display text-lg font-semibold text-white">
            Aún no tienes series en esta sección
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400">
            Explora el catálogo en español latino y guarda tus animes para organizarlos aquí.
          </p>
          <button
            type="button"
            onClick={onBrowseCatalog}
            className="mt-5 rounded-lg bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
          >
            Explorar catálogo
          </button>
        </div>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(({ anime, category }) => {
            const notifOn = Boolean(seriesNotifs[anime.slug]?.enabled);
            return (
              <article
                key={anime.slug}
                className="flex gap-4 rounded-xl border border-white/10 bg-[#12121a] p-3.5"
              >
                <button
                  type="button"
                  onClick={() => onOpenAnime(anime)}
                  className="h-32 w-24 shrink-0 overflow-hidden rounded-lg bg-zinc-900 cursor-pointer"
                >
                  <img
                    src={getProxiedImage(anime.poster)}
                    alt={anime.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                    }}
                    className="h-full w-full object-cover"
                  />
                </button>

                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <button
                      type="button"
                      onClick={() => onOpenAnime(anime)}
                      className="text-left cursor-pointer"
                    >
                      <h3 className="line-clamp-2 font-display text-sm font-semibold text-white hover:text-rose-400">
                        {anime.title}
                      </h3>
                    </button>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                      <span className="font-mono-num text-amber-400">{anime.year}</span>
                      <span aria-hidden="true">·</span>
                      <span>{anime.format}</span>
                    </div>
                  </div>

                  <div className="mt-3 space-y-2">
                    <select
                      value={category}
                      onChange={(e) => onChangeCategory(anime, e.target.value as FavoriteCategory)}
                      aria-label={`Categoría de ${anime.title}`}
                      className="w-full rounded-lg border border-white/10 bg-[#09090d] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-rose-500 focus:outline-none"
                    >
                      <option value="viendo">Viendo ahora</option>
                      <option value="pendiente">Por ver</option>
                      <option value="completado">Completado</option>
                      <option value="favorito">Favoritos</option>
                    </select>

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenAnime(anime)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>Ver</span>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleSeriesNotif(anime)}
                          title={notifOn ? 'Desactivar alertas' : 'Activar alertas'}
                          className={`flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
                            notifOn
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                              : 'border-white/10 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {notifOn ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveFavorite(anime.slug)}
                          title="Quitar de favoritos"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
