import { app, BrowserWindow, dialog, shell } from "electron";
import axios from "axios";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import type { E } from "./main";

export interface SaveAudioResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  message?: string;
}

type AudioSource = { buffer: Buffer; extension: "mp3" | "ogg" };
type ArchiveEntry = {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

const HINAMI_MUSIC_BASE = "https://mirror.hinamizawa.ai";
const REQUEST_HEADERS = {
  "User-Agent": "osuarc/1.3.0",
  Accept: "application/json",
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const safeFileName = (name: string) => {
  const base = path.basename(name || "song.mp3");
  return base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 140) || "song.mp3";
};

const audioUrl = (setId: number, download = false) =>
  `${HINAMI_MUSIC_BASE}/v3/osu/music/audio/${setId}${download ? "?download=1" : ""}`;

const isAudioCached = async (setId: number): Promise<boolean | null> => {
  try {
    const res = await axios.get(`${HINAMI_MUSIC_BASE}/v3/osu/music/audio/${setId}/status`, {
      headers: REQUEST_HEADERS,
      timeout: 15000,
    });
    return res.data?.status === "cached";
  } catch {
    return null;
  }
};

export type SongStatus = "ready" | "preparing" | "unavailable";

/** Cheap status check used by the card badge before the user clicks download. */
export const handleGetSongStatus = async (_event: E, setId: number): Promise<SongStatus> => {
  if (!Number.isFinite(setId) || setId <= 0) return "unavailable";
  try {
    const res = await axios.get(`${HINAMI_MUSIC_BASE}/v3/osu/music/audio/${setId}/status`, {
      headers: REQUEST_HEADERS,
      timeout: 15000,
    });
    const status = String(res.data?.status || "").toLowerCase();
    if (status === "cached") return "ready";
    if (["queued", "pending", "processing", "extracting", "downloading"].includes(status)) {
      return "preparing";
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
};

/** A tiny ranged request queues Hinamizawa's background extraction on a miss. */
const queueAudioExtraction = async (setId: number) => {
  try {
    await axios.get(audioUrl(setId), {
      headers: { ...REQUEST_HEADERS, Accept: "audio/*,*/*", Range: "bytes=0-0" },
      responseType: "arraybuffer",
      timeout: 15000,
      validateStatus: (status) => status >= 200 && status < 400,
    });
  } catch {
    /* the status check below decides whether extraction started */
  }
};

const waitForFullAudio = async (setId: number) => {
  let cached = await isAudioCached(setId);
  if (cached) return true;
  await queueAudioExtraction(setId);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await wait(1000);
    cached = await isAudioCached(setId);
    if (cached) return true;
  }
  return false;
};

const audioExtension = (buffer: Buffer, disposition: string): "mp3" | "ogg" | null => {
  const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const fromName = match ? path.extname(match[1]).replace(".", "").toLowerCase() : "";
  if (fromName === "mp3" || fromName === "ogg") return fromName;

  const magic = buffer.subarray(0, 4).toString("latin1");
  if (magic.startsWith("OggS")) return "ogg";
  if (magic.startsWith("ID3") || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
};

/** Preferred path: Hinamizawa's self-hosted full song, not the preview clip. */
const downloadFromMusicApi = async (setId: number): Promise<AudioSource | null> => {
  if (!(await waitForFullAudio(setId))) return null;
  try {
    const res = await axios.get<ArrayBuffer>(audioUrl(setId, true), {
      headers: { ...REQUEST_HEADERS, Accept: "audio/*,*/*" },
      responseType: "arraybuffer",
      timeout: 120000,
      maxContentLength: 100 * 1024 * 1024,
    });
    const cacheControl = String(res.headers["cache-control"] || "").toLowerCase();
    if (cacheControl.includes("private")) return null; // transitional 30s preview

    const buffer = Buffer.from(res.data);
    const contentType = String(res.headers["content-type"] || "").toLowerCase();
    const extension = audioExtension(buffer, String(res.headers["content-disposition"] || ""));
    if (!extension && !contentType.startsWith("audio/")) return null;
    if (!buffer.length) return null;
    return { buffer, extension: extension || (contentType.includes("ogg") ? "ogg" : "mp3") };
  } catch {
    return null;
  }
};

const readZipEntries = (zip: Buffer): ArchiveEntry[] => {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Invalid beatmap archive");

  const count = zip.readUInt16LE(eocd + 10);
  let pos = zip.readUInt32LE(eocd + 16);
  const entries: ArchiveEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    if (pos + 46 > zip.length || zip.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error("Invalid beatmap archive entry");
    }
    const method = zip.readUInt16LE(pos + 10);
    const compressedSize = zip.readUInt32LE(pos + 20);
    const uncompressedSize = zip.readUInt32LE(pos + 24);
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    const localHeaderOffset = zip.readUInt32LE(pos + 42);
    const name = zip.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
};

const extractZipEntry = (zip: Buffer, entry: ArchiveEntry): Buffer => {
  if (zip.readUInt32LE(entry.localHeaderOffset) !== 0x04034b50) {
    throw new Error("Invalid beatmap archive entry");
  }
  const nameLen = zip.readUInt16LE(entry.localHeaderOffset + 26);
  const extraLen = zip.readUInt16LE(entry.localHeaderOffset + 28);
  const start = entry.localHeaderOffset + 30 + nameLen + extraLen;
  const data = zip.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new Error("Truncated beatmap archive");
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error("Unsupported audio compression in beatmap archive");
};

/**
 * Fallback for sets Hinamizawa has not indexed in its music library yet:
 * stream the real .osz and pull out the AudioFilename referenced by the .osu.
 */
const downloadFromArchive = async (setId: number): Promise<AudioSource | null> => {
  try {
    const res = await axios.get<ArrayBuffer>(`${HINAMI_MUSIC_BASE}/api/v1/hinai/d/${setId}`, {
      headers: REQUEST_HEADERS,
      responseType: "arraybuffer",
      timeout: 180000,
      maxContentLength: 200 * 1024 * 1024,
    });
    const zip = Buffer.from(res.data);
    const entries = readZipEntries(zip);

    let audioFilename: string | undefined;
    const osuEntry = entries.find((entry) => /\.osu$/i.test(entry.name));
    if (osuEntry) {
      try {
        const text = extractZipEntry(zip, osuEntry).toString("utf8");
        const match = text.match(/^AudioFilename:\s*(.+)$/im);
        if (match) audioFilename = match[1].trim();
      } catch {
        /* fall back to the largest audio file */
      }
    }

    const candidates = entries.filter((entry) => /\.(mp3|ogg)$/i.test(entry.name));
    if (!candidates.length) return null;
    const chosen =
      (audioFilename && candidates.find((entry) => entry.name.toLowerCase().endsWith(audioFilename!.toLowerCase()))) ||
      candidates.slice().sort((a, b) => b.uncompressedSize - a.uncompressedSize)[0];
    const buffer = extractZipEntry(zip, chosen);
    if (!buffer.length) return null;
    return { buffer, extension: /\.ogg$/i.test(chosen.name) ? "ogg" : "mp3" };
  } catch {
    return null;
  }
};

const withExtension = (filePath: string, extension: string) => {
  const current = path.extname(filePath);
  if (current.toLowerCase() === `.${extension}`) return filePath;
  const withoutExtension = current ? filePath.slice(0, -current.length) : filePath;
  return `${withoutExtension}.${extension}`;
};

const unusedPath = async (filePath: string) => {
  try {
    await fs.promises.access(filePath);
  } catch {
    return filePath;
  }
  const ext = path.extname(filePath);
  const base = ext ? filePath.slice(0, -ext.length) : filePath;
  for (let i = 1; i < 100; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    try {
      await fs.promises.access(candidate);
    } catch {
      return candidate;
    }
  }
  return filePath;
};

/** Download the real full song for a beatmap set. */
export const handleDownloadSong = async (
  event: E,
  setId: number,
  suggestedName: string
): Promise<SaveAudioResult> => {
  if (!Number.isFinite(setId) || setId <= 0) {
    return { ok: false, message: "Invalid beatmap set" };
  }

  const source = (await downloadFromMusicApi(setId)) || (await downloadFromArchive(setId));
  if (!source) {
    return {
      ok: false,
      message: "Could not get the full song for this map from Hinamizawa. Try again later.",
    };
  }

  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const defaultName = withExtension(
    safeFileName(suggestedName || `${setId}.mp3`),
    source.extension
  );
  const result = await dialog.showSaveDialog(win, {
    title: "Download song",
    defaultPath: path.join(app.getPath("music"), defaultName),
    filters: [
      { name: "Audio", extensions: [source.extension] },
      { name: "All files", extensions: ["*"] },
    ],
  });

  if (result.canceled || !result.filePath) return { ok: false, canceled: true };

  try {
    const target = await unusedPath(withExtension(result.filePath, source.extension));
    await fs.promises.writeFile(target, source.buffer);
    shell.showItemInFolder(target);
    return { ok: true, path: target };
  } catch (err: any) {
    return { ok: false, message: err?.message || "Could not save the song" };
  }
};




