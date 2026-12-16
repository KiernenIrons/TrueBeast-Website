// TrueBeast file converter + YouTube downloader (truebeast-convert on Fly.io).
// Used by truebeast.io/tools/file-converter and /tools/youtube-downloader.
// Holds no secrets. Files live in /tmp/jobs and are deleted an hour after the job.
//
// API
//   GET  /api/formats                      -> { targets: { ext: { group, targets:[{label, formats}] } } }
//   POST /api/convert?name=&to=&opts=      -> raw file body; { id }
//   POST /api/yt/info      { url }         -> { title, author, duration, thumbnail, heights }
//   POST /api/yt/download  { url, kind, quality, format, sound? } -> { id }  (sound:false = video with no audio track)
//   GET  /api/jobs/:id                     -> { status, progress, stage, error, name, size }
//   GET  /api/jobs/:id/file                -> the result
//   DELETE /api/jobs/:id                   -> cancel + delete

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const F = require('./formats');

const PORT = 8080;
const ROOT = '/tmp/jobs';
const MAX_UPLOAD = 500 * 1024 * 1024;
const JOB_TTL = 60 * 60 * 1000;
const MAX_RUNNING = 2;
const MAX_ACTIVE_PER_IP = 4;
const MAX_JOBS_PER_HOUR = 60;
const MAX_YT_SECONDS = 4 * 60 * 60;

const ORIGINS = new Set([
  'https://truebeast.io', 'https://www.truebeast.io',
  'http://localhost:5173', 'http://localhost:4173', 'http://127.0.0.1:5173',
]);

const IM = fs.existsSync('/usr/bin/magick') ? 'magick' : 'convert';
const SEVEN = '7z'; // the Dockerfile makes sure this exists

fs.mkdirSync(ROOT, { recursive: true });

// ---------------------------------------------------------------------------
// Jobs + queue
// ---------------------------------------------------------------------------

const jobs = new Map();
const queue = [];
let running = 0;
const hits = new Map(); // ip -> [timestamps]

function rateOk(ip, bucket, limit) {
  const key = bucket + ip;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 3600e3);
  if (list.length >= limit) { hits.set(key, list); return false; }
  list.push(now);
  hits.set(key, list);
  return true;
}

function activeFor(ip) {
  let n = 0;
  for (const j of jobs.values()) if (j.ip === ip && (j.status === 'queued' || j.status === 'running')) n++;
  return n;
}

function newJob(ip, kind) {
  const id = crypto.randomBytes(12).toString('hex');
  const dir = path.join(ROOT, id);
  fs.mkdirSync(dir, { recursive: true });
  const job = {
    id, ip, kind, dir, status: 'queued', progress: null, stage: 'Waiting in line',
    error: null, outPath: null, outName: null, created: Date.now(), procs: new Set(), cancelled: false,
  };
  jobs.set(id, job);
  return job;
}

function enqueue(job, fn) {
  job.run = fn;
  queue.push(job);
  pump();
}

function pump() {
  while (running < MAX_RUNNING && queue.length) {
    const job = queue.shift();
    if (job.cancelled) continue;
    running++;
    job.status = 'running';
    job.stage = 'Starting';
    Promise.resolve()
      .then(() => job.run(job))
      .then(async ({ file, name }) => {
        if (job.cancelled) return;
        const st = await fsp.stat(file);
        job.outPath = file;
        job.outName = name;
        job.size = st.size;
        job.progress = 1;
        job.stage = 'Done';
        job.status = 'done';
      })
      .catch((err) => {
        if (job.cancelled) return;
        console.error(`[job ${job.id}]`, err && err.message);
        job.status = 'error';
        job.error = friendly(err);
      })
      .finally(() => {
        for (const p of job.procs) try { p.kill('SIGKILL'); } catch {}
        running--;
        pump();
      });
  }
}

function friendly(err) {
  const m = String((err && err.userMessage) || (err && err.message) || err || '');
  if (err && err.userMessage) return err.userMessage;
  if (/timed out/i.test(m)) return 'That took too long, so it was stopped. Try a smaller file.';
  return 'Conversion failed. The file may be damaged or in a form we cannot read.';
}

function userError(msg) {
  const e = new Error(msg);
  e.userMessage = msg;
  return e;
}

async function removeJob(job) {
  job.cancelled = true;
  for (const p of job.procs) try { p.kill('SIGKILL'); } catch {}
  jobs.delete(job.id);
  await fsp.rm(job.dir, { recursive: true, force: true }).catch(() => {});
}

