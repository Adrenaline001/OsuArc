import axios from "axios";
import crypto from "crypto";
import fs from "fs";
import path from "path";

/**
 * Download a release asset with several parallel range requests.
 *
 * A single TCP connection to GitHub's release CDN can end up on a throttled
 * flow (we measured 0.28 MB/s versus 9-11 MB/s from the same machine on the
 * same IP), which made the in-app updater crawl. Splitting the file into
 * byte ranges downloads from several flows at once, and a chunk that is
 * unexpectedly slow or stalls is restarted on a fresh connection.
 */

export interface AssetDownloadProgress {
  received: number;
  total: number;
  percent: number;
}

export interface AssetDownloadOptions {
  /** Known asset size in bytes (0/undefined = probe with a HEAD request). */
  size?: number;
  /** Parallel range requests. Defaults to 6. */
  connections?: number;
  /** Retries per chunk for stalls / throttled flows. Defaults to 5. */
  retries?: number;
  /** Throttled progress callback (about 8 times per second). */
  onProgress?: (progress: AssetDownloadProgress) => void;
}

export interface AssetDownloadResult {
  ok: boolean;
  /** `sha256:<hex>` of the assembled file. */
  digest?: string;
  size?: number;
  message?: string;
}

interface ChunkOutcome {
  ok: boolean;
  bytes?: number;
  message?: string;
  retryable?: boolean;
}

interface AssembledOutcome {
  ok: boolean;
  digest?: string;
  size?: number;
  message?: string;
}

interface SimpleOutcome {
  ok: boolean;
  message?: string;
}

const MB = 1024 * 1024;
/** Files smaller than this are not worth splitting. */
const PARALLEL_THRESHOLD = 8 * MB;
/** Don't split a file into chunks smaller than this. */
const MIN_CHUNK = 4 * MB;
const MAX_CONNECTIONS = 8;
/** A chunk with no data for this long is treated as stalled. */
const STALL_MS = 8000;
/** Look at recent throughput over a window this long... */
const SLOW_WINDOW_MS = 12000;
/** ...and give up on a flow that stays below this rate (bytes per ms == MB/s). */
const SLOW_RATE_MB_PER_MS = 0.08;
const PROGRESS_INTERVAL_MS = 120;

const requestHeaders = {
  "User-Agent": "osuarc-updater",
};

const rmQuiet = async (file: string) => {
  await fs.promises.rm(file, { force: true }).catch(() => undefined);
};

const bytesOnDisk = (file: string) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
};

const probeSize = async (url: string): Promise<number> => {
  try {
    const res = await axios.head(url, {
      headers: requestHeaders,
      maxRedirects: 5,
      timeout: 20000,
      validateStatus: () => true,
    });
    return Number(res.headers["content-length"]) || 0;
  } catch {
    return 0;
  }
};

interface Chunk {
  start: number;
  end: number;
  file: string;
}

/**
 * One range request, appended to the chunk's part file. When a retry happens
 * the request resumes after the bytes already on disk, so a throttled flow
 * only costs the time it wasted, not the whole chunk.
 */
