import { app, BrowserWindow, dialog, shell } from "electron";
import axios from "axios";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import { getOsuClientMode, getSongsFolder } from "../settings";
import type { E } from "./main";

export interface SaveAudioResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  message?: string;
}

export interface SetSongEntry {
  beatmapId: number | null;
  version: string;
  audio: string;
}

export type SetSongsSource = "local" | "archive" | "none";

export interface SetSongsResult {
  ok: boolean;
  source: SetSongsSource;
  entries: SetSongEntry[];
  /** True when the songs live in the map package and would need a download. */
  needsArchive?: boolean;
  message?: string;
}

export interface SongAudioResult {
  ok: boolean;
  bytes?: Uint8Array;
  mime?: string;
  filename?: string;
  source?: "local" | "archive" | "beatmap" | "music";
  multiSong?: boolean;
  message?: string;
}

type AudioSource = { buffer: Buffer; extension: "mp3" | "ogg" };
type ResolvedAudio = {
  buffer: Buffer;
  filename: string;
  mime: "audio/mpeg" | "audio/ogg";
  audio: string;
  version: string;
  multiSong: boolean;
  source: "local" | "archive" | "beatmap" | "music";
};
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

// Song/difficulty titles can contain "/" and other characters that are legal
// in a title but not in a Windows file name. Keep the whole title instead of
// cutting it at the slash like path.basename would.
const safeFileStem = (name: string) =>
  (name || "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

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

const osuField = (text: string, key: string) => {
  const match = new RegExp(`^${key}:\\s*(.*)$`, "m").exec(text);
  return match ? match[1].trim() : "";
};

const parseOsuMeta = (text: string): SetSongEntry => ({
  beatmapId: Number(osuField(text, "BeatmapID")) || null,
  version: osuField(text, "Version"),
  audio: osuField(text, "AudioFilename"),
});

const audioMime = (name: string): "audio/mpeg" | "audio/ogg" =>
  /\.ogg$/i.test(name) ? "audio/ogg" : "audio/mpeg";

const baseAudioName = (name: string) =>
  path.basename(name.replace(/\\/g, "/")).toLowerCase();

const distinctSongs = (entries: SetSongEntry[]) =>
  new Set(entries.map((entry) => entry.audio.trim().toLowerCase()).filter(Boolean)).size;

/**
 * Match a difficulty to the audio referenced by its own `.osu`.
 * Falls back to the single shared song when the set only has one.
 */
const pickAudioEntry = (entries: SetSongEntry[], beatmapId?: number, version?: string) => {
  if (beatmapId && Number.isFinite(beatmapId)) {
    const byId = entries.find((entry) => entry.beatmapId === beatmapId);
    if (byId) return byId;
  }
  if (version) {
    const needle = version.trim().toLowerCase();
    const byVersion = entries.find((entry) => entry.version.trim().toLowerCase() === needle);
    if (byVersion) return byVersion;
  }
  if (distinctSongs(entries) === 1) return entries.find((entry) => entry.audio);
  return undefined;
};

// Finding a set folder used to re-read the whole Songs directory (tens of
// thousands of entries) on every call, which made changing difficulty and
// pressing play feel slow. Keep a short-lived index instead.
const SONGS_INDEX_TTL_MS = 30 * 1000;
let songsIndexCache: { dir: string; bySetId: Map<number, string>; at: number } | null = null;

const loadSongsIndex = async () => {
  const dir = await getSongsFolder();
  if (!dir) return null;
  const now = Date.now();
  if (songsIndexCache && songsIndexCache.dir === dir && now - songsIndexCache.at < SONGS_INDEX_TTL_MS) {
    return songsIndexCache;
  }
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const bySetId = new Map<number, string>();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const match = /^(\d+)(?:\D|$)/.exec(entry.name);
    if (!match) continue;
    const id = Number(match[1]);
    if (!bySetId.has(id)) bySetId.set(id, path.join(dir, entry.name));
  }
  songsIndexCache = { dir, bySetId, at: now };
  return songsIndexCache;
};

const findLocalSetFolder = async (setId: number) => {
  try {
    if ((await getOsuClientMode()) === "lazer") return null;
    const index = await loadSongsIndex();
    return index?.bySetId.get(setId) || null;
  } catch {
    return null;
  }
};

// Parsed .osu metadata per set, so switching difficulties does not re-read the
// same files over and over.
const LOCAL_SONGS_TTL_MS = 60 * 1000;
type LocalSetSongs = { folder: string; files: string[]; entries: SetSongEntry[]; at: number };
const localSongsCache = new Map<number, LocalSetSongs>();

