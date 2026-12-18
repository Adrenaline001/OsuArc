import axios from "axios";
import crypto from "crypto";
import { app } from "electron";
import settings from "electron-settings";
import fs from "fs";
import path from "path";
import { normalizeOsuPath } from "../settings";
import { E } from "./main";
import { getOsuConfigPaths } from "./skins";

export interface OsuProfileScore {
  beatmapId: number;
  setId: number;
  title: string;
  artist: string;
  version: string;
  stars: number | null;
  pp: number | null;
  rank: string;
  accuracy: number;
  combo: number;
  miss: number;
  mods: string[];
  modsBits: number;
  mapPp: number | null;
  playPp: number | null;
  date: string;
}

export interface OsuProfile {
  username: string;
  userId: number;
  country: string;
  mode: number;
  pp: number;
  level: number;
  accuracy: number;
  globalRank: number | null;
  countryRank: number | null;
  playCount: number;
  totalScore: number;
  rankedScore: number;
  topPlays: OsuProfileScore[];
  recentPlays: OsuProfileScore[];
  /** beatmapId -> grade for a much wider set of played maps (Map Search cards). */
  playRanks: Record<string, string>;
  /** beatmapId -> mods used for that grade, e.g. "HDDT" or "NM". */
  playRankMods: Record<string, string>;
  fetchedAt: string;
}

export type OsuProfileResult =
  | { ok: true; profile: OsuProfile }
  | { ok: false; error: string };

type BeatmapInfo = { setId: number; title: string; artist: string; version: string; stars: number | null };

const API_BASE = "https://osu.ppy.sh/api";
const FILTER_BASE = "https://v2.nzbasic.com";
const MIRROR_BASE = "https://mirror.hinamizawa.ai";
const PROFILE_CACHE_TTL_MS = 60 * 1000;
const PROFILE_CACHE_VERSION = 2;
const PLAYED_RANK_CACHE_VERSION = 2;
const BEATMAP_CACHE_TTL_MS = 60 * 60 * 1000;
const PROFILE_CACHE_FILE = path.join(app.getPath("userData"), "osu-profile-cache.json");
const PLAYED_RANKS_CACHE_FILE = path.join(app.getPath("userData"), "osu-played-ranks-cache.json");
const LEGACY_KEY_PATTERN = /^[a-f0-9]{40}$/i;
const VALID_MODES = new Set([0, 1, 2, 3]);

// Caches are keyed by a one-way signature so no account key or username is
// ever written to disk.
const accountSignature = (username: string, key: string) =>
  crypto.createHash("sha256").update(`${username.toLowerCase()}\u0000${key}`).digest("hex").slice(0, 16);

const normalizeMode = (value: unknown): number => {
  const parsed = Math.trunc(Number(value));
  return VALID_MODES.has(parsed) ? parsed : 0;
};

type CachedProfileValue = Omit<OsuProfile, "username">;
type CachedProfile = { version: number; sig: string; at: number; value: CachedProfileValue };

const dropStaleCacheFile = (file: string) => {
  try {
    fs.unlinkSync(file);
  } catch {
    // Nothing to remove.
  }
};

const loadProfileCache = (): CachedProfile | null => {
  try {
    const parsed = JSON.parse(fs.readFileSync(PROFILE_CACHE_FILE, "utf8"));
    if (
      parsed && parsed.version === PROFILE_CACHE_VERSION &&
      typeof parsed.sig === "string" &&
      Number.isFinite(parsed.at) && parsed.value && typeof parsed.value === "object"
    ) {
      return parsed as CachedProfile;
    }
  } catch {
    // Missing or invalid cache is fine; the first live fetch will create it.
  }
  dropStaleCacheFile(PROFILE_CACHE_FILE);
  return null;
};

type PlayedRankEntry = { at: number; rank: string | null; mods: string };
type PlayedRankCache = { version: number; sig: string; entries: Record<string, PlayedRankEntry> };

const loadPlayedRankCache = (): PlayedRankCache => {
  try {
    const parsed = JSON.parse(fs.readFileSync(PLAYED_RANKS_CACHE_FILE, "utf8"));
    if (
      parsed && parsed.version === PLAYED_RANK_CACHE_VERSION &&
      typeof parsed.sig === "string" &&
      parsed.entries && typeof parsed.entries === "object" && !Array.isArray(parsed.entries)
    ) {
      return parsed as PlayedRankCache;
    }
  } catch {
    // Missing or invalid cache is fine; the first live fetch will create it.
  }
  dropStaleCacheFile(PLAYED_RANKS_CACHE_FILE);
  return { version: PLAYED_RANK_CACHE_VERSION, sig: "", entries: {} };
};

