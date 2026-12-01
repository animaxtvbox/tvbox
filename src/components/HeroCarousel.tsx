import React, { memo, useEffect, useState } from 'react';
import { Bookmark, Check, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { appUrl, getProxiedImage } from '../lib/storage';
import type { AnimeSummary } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_BANNER = appUrl('src/assets/images/hero_animax_banner_1795413603921.jpg');

function summarizeSynopsis(raw: string, maxChars = 210): string {
  const cleaned = raw
    .replace(/\s*\(Fuente:[^)]*\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.{3,}$/, '')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;

  const slice = cleaned.slice(0, maxChars);
  const lastSentenceEnd = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? ')
  );
  if (lastSentenceEnd >= Math.floor(maxChars * 0.45)) {
    return slice.slice(0, lastSentenceEnd + 1).trim();
  }

  const clauseBreak = Math.max(slice.lastIndexOf(', '), slice.lastIndexOf('; '));
  const wordBreak = slice.lastIndexOf(' ');
  const cutAt =
    clauseBreak >= Math.floor(maxChars * 0.6)
      ? clauseBreak
      : wordBreak > 40
        ? wordBreak
        : maxChars;
  return `${slice.slice(0, cutAt).replace(/[,;:\s]+$/, '').trim()}.`;
}

interface HeroCarouselProps {
  items: AnimeSummary[];
  favoriteSlugs: Set<string>;
  onOpenAnime: (anime: AnimeSummary) => void;
  onToggleFavorite: (anime: AnimeSummary) => void;
  onExplore: () => void;
}

export const HeroCarousel: React.FC<HeroCarouselProps> = memo(
  ({ items, favoriteSlugs, onOpenAnime, onToggleFavorite, onExplore }) => {
    const [heroIndex, setHeroIndex] = useState(0);
    const [paused, setPaused] = useState(false);

    useEffect(() => {
      if (paused || items.length <= 1) return;
      const timer = window.setInterval(() => {
        setHeroIndex((idx) => (idx + 1) % items.length);
      }, 6500);
      return () => window.clearInterval(timer);
    }, [paused, items.length]);

    const currentHero = items.length > 0 ? items[heroIndex % items.length] : undefined;
    const isFav = currentHero ? favoriteSlugs.has(currentHero.slug) : false;

    return (
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={() => setPaused(false)}
        className="relative flex min-h-[340px] sm:min-h-[360px] lg:min-h-[400px] flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[#12121a]"
      >
        <img
          src={currentHero?.poster ? getProxiedImage(currentHero.poster) : HERO_BANNER}
          alt={currentHero ? currentHero.title : 'Animax Latino'}
          referrerPolicy="no-referrer"
          decoding="async"
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-500 ${
            currentHero?.poster ? 'opacity-35' : 'opacity-60'
          }`}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090d] via-[#09090d]/85 to-[#09090d]/35" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090d] via-transparent to-black/30" />

        <div className="relative z-10 flex flex-1 min-h-0 flex-col justify-between p-5 sm:p-8 lg:p-10">
          {currentHero ? (
            <div className="flex min-h-0 flex-1 items-center gap-4 sm:gap-7 lg:gap-9">
              <div className="w-24 shrink-0 overflow-hidden rounded-xl border border-white/20 bg-zinc-900 shadow-2xl sm:w-36 md:w-44 lg:w-48 aspect-[3/4]">
                <img
                  src={getProxiedImage(currentHero.poster)}
                  alt={currentHero.title}
                  referrerPolicy="no-referrer"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-wide text-rose-400 sm:text-sm">
                  <span>Destacado Latino</span>
                  {currentHero.year && (
                    <>
                      <span aria-hidden="true" className="text-zinc-500">·</span>
                      <span className="font-mono-num text-zinc-100">{currentHero.year}</span>
                    </>
                  )}
                  {currentHero.genres?.length > 0 && (
                    <>
                      <span aria-hidden="true" className="text-zinc-500">·</span>
                      <span className="truncate text-zinc-300">
                        {currentHero.genres.slice(0, 3).join(' · ')}
                      </span>
                    </>
                  )}
                </div>

                <h1 className="mt-1.5 line-clamp-2 font-display text-xl font-bold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl text-balance">
                  {currentHero.title}
                </h1>

                {currentHero.synopsis && (
                  <p className="mt-3 max-w-2xl text-xs leading-relaxed text-zinc-200 sm:text-sm lg:text-base">
                    {summarizeSynopsis(currentHero.synopsis, 210)}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="py-8">
              <h1 className="max-w-2xl font-display text-2xl font-bold text-white sm:text-4xl">
                Animax Latino TV
              </h1>
            </div>
          )}

          <div className="mt-5 flex shrink-0 flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              {currentHero ? (
                <>
                  <button
                    type="button"
                    data-tv-autofocus="true"
                    onClick={() => onOpenAnime(currentHero)}
                    className="inline-flex min-h-[46px] items-center gap-2.5 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500 lg:min-h-[50px] lg:px-7 lg:text-base whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current lg:h-5 lg:w-5" />
                    <span>Ver ahora</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(currentHero)}
                    className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors sm:text-sm lg:min-h-[50px] lg:px-5 whitespace-nowrap shrink-0 cursor-pointer ${
                      isFav
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/15 bg-white/10 text-zinc-100 hover:bg-white/15'
                    }`}
                  >
                    {isFav ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                    <span>{isFav ? 'En Mi Lista' : 'Guardar'}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-tv-autofocus="true"
                  onClick={onExplore}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Explorar catálogo</span>
                </button>
              )}

              <PWAInstallButton />
            </div>

            {items.length > 1 && (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHeroIndex((idx) => (idx - 1 + items.length) % items.length)}
                  aria-label="Serie destacada anterior"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-black/55 text-zinc-200 hover:bg-white/15 cursor-pointer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>

                <span className="font-mono-num min-w-[48px] text-center text-xs font-semibold text-zinc-200 md:hidden">
                  {(heroIndex % items.length) + 1}/{items.length}
                </span>

                <div className="hidden items-center gap-1.5 md:flex">
                  {items.slice(0, 10).map((item, idx) => {
                    const active = idx === heroIndex % items.length;
                    return (
                      <button
                        key={item.slug}
                        type="button"
                        onClick={() => setHeroIndex(idx)}
                        aria-label={`Ver destacado ${item.title}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          active ? 'w-6 bg-rose-500' : 'w-2 bg-white/30 hover:bg-white/55'
                        }`}
                      />
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setHeroIndex((idx) => (idx + 1) % items.length)}
                  aria-label="Siguiente serie destacada"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-black/55 text-zinc-200 hover:bg-white/15 cursor-pointer"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
);