/** Song mapping straight from the installed map folder - instant and exact. */
const readLocalSetSongs = async (setId: number) => {
  const cached = localSongsCache.get(setId);
  if (cached && Date.now() - cached.at < LOCAL_SONGS_TTL_MS) {
    const stillThere = await fs.promises.access(cached.folder).then(() => true, () => false);
    if (stillThere) return cached;
    localSongsCache.delete(setId);
  }
  const folder = await findLocalSetFolder(setId);
  if (!folder) return null;
  try {
    const files = await fs.promises.readdir(folder);
    const entries: SetSongEntry[] = [];
    for (const file of files) {
      if (!/\.osu$/i.test(file)) continue;
      try {
        const text = await fs.promises.readFile(path.join(folder, file), "utf8");
        const meta = parseOsuMeta(text);
        if (meta.audio || meta.version) entries.push(meta);
      } catch {
        /* skip an unreadable difficulty */
      }
    }
    if (!entries.length) return null;
    const value: LocalSetSongs = { folder, files, entries, at: Date.now() };
    localSongsCache.set(setId, value);
    return value;
  } catch {
    return null;
  }
};

const readSongFromLocal = async (
  local: NonNullable<Awaited<ReturnType<typeof readLocalSetSongs>>>,
  beatmapId?: number,
  version?: string,
): Promise<ResolvedAudio | null> => {
  const entry = pickAudioEntry(local.entries, beatmapId, version);
  if (!entry?.audio) return null;
  const wanted = baseAudioName(entry.audio);
  const file = local.files.find((name) => name.toLowerCase() === wanted);
  if (!file) return null;
  try {
    const buffer = await fs.promises.readFile(path.join(local.folder, file));
    if (!buffer.length) return null;
    return {
      buffer,
      filename: file,
      mime: audioMime(file),
      audio: entry.audio,
      version: entry.version,
      multiSong: distinctSongs(local.entries) > 1,
      source: "local",
    };
  } catch {
    return null;
  }
};

type ArchiveSet = {
  zip: Buffer;
  entries: ArchiveEntry[];
  songs: SetSongEntry[];
};

// Multi-song packs can be large, so keep the last package in memory while the
// user previews/downloads several difficulties from the same set.
const archiveCache = new Map<number, { set: ArchiveSet; at: number }>();
const ARCHIVE_TTL_MS = 15 * 60 * 1000;
const ARCHIVE_CACHE_LIMIT = 512 * 1024 * 1024;
let archiveCacheBytes = 0;

const cacheArchiveSet = (setId: number, set: ArchiveSet) => {
  archiveCache.set(setId, { set, at: Date.now() });
  archiveCacheBytes += set.zip.length;
  while (archiveCacheBytes > ARCHIVE_CACHE_LIMIT && archiveCache.size > 1) {
    const oldest = archiveCache.keys().next().value as number | undefined;
    if (oldest === undefined) break;
    const gone = archiveCache.get(oldest);
    archiveCache.delete(oldest);
    if (gone) archiveCacheBytes -= gone.set.zip.length;
  }
};

const loadArchiveSet = async (setId: number, cachedOnly = false): Promise<ArchiveSet | null> => {
  const cached = archiveCache.get(setId);
  if (cached && Date.now() - cached.at < ARCHIVE_TTL_MS) return cached.set;
  if (cachedOnly) return null;
  try {
    const res = await axios.get<ArrayBuffer>(`${HINAMI_MUSIC_BASE}/api/v1/hinai/d/${setId}`, {
      headers: REQUEST_HEADERS,
      responseType: "arraybuffer",
      timeout: 180000,
      maxContentLength: 300 * 1024 * 1024,
    });
    const zip = Buffer.from(res.data);
    const entries = readZipEntries(zip);
    const songs: SetSongEntry[] = [];
    for (const entry of entries) {
      if (!/\.osu$/i.test(entry.name)) continue;
      try {
        songs.push(parseOsuMeta(extractZipEntry(zip, entry).toString("utf8")));
      } catch {
        /* skip an unreadable difficulty */
      }
    }
    const set = { zip, entries, songs };
    cacheArchiveSet(setId, set);
    return set;
  } catch {
    return null;
  }
};

