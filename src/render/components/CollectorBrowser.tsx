import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Slider from "rc-slider";
import "rc-slider/assets/index.css";
import SearchIcon from "@mui/icons-material/SearchRounded";
import LinkIcon from "@mui/icons-material/LinkRounded";
import DownloadIcon from "@mui/icons-material/DownloadRounded";
import MusicNoteIcon from "@mui/icons-material/MusicNoteRounded";
import ArrowBackIcon from "@mui/icons-material/ArrowBackRounded";
import RefreshIcon from "@mui/icons-material/RefreshRounded";
import StarIcon from "@mui/icons-material/StarRounded";
import { toast } from "react-toastify";
import { useVideoMode, useVideoModes, VideoModeCardControl, VideoModePicker } from "./VideoModePicker";
import { VideoMode } from "../../models/api";
import { useBeatmapSetVideos } from "../hooks/useBeatmapSetVideos";
import {
  IconFrame,
  SectionHeading,
  MiniStat,
  chipClass,
  largeChipClass,
  glassButtonClass,
  labelClass,
  pageHeaderGlow,
  pageHeaderTint,
} from "./util/ModernUI";

const Range: any = Slider.createSliderWithTooltip(Slider.Range);

type Category = { id: string; label: string; search: string };
type CollectionMeta = {
  id: string;
  name: string;
  description: string;
  uploader: string;
  beatmapCount: number;
  beatmapsetCount: number;
  favourites: number;
  createdAt?: number;
};
type SortMode = "relevance" | "popular" | "newest";
type GameModeFilter = "all" | "osu" | "taiko" | "mania" | "fruits";
type Beatmap = {
  id: number;
  setId: number;
  version: string;
  mode: string;
  stars: number;
  bpm: number;
  length: number;
  status: string;
  artist: string;
  title: string;
  creator: string;
  cover: string;
};

const coverMem = new Map<number, string>();

export const clearCollectorCoverMemory = () => coverMem.clear();

const CollectorVideoChoice: React.FC<{ setId: number; hasVideo: boolean }> = ({ setId, hasVideo }) => {
  const [mode, setMode] = useVideoMode(setId);
  return (
    <VideoModeCardControl
      hasVideo={hasVideo}
      value={mode}
      onChange={setMode}
      large
      className="w-full shrink-0 sm:w-auto"
    />
  );
};

const BeatmapCover: React.FC<{ src: string; setId: number }> = ({ src, setId }) => {
  const [cover, setCover] = useState(() => coverMem.get(setId) || src || "");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const cached = coverMem.get(setId);
    if (cached) {
      setCover(cached);
      setFailed(false);
    } else {
      if (src) {
        setCover(src);
        setFailed(false);
      }
      window.electron.getCollectorCover(setId).then((dataUrl) => {
        if (!alive) return;
        if (dataUrl) {
          coverMem.set(setId, dataUrl);
          setCover(dataUrl);
          setFailed(false);
        } else if (!src) {
          setFailed(true);
        }
      }).catch(() => {
        if (alive && !src) setFailed(true);
      });
    }
    return () => { alive = false; };
  }, [setId, src]);

  return (
    <div className="relative h-[72px] w-28 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-slate-900">
      {cover && !failed ? (
        <img
          src={cover}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => {
            const cached = coverMem.get(setId);
            if (cached && cover !== cached) setCover(cached);
            else setFailed(true);
          }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-white/[0.06] to-slate-900 text-white/60">
          <IconFrame size="sm" tone="neutral"><MusicNoteIcon /></IconFrame>
        </div>
      )}
      <div className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-white">
        {Number.isFinite(Number(setId)) ? `#${setId}` : ""}
      </div>
    </div>
  );
};

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

const mapMatchesFilters = (map: Beatmap, sr: [number, number], bpm: [number, number]) =>
  map.stars >= sr[0] && map.stars <= sr[1] && map.bpm >= bpm[0] && map.bpm <= bpm[1];

const MAPS_PER_PAGE = 12;

const sortOptions: { id: SortMode; label: string }[] = [
  { id: "relevance", label: "Relevance" },
  { id: "popular", label: "Popular" },
  { id: "newest", label: "Newest" },
];
const modeOptions: { id: GameModeFilter; label: string }[] = [
  { id: "all", label: "All modes" },
  { id: "osu", label: "osu!std" },
  { id: "taiko", label: "Taiko" },
  { id: "mania", label: "Mania" },
  { id: "fruits", label: "CTB" },
];

const neutralLinkClass =
  "inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-semibold text-slate-300 transition duration-200 hover:border-white/20 hover:bg-white/[0.06] hover:text-white";

const getPageNumbers = (currentPage: number, totalPages: number): Array<number | string> => {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const pages: Array<number | string> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push("start-ellipsis");
  for (let page = start; page <= end; page += 1) pages.push(page);
  if (end < totalPages - 1) pages.push("end-ellipsis");
  pages.push(totalPages);
  return pages;
};

