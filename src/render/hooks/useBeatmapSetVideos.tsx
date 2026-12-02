import { useEffect, useMemo, useState } from "react";

type VideoMap = Record<number, boolean>;

const videoCache = new Map<number, boolean>();
const pendingByKey = new Map<string, Promise<Record<number, boolean>>>();

const cleanIds = (setIds: number[]) =>
  Array.from(new Set(
    (Array.isArray(setIds) ? setIds : [])
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0),
  ));

const cachedValues = (ids: number[]): VideoMap => {
  const out: VideoMap = {};
  for (const id of ids) {
    if (videoCache.has(id)) out[id] = videoCache.get(id) as boolean;
  }
  return out;
};

/**
 * Batch video detection for the maps currently on screen. Results are cached
 * for the session, and duplicate/overlapping requests share one IPC call.
 */
export const useBeatmapSetVideos = (setIds: number[]): VideoMap => {
  const ids = useMemo(() => cleanIds(setIds), [setIds]);
  const key = useMemo(() => ids.join(","), [ids]);
  const [values, setValues] = useState<VideoMap>(() => cachedValues(cleanIds(setIds)));

  useEffect(() => {
    let alive = true;
    const nextIds = key ? key.split(",").map(Number) : [];
    const fromCache = cachedValues(nextIds);
    setValues((previous) => ({ ...previous, ...fromCache }));

    const missing = nextIds.filter((id) => !videoCache.has(id));
    if (!missing.length) return () => { alive = false; };

    const resolveUnavailable = () => {
      const resolved: VideoMap = {};
      for (const id of missing) {
        videoCache.set(id, false);
        resolved[id] = false;
      }
      return resolved;
    };

    // Older running builds do not expose this bridge yet; never throw from an
    // effect, and simply keep the control hidden until the app is restarted.
    const getVideos = window.electron.getBeatmapSetVideos;
    if (typeof getVideos !== "function") {
      const resolved = resolveUnavailable();
      setValues((previous) => ({ ...previous, ...resolved }));
      return () => { alive = false; };
    }

    const missingKey = missing.join(",");
    let pending = pendingByKey.get(missingKey);
    if (!pending) {
      pending = Promise.resolve()
        .then(() => getVideos(missing))
        .then((result) => {
          const resolved: VideoMap = {};
          for (const id of missing) {
            const value = result?.[String(id)] === true;
            videoCache.set(id, value);
            resolved[id] = value;
          }
          return resolved;
        })
        .catch(() => resolveUnavailable())
        .finally(() => pendingByKey.delete(missingKey));
      pendingByKey.set(missingKey, pending);
    }

    void pending.then((resolved) => {
      if (alive) setValues((previous) => ({ ...previous, ...resolved }));
    });

    return () => { alive = false; };
  }, [key]);

  return values;
};
