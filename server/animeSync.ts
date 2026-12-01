import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import {
  getAnimeDetailCache,
  getCatalogList,
  getCatalogMap,
  pushUpdateEvent,
  saveAnimeDetailCache,
  setLastSyncAt,
  upsertAnimeSummary,
} from './store.ts';
import type { AnimeDetail, AnimeSummary, ContentUpdateEvent, EpisodeSummary } from './types.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export const LATINO_GENRES: { slug: string; label: string }[] = [
  { slug: 'accion', label: 'Acción' },
  { slug: 'aventura', label: 'Aventura' },
  { slug: 'ciencia-ficcion', label: 'Ciencia Ficción' },
  { slug: 'comedia', label: 'Comedia' },
  { slug: 'cyberpunk', label: 'Cyberpunk' },
  { slug: 'deportes', label: 'Deportes' },
  { slug: 'drama', label: 'Drama' },
  { slug: 'escolares', label: 'Escolares' },
  { slug: 'fantasia', label: 'Fantasía' },
  { slug: 'gore', label: 'Gore' },
  { slug: 'harem', label: 'Harem' },
  { slug: 'historico', label: 'Histórico' },
  { slug: 'horror', label: 'Horror' },
  { slug: 'isekai', label: 'Isekai' },
  { slug: 'juegos', label: 'Juegos' },
  { slug: 'magia', label: 'Magia' },
  { slug: 'mecha', label: 'Mecha' },
  { slug: 'misterio', label: 'Misterio' },
  { slug: 'musica', label: 'Música' },
  { slug: 'psicologico', label: 'Psicológico' },
  { slug: 'recuentos-de-la-vida', label: 'Recuentos de la vida' },
  { slug: 'romance', label: 'Romance' },
  { slug: 'seinen', label: 'Seinen' },
  { slug: 'shojo', label: 'Shojo' },
  { slug: 'shonen', label: 'Shonen' },
  { slug: 'sobrenatural', label: 'Sobrenatural' },
  { slug: 'superpoderes', label: 'Superpoderes' },
  { slug: 'suspenso', label: 'Suspenso' },
  { slug: 'terror', label: 'Terror' },
  { slug: 'vampiros', label: 'Vampiros' },
];

type SseListener = (event: ContentUpdateEvent) => void;
const listeners = new Set<SseListener>();

export function subscribeUpdates(fn: SseListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function broadcastUpdate(ev: ContentUpdateEvent): void {
  pushUpdateEvent(ev);
  for (const fn of listeners) {
    try {
      fn(ev);
    } catch {
      // ignore closed listener
    }
  }
}

function normalizeImageUrl(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('/')) return `https://latanime.org${raw}`;
  return raw;
}

function mapFormat(categoryOrLabel: string): AnimeSummary['format'] {
  const lower = categoryOrLabel.toLowerCase();
  if (lower.includes('película') || lower.includes('pelicula')) return 'Película Latino';
  if (lower.includes('ova')) return 'OVA Latino';
  if (lower.includes('sin censura') || lower.includes('sin-censura')) return 'Latino Sin Censura';
  return 'Serie Latino';
}

function isStrictlyLatino(label: string, title: string): boolean {
  const combined = `${label} ${title}`.toLowerCase();
  if (combined.includes('castellano') || combined.includes('subtitul') || combined.includes('catalan')) {
    return false;
  }
  return combined.includes('latino');
}

