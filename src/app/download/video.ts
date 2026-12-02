import fs from "fs";
import path from "path";
import zlib from "zlib";

const VIDEO_EXTENSIONS = new Set([
  ".avi",
  ".mp4",
  ".m4v",
  ".wmv",
  ".flv",
  ".mkv",
  ".mov",
  ".webm",
  ".mpg",
  ".mpeg",
  ".ogv",
  ".ts",
]);

type ZipEntry = {
  name: string;
  flags: number;
  method: number;
  time: number;
  date: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  internalAttrs: number;
  externalAttrs: number;
};

type OutputEntry = {
  name: string;
  data: Buffer;
  flags: number;
  time: number;
  date: number;
  internalAttrs: number;
  externalAttrs: number;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

const crc32 = (data: Buffer) => {
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    crc = CRC_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const normalizedName = (name: string) => name.replace(/\\/g, "/");

const isVideoFile = (name: string) => {
  const clean = normalizedName(name);
  if (clean.endsWith("/")) return false;
  return VIDEO_EXTENSIONS.has(path.posix.extname(clean).toLowerCase());
};

/** Remove only osu! video events (event type 1) from a .osu file. */
export const stripVideoEventsFromOsu = (text: string) => {
  const lines = text.split("\n");
  let inEvents = false;
  let changed = false;

  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (/^\[[^\]]+\]$/.test(trimmed)) {
      inEvents = trimmed.toLowerCase() === "[events]";
      continue;
    }
    if (inEvents && /^\s*1\s*,/.test(lines[index])) {
      lines[index] = "";
      changed = true;
    }
  }

  return changed ? lines.join("\n") : text;
};

const readEntries = (zip: Buffer): ZipEntry[] => {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i -= 1) {
    if (i + 22 <= zip.length && zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Invalid beatmap archive");

  const count = zip.readUInt16LE(eocd + 10);
  const centralOffset = zip.readUInt32LE(eocd + 16);
  if (count === 0xffff || centralOffset === 0xffffffff) {
    throw new Error("ZIP64 beatmap archives are not supported");
  }

  let position = centralOffset;
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    if (position + 46 > zip.length || zip.readUInt32LE(position) !== 0x02014b50) {
      throw new Error("Invalid beatmap archive entry");
    }
    const nameLength = zip.readUInt16LE(position + 28);
    const extraLength = zip.readUInt16LE(position + 30);
    const commentLength = zip.readUInt16LE(position + 32);
    const name = zip.subarray(position + 46, position + 46 + nameLength).toString("utf8");

    entries.push({
      name,
      flags: zip.readUInt16LE(position + 8),
      method: zip.readUInt16LE(position + 10),
      time: zip.readUInt16LE(position + 12),
      date: zip.readUInt16LE(position + 14),
      crc: zip.readUInt32LE(position + 16),
      compressedSize: zip.readUInt32LE(position + 20),
      uncompressedSize: zip.readUInt32LE(position + 24),
      localHeaderOffset: zip.readUInt32LE(position + 42),
      internalAttrs: zip.readUInt16LE(position + 36),
      externalAttrs: zip.readUInt32LE(position + 38),
    });
    position += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
};

const extractEntry = (zip: Buffer, entry: ZipEntry) => {
  const offset = entry.localHeaderOffset;
  if (offset + 30 > zip.length || zip.readUInt32LE(offset) !== 0x04034b50) {
    throw new Error("Invalid beatmap archive entry");
  }
  const nameLength = zip.readUInt16LE(offset + 26);
  const extraLength = zip.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const data = zip.subarray(start, start + entry.compressedSize);
  if (data.length !== entry.compressedSize) throw new Error("Truncated beatmap archive");
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) return zlib.inflateRawSync(data);
  throw new Error("Unsupported compression in beatmap archive");
};

