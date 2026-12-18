import React from "react";
import { VideoMode } from "../../models/api";
import { chipClass } from "./util/ModernUI";

export { useVideoMode, useVideoModes } from "../context/VideoModeProvider";

type PropTypes = {
  value: VideoMode;
  onChange: (mode: VideoMode) => void;
  className?: string;
  compact?: boolean;
  large?: boolean;
};

/** Segmented control used on map cards and inside active download rows. */
export const VideoModePicker: React.FC<PropTypes> = ({
  value,
  onChange,
  className = "",
  compact = false,
  large = false,
}) => (
  <div
    data-video-mode-picker
    className={`inline-flex flex-wrap items-center ${large ? "gap-3 px-4 py-3" : compact ? "video-mode-picker--compact gap-2.5 px-3 py-2" : "gap-2 px-2.5 py-2"} rounded-xl border ${large ? "border-pink-400/45 bg-pink-500/[0.12]" : "border-pink-400/30 bg-pink-500/[0.08]"} shadow-[inset_0_1px_0_rgba(255,255,255,.05)] ${className}`}
    title="Choose whether downloaded map archives include video files"
  >
    <span className={`flex items-center gap-1.5 font-mono font-bold uppercase tracking-[0.14em] ${compact ? "text-[11px] text-[var(--brand-white)]" : "text-pink-200"} ${large ? "text-[13px]" : compact ? "" : "text-[10px]"}`}>
      <span aria-hidden="true">🎬</span>
      {compact ? "Video" : "Map video"}
    </span>
    <div className="inline-flex items-center gap-1" role="group" aria-label="Video download mode">
      <button
        type="button"
        onClick={() => onChange("with")}
        aria-pressed={value === "with"}
        aria-label="Download maps with video"
        title="Download maps with video files"
        className={`${chipClass(value === "with")} ${large ? "!px-4 !py-2 !text-xs" : compact ? "!px-3 !py-1.5 !text-xs" : "!px-2.5 !py-1 !text-[10px]"}`}
      >
        {compact ? "Keep" : "Keep video"}
      </button>
      <button
        type="button"
        onClick={() => onChange("without")}
        aria-pressed={value === "without"}
        aria-label="Download maps without video"
        title="Download maps without video files"
        className={`${chipClass(value === "without")} ${large ? "!px-4 !py-2 !text-xs" : compact ? "!px-3 !py-1.5 !text-xs" : "!px-2.5 !py-1 !text-[10px]"}`}
      >
        {compact ? "Skip" : "Skip video"}
      </button>
    </div>
  </div>
);

type CardPropTypes = {
  hasVideo?: boolean;
  value: VideoMode;
  onChange: (mode: VideoMode) => void;
  className?: string;
  large?: boolean;
};

/** Only renders for maps where osu! reports a real video in the archive. */
export const VideoModeCardControl: React.FC<CardPropTypes> = ({
  hasVideo,
  value,
  onChange,
  className = "",
  large = false,
}) => {
  if (!hasVideo) return null;
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-pink-400/25 bg-pink-500/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,.04)] ${large ? "px-4 py-3 border-pink-400/50 bg-pink-500/[0.12]" : "px-2.5 py-2"} ${className}`}>
      <span className={`flex min-w-0 items-center gap-1.5 font-mono font-bold uppercase tracking-[0.12em] text-pink-200 ${large ? "text-[13px]" : "text-[10px]"}`}>
        <span aria-hidden="true">🎬</span>
        This map has video
      </span>
      <VideoModePicker value={value} onChange={onChange} compact large={large} />
    </div>
  );
};