setInterval(() => {
  const now = Date.now();
  for (const j of jobs.values()) if (now - j.created > JOB_TTL) removeJob(j);
}, 60e3).unref();

// ---------------------------------------------------------------------------
// Process helper
// ---------------------------------------------------------------------------

function run(job, cmd, args, { cwd, timeout = 15 * 60e3, onStdout, onStderr, env } = {}) {
  return new Promise((resolve, reject) => {
    if (job && job.cancelled) return reject(new Error('cancelled'));
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    if (job) job.procs.add(p);
    let out = '';
    let errTail = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${cmd} timed out`)); }, timeout);
    p.stdout.on('data', (d) => {
      const s = d.toString();
      if (out.length < 8e6) out += s;
      if (onStdout) onStdout(s);
    });
    p.stderr.on('data', (d) => {
      const s = d.toString();
      errTail = (errTail + s).slice(-4000);
      if (onStderr) onStderr(s);
    });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (job) job.procs.delete(p);
      if (code === 0) resolve(out);
      else {
        const e = new Error(`${cmd} exited ${code}: ${errTail.slice(-600)}`);
        e.stderr = errTail;
        reject(e);
      }
    });
  });
}

async function listFiles(dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(p)));
    else out.push(p);
  }
  return out;
}

async function zipFiles(job, files, outZip) {
  const dir = path.dirname(files[0]);
  await run(job, SEVEN, ['a', '-tzip', '-mx=5', outZip, ...files.map((f) => path.basename(f))], { cwd: dir });
  return outZip;
}

// ---------------------------------------------------------------------------
// Converters
// ---------------------------------------------------------------------------

const QUALITY = { high: { crf: 19, q: 92, ab: '256k' }, balanced: { crf: 24, q: 82, ab: '192k' }, small: { crf: 30, q: 65, ab: '128k' } };

async function probeDuration(job, file) {
  try {
    const out = await run(job, 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 60e3 });
    const d = parseFloat(out);
    return Number.isFinite(d) ? d : 0;
  } catch { return 0; }
}

function audioCodec(to, opts) {
  const ab = opts.bitrate ? `${opts.bitrate}k` : QUALITY[opts.quality || 'high'].ab;
  switch (to) {
    case 'mp3': return ['-c:a', 'libmp3lame', '-b:a', ab];
    case 'wav': return ['-c:a', 'pcm_s16le'];
    case 'flac': return ['-c:a', 'flac'];
    case 'aiff': return ['-c:a', 'pcm_s16be'];
    case 'aac': return ['-c:a', 'aac', '-b:a', ab, '-f', 'adts'];
    case 'm4a': return ['-c:a', 'aac', '-b:a', ab, '-f', 'ipod'];
    case 'm4r': return ['-c:a', 'aac', '-b:a', ab, '-f', 'ipod'];
    case 'ogg': return ['-c:a', 'libvorbis', '-b:a', ab];
    case 'opus': return ['-c:a', 'libopus', '-b:a', ab];
    case 'wma': return ['-c:a', 'wmav2', '-b:a', ab];
    case 'ac3': return ['-c:a', 'ac3', '-b:a', ab];
    default: return [];
  }
}

function videoCodec(to, opts) {
  const { crf } = QUALITY[opts.quality || 'balanced'];
  const noAudio = opts.mute ? ['-an'] : null;
  const a = (args) => noAudio || args;
  const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'];
  switch (to) {
    case 'mp4': case 'm4v': return [...h264, ...a(['-c:a', 'aac', '-b:a', '192k']), '-movflags', '+faststart'];
    case 'mov': return [...h264, ...a(['-c:a', 'aac', '-b:a', '192k']), '-movflags', '+faststart'];
    case 'mkv': return [...h264, ...a(['-c:a', 'aac', '-b:a', '192k'])];
    case 'flv': return [...h264, ...a(['-c:a', 'aac', '-b:a', '160k'])];
    case 'webm': return ['-c:v', 'libvpx-vp9', '-crf', String(crf + 8), '-b:v', '0', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-pix_fmt', 'yuv420p', ...a(['-c:a', 'libopus', '-b:a', '128k'])];
    case 'avi': return ['-c:v', 'mpeg4', '-q:v', String(Math.max(2, Math.round(crf / 6))), '-vtag', 'xvid', ...a(['-c:a', 'libmp3lame', '-b:a', '192k'])];
    case 'wmv': return ['-c:v', 'wmv2', '-q:v', String(Math.max(2, Math.round(crf / 6))), ...a(['-c:a', 'wmav2', '-b:a', '192k'])];
    case 'mpeg': return ['-c:v', 'mpeg2video', '-q:v', String(Math.max(2, Math.round(crf / 6))), ...a(['-c:a', 'mp2', '-b:a', '192k']), '-f', 'mpeg'];
    case '3gp': return ['-c:v', 'libx264', '-profile:v', 'baseline', '-preset', 'veryfast', '-crf', String(crf + 2), '-pix_fmt', 'yuv420p', ...a(['-c:a', 'aac', '-b:a', '96k', '-ac', '1'])];
    case 'ogv': return ['-c:v', 'libtheora', '-q:v', String(Math.max(3, 10 - Math.round(crf / 4))), ...a(['-c:a', 'libvorbis', '-q:a', '5'])];
    default: return h264;
  }
}

async function ffmpegConvert(job, input, from, to, opts) {
  const out = path.join(job.dir, 'out', `result.${to}`);
  await fsp.mkdir(path.dirname(out), { recursive: true });
  const duration = await probeDuration(job, input);
  const args = ['-hide_banner', '-nostdin', '-y', '-i', input, '-progress', 'pipe:1', '-nostats', '-map_metadata', '0'];
  const isAudioOut = F.AUDIO_OUT.includes(to);

  if (to === 'gif') {
    const w = Math.min(Math.max(parseInt(opts.width, 10) || 480, 64), 1280);
    const fps = Math.min(Math.max(parseInt(opts.fps, 10) || 12, 5), 30);
    args.push('-filter_complex',
      `fps=${fps},scale='min(${w},iw)':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
      '-loop', '0');
  } else if (isAudioOut) {
    args.push('-vn', ...audioCodec(to, opts));
  } else {
    const h = parseInt(opts.height, 10);
    const scale = h > 0 ? `scale=-2:'min(${h},ih)'` : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
    args.push('-vf', scale, ...videoCodec(to, opts));
  }
  args.push(out);

  job.stage = 'Converting';
  job.progress = duration ? 0 : null;
  await run(job, 'ffmpeg', args, {
    timeout: 45 * 60e3,
    onStdout: (s) => {
      const m = s.match(/out_time_us=(\d+)/g);
      if (m && duration) {
        const us = parseInt(m[m.length - 1].split('=')[1], 10);
        job.progress = Math.min(0.99, us / 1e6 / duration);
      }
    },
  });
  return out;
}

