import { BeatmapDownloadV2, DownloadUpdateV2 } from './../../models/api-v2';
import axios from "axios";
import { DownloadStatus, VideoMode, normalizeVideoMode, normalizeVideoModeMap } from "../../models/api";
import { serverUri } from "../ipc/main";
import { shouldBeClosed, window } from "../../main";
import { shell } from "electron";
import { spawn } from "child_process";
import { getDownloadPath, getMaxConcurrentDownloads, getOsuClientMode, getSongsFolder, getTempPath } from "../settings";
import { beatmapIds, loadBeatmaps } from "../beatmaps";
import { clientId, setDownloadStatus } from "./settings";
import { emitStatus } from "./downloads";
import { DownloadIPC } from './ipc';
import { normalizeBeatmapArchive, stripVideoFromArchive } from './video';
import settings from 'electron-settings';
import fs from 'fs';
import path from 'path';

enum Status {
  FINISHED,
  PAUSED,
  ERROR
}

export class DownloadController {
  private ids: number[] = [];
  private force: boolean = false;
  private videoMode: VideoMode = "with";
  private videoModeBySet: Record<string, VideoMode> = {};
  private status: DownloadStatus;
  private startTime: Date;
  private downloadedSinceResume = 0;

  private concurrentDownloads: number = 3;
  private id: string;
  private toDownload: number[] = [];
  private interval: NodeJS.Timer;
  private ipcs: DownloadIPC[] = [];

  public constructor(
    id: string,
    ids: number[],
    size: number,
    force: boolean,
    collectionName: string = "",
    videoMode: VideoMode = "with",
    videoModeBySet: Record<string, VideoMode> = {},
  ) {
    this.id = id;
    this.ids = ids
    this.force = force;
    this.videoMode = normalizeVideoMode(videoMode);
    this.videoModeBySet = normalizeVideoModeMap(videoModeBySet);

    this.status = {
      id,
      paused: true,
      all: ids,
      completed: [],
      failed: [],
      failureReasons: {},
      skipped: [],
      totalSize: size,
      totalProgress: 0,
      force: force,
      speed: 0,
      collectionName,
      videoMode: this.videoMode,
      videoModeBySet: this.videoModeBySet,
    };
  }

  public getId() {
    return this.id
  }

  public getIds() {
    return this.ids
  }

  public removeIds(ids: number[]) {
    this.ids = this.ids.filter(id => !ids.includes(id))
    this.status.all = this.ids;
    setDownloadStatus(this)
    emitStatus();
  }

  public setStatus(status: DownloadStatus): void {
    this.status = status;
    this.videoMode = normalizeVideoMode(status.videoMode);
    this.videoModeBySet = normalizeVideoModeMap(status.videoModeBySet);
  }

  public getStatus(): DownloadStatus {
    return this.status;
  }

  public retryFailed(): boolean {
    const hasPendingSets = this.status.all.some((id) =>
      !this.status.completed.includes(id) &&
      !this.status.skipped.includes(id) &&
      !this.status.failed.includes(id),
    );
    if (!this.status.failed.length || hasPendingSets) return false;

    this.status.failed = [];
    this.status.failureReasons = {};
    void this.resume();
    return true;
  }

  public setConcurrentDownloads(number: number) {
    this.concurrentDownloads = number;
  }

  public setVideoMode(mode: VideoMode, setIds?: number[]) {
    this.videoMode = normalizeVideoMode(mode);
    this.status.videoMode = this.videoMode;
    this.videoModeBySet = setIds?.length
      ? setIds.reduce<Record<string, VideoMode>>((acc, id) => {
          acc[String(id)] = this.videoMode;
          return acc;
        }, {})
      : {};
    this.status.videoModeBySet = this.videoModeBySet;
    void setDownloadStatus(this);
    emitStatus();
  }

  public async resume() {
    this.closeIpcs();
    this.startTime = new Date();
    this.downloadedSinceResume = 0;
    this.status.paused = false
    emitStatus()

    this.concurrentDownloads = await getMaxConcurrentDownloads()
    this.updateDownload("resume")

    await loadBeatmaps();
    const newIds = this.ids.filter((id) => {
      return (
        !this.status.completed.includes(id) &&
        !this.status.skipped.includes(id) &&
        !this.status.failed.includes(id)
      );
    });

    const skipped: number[] = []
    this.toDownload = newIds.filter(id => {
      if (this.force) return true;
      const hasMap = beatmapIds.has(id)
      if (hasMap) skipped.push(id)
      return !hasMap
    })

    if (!this.status.skipped.length) this.status.skipped = skipped

    const downloads: Promise<Status | (() => Promise<void>)>[] = []
    for (let i = 0; i < this.concurrentDownloads; i++) {
      const ipc = new DownloadIPC();
      this.ipcs.push(ipc);
      downloads.push(this.downloadBeatmapSet(ipc))
    }

    const results = await Promise.all(downloads)

    for (const result of results) {
      if (result === Status.FINISHED) {
        // this prevents failed downloads not adding to the progress bar
        this.status.totalProgress = this.status.totalSize;
        emitStatus()
      }
    }

    if (!this.status.paused) this.updateDownload("delete")
    await setDownloadStatus(this)
    this.closeIpcs();

    const enabled = await settings.get("temp") as boolean
    if (enabled && !this.status.paused) await this.moveTempFiles();
  }

