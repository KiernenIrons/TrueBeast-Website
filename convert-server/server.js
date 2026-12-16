// TrueBeast file converter + YouTube downloader (truebeast-convert on Fly.io).
// Used by truebeast.io/tools/file-converter and /tools/youtube-downloader.
// Holds no secrets. Files live in /tmp/jobs and are deleted an hour after the job.
//
// API
//   GET  /api/formats                      -> { targets: { ext: { group, targets:[{label, formats}] } } }
//   POST /api/convert?name=&to=&opts=      -> raw file body; { id }
//   POST /api/yt/info      { url }         -> { title, author, duration, thumbnail, heights }
//   POST /api/yt/prepare   { url, kind, quality, format, sound? } -> { id, name, mime, expected, size, parallel }  (sound:false = no audio track)
//   GET  /api/yt/stream/:id                -> the file on one connection, streamed while it's made (204 if it can't start)
//   POST /api/yt/fill/:id                  -> start making the file into /tmp at full speed (the fast path) ...
//   GET  /api/yt/part/:id?start=&len=      -> ... and read it in pieces over several connections (204 = past the end)
//   POST /api/yt/finish/:id                -> drop the buffered file
//   GET  /api/yt/ticket/:id                -> { status: ready|sending|done|error, error, sent, size, name, written, final }
// IDs start with the Fly machine's ID; requests that land on another machine get fly-replay'd.
//   GET  /api/jobs/:id                     -> { status, progress, stage, error, name, size }
//   GET  /api/jobs/:id/file                -> the result
//   DELETE /api/jobs/:id                   -> cancel + delete

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable } = require('stream');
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

// Jobs and downloads live in one machine's memory and /tmp, and the app can run on
// more than one machine (London + Chicago). IDs start with the machine's ID; a request
// for an ID that landed on the other machine is sent there with fly-replay.
const MACHINE = String(process.env.FLY_MACHINE_ID || 'local').toLowerCase();
const newId = () => `${MACHINE}x${crypto.randomBytes(12).toString('hex')}`;
const ID_RE = '([a-z0-9]{1,20}x[a-f0-9]{24})';
function replayElsewhere(res, id) {
  const owner = id.slice(0, id.indexOf('x'));
  if (owner === MACHINE || !/^[a-f0-9]{6,20}$/.test(owner)) return false;
  res.writeHead(200, { 'fly-replay': `instance=${owner}`, 'Content-Length': 0 });
  res.end();
  return true;
}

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
  const id = newId();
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

// YouTube answers "Sign in to confirm you're not a bot" to most player clients from
// Fly's datacenter IPs. web_embedded still got through in Dec 2026 (it can't do videos
// whose owner turned embedding off); the others are fallbacks for when the block
// shifts. yt-dlp skips clients that fail. Don't add 'default': it tries several more
// clients and made a lookup take ~40s.
// Tried in turn: yt-dlp asks every listed client one after another, so asking the
// blocked ones too doubled lookup time. The fallbacks only run if the first fails.
const YT_CLIENT_TRIES = ['web_embedded', 'mweb,tv_simply'];
const YT_BASE = ['--no-playlist', '--no-warnings', '--ignore-config', '--no-cache-dir'];
const infoCache = new Map(); // watch url -> { at, data, raw }
const INFO_TTL = 15 * 60e3;  // stream URLs in the info last ~6h; keep it well under

// yt-dlp is kept current by updating a copy in /tmp at boot (see bottom of file) and
// switching to it once that's done, so requests never wait for the update and never
// run the binary mid-swap.
let YTDLP = 'yt-dlp';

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

// Snap odd heights (e.g. 1012 on cinema-wide videos) to the usual labels.
const STD_HEIGHTS = [4320, 2160, 1440, 1080, 720, 480, 360, 240, 144];
const heightLabel = (h) => STD_HEIGHTS.find((s) => h >= s * 0.9) || h;

// Formats we can fetch: plain HTTPS files (range requests) or HLS playlists of
// MPEG-TS pieces (web_embedded only offers HLS above 360p from Fly's IPs, Dec 2026).
const isHls = (f) => f.protocol === 'm3u8_native' || f.protocol === 'm3u8';
const usable = (f) => f.url && (f.protocol === 'https' || isHls(f)) && !f.has_drm && f.ext !== 'mhtml';
const isVideo = (f) => usable(f) && f.vcodec && f.vcodec !== 'none' && f.height;
const isAudioOnly = (f) => usable(f) && f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none');

