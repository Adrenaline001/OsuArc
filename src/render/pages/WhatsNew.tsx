import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppsRoundedIcon from "@mui/icons-material/AppsRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import AutorenewRoundedIcon from "@mui/icons-material/AutorenewRounded";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import CleaningServicesRoundedIcon from "@mui/icons-material/CleaningServicesRounded";
import DesktopWindowsRoundedIcon from "@mui/icons-material/DesktopWindowsRounded";
import GraphicEqRoundedIcon from "@mui/icons-material/GraphicEqRounded";
import HeadphonesRoundedIcon from "@mui/icons-material/HeadphonesRounded";
import ImageRoundedIcon from "@mui/icons-material/ImageRounded";
import LayersRoundedIcon from "@mui/icons-material/LayersRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import PlayCircleOutlineRoundedIcon from "@mui/icons-material/PlayCircleOutlineRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import StorageRoundedIcon from "@mui/icons-material/StorageRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import {
  chipClass,
  glassButtonClass,
  IconFrame,
  labelClass,
  MiniStat,
  pageHeaderGlow,
  pageHeaderTint,
  sectionClass,
  SectionHeading,
} from "../components/util/ModernUI";
import { isWhatsNewDismissed, setWhatsNewDismissed } from "../lib/whatsNewSeen";

const categories = ["All", "Reliability", "Workspace"] as const;
type CategoryFilter = (typeof categories)[number];
type UpdateCategory = Exclude<CategoryFilter, "All">;

type UpdateSection = {
  id: string;
  title: string;
  description?: string;
  /** Release this improvement shipped in (shown on the card as "v1.2"). */
  version: string;
  category: UpdateCategory;
  icon: React.ReactNode;
  items: string[];
};

const updates: UpdateSection[] = [
  {
    id: "whats-13-themes",
    title: "New Color Themes",
    description: "A cleaner look with themes that apply across the whole app.",
    category: "Workspace",
    version: "1.3",
    icon: <AutoAwesomeRoundedIcon />,
    items: [
      "New theme options like Navy Pink and Gorest Green.",
      "Theme styling now applies consistently across pages and tabs.",
    ],
  },
  {
    id: "whats-13-farm-filters",
    title: "Farm Finder: More Control",
    description: "More ways to fine-tune and manage farm results.",
    category: "Workspace",
    version: "1.3",
    icon: <TuneRoundedIcon />,
    items: [
      "Added a Length (seconds) filter in Fine tune.",
      "Hide maps you don't want, show hidden maps, and unhide one-by-one or unhide all.",
    ],
  },
  {
    id: "whats-farm-accuracy-stars",
    title: "Farm Finder: Accurate PP & Stars",
    description: "PP and star ratings match in-game much more closely.",
    category: "Reliability",
    version: "1.2",
    icon: <TuneRoundedIcon />,
    items: [
      "Card PP uses real pp-calc values (fixes wrong PP numbers).",
      "PP min/max filtering uses exact PP values when available, so out-of-range maps are removed correctly.",
      "Star rating uses official in-game difficulty rating for NM/HD/FL, and pp-calc mod-adjusted stars for DT/HR/EZ/HT.",
      "Card stats show Plays for more useful farming context.",
    ],
  },
  {
    id: "whats-song-preview",
    title: "Song Previews + Mini Player",
    description: "Preview the exact song a difficulty uses.",
    category: "Workspace",
    version: "1.2",
    icon: <PlayCircleOutlineRoundedIcon />,
    items: [
      "Map Search and Farm Finder cards can play the exact song used by the selected/recommended difficulty.",
      "Shared mini player with play/pause, draggable seek, volume, and close (keeps playing across pages).",
      "Previews start faster by warming the song in the background / on hover.",
    ],
  },
  {
    id: "whats-farm-usability",
    title: "Farm Finder Improvements",
    description: "Easier to browse and filter farm maps.",
    category: "Workspace",
    version: "1.2",
    icon: <AutoAwesomeRoundedIcon />,
    items: [
      "Find similar gameplay maps from a farm card (stars/AR/BPM/length/PP feel).",
      "AR / BPM / Stars fine tune is always visible (no hidden advanced toggle).",
      "Bottom page buttons added; Prev/Next/page scrolls back up to the results.",
      "Hidden maps list supports per-map unhide and unhide all.",
    ],
  },
  {
    id: "whats-open-replay-fix",
    title: "More Reliable Open in osu!",
    description: "Reduced stuck replay/results cases.",
    category: "Reliability",
    version: "1.2",
    icon: <DesktopWindowsRoundedIcon />,
    items: [
      "Hardened the exact-difficulty open flow to reduce getting stuck on replay/results (D score) screens.",
    ],
  },
];
const totalItems = updates.reduce((total, section) => total + section.items.length, 0);

