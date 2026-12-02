import { ipcRenderer } from "electron";
import type {
  ActivateSkinResult,
  ClearSkinDownloadsResult,
  DownloadSkinResult,
  InstallSkinResult,
  OpenSkinResult,
  SkinDetail,
  SkinImageSize,
  SkinDownloadRequest,
  SkinDownloadStartResult,
  SkinLibrary,
  SkinSearchCursor,
  SkinSearchResponse,
} from "../app/ipc/skins";

export const handleSkinSearch = (query: string, sort?: string, cursor?: SkinSearchCursor) =>
  ipcRenderer.invoke("skin-search", query, sort, cursor) as Promise<SkinSearchResponse>;

export const handleSkinDetails = (id: number) =>
  ipcRenderer.invoke("skin-details", id) as Promise<SkinDetail>;

export const handleSkinImage = (checksum: string, size: SkinImageSize = "xs") =>
  ipcRenderer.invoke("skin-image", checksum, size) as Promise<string | null>;

export const handleStartSkinDownload = (request: SkinDownloadRequest, variant: number) =>
  ipcRenderer.invoke("start-skin-download", request, variant) as Promise<SkinDownloadStartResult>;

export const handleDownloadSkin = (request: SkinDownloadRequest, variant: number, preferredHost: -1 | 0 | 1 | 2 = -1) =>
  ipcRenderer.invoke("download-skin", request, variant, preferredHost) as Promise<DownloadSkinResult>;

export const handleGetSkinLibrary = () =>
  ipcRenderer.invoke("skin-library") as Promise<SkinLibrary>;

export const handleClearSkinDownloads = () =>
  ipcRenderer.invoke("clear-skin-downloads") as Promise<ClearSkinDownloadsResult>;

export const handleInstallSkin = (filePath: string) =>
  ipcRenderer.invoke("install-skin", filePath) as Promise<InstallSkinResult>;

export const handleActivateSkin = (skinName: string) =>
  ipcRenderer.invoke("activate-skin", skinName) as Promise<ActivateSkinResult>;

export const handleOpenSkin = (filePath: string) =>
  ipcRenderer.invoke("open-skin", filePath) as Promise<OpenSkinResult>;

export const handleShowSkinInFolder = (filePath: string) =>
  ipcRenderer.invoke("show-skin-in-folder", filePath) as Promise<OpenSkinResult>;

export const handleSkinSkinsFolder = () =>
  ipcRenderer.invoke("skin-skins-folder") as Promise<string>;
