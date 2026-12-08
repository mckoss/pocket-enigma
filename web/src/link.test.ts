import { describe, expect, it } from 'vitest';
import { MAX_LETTERS, linkDate, messageFromHash, messageLink } from './link';

const letters = (hash: string) => messageFromHash(hash).letters;

describe('message links', () => {
  it('puts the letters in the fragment', () => {
    expect(messageLink('https://example.com/pocket-enigma/', 'DLTBB QVPQV')).toBe(
      'https://example.com/pocket-enigma/#m=DLTBBQVPQV',
    );
  });

  it('replaces a fragment already on the page address', () => {
    expect(messageLink('https://example.com/app/?x=1#m=OLD&d=2026-1-1', 'new')).toBe(
      'https://example.com/app/?x=1#m=NEW',
    );
  });

  it('reads back what it wrote', () => {
    const link = messageLink('https://example.com/pocket-enigma/', 'DLTBBQVPQV');
    expect(messageFromHash(new URL(link).hash)).toEqual({ letters: 'DLTBBQVPQV', date: null });
  });

  it('takes only letters from a link, in capitals', () => {
    expect(letters('#m=dltbb%20qvpqv<script>1')).toBe('DLTBBQVPQVSCRIPT');
    expect(letters('#m=AB+CD&x=EF')).toBe('ABCD');
  });

  it('finds no message in other fragments', () => {
    for (const hash of ['', '#', '#settings', '#m=', '#m=123', '#d=2026-12-8'])
      expect(messageFromHash(hash)).toEqual({ letters: '', date: null });
  });

  it('limits the length of a message', () => {
    expect(letters(`#m=${'A'.repeat(MAX_LETTERS + 100)}`)).toHaveLength(MAX_LETTERS);
  });
});

describe('the date in a link', () => {
  it('follows the letters', () => {
    expect(messageLink('https://example.com/pocket-enigma/', 'DLTBB', '2026-12-8')).toBe(
      'https://example.com/pocket-enigma/#m=DLTBB&d=2026-12-8',
    );
  });

  it('is read back', () => {
    const link = messageLink('https://example.com/pocket-enigma/', 'DLTBB', '2026-12-8');
    expect(messageFromHash(new URL(link).hash)).toEqual({ letters: 'DLTBB', date: '2026-12-8' });
    expect(messageFromHash('#d=2027-1-31&m=ab')).toEqual({ letters: 'AB', date: '2027-1-31' });
  });

  it('is written as the passkey of the day writes it', () => {
    expect(linkDate('2026-12-08')).toBe('2026-12-8');
    expect(linkDate('2026-01-05')).toBe('2026-1-5');
    expect(messageFromHash('#m=AB&d=2026-03-09').date).toBe('2026-3-9');
  });

  it('is nothing but a date', () => {
    for (const text of ['', 'kitten-2026-12-8', '2026-12-8-kitten', '2026-13-1', '2026-0-1', '2026-1-0', '2026-1-32', '26-1-1', '2026/1/1', ' 2026-1-1', '<b>', null, undefined])
      expect(linkDate(text)).toBeNull();
    expect(messageFromHash('#m=AB&d=kitten-2026-12-8')).toEqual({ letters: 'AB', date: null });
    expect(messageLink('https://example.com/', 'AB', 'secret')).toBe('https://example.com/#m=AB');
  });
});
