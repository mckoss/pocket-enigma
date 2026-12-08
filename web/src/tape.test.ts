import { describe, expect, it } from 'vitest';
import { Enigma, defaultSettings, type Settings } from './enigma';
import { Tape, spellDigits } from './tape';

function settings(overrides: Partial<Settings> = {}): Settings {
  return { ...defaultSettings(), position: ['A', 'A', 'A'], ...overrides };
}

describe('spellDigits', () => {
  it('spells out each digit in English', () => {
    expect(spellDigits('0123456789')).toBe('ZEROONETWOTHREEFOURFIVESIXSEVENEIGHTNINE');
    expect(spellDigits('Meet at 0730, pier 4.')).toBe('Meet at ZEROSEVENTHREEZERO, pier FOUR.');
  });

  it('leaves text without digits alone', () => {
    expect(spellDigits('Hello, World!')).toBe('Hello, World!');
    expect(spellDigits('')).toBe('');
  });
});

describe('Tape', () => {
  it('records each letter typed and the letter that lit', () => {
    const machine = new Enigma(settings());
    const tape = new Tape(machine);
    expect('AAAAA'.split('').map((ch) => tape.type(ch))).toEqual(['B', 'D', 'Z', 'G', 'O']);
    expect(tape.input).toBe('AAAAA');
    expect(tape.output).toBe('BDZGO');
    expect(tape.length).toBe(5);
  });

  it('types the letters of a text and skips the rest', () => {
    const machine = new Enigma(settings());
    const tape = new Tape(machine);
    expect(tape.typeText('aa a-a\n1a')).toBe(5);
    expect(tape.output).toBe('BDZGO');
  });

  it('undoes a letter and turns the rotors back', () => {
    const machine = new Enigma(settings());
    const tape = new Tape(machine);
    tape.typeText('AAAAA');
    expect(machine.sPosition()).toBe('AAF');

    expect(tape.undo()).toMatchObject({ input: 'A', output: 'O' });
    expect(machine.sPosition()).toBe('AAE');
    expect(tape.output).toBe('BDZG');

    // Typing again gives the same letter as before.
    expect(tape.type('A')).toBe('O');
  });

  it('undoes across a middle-rotor double step', () => {
    const machine = new Enigma(settings({ position: ['A', 'D', 'U'] }));
    const tape = new Tape(machine);
    tape.typeText('AAAA');
    for (let i = 0; i < 4; i++) tape.undo();
    expect(machine.sPosition()).toBe('ADU');
    expect(tape.undo()).toBeUndefined();
    expect(machine.sPosition()).toBe('ADU');
  });

  it('remembers where the message started', () => {
    const machine = new Enigma(settings({ position: ['X', 'Y', 'Z'] }));
    const tape = new Tape(machine);
    expect(tape.start).toEqual([23, 24, 25]);
    tape.typeText('HELLO');
    expect(tape.start).toEqual([23, 24, 25]);
  });

  it('clears the record and resets the rotors', () => {
    const machine = new Enigma(settings());
    const tape = new Tape(machine);
    tape.typeText('HELLO');
    tape.clear(['M', 'C', 'K']);
    expect(tape.length).toBe(0);
    expect(machine.sPosition()).toBe('MCK');
  });

  it('decodes its own output after a clear', () => {
    const s = settings({ position: ['M', 'C', 'K'], plugs: 'AB CD' });
    const machine = new Enigma(s);
    const tape = new Tape(machine);
    tape.typeText('ATTACKATDAWN');
    const code = tape.output;
    tape.clear(s.position);
    tape.typeText(code);
    expect(tape.output).toBe('ATTACKATDAWN');
  });

  it('replays the message when the machine is set up afresh', () => {
    const machine = new Enigma(settings());
    const tape = new Tape(machine);
    tape.typeText('AAAAA');
    tape.replay(settings({ rings: ['B', 'B', 'B'] }));
    expect(tape.input).toBe('AAAAA');
    expect(tape.output).toBe('EWTYX');
  });

  it('keeps the record when the new settings are not legal', () => {
    const machine = new Enigma(settings());
    const tape = new Tape(machine);
    tape.typeText('AAAAA');
    expect(() => tape.replay(settings({ plugs: 'ABC' }))).toThrow();
    expect(tape.output).toBe('BDZGO');
    expect(machine.sPosition()).toBe('AAF');
  });
});