async function ytRaw(url) {
  const hit = infoCache.get(url);
  if (hit && Date.now() - hit.at < INFO_TTL) return hit;
  let out;
  for (let i = 0; i < YT_CLIENT_TRIES.length; i++) {
    try {
      out = await run(null, YTDLP, [...YT_BASE, '--extractor-args', `youtube:player_client=${YT_CLIENT_TRIES[i]}`, '-J', '--', url], { timeout: 60e3 });
      // Embedded client on a video with embedding off can "succeed" with nothing usable.
      if (i < YT_CLIENT_TRIES.length - 1 && !(JSON.parse(out).formats || []).some(isVideo)) continue;
      break;
    } catch (e) {
      const s = String(e.stderr || e.message);
      console.error(`[yt info ${YT_CLIENT_TRIES[i]}]`, s.slice(-300));
      // Private, members-only and live won't change with another client.
      const final = /Private video|members-only|Join this channel|live event|is live|premiere/i.test(s);
      if (final || i === YT_CLIENT_TRIES.length - 1) throw userError(ytError(e));
    }
  }
  const j = JSON.parse(out);
  if (j.is_live) throw userError('Live streams can\'t be downloaded until they\'ve finished.');
  const heights = [...new Set((j.formats || []).filter(isVideo).map((f) => f.height))]
    .filter((h) => h >= 144).sort((a, b) => b - a);
  const data = {
    id: j.id,
    title: j.title,
    author: j.uploader || j.channel || '',
    duration: j.duration || 0,
    thumbnail: j.thumbnail || `https://i.ytimg.com/vi/${j.id}/hqdefault.jpg`,
    heights: [...new Set(heights.map(heightLabel))],
  };
  const entry = { at: Date.now(), data, raw: j };
  infoCache.set(url, entry);
  for (const [k, v] of infoCache) if (Date.now() - v.at > INFO_TTL) infoCache.delete(k);
  return entry;
}

async function ytInfo(url) {
  return (await ytRaw(url)).data;
}

function safeName(s, fallback = 'file') {
  const n = String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  return n || fallback;
}

// Separate video/audio files are best (one range-fetched file each). HLS comes next.
// The old single-file video+audio format (18) comes last: from Fly's IPs it 403'd
// part of the time while HLS kept working (Dec 2026).
function sourcePenalty(f) {
  if (isHls(f)) return 1;
  const muxed = f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none';
  return muxed ? 2 : 0;
}

// Highest first, by: original-language audio, source type, preferred codec, then bitrate.
function rank(list, codecOrder, codecOf) {
  const ci = (f) => {
    const c = String(codecOf(f) || '');
    const i = codecOrder.findIndex((p) => c.startsWith(p));
    return i < 0 ? codecOrder.length : i;
  };
  return [...list].sort((a, b) =>
    ((b.language_preference ?? -1) - (a.language_preference ?? -1))
    || (sourcePenalty(a) - sourcePenalty(b))
    || (ci(a) - ci(b))
    || ((b.fps || 0) - (a.fps || 0))
    || ((b.tbr || b.abr || 0) - (a.tbr || a.abr || 0)));
}

/**
 * Works out what to fetch and how to package it. Returns
 *   { inputs: [format...], ext, mime, ffmpeg: [args] | null }
 * ffmpeg null = send the single input as-is (exact size known up front).
 */