const readArchiveSong = async (
  setId: number,
  beatmapId?: number,
  version?: string,
  cachedOnly = false,
): Promise<ResolvedAudio | null> => {
  const set = await loadArchiveSet(setId, cachedOnly);
  if (!set?.songs.length) return null;
  const entry = pickAudioEntry(set.songs, beatmapId, version);
  if (!entry?.audio) return null;
  const wanted = baseAudioName(entry.audio);
  const file = set.entries.find(
    (candidate) =>
      /\.(mp3|ogg)$/i.test(candidate.name) && baseAudioName(candidate.name) === wanted,
  );
  if (!file) return null;
  try {
    const buffer = extractZipEntry(set.zip, file);
    if (!buffer.length) return null;
    const filename = path.basename(file.name.replace(/\\/g, "/"));
    return {
      buffer,
      filename,
      mime: audioMime(filename),
      audio: entry.audio,
      version: entry.version,
      multiSong: distinctSongs(set.songs) > 1,
      source: "archive",
    };
  } catch {
    return null;
  }
};

const readMusicSong = async (setId: number): Promise<ResolvedAudio | null> => {
  const source = await downloadFromMusicApi(setId);
  if (!source) return null;
  return {
    buffer: source.buffer,
    filename: `${setId}.${source.extension}`,
    mime: source.extension === "ogg" ? "audio/ogg" : "audio/mpeg",
    audio: "",
    version: "",
    multiSong: false,
    source: "music",
  };
};

// Hinamizawa can stream the audio file that one difficulty uses, without
// downloading the whole map package. Keep recent songs in memory so switching
// back and forth between difficulties is instant.
const beatmapAudioCache = new Map<number, { audio: ResolvedAudio; at: number }>();
const BEATMAP_AUDIO_TTL_MS = 30 * 60 * 1000;
const BEATMAP_AUDIO_CACHE_LIMIT = 64 * 1024 * 1024;
let beatmapAudioCacheBytes = 0;

const cacheBeatmapAudio = (beatmapId: number, audio: ResolvedAudio) => {
  const previous = beatmapAudioCache.get(beatmapId);
  if (previous) beatmapAudioCacheBytes -= previous.audio.buffer.length;
  beatmapAudioCache.set(beatmapId, { audio, at: Date.now() });
  beatmapAudioCacheBytes += audio.buffer.length;
  while (beatmapAudioCacheBytes > BEATMAP_AUDIO_CACHE_LIMIT && beatmapAudioCache.size > 1) {
    const oldest = beatmapAudioCache.keys().next().value as number | undefined;
    if (oldest === undefined) break;
    const gone = beatmapAudioCache.get(oldest);
    beatmapAudioCache.delete(oldest);
    if (gone) beatmapAudioCacheBytes -= gone.audio.buffer.length;
  }
};

/**
 * Exact audio for a single difficulty (`/v3/osu/beatmaps/b/<id>/audio`).
 * Works for maps that are not installed and for lazer, where the stable Songs
 * folder lookup is unavailable, so each difficulty plays its own song.
 */
const readBeatmapAudio = async (beatmapId?: number): Promise<ResolvedAudio | null> => {
  if (!beatmapId || !Number.isFinite(beatmapId) || beatmapId <= 0) return null;
  const cached = beatmapAudioCache.get(beatmapId);
  if (cached && Date.now() - cached.at < BEATMAP_AUDIO_TTL_MS) return cached.audio;
  try {
    const res = await axios.get<ArrayBuffer>(`${HINAMI_MUSIC_BASE}/v3/osu/beatmaps/b/${beatmapId}/audio`, {
      headers: { ...REQUEST_HEADERS, Accept: "audio/*,*/*" },
      responseType: "arraybuffer",
      timeout: 90000,
      maxContentLength: 60 * 1024 * 1024,
      validateStatus: (status) => status >= 200 && status < 300,
    });
    const buffer = Buffer.from(res.data);
    const disposition = String(res.headers["content-disposition"] || "");
    const extension = audioExtension(buffer, disposition);
    if (!buffer.length || !extension) return null;
    const nameMatch = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    const audio: ResolvedAudio = {
      buffer,
      filename: nameMatch ? path.basename(nameMatch[1]) : `${beatmapId}.${extension}`,
      mime: extension === "ogg" ? "audio/ogg" : "audio/mpeg",
      audio: "",
      version: "",
      multiSong: false,
      source: "beatmap",
    };
    cacheBeatmapAudio(beatmapId, audio);
    return audio;
  } catch {
    return null;
  }
};

