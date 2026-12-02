import { Menu } from "./components/layout/Menu";
import "./index.css";
import { Query } from "./pages/Query";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Downloads } from "./pages/Downloads";
import { Home } from "./pages/Home";
import { useEffect, useState } from "react";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { Status } from "./pages/Status";
import { Changelog } from "./pages/Changelog";
import { WhatsNew } from "./pages/WhatsNew";
import { SettingsPage } from "./pages/SettingsPage";
import { Collector } from "./pages/Collector";
import { Skins } from "./pages/Skins";
import { FarmFinder } from "./pages/FarmFinder";
import { Updates } from "./pages/Updates";
import React from "react";
import { useSettings } from "./context/SettingsProvider";
import { useUpdater } from "./hooks/useUpdater";

const PageShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  return (
    <div key={location.pathname} className="page-enter">
      {children}
    </div>
  );
};

const App = () => {
  const [version, setVersion] = useState("1.0.0")
  const { settings } = useSettings();
  const { state: updateState, check: checkForUpdates } = useUpdater();

  useEffect(() => {
    window.electron.getVersion().then(version => {
      setVersion(version);
    })
    window.electron.listenForErrors((error) => toast.error(error))
  }, []);

  useEffect(() => {
    const run = () => { void checkForUpdates(); };
    run();
    const interval = window.setInterval(run, 30 * 60 * 1000);
    const onFocus = () => run();
    const onVisibility = () => { if (document.visibilityState === "visible") run(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [checkForUpdates]);

  const updateAvailable = updateState.phase === "available" && !!updateState.info?.updateAvailable;

  return (
    <HashRouter>
      <div className="flex w-screen h-screen overflow-hidden app-shell text-slate-100 dark:text-slate-100">
        <div id="modal" className="absolute inset-0 bg-black/50 z-50 flex items-center justify-center hidden backdrop-blur-md" />
        <Menu version={version} updateAvailable={updateAvailable} updateVersion={updateState.info?.latestVersion} />
        <main className="flex-1 min-w-0 h-screen overflow-y-auto overflow-x-hidden relative">
          <div className="app-bg-glow pointer-events-none absolute inset-0" />
          <div className="relative px-6 lg:px-8 py-6 max-w-[1600px] mx-auto">
            <Routes>
              <Route path="/" element={<PageShell><Home /></PageShell>} />
              <Route path="/query" element={<PageShell><Query /></PageShell>} />
              <Route path="/farm" element={<PageShell><FarmFinder /></PageShell>} />
              <Route path="/downloads" element={<PageShell><Downloads /></PageShell>} />
              {settings.ui.showCollectorSkins && <>
                <Route path="/collector" element={<PageShell><Collector /></PageShell>} />
                <Route path="/skins" element={<PageShell><Skins /></PageShell>} />
              </>}
              <Route path="/status" element={<PageShell><Status /></PageShell>} />
              <Route path="/updates" element={<PageShell><Updates /></PageShell>} />
              <Route path="/settings" element={<PageShell><SettingsPage /></PageShell>} />
              <Route path="/whats-new" element={<PageShell><WhatsNew /></PageShell>} />
              <Route path="/changelog" element={<PageShell><Changelog /></PageShell>} />
              <Route path="/collector" element={<Navigate to="/" replace />} />
              <Route path="/skins" element={<Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </main>
        <ToastContainer autoClose={3000} position="top-right" theme={settings.darkMode ? 'dark' : 'light'} />
      </div>
    </HashRouter>
  );
};

export default App;
