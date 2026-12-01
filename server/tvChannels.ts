import { isSafePublicHttpUrl } from './security.ts';
import type { TvChannel } from './types.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface RawChannel {
  id: string;
  name: string;
  language: string;
  category: string;
  logo: string;
  streamUrl: string;
  quality: string;
}

// Built-in 24/7 Animax channels in exact requested order (1..5)
function getBuiltinAnimaxChannels(): TvChannel[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'animax-latino-principal',
      name: 'Animax Latino',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: '/assets/logos/animax-latino.png?v=3',
      streamUrl: '/api/animax-tv/now?channel=animax-latino-principal',
      proxyUrl: '/api/animax-tv/now?channel=animax-latino-principal',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
    {
      id: 'animax-clasicos-24-7',
      name: 'Animax Clásico',
      language: 'Español Latino',
      category: 'Anime 24/7',
      logo: '/assets/logos/animax-clasico.png?v=3',
      streamUrl: '/api/animax-tv/now?channel=animax-clasicos-24-7',
      proxyUrl: '/api/animax-tv/now?channel=animax-clasicos-24-7',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
    {
      id: 'animax-kpop-jpop-24-7',
      name: 'Animax K-POP and J-POP!',
      language: 'K-POP & J-POP',
      category: 'Anime 24/7',
      logo: '/assets/logos/animax-kpop-jpop.png?v=3',
      streamUrl: '/api/animax-tv/now?channel=animax-kpop-jpop-24-7',
      proxyUrl: '/api/animax-tv/now?channel=animax-kpop-jpop-24-7',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
    {
      id: 'animax-doramas-24-7',
      name: 'Animax Doramas',
      language: 'Español Latino',
      category: 'Doramas 24/7',
      logo: '/assets/logos/animax-doramas.png?v=3',
      streamUrl: '/api/animax-tv/now?channel=animax-doramas-24-7',
      proxyUrl: '/api/animax-tv/now?channel=animax-doramas-24-7',
      quality: '1080p Full HD',
      verified: true,
      lastChecked: now,
      isAnimaxChannel: true,
    },
  ];
}

function getDisneyXdChannel(): TvChannel {
  const now = new Date().toISOString();
  return {
    id: 'disney-xd-24-7',
    name: 'Disney XD',
    language: 'Español Latino',
    category: 'Caricaturas & Clásicos',
    logo: '/assets/aistudio/2009_Disney_XD_alternate_logo.svg_661d1cc3.png',
    streamUrl: '/api/animax-tv/now?channel=disney-xd-24-7',
    proxyUrl: '/api/animax-tv/now?channel=disney-xd-24-7',
    quality: '1080p Full HD',
    verified: true,
    lastChecked: now,
    isAnimaxChannel: true,
  };
}

// Verified Spanish/Latino anime & animation 24/7 channels (Pluto TV Anime Latino strictly 5th overall)
const CURATED_SPANISH_ANIME_CHANNELS: RawChannel[] = [
  // === ANIME 24/7 ESPAÑOL LATINO (Pluto TV Anime Latino first!) ===
  {
    id: 'PlutoTVAnimeLatAm',
    name: 'Pluto TV Anime Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/5dcde17bf6591d0009839e02/colorLogoPNG_1785346475723.png',
    streamUrl: 'https://jmp2.uk/plu-5dcde17bf6591d0009839e02.m3u8',
    quality: '720p HD',
  },
  {
    id: 'NarutoLatAm',
    name: 'Naruto Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/5ee92e72fb286e0007285fec/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-5ee92e72fb286e0007285fec.m3u8',
    quality: '720p HD',
  },
  {
    id: 'NarutoShippudenLatAm',
    name: 'Naruto Shippuden Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/64c92fea3c3344000869e8a9/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-64c92fea3c3344000869e8a9.m3u8',
    quality: '720p HD',
  },
  {
    id: 'BorutoLatAm',
    name: 'Boruto: Naruto Next Generations',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/656f37f257fe4a000884dfee/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-656f37f257fe4a000884dfee.m3u8',
    quality: '720p HD',
  },
  {
    id: 'OnePieceLatAm',
    name: 'One Piece Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/5ff4b9ccf938f8000779eb99/colorLogoPNG-1663941540755.png',
    streamUrl: 'https://jmp2.uk/plu-5ff4b9ccf938f8000779eb99.m3u8',
    quality: '720p HD',
  },
  {
    id: 'DeathNoteLatAm',
    name: 'Death Note Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/626c2ed933a2890007e91422/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-626c2ed933a2890007e91422.m3u8',
    quality: '720p HD',
  },
  {
    id: 'YuGiOhLatAm',
    name: 'Yu-Gi-Oh! Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/5fceaab478f2af00080ff51f/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-5fceaab478f2af00080ff51f.m3u8',
    quality: '720p HD',
  },
  {
    id: 'CaptainTsubasaLatAm',
    name: 'Captain Tsubasa Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/64666345f3f5b1000882bfb4/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-64666345f3f5b1000882bfb4.m3u8',
    quality: '720p HD',
  },
  {
    id: 'HunterXHunterLatAm',
    name: 'Hunter x Hunter Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/65d916a2f7f0af0008b6540d/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-65d916a2f7f0af0008b6540d.m3u8',
    quality: '720p HD',
  },
  {
    id: 'InuyashaLatAm',
    name: 'Inuyasha Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/66b26665d512590008c507b7/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-66b26665d512590008c507b7.m3u8',
    quality: '720p HD',
  },
  {
    id: 'JoJosLatAm',
    name: 'JoJo’s Bizarre Adventure Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/66c790f780a0af0008583aa4/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-66c790f780a0af0008583aa4.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PokemonLatAm',
    name: 'Pokémon TV Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/6870072ca9d5c45c3e9466f1/colorLogoPNG_1752173270400.png',
    streamUrl: 'https://jmp2.uk/plu-6870072ca9d5c45c3e9466f1.m3u8',
    quality: '720p HD',
  },
  {
    id: 'MAXAnimeLatAm',
    name: 'MAX Anime Latino',
    language: 'Español Latino',
    category: 'Anime 24/7',
    logo: 'https://i.imgur.com/Oj3hEBh.jpg',
    streamUrl: 'https://cdnlive.klicgo.net/maxanime/live/playlist.m3u8',
    quality: '1080p Full HD',
  },

  // === ANIME 24/7 ESPAÑOL ===
  {
    id: 'DragonBallEs',
    name: 'Dragon Ball',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/685a996c7c4f2ad40cb4f276/colorLogoPNG_1756876796024.png',
    streamUrl: 'https://jmp2.uk/plu-685a996c7c4f2ad40cb4f276.m3u8',
    quality: '720p HD',
  },
  {
    id: 'DragonBallZEs',
    name: 'Dragon Ball Z',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/68e8fd7c3ede4398bc69af93/colorLogoPNG_1775550158845.png',
    streamUrl: 'https://jmp2.uk/plu-68e8fd7c3ede4398bc69af93.m3u8',
    quality: '720p HD',
  },
  {
    id: 'CaballerosZodiacoEs',
    name: 'Los Caballeros del Zodiaco',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/680ba8c3a48b3ead0db701cc/colorLogoPNG_1758616347633.png',
    streamUrl: 'https://jmp2.uk/plu-680ba8c3a48b3ead0db701cc.m3u8',
    quality: '720p HD',
  },
  {
    id: 'InazumaElevenEs',
    name: 'Inazuma Eleven',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/632c6df43d2bc5000751f621/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-632c6df43d2bc5000751f621.m3u8',
    quality: '720p HD',
  },
  {
    id: 'DetectiveConanEs',
    name: 'Detective Conan',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/629a066860ef810008267b70/colorLogoPNG_1780997960365.png',
    streamUrl: 'https://jmp2.uk/plu-629a066860ef810008267b70.m3u8',
    quality: '720p HD',
  },
  {
    id: 'LupinEs',
    name: 'Lupin III',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/683457e5f59cc6a13212fce4/colorLogoPNG_1754485275244.png',
    streamUrl: 'https://jmp2.uk/plu-683457e5f59cc6a13212fce4.m3u8',
    quality: '720p HD',
  },
  {
    id: 'YuGiOhEs',
    name: 'Yu-Gi-Oh! España',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/63eb96754e83e70008ab8941/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-63eb96754e83e70008ab8941.m3u8',
    quality: '720p HD',
  },
  {
    id: 'OnePieceEs',
    name: 'One Piece España',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/680ba8992472a7200a183eb5/colorLogoPNG_1748955630923.png',
    streamUrl: 'https://jmp2.uk/plu-680ba8992472a7200a183eb5.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PlutoTVAnimeEs',
    name: 'Pluto TV Anime España',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://images.pluto.tv/channels/608035b8d8705f0007260287/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-608035b8d8705f0007260287.m3u8',
    quality: '720p HD',
  },
  {
    id: 'AnimeVisionES',
    name: 'Anime Vision',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://i.imgur.com/Oj3hEBh.jpg',
    streamUrl:
      'https://d1ujfw1zyymzyd.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-a6fukwkbxmex8/live/fast-channel-animevision-64527ec0/fast-channel-animevision-64527ec0.m3u8',
    quality: '1080p Full HD',
  },
  {
    id: 'AnimeVisionClassicsES',
    name: 'Anime Vision Classics',
    language: 'Español',
    category: 'Anime 24/7',
    logo: 'https://i.imgur.com/Oj3hEBh.jpg',
    streamUrl:
      'https://d82pyvmcw2kdc.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-swfivzrzwamaq/live/fast-channel-animevisionclassics-efc8dc6d/fast-channel-animevisionclassics-efc8dc6d.m3u8',
    quality: '1080p Full HD',
  },

  // === CARICATURAS & CLÁSICOS ===
  {
    id: 'AvatarLaLeyenda',
    name: 'Avatar: La Leyenda de Aang',
    language: 'Español Latino',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/6759ee82bd523200083b4f0f/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-6759ee82bd523200083b4f0f.m3u8',
    quality: '720p HD',
  },
  {
    id: 'TortugasNinjaLatAm',
    name: 'Las Tortugas Ninja Latino',
    language: 'Español Latino',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/63dd5d7a4e83e700088fbca8/colorLogoPNG_1768926025035.png',
    streamUrl: 'https://jmp2.uk/plu-63dd5d7a4e83e700088fbca8.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PadrinosMagicosLatAm',
    name: 'Los Padrinos Mágicos Latino',
    language: 'Español Latino',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/6322099c822bbc00074857db/colorLogoPNG_1767810452010.png',
    streamUrl: 'https://jmp2.uk/plu-6322099c822bbc00074857db.m3u8',
    quality: '720p HD',
  },
  {
    id: 'HeyArnoldLatAm',
    name: '¡Oye, Arnold! Latino',
    language: 'Español Latino',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/66c79221b1a34600087e264d/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-66c79221b1a34600087e264d.m3u8',
    quality: '720p HD',
  },
  {
    id: 'RugratsLatAm',
    name: 'Rugrats: Aventuras en Pañales',
    language: 'Español Latino',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/5ea7215005d66d0007e8128a/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-5ea7215005d66d0007e8128a.m3u8',
    quality: '720p HD',
  },
  {
    id: 'BobEsponjaEs',
    name: 'Bob Esponja Pantalones Cuadrados',
    language: 'Español',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/5f1aca0b4e448e00075e7c5e/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-5f1aca0b4e448e00075e7c5e.m3u8',
    quality: '720p HD',
  },
  {
    id: 'TortugasNinjaEs',
    name: 'Las Tortugas Ninja España',
    language: 'Español',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/61373f1a12dd9f00077dcd6f/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-61373f1a12dd9f00077dcd6f.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PadrinosMagicosEs',
    name: 'Los Padrinos Mágicos España',
    language: 'Español',
    category: 'Caricaturas & Clásicos',
    logo: 'https://images.pluto.tv/channels/6304f626d1a0ac00083a05c5/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-6304f626d1a0ac00083a05c5.m3u8',
    quality: '720p HD',
  },

  // === COMEDIA ANIMADA ===
  {
    id: 'SouthParkLatAm',
    name: 'Comedy Central South Park',
    language: 'Español Latino',
    category: 'Comedia Animada',
    logo: 'https://images.pluto.tv/channels/609ae5cd48d3200007b0a98e/colorLogoPNG_1764595225705.png',
    streamUrl: 'https://jmp2.uk/plu-609ae5cd48d3200007b0a98e.m3u8',
    quality: '720p HD',
  },
  {
    id: 'SouthParkCartman',
    name: 'South Park: Colección Cartman',
    language: 'Español Latino',
    category: 'Comedia Animada',
    logo: 'https://images.pluto.tv/channels/65df731cec9fda0008b7aa8d/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-65df731cec9fda0008b7aa8d.m3u8',
    quality: '720p HD',
  },
  {
    id: 'SouthParkKenny',
    name: 'South Park: Colección Kenny',
    language: 'Español Latino',
    category: 'Comedia Animada',
    logo: 'https://images.pluto.tv/channels/65df7272ec9fda0008b7a970/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-65df7272ec9fda0008b7a970.m3u8',
    quality: '720p HD',
  },
  {
    id: 'SouthParkStan',
    name: 'South Park: Colección Stan',
    language: 'Español Latino',
    category: 'Comedia Animada',
    logo: 'https://images.pluto.tv/channels/65df72db18036500081a8292/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-65df72db18036500081a8292.m3u8',
    quality: '720p HD',
  },
  {
    id: 'SouthParkKyle',
    name: 'South Park: Colección Kyle',
    language: 'Español Latino',
    category: 'Comedia Animada',
    logo: 'https://images.pluto.tv/channels/65df73520d4561000817c29b/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-65df73520d4561000817c29b.m3u8',
    quality: '720p HD',
  },

  // === INFANTIL & JUVENIL ===
  {
    id: 'PlutoKidsLatAm',
    name: 'Pluto TV Kids Latino',
    language: 'Español Latino',
    category: 'Infantil & Juvenil',
    logo: 'https://images.pluto.tv/channels/5dd6dae8ce788b0009eaf77b/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-5dd6dae8ce788b0009eaf77b.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PlutoJuniorLatAm',
    name: 'Pluto TV Junior Latino',
    language: 'Español Latino',
    category: 'Infantil & Juvenil',
    logo: 'https://images.pluto.tv/channels/5dcde2ac4bc6c500094ab45b/colorLogoPNG.png',
    streamUrl: 'https://jmp2.uk/plu-5dcde2ac4bc6c500094ab45b.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PlutoKidsClassicsEs',
    name: 'Pluto TV Kids Classics',
    language: 'Español',
    category: 'Infantil & Juvenil',
    logo: 'https://images.pluto.tv/channels/609e7e423e9173000706a681/colorLogoPNG_1750147033956.png',
    streamUrl: 'https://jmp2.uk/plu-609e7e423e9173000706a681.m3u8',
    quality: '720p HD',
  },
  {
    id: 'PlutoTeenEs',
    name: 'Pluto TV Teen',
    language: 'Español',
    category: 'Infantil & Juvenil',
    logo: 'https://images.pluto.tv/channels/63eb944dc111bc0008fe7021/colorLogoPNG_1761820520562.png',
    streamUrl: 'https://jmp2.uk/plu-63eb944dc111bc0008fe7021.m3u8',
    quality: '720p HD',
  },
  {
    id: 'NickJrClubLatAm',
    name: 'Nick Jr. Club Latino',
    language: 'Español Latino',
    category: 'Infantil & Juvenil',
    logo: 'https://images.pluto.tv/channels/5ddd7cb2cbb9010009b4fe32/colorLogoPNG_1748446493242.png',
    streamUrl: 'https://jmp2.uk/plu-5ddd7cb2cbb9010009b4fe32.m3u8',
    quality: '720p HD',
  },
  {
    id: 'MattelJuniorEs',
    name: 'Mattel Junior',
    language: 'Español',
    category: 'Infantil & Juvenil',
    logo: 'https://images.pluto.tv/channels/6888928eb52fb742416673d2/colorLogoPNG_1765806188472.png',
    streamUrl: 'https://jmp2.uk/plu-6888928eb52fb742416673d2.m3u8',
    quality: '720p HD',
  },
];

let verifiedChannels: TvChannel[] = [];
let lastCheckedAt = 0;

function hasNonSpanishAudioOnly(masterPlaylist: string): boolean {
  const audioLines = masterPlaylist
    .split(/\r?\n/)
    .filter((l) => l.includes('#EXT-X-MEDIA') && l.includes('TYPE=AUDIO'));
  if (audioLines.length === 0) return false;
  return !audioLines.some(
    (l) => /LANGUAGE="(?:es|spa|es-419|es-MX|es-ES)"/i.test(l) || /NAME="[^"]*Spanish/i.test(l)
  );
}

