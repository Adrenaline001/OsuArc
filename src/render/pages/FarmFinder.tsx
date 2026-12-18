import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "react-toastify";
import { useSettings } from "../context/SettingsProvider";
import { useStickyState } from "../hooks/useStickyState";
import { useVideoMode, useVideoModes, VideoModeCardControl } from "../components/VideoModePicker";
import { useBeatmapSetVideos } from "../hooks/useBeatmapSetVideos";
import { MiniPlayer } from "../components/MiniPlayer";
import { playSongAudio, prefetchSongAudio, useSongPlayer } from "../lib/songPlayer";
import {
  adjustedStats,
  matchesFarmType,
  allTagsForSet,
  FARM_MODS,
  FARM_TYPE_OPTIONS,
  getFarmIndex,
  loadFarmIndex,
  FarmMapSource,
  FarmRecommendation,
  FarmSort,
  FarmTypeId,
  LOCKED_CARD_MODS,
  ppModKey,
  recommendFarmSets,
  recommendSimilarFarmSets,
  ppAccuracyMultiplier,
  SimilarFarmRecommendation,
} from "../lib/farmIndex";

const PAGE_SIZE = 20;
const SKELETON_CARDS = 8;

const EXTRA_CARD_MODS = [
  "FL", "HT", "HDFL", "HRFL", "DTFL", "HRDT", "HDHT", "HRHT", "HTFL",
  "HDDTHR", "HDHRFL", "HDDTFL", "HRDTFL", "HDHTFL", "HRHTFL",
  "HDHRDTFL", "HDHRHT", "HDHRHTFL", "FLHDDT",
];

const ALL_CARD_MODS = [...LOCKED_CARD_MODS, ...EXTRA_CARD_MODS];

type Ranges = Record<"Ar" | "Bpm" | "Stars" | "Length", { min: string; max: string }>;
const EMPTY_RANGES: Ranges = {
  Ar: { min: "", max: "" },
  Bpm: { min: "", max: "" },
  Stars: { min: "", max: "" },
  Length: { min: "", max: "" },
};

