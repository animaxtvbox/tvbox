import crypto from 'node:crypto';
import vm from 'node:vm';
import * as cheerio from 'cheerio';
import { isSafePublicHttpUrl, signStreamToken } from './security.ts';
import type { DownloadOption, EpisodeStreamResponse, StreamQualityOption, VerifiedServer } from './types.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface CachedEpisode {
  data: EpisodeStreamResponse;
  expiresAt: number;
}

const episodeCache = new Map<string, CachedEpisode>();
const doramaEpisodeCache = new Map<string, CachedEpisode>();

async function verifyDirectVideoStream(url: string, referer?: string): Promise<boolean> {
  if (!isSafePublicHttpUrl(url)) return false;
  try {
    const commonHeaders: Record<string, string> = {
      'User-Agent': UA,
      'Accept-Encoding': 'identity',
      ...(referer ? { Referer: referer } : {}),
    };

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        ...commonHeaders,
        Range: 'bytes=0-2048',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (res.status !== 200 && res.status !== 206) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('mpegurl')) return false;

    const rangeHdr = res.headers.get('content-range') || '';
    const totalMatch = rangeHdr.match(/\/(\d+)$/);
    const totalSize = totalMatch ? Number(totalMatch[1]) : Number(res.headers.get('content-length') || 0);
    if (totalSize > 0 && totalSize < 100_000) {
      return false;
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength < 64) return false;

    const head = Buffer.from(buf.slice(0, 64)).toString('utf8').toLowerCase();
    if (head.includes('<!doctype') || head.includes('<html')) return false;

    const isVideoCt =
      ct.includes('video/') ||
      ct.includes('application/octet-stream') ||
      ct.includes('mp4');
    return isVideoCt;
  } catch {
    return false;
  }
}

async function verifyDirectHlsStream(m3u8Url: string, referer?: string): Promise<boolean> {
  if (!isSafePublicHttpUrl(m3u8Url)) return false;
  try {
    let currentUrl = m3u8Url;
    let text = '';
    const headers: Record<string, string> = {
      'User-Agent': UA,
      ...(referer ? { Referer: referer } : {}),
    };

    for (let depth = 0; depth < 3; depth++) {
      const res = await fetch(currentUrl, {
        headers,
        signal: AbortSignal.timeout(8500),
      });
      if (!res.ok) return false;
      currentUrl = res.url || currentUrl;
      text = await res.text();
      if (!text.includes('#EXTM3U')) return false;
      if (!text.includes('#EXT-X-STREAM-INF')) break;

      const nextLine = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith('#'));
      if (!nextLine) return false;
      currentUrl = new URL(nextLine, currentUrl).toString();
      if (!isSafePublicHttpUrl(currentUrl)) return false;
    }

    const segLine = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'));
    if (!segLine) return false;

    const segUrl = new URL(segLine, currentUrl).toString();
    if (!isSafePublicHttpUrl(segUrl)) return false;

    const segRes = await fetch(segUrl, {
      method: 'GET',
      headers: {
        ...headers,
        Range: 'bytes=0-4095',
      },
      signal: AbortSignal.timeout(8500),
    });
    if (segRes.status !== 200 && segRes.status !== 206) return false;
    const ct = (segRes.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return false;
    const buf = await segRes.arrayBuffer();
    return buf.byteLength >= 128;
  } catch {
    return false;
  }
}

