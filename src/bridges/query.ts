import {
  ipcRenderer,
} from "electron";
import { BeatmapDetails, DownloadDetails, QueryOrder } from "../models/api";
import { Node } from "../models/filter";
import { MetricsV2 } from "../models/metrics";
import { handleGenericError } from "./main";

export interface OsuHomeBeatmap {
  setId: number;
  title: string;
  artist: string;
  creator: string;
  cover: string;
  stars: number;
  playCount: number;
  favouriteCount: number;
  lastUpdated: string;
  status: string;
}

export const handleQuery = async (node: Node, limit?: number, order?: QueryOrder, collectorCategory?: string, force = false) => {
  try {
    const res = (await ipcRenderer.invoke(
      "query",
      node,
      limit,
      order,
      collectorCategory,
      force
    )) as DownloadDetails;
    return res;
  } catch (e) {
    return handleGenericError(e);
  }
};

export const handleGetBeatmapDetails = async (page: number, pageSize: number) => {
  try {
    const res = (await ipcRenderer.invoke(
      "get-beatmap-details",
      page,
      pageSize
    )) as BeatmapDetails[];
    return res;
  } catch (e) {
    return handleGenericError(e);
  }
}

export const handleGetMissingBeatmapSetIds = async (
  ownedSetIds: number[],
  cursor: number,
  limit = 60,
) => {
  try {
    return await ipcRenderer.invoke(
      "get-missing-beatmap-set-ids",
      ownedSetIds,
      cursor,
      limit,
    ) as { setIds: number[]; nextCursor: number; hasMore: boolean; scanned: number };
  } catch (e) {
    return {
      setIds: [],
      nextCursor: cursor,
      hasMore: false,
      scanned: cursor,
      error: handleGenericError(e),
    };
  }
};

export const handleGetBeatmapDetailsBySetIds = async (setIds: number[]) => {
  try {
    return (await ipcRenderer.invoke(
      "get-beatmap-details-by-set-ids",
      setIds,
    )) as BeatmapDetails[];
  } catch (e) {
    return handleGenericError(e);
  }
};

export const handleGetBeatmapSetVideos = (setIds: number[]) =>
  ipcRenderer.invoke("get-beatmap-set-videos", setIds) as Promise<Record<string, boolean>>;

export interface BeatmapPpInfo {
  minPp: number | null;
  maxPp: number | null;
  minStars: number | null;
  maxStars: number | null;
  rated: number;
  total: number;
}

export interface BeatmapExactPpInfo {
  pp: number | null;
  stars: number | null;
}

export const handleGetBeatmapPp = (setIds: number[], mods = "NM") =>
  ipcRenderer.invoke("get-beatmap-pp", setIds, mods) as Promise<Record<string, BeatmapPpInfo>>;

export const handleGetBeatmapPpAll = (beatmapIds: number[], force = false) =>
  ipcRenderer.invoke("get-beatmap-pp-all", beatmapIds, force) as Promise<Record<string, Record<string, BeatmapExactPpInfo>>>;

export interface BeatmapCalcInfo {
  pp: number | null;
  stars: number | null;
}

export const handleGetAccuracyPp = (beatmapId: number, accuracy: number, mods = "NM") =>
  ipcRenderer.invoke("get-accuracy-pp", beatmapId, accuracy, mods) as Promise<number | BeatmapCalcInfo | null>;

export const handleGetOsuHomeMaps = () => ipcRenderer.invoke("get-osu-home-maps") as Promise<{
  popular: OsuHomeBeatmap[];
  played: OsuHomeBeatmap[];
  recent: OsuHomeBeatmap[];
}>;

export const handleGetOsuProfile = async (force = false, mode = 0): Promise<import("../app/ipc/osuProfile").OsuProfileResult> => {
  try {
    return await ipcRenderer.invoke("get-osu-profile", force, mode);
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return { ok: false, error: raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "") };
  }
};

export const handleGetBeatmapPlayRanks = async (
  beatmapIds: number[],
  mode = 0,
): Promise<import("../app/ipc/osuProfile").BeatmapPlayRanksResult> => {
  try {
    return await ipcRenderer.invoke("get-beatmap-play-ranks", beatmapIds, mode);
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return { ok: false, error: raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, "") };
  }
};

export const handleGetMetrics = () => ipcRenderer.invoke("get-metrics") as Promise<[boolean, MetricsV2]>
