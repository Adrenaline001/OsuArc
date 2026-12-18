import { app, BrowserWindow, ipcMain } from "electron";
import { spawn } from "child_process";
import path from "path";
import type { CacheClearScope } from "../../bridges/system";
import {
  checkForUpdates,
  downloadAndInstallUpdate,
  downloadUpdate,
  installUpdate,
} from "../updates/github";
import type { UpdateCheckResult } from "../updates/github";
import { loadClientId, loadDownloads } from "../download/settings";
import { handleImportCollector, handleCollectorCategories, handleCollectorCategoryCollections, handleCollectorCollectionBeatmaps, handleCollectorResolve, handleCollectorSize, handleCollectorCover, clearCollectorCaches, clearCollectorCoverCache } from "./collector";
import {
  handleCreateDownload,
  handleDeleteDownload,
  handleGetDownloadsStatus,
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
  handleBrowse,
  handleCheckCollections,
  handleClearOsuAccount,
  handleGetPlatform,
  handleGetSettings,
  handleGetOwnedBeatmapIds,
  handleGetTempData,
  handleOpenBeatmapFileInOsu,
  handleOpenBeatmapInOsu,
  handleRestartOsu,
  handleLoadBeatmaps,
  handleResetTempPath,
  handleSetSetting,
  handleSetSettings,
  handleSetWindowSize,
} from "./settings";
import {
  handleGetAccuracyPp,
  handleGetBeatmapDetails,
  handleGetBeatmapDetailsBySetIds,
  handleGetMissingBeatmapSetIds,
  handleGetBeatmapPp,
  handleGetBeatmapPpAll,
  handleGetMetrics,
  handleGetOsuHomeMaps,
  handleQuery,
  clearQueryCaches,
  clearQueryFilterCaches,
  clearQueryMapCaches,
  clearQueryCoverCache,
} from "./query";
import { handleSaveImage } from "./images";
import { handleGetBeatmapSetVideos } from "./video";
import { handleGetFarmIndex } from "./farmIndex";
import { handleDownloadSong, handleGetSetSongs, handleGetSongAudio, handleGetSongStatus } from "./audio";
import { clearOsuProfileCaches, handleGetBeatmapPlayRanks, handleGetOsuProfile } from "./osuProfile";
import {
  clearSkinCaches,
  handleActivateSkin,
  handleClearSkinDownloads,
  handleDownloadSkin,
  handleGetSkinLibrary,
  handleStartSkinDownload,
  handleInstallSkin,
  handleOpenSkin,
  handleShowSkinInFolder,
  handleSkinDetails,
  handleSkinImage,
  handleSkinSearch,
  handleSkinSkinsFolder,
} from "./skins";

import { OSUARC_API_BASE } from "../config";

export const serverUri = OSUARC_API_BASE;
export type E = Electron.IpcMainInvokeEvent

loadDownloads()
loadClientId()

ipcMain.on("quit", () => app.quit());
ipcMain.handle("get-version", () => app.getVersion())
ipcMain.handle("is-packaged", () => app.isPackaged)
ipcMain.handle("check-for-updates", () => checkForUpdates())
ipcMain.handle("download-update", (_event, update: UpdateCheckResult) => downloadUpdate(update))
ipcMain.handle("install-update", (_event, installerPath: string) => installUpdate(installerPath))
ipcMain.handle("download-and-install-update", (_event, update: UpdateCheckResult) => downloadAndInstallUpdate(update))
ipcMain.handle("reload-window", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    win.webContents.reloadIgnoringCache();
  }
})

ipcMain.handle("restart-app", () => {
  if (!app.isPackaged) {
    try {
      const clientDir = path.resolve(__dirname, "..", "..");
      // Spawn `npm start` detached so a fresh Electron/dev server instance
      // launches before this one exits. Use `npm` (not `npm.cmd`) so the
      // shell resolves it via PATHEXT on Windows.
      const child = spawn("npm", ["start"], {
        shell: true,
        cwd: clientDir,
        detached: true,
        stdio: "ignore",
        env: process.env,
      });
      child.unref();
      // Give the new process time to bind its window before exiting this one.
      setTimeout(() => app.exit(0), 2000);
      return { ok: true, dev: true };
    } catch (e: any) {
      return { ok: false, dev: true, message: `Dev restart failed: ${e?.message || e}. Stop the app and run npm start manually.` };
    }
  }
  app.relaunch();
  app.exit(0);
  return { ok: true };
})

