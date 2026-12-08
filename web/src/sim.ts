/*
  sim.ts - The Enigma simulator view: a photo of the machine with live rotor
  windows, a working keyboard and lamp board.

  Ported from EnigmaView.java. All geometry is in the 1024 x 1200 coordinate
  system of the original artwork (res/values/dimens.xml); the canvas is scaled
  to whatever size it is given.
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

/**
 * Phone screens are much taller than the machine photo. Rather than leave
 * the spare height empty, the machine is stretched vertically to fill it (the
 * Android app does the same), up to this multiple of its natural height.
 */
const MAX_STRETCH = 1.75;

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
   * Fit the canvas into its container. It is never wider than the artwork's
   * aspect ratio allows, but where the container is taller (a phone held
   * upright) it stretches vertically to fill it.
   */
  private resize(): void {
    const parent = this.canvas.parentElement!;
    const available = { width: parent.clientWidth, height: parent.clientHeight };
    if (!(available.width > 0 && available.height > 0)) return; // Hidden tab

    const aspect = SIM_WIDTH / SIM_HEIGHT;
    const width = Math.floor(Math.min(available.width, available.height * aspect));
    const height = Math.floor(Math.min(available.height, (width / aspect) * MAX_STRETCH));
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
    ctx.setTransform(canvas.width / SIM_WIDTH, 0, 0, canvas.height / SIM_HEIGHT, 0, 0);
    ctx.imageSmoothingQuality = 'high';

    const background = this.lidClosed ? this.images.lid : this.coverOpen ? this.images.coverOpen : this.images.enigma;
    if (background.complete && background.naturalWidth > 0) ctx.drawImage(background, 0, 0, SIM_WIDTH, SIM_HEIGHT);
    else ctx.clearRect(0, 0, SIM_WIDTH, SIM_HEIGHT);

    if (!this.isOpen) return;

    this.drawRotors();
    if (this.chLight) this.drawLight(this.chLight);
  }

  private drawRotors(): void {
    const { ctx } = this;
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${ROTOR_FONT_SIZE}px "Helvetica Neue", Helvetica, Arial, sans-serif`;

    // The letters are drawn fresh, so they need not share the photo's
    // stretch: keep their proportions, a little larger in a taller window.
    const stretch = this.canvas.height / SIM_HEIGHT / (this.canvas.width / SIM_WIDTH);
    const letterScale = Math.min(stretch, 1.15);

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
        ctx.save();
        ctx.translate(rc.centerX, rc.centerY + 2 + dyNudge + j * ROTOR_LETTER_PITCH);
        ctx.scale(letterScale, letterScale / stretch);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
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

  private pointFromEvent(e: PointerEvent): Point {
    const rc = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rc.left) * SIM_WIDTH) / rc.width,
      y: ((e.clientY - rc.top) * SIM_HEIGHT) / rc.height,
    };
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 || this.iSpinning >= 0) return;
    e.preventDefault();

    if (!this.isOpen) {
      this.open();
      return;
    }

    const pt = this.pointFromEvent(e);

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
      this.yDown = pt.y;
      this.dySpin = 0;
      this.diSpinLast = 0;
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.iSpinning < 0 || e.pointerId !== this.spinPointer) return;

    this.dySpin = this.pointFromEvent(e).y - this.yDown;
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
