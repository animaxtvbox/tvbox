import * as cheerio from 'cheerio';
import fs from 'node:fs';
import path from 'node:path';
import { resolveVerifiedDoramaServers } from './streamResolver.ts';
import type { DoramaDetail, DoramaOrigin, DoramaSummary, EpisodeSummary } from './types.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const DATA_DIR = path.join(process.cwd(), 'data');
const DORAMA_DB_FILE = path.join(DATA_DIR, 'animax-doramas.json');

export const DORAMA_GENRES: { slug: string; label: string }[] = [
  { slug: 'romance', label: 'Romance' },
  { slug: 'comedia', label: 'Comedia' },
  { slug: 'drama', label: 'Drama' },
  { slug: 'accion', label: 'Acción' },
  { slug: 'thriller', label: 'Thriller' },
  { slug: 'misterio', label: 'Misterio' },
  { slug: 'fantasia', label: 'Fantasía' },
  { slug: 'historico', label: 'Histórico' },
  { slug: 'escolar', label: 'Escolar' },
  { slug: 'policial', label: 'Policial' },
  { slug: 'medico', label: 'Médico' },
  { slug: 'ciencia-ficcion', label: 'Ciencia Ficción' },
  { slug: 'sobrenatural', label: 'Sobrenatural' },
  { slug: 'melodrama', label: 'Melodrama' },
  { slug: 'familiar', label: 'Familiar' },
  { slug: 'psicologico', label: 'Psicológico' },
  { slug: 'deporte', label: 'Deporte' },
  { slug: 'artes-marciales', label: 'Artes marciales' },
];

interface PersistedDoramaDb {
  catalog: Record<string, DoramaSummary>;
  details: Record<string, { data: DoramaDetail; fetchedAt: string }>;
  lastSyncAt: string | null;
}

const doramaDb: PersistedDoramaDb = {
  catalog: {},
  details: {},
  lastSyncAt: null,
};

let saveTimer: NodeJS.Timeout | null = null;
let syncingPromise: Promise<{ added: number; total: number }> | null = null;
let verifyingPromise: Promise<number> | null = null;

function loadDoramaDb(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DORAMA_DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DORAMA_DB_FILE, 'utf8')) as Partial<PersistedDoramaDb>;
      if (parsed.catalog) doramaDb.catalog = parsed.catalog;
      if (parsed.details) doramaDb.details = parsed.details;
      if (parsed.lastSyncAt) doramaDb.lastSyncAt = parsed.lastSyncAt;
    }
  } catch (err) {
    console.error('[doramasSync] Failed to load cache:', err);
  }
}

loadDoramaDb();

export function flushDoramaDbNow(): void {
  try {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DORAMA_DB_FILE, JSON.stringify(doramaDb));
  } catch (err) {
    console.error('[doramasSync] Failed to flush cache:', err);
  }
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DORAMA_DB_FILE, JSON.stringify(doramaDb));
    } catch (err) {
      console.error('[doramasSync] Failed to write cache:', err);
    }
  }, 800);
}

function normalizeImageUrl(raw: string, baseHost = 'https://www.doramasyt.com'): string {
  if (!raw) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  if (raw.startsWith('/')) return `${baseHost}${raw}`;
  return raw;
}

function isLatinoDorama(slug: string, title: string): boolean {
  const combined = `${slug} ${title}`.toLowerCase();
  return /\blatino\b/i.test(combined);
}

