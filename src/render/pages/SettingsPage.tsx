import React, { useEffect, useState } from "react";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import CleaningServicesRoundedIcon from "@mui/icons-material/CleaningServicesRounded";
import DesktopWindowsRoundedIcon from "@mui/icons-material/DesktopWindowsRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import FolderOpenRoundedIcon from "@mui/icons-material/FolderOpenRounded";
import ImageRoundedIcon from "@mui/icons-material/ImageRounded";
import LayersRoundedIcon from "@mui/icons-material/LayersRounded";
import LaunchRoundedIcon from "@mui/icons-material/LaunchRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import PaletteRoundedIcon from "@mui/icons-material/PaletteRounded";
import PersonRoundedIcon from "@mui/icons-material/PersonRounded";
import SaveRoundedIcon from "@mui/icons-material/SaveRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import SpeedRoundedIcon from "@mui/icons-material/SpeedRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import { toast } from "react-toastify";
import type { CacheClearScope } from "../../bridges/system";
import { useLocation } from "react-router-dom";

import { Settings } from "../components/Settings";
import { clearCollectorCoverMemory } from "../components/CollectorBrowser";
import { clearSkinScreenshotMemory } from "../components/SkinsBrowser";
import { useSettings, AccentColor, UiStyle, FontScale } from "../context/SettingsProvider";
import { clearSearchCacheMemory, clearSongStatusCache } from "./Query";
import {
  glassButtonClass,
  IconFrame,
  labelClass,
  largeChipClass,
  MiniStat,
  pageHeaderGlow,
  pageHeaderTint,
  SectionHeading,
  sectionClass,
} from "../components/util/ModernUI";

const accents: { id: AccentColor; label: string; color: string; soft: string }[] = [
  { id: "cyan", label: "Cyan", color: "#22D3EE", soft: "#67E8F9" },
  { id: "blue", label: "Sky", color: "#38BDF8", soft: "#7DD3FC" },
  { id: "purple", label: "Violet", color: "#A78BFA", soft: "#C4B5FD" },
  { id: "pink", label: "Pink", color: "#F472B6", soft: "#F9A8D4" },
  { id: "green", label: "Mint", color: "#34D399", soft: "#6EE7B7" },
  { id: "orange", label: "Amber", color: "#FBBF24", soft: "#FCD34D" },
  { id: "rose", label: "Rose", color: "#FB7185", soft: "#FDA4AF" },
];

type ThemeDef = { id: UiStyle; label: string; desc: string; preview: string };
const themes: ThemeDef[] = [
  { id: "neon", label: "Neon", desc: "Cyan and violet glow", preview: "radial-gradient(circle at 20% 20%, rgba(34,211,238,.65), transparent 45%), radial-gradient(circle at 80% 80%, rgba(168,85,247,.55), transparent 45%), #060b14" },
  { id: "aurora", label: "Aurora", desc: "Soft multi-color wash", preview: "radial-gradient(circle at 10% 10%, rgba(103,232,249,.55), transparent 40%), radial-gradient(circle at 90% 20%, rgba(167,139,250,.55), transparent 40%), #070d18" },
  { id: "glass", label: "Glass", desc: "Bright frosted surfaces", preview: "linear-gradient(135deg, rgba(255,255,255,.28), rgba(255,255,255,.06)), #101827" },
  { id: "midnight", label: "Midnight", desc: "Deep navy and steel", preview: "linear-gradient(180deg, #1e2d4d, #050914)" },
  { id: "ocean", label: "Ocean", desc: "Cool blue depth", preview: "radial-gradient(circle at 25% 20%, rgba(56,189,248,.55), transparent 45%), #071a2c" },
  { id: "violet", label: "Violet", desc: "Rich purple night", preview: "radial-gradient(circle at 75% 20%, rgba(167,139,250,.6), transparent 45%), #160e2d" },
  { id: "ember", label: "Ember", desc: "Warm orange glow", preview: "radial-gradient(circle at 20% 80%, rgba(251,146,60,.6), transparent 45%), #24120c" },
  { id: "forest", label: "Forest", desc: "Calm green tint", preview: "radial-gradient(circle at 80% 15%, rgba(52,211,153,.55), transparent 45%), #07231b" },
  { id: "mono", label: "Mono", desc: "Clean grayscale", preview: "linear-gradient(180deg, #353a43, #08090c)" },
  { id: "contrast", label: "Contrast", desc: "Maximum clarity", preview: "linear-gradient(135deg, #020617 70%, rgba(103,232,249,.35))" },
  { id: "minimal", label: "Minimal", desc: "Flat and distraction-free", preview: "linear-gradient(180deg, #1e293b, #0b1220)" },
  { id: "default", label: "Classic", desc: "Balanced original look", preview: "radial-gradient(circle at 45% 10%, rgba(45,91,168,.5), transparent 70%), #07101c" },
];

