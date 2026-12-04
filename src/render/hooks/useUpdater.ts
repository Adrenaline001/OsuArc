import { useCallback, useEffect, useRef, useState } from "react";
import type { UpdateCheckResult, UpdateProgress } from "../../bridges/updates";

export type UpdatePhase =
  | "idle"
  | "checking"
  | "available"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "done"
  | "error";

export interface UpdateUiState {
  phase: UpdatePhase;
  message: string;
  progress: UpdateProgress | null;
  info: UpdateCheckResult | null;
}

const initialState: UpdateUiState = {
  phase: "idle",
  message: "Check for a newer installer from GitHub Releases.",
  progress: null,
  info: null,
};

// Minimum time between automatic update checks (GitHub unauthenticated limit is 60/hr).
const AUTO_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export const useUpdater = () => {
  const [state, setState] = useState<UpdateUiState>(initialState);
  const busyRef = useRef(false);
  const lastCheckRef = useRef<number>(0);

  const now = () => Date.now();

  useEffect(() => {
    return window.electron.listenForUpdateProgress((progress: UpdateProgress) => {
      setState((current) => ({
        ...current,
        progress,
        message: progress.message || current.message,
      }));
    });
  }, []);

  const check = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setState({ ...initialState, phase: "checking", message: "Checking GitHub Releases…" });
    try {
      const info = await window.electron.checkForUpdates();
      lastCheckRef.current = now();
      if (!info.ok) {
        const next: UpdateUiState = {
          phase: "error",
          message: info.message || "Could not check for updates.",
          progress: null,
          info,
        };
        setState(next);
        return next;
      }
      const next: UpdateUiState = {
        phase: info.updateAvailable ? "available" : "up-to-date",
        message: info.message || (info.updateAvailable ? "A new version is available." : "You are up to date."),
        progress: null,
        info,
      };
      setState(next);
      return next;
    } catch (error: any) {
      const next: UpdateUiState = {
        phase: "error",
        message: error?.message || "Could not check for updates.",
        progress: null,
        info: null,
      };
      setState(next);
      return next;
    } finally {
      busyRef.current = false;
    }
  }, []);

  const downloadAndInstall = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setState({
      phase: "checking",
      message: "Checking the latest release…",
      progress: null,
      info: null,
    });
    try {
      const info = await window.electron.checkForUpdates();
      lastCheckRef.current = now();
      if (!info.ok) {
        setState({ phase: "error", message: info.message || "Could not check for updates.", progress: null, info });
        return;
      }
      if (!info.updateAvailable || !info.asset) {
        setState({
          phase: "up-to-date",
          message: info.message || "You are already on the latest version.",
          progress: null,
          info,
        });
        return;
      }

      setState({
        phase: "downloading",
        message: `Downloading ${info.asset.name}…`,
        progress: { phase: "download", percent: 0, received: 0, total: info.asset.size || 0 },
        info,
      });
      const result = await window.electron.downloadAndInstallUpdate(info);
      if (!result.ok) {
        setState({ phase: "error", message: result.message || "Could not install the update.", progress: null, info });
        return;
      }
      setState({
        phase: "done",
        message: result.message || "Installer started.",
        progress: { phase: "installing", percent: 100, received: 0, total: 0 },
        info,
      });
    } catch (error: any) {
      setState({
        phase: "error",
        message: error?.message || "Could not download or install the update.",
        progress: null,
        info: null,
      });
    } finally {
      busyRef.current = false;
    }
  }, []);

  // Auto-check once on mount only (not on every focus / visibility change, which
  // burns through GitHub's unauthenticated rate limit and causes "Check failed").
  useEffect(() => {
    const run = () => {
      const since = now() - lastCheckRef.current;
      if (since < AUTO_CHECK_COOLDOWN_MS) return;
      void check();
    };
    run();
    const interval = window.setInterval(run, 30 * 60 * 1000);
    return () => {
      window.clearInterval(interval);
    };
  }, [check]);

  const openRelease = useCallback(() => {
    const url = state.info?.releaseUrl;
    if (url) window.electron.openUrl(url);
  }, [state.info]);

  return { state, check, downloadAndInstall, openRelease };
};
