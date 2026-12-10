class AssetQueue {
  private readonly waiting: Array<() => void> = [];
  private active = 0;
  peak = 0;

  constructor(readonly limit: number) {}

  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      const cancel = () => {
        const index = this.waiting.indexOf(start);
        if (index !== -1) this.waiting.splice(index, 1);
        reject(signal?.reason);
      };
      const start = () => {
        signal?.removeEventListener('abort', cancel);
        this.active++;
        this.peak = Math.max(this.peak, this.active);
        Promise.resolve().then(() => {
          signal?.throwIfAborted();
          return task();
        }).then(resolve, reject).finally(() => {
          this.active--;
          this.waiting.shift()?.();
        });
      };
      if (signal?.aborted) reject(signal.reason);
      else if (this.active < this.limit) start();
      else {
        this.waiting.push(start);
        signal?.addEventListener('abort', cancel, { once: true });
      }
    });
  }
}

const downloads = new AssetQueue(2);
const decodes = new AssetQueue(1);

export function downloadOceanStarAsset(url: string, signal?: AbortSignal, bytes?: number): Promise<ArrayBuffer> {
  return downloads.run(async () => {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.arrayBuffer();
      if (bytes !== undefined && data.byteLength !== bytes) throw new Error('unexpected asset length');
      return data;
    } catch (error) {
      signal?.throwIfAborted();
      throw new Error(`${url}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }, signal);
}

export function decodeOceanStarAsset<T>(decode: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return decodes.run(decode, signal);
}

export function oceanStarAssetQueueStats() {
  return {
    downloadLimit: downloads.limit,
    decodeLimit: decodes.limit,
    peakDownloads: downloads.peak,
    peakDecodes: decodes.peak,
  };
}