export async function fetchLatinoCatalogPage(options: {
  categoria?: string;
  genero?: string;
  fecha?: string;
  page?: number;
}): Promise<AnimeSummary[]> {
  const categoria = options.categoria || 'latino';
  const genero = options.genero || 'false';
  const fecha = options.fecha || 'false';
  const page = options.page || 1;
  const url = `https://latanime.org/animes?fecha=${encodeURIComponent(fecha)}&genero=${encodeURIComponent(genero)}&letra=false&categoria=${encodeURIComponent(categoria)}&p=${page}`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const now = new Date().toISOString();
    const results: AnimeSummary[] = [];

    $('a[href^="https://latanime.org/anime/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const slug = href.split('/anime/')[1]?.split(/[?#]/)[0]?.trim();
      if (!slug) return;

      const title = $(el).find('h3').text().trim();
      if (!title) return;

      const imgEl = $(el).find('img').last();
      const rawImg = imgEl.attr('data-src') || imgEl.attr('src') || '';
      const poster = normalizeImageUrl(rawImg);

      const metaSpans = $(el).find('.seriedetails span');
      const langLabel = metaSpans.first().text().trim() || categoria;
      const yearRaw = metaSpans.last().text().replace(/\D/g, '').trim();
      const year = yearRaw.length === 4 ? yearRaw : fecha !== 'false' ? fecha : '2025';

      // Strict Español Latino enforcement (never castellano or subtitled)
      if (!isStrictlyLatino(langLabel, title) && !categoria.toLowerCase().includes('latino')) {
        return;
      }
      if (
        title.toLowerCase().includes('castellano') ||
        langLabel.toLowerCase().includes('castellano') ||
        slug.includes('-castellano')
      ) {
        return;
      }

      const inferredGenres: string[] = [];
      if (genero !== 'false') {
        const found = LATINO_GENRES.find((g) => g.slug === genero);
        if (found) inferredGenres.push(found.label);
      }

      results.push({
        slug,
        title,
        url: href,
        poster,
        year,
        format: mapFormat(categoria),
        genres: inferredGenres,
        addedAt: now,
        updatedAt: now,
      });
    });

    return results;
  } catch {
    return [];
  }
}

