import { Link } from "react-router-dom";
import { useSettings } from "../context/SettingsProvider";
import React, { useMemo, useState } from "react";
import { useDownload } from "../context/DownloadProvider";
import { DownloadSummary } from "../components/DownloadSummary";
import { SkinDownloadsSection } from "../components/SkinDownloadsSection";
import DownloadIcon from '@mui/icons-material/DownloadRounded';
import SpeedIcon from '@mui/icons-material/SpeedRounded';
import StorageIcon from '@mui/icons-material/StorageRounded';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import PauseCircleIcon from '@mui/icons-material/PauseCircleOutlineRounded';
import PauseIcon from '@mui/icons-material/PauseRounded';
import PlayArrowIcon from '@mui/icons-material/PlayArrowRounded';
import ReplayIcon from '@mui/icons-material/ReplayRounded';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineRounded';
import { useStatus } from "../context/StatusProvider";
import { useBeatmapSetVideos } from "../hooks/useBeatmapSetVideos";
import { ReportedDownloadStatus } from "../../models/api";
import { toast } from "react-toastify";
import {
  IconFrame,
  SectionHeading,
  chipClass,
  glassButtonClass,
  labelClass,
  pageHeaderGlow,
  pageHeaderTint,
} from "../components/util/ModernUI";

type DownloadFilter = "all" | "active" | "paused" | "failed" | "completed";
type DownloadState = Exclude<DownloadFilter, "all">;
type BulkAction = "pause" | "resume" | "retry" | "clear";

const getDownloadState = (download: ReportedDownloadStatus): DownloadState => {
  const remaining = download.all - download.completed - download.failed - download.skipped;
  if (remaining > 0) return download.paused ? "paused" : "active";
  return download.failed > 0 ? "failed" : "completed";
};

const filterOptions: { id: DownloadFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "paused", label: "Paused" },
  { id: "failed", label: "Failed" },
  { id: "completed", label: "Completed" },
];

