import axios from "axios";
import fs from "fs";
import path from "path";
import { Node } from "../../models/filter";
import { BeatmapDetails, DownloadDetails, QueryOrder } from "../../models/api";
import { E, serverUri } from "./main";
import { MetricsV2 } from "../../models/metrics";
import { beatmapIds, loadBeatmaps } from "../beatmaps";
import { clientId } from "../download/settings";
import { FilterResponseV2 } from "../../models/api-v2";
import { getCollectorCategoryLabel, getCollectorCategorySetIds } from "./collector";
import { clearVideoCaches } from "./video";

const HINAMIZAWA_BASE = "https://mirror.hinamizawa.ai";

const getElectron = (): any => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require("electron");
  } catch {
    return undefined;
  }
};

const getElectronNet = (): any => getElectron()?.net;

export interface OsuHomeBeatmap {
  setId: number;
  title: string;
  artist: string;
  creator: string;
  cover: string;
  stars: number;
  playCount: number;
  favouriteCount: number;
  lastUpdated: string;
  status: string;
}

export let currentQueryResult: FilterResponseV2;
export let currentDownloadDetails: DownloadDetails;

const UNSUPPORTED_REMOTE_FILTER_FIELDS = new Set(["SingleTap", "Alternate", "Tech", "Speed", "FingerControl"]);

const findUnsupportedFilterFields = (node: Node): string[] => {
  const found = new Set<string>();
  const walk = (n: Node) => {
    if (n.rule) {
      const field = n.rule.field;
      if (UNSUPPORTED_REMOTE_FILTER_FIELDS.has(field)) found.add(field);
      if (field === "Special" && UNSUPPORTED_REMOTE_FILTER_FIELDS.has(String(n.rule.value))) {
        found.add(String(n.rule.value));
      }
    }
    n.group?.children.forEach(walk);
  };
  walk(node);
  return Array.from(found);
};

// Cache full filter responses so identical searches / re-opening a page are instant.
// The /v2/filter payload is now ~17 MB (328k difficulties) and takes ~16s to build,
// so reusing a prior result is by far the biggest speed win. Kept in memory for the
// session and on disk so an app restart does not have to fetch the whole catalog.
type FilterCacheEntry = { at: number; res: FilterResponseV2 };
const filterCache = new Map<string, FilterCacheEntry>();
const filterInFlight = new Map<string, Promise<FilterResponseV2>>();
const FILTER_CACHE_TTL_MS = 10 * 60 * 1000;
const FILTER_CACHE_MAX = 12;

const DISK_FILTER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DISK_FILTER_CACHE_MAX = 4;
let diskFilterCache: Map<string, FilterCacheEntry> | null = null;
let diskFilterCachePath: string | null = null;

const getDiskFilterCachePath = (): string | null => {
  if (diskFilterCachePath) return diskFilterCachePath;
  try {
    const userData = getElectron()?.app?.getPath?.("userData");
    if (!userData) return null;
    diskFilterCachePath = path.join(userData, "osuarc-filter-cache.json");
    return diskFilterCachePath;
  } catch {
    return null;
  }
};

const loadDiskFilterCache = (): Map<string, FilterCacheEntry> => {
  if (diskFilterCache) return diskFilterCache;
  diskFilterCache = new Map();
  const file = getDiskFilterCachePath();
  if (!file) return diskFilterCache;
  try {
    if (!fs.existsSync(file)) return diskFilterCache;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, FilterCacheEntry>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed || {})) {
      if (
        entry && typeof entry.at === "number" &&
        entry.res && Array.isArray(entry.res.Ids) && Array.isArray(entry.res.SetIds) && entry.res.SizeMap &&
        now - entry.at < DISK_FILTER_CACHE_TTL_MS
      ) {
        diskFilterCache.set(key, entry);
      }
    }
  } catch {
    // A corrupt/stale cache is harmless - the next successful query rewrites it.
    diskFilterCache = new Map();
  }
  return diskFilterCache;
};

const writeDiskFilterCache = () => {
  const file = getDiskFilterCachePath();
  if (!file || !diskFilterCache) return;
  try {
    const newest = Array.from(diskFilterCache.entries())
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, DISK_FILTER_CACHE_MAX);
    const payload: Record<string, FilterCacheEntry> = {};
    for (const [key, entry] of newest) payload[key] = entry;
    fs.writeFileSync(file, JSON.stringify(payload));
  } catch {
    // Cache is best-effort (e.g. read-only userData); never break a search over it.
  }
};

const setDiskFilterCache = (key: string, res: FilterResponseV2) => {
  // Per-page detail lookups are small and numerous; only persist real filter results.
  if (key.startsWith("page-sets:")) return;
  const cache = loadDiskFilterCache();
  cache.set(key, { at: Date.now(), res });
  const oldest = Array.from(cache.entries()).sort((a, b) => a[1].at - b[1].at);
  while (oldest.length > DISK_FILTER_CACHE_MAX) {
    const evicted = oldest.shift();
    if (evicted) cache.delete(evicted[0]);
  }
  writeDiskFilterCache();
};

let currentQueryOrder: QueryOrder | undefined;

// The renderer assigns a fresh nanoid() to every rule id, so the raw query tree
// is never byte-identical between searches even when the filters are identical.
// Remap ids to stable positional values (and rewrite connector.not references)
// so the cache actually hits. Server requests still use the original tree.
const normalizeNodeIds = (node: Node): Node => {
  const idMap = new Map<string, string>();
  let counter = 0;
  const walk = (n: Node): Node => {
    const newId = `n${counter++}`;
    if (n.id) idMap.set(n.id, newId);
    // Walk children first so connector.not can reference any descendant id.
    const children = n.group ? n.group.children.map(walk) : undefined;
    const group = n.group ? {
      connector: {
        ...n.group.connector,
        not: (n.group.connector.not || []).map((id) => idMap.get(id) || id),
      },
      children: children || [],
    } : undefined;
    return {
      id: newId,
      ...(group ? { group } : {}),
      ...(n.rule ? { rule: n.rule } : {}),
    };
  };
  return walk(node);
};