export async function searchRemoteLatino(query: string): Promise<AnimeSummary[]> {
  if (!query.trim()) return [];
  const url = `https://latanime.org/buscar?q=${encodeURIComponent(query.trim())}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const now = new Date().toISOString();
    const found: AnimeSummary[] = [];

    $('a[href^="https://latanime.org/anime/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const slug = href.split('/anime/')[1]?.split(/[?#]/)[0]?.trim();
      if (!slug) return;
      const title = $(el).find('h3').text().trim();
      if (!title) return;

      const metaSpans = $(el).find('.seriedetails span');
      const langLabel = metaSpans.first().text().trim();
      if (!isStrictlyLatino(langLabel, title)) return;

      const imgEl = $(el).find('img').last();
      const rawImg = imgEl.attr('data-src') || imgEl.attr('src') || '';
      const poster = normalizeImageUrl(rawImg);
      const yearRaw = metaSpans.last().text().replace(/\D/g, '').trim();

      const item: AnimeSummary = {
        slug,
        title,
        url: href,
        poster,
        year: yearRaw.length === 4 ? yearRaw : '2024',
        format: mapFormat(langLabel),
        genres: [],
        addedAt: now,
        updatedAt: now,
      };
      upsertAnimeSummary(item);
      found.push(item);
    });
    return found;
  } catch {
    return [];
  }
}

interface RphoenixSeriesDef {
  slug: string;
  label: string;
  title: string;
  altTitle: string;
  year: string;
  format: AnimeSummary['format'];
  poster: string;
  genres: string[];
  synopsis: string;
}

const RPHOENIX_DXD_SERIES: RphoenixSeriesDef[] = [
  {
    slug: 'rphx-highschool-dxd-latino',
    label: 'Highschool DxD',
    title: 'High School DxD (Español Latino)',
    altTitle: 'High School DxD · Temporada 1 (Fandub Latino)',
    year: '2012',
    format: 'Serie Latino',
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/nx11617-nmxMU9Zh3H5R.jpg',
    genres: ['Acción', 'Comedia', 'Fantasía', 'Harem', 'Romance', 'Sobrenatural', 'Escolares'],
    synopsis:
      'Issei Hyoudou es un estudiante de preparatoria común que tras ser asesinado en su primera cita es reencarnado como un demonio bajo el servicio de la heredera del clan Gremory, Rias Gremory, entrando en una guerra oculta entre demonios, ángeles caídos y facciones sobrenaturales.',
  },
  {
    slug: 'rphx-highschool-dxd-new-latino',
    label: 'Highschool DxD New',
    title: 'High School DxD New (Español Latino)',
    altTitle: 'High School DxD · Temporada 2 (Fandub Latino)',
    year: '2013',
    format: 'Serie Latino',
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/nx15451-A5T54vmxUq9t.jpg',
    genres: ['Acción', 'Comedia', 'Fantasía', 'Harem', 'Romance', 'Sobrenatural', 'Escolares'],
    synopsis:
      'Segunda temporada de High School DxD. El Club de Investigación Oculta enfrenta la conspiración de las Espadas Excalibur robadas y el peligroso choque entre los tres líderes de las facciones bíblicas, incluyendo el arco del Emperador Dragón Blanco.',
  },
  {
    slug: 'rphx-highschool-dxd-ova-latino',
    label: 'Highschool DxD OVA',
    title: 'High School DxD OVA y Especiales (Español Latino)',
    altTitle: 'High School DxD OVA / Specials (Fandub Latino)',
    year: '2012',
    format: 'OVA Latino',
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/12729.jpg',
    genres: ['Comedia', 'Fantasía', 'Harem', 'Romance', 'Sobrenatural', 'Escolares'],
    synopsis:
      'Colección oficial de OVAs y episodios especiales de High School DxD con doblaje en español latino, incluyendo los capítulos especiales del Club de Investigación Oculta y la aventura del entrenamiento de verano.',
  },
  {
    slug: 'rphx-highschool-dxd-born-latino',
    label: 'Highschool DxD Born',
    title: 'High School DxD BorN (Español Latino)',
    altTitle: 'High School DxD · Temporada 3 (Fandub Latino)',
    year: '2015',
    format: 'Serie Latino',
    poster: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20745-HzWTPFv0P13I.jpg',
    genres: ['Acción', 'Comedia', 'Fantasía', 'Harem', 'Romance', 'Sobrenatural', 'Escolares'],
    synopsis:
      'Tercera temporada de High School DxD. Durante las vacaciones en el Inframundo junto a la casa Gremory, Issei y su equipo se entrenan para los Juegos de Clasificación mientras la Brigada del Caos libera nuevas amenazas.',
  },
];

async function fetchAndCacheRphoenixDxdDetail(
  slug: string,
  forceRefresh = false,
  notifyNewEpisodes = true
): Promise<AnimeDetail | null> {
  const def = RPHOENIX_DXD_SERIES.find((d) => d.slug === slug);
  if (!def) return null;

  const cached = getAnimeDetailCache(slug);
  if (cached && !forceRefresh) {
    const ageMs = Date.now() - new Date(cached.updatedAt).getTime();
    if (ageMs < 20 * 60 * 1000 && cached.episodes.length > 0) {
      return cached;
    }
  }

  const feedUrl = `https://rphoenixfandub.blogspot.com/feeds/posts/default/-/${encodeURIComponent(def.label)}?alt=json&max-results=50`;
  const labelPageUrl = `https://rphoenixfandub.blogspot.com/search/label/${encodeURIComponent(def.label)}?m=1`;

  try {
    const res = await fetch(feedUrl, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return cached ?? null;
    const json = (await res.json()) as {
      feed?: {
        entry?: {
          title?: { $t?: string };
          link?: { rel?: string; href?: string }[];
          media$thumbnail?: { url?: string };
        }[];
      };
    };

    const rawEntries = json.feed?.entry || [];
    const episodes: EpisodeSummary[] = [];
    const seenPost = new Set<string>();

    for (const entry of rawEntries) {
      const rawTitle = (entry.title?.$t || '').replace(/\s+/g, ' ').trim();
      const postUrl = (entry.link || []).find((l) => l.rel === 'alternate')?.href?.trim();
      if (!rawTitle || !postUrl || seenPost.has(postUrl)) continue;

      if (/\b(trailer|tráiler|podcast|como se hizo|region 4|opening|ending)\b/i.test(rawTitle)) {
        continue;
      }

      const epMatch = rawTitle.match(/episodio\s*(\d+(?:\.\d+)?)/i);
      const ovaMatch = rawTitle.match(/\bova\s*(\d+(?:\.\d+)?)/i);
      const isEspecial = /\bespecial(?:es)?\b/i.test(rawTitle);
      if (!epMatch && !ovaMatch && !isEspecial) continue;

      seenPost.add(postUrl);

      let epNumber = 1;
      if (epMatch) epNumber = Number(epMatch[1]);
      else if (ovaMatch) epNumber = Number(ovaMatch[1]);
      else if (isEspecial) epNumber = 99;

      const cleanTitle = rawTitle
        .replace(/\(español latino fandub\)/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      const thumbRaw = entry.media$thumbnail?.url || '';
      const thumb = thumbRaw ? thumbRaw.replace(/\/s\d+(?:-c)?\//, '/s640/') : def.poster;
      const epSlug = `rphx__${Buffer.from(postUrl, 'utf8').toString('base64url')}`;

      episodes.push({
        slug: epSlug,
        number: epNumber,
        title: cleanTitle || `Episodio ${epNumber}`,
        thumbnail: thumb,
        url: postUrl,
      });
    }

    episodes.sort((a, b) => a.number - b.number);
    const now = new Date().toISOString();
    const detail: AnimeDetail = {
      slug: def.slug,
      title: def.title,
      altTitle: def.altTitle,
      url: labelPageUrl,
      poster: def.poster,
      year: def.year,
      releaseDateText: `${def.year} · Doblaje Español Latino`,
      format: def.format,
      genres: def.genres,
      synopsis: def.synopsis,
      episodeCount: episodes.length,
      addedAt: cached?.addedAt || now,
      updatedAt: now,
      episodes,
    };

    const diff = saveAnimeDetailCache(detail);
    if (notifyNewEpisodes && diff.newEpisodesCount > 0 && cached) {
      broadcastUpdate({
        id: crypto.randomUUID(),
        type: 'new-episode',
        animeSlug: detail.slug,
        animeTitle: detail.title,
        episodeTitle: diff.latestEpisodeTitle,
        poster: detail.poster,
        year: detail.year,
        createdAt: now,
      });
    }

    return detail;
  } catch (err) {
    console.error(`[animeSync] Failed rphoenix DxD ${slug}:`, err);
    return cached ?? null;
  }
}

async function syncRphoenixDxdSeries(notifyNew: boolean): Promise<number> {
  let newlyDiscovered = 0;
  const results = await Promise.allSettled(
    RPHOENIX_DXD_SERIES.map(async (def) => {
      const existed = Boolean(getCatalogMap()[def.slug]);
      const detail = await fetchAndCacheRphoenixDxdDetail(def.slug, false, notifyNew);
      return { def, existed, detail };
    })
  );
  for (const res of results) {
    if (res.status === 'fulfilled' && res.value.detail && !res.value.existed) {
      newlyDiscovered++;
      if (notifyNew) {
        broadcastUpdate({
          id: crypto.randomUUID(),
          type: 'new-anime',
          animeSlug: res.value.detail.slug,
          animeTitle: res.value.detail.title,
          poster: res.value.detail.poster,
          year: res.value.detail.year,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
  return newlyDiscovered;
}

export async function fetchAndCacheAnimeDetail(
  slug: string,
  forceRefresh = false,
  notifyNewEpisodes = true
): Promise<AnimeDetail | null> {
  if (slug.startsWith('rphx-')) {
    return fetchAndCacheRphoenixDxdDetail(slug, forceRefresh, notifyNewEpisodes);
  }

  const cached = getAnimeDetailCache(slug);
  if (cached && !forceRefresh) {
    const ageMs = Date.now() - new Date(cached.updatedAt).getTime();
    if (ageMs < 15 * 60 * 1000 && cached.episodes.length > 0) {
      return cached;
    }
  }

  const url = `https://latanime.org/anime/${encodeURIComponent(slug)}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return cached ?? null;
    const html = await res.text();
    const $ = cheerio.load(html);

    const title = $('h2').first().text().trim() || cached?.title || slug;
    if (title.toLowerCase().includes('castellano') || slug.includes('-castellano')) {
      return cached ?? null;
    }

    const altTitle = $('h3.fs-6').first().text().trim() || undefined;
    const releaseDateText = $('.span-tiempo').first().text().trim() || '';
    const yearMatch = releaseDateText.match(/\b(19\d{2}|20\d{2})\b/);
    const existingSummary = getCatalogMap()[slug];
    const year = yearMatch?.[1] || existingSummary?.year || '2024';

    const genres: string[] = [];
    $('a[href*="/genero/"]').each((_, el) => {
      const label = $(el).text().trim();
      if (label && !genres.includes(label)) genres.push(label);
    });

    const synopsis = $('p.my-2.opacity-75').first().text().trim() || existingSummary?.synopsis || '';
    const posterRaw =
      $('meta[property="og:image"]').attr('content') ||
      $('.col-lg-3 img, .serieimg img').first().attr('data-src') ||
      $('.col-lg-3 img, .serieimg img').first().attr('src') ||
      existingSummary?.poster ||
      '';
    const poster = normalizeImageUrl(posterRaw);

    const episodes: EpisodeSummary[] = [];
    const seenEp = new Set<string>();
    $('a[href^="https://latanime.org/ver/"]').each((idx, el) => {
      const epUrl = $(el).attr('href') || '';
      const epSlug = epUrl.split('/ver/')[1]?.split(/[?#]/)[0]?.trim();
      if (!epSlug || seenEp.has(epSlug)) return;
      seenEp.add(epSlug);
      const epText = $(el).text().replace(/\s+/g, ' ').trim();
      const numMatch = epText.match(/capitulo\s+(\d+(?:\.\d+)?)/i) || epSlug.match(/episodio-(\d+(?:\.\d+)?)/i);
      const epNumber = numMatch ? Number(numMatch[1]) : idx + 1;
      const thumbRaw = $(el).find('img').attr('data-src') || $(el).find('img').attr('src') || '';
      episodes.push({
        slug: epSlug,
        number: epNumber,
        title: epText || `Episodio ${epNumber}`,
        thumbnail: normalizeImageUrl(thumbRaw) || poster,
        url: epUrl,
      });
    });

    episodes.sort((a, b) => a.number - b.number);

    const now = new Date().toISOString();
    const detail: AnimeDetail = {
      slug,
      title,
      altTitle,
      url,
      poster,
      year,
      releaseDateText,
      format: existingSummary?.format || mapFormat(title),
      genres: genres.length > 0 ? genres : existingSummary?.genres || [],
      synopsis,
      episodeCount: episodes.length,
      airing: existingSummary?.airing,
      addedAt: existingSummary?.addedAt || now,
      updatedAt: now,
      episodes,
    };

    const diff = saveAnimeDetailCache(detail);
    if (notifyNewEpisodes && diff.newEpisodesCount > 0 && cached) {
      broadcastUpdate({
        id: crypto.randomUUID(),
        type: 'new-episode',
        animeSlug: detail.slug,
        animeTitle: detail.title,
        episodeTitle: diff.latestEpisodeTitle,
        poster: detail.poster,
        year: detail.year,
        createdAt: now,
      });
    }

    return detail;
  } catch (err) {
    console.error(`[animeSync] Failed detail ${slug}:`, err);
    return cached ?? null;
  }
}

const seenHomeEpSlugs = new Set<string>();
let homeEpBaselineReady = false;

async function resolveParentAnimeSlugFromEpisode(epSlug: string): Promise<string | null> {
  try {
    const res = await fetch(`https://latanime.org/ver/${encodeURIComponent(epSlug)}`, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const parentHref = $('a[href^="https://latanime.org/anime/"]').first().attr('href') || '';
    const slug = parentHref.split('/anime/')[1]?.split(/[?#]/)[0]?.trim();
    return slug || null;
  } catch {
    return null;
  }
}

export async function syncHomepageLatestLatino(notifyNew: boolean): Promise<number> {
  let newlyDiscovered = 0;
  try {
    const res = await fetch('https://latanime.org/', {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return 0;
    const html = await res.text();
    const $ = cheerio.load(html);
    const now = new Date().toISOString();

    // 1. Check "Últimos capítulos" strictly filtered to "Latino" badge (never Castellano / subbed Anime)
    const newLatinoEpTargets: { epSlug: string; epLabel: string }[] = [];
    $('a[href^="https://latanime.org/ver/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const epSlug = href.split('/ver/')[1]?.split(/[?#]/)[0]?.trim();
      if (!epSlug) return;

      const spans = $(el)
        .find('span')
        .map((__, s) => $(s).text().trim().toLowerCase())
        .get();
      const isLatinoBadge = spans.includes('latino') && !spans.includes('castellano');
      if (!isLatinoBadge) return;

      const epLabel = $(el).find('h2, h3, p').first().text().replace(/\s+/g, ' ').trim();
      if (epLabel.toLowerCase().includes('castellano')) return;

      if (!seenHomeEpSlugs.has(epSlug)) {
        seenHomeEpSlugs.add(epSlug);
        if (homeEpBaselineReady) {
          newLatinoEpTargets.push({ epSlug, epLabel });
        }
      }
    });
    homeEpBaselineReady = true;

    // Refresh parent series details immediately for newly detected homepage Latino episodes
    if (newLatinoEpTargets.length > 0) {
      const refreshedParents = new Set<string>();
      for (let i = 0; i < Math.min(newLatinoEpTargets.length, 10); i += 4) {
        const chunk = newLatinoEpTargets.slice(i, i + 4);
        await Promise.allSettled(
          chunk.map(async ({ epSlug, epLabel }) => {
            const parentSlug = await resolveParentAnimeSlugFromEpisode(epSlug);
            if (!parentSlug || refreshedParents.has(parentSlug)) return;
            refreshedParents.add(parentSlug);
            const prevCached = getAnimeDetailCache(parentSlug);
            const detail = await fetchAndCacheAnimeDetail(parentSlug, true, true);
            if (detail && !prevCached && notifyNew) {
              broadcastUpdate({
                id: crypto.randomUUID(),
                type: 'new-episode',
                animeSlug: detail.slug,
                animeTitle: detail.title,
                episodeTitle: epLabel || detail.episodes[detail.episodes.length - 1]?.title,
                poster: detail.poster,
                year: detail.year,
                createdAt: now,
              });
            }
          })
        );
      }
    }

    // 2. Check featured/added anime cards on homepage strictly matching Latino
    $('a[href^="https://latanime.org/anime/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const slug = href.split('/anime/')[1]?.split(/[?#]/)[0]?.trim();
      if (!slug || slug.includes('-castellano')) return;

      const title =
        $(el).find('h2, h3, h4').first().text().trim() ||
        $(el).attr('title')?.trim() ||
        '';
      if (!title || !isStrictlyLatino('', title)) return;

      const imgEl = $(el).find('img').last();
      const rawImg = imgEl.attr('data-src') || imgEl.attr('src') || '';
      const poster = normalizeImageUrl(rawImg);

      const { isNew } = upsertAnimeSummary({
        slug,
        title: title.replace(/\s+Ver ahora$/i, '').trim(),
        url: href,
        poster,
        year: String(new Date().getFullYear()),
        format: mapFormat(title),
        genres: [],
        addedAt: now,
        updatedAt: now,
      });

      if (isNew) {
        newlyDiscovered++;
        if (notifyNew) {
          broadcastUpdate({
            id: crypto.randomUUID(),
            type: 'new-anime',
            animeSlug: slug,
            animeTitle: title,
            poster,
            year: String(new Date().getFullYear()),
            createdAt: now,
          });
        }
      }
    });
  } catch {
    // ignore transient homepage fetch error
  }
  return newlyDiscovered;
}

async function crawlAllPagesForCategory(
  categoria: string,
  notifyNew: boolean,
  maxPages = 60
): Promise<number> {
  let newlyDiscovered = 0;
  const batchSize = 5;

  for (let startPage = 1; startPage <= maxPages; startPage += batchSize) {
    const pages: number[] = [];
    for (let p = startPage; p < startPage + batchSize && p <= maxPages; p++) {
      pages.push(p);
    }

    const batchResults = await Promise.all(
      pages.map((p) => fetchLatinoCatalogPage({ categoria, page: p }))
    );

    let sawEmptyPage = false;
    for (const items of batchResults) {
      if (items.length === 0) {
        sawEmptyPage = true;
        continue;
      }
      for (const item of items) {
        const { isNew } = upsertAnimeSummary(item);
        if (isNew) {
          newlyDiscovered++;
          if (notifyNew) {
            broadcastUpdate({
              id: crypto.randomUUID(),
              type: 'new-anime',
              animeSlug: item.slug,
              animeTitle: item.title,
              poster: item.poster,
              year: item.year,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }
    }

    if (sawEmptyPage) break;
  }

  return newlyDiscovered;
}

async function syncEmisionLatino(notifyNew: boolean): Promise<number> {
  let newlyDiscovered = 0;
  for (let p = 1; p <= 4; p++) {
    try {
      const url = p === 1 ? 'https://latanime.org/emision' : `https://latanime.org/emision?p=${p}`;
      const emRes = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'text/html' },
        signal: AbortSignal.timeout(10000),
      });
      if (!emRes.ok) break;
      const html = await emRes.text();
      const $ = cheerio.load(html);
      let cardsFound = 0;

      $('a[href^="https://latanime.org/anime/"]').each((_, el) => {
        cardsFound++;
        const href = $(el).attr('href') || '';
        const slug = href.split('/anime/')[1]?.split(/[?#]/)[0]?.trim();
        const title = $(el).find('h3').text().trim() || $(el).text().trim();
        const metaSpans = $(el).find('.seriedetails span');
        const langLabel = metaSpans.first().text().trim();
        const yearRaw = metaSpans.last().text().replace(/\D/g, '').trim();

        if (!slug || !title || !isStrictlyLatino(langLabel, title) || slug.includes('-castellano')) {
          return;
        }
        const imgEl = $(el).find('img').last();
        const poster = normalizeImageUrl(imgEl.attr('data-src') || imgEl.attr('src') || '');
        const year = yearRaw.length === 4 ? yearRaw : String(new Date().getFullYear());

        const { isNew } = upsertAnimeSummary({
          slug,
          title,
          url: href,
          poster,
          year,
          format: mapFormat(langLabel || title),
          genres: [],
          airing: true,
          addedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        if (isNew) {
          newlyDiscovered++;
          if (notifyNew) {
            broadcastUpdate({
              id: crypto.randomUUID(),
              type: 'new-anime',
              animeSlug: slug,
              animeTitle: title,
              poster,
              year,
              createdAt: new Date().toISOString(),
            });
          }
        }
      });

      if (cardsFound < 10) break;
    } catch {
      break;
    }
  }
  return newlyDiscovered;
}

let syncRunning = false;

export async function runLatinoSync(options?: {
  pages?: number;
  fullCatalog?: boolean;
  notifyNew?: boolean;
}): Promise<{
  totalCatalog: number;
  newlyDiscovered: number;
}> {
  if (syncRunning) {
    return { totalCatalog: getCatalogList().length, newlyDiscovered: 0 };
  }
  syncRunning = true;
  let newlyDiscovered = 0;

  try {
    const notifyNew = options?.notifyNew ?? false;
    const fullCatalog = options?.fullCatalog ?? false;
    const pagesToFetch = options?.pages ?? 3;

    // 1. Always check homepage "/" latest Latino episodes & newly listed Latino series first
    newlyDiscovered += await syncHomepageLatestLatino(notifyNew);

    // 2. Check emision airing Latino series
    newlyDiscovered += await syncEmisionLatino(notifyNew);

    // 3. Crawl either full latanime.org catalog across ALL Latino categories OR top recent pages
    if (fullCatalog) {
      for (const cat of ['latino', 'Película Latino', 'ova-latino', 'latino-sin-censura']) {
        newlyDiscovered += await crawlAllPagesForCategory(cat, notifyNew, 60);
      }
    } else {
      const tasks: Promise<AnimeSummary[]>[] = [];
      for (let p = 1; p <= pagesToFetch; p++) {
        tasks.push(fetchLatinoCatalogPage({ categoria: 'latino', page: p }));
      }
      tasks.push(fetchLatinoCatalogPage({ categoria: 'Película Latino', page: 1 }));
      tasks.push(fetchLatinoCatalogPage({ categoria: 'ova-latino', page: 1 }));
      tasks.push(fetchLatinoCatalogPage({ categoria: 'latino-sin-censura', page: 1 }));

      const batches = await Promise.allSettled(tasks);
      for (const result of batches) {
        if (result.status !== 'fulfilled') continue;
        for (const item of result.value) {
          const { isNew } = upsertAnimeSummary(item);
          if (isNew) {
            newlyDiscovered++;
            if (notifyNew) {
              broadcastUpdate({
                id: crypto.randomUUID(),
                type: 'new-anime',
                animeSlug: item.slug,
                animeTitle: item.title,
                poster: item.poster,
                year: item.year,
                createdAt: new Date().toISOString(),
              });
            }
          }
        }
      }
    }

    // 4. Keep High School DxD Español Latino Fandub series synced in Series catalog
    newlyDiscovered += await syncRphoenixDxdSeries(notifyNew);

    // 5. Enrich genres/synopsis for up to 15 catalog entries lacking genres
    const needingEnrichment = getCatalogList()
      .filter((a) => a.genres.length === 0)
      .slice(0, 15);
    await Promise.allSettled(needingEnrichment.map((a) => fetchAndCacheAnimeDetail(a.slug, false, false)));

    setLastSyncAt(new Date().toISOString());
    return { totalCatalog: getCatalogList().length, newlyDiscovered };
  } finally {
    syncRunning = false;
  }
}

export function startAutoSyncScheduler(): void {
  // Initial full crawl of all latanime.org Latino categories in background (silent so no notification spam on boot)
  runLatinoSync({ fullCatalog: true, notifyNew: false })
    .then((res) => {
      console.log(`[animeSync] Full latanime.org Latino catalog synced: ${res.totalCatalog} series`);
    })
    .catch((err) => {
      console.error('[animeSync] Initial full sync error:', err);
    });

  // Fast auto-sync every 2 minutes checking latanime.org homepage episodes + recent pages
  setInterval(() => {
    runLatinoSync({ pages: 3, fullCatalog: false, notifyNew: true }).catch((err) => {
      console.error('[animeSync] Scheduled fast sync error:', err);
    });
  }, 2 * 60 * 1000);

  // Periodic full-catalog sweep every 30 minutes to pick up deeper changes
  setInterval(() => {
    runLatinoSync({ fullCatalog: true, notifyNew: true }).catch((err) => {
      console.error('[animeSync] Scheduled full sweep error:', err);
    });
  }, 30 * 60 * 1000);
}
