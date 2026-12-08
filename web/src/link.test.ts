import { describe, expect, it } from 'vitest';
import { MAX_LETTERS, lettersFromHash, messageLink } from './link';

describe('message links', () => {
  it('puts the letters in the fragment', () => {
    expect(messageLink('https://example.com/pocket-enigma/', 'DLTBB QVPQV')).toBe(
      'https://example.com/pocket-enigma/#m=DLTBBQVPQV',
    );
  });

  it('replaces a fragment already on the page address', () => {
    expect(messageLink('https://example.com/app/?x=1#m=OLD', 'new')).toBe('https://example.com/app/?x=1#m=NEW');
  });

  it('reads back what it wrote', () => {
    const link = messageLink('https://example.com/pocket-enigma/', 'DLTBBQVPQV');
    expect(lettersFromHash(new URL(link).hash)).toBe('DLTBBQVPQV');
  });

  it('takes only letters from a link, in capitals', () => {
    expect(lettersFromHash('#m=dltbb%20qvpqv<script>1')).toBe('DLTBBQVPQVSCRIPT');
    expect(lettersFromHash('#m=AB+CD&x=EF')).toBe('ABCD');
  });

  it('finds no message in other fragments', () => {
    expect(lettersFromHash('')).toBe('');
    expect(lettersFromHash('#')).toBe('');
    expect(lettersFromHash('#settings')).toBe('');
    expect(lettersFromHash('#m=')).toBe('');
    expect(lettersFromHash('#m=123')).toBe('');
  });

  it('limits the length of a message', () => {
    expect(lettersFromHash(`#m=${'A'.repeat(MAX_LETTERS + 100)}`)).toHaveLength(MAX_LETTERS);
  });
});
