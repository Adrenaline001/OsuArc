import axios from "axios";
const SKINS_BASE = "https://skins.osuck.net";
import { shell } from "electron";
import fs from "fs";
import type { Dirent } from "fs";
import path from "path";
import zlib from "zlib";
import settings from "electron-settings";
import megajs from "megajs";
import { normalizeOsuPath } from "../settings";

// Electron's main process does not always expose fetch(), which MEGA's SDK requires.
if (typeof (globalThis as { fetch?: typeof fetch }).fetch !== "function") {
  const fetchModule = require("node-fetch") as { default?: typeof fetch };
  (globalThis as { fetch?: typeof fetch }).fetch = (fetchModule.default || fetchModule) as typeof fetch;
}

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

export type SkinMode = 0 | 1 | 2 | 3;
export type SkinImageSize = "xs" | "md" | "lg" | "full";
export type DownloadHost = 0 | 1 | 2;

export interface SkinScreenshot {
  checksum: string;
  category_id: number;
  index: number;
  title: string;
}

export interface SkinCreator {
  id: number | string;
  name: string;
  url?: string;
  avatar_url?: string;
  roles?: number[];
}

export interface SkinStats {
  likes?: number;
  dislikes?: number;
  views?: number;
  downloads?: number;
  size?: string;
}

export interface SkinFile {
  checksum: string;
  name: string;
  modes?: SkinMode[];
  mania_keys?: number[];
  stats?: { google?: number; mediafire?: number; mega?: number };
  size?: { osk?: number; lite?: number; ultra_lite?: number; extras?: number };
  google?: boolean[];
  mediafire?: boolean[];
  mega?: boolean[];
}

export interface SkinSearchItem {
  _id?: string;
  id: number;
  name: string;
  version?: string;
  description?: string;
  stats?: SkinStats;
  screenshots?: SkinScreenshot[];
  creators?: SkinCreator[];
  modes?: SkinMode[];
  metadata_modes?: SkinMode[];
  mania_keys?: number[];
  metadata_mania_keys?: number[];
  ratios?: number[];
  metadata_ratios?: number[];
  created_at?: string;
  released_at?: string;
  updated_at?: string;
  keywords?: string[];
}

export interface SkinDetail extends SkinSearchItem {
  files?: SkinFile[];
  versions?: Array<{ id: number; name: string; version: string; released_at?: string }>;
  resources?: Array<{ name: string; url: string }>;
  links?: { forum?: string; reddit?: string; twitter?: string; original?: string };
  contests?: Array<{ id: number; name: string; title?: string; place?: number }>;
  videos?: Array<{ id: string }>;
  metadata_files?: number[];
}

export interface DownloadSkinResult {
  ok: boolean;
  path?: string;
  filename?: string;
  host?: string;
  message?: string;
}

export interface SkinDownloadRequest {
  id: number;
  name: string;
  version?: string;
  checksum: string;
  fileName: string;
  google?: boolean[];
  mega?: boolean[];
  mediafire?: boolean[];
}

export interface SkinDownloadStartResult {
  ok: boolean;
  path?: string;
  filename?: string;
  message?: string;
}

export interface SkinDownloadRecord {
  id: number;
  name: string;
  version?: string;
  checksum: string;
  filename: string;
  path: string;
  host: string;
  variant: number;
  downloadedAt: string;
  status?: "downloading" | "done";
}

export interface SkinLibraryRecord extends SkinDownloadRecord {
  installed: boolean;
}

export interface OwnedSkinVariant {
  id: number;
  checksum: string;
  variant: number;
  folderName?: string;
  markedAt?: string;
}

export interface SkinLibrary {
  records: SkinLibraryRecord[];
  ownedIds: number[];
  ownedNames: string[];
  ownedVariantKeys: string[];
  installedCount: number;
  activeSkinName: string;
}

export interface OpenSkinResult {
  ok: boolean;
  message?: string;
}

export interface InstallSkinResult {
  ok: boolean;
  installedName?: string;
  message?: string;
}

export interface ActivateSkinResult {
  ok: boolean;
  message?: string;
}

export interface ClearSkinDownloadsResult {
  ok: boolean;
}

export interface SkinSearchCursor {
  lacus: string;
  fuga: string;
}

export interface SkinSearchResponse {
  items: SkinSearchItem[];
  total: number;
}

const imageCache = new Map<string, string | null>();

const apiHeaders = (location: string) => ({
  Accept: "application/json",
  "Content-Type": "application/json",
  "X-Request-Params": "",
  "X-Request-Location": encodeURI(location),
  Origin: SKINS_BASE,
  Referer: `${SKINS_BASE}${location}`,
  "User-Agent": USER_AGENT,
});

