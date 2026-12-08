/*
  main.ts - Pocket Enigma Machine.

  A port of the Android app (EnigmaApp.java): the simulator, the machine
  settings, and an info page. The Android app's separate Message tab is
  replaced by a paper record of the message beside the machine.

  Unlike the Android app there is one source of truth for the machine setup
  (`settings`): turning a rotor on the simulator changes the Start position in
  Settings, which is where Clear returns the rotors to.

  The app starts with the setup given by a passkey. By default that is the
  passkey of the day: today's date, with the user's prefix (if they have set
  one) before it. Or it is a fixed passkey the user has chosen. The prefix and
  fixed passkey are remembered on the device, so people who share one can
  exchange message links that decode themselves.
*/

import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { Enigma, ROTOR_NAMES, chFromI, defaultSettings, groupLetters } from './enigma';
import { dailyPasskey, loadPasskey, loadPrefix, savePasskey, savePrefix, settingsFromPasskey } from './passkey';
import { MAX_LETTERS, lettersFromHash, messageLink } from './link';
import { EnigmaView } from './sim';
import { play, setSoundEnabled, soundEnabled, unlock } from './sound';
import { Tape, spellDigits } from './tape';
import { announce, hideToast, showToast } from './toast';

registerSW({ immediate: true });

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const ALPHA = Array.from({ length: 26 }, (_, i) => chFromI(i));
const POSITIONS = ['Left', 'Middle', 'Right'];

// --- Machine state ---

/** A fixed passkey of the user's own, or null while the app follows the date. */
let ownPasskey = loadPasskey();
/** Put before the date in the passkey of the day; '' for the date alone. */
let prefix = loadPrefix();
/** The passkey of the day the setup was last taken from. */
let dailyKey = dailyPasskey(prefix);

const settings = { ...defaultSettings(), ...settingsFromPasskey(ownPasskey ?? dailyKey) };
const machine = new Enigma(settings);
let settingsError: string | null = null;

// --- Sound: browsers need a user gesture before audio can play ---
// A mouse press counts as it goes down; a touch only as the finger lifts.

for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const)
  document.addEventListener(type, unlock, { capture: true, passive: true });

// --- Version ---

const versionText = `v${__APP_VERSION__}`;
byId('version').textContent = versionText;
byId('info-version').textContent = versionText;

// --- Paper: the record of the message typed on the machine ---

const GROUP = 5;

const tape = new Tape(machine);

const simCase = byId('sim-case');
const paperScroll = byId('paper-scroll');
const paperGroups = byId('groups');
const paperHint = byId('paper-hint');
const paperText = byId('paper-text');
const paperStart = byId('paper-start');
const paperCount = byId('paper-count');
const undoButton = byId<HTMLButtonElement>('undo');
const clearButton = byId<HTMLButtonElement>('clear');
const copyButton = byId<HTMLButtonElement>('copy');
const copyLinkButton = byId<HTMLButtonElement>('copy-link');

/** How many letters the paper shows at the moment. */
let rendered = 0;

function spell(position: readonly number[]): string {
  return position.map(chFromI).join(' ');
}

/**
 * Bring the paper up to date with the tape. Letters are written in groups of
 * five, each letter typed above the letter it lit. Only the groups from the
 * first change onwards are rewritten, unless `all` letters may have changed.
 */
function renderPaper(all = false): void {
  const { entries } = tape;
  const first = all ? 0 : Math.floor(Math.min(rendered, entries.length) / GROUP);

  while (paperGroups.childElementCount > first) paperGroups.lastElementChild!.remove();
  for (let i = first * GROUP; i < entries.length; i += GROUP) {
    const letters = entries.slice(i, i + GROUP);
    const group = document.createElement('span');
    group.className = 'group';
    const typed = document.createElement('span');
    typed.className = 'in';
    typed.textContent = letters.map((entry) => entry.input).join('');
    const lit = document.createElement('span');
    lit.className = 'out';
    lit.textContent = letters.map((entry) => entry.output).join('');
    group.append(typed, lit);
    paperGroups.append(group);
  }
  rendered = entries.length;

  const empty = entries.length === 0;
  paperHint.hidden = !empty;
  paperStart.textContent = tape.start.map(chFromI).join('');
  paperCount.textContent = empty ? '' : `${entries.length} ${entries.length === 1 ? 'letter' : 'letters'}`;
  paperText.textContent = empty ? '' : `Typed: ${groupLetters(tape.input)}. Lit: ${groupLetters(tape.output)}.`;
  undoButton.disabled = clearButton.disabled = copyButton.disabled = copyLinkButton.disabled = empty;

  paperScroll.scrollTop = paperScroll.scrollHeight;
}

