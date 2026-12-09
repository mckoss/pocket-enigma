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
import { datePasskey, datedPasskey, loadPasskey, loadPrefix, savePasskey, savePrefix, settingsFromPasskey, withPrefix } from './passkey';
import { MAX_LETTERS, messageFromHash, messageLink } from './link';
import { EnigmaView } from './sim';
import { Wheel } from './wheel';
import { play, setSoundEnabled, soundEnabled, unlock } from './sound';
import { load, save } from './store';
import { Tape, spellDigits } from './tape';
import { announce, hideToast, showToast } from './toast';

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

/**
 * The passkey the machine starts from, and goes back to on Clear. It is the
 * passkey of the day, unless the user has set one of their own. One of their
 * own that ends in a date keeps up with the calendar too: what they have
 * chosen is what comes before the date (which may be nothing), in place of
 * the remembered prefix. Only a passkey with no date in it never changes.
 */
function homeKey(): string {
  const own = ownPasskey === null ? null : datedPasskey(ownPasskey);
  if (ownPasskey !== null && !own) return ownPasskey;
  return withPrefix(own ? own.prefix : prefix, datePasskey());
}

/**
 * The passkey the setup was last taken from. It is the home passkey when the
 * app opens, and changes only when the user starts afresh (Clear, or a button
 * in Settings, where a passkey can be set for any date) or a message written
 * on another date arrives, which sets the same passkey with that date in it. It never changes by itself, even if the
 * app stays open past midnight.
 */
let machineKey = homeKey();

/** The date in that passkey, written like 2026-12-8, if it ends in one. */
function machineDate(): string | null {
  return datedPasskey(machineKey)?.date ?? null;
}

const settings = { ...defaultSettings(), ...settingsFromPasskey(machineKey) };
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
  // Not Clear: it also moves a machine left on another day's setup to today's.
  undoButton.disabled = copyButton.disabled = copyLinkButton.disabled = empty;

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
  const moved = goHome(); // The next message starts on today's setup
  tape.clear(settings.position);
  play('rotor');
  if (moved) showToast(`The machine is now set for today, ${machineDate()}.`, 'bottom');
  else announce(`Message cleared. Rotors at ${spell(machine.position)}.`);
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
    const lit = tape.type(ch);
    renderPaper();
    return lit;
  },
  onRotorsSet(position) {
    settings.position = position.map(chFromI);
    startWheels.forEach((wheel, i) => (wheel.value = settings.position[i]));
    renderPaper();
  },
  onLidOpened() {
    hideToast();
    raiseLid();
  },
  announce,
});

function simIsShowing(): boolean {
  return selectedTab().id === 'tab-sim';
}

// Typing on a physical keyboard works the machine's keys.
// --- The lid: plain wood over the whole case, hinged along the top ---

const lid = byId<HTMLButtonElement>('lid');
const lidNote = byId('lid-note');
let lidOpening = false;

lid.addEventListener('click', () => {
  if (!lidOpening) sim.open();
});

/** Swing the lid up out of sight, then carry on with whatever was waiting under it. */
function raiseLid(): void {
  const hadFocus = document.activeElement === lid;
  lidOpening = true;
  sim.keysLocked = true;
  simCase.classList.remove('lid-closed'); // The machine and paper are there beneath it
  lid.classList.add('opening');

  const opened = () => {
    lid.hidden = true;
    lid.classList.remove('opening');
    lidNote.hidden = true;
    lidOpening = false;
    sim.keysLocked = false;
    if (hadFocus) paperScroll.focus({ preventScroll: true });
    if (incoming) startReceiving();
  };
  // With no motion to wait for (reduced motion, or another tab showing) it is open at once.
  const motion = lid.getAnimations({ subtree: true });
  if (motion.length === 0) opened();
  else void Promise.allSettled(motion.map((animation) => animation.finished)).then(opened);
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !simIsShowing() || lidOpening) return;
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
/** The date the arriving message says it was written on, if it says. */
let incomingDate: string | null = null;
let receiving = false;
let receiveTimer: number | undefined;

function showReceivingStatus(): void {
  receivingStatus.textContent = `Receiving ${incomingTotal - incoming.length} of ${incomingTotal}`;
}

/**
 * Where a message is kept (in localStorage, as a link's fragment) from when
 * it is taken until all of it is on the paper. The app can reload, or be
 * closed, before then: most often to update itself, moments after a link has
 * opened it.
 */
