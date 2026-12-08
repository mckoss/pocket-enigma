/*
  passkey.ts - Derive a machine setup from a passkey (a date, word or phrase).

  This must stay exactly in step with settingsFromPasskey in the Enigma
  Simulator (github.com/mckoss/enigma-simulator-js), so that the same passkey
  sets up both apps identically: the passkey seeds a Mersenne Twister, which
  then picks three rotors, their start positions and ring settings, and ten
  plugboard pairs, in that order. mersenne-twister.ts and random.ts are that
  project's files, unchanged.
*/

import { ROTOR_NAMES, type Settings, chFromI } from './enigma';
import { linkDate } from './link';
import { Random } from './random';
import { load, save } from './store';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export type PasskeySettings = Pick<Settings, 'rotors' | 'position' | 'rings' | 'plugs'>;

export function settingsFromPasskey(passkey: string): PasskeySettings {
  const random = new Random(passkey);
  const letter = () => chFromI(random.randint(0, 25));
  return {
    rotors: random.sample(ROTOR_NAMES, 3),
    position: [letter(), letter(), letter()],
    rings: [letter(), letter(), letter()],
    plugs: random.sample(ALPHABET.split(''), 20).join('').replace(/..(?=.)/g, '$& '),
  };
}

/** Today's date as a passkey, as the other app writes it. */
export function datePasskey(date = new Date()): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/**
 * The passkey of the day. With no prefix it is the date alone, which is what
 * the other app offers; a group who share a secret prefix get a passkey of
 * their own that still changes every day, such as "kitten-2026-12-8".
 */
export function dailyPasskey(prefix: string, date = new Date()): string {
  return withPrefix(prefix, datePasskey(date));
}

/** The passkey of the day for a date written as datePasskey writes it. */
export function withPrefix(prefix: string, date: string): string {
  prefix = prefix.trim();
  return prefix ? `${prefix}-${date}` : date;
}

/**
 * The parts of a passkey that ends in a date, whether it is the passkey of
 * the day or one the user typed ("2026-12-8", "kitten-2026-12-8"); null for
 * any other. The date has to be written as the passkey of the day writes it
 * (no leading zeros), so that putting the parts back together, or another
 * date in its place, gives a passkey of exactly the same form.
 */
export function datedPasskey(passkey: string): { prefix: string; date: string } | null {
  const parts = /^(?:(.*)-)?(\d{4}-\d{1,2}-\d{1,2})$/s.exec(passkey);
  if (!parts) return null;
  const prefix = parts[1] ?? '';
  const date = parts[2];
  if (linkDate(date) !== date || withPrefix(prefix, date) !== passkey) return null;
  return { prefix, date };
}

// --- What is remembered on this device ---

const PASSKEY_KEY = 'pocket-enigma.passkey';
const PREFIX_KEY = 'pocket-enigma.prefix';

/** A fixed passkey of the user's own, or null if the app is following the date. */
export function loadPasskey(): string | null {
  return load(PASSKEY_KEY);
}

/** Remember a fixed passkey; null goes back to following the date. */
export function savePasskey(passkey: string | null): void {
  save(PASSKEY_KEY, passkey);
}

/** The prefix put before the date in the passkey of the day ('' for none). */
export function loadPrefix(): string {
  return load(PREFIX_KEY) ?? '';
}

export function savePrefix(prefix: string): void {
  save(PREFIX_KEY, prefix);
}
