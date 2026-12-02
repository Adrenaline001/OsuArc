import axios from "axios";
import { app } from "electron";
import fs from "fs";
import path from "path";
import { serverUri } from "./main";
import { COLLECTOR_CATEGORY_SEED } from "./collector-category-seed";

type CollectorBeatmapset = {
  id?: number;
  creator?: string;
  artist?: string;
  title?: string;
  bpm?: number;
  covers?: { card?: string; cover?: string; list?: string };
};

type CollectorBeatmap = {
  id?: number;
  beatmapset_id?: number;
  checksum?: string;
  version?: string;
  mode?: string | number;
  difficulty_rating?: number;
  bpm?: number;
  hit_length?: number;
  status?: string;
  beatmapset?: CollectorBeatmapset;
};

type CollectorBeatmapsResponse = {
  beatmaps?: CollectorBeatmap[];
  hasMore?: boolean;
  nextPageCursor?: number | string | null;
};

type CollectorCollectionResponse = {
  id?: number;
  name?: string;
  description?: string;
  uploader?: { id?: number; username?: string };
  beatmapCount?: number;
  beatmapsetCount?: number;
  favourites?: number;
};

export type CollectorCategory = { id: string; label: string; search: string };

export const COLLECTOR_CATEGORIES: CollectorCategory[] = [
  { id: "alternate", label: "Alternate", search: "alternate" },
  { id: "fingercontrol", label: "Finger Control", search: "finger control" },
  { id: "singletap", label: "Single Tap", search: "single tap" },
  { id: "stream", label: "Stream", search: "stream" },
  { id: "jump", label: "Jump", search: "jump" },
  { id: "tech", label: "Tech", search: "tech" },
  { id: "speed", label: "Speed", search: "speed" },
];

// Real playstyle collections are discovered from osu!Collector's search API.
// Name matching keeps "jump" collections from pulling in stream/farm maps and
// vice versa - mapper Tags alone were far too sparse and inconsistent.
type CollectorCategoryRule = {
  label: string;
  terms: string[];
  good: RegExp;
  bad: RegExp;
};

const CATEGORY_RULES: Record<string, CollectorCategoryRule> = {
  singletap: {
    label: "Single Tap",
    terms: ["single tap", "singletap"],
    good: /single[\s\-_]*tap|singletap|1[\s\-_]*tap/i,
    bad: /stream|farm|speed|alt(?:ernate)?|finger|tech|jump/i,
  },
  alternate: {
    label: "Alt",
    terms: ["alternate", "alt"],
    good: /\balt(?:ernate)?\b/i,
    bad: /stream|farm|speed|single[\s\-_]*tap|singletap|finger|tech|jump/i,
  },
  fingercontrol: {
    label: "Finger Control",
    terms: ["fingercontrol", "finger control"],
    good: /finger[\s\-_]*control/i,
    bad: /stream|farm|speed|single[\s\-_]*tap|singletap|alt(?:ernate)?|tech|jump/i,
  },
  stream: {
    label: "Stream",
    terms: ["stream", "streams"],
    good: /\bstreams?\b/i,
    bad: /farm|speed|single[\s\-_]*tap|singletap|alt(?:ernate)?|finger|tech|jump/i,
  },
  jump: {
    label: "Jump",
    terms: ["jump", "jumps"],
    good: /\bjumps?\b/i,
    bad: /stream|farm|speed|single[\s\-_]*tap|singletap|alt(?:ernate)?|finger|tech/i,
  },
  tech: {
    label: "Tech",
    terms: ["tech", "technical"],
    good: /\btech(?:nical)?\b/i,
    bad: /stream|farm|speed|single[\s\-_]*tap|singletap|alt(?:ernate)?|finger|jump/i,
  },
  speed: {
    label: "Speed",
    terms: ["speed"],
    good: /\bspeed\b/i,
    bad: /stream|farm|single[\s\-_]*tap|singletap|alt(?:ernate)?|finger|tech|jump/i,
  },
};

type CategoryCollection = {
  id?: number;
  name?: string;
  description?: string;
  uploader?: { username?: string } | string;
  favourites?: number;
  beatmapCount?: number;
  beatmapsetCount?: number;
  createdAt?: string | number;
  created_at?: string | number;
  dateUploaded?: { _seconds?: string | number } | string | number;
  dateLastModified?: { _seconds?: string | number } | string | number;
  modes?: Record<string, string | number>;
};

