import { app } from "electron";
import settings from "electron-settings";
import fs from 'fs';
import os from 'os';
import path from "path";

export const normalizeOsuPath = (osuPath: string) => {
  // path.normalize("") returns "." (the process working directory), which made
  // a missing osu! folder look configured. Never return a relative path here.
  const cleaned = String(osuPath || "").trim().replace(/^["']|["']$/g, "");
  if (!cleaned) return "";
  const normalized = path.normalize(cleaned);
  return path.basename(normalized).toLowerCase() === "songs"
    ? path.dirname(normalized)
    : normalized;
};

const isFile = async (target: string) => {
  try {
    return (await fs.promises.stat(target)).isFile();
  } catch {
    return false;
  }
};

const isDirectory = async (target: string) => {
  try {
    return (await fs.promises.stat(target)).isDirectory();
  } catch {
    return false;
  }
};

/** True when this exact folder holds an osu! install (exe, collection.db, or Songs). */
export const isOsuInstallFolder = async (root: string) => {
  if (!root || !path.isAbsolute(root)) return false;
  const [exe, collection, songs] = await Promise.all([
    isFile(path.join(root, "osu!.exe")),
    isFile(path.join(root, "collection.db")),
    isDirectory(path.join(root, "Songs")),
  ]);
  return exe || collection || songs;
};

const standardOsuDataFolders = () => {
  const folders: string[] = [];
  if (process.env.LOCALAPPDATA) folders.push(path.join(process.env.LOCALAPPDATA, "osu!"));
  return folders;
};

const hasOsuData = async (root: string) => {
  if (!root || !path.isAbsolute(root)) return false;
  const [collection, songs] = await Promise.all([
    isFile(path.join(root, "collection.db")),
    isDirectory(path.join(root, "Songs")),
  ]);
  return collection || songs;
};

/**
 * Returns the folder OsuArc should use for a candidate root: the folder itself
 * when it has Songs/collection.db, otherwise the standard osu! data folder for
 * Steam installs that keep osu!.exe elsewhere. "" when it is not an install.
 */
const preferOsuDataFolder = async (root: string) => {
  if (await hasOsuData(root)) return root;

  if (await isFile(path.join(root, "osu!.exe"))) {
    for (const dataFolder of standardOsuDataFolders()) {
      if (await hasOsuData(dataFolder)) return dataFolder;
    }
    return root;
  }

  return "";
};

/**
 * Turns whatever folder the user picked into a usable osu! root. Accepts the
 * osu! folder itself, its Songs folder, a parent folder that contains the osu!
 * folder, or a Steam install whose Songs live in the standard osu! data folder.
 */
export const resolveOsuPath = async (selectedPath: string) => {
  const root = normalizeOsuPath(selectedPath);
  if (!root || !path.isAbsolute(root)) return "";

  const direct = await preferOsuDataFolder(root);
  if (direct) return direct;

  // Some users pick the folder above osu! (for example D:\Games instead of
  // D:\Games\osu!). Look one level down before rejecting the selection.
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const preferred = dirs.find((name) => name.toLowerCase() === "osu!");
    const ordered = preferred ? [preferred, ...dirs.filter((name) => name !== preferred)] : dirs;
    for (const name of ordered.slice(0, 50)) {
      const resolved = await preferOsuDataFolder(path.join(root, name));
      if (resolved) return resolved;
    }
  } catch {
    // The selection is not a readable folder.
  }

  return "";
};

export const checkValidPath = async (osuPath: string) => {
  return Boolean(await resolveOsuPath(osuPath));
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