async function probeHlsStreamDeep(m3u8Url: string): Promise<boolean> {
  if (!isSafePublicHttpUrl(m3u8Url)) return false;
  try {
    let currentUrl = m3u8Url;
    let text = '';
    for (let depth = 0; depth < 3; depth++) {
      const res = await fetch(currentUrl, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) return false;
      currentUrl = res.url || currentUrl;
      text = await res.text();
      if (!text.includes('#EXTM3U')) return false;

      if (hasNonSpanishAudioOnly(text)) {
        return false;
      }

      if (!text.includes('#EXT-X-STREAM-INF')) break;

      const nextLine = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith('#'));
      if (!nextLine) return false;
      currentUrl = new URL(nextLine, currentUrl).toString();
      if (!isSafePublicHttpUrl(currentUrl)) return false;
    }

    if (text.includes('#EXT-X-ENDLIST')) return false;
    const segLine = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'));
    if (!segLine) return false;

    const segUrl = new URL(segLine, currentUrl).toString();
    if (!isSafePublicHttpUrl(segUrl)) return false;

    const segRes = await fetch(segUrl, {
      method: 'GET',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(5500),
    });
    if (!segRes.ok) return false;
    const buf = await segRes.arrayBuffer();
    return buf.byteLength >= 10_000;
  } catch {
    return false;
  }
}

