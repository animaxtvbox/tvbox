import fs from 'node:fs';
import path from 'node:path';
import { fetchAndCacheAnimeDetail } from './animeSync.ts';
import { fetchAndCacheDoramaDetail, getDoramaCatalogList, runDoramasSync } from './doramasSync.ts';
import {
  cleanMusicText,
  getVerifiedKpopJpopTracks,
  startKpopJpopHarvest,
  type VerifiedMusicTrack,
} from './kpopJpopSync.ts';
import { isSafePublicHttpUrl, signStreamToken } from './security.ts';
import { getCatalogList } from './store.ts';
import { resolveVerifiedDoramaServers, resolveVerifiedEpisodeServers } from './streamResolver.ts';
import type { AnimaxTvProgram, CustomTvEpisode, StreamQualityOption } from './types.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const DATA_DIR = path.join(process.cwd(), 'data');
const DURATIONS_FILE = path.join(DATA_DIR, 'animax-durations.json');
const CUSTOM_TV_FILE = path.join(DATA_DIR, 'animax-tv-custom.json');

const DEFAULT_ANIME_EP_SEC = 23 * 60 + 40; // 1420s
const DEFAULT_DORAMA_EP_SEC = 44 * 60; // 2640s
const DEFAULT_DISNEY_EP_SEC = 22 * 60; // 1320s
const DEFAULT_MUSIC_SEC = 210;

let durationCache: Record<string, number> = {};
let durationSaveTimer: NodeJS.Timeout | null = null;

function loadDurationCache(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DURATIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DURATIONS_FILE, 'utf8')) as Record<string, number>;
      if (parsed && typeof parsed === 'object') durationCache = parsed;
    }
  } catch {
    durationCache = {};
  }
}

loadDurationCache();

export function recordProgramDuration(epKey: string, seconds: number): void {
  if (!epKey || !Number.isFinite(seconds)) return;
  const clean = Math.round(seconds);
  if (clean < 20 || clean > 4 * 3600) return;
  if (durationCache[epKey] && Math.abs(durationCache[epKey] - clean) <= 2) return;
  durationCache[epKey] = clean;
  if (durationSaveTimer) return;
  durationSaveTimer = setTimeout(() => {
    durationSaveTimer = null;
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DURATIONS_FILE, JSON.stringify(durationCache));
    } catch {
      // ignore disk write issue
    }
  }, 1500);
}

const DEFAULT_CUSTOM_EPISODES: CustomTvEpisode[] = [
  {
    id: 'demo-bbb',
    showTitle: 'Bloque Animación 1',
    title: 'Big Buck Bunny (Demo Full HD)',
    durationSeconds: 596,
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  },
  {
    id: 'demo-sintel',
    showTitle: 'Bloque Animación 2',
    title: 'Sintel · Corto Animado HD',
    durationSeconds: 888,
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4',
  },
  {
    id: 'demo-elephants',
    showTitle: 'Bloque Animación 3',
    title: 'Elephants Dream (Animación 3D)',
    durationSeconds: 653,
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
  },
  {
    id: 'demo-blazes',
    showTitle: 'Corte Comercial / Promo',
    title: 'Clip Corto 15s (Prueba de Transición)',
    durationSeconds: 15,
    streamUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
  },
];

let customTvEpisodes: CustomTvEpisode[] = [...DEFAULT_CUSTOM_EPISODES];
let channelEpochMap: Record<string, number> = {};

function loadCustomTvState(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(CUSTOM_TV_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CUSTOM_TV_FILE, 'utf8')) as {
        episodes?: CustomTvEpisode[];
        epochs?: Record<string, number>;
      };
      if (Array.isArray(parsed.episodes) && parsed.episodes.length > 0) {
        customTvEpisodes = parsed.episodes.filter(
          (e) => e && e.title && e.streamUrl && isSafePublicHttpUrl(e.streamUrl)
        );
      }
      if (parsed.epochs && typeof parsed.epochs === 'object') {
        channelEpochMap = parsed.epochs;
      }
    }
  } catch {
    customTvEpisodes = [...DEFAULT_CUSTOM_EPISODES];
    channelEpochMap = {};
  }
}

loadCustomTvState();

function persistCustomTvState(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(
      CUSTOM_TV_FILE,
      JSON.stringify({ episodes: customTvEpisodes, epochs: channelEpochMap })
    );
  } catch {
    // ignore disk write issue
  }
}

export function getCustomTvSchedule(): CustomTvEpisode[] {
  return customTvEpisodes;
}

export function saveCustomTvSchedule(episodes: CustomTvEpisode[]): CustomTvEpisode[] {
  const sanitized = episodes
    .filter((e) => e && typeof e.title === 'string' && typeof e.streamUrl === 'string')
    .map((e, idx) => ({
      id: (e.id || `custom-${Date.now()}-${idx}`).replace(/[^a-zA-Z0-9_-]/g, ''),
      showTitle: (e.showTitle || 'Bloque Personalizado').trim().slice(0, 80),
      title: e.title.trim().slice(0, 140),
      durationSeconds: Math.max(10, Math.min(4 * 3600, Math.round(Number(e.durationSeconds) || 60))),
      streamUrl: e.streamUrl.trim(),
    }))
    .filter((e) => e.title.length > 0 && isSafePublicHttpUrl(e.streamUrl));

  customTvEpisodes = sanitized.length > 0 ? sanitized : [...DEFAULT_CUSTOM_EPISODES];
  persistCustomTvState();
  return customTvEpisodes;
}

export function resetChannelTimeline(
  channelId: string,
  action: 'reset' | 'clear' = 'reset'
): { channelId: string; epochAnchorMs: number | null } {
  if (action === 'clear') {
    delete channelEpochMap[channelId];
    persistCustomTvState();
    return { channelId, epochAnchorMs: null };
  }
  const now = Date.now();
  channelEpochMap[channelId] = now;
  persistCustomTvState();
  return { channelId, epochAnchorMs: now };
}

interface CustomMediaEntry {
  id: string;
  showTitle: string;
  itemTitle: string;
  epNumber: number;
  poster: string;
  durationSeconds: number;
  source:
    | {
        kind: 'archive';
        identifier: string;
        filePath: string;
        lowFilePath?: string;
        height?: number;
      }
    | { kind: 'dailymotion'; videoId: string }
    | { kind: 'direct'; streamUrl: string }
    | { kind: 'latanime'; animeSlug: string; epSlug: string }
    | { kind: 'dorama'; doramaSlug: string; epSlug: string };
}

