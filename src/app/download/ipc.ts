import { binaryPath } from './binary';
import IPC from 'ipc-node-go';

interface DownloadResponse {
  Size: number;
  Failed: boolean;
}

interface DownloadRequest {
	index: number;
  setId: string;
  out: string;
}

export class DownloadIPC {
  private binary = new Promise<void>((res) => {
    binaryPath.then(() => res())
  });

  private ipc: IPC;
  private queue: DownloadRequest[] = [];
  private available = true;
  private pending = new Map<string, { resolve: (data: DownloadResponse) => void; reject: (err: Error) => void; timeout: NodeJS.Timeout }>();
  private binaryPathValue = "";
  private closed = false;

  constructor() {
    binaryPath.then(path => {
      this.binaryPathValue = path;
      this.ipc = new IPC(path);
      this.ipc.on('log', console.log)
      this.ipc.on('available', () => {
        const request = this.queue.shift();
        if (!request) return this.available = true;
        this.ipc.send('download', request);
      })

      this.ipc.init();
    })
  }

  public async download(setId: string, out: string, index = 0) {
    const request: DownloadRequest = {
      setId,
      out,
      index
    }

    await this.binary;

    return new Promise<DownloadResponse>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.queue = this.queue.filter(item => item.setId !== setId);
        this.pending.delete(setId);
        this.restartAfterFailure();
        reject(new Error(`Download timed out after 3 minutes (beatmap ${setId})`));
      }, 3 * 60 * 1000);

      this.pending.set(setId, { resolve, reject, timeout });

      this.ipc.removeAllListeners(setId);
      this.ipc.on(setId, (data, err) => {
        const pending = this.pending.get(setId);
        if (!pending) return;
        clearTimeout(pending.timeout);
        this.pending.delete(setId);
        this.available = true;
        if (err) pending.reject(err instanceof Error ? err : new Error(String(err)));
        else pending.resolve(data as DownloadResponse);
      });

      if (this.available) {
        this.available = false;
        this.ipc.send('download', request);
      } else {
        this.queue.push(request);
      }
    });
  }

  private restartAfterFailure() {
    if (this.closed) return;
    try {
      this.ipc?.kill();
    } catch {}

    for (const pending of Array.from(this.pending.values())) {
      clearTimeout(pending.timeout);
      pending.reject(new Error("Download worker restarted"));
    }
    this.pending.clear();
    this.queue = [];
    this.available = true;

    if (!this.binaryPathValue) return;
    this.ipc = new IPC(this.binaryPathValue);
    this.ipc.on('log', console.log);
    this.ipc.on('available', () => {
      const request = this.queue.shift();
      if (!request) return this.available = true;
      this.ipc.send('download', request);
    });
    this.ipc.init();
  }

  public close() {
    this.closed = true;
    for (const pending of Array.from(this.pending.values())) clearTimeout(pending.timeout);
    this.pending.clear();
    this.queue = [];
    try {
      this.ipc?.kill();
    } catch {}
  }
}
