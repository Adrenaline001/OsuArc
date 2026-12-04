import fs from "fs";
import { getLazerBeatmapSetIds } from "./lazerRealm";
import { getOsuClientMode, getSongsFolder, getLazerOsuPath } from "./settings";

export let beatmapIds: Set<number> = new Set();

export const loadBeatmaps = async () => {
  const mode = await getOsuClientMode();
  if (mode === "lazer") {
    try {
      const lazerPath = await getLazerOsuPath();
      if (!lazerPath) { beatmapIds = new Set(); return; }
      const ids = await getLazerBeatmapSetIds(lazerPath);
      beatmapIds = new Set(ids.filter((id) => Number.isFinite(id) && id > 0));
    } catch (err) {
      console.log("loadBeatmaps lazer error", err);
      beatmapIds = new Set();
    }
    return;
  }

  const songsPath = await getSongsFolder();
  if (!songsPath) {
    beatmapIds = new Set();
    return;
  }

  try {
    const dir = await fs.promises.readdir(songsPath);
    const ids = dir.map((file) => {
      const number = /^\d+/.exec(file);
      return number ? parseInt(number[0]) : 0;
    });
    beatmapIds = new Set(ids.filter((id) => id > 0));
  } catch(err) {
    console.log(err)
    beatmapIds = new Set();
  }
};