function classifyChannelCategory(name: string, group = ''): string {
  if (
    /anime|naruto|boruto|one piece|death note|yu-gi-oh|tsubasa|hunter|inuyasha|jojo|detective conan|dragon ball|caballeros|inazuma|lupin|pokemon|pokémon|doraemon|shin-chan|giktv|locomotion|bitme|cine friki|esports/i.test(
      name
    )
  ) {
    return 'Anime 24/7';
  }
  if (/south park/i.test(name)) {
    return 'Comedia Animada';
  }
  if (
    /junior|peques|nick jr|kids|infantil|pocoyo|clan|boing|babyfirst|teen|mattel/i.test(
      name + ' ' + group
    )
  ) {
    return 'Infantil & Juvenil';
  }
  return 'Caricaturas & Clásicos';
}

async function fetchSpanishIptvCandidates(): Promise<RawChannel[]> {
  const candidates = new Map<string, RawChannel>();
  for (const ch of CURATED_SPANISH_ANIME_CHANNELS) {
    candidates.set(ch.streamUrl, ch);
  }

  try {
    const res = await fetch('https://iptv-org.github.io/iptv/languages/spa.m3u', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(9000),
    });
    if (res.ok) {
      const text = await res.text();
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].startsWith('#EXTINF')) continue;
        const info = lines[i];
        const url = lines[i + 1]?.trim();
        if (!url || !url.startsWith('https://') || candidates.has(url)) continue;

        const name = info.split(',').pop()?.trim() || '';
        const group = info.match(/group-title="([^"]*)"/)?.[1] || '';
        const logo = info.match(/tvg-logo="([^"]*)"/)?.[1] || '';
        if (
          /Geo-blocked|Not 24\/7|United States|Version Original|Versión Original|Religioso|Religious|Cristian|Dios Te Ve/i.test(
            name + ' ' + group
          )
        ) {
          continue;
        }

        const isRelevant =
          /animation|kids|anime/i.test(group) ||
          /anime|naruto|boruto|one piece|death note|yu-gi-oh|tsubasa|hunter|inuyasha|jojo|detective conan|dragon ball|caballeros|inazuma|lupin|pokemon|pokémon|doraemon|shin-chan|avatar|bob esponja|tortugas|rugrats|hey arnold|nickelodeon|nick jr|nicktoons|cartoon|toon|pluto tv kids|pluto tv junior|pluto tv teen|south park|mr bean|chavo|peques|maxcine kids|giktv|boing|clan|animad|bitme|cine friki|esports max|13 kids|chinola|babyfirst/i.test(
            name
          );
        if (!isRelevant) continue;

        candidates.set(url, {
          id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          name: name.replace(/\s*\(\d+p\)\s*/i, '').trim(),
          language: /latam|lat|mex|arg|col|chi|per/i.test(name) ? 'Español Latino' : 'Español',
          category: classifyChannelCategory(name, group),
          logo,
          streamUrl: url,
          quality: name.match(/(\d+p)/i)?.[1] || '720p HD',
        });
      }
    }
  } catch {
    // keep curated Spanish channels
  }

  return Array.from(candidates.values()).slice(0, 120);
}

