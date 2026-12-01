import React, { memo, useState } from 'react';
import { Bookmark, Play } from 'lucide-react';
import { FALLBACK_POSTER_URL, getProxiedImage } from '../lib/storage';
import type { AnimeSummary } from '../types';

interface AnimeCardProps {
  anime: AnimeSummary;
  isFavorite: boolean;
  onOpen: (anime: AnimeSummary) => void;
  onToggleFavorite: (anime: AnimeSummary) => void;
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

export const AnimeCard: React.FC<AnimeCardProps> = memo(
  ({ anime, isFavorite, onOpen, onToggleFavorite }) => {
    const [imgSrc, setImgSrc] = useState(() => getProxiedImage(anime.poster));

    return (
      <article className="tv-grid-item group flex flex-col">
        <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-white/10 bg-[#12121a] transition-transform duration-150 group-focus-within:scale-[1.03] group-focus-within:border-rose-500/70">
          <button
            type="button"
            onClick={() => onOpen(anime)}
            className="block h-full w-full cursor-pointer text-left"
            aria-label={`Ver ${anime.title}`}
          >
            <img
              src={imgSrc}
              alt={anime.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => {
                if (imgSrc !== FALLBACK_POSTER) setImgSrc(FALLBACK_POSTER);
              }}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent opacity-80 transition-opacity group-hover:opacity-95" />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg">
                <Play className="h-5 w-5 translate-x-0.5 fill-current" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(anime);
            }}
            aria-label={isFavorite ? `Quitar ${anime.title} de favoritos` : `Guardar ${anime.title} en favoritos`}
            className={`absolute right-2.5 top-2.5 flex h-10 w-10 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
              isFavorite
                ? 'border-rose-500/40 bg-rose-600 text-white'
                : 'border-white/15 bg-black/70 text-zinc-200 hover:bg-black/90'
            }`}
          >
            <Bookmark className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpen(anime)}
          className="mt-2.5 text-left cursor-pointer"
        >
          <h3 className="line-clamp-2 font-display text-sm font-semibold leading-snug text-zinc-100 transition-colors group-hover:text-rose-400 lg:text-[15px]">
            {anime.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
            <span className="font-mono-num text-amber-400">{anime.year}</span>
            <span aria-hidden="true">·</span>
            <span>{anime.format}</span>
            {anime.genres[0] && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{anime.genres[0]}</span>
              </>
            )}
          </div>
        </button>
      </article>
    );
  }
);