let profileCache: CachedProfile | null = loadProfileCache();
let playedRankCache: PlayedRankCache = loadPlayedRankCache();
let apiRateLimitedUntil = 0;
const profileRequests = new Map<string, Promise<OsuProfile>>();
const beatmapCache = new Map<number, { at: number; value: BeatmapInfo }>();
const mapPpCache = new Map<string, { at: number; value: number | null }>();
const playPpCache = new Map<string, { at: number; value: number | null }>();

const persistProfileCache = () => {
  if (!profileCache) return;
  try {
    const value = { ...profileCache.value } as Record<string, unknown>;
    delete value.username;
    fs.writeFileSync(PROFILE_CACHE_FILE, JSON.stringify({
      version: PROFILE_CACHE_VERSION,
      sig: profileCache.sig,
      at: profileCache.at,
      value,
    }));
  } catch {
    // Cache persistence is best-effort; live refresh still works without it.
  }
};

const persistPlayedRankCache = () => {
  try {
    const entries = Object.entries(playedRankCache.entries);
    if (entries.length > 4000) {
      entries.sort((a, b) => a[1].at - b[1].at);
      playedRankCache.entries = Object.fromEntries(entries.slice(entries.length - 4000));
    }
    fs.writeFileSync(PLAYED_RANKS_CACHE_FILE, JSON.stringify(playedRankCache));
  } catch {
    // Best-effort only; live lookups still work without persistence.
  }
};

const cacheIsFresh = (entry: { at: number; value: number | null } | undefined) =>
  !!entry && Date.now() - entry.at < (entry.value === null ? 60 * 1000 : BEATMAP_CACHE_TTL_MS);

const canonicalPpMods = (mods: string[]): string => {
  const available = new Set(mods);
  if (available.has("DT")) available.delete("HT");
  if (available.has("EZ")) available.delete("HR");
  return ["EZ", "HD", "HR", "DT", "FL", "HT"].filter((mod) => available.has(mod)).join("") || "NM";
};

const MOD_FLAGS: Array<[number, string]> = [
  [0, "NF"], [1, "EZ"], [2, "TD"], [3, "HD"], [4, "HR"], [5, "SD"],
  [6, "DT"], [7, "RX"], [8, "HT"], [9, "NC"], [10, "FL"], [11, "AT"],
  [12, "SO"], [13, "AP"], [14, "PF"], [15, "K1"], [16, "K2"], [17, "K3"],
  [18, "K4"], [19, "K5"], [20, "K6"], [21, "K7"], [22, "K8"], [23, "KM"],
  [24, "FI"], [25, "RD"], [26, "CN"], [27, "TG"], [28, "V2"], [29, "K9"],
  [30, "K10"],
];

const decodeMods = (bits: number): string[] => {
  const value = Math.trunc(numberValue(bits));
  if (!Number.isFinite(value) || value <= 0) return [];
  return MOD_FLAGS
    .filter(([bit]) => value % (2 ** (bit + 1)) >= 2 ** bit)
    .map(([, label]) => label);
};

// Show the mods actually used on the score, with NC/PF replacing DT/SD.
const formatScoreMods = (mods: string[]): string => {
  const available = new Set(mods);
  if (available.has("NC")) available.delete("DT");
  if (available.has("PF")) available.delete("SD");
  return MOD_FLAGS
    .map(([, label]) => label)
    .filter((label) => available.has(label))
    .join("") || "NM";
};

const numberValue = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const readOsuUsername = async (): Promise<string> => {
  const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
  if (!osuDir) return "";
  const configs = await getOsuConfigPaths(osuDir);
  for (const configPath of configs) {
    const text = await fs.promises.readFile(configPath, "utf8").catch(() => "");
    const line = text.replace(/^\uFEFF/, "").split(/\r?\n/).find((entry) => /^Username\s*=/i.test(entry));
    if (line) return line.replace(/^Username\s*=\s*/i, "").trim();
  }
  return "";
};