const downloadChunk = (
  url: string,
  chunk: Chunk,
  onBytes: (chunkBytes: number) => void,
) => new Promise<ChunkOutcome>((resolve) => {
  const already = bytesOnDisk(chunk.file);
  const start = chunk.start + already;
  const end = chunk.end;
  if (start > end) {
    return resolve({ ok: true, bytes: already });
  }

  let settled = false;
  let bytes = 0;
  let lastDataAt = Date.now();
  let stream: any;
  let writer: fs.WriteStream | undefined;
  let watchdog: NodeJS.Timeout | undefined;
  let windowAt = 0;
  let windowBytes = 0;

  const finish = (result: ChunkOutcome) => {
    if (settled) return;
    settled = true;
    if (watchdog) clearInterval(watchdog);
    try { stream?.destroy?.(); } catch { /* ignore */ }
    if (!writer || result.ok) return resolve(result);
    // Flush what we have before the retry reads the part file again.
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      resolve(result);
    };
    writer.once("close", once);
    writer.once("error", once);
    try { writer.end(); } catch { once(); }
  };

  axios
    .get(url, {
      responseType: "stream",
      headers: { ...requestHeaders, Range: `bytes=${start}-${end}` },
      maxRedirects: 5,
      timeout: 30000,
      maxContentLength: Number.POSITIVE_INFINITY,
      maxBodyLength: Number.POSITIVE_INFINITY,
      decompress: false,
      validateStatus: () => true,
    })
    .then((res) => {
      if (res.status === 416) {
        res.data?.resume?.();
        return finish({ ok: false, message: "The release server rejected the requested byte range.", retryable: false });
      }
      if (res.status !== 206) {
        res.data?.resume?.();
        return finish({
          ok: false,
          message: res.status === 200
            ? "The release server ignored the byte range request."
            : `The release server returned HTTP ${res.status}.`,
          retryable: res.status === 200,
        });
      }
      if (settled) {
        res.data?.destroy?.();
        return;
      }

      stream = res.data;
      writer = fs.createWriteStream(chunk.file, { flags: "a" });
      writer.on("error", (error) => finish({ ok: false, message: error.message, retryable: true }));
      writer.on("drain", () => stream?.resume?.());

      stream.on("data", (data: Buffer | string) => {
        if (settled) return;
        const buffer = typeof data === "string" ? Buffer.from(data) : data;
        bytes += buffer.length;
        lastDataAt = Date.now();
        if (!windowAt) windowAt = lastDataAt;
        windowBytes += buffer.length;
        onBytes(buffer.length);
        // Backpressure: pause the socket while the disk catches up.
        if (writer && !writer.write(buffer)) stream?.pause?.();
      });
      stream.on("error", (error: Error) => finish({ ok: false, message: error.message, retryable: true }));
      stream.on("end", () => {
        if (!writer) return finish({ ok: false, message: "Download stream ended unexpectedly.", retryable: true });
        writer.end(() => {
          const expected = end - start + 1;
          if (bytes !== expected) {
            return finish({ ok: false, message: `Short read (${bytes}/${expected} bytes).`, retryable: true });
          }
          finish({ ok: true, bytes: already + bytes });
        });
      });

      watchdog = setInterval(() => {
        const now = Date.now();
        if (now - lastDataAt > STALL_MS) {
          return finish({ ok: false, message: "The download stalled.", retryable: true });
        }
        if (!windowAt) return;
        const span = now - windowAt;
        if (span < SLOW_WINDOW_MS) return;
        const rate = windowBytes / span;
        windowAt = now;
        windowBytes = 0;
        if (rate < SLOW_RATE_MB_PER_MS) {
          return finish({ ok: false, message: "The connection was too slow.", retryable: true });
        }
      }, 1000);
    })
    .catch((error: any) => {
      const transient = !error?.response || Number(error?.response?.status) >= 500;
      finish({ ok: false, message: error?.message || "Download request failed.", retryable: transient });
    });
});

const downloadChunks = async (
  url: string,
  chunks: Chunk[],
  retries: number,
  onBytes: (n: number) => void,
): Promise<ChunkOutcome> => {
  let failure: { message: string; retryable: boolean } | undefined;

  const run = async (chunk: Chunk) => {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (failure) return;
      const result = await downloadChunk(url, chunk, (n) => onBytes(n));
      if (result.ok) return;
      if (!result.retryable) {
        failure = { message: result.message || "The download failed.", retryable: false };
        return;
      }
      if (attempt === retries) {
        failure = { message: result.message || "The download failed.", retryable: true };
        return;
      }
      // Give the replacement connection a moment to land on a healthy flow;
      // the retry resumes after the bytes already on disk.
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };

  await Promise.all(chunks.map(run));
  return failure ? { ok: false, ...failure } : { ok: true };
};

const hashFile = (file: string) => new Promise<string>((resolve, reject) => {
  const hash = crypto.createHash("sha256");
  const input = fs.createReadStream(file);
  input.on("data", (data) => hash.update(data));
  input.on("end", () => resolve(`sha256:${hash.digest("hex")}`));
  input.on("error", reject);
});

const assemble = async (
  chunks: Chunk[],
  dest: string,
): Promise<AssembledOutcome> => {
  const out = fs.createWriteStream(dest, { flags: "w" });
  const hash = crypto.createHash("sha256");
  let size = 0;

  try {
    for (const chunk of chunks) {
      await new Promise<void>((resolve, reject) => {
        const input = fs.createReadStream(chunk.file);
        input.on("data", (data: Buffer) => {
          hash.update(data);
          size += data.length;
        });
        input.on("error", reject);
        input.on("end", () => resolve());
        input.pipe(out, { end: false });
      });
    }
    await new Promise<void>((resolve, reject) => {
      out.end(() => resolve());
      out.on("error", reject);
    });
  } catch (error: any) {
    try { out.destroy(); } catch { /* ignore */ }
    return { ok: false, message: error?.message || "Could not assemble the downloaded file." };
  }

  return { ok: true, digest: `sha256:${hash.digest("hex")}`, size };
};

