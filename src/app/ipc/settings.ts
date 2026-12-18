import { SettingType } from './../../models/settings';
import settings from "electron-settings";
import { SettingsObject } from "../../global";
import { window } from '../../main'
import { BrowserWindow, dialog, shell } from "electron";
import { spawn } from "child_process";
import { createHash } from "crypto";
import { beatmapIds, loadBeatmaps } from "../beatmaps";
import { checkCollections } from "../collection/collection";
import { readBeatmapFromArchive } from "../download/video";
import { E } from "./main";
import {
  checkValidPath,
  checkValidTempPath,
  getActiveOsuPath,
  getDefaultTempPath,
  getDownloadPath,
  getLazerOsuPath,
  getOsuClientMode,
  getSongsFolder,
  getStableOsuPath,
  getTempPath,
  normalizeOsuClientMode,
  normalizeOsuPath,
  resolveLazerOsuPath,
  resolveOsuPath,
  resolveStableOsuPath,
  setOsuClientMode,
} from "../settings";
import { detectLazerOsuInstallPath, detectStableOsuInstallPath } from "../osuPath";
import { clearOsuProfileCaches } from "./osuProfile";
import fs from 'fs';
import os from 'os';
import path from 'path';

﻿export const handleGetSettings = async () => {
  await loadBeatmaps();
  const data = await settings.get();
  const mode = normalizeOsuClientMode(data["osuClientMode"]);
  let stablePath = normalizeOsuPath((data["stablePath"] as string) || "");
  let lazerPath = normalizeOsuPath((data["lazerPath"] as string) || "");
  const legacyPath = normalizeOsuPath((data["path"] as string) || "");

  // Backward compat: old single-path installs.
  if (!stablePath && !lazerPath && legacyPath) {
    const stableResolved = await resolveStableOsuPath(legacyPath);
    const lazerResolved = !stableResolved ? await resolveLazerOsuPath(legacyPath) : "";
    if (stableResolved) stablePath = stableResolved;
    if (lazerResolved) lazerPath = lazerResolved;
  }

  stablePath = stablePath ? (await resolveStableOsuPath(stablePath)) || stablePath : "";
  lazerPath = lazerPath ? (await resolveLazerOsuPath(lazerPath)) || lazerPath : "";

  if (!stablePath) {
    const detected = await detectStableOsuInstallPath();
    if (detected) stablePath = detected;
  }
  if (!lazerPath) {
    const detected = await detectLazerOsuInstallPath();
    if (detected) lazerPath = detected;
  }

  let nextMode = mode;
  if (nextMode === "lazer" && !lazerPath && stablePath) nextMode = "stable";
  if (nextMode === "stable" && !stablePath && lazerPath) nextMode = "lazer";

  const activePath = nextMode === "lazer" ? lazerPath : stablePath;
  const validPath = Boolean(activePath);

  // Persist normalized/detected paths so UI and other modules stay in sync.
  if ((data["osuClientMode"] as string) !== nextMode) await settings.set("osuClientMode", nextMode);
  if ((data["stablePath"] as string || "") !== stablePath) await settings.set("stablePath", stablePath);
  if ((data["lazerPath"] as string || "") !== lazerPath) await settings.set("lazerPath", lazerPath);
  if ((data["path"] as string || "") !== activePath) await settings.set("path", activePath);

  if (validPath) await loadBeatmaps();

  const customTempPath = await settings.get("tempPath") as string;
  if (customTempPath && !(await checkValidTempPath(customTempPath))) {
    await settings.unset("tempPath");
  }

  return {
    ...data,
    osuClientMode: nextMode,
    stablePath,
    lazerPath,
    path: activePath,
    validPath,
    sets: beatmapIds.size,
  };
};

export const handleSetSettings = (event: E, s: SettingsObject) => settings.set(s);

export interface WindowSizeResult {
  ok: boolean;
  width?: number;
  height?: number;
  message?: string;
}

/** Persist and apply the chosen program window resolution. */
export const handleSetWindowSize = async (event: E, width: number, height: number): Promise<WindowSizeResult> => {
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1280 || h < 720 || w > 3840 || h > 2160) {
    return { ok: false, message: "Choose a resolution between 1280×720 and 3840×2160." };
  }

  await settings.set("windowWidth", w);
  await settings.set("windowHeight", h);

  const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMaximized()) win.unmaximize();
    win.setSize(w, h);
    win.center();
  }
  return { ok: true, width: w, height: h };
};

export interface OpenBeatmapInOsuResult {
  ok: boolean;
  message?: string;
  path?: string;
}

