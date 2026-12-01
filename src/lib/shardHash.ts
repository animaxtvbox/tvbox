export function slugShard(slug: string, buckets: number): number {
  let hash = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    hash ^= slug.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % buckets;
}

export const ANIME_DETAIL_SHARDS = 32;
export const DORAMA_DETAIL_SHARDS = 16;
