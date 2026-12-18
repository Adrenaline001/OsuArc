import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import SearchIcon from "@mui/icons-material/SearchRounded";
import DownloadIcon from "@mui/icons-material/DownloadRounded";
import RefreshIcon from "@mui/icons-material/RefreshRounded";
import ImageIcon from "@mui/icons-material/ImageRounded";
import CloseIcon from "@mui/icons-material/CloseRounded";
import ZoomInIcon from "@mui/icons-material/ZoomInRounded";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightIcon from "@mui/icons-material/ChevronRightRounded";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import PlayArrowIcon from "@mui/icons-material/PlayArrowRounded";
import ArrowBackIcon from "@mui/icons-material/ArrowBackRounded";
import SortIcon from "@mui/icons-material/SortRounded";
import PeopleIcon from "@mui/icons-material/PeopleRounded";
import AppsIcon from "@mui/icons-material/AppsRounded";
import { toast } from "react-toastify";
import { chipClass, glassButtonClass, IconFrame, labelClass, largeChipClass, MiniStat, pageHeaderGlow, pageHeaderTint } from "./util/ModernUI";
import { normalizeSkinName, useSkinLibrary } from "../hooks/useSkinLibrary";
import type {
  DownloadSkinResult,
  SkinDetail,
  SkinFile,
  SkinImageSize,
  SkinMode,
  SkinScreenshot,
  SkinSearchCursor,
  SkinDownloadRequest,
  SkinLibrary,
  SkinSearchItem,
  SkinSearchResponse,
} from "../../app/ipc/skins";

type SortMode = "relevance" | "popular" | "newest";
type ModeFilter = "all" | SkinMode;
type KeyFilter = "all" | number;
type OwnershipFilter = "all" | "owned" | "partial" | "not_owned";
type OwnershipStatus = "owned" | "partial" | "not_owned" | "installed";

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
const SKIN_QUERY_HANDOFF_KEY = "skins-initial-query";
type PageSize = typeof PAGE_SIZE_OPTIONS[number];
const screenshotCache = new Map<string, string | null>();