const fetchBeatmapInfo = async (beatmapId: number): Promise<BeatmapInfo> => {
  const fallback: BeatmapInfo = { setId: 0, title: `Beatmap ${beatmapId}`, artist: "", version: "", stars: null };
  const cached = beatmapCache.get(beatmapId);
  if (cached && Date.now() - cached.at < BEATMAP_CACHE_TTL_MS) return cached.value;
  try {
    const response = await axios.get<any[]>(`${MIRROR_BASE}/api/get_beatmaps`, {
      params: { b: beatmapId },
      timeout: 7000,
      headers: { Accept: "application/json", "User-Agent": "osuarc" },
      validateStatus: (status) => status >= 200 && status < 500,
    });
    const row = Array.isArray(response.data) ? response.data[0] : null;
    if (!row) return fallback;
    const value: BeatmapInfo = {
      setId: numberValue(row.beatmapset_id),
      title: String(row.title || ""),
      artist: String(row.artist || ""),
      version: String(row.version || ""),
      stars: row.difficultyrating == null ? null : numberValue(row.difficultyrating),
    };
    if (value.title) beatmapCache.set(beatmapId, { at: Date.now(), value });
    return value.title ? value : fallback;
  } catch {
    return fallback;
  }
};

// The old profile fetch called /api/get_beatmaps once per score; one of those
// calls can take 5+ seconds. The filter server returns all of them in one POST.
const fetchBeatmapInfos = async (beatmapIds: number[]): Promise<Map<number, BeatmapInfo>> => {
  const infos = new Map<number, BeatmapInfo>();
  const pending: number[] = [];
  for (const id of beatmapIds) {
    const cached = beatmapCache.get(id);
    if (cached && Date.now() - cached.at < BEATMAP_CACHE_TTL_MS) infos.set(id, cached.value);
    else pending.push(id);
  }
  if (!pending.length) return infos;

  let rows: any[] = [];
  try {
    const response = await axios.post<any[]>(`${FILTER_BASE}/beatmapDetails`, pending, {
      timeout: 8000,
      headers: { Accept: "application/json", "User-Agent": "osuarc" },
    });
    if (Array.isArray(response.data)) rows = response.data;
  } catch {
    // Fall back to the mirror endpoint below if the batch endpoint is down.
  }

  const rowsById = new Map<number, any>();
  for (const row of rows) {
    const id = numberValue(row?.Id);
    if (id > 0) rowsById.set(id, row);
  }

  await Promise.all(pending.map(async (id) => {
    const row = rowsById.get(id);
    if (row && row.Title) {
      const value: BeatmapInfo = {
        setId: numberValue(row.SetId),
        title: String(row.Title),
        artist: String(row.Artist || ""),
        version: String(row.Version || ""),
        stars: row.Stars == null ? null : numberValue(row.Stars),
      };
      beatmapCache.set(id, { at: Date.now(), value });
      infos.set(id, value);
      return;
    }
    infos.set(id, await fetchBeatmapInfo(id));
  }));

  return infos;
};

const fetchPlayPp = async (score: OsuProfileScore, mode: number): Promise<number | null> => {
  const mods = canonicalPpMods(score.mods);
  const key = `${mode}:${score.beatmapId}:${score.accuracy.toFixed(2)}:${score.combo}:${score.miss}:${mods}`;
  const cached = playPpCache.get(key);
  if (cacheIsFresh(cached)) return cached!.value;
  try {
    const response = await axios.get<any>(`${MIRROR_BASE}/v3/osu/pp-calc/${score.beatmapId}`, {
      params: {
        accuracy: Number(score.accuracy.toFixed(2)),
        combo: Math.max(0, Math.round(score.combo)),
        misses: Math.max(0, Math.round(score.miss)),
        mods,
        mode,
      },
      timeout: 8000,
      headers: { Accept: "application/json", "User-Agent": "osuarc" },
    });
    const pp = Number(response.data?.pp?.total);
    const value = Number.isFinite(pp) && pp >= 0 ? pp : null;
    playPpCache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    playPpCache.set(key, { at: Date.now(), value: null });
    return null;
  }
};

