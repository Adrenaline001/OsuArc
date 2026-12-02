import { app } from "electron";
import fs from "fs";
import path from "path";

// The full pool is deliberately not imported into the renderer bundle. The
// main process reads it only when Farm Finder asks for it, and re-reads it if
// the generated index changes on disk.
let cachedPath = "";
let cachedMtimeMs = 0;
let cachedData: unknown = null;

const candidatePaths = () => {
  const paths = [
    process.resourcesPath ? path.join(process.resourcesPath, "farm-index.json") : "",
    path.join(app.getAppPath(), "src", "assets", "farm-index.json"),
    path.resolve(__dirname, "..", "..", "src", "assets", "farm-index.json"),
  ];
  return paths.filter(Boolean);
};

export const handleGetFarmIndex = async () => {
  const existing = candidatePaths().find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
  if (!existing) {
    throw new Error("Farm index is missing from the app resources.");
  }

  try {
    const stats = fs.statSync(existing);
    if (cachedData !== null && cachedPath === existing && cachedMtimeMs === stats.mtimeMs) {
      return cachedData;
    }
    const parsed = JSON.parse(fs.readFileSync(existing, "utf8"));
    cachedPath = existing;
    cachedMtimeMs = stats.mtimeMs;
    cachedData = parsed;
    return parsed;
  } catch (error: any) {
    throw new Error(`Could not load farm index: ${error?.message || error}`);
  }
};
