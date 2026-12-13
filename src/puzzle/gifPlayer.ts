// Plays an animated GIF into a canvas for animated puzzles. Frames are decoded once (gifuct-js) and
// composited on the fly, so memory stays at one full frame plus the GIF's own patches. `out` holds the
// current frame, cropped to the puzzle's picture and with the Vivid boost applied: the engine copies
// each piece's part of it into that piece's sprite whenever the frame changes.
import { parseGIF, decompressFrames, type ParsedFrame } from 'gifuct-js';

/** CSS filter that approximates Create's pixel vibrance boost (used for previews and GIF frames). */
export const VIVID_CSS = 'saturate(1.45) contrast(1.1)';

export interface AnimInfo { url: string; crop: [number, number, number, number]; vivid: boolean }

// Each frame's patch is turned into a GPU-friendly bitmap once, with the Vivid boost already applied (it's a
// per-pixel filter, so boosting the patches is the same as boosting each composited frame), so playing it is
// just drawImage calls: no per-frame putImageData uploads or canvas filters.
interface Frame { x: number; y: number; w: number; h: number; dispose: number; delay: number; bmp: ImageBitmap | HTMLCanvasElement }

export class GifPlayer {
  readonly out: HTMLCanvasElement;
  private full: HTMLCanvasElement;
  private fctx: CanvasRenderingContext2D;
  private octx: CanvasRenderingContext2D;
  private frames: Frame[];
  private i = -1;
  private nextAt = 0;
  private saved: ImageData | null = null;
  private sx: number; private sy: number; private sw: number; private sh: number;

  private constructor(frames: Frame[], gw: number, gh: number, crop: AnimInfo['crop']) {
    this.frames = frames;
    this.full = document.createElement('canvas'); this.full.width = gw; this.full.height = gh;
    this.fctx = this.full.getContext('2d', { willReadFrequently: frames.some(f => f.dispose === 3) })!;
    this.sx = crop[0] * gw; this.sy = crop[1] * gh;
    this.sw = Math.max(1, crop[2] * gw); this.sh = Math.max(1, crop[3] * gh);
    this.out = document.createElement('canvas');
    this.out.width = Math.max(1, Math.round(this.sw)); this.out.height = Math.max(1, Math.round(this.sh));
    this.octx = this.out.getContext('2d')!;
    this.step();
  }

  static async load(info: AnimInfo): Promise<GifPlayer | null> {
    const res = await fetch(info.url);
    if (!res.ok) throw new Error('GIF ' + res.status);
    const gif = parseGIF(await res.arrayBuffer());
    const raw: ParsedFrame[] = decompressFrames(gif, true);
    if (raw.length < 2) return null; // not animated: the still picture is all there is
    const tmp = document.createElement('canvas'), tx = tmp.getContext('2d')!;
    const boost = info.vivid ? document.createElement('canvas') : null, bx = boost?.getContext('2d') || null;
    const frames: Frame[] = [];
    for (let i = 0; i < raw.length; i++) {
      const f = raw[i], w = f.dims.width, h = f.dims.height;
      tmp.width = w; tmp.height = h;
      tx.putImageData(new ImageData(new Uint8ClampedArray(f.patch), w, h), 0, 0);
      let srcCv: HTMLCanvasElement = tmp;
      if (boost && bx) { boost.width = w; boost.height = h; bx.filter = VIVID_CSS; bx.drawImage(tmp, 0, 0); bx.filter = 'none'; srcCv = boost; }
      let bmp: ImageBitmap | HTMLCanvasElement;
      try { bmp = await createImageBitmap(srcCv); }
      catch { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.drawImage(srcCv, 0, 0); bmp = c; }
      // browsers treat 0-10ms delays as 100ms; do the same so "as fast as possible" GIFs look normal
      frames.push({ x: f.dims.left, y: f.dims.top, w, h, dispose: f.disposalType, delay: !f.delay || f.delay < 20 ? 100 : f.delay, bmp });
      if (i % 8 === 7) await new Promise(r => setTimeout(r, 0)); // keep the page responsive while big GIFs load
    }
    return new GifPlayer(frames, gif.lsd.width, gif.lsd.height, info.crop);
  }

  get frameCount() { return this.frames.length; }

  /** Advances to the frame due at `now`. Returns true when `out` changed. */
  tick(now: number): boolean {
    if (!this.nextAt) { this.nextAt = now + this.frames[Math.max(0, this.i)].delay; return false; }
    if (now < this.nextAt) return false;
    // came back from a hidden tab or a long stall: carry on from here instead of racing to catch up
    if (now - this.nextAt > 1000) this.nextAt = now;
    let guard = 0;
    while (now >= this.nextAt && guard++ < 4) {
      this.step();
      this.nextAt += this.frames[this.i].delay;
    }
    if (now >= this.nextAt) this.nextAt = now + this.frames[this.i].delay;
    this.render();
    return true;
  }

  private step(skipRender = true) {
    const prev = this.i >= 0 ? this.frames[this.i] : null;
    this.i = (this.i + 1) % this.frames.length;
    if (this.i === 0) { this.fctx.clearRect(0, 0, this.full.width, this.full.height); this.saved = null; }
    else if (prev?.dispose === 2) this.fctx.clearRect(prev.x, prev.y, prev.w, prev.h);
    else if (prev?.dispose === 3 && this.saved) this.fctx.putImageData(this.saved, 0, 0);
    const f = this.frames[this.i];
    this.saved = f.dispose === 3 ? this.fctx.getImageData(0, 0, this.full.width, this.full.height) : null;
    this.fctx.drawImage(f.bmp, f.x, f.y); // drawImage (not putImageData) so transparent pixels keep what's under them
    if (!skipRender || this.i === 0) this.render();
  }

  private render() {
    const o = this.octx;
    o.clearRect(0, 0, this.out.width, this.out.height);
    o.drawImage(this.full, this.sx, this.sy, this.sw, this.sh, 0, 0, this.out.width, this.out.height);
  }
}