const IM_CODER = { jpg: 'jpeg', jpeg: 'jpeg', jfif: 'jpeg', tif: 'tiff', heif: 'heic', ai: 'pdf' };
const coder = (ext) => IM_CODER[ext] || ext;

async function imageConvert(job, input, from, to, opts) {
  const outDir = path.join(job.dir, 'out');
  await fsp.mkdir(outDir, { recursive: true });
  const out = path.join(outDir, `result.${to}`);
  job.stage = 'Converting';

  let src = input;
  let srcFrom = from;
  if (from === 'svg') {
    if (to === 'pdf') {
      await run(job, 'rsvg-convert', ['-f', 'pdf', '-o', out, input], { timeout: 120e3 });
      return out;
    }
    src = path.join(job.dir, 'svg.png');
    const w = parseInt(opts.width, 10);
    await run(job, 'rsvg-convert', [...(w > 0 ? ['-w', String(Math.min(w, 8000)), '--keep-aspect-ratio'] : []), '-f', 'png', '-o', src, input], { timeout: 120e3 });
    srcFrom = 'png';
  }

  const animated = (srcFrom === 'gif' || srcFrom === 'webp') && (to === 'gif' || to === 'webp');
  const multiPage = to === 'pdf' || to === 'tiff';
  const args = [];
  if (['pdf', 'eps', 'ps', 'ai'].includes(srcFrom)) args.push('-density', '200');
  const frame = animated || multiPage ? '' : '[0]';
  args.push(`${coder(srcFrom)}:${src}${frame}`, '-auto-orient');
  const w = parseInt(opts.width, 10);
  if (w > 0 && from !== 'svg') args.push('-resize', `${Math.min(w, 16000)}x${Math.min(w, 16000)}>`);
  const q = Math.min(Math.max(parseInt(opts.quality, 10) || 90, 1), 100);
  if (to === 'jpg' || to === 'bmp' || to === 'pdf') args.push('-background', 'white', '-alpha', 'remove', '-alpha', 'off');
  if (to === 'jpg' || to === 'webp' || to === 'avif') args.push('-quality', String(q));
  if (to === 'png') args.push('-define', 'png:compression-level=9');
  if (to === 'ico') args.push('-background', 'none', '-define', 'icon:auto-resize=256,128,64,48,32,16');
  if (to === 'gif' && !animated) args.push('-layers', 'optimize');
  args.push(`${coder(to)}:${out}`);
  await run(job, IM, args, { timeout: 5 * 60e3 });
  return out;
}