const postDetails = async <T>(location: string): Promise<T> => {
  const response = await axios.post<T>(`${SKINS_BASE}/api/details`, null, {
    headers: apiHeaders(location),
    timeout: 30000,
  });
  return response.data;
};

const cookieValue = (value?: string) => String(value || "").replace(/[;\r\n]/g, "");

// skins.osuck.net paginates through cookies, not query parameters.
const searchHeaders = (location: string, sort: string | undefined, cursor?: SkinSearchCursor) => ({
  ...apiHeaders(location),
  Cookie: [
    `lacus=${cookieValue(cursor?.lacus)}`,
    `fuga=${cookieValue(cursor?.fuga)}`,
    `sit2=${sort === "newest" ? 5 : 0}`,
    "modi2=1",
  ].join("; "),
});

export const handleSkinSearch = async (
  _event: Electron.IpcMainInvokeEvent,
  query: string,
  sort?: string,
  cursor?: SkinSearchCursor,
): Promise<SkinSearchResponse> => {
  const cleanQuery = String(query || "").trim();
  const params = new URLSearchParams();
  if (cleanQuery) params.set("query", cleanQuery);
  const search = params.toString();
  const location = `/search${search ? `?${search}` : ""}`;
  const response = await axios.post<SkinSearchItem[] | { error?: string }>(`${SKINS_BASE}/api/details`, null, {
    headers: searchHeaders(location, sort, cursor),
    timeout: 30000,
    validateStatus: () => true,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`skins.osuck.net returned HTTP ${response.status}.`);
  }
  const data = response.data;
  if (!Array.isArray(data)) {
    const message = (data as { error?: string })?.error;
    throw new Error(message || "skins.osuck.net returned an unexpected response.");
  }
  const totalHeader = Number(response.headers["x-request-total"]);
  const items = data.filter((skin) => Number.isFinite(Number(skin?.id)) && !!skin?.name);
  return { items, total: Number.isFinite(totalHeader) ? totalHeader : items.length };
};

export const handleSkinDetails = async (_event: Electron.IpcMainInvokeEvent, id: number): Promise<SkinDetail> => {
  const skinId = Number(id);
  if (!Number.isFinite(skinId) || skinId <= 0) throw new Error("Invalid skin ID.");
  const data = await postDetails<SkinDetail | { error?: string }>(`/skins/${skinId}`);
  if (!data || Array.isArray(data) || !(data as SkinDetail).id) {
    const message = (data as { error?: string })?.error;
    throw new Error(message || "This skin could not be found.");
  }
  return data as SkinDetail;
};

const imageCandidates = (checksum: string, size: SkinImageSize) => {
  const base = `${SKINS_BASE}/images/screenshots/${checksum}`;
  switch (size) {
    case "xs":
      return [`${base}_xs.webp`, `${base}.webp`, `${base}_md.webp`];
    case "md":
      return [`${base}_md.webp`, `${base}_xs.webp`, `${base}.webp`];
    case "lg":
      return [`${base}_lg.webp`, `${base}.webp`, `${base}_xs.webp`];
    default:
      return [`${base}.webp`, `${base}_lg.webp`, `${base}_xs.webp`];
  }
};

export const handleSkinImage = async (_event: Electron.IpcMainInvokeEvent, checksum: string, size: SkinImageSize = "xs"): Promise<string | null> => {
  const cleanChecksum = String(checksum || "").replace(/[^a-f0-9]/gi, "");
  if (cleanChecksum.length !== 32) return null;
  const key = `${cleanChecksum}:${size}`;
  if (imageCache.has(key)) return imageCache.get(key) || null;

  for (const url of imageCandidates(cleanChecksum, size)) {
    try {
      const response = await axios.get<ArrayBuffer>(url, {
        responseType: "arraybuffer",
        timeout: 20000,
        headers: { "User-Agent": USER_AGENT, Referer: `${SKINS_BASE}/` },
        validateStatus: () => true,
      });
      const contentType = String(response.headers["content-type"] || "");
      if (response.status === 200 && contentType.startsWith("image/")) {
        const buffer = Buffer.from(response.data);
        if (buffer.length) {
          const dataUrl = `data:${contentType};base64,${buffer.toString("base64")}`;
          imageCache.set(key, dataUrl);
          return dataUrl;
        }
      }
    } catch {
      // Try the next available image size.
    }
  }

  imageCache.set(key, null);
  return null;
};

const navigationHeaders = (skinId: number) => ({
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  Referer: `${SKINS_BASE}/skins/${skinId}?tab=downloads`,
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1",
  "User-Agent": USER_AGENT,
  "X-Request-Location": `/skins/${skinId}?tab=downloads`,
});