const fetchMapPp = async (scores: OsuProfileScore[], mode: number): Promise<void> => {
  const pending = new Map<string, { beatmapId: number; mods: string }>();
  for (const score of scores) {
    const mods = canonicalPpMods(score.mods);
    const key = `${mode}:${score.beatmapId}:${mods}`;
    if (score.beatmapId > 0 && !cacheIsFresh(mapPpCache.get(key))) pending.set(key, { beatmapId: score.beatmapId, mods });
  }
  await Promise.all(Array.from(pending.entries()).map(async ([key, { beatmapId, mods }]) => {
    try {
      const response = await axios.get<any>(`${MIRROR_BASE}/v3/osu/pp/${beatmapId}/all`, {
        params: { mode },
        timeout: 8000,
        headers: { Accept: "application/json", "User-Agent": "osuarc" },
      });
      const pp = Number(response.data?.mods?.[mods]?.pp);
      const value = Number.isFinite(pp) && pp >= 0 ? pp : null;
      mapPpCache.set(key, { at: Date.now(), value });
    } catch {
      mapPpCache.set(key, { at: Date.now(), value: null });
    }
  }));
  for (const score of scores) {
    score.mapPp = mapPpCache.get(`${mode}:${score.beatmapId}:${canonicalPpMods(score.mods)}`)?.value ?? null;
  }
};

const toScore = (row: any, info: BeatmapInfo): OsuProfileScore => {
  const count300 = numberValue(row?.count300);
  const count100 = numberValue(row?.count100);
  const count50 = numberValue(row?.count50);
  const miss = numberValue(row?.countmiss);
  const judged = count300 + count100 + count50 + miss;
  const accuracy = judged > 0
    ? ((300 * count300 + 100 * count100 + 50 * count50) / (300 * judged)) * 100
    : 0;
  return {
    beatmapId: numberValue(row?.beatmap_id),
    setId: info.setId,
    title: info.title,
    artist: info.artist,
    version: info.version,
    stars: info.stars,
    pp: row?.pp == null ? null : numberValue(row.pp),
    rank: String(row?.rank || ""),
    accuracy,
    combo: numberValue(row?.maxcombo),
    miss,
    mods: decodeMods(numberValue(row?.enabled_mods)),
    modsBits: Math.trunc(numberValue(row?.enabled_mods)),
    mapPp: null,
    playPp: row?.pp == null ? null : numberValue(row.pp),
    date: String(row?.date || ""),
  };
};

const dedupeRecentPlays = (scores: OsuProfileScore[]): OsuProfileScore[] => {
  const seen = new Set<number>();
  return scores
    .filter((score) => {
      const mapId = score.setId || score.beatmapId;
      if (!mapId) return true;
      if (seen.has(mapId)) return false;
      seen.add(mapId);
      return true;
    })
    .slice(0, 5);
};

