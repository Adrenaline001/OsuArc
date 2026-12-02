import React, { useMemo, useState } from "react"
import { normalizeVideoMode, ReportedDownloadStatus, VideoMode } from "../../models/api"
import humanizeDuration from 'humanize-duration';
import { toast } from "react-toastify";
import { bytesToFileSize } from "../util/fileSize";
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ReplayIcon from '@mui/icons-material/ReplayRounded';
import RestartAltIcon from '@mui/icons-material/RestartAltRounded';
import { glassButtonClass, IconFrame } from "./util/ModernUI";
import { VideoModePicker } from "./VideoModePicker";

interface PropTypes {
  status: ReportedDownloadStatus
  className?: string
  hasVideo?: boolean
}

export const DownloadSummary: React.FC<PropTypes> = ({ status, className, hasVideo = false }) => {
  const [loading, setLoading] = useState(false)
  const [restartingOsu, setRestartingOsu] = useState(false)
  const [expanded, setExpanded] = useState(true)

  const estimatedTimeLeft = useMemo(() => {
    if (!status.speed || status.speed <= 0) return "Calculating..."
    const remainingSize = status.totalSize - status.totalProgress
    const speed = status.speed * 1024 * 1024
    if (speed <= 0) return "Calculating..."
    return humanizeDuration((remainingSize / speed) * 1000, { round: true, largest: 2 })
  }, [status.speed, status.totalSize, status.totalProgress])

  const remove = async () => {
    setLoading(true)
    try {
      await window.electron.deleteDownload(status.id)
      toast.success("Download deleted")
    } finally {
      setLoading(false)
    }
  }

  const togglePause = async () => {
    setLoading(true)
    try {
      if (status.paused) {
        await window.electron.resumeDownload(status.id)
        toast.success("Download resumed")
      } else {
        await window.electron.pauseDownload(status.id)
        toast.success("Download paused")
      }
    } finally {
      setLoading(false)
    }
  }

  const retryFailed = async () => {
    setLoading(true)
    try {
      const retried = await window.electron.retryFailedDownload(status.id)
      if (retried) {
        toast.success(`Retrying ${status.failed} failed ${status.failed === 1 ? "map" : "maps"}`)
      } else {
        toast.error("This batch is still active or has no failed maps to retry.")
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not retry failed maps.")
    } finally {
      setLoading(false)
    }
  }

  const restartOsu = async () => {
    setRestartingOsu(true)
    try {
      const result = await window.electron.restartOsu()
      if (!result?.ok) throw new Error(result?.message || "Could not restart osu!.")
      toast.success(`osu! restarted. Check for "${status.collectionName}".`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not restart osu!.")
    } finally {
      setRestartingOsu(false)
    }
  }

  const changeVideoMode = (mode: VideoMode) => {
    const setter = window.electron.setDownloadVideoMode;
    if (typeof setter !== "function") {
      toast.error("Restart the app to change video settings.");
      return;
    }
    void setter(status.id, mode, status.allIds).catch(() => {
      toast.error("Could not change this download's video setting.");
    });
  };

  const progress = useMemo(() => status.totalSize === 0 ? 0 : (status.totalProgress / status.totalSize) * 100, [status.totalSize, status.totalProgress]);
  const remaining = status.all - status.completed - status.skipped - status.failed;
  const finished = remaining <= 0;
  const failureDetails = Object.entries(status.failureReasons || {});
  const statusLabel = finished ? status.failed > 0 ? `${status.failed} failed` : "Complete" : status.paused ? "Paused" : "Downloading";
  const statusClass = finished && status.failed > 0
    ? "border-red-400/25 bg-red-500/10 text-red-200"
    : finished
      ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"
      : status.paused
        ? "border-amber-400/25 bg-amber-400/10 text-amber-200"
        : "border-pink-400/25 bg-pink-500/10 text-white";
  const barBackground = finished && status.failed > 0
    ? "linear-gradient(90deg,#fb7185,#e11d48)"
    : finished
      ? "linear-gradient(90deg,#34d399,#059669)"
      : status.paused
        ? "linear-gradient(90deg,#fbbf24,#d97706)"
        : undefined;

  return (
    <div className={`px-5 py-4 transition-colors hover:bg-pink-500/[0.03] ${className ?? ''}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusClass}`}>{statusLabel}</span>
            {hasVideo && !finished ? (
              <VideoModePicker
                value={normalizeVideoMode(status.videoMode)}
                onChange={changeVideoMode}
                compact
                className="!py-1"
              />
            ) : (
              <span
                className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300"
                title={status.videoMode === "without" ? "Video files are removed from this download" : "Video files are kept in this download"}
              >
                {normalizeVideoMode(status.videoMode) === "without" ? "Video removed" : "Video kept"}
              </span>
            )}
            <span className="font-mono text-xs text-slate-500">{status.id.slice(0, 8)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            <span className="font-medium text-white">{status.completed.toLocaleString()} / {status.all.toLocaleString()} sets</span>
            <span>{bytesToFileSize(status.totalProgress)} / {bytesToFileSize(status.totalSize)}</span>
            <span>{status.paused ? "Paused" : `${status.speed.toFixed(2)} MB/s`}</span>
            <span>{!finished && !status.paused ? `ETA ${estimatedTimeLeft}` : finished ? "Finished" : ""}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:ml-auto">
          {finished && !!status.collectionName && (
            <button
              type="button"
              disabled={loading || restartingOsu}
              onClick={() => void restartOsu()}
              className={`${glassButtonClass} px-2.5 py-1.5 text-[10px]`}
              title={`Restart osu! to apply "${status.collectionName}"`}
            >
              <IconFrame size="sm"><RestartAltIcon /></IconFrame>
              {restartingOsu ? "Restarting…" : "Restart osu!"}
            </button>
          )}
          {finished && status.failed > 0 && (
            <button
              type="button"
              disabled={loading}
              onClick={retryFailed}
              className={`${glassButtonClass} border-amber-400/25 bg-amber-400/[0.06] px-2.5 py-1.5 text-[10px] hover:border-amber-400/45 hover:bg-amber-400/10`}
              title={`Retry ${status.failed} failed maps`}
            >
              <IconFrame size="sm"><ReplayIcon /></IconFrame>
              Retry failed
            </button>
          )}
          {!finished && (
            <button className="btn-icon" disabled={loading} onClick={togglePause} title={status.paused ? "Resume" : "Pause"}>
              <IconFrame size="sm">{status.paused ? <PlayArrowIcon /> : <PauseIcon />}</IconFrame>
            </button>
          )}
          <button onClick={remove} disabled={loading} className="btn-icon" title="Delete download">
            <IconFrame size="sm"><DeleteOutlineIcon /></IconFrame>
          </button>
          <button className="btn-icon" onClick={() => setExpanded(value => !value)} title={expanded ? "Collapse" : "Expand"}>
            <IconFrame size="sm">
              <ExpandMoreIcon className="transition-transform duration-200" style={{ transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)' }} />
            </IconFrame>
          </button>
        </div>
      </div>

      <div className="mt-3">
        <div className="mb-1 flex justify-between text-[11px] text-slate-400">
          <span>Progress</span>
          <span className="font-semibold text-white">{progress.toFixed(1)}%</span>
        </div>
        <div className="progress-container h-1.5">
          <div className="progress-bar" style={{ width: `${Math.min(100, progress)}%`, background: barBackground }} />
        </div>
      </div>

      {expanded && (
        <>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/[0.06] pt-3 text-xs">
            {[
              { label: "Completed", value: status.completed.toLocaleString(), cls: "text-white" },
              { label: "Remaining", value: remaining.toLocaleString(), cls: "text-white" },
              { label: "Failed", value: status.failed.toLocaleString(), cls: status.failed > 0 ? "text-red-200" : "text-white" },
              { label: "Skipped", value: status.skipped.toLocaleString(), cls: "text-white" },
            ].map(item => (
              <div key={item.label} className="flex items-center gap-1.5">
                <span className="text-slate-400">{item.label}</span>
                <span className={`font-semibold ${item.cls}`}>{item.value}</span>
              </div>
            ))}
          </div>
          {status.failed > 0 && (
            <div role="status" className="mt-3 rounded-lg border border-red-400/20 bg-red-500/[0.06] px-3 py-2 text-xs text-red-200">
              <p className="font-semibold">{status.failed} map{status.failed === 1 ? "" : "s"} failed</p>
              {failureDetails.length ? (
                <ul className="mt-1 space-y-1">
                  {failureDetails.slice(0, 3).map(([setId, reason]) => (
                    <li key={setId} className="break-words"><span className="font-mono">Set {setId}:</span> {reason}</li>
                  ))}
                  {failureDetails.length > 3 && <li className="text-red-200/70">And {failureDetails.length - 3} more failure details.</li>}
                </ul>
              ) : (
                <p className="mt-1 text-red-200/70">Error details are unavailable for this older download.</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