// Selects the exact difficulty by handing osu! a minimal local replay file that
// carries the target beatmap's MD5, then escaping from the results screen back
// to song select. No tosu, website, browser, or osu:// link is involved.
const REPLAY_TEMPLATE_BASE64 =
  "AP4oNQELIGM0ODhlNTM2MDc3YTFlNWY0MDhlODcwNjdjNGIzNTIwCwZPc3VBcmMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD4tMhI3ggtAAAAXQAAgAD//////////wAYHwJDUQO0DobDyTn5Hncgnxhe1sYy+aUH///tKwAAAAAAAAAAAAAAAAAA";

/** Build a tiny .osr whose beatmap MD5 is the exact local file we want selected. */
const createReplayBuffer = (checksum: string): Buffer => {
  const buf = Buffer.from(REPLAY_TEMPLATE_BASE64, "base64");
  const md5 = Buffer.from(checksum.toLowerCase(), "ascii");
  if (md5.length !== 32) {
    throw new Error("Invalid replay template.");
  }

  const readUleb = (buffer: Buffer, off: number) => {
    let result = 0;
    let shift = 0;
    let i = off;
    while (i < buffer.length) {
      const byte = buffer[i++];
      result |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
    }
    return { value: result, next: i };
  };
  const skipOsuString = (buffer: Buffer, off: number) => {
    if (off >= buffer.length) throw new Error("Invalid replay template.");
    const ind = buffer[off];
    if (ind === 0x00) return off + 1;
    if (ind !== 0x0b) throw new Error("Invalid replay template.");
    const len = readUleb(buffer, off + 1);
    const end = len.next + len.value;
    if (end > buffer.length) throw new Error("Invalid replay template.");
    return end;
  };

  // Layout: mode(1) + version(4) + beatmapMd5(string) + ...
  let o = 1 + 4;
  const md5StringStart = o;
  o = skipOsuString(buf, o); // beatmap MD5
  o = skipOsuString(buf, o); // player name
  o = skipOsuString(buf, o); // replay MD5
  o += 2 + 2 + 2 + 2 + 2 + 2 + 4 + 2 + 1 + 4; // counts/score/combo/perfect/mods
  o = skipOsuString(buf, o); // life bar graph
  o += 8; // timestamp
  if (o + 4 > buf.length) throw new Error("Invalid replay template.");
  const lzmaLen = buf.readInt32LE(o);
  const lzmaStart = o + 4;
  const lzmaEnd = lzmaLen > 0 ? Math.min(buf.length, lzmaStart + lzmaLen) : buf.length;
  if (lzmaStart >= lzmaEnd) throw new Error("Invalid replay template.");

  // Beatmap MD5 string bytes start at: mode+version + 0x0b + uleb(32)
  const md5BytesStart = md5StringStart + 2;
  if (buf[md5StringStart] !== 0x0b || buf[md5StringStart + 1] !== 32 || md5BytesStart + 32 > buf.length) {
    throw new Error("Invalid replay template.");
  }
  md5.copy(buf, md5BytesStart);

  // Corrupt the compressed frame stream heavily so osu! cannot play the
  // replay through to a scored result. Keep the header + beatmap MD5 intact so
  // osu! still uses it to select the exact difficulty.
  for (let i = lzmaStart; i < lzmaEnd; i += 3) buf[i] ^= 0xff;
  return buf;
};

