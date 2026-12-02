import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppsRoundedIcon from "@mui/icons-material/AppsRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import AutorenewRoundedIcon from "@mui/icons-material/AutorenewRounded";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import CleaningServicesRoundedIcon from "@mui/icons-material/CleaningServicesRounded";
import DesktopWindowsRoundedIcon from "@mui/icons-material/DesktopWindowsRounded";
import ImageRoundedIcon from "@mui/icons-material/ImageRounded";
import LayersRoundedIcon from "@mui/icons-material/LayersRounded";
import LogoutRoundedIcon from "@mui/icons-material/LogoutRounded";
import PaletteRoundedIcon from "@mui/icons-material/PaletteRounded";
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

const categories = ["All", "Reliability", "Workspace"] as const;
type CategoryFilter = (typeof categories)[number];
type UpdateCategory = Exclude<CategoryFilter, "All">;

type UpdateSection = {
  id: string;
  title: string;
  description?: string;
  category: UpdateCategory;
  icon: React.ReactNode;
  items: string[];
};

const updates: UpdateSection[] = [
  {
    id: "whats-updates",
    title: "Clearer In-App Updates",
    description: "Updates are easier to notice and install.",
    category: "Reliability",
    icon: <CheckCircleOutlineRoundedIcon />,
    items: [
      "The sidebar shows a clear green update indicator only when a new version is available.",
      "The Updates page is always available from the sidebar so you can check manually.",
      "After download, the installer now launches through Windows so the setup window/UAC appears correctly.",
    ],
  },
  {
    id: "whats-install-location",
    title: "Choose Install Location",
    description: "Windows installer now lets you pick where OsuArc is installed.",
    category: "Workspace",
    icon: <DesktopWindowsRoundedIcon />,
    items: [
      "The Windows installer is NSIS-based and allows selecting a custom install folder (C/D/F/etc.).",
      "This replaces the old Squirrel-style installer behavior that installed to a fixed location.",
    ],
  },
  {
    id: "whats-cleanup",
    title: "Public Release Cleanup",
    description: "Personal/local data removed from the public build.",
    category: "Reliability",
    icon: <CleaningServicesRoundedIcon />,
    items: [
      "Removed personal UI placeholders and cleaned package metadata for public release.",
      "Local-only files/folders like Songs, Skins, bbd-temp, and AI notes are ignored by git.",
      "No .env/token/secret files were included in tracked files or packaged app resources.",
    ],
  },
  {
    id: "whats-osuarc",
    title: "OsuArc Desktop Improvements",
    description: "The core OsuArc desktop experience continues to improve.",
    category: "Workspace",
    icon: <AutoAwesomeRoundedIcon />,
    items: [
      "OsuArc branding/packaging and update flow are configured for the Adrenaline001/OsuArc repository.",
      "Farm Finder and UI cleanup fixes from recent development are included.",
      "Collector and Skins remain available behind a Settings toggle when you want them.",
    ],
  },
];
const totalItems = updates.reduce((total, section) => total + section.items.length, 0);

const highlights = [
  {
    title: "Update indicator",
    desc: "A clear green update badge appears only when a new version is available.",
    target: "whats-updates",
    icon: <CheckCircleOutlineRoundedIcon />,
  },
  {
    title: "Install location",
    desc: "The Windows installer lets you choose where to install OsuArc.",
    target: "whats-install-location",
    icon: <DesktopWindowsRoundedIcon />,
  },
  {
    title: "Public cleanup",
    desc: "Personal/local data removed and local-only files kept out of git.",
    target: "whats-cleanup",
    icon: <CleaningServicesRoundedIcon />,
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
  const normalizedQuery = query.trim().toLowerCase();

  const visibleSections = useMemo(() => {
    return updates
      .filter((section) => activeCategory === "All" || section.category === activeCategory)
      .map((section) => {
        if (!normalizedQuery) return section;
        const sectionMatches = `${section.title} ${section.description || ""} ${section.category}`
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
          <button
            type="button"
            aria-label="Open Change Log"
            onClick={() => navigate("/changelog")}
            className={glassButtonClass}
          >
            <LayersRoundedIcon fontSize="inherit" /> Open Change Log
          </button>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <MiniStat label="Update groups" value={updates.length} icon={<LayersRoundedIcon />} />
          <MiniStat label="Improvements" value={totalItems} icon={<CheckCircleOutlineRoundedIcon />} accent="text-[#6ee7b7]" />
          <MiniStat label="Categories" value={categories.length - 1} icon={<AppsRoundedIcon />} />
          <MiniStat label="Latest focus" value="Accounts" icon={<PaletteRoundedIcon />} />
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
              Tip: search for <span className="text-slate-300">theme</span>,{" "}
              <span className="text-slate-300">cache</span>,{" "}
              <span className="text-slate-300">collector</span>, or{" "}
              <span className="text-slate-300">skins</span>.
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

      <p className="text-center text-[11px] text-slate-600">
        This page is generated from the local release-note list. No network requests are made here.
      </p>
    </div>
  );
};
