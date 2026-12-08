/*
  sim.ts - The Enigma simulator view: a photo of the machine with live rotor
  windows, a working keyboard and lamp board.

  Ported from EnigmaView.java. All geometry is in the 1024 x 1200 coordinate
  system of the original artwork (res/values/dimens.xml). The photo is scaled
  to the canvas without distortion; see GUTTERS for how it fills a tall screen.
*/

import { chFromI, type Enigma } from './enigma';
import { play } from './sound';

import lidUrl from '../../res/drawable/lid.jpg';
import enigmaUrl from '../../res/drawable/enigma.jpg';
import coverOpenUrl from '../../res/drawable/cover_open.jpg';
import lettersUrl from '../../res/drawable/letters.png';

export const SIM_WIDTH = 1024;
export const SIM_HEIGHT = 1200;

const STARTUP_MESSAGE = 'Press on cover to open.';
const SIM_HINT = 'Press and hold a key to light up the code letter.';

/** A lit lamp stays on at least this long, however brief the key press. */
const MIN_LIGHT_MS = 1000;

/** How far a drag has to travel to turn a rotor by one letter. */
const SPIN_DISTANCE = 96;

interface Point {
  x: number;
  y: number;
}

class Rect {
  constructor(
    readonly left: number,
    readonly top: number,
    readonly right: number,
    readonly bottom: number,
  ) {}

  static fromSize(x: number, y: number, dx: number, dy: number): Rect {
    return new Rect(x, y, x + dx, y + dy);
  }

  get width(): number {
    return this.right - this.left;
  }
  get height(): number {
    return this.bottom - this.top;
  }
  get centerX(): number {
    return (this.left + this.right) / 2;
  }
  get centerY(): number {
    return (this.top + this.bottom) / 2;
  }

  offset(dx: number, dy: number): Rect {
    return new Rect(this.left + dx, this.top + dy, this.right + dx, this.bottom + dy);
  }
  inset(d: number): Rect {
    return new Rect(this.left + d, this.top + d, this.right - d, this.bottom - d);
  }
  contains(pt: Point): boolean {
    return pt.x >= this.left && pt.x < this.right && pt.y >= this.top && pt.y < this.bottom;
  }
}

const ROWS = ['QWERTZUIO', 'ASDFGHJK', 'PYXCVBNML'];

/**
 * The Enigma's QWERTZU layout, used for both the keyboard and the lamp board.
 * Built from the rect of the bottom-left letter (P), the step to the next
 * letter in a row, and the step up to the next row.
 */
class Qwertzu {
  private readonly rows: Rect[];

  constructor(
    rcP: Rect,
    private readonly dxRight: number,
    up: Point,
  ) {
    const rcA = rcP.offset(dxRight + up.x, up.y);
    const rcQ = rcA.offset(up.x, up.y);
    this.rows = [rcQ, rcA, rcP];
  }

  /** The letter nearest a point, or null if the point is above the layout. */
  charFromPt(pt: Point): string | null {
    if (pt.y < this.rows[0].top - 10) return null;

    let d2Min = Infinity;
    let chBest: string | null = null;
    this.forEach((ch, rc) => {
      const d2 = (rc.centerX - pt.x) ** 2 + (rc.centerY - pt.y) ** 2;
      if (d2 < d2Min) {
        d2Min = d2;
        chBest = ch;
      }
    });
    return chBest;
  }

  rectFromChar(ch: string): Rect | null {
    let found: Rect | null = null;
    this.forEach((c, rc) => {
      if (c === ch) found = rc;
    });
    return found;
  }

  private forEach(fn: (ch: string, rc: Rect) => void): void {
    ROWS.forEach((row, i) => {
      for (let j = 0; j < row.length; j++) fn(row.charAt(j), this.rows[i].offset(j * this.dxRight, 0));
    });
  }
}

// Registration points on the machine photo.
const keys = new Qwertzu(Rect.fromSize(32, 985, 73, 76), 108, { x: -40, y: -103 });
const lights = new Qwertzu(Rect.fromSize(103, 674, 58, 58), 92, { x: -33, y: -82 });
const rcLetters = Rect.fromSize(128, 520, 785, 199);
const rcScrews = [Rect.fromSize(26, 679, 47, 47).inset(-5), Rect.fromSize(954, 679, 47, 47).inset(-5)];

