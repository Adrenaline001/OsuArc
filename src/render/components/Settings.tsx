import React from "react";
import Switch from "react-switch";
import FolderOpenRoundedIcon from "@mui/icons-material/FolderOpenRounded";
import SpeedRoundedIcon from "@mui/icons-material/SpeedRounded";
import { useSettings } from "../context/SettingsProvider";
import { Browse } from "./Browse";
import { NumericInput } from "./util/NumericInput";
import { Tooltip } from "./util/Tooltip";
import { glassButtonClass, IconFrame } from "./util/ModernUI";

const parallelTooltip = `Advanced: The number of parallel requests made per download.
Increasing this may increase your total download speed.
Increasing it too high can saturate your network or lag your computer. The limit is 6.
You must restart (pause and resume) your downloads for this to take effect.
Maximum: 6
`;

export const Settings = () => {
  const {
    settings,
    setStablePath,
    setLazerPath,
    setOsuClientMode,
    setAltPathEnabled,
    setAltPath,
    setMaxConcurrentDownloads,
  } = useSettings();

  const {
    osuClientMode,
    stablePath,
    lazerPath,
    path,
    altPathEnabled,
    altPath,
    beatmapSetCount,
    maxConcurrentDownloads,
    validPath,
  } = settings;

  return (
    <div id="settings-downloads" className="scroll-mt-6 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <IconFrame size="sm" tone="neutral"><FolderOpenRoundedIcon /></IconFrame>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white">Installation & downloads</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">Configure your osu! folders and download preferences.</p>
          </div>
        </div>
        <span className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[10px] font-semibold text-slate-400">
          {beatmapSetCount.toLocaleString()} sets found
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4 sm:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <IconFrame size="sm" tone="neutral"><FolderOpenRoundedIcon /></IconFrame>
              <div>
                <p className="text-sm font-semibold text-white">osu! client</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Choose which install OsuArc uses. You can keep both detected.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void setOsuClientMode("stable")} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${osuClientMode === "stable" ? "border-pink-400/45 bg-pink-500/15 text-white" : "border-white/10 bg-black/20 text-slate-300 hover:border-white/20"}`}>
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-pink-500/20 text-[10px] font-bold text-pink-200">S</span>
                osu!stable
              </button>
              <button type="button" onClick={() => void setOsuClientMode("lazer")} className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${osuClientMode === "lazer" ? "border-cyan-400/45 bg-cyan-500/15 text-white" : "border-white/10 bg-black/20 text-slate-300 hover:border-white/20"}`}>
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-cyan-500/20 text-[10px] font-bold text-cyan-200">L</span>
                osu!lazer
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className={`rounded-xl border p-3 ${osuClientMode === "stable" ? "border-pink-400/30 bg-pink-500/[0.04]" : "border-white/[0.08] bg-black/20"}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-white">osu!stable path</label>
                {osuClientMode === "stable" && <span className="text-[10px] font-semibold text-pink-200">Active</span>}
              </div>
              <Browse className={glassButtonClass} path={stablePath} update={(p) => { void setStablePath(p); }} />
              <p className="mt-2 text-[11px] text-slate-500">{osuClientMode === "stable" ? `${beatmapSetCount.toLocaleString()} sets found` : "Used when Stable is active"}</p>
            </div>
            <div className={`rounded-xl border p-3 ${osuClientMode === "lazer" ? "border-cyan-400/30 bg-cyan-500/[0.04]" : "border-white/[0.08] bg-black/20"}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-white">osu!lazer path</label>
                {osuClientMode === "lazer" && <span className="text-[10px] font-semibold text-cyan-200">Active</span>}
              </div>
              <Browse className={glassButtonClass} path={lazerPath} update={(p) => { void setLazerPath(p); }} />
              <p className="mt-2 text-[11px] text-slate-500">{osuClientMode === "lazer" ? (validPath ? "Lazer folder detected" : "Pick your lazer data folder") : "Used when Lazer is active"}</p>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-slate-500">Active: <span className="font-semibold text-slate-300">{osuClientMode === "lazer" ? "osu!lazer" : "osu!stable"}</span>{path ? ` — ${path}` : ""}</p>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <IconFrame size="sm" tone="neutral"><FolderOpenRoundedIcon /></IconFrame>
              <div className="min-w-0">
                <label className="block text-sm font-semibold text-white">Alternate Songs Path</label>
                <p className="mt-0.5 text-xs text-slate-400">Use a different folder for your Songs directory.</p>
              </div>
            </div>
            <Switch
              aria-label="Use alternate songs path"
              onChange={(mode) => setAltPathEnabled(mode)}
              checked={altPathEnabled}
              onColor="#f472b6"
              offColor="#334155"
              uncheckedIcon={false}
              checkedIcon={false}
              height={20}
              width={38}
              handleDiameter={14}
              activeBoxShadow="0 0 0 2px rgba(244,114,182,.25)"
            />
          </div>
          {altPathEnabled && (
            <div className="mt-3">
              <Browse className={glassButtonClass} path={altPath} update={setAltPath} />
              <p className="mt-2 text-xs text-slate-500">{altPath ? beatmapSetCount : 0} Beatmap Sets Found</p>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4 sm:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <IconFrame size="sm" tone="neutral"><SpeedRoundedIcon /></IconFrame>
              <div className="min-w-0">
                <label className="flex items-center gap-1 text-sm font-semibold text-white">
                  Parallel Downloads
                  <Tooltip title={parallelTooltip} />
                </label>
                <p className="mt-0.5 text-xs text-slate-400">Number of simultaneous downloads.</p>
              </div>
            </div>
            <div className="w-20 shrink-0">
              <NumericInput
                aria-label="Parallel downloads"
                className="w-full rounded-xl border border-white/10 bg-black/30 px-2 py-2 text-center text-sm font-bold text-white outline-none transition focus:border-[rgba(244,114,182,0.45)]"
                max={10}
                min={1}
                value={maxConcurrentDownloads ?? 3}
                onChange={(value) => setMaxConcurrentDownloads(Math.max(1, Math.min(10, value)))}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
