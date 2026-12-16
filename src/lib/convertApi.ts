// Client for the truebeast-convert server (convert-server/ in this repo, on Fly.io).
// Used by the File Converter and YouTube Downloader tools.

export const CONVERT_API = 'https://truebeast-convert.fly.dev';

export interface TargetGroup { label: string; formats: string[] }
export interface FormatEntry { group: string; targets: TargetGroup[] }
export type FormatMap = Record<string, FormatEntry>;

export interface JobState {
  id: string;
  status: 'queued' | 'running' | 'done' | 'error';
  stage: string;
  progress: number | null;
  error: string | null;
  name: string | null;
  size: number | null;
  position: number;
}

export interface YtInfo {
  id: string;
  title: string;
  author: string;
  duration: number;
  thumbnail: string;
  heights: number[];
}

async function json<T>(res: Response): Promise<T> {
  let body: any = null;
  try { body = await res.json(); } catch { /* not json */ }
  if (!res.ok) throw new Error(body?.error || `Server error (${res.status})`);
  return body as T;
}

let formatsPromise: Promise<FormatMap> | null = null;
export function getFormats(): Promise<FormatMap> {
  if (!formatsPromise) {
    formatsPromise = fetch(`${CONVERT_API}/api/formats`)
      .then((r) => json<{ targets: FormatMap }>(r))
      .then((b) => b.targets)
      .catch((e) => { formatsPromise = null; throw e; });
  }
  return formatsPromise;
}

const COMPOUND = ['tar.gz', 'tar.bz2', 'tar.xz'];
export function extOf(name: string): string {
  const n = name.toLowerCase();
  for (const c of COMPOUND) if (n.endsWith('.' + c)) return c;
  const i = n.lastIndexOf('.');
  return i >= 0 ? n.slice(i + 1) : '';
}

/** Uploads a file and starts converting it. Resolves with the job id. */
export function startConvert(
  file: File, to: string, opts: Record<string, unknown>,
  onUpload: (fraction: number) => void,
): { promise: Promise<string>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const q = new URLSearchParams({ name: file.name, to, opts: JSON.stringify(opts) });
  const promise = new Promise<string>((resolve, reject) => {
    xhr.open('POST', `${CONVERT_API}/api/convert?${q}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onUpload(e.loaded / e.total); };
    xhr.onload = () => {
      let body: any = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300 && body?.id) resolve(body.id);
      else reject(new Error(body?.error || `Upload failed (${xhr.status || 'network'})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('Cancelled'));
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}

export async function getJob(id: string): Promise<JobState> {
  return json<JobState>(await fetch(`${CONVERT_API}/api/jobs/${id}`, { cache: 'no-store' }));
}

export function cancelJob(id: string) {
  fetch(`${CONVERT_API}/api/jobs/${id}`, { method: 'DELETE' }).catch(() => {});
}

export const fileUrl = (id: string) => `${CONVERT_API}/api/jobs/${id}/file`;

/** Starts the browser download of a finished job. */
export function downloadJob(id: string) {
  const a = document.createElement('a');
  a.href = fileUrl(id);
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Polls a job until it finishes. Calls onUpdate on every poll. */
export function watchJob(id: string, onUpdate: (j: JobState) => void): () => void {
  let stopped = false;
  let fails = 0;
  const tick = async () => {
    if (stopped) return;
    try {
      const j = await getJob(id);
      fails = 0;
      onUpdate(j);
      if (j.status === 'done' || j.status === 'error') return;
    } catch (e) {
      if (++fails >= 5) {
        onUpdate({ id, status: 'error', stage: '', progress: null, error: (e as Error).message, name: null, size: null, position: 0 });
        return;
      }
    }
    setTimeout(tick, 1000);
  };
  tick();
  return () => { stopped = true; };
}

export async function ytInfo(url: string): Promise<YtInfo> {
  return json<YtInfo>(await fetch(`${CONVERT_API}/api/yt/info`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
  }));
}

export interface YtTicket {
  status: 'ready' | 'sending' | 'done' | 'error';
  error: string | null;
  sent: number;
  size: number | null;
  name: string;
}

/**
 * Picks the streams for a YouTube download. The file itself is then streamed
 * straight to the browser by ytStartDownload (it starts in about a second).
 */
export async function ytPrepare(url: string, kind: 'video' | 'audio', quality: string, format: string, sound = true) {
  return json<{ id: string; name: string; expected: number | null }>(await fetch(`${CONVERT_API}/api/yt/prepare`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, kind, quality, format, sound }),
  }));
}

/** Hands the stream to the browser's own downloader. */
export function ytStartDownload(id: string) {
  const a = document.createElement('a');
  a.href = `${CONVERT_API}/api/yt/stream/${id}`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Polls how far the server has got sending a download. */
export function watchTicket(id: string, onUpdate: (t: YtTicket) => void): () => void {
  let stopped = false;
  let fails = 0;
  const tick = async () => {
    if (stopped) return;
    try {
      const t = await json<YtTicket>(await fetch(`${CONVERT_API}/api/yt/ticket/${id}`, { cache: 'no-store' }));
      fails = 0;
      onUpdate(t);
      if (t.status === 'done' || t.status === 'error') return;
    } catch {
      if (++fails >= 10) return; // the browser's own download bar still shows progress
    }
    setTimeout(tick, 1000);
  };
  tick();
  return () => { stopped = true; };
}

export function formatBytes(n: number | null | undefined): string {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function formatDuration(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
