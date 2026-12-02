import axios from "axios";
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
const BEATMAP_CACHE_TTL_MS = 60 * 60 * 1000;
const PROFILE_CACHE_FILE = path.join(app.getPath("userData"), "osu-profile-cache.json");
const LEGACY_KEY_PATTERN = /^[a-f0-9]{40}$/i;
const VALID_MODES = new Set([0, 1, 2, 3]);

const normalizeMode = (value: unknown): number => {
  const parsed = Math.trunc(Number(value));
  return VALID_MODES.has(parsed) ? parsed : 0;
};

type CachedProfile = { key: string; at: number; value: OsuProfile };

const loadProfileCache = (): CachedProfile | null => {
  try {
    const parsed = JSON.parse(fs.readFileSync(PROFILE_CACHE_FILE, "utf8"));
    if (
      parsed && typeof parsed.key === "string" &&
      Number.isFinite(parsed.at) && parsed.value && typeof parsed.value === "object"
    ) {
      return parsed as CachedProfile;
    }
  } catch {
    // Missing or invalid cache is fine; the first live fetch will create it.
  }
  return null;
};

let profileCache: CachedProfile | null = loadProfileCache();
const profileRequests = new Map<string, Promise<OsuProfile>>();
const beatmapCache = new Map<number, { at: number; value: BeatmapInfo }>();
const mapPpCache = new Map<string, { at: number; value: number | null }>();
const playPpCache = new Map<string, { at: number; value: number | null }>();

const persistProfileCache = () => {
  if (!profileCache) return;
  try {
    fs.writeFileSync(PROFILE_CACHE_FILE, JSON.stringify(profileCache));
  } catch {
    // Cache persistence is best-effort; live refresh still works without it.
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
  cacheKey: string,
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
    request("get_user_best", { limit: 5 }),
    request("get_user_recent", { limit: 12 }),
  ]);

  const user = Array.isArray(userRows) ? userRows[0] : userRows;
  if (!user) throw new Error(`No osu! profile was found for ${username}.`);
  const best = Array.isArray(bestRows) ? bestRows : [];
  const recent = Array.isArray(recentRows) ? recentRows : [];

  const beatmapIds = Array.from(new Set(
    [...best, ...recent].map((row) => numberValue(row?.beatmap_id)).filter((id) => id > 0),
  ));
  const infos = await fetchBeatmapInfos(beatmapIds);
  const infoFor = (id: number): BeatmapInfo => infos.get(id) || {
    setId: 0, title: `Beatmap ${id}`, artist: "", version: "", stars: null,
  };

  const topPlays = best.map((row) => toScore(row, infoFor(numberValue(row?.beatmap_id))));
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
    fetchedAt: new Date().toISOString(),
  };

  profileCache = { key: cacheKey, at: Date.now(), value };
  persistProfileCache();
  return value;
};

const fetchOsuProfile = async (force = false, modeInput: unknown = 0): Promise<OsuProfile> => {
  const mode = normalizeMode(modeInput);
  const key = String(settings.getSync("osuApiKey") || "").trim();
  if (!key) throw new Error("Add your osu! legacy API key in Settings to load your profile.");
  if (!LEGACY_KEY_PATTERN.test(key)) {
    throw new Error("That does not look like a legacy API key. Use the 40-character hexadecimal key from the Legacy API page, not an OAuth client secret or access token.");
  }

  const configuredName = String(settings.getSync("osuUsername") || "").trim();
  const username = configuredName || await readOsuUsername();
  if (!username) throw new Error("Could not find your osu! username. Set it in Settings.");

  const cacheKey = `${username.toLowerCase()}:${key.slice(-4)}:${mode}`;
  const cached = profileCache?.key === cacheKey ? profileCache : null;

  // Stale-while-revalidate: Home can paint the cached profile immediately and
  // refresh in the background instead of waiting on the network every visit.
  if (!force && cached) {
    if (Date.now() - cached.at < PROFILE_CACHE_TTL_MS) return cached.value;
    if (!profileRequests.has(cacheKey)) {
      const task = refreshProfile(key, username, mode, cacheKey);
      profileRequests.set(cacheKey, task);
      void task.catch(() => undefined).finally(() => {
        if (profileRequests.get(cacheKey) === task) profileRequests.delete(cacheKey);
      });
    }
    return cached.value;
  }

  const existing = profileRequests.get(cacheKey);
  if (existing) return existing;

  const task = refreshProfile(key, username, mode, cacheKey);
  profileRequests.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (profileRequests.get(cacheKey) === task) profileRequests.delete(cacheKey);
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

export const clearOsuProfileCaches = () => {
  profileCache = null;
  profileRequests.clear();
  beatmapCache.clear();
  mapPpCache.clear();
  playPpCache.clear();
  try {
    fs.unlinkSync(PROFILE_CACHE_FILE);
  } catch {
    // Nothing to clear.
  }
};