const OSU_REPLAY_SCRIPT = String.raw`
param(
  [Parameter(Mandatory=$true)][string]$OsuDir,
  [Parameter(Mandatory=$true)][string]$ReplayPath,
  [Parameter(Mandatory=$true)][string]$Checksum
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.Remoting
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class OsuArcReplay {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint from, uint to, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
}
"@

$exe = Join-Path $OsuDir 'osu!.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw 'osu!.exe not found' }
if (-not (Test-Path -LiteralPath $ReplayPath)) { throw 'Replay file not found' }

$asm = [System.Reflection.Assembly]::LoadFrom($exe)
$ipcType = $asm.GetType('osu.Helpers.InterProcessOsu', $true)
$channel = 'osuarc-replay-' + [guid]::NewGuid().ToString('N').Substring(0,10)
$client = [System.Runtime.Remoting.Channels.Ipc.IpcClientChannel]::new($channel, $null)
[System.Runtime.Remoting.Channels.ChannelServices]::RegisterChannel($client, $false)
$remote = [System.Activator]::GetObject($ipcType, 'ipc://osu!/loader')
$modeMethod = $ipcType.GetMethod('GetCurrentMode')
$bulkMethod = $ipcType.GetMethod('GetBulkClientData')

function Get-Mode { try { [string]$modeMethod.Invoke($remote,@()) } catch { 'Unavailable' } }
function Get-Checksum {
  try {
    $d = $bulkMethod.Invoke($remote,@())
    return [string]$d.GetType().GetField('BeatmapChecksum').GetValue($d)
  } catch { return '' }
}
function Test-Replay {
  try {
    $d = $bulkMethod.Invoke($remote,@())
    $f = $d.GetType().GetField('LReplayMode')
    if ($f) { return [bool]$f.GetValue($d) }
    return $false
  } catch { return $true }
}

$selectModes = @('SelectPlay','SelectMulti','MatchSetup','PlaySongSelect','Lobby','Multiplayer')
$rankModes = @('Rank','RankingVs','RankingTeam','RankingTagCoop','RankingTagTeam')
function Is-SelectMode([string]$m) { return ($selectModes -contains $m) -or ($m -like '*Select*') -or ($m -like '*Lobby*') -or ($m -like '*Multi*') }
function Is-RankMode([string]$m) { return ($rankModes -contains $m) -or ($m -like 'Rank*') }

# Leave osu! untouched if the exact difficulty is already selected normally.
$currentMode = Get-Mode
if ((Is-SelectMode $currentMode) -and (Get-Checksum) -eq $Checksum -and -not (Test-Replay)) { exit 0 }

# The replay-import trick is unreliable in multiplayer and can import a fake replay
# without selecting the map. Skip it so the caller can use a direct .osu fallback.
if ($currentMode -match 'Multi|Lobby|MatchSetup') { throw 'Replay selection is not supported in multiplayer' }

Start-Process -FilePath $exe -ArgumentList ('"' + $ReplayPath + '"') -WorkingDirectory $OsuDir | Out-Null
# Wait for the results screen, then leave it immediately. Escaping during
# loading leaves osu! in the menu; waiting for results guarantees the map is
# selected while still being fast enough to avoid saving a 0-score play.
# In multiplayer, results/mode names differ, and some states select the map
# without showing a replay results screen - accept that too.
$deadline = (Get-Date).AddSeconds(8)
$reachedRank = $false
do {
  Start-Sleep -Milliseconds 10
  $mode = Get-Mode
  if (Is-RankMode $mode) { $reachedRank = $true; break }
  if ((Is-SelectMode $mode) -and (Get-Checksum) -eq $Checksum -and -not (Test-Replay)) { exit 0 }
} while ((Get-Date) -lt $deadline)
if (-not $reachedRank) {
  $mode = Get-Mode
  $cs = Get-Checksum
  $rep = Test-Replay
  if ($cs -eq $Checksum -and -not $rep) { exit 0 }
  throw "Replay did not reach the results screen (mode=$mode checksum=$($cs -eq $Checksum) replay=$rep)"
}

# Give results screen a moment to settle before sending Escape.
Start-Sleep -Milliseconds 300

function Send-Esc {
  $proc = Get-Process -Name 'osu!' -ErrorAction SilentlyContinue | Sort-Object StartTime -Descending | Select-Object -First 1
  if (-not $proc) { return }
  $hwnd = $proc.MainWindowHandle
  $fg = [OsuArcReplay]::GetForegroundWindow(); $fgPid=0; $fgTid=[OsuArcReplay]::GetWindowThreadProcessId($fg,[ref]$fgPid)
  $tp=0; $tt=[OsuArcReplay]::GetWindowThreadProcessId($hwnd,[ref]$tp)
  $ct=[OsuArcReplay]::GetCurrentThreadId()
  if ($fgTid -and $fgTid -ne $tt) { [OsuArcReplay]::AttachThreadInput($ct,$fgTid,$true)|Out-Null }
  if ($tt -and $tt -ne $ct) { [OsuArcReplay]::AttachThreadInput($ct,$tt,$true)|Out-Null }
  [OsuArcReplay]::ShowWindow($hwnd,9)|Out-Null
  [OsuArcReplay]::BringWindowToTop($hwnd)|Out-Null
  [OsuArcReplay]::SetForegroundWindow($hwnd)|Out-Null
  Start-Sleep -Milliseconds 80
  [OsuArcReplay]::keybd_event(27,0,0,[UIntPtr]::Zero)
  Start-Sleep -Milliseconds 80
  [OsuArcReplay]::keybd_event(27,0,2,[UIntPtr]::Zero)
  if ($tt -and $tt -ne $ct) { [OsuArcReplay]::AttachThreadInput($ct,$tt,$false)|Out-Null }
  if ($fgTid -and $fgTid -ne $tt) { [OsuArcReplay]::AttachThreadInput($ct,$fgTid,$false)|Out-Null }
}

# Try Escape a few times; osu! can miss the first key if not fully ready.
$deadline2 = (Get-Date).AddSeconds(20)
$mode2 = Get-Mode
while (-not (Is-SelectMode $mode2) -and (Get-Date) -lt $deadline2) {
  Send-Esc
  $waitUntil = (Get-Date).AddMilliseconds(900)
  do {
    Start-Sleep -Milliseconds 200
    $mode2 = Get-Mode
    if ((Is-SelectMode $mode2) -and (Get-Checksum) -eq $Checksum -and -not (Test-Replay)) { exit 0 }
  } while ((Get-Date) -lt $waitUntil -and -not (Is-SelectMode $mode2))
}
if ((Is-SelectMode $mode2) -and (Get-Checksum) -eq $Checksum -and -not (Test-Replay)) { exit 0 }
# One last nudge before giving up.
Send-Esc
Start-Sleep -Milliseconds 600
$mode2 = Get-Mode
if ((Is-SelectMode $mode2) -and (Get-Checksum) -eq $Checksum -and -not (Test-Replay)) { exit 0 }
if (-not (Is-SelectMode $mode2)) { throw 'Could not return to song select' }
if ((Get-Checksum) -ne $Checksum) { throw 'Replay selected a different difficulty' }
if (Test-Replay) { throw 'Replay mode is still active' }
exit 0
`;

