import React, { useEffect, useState } from "react";
import {
  getSongVolume,
  pauseSong,
  resumeSong,
  seekSong,
  setSongVolume,
  stopSong,
  useSongPlayer,
} from "../lib/songPlayer";

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
};

/**
 * App-wide mini player. It is rendered by every page that can start a song
 * (Map Search, Farm Finder) and reads the shared songPlayer singleton, so a
 * song keeps playing while navigating between pages.
 */
export const MiniPlayer: React.FC = () => {
  const songPlayer = useSongPlayer();
  const [volume, setVolume] = useState(getSongVolume());
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);

  const active = !!songPlayer.key;
  const playing = active && !songPlayer.loading && !songPlayer.paused;

  // The volume can also be changed from a card's song menu; re-read it when the
  // player (re)appears so the slider is not stale.
  useEffect(() => {
    setVolume(getSongVolume());
  }, [active]);

  if (!active) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50 w-[430px] max-w-[calc(100vw-2rem)] select-none">
      <div
        className={`flex items-center gap-3 rounded-[18px] border border-white/12 bg-[#0b0b13]/92 px-4 py-2.5 shadow-[0_20px_50px_rgba(0,0,0,.55)] backdrop-blur-[16px] transition-colors select-none ${playing ? "border-pink-400/35 shadow-[0_20px_50px_rgba(0,0,0,.55),0_0_0_2px_rgba(244,114,182,.3)]" : ""}`}
      >
        <button
          type="button"
          onClick={() => {
            if (!songPlayer.key) return;
            if (songPlayer.paused) resumeSong();
            else pauseSong();
          }}
          aria-label={songPlayer.paused ? "Resume song" : "Pause song"}
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border text-[13px] shadow-[0_8px_18px_rgba(0,0,0,.4)] transition-all hover:border-white/30 active:scale-95 ${playing ? "border-transparent bg-[#f472b6] text-white shadow-[0_0_16px_rgba(244,114,182,.5)]" : "border-white/20 bg-white/8 text-white/90 hover:bg-white/12"}`}
        >
          {songPlayer.loading ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="animate-spin">
              <path d="M12 2v3M19.1 5a10 10 0 1 0 0 14L12 18m7 2a13 13 0 0 0-7-2" />
            </svg>
          ) : songPlayer.paused ? (
            "▶"
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="5" width="3" height="14" rx="1" />
              <rect x="15" y="5" width="3" height="14" rx="1" />
            </svg>
          )}
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-[10px] font-medium tabular-nums text-slate-400">
            {formatTime(songPlayer.currentTime)}
          </span>
          <input
            type="range"
            min="0"
            max={Number.isFinite(songPlayer.duration) ? Math.round(songPlayer.duration) : 100}
            step={1}
            value={scrubbing ? scrubTime : Math.round(songPlayer.currentTime || 0)}
            onChange={(e) => {
              const t = Number(e.target.value);
              setScrubbing(true);
              setScrubTime(t);
              seekSong(t);
            }}
            onPointerDown={() => setScrubbing(true)}
            onPointerUp={() => setScrubbing(false)}
            onPointerLeave={() => setScrubbing(false)}
            className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-white/10 !px-0 accent-[#f472b6] hover:accent-[#f472b6]"
            aria-label="Seek timeline"
          />
          <span className="shrink-0 text-[10px] font-medium tabular-nums text-slate-400">
            {Number.isFinite(songPlayer.duration) ? formatTime(songPlayer.duration) : "--:--"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] leading-none text-slate-400" aria-hidden="true">Vol</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(volume * 100)}
            onChange={(e) => {
              const v = Number(e.target.value) / 100;
              setVolume(v);
              setSongVolume(v);
            }}
            className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-white/10 !px-0 accent-[#f472b6] hover:accent-[#f472b6]"
            aria-label="Volume"
          />
          <button
            type="button"
            onClick={() => stopSong()}
            aria-label="Close player"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/16 text-[13px] text-white/70 transition-all hover:bg-white/12 hover:text-white active:scale-95"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
};