function cleanDoramaTitle(raw: string): string {
  return raw
    .replace(/\s+(?:Sub\s+Español|Español\s+Latino)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitleKey(title: string): string {
  return cleanDoramaTitle(title)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:latino|temporada\s*\d+|season\s*\d+|s\d+)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function originFromHint(hint: string, formatHint?: DoramaSummary['format']): DoramaOrigin {
  const lower = hint.toLowerCase();
  if (
    lower.includes('k-drama') ||
    lower.includes('kdrama') ||
    lower.includes('corea') ||
    lower.includes('korea')
  ) {
    return 'Corea (K-Drama)';
  }
  if (lower.includes('c-drama') || lower.includes('cdrama') || lower.includes('china')) {
    return 'China (C-Drama)';
  }
  if (
    lower.includes('j-drama') ||
    lower.includes('jdrama') ||
    lower.includes('japon') ||
    lower.includes('japón') ||
    lower.includes('japan')
  ) {
    return 'Japón (J-Drama)';
  }
  if (formatHint === 'Película Latino') return 'Película Latino';
  return 'Asia & Otros';
}

const ORIGIN_PRIORITY: Record<DoramaOrigin, number> = {
  'Corea (K-Drama)': 4,
  'China (C-Drama)': 4,
  'Japón (J-Drama)': 4,
  'Película Latino': 3,
  'Asia & Otros': 1,
};

function upsertDoramaSummary(summary: DoramaSummary): void {
  const existing = doramaDb.catalog[summary.slug];
  if (!existing) {
    doramaDb.catalog[summary.slug] = summary;
  } else {
    const keepOrigin =
      ORIGIN_PRIORITY[existing.origin] >= ORIGIN_PRIORITY[summary.origin]
        ? existing.origin
        : summary.origin;
    doramaDb.catalog[summary.slug] = {
      ...existing,
      ...summary,
      origin: keepOrigin,
      genres: summary.genres.length > 0 ? summary.genres : existing.genres,
      synopsis: summary.synopsis || existing.synopsis,
      episodeCount: summary.episodeCount || existing.episodeCount,
      verifiedStream: summary.verifiedStream ?? existing.verifiedStream,
      addedAt: existing.addedAt,
      updatedAt: summary.updatedAt,
    };
  }
  scheduleSave();
}

export function markDoramaVerified(slug: string, ok: boolean): void {
  const item = doramaDb.catalog[slug];
  if (item) {
    item.verifiedStream = ok;
    scheduleSave();
  }
}

async function fetchDoramaListingPage(
  url: string,
  defaultOrigin: DoramaOrigin,
  defaultFormat: DoramaSummary['format'] = 'Dorama Latino'
): Promise<DoramaSummary[]> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const now = new Date().toISOString();
    const items: DoramaSummary[] = [];

    $('a[href^="https://www.doramasyt.com/dorama/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const slug = href.split('/dorama/')[1]?.split(/[?#]/)[0]?.trim();
      if (!slug) return;

      const title = cleanDoramaTitle($(el).find('h3').text().trim() || $(el).text().trim());
      if (!title || !isLatinoDorama(slug, title)) return;

      const poster = normalizeImageUrl(
        $(el).find('img').attr('data-src') || $(el).find('img').attr('src') || ''
      );
      if (!poster || poster.includes('anime.png') || poster.includes('capblank')) return;

      const metaText = $(el).find('span').text().trim();
      const yearMatch = metaText.match(/\b(19\d{2}|20\d{2})\b/);
      const year = yearMatch ? yearMatch[1] : '2024';

      const format: DoramaSummary['format'] =
        /pelicula|película/i.test(metaText) || defaultFormat === 'Película Latino'
          ? 'Película Latino'
          : /live-action/i.test(slug + ' ' + metaText)
            ? 'Live Action Latino'
            : 'Dorama Latino';

      items.push({
        slug,
        title,
        url: href,
        poster,
        year,
        origin: defaultOrigin,
        format,
        genres: [],
        addedAt: now,
        updatedAt: now,
      });
    });

    return items;
  } catch {
    return [];
  }
}

async function fetchSerieskaoDoramaPage(pageNum: number): Promise<DoramaSummary[]> {
  try {
    const url = `https://serieskao.top/generos/dorama?page=${pageNum}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    const now = new Date().toISOString();
    const items: DoramaSummary[] = [];

    $('a.card__link[href*="/serie/"], a.card__link[href*="/pelicula/"]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      const isMovie = href.includes('/pelicula/');
      const rawSlug = href.split(isMovie ? '/pelicula/' : '/serie/')[1]?.split(/[?#]/)[0]?.trim();
      if (!rawSlug || !/^[a-zA-Z0-9_-]+$/.test(rawSlug)) return;

      const title = cleanDoramaTitle(
        $(el).find('.card__title, h3, h2').first().text().trim() ||
          $(el).find('img').attr('alt')?.trim() ||
          ''
      );
      if (!title) return;

      const poster = normalizeImageUrl(
        $(el).find('img').attr('data-src') || $(el).find('img').attr('src') || '',
        'https://serieskao.top'
      );
      if (!poster) return;

      const metaText = $(el).text().trim();
      const yearMatch = metaText.match(/\b(19\d{2}|20\d{2})\b/);
      const year = yearMatch ? yearMatch[1] : '2024';

      const slug = isMovie ? `sk__pelicula__${rawSlug}` : `sk__serie__${rawSlug}`;
      items.push({
        slug,
        title,
        url: `https://serieskao.top${href.startsWith('/') ? href : `/${href}`}`,
        poster: poster.replace('/w200/', '/w342/'),
        year,
        origin: isMovie ? 'Película Latino' : 'Asia & Otros',
        format: isMovie ? 'Película Latino' : 'Dorama Latino',
        genres: [],
        addedAt: now,
        updatedAt: now,
      });
    });

    return items;
  } catch {
    return [];
  }
}

