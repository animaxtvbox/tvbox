import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  fetchAndCacheAnimeDetail,
  fetchLatinoCatalogPage,
  LATINO_GENRES,
  runLatinoSync,
  searchRemoteLatino,
  startAutoSyncScheduler,
  subscribeUpdates,
} from './server/animeSync.ts';
import {
  getNewsArticleFull,
  getNewsSnapshot,
  startNewsScheduler,
  subscribeNewsUpdates,
  syncAllNews,
} from './server/newsSync.ts';
import { getVerifiedRadioStations, startRadioMonitor } from './server/radioStations.ts';
import {
  isPrivateOrReservedIp,
  isSafePublicHttpUrl,
  sanitizeSlug,
  signStreamToken,
  verifyStreamToken,
} from './server/security.ts';
import {
  DORAMA_GENRES,
  fetchAndCacheDoramaDetail,
  getDoramaCatalogList,
  getLastDoramasSyncAt,
  runDoramasSync,
  searchRemoteDoramasLatino,
  startDoramasAutoSync,
  verifyPendingDoramas,
} from './server/doramasSync.ts';
import { addComment, getCatalogList, getComments, getLastSyncAt, getUpdates, upsertAnimeSummary } from './server/store.ts';
import { resolveVerifiedDoramaServers, resolveVerifiedEpisodeServers } from './server/streamResolver.ts';
import {
  getAnimaxTvProgram,
  getCustomTvSchedule,
  recordProgramDuration,
  resetChannelTimeline,
  saveCustomTvSchedule,
  startAnimaxChannelWarmup,
} from './server/animaxTvChannel.ts';
import { getVerifiedTvChannels, startTvChannelMonitor } from './server/tvChannels.ts';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function assertPublicDns(rawUrl: string): Promise<boolean> {
  if (!isSafePublicHttpUrl(rawUrl)) return false;
  try {
    const { hostname } = new URL(rawUrl);
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length) return false;
    return records.every((rec) => !isPrivateOrReservedIp(rec.address));
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Start background Latino anime sync, doramas sync, TV channel monitor, radio monitor, and news aggregator
  startAutoSyncScheduler();
  startDoramasAutoSync();
  startTvChannelMonitor();
  startAnimaxChannelWarmup();
  startRadioMonitor();
  startNewsScheduler();

  // Catalog with advanced search + genre/year/format filtering + remote fallback
  app.get('/api/animes', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const genero = String(req.query.genero || '').trim();
      const anio = String(req.query.anio || '').trim();
      const formato = String(req.query.formato || '').trim();
      const sort = String(req.query.sort || 'recent').trim();
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(60, Math.max(6, Number(req.query.limit || 24)));

      // If filtering by specific genre/year or searching remotely, fetch matching Latino page to guarantee completeness
      if (q.length >= 2) {
        const localMatches = getCatalogList().filter(
          (a) =>
            a.title.toLowerCase().includes(q.toLowerCase()) ||
            (a.synopsis || '').toLowerCase().includes(q.toLowerCase())
        );
        if (localMatches.length < 8) {
          await searchRemoteLatino(q);
        }
      }

      if (genero || anio) {
        const generoParam = genero || 'false';
        const fechaParam = anio || 'false';
        const existingMatches = getCatalogList().filter((a) => {
          const gMatch =
            !genero ||
            a.genres.some(
              (g) =>
                g.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') ===
                (LATINO_GENRES.find((lg) => lg.slug === genero)?.label || genero)
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
            );
          const yMatch = !anio || a.year === anio;
          return gMatch && yMatch;
        });
        if (existingMatches.length < 12) {
          const remoteItems = await fetchLatinoCatalogPage({
            categoria: formato === 'Película Latino' ? 'Película Latino' : 'latino',
            genero: generoParam,
            fecha: fechaParam,
            page: 1,
          });
          for (const item of remoteItems) {
            upsertAnimeSummary(item);
          }
        }
      }

      let items = getCatalogList();

      if (q) {
        const ql = q.toLowerCase();
        items = items.filter(
          (a) =>
            a.title.toLowerCase().includes(ql) ||
            (a.synopsis || '').toLowerCase().includes(ql) ||
            a.genres.some((g) => g.toLowerCase().includes(ql))
        );
      }

      if (genero) {
        const targetLabel = (LATINO_GENRES.find((g) => g.slug === genero)?.label || genero)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        items = items.filter((a) =>
          a.genres.some(
            (g) =>
              g
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '') === targetLabel
          )
        );
      }

      if (anio) {
        items = items.filter((a) => a.year === anio);
      }

      if (formato && formato !== 'Todos') {
        items = items.filter((a) => a.format === formato);
      }

      if (sort === 'alpha') {
        items.sort((a, b) => a.title.localeCompare(b.title, 'es'));
      } else if (sort === 'year') {
        items.sort((a, b) => Number(b.year) - Number(a.year) || a.title.localeCompare(b.title, 'es'));
      } else {
        items.sort(
          (a, b) =>
            Number(b.year) - Number(a.year) ||
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      }

      const allCatalog = getCatalogList();
      const yearSet = new Set<string>();
      for (const a of allCatalog) {
        if (/^\d{4}$/.test(a.year)) yearSet.add(a.year);
      }
      for (let y = new Date().getFullYear(); y >= 1985; y--) {
        yearSet.add(String(y));
      }
      const availableYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));

      const total = items.length;
      const start = (page - 1) * limit;
      const paged = items.slice(start, start + limit);

      res.json({
        items: paged,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        catalogTotal: allCatalog.length,
        genres: LATINO_GENRES,
        years: availableYears,
        lastSyncAt: getLastSyncAt(),
      });
    } catch (err) {
      console.error('[api/animes] Error:', err);
      res.status(500).json({ error: 'No se pudo cargar el catálogo en español latino' });
    }
  });

  // Varied featured series with synopses for the Netflix-style hero carousel
  app.get('/api/featured', (_req, res) => {
    const all = getCatalogList().filter(
      (a) => a.poster && a.synopsis && a.synopsis.trim().length >= 60
    );
    const picked: typeof all = [];
    const seenGenres = new Set<string>();
    const seenSlugs = new Set<string>();

    // First pass: pick varied genres across recent/popular series
    for (const item of all) {
      if (picked.length >= 24) break;
      const primaryGenre = (item.genres && item.genres[0]) || 'General';
      if (!seenGenres.has(primaryGenre)) {
        seenGenres.add(primaryGenre);
        seenSlugs.add(item.slug);
        picked.push(item);
      }
    }
    // Second pass: fill up to 24 items with diverse years/series
    for (const item of all) {
      if (picked.length >= 24) break;
      if (!seenSlugs.has(item.slug)) {
        seenSlugs.add(item.slug);
        picked.push(item);
      }
    }
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json({ items: picked });
  });

  // Anime detail + episode list
  app.get('/api/anime/:slug', async (req, res) => {
    const slug = sanitizeSlug(req.params.slug || '');
    if (!slug) {
      res.status(400).json({ error: 'Slug inválido' });
      return;
    }
    const detail = await fetchAndCacheAnimeDetail(slug, req.query.refresh === '1');
    if (!detail) {
      res.status(404).json({ error: 'Serie no encontrada' });
      return;
    }
    res.json(detail);
  });

  // Verified servers for episode
  app.get('/api/episode/:epSlug', async (req, res) => {
    const epSlug = sanitizeSlug(req.params.epSlug || '');
    if (!epSlug) {
      res.status(400).json({ error: 'Episodio inválido' });
      return;
    }
    const result = await resolveVerifiedEpisodeServers(epSlug);
    if (!result) {
      res.status(404).json({ error: 'No se encontraron servidores disponibles' });
      return;
    }
    res.json(result);
  });

  // Doramas Latino catalog, search, details, verified streams, and sync
  app.get('/api/doramas', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const origen = String(req.query.origen || '').trim();
      const genero = String(req.query.genero || '').trim();
      const anio = String(req.query.anio || '').trim();
      const formato = String(req.query.formato || '').trim();
      const sort = String(req.query.sort || 'recent').trim();
      const page = Math.max(1, Number(req.query.page || 1));
      const limit = Math.min(60, Math.max(6, Number(req.query.limit || 24)));

      if (getDoramaCatalogList().length === 0) {
        await runDoramasSync();
      }

      if (q.length >= 2) {
        const localMatches = getDoramaCatalogList().filter(
          (d) =>
            d.title.toLowerCase().includes(q.toLowerCase()) ||
            (d.synopsis || '').toLowerCase().includes(q.toLowerCase())
        );
        if (localMatches.length < 6) {
          await searchRemoteDoramasLatino(q);
        }
      }

      const allCatalog = getDoramaCatalogList();
      let items = [...allCatalog];

      if (q) {
        const ql = q.toLowerCase();
        items = items.filter(
          (d) =>
            d.title.toLowerCase().includes(ql) ||
            (d.synopsis || '').toLowerCase().includes(ql) ||
            d.origin.toLowerCase().includes(ql) ||
            d.genres.some((g) => g.toLowerCase().includes(ql))
        );
      }

      if (origen && origen !== 'Todos') {
        items = items.filter((d) => d.origin === origen);
      }

      if (genero) {
        const targetLabel = (DORAMA_GENRES.find((g) => g.slug === genero)?.label || genero)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        items = items.filter((d) =>
          d.genres.some(
            (g) =>
              g
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '') === targetLabel
          )
        );
      }

      if (anio) {
        items = items.filter((d) => d.year === anio);
      }

      if (formato && formato !== 'Todos') {
        items = items.filter((d) => d.format === formato);
      }

      if (sort === 'alpha') {
        items.sort((a, b) => a.title.localeCompare(b.title, 'es'));
      } else if (sort === 'year') {
        items.sort((a, b) => Number(b.year) - Number(a.year) || a.title.localeCompare(b.title, 'es'));
      } else {
        items.sort(
          (a, b) =>
            Number(b.year) - Number(a.year) ||
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      }

      const originCounts: Record<string, number> = {
        Todos: allCatalog.length,
        'Corea (K-Drama)': 0,
        'China (C-Drama)': 0,
        'Japón (J-Drama)': 0,
        'Película Latino': 0,
        'Asia & Otros': 0,
      };
      const yearSet = new Set<string>();
      for (const d of allCatalog) {
        originCounts[d.origin] = (originCounts[d.origin] || 0) + 1;
        if (/^\d{4}$/.test(d.year)) yearSet.add(d.year);
      }
      const availableYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));

      const total = items.length;
      const start = (page - 1) * limit;
      const paged = items.slice(start, start + limit);

      res.json({
        items: paged,
        total,
        page,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        catalogTotal: allCatalog.length,
        originCounts,
        genres: DORAMA_GENRES,
        years: availableYears,
        lastSyncAt: getLastDoramasSyncAt(),
      });
    } catch (err) {
      console.error('[api/doramas] Error:', err);
      res.status(500).json({ error: 'No se pudo cargar el catálogo de doramas en español latino' });
    }
  });

  app.get('/api/dorama/:slug', async (req, res) => {
    const slug = sanitizeSlug(req.params.slug || '');
    if (!slug) {
      res.status(400).json({ error: 'Slug inválido' });
      return;
    }
    const detail = await fetchAndCacheDoramaDetail(slug, req.query.refresh === '1');
    if (!detail) {
      res.status(404).json({ error: 'Dorama no encontrado' });
      return;
    }
    res.json(detail);
  });

  app.get('/api/dorama-episode/:epSlug', async (req, res) => {
    const epSlug = sanitizeSlug(req.params.epSlug || '');
    if (!epSlug) {
      res.status(400).json({ error: 'Episodio inválido' });
      return;
    }
    const result = await resolveVerifiedDoramaServers(epSlug);
    if (!result) {
      res.status(404).json({ error: 'No se encontraron servidores disponibles' });
      return;
    }
    res.json(result);
  });

  app.post('/api/doramas/sync', async (_req, res) => {
    try {
      const summary = await runDoramasSync();
      verifyPendingDoramas(600).catch(() => {});
      res.json({ ...summary, lastSyncAt: getLastDoramasSyncAt() });
    } catch {
      res.status(500).json({ error: 'Error al sincronizar los doramas en español latino' });
    }
  });

  // Cache resolved CDN redirect targets (e.g. archive.org -> iaXXXX.us.archive.org) so range chunks skip 302 round-trips
  const resolvedStreamUrlCache = new Map<string, { finalUrl: string; expiresAt: number }>();

  // Signed MP4 streaming proxy (supports seeking + Chromecast CORS + Offline cache download)
  app.use('/api/stream', async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    const token = String(req.query.token || '');
    const payload = verifyStreamToken(token);
    if (!payload) {
      res.status(403).json({ error: 'Token de transmisión inválido o expirado' });
      return;
    }

    const cachedRedirect = resolvedStreamUrlCache.get(payload.url);
    const targetUrl =
      cachedRedirect && cachedRedirect.expiresAt > Date.now() ? cachedRedirect.finalUrl : payload.url;

    const safeDns = await assertPublicDns(targetUrl);
    if (!safeDns) {
      res.status(403).json({ error: 'Destino no permitido' });
      return;
    }

    const controller = new AbortController();
    let nodeStream: Readable | null = null;
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
        nodeStream?.destroy();
      }
    });

    try {
      const isFullDownload =
        req.query.download === '1' || req.headers['x-offline-download'] === '1';

      const reqQuality = Number(req.query.q || 0);
      if (!isFullDownload && req.method === 'GET' && [320, 480, 720, 1080].includes(reqQuality)) {
        const seekSec = Math.max(0, Math.floor(Number(req.query.t || 0)));
        const headerLines = [`User-Agent: ${UA}`];
        if (payload.referer) headerLines.push(`Referer: ${payload.referer}`);

        const ffArgs: string[] = [
          '-v', 'error',
          '-reconnect', '1',
          '-reconnect_streamed', '1',
          '-reconnect_delay_max', '3',
          '-headers', `${headerLines.join('\r\n')}\r\n`,
        ];
        if (seekSec > 0) {
          ffArgs.push('-ss', String(seekSec));
        }
        ffArgs.push(
          '-i', targetUrl,
          '-vf', `scale=-2:'min(ih,${reqQuality})'`,
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-tune', 'zerolatency',
          '-crf', reqQuality <= 360 ? '28' : reqQuality <= 480 ? '26' : reqQuality <= 720 ? '24' : '22',
          '-c:a', 'aac',
          '-b:a', reqQuality <= 360 ? '64k' : '96k',
          '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
          '-f', 'mp4',
          'pipe:1'
        );

        const ff = spawn('ffmpeg', ffArgs);
        let killed = false;
        const stopFf = () => {
          if (!killed) {
            killed = true;
            try { ff.kill('SIGKILL'); } catch {}
          }
        };
        res.on('close', stopFf);
        ff.on('error', () => {
          stopFf();
          if (!res.headersSent) res.status(502).end();
          else if (!res.writableEnded) res.end();
        });

        res.status(200);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'no-store');
        ff.stdout.pipe(res);
        return;
      }

      const MAX_STREAM_CHUNK = 2048 * 1024;
      const headers: Record<string, string> = {
        'User-Agent': UA,
        'Accept-Encoding': 'identity',
      };
      if (payload.referer) headers.Referer = payload.referer;

      if (!isFullDownload && req.method === 'GET') {
        const rawRange = String(req.headers.range || '');
        const openMatch = rawRange.match(/^bytes=(\d+)-$/i);
        const boundedMatch = rawRange.match(/^bytes=(\d+)-(\d+)$/i);
        if (openMatch) {
          const start = Number(openMatch[1]);
          headers.Range = `bytes=${start}-${start + MAX_STREAM_CHUNK - 1}`;
        } else if (boundedMatch) {
          const start = Number(boundedMatch[1]);
          const end = Number(boundedMatch[2]);
          const cappedEnd = Math.min(end, start + MAX_STREAM_CHUNK - 1);
          headers.Range = `bytes=${start}-${cappedEnd}`;
        } else {
          headers.Range = `bytes=0-${MAX_STREAM_CHUNK - 1}`;
        }
      } else if (req.headers.range) {
        headers.Range = String(req.headers.range);
      }

      const upstream = await fetch(targetUrl, {
        method: req.method,
        headers,
        signal: controller.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        resolvedStreamUrlCache.delete(payload.url);
        res.status(502).json({ error: 'El servidor de video no respondió correctamente' });
        return;
      }

      if (upstream.url && upstream.url !== payload.url && isSafePublicHttpUrl(upstream.url)) {
        resolvedStreamUrlCache.set(payload.url, {
          finalUrl: upstream.url,
          expiresAt: Date.now() + 25 * 60 * 1000,
        });
      }

      const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
      const normalizedCt =
        !rawCt || rawCt.includes('octet-stream') ? 'video/mp4' : upstream.headers.get('content-type')!;

      res.status(upstream.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', isFullDownload ? 'no-store' : 'private, max-age=900');
      res.setHeader('Content-Type', normalizedCt);
      if (req.query.download === '1') {
        const rawName = String(req.query.name || 'animax-latino-episodio');
        const safeName = rawName.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || 'animax-latino-episodio';
        const finalName = safeName.endsWith('.mp4') ? safeName : `${safeName}.mp4`;
        res.setHeader('Content-Disposition', `attachment; filename="${finalName}"`);
      }

      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (req.method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }

      nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      if ((err as Error).name !== 'AbortError' && !res.headersSent) {
        res.status(502).json({ error: 'Error transmitiendo el video' });
      }
    }
  });

  // Verified live anime TV channels
  app.get('/api/tv-channels', async (req, res) => {
    try {
      const channels = await getVerifiedTvChannels(req.query.refresh === '1');
      res.json({ channels, checkedAt: new Date().toISOString() });
    } catch {
      res.status(500).json({ error: 'No se pudieron verificar los canales de TV' });
    }
  });

  // Built-in 24/7 continuous channels (Animax Latino, Disney XD, Animax Openings, Animax K-POP and J-POP!)
  app.get('/api/animax-tv/now', async (req, res) => {
    try {
      const channelId = String(req.query.channel || 'animax-latino-principal').trim();
      const cursorParam = req.query.cursor !== undefined ? Number(req.query.cursor) : undefined;
      const program = await getAnimaxTvProgram(
        channelId,
        cursorParam !== undefined && Number.isFinite(cursorParam) ? cursorParam : undefined
      );
      if (!program) {
        res.status(404).json({ error: 'Programación continua no disponible temporalmente' });
        return;
      }
      res.json(program);
    } catch {
      res.status(500).json({ error: 'Error cargando programación continua' });
    }
  });

  app.post('/api/animax-tv/duration', (req, res) => {
    const body = req.body as { epSlug?: unknown; durationSeconds?: unknown };
    const epSlug = sanitizeSlug(String(body?.epSlug || ''));
    const sec = Number(body?.durationSeconds || 0);
    if (epSlug && Number.isFinite(sec) && sec >= 10 && sec <= 4 * 3600) {
      recordProgramDuration(epSlug, sec);
    }
    res.json({ ok: true });
  });

  app.post('/api/animax-tv/timeline', (req, res) => {
    const body = req.body as { channelId?: unknown; action?: unknown };
    const channelId = sanitizeSlug(String(body?.channelId || 'animax-latino-principal'));
    const action = body?.action === 'clear' ? 'clear' : 'reset';
    if (!channelId) {
      res.status(400).json({ error: 'Canal inválido' });
      return;
    }
    res.json(resetChannelTimeline(channelId, action));
  });

  app.get('/api/animax-tv/custom-schedule', (_req, res) => {
    res.json({ episodes: getCustomTvSchedule() });
  });

  app.post('/api/animax-tv/custom-schedule', (req, res) => {
    const body = req.body as { episodes?: unknown };
    if (!Array.isArray(body?.episodes)) {
      res.status(400).json({ error: 'Lista de episodios inválida' });
      return;
    }
    const saved = saveCustomTvSchedule(body.episodes);
    res.json({ episodes: saved });
  });

  // Verified worldwide anime radios
  app.get('/api/radios', async (req, res) => {
    try {
      const stations = await getVerifiedRadioStations(req.query.refresh === '1');
      res.json({ stations, checkedAt: new Date().toISOString() });
    } catch {
      res.status(500).json({ error: 'No se pudieron verificar las radios de anime' });
    }
  });

  // SSRF-safe live anime radio audio stream proxy
  app.get('/api/radio-proxy', async (req, res) => {
    const rawUrl = String(req.query.url || '');
    const allowed = await assertPublicDns(rawUrl);
    if (!allowed) {
      res.status(403).json({ error: 'URL de radio no válida' });
      return;
    }

    const controller = new AbortController();
    let nodeStream: Readable | null = null;
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
        nodeStream?.destroy();
      }
    });

    try {
      const upstream = await fetch(rawUrl, {
        headers: { 'User-Agent': UA, Accept: 'audio/*,*/*' },
        signal: controller.signal,
      });

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).end();
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');

      nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).end();
    }
  });

  // SSRF-safe HLS playlist & segment proxy (supports signed Referer tokens + TV channels)
  app.get('/api/hls-proxy', async (req, res) => {
    const rawToken = String(req.query.token || '');
    let targetUrl = '';
    let referer: string | undefined;

    if (rawToken) {
      const payload = verifyStreamToken(rawToken);
      if (!payload) {
        res.status(403).json({ error: 'Token HLS inválido o expirado' });
        return;
      }
      targetUrl = payload.url;
      referer = payload.referer;
    } else {
      targetUrl = String(req.query.url || '');
    }

    const allowed = await assertPublicDns(targetUrl);
    if (!allowed) {
      res.status(403).json({ error: 'URL de transmisión no válida' });
      return;
    }

    const controller = new AbortController();
    let nodeStream: Readable | null = null;
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
        nodeStream?.destroy();
      }
    });

    try {
      const headers: Record<string, string> = { 'User-Agent': UA };
      if (referer) headers.Referer = referer;
      if (req.headers.range) headers.Range = String(req.headers.range);

      const upstream = await fetch(targetUrl, {
        headers,
        signal: controller.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).end();
        return;
      }

      const finalUrl = upstream.url || targetUrl;
      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const isPlaylist =
        finalUrl.includes('.m3u8') ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegurl');

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

      if (isPlaylist) {
        const text = await upstream.text();
        const exp = Date.now() + 2 * 60 * 60 * 1000;
        const makeProxyRef = (absUrl: string) => {
          if (referer) {
            const subToken = signStreamToken({ url: absUrl, referer, exp });
            return `/api/hls-proxy?token=${encodeURIComponent(subToken)}`;
          }
          return `/api/hls-proxy?url=${encodeURIComponent(absUrl)}`;
        };

        const rewritten = text
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_, uri) => {
                try {
                  const abs = new URL(uri, finalUrl).toString();
                  return `URI="${makeProxyRef(abs)}"`;
                } catch {
                  return `URI="${uri}"`;
                }
              });
            }
            try {
              const abs = new URL(trimmed, finalUrl).toString();
              return makeProxyRef(abs);
            } catch {
              return line;
            }
          })
          .join('\n');

        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        res.setHeader('Cache-Control', 'no-store');
        res.send(rewritten);
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp2t');
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (!upstream.body) {
        res.end();
        return;
      }
      nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).end();
    }
  });

  // Bounded LRU cache for poster/logo thumbnails to keep TV Box grid navigation instant
  const imgCache = new Map<string, { buf: Buffer; ct: string; expiresAt: number }>();
  const IMG_CACHE_MAX_ENTRIES = 150;
  const IMG_CACHE_MAX_BYTES = 350 * 1024;

  // SSRF-safe & MIME-verified poster/logo/news image proxy
  app.get('/api/img', async (req, res) => {
    const rawUrl = String(req.query.url || '');
    const cached = imgCache.get(rawUrl);
    if (cached && cached.expiresAt > Date.now()) {
      // Refresh LRU insertion order
      imgCache.delete(rawUrl);
      imgCache.set(rawUrl, cached);
      res.setHeader('Content-Type', cached.ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buf);
      return;
    }

    const allowed = await assertPublicDns(rawUrl);
    if (!allowed) {
      res.status(403).end();
      return;
    }
    try {
      const upstream = await fetch(rawUrl, {
        headers: { 'User-Agent': UA, Accept: 'image/*,*/*' },
        signal: AbortSignal.timeout(7000),
      });
      if (!upstream.ok || !upstream.body) {
        res.status(404).end();
        return;
      }
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
        res.status(403).end();
        return;
      }
      const finalCt = upstream.headers.get('content-type') || 'image/webp';
      res.setHeader('Content-Type', finalCt);
      res.setHeader('Cache-Control', 'public, max-age=86400');

      const len = Number(upstream.headers.get('content-length') || 0);
      if (len > 0 && len <= IMG_CACHE_MAX_BYTES) {
        const arr = await upstream.arrayBuffer();
        const buf = Buffer.from(arr);
        if (buf.length <= IMG_CACHE_MAX_BYTES) {
          if (imgCache.size >= IMG_CACHE_MAX_ENTRIES) {
            const oldestKey = imgCache.keys().next().value;
            if (oldestKey) imgCache.delete(oldestKey);
          }
          imgCache.set(rawUrl, { buf, ct: finalCt, expiresAt: Date.now() + 15 * 60 * 1000 });
        }
        res.send(buf);
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => res.end());
      nodeStream.pipe(res);
    } catch {
      res.status(404).end();
    }
  });

  // Episode comments endpoints
  app.get('/api/comments/:epSlug', (req, res) => {
    const epSlug = sanitizeSlug(req.params.epSlug || '');
    if (!epSlug) {
      res.status(400).json({ error: 'Episodio inválido' });
      return;
    }
    res.json({ comments: getComments(epSlug) });
  });

  app.post('/api/comments/:epSlug', (req, res) => {
    const epSlug = sanitizeSlug(req.params.epSlug || '');
    if (!epSlug) {
      res.status(400).json({ error: 'Episodio inválido' });
      return;
    }
    const body = req.body as { author?: unknown; text?: unknown; isSpoiler?: unknown };
    const author = String(body.author || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
    const text = String(body.text || '').trim().slice(0, 600);
    const isSpoiler = Boolean(body.isSpoiler);

    if (author.length < 2 || text.length < 2) {
      res.status(400).json({ error: 'Escribe tu nombre y un comentario válido (mínimo 2 caracteres).' });
      return;
    }

    const palette = ['#e11d48', '#d97706', '#059669', '#0284c7', '#7c3aed'];
    const avatarColor = palette[author.length % palette.length];
    const updated = addComment({
      id: crypto.randomUUID(),
      epSlug,
      author,
      avatarColor,
      text,
      isSpoiler,
      createdAt: new Date().toISOString(),
    });

    res.status(201).json({ comments: updated });
  });

  // Updates feed + manual sync trigger
  app.get('/api/updates', (_req, res) => {
    res.json({
      updates: getUpdates(),
      lastSyncAt: getLastSyncAt(),
      catalogTotal: getCatalogList().length,
    });
  });

  app.post('/api/sync', async (_req, res) => {
    try {
      const summary = await runLatinoSync({ pages: 3, notifyNew: true });
      res.json({ ...summary, lastSyncAt: getLastSyncAt() });
    } catch {
      res.status(500).json({ error: 'Error al sincronizar el catálogo' });
    }
  });

  // Auto-updating Anime & Videojuegos news feeds + full in-app article endpoint
  app.get('/api/news', (_req, res) => {
    res.json(getNewsSnapshot());
  });

  app.get('/api/news/article/:id', async (req, res) => {
    const id = sanitizeSlug(req.params.id || '');
    if (!id) {
      res.status(400).json({ error: 'Artículo inválido' });
      return;
    }
    const detail = await getNewsArticleFull(id);
    if (!detail) {
      res.status(404).json({ error: 'Artículo no encontrado' });
      return;
    }
    res.json(detail);
  });

  app.post('/api/news/sync', async (_req, res) => {
    try {
      const snapshot = await syncAllNews(true);
      res.json(snapshot);
    } catch {
      res.status(500).json({ error: 'No se pudieron actualizar las noticias' });
    }
  });

  // SSE stream for real-time new Latino content & news alerts
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ lastSyncAt: getLastSyncAt() })}\n\n`);
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    const unsubscribe = subscribeUpdates((ev) => {
      res.write(`event: new-content\ndata: ${JSON.stringify(ev)}\n\n`);
    });
    const unsubscribeNews = subscribeNewsUpdates((ev) => {
      res.write(`event: news-update\ndata: ${JSON.stringify(ev)}\n\n`);
    });

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      unsubscribeNews();
    });
  });

  const httpServer = http.createServer(app);

  // Vite dev middleware or production static build
  if (process.env.NODE_ENV !== 'production') {
    const cleanupSw = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) client.navigate(client.url);
  })());
});
`;
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(cleanupSw);
    });
    app.get('/manifest.webmanifest', (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json({
        id: '/',
        name: 'Animax Latino',
        short_name: 'Animax Lat',
        description: 'Anime exclusivamente con doblaje en español latino, canales de TV en vivo y modo offline.',
        theme_color: '#09090d',
        background_color: '#09090d',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });

    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: disableHmr ? false : { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Animax Latino server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Animax Latino server:', err);
  process.exit(1);
});
