import {
  ipcRenderer,
  shell,
  OpenExternalOptions,
} from "electron";

export const handleBrowse = () => ipcRenderer.invoke("browse") as Promise<Electron.OpenDialogReturnValue>;
export const handleOpenUrl = (url: string, options?: OpenExternalOptions) => shell.openExternal(url, options);
export const handleQuit = () => ipcRenderer.send("quit");
export const handleReload = () => ipcRenderer.invoke("reload-window") as Promise<void>;
export const handleRestart = () => ipcRenderer.invoke("restart-app") as Promise<{ ok: boolean; dev?: boolean; message?: string } | void>;
export type CacheClearScope = "all" | "profile" | "search" | "maps" | "images";

export const handleClearCaches = (scope: CacheClearScope = "all") =>
  ipcRenderer.invoke("clear-caches", scope) as Promise<{ ok: boolean }>;
export const handleListenForErrors = (callback: (error: string) => void) => {
  ipcRenderer.on("error", (event, error: string) => {
    callback(error);
  });
};

export const handleListenForServerDown = (callback: (down: boolean) => void) => {
  ipcRenderer.on("server-down", (event, down: boolean) => {
    callback(down);
  });
};

export const handleGetPlatform = () => ipcRenderer.invoke("get-platform") as Promise<NodeJS.Platform>;
export const handleIsPackaged = () => ipcRenderer.invoke("is-packaged") as Promise<boolean>;

export const handleGetFarmIndex = () => ipcRenderer.invoke("get-farm-index") as Promise<unknown>;

export const handleSetWindowSize = (width: number, height: number) =>
  ipcRenderer.invoke("set-window-size", width, height) as Promise<{ ok: boolean; width?: number; height?: number; message?: string }>;

export const handleSaveImage = (url: string, suggestedName: string, fallbackUrl?: string) =>
  ipcRenderer.invoke("save-image", url, suggestedName, fallbackUrl) as Promise<{ ok: boolean; canceled?: boolean; path?: string; message?: string }>;

export const handleDownloadSong = (setId: number, suggestedName: string, beatmapId?: number, version?: string) =>
  ipcRenderer.invoke("download-song", setId, suggestedName, beatmapId, version) as Promise<{ ok: boolean; canceled?: boolean; path?: string; message?: string }>;

export const handleGetSongStatus = (setId: number) =>
  ipcRenderer.invoke("get-song-status", setId) as Promise<"ready" | "preparing" | "unavailable">;

export type SetSongEntry = { beatmapId: number | null; version: string; audio: string };
export type SetSongsResult = {
  ok: boolean;
  source: "local" | "archive" | "none";
  entries: SetSongEntry[];
  needsArchive?: boolean;
  message?: string;
};
export type SongAudioResult = {
  ok: boolean;
  bytes?: Uint8Array;
  mime?: string;
  filename?: string;
  source?: "local" | "archive" | "music";
  multiSong?: boolean;
  message?: string;
};

export const handleGetSetSongs = (setId: number, allowArchive = false) =>
  ipcRenderer.invoke("get-set-songs", setId, allowArchive) as Promise<SetSongsResult>;

export const handleGetSongAudio = (setId: number, beatmapId?: number, version?: string) =>
  ipcRenderer.invoke("get-song-audio", setId, beatmapId, version) as Promise<SongAudioResult>;

export const handleOpenBeatmapInOsu = (setId: number, beatmapId?: number, version?: string) =>
  ipcRenderer.invoke("open-beatmap-in-osu", setId, beatmapId, version) as Promise<{ ok: boolean; message?: string; path?: string }>;

export const handleOpenBeatmapFileInOsu = (setId: number, beatmapId?: number, version?: string) =>
  ipcRenderer.invoke("open-beatmap-file-in-osu", setId, beatmapId, version) as Promise<{ ok: boolean; message?: string; path?: string }>;

export const handleRestartOsu = () =>
  ipcRenderer.invoke("restart-osu") as Promise<{ ok: boolean; message?: string }>;