export const Downloads = () => {
  const { settings } = useSettings();
  const { downloads } = useDownload()
  const { online } = useStatus()
  const [filter, setFilter] = useState<DownloadFilter>("all");
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);

  const [maps, speed, remaining, progress, completed] = useMemo(() => {
    let maps = 0;
    let remaining = 0;
    let speed = 0;
    for (const download of downloads) {
      maps += download.all;
      if (download.speed && !download.paused) speed += download.speed;
      remaining += download.all - download.completed - download.failed - download.skipped;
    }

    const completed = maps - remaining;
    const progress = maps === 0 ? 0 : completed / maps;
    return [maps, speed, remaining, progress, completed] as const;
  }, [downloads]);

  const counts = useMemo(() => {
    const result: Record<DownloadFilter, number> = {
      all: downloads.length,
      active: 0,
      paused: 0,
      failed: 0,
      completed: 0,
    };
    for (const download of downloads) {
      result[getDownloadState(download)] += 1;
    }
    return result;
  }, [downloads]);

  const filteredDownloads = useMemo(
    () => filter === "all" ? downloads : downloads.filter(download => getDownloadState(download) === filter),
    [downloads, filter],
  );

  const checkedDownloadSetIds = useMemo(
    () => downloads.reduce<number[]>((acc, download) => acc.concat((download.allIds || []).slice(0, 12)), []),
    [downloads],
  );
  const videoAvailability = useBeatmapSetVideos(checkedDownloadSetIds);

  const runBulkAction = async (action: BulkAction) => {
    if (bulkAction) return;

    if (action === "clear") {
      const completedDownloads = downloads.filter(download => getDownloadState(download) === "completed");
      if (!window.confirm(`Remove ${completedDownloads.length} completed download tasks? Installed beatmaps will not be deleted.`)) return;
    }

    setBulkAction(action);
    try {
      if (action === "pause") {
        await window.electron.pauseDownloads();
        toast.success("Paused active downloads.");
      } else if (action === "resume") {
        const pausedDownloads = downloads.filter(download => getDownloadState(download) === "paused");
        await Promise.all(pausedDownloads.map(download => window.electron.resumeDownload(download.id)));
        toast.success(`Resumed ${pausedDownloads.length} download${pausedDownloads.length === 1 ? "" : "s"}.`);
      } else if (action === "retry") {
        const failedDownloads = downloads.filter(download => getDownloadState(download) === "failed");
        const results = await Promise.all(failedDownloads.map(download => window.electron.retryFailedDownload(download.id)));
        const retried = results.filter(Boolean).length;
        if (retried) {
          toast.success(`Retrying failed maps in ${retried} download${retried === 1 ? "" : "s"}.`);
        } else {
          toast.info("No failed downloads could be retried.");
        }
      } else {
        const completedDownloads = downloads.filter(download => getDownloadState(download) === "completed");
        await Promise.all(completedDownloads.map(download => window.electron.deleteDownload(download.id)));
        toast.success(`Cleared ${completedDownloads.length} completed download${completedDownloads.length === 1 ? "" : "s"}.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not complete the download action.");
    } finally {
      setBulkAction(null);
    }
  };

  if (!online) {
    return (
      <div className="flex flex-col gap-6">
        <div className="glass-panel flex flex-col items-center justify-center py-16 text-center px-6">
          <IconFrame size="lg" className="border-red-400/25 bg-red-500/10 text-xl font-bold">!</IconFrame>
          <h2 className="text-lg font-semibold text-white mb-1">Server offline</h2>
          <p className="text-sm text-slate-400">Cannot connect to the beatmap database server.</p>
        </div>
        <SkinDownloadsSection />
      </div>
    )
  }

  if (!downloads.length) {
    return (
      <div className="flex flex-col gap-6 pb-2">
        <div className={`glass-panel relative overflow-hidden ${pageHeaderTint} px-6 py-16 text-center sm:px-10`}>
          <div className={pageHeaderGlow} />
          <div className="relative flex flex-col items-center">
            <IconFrame size="lg"><DownloadIcon /></IconFrame>
            <h2 className="mt-4 text-xl font-semibold text-white mb-1">No downloads yet</h2>
            <p className="text-sm text-slate-400 mb-5 max-w-md">Search for beatmaps or browse community collections to start downloading.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/query" className={glassButtonClass}>Search Beatmaps</Link>
              {settings.ui.showCollectorSkins && <Link to="/collector" className={glassButtonClass}>Collector</Link>}
            </div>
          </div>
        </div>
        <SkinDownloadsSection />
      </div>
    )
  }

  const paused = counts.paused;
  return (
    <div className="flex flex-col gap-6 pb-2">
      <header className={`glass-panel relative overflow-hidden p-6 ${pageHeaderTint} sm:p-7`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <IconFrame size="lg"><DownloadIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>Queue Management</p>
              <h1 className="mt-1 text-3xl font-black tracking-tight text-white">Downloads</h1>
              <p className="mt-1 text-sm text-slate-400">Track progress, manage batches, and retry failed maps.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-emerald-200">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider">{online ? "Server online" : "Server offline"}</span>
            </span>
            <Link to="/status" className={glassButtonClass}>Server Status →</Link>
          </div>
        </div>
      </header>

      <SkinDownloadsSection />

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: "Active Tasks", value: counts.active, icon: <StorageIcon />, accent: "text-white" },
          { label: "Completed Sets", value: completed.toLocaleString(), icon: <CheckCircleOutlineIcon />, accent: "text-white" },
          { label: "Paused", value: paused, icon: <PauseCircleIcon />, accent: "text-white" },
          { label: "Speed", value: `${speed.toFixed(2)} MB/s`, icon: <SpeedIcon />, accent: "text-white" },
        ].map(item => (
          <div key={item.label} className="rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-4 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-sm">
            <IconFrame size="sm">{item.icon}</IconFrame>
            <p className={`mt-3 truncate text-2xl font-black ${item.accent}`}>{item.value}</p>
            <p className={labelClass}>{item.label}</p>
          </div>
        ))}
      </section>

      <section className="glass-panel p-5 sm:p-6">
        <SectionHeading
          icon={<DownloadIcon />}
          eyebrow="Progress"
          title="Queue Overview"
          subtitle="Overall completion across every active batch"
          right={
            <div className="shrink-0 text-right">
              <div className="text-3xl font-black leading-none text-white">{Math.round(progress * 100)}%</div>
              <div className="mt-1 text-xs text-slate-400">{remaining.toLocaleString()} remaining</div>
            </div>
          }
        />
        <div className="progress-container h-2.5">
          <div className="progress-bar" style={{ width: `${Math.max(0, Math.min(100, progress * 100))}%` }} />
        </div>
      </section>

      <section className="glass-panel overflow-hidden">
        <div className="border-b border-white/10 p-5 sm:p-6">
          <SectionHeading
            icon={<StorageIcon />}
            eyebrow="Batches"
            title="Download Queue"
            subtitle="Filter batches or apply actions to the queue"
            right={
              <span className="shrink-0 rounded-full border border-pink-400/25 bg-pink-500/10 px-2.5 py-1 font-mono text-[10px] font-bold text-white">
                {filteredDownloads.length} of {downloads.length} items
              </span>
            }
          />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter downloads by status">
            {filterOptions.map(option => (
              <button
                key={option.id}
                type="button"
                aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}
                className={chipClass(filter === option.id)}
              >
                {option.label} <span className="ml-1 opacity-70">{counts[option.id]}</span>
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={!counts.active || !!bulkAction} onClick={() => void runBulkAction("pause")} className={glassButtonClass}>
              <IconFrame size="sm"><PauseIcon /></IconFrame>
              {bulkAction === "pause" ? "Pausing…" : "Pause all"}
            </button>
            <button type="button" disabled={!counts.paused || !!bulkAction} onClick={() => void runBulkAction("resume")} className={glassButtonClass}>
              <IconFrame size="sm"><PlayArrowIcon /></IconFrame>
              {bulkAction === "resume" ? "Resuming…" : "Resume all"}
            </button>
            <button type="button" disabled={!counts.failed || !!bulkAction} onClick={() => void runBulkAction("retry")} className={`${glassButtonClass} border-amber-400/25 bg-amber-400/[0.06] hover:border-amber-400/45 hover:bg-amber-400/10`}>
              <IconFrame size="sm"><ReplayIcon /></IconFrame>
              {bulkAction === "retry" ? "Retrying…" : "Retry failed"}
            </button>
            <button type="button" disabled={!counts.completed || !!bulkAction} onClick={() => void runBulkAction("clear")} title="Removes completed tasks, not installed beatmaps" className={`${glassButtonClass} border-red-400/25 bg-red-400/[0.06] hover:border-red-400/45 hover:bg-red-400/10`}>
              <IconFrame size="sm"><DeleteOutlineIcon /></IconFrame>
              {bulkAction === "clear" ? "Clearing…" : "Clear completed"}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Clearing completed removes task entries only; it does not delete installed beatmaps.</p>
        </div>
        <div className="divide-y divide-white/5">
          {filteredDownloads.length ? filteredDownloads.map(download => (
            <DownloadSummary
              key={download.id}
              status={download}
              hasVideo={(download.allIds || []).slice(0, 12).some(setId => videoAvailability[setId] === true)}
            />
          )) : (
            <div className="px-5 py-10 text-center text-sm text-slate-500">No {filter === "all" ? "" : `${filter} `}downloads to show.</div>
          )}
        </div>
      </section>
    </div>
  )
};
