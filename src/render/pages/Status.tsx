import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { bytesToFileSize } from "../util/fileSize";
import { useStatus } from "../context/StatusProvider";
import { pageHeaderGlow, pageHeaderTint } from "../components/util/ModernUI";

const formatBytes = (value: number) => (value > 0 ? bytesToFileSize(value) : "0 B");
const formatRate = (value: number) => `${formatBytes(value)}/s`;
const formatCount = (value: number) => Math.max(0, Math.round(value)).toLocaleString();

const Glyph: React.FC<{ children: React.ReactNode; small?: boolean }> = ({ children, small }) => (
  <span
    className={`grid shrink-0 place-items-center rounded-xl border border-pink-400/25 bg-pink-500/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,.08)] ${
      small ? "h-8 w-8" : "h-10 w-10"
    }`}
  >
    <svg
      width={small ? 16 : 19}
      height={small ? 16 : 19}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  </span>
);

const ServerGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <rect x="3" y="4" width="18" height="6" rx="2" />
    <rect x="3" y="14" width="18" height="6" rx="2" />
    <path d="M7 7h.01M7 17h.01" />
  </Glyph>
);

const ActivityGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <path d="M3 12h4l3-8 4 16 3-8h4" />
  </Glyph>
);

const BandwidthGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <path d="M4 18V9m5 9V5m5 13v-7m5 7V8" />
    <path d="M3 21h18" />
  </Glyph>
);

const DatabaseGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <ellipse cx="12" cy="5" rx="8" ry="3" />
    <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
    <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
  </Glyph>
);

const DownloadGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <path d="M12 3v12m0 0 4-4m-4 4-4-4" />
    <path d="M4 17v3h16v-3" />
  </Glyph>
);

const RefreshGlyph = () => (
  <Glyph small>
    <path d="M20 6v5h-5" />
    <path d="M19 11a7 7 0 1 0-2 5" />
  </Glyph>
);

const ClockGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Glyph>
);

const MapGlyph = () => (
  <Glyph>
    <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" />
    <path d="M9 3v15M15 6v15" />
  </Glyph>
);

const SparkGlyph = ({ small }: { small?: boolean }) => (
  <Glyph small={small}>
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
    <circle cx="12" cy="12" r="3" />
  </Glyph>
);

const FolderGlyph = () => (
  <Glyph>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
  </Glyph>
);

const sectionClass =
  "rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-5 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-sm sm:p-6";

const labelClass = "mb-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500";

const SectionTitle: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  right?: React.ReactNode;
}> = ({ icon, title, subtitle, right }) => (
  <div className="mb-5 flex items-start justify-between gap-3">
    <div className="flex min-w-0 items-start gap-3">
      {icon}
      <div className="min-w-0">
        <h2 className="truncate text-base font-bold text-white">{title}</h2>
        <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
      </div>
    </div>
    {right}
  </div>
);

const HeroStat: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}> = ({ icon, label, value, sub }) => (
  <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/25 px-4 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,.03)]">
    {icon}
    <div className="min-w-0">
      <p className={labelClass}>{label}</p>
      <p className="truncate text-lg font-black leading-tight text-white">{value}</p>
      <p className="truncate font-mono text-[10px] text-slate-500">{sub}</p>
    </div>
  </div>
);

const StatTile: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
}> = ({ icon, label, value }) => (
  <div className="rounded-2xl border border-white/[0.07] bg-black/20 p-4">
    <div className="flex items-center gap-2.5">{icon}</div>
    <p className={`mt-3 ${labelClass}`}>{label}</p>
    <p className="truncate text-xl font-black text-white">{value}</p>
  </div>
);

const LegendRow: React.FC<{
  color: string;
  label: string;
  value: number;
  percent: number;
}> = ({ color, label, value, percent }) => (
  <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
    <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-300">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{label}</span>
    </span>
    <span className="shrink-0 font-mono text-xs font-bold text-white">
      {formatCount(value)}
      <span className="ml-2 font-normal text-slate-500">{percent}%</span>
    </span>
  </div>
);