/** Closes any osu! launched from the configured folder, then opens it again. */
const OSU_RESTART_SCRIPT = String.raw`
param(
  [Parameter(Mandatory=$true)][string]$OsuDir
)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $OsuDir 'osu!.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw 'osu!.exe not found' }
$exeFull = [IO.Path]::GetFullPath($exe)

$procs = @(Get-Process -Name 'osu!' -ErrorAction SilentlyContinue | Where-Object {
  $_.Path -and ([IO.Path]::GetFullPath($_.Path) -eq $exeFull)
})

foreach ($p in $procs) {
  if ($p.MainWindowHandle -ne [IntPtr]::Zero) { $p.CloseMainWindow() | Out-Null }
}

$deadline = (Get-Date).AddSeconds(10)
do {
  Start-Sleep -Milliseconds 200
  $alive = @()
  foreach ($p in $procs) {
    $proc = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
    if ($proc) { $alive += $proc }
  }
} while ($alive.Count -gt 0 -and (Get-Date) -lt $deadline)

foreach ($p in $procs) {
  $proc = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
  if ($proc) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
}

Start-Sleep -Milliseconds 500
Start-Process -FilePath $exe -WorkingDirectory $OsuDir | Out-Null
exit 0
`;

const runReplayScript = (
  scriptPath: string,
  osuDir: string,
  replayPath: string,
  checksum: string,
): Promise<{ code: number | null; stderr: string }> => {
  const windir = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
  const ps32 = path.join(windir, "SysWOW64", "WindowsPowerShell", "v1.0", "powershell.exe");
  const powershell = fs.existsSync(ps32) ? ps32 : "powershell.exe";
  return new Promise((resolve) => {
    const child = spawn(powershell, [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      scriptPath,
      "-OsuDir",
      osuDir,
      "-ReplayPath",
      replayPath,
      "-Checksum",
      checksum,
    ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let settled = false;
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stderr });
    };
    const timer = setTimeout(() => child.kill(), 180000);
    child.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code));
  });
};

const runOsuRestartScript = (scriptPath: string, osuDir: string): Promise<{ code: number | null; stderr: string }> => {
  const windir = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
  const ps32 = path.join(windir, "SysWOW64", "WindowsPowerShell", "v1.0", "powershell.exe");
  const powershell = fs.existsSync(ps32) ? ps32 : "powershell.exe";
  return new Promise((resolve) => {
    const child = spawn(powershell, [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      scriptPath,
      "-OsuDir",
      osuDir,
    ], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    let settled = false;
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stderr });
    };
    const timer = setTimeout(() => child.kill(), 30000);
    child.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code));
  });
};

/**
 * Open the exact selected difficulty in installed osu!stable. A minimal local
 * replay carrying the .osu file's MD5 is passed to osu!, then Escape returns to
 * song select with that exact difficulty highlighted. No replay playback is
 * left running and no tosu/website/osu:// is used.
 */
const pathExists = async (target: string) => {
  try {
    await fs.promises.access(target);
    return true;
  } catch {
    return false;
  }
};

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const waitForValue = async <T>(
  load: () => Promise<T | undefined>,
  timeoutMs: number,
  intervalMs = 500,
): Promise<T | undefined> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await load();
      if (value) return value;
    } catch {
      // Retry until the deadline.
    }
    await delay(intervalMs);
  }
  return undefined;
};

const findBeatmapSetFolder = async (songsDir: string, setId: number) => {
  const entries = await fs.promises.readdir(songsDir, { withFileTypes: true });
  return entries.find((entry) =>
    entry.isDirectory() && new RegExp(`^${setId}(?:\\D|$)`).test(entry.name),
  );
};

