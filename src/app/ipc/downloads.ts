import { beatmapIds } from '../beatmaps';
import { createDownload, deleteDownload, getDownload, getDownloadsStatus, resumeDownload, resumeDownloads, retryFailedDownload, pauseDownloads, pauseDownload as pause, convertStatus } from './../download/downloads';
import { E, serverUri } from './main';
import { currentQueryResult, currentDownloadDetails } from './query';
import { v4 as uuid } from 'uuid'
import axios from 'axios';
import { DownloadStartV2 } from '../../models/api-v2';
import { VideoMode, normalizeVideoMode, normalizeVideoModeMap } from '../../models/api';
import { clientId } from '../download/settings';
import { getSongsFolder, getTempPath } from '../settings';
import fs from 'fs';
import path from 'path';
import { addCollection } from '../collection/collection';

export const handleStartDownload = async (event: E, force: boolean, collectionName: string, videoMode: VideoMode = "with") => {
  const { totalSize, totalSizeForce } = currentDownloadDetails;
  const size = force ? totalSizeForce : totalSize;

  const id = currentQueryResult.Id
  const ids = currentQueryResult.SetIds.filter(setId => {
    if (force) return true;
    return !beatmapIds.has(setId);
  })

  await axios.post(`${serverUri}/v2/metrics/download/start`, {
    Client: clientId,
    Id: id,
    SizeRemoved: totalSizeForce - size,
  } as DownloadStartV2)

  if (collectionName) await addCollection(currentQueryResult.Hashes, collectionName);
  const download = createDownload(id, ids, size, force, collectionName, normalizeVideoMode(videoMode));
  download.resume()
};

export const handleCreateDownload = async (
  event: E,
  ids: number[],
  size: number,
  force: boolean,
  hashes: string[],
  collectionName: string,
  videoMode: VideoMode = "with",
  videoModeBySet: Record<string, VideoMode> = {},
) => {
  if (collectionName) await addCollection(hashes, collectionName);
  const id = uuid();
  const download = createDownload(
    id,
    ids,
    size,
    force,
    collectionName,
    normalizeVideoMode(videoMode),
    normalizeVideoModeMap(videoModeBySet),
  );
  download.resume()
}

/** Start a download for one set by ID. Works from Farm Finder too, without a Map Search query. */
export const handleDownloadSet = (event: E, setId: number, videoMode: VideoMode = "with") => {
  if (!Number.isFinite(setId) || setId <= 0) return;
  const sizeMap = currentQueryResult?.SizeMap as unknown as Record<string, number> | undefined;
  const size = Number(sizeMap?.[String(setId)] || 0);
  const id = uuid();
  const download = createDownload(id, [setId], size, false, "", normalizeVideoMode(videoMode));
  download.resume();
};

/** Start one download containing only the beatmap sets the user ticked on the cards. */
export const handleStartSelectedDownload = async (
  event: E,
  setIds: number[],
  force: boolean,
  videoMode: VideoMode = "with",
  videoModeBySet: Record<string, VideoMode> = {},
) => {
  if (!currentQueryResult || !Array.isArray(setIds) || !setIds.length) return;
  const available = new Set<number>(currentQueryResult.SetIds);
  const sizeMap = currentQueryResult.SizeMap as unknown as Record<string, number> | undefined;
  const selected = Array.from(new Set(setIds.filter((id) => Number.isFinite(id) && id > 0 && available.has(id))));
  const ids = force ? selected : selected.filter((id) => !beatmapIds.has(id));
  if (!ids.length) return;

  const size = ids.reduce((sum, id) => sum + Number(sizeMap?.[String(id)] || 0), 0);
  const id = uuid();
  const download = createDownload(
    id,
    ids,
    size,
    force,
    "",
    normalizeVideoMode(videoMode),
    normalizeVideoModeMap(videoModeBySet),
  );
  download.resume();
};

export const handleGetDownloadsStatus = () => {
  return getDownloadsStatus().map(convertStatus);
};

export const handleSetDownloadVideoMode = (event: E, downloadId: string, mode: VideoMode, setIds?: number[]) => {
  const download = getDownload(downloadId);
  if (!download) return false;
  download.setVideoMode(mode, setIds);
  return true;
};

export const handleResumeDownload = (event: E, downloadId: string) => resumeDownload(downloadId);
export const handleRetryFailedDownload = (event: E, downloadId: string) => retryFailedDownload(downloadId);
export const handleResumeDownloads = resumeDownloads;
export const handlePauseDownload = (event: E, downloadId: string) => pause(downloadId);
export const handlePauseDownloads = pauseDownloads;
export const handleDeleteDownload = (event: E, downloadId: string) => deleteDownload(downloadId);

export const handleMoveAllDownloads = async () => {
  const tempPath = await getTempPath();
  if (!tempPath) return;
  const mode = await (await import("../settings")).getOsuClientMode();
  await fs.promises.mkdir(tempPath, { recursive: true }).catch(() => undefined);
  const files = await fs.promises.readdir(tempPath).catch(() => [] as string[]);

  if (mode === "lazer") {
    const { shell } = await import("electron");
    const { spawn } = await import("child_process");
    const lazerExeCandidates = [
      path.join(process.env.LOCALAPPDATA || "", "osulazer", "current", "osu!.exe"),
      path.join(process.env.LOCALAPPDATA || "", "osulazer", "osu!.exe"),
    ].filter(Boolean);
    const lazerExe = lazerExeCandidates.find((p) => fs.existsSync(p));
    for (const file of files) {
      if (!file.toLowerCase().endsWith(".osz")) continue;
      const oszPath = path.join(tempPath, file);
      try {
        if (lazerExe) {
          const child = spawn(lazerExe, [oszPath], { detached: true, stdio: "ignore", windowsHide: true });
          child.on("error", () => undefined); child.unref();
        } else {
          await shell.openPath(oszPath);
        }
      } catch {}
    }
    return;
  }

  const songsPath = await getSongsFolder();
  if (!songsPath) return;
  await fs.promises.mkdir(songsPath, { recursive: true });
  await Promise.all(files.map(async file => {
    if (!file.toLowerCase().endsWith(".osz")) return;
    const oldPath = path.join(tempPath, file);
    const newPath = path.join(songsPath, file);
    try {
      await fs.promises.rename(oldPath, newPath);
    } catch (error: any) {
      if (error?.code !== "EXDEV") throw error;
      await fs.promises.copyFile(oldPath, newPath);
      await fs.promises.unlink(oldPath);
    }
  }));
};
