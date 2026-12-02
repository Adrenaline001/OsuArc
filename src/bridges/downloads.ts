import {
  ipcRenderer,
} from "electron";
import { DownloadStatus, MissingMaps, ReportedDownloadStatus, VideoMode } from "../models/api";

export const handleStartDownload = (force: boolean, collectionName: string, videoMode: VideoMode = "with") => {
  return ipcRenderer.invoke("start-download", force, collectionName, videoMode) as Promise<void>
}

export const handleCreateDownload = (
  ids: number[],
  size: number,
  force: boolean,
  hashes: string[],
  collectionName: string,
  videoMode: VideoMode = "with",
  videoModeBySet: Record<string, VideoMode> = {},
) => {
  return ipcRenderer.invoke("create-download", ids, size, force, hashes, collectionName, videoMode, videoModeBySet) as Promise<void>
}

export const handleDownloadSet = (setId: number, videoMode: VideoMode = "with") =>
  ipcRenderer.invoke("download-set", setId, videoMode) as Promise<void>;

export const handleStartSelectedDownload = (
  setIds: number[],
  force = false,
  videoMode: VideoMode = "with",
  videoModeBySet: Record<string, VideoMode> = {},
) => ipcRenderer.invoke("start-selected-download", setIds, force, videoMode, videoModeBySet) as Promise<void>;

export const handlePauseDownload = (downloadId: string) => {
  return ipcRenderer.invoke("pause-download", downloadId) as Promise<void>
};

export const handleCheckCollections = () => {
  return ipcRenderer.invoke("check-collections") as Promise<MissingMaps>
}

export const handleImportCollector = (input: string) => {
  return ipcRenderer.invoke("import-collector", input) as Promise<{
    id: string;
    name: string;
    uploader: string;
    setIds: number[];
    hashes: string[];
    missingChecksumCount: number;
    totalSize: number;
    count: number;
    capped: boolean;
  }>;
};

export const handleGetCollectorCategories = () => ipcRenderer.invoke("collector-categories") as Promise<{ id: string; label: string; search: string }[]>;
export const handleGetCollectorCategoryCollections = (categoryId: string, mode?: string) =>
  ipcRenderer.invoke("collector-category-collections", categoryId, mode) as Promise<any[]>;
export const handleGetCollectorCollectionBeatmaps = (id: string, cursor?: string | number, perPage?: number) => ipcRenderer.invoke("collector-collection-beatmaps", id, cursor, perPage) as Promise<any>;
export const handleResolveCollector = (input: string) => ipcRenderer.invoke("collector-resolve", input) as Promise<any>;
export const handleGetCollectorSize = (setIds: number[]) => ipcRenderer.invoke("collector-size", setIds) as Promise<number>;
export const handleGetCollectorCover = (setId: number) => ipcRenderer.invoke("collector-cover", setId) as Promise<string>;

export const handleGetDownloadsStatus = () => {
  return ipcRenderer.invoke("get-downloads-status") as Promise<ReportedDownloadStatus[]>;
};

export const handleResumeDownloads = () => {
  return ipcRenderer.invoke("resume-downloads") as Promise<void>
};

export const handleResumeDownload = (downloadId: string) => {
  return ipcRenderer.invoke("resume-download", downloadId) as Promise<void>
};

export const handleRetryFailedDownload = (downloadId: string) => {
  return ipcRenderer.invoke("retry-failed-download", downloadId) as Promise<boolean>
};

export const handleSetDownloadVideoMode = (downloadId: string, videoMode: VideoMode, setIds?: number[]) =>
  ipcRenderer.invoke("set-download-video-mode", downloadId, videoMode, setIds) as Promise<boolean>;

export const handlePauseDownloads = () => {
  return ipcRenderer.invoke("pause-downloads") as Promise<void>
};

export const handleDeleteDownload = (downloadId: string) => {
  return ipcRenderer.invoke("delete-download", downloadId) as Promise<void>
};

export const handleListenForDownloads = (callback: (downloads: ReportedDownloadStatus[]) => void) => {
  ipcRenderer.on("downloads-status", (event, downloads: ReportedDownloadStatus[]) => {
    callback(downloads)
  })
};

export const handleMoveAllDownloads = () => {
  return ipcRenderer.invoke("move-all-downloads") as Promise<void>
};