// Rotor windows (the cream cut-outs), and the thumbwheel to the right of each.
const ROTOR_WINDOW_TOP = 264;
const ROTOR_WINDOW_BOTTOM = 343;
const rcRotors = [305, 408, 512].map((x) => new Rect(x - 28, ROTOR_WINDOW_TOP, x + 28, ROTOR_WINDOW_BOTTOM));
const rcSpinners = rcRotors.map((rc) => new Rect(rc.centerX, 156, rc.centerX + 104, 444));
const ROTOR_FONT_SIZE = 48;
/** Spacing of the letters on the wheel: enough that only one shows at rest. */
const ROTOR_LETTER_PITCH = 60;

/*
 * Phone screens are much taller than the machine photo. The photo is never
 * stretched: instead it is cut along the dark gutter between the lamp board
 * and the keyboard, and the gutter alone is lengthened so that the keyboard
 * sits at the bottom of the screen and everything else at the top.
 *
 * Each photo (563 pixels high) is cut at a row in the darkest, plainest part
 * of its gutter. The gutter is filled by repeating the average of the rows
 * `from`..`to` around the cut, which are all equally plain.
 */
const PHOTO_HEIGHT = 563;
interface Gutter {
  cut: number;
  from: number;
  to: number;
}
const GUTTERS: Record<'enigma' | 'coverOpen', Gutter> = {
  enigma: { cut: 360, from: 357, to: 363 },
  coverOpen: { cut: 355, from: 355, to: 355 },
};
/** Top of the gutter on the simulator, in artwork coordinates. */
const GUTTER_Y = (GUTTERS.enigma.cut * SIM_HEIGHT) / PHOTO_HEIGHT;
/** Don't bother with a gutter shorter than this (rounding on wide screens). */
const MIN_GUTTER = 8;

function loadImage(url: string): HTMLImageElement {
  const img = new Image();
  img.src = url;
  return img;
}

export interface SimCallbacks {
  /** The user set the rotors by hand (as opposed to stepping by typing). */
  onRotorsSet(position: number[]): void;
  toast(message: string): void;
  announce(message: string): void;
}

export class EnigmaView {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly images = {
    lid: loadImage(lidUrl),
    enigma: loadImage(enigmaUrl),
    coverOpen: loadImage(coverOpenUrl),
    letters: loadImage(lettersUrl),
  };

  private lidClosed = true;
  private coverOpen = false;

  // Key currently held, and the lamp it lights.
  private keySource: string | null = null;
  private chLight: string | null = null;
  private msDown = 0;
  private releaseTimer: number | undefined;

  // Rotor being spun by a drag.
  private iSpinning = -1;
  private spinPointer = -1;
  private yDown = 0;
  private dySpin = 0;
  private diSpinLast = 0;

  /** Extra height added to the gutter, in artwork units. */
  private gutter = 0;
  /** The strip repeated down each photo's gutter. */
  private readonly gutterStrips = new Map<HTMLImageElement, HTMLCanvasElement>();