export const CollectorBrowser = () => {
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeCategory, setActiveCategory] = useState("");
  const [collectionReload, setCollectionReload] = useState(0);
  const [collections, setCollections] = useState<CollectionMeta[]>([]);
  const [collectionSearch, setCollectionSearch] = useState("");
  const [collectionPage, setCollectionPage] = useState(1);
  const [sortMode, setSortMode] = useState<SortMode>("relevance");
  const [modeFilter, setModeFilter] = useState<GameModeFilter>("all");
  const [selected, setSelected] = useState<CollectionMeta | null>(null);
  const [beatmaps, setBeatmaps] = useState<Beatmap[]>([]);
  const [cursor, setCursor] = useState<string | number | null>(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [loadingBeatmaps, setLoadingBeatmaps] = useState(false);
  const [categoriesError, setCategoriesError] = useState("");
  const [collectionsError, setCollectionsError] = useState("");
  const [beatmapsError, setBeatmapsError] = useState("");
  const [actionError, setActionError] = useState("");
  const [input, setInput] = useState("");
  const [openingCollection, setOpeningCollection] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [creatingOsuCollection, setCreatingOsuCollection] = useState(false);
  const [customCollectionName, setCustomCollectionName] = useState("");
  const [sr, setSr] = useState<[number, number]>([0, 10]);
  const [bpm, setBpm] = useState<[number, number]>([0, 300]);
  const [mapPageNumber, setMapPageNumber] = useState(1);
  const [videoMode] = useVideoMode();
  const { modesForSets, setModesForSets } = useVideoModes();
  const [missingState, setMissingState] = useState<{ id: string; total: number; count: number | null; loading: boolean }>({
    id: "",
    total: 0,
    count: null,
    loading: false,
  });
  const beatmapRequest = useRef(0);
  const ownedSetIdsRef = useRef<Set<number>>(new Set());
  const missingCacheRef = useRef<Map<string, { total: number; count: number }>>(new Map());
  const missingRequestRef = useRef(0);

  const loadCategories = useCallback(async () => {
    setLoadingCategories(true);
    setCategoriesError("");
    try {
      const loaded = await window.electron.getCollectorCategories();
      if (!Array.isArray(loaded) || !loaded.length) {
        throw new Error("No Collector categories are available right now.");
      }
      setCategories(loaded);
      setActiveCategory((current) => loaded.some((category) => category.id === current) ? current : loaded[0].id);
    } catch (error) {
      setCategoriesError(getErrorMessage(error, "Could not load Collector categories."));
    } finally {
      setLoadingCategories(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    if (!activeCategory) return;
    let alive = true;
    beatmapRequest.current += 1;
    setLoadingBeatmaps(false);
    setLoadingCollections(true);
    setCollectionsError("");
    setCollections([]);
    setSelected(null);
    setBeatmaps([]);
    setHasMore(false);
    setCollectionPage(1);

    window.electron.getCollectorCategoryCollections(activeCategory, modeFilter)
      .then((loaded: CollectionMeta[]) => {
        if (alive) setCollections(Array.isArray(loaded) ? loaded : []);
      })
      .catch((error: unknown) => {
        if (alive) setCollectionsError(getErrorMessage(error, "Could not load collections."));
      })
      .finally(() => {
        if (alive) setLoadingCollections(false);
      });

    return () => { alive = false; };
  }, [activeCategory, collectionReload, modeFilter]);

  const loadBeatmaps = useCallback(async (
    collection: CollectionMeta,
    nextCursor: string | number = 0,
    append = false,
  ) => {
    const requestId = ++beatmapRequest.current;
    setLoadingBeatmaps(true);
    setBeatmapsError("");
    try {
      const result = await window.electron.getCollectorCollectionBeatmaps(collection.id, nextCursor, 50);
      if (requestId !== beatmapRequest.current) return;
      const page = Array.isArray(result.beatmaps) ? result.beatmaps : [];
      setBeatmaps((current) => append ? [...current, ...page] : page);
      setHasMore(Boolean(result.hasMore && result.nextPageCursor != null));
      setCursor(result.nextPageCursor ?? null);
    } catch (error) {
      if (requestId === beatmapRequest.current) {
        setBeatmapsError(getErrorMessage(error, "Could not load maps for this collection."));
      }
    } finally {
      if (requestId === beatmapRequest.current) setLoadingBeatmaps(false);
    }
  }, []);

  const loadMissingCount = useCallback(async (collection: CollectionMeta) => {
    const cached = missingCacheRef.current.get(collection.id);
    if (cached) {
      setMissingState({ id: collection.id, total: cached.total, count: cached.count, loading: false });
      return;
    }
    const requestId = ++missingRequestRef.current;
    setMissingState({ id: collection.id, total: 0, count: null, loading: true });
    try {
      let owned = ownedSetIdsRef.current;
      if (!owned.size) {
        const ids = await window.electron.getOwnedBeatmapIds();
        owned = new Set(ids);
        ownedSetIdsRef.current = owned;
      }
      const setIds = new Set<number>();
      let cursor: string | number = 0;
      for (let page = 0; page < 200; page += 1) {
        const result: { beatmaps?: any[]; hasMore?: boolean; nextPageCursor?: string | number | null } =
          await window.electron.getCollectorCollectionBeatmaps(collection.id, cursor, 100);
        if (requestId !== missingRequestRef.current) return;
        const rows = Array.isArray(result?.beatmaps) ? result.beatmaps : [];
        for (const row of rows) {
          const setId = Number(row.setId);
          if (Number.isFinite(setId) && setId > 0) setIds.add(setId);
        }
        if (!result?.hasMore || result?.nextPageCursor == null || !rows.length) break;
        cursor = result.nextPageCursor as string | number;
      }
      const total = setIds.size;
      const count = Array.from(setIds).filter((setId) => !owned.has(setId)).length;
      missingCacheRef.current.set(collection.id, { total, count });
      if (requestId === missingRequestRef.current) {
        setMissingState({ id: collection.id, total, count, loading: false });
      }
    } catch {
      if (requestId === missingRequestRef.current) {
        setMissingState({ id: collection.id, total: 0, count: null, loading: false });
      }
    }
  }, []);

  const selectCollection = useCallback((collection: CollectionMeta) => {
    setSelected(collection);
    setBeatmaps([]);
    setActionError("");
    setCursor(0);
    setHasMore(false);
    setSr([0, 10]);
    setBpm([0, 300]);
    setMapPageNumber(1);
    setCustomCollectionName(collection.name || "");
    void loadBeatmaps(collection);
    void loadMissingCount(collection);
  }, [loadBeatmaps, loadMissingCount]);

  const openMapInSearch = useCallback((map: Beatmap) => {
    try {
      window.sessionStorage.setItem("query-focus-set-id", String(map.setId));
      window.localStorage.setItem("home-search-text", JSON.stringify(map.title || ""));
      window.localStorage.setItem("home-search-status", JSON.stringify("any"));
      window.localStorage.setItem("home-search-mode", JSON.stringify("any"));
      window.localStorage.setItem("home-search-sort", JSON.stringify("title"));
      window.localStorage.setItem("home-search-genre", JSON.stringify("any"));
      window.localStorage.setItem("home-search-language", JSON.stringify("any"));
      window.localStorage.setItem("home-search-special", JSON.stringify("any"));
      window.localStorage.setItem("home-search-mapper", JSON.stringify(""));
      window.localStorage.setItem("home-search-ranges", JSON.stringify({
        Stars: { min: "", max: "" },
        Ar: { min: "", max: "" },
        Bpm: { min: "", max: "" },
        TotalLength: { min: "", max: "" },
      }));
      window.localStorage.setItem("home-search-pp-range", JSON.stringify({ min: "", max: "" }));
      window.localStorage.setItem("home-search-hide-owned", JSON.stringify(false));
    } catch {
      // Navigation still works when storage is unavailable.
    }
    navigate("/query");
  }, [navigate]);

  const filteredCollections = useMemo(() => {
    const query = collectionSearch.trim().toLowerCase();
    const filtered = !query ? collections : collections.filter((collection) =>
      [collection.name, collection.uploader, collection.description]
        .some((value) => value?.toLowerCase().includes(query)),
    );
    if (sortMode === "popular") {
      return [...filtered].sort((a, b) => b.favourites - a.favourites || b.beatmapsetCount - a.beatmapsetCount);
    }
    if (sortMode === "newest") {
      return [...filtered].sort((a, b) => (b.createdAt || Number(b.id)) - (a.createdAt || Number(a.id)));
    }
    return filtered;
  }, [collections, collectionSearch, sortMode]);
  const recommendedCollections = useMemo(() => {
    const pool = filteredCollections.length ? filteredCollections : collections;
    return [...pool]
      .sort((a, b) => b.favourites - a.favourites || (b.beatmapsetCount || b.beatmapCount) - (a.beatmapsetCount || a.beatmapCount))
      .slice(0, 3);
  }, [collections, filteredCollections]);
  const totalCollectionPages = Math.max(1, Math.ceil(filteredCollections.length / 12));
  const currentCollectionPage = Math.min(collectionPage, totalCollectionPages);
  const visibleCollections = useMemo(() => {
    const start = (currentCollectionPage - 1) * 12;
    return filteredCollections.slice(start, start + 12);
  }, [currentCollectionPage, filteredCollections]);
  const collectionPageNumbers = getPageNumbers(currentCollectionPage, totalCollectionPages);

  const filteredBeatmaps = useMemo(
    () => beatmaps.filter((map) => mapMatchesFilters(map, sr, bpm)),
    [beatmaps, sr, bpm],
  );
  const uniqueFilteredBeatmaps = useMemo(() => {
    const bestBySet = new Map<number, Beatmap>();
    for (const map of filteredBeatmaps) {
      if (map.setId <= 0) continue;
      const current = bestBySet.get(map.setId);
      if (!current || map.stars > current.stars) bestBySet.set(map.setId, map);
    }
    return Array.from(bestBySet.values());
  }, [filteredBeatmaps]);
  const filteredSetIds = useMemo(
    () => uniqueFilteredBeatmaps.map((map) => map.setId).filter((id) => id > 0),
    [uniqueFilteredBeatmaps],
  );
  const mapPageCount = Math.max(1, Math.ceil(uniqueFilteredBeatmaps.length / MAPS_PER_PAGE));
  const currentMapPage = Math.min(mapPageNumber, mapPageCount);
  const visibleMapRows = useMemo(() => {
    const start = (currentMapPage - 1) * MAPS_PER_PAGE;
    return uniqueFilteredBeatmaps.slice(start, start + MAPS_PER_PAGE);
  }, [currentMapPage, uniqueFilteredBeatmaps]);
  const videoAvailability = useBeatmapSetVideos(visibleMapRows.map((map) => map.setId));
  const missingInfo = missingState.id === selected?.id ? missingState : { id: selected?.id || "", total: 0, count: null, loading: false };

  useEffect(() => {
    setMapPageNumber(1);
  }, [selected?.id, sr[0], sr[1], bpm[0], bpm[1]]);

  const queueSetIds = useCallback(async (setIds: number[]) => {
    if (!setIds.length) throw new Error("No map sets are available to download.");
    const size = await window.electron.getCollectorSize(setIds);
    if (!size) toast.warning("The download size could not be estimated; the queue will still be created.");
    await window.electron.createDownload(setIds, size || 0, false, [], "", videoMode, modesForSets(setIds));
    toast.success(`Added ${setIds.length.toLocaleString()} map sets to Downloads.`);
    navigate("/downloads");
  }, [navigate, videoMode, modesForSets]);

  const downloadFullCollection = useCallback(async (collection: CollectionMeta, createOsuCollection = false) => {
    setImporting(collection.id);
    setCreatingOsuCollection(createOsuCollection);
    setActionError("");
    try {
      const result = await window.electron.importCollector(collection.id);
      if (createOsuCollection && result.capped) {
        throw new Error("This collection is too large to import completely. Use Download full to queue the maps without creating a partial osu! collection.");
      }
      if (createOsuCollection && result.missingChecksumCount > 0) {
        throw new Error(`${result.missingChecksumCount.toLocaleString()} beatmaps are missing valid checksums, so a complete osu! collection cannot be created. Use Download full to queue the maps.`);
      }
      if (createOsuCollection && !result.hashes.length) {
        throw new Error("No beatmap checksums were returned, so the osu! collection could not be created.");
      }
      if (!result.totalSize) {
        toast.warning("The download size could not be estimated; the queue will still be created.");
      }
      const newCollectionName = createOsuCollection
        ? (customCollectionName.trim() || result.name || collection.name)
        : "";
      await window.electron.createDownload(
        result.setIds,
        result.totalSize || 0,
        false,
        createOsuCollection ? result.hashes : [],
        newCollectionName,
        videoMode,
        modesForSets(result.setIds),
      );
      if (result.capped) {
        toast.warning("This collection is very large; only the first 200 pages were added.");
      }
      toast.success(createOsuCollection
        ? `Created "${newCollectionName}" in osu! and added ${result.count.toLocaleString()} map sets to Downloads.`
        : `Added ${result.count.toLocaleString()} map sets to Downloads.`);
      navigate("/downloads");
    } catch (error) {
      const message = getErrorMessage(error, "Could not add this collection to Downloads.");
      setActionError(message);
      toast.error(message);
    } finally {
      setImporting(null);
      setCreatingOsuCollection(false);
    }
  }, [customCollectionName, navigate, videoMode, modesForSets]);

  const downloadFilteredCollection = useCallback(async () => {
    if (!selected) return;
    setImporting("filtered");
    setActionError("");
    try {
      const setIds = new Set<number>();
      let nextCursor: string | number = 0;
      let more = true;
      let pages = 0;
      while (more && pages < 200) {
        const result: { beatmaps?: Beatmap[]; hasMore?: boolean; nextPageCursor?: string | number | null } =
          await window.electron.getCollectorCollectionBeatmaps(selected.id, nextCursor, 100);
        for (const map of (Array.isArray(result.beatmaps) ? result.beatmaps : []) as Beatmap[]) {
          if (mapMatchesFilters(map, sr, bpm) && map.setId > 0) setIds.add(map.setId);
        }
        more = Boolean(result.hasMore && result.nextPageCursor != null);
        if (result.nextPageCursor != null) nextCursor = result.nextPageCursor;
        pages += 1;
      }
      if (!setIds.size) throw new Error("No map sets match the selected star rating and BPM filters.");
      if (more) toast.warning("The filter search reached 200 pages; some collection maps may not be included.");
      await queueSetIds(Array.from(setIds));
    } catch (error) {
      const message = getErrorMessage(error, "Could not download the filtered collection.");
      setActionError(message);
      toast.error(message);
    } finally {
      setImporting(null);
    }
  }, [bpm, queueSetIds, selected, sr]);

  const openCollection = useCallback(async () => {
    const value = input.trim();
    if (!value) return;
    setOpeningCollection(true);
    setActionError("");
    try {
      const collection = await window.electron.resolveCollector(value);
      if (!collection?.id) throw new Error("That Collector collection could not be found.");
      setInput("");
      selectCollection(collection);
    } catch (error) {
      const message = getErrorMessage(error, "Could not open this Collector collection.");
      setActionError(message);
      toast.error(message);
    } finally {
      setOpeningCollection(false);
    }
  }, [input, selectCollection]);

  return (
    <div className="flex flex-col gap-5">
      <header className={`glass-panel relative overflow-hidden rounded-3xl border-white/[0.1] p-6 ${pageHeaderTint} sm:p-8`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-7 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <IconFrame size="lg"><MusicNoteIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>osu!Collector browser</p>
              <h1 className="mt-1 text-3xl font-black tracking-tight text-white sm:text-4xl">Collector</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">Browse community playstyle collections, fine-tune the maps you want, and queue them in one click.</p>
            </div>
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3 xl:w-auto xl:min-w-[440px]">
            <MiniStat label="Categories" value={categories.length} />
            <MiniStat label="Collections" value={filteredCollections.length.toLocaleString()} />
            <MiniStat label="Maps loaded" value={selected ? beatmaps.length.toLocaleString() : "—"} />
          </div>
        </div>
        <div className="relative mt-6 flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="h-px w-6 bg-[rgba(244,114,182,0.65)]" />
            <p className="text-xs text-slate-400">Pick a playstyle below or paste a Collector link to open a specific collection.</p>
          </div>
          <Link to="/downloads" className={glassButtonClass}>
            <IconFrame size="sm"><ArrowBackIcon /></IconFrame>
            Downloads
          </Link>
        </div>
      </header>

      <section className="glass-panel rounded-3xl border-white/[0.08] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IconFrame tone="neutral"><LinkIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>Discover</p>
              <h2 className="mt-1 text-xl font-bold text-white">Browse by playstyle</h2>
              <p className="mt-1 text-xs leading-5 text-slate-400">Choose a playstyle, sort the results, filter by game mode, or start from a recommendation.</p>
            </div>
          </div>
          <button type="button" onClick={() => void loadCategories()} disabled={loadingCategories} className="btn-icon" title="Refresh categories" aria-label="Refresh categories">
            <IconFrame size="sm" tone="neutral"><RefreshIcon className={loadingCategories ? "animate-spin" : ""} /></IconFrame>
          </button>
        </div>
        <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            {loadingCategories ? (
              <div className="rounded-2xl border border-white/[0.07] bg-black/20 p-4 text-sm text-slate-400 animate-pulse">Loading categories…</div>
            ) : categoriesError ? (
              <div role="alert" className="rounded-xl border border-red-400/20 bg-red-500/[0.06] p-3 text-sm text-red-200">
                <div>{categoriesError}</div>
                <button type="button" onClick={() => void loadCategories()} className="mt-2 text-xs font-semibold text-[rgb(var(--accent-soft))] hover:text-white">Try again</button>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconFrame size="sm" tone="neutral"><MusicNoteIcon /></IconFrame>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Playstyles</p>
                  </div>
                  <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">01</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {categories.map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      aria-pressed={activeCategory === category.id}
                      onClick={() => setActiveCategory(category.id)}
                      className={largeChipClass(activeCategory === category.id)}
                    >
                      {category.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconFrame size="sm" tone="neutral"><StarIcon /></IconFrame>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Sort collections</p>
                  </div>
                  <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">02</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {sortOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={sortMode === option.id}
                      onClick={() => {
                        setSortMode(option.id);
                        setCollectionPage(1);
                      }}
                      className={chipClass(sortMode === option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <IconFrame size="sm" tone="neutral"><LinkIcon /></IconFrame>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Game mode</p>
                  </div>
                  <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">03</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {modeOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={modeFilter === option.id}
                      onClick={() => {
                        if (modeFilter !== option.id) {
                          setModeFilter(option.id);
                          setCollectionPage(1);
                        }
                      }}
                      className={chipClass(modeFilter === option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[10px] leading-4 text-slate-500">Mode filters use osu!Collector’s game-mode breakdown for each collection.</p>
              </div>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Direct link</p>
                <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">04</span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="relative flex-1">
                  <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" fontSize="small" />
                  <input
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") void openCollection(); }}
                    placeholder="Paste a Collector collection link or ID"
                    aria-label="Collector collection link or ID"
                    className="pl-10"
                  />
                </label>
                <button type="button" onClick={() => void openCollection()} disabled={!input.trim() || openingCollection} className={glassButtonClass}>
                  {openingCollection ? "Opening…" : "Open collection"}
                </button>
              </div>
            </div>
            {actionError && (
              <div role="alert" className="rounded-xl border border-red-400/20 bg-red-500/[0.06] px-4 py-3 text-sm text-red-200">
                {actionError}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
            <div className="flex items-start gap-3">
              <IconFrame tone="neutral"><StarIcon /></IconFrame>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className={labelClass}>Recommended</p>
                  <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">05</span>
                </div>
                <h3 className="mt-1 text-sm font-bold text-white">Top in {categories.find((category) => category.id === activeCategory)?.label || "Browse"}</h3>
                <p className="mt-1 text-[11px] leading-4 text-slate-500">Picked from the current playstyle and filters — no extra requests.</p>
              </div>
            </div>
            <div className="mt-4 space-y-2">
              {loadingCollections ? (
                <div className="py-4 text-center text-xs text-slate-400 animate-pulse">Loading recommendations…</div>
              ) : recommendedCollections.length ? (
                recommendedCollections.map((collection, index) => (
                  <button
                    key={`recommend-${collection.id}`}
                    type="button"
                    onClick={() => selectCollection(collection)}
                    aria-label={`Preview ${collection.name}`}
                    className="flex w-full items-center gap-2 rounded-xl border border-white/[0.08] bg-gradient-to-r from-white/[0.03] to-transparent p-2.5 text-left transition duration-200 hover:border-[rgba(244,114,182,0.3)] hover:bg-white/[0.05]"
                  >
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-black/25 font-mono text-[10px] font-bold text-slate-400">#{index + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-white">{collection.name}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                        {(collection.beatmapsetCount || collection.beatmapCount).toLocaleString()} maps · {collection.favourites.toLocaleString()} favourites
                      </span>
                    </span>
                    <IconFrame size="sm" tone="neutral"><MusicNoteIcon /></IconFrame>
                  </button>
                ))
              ) : (
                <p className="py-4 text-center text-xs text-slate-500">No collections to recommend yet.</p>
              )}
            </div>
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Quick links</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Link to="/query" className={neutralLinkClass}>
                  <IconFrame size="sm" tone="neutral"><SearchIcon /></IconFrame>
                  Map Search
                </Link>
                <Link to="/farm" className={neutralLinkClass}>
                  <IconFrame size="sm" tone="neutral"><StarIcon /></IconFrame>
                  Farm Finder
                </Link>
                <Link to="/downloads" className={neutralLinkClass}>
                  <IconFrame size="sm" tone="neutral"><DownloadIcon /></IconFrame>
                  Downloads
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(320px,0.78fr)_minmax(0,1.22fr)]">
        <section className="glass-panel flex min-h-[36rem] flex-col overflow-hidden rounded-3xl border-white/[0.08]">
          <div className="relative overflow-hidden border-b border-white/10 bg-black/20 p-4 sm:p-5">
            <span className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(244,114,182,0.5)] to-transparent" />
            <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-white/[0.03] blur-3xl" />
            <div className="relative">
              <SectionHeading
                icon={<MusicNoteIcon />}
                iconTone="neutral"
                eyebrow="Library"
                title="Collections"
                subtitle={loadingCollections
                  ? modeFilter === "all" ? "Loading collections…" : `Checking ${modeOptions.find((option) => option.id === modeFilter)?.label} collections…`
                  : `${filteredCollections.length} collections`}
                right={
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300">{categories.find((category) => category.id === activeCategory)?.label || "Browse"}</span>
                    <button type="button" disabled={loadingCollections || !activeCategory} onClick={() => setCollectionReload((version) => version + 1)} className="btn-icon" title="Refresh collections" aria-label="Refresh collections">
                      <IconFrame size="sm" tone="neutral"><RefreshIcon className={loadingCollections ? "animate-spin" : ""} /></IconFrame>
                    </button>
                  </div>
                }
              />
              <label className="relative mt-4 block">
                <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" fontSize="small" />
                <input
                  value={collectionSearch}
                  onChange={(event) => {
                    setCollectionSearch(event.target.value);
                    setCollectionPage(1);
                  }}
                  placeholder="Search collections"
                  aria-label="Search collections"
                  className="pl-10"
                />
              </label>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg border border-white/[0.08] bg-black/25 px-2 py-1 font-mono text-[10px] text-slate-300">
                  {filteredCollections.length
                    ? `${((currentCollectionPage - 1) * 12 + 1).toLocaleString()}–${Math.min(currentCollectionPage * 12, filteredCollections.length).toLocaleString()} of ${filteredCollections.length.toLocaleString()}`
                    : "0 results"}
                </span>
                <span className="rounded-lg border border-white/[0.06] bg-white/[0.03] px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-slate-500">
                  12 per page
                </span>
                </div>
              </div>
            </div>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 sm:p-4">
            {loadingCollections && <div className="py-8 text-center text-sm text-slate-400 animate-pulse">Loading collections…</div>}
            {collectionsError && (
              <div role="alert" className="rounded-xl border border-red-400/20 bg-red-500/[0.06] p-4 text-sm text-red-200">
                <p>{collectionsError}</p>
                <button type="button" onClick={() => setCollectionReload((version) => version + 1)} className="mt-2 text-xs font-semibold text-[rgb(var(--accent-soft))] hover:text-white">Try again</button>
              </div>
            )}
            {!loadingCollections && !collectionsError && visibleCollections.map((collection, index) => (
              <div
                key={collection.id}
                className={`group relative overflow-hidden rounded-2xl border px-3 py-2.5 transition duration-200 hover:translate-x-0.5 ${
                  selected?.id === collection.id
                    ? "border-[rgba(244,114,182,0.45)] bg-[rgba(244,114,182,0.06)]"
                    : "border-white/[0.08] bg-gradient-to-r from-white/[0.035] to-transparent hover:border-white/20 hover:bg-white/[0.05]"
                }`}
              >
                {selected?.id === collection.id && (
                  <>
                    <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[rgba(244,114,182,0.8)]" />
                    <span className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(244,114,182,0.7)] to-transparent" />
                  </>
                )}
                <div className="flex items-center gap-3">
                  <div className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/[0.08] bg-black/30">
                    <span className="absolute bottom-0 right-0 font-mono text-[19px] font-black leading-none text-white/[0.07]">
                      #{(currentCollectionPage - 1) * 12 + index + 1}
                    </span>
                    <MusicNoteIcon style={{ fontSize: 16 }} className="relative text-slate-300" />
                  </div>
                  <button type="button" onClick={() => selectCollection(collection)} className="min-w-0 flex-1 text-left" aria-pressed={selected?.id === collection.id}>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-bold text-white">{collection.name}</span>
                      {selected?.id === collection.id && (
                        <span className="shrink-0 rounded-full border border-[rgba(244,114,182,0.35)] bg-[rgba(244,114,182,0.10)] px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-wider text-[#fbcfe8]">Selected</span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-slate-500">
                      {collection.uploader ? `by ${collection.uploader}` : "Community collection"}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <span className="font-bold text-slate-200">{(collection.beatmapsetCount || collection.beatmapCount).toLocaleString()}</span> maps
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#FF9CC2]">
                        <StarIcon style={{ fontSize: 11 }} />
                        <span className="font-bold">{collection.favourites.toLocaleString()}</span>
                      </span>
                      <span className="hidden text-slate-600 sm:inline">#{ (currentCollectionPage - 1) * 12 + index + 1 }</span>
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <span aria-hidden="true" className="hidden text-lg leading-none text-slate-600 transition-colors group-hover:text-slate-300 sm:block">›</span>
                    <button
                      type="button"
                      disabled={Boolean(importing)}
                      onClick={() => void downloadFullCollection(collection)}
                      className={`grid h-9 w-9 shrink-0 place-items-center ${glassButtonClass} !px-0 !py-0`}
                      title={`Download ${collection.name}`}
                      aria-label={`Download ${collection.name}`}
                    >
                      {importing === collection.id ? "…" : <IconFrame size="sm" tone="neutral"><DownloadIcon /></IconFrame>}
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {!loadingCollections && !collectionsError && !filteredCollections.length && (
              <div className="py-10 text-center text-sm text-slate-500">
                {collections.length ? "No collections match your search." : "No collections found in this category."}
              </div>
            )}
          </div>
          {!loadingCollections && !collectionsError && totalCollectionPages > 1 && (
            <div className="flex flex-col gap-2 border-t border-white/10 bg-black/20 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <span className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11px] text-slate-400">
                Page {currentCollectionPage} of {totalCollectionPages}
              </span>
              <nav className="flex flex-wrap items-center justify-center gap-1" aria-label="Collection pages">
                <button
                  type="button"
                  disabled={currentCollectionPage <= 1}
                  onClick={() => setCollectionPage(currentCollectionPage - 1)}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.35)] hover:bg-[rgba(244,114,182,0.08)] hover:text-white disabled:opacity-40"
                >
                  Previous
                </button>
                {collectionPageNumbers.map((page, index) => typeof page === "number" ? (
                  <button
                    key={page}
                    type="button"
                    aria-current={page === currentCollectionPage ? "page" : undefined}
                    onClick={() => setCollectionPage(page)}
                    className={`min-w-8 rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors ${
                      page === currentCollectionPage
                        ? "border-[rgba(244,114,182,0.45)] bg-[rgba(244,114,182,0.12)] text-white shadow-[0_0_14px_rgba(244,114,182,.08)]"
                        : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-[rgba(244,114,182,0.35)] hover:bg-[rgba(244,114,182,0.07)] hover:text-white"
                    }`}
                  >
                    {page}
                  </button>
                ) : (
                  <span key={page} className="px-1 text-xs text-slate-500">…</span>
                ))}
                <button
                  type="button"
                  disabled={currentCollectionPage >= totalCollectionPages}
                  onClick={() => setCollectionPage(currentCollectionPage + 1)}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.35)] hover:bg-[rgba(244,114,182,0.08)] hover:text-white disabled:opacity-40"
                >
                  Next
                </button>
              </nav>
            </div>
          )}
        </section>

        <section className="glass-panel flex min-h-[36rem] flex-col overflow-hidden rounded-3xl border-white/[0.08]">
          {!selected ? (
            <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6 py-12 text-center">
              <div className="pointer-events-none absolute -top-16 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-white/[0.03] blur-3xl" />
              <div className="relative grid h-16 w-16 place-items-center rounded-2xl border border-white/10 bg-black/25 shadow-[inset_0_1px_0_rgba(255,255,255,.06)]">
                <MusicNoteIcon style={{ fontSize: 26 }} className="text-slate-300" />
                <span className="absolute -bottom-2 -right-2 rounded-full border border-[rgba(244,114,182,0.35)] bg-[rgba(244,114,182,0.12)] px-2 py-0.5 font-mono text-[8px] font-bold uppercase tracking-wider text-[#fbcfe8]">Ready</span>
              </div>
              <h2 className="mt-5 text-lg font-bold text-white">Choose a collection</h2>
              <p className="mt-2 max-w-sm text-sm leading-6 text-slate-400">Preview its maps, narrow the list by star rating and BPM, or add the full collection to Downloads.</p>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <span className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[11px] text-slate-300">Live preview</span>
                <span className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] text-slate-500">One-click queue</span>
              </div>
            </div>
          ) : (
            <>
              <div className="relative overflow-hidden border-b border-white/10 bg-black/20 p-4 sm:p-5">
                <span className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(244,114,182,0.5)] to-transparent" />
                <div className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/[0.03] blur-3xl" />
                <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <IconFrame tone="neutral"><MusicNoteIcon /></IconFrame>
                    <div className="min-w-0">
                      <p className={labelClass}>Collection preview</p>
                      <h2 className="mt-1 break-words text-xl font-bold text-white">{selected.name}</h2>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-slate-300">{selected.beatmapsetCount || selected.beatmapCount} maps</span>
                        {selected.uploader && <span className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-2 py-1 text-slate-500">by {selected.uploader}</span>}
                        {selected.favourites ? <span className="rounded-lg border border-[rgba(255,61,139,0.25)] bg-[rgba(255,61,139,0.08)] px-2 py-1 text-[#FF9CC2]">{selected.favourites.toLocaleString()} favourites</span> : null}
                        <span
                          title="Map sets in this collection that are not in your osu! Songs folder"
                          className={`rounded-lg border px-2 py-1 ${missingInfo.count == null ? "border-white/[0.08] bg-white/[0.03] text-slate-400" : "border-[rgba(244,114,182,0.3)] bg-[rgba(244,114,182,0.08)] text-[#f9a8d4]"}`}
                        >
                          {missingInfo.loading
                            ? "Checking missing…"
                            : missingInfo.count == null
                              ? "Missing: —"
                              : `Missing: ${missingInfo.count.toLocaleString()} / ${missingInfo.total.toLocaleString()}`}
                        </span>
                      </div>
                      {selected.description && <p className="mt-2 line-clamp-2 text-sm leading-5 text-slate-400">{selected.description}</p>}
                    </div>
                  </div>
                  <div className="w-full shrink-0 rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)] lg:w-72">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600">Queue options</p>
                      <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">01</span>
                    </div>
                    <div className="mt-3 rounded-xl border border-pink-400/35 bg-pink-500/[0.08] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.05)]">
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-pink-200">All queued maps</p>
                      <VideoModePicker
                        value={videoMode}
                        onChange={(mode: VideoMode) => setModesForSets(filteredSetIds, mode)}
                        large
                        className="w-full justify-center"
                      />
                      <p className="mt-2 text-[10px] leading-4 text-slate-500">
                        Sets video mode for every loaded set in this collection. Individual rows below can still be changed after this.
                      </p>
                    </div>
                    <label htmlFor="new-osu-collection-name" className="mt-3 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      New osu! collection name
                    </label>
                    <input
                      id="new-osu-collection-name"
                      value={customCollectionName}
                      onChange={(event) => setCustomCollectionName(event.target.value)}
                      placeholder="Name for the new osu! collection"
                      aria-label="New osu! collection name"
                      disabled={Boolean(importing)}
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" disabled={Boolean(importing)} onClick={() => void downloadFullCollection(selected)} className={glassButtonClass}>
                        <IconFrame size="sm"><DownloadIcon /></IconFrame>
                        {importing === selected.id && !creatingOsuCollection ? "Adding…" : "Download full"}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(importing)}
                        onClick={() => void downloadFullCollection(selected, true)}
                        className={glassButtonClass}
                        title="Create an osu! collection with this name and queue all of its map sets"
                      >
                        <IconFrame size="sm"><DownloadIcon /></IconFrame>
                        {importing === selected.id && creatingOsuCollection ? "Creating…" : "Create Collection + Download"}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="relative mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-300">Star rating</span>
                      <span className="font-mono text-slate-200">{sr[0].toFixed(1)}★ – {sr[1].toFixed(1)}★</span>
                    </div>
                    <div className="px-1"><Range value={sr} onChange={(value: [number, number]) => setSr(value)} min={0} max={10} step={0.1} allowCross={false} /></div>
                  </div>
                  <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                    <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-300">BPM</span>
                      <span className="font-mono text-slate-200">{Math.round(bpm[0])} – {Math.round(bpm[1])}</span>
                    </div>
                    <div className="px-1"><Range value={bpm} onChange={(value: [number, number]) => setBpm(value)} min={0} max={300} step={1} allowCross={false} /></div>
                  </div>
                </div>
                <div className="relative mt-4 flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-gradient-to-r from-white/[0.03] to-transparent p-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex items-start gap-2 text-xs text-slate-400">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[rgba(244,114,182,0.8)]" />
                    <span>Showing {uniqueFilteredBeatmaps.length} unique sets, using the highest-star matching difficulty · {filteredBeatmaps.length} matching difficulties from {beatmaps.length} loaded</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-lg border px-2.5 py-1.5 font-mono text-[10px] ${missingInfo.count == null ? "border-white/[0.08] bg-white/[0.03] text-slate-400" : "border-[rgba(244,114,182,0.3)] bg-[rgba(244,114,182,0.08)] text-[#f9a8d4]"}`}>
                      {missingInfo.loading
                        ? "Checking missing maps…"
                        : missingInfo.count == null
                          ? "Missing maps: —"
                          : `Missing in collection: ${missingInfo.count.toLocaleString()}`}
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(importing)}
                      onClick={() => void downloadFilteredCollection()}
                      className={glassButtonClass}
                      title="Search all pages of this collection for matching maps"
                    >
                      <IconFrame size="sm"><DownloadIcon /></IconFrame>
                      {importing === "filtered" ? "Finding matches…" : "Download all matches"}
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-black/15 px-3 py-2">
                  <span className="font-mono text-[10px] text-slate-400">
                    Page {currentMapPage} of {mapPageCount} · {MAPS_PER_PAGE} per page
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {hasMore && (
                      <button type="button" disabled={loadingBeatmaps} onClick={() => void loadBeatmaps(selected, cursor ?? 0, true)} className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.35)] hover:bg-[rgba(244,114,182,0.08)] hover:text-white disabled:opacity-40">
                        {loadingBeatmaps ? "Loading…" : "Load more maps"}
                      </button>
                    )}
                    <nav className="flex items-center gap-1" aria-label="Collection map pages">
                      <button
                        type="button"
                        disabled={currentMapPage <= 1}
                        onClick={() => setMapPageNumber(currentMapPage - 1)}
                        aria-label="Previous map page"
                        className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.35)] hover:bg-[rgba(244,114,182,0.08)] hover:text-white disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={currentMapPage >= mapPageCount}
                        onClick={() => setMapPageNumber(currentMapPage + 1)}
                        aria-label="Next map page"
                        className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.35)] hover:bg-[rgba(244,114,182,0.08)] hover:text-white disabled:opacity-40"
                      >
                        Next
                      </button>
                    </nav>
                  </div>
                </div>
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-3 sm:p-4">
                {beatmapsError && (
                  <div role="alert" className="rounded-xl border border-red-400/20 bg-red-500/[0.06] p-4 text-sm text-red-200">
                    <p>{beatmapsError}</p>
                    <button type="button" onClick={() => void loadBeatmaps(selected, cursor ?? 0, beatmaps.length > 0)} className="mt-2 text-xs font-semibold text-[rgb(var(--accent-soft))] hover:text-white">Try again</button>
                  </div>
                )}
                {loadingBeatmaps && !beatmaps.length && <div className="py-10 text-center text-sm text-slate-400 animate-pulse">Loading maps…</div>}
                {visibleMapRows.map((map) => (
                  <div key={`${map.setId}-${map.id}`} className="group relative flex flex-wrap items-center gap-3 overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-r from-white/[0.03] to-transparent p-2.5 transition duration-200 hover:border-[rgba(244,114,182,0.3)] hover:bg-white/[0.05]">
                    <span className="absolute inset-y-3 left-0 w-0.5 rounded-full bg-white/10 transition-colors group-hover:bg-[rgba(244,114,182,0.7)]" />
                    <BeatmapCover src={map.cover} setId={map.setId} />
                    <button
                      type="button"
                      onClick={() => openMapInSearch(map)}
                      className="min-w-0 flex-1 text-left"
                      title="Find this map in Map Search"
                      aria-label={`Find ${map.artist} - ${map.title} in Map Search`}
                    >
                      <span className="block truncate text-sm font-bold text-white">{map.artist} – {map.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-slate-400">[{map.version}] · {map.creator}</span>
                      <span className="mt-2 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-semibold text-slate-200">{map.stars.toFixed(2)}★</span>
                        <span className="rounded-md border border-[rgb(var(--accent-500)/0.18)] bg-[rgb(var(--accent-500)/0.08)] px-2 py-0.5 font-semibold text-[rgb(var(--accent-soft))]">{Math.round(map.bpm)} BPM</span>
                        {map.status && <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-slate-300">{map.status}</span>}
                      </span>
                    </button>
                    <CollectorVideoChoice
                      setId={map.setId}
                      hasVideo={videoAvailability[map.setId] === true}
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      <span aria-hidden="true" className="hidden text-lg leading-none text-slate-600 transition-colors group-hover:text-slate-300 sm:block">›</span>
                      <button
                        type="button"
                        onClick={() => openMapInSearch(map)}
                        className="btn-icon hidden sm:inline-flex"
                        aria-label={`Find ${map.artist} - ${map.title} in Map Search`}
                        title="Find this map in Map Search"
                      >
                        <IconFrame size="sm" tone="neutral"><SearchIcon /></IconFrame>
                      </button>
                    </div>
                  </div>
                ))}
                {!loadingBeatmaps && !beatmapsError && !filteredBeatmaps.length && (
                  <div className="py-10 text-center text-sm text-slate-500">
                    {beatmaps.length ? "No maps on this page match the selected filters." : "This collection has no maps to preview."}
                  </div>
                )}
                {loadingBeatmaps && beatmaps.length > 0 && <p className="py-2 text-center text-xs text-slate-500 animate-pulse">Loading more maps…</p>}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