/** Local game folder first (exact + instant), then the map package, then the music API. */
const resolveSongForDifficulty = async (
  setId: number,
  beatmapId?: number,
  version?: string,
  allowArchive = true,
  allowMusic = true,
  archiveCachedOnly = false,
): Promise<ResolvedAudio | null> => {
  const local = await readLocalSetSongs(setId);
  if (local) {
    const localSong = await readSongFromLocal(local, beatmapId, version);
    if (localSong) return localSong;
    // The installed folder is missing that one audio file; never pull the
    // whole package just to repair a broken map.
    return allowMusic ? await readMusicSong(setId) : null;
  }
  if (allowArchive) {
    const archiveSong = await readArchiveSong(setId, beatmapId, version, archiveCachedOnly);
    if (archiveSong) return archiveSong;
  }
  return allowMusic ? await readMusicSong(setId) : null;
};

/**
 * List every difficulty's song. Local maps read instantly; unowned maps need
 * the map package, so the renderer can ask for it explicitly with allowArchive.
 */
export const handleGetSetSongs = async (
  _event: E,
  setId: number,
  allowArchive = false,
): Promise<SetSongsResult> => {
  if (!Number.isFinite(setId) || setId <= 0) {
    return { ok: false, source: "none", entries: [], message: "Invalid beatmap set" };
  }
  const local = await readLocalSetSongs(setId);
  if (local) return { ok: true, source: "local", entries: local.entries };
  if (!allowArchive) {
    // A package that was already fetched (e.g. for a download) is free to read.
    const cached = await loadArchiveSet(setId, true);
    if (cached?.songs.length) {
      return { ok: true, source: "archive", entries: cached.songs };
    }
    return { ok: true, source: "none", entries: [], needsArchive: true };
  }
  const archive = await loadArchiveSet(setId);
  if (archive?.songs.length) {
    return { ok: true, source: "archive", entries: archive.songs };
  }
  return {
    ok: false,
    source: "none",
    entries: [],
    message: "Could not read the songs for this map.",
  };
};

/** Raw audio bytes for in-app listening of a difficulty's song. */
export const handleGetSongAudio = async (
  _event: E,
  setId: number,
  beatmapId?: number,
  version?: string,
): Promise<SongAudioResult> => {
  if (!Number.isFinite(setId) || setId <= 0) {
    return { ok: false, message: "Invalid beatmap set" };
  }
  // Installed maps and already-loaded map packages are instant and exact.
  const localOrCached = await resolveSongForDifficulty(setId, beatmapId, version, true, false, true);
  // For maps that are not installed (and in lazer mode), stream just this
  // difficulty's audio so changing difficulty actually changes the song.
  const song =
    localOrCached ||
    (await readBeatmapAudio(beatmapId)) ||
    (await readMusicSong(setId));
  if (!song) return { ok: false, message: "Could not find this difficulty's song." };
  return {
    ok: true,
    bytes: song.buffer,
    mime: song.mime,
    filename: song.filename,
    source: song.source,
    multiSong: song.multiSong,
  };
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

/**
 * Download the real full song for a beatmap set. When a difficulty is given,
 * the file is the exact audio that difficulty uses (many packs swap songs
 * between difficulties) and it is named after that song instead of the set.
 */
export const handleDownloadSong = async (
  event: E,
  setId: number,
  suggestedName: string,
  beatmapId?: number,
  version?: string
): Promise<SaveAudioResult> => {
  if (!Number.isFinite(setId) || setId <= 0) {
    return { ok: false, message: "Invalid beatmap set" };
  }

  let source: AudioSource | null = null;
  let defaultBase = suggestedName || `${setId}.mp3`;
  if (beatmapId || version) {
    const song = await resolveSongForDifficulty(setId, beatmapId, version, true, false);
    if (song) {
      source = {
        buffer: song.buffer,
        extension: song.mime === "audio/ogg" ? "ogg" : "mp3",
      };
      // A pack with several songs: name the file after the selected song's
      // difficulty instead of every file sharing the set title.
      if (song.multiSong) {
        defaultBase = safeFileStem(song.version) || song.filename || defaultBase;
      }
    }
  }

  if (!source) {
    source = (await downloadFromMusicApi(setId)) || (await downloadFromArchive(setId));
  }
  if (!source) {
    return {
      ok: false,
      message: "Could not get the full song for this map from Hinamizawa. Try again later.",
    };
  }

  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const defaultName = withExtension(
    safeFileName(defaultBase),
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




