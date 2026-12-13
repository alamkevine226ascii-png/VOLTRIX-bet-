"use client";

import { persistGet, persistSet } from "../persist";

const PHOTO_PREFIX = "voltrix:photo:v1:";
const TTL_FOUND_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const TTL_MISS_MS = 24 * 60 * 60 * 1000; // 24 h

const memCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();

interface WikiQueryResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string }>;
    pages?: Record<
      string,
      {
        title?: string;
        missing?: boolean;
        description?: string;
        thumbnail?: { source?: string };
      }
    >;
  };
}

const FOOTBALL_DESC_RE =
  /football|soccer|futsal|goalkeeper|midfielder|defender|striker|forward|winger/i;
const REJECT_DESC_RE =
  /disambiguation|may refer to|dish|meal|food|film|album|song|band|river|city|town|village|company|politician|actor|actress|singer|novelist|painter|tennis|basketball|baseball|cricketer|boxer|rugby|cyclist|ice hockey/i;

function isValidFootballerPage(
  page: { title?: string; missing?: boolean; description?: string; thumbnail?: { source?: string } } | undefined,
  fromDisambigSuffix: boolean,
): string | null {
  if (!page || page.missing) return null;
  const src = page.thumbnail?.source;
  if (!src) return null;
  const desc = page.description ?? "";
  if (REJECT_DESC_RE.test(desc)) return null;
  if (FOOTBALL_DESC_RE.test(desc)) return src;
  // Si pas de description courte, accepter uniquement si la requête ciblait explicitement "(footballer)"
  return fromDisambigSuffix ? src : null;
}

function getCached(name: string): string | null | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  if (memCache.has(key)) return memCache.get(key);
  const stored = persistGet<{ url: string | null }>(PHOTO_PREFIX + key);
  if (stored && typeof stored === "object" && "url" in stored) {
    memCache.set(key, stored.url);
    return stored.url;
  }
  return undefined;
}

function setCached(name: string, url: string | null): void {
  const key = name.trim().toLowerCase();
  if (!key) return;
  memCache.set(key, url);
  persistSet(PHOTO_PREFIX + key, { url }, url ? TTL_FOUND_MS : TTL_MISS_MS);
}

async function fetchWikiBatch(names: string[]): Promise<Record<string, string | null>> {
  const result: Record<string, string | null> = {};
  if (names.length === 0) return result;

  // Chaque joueur génère 2 titres max ("Nom" + "Nom (footballer)") → lots de 22 joueurs = 44 titres (≤ 50 max MediaWiki)
  const chunkSize = 22;
  for (let i = 0; i < names.length; i += chunkSize) {
    const chunk = names.slice(i, i + chunkSize);
    const titles: string[] = [];
    for (const raw of chunk) {
      const n = raw.trim();
      if (!n) continue;
      titles.push(n);
      if (!/\(footballer\)$/i.test(n)) {
        titles.push(`${n} (footballer)`);
      }
    }
    if (titles.length === 0) continue;

    const url =
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join("|"))}` +
      `&redirects=1&prop=pageimages|description&format=json&pithumbsize=160&origin=*`;

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) {
        for (const n of chunk) result[n] = null;
        continue;
      }
      const data = (await res.json()) as WikiQueryResponse;
      const normMap = new Map<string, string>();
      for (const n of data.query?.normalized ?? []) normMap.set(n.from, n.to);
      const redirMap = new Map<string, string>();
      for (const r of data.query?.redirects ?? []) redirMap.set(r.from, r.to);

      const pageByTitle = new Map<
        string,
        { title?: string; missing?: boolean; description?: string; thumbnail?: { source?: string } }
      >();
      for (const p of Object.values(data.query?.pages ?? {})) {
        if (p.title) pageByTitle.set(p.title, p);
      }

      const resolveTitle = (start: string) => {
        let cur = normMap.get(start) ?? start;
        for (let step = 0; step < 5; step++) {
          const next = redirMap.get(cur);
          if (!next || next === cur) break;
          cur = next;
        }
        return pageByTitle.get(cur);
      };

      for (const raw of chunk) {
        const n = raw.trim();
        const pageFoot = resolveTitle(`${n} (footballer)`);
        const pageDirect = resolveTitle(n);
        const photo =
          isValidFootballerPage(pageFoot, true) ??
          isValidFootballerPage(pageDirect, false) ??
          null;
        result[raw] = photo;
      }
    } catch {
      for (const n of chunk) result[n] = null;
    }
  }
  return result;
}

/**
 * Résout en lots les URLs de photos (miniatures Wikipedia CORS ouvert + cache local 7 j)
 * pour une liste de joueurs. Retourne une map { [nomExact]: url | null }.
 */
export async function fetchPlayerPhotos(names: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const missing: string[] = [];
  const pendingPromises: Array<{ name: string; p: Promise<string | null> }> = [];

  for (const raw of names) {
    const clean = raw.trim();
    if (!clean) continue;
    const cached = getCached(clean);
    if (cached !== undefined) {
      out[raw] = cached;
      continue;
    }
    const existing = inflight.get(clean.toLowerCase());
    if (existing) {
      pendingPromises.push({ name: raw, p: existing });
      continue;
    }
    if (!missing.some((m) => m.trim().toLowerCase() === clean.toLowerCase())) {
      missing.push(clean);
    }
  }

  if (missing.length > 0) {
    const batchPromise = fetchWikiBatch(missing);
    for (const m of missing) {
      const k = m.trim().toLowerCase();
      const single = batchPromise.then((res) => {
        const val = res[m] ?? null;
        setCached(m, val);
        return val;
      }).finally(() => {
        inflight.delete(k);
      });
      inflight.set(k, single);
    }
    const batchRes = await batchPromise;
    for (const raw of names) {
      const clean = raw.trim();
      const matchedKey = Object.keys(batchRes).find(
        (k) => k.trim().toLowerCase() === clean.toLowerCase(),
      );
      if (matchedKey !== undefined) {
        out[raw] = batchRes[matchedKey];
        setCached(clean, out[raw]);
      }
    }
  }

  if (pendingPromises.length > 0) {
    const resolved = await Promise.all(
      pendingPromises.map(async ({ name, p }) => ({ name, val: await p })),
    );
    for (const { name, val } of resolved) {
      out[name] = val;
    }
  }

  return out;
}