const filterCacheKey = (node: Node, limit?: number, order?: QueryOrder) =>
  JSON.stringify({ node: normalizeNodeIds(node), limit: limit || null, order: order || null });

// Curated playstyle collections still contain some maps that the filter server
// classifies as Stream or Farm. Exclude those native columns so Jump/Single Tap
// do not leak the playstyles the user explicitly separated into their own tabs.
const withPlaystyleExclusions = (node: Node): Node => {
  const group = node.group;
  if (!group) return node;
  const children = [...group.children];
  const not = [...group.connector.not];
  const exclude = (field: string, id: string) => {
    if (children.some((child) => child.id === id)) return;
    children.push({ id, rule: { field, value: "1", operator: "=", type: "Numeric" } });
    not.push(id);
  };
  exclude("Stream", "playstyle-exclude-stream");
  exclude("Farm", "playstyle-exclude-farm");
  return { ...node, group: { ...group, connector: { ...group.connector, not }, children } };
};

// The filter server rejects queries with ~1000 OR parameters, so collector set
// lists are split into safe chunks when fetching their exact maps/hashes.
const COLLECTOR_FILTER_CHUNK_SIZE = 800;

// Restrict a filter query to a chunk of set IDs discovered from osu!Collector.
const withCollectorSetFilter = (node: Node, setIds: number[]): Node => {
  const group = node.group;
  if (!group) return node;
  return {
    ...node,
    group: {
      ...group,
      children: [
        ...group.children,
        {
          id: "collector-category-sets",
          group: {
            connector: { type: "OR", not: [] },
            children: setIds.map((setId, i) => ({
              id: `collector-set-${i}`,
              rule: { field: "SetId", value: String(setId), operator: "=", type: "Numeric" },
            })),
          },
        },
      ],
    },
  };
};

const setFilterCache = (key: string, res: FilterResponseV2) => {
  filterCache.set(key, { at: Date.now(), res });
  if (filterCache.size > FILTER_CACHE_MAX) {
    const oldest = Array.from(filterCache.entries()).sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) filterCache.delete(oldest[0]);
  }
};

const getFilterResult = async (body: any, key: string, force = false): Promise<FilterResponseV2> => {
  const cached = filterCache.get(key);
  if (!force && cached && Date.now() - cached.at < FILTER_CACHE_TTL_MS) {
    return cached.res;
  }
  const pending = filterInFlight.get(key);
  if (pending) return pending;

  // Reuse a result saved by a previous app session. This is what makes the
  // "Loading beatmaps from the server…" wait disappear after the first search.
  if (!force) {
    const disk = loadDiskFilterCache().get(key);
    if (disk) {
      setFilterCache(key, disk.res);
      return disk.res;
    }
  }

  // Do NOT set Accept-Encoding manually: axios then hands back the raw compressed
  // bytes as a string instead of parsed JSON, which breaks the response shape.
  const request = axios
    .post<FilterResponseV2>(`${serverUri}/v2/filter`, body, {
      timeout: 60000,
      maxContentLength: 200 * 1024 * 1024,
    })
    .then((r) => {
      const data = r.data;
      if (!data || !Array.isArray(data.Ids) || !Array.isArray(data.SetIds) || !data.SizeMap) {
        throw new Error("The filter server returned an unexpected response. Please retry.");
      }
      setFilterCache(key, data);
      setDiskFilterCache(key, data);
      return data;
    })
    .finally(() => filterInFlight.delete(key));

  filterInFlight.set(key, request);
  return request;
};

const mergeFilterResponses = (responses: FilterResponseV2[]): FilterResponseV2 => {
  const Ids: number[] = [];
  const Hashes: string[] = [];
  const SizeMap: Record<string, number> = {};
  for (const res of responses) {
    Ids.push(...(res.Ids || []));
    Hashes.push(...(res.Hashes || []));
    Object.assign(SizeMap, (res.SizeMap || {}) as unknown as Record<string, number>);
  }
  return {
    Id: responses[0]?.Id || "",
    Ids,
    SetIds: [],
    Hashes,
    SizeMap: SizeMap as unknown as Map<number, number>,
  };
};

/**
 * Keep the base query's real ordering (ranked/title/stars/etc.) while replacing
 * its Ids/Hashes/SizeMap with the exact maps from the collector set lists.
 */
const getCollectorFilteredResult = async (
  node: Node,
  limit: number | undefined,
  order: QueryOrder | undefined,
  fullRes: FilterResponseV2,
  collectorSetIds: number[],
): Promise<FilterResponseV2> => {
  const allowed = new Set(collectorSetIds);
  const orderedSetIds = fullRes.SetIds.filter((setId) => allowed.has(setId));
  if (!orderedSetIds.length) {
    return { ...fullRes, Ids: [], SetIds: [], Hashes: [], SizeMap: {} as unknown as Map<number, number> };
  }

  const chunks: number[][] = [];
  for (let i = 0; i < orderedSetIds.length; i += COLLECTOR_FILTER_CHUNK_SIZE) {
    chunks.push(orderedSetIds.slice(i, i + COLLECTOR_FILTER_CHUNK_SIZE));
  }
  const responses = await Promise.all(chunks.map(async (chunk) => {
    const chunkNode = withCollectorSetFilter(node, chunk);
    const body = { node: chunkNode, ...(order || {}), ...(limit ? { limit } : {}), clientId };
    return getFilterResult(body, filterCacheKey(chunkNode, limit, order));
  }));
  const exact = mergeFilterResponses(responses);

  const baseSizeMap = (fullRes.SizeMap || {}) as unknown as Record<string, number>;
  const sizeMap: Record<string, number> = {};
  for (const setId of orderedSetIds) {
    const size = baseSizeMap[String(setId)];
    if (Number.isFinite(size)) sizeMap[String(setId)] = size;
  }

  return {
    ...fullRes,
    Ids: exact.Ids,
    SetIds: orderedSetIds,
    Hashes: exact.Hashes,
    SizeMap: sizeMap as unknown as Map<number, number>,
  };
};

