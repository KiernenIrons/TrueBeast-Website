// Which formats the converter accepts and what each can become.
// The site fetches this through GET /api/formats, so this file is the only list.

const set = (s) => new Set(s.split(' '));

const IMAGE_IN = set('png jpg jpeg jfif webp avif gif bmp tiff tif ico heic heif psd tga');
const IMAGE_OUT = ['png', 'jpg', 'webp', 'avif', 'gif', 'bmp', 'tiff', 'ico', 'pdf'];

const VECTOR_IN = set('svg eps ai ps');
const VECTOR_OUT = ['png', 'jpg', 'webp', 'pdf', 'tiff'];

const VIDEO_IN = set('mp4 webm mkv mov avi flv wmv m4v mpeg mpg 3gp ts mts m2ts ogv vob');
const VIDEO_OUT = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'wmv', 'flv', 'mpeg', '3gp', 'ogv', 'gif'];

const AUDIO_IN = set('mp3 wav flac aac m4a ogg oga opus wma aiff aif amr ac3 m4b caf weba');
const AUDIO_OUT = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma', 'aiff', 'ac3', 'm4r'];

const DOC_IN = set('doc docx docm dotx odt rtf txt html htm md markdown wpd pages');
const DOC_OUT = ['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'html', 'md', 'epub', 'png', 'jpg'];

const PDF_OUT = ['docx', 'odt', 'txt', 'html', 'png', 'jpg'];

const SHEET_IN = set('xlsx xls xlsm ods csv tsv numbers');
const SHEET_OUT = ['xlsx', 'xls', 'ods', 'csv', 'tsv', 'pdf', 'html'];

const SLIDE_IN = set('pptx ppt pps ppsx odp key');
const SLIDE_OUT = ['pptx', 'ppt', 'odp', 'pdf', 'png', 'jpg'];

const EBOOK_IN = set('epub fb2');
const EBOOK_OUT = ['pdf', 'docx', 'odt', 'html', 'txt', 'md'];

const ARCHIVE_IN = set('zip 7z rar tar tar.gz tgz tar.bz2 tbz2 tar.xz txz');
const ARCHIVE_OUT = ['zip', '7z', 'tar', 'tar.gz'];

const FONT_IN = set('ttf otf woff woff2');
const FONT_OUT = ['ttf', 'otf', 'woff', 'woff2'];

const COMPOUND = ['tar.gz', 'tar.bz2', 'tar.xz'];

function extOf(name) {
  const n = String(name || '').toLowerCase();
  for (const c of COMPOUND) if (n.endsWith('.' + c)) return c;
  const i = n.lastIndexOf('.');
  return i >= 0 ? n.slice(i + 1) : '';
}

function groupOf(ext) {
  if (ext === 'pdf') return 'pdf';
  if (ext === 'gif') return 'image';
  if (IMAGE_IN.has(ext)) return 'image';
  if (VECTOR_IN.has(ext)) return 'vector';
  if (VIDEO_IN.has(ext)) return 'video';
  if (AUDIO_IN.has(ext)) return 'audio';
  if (DOC_IN.has(ext)) return 'document';
  if (SHEET_IN.has(ext)) return 'spreadsheet';
  if (SLIDE_IN.has(ext)) return 'presentation';
  if (EBOOK_IN.has(ext)) return 'ebook';
  if (ARCHIVE_IN.has(ext)) return 'archive';
  if (FONT_IN.has(ext)) return 'font';
  return null;
}

const norm = (e) => ({ jpeg: 'jpg', jfif: 'jpg', tif: 'tiff', htm: 'html', markdown: 'md', aif: 'aiff', mpg: 'mpeg', tgz: 'tar.gz' }[e] || e);

// What a file with this extension can be turned into, as labelled groups.
function targetsFor(ext) {
  const g = groupOf(ext);
  const self = norm(ext);
  const drop = (list) => list.filter((f) => f !== self);
  switch (g) {
    case 'image': {
      const out = [{ label: 'Image', formats: drop(IMAGE_OUT) }];
      if (ext === 'gif') out.push({ label: 'Video', formats: ['mp4', 'webm', 'mov'] });
      return out;
    }
    case 'vector': return [{ label: 'Image', formats: drop(VECTOR_OUT) }];
    case 'video': return [
      { label: 'Video', formats: VIDEO_OUT.filter((f) => f !== 'gif') }, // same format allowed: re-encode smaller
      { label: 'Audio', formats: AUDIO_OUT },
      { label: 'Image', formats: ['gif'] },
    ];
    case 'audio': return [{ label: 'Audio', formats: AUDIO_OUT }];
    case 'pdf': return [
      { label: 'Document', formats: ['docx', 'odt', 'txt', 'html'] },
      { label: 'Image', formats: ['png', 'jpg'] },
    ];
    case 'document': return [
      { label: 'Document', formats: drop(DOC_OUT.filter((f) => f !== 'png' && f !== 'jpg')) },
      { label: 'Image', formats: ['png', 'jpg'] },
    ];
    case 'spreadsheet': return [{ label: 'Spreadsheet', formats: drop(SHEET_OUT) }];
    case 'presentation': return [
      { label: 'Presentation', formats: drop(SLIDE_OUT.filter((f) => f !== 'png' && f !== 'jpg')) },
      { label: 'Image', formats: ['png', 'jpg'] },
    ];
    case 'ebook': return [{ label: 'Document', formats: EBOOK_OUT }];
    case 'archive': return [{ label: 'Archive', formats: drop(ARCHIVE_OUT) }];
    case 'font': return [{ label: 'Font', formats: drop(FONT_OUT) }];
    default: return [];
  }
}

function canConvert(ext, to) {
  return targetsFor(ext).some((t) => t.formats.includes(to));
}

function allInputs() {
  return [IMAGE_IN, VECTOR_IN, VIDEO_IN, AUDIO_IN, DOC_IN, SHEET_IN, SLIDE_IN, EBOOK_IN, ARCHIVE_IN, FONT_IN]
    .flatMap((s) => [...s]).concat('pdf');
}

function formatsPayload() {
  const targets = {};
  for (const ext of allInputs()) targets[ext] = { group: groupOf(ext), targets: targetsFor(ext) };
  return { targets };
}

module.exports = {
  IMAGE_IN, VIDEO_IN, AUDIO_IN, AUDIO_OUT, VECTOR_IN, FONT_IN, ARCHIVE_IN,
  extOf, groupOf, targetsFor, canConvert, formatsPayload, norm,
};