async function pdfToImages(job, input, to, opts) {
  const outDir = path.join(job.dir, 'pages');
  await fsp.mkdir(outDir, { recursive: true });
  job.stage = 'Rendering pages';
  const dpi = Math.min(Math.max(parseInt(opts.dpi, 10) || 150, 50), 300);
  const fmt = to === 'jpg' ? ['-jpeg', '-jpegopt', 'quality=90'] : ['-png'];
  await run(job, 'pdftoppm', ['-r', String(dpi), ...fmt, input, path.join(outDir, 'page')], { timeout: 10 * 60e3 });
  const files = (await fsp.readdir(outDir)).sort().map((f) => path.join(outDir, f));
  if (!files.length) throw new Error('no pages');
  if (files.length === 1) return files[0];
  job.stage = 'Zipping pages';
  return zipFiles(job, files, path.join(job.dir, 'pages.zip'));
}

const LO_FILTER = {
  writer: {
    pdf: 'pdf:writer_pdf_Export', docx: 'docx:MS Word 2007 XML', doc: 'doc:MS Word 97', odt: 'odt',
    rtf: 'rtf:Rich Text Format', txt: 'txt:Text (encoded):UTF8', html: 'html:XHTML Writer File:UTF8', epub: 'epub',
  },
  calc: {
    pdf: 'pdf:calc_pdf_Export', xlsx: 'xlsx:Calc MS Excel 2007 XML', xls: 'xls:MS Excel 97', ods: 'ods',
    csv: 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,true,false,false', tsv: 'csv:Text - txt - csv (StarCalc):9,34,76,1,,0,false,true,true,false,false',
    html: 'html:XHTML Calc File:UTF8',
  },
  impress: {
    pdf: 'pdf:impress_pdf_Export', pptx: 'pptx:Impress MS PowerPoint 2007 XML', ppt: 'ppt:MS PowerPoint 97', odp: 'odp',
  },
};

async function office(job, input, from, to) {
  const group = F.groupOf(from);
  const family = group === 'spreadsheet' ? 'calc' : group === 'presentation' ? 'impress' : 'writer';
  const filter = LO_FILTER[family][to];
  if (!filter) throw userError(`Can't turn .${from} into .${to}.`);
  const outDir = path.join(job.dir, `lo-${from}-${to}`);
  await fsp.mkdir(outDir, { recursive: true });
  const args = [`-env:UserInstallation=file://${job.dir}/lo-profile`, '--headless', '--norestore', '--nolockcheck'];
  if (from === 'pdf') args.push('--infilter=writer_pdf_import');
  if (from === 'csv') args.push('--infilter=CSV:44,34,76');
  if (from === 'tsv') args.push('--infilter=CSV:9,34,76');
  if (from === 'txt') args.push('--infilter=Text (encoded):UTF8');
  args.push('--convert-to', filter, '--outdir', outDir, input);
  job.stage = 'Converting';
  await run(job, 'soffice', args, { timeout: 5 * 60e3, env: { HOME: job.dir } });
  const files = await fsp.readdir(outDir);
  if (!files.length) throw new Error('LibreOffice produced no file');
  const produced = path.join(outDir, files[0]);
  const final = path.join(outDir, `result.${to}`);
  if (produced !== final) await fsp.rename(produced, final);
  return final;
}

const PANDOC_READ = { md: 'markdown', html: 'html', docx: 'docx', odt: 'odt', epub: 'epub', fb2: 'fb2', rtf: 'rtf' };
const PANDOC_WRITE = { md: 'gfm', html: 'html', docx: 'docx', odt: 'odt', epub: 'epub', txt: 'plain', rtf: 'rtf' };