const buildStoredZip = (entries: OutputEntry[]) => {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, "utf8");
    const flags = entry.flags & (1 << 11); // keep UTF-8, drop data-descriptor bit
    const crc = crc32(entry.data);

    const local = Buffer.alloc(30 + nameBuffer.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(entry.time, 10);
    local.writeUInt16LE(entry.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(entry.data.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuffer.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuffer.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(entry.time, 12);
    central.writeUInt16LE(entry.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(entry.internalAttrs, 36);
    central.writeUInt32LE(entry.externalAttrs, 38);
    central.writeUInt32LE(offset, 42);
    nameBuffer.copy(central, 46);

    localParts.push(local, entry.data);
    centralParts.push(central);
    offset += local.length + entry.data.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
};

export type BeatmapArchiveDifficulty = {
  name: string;
  data: Buffer;
};

/** Read one difficulty straight from a downloaded .osz before osu! imports it. */
export const readBeatmapFromArchive = async (
  oszPath: string,
  beatmapId?: number,
  version?: string,
): Promise<BeatmapArchiveDifficulty | undefined> => {
  const zip = await fs.promises.readFile(oszPath);
  const entries = readEntries(zip);
  let versionOnlyMatch: BeatmapArchiveDifficulty | undefined;

  for (const entry of entries) {
    if (!/\.osu$/i.test(normalizedName(entry.name))) continue;

    const data = extractEntry(zip, entry);
    if ((crc32(data) >>> 0) !== (entry.crc >>> 0)) {
      throw new Error(`Corrupt file in beatmap archive: ${entry.name}`);
    }

    const content = data.toString("utf8");
    const idMatch = /^BeatmapID:\s*(\d+)\s*$/m.exec(content);
    const versionMatch = /^Version:\s*(.*)$/m.exec(content);
    const idMatches = !!idMatch && !!beatmapId && Number(idMatch[1]) === beatmapId;
    const versionMatches = !!versionMatch && !!version &&
      versionMatch[1].trim() === version.trim();

    if (idMatches) return { name: entry.name, data };
    if (versionMatches && !versionOnlyMatch) versionOnlyMatch = { name: entry.name, data };
  }

  return versionOnlyMatch;
};

/**
 * The download worker sometimes saves the raw multipart/form-data response as
 * the .osz file. Unwrap it in place so osu! and the video stripper see a zip.
 * Returns true only when the file was changed.
 */
export const normalizeBeatmapArchive = async (oszPath: string): Promise<boolean> => {
  let buffer: Buffer;
  try {
    buffer = await fs.promises.readFile(oszPath);
  } catch {
    return false;
  }

  const head = buffer.subarray(0, 4096).toString("latin1");
  if (!head.startsWith("--") || !/Content-Disposition:\s*form-data/i.test(head)) return false;

  const boundaryEnd = head.indexOf("\r\n");
  if (boundaryEnd < 0) return false;
  const boundary = head.slice(2, boundaryEnd);
  if (!boundary || /[^\x20-\x7e]/.test(boundary)) return false;

  const headerEnd = buffer.indexOf("\r\n\r\n");
  if (headerEnd < 0) return false;
  const dataStart = headerEnd + 4;
  const finalBoundary = Buffer.from(`\r\n--${boundary}--`, "latin1");
  const dataEnd = buffer.lastIndexOf(finalBoundary);
  if (dataEnd <= dataStart) return false;

  const payload = buffer.subarray(dataStart, dataEnd);
  if (payload.subarray(0, 4).toString("hex") !== "504b0304") return false;

  const tmpPath = `${oszPath}.bbd-unwrap.tmp`;
  try {
    await fs.promises.writeFile(tmpPath, payload);
    await fs.promises.rename(tmpPath, oszPath);
    return true;
  } catch {
    return false;
  } finally {
    await fs.promises.unlink(tmpPath).catch(() => undefined);
  }
};

/**
 * Rewrite a downloaded .osz without video files and without osu! video events.
 * Returns true only when the archive was changed.
 */
export const stripVideoFromArchive = async (oszPath: string): Promise<boolean> => {
  let zip: Buffer;
  try {
    zip = await fs.promises.readFile(oszPath);
  } catch {
    return false;
  }

  let entries: ZipEntry[];
  try {
    entries = readEntries(zip);
  } catch (error) {
    console.error("Could not read beatmap archive for video removal", oszPath, error);
    return false;
  }

  const output: OutputEntry[] = [];
  let changed = false;

  for (const entry of entries) {
    if (isVideoFile(entry.name)) {
      changed = true;
      continue;
    }

    let data: Buffer;
    try {
      data = extractEntry(zip, entry);
    } catch (error) {
      console.error("Could not extract beatmap archive entry", entry.name, error);
      return false;
    }

    if (/\.osu$/i.test(normalizedName(entry.name))) {
      const text = data.toString("utf8");
      const stripped = stripVideoEventsFromOsu(text);
      if (stripped !== text) {
        data = Buffer.from(stripped, "utf8");
        changed = true;
      }
    }

    output.push({
      name: entry.name,
      data,
      flags: entry.flags,
      time: entry.time,
      date: entry.date,
      internalAttrs: entry.internalAttrs,
      externalAttrs: entry.externalAttrs,
    });
  }

  if (!changed) return false;

  const tmpPath = `${oszPath}.no-video.tmp`;
  try {
    await fs.promises.writeFile(tmpPath, buildStoredZip(output));
    await fs.promises.copyFile(tmpPath, oszPath);
    return true;
  } catch (error) {
    console.error("Failed to write no-video beatmap archive", oszPath, error);
    return false;
  } finally {
    await fs.promises.unlink(tmpPath).catch(() => undefined);
  }
};

/**
 * Extract a downloaded .osz into an osu! Songs folder. Used when a map must be
 * playable immediately instead of waiting for osu!'s own importer.
 */
export const extractBeatmapArchiveToFolder = async (
  oszPath: string,
  targetDir: string,
): Promise<void> => {
  const zip = await fs.promises.readFile(oszPath);
  const entries = readEntries(zip);
  const staging = `${targetDir}.bbd-stage-${Date.now()}-${process.pid}`;
  await fs.promises.rm(staging, { recursive: true, force: true });
  await fs.promises.mkdir(staging, { recursive: true });

  try {
    for (const entry of entries) {
      const clean = normalizedName(entry.name)
        .replace(/^\/+/, "")
        .replace(/^[A-Za-z]:/, "");
      if (clean.endsWith("/")) continue;

      const parts = clean.split("/").filter((part) => part && part !== "." && part !== "..");
      if (!parts.length || parts.some((part) => part.includes("\0"))) {
        throw new Error("Invalid path in beatmap archive.");
      }

      const data = extractEntry(zip, entry);
      if ((crc32(data) >>> 0) !== (entry.crc >>> 0)) {
        throw new Error(`Corrupt file in beatmap archive: ${parts.join("/")}`);
      }

      const outputPath = path.join(staging, ...parts);
      if (!outputPath.startsWith(staging + path.sep)) {
        throw new Error("Invalid path in beatmap archive.");
      }
      await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
      await fs.promises.writeFile(outputPath, data);
    }
    try {
      await fs.promises.rename(staging, targetDir);
    } catch (error: any) {
      // osu! may already have made a partial folder for the set. Merge into it
      // instead of restarting the game just to import the same files.
      if (!error || (error.code !== "EEXIST" && error.code !== "EPERM" && error.code !== "EACCES")) {
        throw error;
      }
      const copyRecursive = async (src: string, dest: string) => {
        await fs.promises.mkdir(dest, { recursive: true });
        const entries = await fs.promises.readdir(src, { withFileTypes: true });
        for (const entry of entries) {
          const srcPath = path.join(src, entry.name);
          const destPath = path.join(dest, entry.name);
          if (entry.isDirectory()) {
            await copyRecursive(srcPath, destPath);
          } else {
            await fs.promises.copyFile(srcPath, destPath);
          }
        }
      };
      await copyRecursive(staging, targetDir);
      await fs.promises.rm(staging, { recursive: true, force: true });
    }
  } catch (error) {
    await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
};
