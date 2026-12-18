import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { useStatus } from "../context/StatusProvider";
import { useDownload } from "../context/DownloadProvider";
import { useSettings } from "../context/SettingsProvider";
import { useStickyState } from "../hooks/useStickyState";
import { useVideoModes } from "../components/VideoModePicker";
import {
  adjustedStats,
  FarmRecommendation,
  loadFarmIndex,
  recommendFarmSets,
} from "../lib/farmIndex";
import type { OsuProfile, OsuProfileScore } from "../../app/ipc/osuProfile";
import { Temporary } from "../components/Temporary";
import { glassButtonClass, IconFrame, labelClass } from "../components/util/ModernUI";
import { WhatsNewModal } from "../components/WhatsNewModal";

type HomeMap = {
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
};

type HomeSearchSort = "favourites" | "plays" | "updated" | "ranked";

type PaletteCommand = {
  id: string;
  label: string;
  description: string;
  group: "Navigate" | "Search" | "Actions" | "Skin";
  keywords: string;
  emoji: string;
  run: () => void;
};

type PpTrendPoint = { at: number; pp: number };

const PROFILE_MODES = [
  { value: 0, label: "osu!", emoji: "🎯" },
  { value: 1, label: "Taiko", emoji: "🥁" },
  { value: 2, label: "Catch", emoji: "🧤" },
  { value: 3, label: "Mania", emoji: "🎹" },
];

const SKIN_QUERY_HANDOFF_KEY = "skins-initial-query";
const MAP_FOCUS_SET_KEY = "query-focus-set-id";
const PROFILE_AUTO_REFRESH_MS = 60 * 1000;
const PROFILE_ERROR_BACKOFF_MS = 5 * 60 * 1000;
const PICK_COUNT = 5;
const PICK_MODS = ["NM", "HD", "HR", "DT", "HDDT", "HDHRDT"] as const;
type PickMod = (typeof PICK_MODS)[number];
const LEGACY_KEY_PATTERN = /^[a-f0-9]{40}$/i;
const parseTargetPp = (value: string): number | null => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(20000, Math.max(1, Math.round(parsed)));
};

// ---------- Custom SVG icons ----------
const SidebarHomeIcon = (props: any) => (
  <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);

