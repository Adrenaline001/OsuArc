import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { nanoid } from "nanoid";
import { toast } from "react-toastify";
import { CircularProgress } from "@mui/material";
import SearchRounded from "@mui/icons-material/SearchRounded";

import { Node, Group } from "../../models/filter";
import { RuleType } from "../../models/rules";
import { BeatmapDetails, DownloadDetails, QueryOrder } from "../../models/api";
import { useStickyState } from "../hooks/useStickyState";
import { DownloadSettings } from "../components/DownloadSettings";
import { useVideoMode, useVideoModes, VideoModeCardControl, VideoModePicker } from "../components/VideoModePicker";
import { useBeatmapSetVideos } from "../hooks/useBeatmapSetVideos";
import { InvalidPath } from "../components/InvalidPath";
import { MiniPlayer } from "../components/MiniPlayer";
import { IconFrame, labelClass, sectionClass } from "../components/util/ModernUI";
import { useSettings } from "../context/SettingsProvider";
import { playSongAudio, prefetchSongAudio, stopSong, setSongRepeat, setSongVolume, getSongVolume, useSongPlayer } from "../lib/songPlayer";
import type { SetSongEntry } from "../../bridges/system";
import type { OsuProfile, OsuProfileScore } from "../../app/ipc/osuProfile";

type Status = "any" | "ranked" | "qualified" | "loved" | "pending" | "wip" | "graveyard";

// The filter server uses "osu!", "taiko", "fruits" (ctb) and "mania".
type Mode = "any" | "osu!" | "taiko" | "fruits" | "mania";

type Sort = "ranked" | "title" | "artist" | "difficulty" | "plays" | "favourites" | "updated";
const STATUS_LABELS: Record<Status, string> = {
  any: "Any",
  ranked: "Ranked",
  qualified: "Qualified",
  loved: "Loved",
  pending: "Pending",
  wip: "WIP",
  graveyard: "Graveyard",
};

const MODE_LABELS: Record<Mode, string> = {
  any: "Any",
  "osu!": "osu!",
  taiko: "osu!taiko",
  fruits: "osu!ctb",
  mania: "osu!mania",
};

// The filter server hangs when asked for an unbounded result (no text filter),
// but it returns the whole catalog quickly when given a high limit. 500k-1M
// both saturate at the full ~89k difficulties / ~67.5k sets, so keep the cap
// above that instead of truncating the map list. Details are still fetched a
// page at a time by handleGetBeatmapDetails, so this stays fast in the UI.
const QUERY_LIMIT = 1_000_000;

const SORT_OPTIONS: Record<Sort, { label: string; by: string; direction: string }> = {
  ranked: { label: "Ranked", by: "approvedDate", direction: "DESC" },
  title: { label: "Title", by: "Title", direction: "ASC" },
  artist: { label: "Artist", by: "Artist", direction: "ASC" },
  difficulty: { label: "Difficulty", by: "stars", direction: "DESC" },
  plays: { label: "Plays", by: "playCount", direction: "DESC" },
  favourites: { label: "Favourites", by: "favouriteCount", direction: "DESC" },
  updated: { label: "Updated", by: "lastUpdate", direction: "DESC" },
};

const QUERY_FOCUS_SET_KEY = "query-focus-set-id";
// Farm Finder's PP target/range must never leak into Map Search. They used to
// share these keys, so a 200-250pp farm range silently hid almost every Map
// Search card. Keep the farm keys on Farm Finder and give Map Search its own.
const farmPpKey = (farm: boolean) => (farm ? "home-search-farm-pp" : "map-search-farm-pp");
const farmPpMaxKey = (farm: boolean) => (farm ? "home-search-farm-pp-max" : "map-search-farm-pp-max");
const pageSize = 20;
const DEFAULT_RANGES: Record<string, { min: string; max: string }> = {
  Stars: { min: "", max: "" },
  Ar: { min: "", max: "" },
  Bpm: { min: "", max: "" },
  TotalLength: { min: "", max: "" },
};
const DEFAULT_PP_RANGE = { min: "", max: "" };
// Missing-mode pages show the same number of cards as normal search pages.
const missingPageSize = pageSize;
// Unowned scanning uses bigger, parallel detail requests so the first missing
// maps appear quickly even when popular/owned pages come first.
const unownedPageSize = 100;
const unownedScanConcurrency = 4;
// Uses the osu! folder from Settings and the exact difficulty file in Songs,
// so it opens the user's real game on the selected difficulty without a website.
const openInOsuClient = async (setId: number, beatmapId?: number, version?: string) => {
  try {
    const res = await window.electron.openBeatmapInOsu(setId, beatmapId, version);
    if (!res?.ok) {
      toast.error(res?.message || "Could not open osu!.");
      return;
    }
  } catch (e: any) {
    toast.error(e?.message || "Could not open osu!.");
  }
};
const fallbackCover = (setId: number) => `https://b.ppy.sh/thumb/${setId}l.jpg`;
const LEGACY_KEY_PATTERN = /^[a-f0-9]{40}$/i;
const statusName = (v: string | number | undefined) => {
  const n = Number(v);
  if (n === 1) return "ranked";
  if (n === 2) return "approved";
  if (n === 3) return "qualified";
  if (n === 4) return "loved";
  if (n === 0) return "pending";
  if (n === -1) return "wip";
  if (n === -2) return "graveyard";
  return "any";
};

const statusPill = (active: boolean) =>
  active
    ? "bg-emerald-500 text-[#1A1030] border-emerald-500 shadow-[0_0_16px_rgba(16,185,129,.35)]"
    : "text-slate-400 border-white/10 bg-white/[0.02] hover:border-white/20";
const sortPill = (active: boolean) =>
  active
    ? "bg-gradient-to-r from-[rgb(var(--accent-500))] to-[rgb(var(--accent-700))] text-white border-transparent shadow-[0_0_16px_rgb(var(--accent-500)/0.35)]"
    : "text-slate-400 border-white/10 bg-white/[0.02] hover:border-white/20 hover:text-white";
const plainPill = "px-3 py-1.5 rounded-full text-[11px] font-mono font-semibold transition-all border";

// osu! stores hidden-complete grades as XH/SH, but the rank names people use
// are SS/S. Show the familiar names on cards.
const displayRank = (rank: string) => {
  const r = String(rank || "").toUpperCase();
  if (r.startsWith("X")) return "SS";
  if (r.startsWith("SH")) return "S";
  return r;
};

// Rank badge uses the same quiet pill language as the existing osu!/status
// badges on a card cover. The grade is carried by a small colored dot so the
// text stays bright and readable against the dark pill.
const rankDotColor = (rank: string) => {
  const r = String(rank || "").toUpperCase();
  if (r.startsWith("X") || r.startsWith("SH") || r.startsWith("S")) return "#f472b6";
  if (r === "A") return "#34d399";
  if (r === "B") return "#38bdf8";
  if (r === "C") return "#FF6FA8";
  if (r === "D") return "#fb7185";
  return "#cbd5e1";
};

// Inline styles bypass the app-wide theme CSS that remaps Tailwind text/border
// classes, so the grade keeps its own color on every card.
const rankRgb = (rank: string) => {
  const hex = rankDotColor(rank).slice(1);
  const value = parseInt(hex, 16);
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
};

// Compact label for the mods used on the score (NC/PF replace DT/SD).
const displayMods = (mods: string[] | undefined) => {
  const available = new Set(mods || []);
  if (available.has("NC")) available.delete("DT");
  if (available.has("PF")) available.delete("SD");
  return ["NF", "EZ", "TD", "HD", "HR", "SD", "DT", "NC", "RX", "HT", "FL", "AT", "SO", "AP", "PF"]
    .filter((mod) => available.has(mod))
    .join("") || "NM";
};

// Farm finder keeps its original 13 combos; the card chips show every real
// Hinamizawa combo, including HT/FL mixes the user can pick directly.
const FARM_MODS = [
  "NM", "HD", "HR", "DT", "FL", "HT",
  "HDHR", "HDDT", "HRDT", "HDDTHR",
  "HDHRFL", "HDDTFL", "HDHRDTFL",
] as const;
const CARD_MODS = [
  "NM", "HD", "HR", "HDHR", "DT", "HDDT",
  "FL", "HT", "HDFL", "HRFL", "DTFL", "HRDT", "HDHT", "HRHT", "HTFL",
  "HDDTHR", "HDHRFL", "HDDTFL", "HRDTFL", "HDHTFL", "HRHTFL",
  "HDHRDTFL", "HDHRHT", "HDHRHTFL", "FLHDDT",
] as const;
type Mod = (typeof CARD_MODS)[number] | (typeof FARM_MODS)[number];

const LOCKED_MODS = new Set(["NM", "HD", "HR", "HDHR", "DT", "HDDT"]);

const normalizeVisibleMods = (mods: Mod[]): Mod[] => {
  const valid = mods.filter((mod) => (CARD_MODS as readonly string[]).includes(mod));
  // Locked mods always stay in place.
  const locked = CARD_MODS.filter((m) => LOCKED_MODS.has(m as Mod));
  const rest = valid.filter((mod) => !LOCKED_MODS.has(mod));
  return [...locked, ...rest];
};

// Farm/Stream remain supported by the filter server for any handoff that still
// uses them, but the category picker was removed from the UI.
const SPECIAL_COLUMN_CATEGORIES = new Set(["Farm", "Stream"]);

type PpInfo = {
  minPp: number | null;
  maxPp: number | null;
  minStars: number | null;
  maxStars: number | null;
  rated: number;
  total: number;
};

type ExactPpInfo = { pp: number | null; stars: number | null };
type ExactPpMap = Record<string, Record<string, ExactPpInfo>>;

// Hinamizawa uses different ordering for a few labels; normalize before lookup.
const PP_MOD_KEYS: Record<string, string> = { HDDTHR: "HDHRDT", FLHDDT: "HDDTFL" };
const ppModKey = (mod: string) => PP_MOD_KEYS[mod] || mod;
const exactPpFor = (map: ExactPpMap, beatmapId: number | undefined, mod: string): number | null => {
  if (!beatmapId) return null;
  const pp = map[String(beatmapId)]?.[ppModKey(mod)]?.pp;
  return typeof pp === "number" && Number.isFinite(pp) ? pp : null;
};

// Search results are cached so leaving Map Search and coming back shows the
// exact maps the user already waited for, with no extra server round-trip.
type CachedSearch = {
  version: number;
  filtersKey: string;
  beatmaps: BeatmapDetails[];
  total: number;
  downloadDetails: DownloadDetails | null;
  pageNumber: number;
  unownedCursor: number;
  unownedScanned: number;
  unownedPageNumber: number;
  unownedHasMore: boolean;
  unownedSetCount: number;
  selectedSetIds: number[];
  selectedDifficulty: Record<string, string>;
  ppInfo: Record<string, Record<string, PpInfo>>;
  exactPp: ExactPpMap;
  fetchedPpIds: string[];
  displayedIds: number[];
  displayedSetIds: number[];
  savedAt: number;
};

// v9: v8 could persist a partial page when the old progressive details prefix
// did not contain every set on that page. Exact per-page details now prevent it.
const SEARCH_CACHE_KEY = "bbd-search-cache-v9";
const FARM_SEARCH_CACHE_KEY = "bbd-farm-cache-v1";
const SEARCH_CACHE_VERSION = 9;
const searchCacheKey = (farm: boolean) => (farm ? FARM_SEARCH_CACHE_KEY : SEARCH_CACHE_KEY);
// Map Search and Farm Finder keep separate result sets so switching tabs never
// overwrites the maps the user already waited for in the other tab.
const memorySearchCache = new Map<string, CachedSearch>();

const readSticky = <T,>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};

type SearchFilters = {
  searchText: string;
  status: Status;
  mode: Mode;
  sort: Sort;
  genre: string;
  language: string;
  specialCategory: string;
  mapper: string;
  rangeValues: Record<string, { min: string; max: string }>;
  ppRange: { min: string; max: string };
  farmMod: Mod;
  farmPp: string;
  hideOwned: boolean;
  farmTab?: boolean;
  farmPpMax?: string;
  farmModAdjusted?: boolean;
};

const filtersKeyOf = (f: SearchFilters) => JSON.stringify(f);

const currentStoredFiltersKey = (farm = false) =>
  // Must match the shape makeFiltersKey({ hideOwned, farmTab }) writes when a
  // search runs. The old version omitted farmTab entirely, so a saved Map Search
  // never matched on restart and the whole catalog was fetched again.
  filtersKeyOf({
    searchText: readSticky("home-search-text", ""),
    status: readSticky<Status>("home-search-status", "any"),
    mode: readSticky<Mode>("home-search-mode", "osu!"),
    sort: readSticky<Sort>("home-search-sort", "ranked"),
    genre: readSticky("home-search-genre", "any"),
    language: readSticky("home-search-language", "any"),
    specialCategory: readSticky("home-search-special", "any"),
    mapper: readSticky("home-search-mapper", ""),
    rangeValues: readSticky("home-search-ranges", DEFAULT_RANGES),
    ppRange: readSticky("home-search-pp-range", DEFAULT_PP_RANGE),
    farmMod: readSticky<Mod>("home-search-farm-mod", "HDDT"),
    farmPp: readSticky(farmPpKey(farm), ""),
    hideOwned: readSticky("home-search-hide-owned", false),
    farmTab: farm,
  });

const loadSearchCache = (farm = false): CachedSearch | null => {
  const key = searchCacheKey(farm);
  const memory = memorySearchCache.get(key);
  if (memory?.version === SEARCH_CACHE_VERSION) return memory;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSearch;
    if (parsed?.version !== SEARCH_CACHE_VERSION) return null;
    memorySearchCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
};

const saveSearchCache = (cache: CachedSearch, farm = false) => {
  const key = searchCacheKey(farm);
  memorySearchCache.set(key, cache);
  try {
    window.localStorage.setItem(key, JSON.stringify(cache));
  } catch {
    // A very large result set can exceed localStorage; memory cache still works.
  }
};

export const clearSearchCacheMemory = () => {
  memorySearchCache.clear();
};

// The raw query response also carries hundreds of thousands of IDs/hashes and
// per-difficulty hit objects. None of that is needed to redraw cards, so strip
// it before persisting or localStorage quietly fails on quota.
const compactBeatmaps = (maps: BeatmapDetails[]): BeatmapDetails[] =>
  maps.map((bm) => ({
    ...bm,
    TimingPoints: "",
    HitObjects: "",
    Hash: "",
    Tags: "",
    Source: "",
    Path: "",
  }));

const compactDownloadDetails = (details: DownloadDetails | null): DownloadDetails | null =>
  details
    ? {
        totalSize: details.totalSize,
        totalSizeForce: details.totalSizeForce,
        sets: details.sets,
        setsForce: details.setsForce,
        beatmaps: details.beatmaps,
      }
    : null;

// Renderer-side fallback so PP works even if the main-process IPC bridge was not
// reloaded. Hinamizawa's API sends Access-Control-Allow-Origin: *.
const fetchPpDirect = async (ids: number[], mod: string, signal?: AbortSignal): Promise<Record<string, PpInfo>> => {
  const url = `https://mirror.hinamizawa.ai/v3/osu/pp/sets?ids=${ids.join(",")}&mods=${mod}&mode=-1`;
  const res = await fetch(url, { cache: "no-store", signal });
  if (!res.ok) return {};
  const data: any = await res.json();
  const out: Record<string, PpInfo> = {};
  for (const [setId, value] of Object.entries<any>(data?.results || {})) {
    out[setId] = {
      minPp: typeof value?.min_pp === "number" ? value.min_pp : null,
      maxPp: typeof value?.max_pp === "number" ? value.max_pp : null,
      minStars: typeof value?.min_stars === "number" ? value.min_stars : null,
      maxStars: typeof value?.max_stars === "number" ? value.max_stars : null,
      rated: Number(value?.rated || 0),
      total: Number(value?.total || 0),
    };
  }
  return out;
};

const modChipStyle = (selected: boolean) =>
  selected
    ? "border-transparent bg-transparent text-[#1A1030]"
    : "border-white/10 bg-white/[0.025] text-slate-400 hover:border-white/25 hover:bg-white/[0.06] hover:text-white";

const formatPp = (value: number | null) => (value == null ? "—" : value.toFixed(0));

// Hinamizawa returns set-level min/max PP with star ratings (no per-difficulty endpoint).
// Its star bounds are MOD-ADJUSTED, so the selected difficulty's base stars must be
// mapped from the NM range into that mod's range first. Otherwise DT/HDDT compare
// the same base stars against different scales and can even reverse the order.
const interpolatePp = (info: PpInfo | undefined, stars: number, nmInfo?: PpInfo): number | null => {
  if (!info) return null;
  if (info.minPp == null || info.maxPp == null) return null;
  if (info.minStars == null || info.maxStars == null || info.maxStars <= info.minStars) {
    return info.maxPp;
  }
  let mappedStars = stars;
  if (nmInfo?.minStars != null && nmInfo.maxStars != null && nmInfo.maxStars > nmInfo.minStars) {
    const pos = Math.min(1, Math.max(0, (stars - nmInfo.minStars) / (nmInfo.maxStars - nmInfo.minStars)));
    mappedStars = info.minStars + pos * (info.maxStars - info.minStars);
  }
  const clamped = Math.min(info.maxStars, Math.max(info.minStars, mappedStars));
  const t = (clamped - info.minStars) / (info.maxStars - info.minStars);
  return info.minPp + t * (info.maxPp - info.minPp);
};