function unpackPackerScripts(html: string): string {
  let combined = html;
  const matches = html.match(/eval\(function\(p,a,c,k,e,[dr]\).*?<\/script>/gs);
  if (!matches) return combined;

  for (const block of matches.slice(0, 6)) {
    try {
      const scriptBody = block.replace(/<\/script>$/i, '').replace(/^eval\(/, '__out = (');
      const sandbox = { __out: '' };
      vm.runInNewContext(scriptBody, sandbox, { timeout: 600 });
      if (sandbox.__out) {
        combined += '\n' + String(sandbox.__out);
      }
    } catch {
      // ignore unpack failure on malformed script
    }
  }
  return combined;
}

async function extractHexload(embedUrl: string): Promise<{ videoUrl: string; referer: string } | null> {
  try {
    const idMatch = embedUrl.match(/hexload\.com\/(?:embed-)?([a-zA-Z0-9]+)/i);
    const fileId = idMatch?.[1];
    if (!fileId) return null;

    const res = await fetch('https://hexload.com/download', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Referer: embedUrl,
        Origin: 'https://hexload.com',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams({
        op: 'download3',
        id: fileId,
        ajax: '1',
        method_free: '1',
        dataType: 'json',
      }).toString(),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { msg?: string; result?: { url?: string } };
    const videoUrl = json?.result?.url?.trim();
    if (!videoUrl || !isSafePublicHttpUrl(videoUrl)) return null;

    const referer = 'https://hexload.com/';
    const ok = await verifyDirectVideoStream(videoUrl, referer);
    if (!ok) return null;
    return { videoUrl, referer };
  } catch {
    return null;
  }
}

async function extractMixdrop(
  embedUrl: string,
  sourceReferer = 'https://latanime.org/'
): Promise<{ videoUrl: string; referer: string } | null> {
  const candidates = [embedUrl];
  try {
    const parsed = new URL(embedUrl);
    if (parsed.hostname.includes('mixdrop') || parsed.hostname.includes('mxdrop')) {
      const idPart = parsed.pathname;
      for (const mirror of ['mixdrop.top', 'mxdrop.to', 'mxdrop.click', 'mixdrop.ag']) {
        if (parsed.hostname !== mirror) candidates.push(`https://${mirror}${idPart}`);
      }
    }
  } catch {
    // ignore URL parse error
  }

  for (const candidateUrl of candidates) {
    try {
      const res = await fetch(candidateUrl, {
        headers: { 'User-Agent': UA, Referer: sourceReferer },
        signal: AbortSignal.timeout(5500),
      });
      if (!res.ok) continue;
      const html = await res.text();
      if (html.includes('domain may be for sale')) continue;

      const unpacked = unpackPackerScripts(html);
      const wurlMatch =
        unpacked.match(/MDCore\.wurl\s*=\s*"([^"]+)"/) ||
        unpacked.match(/MDCore\.furl\s*=\s*"([^"]+)"/);
      if (!wurlMatch?.[1]) {
        if (html.length > 20000) break;
        continue;
      }

      let videoUrl = wurlMatch[1].trim();
      if (videoUrl.startsWith('//')) videoUrl = `https:${videoUrl}`;
      if (!videoUrl.startsWith('http')) continue;

      const finalOrigin = new URL(res.url || candidateUrl).origin;
      const referer = `${finalOrigin}/`;
      const ok = await verifyDirectVideoStream(videoUrl, referer);
      if (ok) return { videoUrl, referer };
    } catch {
      // try next mirror
    }
  }
  return null;
}

async function extractMp4Upload(
  embedUrl: string,
  sourceReferer = 'https://latanime.org/'
): Promise<{ videoUrl: string; referer: string } | null> {
  try {
    const res = await fetch(embedUrl, {
      headers: { 'User-Agent': UA, Referer: sourceReferer },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const unpacked = unpackPackerScripts(html);
    const srcMatch =
      unpacked.match(/src:\s*"(https?:\/\/[^"]+\.mp4[^"]*)"/i) ||
      unpacked.match(/player\.src\(["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
    if (!srcMatch?.[1]) return null;

    const videoUrl = srcMatch[1].trim();
    const referer = 'https://www.mp4upload.com/';
    const ok = await verifyDirectVideoStream(videoUrl, referer);
    if (!ok) return null;
    return { videoUrl, referer };
  } catch {
    return null;
  }
}

const OKRU_QUALITY_LABELS: Record<string, string> = {
  full: '1080p Full HD',
  hd: '720p HD',
  sd: '480p SD',
  low: '360p (Ahorro)',
  lowest: '240p (Móvil)',
};

async function extractOkRu(
  embedUrl: string,
  sourceReferer = 'https://latanime.org/'
): Promise<{
  videoUrl: string;
  referer: string;
  kind: 'mp4' | 'hls';
  qualityLabel: string;
  qualities?: StreamQualityOption[];
} | null> {
  try {
    const res = await fetch(embedUrl, {
      headers: { 'User-Agent': UA, Referer: sourceReferer },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const optMatch = html.match(/data-options="([^"]+)"/);
    if (!optMatch?.[1]) return null;

    const decoded = optMatch[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const json = JSON.parse(decoded) as { flashvars?: { metadata?: string | Record<string, unknown> } };
    const metaRaw = json.flashvars?.metadata;
    if (!metaRaw) return null;
    const meta = (typeof metaRaw === 'string' ? JSON.parse(metaRaw) : metaRaw) as {
      videos?: { name: string; url: string }[];
      ondemandHls?: string;
      hlsManifestUrl?: string;
    };
    const order = ['hd', 'sd', 'full', 'low', 'lowest'];
    const videos = (meta.videos || [])
      .filter((v) => v.url && order.includes(v.name))
      .slice()
      .sort((a, b) => ['full', 'hd', 'sd', 'low', 'lowest'].indexOf(a.name) - ['full', 'hd', 'sd', 'low', 'lowest'].indexOf(b.name));

    const exp = Date.now() + 2 * 60 * 60 * 1000;
    let verifiedPrimary: { name: string; url: string } | null = null;
    for (const qName of order) {
      const v = videos.find((x) => x.name === qName);
      if (v?.url && (await verifyDirectVideoStream(v.url, 'https://ok.ru/'))) {
        verifiedPrimary = v;
        break;
      }
    }

    if (verifiedPrimary) {
      const tokenFor = (u: string) =>
        `/api/stream?token=${encodeURIComponent(signStreamToken({ url: u, referer: 'https://ok.ru/', exp }))}`;
      const byName = new Map(videos.filter((v) => isSafePublicHttpUrl(v.url)).map((v) => [v.name, tokenFor(v.url)]));
      const baseFastUrl = tokenFor(verifiedPrimary.url);
      const qualities: StreamQualityOption[] = [
        { label: '1080p Full HD', streamKind: 'mp4', streamUrl: byName.get('full') || `${baseFastUrl}&q=1080` },
        { label: '720p HD', streamKind: 'mp4', streamUrl: byName.get('hd') || `${baseFastUrl}&q=720` },
        { label: '480p (Fluido)', streamKind: 'mp4', streamUrl: byName.get('sd') || `${baseFastUrl}&q=480` },
        { label: '320p (Ultra rápido)', streamKind: 'mp4', streamUrl: byName.get('low') || byName.get('lowest') || `${baseFastUrl}&q=320` },
      ];

      return {
        videoUrl: verifiedPrimary.url,
        referer: 'https://ok.ru/',
        kind: 'mp4',
        qualityLabel: OKRU_QUALITY_LABELS[verifiedPrimary.name] || '720p HD',
        qualities,
      };
    }

    const hlsCandidate = meta.ondemandHls || meta.hlsManifestUrl;
    if (hlsCandidate && (await verifyDirectHlsStream(hlsCandidate, 'https://ok.ru/'))) {
      return {
        videoUrl: hlsCandidate,
        referer: 'https://ok.ru/',
        kind: 'hls',
        qualityLabel: 'Auto HLS',
      };
    }

    return null;
  } catch {
    return null;
  }
}

const VK_QUALITY_LABELS: Record<string, string> = {
  '1080': '1080p Full HD',
  '720': '720p HD',
  '480': '480p SD',
  '360': '360p (Rápido)',
  '240': '240p (Móvil)',
};

async function extractVkVideo(
  embedUrl: string,
  sourceReferer = 'https://rphoenixfandub.blogspot.com/'
): Promise<{
  videoUrl: string;
  referer: string;
  kind: 'mp4' | 'hls';
  qualityLabel: string;
  qualities?: StreamQualityOption[];
} | null> {
  try {
    const cleanEmbed = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
    const parsed = new URL(cleanEmbed);
    const oid = parsed.searchParams.get('oid');
    const id = parsed.searchParams.get('id');
    const hash = parsed.searchParams.get('hash') || '';
    if (!oid || !id) return null;

    const videoKey = `${oid}_${id}`;
    const res = await fetch(cleanEmbed, {
      headers: { 'User-Agent': UA, Referer: sourceReferer },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return null;

    const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
    const rawCookies = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    const cookieHeader = rawCookies
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ');

    const apiRes = await fetch('https://vk.com/al_video.php?act=show', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://vk.com',
        Referer: cleanEmbed,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      body: new URLSearchParams({
        act: 'show',
        al: '1',
        video: videoKey,
        list: '',
        embed_hash: hash,
        autoplay: '0',
        module: 'embed',
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!apiRes.ok) return null;
    const text = await apiRes.text();

    const foundMap = new Map<string, string>();
    for (const m of text.matchAll(/"url(1080|720|480|360|240)"\s*:\s*"(https?:[^"]+)"/g)) {
      const q = m[1];
      const u = m[2].replace(/\\\//g, '/');
      if (isSafePublicHttpUrl(u) && !foundMap.has(q)) {
        foundMap.set(q, u);
      }
    }

    const order = ['720', '480', '1080', '360', '240'];
    const exp = Date.now() + 2 * 60 * 60 * 1000;
    const qualities: StreamQualityOption[] = [];
    for (const q of ['1080', '720', '480', '360', '240']) {
      const u = foundMap.get(q);
      if (!u) continue;
      qualities.push({
        label: VK_QUALITY_LABELS[q] || `${q}p`,
        streamKind: 'mp4',
        streamUrl: `/api/stream?token=${encodeURIComponent(
          signStreamToken({ url: u, referer: 'https://vk.com/', exp })
        )}`,
      });
    }

    let primaryUrl = '';
    let primaryQ = '720';
    for (const q of order) {
      const u = foundMap.get(q);
      if (u && (await verifyDirectVideoStream(u, 'https://vk.com/'))) {
        primaryUrl = u;
        primaryQ = q;
        break;
      }
    }

    if (primaryUrl) {
      const tokenFor = (u: string) =>
        `/api/stream?token=${encodeURIComponent(signStreamToken({ url: u, referer: 'https://vk.com/', exp }))}`;
      const primaryTokenUrl = tokenFor(primaryUrl);
      const vkQualities: StreamQualityOption[] = [
        { label: '1080p Full HD', streamKind: 'mp4', streamUrl: foundMap.has('1080') ? tokenFor(foundMap.get('1080')!) : `${primaryTokenUrl}&q=1080` },
        { label: '720p HD', streamKind: 'mp4', streamUrl: foundMap.has('720') ? tokenFor(foundMap.get('720')!) : `${primaryTokenUrl}&q=720` },
        {
          label: '480p (Fluido)',
          streamKind: 'mp4',
          streamUrl: foundMap.has('480') ? tokenFor(foundMap.get('480')!) : `${primaryTokenUrl}&q=480`,
        },
        {
          label: '320p (Ultra rápido)',
          streamKind: 'mp4',
          streamUrl: foundMap.has('360') ? tokenFor(foundMap.get('360')!) : foundMap.has('240') ? tokenFor(foundMap.get('240')!) : `${primaryTokenUrl}&q=320`,
        },
      ];

      return {
        videoUrl: primaryUrl,
        referer: 'https://vk.com/',
        kind: 'mp4',
        qualityLabel: VK_QUALITY_LABELS[primaryQ] || `${primaryQ}p`,
        qualities: vkQualities,
      };
    }

    const hlsRaw = text.match(/"hls"\s*:\s*"(https?:[^"]+\.m3u8[^"]*)"/i)?.[1]?.replace(/\\\//g, '/');
    if (hlsRaw && isSafePublicHttpUrl(hlsRaw) && (await verifyDirectHlsStream(hlsRaw, 'https://vk.com/'))) {
      return {
        videoUrl: hlsRaw,
        referer: 'https://vk.com/',
        kind: 'hls',
        qualityLabel: 'Auto HLS',
      };
    }

    return null;
  } catch {
    return null;
  }
}

async function extractUqloadOrPacked(
  embedUrl: string,
  sourceReferer = 'https://latanime.org/'
): Promise<{ videoUrl: string; referer: string; kind: 'mp4' | 'hls' } | null> {
  try {
    let targetUrl = embedUrl;
    let res = await fetch(targetUrl, {
      headers: { 'User-Agent': UA, Referer: sourceReferer },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    let rawHtml = await res.text();
    let finalUrl = res.url || targetUrl;

    // Follow 1-level lightweight JS redirect (e.g. listeamed / vidhide mirrors)
    if (rawHtml.length < 1800) {
      const jsRedir =
        rawHtml.match(/window\.location\.replace\(\s*['"]([^'"]+)['"]\s*\)/i)?.[1] ||
        rawHtml.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/i)?.[1];
      if (jsRedir) {
        try {
          targetUrl = new URL(jsRedir, finalUrl).toString();
          if (isSafePublicHttpUrl(targetUrl)) {
            res = await fetch(targetUrl, {
              headers: { 'User-Agent': UA, Referer: `${new URL(finalUrl).origin}/` },
              signal: AbortSignal.timeout(7000),
            });
            if (res.ok) {
              rawHtml = await res.text();
              finalUrl = res.url || targetUrl;
            }
          }
        } catch {
          // ignore malformed redirect URL
        }
      }
    }

    const unpacked = unpackPackerScripts(rawHtml);
    const referer = `${new URL(finalUrl).origin}/`;

    // Collect absolute and relative .m3u8 playlists (e.g. PlayerWish / Morencius "/stream/.../master.m3u8")
    const absM3u8 = unpacked.match(/https?:\/\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?/gi) || [];
    const relM3u8Raw = [...unpacked.matchAll(/["'](\/[^"'\s<>\\]+\.m3u8(?:\?[^"'\s<>\\]*)?)["']/gi)].map(
      (m) => m[1]
    );
    const m3u8Candidates: string[] = [];
    const seenM3u8 = new Set<string>();
    for (const raw of [...relM3u8Raw, ...absM3u8]) {
      const cleaned = raw.replace(/\\/g, '');
      try {
        const abs = new URL(cleaned, finalUrl).toString();
        if (!seenM3u8.has(abs) && isSafePublicHttpUrl(abs)) {
          seenM3u8.add(abs);
          m3u8Candidates.push(abs);
        }
      } catch {
        // skip malformed URL
      }
    }

    for (const candidate of m3u8Candidates) {
      if (await verifyDirectHlsStream(candidate, referer)) {
        return { videoUrl: candidate, referer, kind: 'hls' };
      }
    }

    // Check direct MP4 matches (Uqload or other direct hosts)
    const mp4Matches =
      unpacked.match(/https?:\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/gi) || [];
    for (const rawCandidate of mp4Matches) {
      const candidate = rawCandidate.replace(/\\/g, '');
      if (candidate.includes('videojs') || candidate.includes('blank.mp4')) continue;
      if (await verifyDirectVideoStream(candidate, referer)) {
        return { videoUrl: candidate, referer, kind: 'mp4' };
      }
    }

    return null;
  } catch {
    return null;
  }
}

function toDownloadMegaUrl(rawEmbedUrl: string): string {
  const clean = rawEmbedUrl.trim();
  const hashMatch = clean.match(/#!([^!]+)!(.+)$/);
  if (hashMatch) {
    return `https://mega.nz/file/${hashMatch[1]}#${hashMatch[2]}`;
  }
  const pathMatch = clean.match(/mega\.nz\/(?:embed|file)\/([^#/?]+)#(.+)$/i);
  if (pathMatch) {
    return `https://mega.nz/file/${pathMatch[1]}#${pathMatch[2]}`;
  }
  return clean.replace('/embed/', '/file/');
}

async function verifyMegaFileAlive(megaUrl: string): Promise<boolean> {
  const match = megaUrl.match(/mega\.nz\/file\/([^#/?]+)/i);
  if (!match) return false;
  try {
    const res = await fetch('https://g.api.mega.co.nz/cs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ a: 'g', p: match[1] }]),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as unknown[];
    return Array.isArray(json) && typeof json[0] === 'object' && json[0] !== null;
  } catch {
    return false;
  }
}

async function verifyExternalDownloadLink(
  rawUrl: string,
  rawLabel: string
): Promise<{ option: DownloadOption; directMediaUrl?: string } | null> {
  const cleanUrl = rawUrl.trim();
  if (!isSafePublicHttpUrl(cleanUrl)) return null;
  const lowerUrl = cleanUrl.toLowerCase();
  const lowerLabel = rawLabel.toLowerCase();

  if (lowerUrl.includes('mega.nz') || lowerLabel.includes('mega')) {
    const canonical = toDownloadMegaUrl(cleanUrl);
    const alive = await verifyMegaFileAlive(canonical);
    if (!alive) return null;
    return {
      option: {
        id: `dl-mega-${canonical.slice(-10)}`,
        label: 'Descargar episodio por MEGA',
        provider: 'MEGA',
        url: canonical,
        isExternal: true,
      },
    };
  }

  if (lowerUrl.includes('mediafire.com')) {
    try {
      const res = await fetch(cleanUrl, {
        headers: { 'User-Agent': UA, Accept: 'text/html' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const html = await res.text();
      const $ = cheerio.load(html);
      const directHref = $('#downloadButton').attr('href')?.trim();
      if (!directHref || !isSafePublicHttpUrl(directHref)) return null;
      return {
        option: {
          id: `dl-mediafire-${cleanUrl.slice(-10)}`,
          label: 'Descargar episodio por MediaFire',
          provider: 'MediaFire',
          url: cleanUrl,
          isExternal: true,
        },
        directMediaUrl: directHref,
      };
    } catch {
      return null;
    }
  }

  if (lowerUrl.includes('1fichier.com') || lowerUrl.includes('gofile.io') || lowerUrl.includes('pixeldrain.com')) {
    const provider = lowerUrl.includes('1fichier')
      ? '1fichier'
      : lowerUrl.includes('gofile')
        ? 'Gofile'
        : 'Pixeldrain';
    try {
      const res = await fetch(cleanUrl, {
        headers: { 'User-Agent': UA, Accept: 'text/html' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const text = (await res.text()).toLowerCase();
      if (
        text.includes("doesn't exist") ||
        text.includes('has been deleted') ||
        text.includes('file not found') ||
        text.includes('content not found')
      ) {
        return null;
      }
      return {
        option: {
          id: `dl-${provider.toLowerCase()}-${cleanUrl.slice(-8)}`,
          label: `Descargar episodio por ${provider}`,
          provider,
          url: cleanUrl,
          isExternal: true,
        },
      };
    } catch {
      return null;
    }
  }

  return null;
}

function normalizeProviderName(rawProvider: string, embedUrl: string): string {
  const urlLower = embedUrl.toLowerCase();
  const lower = rawProvider.toLowerCase().trim();
  if (urlLower.includes('hexload')) return 'Hexload';
  if (urlLower.includes('mixdrop') || urlLower.includes('mxdrop')) return 'Mixdrop';
  if (urlLower.includes('mp4upload')) return 'MP4Upload';
  if (urlLower.includes('ok.ru') || lower === 'ok') return 'OK.ru';
  if (urlLower.includes('uqload') || lower.includes('uqload')) return 'Uqload';
  if (
    urlLower.includes('filelions') ||
    urlLower.includes('vidhide') ||
    urlLower.includes('morencius') ||
    urlLower.includes('listeamed') ||
    lower.includes('vidhide')
  ) {
    return 'VidHide';
  }
  if (
    urlLower.includes('streamwish') ||
    urlLower.includes('strwish') ||
    urlLower.includes('playerwish') ||
    urlLower.includes('embedwish') ||
    urlLower.includes('swhoi') ||
    urlLower.includes('hglink') ||
    lower.includes('wish')
  ) {
    return 'StreamWish';
  }
  return rawProvider.trim().replace(/^ok$/i, 'OK.ru') || 'Servidor';
}

interface ResolvedInternal {
  priority: number;
  dedupKey: string;
  server: VerifiedServer;
}

async function extractPlayableServers(
  rawPlayers: { provider: string; embedUrl: string }[],
  rawDownloadCandidates: { provider: string; url: string }[],
  sourceReferer: string
): Promise<{ servers: VerifiedServer[]; downloads: DownloadOption[] }> {
  const exp = Date.now() + 2 * 60 * 60 * 1000;

  // Exclude hosts that force sandbox-blocked ad-iframes or captchas; only extract verified native streams
  const playableCandidates = rawPlayers.filter((p) => {
    const lower = p.provider.toLowerCase();
    const urlLower = p.embedUrl.toLowerCase();
    return (
      !lower.includes('mega') &&
      !urlLower.includes('mega.nz') &&
      !urlLower.includes('voe.') &&
      !urlLower.includes('lulu') &&
      !urlLower.includes('byse') &&
      !urlLower.includes('filemoon') &&
      !urlLower.includes('savefiles') &&
      !urlLower.includes('dsvplay')
    );
  });

  const [resolvedList, verifiedDownloadResults] = await Promise.all([
    Promise.all(
      playableCandidates.map(async (p, idx): Promise<ResolvedInternal | null> => {
        const lower = p.provider.toLowerCase();
        const urlLower = p.embedUrl.toLowerCase();
        const cleanProvider = normalizeProviderName(p.provider, p.embedUrl);

        if (urlLower.includes('hexload.com') || lower.includes('hexload')) {
          const direct = await extractHexload(p.embedUrl);
          if (direct) {
            const token = signStreamToken({ url: direct.videoUrl, referer: direct.referer, exp });
            return {
              priority: 5,
              dedupKey: direct.videoUrl,
              server: {
                id: `srv-${idx}-hexload-native`,
                name: 'Hexload',
                provider: 'Hexload',
                mode: 'native',
                streamKind: 'mp4',
                streamUrl: `/api/stream?token=${encodeURIComponent(token)}`,
                quality: '1080p MP4',
                supportsOffline: true,
                supportsChromecast: true,
                verified: true,
              },
            };
          }
        }

        if (urlLower.includes('vk.com/video_ext.php') || urlLower.includes('vkvideo.ru/video_ext.php') || lower.includes('vk')) {
          const direct = await extractVkVideo(p.embedUrl, sourceReferer);
          if (direct) {
            const token = signStreamToken({ url: direct.videoUrl, referer: direct.referer, exp });
            const isHls = direct.kind === 'hls';
            return {
              priority: 1,
              dedupKey: direct.videoUrl,
              server: {
                id: `srv-${idx}-vk-native`,
                name: 'VK HD',
                provider: 'VK',
                mode: 'native',
                streamKind: direct.kind,
                streamUrl: isHls
                  ? `/api/hls-proxy?token=${encodeURIComponent(token)}`
                  : `/api/stream?token=${encodeURIComponent(token)}`,
                quality: direct.qualityLabel,
                ...(direct.qualities ? { qualities: direct.qualities } : {}),
                supportsOffline: !isHls,
                supportsChromecast: true,
                verified: true,
              },
            };
          }
        }

        if (
          lower.includes('mixdrop') ||
          lower.includes('mxdrop') ||
          urlLower.includes('mixdrop') ||
          urlLower.includes('mxdrop')
        ) {
          const direct = await extractMixdrop(p.embedUrl, sourceReferer);
          if (direct) {
            const token = signStreamToken({ url: direct.videoUrl, referer: direct.referer, exp });
            return {
              priority: 2,
              dedupKey: direct.videoUrl,
              server: {
                id: `srv-${idx}-mixdrop-native`,
                name: 'Mixdrop',
                provider: 'Mixdrop',
                mode: 'native',
                streamKind: 'mp4',
                streamUrl: `/api/stream?token=${encodeURIComponent(token)}`,
                quality: '720p/1080p MP4',
                supportsOffline: true,
                supportsChromecast: true,
                verified: true,
              },
            };
          }
        }

        if (urlLower.includes('ok.ru') || lower === 'ok') {
          const direct = await extractOkRu(p.embedUrl, sourceReferer);
          if (direct) {
            const token = signStreamToken({ url: direct.videoUrl, referer: direct.referer, exp });
            const isHls = direct.kind === 'hls';
            return {
              priority: 1,
              dedupKey: direct.videoUrl,
              server: {
                id: `srv-${idx}-okru-native`,
                name: 'OK.ru',
                provider: 'OK.ru',
                mode: 'native',
                streamKind: direct.kind,
                streamUrl: isHls
                  ? `/api/hls-proxy?token=${encodeURIComponent(token)}`
                  : `/api/stream?token=${encodeURIComponent(token)}`,
                quality: direct.qualityLabel,
                ...(direct.qualities ? { qualities: direct.qualities } : {}),
                supportsOffline: !isHls,
                supportsChromecast: true,
                verified: true,
              },
            };
          }
        }

        if (lower.includes('mp4upload') || urlLower.includes('mp4upload')) {
          const direct = await extractMp4Upload(p.embedUrl, sourceReferer);
          if (direct) {
            const token = signStreamToken({ url: direct.videoUrl, referer: direct.referer, exp });
            return {
              priority: 3,
              dedupKey: direct.videoUrl,
              server: {
                id: `srv-${idx}-mp4upload-native`,
                name: 'MP4Upload',
                provider: 'MP4Upload',
                mode: 'native',
                streamKind: 'mp4',
                streamUrl: `/api/stream?token=${encodeURIComponent(token)}`,
                quality: '1080p MP4',
                supportsOffline: true,
                supportsChromecast: true,
                verified: true,
              },
            };
          }
        }

        const generic = await extractUqloadOrPacked(p.embedUrl, sourceReferer);
        if (generic) {
          const token = signStreamToken({ url: generic.videoUrl, referer: generic.referer, exp });
          const isHls = generic.kind === 'hls';
          const streamProxyUrl = `/api/stream?token=${encodeURIComponent(token)}`;
          const hlsProxyUrl = `/api/hls-proxy?token=${encodeURIComponent(token)}`;
          return {
            priority: isHls ? 2 : urlLower.includes('uqload') ? 5 : 6,
            dedupKey: generic.videoUrl,
            server: {
              id: `srv-${idx}-${cleanProvider.toLowerCase().replace(/[^a-z0-9]+/g, '')}-native`,
              name: cleanProvider,
              provider: cleanProvider,
              mode: 'native',
              streamKind: generic.kind,
              streamUrl: isHls ? hlsProxyUrl : streamProxyUrl,
              quality: isHls ? 'HD HLS' : 'HD MP4',
              qualities: isHls
                ? [
                    { label: '1080p / Auto', streamKind: 'hls', streamUrl: hlsProxyUrl },
                    { label: '720p HD', streamKind: 'mp4', streamUrl: `${streamProxyUrl}&q=720` },
                    { label: '480p (Fluido)', streamKind: 'mp4', streamUrl: `${streamProxyUrl}&q=480` },
                    { label: '320p (Ultra rápido)', streamKind: 'mp4', streamUrl: `${streamProxyUrl}&q=320` },
                  ]
                : undefined,
              supportsOffline: !isHls,
              supportsChromecast: true,
              verified: true,
            },
          };
        }

        return null;
      })
    ),
    Promise.all(rawDownloadCandidates.map((d) => verifyExternalDownloadLink(d.url, d.provider))),
  ]);

  const seenKeys = new Set<string>();
  let nativeCount = 0;

  const sortedItems = resolvedList
    .filter((item): item is ResolvedInternal => item !== null)
    .sort((a, b) => a.priority - b.priority)
    .filter((item) => {
      if (seenKeys.has(item.dedupKey)) return false;
      seenKeys.add(item.dedupKey);
      return true;
    });

  // Collect best multi-quality presets if primary MP4 lacks native multi-res (so 320p/480p/720p/1080p is always offered)
  const fallbackMultiQualities = sortedItems.find(
    (it) => it.server.qualities && it.server.qualities.length > 1 && it.server.streamKind === 'mp4'
  )?.server.qualities;

  const servers = sortedItems.map((item) => {
    nativeCount++;
    const baseServer = item.server;
    let qualities = baseServer.qualities;
    if ((!qualities || qualities.length <= 1) && baseServer.streamKind === 'mp4') {
      if (fallbackMultiQualities) {
        qualities = fallbackMultiQualities;
      } else {
        qualities = [
          { label: '1080p / Original', streamKind: 'mp4', streamUrl: baseServer.streamUrl },
          { label: '720p HD', streamKind: 'mp4', streamUrl: `${baseServer.streamUrl}&q=720` },
          { label: '480p (Fluido)', streamKind: 'mp4', streamUrl: `${baseServer.streamUrl}&q=480` },
          { label: '320p (Ultra rápido)', streamKind: 'mp4', streamUrl: `${baseServer.streamUrl}&q=320` },
        ];
      }
    }
    return {
      ...baseServer,
      ...(qualities ? { qualities } : {}),
      name: `HD ${nativeCount} (${baseServer.provider})`,
    };
  });

  const downloads: DownloadOption[] = [];
  const seenDlUrls = new Set<string>();

  for (const resItem of verifiedDownloadResults) {
    if (!resItem) continue;
    if (!seenDlUrls.has(resItem.option.url)) {
      seenDlUrls.add(resItem.option.url);
      downloads.push(resItem.option);
    }
  }

  return { servers, downloads };
}

export async function resolveRphoenixDxdEpisode(epSlug: string): Promise<EpisodeStreamResponse | null> {
  // Format: rphx__<base64url-post-url>
  const b64 = epSlug.slice('rphx__'.length);
  let postUrl = '';
  try {
    postUrl = Buffer.from(b64, 'base64url').toString('utf8').trim();
  } catch {
    return null;
  }
  if (!isSafePublicHttpUrl(postUrl) || !postUrl.includes('rphoenixfandub.blogspot.com')) {
    return null;
  }

  try {
    const res = await fetch(postUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const title = $('h3.post-title, h1.post-title, .post-title').first().text().trim() || 'High School DxD';

    const rawPlayers: { provider: string; embedUrl: string }[] = [];
    const seenEmbeds = new Set<string>();
    $('iframe[src]').each((_, el) => {
      let src = ($(el).attr('src') || '').trim();
      if (src.startsWith('//')) src = `https:${src}`;
      if (!src || !isSafePublicHttpUrl(src)) return;
      if (src.includes('vk.com/video_ext.php') || src.includes('vkvideo.ru/video_ext.php')) {
        if (!seenEmbeds.has(src)) {
          seenEmbeds.add(src);
          rawPlayers.push({ provider: 'VK', embedUrl: src });
        }
      }
    });

    const rawDownloadCandidates: { provider: string; url: string }[] = [];
    const seenDl = new Set<string>();
    $('a[href*="mega.nz"], a[href*="mediafire.com"]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (!isSafePublicHttpUrl(href)) return;
      const norm = href.toLowerCase().includes('mega.nz') ? toDownloadMegaUrl(href) : href;
      if (!seenDl.has(norm)) {
        seenDl.add(norm);
        rawDownloadCandidates.push({
          provider: href.toLowerCase().includes('mega.nz') ? 'MEGA' : 'MediaFire',
          url: norm,
        });
      }
    });

    const { servers, downloads } = await extractPlayableServers(
      rawPlayers,
      rawDownloadCandidates,
      'https://rphoenixfandub.blogspot.com/'
    );

    const payload: EpisodeStreamResponse = {
      epSlug,
      title,
      servers,
      downloads,
      checkedAt: new Date().toISOString(),
    };
    const ttlMs = servers.length > 0 ? 20 * 60 * 1000 : 2 * 60 * 1000;
    episodeCache.set(epSlug, { data: payload, expiresAt: Date.now() + ttlMs });
    return payload;
  } catch {
    return null;
  }
}

export async function resolveVerifiedEpisodeServers(epSlug: string): Promise<EpisodeStreamResponse | null> {
  const cached = episodeCache.get(epSlug);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (epSlug.startsWith('rphx__')) {
    return resolveRphoenixDxdEpisode(epSlug);
  }

  let decodedSlug = epSlug;
  try {
    decodedSlug = decodeURIComponent(epSlug);
  } catch {
    // keep raw slug if malformed percent-encoding
  }
  const epUrl = `https://latanime.org/ver/${encodeURI(decodedSlug)}`;
  try {
    const res = await fetch(epUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const title = $('h1, h2').first().text().trim() || epSlug.replace(/-/g, ' ');

    const rawPlayers: { provider: string; embedUrl: string }[] = [];
    $('[data-player]').each((_, el) => {
      const b64 = $(el).attr('data-player') || '';
      const provider = $(el).text().trim() || 'Servidor';
      try {
        const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
        if (decoded && isSafePublicHttpUrl(decoded)) {
          rawPlayers.push({ provider, embedUrl: decoded });
        }
      } catch {
        // skip invalid base64
      }
    });

    const rawDownloadCandidates: { provider: string; url: string }[] = [];
    const seenRawDlUrls = new Set<string>();

    // Collect MEGA from [data-player] (strictly for downloads, never video player)
    rawPlayers.forEach((p) => {
      const lower = p.provider.toLowerCase();
      if (lower.includes('mega') || p.embedUrl.toLowerCase().includes('mega.nz')) {
        const canonical = toDownloadMegaUrl(p.embedUrl);
        if (!seenRawDlUrls.has(canonical)) {
          seenRawDlUrls.add(canonical);
          rawDownloadCandidates.push({ provider: 'MEGA', url: canonical });
        }
      }
    });

    // Collect direct download anchors (MEGA, MediaFire, 1fichier, Gofile, etc.) from episode page
    $('a.direct-link[href]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      const label = $(el).text().trim() || 'Descarga';
      if (!href || !isSafePublicHttpUrl(href)) return;
      const normalized = href.toLowerCase().includes('mega.nz') ? toDownloadMegaUrl(href) : href;
      if (!seenRawDlUrls.has(normalized)) {
        seenRawDlUrls.add(normalized);
        rawDownloadCandidates.push({ provider: label, url: normalized });
      }
    });

    const { servers, downloads } = await extractPlayableServers(
      rawPlayers,
      rawDownloadCandidates,
      'https://latanime.org/'
    );

    const payload: EpisodeStreamResponse = {
      epSlug,
      title,
      servers,
      downloads,
      checkedAt: new Date().toISOString(),
    };

    const ttlMs = servers.length > 0 ? 20 * 60 * 1000 : 2 * 60 * 1000;
    episodeCache.set(epSlug, { data: payload, expiresAt: Date.now() + ttlMs });
    return payload;
  } catch (err) {
    console.error(`[streamResolver] Error resolving ${epSlug}:`, err);
    return null;
  }
}

async function resolveDoramaReproductorUrl(b64: string, referer: string): Promise<string | null> {
  try {
    const plain = Buffer.from(b64, 'base64').toString('utf8').trim();
    if (plain && isSafePublicHttpUrl(plain)) {
      return plain;
    }
  } catch {
    // not plain base64 URL
  }

  try {
    const res = await fetch(`https://www.doramasyt.com/reproductor?video=${encodeURIComponent(b64)}`, {
      headers: { 'User-Agent': UA, Referer: referer, Accept: 'text/html' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const iframeSrc = ($('iframe').first().attr('src') || '').trim();
    if (iframeSrc && isSafePublicHttpUrl(iframeSrc)) return iframeSrc;

    const match = html.match(/https?:\/\/[^"'\s<>]+\/(?:e|embed|d|v|videoembed|stream)[^"'\s<>]*/i);
    if (match?.[0] && isSafePublicHttpUrl(match[0])) return match[0];
    return null;
  } catch {
    return null;
  }
}

async function resolveSerieskaoDoramaEpisode(epSlug: string): Promise<EpisodeStreamResponse | null> {
  // Format: sk__serie__<slug>__t<S>__c<E> OR sk__pelicula__<slug>
  const serieMatch = epSlug.match(/^sk__serie__([a-zA-Z0-9_-]+)__t(\d+)__c(\d+)$/);
  const movieMatch = epSlug.match(/^sk__pelicula__([a-zA-Z0-9_-]+)$/);
  const epUrl = serieMatch
    ? `https://serieskao.top/serie/${serieMatch[1]}/temporada/${serieMatch[2]}/capitulo/${serieMatch[3]}`
    : movieMatch
      ? `https://serieskao.top/pelicula/${movieMatch[1]}`
      : null;
  if (!epUrl) return null;

  try {
    const res = await fetch(epUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const title = $('h1, h2').first().text().trim() || epSlug.replace(/sk__(serie|pelicula)__|__/g, ' ');

    const vidPath =
      html.match(/https?:\/\/[^"'\s]+vidurl\/[^"'\s]+/i)?.[0] ||
      html.match(/\/vidurl\/[^"'\s]+/i)?.[0];
    if (!vidPath) return null;

    const vidUrl = vidPath.startsWith('http') ? vidPath : `https://serieskao.top${vidPath}`;
    const vRes = await fetch(vidUrl, {
      headers: { 'User-Agent': UA, Referer: epUrl, Accept: 'text/html' },
      signal: AbortSignal.timeout(9000),
    });
    if (!vRes.ok) return null;
    const vHtml = await vRes.text();

    const ch = vHtml.match(/LINK_CHALLENGE\s*=\s*'([^']+)'/)?.[1];
    const salt = vHtml.match(/LINK_SALT\s*=\s*'([^']+)'/)?.[1];
    const dlRaw = vHtml.match(/let\s+dataLink\s*=\s*(\[[\s\S]*?\]);/)?.[1];
    if (!ch || !salt || !dlRaw) return null;

    const dataLinks = JSON.parse(dlRaw) as {
      video_language?: string;
      sortedEmbeds?: { servername?: string; link?: string | { link?: string } }[];
      downloadEmbeds?: { servername?: string; link?: string | { link?: string } }[];
    }[];

    const aesKey = crypto.createHash('sha256').update(ch + salt).digest();
    const decryptAes = (enc: string): string | null => {
      try {
        const raw = Buffer.from(enc, 'base64');
        if (raw.length <= 16) return null;
        const dec = crypto.createDecipheriv('aes-256-cbc', aesKey, raw.subarray(0, 16));
        return Buffer.concat([dec.update(raw.subarray(16)), dec.final()])
          .toString('utf8')
          .replace(/`/g, '')
          .trim();
      } catch {
        return null;
      }
    };

    const latGroup = dataLinks.find((d) => /^lat/i.test(d.video_language || ''));
    if (!latGroup) return null;

    const rawPlayers: { provider: string; embedUrl: string }[] = [];
    for (const emb of latGroup.sortedEmbeds || []) {
      const encLink = typeof emb.link === 'string' ? emb.link : emb.link?.link;
      if (!encLink) continue;
      const plain = decryptAes(encLink);
      if (plain && isSafePublicHttpUrl(plain)) {
        rawPlayers.push({ provider: emb.servername || 'Servidor', embedUrl: plain });
      }
    }

    const rawDownloads: { provider: string; url: string }[] = [];
    for (const dl of latGroup.downloadEmbeds || []) {
      const encLink = typeof dl.link === 'string' ? dl.link : dl.link?.link;
      if (!encLink) continue;
      const plain = decryptAes(encLink);
      if (plain && isSafePublicHttpUrl(plain)) {
        rawDownloads.push({ provider: dl.servername || 'Descarga', url: plain });
      }
    }

    const { servers, downloads } = await extractPlayableServers(
      rawPlayers,
      rawDownloads,
      'https://serieskao.top/'
    );

    const payload: EpisodeStreamResponse = {
      epSlug,
      title,
      servers,
      downloads,
      checkedAt: new Date().toISOString(),
    };
    const ttlMs = servers.length > 0 ? 20 * 60 * 1000 : 2 * 60 * 1000;
    doramaEpisodeCache.set(epSlug, { data: payload, expiresAt: Date.now() + ttlMs });
    return payload;
  } catch (err) {
    console.error(`[streamResolver] Error resolving serieskao dorama ${epSlug}:`, err);
    return null;
  }
}

export async function resolveVerifiedDoramaServers(epSlug: string): Promise<EpisodeStreamResponse | null> {
  const cached = doramaEpisodeCache.get(epSlug);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (epSlug.startsWith('sk__')) {
    return resolveSerieskaoDoramaEpisode(epSlug);
  }

  let decodedSlug = epSlug;
  try {
    decodedSlug = decodeURIComponent(epSlug);
  } catch {
    // keep raw slug
  }

  const epUrl = `https://www.doramasyt.com/ver/${encodeURI(decodedSlug)}`;
  try {
    const res = await fetch(epUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);
    const title = $('h1, h2').first().text().trim() || epSlug.replace(/-/g, ' ');

    const tokens: { provider: string; b64: string }[] = [];
    $('[data-player]').each((_, el) => {
      const b64 = ($(el).attr('data-player') || '').trim();
      const provider = $(el).text().trim() || 'Servidor';
      if (b64) {
        const lower = provider.toLowerCase();
        // Skip known non-extractable captcha/cloudflare hosts before decrypting unless mega (needed for download)
        if (
          !lower.includes('voe') &&
          !lower.includes('lulu') &&
          !lower.includes('filemoon') &&
          !lower.includes('byse') &&
          !lower.includes('savefiles') &&
          !lower.includes('dsvplay')
        ) {
          tokens.push({ provider, b64 });
        }
      }
    });

    const decodedPlayers = await Promise.all(
      tokens.map(async (t) => {
        const embedUrl = await resolveDoramaReproductorUrl(t.b64, epUrl);
        if (!embedUrl || !isSafePublicHttpUrl(embedUrl)) return null;
        return { provider: t.provider, embedUrl };
      })
    );

    const rawPlayers = decodedPlayers.filter(
      (p): p is { provider: string; embedUrl: string } => p !== null
    );

    const rawDownloadCandidates: { provider: string; url: string }[] = [];
    const seenRawDlUrls = new Set<string>();

    rawPlayers.forEach((p) => {
      const lower = p.provider.toLowerCase();
      if (lower.includes('mega') || p.embedUrl.toLowerCase().includes('mega.nz')) {
        const canonical = toDownloadMegaUrl(p.embedUrl);
        if (!seenRawDlUrls.has(canonical)) {
          seenRawDlUrls.add(canonical);
          rawDownloadCandidates.push({ provider: 'MEGA', url: canonical });
        }
      }
    });

    $('a.direct-link[href], a[href*="mega.nz"], a[href*="mediafire.com"], a[href*="1fichier.com"], a[href*="gofile.io"], a[href*="pixeldrain.com"]').each(
      (_, el) => {
        const href = ($(el).attr('href') || '').trim();
        const label = $(el).text().trim() || 'Descarga';
        if (!href || !isSafePublicHttpUrl(href)) return;
        const normalized = href.toLowerCase().includes('mega.nz') ? toDownloadMegaUrl(href) : href;
        if (!seenRawDlUrls.has(normalized)) {
          seenRawDlUrls.add(normalized);
          rawDownloadCandidates.push({ provider: label, url: normalized });
        }
      }
    );

    const { servers, downloads } = await extractPlayableServers(
      rawPlayers,
      rawDownloadCandidates,
      'https://www.doramasyt.com/'
    );

    const payload: EpisodeStreamResponse = {
      epSlug,
      title,
      servers,
      downloads,
      checkedAt: new Date().toISOString(),
    };

    const ttlMs = servers.length > 0 ? 20 * 60 * 1000 : 2 * 60 * 1000;
    doramaEpisodeCache.set(epSlug, { data: payload, expiresAt: Date.now() + ttlMs });
    return payload;
  } catch (err) {
    console.error(`[streamResolver] Error resolving dorama ${epSlug}:`, err);
    return null;
  }
}