const FEATURED_SERIES_PRIORITY = [
  'dandadan-latino',
  'solo-leveling-latino',
  'solo-leveling-s2-latino',
  'kaijuu-8-gou-latino',
  'kaijuu-8-gou-s2-latino',
  'frieren-mas-alla-del-final-del-viaje-latino',
  'sakamoto-days-latino',
  'gachiakuta',
  'jujutsu-kaisen-latino',
  'jujutsu-kaisen-s2-latino',
  'jujutsu-kaisen-s3-latino',
  'chainsaw-man-latino',
  'kimetsu-no-yaiba-katanakaji-no-sato-hen-latino',
  'kimetsu-no-yaiba-hashira-geiko-hen-latino',
  'kimetsu-no-yaiba-mugen-ressha-hen-tv-latino',
  'los-diarios-de-la-boticaria',
  'los-diarios-de-la-boticaria-s2-latino',
  'los-diarios-de-la-boticaria-s3-latino',
  'tougen-anki-latino',
  'tougen-anki-temporada-2',
  'blue-lock-latino',
  'blue-lock-s2-latino',
  'spy-x-family-latino',
  'spy-x-family-s2-latino',
  'spy-x-family-temporada-3',
  'wind-breaker-latino',
  'wind-breaker-s2-latino',
  'oshi-no-ko',
  'oshi-no-ko-s2-latino',
  'mashle-latino',
  'mashle-s2-latino',
  'cyberpunk-edgerunners-latino',
  'cyberpunk-edgerunners-temporada-2',
  'ranma-2024-latino',
  'dragon-ball-daima-latino',
  'dragon-ball-super-beerus-latino',
  'boku-no-hero-academia-s7-latino',
  'my-hero-academia-temporada-8',
  'my-hero-academia-vigilantes',
  'bleach-sennen-kessen-hen-ketsubetsu-tan-latino',
  'bleach-sennen-kessen-hen-s3-latino',
  'bleach-sennen-kessen-hen-s4-latino',
  'dr-stone-stone-wars-latino-s2',
  'dr-stone-new-world-s3-latino',
  'dr-stone-s4-latino',
  'vinland-saga-s1-latino',
  'vinland-saga-s2-latino',
  'dorohedoro-latino',
  'dorohedoro-temporada-2',
  'shingeki-no-kyojin-latino',
  'shingeki-no-kyojin-the-final-season-latino',
  'one-punch-man-latino',
  'one-punch-man-temporada-3',
  'mushoku-tensei-ii-isekai-ittara-honki-dasu-s2-latino',
  'mushoku-tensei-jobless-reincarnation-temporada-3',
  'that-time-i-got-reincarnated-as-a-slime-temporada-4',
  'horimiya-latino',
  'horimiya-piece-latino',
  'bocchi-the-rock-latino',
  'mob-psycho-100-latino',
  're-zero-s1-directors-cut-latino',
  'overlord-latino',
  'black-clover-latino',
  'haikyuu-s2-latino',
  'haikyuu-s3-latino',
  'fumando-juntos-detras-del-super',
  'classroom-of-the-elite-temporada-4',
  'the-elusive-samurai-temporada-2',
  'la-leyenda-de-vox-machina-temporada-4',
  'one-piece-latino',
  'naruto-shippuden-latino',
  'boruto-naruto-next-generations-latino',
];

const DISNEY_XD_POSTER = '/assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png';
const CLASICO_POSTER = '/assets/logos/animax-clasico.png?v=3';
const KPOP_JPOP_POSTER = '/assets/logos/animax-kpop-jpop.png?v=3';
const DORAMAS_POSTER = '/assets/logos/animax-doramas.png?v=3';
const ANIMAX_MAIN_POSTER = '/assets/logos/animax-latino.png?v=3';

const FEATURED_DORAMAS_PRIORITY = [
  'whats-wrong-with-secretary-kim-latino-sub-espanol',
  'alice-in-borderland-s1-latino-sub-espanol',
  'sigue-adelante-latino-sub-espanol',
  'hotel-del-luna-latino-sub-espanol',
  'horimiya-live-action-latino-sub-espanol',
  'la-guerrera-china-latino-sub-espanol',
  'moving-latino-sub-espanol',
  'el-juego-del-calamar-2-latino-sub-espanol',
  'estafadores-de-tokio-latino-sub-espanol',
  'el-sabor-del-destino-latino-sub-espanol',
  'navillera-latino-sub-espanol',
  'amor-por-contrato-latino-sub-espanol',
  'grupo-de-estudio-latino-sub-espanol',
  'flor-de-nieve-y-el-abanico-secreto-latino-sub-espanol',
  'prohibido-enamorarse-latino-sub-espanol',
  'house-of-the-owl-latino-sub-espanol',
];

// Verified Español Latino classics for Animax Clásico
const ANIMAX_CLASICOS_LATANIME_SLUGS: string[] = [
  'neon-genesis-evangelion-latino',
  'cowboy-bebop-redoblaje-latino',
  'fullmetal-alchemist-brotherhood-latino',
  'death-note-latino',
  'hunter-x-hunter-2011-latino',
  'blood-latino',
  'hack-sign-latino',
  'getbackers-latino',
  'gantz-latino',
  'last-exile-latino',
  'vandread-s1-latino',
  'vandread-s2-latino',
  'gankutsuou-latino',
  'basilisk-kouga-ninpou-chou-latino',
  'black-cat-latino',
  'jigoku-shoujo-latino',
  'fate-stay-night-latino',
  'fatestay-night-latino',
  'full-metal-panic-fumoffu-latino',
  'noir-latino',
  'scryed-latino',
  'speed-grapher-latino',
  'solty-rei-latino',
  'saikano-latino',
  'chikyuu-shoujo-arjuna-latino',
  '009-1-latino',
  'barom-one-latino',
  'black-jack-21-latino',
  'black-jack-ova-latino',
  'dear-boys-latino',
  'demon-lord-dante-latino-maou-dante',
  'dna2-latino',
  'the-prince-of-tennis-s2-latino',
  'excel-saga-latino',
  'geneshaft-latino',
  'gun-frontier-latino',
  'hungry-heart-wild-striker-latino',
  'tenshi-ni-narumon-latino',
  'juuni-kokuki-espanol',
  'pita-ten-latino',
  'kazemakase-tsukikage-ran-latino',
  'koutetsu-tenshi-kurumi-s1-latino',
  'koutetsu-tenshi-kurumi-s2-latino',
  'stratos-4-latino',
  'shingetsutan-tsukihime-latino',
  'strawberry-panic-latino',
];

const ANIMAX_CLASICOS_MOVIE_SLUGS: string[] = ['metropolis-latino'];

// Archive.org verified Español Latino classics (Animax Clásico complete roster)
const CLASICOS_ARCHIVE_SERIES: { show: string; identifier: string; maxEps?: number }[] = [
  { show: '.hack//Legend of the Twilight (Latino)', identifier: 'hacklegendoftwilight', maxEps: 12 },
  { show: 'Di Gi Charat Nyo (Latino)', identifier: 'dgc-nyo-latino', maxEps: 52 },
  { show: 'Candidate for Goddess (Latino)', identifier: 'candidate-for-goddess_es', maxEps: 13 },
  { show: 'Bleach (Latino)', identifier: 'bleach-latino', maxEps: 60 },
  { show: 'Hellsing (Latino)', identifier: 'hellsing-latino_202010', maxEps: 13 },
  { show: 'Serial Experiments Lain (Latino)', identifier: 'serial-experiments-lain-1x-09-protocolo', maxEps: 13 },
  { show: 'Trinity Blood (Latino)', identifier: 'tbcap20', maxEps: 24 },
  { show: 'Burst Angel (Latino)', identifier: 'burst-angel-latino', maxEps: 25 },
  { show: 'Heat Guy J (Latino)', identifier: '15_20231216_20231216', maxEps: 26 },
  { show: 'Saber Marionette J Again (Latino)', identifier: 'saber-marionette-j-again-latino', maxEps: 6 },
  { show: 'Crayon Shin-Chan (Latino)', identifier: 'shin-chan-3x-10-el-extensor-de-papa-espanol-latino_202503', maxEps: 10 },
];

const CLASICOS_STATIC_ENTRIES: CustomMediaEntry[] = [
  {
    id: 'cl-smj-01',
    showTitle: 'Saber Marionette J (Latino)',
    itemTitle: 'Episodio 1 (Audio Latino)',
    epNumber: 1,
    poster: CLASICO_POSTER,
    durationSeconds: DEFAULT_ANIME_EP_SEC,
    source: { kind: 'dailymotion', videoId: 'x1losh9' },
  },
  {
    id: 'cl-smr-01',
    showTitle: 'Saber Marionette R (Latino)',
    itemTitle: 'Episodio 1 (Español Latino)',
    epNumber: 1,
    poster: CLASICO_POSTER,
    durationSeconds: 1500,
    source: { kind: 'archive', identifier: 'SMR01', filePath: 'SM_R 01.mp4' },
  },
  {
    id: 'cl-smr-02',
    showTitle: 'Saber Marionette R (Latino)',
    itemTitle: 'Episodio 2 (Español Latino)',
    epNumber: 2,
    poster: CLASICO_POSTER,
    durationSeconds: 1500,
    source: { kind: 'archive', identifier: 'SMR02', filePath: 'SM_R 02.mp4' },
  },
  {
    id: 'cl-smr-03',
    showTitle: 'Saber Marionette R (Latino)',
    itemTitle: 'Episodio 3 (Español Latino)',
    epNumber: 3,
    poster: CLASICO_POSTER,
    durationSeconds: 1500,
    source: { kind: 'archive', identifier: 'SMR03', filePath: 'SM_R 03.mp4' },
  },
];

