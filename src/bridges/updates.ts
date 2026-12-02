import { ipcRenderer } from "electron";

export interface UpdateAsset {
  name: string;
  url: string;
  size: number;
  digest?: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  asset?: UpdateAsset;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releaseUrl?: string;
  message?: string;
}

export interface UpdateDownloadResult {
  ok: boolean;
  path?: string;
  message?: string;
}

export interface UpdateInstallResult {
  ok: boolean;
  launched: boolean;
  message?: string;
}

export interface UpdateProgress {
  phase: "checking" | "download" | "downloading" | "verifying" | "installing" | "done" | "error";
  percent: number;
  received: number;
  total: number;
  message?: string;
}

export const handleCheckForUpdates = () =>
  ipcRenderer.invoke("check-for-updates") as Promise<UpdateCheckResult>;

export const handleDownloadUpdate = (update: UpdateCheckResult) =>
  ipcRenderer.invoke("download-update", update) as Promise<UpdateDownloadResult>;

export const handleInstallUpdate = (installerPath: string) =>
  ipcRenderer.invoke("install-update", installerPath) as Promise<UpdateInstallResult>;

export const handleDownloadAndInstallUpdate = (update: UpdateCheckResult) =>
  ipcRenderer.invoke("download-and-install-update", update) as Promise<UpdateInstallResult>;

export const handleListenForUpdateProgress = (callback: (progress: UpdateProgress) => void) => {
  const listener = (_event: Electron.IpcRendererEvent, progress: UpdateProgress) => callback(progress);
  ipcRenderer.on("update-progress", listener);
  return () => {
    ipcRenderer.removeListener("update-progress", listener);
  };
};