const SidebarSettingsIcon = (props: any) => (
  <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const SidebarChangelogIcon = (props: any) => (
  <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <polyline points="16 18 22 12 16 6" />
    <polyline points="8 6 2 12 8 18" />
  </svg>
);

const SidebarRefreshIcon = (props: any) => (
  <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M1 4v6h6" />
    <path d="M23 20v-6h-6" />
    <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" />
  </svg>
);

const SidebarRestartIcon = (props: any) => (
  <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
    <path d="M1 4v6h6" />
    <path d="M23 20v-6h-6" />
    <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15" />
  </svg>
);

const fmt = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n || 0);
const formatLength = (seconds: number) => {
  const safe = Math.max(0, Math.round(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
};
const scoreRankLabel = (rank: string) => {
  const value = String(rank || "").toUpperCase();
  if (!value) return "";
  if (value.startsWith("X")) return "SS";
  if (value.startsWith("S")) return "S";
  return /^[A-F]$/.test(value) ? value : "";
};
const openBeatmap = (setId: number) => window.electron.openUrl(`https://osu.ppy.sh/beatmapsets/${setId}`);
const fallbackCover = (setId: number) => `https://b.ppy.sh/thumb/${setId}l.jpg`;
const scoreCover = (setId: number) => `https://assets.ppy.sh/beatmaps/${setId}/covers/card.jpg`;

const parsePlayDate = (value: string) => {
  if (!value) return null;
  const parsed = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatPlayDate = (value: string) => {
  const parsed = parsePlayDate(value);
  return parsed ? parsed.toLocaleDateString() : value;
};

const formatRelativePlayTime = (value: string) => {
  const parsed = parsePlayDate(value);
  if (!parsed) return value;
  const minutes = Math.floor((Date.now() - parsed.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const PpSparkline = ({ points }: { points: PpTrendPoint[] }) => {
  const width = 96;
  const height = 24;
  const padding = 2;
  if (points.length < 2) {
    return (
      <svg aria-label="PP trend today" role="img" viewBox={`0 0 ${width} ${height}`} className="h-6 w-24">
        <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="rgba(148,163,184,.35)" strokeWidth="1.5" />
      </svg>
    );
  }
  const values = points.map((point) => point.pp);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const coordinates = points.map((point, index) => [
    padding + (index / (points.length - 1)) * (width - padding * 2),
    height - padding - ((point.pp - min) / range) * (height - padding * 2),
  ]);
  const polyline = coordinates.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const last = coordinates[coordinates.length - 1];
  return (
    <svg aria-label="PP trend today" role="img" viewBox={`0 0 ${width} ${height}`} className="h-6 w-24">
      <polyline points={polyline} fill="none" stroke="rgb(var(--accent-500) / .9)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2" fill="rgb(var(--accent-500))" />
    </svg>
  );
};

type SidebarItemProps = {
  icon: React.FC<any>;
  label: string;
  active?: boolean;
  onClick: () => void;
  badge?: number;
};

const SidebarItem = ({ icon: Icon, label, active = false, onClick, badge }: SidebarItemProps) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center gap-4 px-5 py-4 text-sm font-medium transition-all duration-200 hover:bg-white/10 border-r-2 border-transparent ${active ? "bg-blue-500/10 text-blue-300 border-blue-400/30 shadow-[0_0_20px_rgb(var(--accent-500)/.15)]" : "text-slate-400 hover:text-slate-200"}`}
  >
    <Icon className={`shrink-0 ${active ? "text-blue-300" : "text-slate-500"}`} />
    <span>{label}</span>
    {badge !== undefined && (
      <span className="ml-auto w-6 h-2.5 rounded-full bg-red-500 text-[10px] text-white font-bold flex items-center justify-center px-1">{badge}</span>
    )}
  </button>
);

export const Home = () => {
  const navigate = useNavigate();
  const { online, metrics, loading: statusLoading } = useStatus();
  const { downloads } = useDownload();
  const { settings, setOsuClientMode, logoutOsuAccount } = useSettings();
  const legacyKeyReady = LEGACY_KEY_PATTERN.test(String(settings.osuApiKey || "").trim());
  const [maps, setMaps] = useState<{ popular: HomeMap[]; played: HomeMap[]; recent: HomeMap[] }>({ popular: [], played: [], recent: [] });
  const [homeCoverVisit, setHomeCoverVisit] = useState(0);
  const [homeCoverImages, setHomeCoverImages] = useState<string[]>([]);
  const [mapsError, setMapsError] = useState<string | null | boolean>(null);
  const [ownedMapCount, setOwnedMapCount] = useState<number | null>(null);
  const [savedMapCount, setSavedMapCount] = useState<number | null>(null);
  const [ownedMapError, setOwnedMapError] = useState<string | null>(null);
  const [savedMapError, setSavedMapError] = useState<string | null>(null);
  const [homeSearchError, setHomeSearchError] = useState<string | null>(null);
  const [confirmCleanDownloads, setConfirmCleanDownloads] = useState(false);
  const [cleaningDownloads, setCleaningDownloads] = useState(false);
  const [retryingDownloadId, setRetryingDownloadId] = useState<string | null>(null);
  const [downloadActionError, setDownloadActionError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteText, setPaletteText] = useState("");
  const [paletteIndex, setPaletteIndex] = useState(0);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const [speedHistory, setSpeedHistory] = useState<number[]>([]);
  const speedRef = useRef(0);
  const [osuProfile, setOsuProfile] = useState<OsuProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [profileRefreshing, setProfileRefreshing] = useState(false);
  const [loggingOutProfile, setLoggingOutProfile] = useState(false);
  const [storedOsuMode, setOsuMode] = useStickyState<number>(0, "osu-profile-mode");
  const [ppHistory, setPpHistory] = useStickyState<Record<string, PpTrendPoint[]>>({}, "osu-profile-pp-history");
  const profileRequestRef = useRef(0);
  const silentProfileRequestRef = useRef(0);
  const profileRetryAtRef = useRef(0);
  const loadedProfileKeyRef = useRef("");
  const osuMode = PROFILE_MODES.some((mode) => mode.value === storedOsuMode) ? storedOsuMode : 0;
  const { modeForSet } = useVideoModes();

  const [playPicks, setPlayPicks] = useState<FarmRecommendation[]>([]);
  const [storedPickMod, setPickMod] = useStickyState<string>("NM", "home-next-pick-mod");
  const pickMod: PickMod = PICK_MODS.includes(storedPickMod as PickMod) ? storedPickMod as PickMod : "NM";
  const [storedTargetPp, setTargetPp] = useStickyState<string>("", "home-next-pick-target-pp");
  const manualTargetPp = parseTargetPp(storedTargetPp);
  const targetLabel = manualTargetPp ? `${manualTargetPp} pp` : "your best plays";
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const [ownedSetIds, setOwnedSetIds] = useState<Set<number>>(new Set());
  const [queuedPickIds, setQueuedPickIds] = useState<Set<number>>(new Set());
  const [openingPickIds, setOpeningPickIds] = useState<Set<number>>(new Set());
  const [autoPlayActive, setAutoPlayActive] = useState(false);
  const autoPlayRef = useRef<Map<number, FarmRecommendation>>(new Map());

  // Consume the metrics already held by StatusProvider; this adds no polling or request.
  const serverActiveDownloads = useMemo(
    () => (metrics?.Download?.CurrentDownloads ?? []).filter((item) => item.Active).length,
    [metrics],
  );
  const serverCatalogSize = useMemo(() => {
    const db = metrics?.Database;
    if (!db) return 0;
    return db.NumberStoredRanked + db.NumberStoredLoved + db.NumberStoredUnranked;
  }, [metrics]);

  useEffect(() => {
    let visit = 1;
    try {
      const previous = Number(window.sessionStorage.getItem("home-cover-visit") || "0");
      visit = Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1;
      window.sessionStorage.setItem("home-cover-visit", String(visit));
    } catch {
      visit = Date.now();
    }
    setHomeCoverVisit(visit);
  }, []);

  useEffect(() => {
    let active = true;
    window.electron.getOwnedBeatmapIds()
      .then((ids) => {
        if (!active) return;
        const set = new Set(ids);
        setOwnedMapCount(set.size);
        setOwnedSetIds(set);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setOwnedMapCount(null);
        setOwnedMapError(error instanceof Error ? error.message : String(error));
      });

    try {
      const raw = window.localStorage.getItem("home-saved-beatmap-sets");
      const ids: unknown = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(ids) || ids.some((id) => !Number.isFinite(id) || id <= 0)) {
        throw new Error("Saved map list has an invalid format.");
      }
      setSavedMapCount(new Set(ids).size);
    } catch (error) {
      setSavedMapCount(null);
      setSavedMapError(error instanceof Error ? error.message : String(error));
    }

    return () => { active = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await window.electron.getOsuHomeMaps();
        if (alive && res) {
          setMaps({
            popular: Array.isArray(res.popular) ? res.popular : [],
            played: Array.isArray(res.played) ? res.played : [],
            recent: Array.isArray(res.recent) ? res.recent : [],
          });
          setMapsError(null);
        }
      } catch (error) {
        if (alive) {
          setMaps({ popular: [], played: [], recent: [] });
          setMapsError(error instanceof Error ? error.message : String(error));
        }
      }
    };
    load();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!homeCoverVisit) return;

    const coversBySet = new Map<number, string>();
    const seenCoverUrls = new Set<string>();
    [...maps.recent, ...maps.popular, ...maps.played].forEach((map) => {
      if (map.cover && !seenCoverUrls.has(map.cover)) {
        coversBySet.set(map.setId, map.cover);
        seenCoverUrls.add(map.cover);
      }
    });
    const covers = Array.from(coversBySet.entries());
    if (!covers.length) {
      setHomeCoverImages([]);
      return;
    }

    for (let index = covers.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [covers[index], covers[swapIndex]] = [covers[swapIndex], covers[index]];
    }

    let previousSetIds: number[] = [];
    try {
      const savedSetIds: unknown = JSON.parse(window.sessionStorage.getItem("home-last-cover-set-ids") || "[]");
      if (Array.isArray(savedSetIds) && savedSetIds.every((id) => Number.isSafeInteger(id) && id > 0)) {
        previousSetIds = savedSetIds;
      }
    } catch {
      previousSetIds = [];
    }

    const selected = covers.filter(([setId]) => !previousSetIds.includes(setId)).slice(0, 5);
    if (selected.length < 5) {
      const selectedSetIds = new Set(selected.map(([setId]) => setId));
      selected.push(...covers.filter(([setId]) => !selectedSetIds.has(setId)).slice(0, 5 - selected.length));
    }

    setHomeCoverImages(selected.map(([, cover]) => cover));
    try {
      window.sessionStorage.setItem("home-last-cover-set-ids", JSON.stringify(selected.map(([setId]) => setId)));
    } catch {
      // Keep the randomized covers even when session storage is unavailable.
    }
  }, [maps, homeCoverVisit]);

  const downloaded = useMemo(() => downloads.reduce((acc: number, d: { completed?: number }) => acc + (d.completed || 0), 0), [downloads]);
  const queuedDownloads = downloads.reduce(
    (acc, d) => acc + Math.max(0, d.all - d.completed - d.failed - d.skipped),
    0,
  );
  const activeDownloads = downloads.filter(
    (download) => download.all > download.completed + download.failed + download.skipped,
  );
  const downloadSpeed = activeDownloads.reduce(
    (speed, download) => speed + (download.paused ? 0 : download.speed),
    0,
  );
  const cleanableDownloads = downloads.filter(
    (download) => download.all > 0 &&
      download.failed === 0 &&
      download.all <= download.completed + download.skipped,
  );
  const failedDownloads = downloads.reduce((acc, download) => acc + (download.failed || 0), 0);

  speedRef.current = downloadSpeed;
  useEffect(() => {
    const timer = window.setInterval(() => {
      setSpeedHistory((previous) => [...previous.slice(-47), speedRef.current]);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadOsuProfile = async (force = false, mode = osuMode, silent = false) => {
    const visibleRequestAtStart = profileRequestRef.current;
    const requestId = silent
      ? ++silentProfileRequestRef.current
      : ++profileRequestRef.current;

    if (!silent) {
      if (force) setProfileRefreshing(true);
      else setProfileLoading(true);
      setProfileError("");
    }

    const isCurrent = () => silent
      ? requestId === silentProfileRequestRef.current && profileRequestRef.current === visibleRequestAtStart
      : requestId === profileRequestRef.current;

    try {
      const result = await window.electron.getOsuProfile(force, mode);
      if (!isCurrent()) return;
      if (result.ok) {
        profileRetryAtRef.current = 0;
        setProfileError("");
        setOsuProfile(result.profile);
        const now = Date.now();
        const dayStart = new Date(now);
        dayStart.setHours(0, 0, 0, 0);
        setPpHistory((previous) => {
          const key = String(mode);
          const existing = (previous[key] || []).filter((point) => point.at >= dayStart.getTime());
          const next = [...existing, { at: now, pp: Math.round(result.profile.pp * 100) / 100 }].slice(-48);
          return { ...previous, [key]: next };
        });
      } else {
        profileRetryAtRef.current = Date.now() + PROFILE_ERROR_BACKOFF_MS;
        // Background refreshes never hide a working profile or flash a spinner.
        if (!silent) {
          setOsuProfile(null);
          setProfileError(result.error);
        }
      }
    } catch (error) {
      if (!isCurrent()) return;
      profileRetryAtRef.current = Date.now() + PROFILE_ERROR_BACKOFF_MS;
      if (!silent) {
        const raw = error instanceof Error ? error.message : String(error);
        setOsuProfile(null);
        setProfileError(raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, ""));
      }
    } finally {
      if (!silent && requestId === profileRequestRef.current) {
        setProfileLoading(false);
        setProfileRefreshing(false);
      }
    }
  };

  const logoutProfile = async () => {
    if (loggingOutProfile) return;
    setLoggingOutProfile(true);
    try {
      await logoutOsuAccount();
      profileRequestRef.current += 1;
      silentProfileRequestRef.current += 1;
      profileRetryAtRef.current = 0;
      loadedProfileKeyRef.current = "";
      setOsuProfile(null);
      setProfileError("");
      setPpHistory({});
      toast.success("osu! profile disconnected. Add a different key in Settings to switch accounts.");
      navigate("/settings");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not disconnect your osu! profile.");
    } finally {
      setLoggingOutProfile(false);
    }
  };

  useEffect(() => {
    loadedProfileKeyRef.current = settings.osuApiKey;
    void loadOsuProfile(false, osuMode);
  }, [osuMode]);

  // Settings load asynchronously on a fresh install. Retry once when the key
  // arrives instead of making the user reopen the page.
  useEffect(() => {
    if (settings.osuApiKey && settings.osuApiKey !== loadedProfileKeyRef.current) {
      loadedProfileKeyRef.current = settings.osuApiKey;
      profileRetryAtRef.current = 0;
      void loadOsuProfile(false, osuMode);
    }
  }, [settings.osuApiKey, osuMode]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (!legacyKeyReady) return;
      if (profileError && Date.now() < profileRetryAtRef.current) return;
      void loadOsuProfile(false, osuMode, true);
    }, PROFILE_AUTO_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [osuMode, legacyKeyReady, profileError]);

  const countryFlag = (code: string) => {
    if (!/^[A-Za-z]{2}$/.test(code)) return "🌐";
    return code.toUpperCase().replace(/./g, (letter) => String.fromCodePoint(127397 + letter.charCodeAt(0)));
  };

  const formatUpdatedAt = (value: string) => {
    if (!value) return "just now";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return formatPlayDate(value);
    return parsed.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  };

  const ppPoints = ppHistory[String(osuMode)] || [];
  const ppDelta = osuProfile && ppPoints.length > 0 ? Math.round(osuProfile.pp - ppPoints[0].pp) : 0;

  const statCards = [
    { label: "osu! Library", value: ownedMapCount === null ? (ownedMapError ? "Unavailable" : "…") : fmt(ownedMapCount), sub: "Maps in your osu! folder", emoji: "☁️", glow: "rgb(var(--accent-500) / .55)", tint: "from-[rgb(var(--accent-500)/.1)] via-transparent to-transparent" },
    { label: "Saved Maps", value: savedMapCount === null ? (savedMapError ? "Unavailable" : "…") : fmt(savedMapCount), sub: "Your bookmarks", emoji: "💗", glow: "rgba(244,114,182,.55)", tint: "from-pink-300/10 via-transparent to-transparent" },
    { label: "Downloaded", value: fmt(downloaded), sub: "Completed beatmaps", emoji: "🗄️", glow: "rgb(var(--accent-500) / .55)", tint: "from-[rgb(var(--accent-500)/.1)] via-transparent to-transparent" },
    { label: "In Queue", value: fmt(queuedDownloads), sub: "Waiting or downloading", emoji: "📥", glow: "rgb(var(--accent-500) / .55)", tint: "from-[rgb(var(--accent-500)/.1)] via-transparent to-transparent" },
    { label: "osu! API", value: statusLoading ? "Checking…" : online ? "Connected" : "Offline", sub: "Live connection status", emoji: statusLoading ? "📡" : online ? "✅" : "⚠️", glow: online ? "rgb(var(--accent-500) / .55)" : "rgba(148,163,184,.3)", tint: online ? "from-[rgb(var(--accent-500)/.1)] via-transparent to-transparent" : "from-slate-300/10 via-transparent to-transparent" },
  ];

  const openMapSearch = (sort: HomeSearchSort, searchText = "") => {
    const ranges = {
      Stars: { min: "", max: "" },
      Bpm: { min: "", max: "" },
      TotalLength: { min: "", max: "" },
    };
    const values: Record<string, unknown> = {
      "home-search-text": searchText,
      "home-search-status": "any",
      "home-search-mode": "osu!",
      "home-search-sort": sort,
      "home-search-genre": "any",
      "home-search-language": "any",
      "home-search-special": "any",
      "home-search-mapper": "",
      "home-search-ranges": ranges,
      "home-search-pp-range": { min: "", max: "" },
      "home-search-hide-owned": false,
    };

    try {
      Object.entries(values).forEach(([key, value]) => {
        const serialized = JSON.stringify(value);
        if (serialized === undefined) throw new Error(`Could not save the ${key} search filter.`);
        window.localStorage.setItem(key, serialized);
      });
      setHomeSearchError(null);
      navigate("/query");
    } catch (error) {
      setHomeSearchError(error instanceof Error ? error.message : String(error));
    }
  };

  const openScoreMap = (score: OsuProfileScore) => {
    try {
      if (score.setId) window.sessionStorage.setItem(MAP_FOCUS_SET_KEY, String(score.setId));
      else window.sessionStorage.removeItem(MAP_FOCUS_SET_KEY);
    } catch {
      // Navigation still works when session storage is unavailable.
    }
    openMapSearch("ranked", score.title);
  };

  const openSkinSearch = (searchText = "") => {
    try {
      if (searchText) window.sessionStorage.setItem(SKIN_QUERY_HANDOFF_KEY, searchText);
      else window.sessionStorage.removeItem(SKIN_QUERY_HANDOFF_KEY);
    } catch {
      // Navigation still works when storage is unavailable.
    }
    navigate("/skins");
  };

  const generatePicks = async () => {
    if (pickerLoading || !legacyKeyReady) return;
    setPickerLoading(true);
    setPickerError("");
    try {
      // Picks are tied to the signed-in profile; without a valid legacy API key
      // the profile call fails and the picker stays locked. The farm index is
      // osu! standard, so always target standard PP even if Home is showing
      // another mode.
      const profileResult = await window.electron.getOsuProfile(false, 0);
      if (!profileResult.ok) {
        throw new Error(profileResult.error || "Could not load your osu! profile.");
      }
      const profile = profileResult.profile;
      const currentPp = Number(profile?.pp) || 0;
      if (currentPp <= 0) {
        throw new Error("Your osu! standard PP is not available yet. Refresh your profile and try again.");
      }
      if (osuMode === 0) {
        setOsuProfile(profile);
        setProfileError("");
      }

      const ownedIds = await window.electron.getOwnedBeatmapIds();
      const owned = new Set(ownedIds);
      setOwnedSetIds(owned);

      // The big index is read only here, never on Home mount.
      await loadFarmIndex();

      // Total profile PP is not a playable-map difficulty. Use the median PP of
      // the player's real best plays instead, with a conservative fallback for
      // profiles that have no scores loaded yet.
      const bestPlayPps = (profile.topPlays || [])
        .map((score) => Number(score.pp))
        .filter((pp): pp is number => Number.isFinite(pp) && pp > 0)
        .sort((a, b) => a - b);
      const autoTarget = bestPlayPps.length
        ? Math.round(bestPlayPps[Math.floor(bestPlayPps.length / 2)])
        : Math.max(80, Math.round(currentPp / 20));
      const target = manualTargetPp ?? autoTarget;
      const ranges: Array<{ min: number; max: number | null }> = [
        { min: Math.max(0, Math.round(target - 25)), max: Math.round(target + 60) },
        { min: Math.max(0, Math.round(target - 90)), max: Math.round(target + 180) },
        { min: 0, max: null },
      ];

      let pool: FarmRecommendation[] = [];
      const seedBase = Math.floor(Math.random() * 0x7fffffff);
      for (let index = 0; index < ranges.length; index += 1) {
        const range = ranges[index];
        pool = recommendFarmSets({
          mod: pickMod,
          minPp: range.min,
          maxPp: range.max,
          types: [],
          minAr: null,
          maxAr: null,
          minBpm: null,
          maxBpm: null,
          minStars: null,
          maxStars: null,
          modAdjusted: true,
          sort: "random",
          randomSeed: seedBase + index,
        });
        if (pool.length >= 12) break;
      }

      // No ownership balancing: take the first random picks from the PP band.
      // Ownership only changes the badge and Play / Download & play action.
      const selected = pool.slice(0, PICK_COUNT);
      if (!selected.length) {
        setPlayPicks([]);
        setPickerError(`No playable ${pickMod} maps were found near your best-play PP.`);
        return;
      }
      setPlayPicks(selected);
    } catch (error) {
      setPlayPicks([]);
      setPickerError(error instanceof Error ? error.message : "Could not build map picks.");
    } finally {
      setPickerLoading(false);
    }
  };

  const playOwnedPick = async (item: FarmRecommendation) => {
    const setId = item.set.setId;
    if (openingPickIds.has(setId)) return;
    setOpeningPickIds((prev) => new Set(prev).add(setId));
    try {
      const result = await window.electron.openBeatmapInOsu(setId, item.difficulty.id, item.difficulty.version);
      if (!result?.ok) toast.error(result?.message || "Could not open osu!.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open osu!.");
    } finally {
      setOpeningPickIds((prev) => {
        const next = new Set(prev);
        next.delete(setId);
        return next;
      });
    }
  };

  const downloadAndPlayPick = (item: FarmRecommendation) => {
    const setId = item.set.setId;
    if (queuedPickIds.has(setId) || openingPickIds.has(setId)) return;
    autoPlayRef.current.set(setId, item);
    setQueuedPickIds((prev) => new Set(prev).add(setId));
    setAutoPlayActive(true);
    void window.electron.downloadSet(setId, modeForSet(setId));
    toast.info(`Downloading ${item.set.title} — osu! will open the .osz and select ${item.difficulty.version}.`);
  };

  useEffect(() => {
    if (!autoPlayActive) return;
    let active = true;
    let timer: number | undefined;

    const refreshOwned = async () => {
      try {
        const ids = await window.electron.getOwnedBeatmapIds();
        if (active) setOwnedSetIds(new Set(ids));
      } catch {
        // Keep the current owned list if the scan fails.
      }
    };

    const poll = async () => {
      try {
        const statuses = await window.electron.getDownloadsStatus();
        if (!active) return;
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
            setQueuedPickIds((prev) => {
              const next = new Set(prev);
              next.delete(setId);
              return next;
            });
            setOpeningPickIds((prev) => new Set(prev).add(setId));
            try {
              const result = await window.electron.openBeatmapFileInOsu(
                setId,
                item.difficulty.id,
                item.difficulty.version,
              );
              if (!result?.ok) toast.error(result?.message || "Could not open that difficulty in osu!.");
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "Could not open that difficulty in osu!.");
            } finally {
              setOpeningPickIds((prev) => {
                const next = new Set(prev);
                next.delete(setId);
                return next;
              });
              void refreshOwned();
            }
          } else if (failed.has(setId)) {
            autoPlayRef.current.delete(setId);
            setQueuedPickIds((prev) => {
              const next = new Set(prev);
              next.delete(setId);
              return next;
            });
            toast.error("Download failed. Check the Downloads page, then try again.");
          }
        }
      } catch {
        // Try again on the next tick.
      }
      if (active) {
        if (autoPlayRef.current.size) timer = window.setTimeout(poll, 1000);
        else setAutoPlayActive(false);
      }
    };

    void poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [autoPlayActive]);

  const cleanFinishedDownloads = async () => {
    if (!cleanableDownloads.length) {
      setConfirmCleanDownloads(false);
      return;
    }

    setCleaningDownloads(true);
    setDownloadActionError(null);
    try {
      await Promise.all(cleanableDownloads.map((download) => window.electron.deleteDownload(download.id)));
      setConfirmCleanDownloads(false);
    } catch (error) {
      setDownloadActionError(error instanceof Error ? error.message : "Could not clean finished downloads.");
    } finally {
      setCleaningDownloads(false);
    }
  };

  const retryFailedDownload = async (downloadId: string) => {
    setRetryingDownloadId(downloadId);
    setDownloadActionError(null);
    try {
      const retried = await window.electron.retryFailedDownload(downloadId);
      if (!retried) setDownloadActionError("This batch is still active or has no failed maps to retry.");
    } catch (error) {
      setDownloadActionError(error instanceof Error ? error.message : "Could not retry failed maps.");
    } finally {
      setRetryingDownloadId(null);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!paletteOpen) return;
    setPaletteText("");
    setPaletteIndex(0);
    const focusTimer = window.setTimeout(() => paletteInputRef.current?.focus(), 0);
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPaletteOpen(false);
    };
    window.addEventListener("keydown", onEscape);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onEscape);
    };
  }, [paletteOpen]);

  const paletteCommands: PaletteCommand[] = [
    { id: "nav-home", label: "Home", description: "Go back to the dashboard", group: "Navigate", keywords: "home dashboard start", emoji: "🏠", run: () => navigate("/") },
    { id: "nav-query", label: "Map Search", description: "Find beatmaps with filters", group: "Navigate", keywords: "beatmap search maps query", emoji: "🔎", run: () => openMapSearch("ranked") },
    { id: "nav-farm", label: "Farm Finder", description: "Find maps by mod-adjusted PP", group: "Navigate", keywords: "farm pp hddt mods beatmaps", emoji: "🌾", run: () => navigate("/farm") },
    { id: "nav-downloads", label: "Downloads", description: "Track your beatmap batches", group: "Navigate", keywords: "downloads queue batches", emoji: "📥", run: () => navigate("/downloads") },
    { id: "nav-collector", label: "Collector", description: "Browse your collections", group: "Navigate", keywords: "collector collections", emoji: "🗂️", run: () => navigate("/collector") },
    { id: "nav-skins", label: "Skins", description: "Browse, install and manage skins", group: "Navigate", keywords: "skins osu custom", emoji: "🎨", run: () => openSkinSearch() },
    { id: "nav-status", label: "Status", description: "Check live service status", group: "Navigate", keywords: "status connection api", emoji: "📡", run: () => navigate("/status") },
    { id: "nav-settings", label: "Settings", description: "Configure the downloader", group: "Navigate", keywords: "settings preferences config path", emoji: "⚙️", run: () => navigate("/settings") },
    { id: "nav-whats-new", label: "What's New", description: "See the latest changes", group: "Navigate", keywords: "whats new updates release", emoji: "✨", run: () => navigate("/whats-new") },
    { id: "nav-changelog", label: "Changelog", description: "Full version history", group: "Navigate", keywords: "changelog history versions", emoji: "📜", run: () => navigate("/changelog") },
    { id: "act-reload", label: "Reload interface", description: "Refresh the app window", group: "Actions", keywords: "reload refresh restart ui", emoji: "♻️", run: () => window.electron.reload() },
  ];
  if (cleanableDownloads.length) {
    paletteCommands.push({
      id: "act-clean",
      label: `Clean ${cleanableDownloads.length} finished download${cleanableDownloads.length === 1 ? "" : "s"}`,
      description: "Remove completed batch history",
      group: "Actions",
      keywords: "clean clear finished downloads history",
      emoji: "🧹",
      run: () => setConfirmCleanDownloads(true),
    });
  }
  const paletteNeedle = paletteText.trim().toLowerCase();
  if (paletteNeedle) {
    paletteCommands.unshift(
      {
        id: "search-beatmaps",
        label: `Search beatmaps for “${paletteText.trim()}”`,
        description: "Open Map Search with this text",
        group: "Search",
        keywords: "beatmap map search query",
        emoji: "🔎",
        run: () => openMapSearch("ranked", paletteText.trim()),
      },
      ...(settings.ui.showCollectorSkins ? [{ id: "search-skins", label: `Search skins for "${paletteText.trim()}"`, description: "Open Skins with this text", group: "Search" as "Search", keywords: "skin search osu", emoji: "🎨", run: () => openSkinSearch(paletteText.trim()) }] : []),
    );
  }

  const visibleCommands = paletteCommands
    .filter((command) => !paletteNeedle || `${command.label} ${command.description} ${command.keywords}`.toLowerCase().includes(paletteNeedle))
    .slice(0, 9);
  const safePaletteIndex = Math.min(paletteIndex, Math.max(0, visibleCommands.length - 1));
  const runPaletteCommand = (command: PaletteCommand) => {
    setPaletteOpen(false);
    command.run();
  };

  const speedChart = useMemo(() => {
    const width = 200;
    const height = 44;
    const values = speedHistory.length ? speedHistory : [0];
    const peak = Math.max(0, ...values);
    const ceiling = Math.max(0.5, peak * 1.2);
    const points = values.map((value, index) => {
      const x = values.length === 1 ? width : (index / (values.length - 1)) * width;
      const y = height - Math.min(1, value / ceiling) * (height - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      line: points.join(" "),
      area: `0,${height} ${points.join(" ")} ${width},${height}`,
      peak,
    };
  }, [speedHistory]);

  const MapCard = useMemo(() => ({ map, rank, type }: { map: HomeMap; rank?: number; type: "popular" | "played" | "recent" }) => {
    const [imgSrc, setImgSrc] = useState(map.cover || fallbackCover(map.setId));
    const [imgFailed, setImgFailed] = useState(false);
    useEffect(() => { setImgSrc(map.cover || fallbackCover(map.setId)); setImgFailed(false); }, [map.setId, map.cover]);
    const stars = map.stars ? Number(map.stars).toFixed(2) : "7.75";
    const count = type === "recent"
      ? (map.lastUpdated ? new Date(map.lastUpdated).toLocaleDateString() : "")
      : fmt((type === "popular" ? (map.favouriteCount || map.playCount) : (map.playCount || map.favouriteCount)) || 0);
    return (
      <button type="button" data-home-map-card data-beatmap-card onClick={() => openBeatmap(map.setId)} className="group relative h-40 rounded-xl overflow-hidden border border-white/5 bg-[#0d1829]/60 transition-all duration-300 hover:border-[#FF3D8B]/25 hover:-translate-y-0.5">
        <img
          src={imgSrc}
          alt={map.title}
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          onError={(e) => { (e.target as HTMLImageElement).src = fallbackCover(map.setId); }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#081020]/90 via-[#081020]/20 to-transparent" />
        {rank !== undefined && (
          <div className="absolute top-2 left-2 w-5 h-5 rounded-lg bg-gradient-to-br from-[#FF6FA8] to-[#FF3D8B] flex items-center justify-center text-[9px] font-bold text-white shadow-[0_0_10px_rgb(var(--accent-500)/.6)]">#{rank}</div>
        )}
        <div className="absolute top-2 right-2 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-[10px] text-pink-300 font-bold border border-[#FF3D8B]/30">★ {stars}</div>
        <div className="absolute bottom-0 left-0 right-0 p-2 flex items-end justify-between">
          <div>
            <div className="text-[11px] font-bold text-white truncate">{map.title || "Unknown title"}</div>
            <div className="text-[9px] text-slate-400 truncate">{map.artist || "Unknown artist"}</div>
          </div>
          <div className="text-[9px] text-slate-500 font-mono">{count}</div>
        </div>
      </button>
    );
  }, []);

  const StatCard = useMemo(() => ({ label, value, sub, emoji, image }: { label: string; value: string; sub: string; emoji: string; image?: string; glow?: string; tint?: string }) => (
    <div className="group relative min-h-[104px] overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-cyan-300/25 hover:bg-white/[0.045]">
      {image && (
        <img
          src={image}
          alt=""
          aria-hidden="true"
          draggable={false}
          onError={(event) => { event.currentTarget.style.display = "none"; }}
          className="pointer-events-none absolute -right-4 -top-4 h-20 w-28 rotate-6 object-cover opacity-20 transition-transform duration-700 group-hover:scale-110"
        />
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-cyan-300/20 to-transparent" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</p>
          <p className="mt-1.5 truncate text-2xl font-bold leading-none tracking-tight text-white font-mono">{value}</p>
          <p className="mt-2 truncate text-[11px] text-slate-400">{sub}</p>
        </div>
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-base">{emoji}</span>
      </div>
    </div>
  ), []);

  const SectionHeader = useMemo(() => ({ title, subtitle, emoji, gradient, onViewAll }: { title: string; subtitle: string; emoji: string; gradient: string; onViewAll: () => void }) => (
    <div className="mb-4 flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br text-sm shadow-lg ${gradient}`}>
          <span aria-hidden="true">{emoji}</span>
        </div>
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-white">{title}</h3>
          <p className="truncate text-[10px] text-slate-500">{subtitle}</p>
        </div>
      </div>
      <button type="button" onClick={onViewAll} aria-label={`View all ${title}`} className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[10px] font-semibold text-slate-300 transition-colors hover:border-cyan-300/30 hover:text-cyan-100">
        View all →
      </button>
    </div>
  ), []);

  const ScoreRow = useMemo(() => ({ score, kind, index, onOpen }: { score: OsuProfileScore; kind: "top" | "recent"; index: number; onOpen: () => void }) => {
    const [coverFailed, setCoverFailed] = useState(false);
    const [thumbFailed, setThumbFailed] = useState(false);
    const coverSrc = !score.setId || thumbFailed ? "" : coverFailed ? fallbackCover(score.setId) : scoreCover(score.setId);
    const mapName = `${score.artist ? `${score.artist} — ` : ""}${score.title || `Beatmap ${score.beatmapId}`}`;
    const rankLabel = scoreRankLabel(score.rank);

    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${mapName} in Map Search`}
        title="Open this map in Map Search"
        className="home-profile-enter group flex min-h-[94px] w-full items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.05] focus:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300/40"
        style={{ animationDelay: `${index * 45}ms` }}
      >
        <span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-slate-800/70">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              onError={() => (coverFailed ? setThumbFailed(true) : setCoverFailed(true))}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
            />
          ) : (
            <span aria-hidden="true" className="grid h-full w-full place-items-center text-base">🎵</span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {rankLabel ? (
              <span aria-label={`Rank ${rankLabel}`} className="shrink-0 rounded border border-[#FF3D8B]/25 bg-[#FF3D8B]/10 px-1 py-px text-[9px] font-bold text-pink-200">{rankLabel}</span>
            ) : null}
            <span className="min-w-0 block truncate text-xs font-semibold text-slate-100">{mapName}</span>
          </span>
          <span className="block truncate text-[10px] text-slate-500">
            {score.version}{score.stars ? ` · ★ ${score.stars.toFixed(2)}` : ""}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1">
            {score.mods.length ? score.mods.map((mod) => (
              <span key={mod} aria-label={`Mod ${mod}`} className="rounded border border-fuchsia-300/25 bg-fuchsia-400/10 px-1.5 py-px text-[11px] font-bold leading-tight text-fuchsia-200">{mod}</span>
            )) : (
              <span aria-label="No mods" className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-px text-[10px] font-semibold leading-tight text-slate-400">NM</span>
            )}
          </span>
        </span>
        <span className="w-[118px] shrink-0 text-right" title={formatPlayDate(score.date)}>
          <span className={`block truncate text-sm font-bold ${kind === "top" ? "text-pink-100" : "text-emerald-200"}`}>
            {kind === "top"
              ? (score.pp !== null ? `${Math.round(score.pp)} pp` : formatRelativePlayTime(score.date))
              : (score.playPp !== null ? `You ${Math.round(score.playPp)} pp` : formatRelativePlayTime(score.date))}
          </span>
          <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-200" title="Max pp for this map with your mods">
            Map {score.mapPp !== null ? `${Math.round(score.mapPp)} pp` : "— pp"}
          </span>
          <span className="mt-0.5 block truncate text-[10px] text-slate-500">
            {score.accuracy.toFixed(2)}% · {fmt(score.combo)}x{score.miss ? ` · ${score.miss} miss` : ""} · {formatRelativePlayTime(score.date)}
          </span>
          <span className="mt-1 block text-[9px] font-semibold text-cyan-300/0 transition-colors group-hover:text-cyan-300/70">Open map →</span>
        </span>
      </button>
    );
  }, []);

  const ScoreList = useMemo(() => ({ title, subtitle, scores, kind, onOpenScore }: { title: string; subtitle: string; scores: OsuProfileScore[]; kind: "top" | "recent"; onOpenScore: (score: OsuProfileScore) => void }) => (
    <div className="rounded-xl border border-white/[0.06] bg-black/15 p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h4 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-200">
          <span aria-hidden="true" className="mr-1.5">{kind === "top" ? "🏆" : "🕒"}</span>{title}
        </h4>
        <span className="text-[9px] text-slate-500">{subtitle}</span>
      </div>
      {scores.length ? (
        <div className="space-y-1">
          {scores.map((score, index) => (
            <ScoreRow
              key={`${kind}-${score.beatmapId}-${index}`}
              score={score}
              kind={kind}
              index={index}
              onOpen={() => onOpenScore(score)}
            />
          ))}
        </div>
      ) : (
        <p className="py-5 text-center text-[10px] text-slate-500">No plays to show yet.</p>
      )}
    </div>
  ), []);

  return (
    <div>
      <WhatsNewModal />
      <div className="relative min-h-screen overflow-hidden home-page">
          {(homeCoverImages[0] || maps.recent[0]?.cover) && (
            <div className="pointer-events-none absolute inset-x-0 top-0 h-64 overflow-hidden">
              <img src={homeCoverImages[0] || maps.recent[0].cover} alt="" className="h-full w-full object-cover opacity-[0.14] blur-[2px]" />
              <div className="absolute inset-0 bg-gradient-to-b from-[#050816]/40 via-[#050816]/70 to-[#050816]" />
            </div>
          )}
          <div className="pointer-events-none absolute -top-24 left-1/3 h-72 w-[700px] rounded-full bg-cyan-500/[0.07] blur-[120px]" />

          <main className="relative mx-auto w-full max-w-[1600px] px-1 pb-10 pt-1">
            <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-cyan-300/80">Dashboard</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Your osu! hub</h1>
                <p className="mt-1 text-xs text-slate-400">Skins, beatmaps and live stats in one clean view.</p>
              </div>
              <div className="flex items-center gap-2 text-[10px] text-slate-400">
                <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-300" : "bg-slate-500"}`} />
                {statusLoading ? "Checking services…" : online ? "Services online" : "Services offline"}
              </div>

              {/* osu! client toggle */}
              <div className="relative inline-flex items-center rounded-2xl border border-white/20 bg-[#121826] p-1 shadow-[0_8px_32px_rgba(0,0,0,.5)] backdrop-blur-xl">
                <div
                  className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-xl border border-emerald-300/50 bg-emerald-500 shadow-[0_0_0_1px_rgba(16,185,129,.25),0_8px_20px_rgba(16,185,129,.45)] transition-all duration-300 ease-out ${
                    settings.osuClientMode === "stable" ? "left-1" : "left-[calc(50%+3px)]"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => void setOsuClientMode("stable")}
                  aria-label={settings.osuClientMode === "stable" ? "osu!stable (active)" : "Switch to osu!stable"}
                  className={`relative z-10 flex min-w-[132px] items-center justify-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold tracking-tight transition-colors duration-300 ${
                    settings.osuClientMode === "stable" ? "text-white" : "text-slate-100 hover:text-white"
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 shrink-0 rounded-full border transition-all duration-300 ${
                      settings.osuClientMode === "stable"
                        ? "border-white bg-white shadow-[0_0_8px_rgba(255,255,255,.95)]"
                        : "border-red-300 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,.8)]"
                    }`}
                  />
                  <span className="whitespace-nowrap">osu!stable</span>
                </button>
                <button
                  type="button"
                  onClick={() => void setOsuClientMode("lazer")}
                  aria-label={settings.osuClientMode === "lazer" ? "osu!lazer (active)" : "Switch to osu!lazer"}
                  className={`relative z-10 flex min-w-[132px] items-center justify-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold tracking-tight transition-colors duration-300 ${
                    settings.osuClientMode === "lazer" ? "text-white" : "text-slate-100 hover:text-white"
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 shrink-0 rounded-full border transition-all duration-300 ${
                      settings.osuClientMode === "lazer"
                        ? "border-white bg-white shadow-[0_0_8px_rgba(255,255,255,.95)]"
                        : "border-red-300 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,.8)]"
                    }`}
                  />
                  <span className="whitespace-nowrap">osu!lazer</span>
                </button>
              </div>
            </header>

            {/* Command palette trigger */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              aria-keyshortcuts="Control+K Meta+K"
              className="group mb-6 flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-left transition-colors hover:border-cyan-300/30 hover:bg-cyan-300/[0.06] sm:w-96"
            >
            <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FF3D8B]/20 to-[#0F1B3D]/30 text-pink-100 ring-1 ring-[#FF3D8B]/20">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-400 transition-colors group-hover:text-slate-200">
              Search maps, skins, or jump to a page…
            </span>
            <kbd className="rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">Ctrl</kbd>
            <kbd className="rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">K</kbd>
          </button>

          {/* Server pulse: reads metrics already held by StatusProvider (no new request). */}
          <section aria-label="Server pulse" className="glass-panel relative mb-5 overflow-hidden border-[#FF3D8B]/20 p-4 bg-gradient-to-r from-white/[0.04] to-transparent sm:p-5">
            <div className="pointer-events-none absolute -left-16 -top-16 h-40 w-40 rounded-full bg-[#FF3D8B]/10 blur-3xl" />
            <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <IconFrame size="md">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="6" rx="2" />
                    <rect x="3" y="14" width="18" height="6" rx="2" />
                    <path d="M7 7h.01M7 17h.01" />
                  </svg>
                </IconFrame>
                <div className="min-w-0">
                  <p className={labelClass}>Server pulse</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${online ? "animate-pulse bg-emerald-300" : "bg-slate-500"}`} />
                    <span className="text-sm font-bold text-white">{statusLoading ? "Checking…" : online ? "Online" : "Offline"}</span>
                    <span className="text-[10px] text-slate-500">beatmap network</span>
                  </div>
                </div>
              </div>
              <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3 lg:max-w-2xl">
                <div className="min-w-0 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2">
                  <p className="truncate text-lg font-black leading-tight text-white">{fmt(serverActiveDownloads)}</p>
                  <p className="mt-0.5 truncate text-[9px] text-slate-400">Active downloads</p>
                </div>
                <div className="min-w-0 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2">
                  <p className="truncate text-lg font-black leading-tight text-white">{fmt(serverCatalogSize)}</p>
                  <p className="mt-0.5 truncate text-[9px] text-slate-400">Catalog maps</p>
                </div>
                <button type="button" onClick={() => navigate("/status")} className={`${glassButtonClass} col-span-2 justify-center sm:col-span-1`}>
                  Full status →
                </button>
              </div>
            </div>
          </section>

          {/* What's New */}
          <section aria-label="What's new" className="glass-panel relative mb-5 overflow-hidden p-4 sm:p-5">
            <div className="pointer-events-none absolute -right-16 -top-10 h-40 w-40 rounded-full bg-[#FF3D8B]/10 blur-3xl" />
            <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-3">
                  <IconFrame size="md">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 2 9.5 8.5 3 11l6.5 2.5L12 20l2.5-6.5L21 11l-6.5-2.5L12 2Z" />
                      <path d="M19 15l-.8 2.2L16 18l2.2.8.8 2.2.8-2.2L22 18l-2.2-.8L19 15Z" />
                    </svg>
                  </IconFrame>
                  <div className="min-w-0">
                    <p className={labelClass}>What's new</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-black tracking-tight text-white">New in OsuArc</h2>
                      <span className="rounded-md border border-pink-300/30 bg-[#FF3D8B]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-pink-100">v1.3</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">The best recent improvements in OsuArc.</p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    { title: "Accurate PP & stars", text: "Farm Finder uses real pp-calc values and in-game-like star ratings." },
                    { title: "Song previews + mini player", text: "Play the exact difficulty song with seek, volume, and quick controls." },
                    { title: "Smarter Farm Finder", text: "Find similar maps, hide/unhide maps, and use length + fine-tune filters." },
                    { title: "New color themes", text: "Pick clean themes like Navy Pink and Gorest Green across the whole app." },
                  ].map((item) => (
                    <div key={item.title} className="rounded-xl border border-white/[0.07] bg-black/20 px-3 py-3">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF3D8B] shadow-[0_0_10px_rgba(255,61,139,.8)]" />
                        <p className="text-[12px] font-semibold text-white">{item.title}</p>
                        <span className="ml-auto rounded border border-pink-300/20 bg-[#FF3D8B]/10 px-1.5 py-0.5 font-mono text-[8px] font-bold text-pink-200">NEW</span>
                      </div>
                      <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">{item.text}</p>
                    </div>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate("/whats-new")}
                className={`${glassButtonClass} w-full justify-center lg:w-auto lg:shrink-0`}
              >
                See full What's New
              </button>
            </div>
          </section>
          <div className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.9fr)]">
            {/* Live osu! player profile */}
            <section data-profile-mode={osuMode} className="glass-panel home-profile-panel relative overflow-hidden p-5 sm:p-6">
            <div className="home-profile-glow pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-cyan-400/[0.09] blur-3xl" />
            <div className="home-profile-glow pointer-events-none absolute -bottom-20 -left-10 h-44 w-44 rounded-full bg-fuchsia-400/[0.07] blur-3xl" style={{ animationDelay: "-2.5s" }} />
            <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="relative h-14 w-14 shrink-0">
                  <span aria-hidden="true" className="home-profile-pulse absolute -inset-1 rounded-2xl border border-cyan-300/35" />
                  <div className="relative h-14 w-14 overflow-hidden rounded-2xl border border-white/10 bg-slate-800/80 shadow-[0_0_24px_rgb(var(--accent-500)/.18)]">
                    <span aria-hidden="true" className="home-emoji-float absolute inset-0 grid place-items-center text-2xl">🎮</span>
                    {osuProfile?.userId ? (
                      <img
                        src={`https://a.ppy.sh/${osuProfile.userId}`}
                        alt=""
                        aria-hidden="true"
                        onError={(event) => { event.currentTarget.style.display = "none"; }}
                        className="relative z-10 h-full w-full object-cover"
                      />
                    ) : null}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span aria-hidden="true" className="home-emoji-float text-sm">✨</span>
                    <h3 className="truncate text-base font-bold text-white">{osuProfile?.username || "osu! Player Profile"}</h3>
                    {osuProfile && <span aria-label={`Country ${osuProfile.country}`} className="text-sm">{countryFlag(osuProfile.country)}</span>}
                    {osuProfile && (
                      <span title="Refreshes quietly in the background" className="inline-flex items-center gap-1 rounded-full border border-emerald-300/20 bg-emerald-400/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200">
                        <span aria-hidden="true" className="relative grid h-1.5 w-1.5 place-items-center">
                          <span className="home-profile-pulse absolute inset-0 rounded-full bg-emerald-300/70" />
                          <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-300" />
                        </span>
                        LIVE
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {profileLoading
                      ? "Loading your osu! profile…"
                      : profileError
                        ? "Connect your osu! account to see live stats"
                        : `Live · updated ${formatUpdatedAt(osuProfile?.fetchedAt || "")}`}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <label className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[10px] font-semibold text-slate-300">
                  <span aria-hidden="true">🎮</span>
                  <select
                    aria-label="osu! game mode"
                    title="Choose osu! game mode"
                    value={osuMode}
                    onChange={(event) => setOsuMode(Number(event.target.value))}
                    className="max-w-[92px] cursor-pointer bg-transparent text-[10px] font-semibold text-pink-100 outline-none [&>option]:bg-[#0F1B3D] [&>option]:text-slate-100"
                  >
                    {PROFILE_MODES.map((mode) => (
                      <option key={mode.value} value={mode.value}>{mode.emoji} {mode.label}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => void loadOsuProfile(true, osuMode)}
                  disabled={profileLoading || profileRefreshing}
                  aria-label="Refresh osu! profile"
                  className="rounded-lg border border-[#FF3D8B]/25 bg-[#FF3D8B]/[0.08] px-3 py-1.5 text-[10px] font-semibold text-pink-100 transition-colors hover:bg-[#FF3D8B]/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {profileRefreshing ? (
                    <><span aria-hidden="true" className="home-profile-spin inline-block">↻</span> Refreshing…</>
                  ) : "↻ Refresh"}
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/settings#settings-profile", { state: { scrollTo: "settings-profile", t: Date.now() } })}
                  aria-label="Open osu! profile settings"
                  className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-semibold text-slate-300 transition-colors hover:border-[#FF3D8B]/30 hover:text-pink-100"
                >
                  Settings
                </button>
                {settings.osuApiKey && (
                  <button
                    type="button"
                    onClick={() => void logoutProfile()}
                    disabled={loggingOutProfile}
                    aria-label="Log out of osu! profile"
                    className="rounded-lg border border-rose-300/25 bg-rose-400/[0.07] px-3 py-1.5 text-[10px] font-semibold text-rose-100 transition-colors hover:border-rose-300/50 hover:bg-rose-400/15 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loggingOutProfile ? "Disconnecting…" : "Log out / switch"}
                  </button>
                )}
              </div>
            </div>

            <div className="relative z-10 mt-5 border-t border-white/[0.06] pt-5">
              {profileLoading ? (
                <div className="grid h-24 place-items-center text-xs text-slate-400">
                  <span aria-hidden="true" className="home-profile-spin mr-2 inline-block">↻</span>Loading profile…
                </div>
              ) : profileError || !osuProfile ? (
                <div className="home-profile-enter rounded-xl border border-[#FF3D8B]/20 bg-[#FF3D8B]/[0.05] p-4">
                  <div className="flex gap-2">
                    <span aria-hidden="true" className="home-emoji-float shrink-0 text-base">🔑</span>
                    <p className="text-xs font-semibold text-pink-100">{profileError || "No profile loaded"}</p>
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
                    Profile edit: <span className="select-all break-all font-mono text-pink-100">https://osu.ppy.sh/home/account/edit#legacy-api</span>
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500">
                    Generate a legacy API key there, paste it into Settings, then click Refresh.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate("/settings#settings-profile", { state: { scrollTo: "settings-profile", t: Date.now() } })}
                      aria-label="Open osu! profile quick guide"
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-semibold text-slate-300 transition-colors hover:border-cyan-300/30 hover:text-cyan-100"
                    >
                      Quick guide →
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate("/settings#settings-profile", { state: { scrollTo: "settings-profile", t: Date.now() } })}
                      aria-label="Add osu! API key"
                      className="rounded-lg border border-cyan-300/25 bg-[#FF3D8B]/10 px-3 py-1.5 text-[10px] font-semibold text-cyan-100 transition-colors hover:bg-cyan-400/20"
                    >
                      Add API key →
                    </button>
                    <button
                      type="button"
                      onClick={() => window.electron.openUrl("https://osu.ppy.sh/home/account/edit#legacy-api")}
                      aria-label="Open osu! profile edit page"
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[10px] font-semibold text-slate-300 transition-colors hover:border-cyan-300/30 hover:text-cyan-100"
                    >
                      Open profile edit ↗
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      { label: "PP", value: Math.round(osuProfile.pp).toLocaleString(), accent: "text-pink-100", emoji: "⚡" },
                      { label: "Global rank", value: osuProfile.globalRank ? `#${fmt(osuProfile.globalRank)}` : "—", accent: "text-white", emoji: "🌍" },
                      { label: "Accuracy", value: `${osuProfile.accuracy.toFixed(2)}%`, accent: "text-white", emoji: "🎯" },
                      { label: "Level", value: fmt(Math.round(osuProfile.level)), accent: "text-white", emoji: "⭐" },
                      { label: "Plays", value: osuProfile.playCount.toLocaleString(), accent: "text-white", emoji: "🎮" },
                      { label: "Country rank", value: osuProfile.countryRank ? `#${fmt(osuProfile.countryRank)}` : "—", accent: "text-white", emoji: "🏅" },
                    ].map((stat, index) => (
                      <div key={stat.label} className="home-profile-enter rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-center" style={{ animationDelay: `${index * 60}ms` }}>
                        <div aria-hidden="true" className="home-emoji-float text-sm">{stat.emoji}</div>
                        <div className={`mt-0.5 text-sm font-bold font-mono ${stat.accent}`}>{stat.value}</div>
                        <div className="mt-1 text-[9px] text-slate-400">{stat.label}</div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2" title={`${ppPoints.length} PP samples saved today`}>
                    <span aria-hidden="true" className="home-emoji-float text-sm">📈</span>
                    <span className="text-[10px] font-semibold text-slate-400">PP today</span>
                    <span className={`font-mono text-sm font-bold ${ppDelta >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      {ppDelta >= 0 ? "+" : ""}{ppDelta} pp
                    </span>
                    <span className="ml-auto"><PpSparkline points={ppPoints} /></span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <ScoreList title="Top plays" subtitle="Best pp scores" scores={osuProfile.topPlays} kind="top" onOpenScore={openScoreMap} />
                    <ScoreList title="Recent plays" subtitle="Last 24 hours" scores={osuProfile.recentPlays} kind="recent" onOpenScore={openScoreMap} />
                  </div>
                </>
              )}
            </div>
            </section>

            {/* Next Play Picker */}
            <section data-next-play-panel className="glass-panel relative flex h-full flex-col overflow-hidden p-5 sm:p-6">
              <div className="pointer-events-none absolute -left-12 -top-12 h-40 w-40 rounded-full bg-[#FF3D8B]/[0.08] blur-3xl" />
              <div className="relative flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-[#FF3D8B]/10 text-base">🎯</span>
                  <div>
                    <h3 className="text-sm font-bold text-white">Next Play Picker</h3>
                    <p className="text-[10px] text-slate-500">Five random {pickMod} picks near {targetLabel}</p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void generatePicks()}
                    disabled={pickerLoading || !legacyKeyReady}
                    aria-label="Generate new map picks"
                    title={legacyKeyReady ? `Generate five random ${pickMod} picks near ${targetLabel}` : "Add your osu! legacy API key in Settings first"}
                    className="rounded-lg border border-[#FF3D8B]/25 bg-[#FF3D8B]/10 px-3 py-2 text-[11px] font-bold text-pink-100 transition-colors hover:bg-[#FF3D8B]/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {pickerLoading ? "…" : "🎲 New picks"}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate("/farm")}
                    aria-label="Open full Farm Finder"
                    title="Open the full Farm Finder"
                    className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] font-bold text-slate-300 transition-colors hover:border-[#FF3D8B]/30 hover:text-pink-100"
                  >
                    🌾
                  </button>
                </div>
              </div>

              <div className="relative mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Pick mods">
                <span className="mr-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">Mods</span>
                {PICK_MODS.map((mod) => (
                  <button
                    key={mod}
                    type="button"
                    data-pick-mod={mod}
                    aria-pressed={mod === pickMod}
                    aria-label={`Use ${mod} picks`}
                    title={`Recommend maps with ${mod}`}
                    onClick={() => {
                      setPickMod(mod);
                      setPlayPicks([]);
                      setPickerError("");
                    }}
                    className={`rounded-md border px-2 py-1 font-mono text-[10px] font-bold transition-colors ${mod === pickMod
                      ? "border-[#FF3D8B]/45 bg-[#FF3D8B]/15 text-pink-100"
                      : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-[#FF3D8B]/25 hover:text-pink-100"}`}
                  >
                    {mod}
                  </button>
                ))}
                <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-white/10" />
                <label htmlFor="next-pick-target-pp" className="text-[9px] font-bold uppercase tracking-wide text-slate-500">Target</label>
                <input
                  id="next-pick-target-pp"
                  data-pick-target-pp
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={20000}
                  step={1}
                  value={String(storedTargetPp || "")}
                  onChange={(event) => {
                    setTargetPp(event.target.value);
                    setPlayPicks([]);
                    setPickerError("");
                  }}
                  aria-label="Target PP for picks"
                  title="Leave blank to follow the PP of your best plays"
                  placeholder="Auto"
                  className="w-16 rounded-md border border-white/10 bg-black/25 px-1.5 py-1 text-center font-mono text-[10px] text-white outline-none transition-colors placeholder:text-slate-500 focus:border-[#FF3D8B]/40"
                />
                <span className="text-[9px] text-slate-500">pp</span>
                <button
                  type="button"
                  onClick={() => {
                    setTargetPp("");
                    setPlayPicks([]);
                    setPickerError("");
                  }}
                  aria-pressed={manualTargetPp === null}
                  aria-label="Use automatic target PP from best plays"
                  title="Use automatic target PP from best plays"
                  className={`rounded-md border px-2 py-1 text-[9px] font-bold transition-colors ${manualTargetPp === null
                    ? "border-[#FF3D8B]/45 bg-[#FF3D8B]/15 text-pink-100"
                    : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-[#FF3D8B]/25 hover:text-pink-100"}`}
                >
                  Auto
                </button>
              </div>

              {pickerError && (
                <p role="alert" className="relative mt-3 text-[11px] text-rose-300">{pickerError}</p>
              )}

              {!legacyKeyReady && (
                <div className="relative mt-3 rounded-xl border border-[#FF3D8B]/25 bg-[#FF3D8B]/[0.06] px-3 py-2.5">
                  <p className="text-[11px] font-bold text-pink-100">Legacy API key required</p>
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                    Sign in with your 40-character legacy API key in Settings to get random picks based on your profile PP.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate("/settings#settings-profile", { state: { scrollTo: "settings-profile", t: Date.now() } })}
                    aria-label="Open Settings to add your legacy API key"
                    title="Open Settings to add your legacy API key"
                    className="mt-2 rounded-lg border border-[#FF3D8B]/30 bg-[#FF3D8B]/10 px-2.5 py-1.5 text-[10px] font-bold text-pink-100 transition-colors hover:bg-[#FF3D8B]/20"
                  >
                    Open Settings
                  </button>
                </div>
              )}

              {playPicks.length === 0 && !pickerLoading ? (
                <div className="relative mt-4 flex min-h-[220px] flex-1 flex-col items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.02] px-5 text-center">
                  <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-xl bg-[#FF3D8B]/10 text-xl">🎲</span>
                  <p className="mt-3 text-sm font-bold text-white">No picks yet</p>
                  <p className="mt-1 max-w-[280px] text-[10px] leading-relaxed text-slate-500">
                    The big map library stays asleep until you ask. Picks are random near your best-play PP, or any Target PP you set, using the selected mods with no owned/missing balancing.
                  </p>
                  <button
                    type="button"
                    onClick={() => void generatePicks()}
                    disabled={!legacyKeyReady}
                    aria-label="Generate picks"
                    title={legacyKeyReady ? `Build five random ${pickMod} picks near ${targetLabel}` : "Add your osu! legacy API key in Settings first"}
                    className="mt-4 rounded-lg border border-[#FF3D8B]/30 bg-[#FF3D8B]/15 px-4 py-2 text-[11px] font-bold text-pink-100 transition-colors hover:bg-[#FF3D8B]/25"
                  >
                    🎲 Generate picks
                  </button>
                </div>
              ) : pickerLoading ? (
                <div className="relative mt-4 flex min-h-[220px] flex-1 items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.02] px-5 text-center">
                  <p className="text-[11px] text-slate-400">Building picks from the full map library…</p>
                </div>
              ) : (
                <div className="relative mt-3 flex min-h-0 flex-1 flex-col gap-2">
                  {playPicks.map((item, index) => {
                    const owned = ownedSetIds.has(item.set.setId);
                    const stats = adjustedStats(item.difficulty, pickMod);
                    const queued = queuedPickIds.has(item.set.setId);
                    const opening = openingPickIds.has(item.set.setId);
                    return (
                      <article
                        key={item.set.setId}
                        data-pick-card
                        data-pick-set-id={item.set.setId}
                        data-pick-owned={owned ? "true" : "false"}
                        className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"
                      >
                        <div className="flex items-start gap-2">
                          <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[#FF3D8B]/10 font-mono text-[12px] font-bold text-pink-200">{index + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-bold text-white" title={`${item.set.artist} - ${item.set.title}`}>
                              {item.set.artist} - {item.set.title}
                            </p>
                            <p className="truncate text-[11px] text-slate-400">{item.difficulty.version} · mapped by {item.set.creator}</p>
                          </div>
                          <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${owned ? "border-emerald-300/40 bg-emerald-400/10 text-emerald-200" : "border-slate-300/25 bg-white/[0.05] text-slate-300"}`}>
                            {owned ? "OWNED" : "NOT OWNED"}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-slate-300">
                          <span className="font-bold text-pink-200">★ {stats.stars}</span>
                          <span className="font-bold text-emerald-200">{Math.round(item.pp)} pp</span>
                          <span>AR {stats.ar}</span>
                          <span>{Math.round(stats.bpm)} BPM</span>
                          <span>{formatLength(stats.length)}</span>
                          <span className="text-cyan-300/80">{pickMod}</span>
                        </div>

                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={opening || queued}
                            onClick={() => void (owned ? playOwnedPick(item) : downloadAndPlayPick(item))}
                            aria-label={owned ? `Play ${item.set.title}` : `Download and play ${item.set.title}`}
                            title={owned ? "Open this exact difficulty in osu!" : "Download the map, then open this exact difficulty in osu!"}
                            className="shrink-0 rounded-lg border border-[#FF3D8B]/30 bg-[#FF3D8B]/10 px-2.5 py-1.5 text-[11px] font-bold text-pink-100 transition-colors hover:bg-[#FF3D8B]/20 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {opening ? "Opening…" : queued ? "Downloading…" : owned ? "Play" : "Download & play"}
                          </button>
                          <span className="min-w-0 truncate text-[10px] text-slate-500">
                            {item.reasons.slice(0, 2).join(" · ") || `${item.ppPerMin} pp/min`}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="relative mt-auto pt-3">
                <p className="text-[11px] leading-snug text-slate-300">
                  Requires your legacy API key. Mods choose the pool; Target PP overrides the best-play target. The library loads only when you press New picks, and nothing downloads until you choose a map.
                </p>
              </div>
            </section>
          </div>

          {/* Compact live stat strip */}
          <section className="relative mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {statCards.map((s, index) => (
              <StatCard key={s.label} {...s} image={homeCoverImages[index]} />
            ))}
          </section>
          {(ownedMapError || savedMapError) && (
            <p role="alert" className="mb-6 text-xs text-rose-300">
              Could not load one or more local Home stats: {[ownedMapError, savedMapError].filter(Boolean).join(" ")}
            </p>
          )}

          {/* Downloads and activity */}
          <div className="relative mb-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)]">
            {/* Download Management */}
            <div>
              <Temporary />
            </div>

            {/* Download Activity */}
            <section className="glass-panel relative flex h-full flex-col overflow-hidden p-5 sm:p-6">
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-[#FF3D8B]/10 text-base">📥</span>
                  <div>
                    <h3 className="text-sm font-bold text-white">Download Activity</h3>
                    <p className="text-[10px] text-slate-500">Your latest map batches</p>
                  </div>
                </div>
                <button type="button" onClick={() => navigate("/downloads")} className="shrink-0 rounded-lg border border-cyan-300/20 bg-cyan-300/[0.06] px-3 py-1.5 text-[10px] font-semibold text-pink-100 transition-colors hover:border-cyan-300/40 hover:bg-cyan-300/10">
                  Open Downloads →
                </button>
              </div>

              <div className="relative mt-4 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/5 bg-white/[0.03] px-2 py-2 text-center">
                  <div className="text-sm font-bold text-white">{activeDownloads.length}</div>
                  <div className="text-[9px] text-slate-400">Active</div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.03] px-2 py-2 text-center">
                  <div className="text-sm font-bold text-white">{fmt(queuedDownloads)}</div>
                  <div className="text-[9px] text-slate-400">Sets left</div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.03] px-2 py-2 text-center">
                  <div className="text-sm font-bold text-white">{downloadSpeed.toFixed(1)}</div>
                  <div className="text-[9px] text-slate-400">MB/s</div>
                </div>
              </div>

              <div className="relative mt-3 rounded-xl border border-white/5 bg-[#081020]/55 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cyan-300 shadow-[0_0_8px_rgb(var(--accent-500)/.9)]" />
                    <span className="text-[10px] font-semibold text-slate-200">Live speed</span>
                  </div>
                  <div className="flex items-center gap-3 text-[9px] text-slate-400">
                    {failedDownloads > 0 && <span className="text-rose-300">{fmt(failedDownloads)} failed</span>}
                    <span>Peak {speedChart.peak.toFixed(1)} MB/s</span>
                  </div>
                </div>
                <svg aria-label="Live download speed graph" role="img" viewBox="0 0 200 44" preserveAspectRatio="none" className="mt-1.5 h-12 w-full">
                  <defs>
                    <linearGradient id="home-speed-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="rgb(var(--accent-500))" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="rgb(var(--accent-500))" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={`M ${speedChart.area.split(" ").join(" L ")} Z`} fill="url(#home-speed-fill)" />
                  <polyline points={speedChart.line} fill="none" stroke="rgb(var(--accent-500))" strokeWidth="1.75" vectorEffect="non-scaling-stroke" />
                </svg>
                <div className="flex justify-between text-[8px] text-slate-500">
                  <span>48s ago</span>
                  <span>now</span>
                </div>
              </div>

              {cleanableDownloads.length > 0 && (
                <div className="relative mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => { setConfirmCleanDownloads(true); setDownloadActionError(null); }}
                    disabled={cleaningDownloads}
                    className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[9px] font-semibold text-slate-300 transition-colors hover:border-rose-300/30 hover:bg-rose-300/[0.06] hover:text-rose-200 disabled:opacity-50"
                  >
                    🧹 Clean finished ({cleanableDownloads.length})
                  </button>
                </div>
              )}
              {confirmCleanDownloads && (
                <div role="group" aria-label="Confirm clean finished downloads" className="relative mt-2 rounded-xl border border-rose-300/20 bg-rose-950/25 p-3">
                  <p className="text-[10px] font-semibold text-slate-200">Remove {cleanableDownloads.length} finished batch {cleanableDownloads.length === 1 ? "entry" : "entries"}?</p>
                  <p className="mt-1 text-[9px] text-slate-400">Only download history is removed. Maps in your osu! folder are not deleted.</p>
                  <div className="mt-2 flex justify-end gap-2">
                    <button type="button" onClick={() => setConfirmCleanDownloads(false)} disabled={cleaningDownloads} className="rounded-md px-2 py-1 text-[9px] font-semibold text-slate-400 hover:text-white disabled:opacity-50">
                      Cancel
                    </button>
                    <button type="button" onClick={() => void cleanFinishedDownloads()} disabled={cleaningDownloads || cleanableDownloads.length === 0} className="rounded-md border border-rose-300/20 bg-rose-400/10 px-2 py-1 text-[9px] font-semibold text-rose-200 hover:bg-rose-400/20 disabled:opacity-50">
                      {cleaningDownloads ? "Cleaning…" : "Clean entries"}
                    </button>
                  </div>
                </div>
              )}
              {downloadActionError && <p role="alert" className="relative mt-2 text-[10px] text-rose-300">{downloadActionError}</p>}

              {downloads.length ? (
                <div className="relative mt-3 space-y-2.5">
                  {downloads.slice(0, 3).map((download) => {
                    const remaining = Math.max(0, download.all - download.completed - download.failed - download.skipped);
                    const finished = remaining === 0;
                    const progress = download.totalSize > 0
                      ? Math.min(100, Math.max(0, (download.totalProgress / download.totalSize) * 100))
                      : download.all > 0 ? Math.min(100, (download.completed / download.all) * 100) : 0;
                    const hasFailures = download.failed > 0;
                    const status = hasFailures ? `${download.failed} failed` : finished ? "Complete" : download.paused ? "Paused" : download.speed > 0 ? "Downloading" : "Queued";
                    const statusColor = hasFailures ? "text-rose-300" : finished ? "text-emerald-300" : download.paused ? "text-pink-300" : "text-cyan-300";
                    const progressColor = hasFailures ? "from-[#FF6FA8] to-[#FF3D8B]" : finished ? "from-emerald-400 to-teal-400" : download.paused ? "from-[#FF6FA8] to-[#FF3D8B]" : "from-[#FF6FA8] to-[#FF3D8B]";
                    return (
                      <div key={download.id} className="rounded-xl border border-white/[0.07] bg-[#081020]/55 px-3 py-2.5">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="truncate text-[10px] font-semibold text-slate-200">Batch {download.id.slice(0, 8)}</span>
                          <span className={`shrink-0 text-[9px] font-semibold ${statusColor}`}>{status}</span>
                        </div>
                        <div className="mb-1.5 flex items-center justify-between text-[9px] text-slate-400">
                          <span>{download.completed.toLocaleString()} / {download.all.toLocaleString()} sets</span>
                          <span>{progress.toFixed(0)}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                          <div className={`h-full rounded-full bg-gradient-to-r ${progressColor} transition-all duration-500`} style={{ width: `${progress}%` }} />
                        </div>
                        {finished && hasFailures && (
                          <button
                            type="button"
                            onClick={() => void retryFailedDownload(download.id)}
                            disabled={retryingDownloadId === download.id}
                            className="mt-2 text-[9px] font-semibold text-pink-300 transition-colors hover:text-pink-100 disabled:opacity-50"
                          >
                            {retryingDownloadId === download.id ? "Retrying…" : `↻ Retry ${download.failed} failed ${download.failed === 1 ? "map" : "maps"}`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {downloads.length > 3 && (
                    <button type="button" onClick={() => navigate("/downloads")} className="w-full pt-0.5 text-center text-[10px] font-medium text-slate-400 transition-colors hover:text-pink-100">
                      View all {downloads.length} batches →
                    </button>
                  )}
                </div>
              ) : (
                <div className="relative flex flex-1 flex-col items-center justify-center py-5 text-center">
                  <span aria-hidden="true" className="home-emoji-float text-3xl">📭</span>
                  <p className="mt-2 text-xs font-semibold text-slate-200">No downloads yet</p>
                  <p className="mt-1 text-[10px] text-slate-400">Find beatmaps and track their progress here.</p>
                  <button type="button" onClick={() => navigate("/query")} className="mt-3 text-[10px] font-semibold text-cyan-300 hover:text-cyan-100">
                    Search Beatmaps →
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* Beatmap discovery */}
          <div className="relative grid grid-cols-1 gap-5 xl:grid-cols-3">
            {/* Popular Maps */}
            <section className="glass-panel p-5 transition-colors duration-300 hover:border-rose-400/25">
              <SectionHeader
                title="Popular Maps"
                subtitle="Popular beatmaps loved by the community."
                emoji="🛡️"
                gradient="from-[#FF6FA8] to-[#FF3D8B]"
                onViewAll={() => openMapSearch("favourites")}
              />
              <div data-home-map-grid className="grid grid-cols-3 gap-3">
                {maps.popular.slice(0, 3).map((m, i) => (
                  <MapCard key={`${m.setId}-pop`} map={m} rank={i + 1} type="popular" />
                ))}
              </div>
            </section>

            {/* Most Played Maps */}
            <section className="glass-panel p-5 transition-all duration-300 hover:border-purple-400/25">
              <SectionHeader
                title="Most Played Maps"
                subtitle="The most played maps by the community."
                emoji="🎮"
                gradient="from-purple-500 to-violet-600"
                onViewAll={() => openMapSearch("plays")}
              />
              <div data-home-map-grid className="grid grid-cols-3 gap-3">
                {maps.played.slice(0, 3).map((m, i) => (
                  <MapCard key={`${m.setId}-played`} map={m} type="played" />
                ))}
              </div>
            </section>

            {/* New Maps */}
            <section className="glass-panel p-5 transition-all duration-300 hover:border-[#FF3D8B]/25">
              <SectionHeader
                title="New Maps"
                subtitle="Recently added beatmaps."
                emoji="✨"
                gradient="from-[#FF6FA8] to-[#FF3D8B]"
                onViewAll={() => openMapSearch("updated")}
              />
              <div data-home-map-grid className="grid grid-cols-3 gap-3">
                {maps.recent.slice(0, 3).map((m, i) => (
                  <MapCard key={`${m.setId}-new`} map={m} type="recent" />
                ))}
              </div>
            </section>
          </div>

          {homeSearchError && <p role="alert" className="mt-5 text-xs text-rose-300">{homeSearchError}</p>}
          {mapsError && <p role="alert" className="mt-5 text-xs text-rose-300">Could not load osu! map data: {mapsError}</p>}
          </main>

          {paletteOpen && createPortal(
            <div
              className="fixed inset-0 z-[200] flex items-start justify-center bg-black/70 px-4 pt-[12vh] backdrop-blur-sm"
              onMouseDown={(event) => { if (event.target === event.currentTarget) setPaletteOpen(false); }}
            >
              <div role="dialog" aria-modal="true" aria-label="Command palette" className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-[#0a1426]/95 shadow-[0_30px_90px_rgba(0,0,0,.65)]">
                <div className="flex items-center gap-3 border-b border-white/10 px-4">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-cyan-300"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                  <input
                    ref={paletteInputRef}
                    value={paletteText}
                    onChange={(event) => { setPaletteText(event.target.value); setPaletteIndex(0); }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setPaletteIndex((index) => Math.min(index + 1, visibleCommands.length - 1));
                      } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setPaletteIndex((index) => Math.max(index - 1, 0));
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        const command = visibleCommands[safePaletteIndex];
                        if (command) runPaletteCommand(command);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        setPaletteOpen(false);
                      }
                    }}
                    aria-label="Command palette search"
                    placeholder="Search commands, maps, skins…"
                    className="h-14 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
                  />
                  <kbd className="shrink-0 rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">ESC</kbd>
                </div>
                <div className="max-h-[55vh] overflow-y-auto p-2">
                  {visibleCommands.length === 0 ? (
                    <p className="px-3 py-8 text-center text-xs text-slate-400">No commands found for “{paletteText}”.</p>
                  ) : visibleCommands.map((command, index) => (
                    <div key={command.id}>
                      {(index === 0 || visibleCommands[index - 1].group !== command.group) && (
                        <p className="px-3 pb-1 pt-3 text-[9px] font-bold uppercase tracking-wider text-slate-500">{command.group}</p>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setPaletteIndex(index)}
                        onClick={() => runPaletteCommand(command)}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${index === safePaletteIndex ? "bg-[#FF3D8B]/15 text-white" : "text-slate-300 hover:bg-white/5"}`}
                      >
                        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-base">{command.emoji}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold">{command.label}</span>
                          <span className="block truncate text-[10px] text-slate-500">{command.description}</span>
                        </span>
                        {index === safePaletteIndex && <span aria-hidden="true" className="shrink-0 text-xs text-[#FF9CC2]">↵</span>}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-4 border-t border-white/10 px-4 py-2 text-[9px] text-slate-500">
                  <span>↑↓ navigate</span><span>↵ select</span><span>esc close</span>
                </div>
              </div>
            </div>,
            document.body,
          )}
      </div>
    </div>
  );
};