function ytPlan(raw, kind, quality, format, sound) {
  const formats = raw.formats || [];
  const meta = ['-metadata', `title=${raw.title || ''}`, '-metadata', `artist=${raw.uploader || raw.channel || ''}`];
  const FRAG = ['-movflags', 'frag_keyframe+empty_moov+default_base_moof'];

  if (kind === 'audio') {
    let audios = formats.filter(isAudioOnly);
    let order = format === 'm4a' ? ['mp4a', 'opus'] : ['opus', 'mp4a'];
    if (!audios.length) {
      // No audio-only stream offered: take the audio from the smallest video that has
      // full-quality AAC (HLS 144p/240p carry low-bitrate HE-AAC, mp4a.40.5).
      const muxed = formats.filter((f) => isVideo(f) && f.acodec && f.acodec !== 'none');
      const good = muxed.filter((f) => !String(f.acodec).startsWith('mp4a.40.5'));
      audios = [...(good.length ? good : muxed)].sort((a, b) =>
        (sourcePenalty(a) - sourcePenalty(b)) || ((a.tbr || 1e9) - (b.tbr || 1e9))).slice(0, 1);
      order = [];
    }
    if (!audios.length) throw userError('No audio track found for that video.');
    if (format === 'm4a') {
      const a = rank(audios, order, (f) => f.acodec)[0];
      const copy = String(a.acodec).startsWith('mp4a');
      return {
        inputs: [a], ext: 'm4a', mime: 'audio/mp4',
        // Audio-only: fragment every second. frag_keyframe here built one giant first
        // fragment (20s before any byte was sent) that Chrome couldn't decode.
        ffmpeg: ['-map', '0:a:0', ...(copy ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k']), ...(copy && isHls(a) ? ['-bsf:a', 'aac_adtstoasc'] : []), ...meta,
          '-movflags', 'empty_moov+default_base_moof', '-frag_duration', '1000000', '-f', 'ipod'],      };
    }
    const br = quality === '320' ? '320k' : quality === '128' ? '128k' : '192k';
    const a = rank(audios, order, (f) => f.acodec)[0];
    return {
      inputs: [a], ext: 'mp3', mime: 'audio/mpeg',
      ffmpeg: ['-map', '0:a:0', '-c:a', 'libmp3lame', '-b:a', br, '-id3v2_version', '3', ...meta, '-f', 'mp3'],
    };
  }

  // Video: closest height at or below the one picked.
  const want = parseInt(quality, 10) || 1080;
  const pool = formats.filter(isVideo);
  if (!pool.length) throw userError('No downloadable video found for that link.');
  const labels = [...new Set(pool.map((f) => heightLabel(f.height)))].sort((a, b) => b - a);
  const label = labels.find((h) => h <= want) || labels[labels.length - 1];
  const atHeight = pool.filter((f) => heightLabel(f.height) === label);

  const container = format === 'webm' ? 'webm' : format === 'mkv' ? 'mkv' : 'mp4';
  const vOrder = container === 'mp4' ? ['avc1', 'vp09', 'vp9', 'av01'] : ['vp09', 'vp9', 'av01', 'avc1'];
  let v = rank(atHeight, vOrder, (f) => f.vcodec)[0];
  if (container === 'webm') v = rank(atHeight.filter((f) => f.ext === 'webm'), vOrder, (f) => f.vcodec)[0] || v;
  // WebM only holds VP8/VP9/AV1 + Opus/Vorbis; anything else goes out as MKV.
  let ext = container;
  if (ext === 'webm' && !/^(vp0?[89]|av01)/.test(String(v.vcodec))) ext = 'mkv';

  const MIME = { mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska' };
  const MUX = { mp4: ['-f', 'mp4', ...FRAG], webm: ['-f', 'webm'], mkv: ['-f', 'matroska'] };
  const hasOwnAudio = v.acodec && v.acodec !== 'none';
  // AAC from MPEG-TS (HLS): MP4 takes it copied with the ADTS headers converted;
  // MKV needs the AAC details before the first packet, which a pipe can't give
  // ("Error parsing AAC extradata"), so the audio is re-encoded there (cheap).
  const tsAac = isHls(v) && String(v.acodec).startsWith('mp4a');
  const adts = !tsAac ? [] : ext === 'mp4' ? ['-bsf:a', 'aac_adtstoasc'] : ['-c:a', 'aac', '-b:a', '192k'];

  if (!sound) {
    if (!hasOwnAudio && !isHls(v) && v.ext === ext) return { inputs: [v], ext, mime: MIME[ext], ffmpeg: null };
    return { inputs: [v], ext, mime: MIME[ext], ffmpeg: ['-map', '0:v:0', '-c', 'copy', ...meta, ...MUX[ext]] };
  }
  if (hasOwnAudio) return { inputs: [v], ext, mime: MIME[ext], ffmpeg: ['-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', ...adts, ...meta, ...MUX[ext]] };

  const audios = formats.filter(isAudioOnly);
  if (!audios.length) return { inputs: [v], ext, mime: MIME[ext], ffmpeg: ['-map', '0:v:0', '-c', 'copy', ...meta, ...MUX[ext]] };
  const aOrder = ext === 'mp4' ? ['mp4a', 'opus'] : ['opus', 'vorbis', 'mp4a'];
  let a = rank(audios, aOrder, (f) => f.acodec)[0];
  let aCodec = ['-c:a', 'copy'];
  if (ext === 'webm' && !/^(opus|vorbis)/.test(String(a.acodec))) aCodec = ['-c:a', 'libopus', '-b:a', '160k'];
  return {
    inputs: [v, a], ext, mime: MIME[ext],
    ffmpeg: ['-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', ...aCodec, ...meta, ...MUX[ext]],
  };
}

// ---------------------------------------------------------------------------
// YouTube streaming: bytes go YouTube -> here -> the visitor's browser as they
// arrive, so the browser's download starts in a second or two instead of after
// the whole file has been fetched and rewritten on our disk.
// Each source is fetched in parallel 4 MB range requests (YouTube throttles a
// single long request), handed on in order.
// ---------------------------------------------------------------------------

const YT_CHUNK = 4 << 20;
const YT_PARALLEL = 6;
const MAX_STREAMS = 10;
const MAX_STREAMS_PER_IP = 3;
const tickets = new Map(); // id -> ticket
let streaming = 0;
const streamsByIp = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One piece (a byte range, or a whole HLS segment), retried a few times.
// YouTube sometimes answers 200/206 with an empty or short body; that's retried too,
// since passing it on would silently corrupt the file.
async function fetchPiece(url, headers, signal, range, expectLen = 0) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: range ? { ...headers, Range: range } : headers, signal });
      if (r.status !== (range ? 206 : 200)) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || (expectLen && buf.length !== expectLen)) throw new Error(`got ${buf.length} bytes, wanted ${expectLen || 'some'}`);
      return buf;
    } catch (e) {
      if (signal.aborted || i >= 3) throw e;
      await sleep(400 * (i + 1));
    }
  }
}