async function crawlGenrePages(
  baseUrl: string,
  maxPages: number,
  origin: DoramaOrigin,
  format: DoramaSummary['format'] = 'Dorama Latino'
): Promise<number> {
  let count = 0;
  for (let start = 1; start <= maxPages; start += 10) {
    const batch: Promise<DoramaSummary[]>[] = [];
    for (let p = start; p < start + 10 && p <= maxPages; p++) {
      const sep = baseUrl.includes('?') ? '&' : '?';
      batch.push(fetchDoramaListingPage(`${baseUrl}${sep}p=${p}`, origin, format));
    }
    const pages = await Promise.all(batch);
    let pageHasLinks = false;
    for (const list of pages) {
      if (list.length > 0) pageHasLinks = true;
      for (const item of list) {
        if (!doramaDb.catalog[item.slug]) count++;
        upsertDoramaSummary(item);
      }
    }
    if (!pageHasLinks && start > 12) break;
  }
  return count;
}

async function crawlSerieskaoDoramas(maxPages = 20): Promise<number> {
  let added = 0;
  const activeTitles = new Set(
    Object.values(doramaDb.catalog)
      .filter((d) => !d.slug.startsWith('sk__') && d.verifiedStream !== false)
      .map((d) => normalizeTitleKey(d.title))
  );

  for (let start = 1; start <= maxPages; start += 6) {
    const batch: Promise<DoramaSummary[]>[] = [];
    for (let p = start; p < start + 6 && p <= maxPages; p++) {
      batch.push(fetchSerieskaoDoramaPage(p));
    }
    const pages = await Promise.all(batch);
    let any = false;
    for (const list of pages) {
      if (list.length > 0) any = true;
      for (const item of list) {
        const key = normalizeTitleKey(item.title);
        if (key && activeTitles.has(key) && !doramaDb.catalog[item.slug]) continue;
        if (!doramaDb.catalog[item.slug]) added++;
        upsertDoramaSummary(item);
      }
    }
    if (!any) break;
  }
  return added;
}

export async function runDoramasSync(): Promise<{ added: number; total: number }> {
  if (syncingPromise) return syncingPromise;

  syncingPromise = (async () => {
    let added = 0;
    try {
      const [kd, cd, jd, tw, th, hk, mv] = await Promise.all([
        crawlGenrePages('https://www.doramasyt.com/doramas?genero=k-drama', 25, 'Corea (K-Drama)'),
        crawlGenrePages('https://www.doramasyt.com/doramas?genero=c-drama', 12, 'China (C-Drama)'),
        crawlGenrePages('https://www.doramasyt.com/doramas?genero=j-drama', 8, 'Japón (J-Drama)'),
        crawlGenrePages('https://www.doramasyt.com/doramas?genero=tw-drama', 5, 'Asia & Otros'),
        crawlGenrePages('https://www.doramasyt.com/doramas?genero=thai-drama', 5, 'Asia & Otros'),
        crawlGenrePages('https://www.doramasyt.com/doramas?genero=hk-drama', 3, 'Asia & Otros'),
        crawlGenrePages(
          'https://www.doramasyt.com/peliculas',
          14,
          'Película Latino',
          'Película Latino'
        ),
      ]);
      added += kd + cd + jd + tw + th + hk + mv;

      // Full DoramasYT Latino directory sweep + SeriesKao Dorama catalog
      added += await crawlGenrePages('https://www.doramasyt.com/doramas', 95, 'Asia & Otros');
      added += await crawlSerieskaoDoramas(20);

      doramaDb.lastSyncAt = new Date().toISOString();
      scheduleSave();
    } catch (err) {
      console.error('[doramasSync] Sync failed:', err);
    } finally {
      syncingPromise = null;
    }
    return { added, total: Object.keys(doramaDb.catalog).length };
  })();

  return syncingPromise;
}