function sortLiveChannels(list: TvChannel[]): TvChannel[] {
  const categoryRank: Record<string, number> = {
    'Anime 24/7': 1,
    'Caricaturas & Clásicos': 2,
    'Comedia Animada': 3,
    'Infantil & Juvenil': 4,
  };
  const curatedOrder = new Map<string, number>(
    CURATED_SPANISH_ANIME_CHANNELS.map((c, idx) => [c.id, idx])
  );

  return [...list].sort((a, b) => {
    // Pluto TV Anime Latino MUST come strictly 5th overall (first external live channel)
    if (a.id === 'PlutoTVAnimeLatAm' && b.id !== 'PlutoTVAnimeLatAm') return -1;
    if (b.id === 'PlutoTVAnimeLatAm' && a.id !== 'PlutoTVAnimeLatAm') return 1;

    const catDiff = (categoryRank[a.category] ?? 9) - (categoryRank[b.category] ?? 9);
    if (catDiff !== 0) return catDiff;

    const aIdx = curatedOrder.get(a.id);
    const bIdx = curatedOrder.get(b.id);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;

    const aLatino = /Latino/i.test(a.language) ? 0 : 1;
    const bLatino = /Latino/i.test(b.language) ? 0 : 1;
    if (aLatino !== bLatino) return aLatino - bLatino;

    return a.name.localeCompare(b.name, 'es');
  });
}