/** Take back the last letter. */
function undo(): void {
  if (!sim.isOpen || receiving) return;
  sim.dropKey();
  const entry = tape.undo();
  if (!entry) return;
  play('rotor');
  announce(`Removed ${entry.input}`);
  renderPaper();
  sim.machineChanged();
}

/** Wipe the paper and return the rotors to the Start position. */
function clear(): void {
  sim.dropKey();
  followDate(); // A new message starts on today's setup
  tape.clear(settings.position);
  play('rotor');
  announce(`Message cleared. Rotors at ${spell(machine.position)}.`);
  renderPaper();
  sim.machineChanged();
}

/**
 * Type a whole pasted text through the machine at once. The machine has no
 * number keys, so digits are spelled out; everything else but letters is
 * dropped.
 */
function typeText(text: string): void {
  const letters = spellDigits(text).replace(/[^a-z]/gi, '');
  if (!letters) {
    showToast('There are no letters or digits to paste.');
    return;
  }
  sim.dropKey();
  if (tape.length === 0) followDate();
  const count = tape.typeText(letters.slice(0, MAX_LETTERS));
  play('keyDown');
  if (letters.length > MAX_LETTERS) showToast(`Pasted the first ${MAX_LETTERS.toLocaleString()} letters.`);
  else announce(`Pasted ${count} ${count === 1 ? 'letter' : 'letters'}.`);
  renderPaper();
  sim.machineChanged();
}

async function paste(): Promise<void> {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    showToast('The clipboard could not be read. Type the message instead.');
    return;
  }
  typeText(text);
}

undoButton.addEventListener('click', undo);
clearButton.addEventListener('click', clear);
byId('paste').addEventListener('click', () => void paste());

// --- Simulator ---

const sim = new EnigmaView(byId<HTMLCanvasElement>('sim'), machine, {
  type(ch) {
    if (tape.length === 0) followDate(); // A new message starts on today's setup
    const lit = tape.type(ch);
    renderPaper();
    return lit;
  },
  onRotorsSet(position) {
    settings.position = position.map(chFromI);
    startSelects.forEach((select, i) => (select.value = settings.position[i]));
    renderPaper();
  },
  onLidOpened() {
    hideToast();
    simCase.classList.remove('lid-closed');
    if (incoming) startReceiving();
  },
  toast: showToast,
  announce,
});

function simIsShowing(): boolean {
  return selectedTab().id === 'tab-sim';
}

// Typing on a physical keyboard works the machine's keys.
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !simIsShowing()) return;
  if (receiving && sim.isOpen) return; // Hands off while a message arrives
  if (e.key === 'Backspace') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.repeat || !/^[a-z]$/i.test(e.key)) return;
  if (!sim.isOpen) {
    sim.open();
    return;
  }
  sim.pressKey(e.key.toUpperCase(), `key:${e.code}`);
});
document.addEventListener('keyup', (e) => sim.releaseKey(`key:${e.code}`));
window.addEventListener('blur', () => sim.releaseAllKeys());

// So does pasting from one.
document.addEventListener('paste', (e) => {
  if (!simIsShowing() || !sim.isOpen || receiving) return;
  e.preventDefault();
  typeText(e.clipboardData?.getData('text/plain') ?? '');
});

// --- Receiving: a message that arrived in the link the app was opened with ---

/** Two letters a second, like an operator keying in a signal. */
const LETTER_MS = 500;

const tools = byId('tools');
const receivingBar = byId('receiving');
const receivingStatus = byId('receiving-status');

/** Letters of the arriving message still to be typed. */
let incoming = '';
let incomingTotal = 0;
let receiving = false;
let receiveTimer: number | undefined;

