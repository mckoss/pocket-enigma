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
import { Random } from './random';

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

/** The passkey offered to start with: today's date, as the other app writes it. */
export function datePasskey(date = new Date()): string {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}
