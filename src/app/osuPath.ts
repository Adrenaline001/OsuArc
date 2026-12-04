import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import settings from "electron-settings";
import {
  normalizeOsuPath,
  resolveLazerOsuPath,
  resolveOsuPath,
  resolveStableOsuPath,
} from "./settings";

const execFileAsync = promisify(execFile);

const cleanPath = (value: string) => value.trim().replace(/^["']|["']$/g, "");

/** Returns true only for a folder that can actually run and feed osu! maps. */
export const isValidOsuInstall = async (candidate: string) => {
  return Boolean(await resolveOsuPath(cleanPath(candidate || "")));
};

/** Reads the Windows registry values osu! and Steam use for the install folder. */
const registryCandidates = async (): Promise<string[]> => {
  if (process.platform !== "win32") return [];

  const specs = [
    { key: "HKCU\\Software\\osu!", names: ["InstallPath", "Path", "InstallDir"] },
    { key: "HKLM\\Software\\osu!", names: ["InstallPath", "Path", "InstallDir"] },
    { key: "HKLM\\Software\\WOW6432Node\\osu!", names: ["InstallPath", "Path", "InstallDir"] },
    {
      key: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\osu!",
      names: ["InstallLocation", "InstallPath"],
    },
    {
      key: "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\osu!",
      names: ["InstallLocation", "InstallPath"],
    },
    {
      key: "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\osu!",
      names: ["InstallLocation", "InstallPath"],
    },
  ];

  const found: string[] = [];
  for (const spec of specs) {
    for (const name of spec.names) {
      try {
        const { stdout } = await execFileAsync(
          "reg",
          ["query", spec.key, "/v", name],
          { windowsHide: true, timeout: 3000, maxBuffer: 1024 * 1024 },
        );
        const pattern = new RegExp(`^\\s*${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+)$`, "i");
        for (const line of stdout.split(/\r?\n/)) {
          const match = line.match(pattern);
          if (match) found.push(cleanPath(match[1]));
        }
      } catch {
        // This registry value is not present on this PC.
      }
    }
  }
  return found;
};

/** Picks up osu! while it is already running, which also covers portable installs. */
const runningOsuCandidate = async (): Promise<string[]> => {
  if (process.platform !== "win32") return [];
  try {
    const { stdout } = await execFileAsync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-Process -Name 'osu!' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Path",
      ],
      { windowsHide: true, timeout: 4000, maxBuffer: 1024 * 1024 },
    );
    const exePath = cleanPath(stdout.split(/\r?\n/)[0] || "");
    return exePath ? [path.dirname(exePath)] : [];
  } catch {
    return [];
  }
};

/** Handles Steam libraries installed outside the default Program Files folder. */
const steamCandidates = async (): Promise<string[]> => {
  if (process.platform !== "win32") return [];

  const roots = [
    process.env["ProgramFiles(x86)"],
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Steam") : "",
  ].filter(Boolean) as string[];

  const found: string[] = [];
  for (const root of roots) {
    const vdfPath = path.join(root, "steamapps", "libraryfolders.vdf");
    try {
      const vdf = await fs.promises.readFile(vdfPath, "utf8");
      const regex = /"path"\s+"([^"]+)"/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(vdf))) {
        const library = cleanPath(match[1]).replace(/\\\\/g, "\\");
        found.push(path.join(library, "steamapps", "common", "osu!"));
      }
    } catch {
      // Steam is not installed here.
    }
  }
  return found;
};

const commonCandidates = (): string[] => {
  const home = os.homedir();
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  const programFiles86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");

  return [
    path.join(localAppData, "osu!"),
    path.join(programFiles86, "osu!"),
    path.join(programFiles, "osu!"),
    path.join(programFiles86, "Steam", "steamapps", "common", "osu!"),
    path.join(programFiles, "Steam", "steamapps", "common", "osu!"),
    path.join(localAppData, "Steam", "steamapps", "common", "osu!"),
    "C:\\osu!",
    "C:\\Games\\osu!",
    "D:\\osu!",
    "D:\\Games\\osu!",
  ];
};

const commonLazerCandidates = (): string[] => {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  return [
    path.join(appData, "osu"),
    path.join(localAppData, "osulazer"),
  ];
};

/** Finds this machine's osu!stable installation. */
export const detectStableOsuInstallPath = async (): Promise<string> => {
  const saved = normalizeOsuPath(cleanPath(String(settings.getSync("stablePath") || settings.getSync("path") || "")));
  const savedResolved = saved ? await resolveStableOsuPath(saved) : "";
  if (savedResolved) return savedResolved;

  const candidates = [
    ...(await runningOsuCandidate()),
    ...(await registryCandidates()),
    ...(await steamCandidates()),
    ...commonCandidates(),
  ];

  const seen = new Set<string>();
  for (const candidate of candidates) {
    const resolved = await resolveStableOsuPath(cleanPath(candidate));
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    return resolved;
  }

  return "";
};

/** Finds this machine's osu!lazer data/install. */
export const detectLazerOsuInstallPath = async (): Promise<string> => {
  const saved = normalizeOsuPath(cleanPath(String(settings.getSync("lazerPath") || settings.getSync("path") || "")));
  const savedResolved = saved ? await resolveLazerOsuPath(saved) : "";
  if (savedResolved) return savedResolved;

  const candidates = commonLazerCandidates();
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const resolved = await resolveLazerOsuPath(cleanPath(candidate));
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    return resolved;
  }
  return "";
};

/**
 * Finds the current computer's osu! installation. Never returns a bundled or
 * previously shared path: every candidate is checked on this machine first.
 */
export const detectOsuInstallPath = async (): Promise<string> => {
  const mode = String(settings.getSync("osuClientMode") || "stable");
  if (mode === "lazer") return (await detectLazerOsuInstallPath()) || (await detectStableOsuInstallPath());
  return (await detectStableOsuInstallPath()) || (await detectLazerOsuInstallPath());
};
