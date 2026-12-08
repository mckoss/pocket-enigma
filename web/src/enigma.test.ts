import { describe, expect, it } from 'vitest';
import { Enigma, defaultSettings, groupLetters, type Settings } from './enigma';

function settings(overrides: Partial<Settings> = {}): Settings {
  return { ...defaultSettings(), position: ['A', 'A', 'A'], ...overrides };
}

describe('Enigma', () => {
  it('defaults to B-I-II-III at MCK', () => {
    const e = new Enigma();
    expect(e.toString()).toBe('Rotors: B-I-II-III Position: MCK Rings: AAA Plugs: ');
  });

  it('matches the historical test vector (rings AAA)', () => {
    const e = new Enigma(settings());
    expect(e.encode('AAAAA')).toBe('BDZGO');
    expect(e.sPosition()).toBe('AAF');
  });

  it('matches the historical test vector with ring settings BBB', () => {
    const e = new Enigma(settings({ rings: ['B', 'B', 'B'] }));
    expect(e.encode('AAAAA')).toBe('EWTYX');
  });

  it('double-steps the middle rotor', () => {
    const e = new Enigma(settings({ position: ['A', 'D', 'U'] }));
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      e.encodeChar('A');
      seen.push(e.sPosition());
    }
    expect(seen).toEqual(['ADV', 'AEW', 'BFX', 'BFY']);
  });

  it('turns over on the visible letter, not the ring-shifted wiring', () => {
    // Rotor III has its notch at V whatever the ring setting.
    const e = new Enigma(settings({ rings: ['A', 'A', 'F'], position: ['A', 'A', 'U'] }));
    e.encodeChar('A');
    expect(e.sPosition()).toBe('AAV');
    e.encodeChar('A');
    expect(e.sPosition()).toBe('ABW');
  });

  it('decrypts the 1941 Operation Barbarossa message (rings + plugboard)', () => {
    const e = new Enigma({
      rotors: ['II', 'IV', 'V'],
      reflector: 'B',
      rings: ['B', 'U', 'L'],
      position: ['B', 'L', 'A'],
      plugs: 'AV BS CG DL FU HZ IN KM OW RX',
    });
    const cipher =
      'EDPUD NRGYS ZRCXN UYTPO MRMBO FKTBZ REZKM LXLVE FGUEY SIOZV EQMIK UBPMM YLKLT TDEIS';
    expect(groupLetters(e.encode(cipher))).toBe(
      'AUFKL XABTE ILUNG XVONX KURTI NOWAX KURTI NOWAX NORDW ESTLX SEBEZ XSEBE ZXUAF FLIEG',
    );
  });

  it('is reciprocal: encoding the ciphertext restores the plaintext', () => {
    const s = settings({
      rotors: ['IV', 'I', 'V'],
      rings: ['C', 'Q', 'K'],
      position: ['X', 'E', 'Z'],
      plugs: 'AB CD EF',
    });
    const plain = 'THEQUICKBROWNFOXJUMPSOVERTHELAZYDOG';
    const cipher = new Enigma(s).encode(plain);
    expect(cipher).not.toBe(plain);
    expect(new Enigma(s).encode(cipher)).toBe(plain);
    for (let i = 0; i < plain.length; i++) expect(cipher[i]).not.toBe(plain[i]);
  });

  it('passes non-letters through without stepping', () => {
    const e = new Enigma(settings());
    expect(e.encode('a a-a!a a')).toBe('B D-Z!G O');
    expect(e.sPosition()).toBe('AAF');
  });

  it('re-applies its settings with init()', () => {
    const e = new Enigma(settings());
    e.encode('HELLO');
    e.init();
    expect(e.sPosition()).toBe('AAA');
    expect(e.encode('AAAAA')).toBe('BDZGO');
  });

  it('rejects illegal plugboards and keeps the previous setup', () => {
    const e = new Enigma(settings({ plugs: 'AB' }));
    expect(() => e.init(settings({ plugs: 'ABC' }))).toThrow(/even number/);
    expect(() => e.init(settings({ plugs: 'AB AC' }))).toThrow(/Redefinition of plug setting for A/);
    expect(() => e.init(settings({ rotors: ['I', 'II', 'VI'] }))).toThrow(/Invalid Rotor Name/);
    expect(e.toString()).toBe('Rotors: B-I-II-III Position: AAA Rings: AAA Plugs: AB');
  });

  it('spins rotors in both directions', () => {
    const e = new Enigma(settings());
    expect(e.spinRotor(0, -1)).toBe('Z');
    expect(e.spinRotor(0, 27)).toBe('A');
    expect(e.spinRotor(2, 3)).toBe('D');
    expect(e.sPosition()).toBe('AAD');
  });

  it('reports the signal path to a trace callback', () => {
    const traces: string[] = [];
    const e = new Enigma(settings(), (t) => traces.push(t));
    expect(e.encodeChar('A')).toBe('B');
    expect(traces).toHaveLength(1);
    expect(traces[0].split('->')).toHaveLength(10);
    expect(traces[0].startsWith('A->A->')).toBe(true);
    expect(traces[0].endsWith('->B')).toBe(true);
  });
});

describe('groupLetters', () => {
  it('groups letters in fives and drops everything else', () => {
    expect(groupLetters('abcdefghijklmnop')).toBe('ABCDE FGHIJ KLMNO P');
    expect(groupLetters('Enigma Revealed!')).toBe('ENIGM AREVE ALED');
    expect(groupLetters('')).toBe('');
  });
});