type CachedCategorySets = { at: number; setIds: number[] };
type CategoryCacheFile = { version: number; categories: Record<string, CachedCategorySets> };

const CATEGORY_CACHE_VERSION = 1;
const CATEGORY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CATEGORY_SEARCH_PAGES = 3;
const CATEGORY_LIST_SEARCH_PAGES = 15;
const CATEGORY_LIST_CACHE_TTL_MS = 15 * 60 * 1000;
const CATEGORY_MODE_CACHE_TTL_MS = 15 * 60 * 1000;
const CATEGORY_COLLECTION_LIMIT = 15;
const CATEGORY_BEATMAP_PAGES = 5;
const CATEGORY_FETCH_CONCURRENCY = 6;
const CATEGORY_MODE_FILTER_CONCURRENCY = 4;

const memoryCategoryCache = new Map<string, CachedCategorySets>();
const categoryRefreshInFlight = new Map<string, Promise<number[]>>();
type CategoryCollectionItem = {
  id: string;
  name: string;
  description: string;
  uploader: string;
  beatmapCount: number;
  beatmapsetCount: number;
  favourites: number;
  createdAt?: number;
  modes?: Record<string, number>;
};
type CachedCategoryCollections = { at: number; collections: CategoryCollectionItem[] };
const categoryCollectionsCache = new Map<string, CachedCategoryCollections>();
const categoryCollectionsInFlight = new Map<string, Promise<CategoryCollectionItem[]>>();
type CachedCollectionMode = { at: number; hasMode: boolean };
const collectionModeCache = new Map<string, CachedCollectionMode>();
const collectionModeInFlight = new Map<string, Promise<boolean>>();
let categoryCacheLoaded = false;
let categoryCacheFile: CategoryCacheFile = { version: CATEGORY_CACHE_VERSION, categories: {} };

const UA = { "User-Agent": "BatchBeatmapDownloader/1.3.0" };

const parseCollectionId = (input: string): string => {
  const raw = (input || "").trim();
  if (!raw) throw new Error("Paste an osu!Collector collection URL or ID.");
  if (/^\d+$/.test(raw)) return raw;
  const match = raw.match(/osucollector\.com\/collections\/(\d+)/i);
  if (match?.[1]) return match[1];
  throw new Error(`Could not find a collection ID. Use a link like https://osucollector.com/collections/12345/... or just the ID.`);
};

const fetchCollectionMeta = async (id: string) => {
  const res = await axios.get<CollectorCollectionResponse>(`https://osucollector.com/api/collections/${id}`, { timeout: 15000, headers: UA });
  const c = res.data || {};
  return {
    id: String(c.id ?? id),
    name: (c.name || `osu!Collector ${id}`).toString().slice(0, 120),
    description: (c.description || "").toString().slice(0, 500),
    uploader: c.uploader?.username || "",
    beatmapCount: Number(c.beatmapCount || 0),
    beatmapsetCount: Number(c.beatmapsetCount || 0),
    favourites: Number(c.favourites || 0),
  };
};

const fetchAllSetIds = async (id: string, maxPages = 200) => {
  const setIdsSet = new Set<number>();
  const hashes = new Set<string>();
  let missingChecksumCount = 0;
  let cursor: string | number = 0;
  let hasMore = true;
  let pages = 0;
  while (hasMore && pages < maxPages) {
    const res = await axios.get<CollectorBeatmapsResponse>(`https://osucollector.com/api/collections/${id}/beatmapsv2`, {
      params: { cursor, perPage: 100 }, timeout: 15000, headers: UA,
    });
    const data = res.data || {};
    const beatmaps = Array.isArray(data.beatmaps) ? data.beatmaps : [];
    for (const bm of beatmaps) {
      const setId = Number(bm?.beatmapset?.id ?? bm?.beatmapset_id);
      if (Number.isFinite(setId) && setId > 0) setIdsSet.add(setId);
      const checksum = String(bm?.checksum || "").trim().toLowerCase();
      if (/^[a-f0-9]{32}$/.test(checksum)) hashes.add(checksum);
      else missingChecksumCount += 1;
    }
    hasMore = Boolean(data.hasMore) && data.nextPageCursor != null;
    cursor = data.nextPageCursor as any;
    pages += 1;
    if (beatmaps.length === 0) break;
  }
  return { setIds: Array.from(setIdsSet), hashes: Array.from(hashes), missingChecksumCount, capped: hasMore };
};

