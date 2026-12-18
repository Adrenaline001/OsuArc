import {
  contextBridge,
} from "electron";
import { createStoreBindings } from "electron-persist-secure/lib/bindings";
import {
  handleCheckCollections,
  handleCreateDownload,
  handleImportCollector,
  handleGetCollectorCategories,
  handleGetCollectorCategoryCollections,
  handleGetCollectorCollectionBeatmaps,
  handleResolveCollector,
  handleGetCollectorSize,
  handleGetCollectorCover,
  handleDeleteDownload,
  handleGetDownloadsStatus,
  handleListenForDownloads,
  handleMoveAllDownloads,
  handlePauseDownload,
  handlePauseDownloads,
  handleResumeDownload,
  handleResumeDownloads,
  handleRetryFailedDownload,
  handleSetDownloadVideoMode,
  handleStartDownload,
  handleStartSelectedDownload,
  handleDownloadSet
} from "./downloads";
import {
  handleGetAccuracyPp,
  handleGetBeatmapPlayRanks,
  handleGetBeatmapDetails,
  handleGetBeatmapDetailsBySetIds,
  handleGetBeatmapSetVideos,
  handleGetMissingBeatmapSetIds,
  handleGetBeatmapPp,
  handleGetBeatmapPpAll,
  handleGetMetrics,
  handleGetOsuHomeMaps,
  handleGetOsuProfile,
  handleQuery,
} from "./query";
import {
  handleClearOsuAccount,
  handleCheckValidPath,
  handleGetSettings,
  handleGetOwnedBeatmapIds,
  handleGetTempData,
  handleGetVersion,
  handleLoadBeatmaps,
  handleResetTempPath,
  handleSetSetting,
  handleSetSettings,
} from "./settings";
import {
  handleActivateSkin,
  handleClearSkinDownloads,
  handleDownloadSkin,
  handleGetSkinLibrary,
  handleInstallSkin,
  handleOpenSkin,
  handleShowSkinInFolder,
  handleSkinDetails,
  handleSkinImage,
  handleSkinSearch,
  handleSkinSkinsFolder,
  handleStartSkinDownload,
} from "./skins";
import {
  handleCheckForUpdates,
  handleDownloadAndInstallUpdate,
  handleDownloadUpdate,
  handleInstallUpdate,
  handleListenForUpdateProgress,
} from "./updates";
import {
  handleBrowse,
  handleClearCaches,
  handleGetFarmIndex,
  handleGetPlatform,
  handleIsPackaged,
  handleListenForErrors,
  handleListenForServerDown,
  handleOpenBeatmapFileInOsu,
  handleOpenBeatmapInOsu,
  handleRestartOsu,
  handleOpenUrl,
  handleQuit,
  handleReload,
  handleRestart,
  handleSaveImage,
  handleDownloadSong,
  handleGetSongStatus,
  handleGetSetSongs,
  handleGetSongAudio,
  handleSetWindowSize
} from "./system";

export const handleGenericError = (e: unknown) => {
  if (typeof e === "string") {
    return e;
  } else if (e instanceof Error) {
    return e.message;
  }
};

export const electronBridge = {
  query: handleQuery,
  getMetrics: handleGetMetrics,
  getBeatmapDetails: handleGetBeatmapDetails,
  getMissingBeatmapSetIds: handleGetMissingBeatmapSetIds,
  getBeatmapDetailsBySetIds: handleGetBeatmapDetailsBySetIds,
  getBeatmapSetVideos: handleGetBeatmapSetVideos,
  getBeatmapPp: handleGetBeatmapPp,
  getBeatmapPpAll: handleGetBeatmapPpAll,
  getAccuracyPp: handleGetAccuracyPp,
  getOsuHomeMaps: handleGetOsuHomeMaps,
  getOsuProfile: handleGetOsuProfile,
  getBeatmapPlayRanks: handleGetBeatmapPlayRanks,
  saveImage: handleSaveImage,
  downloadSong: handleDownloadSong,
  getSongStatus: handleGetSongStatus,
  getSetSongs: handleGetSetSongs,
  getSongAudio: handleGetSongAudio,

  openUrl: handleOpenUrl,
  openBeatmapInOsu: handleOpenBeatmapInOsu,
  openBeatmapFileInOsu: handleOpenBeatmapFileInOsu,
  restartOsu: handleRestartOsu,
  browse: handleBrowse,
  quit: handleQuit,
  reload: handleReload,
  restart: handleRestart,
  clearCaches: handleClearCaches,
  getFarmIndex: handleGetFarmIndex,
  getPlatform: handleGetPlatform,
  isPackaged: handleIsPackaged,
  setWindowSize: handleSetWindowSize,

  getVersion: handleGetVersion,
  checkForUpdates: handleCheckForUpdates,
  downloadUpdate: handleDownloadUpdate,
  installUpdate: handleInstallUpdate,
  downloadAndInstallUpdate: handleDownloadAndInstallUpdate,
  listenForUpdateProgress: handleListenForUpdateProgress,
  clearOsuAccount: handleClearOsuAccount,
  getSettings: handleGetSettings,
  setSettings: handleSetSettings,
  checkValidPath: handleCheckValidPath,
  loadBeatmaps: handleLoadBeatmaps,
  getOwnedBeatmapIds: handleGetOwnedBeatmapIds,
  setSetting: handleSetSetting,

  startDownload: handleStartDownload,
  createDownload: handleCreateDownload,
  downloadSet: handleDownloadSet,
  startSelectedDownload: handleStartSelectedDownload,
  pauseDownload: handlePauseDownload,
  pauseDownloads: handlePauseDownloads,
  resumeDownload: handleResumeDownload,
  retryFailedDownload: handleRetryFailedDownload,
  setDownloadVideoMode: handleSetDownloadVideoMode,
  resumeDownloads: handleResumeDownloads,
  deleteDownload: handleDeleteDownload,
  getDownloadsStatus: handleGetDownloadsStatus,
  checkCollections: handleCheckCollections,
  importCollector: handleImportCollector,
  getCollectorCategories: handleGetCollectorCategories,
  getCollectorCategoryCollections: handleGetCollectorCategoryCollections,
  getCollectorCollectionBeatmaps: handleGetCollectorCollectionBeatmaps,
  resolveCollector: handleResolveCollector,
  getCollectorSize: handleGetCollectorSize,
  getCollectorCover: handleGetCollectorCover,
  searchSkins: handleSkinSearch,
  getSkinDetails: handleSkinDetails,
  getSkinImage: handleSkinImage,
  startSkinDownload: handleStartSkinDownload,
  downloadSkin: handleDownloadSkin,
  getSkinLibrary: handleGetSkinLibrary,
  clearSkinDownloads: handleClearSkinDownloads,
  installSkin: handleInstallSkin,
  activateSkin: handleActivateSkin,
  openSkin: handleOpenSkin,
  showSkinInFolder: handleShowSkinInFolder,
  getSkinSkinsFolder: handleSkinSkinsFolder,
  getTempData: handleGetTempData,
  resetTempPath: handleResetTempPath,
  moveTempDownloads: handleMoveAllDownloads,

  listenForDownloads: handleListenForDownloads,
  listenForErrors: handleListenForErrors,
  listenForServerDown: handleListenForServerDown
};

contextBridge.exposeInMainWorld("electron", electronBridge);

export const storeBridge = createStoreBindings("config"); // "config" = the stores name

contextBridge.exposeInMainWorld("store", {
  ...storeBridge,
});