async function pandoc(job, input, from, to) {
  const out = path.join(job.dir, `pd-${from}-${to}.${to}`);
  const args = [input, '-f', PANDOC_READ[from], '-t', PANDOC_WRITE[to], '-o', out];
  if (to === 'html' || to === 'rtf') args.push('--standalone', '--embed-resources');
  if (to === 'md' || to === 'txt') args.push('--wrap=none');
  job.stage = 'Converting';
  await run(job, 'pandoc', args, { timeout: 5 * 60e3, cwd: job.dir });
  return out;
}

async function archiveConvert(job, input, from, to) {
  const x = path.join(job.dir, 'x');
  await fsp.mkdir(x, { recursive: true });
  job.stage = 'Unpacking';
  if (from === 'tar' || from.startsWith('tar.') || ['tgz', 'tbz2', 'txz'].includes(from)) {
    await run(job, 'tar', ['-xf', input, '-C', x, '--no-same-owner', '--no-same-permissions'], { timeout: 5 * 60e3 });
  } else {
    await run(job, SEVEN, ['x', '-y', `-o${x}`, input], { timeout: 5 * 60e3 });
  }
  const files = await listFiles(x);
  if (!files.length) throw userError('That archive is empty.');
  job.stage = 'Packing';
  const out = path.join(job.dir, `result.${to}`);
  if (to === 'zip') await run(job, SEVEN, ['a', '-tzip', '-mx=6', out, '.'], { cwd: x, timeout: 10 * 60e3 });
  else if (to === '7z') await run(job, SEVEN, ['a', '-t7z', '-mx=7', out, '.'], { cwd: x, timeout: 10 * 60e3 });
  else if (to === 'tar') await run(job, 'tar', ['-cf', out, '-C', x, '.'], { timeout: 10 * 60e3 });
  else if (to === 'tar.gz') await run(job, 'tar', ['-czf', out, '-C', x, '.'], { timeout: 10 * 60e3 });
  return out;
}

const FONT_PY = `
import sys
from fontTools.ttLib import TTFont
src, dst, flavor = sys.argv[1], sys.argv[2], sys.argv[3]
f = TTFont(src)
f.flavor = None if flavor == 'none' else flavor
f.save(dst)
`;

async function fontConvert(job, input, from, to) {
  const out = path.join(job.dir, `result.${to}`);
  job.stage = 'Converting';
  const flavor = to === 'woff' ? 'woff' : to === 'woff2' ? 'woff2' : 'none';
  await run(job, 'python3', ['-c', FONT_PY, input, out, flavor], { timeout: 120e3 });
  return out;
}

// Turns one file into another, chaining tools when no single tool does it.
async function convert(job, input, from, to, opts) {
  const g = F.groupOf(from);
  from = F.norm(from);

  if ((g === 'video' || g === 'audio') || (from === 'gif' && ['mp4', 'webm', 'mov'].includes(to))) {
    return ffmpegConvert(job, input, from, to, opts);
  }
  if (g === 'image' || g === 'vector') return imageConvert(job, input, from, to, opts);
  if (g === 'font') return fontConvert(job, input, from, to);
  if (g === 'archive') return archiveConvert(job, input, from, to);

  if (g === 'pdf') {
    if (to === 'png' || to === 'jpg') return pdfToImages(job, input, to, opts);
    if (to === 'txt') {
      const out = path.join(job.dir, 'result.txt');
      job.stage = 'Extracting text';
      await run(job, 'pdftotext', ['-layout', '-enc', 'UTF-8', input, out], { timeout: 5 * 60e3 });
      return out;
    }
    if (to === 'html') {
      const out = path.join(job.dir, 'result.html');
      job.stage = 'Converting';
      await run(job, 'pdftohtml', ['-s', '-noframes', '-i', '-q', '-enc', 'UTF-8', input, out], { timeout: 5 * 60e3 });
      return out;
    }
    return office(job, input, 'pdf', to);
  }

  // Documents, spreadsheets, presentations, ebooks
  if (to === 'png' || to === 'jpg') {
    const pdf = await convert(job, input, from, 'pdf', opts);
    return pdfToImages(job, pdf, to, opts);
  }
  if (from === 'md' || g === 'ebook') {
    if (PANDOC_WRITE[to]) return pandoc(job, input, from, to);
    const docx = await pandoc(job, input, from, 'docx');
    return office(job, docx, 'docx', to);
  }
  if (to === 'md') {
    if (PANDOC_READ[from]) return pandoc(job, input, from, 'md');
    const docx = await office(job, input, from, 'docx');
    return pandoc(job, docx, 'docx', 'md');
  }
  return office(job, input, from, to);
}

