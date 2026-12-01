import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Gamepad2, Newspaper, RefreshCw, Search, Tv } from 'lucide-react';
import {
  apiGetNews,
  apiGetNewsArticle,
  apiPath,
  apiSyncNews,
  hasLiveBackend,
} from '../lib/staticApi';
import { FALLBACK_POSTER_URL, getProxiedImage } from '../lib/storage';
import type { NewsArticle, NewsArticleDetail, NewsSnapshot } from '../types';

interface NoticiasViewProps {
  initialTab?: 'todas' | 'anime' | 'videojuegos';
}

const FALLBACK_POSTER = FALLBACK_POSTER_URL;

export const NoticiasView: React.FC<NoticiasViewProps> = ({ initialTab = 'todas' }) => {
  const [tab, setTab] = useState<'todas' | 'anime' | 'videojuegos'>(initialTab);
  const [snapshot, setSnapshot] = useState<NewsSnapshot>({
    anime: [],
    videojuegos: [],
    lastUpdatedAt: null,
  });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState('');

  // In-app article reader state (zero external redirects)
  const [readingArticle, setReadingArticle] = useState<NewsArticleDetail | null>(null);
  const [loadingArticle, setLoadingArticle] = useState(false);

  const loadNews = async () => {
    setLoading(true);
    try {
      const data = await apiGetNews();
      setSnapshot({
        anime: data.anime || [],
        videojuegos: data.videojuegos || [],
        lastUpdatedAt: data.lastUpdatedAt || null,
      });
    } catch {
      // keep cached view
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNews();
    let sse: EventSource | null = null;
    let cancelled = false;
    hasLiveBackend().then((live) => {
      if (cancelled || !live) return;
      sse = new EventSource(apiPath('/api/events'));
      sse.addEventListener('news-update', () => {
        loadNews();
      });
    });
    return () => {
      cancelled = true;
      sse?.close();
    };
  }, []);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const data = await apiSyncNews();
      setSnapshot(data);
    } finally {
      setSyncing(false);
    }
  };

  const handleOpenArticle = async (item: NewsArticle) => {
    setLoadingArticle(true);
    setReadingArticle({
      ...item,
      paragraphs: item.summary ? [item.summary] : [],
      contentImages: item.image ? [item.image] : [],
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const full = await apiGetNewsArticle(item.id);
      if (full) {
        setReadingArticle(full);
      }
    } catch {
      // fallback keeps summary already displayed
    } finally {
      setLoadingArticle(false);
    }
  };

  if (readingArticle) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <button
          type="button"
          onClick={() => setReadingArticle(null)}
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-zinc-400 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a noticias</span>
        </button>

        <article className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-[#12121a]">
          {readingArticle.image && (
            <div className="aspect-video w-full overflow-hidden bg-zinc-900">
              <img
                src={getProxiedImage(readingArticle.image)}
                alt={readingArticle.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                }}
                className="h-full w-full object-cover"
              />
            </div>
          )}

          <div className="p-5 sm:p-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span className="font-semibold text-rose-400">{readingArticle.source}</span>
              <span aria-hidden="true">·</span>
              <span>{readingArticle.category === 'anime' ? 'Anime' : 'Videojuegos'}</span>
              <span aria-hidden="true">·</span>
              <time className="font-mono-num">
                {new Date(readingArticle.publishedAt).toLocaleDateString('es-MX', {
                  day: '2-digit',
                  month: 'long',
                  year: 'numeric',
                })}
              </time>
            </div>

            <h1 className="mt-3 font-display text-2xl font-bold leading-tight text-white sm:text-3xl text-balance">
              {readingArticle.title}
            </h1>

            {loadingArticle ? (
              <div className="mt-6 space-y-3">
                <div className="h-4 w-full animate-pulse rounded bg-zinc-800" />
                <div className="h-4 w-11/12 animate-pulse rounded bg-zinc-800" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-zinc-800" />
              </div>
            ) : (
              <div className="mt-6 space-y-4 text-sm leading-relaxed text-zinc-200 sm:text-base">
                {readingArticle.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
            )}

            {readingArticle.contentImages.length > 1 && (
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {readingArticle.contentImages.slice(1, 5).map((imgUrl, idx) => (
                  <div key={idx} className="overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
                    <img
                      src={getProxiedImage(imgUrl)}
                      alt={`${readingArticle.title} imagen ${idx + 2}`}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="mt-8 border-t border-white/10 pt-5">
              <button
                type="button"
                onClick={() => setReadingArticle(null)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Seguir leyendo noticias</span>
              </button>
            </div>
          </div>
        </article>
      </div>
    );
  }

  const combinedList: NewsArticle[] = [...snapshot.anime, ...snapshot.videojuegos].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );

  const rawList: NewsArticle[] =
    tab === 'todas' ? combinedList : tab === 'anime' ? snapshot.anime : snapshot.videojuegos;
  const filtered = query.trim()
    ? rawList.filter(
        (item) =>
          item.title.toLowerCase().includes(query.toLowerCase()) ||
          item.summary.toLowerCase().includes(query.toLowerCase()) ||
          item.source.toLowerCase().includes(query.toLowerCase())
      )
    : rawList;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            Información Anime y Videojuegos
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Medios actuales en español actualizados automáticamente · Lectura completa aquí</span>
            {snapshot.lastUpdatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-zinc-300">
                  Actualizado{' '}
                  {new Date(snapshot.lastUpdatedAt).toLocaleTimeString('es-MX', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualSync}
          disabled={syncing}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#12121a] px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Actualizando...' : 'Actualizar noticias'}</span>
        </button>
      </div>

      {/* Unified Category Filter + Search */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full flex-nowrap items-center justify-between gap-1 rounded-xl border border-white/10 bg-[#12121a] p-1 sm:inline-flex sm:w-auto sm:justify-start">
          <button
            type="button"
            onClick={() => setTab('todas')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3 sm:text-xs cursor-pointer ${
              tab === 'todas' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Newspaper className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
            <span>Todas ({combinedList.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('anime')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3 sm:text-xs cursor-pointer ${
              tab === 'anime' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Tv className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
            <span>Anime ({snapshot.anime.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('videojuegos')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3 sm:text-xs cursor-pointer ${
              tab === 'videojuegos' ? 'bg-rose-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Gamepad2 className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
            <span>Videojuegos ({snapshot.videojuegos.length})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar noticias..."
            className="w-full rounded-lg border border-white/10 bg-[#12121a] py-2.5 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
          />
        </div>
      </div>

      {loading && rawList.length === 0 ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="animate-pulse rounded-xl border border-white/10 bg-[#12121a] p-4">
              <div className="h-40 rounded-lg bg-zinc-900" />
              <div className="mt-3 h-4 w-4/5 rounded bg-zinc-900" />
              <div className="mt-2 h-3 w-full rounded bg-zinc-900" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-10 rounded-xl border border-white/10 bg-[#12121a] p-8 text-center">
          <Newspaper className="mx-auto h-9 w-9 text-zinc-600" />
          <p className="mt-3 text-sm text-zinc-300">
            No se encontraron noticias para esa búsqueda.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              onClick={() => handleOpenArticle(item)}
              className="flex cursor-pointer flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12121a] transition-colors hover:border-rose-500/40"
            >
              {item.image ? (
                <div className="aspect-video w-full overflow-hidden bg-zinc-900">
                  <img
                    src={getProxiedImage(item.image)}
                    alt={item.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = FALLBACK_POSTER;
                    }}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : null}

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
                    <span
                      className={`font-semibold ${
                        item.category === 'anime' ? 'text-rose-400' : 'text-amber-400'
                      }`}
                    >
                      {item.category === 'anime' ? 'Anime' : 'Videojuegos'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-zinc-300">{item.source}</span>
                    <span aria-hidden="true">·</span>
                    <time className="font-mono-num">
                      {new Date(item.publishedAt).toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </time>
                  </div>

                  <h2 className="mt-2 line-clamp-2 font-display text-base font-semibold leading-snug text-white">
                    {item.title}
                  </h2>

                  {item.summary && (
                    <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-zinc-400">
                      {item.summary}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenArticle(item);
                  }}
                  className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#09090d] px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Leer artículo completo aquí</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
