import axios from "axios";
import { app, BrowserWindow, shell } from "electron";
import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";

// This is the public repository that holds the installer releases.
// The updater only reads public GitHub Releases data; no token is stored in the app.
export const UPDATE_OWNER = "Adrenaline001";
export const UPDATE_REPO = "osuarc";

const releasesUrl = `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
const requestHeaders = {
  Accept: "application/vnd.github+json",
  "User-Agent": "osuarc-updater",
  "X-GitHub-Api-Version": "2022-11-28",
};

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

const emitProgress = (progress: UpdateProgress) => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win && !win.isDestroyed()) win.webContents.send("update-progress", progress);
};

const versionParts = (value: string) => value
  .trim()
  .replace(/^v/i, "")
  .split(/[.\-+]/)
  .slice(0, 3)
  .map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });

export const compareVersions = (left: string, right: string) => {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return 1;
    if (a[i] < b[i]) return -1;
  }
  return 0;
};

const pickInstallerAsset = (assets: any[]): UpdateAsset | undefined => {
  const installers = assets
    .filter((asset) => asset && typeof asset.name === "string" && /\.exe$/i.test(asset.name) && typeof asset.browser_download_url === "string")
    .map((asset) => ({
      name: String(asset.name),
      url: String(asset.browser_download_url),
      size: Number(asset.size) || 0,
      digest: typeof asset.digest === "string" ? asset.digest : undefined,
    }));

  return installers.find((asset) => /setup|installer|windows/i.test(asset.name)) || installers[0];
};

const errorMessage = (error: any, status?: number) => {
  if (status === 404) return "No update release has been published yet.";
  if (status === 403) return "GitHub is rate limiting update checks. Try again in a few minutes.";
  const message = typeof error?.response?.data?.message === "string"
    ? error.response.data.message
    : typeof error?.message === "string"
      ? error.message
      : "Could not check for updates.";
  return message;
};

export const checkForUpdates = async (): Promise<UpdateCheckResult> => {
  const currentVersion = app.getVersion();
  try {
    emitProgress({ phase: "checking", percent: 0, received: 0, total: 0, message: "Checking GitHub Releasesâ€¦" });
    const response = await axios.get(releasesUrl, { headers: requestHeaders, timeout: 15000 });
    const release = response.data || {};
    const latestVersion = typeof release.tag_name === "string" ? release.tag_name : currentVersion;
    const asset = pickInstallerAsset(Array.isArray(release.assets) ? release.assets : []);
    const isNewer = compareVersions(latestVersion, currentVersion) > 0;

    const result: UpdateCheckResult = {
      ok: true,
      currentVersion,
      latestVersion,
      updateAvailable: Boolean(asset && isNewer),
      asset,
      releaseName: typeof release.name === "string" && release.name.trim() ? release.name : latestVersion,
      releaseNotes: typeof release.body === "string" ? release.body.slice(0, 4000) : "",
      publishedAt: typeof release.published_at === "string" ? release.published_at : undefined,
      releaseUrl: typeof release.html_url === "string" ? release.html_url : undefined,
      message: !asset
        ? "The latest release does not contain a Windows .exe installer yet."
        : !isNewer
          ? "You are already on the latest version."
          : `Version ${latestVersion} is ready to install.`,
    };
    emitProgress({
      phase: result.updateAvailable ? "done" : "error",
      percent: result.updateAvailable ? 100 : 0,
      received: 0,
      total: asset?.size || 0,
      message: result.message,
    });
    return result;
  } catch (error: any) {
    const status = typeof error?.response?.status === "number" ? error.response.status : undefined;
    const message = errorMessage(error, status);
    emitProgress({ phase: "error", percent: 0, received: 0, total: 0, message });
    return {
      ok: false,
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      message,
    };
  }
};

const safeFileName = (value: string) => path.basename(value).replace(/[^a-z0-9._-]/gi, "_");

export const downloadUpdate = async (update: UpdateCheckResult): Promise<UpdateDownloadResult> => {
  if (!update?.asset?.url || !update?.asset?.name) {
    return { ok: false, message: "This update does not have a Windows installer." };
  }

  const updateDir = path.join(app.getPath("userData"), "updates");
  const finalPath = path.join(updateDir, safeFileName(update.asset.name));
  const partPath = `${finalPath}.part`;

  try {
    await fs.promises.mkdir(updateDir, { recursive: true });
    await fs.promises.rm(finalPath, { force: true }).catch(() => undefined);
    await fs.promises.rm(partPath, { force: true }).catch(() => undefined);

    emitProgress({ phase: "download", percent: 0, received: 0, total: update.asset.size || 0, message: "Downloading installerâ€¦" });
    const response = await axios.get(update.asset.url, {
      headers: requestHeaders,
      responseType: "stream",
      timeout: 0,
      maxContentLength: Number.POSITIVE_INFINITY,
      maxBodyLength: Number.POSITIVE_INFINITY,
    });

    const stream: NodeJS.ReadableStream = response.data;
    const total = Number(response.headers["content-length"]) || update.asset.size || 0;
    const hash = crypto.createHash("sha256");
    let received = 0;
    let lastEmit = 0;

    await new Promise<void>((resolve, reject) => {
      const writer = fs.createWriteStream(partPath);
      let settled = false;

      const fail = (error: any) => {
        if (settled) return;
        settled = true;
        (stream as any).destroy?.();
        writer.destroy();
        fs.promises.rm(partPath, { force: true }).catch(() => undefined);
        reject(error instanceof Error ? error : new Error(String(error?.message || error || "Download failed.")));
      };

      stream.on("data", (chunk: Buffer | string) => {
        const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        received += buffer.length;
        hash.update(buffer);
        const now = Date.now();
        if (now - lastEmit >= 120) {
          lastEmit = now;
          emitProgress({
            phase: "download",
            percent: total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0,
            received,
            total,
            message: "Downloading installerâ€¦",
          });
        }
        if (!writer.write(buffer)) stream.pause?.();
      });
      stream.on("error", fail);
      writer.on("drain", () => stream.resume?.());
      writer.on("error", fail);
      writer.on("finish", () => {
        if (settled) return;
        settled = true;
        resolve();
      });
      stream.on("end", () => writer.end());
      stream.resume?.();
    });

    const expectedDigest = update.asset.digest?.toLowerCase();
    if (expectedDigest && /^sha256:[a-f0-9]{64}$/.test(expectedDigest)) {
      const actualDigest = `sha256:${hash.digest("hex")}`;
      emitProgress({ phase: "verifying", percent: 99, received, total, message: "Verifying installerâ€¦" });
      if (actualDigest !== expectedDigest) {
        await fs.promises.rm(partPath, { force: true });
        return { ok: false, message: "The downloaded installer failed its checksum check." };
      }
    }

    await fs.promises.rename(partPath, finalPath);
    emitProgress({ phase: "done", percent: 100, received, total, message: "Installer downloaded." });
    return { ok: true, path: finalPath };
  } catch (error: any) {
    emitProgress({
      phase: "error",
      percent: 0,
      received: 0,
      total: update.asset.size || 0,
      message: error?.message || "Could not download the installer.",
    });
    return { ok: false, message: error?.message || "Could not download the installer." };
  }
};

export const installUpdate = async (installerPath: string): Promise<UpdateInstallResult> => {
  if (!installerPath || !fs.existsSync(installerPath)) {
    return { ok: false, launched: false, message: "The downloaded installer could not be found." };
  }

  try {
    emitProgress({ phase: "installing", percent: 100, received: 0, total: 0, message: "Starting installer..." });
    // Prefer shell.openPath so Windows shows the installer UI/UAC normally.
    const openError = await shell.openPath(installerPath);
    if (!openError) {
      if (app.isPackaged) setTimeout(() => app.exit(0), 1200);
      return { ok: true, launched: true, message: "Installer started. Follow the setup window to finish the update." };
    }

    const child = spawn(installerPath, [], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => reject(error);
      child.once("error", onError);
      setImmediate(() => {
        child.removeListener("error", onError);
        resolve();
      });
    });
    child.unref();
    if (app.isPackaged) setTimeout(() => app.exit(0), 1200);
    return { ok: true, launched: true, message: "Installer started. Follow the setup window to finish the update." };
  } catch (error: any) {
    emitProgress({ phase: "error", percent: 0, received: 0, total: 0, message: error?.message || "Could not start the installer." });
    return { ok: false, launched: false, message: error?.message || "Could not start the installer." };
  }
};
export const downloadAndInstallUpdate = async (update: UpdateCheckResult): Promise<UpdateInstallResult> => {
  const downloaded = await downloadUpdate(update);
  if (!downloaded.ok || !downloaded.path) {
    return { ok: false, launched: false, message: downloaded.message || "Could not download the installer." };
  }
  return installUpdate(downloaded.path);
};

