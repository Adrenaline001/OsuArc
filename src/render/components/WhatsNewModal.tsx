import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import DesktopWindowsRoundedIcon from "@mui/icons-material/DesktopWindowsRounded";
import GraphicEqRoundedIcon from "@mui/icons-material/GraphicEqRounded";
import HeadphonesRoundedIcon from "@mui/icons-material/HeadphonesRounded";
import PlayCircleOutlineRoundedIcon from "@mui/icons-material/PlayCircleOutlineRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import { isWhatsNewDismissed, setWhatsNewDismissed } from "../lib/whatsNewSeen";

// Only the headline features that actually shipped in each version. Keep this
// list short — it is the startup summary, not the full release notes.
const items = [
  { version: "1.2", icon: <PlayCircleOutlineRoundedIcon fontSize="small" />, title: "Song previews on map cards", text: "One play button per card plays the exact song your selected difficulty uses." },
  { version: "1.2", icon: <GraphicEqRoundedIcon fontSize="small" />, title: "Modern mini player", text: "Compact bottom-right player with play/pause, draggable timeline, volume and close." },
  { version: "1.2", icon: <HeadphonesRoundedIcon fontSize="small" />, title: "Farm Finder song previews", text: "Preview each farm pick's recommended difficulty before you download or open it." },
  { version: "1.2", icon: <AutoAwesomeRoundedIcon fontSize="small" />, title: "Similar gameplay maps", text: "Farm Finder can find maps with similar gameplay feel (stars, AR, BPM, length, PP)." },
  { version: "1.2", icon: <TuneRoundedIcon fontSize="small" />, title: "Accuracy PP fixes", text: "Accuracy % now affects PP filtering and card PP correctly (with real pp-calc when available)." },
  { version: "1.0", icon: <DesktopWindowsRoundedIcon fontSize="small" />, title: "Choose install location", text: "Windows installer lets you pick where OsuArc is installed." },
];

export const WhatsNewModal = () => {
  const navigate = useNavigate();
  const [version, setVersion] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    window.electron.getVersion().then((v) => {
      if (!active) return;
      setVersion(v);
      setOpen(!isWhatsNewDismissed(v));
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const close = (dontShowAgain: boolean) => {
    if (dontShowAgain && version) {
      setWhatsNewDismissed(version, true);
    }
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl overflow-hidden rounded-3xl border border-white/10 bg-[#121826]/95 shadow-[0_24px_80px_rgba(0,0,0,.45)]">
        <div className="pointer-events-none absolute -top-24 right-0 h-56 w-56 rounded-full bg-amber-300/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-0 h-48 w-48 rounded-full bg-pink-400/10 blur-3xl" />
        <div className="relative p-5 sm:p-6">
          <button
            type="button"
            onClick={() => close(false)}
            className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            aria-label="Close What's New"
            title="Close"
          >
            <CloseRoundedIcon fontSize="small" />
          </button>

          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-amber-200/80">What's New</p>
          <h2 className="mt-2 pr-10 text-2xl font-black tracking-tight text-white">New in OsuArc{version ? ` v${version}` : ""}</h2>
          <p className="mt-1 text-sm text-slate-400">Here’s what was added or improved.</p>

          <div className="mt-5 max-h-[56vh] space-y-2.5 overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-white/6 bg-white/[0.03] px-3.5 py-3">
                <div className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-300/10 text-amber-200">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <span className="rounded-md border border-pink-300/25 bg-pink-400/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-pink-200">
                      v{item.version}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{item.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => { close(false); navigate("/whats-new"); }}
              className="text-xs font-semibold text-amber-200/90 underline decoration-amber-200/30 underline-offset-4 transition hover:text-amber-100"
            >
              See full details
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => close(true)}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-[12px] font-bold text-slate-200 transition hover:bg-white/[0.08]"
              >
                Don't show again
              </button>
              <button
                type="button"
                onClick={() => close(false)}
                className="rounded-xl border border-amber-300/30 bg-amber-300/12 px-4 py-2.5 text-[12px] font-bold text-amber-100 transition hover:bg-amber-300/18"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
