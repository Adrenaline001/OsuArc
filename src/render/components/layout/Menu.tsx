import React, { useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import RefreshIcon from '@mui/icons-material/RefreshRounded';
import RestartAltIcon from '@mui/icons-material/RestartAltRounded';
import DarkModeIcon from '@mui/icons-material/DarkModeRounded';
import LightModeIcon from '@mui/icons-material/LightModeRounded';
import ForumIcon from '@mui/icons-material/ForumRounded';
import FavoriteIcon from '@mui/icons-material/FavoriteRounded';
import { toast } from "react-toastify";
import { useSettings } from "../../context/SettingsProvider";
import { useDownload } from "../../context/DownloadProvider";
// @ts-ignore
import Logo from "../../assets/osuarc.svg";

interface PropTypes { version: string; updateAvailable?: boolean; updateVersion?: string }

const navEmoji = (emoji: string) => (
  <span className="flex h-5 w-5 shrink-0 items-center justify-center text-base leading-none">{emoji}</span>
);

export const Menu = ({ version, updateAvailable, updateVersion }: PropTypes) => {
  const { pathname } = useLocation();
  const { settings, toggleDarkMode, setShowCollectorSkins } = useSettings();
  const { downloads } = useDownload();
  const activeDownloads = downloads.filter(d => (d.all - d.completed - d.failed - d.skipped) > 0).length;
  const secretClicks = useRef(0);
  const secretTimer = useRef<number | null>(null);

  const showCollectorSkins = settings.ui.showCollectorSkins;

  const handleSecretToggle = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("a")) return;
    secretClicks.current += 1;
    if (secretTimer.current) window.clearTimeout(secretTimer.current);
    if (secretClicks.current >= 5) {
      secretClicks.current = 0;
      secretTimer.current = null;
      const next = !showCollectorSkins;
      setShowCollectorSkins(next);
      toast(next ? "Private features enabled" : "Private features hidden", { autoClose: 1600 });
      return;
    }
    secretTimer.current = window.setTimeout(() => {
      secretClicks.current = 0;
      secretTimer.current = null;
    }, 1400);
  };
  const pages = [
    { section: "Discover", link: "/", title: "Home", icon: navEmoji("🏠") },
    { section: "Discover", link: "/query", title: "Map Search", icon: navEmoji("🔍") },
    { section: "Discover", link: "/farm", title: "Farm Finder", icon: navEmoji("🌾"), badge: "NEW" },
    ...(showCollectorSkins ? [
      { section: "Library", link: "/collector", title: "Collector", icon: navEmoji("📚") },
      { section: "Library", link: "/skins", title: "Skins", icon: navEmoji("🎨"), badge: "NEW" },
    ] : []),
    { section: "Library", link: "/downloads", title: "Downloads", icon: navEmoji("📥"), badge: activeDownloads > 0 ? String(activeDownloads) : undefined },
    { section: "Info", link: "/status", title: "Server Status", icon: navEmoji("📡") },
    { section: "Info", link: "/whats-new", title: "What's New", icon: navEmoji("✨"), badge: "NEW" },
    { section: "Info", link: "/changelog", title: "Change Log", icon: navEmoji("📋") },
    { section: "Config", link: "/settings", title: "Settings", icon: navEmoji("⚙️") },
  ];

  return (
    <aside id="menu" className="w-[280px] shrink-0 h-screen flex flex-col border-r border-cyan-400/10 bg-[#07101f]/90 backdrop-blur-xl z-20 shadow-[4px_0_24px_rgba(0,0,0,.25)]">
      <div className="px-6 pt-7 pb-6 border-b border-white/5">
        <div className="flex items-center gap-4 select-none" onClick={handleSecretToggle} title="OsuArc">
          <div className="relative shrink-0">
            <div className="absolute -inset-1 rounded-full bg-gradient-to-br from-cyan-400/40 to-pink-400/30 blur-md" />
            <div className="absolute -inset-0.5 rounded-full bg-gradient-to-br from-cyan-400/50 to-blue-500/30" />
            <img className="relative h-14 w-14 rounded-full ring-2 ring-cyan-300/50 shadow-[0_0_24px_rgba(34,211,238,.35)] bg-[#0b1426]" src={Logo as string} alt="Logo" draggable={false} />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-[17px] text-white leading-[1.2] tracking-tight">OsuArc</div>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-xs text-cyan-300/70 font-medium">v{version}</span>
                                          <Link
                to="/updates"
                aria-label={updateAvailable ? (updateVersion ? `Update available: v${updateVersion}` : "Update available") : "Updates"}
                title={updateAvailable ? (updateVersion ? `Update available: v${updateVersion}` : "Update available") : "Check for updates"}
                className={`relative inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold tracking-wide transition-all ${
                  updateAvailable
                    ? (pathname === "/updates"
                      ? "border-emerald-300/50 bg-emerald-400/20 text-white shadow-[0_0_16px_rgba(52,211,153,.28)] animate-pulse"
                      : "border-emerald-300/35 bg-emerald-400/12 text-emerald-100 hover:border-emerald-300/55 hover:bg-emerald-400/20 animate-pulse")
                    : (pathname === "/updates"
                      ? "border-cyan-300/40 bg-cyan-400/15 text-white shadow-[0_0_14px_rgba(34,211,238,.2)]"
                      : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-cyan-300/30 hover:text-white")
                }`}
              >
                {updateAvailable && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_10px_rgba(52,211,153,.95)]" />}
                <span className="text-[11px] leading-none">{updateAvailable ? "⬆" : "↻"}</span> {updateAvailable ? "New update" : "Updates"}
              </Link>
            </div>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-1.5">
        {pages.map(({ section, link, title, icon, badge }, index) => {
          const active = pathname === link;
          const showSection = index === 0 || pages[index - 1].section !== section;
          return (
            <React.Fragment key={link}>
              {showSection && <p className="px-4 pt-2 pb-0.5 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">{section}</p>}
              <Link to={link}
                className={`group relative flex items-center gap-3.5 px-4 py-3 rounded-xl text-[14px] font-semibold transition-all duration-200 ${active ? 'text-white bg-gradient-to-r from-cyan-400/20 to-cyan-400/5 shadow-[inset_0_0_0_1px_rgba(34,211,238,.2),0_0_24px_rgba(34,211,238,.08)]' : 'text-slate-100 hover:text-white hover:bg-white/[0.06]'}`}
                style={active ? { background: "linear-gradient(to right, rgba(34,211,238,0.20), rgba(34,211,238,0.05))" } : undefined}>
                {active && <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,.9),0_0_20px_rgba(34,211,238,.4)]" />}
                <span className={`transition-colors ${active ? 'text-white drop-shadow-[0_0_8px_rgba(34,211,238,.6)]' : 'text-slate-100 group-hover:text-white'}`}>{icon}</span>
                <span className="flex-1">{title}</span>
                {badge && <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold tracking-wide ${badge === 'NEW' ? 'bg-pink-500/20 text-pink-300 border border-pink-400/20' : 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/20 min-w-[22px] text-center'}`}>{badge}</span>}
              </Link>
            </React.Fragment>
          );
        })}
      </nav>

      <div className="px-3 pb-4 pt-3 border-t border-white/5 space-y-1">
        <p className="px-3 text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1">System</p>
        <button onClick={() => toggleDarkMode()} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-slate-300/80 hover:text-white hover:bg-white/5 transition-all">
          <span className="text-slate-400">{settings.darkMode ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}</span>
          {settings.darkMode ? 'Light Mode' : 'Dark Mode'}
        </button>
        <button onClick={() => window.electron.reload()} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-slate-300/80 hover:text-white hover:bg-white/5 transition-all">
          <span className="text-slate-400"><RefreshIcon fontSize="small" /></span>Reload UI
        </button>
        <button onClick={async () => { const res = await window.electron.restart() as any; if (res?.ok === false && res.message) alert(res.message); }} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-slate-300/80 hover:text-white hover:bg-white/5 transition-all">
          <span className="text-slate-400"><RestartAltIcon fontSize="small" /></span>Restart App
        </button>

      </div>
    </aside>
  );
};
