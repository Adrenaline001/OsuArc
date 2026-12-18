import React, { useEffect } from "react";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import CloudDownloadRoundedIcon from "@mui/icons-material/CloudDownloadRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import InfoRoundedIcon from "@mui/icons-material/InfoRounded";
import LaunchRoundedIcon from "@mui/icons-material/LaunchRounded";
import UpdateRoundedIcon from "@mui/icons-material/UpdateRounded";
import { useUpdater } from "../hooks/useUpdater";
import {
  glassButtonClass,
  IconFrame,
  labelClass,
  MiniStat,
  pageHeaderGlow,
  pageHeaderTint,
  sectionClass,
  SectionHeading,
} from "../components/util/ModernUI";

const formatBytes = (bytes?: number) => {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDate = (value?: string) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

const statusLabel = (phase: string) => {
  if (phase === "available") return "Update available";
  if (phase === "up-to-date") return "Up to date";
  if (phase === "checking") return "Checking";
  if (phase === "downloading") return "Downloading";
  if (phase === "installing" || phase === "done") return "Installing";
  if (phase === "error") return "Check failed";
  return "Ready";
};

const statusTone = (phase: string) => {
  if (phase === "available" || phase === "done" || phase === "installing") return "text-[#6ee7b7]";
  if (phase === "up-to-date") return "text-cyan-300";
  if (phase === "error") return "text-[#fca5a5]";
  return "text-white";
};

const statusIcon = (phase: string) => {
  if (phase === "available" || phase === "up-to-date" || phase === "done") return <CheckCircleOutlineRoundedIcon />;
  if (phase === "error") return <ErrorOutlineRoundedIcon />;
  if (phase === "downloading" || phase === "installing") return <CloudDownloadRoundedIcon />;
  return <UpdateRoundedIcon />;
};

export const Updates = () => {
  const { state, check, downloadAndInstall, openRelease } = useUpdater();
  const { phase, info, message, progress } = state;
  const busy = phase === "checking" || phase === "downloading" || phase === "installing";

  useEffect(() => {
    void check();
    // Check once when the page opens; the button below refreshes on demand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const percent = progress?.percent || 0;
  const showProgress = phase === "downloading" || phase === "installing" || phase === "done";

  return (
    <div className="flex flex-col gap-5 pb-4">
      <div className={`glass-panel relative overflow-hidden p-5 ${pageHeaderTint} sm:p-6`}>
        <div className={pageHeaderGlow} />
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <IconFrame size="lg"><UpdateRoundedIcon /></IconFrame>
            <div className="min-w-0">
              <p className={labelClass}>Program maintenance</p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Update</h1>
              <p className="mt-1 max-w-3xl text-sm text-slate-400">
                Download the newest installer from GitHub and launch it in one click.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Open GitHub Releases"
            onClick={openRelease}
            disabled={!info?.releaseUrl}
            className={glassButtonClass}
          >
            <LaunchRoundedIcon fontSize="inherit" /> GitHub Releases
          </button>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <MiniStat label="Installed" value={`v${info?.currentVersion || "1.3.0"}`} icon={<DownloadRoundedIcon />} />
          <MiniStat label="Latest release" value={info?.latestVersion ? `v${info.latestVersion}` : "—"} icon={<UpdateRoundedIcon />} accent={statusTone(phase)} />
          <MiniStat label="Status" value={statusLabel(phase)} icon={<InfoRoundedIcon />} accent={statusTone(phase)} />
          <MiniStat label="Installer" value={formatBytes(info?.asset?.size)} icon={<CloudDownloadRoundedIcon />} />
        </div>
      </div>

      <section className={sectionClass}>
        <SectionHeading
          icon={<UpdateRoundedIcon />}
          iconTone="neutral"
          eyebrow="01 / Update center"
          title={info?.updateAvailable ? `Version ${info.latestVersion} is ready` : "Check for a newer version"}
          subtitle={message}
          right={
            <button
              type="button"
              aria-label="Check for updates"
              onClick={() => void check()}
              disabled={busy}
              className={glassButtonClass}
            >
              <UpdateRoundedIcon fontSize="inherit" /> {busy ? "Working…" : "Check again"}
            </button>
          }
        />

        <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <IconFrame size="md" tone={phase === "error" ? "pink" : "neutral"}>{statusIcon(phase)}</IconFrame>
              <div className="min-w-0">
                <p className={`text-base font-bold ${statusTone(phase)}`}>{statusLabel(phase)}</p>
                <p className="mt-1 break-words text-xs text-slate-400">{message}</p>
                {info?.asset && (
                  <p className="mt-1 truncate text-[11px] text-slate-500">
                    {info.asset.name} · {formatBytes(info.asset.size)}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Download and install update"
              onClick={() => void downloadAndInstall()}
              disabled={busy || !info?.updateAvailable}
              className="inline-flex min-w-[190px] items-center justify-center gap-2 rounded-xl border border-[rgb(var(--accent-500)/0.35)] bg-[rgb(var(--accent-500)/0.12)] px-4 py-3 text-sm font-bold text-white shadow-[0_0_24px_rgb(var(--accent-500)/0.08)] transition hover:border-[rgb(var(--accent-500)/0.6)] hover:bg-[rgb(var(--accent-500)/0.2)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <DownloadRoundedIcon fontSize="inherit" />
              {phase === "downloading" ? `Downloading ${percent}%` : phase === "installing" || phase === "done" ? "Starting installer…" : busy ? "Checking…" : "Download & install"}
            </button>
          </div>

          {showProgress && (
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                <span>{progress?.message || "Update progress"}</span>
                <span>{percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-pink-400 transition-[width] duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, percent))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <InfoRoundedIcon fontSize="inherit" />
          <span>Updates come from the configured OsuArc GitHub Releases repository. Windows will ask you to confirm the installer.</span>
        </div>
      </section>

      <section className={sectionClass}>
        <SectionHeading
          icon={<LaunchRoundedIcon />}
          iconTone="neutral"
          eyebrow="02 / Release details"
          title={info?.releaseName || "Latest release notes"}
          subtitle={info?.publishedAt ? `Published ${formatDate(info.publishedAt)}` : "Release information appears after a successful check."}
        />
        <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)]">
          <div className="min-w-0 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
            <p className={labelClass}>What changed</p>
            <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">
              {info?.releaseNotes || "No release notes were published with this release."}
            </p>
          </div>
          <div className="grid gap-2">
            <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
              <p className={labelClass}>Installer asset</p>
              <p className="mt-2 break-all text-xs font-semibold text-white">{info?.asset?.name || "Not published yet"}</p>
              <p className="mt-1 text-[11px] text-slate-500">{formatBytes(info?.asset?.size)}</p>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
              <p className={labelClass}>Update source</p>
              <p className="mt-2 break-all text-xs font-semibold text-white">Adrenaline001 / OsuArc</p>
              <p className="mt-1 text-[11px] text-slate-500">Public releases, checked securely over HTTPS.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
