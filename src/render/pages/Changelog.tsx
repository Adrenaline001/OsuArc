import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppsRoundedIcon from "@mui/icons-material/AppsRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import LayersRoundedIcon from "@mui/icons-material/LayersRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { changeLog } from "../assets/changelog";
import { ChangeLogVersion, formatChangeLogDate } from "../components/ChangeLogVersion";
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

const categories = Array.from(
  new Set(changeLog.reduce<string[]>((acc, release) => acc.concat(release.changes.map((group) => group.title)), []))
);
const totalGroups = changeLog.reduce((total, release) => total + release.changes.length, 0);
const totalChanges = changeLog.reduce(
  (total, release) => total + release.changes.reduce((sum, group) => sum + group.changes.length, 0),
  0,
);
const latestRelease = changeLog[0];
const allVersions = () => new Set(changeLog.map((release) => release.version));

const relatedStops = [
  { title: "What's New", desc: "See the latest workspace highlights", path: "/whats-new", icon: <AutoAwesomeRoundedIcon /> },
  { title: "Settings", desc: "Try the redesigned appearance controls", path: "/settings", icon: <AppsRoundedIcon /> },
  { title: "Map Search", desc: "Use the expanded filter workspace", path: "/query", icon: <SearchRoundedIcon /> },
  { title: "Server Status", desc: "Check the live connection and metrics", path: "/status", icon: <LayersRoundedIcon /> },
];

