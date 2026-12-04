import { execFile } from "child_process";
import { app } from "electron";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const getProbeDir = () => {
  try {
    return path.join(app.getPath("userData"), "lazer-realm-probe");
  } catch {
    return path.join(process.env.LOCALAPPDATA || os.tmpdir(), "osuarc-lazer-probe");
  }
};

const resolveRealmModulePath = () => {
  const candidates: string[] = [];
  try { candidates.push(require.resolve("realm")); } catch {}
  try { candidates.push(path.join(process.resourcesPath, "app.asar.unpacked", "node_modules", "realm")); } catch {}
  try { candidates.push(path.join(path.dirname(process.execPath), "resources", "app.asar.unpacked", "node_modules", "realm")); } catch {}
  try { candidates.push(path.join(app.getAppPath(), "node_modules", "realm")); } catch {}
  for (const c of candidates) {
    try { if (c && fs.existsSync(c)) return c; } catch {}
  }
  return "";
};

const HELPER_SRC = (realmModulePath: string) => `const Realm = require(process.env.OSUARC_REALM_PATH || ${JSON.stringify(realmModulePath)});
const action = process.argv[2];
const dbPath = process.argv[3];
(async () => {
  const realm = await Realm.open({ path: dbPath, readOnly: true });
  try {
    if (action === 'beatmap-set-ids') {
      const sets = realm.objects('BeatmapSet');
      const ids = [];
      for (let i = 0; i < sets.length; i++) {
        const id = sets[i].OnlineID;
        if (Number.isFinite(id) && id > 0) ids.push(id);
      }
      process.stdout.write(JSON.stringify(ids));
    } else if (action === 'collections') {
      const cols = realm.objects('BeatmapCollection');
      const out = [];
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const maps = c.BeatmapMD5Hashes || [];
        const hashes = [];
        for (let j = 0; j < maps.length; j++) hashes.push(String(maps[j]));
        out.push({ name: String(c.Name || ''), hashes });
      }
      process.stdout.write(JSON.stringify(out));
    } else {
      process.stdout.write('[]');
    }
  } finally {
    realm.close();
  }
  process.exit(0);
})().catch((e) => { console.error(e && e.message ? e.message : String(e)); process.exit(2); });
`;

let helperReady: Promise<{ helperPath: string; cwd: string; realmPath: string } | null> | null = null;

const ensureHelper = async () => {
  if (!helperReady) {
    helperReady = (async () => {
      try {
        const probeDir = getProbeDir();
        await fs.promises.mkdir(probeDir, { recursive: true });
        const realmPath = resolveRealmModulePath();
        if (!realmPath) {
          console.log("lazer realm helper unavailable: realm module not found");
          return null;
        }
        const helperPath = path.join(probeDir, "osuarc-lazer-helper.js");
        await fs.promises.writeFile(helperPath, HELPER_SRC(realmPath), "utf8");
        return { helperPath, cwd: path.dirname(realmPath), realmPath };
      } catch (e) {
        console.log("lazer realm helper unavailable", e);
        return null;
      }
    })();
  }
  return helperReady;
};

const runHelper = async (action: string, dbPath: string): Promise<any> => {
  const ready = await ensureHelper();
  if (!ready) return null;
  try {
    const env = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      OSUARC_REALM_PATH: ready.realmPath,
    };
    const { stdout } = await execFileAsync(process.execPath, [ready.helperPath, action, dbPath], {
      cwd: ready.cwd,
      env,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 1024 * 1024 * 20,
    });
    const text = String(stdout || "").trim();
    return text ? JSON.parse(text) : null;
  } catch (e) {
    console.log("lazer realm helper failed", action, e);
    return null;
  }
};

export const getLazerBeatmapSetIds = async (lazerPath: string): Promise<number[]> => {
  const dbPath = path.join(lazerPath, "client.realm");
  if (!fs.existsSync(dbPath)) return [];
  const ids = await runHelper("beatmap-set-ids", dbPath);
  return Array.isArray(ids) ? ids.filter((id) => Number.isFinite(id) && id > 0) : [];
};

export interface LazerCollection { name: string; hashes: string[] }

export const getLazerCollections = async (lazerPath: string): Promise<LazerCollection[]> => {
  const dbPath = path.join(lazerPath, "client.realm");
  if (!fs.existsSync(dbPath)) return [];
  const cols = await runHelper("collections", dbPath);
  if (!Array.isArray(cols)) return [];
  return cols
    .filter((c) => c && typeof c.name === "string")
    .map((c) => ({ name: c.name, hashes: Array.isArray(c.hashes) ? c.hashes.filter((h: any) => typeof h === "string") : [] }));
};

export const hasLazerRealm = async (lazerPath: string): Promise<boolean> => {
  return fs.existsSync(path.join(lazerPath, "client.realm"));
};