const CLASICOS_ARCHIVE_MOVIES: CustomMediaEntry[] = [
  {
    id: 'cl-movie-cowboy-bebop',
    showTitle: "Cowboy Bebop: Knockin' on Heaven's Door",
    itemTitle: 'Película Completa (Español Latino)',
    epNumber: 1,
    poster: CLASICO_POSTER,
    durationSeconds: 6900,
    source: {
      kind: 'archive',
      identifier: 'cowboy-bebop-movie-bd-latino',
      filePath: 'Cowboy Bebop Movie BD Latino.mp4',
    },
  },
  {
    id: 'cl-movie-tokyo-godfathers',
    showTitle: 'Tokyo Godfathers',
    itemTitle: 'Película Completa · Animax Latino',
    epNumber: 1,
    poster: CLASICO_POSTER,
    durationSeconds: 5520,
    source: {
      kind: 'archive',
      identifier: 'tokyo-godfathers-tv-rip-animax-latino',
      filePath: 'Tokyo Godfathers Latino by basaki.mp4',
    },
  },
  {
    id: 'cl-movie-blood-vampire',
    showTitle: 'Blood: The Last Vampire',
    itemTitle: 'Película Completa (Español Latino)',
    epNumber: 1,
    poster: CLASICO_POSTER,
    durationSeconds: 2880,
    source: {
      kind: 'archive',
      identifier: 'blood_last_vampire',
      filePath: 'blood_last_vampire.mp4',
    },
  },
];

// Disney XD Latino Archive.org collections & standalone verified items
const DISNEY_XD_ARCHIVE_COLLECTIONS: { show: string; identifier: string; seasonOrder: number }[] = [
  { show: 'Estoy en la Banda', identifier: 'estoy-en-la-banda-disney', seasonOrder: 1 },
  { show: 'Kick Buttowski', identifier: 'kick-buttowski-medio-doble-de-riesgo', seasonOrder: 1 },
  { show: 'Kick Buttowski', identifier: 'kick-buttoski-latino', seasonOrder: 2 },
  { show: 'Zeke y Luther', identifier: 'z-l-01x-12-luther-lider', seasonOrder: 1 },
  { show: 'Zeke y Luther', identifier: 'z-l-02x-03-cabezas-de-aire', seasonOrder: 2 },
  { show: 'Los Guerreros Wasabi', identifier: 'los-guerreros-wasabi-temporada-1', seasonOrder: 1 },
  { show: '¡Ey, Ese Es Mi Fantasma!', identifier: 'dude-that-s-my-ghost-latin-american-spanish', seasonOrder: 1 },
];

const DISNEY_XD_SINGLE_ITEMS: CustomMediaEntry[] = [
  {
    id: 'par-de-reyes-1x01',
    showTitle: 'Par de Reyes',
    itemTitle: 'El Regreso de los Reyes (Latino)',
    epNumber: 1,
    poster: DISNEY_XD_POSTER,
    durationSeconds: DEFAULT_DISNEY_EP_SEC,
    source: {
      kind: 'archive',
      identifier: 'par-de-reyes-el-regreso-de-los-reyes-2010-espanol-latino',
      filePath: 'PAR DE REYES, el regreso.mp4',
    },
  },
  {
    id: 'par-de-reyes-1x13',
    showTitle: 'Par de Reyes',
    itemTitle: 'El Festival de Vegetales (Latino)',
    epNumber: 13,
    poster: DISNEY_XD_POSTER,
    durationSeconds: DEFAULT_DISNEY_EP_SEC,
    source: {
      kind: 'archive',
      identifier: 'PAR-DE-REYES-EPISODIO-1X13-DISNEY-CHANNEL-LATINOAMERICA-2011',
      filePath: 'videoplayback (45).mp4',
    },
  },
  {
    id: 'kvk-01x02',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 2 (Latino)',
    epNumber: 2,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 'kvk-01x-02-serieslan.com', filePath: 'KVK-01x02 - Serieslan.com.mp4' },
  },
  {
    id: 'kvk-01x04',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 4 (Latino)',
    epNumber: 4,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 'kvk-01x-04-serieslan.com', filePath: 'KVK-01x04 - Serieslan.com.mp4' },
  },
  {
    id: 'kvk-01x10',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 10 (Latino)',
    epNumber: 10,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 'kvk-01x-10-serieslan.com_202301', filePath: 'KVK-01x10 - Serieslan.com.mp4' },
  },
  {
    id: 'kvk-01x22',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 22 (Latino)',
    epNumber: 22,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 'kvk-01x-22-serieslan.com', filePath: 'KVK-01x22 - Serieslan.com.mp4' },
  },
  {
    id: 'kvk-01x23',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 23 (Latino)',
    epNumber: 23,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 'kvk-01x-23-serieslan.com', filePath: 'KVK-01x23 - Serieslan.com.mp4' },
  },
  {
    id: 'kvk-01x24',
    showTitle: 'Kid vs. Kat',
    itemTitle: 'Episodio 24 (Latino)',
    epNumber: 24,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 'kvk-01x-24-serieslan.com', filePath: 'KVK-01x24 - Serieslan.com.mp4' },
  },
  {
    id: 'gw-1x02',
    showTitle: 'Galaxia Wander',
    itemTitle: 'El Huevo (Latino)',
    epNumber: 2,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 's-1-e-002-lat-wander-over-yonder', filePath: '[S1-E002-LAT]-_Wander_Over_Yonder.mp4' },
  },
  {
    id: 'gw-1x13',
    showTitle: 'Galaxia Wander',
    itemTitle: 'La Pelota (Latino)',
    epNumber: 13,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 's-1-e-013-lat-wander-over-yonder', filePath: '[S1-E013-LAT]-_Wander_Over_Yonder.mp4' },
  },
  {
    id: 'gw-1x19',
    showTitle: 'Galaxia Wander',
    itemTitle: 'La Turista (Latino)',
    epNumber: 19,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 's-1-e-019-lat-wander-over-yonder', filePath: '[S1-E019-LAT]-_Wander_Over_Yonder.mp4' },
  },
  {
    id: 'gw-1x21',
    showTitle: 'Galaxia Wander',
    itemTitle: 'La Noche (Latino)',
    epNumber: 21,
    poster: DISNEY_XD_POSTER,
    durationSeconds: 700,
    source: { kind: 'archive', identifier: 's-1-e-021-lat-wander-over-yonder', filePath: '[S1-E021-LAT]-_Wander_Over_Yonder.mp4' },
  },
  {
    id: 'gf-1x12',
    showTitle: 'Gravity Falls',
    itemTitle: 'Un Verano de Misterios · Ep. 12 (Latino)',
    epNumber: 12,
    poster: DISNEY_XD_POSTER,
    durationSeconds: DEFAULT_DISNEY_EP_SEC,
    source: {
      kind: 'archive',
      identifier: 'gravity-falls-un-verano-de-misterios-temporada-1-temporada-1-12',
      filePath: 'Gravity Falls_ Un verano de misterios Temporada 1 - Temporada 1 - 12.mp4',
    },
  },
];

