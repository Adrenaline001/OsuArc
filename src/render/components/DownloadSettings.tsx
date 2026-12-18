import Switch from "react-switch";
import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { bytesToFileSize } from "../util/fileSize";
import { toast } from "react-toastify";
import Button from "./util/Button";
import { DownloadDetails, VideoMode } from "../../models/api";

interface PropTypes {
  result: DownloadDetails;
  selectedSetIds?: number[];
  videoMode?: VideoMode;
  videoModeBySet?: Record<string, VideoMode>;
}

export const DownloadSettings = ({ result, selectedSetIds = [], videoMode = "with", videoModeBySet = {} }: PropTypes) => {
  const [force, setForce] = useState(false);
  const [collection, setCollection] = useState(false);
  const [collectionName, setCollectionName] = useState("");

  const selectionCount = selectedSetIds.length;
  const hasSelection = selectionCount > 0;
  const mapWord = selectionCount === 1 ? "map" : "maps";

  const download = () => {
    if (hasSelection) {
      toast.success(`Download started for ${selectionCount} ${mapWord}!`);
      void window.electron.startSelectedDownload(selectedSetIds, force, videoMode, videoModeBySet);
      return;
    }
    void window.electron.startDownload(force, collectionName, videoMode)
      .then(() => toast.success("Download started!"))
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "Could not start the download.");
      });
  };

  const downloadDisabled = useMemo(() => {
    return !hasSelection && collection && (collectionName === "")
  }, [hasSelection, collection, collectionName])

  const fileSize = useMemo(() => {
    return bytesToFileSize(force ? result.totalSizeForce : result.totalSize)
  }, [force, result.totalSizeForce, result.totalSize])

  return (
    <div className="flex flex-col gap-6">
      <div className="p-5 rounded-2xl border border-cyan-400/15 bg-gradient-to-r from-cyan-500/10 to-blue-500/5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-500 flex items-center justify-center text-[#041018] shadow-[0_0_16px_rgb(var(--accent-500)/.25)]">
            <span className="text-lg">📥</span>
          </div>
          <div>
            <h3 className="font-bold text-lg text-white">Download Ready</h3>
            <p className="text-sm text-slate-400">
              {hasSelection ? `Review ${selectionCount} selected ${mapWord} before starting` : "Review your selection before starting"}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Beatmaps</div>
            <div className="text-2xl font-bold text-white">{result.beatmaps.toLocaleString()}</div>
          </div>
          <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">Beatmap Sets</div>
            <div className="text-2xl font-bold text-white">{(hasSelection ? selectionCount : result.setsForce).toLocaleString()}</div>
          </div>
          <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">{hasSelection ? "Full result size" : "Total Size"}</div>
            <div className="text-2xl font-bold text-cyan-300">{fileSize}</div>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <label className="flex items-center gap-3 p-4 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer hover:bg-white/[0.05] transition-colors">
          <div className="flex-1">
            <div className="text-sm font-medium text-slate-200">Force Download All Maps</div>
            <div className="text-xs text-slate-500">Re-download maps you already have</div>
          </div>
          <Switch aria-label="Force download all maps" checked={force} onChange={(e) => setForce(e)} onColor="rgb(var(--accent-500))" offColor="#334155" uncheckedIcon={false} checkedIcon={false} height={22} width={44} handleDiameter={16} />
        </label>
        <label className={`flex items-center gap-3 p-4 rounded-xl bg-white/[0.03] border border-white/10 transition-colors ${hasSelection ? "cursor-not-allowed opacity-40" : "cursor-pointer hover:bg-white/[0.05]"}`}>
          <div className="flex-1">
            <div className="text-sm font-medium text-slate-200">Create Collection</div>
            <div className="text-xs text-slate-500">
              {hasSelection ? "Only available when downloading the full search result" : "Generate an osu! collection from these results"}
            </div>
          </div>
          <Switch aria-label="Create an osu! collection" checked={collection && !hasSelection} onChange={(e) => !hasSelection && setCollection(e)} disabled={hasSelection} onColor="rgb(var(--accent-500))" offColor="#334155" uncheckedIcon={false} checkedIcon={false} height={22} width={44} handleDiameter={16} />
        </label>
        {collection && !hasSelection && (
          <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 ml-0 sm:ml-4">
            <label className="block text-sm font-medium text-slate-300 mb-2">Collection Name</label>
            <input
              className="w-full sm:w-72 !py-2 !px-3"
              placeholder="Enter collection name..."
              value={collectionName}
              onChange={(e) => setCollectionName(e.target.value)}
            />
          </div>
        )}
        {hasSelection && (
          <p className="text-[11px] text-slate-500 text-center">Owned maps are skipped automatically unless Force Download is on.</p>
        )}
      </div>

      <div className="pt-2">
        <Link to="/downloads" className="flex items-center justify-center w-full">
          <Button color="green" onClick={download} disabled={downloadDisabled} size="lg" className="w-full !py-3 !text-base !font-bold">
            {downloadDisabled ? "Collection Name Required" : hasSelection ? `Start Download (${selectionCount} ${mapWord})` : "Start Download"}
          </Button>
        </Link>
        {downloadDisabled && (
          <p className="text-sm text-rose-400 mt-3 text-center">Collection name cannot be empty</p>
        )}
      </div>
    </div>
  );
};
