import { isSafePublicHttpUrl } from './security.ts';
import type { RadioStation } from './types.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface RawRadio {
  id: string;
  name: string;
  country: string;
  region: 'Japón & Asia' | 'Latinoamérica' | 'Europa & Internacional';
  genre: string;
  genreGroup: 'Anime' | 'K-Pop' | 'J-Pop & J-Rock' | 'Vocaloid & OST';
  codec: string;
  bitrate: number;
  streamUrl: string;
  favicon: string;
}

const CURATED_ANIME_RADIOS: RawRadio[] = [
  {
    id: 'listen-moe-jpop',
    name: 'LISTEN.moe J-Pop & Anime',
    country: 'Japón',
    region: 'Japón & Asia',
    genre: 'Anime OST · J-Pop',
    genreGroup: 'Anime',
    codec: 'OGG',
    bitrate: 192,
    streamUrl: 'https://listen.moe/stream',
    favicon: 'https://listen.moe/images/share.jpg',
  },
  {
    id: 'listen-moe-kpop',
    name: 'LISTEN.moe K-Pop',
    country: 'Corea del Sur',
    region: 'Japón & Asia',
    genre: 'K-Pop · Asian Pop',
    genreGroup: 'K-Pop',
    codec: 'OGG',
    bitrate: 192,
    streamUrl: 'https://listen.moe/kpop/stream',
    favicon: 'https://listen.moe/images/share.jpg',
  },
  {
    id: 'gensokyo-radio',
    name: 'Gensokyo Radio',
    country: 'Japón',
    region: 'Japón & Asia',
    genre: 'Touhou · Anime Remix',
    genreGroup: 'Vocaloid & OST',
    codec: 'MP3',
    bitrate: 192,
    streamUrl: 'https://stream.gensokyoradio.net/3',
    favicon: 'https://gensokyoradio.net/favicon.ico',
  },
  {
    id: 'phate-radio',
    name: 'Phate Radio Anime',
    country: 'Taiwán',
    region: 'Japón & Asia',
    genre: 'Anime · J-Rock · Vocaloid',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 192,
    streamUrl: 'https://phate.io/listen',
    favicon: 'https://phate.io/favicon.ico',
  },
  {
    id: 'anime-fm-id',
    name: 'Anime FM',
    country: 'Indonesia',
    region: 'Japón & Asia',
    genre: 'Anisong · J-Pop',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://animefm.stream.laut.fm/animefm',
    favicon: '',
  },
  {
    id: 'radio-anime-nexus',
    name: 'Radio Anime Nexus',
    country: 'México',
    region: 'Latinoamérica',
    genre: 'Anime Latino · Openings',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://cast.animenexusla.com/radio/8000/animenexus',
    favicon: 'https://animenexus.net/favicon.ico',
  },
  {
    id: 'radio-doki',
    name: 'Radio Doki',
    country: 'México',
    region: 'Latinoamérica',
    genre: 'Anime · J-Pop · Cultura Geek',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://kuronegai.radioca.st/stream',
    favicon: '',
  },
  {
    id: 'animecol-radio',
    name: 'Animecol Radio',
    country: 'Colombia',
    region: 'Latinoamérica',
    genre: 'Anisong · Doblaje Latino',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://stream.zeno.fm/6bfysacxc6quv',
    favicon: '',
  },
  {
    id: 'r-a-dio',
    name: 'R/a/dio',
    country: 'Internacional',
    region: 'Europa & Internacional',
    genre: 'Anime Music 24/7',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 192,
    streamUrl: 'https://stream.r-a-d.io/main.mp3',
    favicon: 'https://r-a-d.io/assets/logo_image_small.png',
  },
  {
    id: 'only-hits-japan',
    name: 'Only Hits Japan',
    country: 'Estados Unidos',
    region: 'Europa & Internacional',
    genre: 'J-Pop · Anime Hits',
    genreGroup: 'J-Pop & J-Rock',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://j.onlyhit.us/play',
    favicon: '',
  },
  {
    id: 'yumi-co-radio',
    name: 'Yumi Co. Radio',
    country: 'Francia',
    region: 'Europa & Internacional',
    genre: 'Anime · City Pop',
    genreGroup: 'J-Pop & J-Rock',
    codec: 'AAC',
    bitrate: 64,
    streamUrl: 'https://yumicoradio.net/stream_aac64',
    favicon: '',
  },
  {
    id: 'animealive-de',
    name: 'AnimeAlive',
    country: 'Alemania',
    region: 'Europa & Internacional',
    genre: 'Anisong · J-Rock',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://stream.laut.fm/animealive',
    favicon: '',
  },
  {
    id: 'radio-cron-it',
    name: 'Radio Cron Anime',
    country: 'Italia',
    region: 'Europa & Internacional',
    genre: 'Anime OST · Eurobeat',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://cron.stream.laut.fm/cron',
    favicon: '',
  },
  {
    id: 'radio-gambaru',
    name: 'Radio Gambaru',
    country: 'Estados Unidos',
    region: 'Europa & Internacional',
    genre: 'Anime · Gaming OST',
    genreGroup: 'Vocaloid & OST',
    codec: 'MP3',
    bitrate: 128,
    streamUrl: 'https://stream.zeno.fm/b3tz3g94vv8uv',
    favicon: '',
  },
  {
    id: 'anon-fm',
    name: 'Anon.FM Anime',
    country: 'Rusia',
    region: 'Europa & Internacional',
    genre: 'Anime · Synth · J-Rock',
    genreGroup: 'Anime',
    codec: 'MP3',
    bitrate: 192,
    streamUrl: 'https://icecast.anon.fm/radio',
    favicon: '',
  },
];