function cleanTvMediaTitle(raw: string, fallback = ''): string {
  let s = (raw || '')
    .replace(/^(?:y\s*2mate|y2mate|yt1s|ytdown|ssyoutube|savefrom)\.(?:com|is|net|org)\s*[-–—]?\s*/gi, '')
    .replace(/\by\s*2mate\.com\b/gi, '')
    .replace(/\bYTDown\.com\b/gi, '')
    .replace(/\bYouTube\s+Media\b/gi, '')
    .replace(/\(\s*(?:YouTube|Youtube|Vimeo|Video\s*Dailymotion|Dailymotion)[^)]*\)/gi, '')
    .replace(/\[\s*(?:YouTube|Youtube|Vimeo|Dailymotion)[^\]]*\]/gi, '')
    .replace(/[-–—|•]?\s*\b(?:Video\s+Dailymotion|Dailymotion|YouTube\s+WEB-DL|YouTube|Youtube|Vimeo)\b/gi, '')
    .replace(/\b(?:serieslan\.com|serieslan|blogspot(?:\.com)?)\b/gi, '')
    .replace(/[-_]vimeo[-_]\d+.*$/i, '')
    .replace(/\b(?:hls-fastly|dash-akfi|skyfire|WEB-DL|1080pFHR|1080pp|2160p|1080p|720p|480p|360p|4K|8K|30fps|60fps)\b/gi, '')
    .replace(/-[A-Za-z0-9_-]{11}-\d{8,12}$/g, '')
    .replace(/\s+[A-Za-z0-9_-]{11}(?=\s*$)/g, '')
    .replace(/\s*\(\s*[-–—\s]*\)\s*/g, ' ')
    .replace(/\s*\[\s*[-–—\s]*\]\s*/g, ' ')
    .replace(/^[\s\-–—|/]+|[\s\-–—|/]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!s || /^[A-Za-z0-9_-]{8,14}(?:\s+\d{3})?$/.test(s) || /^youtube\b/i.test(s)) {
    return fallback ? cleanTvMediaTitle(fallback, '') : '';
  }
  return s;
}

function spreadVerifiedByArtist(tracks: VerifiedMusicTrack[]): CustomMediaEntry[] {
  const byArtist = new Map<string, VerifiedMusicTrack[]>();
  for (const t of tracks) {
    const key = t.artistKey || t.showTitle || 'Variado';
    const arr = byArtist.get(key) || [];
    arr.push(t);
    byArtist.set(key, arr);
  }
  const buckets = Array.from(byArtist.values()).sort((a, b) => b.length - a.length);
  if (buckets.length === 0) return [];

  const spread: VerifiedMusicTrack[] = [];
  const maxLen = Math.max(...buckets.map((b) => b.length));
  for (let round = 0; round < maxLen; round++) {
    const offset = (round * 3) % buckets.length;
    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[(i + offset) % buckets.length];
      if (round < b.length) spread.push(b[round]);
    }
  }

  return spread.map((t, idx) => {
    const cleanedShow = cleanMusicText(t.showTitle, t.artistKey) || t.artistKey || 'K-POP & J-POP';
    const cleanedItem = cleanMusicText(t.itemTitle, cleanedShow) || cleanedShow;
    return {
      id: t.id,
      showTitle: cleanedShow,
      itemTitle: cleanedItem,
      epNumber: idx + 1,
      poster: KPOP_JPOP_POSTER,
      durationSeconds: Math.max(60, t.durationSeconds || DEFAULT_MUSIC_SEC),
      source: {
        kind: 'archive',
        identifier: t.identifier,
        filePath: t.filePath,
        lowFilePath: t.lowFilePath,
        height: t.height,
      },
    };
  });
}

// Animax K-POP and J-POP!: Strict 2 K-POP then 1 J-POP (2:1) across verified 16:9 MVs
function buildKpopJpopQueue(): CustomMediaEntry[] {
  const all = getVerifiedKpopJpopTracks();
  const kSpread = spreadVerifiedByArtist(all.filter((t) => t.genre === 'kpop'));
  const jSpread = spreadVerifiedByArtist(all.filter((t) => t.genre === 'jpop'));
  if (kSpread.length === 0) return jSpread;
  if (jSpread.length === 0) return kSpread;

  const cycles = Math.max(Math.ceil(kSpread.length / 2), jSpread.length);
  const queue: CustomMediaEntry[] = [];
  for (let c = 0; c < cycles; c++) {
    const k1 = kSpread[(c * 2) % kSpread.length];
    const k2 = kSpread[(c * 2 + 1) % kSpread.length];
    const j1 = jSpread[c % jSpread.length];
    queue.push(k1, k2, j1);
  }
  return queue;
}

let kpopJpopQueue: CustomMediaEntry[] = buildKpopJpopQueue();

function rebuildKpopJpopQueue(): void {
  const next = buildKpopJpopQueue();
  if (next.length > kpopJpopQueue.length) {
    kpopJpopQueue = next;
  }
}

let programQueue: CustomMediaEntry[] = [];
let queueBuiltAt = 0;
let buildingPromise: Promise<void> | null = null;

let disneyQueue: CustomMediaEntry[] = [];
let disneyBuiltAt = 0;
let disneyBuildPromise: Promise<void> | null = null;

let clasicosQueue: CustomMediaEntry[] = [];
let clasicosBuiltAt = 0;
let clasicosBuildPromise: Promise<void> | null = null;

let doramasQueue: CustomMediaEntry[] = [];
let doramasBuiltAt = 0;
let doramasBuildPromise: Promise<void> | null = null;

