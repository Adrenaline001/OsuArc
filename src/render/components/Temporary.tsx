import React, { useEffect, useState } from 'react';
import Switch from 'react-switch';
import FolderOpenIcon from '@mui/icons-material/FolderOpenRounded';
import DownloadIcon from '@mui/icons-material/DownloadRounded';
import { Browse } from './Browse';
import Button from './util/Button';
import { Tooltip } from './util/Tooltip';
import { useSettings } from "../context/SettingsProvider";
import { toast } from "react-toastify";

export const Temporary = () => {
  const { settings, refreshSettings } = useSettings();
  const { osuClientMode, stablePath, lazerPath } = settings;
  const activePath = osuClientMode === "lazer" ? lazerPath : stablePath;
  const [temp, setTemp] = useState(true);
  const [tempCount, setTempCount] = useState(0);
  const [tempPath, setTempPath] = useState("");
  const [tempAuto, setTempAuto] = useState(false);
  const [moving, setMoving] = useState(false);
  const [tempValid, setTempValid] = useState(true);
  const [isWindows, setIsWindows] = useState(true)

  const updateData = async () => {
    await window.electron.getTempData().then((data) => {
      setTemp(data.enabled);
      setTempPath(data.path);
      setTempCount(data.count);
      setTempValid(data.valid)
      setTempAuto(data.auto);
    });
  };

  useEffect(() => {
    updateData();
    window.electron.getPlatform().then(res => setIsWindows(res === "win32"))
  }, []);

  const handleToggle = () => window.electron.setSetting("temp", !temp).then(() => updateData());
  const handleSetTempPath = async (path: string) => {
    await window.electron.setSetting("tempPath", path);
    await updateData();
    // Selecting your osu! folder here also sets it as the osu! path.
    await refreshSettings();
  };
  const handleResetPath = async () => {
    const key = osuClientMode === "lazer" ? "lazerPath" : "stablePath";
    await window.electron.setSetting(key, "");
    await updateData();
    await refreshSettings();
  };
  const handleSetTempAuto = (auto: boolean) => window.electron.setSetting("autoTemp", auto).then(() => updateData());
  const handleSetStablePath = async (path: string) => {
    await window.electron.setSetting("stablePath", path);
    await updateData();
    await refreshSettings();
  };
  const handleSetLazerPath = async (path: string) => {
    await window.electron.setSetting("lazerPath", path);
    await updateData();
    await refreshSettings();
  };
  const handleSetActivePath = async (path: string) => {
    if (osuClientMode === "lazer") {
      await window.electron.setSetting("lazerPath", path);
    } else {
      await window.electron.setSetting("stablePath", path);
    }
    await updateData();
    await refreshSettings();
  };
  const handleMoveDownloads = async () => {
    setMoving(true);
    try {
      await window.electron.moveTempDownloads();
      toast.success("Temporary downloads moved to the Songs folder.");
      await updateData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not move temporary downloads.");
    } finally {
      setMoving(false);
    }
  };

  return (
    <section className="glass-panel p-6 lg:p-7 h-full relative overflow-hidden">
      <div className="absolute top-0 right-0 w-64 h-64 bg-cyan-400/5 blur-3xl rounded-full pointer-events-none" />
      <div className="flex items-start justify-between gap-6 mb-6 relative">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#FF6FA8] to-[#FF3D8B] grid place-items-center text-[#041018] shadow-[0_0_24px_rgb(var(--accent-500)/.3)]">
              <DownloadIcon style={{ fontSize: 26 }} />
            </div>
            <div>
              <p className="text-cyan-300 text-sm font-semibold tracking-wide">Download Management</p>
              <h2 className="text-2xl lg:text-[28px] font-bold text-white tracking-tight leading-tight">Temporary Download Folder</h2>
            </div>
          </div>
          <p className="text-sm text-slate-400 mt-2 max-w-2xl">Downloads go to a temp folder first, then move to your Songs folder when complete.</p>
        </div>
        <div className="hidden sm:flex flex-col items-center gap-3 shrink-0 pr-1">
          <div className="relative">
            <div className="absolute inset-0 rounded-full bg-cyan-400/20 blur-2xl scale-150" />
            <svg width="88" height="88" viewBox="0 0 88 88" className="relative -rotate-90">
              <circle cx="44" cy="44" r="36" stroke="rgba(255,255,255,.08)" strokeWidth="8" fill="none" />
              <circle cx="44" cy="44" r="36" stroke="url(#dlgrad)" strokeWidth="8" fill="none" strokeLinecap="round" strokeDasharray={`${Math.min(tempCount, 100) * 2.26} 226`} className="transition-all duration-500" />
              <defs><linearGradient id="dlgrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="rgb(var(--accent-500))"/><stop offset="100%" stopColor="rgb(var(--accent-700))"/></linearGradient></defs>
            </svg>
            <div className="absolute inset-0 grid place-items-center">
              <DownloadIcon className="text-cyan-300" style={{ fontSize: 30 }} />
            </div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-white">{tempCount}</div>
            <div className="text-[11px] text-slate-400 uppercase tracking-wide">Pending Downloads</div>
          </div>
        </div>
      </div>

      <div className="space-y-4 relative">
        <div className="p-4 lg:p-5 rounded-2xl bg-white/[0.03] border border-white/10">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <FolderOpenIcon fontSize="small" className="text-cyan-300"/>
              Temporary Download Folder
              <span className={`ml-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${osuClientMode === "lazer" ? "border-cyan-400/30 text-pink-100 bg-cyan-500/10" : "border-pink-400/30 text-pink-200 bg-pink-500/10"}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${osuClientMode === "lazer" ? "bg-cyan-400" : "bg-pink-400"}`} />
                {osuClientMode === "lazer" ? "osu!lazer" : "osu!stable"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400 font-medium">Enabled</span>
              <Switch aria-label="Enable temporary download folder" checked={temp} onChange={handleToggle} onColor="rgb(var(--accent-500))" offColor="#334155" uncheckedIcon={false} checkedIcon={false} height={24} width={46} handleDiameter={18} />
            </div>
          </div>
          <div className="flex gap-2 items-center">
            <div className="flex-1"><Browse path={activePath || "Not set"} update={handleSetActivePath} disabled={!temp} /></div>
            <Button size="sm" color="none" onClick={handleResetPath} disabled={!temp}>Reset</Button>
          </div>
          {!tempValid && temp && <div className="text-xs text-red-400 mt-2">Invalid path — Reset to use your osu! drive</div>}
        </div>

        {/* Download locations for both clients */}
        <div className="rounded-2xl border border-white/[0.08] bg-black/30 p-5 shadow-[0_20px_40px_rgba(0,0,0,.35)] backdrop-blur-md">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#FF6FA8] to-[#FF3D8B] grid place-items-center text-[#041018] shadow-[0_0_12px_rgb(var(--accent-500)/.4)]">
                <DownloadIcon fontSize="small" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white tracking-tight">Download locations</p>
                <p className="text-[10px] text-slate-400 mt-0.5">Where downloads are imported for each osu! client.</p>
              </div>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div
              className={`relative rounded-xl border p-4 transition-all duration-300 ${osuClientMode === "stable"
                ? "border-pink-400/35 bg-pink-500/[0.06] shadow-[0_0_24px_rgba(236,72,153,.15)]"
                : "border-white/[0.06] bg-white/[0.01] hover:border-white/10 hover:bg-white/[0.02]"}`}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/10 bg-black/30 text-[10px] font-bold text-pink-400 shadow-sm">S</span>
                  <label className="block text-xs font-semibold text-white">osu!stable</label>
                </div>
                {osuClientMode === "stable" && (
                  <span className="flex items-center gap-1 text-[9px] font-bold text-pink-300 uppercase tracking-tighter">
                    <span className="w-1.5 h-1.5 rounded-full bg-pink-500 animate-pulse" /> Active
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] truncate text-slate-300" title={stablePath || "Not set"}>{stablePath || "Not set"}</div>
                </div>
                <Browse className="h-8 px-2.5 text-[10px] font-bold" path={stablePath || ""} update={handleSetStablePath} />
              </div>
              <p className="mt-3 text-[10px] text-slate-500">Moves .osz into Songs folder</p>
            </div>
            <div
              className={`relative rounded-xl border p-4 transition-all duration-300 ${osuClientMode === "lazer"
                ? "border-cyan-400/35 bg-cyan-500/[0.06] shadow-[0_0_24px_rgb(var(--accent-500)/.15)]"
                : "border-white/[0.06] bg-white/[0.01] hover:border-white/10 hover:bg-white/[0.02]"}`}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/10 bg-black/30 text-[10px] font-bold text-cyan-400 shadow-sm">L</span>
                  <label className="block text-xs font-semibold text-white">osu!lazer</label>
                </div>
                {osuClientMode === "lazer" && (
                  <span className="flex items-center gap-1 text-[9px] font-bold text-cyan-300 uppercase tracking-tighter">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse" /> Active
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] truncate text-slate-300" title={lazerPath || "Not set"}>{lazerPath || "Not set"}</div>
                </div>
                <Browse className="h-8 px-2.5 text-[10px] font-bold" path={lazerPath || ""} update={handleSetLazerPath} />
              </div>
              <p className="mt-3 text-[10px] text-slate-500">Opens .osz with lazer</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 p-4 lg:p-5 rounded-2xl bg-white/[0.03] border border-white/10">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-slate-200">Auto Transfer to Songs Folder</span>
            <Tooltip title="Automatically move downloads from the temp folder to your songs folder when downloads are finished." />
          </div>
          <div className="flex items-center gap-3">
            {!isWindows && <span className="text-xs text-pink-200/80">Non-Windows</span>}
            <Switch aria-label="Automatically transfer finished downloads to the Songs folder" checked={tempAuto} onChange={handleSetTempAuto} onColor="rgb(var(--accent-500))" offColor="#334155" uncheckedIcon={false} checkedIcon={false} height={24} width={46} handleDiameter={18} disabled={!temp} />
          </div>
        </div>

        <button disabled={tempCount === 0 || moving} onClick={handleMoveDownloads} className="neon-btn w-full !py-3.5 !text-[15px] disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none">
          <DownloadIcon fontSize="small" /> {moving ? "Moving..." : "Move Contents to Songs Folder"}
        </button>
      </div>
    </section>
  );
};