const findDifficultyFile = async (
  folderPath: string,
  beatmapId?: number,
  version?: string,
) => {
  const osuFiles = (await fs.promises.readdir(folderPath))
    .filter((file) => /\.osu$/i.test(file));

  let versionOnlyMatch: string | undefined;
  for (const file of osuFiles) {
    const filePath = path.join(folderPath, file);
    const content = await fs.promises.readFile(filePath, "utf8");
    const idMatch = /^BeatmapID:\s*(\d+)\s*$/m.exec(content);
    const versionMatch = /^Version:\s*(.*)$/m.exec(content);
    const idMatches = !!idMatch && !!beatmapId && Number(idMatch[1]) === beatmapId;
    const versionMatches = !!versionMatch && !!version &&
      versionMatch[1].trim() === version.trim();

    if (idMatches) return filePath;
    if (versionMatches) versionOnlyMatch = filePath;
  }
  return versionOnlyMatch;
};

const launchOsuWithFile = (exe: string, osuDir: string, filePath: string) => {
  const child = spawn(exe, [filePath], {
    cwd: osuDir,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", () => undefined);
  child.unref();
};

const selectExactDifficultyByChecksum = async (
  osuDir: string,
  checksum: string,
): Promise<{ ok: boolean; message?: string }> => {
  const unique = `${Date.now()}-${process.pid.toString(16)}-${Math.random().toString(16).slice(2)}`;
  const scriptPath = path.join(os.tmpdir(), `osuarc-replay-${unique}.ps1`);
  const replayPath = path.join(os.tmpdir(), `osuarc-replay-${unique}.osr`);
  try {
    await fs.promises.writeFile(scriptPath, OSU_REPLAY_SCRIPT, "utf8");
    await fs.promises.writeFile(replayPath, createReplayBuffer(checksum));
    const result = await runReplayScript(scriptPath, osuDir, replayPath, checksum);
    if (result.code !== 0) {
      const detail = result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0];
      return {
        ok: false,
        message: `osu! could not select that difficulty.${detail ? ` ${detail}` : ""}`.trim(),
      };
    }
    return { ok: true };
  } catch (e: any) {
    return {
      ok: false,
      message: `Could not open the local beatmap file. ${e?.message || ""}`.trim(),
    };
  } finally {
    await fs.promises.unlink(scriptPath).catch(() => undefined);
    await fs.promises.unlink(replayPath).catch(() => undefined);
  }
};

/**
 * Double-click equivalent for a freshly downloaded .osz. osu! opens the
 * archive itself (from a running game or a cold start) while the exact-difficulty
 * replay selection starts immediately alongside it. No F5 refresh, manual
 * extraction, close, or restart is involved.
 */
const findLazerExe = async (lazerPath: string) => {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || "", "osulazer", "current", "osu!.exe"),
    path.join(process.env.LOCALAPPDATA || "", "osulazer", "osu!.exe"),
  ];
  for (const c of candidates) if (c && await pathExists(c)) return c;
  const parent = path.dirname(lazerPath);
  const near = [path.join(parent, "osu!.exe"), path.join(parent, "current", "osu!.exe")];
  for (const c of near) if (await pathExists(c)) return c;
  return "";
};

const openInLazer = async (setId: number, beatmapId?: number, archivePath?: string): Promise<OpenBeatmapInOsuResult> => {
  const lazerPath = await getLazerOsuPath();
  if (!lazerPath) return { ok: false, message: "Set a valid osu!lazer folder in Settings first." };
  // Prefer importing/opening the local .osz when available.
  if (archivePath && await pathExists(archivePath)) {
    const lazerExe = await findLazerExe(lazerPath);
    if (lazerExe) {
      const child = spawn(lazerExe, [archivePath], { detached: true, stdio: "ignore", windowsHide: true });
      child.on("error", () => undefined);
      child.unref();
      return { ok: true, path: archivePath };
    }
    try {
      await shell.openPath(archivePath);
      return { ok: true, path: archivePath };
    } catch (e: any) {
      return { ok: false, message: e?.message || "Could not open the map in osu!lazer." };
    }
  }
  // Fallback: osu:// beatmap link (opens in lazer if registered).
  const url = beatmapId ? `osu://b/${beatmapId}` : `osu://s/${setId}`;
  try {
    await shell.openExternal(url);
    return { ok: true, path: url };
  } catch (e: any) {
    return { ok: false, message: e?.message || "Could not open the map in osu!lazer." };
  }
};