let lastLoadedBeatmapsAt = 0;
const ensureBeatmapsLoaded = async () => {
  if (Date.now() - lastLoadedBeatmapsAt < 60 * 1000) return;
  await loadBeatmaps();
  lastLoadedBeatmapsAt = Date.now();
};

export const handleQuery = async (
  event: E,
  node: Node,
  limit?: number,
  order?: QueryOrder,
  collectorCategory?: string,
  force = false,
): Promise<DownloadDetails | string> => {
  currentQueryOrder = order;

  let queryNode = node;
  const collectorLabel = getCollectorCategoryLabel(collectorCategory);
  let collectorSetIds: number[] | undefined;
  if (collectorLabel) {
    try {
      collectorSetIds = await getCollectorCategorySetIds(collectorCategory);
      if (!collectorSetIds.length) throw new Error("No collector sets");
      queryNode = withPlaystyleExclusions(node);
    } catch {
      return `Could not load ${collectorLabel} maps from osu!Collector. Please try again.`;
    }
  }

  const body: { node: Node; by?: string; direction?: string; limit?: number; clientId: string } = { node: queryNode, ...order, clientId }
  if (limit) {
    body.limit = limit;
  }

  try {
    const key = filterCacheKey(queryNode, limit, order);
    const collectorKey = `${key}:collector:${collectorCategory || ""}`;
    let res: FilterResponseV2;
    const cachedCollector = filterCache.get(collectorKey);
    if (!force && collectorSetIds && cachedCollector && Date.now() - cachedCollector.at < FILTER_CACHE_TTL_MS) {
      res = cachedCollector.res;
    } else {
      const fullRes = await getFilterResult(body, key, force);
      res = collectorSetIds
        ? await getCollectorFilteredResult(queryNode, limit, order, fullRes, collectorSetIds)
        : fullRes;
      if (collectorSetIds) setFilterCache(collectorKey, res);
    }
    currentQueryResult = res;

    await ensureBeatmapsLoaded()
    let totalSize = 0;
    let totalSizeForce = 0;
    let sets = 0;
    const setsForce = res.SetIds.length;
    // Cards are one per set, so pagination must also count sets - otherwise a
    // 14-difficulty set collapses into one card and the page looks half empty.
    const beatmaps = setsForce;

    const map = new Map<string, number>(Object.entries(res.SizeMap));
    map.forEach((size, setIdString) => {
      const setId = Number(setIdString);
      totalSizeForce += size;

      if (!beatmapIds.has(setId)) {
        totalSize += size;
        sets++;
      }
    })

    currentDownloadDetails = {
      totalSize,
      totalSizeForce,
      sets,
      setsForce,
      beatmaps,
    }

    return currentDownloadDetails
  } catch (err: any) {
    const status = err?.response?.status;
    const unsupported = findUnsupportedFilterFields(node);
    if (status === 500 && unsupported.length > 0) {
      return `The selected server doesn't support these map-type filters yet: ${unsupported.join(", ")}. Remove them, or use an API/server that has the new filter support.`;
    }
    if (status) {
      return `Query failed (${status}). The server may be unavailable or rejected the filter.`;
    }
    return `Query failed: ${err?.message || "Unknown error"}`;
  }
};

let lastMetricsOk: [boolean, MetricsV2 | null] = [false, null];
export const handleGetMetrics = async () => {
  try {
    const res = await axios.get<MetricsV2>(`${serverUri}/v2/metrics`, { timeout: 10000 });
    if (res.status === 200 && res.data) {
      lastMetricsOk = [true, res.data];
      return lastMetricsOk;
    }
  } catch (err) {
    // keep last known good metrics on transient network errors
  }
  return lastMetricsOk;
};

const detailsCache = new Map<string, BeatmapDetails[]>();

// One POST to the details server, cached by the exact ID list. This is the only
// network call needed once the query result already contains the beatmap IDs.
const fetchDetailsByIds = async (ids: number[]): Promise<BeatmapDetails[]> => {
  if (!ids.length) return [];
  const cacheKey = ids.join(",");
  const cached = detailsCache.get(cacheKey);
  if (cached) return cached;
  const data = (
    await axios.post<BeatmapDetails[]>(`${serverUri}/beatmapDetails`, ids, { timeout: 30000 })
  ).data;
  if (data && data.length) {
    detailsCache.set(cacheKey, data);
    if (detailsCache.size > 60) {
      const oldest = detailsCache.keys().next().value;
      if (oldest) detailsCache.delete(oldest);
    }
  }
  return data || [];
};

const setFilterNode = (setIds: number[]): Node => ({
  id: "root",
  group: {
    connector: { type: "AND", not: [] },
    children: [{
      id: "page-sets",
      group: {
        connector: { type: "OR", not: [] },
        children: setIds.map((setId, i) => ({
          id: `set-${i}`,
          rule: { field: "SetId", value: String(setId), operator: "=", type: "Numeric" },
        })),
      },
    }],
  },
});

const fetchSetPage = async (setIds: number[], force = false) => {
  const node = setFilterNode(setIds);
  const body = { node, ...(currentQueryOrder || {}), clientId };
  const key = `page-sets:${JSON.stringify(currentQueryOrder || {})}:${setIds.join(",")}`;
  const result = await getFilterResult(body, key, force);
  return fetchDetailsByIds(result.Ids);
};

const detailsBySet = (details: BeatmapDetails[]) => {
  const bySet = new Map<number, BeatmapDetails[]>();
  for (const detail of details) {
    if (!Number.isFinite(detail?.SetId)) continue;
    const arr = bySet.get(detail.SetId) || [];
    arr.push(detail);
    bySet.set(detail.SetId, arr);
  }
  return bySet;
};

