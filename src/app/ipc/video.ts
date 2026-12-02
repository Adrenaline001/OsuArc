import axios from "axios";
import type { E } from "./main";

const OSU_PAGE_BASE = "https://osu.ppy.sh/beatmapsets";
const REQUEST_HEADERS = {
  "User-Agent": "osuarc/1.3.0",
  Accept: "text/html",
};
const VIDEO_FIELD = /"video"\s*:\s*(true|false)/;
const VIDEO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

type CachedVideo = { at: number; value: boolean };

const videoCache = new Map<number, CachedVideo>();
const videoInFlight = new Map<number, Promise<boolean>>();

const fetchVideoFlag = async (setId: number): Promise<boolean> => {
  const pending = videoInFlight.get(setId);
  if (pending) return pending;

  const request = (async () => {
    try {
      const res = await axios.get<string>(`${OSU_PAGE_BASE}/${setId}`, {
        headers: REQUEST_HEADERS,
        timeout: 15000,
        responseType: "text",
        maxContentLength: 5 * 1024 * 1024,
      });
      const match = VIDEO_FIELD.exec(res.data || "");
      const value = match ? match[1] === "true" : false;
      videoCache.set(setId, { at: Date.now(), value });
      return value;
    } catch {
      // Unknown sets (deleted/unavailable) should not keep showing the picker.
      videoCache.set(setId, { at: Date.now(), value: false });
      return false;
    }
  })().finally(() => videoInFlight.delete(setId));

  videoInFlight.set(setId, request);
  return request;
};

/**
 * Read osu!'s public beatmapset page for its top-level `video` field. This is
 * the only reliable pre-download source; the filter/details APIs omit it.
 */
export const handleGetBeatmapSetVideos = async (
  _event: E,
  setIds: number[],
): Promise<Record<string, boolean>> => {
  const ids = Array.from(new Set(
    (Array.isArray(setIds) ? setIds : [])
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0),
  )).slice(0, 80);

  const result: Record<string, boolean> = {};
  const missing: number[] = [];
  for (const id of ids) {
    const cached = videoCache.get(id);
    if (cached && Date.now() - cached.at < VIDEO_CACHE_TTL_MS) {
      result[String(id)] = cached.value;
    } else {
      missing.push(id);
    }
  }

  if (missing.length) {
    // Four pages at a time keeps the UI responsive without hammering osu!.
    for (let index = 0; index < missing.length; index += 4) {
      const chunk = missing.slice(index, index + 4);
      const values = await Promise.all(chunk.map(fetchVideoFlag));
      chunk.forEach((id, position) => {
        result[String(id)] = values[position];
      });
    }
  }

  return result;
};

export const clearVideoCaches = () => {
  videoCache.clear();
  // In-flight requests still resolve safely; do not clear their promises.
};