function encodeArchivePath(filePath: string): string {
  return filePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function resolveDailymotionHls(videoId: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.dailymotion.com/player/metadata/video/${encodeURIComponent(videoId)}`, {
      headers: { 'User-Agent': UA, Referer: 'https://www.dailymotion.com/' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      error?: unknown;
      qualities?: { auto?: { url?: string }[] };
    };
    if (json.error) return null;
    const masterUrl = json.qualities?.auto?.[0]?.url;
    if (!masterUrl || !isSafePublicHttpUrl(masterUrl)) return null;

    const exp = Date.now() + 90 * 60 * 1000;
    const token = signStreamToken({ url: masterUrl, referer: 'https://www.dailymotion.com/', exp });
    return `/api/hls-proxy?token=${encodeURIComponent(token)}`;
  } catch {
    return null;
  }
}

const LINEAR_TV_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

interface ResolvedCustomMedia {
  url: string;
  serverName: string;
  qualities?: StreamQualityOption[];
}

const resolvedEntryCache = new Map<string, { data: ResolvedCustomMedia; expiresAt: number }>();
const resolvedEntryInFlight = new Map<string, Promise<ResolvedCustomMedia | null>>();
const negativeEntryCache = new Map<string, number>();

function buildDirectFourTierQualities(streamUrl: string, nativeHeight?: number): StreamQualityOption[] {
  const hdLabel = nativeHeight && nativeHeight > 0 && nativeHeight < 900 ? `${nativeHeight}p HD` : '1080p Full HD';
  const list: StreamQualityOption[] = [{ label: hdLabel, streamKind: 'mp4', streamUrl }];
  if (!nativeHeight || nativeHeight > 760) {
    list.push({ label: '720p HD', streamKind: 'mp4', streamUrl: `${streamUrl}&q=720` });
  }
  list.push({ label: '480p (Fluido)', streamKind: 'mp4', streamUrl: `${streamUrl}&q=480` });
  list.push({ label: '320p (Ultra rápido)', streamKind: 'mp4', streamUrl: `${streamUrl}&q=320` });
  return list;
}

async function resolveCustomMediaUrlUncached(entry: CustomMediaEntry): Promise<ResolvedCustomMedia | null> {
  if (entry.source.kind === 'latanime') {
    const resolved = await resolveVerifiedEpisodeServers(entry.source.epSlug);
    const server = resolved?.servers?.[0];
    if (!server) return null;
    return {
      url: server.streamUrl,
      serverName: server.name,
      qualities: server.qualities,
    };
  }

  if (entry.source.kind === 'dorama') {
    const resolved = await resolveVerifiedDoramaServers(entry.source.epSlug);
    const server = resolved?.servers?.[0];
    if (!server) return null;
    return {
      url: server.streamUrl,
      serverName: server.name,
      qualities: server.qualities,
    };
  }

  if (entry.source.kind === 'archive') {
    const rawUrl = `https://archive.org/download/${encodeURIComponent(entry.source.identifier)}/${encodeArchivePath(entry.source.filePath)}`;
    if (!isSafePublicHttpUrl(rawUrl)) return null;
    const exp = Date.now() + 3 * 60 * 60 * 1000;
    const hdToken = signStreamToken({ url: rawUrl, referer: 'https://archive.org/', exp });
    const hdStreamUrl = `/api/stream?token=${encodeURIComponent(hdToken)}`;

    let fastStreamUrl: string | null = null;
    if (entry.source.lowFilePath) {
      const lowRawUrl = `https://archive.org/download/${encodeURIComponent(entry.source.identifier)}/${encodeArchivePath(entry.source.lowFilePath)}`;
      if (isSafePublicHttpUrl(lowRawUrl)) {
        const lowToken = signStreamToken({ url: lowRawUrl, referer: 'https://archive.org/', exp });
        fastStreamUrl = `/api/stream?token=${encodeURIComponent(lowToken)}`;
      }
    }

    const baseH = entry.source.height || 1080;
    const qualities: StreamQualityOption[] = [
      {
        label: '1080p Full HD',
        streamKind: 'mp4',
        streamUrl: baseH >= 900 ? hdStreamUrl : `${hdStreamUrl}&q=1080`,
      },
      {
        label: '720p HD',
        streamKind: 'mp4',
        streamUrl: baseH >= 650 && baseH < 900 ? hdStreamUrl : `${hdStreamUrl}&q=720`,
      },
      {
        label: '480p (Fluido)',
        streamKind: 'mp4',
        streamUrl: fastStreamUrl || (baseH <= 500 ? hdStreamUrl : `${hdStreamUrl}&q=480`),
      },
      {
        label: '320p (Ultra rápido)',
        streamKind: 'mp4',
        streamUrl: `${hdStreamUrl}&q=320`,
      },
    ];

    const isHeavyMusicTrack =
      (entry.id.startsWith('am-') ||
        entry.id.startsWith('kp-') ||
        entry.id.startsWith('jp-') ||
        entry.poster.includes('animax-music') ||
        entry.poster.includes('animax-kpop')) &&
      baseH >= 900;

    // On heavy >=900p music videos default to native faststart 480p (.ia.mp4) when available so TV never lags, while 720p/1080p/320p sit in Calidad
    const defaultStreamUrl =
      isHeavyMusicTrack && fastStreamUrl
        ? fastStreamUrl
        : hdStreamUrl;

    return {
      url: defaultStreamUrl,
      serverName: 'HD',
      qualities,
    };
  }

  if (entry.source.kind === 'direct') {
    if (!isSafePublicHttpUrl(entry.source.streamUrl)) return null;
    const exp = Date.now() + 3 * 60 * 60 * 1000;
    const isHls = /\.m3u8(?:$|\?)/i.test(entry.source.streamUrl);
    const token = signStreamToken({ url: entry.source.streamUrl, exp });
    const streamProxyUrl = `/api/stream?token=${encodeURIComponent(token)}`;
    const hlsProxyUrl = `/api/hls-proxy?token=${encodeURIComponent(token)}`;
    return {
      url: isHls ? hlsProxyUrl : streamProxyUrl,
      serverName: 'HD',
      qualities: isHls
        ? [
            { label: '1080p / Auto', streamKind: 'hls', streamUrl: hlsProxyUrl },
            { label: '720p HD', streamKind: 'mp4', streamUrl: `${streamProxyUrl}&q=720` },
            { label: '480p (Fluido)', streamKind: 'mp4', streamUrl: `${streamProxyUrl}&q=480` },
            { label: '320p (Ultra rápido)', streamKind: 'mp4', streamUrl: `${streamProxyUrl}&q=320` },
          ]
        : buildDirectFourTierQualities(streamProxyUrl),
    };
  }

  const hlsProxy = await resolveDailymotionHls(entry.source.videoId);
  if (!hlsProxy) return null;
  return {
    url: hlsProxy,
    serverName: 'HD',
  };
}

async function resolveCustomMediaUrl(entry: CustomMediaEntry): Promise<ResolvedCustomMedia | null> {
  const now = Date.now();
  const cached = resolvedEntryCache.get(entry.id);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const negUntil = negativeEntryCache.get(entry.id);
  if (negUntil && negUntil > now) {
    return null;
  }

  const pending = resolvedEntryInFlight.get(entry.id);
  if (pending) return pending;

  const task = (async () => {
    try {
      const data = await resolveCustomMediaUrlUncached(entry);
      if (data) {
        resolvedEntryCache.set(entry.id, { data, expiresAt: Date.now() + 12 * 60 * 1000 });
        negativeEntryCache.delete(entry.id);
      } else {
        negativeEntryCache.set(entry.id, Date.now() + 90 * 1000);
      }
      return data;
    } finally {
      resolvedEntryInFlight.delete(entry.id);
    }
  })();

  resolvedEntryInFlight.set(entry.id, task);
  return task;
}

function warmChannelWindow(queue: CustomMediaEntry[], startIdx: number, count = 3): void {
  if (queue.length === 0) return;
  const total = queue.length;
  for (let i = 0; i < Math.min(count, total); i++) {
    const item = queue[(startIdx + i) % total];
    if (!item) continue;
    const cached = resolvedEntryCache.get(item.id);
    if (cached && cached.expiresAt > Date.now() + 60_000) continue;
    resolveCustomMediaUrl(item).catch(() => {});
  }
}

function cleanEpisodeLabel(fileName: string, fallbackNum: number): string {
  const base = cleanTvMediaTitle(
    fileName
      .split('/')
      .pop()!
      .replace(/\.(?:mp4|webm|m4v)$/i, '')
      .replace(/\s*\([^)]*blogspot[^)]*\)/gi, '')
      .replace(/-\s*Serieslan(?:\.com)?/gi, '')
      .replace(/1080p|720p/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
  return base || `Episodio ${fallbackNum}`;
}

function interleaveShowBuckets(
  showMap: Map<string, CustomMediaEntry[]>,
  extraMovies: CustomMediaEntry[] = [],
  movieInterval = 14
): CustomMediaEntry[] {
  const buckets = Array.from(showMap.values()).filter((b) => b.length > 0);
  if (buckets.length === 0) return [...extraMovies];

  const maxLen = Math.max(...buckets.map((b) => b.length));
  const out: CustomMediaEntry[] = [];
  let movieIdx = 0;

  for (let round = 0; round < maxLen; round++) {
    const offset = (round * 3) % buckets.length;
    for (let i = 0; i < buckets.length; i++) {
      const bucket = buckets[(i + offset) % buckets.length];
      if (round < bucket.length) {
        out.push(bucket[round]);
        if (extraMovies.length > 0 && out.length % movieInterval === 0) {
          out.push(extraMovies[movieIdx % extraMovies.length]);
          movieIdx++;
        }
      }
    }
  }
  return out;
}