export const Changelog = () => {
  const navigate = useNavigate();
  const [activeCategory, setActiveCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [expandedVersions, setExpandedVersions] = useState<Set<string>>(allVersions);
  const normalizedQuery = query.trim().toLowerCase();

  const visibleReleases = useMemo(() => {
    return changeLog
      .map((release) => {
        const releaseMatches = `v${release.version} ${formatChangeLogDate(release.date)}`
          .toLowerCase()
          .includes(normalizedQuery);
        const groups = release.changes
          .filter((group) => activeCategory === "All" || group.title === activeCategory)
          .map((group) => {
            if (!normalizedQuery || releaseMatches || group.title.toLowerCase().includes(normalizedQuery)) {
              return group;
            }
            return {
              ...group,
              changes: group.changes.filter((text) => text.toLowerCase().includes(normalizedQuery)),
            };
          })
          .filter((group) => group.changes.length > 0);
        return { release, groups };
      })
      .filter((entry) => entry.groups.length > 0);
  }, [activeCategory, normalizedQuery]);

  const visibleChangeCount = visibleReleases.reduce(
    (total, entry) => total + entry.groups.reduce((sum, group) => sum + group.changes.length, 0),
    0,
  );

  const jumpTo = (target: string) => {
    document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleVersion = (version: string) => {
    setExpandedVersions((previous) => {
      const next = new Set(previous);
      if (next.has(version)) next.delete(version);
      else next.add(version);
      return next;
    });
  };

  const updateQuery = (value: string) => {
    setQuery(value);
    if (value.trim()) setExpandedVersions(allVersions());
  };

  const selectCategory = (category: string) => {
    setActiveCategory(category);
    if (category !== "All") setExpandedVersions(allVersions());
  };

  const resetFilters = () => {
    setQuery("");
    setActiveCategory("All");
    setExpandedVersions(allVersions());
  };

  return (
    <div className="flex flex-col gap-5 pb-4">
      <div className={`glass-panel relative overflow-hidden p-5 ${pageHeaderTint} sm:p-6`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IconFrame size="lg"><LayersRoundedIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>History</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Change Log</h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">
                Bundled release history, grouped by version and category.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Open What's New page"
            onClick={() => navigate("/whats-new")}
            className={glassButtonClass}
          >
            <AutoAwesomeRoundedIcon fontSize="inherit" /> Open What&apos;s New
          </button>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <MiniStat label="Versions" value={changeLog.length} icon={<LayersRoundedIcon />} />
          <MiniStat label="Change groups" value={totalGroups} icon={<AppsRoundedIcon />} />
          <MiniStat label="Changes" value={totalChanges} icon={<AutoAwesomeRoundedIcon />} accent="text-[#6ee7b7]" />
          <MiniStat label="Latest release" value={`v${latestRelease.version}`} icon={<ChevronRightRoundedIcon />} />
        </div>

        <div className="relative mt-5 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-4">
          <span className={labelClass}>Jump to</span>
          {[
            { label: "Latest release", target: "changelog-latest" },
            { label: "Timeline", target: "changelog-history" },
            { label: "Related places", target: "changelog-related" },
          ].map((step) => (
            <button
              key={step.target}
              type="button"
              aria-label={`Go to ${step.label}`}
              onClick={() => jumpTo(step.target)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[rgba(244,114,182,0.3)] hover:text-white"
            >
              {step.label}
              <ChevronRightRoundedIcon className="text-slate-600" fontSize="inherit" />
            </button>
          ))}
        </div>
      </div>

      <section id="changelog-latest" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<AutoAwesomeRoundedIcon />}
          iconTone="neutral"
          eyebrow="01 / Latest release"
          title={`v${latestRelease.version}`}
          subtitle={`${formatChangeLogDate(latestRelease.date)} · ${latestRelease.changes.length} groups · ${latestRelease.changes.reduce((sum, group) => sum + group.changes.length, 0)} changes`}
          right={
            <button
              type="button"
              aria-label={`Go to ${latestRelease.version} details`}
              onClick={() => jumpTo(`changelog-version-${latestRelease.version.replace(/[^a-z0-9]/gi, "-")}`)}
              className={glassButtonClass}
            >
              View details <ChevronRightRoundedIcon fontSize="inherit" />
            </button>
          }
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {latestRelease.changes.map((group) => (
            <button
              key={group.title}
              type="button"
              onClick={() => {
                setActiveCategory(group.title);
                setExpandedVersions(allVersions());
                jumpTo("changelog-history");
              }}
              aria-label={`Show ${group.title} changes`}
              className="group rounded-2xl border border-white/[0.08] bg-black/20 p-4 text-left transition hover:border-[rgba(244,114,182,0.28)] hover:bg-white/[0.03]"
            >
              <div className="flex items-start justify-between gap-2">
                <IconFrame size="sm" tone="neutral"><LayersRoundedIcon /></IconFrame>
                <ChevronRightRoundedIcon className="text-slate-600 transition group-hover:text-white" fontSize="small" />
              </div>
              <p className="mt-3 text-sm font-bold text-white">{group.title}</p>
              <p className="mt-1 text-[11px] text-slate-500">{group.changes.length} recorded changes</p>
            </button>
          ))}
        </div>
      </section>

      <section id="changelog-history" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<LayersRoundedIcon />}
          iconTone="neutral"
          eyebrow="02 / History"
          title="Release timeline"
          subtitle="Expand a version to see every bundled change."
          right={
            <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-semibold text-slate-400">
              {visibleChangeCount} shown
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
                onChange={(event) => updateQuery(event.target.value)}
                placeholder="Search change log..."
                aria-label="Search change log"
                className="w-full rounded-xl border border-white/[0.08] bg-black/25 py-2 pl-9 pr-14 text-xs text-white outline-none transition placeholder:text-slate-600 focus:border-[rgba(244,114,182,0.35)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear change log search"
                  onClick={() => updateQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-500 transition hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {["All", ...categories].map((category) => (
                <button
                  key={category}
                  type="button"
                  aria-label={`Filter changes by ${category}`}
                  aria-pressed={activeCategory === category}
                  onClick={() => selectCategory(category)}
                  className={chipClass(activeCategory === category)}
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label="Expand all versions"
                onClick={() => setExpandedVersions(allVersions())}
                className={glassButtonClass}
              >
                <ExpandMoreRoundedIcon fontSize="inherit" /> Expand all
              </button>
              <button
                type="button"
                aria-label="Collapse all versions"
                onClick={() => setExpandedVersions(new Set())}
                className={glassButtonClass}
              >
                <ChevronRightRoundedIcon fontSize="inherit" /> Collapse all
              </button>
            </div>

            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3 text-[11px] leading-relaxed text-slate-500">
              Tip: search for <span className="text-slate-300">download</span>,{" "}
              <span className="text-slate-300">query</span>, or{" "}
              <span className="text-slate-300">server</span>.
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            {visibleReleases.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-black/20 p-8 text-center">
                <IconFrame size="md" tone="neutral"><SearchRoundedIcon /></IconFrame>
                <p className="mt-3 text-sm font-bold text-white">No matching changes</p>
                <p className="mt-1 text-xs text-slate-500">Try another search or switch back to All.</p>
                <button type="button" onClick={resetFilters} className={`${glassButtonClass} mt-4`}>
                  Reset filters
                </button>
              </div>
            ) : (
              visibleReleases.map(({ release, groups }, index) => (
                <div
                  key={release.version}
                  id={`changelog-version-${release.version.replace(/[^a-z0-9]/gi, "-")}`}
                  className="scroll-mt-6"
                >
                  <ChangeLogVersion
                    item={release}
                    groups={groups}
                    latest={index === 0}
                    expanded={expandedVersions.has(release.version)}
                    onToggle={() => toggleVersion(release.version)}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <section id="changelog-related" className={`${sectionClass} scroll-mt-6`}>
        <SectionHeading
          icon={<ChevronRightRoundedIcon />}
          iconTone="neutral"
          eyebrow="03 / Recommended"
          title="Related places"
          subtitle="Jump to the parts of the app connected to these releases."
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {relatedStops.map((stop) => (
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
        This page reads the bundled change log only. No network requests are made here.
      </p>
    </div>
  );
};