// ---------------------------------------------------------------------------
// YouTube (yt-dlp)
// ---------------------------------------------------------------------------

function ytUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
      if (m) id = m[1];
    }
  }
  if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
  return `https://www.youtube.com/watch?v=${id}`;
}

// YouTube answers "Sign in to confirm you're not a bot" to the default clients from
// Fly's datacenter IPs. These player clients still get through (tested Dec 2026);
// yt-dlp skips any that are blocked and uses the rest.
const YT_BASE = ['--no-playlist', '--no-warnings', '--ignore-config', '--no-cache-dir',
  '--extractor-args', 'youtube:player_client=default,tv_simply,mweb,web_embedded'];
const infoCache = new Map();
let ytReady = Promise.resolve(); // replaced by the boot-time yt-dlp update below

function ytError(err) {
  const s = String(err && (err.stderr || err.message) || '');
  if (/Sign in to confirm/i.test(s)) return 'YouTube is blocking our server right now. Try again in a bit.';
  if (/Private video/i.test(s)) return 'That video is private.';
  if (/age/i.test(s) && /confirm|restricted/i.test(s)) return 'That video is age-restricted, so it can\'t be downloaded here.';
  if (/members-only|Join this channel/i.test(s)) return 'That video is for channel members only.';
  if (/Video unavailable|not available/i.test(s)) return 'That video is unavailable.';
  if (/live event|is live|premiere/i.test(s)) return 'Live streams and premieres can\'t be downloaded until they\'ve finished.';
  return 'Couldn\'t get that video. Check the link and try again.';
}

async function ytInfo(url) {
  const hit = infoCache.get(url);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.data;
  await ytReady;
  let raw;
  try {
    raw = await run(null, 'yt-dlp', [...YT_BASE, '-J', '--', url], { timeout: 60e3 });
  } catch (e) {
    console.error('[yt info]', String(e.stderr || e.message).slice(-500));
    throw userError(ytError(e));
  }
  const j = JSON.parse(raw);
  if (j.is_live) throw userError('Live streams can\'t be downloaded until they\'ve finished.');
  const heights = [...new Set((j.formats || [])
    .filter((f) => f.vcodec && f.vcodec !== 'none' && f.height)
    .map((f) => f.height))]
    .filter((h) => h >= 144)
    .sort((a, b) => b - a);
  // Snap odd heights (e.g. 1012 on cinema-wide videos) to the usual labels.
  const STD = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144];
  const labels = [...new Set(heights.map((h) => STD.find((s) => h >= s * 0.9) || h))];
  const data = {
    id: j.id,
    title: j.title,
    author: j.uploader || j.channel || '',
    duration: j.duration || 0,
    thumbnail: j.thumbnail || `https://i.ytimg.com/vi/${j.id}/hqdefault.jpg`,
    heights: labels,
  };
  infoCache.set(url, { at: Date.now(), data });
  return data;
}

function safeName(s, fallback = 'file') {
  const n = String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  return n || fallback;
}