export const Query = ({ farmMode = false }: { farmMode?: boolean }) => {
  const { settings } = useSettings();
  const { validPath } = settings;
  const legacyKeyReady = LEGACY_KEY_PATTERN.test(String(settings.osuApiKey || "").trim());

  // Home can hand off an exact beatmap set from the live profile. Apply it as a
  // SetId rule and open that map's details as soon as its card loads.
  const focusSetIdRef = useRef<number | null>(null);
  const focusSetIdReadRef = useRef(false);
  const usedFocusSetRef = useRef(false);
  if (!focusSetIdReadRef.current) {
    focusSetIdReadRef.current = true;
    try {
      const raw = window.sessionStorage.getItem(QUERY_FOCUS_SET_KEY);
      const parsed = Number(raw);
      if (raw && Number.isFinite(parsed) && parsed > 0) {
        focusSetIdRef.current = parsed;
        usedFocusSetRef.current = true;
      }
      // Consume immediately so a stale value can never keep filtering the
      // search to one map on later visits.
      try { window.sessionStorage.removeItem(QUERY_FOCUS_SET_KEY); } catch { /* no-op */ }
    } catch {
      // Ignore unavailable session storage; normal search still works.
    }
  }
  const consumeFocusSetId = () => {
    focusSetIdRef.current = null;
    try { window.sessionStorage.removeItem(QUERY_FOCUS_SET_KEY); } catch { /* no-op */ }
  };

  // Restore the last result set when the filters still match. Memory cache is
  // used for normal page switches; localStorage also survives an app restart.
  const restoredCache = useRef<CachedSearch | null>(null);
  const restoredFromStorage = useRef(false);
  if (restoredCache.current === null) {
    const hadMemoryCache = memorySearchCache.has(searchCacheKey(farmMode));
    const candidate = loadSearchCache(farmMode);
    if (candidate && candidate.filtersKey === currentStoredFiltersKey(farmMode)) {
      restoredCache.current = candidate;
      restoredFromStorage.current = !hadMemoryCache;
    }
  }
  const cached = restoredCache.current;
  // After a restart the cached cards can paint immediately, but the main process
  // still needs the full filter result before getBeatmapDetails can work.
  const [mainQueryReady, setMainQueryReady] = useState(
    !restoredFromStorage.current || !cached?.downloadDetails,
  );
  // React state updates are not visible to functions called in the same tick,
  // so keep a ref too. Otherwise Search after a restored session can skip the
  // first getBeatmapDetails call and spin forever.
  const mainQueryReadyRef = useRef(mainQueryReady);
  const markMainQueryReady = () => {
    mainQueryReadyRef.current = true;
    setMainQueryReady(true);
  };

  const [searchText, setSearchText] = useStickyState("", "home-search-text");
  const [searchExpanded, setSearchExpanded] = useState(() => Boolean(readSticky("home-search-text", "").trim()));
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useStickyState<Status>("any", "home-search-status");
  const [mode, setMode] = useStickyState<Mode>("osu!", "home-search-mode");
  const modeToNumber: Record<Mode, number> = { "osu!": 0, taiko: 1, fruits: 2, mania: 3, any: 0 };

  // Your osu! profile (top plays + recent plays) is used to show your rank on
  // map cards you've played before. Fetched once per mode change.
  const [osuProfile, setOsuProfile] = useState<OsuProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const profileRequestRef = useRef(0);

  const loadOsuProfile = async (force = false, silent = false) => {
    const requestId = ++profileRequestRef.current;
    if (!silent) {
      if (force) setProfileLoading(true);
      setProfileError("");
    }
    try {
      const result = await window.electron.getOsuProfile(force, modeToNumber[mode]);
      if (requestId !== profileRequestRef.current) return;
      if (result.ok) {
        setOsuProfile(result.profile);
        setProfileLoading(false);
      } else {
        setProfileError(result.error);
        setProfileLoading(false);
      }
    } catch (e: any) {
      if (requestId !== profileRequestRef.current) return;
      setProfileError(e?.message || "Could not load osu! profile.");
      setProfileLoading(false);
    }
  };

  useEffect(() => {
    void loadOsuProfile(false, true);
  }, [mode]);
  const [sort, setSort] = useStickyState<Sort>("ranked", "home-search-sort");
  const [loading, setLoading] = useState(false);
  const [pageNumber, setPageNumber] = useState(cached?.pageNumber ?? 1);
  const [beatmaps, setBeatmaps] = useState<BeatmapDetails[]>(cached?.beatmaps ?? []);
  const [total, setTotal] = useState(cached?.total ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [detailsSetId, setDetailsSetId] = useState<number | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [genre, setGenre] = useStickyState("any", "home-search-genre");
  const [language, setLanguage] = useStickyState("any", "home-search-language");
  const [specialCategory, setSpecialCategory] = useStickyState("any", "home-search-special");
  const [rangeValues, setRangeValues] = useStickyState<Record<string, { min: string; max: string }>>(
    DEFAULT_RANGES,
    "home-search-ranges",
  );
  const [mapper, setMapper] = useStickyState("", "home-search-mapper");
  const [ppRange, setPpRange] = useStickyState(DEFAULT_PP_RANGE, "home-search-pp-range");
  // Farm finder: pick a mod combo and the 100% PP you want to farm.
  const [farmMod, setFarmMod] = useStickyState<Mod>("HDDT", "home-search-farm-mod");
  const [farmPp, setFarmPp] = useStickyState("", farmPpKey(farmMode));
  const [farmPpMax, setFarmPpMax] = useStickyState("", farmPpMaxKey(farmMode));
  const [farmModAdjusted, setFarmModAdjusted] = useStickyState(false, "home-search-farm-mod-adjusted");
  const [visibleMods, setVisibleMods] = useStickyState<Mod[]>([...CARD_MODS], "home-search-visible-mods");
  const [displayMod, setDisplayMod] = useStickyState<Mod>("NM", "home-search-display-mod");
  const [modSelectorOpen, setModSelectorOpen] = useState(false);
  const [modSelectorPos, setModSelectorPos] = useState({ left: 0, top: 0 });
  const modSelectorButtonRef = useRef<HTMLButtonElement | null>(null);
  const modSelectorPortalRef = useRef<HTMLDivElement | null>(null);
  // Clicking a chip only changes which mod's PP is shown. It never touches the
  // chip order: NM, HD, HR, HDHR, DT, HDDT stay in those exact places.
  const handleDisplayModChange = useCallback((mod: Mod) => {
    setDisplayMod(mod);
  }, [setDisplayMod]);
  // One-time migration: older sessions saved a reordered list after chip clicks.
  // Restore the locked default order without touching later selector choices.
  useEffect(() => {
    try {
      const migrated = window.localStorage.getItem("home-search-visible-mods-order-v2");
      if (migrated === null) {
        setVisibleMods([...CARD_MODS]);
        window.localStorage.setItem("home-search-visible-mods-order-v2", "1");
      }
    } catch {
      setVisibleMods([...CARD_MODS]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const modSelectorRef = useRef<HTMLDivElement | null>(null);
  const [searchResetNonce, setSearchResetNonce] = useState(0);
  useEffect(() => {
    const ordered = normalizeVisibleMods(visibleMods);
    if (ordered.length !== visibleMods.length || ordered.some((mod, index) => mod !== visibleMods[index])) {
      setVisibleMods(ordered);
    }
  }, [visibleMods]);
  const placeModSelector = useCallback(() => {
    const button = modSelectorButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = modSelectorPortalRef.current?.offsetWidth || 320;
    const height = modSelectorPortalRef.current?.offsetHeight || 225;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const preferredTop =
      rect.bottom + 8 + height > window.innerHeight
        ? rect.top - height - 8
        : rect.bottom + 8;
    const top = Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8));
    setModSelectorPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (!modSelectorOpen) return;
    placeModSelector();
    window.addEventListener("scroll", placeModSelector, true);
    window.addEventListener("resize", placeModSelector);
    return () => {
      window.removeEventListener("scroll", placeModSelector, true);
      window.removeEventListener("resize", placeModSelector);
    };
  }, [modSelectorOpen, placeModSelector]);

  useEffect(() => {
    if (!modSelectorOpen) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as globalThis.Node;
      if (
        modSelectorButtonRef.current?.contains(target) ||
        modSelectorPortalRef.current?.contains(target) ||
        modSelectorRef.current?.contains(target)
      ) return;
      setModSelectorOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [modSelectorOpen]);
  // selected difficulty version per setId, e.g. { "39804": "Easy" }
  const [selectedDifficulty, setSelectedDifficulty] = useState<Record<string, string>>(cached?.selectedDifficulty ?? {});
  // ppInfo[setId][mod] = { minPp, maxPp, rated, total }
  const [ppInfo, setPpInfo] = useState<Record<string, Record<string, PpInfo>>>(cached?.ppInfo ?? {});
  // SetIds currently being fetched - cards show a loader only for their own setId.
  const [fetchingPpIds, setFetchingPpIds] = useState<Set<string>>(new Set());
  // Exact per-difficulty PP from the calculator endpoint, keyed by beatmap id.
  const [exactPp, setExactPp] = useState<ExactPpMap>(cached?.exactPp ?? {});
  const [fetchingExactIds, setFetchingExactIds] = useState<Set<string>>(new Set());
  const fetchedExactIdsRef = useRef<Set<string>>(new Set(cached?.exactPp ? Object.keys(cached.exactPp) : []));
  const exactInFlightRef = useRef<Set<string>>(new Set());
  const [downloadDetails, setDownloadDetails] = useState<DownloadDetails | null>(cached?.downloadDetails ?? null);
  // Set IDs currently being downloaded - cards show a spinner on their download button.
  const [downloadingSetIds, setDownloadingSetIds] = useState<Set<number>>(new Set());
  // Sets that finished downloading - their cards show the "Open in osu!" arrow again.
  const [openableSetIds, setOpenableSetIds] = useState<Set<number>>(new Set());
  // Beatmap sets the user ticked on their cards; Start Download uses only these.
  const [selectedSetIds, setSelectedSetIds] = useState<Set<number>>(new Set(cached?.selectedSetIds ?? []));
  // Bulk default plus independent per-map overrides for each card.
  const [videoMode] = useVideoMode();
  const { modeForSet, modesForSets } = useVideoModes();
  // Set IDs already present in the osu! Songs folder, for the owned badge.
  const [ownedSetIds, setOwnedSetIds] = useState<Set<number>>(new Set());
  const [ownedLoading, setOwnedLoading] = useState(true);
  const [hideOwned, setHideOwned] = useStickyState<boolean>(false, "home-search-hide-owned");
  const [savedSetIds, setSavedSetIds] = useStickyState<number[]>([], "home-saved-beatmap-sets");
  const [showSavedMaps, setShowSavedMaps] = useState(false);
  const [savedBeatmaps, setSavedBeatmaps] = useState<BeatmapDetails[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState<string | null>(null);
  // Unowned mode collects missing maps from many result pages into one grid.
  const [unownedCursor, setUnownedCursor] = useState(cached?.unownedCursor ?? 1);
  const [unownedScanning, setUnownedScanning] = useState(false);
  const [unownedScanned, setUnownedScanned] = useState(cached?.unownedScanned ?? 0);
  const [unownedHasMore, setUnownedHasMore] = useState(cached?.unownedHasMore ?? false);
  const [unownedPageNumber, setUnownedPageNumber] = useState(cached?.unownedPageNumber ?? 1);
  const resultsGridRef = useRef<HTMLElement | null>(null);
  const previousPageNumberRef = useRef(pageNumber);
  const previousUnownedPageNumberRef = useRef(unownedPageNumber);

  // Categories are no longer shown in the UI; clear any saved value.
  useEffect(() => {
    if (specialCategory !== "any") setSpecialCategory("any");
  }, [specialCategory]);

  // Older saved ranges did not include AR, and older farm mods may be unsupported.
  useEffect(() => {
    setRangeValues((prev) => {
      const next = { ...DEFAULT_RANGES, ...prev };
      return Object.keys(DEFAULT_RANGES).every((key) => !!prev[key]) ? prev : next;
    });
    if (!(FARM_MODS as readonly string[]).includes(farmMod)) setFarmMod("HDDT");
  }, [farmMod, setFarmMod, setRangeValues]);

  const makeFiltersKey = (overrides: Partial<SearchFilters> = {}) =>
    filtersKeyOf({
      searchText,
      status,
      mode,
      sort,
      genre,
      language,
      specialCategory,
      mapper,
      rangeValues,
      ppRange,
      farmMod,
      farmPp,
      hideOwned,
      ...overrides,
    });
  const filtersKey = makeFiltersKey();
  // Only a real search (or toggling missing-only) changes the filters that the
  // cached results belong to. Plain filter edits keep the old results until Search.
  const resultFiltersKeyRef = useRef(cached?.filtersKey ?? filtersKey);

  // Refs so the loaders always see the freshest owned list / result count.
  const ownedSetIdsRef = useRef<Set<number>>(new Set());
  const totalRef = useRef(cached?.total ?? 0);
  const unownedCursorRef = useRef(cached?.unownedCursor ?? 1);
  const unownedLoadingRef = useRef(false);
  const unownedGenerationRef = useRef(0);
  const unownedSetCountRef = useRef(cached?.unownedSetCount ?? 0);
  const unownedHasMoreRef = useRef(cached?.unownedHasMore ?? false);
  // A reset cancels an in-flight scan; remember to start a fresh one once the
  // owned list and main query are ready again.
  const resumeUnownedRef = useRef(!!cached?.unownedHasMore && !cached?.beatmaps?.length);
  const hideOwnedRef = useRef(hideOwned);
  const displayedIdsRef = useRef<Set<number>>(new Set(cached?.displayedIds ?? []));
  const displayedSetIdsRef = useRef<Set<number>>(new Set(cached?.displayedSetIds ?? []));
  const fetchedPpIdsRef = useRef<Set<string>>(new Set(cached?.fetchedPpIds ?? []));
  const inFlightPpIdsRef = useRef<Set<string>>(new Set());
  // A slow page response must never overwrite a newer page after fast navigation.
  const pageLoadGenerationRef = useRef(0);

  const resetUnowned = () => {
    pageLoadGenerationRef.current += 1;
    unownedGenerationRef.current += 1;
    unownedLoadingRef.current = false;
    resumeUnownedRef.current = true;
    // The cancelled scan's finally block is skipped by the generation check,
    // so clear its visible "Checking missing maps" state here.
    setUnownedScanning(false);
    setBeatmaps([]);
    displayedIdsRef.current = new Set();
    displayedSetIdsRef.current = new Set();
    unownedCursorRef.current = 0;
    unownedSetCountRef.current = 0;
    unownedHasMoreRef.current = true;
    setUnownedCursor(0);
    setUnownedScanned(0);
    setUnownedHasMore(true);
    setUnownedPageNumber(1);
  };

  const refreshOwned = async (pruneSelection = hideOwned) => {
    setOwnedLoading(true);
    try {
      const ids = await window.electron.getOwnedBeatmapIds();
      const set = new Set(ids);
      ownedSetIdsRef.current = set;
      setOwnedSetIds(set);
      if (pruneSelection) {
        setSelectedSetIds((prev) => {
          const next = new Set(Array.from(prev).filter((id) => !set.has(id)));
          return next.size === prev.size ? prev : next;
        });
      }
    } catch {
      setOwnedSetIds(new Set());
    } finally {
      setOwnedLoading(false);
    }
  };

  useEffect(() => {
    void refreshOwned();
  }, []);

  useEffect(() => {
    if (!showSavedMaps) {
      setSavedLoading(false);
      return;
    }
    if (!savedSetIds.length) {
      setSavedBeatmaps([]);
      setSavedLoading(false);
      setSavedError(null);
      return;
    }

    let active = true;
    setSavedLoading(true);
    setSavedError(null);
    const loadSavedMaps = async () => {
      try {
        const batches: number[][] = [];
        for (let i = 0; i < savedSetIds.length; i += 100) {
          batches.push(savedSetIds.slice(i, i + 100));
        }
        const results: BeatmapDetails[] = [];
        for (const batch of batches) {
          const maps = await window.electron.getBeatmapDetailsBySetIds(batch);
          if (!active) return;
          if (typeof maps === "string" || !Array.isArray(maps)) {
            throw new Error(typeof maps === "string" ? maps : "Could not load saved maps");
          }
          results.push(...maps);
        }
        if (active) setSavedBeatmaps(results);
      } catch (e: any) {
        if (active) {
          const message = e?.message || "Could not load saved maps";
          setSavedError(message);
          toast.error(message);
        }
      } finally {
        if (active) setSavedLoading(false);
      }
    };
    void loadSavedMaps();
    return () => { active = false; };
  }, [showSavedMaps, savedSetIds]);

  useEffect(() => {
    if (detailsSetId === null) return;
    const card = document.querySelector(`[data-set-id="${detailsSetId}"]`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetailsSetId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailsSetId]);

  useEffect(() => {
    const focusSetId = focusSetIdRef.current;
    if (!focusSetId || !cached) return;
    if (cached.beatmaps.some((bm) => bm.SetId === focusSetId)) {
      setDetailsSetId(focusSetId);
    }
    // Always consume so the filter does not keep pinning the search to
    // one set on subsequent renders.
    consumeFocusSetId();
  }, [cached]);

  useEffect(() => {
    hideOwnedRef.current = hideOwned;
  }, [hideOwned]);

  const handleHideOwnedChange = (enabled: boolean) => {
    hideOwnedRef.current = enabled;
    resultFiltersKeyRef.current = makeFiltersKey({ hideOwned: enabled, farmTab: farmMode });
    setHideOwned(enabled);
    if (enabled) {
      resetUnowned();
      setPageNumber(1);
      loadedPageRef.current = 1;
      // If the user toggles this on before searching, run the search now so
      // the grid is populated without a second button press.
      if (!totalRef.current) {
        void runSearch();
      } else {
        void refreshOwned(true);
      }
    } else {
      unownedGenerationRef.current += 1;
      unownedLoadingRef.current = false;
      resumeUnownedRef.current = false;
      setUnownedScanning(false);
      unownedSetCountRef.current = 0;
      unownedHasMoreRef.current = false;
      setUnownedHasMore(false);
      setUnownedPageNumber(1);
      setPageNumber(1);
      loadedPageRef.current = 1;
      void loadPage(1);
    }
  };

  const order: QueryOrder = useMemo(() => SORT_OPTIONS[sort], [sort]);

  const buildQueryTree = (): Node => {
    const typeMap: Record<RuleType, string> = {
      [RuleType.TEXT]: "Text",
      [RuleType.NUMBER]: "Numeric",
      [RuleType.STATUS]: "Text",
      [RuleType.GENRE]: "Text",
      [RuleType.LANGUAGE]: "Text",
      [RuleType.MODE]: "Text",
      [RuleType.DATE]: "Text",
      [RuleType.BOOLEAN]: "Text",
      [RuleType.TOURNAMENT]: "Text",
      [RuleType.SPECIAL]: "Text",
      [RuleType.SLIDER]: "Numeric",
    };

    const children: Node[] = [];
    const addRule = (field: string, value: string, ruleType: RuleType, operator = "=") => {
      if (!value) return;
      children.push({
        id: nanoid(),
        rule: { field, value, operator, type: typeMap[ruleType] },
      });
    };

    if (status !== "any") addRule("Approved", status, RuleType.STATUS);
    if (mode !== "any") addRule("Mode", mode, RuleType.MODE);
    if (focusSetIdRef.current) addRule("SetId", String(focusSetIdRef.current), RuleType.NUMBER);
    if (searchText.trim()) {
      // The search box promises title, artist and mapper search, so mirror that
      // promise in the real query instead of only matching the Title column.
      children.push({
        id: nanoid(),
        group: {
          connector: { type: "OR", not: [] },
          children: ["Title", "Artist", "Creator"].map((field) => ({
            id: nanoid(),
            rule: { field, value: searchText.trim(), operator: "like", type: "Text" },
          })),
        },
      });
    }
    if (genre !== "any") addRule("Genre", genre, RuleType.GENRE);
    if (language !== "any") addRule("Language", language, RuleType.LANGUAGE);
    if (specialCategory !== "any" && SPECIAL_COLUMN_CATEGORIES.has(specialCategory)) {
      // Original client format for native Special columns: field becomes the
      // category, value becomes "1", and the type is Numeric.
      children.push({
        id: nanoid(),
        rule: { field: specialCategory, value: "1", operator: "=", type: "Numeric" },
      });
    }
    // Collector-backed playstyles are applied in the main process by adding a
    // SetId filter from real osu!Collector playlists to this query.
    if (mapper.trim()) addRule("Creator", mapper.trim(), RuleType.TEXT, "like");

    for (const [field, range] of Object.entries(rangeValues)) {
      addRule(field, range.min, RuleType.NUMBER, ">=");
      addRule(field, range.max, RuleType.NUMBER, "<=");
    }

    return {
      id: "root",
      group: {
        connector: { type: "AND", not: [] },
        children,
      },
    };
  };

  // Track the page that was last loaded so going back to page 1 reloads it too.
  const loadedPageRef = useRef(cached?.pageNumber ?? 1);

  const runSearch = async () => {
    pageLoadGenerationRef.current += 1;
    setError(null);
    setLoading(true);
    resultFiltersKeyRef.current = makeFiltersKey({ hideOwned: hideOwnedRef.current, farmTab: farmMode });
    setSelectedSetIds(new Set());
    setPageNumber(1);
    loadedPageRef.current = 1;
    displayedIdsRef.current = new Set();
    displayedSetIdsRef.current = new Set();
    fetchedPpIdsRef.current = new Set();
    inFlightPpIdsRef.current = new Set();
    setPpInfo({});
    setFetchingPpIds(new Set());
    setBeatmaps([]);
    try {
      const res = await window.electron.query(buildQueryTree(), QUERY_LIMIT, order, specialCategory);
      if (!res || typeof res === "string") {
        toast.error(res || "Search failed");
        setError(res || "Search failed");
        setLoading(false);
        return;
      }
      totalRef.current = res.beatmaps;
      setTotal(res.beatmaps);
      setDownloadDetails(res);
      markMainQueryReady();
      if (!farmMode && hideOwnedRef.current) {
        resetUnowned();
        setUnownedHasMore(res.beatmaps > 0);
      } else {
        if (farmMode) {
          await loadFarmPage(1);
        } else {
          await loadPage(1);
        }
        setPageNumber(1);
        loadedPageRef.current = 1;
      }
    } catch (e: any) {
      const msg = e?.message || "Search failed";
      toast.error(msg);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // Re-run the current filters against the server, keeping the user's current
  // page and download selection instead of behaving like a brand-new search.
  const refreshResults = async () => {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await window.electron.query(buildQueryTree(), QUERY_LIMIT, order, specialCategory, true);
      if (!res || typeof res === "string") {
        toast.error(res || "Refresh failed");
        setError(res || "Refresh failed");
        return;
      }
      totalRef.current = res.beatmaps;
      setTotal(res.beatmaps);
      setDownloadDetails(res);
      markMainQueryReady();
      if (hideOwnedRef.current) {
        resetUnowned();
        setUnownedHasMore(res.beatmaps > 0);
      } else {
        await loadPage(pageNumber);
      }
      toast.success("Results refreshed");
    } catch (e: any) {
      const msg = e?.message || "Could not refresh results";
      toast.error(msg);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const resetFilters = () => {
    setSearchText("");
    setStatus("any");
    setMode("osu!");
    setGenre("any");
    setLanguage("any");
    setSpecialCategory("any");
    setMapper("");
    setRangeValues(DEFAULT_RANGES);
    setPpRange(DEFAULT_PP_RANGE);
    setFarmMod("HDDT");
    setFarmPp("");
    hideOwnedRef.current = false;
    setHideOwned(false);
    setSearchResetNonce((nonce) => nonce + 1);
  };

  useEffect(() => {
    if (searchResetNonce === 0) return;
    void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchResetNonce]);

  // If missing-only was left on but the cached search never finished, start it
  // automatically instead of leaving the user on a blank result page.
  useEffect(() => {
    if (!hideOwned || totalRef.current > 0 || beatmaps.length > 0) return;
    void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadPage = async (page: number) => {
    if (!mainQueryReadyRef.current) return;
    const generation = ++pageLoadGenerationRef.current;
    setLoading(true);
    try {
      const res = await window.electron.getBeatmapDetails(page, pageSize);
      if (generation !== pageLoadGenerationRef.current) return;
      if (typeof res === "string" || res === undefined) {
        setBeatmaps([]);
        displayedIdsRef.current = new Set();
        displayedSetIdsRef.current = new Set();
        return;
      }
      displayedIdsRef.current = new Set(res.map((bm) => bm.Id).filter((id) => Number.isFinite(id)));
      displayedSetIdsRef.current = new Set(res.map((bm) => bm.SetId).filter((id) => Number.isFinite(id)));
      setBeatmaps(res);
      const focusSetId = focusSetIdRef.current;
      if (focusSetId) {
        if (res.some((bm) => bm.SetId === focusSetId)) setDetailsSetId(focusSetId);
        consumeFocusSetId();
      }
    } catch {
      if (generation !== pageLoadGenerationRef.current) return;
      setBeatmaps([]);
      displayedIdsRef.current = new Set();
      displayedSetIdsRef.current = new Set();
    } finally {
      if (generation === pageLoadGenerationRef.current) setLoading(false);
    }
  };

  // When farm filter is active, load multiple server pages so each display
  // page shows enough matching maps instead of just a few.
  const FARM_SETS_PER_PAGE = 100;

  const loadFarmPage = async (page: number) => {
    if (!mainQueryReadyRef.current) return;
    const generation = ++pageLoadGenerationRef.current;
    setLoading(true);
    try {
      // Each getBeatmapDetails call costs two round-trips to the filter server
      // (~1.4s each). Asking for all 100 sets in one call instead of five calls
      // of 20 cuts the wait from ~7s to ~1.4s.
      const res = await window.electron.getBeatmapDetails(page, FARM_SETS_PER_PAGE);
      if (generation !== pageLoadGenerationRef.current) return;
      const allMaps: BeatmapDetails[] = typeof res === "string" || res === undefined ? [] : res;
      displayedIdsRef.current = new Set(allMaps.map((bm) => bm.Id).filter((id) => Number.isFinite(id)));
      displayedSetIdsRef.current = new Set(allMaps.map((bm) => bm.SetId).filter((id) => Number.isFinite(id)));
      setBeatmaps(allMaps);
    } catch {
      if (generation !== pageLoadGenerationRef.current) return;
      setBeatmaps([]);
      displayedIdsRef.current = new Set();
      displayedSetIdsRef.current = new Set();
    } finally {
      if (generation === pageLoadGenerationRef.current) setLoading(false);
    }
  };

  // Pull several result pages, keep only sets missing from osu!, and append
  // them to the same grid so the user never has to page through owned maps.
  const loadUnowned = async (maxPages = 40, stopAfter = 60) => {
    if (!mainQueryReadyRef.current || unownedLoadingRef.current || !totalRef.current) return;
    const owned = ownedSetIdsRef.current;
    if (!owned.size) return;
    const generation = unownedGenerationRef.current;
    unownedLoadingRef.current = true;
    resumeUnownedRef.current = false;
    setUnownedScanning(true);
    try {
      const found = await window.electron.getMissingBeatmapSetIds(
        Array.from(owned),
        unownedCursorRef.current,
        Math.max(1, stopAfter),
      );
      if (generation !== unownedGenerationRef.current) return;
      unownedCursorRef.current = found.nextCursor;
      setUnownedCursor(found.nextCursor);
      setUnownedScanned(found.scanned);
      unownedHasMoreRef.current = found.hasMore;
      setUnownedHasMore(found.hasMore);

      if (!found.setIds.length) return;
      const res = await window.electron.getBeatmapDetailsBySetIds(found.setIds);
      if (generation !== unownedGenerationRef.current) return;
      if (typeof res === "string" || res === undefined) return;

      const grouped = new Map<number, BeatmapDetails[]>();
      for (const bm of res) {
        if (!Number.isFinite(bm.SetId) || !Number.isFinite(bm.Id)) continue;
        if (owned.has(bm.SetId) || displayedSetIdsRef.current.has(bm.SetId)) continue;
        const arr = grouped.get(bm.SetId) || [];
        arr.push(bm);
        grouped.set(bm.SetId, arr);
      }
      const fresh = Array.from(grouped.values()).reduce<BeatmapDetails[]>((acc, list) => acc.concat(list), []);
      if (fresh.length) {
        grouped.forEach((_, setId) => displayedSetIdsRef.current.add(setId));
        fresh.forEach((bm: BeatmapDetails) => displayedIdsRef.current.add(bm.Id));
        unownedSetCountRef.current += grouped.size;
        setBeatmaps((prev) => [...prev, ...fresh]);
      }
    } catch (e: any) {
      toast.error(e?.message || "Could not scan for missing maps");
    } finally {
      if (generation === unownedGenerationRef.current) {
        unownedLoadingRef.current = false;
        setUnownedScanning(false);
      }
    }
  };

  // A restored cache already has the user's results. Running a fresh search on
  // mount duplicated in-flight missing-map scans and could reset the grid to
  // empty after navigating away and back. Only actual filter changes re-search.
  const skipInitialSearchRef = useRef(!!cached);
  useEffect(() => {
    if (skipInitialSearchRef.current) {
      skipInitialSearchRef.current = false;
      return;
    }
    void runSearch();
  }, [status, mode, sort, genre, language, specialCategory, mapper, rangeValues]);

  useEffect(() => {
    if (loadedPageRef.current !== pageNumber) {
      loadedPageRef.current = pageNumber;
      if (farmMode) {
        void loadFarmPage(pageNumber);
      } else {
        void loadPage(pageNumber);
      }
    }
  }, [pageNumber, farmMode]);

  useEffect(() => {
    if (previousPageNumberRef.current === pageNumber) return;
    previousPageNumberRef.current = pageNumber;
    resultsGridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [pageNumber]);

  useEffect(() => {
    if (previousUnownedPageNumberRef.current === unownedPageNumber) return;
    previousUnownedPageNumberRef.current = unownedPageNumber;
    resultsGridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [unownedPageNumber]);

  // Start collecting once the owned list, main-process query, and cache are ready.
  // A reset (toggling missing-only, Search, or a late query result cancelling an
  // older scan) sets resumeUnownedRef, so the next scan always begins instead of
  // leaving the page stuck on "Checking missing maps". A normally finished chunk
  // does not set it, so the user still controls deeper scanning with Next ».
  useEffect(() => {
    if (!mainQueryReady || !hideOwned || ownedLoading || !totalRef.current || !ownedSetIdsRef.current.size) return;
    if (!resumeUnownedRef.current || !unownedHasMoreRef.current) return;
    if (beatmaps.length !== 0 || unownedLoadingRef.current || unownedScanning) return;
    void loadUnowned(40, 60);
  }, [mainQueryReady, ownedSetIds, ownedLoading, hideOwned, beatmaps.length, total, unownedScanning]);

  // Clear "downloading" flags once the download engine reports each set as
  // completed or failed, so cards show the animation only while the download is active.
  useEffect(() => {
    if (downloadingSetIds.size === 0) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const statuses = await window.electron.getDownloadsStatus();
        const stillDownloading = new Set<number>();
        const completedNow = new Set<number>();
        for (const setId of Array.from(downloadingSetIds)) {
          const completedIds = statuses.some((s: any) => ((s.completedIds as number[]) || []).includes(setId));
          if (completedIds) {
            completedNow.add(setId);
          } else {
            stillDownloading.add(setId);
          }
        }
        setDownloadingSetIds(stillDownloading);
        setOpenableSetIds((prev) => new Set([...Array.from(prev), ...Array.from(completedNow)]));
      } catch {
        // Keep the flags if status can't be read - they clear when the poll runs again
      }
      timer = setTimeout(check, 1500);
    };
    void check();
    return () => clearTimeout(timer);
  }, [downloadingSetIds.size]);

  const handleDownload = (setId: number) => {
    if (!downloadingSetIds.has(setId)) {
      setDownloadingSetIds((prev) => new Set([...Array.from(prev), setId]));
    }
    void window.electron.downloadSet(setId, modeForSet(setId));
  };

  // Fetch only NM set bounds from Hinamizawa /v3/osu/pp/sets. Farm filtering and
  // all card PP now come from the exact per-difficulty endpoint, so fetching the
  // other 12 mods here was pure overhead (13 API calls per chunk on every search).
  useEffect(() => {
    const ids: number[] = [];
    const unique = new Set<number>();
    for (const bm of (showSavedMaps ? savedBeatmaps : beatmaps)) {
      if (!Number.isFinite(bm.SetId) || unique.has(bm.SetId)) continue;
      unique.add(bm.SetId);
      const key = String(bm.SetId);
      if (fetchedPpIdsRef.current.has(key) || inFlightPpIdsRef.current.has(key)) continue;
      ids.push(bm.SetId);
    }
    if (!ids.length) return;
    ids.forEach((id) => inFlightPpIdsRef.current.add(String(id)));
    setFetchingPpIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(String(id)));
      return next;
    });

    let active = true;
    let retryTimer: number | undefined;
    let abortController: AbortController | undefined;
    const chunks: number[][] = [];
    for (let i = 0; i < ids.length; i += 120) chunks.push(ids.slice(i, i + 120));

    const clearInFlight = () => {
      ids.forEach((id) => inFlightPpIdsRef.current.delete(String(id)));
      setFetchingPpIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(String(id)));
        return next;
      });
    };

    const fetchAll = async (isRetry = false) => {
      abortController = new AbortController();
      let received = 0;
      for (let i = 0; i < chunks.length; i += 3) {
        await Promise.all(
          chunks.slice(i, i + 3).map(async (chunkIds) => {
            const next: Record<string, Record<string, PpInfo>> = {};
            await Promise.all(
              ["NM"].map(async (mod) => {
                let res: Record<string, PpInfo> = {};
                try {
                  if (typeof window.electron?.getBeatmapPp === "function") {
                    res = await window.electron.getBeatmapPp(chunkIds, mod);
                  }
                } catch { /* fall through */ }
                if (!res || Object.keys(res).length === 0) {
                  res = await fetchPpDirect(chunkIds, mod, abortController!.signal).catch(() => ({}));
                }
                for (const [setId, info] of Object.entries(res || {})) {
                  if (!next[setId]) next[setId] = {};
                  next[setId][mod] = info;
                }
              }),
            );
            if (!active) return;
            received += Object.keys(next).length;
            setPpInfo((prev) => ({ ...prev, ...next }));
            chunkIds.forEach((id) => {
              const key = String(id);
              inFlightPpIdsRef.current.delete(key);
              if (next[key]) fetchedPpIdsRef.current.add(key);
            });
            setFetchingPpIds((prev) => {
              const nextSet = new Set(prev);
              chunkIds.forEach((id) => nextSet.delete(String(id)));
              return nextSet;
            });
          }),
        );
        if (!active) return;
      }
      // The API can intermittently return nothing - retry once before giving up.
      if (!received && !isRetry) {
        retryTimer = window.setTimeout(() => {
          if (active) void fetchAll(true);
        }, 1000);
        return;
      }
      clearInFlight();
    };
    // Small delay so cards paint first, then PP fetches in the background.
    const startTimer = window.setTimeout(() => void fetchAll(), 50);
    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      window.clearTimeout(startTimer);
      abortController?.abort();
      clearInFlight();
    };
  }, [beatmaps, savedBeatmaps, showSavedMaps]);

  // Persist the visible results so the user never loses maps they waited for.
  useEffect(() => {
    // Never store a pre-search empty state, but do save scan progress while the
    // missing-only scan is running so closing/reopening continues where it left off.
    if (beatmaps.length === 0 && !total) return;
    // Don't cache focusSetId searches — they only show one map and would
    // otherwise keep filtering the page to that single set.
    if (usedFocusSetRef.current) {
      usedFocusSetRef.current = false;
      return;
    }
    saveSearchCache({
      version: SEARCH_CACHE_VERSION,
      filtersKey: resultFiltersKeyRef.current,
      beatmaps: compactBeatmaps(beatmaps),
      total,
      downloadDetails: compactDownloadDetails(downloadDetails),
      pageNumber,
      unownedCursor,
      unownedScanned,
      unownedPageNumber,
      unownedHasMore,
      unownedSetCount: unownedSetCountRef.current,
      selectedSetIds: Array.from(selectedSetIds),
      selectedDifficulty,
      ppInfo,
      exactPp,
      fetchedPpIds: Array.from(fetchedPpIdsRef.current),
      displayedIds: Array.from(displayedIdsRef.current),
      displayedSetIds: Array.from(displayedSetIdsRef.current),
      savedAt: Date.now(),
    }, farmMode);
  }, [
    beatmaps,
    total,
    downloadDetails,
    pageNumber,
    unownedCursor,
    unownedScanned,
    unownedPageNumber,
    unownedHasMore,
    selectedSetIds,
    selectedDifficulty,
    ppInfo,
    exactPp,
  ]);

  // After an app restart the main process has no filter result of its own, so
  // quietly re-run the same query for full-result downloads while cached cards
  // are already on screen.
  useEffect(() => {
    if (!restoredFromStorage.current || !cached?.downloadDetails) return;
    let active = true;
    let retryTimer: number | undefined;
    const refresh = async (isRetry = false) => {
      try {
        const res = await window.electron.query(buildQueryTree(), QUERY_LIMIT, order, specialCategory);
        if (!active) return;
        if (!res || typeof res === "string") throw new Error(res || "Refresh failed");
        totalRef.current = res.beatmaps;
        setTotal(res.beatmaps);
        setDownloadDetails(res);
        markMainQueryReady();
      } catch {
        if (!active) return;
        if (!isRetry) {
          retryTimer = window.setTimeout(() => void refresh(true), 1500);
        } else {
          toast.error("Could not refresh search data. Press Search to load details.");
          markMainQueryReady();
        }
      }
    };
    void refresh();
    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Group beatmaps by SetId so each map set shows once, not once per difficulty.
  const beatmapSets = useMemo(() => {
    const groups = new Map<number, BeatmapDetails[]>();
    const displayedBeatmaps = showSavedMaps ? savedBeatmaps : beatmaps;
    for (const bm of displayedBeatmaps) {
      const arr = groups.get(bm.SetId) || [];
      arr.push(bm);
      groups.set(bm.SetId, arr);
    }
    return Array.from(groups.entries());
  }, [beatmaps, savedBeatmaps, showSavedMaps]);

  const visibleBeatmapSets = useMemo(() => {
    const target = Number(farmPp.trim());
    const hasTarget = Number.isFinite(target) && target > 0;
    const targetMax = Number(farmPpMax.trim());
    const hasTargetMax = Number.isFinite(targetMax) && targetMax > 0;

    // Best exact 100% PP for the selected mod across this set's difficulties.
    const bestPpForSet = (difficulties: BeatmapDetails[], mod: Mod): number | null => {
      let best: number | null = null;
      for (const difficulty of difficulties) {
        const pp = exactPpFor(exactPp, difficulty.Id, mod);
        if (pp != null && (best == null || pp > best)) best = pp;
      }
      return best;
    };

    // AR/BPM/Stars are applied here as well as in the server query so the
    // loaded cards react immediately when the farm picker changes.
    const matchesRanges = (difficulties: BeatmapDetails[]) => {
      const active = ["Ar", "Bpm", "Stars"]
        .map((field) => ({
          field,
          min: rangeValues[field]?.min?.trim() || "",
          max: rangeValues[field]?.max?.trim() || "",
        }))
        .filter((range) => range.min || range.max);
      if (!active.length) return true;
      return difficulties.some((difficulty) => active.every(({ field, min, max }) => {
        let value: number;
        if (farmModAdjusted) {
          // Use mod-adjusted values from the exact PP data.
          const exact = exactPp[String(difficulty.Id)]?.[ppModKey(farmMod)];
          const modField = field === "Ar" ? "ar" : field === "Bpm" ? "bpm" : "stars";
          value = Number(exact?.[modField as keyof typeof exact]);
        } else {
          value = Number((difficulty as unknown as Record<string, number>)[field]);
        }
        if (!Number.isFinite(value)) return false;
        if (min && value < Number(min)) return false;
        if (max && value > Number(max)) return false;
        return true;
      }));
    };

    const applyPostFilters = (items: Array<[number, BeatmapDetails[]]>) => {
      let out = items.filter(([, difficulties]) => matchesRanges(difficulties));
      if (hasTarget || hasTargetMax) {
        out = out.filter(([, difficulties]) => {
          const setKey = String(difficulties[0].SetId);
          // Keep cards visible until their exact PP arrives.
          if (fetchingPpIds.has(setKey) || difficulties.some((d) => fetchingExactIds.has(String(d.Id)))) return true;
          const pp = bestPpForSet(difficulties, farmMod);
          // Keep cards without PP data visible until their data loads, so maps
          // that should match (e.g. 100pp NM → 200+pp HDDT) aren't hidden.
          if (pp == null) return true;
          if (hasTarget && pp < target) return false;
          if (hasTargetMax && pp > targetMax) return false;
          return true;
        });
      }
      // The dedicated Farm Finder tab always sorts by the selected mod's exact
      // 100% PP, even before a PP range is entered.
      if (farmMode || hasTarget || hasTargetMax) {
        out = out.slice().sort((a, b) =>
          (bestPpForSet(b[1], farmMod) ?? -1) - (bestPpForSet(a[1], farmMod) ?? -1),
        );
      }
      return out;
    };

    let sets = beatmapSets;
    if (showSavedMaps) return applyPostFilters(sets);
    if (!farmMode && hideOwned) {
      const start = (unownedPageNumber - 1) * missingPageSize;
      sets = beatmapSets.slice(start, start + missingPageSize);
    }
    const min = ppRange.min.trim();
    const max = ppRange.max.trim();
    if (min || max) {
      sets = sets.filter(([, difficulties]) => {
        const setKey = String(difficulties[0].SetId);
        // Keep cards visible until their real PP arrives, otherwise the whole
        // page briefly disappears whenever a PP range is entered.
        if (fetchingPpIds.has(setKey)) return true;
        const pp = ppInfo[setKey]?.NM?.maxPp;
        if (pp == null) return false;
        if (min && pp < Number(min)) return false;
        if (max && pp > Number(max)) return false;
        return true;
      });
    }
    return applyPostFilters(sets);
  }, [beatmapSets, ppInfo, exactPp, ppRange, farmMod, farmPp, farmPpMax, farmModAdjusted, farmMode, fetchingPpIds, fetchingExactIds, hideOwned, unownedPageNumber, showSavedMaps, rangeValues]);

  // Best rank you've earned on each difficulty (beatmapId). The profile now
  // carries the full top-100 + recent ranks, so a played map actually shows its
  // grade on a normal card instead of only on the five Home top plays.
  const rankByBeatmapId = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, rank] of Object.entries(osuProfile?.playRanks ?? {})) {
      const beatmapId = Number(id);
      if (Number.isFinite(beatmapId) && beatmapId > 0 && rank && !map.has(beatmapId)) {
        map.set(beatmapId, displayRank(rank));
      }
    }
    // Fallback for profiles cached before playRanks existed.
    for (const score of [...(osuProfile?.topPlays ?? []), ...(osuProfile?.recentPlays ?? [])]) {
      if (score.rank && !map.has(score.beatmapId)) map.set(score.beatmapId, displayRank(score.rank));
    }
    return map;
  }, [osuProfile]);

  // Mods used for each of those grades, so the rank pill can show e.g. HDDT.
  const modsByBeatmapId = useMemo(() => {
    const map = new Map<number, string>();
    for (const [id, mods] of Object.entries(osuProfile?.playRankMods ?? {})) {
      const beatmapId = Number(id);
      if (Number.isFinite(beatmapId) && beatmapId > 0 && mods && !map.has(beatmapId)) map.set(beatmapId, mods);
    }
    for (const score of [...(osuProfile?.topPlays ?? []), ...(osuProfile?.recentPlays ?? [])]) {
      if (!map.has(score.beatmapId)) map.set(score.beatmapId, displayMods(score.mods));
    }
    return map;
  }, [osuProfile]);

  // Top-100/recent only cover a fraction of played maps. Look up every
  // difficulty of every visible card through osu!'s get_scores API (cached in
  // the main process) so older plays get a rank on the card/dropdown/details.
  const [extraPlayRanks, setExtraPlayRanks] = useState<Record<string, { rank: string; mods: string }>>({});
  const [resolvedRankIds, setResolvedRankIds] = useState<Record<string, boolean>>({});
  const requestedRankIdsRef = useRef<Set<number>>(new Set());
  const visibleRankIds = useMemo(() => {
    const selected: number[] = [];
    const others: number[] = [];
    const seen = new Set<number>();
    for (const [setId, difficulties] of visibleBeatmapSets) {
      const version = selectedDifficulty[String(setId)] || difficulties[0]?.Version || "Standard";
      const chosen = difficulties.find((d) => d.Version === version) || difficulties[0];
      if (chosen?.Id && !seen.has(chosen.Id)) {
        seen.add(chosen.Id);
        selected.push(chosen.Id);
      }
      for (const diff of difficulties) {
        if (diff?.Id && !seen.has(diff.Id)) {
          seen.add(diff.Id);
          others.push(diff.Id);
        }
      }
    }
    return { selected, others, all: [...selected, ...others] };
  }, [visibleBeatmapSets, selectedDifficulty]);
  const visibleRankIdsKey = visibleRankIds.all.join(",");
  const visibleRankIdsRef = useRef(visibleRankIds);
  visibleRankIdsRef.current = visibleRankIds;
  const rankByBeatmapIdRef = useRef(rankByBeatmapId);
  rankByBeatmapIdRef.current = rankByBeatmapId;

  useEffect(() => {
    // Like Home's Next Play Picker, only use the osu! API when it's actually active.
    if (!legacyKeyReady || !osuProfile || !visibleRankIdsKey) return;
    const ids = visibleRankIdsRef.current;
    const known = rankByBeatmapIdRef.current;
    const pendingSelected = ids.selected.filter((id) => !known.has(id) && !requestedRankIdsRef.current.has(id));
    const pendingOthers = ids.others.filter((id) => !known.has(id) && !requestedRankIdsRef.current.has(id));
    if (!pendingSelected.length && !pendingOthers.length) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      const fetchChunk = async (chunk: number[]) => {
        if (!active || !chunk.length) return;
        chunk.forEach((id) => requestedRankIdsRef.current.add(id));
        try {
          const result = await window.electron.getBeatmapPlayRanks(chunk, modeToNumber[mode]);
          if (!active) return;
          if (!result.ok) {
            chunk.forEach((id) => requestedRankIdsRef.current.delete(id));
            return;
          }
          const found: Record<string, { rank: string; mods: string }> = {};
          for (const [id, info] of Object.entries(result.ranks)) {
            if (info?.rank) found[id] = { rank: displayRank(info.rank), mods: info.mods || "NM" };
          }
          if (Object.keys(found).length) setExtraPlayRanks((prev) => ({ ...prev, ...found }));
          const resolvedPatch: Record<string, boolean> = {};
          for (const id of chunk) resolvedPatch[`${mode}:${id}`] = true;
          setResolvedRankIds((prev) => ({ ...prev, ...resolvedPatch }));
        } catch {
          chunk.forEach((id) => requestedRankIdsRef.current.delete(id));
        }
      };

      // Selected diffs first for fast card pills, then all other diffs for
      // dropdown/details. Small first batch = faster first visible result.
      const first = pendingSelected.slice(0, 15);
      const restSelected: number[][] = [];
      for (let i = 15; i < pendingSelected.length; i += 50) restSelected.push(pendingSelected.slice(i, i + 50));
      if (first.length) await fetchChunk(first);

      const otherChunks: number[][] = [];
      for (let i = 0; i < pendingOthers.length; i += 25) otherChunks.push(pendingOthers.slice(i, i + 25));
      const remaining = [...restSelected, ...otherChunks];
      const waveSize = 3;
      for (let i = 0; i < remaining.length; i += waveSize) {
        if (!active) return;
        await Promise.all(remaining.slice(i, i + waveSize).map((chunk) => fetchChunk(chunk)));
      }
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [visibleRankIdsKey, osuProfile, mode, legacyKeyReady]);

  const rankByBeatmapIdWithLookup = useMemo(() => {
    const merged = new Map(rankByBeatmapId);
    for (const [id, info] of Object.entries(extraPlayRanks)) {
      const beatmapId = Number(id);
      if (Number.isFinite(beatmapId) && beatmapId > 0 && info?.rank && !merged.has(beatmapId)) {
        merged.set(beatmapId, info.rank);
      }
    }
    return merged;
  }, [rankByBeatmapId, extraPlayRanks]);

  const modsByBeatmapIdWithLookup = useMemo(() => {
    const merged = new Map(modsByBeatmapId);
    for (const [id, info] of Object.entries(extraPlayRanks)) {
      const beatmapId = Number(id);
      if (Number.isFinite(beatmapId) && beatmapId > 0 && info?.rank && !merged.has(beatmapId)) {
        merged.set(beatmapId, info.mods || "NM");
      }
    }
    return merged;
  }, [modsByBeatmapId, extraPlayRanks]);

  const videoAvailability = useBeatmapSetVideos(visibleBeatmapSets.map(([setId]) => setId));

  // Exact PP is fetched per difficulty once and cached. Prioritize selected
  // difficulties so visible card values appear fast, then load remaining diffs.
  const loadExactPp = useCallback(async (ids: number[], force = false) => {
    const unique = Array.from(new Set(ids.filter((id) => Number.isFinite(id) && id > 0)));
    if (!unique.length) return;
    const pending = force
      ? unique
      : unique.filter((id) => !fetchedExactIdsRef.current.has(String(id)) && !exactInFlightRef.current.has(String(id)));
    if (!pending.length) return;

    const markFetching = (chunk: number[], on: boolean) => {
      if (force) return;
      setFetchingExactIds((prev) => {
        const next = new Set(prev);
        chunk.forEach((id) => { if (on) next.add(String(id)); else next.delete(String(id)); });
        return next;
      });
    };

    const runChunk = async (chunk: number[]) => {
      if (!chunk.length) return;
      chunk.forEach((id) => exactInFlightRef.current.add(String(id)));
      markFetching(chunk, true);
      try {
        const result = (await window.electron.getBeatmapPpAll(chunk, force)) || {};
        if (Object.keys(result).length) setExactPp((prev) => ({ ...prev, ...result }));
        chunk.forEach((id) => { if (result[String(id)]) fetchedExactIdsRef.current.add(String(id)); });
      } catch {
        // Leave missing IDs for a later attempt.
      } finally {
        chunk.forEach((id) => exactInFlightRef.current.delete(String(id)));
        markFetching(chunk, false);
      }
    };

    // Smaller first batch gives quick first paint; remaining batches run in
    // limited parallel to keep total load time down without flooding requests.
    const first = pending.slice(0, 20);
    const rest: number[][] = [];
    for (let i = 20; i < pending.length; i += 25) rest.push(pending.slice(i, i + 25));
    await runChunk(first);
    const waveSize = 2;
    for (let i = 0; i < rest.length; i += waveSize) {
      await Promise.all(rest.slice(i, i + waveSize).map(runChunk));
    }
  }, []);

  useEffect(() => {
    const selected: number[] = [];
    const others: number[] = [];
    const seen = new Set<number>();
    for (const [setId, difficulties] of visibleBeatmapSets) {
      const version = selectedDifficulty[String(setId)] || difficulties[0]?.Version || "Standard";
      const chosen = difficulties.find((d) => d.Version === version) || difficulties[0];
      if (chosen?.Id && !seen.has(chosen.Id)) { seen.add(chosen.Id); selected.push(chosen.Id); }
      for (const d of difficulties) {
        if (d?.Id && !seen.has(d.Id)) { seen.add(d.Id); others.push(d.Id); }
      }
    }
    const ids = [...selected, ...others];
    if (ids.length) void loadExactPp(ids);
  }, [visibleBeatmapSets, selectedDifficulty, loadExactPp]);

  // Exact PP loads once on first render and stays cached for an hour (EXACT_PP_TTL_MS).
  // No background auto-refresh: forcing a full re-fetch every minute was what made
  // the page feel slow (hundreds of Hinamizawa calls per minute on Farm Finder).

  const toggleSetSelection = (setId: number) => {
    setSelectedSetIds((prev) => {
      const next = new Set(prev);
      if (next.has(setId)) next.delete(setId);
      else next.add(setId);
      return next;
    });
  };

  const toggleSavedSet = (setId: number) => {
    setSavedSetIds((prev) =>
      prev.includes(setId) ? prev.filter((id) => id !== setId) : [setId, ...prev],
    );
  };

  const allOnPageSelected = visibleBeatmapSets.length > 0 && visibleBeatmapSets.every(([id]) => selectedSetIds.has(id));
  const toggleAllOnPage = () => {
    setSelectedSetIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) visibleBeatmapSets.forEach(([id]) => next.delete(id));
      else visibleBeatmapSets.forEach(([id]) => next.add(id));
      return next;
    });
  };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const unownedChunkCount = Math.max(1, total);
  const unownedPageCount = Math.max(1, Math.ceil(beatmapSets.length / missingPageSize));

  // Show a small window of pages around the current one so you can always
  // reach the next page even when there are thousands of results.
  const pageButtons: (number | "…")[] = (() => {
    const nums = new Set<number>([1]);
    for (let n = Math.max(2, pageNumber - 2); n <= Math.min(pageCount - 1, pageNumber + 2); n++) nums.add(n);
    if (pageCount > 1) nums.add(pageCount);
    const sorted = Array.from(nums).sort((a, b) => a - b);
    const out: (number | "…")[] = [];
    sorted.forEach((n, i) => {
      if (i > 0 && n - sorted[i - 1] > 1) out.push("…");
      out.push(n);
    });
    return out;
  })();

  const unownedPageButtons: (number | "…")[] = (() => {
    const nums = new Set<number>([1]);
    for (let n = Math.max(2, unownedPageNumber - 2); n <= Math.min(unownedPageCount - 1, unownedPageNumber + 2); n++) nums.add(n);
    if (unownedPageCount > 1) nums.add(unownedPageCount);
    const sorted = Array.from(nums).sort((a, b) => a - b);
    const out: (number | "…")[] = [];
    sorted.forEach((n, i) => {
      if (i > 0 && n - sorted[i - 1] > 1) out.push("…");
      out.push(n);
    });
    return out;
  })();

  const goToUnownedPage = async (target: number) => {
    if (target < 1 || target === unownedPageNumber) return;
    let guard = 0;
    while (target * missingPageSize > unownedSetCountRef.current && unownedHasMoreRef.current && guard < 10) {
      await loadUnowned(20, 60);
      guard += 1;
    }
    if (target * missingPageSize <= unownedSetCountRef.current) setUnownedPageNumber(target);
  };

  // Rendered above and below the cards so you never have to scroll back to the
  // top just to move to the next page.
  const paginationControls = (position: "top" | "bottom" = "top") => showSavedMaps ? null : (
    <div className={`${position === "bottom" ? "mt-5 border-t border-white/5 pt-4" : ""} flex justify-center items-center gap-1`}>
      {hideOwned ? (
        <>
          <button
            type="button"
            onClick={() => setUnownedPageNumber(Math.max(1, unownedPageNumber - 1))}
            disabled={unownedPageNumber === 1 || unownedScanning || !mainQueryReady}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-semibold border transition-all ${unownedPageNumber === 1 || unownedScanning || !mainQueryReady ? "text-slate-500 border-white/10 bg-white/[0.02]" : "text-white border-pink-500/30 bg-pink-500/10 hover:border-pink-500"}`}
          >
            « Prev
          </button>
          {unownedPageButtons.map((p, i) =>
            p === "…" ? (
              <span key={`gap-${position}-${i}`} className="px-1 text-[11px] text-slate-500">…</span>
            ) : (
              <button key={`page-${position}-${p}`} type="button" onClick={() => void goToUnownedPage(p)} disabled={unownedScanning || !mainQueryReady} className={`w-8 h-8 rounded-lg text-[11px] font-mono font-bold flex items-center justify-center transition-all border ${unownedPageNumber === p ? "bg-gradient-to-r from-[rgb(var(--accent-500))] to-[rgb(var(--accent-700))] text-white border-transparent shadow-[0_0_16px_rgb(var(--accent-500)/0.35)]" : "text-slate-400 border-white/10 bg-white/[0.02] hover:text-white hover:border-white/20"}`}>
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => void goToUnownedPage(unownedPageNumber + 1)}
            disabled={unownedScanning || !mainQueryReady || (!unownedHasMore && unownedPageNumber >= unownedPageCount)}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-semibold border transition-all ${unownedScanning || !mainQueryReady || (!unownedHasMore && unownedPageNumber >= unownedPageCount) ? "text-slate-500 border-white/10 bg-white/[0.02]" : "text-white border-pink-500/30 bg-pink-500/10 hover:border-pink-500"}`}
          >
            {!mainQueryReady ? "Refreshing…" : unownedScanning ? "Scanning…" : "Next »"}
          </button>
          <span className="ml-3 text-[10px] font-mono text-slate-500">Page {unownedPageNumber} of {unownedPageCount}</span>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setPageNumber(Math.max(1, pageNumber - 1))}
            disabled={pageNumber === 1 || loading}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-semibold border transition-all ${pageNumber === 1 || loading ? "text-slate-500 border-white/10 bg-white/[0.02]" : "text-white border-pink-500/30 bg-pink-500/10 hover:border-pink-500"}`}
          >
            « Prev
          </button>
          {pageButtons.map((p, i) =>
            p === "…" ? (
              <span key={`gap-${position}-${i}`} className="px-1 text-[11px] text-slate-500">…</span>
            ) : (
              <button key={`page-${position}-${p}`} type="button" onClick={() => setPageNumber(p)} disabled={loading} className={`w-8 h-8 rounded-lg text-[11px] font-mono font-bold flex items-center justify-center transition-all border ${pageNumber === p ? "bg-gradient-to-r from-[rgb(var(--accent-500))] to-[rgb(var(--accent-700))] text-white border-transparent shadow-[0_0_16px_rgb(var(--accent-500)/0.35)]" : "text-slate-400 border-white/10 bg-white/[0.02] hover:text-white hover:border-white/20"}`}>
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => setPageNumber(Math.min(pageCount, pageNumber + 1))}
            disabled={pageNumber >= pageCount || loading}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-semibold border transition-all ${pageNumber >= pageCount || loading ? "text-slate-500 border-white/10 bg-white/[0.02]" : "text-white border-pink-500/30 bg-pink-500/10 hover:border-pink-500"}`}
          >
            Next »
          </button>
          <span className="ml-3 text-[10px] font-mono text-slate-500">Page {pageNumber} of {pageCount}</span>
        </>
      )}
    </div>
  );

  const setRange = (field: string, bound: "min" | "max", value: string) =>
    setRangeValues((prev) => ({ ...prev, [field]: { ...prev[field], [bound]: value } }));

  const activeFilters: { key: string; label: string; remove: () => void }[] = [];
  if (searchText.trim()) activeFilters.push({
    key: "search",
    label: `Search: ${searchText.trim()}`,
    remove: () => {
      setSearchText("");
      setSearchResetNonce((nonce) => nonce + 1);
    },
  });
  if (status !== "any") activeFilters.push({ key: "status", label: STATUS_LABELS[status], remove: () => setStatus("any") });
  if (mode !== "any") activeFilters.push({ key: "mode", label: MODE_LABELS[mode], remove: () => setMode("any") });
  if (genre !== "any") activeFilters.push({ key: "genre", label: `Genre: ${genre}`, remove: () => setGenre("any") });
  if (language !== "any") activeFilters.push({ key: "language", label: `Language: ${language}`, remove: () => setLanguage("any") });
  if (mapper.trim()) activeFilters.push({ key: "mapper", label: `Mapper: ${mapper.trim()}`, remove: () => setMapper("") });
  for (const [field, range] of Object.entries(rangeValues)) {
    if (range.min) activeFilters.push({
      key: `${field}-min`,
      label: `${field === "TotalLength" ? "Length" : field}: min ${range.min}${field === "TotalLength" ? "s" : ""}`,
      remove: () => setRange(field, "min", ""),
    });
    if (range.max) activeFilters.push({
      key: `${field}-max`,
      label: `${field === "TotalLength" ? "Length" : field}: max ${range.max}${field === "TotalLength" ? "s" : ""}`,
      remove: () => setRange(field, "max", ""),
    });
  }
  if (ppRange.min) activeFilters.push({ key: "pp-min", label: `PP: min ${ppRange.min}`, remove: () => setPpRange({ ...ppRange, min: "" }) });
  if (ppRange.max) activeFilters.push({ key: "pp-max", label: `PP: max ${ppRange.max}`, remove: () => setPpRange({ ...ppRange, max: "" }) });
  if (farmMode && (farmPp.trim() || farmPpMax.trim())) {
    const minLabel = farmPp.trim() ? `${farmPp.trim()}` : "0";
    const maxLabel = farmPpMax.trim() ? `${farmPpMax.trim()}` : "∞";
    activeFilters.push({
      key: "farm-pp",
      label: `Farm ${farmMod} ${minLabel}–${maxLabel}pp at 100%`,
      remove: () => { setFarmPp(""); setFarmPpMax(""); },
    });
  }
  if (hideOwned) activeFilters.push({ key: "missing", label: "Missing maps only", remove: () => handleHideOwnedChange(false) });

  const farmRangeInput = (label: string, field: string) => (
    <div className="min-w-0">
      <span className="text-[10px] font-mono font-semibold text-slate-500 uppercase tracking-wider block mb-1">{label}</span>
      <div className="flex gap-2">
        <input
          type="number"
          value={rangeValues[field]?.min ?? ""}
          onChange={(e) => setRange(field, "min", e.target.value)}
          placeholder="min"
          aria-label={`Farm ${field} minimum`}
          className="w-full min-w-0 !py-2 !px-2 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-slate-300 focus:border-[#FF3D8B]/60 focus:outline-none"
        />
        <input
          type="number"
          value={rangeValues[field]?.max ?? ""}
          onChange={(e) => setRange(field, "max", e.target.value)}
          placeholder="max"
          aria-label={`Farm ${field} maximum`}
          className="w-full min-w-0 !py-2 !px-2 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-slate-300 focus:border-[#FF3D8B]/60 focus:outline-none"
        />
      </div>
    </div>
  );

  const modSelectorPortal = modSelectorOpen
    ? createPortal(
        <div
          ref={modSelectorPortalRef}
          id="map-search-card-mod-picker"
          data-testid="card-mod-picker"
          role="dialog"
          aria-label="Card mods"
          style={{ left: modSelectorPos.left, top: modSelectorPos.top }}
          className="fixed z-[9999] w-80 rounded-2xl border border-white/10 bg-[#10101c]/95 p-4 shadow-[0_20px_60px_rgba(0,0,0,.5)] backdrop-blur"
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <p className="mb-1 font-mono text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">
                All card mods · {visibleMods.length} of {CARD_MODS.length} on cards
              </p>
              <p className="mb-3 font-mono text-[9px] text-slate-600">🔒 = always shown on every card</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => { setVisibleMods([...CARD_MODS]); }}
                data-testid="card-mods-all"
                className="font-mono text-[9px] font-semibold text-slate-500 transition-colors hover:text-pink-300"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => { setVisibleMods(CARD_MODS.filter((m) => LOCKED_MODS.has(m as Mod))); }}
                data-testid="card-mods-clear"
                className="font-mono text-[9px] font-semibold text-slate-500 transition-colors hover:text-rose-300"
              >
                Clear
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5" data-testid="card-mod-list">
            {visibleMods.map((mod, index) => {
              const locked = LOCKED_MODS.has(mod as Mod);
              const chipTone = locked
                ? "cursor-not-allowed border-pink-500/40 bg-pink-500/15 text-pink-200"
                : "border-[#FF3D8B]/40 bg-gradient-to-b from-[#FF3D8B]/20 to-[#FF3D8B]/10 text-pink-100 shadow-[0_0_14px_rgba(255,61,139,.16)]";
              const arrowTone = locked ? "text-pink-200/70" : "text-pink-200/80";
              return (
                <span
                  key={mod}
                  data-card-mod={mod}
                  data-locked={locked ? "true" : "false"}
                  data-shown="true"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] ${chipTone}`}
                >
                  <span>{locked ? `🔒 ${mod}` : mod}</span>
                  <button
                    type="button"
                    title="Move left"
                    aria-label={`Move ${mod} left`}
                    disabled={index === 0 || locked}
                    onClick={() => setVisibleMods((prev) => {
                      if (index === 0 || locked) return prev;
                      const next = [...prev];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      return next;
                    })}
                    className={`text-[9px] transition-colors hover:text-white disabled:opacity-30 ${arrowTone}`}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    title="Move right"
                    aria-label={`Move ${mod} right`}
                    disabled={index === visibleMods.length - 1 || locked}
                    onClick={() => setVisibleMods((prev) => {
                      if (index === prev.length - 1 || locked) return prev;
                      const next = [...prev];
                      [next[index + 1], next[index]] = [next[index], next[index + 1]];
                      return next;
                    })}
                    className={`text-[9px] transition-colors hover:text-white disabled:opacity-30 ${arrowTone}`}
                  >
                    →
                  </button>
                  <button
                    type="button"
                    title="Hide this mod"
                    aria-label={`Hide ${mod}`}
                    disabled={locked}
                    onClick={() => setVisibleMods((prev) => {
                      if (locked) return prev;
                      const next = prev.filter((item) => item !== mod);
                      return next.length ? next : prev;
                    })}
                    className={`text-[9px] transition-colors hover:text-white disabled:opacity-30 ${arrowTone}`}
                  >
                    ×
                  </button>
                </span>
              );
            })}
            {CARD_MODS.filter((mod) => !visibleMods.includes(mod)).map((mod) => (
              <button
                key={mod}
                type="button"
                title={`Show ${mod} on cards`}
                aria-label={`Show ${mod} on cards`}
                data-card-mod={mod}
                data-locked="false"
                data-shown="false"
                onClick={() => setVisibleMods((prev) => [...prev, mod])}
                className="rounded-lg border border-white/10 bg-white/[0.025] px-2 py-1 font-mono text-[10px] font-bold text-slate-400 transition-colors hover:border-white/25 hover:bg-white/[0.05] hover:text-white"
              >
                + {mod}
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )
    : null;

  // Keep this guard after every hook in this component: returning before the
  // hooks above would change the hook order when `validPath` resolves late.
  if (!validPath) return <InvalidPath />;

  return (
    <div className="map-search-page flex flex-col w-full gap-6 pb-6">
      {/* Search bar */}
      <section className="px-6 sm:px-8 lg:px-12">
        <div className="relative max-w-5xl mx-auto">
          <div className="flex items-center justify-center gap-2">
            <div className={`relative min-w-0 transition-all duration-300 ease-out ${searchExpanded ? "w-full max-w-[680px] flex-1" : "w-[118px]"}`}>
              <div
                onClick={() => {
                  if (!searchExpanded) {
                    setSearchExpanded(true);
                    window.requestAnimationFrame(() => searchInputRef.current?.focus());
                  }
                }}
                className={`relative flex ${searchExpanded ? "h-[40px]" : "h-[44px]"} items-center rounded-xl border transition-all duration-300 ease-out ${
                  searchExpanded
                    ? "w-full border-white/8 bg-[#0e0e14]"
                    : "w-full cursor-pointer border-white/6 bg-[#11111a]/50 hover:border-white/12 hover:bg-[#11111a]/70"
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    if (!searchExpanded) return;
                    e.stopPropagation();
                    runSearch();
                  }}
                  disabled={loading}
                  aria-label={searchExpanded ? "Run search" : "Open search"}
                  title={searchExpanded ? "Search" : "Open search"}
                  className={`grid ${searchExpanded ? "h-[38px] w-[38px]" : "h-[42px] w-[42px]"} shrink-0 place-items-center rounded-l-xl transition-colors duration-200 ${
                    searchExpanded ? "text-slate-400 hover:text-[rgb(var(--accent-soft))] disabled:opacity-60" : "text-[rgb(var(--accent-soft))] hover:text-white"
                  }`}
                >
                  {loading ? (
                    <CircularProgress size={14} className="!text-[rgb(var(--accent-soft))]" />
                  ) : (
                    <SearchRounded style={{ fontSize: 18 }} />
                  )}
                </button>

                <div className="relative min-w-0 flex-1">
                  <span
                    className={`pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-slate-400 transition-all duration-200 ${
                      searchExpanded ? "translate-x-1 opacity-0" : "translate-x-0 opacity-100"
                    }`}
                  >
                    Search
                  </span>
                  <input
                    ref={searchInputRef}
                    type="text"
                    aria-label="Search beatmaps"
                    placeholder="Search maps..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    onFocus={() => setSearchExpanded(true)}
                    onBlur={() => { if (!searchText.trim()) setSearchExpanded(false); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") runSearch();
                      if (e.key === "Escape" && !searchText.trim()) {
                        (e.target as HTMLInputElement).blur();
                        setSearchExpanded(false);
                      }
                    }}
                    className={`h-[38px] w-full min-w-0 !border-0 !bg-transparent !px-0 !py-0 pr-[76px] text-sm text-slate-200 !shadow-none outline-none !ring-0 focus:!ring-0 placeholder:text-slate-600 transition-opacity duration-200 ${
                      searchExpanded ? "opacity-100" : "opacity-0 pointer-events-none"
                    }`}
                    style={{ backgroundColor: "transparent", border: "none", boxShadow: "none" }}
                    tabIndex={searchExpanded ? 0 : -1}
                  />
                </div>

                <div className={`grid h-[38px] w-[36px] shrink-0 place-items-center transition-opacity duration-150 ${searchExpanded && searchText ? "opacity-100" : "opacity-0 pointer-events-none"}`}>
                  <button
                    type="button"
                    aria-label="Clear search"
                    title="Clear"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSearchText("");
                      setSearchExpanded(true);
                      window.requestAnimationFrame(() => searchInputRef.current?.focus());
                    }}
                    className="grid h-6 w-6 place-items-center rounded-md text-slate-500 transition-colors hover:bg-white/[0.08] hover:text-slate-200"
                    tabIndex={searchExpanded && searchText ? 0 : -1}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                {searchExpanded && (
                  <div className="grid h-[38px] w-[36px] shrink-0 place-items-center">
                    <button
                      type="button"
                      onClick={() => void refreshResults()}
                      disabled={loading}
                      title="Refresh current results from the server"
                      aria-label="Refresh current results"
                      className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-[rgb(var(--accent-soft))] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                        <polyline points="21 3 21 9 15 9" />
                      </svg>
                    </button>
                  </div>
                )}
              </div>
            </div>
            {!searchExpanded && (
              <button
                type="button"
                onClick={() => void refreshResults()}
                disabled={loading}
                title="Refresh current results from the server"
                aria-label="Refresh current results"
                className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] text-slate-300 transition-colors hover:border-cyan-400/50 hover:bg-[#FF3D8B]/10 hover:text-pink-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <polyline points="21 3 21 9 15 9" />
                </svg>
              </button>
            )}
            {modSelectorPortal}
          </div>
          <p className="mt-2 text-xs text-slate-500">Search by song title, artist, or mapper name · Enter to search · Esc to close details</p>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => setShowSavedMaps((visible) => !visible)}
              aria-pressed={showSavedMaps}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-mono font-semibold transition-colors ${showSavedMaps
                ? "border-[#FF3D8B]/35 bg-[#FF3D8B]/10 text-pink-200"
                : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-[#FF3D8B]/30 hover:text-pink-200"}`}
            >
              <svg width="13" height="15" viewBox="0 0 16 18" fill={savedSetIds.length ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h7A1.5 1.5 0 0 1 13 2.5V16l-5-3-5 3V2.5Z" />
              </svg>
              {showSavedMaps ? "Back to search" : `Saved Maps (${savedSetIds.length})`}
              {savedLoading && <CircularProgress size={12} className="!text-pink-200" />}
            </button>
          </div>
        </div>
      </section>

      {!showSavedMaps && activeFilters.length > 0 && (
        <section className="px-6 sm:px-8 lg:px-12 -mt-3">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.02] px-3 py-2">
            <span className="mr-1 text-[9px] font-mono font-semibold uppercase tracking-wider text-slate-500">Active filters</span>
            {activeFilters.map((filter) => (
              <button
                key={filter.key}
                type="button"
                onClick={filter.remove}
                title={`Remove ${filter.label}`}
                className="flex items-center gap-1.5 rounded-full border border-pink-500/30 bg-pink-500/10 px-2.5 py-1 text-[10px] font-mono text-pink-200 transition-colors hover:border-pink-400/50 hover:bg-pink-500/20"
              >
                <span>{filter.label}</span>
                <span className="text-pink-400" aria-hidden="true">×</span>
              </button>
            ))}
            <button
              type="button"
              onClick={resetFilters}
              disabled={loading}
              className="ml-auto rounded-lg border border-white/10 px-2.5 py-1 text-[10px] font-mono font-semibold text-slate-400 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
            >
              Reset
            </button>
          </div>
        </section>
      )}

      {/* Filter panel */}
      <section className="px-6 sm:px-8 lg:px-12">
        <div className="rounded-3xl border border-white/10 bg-[#0a0a0f]/70 backdrop-blur-sm p-4 sm:p-5 shadow-[0_8px_40px_rgba(2,6,23,.4)]">
          {/* Top row: STATUS | SORT (basic) + GENRE | LANGUAGE (advanced) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-4">
            {/* STATUS */}
            <div className="flex flex-col gap-2">
              <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">STATUS</span>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(STATUS_LABELS) as Status[]).map((s) => {
                  const active = status === s;
                  return (
                    <button key={s} type="button" onClick={() => setStatus(s)} className={`${plainPill} ${statusPill(active)}`}>
                      {STATUS_LABELS[s]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* SORT */}
            <div className="flex flex-col gap-2">
              <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">SORT</span>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(SORT_OPTIONS).map(([key, o]) => {
                  const active = sort === key;
                  return (
                    <button key={key} type="button" onClick={() => setSort(key as Sort)} className={`${plainPill} ${sortPill(active)}`}>
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {advanced && (
              <>
                {/* GENRE */}
                <div className="flex flex-col gap-2">
                  <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">GENRE</span>
                  <select value={genre} onChange={(e) => setGenre(e.target.value)} className="block w-full py-2 px-3 rounded-lg border border-white/10 bg-[#0a0a0f]/40 text-[10px] font-mono text-slate-300 focus:border-pink-400 focus:outline-none transition-colors">
                    {[
                      { value: "any", label: "Any" },
                      { value: "anime", label: "Anime" },
                      { value: "video game", label: "Video Game" },
                      { value: "rock", label: "Rock" },
                      { value: "pop", label: "Pop" },
                      { value: "electronic", label: "Electronic" },
                      { value: "hip hop", label: "Hip Hop" },
                      { value: "novelty", label: "Novelty" },
                      { value: "unspecified", label: "Unspecified" },
                      { value: "other", label: "Other" },
                    ].map((v) => (
                      <option key={v.value} value={v.value}>{v.label}</option>
                    ))}
                  </select>
                </div>

                {/* LANGUAGE */}
                <div className="flex flex-col gap-2">
                  <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">LANGUAGE</span>
                  <select value={language} onChange={(e) => setLanguage(e.target.value)} className="block w-full py-2 px-3 rounded-lg border border-white/10 bg-[#0a0a0f]/40 text-[10px] font-mono text-slate-300 focus:border-pink-400 focus:outline-none transition-colors">
                    {[
                      { value: "any", label: "Any" },
                      { value: "English", label: "English" },
                      { value: "Japanese", label: "Japanese" },
                      { value: "Chinese", label: "Chinese" },
                      { value: "Korean", label: "Korean" },
                      { value: "instrumental", label: "Instrumental" },
                      { value: "French", label: "French" },
                      { value: "German", label: "German" },
                      { value: "Swedish", label: "Swedish" },
                      { value: "Spanish", label: "Spanish" },
                      { value: "Italian", label: "Italian" },
                      { value: "other", label: "Other" },
                    ].map((v) => (
                      <option key={v.value} value={v.value}>{v.label}</option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* MODE */}
            <div className="flex flex-col gap-2">
              <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">MODE</span>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`${plainPill} ${mode === m ? "bg-gradient-to-r from-pink-400 to-pink-600 text-white border-transparent shadow-[0_0_14px_rgba(236,72,153,.4)]" : "text-slate-400 border-white/10 bg-white/[0.02] hover:text-white hover:border-white/20"}`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Farm finder lives only on its own tab */}
          {farmMode && (
          <div className="mb-4 rounded-2xl border border-[#FF3D8B]/30 bg-[#FF3D8B]/[0.06] p-4 shadow-[0_0_20px_rgba(255,61,139,.08)]">
            <div className="flex items-start justify-between gap-3 mb-2.5">
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-mono font-bold text-pink-300">🌾</span>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-pink-200">Farm finder</span>
              </div>
              {farmPp.trim() && (
                <button
                  type="button"
                  onClick={() => { setFarmPp(""); setFarmMod("HDDT"); }}
                  className="rounded-full border border-white/10 px-2 py-1 text-[10px] font-mono font-semibold text-slate-400 transition-colors hover:border-[#FF3D8B]/45 hover:text-pink-200"
                >
                  Clear farm
                </button>
              )}
            </div>
            <p className="text-[10px] text-slate-500 mb-3">Pick a mod combo and the PP you want at 100%. Matching maps are sorted by that mod's PP.</p>

            <div className="flex flex-wrap items-center gap-1.5 mb-3">
              <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">MODS</span>
              {FARM_MODS.map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setFarmMod(mod)}
                  aria-pressed={farmMod === mod}
                  className={`${plainPill} ${farmMod === mod
                    ? "bg-[#FF3D8B] text-[#1A1030] border-[#FF3D8B] shadow-[0_0_14px_rgba(255,61,139,.25)]"
                    : "text-slate-400 border-white/10 bg-white/[0.02] hover:text-pink-200 hover:border-[#FF3D8B]/40"}`}
                >
                  {mod}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">PP MIN</span>
                <input
                  type="number"
                  min={0}
                  value={farmPp}
                  onChange={(e) => setFarmPp(e.target.value)}
                  placeholder="e.g. 200"
                  aria-label="Farm target PP minimum at 100 percent"
                  className="!py-2 !px-2 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-pink-200 focus:border-[#FF3D8B]/60 focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">PP MAX</span>
                <input
                  type="number"
                  min={0}
                  value={farmPpMax}
                  onChange={(e) => setFarmPpMax(e.target.value)}
                  placeholder="e.g. 270"
                  aria-label="Farm target PP maximum at 100 percent"
                  className="!py-2 !px-2 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-pink-200 focus:border-[#FF3D8B]/60 focus:outline-none"
                />
              </label>
              {farmRangeInput("AR", "Ar")}
              {farmRangeInput("BPM", "Bpm")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
              {farmRangeInput("STARS", "Stars")}
              <div className="flex flex-col gap-1 justify-end">
                <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">AR/BPM/STARS</span>
                <button
                  type="button"
                  onClick={() => setFarmModAdjusted((v) => !v)}
                  aria-pressed={farmModAdjusted}
                  className={`!py-2 !px-3 rounded-lg border text-xs font-mono font-semibold transition-colors ${
                    farmModAdjusted
                      ? "border-[#FF3D8B]/45 bg-[#FF3D8B]/15 text-pink-200"
                      : "border-white/10 bg-white/[0.02] text-slate-400 hover:border-[#FF3D8B]/35 hover:text-pink-200"
                  }`}
                >
                  {farmModAdjusted ? `With ${farmMod} (mod-adjusted)` : "Base (no mod)"}
                </button>
              </div>
            </div>
          </div>
          )}

          {!farmMode && (
          <div className="mb-4">
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5 transition-colors hover:border-emerald-500/30 hover:bg-white/[0.04]">
              <input
                type="checkbox"
                checked={hideOwned}
                onChange={(e) => handleHideOwnedChange(e.target.checked)}
                className="h-4 w-4 accent-emerald-400 shrink-0"
                aria-label="Show missing maps only"
              />
              <span className="flex-1">
                <span className="block text-[10px] font-mono font-semibold text-slate-200">Show missing maps only</span>
                <span className="block text-[9px] text-slate-500">Collect maps missing from your osu! folder into one list</span>
              </span>
            </label>
          </div>
          )}

          {advanced && (
            <>
              {/* Ranges + Mapper */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 mb-4">
                {[
                  { label: "Stars", field: "Stars", min: "min", max: "max" },
                  { label: "AR", field: "Ar", min: "min", max: "max" },
                  { label: "BPM", field: "Bpm", min: "min", max: "max" },
                  { label: "Length", field: "TotalLength", min: "min (s)", max: "max (s)" },
                ].map((r) => (
                  <div key={r.field} className="flex flex-col gap-1">
                    <span className="text-[9px] font-mono text-slate-500">{r.label}</span>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        value={rangeValues[r.field].min}
                        onChange={(e) => setRange(r.field, "min", e.target.value)}
                        placeholder={r.min}
                        aria-label={`${r.label} minimum`}
                        className="flex-1 !py-2 !px-3 rounded-lg border border-white/10 bg-white/[0.02] text-[10px] text-slate-300 focus:border-pink-400 focus:outline-none"
                      />
                      <input
                        type="number"
                        value={rangeValues[r.field].max}
                        onChange={(e) => setRange(r.field, "max", e.target.value)}
                        placeholder={r.max}
                        aria-label={`${r.label} maximum`}
                        className="flex-1 !py-2 !px-3 rounded-lg border border-white/10 bg-white/[0.02] text-[10px] text-slate-300 focus:border-pink-400 focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">MAPPER</span>
                  <input
                    type="text"
                    value={mapper}
                    onChange={(e) => setMapper(e.target.value)}
                    placeholder="mapper username (e.g. Sotarks)"
                    className="!py-2 !px-3 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-slate-300 focus:border-pink-400 focus:outline-none"
                  />
                </label>
              </div>

              {/* PP Range */}
              <div className="flex flex-col gap-1">
                <span className="text-[9px] font-mono font-semibold text-slate-500 uppercase tracking-wider">PP RANGE</span>
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={ppRange.min}
                    onChange={(e) => setPpRange({ ...ppRange, min: e.target.value })}
                    placeholder="min"
                    aria-label="PP minimum"
                    className="flex-1 !py-2 !px-3 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-slate-300 focus:border-pink-400 focus:outline-none"
                  />
                  <input
                    type="number"
                    value={ppRange.max}
                    onChange={(e) => setPpRange({ ...ppRange, max: e.target.value })}
                    placeholder="max"
                    aria-label="PP maximum"
                    className="flex-1 !py-2 !px-3 rounded-lg border border-white/10 bg-white/[0.02] text-xs text-slate-300 focus:border-pink-400 focus:outline-none"
                  />
                </div>
                <p className="text-[9px] text-slate-500 mt-1">NM max PP · filters the current page using live PP data</p>
              </div>
            </>
          )}

          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={() => setAdvanced(!advanced)}
              className="flex items-center gap-1 text-[9px] font-mono font-semibold text-slate-500 hover:text-pink-400 transition-colors"
            >
              {advanced ? "HIDE ADVANCED" : "SHOW ADVANCED"}
              <svg width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" className={advanced ? "-rotate-180" : ""}>
                <polyline points="18 15 12 9 6 15" />
              </svg>
            </button>
          </div>
        </div>
      </section>

      {/* PP loading indicator */}
      {!loading && fetchingExactIds.size > 0 && (
        <div className="px-6 sm:px-8 lg:px-12">
          <div className="mx-auto max-w-5xl flex items-center gap-2 rounded-2xl border border-[#FF3D8B]/20 bg-[#FF3D8B]/[0.04] px-4 py-2">
            <div className="h-3 w-3 animate-spin rounded-full border-2 border-[#FF3D8B] border-t-transparent" />
            <span className="text-[10px] font-mono text-pink-200">Loading PP data for {fetchingExactIds.size} maps…</span>
          </div>
        </div>
      )}

      {/* Results header */}
      {(visibleBeatmapSets.length > 0 || loading || (showSavedMaps && savedLoading)) && (
        <section className="px-6 sm:px-8 lg:px-12">
          <div className={`${sectionClass} mb-3 !p-4 sm:!p-5`}>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <IconFrame size="sm" tone="neutral"><SearchRounded /></IconFrame>
                <div className="min-w-0">
                  <p className={labelClass}>
                    {showSavedMaps ? "Saved Maps" : hideOwned ? "Missing Beatmaps" : "Recent Beatmaps"}
                  </p>
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm font-bold text-white">
                    <span>
                      {showSavedMaps
                        ? `${visibleBeatmapSets.length.toLocaleString()} saved maps`
                        : hideOwned
                          ? `${beatmapSets.length.toLocaleString()} missing maps loaded`
                          : `${total.toLocaleString()} maps`}
                    </span>
                    {!showSavedMaps && (
                      <span className="text-xs font-normal text-slate-500">
                        {hideOwned
                          ? `Page ${unownedPageNumber} of ${unownedPageCount}`
                          : `Page ${pageNumber} of ${pageCount}`}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="relative shrink-0" ref={modSelectorRef}>
                <button
                  ref={modSelectorButtonRef}
                  type="button"
                  onClick={() => setModSelectorOpen((open) => !open)}
                  aria-expanded={modSelectorOpen}
                  aria-controls="map-search-card-mod-picker"
                  aria-label="Choose the mod shown on cards"
                  title="Choose the mod shown on cards"
                  data-testid="card-mods-button"
                  className="flex h-[46px] min-w-[110px] items-center justify-center gap-2 rounded-xl border border-pink-500/30 bg-pink-500/10 px-4 font-mono text-[11px] font-bold text-pink-200 transition-colors hover:border-pink-400/50 hover:bg-pink-500/20"
                >
                  <span aria-hidden="true" className="text-base">🎯</span>
                  Card mods
                </button>
              </div>
              {/* Selection toolbar */}
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.08] bg-black/20 p-2.5">
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-mono text-slate-300 transition hover:border-white/20 hover:bg-white/[0.05]">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleAllOnPage}
                    aria-label="Select all maps on this page"
                    className="h-4 w-4 accent-pink-500"
                  />
                  <span className="whitespace-nowrap">
                    {showSavedMaps ? "Select all saved" : hideOwned ? "Select all loaded" : "Select all on this page"}
                  </span>
                </label>
                <span className="rounded-xl border border-[rgba(244,114,182,0.25)] bg-[rgba(244,114,182,0.08)] px-2.5 py-1.5 text-[11px] font-mono font-bold text-[#f9a8d4]">
                  {selectedSetIds.size} selected
                </span>
                {hideOwned && !showSavedMaps && (
                  <span className="rounded-xl border border-[rgba(110,231,183,0.22)] bg-[rgba(110,231,183,0.08)] px-2.5 py-1.5 text-[10px] font-mono text-[#6ee7b7]">
                    Show missing maps only · {unownedScanning ? `checking maps ${unownedScanned + 1}/${unownedChunkCount}` : `${unownedScanned}/${unownedChunkCount} maps checked`}
                  </span>
                )}
                {!showSavedMaps && (
                  <span className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-mono text-slate-500" title="Beatmap sets already in your osu! Songs folder">
                    {ownedLoading ? "Owned: …" : `Owned: ${ownedSetIds.size}`}
                  </span>
                )}
                {!showSavedMaps && (
                  <button
                    type="button"
                    onClick={() => void refreshOwned()}
                    title="Refresh owned maps from your osu! folder"
                    className="rounded-xl border border-white/10 px-2.5 py-1.5 text-[10px] font-mono text-slate-400 transition-colors hover:border-[rgba(110,231,183,0.45)] hover:text-[#6ee7b7]"
                  >
                    Refresh
                  </button>
                )}
                {selectedSetIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedSetIds(new Set())}
                    className="rounded-xl border border-white/10 px-2.5 py-1.5 text-[10px] font-mono text-slate-400 transition-colors hover:border-[rgba(244,114,182,0.45)] hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>
          {!showSavedMaps && paginationControls()}
        </section>
      )}

      {/* Error state */}
      {error && !showSavedMaps && !loading && beatmaps.length === 0 && (
        <section className="px-6 sm:px-8 lg:px-12">
          <div className="rounded-3xl border border-rose-500/20 bg-rose-500/5 p-8 text-center">
            <p className="text-sm text-rose-300">{error}</p>
          </div>
        </section>
      )}

      {/* Loading skeleton so the page never looks frozen during the slow filter call */}
      {(showSavedMaps ? savedLoading : loading || (!farmMode && hideOwned && unownedScanning)) && beatmapSets.length === 0 && (
        <section className="px-6 sm:px-8 lg:px-12">
          <div className="mb-4 flex items-center gap-2 text-[11px] font-mono text-slate-400">
            <CircularProgress size={12} className="!text-pink-400" />
            {showSavedMaps
              ? "Loading saved maps…"
              : hideOwned
              ? !mainQueryReady
                ? "Refreshing search data before scanning…"
                : `Checking missing maps (${unownedScanned}/${unownedChunkCount})…`
              : "Loading beatmaps from the server…"}
          </div>
          <div data-map-results-grid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} data-query-card data-beatmap-card className="flex min-h-[740px] flex-col overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-[#0b0b13]/80 shadow-[0_18px_55px_rgba(0,0,0,.35)] animate-pulse">
                <div data-card-cover className="h-[210px] w-full shrink-0 bg-white/[0.04]" />
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className="h-4 w-3/4 rounded bg-white/[0.06]" />
                  <div className="h-3 w-1/2 rounded bg-white/[0.05]" />
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="h-9 rounded-xl bg-white/[0.03]" />
                    <div className="h-9 rounded-xl bg-white/[0.03]" />
                    <div className="h-9 rounded-xl bg-white/[0.03]" />
                  </div>
                  <div className="h-8 w-full rounded-xl bg-white/[0.03]" />
                  <div className="h-28 w-full rounded-2xl bg-white/[0.03]" />
                  <div className="mt-auto h-9 w-full rounded-xl bg-white/[0.05]" />
                  <div className="h-7 w-full rounded-xl bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Results grid - one card per map set */}
      {visibleBeatmapSets.length > 0 && (
        <section ref={resultsGridRef} className="px-6 sm:px-8 lg:px-12">
          <div data-map-results-grid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {visibleBeatmapSets.map(([setId, difficulties]) => {
              const primary = difficulties[0];
              const setPp = ppInfo[String(setId)] || {};
              const selectedVersion =
                selectedDifficulty[String(setId)] || primary.Version || "Standard";
              const chosen = difficulties.find((d) => d.Version === selectedVersion) || primary;
              return (
                <BeatmapCard
                  key={setId}
                  bm={primary}
                  difficulties={difficulties}
                  selectedDifficultyVersion={selectedVersion}
                  onDifficultyChange={(version) =>
                    setSelectedDifficulty((prev) => ({ ...prev, [String(setId)]: version }))
                  }
                  ppByMod={setPp}
                  isFetching={fetchingPpIds.has(String(setId))}
                  exactPp={exactPp}
                  isFetchingExact={difficulties.some((d) => fetchingExactIds.has(String(d.Id)))}
                  farmMod={farmMode && Number(farmPp.trim()) > 0 ? farmMod : null}
                  farmTarget={farmMode && Number(farmPp.trim()) > 0 ? Number(farmPp.trim()) : null}
                  displayMod={displayMod}
                  visibleMods={visibleMods}
                  onDisplayModChange={handleDisplayModChange}
                  onClick={() => void openInOsuClient(setId, chosen?.Id, chosen?.Version)}
                  onViewDetails={() => setDetailsSetId(setId)}
                  onDownload={() => handleDownload(setId)}
                  onDownloadSong={(beatmapId, version) => window.electron.downloadSong(setId, `${primary.Artist || "Unknown"} - ${primary.Title || `Set ${setId}`}.mp3`, beatmapId, version)}
                  selected={selectedSetIds.has(setId)}
                  onToggleSelected={() => toggleSetSelection(setId)}
                  owned={ownedSetIds.has(setId)}
                  isDownloading={downloadingSetIds.has(setId)}
                  openableSetIds={openableSetIds}
                  bookmarked={savedSetIds.includes(setId)}
                  onToggleBookmark={() => toggleSavedSet(setId)}
                  hasVideo={videoAvailability[setId] === true}
                  userRank={chosen?.Id ? rankByBeatmapIdWithLookup.get(chosen.Id) : undefined}
                  userRankMods={chosen?.Id ? modsByBeatmapIdWithLookup.get(chosen.Id) : undefined}
                  userRankLoading={!!(osuProfile && legacyKeyReady && chosen?.Id && !rankByBeatmapIdWithLookup.has(chosen.Id) && !resolvedRankIds[`${mode}:${chosen.Id}`])}
                  userRanks={rankByBeatmapIdWithLookup}
                  userRankModsMap={modsByBeatmapIdWithLookup}
                  resolvedRankIds={resolvedRankIds}
                  rankModeKey={mode}
                  rankLookupActive={!!(osuProfile && legacyKeyReady)}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* Unowned mode found nothing in the scanned pages - explain the blank grid */}
      {showSavedMaps && savedError && !savedLoading && (
        <section className="px-6 sm:px-8 lg:px-12">
          <div className="rounded-3xl border border-rose-500/20 bg-rose-500/5 p-6 text-center">
            <p className="text-sm text-rose-300">{savedError}</p>
          </div>
        </section>
      )}

      {showSavedMaps && !savedError && !savedLoading && savedBeatmaps.length === 0 && (
        <section className="px-6 sm:px-8 lg:px-12">
          <div className="rounded-3xl border border-[#FF3D8B]/20 bg-[#FF3D8B]/5 p-6 text-center">
            <p className="text-sm font-semibold text-pink-200">
              {savedSetIds.length ? "No saved map details are available" : "No saved maps yet"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {savedSetIds.length ? "Saved beatmap sets could not be found in the map database." : "Use the bookmark icon on a map card to keep it here."}
            </p>
          </div>
        </section>
      )}

      {!showSavedMaps && hideOwned && !loading && !ownedLoading && !unownedScanning && ownedSetIds.size > 0 && beatmaps.length === 0 && (
        <section className="px-6 sm:px-8 lg:px-12">
          <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/5 p-6 text-center">
            <p className="text-sm font-semibold text-emerald-200">
              {unownedHasMore ? "No missing maps in the chunks scanned so far." : "All maps in this search are already in your osu! folder."}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {unownedHasMore
                ? "Press “Next »” to keep scanning the rest of the results."
                : "Change the search filters or turn off Show missing maps only to see the full list."}
            </p>
          </div>
        </section>
      )}

      {/* Download settings */}
      {beatmaps.length > 0 && downloadDetails && (
        <section className="px-6 sm:px-8 lg:px-12">
          <DownloadSettings
            result={downloadDetails}
            selectedSetIds={Array.from(selectedSetIds)}
            videoMode={videoMode}
            videoModeBySet={modesForSets(Array.from(selectedSetIds))}
          />
        </section>
      )}

      {/* Pagination at the bottom so you can keep browsing without scrolling up */}
      {visibleBeatmapSets.length > 0 && (
        <section className="px-6 sm:px-8 lg:px-12">
          {paginationControls("bottom")}
        </section>
      )}

      {detailsSetId !== null && (() => {
        const group = visibleBeatmapSets.find(([id]) => id === detailsSetId);
        if (!group) return null;
        const [setId, diffs] = group;
        return (
          <BeatmapDetailsModal
            setId={setId}
            difficulties={diffs}
            selectedDifficultyVersion={selectedDifficulty[String(setId)]}
            ppByMod={ppInfo[String(setId)] || {}}
            exactPp={exactPp}
            owned={ownedSetIds.has(setId)}
            onClose={() => setDetailsSetId(null)}
            onDownload={() => window.electron.downloadSet(setId, modeForSet(setId))}
            onDownloadSong={(beatmapId, version) => window.electron.downloadSong(setId, `${diffs[0]?.Artist || "Unknown"} - ${diffs[0]?.Title || `Set ${setId}`}.mp3`, beatmapId, version)}
            onSelectDifficulty={(version) =>
              setSelectedDifficulty((prev) => ({ ...prev, [String(setId)]: version }))
            }
            hasVideo={videoAvailability[setId] === true}
            userRanks={rankByBeatmapIdWithLookup}
            userRankMods={modsByBeatmapIdWithLookup}
          />
        );
      })()}

      {/* Shared app-wide mini player (bottom-right). */}
      <MiniPlayer />
    </div>
  );
};

const DifficultyDropdown: React.FC<{
  difficulties: BeatmapDetails[];
  selected: string;
  onSelect: (version: string) => void;
  /** Called when the pointer rests on an option, so its song can be warmed. */
  onHoverOption?: (version: string) => void;
  /** beatmapId -> best grade (SS/S/A/B/C/D) for the player's top-100/recent/live lookups. */
  userRanks?: Map<number, string>;
  /** beatmapId -> mods used for that grade, e.g. "HDDT". */
  userRankModsMap?: Map<number, string>;
  resolvedRankIds?: Record<string, boolean>;
  rankModeKey?: string;
  rankLookupActive?: boolean;
}> = ({
  difficulties,
  selected,
  onSelect,
  onHoverOption,
  userRanks,
  userRankModsMap,
  resolvedRankIds,
  rankModeKey,
  rankLookupActive,
}) => {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const options = Array.from(new Map(difficulties.map((d) => [d.Version || "Standard", d])).values())
    .sort((a, b) => Number(a.Stars || 0) - Number(b.Stars || 0));
  const current = options.find((d) => (d.Version || "Standard") === selected) || options[0];

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as unknown as globalThis.Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div className="relative mt-2" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Select difficulty"
        style={{ backgroundColor: "var(--ui-input-bg)", color: "var(--ui-strong-text)", borderColor: "var(--ui-border-strong)" }}
        className="flex w-full items-center justify-between rounded-xl border px-2 py-1.5 font-mono text-[10px] font-semibold transition-all"
      >
        <span className="truncate">
          {current ? `${current.Version || "Standard"} ★ ${Number(current.Stars || 0).toFixed(2)}` : "Standard"}
        </span>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div style={{ backgroundColor: "var(--ui-theme-surface)", borderColor: "var(--ui-theme-border)" }} className="absolute left-0 right-0 bottom-full z-50 mb-1 max-h-52 overflow-y-auto rounded-xl border p-1.5 shadow-[0_16px_40px_rgba(0,0,0,.6)] backdrop-blur">
          {options.map((d) => {
            const v = d.Version || "Standard";
            const active = v === selected;
            const beatmapId = d.Id || 0;
            const rowRank = beatmapId > 0 ? userRanks?.get(beatmapId) : undefined;
            const rowRankMods = beatmapId > 0 ? userRankModsMap?.get(beatmapId) : undefined;
            const rankPending = !!(rankLookupActive && beatmapId > 0 && !rowRank && !resolvedRankIds?.[`${rankModeKey}:${beatmapId}`]);
            return (
              <button
                key={`${d.SetId}-${v}`}
                type="button"
                onPointerEnter={() => onHoverOption?.(v)}
                onFocus={() => onHoverOption?.(v)}
                onClick={() => {
                  onSelect(v);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left font-mono text-[10px] transition-colors ${active ? "bg-gradient-to-r from-pink-500/25 to-purple-500/10" : "hover:bg-white/[0.08]"}`}
                style={active
                  ? { backgroundColor: "rgb(var(--accent-500) / .16)", color: "var(--ui-strong-text)" }
                  : { backgroundColor: "var(--ui-inset-bg)", color: "var(--ui-muted-text)" }}
                title={rowRank ? `Your rank on ${v}: ${rowRank} (${rowRankMods || "NM"})` : `No rank on ${v}`}
              >
                <span className="truncate">{v}</span>
                {rowRank ? (
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-black uppercase tracking-wider shrink-0">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: rankDotColor(rowRank),
                        boxShadow: `0 0 9px ${rankDotColor(rowRank)}`,
                      }}
                    />
                    <span style={{ color: rankDotColor(rowRank) }}>{rowRank}</span>
                    <span className="text-white/30">·</span>
                    <span className="text-white/50">{rowRankMods || "NM"}</span>
                  </span>
                ) : rankPending ? (
                  <span className="inline-flex items-center gap-1.5 shrink-0 animate-pulse" aria-label="Loading rank">
                    <span className="h-2 w-2 rounded-full bg-white/20" />
                    <span className="h-3 w-10 rounded bg-white/10" />
                  </span>
                ) : null}
                <span className="shrink-0 text-pink-300">{Number(d.Stars || 0).toFixed(2)}★</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

const ppToneForAccuracy = (value: number) => {
  if (!Number.isFinite(value)) {
    return { text: "text-slate-300", glow: "" };
  }
  if (value < 40) {
    return { text: "text-red-400", glow: "drop-shadow-[0_0_10px_rgba(248,113,113,.4)]" };
  }
  if (value < 60) {
    return { text: "text-pink-300", glow: "drop-shadow-[0_0_10px_rgba(255,61,139,.35)]" };
  }
  if (value < 75) {
    return { text: "text-pink-200", glow: "drop-shadow-[0_0_10px_rgba(255,61,139,.35)]" };
  }
  if (value < 90) {
    return { text: "text-pink-200", glow: "drop-shadow-[0_0_10px_rgba(255,61,139,.35)]" };
  }
  if (value < 95) {
    return { text: "text-lime-300", glow: "drop-shadow-[0_0_10px_rgba(190,242,100,.4)]" };
  }
  if (value < 98) {
    return { text: "text-emerald-300", glow: "drop-shadow-[0_0_10px_rgba(110,231,183,.4)]" };
  }
  return { text: "text-[#FF9CC2]", glow: "drop-shadow-[0_0_10px_rgb(var(--accent-500)/.4)]" };
};

type SongUiStatus = "checking" | "ready" | "preparing" | "unavailable";
const songStatusDot = (status: SongUiStatus) => {
  if (status === "ready") return "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.8)]";
  if (status === "preparing") return "bg-[#FF3D8B] shadow-[0_0_8px_rgba(255,61,139,.6)]";
  if (status === "unavailable") return "bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,.8)]";
  return "bg-slate-500";
};
const songStatusTitle = (status: SongUiStatus) => {
  if (status === "ready") return "Full song ready — downloads instantly";
  if (status === "preparing") return "Full song is being prepared — may take a few seconds";
  if (status === "unavailable") return "Full song unavailable from Hinamizawa";
  return "Checking full song availability…";
};

// Song status is a real API check, so dedupe it across cards and keep it cheap.
const songStatusCache = new Map<number, { status: SongUiStatus; at: number }>();
const songStatusInFlight = new Map<number, Promise<SongUiStatus>>();
const SONG_STATUS_TTL_MS = 5 * 60 * 1000;

export const clearSongStatusCache = () => {
  songStatusCache.clear();
  songStatusInFlight.clear();
};
const fetchSongStatus = async (setId: number, force = false): Promise<SongUiStatus> => {
  const cached = songStatusCache.get(setId);
  if (!force && cached && Date.now() - cached.at < SONG_STATUS_TTL_MS) return cached.status;
  const pending = songStatusInFlight.get(setId);
  if (pending && !force) return pending;
  const request = (async () => {
    try {
      const status = await window.electron.getSongStatus(setId);
      songStatusCache.set(setId, { status, at: Date.now() });
      return status;
    } catch {
      const status: SongUiStatus = "unavailable";
      songStatusCache.set(setId, { status, at: Date.now() });
      return status;
    } finally {
      songStatusInFlight.delete(setId);
    }
  })();
  songStatusInFlight.set(setId, request);
  return request;
};

const ActionShine = () => (
  <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-500 group-hover/action:translate-x-full" />
);

const ActionContent: React.FC<{ icon: React.ReactNode }> = ({ icon, children }) => (
  <span className="relative z-10 flex min-w-0 items-center justify-center gap-1.5">
    {icon}
    <span className="truncate font-bold tracking-tight">{children}</span>
  </span>
);

type ActionIconName = "website" | "details" | "download" | "cover" | "fullBg" | "song";

const ActionIcon: React.FC<{ name: ActionIconName; className?: string }> = ({ name, className }) => {
  const svg = {
    width: 14,
    height: 14,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  if (name === "website") return <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.4 2.4 3.5 5.5 3.5 9s-1.1 6.6-3.5 9c-2.4-2.4-3.5-5.5-3.5-9S9.6 5.4 12 3Z" /></svg>;
  if (name === "details") return <svg {...svg}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h8M8 11h8M8 15h5" /></svg>;
  if (name === "download") return <svg {...svg}><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 20h14" /></svg>;
  if (name === "cover") return <svg {...svg}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 16-5-5L5 19" /></svg>;
  if (name === "fullBg") return <svg {...svg}><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" /><rect x="8" y="8" width="8" height="8" rx="1" /></svg>;
  return <svg {...svg}><path d="M9 18V5l10-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" /></svg>;
};

type ActionIconTone = "pink";

const iconToneClass: Record<ActionIconTone, string> = {
  pink: "border-pink-300/25 bg-pink-400/10 text-white",
};

const actionIconClass = "relative z-10 h-3.5 w-3.5 shrink-0";

const actionIconChipClass =
  "relative z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border shadow-[inset_0_1px_0_rgba(255,255,255,.18)] transition-all duration-200 group-hover/action:brightness-125";

const utilityIconChipClass =
  "relative z-10 flex h-4 w-4 shrink-0 items-center justify-center rounded-md border shadow-[inset_0_1px_0_rgba(255,255,255,.12)] transition-all duration-200 group-hover/action:brightness-125";

const ActionIconChip: React.FC<{ name: ActionIconName; tone: ActionIconTone; utility?: boolean; pulsing?: boolean }> = ({ name, tone, utility = false, pulsing = false }) => (
  <span className={`${utility ? utilityIconChipClass : actionIconChipClass} ${iconToneClass[tone]} ${pulsing ? "animate-pulse" : ""}`}>
    <ActionIcon name={name} className={actionIconClass} />
  </span>
);

const actionButtonClass =
  "group/action relative flex h-9 w-full items-center justify-center overflow-hidden rounded-xl border px-1 py-1.5 font-mono text-[11px] font-bold tracking-tight transition-all duration-200";

const utilityButtonClass =
  "group/action relative flex h-7 w-full items-center justify-center overflow-hidden rounded-xl border px-1 py-1 font-mono text-[10px] font-bold tracking-tight transition-all duration-200";

const pinkActionAccent =
  "border-pink-300/20 bg-[#0b1020]/90 text-white shadow-[inset_0_1px_0_rgba(255,255,255,.06),0_6px_18px_rgba(0,0,0,.35)] hover:border-pink-300/40 hover:bg-[#111a30]/95";

const pinkUtilityAccent =
  "border-pink-300/15 bg-[#0b1020]/90 text-white shadow-[inset_0_1px_0_rgba(255,255,255,.05),0_4px_14px_rgba(0,0,0,.3)] hover:border-pink-300/35 hover:bg-[#111a30]/95";

type BeatmapCardProps = {
  bm: BeatmapDetails;
  difficulties: BeatmapDetails[];
  selectedDifficultyVersion: string;
  onDifficultyChange: (version: string) => void;
  ppByMod: Record<string, PpInfo>;
  isFetching: boolean;
  exactPp: ExactPpMap;
  isFetchingExact: boolean;
  farmMod: Mod | null;
  farmTarget: number | null;
  displayMod: Mod;
  visibleMods: Mod[];
  onDisplayModChange: (mod: Mod) => void;
  onClick: () => void;
  onViewDetails: () => void;
  onDownload: () => void;
  onDownloadSong: (beatmapId?: number, version?: string) => Promise<{ ok: boolean; canceled?: boolean; path?: string; message?: string }>;
  selected: boolean;
  onToggleSelected: () => void;
  owned: boolean;
  isDownloading: boolean;
  openableSetIds: Set<number>;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  hasVideo: boolean;
  userRank?: string;
  userRankMods?: string;
  userRankLoading?: boolean;
  /** beatmapId -> best grade (SS/S/A/B/C/D) for all difficulties. */
  userRanks?: Map<number, string>;
  /** beatmapId -> mods used for that grade, e.g. "HDDT". */
  userRankModsMap?: Map<number, string>;
  resolvedRankIds?: Record<string, boolean>;
  rankModeKey?: string;
  rankLookupActive?: boolean;
};

const BeatmapCard: React.FC<BeatmapCardProps> = ({
  bm,
  difficulties,
  selectedDifficultyVersion,
  onDifficultyChange,
  ppByMod,
  isFetching,
  exactPp,
  isFetchingExact,
  farmMod,
  farmTarget,
  displayMod,
  visibleMods,
  onDisplayModChange,
  onClick,
  onViewDetails,
  onDownload,
  onDownloadSong,
  selected,
  onToggleSelected,
  owned,
  isDownloading,
  openableSetIds,
  bookmarked,
  onToggleBookmark,
  hasVideo,
  userRank,
  userRankMods,
  userRankLoading,
  userRanks,
  userRankModsMap,
  resolvedRankIds,
  rankModeKey,
  rankLookupActive,
}) => {
  const cardUrl = `https://assets.ppy.sh/beatmaps/${bm.SetId}/covers/cover@2x.jpg`;
  const thumbUrl = `https://assets.ppy.sh/beatmaps/${bm.SetId}/covers/card@2x.jpg`;
  const setBgUrl = `https://mirror.hinamizawa.ai/v3/osu/beatmaps/bg/${bm.SetId}`;
  const [cardMod, setCardMod] = useState<Mod>("NM");
  const [cardVideoMode, setCardVideoMode] = useVideoMode(bm.SetId);
  const [videoMenuOpen, setVideoMenuOpen] = useState(false);
  const videoTriggerRef = useRef<HTMLButtonElement>(null);
  const videoPickerRef = useRef<HTMLDivElement>(null);
  const selectedMod = cardMod;
  const modListRef = useRef<HTMLDivElement>(null);
  const [modPillBounds, setModPillBounds] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const modListKey = visibleMods.join("|");
  useLayoutEffect(() => {
    const list = modListRef.current;
    if (!list) return;

    const updatePillPosition = () => {
      const selectedButton = list.querySelector<HTMLButtonElement>('[data-selected="true"]');
      if (!selectedButton) {
        setModPillBounds(null);
        return;
      }

      const listRect = list.getBoundingClientRect();
      const buttonRect = selectedButton.getBoundingClientRect();
      const nextBounds = {
        left: buttonRect.left - listRect.left + list.scrollLeft,
        top: buttonRect.top - listRect.top + list.scrollTop,
        width: buttonRect.width,
        height: buttonRect.height,
      };
      setModPillBounds((current) =>
        current &&
        current.left === nextBounds.left &&
        current.top === nextBounds.top &&
        current.width === nextBounds.width &&
        current.height === nextBounds.height
          ? current
          : nextBounds
      );
    };

    updatePillPosition();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updatePillPosition);
      return () => window.removeEventListener("resize", updatePillPosition);
    }

    const observer = new ResizeObserver(updatePillPosition);
    observer.observe(list);
    return () => observer.disconnect();
  }, [selectedMod, modListKey]);
  useEffect(() => {
    if (!videoMenuOpen) return;
    const closeOnPointerDown = (event: PointerEvent) => {
      if (
        !(event.target instanceof window.Node) ||
        (!videoTriggerRef.current?.contains(event.target) && !videoPickerRef.current?.contains(event.target))
      ) {
        setVideoMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVideoMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [videoMenuOpen]);
  const [accuracy, setAccuracy] = useState("100");
  const [accPp, setAccPp] = useState<number | null>(null);
  const [accLoading, setAccLoading] = useState(false);
  // Start with the small official card cover (~70 KB) so artwork is on screen
  // almost immediately, then upgrade in place.
  const [imgSrc, setImgSrc] = useState(thumbUrl);
  const [imgBroken, setImgBroken] = useState(false);
  const [largeImagePreviewUrl, setLargeImagePreviewUrl] = useState<string | null>(null);
  const [largeImagePreviewFailed, setLargeImagePreviewFailed] = useState(false);
  const [songLoading, setSongLoading] = useState(false);
  const [songStatus, setSongStatus] = useState<SongUiStatus>("checking");
  const [songRepeat, setSongRepeatUi] = useState(false);
  const [songVolume, setSongVolumeUi] = useState(getSongVolume());
  const [songMenuOpen, setSongMenuOpen] = useState(false);
  const [songMenuPos, setSongMenuPos] = useState({ x: 0, y: 0 });
  // The card cover stays on the cached set-level background: swapping to a
  // per-difficulty background made changing difficulty wait on a large image.
  const [hiResVisible, setHiResVisible] = useState(false);
  const coverRef = React.useRef<HTMLDivElement>(null);

  const st = statusName(bm.Approved);
  const chosen = difficulties.find((d) => d.Version === selectedDifficultyVersion) || difficulties[0];
  const stars = Number(chosen?.Stars || bm.Stars || 0).toFixed(2);
  const difficultyLabel = chosen?.Version || bm.Version || "Standard";
  const songPlayer = useSongPlayer();
  const songKey = `${bm.SetId}:${chosen?.Id || chosen?.Version || "set"}`;
  const songBuffering = songPlayer.loading && songPlayer.key === songKey;
  const songPlaying = !songPlayer.loading && !songPlayer.paused && songPlayer.key === songKey;
  // High-resolution downloads: 1800x500 set cover and the original full-size
  // background from the beatmap itself (via Hinamizawa), not a 160x120 thumbnail.
  const fullUrl = chosen?.Id
    ? `https://mirror.hinamizawa.ai/v3/osu/beatmaps/b/${chosen.Id}/bg`
    : setBgUrl;
  const fullBgFileName = `${bm.SetId}-${chosen?.Id || "set"}-${difficultyLabel}-full-bg.jpg`;

  React.useEffect(() => {
    if (!largeImagePreviewUrl) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLargeImagePreviewUrl(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [largeImagePreviewUrl]);

  // Never step the cover backwards: each upgrade has to beat what is shown.
  const coverRankRef = React.useRef(1);
  const applyCover = (url: string, rank: number) => {
    if (rank <= coverRankRef.current) return;
    coverRankRef.current = rank;
    setImgSrc(url);
  };

  React.useEffect(() => {
    if (hiResVisible) return;
    const el = coverRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setHiResVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setHiResVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "1200px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hiResVisible]);

  // Changing the set or difficulty restarts the cover ranking so the new
  // difficulty's background can take over. The current image is kept on screen
  // until the new one is ready, so switching difficulty doesn't flash blank.
  React.useEffect(() => {
    coverRankRef.current = 1;
  }, [bm.SetId, chosen?.Id]);

  // Crisp official cover: ~180 KB from the CDN, usually ready in ~0.3 s.
  React.useEffect(() => {
    let active = true;
    const preload = new Image();
    preload.decoding = "async";
    preload.onload = () => { if (active) applyCover(cardUrl, 2); };
    preload.src = cardUrl;
    return () => {
      active = false;
      preload.onload = null;
    };
  }, [cardUrl, chosen?.Id]);

  // Per-difficulty background. It upgrades the cover whenever it finishes
  // loading (no short timeout: mirror backgrounds are often 1 MB+ and were
  // being dropped before they could show, which made the card look static).
  // If the user switches difficulty meanwhile the `active` flag cancels it.
  React.useEffect(() => {
    let active = true;
    const preload = new Image();
    preload.decoding = "async";
    preload.onload = () => { if (active) applyCover(fullUrl, 3); };
    preload.src = fullUrl;
    return () => {
      active = false;
      preload.onload = null;
    };
  }, [fullUrl]);

  const dateLabel = bm.LastUpdate
    ? new Date(bm.LastUpdate > 1e12 ? bm.LastUpdate : bm.LastUpdate * 1000).toLocaleDateString()
    : "—";

  const saveCardImage = async (url: string, name: string, fallbackUrl?: string) => {
    try {
      const res = await window.electron.saveImage(url, name, fallbackUrl);
      if (res?.ok) toast.success(`Saved to ${res.path}`);
      else if (res?.message) toast.error(res.message);
    } catch (e: any) {
      toast.error(e?.message || "Could not save the image");
    }
  };

  const saveSong = async () => {
    if (songLoading) return;
    setSongLoading(true);
    try {
      const res = await onDownloadSong(chosen?.Id, chosen?.Version);
      if (res?.ok) {
        toast.success(`Saved song to ${res.path}`);
        void fetchSongStatus(bm.SetId, true).then(setSongStatus);
      } else if (res?.message) toast.error(res.message);
    } catch (e: any) {
      toast.error(e?.message || "Could not download the song");
    } finally {
      setSongLoading(false);
    }
  };

  const songPickedRef = React.useRef(false);

  const loadDifficultySong = () => {
    if (!chosen?.Id) {
      return Promise.resolve({ ok: false, message: "This difficulty has no song." });
    }
    return window.electron.getSongAudio(bm.SetId, chosen.Id, chosen.Version);
  };

  const prefetchDifficultySong = () => {
    if (!chosen?.Id) return;
    prefetchSongAudio(songKey, () => window.electron.getSongAudio(bm.SetId, chosen.Id, chosen.Version));
  };

  const prefetchVersionSong = (version: string) => {
    const target = difficulties.find((d) => (d.Version || "Standard") === version);
    if (!target?.Id) return;
    prefetchSongAudio(`${bm.SetId}:${target.Id}`, () =>
      window.electron.getSongAudio(bm.SetId, target.Id, target.Version),
    );
  };

  // Warm the song as soon as the user shows intent, so pressing play does not
  // wait on the network:
  //  - hovering a difficulty in the list warms that exact song,
  //  - picking one warms it again after a short settle delay,
  //  - resting the pointer on the card warms the currently selected song.
  React.useEffect(() => {
    if (!songPickedRef.current || !chosen?.Id) return;
    const timer = window.setTimeout(() => {
      prefetchSongAudio(songKey, () => window.electron.getSongAudio(bm.SetId, chosen.Id, chosen.Version));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [songKey, bm.SetId, chosen?.Id, chosen?.Version]);

  // Stop the song when the difficulty changes — each difficulty is its own song.
  React.useEffect(() => {
    stopSong();
  }, [songKey]);

  const hoverTimerRef = React.useRef<number | null>(null);
  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };
  const startHoverPrefetch = () => {
    if (hoverTimerRef.current !== null || !chosen?.Id) return;
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      prefetchDifficultySong();
    }, 300);
  };

  React.useEffect(() => clearHoverTimer, []);

  const toggleDifficultySong = async () => {
    clearHoverTimer();
    const res = await playSongAudio(songKey, loadDifficultySong);
    if (!res.ok && res.message) toast.error(res.message);
  };

  const openSongMenu = (e: React.MouseEvent, x: number, y: number) => {
    e.preventDefault();
    setSongMenuPos({ x, y });
    setSongMenuOpen(true);
  };

  const closeSongMenu = () => setSongMenuOpen(false);

  // Close the song menu when clicking anywhere outside it.
  React.useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (songMenuOpen && !(e.target as Element)?.closest(".z-50")) closeSongMenu();
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [songMenuOpen]);

  const handleSongMenuAction = (action: "stop" | "repeat" | "close" | "volume") => {
    closeSongMenu();
    if (action === "stop" || action === "close") {
      stopSong();
      setSongRepeatUi(false);
      setSongRepeat(null);
      setSongVolumeUi(getSongVolume());
    } else if (action === "repeat") {
      const next = !songRepeat;
      setSongRepeatUi(next);
      setSongRepeat(next ? songKey : null);
    } else if (action === "volume") {
      setSongVolumeUi(getSongVolume());
    }
  };

  const accNumber = accuracy.trim() === "" ? NaN : Number(accuracy);
  const ppTone = ppToneForAccuracy(accNumber);

  useEffect(() => {
    let active = true;
    setSongStatus("checking");
    void fetchSongStatus(bm.SetId).then((status) => { if (active) setSongStatus(status); });
    return () => { active = false; };
  }, [bm.SetId]);

  const beatmapId = chosen?.Id || bm.Id;
  // Your best rank and the mods used on this exact difficulty, if any.
  const cardUserRank = userRank;
  const cardUserRankMods = userRankMods || "NM";
  const loadingPp = isFetching || isFetchingExact;
  // Exact calculator output for the chosen difficulty instead of set-level
  // interpolation, so the displayed PP matches Hinamizawa at 100%.
  const ppMax = exactPpFor(exactPp, beatmapId, selectedMod);
  // Farm badge shows the best difficulty in the set for this mod, matching the
  // filter's exact 100% PP check instead of the currently previewed difficulty.
  const farmPpValue = farmMod
    ? difficulties.reduce<number | null>((best, difficulty) => {
        const pp = exactPpFor(exactPp, difficulty.Id, farmMod);
        if (pp == null) return best;
        return best == null || pp > best ? pp : best;
      }, null)
    : null;
  const hasPp = CARD_MODS.some((m) => exactPpFor(exactPp, beatmapId, m) != null);

  // Live PP for an arbitrary accuracy on the selected difficulty + mod.
  useEffect(() => {
    const value = Number(accuracy);
    if (!beatmapId || !Number.isFinite(value) || value < 0 || value > 100) {
      setAccPp(null);
      setAccLoading(false);
      return;
    }
    let active = true;
    setAccLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = typeof window.electron?.getAccuracyPp === "function"
          ? await window.electron.getAccuracyPp(beatmapId, value, ppModKey(selectedMod))
          : null;
        const pp = typeof res === "number" ? res : (res && typeof (res as any).pp === "number" ? (res as any).pp : null);
        if (active) setAccPp(pp);
      } catch {
        if (active) setAccPp(null);
      } finally {
        if (active) setAccLoading(false);
      }
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [beatmapId, accuracy, cardMod]);

  return (
    <div data-set-id={bm.SetId} data-query-card data-selected={selected ? "true" : "false"} data-beatmap-card onPointerEnter={startHoverPrefetch} onPointerLeave={clearHoverTimer} className="group relative flex min-h-[740px] flex-col rounded-3xl border border-white/[0.10] bg-gradient-to-b from-white/[0.05] via-[#11111d]/85 to-[#0b0b13]/95 shadow-[0_18px_55px_rgba(0,0,0,.35)] backdrop-blur-sm transition-all duration-300 hover:shadow-[0_24px_70px_rgba(0,0,0,.5)]">
      {/* Cover */}
      <div ref={coverRef} data-card-cover className="group/cover relative h-[210px] shrink-0 overflow-hidden rounded-t-3xl border-b border-white/[0.06]">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setLargeImagePreviewFailed(false);
            setLargeImagePreviewUrl(fullUrl);
          }}
          aria-label={`View full-size background for ${bm.Title}`}
          title="View full-size background"
          className="absolute inset-0 w-full border-none bg-transparent p-0 text-left"
        >
          {!imgBroken && (
            <img
              src={imgSrc}
              alt={bm.Title}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              onError={() => {
                if (imgBroken) return;
                // Fall through the cover hosts from smallest to largest so a
                // missing image never leaves an empty card.
                if (imgSrc !== cardUrl && imgSrc !== fallbackCover(bm.SetId)) {
                  coverRankRef.current = Math.max(coverRankRef.current, 2);
                  setImgSrc(cardUrl);
                  return;
                }
                const finalFallback = fallbackCover(bm.SetId);
                if (imgSrc !== finalFallback) {
                  setImgSrc(finalFallback);
                  return;
                }
                // All cover hosts are unavailable for this set; leave the gradient.
                setImgBroken(true);
              }}
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0a0a12] via-[#0a0a12]/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-60" />
          <div className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 backdrop-blur-[2px] transition-opacity group-hover/cover:opacity-100">
            <span className="rounded-xl border border-white/25 bg-black/75 px-3 py-1.5 text-xs font-semibold text-white shadow-[0_10px_30px_rgba(0,0,0,.4)]">View full-size background</span>
          </div>
        </button>
        <button
          type="button"
          data-card-song-play
          onClick={(e) => { e.stopPropagation(); void toggleDifficultySong(); }}
          onContextMenu={(e) => openSongMenu(e, e.currentTarget.getBoundingClientRect().left, e.currentTarget.getBoundingClientRect().bottom + 6)}
          onPointerEnter={prefetchDifficultySong}
          onFocus={prefetchDifficultySong}
          onBlur={closeSongMenu}
          disabled={songBuffering}
          aria-label={songPlaying ? `Stop the song for ${difficultyLabel}` : `Play the song for ${difficultyLabel}`}
          title={
            songBuffering
              ? "Loading this difficulty's song."
              : songPlaying
              ? `Stop this difficulty's song${songRepeat ? " · repeat on" : ""}`
              : `Play the song used by ${difficultyLabel}`
          }
          className={`absolute bottom-3 left-3 z-20 grid h-9 w-9 place-items-center rounded-full border text-sm shadow-[0_8px_22px_rgba(0,0,0,.35)] backdrop-blur transition-all ${songPlaying ? "border-[rgba(244,114,182,0.75)] bg-[rgba(244,114,182,0.85)] text-white shadow-[0_0_18px_rgba(244,114,182,.45)]" : "border-white/20 bg-black/55 text-white hover:border-[rgba(244,114,182,0.6)] hover:bg-[rgba(244,114,182,0.18)]"}`}
        >
          {songBuffering ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="animate-spin">
              <path d="M12 2v3M19.1 5a10 10 0 1 0 0 14L12 18m7 2a13 13 0 0 0-7-2" />
            </svg>
          ) : songPlaying ? (
            <>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="5" width="3" height="14" rx="1" />
                <rect x="15" y="5" width="3" height="14" rx="1" />
              </svg>
              {songRepeat ? " 🔁" : ""}
            </>
          ) : (
            "▶"
          )}
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); void saveSong(); }}
          disabled={songLoading}
          aria-label={`Download song for ${bm.Title} - ${songStatusTitle(songStatus)}`}
          title={songLoading ? "Preparing full song…" : songStatusTitle(songStatus)}
          className="absolute bottom-3 left-16 z-20 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/55 text-white shadow-[0_8px_22px_rgba(0,0,0,.35)] backdrop-blur transition-all hover:border-[rgb(var(--accent-500)/0.6)] hover:bg-[rgb(var(--accent-500)/0.16)] disabled:opacity-60"
        >
          {songLoading ? (
            "…"
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12" />
              <polyline points="7 10 12 15 17 10" />
              <path d="M5 21h14" />
            </svg>
          )}
          <span className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-black/60 ${songStatusDot(songStatus)}`} />
        </button>
        <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5">
          {!owned && !openableSetIds.has(bm.SetId) ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onDownload(); }}
              aria-label={`Download ${bm.Title}`}
              title={`Download ${bm.Title}`}
              className="grid h-9 w-9 place-items-center rounded-full border border-[rgba(255,61,139,0.4)] bg-black/55 text-[#FF9CC2] shadow-[0_8px_22px_rgba(0,0,0,.35)] backdrop-blur transition-all hover:bg-[rgba(255,61,139,0.16)]"
            >
              {isDownloading ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="animate-spin">
                  <path d="M12 2v3M19.1 5a10 10 0 1 0 0 14L12 18m7 2a13 13 0 0 0-7-2" />
                </svg>
              ) : "⬇"}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void openInOsuClient(bm.SetId, chosen?.Id, chosen?.Version); }}
              aria-label={`Open ${bm.Title} (${difficultyLabel}) in osu!`}
              title={`Open ${difficultyLabel} in osu!`}
              className="grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-black/55 text-white shadow-[0_8px_22px_rgba(0,0,0,.35)] backdrop-blur transition-all hover:border-[rgb(var(--accent-500)/0.6)] hover:bg-[rgb(var(--accent-500)/0.16)]"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
                <path d="M10 8.4 16 12l-6 3.6z" fill="currentColor" />
              </svg>
            </button>
          )}
        </div>
        <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-1.5">
          <span
            className="rounded-full border px-3 py-1 text-[11px] font-black uppercase tracking-wider shadow-[0_3px_12px_rgba(0,0,0,.65)] backdrop-blur-sm"
            style={{
              backgroundImage: 'linear-gradient(135deg, rgba(244,114,182,0.22), rgba(10,10,18,0.92) 60%)',
              borderColor: 'rgba(244,114,182,0.5)',
              color: '#f472b6',
            }}
          >
            osu!
          </span>
          {st !== "any" && <span className="rounded-full border border-white/20 bg-[rgba(10,10,18,0.75)] px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white/75 shadow-[0_3px_12px_rgba(0,0,0,.65)] backdrop-blur-sm">{st}</span>}
          {cardUserRank ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-black uppercase tracking-wider shadow-[0_3px_12px_rgba(0,0,0,.65)] backdrop-blur-sm"
              style={{
                backgroundImage: `linear-gradient(135deg, rgba(${rankRgb(cardUserRank)}, 0.22), rgba(10,10,18,0.92) 60%)`,
                borderColor: `rgba(${rankRgb(cardUserRank)}, 0.5)`,
              }}
              aria-label={`Your rank: ${cardUserRank}, mods: ${cardUserRankMods}`}
              title={`Your rank on ${difficultyLabel}: ${cardUserRank} (${cardUserRankMods})`}
            >
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{
                  backgroundColor: rankDotColor(cardUserRank),
                  boxShadow: `0 0 9px ${rankDotColor(cardUserRank)}`,
                }}
              />
              <span className="text-white/55">Rank</span>
              <span style={{ color: rankDotColor(cardUserRank) }}>{cardUserRank}</span>
              <span className="text-white/25">·</span>
              <span className="text-white/75">{cardUserRankMods}</span>
            </span>
          ) : userRankLoading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[rgba(10,10,18,0.75)] px-3 py-1 text-[11px] font-black uppercase tracking-wider shadow-[0_3px_12px_rgba(0,0,0,.45)] backdrop-blur-sm animate-pulse" aria-label="Loading rank">
              <span className="inline-block h-2 w-2 rounded-full bg-white/20" />
              <span className="h-3 w-8 rounded bg-white/10" />
              <span className="h-3 w-10 rounded bg-white/10" />
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onToggleBookmark(); }}
          aria-label={bookmarked ? `Remove ${bm.Title} from saved maps` : `Save ${bm.Title}`}
          aria-pressed={bookmarked}
          title={bookmarked ? "Remove from Saved Maps" : "Save to Saved Maps"}
          className={`absolute right-12 top-3 z-20 grid h-7 w-7 place-items-center rounded-lg border bg-black/55 shadow-[0_8px_20px_rgba(0,0,0,.3)] backdrop-blur transition-all ${bookmarked ? "border-[rgba(255,61,139,0.55)] bg-[rgba(255,61,139,0.15)] text-[#FFB7D2]" : "border-white/20 text-white/70 hover:border-[rgba(255,61,139,0.55)] hover:bg-[rgba(255,61,139,0.1)] hover:text-[#FFB7D2]"}`}
        >
          <svg width="13" height="15" viewBox="0 0 16 18" fill={bookmarked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h7A1.5 1.5 0 0 1 13 2.5V16l-5-3-5 3V2.5Z" />
          </svg>
        </button>
        {/* Selection box */}
        <label
          title={selected ? "Remove from download selection" : owned ? "You already have this map — select only to force re-download" : "Add to download selection"}
          onClick={(e) => e.stopPropagation()}
          className={`absolute right-3 top-3 z-20 grid h-7 w-7 cursor-pointer place-items-center rounded-lg border text-sm font-bold transition-all ${selected ? "border-[rgba(244,114,182,0.7)] bg-[rgba(244,114,182,0.22)] text-white shadow-[0_0_16px_rgba(244,114,182,.35)]" : "border-white/20 bg-black/55 text-transparent shadow-[0_8px_20px_rgba(0,0,0,.3)] backdrop-blur hover:border-[rgba(244,114,182,0.6)] hover:text-white/70"}`}
        >
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelected}
            aria-label={`Select ${bm.Title || bm.SetId} for download`}
            className="sr-only"
          />
          ✓
        </label>

        {/* Song controls menu (right-click the play button): stop / repeat / volume */}
        {songMenuOpen && songPlaying && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50"
            style={{ left: songMenuPos.x, top: songMenuPos.y }}
          >
            <div className="z-50 w-48 rounded-xl border border-white/10 bg-[#0a0a12]/90 p-1.5 shadow-[0_20px_40px_rgba(0,0,0,.5)] backdrop-blur-md text-xs text-white">
              <button
                type="button"
                onClick={() => handleSongMenuAction("stop")}
                className="w-full text-left px-3 py-1.5 rounded hover:bg-white/10 flex items-center gap-2"
              >
                ⏹ Stop
              </button>
              <button
                type="button"
                onClick={() => handleSongMenuAction("repeat")}
                className="w-full text-left px-3 py-1.5 rounded hover:bg-white/10 flex items-center gap-2"
              >
                {songRepeat ? "🔁" : "▶"} Repeat {songRepeat ? "(on)" : "(off)"}
              </button>
              <button
                type="button"
                onClick={() => handleSongMenuAction("volume")}
                className="w-full text-left px-3 py-1.5 rounded hover:bg-white/10 flex items-center gap-2"
              >
                🔊 Volume
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.round(songVolume * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setSongVolumeUi(v);
                    setSongVolume(v);
                  }}
                  className="ml-2 w-20 accent-pink-400"
                />
              </button>
              <button
                type="button"
                onClick={closeSongMenu}
                className="w-full text-left px-3 py-1.5 rounded hover:bg-white/10"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Body */}
      <div data-query-body className="flex min-h-0 flex-1 flex-col gap-2 p-4 pt-3.5">
        <div data-query-title-box className="min-w-0 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-3 py-2">
          <div data-query-title className="truncate text-[17px] font-black tracking-tight leading-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,.35)]">{bm.Title || "Unknown title"}</div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px]">
            <span className="truncate font-mono text-slate-300">{bm.Creator || "Unknown mapper"}</span>
            <span className="shrink-0 font-mono text-slate-500">{dateLabel}</span>
          </div>
        </div>

        <div data-query-stats className="grid grid-cols-3 gap-2 font-mono text-[10px]">
          <div className="rounded-xl border border-white/[0.07] bg-black/20 px-2.5 py-2">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">BPM</span>
            <span className="text-xs font-bold text-[#6ee7b7]">{Math.round(bm.Bpm || 0)}</span>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 px-2.5 py-2">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">AR</span>
            <span className="text-xs font-bold text-[#67e8f9]">{(bm.Ar || 0).toFixed(1)}</span>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 px-2.5 py-2">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">Plays</span>
            <span className="text-xs font-bold text-[#6ee7b7]">{(bm.PlayCount || 0).toLocaleString()}</span>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 px-2.5 py-2">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">Favs</span>
            <span className="text-xs font-bold text-white">♥ {(bm.FavouriteCount || 0).toLocaleString()}</span>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-black/20 px-2.5 py-2">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-500">Stars</span>
            <span className="text-xs font-bold text-[#fbbf24]">★ {stars}</span>
          </div>
          <div
            className={`rounded-xl border px-2.5 py-2 ${owned ? "border-[rgba(110,231,183,0.25)] bg-[rgba(110,231,183,0.08)] text-[#6ee7b7]" : "border-white/[0.07] bg-black/20 text-slate-500"}`}
            title={owned ? "You already have this map in osu!" : "This map is not in your osu! Songs folder"}
          >
            <span className="block text-[9px] font-bold uppercase tracking-wider opacity-70">Status</span>
            <span className="text-xs font-bold">{owned ? "✓ Owned" : "○ Not owned"}</span>
          </div>
        </div>

        {/* Difficulty selector - custom dropdown so options are always visible in Electron */}
        <DifficultyDropdown
          difficulties={difficulties}
          selected={selectedDifficultyVersion}
          onHoverOption={prefetchVersionSong}
          onSelect={(version) => {
            songPickedRef.current = true;
            onDifficultyChange(version);
          }}
          userRanks={userRanks}
          userRankModsMap={userRankModsMap}
          resolvedRankIds={resolvedRankIds}
          rankModeKey={rankModeKey}
          rankLookupActive={rankLookupActive}
        />

        {/* PP panel - clearly separated so the value is never hidden */}
        <div data-query-pp className="rounded-2xl border border-white/[0.08] bg-black/25 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-[rgba(251,191,36,0.25)] bg-[rgba(251,191,36,0.08)] text-[13px] text-[#fbbf24]">⚡</span>
              {loadingPp ? (
                <span className="inline-flex items-center gap-2 animate-pulse" aria-label="Loading PP">
                  <span className="h-7 w-20 rounded-md bg-[#FF3D8B]/15" />
                  <span className="h-4 w-8 rounded bg-[#FF3D8B]/10" />
                </span>
              ) : (
                <span data-query-pp-value className="font-mono text-[28px] leading-none font-extrabold text-[#fbbf24] drop-shadow-[0_0_10px_rgba(251,191,36,.28)]">{formatPp(ppMax)}pp</span>
              )}
              <span className="font-mono text-[10px] text-slate-400">({selectedMod} SS)</span>
            </div>
            <span className="shrink-0 font-mono text-[9px] text-slate-500">
              {loadingPp ? <span className="inline-block h-3 w-16 rounded bg-white/10 animate-pulse align-middle" /> : hasPp ? `${difficultyLabel} · ${formatPp(ppMax)}pp` : "—"}
            </span>
          </div>
          {farmTarget != null && farmMod && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[rgba(255,61,139,0.25)] bg-[rgba(255,61,139,0.07)] px-2 py-1 font-mono text-[9px] text-[rgb(var(--accent-soft))]">
              <span title="Best difficulty in this set at 100% accuracy">🌾 {farmMod} 100% best · {loadingPp ? "…" : `${formatPp(farmPpValue)}pp`}</span>
              <span className="shrink-0 text-slate-500">target {farmTarget}pp</span>
            </div>
          )}
          <div ref={modListRef} data-query-mods className="relative isolate mt-2 flex gap-1 overflow-x-auto pb-1">
            <div
              aria-hidden="true"
              data-mod-pill
              className="pointer-events-none absolute left-0 top-0 z-0 rounded-lg border border-[rgb(var(--accent-500)/0.6)] bg-gradient-to-b from-[rgb(var(--accent-500))] to-[rgb(var(--accent-700))] shadow-[0_0_14px_rgb(var(--accent-500)/.24)]"
              style={{
                width: modPillBounds?.width ?? 0,
                height: modPillBounds?.height ?? 0,
                opacity: modPillBounds ? 1 : 0,
                transform: `translate3d(${modPillBounds?.left ?? 0}px, ${modPillBounds?.top ?? 0}px, 0)`,
                transition: "transform 280ms cubic-bezier(.2, .8, .2, 1), width 220ms ease, height 220ms ease, opacity 100ms ease",
              }}
            />
            {visibleMods.map((m) => {
              const value = exactPpFor(exactPp, beatmapId, m);
              return (
                <button
                  key={m}
                  type="button"
                  data-selected={selectedMod === m ? "true" : "false"}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCardMod(m);
                  }}
                  aria-label={`Show ${m} PP: ${value == null ? "unavailable" : `${Math.round(value)}pp`}`}
                  title={value == null ? `${m} PP unavailable` : `${m}: ${Math.round(value)}pp exact at 100%`}
                  className={`relative z-10 flex min-w-[42px] shrink-0 flex-col items-center gap-0.5 whitespace-nowrap rounded-lg border px-1.5 py-1.5 font-mono text-[10px] font-bold transition-all ${modChipStyle(selectedMod === m)}`}
                >
                  <span>{m}</span>
                  <span className="text-[8px] font-mono opacity-80">{loadingPp && value == null ? <span className="inline-block h-2 w-6 rounded bg-white/15 animate-pulse align-middle" /> : value == null ? "—" : Math.round(value)}</span>
                </button>
              );
            })}
          </div>
          {/* Accuracy calculator - real per-difficulty PP from Hinamizawa's calc */}
          <div data-acc-row className="mt-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]" title="PP for this accuracy, difficulty and mod">
            <div className="flex items-center gap-2">
              <label className="flex h-9 min-w-0 flex-1 items-center rounded-lg border border-white/10 bg-black/25 transition-all duration-200 focus-within:border-[rgba(255,61,139,0.45)] focus-within:bg-[rgba(255,61,139,0.05)]">
                <span className="pl-2 font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">Acc</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.1}
                  value={accuracy}
                  onChange={(e) => { e.stopPropagation(); setAccuracy(e.target.value); }}
                  onClick={(e) => e.stopPropagation()}
                  aria-label="Accuracy percent"
                  className="!h-full !w-auto !min-w-0 !flex-1 !rounded-none !border-0 !bg-transparent !px-2 !py-0 !text-right !font-mono !text-[14px] !font-extrabold !text-[#fef3c7] !outline-none !ring-0"
                />
                <span className="pr-2 font-mono text-[11px] font-bold text-[#fbbf24] opacity-80">%</span>
              </label>
              <div className="min-w-[92px] rounded-lg border border-[rgb(var(--accent-500)/0.18)] bg-[rgb(var(--accent-500)/0.06)] px-2 py-1 text-right">
                <p className="font-mono text-[8px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--accent-soft))] opacity-60">At acc</p>
                <p data-query-acc-value className={`font-mono text-[17px] leading-none font-extrabold ${ppTone.text} ${ppTone.glow}`}>
                  {accLoading ? "…" : accPp == null ? "—" : `${Math.round(accPp)} pp`}
                </p>
              </div>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {[100, 99, 98, 95].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setAccuracy(String(v)); }}
                  className={`rounded-md border py-0.5 font-mono text-[9px] font-bold transition-all duration-200 ${Number(accuracy) === v ? "border-[rgb(var(--accent-500)/0.4)] bg-[rgb(var(--accent-500)/0.14)] text-[rgb(var(--accent-soft))] shadow-[0_0_10px_rgb(var(--accent-500)/.12)]" : "border-white/5 bg-white/[0.02] text-slate-500 hover:border-white/15 hover:text-slate-200"}`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Download choices and actions */}
        <div data-query-actions className="mt-auto grid grid-cols-3 gap-2 pt-1">
            <button type="button" onClick={(e) => { e.stopPropagation(); window.electron.openUrl(`https://osu.ppy.sh/beatmapsets/${bm.SetId}`); }} aria-label="Open on website" className={`${actionButtonClass} ${pinkActionAccent}`}>
              <ActionShine />
              <ActionContent icon={<ActionIconChip name="website" tone="pink" />}>Website</ActionContent>
            </button>
            <button type="button" onClick={(e) => { e.stopPropagation(); onViewDetails(); }} aria-label="View Details" className={`${actionButtonClass} ${pinkActionAccent}`}>
              <ActionShine />
              <ActionContent icon={<ActionIconChip name="details" tone="pink" />}>View Details</ActionContent>
            </button>
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onDownload(); }}
                aria-label="Download Map"
                className={`${actionButtonClass} ${pinkActionAccent} ${hasVideo ? "!pr-8 !text-[10px]" : ""}`}
              >
                <ActionShine />
                {hasVideo ? (
                  <span className="relative z-10">Download</span>
                ) : (
                  <ActionContent icon={<ActionIconChip name="download" tone="pink" pulsing={isDownloading} />}>Download Map</ActionContent>
                )}
              </button>
              {hasVideo && (
                <>
                  <button
                    type="button"
                    ref={videoTriggerRef}
                    onClick={(e) => { e.stopPropagation(); setVideoMenuOpen((open) => !open); }}
                    aria-label={`Video options, currently ${cardVideoMode === "with" ? "Keep video" : "Skip video"}`}
                    aria-expanded={videoMenuOpen}
                    aria-controls={`query-video-mode-${bm.SetId}`}
                    title={`Video: ${cardVideoMode === "with" ? "Keep" : "Skip"}`}
                    className="absolute right-0 top-0 z-20 grid h-9 w-7 place-items-center rounded-r-xl border-l border-[rgb(var(--accent-500)/.85)] bg-[rgb(var(--accent-500)/.3)] text-white shadow-[inset_0_0_0_1px_rgb(var(--accent-500)/.15)] transition hover:bg-[rgb(var(--accent-500)/.5)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[rgb(var(--accent-500))]"
                  >
                    <span aria-hidden="true">🎬</span>
                  </button>
                  {videoMenuOpen && (
                    <div
                      id={`query-video-mode-${bm.SetId}`}
                      ref={videoPickerRef}
                    >
                      <VideoModePicker
                        value={cardVideoMode}
                        onChange={setCardVideoMode}
                        compact
                        className="query-video-mode-picker absolute bottom-full right-0 z-30 mb-2 !flex-nowrap !border-[rgb(var(--accent-500)/.95)] !bg-[var(--brand-navy)] !px-3 !py-2 !shadow-[0_0_18px_rgb(var(--accent-500)/.3)]"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
        </div>
        <div data-query-utilities className="mt-1.5 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); void saveCardImage(cardUrl, `${bm.SetId}-cover.jpg`); }}
            aria-label="Save cover"
            className={`${utilityButtonClass} ${pinkUtilityAccent}`}
          >
            <ActionShine />
            <ActionContent icon={<ActionIconChip name="cover" tone="pink" utility />}>Cover</ActionContent>
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); void saveCardImage(fullUrl, fullBgFileName, cardUrl); }}
            aria-label="Save full background"
            className={`${utilityButtonClass} ${pinkUtilityAccent}`}
          >
            <ActionShine />
            <ActionContent icon={<ActionIconChip name="fullBg" tone="pink" utility />}>Full BG</ActionContent>
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); void saveSong(); }}
            aria-label="Download song"
            title="Download full song"
            className={`${utilityButtonClass} ${pinkUtilityAccent}`}
          >
            <ActionShine />
            <ActionContent icon={<ActionIconChip name="song" tone="pink" utility />}>Song</ActionContent>
          </button>
        </div>
      </div>
      {largeImagePreviewUrl && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Full-size background preview for ${bm.Title}`}
          onClick={() => setLargeImagePreviewUrl(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4 sm:p-8"
        >
          <div onClick={(event) => event.stopPropagation()} className="relative flex max-h-[94vh] w-full max-w-7xl flex-col rounded-2xl border border-white/15 bg-[#080b12] p-3 shadow-2xl sm:p-5">
            <div className="mb-3 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-white">{bm.Title || "Beatmap background"}</h2>
                <p className="mt-0.5 text-xs text-slate-300">{difficultyLabel} · Full-size background</p>
              </div>
              <button type="button" onClick={() => setLargeImagePreviewUrl(null)} aria-label="Close background preview" className="shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/10">
                Close
              </button>
            </div>
            {largeImagePreviewFailed ? (
              <div role="alert" className="grid min-h-48 flex-1 place-items-center text-sm text-rose-300">Could not load this background image.</div>
            ) : (
              <img
                src={largeImagePreviewUrl}
                alt={`${bm.Title} - ${difficultyLabel} background`}
                onError={() => {
                  if (largeImagePreviewUrl !== cardUrl) setLargeImagePreviewUrl(cardUrl);
                  else setLargeImagePreviewFailed(true);
                }}
                className="mx-auto max-h-[82vh] max-w-full rounded-xl object-contain"
              />
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

type BeatmapDetailsModalProps = {
  setId: number;
  difficulties: BeatmapDetails[];
  selectedDifficultyVersion?: string;
  ppByMod: Record<string, PpInfo>;
  exactPp: ExactPpMap;
  owned: boolean;
  onClose: () => void;
  onDownload: () => void;
  onDownloadSong: (beatmapId?: number, version?: string) => Promise<{ ok: boolean; canceled?: boolean; path?: string; message?: string }>;
  /** Lets the details modal change the card's selected difficulty too. */
  onSelectDifficulty?: (version: string) => void;
  hasVideo: boolean;
  /** beatmapId -> best grade (SS/S/A/B/C/D) for the player's top-100/recent/live lookups. */
  userRanks: Map<number, string>;
  /** beatmapId -> mods used for that grade, e.g. "HDDT". */
  userRankMods: Map<number, string>;
};

const formatLength = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const BeatmapDetailsModal: React.FC<BeatmapDetailsModalProps> = ({
  setId,
  difficulties,
  selectedDifficultyVersion,
  ppByMod,
  exactPp,
  owned,
  onClose,
  onDownload,
  onDownloadSong,
  onSelectDifficulty,
  hasVideo,
  userRanks,
  userRankMods,
}) => {
  const [modalVideoMode, setModalVideoMode] = useVideoMode(setId);
  const initialVersion = selectedDifficultyVersion || difficulties[0]?.Version || "Standard";
  const [version, setVersion] = useState(initialVersion);
  const selectVersion = (next: string) => {
    setVersion(next);
    onSelectDifficulty?.(next);
  };
  const primary = difficulties[0];
  const chosen = difficulties.find((d) => (d.Version || "Standard") === version) || primary;
  const modalUserRank = chosen?.Id ? userRanks.get(chosen.Id) : undefined;
  const modalUserRankMods = chosen?.Id ? userRankMods.get(chosen.Id) : undefined;
  const sortedDifficulties = useMemo(
    () => [...difficulties].sort((a, b) => Number(a.Stars || 0) - Number(b.Stars || 0)),
    [difficulties],
  );
  const stars = Number(chosen?.Stars || 0);
  // Header background follows the selected difficulty, not just the set cover.
  const setCoverUrl = `https://assets.ppy.sh/beatmaps/${setId}/covers/cover@2x.jpg`;
  const diffBgUrl = chosen?.Id
    ? `https://mirror.hinamizawa.ai/v3/osu/beatmaps/b/${chosen.Id}/bg`
    : null;
  const [headerSrc, setHeaderSrc] = useState(setCoverUrl);
  React.useEffect(() => {
    let active = true;
    setHeaderSrc(setCoverUrl);
    if (!diffBgUrl) return () => { active = false; };
    const preload = new Image();
    preload.decoding = "async";
    preload.onload = () => { if (active) setHeaderSrc(diffBgUrl); };
    preload.src = diffBgUrl;
    return () => {
      active = false;
      preload.onload = null;
    };
  }, [diffBgUrl, setCoverUrl]);
  const nmPp = exactPpFor(exactPp, chosen?.Id || primary?.Id, "NM");
  const updated = primary?.LastUpdate
    ? new Date(primary.LastUpdate > 1e12 ? primary.LastUpdate : primary.LastUpdate * 1000).toLocaleDateString()
    : "-";

  const songPlayer = useSongPlayer();
  const [setSongs, setSetSongs] = useState<SetSongEntry[]>([]);
  const [songsSource, setSongsSource] = useState<"local" | "archive" | "none">("none");
  const [songsNeedArchive, setSongsNeedArchive] = useState(false);
  const [songsLoading, setSongsLoading] = useState(false);
  const [songDownloading, setSongDownloading] = useState<string | null>(null);

  const loadSetSongs = async (allowArchive: boolean) => {
    setSongsLoading(true);
    try {
      const res = await window.electron.getSetSongs(setId, allowArchive);
      setSetSongs(res?.entries || []);
      setSongsSource(res?.source || "none");
      setSongsNeedArchive(!!res?.needsArchive);
      if (!res?.ok && res.message) toast.error(res.message);
    } catch (e: any) {
      toast.error(e?.message || "Could not read the songs for this map.");
    } finally {
      setSongsLoading(false);
    }
  };

  useEffect(() => {
    setSetSongs([]);
    setSongsSource("none");
    setSongsNeedArchive(false);
    void loadSetSongs(false);
    // Only the set matters here; loadSetSongs is recreated per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setId]);

  useEffect(() => () => stopSong(), []);

  const songGroups = useMemo(() => {
    const groups = new Map<string, { audio: string; entries: SetSongEntry[] }>();
    for (const entry of setSongs) {
      const audio = entry.audio?.trim();
      if (!audio) continue;
      const key = audio.toLowerCase();
      const group = groups.get(key);
      if (group) group.entries.push(entry);
      else groups.set(key, { audio, entries: [entry] });
    }
    return Array.from(groups.values()).sort((a, b) => a.audio.localeCompare(b.audio));
  }, [setSongs]);

  const chosenSong = useMemo(() => {
    if (!setSongs.length) return undefined;
    const byId = chosen?.Id ? setSongs.find((entry) => entry.beatmapId === chosen.Id) : undefined;
    if (byId) return byId;
    const needle = (chosen?.Version || "").trim().toLowerCase();
    return setSongs.find((entry) => entry.version.trim().toLowerCase() === needle);
  }, [setSongs, chosen?.Id, chosen?.Version]);

  const chosenSongKey = `${setId}:${chosen?.Id || chosen?.Version || "set"}`;
  const chosenSongPlaying = !songPlayer.loading && !songPlayer.paused && songPlayer.key === chosenSongKey;
  const chosenSongBuffering = songPlayer.loading && songPlayer.key === chosenSongKey;

  const playChosenSong = async () => {
    const res = await playSongAudio(chosenSongKey, () =>
      window.electron.getSongAudio(setId, chosen?.Id, chosen?.Version),
    );
    if (!res.ok && res.message) toast.error(res.message);
  };

  const groupKey = (group: { audio: string }) => `${setId}:song:${group.audio.toLowerCase()}`;

  const playGroupSong = async (group: { audio: string; entries: SetSongEntry[] }) => {
    const sample = group.entries[0];
    const res = await playSongAudio(groupKey(group), () =>
      window.electron.getSongAudio(setId, sample?.beatmapId || undefined, sample?.version || undefined),
    );
    if (!res.ok && res.message) toast.error(res.message);
  };

  const saveSongFile = async (beatmapId?: number, version?: string, groupId = "chosen") => {
    if (songDownloading) return;
    setSongDownloading(groupId);
    try {
      const res = await onDownloadSong(beatmapId, version);
      if (res?.ok) toast.success(`Saved song to ${res.path}`);
      else if (res?.message) toast.error(res.message);
    } catch (e: any) {
      toast.error(e?.message || "Could not download the song");
    } finally {
      setSongDownloading(null);
    }
  };

  const saveSong = () => saveSongFile(chosen?.Id, chosen?.Version);

  if (!primary) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${primary.Title || setId}`}
      onMouseDown={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-white/15 bg-[#0d0d16]/95 shadow-[0_30px_90px_rgba(0,0,0,.75)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="relative h-44 overflow-hidden rounded-t-3xl">
          <img
            src={headerSrc}
            alt=""
            className="absolute inset-0 h-full w-full object-cover transition-opacity duration-300"
            onError={() => {
              if (headerSrc !== setCoverUrl && headerSrc !== fallbackCover(setId)) setHeaderSrc(setCoverUrl);
              else if (headerSrc !== fallbackCover(setId)) setHeaderSrc(fallbackCover(setId));
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d0d16] via-[#0d0d16]/55 to-transparent" />
          <div className="absolute left-6 top-5 flex items-center gap-2">
            <span className="rounded bg-pink-400 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1A1030]">{statusName(primary.Approved)}</span>
            <span className="rounded border border-white/20 bg-black/50 px-2 py-0.5 font-mono text-[10px] text-slate-200">Set {setId}</span>
            {owned && <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">Owned</span>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            title="Close (Esc)"
            className="absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/60 text-lg text-white transition-colors hover:border-pink-400 hover:bg-pink-500/30"
          >
            ×
          </button>
          <div className="absolute bottom-4 left-6 right-6">
            <h2 className="truncate text-2xl font-bold text-white">{primary.Title || "Unknown title"}</h2>
            <p className="truncate text-sm text-slate-300">{primary.Artist || "Unknown artist"} · mapped by {primary.Creator || "Unknown mapper"}</p>
          </div>
        </div>

        <div className="space-y-5 p-6">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Stars", stars.toFixed(2)],
              ["BPM", String(Math.round(primary.Bpm || 0))],
              ["Length", formatLength(primary.TotalLength || 0)],
              ["Max combo", (primary.MaxCombo || 0).toLocaleString()],
              ["Genre", primary.Genre || "—"],
              ["Language", primary.Language || "—"],
              ["Updated", updated],
              ["NM max PP", formatPp(nmPp)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
                <div className="mt-0.5 truncate font-mono text-sm font-bold text-slate-200">{value}</div>
              </div>
            ))}
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Difficulties</h3>
              <div className="flex flex-wrap items-center gap-2">
                {modalUserRank && (
                  <span
                    className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-black uppercase tracking-wider shadow-[0_4px_14px_rgba(0,0,0,.7)] backdrop-blur-sm"
                    style={{
                      backgroundImage: `linear-gradient(135deg, rgba(${rankRgb(modalUserRank)}, 0.22), rgba(10,10,18,0.92) 60%)`,
                      borderColor: `rgba(${rankRgb(modalUserRank)}, 0.5)`,
                    }}
                    title={`Your rank on ${chosen?.Version || "Standard"}: ${modalUserRank} (${modalUserRankMods || "NM"})`}
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{
                        backgroundColor: rankDotColor(modalUserRank),
                        boxShadow: `0 0 11px ${rankDotColor(modalUserRank)}`,
                      }}
                    />
                    <span className="text-white/55">Rank</span>
                    <span style={{ color: rankDotColor(modalUserRank) }}>{modalUserRank}</span>
                    <span className="text-white/25">·</span>
                    <span className="text-white/75">{modalUserRankMods || "NM"}</span>
                  </span>
                )}
                <span className="font-mono text-[10px] text-slate-500">Current: {chosen?.Version || "Standard"} · ID {chosen?.Id || "—"}</span>
              </div>
            </div>
            <div className="overflow-hidden rounded-xl border border-white/10">
              <table className="w-full border-collapse font-mono text-[10px]">
                <thead className="bg-white/[0.04] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Version</th>
                    <th className="px-2 py-2 text-right">Rank</th>
                    <th className="px-2 py-2 text-right">Stars</th>
                    <th className="px-2 py-2 text-right">HP</th>
                    <th className="px-2 py-2 text-right">CS</th>
                    <th className="px-2 py-2 text-right">OD</th>
                    <th className="px-2 py-2 text-right">AR</th>
                    <th className="px-3 py-2 text-right">NM PP</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDifficulties.map((d) => {
                    const name = d.Version || "Standard";
                    const active = name === version;
                    const pp = exactPpFor(exactPp, d.Id, "NM");
                    const rowRank = d.Id ? userRanks.get(d.Id) : undefined;
                    const rowRankMods = d.Id ? userRankMods.get(d.Id) : undefined;
                    return (
                      <tr
                        key={`${d.Id}-${name}`}
                        onClick={() => selectVersion(name)}
                        className={`cursor-pointer border-t border-white/[0.06] transition-colors ${active ? "bg-pink-500/15 text-pink-200" : "text-slate-300 hover:bg-white/[0.05]"}`}
                      >
                        <td className="max-w-[220px] truncate px-3 py-2 text-left">{name}</td>
                        <td className="px-2 py-2 text-right">
                          {rowRank ? (
                            <span
                              className="inline-flex items-center gap-1.5 text-[12px] font-black uppercase tracking-wider"
                              title={`Your rank on ${name}: ${rowRank} (${rowRankMods || "NM"})`}
                            >
                              <span
                                className="inline-block h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: rankDotColor(rowRank),
                                  boxShadow: `0 0 8px ${rankDotColor(rowRank)}`,
                                }}
                              />
                              <span style={{ color: rankDotColor(rowRank) }}>{rowRank}</span>
                              <span className="text-white/30">·</span>
                              <span className="text-white/60">{rowRankMods || "NM"}</span>
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right text-pink-200">{Number(d.Stars || 0).toFixed(2)}</td>
                        <td className="px-2 py-2 text-right">{d.Hp}</td>
                        <td className="px-2 py-2 text-right">{d.Cs}</td>
                        <td className="px-2 py-2 text-right">{d.Od}</td>
                        <td className="px-2 py-2 text-right">{d.Ar}</td>
                        <td className="px-3 py-2 text-right">{formatPp(pp)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Song for this difficulty</h3>
              <span className="font-mono text-[10px] text-slate-500">
                {songsLoading
                  ? "Reading songs."
                  : songGroups.length > 1
                  ? `${songGroups.length} songs in this set`
                  : songGroups.length === 1
                  ? "1 song in this set"
                  : songsNeedArchive
                  ? "Songs are inside the map package"
                  : "Song info unavailable"}
              </span>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              {songsLoading ? (
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                  <CircularProgress size={12} className="!text-pink-400" /> Reading this map's songs.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[12px] font-bold text-slate-100" title={chosenSong?.audio}>
                        {chosenSong?.audio || (songsNeedArchive ? "Load the map package to see its songs." : "Full song")}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-slate-500">
                        {chosen?.Version || "Standard"} - {owned && songsSource === "local" ? "from your osu! folder" : songsSource === "archive" ? "from the map package" : "Hinamizawa music"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void playChosenSong()}
                      disabled={chosenSongBuffering}
                      className={`rounded-lg border px-3 py-1.5 font-mono text-[10px] font-bold transition-colors disabled:opacity-60 ${chosenSongPlaying ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-100 hover:bg-emerald-400/25" : "border-cyan-400/25 bg-[#FF3D8B]/10 text-pink-100 hover:bg-cyan-400/20"}`}
                    >
                      {chosenSongBuffering ? "Loading." : chosenSongPlaying ? "Stop" : "Play"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void saveSongFile(chosen?.Id, chosen?.Version)}
                      disabled={!!songDownloading}
                      className="rounded-lg border border-cyan-400/25 bg-[#FF3D8B]/10 px-3 py-1.5 font-mono text-[10px] font-bold text-pink-100 transition-colors hover:bg-cyan-400/20 disabled:opacity-60"
                    >
                      {songDownloading === "chosen" ? "Downloading." : "Download"}
                    </button>
                  </div>

                  {songsNeedArchive && !songGroups.length && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FF3D8B]/20 bg-[#FF3D8B]/[0.06] px-2 py-1.5">
                      <span className="text-[10px] text-pink-200/80">This set is not in your osu! folder, so its song names come from the map package.</span>
                      <button
                        type="button"
                        onClick={() => void loadSetSongs(true)}
                        className="rounded-md border border-[#FF3D8B]/30 bg-[#FF3D8B]/10 px-2 py-0.5 font-mono text-[9px] font-bold text-pink-100 transition-colors hover:bg-[#FF3D8B]/20"
                      >
                        Load songs
                      </button>
                    </div>
                  )}

                  {songGroups.length > 1 && (
                    <div className="mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
                      {songGroups.map((group) => {
                        const playing = !songPlayer.loading && songPlayer.key === groupKey(group);
                        const buffering = songPlayer.loading && songPlayer.key === groupKey(group);
                        return (
                          <div key={group.audio} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-black/20 px-2 py-1.5">
                            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-300" title={group.audio}>{group.audio}</span>
                            <span className="shrink-0 font-mono text-[9px] text-slate-500">{group.entries.length} diff{group.entries.length === 1 ? "" : "s"}</span>
                            <button
                              type="button"
                              onClick={() => void playGroupSong(group)}
                              disabled={buffering}
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[9px] font-bold transition-colors disabled:opacity-60 ${playing ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-100 hover:bg-emerald-400/25" : "border-cyan-400/25 bg-[#FF3D8B]/10 text-pink-100 hover:bg-cyan-400/20"}`}
                            >
                              {buffering ? "..." : playing ? "Stop" : "Play"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveSongFile(group.entries[0]?.beatmapId || undefined, group.entries[0]?.version || undefined, group.audio)}
                              disabled={!!songDownloading}
                              className="shrink-0 rounded-md border border-cyan-400/25 bg-[#FF3D8B]/10 px-2 py-0.5 font-mono text-[9px] font-bold text-pink-100 transition-colors hover:bg-cyan-400/20 disabled:opacity-60"
                            >
                              {songDownloading === group.audio ? "..." : "Save"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <VideoModeCardControl
            hasVideo={hasVideo}
            value={modalVideoMode}
            onChange={setModalVideoMode}
          />

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void openInOsuClient(setId, chosen?.Id, chosen?.Version)} className="rounded-xl border border-cyan-400/25 bg-[#FF3D8B]/10 px-4 py-2 font-mono text-[11px] font-bold text-pink-100 transition-colors hover:bg-cyan-400/20">Open in osu!</button>
            <button type="button" onClick={() => void saveSong()} className="rounded-xl border border-cyan-400/25 bg-[#FF3D8B]/10 px-4 py-2 font-mono text-[11px] font-bold text-pink-100 transition-colors hover:bg-cyan-400/20">Download song</button>
            <button type="button" onClick={onDownload} className="rounded-xl bg-gradient-to-r from-pink-500 to-purple-600 px-4 py-2 font-mono text-[11px] font-bold text-[#1A1030] shadow-[0_0_20px_rgba(255,107,157,.3)] transition-all hover:from-pink-400 hover:to-purple-500">Download map</button>
          </div>
        </div>
      </div>
    </div>
  );
};