const isZipBuffer = (buffer: Buffer) => buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);

const getBuffer = async (url: string, skinId: number, redirectCount = 6): Promise<Buffer> => {
  const response = await axios.get<ArrayBuffer>(url, {
    headers: { ...navigationHeaders(skinId) },
    responseType: "arraybuffer",
    timeout: 90000,
    maxRedirects: redirectCount,
    validateStatus: () => true,
  });

  if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.location) {
    return getBuffer(new URL(response.headers.location, url).toString(), skinId, redirectCount - 1);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Download host returned HTTP ${response.status}.`);
  }
  return Buffer.from(response.data);
};

const downloadFromGoogle = async (redirectUrl: string, skinId: number): Promise<Buffer> => {
  const match = redirectUrl.match(/(?:\/file\/d\/|[?&]id=)([\w-]+)/);
  if (!match) throw new Error("Could not read the Google Drive file ID.");
  const fileId = match[1];
  const buffer = await getBuffer(`https://drive.google.com/uc?export=download&id=${fileId}`, skinId, 8);
  if (isZipBuffer(buffer)) return buffer;

  const html = buffer.toString("utf8");
  const confirm = html.match(/confirm=([^&"'<>]+)/)?.[1] || html.match(/name=["']confirm["']\s+value=["']([^"']+)["']/)?.[1];
  if (!confirm) throw new Error("Google Drive did not provide the .osk file.");
  const confirmed = await getBuffer(`https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=${encodeURIComponent(confirm)}`, skinId, 8);
  if (!isZipBuffer(confirmed)) throw new Error("Google Drive did not provide the .osk file.");
  return confirmed;
};

const downloadFromMediafire = async (redirectUrl: string, skinId: number): Promise<Buffer> => {
  const pageBuffer = await getBuffer(redirectUrl, skinId, 8);
  const html = pageBuffer.toString("utf8");
  const matches = [
    ...(html.match(/https:\/\/download\d*\.mediafire\.com\/[^"'<>\\ ]+/gi) || []),
    ...(html.match(/https:\/\/[^"'<>\\ ]+\.osk(?:\?[^"'<>\\ ]*)?/gi) || []),
  ].map((value) => value.replace(/&amp;/g, "&").replace(/\\$/, ""));
  const directUrl = matches.find((url) => /\.osk(?:\?|$)/i.test(url)) || matches[0];
  if (!directUrl) throw new Error("Could not find the MediaFire download link.");
  const buffer = await getBuffer(directUrl, skinId, 8);
  if (!isZipBuffer(buffer)) throw new Error("MediaFire did not provide the .osk file.");
  return buffer;
};

const downloadFromMega = async (redirectUrl: string): Promise<Buffer> => {
  const megaFile = megajs.File.fromURL(redirectUrl);
  await megaFile.loadAttributes();
  const size = Number(megaFile.size || 0);
  if (!size) throw new Error("The MEGA file is empty.");

  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = megaFile.download({ start: 0, end: size - 1 });
    stream.on("data", (chunk: Buffer | string) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks)));
  });
};

const hostLabel: Record<DownloadHost, string> = { 0: "Google Drive", 1: "MEGA", 2: "MediaFire" };

const resolveDownload = async (detail: SkinDetail, file: SkinFile, variant: number, preferredHost: DownloadHost | -1): Promise<{ buffer: Buffer; host: DownloadHost }> => {
  const flags: Record<DownloadHost, boolean | undefined> = {
    0: Boolean(file.google?.[variant]),
    1: Boolean(file.mega?.[variant]),
    2: Boolean(file.mediafire?.[variant]),
  };
  const preferred = preferredHost as DownloadHost;
  const orderedHosts: DownloadHost[] = preferredHost >= 0 && flags[preferred]
    ? [preferred]
    : ([0, 2, 1] as DownloadHost[]).filter((host) => flags[host]);

  if (!orderedHosts.length) throw new Error("This variant has no available download host.");

  let lastError: unknown;
  for (const host of orderedHosts) {
    try {
      const redirect = await axios.get(`${SKINS_BASE}/downloads/skin-${variant}${file.checksum}${host}`, {
        headers: navigationHeaders(detail.id),
        timeout: 45000,
        maxRedirects: 0,
        validateStatus: () => true,
      });
      const location = [301, 302, 303, 307, 308].includes(redirect.status) ? redirect.headers.location : "";
      if (!location) throw new Error(`No redirect from skins.osuck.net (HTTP ${redirect.status}).`);

      let buffer: Buffer;
      if (host === 0) buffer = await downloadFromGoogle(location, detail.id);
      else if (host === 2) buffer = await downloadFromMediafire(location, detail.id);
      else buffer = await downloadFromMega(location);

      if (!isZipBuffer(buffer)) throw new Error(`${hostLabel[host]} did not return a valid skin archive.`);
      return { buffer, host };
    } catch (error) {
      lastError = error;
    }
  }

  const message = lastError instanceof Error ? lastError.message : "All download hosts failed.";
  throw new Error(message);
};

const sanitizeFileName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 160) || "skin.osk";

const variantSuffix: Record<number, string> = { 0: "", 1: " (lite)", 2: " (ultra lite)", 3: " (extras)" };

const buildFileName = (fileName: string, skinName: string, version: string | undefined, variant: number) => {
  const suffix = variantSuffix[variant] || "";
  const original = sanitizeFileName(fileName || `${skinName || "skin"} v${version || "1.0"}.osk`);
  const extension = path.extname(original).toLowerCase() === ".zip" ? ".zip" : ".osk";
  const base = original.slice(0, original.length - path.extname(original).length) || "skin";
  return sanitizeFileName(`${base}${suffix}${extension}`);
};

const uniqueFilePath = async (directory: string, filename: string) => {
  const extension = path.extname(filename);
  const base = filename.slice(0, filename.length - extension.length);
  let candidate = path.join(directory, filename);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(directory, `${base} (${counter})${extension}`);
    counter += 1;
  }
  return candidate;
};

const SKIN_DOWNLOADS_KEY = "skinDownloads";
const MAX_SKIN_HISTORY = 500;

const writeSkinDownloads = (records: SkinDownloadRecord[]) => {
  settings.setSync(SKIN_DOWNLOADS_KEY, JSON.parse(JSON.stringify(records.slice(0, MAX_SKIN_HISTORY))));
};

const readSkinDownloads = (): SkinDownloadRecord[] => {
  const stored = settings.getSync(SKIN_DOWNLOADS_KEY) as unknown;
  if (!Array.isArray(stored)) return [];
  let hasLegacyInstallFields = false;
  const records = stored
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object")
    .map((entry) => {
      if ("installedPath" in entry || "installedName" in entry) hasLegacyInstallFields = true;
      return {
        id: Number(entry.id),
        name: String(entry.name || "Skin"),
        version: entry.version ? String(entry.version) : undefined,
        checksum: String(entry.checksum || ""),
        filename: String(entry.filename || ""),
        path: String(entry.path || ""),
        host: String(entry.host || "Unknown"),
        variant: Number(entry.variant || 0),
        downloadedAt: String(entry.downloadedAt || ""),
        status: (entry.status === "downloading" ? "downloading" : undefined) as SkinDownloadRecord["status"],
      };
    })
    .filter((entry) => Number.isFinite(entry.id) && entry.id > 0 && !!entry.path);
  if (hasLegacyInstallFields) writeSkinDownloads(records);
  return records;
};

const recordSkinDownload = (record: SkinDownloadRecord) => {
  const previous = readSkinDownloads().filter((entry) =>
    !(entry.id === record.id && entry.checksum === record.checksum && entry.variant === record.variant),
  );
  writeSkinDownloads([record, ...previous]);
};

const findPendingSkinDownload = (request: SkinDownloadRequest, variant: number) =>
  readSkinDownloads().find((entry) =>
    entry.status === "downloading" &&
    entry.id === request.id &&
    entry.checksum === request.checksum &&
    entry.variant === variant,
  );

const removeSkinDownloadRecord = (filePath: string) => {
  writeSkinDownloads(readSkinDownloads().filter((entry) => entry.path !== filePath));
};

const normalizeSkinName = (value: string) => value
  .toLowerCase()
  .replace(/\.(osk|zip)$/i, "")
  .replace(/\s*\(\d+\)$/, "")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

const getSkinsDir = async () => {
  const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
  if (!osuDir) return "";
  const skinsDir = path.join(osuDir, "Skins");
  await fs.promises.mkdir(skinsDir, { recursive: true });
  return skinsDir;
};

const isInsideDirectory = (root: string, target: string) => {
  const normalizedRoot = path.resolve(root);
  const normalizedTarget = path.resolve(target);
  return process.platform === "win32"
    ? normalizedTarget.toLowerCase().startsWith(`${normalizedRoot.toLowerCase()}${path.sep.toLowerCase()}`)
    : normalizedTarget.startsWith(`${normalizedRoot}${path.sep}`);
};

const resolveSkinPath = async (filePath: string) => {
  const skinsDir = await getSkinsDir();
  if (!skinsDir) throw new Error("Set your osu! folder in Settings first.");
  const target = path.resolve(filePath);
  if (!isInsideDirectory(skinsDir, target)) {
    throw new Error("Only files inside the osu! Skins folder can be opened here.");
  }
  return target;
};

interface SkinArchiveEntry {
  name: string;
  safePath: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const readSkinArchiveEntries = (zip: Buffer): Omit<SkinArchiveEntry, "safePath">[] => {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("The skin file is not a valid archive.");

  const count = zip.readUInt16LE(eocd + 10);
  let position = zip.readUInt32LE(eocd + 16);
  const entries: Omit<SkinArchiveEntry, "safePath">[] = [];
  for (let i = 0; i < count; i += 1) {
    if (position + 46 > zip.length || zip.readUInt32LE(position) !== 0x02014b50) {
      throw new Error("The skin archive has an invalid entry.");
    }
    const nameLength = zip.readUInt16LE(position + 28);
    const extraLength = zip.readUInt16LE(position + 30);
    const commentLength = zip.readUInt16LE(position + 32);
    const name = zip.subarray(position + 46, position + 46 + nameLength).toString("utf8");
    entries.push({
      name,
      method: zip.readUInt16LE(position + 10),
      compressedSize: zip.readUInt32LE(position + 20),
      uncompressedSize: zip.readUInt32LE(position + 24),
      localHeaderOffset: zip.readUInt32LE(position + 42),
    });
    position += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
};

const extractSkinArchiveEntry = (zip: Buffer, entry: Omit<SkinArchiveEntry, "safePath">): Buffer => {
  if (zip.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50) {
    throw new Error("The skin archive has an invalid entry.");
  }
  const nameLength = zip.readUInt16LE(entry.localHeaderOffset + 26);
  const extraLength = zip.readUInt16LE(entry.localHeaderOffset + 28);
  const start = entry.localHeaderOffset + 30 + nameLength + extraLength;
  const data = zip.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new Error("The skin archive is truncated.");
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error("This skin archive uses an unsupported compression format.");
};

const safeArchivePath = (rawName: string) => {
  const name = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
  if (/^[a-zA-Z]:/.test(name) || name.split("/").includes("..")) return "";
  const parts = name.split("/").filter((part) => part && part !== ".");
  return parts.join("/");
};

const sanitizeSkinFolderName = (value: string) => {
  const cleaned = value
    .replace(/^\uFEFF/, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 100)
    .trim();
  return cleaned || "Imported Skin";
};

const OWNED_SKIN_VARIANTS_KEY = "ownedSkinVariants";
const MAX_OWNED_VARIANTS = 2000;

const skinVariantKey = (id: number, checksum: string, variant: number) => `${id}:${checksum}:${variant}`;

const readOwnedSkinVariants = (): OwnedSkinVariant[] => {
  const stored = settings.getSync(OWNED_SKIN_VARIANTS_KEY) as unknown;
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object")
    .map((entry) => ({
      id: Number(entry.id),
      checksum: String(entry.checksum || ""),
      variant: Number(entry.variant),
      folderName: entry.folderName ? sanitizeSkinFolderName(String(entry.folderName)) : undefined,
      markedAt: String(entry.markedAt || ""),
    }))
    .filter((entry) => Number.isFinite(entry.id) && entry.id > 0 && !!entry.checksum && [0, 1, 2, 3].includes(entry.variant));
};

const writeOwnedSkinVariants = (entries: OwnedSkinVariant[]) => {
  settings.setSync(OWNED_SKIN_VARIANTS_KEY, JSON.parse(JSON.stringify(entries.slice(0, MAX_OWNED_VARIANTS))));
};

const markSkinVariantOwned = (record: SkinDownloadRecord, installedName: string) => {
  const key = skinVariantKey(record.id, record.checksum, record.variant);
  const next: OwnedSkinVariant = {
    id: record.id,
    checksum: record.checksum,
    variant: record.variant,
    folderName: sanitizeSkinFolderName(installedName),
    markedAt: new Date().toISOString(),
  };
  writeOwnedSkinVariants([next, ...readOwnedSkinVariants().filter((entry) => skinVariantKey(entry.id, entry.checksum, entry.variant) !== key)]);
};

const uniqueSkinDirectory = async (skinsDir: string, desiredName: string) => {
  const base = sanitizeSkinFolderName(desiredName);
  let candidate = path.join(skinsDir, base);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(skinsDir, `${base} (${counter})`);
    counter += 1;
  }
  return candidate;
};

export const handleInstallSkin = async (_event: Electron.IpcMainInvokeEvent, filePath: string): Promise<InstallSkinResult> => {
  try {
    const target = await resolveSkinPath(filePath);
    if (!/\.(osk|zip)$/i.test(target)) throw new Error("This file is not a skin archive.");
    if (!fs.existsSync(target)) return { ok: false, message: "This skin file is no longer in the osu! Skins folder." };

    const record = readSkinDownloads().find((entry) => entry.path === target);
    if (!record) return { ok: false, message: "Download this skin from BBD before installing it." };

    const skinsDir = path.dirname(target);
    const buffer = await fs.promises.readFile(target);
    if (!isZipBuffer(buffer)) throw new Error("This skin file is not a valid .osk archive.");

    const entries = readSkinArchiveEntries(buffer)
      .map((entry) => ({ ...entry, safePath: safeArchivePath(entry.name) }))
      .filter((entry) => !!entry.safePath && !entry.safePath.endsWith("/"));
    if (!entries.length) throw new Error("This skin archive is empty.");

    const rootIni = entries.some((entry) =>
      !entry.safePath.includes("/") && path.basename(entry.safePath).toLowerCase() === "skin.ini",
    );
    let prefix = "";
    if (!rootIni) {
      const topLevel = new Set(entries.map((entry) => entry.safePath.split("/")[0]));
      if (topLevel.size === 1) {
        const candidate = Array.from(topLevel)[0];
        if (entries.some((entry) => entry.safePath.toLowerCase() === `${candidate.toLowerCase()}/skin.ini`)) {
          prefix = candidate;
        }
      }
    }

    const iniEntry = entries.find((entry) => path.basename(entry.safePath).toLowerCase() === "skin.ini");
    let archiveName = "";
    if (iniEntry) {
      const text = extractSkinArchiveEntry(buffer, iniEntry).toString("utf8");
      archiveName = text.match(/^Name\s*[:=]\s*(.+)$/im)?.[1]?.trim() || "";
    }

    const desiredName = sanitizeSkinFolderName(archiveName || record.name || record.filename);

    // Double-clicking a .osk is the behaviour osu! itself uses to import and
    // immediately select a skin. shell.openPath() invokes that same file
    // association, then we wait for the imported folder before finishing.
    const beforeEntries = await fs.promises.readdir(skinsDir, { withFileTypes: true }).catch(() => [] as Dirent[]);
    const beforeNames = new Set(beforeEntries.filter((entry) => entry.isDirectory()).map((entry) => entry.name));
    const openError = await shell.openPath(target);
    if (!openError) {
      const deadline = Date.now() + 20000;
      let importedName = "";
      while (Date.now() < deadline) {
        const afterEntries = await fs.promises.readdir(skinsDir, { withFileTypes: true }).catch(() => [] as Dirent[]);
        const newFolder = afterEntries.find((entry) =>
          entry.isDirectory() && !beforeNames.has(entry.name) && normalizeSkinName(entry.name) === normalizeSkinName(desiredName),
        );
        if (newFolder) {
          importedName = newFolder.name;
          break;
        }
        const existingFolder = afterEntries.find((entry) =>
          entry.isDirectory() && beforeNames.has(entry.name) && normalizeSkinName(entry.name) === normalizeSkinName(desiredName),
        );
        if (!fs.existsSync(target) && existingFolder) {
          importedName = existingFolder.name;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (importedName) {
        markSkinVariantOwned(record, importedName);
        removeSkinDownloadRecord(target);
        await fs.promises.unlink(target).catch(() => undefined);
        return { ok: true, installedName: importedName };
      }
    }

    const installedPath = await uniqueSkinDirectory(skinsDir, desiredName);
    const installedName = sanitizeSkinFolderName(path.basename(installedPath));
    await fs.promises.mkdir(installedPath, { recursive: true });

    let written = 0;
    for (const entry of entries) {
      const relative = prefix && entry.safePath.toLowerCase().startsWith(`${prefix.toLowerCase()}/`)
        ? entry.safePath.slice(prefix.length + 1)
        : entry.safePath;
      if (!relative || relative.split("/").includes("..")) continue;
      const outputPath = path.resolve(installedPath, relative);
      if (!isInsideDirectory(installedPath, outputPath)) continue;
      await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.promises.writeFile(outputPath, extractSkinArchiveEntry(buffer, entry));
      written += 1;
    }
    if (!written) throw new Error("No usable skin files were found in this archive.");

    markSkinVariantOwned(record, installedName);
    removeSkinDownloadRecord(target);
    await fs.promises.unlink(target).catch(() => undefined);
    return { ok: true, installedName };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not install this skin." };
  }
};

export const getOsuConfigPaths = async (osuDir: string) => {
  const entries = await fs.promises.readdir(osuDir, { withFileTypes: true }).catch((): Dirent[] => []);
  const configs = entries
    .filter((entry) => entry.isFile() && /^osu!.*\.cfg$/i.test(entry.name))
    .map((entry) => path.join(osuDir, entry.name));
  if (!configs.length) return [];

  const username = String(process.env.USERNAME || "").trim().toLowerCase();
  const userConfig = username
    ? configs.find((configPath) => path.basename(configPath).toLowerCase() === `osu!.${username}.cfg`)
    : undefined;
  if (userConfig) return [userConfig];

  const withSkin: Array<{ configPath: string; modified: number }> = [];
  for (const configPath of configs) {
    const text = await fs.promises.readFile(configPath, "utf8").catch(() => "");
    if (!/^Skin\s*=/m.test(text)) continue;
    const stat = await fs.promises.stat(configPath).catch(() => null);
    withSkin.push({ configPath, modified: stat?.mtimeMs || 0 });
  }
  if (withSkin.length) {
    withSkin.sort((a, b) => b.modified - a.modified);
    return [withSkin[0].configPath];
  }

  const baseConfig = configs.find((configPath) => path.basename(configPath).toLowerCase() === "osu!.cfg");
  return baseConfig ? [baseConfig] : configs.slice(0, 1);
};

const readActiveSkinName = async () => {
  const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
  if (!osuDir) return "";
  const configPaths = await getOsuConfigPaths(osuDir);
  for (const configPath of configPaths) {
    const text = await fs.promises.readFile(configPath, "utf8").catch(() => "");
    const line = text.replace(/^\uFEFF/, "").split(/\r?\n/).find((entry) => /^Skin\s*=/i.test(entry));
    if (!line) continue;
    return line.replace(/^Skin\s*=\s*/i, "").trim();
  }
  return "";
};

export const handleActivateSkin = async (_event: Electron.IpcMainInvokeEvent, skinName: string): Promise<ActivateSkinResult> => {
  try {
    const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
    if (!osuDir) return { ok: false, message: "Set a valid osu! folder in Settings first." };

    const name = sanitizeSkinFolderName(String(skinName || ""));
    if (!name) return { ok: false, message: "This skin does not have an installed folder name." };

    const configPaths = await getOsuConfigPaths(osuDir);
    if (!configPaths.length) return { ok: false, message: "No osu! configuration file was found." };

    for (const configPath of configPaths) {
      if (!fs.existsSync(configPath)) continue;
      const original = await fs.promises.readFile(configPath, "utf8");
      const newline = original.includes("\r\n") ? "\r\n" : "\n";
      const lines = original.split(newline);
      let found = false;
      for (let i = 0; i < lines.length; i += 1) {
        if (/^Skin\s*=/i.test(lines[i])) {
          lines[i] = `Skin = ${name}`;
          found = true;
          break;
        }
      }
      if (!found) lines.push(`Skin = ${name}`);
      const updated = lines.join(newline);
      if (updated !== original) await fs.promises.writeFile(configPath, updated, "utf8");
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not switch osu! to this skin." };
  }
};

export const handleClearSkinDownloads = async (): Promise<ClearSkinDownloadsResult> => {
  writeSkinDownloads([]);
  return { ok: true };
};

export const handleGetSkinLibrary = async (): Promise<SkinLibrary> => {
  const installed = await readSkinDownloads();
  const records = installed.map((record) => ({ ...record, installed: fs.existsSync(record.path) }));
  const names = new Set<string>();
  const ownedVariantKeys = new Set<string>();
  let installedCount = 0;
  const activeSkinName = await readActiveSkinName();
  const skinsDir = await getSkinsDir().catch(() => "");
  if (skinsDir) {
    const entries = await fs.promises.readdir(skinsDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() && !/\.(osk|zip)$/i.test(entry.name)) continue;
      installedCount += 1;
      const normalized = normalizeSkinName(entry.name);
      if (normalized) names.add(normalized);
    }
  }

  for (const record of records) {
    if (record.status !== "downloading" && record.installed) {
      ownedVariantKeys.add(skinVariantKey(record.id, record.checksum, record.variant));
    }
  }

  const markers = readOwnedSkinVariants();
  const keptMarkers = markers.filter((entry) => {
    const key = skinVariantKey(entry.id, entry.checksum, entry.variant);
    const folderExists = !!entry.folderName && !!skinsDir && fs.existsSync(path.join(skinsDir, entry.folderName));
    const archiveExists = records.some((record) =>
      skinVariantKey(record.id, record.checksum, record.variant) === key && record.installed,
    );
    if (folderExists || archiveExists) {
      ownedVariantKeys.add(key);
      return true;
    }
    return false;
  });
  if (keptMarkers.length !== markers.length) writeOwnedSkinVariants(keptMarkers);

  return {
    records,
    ownedIds: Array.from(new Set([
      ...records.filter((record) => record.installed).map((record) => record.id),
      ...keptMarkers.map((entry) => entry.id),
    ])),
    ownedNames: Array.from(names),
    ownedVariantKeys: Array.from(ownedVariantKeys),
    installedCount,
    activeSkinName,
  };
};

export const handleOpenSkin = async (_event: Electron.IpcMainInvokeEvent, filePath: string): Promise<OpenSkinResult> => {
  try {
    const target = await resolveSkinPath(filePath);
    if (!fs.existsSync(target)) return { ok: false, message: "This skin file is no longer in the osu! Skins folder." };
    const error = await shell.openPath(target);
    return error ? { ok: false, message: error } : { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not open this skin." };
  }
};

export const handleShowSkinInFolder = async (_event: Electron.IpcMainInvokeEvent, filePath: string): Promise<OpenSkinResult> => {
  try {
    const target = await resolveSkinPath(filePath);
    if (!fs.existsSync(target)) return { ok: false, message: "This skin file is no longer in the osu! Skins folder." };
    shell.showItemInFolder(target);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not show this skin in the folder." };
  }
};

export const handleStartSkinDownload = async (
  _event: Electron.IpcMainInvokeEvent,
  request: SkinDownloadRequest,
  variant: number,
): Promise<SkinDownloadStartResult> => {
  try {
    const variantIndex = Number(variant);
    if (![0, 1, 2, 3].includes(variantIndex)) throw new Error("Invalid download variant.");

    const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
    if (!osuDir) throw new Error("Set your osu! folder in Settings first.");
    const skinsDir = path.join(osuDir, "Skins");
    await fs.promises.mkdir(skinsDir, { recursive: true });

    const filename = buildFileName(request.fileName, request.name, request.version, variantIndex);
    const finalPath = await uniqueFilePath(skinsDir, filename);
    recordSkinDownload({
      id: Number(request.id),
      name: request.name || filename,
      version: request.version,
      checksum: request.checksum,
      filename,
      path: finalPath,
      host: "Downloadingâ€¦",
      variant: variantIndex,
      downloadedAt: new Date().toISOString(),
      status: "downloading",
    });
    return { ok: true, path: finalPath, filename };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Could not start this skin download." };
  }
};

export const handleDownloadSkin = async (
  _event: Electron.IpcMainInvokeEvent,
  request: SkinDownloadRequest,
  variant: number,
  preferredHost: DownloadHost | -1 = -1,
): Promise<DownloadSkinResult> => {
  let pendingPath = "";
  try {
    const variantIndex = Number(variant);
    if (![0, 1, 2, 3].includes(variantIndex)) throw new Error("Invalid download variant.");

    const file: SkinFile = {
      checksum: request.checksum,
      name: request.fileName,
      google: request.google,
      mega: request.mega,
      mediafire: request.mediafire,
    };
    const detail: SkinDetail = {
      id: Number(request.id),
      name: request.name,
      version: request.version,
      files: [file],
    };
    const pending = findPendingSkinDownload(request, variantIndex);
    pendingPath = pending?.path || "";

    const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
    if (!osuDir) throw new Error("Set your osu! folder in Settings first.");
    const skinsDir = path.join(osuDir, "Skins");
    await fs.promises.mkdir(skinsDir, { recursive: true });

    const { buffer, host } = await resolveDownload(detail, file, variantIndex, preferredHost);
    const filename = buildFileName(request.fileName, request.name, request.version, variantIndex);
    const finalPath = pendingPath || await uniqueFilePath(skinsDir, filename);
    const tempPath = path.join(skinsDir, `.bbd-${Date.now()}-${Math.random().toString(36).slice(2)}.part`);

    try {
      await fs.promises.writeFile(tempPath, buffer);
      await fs.promises.rename(tempPath, finalPath);
    } catch (error) {
      await fs.promises.unlink(tempPath).catch(() => undefined);
      throw error;
    }

    recordSkinDownload({
      id: Number(request.id),
      name: request.name || filename,
      version: request.version,
      checksum: request.checksum,
      filename,
      path: finalPath,
      host: hostLabel[host],
      variant: variantIndex,
      downloadedAt: new Date().toISOString(),
      status: "done",
    });

    return { ok: true, path: finalPath, filename, host: hostLabel[host] };
  } catch (error) {
    if (pendingPath) removeSkinDownloadRecord(pendingPath);
    return { ok: false, message: error instanceof Error ? error.message : "Could not download this skin." };
  }
};

export const handleSkinSkinsFolder = async () => {
  const osuDir = normalizeOsuPath(String(settings.getSync("path") || ""));
  if (!osuDir) return "";
  const skinsDir = path.join(osuDir, "Skins");
  await fs.promises.mkdir(skinsDir, { recursive: true });
  return skinsDir;
};

export const clearSkinCaches = () => imageCache.clear();