const highlights = [
  {
    title: "Song previews",
    desc: "Play the exact song a difficulty uses right on the map card.",
    target: "whats-song-preview",
    icon: <PlayCircleOutlineRoundedIcon />,
  },
  {
    title: "Mini player",
    desc: "A compact bottom-right player with seek, volume and close.",
    target: "whats-mini-player",
    icon: <GraphicEqRoundedIcon />,
  },
  {
    title: "Farm Finder previews",
    desc: "Every farm card can preview its recommended difficulty's song.",
    target: "whats-farm-songs",
    icon: <HeadphonesRoundedIcon />,
  },
];

const nextStops = [
  {
    title: "Updates",
    desc: "Check for updates and install the latest version",
    path: "/updates",
    icon: <CheckCircleOutlineRoundedIcon />,
  },
  {
    title: "Settings",
    desc: "Adjust appearance and app preferences",
    path: "/settings",
    icon: <TuneRoundedIcon />,
  },
  ...(window.localStorage.getItem("bbd-ui-preferences")?.includes("\"showCollectorSkins\":true") ? [{
    title: "Skins",
    desc: "Browse and preview in the redesigned page",
    path: "/skins",
    icon: <ImageRoundedIcon />,
  }] : []),
  {
    title: "Server Status",
    desc: "Check the live connection and transfer stats",
    path: "/status",
    icon: <StorageRoundedIcon />,
  },
];

