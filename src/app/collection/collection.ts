import settings from "electron-settings";
import { cloneDeep } from "lodash";
import { readCollections, writeCollections } from "./parse";
import axios from "axios";
import { serverUri } from "../ipc/main";
import { BeatmapHashMap } from "../../models/api";
import { beatmapIds, loadBeatmaps } from "../beatmaps";
import { getOsuClientMode } from "../settings";

export const addCollection = async (hashes: string[], name: string) => {
  const mode = await getOsuClientMode();
  if (mode === "lazer") {
    throw new Error("Creating osu! collections in osu!lazer is not supported yet. Switch to osu!stable to add collections to collection.db.");
  }
  const osuPath = await settings.get("path") as string;
  const backup = await readCollections(osuPath)
  const newCollections = cloneDeep(backup)

  newCollections.collections.push({
    name,
    numberMaps: hashes.length,
    hashes,
  });
  newCollections.numberCollections++;
  try {
    await writeCollections(osuPath, newCollections);
    const testWrite = await readCollections(osuPath);
    if (testWrite.numberCollections !== newCollections.numberCollections) {
      throw new Error("The new collection was not written correctly.");
    }
  } catch (error) {
    try {
      await writeCollections(osuPath, backup);
    } catch (restoreError) {
      throw new Error(`Could not create the osu! collection or restore its backup: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`);
    }
    throw new Error(`Could not create the osu! collection: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export const checkCollections = async () => {
  const mode = await getOsuClientMode();
  if (mode === "lazer") {
    return { ids: [], totalSize: 0, unsupported: true, message: "Checking osu!stable collection.db is not available in osu!lazer mode." };
  }
  const osuPath = await settings.get("path") as string;
  const collections = await readCollections(osuPath)

  const collectionMapHashes = new Set<string>()

  for (const collection of collections.collections) {
    for (const hash of collection.hashes) {
      collectionMapHashes.add(hash)
    }
  }

  const data = (await axios.get<BeatmapHashMap>(`${serverUri}/v2/hashMap`)).data
  const serverHashes = new Map<string, [number, number]>(Object.entries(data))
  const missing: number[] = []
  let totalSize = 0;
  await loadBeatmaps()

  const ownedSetIds = new Set(beatmapIds)

  collectionMapHashes.forEach(hash => {
    if (serverHashes.has(hash)) {
      const [setId, size] = serverHashes.get(hash) ?? [0, 0];

      if (setId && !ownedSetIds.has(setId)) {
        ownedSetIds.add(setId)
        missing.push(setId)
        totalSize += size
      }
    }
  })

  return { ids: missing, totalSize }
}