async function episodeExists(epUrl: string): Promise<boolean> {
  try {
    const res = await fetch(epUrl, {
      method: 'HEAD',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(4000),
      redirect: 'manual',
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

async function detectEpisodeCount(epBase: string, isMovie: boolean): Promise<number> {
  if (isMovie) return 1;

  let low = 1;
  let probe = 16;
  while (probe <= 128) {
    const ok = await episodeExists(`https://www.doramasyt.com/ver/${epBase}-episodio-${probe}`);
    if (!ok) break;
    low = probe;
    probe *= 2;
  }

  let high = Math.min(probe - 1, 160);
  if (low === 1 && !(await episodeExists(`https://www.doramasyt.com/ver/${epBase}-episodio-2`))) {
    return 1;
  }
  if (low === 1) {
    low = 2;
    high = 15;
  }

  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const ok = await episodeExists(`https://www.doramasyt.com/ver/${epBase}-episodio-${mid}`);
    if (ok) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low;
}

async function fetchSerieskaoDoramaDetail(slug: string, forceRefresh = false): Promise<DoramaDetail | null> {
  const existingCache = doramaDb.details[slug];
  if (existingCache && !forceRefresh) {
    const ageMs = Date.now() - new Date(existingCache.fetchedAt).getTime();
    if (ageMs < 6 * 60 * 60 * 1000 && existingCache.data.episodes.length > 0) {
      return existingCache.data;
    }
  }

  const isMovie = slug.startsWith('sk__pelicula__');
  const realSlug = slug.replace(/^sk__(?:serie|pelicula)__/, '');
  const url = `https://serieskao.top/${isMovie ? 'pelicula' : 'serie'}/${encodeURIComponent(realSlug)}`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return existingCache?.data || null;
    const html = await res.text();
    const $ = cheerio.load(html);

    const rawTitle = cleanDoramaTitle(
      $('h1').first().text().trim() || doramaDb.catalog[slug]?.title || realSlug.replace(/-/g, ' ')
    );
    const poster =
      $('meta[property="og:image"]').attr('content')?.trim() ||
      doramaDb.catalog[slug]?.poster ||
      '';
    const synopsis = (
      $('meta[name="description"]').attr('content')?.trim() ||
      $('.synopsis, .description, p').first().text().trim() ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    const bodyMetaText = $('.meta, .details, main').text().replace(/\s+/g, ' ');
    const yearMatch = bodyMetaText.match(/A[ñn]o:\s*(19\d{2}|20\d{2})|\b(19\d{2}|20\d{2})\b/i);
    const year = yearMatch?.[1] || yearMatch?.[2] || doramaDb.catalog[slug]?.year || '2024';

    const genres: string[] = [];
    $('a[href*="/generos/"]').each((_, el) => {
      const g = $(el).text().trim();
      if (g && g.length <= 24 && !/doramas?/i.test(g) && genres.length < 6) {
        if (!genres.includes(g)) genres.push(g);
      }
    });

    const format: DoramaSummary['format'] = isMovie ? 'Película Latino' : 'Dorama Latino';
    const origin = originFromHint(bodyMetaText, format);

    const episodes: EpisodeSummary[] = [];
    if (isMovie) {
      episodes.push({
        slug,
        number: 1,
        title: 'Película Completa',
        thumbnail: poster,
        url,
      });
    } else {
      let idxCounter = 0;
      $('a.episode-item[data-season][data-episode]').each((_, el) => {
        const s = Number($(el).attr('data-season') || 1);
        const e = Number($(el).attr('data-episode') || 1);
        if (!Number.isFinite(s) || !Number.isFinite(e)) return;
        idxCounter++;
        const epTitleRaw = $(el).find('.episode-item__title').text().trim();
        episodes.push({
          slug: `sk__serie__${realSlug}__t${s}__c${e}`,
          number: idxCounter,
          title: epTitleRaw && !/^Episode \d+$/i.test(epTitleRaw) ? `T${s} Ep.${e} · ${epTitleRaw}` : `T${s} · Episodio ${e}`,
          thumbnail: poster,
          url: `https://serieskao.top/serie/${realSlug}/temporada/${s}/capitulo/${e}`,
        });
      });
    }

    const now = new Date().toISOString();
    const detail: DoramaDetail = {
      slug,
      title: rawTitle,
      url,
      poster,
      year,
      origin,
      format,
      genres,
      synopsis,
      episodeCount: episodes.length,
      verifiedStream: doramaDb.catalog[slug]?.verifiedStream,
      addedAt: doramaDb.catalog[slug]?.addedAt || now,
      updatedAt: now,
      episodes,
    };

    upsertDoramaSummary({
      slug: detail.slug,
      title: detail.title,
      url: detail.url,
      poster: detail.poster,
      year: detail.year,
      origin: detail.origin,
      format: detail.format,
      genres: detail.genres,
      synopsis: detail.synopsis,
      episodeCount: detail.episodeCount,
      verifiedStream: detail.verifiedStream,
      addedAt: detail.addedAt,
      updatedAt: detail.updatedAt,
    });

    doramaDb.details[slug] = { data: detail, fetchedAt: now };
    scheduleSave();
    return detail;
  } catch (err) {
    console.error(`[doramasSync] Error fetching SeriesKao detail ${slug}:`, err);
    return existingCache?.data || null;
  }
}

export async function fetchAndCacheDoramaDetail(
  slug: string,
  forceRefresh = false
): Promise<DoramaDetail | null> {
  if (slug.startsWith('sk__')) {
    return fetchSerieskaoDoramaDetail(slug, forceRefresh);
  }

  const existingCache = doramaDb.details[slug];
  if (existingCache && !forceRefresh) {
    const ageMs = Date.now() - new Date(existingCache.fetchedAt).getTime();
    if (ageMs < 6 * 60 * 60 * 1000 && existingCache.data.episodes.length > 0) {
      return existingCache.data;
    }
  }

  const url = `https://www.doramasyt.com/dorama/${encodeURIComponent(slug)}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return existingCache?.data || null;
    const html = await res.text();
    const $ = cheerio.load(html);

    interface JsonLdDorama {
      '@type'?: string;
      name?: string;
      image?: string;
      description?: string;
      startDate?: string;
    }
    const jsonLdCandidates: JsonLdDorama[] = [];
    $('script[type="application/ld+json"]').each((_, s) => {
      try {
        const txt = $(s).html() || '';
        const obj = JSON.parse(txt) as JsonLdDorama;
        if (obj['@type'] === 'TVSeries' || obj['@type'] === 'Movie') {
          jsonLdCandidates.push(obj);
        }
      } catch {
        // ignore invalid json-ld
      }
    });
    const jsonLd = jsonLdCandidates[0];

    const rawTitle = cleanDoramaTitle(
      jsonLd?.name || $('h1').first().text().trim() || doramaDb.catalog[slug]?.title || slug.replace(/-/g, ' ')
    );
    const poster = normalizeImageUrl(
      jsonLd?.image ||
        $('img[data-src*="thumbs/"], img[src*="thumbs/"]').first().attr('data-src') ||
        $('img[src*="thumbs/"]').first().attr('src') ||
        doramaDb.catalog[slug]?.poster ||
        ''
    );

    const synopsis = (
      jsonLd?.description ||
      $('p.textComplete, .sinopsis, .description').first().text().trim() ||
      ''
    )
      .replace(/\r?\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const rawDate = jsonLd?.startDate || '';
    const yearMatch =
      rawDate.match(/\b(19\d{2}|20\d{2})\b/) ||
      html.match(/Fecha de emisi[oó]n:<\/dt>\s*<dd>[^<]*\b(19\d{2}|20\d{2})\b/i);
    const year = yearMatch?.[1] || doramaDb.catalog[slug]?.year || '2024';

    const tagTexts = new Set<string>();
    $('a[href*="genero="], .badge, a.btn').each((_, el) => {
      const t = $(el).text().trim();
      if (t && t.length <= 28) tagTexts.add(t);
    });

    const genres = Array.from(tagTexts).filter(
      (g) =>
        !/^(k-drama|c-drama|j-drama|tw-drama|thai-drama|hk-drama|ver ahora|guardar|ingresar|dorama|pelicula|live action)$/i.test(
          g
        )
    );

    const originText = Array.from(tagTexts).join(' ');
    const cachedOrigin = doramaDb.catalog[slug]?.origin;
    const format: DoramaSummary['format'] =
      /pelicula|película/i.test(originText) || cachedOrigin === 'Película Latino'
        ? 'Película Latino'
        : /live-action|live action/i.test(slug + ' ' + originText)
          ? 'Live Action Latino'
          : 'Dorama Latino';

    const detectedOrigin = originFromHint(originText, format);
    const origin: DoramaOrigin =
      ORIGIN_PRIORITY[detectedOrigin] >= ORIGIN_PRIORITY[cachedOrigin || 'Asia & Otros']
        ? detectedOrigin
        : cachedOrigin || detectedOrigin;

    const firstVerHref = $('a[href*="/ver/"]').first().attr('href') || '';
    const epPath = firstVerHref.split('/ver/')[1]?.split(/[?#]/)[0]?.trim() || '';
    const epBase = epPath.replace(/-episodio-\d+$/i, '');

    const episodes: EpisodeSummary[] = [];
    if (epBase) {
      const totalEps = await detectEpisodeCount(epBase, format === 'Película Latino');
      for (let i = 1; i <= totalEps; i++) {
        episodes.push({
          slug: `${epBase}-episodio-${i}`,
          number: i,
          title: format === 'Película Latino' ? 'Película Completa' : `Episodio ${i}`,
          thumbnail: poster,
          url: `https://www.doramasyt.com/ver/${epBase}-episodio-${i}`,
        });
      }
    }

    const now = new Date().toISOString();
    const detail: DoramaDetail = {
      slug,
      title: rawTitle,
      url,
      poster,
      year,
      origin,
      format,
      genres: genres.slice(0, 6),
      synopsis,
      episodeCount: episodes.length,
      verifiedStream: doramaDb.catalog[slug]?.verifiedStream,
      addedAt: doramaDb.catalog[slug]?.addedAt || now,
      updatedAt: now,
      episodes,
    };

    upsertDoramaSummary({
      slug: detail.slug,
      title: detail.title,
      url: detail.url,
      poster: detail.poster,
      year: detail.year,
      origin: detail.origin,
      format: detail.format,
      genres: detail.genres,
      synopsis: detail.synopsis,
      episodeCount: detail.episodeCount,
      verifiedStream: detail.verifiedStream,
      addedAt: detail.addedAt,
      updatedAt: detail.updatedAt,
    });

    doramaDb.details[slug] = { data: detail, fetchedAt: now };
    scheduleSave();
    return detail;
  } catch (err) {
    console.error(`[doramasSync] Error fetching detail for ${slug}:`, err);
    return existingCache?.data || null;
  }
}