export const WhatsNew = () => {
  const navigate = useNavigate();
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("All");
  const [query, setQuery] = useState("");
  const [version, setVersion] = useState("");
  const [seen, setSeen] = useState(false);
  const normalizedQuery = query.trim().toLowerCase();

  useEffect(() => {
    window.electron.getVersion().then((v) => {
      setVersion(v);
      setSeen(isWhatsNewDismissed(v));
    }).catch(() => undefined);
  }, []);

  const dismiss = (dontShowAgain: boolean) => {
    if (dontShowAgain && version) {
      setWhatsNewDismissed(version, true);
      setSeen(true);
    }
    navigate("/", { replace: true });
  };

  const toggleDontShowAgain = () => {
    if (!version) return;
    const next = !seen;
    setWhatsNewDismissed(version, next);
    setSeen(next);
  };

  const visibleSections = useMemo(() => {
    return updates
      .filter((section) => activeCategory === "All" || section.category === activeCategory)
      .map((section) => {
        if (!normalizedQuery) return section;
        const sectionMatches = `${section.title} ${section.description || ""} ${section.category} ${section.version ? `v${section.version}` : ""}`
          .toLowerCase()
          .includes(normalizedQuery);
        if (sectionMatches) return section;
        return {
          ...section,
          items: section.items.filter((item) => item.toLowerCase().includes(normalizedQuery)),
        };
      })
      .filter((section) => section.items.length > 0);
  }, [activeCategory, normalizedQuery]);

  const visibleItemCount = visibleSections.reduce((total, section) => total + section.items.length, 0);

  const jumpTo = (target: string) => {
    document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const resetFilters = () => {
    setQuery("");
    setActiveCategory("All");
  };

  return (
    <div className="flex flex-col gap-5 pb-4">
      <div className={`glass-panel relative overflow-hidden p-5 ${pageHeaderTint} sm:p-6`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IconFrame size="lg"><AutoAwesomeRoundedIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>Release notes</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">What&apos;s New</h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">
                Recent improvements in this workspace, grouped so you can find what matters fast.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="Open Change Log"
              onClick={() => navigate("/changelog")}
              className={glassButtonClass}
            >
              <LayersRoundedIcon fontSize="inherit" /> Open Change Log
            </button>
            <button
              type="button"
              onClick={() => dismiss(false)}
              className={glassButtonClass}
            >
              Continue
            </button>
            <button
              type="button"
              onClick={toggleDontShowAgain}
              aria-pressed={seen}
              title={seen ? "The popup is hidden on startup. Click to show it again." : "Hide the startup popup until a new version is installed."}
              className={seen
                ? "inline-flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-400/15 px-4 py-2.5 text-[12px] font-bold text-emerald-100 transition hover:bg-emerald-400/20"
                : "inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-[12px] font-bold text-slate-200 transition hover:bg-white/[0.08]"}
            >
              <CheckCircleOutlineRoundedIcon fontSize="inherit" />
              Don&apos;t show again
              <span className={seen
                ? "rounded-md bg-emerald-400/20 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-emerald-100"
                : "rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-slate-300"}
              >
                {seen ? "On" : "Off"}
              </span>
            </button>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <MiniStat label="Update groups" value={updates.length} icon={<LayersRoundedIcon />} />
          <MiniStat label="Improvements" value={totalItems} icon={<CheckCircleOutlineRoundedIcon />} accent="text-[#6ee7b7]" />
          <MiniStat label="Categories" value={categories.length - 1} icon={<AppsRoundedIcon />} />
          <MiniStat label="App version" value={version ? `v${version}` : "—"} icon={<AutoAwesomeRoundedIcon />} accent="text-[#f9a8d4]" />
        </div>

        <div className="relative mt-5 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-4">
          <span className={labelClass}>Jump to</span>
          {highlights.map((highlight) => (
            <button
              key={highlight.title}
              type="button"
              aria-label={`Go to ${highlight.title}`}
              onClick={() => jumpTo(highlight.target)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.3)] hover:text-white"
            >
              {highlight.title}
              <ChevronRightRoundedIcon className="text-slate-600" fontSize="inherit" />
            </button>
          ))}
        </div>
      </div>

      <section id="whats-highlights" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<AutoAwesomeRoundedIcon />}
          iconTone="neutral"
          eyebrow="01 / Highlights"
          title="Worth trying first"
          subtitle="The changes with the biggest day-to-day impact."
        />
        <div className="grid gap-3 md:grid-cols-3">
          {highlights.map((highlight) => (
            <button
              key={highlight.title}
              type="button"
              onClick={() => jumpTo(highlight.target)}
              className="group rounded-2xl border border-white/[0.08] bg-black/20 p-4 text-left transition hover:border-[rgba(244,114,182,0.28)] hover:bg-white/[0.03]"
            >
              <div className="flex items-start gap-3">
                <IconFrame size="sm" tone="neutral">{highlight.icon}</IconFrame>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white">{highlight.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{highlight.desc}</p>
                </div>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 transition group-hover:text-white">
                Jump to section
                <ChevronRightRoundedIcon fontSize="inherit" />
              </span>
            </button>
          ))}
        </div>
      </section>

      <section id="whats-notes" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<LayersRoundedIcon />}
          iconTone="neutral"
          eyebrow="02 / Release notes"
          title="All improvements"
          subtitle="Search or narrow by area. Original notes are preserved."
          right={
            <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-semibold text-slate-400">
              {visibleItemCount} shown
            </span>
          }
        />

        <div className="grid gap-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div className="flex flex-col gap-3">
            <div className="relative">
              <SearchRoundedIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" fontSize="small" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search updates..."
                aria-label="Search updates"
                className="w-full rounded-xl border border-white/[0.08] bg-black/25 py-2 pl-9 pr-14 text-xs text-white outline-none transition placeholder:text-slate-600 focus:border-[rgba(244,114,182,0.35)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear update search"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-500 transition hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {categories.map((category) => (
                <button
                  key={category}
                  type="button"
                  aria-label={`Filter updates by ${category}`}
                  aria-pressed={activeCategory === category}
                  onClick={() => setActiveCategory(category)}
                  className={chipClass(activeCategory === category)}
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3 text-[11px] leading-relaxed text-slate-500">
              Tip: search for <span className="text-slate-300">song</span>,{" "}
              <span className="text-slate-300">player</span>,{" "}
              <span className="text-slate-300">farm</span>, or{" "}
              <span className="text-slate-300">accuracy</span>.
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {visibleSections.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-black/20 p-8 text-center">
                <IconFrame size="md" tone="neutral"><SearchRoundedIcon /></IconFrame>
                <p className="mt-3 text-sm font-bold text-white">No matching updates</p>
                <p className="mt-1 text-xs text-slate-500">Try another search or switch back to All.</p>
                <button type="button" onClick={resetFilters} className={`${glassButtonClass} mt-4`}>
                  Reset filters
                </button>
              </div>
            ) : (
              visibleSections.map((section, index) => (
                <article
                  key={section.id}
                  id={section.id}
                  className="scroll-mt-6 rounded-2xl border border-white/[0.08] bg-black/20 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <IconFrame size="sm" tone="neutral">{section.icon}</IconFrame>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[9px] font-bold text-slate-600">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <h3 className="text-sm font-bold text-white">{section.title}</h3>
                          <span className="rounded-md border border-pink-300/25 bg-pink-400/10 px-2 py-0.5 font-mono text-[9px] font-bold text-pink-200">
                            v{section.version}
                          </span>
                          <span className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[9px] font-bold text-slate-400">
                            {section.category}
                          </span>
                        </div>
                        {section.description && (
                          <p className="mt-1 text-xs text-slate-400">{section.description}</p>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-500">
                      {section.items.length} {section.items.length === 1 ? "note" : "notes"}
                    </span>
                  </div>
                  <ul className="mt-3 grid gap-2">
                    {section.items.map((item, itemIndex) => (
                      <li
                        key={itemIndex}
                        className="flex gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2 text-xs leading-relaxed text-slate-300"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))
            )}
          </div>
        </div>
      </section>

      <section id="whats-next" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<ChevronRightRoundedIcon />}
          iconTone="neutral"
          eyebrow="03 / Recommended"
          title="Try these next"
          subtitle="Direct links to the parts of the app that changed most."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {nextStops.map((stop) => (
            <button
              key={stop.path}
              type="button"
              aria-label={`Open ${stop.title}`}
              onClick={() => navigate(stop.path)}
              className="group rounded-2xl border border-white/[0.08] bg-black/20 p-4 text-left transition hover:border-[rgba(244,114,182,0.28)] hover:bg-white/[0.03]"
            >
              <div className="flex items-start justify-between gap-2">
                <IconFrame size="sm" tone="neutral">{stop.icon}</IconFrame>
                <ChevronRightRoundedIcon className="text-slate-600 transition group-hover:text-white" fontSize="small" />
              </div>
              <p className="mt-3 text-sm font-bold text-white">{stop.title}</p>
              <p className="mt-1 text-[11px] text-slate-500">{stop.desc}</p>
            </button>
          ))}
        </div>
      </section>

      <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/20 px-4 py-4 text-center">
        <p className="text-[11px] text-slate-500">
          {seen ? "The What's New popup is hidden on startup for this version. You can always open this page from the sidebar." : "The What's New popup shows on Home when you open OsuArc. Choose \"Don't show again\" to hide it until you install a new version."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={() => dismiss(false)} className={glassButtonClass}>Continue to app</button>
          <button type="button" onClick={() => dismiss(true)} className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2.5 text-[12px] font-bold text-emerald-100 transition hover:bg-emerald-400/15">
            <CheckCircleOutlineRoundedIcon fontSize="inherit" /> Don&apos;t show again
          </button>
        </div>
      </div>
    </div>
  );
};