async function fetchArchiveCollectionMp4s(
  identifier: string,
  showTitle: string,
  poster: string,
  idPrefix: string,
  maxEps = 100,
  fallbackDuration = DEFAULT_ANIME_EP_SEC
): Promise<CustomMediaEntry[]> {
  try {
    const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      files?: { name?: string; length?: string; height?: string }[];
    };
    const allFiles = json.files || [];
    const iaNames = new Set(allFiles.map((f) => f.name || '').filter((n) => /\.ia\.mp4$/i.test(n)));
    const mp4Files = allFiles
      .filter((f) => {
        const name = f.name || '';
        return /\.mp4$/i.test(name) && !/\.ia\.mp4$/i.test(name);
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { numeric: true }))
      .slice(0, maxEps);

    return mp4Files.map((f, idx) => {
      const filePath = f.name || '';
      const base = filePath.replace(/\.mp4$/i, '');
      const lowFilePath = iaNames.has(`${base}.ia.mp4`) ? `${base}.ia.mp4` : undefined;
      const len = Math.round(Number(f.length || 0));
      const height = Number(f.height || 0) || undefined;
      return {
        id: `${idPrefix}-${identifier}-${idx}`,
        showTitle,
        itemTitle: cleanEpisodeLabel(filePath, idx + 1),
        epNumber: idx + 1,
        poster,
        durationSeconds: len >= 20 ? len : fallbackDuration,
        source: { kind: 'archive', identifier, filePath, lowFilePath, height } as const,
      };
    });
  } catch {
    return [];
  }
}

async function ensureDisneyXdQueue(force = false): Promise<void> {
  if (!force && disneyQueue.length >= 20 && Date.now() - disneyBuiltAt < 6 * 60 * 60 * 1000) {
    return;
  }
  if (disneyBuildPromise) {
    await disneyBuildPromise;
    return;
  }

  disneyBuildPromise = (async () => {
    try {
      const collectionResults = await Promise.all(
        DISNEY_XD_ARCHIVE_COLLECTIONS.map(async (col) => ({
          col,
          items: await fetchArchiveCollectionMp4s(
            col.identifier,
            col.show,
            DISNEY_XD_POSTER,
            'dxd',
            100,
            DEFAULT_DISNEY_EP_SEC
          ),
        }))
      );

      collectionResults.sort((a, b) => a.col.seasonOrder - b.col.seasonOrder);

      const showMap = new Map<string, CustomMediaEntry[]>();
      const appendUnique = (entry: CustomMediaEntry) => {
        const list = showMap.get(entry.showTitle) || [];
        const dupKey = entry.itemTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!list.some((x) => x.itemTitle.toLowerCase().replace(/[^a-z0-9]/g, '') === dupKey)) {
          list.push(entry);
        }
        showMap.set(entry.showTitle, list);
      };

      for (const { items } of collectionResults) {
        for (const item of items) appendUnique(item);
      }
      for (const item of DISNEY_XD_SINGLE_ITEMS) {
        appendUnique(item);
      }

      const interleaved = interleaveShowBuckets(showMap);
      if (interleaved.length > 0) {
        disneyQueue = interleaved;
        disneyBuiltAt = Date.now();
      } else if (disneyQueue.length === 0) {
        disneyQueue = [...DISNEY_XD_SINGLE_ITEMS];
      }
    } finally {
      disneyBuildPromise = null;
    }
  })();

  await disneyBuildPromise;
}

async function ensureClasicosQueue(force = false): Promise<void> {
  if (!force && clasicosQueue.length >= 40 && Date.now() - clasicosBuiltAt < 4 * 60 * 60 * 1000) {
    return;
  }
  if (clasicosBuildPromise) {
    await clasicosBuildPromise;
    return;
  }

  clasicosBuildPromise = (async () => {
    try {
      const catalog = getCatalogList();
      const catalogSet = new Set(catalog.map((a) => a.slug));
      const seriesSlugs = Array.from(
        new Set(ANIMAX_CLASICOS_LATANIME_SLUGS.filter((slug) => catalogSet.has(slug)))
      );
      const movieSlugs = Array.from(
        new Set(ANIMAX_CLASICOS_MOVIE_SLUGS.filter((slug) => catalogSet.has(slug)))
      );

      const archivePromise = Promise.all(
        CLASICOS_ARCHIVE_SERIES.map((src) =>
          fetchArchiveCollectionMp4s(
            src.identifier,
            src.show,
            CLASICO_POSTER,
            'cl-ia',
            src.maxEps ?? 40,
            DEFAULT_ANIME_EP_SEC
          )
        )
      );

      const detailsList = [];
      for (let i = 0; i < seriesSlugs.length; i += 10) {
        const batch = seriesSlugs.slice(i, i + 10);
        const batchRes = await Promise.all(
          batch.map((slug) => fetchAndCacheAnimeDetail(slug, false).catch(() => null))
        );
        detailsList.push(...batchRes);
      }

      const movieDetails = await Promise.all(
        movieSlugs.map((slug) => fetchAndCacheAnimeDetail(slug, false).catch(() => null))
      );

      const archiveLists = await archivePromise;

      const showMap = new Map<string, CustomMediaEntry[]>();

      for (const detail of detailsList) {
        if (!detail || !detail.episodes || detail.episodes.length === 0) continue;
        const ordered = detail.episodes.slice().sort((a, b) => a.number - b.number);
        const cleanTitle = detail.title.replace(/\s+Latino$/i, '').trim();
        showMap.set(
          cleanTitle,
          ordered.map((ep) => ({
            id: `cl-la-${ep.slug}`,
            showTitle: cleanTitle,
            itemTitle: ep.title || `Episodio ${ep.number}`,
            epNumber: ep.number,
            poster: detail.poster || CLASICO_POSTER,
            durationSeconds: durationCache[`cl-la-${ep.slug}`] || durationCache[ep.slug] || DEFAULT_ANIME_EP_SEC,
            source: { kind: 'latanime', animeSlug: detail.slug, epSlug: ep.slug } as const,
          }))
        );
      }

      for (const items of archiveLists) {
        if (items.length === 0) continue;
        showMap.set(items[0].showTitle, items);
      }

      for (const item of CLASICOS_STATIC_ENTRIES) {
        const arr = showMap.get(item.showTitle) || [];
        arr.push(item);
        showMap.set(item.showTitle, arr);
      }

      const movies: CustomMediaEntry[] = [...CLASICOS_ARCHIVE_MOVIES];
      for (const m of movieDetails) {
        if (!m || !m.episodes || m.episodes.length === 0) continue;
        const firstEp = m.episodes.slice().sort((a, b) => a.number - b.number)[0];
        movies.push({
          id: `cl-la-movie-${firstEp.slug}`,
          showTitle: m.title.replace(/\s+Latino$/i, '').trim(),
          itemTitle: 'Película Completa (Español Latino)',
          epNumber: 1,
          poster: m.poster || CLASICO_POSTER,
          durationSeconds: durationCache[firstEp.slug] || 5400,
          source: { kind: 'latanime', animeSlug: m.slug, epSlug: firstEp.slug },
        });
      }

      const interleaved = interleaveShowBuckets(showMap, movies, 12);
      if (interleaved.length > 0) {
        clasicosQueue = interleaved;
        clasicosBuiltAt = Date.now();
      } else if (clasicosQueue.length === 0) {
        clasicosQueue = [...CLASICOS_ARCHIVE_MOVIES, ...CLASICOS_STATIC_ENTRIES];
      }
    } finally {
      clasicosBuildPromise = null;
    }
  })();

  await clasicosBuildPromise;
}