ipcMain.handle("start-download", handleStartDownload)
ipcMain.handle("download-set", handleDownloadSet)
ipcMain.handle("start-selected-download", handleStartSelectedDownload)
ipcMain.handle("get-downloads-status", handleGetDownloadsStatus)
ipcMain.handle("create-download", handleCreateDownload);
ipcMain.handle("resume-download", handleResumeDownload);
ipcMain.handle("retry-failed-download", handleRetryFailedDownload);
ipcMain.handle("resume-downloads", handleResumeDownloads);
ipcMain.handle("pause-download", handlePauseDownload);
ipcMain.handle("pause-downloads", handlePauseDownloads)
ipcMain.handle("delete-download", handleDeleteDownload);
ipcMain.handle("set-download-video-mode", handleSetDownloadVideoMode);
ipcMain.handle("move-all-downloads", handleMoveAllDownloads);

ipcMain.handle("get-beatmap-set-videos", handleGetBeatmapSetVideos);
ipcMain.handle("get-farm-index", handleGetFarmIndex);
ipcMain.handle("set-setting", handleSetSetting);
ipcMain.handle("get-settings", handleGetSettings);
ipcMain.handle("clear-osu-account", handleClearOsuAccount);
ipcMain.handle("open-beatmap-in-osu", handleOpenBeatmapInOsu);
ipcMain.handle("open-beatmap-file-in-osu", handleOpenBeatmapFileInOsu);
ipcMain.handle("restart-osu", handleRestartOsu);
ipcMain.handle("set-settings", handleSetSettings);
ipcMain.handle("set-window-size", handleSetWindowSize);
ipcMain.handle("browse", handleBrowse);
ipcMain.handle("load-beatmaps", handleLoadBeatmaps);
ipcMain.handle("get-owned-beatmap-ids", handleGetOwnedBeatmapIds);
ipcMain.handle("check-collections", handleCheckCollections)
ipcMain.handle("reset-temp-path", handleResetTempPath);
ipcMain.handle("get-temp-data", handleGetTempData);
ipcMain.handle("get-platform", handleGetPlatform);

ipcMain.handle("query", handleQuery);
ipcMain.handle("get-metrics", handleGetMetrics)
ipcMain.handle("get-beatmap-details", handleGetBeatmapDetails);
ipcMain.handle("get-missing-beatmap-set-ids", handleGetMissingBeatmapSetIds);
ipcMain.handle("get-beatmap-details-by-set-ids", handleGetBeatmapDetailsBySetIds);
ipcMain.handle("get-beatmap-pp", handleGetBeatmapPp);
ipcMain.handle("get-beatmap-pp-all", handleGetBeatmapPpAll);
ipcMain.handle("get-accuracy-pp", handleGetAccuracyPp);
ipcMain.handle("save-image", handleSaveImage);
ipcMain.handle("download-song", handleDownloadSong);
ipcMain.handle("get-song-status", handleGetSongStatus);
ipcMain.handle("get-set-songs", handleGetSetSongs);
ipcMain.handle("get-song-audio", handleGetSongAudio);
ipcMain.handle("get-osu-home-maps", handleGetOsuHomeMaps);
ipcMain.handle("get-osu-profile", handleGetOsuProfile);
ipcMain.handle("get-beatmap-play-ranks", handleGetBeatmapPlayRanks);
ipcMain.handle("import-collector", handleImportCollector);
ipcMain.handle("collector-categories", handleCollectorCategories);
ipcMain.handle("collector-category-collections", handleCollectorCategoryCollections);
ipcMain.handle("collector-collection-beatmaps", handleCollectorCollectionBeatmaps);
ipcMain.handle("collector-resolve", handleCollectorResolve);
ipcMain.handle("collector-size", handleCollectorSize);
ipcMain.handle("collector-cover", handleCollectorCover);
ipcMain.handle("skin-search", handleSkinSearch);
ipcMain.handle("skin-details", handleSkinDetails);
ipcMain.handle("skin-image", handleSkinImage);
ipcMain.handle("start-skin-download", handleStartSkinDownload);
ipcMain.handle("download-skin", handleDownloadSkin);
ipcMain.handle("skin-library", handleGetSkinLibrary);
ipcMain.handle("clear-skin-downloads", handleClearSkinDownloads);
ipcMain.handle("install-skin", handleInstallSkin);
ipcMain.handle("activate-skin", handleActivateSkin);
ipcMain.handle("open-skin", handleOpenSkin);
ipcMain.handle("show-skin-in-folder", handleShowSkinInFolder);
ipcMain.handle("skin-skins-folder", handleSkinSkinsFolder);
ipcMain.handle("clear-caches", (_event, scope: CacheClearScope = "all") => {
  if (scope === "profile") {
    clearOsuProfileCaches();
  } else if (scope === "search") {
    clearQueryFilterCaches();
  } else if (scope === "maps") {
    clearQueryMapCaches();
  } else if (scope === "images") {
    clearQueryCoverCache();
    clearCollectorCoverCache();
    clearSkinCaches();
  } else {
    clearQueryCaches();
    clearCollectorCaches();
    clearSkinCaches();
    clearOsuProfileCaches();
  }
  return { ok: true };
});