export async function getVerifiedTvChannels(force = false): Promise<TvChannel[]> {
  if (!force && verifiedChannels.length > 6 && Date.now() - lastCheckedAt < 5 * 60 * 1000) {
    return verifiedChannels;
  }

  const candidates = await fetchSpanishIptvCandidates();
  const checked = await Promise.all(
    candidates.map(async (ch): Promise<TvChannel | null> => {
      const ok = await probeHlsStreamDeep(ch.streamUrl);
      if (!ok) return null;
      return {
        ...ch,
        proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(ch.streamUrl)}`,
        verified: true,
        lastChecked: new Date().toISOString(),
      };
    })
  );

  const animaxChannels = getBuiltinAnimaxChannels();
  const disneyXd = getDisneyXdChannel();
  const liveList = sortLiveChannels(checked.filter((c): c is TvChannel => c !== null));

  const maxAnime = liveList.find((c) => c.id === 'MAXAnimeLatAm');
  const restLive = liveList.filter((c) => c.id !== 'MAXAnimeLatAm');

  if (liveList.length > 0) {
    // Exact order: 1..5 Animax channels -> MAX Anime Latino -> Disney XD -> Pluto TV Anime Latino & rest
    verifiedChannels = [
      ...animaxChannels,
      ...(maxAnime ? [maxAnime] : []),
      disneyXd,
      ...restLive,
    ];
    lastCheckedAt = Date.now();
  } else if (verifiedChannels.length === 0) {
    verifiedChannels = [...animaxChannels, disneyXd];
  }
  return verifiedChannels;
}

export function startTvChannelMonitor(): void {
  getVerifiedTvChannels(true).catch((err) => {
    console.error('[tvChannels] Initial probe error:', err);
  });
  setInterval(() => {
    getVerifiedTvChannels(true).catch(() => {});
  }, 5 * 60 * 1000);
}