async function ytDownload(job, url, kind, quality, format, sound = true) {
  const info = await ytInfo(url);
  if (info.duration > MAX_YT_SECONDS) throw userError('That video is over 4 hours long, which is the limit here.');
  const outDir = path.join(job.dir, 'yt');
  await fsp.mkdir(outDir, { recursive: true });
  const args = [...YT_BASE, '--newline', '--no-part', '--max-filesize', '4G',
    '--progress-template', 'download:PROG %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s',
    '-o', path.join(outDir, 'media.%(ext)s')];
  let ext;
  if (kind === 'audio') {
    ext = format === 'm4a' ? 'm4a' : 'mp3';
    if (ext === 'm4a') args.push('-f', 'ba[ext=m4a]/ba', '-x', '--audio-format', 'm4a');
    else args.push('-f', 'ba', '-x', '--audio-format', 'mp3', '--audio-quality', quality === '320' ? '320K' : quality === '128' ? '128K' : '192K');
    args.push('--embed-thumbnail', '--embed-metadata');
  } else {
    const h = parseInt(quality, 10) || 1080;
    ext = format === 'webm' ? 'webm' : format === 'mkv' ? 'mkv' : 'mp4';
    if (!sound) {
      // Video stream only, no audio track. Remux into the chosen container.
      const pref = ext === 'mp4' ? `res:${h},vcodec:avc1` : `res:${h}`;
      const f = ext === 'webm' ? 'bv*[ext=webm]/bv*' : 'bv*';
      args.push('-f', f, '-S', pref, '--remux-video', ext);
    } else if (ext === 'mp4') {
      args.push('-f', 'bv*+ba/b', '-S', `res:${h},vcodec:avc1,acodec:m4a`, '--merge-output-format', 'mp4');
    } else if (ext === 'webm') {
      args.push('-f', 'bv*[ext=webm]+ba[ext=webm]/bv*+ba/b', '-S', `res:${h}`, '--merge-output-format', 'webm');
    } else {
      args.push('-f', 'bv*+ba/b', '-S', `res:${h}`, '--merge-output-format', 'mkv');
    }
    args.push('--embed-metadata');
  }
  args.push('--', url);

  let part = 0;
  let lastPct = 0;
  const parts = kind === 'audio' || !sound ? 1 : 2;
  job.stage = 'Downloading';
  job.progress = 0;
  try {
    await run(job, 'yt-dlp', args, {
      timeout: 60 * 60e3,
      onStdout: (s) => {
        for (const line of s.split('\n')) {
          const m = line.match(/^PROG (\d+) (\S+) (\S+)/);
          if (m) {
            const done = +m[1];
            const total = +m[2] || +m[3] || 0;
            if (!total) continue;
            const pct = done / total;
            if (pct + 0.2 < lastPct) part = Math.min(part + 1, parts - 1); // a new stream started
            lastPct = pct;
            job.progress = Math.min(0.95, (part + pct) / parts * 0.95);
          } else if (/\[(Merger|ExtractAudio|EmbedThumbnail|Metadata|VideoConvertor)\]/.test(line)) {
            job.stage = 'Finishing up';
            job.progress = 0.96;
          }
        }
      },
    });
  } catch (e) {
    console.error('[yt dl]', String(e.stderr || e.message).slice(-500));
    if (/File is larger than max-filesize/i.test(String(e.stderr))) throw userError('That video is too big to download here.');
    throw userError(ytError(e));
  }
  const files = (await fsp.readdir(outDir)).filter((f) => f.startsWith('media.') && !/\.(webp|jpg|png|part|ytdl)$/i.test(f));
  if (!files.length) throw new Error('yt-dlp produced no file');
  const file = path.join(outDir, files[0]);
  return { file, name: `${safeName(info.title, 'video')}.${path.extname(file).slice(1) || ext}` };
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

function clientIp(req) {
  return String(req.headers['fly-client-ip'] || req.socket.remoteAddress || '?');
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
}

function send(res, code, body) {
  const data = JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(userError('Request too big.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(userError('Bad request.')); }
    });
    req.on('error', reject);
  });
}

function jobView(j) {
  return {
    id: j.id, status: j.status, stage: j.stage, progress: j.progress, error: j.error,
    name: j.outName, size: j.size || null,
    position: j.status === 'queued' ? queue.indexOf(j) + 1 : 0,
  };
}