const fetchMissingSets = async (setIds: number[]): Promise<BeatmapDetails[]> => {
  const groups = await Promise.all(setIds.map(async (setId) => {
    try {
      return await fetchSetPage([setId], true);
    } catch {
      return [] as BeatmapDetails[];
    }
  }));
  return groups.reduce<BeatmapDetails[]>((acc, list) => acc.concat(list), []);
};

/**
 * Always fetch details for exactly the set IDs on the requested page.
 *
 * A previous optimization built a SetId -> difficulties map from a prefix of
 * the filter response's flat `Ids`. The server does not guarantee that `Ids`
 * follows `SetIds`, so early pages could contain only one or two sets while
 * later pages were nearly empty. Fetching the page's set IDs directly is the
 * only reliable source of truth. If the filter server still returns a partial
 * page, retry once and then query the missing sets individually before
 * rebuilding the result in the server's exact SetIds order.
 */
const fetchDetailsForSetIds = async (setPage: number[]): Promise<BeatmapDetails[]> => {
  const setIds = Array.from(new Set(setPage.filter((id) => Number.isFinite(id) && id > 0)));
  if (!setIds.length) return [];

  let details = await fetchSetPage(setIds);
  let found = detailsBySet(details);
  let missing = setIds.filter((setId) => !found.has(setId));
  if (missing.length) {
    details = await fetchSetPage(setIds, true);
    found = detailsBySet(details);
    missing = setIds.filter((setId) => !found.has(setId));
  }
  if (missing.length) {
    const extras = await fetchMissingSets(missing);
    details = [...details, ...extras];
    found = detailsBySet(details);
  }

  const seen = new Set<number>();
  return setIds.reduce<BeatmapDetails[]>((acc, setId) => {
    const details = (found.get(setId) || []).filter((detail) => {
      if (seen.has(detail.Id)) return false;
      seen.add(detail.Id);
      return true;
    });
    return acc.concat(details);
  }, []);
};

export const handleGetBeatmapDetails = async (event: E, page: number, pageSize: number) => {
  if (!currentQueryResult) return [];
  const start = (page - 1) * pageSize;
  const end = start + pageSize;
  const setIds = currentQueryResult.SetIds.slice(start, end);
  if (!setIds.length) return [];
  return fetchDetailsForSetIds(setIds);
};

export const handleGetMissingBeatmapSetIds = async (
  event: E,
  ownedSetIds: number[],
  cursor: number,
  limit = 60,
) => {
  if (!currentQueryResult) {
    return { setIds: [] as number[], nextCursor: 0, hasMore: false, scanned: 0 };
  }
  const owned = new Set(ownedSetIds.filter((id) => Number.isFinite(id)));
  const source = currentQueryResult.SetIds;
  const safeCursor = Math.max(0, Math.floor(Number(cursor) || 0));
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 60)));
  const setIds: number[] = [];
  let nextCursor = safeCursor;
  while (nextCursor < source.length && setIds.length < safeLimit) {
    const setId = source[nextCursor++];
    if (Number.isFinite(setId) && setId > 0 && !owned.has(setId)) {
      setIds.push(setId);
    }
  }
  return {
    setIds,
    nextCursor,
    hasMore: nextCursor < source.length,
    scanned: nextCursor,
  };
};

export const handleGetBeatmapDetailsBySetIds = async (event: E, setIds: number[]) => {
  const valid = Array.from(new Set(setIds.filter((id) => Number.isFinite(id) && id > 0))).slice(0, 100);
  return fetchDetailsForSetIds(valid);
};

export interface BeatmapPpInfo {
  minPp: number | null;
  maxPp: number | null;
  minStars: number | null;
  maxStars: number | null;
  rated: number;
  total: number;
}

const beatmapPpCache = new Map<string, Record<string, BeatmapPpInfo>>();

export interface BeatmapExactPpInfo {
  pp: number | null;
  stars: number | null;
}

// Exact per-difficulty PP from /v3/osu/pp/{beatmapId}/all. Unlike the set-level
// min/max endpoint, this is the real calculator output for that difficulty.
const exactBeatmapPpCache = new Map<number, { at: number; value: Record<string, BeatmapExactPpInfo> }>();
const EXACT_PP_TTL_MS = 60 * 60 * 1000;

export const handleGetBeatmapPpAll = async (
  event: E,
  beatmapIds: number[],
  force = false,
): Promise<Record<string, Record<string, BeatmapExactPpInfo>>> => {
  const valid = Array.from(new Set(beatmapIds.filter((id) => Number.isFinite(id) && id > 0))).slice(0, 100);
  if (!valid.length) return {};
  const out: Record<string, Record<string, BeatmapExactPpInfo>> = {};
  const pending: number[] = [];

  for (const id of valid) {
    const cached = exactBeatmapPpCache.get(id);
    if (!force && cached && Date.now() - cached.at < EXACT_PP_TTL_MS) {
      out[String(id)] = cached.value;
    } else {
      pending.push(id);
    }
  }

  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      const id = pending[cursor++];
      try {
        const res = await axios.get<any>(`${HINAMIZAWA_BASE}/v3/osu/pp/${id}/all`, {
          headers: { Accept: "application/json", "User-Agent": "osuarc/1.3.0" },
          timeout: 8000,
          validateStatus: (s) => s >= 200 && s < 300,
        });
        const mapped: Record<string, BeatmapExactPpInfo> = {};
        for (const [mod, value] of Object.entries<any>(res.data?.mods || {})) {
          mapped[mod] = {
            pp: typeof value?.pp === "number" && Number.isFinite(value.pp) ? value.pp : null,
            stars: typeof value?.stars === "number" && Number.isFinite(value.stars) ? value.stars : null,
          };
        }
        if (Object.keys(mapped).length) {
          exactBeatmapPpCache.set(id, { at: Date.now(), value: mapped });
          out[String(id)] = mapped;
        }
      } catch {
        // Leave this beatmap out; the UI keeps it in a loading state until a retry.
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(8, pending.length) }, () => worker()));
  return out;
};