const refreshProfile = async (
  key: string,
  username: string,
  mode: number,
  sig: string,
): Promise<OsuProfile> => {
  const request = async (endpoint: string, extra: Record<string, string | number>) => {
    const response = await axios.get(`${API_BASE}/${endpoint}`, {
      params: { u: username, k: key, m: mode, ...extra },
      timeout: 15000,
      headers: { Accept: "application/json" },
      validateStatus: () => true,
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("Your osu! API key was rejected. Check it in Settings.");
    }
    if (response.status === 429) {
      throw new Error("osu! is rate-limiting requests. Try again in a minute.");
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`osu! API returned status ${response.status}.`);
    }
    return response.data;
  };

  const [userRows, bestRows, recentRows] = await Promise.all([
    request("get_user", {}),
    // Fetch the full top-100 so Map Search can show a rank on far more cards.
    // Home still renders only the first five, and we skip PP enrichment for the
    // rest, so this costs no extra requests beyond the single API call.
    request("get_user_best", { limit: 100 }),
    request("get_user_recent", { limit: 12 }),
  ]);

  const user = Array.isArray(userRows) ? userRows[0] : userRows;
  if (!user) throw new Error(`No osu! profile was found for ${username}.`);
  const best = Array.isArray(bestRows) ? bestRows : [];
  const recent = Array.isArray(recentRows) ? recentRows : [];
  const topBest = best.slice(0, 5);

  // First occurrence wins: get_user_best is PP-descending, so that is the
  // stronger score. Recent plays fill in maps outside the top 100.
  const playRanks: Record<string, string> = {};
  const playRankMods: Record<string, string> = {};
  for (const row of [...best, ...recent]) {
    const beatmapId = numberValue(row?.beatmap_id);
    const rank = String(row?.rank || "");
    if (beatmapId > 0 && rank && !playRanks[String(beatmapId)]) {
      playRanks[String(beatmapId)] = rank;
      playRankMods[String(beatmapId)] = formatScoreMods(decodeMods(numberValue(row?.enabled_mods)));
    }
  }

  const beatmapIds = Array.from(new Set(
    [...topBest, ...recent].map((row) => numberValue(row?.beatmap_id)).filter((id) => id > 0),
  ));
  const infos = await fetchBeatmapInfos(beatmapIds);
  const infoFor = (id: number): BeatmapInfo => infos.get(id) || {
    setId: 0, title: `Beatmap ${id}`, artist: "", version: "", stars: null,
  };

  const topPlays = topBest.map((row) => toScore(row, infoFor(numberValue(row?.beatmap_id))));
  const recentPlays = dedupeRecentPlays(recent.map((row) => toScore(row, infoFor(numberValue(row?.beatmap_id)))));
  await Promise.all(recentPlays.map(async (score) => {
    score.playPp = await fetchPlayPp(score, mode);
  }));
  await fetchMapPp([...topPlays, ...recentPlays], mode);

  const value: OsuProfile = {
    username: String(user.username || username),
    userId: numberValue(user.user_id),
    country: String(user.country || ""),
    mode,
    pp: numberValue(user.pp_raw),
    level: numberValue(user.level),
    accuracy: numberValue(user.accuracy),
    globalRank: user.pp_rank == null ? null : numberValue(user.pp_rank),
    countryRank: user.pp_country_rank == null ? null : numberValue(user.pp_country_rank),
    playCount: numberValue(user.playcount),
    totalScore: numberValue(user.total_score),
    rankedScore: numberValue(user.ranked_score),
    topPlays,
    recentPlays,
    playRanks,
    playRankMods,
    fetchedAt: new Date().toISOString(),
  };

  const persistedValue = { ...value } as Record<string, unknown>;
  delete persistedValue.username;
  profileCache = { version: PROFILE_CACHE_VERSION, sig, at: Date.now(), value: persistedValue as CachedProfileValue };
  persistProfileCache();
  return value;
};

const getApiCredentials = async (): Promise<{ key: string; username: string }> => {
  const key = String(settings.getSync("osuApiKey") || "").trim();
  if (!key) throw new Error("Add your osu! legacy API key in Settings to load your profile.");
  if (!LEGACY_KEY_PATTERN.test(key)) {
    throw new Error("That does not look like a legacy API key. Use the 40-character hexadecimal key from the Legacy API page, not an OAuth client secret or access token.");
  }
  const configuredName = String(settings.getSync("osuUsername") || "").trim();
  const username = configuredName || await readOsuUsername();
  if (!username) throw new Error("Could not find your osu! username. Set it in Settings.");
  return { key, username };
};

const fetchOsuProfile = async (force = false, modeInput: unknown = 0): Promise<OsuProfile> => {
  const mode = normalizeMode(modeInput);
  const { key, username } = await getApiCredentials();

  const sig = `${accountSignature(username, key)}:${mode}`;
  const cached = profileCache?.sig === sig ? profileCache : null;
  const hydrate = (value: CachedProfileValue): OsuProfile => ({ ...value, username });

  // Stale-while-revalidate: Home can paint the cached profile immediately and
  // refresh in the background instead of waiting on the network every visit.
  if (!force && cached) {
    if (Date.now() - cached.at < PROFILE_CACHE_TTL_MS) return hydrate(cached.value);
    if (!profileRequests.has(sig)) {
      const task = refreshProfile(key, username, mode, sig);
      profileRequests.set(sig, task);
      void task.catch(() => undefined).finally(() => {
        if (profileRequests.get(sig) === task) profileRequests.delete(sig);
      });
    }
    return hydrate(cached.value);
  }

  const existing = profileRequests.get(sig);
  if (existing) return existing;

  const task = refreshProfile(key, username, mode, sig);
  profileRequests.set(sig, task);
  try {
    return await task;
  } finally {
    if (profileRequests.get(sig) === task) profileRequests.delete(sig);
  }
};