async function ensureDoramasQueue(force = false): Promise<void> {
  if (!force && doramasQueue.length >= 20 && Date.now() - doramasBuiltAt < 4 * 60 * 60 * 1000) {
    return;
  }
  if (doramasBuildPromise) {
    await doramasBuildPromise;
    return;
  }

  doramasBuildPromise = (async () => {
    try {
      let catalog = getDoramaCatalogList();
      if (catalog.length < 12) {
        await runDoramasSync().catch(() => null);
        catalog = getDoramaCatalogList();
      }

      const chosenSlugs: string[] = [];
      const seen = new Set<string>();

      for (const s of FEATURED_DORAMAS_PRIORITY) {
        const found = catalog.find((c) => c.slug === s);
        if (found && !seen.has(s)) {
          seen.add(s);
          chosenSlugs.push(s);
        }
      }

      const byOriginPriority = catalog
        .filter((d) => d.format !== 'Película Latino' && !seen.has(d.slug))
        .slice(0, 36);
      for (const d of byOriginPriority) {
        if (chosenSlugs.length >= 30) break;
        seen.add(d.slug);
        chosenSlugs.push(d.slug);
      }

      const detailsList = [];
      for (let i = 0; i < chosenSlugs.length; i += 6) {
        const batch = chosenSlugs.slice(i, i + 6);
        const batchRes = await Promise.all(
          batch.map((slug) => fetchAndCacheDoramaDetail(slug, false).catch(() => null))
        );
        detailsList.push(...batchRes);
      }

      const showMap = new Map<string, CustomMediaEntry[]>();
      for (const detail of detailsList) {
        if (!detail || !detail.episodes || detail.episodes.length === 0) continue;
        const ordered = detail.episodes.slice().sort((a, b) => a.number - b.number);
        const cleanTitle = detail.title.replace(/\s+Latino$/i, '').trim();
        showMap.set(
          cleanTitle,
          ordered.map((ep) => ({
            id: `dr-${ep.slug}`,
            showTitle: cleanTitle,
            itemTitle: `${detail.origin} · ${ep.title || `Episodio ${ep.number}`}`,
            epNumber: ep.number,
            poster: detail.poster || DORAMAS_POSTER,
            durationSeconds: durationCache[`dr-${ep.slug}`] || durationCache[ep.slug] || DEFAULT_DORAMA_EP_SEC,
            source: { kind: 'dorama', doramaSlug: detail.slug, epSlug: ep.slug } as const,
          }))
        );
      }

      const interleaved = interleaveShowBuckets(showMap);
      if (interleaved.length > 0) {
        doramasQueue = interleaved;
        doramasBuiltAt = Date.now();
      }
    } finally {
      doramasBuildPromise = null;
    }
  })();

  await doramasBuildPromise;
}

function buildVariedContinuousAnimeQueue(
  showMap: Map<string, CustomMediaEntry[]>,
  blockSize = 8,
  epsPerBlock = 4,
  passes = 6
): CustomMediaEntry[] {
  const buckets = Array.from(showMap.values()).filter((b) => b.length > 0);
  if (buckets.length === 0) return [];
  if (buckets.length <= blockSize) {
    const ptrs = buckets.map(() => 0);
    const out: CustomMediaEntry[] = [];
    const totalRounds = Math.min(48, Math.max(...buckets.map((b) => b.length)));
    for (let r = 0; r < totalRounds; r++) {
      for (let i = 0; i < buckets.length; i++) {
        const b = buckets[i];
        out.push(b[ptrs[i] % b.length]);
        ptrs[i]++;
      }
    }
    return out;
  }

  // Deal shows round-robin across blocks so every block mixes top hits, new releases, and varied series
  const numBlocks = Math.max(1, Math.ceil(buckets.length / blockSize));
  const blocks: CustomMediaEntry[][][] = Array.from({ length: numBlocks }, () => []);
  for (let i = 0; i < buckets.length; i++) {
    blocks[i % numBlocks].push(buckets[i]);
  }

  const ptrMap = new Map<CustomMediaEntry[], number>();
  for (const b of buckets) ptrMap.set(b, 0);

  const out: CustomMediaEntry[] = [];
  for (let pass = 0; pass < passes; pass++) {
    for (let blkIdx = 0; blkIdx < blocks.length; blkIdx++) {
      const block = blocks[(blkIdx + pass) % blocks.length];
      for (let round = 0; round < epsPerBlock; round++) {
        for (let s = 0; s < block.length; s++) {
          const showEps = block[s];
          const curPtr = ptrMap.get(showEps) || 0;
          out.push(showEps[curPtr % showEps.length]);
          ptrMap.set(showEps, curPtr + 1);
        }
      }
    }
  }
  return out;
}

async function ensureProgramQueue(force = false): Promise<void> {
  if (!force && programQueue.length >= 120 && Date.now() - queueBuiltAt < 60 * 60 * 1000) {
    return;
  }
  if (buildingPromise) {
    await buildingPromise;
    return;
  }

  buildingPromise = (async () => {
    try {
      const catalog = getCatalogList();
      const bySlug = new Map(catalog.map((a) => [a.slug, a]));
      const chosenSlugs: string[] = [];
      const seenSlug = new Set<string>();
      const seenBaseTitle = new Set<string>();

      const addShowSlug = (slug: string) => {
        if (seenSlug.has(slug)) return;
        const meta = bySlug.get(slug);
        if (!meta) return;
        const baseKey = meta.title
          .toLowerCase()
          .replace(/\b(?:cr|netflix|redoblaje|latino|espanol|español)\b/g, '')
          .replace(/[^a-z0-9]/g, '');
        if (baseKey && seenBaseTitle.has(baseKey)) return;
        seenSlug.add(slug);
        if (baseKey) seenBaseTitle.add(baseKey);
        chosenSlugs.push(slug);
      };

      for (const s of FEATURED_SERIES_PRIORITY) {
        addShowSlug(s);
      }

      // Add newer and varied Serie Latino titles across the whole catalog (2026 -> older)
      const sortedCatalog = catalog
        .filter((a) => a.format === 'Serie Latino' && !seenSlug.has(a.slug))
        .sort((a, b) => Number(b.year || 0) - Number(a.year || 0));

      for (const item of sortedCatalog) {
        if (chosenSlugs.length >= 128) break;
        addShowSlug(item.slug);
      }

      const details = [];
      for (let i = 0; i < chosenSlugs.length; i += 12) {
        const batch = chosenSlugs.slice(i, i + 12);
        const batchRes = await Promise.all(
          batch.map((slug) => fetchAndCacheAnimeDetail(slug, false).catch(() => null))
        );
        details.push(...batchRes);
      }

      const showMap = new Map<string, CustomMediaEntry[]>();
      for (const detail of details) {
        if (!detail || !detail.episodes || detail.episodes.length === 0) continue;
        const orderedEps = detail.episodes.slice().sort((a, b) => a.number - b.number);
        const cleanTitle = detail.title.replace(/\s+Latino$/i, '').trim();
        showMap.set(
          cleanTitle,
          orderedEps.map((ep) => ({
            id: ep.slug,
            showTitle: detail.title,
            itemTitle: ep.title || `Episodio ${ep.number}`,
            epNumber: ep.number,
            poster: detail.poster || ANIMAX_MAIN_POSTER,
            durationSeconds: durationCache[ep.slug] || DEFAULT_ANIME_EP_SEC,
            source: { kind: 'latanime', animeSlug: detail.slug, epSlug: ep.slug } as const,
          }))
        );
      }

      // Rotate across varied 8-show programming blocks so every anime continues sequentially after other shows
      const nextQueue = buildVariedContinuousAnimeQueue(showMap, 8, 4, 6);
      if (nextQueue.length > 0) {
        programQueue = nextQueue;
        queueBuiltAt = Date.now();
      }
    } finally {
      buildingPromise = null;
    }
  })();

  await buildingPromise;
}

function getEffectiveDuration(entry: CustomMediaEntry): number {
  // Strictly use immutable queue duration so totalCycleMs NEVER shifts mid-broadcast between devices!
  return Math.max(10, entry.durationSeconds || DEFAULT_ANIME_EP_SEC);
}