type ThemeGroup = { key: string; label: string; desc: string; ids: UiStyle[] };
const themeGroups: ThemeGroup[] = [
  {
    key: "vibrant",
    label: "Glowing & Vibrant",
    desc: "Bold colors with neon energy",
    ids: ["neon", "aurora", "ember", "violet"],
  },
  {
    key: "dark",
    label: "Dark & Atmospheric",
    desc: "Deep, moody interfaces",
    ids: ["midnight", "ocean", "mono", "contrast"],
  },
  {
    key: "clean",
    label: "Clean & Minimal",
    desc: "Flat, distraction-free looks",
    ids: ["glass", "minimal", "default"],
  },
  {
    key: "nature",
    label: "Nature Tones",
    desc: "Calm, organic colors",
    ids: ["forest"],
  },
];

const fontScales: { id: FontScale; label: string }[] = [
  { id: "sm", label: "Small" },
  { id: "md", label: "Default" },
  { id: "lg", label: "Large" },
];

type ResolutionDef = { id: string; label: string; width: number; height: number; desc: string };
const resolutions: ResolutionDef[] = [
  { id: "720p", label: "1280 × 720", width: 1280, height: 720, desc: "Compact laptop" },
  { id: "900p", label: "1440 × 900", width: 1440, height: 900, desc: "Balanced" },
  { id: "default", label: "1600 × 1200", width: 1600, height: 1200, desc: "Default app size" },
  { id: "1080p", label: "1920 × 1080", width: 1920, height: 1080, desc: "Full HD" },
  { id: "1440p", label: "2560 × 1440", width: 2560, height: 1440, desc: "Large display" },
];

const SEARCH_CACHE_KEYS = [
  "bbd-search-cache-v9",
  "bbd-search-cache-v8",
  "bbd-search-cache-v5",
  "bbd-search-cache-v4",
  "bbd-search-cache-v3",
  "bbd-search-cache-v2",
  "bbd-search-cache-v1",
];
const FARM_CACHE_KEYS = ["bbd-farm-cache-v1"];
const STORED_CACHE_KEYS = [...SEARCH_CACHE_KEYS, ...FARM_CACHE_KEYS];

const cacheLabels: Record<CacheClearScope, string> = {
  all: "All caches",
  profile: "Profile & PP cache",
  search: "Search & farm cache",
  maps: "Beatmaps & map cache",
  images: "Covers & images cache",
};

const formatCacheSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const readStoredCacheSize = () => {
  let bytes = 0;
  let count = 0;
  for (const key of STORED_CACHE_KEYS) {
    const value = window.localStorage.getItem(key);
    if (value === null) continue;
    bytes += value.length * 2;
    count += 1;
  }
  return { bytes, count };
};