// Runs piece fetches YT_PARALLEL at a time and yields the results in order.
async function* inOrder(tasks) {
  const pending = [];
  let i = 0;
  const launch = () => {
    const p = tasks[i++]();
    p.catch(() => {}); // awaited below; stops an unhandled rejection if we bail early
    pending.push(p);
  };
  while (i < tasks.length && pending.length < YT_PARALLEL) launch();
  while (pending.length) {
    const buf = await pending.shift();
    if (i < tasks.length) launch();
    yield buf;
  }
}

// HLS playlist -> segment URLs (plus the init piece for fragmented-MP4 playlists).
async function hlsPieces(fmt, signal) {
  let text = '';
  for (let i = 0; i < 4 && !/#EXTINF/.test(text); i++) { // empty answers happen; retry
    if (i) await sleep(400 * i);
    const r = await fetch(fmt.url, { headers: fmt.http_headers || {}, signal });
    if (!r.ok) throw new Error(`playlist HTTP ${r.status}`);
    text = await r.text();
  }
  const urls = [];
  let init = null;
  for (const line of text.split('\n')) {
    const l = line.trim();
    if (!l) continue;
    if (l.startsWith('#EXT-X-MAP:')) { const m = /URI="([^"]+)"/.exec(l); if (m) init = new URL(m[1], fmt.url).href; }
    else if (l.startsWith('#EXT-X-KEY') && !/METHOD=NONE/.test(l)) throw new Error('encrypted HLS');
    else if (l.startsWith('#EXT-X-STREAM-INF')) throw new Error('master playlist');
    else if (!l.startsWith('#')) urls.push(new URL(l, fmt.url).href);
  }
  if (!urls.length) throw new Error('empty playlist');
  return { urls: init ? [init, ...urls] : urls, ts: !init };
}

