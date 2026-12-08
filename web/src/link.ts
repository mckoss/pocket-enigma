/*
  link.ts - A coded message carried in a link to the app.

  The letters travel in the fragment (the part after #), which browsers keep
  to themselves: it is never sent to the server, so the message is seen only
  by the two apps. It also means a link works offline once the app is cached.

    https://example.com/pocket-enigma/#m=DLTBBQVPQV&d=2026-12-8

  A link written on a passkey that ends in a date (the passkey of the day, or
  one the sender typed, such as "2026-12-8") also says which day that was, so
  the receiving machine can be set for the same day however much later it is
  opened. Only the date is put in the link: it is no secret, and whatever
  comes before it in the passkey is.
*/

/** Longest message taken from a link. */
export const MAX_LETTERS = 5000;

export interface Message {
  /** The coded letters, in capitals; '' if the link carries no message. */
  letters: string;
  /** The date whose passkey the message was written on, as 2026-12-8, if it says. */
  date: string | null;
}

/**
 * A date as the passkey of the day writes it (no leading zeros), or null if
 * the text isn't one. Nothing else is ever taken from a link as a date.
 */
export function linkDate(text: string | null | undefined): string | null {
  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text ?? '');
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${month}-${day}`;
}

/** A link to `page` (any address of the app) that carries `letters`. */
export function messageLink(page: string, letters: string, date: string | null = null): string {
  const link = `${page.replace(/#.*$/, '')}#m=${letters.toUpperCase().replace(/[^A-Z]/g, '')}`;
  date = linkDate(date);
  return date ? `${link}&d=${date}` : link;
}

/** The message in a page address's fragment. */
export function messageFromHash(hash: string): Message {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const letters = (params.get('m') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, MAX_LETTERS);
  return { letters, date: letters ? linkDate(params.get('d')) : null };
}