  private frame = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly machine: Enigma,
    private readonly callbacks: SimCallbacks,
  ) {
    this.ctx = canvas.getContext('2d')!;

    for (const img of Object.values(this.images)) img.addEventListener('load', () => this.redraw());

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();

    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.updateLabel();
  }

  /** Greet the user, as the Android app does on launch. */
  showStartupHint(): void {
    if (this.lidClosed) this.callbacks.toast(STARTUP_MESSAGE);
  }

  get isOpen(): boolean {
    return !this.lidClosed && !this.coverOpen;
  }

  // --- Layout and drawing ---

  /**
   * Fit the canvas into its container. The machine is drawn as large as its
   * proportions allow. Where that leaves height to spare (a phone held
   * upright) the canvas takes it all, and the spare goes to the gutter.
   */
  private resize(): void {
    const parent = this.canvas.parentElement!;
    const available = { width: parent.clientWidth, height: parent.clientHeight };
    if (!(available.width > 0 && available.height > 0)) return; // Hidden tab

    const aspect = SIM_WIDTH / SIM_HEIGHT;
    const width = Math.floor(Math.min(available.width, available.height * aspect));
    const scale = width / SIM_WIDTH;
    let height = available.height;
    this.gutter = height / scale - SIM_HEIGHT;
    if (this.gutter < MIN_GUTTER) {
      this.gutter = 0;
      height = Math.floor(width / aspect);
    }
    const dpr = window.devicePixelRatio || 1;

    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.draw();
  }

  redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingQuality = 'high';

    const photo = this.lidClosed ? this.images.lid : this.coverOpen ? this.images.coverOpen : this.images.enigma;
    if (!photo.complete || photo.naturalWidth === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    if (this.lidClosed) {
      // The lid is plain wood, so it simply stretches to cover everything.
      ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
      return;
    }

    this.drawMachine(photo, this.coverOpen ? GUTTERS.coverOpen : GUTTERS.enigma);
    if (this.coverOpen) return;

    // Everything drawn over the photo is above the gutter, so it needs only
    // the photo's (uniform) scale.
    const scale = canvas.width / SIM_WIDTH;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.drawRotors();
    if (this.chLight) this.drawLight(this.chLight);
  }

  /**
   * Draw a machine photo in three pieces: above the gutter, the lengthened
   * gutter, and below it. Works in whole device pixels so no seams show.
   */
  private drawMachine(photo: HTMLImageElement, gutter: Gutter): void {
    const { ctx, canvas } = this;
    const { naturalWidth: photoWidth, naturalHeight: photoHeight } = photo;
    const row = gutter.cut;

    const gutterPx = Math.round((this.gutter * canvas.width) / SIM_WIDTH);
    const photoPx = canvas.height - gutterPx;
    const topPx = Math.round((photoPx * row) / photoHeight);

    ctx.drawImage(photo, 0, 0, photoWidth, row, 0, 0, canvas.width, topPx);
    if (gutterPx > 0) ctx.drawImage(this.gutterStrip(photo, gutter), 0, topPx, canvas.width, gutterPx);
    ctx.drawImage(photo, 0, row, photoWidth, photoHeight - row, 0, topPx + gutterPx, canvas.width, photoPx - topPx);
  }

  /**
   * The one-pixel-high strip that is repeated down a photo's gutter: the
   * average of its plain rows, smoothed along its length so that the grain of
   * the photo doesn't turn into stripes. The smoothing only mixes pixels of
   * similar colour, which keeps the edge of the wooden case sharp.
   */
  private gutterStrip(photo: HTMLImageElement, gutter: Gutter): HTMLCanvasElement {
    let strip = this.gutterStrips.get(photo);
    if (strip) return strip;

    const width = photo.naturalWidth;
    const rows = gutter.to - gutter.from + 1;
    strip = document.createElement('canvas');
    strip.width = width;
    strip.height = rows;
    const ctx = strip.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(photo, 0, gutter.from, width, rows, 0, 0, width, rows);
    const source = ctx.getImageData(0, 0, width, rows).data;

    // Average the rows.
    const mean = new Float32Array(width * 3);
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let y = 0; y < rows; y++) sum += source[(y * width + x) * 4 + c];
        mean[x * 3 + c] = sum / rows;
      }

    // Smooth along the strip.
    const RADIUS = 12;
    const SIMILAR = 48;
    const out = ctx.createImageData(width, 1);
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      let n = 0;
      for (let i = Math.max(0, x - RADIUS); i <= Math.min(width - 1, x + RADIUS); i++) {
        const distance =
          Math.abs(mean[i * 3] - mean[x * 3]) +
          Math.abs(mean[i * 3 + 1] - mean[x * 3 + 1]) +
          Math.abs(mean[i * 3 + 2] - mean[x * 3 + 2]);
        if (distance > SIMILAR) continue;
        for (let c = 0; c < 3; c++) sum[c] += mean[i * 3 + c];
        n++;
      }
      for (let c = 0; c < 3; c++) out.data[x * 4 + c] = sum[c] / n;
      out.data[x * 4 + 3] = 255;
    }

    strip.height = 1; // Also clears it
    ctx.putImageData(out, 0, 0);
    this.gutterStrips.set(photo, strip);
    return strip;
  }

  private drawRotors(): void {
    const { ctx } = this;
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${ROTOR_FONT_SIZE}px "Helvetica Neue", Helvetica, Arial, sans-serif`;

    rcRotors.forEach((rc, i) => {
      // While a rotor is being dragged, show it part-way between letters.
      let iCenter = this.machine.position[i];
      let dyNudge = 0;
      if (i === this.iSpinning) {
        const letters = Math.abs(this.dySpin) / SPIN_DISTANCE;
        const diLetter = Math.floor(letters);
        dyNudge = (letters - diLetter) * ROTOR_LETTER_PITCH;
        if (this.dySpin < 0) {
          iCenter = (iCenter + diLetter) % 26;
          dyNudge = -dyNudge;
        } else {
          iCenter = (iCenter + 26 - (diLetter % 26)) % 26;
        }
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(rc.left, rc.top, rc.width, rc.height);
      ctx.clip();
      for (let j = -1; j <= 2; j++) {
        // Letters run A, B, C... down the wheel: dragging up brings on the next.
        const ch = chFromI((iCenter + j + 26) % 26);
        ctx.fillText(ch, rc.centerX, rc.centerY + 2 + dyNudge + j * ROTOR_LETTER_PITCH);
      }
      ctx.restore();
    });
  }

  private drawLight(ch: string): void {
    const rc = lights.rectFromChar(ch);
    if (!rc) return;
    const { ctx } = this;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rc.left, rc.top, rc.width, rc.height);
    ctx.clip();

    // A warm glow behind the letter, then the bright letter itself.
    const glow = ctx.createRadialGradient(rc.centerX, rc.centerY, 0, rc.centerX, rc.centerY, rc.width / 2);
    glow.addColorStop(0, 'rgba(255, 214, 120, 0.55)');
    glow.addColorStop(0.7, 'rgba(255, 190, 80, 0.25)');
    glow.addColorStop(1, 'rgba(255, 190, 80, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(rc.left, rc.top, rc.width, rc.height);

    const letters = this.images.letters;
    if (letters.complete && letters.naturalWidth > 0)
      ctx.drawImage(letters, rcLetters.left, rcLetters.top, rcLetters.width, rcLetters.height);
    ctx.restore();
  }

  private updateLabel(): void {
    const label = this.lidClosed
      ? 'Enigma machine with its lid closed. Press to open.'
      : this.coverOpen
        ? 'Enigma machine with the cover off, showing the rotors. Press to close.'
        : `Enigma machine. Rotors at ${this.machine.sPosition().split('').join(' ')}.`;
    this.canvas.setAttribute('aria-label', label);
  }

  // --- Keys ---

  /**
   * Press a key. `source` identifies what is holding it (a pointer or a
   * physical key) so that only the matching release lets it go.
   */
  pressKey(ch: string, source: string): void {
    if (!this.isOpen || this.iSpinning >= 0) return;

    // Only one key can be down on an Enigma. A new key takes over from one
    // that is still held or still showing out its minimum time.
    if (this.keySource !== null) this.doKeyUp();

    this.keySource = source;
    this.msDown = performance.now();
    this.chLight = this.machine.encodeChar(ch);

    play('keyDown');
    this.callbacks.announce(`${ch} lights ${this.chLight}`);
    this.updateLabel();
    this.redraw();
  }

  releaseKey(source: string): void {
    if (this.keySource !== source || this.releaseTimer !== undefined) return;

    const msTime = performance.now() - this.msDown;
    if (msTime < MIN_LIGHT_MS) {
      this.releaseTimer = window.setTimeout(() => this.doKeyUp(), MIN_LIGHT_MS - msTime);
      return;
    }
    this.doKeyUp();
  }

  private doKeyUp(): void {
    window.clearTimeout(this.releaseTimer);
    this.releaseTimer = undefined;
    this.keySource = null;
    this.chLight = null;
    play('keyUp');
    this.redraw();
  }

  // --- Pointer input ---

  /**
   * Where on the artwork a pointer is. Below the gutter the photo sits lower
   * by the gutter's extra height; a point within that extra height is on no
   * part of the artwork (`inGutter`). `yRaw` ignores the gutter, for
   * measuring how far a drag has moved.
   */
  private pointFromEvent(e: PointerEvent): Point & { yRaw: number; inGutter: boolean } {
    const rc = this.canvas.getBoundingClientRect();
    const unit = SIM_WIDTH / rc.width;
    const x = (e.clientX - rc.left) * unit;
    const yRaw = (e.clientY - rc.top) * unit;

    if (yRaw <= GUTTER_Y) return { x, y: yRaw, yRaw, inGutter: false };
    if (yRaw < GUTTER_Y + this.gutter) return { x, y: GUTTER_Y, yRaw, inGutter: true };
    return { x, y: yRaw - this.gutter, yRaw, inGutter: false };
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.iSpinning >= 0) return;
    e.preventDefault();

    if (!this.isOpen) {
      this.open();
      return;
    }

    const pt = this.pointFromEvent(e);
    if (pt.inGutter) return;

    // Take the cover off, if the user presses one of its screws
    if (rcScrews.some((rc) => rc.contains(pt))) {
      if (this.keySource !== null) this.doKeyUp();
      this.coverOpen = true;
      this.updateLabel();
      this.redraw();
      return;
    }

    // Press a key if the user presses the keyboard
    const ch = keys.charFromPt(pt);
    if (ch) {
      this.canvas.setPointerCapture(e.pointerId);
      this.pressKey(ch, `pointer:${e.pointerId}`);
      return;
    }

    // Spin the rotors
    if (this.keySource !== null && this.releaseTimer === undefined) return;
    let iRotor = rcRotors.findIndex((rc) => rc.contains(pt));
    if (iRotor < 0) iRotor = rcSpinners.findIndex((rc) => rc.contains(pt));
    if (iRotor >= 0) {
      if (this.keySource !== null) this.doKeyUp();
      this.canvas.setPointerCapture(e.pointerId);
      this.iSpinning = iRotor;
      this.spinPointer = e.pointerId;
      this.yDown = pt.yRaw;
      this.dySpin = 0;
      this.diSpinLast = 0;
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.iSpinning < 0 || e.pointerId !== this.spinPointer) return;

    this.dySpin = this.pointFromEvent(e).yRaw - this.yDown;
    this.redraw();

    const diSpin = this.diRotorSpin(this.dySpin);
    if (diSpin !== this.diSpinLast) {
      this.diSpinLast = diSpin;
      play('rotor');
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.iSpinning >= 0 && e.pointerId === this.spinPointer) {
      const moved = this.diSpinLast !== 0;
      this.machine.spinRotor(this.iSpinning, this.diSpinLast);
      this.iSpinning = -1;
      this.spinPointer = -1;
      this.dySpin = 0;
      this.updateLabel();
      this.redraw();
      if (moved) this.callbacks.onRotorsSet([...this.machine.position]);
      return;
    }

    this.releaseKey(`pointer:${e.pointerId}`);
  }

  /** Whole letters a drag of dy has turned the rotor (rounded to nearest). */
  private diRotorSpin(dy: number): number {
    const di = Math.round(Math.abs(dy) / SPIN_DISTANCE);
    return dy < 0 ? di % 26 : (26 - (di % 26)) % 26;
  }

  /** Open the lid, or put the cover back, as a press on the machine would. */
  open(): void {
    if (this.lidClosed) {
      this.lidClosed = false;
      this.callbacks.toast(SIM_HINT);
    }
    this.coverOpen = false;
    this.updateLabel();
    this.redraw();
  }

  /** Let go of whatever key is held (e.g. when the window loses focus). */
  releaseAllKeys(): void {
    if (this.keySource !== null) this.releaseKey(this.keySource);
  }

  /** The machine was changed from outside (settings); show its new state. */
  machineChanged(): void {
    this.updateLabel();
    this.redraw();
  }
}