const ActionCard: React.FC<{
  to: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  cta: string;
}> = ({ to, icon, title, description, cta }) => (
  <Link
    to={to}
    className="group flex min-w-0 items-start gap-3 rounded-2xl border border-pink-400/20 bg-black/20 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-pink-400/45 hover:bg-pink-500/[0.06]"
  >
    {icon}
    <div className="min-w-0">
      <p className="truncate text-sm font-bold text-white">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-slate-400">{description}</p>
      <p className="mt-3 font-mono text-[10px] font-bold text-white">
        {cta} <span aria-hidden="true" className="inline-block transition-transform group-hover:translate-x-1">→</span>
      </p>
    </div>
  </Link>
);

export const Status = () => {
  const { online, metrics, loading, collectMetrics } = useStatus();
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);

  useEffect(() => {
    collectMetrics();
    const interval = setInterval(() => collectMetrics(), 5000);
    return () => clearInterval(interval);
  }, [collectMetrics]);

  useEffect(() => {
    if (metrics) setLastUpdated(Date.now());
  }, [metrics]);

  const activeDownloads = useMemo(
    () => (metrics?.Download?.CurrentDownloads ?? []).filter((item) => item.Active),
    [metrics],
  );

  if (!metrics || !online) {
    return (
      <div className="flex flex-col gap-6 pb-4">
        <header className={`glass-panel relative overflow-hidden p-6 ${pageHeaderTint} sm:p-7`}>
          <div className={pageHeaderGlow} />
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <ServerGlyph />
              <div className="min-w-0">
                <p className={labelClass}>Live infrastructure</p>
                <h1 className="text-3xl font-black tracking-tight text-white">Server Status</h1>
                <p className="mt-1 text-sm text-slate-400">Beatmap database and download network health.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => collectMetrics()}
              disabled={loading}
              aria-label="Refresh server metrics"
              title="Refresh server metrics now"
              className="inline-flex items-center gap-2 rounded-xl border border-pink-400/25 bg-pink-500/[0.06] px-3 py-2 font-mono text-[10px] font-bold text-white transition hover:border-pink-400/45 hover:bg-pink-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshGlyph />
              Refresh
            </button>
          </div>
        </header>

        <section className={sectionClass}>
          <SectionTitle
            icon={<ServerGlyph />}
            title={loading ? "Checking the connection…" : "Server connection unavailable"}
            subtitle="Metrics are paused until the server responds. Your local downloads are unaffected."
          />
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 ${
                loading
                  ? "border-cyan-400/25 bg-cyan-400/10 text-cyan-200"
                  : "border-red-400/25 bg-red-500/10 text-red-200"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${loading ? "animate-pulse bg-cyan-300" : "bg-red-400"}`} />
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider">
                {loading ? "Checking" : "Offline"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => collectMetrics()}
              aria-label="Retry server connection"
              className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-[10px] font-bold text-white transition hover:border-white/20 hover:bg-white/[0.06]"
            >
              Try again
            </button>
          </div>
        </section>
      </div>
    );
  }

  const db = metrics.Database;
  const daily = metrics.Download.DailyStats;
  const currentBandwidth = metrics.Download.CurrentBandwidthUsage ?? 0;
  const averageBandwidth = metrics.Download.AverageSpeedMinute ?? 0;
  const catalogTotal = db.NumberStoredRanked + db.NumberStoredLoved + db.NumberStoredUnranked;
  const safeTotal = catalogTotal || 1;
  const rankedPercent = (db.NumberStoredRanked / safeTotal) * 100;
  const lovedPercent = (db.NumberStoredLoved / safeTotal) * 100;
  const rankedLovedPercent = rankedPercent + lovedPercent;
  const donutStyle = {
    background: `conic-gradient(rgb(var(--accent-500)) 0 ${rankedPercent}%, rgb(var(--accent-700)) ${rankedPercent}% ${rankedLovedPercent}%, rgba(148,163,184,.3) ${rankedLovedPercent}% 100%)`,
  };
  const bandwidthPercent =
    currentBandwidth > 0 ? Math.min(100, Math.round((currentBandwidth / Math.max(averageBandwidth, currentBandwidth)) * 100)) : 0;
  const lastAdded = new Date(db.LastBeatmapAdded);
  const lastAddedLabel = Number.isFinite(lastAdded.getTime())
    ? lastAdded.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
    : "Unknown";
  const lastSyncLabel = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "—";

  return (
    <div className="flex flex-col gap-6 pb-4">
      <header className={`glass-panel relative overflow-hidden p-6 ${pageHeaderTint} sm:p-7`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <ServerGlyph />
            <div className="min-w-0">
              <p className={labelClass}>Live infrastructure</p>
              <h1 className="text-3xl font-black tracking-tight text-white">Server Status</h1>
              <p className="mt-1 text-sm text-slate-400">Beatmap database and download network health.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-emerald-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider">Online</span>
            </span>
            <span className="rounded-full border border-white/10 bg-black/25 px-3 py-1.5 font-mono text-[10px] text-slate-400">
              Synced {lastSyncLabel}
            </span>
            <button
              type="button"
              onClick={() => collectMetrics()}
              aria-label="Refresh server metrics"
              title="Refresh server metrics now"
              className="inline-flex items-center gap-2 rounded-xl border border-pink-400/25 bg-pink-500/[0.06] px-3 py-2 font-mono text-[10px] font-bold text-white transition hover:border-pink-400/45 hover:bg-pink-500/10"
            >
              <RefreshGlyph />
              Refresh
            </button>
          </div>
        </div>

        <div className="relative mt-6 grid gap-3 sm:grid-cols-3">
          <HeroStat
            icon={<ActivityGlyph small />}
            label="Active downloads"
            value={formatCount(activeDownloads.length)}
            sub="across all users"
          />
          <HeroStat
            icon={<BandwidthGlyph small />}
            label="Current bandwidth"
            value={formatRate(currentBandwidth)}
            sub={`1-min avg ${formatRate(averageBandwidth)}`}
          />
          <HeroStat
            icon={<DatabaseGlyph small />}
            label="Catalog size"
            value={formatCount(catalogTotal)}
            sub="ranked + loved + unranked"
          />
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className={sectionClass}>
          <SectionTitle
            icon={<DownloadGlyph />}
            title="Live download activity"
            subtitle="Transfers currently running on the server"
            right={
              <span className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-slate-400">
                {activeDownloads.length} active
              </span>
            }
          />
          {activeDownloads.length ? (
            <div className="space-y-3">
              {activeDownloads.slice(0, 8).map((download, index) => {
                const percent =
                  download.Size > 0
                    ? Math.min(100, Math.max(0, Math.round((download.Progress / download.Size) * 100)))
                    : 0;
                const remaining = Math.max(0, download.Size - download.Progress);
                return (
                  <div
                    key={`${index}-${download.Size}-${download.Progress}`}
                    className="rounded-2xl border border-white/[0.07] bg-black/20 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <DownloadGlyph small />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-white">Transfer #{index + 1}</p>
                          <p className="truncate font-mono text-[10px] text-slate-500">
                            {formatBytes(download.Progress)} / {formatBytes(download.Size)} · {formatRate(download.Speed)}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-black text-cyan-200">{percent}%</span>
                    </div>
                    <div className="progress-container mt-3 h-1.5">
                      <div className="progress-bar" style={{ width: `${percent}%` }} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-3 font-mono text-[10px] text-slate-500">
                      <span>Remaining {formatBytes(remaining)}</span>
                      <span>{download.Finished ? "Finished" : download.Active ? "Active" : "Idle"}</span>
                    </div>
                  </div>
                );
              })}
              {activeDownloads.length > 8 && (
                <p className="text-center font-mono text-[10px] text-slate-500">
                  +{activeDownloads.length - 8} more transfers
                </p>
              )}
            </div>
          ) : (
            <div className="flex min-h-[180px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 bg-black/20 px-4 text-center">
              <DownloadGlyph />
              <p className="mt-3 text-sm font-bold text-white">All quiet right now</p>
              <p className="mt-1 text-xs text-slate-500">No active downloads from other users.</p>
            </div>
          )}
        </section>

        <section className={sectionClass}>
          <SectionTitle
            icon={<DatabaseGlyph />}
            title="Database composition"
            subtitle="What is currently available in the beatmap catalog"
            right={
              <span className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-slate-400">
                Live
              </span>
            }
          />
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="relative h-36 w-36 shrink-0 rounded-full" style={donutStyle}>
              <div className="absolute inset-[14px] rounded-full bg-[#0d1424] shadow-[inset_0_0_0_1px_rgba(255,255,255,.06)]" />
              <div className="absolute inset-0 grid place-items-center text-center">
                <div>
                  <p className="text-xl font-black leading-none text-white">{formatCount(catalogTotal)}</p>
                  <p className={labelClass}>maps</p>
                </div>
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <LegendRow
                color="rgb(var(--accent-500))"
                label="Ranked"
                value={db.NumberStoredRanked}
                percent={Math.round((db.NumberStoredRanked / safeTotal) * 100)}
              />
              <LegendRow
                color="rgb(var(--accent-700))"
                label="Loved"
                value={db.NumberStoredLoved}
                percent={Math.round((db.NumberStoredLoved / safeTotal) * 100)}
              />
              <LegendRow
                color="rgba(148,163,184,.45)"
                label="Unranked"
                value={db.NumberStoredUnranked}
                percent={Math.round((db.NumberStoredUnranked / safeTotal) * 100)}
              />
            </div>
          </div>
          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-black/20 p-3.5">
            <ClockGlyph small />
            <div className="min-w-0">
              <p className={labelClass}>Last map added</p>
              <p className="truncate text-sm font-bold text-white">{lastAddedLabel}</p>
            </div>
          </div>
        </section>

        <section className={`${sectionClass} xl:col-span-2`}>
          <SectionTitle
            icon={<BandwidthGlyph />}
            title="Today's traffic"
            subtitle="Aggregated server download activity for the current day"
            right={
              <span className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-slate-400">
                Last 24h
              </span>
            }
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile icon={<DownloadGlyph small />} label="Sets downloaded" value={formatCount(daily.Maps)} />
            <StatTile icon={<DatabaseGlyph small />} label="Total size" value={formatBytes(daily.Size)} />
            <StatTile icon={<ActivityGlyph small />} label="Completed" value={formatCount(daily.Completed)} />
            <StatTile icon={<BandwidthGlyph small />} label="Avg speed" value={formatRate(daily.Speed)} />
          </div>
          <div className="mt-5 rounded-2xl border border-white/[0.07] bg-black/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className={labelClass}>Live vs 1-minute average</p>
              <p className="font-mono text-[10px] text-slate-500">{bandwidthPercent}%</p>
            </div>
            <div className="progress-container mt-2 h-2">
              <div className="progress-bar" style={{ width: `${bandwidthPercent}%` }} />
            </div>
          </div>
        </section>

        <section className={`${sectionClass} xl:col-span-2`}>
          <SectionTitle
            icon={<SparkGlyph />}
            title="Recommended next steps"
            subtitle="Quick jumps based on what the server is reporting right now"
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <ActionCard
              to="/query"
              icon={<MapGlyph />}
              title="Search the catalog"
              description={`${formatCount(catalogTotal)} maps are indexed and ready to filter.`}
              cta="Open Map Search"
            />
            <ActionCard
              to="/farm"
              icon={<SparkGlyph />}
              title="Find farm picks"
              description="Ranked PP recommendations from the local farm index."
              cta="Open Farm Finder"
            />
            <ActionCard
              to="/downloads"
              icon={<FolderGlyph />}
              title="Track transfers"
              description={
                activeDownloads.length
                  ? `${activeDownloads.length} active transfer${activeDownloads.length === 1 ? "" : "s"} on the server.`
                  : "Review your queue, history, and skin downloads."
              }
              cta="Open Downloads"
            />
          </div>
        </section>
      </div>
    </div>
  );
};