  private async moveTempFiles() {
    const mode = await getOsuClientMode();
    const tempPath = await getTempPath();
    if (!tempPath) return;

    if (mode === "lazer") {
      await this.importTempFilesToLazer(tempPath);
      return;
    }

    const songsPath = await getSongsFolder();
    if (!songsPath) return;
    await fs.promises.mkdir(songsPath, { recursive: true }).catch(() => undefined);

    let files: string[] = [];
    try { files = await fs.promises.readdir(tempPath); } catch { return; }

    const allSetIds = new Set(this.status.all);
    const toMove = files.filter(file => {
      if (!file.endsWith(".osz")) return false;
      const setId = parseInt(file.split(".osz")[0], 10);
      return Number.isFinite(setId) && allSetIds.has(setId);
    });

    for (const file of toMove) {
      const oldPath = path.join(tempPath, file);
      const newPath = path.join(songsPath, file);
      try {
        if (fs.existsSync(newPath)) { await fs.promises.unlink(oldPath).catch(() => null); continue; }
        await fs.promises.rename(oldPath, newPath);
      } catch (err: any) {
        try { await fs.promises.copyFile(oldPath, newPath); await fs.promises.unlink(oldPath).catch(() => null); }
        catch { console.error("Failed to move downloaded map", oldPath, err); }
      }
    }
  }

  private async importTempFilesToLazer(tempPath: string) {
    let files: string[] = [];
    try { files = await fs.promises.readdir(tempPath); } catch { return; }
    const allSetIds = new Set(this.status.all);
    const toMove = files.filter(file => {
      if (!file.toLowerCase().endsWith(".osz")) return false;
      const setId = parseInt(file.split(".osz")[0], 10);
      return Number.isFinite(setId) && allSetIds.has(setId);
    });
    const lazerExeCandidates = [
      path.join(process.env.LOCALAPPDATA || "", "osulazer", "current", "osu!.exe"),
      path.join(process.env.LOCALAPPDATA || "", "osulazer", "osu!.exe"),
    ].filter(Boolean);
    const lazerExe = lazerExeCandidates.find((p) => fs.existsSync(p));

    for (const file of toMove) {
      const oszPath = path.join(tempPath, file);
      try {
        if (lazerExe) {
          const child = spawn(lazerExe, [oszPath], { detached: true, stdio: "ignore", windowsHide: true });
          child.on("error", () => undefined);
          child.unref();
        } else {
          await shell.openPath(oszPath);
        }
      } catch (e) {
        console.error("Failed to import map into osu!lazer", oszPath, e);
      }
    }
  }

  private async postData(url: string, body: unknown) {
    try {
      await axios.post(url, body);
    } catch(err) {
      if (err instanceof Error) {
        this.handleServerError(err)
      }
    }
  }

  public updateDownload(type: DownloadUpdateV2['Type']) {
    this.postData(`${serverUri}/v2/metrics/download/update`, {
      Client: clientId,
      Id: this.id,
      Type: type,
    } as DownloadUpdateV2)
  }

  private closeIpcs() {
    for (const ipc of this.ipcs) {
      try { ipc.close(); } catch {}
    }
    this.ipcs = [];
  }

  public pause() {
    this.status.paused = true
    emitStatus()
    this.updateDownload("pause")
    this.closeIpcs();
  }

  public getDownloadSpeed() {
    const elapsed = new Date().getTime() - this.startTime.getTime();
    return (this.downloadedSinceResume / 1024 / 1024) / (elapsed / 1000);
  }

  private handleServerError(err: Error) {
    if (err.message.includes("502")) {
      this.pause()
      window?.webContents.send("error", "Server is down");
      window?.webContents.send("server-down", true)

      this.interval = setInterval(() => {
        axios.get(`${serverUri}/api`).then(res => {
          if (res.status >= 200 && res.status <= 299) {
            window?.webContents.send("server-down", false)
            this.resume()
            clearInterval(this.interval)
          }
        })
      }, 1000)
    }
  }

  private getNextSetId() {
    return this.toDownload.shift()
  }

  private async downloadBeatmapSet(ipc: DownloadIPC): Promise<Status | (() => Promise<void>)> {
    if (shouldBeClosed) return Status.PAUSED
    if (this.status.paused) return Status.PAUSED

    const setId = this.getNextSetId()
    if (setId === undefined) return Status.FINISHED
    const downloadDir = await getDownloadPath()

    try {
      const before = new Date();
      const res = await ipc.download(setId.toString(), downloadDir, 0)
      const after = new Date();
      const difference = after.getTime() - before.getTime();

      const archivePath = path.join(downloadDir, `${setId}.osz`);
      await normalizeBeatmapArchive(archivePath);
      const modeForSet = normalizeVideoMode(this.videoModeBySet[String(setId)] ?? this.videoMode);
      if (modeForSet === "without") {
        await stripVideoFromArchive(archivePath);
      }

      beatmapIds.add(setId);
      this.status.completed.push(setId);
      this.status.totalProgress += res.Size;
      this.downloadedSinceResume += res.Size

      const speed = this.getDownloadSpeed()
      this.status.speed = speed

      this.postData(`${serverUri}/v2/metrics/download/beatmap`, {
        Client: clientId,
        Id: this.id,
        SetId: setId.toString(),
        Time: difference / Math.max(this.concurrentDownloads, 1)
      } as BeatmapDownloadV2);
    } catch (err) {
      console.log(setId, 'failed')
      this.status.failed.push(setId);
      this.status.failureReasons = {
        ...this.status.failureReasons,
        [setId]: (err instanceof Error ? err.message : String(err || "Unknown error")).slice(0, 300),
      };

      if (err instanceof Error) {
        this.handleServerError(err)
      }
    }

    emitStatus()
    return this.downloadBeatmapSet(ipc)
  }
}