export const clearSkinScreenshotMemory = () => screenshotCache.clear();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const HighlightedText = ({ text, query }: { text: string; query: string }) => {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const haystack = text.toLowerCase();
  const needleLower = needle.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let index = haystack.indexOf(needleLower);
  while (index >= 0) {
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(
      <mark key={`${index}-${parts.length}`} className="rounded bg-cyan-400/25 px-0.5 text-cyan-50">
        {text.slice(index, index + needle.length)}
      </mark>,
    );
    cursor = index + needle.length;
    index = haystack.indexOf(needleLower, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
};

const modeOptions: Array<{ id: ModeFilter; label: string }> = [
  { id: "all", label: "All modes" },
  { id: 0, label: "osu!std" },
  { id: 1, label: "CTB" },
  { id: 2, label: "Mania" },
  { id: 3, label: "Taiko" },
];

const sortOptions: Array<{ id: SortMode; label: string }> = [
  { id: "relevance", label: "Relevance" },
  { id: "popular", label: "Most downloaded" },
  { id: "newest", label: "Newest" },
];

const popularPlayers = [
  { label: "Cookiezi", query: "cookiezi" },
  { label: "mrekk", query: "mrekk" },
  { label: "Vaxei", query: "vaxei" },
  { label: "Whitecat", query: "whitecat" },
  { label: "flyingtuna", query: "flyingtuna" },
  { label: "Rohulk", query: "rohulk" },
  { label: "Shigetora", query: "shigetora" },
  { label: "Rafis", query: "rafis" },
  { label: "Aristia", query: "aristia" },
  { label: "Monko", query: "monko" },
  { label: "Azerite", query: "azerite" },
] as const;

const variantOptions: Array<{ index: number; label: string; sizeKey: "osk" | "lite" | "ultra_lite" | "extras" }> = [
  { index: 0, label: "osk", sizeKey: "osk" },
  { index: 1, label: "lite", sizeKey: "lite" },
  { index: 2, label: "ultra lite", sizeKey: "ultra_lite" },
  { index: 3, label: "extras", sizeKey: "extras" },
];

const formatNumber = (value?: number) => {
  if (!Number.isFinite(value)) return "0";
  return new Intl.NumberFormat(undefined, { notation: (value || 0) >= 100000 ? "compact" : "standard", maximumFractionDigits: 1 } as Intl.NumberFormatOptions).format(value || 0);
};

const modeLabels: Record<number, string> = { 0: "osu!std", 1: "CTB", 2: "Mania", 3: "Taiko" };

const skinId = (skin: SkinSearchItem) => String((skin as SkinSearchItem & { _id?: string })._id || skin.id);

const skinModes = (skin: SkinSearchItem): number[] => {
  const modes = (skin as SkinDetail).metadata_modes?.length ? (skin as SkinDetail).metadata_modes : skin.modes;
  return Array.isArray(modes) ? modes : [];
};

const skinKeys = (skin: SkinSearchItem): number[] => {
  const keys = (skin as SkinDetail).metadata_mania_keys?.length ? (skin as SkinDetail).metadata_mania_keys : skin.mania_keys;
  return Array.isArray(keys) ? keys : [];
};

const fileModes = (file: SkinFile): number[] => Array.isArray(file.modes) ? file.modes : [];
const fileKeys = (file: SkinFile): number[] => Array.isArray(file.mania_keys) ? file.mania_keys : [];

const hostFlags = (file: SkinFile, variant: number) => [
  file.google?.[variant] ? "Google Drive" : "",
  file.mediafire?.[variant] ? "MediaFire" : "",
  file.mega?.[variant] ? "MEGA" : "",
].filter(Boolean);

const skinVariantKey = (id: number, checksum: string, variant: number) => `${id}:${checksum}:${variant}`;

const variantAvailable = (file: SkinFile, variant: number) => {
  const option = variantOptions.find((entry) => entry.index === variant);
  if (!option) return false;
  const size = Number(file.size?.[option.sizeKey] || 0);
  return size > 0 && hostFlags(file, variant).length > 0;
};

const requiredVariantKeys = (skin: SkinDetail) => {
  const keys = new Set<string>();
  for (const file of skin.files || []) {
    for (const option of variantOptions) {
      if (variantAvailable(file, option.index)) keys.add(skinVariantKey(skin.id, file.checksum, option.index));
    }
  }
  return Array.from(keys);
};

interface OwnershipInfo {
  status: OwnershipStatus;
  owned: number;
  total: number;
  ownedKeys: Set<string>;
}

const legacyOwnedCount = (skin: SkinSearchItem, library: SkinLibrary) => {
  const candidates = [skin.name, skin.version ? `${skin.name} ${skin.version}` : ""]
    .filter(Boolean)
    .map(normalizeSkinName)
    .filter(Boolean);
  if (!candidates.length) return 0;
  return library.ownedNames.filter((installed) => candidates.some((candidate) =>
    installed === candidate || installed.startsWith(`${candidate} `),
  )).length;
};

const activeSkinMatches = (skin: SkinSearchItem, library: SkinLibrary) => {
  const active = normalizeSkinName(library.activeSkinName || "");
  if (!active) return false;
  const candidates = [skin.name, skin.version ? `${skin.name} ${skin.version}` : ""]
    .filter(Boolean)
    .map(normalizeSkinName)
    .filter(Boolean);
  return candidates.some((candidate) =>
    active === candidate || active.startsWith(`${candidate} `) || candidate.startsWith(`${active} `),
  );
};

const getOwnershipInfo = (
  skin: SkinSearchItem,
  library: SkinLibrary,
  detail?: SkinDetail | null,
  cachedTotal = 0,
): OwnershipInfo => {
  const exactKeys = detail && detail.id === skin.id
    ? requiredVariantKeys(detail)
    : [];
  const ownedKeys = new Set<string>();
  if (exactKeys.length) {
    for (const key of exactKeys) {
      if (library.ownedVariantKeys.includes(key)) ownedKeys.add(key);
    }
  } else if (cachedTotal > 0) {
    for (const key of library.ownedVariantKeys.filter((entry) => entry.startsWith(`${skin.id}:`)).slice(0, cachedTotal)) {
      ownedKeys.add(key);
    }
  }

  const legacyCount = legacyOwnedCount(skin, library);
  if (exactKeys.length && legacyCount > 0) {
    for (const key of exactKeys.slice(0, legacyCount)) ownedKeys.add(key);
  }

  const total = exactKeys.length || cachedTotal;
  const owned = ownedKeys.size;
  if (total > 0 && owned >= total) return { status: "owned", owned: total, total, ownedKeys };
  if (owned > 0) return { status: "partial", owned, total, ownedKeys };
  if (library.ownedIds.includes(skin.id) || legacyCount > 0) return { status: "installed", owned, total, ownedKeys };
  return { status: "not_owned", owned, total, ownedKeys };
};

const formatSize = (bytes?: number) => {
  if (!bytes || bytes <= 0) return "0 MB";
  return `${(bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 * 10 ? 2 : 1)} MB`;
};

const getErrorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

const mergeSkins = (existing: SkinSearchItem[], incoming: SkinSearchItem[]) => {
  const seen = new Set(existing.map(skinId));
  return [...existing, ...incoming.filter((skin) => !seen.has(skinId(skin)))];
};

const cursorFromSkin = (skin: SkinSearchItem, sort: SortMode): SkinSearchCursor => ({
  lacus: skinId(skin),
  fuga: sort === "newest"
    ? String(skin.created_at || skin.released_at || skin.updated_at || "")
    : String(skin.stats?.downloads ?? 0),
});

const SkinScreenshotImage: React.FC<{ checksum: string; size: SkinImageSize; className?: string; alt?: string }> = ({ checksum, size, className, alt }) => {
  const key = `${checksum}:${size}`;
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setSrc(screenshotCache.has(key) ? screenshotCache.get(key) || null : null);
    if (screenshotCache.has(key)) return () => { alive = false; };
    window.electron.getSkinImage(checksum, size)
      .then((dataUrl) => {
        screenshotCache.set(key, dataUrl || null);
        if (alive) setSrc(dataUrl || null);
      })
      .catch(() => {
        screenshotCache.set(key, null);
        if (alive) setSrc(null);
      });
    return () => { alive = false; };
  }, [checksum, key, size]);

  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-gradient-to-br from-cyan-950/70 to-slate-900 text-pink-100/30 ${className || ""}`}>
        <ImageIcon />
      </div>
    );
  }
  return <img src={src} alt={alt || ""} className={className} loading="lazy" />;
};

const SkinCardImage: React.FC<{ skin: SkinSearchItem }> = ({ skin }) => {
  const shots = useMemo(() => skin.screenshots || [], [skin.screenshots]);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setSrc(null);
    void (async () => {
      for (const shot of shots.slice(0, 4)) {
        const key = `${shot.checksum}:xs`;
        let data: string | null | undefined = screenshotCache.has(key) ? screenshotCache.get(key) || null : undefined;
        if (data === undefined) {
          data = await window.electron.getSkinImage(shot.checksum, "xs").catch(() => null);
          screenshotCache.set(key, data);
        }
        if (data) {
          if (alive) setSrc(data);
          return;
        }
      }
    })();
    return () => { alive = false; };
  }, [shots]);

  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-cyan-950/70 to-slate-900 text-pink-100/30">
        <ImageIcon />
      </div>
    );
  }
  return <img src={src} alt="" className="h-full w-full object-cover" loading="lazy" />;
};

const PhotoLightbox: React.FC<{
  shots: SkinScreenshot[];
  index: number;
  title: string;
  onClose: () => void;
  onIndex: (index: number) => void;
}> = ({ shots, index, title, onClose, onIndex }) => {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft" && shots.length > 1) onIndex((index - 1 + shots.length) % shots.length);
      if (event.key === "ArrowRight" && shots.length > 1) onIndex((index + 1) % shots.length);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [index, onClose, onIndex, shots.length]);

  const shot = shots[index];
  if (!shot) return null;

  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-[#050810]/95 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Skin screenshot preview">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[rgba(244,114,182,0.08)] to-transparent px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <IconFrame size="sm"><ZoomInIcon /></IconFrame>
          <div className="min-w-0">
            <p className={labelClass}>Screenshot preview</p>
            <p className="truncate text-sm font-semibold text-white">{title} · {index + 1}/{shots.length}</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="btn-icon" aria-label="Close screenshot preview" title="Close (Esc)">
          <IconFrame size="sm" tone="neutral"><CloseIcon /></IconFrame>
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-3 sm:p-6">
        {shots.length > 1 && (
          <button
            type="button"
            onClick={() => onIndex((index - 1 + shots.length) % shots.length)}
            className="absolute left-2 z-10 rounded-full border border-[rgba(244,114,182,0.25)] bg-black/70 p-2 text-white transition hover:bg-[rgba(244,114,182,0.16)] sm:left-5"
            aria-label="Previous screenshot"
            title="Previous (←)"
          >
            <ChevronLeftIcon />
          </button>
        )}
        <SkinScreenshotImage
          checksum={shot.checksum}
          size="full"
          className="max-h-full max-w-full rounded-lg object-contain shadow-[0_20px_80px_rgba(0,0,0,.6)]"
          alt={shot.title || title}
        />
        {shots.length > 1 && (
          <button
            type="button"
            onClick={() => onIndex((index + 1) % shots.length)}
            className="absolute right-2 z-10 rounded-full border border-[rgba(244,114,182,0.25)] bg-black/70 p-2 text-white transition hover:bg-[rgba(244,114,182,0.16)] sm:right-5"
            aria-label="Next screenshot"
            title="Next (→)"
          >
            <ChevronRightIcon />
          </button>
        )}
      </div>

      {shots.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-t border-white/10 p-3 scrollbar-thin">
          {shots.map((item, itemIndex) => (
            <button
              key={`${item.checksum}-${itemIndex}`}
              type="button"
              onClick={() => onIndex(itemIndex)}
              className={`h-14 w-24 shrink-0 overflow-hidden rounded-lg border transition ${itemIndex === index ? "border-[rgba(244,114,182,0.65)] ring-1 ring-[rgba(244,114,182,0.45)]" : "border-white/10 opacity-60 hover:opacity-100"}`}
              aria-label={`View screenshot ${itemIndex + 1}`}
            >
              <SkinScreenshotImage checksum={item.checksum} size="xs" className="h-full w-full object-cover" alt={item.title || ""} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const SkinsBrowser = () => {
  const [query, setQuery] = useState(() => {
    try {
      const handedOff = window.sessionStorage.getItem(SKIN_QUERY_HANDOFF_KEY) || "";
      window.sessionStorage.removeItem(SKIN_QUERY_HANDOFF_KEY);
      return handedOff;
    } catch {
      return "";
    }
  });
  const [sort, setSort] = useState<SortMode>("relevance");
  const [skins, setSkins] = useState<SkinSearchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  const [keyFilter, setKeyFilter] = useState<KeyFilter>("all");
  const previewRef = useRef<HTMLElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const cancelLoadingRef = useRef(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [detail, setDetail] = useState<SkinDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [activeScreenshot, setActiveScreenshot] = useState<SkinScreenshot | null>(null);
  const [photoPreview, setPhotoPreview] = useState<{ shots: SkinScreenshot[]; index: number; title: string } | null>(null);
  const [downloadingKey, setDownloadingKey] = useState("");
  const [lastDownload, setLastDownload] = useState<DownloadSkinResult | null>(null);
  const [ownershipFilter, setOwnershipFilter] = useState<OwnershipFilter>("all");
  const [variantTotals, setVariantTotals] = useState<Record<number, number>>({});
  const { library: skinLibrary, refresh: refreshSkinLibrary } = useSkinLibrary();

  const ownershipOf = useCallback((skin: SkinSearchItem) => {
    const loadedDetail = detail && detail.id === skin.id ? detail : undefined;
    return getOwnershipInfo(skin, skinLibrary, loadedDetail, variantTotals[skin.id] || 0);
  }, [detail, skinLibrary, variantTotals]);

  const isActiveSkin = useCallback((skin: SkinSearchItem) => activeSkinMatches(skin, skinLibrary), [skinLibrary]);

  const pendingResultsScrollRef = useRef(false);
  useEffect(() => {
    if (!pendingResultsScrollRef.current) return;
    pendingResultsScrollRef.current = false;
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [page]);

  const cancelLoading = useCallback(() => {
    cancelLoadingRef.current = true;
    toast.info("Loading stopped.");
  }, []);

  const searchWithRetry = useCallback(async (searchQuery: string, sortMode: SortMode, cursor?: SkinSearchCursor): Promise<SkinSearchResponse> => {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await window.electron.searchSkins(searchQuery, sortMode, cursor);
      } catch (searchError) {
        const message = getErrorMessage(searchError, "");
        if (!/429|rate.?limit/i.test(message) || attempt === 3) throw searchError;
        await sleep(1200 * (attempt + 1));
      }
    }
    throw new Error("Skins.osuck.net is rate-limiting requests.");
  }, []);

  const fetchPage = useCallback(async (searchQuery: string, sortMode: SortMode, cursor: SkinSearchCursor | undefined, append: boolean) => {
    const response = await searchWithRetry(searchQuery, sortMode, cursor);
    const items = Array.isArray(response.items) ? response.items : [];
    // The API reports the remaining count on later pages, so keep the original total.
    if (!append) setTotal(Number(response.total) || items.length);
    setSkins((previous) => append ? mergeSkins(previous, items) : items);
    return items;
  }, [searchWithRetry]);

  const runSearch = useCallback(async (searchQuery: string, sortMode: SortMode) => {
    setLoading(true);
    setError("");
    setSkins([]);
    setTotal(0);
    setPage(0);
    setShowAll(false);
    setSelectedId(null);
    setFocusedIndex(-1);
    setDetail(null);
    setActiveScreenshot(null);
    setPhotoPreview(null);
    try {
      await fetchPage(searchQuery, sortMode, undefined, false);
    } catch (loadError) {
      setError(getErrorMessage(loadError, "Could not search skins.osuck.net."));
    } finally {
      setLoading(false);
    }
  }, [fetchPage]);

  useEffect(() => {
    void runSearch(query, "relevance");
    // Only run on mount; later query changes go through the search form.
  }, [runSearch]);

  const matchesFilters = useCallback((skin: SkinSearchItem) => {
    const modes = skinModes(skin);
    if (modeFilter !== "all" && !modes.includes(modeFilter)) return false;
    const keys = skinKeys(skin);
    if (keyFilter !== "all" && !keys.includes(keyFilter)) return false;
    const ownership = ownershipOf(skin);
    if (ownershipFilter === "owned" && ownership.status !== "owned") return false;
    if (ownershipFilter === "partial" && ownership.status !== "partial" && ownership.status !== "installed") return false;
    if (ownershipFilter === "not_owned" && ownership.status !== "not_owned") return false;
    return true;
  }, [keyFilter, modeFilter, ownershipFilter, ownershipOf]);

  const filteredSkins = useMemo(() => skins.filter(matchesFilters), [matchesFilters, skins]);

  const hasMore = total > skins.length;

  const loadMoreFrom = useCallback(async (current: SkinSearchItem[]) => {
    if (cancelLoadingRef.current || loading || loadingMore || loadingAll || !current.length || current.length >= total) return [];
    setLoadingMore(true);
    setError("");
    try {
      const items = await fetchPage(query, sort, cursorFromSkin(current[current.length - 1], sort), true);
      if (cancelLoadingRef.current) return [];
      if (!items.length) toast.info("No more skins to load.");
      return items;
    } catch (loadError) {
      setError(getErrorMessage(loadError, "Could not load the next page."));
      return [];
    } finally {
      setLoadingMore(false);
    }
  }, [fetchPage, loading, loadingAll, loadingMore, query, sort, total]);

  // Pagination is based on filtered results, so a raw API page can leave the
  // requested filtered page short. Keep loading raw pages until that whole page
  // is filled (or the catalog is exhausted), not just until it has one skin.
  const ensureFilteredPage = useCallback(async (targetPage: number, size: PageSize = pageSize) => {
    cancelLoadingRef.current = false;
    let current = skins;
    const required = (targetPage + 1) * size;
    let filteredCount = current.filter(matchesFilters).length;
    while (!cancelLoadingRef.current && filteredCount < required && current.length < total) {
      const items = await loadMoreFrom(current);
      if (cancelLoadingRef.current || !items.length) break;
      const merged = mergeSkins(current, items);
      if (merged.length === current.length) break;
      current = merged;
      setSkins(current);
      filteredCount = current.filter(matchesFilters).length;
      await sleep(250);
    }
    if (cancelLoadingRef.current) return false;
    return filteredCount > targetPage * size;
  }, [loadMoreFrom, matchesFilters, pageSize, skins, total]);

  const goNextPage = useCallback(async () => {
    if (showAll || loading || loadingMore || loadingAll) return;
    const next = page + 1;
    if ((next + 1) * pageSize <= filteredSkins.length) {
      pendingResultsScrollRef.current = true;
      setPage(next);
      return;
    }
    if (!hasMore) return;
    const hasFilteredPage = await ensureFilteredPage(next);
    if (cancelLoadingRef.current) return;
    if (hasFilteredPage) {
      pendingResultsScrollRef.current = true;
      setPage(next);
    } else toast.info("No more skins match the current filters.");
  }, [ensureFilteredPage, filteredSkins.length, hasMore, loading, loadingAll, loadingMore, page, pageSize, showAll]);

  const goPreviousPage = useCallback(() => {
    if (showAll || loading || loadingMore || loadingAll) return;
    pendingResultsScrollRef.current = true;
    setPage((previous) => Math.max(0, previous - 1));
  }, [loading, loadingAll, loadingMore, showAll]);

  const changeModeFilter = useCallback((next: ModeFilter) => {
    setModeFilter(next);
    setPage(0);
    setFocusedIndex(-1);
  }, []);

  const changeKeyFilter = useCallback((next: KeyFilter) => {
    setKeyFilter(next);
    setPage(0);
    setFocusedIndex(-1);
  }, []);

  const changeOwnershipFilter = useCallback((next: OwnershipFilter) => {
    setOwnershipFilter(next);
    setPage(0);
    setFocusedIndex(-1);
  }, []);

  const changePageSize = useCallback((next: PageSize) => {
    setPageSize(next);
    setPage(0);
    setFocusedIndex(-1);
    if (!showAll) void ensureFilteredPage(0, next);
  }, [ensureFilteredPage, showAll]);

  const loadAll = useCallback(async () => {
    if (loading || loadingMore || loadingAll || !skins.length || !hasMore) return;
    cancelLoadingRef.current = false;
    setLoadingAll(true);
    setError("");
    const initialCount = skins.length;
    let current = skins;
    try {
      while (!cancelLoadingRef.current && current.length < total) {
        const response = await searchWithRetry(query, sort, cursorFromSkin(current[current.length - 1], sort));
        if (cancelLoadingRef.current) break;
        const items = Array.isArray(response.items) ? response.items : [];
        if (!items.length) break;
        const merged = mergeSkins(current, items);
        if (merged.length === current.length) break;
        current = merged;
        setSkins(current);
        await sleep(600);
      }
      if (!cancelLoadingRef.current) {
        setPage(0);
        setShowAll(true);
      }
    } catch (loadError) {
      setError(getErrorMessage(loadError, "Could not load all skins."));
    } finally {
      if (!cancelLoadingRef.current && current.length > initialCount && !showAll) {
        setSkins(current);
        setPage(0);
        setShowAll(true);
      }
      setLoadingAll(false);
    }
  }, [hasMore, loading, loadingAll, loadingMore, query, searchWithRetry, showAll, skins, sort, total]);

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    setLastDownload(null);
    setPhotoPreview(null);
    try {
      const loaded = await window.electron.getSkinDetails(id);
      setDetail(loaded);
      const total = requiredVariantKeys(loaded).length;
      if (total) setVariantTotals((previous) => previous[id] === total ? previous : { ...previous, [id]: total });
      const shots = loaded.screenshots || [];
      const preferred = shots.find((shot) => shot.category_id === 17) || shots.find((shot) => shot.category_id === 2) || shots[0] || null;
      setActiveScreenshot(preferred);
    } catch (loadError) {
      setDetailError(getErrorMessage(loadError, "Could not load this skin."));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const selectSkin = useCallback((skin: SkinSearchItem) => {
    setSelectedId(skin.id);
    void loadDetail(skin.id);
    previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [loadDetail]);

  const ownedLoadedCount = useMemo(() => skins.filter((skin) => ownershipOf(skin).status === "owned").length, [ownershipOf, skins]);
  const partialLoadedCount = useMemo(() => skins.filter((skin) => {
    const status = ownershipOf(skin).status;
    return status === "partial" || status === "installed";
  }).length, [ownershipOf, skins]);

  const visibleSkins = useMemo(() => {
    if (showAll) return filteredSkins;
    return filteredSkins.slice(page * pageSize, (page + 1) * pageSize);
  }, [filteredSkins, page, pageSize, showAll]);

  useEffect(() => {
    setFocusedIndex(-1);
  }, [modeFilter, ownershipFilter, keyFilter, page, pageSize, showAll]);

  useEffect(() => {
    setFocusedIndex((current) => current >= 0 && current < visibleSkins.length ? current : -1);
  }, [visibleSkins.length]);

  useEffect(() => {
    if (photoPreview) return;
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable='true']")) return;

      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
        if (!visibleSkins.length) return;
        event.preventDefault();
        const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
        setFocusedIndex((current) => {
          const next = current < 0
            ? (forward ? 0 : visibleSkins.length - 1)
            : (current + (forward ? 1 : -1) + visibleSkins.length) % visibleSkins.length;
          requestAnimationFrame(() => cardRefs.current[next]?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
          return next;
        });
        return;
      }

      if (event.key === "Enter") {
        if (!target?.closest?.("[data-skin-result]") && target?.closest?.("button, a")) return;
        const index = focusedIndex >= 0 ? focusedIndex : visibleSkins.findIndex((skin) => skin.id === selectedId);
        if (index < 0 || index >= visibleSkins.length) return;
        event.preventDefault();
        selectSkin(visibleSkins[index]);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [focusedIndex, photoPreview, selectSkin, selectedId, visibleSkins]);

  const filteredPageCount = Math.max(1, Math.ceil(filteredSkins.length / pageSize));
  const displayPageCount = Math.max(filteredPageCount, page + 1);
  const filtersActive = query.trim() !== "" || modeFilter !== "all" || ownershipFilter !== "all" || keyFilter !== "all";
  const resultSummary = filtersActive
    ? `${filteredSkins.length.toLocaleString()} matching · ${skins.length.toLocaleString()} of ${total.toLocaleString()} skins loaded`
    : `${visibleSkins.length.toLocaleString()} shown · ${skins.length.toLocaleString()} of ${total.toLocaleString()} skins loaded`;

  const availableKeys = useMemo(() => {
    const keys = new Set<number>();
    for (const skin of skins) for (const key of skinKeys(skin)) keys.add(key);
    return Array.from(keys).sort((a, b) => a - b);
  }, [skins]);

  const openPhoto = useCallback((shots: SkinScreenshot[], index: number, title: string) => {
    if (!shots.length) return;
    setPhotoPreview({ shots, index: Math.max(0, Math.min(index, shots.length - 1)), title });
  }, []);

  const handleSearch = useCallback((event: React.FormEvent) => {
    event.preventDefault();
    void runSearch(query, sort);
  }, [query, runSearch, sort]);

  const searchForPlayer = useCallback((playerQuery: string) => {
    setQuery(playerQuery);
    void runSearch(playerQuery, sort);
  }, [runSearch, sort]);

  const changeSort = useCallback((nextSort: SortMode) => {
    setSort(nextSort);
    void runSearch(query, nextSort);
  }, [query, runSearch]);

  const downloadVariant = useCallback(async (file: SkinFile, variant: number) => {
    if (!detail) return;
    const key = `${file.checksum}:${variant}`;
    const request: SkinDownloadRequest = {
      id: detail.id,
      name: detail.name,
      version: detail.version,
      checksum: file.checksum,
      fileName: file.name,
      google: file.google,
      mega: file.mega,
      mediafire: file.mediafire,
    };
    setDownloadingKey(key);
    setLastDownload(null);
    try {
      const started = await window.electron.startSkinDownload(request, variant);
      if (!started.ok) {
        const message = started.message || "Could not start this skin download.";
        setLastDownload({ ok: false, message });
        toast.error(message);
        return;
      }
      await refreshSkinLibrary();
      toast.info(`Added ${started.filename} to Downloads. Downloading now…`);
      const result = await window.electron.downloadSkin(request, variant);
      setLastDownload(result);
      if (result.ok) {
        toast.success(`Saved ${result.filename} to osu! Skins`);
        await refreshSkinLibrary();
      } else toast.error(result.message || "Could not download this skin.");
    } catch (downloadError) {
      const message = getErrorMessage(downloadError, "Could not download this skin.");
      setLastDownload({ ok: false, message });
      toast.error(message);
      await refreshSkinLibrary();
    } finally {
      setDownloadingKey("");
    }
  }, [detail, refreshSkinLibrary]);

  const installLastDownload = useCallback(async () => {
    if (!lastDownload?.ok || !lastDownload.path) return;
    try {
      const installed = await window.electron.installSkin(lastDownload.path);
      if (!installed.ok || !installed.installedName) {
        toast.error(installed.message || "Could not install this skin in osu!.");
        return;
      }
      const activated = await window.electron.activateSkin(installed.installedName);
      if (!activated.ok) {
        toast.error(`Installed ${installed.installedName}, but it could not be set as the active osu! skin. ${activated.message || ""}`.trim());
      } else {
        toast.success(`Installed ${installed.installedName} and set it as the active osu! skin.`);
      }
      await refreshSkinLibrary();
    } catch (installError) {
      toast.error(installError instanceof Error ? installError.message : "Could not install this skin in osu!.");
    }
  }, [lastDownload, refreshSkinLibrary]);

  const showLastInFolder = useCallback(async () => {
    if (!lastDownload?.ok || !lastDownload.path) return;
    const result = await window.electron.showSkinInFolder(lastDownload.path);
    if (result.ok) toast.success("Opened osu! Skins folder.");
    else toast.error(result.message || "Could not show this skin in the folder.");
  }, [lastDownload]);

  const detailOwnership = detail ? ownershipOf(detail) : null;
  const detailMissingText = detailOwnership && detailOwnership.total > 0
    ? detailOwnership.owned >= detailOwnership.total
      ? "All variants installed"
      : `Missing variants: ${(detailOwnership.total - detailOwnership.owned).toLocaleString()} / ${detailOwnership.total.toLocaleString()}`
    : null;
  const activePlayerQuery = popularPlayers.find((player) => player.query === query.trim().toLowerCase())?.query || "";

  return (
    <div className="flex flex-col gap-5">
      <header className={`glass-panel relative overflow-hidden rounded-3xl border-white/[0.1] p-6 ${pageHeaderTint} sm:p-8`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-7 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <IconFrame size="lg"><ImageIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>osu! Skin Browser</p>
              <h1 className="mt-1 text-3xl font-black tracking-tight text-white sm:text-4xl">Skins</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">Search, preview, and download skins straight into your osu! Skins folder.</p>
            </div>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 xl:w-auto xl:min-w-[480px] xl:grid-cols-4">
            <MiniStat label="Catalog" value={total.toLocaleString()} />
            <MiniStat label="Loaded" value={skins.length.toLocaleString()} />
            <MiniStat label="Installed" value={skinLibrary.installedCount.toLocaleString()} />
            <MiniStat label="Active skin" value={skinLibrary.activeSkinName || "None"} />
          </div>
        </div>
        <div className="relative mt-6 flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="h-px w-6 bg-[rgba(244,114,182,0.65)]" />
            <p className="text-xs text-slate-400">Previews and downloads stay inside the app; installing sets the skin as active automatically.</p>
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
            <IconFrame tone="neutral"><SearchIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>Discover</p>
              <h2 className="mt-1 text-xl font-bold text-white">Browse the skin catalog</h2>
              <p className="mt-1 text-xs leading-5 text-slate-400">Search by name or creator, then narrow by mode, ownership, and mania keys.</p>
            </div>
          </div>
          <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 font-mono text-[10px] text-slate-500">{filtersActive ? "Filters on" : "All skins"}</span>
        </div>
        <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
          <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <IconFrame size="sm" tone="neutral"><SearchIcon /></IconFrame>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Search skins</p>
              </div>
              <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">01</span>
            </div>
            <form onSubmit={handleSearch} className="mt-3 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" fontSize="small" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search skins by name, creator, or keyword"
              className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-3 pl-10 pr-4 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/30 focus:bg-white/[0.06]"
            />
          </div>
          <button type="submit" disabled={loading} className={`${glassButtonClass} px-5 py-3 text-sm`}>
            <IconFrame size="sm"><SearchIcon /></IconFrame>
            {loading ? "Searching…" : "Search"}
          </button>
          <button type="button" onClick={() => void runSearch(query, sort)} disabled={loading} className="btn-icon" title="Refresh results" aria-label="Refresh results">
            <IconFrame size="sm" tone="neutral"><RefreshIcon className={loading ? "animate-spin" : ""} /></IconFrame>
          </button>
            </form>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IconFrame size="sm" tone="neutral"><SortIcon /></IconFrame>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Sort skins</p>
                </div>
                <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">02</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
              {sortOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={sort === option.id}
                  onClick={() => changeSort(option.id)}
                  disabled={loading}
                  className={`${largeChipClass(sort === option.id)} disabled:opacity-50`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
            <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IconFrame size="sm" tone="neutral"><AppsIcon /></IconFrame>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Game mode</p>
                </div>
                <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">03</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
              {modeOptions.map((option) => (
                <button
                  key={String(option.id)}
                  type="button"
                  aria-pressed={modeFilter === option.id}
                  onClick={() => changeModeFilter(option.id)}
                  className={chipClass(modeFilter === option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <IconFrame size="sm" tone="neutral"><CheckCircleOutlineIcon /></IconFrame>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Ownership</p>
              </div>
              <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">04</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
            {([
              { id: "all", label: "All skins" },
              { id: "owned", label: "Owned" },
              { id: "partial", label: "Partial" },
              { id: "not_owned", label: "Not owned" },
            ] as Array<{ id: OwnershipFilter; label: string }>).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={ownershipFilter === option.id}
                onClick={() => changeOwnershipFilter(option.id)}
                className={chipClass(ownershipFilter === option.id)}
              >
                {option.label}
                {option.id === "owned" && <span className="ml-1 opacity-70">{ownedLoadedCount}</span>}
                {option.id === "partial" && <span className="ml-1 opacity-70">{partialLoadedCount}</span>}
              </button>
            ))}
          </div>
        </div>

          <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <IconFrame size="sm" tone="neutral"><PeopleIcon /></IconFrame>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Popular players</p>
              </div>
              <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">05</span>
            </div>
            <select
              value={activePlayerQuery}
              onChange={(event) => searchForPlayer(event.target.value)}
              disabled={loading}
              aria-label="Popular player filter"
              className="mt-3 w-full rounded-xl border border-white/10 bg-slate-900/80 px-3 py-2 text-sm text-white outline-none transition focus:border-[rgba(244,114,182,0.4)] disabled:opacity-50 sm:w-72"
            >
              <option value="">All players</option>
              {popularPlayers.map((player) => (
                <option key={player.query} value={player.query}>{player.label}</option>
              ))}
            </select>
          </div>
        </div>

        {availableKeys.length > 0 && (
          <div className="mt-4 rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <IconFrame size="sm" tone="neutral"><AppsIcon /></IconFrame>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Mania key count</p>
              </div>
              <span className="font-mono text-[9px] font-bold tracking-wider text-slate-600">06</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={keyFilter === "all"}
                onClick={() => changeKeyFilter("all")}
                className={chipClass(keyFilter === "all")}
              >
                All
              </button>
              {availableKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={keyFilter === key}
                  onClick={() => changeKeyFilter(key)}
                  className={chipClass(keyFilter === key)}
                >
                  {key}K
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {error && (
        <div role="alert" className="glass-panel rounded-2xl border border-[rgba(248,113,113,0.2)] bg-[rgba(239,68,68,0.06)] p-4 text-sm text-[#fecaca]">
          {error}
          <button type="button" onClick={() => void runSearch(query, sort)} className="ml-3 text-xs font-semibold text-[#FF9CC2] hover:text-white">Try again</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
        <section ref={resultsRef} className="glass-panel relative overflow-hidden rounded-3xl border-white/[0.08] p-4 sm:p-5">
          <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgba(244,114,182,0.45)] to-transparent" />
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <IconFrame tone="neutral"><ImageIcon /></IconFrame>
              <div className="min-w-0">
                <p className={labelClass}>Catalog</p>
                <h2 className="mt-1 text-base font-bold text-white">Skin results</h2>
                <p
                  className="mt-0.5 text-xs text-slate-500"
                  title={filtersActive ? "Matches among loaded skins; use Next or Load all to check more." : undefined}
                >
                  {resultSummary}
                </p>
                <p className="mt-1 text-[10px] text-slate-600">←/→ move · Enter preview · Esc closes enlarged photo</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={goPreviousPage}
                disabled={showAll || page === 0 || loading || loadingMore || loadingAll}
                className={glassButtonClass}
                aria-label="Previous page of skins"
              >
                <ChevronLeftIcon fontSize="small" /> Previous
              </button>
              <button
                type="button"
                onClick={() => void goNextPage()}
                disabled={showAll || loading || loadingMore || loadingAll || (!hasMore && (page + 1) * pageSize >= filteredSkins.length)}
                className={glassButtonClass}
                aria-label="Next page of skins"
              >
                {loadingMore ? `Loading ${skins.length} / ${total}…` : "Next"} <ChevronRightIcon fontSize="small" />
              </button>
              {(loadingMore || loadingAll) && (
                <button
                  type="button"
                  onClick={cancelLoading}
                  className="inline-flex items-center gap-1 rounded-xl border border-[rgba(248,113,113,0.28)] bg-[rgba(239,68,68,0.08)] px-3 py-2 text-xs font-semibold text-[#fecaca] transition hover:bg-[rgba(239,68,68,0.14)]"
                  aria-label="Cancel skin loading"
                >
                  <CloseIcon fontSize="small" /> Cancel
                </button>
              )}
            </div>
          </div>

          {loading && !skins.length && <div className="py-16 text-center text-sm text-slate-400 animate-pulse">Searching skins…</div>}
          {!loading && !filteredSkins.length && !error && (
            <div className="py-16 text-center text-sm text-slate-500">No skins match the current filters.</div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {visibleSkins.map((skin, index) => {
              const selected = selectedId === skin.id;
              const activeSkin = isActiveSkin(skin);
              const ownership = ownershipOf(skin);
              return (
                <button
                  key={skinId(skin)}
                  ref={(element) => { cardRefs.current[index] = element; }}
                  data-skin-result="true"
                  type="button"
                  onClick={() => { setFocusedIndex(index); selectSkin(skin); }}
                  className={`group relative overflow-hidden rounded-2xl border text-left transition-all ${focusedIndex === index ? "ring-2 ring-[rgba(244,114,182,0.55)]" : ""} ${selected ? "border-[rgba(244,114,182,0.42)] bg-[rgba(244,114,182,0.05)] shadow-[0_12px_36px_rgba(0,0,0,.35)]" : "border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent hover:border-[rgba(244,114,182,0.28)] hover:bg-white/[0.05]"}`}
                >
                  {selected && <span className="absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-[rgba(244,114,182,0.8)] to-transparent" />}
                  <div className="relative h-36 overflow-hidden bg-slate-900">
                    <SkinCardImage skin={skin} />
                    <span className="absolute left-2 top-2 rounded-md border border-white/10 bg-black/75 px-2 py-0.5 font-mono text-[10px] font-bold text-white">#{skin.id}</span>
                    {skin.version && <span className="absolute right-2 top-2 rounded-md border border-white/10 bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-[#FF9CC2]">v<HighlightedText text={skin.version} query={query} /></span>}
                    {ownership.status === "owned" && (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-400/15 px-2 py-0.5 text-[10px] font-bold text-emerald-100">
                        <CheckCircleOutlineIcon fontSize="inherit" /> OWNED
                      </span>
                    )}
                    {ownership.status === "partial" && (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md border border-[#FF3D8B]/25 bg-[#FF3D8B]/15 px-2 py-0.5 text-[10px] font-bold text-pink-100">
                        PARTIAL {ownership.owned}/{ownership.total}
                      </span>
                    )}
                    {ownership.status === "installed" && (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md border border-[rgb(var(--accent-500)/0.28)] bg-[rgb(var(--accent-500)/0.18)] px-2 py-0.5 text-[10px] font-bold text-[#FF9CC2]">
                        IN OSU!
                      </span>
                    )}
                  </div>
                  <div className="p-3.5">
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 truncate text-sm font-semibold text-white" title={skin.name}><HighlightedText text={skin.name} query={query} /></p>
                      {activeSkin && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgb(var(--accent-500)/0.28)] bg-[rgb(var(--accent-500)/0.18)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#FF9CC2]">
                          <PlayArrowIcon fontSize="inherit" /> Active
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-400">
                      {skin.creators?.map((creator) => creator.name).join(", ") || "Unknown creator"}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {skinModes(skin).map((mode) => (
                        <span key={mode} className="rounded-md border border-[rgba(167,139,250,0.18)] bg-[rgba(139,92,246,0.1)] px-2 py-0.5 text-[10px] font-semibold text-[#ddd6fe]">
                          {modeLabels[mode] || `Mode ${mode}`}
                        </span>
                      ))}
                      {skinKeys(skin).slice(0, 6).map((key) => (
                        <span key={key} className="rounded-md border border-[rgb(var(--accent-500)/0.18)] bg-[rgb(var(--accent-500)/0.09)] px-2 py-0.5 text-[10px] font-semibold text-[#FF9CC2]">{key}K</span>
                      ))}
                    </div>
                    <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-500">
                      <span>↓ {formatNumber(skin.stats?.downloads)}</span>
                      <span>♥ {formatNumber(skin.stats?.likes)}</span>
                      {skin.stats?.size && <span>{skin.stats.size} MB</span>}
                    </div>
                  </div>
                  <ChevronRightIcon className="absolute right-2 top-1/2 -translate-y-1/2 text-[rgba(244,114,182,0.65)] opacity-0 transition group-hover:opacity-100" fontSize="small" />
                </button>
              );
            })}
          </div>

          {!!skins.length && (
            <div className="mt-4 rounded-2xl border border-white/[0.08] bg-gradient-to-r from-white/[0.03] to-transparent px-3 py-3">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={goPreviousPage}
                  disabled={showAll || page === 0 || loading || loadingMore || loadingAll}
                  className={glassButtonClass}
                  aria-label="Previous page of skins"
                >
                  <ChevronLeftIcon fontSize="small" /> Previous
                </button>
                <span className="min-w-[92px] text-center text-xs font-semibold text-slate-300">
                  {showAll ? `All ${filteredSkins.length.toLocaleString()}` : `Page ${page + 1} / ${displayPageCount}${hasMore ? "+" : ""}`}
                </span>
                <button
                  type="button"
                  onClick={() => void goNextPage()}
                  disabled={showAll || loading || loadingMore || loadingAll || (!hasMore && (page + 1) * pageSize >= filteredSkins.length)}
                  className={glassButtonClass}
                  aria-label="Next page of skins"
                >
                  {loadingMore ? `Loading ${skins.length} / ${total}…` : "Next"} <ChevronRightIcon fontSize="small" />
                </button>
                <div role="group" aria-label="Skins per page" className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
                  <span className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Per page</span>
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <button
                      key={size}
                      type="button"
                      aria-label={`Show ${size} skins per page`}
                      aria-pressed={pageSize === size}
                      onClick={() => changePageSize(size)}
                      disabled={showAll || loading || loadingMore || loadingAll}
                      className={`${chipClass(pageSize === size)} disabled:cursor-not-allowed disabled:opacity-40`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  disabled={showAll || !hasMore || loading || loadingMore || loadingAll}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {loadingAll ? `Loading all ${skins.length} / ${total}…` : `Load all skins (${total.toLocaleString()})`}
                </button>
                {(loadingMore || loadingAll) && (
                  <button
                    type="button"
                    onClick={cancelLoading}
                    className="inline-flex items-center gap-1 rounded-xl border border-[rgba(248,113,113,0.28)] bg-[rgba(239,68,68,0.08)] px-3 py-2 text-xs font-semibold text-[#fecaca] transition hover:bg-[rgba(239,68,68,0.14)]"
                    aria-label="Cancel skin loading"
                  >
                    <CloseIcon fontSize="small" /> Cancel
                  </button>
                )}
                {showAll && (
                  <button
                    type="button"
                    onClick={() => { setShowAll(false); setPage(0); }}
                    className={glassButtonClass}
                  >
                    Back to pages
                  </button>
                )}
                {!hasMore && !showAll && <span className="text-[11px] font-semibold text-[#6ee7b7]">All skins loaded</span>}
              </div>
              {!hasMore && showAll && <p className="mt-2 text-center text-[11px] text-[#6ee7b7]">All {filteredSkins.length.toLocaleString()} skins are loaded and shown.</p>}
            </div>
          )}
        </section>

        <section ref={previewRef} className="glass-panel relative flex max-h-[calc(100vh-140px)] min-h-[520px] scroll-mt-6 flex-col overflow-hidden rounded-3xl border-white/[0.08]">
          <span className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-[rgba(244,114,182,0.5)] to-transparent" />
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5">
            <div className="min-w-0">
              <p className={labelClass}>Preview & download</p>
              <div className="flex items-center gap-2">
                <h2 className="min-w-0 truncate text-base font-bold text-white">
                  {detail ? (
                    <>
                      <HighlightedText text={detail.name} query={query} />
                      {!!detail.version && <> v<HighlightedText text={detail.version} query={query} /></>}
                    </>
                  ) : "Select a skin"}
                </h2>
                {detail && isActiveSkin(detail) && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgb(var(--accent-500)/0.28)] bg-[rgb(var(--accent-500)/0.18)] px-2 py-0.5 text-[9px] font-bold uppercase text-[#FF9CC2]">
                    <PlayArrowIcon fontSize="inherit" /> Active in osu!
                  </span>
                )}
              </div>
              {!!detail?.creators?.length && (
                <p className="truncate text-[11px] text-slate-400">
                  by <HighlightedText text={detail.creators.map((creator) => creator.name).join(", ")} query={query} />
                </p>
              )}
              {(detailMissingText || !!detail?.stats?.downloads || !!detail?.stats?.likes) && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {detailMissingText && (
                    <span
                      title="Variants of this skin that are not in your osu! Skins folder"
                      className={`rounded-lg border px-2 py-1 font-mono text-[10px] ${detailOwnership?.owned === detailOwnership?.total ? "border-[rgba(110,231,183,0.25)] bg-[rgba(16,185,129,0.08)] text-[#6ee7b7]" : "border-[rgba(244,114,182,0.3)] bg-[rgba(244,114,182,0.08)] text-[#f9a8d4]"}`}
                    >
                      {detailMissingText}
                    </span>
                  )}
                  {!!detail?.stats?.downloads && <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-slate-400">↓ {formatNumber(detail.stats.downloads)}</span>}
                  {!!detail?.stats?.likes && <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-[10px] text-slate-400">♥ {formatNumber(detail.stats.likes)}</span>}
                </div>
              )}
            </div>
            {selectedId !== null && (
              <button type="button" onClick={() => { setSelectedId(null); setDetail(null); setActiveScreenshot(null); setPhotoPreview(null); }} className="btn-icon" aria-label="Close skin preview" title="Close preview">
                <IconFrame size="sm" tone="neutral"><CloseIcon /></IconFrame>
              </button>
            )}
          </div>

          {detailLoading && <div className="flex flex-1 items-center justify-center text-sm text-slate-400 animate-pulse">Loading skin…</div>}
          {detailError && <div className="m-4 rounded-2xl border border-[rgba(248,113,113,0.2)] bg-[rgba(239,68,68,0.06)] p-4 text-sm text-[#fecaca]">{detailError}</div>}
          {!selectedId && !detailLoading && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-slate-500">
              <IconFrame size="lg" tone="neutral"><ImageIcon /></IconFrame>
              <p className="text-sm">Choose a skin to see screenshots, details, and direct downloads. Click any photo to enlarge it.</p>
            </div>
          )}

          {detail && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-black/25 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                <button
                  type="button"
                  onClick={() => {
                    const shots = detail.screenshots || [];
                    if (!shots.length) return;
                    const current = activeScreenshot ? shots.indexOf(activeScreenshot) : -1;
                    openPhoto(shots, current, detail.name);
                  }}
                  className="relative flex h-56 w-full items-center justify-center bg-slate-900 sm:h-64"
                  title="Click to enlarge"
                >
                  {activeScreenshot ? (
                    <SkinScreenshotImage checksum={activeScreenshot.checksum} size="lg" className="h-full w-full object-contain" alt={activeScreenshot.title || detail.name} />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-600"><ImageIcon fontSize="large" /></div>
                  )}
                  {!!detail.screenshots?.length && (
                    <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[10px] font-semibold text-white">
                      <ZoomInIcon fontSize="inherit" /> Click to enlarge
                    </span>
                  )}
                </button>
                {!!detail.screenshots?.length && (
                  <div className="flex gap-2 overflow-x-auto border-t border-white/10 p-2.5 scrollbar-thin">
                    {detail.screenshots.map((shot, index) => (
                      <button
                        key={`${shot.checksum}-${index}`}
                        type="button"
                        onClick={() => {
                          setActiveScreenshot(shot);
                          openPhoto(detail.screenshots || [], index, detail.name);
                        }}
                        title={shot.title || `Screenshot ${index + 1} — click to enlarge`}
                        className={`h-14 w-24 shrink-0 overflow-hidden rounded-lg border transition ${activeScreenshot === shot ? "border-[rgba(244,114,182,0.6)] ring-1 ring-[rgba(244,114,182,0.4)]" : "border-white/10 opacity-70 hover:opacity-100"}`}
                      >
                        <SkinScreenshotImage checksum={shot.checksum} size="xs" className="h-full w-full object-cover" alt={shot.title || ""} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold ${
                  detailOwnership?.status === "owned"
                    ? "border-[rgba(110,231,183,0.22)] bg-[rgba(16,185,129,0.1)] text-[#a7f3d0]"
                    : detailOwnership?.status === "partial" || detailOwnership?.status === "installed"
                      ? "border-[rgba(255,61,139,0.22)] bg-[rgba(255,61,139,0.1)] text-[#FFB7D2]"
                      : "border-white/10 bg-white/[0.03] text-slate-300"
                }`}>
                  <CheckCircleOutlineIcon fontSize="inherit" />
                  {detailOwnership?.status === "owned"
                    ? "Owned"
                    : detailOwnership?.status === "partial"
                      ? `Partial ${detailOwnership.owned}/${detailOwnership.total}`
                      : detailOwnership?.status === "installed"
                        ? "In osu!"
                        : "Not owned"}
                </span>
                {skinModes(detail).map((mode) => (
                  <span key={mode} className="rounded-md border border-[rgba(167,139,250,0.18)] bg-[rgba(139,92,246,0.1)] px-2 py-1 font-semibold text-[#ddd6fe]">{modeLabels[mode] || `Mode ${mode}`}</span>
                ))}
                {skinKeys(detail).map((key) => (
                  <span key={key} className="rounded-md border border-[rgb(var(--accent-500)/0.18)] bg-[rgb(var(--accent-500)/0.09)] px-2 py-1 font-semibold text-[#FF9CC2]">{key}K</span>
                ))}
                <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-slate-300">↓ {formatNumber(detail.stats?.downloads)} downloads</span>
                <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 font-mono text-slate-300">♥ {formatNumber(detail.stats?.likes)} likes</span>
              </div>

              {detail.description && (
                <p className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent p-3 text-xs leading-relaxed text-slate-300 scrollbar-thin">
                  <HighlightedText text={detail.description} query={query} />
                </p>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between gap-2 border-b border-white/[0.07] pb-2">
                  <div className="flex items-center gap-2">
                    <IconFrame size="sm" tone="neutral"><DownloadIcon /></IconFrame>
                    <p className="text-xs font-bold text-white">Download files</p>
                  </div>
                  <p className="text-[10px] text-slate-500">Saved directly to osu! Skins</p>
                </div>
                <div className="space-y-2.5">
                  {detail.files?.map((file, fileIndex) => {
                    const flags = hostFlags(file, 0);
                    return (
                      <div key={`${file.checksum}-${fileIndex}`} className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.04)]">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-white" title={file.name}>{file.name}</p>
                            <p className="mt-1 text-[10px] text-slate-500">
                              {formatSize(file.size?.osk)} {file.size?.osk ? "osk" : ""}
                              {!!file.mega?.[0] && " · MEGA"}
                              {!!file.google?.[0] && " · Google Drive"}
                              {!!file.mediafire?.[0] && " · MediaFire"}
                            </p>
                          </div>
                          {!!flags.length && <span className="shrink-0 rounded-md border border-[rgba(110,231,183,0.22)] bg-[rgba(16,185,129,0.1)] px-2 py-0.5 text-[10px] font-semibold text-[#a7f3d0]">Available</span>}
                        </div>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {variantOptions.map((variant) => {
                            if (!variantAvailable(file, variant.index)) return null;
                            const size = Number(file.size?.[variant.sizeKey] || 0);
                            const key = `${file.checksum}:${variant.index}`;
                            const ownedKey = skinVariantKey(detail.id, file.checksum, variant.index);
                            if (detailOwnership?.ownedKeys.has(ownedKey)) {
                              return (
                                <span
                                  key={variant.index}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(110,231,183,0.24)] bg-[rgba(16,185,129,0.1)] px-3 py-1.5 text-[11px] font-semibold text-[#a7f3d0]"
                                >
                                  <CheckCircleOutlineIcon fontSize="inherit" /> {variant.label} installed
                                </span>
                              );
                            }
                            const active = downloadingKey === key;
                            return (
                              <button
                                key={variant.index}
                                type="button"
                                disabled={!!downloadingKey}
                                onClick={() => void downloadVariant(file, variant.index)}
                                className={`${glassButtonClass} disabled:opacity-50`}
                              >
                                <DownloadIcon className={active ? "animate-bounce" : ""} fontSize="inherit" />
                                {active ? "Downloading…" : `${variant.label} · ${formatSize(size)}`}
                              </button>
                            );
                          })}
                        </div>
                        {(!!fileModes(file).length || !!fileKeys(file).length) && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {fileModes(file).map((mode) => <span key={mode} className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-slate-400">{modeLabels[mode] || `Mode ${mode}`}</span>)}
                            {fileKeys(file).map((key) => <span key={key} className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-slate-400">{key}K</span>)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!detail.files?.length && <p className="text-xs text-slate-500">No download files are listed for this skin.</p>}
                </div>
              </div>

              {lastDownload && (
                <div className={`rounded-2xl border p-3 text-xs ${lastDownload.ok ? "border-[rgba(110,231,183,0.22)] bg-[rgba(16,185,129,0.07)] text-[#d1fae5]" : "border-[rgba(248,113,113,0.2)] bg-[rgba(239,68,68,0.06)] text-[#fecaca]"}`}>
                  {lastDownload.ok ? (
                    <>
                      <p className="font-semibold">Saved via {lastDownload.host}</p>
                      <p className="mt-1 break-all text-[10px] opacity-80">{lastDownload.path}</p>
                      {!!lastDownload.path && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" onClick={() => void installLastDownload()} className={glassButtonClass}><PlayArrowIcon fontSize="inherit" /> Install</button>
                          <button type="button" onClick={() => void showLastInFolder()} className={glassButtonClass}>Show in folder</button>
                          <Link to="/downloads" className={glassButtonClass}><ArrowBackIcon fontSize="inherit" /> Open Downloads</Link>
                        </div>
                      )}
                    </>
                  ) : (
                    <p>{lastDownload.message}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {photoPreview && (
        <PhotoLightbox
          shots={photoPreview.shots}
          index={photoPreview.index}
          title={photoPreview.title}
          onClose={() => setPhotoPreview(null)}
          onIndex={(index) => setPhotoPreview((previous) => previous ? { ...previous, index } : previous)}
        />
      )}
    </div>
  );
};