/**
 * Fetch PP for a whole page of beatmap sets in a single Hinamizawa request.
 * /v3/osu/pp/sets is set-keyed and reads local storage only, so a page costs one
 * cheap call. Bounds are null (never 0) when a set is held but not priced yet.
 */
export const handleGetBeatmapPp = async (event: E, setIds: number[], mods = "NM"): Promise<Record<string, BeatmapPpInfo>> => {
  const valid = Array.from(new Set(setIds.filter((id) => Number.isFinite(id) && id > 0))).slice(0, 100);
  if (!valid.length) return {};
  const safeMods = /^[A-Z]{1,8}$/.test(mods) ? mods : "NM";
  const cacheKey = `${safeMods}:${valid.slice().sort((a, b) => a - b).join(",")}`;
  const cached = beatmapPpCache.get(cacheKey);
  if (cached) return cached;

  try {
    const res = await axios.get(`${HINAMIZAWA_BASE}/v3/osu/pp/sets`, {
      params: { ids: valid.join(","), mods: safeMods, mode: -1 },
      headers: { Accept: "application/json", "User-Agent": "osuarc/1.3.0" },
      timeout: 6000,
      validateStatus: (s) => s >= 200 && s < 300,
    });
    const raw: any = res.data?.results || {};
    const mapped: Record<string, BeatmapPpInfo> = {};
    for (const [id, value] of Object.entries<any>(raw)) {
      mapped[id] = {
        minPp: typeof value?.min_pp === "number" ? value.min_pp : null,
        maxPp: typeof value?.max_pp === "number" ? value.max_pp : null,
        minStars: typeof value?.min_stars === "number" ? value.min_stars : null,
        maxStars: typeof value?.max_stars === "number" ? value.max_stars : null,
        rated: Number(value?.rated || 0),
        total: Number(value?.total || 0),
      };
    }
    // Never cache an empty response - the API can intermittently return nothing.
    if (Object.keys(mapped).length > 0) beatmapPpCache.set(cacheKey, mapped);
    return mapped;
  } catch {
    return {};
  }
};

// Real per-difficulty PP (+ mod star rating) at an arbitrary accuracy, from Hinamizawa's pp-calc
// (rosu-pp engine). No approximation: this is the same calculator the site uses.
export interface BeatmapCalcInfo {
  pp: number | null;
  stars: number | null;
}
const accuracyPpCache = new Map<string, BeatmapCalcInfo | null>();

const baseStarCache = new Map<number, number | null>();

const fetchBaseStars = async (id: number): Promise<number | null> => {
  if (baseStarCache.has(id)) return baseStarCache.get(id)!;
  try {
    const res = await axios.get<any>(`${HINAMIZAWA_BASE}/api/v2/b/${id}`, {
      headers: { Accept: "application/json", "User-Agent": "osuarc/1.3.0" },
      timeout: 8000,
    });
    const sr = Number(res.data?.difficulty_rating);
    const value = Number.isFinite(sr) && sr > 0 ? sr : null;
    baseStarCache.set(id, value);
    return value;
  } catch {
    return null;
  }
};

export const handleGetAccuracyPp = async (event: E, beatmapId: number, accuracy: number, mods = "NM"): Promise<BeatmapCalcInfo | null> => {
  const id = Math.round(Number(beatmapId));
  const acc = Math.min(100, Math.max(0, Number(accuracy)));
  if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(acc)) return null;
  const safeMods = /^[A-Z]{1,8}$/.test(mods) ? mods : "NM";
  const key = `${id}:${acc}:${safeMods}`;
  if (accuracyPpCache.has(key)) return accuracyPpCache.get(key)!;
  try {
    const res = await axios.get<any>(`${HINAMIZAWA_BASE}/v3/osu/pp-calc/${id}`, {
      params: { accuracy: acc, mods: safeMods, mode: 0 },
      headers: { Accept: "application/json", "User-Agent": "osuarc/1.3.0" },
      timeout: 8000,
    });
    const ppNum = Number(res.data?.pp?.total);
    let starsNum = Number(res.data?.difficulty?.stars);
    // For no-star-changing mods, prefer official beatmap difficulty_rating (matches in-game).
    const hasStarMod = /HR|DT|HT|NC|EZ/.test(safeMods);
    if (!hasStarMod) {
      const base = await fetchBaseStars(id);
      if (typeof base === "number") starsNum = base;
    }
    const value: BeatmapCalcInfo = {
      pp: Number.isFinite(ppNum) && ppNum >= 0 ? ppNum : null,
      stars: Number.isFinite(starsNum) && starsNum > 0 ? starsNum : null,
    };
    if (value.pp !== null || value.stars !== null) accuracyPpCache.set(key, value);
    return value;
  } catch {
    return null;
  }
};

const coverDataCache = new Map<number, string>();

const fetchCoverDataUrl = async (setId: number, preferred?: string): Promise<string> => {
  if (coverDataCache.has(setId)) return coverDataCache.get(setId)!;
  const urls = [preferred, `https://assets.ppy.sh/beatmaps/${setId}/covers/card.jpg`, `https://b.ppy.sh/thumb/${setId}l.jpg`].filter((u): u is string => !!u);
  for (const url of Array.from(new Set(urls))) {
    try {
      const res = await axios.get<ArrayBuffer>(url, { responseType: "arraybuffer", timeout: 10000, headers: { "User-Agent": "osuarc" }, validateStatus: (s) => s >= 200 && s < 400 });
      const ct = String(res.headers?.["content-type"] || "image/jpeg").split(";")[0];
      if (!ct.startsWith("image/")) continue;
      const buf = Buffer.from(res.data as any);
      if (!buf.length) continue;
      const dataUrl = `data:${ct};base64,${buf.toString("base64")}`;
      coverDataCache.set(setId, dataUrl);
      return dataUrl;
    } catch { /* try next */ }
  }
  coverDataCache.set(setId, "");
  return "";
};

