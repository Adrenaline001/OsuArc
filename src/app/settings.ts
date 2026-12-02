import { app } from "electron";
import settings from "electron-settings";
import fs from 'fs';
import os from 'os';
import path from "path";

export const normalizeOsuPath = (osuPath: string) => {
  const normalized = path.normalize(osuPath || "");
  return path.basename(normalized).toLowerCase() === "songs"
    ? path.dirname(normalized)
    : normalized;
};

export const checkValidPath = async (osuPath: string) => {
  const root = normalizeOsuPath(osuPath);
  try {
    const files = await fs.promises.readdir(root);
    if (files.some((file) => file.toLowerCase() === "collection.db")) return true;
    const songsPath = path.join(root, "Songs");
    const songs = await fs.promises.stat(songsPath);
    return songs.isDirectory();
  } catch(err) {
    return false;
  }
};

export const checkValidTempPath = async (candidate: string) => {
  const platform = os.platform();
  if (platform !== "win32") return true;
  if (!candidate || !path.isAbsolute(candidate)) return false;

  const songsPath = await getSongsFolder();
  // Until an osu! folder is configured there is no drive to compare against.
  if (!songsPath || !path.isAbsolute(songsPath)) return true;

  const songsRoot = path.parse(path.resolve(songsPath)).root.toLowerCase();
  const tempRoot = path.parse(path.resolve(candidate)).root.toLowerCase();
  return songsRoot === tempRoot;
};

export const getSongsFolder = async () => {
  const altPathEnabled = await settings.get("altPathEnabled") as boolean;

  if (altPathEnabled) {
    const altPath = await settings.get("altPath") as string;
    return altPath || "";
  }

  const osuPath = normalizeOsuPath(await settings.get("path") as string);
  return osuPath ? path.join(osuPath, "Songs") : "";
};

export const getDefaultTempPath = async () => {
  const altPathEnabled = await settings.get("altPathEnabled") as boolean
  if (altPathEnabled) return "";

  const osuPath = normalizeOsuPath(await settings.get("path") as string);
  // Never create a relative temp dir in the process working directory on a
  // PC that has not set its osu! folder yet.
  const base = osuPath || path.join(app.getPath("userData"), "osu-downloads");
  const tempPath = path.join(base, "osuarc-temp");

  await fs.promises.mkdir(tempPath, { recursive: true }).catch(() => undefined);
  return tempPath;
};

export const getTempPath = async () => {
  const tempPath = await settings.get("tempPath") as string
  if (tempPath && path.isAbsolute(tempPath)) return tempPath
  return getDefaultTempPath();
}

export const getDownloadPath = async () => {
  const temp = await settings.get("temp") as boolean
  if (!temp) return await getSongsFolder()
  return await getTempPath();
};

export const getMaxConcurrentDownloads = async () => {
  const configured = await settings.get("maxConcurrentDownloads") as number;
  const value = Number.isFinite(configured) ? configured : 3;
  return Math.max(1, Math.min(10, Math.floor(value)));
}
