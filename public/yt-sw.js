// Service worker for the YouTube Downloader's fast downloads (scope: /__ytdl/ only).
//
// The convert server's host (Fly) caps each connection at ~9 MB/s, so the page fetches
// the file in pieces over several connections at once (src/lib/convertApi.ts,
// ytFastDownload) and passes them here in order over a MessageChannel. This worker
// answers the page's hidden /__ytdl/<id>/<name> iframe with a stream of those pieces
// marked as an attachment, so the browser saves it as a normal download.

const pending = new Map(); // id -> { stream, name, mime, size }

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || d.type !== 'yt-dl' || !e.ports[0]) return;
  const port = e.ports[0];
  let ctrl = null;
  let waiting = null; // resolves the current pull once a piece arrives
  const stream = new ReadableStream({
    start(c) { ctrl = c; },
    // Ask the page for the next piece only when the browser wants more, so a slow
    // disk never makes the page hold gigabytes in memory.
    pull() {
      return new Promise((resolve) => {
        waiting = resolve;
        port.postMessage({ t: 'pull' });
      });
    },
    cancel() { port.postMessage({ t: 'cancel' }); },
  }, new CountQueuingStrategy({ highWaterMark: 2 }));

  port.onmessage = (m) => {
    const x = m.data;
    if (x.t === 'chunk') {
      ctrl.enqueue(new Uint8Array(x.data));
      if (waiting) { const w = waiting; waiting = null; w(); }
    } else if (x.t === 'end') {
      ctrl.close();
      if (waiting) { const w = waiting; waiting = null; w(); }
    } else if (x.t === 'error') {
      ctrl.error(new Error(x.message || 'Download failed'));
    }
  };
  pending.set(d.id, { stream, name: d.name, mime: d.mime, size: d.size });
  port.postMessage({ t: 'ready' });
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  const m = u.pathname.match(/^\/__ytdl\/([\w-]+)\//);
  if (!m) return;
  const p = pending.get(m[1]);
  if (!p) {
    e.respondWith(new Response('This download has expired. Start it again from the YouTube Downloader.', {
      status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    }));
    return;
  }
  pending.delete(m[1]);
  const ascii = p.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  const headers = {
    'Content-Type': p.mime || 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(p.name)}`,
    'X-Content-Type-Options': 'nosniff',
  };
  if (p.size) headers['Content-Length'] = String(p.size);
  e.respondWith(new Response(p.stream, { headers }));
});