const mapOsuSet = (set: any): OsuHomeBeatmap => {
  const diffs = Array.isArray(set?.beatmaps) ? set.beatmaps : [];
  const top = diffs.reduce((a: any, b: any) => (Number(b?.difficulty_rating || 0) > Number(a?.difficulty_rating || 0) ? b : a), diffs[0] || {});
  const setId = Number(set?.id || 0);
  return {
    setId,
    title: String(set?.title || "Unknown title"),
    artist: String(set?.artist || "Unknown artist"),
    creator: String(set?.creator || "Unknown mapper"),
    cover: String(set?.covers?.card || set?.covers?.["card@2x"] || set?.covers?.cover || (setId ? `https://assets.ppy.sh/beatmaps/${setId}/covers/card.jpg` : "")),
    stars: Number(top?.difficulty_rating || 0),
    playCount: Number(set?.play_count || 0),
    favouriteCount: Number(set?.favourite_count || 0),
    lastUpdated: String(set?.last_updated || ""),
    status: String(set?.status || ""),
  };
};

const withTimeoutRetry = async <T>(fn: () => Promise<T>, attempts = 1): Promise<T> => {
  let lastErr: any;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) { lastErr = e; }
  }
  throw lastErr;
};

const fetchTextViaElectronNet = async (url: string, headers: Record<string, string>, timeout = 15000): Promise<string> => {
  const net = getElectronNet();
  if (!net) throw new Error("electron net unavailable");
  if (typeof net.fetch === "function") {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : undefined;
    const timer = setTimeout(() => ctrl?.abort(), timeout);
    try {
      const r = await net.fetch(url, { headers, signal: ctrl?.signal as any });
      const body = await r.text();
      if (!r.ok) throw new Error(`status ${r.status} for ${url}`);
      return body;
    } finally { clearTimeout(timer); }
  }
  if (!net.request) throw new Error("electron net.request unavailable");
  return await new Promise<string>((resolve, reject) => {
    const req = net.request(url);
    Object.entries(headers).forEach(([k, v]) => req.setHeader(k, v));
    let body = "";
    const timer = setTimeout(() => { try { req.abort(); } catch {} reject(new Error(`timeout ${url}`)); }, timeout);
    req.on("response", (res: any) => {
      const status = Number(res.statusCode || 0);
      res.on("data", (chunk: any) => { body += chunk.toString(); });
      res.on("end", () => { clearTimeout(timer); status >= 200 && status < 300 ? resolve(body) : reject(new Error(`status ${status} for ${url}`)); });
      res.on("error", (e: any) => { clearTimeout(timer); reject(e); });
    });
    req.on("error", (e: any) => { clearTimeout(timer); reject(e); });
    req.end();
  });
};

const fetchTextViaNode = async (url: string, headers: Record<string, string>, timeout = 15000, redirects = 3): Promise<string> => {
  const gFetch = (globalThis as any).fetch;
  if (typeof gFetch === "function") {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : undefined;
    const timer = setTimeout(() => ctrl?.abort(), timeout);
    try {
      const r = await gFetch(url, { headers, signal: ctrl?.signal });
      const body = await r.text();
      if (!r.ok) throw new Error(`status ${r.status} for ${url}`);
      return body;
    } finally { clearTimeout(timer); }
  }
  const mod = url.startsWith("https:") ? require("https") : require("http");
  return await new Promise<string>((resolve, reject) => {
    const req = mod.get(url, { headers, timeout }, (res: any) => {
      const status = Number(res.statusCode || 0);
      const loc = res.headers?.location;
      if (status >= 300 && status < 400 && loc && redirects > 0) {
        res.resume();
        const next = new URL(loc, url).toString();
        fetchTextViaNode(next, headers, timeout, redirects - 1).then(resolve, reject);
        return;
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c: any) => { body += c; });
      res.on("end", () => status >= 200 && status < 300 ? resolve(body) : reject(new Error(`status ${status} for ${url}`)));
    });
    req.on("timeout", () => { try { req.destroy(); } catch {} reject(new Error(`timeout ${url}`)); });
    req.on("error", reject);
  });
};

const fetchTextViaHiddenWindow = async (url: string, timeout = 25000): Promise<string> => {
  const electron = getElectron();
  const BrowserWindow = electron?.BrowserWindow;
  if (!BrowserWindow) throw new Error("BrowserWindow unavailable");
  return await new Promise<string>((resolve, reject) => {
    const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
    let done = false;
    const finish = (err?: any, value?: string) => {
      if (done) return; done = true;
      clearTimeout(timer);
      try { if (!win.isDestroyed()) win.destroy(); } catch {}
      err ? reject(err) : resolve(value || "");
    };
    const timer = setTimeout(() => finish(new Error(`timeout ${url}`)), timeout);
    win.webContents.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36");
    win.webContents.on("did-fail-load", (_e: any, code: number, desc: string) => {
      if (code === -3) return; // aborted/redirect noise
      finish(new Error(`load failed ${code} ${desc}`));
    });
    win.webContents.on("did-finish-load", async () => {
      try {
        for (let i = 0; i < 30; i++) {
          if (done) return;
          const jsonText = await win.webContents.executeJavaScript(
            "(() => { const el = document.getElementById('json-beatmaps'); return el ? el.textContent : ''; })()",
            true
          ).catch(() => "");
          if (typeof jsonText === "string" && jsonText.length > 20) {
            return finish(undefined, `<script id="json-beatmaps" type="application/json">${jsonText}</script>`);
          }
          await new Promise((r) => setTimeout(r, 400));
        }
        const html = await win.webContents.executeJavaScript("document.documentElement.outerHTML", true).catch(() => "");
        finish(undefined, String(html || ""));
      } catch (e) { finish(e); }
    });
    win.loadURL(url).catch(finish);
  });
};