async function handleConvert(req, res, url, ip) {
  const name = String(url.searchParams.get('name') || '');
  const to = String(url.searchParams.get('to') || '').toLowerCase();
  const from = F.extOf(name);
  let opts = {};
  try { opts = JSON.parse(url.searchParams.get('opts') || '{}') || {}; } catch {}
  if (!from || !F.groupOf(from)) return send(res, 400, { error: `We can't convert .${from || '?'} files yet.` });
  if (!F.canConvert(from, to)) return send(res, 400, { error: `Can't turn .${from} into .${to}.` });
  const len = parseInt(req.headers['content-length'] || '0', 10);
  if (len > MAX_UPLOAD) return send(res, 413, { error: 'That file is over 500 MB, which is the limit.' });
  if (activeFor(ip) >= MAX_ACTIVE_PER_IP) return send(res, 429, { error: 'You already have a few files converting. Wait for those to finish.' });
  if (!rateOk(ip, 'job:', MAX_JOBS_PER_HOUR)) return send(res, 429, { error: 'You\'ve converted a lot this hour. Try again later.' });

  const job = newJob(ip, 'convert');
  job.stage = 'Uploading';
  const input = path.join(job.dir, `input.${from}`);
  const ws = fs.createWriteStream(input);
  let size = 0;
  let tooBig = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_UPLOAD && !tooBig) { tooBig = true; req.unpipe(ws); ws.destroy(); req.destroy(); }
  });
  req.pipe(ws);
  try {
    await new Promise((resolve, reject) => { ws.on('finish', resolve); ws.on('error', reject); req.on('error', reject); req.on('aborted', () => reject(new Error('aborted'))); });
  } catch {
    await removeJob(job);
    if (tooBig) return send(res, 413, { error: 'That file is over 500 MB, which is the limit.' });
    return; // client went away
  }
  if (!size) { await removeJob(job); return send(res, 400, { error: 'That file is empty.' }); }

  const base = safeName(name.slice(0, name.length - from.length - 1), 'converted');
  enqueue(job, async (j) => {
    const file = await convert(j, input, from, to, opts);
    const multi = file.endsWith('.zip') && to !== 'zip';
    return { file, name: multi ? `${base} (${to.toUpperCase()} pages).zip` : `${base}.${to}` };
  });
  send(res, 200, { id: job.id });
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  const ip = clientIp(req);
  const p = url.pathname;

  try {
    if (p === '/health') return send(res, 200, { ok: true, running, queued: queue.length });

    if (p === '/api/formats' && req.method === 'GET') {
      res.setHeader('Cache-Control', 'public, max-age=300');
      return send(res, 200, F.formatsPayload());
    }

    if (p === '/api/convert' && req.method === 'POST') return await handleConvert(req, res, url, ip);

    if (p === '/api/yt/info' && req.method === 'POST') {
      const body = await readJson(req);
      const u = ytUrl(body.url);
      if (!u) return send(res, 400, { error: 'That doesn\'t look like a YouTube video link.' });
      if (!rateOk(ip, 'info:', 120)) return send(res, 429, { error: 'Too many lookups. Try again later.' });
      return send(res, 200, await ytInfo(u));
    }

    if (p === '/api/yt/download' && req.method === 'POST') {
      const body = await readJson(req);
      const u = ytUrl(body.url);
      if (!u) return send(res, 400, { error: 'That doesn\'t look like a YouTube video link.' });
      const kind = body.kind === 'audio' ? 'audio' : 'video';
      if (activeFor(ip) >= MAX_ACTIVE_PER_IP) return send(res, 429, { error: 'You already have a few downloads going. Wait for those to finish.' });
      if (!rateOk(ip, 'job:', MAX_JOBS_PER_HOUR)) return send(res, 429, { error: 'You\'ve downloaded a lot this hour. Try again later.' });
      const job = newJob(ip, 'yt');
      const sound = body.sound !== false;
      enqueue(job, (j) => ytDownload(j, u, kind, String(body.quality || ''), String(body.format || ''), sound));
      return send(res, 200, { id: job.id });
    }

    const m = p.match(/^\/api\/jobs\/([a-f0-9]{24})(\/file)?$/);
    if (m) {
      const job = jobs.get(m[1]);
      if (!job) return send(res, 404, { error: 'That file has expired. Convert it again.' });
      if (req.method === 'DELETE') { await removeJob(job); return send(res, 200, { ok: true }); }
      if (!m[2]) return send(res, 200, jobView(job));
      if (job.status !== 'done') return send(res, 409, { error: 'Not ready yet.' });
      const encoded = encodeURIComponent(job.outName).replace(/['()]/g, escape);
      const ascii = job.outName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': job.size,
        'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
        'Cache-Control': 'no-store',
      });
      return fs.createReadStream(job.outPath).pipe(res);
    }

    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error('[http]', p, e && e.message);
    if (!res.headersSent) send(res, e.userMessage ? 400 : 500, { error: e.userMessage || 'Something went wrong.' });
  }
});

server.requestTimeout = 0; // big uploads on slow connections
server.headersTimeout = 60e3;
server.listen(PORT, () => console.log(`convert server on :${PORT} (${IM}, ${SEVEN})`));

// YouTube changes often; keep yt-dlp current on every boot. YouTube requests wait
// for this (ytReady): running yt-dlp while -U swaps the binary fails with ENOENT.
ytReady = run(null, 'yt-dlp', ['-U'], { timeout: 120e3 })
  .then((o) => console.log('[yt-dlp]', o.trim().split('\n').pop()))
  .catch((e) => console.error('[yt-dlp update]', e.message.slice(0, 200)));

process.on('SIGTERM', () => { server.close(); process.exit(0); });