// A Readable of one source's bytes. size is null for HLS (not known up front).
async function openSource(fmt, signal) {
  const headers = fmt.http_headers || {};
  if (isHls(fmt)) {
    const { urls, ts } = await hlsPieces(fmt, signal);
    return { size: null, ts, stream: Readable.from(inOrder(urls.map((u) => () => fetchPiece(u, headers, signal)))) };
  }
  const size = await sourceSize(fmt, signal);
  const tasks = [];
  for (let s = 0; s < size; s += YT_CHUNK) {
    const e = Math.min(size, s + YT_CHUNK) - 1;
    tasks.push(() => fetchPiece(fmt.url, headers, signal, `bytes=${s}-${e}`, e - s + 1));
  }
  return { size, ts: false, stream: Readable.from(inOrder(tasks)) };
}

async function sourceSize(fmt, signal) {
  if (fmt.filesize) return fmt.filesize;
  const clen = /[?&]clen=(\d+)/.exec(fmt.url);
  if (clen) return +clen[1];
  const r = await fetch(fmt.url, { headers: { ...(fmt.http_headers || {}), Range: 'bytes=0-0' }, signal });
  const m = /\/(\d+)$/.exec(r.headers.get('content-range') || '');
  await r.arrayBuffer().catch(() => {});
  if (!m) throw new Error(`no size (HTTP ${r.status})`);
  return +m[1];
}

function ticketView(t) {
  return {
    status: t.status, error: t.error, sent: t.sent, size: t.size, name: t.name,
    written: t.written || 0, final: t.final ?? null,
  };
}

// Buffered (fast) downloads keep a moving window of the file in memory: at most
// YT_WINDOW bytes ahead of what the page has fetched. (Not disk: Fly throttles rootfs
// writes to ~20 MB/s after a short burst.) 2 GB machine, so few at once.
const YT_WINDOW = 192 << 20;
const MAX_BUFFERED = 5;

function dropTicket(t) {
  tickets.delete(t.id);
  if (t.ac) t.ac.abort();
  if (t.buf) { t.buf.chunks = []; t.buf.waiters.splice(0).forEach((w) => w()); }
}

setInterval(() => {
  const now = Date.now();
  for (const t of tickets.values()) {
    // A buffered download nobody is fetching any more (tab closed) holds memory: drop it.
    if (t.buf && now - (t.buf.lastPart || t.created) > 90e3) dropTicket(t);
    else if (now - t.created > 2 * 3600e3 && t.status !== 'sending') dropTicket(t);
  }
}, 15e3).unref();

async function ytPrepare(url, kind, quality, format, sound) {
  const entry = await ytRaw(url);
  if (entry.data.duration > MAX_YT_SECONDS) throw userError('That video is over 4 hours long, which is the limit here.');
  const plan = ytPlan(entry.raw, kind, quality, format, sound);
  const id = newId();
  const name = `${safeName(entry.data.title, kind === 'audio' ? 'audio' : 'video')}.${plan.ext}`;
  const t = { id, url, plan, name, created: Date.now(), status: 'ready', error: null, sent: 0, size: null, expected: null };
  // Rough size for the progress bar (exact when the file is sent as-is).
  const dur = entry.data.duration || 0;
  const est = Math.round(plan.inputs.reduce((n, f) => n + (f.filesize || f.filesize_approx || (f.tbr || 0) * dur * 125), 0));
  t.expected = kind === 'audio' && plan.ext === 'mp3'
    ? Math.round((entry.data.duration || 0) * (parseInt(quality, 10) || 192) * 125)
    : (est || null);
  tickets.set(id, t);
  return t;
}

// Room for another fast (buffered, multi-connection) download right now?
async function canBuffer() {
  let n = 0;
  for (const x of tickets.values()) if (x.buf && x.status === 'sending') n++;
  return n < MAX_BUFFERED;
}

/**
 * Starts fetching + packaging a ticket's file. Calls fail(msg, err) on any error.
 * Returns { out, exited } where out is a Readable of the finished file's bytes and
 * exited resolves to ffmpeg's exit code (0 when no ffmpeg is needed).
 */
