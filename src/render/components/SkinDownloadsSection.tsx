import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSettings } from "../context/SettingsProvider";
import { toast } from "react-toastify";
import { CircularProgress, LinearProgress } from "@mui/material";
import FolderOpenIcon from "@mui/icons-material/FolderOpenRounded";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlineRounded";
import PlayArrowIcon from "@mui/icons-material/PlayArrowRounded";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import WarningAmberIcon from "@mui/icons-material/WarningAmberRounded";
import ImageIcon from "@mui/icons-material/ImageRounded";
import { useSkinLibrary } from "../hooks/useSkinLibrary";
import type { SkinLibraryRecord } from "../../app/ipc/skins";

type OwnershipFilter = "all" | "owned" | "missing";

const variantLabels: Record<number, string> = { 0: "osk", 1: "lite", 2: "ultra lite", 3: "extras" };

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
};

export const SkinDownloadsSection = ({ embedded = false }: { embedded?: boolean } = {}) => {
  const { settings } = useSettings();
  const showCollectorSkins = settings.ui.showCollectorSkins;
  const { library, loading, error, refresh } = useSkinLibrary();
  const [filter, setFilter] = useState<OwnershipFilter>("all");
  const [busyPath, setBusyPath] = useState("");
  const [clearing, setClearing] = useState(false);

  const counts = useMemo(() => ({
    all: library.records.length,
    owned: library.records.filter((record) => record.installed).length,
    missing: library.records.filter((record) => !record.installed && record.status !== "downloading").length,
    downloading: library.records.filter((record) => record.status === "downloading").length,
  }), [library.records]);

  const records = useMemo(() => library.records.filter((record) =>
    filter === "all" ? true : filter === "owned" ? record.installed : !record.installed,
  ), [filter, library.records]);

  const runInstall = async (record: SkinLibraryRecord) => {
    if (busyPath || record.status === "downloading") return;
    setBusyPath(`${record.path}:install`);
    try {
      const installed = await window.electron.installSkin(record.path);
      if (!installed.ok || !installed.installedName) {
        toast.error(installed.message || "Could not install this skin in osu!.");
        return;
      }
      const activated = await window.electron.activateSkin(installed.installedName);
      if (!activated.ok) {
        toast.error(`Installed ${installed.installedName}, but it could not be set as the active osu! skin. ${activated.message || ""}`.trim());
      } else {
        toast.success(`Installed ${installed.installedName} and set it as the active osu! skin.`);
      }
      await refresh();
    } catch (actionError) {
      toast.error(actionError instanceof Error ? actionError.message : "Could not install this skin in osu!.");
    } finally {
      setBusyPath("");
    }
  };

  const clearLibrary = async () => {
    if (clearing || busyPath || counts.downloading || !counts.all) return;
    setClearing(true);
    try {
      const result = await window.electron.clearSkinDownloads();
      if (!result.ok) {
        toast.error("Could not clear skin downloads.");
        return;
      }
      setFilter("all");
      toast.success(`Cleared ${counts.all} skin download${counts.all === 1 ? "" : "s"}.`);
      await refresh();
    } catch (clearError) {
      toast.error(clearError instanceof Error ? clearError.message : "Could not clear skin downloads.");
    } finally {
      setClearing(false);
    }
  };

  const showInFolder = async (record: SkinLibraryRecord) => {
    if (busyPath || record.status === "downloading") return;
    setBusyPath(`${record.path}:folder`);
    try {
      const result = await window.electron.showSkinInFolder(record.path);
      if (result.ok) toast.success("Opened osu! Skins folder.");
      else toast.error(result.message || "Could not show this skin in the folder.");
    } catch (actionError) {
      toast.error(actionError instanceof Error ? actionError.message : "Could not show this skin in the folder.");
    } finally {
      setBusyPath("");
    }
  };

  return (
    <section className="glass-panel overflow-hidden">
      <div className="px-5 py-4 border-b border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-1">Skin library</p>
            <h3 className="font-semibold text-white">Skin downloads</h3>
            <p className="text-xs text-slate-400">
              {counts.owned} owned · {counts.missing} missing · {counts.downloading ? `${counts.downloading} downloading · ` : ""}{library.installedCount} installed in osu! Skins
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!counts.all || !!busyPath || clearing || !!counts.downloading}
              onClick={() => void clearLibrary()}
              title="Removes skin download history, not installed skins"
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/20 bg-red-400/[0.06] px-3.5 py-2 text-xs font-semibold text-red-200 transition hover:bg-red-400/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <DeleteOutlineIcon fontSize="small" /> {clearing ? "Clearing…" : "Clear"}
            </button>
            {showCollectorSkins && <Link to="/skins" className="rounded-xl border border-cyan-300/25 bg-[#FF3D8B]/10 px-3.5 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-400/20">Browse Skins</Link>}
          </div>
        </div>
        {!!counts.downloading && (
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#FF3D8B]/25 bg-cyan-400/[0.06] px-3 py-2.5" role="status" aria-live="polite">
            <CircularProgress size={16} thickness={5} sx={{ color: "#FF6FA8" }} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-cyan-100">
                Downloading {counts.downloading} skin{counts.downloading === 1 ? "" : "s"}…
              </p>
              <LinearProgress
                sx={{
                  mt: 0.75,
                  height: 4,
                  borderRadius: 999,
                  backgroundColor: "rgba(103, 232, 249, 0.12)",
                  "& .MuiLinearProgress-bar": { borderRadius: 999, backgroundColor: "#FF6FA8" },
                }}
              />
            </div>
          </div>
        )}
        {!!counts.all && (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter downloaded skins">
            {([
              { id: "all", label: "All" },
              { id: "owned", label: "Owned" },
              { id: "missing", label: "Not owned" },
            ] as Array<{ id: OwnershipFilter; label: string }>).map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={filter === option.id}
                onClick={() => setFilter(option.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${filter === option.id ? "border-cyan-300/30 bg-cyan-400/15 text-cyan-100" : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.07] hover:text-slate-200"}`}
              >
                {option.label} <span className="ml-1 opacity-70">{counts[option.id]}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <p className="px-5 py-3 text-xs text-red-200">{error}</p>}

      {loading && !library.records.length ? (
        <div className="px-5 py-10 text-center text-sm text-slate-500 animate-pulse">Loading skin library…</div>
      ) : !records.length ? (
        <div className="px-5 py-10 text-center">
          <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-xl border border-[#FF3D8B]/25 bg-[#FF3D8B]/10 text-cyan-300">
            <ImageIcon />
          </div>
          <p className="text-sm font-semibold text-white">{counts.all ? `No ${filter} skins to show.` : "No skins downloaded yet"}</p>
          <p className="mt-1 text-xs text-slate-500">Downloaded skins are tracked here, with an option to install them in osu!.</p>
        </div>
      ) : (
        <div className="divide-y divide-white/5">
          {records.map((record) => {
            const busy = busyPath.startsWith(`${record.path}:`);
            return (
              <div key={`${record.id}-${record.path}`} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-white" title={record.name}>
                      {record.name}{record.version ? ` v${record.version}` : ""}
                    </p>
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${record.status === "downloading" ? "border-[#FF3D8B]/25 bg-[#FF3D8B]/10 text-pink-100" : record.installed ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-200" : "border-[#FF3D8B]/20 bg-[#FF3D8B]/10 text-pink-200"}`}>
                      {record.status === "downloading" ? <CircularProgress size={10} thickness={6} sx={{ color: "#FF9CC2" }} /> : record.installed ? <CheckCircleOutlineIcon fontSize="inherit" /> : <WarningAmberIcon fontSize="inherit" />}
                      {record.status === "downloading" ? "DOWNLOADING" : record.installed ? "OWNED" : "NOT OWNED"}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[11px] text-slate-500" title={record.path}>
                    {formatDate(record.downloadedAt)} · {variantLabels[record.variant] || `variant ${record.variant}`} · {record.host}
                  </p>
                  <p className="truncate text-[10px] text-slate-600" title={record.filename}>{record.filename}</p>
                  {record.status === "downloading" && (
                    <LinearProgress
                      sx={{
                        mt: 1.5,
                        height: 3,
                        borderRadius: 999,
                        backgroundColor: "rgba(103, 232, 249, 0.12)",
                        "& .MuiLinearProgress-bar": { borderRadius: 999, backgroundColor: "#FF6FA8" },
                      }}
                    />
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!!busyPath || !!counts.downloading || record.status === "downloading"}
                    onClick={() => void runInstall(record)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-300/25 bg-[#FF3D8B]/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-400/20 disabled:opacity-40"
                  >
                    <PlayArrowIcon fontSize="small" /> {busy && busyPath.endsWith(":install") ? "Installing…" : "Install"}
                  </button>
                  <button
                    type="button"
                    disabled={!!busyPath || !!counts.downloading || record.status === "downloading"}
                    onClick={() => void showInFolder(record)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-40"
                  >
                    <FolderOpenIcon fontSize="small" /> Show in folder
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