const fetchSize = async (setIds: number[]) => {
  try {
    const sizeRes = await axios.post<number>(`${serverUri}/totalSize`, setIds, { timeout: 20000 });
    return Number(sizeRes.data) || 0;
  } catch { return 0; }
};

const mapWithConcurrency = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }));
  return results;
};

const normalizeCollectorCategory = (category?: string): string | undefined => {
  if (!category) return undefined;
  const key = String(category).trim().toLowerCase().replace(/[^a-z]/g, "");
  return CATEGORY_RULES[key] ? key : undefined;
};

export const getCollectorCategoryLabel = (category?: string): string | undefined => {
  const key = normalizeCollectorCategory(category);
  return key ? CATEGORY_RULES[key].label : undefined;
};

const categoryCachePath = () => path.join(app.getPath("userData"), "collector-category-cache-v1.json");

const loadCategoryCacheFile = async () => {
  if (categoryCacheLoaded) return;
  categoryCacheLoaded = true;
  try {
    const raw = await fs.promises.readFile(categoryCachePath(), "utf8");
    const parsed = JSON.parse(raw) as CategoryCacheFile;
    if (parsed?.version === CATEGORY_CACHE_VERSION && parsed.categories && typeof parsed.categories === "object") {
      categoryCacheFile = parsed;
    }
  } catch {
    // Missing/corrupt cache just means we refresh from osu!Collector.
  }
};

const saveCategoryCacheFile = async () => {
  memoryCategoryCache.forEach((value, key) => { categoryCacheFile.categories[key] = value; });
  try {
    await fs.promises.writeFile(categoryCachePath(), JSON.stringify(categoryCacheFile), "utf8");
  } catch {
    // A read-only profile still works; the in-memory cache is enough for this run.
  }
};

type CollectorSearchResponse = {
  collections?: CategoryCollection[];
  hasMore?: boolean;
  nextPageCursor?: string | number | null;
};

const baseCollectorUrl = "https://osucollector.com";

const searchCategoryCollections = async (term: string, maxPages = CATEGORY_SEARCH_PAGES): Promise<CategoryCollection[]> => {
  const out: CategoryCollection[] = [];
  let cursor: string | number = 1;
  for (let page = 0; page < maxPages; page++) {
    const res = await axios.get<CollectorSearchResponse>(
      `${baseCollectorUrl}/api/collections/search`,
      { params: { search: term, cursor }, timeout: 20000, headers: UA },
    );
    const data: CollectorSearchResponse = res.data || {};
    out.push(...(Array.isArray(data.collections) ? data.collections : []));
    if (!data.hasMore || data.nextPageCursor == null) break;
    cursor = data.nextPageCursor;
  }
  return out;
};

const readTimestamp = (value: unknown): number => {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value);
  if (value && typeof value === "object") {
    const nested = (value as { _seconds?: unknown })._seconds;
    return readTimestamp(nested);
  }
  return NaN;
};

