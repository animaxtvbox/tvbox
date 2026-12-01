import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isSafePublicHttpUrl } from './security.ts';

export interface NewsArticle {
  id: string;
  category: 'anime' | 'videojuegos';
  title: string;
  summary: string;
  link: string;
  image: string;
  source: string;
  publishedAt: string;
  paragraphs?: string[];
  contentImages?: string[];
}

export interface NewsArticleDetail {
  id: string;
  category: 'anime' | 'videojuegos';
  title: string;
  summary: string;
  link: string;
  image: string;
  source: string;
  publishedAt: string;
  paragraphs: string[];
  contentImages: string[];
}

interface NewsFeedSource {
  url: string;
  source: string;
  category: 'anime' | 'videojuegos';
}

const NEWS_FEEDS: NewsFeedSource[] = [
  // Anime (medios activos diarios en español)
  { url: 'https://areajugones.sport.es/anime/feed/', source: 'Areajugones Anime', category: 'anime' },
  { url: 'https://www.anmtvla.com/feeds/posts/default?alt=rss', source: 'ANMTVLA', category: 'anime' },
  { url: 'https://ramenparados.com/feed/', source: 'Ramen Para Dos', category: 'anime' },
  // Videojuegos (medios activos diarios en español)
  { url: 'https://areajugones.sport.es/videojuegos/feed/', source: 'Areajugones Juegos', category: 'videojuegos' },
  { url: 'https://vandal.elespanol.com/xml.cgi', source: 'Vandal', category: 'videojuegos' },
  { url: 'https://www.vidaextra.com/index.xml', source: 'VidaExtra', category: 'videojuegos' },
  { url: 'https://www.hobbyconsolas.com/rss/videojuegos', source: 'HobbyConsolas', category: 'videojuegos' },
  { url: 'https://www.nintenderos.com/feed/', source: 'Nintenderos', category: 'videojuegos' },
  { url: 'https://www.alfabetajuega.com/feed', source: 'AlfaBetaJuega', category: 'videojuegos' },
  { url: 'https://es.ign.com/feed.xml', source: 'IGN España', category: 'videojuegos' },
  { url: 'https://www.eurogamer.es/feed/news', source: 'Eurogamer.es', category: 'videojuegos' },
  { url: 'https://www.3djuegos.com/universo/rss/rss.php', source: '3DJuegos', category: 'videojuegos' },
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const NEWS_CACHE_PATH = path.resolve(process.cwd(), 'data', 'animax-news.json');

let cachedNews: {
  anime: NewsArticle[];
  videojuegos: NewsArticle[];
  lastUpdatedAt: string | null;
} = loadNewsCache();

type NewsListener = (payload: { category: 'anime' | 'videojuegos'; latestTitle: string }) => void;
const newsListeners = new Set<NewsListener>();

export function subscribeNewsUpdates(fn: NewsListener): () => void {
  newsListeners.add(fn);
  return () => newsListeners.delete(fn);
}

function loadNewsCache() {
  try {
    if (fs.existsSync(NEWS_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(NEWS_CACHE_PATH, 'utf8')) as {
        anime?: NewsArticle[];
        videojuegos?: NewsArticle[];
        lastUpdatedAt?: string | null;
      };
      return {
        anime: Array.isArray(parsed.anime) ? parsed.anime : [],
        videojuegos: Array.isArray(parsed.videojuegos) ? parsed.videojuegos : [],
        lastUpdatedAt: parsed.lastUpdatedAt ?? null,
      };
    }
  } catch {
    // ignore corrupt cache
  }
  return { anime: [], videojuegos: [], lastUpdatedAt: null };
}

function saveNewsCache() {
  try {
    const dir = path.dirname(NEWS_CACHE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(NEWS_CACHE_PATH, JSON.stringify(cachedNews), 'utf8');
  } catch {
    // ignore write error
  }
}

function stripHtml(html: string): string {
  if (!html) return '';
  const $ = cheerio.load(html);
  return $.text().replace(/\s+/g, ' ').trim();
}

function extractImageFromHtml(html: string): string {
  if (!html) return '';
  const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  return m?.[1] || '';
}

function extractParagraphsAndImages(html: string): { paragraphs: string[]; images: string[] } {
  if (!html) return { paragraphs: [], images: [] };
  const $ = cheerio.load(html);
  $('script, style, iframe, ins, .ads, .advertisement, .related, .share').remove();

  const paragraphs: string[] = [];
  const seenP = new Set<string>();
  $('p, h2, h3, li, blockquote').each((_, el) => {
    const txt = $(el).text().replace(/\s+/g, ' ').trim();
    if (txt.length >= 30 && !seenP.has(txt)) {
      seenP.add(txt);
      paragraphs.push(txt);
    }
  });

  if (paragraphs.length === 0) {
    const fallbackText = $.text().replace(/\s+/g, ' ').trim();
    if (fallbackText.length >= 30) {
      paragraphs.push(fallbackText);
    }
  }

  const images: string[] = [];
  const seenImg = new Set<string>();
  $('img').each((_, el) => {
    const src = $(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('src') || '';
    if (src.startsWith('http') && !src.includes('pixel') && !src.includes('1x1') && !seenImg.has(src)) {
      seenImg.add(src);
      images.push(src);
    }
  });

  return { paragraphs: paragraphs.slice(0, 40), images: images.slice(0, 8) };
}

function extractCanonicalLink($: cheerio.CheerioAPI, el: Parameters<cheerio.CheerioAPI>[0]): string {
  // Blogger Atom/RSS feeds put <atom:link rel="alternate" href="..."/> or <link rel="alternate" href="..."/>
  const altHref =
    $(el).find('link[rel="alternate"]').attr('href') ||
    $(el).find('atom\\:link[rel="alternate"]').attr('href') ||
    '';
  if (altHref.startsWith('http')) return altHref.trim();

  let fallbackLink = '';
  $(el)
    .find('link')
    .each((_, lnk) => {
      if (fallbackLink) return;
      const href = $(lnk).attr('href')?.trim();
      const text = $(lnk).text().trim();
      const cand = href || text;
      if (cand.startsWith('http') && !cand.includes('blogger.com/feeds/')) {
        fallbackLink = cand;
      }
    });
  if (fallbackLink) return fallbackLink;

  const guid = $(el).find('guid').first().text().trim();
  if (guid.startsWith('http')) return guid;
  return '';
}

async function fetchFeed(feed: NewsFeedSource): Promise<NewsArticle[]> {
  try {
    const res = await fetch(feed.url, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const items: NewsArticle[] = [];

    $('item, entry')
      .slice(0, 15)
      .each((_, el) => {
        const title = $(el).find('title').first().text().trim();
        const link = extractCanonicalLink($, el);
        if (!title || !link || !link.startsWith('http')) return;

        const encodedHtml =
          $(el).find('content\\:encoded, encoded').first().text() ||
          $(el).find('content').first().text() ||
          '';
        const descHtml =
          $(el).find('description').first().text() ||
          $(el).find('summary').first().text() ||
          '';
        const fullHtml = encodedHtml.length >= descHtml.length ? encodedHtml : descHtml;

        const summaryText = stripHtml(descHtml || encodedHtml).slice(0, 220);
        const extracted = extractParagraphsAndImages(fullHtml);
        const mediaThumb =
          $(el).find('media\\:content, content[url]').attr('url') ||
          $(el).find('media\\:thumbnail, thumbnail').attr('url') ||
          $(el).find('enclosure').attr('url') ||
          extracted.images[0] ||
          extractImageFromHtml(fullHtml);

        const pubRaw =
          $(el).find('pubDate').first().text().trim() ||
          $(el).find('published, updated').first().text().trim();
        const parsedDate = pubRaw ? new Date(pubRaw) : new Date();
        const publishedAt = Number.isNaN(parsedDate.getTime())
          ? new Date().toISOString()
          : parsedDate.toISOString();

        items.push({
          id: crypto.createHash('sha1').update(link).digest('hex').slice(0, 14),
          category: feed.category,
          title,
          summary: summaryText ? `${summaryText}${summaryText.length >= 220 ? '...' : ''}` : '',
          link,
          image: mediaThumb.startsWith('http') ? mediaThumb : '',
          source: feed.source,
          publishedAt,
          paragraphs: extracted.paragraphs.length >= 2 ? extracted.paragraphs : undefined,
          contentImages: extracted.images.length > 0 ? extracted.images : undefined,
        });
      });

    return items;
  } catch {
    return [];
  }
}

export async function syncAllNews(notify = true): Promise<typeof cachedNews> {
  const prevTopAnime = cachedNews.anime[0]?.id;
  const prevTopGame = cachedNews.videojuegos[0]?.id;

  const results = await Promise.allSettled(NEWS_FEEDS.map((f) => fetchFeed(f)));
  const animeMap = new Map<string, NewsArticle>();
  const gameMap = new Map<string, NewsArticle>();

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      if (item.category === 'anime') {
        if (!animeMap.has(item.id)) animeMap.set(item.id, item);
      } else {
        if (!gameMap.has(item.id)) gameMap.set(item.id, item);
      }
    }
  }

  const sortDesc = (a: NewsArticle, b: NewsArticle) =>
    new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();

  const nextAnime = Array.from(animeMap.values()).sort(sortDesc).slice(0, 50);
  const nextGames = Array.from(gameMap.values()).sort(sortDesc).slice(0, 50);

  if (nextAnime.length > 0) cachedNews.anime = nextAnime;
  if (nextGames.length > 0) cachedNews.videojuegos = nextGames;
  cachedNews.lastUpdatedAt = new Date().toISOString();
  saveNewsCache();

  if (notify) {
    if (nextAnime[0] && prevTopAnime && nextAnime[0].id !== prevTopAnime) {
      for (const fn of newsListeners) {
        fn({ category: 'anime', latestTitle: nextAnime[0].title });
      }
    }
    if (nextGames[0] && prevTopGame && nextGames[0].id !== prevTopGame) {
      for (const fn of newsListeners) {
        fn({ category: 'videojuegos', latestTitle: nextGames[0].title });
      }
    }
  }

  return cachedNews;
}

export function getNewsSnapshot() {
  return {
    anime: cachedNews.anime.map(({ paragraphs: _p, contentImages: _ci, ...rest }) => rest),
    videojuegos: cachedNews.videojuegos.map(({ paragraphs: _p, contentImages: _ci, ...rest }) => rest),
    lastUpdatedAt: cachedNews.lastUpdatedAt,
  };
}

export async function getNewsArticleFull(id: string): Promise<NewsArticleDetail | null> {
  const article =
    cachedNews.anime.find((a) => a.id === id) ||
    cachedNews.videojuegos.find((a) => a.id === id);
  if (!article) return null;

  if (article.paragraphs && article.paragraphs.length >= 3) {
    return {
      ...article,
      paragraphs: article.paragraphs,
      contentImages: article.contentImages || (article.image ? [article.image] : []),
    };
  }

  if (isSafePublicHttpUrl(article.link)) {
    try {
      const res = await fetch(article.link, {
        headers: { 'User-Agent': UA, Accept: 'text/html' },
        signal: AbortSignal.timeout(9000),
      });
      if (res.ok) {
        const html = await res.text();
        const $ = cheerio.load(html);
        $('script, style, nav, header, footer, aside, form, .comments, #comments, .related-posts').remove();

        const scope =
          $('article').first().length > 0
            ? $('article').first()
            : $('.entry-content, .post-body, .cuerpo, .article-body, main').first();

        const paragraphs: string[] = [];
        const seen = new Set<string>();
        const target = scope.length > 0 ? scope : $('body');
        target.find('p, h2, h3').each((_, el) => {
          const text = $(el).text().replace(/\s+/g, ' ').trim();
          if (
            text.length >= 35 &&
            !seen.has(text) &&
            !/cookies|política de privacidad|todos los derechos reservados|síguenos en/i.test(text)
          ) {
            seen.add(text);
            paragraphs.push(text);
          }
        });

        const images: string[] = [];
        const seenImg = new Set<string>();
        if (article.image) {
          seenImg.add(article.image);
          images.push(article.image);
        }
        target.find('img').each((_, el) => {
          const src = $(el).attr('data-src') || $(el).attr('src') || '';
          if (src.startsWith('http') && !src.includes('avatar') && !src.includes('logo') && !seenImg.has(src)) {
            seenImg.add(src);
            images.push(src);
          }
        });

        if (paragraphs.length > 0) {
          article.paragraphs = paragraphs.slice(0, 40);
          article.contentImages = images.slice(0, 8);
          saveNewsCache();
        }
      }
    } catch {
      // fallback to summary below
    }
  }

  return {
    ...article,
    paragraphs:
      article.paragraphs && article.paragraphs.length > 0
        ? article.paragraphs
        : [article.summary || 'Contenido completo disponible desde el medio original.'],
    contentImages: article.contentImages || (article.image ? [article.image] : []),
  };
}

export function startNewsScheduler(): void {
  syncAllNews(false).catch((err) => {
    console.error('[newsSync] Initial sync failed:', err);
  });
  setInterval(() => {
    syncAllNews(true).catch(() => {});
  }, 5 * 60 * 1000);
}