const numberOrNull = (value: string): number | null => {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatLength = (seconds: number) => {
  const safe = Math.max(0, Math.round(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
};

const coverUrl = (setId: number) => `https://b.ppy.sh/thumb/${setId}l.jpg`;

const starClass = (stars: number) => {
  if (stars >= 7) return "border-purple-300/45 bg-purple-400/15 text-purple-200";
  if (stars >= 6) return "border-[rgb(var(--accent-500)/0.4)] bg-[rgb(var(--accent-500)/0.1)] text-[rgb(var(--accent-soft))]";
  if (stars >= 5) return "border-[rgb(var(--accent-500))]/40 bg-[rgb(var(--accent-500))]/10 text-pink-200";
  if (stars >= 4) return "border-[rgb(var(--accent-500))]/40 bg-[rgb(var(--accent-500))]/10 text-pink-200";
  return "border-sky-300/35 bg-sky-400/10 text-sky-200";
};

const chipStyle = (active: boolean) =>
  active
    ? "border-[rgb(var(--accent-500))]/50 bg-gradient-to-b from-[rgb(var(--accent-500))]/20 to-[rgb(var(--accent-500))]/10 text-pink-100 shadow-[0_0_14px_rgb(var(--accent-500)/.18)]"
    : "border-white/10 bg-white/[0.025] text-slate-400 hover:border-white/25 hover:bg-white/[0.05] hover:text-white";

const sectionClass =
  "rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-5 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-sm";

const labelClass = "mb-2 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500";

const inputClass =
  "!h-10 !rounded-xl !border-white/10 !bg-black/25 !px-3 !py-0 !font-mono !text-[13px] !font-semibold !text-pink-100 placeholder:!text-slate-600 focus:!border-[rgb(var(--accent-500))]/40 focus:!ring-2 focus:!ring-[rgb(var(--accent-500))]/10";

const softButtonClass =
  "rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-[10px] font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white";

// Shared surface for the three controls in the results header so the sort,
// shuffle, and card-mod buttons read as one matched row.
const farmHeaderControlClass =
  "inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/10 bg-gradient-to-b from-white/[0.06] to-white/[0.02] px-4 font-mono text-[12px] font-bold text-slate-200 shadow-[inset_0_1px_0_rgba(255,255,255,.05)] transition hover:border-[rgb(var(--accent-500))]/40 hover:bg-[rgb(var(--accent-500))]/[0.06] hover:text-white focus-within:border-[rgb(var(--accent-500))]/45 focus-within:ring-2 focus-within:ring-[rgb(var(--accent-500))]/10";

const cardClass =
  "group relative flex min-h-[410px] flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0e0e18]/95 shadow-[0_14px_44px_rgba(0,0,0,.45)] ring-1 ring-inset ring-white/[0.035] transition duration-300 hover:-translate-y-1 hover:border-[rgb(var(--accent-500))]/40 hover:shadow-[0_22px_60px_rgb(var(--accent-500)/.14)]";

const FarmVideoChoice: React.FC<{ setId: number; hasVideo: boolean }> = ({ setId, hasVideo }) => {
  const [mode, setMode] = useVideoMode(setId);
  return (
    <VideoModeCardControl
      hasVideo={hasVideo}
      value={mode}
      onChange={setMode}
      className="mt-3"
    />
  );
};

const farmSongKey = (item: FarmRecommendation) => `${item.set.setId}:${item.difficulty.id}`;

const loadFarmSong = (item: FarmRecommendation) =>
  window.electron.getSongAudio(item.set.setId, item.difficulty.id, item.difficulty.version);

const prefetchFarmSong = (item: FarmRecommendation) => {
  prefetchSongAudio(farmSongKey(item), () => loadFarmSong(item));
};

const toggleFarmSong = async (item: FarmRecommendation) => {
  const res = await playSongAudio(farmSongKey(item), () => loadFarmSong(item));
  if (!res.ok && res.message) toast.error(res.message);
};

/**
 * Play button for one farm card. It subscribes to the shared song player on its
 * own so playback updates only re-render the small buttons, not every card.
 */
const FarmSongButton: React.FC<{ item: FarmRecommendation }> = ({ item }) => {
  const songPlayer = useSongPlayer();
  const key = farmSongKey(item);
  const buffering = songPlayer.loading && songPlayer.key === key;
  const playing = !songPlayer.loading && songPlayer.key === key;
  return (
    <button
      type="button"
      data-farm-song-play
      onClick={() => void toggleFarmSong(item)}
      onPointerEnter={() => prefetchFarmSong(item)}
      onFocus={() => prefetchFarmSong(item)}
      disabled={buffering}
      aria-label={playing ? `Stop the song for ${item.difficulty.version}` : `Play the song for ${item.difficulty.version}`}
      title={buffering ? "Loading this difficulty's song." : playing ? "Stop this difficulty's song" : `Play the song used by ${item.difficulty.version}`}
      className={`absolute bottom-3 left-3 z-20 grid h-9 w-9 place-items-center rounded-full border text-[13px] shadow-[0_8px_22px_rgba(0,0,0,.35)] backdrop-blur transition-all active:scale-95 ${playing ? "border-[rgb(var(--accent-500)/0.75)] bg-[rgb(var(--accent-500)/0.85)] text-white shadow-[0_0_18px_rgb(var(--accent-500)/.45)]" : "border-white/20 bg-black/55 text-white hover:border-[rgb(var(--accent-500)/0.6)] hover:bg-[rgb(var(--accent-500)/0.18)]"} disabled:cursor-wait`}
    >
      {buffering ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="animate-spin">
          <path d="M12 2v3M19.1 5a10 10 0 1 0 0 14L12 18m7 2a13 13 0 0 0-7-2" />
        </svg>
      ) : playing ? (
        "❚❚"
      ) : (
        "▶"
      )}
    </button>
  );
};

export const FarmFinder = () => {
  const { settings } = useSettings();
  const isLazer = settings.osuClientMode === "lazer";
  const [farmMod, setFarmMod] = useStickyState<string>("HDDT", "home-search-farm-mod");
  const [farmPp, setFarmPp] = useStickyState<string>("", "home-search-farm-pp");
  const [farmPpMax, setFarmPpMax] = useStickyState<string>("", "home-search-farm-pp-max");
  const [farmAccuracy, setFarmAccuracy] = useStickyState<number>(100, "home-search-farm-accuracy");
  const [farmPpUsesAccuracy, setFarmPpUsesAccuracy] = useStickyState<boolean>(true, "home-search-farm-pp-uses-acc");
  const [farmTypes, setFarmTypes] = useStickyState<FarmTypeId[]>([], "home-search-farm-types");
  const [farmSort, setFarmSort] = useStickyState<FarmSort>("random", "home-search-farm-sort-v2");
  const [mapSource, setMapSource] = useStickyState<FarmMapSource>("all", "home-search-farm-map-source");
  const [showAdvanced, setShowAdvanced] = useStickyState<boolean>(false, "home-search-farm-advanced");
  const [ranges, setRanges] = useStickyState<Ranges>(EMPTY_RANGES, "home-search-farm-ranges-v2");
  const [hiddenSetIds, setHiddenSetIds] = useStickyState<number[]>([], "home-search-farm-hidden-v1");
  const [showHidden, setShowHidden] = useStickyState<boolean>(false, "home-search-farm-show-hidden-v1");
  const [hiddenManagerOpen, setHiddenManagerOpen] = useState(() => hiddenSetIds.length > 0);
  const [extraMods, setExtraMods] = useStickyState<string[]>([], "home-search-farm-extra-mods");
  const { modeForSet } = useVideoModes();

  const [similarTarget, setSimilarTarget] = useState<FarmRecommendation | null>(null);

  const [farmIndexReady, setFarmIndexReady] = useState(false);
  const [farmIndexError, setFarmIndexError] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [randomSeed, setRandomSeed] = useState(() => Date.now());
  const [cardMods, setCardMods] = useState<Record<number, string>>({});
  const [accuracyPp, setAccuracyPp] = useState<Record<string, number>>({});
  const [ownedIds, setOwnedIds] = useState<Set<number>>(new Set());
  const [downloadStatuses, setDownloadStatuses] = useState<any[]>([]);
  const [openingIds, setOpeningIds] = useState<Set<number>>(new Set());
  const autoPlayRef = useRef<Map<number, FarmRecommendation>>(new Map());
  const openDownloadedRef = useRef<(item: FarmRecommendation) => Promise<void>>(async () => undefined);
  const [modPickerOpen, setModPickerOpen] = useState(false);
  const [modPickerPos, setModPickerPos] = useState({ left: 0, top: 0 });
  const modPickerButtonRef = useRef<HTMLButtonElement | null>(null);
  const modPickerRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  const visibleMods = useMemo(
    () => Array.from(new Set([
      farmMod,
      ...LOCKED_CARD_MODS,
      ...EXTRA_CARD_MODS.filter((mod) => extraMods.includes(mod)),
    ])),
    [extraMods, farmMod],
  );

  const placeModPicker = useCallback(() => {
    const button = modPickerButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = modPickerRef.current?.offsetWidth || 320;
    const height = modPickerRef.current?.offsetHeight || 225;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const preferredTop =
      rect.bottom + 8 + height > window.innerHeight
        ? rect.top - height - 8
        : rect.bottom + 8;
    const top = Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8));
    setModPickerPos({ left, top });
  }, []);

  useLayoutEffect(() => {
    if (!modPickerOpen) return;
    placeModPicker();
    window.addEventListener("scroll", placeModPicker, true);
    window.addEventListener("resize", placeModPicker);
    return () => {
      window.removeEventListener("scroll", placeModPicker, true);
      window.removeEventListener("resize", placeModPicker);
    };
  }, [modPickerOpen, placeModPicker]);

  useEffect(() => {
    if (!modPickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (modPickerButtonRef.current?.contains(target) || modPickerRef.current?.contains(target)) return;
      setModPickerOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [modPickerOpen]);

  // Load the full map pool only when Farm Finder is actually opened. The main
  // process reads it from disk, so the large index never enters the JS bundle.
  useEffect(() => {
    let active = true;
    loadFarmIndex()
      .then(() => { if (active) setFarmIndexReady(true); })
      .catch((error: any) => {
        if (active) setFarmIndexError(error?.message || "Could not load the farm index.");
      });
    return () => { active = false; };
  }, []);

  const safeFarmMod = (FARM_MODS as readonly string[]).includes(farmMod) ? farmMod : "HDDT";

  const recommendations = useMemo(() => {
    if (similarTarget) {
      return recommendSimilarFarmSets({
        targetSetId: similarTarget.set.setId,
        targetDifficultyId: similarTarget.difficulty.id,
        mod: safeFarmMod,
        types: farmTypes.filter((id) => FARM_TYPE_OPTIONS.some((option) => option.id === id)) as FarmTypeId[],
        minAr: numberOrNull(ranges.Ar.min),
        maxAr: numberOrNull(ranges.Ar.max),
        minBpm: numberOrNull(ranges.Bpm.min),
        maxBpm: numberOrNull(ranges.Bpm.max),
        minStars: numberOrNull(ranges.Stars.min),
        maxStars: numberOrNull(ranges.Stars.max),
        modAdjusted: true,
        limit: 200,
      }) as unknown as FarmRecommendation[];
    }
    return recommendFarmSets({
      mod: safeFarmMod,
      minPp: numberOrNull(farmPp),
      maxPp: numberOrNull(farmPpMax),
      types: farmTypes.filter((id) => FARM_TYPE_OPTIONS.some((option) => option.id === id)) as FarmTypeId[],
      minAr: numberOrNull(ranges.Ar.min),
      maxAr: numberOrNull(ranges.Ar.max),
      minBpm: numberOrNull(ranges.Bpm.min),
      maxBpm: numberOrNull(ranges.Bpm.max),
      minStars: numberOrNull(ranges.Stars.min),
      maxStars: numberOrNull(ranges.Stars.max),
      modAdjusted: true,
      sort: farmSort,
      randomSeed,
      accuracy: farmAccuracy,
      useAccuracyForRange: farmPpUsesAccuracy,
    });
  }, [farmIndexReady, similarTarget, safeFarmMod, farmPp, farmPpMax, farmTypes, ranges, farmSort, randomSeed, farmAccuracy, farmPpUsesAccuracy]);

  const sourceCounts = useMemo(() => {
    let owned = 0;
    for (const item of recommendations) {
      if (ownedIds.has(item.set.setId)) owned += 1;
    }
    return { all: recommendations.length, owned, missing: recommendations.length - owned };
  }, [recommendations, ownedIds]);

  const hiddenSetIdSet = useMemo(() => new Set(hiddenSetIds), [hiddenSetIds]);
  const hiddenItemBySetId = useMemo(() => {
    const items = new Map<number, FarmRecommendation>();
    for (const item of recommendations) {
      if (hiddenSetIdSet.has(item.set.setId) && !items.has(item.set.setId)) {
        items.set(item.set.setId, item);
      }
    }
    return items;
  }, [recommendations, hiddenSetIdSet]);
  const hiddenCount = hiddenSetIdSet.size;

  const visibleRecommendations = useMemo(() => {
    let out = recommendations;
    if (mapSource === "owned") out = out.filter((item) => ownedIds.has(item.set.setId));
    if (mapSource === "missing") out = out.filter((item) => !ownedIds.has(item.set.setId));
    if (!showHidden) out = out.filter((item) => !hiddenSetIdSet.has(item.set.setId));
    // When matching PP range at selected accuracy, prefer exact pp-calc values when available.
    // The index-based filter uses a conservative tolerance to avoid false negatives.
    if (farmPpUsesAccuracy && farmAccuracy !== 100) {
      const min = farmPp === "" ? null : Number(farmPp);
      const max = farmPpMax === "" ? null : Number(farmPpMax);
      const minOk = min === null || Number.isFinite(min);
      const maxOk = max === null || Number.isFinite(max);
      if (minOk && maxOk) {
        out = out.filter((item) => {
          const key = `${item.difficulty.id}:${safeFarmMod}:${farmAccuracy}`;
          const exact = accuracyPp[key];
          if (!Number.isFinite(exact)) return true;
          if (min !== null && exact < min) return false;
          if (max !== null && exact > max) return false;
          return true;
        });
      }
    }
    return out;
  }, [recommendations, mapSource, ownedIds, showHidden, hiddenSetIdSet, farmPpUsesAccuracy, farmAccuracy, farmPp, farmPpMax, accuracyPp, safeFarmMod, farmMod]);

  const pageCount = Math.max(1, Math.ceil(visibleRecommendations.length / PAGE_SIZE));
  const pageItems = useMemo(
    () => visibleRecommendations.slice((pageNumber - 1) * PAGE_SIZE, pageNumber * PAGE_SIZE),
    [visibleRecommendations, pageNumber],
  );
  // Owned maps never need a download-mode choice, so don't even check them for video.
  const videoAvailability = useBeatmapSetVideos(
    pageItems.filter((item) => !ownedIds.has(item.set.setId)).map((item) => item.set.setId),
  );

  const downloading = useMemo(() => {
    const active = new Set<number>();
    for (const status of downloadStatuses) {
      const completed = new Set<number>(((status as any).completedIds || []) as number[]);
      const failed = new Set<number>(((status as any).failedIds || []) as number[]);
      const skipped = new Set<number>(((status as any).skippedIds || []) as number[]);
      for (const id of ((status as any).allIds || []) as number[]) {
        if (!completed.has(id) && !failed.has(id) && !skipped.has(id)) active.add(id);
      }
    }
    return active;
  }, [downloadStatuses]);

  useEffect(() => {
    setPageNumber(1);
  }, [farmMod, farmPp, farmPpMax, farmTypes, ranges, farmSort, mapSource, similarTarget?.set?.setId, similarTarget?.difficulty?.id]);

  useEffect(() => {
    let active = true;
    window.electron.getOwnedBeatmapIds()
      .then((ids) => { if (active) setOwnedIds(new Set(ids)); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  // One status poller drives both the card badges and the "Download & play" flow,
  // so the badge disappears only after the download engine really finished.
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const refreshOwned = async () => {
      try {
        const ids = await window.electron.getOwnedBeatmapIds();
        if (active) setOwnedIds(new Set(ids));
      } catch {
        // Keep the current owned list if the scan fails.
      }
    };
    const poll = async () => {
      try {
        const statuses = await window.electron.getDownloadsStatus();
        if (!active) return;
        setDownloadStatuses(statuses);

        const completed = new Set<number>();
        const failed = new Set<number>();
        for (const status of statuses) {
          for (const id of ((status as any).completedIds || []) as number[]) completed.add(id);
          for (const id of ((status as any).skippedIds || []) as number[]) completed.add(id);
          for (const id of ((status as any).failedIds || []) as number[]) failed.add(id);
        }

        for (const [setId, item] of Array.from(autoPlayRef.current.entries())) {
          if (completed.has(setId)) {
            autoPlayRef.current.delete(setId);
            setOpeningIds((prev) => new Set([...Array.from(prev), setId]));
            void openDownloadedRef.current(item)
              .catch((error: any) => {
                toast.error(error?.message || "Could not open that difficulty in osu!.");
              })
              .finally(() => {
                setOpeningIds((prev) => {
                  const next = new Set(prev);
                  next.delete(setId);
                  return next;
                });
                void refreshOwned();
              });
          } else if (failed.has(setId)) {
            autoPlayRef.current.delete(setId);
            toast.error("Download failed. Check the Downloads page, then try again.");
          }
        }
      } catch {
        // Try again on the next tick.
      }
      if (active) timer = window.setTimeout(poll, 1000);
    };
    void poll();
    return () => { active = false; if (timer) window.clearTimeout(timer); };
  }, []);

  // Exact PP for the chosen mod + accuracy, only for the 20 cards on screen.
  // Exact PP for the chosen mod + accuracy, only for the 20 cards on screen.
  // The bundled index PP is used when the card matches the current mod at 100%.
  useEffect(() => {
    let active = true;
    const jobs = pageItems.map(async (item) => {
      const mod = cardMods[item.set.setId] || farmMod;
      const modChanged = mod !== farmMod;
      const requests: Array<{ key: string; acc: number; mod: string }> = [];
      // If card mod differs from filter mod, fetch 100% PP for that mod so the big number is accurate.
      if (modChanged) requests.push({ key: `${item.difficulty.id}:${mod}:100`, acc: 100, mod });
      if (!(mod === farmMod && farmAccuracy === 100)) requests.push({ key: `${item.difficulty.id}:${mod}:${farmAccuracy}`, acc: farmAccuracy, mod });
      // When filtering by accuracy PP, also fetch exact PP for the farm mod so range filtering can use real values.
      if (farmPpUsesAccuracy && farmAccuracy !== 100 && modChanged) {
        requests.push({ key: `${item.difficulty.id}:${farmMod}:${farmAccuracy}`, acc: farmAccuracy, mod: farmMod });
      }
      for (const req of requests) {
        if (accuracyPp[req.key] !== undefined) continue;
        const pp = await window.electron.getAccuracyPp(item.difficulty.id, req.acc, ppModKey(req.mod));
        if (active && typeof pp === "number") setAccuracyPp((prev) => (prev[req.key] !== undefined ? prev : { ...prev, [req.key]: pp }));
      }
    });
    void Promise.all(jobs);
    return () => { active = false; };
  }, [pageItems, cardMods, farmAccuracy, farmMod, farmPpUsesAccuracy, accuracyPp]);


  const toggleType = (id: FarmTypeId) => {
    setFarmTypes((prev) => prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]);
  };

  const toggleExtraMod = (mod: string) => {
    setExtraMods((prev) => prev.includes(mod) ? prev.filter((value) => value !== mod) : [...prev, mod]);
  };

  const resetAll = () => {
    setSimilarTarget(null);
    setFarmMod("HDDT");
    setFarmPp("");
    setFarmPpMax("");
    setFarmAccuracy(100);
    setFarmTypes([]);
    setFarmSort("random");
    setMapSource("all");
    setRandomSeed(Date.now());
    setRanges(EMPTY_RANGES);
    setCardMods({});
    setPageNumber(1);
  };

  // The shuffle button only reorders the current pool; it never starts a search
  // or touches downloaded files.
  const shuffle = () => {
    setRandomSeed(Date.now());
    setPageNumber(1);
    toast.info("Fresh random batch picked");
  };

  const openInOsu = async (item: FarmRecommendation) => {
    try {
      // Owned maps only need the exact-difficulty replay selection.
      const result = await window.electron.openBeatmapInOsu(
        item.set.setId,
        item.difficulty.id,
        item.difficulty.version,
      );
      if (!result?.ok) {
        toast.error(result?.message || "Could not open osu!.");
      }
    } catch (error: any) {
      toast.error(error?.message || "Could not open osu!.");
    }
  };

  /** Double-click the downloaded .osz and select its exact difficulty together. */
  const openDownloadedMap = async (item: FarmRecommendation) => {
    try {
      const result = await window.electron.openBeatmapFileInOsu(
        item.set.setId,
        item.difficulty.id,
        item.difficulty.version,
      );
      if (!result?.ok) {
        toast.error(result?.message || "Could not open that difficulty in osu!.");
      }
    } catch (error: any) {
      toast.error(error?.message || "Could not open that difficulty in osu!.");
    }
  };
  openDownloadedRef.current = openDownloadedMap;

  const downloadSet = (setId: number) => {
    void window.electron.downloadSet(setId, modeForSet(setId));
  };

  /** For maps not installed yet: fetch the set, then hand it straight to osu!. */
  const downloadAndPlay = (item: FarmRecommendation) => {
    const setId = item.set.setId;
    autoPlayRef.current.set(setId, item);
    if (downloading.has(setId)) {
      toast.info("Already downloading — osu! will open when it finishes.");
      return;
    }
    downloadSet(setId);
    toast.info(`Downloading ${item.set.title} — osu! will open the .osz and select ${item.difficulty.version}.`);
  };

  const downloadSong = (item: FarmRecommendation) => {
    // Pass the recommended difficulty so multi-song packs save the exact song
    // that difficulty uses (and name the file after it).
    void window.electron.downloadSong(
      item.set.setId,
      `${item.set.artist} - ${item.set.title}`,
      item.difficulty.id,
      item.difficulty.version,
    );
  };

  const pageButtons = useMemo(() => {
    const numbers = new Set<number>([1, pageCount]);
    for (let n = Math.max(2, pageNumber - 2); n <= Math.min(pageCount - 1, pageNumber + 2); n++) numbers.add(n);
    return Array.from(numbers).sort((a, b) => a - b);
  }, [pageNumber, pageCount]);

  const setRange = (field: keyof Ranges, bound: "min" | "max", value: string) => {
    setRanges((prev) => ({ ...prev, [field]: { ...prev[field], [bound]: value } }));
  };

  const generated = useMemo(() => {
    const index = farmIndexReady ? getFarmIndex() : null;
    if (!index) return farmIndexError ? "index unavailable" : "loading full library";
    const date = new Date(index.generatedAt);
    return Number.isNaN(date.getTime()) ? "bundled" : date.toLocaleDateString();
  }, [farmIndexError, farmIndexReady]);

  const typeLabel = farmTypes.length
    ? farmTypes
        .map((id) => FARM_TYPE_OPTIONS.find((option) => option.id === id)?.label)
        .filter(Boolean)
        .join(" + ")
    : "any type";
  const sourceLabel = mapSource === "owned" ? "Owned" : mapSource === "missing" ? "Not owned" : "All maps";
  const strictTypeCount = useMemo(() => {
    if (!farmTypes.length) return visibleRecommendations.length;
    const selected = farmTypes.filter((id) => FARM_TYPE_OPTIONS.some((o) => o.id === id)) as FarmTypeId[];
    return visibleRecommendations.filter((item) => selected.some((id) => matchesFarmType(item.set, id))).length;
  }, [farmTypes, visibleRecommendations]);

  const modPickerPortal = modPickerOpen
    ? createPortal(
        <div
          ref={modPickerRef}
          id="farm-card-mod-picker"
          data-testid="card-mod-picker"
          role="dialog"
          aria-label="Card mods"
          style={{ left: modPickerPos.left, top: modPickerPos.top }}
          className="fixed z-[9999] w-80 rounded-2xl border border-white/10 bg-[#10101c]/95 p-4 shadow-[0_20px_60px_rgba(0,0,0,.5)] backdrop-blur"
        >
          <p className="mb-1 font-mono text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">All card mods · {visibleMods.length} of {ALL_CARD_MODS.length} on cards</p>
          <p className="mb-3 font-mono text-[9px] text-slate-600">🔒 = always shown on every card</p>
          <div className="mb-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExtraMods([...EXTRA_CARD_MODS])}
              data-testid="card-mods-all"
              className="font-mono text-[9px] font-semibold text-slate-500 transition-colors hover:text-pink-300"
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setExtraMods([])}
              data-testid="card-mods-clear"
              className="font-mono text-[9px] font-semibold text-slate-500 transition-colors hover:text-[rgb(var(--accent-soft))]"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5" data-testid="card-mod-list">
            {ALL_CARD_MODS.map((mod) => {
              const locked = (LOCKED_CARD_MODS as readonly string[]).includes(mod);
              return (
                <button
                  key={mod}
                  type="button"
                  disabled={locked}
                  aria-disabled={locked}
                  aria-pressed={locked || extraMods.includes(mod)}
                  data-card-mod={mod}
                  data-locked={locked ? "true" : "false"}
                  onClick={() => toggleExtraMod(mod)}
                  title={locked ? "Always shown on cards" : `Toggle ${mod} on cards`}
                  className={`rounded-lg border px-2 py-1 font-mono text-[10px] ${
                    locked
                      ? "cursor-not-allowed border-pink-500/40 bg-pink-500/15 text-pink-200"
                      : chipStyle(extraMods.includes(mod))
                  }`}
                >
                  {locked ? `🔒 ${mod}` : mod}
                </button>
              );
            })}
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="space-y-5">
      <header className="relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-500))]/20 bg-[radial-gradient(circle_at_top_left,rgb(var(--accent-500)/.15),transparent_42%),radial-gradient(circle_at_bottom_right,rgb(var(--accent-500)/.10),transparent_45%)] px-6 py-6 shadow-[0_18px_60px_rgba(0,0,0,.3)]">
        <div className="absolute -right-12 -top-20 h-56 w-56 rounded-full bg-[rgb(var(--accent-500))]/10 blur-3xl" />
        <div className="absolute -bottom-24 left-1/4 h-52 w-52 rounded-full bg-purple-400/10 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-[rgb(var(--accent-500))] shadow-[0_0_10px_rgb(var(--accent-500)/.8)]" />
              <p className="font-mono text-[10px] uppercase tracking-[0.32em] text-pink-200/70">Random farm · pick a type and go</p>
            </div>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white drop-shadow-[0_0_18px_rgb(var(--accent-500)/.18)]">🌾 Farm Finder</h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
              Choose the type you feel like playing and get a fresh random batch from the farm index — including maps you don&apos;t own yet.
            </p>            {isLazer && (
              <p className="mt-1 rounded-lg border border-cyan-400/30 bg-cyan-500/[0.08] px-3 py-1.5 text-[10px] font-semibold text-cyan-300">
                PP in Farm Finder uses the stable-style farm index. osu!lazer has its own PP system - treat these PP numbers as stable-only references until a lazer PP source is added.
              </p>
            )}
          </div>
          <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
            <div className="rounded-2xl border border-[rgb(var(--accent-500))]/15 bg-black/30 px-4 py-3 text-right shadow-[inset_0_1px_0_rgba(255,255,255,.05)] backdrop-blur">
              <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">Farm index</p>
              <p className="font-mono text-lg font-black text-pink-100">
                {farmIndexReady
                  ? (getFarmIndex()?.count.toLocaleString() ?? "0")
                  : farmIndexError ? "—" : "Loading"} maps
              </p>
              <p className="font-mono text-[10px] text-slate-500">built {generated}</p>
            </div>
          </div>
        </div>
      </header>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className={`${sectionClass} xl:col-span-2`}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className={labelClass}>1 · Target</p>
              <h2 className="text-sm font-bold text-white">What kind of PP do you want?</h2>
            </div>
            <button
              type="button"
              onClick={resetAll}
              className={softButtonClass}
            >
              Reset
            </button>
          </div>


          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block rounded-2xl border border-white/5 bg-black/20 p-3 transition focus-within:border-[rgb(var(--accent-500))]/30 focus-within:bg-[rgb(var(--accent-500))]/[0.04]">
              <span className={labelClass}>PP MIN</span>
              <div className="flex items-end gap-2">
                <input
                  type="number"
                  min="0"
                  value={farmPp}
                  onChange={(e) => setFarmPp(e.target.value)}
                  placeholder="100"
                  className={inputClass}
                />
                {farmPp !== "" && (
                  <button
                    type="button"
                    onClick={() => setFarmPp("")}
                    aria-label="Clear PP min"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/16 text-[13px] text-white/70 transition-all hover:bg-white/12 active:scale-95"
                  >
                    ✕
                  </button>
                )}
              </div>
            </label>
            <label className="block rounded-2xl border border-white/5 bg-black/20 p-3 transition focus-within:border-[rgb(var(--accent-500))]/30 focus-within:bg-[rgb(var(--accent-500))]/[0.04]">
              <span className={labelClass}>PP MAX</span>
              <div className="flex items-end gap-2">
                <input
                  type="number"
                  min="0"
                  value={farmPpMax}
                  onChange={(e) => setFarmPpMax(e.target.value)}
                  placeholder="300"
                  className={inputClass}
                />
                {farmPpMax !== "" && (
                  <button
                    type="button"
                    onClick={() => setFarmPpMax("")}
                    aria-label="Clear PP max"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/16 text-[13px] text-white/70 transition-all hover:bg-white/12 active:scale-95"
                  >
                    ✕
                  </button>
                )}
              </div>
            </label>
            <div className="rounded-2xl border border-white/5 bg-black/20 p-3 transition focus-within:border-[rgb(var(--accent-500))]/30 focus-within:bg-[rgb(var(--accent-500))]/[0.04]">
              <label className="block">
                <span className={labelClass}>ACCURACY % (PP)</span>
                <input
                  type="number"
                  min="50"
                  max="100"
                  step="0.5"
                  value={farmAccuracy}
                  onChange={(e) => { const v = e.target.value; if (v === "") { setFarmAccuracy(100); return; } const n = Number(v); if (Number.isFinite(n)) setFarmAccuracy(n); }} onBlur={() => setFarmAccuracy((prev) => Math.min(100, Math.max(50, Number.isFinite(prev) ? prev : 100)))}
                  className={inputClass}
                />
              </label>
              <label className={`mt-2.5 inline-flex select-none items-center gap-2.5 ${farmAccuracy === 100 ? "cursor-not-allowed opacity-45" : "cursor-pointer group"}`}>
                <span className="relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                  <input
                    type="checkbox"
                    checked={farmPpUsesAccuracy}
                    disabled={farmAccuracy === 100}
                    onChange={(e) => setFarmPpUsesAccuracy(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span className="h-[18px] w-[18px] rounded-[6px] border border-white/15 bg-white/[0.04] shadow-[inset_0_1px_0_rgba(255,255,255,.06)] transition-all duration-150 peer-checked:border-[rgb(var(--accent-500))]/60 peer-checked:bg-[rgb(var(--accent-500))]/20 peer-checked:shadow-[0_0_0_3px_rgb(var(--accent-500)/.08)] peer-focus-visible:ring-2 peer-focus-visible:ring-[rgb(var(--accent-500))]/40 peer-focus-visible:ring-offset-0 group-hover:border-[rgb(var(--accent-500))]/40" />
                  <svg viewBox="0 0 12 12" className="pointer-events-none absolute h-2.5 w-2.5 text-pink-200 opacity-0 scale-75 transition-all duration-150 peer-checked:opacity-100 peer-checked:scale-100" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2.2 6.2 4.8 8.7 9.8 3.4" />
                  </svg>
                </span>
                <span className="text-[10px] leading-tight text-slate-300 transition-colors group-hover:text-slate-100">Match PP range at this accuracy</span>
              </label>
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-white/5 bg-black/20 p-3">
            <p className={labelClass}>Mods</p>
            <div className="flex flex-wrap gap-1.5">
              {FARM_MODS.map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setFarmMod(mod)}
                  className={`rounded-xl border px-3 py-2 font-mono text-[11px] font-bold tracking-wide transition ${chipStyle(farmMod === mod)}`}
                >
                  {mod}
                </button>
              ))}
            </div>
          </div>

        </section>

        <section className={sectionClass}>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className={labelClass}>2 · Playstyle</p>
              <h2 className="text-sm font-bold text-white">Which type of maps?</h2>
            </div>
            {farmTypes.length > 0 && (
              <button
                type="button"
                onClick={() => setFarmTypes([])}
                className="rounded-lg px-2 py-1 font-mono text-[10px] font-semibold text-pink-300 transition hover:bg-[rgb(var(--accent-500))]/10 hover:text-pink-200"
              >
                Clear
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/5 bg-black/20 p-3 sm:grid-cols-3">
            {FARM_TYPE_OPTIONS.map((option) => {
              const active = farmTypes.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  data-farm-type={option.id}
                  onClick={() => toggleType(option.id)}
                  className={`min-w-0 rounded-xl border px-2.5 py-2 text-left transition ${chipStyle(active)}`}
                >
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-white">
                    <span className="text-sm leading-none">{option.emoji}</span>
                    <span className="truncate">{option.label}</span>
                  </span>
                  <span className="mt-1 block truncate font-mono text-[9px] opacity-70">{option.note}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2 font-mono text-[10px] leading-relaxed text-slate-500">
            Stream / Jump / Speed use real osu!Collector lists. Popular maps = top 10% by plays + favourites. Picks are shuffled inside every category.
          </p>
        </section>
      </div>

      <section className={sectionClass}>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className={labelClass}>3 · Map source</p>
            <h2 className="text-sm font-bold text-white">Play what you own, or find maps you don&apos;t have?</h2>
          </div>
          <p className="font-mono text-[10px] text-slate-500">
            {sourceCounts.all.toLocaleString()} eligible · {sourceCounts.owned.toLocaleString()} owned · {sourceCounts.missing.toLocaleString()} to discover
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3" data-testid="farm-map-source">
          {([
            { id: "all", label: "All maps", emoji: "🌍", hint: "Mix of both" },
            { id: "owned", label: "Owned", emoji: "📦", hint: "Ready to play now" },
            { id: "missing", label: "Not owned", emoji: "✨", hint: "Download & play" },
          ] as const).map((source) => {
            const active = mapSource === source.id;
            return (
              <button
                key={source.id}
                type="button"
                aria-pressed={active}
                data-source={source.id}
                onClick={() => setMapSource(source.id)}
                className={`min-w-0 rounded-2xl border px-4 py-3 text-left transition ${chipStyle(active)}`}
              >
                <span className="flex items-center gap-2 text-sm font-bold text-white">
                  <span className="text-lg leading-none">{source.emoji}</span>{source.label}
                </span>
                <span className="mt-1 block truncate font-mono text-[10px] opacity-70">{source.hint}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 font-mono text-[10px] leading-relaxed text-slate-500">
          Not owned shows only maps missing from your osu! Songs folder. Press Get &amp; play to download it and open the exact difficulty in osu!.
        </p>
      </section>

      <section className={sectionClass}>
        <button
          type="button"
          onClick={() => setShowAdvanced((value) => !value)}
          className="flex w-full items-center justify-between rounded-2xl border border-white/5 bg-black/20 px-4 py-3 text-left transition hover:border-white/15 hover:bg-white/[0.04]"
        >
          <div>
            <p className={labelClass}>4 · Fine tune</p>
            <h2 className="text-sm font-bold text-white">AR / BPM / Stars</h2>
          </div>
          <span className="rounded-lg border border-[rgb(var(--accent-500))]/25 bg-[rgb(var(--accent-500))]/10 px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-wider text-pink-200">
            {showAdvanced ? "HIDE ADVANCED" : "SHOW ADVANCED"}
          </span>
        </button>

        {showAdvanced && (
          <div className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {(["Ar", "Bpm", "Stars", "Length"] as const).map((field) => (
                <div key={field} className="rounded-2xl border border-white/5 bg-black/20 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.03)]">
                  <p className={labelClass}>{field === "Ar" ? "AR" : field === "Bpm" ? "BPM" : field === "Stars" ? "Stars" : "Length (sec)"}</p>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={field === "Ar" ? 11 : field === "Stars" ? 15 : field === "Length" ? 9999 : 999}
                      step={field === "Stars" ? 0.1 : 1}
                      inputMode="decimal"
                      value={(ranges as any)[field]?.min ?? ""}
                      onChange={(e) => setRange(field, "min", e.target.value)}
                      placeholder="min"
                      aria-label={`${field} min`}
                      className={inputClass}
                    />
                    <span className="font-mono text-xs text-slate-600">?</span>
                    <input
                      type="number"
                      min={0}
                      max={field === "Ar" ? 11 : field === "Stars" ? 15 : field === "Length" ? 9999 : 999}
                      step={field === "Stars" ? 0.1 : 1}
                      inputMode="decimal"
                      value={(ranges as any)[field]?.max ?? ""}
                      onChange={(e) => setRange(field, "max", e.target.value)}
                      placeholder="max"
                      aria-label={`${field} max`}
                      className={inputClass}
                    />
                  </div>
                </div>
              ))}
            </div>

          </div>
        )}
      </section>

      {hiddenCount > 0 && (
        <section className="overflow-hidden rounded-2xl border border-[rgb(var(--accent-500))]/20 bg-black/20 shadow-[0_12px_36px_rgba(0,0,0,.2)]">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
            <button
              type="button"
              onClick={() => setHiddenManagerOpen((open) => !open)}
              aria-expanded={hiddenManagerOpen}
              aria-controls="farm-hidden-map-list"
              className="flex min-w-0 items-center gap-2 text-left"
            >
              <span className="text-sm font-bold text-white">Hidden maps</span>
              <span className="rounded-full border border-[rgb(var(--accent-500))]/25 bg-[rgb(var(--accent-500))]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[rgb(var(--accent-soft))]">
                {hiddenCount}
              </span>
              <span className="text-[11px] text-slate-400">{hiddenManagerOpen ? "Hide list" : "Manage hidden maps"}</span>
            </button>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={showHidden}
                  onChange={(e) => setShowHidden(e.target.checked)}
                  className="h-4 w-4 rounded border-white/20 bg-white/5 accent-[rgb(var(--accent-500))]"
                />
                Show in results
              </label>
              <button
                type="button"
                onClick={() => setHiddenSetIds([])}
                className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[10px] font-semibold text-slate-300 transition hover:border-[rgb(var(--accent-500)/0.35)] hover:text-white"
              >
                Unhide all
              </button>
            </div>
          </div>
          {hiddenManagerOpen && (
            <div id="farm-hidden-map-list" className="border-t border-white/[0.06] bg-black/[0.12] p-3">
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {Array.from(hiddenSetIdSet).map((setId) => {
                  const item = hiddenItemBySetId.get(setId);
                  return (
                    <div key={`hidden-${setId}`} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-semibold text-slate-200">
                          {item ? `${item.set.artist} - ${item.set.title}` : `Map set #${setId}`}
                        </p>
                        {item && (
                          <p className="truncate text-[10px] text-slate-500">
                            {item.difficulty.version} · mapper {item.set.creator}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setHiddenSetIds((prev) => prev.filter((id) => id !== setId))}
                        className="shrink-0 rounded-lg border border-[rgb(var(--accent-500)/0.25)] bg-[rgb(var(--accent-500)/0.08)] px-2.5 py-1.5 text-[10px] font-semibold text-[rgb(var(--accent-soft))] transition hover:bg-[rgb(var(--accent-500)/0.14)]"
                      >
                        Unhide
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      <div ref={resultsRef} className="scroll-mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
          <div className="min-w-0">
            <h2 className="text-lg font-black tracking-tight text-white">{similarTarget ? "Similar gameplay maps" : "Random map picks"}</h2>
            <p className="truncate font-mono text-[10px] text-slate-500">
              {similarTarget
                ? `Similar to ${similarTarget.set.artist} - ${similarTarget.set.title} [${similarTarget.difficulty.version}] • ${visibleRecommendations.length.toLocaleString()} matches • ${safeFarmMod} • page ${pageNumber} of ${pageCount}`
                : `${visibleRecommendations.length.toLocaleString()} random picks • ${typeLabel} • ${sourceLabel} • page ${pageNumber} of ${pageCount} • ${PAGE_SIZE} cards`}
            </p>
            {similarTarget && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-[rgb(var(--accent-500))]/30 bg-[rgb(var(--accent-500))]/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-pink-100">
                  Matching gameplay: stars / AR / BPM / length / PP ({safeFarmMod})
                </span>
                <button
                  type="button"
                  onClick={() => setSimilarTarget(null)}
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] font-semibold text-slate-200 hover:border-[rgb(var(--accent-500))]/40 hover:text-white"
                >
                  Clear similar
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`${farmHeaderControlClass} !px-2 text-slate-300`}>
              <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">SORT</span>
              <select
                value={farmSort}
                onChange={(e) => setFarmSort(e.target.value as FarmSort)}
                style={{ colorScheme: "dark" }}
                className="!h-9 !w-auto !min-w-[220px] !shrink-0 !rounded-lg !border !border-white/10 !bg-black/40 !px-3 !py-0 !font-mono !text-[12px] !font-bold !leading-9 !text-white focus:!border-[rgb(var(--accent-500))]/40 focus:!ring-2 focus:!ring-[rgb(var(--accent-500))]/10"
              >
                <option value="random">🎲 Random (recommended)</option>
                <option value="pp">Highest PP</option>
                <option value="ppPerMin">PP / minute</option>
                <option value="newest">Newest ranked</option>
              </select>
            </label>
            <button
              type="button"
              onClick={shuffle}
              data-testid="shuffle-farms"
              className={`${farmHeaderControlClass} !text-purple-200`}
            >
              🎲 Shuffle
            </button>
            <div className="relative">
              <button
                ref={modPickerButtonRef}
                type="button"
                onClick={() => setModPickerOpen((value) => !value)}
                aria-haspopup="dialog"
                aria-expanded={modPickerOpen}
                aria-controls="farm-card-mod-picker"
                data-testid="card-mods-button"
                className={farmHeaderControlClass}
              >
                ⚙️ Card mods ({visibleMods.length})
              </button>
              {modPickerPortal}
            </div>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-white/5 bg-black/20 p-1.5">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((n) => Math.max(1, n - 1))}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-300 transition hover:border-[rgb(var(--accent-500))]/35 hover:text-white disabled:opacity-40"
            >
              ‹ Prev
            </button>
            {pageButtons.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPageNumber(n)}
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-bold ${chipStyle(pageNumber === n)}`}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              disabled={pageNumber >= pageCount}
              onClick={() => setPageNumber((n) => Math.min(pageCount, n + 1))}
              className="rounded-lg border border-white/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-300 transition hover:border-[rgb(var(--accent-500))]/35 hover:text-white disabled:opacity-40"
            >
              Next ›
            </button>
          </div>
        </div>

        {farmTypes.length > 0 && strictTypeCount < visibleRecommendations.length && (
          <div className="mb-4 rounded-xl border border-[rgb(var(--accent-500))]/20 bg-[rgb(var(--accent-500))]/[0.06] px-4 py-2.5 text-xs text-pink-100/90">
            Showing <span className="font-semibold text-pink-200">{strictTypeCount}</span> strict {typeLabel.toLowerCase()} matches first, then <span className="font-semibold text-white">{visibleRecommendations.length - strictTypeCount}</span> more maps that match your other filters so you have more pages to browse.
          </div>
        )}
        {!farmIndexReady && !farmIndexError ? (
          <section data-farm-skeleton-section aria-busy="true" className="space-y-4">
            <div role="status" className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
              <span aria-hidden="true" className="h-2 w-2 animate-pulse rounded-full bg-[rgb(var(--accent-500))] shadow-[0_0_10px_rgb(var(--accent-500)/.8)]" />
              Loading the full farm library…
            </div>
            <div data-farm-results-grid className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: SKELETON_CARDS }).map((_, i) => (
                <div
                  key={i}
                  data-farm-skeleton
                  data-farm-card
                  data-beatmap-card
                  aria-hidden="true"
                  className="min-h-[531px] animate-pulse overflow-hidden rounded-2xl border border-white/[0.06] bg-[#0e0e18]/90 shadow-[0_14px_44px_rgba(0,0,0,.35)] ring-1 ring-inset ring-white/[0.025]"
                >
                  <div data-farm-cover className="relative h-36 overflow-hidden bg-white/[0.035]">
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0e0e18]/70 to-transparent" />
                    <div className="absolute left-3 top-3 h-5 w-20 rounded-full bg-white/[0.06]" />
                    <div className="absolute right-3 top-3 h-5 w-24 rounded-full bg-white/[0.07]" />
                    <div className="absolute bottom-3 left-3.5 right-24">
                      <div className="h-4 w-3/4 rounded bg-white/[0.08]" />
                      <div className="mt-2 h-3 w-1/2 rounded bg-white/[0.05]" />
                    </div>
                    <div className="absolute bottom-3 right-3.5 h-12 w-16 rounded-xl bg-white/[0.07]" />
                  </div>
                  <div className="flex flex-col gap-2.5 p-3.5">
                    <div className="flex gap-1.5">
                      <div className="h-6 w-20 rounded-lg bg-white/[0.05]" />
                      <div className="h-6 w-24 rounded-lg bg-white/[0.04]" />
                      <div className="ml-auto h-4 w-12 rounded bg-white/[0.03]" />
                    </div>
                    <div className="h-5 w-4/5 rounded-full bg-white/[0.04]" />
                    <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-white/[0.025] p-2.5">
                      {Array.from({ length: 4 }).map((__, j) => (
                        <div key={j} className="space-y-1">
                          <div className="h-2 w-6 rounded bg-white/[0.05]" />
                          <div className="h-4 w-full rounded bg-white/[0.07]" />
                        </div>
                      ))}
                    </div>
                    <div className="h-12 rounded-xl bg-white/[0.03]" />
                    <div className="mt-auto flex gap-1.5 pt-2">
                      <div className="h-8 flex-1 rounded-xl bg-white/[0.07]" />
                      <div className="h-8 w-12 rounded-xl bg-white/[0.04]" />
                      <div className="h-8 w-12 rounded-xl bg-white/[0.04]" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : pageItems.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-white/10 bg-gradient-to-b from-white/[0.03] to-transparent px-6 py-16 text-center shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
            <p className="text-lg font-bold text-white">No maps match yet</p>
            <p className="mt-1 text-sm text-slate-400">Widen the PP range, clear a playstyle, switch map source, or reset the filters.</p>
          </div>
        ) : (
          <div data-farm-results-grid className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {pageItems.map((item) => {
              const cardMod = cardMods[item.set.setId] || farmMod;
              const accuracyKey = `${item.difficulty.id}:${cardMod}:${farmAccuracy}`;
              const accMult = ppAccuracyMultiplier(farmAccuracy);
              // item.pp is now raw 100% PP; apply accuracy once for the acc line.
              const basePp100 = (cardMod !== farmMod && accuracyPp[`${item.difficulty.id}:${cardMod}:100`] !== undefined)
                ? (accuracyPp[`${item.difficulty.id}:${cardMod}:100`] as number)
                : item.pp;
              const shownPp = accuracyPp[accuracyKey] ?? Math.round(basePp100 * accMult * 10) / 10;
              const stats = adjustedStats(item.difficulty, cardMod);
              const ppPerMin = shownPp / Math.max(1, stats.length / 60);
              const tags = allTagsForSet(item.set);
              const owned = ownedIds.has(item.set.setId);
              const isDownloading = downloading.has(item.set.setId);
              const isOpening = openingIds.has(item.set.setId);

              return (
                <article
                  key={item.set.setId}
                  data-set-id={item.set.setId}
                  data-farm-card
                  data-farm-pp={shownPp}
                  data-farm-owned={owned ? "true" : "false"}
                  data-farm-downloading={isDownloading ? "true" : "false"}
                  data-farm-opening={isOpening ? "true" : "false"}
                  data-farm-source={mapSource}
                  data-farm-reasons={item.reasons.join("|")}
                  data-beatmap-card
                  className={cardClass}
                >
                  <div className="pointer-events-none absolute inset-x-8 -top-20 h-28 rounded-full bg-[rgb(var(--accent-500))]/10 opacity-0 blur-3xl transition-opacity duration-300 group-hover:opacity-100" />
                  <div data-farm-cover className="relative h-36 shrink-0 overflow-hidden">
                    <img
                      src={coverUrl(item.set.setId)}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover opacity-60 transition duration-700 group-hover:scale-[1.06] group-hover:opacity-85"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0e0e18] via-[#0e0e18]/60 to-[#0e0e18]/10" />
                    <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgb(var(--accent-500))]/50 to-transparent" />
                    <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-slate-200 backdrop-blur-md">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[rgb(var(--accent-500))] shadow-[0_0_8px_rgb(var(--accent-500)/.8)]" />
                      Random
                    </div>
                    <div className={`absolute right-3 top-3 flex items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.14em] backdrop-blur-md ${
                      isDownloading || isOpening
                        ? "border-cyan-300/35 bg-[rgb(var(--accent-500))]/10 text-cyan-100"
                        : owned
                          ? "border-emerald-300/35 bg-emerald-400/10 text-emerald-100"
                          : "border-[rgb(var(--accent-500))]/35 bg-[rgb(var(--accent-500))]/10 text-pink-100"
                    }`}>
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${isDownloading || isOpening ? "animate-pulse bg-cyan-300" : owned ? "bg-emerald-300" : "bg-[rgb(var(--accent-500))]"}`} />
                      {isDownloading ? "DOWNLOADING" : isOpening ? "OPENING OSU!" : owned ? "OWNED" : "NOT OWNED"}
                    </div>
                    <FarmSongButton item={item} />
                    <div className="absolute bottom-3 left-14 right-3.5 flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-bold leading-snug tracking-tight text-white drop-shadow-[0_2px_8px_rgba(0,0,0,.65)]">{item.set.title}</p>
                        <p className="mt-0.5 truncate text-[11px] leading-snug text-slate-300/90">{item.set.artist} · {item.set.creator}</p>
                      </div>
                      <div className="relative min-w-[68px] shrink-0 overflow-hidden rounded-xl border border-[rgb(var(--accent-500))]/25 bg-black/50 px-3 py-2 text-right shadow-[0_8px_22px_rgba(0,0,0,.4)] backdrop-blur-md">
                        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgb(var(--accent-500))]/50 to-transparent" />
                        <div className="flex items-center justify-end gap-1.5">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[rgb(var(--accent-500))] shadow-[0_0_8px_rgb(var(--accent-500)/.8)]" />
                          <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-pink-200/70">PP</p>
                        </div>
                        <p className="mt-1 font-mono text-[24px] font-bold leading-none tracking-tight text-pink-100 tabular-nums">{Math.round(basePp100)}</p>
                        {farmAccuracy !== 100 && <p className="font-mono text-[11px] font-semibold text-cyan-100/80">{farmAccuracy}%: {Math.round(shownPp)}pp</p>}
                        <div aria-hidden="true" className="mx-auto mt-1.5 h-0.5 w-10 rounded-full bg-gradient-to-r from-[rgb(var(--accent-500))] to-[rgb(var(--accent-500))]" />
                      </div>
                    </div>
                  </div>

                  <div className="relative flex min-h-0 flex-1 flex-col gap-2.5 p-3.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold ${starClass(stats.stars)}`} title={stats.isEstimated ? "Star rating is the base difficulty rating; exact per-mod star rating is not in the bundled Farm Finder index." : "Base difficulty star rating"}>★ {stats.stars.toFixed(2)}{stats.isEstimated ? " base" : ""}</span>
                      <span className="max-w-[9.5rem] truncate rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[11px] text-slate-300" title={item.difficulty.version}>{item.difficulty.version}</span>
                      <span className="ml-auto font-mono text-[10px] uppercase tracking-wide text-slate-500">{item.set.approved}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5" data-farm-reasons-row>
                      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400">Why this map</span>
                      {item.reasons.map((reason) => (
                        <span key={reason} className="rounded-full border border-[rgb(var(--accent-500))]/20 bg-[rgb(var(--accent-500))]/[0.07] px-2 py-0.5 font-mono text-[10px] font-medium text-pink-100/90">{reason}</span>
                      ))}
                    </div>

                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="rounded-md border border-white/[0.07] bg-white/[0.02] px-1.5 py-0.5 font-mono text-[9px] font-medium text-slate-400">{tag}</span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-white/[0.07] bg-black/25 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,.03)]">
                      <div className="min-w-0 space-y-0.5"><p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500">AR{stats.isEstimated ? " est" : ""}</p><p className="truncate text-[13px] font-semibold leading-none text-slate-200" title={stats.isEstimated ? "Approximate AR for selected mod" : "Base AR"}>{Number(stats.ar.toFixed(2)).toString()}</p></div>
                      <div className="min-w-0 space-y-0.5"><p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500">BPM{stats.isEstimated ? " est" : ""}</p><p className="truncate text-[13px] font-semibold leading-none text-slate-200" title={stats.isEstimated ? "Approximate BPM for selected mod" : "Base BPM"}>{Math.round(stats.bpm)}</p></div>
                      <div className="min-w-0 space-y-0.5"><p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500">LEN</p><p className="truncate text-[13px] font-semibold leading-none text-slate-200">{formatLength(stats.length)}</p></div>
                      <div className="min-w-0 space-y-0.5"><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">PP/MIN</p><p className="truncate text-[13px] font-bold leading-none text-pink-200">{Math.round(ppPerMin)}</p></div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400">Mod · live stats</p>
                        <span className="font-mono text-[10px] font-bold text-pink-200/80">{cardMod}</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {visibleMods.map((mod) => (
                          <button
                            key={mod}
                            type="button"
                            onClick={() => setCardMods((prev) => ({ ...prev, [item.set.setId]: mod }))}
                            aria-pressed={cardMod === mod}
                            className={`rounded-lg border px-1.5 py-1 font-mono text-[10px] font-semibold transition ${chipStyle(cardMod === mod)}`}
                            title={`Show PP and stats with ${mod}`}
                          >
                            {mod}
                          </button>
                        ))}
                      </div>
                    </div>

                    {!owned && (
                      <FarmVideoChoice
                        setId={item.set.setId}
                        hasVideo={videoAvailability[item.set.setId] === true}
                      />
                    )}

                    <div className="mt-auto flex gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={isDownloading || isOpening}
                        onClick={() => void (owned ? openInOsu(item) : downloadAndPlay(item))}
                        aria-label={owned ? `Open ${item.set.title} in osu!` : `Download and play ${item.set.title}`}
                        className="flex-1 rounded-xl border border-[rgb(var(--accent-500))]/35 bg-gradient-to-r from-[rgb(var(--accent-500))] via-[rgb(var(--accent-600))] to-[rgb(var(--accent-700))] py-2 text-[11px] font-bold text-[#1A1030] shadow-[0_6px_18px_rgb(var(--accent-500)/.16)] transition hover:-translate-y-0.5 hover:brightness-110 disabled:cursor-wait disabled:hover:translate-y-0 disabled:opacity-70"
                      >
                        {isDownloading ? "Downloading…" : isOpening ? "🎮 Opening osu!" : owned ? "🎮 Open in osu!" : "Download & play"}
                      </button>
                      <button
                        type="button"
                        onClick={() => { setSimilarTarget(item); setPageNumber(1); window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0); toast.info(`Finding similar gameplay to ${item.set.title}`); }}
                        className={`rounded-xl border px-2.5 py-2 font-mono text-[10px] font-semibold transition ${similarTarget?.set?.setId === item.set.setId && similarTarget?.difficulty?.id === item.difficulty.id ? "border-[rgb(var(--accent-500))]/50 bg-[rgb(var(--accent-500))]/15 text-pink-100" : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-[rgb(var(--accent-500))]/40 hover:bg-[rgb(var(--accent-500))]/[0.06] hover:text-white"}`}
                        title="Find maps with similar gameplay (stars, AR, BPM, length, PP feel)"
                      >
                        Similar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const hidden = hiddenSetIdSet.has(item.set.setId);
                          setHiddenSetIds((prev) => hidden ? prev.filter((id) => id !== item.set.setId) : (prev.includes(item.set.setId) ? prev : [...prev, item.set.setId]));
                          if (!hidden) setHiddenManagerOpen(true);
                          toast.info(hidden ? "Map unhidden." : "Map hidden. Use the Hidden maps section above the results to restore it.");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[10px] font-bold text-slate-300 transition hover:border-[rgb(var(--accent-500)/0.30)] hover:text-pink-100"
                        title={hiddenSetIdSet.has(item.set.setId) ? "Unhide this map" : "Hide this map from Farm Finder results"}
                      >
                        {hiddenSetIdSet.has(item.set.setId) ? "Unhide" : "Hide"}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadSet(item.set.setId)}
                        className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2 font-mono text-[10px] font-semibold text-slate-300 transition hover:border-cyan-300/40 hover:bg-cyan-300/[0.06] hover:text-white"
                      >
                        Map
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadSong(item)}
                        className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2 font-mono text-[10px] font-semibold text-slate-300 transition hover:border-cyan-300/40 hover:bg-cyan-300/[0.06] hover:text-white"
                      >
                        Song
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Shared app-wide mini player (bottom-right). */}
      <MiniPlayer />
    </div>
  );
};






