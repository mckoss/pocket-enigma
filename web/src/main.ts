/*
  main.ts - Pocket Enigma Machine.

  A port of the Android app (EnigmaApp.java): four tabs - the simulator, a
  whole-message encoder, the machine settings, and an info page.

  Unlike the Android app there is one source of truth for the machine setup
  (`settings`), so the three working tabs always agree: turning a rotor on the
  simulator changes the Start position in Settings, which is where the Message
  tab starts encoding from.
*/

import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { Enigma, ROTOR_NAMES, chFromI, defaultSettings, groupLetters } from './enigma';
import { EnigmaView } from './sim';
import { play, unlock } from './sound';
import { announce, hideToast, showToast } from './toast';

registerSW({ immediate: true });

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const ALPHA = Array.from({ length: 26 }, (_, i) => chFromI(i));
const POSITIONS = ['Left', 'Middle', 'Right'];

// --- Machine state ---

const settings = defaultSettings();
const machine = new Enigma(settings);
let settingsError: string | null = null;

// --- Sound: browsers need a user gesture before audio can play ---

for (const type of ['pointerdown', 'keydown'] as const)
  document.addEventListener(type, unlock, { capture: true, passive: true });

// --- Version ---

const versionText = `v${__APP_VERSION__}`;
byId('version').textContent = versionText;
byId('info-version').textContent = versionText;

// --- Simulator ---

const sim = new EnigmaView(byId<HTMLCanvasElement>('sim'), machine, {
  onRotorsSet(position) {
    settings.position = position.map(chFromI);
    startSelects.forEach((select, i) => (select.value = settings.position[i]));
    updateEncoding();
  },
  toast: showToast,
  announce,
});

// Typing on a physical keyboard works the machine's keys.
document.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^[a-z]$/i.test(e.key)) return;
  if (selectedTab().id !== 'tab-sim') return;
  if (!sim.isOpen) {
    sim.open();
    return;
  }
  sim.pressKey(e.key.toUpperCase(), `key:${e.code}`);
});
document.addEventListener('keyup', (e) => sim.releaseKey(`key:${e.code}`));
window.addEventListener('blur', () => sim.releaseAllKeys());

// --- Message ---

const input = byId<HTMLInputElement>('input');
const output = byId('output');
const groupToggle = byId<HTMLButtonElement>('group-text');
let group = true;

function updateEncoding(): void {
  let code: string;
  try {
    code = new Enigma(settings).encode(input.value);
  } catch {
    output.textContent = '- error -';
    return;
  }
  output.textContent = group ? groupLetters(code) : code;
}

input.addEventListener('input', () => {
  updateEncoding();
  play('keyDown');
});

groupToggle.addEventListener('click', () => {
  group = !group;
  groupToggle.setAttribute('aria-pressed', String(group));
  updateEncoding();
});

// Copy button. Declared in the markup with an invoker command
// (command="--copy" commandfor="output"); older browsers get a click handler.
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

async function copy(button: HTMLElement, target: HTMLElement): Promise<void> {
  const text = target.innerText.trim();
  if (!text) return;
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
      if (e.command === '--copy') void copy(e.source, e.target as HTMLElement);
    },
    true,
  );
} else {
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    const button = (event.target as Element).closest<HTMLElement>('button[command="--copy"]');
    const target = button && document.getElementById(button.getAttribute('commandfor') ?? '');
    if (button && target) void copy(button, target);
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
const plugError = byId('plug-error');

/** Read the settings controls and set up the machine from them. */
function updateSettings(): void {
  settings.rotors = rotorSelects.map((select) => select.value);
  settings.position = startSelects.map((select) => select.value);
  settings.rings = ringSelects.map((select) => select.value);
  settings.plugs = plugboard.value;

  settingsError = null;
  try {
    machine.init(settings);
  } catch (error) {
    settingsError = error instanceof Error ? error.message : String(error);
  }

  if (!settingsError) showPlugError();
  updateEncoding();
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

    // The machine can't be used with an illegal setup: send the user back to fix it.
    if (settingsError && (tab.id === 'tab-sim' || tab.id === 'tab-message')) {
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

updateEncoding();
sim.showStartupHint();
