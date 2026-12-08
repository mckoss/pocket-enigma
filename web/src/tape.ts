/*
  tape.ts - The record of a message as it is typed on the machine: each
  letter pressed, the letter that lit, and where the rotors stood beforehand
  (so the last letter can be taken back).
*/

import { type Enigma, type Settings, iFromCh } from './enigma';

const DIGITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];

/**
 * Spell out each digit of a text in English ("42" becomes "FOURTWO"), as an
 * operator had to: the Enigma's keyboard has letters only.
 */
export function spellDigits(text: string): string {
  return text.replace(/[0-9]/g, (digit) => DIGITS[Number(digit)]);
}

export interface Entry {
  input: string;
  output: string;
  /** Rotor positions before the key was pressed. */
  before: number[];
}

export class Tape {
  readonly entries: Entry[] = [];

  constructor(private readonly machine: Enigma) {}

  get length(): number {
    return this.entries.length;
  }

  get input(): string {
    return this.entries.map((entry) => entry.input).join('');
  }

  get output(): string {
    return this.entries.map((entry) => entry.output).join('');
  }

  /** Where the rotors stood at the start of the message (or stand now). */
  get start(): number[] {
    return this.entries[0]?.before ?? this.machine.position;
  }

  /** Press a key on the machine and record it. Returns the letter that lit. */
  type(ch: string): string {
    const before = [...this.machine.position];
    const output = this.machine.encodeChar(ch);
    this.entries.push({ input: ch, output, before });
    return output;
  }

  /** Type the letters of a text, ignoring everything else. Returns how many. */
  typeText(text: string): number {
    const letters = text.toUpperCase().replace(/[^A-Z]/g, '');
    for (const ch of letters) this.type(ch);
    return letters.length;
  }

  /** Take back the last letter, turning the rotors back to where they were. */
  undo(): Entry | undefined {
    const entry = this.entries.pop();
    if (entry) this.machine.position = [...entry.before];
    return entry;
  }

  /** Wipe the record and return the rotors to the start position. */
  clear(start: readonly string[]): void {
    this.entries.length = 0;
    this.machine.position = start.map(iFromCh);
  }

  /**
   * The machine has been set up afresh: run the same message through it
   * again from its start position. Leaves the record alone if the settings
   * are not legal.
   */
  replay(settings: Settings): void {
    const input = this.input;
    this.machine.init(settings);
    this.entries.length = 0;
    this.typeText(input);
  }
}
