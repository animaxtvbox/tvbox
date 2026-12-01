import fs from 'node:fs';
import path from 'node:path';
import { getVerifiedKpopJpopTracks } from '../server/kpopJpopSync.ts';
import { ANIME_DETAIL_SHARDS, DORAMA_DETAIL_SHARDS, slugShard } from '../src/lib/shardHash.ts';

function cleanTitle(raw: string): string {
  return (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+Latino\s+\d{4}$/i, '')
    .trim();
}

const LATINO_GENRES = [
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

const DORAMA_GENRES = [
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

function cleanMusicText(raw: string, fallback = ''): string {
  const s = (raw || '')
    .replace(/^(?:y\s*2mate|y2mate|yt1s|ytdown|ssyoutube|savefrom)\.(?:com|is|net|org)\s*[-–—]?\s*/gi, '')
    .replace(/\(\s*(?:Official\s*(?:Music\s*)?Video|M\/V|MV|Audio|Lyric\s*Video)[^)]*\)/gi, '')
    .replace(/\[\s*(?:Official\s*(?:Music\s*)?Video|M\/V|MV|4K|HD)[^\]]*\]/gi, '')
    .replace(/\b(?:1080p|720p|480p|360p|4K|WEB-DL)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s || fallback;
}

export function exportStaticData(rootDir: string, distDir: string): void {
  const dataDir = path.join(rootDir, 'data');
  const outRoot = path.join(distDir, 'static-data');
  const animeDetailDir = path.join(outRoot, 'anime-details');
  const doramaDetailDir = path.join(outRoot, 'dorama-details');

  fs.mkdirSync(animeDetailDir, { recursive: true });
  fs.mkdirSync(doramaDetailDir, { recursive: true });

  // 1. Anime catalog index + 32 detail shards
  const animeDbPath = path.join(dataDir, 'animax-db.json');
  if (fs.existsSync(animeDbPath)) {
    const db = JSON.parse(fs.readFileSync(animeDbPath, 'utf8')) as {
      catalog?: Record<string, Record<string, unknown>>;
      details?: Record<string, Record<string, unknown>>;
      updates?: unknown[];
      lastSyncAt?: string | null;
    };

    const catalogItems = Object.values(db.catalog || {}).map((item) => ({
      ...item,
      title: cleanTitle(String(item.title || '')),
    }));

    fs.writeFileSync(
      path.join(outRoot, 'animes-index.json'),
      JSON.stringify({
        items: catalogItems,
        updates: db.updates || [],
        lastSyncAt: db.lastSyncAt || null,
        genres: LATINO_GENRES,
      })
    );

    const shards: Record<string, Record<string, unknown>>[] = Array.from(
      { length: ANIME_DETAIL_SHARDS },
      () => ({})
    );
    for (const [slug, detail] of Object.entries(db.details || {})) {
      const s = slugShard(slug, ANIME_DETAIL_SHARDS);
      const catEntry = db.catalog?.[slug];
      const merged = {
        ...(catEntry || {}),
        ...detail,
        title: cleanTitle(String(catEntry?.title || detail.title || slug)),
      };
      shards[s][slug] = merged;
    }
    shards.forEach((shardObj, idx) => {
      fs.writeFileSync(path.join(animeDetailDir, `${idx}.json`), JSON.stringify(shardObj));
    });
  } else {
    fs.writeFileSync(
      path.join(outRoot, 'animes-index.json'),
      JSON.stringify({ items: [], updates: [], lastSyncAt: null, genres: LATINO_GENRES })
    );
  }

  // 2. Doramas catalog index + 16 detail shards
  const doramaDbPath = path.join(dataDir, 'animax-doramas.json');
  if (fs.existsSync(doramaDbPath)) {
    const dor = JSON.parse(fs.readFileSync(doramaDbPath, 'utf8')) as {
      catalog?: Record<string, Record<string, unknown>>;
      details?: Record<string, { data?: Record<string, unknown> } & Record<string, unknown>>;
      lastSyncAt?: string | null;
    };

    const catalogItems = Object.values(dor.catalog || {});
    fs.writeFileSync(
      path.join(outRoot, 'doramas-index.json'),
      JSON.stringify({
        items: catalogItems,
        genres: DORAMA_GENRES,
        lastSyncAt: dor.lastSyncAt || null,
      })
    );

    const shards: Record<string, Record<string, unknown>>[] = Array.from(
      { length: DORAMA_DETAIL_SHARDS },
      () => ({})
    );
    for (const [slug, raw] of Object.entries(dor.details || {})) {
      const detail = raw.data || raw;
      const s = slugShard(slug, DORAMA_DETAIL_SHARDS);
      shards[s][slug] = detail;
    }
    shards.forEach((shardObj, idx) => {
      fs.writeFileSync(path.join(doramaDetailDir, `${idx}.json`), JSON.stringify(shardObj));
    });
  } else {
    fs.writeFileSync(
      path.join(outRoot, 'doramas-index.json'),
      JSON.stringify({ items: [], genres: DORAMA_GENRES, lastSyncAt: null })
    );
  }

  // 3. News snapshot
  const newsPath = path.join(dataDir, 'animax-news.json');
  if (fs.existsSync(newsPath)) {
    fs.copyFileSync(newsPath, path.join(outRoot, 'news.json'));
  } else {
    fs.writeFileSync(
      path.join(outRoot, 'news.json'),
      JSON.stringify({ anime: [], videojuegos: [], lastUpdatedAt: null })
    );
  }

  // 4. K-Pop & J-Pop + durations + custom TV schedule
  const durationsPath = path.join(dataDir, 'animax-durations.json');
  const customTvPath = path.join(dataDir, 'animax-tv-custom.json');

  const rawKpop = getVerifiedKpopJpopTracks();

  const spreadTracks = (tracks: typeof rawKpop) => {
    const byArtist = new Map<string, typeof rawKpop>();
    for (const t of tracks) {
      const key = t.artistKey || t.showTitle || 'Variado';
      const arr = byArtist.get(key) || [];
      arr.push(t);
      byArtist.set(key, arr);
    }
    const buckets = Array.from(byArtist.values()).sort((a, b) => b.length - a.length);
    if (buckets.length === 0) return [];
    const out: typeof rawKpop = [];
    const maxLen = Math.max(...buckets.map((b) => b.length));
    for (let round = 0; round < maxLen; round++) {
      const offset = (round * 3) % buckets.length;
      for (let i = 0; i < buckets.length; i++) {
        const b = buckets[(i + offset) % buckets.length];
        if (round < b.length) out.push(b[round]);
      }
    }
    return out.map((t) => ({
      id: t.id,
      showTitle: cleanMusicText(t.showTitle || '', t.artistKey || 'K-POP & J-POP'),
      itemTitle: cleanMusicText(t.itemTitle || '', t.showTitle || 'Video Musical'),
      identifier: t.identifier,
      filePath: t.filePath,
      lowFilePath: t.lowFilePath,
      height: t.height,
      durationSeconds: Math.max(60, t.durationSeconds || 210),
    }));
  };

  const kSpread = spreadTracks(rawKpop.filter((t) => t.genre === 'kpop'));
  const jSpread = spreadTracks(rawKpop.filter((t) => t.genre === 'jpop'));
  const kpopJpopQueue = [];
  if (kSpread.length === 0) {
    kpopJpopQueue.push(...jSpread);
  } else if (jSpread.length === 0) {
    kpopJpopQueue.push(...kSpread);
  } else {
    const cycles = Math.max(Math.ceil(kSpread.length / 2), jSpread.length);
    for (let c = 0; c < cycles; c++) {
      kpopJpopQueue.push(
        kSpread[(c * 2) % kSpread.length],
        kSpread[(c * 2 + 1) % kSpread.length],
        jSpread[c % jSpread.length]
      );
    }
  }

  const durations = fs.existsSync(durationsPath)
    ? JSON.parse(fs.readFileSync(durationsPath, 'utf8'))
    : {};
  const customTv = fs.existsSync(customTvPath)
    ? JSON.parse(fs.readFileSync(customTvPath, 'utf8'))
    : {};

  fs.writeFileSync(
    path.join(outRoot, 'animax-tv-queues.json'),
    JSON.stringify({
      kpopJpop: kpopJpopQueue,
      durations,
      customEpisodes: customTv.episodes || [],
    })
  );
}
