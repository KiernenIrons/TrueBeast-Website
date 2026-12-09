// Screenshots each page in og-pages.json into dist/og/<slug>.jpg for link
// previews (Discord, X, iMessage...). Runs after `npm run build` in the Pages
// deploy (and on the daily schedule), so previews always show the live site.
//
//   node scripts/og-screenshots.mjs      (CHROME_PATH overrides the browser)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const outDir = path.join(dist, 'og');
const { pages } = JSON.parse(fs.readFileSync(path.join(root, 'og-pages.json'), 'utf8'));
const PORT = 4180;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg',
};

// Static server for dist with the same fallbacks as GitHub Pages + the SPA.
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(dist, pathname);
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) file = path.join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));

const chrome = process.env.CHROME_PATH
  || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
if (!chrome) throw new Error('No Chrome found: set CHROME_PATH');

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1.5 });
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('tb-theme', 'dark');
  localStorage.setItem('tb-perf', 'fast');
});

fs.mkdirSync(outDir, { recursive: true });
const failed = [];
for (const p of pages) {
  if (p.image) continue;
  const file = path.join(outDir, `${p.slug}.jpg`);
  try {
    await page.goto(`http://localhost:${PORT}/${p.route}`, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
    await page.evaluate(async () => {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('active'));
      await document.fonts.ready;
      await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 8000); })));
    });
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
    console.log(`og: ${p.slug}.jpg`);
  } catch (err) {
    console.warn(`og: ${p.slug} failed: ${err.message}`);
    failed.push(p.slug);
  }
}
await browser.close();
server.close();

// Never leave a preview pointing at a missing file.
const home = path.join(outDir, 'home.jpg');
for (const slug of failed) if (fs.existsSync(home)) fs.copyFileSync(home, path.join(outDir, `${slug}.jpg`));