const fetchOsuListingPage = async (path: string): Promise<OsuHomeBeatmap[]> => {
  const url = `https://osu.ppy.sh${path}`;
  const headers = {
    Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
  };

  let html = "";
  const errors: string[] = [];
  for (const attempt of [
    () => withTimeoutRetry(() => axios.get(url, { headers, timeout: 7000, responseType: "text", transformResponse: [(d) => d] }).then((r: any) => typeof r.data === "string" ? r.data : JSON.stringify(r.data || ""))),
    () => withTimeoutRetry(() => fetchTextViaElectronNet(url, headers, 7000)),
    () => withTimeoutRetry(() => fetchTextViaNode(url, headers, 7000)),
  ]) {
    try { html = await attempt(); if (html) break; }
    catch (e: any) { errors.push(e?.message || String(e)); }
  }
  if (!html) throw new Error(`osu listing fetch failed for ${path}: ${errors.join(" | ")}`);

  const m = html.match(/<script id="json-beatmaps"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`json-beatmaps not found for ${path}`);
  const json = JSON.parse(m[1]);
  const sets = Array.isArray(json?.beatmapsets) ? json.beatmapsets : (Array.isArray(json) ? json : []);
  return sets.map(mapOsuSet).filter((bm: OsuHomeBeatmap) => bm.setId > 0);
};

const fetchOsuSearch = async (params: Record<string, any>, cursorString?: string): Promise<{ maps: OsuHomeBeatmap[]; cursorString?: string }> => {
  const reqParams: any = { nsfw: true, ...params };
  if (cursorString) reqParams.cursor_string = cursorString;
  const res = await axios.get(`https://osu.ppy.sh/beatmapsets/search`, {
    params: reqParams,
    headers: { Accept: "application/json", "User-Agent": "osuarc" },
    timeout: 15000,
  });
  const sets = Array.isArray(res.data?.beatmapsets) ? res.data.beatmapsets : [];
  const maps = sets.map(mapOsuSet).filter((m: OsuHomeBeatmap) => m.setId > 0);
  return { maps, cursorString: res.data?.cursor_string || undefined };
};

const hinamizawaSetCountCache = new Map<number, { favouriteCount: number; playCount: number }>();

const fetchHinamizawaSetCounts = async (setId: number): Promise<{ favouriteCount: number; playCount: number } | null> => {
  if (!setId) return null;
  if (hinamizawaSetCountCache.has(setId)) return hinamizawaSetCountCache.get(setId)!;
  try {
    const res = await axios.get(`${HINAMIZAWA_BASE}/api/get_beatmaps`, {
      params: { s: setId },
      headers: { Accept: "application/json", "User-Agent": "osuarc" },
      timeout: 6000,
      validateStatus: (s) => s >= 200 && s < 500,
    });
    if (res.status < 200 || res.status >= 300 || !Array.isArray(res.data) || res.data.length === 0) return null;
    const favouriteCount = Number(res.data[0]?.favourite_count || 0);
    const playCount = res.data.reduce((acc: number, row: any) => acc + Number(row?.playcount || 0), 0);
    const counts = {
      favouriteCount: Number.isFinite(favouriteCount) ? favouriteCount : 0,
      playCount: Number.isFinite(playCount) ? playCount : 0,
    };
    hinamizawaSetCountCache.set(setId, counts);
    return counts;
  } catch {
    return null;
  }
};

const enrichHinamizawaCounts = async (maps: OsuHomeBeatmap[]): Promise<OsuHomeBeatmap[]> => {
  return await Promise.all(maps.map(async (m) => {
    if (!m?.setId) return m;
    if (m.favouriteCount > 0 || m.playCount > 0) return m;
    const counts = await fetchHinamizawaSetCounts(m.setId);
    if (!counts) return m;
    return {
      ...m,
      favouriteCount: counts.favouriteCount > 0 ? counts.favouriteCount : m.favouriteCount,
      playCount: counts.playCount > 0 ? counts.playCount : m.playCount,
    };
  }));
};

const mapHinamizawaSet = (set: any): OsuHomeBeatmap => {
  const children = Array.isArray(set?.ChildrenBeatmaps) ? set.ChildrenBeatmaps : [];
  const stars = children.reduce((max: number, c: any) => Math.max(max, Number(c?.DifficultyRating || 0)), 0);
  const setId = Number(set?.SetID || 0);
  const statusNum = Number(set?.RankedStatus);
  const status =
    statusNum === 1 ? "ranked" :
    statusNum === 2 ? "approved" :
    statusNum === 3 ? "qualified" :
    statusNum === 4 ? "loved" :
    statusNum === 0 ? "pending" :
    statusNum === -1 ? "wip" :
    statusNum === -2 ? "graveyard" : "";
  return {
    setId,
    title: String(set?.Title || "Unknown title"),
    artist: String(set?.Artist || "Unknown artist"),
    creator: String(set?.Creator || "Unknown mapper"),
    cover: setId ? `https://assets.ppy.sh/beatmaps/${setId}/covers/card.jpg` : "",
    stars,
    playCount: 0,
    favouriteCount: 0,
    lastUpdated: String(set?.LastUpdate || ""),
    status,
  };
};

const fetchHinamizawaSearch = async (params: Record<string, string | number | undefined>): Promise<OsuHomeBeatmap[]> => {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === "") continue;
    query.set(k, String(v));
  }
  const url = `${HINAMIZAWA_BASE}/api/search?${query.toString()}`;
  const res = await axios.get(url, {
    headers: { Accept: "application/json", "User-Agent": "osuarc" },
    timeout: 8000,
    validateStatus: (s) => s >= 200 && s < 500,
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`hinamizawa search ${res.status}: ${typeof res.data === "string" ? res.data.slice(0, 120) : JSON.stringify(res.data).slice(0, 120)}`);
  }
  const sets = Array.isArray(res.data) ? res.data : [];
  return sets.map(mapHinamizawaSet).filter((m) => m.setId > 0);
};

