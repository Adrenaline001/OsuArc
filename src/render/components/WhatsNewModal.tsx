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

// Headline items only (startup summary). Keep short, clear, no duplicates.
const items = [
  { version: "1.3", icon: <AutoAwesomeRoundedIcon fontSize="small" />, title: "New color themes", text: "Pick clean themes like Navy Pink and Gorest Green, applied across the whole app." },
  { version: "1.3", icon: <TuneRoundedIcon fontSize="small" />, title: "Smarter Farm Finder filters", text: "Added length filter plus hidden-map controls (hide/unhide one-by-one or unhide all)." },
  { version: "1.2", icon: <TuneRoundedIcon fontSize="small" />, title: "Accurate PP & star ratings", text: "Farm Finder uses real pp-calc PP and in-game-like star ratings (including mod-adjusted stars)." },
  { version: "1.2", icon: <PlayCircleOutlineRoundedIcon fontSize="small" />, title: "Song previews + mini player", text: "Preview the exact difficulty song with seek, volume, and quick controls." },
];

const SESSION_KEY = "osuarc-whatsnew-shown-this-session";

export const WhatsNewModal = () => {
  const navigate = useNavigate();
  const [version, setVersion] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    window.electron.getVersion().then((v) => {
      if (!active) return;
      setVersion(v);
      const shownThisSession = (() => { try { return window.sessionStorage.getItem(SESSION_KEY) === "1"; } catch { return false; } })();
      const shouldOpen = !shownThisSession && !isWhatsNewDismissed(v);
      if (shouldOpen) {
        try { window.sessionStorage.setItem(SESSION_KEY, "1"); } catch { /* ignore */ }
      }
      setOpen(shouldOpen);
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
        <div className="pointer-events-none absolute -top-24 right-0 h-56 w-56 rounded-full bg-[#FF3D8B]/10 blur-3xl" />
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

          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-pink-200/80">What's New</p>
          <h2 className="mt-2 pr-10 text-2xl font-black tracking-tight text-white">New in OsuArc{version ? ` v${version}` : ""}</h2>
          <p className="mt-1 text-sm text-slate-400">Here’s what was added or improved.</p>

          <div className="mt-5 max-h-[56vh] space-y-2.5 overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-white/6 bg-white/[0.03] px-3.5 py-3">
                <div className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FF3D8B]/20 bg-[#FF3D8B]/10 text-pink-200">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-white">{item.title}</p>
                    <span className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold ${(version === item.version || version.startsWith(item.version + ".")) ? "border-pink-300/25 bg-pink-400/10 text-pink-200" : "border-white/10 bg-white/[0.04] text-slate-400"}`}>
                      {(version === item.version || version.startsWith(item.version + ".")) ? "NEW" : `v${item.version}`}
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
              className="text-xs font-semibold text-pink-100/90 underline decoration-[#FF3D8B]/30 underline-offset-4 transition hover:text-pink-100"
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
                className="rounded-xl border border-[#FF3D8B]/30 bg-[#FF3D8B]/12 px-4 py-2.5 text-[12px] font-bold text-pink-100 transition hover:bg-[#FF3D8B]/18"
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