export const handleOpenBeatmapFileInOsu = async (
  event: E,
  setId: number,
  beatmapId?: number,
  version?: string,
): Promise<OpenBeatmapInOsuResult> => {
  const set = Math.round(Number(setId));
  const hasBeatmap = beatmapId !== undefined && beatmapId !== null && Number.isFinite(Number(beatmapId)) && Number(beatmapId) > 0;
  const map = hasBeatmap ? Math.round(Number(beatmapId)) : undefined;
  if (!Number.isFinite(set) || set <= 0) return { ok: false, message: "Invalid beatmap set." };
  if (process.platform !== "win32") return { ok: false, message: "Opening osu! is only available on Windows." };

  const mode = await getOsuClientMode();
  const archiveName = `${set}.osz`;
  const songsDir = await getSongsFolder();
  let archivePath: string | undefined;
  for (const directory of [await getDownloadPath(), songsDir, await getTempPath()]) {
    const candidate = path.join(directory, archiveName);
    if (await pathExists(candidate)) { archivePath = candidate; break; }
  }

  if (mode === "lazer") return openInLazer(set, map, archivePath);

  const osuDir = await getStableOsuPath();
  const exe = osuDir ? path.join(osuDir, "osu!.exe") : "";
  if (!exe || !await pathExists(exe)) return { ok: false, message: "Set a valid osu!stable folder in Settings first." };

  if (!archivePath) return handleOpenBeatmapInOsu(event, set, map, version);

  let difficulty;
  try { difficulty = await readBeatmapFromArchive(archivePath, map, version); } catch (e: any) {
    return { ok: false, message: `Could not read the downloaded beatmap archive. ${e?.message || ""}`.trim() };
  }
  if (!difficulty) return { ok: false, message: "That difficulty was not found in the downloaded map." };
  const checksum = createHash("md5").update(difficulty.data).digest("hex");

  launchOsuWithFile(exe, osuDir, archivePath);
  let selected = await selectExactDifficultyByChecksum(osuDir, checksum);
  if (!selected.ok) {
    let folder = await waitForValue(() => findBeatmapSetFolder(songsDir, set), 12_000, 250);
    let localPath = folder ? await findDifficultyFile(path.join(songsDir, folder.name), map, version) : undefined;
    if (!localPath) {
      localPath = await waitForValue(async () => {
        const current = await findBeatmapSetFolder(songsDir, set);
        return current ? await findDifficultyFile(path.join(songsDir, current.name), map, version) : undefined;
      }, 8_000, 250);
    }
    if (localPath) {
      const localRaw = await fs.promises.readFile(localPath);
      selected = await selectExactDifficultyByChecksum(osuDir, createHash("md5").update(localRaw).digest("hex"));
    }
  }

  if (!selected.ok) {
    if (/multiplayer|not supported in multiplayer/i.test(selected.message || "")) {
      return { ok: false, message: "Can't auto-select maps while in multiplayer. The map is installed - select it in the lobby." };
    }
    const folder = await findBeatmapSetFolder(songsDir, set);
    const localPath = folder ? await findDifficultyFile(path.join(songsDir, folder.name), map, version) : undefined;
    if (localPath) { launchOsuWithFile(exe, osuDir, localPath); return { ok: true, path: localPath }; }
    return { ok: false, message: selected.message };
  }
  return { ok: true, path: archivePath };
};

export const handleOpenBeatmapInOsu = async (
  _event: E,
  setId: number,
  beatmapId?: number,
  version?: string,
): Promise<OpenBeatmapInOsuResult> => {
  const set = Math.round(Number(setId));
  const hasBeatmap = beatmapId !== undefined && beatmapId !== null && Number.isFinite(Number(beatmapId)) && Number(beatmapId) > 0;
  const map = hasBeatmap ? Math.round(Number(beatmapId)) : undefined;
  if (!Number.isFinite(set) || set <= 0) return { ok: false, message: "Invalid beatmap set." };
  if (process.platform !== "win32") return { ok: false, message: "Opening osu! is only available on Windows." };

  const mode = await getOsuClientMode();
  if (mode === "lazer") {
    // Try to find local .osz, otherwise open osu:// link
    const archiveName = `${set}.osz`;
    let archivePath: string | undefined;
    for (const dir of [await getDownloadPath(), await getSongsFolder(), await getTempPath()]) {
      const c = path.join(dir, archiveName);
      if (await pathExists(c)) { archivePath = c; break; }
    }
    return openInLazer(set, map, archivePath);
  }

  const osuDir = await getStableOsuPath();
  const exe = osuDir ? path.join(osuDir, "osu!.exe") : "";
  let exeExists = false;
  if (exe) { try { exeExists = (await fs.promises.stat(exe)).isFile(); } catch { exeExists = false; } }
  if (!exeExists || !osuDir) return { ok: false, message: "Set a valid osu!stable folder in Settings first." };

  let scriptPath: string | undefined;
  let replayPath: string | undefined;
  try {
    const songsDir = await getSongsFolder();
    const setFolder = await findBeatmapSetFolder(songsDir, set);
    if (!setFolder) return { ok: false, message: "That beatmap set is not installed in your osu! Songs folder yet." };
    const filePath = await findDifficultyFile(path.join(songsDir, setFolder.name), map, version);
    if (!filePath) return { ok: false, message: "That difficulty is not installed in your osu! Songs folder yet." };

    const raw = await fs.promises.readFile(filePath);
    const checksum = createHash("md5").update(raw).digest("hex");
    const unique = `${Date.now()}-${process.pid.toString(16)}`;
    scriptPath = path.join(os.tmpdir(), `osuarc-replay-${unique}.ps1`);
    replayPath = path.join(os.tmpdir(), `osuarc-replay-${unique}.osr`);
    await fs.promises.writeFile(scriptPath, OSU_REPLAY_SCRIPT, "utf8");
    await fs.promises.writeFile(replayPath, createReplayBuffer(checksum));
    const result = await runReplayScript(scriptPath, osuDir, replayPath, checksum);
    if (result.code !== 0) {
      const detail = result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || "";
      if (/multiplayer/i.test(detail)) return { ok: false, message: "Can't auto-select maps while in multiplayer. The map is installed - select it in the lobby." };
      launchOsuWithFile(exe, osuDir, filePath);
      return { ok: true, path: filePath };
    }
    return { ok: true, path: filePath };
  } catch (e: any) {
    return { ok: false, message: `Could not open the local beatmap file. ${e?.message || ""}`.trim() };
  } finally {
    if (scriptPath) await fs.promises.unlink(scriptPath).catch(() => undefined);
    if (replayPath) await fs.promises.unlink(replayPath).catch(() => undefined);
  }
};