export async function verifyPendingDoramas(limit = 60): Promise<number> {
  if (verifyingPromise) return verifyingPromise;
  verifyingPromise = (async () => {
    let checked = 0;
    try {
      const pending = Object.values(doramaDb.catalog)
        .filter((d) => d.verifiedStream === undefined)
        .slice(0, limit);

      let cursor = 0;
      const workerCount = Math.min(30, pending.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < pending.length) {
          const item = pending[cursor++];
          if (!item) break;
          try {
            const det = await fetchAndCacheDoramaDetail(item.slug, false);
            const ep0 = det?.episodes?.[0];
            if (!ep0) {
              markDoramaVerified(item.slug, false);
            } else {
              const res = await resolveVerifiedDoramaServers(ep0.slug);
              markDoramaVerified(item.slug, Boolean(res && res.servers.length > 0));
            }
          } catch {
            markDoramaVerified(item.slug, false);
          } finally {
            checked++;
            if (checked % 25 === 0) flushDoramaDbNow();
          }
        }
      });
      await Promise.all(workers);
      flushDoramaDbNow();
    } finally {
      verifyingPromise = null;
    }
    return checked;
  })();
  return verifyingPromise;
}

export async function searchRemoteDoramasLatino(query: string): Promise<DoramaSummary[]> {
  const url = `https://www.doramasyt.com/buscar?q=${encodeURIComponent(query)}`;
  const items = await fetchDoramaListingPage(url, 'Asia & Otros');
  for (const item of items) {
    upsertDoramaSummary(item);
  }
  return items;
}

export function getDoramaCatalogList(): DoramaSummary[] {
  const all = Object.values(doramaDb.catalog);
  const strictlyVerified = all.filter((d) => d.verifiedStream === true);
  if (strictlyVerified.length > 0) return strictlyVerified;
  return all.filter((d) => d.verifiedStream !== false);
}

export function getLastDoramasSyncAt(): string | null {
  return doramaDb.lastSyncAt;
}

export function startDoramasAutoSync(): void {
  const existingCount = Object.keys(doramaDb.catalog).length;
  if (existingCount < 20) {
    runDoramasSync()
      .then(() => verifyPendingDoramas(600))
      .catch((err) => console.error('[doramasSync] Initial sync error:', err));
  } else {
    setTimeout(() => {
      crawlGenrePages('https://www.doramasyt.com/doramas', 6, 'Asia & Otros')
        .then(() => verifyPendingDoramas(600))
        .catch(() => {});
    }, 8000);
  }

  // Automatic full sync + server health verification every 2 hours
  setInterval(() => {
    runDoramasSync()
      .then(() => verifyPendingDoramas(600))
      .catch(() => {});
  }, 2 * 60 * 60 * 1000);
}
