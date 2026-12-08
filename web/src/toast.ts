/*
  toast.ts - Transient hint messages (the Android app's Toasts).

  One toast shows at a time, like the original. The container is a manual
  popover so it sits in the top layer without light-dismiss; where the Popover
  API is missing it is simply a fixed-position element.
*/

const DURATION_MS = 4000;

const region = document.getElementById('toasts') as HTMLElement;
const announcer = document.getElementById('announcer') as HTMLElement;

let hideTimer: number | undefined;
let lastAnnouncement = '';

/** Tell screen reader users something without moving focus. */
export function announce(message: string): void {
  const doc = document as Document & { ariaNotify?: (text: string) => void };
  if (typeof doc.ariaNotify === 'function') {
    doc.ariaNotify(message);
    return;
  }
  // Live-region fallback. Some screen readers skip a message identical to the
  // previous one, so make repeats differ by an unspoken no-break space.
  if (message === lastAnnouncement) message += ' ';
  lastAnnouncement = message;
  announcer.textContent = message;
}

function setOpen(open: boolean): void {
  if (typeof region.showPopover === 'function') {
    const isOpen = region.matches(':popover-open');
    if (open && !isOpen) region.showPopover();
    if (!open && isOpen) region.hidePopover();
  }
}

export function hideToast(): void {
  window.clearTimeout(hideTimer);
  hideTimer = undefined;
  region.replaceChildren();
  setOpen(false);
}

function scheduleHide(): void {
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    // Don't pull a toast out from under keyboard focus.
    if (region.contains(document.activeElement)) scheduleHide();
    else hideToast();
  }, DURATION_MS);
}

/**
 * Show a message. Hints go at the top, clear of the simulator's keyboard;
 * pass 'bottom' where the top of the page holds the controls being discussed.
 */
export function showToast(message: string, placement: 'top' | 'bottom' = 'top'): void {
  const toast = document.createElement('div');
  toast.className = 'toast';

  const text = document.createElement('span');
  text.textContent = message;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Dismiss notification');
  close.textContent = '×';
  close.addEventListener('click', hideToast);

  toast.append(text, close);
  region.dataset.placement = placement;
  region.replaceChildren(toast);
  setOpen(true);
  announce(message);
  scheduleHide();
}