export const SettingsPage = () => {
  const location = useLocation();
  const { settings, toggleDarkMode, setAccent, setUiStyle, setCompactMode, setAnimations, setFontScale, setSharpCorners, setShowCollectorSkins, setWindowResolution, setOsuApiKey, setOsuUsername, logoutOsuAccount } = useSettings();
  const { ui } = settings;
  const [clearingScope, setClearingScope] = useState<CacheClearScope | null>(null);
  const [storedCache, setStoredCache] = useState(readStoredCacheSize);
  const [changingResolution, setChangingResolution] = useState<string | null>(null);
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.osuApiKey);
  const [usernameDraft, setUsernameDraft] = useState(settings.osuUsername);
  const [savingProfile, setSavingProfile] = useState(false);
  const [loggingOutProfile, setLoggingOutProfile] = useState(false);

  useEffect(() => setApiKeyDraft(settings.osuApiKey), [settings.osuApiKey]);
  useEffect(() => setUsernameDraft(settings.osuUsername), [settings.osuUsername]);

  useEffect(() => {
    const state = location.state as { scrollTo?: string; t?: number } | null;
    const hashTarget = location.hash ? location.hash.replace("#", "") : "";
    const target = state?.scrollTo || hashTarget;
    if (!target) return;
    let tries = 0;
    const tryScroll = () => {
      const el = document.getElementById(target);
      if (el) {
        const scroller = el.closest("main") as HTMLElement | null;
        if (scroller) {
          const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 16;
          scroller.scrollTo({ top: Math.max(0, top), behavior: ui.animations ? "smooth" : "auto" });
        } else {
          el.scrollIntoView({ behavior: ui.animations ? "smooth" : "auto", block: "start" });
        }
        window.history.replaceState({ ...window.history.state, usr: {} }, document.title);
        return;
      }
      if (tries++ < 30) window.setTimeout(tryScroll, 50);
    };
    const id = window.setTimeout(tryScroll, 30);
    return () => window.clearTimeout(id);
  }, [location.state, location.hash, ui.animations]);

  const currentTheme = themes.find((theme) => theme.id === ui.uiStyle) || themes[0];

  const applyResolution = async (resolution: ResolutionDef) => {
    if (changingResolution) return;
    setChangingResolution(resolution.id);
    try {
      await setWindowResolution(resolution.width, resolution.height);
      toast.success(`Resolution set to ${resolution.label}`);
    } catch (e: any) {
      toast.error(e?.message || "Could not change the program resolution.");
    } finally {
      setChangingResolution(null);
    }
  };

  const currentResolution = resolutions.find(
    r => r.width === settings.windowWidth && r.height === settings.windowHeight
  );

  const applyRecommendedLook = () => {
    if (!settings.darkMode) toggleDarkMode(true);
    setAccent("rose");
    setUiStyle("neon");
    setCompactMode(true);
    setAnimations(true);
    setFontScale("md");
    setSharpCorners(false);
    toast.success("Recommended look applied");
  };

  const jumpTo = (target: string) => {
    document.getElementById(target)?.scrollIntoView({
      behavior: ui.animations ? "smooth" : "auto",
      block: "start",
    });
  };

  const saveProfileSettings = async () => {
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      await setOsuApiKey(apiKeyDraft);
      await setOsuUsername(usernameDraft);
      toast.success("osu! profile settings saved");
    } catch (e: any) {
      toast.error(e?.message || "Could not save your osu! profile settings.");
    } finally {
      setSavingProfile(false);
    }
  };

  const logoutProfile = async () => {
    if (loggingOutProfile) return;
    setLoggingOutProfile(true);
    try {
      await logoutOsuAccount();
      toast.success("osu! profile disconnected. You can save a different key now.");
    } catch (e: any) {
      toast.error(e?.message || "Could not disconnect your osu! profile.");
    } finally {
      setLoggingOutProfile(false);
    }
  };

  const clearCacheScope = async (scope: CacheClearScope) => {
    if (clearingScope) return;
    setClearingScope(scope);
    try {
      if (scope === "search" || scope === "all") {
        clearSearchCacheMemory();
        for (const key of STORED_CACHE_KEYS) window.localStorage.removeItem(key);
      }
      if (scope === "maps" || scope === "all") clearSongStatusCache();
      if (scope === "images" || scope === "all") {
        clearCollectorCoverMemory();
        clearSkinScreenshotMemory();
      }
      await window.electron.clearCaches(scope);
      setStoredCache(readStoredCacheSize());
      toast.success(scope === "all"
        ? "All caches cleared. Your next search will fetch fresh results."
        : `${cacheLabels[scope]} cleared.`);
    } catch {
      toast.error(`Could not clear ${cacheLabels[scope].toLowerCase()}.`);
    } finally {
      setClearingScope(null);
    }
  };

  const quickSteps = [
    { title: "Appearance", status: `${currentTheme.label} · ${ui.accent}`, target: "settings-appearance" },
    { title: "osu! Profile", status: settings.osuApiKey ? "Legacy key saved" : "Add a legacy key", target: "settings-profile" },
    { title: "Installation", status: settings.validPath ? `${settings.beatmapSetCount.toLocaleString()} sets found` : "Choose your osu! folder", target: "settings-downloads" },
    { title: "Window", status: `${settings.windowWidth} × ${settings.windowHeight}`, target: "settings-resolution" },
    { title: "Maintenance", status: "Clear cache manually", target: "settings-maintenance" },
  ];

  return (
    <div className="flex flex-col gap-5 pb-4">
      <div className={`glass-panel relative overflow-hidden p-5 ${pageHeaderTint} sm:p-6`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IconFrame size="lg"><TuneRoundedIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>Preferences</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Settings</h1>
              <p className="mt-1 text-sm text-slate-400">Customize appearance, behavior, and downloads</p>
            </div>
          </div>
          <button type="button" onClick={applyRecommendedLook} className={glassButtonClass}>
            <AutoAwesomeRoundedIcon fontSize="inherit" /> Use recommended look
          </button>
        </div>
        <div className="relative mt-5 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <MiniStat label="Appearance" value={`${currentTheme.label} · ${ui.accent}`} icon={<PaletteRoundedIcon />} />
          <MiniStat label="Profile" value={settings.osuApiKey ? "Connected" : "Not connected"} icon={<PersonRoundedIcon />} accent={settings.osuApiKey ? "text-[#6ee7b7]" : "text-slate-300"} />
          <MiniStat label="osu! path" value={settings.validPath ? "Ready" : "Needs setup"} icon={<FolderOpenRoundedIcon />} accent={settings.validPath ? "text-[#6ee7b7]" : "text-[#fde68a]"} />
          <MiniStat label="Downloads" value={`${settings.maxConcurrentDownloads} parallel`} icon={<SpeedRoundedIcon />} />
        </div>
        <div className="relative mt-5 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-4">
          <span className={labelClass}>Quick jumps</span>
          {quickSteps.map((step) => (
            <button
              key={step.target}
              type="button"
              onClick={() => jumpTo(step.target)}
              aria-label={`Go to ${step.title}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.3)] hover:text-white"
            >
              {step.title}
              <ChevronRightRoundedIcon className="text-slate-600" fontSize="inherit" />
            </button>
          ))}
        </div>
      </div>

      <section id="settings-appearance" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<PaletteRoundedIcon />}
          iconTone="neutral"
          eyebrow="01 / Look and feel"
          title="Appearance"
          subtitle="Theme, accents, text size, behavior, and window size. Everything is saved locally."
          right={<span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-semibold text-slate-400">Saved locally</span>}
        />

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
          <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
            <p className={labelClass}>Theme</p>
            <p className="mt-1 text-xs text-slate-400">Pick a look — the whole interface updates instantly.</p>
            {themeGroups.map((group) => (
              <div key={group.key} className="mt-5 first:mt-0">
                <h3 className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-2 px-1">
                  {group.label}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {group.ids.map((themeId) => {
                    const theme = themes.find((t) => t.id === themeId);
                    if (!theme) return null;
                    const active = ui.uiStyle === theme.id;
                    const recommended = theme.id === "neon";
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        aria-label={`Theme: ${theme.label}`}
                        aria-pressed={active}
                        onClick={() => setUiStyle(theme.id)}
                        className={`group rounded-2xl border p-2.5 text-left transition ${active ? "border-[rgba(244,114,182,0.5)] bg-[rgba(244,114,182,0.08)]" : "border-white/[0.08] bg-white/[0.02] hover:border-[rgba(244,114,182,0.25)] hover:bg-white/[0.04]"}`}
                      >
                        <div className="theme-preview relative h-12 overflow-hidden rounded-xl border border-white/10" style={{ background: theme.preview }}>
                          <div className="absolute inset-x-0 top-0 h-3.5 border-b border-white/10 bg-black/25" />
                          <div className="absolute left-2 top-5 h-5 w-10 rounded-md border border-white/15 bg-white/10" />
                          <div className="absolute left-14 top-5 h-2.5 w-14 rounded bg-white/10" />
                          <div className="absolute left-14 top-9 h-1.5 w-9 rounded bg-white/[0.07]" />
                          {active && <span className="absolute right-1.5 top-1.5 rounded-md border border-[rgba(244,114,182,0.35)] bg-[rgba(244,114,182,0.18)] px-1.5 py-0.5 text-[9px] font-bold text-white">Active</span>}
                          {recommended && !active && <span className="absolute left-1.5 top-1.5 rounded-md border border-cyan-400/30 bg-cyan-400/10 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">Recommended</span>}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">{theme.label}</span>
                          {active && <span className="rounded bg-[rgba(244,114,182,0.2)] px-1.5 py-0.5 text-[9px] font-bold text-white">On</span>}
                          {recommended && !active && <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-bold text-slate-400">Default</span>}
                        </div>
                        <p className="mt-0.5 truncate text-[10px] text-slate-500">{theme.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-4">
            <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
              <p className={labelClass}>Accent Color</p>
              <p className="mt-1 text-xs text-slate-400">Highlights and active states</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-3">
                {accents.map(a => {
                  const active = ui.accent === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAccent(a.id)}
                      className={`relative rounded-2xl border p-2.5 text-left transition ${active ? "border-[rgba(244,114,182,0.45)] bg-[rgba(244,114,182,0.08)]" : "border-white/[0.08] bg-white/[0.02] hover:border-[rgba(244,114,182,0.25)] hover:bg-white/[0.04]"}`}
                    >
                      <div className="relative h-8 overflow-hidden rounded-xl border border-white/10" style={{ background: `linear-gradient(135deg, ${a.color}, ${a.soft})` }}>
                        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,.25),transparent_45%,rgba(0,0,0,.08))]" />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white/20" style={{ backgroundColor: a.color }} />
                        <span className="truncate text-xs font-semibold text-white">{a.label}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
              <p className={labelClass}>Text Size</p>
              <p className="mt-1 text-xs text-slate-400">Scale interface text</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
                {fontScales.map(f => {
                  const active = ui.fontScale === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFontScale(f.id)}
                      className={largeChipClass(active)}
                    >
                      <span className="block text-sm font-semibold">{f.label}</span>
                      <span className={`mt-1 block text-slate-400 ${f.id === "sm" ? "text-xs" : f.id === "lg" ? "text-base" : "text-sm"}`}>Sample text</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
          <p className={labelClass}>Behavior</p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <ToggleCard label="Dark Mode" desc="Use dark theme" value={settings.darkMode} onChange={(v) => toggleDarkMode(v)} />
            <ToggleCard label="Compact Mode" desc="Smaller beatmap cards" value={ui.compactMode} onChange={setCompactMode} />
              <ToggleCard label="Show Collector & Skins" desc="Reveal hidden Collector and Skins tabs in the sidebar" value={ui.showCollectorSkins} onChange={setShowCollectorSkins} />
            <ToggleCard label="Animations" desc="UI motion effects" value={ui.animations} onChange={setAnimations} />
            <ToggleCard label="Sharp Corners" desc="Less rounded UI" value={ui.sharpCorners} onChange={setSharpCorners} />
          </div>
        </div>

        <div id="settings-resolution" className="mt-4 scroll-mt-6 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className={labelClass}>Window Resolution</p>
              <p className="mt-1 text-xs text-slate-400">Saved and restored on restart</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-right">
              <div className={labelClass}>Current</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-[#a5f3fc]">{settings.windowWidth} × {settings.windowHeight}</div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {resolutions.map(resolution => {
              const active = currentResolution?.id === resolution.id;
              return (
                <button
                  key={resolution.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void applyResolution(resolution)}
                  disabled={changingResolution !== null}
                  className={`rounded-2xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border-[rgba(244,114,182,0.45)] bg-[rgba(244,114,182,0.07)]" : "border-white/[0.08] bg-black/20 hover:border-[rgba(244,114,182,0.25)] hover:bg-white/[0.04]"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-white">{resolution.label}</span>
                    {active && <span className="rounded bg-[rgba(244,114,182,0.2)] px-1.5 py-0.5 text-[9px] font-bold text-white">Active</span>}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">{resolution.desc}</div>
                  {changingResolution === resolution.id && <div className="mt-1 text-[10px] font-semibold text-[#f9a8d4]">Applying…</div>}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<PersonRoundedIcon />}
          iconTone="neutral"
          eyebrow="02 / Account and downloads"
          title="Account & downloads"
          subtitle="Connect your osu! profile and choose where files are installed."
        />
        <div className="grid gap-4 xl:grid-cols-2">
          <div id="settings-profile" className="scroll-mt-6 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <IconFrame size="sm" tone="neutral"><PersonRoundedIcon /></IconFrame>
                <h3 className="text-sm font-semibold text-white">osu! Profile</h3>
              </div>
              <span className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold ${settings.osuApiKey ? "border-[rgba(110,231,183,0.25)] bg-[rgba(16,185,129,0.08)] text-[#6ee7b7]" : "border-white/10 bg-white/[0.03] text-slate-400"}`}>
                {settings.osuApiKey ? "Legacy key saved" : "Key needed"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">Add a legacy API key for live pp, level, accuracy, top plays, and recent plays on Home.</p>
                        <details open className="group mt-3 rounded-2xl border border-white/[0.08] bg-black/20">
              <summary className="flex cursor-pointer items-center gap-3 rounded-2xl px-4 py-3 text-xs font-bold text-[#a5f3fc]">
                <IconFrame size="sm" tone="neutral"><LaunchRoundedIcon /></IconFrame>
                <span>Quick guide — connect your osu! profile</span>
                <ExpandMoreRoundedIcon className="ml-auto text-slate-500 transition-transform duration-300 group-open:rotate-180" fontSize="small" />
              </summary>
              <div className="border-t border-white/[0.07] px-4 py-4">
                <div className="grid gap-3">
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                    <p className="text-[11px] font-bold text-white">1. Open the official osu! Legacy API page</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">Click the button below. It opens your osu! account settings page on the Legacy API section.</p>
                    <p className="mt-1 select-all break-all font-mono text-[10px] text-[#a5f3fc]">https://osu.ppy.sh/home/account/edit#legacy-api</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                    <p className="text-[11px] font-bold text-white">2. Create and copy your Legacy API key</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">On that osu! page, find <span className="text-slate-200">Legacy API</span>, create a new key (any app name is fine), then copy it. The key is <span className="text-slate-200">40 characters</span> using only <span className="font-mono text-slate-200">0-9</span> and <span className="font-mono text-slate-200">a-f</span>.</p>
                    <p className="mt-1 text-[10px] text-amber-200/90">Important: use the Legacy API key, not an OAuth client secret/token.</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                    <p className="text-[11px] font-bold text-white">3. Paste it into OsuArc</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">Paste the key into <span className="text-slate-200">Legacy API key</span> below. Username is optional - if blank, OsuArc uses your username from your local osu! config.</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3">
                    <p className="text-[11px] font-bold text-white">4. Save and refresh Home</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">Click <span className="text-slate-200">Save profile settings</span>, go to <span className="text-slate-200">Home</span>, and press <span className="text-slate-200">Refresh</span> in the osu! Profile card.</p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.electron.openUrl("https://osu.ppy.sh/home/account/edit#legacy-api")}
                    aria-label="Open osu! legacy API page"
                    className={glassButtonClass}
                  >
                    <LaunchRoundedIcon fontSize="inherit" /> Open profile edit page ↗
                  </button>
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
                  Your key is stored locally in this app only. It is hidden after saving and never printed in logs by OsuArc.
                </p>
              </div>
            </details>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                <span className="text-xs font-semibold text-slate-300">osu! username (optional)</span>
                <input
                  type="text"
                  value={usernameDraft}
                  onChange={(event) => setUsernameDraft(event.target.value)}
                  aria-label="osu! username"
                  placeholder="osu! username"
                  className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none transition focus:border-[rgba(244,114,182,0.45)]"
                />
              </label>
              <label className="block rounded-2xl border border-white/[0.08] bg-black/20 p-4">
                <span className="text-xs font-semibold text-slate-300">Legacy API key</span>
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(event) => setApiKeyDraft(event.target.value)}
                  aria-label="osu! legacy API key"
                  placeholder="Paste your osu! API key"
                  autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none transition focus:border-[rgba(244,114,182,0.45)]"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void saveProfileSettings()}
                disabled={savingProfile}
                className={glassButtonClass}
              >
                <SaveRoundedIcon fontSize="inherit" /> {savingProfile ? "Saving…" : "Save profile settings"}
              </button>
              {settings.osuApiKey && (
                <button
                  type="button"
                  onClick={() => void logoutProfile()}
                  disabled={loggingOutProfile}
                  aria-label="Log out of osu! profile"
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-300/25 bg-rose-400/[0.07] px-4 py-2.5 text-xs font-bold text-rose-100 transition hover:border-rose-300/50 hover:bg-rose-400/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <LogoutRoundedIcon fontSize="inherit" /> {loggingOutProfile ? "Disconnecting…" : "Log out / switch account"}
                </button>
              )}
              {settings.osuApiKey && !loggingOutProfile && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6ee7b7]">
                  <CheckCircleOutlineRoundedIcon fontSize="inherit" /> API key saved locally
                </span>
              )}
            </div>
          </div>

          <Settings />
        </div>
      </section>

      <section id="settings-maintenance" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<CleaningServicesRoundedIcon />}
          iconTone="neutral"
          eyebrow="03 / Maintenance"
          title="Cache & Performance"
          subtitle="Clear only what you need. Appearance, paths, profile, and download settings are never cleared."
        />
        <div className="grid gap-3 xl:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]">
          <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
            <div className="flex items-start gap-3">
              <IconFrame size="sm" tone="neutral"><CleaningServicesRoundedIcon /></IconFrame>
              <div className="min-w-0">
                <p className={labelClass}>Saved cache</p>
                <p className="mt-1 text-xl font-black text-white">{formatCacheSize(storedCache.bytes)}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {storedCache.count} saved search/farm entries · in-memory caches clear instantly
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <CacheButton
              icon={<PersonRoundedIcon />}
              label="Profile & PP"
              desc="Profile, beatmap, map PP, play PP"
              ariaLabel="Clear profile and PP cache"
              busy={clearingScope === "profile"}
              disabled={clearingScope !== null}
              onClick={() => void clearCacheScope("profile")}
            />
            <CacheButton
              icon={<SearchRoundedIcon />}
              label="Search & farm"
              desc="Saved searches and farm results"
              ariaLabel="Clear search and farm cache"
              busy={clearingScope === "search"}
              disabled={clearingScope !== null}
              onClick={() => void clearCacheScope("search")}
            />
            <CacheButton
              icon={<LayersRoundedIcon />}
              label="Beatmaps & maps"
              desc="Details, map PP, song status"
              ariaLabel="Clear beatmaps and maps cache"
              busy={clearingScope === "maps"}
              disabled={clearingScope !== null}
              onClick={() => void clearCacheScope("maps")}
            />
            <CacheButton
              icon={<ImageRoundedIcon />}
              label="Covers & images"
              desc="Collector, skin, and map covers"
              ariaLabel="Clear covers and images cache"
              busy={clearingScope === "images"}
              disabled={clearingScope !== null}
              onClick={() => void clearCacheScope("images")}
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
          <button
            type="button"
            aria-label="Clear all caches"
            onClick={() => void clearCacheScope("all")}
            disabled={clearingScope !== null}
            className="inline-flex items-center gap-2 rounded-xl border border-[rgba(248,113,113,0.28)] bg-[rgba(239,68,68,0.08)] px-4 py-2 text-sm font-semibold text-[#fecaca] transition hover:bg-[rgba(239,68,68,0.14)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CleaningServicesRoundedIcon fontSize="inherit" /> {clearingScope === "all" ? "Clearing…" : "Clear cache"}
          </button>
          <p className="text-[11px] text-slate-500">Clear cache still clears every category at once.</p>
        </div>
      </section>
    </div>
  );
};

const ToggleCard = ({ label, desc, value, onChange }: { label: string; desc: string; value: boolean; onChange: (v: boolean) => void }) => (
  <button
    type="button"
    aria-pressed={value}
    onClick={() => onChange(!value)}
    className={`${largeChipClass(value)} flex w-full items-center justify-between gap-3 text-left`}
  >
    <span className="min-w-0">
      <span className="block truncate text-sm font-semibold text-white">{label}</span>
      <span className="mt-0.5 block truncate text-[11px] text-slate-400">{desc}</span>
    </span>
    <span className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold ${value ? "bg-[rgba(244,114,182,0.22)] text-white" : "bg-white/10 text-slate-400"}`}>
      {value ? "On" : "Off"}
    </span>
  </button>
);

const CacheButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  desc: string;
  ariaLabel: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}> = ({ icon, label, desc, ariaLabel, busy, disabled, onClick }) => (
  <button
    type="button"
    aria-label={ariaLabel}
    onClick={onClick}
    disabled={disabled}
    className={`${glassButtonClass} w-full !justify-start !px-3.5 !py-3`}
  >
    <IconFrame size="sm" tone="neutral">{icon}</IconFrame>
    <span className="min-w-0 text-left">
      <span className="block text-xs font-semibold text-white">{busy ? "Clearing…" : label}</span>
      <span className="mt-0.5 block truncate text-[10px] text-slate-500">{desc}</span>
    </span>
  </button>
);