/** Single-connection fallback (server without range support, tiny files). */
const downloadSingle = (
  url: string,
  dest: string,
  onBytes: (n: number) => void,
): Promise<SimpleOutcome> => new Promise((resolve) => {
  let settled = false;
  const finish = (result: SimpleOutcome) => {
    if (settled) return;
    settled = true;
    resolve(result);
  };

  axios
    .get(url, {
      responseType: "stream",
      headers: requestHeaders,
      maxRedirects: 5,
      timeout: 30000,
      maxContentLength: Number.POSITIVE_INFINITY,
      maxBodyLength: Number.POSITIVE_INFINITY,
      decompress: false,
      validateStatus: () => true,
    })
    .then((res) => {
      if (res.status !== 200) {
        res.data?.resume?.();
        return finish({ ok: false, message: `The release server returned HTTP ${res.status}.` });
      }
      const stream: any = res.data;
      const writer = fs.createWriteStream(dest, { flags: "w" });
      writer.on("error", (error) => finish({ ok: false, message: error.message }));
      writer.on("drain", () => stream.resume?.());
      stream.on("data", (chunk: Buffer | string) => {
        const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        onBytes(buffer.length);
        // Backpressure: pause the socket while the disk catches up.
        if (!writer.write(buffer)) stream.pause?.();
      });
      stream.on("error", (error: Error) => finish({ ok: false, message: error.message }));
      stream.on("end", () => writer.end(() => finish({ ok: true })));
    })
    .catch((error: any) => finish({ ok: false, message: error?.message || "Download request failed." }));
});

export const downloadAsset = async (
  url: string,
  dest: string,
  options: AssetDownloadOptions = {},
): Promise<AssetDownloadResult> => {
  const retries = Math.max(0, options.retries ?? 5);
  const total = options.size && options.size > 0 ? options.size : await probeSize(url);
  const partsDir = path.dirname(dest);
  await fs.promises.mkdir(partsDir, { recursive: true });

  let lastEmit = 0;
  let received = 0;
  let chunks: Chunk[] = [];
  const emit = (force = false) => {
    if (!options.onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmit < PROGRESS_INTERVAL_MS) return;
    lastEmit = now;
    // Read part sizes so retried chunks don't double-count.
    const written = chunks.length ? chunks.reduce((sum, chunk) => sum + bytesOnDisk(chunk.file), 0) : received;
    const shown = total > 0 ? Math.min(written, total) : written;
    options.onProgress({
      received: shown,
      total,
      percent: total > 0 ? Math.min(99, Math.floor((shown / total) * 100)) : 0,
    });
  };
  const onBytes = (n: number) => {
    received += n;
    emit();
  };

  const runSingle = async (): Promise<AssetDownloadResult> => {
    const single = await downloadSingle(url, dest, (n) => {
      received += n;
      if (options.onProgress && total > 0) {
        emit();
      }
    });
    if (!single.ok) {
      await rmQuiet(dest);
      return { ok: false, message: single.message };
    }
    const digest = await hashFile(dest).catch(() => "");
    return { ok: true, digest: digest || undefined, size: bytesOnDisk(dest) };
  };

  if (!total || total < PARALLEL_THRESHOLD) {
    return runSingle();
  }

  const requested = Math.min(Math.max(2, options.connections ?? 6), MAX_CONNECTIONS);
  const count = Math.max(1, Math.min(requested, Math.floor(total / MIN_CHUNK) || 1));
  const chunkSize = Math.ceil(total / count);

  chunks = Array.from({ length: count }, (_, index) => {
    const start = index * chunkSize;
    return {
      start,
      end: Math.min(total - 1, start + chunkSize - 1),
      file: `${dest}.part${index}`,
    };
  });

  // Fresh parts every run: a stale part from an older release would corrupt
  // the assembled installer.
  await Promise.all(chunks.map((chunk) => rmQuiet(chunk.file)));
  emit(true);
  const result = await downloadChunks(url, chunks, retries, onBytes);

  if (!result.ok) {
    await Promise.all(chunks.map((chunk) => rmQuiet(chunk.file)));
    await rmQuiet(dest);
    // Some servers ignore Range headers; fall back to a single stream.
    if (/ignored the byte range/i.test(result.message || "")) {
      chunks = [];
      received = 0;
      return runSingle();
    }
    return { ok: false, message: result.message };
  }

  const assembled = await assemble(chunks, dest);
  await Promise.all(chunks.map((chunk) => rmQuiet(chunk.file)));
  if (!assembled.ok) {
    await rmQuiet(dest);
    return { ok: false, message: assembled.message };
  }
  if ((assembled.size || 0) !== total) {
    await rmQuiet(dest);
    return { ok: false, message: "The downloaded installer was incomplete." };
  }

  const finalSize = assembled.size || 0;
  if (options.onProgress) {
    options.onProgress({ received: finalSize, total: finalSize, percent: 100 });
  }
  return { ok: true, digest: assembled.digest, size: finalSize };
};