function showReceivingStatus(): void {
  receivingStatus.textContent = `Receiving ${incomingTotal - incoming.length} of ${incomingTotal}`;
}

/** Take a message from the page's address, if it has one, ready to type out. */
function takeLink(): void {
  const letters = lettersFromHash(location.hash);
  if (!letters) return;
  // The message is taken once: a reload, or going back, doesn't replay it.
  history.replaceState(null, '', location.pathname + location.search);

  stopReceiving();
  incoming = letters;
  incomingTotal = letters.length;

  if (!simIsShowing() && !settingsError) selectTab(byId<HTMLButtonElement>('tab-sim'));
  if (sim.isLidClosed) showToast('A message has arrived. Press on cover to open.');
  else startReceiving();
}

/** Start typing the arriving message on the machine, on a clean sheet. */
function startReceiving(): void {
  sim.dropKey();
  followDate();
  tape.clear(settings.position);
  renderPaper(true);
  sim.machineChanged();

  receiving = true;
  sim.keysLocked = true;
  tools.hidden = true;
  receivingBar.hidden = false;
  showReceivingStatus();
  announce(`Receiving a message of ${incomingTotal} letters.`);

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    finishReceiving();
    return;
  }
  receiveTimer = window.setInterval(receiveLetter, LETTER_MS);
}

function receiveLetter(): void {
  // If the machine is busy (a rotor being turned, the cover off) try again next time.
  if (sim.pressKey(incoming.charAt(0), 'incoming', true)) {
    sim.releaseKey('incoming');
    incoming = incoming.slice(1);
    showReceivingStatus();
  }
  if (!incoming) stopReceiving(true);
}

/** Type the rest of the arriving message at once. */
function finishReceiving(hint = true): void {
  if (!receiving) return;
  sim.dropKey();
  tape.typeText(incoming);
  incoming = '';
  renderPaper();
  sim.machineChanged();
  stopReceiving(hint);
}

function stopReceiving(hint = false): void {
  window.clearInterval(receiveTimer);
  receiveTimer = undefined;
  incoming = '';
  if (!receiving) return;

  receiving = false;
  sim.keysLocked = false;
  receivingBar.hidden = true;
  tools.hidden = false;
  // At the bottom, to leave the message itself in view.
  if (hint) showToast("Message received. If it makes no sense, set the sender's passkey in Settings.", 'bottom');
}

byId('skip').addEventListener('click', () => finishReceiving());
window.addEventListener('hashchange', takeLink);

// Copy buttons. Declared in the markup with invoker commands
// (command="--copy" commandfor="groups"); older browsers get a click handler.
const copyTimers = new WeakMap<HTMLElement, number>();
let lastCopyMessage = '';

function reportCopy(button: HTMLElement, ok: boolean): void {
  const tip = button.nextElementSibling as HTMLElement; // the role="status" bubble
  window.clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');

  let message = ok ? 'Copied' : 'Copy failed';
  // VoiceOver skips a message identical to the last one; an unspoken
  // no-break space makes a repeat differ.
  if (message === lastCopyMessage) message += ' ';
  lastCopyMessage = message;

  tip.textContent = '';
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => (tip.textContent = message));
  copyTimers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      tip.textContent = '';
    }, 2000),
  );
}

/**
 * Copy the letters the machine lit (the red ones): as text in groups of
 * five, or as a link that types them into the app of whoever opens it.
 */
async function copy(button: HTMLElement, asLink: boolean): Promise<void> {
  if (!tape.length) return;
  const text = asLink ? messageLink(location.href, tape.output) : groupLetters(tape.output);
  try {
    await navigator.clipboard.writeText(text);
    reportCopy(button, true);
  } catch {
    reportCopy(button, false);
  }
}

if ('CommandEvent' in window) {
  // `command` events do not bubble: listen in the capture phase.
  document.addEventListener(
    'command',
    (event) => {
      const e = event as Event & { command: string; source: HTMLElement };
      if (e.command === '--copy' || e.command === '--copy-link') void copy(e.source, e.command === '--copy-link');
    },
    true,
  );
} else {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    const button = (event.target as Element).closest<HTMLElement>('button[command^="--copy"]');
    if (button) void copy(button, button.getAttribute('command') === '--copy-link');
  });
}

// --- Settings ---