export const handleGetOsuProfile = async (_event: E, force = false, mode?: unknown): Promise<OsuProfileResult> => {
  try {
    return { ok: true, profile: await fetchOsuProfile(force, mode) };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return { ok: false, error: raw.replace(/^Error:\s*/, "") };
  }
};

export type PlayRankInfo = { rank: string; mods: string };

export type BeatmapPlayRanksResult =
  | { ok: true; ranks: Record<string, PlayRankInfo> }
  | { ok: false; error: string };

// Legacy API has no "all played maps" endpoint, so look up the visible cards
// directly with get_scores?u=<username>. Results are cached on disk (24h for a
// rank, 1h for a miss) so scrolling/filtering does not re-request the same map.
export const handleGetBeatmapPlayRanks = async (
  _event: E,
  beatmapIds: unknown,
  modeInput?: unknown,
): Promise<BeatmapPlayRanksResult> => {
  try {
    const { key, username } = await getApiCredentials();
    const mode = normalizeMode(modeInput);
    const sig = accountSignature(username, key);
    if (playedRankCache.sig !== sig) playedRankCache = { version: PLAYED_RANK_CACHE_VERSION, sig, entries: {} };
    const ids = Array.isArray(beatmapIds)
      ? Array.from(new Set(
          beatmapIds
            .map((value) => Math.trunc(Number(value)))
            .filter((id) => Number.isFinite(id) && id > 0),
        )).slice(0, 50)
      : [];
    if (!ids.length) return { ok: true, ranks: {} };

    const ranks: Record<string, PlayRankInfo> = {};
    const identity = username.toLowerCase();
    const cacheKeyFor = (id: number) => `${mode}:${id}`;
    const ttlFor = (rank: string | null) => (rank ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000);
    const pending = ids.filter((id) => {
      const entry = playedRankCache.entries[cacheKeyFor(id)];
      if (entry && Date.now() - entry.at < ttlFor(entry.rank)) {
        if (entry.rank) ranks[String(id)] = { rank: entry.rank, mods: entry.mods || "NM" };
        return false;
      }
      return true;
    });

    let cursor = 0;
    const worker = async () => {
      while (cursor < pending.length) {
        const beatmapId = pending[cursor++];
        const cacheKey = cacheKeyFor(beatmapId);
        let rank: string | null = null;
        let mods = "NM";
        if (Date.now() >= apiRateLimitedUntil) {
          try {
            const response = await axios.get<any[]>(`${API_BASE}/get_scores`, {
              params: { b: beatmapId, u: username, k: key, m: mode, limit: 1 },
              timeout: 10000,
              headers: { Accept: "application/json" },
              validateStatus: () => true,
            });
            if (response.status === 429) {
              apiRateLimitedUntil = Date.now() + 60 * 1000;
            } else if (response.status === 200 && Array.isArray(response.data) && response.data.length) {
              const row = response.data[0];
              const rowName = String(row?.username || "").toLowerCase();
              // get_scores?u= should return only this user's score. Ignore the
              // row if the API ignored the filter, so we never show someone
              // else's grade as the player's.
              if (!rowName || rowName === identity) {
                const raw = String(row?.rank || "").toUpperCase();
                if (raw) {
                  rank = raw;
                  mods = formatScoreMods(decodeMods(numberValue(row?.enabled_mods)));
                }
              }
            }
          } catch {
            // Best-effort: missing rank for one map should not fail the batch.
          }
        }
        playedRankCache.entries[cacheKey] = { at: Date.now(), rank, mods };
        if (rank) ranks[String(beatmapId)] = { rank, mods };
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
    if (pending.length) persistPlayedRankCache();
    return { ok: true, ranks };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return { ok: false, error: raw.replace(/^Error:\s*/, "") };
  }
};

export const clearOsuProfileCaches = () => {
  profileCache = null;
  playedRankCache = { version: PLAYED_RANK_CACHE_VERSION, sig: "", entries: {} };
  apiRateLimitedUntil = 0;
  profileRequests.clear();
  beatmapCache.clear();
  mapPpCache.clear();
  playPpCache.clear();
  try {
    fs.unlinkSync(PROFILE_CACHE_FILE);
  } catch {
    // Nothing to clear.
  }
  try {
    fs.unlinkSync(PLAYED_RANKS_CACHE_FILE);
  } catch {
    // Nothing to clear.
  }
};