export const handleRestartOsu = async (_event: E): Promise<{ ok: boolean; message?: string }> => {
  if (process.platform !== "win32") return { ok: false, message: "Restarting osu! is only available on Windows." };
  const mode = await getOsuClientMode();
  if (mode === "lazer") return { ok: false, message: "Restarting osu!lazer from OsuArc is not supported yet. Restart lazer manually." };
  const osuDir = await getStableOsuPath();
  const exe = osuDir ? path.join(osuDir, "osu!.exe") : "";
  if (!osuDir || !fs.existsSync(exe)) return { ok: false, message: "Set a valid osu!stable folder in Settings first." };

  const unique = `${Date.now()}-${process.pid.toString(16)}`;
  const scriptPath = path.join(os.tmpdir(), `osuarc-osu-restart-${unique}.ps1`);
  try {
    await fs.promises.writeFile(scriptPath, OSU_RESTART_SCRIPT, "utf8");
    const result = await runOsuRestartScript(scriptPath, osuDir);
    if (result.code !== 0) {
      const detail = result.stderr.trim().split(/\r?\n/).filter(Boolean).slice(-1)[0];
      return { ok: false, message: `Could not restart osu!.${detail ? ` ${detail}` : ""}`.trim() };
    }
    return { ok: true };
  } catch (e: any) {
    return { ok: false, message: `Could not restart osu!. ${e?.message || ""}`.trim() };
  } finally {
    await fs.promises.unlink(scriptPath).catch(() => undefined);
  }
};

export interface PrepareBeatmapResult {
  ok: boolean;
  path?: string;
  message?: string;
  extracted?: boolean;
}

const syncActivePath = async (mode?: any) => {
  const resolvedMode = normalizeOsuClientMode(mode ?? await settings.get("osuClientMode"));
  const active = resolvedMode === "lazer" ? await getLazerOsuPath() : await getStableOsuPath();
  await settings.set("path", active);
  await loadBeatmaps();
  return [Boolean(active), beatmapIds.size, active] as [boolean, number, string];
};

export const handleSetSetting = async <T extends keyof SettingType>(event: E, key: T, value: Parameters<SettingType[T]>[0]) => {
  switch(key) {
    case "darkMode":
      return settings.set("darkMode", value);
    case "maxConcurrentDownloads":
      return settings.set("maxConcurrentDownloads", value);
    case "path": {
      const mode = await getOsuClientMode();
      return mode === "lazer" ? await handleSetLazerPath(value as string) : await handleSetStablePath(value as string);
    }
    case "stablePath":
      return await handleSetStablePath(value as string);
    case "lazerPath":
      return await handleSetLazerPath(value as string);
    case "osuClientMode": {
      const next = normalizeOsuClientMode(value);
      await setOsuClientMode(next);
      return await syncActivePath(next);
    }
    case "altPath":
      return await handleSetAltPath(value as string);
    case "altPathEnabled":
      return await handleSetAltPathEnabled(value as boolean);
    case "temp":
      return settings.set("temp", value);
    case "tempPath": {
      const selected = typeof value === "string" ? value : "";
      const osuRoot = selected ? await resolveOsuPath(selected) : "";
      if (!osuRoot) return settings.set("tempPath", selected);

      const mode = normalizeOsuClientMode(await settings.get("osuClientMode"));
      const stable = await resolveStableOsuPath(osuRoot);
      const lazer = !stable ? await resolveLazerOsuPath(osuRoot) : "";
      if (stable) await settings.set("stablePath", stable);
      if (lazer) await settings.set("lazerPath", lazer);
      if (stable || lazer) await setOsuClientMode(stable ? "stable" : "lazer");
      await syncActivePath(stable ? "stable" : lazer ? "lazer" : mode);

      const tempPath = path.join(osuRoot, "osuarc-temp");
      await fs.promises.mkdir(tempPath, { recursive: true }).catch(() => undefined);
      return settings.set("tempPath", tempPath);
    }
    case "autoTemp":
      return settings.set("autoTemp", value);
    case "osuApiKey":
      return settings.set("osuApiKey", value);
    case "osuUsername":
      return settings.set("osuUsername", value);
  }
}