const UNDELIVERED_KEY = 'pocket-enigma.incoming';
/** The message being delivered, as kept there. */
let undelivered = '';
/** The last message delivered: as it was kept, and the letters it put on the paper. */
let delivered: { kept: string; letters: string } | null = null;

/** Take a message from the page's address, if it has one, ready to type out. */
function takeLink(starting = false): void {
  let { letters, date } = messageFromHash(location.hash);
  if (letters) {
    // Taken from the address, so that going back to it doesn't replay the message.
    history.replaceState(null, '', location.pathname + location.search);
  } else if (starting) {
    // One that was still waiting, or arriving, when the app last stopped.
    ({ letters, date } = messageFromHash(load(UNDELIVERED_KEY) ?? ''));
  }
  if (!letters) return;

  stopReceiving();
  delivered = null;
  incoming = letters;
  incomingTotal = letters.length;
  incomingDate = date;
  undelivered = messageLink('', letters, date);
  save(UNDELIVERED_KEY, undelivered);

  if (!simIsShowing() && !settingsError) selectTab(byId<HTMLButtonElement>('tab-sim'));
  if (sim.isLidClosed) {
    // A note on the lid; the message is typed once it has been opened.
    lidNote.hidden = false;
    announce('A message has arrived. Open the lid to read it.');
  } else if (!lidOpening) {
    startReceiving();
  }
}

/** Start typing the arriving message on the machine, on a clean sheet. */
function startReceiving(): void {
  sim.dropKey();
  // A dated message was written on the passkey of that day: set up for the
  // same day, whatever today is. One with no date is left to the user.
  if (incomingDate) setDate(incomingDate);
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
  // It is all on the paper now.
  save(UNDELIVERED_KEY, null);
  delivered = { kept: undelivered, letters: tape.input };
  sim.keysLocked = false;
  receivingBar.hidden = true;
  tools.hidden = false;
  // At the bottom, to leave the message itself in view.
  if (hint) {
    const dated = machineKey !== homeKey() && machineDate() ? `, on the setup for ${machineDate()}` : '';
    showToast(`Message received${dated}. If it makes no sense, set the sender's passkey in Settings.`, 'bottom');
  }
}

byId('skip').addEventListener('click', () => finishReceiving());
window.addEventListener('hashchange', () => takeLink());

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
  // A link says which day's passkey it was written on, when the passkey has a date.
  const text = asLink
    ? messageLink(location.href, tape.output, isKeySetup() ? machineDate() : null)
    : groupLetters(tape.output);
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

/** A row of three thumbwheels, one for each rotor position. */
function makeWheels(containerId: string, options: readonly string[], values: string[], what: string): Wheel[] {
  const container = byId(containerId);
  return values.map((value, i) => {
    const wheel = new Wheel(options, value, `${POSITIONS[i]} ${what}`);
    wheel.onstep = () => play('rotor');
    container.append(wheel.element);
    return wheel;
  });
}

const rotorWheels = makeWheels('rotors', ROTOR_NAMES, settings.rotors, 'rotor');
const startWheels = makeWheels('start', ALPHA, settings.position, 'rotor start position');
const ringWheels = makeWheels('rings', ALPHA, settings.rings, 'rotor ring setting');
/** The rotor in each place, as last settled. */
let fitted = [...settings.rotors];
const plugboard = byId<HTMLInputElement>('plugboard');
plugboard.value = settings.plugs;
const plugError = byId('plug-error');

