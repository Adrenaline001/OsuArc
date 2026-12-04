import { app } from "electron";
import settings from "electron-settings";
import fs from 'fs';
import os from 'os';
import path from "path";

export type OsuClientMode = "stable" | "lazer";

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

export const normalizeOsuClientMode = (value: unknown): OsuClientMode =>
  value === "lazer" ? "lazer" : "stable";

export const getOsuClientMode = async (): Promise<OsuClientMode> =>
  normalizeOsuClientMode(await settings.get("osuClientMode"));

export const setOsuClientMode = async (mode: OsuClientMode) => {
  await settings.set("osuClientMode", normalizeOsuClientMode(mode));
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

/** True when this exact folder holds an osu!stable install (exe, collection.db, or Songs). */
export const isStableOsuInstallFolder = async (root: string) => {
  if (!root || !path.isAbsolute(root)) return false;
  const [exe, collection, songs] = await Promise.all([
    isFile(path.join(root, "osu!.exe")),
    isFile(path.join(root, "collection.db")),
    isDirectory(path.join(root, "Songs")),
  ]);
  return exe || collection || songs;
};

/** True when this exact folder holds an osu!lazer data/install. */
export const isLazerOsuInstallFolder = async (root: string) => {
  if (!root || !path.isAbsolute(root)) return false;
  const [realm, files, rulesets] = await Promise.all([
    isFile(path.join(root, "client.realm")),
    isDirectory(path.join(root, "files")),
    isDirectory(path.join(root, "rulesets")),
  ]);
  return realm || (files && rulesets);
};

/** True when this exact folder holds either osu! client. */
export const isOsuInstallFolder = async (root: string) => {
  const [stable, lazer] = await Promise.all([
    isStableOsuInstallFolder(root),
    isLazerOsuInstallFolder(root),
  ]);
  return stable || lazer;
};

const standardOsuDataFolders = () => {
  const folders: string[] = [];
  if (process.env.LOCALAPPDATA) folders.push(path.join(process.env.LOCALAPPDATA, "osu!"));
  return folders;
};

const hasStableOsuData = async (root: string) => {
  if (!root || !path.isAbsolute(root)) return false;
  const [collection, songs] = await Promise.all([
    isFile(path.join(root, "collection.db")),
    isDirectory(path.join(root, "Songs")),
  ]);
  return collection || songs;
};

const preferStableOsuDataFolder = async (root: string) => {
  if (await hasStableOsuData(root)) return root;

  if (await isFile(path.join(root, "osu!.exe"))) {
    for (const dataFolder of standardOsuDataFolders()) {
      if (await hasStableOsuData(dataFolder)) return dataFolder;
    }
    return root;
  }

  return "";
};

export const resolveStableOsuPath = async (selectedPath: string) => {
  const root = normalizeOsuPath(selectedPath);
  if (!root || !path.isAbsolute(root)) return "";

  const direct = await preferStableOsuDataFolder(root);
  if (direct) return direct;

  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const preferred = dirs.find((name) => name.toLowerCase() === "osu!");
    const ordered = preferred ? [preferred, ...dirs.filter((name) => name !== preferred)] : dirs;
    for (const name of ordered.slice(0, 50)) {
      const resolved = await preferStableOsuDataFolder(path.join(root, name));
      if (resolved) return resolved;
    }
  } catch {
    // The selection is not a readable folder.
  }

  return "";
};

export const resolveLazerOsuPath = async (selectedPath: string) => {
  const root = normalizeOsuPath(selectedPath);
  if (!root || !path.isAbsolute(root)) return "";
  if (await isLazerOsuInstallFolder(root)) return root;

  // Common case: user picks %LOCALAPPDATA%\osulazer (contains current/ + osu!.exe),
  // while actual data lives in %APPDATA%\osu.
  const dataDir = process.env.APPDATA ? path.join(process.env.APPDATA, "osu") : "";
  if (dataDir && await isLazerOsuInstallFolder(dataDir)) return dataDir;

  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    for (const name of dirs.slice(0, 50)) {
      const candidate = path.join(root, name);
      if (await isLazerOsuInstallFolder(candidate)) return candidate;
    }
  } catch {
    // ignore
  }

  return "";
};

export const detectOsuClientMode = async (candidate: string): Promise<OsuClientMode | ""> => {
  const root = normalizeOsuPath(candidate);
  if (!root) return "";
  const [stable, lazer] = await Promise.all([
    resolveStableOsuPath(root).then(Boolean),
    isLazerOsuInstallFolder(root),
  ]);
  if (stable) return "stable";
  if (lazer) return "lazer";
  return "";
};

/**
 * Turns whatever folder the user picked into a usable osu! root. Accepts
 * osu!stable and osu!lazer folders.
 */
export const resolveOsuPath = async (selectedPath: string) => {
  const stable = await resolveStableOsuPath(selectedPath);
  if (stable) return stable;
  return resolveLazerOsuPath(selectedPath);
};

export const checkValidPath = async (osuPath: string) => {
  return Boolean(await resolveOsuPath(osuPath));
};

export const getStableOsuPath = async () => {
  const explicit = normalizeOsuPath(await settings.get("stablePath") as string || "");
  if (explicit) {
    const resolved = await resolveStableOsuPath(explicit);
    if (resolved) return resolved;
  }
  const legacy = normalizeOsuPath(await settings.get("path") as string || "");
  const resolvedLegacy = await resolveStableOsuPath(legacy);
  return resolvedLegacy || "";
};

export const getLazerOsuPath = async () => {
  const explicit = normalizeOsuPath(await settings.get("lazerPath") as string || "");
  if (explicit) {
    const resolved = await resolveLazerOsuPath(explicit);
    if (resolved) return resolved;
  }
  const legacy = normalizeOsuPath(await settings.get("path") as string || "");
  return await resolveLazerOsuPath(legacy);
};

export const getActiveOsuPath = async () => {
  const mode = await getOsuClientMode();
  return mode === "lazer" ? await getLazerOsuPath() : await getStableOsuPath();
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

  const mode = await getOsuClientMode();
  if (mode === "lazer") {
    // Lazer doesn't use stable Songs as install target; return data dir for reference.
    return await getLazerOsuPath();
  }
  const osuPath = await getStableOsuPath();
  return osuPath ? path.join(osuPath, "Songs") : "";
};

export const getDefaultTempPath = async () => {
  const altPathEnabled = await settings.get("altPathEnabled") as boolean
  if (altPathEnabled) return "";

  const osuPath = await getActiveOsuPath();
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
  const mode = await getOsuClientMode();
  if (mode === "lazer") return await getTempPath();
  const temp = await settings.get("temp") as boolean
  if (!temp) return await getSongsFolder()
  return await getTempPath();
};

export const getMaxConcurrentDownloads = async () => {
  const configured = await settings.get("maxConcurrentDownloads") as number;
  const value = Number.isFinite(configured) ? configured : 3;
  return Math.max(1, Math.min(10, Math.floor(value)));
}