function pickWallClockPosition(
  channelId: string,
  queue: CustomMediaEntry[],
  nowMs = Date.now()
): { cursor: number; startOffsetSeconds: number; exactStartedAtMs: number } {
  const durationsMs = queue.map((item) => getEffectiveDuration(item) * 1000);
  let totalCycleMs = 0;
  for (const d of durationsMs) totalCycleMs += d;
  if (totalCycleMs <= 0) return { cursor: 0, startOffsetSeconds: 0, exactStartedAtMs: nowMs };

  const anchorMs = channelEpochMap[channelId] ?? LINEAR_TV_EPOCH_MS;
  const elapsedMs = Math.max(0, nowMs - anchorMs);
  const cycleIndex = Math.floor(elapsedMs / totalCycleMs);
  const cycleStartMs = anchorMs + cycleIndex * totalCycleMs;
  let targetMs = elapsedMs % totalCycleMs;
  let prefixMs = 0;

  for (let i = 0; i < durationsMs.length; i++) {
    if (targetMs < durationsMs[i]) {
      return {
        cursor: i,
        startOffsetSeconds: Number((targetMs / 1000).toFixed(2)),
        exactStartedAtMs: cycleStartMs + prefixMs,
      };
    }
    targetMs -= durationsMs[i];
    prefixMs += durationsMs[i];
  }
  return { cursor: 0, startOffsetSeconds: 0, exactStartedAtMs: cycleStartMs };
}

async function resolveCustomChannelProgram(
  channelId: string,
  queue: CustomMediaEntry[],
  requestedCursor?: number
): Promise<AnimaxTvProgram | null> {
  if (queue.length === 0) return null;
  const total = queue.length;
  const isManualAdvance = typeof requestedCursor === 'number' && Number.isFinite(requestedCursor);

  let cursor: number;
  let startOffsetSeconds = 0;
  let exactStartedAtMs = Date.now();

  if (isManualAdvance) {
    cursor = ((Math.floor(requestedCursor!) % total) + total) % total;
    startOffsetSeconds = 0;
  } else {
    const pos = pickWallClockPosition(channelId, queue, exactStartedAtMs);
    cursor = pos.cursor;
    startOffsetSeconds = pos.startOffsetSeconds;
    exactStartedAtMs = pos.exactStartedAtMs;
  }

  const pickedAtMs = Date.now();
  const maxAttempts = Math.min(18, total);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const idx = (cursor + attempt) % total;
    const item = queue[idx];
    const nextIdx = (idx + 1) % total;
    const nextItem = queue[nextIdx];

    const [resolved, nextResolved] = await Promise.all([
      resolveCustomMediaUrl(item),
      attempt === 0 && nextItem
        ? resolveCustomMediaUrl(nextItem).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (!resolved) continue;

    // Warm upcoming items in background so next switches and simultaneous viewers load instantly
    warmChannelWindow(queue, idx + 2, 3);

    const finalNextResolved =
      nextResolved || (attempt > 0 && nextItem ? await resolveCustomMediaUrl(nextItem).catch(() => null) : null);

    const effDuration = Math.max(10, getEffectiveDuration(item));
    const serverTimeMs = Date.now();
    const latencySec = Math.max(0, (serverTimeMs - pickedAtMs) / 1000);
    const adjustedOffset =
      attempt === 0 && !isManualAdvance
        ? Math.min(Math.max(0, effDuration - 2), Number((startOffsetSeconds + latencySec).toFixed(2)))
        : 0;
    const startedAtMs =
      attempt === 0 && !isManualAdvance
        ? exactStartedAtMs
        : Math.round(serverTimeMs - adjustedOffset * 1000);
    const endsAtMs = startedAtMs + effDuration * 1000;

    const upcoming: AnimaxTvProgram['upcoming'] = [];
    let rollingStartMs = endsAtMs;
    for (let u = 1; u <= 6 && u < total; u++) {
      const uIdx = (idx + u) % total;
      const uItem = queue[uIdx];
      const uDur = Math.max(10, getEffectiveDuration(uItem));
      upcoming.push({
        cursor: uIdx,
        animeTitle: uItem.showTitle,
        epNumber: uItem.epNumber,
        epTitle: uItem.itemTitle,
        durationSeconds: uDur,
        startsAtMs: rollingStartMs,
      });
      rollingStartMs += uDur * 1000;
    }

    const nextDur = nextItem ? Math.max(10, getEffectiveDuration(nextItem)) : 0;

    return {
      channelId,
      cursor: idx,
      totalPrograms: total,
      startOffsetSeconds: adjustedOffset,
      durationSeconds: effDuration,
      serverTimeMs,
      startedAtMs,
      endsAtMs,
      animeSlug: item.id,
      animeTitle: item.showTitle,
      epSlug: item.id,
      epNumber: item.epNumber,
      epTitle: item.itemTitle,
      poster: item.poster,
      streamUrl: resolved.url,
      serverName: resolved.serverName,
      ...(resolved.qualities ? { qualities: resolved.qualities } : {}),
      nextProgram: nextItem
        ? {
            animeTitle: nextItem.showTitle,
            epNumber: nextItem.epNumber,
            epTitle: nextItem.itemTitle,
            ...(finalNextResolved?.url ? { streamUrl: finalNextResolved.url } : {}),
            durationSeconds: nextDur,
            startsAtMs: endsAtMs,
            endsAtMs: endsAtMs + nextDur * 1000,
          }
        : null,
      upcoming,
    };
  }

  return null;
}

export async function getAnimaxTvProgram(
  channelId = 'animax-latino-principal',
  requestedCursor?: number
): Promise<AnimaxTvProgram | null> {
  if (channelId === 'custom-tv-24-7') {
    const customQueue: CustomMediaEntry[] = customTvEpisodes.map((ep, idx) => ({
      id: ep.id,
      showTitle: ep.showTitle || 'Mi Canal 24/7',
      itemTitle: ep.title,
      epNumber: idx + 1,
      poster: ANIMAX_MAIN_POSTER,
      durationSeconds: ep.durationSeconds,
      source: { kind: 'direct', streamUrl: ep.streamUrl },
    }));
    return resolveCustomChannelProgram('custom-tv-24-7', customQueue, requestedCursor);
  }

  if (channelId === 'animax-clasicos-24-7') {
    await ensureClasicosQueue(false);
    return resolveCustomChannelProgram('animax-clasicos-24-7', clasicosQueue, requestedCursor);
  }

  if (channelId === 'animax-doramas-24-7') {
    await ensureDoramasQueue(false);
    return resolveCustomChannelProgram('animax-doramas-24-7', doramasQueue, requestedCursor);
  }

  if (channelId === 'disney-xd-24-7') {
    await ensureDisneyXdQueue(false);
    return resolveCustomChannelProgram('disney-xd-24-7', disneyQueue, requestedCursor);
  }

  if (channelId === 'animax-kpop-jpop-24-7') {
    return resolveCustomChannelProgram('animax-kpop-jpop-24-7', kpopJpopQueue, requestedCursor);
  }

  // Default: built-in Animax Latino principal channel (true simultaneous wall-clock schedule)
  await ensureProgramQueue(false);
  return resolveCustomChannelProgram('animax-latino-principal', programQueue, requestedCursor);
}

export function startAnimaxChannelWarmup(): void {
  startKpopJpopHarvest(() => {
    rebuildKpopJpopQueue();
  });

  const runWarmupCycle = async () => {
    await Promise.allSettled([
      getAnimaxTvProgram('animax-kpop-jpop-24-7'),
      getAnimaxTvProgram('animax-latino-principal'),
      getAnimaxTvProgram('disney-xd-24-7'),
      getAnimaxTvProgram('animax-clasicos-24-7'),
      getAnimaxTvProgram('animax-doramas-24-7'),
    ]);
  };
  setTimeout(() => {
    runWarmupCycle().catch(() => {});
  }, 2200);
  setInterval(() => {
    runWarmupCycle().catch(() => {});
  }, 4 * 60 * 1000);
}