/** Read the settings controls and set up the machine from them. */
function updateSettings(): void {
  settings.rotors = rotorWheels.map((wheel) => wheel.value);
  settings.position = startWheels.map((wheel) => wheel.value);
  settings.rings = ringWheels.map((wheel) => wheel.value);
  fitted = [...settings.rotors];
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

rotorWheels.forEach((wheel, iMe) => {
  wheel.onchange = () => {
    // A rotor can only be in one place: if it is already fitted elsewhere,
    // swap it with the rotor that was here.
    const iOther = rotorWheels.findIndex((other, i) => i !== iMe && other.value === wheel.value);
    if (iOther >= 0) rotorWheels[iOther].value = fitted[iMe];
    updateSettings();
  };
});

for (const wheel of [...startWheels, ...ringWheels]) wheel.onchange = updateSettings;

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
passkeyInput.value = machineKey;
prefixInput.value = prefix;

function showPasskeyError(message: string): void {
  passkeyError.textContent = message;
  passkeyError.hidden = !message;
  passkeyInput.setAttribute('aria-invalid', String(Boolean(message)));
}

function showPasskeyStatus(): void {
  const own = ownPasskey === null ? null : datedPasskey(ownPasskey);
  passkeyStatus.textContent =
    ownPasskey !== null && !own
      ? 'This passkey is remembered on this device. It stays the same until you change it.'
      : machineKey !== homeKey()
        ? `Set for ${machineDate()}. Clear, on the Enigma tab, moves on to today's date.`
        : own
          ? own.prefix
            ? `Following today's date with "${own.prefix}" before it, in place of your prefix: the setup changes each day.`
            : "Following today's date without your prefix: the setup changes each day."
          : prefix
            ? "Following today's date with your prefix: the setup changes each day."
            : "Following today's date: the setup changes each day.";
}

/** Set the controls, and so the machine, from a passkey. */
function applyPasskey(passkey: string): void {
  const key = settingsFromPasskey(passkey);
  rotorWheels.forEach((wheel, i) => (wheel.value = key.rotors[i]));
  startWheels.forEach((wheel, i) => (wheel.value = key.position[i]));
  ringWheels.forEach((wheel, i) => (wheel.value = key.rings[i]));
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
 * Choose a passkey, or null to follow the date from today with the remembered
 * prefix. The machine is set from exactly what was chosen, for whatever date
 * is in it; what is remembered is only how it differs from the passkey of the
 * day (see homeKey), and nothing at all if it is the one the machine is on.
 */
function choosePasskey(passkey: string | null): void {
  // Setting the passkey the machine is already on changes nothing about whose it is.
  if (passkey === null || passkey !== machineKey) {
    const dated = passkey === null ? null : datedPasskey(passkey);
    ownPasskey = passkey === null || dated?.prefix === prefix ? null : passkey;
    savePasskey(ownPasskey);
    machineKey = passkey ?? homeKey();
  }
  passkeyInput.value = machineKey;
  showPasskeyError('');
  showPasskeyStatus();

  play('rotor');
  applyPasskey(machineKey);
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

/** Whether the machine is set up as its passkey sets it, with nothing changed by hand. */
function isKeySetup(): boolean {
  if (settingsError) return false;
  const key = settingsFromPasskey(machineKey);
  const pairs = (plugs: string) =>
    (plugs.toUpperCase().replace(/[^A-Z]/g, '').match(/../g) ?? [])
      .map((pair) => [...pair].sort().join(''))
      .sort()
      .join(' ');
  return (
    String(settings.rotors) === String(key.rotors) &&
    String(tape.start.map(chFromI)) === String(key.position) &&
    String(settings.rings) === String(key.rings) &&
    pairs(settings.plugs) === pairs(key.plugs)
  );
}

/** Set the machine up from a passkey, if it isn't already. Returns whether the setup changed. */
function setKey(key: string): boolean {
  if (key === machineKey && isKeySetup()) return false;
  if (passkeyInput.value.trim() === machineKey) passkeyInput.value = key;
  machineKey = key;
  applyPasskey(key);
  showPasskeyStatus();
  return true;
}

/**
 * Set the machine up for a date: the user's passkey with that date in place
 * of its own. A passkey with no date in it is left as it is. Returns whether
 * the setup changed.
 */
function setDate(date: string): boolean {
  const home = datedPasskey(homeKey());
  return home !== null && setKey(withPrefix(home.prefix, date));
}

/**
 * Go back to the home passkey if the machine is on another: the last message
 * came from another date, or the app has been open past midnight. Called only
 * when the user starts afresh, so the setup never changes by itself. Returns
 * whether it changed.
 */
function goHome(): boolean {
  const home = homeKey();
  return home !== machineKey && setKey(home);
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
  showPasskeyStatus(); // It says whether the setup is today's, and today moves on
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

// --- Updates ---
//
// A new version installs itself in the background, and the page is reloaded
// as soon as it is ready, usually a few seconds after the app opens. That
// wipes the paper and shuts the lid. A message from a link is not lost by
// it: one still waiting or arriving is kept anyway (see takeLink), and one
// that has just been typed out, and is still what the paper shows, is put
// back to be delivered again.

registerSW({
  immediate: true,
  onNeedReload() {
    if (delivered && tape.input === delivered.letters) save(UNDELIVERED_KEY, delivered.kept);
    location.reload();
  },
});

// --- Go ---

renderPaper();
takeLink(true);