async function ytProduce(t, signal, fail) {
  const opened = await Promise.all(t.plan.inputs.map((f) => openSource(f, signal)));
  const sources = opened.map((o) => o.stream);
  if (!t.plan.ffmpeg) {
    t.size = opened[0].size;
    sources[0].on('error', (e) => fail('YouTube stopped sending the video. Try again.', e));
    return { out: sources[0], exited: Promise.resolve(0), kill: () => {} };
  }
  t.size = null;
  const inputArgs = opened.flatMap((o, i) => [...(o.ts ? ['-f', 'mpegts'] : []), '-i', `pipe:${3 + i}`]);
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...inputArgs, ...t.plan.ffmpeg, 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'pipe', ...sources.map(() => 'pipe')] });
  let errTail = '';
  ff.stderr.on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  sources.forEach((s, i) => {
    const sink = ff.stdio[3 + i];
    sink.on('error', () => {}); // ffmpeg exiting early closes these
    s.on('error', (e) => fail('YouTube stopped sending the video. Try again.', e));
    s.pipe(sink);
  });
  const exited = new Promise((resolve) => ff.on('close', resolve));
  exited.then((code) => {
    if (code !== 0) fail('Couldn\'t package that video. Try another format.', new Error(`ffmpeg ${code}: ${errTail}`));
  });
  ff.stdout.on('error', (e) => fail('YouTube stopped sending the video. Try again.', e));
  return { out: ff.stdout, exited, kill: () => { try { ff.kill('SIGKILL'); } catch {} } };
}

function useSlot(ip) {
  if (streaming >= MAX_STREAMS || (streamsByIp.get(ip) || 0) >= MAX_STREAMS_PER_IP) return null;
  streaming++;
  streamsByIp.set(ip, (streamsByIp.get(ip) || 0) + 1);
  let freed = false;
  return () => {
    if (freed) return;
    freed = true;
    streaming--;
    const n = (streamsByIp.get(ip) || 1) - 1;
    if (n > 0) streamsByIp.set(ip, n); else streamsByIp.delete(ip);
  };
}

