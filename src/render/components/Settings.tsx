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
    setPath,
    setAltPathEnabled,
    setAltPath,
    setMaxConcurrentDownloads,
  } = useSettings();

  const {
    path,
    altPathEnabled,
    altPath,
    beatmapSetCount,
    maxConcurrentDownloads,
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
        <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-4">
          <div className="flex items-start gap-3">
            <IconFrame size="sm" tone="neutral"><FolderOpenRoundedIcon /></IconFrame>
            <div className="min-w-0 flex-1">
              <label className="block text-sm font-semibold text-white">osu! Installation Path</label>
              <div className="mt-2 flex items-center gap-2">
                <Browse className={glassButtonClass} path={path} update={setPath} />
              </div>
              {!altPathEnabled && (
                <p className="mt-2 text-xs text-slate-500">{beatmapSetCount} Beatmap Sets Found</p>
              )}
            </div>
          </div>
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