function makeSelects(containerId: string, options: readonly string[], values: string[], what: string) {
  const container = byId(containerId);
  return values.map((value, i) => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${POSITIONS[i]} ${what}`);
    for (const option of options) select.add(new Option(option, option));
    select.value = value;
    container.append(select);
    return select;
  });
}

const rotorSelects = makeSelects('rotors', ROTOR_NAMES, settings.rotors, 'rotor');
const startSelects = makeSelects('start', ALPHA, settings.position, 'rotor start position');
const ringSelects = makeSelects('rings', ALPHA, settings.rings, 'rotor ring setting');
const plugboard = byId<HTMLInputElement>('plugboard');
plugboard.value = settings.plugs;
const plugError = byId('plug-error');

/** Read the settings controls and set up the machine from them. */
function updateSettings(): void {
  settings.rotors = rotorSelects.map((select) => select.value);
  settings.position = startSelects.map((select) => select.value);
  settings.rings = ringSelects.map((select) => select.value);
  settings.plugs = plugboard.value;

  // The message on the paper is run through the newly set-up machine.
  settingsError = null;
  try {
    tape.replay(settings);
  } catch (error) {
    settingsError = error instanceof Error ? error.message : String(error);
  }

  if (!settingsError) showPlugError();
  sim.dropKey();
  renderPaper(true);
  sim.machineChanged();
}

/** Show (or clear) the plugboard error beside the field. */
function showPlugError(): void {
  plugError.textContent = settingsError ?? '';
  plugError.hidden = !settingsError;
  plugboard.setAttribute('aria-invalid', String(Boolean(settingsError)));
}

rotorSelects.forEach((select, iMe) => {
  let previous = select.value;
  select.addEventListener('change', () => {
    // A rotor can only be in one place: if it is already fitted elsewhere,
    // swap it with the rotor that was here.
    for (const other of rotorSelects) {
      if (other !== select && other.value === select.value) {
        other.value = previous;
        other.dispatchEvent(new Event('swap'));
      }
    }
    previous = select.value;
    play('rotor');
    updateSettings();
  });
  select.addEventListener('swap', () => (previous = rotorSelects[iMe].value));
});

for (const select of [...startSelects, ...ringSelects]) {
  select.addEventListener('change', () => {
    play('rotor');
    updateSettings();
  });
}

// Don't nag about a half-typed pair: the error shows once the field is left
// (or on trying to leave the tab), and clears as soon as it is fixed.
plugboard.addEventListener('input', updateSettings);
plugboard.addEventListener('change', showPlugError);

// Passkey: derive the whole setup from a date, word or phrase. By default the
// app follows the passkey of the day; a fixed passkey can be set instead.
const passkeyInput = byId<HTMLInputElement>('passkey');
const passkeyError = byId('passkey-error');
const passkeyStatus = byId('passkey-status');
const prefixInput = byId<HTMLInputElement>('prefix');
const prefixButton = byId<HTMLButtonElement>('passkey-today');
passkeyInput.value = ownPasskey ?? dailyKey;
prefixInput.value = prefix;

function showPasskeyError(message: string): void {
  passkeyError.textContent = message;
  passkeyError.hidden = !message;
  passkeyInput.setAttribute('aria-invalid', String(Boolean(message)));
}

function showPasskeyStatus(): void {
  passkeyStatus.textContent =
    ownPasskey !== null
      ? 'This passkey is remembered on this device. It stays the same until you change it.'
      : prefix
        ? "Following today's date with your prefix: the setup changes each day."
        : "Following today's date: the setup changes each day.";
}

/** Set the controls, and so the machine, from a passkey. */
function applyPasskey(passkey: string): void {
  const key = settingsFromPasskey(passkey);
  rotorSelects.forEach((select, i) => {
    select.value = key.rotors[i];
    select.dispatchEvent(new Event('swap'));
  });
  startSelects.forEach((select, i) => (select.value = key.position[i]));
  ringSelects.forEach((select, i) => (select.value = key.rings[i]));
  plugboard.value = key.plugs;
  updateSettings();
  showPlugError();
}

function announcePasskey(): void {
  announce(
    `Machine set from passkey. Rotors ${settings.rotors.join(', ')}. Start ${settings.position.join(' ')}. ` +
      `Rings ${settings.rings.join(' ')}. Plugboard ${settings.plugs}.`,
  );
}

/**
 * Choose a fixed passkey, or null to follow the date. The passkey of the day
 * is not a fixed one, however it is arrived at.
 */
function choosePasskey(passkey: string | null): void {
  dailyKey = dailyPasskey(prefix);
  ownPasskey = passkey === dailyKey ? null : passkey;
  savePasskey(ownPasskey);
  passkeyInput.value = ownPasskey ?? dailyKey;
  showPasskeyError('');
  showPasskeyStatus();

  play('rotor');
  applyPasskey(ownPasskey ?? dailyKey);
  announcePasskey();
}

function setFromPasskey(): void {
  const passkey = passkeyInput.value.trim();
  if (!passkey) {
    showPasskeyError('Enter a passkey.');
    passkeyInput.focus();
    return;
  }
  choosePasskey(passkey);
}

/** The button beside the prefix says what pressing it will do. */
function labelPrefixButton(): void {
  prefixButton.textContent = prefixInput.value.trim() ? 'Use prefix' : "Use today's date";
}

/** Follow the date, with whatever prefix is in its field. */
function useTodaysDate(): void {
  prefix = prefixInput.value.trim();
  prefixInput.value = prefix;
  savePrefix(prefix);
  labelPrefixButton();
  choosePasskey(null);
}

/**
 * While following the date, move on to today's setup if the date has changed
 * since the last one was taken (the app can stay open for days). Called only
 * when a message is about to start (its first letter, a paste onto an empty
 * sheet, Clear, or a link arriving), so nothing on the paper changes under
 * the reader.
 */
function followDate(): void {
  const today = dailyPasskey(prefix);
  if (ownPasskey !== null || today === dailyKey) return;
  if (passkeyInput.value.trim() === dailyKey) passkeyInput.value = today;
  dailyKey = today;
  applyPasskey(today);
}

function onEnter(input: HTMLInputElement, action: () => void): void {
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    action();
  });
}

byId('passkey-set').addEventListener('click', setFromPasskey);
prefixButton.addEventListener('click', useTodaysDate);
prefixInput.addEventListener('input', labelPrefixButton);
onEnter(passkeyInput, setFromPasskey);
onEnter(prefixInput, useTodaysDate);
passkeyInput.addEventListener('input', () => showPasskeyError(''));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && tape.length === 0 && !receiving) followDate();
});
showPasskeyStatus();
labelPrefixButton();

// Sound effects on or off.
const soundToggle = byId<HTMLInputElement>('sound');
soundToggle.checked = soundEnabled();
soundToggle.addEventListener('change', () => {
  setSoundEnabled(soundToggle.checked);
  play('keyDown'); // A click to confirm they are on (silent if they are off)
});

// --- Tabs ---

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));

function selectedTab(): HTMLButtonElement {
  return tabs.find((tab) => tab.ariaSelected === 'true') ?? tabs[0];
}

function selectTab(selected: HTMLButtonElement): void {
  for (const tab of tabs) {
    const isSelected = tab === selected;
    tab.ariaSelected = String(isSelected);
    tab.toggleAttribute('focusgroupstart', isSelected);
    byId(tab.dataset.panel!).hidden = !isSelected;
  }
  selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    hideToast();
    // Leaving the machine while a message arrives: it is all there on return.
    if (tab.id !== 'tab-sim') finishReceiving(false);

    // The machine can't be used with an illegal setup: send the user back to fix it.
    if (settingsError && tab.id === 'tab-sim') {
      const settingsTab = byId<HTMLButtonElement>('tab-settings');
      selectTab(settingsTab);
      settingsTab.focus();
      showPlugError();
      showToast(settingsError, 'bottom');
      return;
    }

    selectTab(tab);
  });
}

// Arrow-key navigation between tabs comes from the focusgroup attribute.
if (!Object.hasOwn(HTMLElement.prototype, 'focusGroup')) {
  void import('@microsoft/focusgroup-polyfill/shadowless').then(({ polyfill }) => polyfill(document.body));
}

// --- Go ---

renderPaper();
sim.showStartupHint();
takeLink();
