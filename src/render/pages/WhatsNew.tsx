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

const categories = ["All", "Search", "Appearance", "Workspace", "Reliability"] as const;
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
    id: "whats-smaller-cards",
    title: "Smaller Beatmap Cards",
    description: "Compact Mode now shrinks cards without changing the design you like.",
    category: "Appearance",
    icon: <TuneRoundedIcon />,
    items: [
      "Beatmap cards on Home, Map Search, and Farm Finder are smaller when Compact Mode is on.",
      "More maps fit on screen, with the same colors, buttons, stats, and layout style.",
      "Enable it in Settings → Appearance → Behavior → Compact Mode.",
    ],
  },
  {
    id: "whats-steady-scores",
    title: "Steady Score Lists",
    description: "Top plays and recent plays stay still while live stats update.",
    category: "Reliability",
    icon: <AutorenewRoundedIcon />,
    items: [
      "Fixed the score lists replaying their entrance animation on every dashboard tick.",
      "Dashboard cards and score rows now keep the same component identity across re-renders.",
      "Profile data still refreshes in the background without interrupting the lists.",
    ],
  },
  {
    id: "whats-fresh-install",
    title: "Fresh Install Setup",
    description: "Your osu! folder is found on this PC automatically.",
    category: "Reliability",
    icon: <DesktopWindowsRoundedIcon />,
    items: [
      "The app now detects osu! from the Windows registry, Steam libraries, and the running game on first launch.",
      "The detected folder is saved locally for downloads and Download & play, so a friend's install never uses your path.",
      "Stale temporary download paths from another computer are reset to the detected osu! drive.",
    ],
  },
  {
    id: "whats-quiet-profile",
    title: "Quiet Profile Refresh",
    description: "Live osu! stats stay visible while they update.",
    category: "Reliability",
    icon: <AutorenewRoundedIcon />,
    items: [
      "Automatic profile refreshes now run silently instead of showing a loading spinner every minute.",
      "Failed refreshes wait five minutes before trying again, and never erase a working profile.",
      "Manual Refresh and Log out / switch still work exactly as before.",
    ],
  },
  {
    id: "whats-picker-mods",
    title: "More Picker Mods",
    description: "Next Play Picker now covers no-mod and triple-mod picks.",
    category: "Search",
    icon: <TuneRoundedIcon />,
    items: [
      "Added NM and HDHRDT buttons beside HD, HR, DT, and HDDT.",
      "Mod buttons now read NM, HD, HR, DT, HDDT, HDHRDT in that order, with NM selected by default.",
      "HDHRDT is mapped to the bundled farm index's HDDTHR PP pool so the picks are real.",
    ],
  },
  {
    id: "whats-account-logout",
    title: "Log Out / Switch Account",
    description: "Disconnect your saved osu! profile in one click, from Home or Settings.",
    category: "Reliability",
    icon: <LogoutRoundedIcon />,
    items: [
      "Added a Log out / switch account button to the Home profile panel.",
      "Added the same control to Settings beside Save profile settings.",
      "Logging out removes the saved legacy API key, osu! username, cached profile data, and PP history from this device.",
      "The app now returns to the Add API key state immediately after disconnecting.",
    ],
  },
  {
    id: "whats-updates",
    title: "One-Click Program Updates",
    description: "A proper Update page with a visible shortcut beside the app version.",
    category: "Reliability",
    icon: <CheckCircleOutlineRoundedIcon />,
    items: [
      "Added an Update page that checks GitHub Releases for a newer installer.",
      "Download & install now fetches the newest Windows .exe and launches it for you.",
      "Live progress, release notes, version details, and checksum verification are shown in one place.",
      "The Update pill sits beside the version in the sidebar so it is available from every page.",
    ],
  },
  {
    id: "whats-map-filters",
    title: "New Map-Type Filters",
    description: "More ways to find the beatmaps you want in Simple and Advanced filters.",
    category: "Search",
    icon: <SearchRoundedIcon />,
    items: [
      "Added map types: Stream, Jump, Single Tap, Alternate, Tech, Speed, and Finger Control.",
      "Added them to the Simple filter UI and filter aliases/rules.",
      "Improved Go detection heuristics in the API source for more accurate classification.",
      "Note: live filtering for the newest map types needs a server/API that supports the new fields. If the live server doesn't support them yet, the app now shows a clear message instead of a raw 500 error.",
    ],
  },
  {
    id: "whats-query-ui",
    title: "Query & Filter UI",
    description: "Cleaner layout and easier mode/category selection.",
    category: "Search",
    icon: <TuneRoundedIcon />,
    items: [
      "Moved Game Mode and Status into a prominent top section in Simple mode.",
      "Redesigned filter categories into icon cards with descriptions for faster navigation.",
      "Updated Simple/Advanced mode toggle styling and filter header layout.",
      "Polished Simple filter inputs (dropdowns, sliders, min/max, text, yes/no switches).",
    ],
  },
  {
    id: "whats-settings",
    title: "Settings & Appearance",
    description: "More control over how the program looks and feels.",
    category: "Appearance",
    icon: <PaletteRoundedIcon />,
    items: [
      "Added a new Settings tab with an Appearance section.",
      "Rebuilt osu!Collector import: pick a map type, browse multiple collections, preview beatmaps, filter by Star Rating/BPM sliders, and download full or filtered sets.",
      "Polished Collector preview UI: cleaner map cards, badges, SR/BPM sliders, and image fallback for missing covers.",
      "Redesigned Downloads page: cleaner stats cards, clearer overall progress, and simplified download cards with status/ETA/actions.",
      "Added accent color options (Blue, Cyan, Green, Purple, Pink, Orange, Rose) with live preview swatches.",
      "Added interface themes: Neon, Aurora, Glass, Midnight, Ocean, Violet, Ember, Forest, Mono, Contrast, Minimal, and Classic.",
      "Added Compact Mode and Animations toggles; preferences are saved locally.",
      "Redesigned Settings with a live status hero, compact quick jumps, three clear sections, all appearance choices open at once, and a one-click recommended look. Program Style became a Theme gallery with twelve visible themes. Removed the duplicate Dark Mode toggle, repeated Settings title, and redundant About panel.",
      "Added granular cache controls: clear Profile & PP, Search & farm, Beatmaps & maps, or Covers & images separately, with a saved-cache readout. The original Clear cache button still clears everything.",
      "Redesigned What's New with a live highlights hero, category filters, instant search, and quick links to the areas that changed most.",
    ],
  },
  {
    id: "whats-experience",
    title: "App Experience",
    description: "Small quality-of-life improvements.",
    category: "Workspace",
    icon: <AppsRoundedIcon />,
    items: [
      "Added Reload UI and Restart App actions in the sidebar (full restart applies main/preload changes).",
      "Added clearer error message when a selected map-type filter isn’t supported by the live server.",
      "Improved Home and general styling for a cleaner look.",
      "Redesigned Server Status with live KPI cards, download progress, a database composition chart, traffic stats, and recommended quick links.",
      "Redesigned Collector with one pink glass hero, a two-column Discover panel with playstyle/sort/mode controls plus inline recommendations and quick links, neutral glass library and preview panels, and cleaner collection cards; Downloads also got matching glass panels, KPI tiles, and white SVG icons in subtle pink frames.",
      "Added a Home server pulse card showing connection state, active downloads, and catalog size from existing metrics.",
      "Redesigned Map Search results with a glass results/toolbar panel, compact stat tiles, cleaner PP and accuracy panels, neutral card surfaces, and unchanged actions and pagination.",
      "Collector preview map rows now open the exact map in Map Search instead of the osu! website, with the search and details handoff applied automatically.",
      "Completely redesigned the whole Collector workspace: a cleaner hero with KPI tiles, a numbered Discover command deck, compact collection rows with inline stats and selected rails, and a matching preview panel with meta chips, filter cards, and map rows.",
      "Collector previews now show 12 maps per page with page controls above the list, and tell you how many maps in the collection are missing from your osu! Songs folder.",
      "Redesigned the whole Skins page with a KPI hero, a numbered Discover command deck, neutral result cards and a refined preview. Previews now show how many variants are missing from your osu! Skins folder and link straight to Downloads.",
      "Added a prominent per-map Keep / Skip video control on map cards and active Downloads only for maps that actually contain video. Each card remembers its own choice, so changing one map never changes the others, and Collector has a large All queued maps control for setting them together. Without video downloads strip video files and osu! video events from the .osz after it downloads, while notes, timing and difficulty data stay untouched.",
      "Rebuilt Farm Finder around random map batches. Pick Stream, Jump, Speed, or Popular maps (top plays + favourites) and it shuffles a fresh batch from that category. A new map-source switch shows all maps, only maps you own, or only maps you don't have, with Get & play downloading a missing set and opening it in osu! when ready. Cards now show why each map was picked, cleaner stats and clearer library status, and the Card mods picker lists every chip including the six that are always shown.",
      "Map Search's 🎯 mods picker now uses that same full-list popup design: it floats above the cards, marks the six always-on chips with 🔒, shows every available mod in one place, and keeps reorder, hide, show and All controls.",
    ],
  },
  {
    id: "whats-reliability",
    title: "Dev / Startup Reliability",
    description: "Fewer local startup conflicts during development.",
    category: "Reliability",
    icon: <DesktopWindowsRoundedIcon />,
    items: [
      "Added automatic dev/logger port selection in Electron Forge webpack config.",
      "Supports BBD_PORT and BBD_LOGGER_PORT environment overrides.",
      "Fixed dev HMR websocket/CSP issues by using 127.0.0.1 and allowing localhost connect-src.",
    ],
  },
];

const totalItems = updates.reduce((total, section) => total + section.items.length, 0);

const highlights = [
  {
    title: "12 real themes",
    desc: "Neon through Classic now reskin the whole program, not just a small preview.",
    target: "whats-settings",
    icon: <PaletteRoundedIcon />,
  },
  {
    title: "Scoped cache clearing",
    desc: "Clear Profile & PP, Search, Maps, or Images without clearing everything.",
    target: "whats-settings",
    icon: <CleaningServicesRoundedIcon />,
  },
  {
    title: "Collector + Skins",
    desc: "Two redesigned workspaces with live KPIs, cleaner cards, and better previews.",
    target: "whats-experience",
    icon: <ImageRoundedIcon />,
  },
];

const nextStops = [
  {
    title: "Settings",
    desc: "Try a theme or the new cache controls",
    path: "/settings",
    icon: <TuneRoundedIcon />,
  },
  {
    title: "Map Search",
    desc: "Use the expanded map-type filters",
    path: "/query",
    icon: <SearchRoundedIcon />,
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