const pickUniqueMaps = async (params: Record<string, any>, exclude: Set<number>, count = 3): Promise<OsuHomeBeatmap[]> => {
  const picked: OsuHomeBeatmap[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 4 && picked.length < count; page++) {
    const { maps, cursorString } = await fetchOsuSearch(params, cursor).catch(() => ({ maps: [] as OsuHomeBeatmap[], cursorString: undefined }));
    for (const m of maps) {
      if (picked.length >= count) break;
      if (exclude.has(m.setId)) continue;
      exclude.add(m.setId);
      picked.push(m);
    }
    if (!cursorString || cursorString === cursor) break;
    cursor = cursorString;
  }
  return picked;
};

const withCovers = async (maps: OsuHomeBeatmap[]) => maps;

const pickUniqueFromMaps = (maps: OsuHomeBeatmap[], exclude: Set<number>, count: number): OsuHomeBeatmap[] => {
  const picked: OsuHomeBeatmap[] = [];
  for (const m of maps) {
    if (picked.length >= count) break;
    if (!m?.setId || exclude.has(m.setId)) continue;
    exclude.add(m.setId);
    picked.push(m);
  }
  return picked;
};

const withTimeout = async <T>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const fetchHomeSection = async (
  path: string,
  searchFallback: Record<string, any>,
  hinamizawaParams: Record<string, string | number | undefined>,
  exclude: Set<number>,
  count = 3
): Promise<OsuHomeBeatmap[]> => {
  // 1) Hinamizawa first: fast, accurate sort semantics for Most Played/Popular/New.
  const hinamizawaMaps = await withTimeout(fetchHinamizawaSearch(hinamizawaParams), 9000, `hinamizawa ${path}`).catch((e) => {
    console.warn(`[osu-home] hinamizawa failed ${path}:`, e?.message || e);
    return [] as OsuHomeBeatmap[];
  });
  const hinamizawaPicked = pickUniqueFromMaps(hinamizawaMaps, exclude, count);
  if (hinamizawaPicked.length >= count) return withCovers(await enrichHinamizawaCounts(hinamizawaPicked.slice(0, count)));

  // 2) Exact osu! listing page if mirror is insufficient.
  const listingMaps = await withTimeout(fetchOsuListingPage(path), 8000, `osu listing ${path}`).catch((e) => {
    console.warn(`[osu-home] listing page failed ${path}:`, e?.message || e);
    return [] as OsuHomeBeatmap[];
  });
  const listingPicked = pickUniqueFromMaps(listingMaps, exclude, count - hinamizawaPicked.length);
  const combined = [...hinamizawaPicked, ...listingPicked];
  if (combined.length >= count) return withCovers(await enrichHinamizawaCounts(combined.slice(0, count)));

  // 3) Last-resort osu! search fallback.
  console.warn(`[osu-home] falling back to osu search API for ${path}`);
  const extra = await withTimeout(pickUniqueMaps(searchFallback, exclude, count - combined.length), 8000, `osu search ${path}`).catch(() => [] as OsuHomeBeatmap[]);
  return withCovers(await enrichHinamizawaCounts([...combined, ...extra].slice(0, count)));
};

export const handleGetOsuHomeMaps = async () => {
  // Fast/accurate source first: Hinamizawa sort endpoints. osu! listing/search remain fallbacks.
  const [played, popular, recent] = await Promise.all([
    fetchHomeSection("/beatmapsets?sort=plays_desc", { sort: "plays_desc" }, { sort: "plays:desc", amount: 8 }, new Set<number>(), 3).catch(() => []),
    fetchHomeSection("/beatmapsets?sort=favourites_desc", { sort: "favourites_desc" }, { sort: "favourites:desc", amount: 8 }, new Set<number>(), 3).catch(() => []),
    fetchHomeSection("/beatmapsets", {}, { sort: "ranked_date:desc", status: "1,2,3,4", amount: 8 }, new Set<number>(), 3).catch(() => []),
  ]);

  const usedSetIds = new Set<number>();
  const uniqueSection = async (
    initialMaps: OsuHomeBeatmap[],
    path: string,
    searchFallback: Record<string, any>,
    hinamizawaParams: Record<string, string | number | undefined>,
  ) => {
    const selected: OsuHomeBeatmap[] = [];
    for (const map of initialMaps) {
      if (selected.length === 3) break;
      if (!map.setId || usedSetIds.has(map.setId)) continue;
      usedSetIds.add(map.setId);
      selected.push(map);
    }

    if (selected.length < 3) {
      const additionalMaps = await fetchHomeSection(
        path,
        searchFallback,
        hinamizawaParams,
        usedSetIds,
        3 - selected.length,
      ).catch(() => [] as OsuHomeBeatmap[]);
      selected.push(...additionalMaps);
    }
    return selected;
  };

  const uniquePopular = await uniqueSection(
    popular,
    "/beatmapsets?sort=favourites_desc",
    { sort: "favourites_desc" },
    { sort: "favourites:desc", amount: 8 },
  );
  const uniquePlayed = await uniqueSection(
    played,
    "/beatmapsets?sort=plays_desc",
    { sort: "plays_desc" },
    { sort: "plays:desc", amount: 8 },
  );
  const uniqueRecent = await uniqueSection(
    recent,
    "/beatmapsets",
    {},
    { sort: "ranked_date:desc", status: "1,2,3,4", amount: 8 },
  );

  return { popular: uniquePopular, played: uniquePlayed, recent: uniqueRecent };
};

export const clearQueryFilterCaches = () => {
  filterCache.clear();
  filterInFlight.clear();
};

export const clearQueryMapCaches = () => {
  detailsCache.clear();
  beatmapPpCache.clear();
  exactBeatmapPpCache.clear();
  accuracyPpCache.clear();
  hinamizawaSetCountCache.clear();
};

export const clearQueryCoverCache = () => {
  coverDataCache.clear();
};

export const clearQueryCaches = () => {
  clearQueryFilterCaches();
  clearQueryMapCaches();
  clearQueryCoverCache();
  clearVideoCaches();
};