interface RbStation {
  stationuuid?: string;
  name?: string;
  url_resolved?: string;
  url?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  codec?: string;
  bitrate?: number;
  lastcheckok?: number;
}

const RADIO_BROWSER_HOSTS = [
  'https://de1.api.radio-browser.info',
  'https://fr1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];

const RADIO_BROWSER_QUERIES = [
  'tag=anime&limit=500',
  'tag=anisong&limit=300',
  'name=anime&limit=500',
  'tag=kpop&limit=500',
  'tag=k-pop&limit=500',
  'name=kpop&limit=400',
  'tag=krock&limit=250',
  'tag=jpop&limit=500',
  'tag=j-pop&limit=500',
  'name=jpop&limit=300',
  'tag=jrock&limit=400',
  'tag=j-rock&limit=400',
  'tag=vocaloid&limit=400',
  'tag=citypop&limit=300',
  'tag=city%20pop&limit=300',
  'tag=otaku&limit=300',
  'tag=nightcore&limit=300',
  'tag=soundtrack&limit=400',
  'tag=video%20game%20music&limit=300',
  'tag=chiptune&limit=300',
  'tag=eurobeat&limit=250',
  'tag=asian&limit=300',
  'tag=japanese&limit=400',
  'tag=korean&limit=400',
  'countrycode=JP&limit=500',
  'countrycode=KR&limit=400',
];

const LATAM_CODES = new Set([
  'MX', 'CO', 'AR', 'CL', 'PE', 'VE', 'EC', 'BO', 'PY', 'UY', 'CR', 'PA', 'DO', 'GT', 'HN', 'SV', 'NI', 'CU', 'PR', 'BR',
]);

const ASIA_CODES = new Set([
  'JP', 'KR', 'TW', 'HK', 'CN', 'ID', 'PH', 'TH', 'VN', 'MY', 'SG', 'IN',
]);

function classifyRadioRegion(countryCode: string, countryName: string): RawRadio['region'] {
  const cc = (countryCode || '').toUpperCase();
  const cLower = (countryName || '').toLowerCase();
  if (ASIA_CODES.has(cc) || /japan|japón|korea|corea|taiwan|indonesia|thailand|philippines|singapore|china/.test(cLower)) {
    return 'Japón & Asia';
  }
  if (LATAM_CODES.has(cc) || /mexico|méxico|colombia|argentina|chile|peru|perú|brazil|brasil|venezuela|ecuador/.test(cLower)) {
    return 'Latinoamérica';
  }
  return 'Europa & Internacional';
}

function classifyRadioGenre(name: string, tags: string, countryCode: string): RawRadio['genreGroup'] {
  const hay = `${name} ${tags}`.toLowerCase();
  if (/k-pop|kpop|k-rock|krock|korean/.test(hay) || countryCode.toUpperCase() === 'KR') {
    return 'K-Pop';
  }
  if (/anime|anisong|otaku|nightcore/.test(hay)) {
    return 'Anime';
  }
  if (/vocaloid|touhou|soundtrack|ost|video game|chiptune|game/.test(hay)) {
    return 'Vocaloid & OST';
  }
  return 'J-Pop & J-Rock';
}

function translateCountryName(country: string, code: string): string {
  const cc = (code || '').toUpperCase();
  const map: Record<string, string> = {
    JP: 'Japón',
    KR: 'Corea del Sur',
    MX: 'México',
    CO: 'Colombia',
    AR: 'Argentina',
    CL: 'Chile',
    PE: 'Perú',
    ES: 'España',
    US: 'Estados Unidos',
    DE: 'Alemania',
    FR: 'Francia',
    GB: 'Reino Unido',
    IT: 'Italia',
    BR: 'Brasil',
    RU: 'Rusia',
    ID: 'Indonesia',
    TW: 'Taiwán',
    CA: 'Canadá',
    NL: 'Países Bajos',
    PL: 'Polonia',
  };
  return map[cc] || country || 'Internacional';
}

let verifiedRadios: RadioStation[] = [];
let lastRadioCheckAt = 0;

async function probeAudioStream(streamUrl: string): Promise<boolean> {
  if (!isSafePublicHttpUrl(streamUrl)) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(streamUrl, {
      method: 'GET',
      headers: { 'User-Agent': UA, Accept: 'audio/*,*/*' },
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('audio/') && !ct.includes('application/ogg') && !ct.includes('octet-stream')) {
      return false;
    }
    const reader = res.body?.getReader();
    if (!reader) return false;
    const first = await reader.read();
    reader.cancel().catch(() => {});
    return !first.done && Boolean(first.value && first.value.byteLength >= 32);
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchRadioBrowserBatch(query: string): Promise<RbStation[]> {
  for (const host of RADIO_BROWSER_HOSTS) {
    try {
      const url = `${host}/json/stations/search?${query}&hidebroken=true&lastcheckok=1&order=clickcount&reverse=true`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'AnimaxLatino/1.0' },
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as RbStation[];
      if (Array.isArray(data)) return data;
    } catch {
      // try next mirror host
    }
  }
  return [];
}

async function fetchWorldwideRadios(): Promise<RadioStation[]> {
  const results = await Promise.all(RADIO_BROWSER_QUERIES.map((q) => fetchRadioBrowserBatch(q)));
  const seenUrls = new Set<string>();
  const stations: RadioStation[] = [];
  const nowIso = new Date().toISOString();

  for (const batch of results) {
    for (const s of batch) {
      const rawUrl = (s.url_resolved || s.url || '').trim();
      if (!rawUrl || !isSafePublicHttpUrl(rawUrl) || s.lastcheckok !== 1) continue;
      // Skip playlist files that browsers cannot play directly in <audio>
      if (/\.(m3u|m3u8|pls|asx)(\?|$)/i.test(rawUrl)) continue;
      if (seenUrls.has(rawUrl)) continue;
      seenUrls.add(rawUrl);

      const cleanName = (s.name || '').replace(/\s+/g, ' ').trim();
      if (!cleanName || cleanName.length < 2) continue;

      const cc = s.countrycode || '';
      const rawTags = (s.tags || '').trim();
      const genreGroup = classifyRadioGenre(cleanName, rawTags, cc);
      const niceTags = rawTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 3)
        .join(' · ');

      stations.push({
        id: `rb-${s.stationuuid || Buffer.from(rawUrl).toString('base64url').slice(0, 16)}`,
        name: cleanName,
        country: translateCountryName(s.country || '', cc),
        region: classifyRadioRegion(cc, s.country || ''),
        genre: niceTags || genreGroup,
        genreGroup,
        codec: (s.codec || 'MP3').toUpperCase(),
        bitrate: s.bitrate && s.bitrate > 0 ? s.bitrate : 128,
        streamUrl: rawUrl,
        proxyUrl: `/api/radio-proxy?url=${encodeURIComponent(rawUrl)}`,
        favicon: s.favicon && isSafePublicHttpUrl(s.favicon) ? s.favicon : '',
        verified: true,
        lastChecked: nowIso,
      });
    }
  }

  return stations;
}

export async function getVerifiedRadioStations(force = false): Promise<RadioStation[]> {
  if (!force && verifiedRadios.length > 0 && Date.now() - lastRadioCheckAt < 15 * 60 * 1000) {
    return verifiedRadios;
  }

  const [curatedChecked, directoryStations] = await Promise.all([
    Promise.all(
      CURATED_ANIME_RADIOS.map(async (st): Promise<RadioStation | null> => {
        const ok = await probeAudioStream(st.streamUrl);
        if (!ok) return null;
        return {
          ...st,
          proxyUrl: `/api/radio-proxy?url=${encodeURIComponent(st.streamUrl)}`,
          verified: true,
          lastChecked: new Date().toISOString(),
        };
      })
    ),
    fetchWorldwideRadios(),
  ]);

  const merged: RadioStation[] = [];
  const seenStreams = new Set<string>();

  for (const st of curatedChecked) {
    if (!st || seenStreams.has(st.streamUrl)) continue;
    seenStreams.add(st.streamUrl);
    merged.push(st);
  }

  for (const st of directoryStations) {
    if (seenStreams.has(st.streamUrl)) continue;
    seenStreams.add(st.streamUrl);
    merged.push(st);
  }

  if (merged.length > 0) {
    verifiedRadios = merged;
    lastRadioCheckAt = Date.now();
  }
  return verifiedRadios;
}

export function startRadioMonitor(): void {
  getVerifiedRadioStations(true).catch((err) => {
    console.error('[radioStations] Initial probe error:', err);
  });
  setInterval(() => {
    getVerifiedRadioStations(true).catch(() => {});
  }, 15 * 60 * 1000);
}