/** Disconnect the saved osu! profile and remove all of its cached data. */
export const handleClearOsuAccount = async () => {
  await settings.unset("osuApiKey");
  await settings.unset("osuUsername");
  clearOsuProfileCaches();
};

export const handleLoadBeatmaps = loadBeatmaps;

/** Set IDs already present in the osu! Songs folder, used to mark cards as owned. */
export const handleGetOwnedBeatmapIds = async () => {
  await loadBeatmaps();
  return Array.from(beatmapIds).filter((id) => Number.isFinite(id) && id > 0);
};

export const handleCheckCollections = checkCollections

const syncTempPathValidity = async () => {
  const customTempPath = await settings.get("tempPath") as string;
  if (customTempPath && !(await checkValidTempPath(customTempPath))) {
    await settings.unset("tempPath");
  }
};

export const handleSetStablePath = async (selectedPath: string) => {
  const osuPath = await resolveStableOsuPath(selectedPath);
  if (!osuPath) {
    window?.webContents.send("error", "Could not find osu!stable in the selected folder. Pick the folder that contains osu!.exe, Songs, or collection.db.");
    return [false, 0, ""];
  }

  const collectionPath = path.join(osuPath, "collection.db");
  try {
    await fs.promises.access(collectionPath);
    const backupName = path.join(osuPath, "collection-osuarc-backup.db");
    await fs.promises.copyFile(collectionPath, backupName);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  await settings.set("stablePath", osuPath);
  if ((await getOsuClientMode()) !== "lazer") await setOsuClientMode("stable");
  await syncTempPathValidity();
  return await syncActivePath(await getOsuClientMode());
};

export const handleSetLazerPath = async (selectedPath: string) => {
  const osuPath = await resolveLazerOsuPath(selectedPath);
  if (!osuPath) {
    window?.webContents.send("error", "Could not find osu!lazer in the selected folder. Pick the folder that contains client.realm (usually %APPDATA%\\osu).");
    return [false, 0, ""];
  }
  await settings.set("lazerPath", osuPath);
  await setOsuClientMode("lazer");
  await syncTempPathValidity();
  return await syncActivePath("lazer");
};

export const handleSetPath = async (selectedPath: string) => {
  const mode = await getOsuClientMode();
  return mode === "lazer" ? handleSetLazerPath(selectedPath) : handleSetStablePath(selectedPath);
};

export const handleSetAltPath = async (altPath: string): Promise<number> => {
  await settings.set("altPath", altPath);
  await syncTempPathValidity();
  await loadBeatmaps();
  return beatmapIds.size
}

export const handleSetAltPathEnabled = async (enabled: boolean) => {
  await settings.set("altPathEnabled", enabled);
  await syncTempPathValidity();
  await loadBeatmaps();
  return beatmapIds.size;
}

export const handleBrowse = async () => {
  const dialogResult = await dialog.showOpenDialog({
    properties: ["openDirectory"],
  });
  return dialogResult;
}


export const handleResetTempPath = () => settings.unset("tempPath");
export const handleGetTempData = async () => {
  const tempEnabled = await settings.get("temp") as boolean;
  const tempAuto = await settings.get("autoTemp") as boolean
  const savedTempPath = await settings.get("tempPath") as string;
  let tempPath = await getTempPath();
  let files: string[] = [];

  const prepareTempPath = async () => {
    files = [];
    if (!tempPath) return false;
    try {
      await fs.promises.mkdir(tempPath, { recursive: true });
      files = await fs.promises.readdir(tempPath);
      return true;
    } catch {
      return false;
    }
  };

  let valid = await checkValidTempPath(tempPath);
  let writable = await prepareTempPath();

  // A stale path from another PC must not silently break downloads here.
  if (savedTempPath && (!valid || !writable)) {
    await settings.unset("tempPath");
    tempPath = await getDefaultTempPath();
    valid = await checkValidTempPath(tempPath);
    writable = await prepareTempPath();
  }

  return {
    valid: valid && writable,
    enabled: tempEnabled ?? false,
    path: tempPath,
    count: files.filter(file => file.endsWith(".osz")).length,
    auto: tempAuto ?? false
  };
};

export const handleGetPlatform = () => os.platform();