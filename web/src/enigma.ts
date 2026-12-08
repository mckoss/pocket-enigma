/*
  enigma.ts - Enigma machine simulation.

  Ported from Enigma.java (itself ported from Enigma.js, Feb 2010).

  References:
      Paper Enigma - https://mckoss.com/Crypto/Enigma.htm
      Enigma History - https://en.wikipedia.org/wiki/Enigma_machine
*/

const A = 'A'.charCodeAt(0);

export function iFromCh(ch: string): number {
  return ch.toUpperCase().charCodeAt(0) - A;
}

export function chFromI(i: number): string {
  return String.fromCharCode(A + i);
}

class Rotor {
  readonly map: number[] = new Array(26);
  readonly mapReverse: number[] = new Array(26);

  constructor(
    readonly name: string,
    readonly wires: string,
    readonly notch: string,
  ) {
    for (let iFrom = 0; iFrom < 26; iFrom++) {
      const iTo = iFromCh(wires.charAt(iFrom));
      this.map[iFrom] = (26 + iTo - iFrom) % 26;
      this.mapReverse[iTo] = (26 + iFrom - iTo) % 26;
    }
  }
}

const rotorsBox: Rotor[] = [
  new Rotor('I', 'EKMFLGDQVZNTOWYHXUSPAIBRCJ', 'Q'),
  new Rotor('II', 'AJDKSIRUXBLHWTMCQGZNPYFVOE', 'E'),
  new Rotor('III', 'BDFHJLCPRTXVZNYEIWGAKMUSQO', 'V'),
  new Rotor('IV', 'ESOVPZJAYQUIRHXLNFTGKDCMWB', 'J'),
  new Rotor('V', 'VZBRGITYUPSDNHLXAWMJQOFECK', 'Z'),
  new Rotor('B', 'YRUHQSLDPXNGOKMIEBFZCWVJAT', ' '),
  new Rotor('C', 'FVPJIAOYEDRZXWGCTKUQSBNMHL', ' '),
];

export const ROTOR_NAMES = ['I', 'II', 'III', 'IV', 'V'] as const;
export const REFLECTOR_NAMES = ['B', 'C'] as const;

function rotorFromName(name: string): Rotor {
  const rotor = rotorsBox.find((r) => r.name === name);
  if (!rotor) throw new Error('Invalid Rotor Name: ' + name);
  return rotor;
}

/** Machine setup. Rotors, position and rings are listed left to right. */
export interface Settings {
  rotors: string[];
  reflector: string;
  position: string[];
  rings: string[];
  plugs: string;
}

export function defaultSettings(): Settings {
  return {
    rotors: ['I', 'II', 'III'],
    reflector: 'B',
    position: ['M', 'C', 'K'],
    rings: ['A', 'A', 'A'],
    plugs: '',
  };
}

export type Trace = (trace: string) => void;

export class Enigma {
  private settings: Settings = defaultSettings();
  private rotors: Rotor[] = [];
  private reflector!: Rotor;
  private rings: number[] = [0, 0, 0];
  private mapPlugs: number[] = [];
  private plugs = '';

  /** Current rotor positions, left to right, as 0-25. */
  position: number[] = [0, 0, 0];

  constructor(
    settings?: Settings,
    private trace?: Trace,
  ) {
    this.init(settings);
  }

