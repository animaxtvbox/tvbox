import type { OfflineEpisode } from '../types';

const VIDEO_CACHE_NAME = 'animax-offline-videos-v1';
const DB_NAME = 'animax-offline-db';
const STORE_NAME = 'episodes';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'epSlug' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listOfflineEpisodes(): Promise<OfflineEpisode[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result as OfflineEpisode[]) || [];
        rows.sort((a, b) => new Date(b.downloadedAt).getTime() - new Date(a.downloadedAt).getTime());
        resolve(rows);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function isEpisodeOffline(epSlug: string): Promise<boolean> {
  const list = await listOfflineEpisodes();
  return list.some((e) => e.epSlug === epSlug);
}

export async function downloadEpisodeOffline(
  params: {
    epSlug: string;
    animeSlug: string;
    animeTitle: string;
    epNumber: number;
    epTitle: string;
    poster: string;
    streamUrl: string;
  },
  onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
): Promise<OfflineEpisode> {
  const isLocalProxy = params.streamUrl.startsWith('/') || params.streamUrl.includes('/api/stream');
  const response = await fetch(
    params.streamUrl,
    isLocalProxy ? { headers: { 'x-offline-download': '1' } } : undefined
  );
  if (!response.ok || !response.body) {
    throw new Error('No se pudo descargar el archivo de video.');
  }

  const totalBytes = Number(response.headers.get('content-length') || 0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      if (onProgress) {
        const pct = totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : 50;
        onProgress(pct, loadedBytes, totalBytes);
      }
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: response.headers.get('content-type') || 'video/mp4' });
  const cacheKey = `/offline-video/${encodeURIComponent(params.epSlug)}`;
  const cache = await caches.open(VIDEO_CACHE_NAME);
  await cache.put(
    cacheKey,
    new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': blob.type,
        'Content-Length': String(blob.size),
      },
    })
  );

  const meta: OfflineEpisode = {
    epSlug: params.epSlug,
    animeSlug: params.animeSlug,
    animeTitle: params.animeTitle,
    epNumber: params.epNumber,
    epTitle: params.epTitle,
    poster: params.poster,
    cacheKey,
    sizeBytes: blob.size,
    downloadedAt: new Date().toISOString(),
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  if (onProgress) onProgress(100, blob.size, blob.size);
  return meta;
}

export async function getOfflineVideoBlobUrl(epSlug: string): Promise<string | null> {
  try {
    const cacheKey = `/offline-video/${encodeURIComponent(epSlug)}`;
    const cache = await caches.open(VIDEO_CACHE_NAME);
    const match = await cache.match(cacheKey);
    if (!match) return null;
    const blob = await match.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function deleteOfflineEpisode(epSlug: string): Promise<void> {
  const cacheKey = `/offline-video/${encodeURIComponent(epSlug)}`;
  try {
    const cache = await caches.open(VIDEO_CACHE_NAME);
    await cache.delete(cacheKey);
  } catch {
    // ignore cache error
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(epSlug);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