const fetchAllCategoryCollections = async (key: string): Promise<CategoryCollectionItem[]> => {
  const rule = CATEGORY_RULES[key];
  const searches = await Promise.all(
    rule.terms.map((term) => searchCategoryCollections(term, CATEGORY_LIST_SEARCH_PAGES)),
  );
  const seen = new Set<number>();
  const candidates = searches.reduce<CategoryCollection[]>((acc, list) => acc.concat(list), []).filter((collection) => {
    const id = Number(collection?.id);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const matched = candidates.filter((collection) =>
    rule.good.test(collection.name || "") && !rule.bad.test(collection.name || ""),
  );

  return matched.map((collection) => {
    const id = Number(collection.id);
    const beatmapCount = Math.max(0, Number(collection.beatmapCount || 0));
    const parsedCreatedAt = readTimestamp(
      collection.createdAt ?? collection.created_at ?? collection.dateUploaded ?? collection.dateLastModified,
    );
    const createdAt = Number.isFinite(parsedCreatedAt)
      ? (parsedCreatedAt > 0 && parsedCreatedAt < 1_000_000_000_000 ? parsedCreatedAt * 1000 : parsedCreatedAt)
      : undefined;
    const modes: Record<string, number> = {};
    if (collection.modes && typeof collection.modes === "object") {
      for (const [mode, count] of Object.entries(collection.modes)) {
        const parsedCount = Number(count);
        if (Number.isFinite(parsedCount) && parsedCount > 0) modes[mode.toLowerCase()] = parsedCount;
      }
    }
    return {
      id: String(id),
      name: (collection.name || `Collection ${id}`).toString(),
      description: (collection.description || "").toString(),
      uploader: typeof collection.uploader === "string"
        ? collection.uploader
        : collection.uploader?.username || "",
      beatmapCount,
      beatmapsetCount: Math.max(0, Number(collection.beatmapsetCount || beatmapCount)),
      favourites: Math.max(0, Number(collection.favourites || 0)),
      createdAt,
      modes,
    };
  });
};

const getCategoryCollections = (key: string): Promise<CategoryCollectionItem[]> => {
  const cached = categoryCollectionsCache.get(key);
  if (cached && Date.now() - cached.at < CATEGORY_LIST_CACHE_TTL_MS) {
    return Promise.resolve(cached.collections);
  }
  const pending = categoryCollectionsInFlight.get(key);
  if (pending) return pending;

  const task = fetchAllCategoryCollections(key)
    .then((collections) => {
      if (!collections.length) throw new Error(`No Collector collections found for ${CATEGORY_RULES[key].label}.`);
      categoryCollectionsCache.set(key, { at: Date.now(), collections });
      return collections;
    })
    .finally(() => categoryCollectionsInFlight.delete(key));
  categoryCollectionsInFlight.set(key, task);
  return task;
};

const normalizeCollectorMode = (mode?: string | number): string | undefined => {
  const value = String(mode ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (["osu", "standard", "std", "osustandard", "0"].includes(value)) return "osu";
  if (["taiko", "1"].includes(value)) return "taiko";
  if (["mania", "3"].includes(value)) return "mania";
  if (["fruits", "catch", "ctb", "osuctb", "2"].includes(value)) return "fruits";
  return undefined;
};

const collectorModeAliases: Record<string, string[]> = {
  osu: ["osu", "standard", "std", "osustandard", "0"],
  taiko: ["taiko", "1"],
  mania: ["mania", "3"],
  fruits: ["fruits", "catch", "ctb", "osuctb", "2"],
};

const getCollectionModeCount = (collection: CategoryCollectionItem, mode: string): number | undefined => {
  if (!collection.modes) return undefined;
  const aliases = collectorModeAliases[mode] || [mode];
  return aliases.reduce((total, alias) => total + (Number(collection.modes?.[alias]) || 0), 0);
};

const fetchCollectionHasMode = async (collectionId: string, requestedMode: string) => {
  let cursor: string | number = 0;
  for (let page = 0; page < 200; page += 1) {
    const data: CollectorBeatmapsResponse = (await axios.get<CollectorBeatmapsResponse>(
      `${baseCollectorUrl}/api/collections/${collectionId}/beatmapsv2`,
      { params: { cursor, perPage: 100 }, timeout: 20000, headers: UA },
    )).data || {};
    const beatmaps: CollectorBeatmap[] = Array.isArray(data.beatmaps) ? data.beatmaps : [];
    if (beatmaps.some((beatmap) => normalizeCollectorMode(beatmap.mode) === requestedMode)) return true;
    if (!data.hasMore || data.nextPageCursor == null || !beatmaps.length) return false;
    cursor = data.nextPageCursor;
  }
  throw new Error(`Could not check the full contents of Collector collection ${collectionId}.`);
};

const collectionHasMode = (collectionId: string, mode: string): Promise<boolean> => {
  const key = `${collectionId}:${mode}`;
  const cached = collectionModeCache.get(key);
  if (cached && Date.now() - cached.at < CATEGORY_MODE_CACHE_TTL_MS) {
    return Promise.resolve(cached.hasMode);
  }
  const pending = collectionModeInFlight.get(key);
  if (pending) return pending;

  const task = fetchCollectionHasMode(collectionId, mode)
    .then((hasMode) => {
      collectionModeCache.set(key, { at: Date.now(), hasMode });
      return hasMode;
    })
    .finally(() => collectionModeInFlight.delete(key));
  collectionModeInFlight.set(key, task);
  return task;
};

const fetchCategorySetIds = async (rule: CollectorCategoryRule): Promise<number[]> => {
  const searchResults = await Promise.all(rule.terms.map((term) => searchCategoryCollections(term).catch(() => [] as CategoryCollection[])));
  const seenCollectionIds = new Set<number>();
  const collections = searchResults.reduce<CategoryCollection[]>((acc, list) => acc.concat(list), []).filter((c) => {
    const id = Number(c?.id);
    if (!Number.isFinite(id) || id <= 0 || seenCollectionIds.has(id)) return false;
    seenCollectionIds.add(id);
    return true;
  });
  const matched = collections.filter((c) => rule.good.test(c.name || "") && !rule.bad.test(c.name || ""));
  const score = (c: CategoryCollection) => Number(c.favourites || 0) * 10 + Math.min(Number(c.beatmapCount || 0), 1000) / 20;
  matched.sort((a, b) => score(b) - score(a));
  const picked = matched.slice(0, CATEGORY_COLLECTION_LIMIT);
  const groups = await mapWithConcurrency(picked, CATEGORY_FETCH_CONCURRENCY, (c: CategoryCollection) =>
    fetchAllSetIds(String(c.id), CATEGORY_BEATMAP_PAGES).catch(() => ({ setIds: [] as number[], capped: false })),
  );
  const union = new Set<number>();
  for (const group of groups) for (const setId of group.setIds) union.add(setId);
  return Array.from(union).sort((a, b) => a - b);
};

const refreshCategorySets = (key: string, rule: CollectorCategoryRule): Promise<number[]> => {
  const pending = categoryRefreshInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    const setIds = await fetchCategorySetIds(rule);
    if (!setIds.length) throw new Error(`No osu!Collector maps found for ${rule.label}.`);
    const cached: CachedCategorySets = { at: Date.now(), setIds };
    memoryCategoryCache.set(key, cached);
    await saveCategoryCacheFile();
    return setIds;
  })().finally(() => categoryRefreshInFlight.delete(key));
  categoryRefreshInFlight.set(key, task);
  return task;
};

/**
 * Set IDs for a playstyle category, sourced from real osu!Collector playlists.
 * A bundled snapshot is returned immediately while a fresh copy is built in the
 * background, so selecting a category never blocks on the collector website.
 */
export const getCollectorCategorySetIds = async (category?: string): Promise<number[]> => {
  const key = normalizeCollectorCategory(category);
  if (!key) return [];
  const rule = CATEGORY_RULES[key];

  const memory = memoryCategoryCache.get(key);
  if (memory && memory.at > 0 && Date.now() - memory.at < CATEGORY_CACHE_TTL_MS) return memory.setIds;

  await loadCategoryCacheFile();
  const disk = categoryCacheFile.categories[key];
  if (disk && disk.at > 0 && Date.now() - disk.at < CATEGORY_CACHE_TTL_MS) {
    memoryCategoryCache.set(key, disk);
    return disk.setIds;
  }

  const fallback: CachedCategorySets | undefined =
    memory?.setIds.length ? memory : (COLLECTOR_CATEGORY_SEED[key]?.length ? { at: 0, setIds: COLLECTOR_CATEGORY_SEED[key] } : undefined);
  if (fallback) {
    memoryCategoryCache.set(key, fallback);
    void refreshCategorySets(key, rule).catch(() => undefined);
    return fallback.setIds;
  }
  return refreshCategorySets(key, rule);
};

export const handleCollectorCategories = async () => COLLECTOR_CATEGORIES;

export const handleCollectorCategoryCollections = async (_e: unknown, categoryId: string, mode?: string) => {
  const key = normalizeCollectorCategory(categoryId);
  if (!key) throw new Error("Unknown Collector category.");
  const collections = await getCategoryCollections(key);
  if (!mode || mode === "all") return collections;

  const normalizedMode = normalizeCollectorMode(mode);
  if (!normalizedMode) throw new Error("Unknown game mode filter.");
  const matches = await mapWithConcurrency(collections, CATEGORY_MODE_FILTER_CONCURRENCY, async (collection) => {
    const metadataCount = getCollectionModeCount(collection, normalizedMode);
    if (metadataCount !== undefined) return metadataCount > 0 ? collection : null;
    return await collectionHasMode(collection.id, normalizedMode) ? collection : null;
  });
  return matches.filter((collection): collection is CategoryCollectionItem => collection !== null);
};

export const handleCollectorCollectionBeatmaps = async (_e: unknown, id: string, cursor: string | number = 0, perPage = 50) => {
  const cid = parseCollectionId(String(id));
  const res = await axios.get<CollectorBeatmapsResponse>(`https://osucollector.com/api/collections/${cid}/beatmapsv2`, {
    params: { cursor, perPage: Math.min(100, Math.max(1, perPage)) }, timeout: 15000, headers: UA,
  });
  const data = res.data || {};
  const beatmaps = (Array.isArray(data.beatmaps) ? data.beatmaps : []).map((bm) => ({
    id: Number(bm.id || 0),
    setId: Number(bm.beatmapset?.id ?? bm.beatmapset_id ?? 0),
    version: (bm.version || "").toString(),
    mode: (bm.mode || "osu").toString(),
    stars: Number(bm.difficulty_rating || 0),
    bpm: Number(bm.bpm || bm.beatmapset?.bpm || 0),
    length: Number(bm.hit_length || 0),
    status: (bm.status || "").toString(),
    artist: (bm.beatmapset?.artist || "").toString(),
    title: (bm.beatmapset?.title || "").toString(),
    creator: (bm.beatmapset?.creator || "").toString(),
    cover: (bm.beatmapset?.covers?.card || bm.beatmapset?.covers?.cover || "").toString(),
  }));
  return { beatmaps, hasMore: Boolean(data.hasMore), nextPageCursor: data.nextPageCursor ?? null };
};

export const handleImportCollector = async (_event: unknown, input: string) => {
  const id = parseCollectionId(input);
  const collection = await fetchCollectionMeta(id);
  const { setIds, hashes, missingChecksumCount, capped } = await fetchAllSetIds(id);
  if (setIds.length === 0) throw new Error("No beatmap sets found in that collection.");
  const totalSize = await fetchSize(setIds);
  return {
    id,
    name: collection.name,
    uploader: collection.uploader,
    setIds,
    hashes,
    missingChecksumCount,
    totalSize,
    count: setIds.length,
    capped,
  };
};

export const handleCollectorResolve = async (_e: unknown, input: string) => {
  const id = parseCollectionId(input);
  return await fetchCollectionMeta(id);
};

export const handleCollectorSize = async (_e: unknown, setIds: number[]) => {
  const ids = Array.isArray(setIds) ? setIds.map(Number).filter(n => Number.isFinite(n) && n > 0) : [];
  return await fetchSize(ids);
};

const coverCache = new Map<string, string>();
export const clearCollectorCoverCache = () => coverCache.clear();

export const clearCollectorCaches = () => {
  coverCache.clear();
  memoryCategoryCache.clear();
  categoryRefreshInFlight.clear();
  categoryCollectionsCache.clear();
  categoryCollectionsInFlight.clear();
  collectionModeCache.clear();
  collectionModeInFlight.clear();
  categoryCacheFile = { version: CATEGORY_CACHE_VERSION, categories: {} };
  try {
    void fs.promises.unlink(categoryCachePath()).catch(() => undefined);
  } catch {
    // no cache file to remove
  }
};
export const handleCollectorCover = async (_e: unknown, setId: number) => {
  const id = Number(setId);
  if (!Number.isFinite(id) || id <= 0) return "";
  const key = String(id);
  if (coverCache.has(key)) return coverCache.get(key)!;

  const urls = [
    `https://assets.ppy.sh/beatmaps/${id}/covers/card.jpg`,
    `https://assets.ppy.sh/beatmaps/${id}/covers/list.jpg`,
    `https://b.ppy.sh/thumb/${id}l.jpg`,
  ];

  for (const url of urls) {
    try {
      const res = await axios.get<ArrayBuffer>(url, {
        responseType: "arraybuffer",
        timeout: 10000,
        headers: UA,
        validateStatus: (s) => s >= 200 && s < 400,
      });
      const ct = String(res.headers?.["content-type"] || "image/jpeg").split(";")[0];
      if (!ct.startsWith("image/")) continue;
      const buf = Buffer.from(res.data as any);
      if (!buf.length) continue;
      const dataUrl = `data:${ct};base64,${buf.toString("base64")}`;
      coverCache.set(key, dataUrl);
      return dataUrl;
    } catch {
      // try next
    }
  }
  coverCache.set(key, "");
  return "";
};


