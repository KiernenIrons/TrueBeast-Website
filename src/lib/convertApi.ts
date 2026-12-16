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
export interface YtPrepared {
  id: string;
  name: string;
  mime: string;
  expected: number | null;
  /** Exact size, known only when the file is sent as-is. */
  size: number | null;
  /** The server has room for a fast (multi-connection) download. */
  parallel: boolean;
}

export async function ytPrepare(url: string, kind: 'video' | 'audio', quality: string, format: string, sound = true) {
  return json<YtPrepared>(await fetch(`${CONVERT_API}/api/yt/prepare`, {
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

// ---------------------------------------------------------------------------
// Fast downloads. Fly caps each connection at ~9 MB/s, so the file is fetched in
// 8 MB pieces over 6 connections (the server speaks HTTP/1.1 only, so these really
// are separate connections) and handed in order to public/yt-sw.js, which turns them
// into a normal browser download. Tested at ~57 MB/s (a 1.36 GB video in 24s).
// Falls back to ytStartDownload (one connection) where that can't work.
// ---------------------------------------------------------------------------

const PIECE = 8 << 20;
const CONNECTIONS = 6;
const AHEAD = 12; // max pieces fetched but not yet handed to the browser (~100 MB)

/** Can this browser do the fast download? (Safari's service-worker downloads are unreliable.) */
export function canFastDownload(): boolean {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return false;
  const ua = navigator.userAgent;
  return !(/Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS/.test(ua));
}

async function ytWorker(): Promise<ServiceWorker> {
  const reg = await navigator.serviceWorker.register('/yt-sw.js', { scope: '/__ytdl/', updateViaCache: 'none' });
  const sw = reg.active || reg.waiting || reg.installing;
  if (!sw) throw new Error('no service worker');
  if (sw.state !== 'activated') {
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('service worker timeout')), 10000);
      sw.addEventListener('statechange', () => { if (sw.state === 'activated') { clearTimeout(t); resolve(); } });
    });
  }
  return sw;
}

export interface FastDownload {
  done: Promise<void>;
  cancel: () => void;
}

/**
 * Downloads a prepared YouTube file over several connections and saves it through the
 * service worker. onProgress gets the bytes saved so far and the final size once known.
 * Rejects (before anything is saved) if the fast path can't start, so the caller can
 * fall back to ytStartDownload.
 */
export async function ytFastDownload(
  p: YtPrepared,
  onProgress: (saved: number, final: number | null) => void,
): Promise<FastDownload> {
  const sw = await ytWorker();
  const ch = new MessageChannel();
  const port = ch.port1;
  // One listener from the start: the worker's stream asks for its first pieces
  // ('pull') straight away, before 'ready', and missing those stalls it for good.
  let pulls = 0;                // pieces the service worker has asked for
  let onReady: (() => void) | null = null;
  let onPull: (() => void) | null = null;
  let onCancel: (() => void) | null = null;
  port.onmessage = (m) => {
    const t = m.data?.t;
    if (t === 'ready') onReady?.();
    else if (t === 'pull') { pulls++; onPull?.(); }
    else if (t === 'cancel') onCancel?.();
  };
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('service worker did not answer')), 5000);
    onReady = () => { clearTimeout(t); resolve(); };
    sw.postMessage({ type: 'yt-dl', id: p.id, name: p.name, mime: p.mime, size: p.size }, [ch.port2]);
  });
  await json(await fetch(`${CONVERT_API}/api/yt/fill/${p.id}`, { method: 'POST' }));

  const ac = new AbortController();
  let stopped = false;
  let next = 0;                 // next piece offset to fetch
  let end = Infinity;           // file size once a short piece / 204 shows it
  let final: number | null = p.size;
  let saved = 0;                // bytes handed to the browser
  const ready = new Map<number, ArrayBuffer>(); // offset -> piece, waiting for its turn
  let wake: (() => void) | null = null;
  const nudge = () => { const w = wake; wake = null; w?.(); };

  let finishResolve!: () => void;
  let finishReject!: (e: Error) => void;
  const done = new Promise<void>((res, rej) => { finishResolve = res; finishReject = rej; });
  done.catch(() => {});

  const finishServer = () => { fetch(`${CONVERT_API}/api/yt/finish/${p.id}`, { method: 'POST', keepalive: true }).catch(() => {}); };
  const stop = (err: Error | null) => {
    if (stopped) return;
    stopped = true;
    ac.abort();
    finishServer();
    if (err) { port.postMessage({ t: 'error', message: err.message }); finishReject(err); }
    else { port.postMessage({ t: 'end' }); finishResolve(); }
    nudge();
  };

  // Hand pieces to the service worker in order, as it asks for them.
  const deliver = () => {
    while (!stopped && pulls > 0 && ready.has(saved)) {
      const buf = ready.get(saved)!;
      ready.delete(saved);
      pulls--;
      saved += buf.byteLength;
      port.postMessage({ t: 'chunk', data: buf }, [buf]);
      onProgress(saved, final);
      nudge();
    }
    if (!stopped && saved >= end) stop(null);
  };
  onPull = deliver;
  onCancel = () => stop(new Error('The download was cancelled.'));

  const fetchPiece = async (start: number): Promise<ArrayBuffer | null> => {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(`${CONVERT_API}/api/yt/part/${p.id}?start=${start}&len=${PIECE}`, { signal: ac.signal, cache: 'no-store' });
        if (r.status === 204) return null;
        if (!r.ok) {
          let msg = `Server error (${r.status})`;
          try { msg = (await r.json()).error || msg; } catch { /* not json */ }
          // 4xx/502: the server knows it's over; retrying won't help.
          if (r.status < 500 || r.status === 502) throw Object.assign(new Error(msg), { final: true });
          throw new Error(msg);
        }
        const fs = r.headers.get('X-Final-Size');
        if (fs) final = +fs;
        return await r.arrayBuffer();
      } catch (e) {
        if (stopped || (e as { final?: boolean }).final || i >= 4) throw e;
        await new Promise((res) => setTimeout(res, 500 * (i + 1)));
      }
    }
  };

  const worker = async () => {
    while (!stopped && next < end) {
      // Don't run too far ahead of what the browser has taken.
      if (next - saved >= AHEAD * PIECE) { await new Promise<void>((r) => { wake = r; setTimeout(r, 500); }); continue; }
      const start = next;
      next += PIECE;
      const buf = await fetchPiece(start);
      if (stopped) return;
      if (!buf) { end = Math.min(end, start); deliver(); continue; }
      if (buf.byteLength < PIECE) end = Math.min(end, start + buf.byteLength);
      ready.set(start, buf);
      deliver();
    }
  };

  // The browser's download starts now (the service worker answers this address).
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = `/__ytdl/${p.id}/${encodeURIComponent(p.name)}`;
  document.body.appendChild(frame);
  done.finally(() => setTimeout(() => frame.remove(), 60_000)).catch(() => {});

  Promise.all(Array.from({ length: CONNECTIONS }, worker)).catch((e) => stop(e as Error));
  return { done, cancel: () => stop(new Error('The download was cancelled.')) };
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