  /**
   * Configure the machine and return the rotors to their start position.
   * With no argument, re-applies the current settings.
   * Throws (leaving the machine unchanged) if the settings are not legal.
   */
  init(settings?: Settings): void {
    const s = settings ?? this.settings;

    const rotors = s.rotors.map(rotorFromName);
    const reflector = rotorFromName(s.reflector);

    const plugs = s.plugs.toUpperCase().replace(/[^A-Z]/g, '');
    if (plugs.length % 2 === 1)
      throw new Error('Plugboard settings must have an even number of letters.');

    const mapPlugs = Array.from({ length: 26 }, (_, i) => i);
    for (let i = 0; i < plugs.length; i += 2) {
      const iFrom = iFromCh(plugs.charAt(i));
      const iTo = iFromCh(plugs.charAt(i + 1));

      if (mapPlugs[iFrom] !== iFrom)
        throw new Error('Redefinition of plug setting for ' + chFromI(iFrom));
      if (mapPlugs[iTo] !== iTo)
        throw new Error('Redefinition of plug setting for ' + chFromI(iTo));

      mapPlugs[iFrom] = iTo;
      mapPlugs[iTo] = iFrom;
    }

    this.settings = {
      rotors: [...s.rotors],
      reflector: s.reflector,
      position: [...s.position],
      rings: [...s.rings],
      plugs: s.plugs,
    };
    this.rotors = rotors;
    this.reflector = reflector;
    this.position = s.position.map(iFromCh);
    this.rings = s.rings.map(iFromCh);
    this.plugs = plugs;
    this.mapPlugs = mapPlugs;
  }

  encode(s: string): string {
    let sOut = '';
    for (const ch of s) sOut += this.encodeChar(ch);
    return sOut;
  }

  /** Encode one letter, stepping the rotors first. Non-letters pass through. */
  encodeChar(ch: string): string {
    ch = ch.toUpperCase();
    if (ch.length !== 1 || ch < 'A' || ch > 'Z') return ch;

    this.incrementRotors();

    const tracePath: number[] = [];
    let i = iFromCh(ch);
    tracePath.push(i);

    i = this.mapPlugs[i];
    tracePath.push(i);

    for (let r = 2; r >= 0; r--) {
      const d = this.rotors[r].map[(i + this.position[r] - this.rings[r] + 26) % 26];
      i = (i + d) % 26;
      tracePath.push(i);
    }

    i = (i + this.reflector.map[i]) % 26;
    tracePath.push(i);

    for (let r = 0; r < 3; r++) {
      const d = this.rotors[r].mapReverse[(i + this.position[r] - this.rings[r] + 26) % 26];
      i = (i + d) % 26;
      tracePath.push(i);
    }

    i = this.mapPlugs[i];
    tracePath.push(i);

    this.trace?.(tracePath.map(chFromI).join('->'));

    return chFromI(i);
  }

  private incrementRotors(): void {
    /*
     * Note that notches are components of the outer rings. So wheel motion
     * is tied to the visible rotor position (letter or number) NOT the
     * wiring position - which is dictated by the rings settings (or offset
     * from the 'A' position).
     */

    // Middle notch - all rotors rotate
    if (this.position[1] === iFromCh(this.rotors[1].notch)) {
      this.position[0] += 1;
      this.position[1] += 1;
    }
    // Right notch - two rotors rotate
    else if (this.position[2] === iFromCh(this.rotors[2].notch)) {
      this.position[1] += 1;
    }

    this.position[2] += 1;

    for (let i = 0; i < 3; i++) this.position[i] = this.position[i] % 26;
  }

  toString(): string {
    const rotors = [this.reflector, ...this.rotors].map((r) => r.name).join('-');
    const rings = this.rings.map(chFromI).join('');
    const plugs = (this.plugs.match(/../g) ?? []).join(' ');
    return `Rotors: ${rotors} Position: ${this.sPosition()} Rings: ${rings} Plugs: ${plugs}`;
  }

  sPosition(): string {
    return this.position.map(chFromI).join('');
  }

  spinRotor(iRotor: number, dSpin: number): string {
    this.position[iRotor] = (((this.position[iRotor] + dSpin) % 26) + 26) % 26;
    return chFromI(this.position[iRotor]);
  }
}

/** Strip everything but letters and group them in blocks of five. */
export function groupLetters(s: string): string {
  return groupBy(s.toUpperCase().replace(/[^A-Z]/g, ''), 5);
}

function groupBy(s: string, n: number): string {
  const groups: string[] = [];
  for (let i = 0; i < s.length; i += n) groups.push(s.substring(i, i + n));
  return groups.join(' ');
}
