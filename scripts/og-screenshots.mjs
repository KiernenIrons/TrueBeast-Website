// Screenshots every page (see scripts/og-routes.mjs: all App.tsx routes +
// merch products) into dist/og/<slug>.jpg for link previews (Discord, X,
// iMessage...). Runs after `npm run build` in the Pages deploy (and on the
// daily schedule), so previews always show the latest version of each page.
// Pages with no title in og-pages.json also take the title/description the
// rendered page sets for itself.
//
//   node scripts/og-screenshots.mjs      (CHROME_PATH overrides the browser)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { allPages, writeOgHtml, buildVersion } from './og-routes.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const outDir = path.join(dist, 'og');
const buildFile = path.join(root, '.og-build.json');
const build = fs.existsSync(buildFile)
  ? JSON.parse(fs.readFileSync(buildFile, 'utf8'))
  : { version: buildVersion(), base: null, pages: await allPages(root) };
const { pages, version } = build;
// Untouched built page (dist/index.html is the home page's copy by now).
const base = build.base || fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const DEFAULT_TITLE = /^TrueBeast( \| Kiernen Irons)?$/;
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

// One browser per worker: background tabs in one browser barely ran side by side.
const ARGS = ['--no-sandbox', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
const browsers = [];
async function newTab() {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ARGS });
  browsers.push(browser);
  const [page] = await browser.pages();
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1.5 });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('tb-theme', 'dark');
    localStorage.setItem('tb-perf', 'fast');
  });
  return page;
}

fs.mkdirSync(outDir, { recursive: true });
const failed = [];
// Several tabs at once (most of each page's time is waiting, not CPU).
const TABS = Number(process.env.OG_TABS) || 4;
const queue = pages.filter((p) => !p.image);
await Promise.all(Array.from({ length: Math.min(TABS, queue.length) }, async () => {
  const page = await newTab();
  for (let p = queue.shift(); p; p = queue.shift()) await shoot(page, p);
}));
await Promise.all(browsers.map((b) => b.close()));

async function shoot(page, p) {
  const file = path.join(outDir, `${p.slug}.jpg`);
  try {
    const t0 = Date.now();
    await page.goto(`http://localhost:${PORT}/${p.route}`, { waitUntil: 'networkidle2', timeout: 30000 }).catch(() => {});
    const t1 = Date.now();
    await page.evaluate(async () => {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('active'));
      await document.fonts.ready;
      await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000); })));
    });
    const t2 = Date.now();
    await new Promise((r) => setTimeout(r, 1500));
    await page.screenshot({ path: file, type: 'jpeg', quality: 82 });
    if (process.env.OG_DEBUG) console.log(`  ${p.slug}: load ${t1 - t0}ms, fonts+images ${t2 - t1}ms, shot ${Date.now() - t2 - 1500}ms`);
    if (p.auto) {
      const meta = await page.evaluate(() => ({
        title: document.title,
        description: [...document.querySelectorAll('meta[name="description"]')].pop()?.getAttribute('content') || '',
      }));
      if (meta.title && !DEFAULT_TITLE.test(meta.title.trim())) {
        writeOgHtml(dist, base, { ...p, title: meta.title.trim(), description: meta.description.trim() || p.description }, version);
      }
    }
    console.log(`og: ${p.slug}.jpg`);
  } catch (err) {
    console.warn(`og: ${p.slug} failed: ${err.message}`);
    failed.push(p.slug);
  }
}
server.close();

// Never leave a preview pointing at a missing file.
const home = path.join(outDir, 'home.jpg');
for (const slug of failed) if (fs.existsSync(home)) fs.copyFileSync(home, path.join(outDir, `${slug}.jpg`));