function attachmentHeaders(t) {
  const encoded = encodeURIComponent(t.name).replace(/['()]/g, escape);
  const ascii = t.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  const h = {
    'Content-Type': t.plan.mime,
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (t.size) h['Content-Length'] = t.size;
  return h;
}

// Direct mode: one connection, bytes go out as they're made. Fly's proxy caps a single
// connection at ~9 MB/s, so the page prefers the buffered mode below when it can.
async function ytStream(req, res, t, ip) {
  const free = useSlot(ip);
  if (!free) {
    t.status = 'error';
    t.error = 'Too many downloads going right now. Try again in a minute.';
    res.writeHead(204); return res.end();
  }
  res.on('close', free);
  t.status = 'sending';
  t.sent = 0;
  t.error = null;
  const ac = new AbortController();
  let prod = null;
  let finished = false;
  const fail = (msg, e) => {
    if (finished) return;
    finished = true;
    if (e) console.error('[yt stream]', t.id, e && e.message);
    t.status = 'error';
    t.error = msg;
    ac.abort();
    if (prod) prod.kill();
    if (!res.headersSent) { res.writeHead(204); res.end(); } else res.destroy();
  };
  res.on('close', () => { if (!finished) fail('The download was cancelled.'); });

  try {
    prod = await ytProduce(t, ac.signal, fail);
    if (finished) return prod.kill();
    const { out, exited } = prod;
    // Hold the first 64 KB back: ffmpeg writes a few header bytes before it can fail,
    // and failing before anything is sent lets the page show a clear error (204)
    // instead of the browser saving a broken tiny file.
    const HOLD = 64 * 1024;
    let held = [];
    let heldBytes = 0;
    let flowing = false;
    const startSending = () => {
      if (flowing || finished) return;
      flowing = true;
      res.writeHead(200, attachmentHeaders(t));
      for (const b of held) res.write(b);
      held = null;
      out.pipe(res, { end: false });
    };
    out.on('data', (d) => {
      t.sent += d.length;
      if (!flowing) {
        held.push(d);
        heldBytes += d.length;
        if (heldBytes >= HOLD) startSending();
      }
    });
    out.on('end', async () => {
      const code = await exited;
      if (finished || code !== 0) return; // a failed ffmpeg is handled above
      if (!flowing) {
        if (!heldBytes) return fail('Couldn\'t get that video. Try again.');
        startSending();
      }
      finished = true;
      t.status = 'done';
      res.end();
    });
  } catch (e) {
    fail('Couldn\'t start that download. Try again.', e);
  }
}

// Buffered mode: the file is made at full speed (~100 MB/s) into a moving window in
// memory and the page pulls it in 8 MB pieces over several connections at once
// (GET /api/yt/part), which gets past Fly's per-connection cap (~9 MB/s; six
// connections reached 39 MB/s, the test line's limit). The page hands the pieces to a
// service worker that saves them as a normal browser download (public/yt-sw.js).
//
// t.buf = { chunks: [{ start, data }], base, served: Map(start -> end), waiters, lastPart }
//   base   = first byte still held; everything before it has been sent.
//   served = finished part responses not yet merged into base.
async function ytFill(t, ip) {
  if (t.buf) return; // already started
  const free = useSlot(ip);
  if (!free) throw userError('Too many downloads going right now. Try again in a minute.');
  const buf = { chunks: [], base: 0, served: new Map(), waiters: [], lastPart: Date.now() };
  t.buf = buf;
  t.status = 'sending';
  t.written = 0;
  t.final = null;
  t.ac = new AbortController();
  const wake = () => buf.waiters.splice(0).forEach((w) => w());
  let prod = null;
  let finished = false;
  const fail = (msg, e) => {
    if (finished) return;
    finished = true;
    free();
    if (e) console.error('[yt fill]', t.id, e && e.message);
    t.status = 'error';
    t.error = msg;
    t.ac.abort();
    if (prod) prod.kill();
    wake();
  };
  t.bufFail = fail;
  try {
    prod = await ytProduce(t, t.ac.signal, fail);
    if (finished) return prod.kill();
    const { out, exited } = prod;
    out.on('data', (d) => {
      buf.chunks.push({ start: t.written, data: d });
      t.written += d.length;
      wake();
      // Too far ahead of the page: wait until it catches up.
      if (t.written - buf.base > YT_WINDOW) out.pause();
    });
    buf.resume = () => { if (!finished && out.isPaused() && t.written - buf.base <= YT_WINDOW) out.resume(); };
    out.on('end', async () => {
      const code = await exited;
      if (finished || code !== 0) return;
      if (!t.written) return fail('Couldn\'t get that video. Try again.');
      finished = true;
      free();
      t.final = t.written;
      t.status = 'done';
      wake();
    });
  } catch (e) {
    fail('Couldn\'t start that download. Try again.', e);
  }
}

// Copies [start, end) out of the window.
function bufSlice(buf, start, end) {
  const parts = [];
  for (const c of buf.chunks) {
    const cEnd = c.start + c.data.length;
    if (cEnd <= start) continue;
    if (c.start >= end) break;
    parts.push(c.data.subarray(Math.max(0, start - c.start), Math.min(c.data.length, end - c.start)));
  }
  return Buffer.concat(parts);
}

// A part was fully sent: move base past every contiguous sent part and free memory.
function bufServed(t, start, end) {
  const buf = t.buf;
  if (!buf) return;
  buf.served.set(start, end);
  while (buf.served.has(buf.base)) {
    const e = buf.served.get(buf.base);
    buf.served.delete(buf.base);
    buf.base = e;
  }
  while (buf.chunks.length && buf.chunks[0].start + buf.chunks[0].data.length <= buf.base) buf.chunks.shift();
  if (buf.resume) buf.resume();
}

// GET /api/yt/part/<id>?start=&len= : waits until those bytes exist, then sends them.
// 204 = past the end of the finished file. A piece already sent can't be fetched again.
async function ytPart(req, res, t, url) {
  const buf = t.buf;
  const start = Math.max(0, parseInt(url.searchParams.get('start') || '0', 10) || 0);
  const len = Math.min(32 << 20, Math.max(1, parseInt(url.searchParams.get('len') || '0', 10) || (8 << 20)));
  buf.lastPart = Date.now();
  if (start < buf.base) return send(res, 410, { error: 'That piece was already sent.' });
  if (start - buf.base > YT_WINDOW + (64 << 20)) return send(res, 400, { error: 'Too far ahead.' });
  let gone = false;
  req.on('close', () => { gone = true; });
  const until = Date.now() + 90e3;
  while (!gone && tickets.has(t.id) && t.status !== 'error' && t.final == null && t.written < start + len) {
    if (Date.now() > until) return send(res, 504, { error: 'Still waiting for YouTube. Try again.' });
    await new Promise((r) => { buf.waiters.push(r); setTimeout(r, 1000); });
    buf.lastPart = Date.now();
  }
  if (gone) return;
  if (!tickets.has(t.id)) return send(res, 410, { error: 'That download was stopped.' });
  if (t.status === 'error') return send(res, 502, { error: t.error || 'Download failed.' });
  const end = Math.min(start + len, t.final ?? (start + len));
  if (start >= end) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
  const data = bufSlice(buf, start, end);
  const h = { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'no-store' };
  if (t.final != null) h['X-Final-Size'] = t.final;
  res.writeHead(200, h);
  res.end(data, () => {
    t.sent = Math.max(t.sent, end);
    bufServed(t, start, end);
  });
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
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length, X-Final-Size');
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

    if (p === '/api/yt/prepare' && req.method === 'POST') {
      const body = await readJson(req);
      const u = ytUrl(body.url);
      if (!u) return send(res, 400, { error: 'That doesn\'t look like a YouTube video link.' });
      const kind = body.kind === 'audio' ? 'audio' : 'video';
      if ((streamsByIp.get(ip) || 0) >= MAX_STREAMS_PER_IP) return send(res, 429, { error: 'You already have a few downloads going. Wait for those to finish.' });
      if (!rateOk(ip, 'job:', MAX_JOBS_PER_HOUR)) return send(res, 429, { error: 'You\'ve downloaded a lot this hour. Try again later.' });
      const t = await ytPrepare(u, kind, String(body.quality || ''), String(body.format || ''), body.sound !== false);
      return send(res, 200, {
        id: t.id, name: t.name, mime: t.plan.mime, expected: t.expected,
        // Known size up front only when the file is sent as-is.
        size: t.plan.ffmpeg ? null : (t.plan.inputs[0].filesize || null),
        parallel: await canBuffer(),
      });
    }

    const ym = p.match(new RegExp(`^/api/yt/(stream|ticket|fill|part|finish)/${ID_RE}$`));
    if (ym) {
      if (replayElsewhere(res, ym[2])) return;
      const t = tickets.get(ym[2]);
      const what = ym[1];
      if (what === 'ticket') return t ? send(res, 200, ticketView(t)) : send(res, 404, { error: 'That download has expired.' });
      if (what === 'stream' && req.method === 'GET') {
        // A dead link opened from the page: 204 keeps the browser on the page.
        if (!t || t.status === 'sending' || t.buf || Date.now() - t.created > 2 * 3600e3) { res.writeHead(204); return res.end(); }
        return await ytStream(req, res, t, ip);
      }
      if (!t) return send(res, 404, { error: 'That download has expired. Start it again.' });
      if (what === 'fill' && req.method === 'POST') { await ytFill(t, ip); return send(res, 200, ticketView(t)); }
      if (what === 'part' && req.method === 'GET') { if (!t.buf) return send(res, 409, { error: 'Not started.' }); return await ytPart(req, res, t, url); }
      if (what === 'finish' && req.method === 'POST') {
        // The page has everything (or gave up): drop the buffered file now.
        dropTicket(t); // also stops a fill that's still running
        return send(res, 200, { ok: true });
      }
    }

    const m = p.match(new RegExp(`^/api/jobs/${ID_RE}(/file)?$`));
    if (m) {
      if (replayElsewhere(res, m[1])) return;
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

// YouTube changes often; keep yt-dlp current on every boot. The update runs on a copy
// in /tmp and requests switch to it once it's done, so nobody waits for it (the
// machine sleeps when idle, so every first visitor would) and nothing runs the binary
// while -U swaps it (that failed with ENOENT).
(async () => {
  const fresh = '/tmp/yt-dlp-fresh';
  await fsp.copyFile('/usr/local/bin/yt-dlp', fresh);
  await fsp.chmod(fresh, 0o755);
  const o = await run(null, fresh, ['-U'], { timeout: 120e3 });
  YTDLP = fresh;
  console.log('[yt-dlp]', o.trim().split('\n').pop());
})().catch((e) => console.error('[yt-dlp update]', String(e.message).slice(0, 200)));

process.on('SIGTERM', () => { server.close(); process.exit(0); });
