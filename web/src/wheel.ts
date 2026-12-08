/*
  wheel.ts - A thumbwheel: one value from a short list, set by sliding the
  list up or down under a finger, like turning a rotor on the machine.

  It is a spinbutton to assistive technology and the keyboard (arrow keys,
  Home, End, or typing the value). A drag is never the only way: pressing the
  value showing above or below the middle one moves to it, and devices with a
  mouse also get a pair of arrow buttons.

  onstep is called as each value passes the window (for a click sound);
  onchange once the user has settled on a new value: at the end of a drag,
  or at each press of an arrow or key.
*/

/** How far a press may wander and still be a press, not a drag. */
const TAP_SLOP = 4;
/** An arrow held down repeats after this long, and then this often. */
const REPEAT_DELAY_MS = 400;
const REPEAT_MS = 90;

export class Wheel {
  /** The whole control: add it to the page. */
  readonly element = document.createElement('div');
  onstep: (() => void) | null = null;
  onchange: (() => void) | null = null;

  private readonly drum = document.createElement('div');
  private readonly strip = document.createElement('div');
  private index: number;
  private repeatTimer: number | undefined;

  constructor(
    private readonly options: readonly string[],
    value: string,
    label: string,
  ) {
    this.index = Math.max(0, options.indexOf(value));

    this.element.className = 'wheel';
    this.drum.className = 'wheel-drum';
    this.drum.tabIndex = 0;
    this.drum.setAttribute('role', 'spinbutton');
    this.drum.setAttribute('aria-label', label);
    this.drum.setAttribute('aria-valuemin', '1');
    this.drum.setAttribute('aria-valuemax', String(options.length));
    this.strip.className = 'wheel-strip';
    this.strip.setAttribute('aria-hidden', 'true');
    // The value in the window, and two either side of it for the slide.
    for (let i = 0; i < 5; i++) this.strip.append(document.createElement('span'));
    this.drum.append(this.strip);

    const arrows = document.createElement('div');
    arrows.className = 'wheel-arrows';
    arrows.append(this.arrow(1, `Next ${label}`), this.arrow(-1, `Previous ${label}`));
    this.element.append(this.drum, arrows);

    this.drum.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.watchDrags();
    this.render();
  }

  get value(): string {
    return this.options[this.index];
  }

  /** Set the value from the program: no events, no slide. */
  set value(value: string) {
    const index = this.options.indexOf(value);
    if (index < 0 || index === this.index) return;
    this.index = index;
    this.render();
  }

  private render(): void {
    const n = this.options.length;
    Array.from(this.strip.children).forEach((cell, i) => {
      cell.textContent = this.options[(((this.index + i - 2) % n) + n) % n];
    });
    this.drum.setAttribute('aria-valuenow', String(this.index + 1));
    this.drum.setAttribute('aria-valuetext', this.value);
  }

  /** Height of one value on the strip, in CSS pixels. */
  private get cell(): number {
    return this.strip.firstElementChild!.getBoundingClientRect().height || 1;
  }

  private setOffset(px: number): void {
    this.strip.style.setProperty('--offset', `${px}px`);
  }

  /** Move on by `di` values, wrapping round, without telling anyone. */
  private turn(di: number): void {
    const n = this.options.length;
    this.index = (((this.index + di) % n) + n) % n;
    this.render();
  }

  /** One press of an arrow or key: move, slide the strip into place, and report. */
  private step(di: number): void {
    if (di === 0) return;
    this.turn(di);
    // Start from where the strip was and let the style's transition bring it in.
    this.strip.style.transition = 'none';
    this.setOffset(Math.sign(di) * this.cell);
    void this.strip.offsetHeight;
    this.strip.style.transition = '';
    this.setOffset(0);
    this.onstep?.();
    this.onchange?.();
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const last = this.options.length - 1;
    let di: number;
    switch (e.key) {
      case 'ArrowUp':
        di = 1;
        break;
      case 'ArrowDown':
        di = -1;
        break;
      case 'PageUp':
        di = Math.min(5, last - this.index);
        break;
      case 'PageDown':
        di = -Math.min(5, this.index);
        break;
      case 'Home':
        di = -this.index;
        break;
      case 'End':
        di = last - this.index;
        break;
      default: {
        // Typing a value goes straight to it; a digit counts along the list.
        const typed = this.options.findIndex((option) => option.toUpperCase() === e.key.toUpperCase());
        const index = typed >= 0 ? typed : /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
        if (index < 0 || index > last) return;
        di = index - this.index;
      }
    }
    e.preventDefault();
    this.step(di);
  }

  /** Slide the strip with the pointer; a press without a slide picks the value pressed. */
  private watchDrags(): void {
    const drum = this.drum;
    let pointer = -1;
    let yDown = 0;
    let turned = 0; // Values passed since the drag began
    let dragged = false;

    drum.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pointer >= 0) return;
      pointer = e.pointerId;
      yDown = e.clientY;
      turned = 0;
      dragged = false;
      drum.setPointerCapture(e.pointerId);
    });

    drum.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointer) return;
      const dy = e.clientY - yDown;
      if (!dragged && Math.abs(dy) < TAP_SLOP) return;
      dragged = true;
      this.element.classList.add('dragging');

      // Sliding the strip up brings the next value into the window.
      const cell = this.cell;
      const turns = Math.round(-dy / cell);
      if (turns !== turned) {
        this.turn(turns - turned);
        turned = turns;
        this.onstep?.();
      }
      this.setOffset(dy + turns * cell);
    });

    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = -1;
      this.element.classList.remove('dragging');
      this.setOffset(0); // Settle on the nearest value

      if (dragged) {
        if (turned !== 0) this.onchange?.();
      } else if (e.type === 'pointerup') {
        // A press: on the value above the window's middle, or the one below.
        const rc = drum.getBoundingClientRect();
        const third = (e.clientY - rc.top) / rc.height;
        this.step(third < 1 / 3 ? -1 : third > 2 / 3 ? 1 : 0);
      }
    };
    drum.addEventListener('pointerup', end);
    drum.addEventListener('pointercancel', end);
  }

  /** An arrow button: steps once, and goes on stepping while it is held. */
  private arrow(di: number, label: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'wheel-arrow';
    button.tabIndex = -1; // The keyboard has the arrow keys
    button.setAttribute('aria-label', label);
    button.textContent = di > 0 ? '▲' : '▼';

    const stop = () => {
      window.clearTimeout(this.repeatTimer);
      window.clearInterval(this.repeatTimer);
      this.repeatTimer = undefined;
    };
    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); // Keep the focus where it is
      stop();
      this.step(di);
      this.repeatTimer = window.setTimeout(() => {
        this.repeatTimer = window.setInterval(() => this.step(di), REPEAT_MS);
      }, REPEAT_DELAY_MS);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) button.addEventListener(type, stop);
    // Pressed without a pointer (voice control, a screen reader)
    button.addEventListener('click', (e) => {
      if (e.detail === 0) this.step(di);
    });
    return button;
  }
}
